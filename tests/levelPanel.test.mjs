import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Collection, PermissionsBitField, PermissionFlagsBits as P } from 'discord.js';
const dir = mkdtempSync(join(tmpdir(), 'lexnay-level-panel-'));
process.env.SQLITE_PATH = join(dir, 'db.sqlite');
const panel = await import('../src/utils/levelPanel.ts');
const { closeDatabase } = await import('../src/database/index.ts');
const { getLevelSettings } = await import('../src/utils/levelService.ts');
after(async () => { await closeDatabase(); rmSync(dir, { recursive:true, force:true }); });
let seq = 980000000000000000n;
function fixture() {
  const managerId = String(++seq), outsiderId = String(++seq), guildId = String(++seq);
  const manager = {id:managerId, user:{bot:false}, permissions:new PermissionsBitField(P.ManageGuild), roles:{cache:new Collection()}};
  const outsider = {id:outsiderId,user:{bot:false},permissions:new PermissionsBitField(),roles:{cache:new Collection()}};
  const members = new Map([[managerId,manager],[outsiderId,outsider]]);
  const guild = {id:guildId,ownerId:'owner',members:{fetch:async id=>members.get(id)??null}};
  const replies=[];
  const source={guild,author:{id:managerId},reply:async payload=>{replies.push(payload);return{id:'panel-message'}}};
  return {guild,manager,outsider,source,replies};
}
function findButton(payload,label) {
  return payload.components[0].components.flatMap(x=>x.components??[]).find(x=>x.label===label);
}
function click(f,user,id) {
  const replies=[];
  return {replies,guild:f.guild,guildId:f.guild.id,user:{id:user.id},customId:id,message:{id:'panel-message'},isMessageComponent:()=>true,isModalSubmit:()=>false,isButton:()=>true,isStringSelectMenu:()=>false,isRoleSelectMenu:()=>false,isChannelSelectMenu:()=>false,reply:async p=>replies.push(p),deferUpdate:async()=>{},editReply:async p=>replies.push(p)};
}
test('settings V2 payload uses shared Discord icons and no embeds or Unicode emojis',async()=>{
  const f=fixture();await panel.showLevelSettings(f.source);
  const p=f.replies[0];assert.equal(p.flags,32768);assert.equal(p.embeds,undefined);
  assert.equal(p.components[0].type,17);assert.match(JSON.stringify(p),/<:liste:/);
  assert.equal(/\p{Extended_Pictographic}/u.test(JSON.stringify(p)),false);
});
test('outsider cannot operate a manager panel or toggle the system',async()=>{
  const f=fixture();await panel.showLevelSettings(f.source);
  const button=findButton(f.replies[0],'Sistemi Aç');
  const i=click(f,f.outsider,button.custom_id);await panel.handleLevelComponent(i,{});
  assert.match(JSON.stringify(i.replies),/size ait değil/);assert.equal((await getLevelSettings(f.guild.id)).enabled,false);
});
test('a manager losing permissions cannot use an already-open panel',async()=>{
  const f=fixture();await panel.showLevelSettings(f.source);
  const button=findButton(f.replies[0],'Sistemi Aç');f.manager.permissions=new PermissionsBitField();
  const i=click(f,f.manager,button.custom_id);await panel.handleLevelComponent(i,{});
  assert.match(JSON.stringify(i.replies),/güncel yönetim yetkiniz/);assert.equal((await getLevelSettings(f.guild.id)).enabled,false);
});
test('successful panel action invalidates old revision and binds message',async()=>{
  const f=fixture();await panel.showLevelSettings(f.source);
  const button=findButton(f.replies[0],'Sistemi Aç');
  const i=click(f,f.manager,button.custom_id);await panel.handleLevelComponent(i,{});
  assert.equal((await getLevelSettings(f.guild.id)).enabled,true);
  const stale=click(f,f.manager,button.custom_id);await panel.handleLevelComponent(stale,{});
  assert.match(JSON.stringify(stale.replies),/güncelliğini/);assert.equal((await getLevelSettings(f.guild.id)).enabled,true);
});
test('another message cannot reuse valid panel controls',async()=>{
  const f=fixture();await panel.showLevelSettings(f.source);
  const button=findButton(f.replies[0],'Sistemi Aç');const i=click(f,f.manager,button.custom_id);i.message.id='other-message';
  await panel.handleLevelComponent(i,{});assert.match(JSON.stringify(i.replies),/size ait değil/);assert.equal((await getLevelSettings(f.guild.id)).enabled,false);
});
test('concurrent panel update cannot silently overwrite current guild settings',async()=>{
  const f=fixture();await panel.showLevelSettings(f.source);await panel.showLevelSettings(f.source);
  const first=findButton(f.replies[0],'Sistemi Aç'),second=findButton(f.replies[1],'Sistemi Aç');
  await panel.handleLevelComponent(click(f,f.manager,first.custom_id),{});
  const i=click(f,f.manager,second.custom_id);await panel.handleLevelComponent(i,{});
  assert.match(JSON.stringify(i.replies),/başka bir panelden değişti/);assert.equal((await getLevelSettings(f.guild.id)).enabled,true);
});
test('simultaneous confirmation clicks apply XP once even when role sync fails',async()=>{
  const f=fixture();await panel.confirmLevelAdjustment(f.source,f.outsider.id,'xp-ver',100,'test');
  const control=findButton(f.replies[0],'Onayla');const first=click(f,f.manager,control.custom_id),second=click(f,f.manager,control.custom_id);
  await Promise.all([panel.handleLevelComponent(first,{}),panel.handleLevelComponent(second,{})]);
  const {getLevelProfile}=await import('../src/utils/levelService.ts');
  assert.equal((await getLevelProfile(f.guild.id,f.outsider.id)).totalXp,100);
  assert.match(JSON.stringify(first.replies),/XP işlemi tamamlandı/);
  assert.match(JSON.stringify(second.replies),/devam ediyor|güncelliğini/);
  // The intentionally incomplete member fixture makes reward sync throw after XP was committed.
  assert.match(JSON.stringify(first.replies),/Ödül rolleri güncellenemedi/);
  const replay=click(f,f.manager,control.custom_id);await panel.handleLevelComponent(replay,{});
  assert.equal((await getLevelProfile(f.guild.id,f.outsider.id)).totalXp,100);
  assert.match(JSON.stringify(replay.replies),/güncelliğini/);
});
test('bot target is rejected before creating an XP confirmation',async()=>{
  const f=fixture();f.outsider.user.bot=true;
  await panel.confirmLevelAdjustment(f.source,f.outsider.id,'xp-ver',100,'test');
  assert.match(JSON.stringify(f.replies),/Botlara XP işlemi uygulanamaz/);
  assert.equal(findButton(f.replies[0],'Onayla'),undefined);
});
test('confirmation revalidates target membership and bot state before awarding XP',async()=>{
  const {getLevelProfile}=await import('../src/utils/levelService.ts');
  for(const mode of ['bot','departed']) {
    const f=fixture();await panel.confirmLevelAdjustment(f.source,f.outsider.id,'xp-ver',100,'test');
    const control=findButton(f.replies[0],'Onayla');
    if(mode==='bot')f.outsider.user.bot=true;
    else { const original=f.guild.members.fetch;f.guild.members.fetch=async id=>id===f.outsider.id?null:original(id); }
    const i=click(f,f.manager,control.custom_id);await panel.handleLevelComponent(i,{});
    assert.match(JSON.stringify(i.replies),/XP işlemi uygulanmadı/);
    assert.equal((await getLevelProfile(f.guild.id,f.outsider.id)).totalXp,0);
  }
});
test('slash panels acknowledge before fetching/rendering and edit deferred response',async()=>{
 const f=fixture();let deferred=false;const order=[];
 const original=f.guild.members.fetch;
 f.guild.members.fetch=async id=>{order.push('fetch');assert.equal(deferred,true);return original(id);};
 const source={guild:f.guild,user:{id:f.manager.id},deferred:false,replied:false,
  deferReply:async()=>{deferred=true;source.deferred=true;order.push('defer');},
  editReply:async p=>{f.replies.push(p);return{id:'slash-panel'};},fetchReply:async()=>({id:'slash-panel'}),reply:async()=>{throw Error('must edit deferred response');}};
 await panel.showLevelSettings(source);assert.equal(order[0],'defer');assert.equal(f.replies[0].flags,32768);
});

