import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ChannelType, Collection } from "discord.js";

const directory = mkdtempSync(join(tmpdir(), "lexnay-unicode-"));
process.env.SQLITE_PATH = join(directory, "test.sqlite");
const { clip, wellFormed, sanitizeBody } = await import("../src/utils/text.ts");
const { guardRequests } = await import("../src/client/LexnayClient.ts");
const { buildJailPanel } = await import("../src/utils/jailPanel.ts");
const { closeDatabase } = await import("../src/database/index.ts");
after(async () => { await closeDatabase(); rmSync(directory, { recursive: true, force: true }); });

const lone = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
const codePoints = (value) => [...value].length;

/** Walks a payload the way Discord validates it: no half emoji anywhere, select options within their limits. */
function discordIssues(node, path = "payload", issues = []) {
  if (typeof node === "string") { if (lone.test(node)) issues.push(`${path}: half emoji`); return issues; }
  if (Array.isArray(node)) { node.forEach((item, index) => discordIssues(item, `${path}[${index}]`, issues)); return issues; }
  if (node && typeof node === "object") {
    if (Array.isArray(node.options)) {
      if (node.options.length < 1 || node.options.length > 25) issues.push(`${path}: ${node.options.length} options`);
      node.options.forEach((option, index) => {
        if (!option.label || codePoints(option.label) > 100) issues.push(`${path}.options[${index}].label length`);
        if (option.description && codePoints(option.description) > 100) issues.push(`${path}.options[${index}].description length`);
      });
    }
    if (typeof node.custom_id === "string" && node.custom_id.length > 100) issues.push(`${path}: custom_id too long`);
    for (const [key, value] of Object.entries(node)) discordIssues(value, `${path}.${key}`, issues);
  }
  return issues;
}

test("clip never splits an emoji and keeps text within the limit", () => {
  assert.equal(clip("kısa", 10), "kısa"); assert.equal(clip("abcdef", 3), "abc"); assert.equal(clip("", 5), "");
  const smileys = "😀".repeat(40);
  for (const max of [1, 2, 3, 59, 60, 61, 99, 100]) {
    const out = clip(smileys, max);
    assert.ok(out.length <= max, `length ${out.length} <= ${max}`); assert.ok(!lone.test(out), `no half emoji at ${max}`);
  }
  assert.equal(clip("😀".repeat(40), 61).length, 60, "an odd limit stops before the emoji that would not fit");
  assert.ok("😀😀😀".slice(0, 3).length === 3 && lone.test("😀😀😀".slice(0, 3)), "plain slice would have produced half an emoji");
  assert.equal(clip("çğıöşü ABC", 7), "çğıöşü ");
});

test("well-formed repairs half emoji and leaves normal text alone", () => {
  assert.equal(wellFormed("merhaba 😀 dünya"), "merhaba 😀 dünya");
  assert.ok(!lone.test(wellFormed("a\ud83dz")), "a lone surrogate is replaced");
  const body = { content: "x\ud83d", embeds: [{ title: "ok 😀", fields: [{ name: "n\ude00", value: 5 }] }], flags: 32768, nothing: null };
  const clean = sanitizeBody(body);
  assert.deepEqual(discordIssues(clean), []); assert.equal(clean.flags, 32768); assert.equal(clean.embeds[0].title, "ok 😀"); assert.equal(clean.embeds[0].fields[0].value, 5); assert.equal(clean.nothing, null);
  assert.ok(lone.test(body.content), "the original object is not modified");
  const buffer = Buffer.from("raw"); assert.equal(sanitizeBody({ file: buffer }).file, buffer, "binary data passes through untouched");
});

test("every request body is cleaned before it is sent", async () => {
  const sent = [];
  const rest = { request: async (options) => { sent.push(options); return "ok"; } };
  guardRequests(rest);
  await rest.request({ method: "POST", fullRoute: "/channels/1/messages", body: { content: "yarım\ud83d emoji" } });
  await rest.request({ method: "GET", fullRoute: "/gateway" });
  assert.ok(!lone.test(JSON.stringify(sent[0].body).replace(/\\ud83d/gi, "\ud83d")), "a request with half an emoji is repaired");
  assert.equal(sent[0].body.content.includes("\ud83d "), false); assert.equal("body" in sent[1], false, "requests without a body are untouched");
});

function bigGuild(count) {
  const names = ["╭ˇ💬₊˚ৎ ˒ sohbet", "˚₊୨ৎ Hedef 1", "🔊".repeat(60) + "ab", "ğüşiöç-kanal", "a".repeat(100), "😀".repeat(100), "X"];
  const categories = new Collection();
  const channels = new Collection();
  for (let index = 0; index < 8; index++) {
    const category = { id: `90000000000000${String(index).padStart(2, "0")}0`, name: `Kategori ${index} ${"😀".repeat(40)}`, type: ChannelType.GuildCategory, position: index };
    categories.set(category.id, category); channels.set(category.id, category);
  }
  for (let index = 0; index < count; index++) {
    const category = categories.at(index % 8); const id = `80000000000${String(10000 + index)}`;
    channels.set(id, { id, name: names[index % names.length], type: ChannelType.GuildText, position: index, parentId: category.id, parent: category });
  }
  const roles = new Collection();
  for (let index = 0; index < count; index++) roles.set(`70000000000${String(10000 + index)}`, { id: `70000000000${String(10000 + index)}`, name: names[index % names.length], position: index + 1, managed: false, permissions: { bitfield: 0n, any: () => false, has: () => false }, comparePositionTo: () => -1, editable: true });
  roles.set("700000000000000777", { id: "700000000000000777", name: "@everyone", position: 0, managed: false, permissions: { bitfield: 0n, any: () => false }, comparePositionTo: () => -1 });
  const guild = { id: "700000000000000777", name: "Test Sunucusu 😀", iconURL: () => null, ownerId: "1", client: { user: { displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png" } },
    channels: { fetch: async () => channels, cache: channels }, roles: { fetch: async () => roles, cache: roles, everyone: roles.get("700000000000000777") },
    members: { me: { id: "2", roles: { highest: { position: 999, comparePositionTo: () => 1 } }, permissions: { has: () => true } } } };
  return guild;
}
const session = (view, extra = {}) => ({ id: "abc", guildId: "700000000000000777", ownerId: "1", messageId: "m", channelId: "c", revision: 0, settingsRevision: 0, expires: Date.now() + 1e6, busy: false, view, page: 0, roleTarget: "staff", channelTarget: "chat", choices: {}, ...extra });
const actor = { username: "u", displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png" };

test("the jail channel and role pickers stay valid in a large server with emoji-heavy names", async () => {
  for (const count of [3, 60, 400]) {
    const guild = bigGuild(count);
    for (const [view, extra] of [["channels", { channelTarget: "chat" }], ["channels", { channelTarget: "log" }], ["roles", { roleTarget: "staff" }], ["roles", { roleTarget: "base" }], ["roles", { roleTarget: "role" }], ["channels", { page: 3 }], ["main", {}]]) {
      const payload = await buildJailPanel(guild, actor, session(view, extra));
      assert.deepEqual(discordIssues(payload), [], `${view}/${JSON.stringify(extra)} with ${count} items`);
    }
  }
});
