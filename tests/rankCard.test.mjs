import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderRankCard, rankProgress, loadDiscordAvatar } from '../src/utils/rankCard.ts';
import { loadImage } from '@napi-rs/canvas';
const input={displayName:'Çağrı Şimşek',username:'cagri',guildName:'Lexnay Topluluğu',level:4,rank:12,textXp:750,voiceXp:650,totalXp:1400,levelBase:100,levelGrowth:50};
test('canvas card encodes a bounded PNG with Turkish names and handles broken avatars',async()=>{
 const png=await renderRankCard({...input,avatar:Buffer.from('invalid image')});
 assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.ok(png.length<2_000_000);
 const image=await loadImage(png);assert.equal(image.width,1200);assert.equal(image.height,500);
});
test('progress uses configured cumulative thresholds at zero, boundaries and custom curves',()=>{
 assert.deepEqual(rankProgress(0,0,100,50),{earned:0,needed:150,remaining:150,ratio:0});
 assert.deepEqual(rankProgress(150,1,100,50),{earned:0,needed:250,remaining:250,ratio:0});
 assert.equal(rankProgress(300,1,100,50).ratio,.6);
 assert.equal(rankProgress(200,1,200,100).ratio,0);
 assert.equal(rankProgress(1e6,0,100,50).ratio,1);
});
test('very long and empty names render without overflowing image dimensions',async()=>{
 for(const displayName of ['', 'ŞĞİıöç'.repeat(80)]) assert.ok((await renderRankCard({...input,displayName,rank:999999999,totalXp:1e12})).length<2_000_000);
});
test('avatar loading rejects foreign hosts and insecure URLs without requesting them',async()=>{
 assert.equal(await loadDiscordAvatar('http://cdn.discordapp.com/avatars/a.png'),undefined);
 assert.equal(await loadDiscordAvatar('https://example.com/avatar.png'),undefined);
});
test('valid avatar is decoded and drawn in the circular portrait area',async()=>{
 const {createCanvas}=await import('@napi-rs/canvas');
 const avatar=createCanvas(8,8);const a=avatar.getContext('2d');a.fillStyle='#ff0000';a.fillRect(0,0,8,8);
 const png=await renderRankCard({...input,avatar:await avatar.encode('png')});
 const decoded=await loadImage(png);const surface=createCanvas(1200,500);const ctx=surface.getContext('2d');ctx.drawImage(decoded,0,0);
 assert.deepEqual([...ctx.getImageData(126,174,1,1).data],[255,0,0,255]);
});
