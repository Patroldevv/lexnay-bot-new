import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Collection, PermissionFlagsBits } from "discord.js";

const directory = mkdtempSync(join(tmpdir(), "lexnay-tk-"));
process.env.SQLITE_PATH = join(directory, "test.sqlite");

const { db, closeDatabase } = await import("../src/database/index.ts");
const {
  getTicketSettings,
  saveTicketSettings,
  getTicketCategories,
  getTicketCategory,
  saveTicketCategory,
  deleteTicketCategory,
  ensureDefaultTicketCategories,
  isUserBlacklisted,
  addTicketBlacklist,
  removeTicketBlacklist,
  createTicketChannel,
  claimTicket,
  unclaimTicket,
  lockTicket,
  unlockTicket,
  addMemberToTicket,
  removeMemberFromTicket,
  closeTicket,
  deleteTicketChannel,
  reopenTicket,
  recordTicketFeedback,
  getStaffFeedbackStats,
  getTicketStats,
  getUserActiveTickets
} = await import("../src/utils/ticketService.ts");
const {
  generateHtmlTranscript,
  generateTextTranscript
} = await import("../src/utils/ticketTranscript.ts");
const {
  buildTicketOpenPanel,
  buildTicketWelcomeCard,
  buildCloseConfirmationCard,
  buildFeedbackSurveyCard,
  buildFeedbackSurveyDMPayload,
  buildTicketClosedControlCard,
  buildTicketSettingsOverview,
  buildTicketMasterPanelPayload
} = await import("../src/utils/ticketPanel.ts");

after(async () => {
  await closeDatabase();
  rmSync(directory, { recursive: true, force: true });
});

let sequence = 990000000000000000n;
const id = () => String(++sequence);
const picture = "https://cdn.discordapp.com/embed/avatars/0.png";

test("getTicketSettings returns defaults and saveTicketSettings persists updates", async () => {
  const guildId = id();
  const settings = await getTicketSettings(guildId);

  assert.equal(settings.guildId, guildId);
  assert.equal(settings.enabled, true);
  assert.equal(settings.maxTicketsPerUser, 1);
  assert.equal(settings.ticketCounter, 0);

  const updated = await saveTicketSettings(guildId, {
    maxTicketsPerUser: 3,
    logChannelId: "123456789",
    dmTranscript: false
  });

  assert.equal(updated.maxTicketsPerUser, 3);
  assert.equal(updated.logChannelId, "123456789");
  assert.equal(updated.dmTranscript, false);

  const fresh = await getTicketSettings(guildId);
  assert.equal(fresh.maxTicketsPerUser, 3);
  assert.equal(fresh.logChannelId, "123456789");
});

test("ticket categories CRUD and ensureDefaultTicketCategories works", async () => {
  const guildId = id();
  const defaultCats = await ensureDefaultTicketCategories(guildId);

  assert.ok(defaultCats.length >= 4);
  assert.ok(defaultCats.some((c) => c.name === "Genel Destek"));
  assert.ok(defaultCats.some((c) => c.name === "Şikayet & Bildirim"));

  const customCatId = `${guildId}-custom`;
  await saveTicketCategory(guildId, {
    id: customCatId,
    guildId,
    name: "Özel Departman",
    description: "Özel biletler için",
    emojiJson: null,
    staffRoleIds: ["111222333"],
    parentCategoryId: null,
    modalPrompt: "Özel sorunuz?",
    namingFormat: "ozel-{number}",
    orderIndex: 99
  });

  const fetched = await getTicketCategory(guildId, customCatId);
  assert.ok(fetched);
  assert.equal(fetched.name, "Özel Departman");
  assert.deepEqual(fetched.staffRoleIds, ["111222333"]);

  const deleted = await deleteTicketCategory(guildId, customCatId);
  assert.equal(deleted, true);

  const afterDelete = await getTicketCategory(guildId, customCatId);
  assert.equal(afterDelete, null);
});

test("blacklist adds, checks and removes users cleanly", async () => {
  const guildId = id();
  const userId = id();
  const adminId = id();

  assert.equal(await isUserBlacklisted(guildId, userId), false);

  await addTicketBlacklist(guildId, userId, adminId, "Destek sistemini suistimal");
  assert.equal(await isUserBlacklisted(guildId, userId), true);

  const removed = await removeTicketBlacklist(guildId, userId);
  assert.equal(removed, true);
  assert.equal(await isUserBlacklisted(guildId, userId), false);
});

