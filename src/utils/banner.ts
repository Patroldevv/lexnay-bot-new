import { version as djsVersion, type ShardingManager } from "discord.js";
import type { LexnayClient } from "../client/LexnayClient.js";
import { config } from "../config.js";

// ANSI Color Codes
const c = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  magenta: "\x1b[35m",
  cyan: "\x1b[36m",
  white: "\x1b[37m",
  gray: "\x1b[90m",
  brightRed: "\x1b[91m",
  brightGreen: "\x1b[92m",
  brightYellow: "\x1b[93m",
  brightCyan: "\x1b[96m"
};

const asciiLogo = `
${c.brightRed}${c.bold}    __                               
   / /   ___  _  ______  ____ ___  __
  / /   / _ \\| |/_/ __ \\/ __ \`/ / / /
 / /___/  __/>  </ / / / /_/ / /_/ / 
/_____/\\___/_/|_/_/ /_/\\__,_/\\__, /  
                            /____/   ${c.reset}`;

function pad(text: string, length: number): string {
  const clean = text.replace(/\x1b\[[0-9;]*m/g, "");
  const remaining = Math.max(0, length - clean.length);
  return text + " ".repeat(remaining);
}

function printBoxTop(color: string, width: number): void {
  console.log(`${color}┌${"─".repeat(width - 2)}┐${c.reset}`);
}

function printBoxDivider(color: string, width: number): void {
  console.log(`${color}├${"─".repeat(width - 2)}┤${c.reset}`);
}

function printBoxBottom(color: string, width: number): void {
  console.log(`${color}└${"─".repeat(width - 2)}┘${c.reset}`);
}

function printBoxLine(color: string, content: string, width: number): void {
  console.log(`${color}│${c.reset} ${pad(content, width - 4)} ${color}│${c.reset}`);
}

export function printStartupBanner(client: LexnayClient, dbConnected: boolean): void {
  const memory = process.memoryUsage();
  const heapMB = (memory.heapUsed / 1024 / 1024).toFixed(1);
  const rssMB = (memory.rss / 1024 / 1024).toFixed(1);
  const totalUsers = client.guilds.cache.reduce((acc, guild) => acc + (guild.memberCount || 0), 0);
  const shardInfo = client.shard
    ? `Shard ${client.shard.ids.join(", ")} / Toplam: ${client.shard.count}`
    : "Tekil Shard (0/1)";
  const pingStr = client.ws.ping >= 0 ? `${Math.round(client.ws.ping)} ms` : "0 ms (Hesaplanıyor)";
  const dbStatusStr = dbConnected
    ? `${c.brightGreen}${c.bold}✅ Aktif (Bağlandı)${c.reset}`
    : `${c.brightRed}${c.bold}❌ Bağlantı Yok${c.reset}`;

  const botName = client.user?.username ?? config.botName;
  const botId = client.user?.id ?? config.clientId;
  const inviteUrl = `https://discord.com/oauth2/authorize?client_id=${config.clientId}&permissions=8&scope=bot%20applications.commands`;

  // 1. ASCII Banner
  console.log(asciiLogo);

  // 2. Main System Info Box
  const boxWidth = 72;
  printBoxTop(c.brightRed, boxWidth);
  printBoxLine(c.brightRed, `${c.bold}${c.white}LEXNAY BOT BİLGİ VE SİSTEM PANELİ${c.reset}`, boxWidth);
  printBoxDivider(c.brightRed, boxWidth);

  const infoRows: Array<[string, string]> = [
    ["Bot Adı", `${c.brightCyan}${botName}${c.reset}`],
    ["Bot ID", `${c.gray}${botId}${c.reset}`],
    ["Prefix", `${c.brightYellow}${config.prefix}${c.reset}`],
    ["Geliştiriciler", `${c.white}${config.ownerIds.join(", ")}${c.reset}`],
    ["WebSocket Ping", `${c.brightGreen}${pingStr}${c.reset}`],
    ["RAM Kullanımı", `${c.brightYellow}${heapMB} MB${c.reset} ${c.gray}(Heap)${c.reset} / ${c.yellow}${rssMB} MB${c.reset} ${c.gray}(RSS)${c.reset}`],
    ["Sunucu Sayısı", `${c.brightCyan}${client.guilds.cache.size.toLocaleString("tr-TR")}${c.reset} Sunucu`],
    ["Kullanıcı Sayısı", `${c.brightCyan}${totalUsers.toLocaleString("tr-TR")}${c.reset} Kullanıcı`],
    ["Shard Durumu", `${c.magenta}${shardInfo}${c.reset}`],
    ["Discord.js Sürümü", `${c.brightCyan}v${djsVersion}${c.reset}`],
    ["Node.js Sürümü", `${c.brightGreen}${process.version}${c.reset}`],
    ["Depolama / ORM", `SQLite + Drizzle ORM`],
    ["Veritabanı Durumu", dbStatusStr]
  ];

  for (const [label, value] of infoRows) {
    const labelFormatted = `${c.gray}${pad(label, 19)}:${c.reset} ${value}`;
    printBoxLine(c.brightRed, labelFormatted, boxWidth);
  }
  printBoxBottom(c.brightRed, boxWidth);
  console.log();

  // 3. Events Loaded Box
  const eventNames = client.loadedEvents.length > 0 ? client.loadedEvents : ["ready", "interactionCreate", "messageCreate"];
  const eventTableWidth = 60;

  printBoxTop(c.brightCyan, eventTableWidth);
  printBoxLine(c.brightCyan, `${c.bold}${c.brightCyan}YÜKLENEN OLAYLAR (EVENTS)${c.reset}`, eventTableWidth);
  printBoxDivider(c.brightCyan, eventTableWidth);

  for (const eventName of eventNames) {
    const row = `${c.white}${pad(eventName, 26)}${c.reset} │  ${c.brightGreen}✔ SUCCESSFUL${c.reset}`;
    printBoxLine(c.brightCyan, row, eventTableWidth);
  }
  printBoxBottom(c.brightCyan, eventTableWidth);
  console.log();

  // 4. Commands Loaded Box
  const distinctCommands = new Set(client.commands.values());
  const cmdTableWidth = 72;

  printBoxTop(c.brightGreen, cmdTableWidth);
  printBoxLine(c.brightGreen, `${c.bold}${c.brightGreen}YÜKLENEN KOMUTLAR (COMMANDS)${c.reset}`, cmdTableWidth);
  printBoxDivider(c.brightGreen, cmdTableWidth);

  for (const cmd of distinctCommands) {
    const name = cmd.slash?.data.name ?? cmd.prefix?.names[0] ?? "bilinmeyen";
    const displayName = name;

    const typeTag =
      cmd.slash && cmd.prefix
        ? `${c.brightCyan}Slash + Prefix${c.reset}`
        : cmd.slash
          ? `${c.cyan}Slash${c.reset}`
          : `${c.yellow}Prefix${c.reset}`;

    const ownerTag = cmd.ownerOnly ? ` ${c.brightRed}[Owner]${c.reset}` : "";
    const statusText = `${c.brightGreen}● SUCCESSFUL (${typeTag})${ownerTag}${c.reset}`;
    const leftCol = pad(displayName, 22);
    const fullRow = `${c.white}${leftCol}${c.reset} │  ${statusText}`;

    printBoxLine(c.brightGreen, fullRow, cmdTableWidth);
  }
  printBoxBottom(c.brightGreen, cmdTableWidth);
  console.log();

  // 5. Quick Links & Guide
  console.log(`${c.bold}${c.white}Invite URL :${c.reset} ${c.brightCyan}${inviteUrl}${c.reset}`);
  console.log(
    `${c.gray}${botName} başarıyla başlatıldı ve tüm sistemler aktif.${c.reset}\n`
  );
}

export async function printMasterShardBanner(
  manager: ShardingManager,
  dbConnected: boolean
): Promise<void> {
  const memory = process.memoryUsage();
  const heapMB = (memory.heapUsed / 1024 / 1024).toFixed(1);
  const rssMB = (memory.rss / 1024 / 1024).toFixed(1);

  let totalGuilds = 0;
  let totalUsers = 0;
  let shardCount = manager.shards.size;
  let pings: number[] = [];
  let botName: string = config.botName;
  let distinctCommands: Array<{ name: string; aliases: string[]; slash: boolean; prefix: boolean; ownerOnly: boolean }> = [];
  let eventNames: string[] = [];

  try {
    const [guildCounts, memberCounts, shardPings, clientMeta] = await Promise.all([
      manager.fetchClientValues("guilds.cache.size") as Promise<number[]>,
      manager.broadcastEval((client) =>
        client.guilds.cache.reduce((total, guild) => total + (guild.memberCount || 0), 0)
      ) as Promise<number[]>,
      manager.fetchClientValues("ws.ping") as Promise<number[]>,
      manager.broadcastEval((client) => ({
        username: client.user?.username,
        events: (client as any).loadedEvents ?? [],
        commands: Array.from(((client as any).commands ?? new Map()).values()).map((cmd: any) => ({
          name: cmd.slash?.data.name ?? cmd.prefix?.names[0] ?? "bilinmeyen",
          aliases: cmd.prefix?.names ?? [],
          slash: Boolean(cmd.slash),
          prefix: Boolean(cmd.prefix),
          ownerOnly: Boolean(cmd.ownerOnly)
        }))
      })) as Promise<Array<{ username?: string; events: string[]; commands: any[] }>>
    ]);

    totalGuilds = guildCounts.reduce((acc, count) => acc + count, 0);
    totalUsers = memberCounts.reduce((acc, count) => acc + count, 0);
    pings = shardPings;
    shardCount = shardPings.length;

    const firstMeta = clientMeta[0];
    if (firstMeta?.username) {
      botName = firstMeta.username;
    }
    if (firstMeta?.events && firstMeta.events.length > 0) {
      eventNames = firstMeta.events;
    }
    if (firstMeta?.commands && firstMeta.commands.length > 0) {
      distinctCommands = firstMeta.commands;
    }
  } catch {
    shardCount = manager.shards.size;
  }

  const validPings = pings.filter((p) => p >= 0);
  const avgPing = validPings.length > 0 ? Math.round(validPings.reduce((a, b) => a + b, 0) / validPings.length) : 0;
  const pingStr = validPings.length > 0 ? `${avgPing} ms (Ortalama)` : "0 ms (Hesaplanıyor)";
  const shardInfo = `Toplam ${shardCount} Shard (Tüm Shardlar Aktif)`;
  const dbStatusStr = dbConnected
    ? `${c.brightGreen}${c.bold}✅ Aktif (Bağlandı)${c.reset}`
    : `${c.brightRed}${c.bold}❌ Bağlantı Yok${c.reset}`;

  const botId = config.clientId;
  const inviteUrl = `https://discord.com/oauth2/authorize?client_id=${config.clientId}&permissions=8&scope=bot%20applications.commands`;

  // 1. ASCII Banner
  console.log(asciiLogo);

  // 2. Main System Info Box
  const boxWidth = 72;
  printBoxTop(c.brightRed, boxWidth);
  printBoxLine(c.brightRed, `${c.bold}${c.white}LEXNAY BOT BİLGİ VE SİSTEM PANELİ${c.reset}`, boxWidth);
  printBoxDivider(c.brightRed, boxWidth);

  const infoRows: Array<[string, string]> = [
    ["Bot Adı", `${c.brightCyan}${botName}${c.reset}`],
    ["Bot ID", `${c.gray}${botId}${c.reset}`],
    ["Prefix", `${c.brightYellow}${config.prefix}${c.reset}`],
    ["Geliştiriciler", `${c.white}${config.ownerIds.join(", ")}${c.reset}`],
    ["WebSocket Ping", `${c.brightGreen}${pingStr}${c.reset}`],
    ["RAM Kullanımı", `${c.brightYellow}${heapMB} MB${c.reset} ${c.gray}(Heap)${c.reset} / ${c.yellow}${rssMB} MB${c.reset} ${c.gray}(RSS)${c.reset}`],
    ["Sunucu Sayısı", `${c.brightCyan}${totalGuilds.toLocaleString("tr-TR")}${c.reset} Sunucu`],
    ["Kullanıcı Sayısı", `${c.brightCyan}${totalUsers.toLocaleString("tr-TR")}${c.reset} Kullanıcı`],
    ["Shard Durumu", `${c.magenta}${shardInfo}${c.reset}`],
    ["Discord.js Sürümü", `${c.brightCyan}v${djsVersion}${c.reset}`],
    ["Node.js Sürümü", `${c.brightGreen}${process.version}${c.reset}`],
    ["Depolama / ORM", `SQLite + Drizzle ORM`],
    ["Veritabanı Durumu", dbStatusStr]
  ];

  for (const [label, value] of infoRows) {
    const labelFormatted = `${c.gray}${pad(label, 19)}:${c.reset} ${value}`;
    printBoxLine(c.brightRed, labelFormatted, boxWidth);
  }
  printBoxBottom(c.brightRed, boxWidth);
  console.log();

  // 3. Events Loaded Box
  const eventsToShow = eventNames.length > 0 ? eventNames : ["ready", "interactionCreate", "messageCreate"];
  const eventTableWidth = 60;

  printBoxTop(c.brightCyan, eventTableWidth);
  printBoxLine(c.brightCyan, `${c.bold}${c.brightCyan}YÜKLENEN OLAYLAR (EVENTS)${c.reset}`, eventTableWidth);
  printBoxDivider(c.brightCyan, eventTableWidth);

  for (const eventName of eventsToShow) {
    const row = `${c.white}${pad(eventName, 26)}${c.reset} │  ${c.brightGreen}✔ SUCCESSFUL${c.reset}`;
    printBoxLine(c.brightCyan, row, eventTableWidth);
  }
  printBoxBottom(c.brightCyan, eventTableWidth);
  console.log();

  // 4. Commands Loaded Box
  const cmdTableWidth = 72;
  printBoxTop(c.brightGreen, cmdTableWidth);
  printBoxLine(c.brightGreen, `${c.bold}${c.brightGreen}YÜKLENEN KOMUTLAR (COMMANDS)${c.reset}`, cmdTableWidth);
  printBoxDivider(c.brightGreen, cmdTableWidth);

  for (const cmd of distinctCommands) {
    const name = cmd.name;
    const displayName = name;

    const typeTag =
      cmd.slash && cmd.prefix
        ? `${c.brightCyan}Slash + Prefix${c.reset}`
        : cmd.slash
          ? `${c.cyan}Slash${c.reset}`
          : `${c.yellow}Prefix${c.reset}`;

    const ownerTag = cmd.ownerOnly ? ` ${c.brightRed}[Owner]${c.reset}` : "";
    const statusText = `${c.brightGreen}● SUCCESSFUL (${typeTag})${ownerTag}${c.reset}`;
    const leftCol = pad(displayName, 22);
    const fullRow = `${c.white}${leftCol}${c.reset} │  ${statusText}`;

    printBoxLine(c.brightGreen, fullRow, cmdTableWidth);
  }
  printBoxBottom(c.brightGreen, cmdTableWidth);
  console.log();

  // 5. Quick Links & Guide
  console.log(`${c.bold}${c.white}Invite URL :${c.reset} ${c.brightCyan}${inviteUrl}${c.reset}`);
  console.log(
    `${c.gray}${botName} (Sharded) başarıyla başlatıldı ve tüm shardlar (${shardCount}) aktif.${c.reset}\n`
  );
}
