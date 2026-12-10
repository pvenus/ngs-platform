import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

test('production uses the common roster and protects draft changes during refresh', {skip:!process.env.CHROME_BIN}, async t=>{
 const script=String.raw`
import {mountPuzzleProduction} from '/puzzle-production-ui.mjs';
import {puzzleAssetRoles} from '/puzzle-production-contract.mjs';
import {validFileUpdate} from '/file-update-envelope.mjs';
const qs=(q,root=document)=>root.querySelector(q);
const button=text=>[...document.querySelectorAll('button')].find(b=>b.textContent===text);
const click=label=>qs('button[aria-label="'+label+'"]').click();
const waitFor=async (condition,msg)=>{
 for(let n=0;n<75;n++){if(condition())return;await new Promise(resolve=>setTimeout(resolve,25));}
 throw Error(msg);
};
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const pin={propId:'prop-one',revision:1,sha256:'a'.repeat(64)};
const recipe=i=>({id:'recipe-'+i,title:i===1?'숨겨진 방울':'울림 퍼즐 '+i,design:{id:'binari.resonance-bell',revision:1},
 resources:Object.fromEntries(Object.keys(puzzleAssetRoles).map(role=>[role,{on:role==='bell'?pin:null,off:null}]))});
let published={revision:1,officialRequestId:'request.official.'+'b'.repeat(64),content:{recipes:Array.from({length:27},(_,i)=>recipe(i+1))}};
const request=async path=>path.includes('puzzles=1')?{puzzleRecipes:published}:path.includes('/api/prop-workspace?')?{props:[{...pin,title:'실제 방울'}]}:{};
const navigate=({item}={})=>item?'/?item='+item:'/';
const mount=(signal,submit,item)=>mountPuzzleProduction({items:qs('ul'),tools:qs('aside'),detail:qs('main'),projectId:'binari',request,submit,signal,navigate,item});
let submissions=0;
const submit=async p=>{
 const prior=published;
 check(validFileUpdate(p.payload)&&p.payload.expected.revision===prior.revision,'invalid save payload');
 submissions++;
 published={revision:prior.revision+1,officialRequestId:prior.officialRequestId,content:p.payload.content};
 return Response.json({queueId:'ngs.local.00000000-0000-4000-8000-000000000000',status:'queued'},{status:202});
};
try{
 const controller=new AbortController();
 await mount(controller.signal,submit,'recipe-1');
 check(qs('nav output').textContent==='2 / 2'&&qs('ul a[aria-current]').textContent.includes('숨겨진 방울'),'deep link page and selection');
 click('이전 페이지');check(document.querySelectorAll('ul li').length===25,'page size');
 click('다음 페이지');check(document.querySelectorAll('ul li').length===2,'last page');
 const search=qs('input[type=search]');
 const find=text=>{search.value=text;search.dispatchEvent(new Event('input'));};
 find('없는 이름');check(qs('ul li').textContent==='검색 결과가 없습니다.','empty search');
 find('울림 발생');check(document.querySelectorAll('ul a').length===25,'search by design');
 find('숨겨진');check(document.querySelectorAll('ul a').length===1,'search by title');
 qs('ul a').click();
 check(!qs('main input')&&qs('main h3').textContent==='숨겨진 방울','published detail is read-only');
 button('퍼즐 수정').click();
 let input=qs('main input');
 input.value='내 수정';input.dispatchEvent(new Event('input'));
 published={...published,revision:2,content:{recipes:published.content.recipes.concat(recipe(28))}};
 click('목록 새로고침');await waitFor(()=>!qs('button[aria-label="목록 새로고침"]').disabled,'refresh did not finish');
 check(qs('main input').value==='내 수정','refresh discarded draft');
 button('제작 퍼즐 공식 저장').click();await waitFor(()=>!qs('main input'),'save did not return to read-only detail');
 check(submissions===1&&!qs('main input')&&published.content.recipes.length===28&&qs('main h3').textContent==='내 수정','edit/save did not preserve the latest list');
 button('퍼즐 수정').click();input=qs('main input');input.value='덮어쓰면 안 됨';input.dispatchEvent(new Event('input'));
 published={...published,revision:4,content:{recipes:published.content.recipes.map(r=>r.id==='recipe-1'?{...r,title:'팀원 수정'}:r)}};
 click('목록 새로고침');await waitFor(()=>button('최신본 열기'),'refresh did not report conflict');
 check(qs('main input').value==='덮어쓰면 안 됨'&&button('제작 퍼즐 공식 저장').disabled,'stale edit can overwrite a concurrent update');
 window.confirm=()=>true;
 button('최신본 열기').click();
 find('');
 click('퍼즐 추가');
 const popup=qs('dialog[open]');
 check(popup?.classList.contains('prop-workspace-dialog')&&qs('input',popup).value===''&&qs('main h3').textContent==='팀원 수정','common modal preserves detail');
 const select=qs('select',popup);select.value='binari.resonance-candle';select.dispatchEvent(new Event('change'));
 check(popup.querySelectorAll('select').length===3&&popup.textContent.includes('초 · ON 필수')&&!popup.textContent.includes('방울 · ON 필수'),'only selected component slots shown');
 let name=qs('input',popup);name.value='새 초';name.dispatchEvent(new Event('input'));
 const art=[...popup.querySelectorAll('select')][1];art.value=pin.propId;art.dispatchEvent(new Event('change'));
 button('제작 퍼즐 공식 저장').click();
 await waitFor(()=>!qs('dialog[open]')&&!qs('button[aria-label="퍼즐 추가"]').disabled,'modal did not close after submission');
 check(qs('main h3').textContent==='팀원 수정'&&published.content.recipes.at(-1).resources.candle.on.propId===pin.propId,'created reusable candle or lost selection');
 click('퍼즐 추가');button('취소').click();
 await waitFor(()=>!qs('dialog'),'cancel did not close');
 check(submissions===2,'opening/canceling submitted a request');
 controller.abort();
 await mount(new AbortController().signal,undefined,'recipe-1');
 check(!button('퍼즐 수정')&&!qs('button[aria-label="퍼즐 추가"]')&&qs('button[aria-label="목록 새로고침"]'),'read-only admission');
 qs('#result').textContent='PUZZLE_ROSTER_PASS';
}catch(e){qs('#result').textContent='PUZZLE_ROSTER_FAIL '+e.message;}
`;
 const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/'){res.setHeader('content-type','text/html; charset=utf-8');res.end('<!doctype html><aside></aside><section><ul></ul></section><main></main><output id="result"></output><script type="module" src="/run.mjs"></script>');return;}
  if(path==='/run.mjs'){res.setHeader('content-type','text/javascript');res.end(script);return;}
  if(!/^\/[a-z0-9-]+\.mjs$/.test(path)){res.writeHead(404).end();return;}
  try{const bytes=await readFile(new URL('../build'+path,import.meta.url));res.setHeader('content-type','text/javascript');res.end(bytes);}
  catch{res.writeHead(404).end();}
 });
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>server.close());
 const profile=await mkdtemp(join(tmpdir(),'ngs-roster-chrome-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const {stdout}=await promisify(execFile)(process.env.CHROME_BIN,['--headless','--disable-gpu','--no-first-run','--no-default-browser-check',
  '--user-data-dir='+profile,'--dump-dom','--virtual-time-budget=10000','http://127.0.0.1:'+server.address().port+'/']);
 assert.match(stdout,/<output id="result">PUZZLE_ROSTER_PASS<\/output>/,stdout.match(/<output id="result">([^<]*)<\/output>/)?.[1]??stdout);
});
