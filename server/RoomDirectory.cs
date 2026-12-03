using System.Security.Cryptography;

// Membership, capacity, host transfer and readiness share one short-lived lock.
// Network sends happen after releasing it.
sealed class RoomDirectory
{
    public const int Capacity = 10;
    public object Gate { get; } = new();
    private readonly Dictionary<string, Room> rooms = new(StringComparer.Ordinal);

    public bool TryGetValue(string id, out Room room)
    {
        lock (Gate) return rooms.TryGetValue(id, out room!);
    }

    public RoomAction Create(Client client, string mapId, Func<string, bool> completedStory)
    {
        lock (Gate)
        {
            if (client.RoomId is not null) return new("ALREADY_IN_ROOM", "请先离开当前房间。");
            if (rooms.Count >= 900_000) return new("ROOM_LIMIT", "房间数量已达上限，请稍后重试。");
            string id;
            do { id = RandomNumberGenerator.GetInt32(100_000, 1_000_000).ToString(); }
            while (rooms.ContainsKey(id));
            if (!CampusWorld.IsMap(mapId)) return new("INVALID_MAP", "地图不存在。");
            if (CampusWorld.RequiresStory(mapId) && !completedStory(client.AccountId)) return LockedMap();
            var room = new Room(Gate) { HostId = client.Id, MapId = mapId };
            rooms.Add(id, room);
            Add(client, id, room);
            return new(id, room);
        }
    }

    public RoomAction Join(Client client, string id, Func<string, bool> completedStory)
    {
        if (id.Length != 6 || id.Any(c => c < '0' || c > '9'))
            return new("INVALID_ROOM", "房间号必须为 6 位数字。");
        lock (Gate)
        {
            if (!rooms.TryGetValue(id, out var room)) return new("ROOM_NOT_FOUND", "房间不存在或已解散，请检查房间号。");
            if (client.RoomId == id) return new(id, room);
            if (client.RoomId is not null) return new("ALREADY_IN_ROOM", "请先离开当前房间。");
            if (room.Started) return new("ROOM_STARTED", "该房间正在游戏中，请等待本局结束。");
            if (!room.AdmissionOpen) return new("ROOM_LOCKED", "房主已关闭加入，请联系房主开放房间。");
            if (room.Clients.Count >= room.MaxPlayers) return new("ROOM_FULL", $"房间已满（{room.MaxPlayers}/{room.MaxPlayers}），请加入其他房间。");
            if (CampusWorld.RequiresStory(room.MapId) && !completedStory(client.AccountId)) return LockedMap();
            Add(client, id, room);
            return new(id, room);
        }
    }

    public RoomAction Ready(Client client, bool ready, Func<string, bool> completedStory)
    {
        lock (Gate)
        {
            if (client.RoomId is null || !rooms.TryGetValue(client.RoomId, out var room)) return NotInRoom();
            if (room.Started) return new("ROOM_STARTED", "游戏已经开始，无法更改准备状态。");
            if (room.HostId == client.Id) return new("HOST_ONLY_START", "你是房主，请等待队友准备后开始游戏。");
            if (ready && CampusWorld.RequiresStory(room.MapId) && !completedStory(client.AccountId)) return LockedMap();
            if (ready && client.LoadedMapRevision != room.MapRevision) return new("MAP_LOADING", "请等待地图加载完成。");
            client.Ready = ready;
            return new(client.RoomId, room);
        }
    }

    public RoomAction Settings(Client client, int maxPlayers, bool admissionOpen)
    {
        lock (Gate)
        {
            if (client.RoomId is null || !rooms.TryGetValue(client.RoomId, out var room)) return NotInRoom();
            if (room.HostId != client.Id) return new("HOST_ONLY", "只有房主可以修改房间规则。");
            if (room.Started) return new("ROOM_STARTED", "本局进行中，结束后才能修改规则。");
            if (maxPlayers < 2 || maxPlayers > Capacity || maxPlayers < room.Clients.Count)
                return new("INVALID_CAPACITY", "人数上限须为 2 至 10 人，且不能少于当前成员数。");
            if (room.MaxPlayers != maxPlayers || room.AdmissionOpen != admissionOpen)
            {
                room.MaxPlayers = maxPlayers;
                room.AdmissionOpen = admissionOpen;
                foreach (var peer in room.Clients.Values) peer.Ready = false;
            }
            return new(client.RoomId, room);
        }
    }

