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
const tuning={bell:['울리는 방향 (°)',0],candle:['시작 초 입력 세기',350],relay:['출력 배율',2],blocker:['해제 신호',true],goal:['두 번째 방울',true]};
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
  if(role==='candle'){
   if(status.textContent.includes('퍼즐 완료')||host.querySelector('[data-candle-id=candle][data-detected=true]'))throw Error('F must not light the candle');
  }else if(!status.textContent.includes('퍼즐 완료'))throw Error('failed '+role+' '+status.textContent);
  [...host.querySelectorAll('button')].find(n=>n.textContent==='처음부터').click();
  if(status.textContent.includes('퍼즐 완료'))throw Error('reset failed '+role);
  const [label,value]=tuning[role];
  const input=[...host.querySelectorAll('.ritual-play-fields label')].find(n=>n.querySelector('span').textContent===label)?.querySelector('input,select');
  if(!input)throw Error('custom field missing '+role);
  if(input.type==='checkbox'){input.checked=value;input.dispatchEvent(new Event('change'));}
  else{input.value=value;input.dispatchEvent(new Event('input'));}
  if(!status.textContent.includes('퍼즐 완료')||!host.querySelector('.ritual-play-effects').textContent.trim())throw Error('tuning did not update result '+role);
  if(role==='candle'){
   const adjust=(label,v)=>{
    const field=[...host.querySelectorAll('.ritual-play-fields label')].find(n=>n.querySelector('span').textContent===label).querySelector('input');
    field.value=String(v);field.dispatchEvent(new Event('input'));
   };
   adjust('시작 초 입력 세기',100);adjust('중간 초 가로 위치 (칸)',4);adjust('중간 초 최소 감지 세기',69);
   const details=host.querySelector('.ritual-candle-transfers');
   if(!details.textContent.includes('감지 기준 미달')||host.querySelector('.ritual-candle-graph').textContent.includes('방울'))throw Error('candle threshold or stage');
   adjust('중간 초 최소 감지 세기',68);
   if(!details.textContent.includes('감지됨 · 울림 보정 +20% → 81.7')||!details.textContent.includes('81.7 → 28.9'))throw Error('candle transfer order');
   const probe=host.querySelector('.ritual-candle-probe input'),path=host.querySelector('.ritual-candle-probe select');
   const readout=host.querySelector('.ritual-candle-probe-readout');
   const markers=()=>[...host.querySelectorAll('.ritual-candle-probe-marker')];
   const check=(text,value)=>{
    if(!readout.textContent.includes(text)||markers().length!==2||markers().some(n=>Math.abs(Number(n.dataset.strength)-value)>.051))
     throw Error('candle probe mismatch '+readout.textContent);
   };
   check('도착점 2 / 2u · 감쇠 · 감지 세기 68.1',68.1);
   path.value='candle';path.dispatchEvent(new Event('change'));
   check('도착점 4 / 4u · 감쇠 · 감지 세기 28.9',28.9);
   probe.value=0;probe.dispatchEvent(new Event('input'));
   check('출발점 0 / 4u · 출발 세기 · 감지 세기 81.7',81.7);
   probe.value=250;probe.dispatchEvent(new Event('input'));
   check('측정점 1 / 4u · 감쇠 · 감지 세기 69.2',69.2);
   const beforeProbe=markers().map(n=>n.getAttribute('transform'));
   probe.value=500;probe.dispatchEvent(new Event('input'));
   check('측정점 2 / 4u · 감쇠 · 감지 세기 55.6',55.6);
   if(markers().some((n,i)=>n.getAttribute('transform')===beforeProbe[i]))throw Error('both probes should move');
   const lit=()=>host.querySelectorAll('[data-candle-id=candle][data-detected=true]').length;
   if(lit()!==3)throw Error('flame should appear on the board and both views');
   adjust('중간 초 울림 보정 (%)',-20);
   if(!details.textContent.includes('감지됨 · 울림 보정 -20% → 54.5')||lit()!==3)throw Error('signed trim should not change detection');
   adjust('중간 초 울림 보정 (%)',-100);
   if(!details.textContent.includes('감지됨 · 울림 보정 -100% → 0')||lit()!==3||host.querySelector('.ritual-candle-beam[data-source=candle]'))throw Error('detection must be independent of zero outgoing power');
   adjust('중간 초 울림 보정 (%)',20);
   adjust('집결점 높이',4);
   probe.value=1000;probe.dispatchEvent(new Event('input'));
   check('도착점 5 / 5u · 감쇠 · 감지 세기 17.3',17.3);
   adjust('중간 초 가로 위치 (칸)',7);adjust('중간 초 높이',6);
   path.value='origin';path.dispatchEvent(new Event('change'));
   check('소실 · 감지 세기 0',0);
   const alive=[...host.querySelectorAll('.ritual-candle-beam[data-source=origin]')];
   if(alive.length!==2||alive.some(n=>Math.abs(Number(n.dataset.visibleDistance)-7)>1e-9||
      Number(n.closest('svg').querySelector('linearGradient stop:last-child').getAttribute('stop-opacity'))!==0))
    throw Error('both luminous paths must end at a transparent 7u cutoff');
   probe.value=970;probe.dispatchEvent(new Event('input'));
   if(!markers().every(m=>Number(m.dataset.strength)>0&&Number(m.dataset.strength)<3))throw Error('tail should fade before it disappears');
   if(host.querySelector('.ritual-candle-beam[data-source=candle]'))throw Error('a zero-input candle must have no beam');
   if(lit())throw Error('an out-of-range input must extinguish the candle');
   if(!details.textContent.includes('소실 0%'))throw Error('candle height did not extinguish the path');
  }


  run.abort();
 }
 host.replaceChildren();
 const viewRun=new AbortController();
 mountRitualElementPlaytest(host,{role:'bell',signal:viewRun.signal});
 const views=[...host.querySelectorAll('.ritual-bell-views canvas')];
 const readout=host.querySelector('.ritual-bell-readout');
 const wait=async f=>{for(let n=0;n<100;n++){if(f())return;await new Promise(r=>setTimeout(r,20));}throw Error('chart did not render');};
 if(views.length!==2)throw Error('two sections required');
 await wait(()=>readout.textContent.includes('10u'));
 if(host.querySelectorAll('.ritual-bell-receivers tbody tr').length!==4||!host.querySelector('.ritual-bell-unit-details').textContent.includes('0.012')||
    !host.querySelector('.ritual-bell-views').textContent.includes('가는 눈금 1u')||
    !host.querySelector('.ritual-bell-goal-note').textContent.includes('집결점 (별도 요소)'))throw Error('missing unit or comparison rows');
 const spread=[...host.querySelectorAll('.ritual-play-fields label')].find(n=>n.textContent.includes('퍼지는 각도')).querySelector('select');
 const baseline=views[1].toDataURL();
 spread.value='120';spread.dispatchEvent(new Event('change'));
 await wait(()=>readout.textContent.includes('퍼짐 120°'));
 if(baseline===views[1].toDataURL())throw Error('XY angle did not change');
 const before=views[0].toDataURL();
 const input=[...host.querySelectorAll('.ritual-play-fields label')].find(n=>n.textContent.includes('기본 사거리')).querySelector('input');
 input.value='4';input.dispatchEvent(new Event('input'));
 await wait(()=>readout.textContent.includes('4u'));
 if(before===views[0].toDataURL())throw Error('field did not change on range edit');
 const bound=views[1].getBoundingClientRect();
 views[1].dispatchEvent(new PointerEvent('pointerdown',{clientX:bound.left+bound.width*.6,clientY:bound.top+bound.height*.45}));
 await wait(()=>host.querySelector('.ritual-bell-sample').textContent.includes('XY 지점'));
 viewRun.abort();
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
