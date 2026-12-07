import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {crc32,deflateSync} from 'node:zlib';
const chunk=(type,data)=>{
 const body=Buffer.concat([Buffer.from(type),data]),len=Buffer.alloc(4),sum=Buffer.alloc(4);
 len.writeUInt32BE(data.length);sum.writeUInt32BE(crc32(body));return Buffer.concat([len,body,sum]);
};
function apng(red){
 const w=16,h=16,header=Buffer.alloc(13),control=Buffer.alloc(8);
 header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=6;control.writeUInt32BE(2);
 const f=seq=>{const b=Buffer.alloc(26);b.writeUInt32BE(seq);b.writeUInt32BE(w,4);b.writeUInt32BE(h,8);b.writeUInt16BE(50,20);b.writeUInt16BE(1000,22);return chunk('fcTL',b);};
 const make=b=>Buffer.concat(Array.from({length:h},()=>Buffer.concat([Buffer.from([0]),...Array(w).fill(Buffer.from([red,0,b,255]))])));
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('acTL',control),f(0),
 chunk('IDAT',deflateSync(make(2))),f(1),chunk('fdAT',Buffer.concat([Buffer.from([0,0,0,2]),deflateSync(make(4))])),chunk('IEND',Buffer.alloc(0))]);
}
test('prop animation uses shared background split, true play/pause, seek, and separate vision artwork',{skip:!process.env.CHROME_BIN},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'prop-animation-layout-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/local-project-page.css">
 <aside><div id="tools"></div><ul id="items"></ul></aside><main id="detail"></main><p id="result">running</p>
 <script type="module">
 import {mountPropWorkspace} from '/prop-workspace-ui.mjs';
 const el=id=>document.getElementById(id), media=lane=>({url:'/api/prop-workspace?lane='+lane,width:16,height:16,mediaType:'image/apng',frameDurationsMs:[50,50]});
 const item='test-prop', rows=['water-first','water-second'].map((id,index)=>({id,title:index?'잔물결':'첫 물결',media:{pixel:media('normal'),detail:media('spirit')}}));
 const prop={propId:item,title:'우물',source:{revision:1},animations:rows};const ac=new AbortController();
 const check=(v,m)=>{if(!v)throw Error(m);};
 const until=async fn=>{for(let i=0;i<200;i++){const v=fn();if(v)return v;await new Promise(r=>setTimeout(r,5));}throw Error('media did not load');};
 try{
  await mountPropWorkspace({items:el('items'),detail:el('detail'),tools:el('tools'),item,propTab:'animation',propAnimation:'water-second',signal:ac.signal,navigate:o=>'/?'+new URLSearchParams(o),request:async url=>url.includes('propId=')?{prop}:{props:[prop]}});
  const split=document.querySelector('.cinematic-animation-split'),side=split.querySelector('.cinematic-animation-list'),view=split.querySelector('.cinematic-animation-preview');
  check(side&&view&&side.querySelectorAll('li.cinematic-version').length===2,'not shared list + preview');
  check(side.querySelector('a[aria-current=page]').textContent.includes('잔물결'),'wrong selected clip');
  check(!side.querySelector('canvas'),'nested player');
  const pixel=()=>view.querySelector('canvas')?.getContext('2d').getImageData(2,2,1,1).data[0];
  await until(()=>pixel()===45);
  view.querySelector('.prop-actions button').click();await until(()=>pixel()===170);
  check(view.querySelector('.prop-actions button').textContent==='영안 끄기','vision toggle');
  const pause=await until(()=>[...view.querySelectorAll('button')].find(x=>x.textContent==='일시 정지'));
  pause.click();check(pause.textContent==='재생','pause');
  const range=view.querySelector('input[type=range]');range.value='1';range.dispatchEvent(new Event('input'));
  check(pixel()===170,'seek lost selected artwork');
  view.querySelector('button[aria-haspopup=dialog]').click();await until(()=>document.querySelector('dialog[open] input[type=range]:not(:disabled)'));
  check(document.querySelector('dialog').textContent.includes('PNG 원본 프레임'),'frame inspector missing');
  document.querySelector('dialog button').click();check(!document.querySelector('dialog[open]'),'dialog not closed');
  ac.abort();el('result').textContent='PASS';
 }catch(e){ac.abort();el('result').textContent=e.message;}
 </script>`;
 const normal=apng(45),spirit=apng(170);
 const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost'),path=url.pathname;
  if(path==='/api/prop-workspace'){res.setHeader('Content-Type','image/apng');res.end(url.searchParams.get('lane')==='normal'?normal:spirit);return;}
  if(path==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(!/^\/[a-z0-9.-]+\.(mjs|css)$/.test(path)){res.writeHead(404).end();return;}
  res.setHeader('Content-Type',path.endsWith('.css')?'text/css':'text/javascript');
  createReadStream(new URL('../build'+path,import.meta.url)).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 const {stdout}=await promisify(execFile)(process.env.CHROME_BIN,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking',
  '--no-first-run','--user-data-dir='+profile,'--window-size=1050,800','--virtual-time-budget=5000','--dump-dom',
  'http://127.0.0.1:'+server.address().port+'/'],{timeout:30000,maxBuffer:1024*1024});
 assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
});
