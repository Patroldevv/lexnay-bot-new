import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Collection, PermissionsBitField, PermissionFlagsBits as P } from "discord.js";
import { and, eq } from "drizzle-orm";

const directory = mkdtempSync(join(tmpdir(), "lexnay-hp-"));
process.env.SQLITE_PATH = join(directory, "test.sqlite");

const honeypotService = await import("../src/utils/honeypotService.ts");
const honeypotPanel = await import("../src/utils/honeypotPanel.ts");
const { db, closeDatabase } = await import("../src/database/index.ts");
const { honeypotSettings, moderationCases, moderationCaseLogs } = await import("../src/database/schema/index.ts");

after(async () => {
  await closeDatabase();
  rmSync(directory, { recursive: true, force: true });
});

let sequence = 970000000000000000n;
const id = () => String(++sequence);
const picture = "https://cdn.discordapp.com/embed/avatars/0.png";

function fixture() {
  const guild = {
    id: id(),
    name: "HoneyPot Test Guild",
    ownerId: "",
    iconURL: () => picture,
    bans: {
      create: async () => {}
    },
    channels: {
      cache: new Collection(),
      fetch: async (channelId) => guild.channels.cache.get(channelId) ?? null,
      create: async (data) => {
        const ch = {
          id: id(),
          name: data.name,
          type: data.type,
          topic: data.topic,
          guild,
          messages: {
            cache: new Collection(),
            fetch: async (msgId) => ch.messages.cache.get(msgId) ?? null
          },
          send: async (payload) => {
            const msg = {
              id: id(),
              content: payload.content ?? "",
              components: payload.components ?? [],
              edit: async (newPayload) => {
                msg.components = newPayload.components;
                return msg;
              }
            };
            ch.messages.cache.set(msg.id, msg);
            return msg;
          },
          delete: async () => {
            guild.channels.cache.delete(ch.id);
          }
        };
        guild.channels.cache.set(ch.id, ch);
        return ch;
      }
    }
  };

  const members = new Collection();
  const roles = new Collection();

  function makeRole(name, position = 1) {
    const r = {
      id: id(),
      name,
      position,
      comparePositionTo(other) {
        return this.position - (other?.position ?? 0);
      }
    };
    roles.set(r.id, r);
    return r;
  }

  const botRole = makeRole("Lexnay Bot", 100);
  const modRole = makeRole("Mod", 50);
  const exemptRole = makeRole("Muaf Rol", 30);
  const userRole = makeRole("User", 10);

  function member(name, bits = 0n, highestRole = userRole) {
    const user = {
      id: id(),
      username: name,
      tag: `${name}#0000`,
      displayAvatarURL: () => picture,
      send: async () => {}
    };
    const memberRoles = new Collection();
    memberRoles.set(highestRole.id, highestRole);
    const value = {
      id: user.id,
      user,
      guild,
      permissions: new PermissionsBitField(bits),
      roles: {
        highest: highestRole,
        cache: memberRoles
      },
      timeout: async () => {},
      kick: async () => {}
    };
    members.set(value.id, value);
    return value;
  }

  const owner = member("ServerOwner", P.Administrator, makeRole("OwnerRole", 99));
  const bot = member("Lexnay", P.Administrator | P.ManageChannels | P.ManageMessages | P.BanMembers | P.KickMembers | P.ModerateMembers, botRole);
  const moderator = member("Staff", P.ManageGuild, modRole);
  const exemptMember = member("ExemptUser", 0n, exemptRole);
  const raider = member("RaidBot", 0n, userRole);

  guild.ownerId = owner.id;
  guild.members = {
    me: bot,
    async fetch(input) {
      const targetId = typeof input === "string" ? input : input?.user;
      const res = members.get(targetId);
      if (!res) throw { code: 10007, message: "Unknown Member" };
      return res;
    },
    async fetchMe() { return bot; }
  };

  const client = {
    user: bot.user,
    guilds: {
      cache: new Collection([[guild.id, guild]]),
      fetch: async (guildId) => guildId === guild.id ? guild : null
    },
    users: {
      cache: new Collection([[bot.id, bot.user], [raider.id, raider.user]]),
      fetch: async (userId) => members.get(userId)?.user ?? null
    }
  };
  guild.client = client;

  return { guild, client, owner, bot, moderator, exemptMember, exemptRole, raider };
}

