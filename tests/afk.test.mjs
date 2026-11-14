import assert from 'node:assert/strict';
import { test, after, beforeEach } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tempDir = mkdtempSync(join(tmpdir(), 'lexnay-afk-test-'));
process.env.SQLITE_PATH = join(tempDir, 'test.sqlite');

const { sqlite, closeDatabase } = await import('../src/database/index.ts');
const {
  setAfk,
  removeAfk,
  getAfk,
  isAfk,
  initAfkCache,
  applyAfkNickname,
  restoreAfkNickname,
  formatAfkDuration,
  shouldNotifyMention,
  handleAfkMessage,
  buildAfkSetPayload,
  buildAfkReturnPayload,
  buildAfkMentionPayload,
  AFK_GRACE_PERIOD_MS
} = await import('../src/utils/afkService.ts');

after(async () => {
  await closeDatabase();
  rmSync(tempDir, { recursive: true, force: true });
});

beforeEach(() => {
  sqlite.exec('DELETE FROM afk_users;');
});

test('formatAfkDuration correctly formats various time intervals', () => {
  assert.equal(formatAfkDuration(10_000), '10 saniye');
  assert.equal(formatAfkDuration(65_000), '1 dakika 5 saniye');
  assert.equal(formatAfkDuration(120_000), '2 dakika');
  assert.equal(formatAfkDuration(3_665_000), '1 saat 1 dakika');
  assert.equal(formatAfkDuration(90_000_000), '1 gün 1 saat');
});

test('setAfk, getAfk, isAfk and removeAfk work with persistence and cache', async () => {
  const userId = '111222333444';
  assert.equal(isAfk(userId), false);
  assert.equal(getAfk(userId), null);

  const afk = await setAfk(userId, 'Yemekteyim', 'Ahmet', 'guild123');
  assert.equal(afk.userId, userId);
  assert.equal(afk.reason, 'Yemekteyim');
  assert.equal(afk.originalNickname, 'Ahmet');
  assert.equal(afk.originalGuildId, 'guild123');
  assert.equal(isAfk(userId), true);

  const fetched = getAfk(userId);
  assert.ok(fetched);
  assert.equal(fetched.reason, 'Yemekteyim');

  // Verify DB row
  const row = sqlite.prepare('SELECT * FROM afk_users WHERE user_id = ?').get(userId);
  assert.ok(row);
  assert.equal(row.reason, 'Yemekteyim');

  // Re-initialize cache from DB
  await initAfkCache();
  assert.equal(isAfk(userId), true);

  // Remove AFK
  const removed = await removeAfk(userId);
  assert.ok(removed);
  assert.equal(removed.userId, userId);
  assert.equal(isAfk(userId), false);
  assert.equal(getAfk(userId), null);
});

test('applyAfkNickname and restoreAfkNickname handle permissions and length limits', async () => {
  let nicknameValue = 'CokUzunBirKullaniciAdiVeTakmaAd12345';
  const member = {
    id: 'user1',
    nickname: nicknameValue,
    user: { displayName: 'CokUzunBirKullaniciAdiVeTakmaAd12345', username: 'user1name' },
    guild: {
      ownerId: 'owner999',
      members: {
        me: {
          permissions: { has: (perm) => perm === 'ManageNicknames' },
          roles: { highest: { comparePositionTo: () => 1 } }
        }
      }
    },
    roles: { highest: { comparePositionTo: () => -1 } },
    setNickname: async (newNick) => {
      nicknameValue = newNick;
      member.nickname = newNick;
    }
  };

  const original = await applyAfkNickname(member);
  assert.equal(original, 'CokUzunBirKullaniciAdiVeTakmaAd12345');
  assert.ok(nicknameValue.startsWith('[AFK] '));
  assert.ok(nicknameValue.length <= 32);

  // Calling applyAfkNickname again on member that already has [AFK] should not duplicate [AFK]
  const secondCall = await applyAfkNickname(member);
  assert.ok(secondCall.startsWith('[AFK]'));
  assert.ok(!secondCall.startsWith('[AFK] [AFK]'));

  // Restore nickname
  await restoreAfkNickname(member, original);
  assert.equal(nicknameValue, original.slice(0, 32));
});

test('applyAfkNickname safely bails out if guild owner or missing permissions', async () => {
  const ownerMember = {
    id: 'owner1',
    guild: {
      ownerId: 'owner1',
      members: {
        me: {
          permissions: { has: () => true },
          roles: { highest: { comparePositionTo: () => 1 } }
        }
      }
    },
    setNickname: async () => { throw new Error('Cannot change owner nick'); }
  };

  const res = await applyAfkNickname(ownerMember);
  assert.equal(res, null);
});

test('shouldNotifyMention enforces cooldown per channel and user', () => {
  const channelId = 'ch1';
  const targetId = 'user1';

  assert.equal(shouldNotifyMention(channelId, targetId), true);
  // Immediate repeat should be blocked by cooldown
  assert.equal(shouldNotifyMention(channelId, targetId), false);
  // Different channel should be allowed
  assert.equal(shouldNotifyMention('ch2', targetId), true);
  // Different user in same channel should be allowed
  assert.equal(shouldNotifyMention(channelId, 'user2'), true);
});

