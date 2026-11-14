import assert from 'node:assert/strict';
import {test,after} from 'node:test';
import {Collection} from 'discord.js';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const directory=mkdtempSync(join(tmpdir(),'lexnay-help-'));process.env.SQLITE_PATH=join(directory,'db.sqlite');
const {loadCommands}=await import('../src/loaders/commandLoader.ts');
const {helpCatalog,searchHelp,commandHelpLines,helpGuides}=await import('../src/utils/helpCatalog.ts');
const panel=await import('../src/utils/helpPanel.ts');
const {config}=await import('../src/config.ts');
const {closeDatabase}=await import('../src/database/index.ts');
after(async()=>{await closeDatabase();rmSync(directory,{recursive:true,force:true});});
const client={commands:new Collection(),slashCommands:new Collection(),prefixCommands:new Collection(),guilds:{cache:new Collection()},ws:{ping:23},user:{tag:'Lexnay Test',displayAvatarURL:()=> 'https://cdn.discordapp.com/embed/avatars/0.png'}};
await loadCommands(client,resolve('src/commands'));
const owner='770000000000000001';
const controls=p=>p.components.flatMap(c=>c.components??[]).flatMap(c=>c.components??[]);
const button=(p,name)=>controls(p).find(c=>c.label===name);
const menu=(p,placeholder)=>controls(p).find(c=>c.placeholder===placeholder);
async function fixture(query=''){
 const replies=[],source={author:{id:owner},guildId:'guild',reply:async p=>{replies.push(p);return {id:'help-message'};}};
 await panel.showHelpPanel(source,client,query);return {replies,p:replies.at(-1)};
}
function interaction(control,extra={}) {
 const replies=[],i={customId:control.custom_id,user:{id:owner},guildId:'guild',message:{id:'help-message'},deferred:false,replied:false,replies,
 isButton:()=>control.type===2,isStringSelectMenu:()=>control.type===3,isModalSubmit:()=>false,
 reply:async p=>{i.replied=true;replies.push(p);},deferUpdate:async()=>{i.deferred=true;},editReply:async p=>replies.push(p),followUp:async p=>replies.push(p),showModal:async p=>{i.replied=true;i.modal=p;},...extra};return i;
}
async function press(p,name){const i=interaction(button(p,name));await panel.handleHelpComponent(i,client);return i.replies.at(-1);}
function validPayload(p){
 assert.equal(p.flags&32768,32768);assert.deepEqual(p.allowedMentions.parse,[]);let length=0,count=0;
 function walk(c){count++;if(c.type===10){assert.ok(c.content.length<=4000);length+=c.content.length;}if(c.type===1)assert.ok(c.components.length<=5);if(c.type===3){assert.ok(c.options.length>0&&c.options.length<=25);for(const o of c.options){assert.ok(o.label.length<=100);assert.ok(o.value.length<=100);if(o.description)assert.ok(o.description.length<=100);}}for(const x of c.components??[])walk(x);if(c.accessory)walk(c.accessory);}
 for(const c of p.components)walk(c);assert.ok(length<=4000,`text ${length}`);assert.ok(count<=40,`components ${count}`);
}
test('real loader provides categories, alias deduplication and owner isolation',()=>{
 const regular=helpCatalog(client,owner),admin=helpCatalog(client,config.ownerIds[0]);assert.ok(regular.length>30);assert.ok(admin.length>regular.length);
 assert.equal(regular.filter(e=>e.aliases.includes('yardim')).length,1);assert.ok(regular.every(e=>!e.command.ownerOnly));assert.ok(regular.some(e=>e.category==='Moderasyon'));assert.ok(regular.some(e=>e.category==='Destek ve Bilet'));
 assert.equal(searchHelp(regular,'/CEKİLİŞ')[0].name,'çekiliş');assert.equal(searchHelp(regular,'sürelirol')[0].name,'sureli-rol');assert.equal(searchHelp(regular,'help')[0].name,'yardım');
 for(const secret of admin.filter(e=>e.command.ownerOnly))assert.equal(searchHelp(regular,secret.name).some(e=>e.command.ownerOnly),false);
 assert.ok(helpGuides(regular).some(g=>g.id==='giveaways'));
 const names=new Set(regular.map(e=>e.name));for(const g of helpGuides(regular))for(const name of g.commands)assert.ok(names.has(name));
});
test('home matches loaded categories and uses existing custom icons',async()=>{const {p}=await fixture();validPayload(p);assert.ok(menu(p,'Kategori seç'));assert.ok(menu(p,'Sistem rehberi seç'));assert.ok(menu(p,'Bot bilgileri'));assert.ok(button(p,'Komut Ara').emoji.id);assert.match(JSON.stringify(p),new RegExp(`${helpCatalog(client,owner).length} komut`));});
test('category pagination, command details and system guides stay within limits',async()=>{
 const {p}=await fixture();const select=menu(p,'Kategori seç'),i=interaction(select,{values:['Moderasyon']});await panel.handleHelpComponent(i,client);let current=i.replies.at(-1);validPayload(current);assert.ok(menu(current,'Komut detayını seç'));assert.ok(button(current,'Sonraki'));
 current=await press(current,'Sonraki');validPayload(current);
 const commands=menu(current,'Komut detayını seç'),detail=interaction(commands,{values:[commands.options[0].value]});await panel.handleHelpComponent(detail,client);current=detail.replies.at(-1);validPayload(current);assert.match(JSON.stringify(current),/Prefix kullanımı/);
 const f=await fixture();const guides=menu(f.p,'Sistem rehberi seç');for(const option of guides.options){const g=await fixture(),select=interaction(menu(g.p,'Sistem rehberi seç'),{values:[option.value]});await panel.handleHelpComponent(select,client);validPayload(select.replies.at(-1));}
});
test('all real command detail pages preserve prefix and slash option information',async()=>{
 for(const e of helpCatalog(client,config.ownerIds[0])){
  const lines=commandHelpLines(e);assert.ok(lines.length>=3);const chunks=panel.helpTextPages(lines);assert.ok(chunks.every(c=>c.length<=2400));
 }
 const target=helpCatalog(client,owner).find(e=>e.name==='sureli-rol');assert.match(commandHelpLines(target).join('\n'),/\/sureli-rol ver/);assert.match(commandHelpLines(target).join('\n'),/Zorunlu • kullanici/);
});
test('search modal is message bound, revision protected and supports alias lookup',async()=>{
 const {p}=await fixture(),open=interaction(button(p,'Komut Ara'));await panel.handleHelpComponent(open,client);assert.equal(open.modal.title,'Komut Ara');
 const submit=interaction({custom_id:open.modal.custom_id,type:0},{isModalSubmit:()=>true,fields:{getTextInputValue:()=> 'help'}});await panel.handleHelpComponent(submit,client);const result=submit.replies.at(-1);validPayload(result);assert.match(JSON.stringify(result),/yardım/);
 const replay=interaction({custom_id:open.modal.custom_id,type:0},{isModalSubmit:()=>true,fields:{getTextInputValue:()=> 'help'}});await panel.handleHelpComponent(replay,client);assert.match(JSON.stringify(replay.replies),/güncelliğini/);
});
test('wrong owner, message, guild and expired panels are rejected privately',async()=>{
 for(const extra of [{user:{id:'stranger'}},{message:{id:'other'}},{guildId:'other'}]){const {p}=await fixture(),i=interaction(button(p,'Komut Ara'),extra);await panel.handleHelpComponent(i,client);assert.equal(i.replies[0].flags,32832);assert.equal(i.modal,undefined);}
 const {p}=await fixture(),now=Date.now;try{Date.now=()=>now()+601000;const i=interaction(button(p,'Komut Ara'));await panel.handleHelpComponent(i,client);assert.equal(i.modal,undefined);}finally{Date.now=now;}
});
test('empty search and empty catalog render usable panels',async()=>{
 const {p}=await fixture('zzzznonexistent');validPayload(p);assert.match(JSON.stringify(p),/Sonuç bulunamadı/);
 const replies=[];await panel.showHelpPanel({author:{id:owner},guildId:null,reply:async p=>{replies.push(p);return {id:'empty'};}},{...client,commands:new Collection(),prefixCommands:new Collection()});validPayload(replies[0]);assert.match(JSON.stringify(replies[0]),/Henüz komut/);
});
test('URL validation rejects unsafe or unusable links and long text is paginated after escaping',()=>{for(const url of ['javascript:alert(1)','file:///etc/passwd','https://user:pass@example.com','bad'])assert.equal(panel.safeHelpUrl(url),null);assert.equal(panel.safeHelpUrl('https://example.com/support'),'https://example.com/support');const pages=panel.helpTextPages(['*'.repeat(10000)]);assert.ok(pages.length>1);assert.ok(pages.every(p=>p.length<=2400));});
test('close invalidates the session and removes interactive controls',async()=>{const {p}=await fixture(),closed=await press(p,'Kapat');validPayload(closed);assert.equal(controls(closed).length,0);const i=interaction(button(p,'Komut Ara'));await panel.handleHelpComponent(i,client);assert.equal(i.modal,undefined);});