test("getHoneypotSettings returns defaults and saveHoneypotSettings persists updates", async () => {
  const { guild } = fixture();

  let settings = await honeypotService.getHoneypotSettings(guild.id);
  assert.equal(settings.enabled, false);
  assert.equal(settings.action, "ban");
  assert.equal(settings.triggerCount, 0);

  const updated = await honeypotService.saveHoneypotSettings(guild.id, {
    enabled: true,
    action: "kick",
    channelId: "channel-123",
    triggerCount: 5
  });

  assert.equal(updated.enabled, true);
  assert.equal(updated.action, "kick");
  assert.equal(updated.channelId, "channel-123");
  assert.equal(updated.triggerCount, 5);

  settings = await honeypotService.getHoneypotSettings(guild.id);
  assert.equal(settings.enabled, true);
  assert.equal(settings.action, "kick");
  assert.equal(settings.channelId, "channel-123");
  assert.equal(settings.triggerCount, 5);
});

test("buildHoneypotWarningPayload generates Components V2 layout with matching AI header and action stats", () => {
  const { guild, client } = fixture();
  const settings = {
    guildId: guild.id,
    enabled: true,
    channelId: "channel-123",
    warningMessageId: "msg-123",
    action: "kick",
    timeoutDurationMs: 60000,
    deleteMessage: true,
    dmNotification: true,
    logChannelId: null,
    exemptRoleIds: [],
    triggerCount: 3,
    banCount: 0,
    kickCount: 3,
    jailCount: 0,
    timeoutCount: 0,
    lastTriggeredAt: new Date(),
    lastTriggeredUserId: null,
    updatedAt: new Date()
  };

  const payload = honeypotService.buildHoneypotWarningPayload(client, guild, settings);
  assert.ok(payload);
  assert.equal(payload.components[0].type, 17);
  assert.match(JSON.stringify(payload), /<:icon_bot:1256522882918383658> HONEYPOT AI - BURAYA MESAJ GÖNDERMEYİN/);
  assert.match(JSON.stringify(payload), /SUNUCUDAN ATILMAK \(KICK\)/);
  assert.match(JSON.stringify(payload), /Kicks: 3/);
  assert.match(JSON.stringify(payload), /AI: Aktif/);
  assert.deepEqual(payload.components[1].components[1].emoji, {
    id: "1256522882918383658",
    name: "icon_bot"
  });
});

test("setupHoneypotChannel creates trap channel and stores warning message ID", async () => {
  const { guild, client } = fixture();

  const { channel, messageId } = await honeypotService.setupHoneypotChannel(guild, client, {
    channelName: "honeypot-test",
    action: "ban"
  });

  assert.ok(channel);
  assert.ok(messageId);
  assert.equal(channel.name, "honeypot-test");

  const settings = await honeypotService.getHoneypotSettings(guild.id);
  assert.equal(settings.enabled, true);
  assert.equal(settings.channelId, channel.id);
  assert.equal(settings.warningMessageId, messageId);
  assert.equal(settings.action, "ban");
});

