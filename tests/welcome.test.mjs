import assert from 'node:assert/strict';
import {test,after} from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {PermissionsBitField,PermissionFlagsBits as P} from 'discord.js';
const directory=mkdtempSync(join(tmpdir(),'lexnay-welcome-'));process.env.SQLITE_PATH=join(directory,'test.sqlite');
const svc=await import('../src/utils/welcomeService.ts'),panel=await import('../src/utils/welcomePanel.ts');
const {sqlite,closeDatabase}=await import('../src/database/index.ts');
after(async()=>{await closeDatabase();rmSync(directory,{recursive:true,force:true});});
let sequence=910000000000000000n;
function fixture(){
 const id=String(++sequence),uid=String(++sequence),aid=String(++sequence),cid=String(++sequence),sent=[],dms=[],replies=[];
 const actor={id:aid,user:{id:aid,username:'Yetkili',bot:false,createdTimestamp:1600000000000,displayAvatarURL:()=> 'https://cdn.discordapp.com/embed/avatars/0.png',send:async p=>dms.push(p)},permissions:new PermissionsBitField(P.ManageGuild|P.ViewChannel),joinedTimestamp:1700000000000};
 const user={id:uid,username:'Üye',bot:false,createdTimestamp:1600000000000,displayAvatarURL:()=> 'https://cdn.discordapp.com/embed/avatars/0.png',send:async p=>dms.push(p)};
 const guild={id,name:'Test',memberCount:1000,ownerId:'owner',members:{fetch:async({user:id})=>id===aid?actor:member,fetchMe:async()=>({id:'bot'})},roles:{fetch:async()=>new Map()},channels:{cache:new Map(),fetch:async id=>id?guild.channels.cache.get(id)??null:guild.channels.cache}};
 const member={id:uid,user,guild,joinedTimestamp:1700000001000};actor.guild=guild;
 const channel={id:cid,name:'karşılama',position:0,type:0,guild,isTextBased:()=>true,isSendable:()=>true,permissionsFor:()=>new PermissionsBitField(P.ViewChannel|P.SendMessages),send:async p=>sent.push(p)};guild.channels.cache.set(cid,channel);
 const source={guild,author:{id:aid},reply:async p=>{replies.push(p);return{id:'welcome-panel'};}};
 return {guild,member,actor,user,channel,sent,dms,replies,source,aid,uid,cid};
}
const save=(f,patch)=>svc.saveWelcomeSettings(f.guild.id,patch,svc.getWelcomeSettings(f.guild.id).revision);
const setup=f=>save(f,{enabled:true,joinChannel:f.cid});
const all=p=>p.components.flatMap(c=>c.components??[]).flatMap(c=>c.components??[]);
const button=(p,name)=>all(p).find(c=>c.label===name);
function click(f,c,extra={}){const replies=[],i={customId:c.custom_id,user:{id:f.aid},guild:f.guild,guildId:f.guild.id,message:{id:'welcome-panel'},deferred:false,replied:false,replies,isButton:()=>c.type===2,isStringSelectMenu:()=>c.type===3,isModalSubmit:()=>false,deferUpdate:async()=>{i.deferred=true;},reply:async p=>{i.replied=true;replies.push(p);},editReply:async p=>replies.push(p),followUp:async p=>replies.push(p),update:async p=>replies.push(p),showModal:async p=>{i.replied=true;i.modal=p;},...extra};return i;}
async function press(f,p,label){const i=click(f,button(p,label));await panel.handleWelcomeComponent(i);return i.replies.at(-1);}
function valid(p){let text=0,count=0;function walk(c){count++;if(c.type===10)text+=c.content.length;for(const child of c.components??[])walk(child);if(c.accessory)walk(c.accessory);if(c.type===3){assert.ok(c.options.length<=25);for(const o of c.options)assert.ok(o.label.length<=100);}}for(const c of p.components)walk(c);assert.ok(text<=4000,`text=${text}`);assert.ok(count<=40);assert.equal(p.flags&32768,32768);}
test('settings default off, guild isolation, validation and CAS',()=>{const f=fixture(),other=fixture();assert.equal(svc.getWelcomeSettings(f.guild.id).enabled,false);assert.throws(()=>save(f,{enabled:true}),/kanal/);setup(f);assert.equal(svc.getWelcomeSettings(other.guild.id).enabled,false);assert.throws(()=>svc.saveWelcomeSettings(f.guild.id,{enabled:false},0),/başka panel/);for(const value of ['','x'.repeat(1201),'{unknown}'])assert.throws(()=>save(f,{joinTemplate:value}));assert.throws(()=>save(f,{color:-1}));assert.throws(()=>save(f,{joinChannel:'invalid'}));});
test('render is one pass, mention-safe and bounded with partial member fallback',()=>{const f=fixture();f.user.username='{sunucu}@everyone';const s={...svc.defaultWelcome,joinTemplate:'{uye_adi} {uye} '+ '{sunucu}'.repeat(100),mention:true};const p=svc.renderWelcomeCard(s,f.member,'join');valid(p);assert.match(JSON.stringify(p),/\{sunucu\}/);assert.deepEqual(p.allowedMentions.users,[f.uid]);assert.deepEqual(p.allowedMentions.parse,[]);assert.deepEqual(svc.renderWelcomeCard(s,f.member,'join',true).allowedMentions.users,[]);f.member.joinedTimestamp=null;f.user.username=null;const partial=svc.renderWelcomeCard(s,f.member,'leave');valid(partial);assert.match(JSON.stringify(partial),/Bilinmiyor/);assert.deepEqual(partial.allowedMentions.users,[]);});
test('off or filtered bot events do not backfill after toggling on',async()=>{const f=fixture();await svc.handleWelcomeEvent(f.member,'join');setup(f);await svc.handleWelcomeEvent(f.member,'join');assert.equal(f.sent.length,0);f.member.joinedTimestamp++;f.user.bot=true;await svc.handleWelcomeEvent(f.member,'join');save(f,{includeBots:true});await svc.handleWelcomeEvent(f.member,'join');assert.equal(f.sent.length,0);f.member.joinedTimestamp++;await svc.handleWelcomeEvent(f.member,'join');assert.equal(f.sent.length,1);});
test('duplicate join/leave is suppressed and rejoin creates a new session',async()=>{const f=fixture();setup(f);save(f,{leaveEnabled:true,leaveChannel:f.cid,dmEnabled:true});await Promise.all([svc.handleWelcomeEvent(f.member,'join'),svc.handleWelcomeEvent(f.member,'join')]);assert.equal(f.sent.length,1);assert.equal(f.dms.length,1);await svc.handleWelcomeEvent(f.member,'leave');await svc.handleWelcomeEvent(f.member,'leave');assert.equal(f.sent.length,2);f.member.joinedTimestamp+=10000;await svc.handleWelcomeEvent(f.member,'join');assert.equal(f.sent.length,3);assert.equal(f.dms.length,2);});
test('partial leave with no joined timestamp stays idempotent',async()=>{const f=fixture();setup(f);save(f,{leaveEnabled:true,leaveChannel:f.cid});await svc.handleWelcomeEvent(f.member,'join');f.member.joinedTimestamp=null;f.guild.members.fetch=async()=>{throw{code:10007};};await svc.handleWelcomeEvent(f.member,'leave');await svc.handleWelcomeEvent(f.member,'leave');assert.equal(f.sent.length,2);});
test('DM failures preserve 50007 and do not block channel delivery',async()=>{const f=fixture();setup(f);save(f,{dmEnabled:true});f.user.send=async()=>{throw{code:50007};};await svc.handleWelcomeEvent(f.member,'join');assert.equal(f.sent.length,1);assert.equal(Number(svc.welcomeLastIssue(f.guild.id).error_code),50007);assert.match(String(svc.welcomeLastIssue(f.guild.id).message),/gizlilik/);});
test('deleted/inaccessible channel does not block DM',async()=>{const f=fixture();setup(f);save(f,{dmEnabled:true});f.guild.channels.cache.clear();await svc.handleWelcomeEvent(f.member,'join');assert.equal(f.dms.length,1);assert.ok(svc.welcomeLastIssue(f.guild.id));const b=fixture();setup(b);b.channel.permissionsFor=()=>new PermissionsBitField();await svc.handleWelcomeEvent(b.member,'join');assert.equal(b.sent.length,0);});
test('join removed by security or replaced by a newer session is not welcomed',async()=>{const f=fixture();setup(f);f.guild.members.fetch=async()=>{throw{code:10007};};await svc.handleWelcomeEvent(f.member,'join');assert.equal(f.sent.length,0);assert.equal(sqlite.prepare('SELECT present FROM welcome_members WHERE guild_id=?').get(f.guild.id).present,0);const b=fixture();setup(b);b.guild.members.fetch=async()=>({...b.member,joinedTimestamp:b.member.joinedTimestamp+100});await svc.handleWelcomeEvent(b.member,'join');assert.equal(b.sent.length,0);});
test('active settings are rechecked after asynchronous channel lookup',async()=>{const f=fixture();setup(f);const fetch=f.guild.channels.fetch;f.guild.channels.fetch=async id=>{save(f,{enabled:false});return fetch(id);};await svc.handleWelcomeEvent(f.member,'join');assert.equal(f.sent.length,0);});
test('test targets only manager DM, works when off, cooldown applies and kind is marked',async()=>{const f=fixture();const result=await svc.testWelcome(f.guild,f.aid,'dm');assert.equal(result.status,'sent');assert.equal(f.dms.length,1);assert.match(JSON.stringify(f.dms[0]),/Deneme/);assert.equal(svc.getWelcomeSettings(f.guild.id).enabled,false);await assert.rejects(svc.testWelcome(f.guild,f.aid,'dm'),/15 saniye/);assert.equal(sqlite.prepare("SELECT count(*) n FROM welcome_deliveries WHERE guild_id=? AND target='event'").get(f.guild.id).n,0);});
test('panel channel picker supports 4x15, 200+ channels and retained selected channel',async()=>{const f=fixture();for(let n=0;n<210;n++){const id=String(920000000000000000n+BigInt(n));f.guild.channels.cache.set(id,{...f.channel,id,name:`kanal-${n}`,position:n+1});}await panel.showWelcomePanel(f.source);let p=await press(f,f.replies[0],'Giriş Ayarları');p=await press(f,p,'Kanal Seç');valid(p);const menus=all(p).filter(c=>c.type===3);assert.equal(menus.length,4);for(const menu of menus)assert.equal(menu.options.length,15);const i=click(f,menus[0],{values:[f.cid]});await panel.handleWelcomeComponent(i);p=i.replies.at(-1);assert.equal(svc.getWelcomeSettings(f.guild.id).joinChannel,f.cid);p=await press(f,p,'Sonraki');valid(p);assert.match(JSON.stringify(p),new RegExp(f.cid));p=await press(f,p,'Önceki');assert.ok(all(p).filter(c=>c.type===3).flatMap(c=>c.options).find(o=>o.value===f.cid).default);});
test('panel owner, message, revision, TTL and fresh permission guards work',async()=>{const f=fixture();await panel.showWelcomePanel(f.source);const p=f.replies[0],control=button(p,'Giriş Ayarları');for(const extra of [{user:{id:'other'}},{message:{id:'other'}},{guildId:'other'}]){const i=click(f,control,extra);await panel.handleWelcomeComponent(i);assert.match(JSON.stringify(i.replies),/size ait değil/);}await press(f,p,'Giriş Ayarları');const stale=click(f,control);await panel.handleWelcomeComponent(stale);assert.match(JSON.stringify(stale.replies),/eski/);const b=fixture();await panel.showWelcomePanel(b.source);b.actor.permissions=new PermissionsBitField();const denied=click(b,button(b.replies[0],'Giriş Ayarları'));await panel.handleWelcomeComponent(denied);assert.match(JSON.stringify(denied.replies),/Sunucuyu Yönet/);const c=fixture();await panel.showWelcomePanel(c.source);const now=Date.now;try{Date.now=()=>now()+601000;const expired=click(c,button(c.replies[0],'Giriş Ayarları'));await panel.handleWelcomeComponent(expired);assert.match(JSON.stringify(expired.replies),/eski/);}finally{Date.now=now;}});
test('template modal, conflict recovery, previews and confirmed reset work',async()=>{const f=fixture();await panel.showWelcomePanel(f.source);let p=await press(f,f.replies[0],'Giriş Ayarları');const open=click(f,button(p,'Mesajı Düzenle'));await panel.handleWelcomeComponent(open);assert.ok(open.modal);const submit=click(f,{custom_id:open.modal.custom_id,type:0},{isModalSubmit:()=>true,fields:{getTextInputValue:()=>'{uye_adi} merhaba'}});await panel.handleWelcomeComponent(submit);assert.equal(svc.getWelcomeSettings(f.guild.id).joinTemplate,'{uye_adi} merhaba');p=submit.replies.at(-1);const preview=click(f,button(p,'Önizle'));await panel.handleWelcomeComponent(preview);assert.equal(f.sent.length,0);assert.equal(f.dms.length,0);assert.ok(preview.replies.some(p=>JSON.stringify(p).includes('Deneme')));p=preview.replies.at(-1);save(f,{includeBots:true});const conflict=click(f,button(p,'Mesajı Düzenle'));await panel.handleWelcomeComponent(conflict);assert.match(JSON.stringify(conflict.replies),/başka panel/);p=await press(f,conflict.replies.at(-1),'Yenile');p=await press(f,p,'Ana Sayfa');p=await press(f,p,'Sıfırla');assert.equal(svc.getWelcomeSettings(f.guild.id).includeBots,true);p=await press(f,p,'Onayla ve Sıfırla');assert.equal(svc.getWelcomeSettings(f.guild.id).includeBots,false);assert.equal(svc.getWelcomeSettings(f.guild.id).enabled,false);});