test('every real detail page and long category catalog respect Discord limits',()=>{
 for(const entry of helpCatalog(client,config.ownerIds[0])){
  const s={private:true,owner:config.ownerIds[0],guild:'guild',message:'m',revision:0,expires:Date.now()+600000,busy:false,view:'detail',key:entry.name,page:0,query:''};
  let p=panel.renderHelpPanel(client,'test',s);validPayload(p);
  while(button(p,'Sonraki')&&!button(p,'Sonraki').disabled){s.page++;p=panel.renderHelpPanel(client,'test',s);validPayload(p);assert.ok(s.page<30);}
 }
 const synthetic={...client,commands:new Collection(),prefixCommands:new Collection()};
 for(let n=0;n<42;n++) synthetic.commands.set(`cmd${n}`,{slash:{data:{name:`cmd${n}`,description:'*'.repeat(100)},execute:async()=>{}},help:{category:`${n}${'*'.repeat(99)}`}});
 const s={owner,guild:'guild',message:'m',revision:0,expires:Date.now()+600000,busy:false,view:'home',key:'',page:0,query:''};
 let p=panel.renderHelpPanel(synthetic,'long',s);validPayload(p);assert.ok(button(p,'Sonraki'));
 s.page=4;p=panel.renderHelpPanel(synthetic,'long',s);validPayload(p);
});
test('slash help and existing main menu help open a bound private panel',async()=>{
 const {handleMainMenuComponent}=await import('../src/utils/mainMenuPanel.ts');
 const i=interaction({custom_id:`lexnay-menu:select:${owner}`,type:3},{values:['help'],deferReply:async options=>{i.deferred=true;i.ephemeral=true;i.options=options;},fetchReply:async()=>({id:'private-help'}),guild:{shardId:0}});
 await handleMainMenuComponent(i,client);assert.equal(i.options.flags,64);validPayload(i.replies.at(-1));
 const control=button(i.replies.at(-1),'Komut Ara'),next=interaction(control,{message:{id:'private-help'}});await panel.handleHelpComponent(next,client);assert.equal(next.modal.title,'Komut Ara');
});

