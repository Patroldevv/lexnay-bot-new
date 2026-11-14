import { clip } from "./text.js";
import { fileURLToPath } from "node:url";
import type { Image, SKRSContext2D } from "@napi-rs/canvas";

/** Shared drawing kit for the dark, panel-based Lexnay cards (rank, user stats and top stats). */
export const palette = {
  bg0: "#2b2e34", bg1: "#25282d", panel: "#353941", row: "#23262b", rowDark: "#1d1f24", tab: "#4a4f59",
  text: "#f3f5f8", muted: "#c5cad2", dim: "#9097a3", green: "#38b94f", pink: "#d6528b", accent: "#7de3db", accent2: "#8d8fff"
};

let native: Promise<typeof import("@napi-rs/canvas")> | undefined;
export function canvasRuntime() {
  native ??= import("@napi-rs/canvas").then(runtime => {
    for (const name of ["DejaVuSans.ttf", "DejaVuSans-Bold.ttf"]) {
      if (!runtime.GlobalFonts.registerFromPath(fileURLToPath(new URL(`../../assets/fonts/${name}`, import.meta.url)), "Lexnay Sans")) throw new Error("Kart fontu yüklenemedi.");
    }
    return runtime;
  });
  return native;
}

/** Removes emoji, symbols and scripts the bundled font cannot draw, so names never render as empty boxes. */
export function safeName(value: string, fallback = ""): string {
  const cleaned = value
    .replace(/[^\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}0-9̀-ͯ\s\-_.'#!?()&+]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || fallback;
}

export const formatNumber = (value: number) => new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(value);
export function formatCompact(value: number): string {
  if (value >= 1_000_000) return `${trim(value / 1_000_000)}M`;
  if (value >= 1000) return `${trim(value / 1000)}k`;
  return String(Math.round(value));
}
const trim = (value: number) => new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 }).format(value);
export const formatHours = (seconds: number) => trim(Math.round(seconds / 36) / 100);

let rendering = 0;
/** Bounded native work: callers fall back to a text reply when renderers are saturated. */
export async function withRenderSlot<T>(work: () => Promise<T>, limit = 3): Promise<T> {
  if (rendering >= limit) throw new Error("Kart oluşturma kapasitesi dolu.");
  rendering++;
  try { return await work(); } finally { rendering--; }
}

export interface TextOptions { bold?: boolean; align?: "left" | "right" | "center"; max?: number }

