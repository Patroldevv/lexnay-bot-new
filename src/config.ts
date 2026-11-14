import "dotenv/config";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ActivityType, type PresenceStatusData } from "discord.js";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const botIdentity = {
  clientId: "1255088483043905558",
  ownerIds: ["668660071554613267", "1400858102936375346"]
} satisfies {
  clientId: string;
  ownerIds: string[];
};

const hasPlaceholder = (value: string): boolean => value.includes("_BURAYA");

export const config = {
  clientId: botIdentity.clientId,
  ownerIds: [...botIdentity.ownerIds],
  prefix: "l!",
  sharding: {
    totalShards: 2 as number
  },
  presence: {
    enabled: true,
    rotateEverySeconds: 60,
    status: "idle" satisfies PresenceStatusData,
    activityType: ActivityType.Watching,
    activities: [
      "Lexnay | {prefix}yardım",
      "{guildCount} sunucuda Lexnay"
    ]
  },
  defaultThemeColor: 0x5865f2,
  commandMode: "slash+prefix",
  botName: "Lexnay",
  links: {
    supportServerUrl: process.env.SUPPORT_SERVER_URL ?? "",
    voteUrl: process.env.VOTE_URL ?? "",
    privacyUrl: process.env.PRIVACY_URL ?? "",
    termsUrl: process.env.TERMS_URL ?? ""
  },
  /** Global error notifications go to this channel; set ERROR_LOG_CHANNEL_ID empty to turn them off. */
  errorLog: {
    guildId: "1199989967921881200",
    channelId: process.env.ERROR_LOG_CHANNEL_ID ?? "1571241316086718618"
  },
  databasePath: resolve(projectRoot, process.env.SQLITE_PATH ?? "data/lexnay.sqlite"),
  token: process.env.DISCORD_TOKEN ?? ""
} as const;

export function assertRuntimeConfig(): void {
  const missing = [
    ["DISCORD_TOKEN", config.token],
    ["CLIENT_ID in src/config.ts", config.clientId],
    ["OWNER_IDS in src/config.ts", config.ownerIds.length > 0 ? config.ownerIds.join(",") : ""]
  ].filter(([, value]) => !value);

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.map(([key]) => key).join(", ")}`
    );
  }

  const placeholders: Array<[string, string]> = [
    ["CLIENT_ID in src/config.ts", config.clientId],
    ...config.ownerIds.map(
      (ownerId): [string, string] => ["OWNER_IDS in src/config.ts", ownerId]
    )
  ];

  const missingIdentityFields = placeholders.filter(([, value]) => hasPlaceholder(value));

  if (missingIdentityFields.length > 0) {
    throw new Error(
      `Fill required bot identity fields before starting: ${[
        ...new Set(missingIdentityFields.map(([key]) => key))
      ].join(", ")}`
    );
  }
}
