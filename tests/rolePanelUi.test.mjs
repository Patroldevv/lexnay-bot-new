import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Collection, PermissionsBitField, PermissionFlagsBits as P } from 'discord.js';
const directory = mkdtempSync(join(tmpdir(), 'lexnay-role-ui-'));
process.env.SQLITE_PATH = join(directory, 'db.sqlite');
const admin = await import('../src/utils/rolePanelAdmin.ts');
const publicUi = await import('../src/utils/rolePanelPublic.ts');
const service = await import('../src/utils/rolePanelService.ts');
const { closeDatabase } = await import('../src/database/index.ts');
after(async () => { await closeDatabase(); rmSync(directory, { recursive: true, force: true }); });
let sequence = 830000000000000000n;
function fixture(count = 121) {
  const guildId = String(++sequence), managerId = String(++sequence), userId = String(++sequence);
  const roles = new Collection(), channels = new Collection(), replies = [];
  for (let i = 0; i < count; i++) {
    const id = String(++sequence); roles.set(id, { id, name: `Rol-${i}`, position: count - i, managed: false, permissions: new PermissionsBitField(), comparePositionTo(other) { return this.position - other.position; } });
    const cid = String(++sequence); channels.set(cid, { id: cid, name: `kanal-${i}`, type: 0, position: i, permissionsFor: () => new PermissionsBitField(P.ViewChannel | P.SendMessages), isSendable: () => true, send: async () => ({ id: 'public-message' }), messages: { fetch: async () => ({ id: 'public-message', edit: async () => ({ id: 'public-message' }) }) } });
  }
  const manager = { id: managerId, user: { bot: false }, permissions: new PermissionsBitField(P.ManageGuild | P.ManageRoles), roles: { highest: { position: 1000 }, cache: new Collection() } };
  const user = { id: userId, user: { bot: false }, roles: { cache: new Collection(), add: async id => user.roles.cache.set(id, roles.get(id)), remove: async id => user.roles.cache.delete(id) } };
  const me = { id: 'bot', permissions: new PermissionsBitField(P.ManageRoles), roles: { highest: { position: 1000 } } };
  const guild = { id: guildId, ownerId: 'owner', members: { me, fetchMe: async () => me, fetch: async arg => { const id = typeof arg === 'string' ? arg : arg.user; return id === managerId ? manager : user; } }, roles: { fetch: async id => id ? roles.get(id) : roles }, channels: { fetch: async id => id ? channels.get(id) : channels } };
  const source = { guild, author: manager, reply: async p => { replies.push(p); return { id: 'admin-message' }; } };
  return { guild, manager, user, roles, channels, source, replies };
}
const children = p => p.components[0].components.flatMap(c => c.components ?? []);
const button = (p, name) => children(p).find(c => c.label === name);
const menus = p => children(p).filter(c => c.type === 3);
function interaction(f, control, owner = f.manager, message = 'admin-message') {
  const replies = [], i = { replies, id: String(++sequence), guild: f.guild, guildId: f.guild.id, channelId: [...f.channels.keys()][0], user: owner, customId: control.custom_id, message: { id: message }, deferred: false, replied: false,
    isButton: () => true, isStringSelectMenu: () => false, isModalSubmit: () => false,
    reply: async p => { i.replied = true; replies.push(p); }, editReply: async p => { replies.push(p); return { id: message === 'public-message' ? 'personal-message' : message }; }, followUp: async p => replies.push(p),
    deferUpdate: async () => { i.deferred = true; }, deferReply: async p => { i.deferred = true; i.deferOptions = p; }, fetchReply: async () => ({ id: message === 'public-message' ? 'personal-message' : message }) };
  return i;
}
async function press(f, payload, name) { const i = interaction(f, button(payload, name)); await admin.handleRolePanelAdmin(i); return i.replies.at(-1); }
async function choose(f, payload, values, group = 0) { const i = interaction(f, menus(payload)[group]); i.isButton = () => false; i.isStringSelectMenu = () => true; i.values = values; await admin.handleRolePanelAdmin(i); return i.replies.at(-1); }