test("createTicketChannel creates channel, sets permissions and blocks duplicate limits", async () => {
  const guildId = id();
  const userId = id();
  const botId = id();
  const staffRoleId = id();

  let createdChannelOptions = null;
  const sentMessages = [];

  const mockChannel = {
    id: id(),
    name: "talep-0001",
    guild: null,
    parentId: null,
    send: async (payload) => {
      sentMessages.push(payload);
      return {
        id: id(),
        delete: async () => {}
      };
    },
    permissionOverwrites: {
      edit: async () => {},
      delete: async () => {}
    }
  };

  const mockGuild = {
    id: guildId,
    name: "Ticket Test Guild",
    channels: {
      cache: new Collection(),
      create: async (options) => {
        createdChannelOptions = options;
        mockChannel.guild = mockGuild;
        mockGuild.channels.cache.set(mockChannel.id, mockChannel);
        return mockChannel;
      }
    },
    roles: {
      everyone: { id: guildId }
    },
    members: {
      fetchMe: async () => ({
        id: botId,
        permissions: {
          has: (perm) => true
        }
      })
    }
  };

  const mockClient = {
    user: {
      id: botId,
      username: "Lexnay",
      displayAvatarURL: () => picture
    },
    users: {
      fetch: async () => null
    }
  };

  const mockUser = {
    id: userId,
    tag: "testuser#0001",
    username: "testuser",
    displayAvatarURL: () => picture
  };

  await ensureDefaultTicketCategories(guildId);
  const categories = await getTicketCategories(guildId);
  const firstCat = categories[0];

  // Set default staff role in settings
  await saveTicketSettings(guildId, { defaultStaffRoleIds: [staffRoleId] });

  const { ticket, channel } = await createTicketChannel(
    mockGuild,
    mockClient,
    mockUser,
    firstCat.id
  );

  assert.ok(ticket);
  assert.equal(ticket.ticketNumber, 1);
  assert.equal(ticket.status, "open");
  assert.equal(channel.id, mockChannel.id);
  assert.ok(createdChannelOptions);
  assert.equal(createdChannelOptions.name, "genel-0001");

  // Verify permission overwrites includes @everyone deny, user allow, bot allow, staff allow
  assert.ok(createdChannelOptions.permissionOverwrites.length >= 4);

  // Check active tickets limit: attempt to open second ticket should fail
  await assert.rejects(
    async () => {
      await createTicketChannel(
        mockGuild,
        mockClient,
        mockUser,
        firstCat.id
      );
    },
    /Aynı anda en fazla 1 adet açık biletiniz olabilir/
  );
});

test("claim, unclaim, lock, and unlock work as expected", async () => {
  const guildId = id();
  const userId = id();
  const staffUser = { id: id(), tag: "staff#0001", username: "staff" };

  const mockChannel = {
    id: id(),
    guild: { id: guildId },
    permissionOverwrites: {
      edit: async () => {}
    },
    send: async () => ({})
  };

  await ensureDefaultTicketCategories(guildId);
  const categories = await getTicketCategories(guildId);

  // Directly create ticket in DB for unit testing lifecycle methods
  const { tickets } = await import("../src/database/schema/tickets.js");
  const ticketId = id();
  await db.insert(tickets).values({
    id: ticketId,
    guildId,
    channelId: mockChannel.id,
    userId,
    categoryId: categories[0].id,
    ticketNumber: 42,
    status: "open",
    priority: "normal",
    createdAt: new Date()
  });

  // Claim
  const claimRes = await claimTicket(ticketId, staffUser, mockChannel);
  assert.equal(claimRes.success, true);

  // Unclaim
  const unclaimRes = await unclaimTicket(ticketId, staffUser, mockChannel);
  assert.equal(unclaimRes.success, true);

  // Lock
  const lockRes = await lockTicket(ticketId, staffUser, mockChannel);
  assert.equal(lockRes.success, true);

  // Unlock
  const unlockRes = await unlockTicket(ticketId, staffUser, mockChannel);
  assert.equal(unlockRes.success, true);
});

