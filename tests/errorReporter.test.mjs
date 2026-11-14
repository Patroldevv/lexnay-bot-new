import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
const reporter = await import("../src/utils/errorReporter.ts");
const { logger } = await import("../src/utils/logger.ts");
const { config } = await import("../src/config.ts");
afterEach(() => reporter.resetErrorReporter());

function install(extra = {}) {
  const sent = []; let now = 1_000_000;
  reporter.installErrorReporter({ send: async (body) => { sent.push(body); }, shard: () => "1", now: () => now, spacingMs: 0, ...extra });
  return { sent, advance: (ms) => { now += ms; } };
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 200));
const content = (body) => JSON.stringify(body);

test("logged errors are reported with their stack and shard", async () => {
  const { sent } = install();
  const quiet = console.error; console.error = () => {};
  try { logger.error("Komut hatası", new Error("boom")); } finally { console.error = quiet; }
  await flush();
  assert.equal(sent.length, 1);
  const text = content(sent[0]);
  assert.match(text, /Komut hatası/); assert.match(text, /Error: boom/); assert.match(text, /Shard 1/);
  assert.equal(sent[0].flags, 32768, "messages use Components V2"); assert.deepEqual(sent[0].allowed_mentions, { parse: [] });
});

test("identical errors are collapsed for a few minutes and then summarised", async () => {
  const { sent, advance } = install();
  const error = new Error("same");
  for (let i = 0; i < 5; i++) reporter.reportError("Tekrar eden", error);
  await flush(); assert.equal(sent.length, 1);
  advance(6 * 60_000);
  reporter.reportError("Tekrar eden", error);
  await flush(); assert.equal(sent.length, 2); assert.match(content(sent[1]), /4 tekrar/);
  reporter.reportError("Başka hata", new Error("other"));
  await flush(); assert.equal(sent.length, 3, "a different error is not collapsed");
});

test("a burst is capped and the next message says how many were skipped", async () => {
  const { sent, advance } = install();
  for (let i = 0; i < 25; i++) reporter.reportError(`Hata ${i}`, new Error(`e${i}`));
  await flush(); assert.equal(sent.length, 15);
  advance(11 * 60_000);
  reporter.reportError("Sonraki", new Error("later"));
  await flush(); assert.equal(sent.length, 16); assert.match(content(sent[15]), /10 bildirim atlandı/);
});

test("routine Discord API errors are not reported", async () => {
  const { sent } = install();
  for (const code of [10003, 10008, 10062, 50001, 50013]) reporter.reportError("API", Object.assign(new Error("x"), { code }));
  await flush(); assert.equal(sent.length, 0);
  reporter.reportError("API", Object.assign(new Error("real problem"), { code: 50035 }));
  await flush(); assert.equal(sent.length, 1); assert.match(content(sent[0]), /kod 50035/);
});

test("tokens and long output never reach the channel", async () => {
  const { sent } = install();
  const fake = "MTI1NTA4ODQ4MzA0MzkwNTU1OA.GaBcDe.abcdefghijklmnopqrstuvwxyz0123456789ABC";
  reporter.reportError(`Giriş başarısız ${fake}`, new Error(`token ${fake} ${"x".repeat(5000)}`));
  await flush();
  const text = content(sent[0]);
  assert.ok(!text.includes(fake), "the token is removed"); assert.match(text, /\[gizli\]/); assert.ok(text.length < 4500, "the message stays within Discord limits");
  if (config.token.length > 8) { reporter.reportError("sızıntı", new Error(config.token)); await flush(); assert.ok(!content(sent.at(-1)).includes(config.token)); }
});

test("a failing sender does not break logging or loop forever", async () => {
  let attempts = 0;
  reporter.installErrorReporter({ spacingMs: 0, send: async () => { attempts++; logger.error("gönderici içinde hata"); throw new Error("down"); } });
  const quiet = console.error, warn = console.warn; console.error = () => {}; console.warn = () => {};
  try { logger.error("ilk"); await flush(); await flush(); } finally { console.error = quiet; console.warn = warn; }
  assert.equal(attempts, 1, "errors raised while reporting are not reported again");
});

test("lifecycle events are green, critical ones red, and nothing happens when not installed", async () => {
  reporter.reportEvent("Kapalı", "yok"); // not installed: silently ignored
  const { sent } = install();
  reporter.reportEvent("Shard Hazır", "ok"); reporter.reportEvent("Shard Durdu", "kapandı", true);
  await flush(); assert.equal(sent.length, 2);
  assert.equal(sent[0].components[0].accent_color, 0x57f287); assert.equal(sent[1].components[0].accent_color, 0xed4245);
  assert.equal(config.errorLog.guildId, "1199989967921881200"); assert.equal(config.errorLog.channelId, "1571241316086718618");
});

test("repeated already-acknowledged errors raise one duplicate-instance warning per hour", async () => {
  const { sent } = install();
  reporter.noteDuplicateAcknowledgement(1_000_000); reporter.noteDuplicateAcknowledgement(1_001_000);
  await flush(); assert.equal(sent.length, 0, "two are not enough to suspect anything");
  reporter.noteDuplicateAcknowledgement(1_002_000);
  await flush(); assert.equal(sent.length, 1); assert.match(JSON.stringify(sent[0]), /Çift Bot Örneği/); assert.equal(sent[0].components[0].accent_color, 0xed4245);
  for (let i = 0; i < 5; i++) reporter.noteDuplicateAcknowledgement(1_003_000 + i);
  await flush(); assert.equal(sent.length, 1, "no second warning inside the hour");
  reporter.noteDuplicateAcknowledgement(1_000_000 + 61 * 60_000); reporter.noteDuplicateAcknowledgement(1_000_000 + 61 * 60_000 + 1); reporter.noteDuplicateAcknowledgement(1_000_000 + 61 * 60_000 + 2);
  await flush(); assert.equal(sent.length, 2, "and one again later if it keeps happening");
});

test("spread-out acknowledgements over a long time never trigger the warning", async () => {
  const { sent } = install();
  for (let i = 0; i < 6; i++) reporter.noteDuplicateAcknowledgement(2_000_000 + i * 11 * 60_000);
  await flush(); assert.equal(sent.length, 0);
});
