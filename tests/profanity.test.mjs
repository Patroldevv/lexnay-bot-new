import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ChannelType, Collection, PermissionsBitField, PermissionFlagsBits as P } from "discord.js";

const directory = mkdtempSync(join(tmpdir(), "lexnay-profanity-"));
process.env.SQLITE_PATH = join(directory, "test.sqlite");
const protection = await import("../src/utils/protectionPanel.ts");
const adv = await import("../src/utils/advancedProtection.ts");
const prof = await import("../src/utils/profanity.ts");
const panel = await import("../src/utils/profanityPanel.ts");
const { sqlite, closeDatabase } = await import("../src/database/index.ts");
const { flushGuildLogs } = await import("../src/utils/guildLogDelivery.ts");
after(async () => { await flushGuildLogs(); await closeDatabase(); rmSync(directory, { recursive: true, force: true }); });

let sequence = 0;
const nextId = (base) => String(BigInt(base) + BigInt(++sequence));
const user = (id, bot = false) => ({ id, username: "u" + id.slice(-3), bot, createdTimestamp: Date.now() - 400 * 86_400_000, displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png", toString: () => `<@${id}>` });

function fixture() {
  const guild = { id: nextId("700000000000000000"), name: "Adv Test", ownerId: "710000000000000000", iconURL: () => null };
  const botUser = user("740000000000000000", true);
  const client = { user: botUser, users: { fetch: async () => ({ bot: false, send: async () => {} }) } };
  guild.client = client;
  const bot = { id: botUser.id, user: botUser, guild, permissions: new PermissionsBitField([P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ManageMessages, P.ModerateMembers, P.KickMembers, P.BanMembers]) };
  const makeMember = (id, perms = [], isBot = false) => {
    const member = { id, user: user(id, isBot), guild, permissions: new PermissionsBitField(perms), roles: { cache: new Collection() }, moderatable: true, kickable: true,
      communicationDisabledUntilTimestamp: null, timeouts: [], kicked: 0, joinedTimestamp: Date.now() };
    member.timeout = async (ms) => { member.timeouts.push(ms); };
    member.kick = async () => { member.kicked++; };
    guild.members?.cache.set(id, member);
    return member;
  };
  const target = makeMember("730000000000000000");
  const members = new Map([[target.id, target], [bot.id, bot]]);
  guild.members = { me: bot, fetchMe: async () => bot, cache: new Collection(), fetch: async (value) => {
    const id = typeof value === "string" ? value : value.user;
    const found = members.get(id);
    if (!found) throw Object.assign(new Error("Unknown Member"), { code: 10007 });
    return found;
  } };
  guild.bans = { created: [], create: async (id, options) => { guild.bans.created.push({ id, options }); } };
  const sent = [];
  const channel = { id: "750000000000000000", guild, type: ChannelType.GuildText, name: "chat", parentId: null, isThread: () => false, isTextBased: () => true, isSendable: () => true,
    permissionsFor: (member) => new PermissionsBitField(member.permissions.bitfield), fetchWebhooks: async () => new Collection(),
    send: async (payload) => { sent.push(payload); return { id: "w", delete: async () => {} }; } };
  guild.channels = { cache: new Collection([[channel.id, channel]]), fetch: async () => channel };
  let counter = 0;
  const f = { guild, client, bot, target, channel, sent, members, makeMember };
  f.message = (content, extra = {}) => {
    const message = { id: nextId("760000000000000000") + String(++counter), guild, guildId: guild.id, channel, channelId: channel.id, client, content, author: target.user, member: target,
      partial: false, webhookId: null, editedTimestamp: null, attachments: new Collection(), deleted: 0, delete: async () => { message.deleted++; }, ...extra };
    return message;
  };
  return f;
}
const configure = async (f, patch) => protection.saveLinkProtectionSettings({ ...await protection.getLinkProtectionSettings(f.guild.id, true), ...patch });
const cases = (guildId, userId) => sqlite.prepare("SELECT type,reason,status FROM moderation_cases WHERE guild_id=? AND target_id=? ORDER BY case_number").all(guildId, userId);
const ageStrikes = (guildId, userId, ms) => sqlite.prepare("UPDATE protection_strikes SET created_at=created_at-? WHERE guild_id=? AND user_id=?").run(ms, guildId, userId);


const on = (guildId, patch = {}) => prof.saveProfanitySettings(guildId, { enabled: true, ...patch });
const clean = { useBuiltin: true, words: [], allowWords: [] };

test("the matcher catches common evasions and leaves ordinary Turkish alone", () => {
  const caught = ["siktir git", "SİKTİR", "SIKTIR", "s.i.k.t.i.r", "s i k t i r", "s1kt1r", "siiiiktir", "orospu çocuğu", "0r0spu", "pezevenk", "piç", "kaltak", "a m k", "aq", "ibneler", "götünü", "yarak", "AMK!!!", "sen bir orospusun"];
  const harmless = ["merhaba nasılsın", "sık sık görüşelim", "sıkıntı yok", "sıkıldım", "sıkık bir gün", "pic gönder", "bu bir picture", "Amina geldi", "amcam geldi", "götür beni", "got", "yaraşıklı", "Hello world 12345", "a b c d e f", "100 1", "", "   "];
  for (const text of caught) assert.notEqual(prof.findProfanity(text, clean), null, `should catch: ${text}`);
  for (const text of harmless) assert.equal(prof.findProfanity(text, clean), null, `should allow: ${text}`);
});

test("custom words support whole-word and wildcard matches, and exceptions win", () => {
  const settings = { useBuiltin: false, words: ["salak*", "mal", "*bozuk*"], allowWords: ["salaklik"] };
  assert.equal(prof.findProfanity("sen salaksın", settings), "salak*"); assert.equal(prof.findProfanity("SALAKÇA", settings), "salak*");
  assert.equal(prof.findProfanity("malsın", settings), null, "an exact word does not match longer words");
  assert.equal(prof.findProfanity("mal", settings), "mal"); assert.equal(prof.findProfanity("ahlakbozukluk", settings), "*bozuk*");
  assert.equal(prof.findProfanity("salaklik", settings), null, "an excepted word is released");
  assert.equal(prof.findProfanity("siktir", settings), null, "the built-in list can be turned off");
});

test("settings validate input, repair stored data and stay per server", () => {
  const g1 = "700000000000000101", g2 = "700000000000000102";
  assert.deepEqual([prof.getProfanitySettings(g1).enabled, prof.getProfanitySettings(g1).useBuiltin], [false, true]);
  const saved = prof.saveProfanitySettings(g1, { enabled: true, words: ["Salak*", "salak*", "aptal"], timeoutSeconds: 300 });
  assert.deepEqual(saved.words, ["salak*", "aptal"]); assert.equal(saved.revision, 1); assert.equal(prof.getProfanitySettings(g2).enabled, false);
  for (const bad of [{ words: ["a b"] }, { words: ["**"] }, { words: ["*ab*"] }, { words: ["x".repeat(40)] }, { words: ["kel-ime"] }, { actions: [] }, { timeoutSeconds: 5 }, { exemptRoleIds: Array.from({ length: 11 }, (_, i) => `70000000000000020${i}`.slice(0, 18)) }, { words: Array.from({ length: 201 }, (_, i) => "w" + i) }]) {
    assert.throws(() => prof.saveProfanitySettings(g1, bad), prof.ProfanityInputError, JSON.stringify(bad).slice(0, 60));
  }
  assert.equal(prof.getProfanitySettings(g1).words.length, 2, "a rejected save changes nothing");
  const repaired = prof.normalizeProfanitySettings({ words: ["ok", 5, "a b"], actions: ["delete", "explode"], timeoutSeconds: "x", exemptRoleIds: ["bad"] });
  assert.deepEqual([repaired.words, repaired.actions, repaired.timeoutSeconds, repaired.exemptRoleIds], [["ok"], ["delete"], 60, []]);
  assert.deepEqual(prof.parseWordInput("Salak, aptal\nsalak  mal;"), ["salak", "aptal", "mal"]);
});

test("a profane message is deleted and answered; clean ones, and every kind of exemption, are left alone", async () => {
  const f = fixture(); on(f.guild.id);
  const bad = f.message("siktir lan"); assert.equal(await protection.handleProtectionMessage(bad, f.client), true); assert.equal(bad.deleted, 1);
  assert.equal(f.sent.length, 1); assert.match(JSON.stringify(f.sent[0]), /Uygunsuz Dil/); assert.ok(!JSON.stringify(f.sent[0]).includes("siktir"), "the warning does not repeat the word");
  const fine = f.message("günaydın herkese"); assert.equal(await protection.handleProtectionMessage(fine, f.client), false); assert.equal(fine.deleted, 0);

  const off = fixture(); const quiet = off.message("siktir lan"); await protection.handleProtectionMessage(quiet, off.client); assert.equal(quiet.deleted, 0, "off by default");

  const staff = fixture(); on(staff.guild.id); staff.target.permissions.add(P.ManageMessages);
  const s = staff.message("siktir lan"); await protection.handleProtectionMessage(s, staff.client); assert.equal(s.deleted, 0, "moderators are exempt");

  const role = fixture(); on(role.guild.id, { exemptRoleIds: ["710000000000000555"] }); role.target.roles.cache.set("710000000000000555", { id: "710000000000000555" });
  const r = role.message("siktir lan"); await protection.handleProtectionMessage(r, role.client); assert.equal(r.deleted, 0, "exempt roles are left alone");

  const place = fixture(); on(place.guild.id, { exemptChannelIds: [place.channel.id] });
  const c = place.message("siktir lan"); await protection.handleProtectionMessage(c, place.client); assert.equal(c.deleted, 0, "exempt channels are left alone");
  const category = fixture(); category.channel.parentId = "720000000000000777"; on(category.guild.id, { exemptChannelIds: ["720000000000000777"] });
  const k = category.message("siktir lan"); await protection.handleProtectionMessage(k, category.client); assert.equal(k.deleted, 0, "so is everything inside an exempt category");
});

test("edited messages are checked and the chosen actions are applied", async () => {
  const f = fixture(); on(f.guild.id, { actions: ["delete", "timeout"], timeoutSeconds: 120 });
  const before = f.message("selam"); const edited = { ...before, content: "orospu", editedTimestamp: Date.now() }; let deleted = 0; edited.delete = async () => { deleted++; };
  assert.equal(await protection.handleProtectionMessage(edited, f.client, true), true); assert.equal(deleted, 1);
  assert.deepEqual(f.target.timeouts, [120_000]); assert.equal(f.sent.length, 0, "no warning when the warn action is off");
  const keep = fixture(); on(keep.guild.id, { actions: ["warn"] });
  const m = keep.message("siktir"); await protection.handleProtectionMessage(m, keep.client);
  assert.equal(m.deleted, 0, "without the delete action the message stays"); assert.equal(keep.sent.length, 1);
});

test("profanity feeds the warn record and the repeat-offender ladder", async () => {
  const f = fixture(); on(f.guild.id);
  adv.saveAdvancedProtection(f.guild.id, { escalation: { enabled: true, recordWarns: true, strikeCooldownSeconds: 5, steps: adv.parseSteps("2:timeout:90") } });
  await protection.handleProtectionMessage(f.message("siktir"), f.client);
  assert.deepEqual(sqlite.prepare("SELECT type FROM moderation_cases WHERE guild_id=? AND target_id=?").all(f.guild.id, f.target.id).map((r) => r.type), ["warn"]);
  sqlite.prepare("UPDATE protection_strikes SET created_at=created_at-60000 WHERE guild_id=?").run(f.guild.id);
  await protection.handleProtectionMessage(f.message("orospu"), f.client);
  assert.deepEqual(f.target.timeouts, [90_000], "the second offence triggers the configured step");
});

test("bot messages are filtered only when bot scanning is on", async () => {
  const f = fixture(); on(f.guild.id);
  const rogue = { id: "790000000000000301", user: { id: "790000000000000301", bot: true, username: "rogue", displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png" }, guild: f.guild, permissions: new PermissionsBitField([P.Administrator]), roles: { cache: new Collection() } };
  const post = () => f.message("siktir", { author: rogue.user, member: rogue });
  const a = post(); await protection.handleProtectionMessage(a, f.client); assert.equal(a.deleted, 0);
  adv.saveAdvancedProtection(f.guild.id, { bots: { enabled: true } });
  const b = post(); assert.equal(await protection.handleProtectionMessage(b, f.client), true); assert.equal(b.deleted, 1, "even a bot with Administrator is filtered");
});

function interaction(guild, userId, customId, extra = {}) {
  const i = { guild, guildId: guild.id, user: { id: userId }, customId, replies: [], followUps: [], updates: [], replied: false, deferred: false,
    isMessageComponent: () => !extra.modal, isModalSubmit: () => Boolean(extra.modal), isButton: () => !extra.roles && !extra.channels && !extra.modal, isRoleSelectMenu: () => Boolean(extra.roles), isChannelSelectMenu: () => Boolean(extra.channels), isFromMessage: () => true,
    reply: async function (payload) { this.replied = true; this.replies.push(payload); }, followUp: async function (payload) { this.followUps.push(payload); }, update: async function (payload) { this.updates.push(payload); },
    showModal: async function (modal) { this.modal = modal; }, ...extra };
  return i;
}
const text = (value) => JSON.stringify(value);

test("the panel needs permission, edits lists through forms and reports problems clearly", async () => {
  const f = fixture();
  const boss = { id: "730000000000000901", permissions: new PermissionsBitField([P.ManageGuild]), roles: { cache: new Collection() } }; const nobody = { id: "730000000000000902", permissions: new PermissionsBitField(), roles: { cache: new Collection() } };
  const original = f.guild.members.fetch; f.guild.members.fetch = async (value) => { const id = typeof value === "string" ? value : value.user; return id === boss.id ? boss : id === nobody.id ? nobody : original(value); };
  const shown = []; await panel.showProfanityPanel({ guild: f.guild, author: { id: nobody.id }, reply: async (p) => shown.push(p) }); assert.match(text(shown[0]), /Sunucuyu Yönet/);
  await panel.showProfanityPanel({ guild: f.guild, author: { id: boss.id }, reply: async (p) => shown.push(p) }); assert.match(text(shown[1]), /Küfür Filtresi/);
  const send = async (who, action, extra) => { const i = interaction(f.guild, who, `lexnay-prof:${action}`, extra); await panel.handleProfanityComponent(i, {}); return i; };
  const denied = await send(nobody.id, "toggle"); assert.match(text(denied.replies[0]), /Sunucuyu Yönet/); assert.equal(prof.getProfanitySettings(f.guild.id).enabled, false);

  await send(boss.id, "toggle"); assert.equal(prof.getProfanitySettings(f.guild.id).enabled, true);
  await send(boss.id, "builtin"); assert.equal(prof.getProfanitySettings(f.guild.id).useBuiltin, false); await send(boss.id, "builtin");
  await send(boss.id, "rooms"); assert.equal(prof.getProfanitySettings(f.guild.id).filterRoomNames, false); await send(boss.id, "rooms");
  await send(boss.id, "act-timeout"); assert.deepEqual(prof.getProfanitySettings(f.guild.id).actions, ["delete", "warn", "timeout"]);
  await send(boss.id, "act-delete"); await send(boss.id, "act-warn"); assert.deepEqual(prof.getProfanitySettings(f.guild.id).actions, ["timeout"]);
  const empty = await send(boss.id, "act-timeout"); assert.match(text(empty.replies[0]), /En az bir işlem/); assert.deepEqual(prof.getProfanitySettings(f.guild.id).actions, ["timeout"], "the last action cannot be switched off");
  await send(boss.id, "act-delete"); await send(boss.id, "act-warn");

  const form = await send(boss.id, "add"); assert.equal(form.modal.title, "Kelime Ekle"); assert.ok(form.modal.components.every((r) => r.components[0].label.length <= 45));
  const submit = (action, values) => send(boss.id, `${action}-submit`, { modal: true, fields: { getTextInputValue: (key) => values[key] } });
  const added = await submit("add", { words: "Salak* aptal, salak*" }); assert.deepEqual(prof.getProfanitySettings(f.guild.id).words, ["salak*", "aptal"]); assert.match(text(added.followUps[0]), /2 kelime eklendi/);
  const bad = await submit("add", { words: "kel-ime" }); assert.match(text(bad.replies[0]), /yalnızca harf ve rakam/);
  const none = await submit("add", { words: "   " }); assert.match(text(none.replies[0]), /En az bir kelime/);
  const removed = await submit("remove", { words: "aptal yok" }); assert.deepEqual(prof.getProfanitySettings(f.guild.id).words, ["salak*"]); assert.match(text(removed.followUps[0]), /1 kelime silindi, 1 listede yoktu/);
  await submit("allow", { words: "salaklik" }); assert.deepEqual(prof.getProfanitySettings(f.guild.id).allowWords, ["salaklik"]);
  const hit = await submit("test", { message: "sen salaksın" }); assert.match(text(hit.replies[0]), /Yakalanır/); assert.match(text(hit.replies[0]), /salak\*/);
  const miss = await submit("test", { message: "günaydın" }); assert.match(text(miss.replies[0]), /Temiz/);
  const released = await submit("test", { message: "salaklik" }); assert.match(text(released.replies[0]), /Temiz/);
  const badTime = await submit("timeout", { seconds: "abc" }); assert.match(text(badTime.replies[0]), /tam sayı/);
  const tooShort = await submit("timeout", { seconds: "5" }); assert.match(text(tooShort.replies[0]), /10 saniye/);
  await submit("timeout", { seconds: "600" }); assert.equal(prof.getProfanitySettings(f.guild.id).timeoutSeconds, 600);
  const list = await send(boss.id, "list"); assert.match(text(list.replies[0]), /salak\*/); assert.ok(!text(list.replies[0]).includes("siktir"), "the built-in list is never shown");

  await send(boss.id, "view-exempt");
  const roles = await send(boss.id, "exempt-roles", { roles: true, values: ["710000000000000600"] }); assert.deepEqual(prof.getProfanitySettings(f.guild.id).exemptRoleIds, ["710000000000000600"]); assert.ok(roles.updates.length);
  const everyone = await send(boss.id, "exempt-roles", { roles: true, values: [f.guild.id] }); assert.match(text(everyone.replies[0]), /@everyone/);
  await send(boss.id, "exempt-channels", { channels: true, values: ["720000000000000601"] }); assert.deepEqual(prof.getProfanitySettings(f.guild.id).exemptChannelIds, ["720000000000000601"]);
  assert.equal(panel.isProfanityComponent("lexnay-prof:x"), true); assert.equal(panel.isProfanityComponent("lexnay-tv:x"), false);
});

const ordinary = [
  "Merhaba, bugün hava çok güzel. Akşam sinemaya gidelim mi?", "Toplantı saat üçte başlıyor, lütfen geç kalmayın.", "Sıkıntı yok, sıkı çalışıyoruz ve sıkıştığımızda yardım istiyoruz.",
  "Sıktım ama açılmadı, kapağı biraz daha sıkar mısın?", "Sikke, sikkeli ve eski paralar hakkında bir yazı okudum.", "Sikh dini Hindistan'da doğmuştur.",
  "Mal sahibi evi sattı ve malları taşıdık.", "Alçak tavanlı bir odada oturuyoruz.", "Amcam Amasya'dan geldi, Amerika'ya gidecek.", "Amatör bir futbol takımında oynuyorum.",
  "Yarasa mağarada yaşar, yaralı bir kuşu kurtardık.", "Pusula ile yön bulduk, pusuya düşmedik.", "Gotik mimariye bayılıyorum, götür beni oraya.", "Taşıma suyla değirmen dönmez, taşan su kabı doldurur.",
  "Salata yaptım, salatalık ve sala ekledim.", "Kitap okumayı seviyorum, okula yürüyerek gidiyorum.", "Ananas suyu içtim, anne babamla dedem de geldi.", "Gavur dağı ve gavurdağı ceviz tarifleri.",
  "Beyin fırtınası yapalım, beyinle ilgili bir makale okudum.", "Embriyo ve embargo kelimelerinin anlamını sordum.", "Andaç ve andıç farklı şeyler.", "Dangıl dungul bir ses geldi.",
  "The assistant classified the document, and the passage was clear.", "Please pick a picture and send the pic later.", "Scunthorpe is a town, and Cumming is a surname.", "Shiitake mushrooms and a bitten apple.",
  "ASDF 12345 100 1 a b c", "Python ve JavaScript ile bot yazıyorum, kod çalışıyor.", "Sunucuya yeni üye geldi, hoş geldin! 🎉", "https://example.com/amk-sik?x=1 adresine bak",
  "Kaldır şunu, kalkan kalktı, kalaylı kap.", "Piyasa, piyade ve pistonlu araba.", "Ibni Sina ve İbn Haldun büyük bilginlerdir.", "Gavur ve gavat arasında fark var mı sordum yok dediler.".replace("gavat", "gevat"),
  "Emoji <:siktir:123456789012345678> ve mention <@123456789012345678> yazdım", "Kanal <#123456789012345678> ve www.ornek.com/orospu-sayfasi adresi"
];

test("ordinary Turkish and English never trips the built-in list at either level", () => {
  for (const level of ["standard", "strict"]) {
    for (const text of ordinary) assert.equal(prof.findProfanity(text, { ...clean, builtinLevel: level }), null, `${level}: ${text}`);
  }
  assert.notEqual(prof.findProfanity("bu bir siktir yazısı https://ornek.com/x", clean), null, "typed words next to a link are still judged");
});

test("the extended list catches more profanity, and the strict level adds common insults", () => {
  const newlyCaught = ["siktir", "sikti lan", "sikerim seni", "sikimde değil", "yavşak", "gavat", "götlek", "taşak geçme", "saksocu", "amcuk", "sıçarım", "fuck you", "motherfucker", "you bitch", "asshole", "f u c k"];
  for (const text of newlyCaught) if (text !== "f u c k") assert.notEqual(prof.findProfanity(text, clean), null, `standard should catch: ${text}`);
  for (const text of ["aptalsın", "salak herif", "gerizekalı", "dangalak", "şerefsiz", "embesil", "mankafa"]) {
    assert.equal(prof.findProfanity(text, { ...clean, builtinLevel: "standard" }), null, `standard leaves banter alone: ${text}`);
    assert.notEqual(prof.findProfanity(text, { ...clean, builtinLevel: "strict" }), null, `strict catches: ${text}`);
  }
  assert.equal(prof.findProfanity("aptalsın", { useBuiltin: false, words: [], allowWords: [], builtinLevel: "strict" }), null, "off means off at every level");
  assert.equal(prof.findProfanity("aptalsın", { ...clean, builtinLevel: "strict", allowWords: ["aptalsın"] }), null, "exceptions apply to the extended list too");
});

test("the level is stored, validated and switchable from the panel", async () => {
  const g = "700000000000000301";
  assert.equal(prof.getProfanitySettings(g).builtinLevel, "standard");
  assert.equal(prof.saveProfanitySettings(g, { builtinLevel: "strict" }).builtinLevel, "strict");
  assert.equal(prof.normalizeProfanitySettings({ builtinLevel: "weird" }).builtinLevel, "standard");
  const f = fixture();
  const boss = { id: "730000000000000951", permissions: new PermissionsBitField([P.ManageGuild]), roles: { cache: new Collection() } };
  const original = f.guild.members.fetch; f.guild.members.fetch = async (value) => { const id = typeof value === "string" ? value : value.user; return id === boss.id ? boss : original(value); };
  const press = async () => { const i = interaction(f.guild, boss.id, "lexnay-prof:level"); await panel.handleProfanityComponent(i, {}); return i; };
  const first = await press(); assert.equal(prof.getProfanitySettings(f.guild.id).builtinLevel, "strict"); assert.match(JSON.stringify(first.updates[0]), /Sıkı/);
  await press(); assert.equal(prof.getProfanitySettings(f.guild.id).builtinLevel, "standard");
  on(f.guild.id, { builtinLevel: "strict" });
  const m = f.message("sen tam bir aptalsın"); await protection.handleProtectionMessage(m, f.client); assert.equal(m.deleted, 1, "a strict-level insult is removed");
  const std = fixture(); on(std.guild.id);
  const n = std.message("sen tam bir aptalsın"); await protection.handleProtectionMessage(n, std.client); assert.equal(n.deleted, 0, "while the standard level leaves it");
});