export function createKit(ctx: SKRSContext2D) {
  const font = (size: number, bold: boolean) => { ctx.font = `${bold ? "bold " : ""}${size}px "Lexnay Sans"`; };
  const fit = (value: string, max: number) => {
    const chars = Array.from(value).slice(0, 256);
    if (ctx.measureText(chars.join("")).width <= max) return chars.join("");
    while (chars.length && ctx.measureText(chars.join("") + "…").width > max) chars.pop();
    return chars.join("") + "…";
  };
  const measure = (value: string, size: number, bold = false) => { font(size, bold); return ctx.measureText(value).width; };
  const text = (value: string, x: number, y: number, size: number, color: string, options: TextOptions = {}) => {
    font(size, options.bold ?? false);
    ctx.fillStyle = color; ctx.textAlign = options.align ?? "left"; ctx.textBaseline = "alphabetic";
    ctx.fillText(options.max ? fit(value, options.max) : value, x, y);
    ctx.textAlign = "left";
  };
  const box = (x: number, y: number, w: number, h: number, radius: number, color: string, shadow = false) => {
    ctx.save();
    if (shadow) { ctx.shadowColor = "rgba(0,0,0,.45)"; ctx.shadowBlur = 16; ctx.shadowOffsetY = 5; }
    ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(x, y, w, h, radius); ctx.fill();
    ctx.restore();
  };
  const background = (w: number, h: number) => {
    const gradient = ctx.createLinearGradient(0, 0, w, h); gradient.addColorStop(0, palette.bg0); gradient.addColorStop(1, palette.bg1);
    ctx.fillStyle = gradient; ctx.beginPath(); ctx.roundRect(0, 0, w, h, 26); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,.05)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(1, 1, w - 2, h - 2, 25); ctx.stroke();
    ctx.clip(); // keep later drawing inside the rounded frame
  };
  /** Titled panel; returns the first content y. */
  const panel = (x: number, y: number, w: number, h: number, title: string, icon?: (x: number, y: number, size: number, color: string) => void) => {
    box(x, y, w, h, 18, palette.panel, true);
    text(title, x + 18, y + 38, 28, palette.text, { bold: true, max: w - 90 });
    icon?.(x + w - 52, y + 12, 30, palette.muted);
    return y + 58;
  };
  /** Dark row with a darker label tab on the left. */
  const tabRow = (x: number, y: number, w: number, h: number, tabW: number, label: string, labelSize = 26) => {
    box(x, y, w, h, 10, palette.row);
    box(x, y, tabW, h, 10, palette.rowDark);
    text(label, x + tabW / 2, y + h / 2 + labelSize * 0.35, labelSize, palette.text, { bold: true, align: "center", max: tabW - 10 });
  };
  /** "47 mesaj": bold figure followed by a muted unit. */
  const amount = (figure: string, unit: string, x: number, y: number, size: number, maxWidth: number) => {
    const unitSize = Math.round(size * 0.78);
    const figureWidth = measure(figure, size, true), unitWidth = measure(` ${unit}`, unitSize);
    const unitAllowed = figureWidth + unitWidth <= maxWidth;
    text(figure, x, y, size, palette.text, { bold: true, max: maxWidth });
    if (unitAllowed) text(` ${unit}`, x + figureWidth, y, unitSize, palette.muted);
  };
  const iconTrophy = (x: number, y: number, s: number, color: string) => {
    ctx.save(); ctx.fillStyle = color; ctx.strokeStyle = color; ctx.lineWidth = s * 0.09;
    ctx.beginPath(); ctx.moveTo(x + s * .22, y); ctx.lineTo(x + s * .78, y); ctx.lineTo(x + s * .72, y + s * .38);
    ctx.quadraticCurveTo(x + s * .66, y + s * .62, x + s * .5, y + s * .62); ctx.quadraticCurveTo(x + s * .34, y + s * .62, x + s * .28, y + s * .38); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(x + s * .2, y + s * .2, s * .13, Math.PI * .5, Math.PI * 1.5); ctx.stroke();
    ctx.beginPath(); ctx.arc(x + s * .8, y + s * .2, s * .13, Math.PI * 1.5, Math.PI * .5); ctx.stroke();
    ctx.fillRect(x + s * .45, y + s * .62, s * .1, s * .2); ctx.fillRect(x + s * .3, y + s * .82, s * .4, s * .12);
    ctx.restore();
  };
  const iconHash = (x: number, y: number, s: number, color: string) => text("#", x + s / 2, y + s * 0.86, s * 1.05, color, { bold: true, align: "center" });
  const iconSpeaker = (x: number, y: number, s: number, color: string) => {
    ctx.save(); ctx.fillStyle = color; ctx.strokeStyle = color; ctx.lineWidth = s * 0.09; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(x, y + s * .36); ctx.lineTo(x + s * .24, y + s * .36); ctx.lineTo(x + s * .54, y + s * .1); ctx.lineTo(x + s * .54, y + s * .9); ctx.lineTo(x + s * .24, y + s * .64); ctx.lineTo(x, y + s * .64); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(x + s * .56, y + s * .5, s * .2, -Math.PI / 3, Math.PI / 3); ctx.stroke();
    ctx.beginPath(); ctx.arc(x + s * .56, y + s * .5, s * .4, -Math.PI / 3, Math.PI / 3); ctx.stroke();
    ctx.restore();
  };
  const iconChart = (x: number, y: number, s: number, color: string) => {
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = s * 0.1; ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.beginPath(); ctx.moveTo(x + s * .05, y + s * .05); ctx.lineTo(x + s * .05, y + s * .9); ctx.lineTo(x + s, y + s * .9); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + s * .2, y + s * .7); ctx.lineTo(x + s * .45, y + s * .42); ctx.lineTo(x + s * .62, y + s * .6); ctx.lineTo(x + s * .95, y + s * .18); ctx.stroke();
    ctx.restore();
  };
  /** Rounded-square image with a monogram fallback. */
  const portrait = (image: Image | null, x: number, y: number, size: number, radius: number, fallback: string) => {
    ctx.save(); ctx.beginPath(); ctx.roundRect(x, y, size, size, radius); ctx.clip();
    ctx.fillStyle = "#202c46"; ctx.fillRect(x, y, size, size);
    if (image && image.width > 0 && image.height > 0) {
      const side = Math.min(image.width, image.height);
      ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, x, y, size, size);
    } else text(Array.from(fallback)[0]?.toLocaleUpperCase("tr-TR") || "L", x + size / 2, y + size * 0.68, size * 0.5, "#d5e9ff", { bold: true, align: "center" });
    ctx.restore();
  };
  /** Smooth line through evenly spaced values, scaled to its own maximum. */
  const line = (values: number[], x: number, y: number, w: number, h: number, color: string) => {
    const max = Math.max(1, ...values);
    const points = values.map((value, index) => ({ x: x + (w * index) / Math.max(1, values.length - 1), y: y + h - (h * value) / max }));
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 5; ctx.lineJoin = "round"; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(points[0]!.x, points[0]!.y);
    for (let index = 1; index < points.length - 1; index++) {
      const mid = { x: (points[index]!.x + points[index + 1]!.x) / 2, y: (points[index]!.y + points[index + 1]!.y) / 2 };
      ctx.quadraticCurveTo(points[index]!.x, points[index]!.y, mid.x, mid.y);
    }
    ctx.lineTo(points.at(-1)!.x, points.at(-1)!.y); ctx.stroke(); ctx.restore();
  };
  return { font, measure, text, box, background, panel, tabRow, amount, portrait, line, iconTrophy, iconHash, iconSpeaker, iconChart };
}
export type CardKit = ReturnType<typeof createKit>;
