import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';
import { test } from 'node:test';

const schema = await readFile(new URL('../../server/Database/schema.sql', import.meta.url), 'utf8');
const open = (path = ':memory:') => {
  const db = new DatabaseSync(path);
  db.exec(schema);
  return db;
};
const addAccount = (db, id, username) =>
  db
    .prepare(
      'INSERT INTO accounts(id, username, display_name, password_salt, password_hash, created_at) VALUES(?,?,?,?,?,?)',
    )
    .run(id, username, username, 'salt', 'hash', new Date().toISOString());

test('the actual service schema enforces account uniqueness and save ownership', () => {
  const db = open();
  try {
    addAccount(db, 'alice-id', 'Alice');
    assert.throws(() => addAccount(db, 'other-id', 'ALICE'), /UNIQUE/);
    const save = db.prepare('INSERT INTO player_saves(user_id, data, updated_at) VALUES(?,?,?)');
    assert.throws(() => save.run('missing-account', '{}', 'now'), /FOREIGN KEY/);
    assert.throws(() => save.run('alice-id', 'broken-json', 'now'), /CHECK/);
    save.run('alice-id', '{}', 'now');
    assert.throws(() => db.prepare('UPDATE player_saves SET revision=-1').run(), /CHECK/);
    db.prepare('DELETE FROM accounts WHERE id=?').run('alice-id');
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM player_saves').get().count, 0);
  } finally {
    db.close();
  }
});

test('a failed migration transaction rolls back every inserted account', () => {
  const db = open();
  try {
    db.exec('BEGIN IMMEDIATE');
    addAccount(db, 'first', 'explorer');
    assert.throws(() => addAccount(db, 'second', 'EXPLORER'), /UNIQUE/);
    db.exec('ROLLBACK');
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM accounts').get().count, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM legacy_imports').get().count, 0);
  } finally {
    db.close();
  }
});

test('schema initialization is repeatable and an online SQLite backup preserves committed progress', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'bjtu-database-test-'));
  let db;
  try {
    db = open(join(directory, 'original.db'));
    db.exec('PRAGMA journal_mode=WAL');
    addAccount(db, 'alice-id', 'Alice');
    db.prepare('INSERT INTO player_saves(user_id, data, revision, updated_at) VALUES(?,?,?,?)').run(
      'alice-id',
      '{"codexIds":["school-badge"]}',
      7,
      'now',
    );
    db.exec(schema);
    // user_version=3 起增加排行榜，v4 增加活动邮件领取记录。
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 4);
    db.prepare(
      'INSERT INTO raid_results(user_id, raid_id, settled_at_ms, outcome, value) VALUES(?,?,?,?,?)',
    ).run('alice-id', 'raid-one', 1, 'success', 100);
    assert.throws(
      () =>
        db
          .prepare(
            'INSERT INTO raid_results(user_id, raid_id, settled_at_ms, outcome, value) VALUES(?,?,?,?,?)',
          )
          .run('alice-id', 'raid-one', 2, 'success', 200),
      /UNIQUE/,
      'a player and raid can only create one immutable result',
    );
    assert.throws(
      () =>
        db
          .prepare('UPDATE raid_results SET value=? WHERE user_id=? AND raid_id=?')
          .run(999, 'alice-id', 'raid-one'),
      /immutable/,
      'settled result rows cannot be edited after insertion',
    );
    await backup(db, join(directory, 'backup.db'));
    const restored = new DatabaseSync(join(directory, 'backup.db'), { readOnly: true });
    try {
      assert.equal(restored.prepare('SELECT revision FROM player_saves').get().revision, 7);
      assert.equal(restored.prepare('SELECT value FROM raid_results').get().value, 100);
      assert.equal(
        JSON.parse(restored.prepare('SELECT data FROM player_saves').get().data).codexIds[0],
        'school-badge',
      );
      assert.equal(restored.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    } finally {
      restored.close();
    }
  } finally {
    db?.close();
    assert(directory.startsWith(join(tmpdir(), 'bjtu-database-test-')));
    await rm(directory, { recursive: true, force: true });
  }
});

test('campaign mail records one-time claims per account', () => {
  const db = open();
  try {
    addAccount(db, 'alice-id', 'Alice');
    db.prepare(
      'INSERT INTO campaign_mails(mail_id, title, body, reward_currency, created_at_ms) VALUES(?,?,?,?,?)',
    ).run('welcome', 'Welcome', 'Welcome body', 1000, 1);
    db.prepare('INSERT INTO campaign_mail_recipients(mail_id, user_id) VALUES(?,?)').run(
      'welcome',
      'alice-id',
    );
    db.prepare(
      'UPDATE campaign_mail_recipients SET claimed_at_ms=? WHERE mail_id=? AND user_id=?',
    ).run(2, 'welcome', 'alice-id');
    assert.equal(
      db
        .prepare('SELECT claimed_at_ms FROM campaign_mail_recipients WHERE mail_id=? AND user_id=?')
        .get('welcome', 'alice-id').claimed_at_ms,
      2,
    );
    assert.throws(
      () =>
        db
          .prepare('INSERT INTO campaign_mail_recipients(mail_id, user_id) VALUES(?,?)')
          .run('welcome', 'alice-id'),
      /UNIQUE/,
    );
    assert.throws(
      () =>
        db
          .prepare(
            'INSERT INTO campaign_mails(mail_id, title, body, reward_currency, created_at_ms) VALUES(?,?,?,?,?)',
          )
          .run('invalid', 'Invalid', 'Body', 0, 1),
      /CHECK/,
    );
  } finally {
    db.close();
  }
});
