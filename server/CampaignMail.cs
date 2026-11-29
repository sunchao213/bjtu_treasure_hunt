using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Data.Sqlite;

sealed record CampaignMail(
    string MailId,
    string Title,
    string Body,
    long RewardCurrency,
    long CreatedAtMs,
    bool Claimed
);

sealed record CampaignMailClaimRequest(string? LeaseToken, long Revision);

sealed record CampaignMailClaimReply(
    CampaignMail Mail,
    JsonElement Data,
    long Revision,
    long LeaseExpiresAt,
    bool AlreadyClaimed
);

sealed class CampaignMailException(int statusCode, string message) : Exception(message)
{
    public int StatusCode { get; } = statusCode;
}

sealed partial class GameDatabase
{
    private const string WelcomeMailId = "siyuan-explorer-welcome-2026";
    private const string WelcomeMailTitle = "思源探秘者资格确认";
    private const long WelcomeMailReward = 1000;
    private const string WelcomeMailBody =
        "亲爱的探险者：\n\n欢迎来到《交大摸金录 · 思源密码》。\n从这一刻起，你已正式获得“思源探秘者”资格。校园里的建筑、碑刻、门牌与角落，都可能藏着未被发现的线索；而你要做的，是循着蛛丝马迹，解开属于交大的“思源密码”。";

    private static void SeedWelcomeCampaign(SqliteConnection connection)
    {
        using var transaction = connection.BeginTransaction();
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            INSERT OR IGNORE INTO campaign_mails(mail_id, title, body, reward_currency, created_at_ms)
            VALUES($mail, $title, $body, $reward, $created);
            """;
        command.Parameters.AddWithValue("$mail", WelcomeMailId);
        command.Parameters.AddWithValue("$title", WelcomeMailTitle);
        command.Parameters.AddWithValue("$body", WelcomeMailBody);
        command.Parameters.AddWithValue("$reward", WelcomeMailReward);
        command.Parameters.AddWithValue("$created", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        command.ExecuteNonQuery();
        command.Parameters.Clear();
        command.Parameters.AddWithValue("$mail", WelcomeMailId);
        command.CommandText = """
            INSERT OR IGNORE INTO campaign_mail_recipients(mail_id, user_id)
            SELECT $mail, id FROM accounts;
            """;
        command.ExecuteNonQuery();
        transaction.Commit();
    }

    private void AddWelcomeCampaignRecipient(
        SqliteConnection connection,
        SqliteTransaction transaction,
        string userId
    )
    {
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            INSERT OR IGNORE INTO campaign_mail_recipients(mail_id, user_id)
            SELECT mail_id, $user FROM campaign_mails WHERE mail_id = $mail;
            """;
        command.Parameters.AddWithValue("$mail", WelcomeMailId);
        command.Parameters.AddWithValue("$user", userId);
        command.ExecuteNonQuery();
    }

