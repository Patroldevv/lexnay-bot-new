import { AttachmentBuilder, type Collection, type Guild, type Message, type TextChannel, type User } from "discord.js";
import type { Ticket, TicketCategory } from "../database/schema/tickets.js";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatTimestamp(date: Date): string {
  const pad = (n: number) => n.toString().padStart(2, "0");
  const day = pad(date.getDate());
  const month = pad(date.getMonth() + 1);
  const year = date.getFullYear();
  const hours = pad(date.getHours());
  const mins = pad(date.getMinutes());
  const secs = pad(date.getSeconds());
  return `${day}.${month}.${year} ${hours}:${mins}:${secs}`;
}

export async function fetchTicketMessages(
  channel: TextChannel,
  maxMessages = 1000
): Promise<Message[]> {
  const allMessages: Message[] = [];
  let lastId: string | undefined = undefined;

  try {
    while (allMessages.length < maxMessages) {
      const limit = Math.min(100, maxMessages - allMessages.length);
      const fetched: Collection<string, Message> = await (lastId
        ? channel.messages.fetch({ limit, before: lastId })
        : channel.messages.fetch({ limit }));
      if (fetched.size === 0) break;

      const batch = Array.from(fetched.values());
      allMessages.push(...batch);
      const oldest = batch[batch.length - 1];
      if (!oldest) break;
      lastId = oldest.id;
      if (fetched.size < limit) break;
    }
  } catch {
    // If fetching fails partially, proceed with whatever messages were captured
  }

  // Reverse so messages are in chronological order (oldest to newest)
  return allMessages.reverse();
}

export function generateTextTranscript(options: {
  guild: Guild;
  channel: TextChannel;
  ticket: Ticket;
  category?: TicketCategory | null;
  messages: Message[];
  closedReason?: string | null;
}): string {
  const { guild, channel, ticket, category, messages, closedReason } = options;
  const lines: string[] = [
    "==================================================",
    `LEXNAY DESTEK SISTEMI - BILET TRANSCRIPT DOKUMU`,
    "==================================================",
    `Sunucu:       ${guild.name} (${guild.id})`,
    `Kanal:        #${channel.name} (${channel.id})`,
    `Bilet No:     #${ticket.ticketNumber.toString().padStart(4, "0")}`,
    `Bilet ID:     ${ticket.id}`,
    `Kullanıcı ID: ${ticket.userId}`,
    `Kategori:     ${category ? category.name : ticket.categoryId}`,
    `Oncelik:      ${ticket.priority.toUpperCase()}`,
    `Acilis:       ${formatTimestamp(new Date(ticket.createdAt))}`,
    `Kapanis:      ${formatTimestamp(new Date())}`,
    `Kapanis Sebebi: ${closedReason || ticket.closedReason || "Belirtilmedi"}`,
    `Mesaj Sayisi: ${messages.length}`,
    "==================================================",
    ""
  ];

  for (const msg of messages) {
    const time = formatTimestamp(msg.createdAt);
    const authorTag = `${msg.author.tag} (${msg.author.id})`;
    const content = msg.cleanContent || (msg.content ? msg.content : "[İçerik Yok]");
    lines.push(`[${time}] ${authorTag}: ${content}`);

    if (msg.attachments.size > 0) {
      for (const att of msg.attachments.values()) {
        lines.push(`    -> [Ek Dosya]: ${att.name || "Dosya"} (${att.url})`);
      }
    }

    if (msg.embeds.length > 0) {
      for (const emb of msg.embeds) {
        if (emb.title) lines.push(`    -> [Embed Başlık]: ${emb.title}`);
        if (emb.description) lines.push(`    -> [Embed Açıklama]: ${emb.description}`);
      }
    }
  }

  lines.push("");
  lines.push("==================================================");
  lines.push("Lexnay Bot Guvenlik ve Destek Servisleri tarafindan uretilmistir.");
  return lines.join("\n");
}