test('long templates remain bounded, appearance flags and color are applied',()=>{const f=fixture();f.guild.name='*'.repeat(100);f.user.username='*'.repeat(100);const p=svc.renderWelcomeCard({...svc.defaultWelcome,joinTemplate:'{sunucu}'.repeat(140),color:0x123456},f.member,'join');valid(p);assert.equal(p.components[0].accent_color,0x123456);const simple=svc.renderWelcomeCard({...svc.defaultWelcome,avatar:false,info:false},f.member,'leave');assert.equal(simple.components[0].components.some(c=>c.type===9),false);});
test('unknown newer leave cannot overwrite current membership and duplicate old join cannot revive it',async()=>{const f=fixture();setup(f);await svc.handleWelcomeEvent(f.member,'join');const old={...f.member};await svc.handleWelcomeEvent(f.member,'leave');f.member.joinedTimestamp+=10000;await svc.handleWelcomeEvent(f.member,'join');await svc.handleWelcomeEvent(old,'leave');assert.equal(String(sqlite.prepare('SELECT session FROM welcome_members WHERE guild_id=?').get(f.guild.id).session),String(f.member.joinedTimestamp));await svc.handleWelcomeEvent(f.member,'leave');await svc.handleWelcomeEvent(f.member,'join');assert.equal(sqlite.prepare('SELECT present FROM welcome_members WHERE guild_id=?').get(f.guild.id).present,0);});
test('ambiguous send failure is recorded and never automatically sent twice',async()=>{const f=fixture();setup(f);f.channel.send=async p=>{f.sent.push(p);throw Error('response lost');};await svc.handleWelcomeEvent(f.member,'join');await svc.handleWelcomeEvent(f.member,'join');assert.equal(f.sent.length,1);assert.match(svc.welcomeLastIssue(f.guild.id).message,/belirsiz/);assert.equal(sqlite.prepare("SELECT status FROM welcome_deliveries WHERE guild_id=? AND target=?").get(f.guild.id,f.cid).status,'pending');});
test('test channel checks, color modal and failed panel edit retain refresh recovery',async()=>{const f=fixture();save(f,{joinChannel:f.cid});assert.equal((await svc.testWelcome(f.guild,f.aid,'join')).status,'sent');assert.match(JSON.stringify(f.sent[0]),/Deneme/);assert.deepEqual(f.sent[0].allowedMentions.users,[]);await panel.showWelcomePanel(f.source);let p=await press(f,f.replies[0],'Görünüm');const open=click(f,button(p,'Renk Düzenle'));await panel.handleWelcomeComponent(open);const submit=click(f,{custom_id:open.modal.custom_id,type:0},{isModalSubmit:()=>true,fields:{getTextInputValue:()=> '#123456'}});await panel.handleWelcomeComponent(submit);assert.equal(svc.getWelcomeSettings(f.guild.id).color,0x123456);p=submit.replies.at(-1);let failed=false;const i=click(f,button(p,'Avatar Aç/Kapat'),{editReply:async value=>{if(!failed){failed=true;throw Error('edit failure');}i.replies.push(value);}});await panel.handleWelcomeComponent(i);assert.equal(svc.getWelcomeSettings(f.guild.id).avatar,false);const recovered=await press(f,i.replies.at(-1),'Yenile');valid(recovered);assert.ok(button(recovered,'Avatar Aç/Kapat'));});