    public IReadOnlyList<CampaignMail> GetCampaignMail(string userId)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT mail.mail_id, mail.title, mail.body, mail.reward_currency,
                   mail.created_at_ms, recipient.claimed_at_ms
            FROM campaign_mail_recipients AS recipient
            JOIN campaign_mails AS mail ON mail.mail_id = recipient.mail_id
            WHERE recipient.user_id = $user
            ORDER BY mail.created_at_ms DESC, mail.mail_id;
            """;
        command.Parameters.AddWithValue("$user", userId);
        using var reader = command.ExecuteReader();
        var messages = new List<CampaignMail>();
        while (reader.Read())
        {
            messages.Add(new CampaignMail(
                reader.GetString(0),
                reader.GetString(1),
                reader.GetString(2),
                reader.GetInt64(3),
                reader.GetInt64(4),
                !reader.IsDBNull(5)
            ));
        }
        return messages;
    }

    public CampaignMailClaimReply ClaimCampaignMail(
        LoginSession session,
        string mailId,
        CampaignMailClaimRequest input
    )
    {
        using var connection = Open();
        using var transaction = connection.BeginTransaction();
        using var command = LeaseCommand(connection, session, input.LeaseToken!);
        command.Transaction = transaction;
        command.CommandText = "SELECT revision, data, lease_expires_at FROM player_saves WHERE " + LeaseWhere;

        long revision;
        long leaseExpiresAt;
        string? currentRaw;
        using (var reader = command.ExecuteReader())
        {
            if (!reader.Read()) throw new SaveConflictException("云存档占用已失效，请刷新并重试。");
            revision = reader.GetInt64(0);
            currentRaw = reader.IsDBNull(1) ? null : reader.GetString(1);
            leaseExpiresAt = reader.GetInt64(2);
        }

        command.CommandText = """
            SELECT mail.title, mail.body, mail.reward_currency, mail.created_at_ms,
                   recipient.claimed_at_ms
            FROM campaign_mail_recipients AS recipient
            JOIN campaign_mails AS mail ON mail.mail_id = recipient.mail_id
            WHERE recipient.mail_id = $mail AND recipient.user_id = $user;
            """;
        command.Parameters.AddWithValue("$mail", mailId);
        using var campaignReader = command.ExecuteReader();
        if (!campaignReader.Read()) throw new CampaignMailException(404, "这封活动邮件不存在或不属于当前账号。");
        var title = campaignReader.GetString(0);
        var body = campaignReader.GetString(1);
        var reward = campaignReader.GetInt64(2);
        var createdAt = campaignReader.GetInt64(3);
        var alreadyClaimed = !campaignReader.IsDBNull(4);
        campaignReader.Close();

        if (currentRaw is null) throw new SaveConflictException("请先初始化云存档，再领取邮件奖励。");
        if (alreadyClaimed)
        {
            transaction.Commit();
            return new CampaignMailClaimReply(
                new CampaignMail(mailId, title, body, reward, createdAt, true),
                JsonSerializer.Deserialize<JsonElement>(currentRaw),
                revision,
                leaseExpiresAt,
                true
            );
        }
        if (revision != input.Revision) throw new SaveConflictException("云存档已更新，请刷新后重试。");

        JsonObject save;
        try
        {
            save = JsonNode.Parse(currentRaw)?.AsObject()
                ?? throw new SaveConflictException("云存档内容无效，请刷新后重试。");
        }
        catch (JsonException)
        {
            throw new SaveConflictException("云存档内容无效，请刷新后重试。");
        }
        if (save["activeRaid"] is not null) throw new SaveConflictException("请返回大厅后再领取邮件奖励。");

        long currency;
        try { currency = save["currency"]?.GetValue<long>() ?? 0; }
        catch (Exception error) when (error is InvalidOperationException or FormatException)
        {
            throw new SaveConflictException("云存档交子数据无效，请刷新后重试。");
        }
        if (currency < 0 || currency > 9_007_199_254_740_991L - reward)
            throw new SaveConflictException("交子余额达到上限，暂时无法领取该奖励。");

        save["currency"] = currency + reward;
        var updatedRaw = JsonSerializer.Serialize(save, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var nextRevision = revision + 1;
        var nextLeaseExpiry = now + LeaseDurationMs;

        command.Parameters.Clear();
        command.Parameters.AddWithValue("$mail", mailId);
        command.Parameters.AddWithValue("$user", session.User.Id);
        command.Parameters.AddWithValue("$claimed", now);
        command.CommandText = """
            UPDATE campaign_mail_recipients
            SET claimed_at_ms = $claimed
            WHERE mail_id = $mail AND user_id = $user AND claimed_at_ms IS NULL;
            """;
        if (command.ExecuteNonQuery() != 1) throw new SaveConflictException("这封邮件刚刚已被领取，请刷新后查看。");

        command.Parameters.Clear();
        command.Parameters.AddWithValue("$user", session.User.Id);
        command.Parameters.AddWithValue("$token", input.LeaseToken!);
        command.Parameters.AddWithValue("$session", session.Id);
        command.Parameters.AddWithValue("$now", now);
        command.Parameters.AddWithValue("$data", updatedRaw);
        command.Parameters.AddWithValue("$revision", nextRevision);
        command.Parameters.AddWithValue("$updated", DateTimeOffset.UtcNow.ToString("O"));
        command.Parameters.AddWithValue("$expires", nextLeaseExpiry);
        command.CommandText = """
            UPDATE player_saves
            SET data = $data, revision = $revision, updated_at = $updated, lease_expires_at = $expires
            WHERE user_id = $user AND lease_token = $token AND lease_session = $session AND lease_expires_at > $now;
            """;
        if (command.ExecuteNonQuery() != 1) throw new SaveConflictException("云存档占用已失效，请刷新后重试。");

        transaction.Commit();
        return new CampaignMailClaimReply(
            new CampaignMail(mailId, title, body, reward, createdAt, true),
            JsonSerializer.Deserialize<JsonElement>(updatedRaw),
            nextRevision,
            nextLeaseExpiry,
            false
        );
    }
}