test('admin role/channel pickers paginate 121 choices with four menus and preserve other groups/pages', async () => {
  const f = fixture(); await admin.showRolePanelAdmin(f.source);
  let p = await press(f, f.replies[0], 'Menü Paneli Oluştur');
  p = await press(f, p, 'Sunulan Roller');
  assert.deepEqual(menus(p).map(m => m.options.length), [15, 15, 15, 15]);
  const first = menus(p)[0].options[0].value, fourth = menus(p)[3].options[0].value;
  p = await choose(f, p, [first], 0); p = await choose(f, p, [fourth], 3);
  p = await press(f, p, 'Sonraki'); const second = menus(p)[0].options[0].value;
  p = await choose(f, p, [second]);
  p = await press(f, p, 'Sonraki'); assert.deepEqual(menus(p).map(m => m.options.length), [1]);
  p = await press(f, p, 'Önceki'); p = await press(f, p, 'Önceki');
  assert.equal(menus(p)[0].options[0].default, true); assert.equal(menus(p)[3].options[0].default, true);
  const forged = await choose(f, p, [fourth], 0); assert.match(JSON.stringify(forged), /bu menüde bulunmuyor/);
  const record = service.listRolePanels(f.guild.id)[0];
  assert.deepEqual(new Set(record.draft.roleIds), new Set([first, fourth, second]));
  // Reopen after rejected selection; recovering controls remain bound to original admin message.
  p = await press(f, forged, 'Yenile'); p = await press(f, p, 'Panele Dön'); p = await press(f, p, 'Yayın Kanalı');
  assert.deepEqual(menus(p).map(m => m.options.length), [15, 15, 15, 15]);
  p = await press(f, p, 'Sonraki'); p = await press(f, p, 'Sonraki');
  const last = menus(p)[0].options[0].value; p = await choose(f, p, [last]);
  assert.equal(service.getRolePanel(f.guild.id, record.id).draft.channelId, last);
  f.channels.clear(); p = await press(f, p, 'Listeyi Yenile'); assert.equal(menus(p).length, 0); assert.equal(button(p, 'Sonraki').disabled, true);
});

test('admin controls block outsiders, wrong message and revoked authority', async () => {
  const f = fixture(3); await admin.showRolePanelAdmin(f.source); const control = button(f.replies[0], 'Menü Paneli Oluştur');
  for (const mode of ['outsider', 'message', 'revoked']) {
    const i = interaction(f, control, mode === 'outsider' ? f.user : f.manager, mode === 'message' ? 'elsewhere' : 'admin-message');
    if (mode === 'revoked') f.manager.permissions = new PermissionsBitField();
    await admin.handleRolePanelAdmin(i);
    assert.equal(service.listRolePanels(f.guild.id).length, 0);
  }
});

test('persistent public message opens personal pagination and changes only the caller roles', async () => {
  const f = fixture(70), ids = [...f.roles.keys()];
  let r = await service.createRolePanel(f.guild, f.manager.id, 'menu');
  r = await service.saveRolePanel(f.guild, f.manager.id, r.id, { roleIds: ids, channelId: [...f.channels.keys()][0] }, r.revision);
  r = await service.publishRolePanel(f.guild, f.manager.id, r.id, r.revision, publicUi.renderPublishedRolePanel);
  const published = publicUi.renderPublishedRolePanel(service.getRolePanel(f.guild.id, r.id), f.roles);
  assert.equal(published.flags, 32768); assert.equal(published.embeds, undefined);
  assert.equal(/\p{Extended_Pictographic}/u.test(JSON.stringify(published)), false);
  assert.deepEqual(menus(published).map(m => m.options.length), [15, 15, 15, 15]);
  const wrong = interaction(f, button(published, 'Rollerimi Yönet'), f.user, 'copied-message');
  await publicUi.handlePublicRoleComponent(wrong); assert.match(JSON.stringify(wrong.replies), /yayınlandığı mesaja/);
  const opened = interaction(f, button(published, 'Rollerimi Yönet'), f.user, 'public-message');
  await publicUi.handlePublicRoleComponent(opened); assert.equal(opened.deferOptions.flags, 64);
  let p = opened.replies.at(-1);
  const next = interaction(f, button(p, 'Sonraki'), f.user, 'personal-message'); await publicUi.handlePublicRoleComponent(next); p = next.replies.at(-1);
  assert.deepEqual(menus(p).map(m => m.options.length), [10]);
  const selected = interaction(f, menus(p)[0], f.user, 'personal-message'); selected.isButton = () => false; selected.isStringSelectMenu = () => true; selected.values = [ids[65]];
  await publicUi.handlePublicRoleComponent(selected); p = selected.replies.at(-1);
  assert.equal(f.user.roles.cache.has(ids[65]), true);
  assert.equal(menus(p)[0].options.find(o => o.value === ids[65]).default, true);
  const stolen = interaction(f, button(p, 'Önceki'), f.manager, 'personal-message'); await publicUi.handlePublicRoleComponent(stolen); assert.match(JSON.stringify(stolen.replies), /sana ait değil/);
  const stale = interaction(f, menus(next.replies.at(-1))[0], f.user, 'personal-message'); stale.isButton = () => false; stale.isStringSelectMenu = () => true; stale.values = [];
  await publicUi.handlePublicRoleComponent(stale); assert.equal(f.user.roles.cache.has(ids[65]), true);
});

test('button view stays within component limits and delete confirmation preserves member roles', async () => {
  const f = fixture(25); let r = await service.createRolePanel(f.guild, f.manager.id, 'buttons');
  r = await service.saveRolePanel(f.guild, f.manager.id, r.id, { roleIds: [...f.roles.keys()], channelId: [...f.channels.keys()][0] }, r.revision);
  r = await service.publishRolePanel(f.guild, f.manager.id, r.id, r.revision, publicUi.renderPublishedRolePanel);
  const p = publicUi.renderPublishedRolePanel(r, f.roles);
  const rows = p.components[0].components.filter(c => c.type === 1);
  assert.deepEqual(rows.map(row => row.components.length), [5, 5, 5, 5, 1]);
  const firstRole = [...f.roles.keys()][0]; f.user.roles.cache.set(firstRole, f.roles.get(firstRole));
  await admin.showRolePanelAdmin(f.source); let a = await choose(f, f.replies.at(-1), [r.id]);
  a = await press(f, a, 'Sil'); assert.ok(button(a, 'Paneli Sil'));
  await press(f, a, 'Paneli Sil');
  assert.equal(service.listRolePanels(f.guild.id).length, 0);
  assert.equal(f.user.roles.cache.has(firstRole), true);
});