test('leave while join channel resolves prevents old welcome and DM from sending',async()=>{
 const f=fixture();setup(f);save(f,{leaveEnabled:true,leaveChannel:f.cid,dmEnabled:true});let release,first=true;const fetch=f.guild.channels.fetch;
 f.guild.channels.fetch=async id=>{if(first){first=false;await new Promise(resolve=>{release=resolve;});}return fetch(id);};
 const join=svc.handleWelcomeEvent(f.member,'join');while(!release)await new Promise(resolve=>setImmediate(resolve));
 await svc.handleWelcomeEvent(f.member,'leave');release();await join;
 assert.equal(f.sent.length,1);assert.match(JSON.stringify(f.sent[0]),/Güle Güle/);assert.equal(f.dms.length,0);
});
test('a new join during old channel resolution only sends the new welcome',async()=>{
 const f=fixture();setup(f);save(f,{dmEnabled:true});let release,first=true;const fetch=f.guild.channels.fetch;
 f.guild.channels.fetch=async id=>{if(first){first=false;await new Promise(resolve=>{release=resolve;});}return fetch(id);};
 const old={...f.member},pending=svc.handleWelcomeEvent(old,'join');while(!release)await new Promise(resolve=>setImmediate(resolve));
 await svc.handleWelcomeEvent(f.member,'leave');f.member.joinedTimestamp+=10000;await svc.handleWelcomeEvent(f.member,'join');release();await pending;
 assert.equal(f.sent.length,1);assert.equal(f.dms.length,1);
});

