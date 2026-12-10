import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

test('all five boards can be solved with keyboard controls and reset independently',{skip:!process.env.CHROME_BIN},async t=>{
 const browser=String.raw`
import {mountRitualElementPlaytest} from '/ritual-element-play.mjs';
import {puzzleDesigns} from '/puzzle-production-contract.mjs';
const results=document.querySelector('#result'),host=document.querySelector('main');
const keys={bell:['KeyA','KeyA','KeyF','KeyF'],candle:['KeyD','KeyF'],relay:['ArrowRight','KeyF','KeyF'],blocker:['KeyF'],goal:['ArrowLeft','KeyF']};
const localized={KeyA:'ㅁ',KeyD:'ㅇ',KeyF:'ㄹ'};
const press=(target,code)=>target.dispatchEvent(new KeyboardEvent('keydown',{key:localized[code]??code,code,cancelable:true,bubbles:true}));
const tuning={bell:['울리는 방향 (°)',0],candle:['활성',true],relay:['출력 배율',2],blocker:['해제 신호',true],goal:['두 번째 방울',true]};
try{
 for(const {role} of puzzleDesigns){
  host.replaceChildren();
  const run=new AbortController();
  mountRitualElementPlaytest(host,{role,signal:run.signal});
  const board=host.querySelector('[tabindex]'),status=host.querySelector('[role=status]');
  if(status.textContent.includes('퍼즐 완료'))throw Error('starts solved '+role);
  const search=document.querySelector('input');search.focus();
  if(!press(search,'KeyF'))throw Error('typing was intercepted '+role);
  search.blur();
  if(document.activeElement===board)throw Error('board focus was required '+role);
  for(const code of keys[role])press(document.body,code);
  if(host.querySelectorAll('button').length!==1||host.querySelector('button').textContent!=='처음부터')throw Error('redundant footer buttons '+role);
  if(!status.textContent.includes('퍼즐 완료'))throw Error('failed '+role+' '+status.textContent);
  [...host.querySelectorAll('button')].find(n=>n.textContent==='처음부터').click();
  if(status.textContent.includes('퍼즐 완료'))throw Error('reset failed '+role);
  const [label,value]=tuning[role];
  const input=[...host.querySelectorAll('.ritual-play-fields label')].find(n=>n.querySelector('span').textContent===label)?.querySelector('input,select');
  if(!input)throw Error('custom field missing '+role);
  if(input.type==='checkbox'){input.checked=value;input.dispatchEvent(new Event('change'));}
  else{input.value=value;input.dispatchEvent(new Event('input'));}
  if(!status.textContent.includes('퍼즐 완료')||!host.querySelector('.ritual-play-effects').textContent.trim())throw Error('tuning did not update result '+role);

  run.abort();
 }
 results.textContent='ELEMENT_BOARDS_PASS';
}catch(e){results.textContent='ELEMENT_BOARDS_FAIL '+e.message;}
`;
 const route=createServer(async(req,res)=>{
  const p=new URL(req.url,'http://localhost').pathname;
  try{
   if(p==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><input type="search" aria-label="검색"><main></main><output id="result"></output><script type="module" src="/test.mjs"></script>');return;}
   if(p==='/test.mjs'){res.setHeader('content-type','text/javascript');res.end(browser);return;}
   if(!/^\/[a-z0-9-]+\.mjs$/.test(p)){res.writeHead(404).end();return;}
   const bytes=await readFile(new URL('../build'+p,import.meta.url));res.setHeader('content-type','text/javascript');res.end(bytes);
  }catch{res.writeHead(404).end();}
 });
 await new Promise(ok=>route.listen(0,'127.0.0.1',ok));t.after(()=>route.close());
 const profile=await mkdtemp(join(tmpdir(),'ngs-element-play-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const {stdout}=await promisify(execFile)(process.env.CHROME_BIN,['--headless','--disable-gpu','--no-first-run','--no-default-browser-check',
  '--user-data-dir='+profile,'--dump-dom','--virtual-time-budget=10000','http://127.0.0.1:'+route.address().port+'/']);
 assert.match(stdout,/<output id="result">ELEMENT_BOARDS_PASS<\/output>/u,stdout.match(/<output id="result">([^<]*)<\/output>/u)?.[1]);
});