function pickerFixture(count=46) {
 const f=fixture();const channels=new Collection(),roles=new Collection();
 for(let i=0;i<count;i++) {
  const id=String(++seq);channels.set(id,{id,name:`kanal-${i}`,type:0,position:i});
  const rid=String(++seq);roles.set(rid,{id:rid,name:`rol-${i}`,position:count-i,managed:false,permissions:new PermissionsBitField()});
 }
 f.guild.channels={fetch:async id=>id?channels.get(id):channels};
 f.guild.roles={fetch:async id=>id?roles.get(id):roles};
 f.guild.members.me={roles:{highest:{position:1000}},permissions:new PermissionsBitField(P.ManageRoles)};
 return {...f,channels,roles};
}
function menu(payload,index=0) {return payload.components[0].components.flatMap(x=>x.components??[]).filter(x=>x.type===3)[index];}
async function press(f,payload,label) {
 const control=findButton(payload,label);assert.ok(control,`button ${label}`);
 const i=click(f,f.manager,control.custom_id);await panel.handleLevelComponent(i,{});return i.replies.at(-1);
}
async function choose(f,payload,values,index=0) {
 const control=menu(payload,index);assert.ok(control);const i=click(f,f.manager,control.custom_id);
 i.isButton=()=>false;i.isStringSelectMenu=()=>true;i.values=values;
 await panel.handleLevelComponent(i,{});return i.replies.at(-1);
}
test('main panel shows dedicated buttons and no role/channel selectors',async()=>{
 const f=pickerFixture();await panel.showLevelSettings(f.source);
 const payload=f.replies[0];assert.equal(menu(payload),undefined);
 for(const label of ['Level-up Bildirim Kanalı','XP Hariç Kanallar','XP Hariç Roller','Seviye Yönetici Rolleri','Ödül Rolleri']) assert.ok(findButton(payload,label));
});
test('channel pages contain 15 options and preserve selections on other pages',async()=>{
 const f=pickerFixture(76);await panel.showLevelSettings(f.source);
 let p=await press(f,f.replies[0],'XP Hariç Kanallar');assert.equal(menu(p).options.length,15);
 const first=menu(p).options[0].value;p=await choose(f,p,[first]);p=await press(f,p,'Sonraki');
 assert.equal(menu(p).options.length,15);const second=menu(p).options[0].value;
 p=await choose(f,p,[second]);assert.deepEqual(new Set((await getLevelSettings(f.guild.id)).excludedChannelIds),new Set([first,second]));
 p=await press(f,p,'Önceki');assert.equal(menu(p).options.find(o=>o.value===first).default,true);
 p=await choose(f,p,[]);assert.deepEqual((await getLevelSettings(f.guild.id)).excludedChannelIds,[second]);
});
test('role and manager pages preserve selections and reject values outside rendered page',async()=>{
 for(const [label,key] of [['XP Hariç Roller','excludedRoleIds'],['Seviye Yönetici Rolleri','managerRoleIds']]) {
  const f=pickerFixture(76);await panel.showLevelSettings(f.source);let p=await press(f,f.replies[0],label);
  const first=menu(p).options[0].value;p=await choose(f,p,[first]);p=await press(f,p,'Sonraki');const second=menu(p).options[0].value;
  p=await choose(f,p,[second]);assert.equal((await getLevelSettings(f.guild.id))[key].length,2);
  const i=click(f,f.manager,menu(p).custom_id);i.isButton=()=>false;i.isStringSelectMenu=()=>true;i.values=[first];i.followUp=async payload=>i.replies.push(payload);
  await panel.handleLevelComponent(i,{});assert.match(JSON.stringify(i.replies),/bu menüde bulunmuyor/);
 }
});
test('announcement picker reaches last channel, saves one target and disables notification',async()=>{
 const f=pickerFixture(121);await panel.showLevelSettings(f.source);let p=await press(f,f.replies[0],'Level-up Bildirim Kanalı');
 p=await press(f,p,'Sonraki');p=await press(f,p,'Sonraki');assert.equal(menu(p).options.length,1);
 const id=menu(p).options[0].value;p=await choose(f,p,[id]);assert.equal((await getLevelSettings(f.guild.id)).announceChannelId,id);
 await press(f,p,'Bildirimi Kapat');assert.equal((await getLevelSettings(f.guild.id)).announceChannelId,null);
});
test('reward flow asks only for level and lets user select/change/delete role by name',async()=>{
 const {getLevelRewards}=await import('../src/utils/levelService.ts');
 const f=pickerFixture(121);await panel.showLevelSettings(f.source);let p=await press(f,f.replies[0],'Ödül Rolleri');
 const i=click(f,f.manager,findButton(p,'Ödül Ekle').custom_id);let modal;
 i.showModal=async value=>{modal=value;};await panel.handleLevelComponent(i,{});
 assert.equal(modal.components.length,1);assert.equal(modal.components[0].components[0].custom_id,'level');
 const submit=click(f,f.manager,modal.custom_id);submit.isMessageComponent=()=>false;submit.isButton=()=>false;submit.isModalSubmit=()=>true;submit.isFromMessage=()=>true;submit.fields={getTextInputValue:()=> '5'};submit.update=async value=>submit.replies.push(value);
 await panel.handleLevelComponent(submit,{});p=submit.replies.at(-1);assert.equal(menu(p).options.length,15);
 p=await press(f,p,'Sonraki');const rid=menu(p).options[0].value;p=await choose(f,p,[rid]);
 assert.deepEqual(await getLevelRewards(f.guild.id),[{level:5,roleId:rid}]);
 p=await press(f,p,'Ödüllere Dön');assert.match(menu(p).options[0].label,/Seviye 5/);
 p=await choose(f,p,['5']);await press(f,p,'Bu Seviye Ödülünü Kaldır');assert.deepEqual(await getLevelRewards(f.guild.id),[]);
});
test('refresh clamps a vanished last page and empty role lists remain navigable',async()=>{
 const f=pickerFixture(121);await panel.showLevelSettings(f.source);let p=await press(f,f.replies[0],'XP Hariç Kanallar');
 p=await press(f,p,'Sonraki');p=await press(f,p,'Sonraki');f.channels.clear();
 p=await press(f,p,'Listeyi Yenile');assert.equal(menu(p),undefined);assert.ok(findButton(p,'Önceki').disabled);assert.ok(findButton(p,'Sonraki').disabled);
 p=await press(f,p,'Ana Panele Dön');assert.ok(findButton(p,'XP Hariç Roller'));
});

