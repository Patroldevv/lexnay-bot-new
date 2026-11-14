import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Collection, PermissionsBitField } from 'discord.js';

const directory = mkdtempSync(join(tmpdir(), 'lexnay-tag-rewards-'));
process.env.SQLITE_PATH = join(directory, 'db.sqlite');
const service = await import('../src/utils/tagRewardService.ts');
const { closeDatabase, sqlite } = await import('../src/database/index.ts');
after(async () => { await closeDatabase(); rmSync(directory, { recursive: true, force: true }); });

function fixture(guildId = '800000000000000101', options = {}) {
  const roleId = options.roleId ?? '800000000000000102';
  const role = { id: roleId, name: 'Tag Üyesi', managed: false, position: 2, permissions: new PermissionsBitField(0n) };
  const roleCache = new Collection(options.hasRole ? [[roleId, role]] : []);
  let adds = 0, removes = 0, sends = 0;
  const member = {
    id: options.userId ?? '800000000000000103',
    guild: { id: guildId, name: 'SomeSub', members: { me: { permissions: new PermissionsBitField('ManageRoles'), roles: { highest: { position: 10 } } } }, roles: { fetch: async id => id === roleId ? role : null }, channels: undefined },
    user: { fetch: async () => ({ primaryGuild: options.primaryGuild ?? { identityEnabled: true, identityGuildId: guildId, tag: 'SOME' } }) },
    roles: { cache: roleCache, add: async r => { adds++; roleCache.set(r.id, r); }, remove: async r => { removes++; roleCache.delete(r.id); } }
  };
  member.guild.members.fetch = async arg => (typeof arg === 'string' ? arg : arg.user) === member.id ? member : member.guild.members.me;
  const channel = { isSendable: () => true, send: async () => { sends++; } };
  member.guild.channels = { fetch: async id => id === '800000000000000104' ? channel : null };
  return { member, role, get adds() { return adds; }, get removes() { return removes; }, get sends() { return sends; } };
}

test('tag rewards default off and match this guild identity rather than tag text', async () => {
  const g = fixture();
  assert.equal((await service.getTagRewardSettings(g.member.guild.id)).enabled, false);
  await service.saveTagRewardSettings(g.member.guild.id, { enabled: true, roleEnabled: true, roleId: g.role.id });
  const other = fixture(g.member.guild.id, { primaryGuild: { identityEnabled: true, identityGuildId: '800000000000000199', tag: 'SOME' } });
  await service.reconcileGuildTag(other.member);
  assert.equal(other.adds, 0);
});

test('repeated update grants configured role and announces only once', async () => {
  const g = fixture();
  const id = g.member.guild.id;
  await service.saveTagRewardSettings(id, { enabled: true, roleEnabled: true, roleId: g.role.id, messageEnabled: true, channelId: '800000000000000104' });
  await service.reconcileGuildTag(g.member);
  await service.reconcileGuildTag(g.member);
  assert.equal(g.adds, 1);
  assert.equal(g.sends, 1);
});

test('tag removal removes the tracked reward role but preserves manually held role', async () => {
  const g = fixture();
  const id = g.member.guild.id;
  await service.saveTagRewardSettings(id, { enabled: true, roleEnabled: true, roleId: g.role.id });
  await service.reconcileGuildTag(g.member);
  g.member.user.fetch = async () => ({ primaryGuild: { identityEnabled: false, identityGuildId: null, tag: null } });
  await service.reconcileGuildTag(g.member);
  assert.equal(g.removes, 1);
  assert.equal(g.member.roles.cache.has(g.role.id), false);

  const manual = fixture('800000000000000111', { hasRole: true });
  await service.saveTagRewardSettings(manual.member.guild.id, { enabled: true, roleEnabled: true, roleId: manual.role.id });
  manual.member.user.fetch = async () => ({ primaryGuild: { identityEnabled: false, identityGuildId: null, tag: null } });
  await service.reconcileGuildTag(manual.member);
  assert.equal(manual.removes, 0);
  assert.equal(manual.member.roles.cache.has(manual.role.id), true);
});

