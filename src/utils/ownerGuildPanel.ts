import { clip } from "./text.js";
import {
  ButtonStyle,
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  type ButtonInteraction,
  type Guild
} from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { componentsV2Flags, container, textDisplay } from "./componentsV2.js";

const pageSize = 5;
const customIdPrefix = "owner-guilds";

type GuildSortMode = "members-desc" | "members-asc" | "name-asc";

export interface OwnerGuildPanelOptions {
  page?: number;
  query?: string;
  sort?: GuildSortMode;
}

interface ListedGuild {
  id: string;
  name: string;
  memberCount: number;
}

export function buildOwnerGuildPanel(
  client: LexnayClient,
  options: OwnerGuildPanelOptions = {}
): Record<string, unknown>[] {
  const query = options.query?.trim() ?? "";
  const sort = options.sort ?? "members-desc";
  const guilds = filterAndSortGuilds(client, query, sort);
  const maxPage = Math.max(Math.ceil(guilds.length / pageSize) - 1, 0);
  const page = Math.min(Math.max(options.page ?? 0, 0), maxPage);
  const visibleGuilds = guilds.slice(page * pageSize, page * pageSize + pageSize);

  return [
    container(
      textDisplay("## Bot Sahibi Sunucu Paneli"),
      textDisplay(
        [
          `Toplam sunucu: ${client.guilds.cache.size}`,
          `Filtrelenen sunucu: ${guilds.length}`,
          `Sayfa: ${page + 1}/${maxPage + 1}`,
          `Sıralama: ${formatSortMode(sort)}`,
          query ? `Arama: ${query}` : "Arama: yok"
        ].join("\n")
      ),
      textDisplay(formatGuildList(visibleGuilds))
    ),
    buttonRow(
      button("Önceki", pageCustomId(page - 1, sort, query), ButtonStyle.Secondary, page <= 0),
      button(
        "Sonraki",
        pageCustomId(page + 1, sort, query),
        ButtonStyle.Secondary,
        page >= maxPage
      )
    ),
    buttonRow(
      ...visibleGuilds.map((guild, index) =>
        button(`Davet ${index + 1}`, inviteCustomId(guild.id), ButtonStyle.Primary)
      )
    ),
    buttonRow(
      ...visibleGuilds.map((guild, index) =>
        button(`Çık ${index + 1}`, leaveCustomId(guild.id), ButtonStyle.Danger)
      )
    )
  ];
}

export function parseOwnerGuildArgs(args: string[]): OwnerGuildPanelOptions {
  const joinedArgs = args.join(" ").trim();
  const sort = args.includes("--az")
    ? "members-asc"
    : args.includes("--isim")
      ? "name-asc"
      : "members-desc";
  const query = joinedArgs
    .replaceAll("--az", "")
    .replaceAll("--isim", "")
    .replaceAll("--çok", "")
    .trim();

  return { query, sort };
}

export async function handleOwnerGuildButton(
  interaction: ButtonInteraction,
  client: LexnayClient
): Promise<void> {
  const parts = interaction.customId.split(":");
  const action = parts[1];

  if (action === "page") {
    const page = Number(parts[2] ?? 0);
    const sort = parseSortMode(parts[3]);
    const query = decodeURIComponent(parts[4] ?? "");

    await interaction.update({
      components: buildOwnerGuildPanel(client, { page, sort, query }) as never,
      flags: componentsV2Flags
    });
    return;
  }

  if (action === "invite") {
    const guildId = parts[2];
    const guild = guildId ? client.guilds.cache.get(guildId) : undefined;

    if (!guild) {
      await replyEphemeralPanel(interaction, "Sunucu bulunamadı", ["Bot bu sunucuyu cache içinde bulamadı."]);
      return;
    }

    const inviteUrl = await createInviteForGuild(guild);
    await replyEphemeralPanel(interaction, "Davet Linki", [
      `Sunucu: ${guild.name}`,
      inviteUrl ? `Davet: ${inviteUrl}` : "Davet oluşturulamadı. Botun yetkilerini kontrol et."
    ]);
    return;
  }

  if (action === "leave") {
    const guildId = parts[2];
    const guild = guildId ? client.guilds.cache.get(guildId) : undefined;

    if (!guild) {
      await replyEphemeralPanel(interaction, "Sunucu bulunamadı", ["Bot bu sunucuyu cache içinde bulamadı."]);
      return;
    }

    const guildName = guild.name;
    await guild.leave();
    await replyEphemeralPanel(interaction, "Sunucudan Çıkıldı", [`Sunucu: ${guildName}`]);
  }
}