test('handleAfkMessage exits AFK when user speaks after grace period', async () => {
  const userId = 'speaker1';
  await setAfk(userId, 'Ders çalışıyorum', 'Ali', 'g1');

  let replyPayload = null;
  let deleted = false;
  let currentNick = '[AFK] Ali';

  const message = {
    author: { id: userId, bot: false, displayName: 'Ali', tag: 'Ali#0001', displayAvatarURL: () => 'https://example.com/avatar.png' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 'Selam millet ben geldim',
    member: {
      nickname: currentNick,
      user: { username: 'ali_user', displayName: 'Ali' },
      guild: {
        ownerId: 'owner',
        members: {
          me: {
            permissions: { has: () => true },
            roles: { highest: { comparePositionTo: () => 1 } }
          }
        }
      },
      roles: { highest: { comparePositionTo: () => -1 } },
      setNickname: async (n) => { currentNick = n; }
    },
    mentions: { users: new Map() },
    reply: async (p) => {
      replyPayload = p;
      return { delete: async () => { deleted = true; } };
    }
  };

  // 1. Immediately sending a message within grace period should NOT remove AFK
  await handleAfkMessage(message);
  assert.equal(isAfk(userId), true);
  assert.equal(replyPayload, null);

  // 2. Fast forward AFK start time past grace period
  const record = getAfk(userId);
  sqlite.prepare('UPDATE afk_users SET created_at = ? WHERE user_id = ?').run(Date.now() - (AFK_GRACE_PERIOD_MS + 2000), userId);

  // Now message should trigger AFK return
  await handleAfkMessage(message);
  assert.equal(isAfk(userId), false);
  assert.ok(replyPayload);
  assert.equal(currentNick, 'Ali');
});

test('handleAfkMessage does not remove AFK if message is the afk command', async () => {
  const userId = 'afk_cmd_user';
  await setAfk(userId, 'Gidiyorum');

  const record = getAfk(userId);
  sqlite.prepare('UPDATE afk_users SET created_at = ? WHERE user_id = ?').run(Date.now() - 10000, userId);

  const message = {
    author: { id: userId, bot: false },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 'l!afk baska sebep',
    mentions: { users: new Map() },
    reply: async () => {}
  };

  await handleAfkMessage(message);
  assert.equal(isAfk(userId), true);
});

test('handleAfkMessage notifies when mentioning an AFK user', async () => {
  const afkUserId = 'afk_target_99';
  await setAfk(afkUserId, 'Film izliyorum');

  let mentionReply = null;
  const targetUser = {
    id: afkUserId,
    bot: false,
    displayName: 'Mehmet',
    tag: 'Mehmet#1234',
    displayAvatarURL: () => 'https://example.com/mehmet.png'
  };

  const message = {
    author: { id: 'author123', bot: false },
    guild: { id: 'g1' },
    channel: { id: 'ch_unique_1' },
    content: '<@afk_target_99> bakar mısın',
    mentions: {
      users: new Map([[afkUserId, targetUser]])
    },
    reply: async (p) => {
      mentionReply = p;
      return { delete: async () => {} };
    }
  };

  await handleAfkMessage(message);
  assert.ok(mentionReply);
  assert.ok(mentionReply.flags & 32768); // IsComponentsV2
});

test('payload generators output valid Components V2 structures', () => {
  const mockUser = {
    tag: 'Test#0001',
    displayName: 'TestUser',
    displayAvatarURL: () => 'https://example.com/avatar.png'
  };

  const setPayload = buildAfkSetPayload(mockUser, 'Test sebep', Date.now());
  assert.ok(setPayload.flags & 32768);
  assert.equal(setPayload.components[0].type, 17);
  // Discord Components V2 Section must have between 1 and 3 text display components
  const setSection = setPayload.components[0].components[0];
  assert.equal(setSection.type, 9);
  assert.ok(setSection.components.length >= 1 && setSection.components.length <= 3);

  const returnPayload = buildAfkReturnPayload(mockUser, {
    userId: '1',
    reason: 'Test sebep',
    originalNickname: null,
    originalGuildId: null,
    createdAt: Date.now() - 60000
  });
  assert.ok(returnPayload.flags & 32768);
  assert.equal(returnPayload.components[0].type, 17);
  const returnSection = returnPayload.components[0].components[0];
  assert.equal(returnSection.type, 9);
  assert.ok(returnSection.components.length >= 1 && returnSection.components.length <= 3);

  const mentionPayload = buildAfkMentionPayload(mockUser, {
    userId: '1',
    reason: 'Test sebep',
    originalNickname: null,
    originalGuildId: null,
    createdAt: Date.now() - 60000
  });
  assert.ok(mentionPayload.flags & 32768);
  assert.equal(mentionPayload.components[0].type, 17);
  const mentionSection = mentionPayload.components[0].components[0];
  assert.equal(mentionSection.type, 9);
  assert.ok(mentionSection.components.length >= 1 && mentionSection.components.length <= 3);
});

test('AFK reads observe updates and removals from another shard', async () => {
  await setAfk('cross-shard', 'old');
  sqlite.prepare('UPDATE afk_users SET reason = ? WHERE user_id = ?').run('new', 'cross-shard');
  assert.equal(getAfk('cross-shard').reason, 'new');
  sqlite.prepare('DELETE FROM afk_users WHERE user_id = ?').run('cross-shard');
  assert.equal(isAfk('cross-shard'), false);
});

test('AFK removal returns a record only once across concurrent handlers', async () => {
  await setAfk('concurrent-afk', 'away');
  const removed = await Promise.all([removeAfk('concurrent-afk'), removeAfk('concurrent-afk')]);
  assert.equal(removed.filter(Boolean).length, 1);
});

test('AFK refresh preserves original nickname in the returned state', async () => {
  await setAfk('refresh-afk', 'first', 'Original', 'guild-a');
  await setAfk('refresh-afk', 'second');
  assert.equal(getAfk('refresh-afk').originalNickname, 'Original');
  assert.equal(getAfk('refresh-afk').originalGuildId, 'guild-a');
});
