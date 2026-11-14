import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Collection, PermissionsBitField, PermissionFlagsBits as P } from 'discord.js';

const directory = mkdtempSync(join(tmpdir(), 'lexnay-tag-panel-'));
process.env.SQLITE_PATH = join(directory, 'db.sqlite');
const panel = await import('../src/utils/tagRewardPanel.ts');
const { closeDatabase } = await import('../src/database/index.ts');
const { getTagRewardSettings } = await import('../src/utils/tagRewardService.ts');
after(async () => { await closeDatabase(); rmSync(directory, { recursive: true, force: true }); });

let seq = 800000000000000200n;
function fixture() {
  const guildId = String(++seq), adminId = String(++seq), outsiderId = String(++seq);
  const admin = { id: adminId, permissions: new PermissionsBitField(P.ManageGuild), roles: { cache: new Collection() } };
  const outsider = { id: outsiderId, permissions: new PermissionsBitField(), roles: { cache: new Collection() } };
  const guild = { id: guildId, ownerId: '800000000000000299', members: { fetch: async id => id === adminId ? admin : id === outsiderId ? outsider : guild.members.me }, roles: { fetch: async () => null }, channels: { fetch: async () => null } };
  guild.members.me = { permissions: new PermissionsBitField(P.ManageRoles), roles: { highest: { position: 10 } } };
  const replies = [];
  const source = { guild, author: { id: adminId }, reply: async payload => { replies.push(payload); return { id: 'tag-panel-message' }; } };
  return { guild, admin, outsider, source, replies };
}
const button = (payload, label) => payload.components[0].components.flatMap(x => x.components ?? []).find(c => c.label === label);
function click(f, user, component) {
  const replies = [];
  return { replies, guild: f.guild, guildId: f.guild.id, user: { id: user.id }, customId: component.custom_id, message: { id: 'tag-panel-message' }, isMessageComponent: () => true, isModalSubmit: () => false, isButton: () => true, isRoleSelectMenu: () => false, isChannelSelectMenu: () => false, reply: async p => replies.push(p), deferUpdate: async () => {}, editReply: async p => replies.push(p) };
}

test('tag panel uses Components V2 and exposes separate system, role and message controls', async () => {
  const f = fixture(); await panel.showTagRewardPanel(f.source);
  const payload = f.replies[0];
  assert.equal(payload.flags, 32768);
  assert.equal(payload.embeds, undefined);
  assert.ok(button(payload, 'Sistemi Aç'));
  assert.ok(button(payload, 'Rolü Aç'));
  assert.ok(button(payload, 'Mesajı Aç'));
  assert.equal(payload.components[0].components.flatMap(x => x.components ?? []).filter(x => [3, 6, 8].includes(x.type)).length, 0);
  assert.ok(button(payload, 'Ödül Rolünü Seç'));
  assert.ok(button(payload, 'Duyuru Kanalını Seç'));
  for (const actionRow of payload.components[0].components.filter(x => x.type === 1)) {
    const children = actionRow.components ?? [];
    if (children.some(x => x.type === 6 || x.type === 8)) assert.equal(children.length, 1, 'entity select menus must occupy their own action row');
  }
});

const menus = payload => payload.components[0].components.flatMap(c => c.components ?? []).filter(c => c.type === 3);
async function press(f, payload, label) {
  const i = click(f, f.admin, button(payload, label));
  await panel.handleTagRewardComponent(i, {});
  return i.replies.at(-1);
}
async function choose(f, payload, id, group = 0) {
  const i = click(f, f.admin, menus(payload)[group]);
  i.isButton = () => false;
  i.isStringSelectMenu = () => true;
  i.values = [id];
  await panel.handleTagRewardComponent(i, {});
  return i.replies.at(-1);
}

test('role and channel screens show four menus of 15 and reach all 121 choices', async () => {
  for (const kind of ['roles', 'channels']) {
    const f = fixture();
    const entries = new Collection();
    for (let n = 0; n < 121; n++) {
      const id = String(++seq);
      entries.set(id, { id, name: `${kind}-${n}`, position: kind === 'roles' ? 200 - n : n, type: 0, managed: false, permissions: new PermissionsBitField(), permissionsFor: () => new PermissionsBitField(P.ViewChannel | P.SendMessages), isTextBased: () => true });
    }
    f.guild.members.me.roles.highest.position = 1000;
    f.guild.members.fetchMe = async () => f.guild.members.me;
    f.guild[kind].fetch = async id => id ? entries.get(id) : entries;
    await panel.showTagRewardPanel(f.source);
    let p = await press(f, f.replies[0], kind === 'roles' ? 'Ödül Rolünü Seç' : 'Duyuru Kanalını Seç');
    assert.deepEqual(menus(p).map(m => m.options.length), [15, 15, 15, 15]);
    const first = menus(p)[0].options[0].value;
    const fourth = menus(p)[3].options[0].value;
    const forged = await choose(f, p, fourth, 0);
    assert.match(JSON.stringify(forged), /bu menüde bulunmuyor/);
    p = await choose(f, p, first);
    assert.equal((await getTagRewardSettings(f.guild.id))[kind === 'roles' ? 'roleId' : 'channelId'], first);
    p = await press(f, p, 'Sonraki');
    assert.equal(menus(p).length, 4);
    p = await press(f, p, 'Sonraki');
    assert.deepEqual(menus(p).map(m => m.options.length), [1]);
    const last = menus(p)[0].options[0].value;
    p = await choose(f, p, last);
    p = await press(f, p, 'Önceki');
    p = await press(f, p, 'Sonraki');
    assert.equal(menus(p)[0].options[0].default, true);
    entries.clear();
    p = await press(f, p, 'Listeyi Yenile');
    assert.equal(menus(p).length, 0);
    assert.equal(button(p, 'Sonraki').disabled, true);
    p = await press(f, p, kind === 'roles' ? 'Rolü Temizle' : 'Kanalı Temizle');
    assert.equal((await getTagRewardSettings(f.guild.id))[kind === 'roles' ? 'roleId' : 'channelId'], null);
    p = await press(f, p, 'Ana Panele Dön');
    assert.ok(button(p, 'Sistemi Aç'));
  }
});

test('outsider and stale panel controls cannot change tag settings', async () => {
  const f = fixture(); await panel.showTagRewardPanel(f.source);
  const first = button(f.replies[0], 'Sistemi Aç');
  const denied = click(f, f.outsider, first); await panel.handleTagRewardComponent(denied, {});
  assert.equal((await getTagRewardSettings(f.guild.id)).enabled, false);
  assert.match(JSON.stringify(denied.replies), /size ait değil/);
  const approved = click(f, f.admin, first); await panel.handleTagRewardComponent(approved, {});
  assert.equal((await getTagRewardSettings(f.guild.id)).enabled, true);
  const stale = click(f, f.admin, first); await panel.handleTagRewardComponent(stale, {});
  assert.match(JSON.stringify(stale.replies), /eski/);
  assert.equal((await getTagRewardSettings(f.guild.id)).enabled, true);
});

test('permission revoked after opening the panel is checked again', async () => {
  const f = fixture(); await panel.showTagRewardPanel(f.source);
  const first = button(f.replies[0], 'Sistemi Aç');
  f.admin.permissions = new PermissionsBitField();
  const denied = click(f, f.admin, first); await panel.handleTagRewardComponent(denied, {});
  assert.match(JSON.stringify(denied.replies), /güncel Sunucuyu Yönet/);
  assert.equal((await getTagRewardSettings(f.guild.id)).enabled, false);
});
