import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Collection, PermissionFlagsBits, PermissionsBitField } from "discord.js";

const directory = mkdtempSync(join(tmpdir(), "lexnay-ar-test-"));
process.env.SQLITE_PATH = join(directory, "test.sqlite");

const { closeDatabase } = await import("../src/database/index.ts");
const {
  getAutoResponderSettings,
  saveAutoResponderSettings,
  getAutoResponders,
  getAutoResponderById,
  createAutoResponder,
  updateAutoResponder,
  deleteAutoResponder,
  toggleAutoResponder,
  toggleAutoResponderSystem,
  matchesTrigger,
  interpolateResponse,
  canManageAutoResponders,
  handleAutoResponderMessage,
  clearAutoResponderCache
} = await import("../src/utils/autoResponderService.ts");
const {
  buildAutoResponderMasterPanelPayload,
  buildAutoResponderAddModal,
  buildAutoResponderEditModal
} = await import("../src/utils/autoResponderPanel.ts");

after(async () => {
  await closeDatabase();
  rmSync(directory, { recursive: true, force: true });
});

const mockGuildId = "910000000000000001";

test("getAutoResponderSettings returns defaults and saveAutoResponderSettings persists updates", async () => {
  const settings = await getAutoResponderSettings(mockGuildId);
  assert.equal(settings.guildId, mockGuildId);
  assert.equal(settings.enabled, true);
  assert.equal(settings.cooldownSeconds, 3);
  assert.equal(settings.defaultReplyMode, "reply");
  assert.equal(settings.defaultDeleteTrigger, false);

  const updated = await saveAutoResponderSettings(mockGuildId, {
    cooldownSeconds: 5,
    defaultDeleteTrigger: true,
    defaultReplyMode: "send"
  });

  assert.equal(updated.cooldownSeconds, 5);
  assert.equal(updated.defaultDeleteTrigger, true);
  assert.equal(updated.defaultReplyMode, "send");

  // Re-read to confirm persistence
  const reloaded = await getAutoResponderSettings(mockGuildId);
  assert.equal(reloaded.cooldownSeconds, 5);
});

test("create, retrieve, update, toggle and delete auto-responders", async () => {
  clearAutoResponderCache(mockGuildId);

  // 1. Create
  const created = await createAutoResponder(mockGuildId, {
    trigger: "sa",
    response: "Aleyküm selam {user}, hoş geldin!",
    matchType: "exact",
    caseSensitive: false,
    deleteTrigger: false,
    replyMode: "reply",
    createdByUserId: "123456789"
  });

  assert.ok(created.id.startsWith("ar_"));
  assert.equal(created.trigger, "sa");
  assert.equal(created.matchType, "exact");
  assert.equal(created.enabled, true);
  assert.equal(created.triggerCount, 0);

  // 2. Retrieve
  const list = await getAutoResponders(mockGuildId);
  assert.equal(list.length, 1);
  assert.equal(list[0]?.id, created.id);

  const byId = await getAutoResponderById(mockGuildId, created.id);
  assert.equal(byId?.trigger, "sa");

  // 3. Update
  const updated = await updateAutoResponder(mockGuildId, created.id, {
    response: "Aleyküm selam!",
    matchType: "contains",
    deleteTrigger: true
  });
  assert.equal(updated?.response, "Aleyküm selam!");
  assert.equal(updated?.matchType, "contains");
  assert.equal(updated?.deleteTrigger, true);

  // 4. Toggle single item
  const toggledOff = await toggleAutoResponder(mockGuildId, created.id);
  assert.equal(toggledOff?.enabled, false);
  const toggledOn = await toggleAutoResponder(mockGuildId, created.id);
  assert.equal(toggledOn?.enabled, true);

  // 5. Delete
  const deleted = await deleteAutoResponder(mockGuildId, created.id);
  assert.equal(deleted, true);

  const afterDeleteList = await getAutoResponders(mockGuildId);
  assert.equal(afterDeleteList.length, 0);
});

test("toggleAutoResponderSystem toggles guild-wide state", async () => {
  const s1 = await toggleAutoResponderSystem(mockGuildId);
  assert.equal(s1.enabled, false);

  const s2 = await toggleAutoResponderSystem(mockGuildId);
  assert.equal(s2.enabled, true);
});