    public RoomAction TransferHost(Client client, string playerId)
    {
        lock (Gate)
        {
            if (client.RoomId is null || !rooms.TryGetValue(client.RoomId, out var room)) return NotInRoom();
            if (room.HostId != client.Id) return new("HOST_ONLY", "只有房主可以转交房主。");
            if (room.Started) return new("ROOM_STARTED", "本局进行中，结束后才能转交房主。");
            if (playerId == client.Id || !room.Clients.TryGetValue(playerId, out var nextHost)
                || nextHost.Socket.State != System.Net.WebSockets.WebSocketState.Open)
                return new("INVALID_MEMBER", "请选择一位在线队友。");
            room.HostId = playerId;
            foreach (var peer in room.Clients.Values) peer.Ready = false;
            return new(client.RoomId, room);
        }
    }

    public RoomAction Start(Client client, Func<string, string> getEquippedSkin, Func<string, bool> completedStory)
    {
        lock (Gate)
        {
            if (client.RoomId is null || !rooms.TryGetValue(client.RoomId, out var room)) return NotInRoom();
            if (room.HostId != client.Id) return new("HOST_ONLY", "只有房主可以开始游戏。");
            if (room.Started) return new("ROOM_STARTED", "游戏已经开始。");
            if (room.Clients.Count < 2) return new("ROOM_NEEDS_PARTNER", "合作探索至少需要两名成员。");
            if (CampusWorld.RequiresStory(room.MapId) && room.Clients.Values.Any(peer => !completedStory(peer.AccountId))) return LockedMap();
            if (room.Clients.Values.Any(peer => peer.LoadedMapRevision != room.MapRevision)) return new("MAP_LOADING", "请等待所有成员加载地图。");
            if (room.Clients.Values.Any(peer => peer.Id != room.HostId && !peer.Ready))
                return new("NOT_ALL_READY", "还有队友未准备，请等待所有成员准备。");
            var loot = new RoomLoot(room.World, room.MapId);
            var skins = room.Clients.Values.ToDictionary(peer => peer.Id, peer => getEquippedSkin(peer.AccountId));
            room.Started = true;
            room.RoundId = Guid.NewGuid().ToString("N");
            room.Loot = loot;
            var seat = 0;
            foreach (var peer in room.Clients.Values)
            {
                peer.Finished = false;
                peer.Dead = false;
                peer.SkinId = skins[peer.Id];
                peer.Position = room.World.Spawn(seat++);
                peer.Aim = -MathF.PI / 2;
                peer.Camera = null;
                peer.LastInputAt = Environment.TickCount64;
            }
            return new(client.RoomId, room);
        }
    }

    public RoomAction Finish(Client client, string roundId)
    {
        lock (Gate)
        {
            if (client.RoomId is null || !rooms.TryGetValue(client.RoomId, out var room)) return NotInRoom();
            if (!room.Started || room.RoundId != roundId) return new("INVALID_ROUND", "本局状态已变化，请刷新房间状态。");
            client.Finished = true;
            room.Loot?.Leave(client);
            ResetFinishedRound(room);
            return new(client.RoomId, room);
        }
    }

    public RoomAction Die(Client client, string roundId, IReadOnlyList<string> items)
    {
        lock (Gate)
        {
            if (client.RoomId is null || !rooms.TryGetValue(client.RoomId, out var room)) return NotInRoom();
            if (!room.Started || room.RoundId != roundId || room.Loot is null)
                return new("INVALID_ROUND", "本局状态已变化。");
            if (client.Dead) return new(client.RoomId, room);
            if (client.Finished) return new("INVALID_ROUND", "本局已结算。");
            client.Dead = client.Finished = true;
            room.Loot.Leave(client);
            room.Loot.DropRelics(client, items);
            ResetFinishedRound(room);
            return new(client.RoomId, room);
        }
    }

