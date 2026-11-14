import { canvasRuntime, createKit, formatNumber, palette, safeName } from './cardKit.js';
import { levelThreshold } from './levelCurve.js';

export interface RankCardInput {
  displayName: string; username: string; guildName: string;
  level: number; rank: number; textXp: number; voiceXp: number; totalXp: number;
  levelBase: number; levelGrowth: number; avatar?: Buffer;
}
const width = 1200, height = 500;
export function rankProgress(total: number, level: number, base: number, growth: number) {
  const needed = Math.max(1, levelThreshold(level + 1, base, growth) - levelThreshold(level, base, growth));
  const earned = Math.max(0, Math.min(needed, total - levelThreshold(level, base, growth)));
  return { earned, needed, remaining: needed - earned, ratio: earned / needed };
}

/** Pure renderer: no network access, and no database or Discord client dependency. */
export async function renderRankCard(data: RankCardInput): Promise<Buffer> {
  const { createCanvas, loadImage } = await canvasRuntime();
  const canvas = createCanvas(width, height), ctx = canvas.getContext('2d');
  const k = createKit(ctx);
  k.background(width, height);
  k.box(28, 28, 5, 28, 2, palette.accent);
  k.text('LEXNAY', 46, 52, 26, palette.text, { bold: true });
  k.text(safeName(data.guildName, 'Sunucu Profili'), 1172, 51, 22, palette.muted, { align: 'right', max: 680 });

  k.box(28, 78, 1144, 244, 18, palette.panel, true);
  // Avatar is optional. A monogram keeps the card usable if the CDN is unavailable.
  let avatar = null;
  if (data.avatar && data.avatar.length <= 2_000_000) {
    try {
      const decoded = await loadImage(data.avatar);
      if (decoded.width > 0 && decoded.height > 0 && decoded.width <= 2048 && decoded.height <= 2048) avatar = decoded;
    } catch { /* Corrupt/unavailable avatar uses the monogram. */ }
  }
  const name = safeName(data.displayName, safeName(data.username, 'Kullanıcı'));
  k.portrait(avatar, 54, 128, 144, 28, name);
  k.text(name, 226, 178, 46, palette.text, { bold: true, max: 650 });
  k.text(`@${safeName(data.username, 'kullanici')}`, 228, 218, 24, palette.dim, { max: 650 });
  k.box(226, 238, 300, 44, 12, palette.row);
  k.text(`SUNUCU SIRASI  #${formatNumber(data.rank)}`, 244, 268, 20, palette.accent, { bold: true, max: 266 });
  k.box(920, 106, 224, 38, 10, palette.tab);
  k.text('SEVİYE', 1032, 132, 21, palette.text, { bold: true, align: 'center' });
  k.box(920, 144, 224, 150, 12, palette.row);
  k.text(formatNumber(data.level), 1032, 252, 84, palette.text, { bold: true, align: 'center', max: 204 });

  const progress = rankProgress(data.totalXp, data.level, data.levelBase, data.levelGrowth);
  k.box(28, 342, 700, 130, 18, palette.panel, true);
  k.text('Seviye İlerlemesi', 48, 382, 26, palette.text, { bold: true });
  k.text(`%${Math.floor(progress.ratio * 100)}`, 708, 382, 24, palette.accent, { bold: true, align: 'right' });
  k.box(48, 398, 660, 20, 10, palette.row);
  if (progress.ratio > 0) {
    const bar = ctx.createLinearGradient(48, 0, 708, 0); bar.addColorStop(0, '#6ce0c4'); bar.addColorStop(.55, '#76c4ed'); bar.addColorStop(1, '#a09cff');
    const fill = Math.max(2, 660 * progress.ratio);
    ctx.fillStyle = bar; ctx.beginPath(); ctx.roundRect(48, 398, fill, 20, Math.min(10, fill / 2)); ctx.fill();
  }
  k.text(`${formatNumber(progress.earned)} / ${formatNumber(progress.needed)} XP`, 48, 454, 22, palette.text, { bold: true, max: 320 });
  k.text(`Sonraki seviyeye ${formatNumber(progress.remaining)} XP`, 708, 454, 20, palette.muted, { align: 'right', max: 340 });

  k.box(748, 342, 424, 130, 18, palette.panel, true);
  [['Metin', data.textXp], ['Ses', data.voiceXp], ['Toplam', data.totalXp]].forEach(([label, value], index) => {
    const y = 354 + index * 36;
    k.tabRow(764, y, 392, 32, 104, String(label), 19);
    k.text(`${formatNumber(Number(value))} XP`, 764 + 120, y + 23, 21, palette.text, { bold: true, max: 262 });
  });
  return canvas.encode('png');
}

/** Only Discord's static avatar CDN is fetched; timeout, redirects and body size are bounded. */
export async function loadDiscordAvatar(url: string): Promise<Buffer | undefined> {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || !['cdn.discordapp.com', 'media.discordapp.net'].includes(parsed.hostname) || parsed.port || !/^\/(?:avatars|embed\/avatars|icons)\//.test(parsed.pathname)) return;
    const response = await fetch(url, { signal: AbortSignal.timeout(2500), redirect: 'error' });
    if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) return;
    if (Number(response.headers.get('content-length')) > 2_000_000) return;
    const reader = response.body?.getReader(); if (!reader) return;
    const chunks: Uint8Array[] = []; let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read(); if (done) break;
        size += value.length; if (size > 2_000_000) { await reader.cancel(); return; } chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    return Buffer.concat(chunks);
  } catch { return; }
}
let active = 0;
/** Bounded native work; callers retain the V2 text view under load or renderer failure. */
export async function createRankCard(data: Omit<RankCardInput, 'avatar'>, avatarUrl: string): Promise<Buffer> {
  if (active >= 2) throw new Error('Rank kartı oluşturma kapasitesi dolu.');
  active++;
  try {
    const avatar = await loadDiscordAvatar(avatarUrl);
    return await renderRankCard({ ...data, ...(avatar ? { avatar } : {}) });
  } finally { active--; }
}
