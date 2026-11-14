import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { PermissionsBitField, PermissionFlagsBits as P } from 'discord.js';
const directory = mkdtempSync(join(tmpdir(), 'lexnay-dm-panel-'));
process.env.SQLITE_PATH = join(directory, 'db.sqlite');
const panel = await import('../src/utils/moderationDmPanel.ts');
const service = await import('../src/utils/moderationDmService.ts');
const { closeDatabase } = await import('../src/database/index.ts');
after(async () => { await closeDatabase(); rmSync(directory, { recursive: true, force: true }); });
let sequence = 850000000000000000n;
function fixture() {
 const id = () => String(++sequence), sent = [], replies = [];
 const manager = { id: id(), permissions: new PermissionsBitField(P.ManageGuild) };
 const guild = { id: id(), name: 'DM Test', ownerId: 'owner', members: { fetch: async () => manager }, client: { users: { fetch: async userId => ({ id: userId, send: async p => sent.push({ userId, payload: p }) }) } } };
 const source = { guild, author: manager, reply: async p => { replies.push(p); return { id: 'dm-panel-message' }; } };
 return { guild, manager, source, replies, sent };
}
const button = (p, name) => p.components[0].components.flatMap(c => c.components ?? []).find(c => c.label === name);
function click(f, control, user = f.manager.id) {
 const replies = [], i = { replies, id: String(++sequence), guild: f.guild, guildId: f.guild.id, user: { id: user }, message: { id: 'dm-panel-message' }, customId: control.custom_id,
 isButton: () => true, isModalSubmit: () => false, deferred: false, replied: false,
 reply: async p => { i.replied = true; replies.push(p); }, update: async p => { i.replied = true; i.updatedOriginal = true; replies.push(p); }, deferUpdate: async () => { i.deferred = true; }, editReply: async p => replies.push(p), followUp: async p => replies.push(p) };
 return i;
}
async function press(f, p, label) { const i = click(f, button(p, label)); await panel.handleModerationDmComponent(i); return i.replies.at(-1); }
test('V2 panel controls settings and binds owner/message/revision/fresh permissions', async () => {
 const f = fixture(); await panel.showModerationDmPanel(f.source); let p = f.replies[0];
 assert.equal(p.flags, 32768); assert.equal(p.embeds, undefined); assert.equal(/\p{Extended_Pictographic}/u.test(JSON.stringify(p)), false);
 const original = button(p, 'Ceza DM Kapat');
 const outsider = click(f, original, '850000000000000999'); await panel.handleModerationDmComponent(outsider);
 assert.equal((await service.getModerationDmSettings(f.guild.id)).enabled, true);
 const wrongMessage = click(f, original); wrongMessage.message.id = 'other'; await panel.handleModerationDmComponent(wrongMessage);
 assert.equal((await service.getModerationDmSettings(f.guild.id)).enabled, true);
 p = await press(f, p, 'Ceza DM Kapat'); assert.equal((await service.getModerationDmSettings(f.guild.id)).enabled, false);
 const stale = click(f, original); await panel.handleModerationDmComponent(stale); assert.match(JSON.stringify(stale.replies), /eski/);
 f.manager.permissions = new PermissionsBitField();
 p = await press(f, p, 'Ceza DM Aç'); assert.match(JSON.stringify(p), /Sunucuyu Yönet/);
 assert.equal((await service.getModerationDmSettings(f.guild.id)).enabled, false);
});
test('template modal saves only current revision and rejects unknown variables', async () => {
 const f = fixture(); await panel.showModerationDmPanel(f.source); let p = f.replies[0], modal;
 const open = click(f, button(p, 'Mesajı Düzenle')); open.showModal = async value => modal = value;
 await panel.handleModerationDmComponent(open); assert.equal(modal.components[0].components[0].style, 2);
 const submit = click(f, { custom_id: modal.custom_id }); submit.isButton = () => false; submit.isModalSubmit = () => true;
 submit.fields = { getTextInputValue: () => '{sunucu}: {islem} — {sebep}' };
 await panel.handleModerationDmComponent(submit); p = submit.replies.at(-1);
 assert.equal((await service.getModerationDmSettings(f.guild.id)).template, '{sunucu}: {islem} — {sebep}');
 const reset = await press(f, p, 'Varsayılan Mesaja Dön'); assert.ok(button(reset, 'Ceza DM Kapat'));
 assert.equal((await service.getModerationDmSettings(f.guild.id)).template, service.defaultModerationDmTemplate);
 await service.saveModerationDmSettings(f.guild.id, { enabled: false });
 const conflicting = await press(f, reset, 'Ceza DM Kapat'); assert.match(JSON.stringify(conflicting), /başka panelden/);
});
test('self test can run with global DM off without changing it and respects cooldown', async () => {
 const f = fixture(); await service.saveModerationDmSettings(f.guild.id, { enabled: false });
 await panel.showModerationDmPanel(f.source); let p = f.replies[0];
 p = await press(f, p, 'Kendime Deneme Gönder');
 assert.equal(f.sent.length, 1); assert.equal(f.sent[0].userId, f.manager.id);
 assert.equal((await service.getModerationDmSettings(f.guild.id)).enabled, false);
 p = await press(f, p, 'Kendime Deneme Gönder'); assert.equal(f.sent.length, 1);
});