test("generateHtmlTranscript and generateTextTranscript escape content and format properly", () => {
  const mockGuild = { id: "1000", name: "Safe & Secure <Server>" };
  const mockChannel = { id: "2000", name: "destek-0001" };
  const mockTicket = {
    id: "tk-123",
    ticketNumber: 1,
    userId: "3000",
    categoryId: "genel",
    priority: "urgent",
    createdAt: new Date("2026-11-06T12:00:00Z"),
    status: "closed"
  };

  const messages = [
    {
      id: "m1",
      createdAt: new Date("2026-11-06T12:01:00Z"),
      author: {
        id: "3000",
        username: "Hacker <script>",
        tag: "Hacker#0001",
        bot: false,
        displayAvatarURL: () => picture
      },
      content: "<script>alert('xss')</script> & safe text",
      cleanContent: "<script>alert('xss')</script> & safe text",
      attachments: new Collection(),
      embeds: []
    }
  ];

  const html = generateHtmlTranscript({
    guild: mockGuild,
    channel: mockChannel,
    ticket: mockTicket,
    messages: messages
  });

  // Must escape <script> and &
  assert.ok(html.includes("&lt;script&gt;alert(&#039;xss&#039;)&lt;/script&gt; &amp; safe text"));
  assert.ok(!html.includes("<script>alert('xss')</script>"));
  assert.ok(html.includes("URGENT"));

  const txt = generateTextTranscript({
    guild: mockGuild,
    channel: mockChannel,
    ticket: mockTicket,
    messages: messages
  });

  assert.ok(txt.includes("LEXNAY DESTEK SISTEMI"));
  assert.ok(txt.includes("Hacker#0001"));
});

test("feedback and statistics aggregate accurately and dispatch live rating logs", async () => {
  const guildId = id();
  const ticketId1 = id();
  const ticketId2 = id();
  const staffId = id();
  const logChannelId = id();

  let logEmbedSent = null;
  const mockLogChannel = {
    id: logChannelId,
    isTextBased: () => true,
    send: async (payload) => {
      logEmbedSent = payload;
      return { id: id() };
    }
  };

  const mockGuild = {
    id: guildId,
    channels: {
      cache: new Collection([[logChannelId, mockLogChannel]]),
      fetch: async (cId) => (cId === logChannelId ? mockLogChannel : null)
    }
  };

  const mockClient = {
    guilds: {
      cache: new Collection([[guildId, mockGuild]]),
      fetch: async (gId) => (gId === guildId ? mockGuild : null)
    }
  };

  await saveTicketSettings(guildId, { logChannelId });

  // Create ticket in DB with claimedByUserId = staffId
  const { tickets } = await import("../src/database/schema/tickets.js");
  await db.insert(tickets).values({
    id: ticketId1,
    guildId,
    channelId: id(),
    userId: id(),
    categoryId: "genel",
    ticketNumber: 99,
    status: "closed",
    claimedByUserId: staffId,
    createdAt: new Date()
  });

  // Rate ticket with mockClient to test live log dispatch
  await recordTicketFeedback(guildId, ticketId1, id(), 5, mockClient, "Harika destek!");
  await recordTicketFeedback(guildId, ticketId2, id(), 4, "İyiydi");

  // Verify live log dispatch
  assert.ok(logEmbedSent, "Live feedback log embed must be sent to log channel");
  assert.ok(logEmbedSent.embeds.length >= 1);

  // Verify global stats & leaderboard
  const stats = await getTicketStats(guildId);
  assert.equal(stats.feedbacksCount, 2);
  assert.equal(stats.avgRating, 4.5);
  assert.ok(stats.staffLeaderboard.length >= 1);
  assert.equal(stats.staffLeaderboard[0].staffId, staffId);
  assert.equal(stats.staffLeaderboard[0].avgRating, 5);

  // Verify staff-specific stats scorecard
  const staffCard = await getStaffFeedbackStats(guildId, staffId);
  assert.equal(staffCard.staffId, staffId);
  assert.equal(staffCard.avgRating, 5);
  assert.equal(staffCard.starBreakdown[5], 1);
  assert.equal(staffCard.feedbacksCount, 1);
});