test('delayed partial leave cannot invalidate a rejoined member',async()=>{
 const f=fixture();setup(f);save(f,{leaveEnabled:true,leaveChannel:f.cid});await svc.handleWelcomeEvent(f.member,'join');const partial={...f.member,joinedTimestamp:null};
 await svc.handleWelcomeEvent(f.member,'leave');f.member.joinedTimestamp+=10000;await svc.handleWelcomeEvent(f.member,'join');const before=f.sent.length;
 await svc.handleWelcomeEvent(partial,'leave');assert.equal(f.sent.length,before);
 assert.equal(sqlite.prepare('SELECT present FROM welcome_members WHERE guild_id=?').get(f.guild.id).present,1);
});

test('live leave after a missed offline rejoin advances to the newer absent session',async()=>{
 const f=fixture();setup(f);save(f,{leaveEnabled:true,leaveChannel:f.cid});await svc.handleWelcomeEvent(f.member,'join');
 // No event replay for the join missed while the bot was offline.
 f.member.joinedTimestamp+=10000;await svc.handleWelcomeEvent(f.member,'leave');
 assert.equal(f.sent.length,2);assert.match(JSON.stringify(f.sent[1]),/Güle Güle/);
 const row=sqlite.prepare('SELECT present,session FROM welcome_members WHERE guild_id=?').get(f.guild.id);
 assert.equal(row.present,0);assert.equal(row.session,String(f.member.joinedTimestamp));
});