test('panel role changes reconcile existing tracked rewards and stale revisions lose', async () => {
  const g = fixture('800000000000000121');
  const id = g.member.guild.id;
  const settings = await service.getTagRewardSettings(id);
  await service.saveTagRewardSettings(id, { enabled: true, roleEnabled: true, roleId: g.role.id }, settings.revision);
  await service.reconcileGuildTag(g.member);
  const nextRole = { ...g.role, id: '800000000000000122' };
  g.member.guild.roles.fetch = async roleId => roleId === nextRole.id ? nextRole : roleId === g.role.id ? g.role : null;
  const beforeChange = await service.getTagRewardSettings(id);
  await service.saveTagRewardSettings(id, { roleId: nextRole.id }, beforeChange.revision);
  await service.reconcileTrackedGuildTagRoles(g.member.guild);
  assert.equal(g.member.roles.cache.has(g.role.id), false);
  assert.equal(g.member.roles.cache.has(nextRole.id), true);
  await assert.rejects(service.saveTagRewardSettings(id, { enabled: false }, beforeChange.revision), /başka bir panelden/);
});

test('failed fresh profile lookup never removes a tracked role using stale cache', async () => {
  const g = fixture('800000000000000131');
  await service.saveTagRewardSettings(g.member.guild.id, { enabled: true, roleEnabled: true, roleId: g.role.id });
  await service.reconcileGuildTag(g.member);
  g.member.user.fetch = async () => { throw Error('network'); };
  await assert.rejects(service.reconcileGuildTag(g.member), /network/);
  assert.equal(g.removes, 0);
});

test('disabled untracked guilds skip profile requests and bots never receive rewards', async () => {
  const g = fixture('800000000000000141');
  g.member.user.fetch = async () => { throw Error('must not fetch'); };
  await service.reconcileGuildTag(g.member);
  await service.saveTagRewardSettings(g.member.guild.id, { enabled: true, roleEnabled: true, roleId: g.role.id });
  g.member.user.bot = true;
  await service.reconcileGuildTag(g.member);
  assert.equal(g.adds, 0);
});

test('settings changed while profile is fetching prevent stale role grants', async () => {
  const g = fixture('800000000000000151');
  await service.saveTagRewardSettings(g.member.guild.id, { enabled: true, roleEnabled: true, roleId: g.role.id });
  g.member.user.fetch = async () => {
    await service.saveTagRewardSettings(g.member.guild.id, { enabled: false });
    return { primaryGuild: { identityEnabled: true, identityGuildId: g.member.guild.id, tag: 'SOME' } };
  };
  await service.reconcileGuildTag(g.member);
  assert.equal(g.adds, 0);
});

test('role failure does not suppress independent announcement or duplicate it on retry', async () => {
  const g = fixture('800000000000000161');
  await service.saveTagRewardSettings(g.member.guild.id, { enabled: true, roleEnabled: true, roleId: g.role.id, messageEnabled: true, channelId: '800000000000000104' });
  g.member.roles.add = async () => { throw Error('role failed'); };
  await assert.rejects(service.reconcileGuildTag(g.member), /role failed/);
  assert.equal(g.sends, 1);
  await assert.rejects(service.reconcileGuildTag(g.member), /role failed/);
  assert.equal(g.sends, 1);
});

test('userUpdate reaches an uncached tagged member and restart sweep repairs a missed tag removal silently', async () => {
  const g = fixture('800000000000000171');
  await service.saveTagRewardSettings(g.member.guild.id, { enabled: true, roleEnabled: true, roleId: g.role.id, messageEnabled: true, channelId: '800000000000000104' });
  const client = { guilds: { cache: new Collection([[g.member.guild.id, g.member.guild]]) } };
  const { default: event } = await import('../src/events/userUpdate.ts');
  await event.execute(client, { primaryGuild: null }, { id: g.member.id, primaryGuild: { identityEnabled: true, identityGuildId: g.member.guild.id, tag: 'SOME' } });
  assert.equal(g.adds, 1);
  assert.equal(g.sends, 1);
  g.member.user.fetch = async () => ({ primaryGuild: null });
  await service.sweepTagRewards(client);
  assert.equal(g.removes, 1);
  assert.equal(g.sends, 1);
});

test('jail role isolation does not trigger a tag role regrant loop', async () => {
  const g = fixture('800000000000000181');
  await service.saveTagRewardSettings(g.member.guild.id, { enabled: true, roleEnabled: true, roleId: g.role.id });
  sqlite.prepare('INSERT INTO jail_entries(guild_id,user_id,case_id,role_id,status,roles_json) VALUES(?,?,?,?,?,?)').run(g.member.guild.id, g.member.id, 'case', 'role', 'active', '[]');
  await service.reconcileGuildTag(g.member);
  assert.equal(g.adds, 0);
  sqlite.prepare('DELETE FROM jail_entries WHERE guild_id=?').run(g.member.guild.id);
  await service.reconcileTrackedGuildTagRoles(g.member.guild);
  assert.equal(g.adds, 1);
});
