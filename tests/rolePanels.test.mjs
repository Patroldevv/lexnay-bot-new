import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Collection, PermissionsBitField, PermissionFlagsBits as P } from 'discord.js';
const directory = mkdtempSync(join(tmpdir(), 'lexnay-self-roles-'));
process.env.SQLITE_PATH = join(directory, 'db.sqlite');
const service = await import('../src/utils/rolePanelService.ts');
const { sqlite, closeDatabase } = await import('../src/database/index.ts');
after(async () => { await closeDatabase(); rmSync(directory, { recursive: true, force: true }); });
let sequence = 820000000000000000n;
export function fixture(count = 70) {
  const guildId = String(++sequence), managerId = String(++sequence), userId = String(++sequence), channelId = String(++sequence);
  const roles = new Collection();
  for (let i = 0; i < count; i++) {
    const id = String(++sequence);
    roles.set(id, { id, name: `Rol ${i}`, position: i + 1, managed: false, permissions: new PermissionsBitField(), comparePositionTo(other) { return this.position - other.position; } });
  }
  const manager = { id: managerId, user: { bot: false }, permissions: new PermissionsBitField(P.ManageGuild | P.ManageRoles), roles: { highest: { position: 1000 }, cache: new Collection() } };
  const me = { id: 'bot', permissions: new PermissionsBitField(P.ManageRoles), roles: { highest: { position: 1000 } } };
  const user = { id: userId, user: { bot: false }, roles: { cache: new Collection(), add: async id => { user.roles.cache.set(id, roles.get(id)); }, remove: async id => { user.roles.cache.delete(id); } } };
  const sent = [];
  const message = { id: String(++sequence), edit: async payload => { sent.push(payload); return message; } };
  const channel = { id: channelId, type: 0, name: 'roller', position: 0, isSendable: () => true, isTextBased: () => true, permissionsFor: () => new PermissionsBitField(P.ViewChannel | P.SendMessages), messages: { fetch: async () => message }, send: async payload => { sent.push(payload); return message; } };
  const guild = { id: guildId, ownerId: 'owner', roles: { fetch: async id => id ? roles.get(id) : roles }, members: { me, fetchMe: async () => me, fetch: async arg => { const id = typeof arg === 'string' ? arg : arg.user; return id === managerId ? manager : id === userId ? user : me; } }, channels: { fetch: async id => id ? channel : new Collection([[channel.id, channel]]) } };
  return { guild, manager, user, roles, channel, sent, message };
}
async function live(f, patch = {}) {
  let r = await service.createRolePanel(f.guild, f.manager.id, patch.kind ?? 'menu');
  r = await service.saveRolePanel(f.guild, f.manager.id, r.id, { roleIds: [...f.roles.keys()], channelId: f.channel.id, ...patch }, r.revision);
  return service.publishRolePanel(f.guild, f.manager.id, r.id, r.revision, () => ({ components: [] }));
}
let operation = 0;
const change = (f, r, action, shown, selected) => service.applySelfRoles(f.guild, { id: r.id, revision: r.publishedRevision, userId: f.user.id, interactionId: `op-${++operation}`, action, shown, selected });

