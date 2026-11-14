import { SlashCommandBuilder } from "discord.js";
import type { LexnayCommand } from "../../types/command.js";
import { prefixUsage } from "../../utils/commandUsage.js";
import { showHelpPanel } from "../../utils/helpPanel.js";
const command:LexnayCommand={
 skipOnboarding:true,
 help:{examples:[`${prefixUsage("yardım")} sureli-rol`,`${prefixUsage("yardım")} koruma`]},
 slash:{data:new SlashCommandBuilder().setName("yardım").setDescription("Komutları, sistem rehberlerini ve kullanım detaylarını gösterir.").addStringOption(o=>o.setName("arama").setDescription("Komut adı, takma ad veya anahtar kelime").setMaxLength(100)).toJSON(),async execute(i,client){await showHelpPanel(i,client,i.options.getString("arama")??"");}},
 prefix:{names:["yardım","yardim","help"],usage:`${prefixUsage("yardım")} [komut-adı veya arama]`,async execute(m,args,client){await showHelpPanel(m,client,args.join(" "));}}
};
export default command;
