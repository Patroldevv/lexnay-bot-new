import assert from 'node:assert/strict';
import {test,after} from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PermissionFlagsBits as P,PermissionsBitField} from 'discord.js';
const directory=mkdtempSync(join(tmpdir(),'lexnay-timed-role-'));process.env.SQLITE_PATH=join(directory,'db.sqlite');
const service=await import('../src/utils/timedRoleService.ts');
const {sqlite,closeDatabase}=await import('../src/database/index.ts');
after(async()=>{await closeDatabase();rmSync(directory,{recursive:true,force:true});});
let seq=0;
function fixture(){
 const gid=String(880000000000000000n+BigInt(++seq)),rid='880000000000000101',uid='880000000000000102',aid='880000000000000103';
 const highest=position=>({position,comparePositionTo:r=>position-r.position});
 const role={id:rid,name:'Deneme',position:3,managed:false,permissions:new PermissionsBitField()};
 const actor={id:aid,user:{username:'Yetkili'},permissions:new PermissionsBitField(P.ManageRoles),roles:{highest:highest(10)}};
 const bot={id:'bot',permissions:new PermissionsBitField(P.ManageRoles),roles:{highest:highest(20)}};
 const calls=[];
 const member={id:uid,user:{username:'Hedef'},roles:{highest:highest(1),cache:new Map(),add:async id=>{calls.push('add');member.roles.cache.set(id,role);},remove:async id=>{calls.push('remove');member.roles.cache.delete(id);}}};
 const guild={id:gid,name:'Test',ownerId:'owner',members:{cache:new Map([[uid,member],[aid,actor]]),fetch:async arg=>{const id=typeof arg==='string'?arg:arg.user;return id===aid?actor:member;},fetchMe:async()=>bot},roles:{cache:new Map([[rid,role]]),fetch:async id=>id?role:new Map([[rid,role]])}};
 const client={guilds:{cache:new Map([[gid,guild]])}};
 return {guild,client,member,actor,bot,role,calls,uid,rid,aid};
}
const give=f=>service.giveTimedRole(f.guild,f.aid,f.uid,f.rid,60_000);
const expire=f=>sqlite.prepare('UPDATE timed_roles SET expires_at=? WHERE guild_id=?').run(Date.now()-1000,f.guild.id);
test('give, update and early end retain a single durable record',async()=>{const f=fixture();await give(f);assert.equal(service.listTimedRoles(f.guild.id)[0].state,'active');await service.updateTimedRole(f.guild,f.aid,f.uid,f.rid,120000);assert.ok(service.listTimedRoles(f.guild.id)[0].expires_at>Date.now()+119000);await service.endTimedRole(f.guild,f.aid,f.uid,f.rid);assert.deepEqual(f.calls,['add','remove']);assert.equal(service.listTimedRoles(f.guild.id).length,0);});
test('existing permanent roles and duplicate concurrent grants are rejected',async()=>{const f=fixture();f.member.roles.cache.set(f.rid,f.role);await assert.rejects(give(f),/zaten var/);assert.equal(service.listTimedRoles(f.guild.id).length,0);f.member.roles.cache.clear();const results=await Promise.allSettled([give(f),give(f)]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.deepEqual(f.calls,['add']);});
test('duration bounds and role hierarchy are enforced before recording',async()=>{const f=fixture();for(const ms of [0,999,NaN,Infinity,service.maxTimedRoleDuration+1])await assert.rejects(service.giveTimedRole(f.guild,f.aid,f.uid,f.rid,ms));f.role.managed=true;await assert.rejects(give(f),/yönetilemiyor/);f.role.managed=false;f.role.position=25;await assert.rejects(give(f));assert.equal(service.listTimedRoles(f.guild.id).length,0);});
test('expiration after downtime removes the role from persistent state',async()=>{const f=fixture();await give(f);expire(f);await service.sweepTimedRoles(f.client);assert.deepEqual(f.calls,['add','remove']);assert.equal(service.listTimedRoles(f.guild.id).length,0);});
test('failed removals remain tracked and retry after permission recovery',async()=>{const f=fixture();await give(f);expire(f);f.bot.permissions=new PermissionsBitField();await service.sweepTimedRoles(f.client);assert.equal(service.listTimedRoles(f.guild.id)[0].state,'removing');assert.ok(service.listTimedRoles(f.guild.id)[0].issue);f.bot.permissions=new PermissionsBitField(P.ManageRoles);await service.sweepTimedRoles(f.client);assert.equal(service.listTimedRoles(f.guild.id).length,0);});
test('ambiguous add response is reconciled without adding twice',async()=>{const f=fixture();const add=f.member.roles.add;f.member.roles.add=async id=>{await add(id);throw Error('connection lost');};await assert.rejects(give(f),/doğrulanamadı/);assert.equal(service.listTimedRoles(f.guild.id)[0].state,'adding');await service.sweepTimedRoles(f.client);assert.equal(service.listTimedRoles(f.guild.id)[0].state,'active');assert.deepEqual(f.calls,['add']);});
test('pending add can recover after restart, but never after expiration',async()=>{const f=fixture();f.member.roles.add=async()=>{throw Error('network');};await assert.rejects(give(f));f.member.roles.add=async id=>{f.calls.push('add');f.member.roles.cache.set(id,f.role);};await service.sweepTimedRoles(f.client);assert.equal(service.listTimedRoles(f.guild.id)[0].state,'active');const b=fixture();b.member.roles.add=async()=>{throw Error('network');};await assert.rejects(give(b));expire(b);await service.sweepTimedRoles(b.client);assert.equal(service.listTimedRoles(b.guild.id).length,0);assert.equal(b.calls.length,0);});
test('deleted member or role closes record, transient lookup error does not',async()=>{const f=fixture();await give(f);expire(f);f.guild.members.fetch=async()=>{throw {code:50013};};await service.sweepTimedRoles(f.client);assert.equal(service.listTimedRoles(f.guild.id).length,1);f.guild.members.fetch=async()=>{throw {code:10007};};await service.sweepTimedRoles(f.client);assert.equal(service.listTimedRoles(f.guild.id).length,0);const b=fixture();await give(b);expire(b);b.guild.roles.fetch=async()=>null;await service.sweepTimedRoles(b.client);assert.equal(service.listTimedRoles(b.guild.id).length,0);});
test('manual removal closes tracking and guilds remain isolated',async()=>{const a=fixture(),b=fixture();await give(a);await give(b);a.member.roles.cache.clear();expire(a);await service.sweepTimedRoles(a.client);assert.equal(service.listTimedRoles(a.guild.id).length,0);assert.equal(service.listTimedRoles(b.guild.id).length,1);});
test('lost manager permission blocks updates and early end',async()=>{const f=fixture();await give(f);f.actor.permissions=new PermissionsBitField();await assert.rejects(service.updateTimedRole(f.guild,f.aid,f.uid,f.rid,10000),/Rolleri Yönet/);await assert.rejects(service.endTimedRole(f.guild,f.aid,f.uid,f.rid),/Rolleri Yönet/);assert.equal(service.listTimedRoles(f.guild.id).length,1);});

test('V2 panel supports four 15-role selectors, retained choice and owner protection',async()=>{
 const panel=await import('../src/utils/timedRolePanel.ts'),f=fixture(),replies=[];
 for(let n=0;n<75;n++){const role={...f.role,id:String(890000000000000000n+BigInt(n)),name:`Rol ${n}`};f.guild.roles.cache.set(role.id,role);}
 f.guild.roles.fetch=async roleId=>roleId?f.guild.roles.cache.get(roleId):f.guild.roles.cache;
 const source={guild:f.guild,author:{id:f.aid},reply:async p=>{replies.push(p);return {id:'panel'};}};
 await panel.showTimedRolePanel(source);
 const controls=p=>p.components.flatMap(c=>c.components??[]).flatMap(c=>c.components??[]);
 const find=(p,label)=>controls(p).find(c=>c.label===label);
 function click(control,user=f.aid){const i={customId:control.custom_id,user:{id:user},guild:f.guild,guildId:f.guild.id,message:{id:'panel'},deferred:false,replied:false,isButton:()=>control.type===2,isStringSelectMenu:()=>control.type===3,isUserSelectMenu:()=>control.type===5,isModalSubmit:()=>false,deferUpdate:async()=>{i.deferred=true;},editReply:async p=>replies.push(p),reply:async p=>replies.push(p),update:async p=>replies.push(p)};return i;}
 let p=replies.at(-1);await panel.handleTimedRoleComponent(click(find(p,'Rol Seç')));p=replies.at(-1);
 const menus=controls(p).filter(c=>c.type===3);assert.equal(menus.length,4);for(const menu of menus)assert.equal(menu.options.length,15);
 const choice=click(menus[0]);choice.values=[menus[0].options[0].value];await panel.handleTimedRoleComponent(choice);p=replies.at(-1);
 await panel.handleTimedRoleComponent(click(find(p,'Sonraki')));p=replies.at(-1);assert.match(JSON.stringify(p),new RegExp(choice.values[0]));
 await panel.handleTimedRoleComponent(click(find(p,'Geri'),'stranger'));assert.match(JSON.stringify(replies.at(-1)),/size ait değil/);
 f.actor.permissions=new PermissionsBitField();await panel.handleTimedRoleComponent(click(find(p,'Geri')));assert.match(JSON.stringify(replies.at(-1)),/Rolleri Yönet/);
});

test('stale record versions cannot update or end replacement grants',async()=>{
 const f=fixture();await give(f);const first=service.listTimedRoles(f.guild.id)[0];
 await service.updateTimedRole(f.guild,f.aid,f.uid,f.rid,120000,first.version);
 await assert.rejects(service.endTimedRole(f.guild,f.aid,f.uid,f.rid,first.version),/başka panelden/);
 await service.endTimedRole(f.guild,f.aid,f.uid,f.rid);
 await give(f);
 await assert.rejects(service.updateTimedRole(f.guild,f.aid,f.uid,f.rid,10000,first.version),/başka panelden/);
 await assert.rejects(service.endTimedRole(f.guild,f.aid,f.uid,f.rid,first.version),/başka panelden/);
 assert.ok(f.member.roles.cache.has(f.rid));
});

test('mention and ID open a fixed-target panel without member dropdowns',async()=>{
 const {default:command}=await import('../src/commands/Moderasyon +/sureli-rol.ts');
 const f=fixture(),replies=[];
 const source={guild:f.guild,author:{id:f.aid},reply:async p=>{replies.push(p);return {id:'target-panel'};}};
 for(const target of [`<@${f.uid}>`,f.uid,`<@!${f.uid}>`]) {
  await command.prefix.execute(source,[target],{});
  const p=replies.at(-1),text=JSON.stringify(p);assert.match(text,new RegExp(`<@${f.uid}>`));
  const all=p.components.flatMap(c=>c.components??[]).flatMap(c=>c.components??[]);assert.ok(!all.some(c=>c.type===5));
 }
 f.guild.members.fetch=async({user})=>{if(user===f.aid)return f.actor;throw {code:10007};};
 await command.prefix.execute(source,[f.uid],{});assert.match(JSON.stringify(replies.at(-1)),/sunucuda bulunamadı/);
});

test('ambiguous remove response keeps intent and finishes without duplicate removal',async()=>{
 const f=fixture();await give(f);const remove=f.member.roles.remove;
 f.member.roles.remove=async id=>{await remove(id);throw Error('response lost');};
 await assert.rejects(service.endTimedRole(f.guild,f.aid,f.uid,f.rid));
 assert.equal(service.listTimedRoles(f.guild.id)[0].state,'removing');
 await service.sweepTimedRoles(f.client);assert.equal(service.listTimedRoles(f.guild.id).length,0);assert.deepEqual(f.calls,['add','remove']);
});

test('mutations request fresh roles, bot and members',async()=>{
 const f=fixture(),fetchRole=f.guild.roles.fetch,fetchBot=f.guild.members.fetchMe,fetchMember=f.guild.members.fetch;
 f.guild.roles.fetch=async(id,options)=>{if(id) assert.equal(options.force,true);return fetchRole(id);};
 f.guild.members.fetchMe=async options=>{assert.equal(options.force,true);return fetchBot();};
 f.guild.members.fetch=async options=>{assert.equal(options.force,true);return fetchMember(options);};
 await give(f);expire(f);await service.sweepTimedRoles(f.client);assert.equal(service.listTimedRoles(f.guild.id).length,0);
});
