import { Options, type ClientOptions } from "discord.js";

const fiveMinutes = 300;

export const memoryOptimizedClientOptions = {
  makeCache: Options.cacheWithLimits({
    MessageManager: 0,
    GuildMemberManager: {
      maxSize: 200,
      keepOverLimit: (member) => member.id === member.client.user?.id
    },
    UserManager: 200,
    ThreadManager: 0,
    ReactionManager: 0,
    ReactionUserManager: 0,
    GuildInviteManager: 0,
    GuildScheduledEventManager: 0,
    StageInstanceManager: 0
  }),
  sweepers: {
    messages: {
      interval: fiveMinutes,
      lifetime: fiveMinutes
    },
    users: {
      interval: fiveMinutes,
      filter: () => (user) => user.bot
    },
    guildMembers: {
      interval: fiveMinutes,
      filter: () => (member) => member.id !== member.client.user?.id
    },
    threads: {
      interval: fiveMinutes,
      lifetime: fiveMinutes
    }
  }
} satisfies Pick<ClientOptions, "makeCache" | "sweepers">;