test("handleHoneypotMessage ignores non-honeypot channels and exempt members", async () => {
  const { guild, client, owner, moderator, exemptMember, exemptRole, raider } = fixture();

  const { channel } = await honeypotService.setupHoneypotChannel(guild, client);
  await honeypotService.saveHoneypotSettings(guild.id, {
    exemptRoleIds: [exemptRole.id]
  });

  // Message in another channel
  const normalMsg = {
    guild,
    channel: { id: "normal-channel" },
    author: raider.user,
    member: raider,
    content: "Normal mesaj",
    client,
    delete: async () => {}
  };
  const normalHandled = await honeypotService.handleHoneypotMessage(normalMsg, client);
  assert.equal(normalHandled, false);

  // Owner in honeypot channel
  const ownerMsg = {
    guild,
    channel: { id: channel.id },
    author: owner.user,
    member: owner,
    content: "Owner deneme",
    client,
    delete: async () => {}
  };
  const ownerHandled = await honeypotService.handleHoneypotMessage(ownerMsg, client);
  assert.equal(ownerHandled, false);

  // Admin / Moderator in honeypot channel
  const modMsg = {
    guild,
    channel: { id: channel.id },
    author: moderator.user,
    member: moderator,
    content: "Yetkili deneme",
    client,
    delete: async () => {}
  };
  const modHandled = await honeypotService.handleHoneypotMessage(modMsg, client);
  assert.equal(modHandled, false);

  // Exempt role user in honeypot channel
  const exemptMsg = {
    guild,
    channel: { id: channel.id },
    author: exemptMember.user,
    member: exemptMember,
    content: "Muaf rol mesajı",
    client,
    delete: async () => {}
  };
  const exemptHandled = await honeypotService.handleHoneypotMessage(exemptMsg, client);
  assert.equal(exemptHandled, false);
});

test("handleHoneypotMessage triggers penalty, purges message, records case and updates stats", async () => {
  const { guild, client, owner, raider } = fixture();

  const ownerDms = [];
  owner.user.send = async (payload) => {
    ownerDms.push(payload);
  };

  const { channel } = await honeypotService.setupHoneypotChannel(guild, client, { action: "ban" });

  let messageDeleted = false;
  let banCalledWith = null;
  guild.bans.create = async (targetId, options) => {
    banCalledWith = { targetId, options };
  };

  const trapMsg = {
    guild,
    channel: { id: channel.id },
    author: raider.user,
    member: raider,
    content: "https://discord.gg/malicious-link raid spam",
    client,
    delete: async () => {
      messageDeleted = true;
    }
  };

  const handled = await honeypotService.handleHoneypotMessage(trapMsg, client);
  assert.equal(handled, true);
  assert.equal(messageDeleted, true);
  assert.ok(banCalledWith);
  assert.equal(banCalledWith.targetId, raider.id);
  assert.equal(banCalledWith.options.deleteMessageSeconds, 86400);

  // Verify admin DM notification
  assert.ok(ownerDms.length > 0);
  assert.match(ownerDms[0].content, /sunucusunda bir kullanıcı güvenlik tuzağına takıldı!/);
  assert.match(ownerDms[0].content, /Son 1 günlük mesajlar Discord tarafından otomatik silindi/);
  assert.match(ownerDms[0].content, /Tuzak Kanalı/);

  // Verify settings updated
  const settings = await honeypotService.getHoneypotSettings(guild.id);
  assert.equal(settings.triggerCount, 1);
  assert.equal(settings.banCount, 1);
  assert.equal(settings.lastTriggeredUserId, raider.id);

  // Verify moderation case written
  const [modCase] = await db
    .select()
    .from(moderationCases)
    .where(and(
      eq(moderationCases.guildId, guild.id),
      eq(moderationCases.targetId, raider.id)
    ));
  assert.ok(modCase);
  assert.equal(modCase.type, "ban");
  assert.equal(modCase.metadata.honeypot, true);
});