export function isOwnerGuildButton(customId: string): boolean {
  return customId.startsWith(`${customIdPrefix}:`);
}

function filterAndSortGuilds(
  client: LexnayClient,
  query: string,
  sort: GuildSortMode
): ListedGuild[] {
  const normalizedQuery = query.toLocaleLowerCase("tr-TR");
  const guilds = client.guilds.cache
    .map((guild) => ({
      id: guild.id,
      name: guild.name,
      memberCount: guild.memberCount
    }))
    .filter((guild) => {
      if (!normalizedQuery) {
        return true;
      }

      return (
        guild.id.includes(normalizedQuery) ||
        guild.name.toLocaleLowerCase("tr-TR").includes(normalizedQuery)
      );
    });

  return guilds.sort((left, right) => {
    if (sort === "members-asc") {
      return left.memberCount - right.memberCount;
    }

    if (sort === "name-asc") {
      return left.name.localeCompare(right.name, "tr-TR");
    }

    return right.memberCount - left.memberCount;
  });
}

function formatGuildList(guilds: ListedGuild[]): string {
  if (guilds.length === 0) {
    return "Listelenecek sunucu bulunamadı.";
  }

  return guilds
    .map(
      (guild, index) =>
        `${index + 1}. ${guild.name}\nID: ${guild.id}\nÜye: ${guild.memberCount}`
    )
    .join("\n\n");
}

function formatSortMode(sort: GuildSortMode): string {
  if (sort === "members-asc") {
    return "Üye sayısı artan";
  }

  if (sort === "name-asc") {
    return "İsim A-Z";
  }

  return "Üye sayısı azalan";
}

function parseSortMode(value: string | undefined): GuildSortMode {
  if (value === "members-asc" || value === "name-asc") {
    return value;
  }

  return "members-desc";
}

function pageCustomId(page: number, sort: GuildSortMode, query: string): string {
  return `${customIdPrefix}:page:${page}:${sort}:${clip(encodeURIComponent(query), 40)}`;
}

function inviteCustomId(guildId: string): string {
  return `${customIdPrefix}:invite:${guildId}`;
}

function leaveCustomId(guildId: string): string {
  return `${customIdPrefix}:leave:${guildId}`;
}

function button(
  label: string,
  customId: string,
  style: ButtonStyle,
  disabled = false
): Record<string, unknown> {
  return {
    type: 2,
    label,
    style,
    custom_id: customId,
    disabled
  };
}

function buttonRow(...buttons: Record<string, unknown>[]): Record<string, unknown> {
  return {
    type: 1,
    components: buttons
  };
}

async function createInviteForGuild(guild: Guild): Promise<string | null> {
  const selfMember = guild.members.me;

  if (!selfMember) {
    return null;
  }

  const channels = guild.channels.cache.filter(
    (channel) =>
      channel.type === ChannelType.GuildText ||
      channel.type === ChannelType.GuildAnnouncement ||
      channel.type === ChannelType.GuildVoice
  );

  for (const channel of channels.values()) {
    if (!("createInvite" in channel)) {
      continue;
    }

    const permissions = channel.permissionsFor(selfMember);

    if (!permissions?.has(PermissionFlagsBits.CreateInstantInvite)) {
      continue;
    }

    const invite = await channel.createInvite({
      maxAge: 300,
      maxUses: 1,
      unique: true,
      reason: "Lexnay owner paneli üzerinden anlık davet oluşturuldu."
    });

    return invite.url;
  }

  return null;
}

async function replyEphemeralPanel(
  interaction: ButtonInteraction,
  title: string,
  lines: string[]
): Promise<void> {
  await interaction.reply({
    components: [container(textDisplay(`## ${title}`), textDisplay(lines.join("\n")))] as never,
    flags: MessageFlags.Ephemeral | componentsV2Flags
  });
}