test('card text and member information share the same section without thumbnail gap',()=>{
 const f=fixture(),p=svc.renderWelcomeCard(svc.defaultWelcome,f.member,'join');
 valid(p);const section=p.components[0].components.find(c=>c.type===9);assert.ok(section);
 const text=section.components.find(c=>c.type===10).content;assert.match(text,/hoş geldin/);assert.match(text,/\n\*\*Üye:\*\*/);assert.ok(!text.includes('\n\n**Üye:**'));
 assert.equal(p.components[0].components.filter(c=>c.type===10&&c.content.includes('Hesap oluşturma')).length,0);
});
test('plain text uses only the template, fits 2000 chars and preserves mention rules',()=>{
 const f=fixture(),settings={...svc.defaultWelcome,format:'text',mention:true,joinTemplate:'{sunucu}'.repeat(140)};f.guild.name='*'.repeat(100);
 for(const kind of ['join','leave','dm'])for(const test of [false,true]){
  const p=svc.renderWelcomeCard(settings,f.member,kind,test);assert.ok(p.content.length<=2000);assert.equal(p.flags&32768,0);assert.equal(p.components,undefined);assert.equal(p.embeds,undefined);assert.deepEqual(p.allowedMentions.parse,[]);assert.deepEqual(p.allowedMentions.users,!test&&kind==='join'?[f.uid]:[]);if(test)assert.match(p.content,/^Deneme/);
 }
 assert.throws(()=>save(f,{format:'invalid'}),/Mesaj biçimi/);
});
test('appearance format selection persists, previews correctly and real delivery uses it',async()=>{
 const f=fixture();setup(f);await panel.showWelcomePanel(f.source);let p=await press(f,f.replies[0],'Görünüm');p=await press(f,p,'Normal Metin');assert.equal(svc.getWelcomeSettings(f.guild.id).format,'text');
 p=await press(f,p,'Ana Sayfa');p=await press(f,p,'Önizleme ve Deneme');const preview=click(f,button(p,'Giriş Önizle'));await panel.handleWelcomeComponent(preview);const textPreview=preview.replies.find(p=>typeof p.content==='string');assert.ok(textPreview);assert.equal(textPreview.flags,64);assert.equal(f.sent.length,0);
 await svc.handleWelcomeEvent(f.member,'join');assert.equal(typeof f.sent[0].content,'string');assert.equal(f.sent[0].components,undefined);
 p=await press(f,preview.replies.at(-1),'Ana Sayfa');p=await press(f,p,'Görünüm');p=await press(f,p,'V2 Kart');assert.equal(svc.getWelcomeSettings(f.guild.id).format,'card');valid(p);
});

