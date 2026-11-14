import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Collection } from 'discord.js';
const directory = mkdtempSync(join(tmpdir(), 'lexnay-level-voice-'));
process.env.SQLITE_PATH = join(directory, 'test.sqlite');
const { reconcileLevelVoice } = await import('../src/utils/levelVoice.ts');
const { saveLevelSettings, getLevelProfile } = await import('../src/utils/levelService.ts');
const { closeDatabase } = await import('../src/database/index.ts');
after(async () => { await closeDatabase(); rmSync(directory, { recursive:true, force:true }); });
function state(id) { return { id, channelId:'voice', member:{user:{bot:false},roles:{cache:new Collection()}}, channel:{parentId:null} }; }
function fixture(id) { return {id,afkChannelId:null,voiceStates:{cache:new Collection()},members:{cache:new Collection()}}; }
test('solo time is not rewarded; eligible intervals stop after the second human leaves', async () => {
  const g=fixture('voice-test'); await saveLevelSettings(g.id,{enabled:true,voiceEnabled:true,voiceRate:5});
  const start=Date.now(); g.voiceStates.cache.set('a',state('a'));
  await reconcileLevelVoice(g,true,start); await reconcileLevelVoice(g,false,start+60000);
  assert.equal((await getLevelProfile(g.id,'a')).voiceXp,0);
  g.voiceStates.cache.set('b',state('b')); await reconcileLevelVoice(g,false,start+60000);
  g.voiceStates.cache.delete('b'); await reconcileLevelVoice(g,false,start+120000);
  assert.equal((await getLevelProfile(g.id,'a')).voiceXp,5);
  assert.equal((await getLevelProfile(g.id,'b')).voiceXp,5);
  await reconcileLevelVoice(g,false,start+180000);
  assert.equal((await getLevelProfile(g.id,'a')).voiceXp,5);
});
test('restart reconciliation does not credit offline time', async () => {
 const g=fixture('voice-restart'); await saveLevelSettings(g.id,{enabled:true,voiceEnabled:true});
 const start=Date.now(); g.voiceStates.cache.set('a',state('a'));g.voiceStates.cache.set('b',state('b'));
 await reconcileLevelVoice(g,true,start); await reconcileLevelVoice(g,true,start+3600000);
 assert.equal((await getLevelProfile(g.id,'a')).voiceXp,0);
});

test('frequent unrelated voice updates preserve subsecond qualifying time',async()=>{
 const g=fixture('voice-frequent'); await saveLevelSettings(g.id,{enabled:true,voiceEnabled:true,voiceRate:5});
 const start=Date.now(); g.voiceStates.cache.set('a',state('a'));g.voiceStates.cache.set('b',state('b'));
 await reconcileLevelVoice(g,true,start);
 for(let i=1;i<=120;i++) await reconcileLevelVoice(g,false,start+i*500);
 assert.equal((await getLevelProfile(g.id,'a')).voiceXp,5);
});
test('reward retry sweep rotates past failing jobs and marks unknown members absent',async()=>{
 const { sweepLevelRewards }=await import('../src/utils/levelRewardWorker.ts');
 const { sqlite }=await import('../src/database/index.ts');
 const seen=[];
 const guild={id:'worker',members:{fetch:async user=>{seen.push(user);throw {code:10007};}}};
 for(let i=0;i<21;i++)sqlite.prepare('INSERT INTO level_profiles(guild_id,user_id)VALUES(?,?)').run(guild.id,String(i).padStart(3,'0'));
 const client={guilds:{cache:new Collection([[guild.id,guild]])}};
 await sweepLevelRewards(client);await sweepLevelRewards(client);
 assert.equal(new Set(seen).size,21);
 assert.equal(sqlite.prepare('SELECT count(*) n FROM level_profiles WHERE guild_id=? AND present=1').get(guild.id).n,0);
});
test('voice membership survives aggressive guild-member cache sweeping',async()=>{
 const g=fixture('voice-swept');await saveLevelSettings(g.id,{enabled:true,voiceEnabled:true,voiceRate:5});
 const a=state('a'),b=state('b');const members=new Map([['a',a.member],['b',b.member]]);
 a.member=null;b.member=null;g.members.fetch=async id=>members.get(id);
 g.voiceStates.cache.set('a',a);g.voiceStates.cache.set('b',b);
 const start=Date.now();await reconcileLevelVoice(g,true,start);await reconcileLevelVoice(g,false,start+60000);
 assert.equal((await getLevelProfile(g.id,'a')).voiceXp,5);
});