test('menu updates only its group; single choice removes other page roles', async () => {
  const f = fixture(), ids = [...f.roles.keys()];
  let r = await live(f);
  await change(f, r, 'menu', ids.slice(0, 15), [ids[0], ids[1]]);
  await change(f, r, 'menu', ids.slice(60, 70), [ids[65]]);
  await change(f, r, 'menu', ids.slice(0, 15), [ids[1]]);
  assert.deepEqual([...f.user.roles.cache.keys()].sort(), [ids[1], ids[65]].sort());
  r = await service.saveRolePanel(f.guild, f.manager.id, r.id, { mode: 'single', maxRoles: 1 }, r.revision);
  r = await service.publishRolePanel(f.guild, f.manager.id, r.id, r.revision, () => ({}));
  await change(f, r, 'menu', ids.slice(0, 15), [ids[3]]);
  assert.deepEqual([...f.user.roles.cache.keys()], [ids[3]]);
});
test('draft edits preserve live settings; old publication and disabled panels cannot change roles', async () => {
  const f = fixture(3), ids = [...f.roles.keys()]; let r = await live(f);
  const draft = await service.saveRolePanel(f.guild, f.manager.id, r.id, { roleIds: [ids[2]], title: 'Yeni' }, r.revision);
  await change(f, r, 'menu', [ids[0]], [ids[0]]);
  assert.equal(f.user.roles.cache.has(ids[0]), true);
  r = await service.publishRolePanel(f.guild, f.manager.id, draft.id, draft.revision, () => ({}));
  await assert.rejects(change(f, { ...r, publishedRevision: r.publishedRevision - 1 }, 'menu', [ids[0]], []), /güncelliğini/);
  await service.setRolePanelActive(f.guild, f.manager.id, r.id, false);
  await assert.rejects(change(f, r, 'menu', [ids[2]], [ids[2]]), /kapalı/);
});
test('add/remove modes, limits, prerequisites and jail are enforced', async () => {
  for (const mode of ['add', 'remove', 'toggle']) {
    const f = fixture(3), ids = [...f.roles.keys()]; const r = await live(f, { kind: 'buttons', mode, maxRoles: 2 });
    f.user.roles.cache.set(ids[0], f.roles.get(ids[0]));
    await change(f, r, 'button', [ids[0]], [ids[0]]);
    assert.equal(f.user.roles.cache.has(ids[0]), mode === 'add');
  }
  const f = fixture(3), ids = [...f.roles.keys()]; let r = await live(f, { maxRoles: 1 });
  await assert.rejects(change(f, r, 'menu', ids, ids.slice(0, 2)), /0–1/);
  r = await service.saveRolePanel(f.guild, f.manager.id, r.id, { requiredRoleIds: [ids[2]], blockedRoleIds: [], roleIds: ids.slice(0, 2) }, r.revision);
  r = await service.publishRolePanel(f.guild, f.manager.id, r.id, r.revision, () => ({}));
  await assert.rejects(change(f, r, 'menu', ids.slice(0, 2), [ids[0]]), /gerekli/);
  f.user.roles.cache.set(ids[2], f.roles.get(ids[2]));
  sqlite.prepare('INSERT INTO jail_entries(guild_id,user_id,case_id,role_id,status,roles_json) VALUES(?,?,?,?,?,?)').run(f.guild.id, f.user.id, 'j', 'role', 'active', '[]');
  await assert.rejects(change(f, r, 'menu', ids.slice(0, 2), [ids[0]]), /Jail/);
});
test('dangerous elevated roles and duplicate interactions are rejected without touching unrelated roles', async () => {
  const f = fixture(3), ids = [...f.roles.keys()], r = await live(f);
  f.user.roles.cache.set('unrelated', {});
  const req = { id: r.id, revision: r.publishedRevision, userId: f.user.id, interactionId: 'unique-discord-id', action: 'button', shown: [ids[0]], selected: [ids[0]] };
  await service.applySelfRoles(f.guild, req);
  await assert.rejects(service.applySelfRoles(f.guild, req), /daha önce/);
  f.roles.get(ids[1]).permissions = new PermissionsBitField(P.ManageRoles);
  await assert.rejects(change(f, r, 'button', [ids[1]], [ids[1]]), /yetkileri değişmiş/);
  assert.equal(f.user.roles.cache.has('unrelated'), true);
  assert.equal(f.user.roles.cache.has(ids[0]), true);
});
test('partial Discord failure reports actual changes and stores audit rather than claiming success', async () => {
  const f = fixture(3), ids = [...f.roles.keys()], r = await live(f, { mode: 'single', maxRoles: 1 });
  f.user.roles.cache.set(ids[0], f.roles.get(ids[0]));
  f.user.roles.add = async () => { throw Error('network'); };
  const result = await change(f, r, 'menu', ids, [ids[1]]);
  assert.equal(result.failed, true);
  assert.deepEqual(result.removed, [ids[0]]);
  assert.equal(result.added.length, 0);
  assert.equal(sqlite.prepare('SELECT status FROM role_panel_operations WHERE panel_id=?').get(r.id).status, 'partial');
});

