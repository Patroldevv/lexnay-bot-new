export type LexnayEmoji = {
  id: string;
  name: string;
};

export const emojiler = {
  common: {
    approve: { id: "1255464778932158535", name: "onay" },
    reject: { id: "1511789997571702956", name: "carpi" },
    deny: { id: "1255465799343144992", name: "reddetmek" },
    list: { id: "1255470686743433246", name: "liste" },
    refresh: { id: "1255594202750910464", name: "songuncelleme" },
    active: { id: "1271789124604661790", name: "aktif" },
    user: { id: "1271512462184808530", name: "kullanici" },
    moderationUser: { id: "1255770546994548828", name: "kullanici" },
    edit: { id: "1270090007692185744", name: "marpel" },
    time: { id: "1270070379196715109", name: "icons_uptime" },
    message: { id: "1255807767877521458", name: "ca_mesaj" },
    channel: { id: "1542569066315911269", name: "kanal" },
    search: { id: "1255529961624961035", name: "gamesunucu_mainpage" },
    warning: { id: "1255468817363107882", name: "yasak" },
    medium: { id: "1272820557901205514", name: "saributon" },
    timeZone: { id: "1331635880552824842", name: "zamandilimi" }
  },
  bot: {
    icon: { id: "1256522882918383658", name: "icon_bot" },
    cpu: { id: "1541871587035320340", name: "cpu" },
    offline: { id: "1541874607991164992", name: "ofline" },
    idle: { id: "1541874698122694659", name: "idle" },
    dnd: { id: "1541875036317683823", name: "dnd" }
  },
  giveaway: {
    gift: { id: "1271705936616231054", name: "deaktif_cekilis" },
    reject: { id: "1255465799343144992", name: "reddetmek" },
    user: { id: "1271512462184808530", name: "kullanici" },
    list: { id: "1255470686743433246", name: "liste" },
    refresh: { id: "1255594202750910464", name: "songuncelleme" },
    active: { id: "1271789124604661790", name: "aktif" },
    edit: { id: "1270090007692185744", name: "marpel" }
  },
  moderation: {
    approve: { id: "1255464778932158535", name: "onay" },
    reject: { id: "1511789997571702956", name: "carpi" },
    time: { id: "1270070379196715109", name: "icons_uptime" },
    message: { id: "1255807767877521458", name: "ca_mesaj" },
    user: { id: "1255770546994548828", name: "kullanici" },
    edit: { id: "1270090007692185744", name: "duzenle" },
    channel: { id: "1542569066315911269", name: "kanal" }
  },
  protection: {
    message: { id: "1255807767877521458", name: "ca_mesaj" },
    warning: { id: "1331642721567510610", name: "uyari" },
    link: { id: "1255479726001094666", name: "link" },
    system: { id: "1263426319828521041", name: "sistem" },
    shield: { id: "1271704617679585291", name: "dt_koruma" },
    reject: { id: "1511789997571702956", name: "carpi" },
    list: { id: "1255470686743433246", name: "liste" }
  },
  owner: {
    list: { id: "1255470686743433246", name: "liste" },
    refresh: { id: "1255594202750910464", name: "songuncelleme" },
    active: { id: "1271789124604661790", name: "aktif" },
    edit: { id: "1270090007692185744", name: "marpel" },
    reject: { id: "1255465799343144992", name: "reddetmek" },
    copy: { id: "1255470686743433246", name: "liste" }
  },
  shard: {
    refresh: { id: "1255594202750910464", name: "songuncelleme" },
    active: { id: "1271789124604661790", name: "aktif" },
    search: { id: "1255529961624961035", name: "gamesunucu_mainpage" },
    list: { id: "1255470686743433246", name: "liste" },
    highPing: { id: "1255468817363107882", name: "yasak" },
    mediumPing: { id: "1272820557901205514", name: "saributon" },
    time: { id: "1331635880552824842", name: "zamandilimi" },
    edit: { id: "1270090007692185744", name: "marpel" }
  },
  ping: {
    brand: { id: "1271705936616231054", name: "deaktif_cekilis" },
    info: { id: "1255470686743433246", name: "liste" },
    active: { id: "1271789124604661790", name: "aktif" },
    offline: { id: "1255465799343144992", name: "reddetmek" },
    busy: { id: "1272820557901205514", name: "saributon" },
    time: { id: "1331635880552824842", name: "zamandilimi" },
    ping: { id: "1255594202750910464", name: "songuncelleme" },
    server: { id: "1255529961624961035", name: "gamesunucu_mainpage" },
    user: { id: "1271512462184808530", name: "kullanici" }
  },
  navigation: {
    bot: { id: "1256522882918383658", name: "icon_bot" },
    shard: { id: "1271789124604661790", name: "aktif" },
    help: { id: "1255470686743433246", name: "liste" },
    refresh: { id: "1255594202750910464", name: "songuncelleme" }
  },
  bannedGuilds: {
    banned: { id: "1511789997571702956", name: "carpi" },
    user: { id: "1255770546994548828", name: "kullanici" },
    time: { id: "1270070379196715109", name: "icons_uptime" },
    message: { id: "1255807767877521458", name: "ca_mesaj" },
    list: { id: "1255470686743433246", name: "liste" }
  }
} as const;

export function emojiMention(value: LexnayEmoji): string {
  return `<:${value.name}:${value.id}>`;
}

export function emojiObject(value: LexnayEmoji): { id: string; name: string } {
  return {
    id: value.id,
    name: value.name
  };
}
