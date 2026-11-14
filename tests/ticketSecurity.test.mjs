import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Collection } from 'discord.js';
const directory = mkdtempSync(join(tmpdir(), 'lexnay-ticket-security-'));
process.env.SQLITE_PATH = join(directory, 'test.sqlite');
const { db, closeDatabase } = await import('../src/database/index.ts');
const { tickets } = await import('../src/database/schema/tickets.ts');
const { getTicketSettings, getTicketById } = await import('../src/utils/ticketService.ts');
const { handleTicketComponent } = await import('../src/utils/ticketPanel.ts');
after(async () => { await closeDatabase(); rmSync(directory, { recursive: true, force: true }); });
function interaction(customId, { staff = false, staleStaff = false, channelId = 'channel-a' } = {}) {
  const replies = [];
  const guild = { id: 'guild-a', ownerId: 'owner' };
  const member = { id: 'actor', guild, permissions: { has: () => staff }, roles: { cache: new Collection() } };
  guild.members = { fetch: async () => member };
  return { customId, guild, user: { id: 'actor' }, member: staleStaff ? { ...member, permissions: { has: () => true } } : member,
    channel: { id: channelId, isTextBased: () => true, send: async () => {} }, channelId,
    isButton: () => true, isStringSelectMenu: () => false, isRoleSelectMenu: () => false,
    isChannelSelectMenu: () => false, isModalSubmit: () => false,
    reply: async p => replies.push(p), update: async p => replies.push(p), replies };
}
test('ordinary members cannot toggle ticket settings from a shared panel', async () => {
  await getTicketSettings('guild-a');
  const source = interaction('lexnay-tk:settings-toggle');
  await handleTicketComponent(source, {});
  assert.equal((await getTicketSettings('guild-a')).enabled, true);
  assert.equal(source.replies[0].ephemeral, true);
});
test('ticket permission checks use current membership after staff access is revoked', async () => {
  const source = interaction('lexnay-tk:settings-dm-toggle', { staleStaff: true });
  await handleTicketComponent(source, {});
  assert.equal((await getTicketSettings('guild-a')).dmTranscript, true);
});
test('ticket actions reject another channel even for staff', async () => {
  await db.insert(tickets).values({ id: 'ticket-a', guildId: 'guild-a', channelId: 'channel-a', userId: 'creator', categoryId: 'category-a', ticketNumber: 1 });
  const source = interaction('lexnay-tk:claim:ticket-a', { staff: true, channelId: 'channel-b' });
  await handleTicketComponent(source, {});
  assert.equal((await getTicketById('ticket-a')).claimedByUserId, null);
});
test('ordinary members cannot open ticket member management forms', async () => {
  const source = interaction('lexnay-tk:member-modal:ticket-a');
  let shown = false;
  source.showModal = async () => { shown = true; };
  await handleTicketComponent(source, {});
  assert.equal(shown, false);
  assert.equal(source.replies[0].ephemeral, true);
});
test('current staff can still change ticket settings', async () => {
  const source = interaction('lexnay-tk:settings-toggle', { staff: true });
  await handleTicketComponent(source, {});
  assert.equal((await getTicketSettings('guild-a')).enabled, false);
});
test('current staff can claim a ticket in its own channel', async () => {
  const source = interaction('lexnay-tk:claim:ticket-a', { staff: true });
  await handleTicketComponent(source, {});
  assert.equal((await getTicketById('ticket-a')).claimedByUserId, 'actor');
});
test('simultaneous staff claims choose exactly one assignee', async () => {
  const { claimTicket } = await import('../src/utils/ticketService.ts');
  await db.insert(tickets).values({ id: 'race-ticket', guildId: 'guild-a', channelId: 'channel-a', userId: 'creator', categoryId: 'category-a', ticketNumber: 2 });
  const channel = { send: async () => {} };
  const results = await Promise.all([claimTicket('race-ticket', { id: 'staff-a' }, channel), claimTicket('race-ticket', { id: 'staff-b' }, channel)]);
  assert.equal(results.filter(result => result.success).length, 1);
});
test('feedback cannot be submitted on behalf of the ticket creator', async () => {
  const { ticketFeedbacks } = await import('../src/database/schema/tickets.ts');
  const source = interaction('lexnay-tk:rate:ticket-a:5');
  await handleTicketComponent(source, {});
  assert.equal((await db.select().from(ticketFeedbacks)).length, 0);
});