test('a later role elevation during a multi-operation request is blocked', async () => {
  const f = fixture(3), ids = [...f.roles.keys()], r = await live(f);
  f.user.roles.add = async id => { f.user.roles.cache.set(id, f.roles.get(id)); f.roles.get(ids[1]).permissions = new PermissionsBitField(P.Administrator); };
  const result = await change(f, r, 'menu', ids, ids.slice(0, 2));
  assert.equal(result.failed, true);
  assert.deepEqual(result.added, [ids[0]]);
  assert.equal(f.user.roles.cache.has(ids[1]), false);
});
test('failed publication stays disabled, cannot resume, and a retry repairs it', async () => {
  const f = fixture(2); let r = await live(f);
  r = await service.saveRolePanel(f.guild, f.manager.id, r.id, { title: 'Yenilendi' }, r.revision);
  const fetch = f.channel.messages.fetch;
  f.channel.messages.fetch = async () => { throw Error('network'); };
  await assert.rejects(service.publishRolePanel(f.guild, f.manager.id, r.id, r.revision, () => ({})), /network/);
  assert.equal(service.getRolePanel(f.guild.id, r.id).active, false);
  await assert.rejects(service.setRolePanelActive(f.guild, f.manager.id, r.id, true), /başarıyla/);
  f.channel.messages.fetch = fetch;
  const repaired = await service.publishRolePanel(f.guild, f.manager.id, r.id, r.revision, () => ({}));
  assert.equal(repaired.active, true);
  await assert.rejects(service.setRolePanelActive(f.guild, f.manager.id, r.id, false, r.revision - 1), /değişti/);
});

test('members already above a reduced maximum can remove roles progressively without adding above the cap', async () => {
  const f = fixture(6), ids = [...f.roles.keys()], r = await live(f, { kind: 'buttons', minRoles: 1, maxRoles: 2 });
  for (const id of ids.slice(0, 4)) f.user.roles.cache.set(id, f.roles.get(id));
  await change(f, r, 'button', [ids[0]], [ids[0]]);
  assert.equal(f.user.roles.cache.size, 3);
  await assert.rejects(change(f, r, 'button', [ids[4]], [ids[4]]), /1–2/);
  await change(f, r, 'button', [ids[1]], [ids[1]]);
  assert.equal(f.user.roles.cache.size, 2);
});

test('required role removal during role lookup prevents any mutation', async () => {
  const f = fixture(3), ids = [...f.roles.keys()];
  const r = await live(f, { roleIds: [ids[0]], requiredRoleIds: [ids[2]] });
  f.user.roles.cache.set(ids[2], f.roles.get(ids[2]));
  const fetch = f.guild.roles.fetch;
  f.guild.roles.fetch = async (...args) => { if (args[0] === ids[0]) f.user.roles.cache.delete(ids[2]); return fetch(...args); };
  const result = await change(f, r, 'button', [ids[0]], [ids[0]]);
  assert.equal(result.failed, true);
  assert.equal(f.user.roles.cache.has(ids[0]), false);
});

test('lost access to the publication channel revokes a personal role action', async () => {
  const f = fixture(2), ids = [...f.roles.keys()], r = await live(f);
  f.channel.permissionsFor = member => new PermissionsBitField(member.id === f.user.id ? 0n : P.ViewChannel | P.SendMessages);
  await assert.rejects(change(f, r, 'button', [ids[0]], [ids[0]]), /kanal/);
  assert.equal(f.user.roles.cache.size, 0);
});

test('manager permission loss during publication IO cannot publish and remote stop cannot be overwritten', async () => {
  const f = fixture(2); let r = await live(f, { logChannelId: f.channel.id });
  const originalFetch = f.guild.channels.fetch;
  let calls = 0;
  f.guild.channels.fetch = async (...args) => { const value = await originalFetch(...args); if (++calls === 2) f.manager.permissions = new PermissionsBitField(); return value; };
  await assert.rejects(service.publishRolePanel(f.guild, f.manager.id, r.id, r.revision, () => ({})), /yetkileri gerekir/);
  f.guild.channels.fetch = originalFetch;
  f.manager.permissions = new PermissionsBitField(P.ManageGuild | P.ManageRoles);
  f.message.edit = async () => { sqlite.prepare('UPDATE role_panels SET active=0,revision=revision+1 WHERE id=?').run(r.id); return f.message; };
  await assert.rejects(service.publishRolePanel(f.guild, f.manager.id, r.id, r.revision, () => ({})), /başka işlemden/);
  assert.equal(service.getRolePanel(f.guild.id, r.id).active, false);
});

test('an authorized single-role transition can intentionally replace its own prerequisite role', async () => {
  const f = fixture(3), ids = [...f.roles.keys()];
  const r = await live(f, { mode: 'single', maxRoles: 1, requiredRoleIds: [ids[0]] });
  f.user.roles.cache.set(ids[0], f.roles.get(ids[0]));
  const result = await change(f, r, 'menu', ids, [ids[1]]);
  assert.equal(result.failed, false);
  assert.deepEqual([...f.user.roles.cache.keys()], [ids[1]]);
});
