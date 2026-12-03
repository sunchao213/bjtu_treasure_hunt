using System.Text.Json;

sealed class CampusWorld
{
    private static readonly CampusWorld Campus = new("campus-geometry.json");
    private static readonly CampusWorld East = new("east-campus-geometry.json");
    private static readonly CampusWorld TeachingSports = new("teaching-sports-geometry.json");
    public static bool IsMap(string id) => id is "campus" or "east-campus" or "teaching-sports";
    public static bool RequiresStory(string id) => id is "east-campus" or "teaching-sports";
    public static CampusWorld For(string id) => id switch {
        "campus" => Campus, "east-campus" => East, "teaching-sports" => TeachingSports,
        _ => throw new ArgumentException("Unknown campus map", nameof(id)),
    };
    public CampusGeometry Geometry { get; }
    private readonly Lazy<byte[]> reachable;
    private CampusWorld(string resource)
    {
        Geometry = Load(resource);
        reachable = new(BuildReachable);
    }

    public bool CanSpawn(Point point)
    {
        var columns = (int)Math.Ceiling(Geometry.Width / 16);
        var rows = (int)Math.Ceiling(Geometry.Height / 16);
        var x = (int)Math.Floor(point.X / 16);
        var y = (int)Math.Floor(point.Y / 16);
        return x >= 0 && y >= 0 && x < columns && y < rows && reachable.Value[y * columns + x] == 2;
    }

    // Match the frontend's conservative connected-ground grid for shared loot.
    private byte[] BuildReachable()
    {
        var columns = (int)Math.Ceiling(Geometry.Width / 16);
        var rows = (int)Math.Ceiling(Geometry.Height / 16);
        var cells = new byte[columns * rows];
        var nearest = float.PositiveInfinity;
        var start = -1;
        for (var i = 0; i < cells.Length; i++)
        {
            var point = new Point((i % columns + .5f) * 16, (i / columns + .5f) * 16);
            if (point.X < 42 || point.Y < 47 || point.X > Geometry.Width - 42 || point.Y > Geometry.Height - 47
                || Geometry.Obstacles.Any(w => point.X + 12 > w.X && point.X - 12 < w.X + w.Width
                    && point.Y + 12 > w.Y && point.Y - 12 < w.Y + w.Height)) continue;
            cells[i] = 1;
            var dx = point.X - Geometry.Spawn.X;
            var dy = point.Y - Geometry.Spawn.Y;
            var distance = dx * dx + dy * dy;
            if (distance < nearest)
            {
                nearest = distance;
                start = i;
            }
        }
        if (start < 0) throw new InvalidOperationException("Campus has no walkable spawn ground.");
        var queue = new List<int> { start };
        cells[start] = 2;
        for (var head = 0; head < queue.Count; head++)
        {
            var i = queue[head];
            foreach (var (dx, dy) in new[] { (-1, 0), (1, 0), (0, -1), (0, 1) })
            {
                var x = i % columns + dx;
                var y = i / columns + dy;
                if (x < 0 || y < 0 || x >= columns || y >= rows || cells[y * columns + x] != 1) continue;
                cells[y * columns + x] = 2;
                queue.Add(y * columns + x);
            }
        }
        return cells;
    }

    private static CampusGeometry Load(string resource)
    {
        using var stream = typeof(CampusWorld).Assembly.GetManifestResourceStream(resource)
            ?? throw new InvalidOperationException("Shared campus geometry is missing.");
        return JsonSerializer.Deserialize<CampusGeometry>(stream, new JsonSerializerOptions(JsonSerializerDefaults.Web))
            ?? throw new InvalidOperationException("Shared campus geometry is invalid.");
    }

    public Point Spawn(int seat) => Geometry.SpawnPositions[Math.Clamp(seat, 0, Geometry.SpawnPositions.Length - 1)];

    // Mirrors movePlayer: normalized input, bounded timesteps, substeps and axis sliding.
    public Point Move(Point position, float dx, float dy, float elapsedMs)
    {
        var magnitude = MathF.Sqrt(dx * dx + dy * dy);
        if (magnitude <= 0 || elapsedMs <= 0) return position;
        var distance = Geometry.PlayerSpeed * Math.Min(elapsedMs, 100) / 1000;
        var steps = Math.Max(1, (int)Math.Ceiling(distance / Math.Max(Geometry.PlayerRadius, 1)));
        var stepX = dx / magnitude * distance / steps;
        var stepY = dy / magnitude * distance / steps;
        var result = position;
        var radius = Geometry.PlayerRadius;
        var bounds = Geometry.Bounds;
        for (var i = 0; i < steps; i++)
        {
            var x = new Point(Math.Clamp(result.X + stepX, bounds.X + radius, bounds.X + bounds.Width - radius), result.Y);
            if (Clear(x)) result = x;
            var y = new Point(result.X, Math.Clamp(result.Y + stepY, bounds.Y + radius, bounds.Y + bounds.Height - radius));
            if (Clear(y)) result = y;
        }
        return result;
    }

    public bool LineOfSight(Point a, Point b)
    {
        var steps = Math.Max(1, (int)Math.Ceiling(Math.Sqrt((b.X - a.X) * (b.X - a.X) + (b.Y - a.Y) * (b.Y - a.Y)) / 4));
        for (var i = 0; i <= steps; i++)
        {
            var x = a.X + (b.X - a.X) * i / steps;
            var y = a.Y + (b.Y - a.Y) * i / steps;
            if (Geometry.Obstacles.Any(w => x > w.X && x < w.X + w.Width && y > w.Y && y < w.Y + w.Height)) return false;
        }
        return true;
    }

    private bool Clear(Point point) =>
        !Geometry.Obstacles.Any(wall =>
            point.X + Geometry.PlayerRadius > wall.X && point.X - Geometry.PlayerRadius < wall.X + wall.Width &&
            point.Y + Geometry.PlayerRadius > wall.Y && point.Y - Geometry.PlayerRadius < wall.Y + wall.Height);
}

sealed record CampusGeometry(float Width, float Height, float PlayerRadius, float PlayerSpeed, Point Spawn, WorldRect Bounds, WorldRect[] Buildings, WorldRect Lake, WorldRect[] Obstacles, Point[] SpawnPositions, LootZone[] LootZones);
sealed record WorldRect(float X, float Y, float Width, float Height);