test('a delayed leave delivery is skipped when the member rejoins before send',async()=>{
 const f=fixture();setup(f);save(f,{leaveEnabled:true,leaveChannel:f.cid});await svc.handleWelcomeEvent(f.member,'join');
 let release,first=true;const fetch=f.guild.channels.fetch;
 f.guild.channels.fetch=async id=>{if(first){first=false;await new Promise(resolve=>{release=resolve;});}return fetch(id);};
 const leave=svc.handleWelcomeEvent({...f.member},'leave');while(!release)await new Promise(resolve=>setImmediate(resolve));
 f.member.joinedTimestamp+=10000;await svc.handleWelcomeEvent(f.member,'join');release();await leave;
 assert.equal(f.sent.length,2);assert.ok(f.sent.every(p=>!JSON.stringify(p).includes('Güle Güle')));
});

test('legacy settings without format retain card default and plain lifecycle handles leave and DM',async()=>{
 const f=fixture(),legacy={...svc.defaultWelcome};delete legacy.format;sqlite.prepare('INSERT INTO welcome_settings(guild_id,config_json,revision) VALUES(?,?,?)').run(f.guild.id,JSON.stringify(legacy),0);assert.equal(svc.getWelcomeSettings(f.guild.id).format,'card');
 setup(f);save(f,{format:'text',leaveEnabled:true,leaveChannel:f.cid,dmEnabled:true});await svc.handleWelcomeEvent(f.member,'join');await svc.handleWelcomeEvent(f.member,'leave');
 assert.equal(f.sent.length,2);assert.equal(f.dms.length,1);for(const p of [...f.sent,...f.dms]){assert.equal(typeof p.content,'string');assert.equal(p.components,undefined);assert.ok(p.content.length<=2000);assert.equal(p.flags&32768,0);}
});
test('concurrent panel click and stale modal do not overwrite configuration',async()=>{
 const f=fixture();await panel.showWelcomePanel(f.source);let p=await press(f,f.replies[0],'Görünüm');const control=button(p,'Avatar Aç/Kapat');let release;
 const original=f.guild.members.fetch;let first=true;f.guild.members.fetch=async arg=>{if(first){first=false;await new Promise(resolve=>{release=resolve;});}return original(arg);};
 const i=click(f,control),pending=panel.handleWelcomeComponent(i);while(!release)await new Promise(resolve=>setImmediate(resolve));const duplicate=click(f,control);await panel.handleWelcomeComponent(duplicate);assert.match(JSON.stringify(duplicate.replies),/işlem sürüyor/);release();await pending;assert.equal(svc.getWelcomeSettings(f.guild.id).avatar,false);
 p=await press(f,i.replies.at(-1),'Ana Sayfa');p=await press(f,p,'Giriş Ayarları');const open=click(f,button(p,'Mesajı Düzenle'));await panel.handleWelcomeComponent(open);save(f,{joinTemplate:'Yeni mesaj'});
 const submit=click(f,{custom_id:open.modal.custom_id,type:0},{isModalSubmit:()=>true,fields:{getTextInputValue:()=> 'Eski form'}});await panel.handleWelcomeComponent(submit);assert.equal(svc.getWelcomeSettings(f.guild.id).joinTemplate,'Yeni mesaj');assert.match(JSON.stringify(submit.replies),/başka panelden/);
});
