import type { Image } from "@napi-rs/canvas";
import { canvasRuntime, createKit, formatCompact, formatHours, formatNumber, palette, safeName, withRenderSlot } from "./cardKit.js";
import type { UserStats } from "./statsService.js";

export interface UserCardInput {
  displayName: string; username: string; guildName: string;
  createdAt: number; joinedAt: number | null;
  stats: UserStats; textChannel: string | null; voiceChannel: string | null;
  avatar?: Buffer;
}
export interface ListItem { name: string; value: string }
export interface OverviewCardInput {
  guildName: string; guildIcon?: Buffer; range: number;
  messageMembers: ListItem[]; messageChannels: ListItem[]; voiceMembers: ListItem[]; voiceChannels: ListItem[];
}
export interface ListCardInput {
  guildName: string; guildIcon?: Buffer; range: number; title: string; kind: "messages" | "voice";
  items: ListItem[]; offset: number;
}

const date = (time: number) => new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(time);
const footer = (range: number) => `Geriye Dönük: Son ${range} gün — Saat Dilimi: UTC`;

async function decode(buffer?: Buffer): Promise<Image | null> {
  if (!buffer || buffer.length > 2_000_000) return null;
  try {
    const { loadImage } = await canvasRuntime();
    const image = await loadImage(buffer);
    return image.width > 0 && image.height > 0 && image.width <= 2048 && image.height <= 2048 ? image : null;
  } catch { return null; }
}

export function renderUserCard(data: UserCardInput): Promise<Buffer> {
  return withRenderSlot(async () => {
    const { createCanvas } = await canvasRuntime();
    const width = 1296, height = 712;
    const canvas = createCanvas(width, height), ctx = canvas.getContext("2d");
    const k = createKit(ctx);
    k.background(width, height);
    const name = safeName(data.displayName, safeName(data.username, "Kullanıcı"));
    k.portrait(await decode(data.avatar), 28, 22, 96, 20, name);
    k.text(name, 142, 66, 44, palette.text, { bold: true, max: 420 });
    const tagX = 142 + Math.min(420, k.measure(name, 44, true)) + 14;
    const tag = `@${safeName(data.username, "kullanici")}`, guildName = safeName(data.guildName, "Sunucu");
    const tagBeside = 624 - tagX >= 110;
    if (tagBeside) k.text(tag, tagX, 66, 26, palette.dim, { max: 624 - tagX });
    k.text(tagBeside ? guildName : `${tag} • ${guildName}`, 142, 108, 30, palette.muted, { max: 480 });
    for (const [x, w, label, value] of [[646, 328, "Hesap Açılışı", date(data.createdAt)], [992, 276, "Katılım", data.joinedAt ? date(data.joinedAt) : "—"]] as const) {
      k.box(x - 12, 50, w, 62, 12, palette.row, true);
      k.text(value, x - 12 + w / 2, 91, 28, palette.muted, { align: "center", max: w - 20 });
      k.box(x, 22, 172, 38, 10, palette.tab);
      k.text(label, x + 86, 49, 21, palette.text, { bold: true, align: "center", max: 160 });
    }

    const { stats } = data;
    const rankText = (rank: number | null) => (rank ? `#${formatNumber(rank)}` : "—");
    let y = k.panel(28, 132, 400, 240, "Sunucu Sıraları", k.iconTrophy);
    for (const [label, rank] of [["Mesaj", stats.rank.messages], ["Ses", stats.rank.voice]] as const) {
      k.tabRow(44, y, 368, 72, 176, label, 30);
      k.text(rankText(rank), 44 + 176 + 96, y + 48, 32, palette.text, { align: "center", max: 180 });
      y += 84;
    }
    y = k.panel(448, 132, 400, 240, "Mesajlar", k.iconHash);
    for (const range of [1, 7, 14] as const) {
      k.tabRow(464, y, 368, 50, 82, `${range}g`);
      k.amount(formatCompact(stats.messages[range]), "mesaj", 464 + 100, y + 35, 28, 260);
      y += 60;
    }
    y = k.panel(868, 132, 400, 240, "Ses Aktivitesi", k.iconSpeaker);
    for (const range of [1, 7, 14] as const) {
      k.tabRow(884, y, 368, 50, 82, `${range}g`);
      k.amount(formatHours(stats.voice[range]), "saat", 884 + 100, y + 35, 28, 260);
      y += 60;
    }

    y = k.panel(28, 394, 600, 246, "En Aktif Kanallar", k.iconChart);
    const channels: [string | null, string, (x: number, y: number, s: number, c: string) => void][] = [
      [data.textChannel, stats.topTextChannel ? `${formatCompact(stats.topTextChannel.value)} mesaj` : "", k.iconHash],
      [data.voiceChannel, stats.topVoiceChannel ? `${formatHours(stats.topVoiceChannel.value)} saat` : "", k.iconSpeaker]
    ];
    for (const [channel, value, icon] of channels) {
      icon(46, y + 12, 34, palette.muted);
      k.box(98, y, 270, 64, 10, palette.row);
      k.text(channel ? safeName(channel, "kanal") : "Veri yok", 114, y + 41, 25, channel ? palette.text : palette.dim, { bold: Boolean(channel), max: 240 });
      k.text(value, 384, y + 41, 27, palette.muted, { max: 224 });
      y += 76;
    }

    k.panel(658, 394, 610, 246, "Grafikler");
    k.box(1004, 408, 14, 14, 7, palette.green); k.text("Mesaj", 1028, 424, 24, palette.muted, { bold: true });
    k.box(1118, 408, 14, 14, 7, palette.pink); k.text("Ses", 1142, 424, 24, palette.muted, { bold: true });
    k.line(stats.dailyMessages, 676, 456, 574, 168, palette.green);
    k.line(stats.dailyVoice, 676, 456, 574, 168, palette.pink);

    k.text(footer(14), 32, 686, 22, palette.muted);
    k.text("Lexnay tarafından", 1264, 686, 22, palette.muted, { align: "right" });
    return canvas.encode("png");
  });
}