test("matchesTrigger evaluates exact, contains, startsWith, endsWith and caseSensitivity", () => {
  const baseItem = {
    id: "test_1",
    guildId: mockGuildId,
    trigger: "selam",
    response: "merhaba",
    matchType: "exact",
    caseSensitive: false,
    enabled: true,
    replyMode: "default",
    deleteTrigger: false,
    embed: false,
    triggerCount: 0,
    createdByUserId: "123",
    createdAt: new Date(),
    updatedAt: new Date()
  };

  // 1. Exact match (case insensitive)
  assert.equal(matchesTrigger("selam", baseItem), true);
  assert.equal(matchesTrigger("SELAM", baseItem), true);
  assert.equal(matchesTrigger("selamlar", baseItem), false);

  // 2. Exact match (case sensitive)
  const caseSensitiveItem = { ...baseItem, caseSensitive: true };
  assert.equal(matchesTrigger("selam", caseSensitiveItem), true);
  assert.equal(matchesTrigger("SELAM", caseSensitiveItem), false);

  // 3. Contains match
  const containsItem = { ...baseItem, matchType: "contains" };
  assert.equal(matchesTrigger("herkese selam dostlar", containsItem), true);
  assert.equal(matchesTrigger("günaydın millet", containsItem), false);

  // Kısa kelimelerde kelime sınırı kontrolü ("sa" -> "kasa" içinde eşleşmemeli, "sa beyler" içinde eşleşmeli)
  const shortContainsItem = { ...baseItem, trigger: "sa", matchType: "contains" };
  assert.equal(matchesTrigger("herkese sa!", shortContainsItem), true);
  assert.equal(matchesTrigger("sa beyler", shortContainsItem), true);
  assert.equal(matchesTrigger("kasa açtım", shortContainsItem), false);
  assert.equal(matchesTrigger("masal anlattı", shortContainsItem), false);

  // 4. StartsWith match
  const startsWithItem = { ...baseItem, matchType: "startsWith" };
  assert.equal(matchesTrigger("selam nasılsınız", startsWithItem), true);
  assert.equal(matchesTrigger("arkadaşlar selam", startsWithItem), false);

  // 5. EndsWith match
  const endsWithItem = { ...baseItem, matchType: "endsWith" };
  assert.equal(matchesTrigger("herkese benden selam", endsWithItem), true);
  assert.equal(matchesTrigger("selam canlar", endsWithItem), false);

  // 6. Disabled item returns false
  const disabledItem = { ...baseItem, enabled: false };
  assert.equal(matchesTrigger("selam", disabledItem), false);
});

test("interpolateResponse replaces placeholders accurately", () => {
  const fakeMessage = {
    guild: {
      id: "guild_123",
      name: "Lexnay Topluluğu",
      memberCount: 1500
    },
    author: {
      id: "user_456",
      username: "Ahmet",
      tag: "Ahmet#0001"
    },
    channel: {
      id: "channel_789",
      name: "genel-sohbet"
    }
  };

  const template = "Merhaba {user}, {guild.name} sunucusuna hoş geldin! Kanal: {channel}, Toplam Üye: {guild.memberCount}";
  const result = interpolateResponse(template, fakeMessage);

  assert.equal(
    result,
    "Merhaba <@user_456>, Lexnay Topluluğu sunucusuna hoş geldin! Kanal: <#channel_789>, Toplam Üye: 1500"
  );
});

test("canManageAutoResponders verifies guild permissions", () => {
  const makeMember = (perms = 0n, isGuildOwner = false) => ({
    id: "user_999",
    guild: {
      id: mockGuildId,
      ownerId: isGuildOwner ? "user_999" : "owner_111"
    },
    permissions: new PermissionsBitField(perms)
  });

  // Regular user -> false
  assert.equal(canManageAutoResponders(makeMember(0n, false)), false);

  // Server owner -> true
  assert.equal(canManageAutoResponders(makeMember(0n, true)), true);

  // ManageGuild perm -> true
  assert.equal(canManageAutoResponders(makeMember(PermissionFlagsBits.ManageGuild, false)), true);

  // Administrator perm -> true
  assert.equal(canManageAutoResponders(makeMember(PermissionFlagsBits.Administrator, false)), true);
});