export function generateHtmlTranscript(options: {
  guild: Guild;
  channel: TextChannel;
  ticket: Ticket;
  category?: TicketCategory | null;
  messages: Message[];
  closedBy?: User | null;
  closedReason?: string | null;
}): string {
  const { guild, channel, ticket, category, messages, closedBy, closedReason } = options;

  const guildName = escapeHtml(guild.name);
  const channelName = escapeHtml(channel.name);
  const ticketNumStr = `#${ticket.ticketNumber.toString().padStart(4, "0")}`;
  const categoryName = escapeHtml(category?.name ?? ticket.categoryId);
  const priorityStr = ticket.priority.toUpperCase();
  const openedDateStr = formatTimestamp(new Date(ticket.createdAt));
  const closedDateStr = formatTimestamp(new Date());
  const reasonStr = escapeHtml(closedReason || ticket.closedReason || "Belirtilmedi");
  const closerStr = closedBy ? escapeHtml(`${closedBy.username} (${closedBy.id})`) : "Sistem";

  const messageRows: string[] = [];

  for (const msg of messages) {
    const time = formatTimestamp(msg.createdAt);
    const authorName = escapeHtml(msg.author.username);
    const isBot = msg.author.bot ? `<span class="badge">BOT</span>` : "";
    const avatarUrl = msg.author.displayAvatarURL({ extension: "png", size: 64 });
    const contentEscaped = escapeHtml(msg.content || "");
    const formattedContent = contentEscaped.replace(/\n/g, "<br/>");

    let attachmentsHtml = "";
    if (msg.attachments.size > 0) {
      for (const att of msg.attachments.values()) {
        const attName = escapeHtml(att.name || "Dosya");
        const isImg = att.contentType?.startsWith("image/") || /\.(png|jpe?g|gif|webp)$/i.test(att.name);
        if (isImg) {
          attachmentsHtml += `
            <div class="attachment-box">
              <a href="${att.url}" target="_blank" rel="noopener noreferrer">
                <img src="${att.url}" alt="${attName}" class="attachment-image" loading="lazy" />
              </a>
            </div>
          `;
        } else {
          attachmentsHtml += `
            <div class="attachment-file">
              📎 <a href="${att.url}" target="_blank" rel="noopener noreferrer">${attName}</a> (${Math.round(att.size / 1024)} KB)
            </div>
          `;
        }
      }
    }

    let embedsHtml = "";
    if (msg.embeds.length > 0) {
      for (const emb of msg.embeds) {
        const title = emb.title ? `<div class="embed-title">${escapeHtml(emb.title)}</div>` : "";
        const desc = emb.description ? `<div class="embed-desc">${escapeHtml(emb.description).replace(/\n/g, "<br/>")}</div>` : "";
        const colorHex = emb.hexColor ? emb.hexColor : "#00a8fc";
        embedsHtml += `
          <div class="embed-box" style="border-left-color: ${colorHex};">
            ${title}
            ${desc}
          </div>
        `;
      }
    }

    messageRows.push(`
      <div class="message-row">
        <img class="avatar" src="${avatarUrl}" alt="${authorName}" loading="lazy" />
        <div class="message-body">
          <div class="message-header">
            <span class="author-name">${authorName}</span>
            ${isBot}
            <span class="timestamp">${time}</span>
          </div>
          <div class="message-content">${formattedContent || (attachmentsHtml || embedsHtml ? "" : "<i>[İçerik Yok]</i>")}</div>
          ${attachmentsHtml}
          ${embedsHtml}
        </div>
      </div>
    `);
  }

  return `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Bilet Dökümü ${ticketNumStr} - ${guildName}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background-color: #313338;
      color: #dbdee1;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      padding: 24px;
      line-height: 1.4;
    }
    .container {
      max-width: 900px;
      margin: 0 auto;
      background: #2b2d31;
      border-radius: 8px;
      box-shadow: 0 4px 16px rgba(0,0,0,0.3);
      overflow: hidden;
    }
    .header {
      background: #1e1f22;
      padding: 20px;
      border-bottom: 2px solid #35373c;
    }
    .header h1 {
      font-size: 20px;
      color: #ffffff;
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 12px;
      margin-top: 16px;
      background: #232428;
      padding: 12px;
      border-radius: 6px;
      font-size: 13px;
    }
    .meta-item { display: flex; flex-direction: column; }
    .meta-label { color: #949ba4; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; }
    .meta-val { color: #f2f3f5; font-weight: 600; margin-top: 2px; }
    .chat-log {
      padding: 20px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .message-row {
      display: flex;
      gap: 14px;
      align-items: flex-start;
    }
    .message-row:hover {
      background: rgba(255, 255, 255, 0.02);
      border-radius: 4px;
    }
    .avatar {
      width: 40px;
      height: 40px;
      border-radius: 50%;
      flex-shrink: 0;
      background: #383a40;
    }
    .message-body {
      flex: 1;
      overflow: hidden;
    }
    .message-header {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 4px;
    }
    .author-name {
      color: #f2f3f5;
      font-weight: 600;
      font-size: 14px;
    }
    .badge {
      background: #5865f2;
      color: #ffffff;
      font-size: 10px;
      font-weight: 700;
      padding: 1px 4px;
      border-radius: 3px;
      text-transform: uppercase;
    }
    .timestamp {
      color: #949ba4;
      font-size: 11px;
    }
    .message-content {
      color: #dbdee1;
      font-size: 14px;
      word-break: break-word;
    }
    .attachment-box {
      margin-top: 8px;
    }
    .attachment-image {
      max-width: 400px;
      max-height: 300px;
      border-radius: 4px;
      border: 1px solid #383a40;
    }
    .attachment-file {
      margin-top: 6px;
      padding: 8px;
      background: #232428;
      border-radius: 4px;
      display: inline-block;
      font-size: 13px;
    }
    .attachment-file a { color: #00a8fc; text-decoration: none; }
    .attachment-file a:hover { text-decoration: underline; }
    .embed-box {
      margin-top: 8px;
      background: #1e1f22;
      border-left: 4px solid #00a8fc;
      border-radius: 4px;
      padding: 10px 14px;
      max-width: 520px;
    }
    .embed-title { font-weight: 700; color: #ffffff; font-size: 14px; margin-bottom: 4px; }
    .embed-desc { font-size: 13px; color: #dbdee1; }
    .footer {
      background: #1e1f22;
      padding: 12px 20px;
      text-align: center;
      color: #949ba4;
      font-size: 12px;
      border-top: 1px solid #35373c;
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>🎫 Destek Talebi: ${ticketNumStr} (${channelName})</h1>
      <div class="meta-grid">
        <div class="meta-item"><span class="meta-label">Sunucu</span><span class="meta-val">${guildName}</span></div>
        <div class="meta-item"><span class="meta-label">Kategori</span><span class="meta-val">${categoryName}</span></div>
        <div class="meta-item"><span class="meta-label">Öncelik</span><span class="meta-val">${priorityStr}</span></div>
        <div class="meta-item"><span class="meta-label">Kullanıcı ID</span><span class="meta-val">${ticket.userId}</span></div>
        <div class="meta-item"><span class="meta-label">Açılış Zamanı</span><span class="meta-val">${openedDateStr}</span></div>
        <div class="meta-item"><span class="meta-label">Kapanış Zamanı</span><span class="meta-val">${closedDateStr}</span></div>
        <div class="meta-item"><span class="meta-label">Kapatan</span><span class="meta-val">${closerStr}</span></div>
        <div class="meta-item"><span class="meta-label">Kapatma Sebebi</span><span class="meta-val">${reasonStr}</span></div>
      </div>
    </div>
    <div class="chat-log">
      ${messageRows.join("")}
    </div>
    <div class="footer">
      Lexnay Destek Sistemi • Toplam ${messages.length} mesaj arşivlendi.
    </div>
  </div>
</body>
</html>`;
}

export function buildTranscriptAttachments(options: {
  guild: Guild;
  channel: TextChannel;
  ticket: Ticket;
  category?: TicketCategory | null;
  messages: Message[];
  closedBy?: User | null;
  closedReason?: string | null;
}): { htmlFile: AttachmentBuilder; txtFile: AttachmentBuilder } {
  const htmlContent = generateHtmlTranscript(options);
  const textContent = generateTextTranscript(options);

  const baseFileName = `transcript-talep-${options.ticket.ticketNumber.toString().padStart(4, "0")}`;

  const htmlBuffer = Buffer.from(htmlContent, "utf-8");
  const textBuffer = Buffer.from(textContent, "utf-8");

  return {
    htmlFile: new AttachmentBuilder(htmlBuffer, { name: `${baseFileName}.html` }),
    txtFile: new AttachmentBuilder(textBuffer, { name: `${baseFileName}.txt` })
  };
}