test("honeypotPanel builds management layout and handles buttons", async () => {
  const { guild, client, moderator } = fixture();

  let settings = await honeypotService.getHoneypotSettings(guild.id);
  const sessionId = "sess-hp-1";

  honeypotPanel.registerHoneypotSession({
    id: sessionId,
    guildId: guild.id,
    actorId: moderator.id,
    expires: Date.now() + 60000,
    busy: false
  });

  const payload = honeypotPanel.buildHoneypotManagementPayload(guild, moderator.user, settings, sessionId);
  assert.ok(payload);
  assert.equal(payload.components[0].type, 17);
  assert.match(JSON.stringify(payload), /HoneyPot AI • Tuzak Kanal Güvenlik Paneli/);

  // Test toggling status via button
  let updatedPayload = null;
  const toggleInteraction = {
    customId: `lexnay-hp:${sessionId}:toggle`,
    isButton: () => true,
    isStringSelectMenu: () => false,
    user: moderator.user,
    guild,
    update: async (p) => { updatedPayload = p; },
    deferUpdate: async () => {},
    reply: async () => {},
    followUp: async () => {}
  };

  await honeypotPanel.handleHoneypotComponent(toggleInteraction, client);
  assert.ok(updatedPayload);

  settings = await honeypotService.getHoneypotSettings(guild.id);
  assert.equal(settings.enabled, true);

  // Test changing action to kick via button
  const actionInteraction = {
    customId: `lexnay-hp:${sessionId}:action:kick`,
    isButton: () => true,
    isStringSelectMenu: () => false,
    user: moderator.user,
    guild,
    update: async (p) => { updatedPayload = p; },
    deferUpdate: async () => {},
    reply: async () => {},
    followUp: async () => {}
  };

  await honeypotPanel.handleHoneypotComponent(actionInteraction, client);
  settings = await honeypotService.getHoneypotSettings(guild.id);
  assert.equal(settings.action, "kick");
});

test("notifyAdminsHoneypotTrigger sends detailed DM alert to server owner and administrators", async () => {
  const { guild, client, owner, raider } = fixture();

  const receivedDms = [];
  owner.user.send = async (payload) => {
    receivedDms.push(payload);
  };

  const notified = await honeypotService.notifyAdminsHoneypotTrigger(guild, client, {
    targetUser: raider.user,
    channelId: "channel-trap-99",
    action: "timeout",
    reason: "[HoneyPot AI] - Tuzak Kanala Mesaj Gönderildi (Otomatik Yakalama)"
  });

  assert.ok(notified.includes(owner.id));
  assert.equal(receivedDms.length, 1);
  assert.match(receivedDms[0].content, /HoneyPot Test Guild/);
  assert.match(receivedDms[0].content, /sunucusunda bir kullanıcı güvenlik tuzağına takıldı!/);
  assert.match(receivedDms[0].content, /Zamanaşımı \(Timeout\)/);
  assert.match(receivedDms[0].content, /<#channel-trap-99>/);
  assert.match(receivedDms[0].content, /RaidBot/);
});

test('missing or failed non-ban HoneyPot punishment cannot send an applied DM or save a successful case', async () => {
 for (const mode of ['absent', 'api-failure']) {
  const f = fixture(); let dms = 0;
  f.raider.user.send = async () => { dms++; };
  const { channel } = await honeypotService.setupHoneypotChannel(f.guild, f.client, { action: 'timeout' });
  if (mode === 'absent') {
   const fetch = f.guild.members.fetch;
   f.guild.members.fetch = async arg => { if ((typeof arg === 'string' ? arg : arg.user) === f.raider.id) throw { code: 10007 }; return fetch(arg); };
  } else f.raider.timeout = async () => { throw Error('timeout rejected'); };
  const message = { id: `failed-${mode}`, guild: f.guild, channel: { id: channel.id }, author: f.raider.user, member: mode === 'absent' ? null : f.raider, content: 'trap', client: f.client, delete: async () => {} };
  assert.equal(await honeypotService.handleHoneypotMessage(message, f.client), true);
  assert.equal(dms, 0);
  const rows = await db.select().from(moderationCases).where(eq(moderationCases.guildId, f.guild.id));
  assert.equal(rows.length, 0);
 }
});