test('stale template form recovery stays on the bound original message', async () => {
 const f = fixture(); await panel.showModerationDmPanel(f.source);
 await service.saveModerationDmSettings(f.guild.id, { template: '{sunucu}: {sebep}' });
 const i = click(f, button(f.replies[0], 'Mesajı Düzenle'));
 await panel.handleModerationDmComponent(i);
 assert.equal(i.updatedOriginal, true);
 const p = await press(f, i.replies.at(-1), 'Yenile');
 assert.ok(button(p, 'Mesajı Düzenle'));
 assert.match(JSON.stringify(p), /\{sunucu\}: \{sebep\}/);
});

test('Ceza DM shortcut routes to a separate private settings panel and preserves the punishment message', async () => {
 const { moderationDmEntryButton } = await import('../src/utils/moderationDmEntry.ts');
 const { default: event } = await import('../src/events/interactionCreate.ts');
 const f = fixture(), control = moderationDmEntryButton(f.manager.id);
 assert.equal(control.label, 'Ceza DM'); assert.ok(control.emoji.id);
 const i = click(f, control);
 i.deferReply = async options => { i.deferred = true; i.deferOptions = options; };
 i.fetchReply = async () => ({ id: 'opened-dm-panel' });
 await event.execute({}, i);
 assert.equal(i.deferOptions.flags, 64);
 assert.equal(i.updatedOriginal, undefined);
 assert.equal(i.message.id, 'dm-panel-message');
 const p = i.replies.at(-1); assert.ok(button(p, 'Ceza DM Kapat'));
 const change = click(f, button(p, 'Ceza DM Kapat')); change.message.id = 'opened-dm-panel';
 await panel.handleModerationDmComponent(change);
 assert.equal((await service.getModerationDmSettings(f.guild.id)).enabled, false);
});

test('Ceza DM shortcut cannot be used by a different owner or without current ManageGuild', async () => {
 const { moderationDmEntryButton } = await import('../src/utils/moderationDmEntry.ts');
 const f = fixture(), control = moderationDmEntryButton(f.manager.id);
 const wrongOwner = click(f, control, '850000000000000999');
 await panel.handleModerationDmComponent(wrongOwner); assert.match(JSON.stringify(wrongOwner.replies), /size ait değil/);
 f.manager.permissions = new PermissionsBitField();
 const revoked = click(f, control);
 revoked.deferReply = async () => { revoked.deferred = true; };
 await panel.handleModerationDmComponent(revoked);
 assert.match(JSON.stringify(revoked.replies), /Sunucuyu Yönet/);
 assert.equal(button(revoked.replies.at(-1), 'Ceza DM Kapat'), undefined);
});