test("Components V2 panel payloads are structured properly", async () => {
  const guildId = id();
  const settings = await getTicketSettings(guildId);
  const categories = await ensureDefaultTicketCategories(guildId);

  const mockClient = {
    user: {
      username: "Lexnay",
      displayAvatarURL: () => picture
    }
  };

  const openPanel = buildTicketOpenPanel(settings, categories, mockClient);
  assert.ok(openPanel.components.length >= 2);
  assert.equal(openPanel.components[0].type, 17); // Type 17 Container card

  const mockTicket = {
    id: id(),
    guildId,
    channelId: id(),
    userId: id(),
    categoryId: categories[0].id,
    ticketNumber: 7,
    status: "open",
    priority: "normal",
    createdAt: new Date()
  };

  const welcome = buildTicketWelcomeCard(
    mockTicket,
    categories[0],
    { username: "patrol", displayAvatarURL: () => picture },
    mockClient
  );
  assert.ok(welcome.components.length >= 2);

  const confirm = buildCloseConfirmationCard(mockTicket);
  assert.ok(confirm.components.length >= 2);

  const survey = buildFeedbackSurveyCard(mockTicket);
  assert.ok(survey.components.length >= 2);

  const settingsOverview = buildTicketSettingsOverview(settings, categories.length);
  assert.ok(settingsOverview.components.length >= 2);

  // Master panel tabs
  const mainTab = await buildTicketMasterPanelPayload({ id: guildId }, mockClient, "main");
  assert.ok(mainTab.components.length >= 3);

  const categoriesTab = await buildTicketMasterPanelPayload({ id: guildId }, mockClient, "categories");
  assert.ok(categoriesTab.components.length >= 2);

  const blacklistTab = await buildTicketMasterPanelPayload({ id: guildId }, mockClient, "blacklist");
  assert.ok(blacklistTab.components.length >= 2);

  const deployTab = await buildTicketMasterPanelPayload({ id: guildId }, mockClient, "deploy");
  assert.ok(deployTab.components.length >= 2);

  const statsTab = await buildTicketMasterPanelPayload({ id: guildId }, mockClient, "stats");
  assert.ok(statsTab.components.length >= 2);
});

test("department-specific Discord category binding routes ticket creation to bound category", async () => {
  const guildId = id();
  const userId = id();
  const botId = id();
  const generalDiscordCategoryId = id();
  const vipDiscordCategoryId = id();

  let createdChannelOptions = null;

  const mockChannel = {
    id: id(),
    name: "vip-0001",
    guild: null,
    parentId: null,
    send: async () => ({ id: id(), delete: async () => {} }),
    permissionOverwrites: {
      edit: async () => {},
      delete: async () => {}
    }
  };

  const generalCategoryChannel = {
    id: generalDiscordCategoryId,
    type: 4, // ChannelType.GuildCategory
    name: "TICKETS",
    children: { cache: new Collection() }
  };

  const vipCategoryChannel = {
    id: vipDiscordCategoryId,
    type: 4, // ChannelType.GuildCategory
    name: "VIP TICKETS",
    children: { cache: new Collection() }
  };

  const channelMap = new Map([
    [generalDiscordCategoryId, generalCategoryChannel],
    [vipDiscordCategoryId, vipCategoryChannel]
  ]);

  const mockGuild = {
    id: guildId,
    name: "Ticket Category Binding Guild",
    channels: {
      cache: new Collection([
        [generalDiscordCategoryId, generalCategoryChannel],
        [vipDiscordCategoryId, vipCategoryChannel]
      ]),
      fetch: async (channelId) => channelMap.get(channelId) ?? null,
      create: async (options) => {
        createdChannelOptions = options;
        mockChannel.parentId = options.parent ?? null;
        mockChannel.guild = mockGuild;
        mockGuild.channels.cache.set(mockChannel.id, mockChannel);
        return mockChannel;
      }
    },
    roles: {
      everyone: { id: guildId }
    },
    members: {
      fetchMe: async () => ({
        id: botId,
        permissions: {
          has: () => true
        }
      })
    }
  };

  const mockClient = {
    user: {
      id: botId,
      username: "Lexnay",
      displayAvatarURL: () => picture
    },
    users: {
      fetch: async () => null
    }
  };

  const mockUser = {
    id: userId,
    tag: "viptester#0001",
    username: "viptester",
    displayAvatarURL: () => picture
  };

  // Configure default parent category in settings
  await saveTicketSettings(guildId, {
    defaultParentCategoryId: generalDiscordCategoryId
  });

  // Create two departments: one without parentCategoryId, one with vipDiscordCategoryId
  const standardCat = await saveTicketCategory(guildId, {
    id: `${guildId}-standard`,
    guildId,
    name: "Standart",
    description: "Varsayılan kategoride açılır",
    staffRoleIds: [],
    parentCategoryId: null,
    namingFormat: "std-{number}",
    orderIndex: 0
  });

  const vipCat = await saveTicketCategory(guildId, {
    id: `${guildId}-vip-special`,
    guildId,
    name: "VIP Özel",
    description: "Özel VIP kategorisinde açılır",
    staffRoleIds: [],
    parentCategoryId: vipDiscordCategoryId,
    namingFormat: "vip-{number}",
    orderIndex: 1
  });

  assert.equal(vipCat.parentCategoryId, vipDiscordCategoryId);

  // 1. Create ticket under VIP department -> must be placed in vipDiscordCategoryId
  const vipTicketResult = await createTicketChannel(
    mockGuild,
    mockClient,
    mockUser,
    vipCat.id
  );

  assert.ok(vipTicketResult.ticket);
  assert.equal(createdChannelOptions.parent, vipDiscordCategoryId);
  assert.equal(vipTicketResult.channel.parentId, vipDiscordCategoryId);

  // Close VIP ticket to allow user to open another
  await closeTicket(
    vipTicketResult.ticket.id,
    mockUser,
    mockChannel,
    mockClient,
    "Test bitti"
  );

  // 2. Create ticket under Standard department -> must fallback to settings.defaultParentCategoryId
  const stdTicketResult = await createTicketChannel(
    mockGuild,
    mockClient,
    mockUser,
    standardCat.id
  );

  assert.ok(stdTicketResult.ticket);
  assert.equal(createdChannelOptions.parent, generalDiscordCategoryId);
  assert.equal(stdTicketResult.channel.parentId, generalDiscordCategoryId);
});