test('managed membership roles can be excluded or authorized but never used as rewards',async()=>{
 const f=pickerFixture(1);const role=[...f.roles.values()][0];role.managed=true;
 await panel.showLevelSettings(f.source);let p=await press(f,f.replies[0],'XP Hariç Roller');
 assert.equal(menu(p).options[0].value,role.id);p=await choose(f,p,[role.id]);assert.deepEqual((await getLevelSettings(f.guild.id)).excludedRoleIds,[role.id]);
 p=await press(f,p,'Ana Panele Dön');p=await press(f,p,'Seviye Yönetici Rolleri');p=await choose(f,p,[role.id]);assert.deepEqual((await getLevelSettings(f.guild.id)).managerRoleIds,[role.id]);
});
test('refresh prunes deleted selected IDs without clearing valid selections on other pages',async()=>{
 const f=pickerFixture(121);await panel.showLevelSettings(f.source);let p=await press(f,f.replies[0],'XP Hariç Kanallar');
 const deleted=menu(p).options[0].value;p=await choose(f,p,[deleted]);p=await press(f,p,'Sonraki');const kept=menu(p).options[0].value;p=await choose(f,p,[kept]);
 f.channels.delete(deleted);p=await press(f,p,'Listeyi Yenile');assert.deepEqual((await getLevelSettings(f.guild.id)).excludedChannelIds,[kept]);
});
test('one picker page holds four dropdowns of 15 choices and isolates their selections',async()=>{
 const f=pickerFixture(121);await panel.showLevelSettings(f.source);let p=await press(f,f.replies[0],'XP Hariç Kanallar');
 const menus=payload=>payload.components[0].components.flatMap(x=>x.components??[]).filter(x=>x.type===3);
 assert.equal(menus(p).length,4);assert.deepEqual(menus(p).map(m=>m.options.length),[15,15,15,15]);
 assert.equal(new Set(menus(p).flatMap(m=>m.options.map(o=>o.value))).size,60);
 const first=menus(p)[0].options[0].value, fourth=menus(p)[3].options[0].value;
 p=await choose(f,p,[first],0);p=await choose(f,p,[fourth],3);
 assert.deepEqual(new Set((await getLevelSettings(f.guild.id)).excludedChannelIds),new Set([first,fourth]));
 p=await choose(f,p,[],0);assert.deepEqual((await getLevelSettings(f.guild.id)).excludedChannelIds,[fourth]);
 // A menu cannot accept an ID displayed in another dropdown on the same page.
 const forged=click(f,f.manager,menus(p)[0].custom_id);forged.isButton=()=>false;forged.isStringSelectMenu=()=>true;forged.values=[fourth];forged.followUp=async payload=>forged.replies.push(payload);
 await panel.handleLevelComponent(forged,{});assert.match(JSON.stringify(forged.replies),/bu (sayfada|menüde) bulunmuyor/);
 p=await press(f,p,'Sonraki');assert.equal(menus(p).length,4);
 p=await press(f,p,'Sonraki');assert.equal(menus(p).length,1);assert.equal(menus(p)[0].options.length,1);
 p=await press(f,p,'Önceki');p=await press(f,p,'Önceki');assert.equal(menus(p)[3].options.find(o=>o.value===fourth).default,true);
});
test('rank uses a canvas attachment in V2 gallery, refresh replaces image and top clears it',async()=>{
 const f=fixture();f.guild.name='Türkçe Sunucu';
 f.manager.displayName='Çağrı Şimşek';f.manager.user.username='cagri';
 f.manager.user.displayAvatarURL=()=> 'https://example.com/not-a-discord-avatar.png';
 await panel.showLevelRank(f.source);
 const initial=f.replies.at(-1);assert.equal(initial.flags,32768);assert.equal(initial.embeds,undefined);
 const gallery=initial.components[0].components.find(c=>c.type===12);
 assert.ok(gallery);assert.equal(gallery.items[0].media.url,`attachment://${initial.files[0].name}`);
 assert.equal(initial.files[0].attachment.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 const updated=await press(f,initial,'Yenile');assert.notEqual(updated.files[0].name,initial.files[0].name);assert.deepEqual(updated.attachments,[]);
 const top=await press(f,updated,'Sıralama');assert.deepEqual(top.attachments,[]);assert.equal(top.files,undefined);assert.equal(top.components[0].components.some(c=>c.type===12),false);
});

test('rank falls back to text when the channel denies attachments, including refresh',async()=>{
 const f=fixture();f.guild.name='Sunucu';f.manager.displayName='Üye';f.manager.user.username='uye';f.manager.user.displayAvatarURL=()=> 'https://example.com/unused.png';
 let allowed=false;f.source.channelId='channel';f.guild.members.me={id:'bot'};
 f.guild.channels={fetch:async()=>({permissionsFor:()=>new PermissionsBitField(allowed?P.AttachFiles:0n)})};
 await panel.showLevelRank(f.source);let p=f.replies.at(-1);assert.equal(p.files,undefined);
 allowed=true;p=await press(f,p,'Yenile');assert.ok(p.files[0].attachment);
 allowed=false;p=await press(f,p,'Yenile');assert.equal(p.files,undefined);assert.deepEqual(p.attachments,[]);
});
test('seviye mention, raw ID and no arguments show profiles; settings alias still opens panel',async()=>{
 const {default: command}=await import('../src/commands/Seviye +/seviye.ts');
 const {prefixUsage}=await import('../src/utils/commandUsage.ts');
 for(const mode of ['mention','id','self','settings']) {
  const f=fixture();f.guild.name='Sunucu';
  for(const m of [f.manager,f.outsider]) {m.displayName='Profil Üyesi';Object.assign(m.user,{id:m.id,username:'uye',displayAvatarURL:()=> 'https://example.com/no-fetch.png'});}
  const args=mode==='mention'?[`<@${f.outsider.id}>`]:mode==='id'?[f.outsider.id]:[];
  f.source.content=mode==='settings'?prefixUsage('seviye-ayar'):prefixUsage('seviye');
  f.source.mentions={users:{first:()=>mode==='mention'?f.outsider.user:undefined}};
  await command.prefix.execute(f.source,args,{});
  if(mode==='settings')assert.ok(findButton(f.replies.at(-1),'XP Kuralları'));
  else assert.ok(f.replies.at(-1).files?.[0],`profile expected for ${mode}`);
 }
});
test('XP settings open distinct forms with one numeric value per field',async()=>{
 const f=fixture();await panel.showLevelSettings(f.source);let p=await press(f,f.replies[0],'XP Kuralları');
 for(const label of ['Mesaj XP Ayarları','Ses XP Ayarları','Seviye Zorluğu','Bildirim Metni'])assert.ok(findButton(p,label));
 const i=click(f,f.manager,findButton(p,'Mesaj XP Ayarları').custom_id);let modal;i.showModal=async v=>modal=v;
 await panel.handleLevelComponent(i,{});assert.equal(modal.components.length,3);
 assert.deepEqual(modal.components.map(r=>r.components[0].value),['15','25','60']);
 const submit=click(f,f.manager,modal.custom_id);submit.isButton=()=>false;submit.isModalSubmit=()=>true;submit.isFromMessage=()=>true;
 submit.fields={getTextInputValue:id=>({textMin:'20',textMax:'30',textCooldown:'90'})[id]};submit.update=async value=>submit.replies.push(value);
 await panel.handleLevelComponent(submit,{});
 const settings=await getLevelSettings(f.guild.id);assert.equal(settings.textMin,20);assert.equal(settings.textMax,30);assert.equal(settings.textCooldown,90);assert.equal(settings.voiceRate,5);
});
test('separate XP forms save voice, difficulty and notice fields independently and reject invalid numbers',async()=>{
 const cases=[['Ses XP Ayarları',{voiceRate:'8',voiceDailyMinutes:'180',voiceMinMembers:'3'},{voiceRate:8,voiceDailyMinutes:180,voiceMinMembers:3}],['Seviye Zorluğu',{levelBase:'120',levelGrowth:'75'},{levelBase:120,levelGrowth:75}],['Bildirim Metni',{notice:'{user}, tebrikler! Seviye {level}.'},{announceTemplate:'{user}, tebrikler! Seviye {level}.'}]];
 for(const [label,values,expected] of cases) {
  const f=fixture();await panel.showLevelSettings(f.source);const p=await press(f,f.replies[0],'XP Kuralları');
  const i=click(f,f.manager,findButton(p,label).custom_id);let modal;i.showModal=async v=>modal=v;await panel.handleLevelComponent(i,{});
  assert.ok(modal.components.length<=3);assert.ok(modal.components.every(r=>r.components[0].label.length<=45));
  const submit=click(f,f.manager,modal.custom_id);submit.isButton=()=>false;submit.isModalSubmit=()=>true;submit.isFromMessage=()=>true;submit.fields={getTextInputValue:id=>values[id]};submit.update=async value=>submit.replies.push(value);
  await panel.handleLevelComponent(submit,{});const settings=await getLevelSettings(f.guild.id);for(const [key,value] of Object.entries(expected))assert.equal(settings[key],value);assert.equal(settings.textMin,15);
 }
 const f=fixture();await panel.showLevelSettings(f.source);const p=await press(f,f.replies[0],'XP Kuralları');
 const i=click(f,f.manager,findButton(p,'Mesaj XP Ayarları').custom_id);let modal;i.showModal=async v=>modal=v;await panel.handleLevelComponent(i,{});
 const submit=click(f,f.manager,modal.custom_id);submit.isButton=()=>false;submit.isModalSubmit=()=>true;submit.isFromMessage=()=>true;submit.fields={getTextInputValue:id=>({textMin:'30,40',textMax:'45',textCooldown:'60'})[id]};
 await panel.handleLevelComponent(submit,{});assert.match(JSON.stringify(submit.replies),/tek bir tam sayı/);assert.equal((await getLevelSettings(f.guild.id)).textMin,15);
});
