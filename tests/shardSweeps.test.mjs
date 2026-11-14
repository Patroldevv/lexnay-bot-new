import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Collection } from 'discord.js';
const directory = mkdtempSync(join(tmpdir(), 'lexnay-shard-sweep-'));
process.env.SQLITE_PATH = join(directory, 'test.sqlite');
const { db, closeDatabase } = await import('../src/database/index.ts');
const { moderationCases, giveaways } = await import('../src/database/schema/index.ts');
const { sweepExpiredModerationCases } = await import('../src/utils/moderationActions.ts');
const { sweepExpiredMuteCases } = await import('../src/utils/muteActions.ts');
const { sweepExpiredGiveaways } = await import('../src/utils/giveawayPanel.ts');
after(async () => { await closeDatabase(); rmSync(directory, { recursive: true, force: true }); });
for (const [kind, sweep] of [['tempban', sweepExpiredModerationCases], ['mute', sweepExpiredMuteCases]]) {
  test(`${kind} expiry never fetches guilds owned by another shard`, async () => {
    await db.insert(moderationCases).values({ id: kind, guildId: 'foreign', caseNumber: 1, type: kind, targetId: 'target', moderatorId: 'mod', reason: 'test', durationMs: 1000, createdAt: new Date(0), expiresAt: new Date(1000) });
    let fetched = false;
    const client = { shard: { ids: [0] }, guilds: { cache: new Collection(), fetch: async () => { fetched = true; return null; } } };
    assert.equal(await sweep(client), 0);
    assert.equal(fetched, false);
  });
}
test('giveaway recovery does not cancel another shard’s orphaned giveaway', async () => {
  await db.insert(giveaways).values({ id: 'foreign-giveaway', guildId: 'foreign', channelId: 'channel', createdBy: 'creator', prize: 'Prize', status: 'active', requirements: {}, boostRules: {}, startsAt: new Date(0), endsAt: new Date(1000), updatedAt: new Date(0) });
  const client = { shard: { ids: [0] }, guilds: { cache: new Collection() } };
  await sweepExpiredGiveaways(client);
  const row = await db.query.giveaways.findFirst();
  assert.equal(row.status, 'active');
});
test('giveaway recovery still processes an owned guild while foreign records remain untouched', async () => {
  await db.insert(giveaways).values({ id: 'owned-giveaway', guildId: 'owned', channelId: 'channel', createdBy: 'creator', prize: 'Prize', status: 'active', requirements: {}, boostRules: {}, startsAt: new Date(0), endsAt: new Date(1000), updatedAt: new Date(0) });
  const client = { shard: { ids: [0] }, guilds: { cache: new Collection([['owned', {}]]) } };
  await sweepExpiredGiveaways(client);
  const rows = await db.query.giveaways.findMany();
  assert.equal(rows.find(row => row.id === 'owned-giveaway').status, 'cancelled');
  assert.equal(rows.find(row => row.id === 'foreign-giveaway').status, 'active');
});