test('single-role personal menus remain valid when the member already owns several panel roles', async () => {
  const f = fixture(20), ids = [...f.roles.keys()];
  let r = await service.createRolePanel(f.guild, f.manager.id, 'menu');
  r = await service.saveRolePanel(f.guild, f.manager.id, r.id, { roleIds: ids, mode: 'single', maxRoles: 1, channelId: [...f.channels.keys()][0] }, r.revision);
  r = await service.publishRolePanel(f.guild, f.manager.id, r.id, r.revision, publicUi.renderPublishedRolePanel);
  for (const id of [ids[0], ids[1], ids[16]]) f.user.roles.cache.set(id, f.roles.get(id));
  const payload = publicUi.renderPublishedRolePanel(r, f.roles);
  const i = interaction(f, button(payload, 'Rollerimi Yönet'), f.user, 'public-message');
  await publicUi.handlePublicRoleComponent(i);
  const options = menus(i.replies.at(-1)).flatMap(m => m.options);
  assert.equal(options.filter(o => o.default).length, 1);
});

test('successful role mutation keeps its result and offers safe refresh when the personal view fails', async () => {
  const f = fixture(2), ids = [...f.roles.keys()];
  let r = await service.createRolePanel(f.guild, f.manager.id, 'buttons');
  r = await service.saveRolePanel(f.guild, f.manager.id, r.id, { roleIds: ids, channelId: [...f.channels.keys()][0] }, r.revision);
  r = await service.publishRolePanel(f.guild, f.manager.id, r.id, r.revision, publicUi.renderPublishedRolePanel);
  const p = publicUi.renderPublishedRolePanel(r, f.roles), fetch = f.guild.members.fetch;
  f.user.roles.add = async id => {
    f.user.roles.cache.set(id, f.roles.get(id));
    f.guild.members.fetch = async arg => { if ((typeof arg === 'string' ? arg : arg.user) === f.user.id) throw Error('network'); return fetch(arg); };
  };
  const i = interaction(f, children(p).find(c => c.custom_id?.endsWith(':b-0')), f.user, 'public-message');
  await publicUi.handlePublicRoleComponent(i);
  const fallback = i.replies.at(-1);
  assert.equal(f.user.roles.cache.has(ids[0]), true);
  assert.match(JSON.stringify(fallback), /1 rol eklendi/);
  assert.ok(button(fallback, 'Yenile'));
  f.guild.members.fetch = fetch;
  const refreshed = interaction(f, button(fallback, 'Yenile'), f.user, 'personal-message');
  await publicUi.handlePublicRoleComponent(refreshed);
  assert.equal(f.user.roles.cache.has(ids[0]), true);
  assert.ok(button(refreshed.replies.at(-1), 'Önceki'));
});

test('a failed acknowledgement never leaves a personal session permanently busy', async () => {
  const f = fixture(2); let r = await service.createRolePanel(f.guild, f.manager.id, 'menu');
  r = await service.saveRolePanel(f.guild, f.manager.id, r.id, { roleIds: [...f.roles.keys()], channelId: [...f.channels.keys()][0] }, r.revision);
  r = await service.publishRolePanel(f.guild, f.manager.id, r.id, r.revision, publicUi.renderPublishedRolePanel);
  const pub = publicUi.renderPublishedRolePanel(r, f.roles), i = interaction(f, button(pub, 'Rollerimi Yönet'), f.user, 'public-message');
  await publicUi.handlePublicRoleComponent(i);
  const control = button(i.replies.at(-1), 'Yenile');
  const failed = interaction(f, control, f.user, 'personal-message');
  failed.deferUpdate = async () => { throw Error('ack failed'); };
  await assert.rejects(publicUi.handlePublicRoleComponent(failed), /ack failed/);
  const retry = interaction(f, control, f.user, 'personal-message');
  await publicUi.handlePublicRoleComponent(retry);
  assert.ok(button(retry.replies.at(-1), 'Önceki'));
});

test('admin button/select interactions acknowledge before fresh member REST requests', async () => {
  const f = fixture(2); await admin.showRolePanelAdmin(f.source);
  const i = interaction(f, button(f.replies[0], 'Menü Paneli Oluştur'));
  const fetch = f.guild.members.fetch;
  f.guild.members.fetch = async arg => { assert.equal(i.deferred, true, 'REST requests may outlast the Discord acknowledgement deadline'); return fetch(arg); };
  await admin.handleRolePanelAdmin(i);
  assert.equal(service.listRolePanels(f.guild.id).length, 1);
});