async function header(k: ReturnType<typeof createKit>, guildName: string, guildIcon: Buffer | undefined, subtitle: string) {
  k.portrait(await decode(guildIcon), 28, 24, 72, 16, guildName);
  k.text(safeName(guildName, "Sunucu"), 120, 62, 38, palette.text, { bold: true, max: 1000 });
  k.iconTrophy(120, 76, 26, palette.muted);
  k.text(subtitle, 154, 98, 24, palette.muted);
}

function rows(k: ReturnType<typeof createKit>, items: ListItem[], offset: number, x: number, y: number, w: number, count: number, rowH: number, gap: number) {
  for (let index = 0; index < count; index++) {
    const item = items[index];
    const top = y + index * (rowH + gap);
    k.box(x, top, w, rowH, 10, palette.row);
    k.box(x, top, 50, rowH, 10, palette.rowDark);
    k.text(String(offset + index + 1), x + 25, top + rowH / 2 + 8, 24, palette.text, { bold: true, align: "center" });
    if (!item) continue;
    const pill = Math.min(150, Math.max(92, k.measure(item.value, 22, true) + 28));
    k.text(item.name, x + 66, top + rowH / 2 + 8, 24, palette.text, { bold: true, max: w - 66 - pill - 24 });
    k.box(x + w - pill - 10, top + 8, pill, rowH - 16, 8, palette.rowDark);
    k.text(item.value, x + w - 10 - pill / 2, top + rowH / 2 + 8, 22, palette.muted, { bold: true, align: "center", max: pill - 10 });
  }
}

export function renderOverviewCard(data: OverviewCardInput): Promise<Buffer> {
  return withRenderSlot(async () => {
    const { createCanvas } = await canvasRuntime();
    const width = 1200, height = 650;
    const canvas = createCanvas(width, height), ctx = canvas.getContext("2d");
    const k = createKit(ctx);
    k.background(width, height);
    await header(k, data.guildName, data.guildIcon, "Top İstatistikler");
    const sections: [string, (x: number, y: number, s: number, c: string) => void, ListItem[], ListItem[], number][] = [
      ["Mesajlar", k.iconHash, data.messageMembers, data.messageChannels, 132],
      ["Ses Aktivitesi", k.iconSpeaker, data.voiceMembers, data.voiceChannels, 372]
    ];
    for (const [title, icon, members, channels, top] of sections) {
      icon(28, top, 32, palette.muted);
      k.text(title, 72, top + 28, 30, palette.text, { bold: true });
      rows(k, members, 0, 28, top + 46, 560, 3, 52, 10);
      rows(k, channels, 0, 612, top + 46, 560, 3, 52, 10);
    }
    k.text(footer(data.range), 32, 626, 21, palette.muted);
    k.text("Lexnay tarafından", 1168, 626, 21, palette.muted, { align: "right" });
    return canvas.encode("png");
  });
}

export function renderListCard(data: ListCardInput): Promise<Buffer> {
  return withRenderSlot(async () => {
    const { createCanvas } = await canvasRuntime();
    const width = 1200, height = 560;
    const canvas = createCanvas(width, height), ctx = canvas.getContext("2d");
    const k = createKit(ctx);
    k.background(width, height);
    await header(k, data.guildName, data.guildIcon, "Top İstatistikler");
    (data.kind === "voice" ? k.iconSpeaker : k.iconHash)(28, 134, 32, palette.muted);
    k.text(data.title, 72, 162, 30, palette.text, { bold: true });
    rows(k, data.items.slice(0, 5), data.offset, 28, 184, 560, 5, 54, 10);
    rows(k, data.items.slice(5, 10), data.offset + 5, 612, 184, 560, 5, 54, 10);
    k.text(footer(data.range), 32, 536, 21, palette.muted);
    k.text("Lexnay tarafından", 1168, 536, 21, palette.muted, { align: "right" });
    return canvas.encode("png");
  });
}