    public Room? Move(Client client, string roundId, long sequence, float dx, float dy, float aim, bool interacting, RoomCamera? camera)
    {
        lock (Gate)
        {
            if (client.RoomId is null || !rooms.TryGetValue(client.RoomId, out var room)
                || !room.Started || room.RoundId != roundId || client.Finished || sequence <= client.LastSequence) return null;
            var now = Environment.TickCount64;
            var elapsed = now - client.LastInputAt;
            if (elapsed < 30) return null;
            client.LastInputAt = now;
            client.LastSequence = sequence;
            client.Position = room.World.Move(client.Position ?? room.World.Spawn(0), dx, dy, elapsed);
            client.Aim = Math.Clamp(aim, -MathF.PI, MathF.PI);
            client.Camera = camera;
            if (MathF.Abs(dx) + MathF.Abs(dy) > 0.1f || !interacting) room.Loot?.Cancel(client);
            return room;
        }
    }

    public Room? Leave(Client client, string id)
    {
        lock (Gate)
        {
            if (!rooms.TryGetValue(id, out var room)) return null;
            room.Clients.Remove(client.Id);
            room.Loot?.Leave(client);
            client.RoomId = null;
            client.Ready = false;
            if (room.Clients.Count == 0) rooms.Remove(id);
            else
            {
                if (room.HostId == client.Id)
                {
                    room.HostId = room.Clients.Values.First().Id;
                    room.Clients[room.HostId].Ready = false;
                }
                ResetFinishedRound(room);
            }
            return room;
        }
    }

    private static void Add(Client client, string id, Room room)
    {
        client.Position = room.World.Spawn(room.Clients.Count);
        client.Ready = client.Finished = false;
        client.LoadedMapRevision = 0;
        room.Clients.Add(client.Id, client);
        client.RoomId = id;
    }

    private static void ResetFinishedRound(Room room)
    {
        if (!room.Started || !room.Clients.Values.All(peer => peer.Finished)) return;
        room.Started = false;
        room.RoundId = null;
        room.Loot = null;
        foreach (var peer in room.Clients.Values) peer.Ready = false;
    }

    public RoomAction SelectMap(Client client, string mapId, Func<string, bool> completedStory)
    {
        lock (Gate)
        {
            if (client.RoomId is null || !rooms.TryGetValue(client.RoomId, out var room)) return NotInRoom();
            if (room.HostId != client.Id) return new("HOST_ONLY", "只有房主可以选择地图。");
            if (room.Started) return new("ROOM_STARTED", "本局地图已锁定。");
            if (!CampusWorld.IsMap(mapId)) return new("INVALID_MAP", "地图不存在。");
            if (CampusWorld.RequiresStory(mapId) && room.Clients.Values.Any(peer => !completedStory(peer.AccountId))) return LockedMap();
            if (room.MapId != mapId)
            {
                room.MapId = mapId;
                room.MapRevision++;
                var seat = 0;
                foreach (var peer in room.Clients.Values)
                {
                    peer.Ready = false;
                    peer.LoadedMapRevision = 0;
                    peer.Position = room.World.Spawn(seat++);
                }
            }
            return new(client.RoomId, room);
        }
    }

    public RoomAction MapLoaded(Client client, string mapId, int revision)
    {
        lock (Gate)
        {
            if (client.RoomId is null || !rooms.TryGetValue(client.RoomId, out var room)) return NotInRoom();
            if (room.Started || room.MapId != mapId || room.MapRevision != revision)
                return new("STALE_MAP", "地图选择已变化，请等待重新加载。");
            client.LoadedMapRevision = revision;
            return new(client.RoomId, room);
        }
    }

    private static RoomAction LockedMap() => new("MAP_LOCKED", "该地图要求每位玩家完成全部三个剧情章节。");

    private static RoomAction NotInRoom() => new("NOT_IN_ROOM", "请先创建或加入房间。");
}

sealed record RoomCamera(float Distance, float Yaw, float Pitch, bool Overview, bool Flashlight);

sealed record RoomAction
{
    public string? RoomId { get; }
    public Room? Room { get; }
    public string? Code { get; }
    public string? Message { get; }
    public RoomAction(string id, Room room) { RoomId = id; Room = room; }
    public RoomAction(string code, string message) { Code = code; Message = message; }
}