test("handleAutoResponderMessage handles auto-reply, cooldown, and ignored filters", async () => {
  clearAutoResponderCache(mockGuildId);

  // Settings
  await saveAutoResponderSettings(mockGuildId, {
    enabled: true,
    cooldownSeconds: 2,
    defaultReplyMode: "reply",
    ignoredChannelIds: ["ignored_channel_1"],
    ignoredRoleIds: ["ignored_role_1"]
  });

  // Create an auto-responder
  await createAutoResponder(mockGuildId, {
    trigger: "ip",
    response: "Sunucu IP adresimiz: play.lexnay.com",
    matchType: "exact",
    createdByUserId: "1001"
  });

  let replyCount = 0;
  let replyContent = "";
  let deleteCalled = false;

  const mockChannel = {
    id: "channel_valid",
    send: async (payload) => {
      replyCount++;
      replyContent = payload.content;
    }
  };

  const mockRoleCache = new Collection();

  const createMockMessage = (content, opts = {}) => ({
    guild: { id: mockGuildId, name: "TestGuild", memberCount: 100 },
    author: { id: opts.userId ?? "user_normal", bot: opts.bot ?? false, username: "Player" },
    webhookId: opts.webhookId ?? null,
    channel: opts.channel ?? mockChannel,
    content,
    member: {
      roles: {
        cache: opts.hasIgnoredRole ? new Collection([["ignored_role_1", { id: "ignored_role_1" }]]) : mockRoleCache
      }
    },
    deletable: true,
    delete: async () => {
      deleteCalled = true;
    },
    reply: async (payload) => {
      replyCount++;
      replyContent = payload.content;
    }
  });

  // 1. Bot message is skipped
  assert.equal(await handleAutoResponderMessage(createMockMessage("ip", { bot: true })), false);
  assert.equal(replyCount, 0);

  // 2. Webhook message is skipped
  assert.equal(await handleAutoResponderMessage(createMockMessage("ip", { webhookId: "wh_1" })), false);
  assert.equal(replyCount, 0);

  // 3. Command message (starts with prefix) is skipped
  assert.equal(await handleAutoResponderMessage(createMockMessage("!yardım")), false);
  assert.equal(replyCount, 0);

  // 4. Ignored channel is skipped
  const ignoredChanMsg = createMockMessage("ip", { channel: { id: "ignored_channel_1" } });
  assert.equal(await handleAutoResponderMessage(ignoredChanMsg), false);
  assert.equal(replyCount, 0);

  // 5. Ignored role is skipped
  const ignoredRoleMsg = createMockMessage("ip", { hasIgnoredRole: true });
  assert.equal(await handleAutoResponderMessage(ignoredRoleMsg), false);
  assert.equal(replyCount, 0);

  // 6. Valid trigger message executes
  const validMsg = createMockMessage("ip");
  const handled = await handleAutoResponderMessage(validMsg);
  assert.equal(handled, true);
  assert.equal(replyCount, 1);
  assert.equal(replyContent, "Sunucu IP adresimiz: play.lexnay.com");

  // 7. Cooldown prevents immediate re-trigger for same user & trigger
  const fastRepeatMsg = createMockMessage("ip");
  const cooldownHandled = await handleAutoResponderMessage(fastRepeatMsg);
  assert.equal(cooldownHandled, false);
  assert.equal(replyCount, 1); // unchanged
});

test("buildAutoResponderMasterPanelPayload and Modals produce valid Discord components", async () => {
  const fakeGuild = {
    id: mockGuildId,
    client: {
      user: {
        username: "Lexnay",
        displayAvatarURL: () => "https://example.com/avatar.png"
      }
    }
  };

  // Main view payload
  const mainPayload = await buildAutoResponderMasterPanelPayload(fakeGuild, { view: "main" });
  assert.equal(mainPayload.flags, 32768);
  assert.ok(mainPayload.components.length >= 2);

  // List view payload
  const listPayload = await buildAutoResponderMasterPanelPayload(fakeGuild, { view: "list", page: 1 });
  assert.equal(listPayload.flags, 32768);
  assert.ok(listPayload.components.length >= 2);

  // Settings view payload
  const settingsPayload = await buildAutoResponderMasterPanelPayload(fakeGuild, { view: "settings" });
  assert.equal(settingsPayload.flags, 32768);
  assert.ok(settingsPayload.components.length >= 2);

  // Add modal
  const addModal = buildAutoResponderAddModal();
  assert.equal(addModal.data.custom_id, "lexnay-ar:submit-add-modal");
  assert.ok(addModal.components.length >= 3);

  // Edit modal
  const editModal = buildAutoResponderEditModal({
    id: "ar_sample",
    guildId: mockGuildId,
    trigger: "deneme",
    response: "test yanıtı",
    matchType: "exact",
    caseSensitive: false,
    enabled: true,
    replyMode: "reply",
    deleteTrigger: false,
    embed: false,
    triggerCount: 5,
    createdByUserId: "123",
    createdAt: new Date(),
    updatedAt: new Date()
  });
  assert.equal(editModal.data.custom_id, "lexnay-ar:submit-edit-modal:ar_sample");
  assert.ok(editModal.components.length >= 3);
});