test('transient message edit failure leaves the previous controls usable',async()=>{
 const {p}=await fixture(),select=menu(p,'Kategori seç'),failed=interaction(select,{values:['Moderasyon'],editReply:async()=>{throw Error('network');}});
 await panel.handleHelpComponent(failed,client);assert.match(JSON.stringify(failed.replies),/network/);
 const retry=interaction(select,{values:['Moderasyon']});await panel.handleHelpComponent(retry,client);assert.ok(menu(retry.replies.at(-1),'Komut detayını seç'));
});
test('bot owner commands remain hidden in public prefix help, visible in private slash help',async()=>{
 const own=config.ownerIds[0],publicReplies=[];
 await panel.showHelpPanel({author:{id:own},guildId:'guild',reply:async p=>{publicReplies.push(p);return {id:'public-owner-help'};}},client);
 assert.ok(!JSON.stringify(publicReplies).includes('Bot Sahibi'));
 const secret=helpCatalog(client,own).find(e=>e.command.ownerOnly);assert.ok(secret);
 const results=[];const slash={user:{id:own},guildId:'guild',deferred:false,replied:false,deferReply:async()=>{slash.deferred=true;slash.ephemeral=true;},editReply:async p=>results.push(p),fetchReply:async()=>({id:'private-owner-help'})};
 await panel.showHelpPanel(slash,client,secret.name);assert.match(JSON.stringify(results),/yalnız bot sahibi/);
});

test('search accepts surrounding whitespace and case-insensitive command prefixes',()=>{
 const entries=helpCatalog(client,owner);
 for(const query of [' /rank ',' /CEKİLİŞ ',` ${config.prefix.toLocaleUpperCase('tr-TR')}RANK `]) {
  assert.ok(searchHelp(entries,query).length,query);
 }
});

test('an already public deferred interaction never exposes owner-only catalog entries',async()=>{
 const replies=[],source={user:{id:config.ownerIds[0]},guildId:'guild',deferred:true,replied:false,ephemeral:false,editReply:async p=>replies.push(p),fetchReply:async()=>({id:'already-public'})};
 await panel.showHelpPanel(source,client);
 assert.ok(!JSON.stringify(replies).includes('Bot Sahibi'));
});
test('concurrent clicks are rejected and large API errors stay within payload limits',async()=>{
 const {p}=await fixture(),select=menu(p,'Kategori seç');let release;
 const first=interaction(select,{values:['Moderasyon'],deferUpdate:async()=>{first.deferred=true;await new Promise(resolve=>{release=resolve;});},editReply:async()=>{throw Error('*'.repeat(10000));}});
 const pending=panel.handleHelpComponent(first,client);while(!release)await new Promise(resolve=>setImmediate(resolve));
 const duplicate=interaction(select,{values:['Moderasyon']});await panel.handleHelpComponent(duplicate,client);assert.match(JSON.stringify(duplicate.replies),/güncelliğini/);
 release();await pending;validPayload(first.replies.at(-1));
 const retry=interaction(select,{values:['Moderasyon']});await panel.handleHelpComponent(retry,client);assert.ok(menu(retry.replies.at(-1),'Komut detayını seç'));
});
