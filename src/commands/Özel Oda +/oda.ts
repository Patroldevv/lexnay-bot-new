import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { parseRoomCommand, roomSubcommands, runRoomCommand, type RoomSubcommand } from "../../utils/tempVoiceCommands.js";

const builder = new SlashCommandBuilder().setName("oda").setDescription("Özel odanı yönet: kilitle, limit, izin, devret ve daha fazlası.").setDMPermission(false);
const describe: Record<RoomSubcommand, string> = {
  panel: "Kontrol panelini oda sohbetine gönderir.", isim: "Oda adını değiştirir.", limit: "Kullanıcı limitini ayarlar (0 = sınırsız).", kilitle: "Odayı yeni girişlere kapatır.",
  ac: "Oda kilidini açar.", gizle: "Odayı kanal listesinden gizler.", goster: "Odayı herkese görünür yapar.", izin: "Bir üyenin kilitli/gizli odaya girmesine izin verir.",
  engelle: "Bir üyeyi odadan engeller.", "engel-kaldir": "Üyenin oda engelini veya iznini kaldırır.", at: "Bir üyeyi odadan çıkarır.", devret: "Oda sahipliğini odadaki birine devreder.",
  devral: "Sahibi odada yoksa odayı devralır.", bitrate: "Ses kalitesini kbps olarak ayarlar.", sifirla: "Odayı varsayılan ayarlara döndürür.", sil: "Odayı siler.", bilgi: "Oda durumunu gösterir."
};
for (const name of roomSubcommands) {
  builder.addSubcommand((sub) => {
    sub.setName(name).setDescription(describe[name]);
    if (name === "isim") sub.addStringOption((o) => o.setName("ad").setDescription("Yeni oda adı").setMaxLength(100).setRequired(true));
    if (name === "limit") sub.addIntegerOption((o) => o.setName("sayı").setDescription("0–99 (0 = sınırsız)").setMinValue(0).setMaxValue(99).setRequired(true));
    if (name === "bitrate") sub.addIntegerOption((o) => o.setName("kbps").setDescription("Ses kalitesi (8–384)").setMinValue(8).setMaxValue(384).setRequired(true));
    if (["izin", "engelle", "engel-kaldir", "at", "devret"].includes(name)) sub.addUserOption((o) => o.setName("üye").setDescription("Hedef üye").setRequired(true));
    return sub;
  });
}

const command: LexnayCommand = {
  slash: {
    data: builder.toJSON(),
    async execute(interaction) {
      const sub = interaction.options.getSubcommand() as RoomSubcommand;
      const user = interaction.options.getUser("üye");
      await runRoomCommand(interaction, sub, {
        ...(interaction.options.getString("ad") ? { text: interaction.options.getString("ad")! } : {}),
        ...(interaction.options.getInteger("sayı") !== null ? { number: interaction.options.getInteger("sayı")! } : {}),
        ...(interaction.options.getInteger("kbps") !== null ? { number: interaction.options.getInteger("kbps")! } : {}),
        ...(user ? { userId: user.id } : {})
      });
    }
  },
  prefix: {
    names: ["oda", "room", "tv"],
    usage: `${prefixUsage("oda")} <panel | isim | limit | kilitle | ac | gizle | goster | izin | engelle | at | devret | devral | sifirla | sil | bilgi>`,
    async execute(message, args) {
      const { sub, input } = parseRoomCommand(args, message.mentions.users.first()?.id);
      await runRoomCommand(message, sub, input);
    }
  },
  help: { description: "Özel odanı yönet: isim, limit, kilit, gizlilik, izin/engel, devir ve kontrol paneli.", examples: ["l!oda panel", "l!oda limit 5", "l!oda engelle @üye"] }
};
export default command;
