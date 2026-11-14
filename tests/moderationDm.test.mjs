import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const directory = mkdtempSync(join(tmpdir(), 'lexnay-ceza-dm-'));
process.env.SQLITE_PATH = join(directory, 'test.sqlite');
const dm = await import('../src/utils/moderationDmService.ts');
const { sqlite, closeDatabase } = await import('../src/database/index.ts');
after(async () => { await closeDatabase(); rmSync(directory, { recursive: true, force: true }); });
function fixture(guildId = '840000000000000001') {
 const sent = [], user = { id: '840000000000000002', bot: false, send: async p => { sent.push(p); return { id: 'dm' }; } };
 const guild = { id: guildId, name: 'Deneme Sunucusu', client: { users: { fetch: async () => user } } };
 return { guild, user, sent };
}
const input = (key, extra = {}) => ({ key, targetId: '840000000000000002', actorId: '840000000000000003', action: 'warn', reason: 'Kural ihlali', phase: 'after', ...extra });
test('settings are guild scoped, validated and revision protected', async () => {
 const initial = await dm.getModerationDmSettings('a'); assert.equal(initial.enabled, true);
 await dm.saveModerationDmSettings('a', { enabled: false }, initial.revision);
 assert.equal((await dm.getModerationDmSettings('b')).enabled, true);
 await assert.rejects(dm.saveModerationDmSettings('a', { enabled: true }, initial.revision), /değiş/);
 await assert.rejects(dm.saveModerationDmSettings('a', { template: '{bilinmeyen}' }), /değişken/);
});
test('disabled DM performs no recipient lookup and repeat/concurrent operation sends once', async () => {
 const f = fixture(); await dm.saveModerationDmSettings(f.guild.id, { enabled: false });
 f.guild.client.users.fetch = async () => { throw Error('must not fetch'); };
 const disabled = await dm.sendModerationDm(f.guild, input('disabled')); assert.equal(disabled.status, 'disabled');
 await dm.saveModerationDmSettings(f.guild.id, { enabled: true }); f.guild.client.users.fetch = async () => f.user;
 await Promise.all([dm.sendModerationDm(f.guild, input('once')), dm.sendModerationDm(f.guild, input('once'))]);
 assert.equal(f.sent.length, 1);
 assert.equal(f.sent[0].flags, 32768); assert.equal(f.sent[0].embeds, undefined);
 assert.deepEqual(f.sent[0].allowedMentions.parse, []);
 f.guild.client.users.fetch = async () => { await dm.saveModerationDmSettings(f.guild.id, { enabled: false }); return f.user; };
 assert.equal((await dm.sendModerationDm(f.guild, input('race-off'))).status, 'disabled');
 assert.equal(f.sent.length, 1);
});
test('template interpolation is one pass and before-action wording never claims a completed ban', async () => {
 const f = fixture('840000000000000011');
 await dm.saveModerationDmSettings(f.guild.id, { template: '{durum}\n{sebep}\n{sunucu}' });
 await dm.sendModerationDm(f.guild, input('before', { action: 'ban', phase: 'before', reason: '{yetkili} @everyone' }));
 const text = JSON.stringify(f.sent[0]); assert.match(text, /Uygulanacak/); assert.match(text, /\{yetkili\}/);
 assert.match(JSON.stringify(dm.renderModerationDm(f.guild, '{sebep}', input('preview-before', { phase: 'before' }))), /Uygulanacak/);
 assert.ok(text.length < 4000);
});
test('failed deliveries preserve actual Discord error codes and never throw into the punishment', async () => {
 const f = fixture('840000000000000021');
 for (const code of [50007, 50013]) {
  f.user.send = async () => { throw { code, message: 'denied' }; };
  const result = await dm.sendModerationDm(f.guild, input(`failure-${code}`));
  assert.equal(result.status, 'failed'); assert.equal(result.errorCode, code);
  const row = sqlite.prepare('SELECT status,error_code FROM moderation_dm_deliveries WHERE id=?').get(`failure-${code}`);
  assert.equal(row.status, 'failed'); assert.equal(row.error_code, code);
 }
});

test('failed delivery uses configured V2 moderation log without needing EmbedLinks', async () => {
 const { saveGuildLogSettings } = await import('../src/utils/guildLogSettings.ts');
 const { flushGuildLogs } = await import('../src/utils/guildLogDelivery.ts');
 const { PermissionsBitField, PermissionFlagsBits: P } = await import('discord.js');
 const f = fixture('840000000000000031'), logged = [], channelId = '840000000000000032';
 f.guild.members = { me: { id: 'bot' } };
 const channel = { id: channelId, type: 0, guild: f.guild, isTextBased: () => true, isSendable: () => true, permissionsFor: () => new PermissionsBitField(P.ViewChannel | P.SendMessages), send: async p => logged.push(p) };
 f.guild.channels = { cache: new Map([[channelId, channel]]), fetch: async () => channel };
 await saveGuildLogSettings({ guildId: f.guild.id, enabled: true, channelId, channels: {}, disabledEvents: [], updatedAt: new Date() });
 f.user.send = async () => { throw { code: 50007 }; };
 await dm.sendModerationDm(f.guild, input('failure-logged')); await flushGuildLogs();
 assert.equal(logged.length, 1); assert.equal(logged[0].flags, 32768); assert.equal(logged[0].embeds, undefined);
 assert.match(JSON.stringify(logged[0]), /Ceza DM Gönderilemedi/); assert.match(JSON.stringify(logged[0]), /50007/);
});

test('pending deliveries are not retried, guild keys are isolated, and bot accounts are skipped', async () => {
 const a = fixture('840000000000000041'), b = fixture('840000000000000042');
 let release;
 a.user.send = async p => { a.sent.push(p); await new Promise(resolve => { release = resolve; }); };
 const first = dm.sendModerationDm(a.guild, input('pending-audit'));
 while (!release) await new Promise(resolve => setImmediate(resolve));
 assert.equal((await dm.sendModerationDm(a.guild, input('pending-audit'))).status, 'pending');
 assert.equal(a.sent.length, 1);
 assert.equal((await dm.sendModerationDm(b.guild, input('pending-audit'))).status, 'sent');
 release(); assert.equal((await first).status, 'sent');
 assert.equal((await dm.sendModerationDm(a.guild, input('pending-audit'))).status, 'sent');
 assert.equal(a.sent.length, 1);
 b.user.bot = true;
 assert.equal((await dm.sendModerationDm(b.guild, input('bot-audit'))).status, 'skipped');
 assert.equal(b.sent.length, 1);
 assert.equal((await dm.sendModerationDm(b.guild, input('other-test', { test: true }))).status, 'skipped');
});

test('the member is never told which staff member acted, in the default or in saved templates', async () => {
 const f = fixture('840000000000000012');
 const actorId = '850000000000000099';
 const withActor = input('anon', { actorId });
 const rendered = JSON.stringify(dm.renderModerationDm(f.guild, dm.defaultModerationDmTemplate, withActor));
 assert.ok(!rendered.includes(actorId), 'the default template does not carry the actor');
 assert.ok(!/Yetkili:/.test(rendered), 'and has no staff line');
 const legacy = JSON.stringify(dm.renderModerationDm(f.guild, 'İşlemi yapan: {yetkili}', withActor));
 assert.ok(!legacy.includes(actorId), 'a saved template that still uses {yetkili} stays anonymous');
 assert.match(legacy, /Sunucu yetkilisi/);
});