test("ticket closing revokes user permissions, dispatches safe DM with survey and presents staff control panel with reopen/delete", async () => {
  const guildId = id();
  const userId = id();
  const botId = id();
  const staffUserId = id();

  let dmPayloadSent = null;
  const sentChannelMessages = [];
  const overwriteEdits = [];
  let channelCurrentName = "genel-0001";
  let channelDeleted = false;

  const mockClient = {
    user: { id: botId, username: "Lexnay", displayAvatarURL: () => picture },
    users: {
      fetch: async (targetId) => ({
        id: targetId,
        send: async (payload) => {
          dmPayloadSent = payload;
          return { id: id() };
        }
      })
    }
  };

  const mockChannel = {
    id: id(),
    name: channelCurrentName,
    guild: null,
    parentId: null,
    setName: async (name) => {
      channelCurrentName = name;
      mockChannel.name = name;
    },
    permissionOverwrites: {
      cache: new Collection(),
      edit: async (targetId, perms) => {
        overwriteEdits.push({ targetId, perms });
        mockChannel.permissionOverwrites.cache.set(targetId, { id: targetId, type: 1, ...perms });
      },
      delete: async () => {}
    },
    send: async (payload) => {
      sentChannelMessages.push(payload);
      return { id: id(), delete: async () => {} };
    },
    delete: async () => {
      channelDeleted = true;
    }
  };

  const mockGuild = {
    id: guildId,
    name: "Ticket Lifecycle Test Guild",
    channels: {
      cache: new Collection([[mockChannel.id, mockChannel]]),
      create: async () => mockChannel
    },
    roles: {
      everyone: { id: guildId }
    },
    members: {
      fetchMe: async () => ({
        id: botId,
        permissions: { has: () => true }
      })
    }
  };
  mockChannel.guild = mockGuild;

  const mockUser = {
    id: userId,
    tag: "ticketuser#0001",
    username: "ticketuser",
    displayAvatarURL: () => picture
  };

  const staffUser = {
    id: staffUserId,
    tag: "staff#0001",
    username: "staff",
    displayAvatarURL: () => picture
  };

  await ensureDefaultTicketCategories(guildId);
  const categories = await getTicketCategories(guildId);

  // 1. Create a ticket
  const { ticket, channel } = await createTicketChannel(
    mockGuild,
    mockClient,
    mockUser,
    categories[0].id
  );
  assert.equal(ticket.status, "open");

  // 2. Close ticket
  const closeResult = await closeTicket(
    ticket.id,
    staffUser,
    mockChannel,
    mockClient,
    "Mesele çözümlendi"
  );

  assert.equal(closeResult.success, true);

  // Verify: User permissions to view/send are revoked
  const userRevokeEdit = overwriteEdits.find(
    (e) => e.targetId === userId && e.perms.ViewChannel === false && e.perms.SendMessages === false
  );
  assert.ok(userRevokeEdit, "User ViewChannel and SendMessages must be false upon closing");

  // Verify: Channel renamed to closed format
  assert.equal(channelCurrentName, "kapalı-0001");

  // Verify: DM payload was sent with standard embeds + star rating buttons (NO Type 17 or flags: 32768)
  assert.ok(dmPayloadSent, "DM payload must be sent to user");
  assert.ok(dmPayloadSent.embeds.length >= 1, "DM payload must contain standard embeds");
  assert.ok(dmPayloadSent.components.length >= 1, "DM payload must contain rating buttons");
  assert.ok(dmPayloadSent.files.length >= 2, "DM payload must contain HTML and TXT transcripts");
  assert.equal(dmPayloadSent.flags, undefined, "DM payload must NOT have experimental flags: 32768");

  // Verify: Closed Control Panel sent to staff in channel
  const lastMsg = sentChannelMessages[sentChannelMessages.length - 1];
  assert.ok(lastMsg.components.length >= 2);
  const actionRow = lastMsg.components[1];
  const reopenBtn = actionRow.components.find((c) => c.custom_id.startsWith("lexnay-tk:reopen:"));
  const transcriptBtn = actionRow.components.find((c) => c.custom_id.startsWith("lexnay-tk:transcript:"));
  const deleteBtn = actionRow.components.find((c) => c.custom_id.startsWith("lexnay-tk:delete-confirm:"));
  assert.ok(reopenBtn, "Closed card must have reopen button");
  assert.ok(transcriptBtn, "Closed card must have transcript button");
  assert.ok(deleteBtn, "Closed card must have delete button");

  // 3. Reopen ticket
  const reopenResult = await reopenTicket(ticket.id, staffUser, mockChannel);
  assert.equal(reopenResult.success, true);

  // Verify: User permissions restored
  const userRestoreEdit = overwriteEdits.find(
    (e) => e.targetId === userId && e.perms.ViewChannel === true && e.perms.SendMessages === true
  );
  assert.ok(userRestoreEdit, "User ViewChannel must be restored upon reopen");
  assert.equal(channelCurrentName, "genel-0001");

  // 4. Test deleteTicketChannel
  const deleteResult = await deleteTicketChannel(ticket.id, staffUser, mockChannel, mockClient);
  assert.equal(deleteResult.success, true);
});

test("feedback survey can be toggled off and omits buttons from DM payload", async () => {
  const guildId = id();
  const userId = id();

  // 1. Initial state has survey enabled
  const initialSettings = await getTicketSettings(guildId);
  assert.equal(initialSettings.dmFeedbackSurvey, true);

  const mockTicket = {
    id: id(),
    ticketNumber: 5,
    userId,
    guildId
  };

  const enabledPayload = buildFeedbackSurveyDMPayload(
    mockTicket,
    "Guild Name",
    { id: id() },
    "Test",
    true,
    []
  );
  assert.ok(enabledPayload.components.length >= 1, "Enabled survey must include rating buttons");

  // 2. Disable feedback survey
  await saveTicketSettings(guildId, { dmFeedbackSurvey: false });
  const updatedSettings = await getTicketSettings(guildId);
  assert.equal(updatedSettings.dmFeedbackSurvey, false);

  const disabledPayload = buildFeedbackSurveyDMPayload(
    mockTicket,
    "Guild Name",
    { id: id() },
    "Test",
    false,
    []
  );
  assert.equal(disabledPayload.components.length, 0, "Disabled survey must omit rating buttons from DM");
});
