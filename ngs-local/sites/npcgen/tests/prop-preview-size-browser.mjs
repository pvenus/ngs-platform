import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';

test('prop preview uses a shared scale on wide and narrow layouts',{skip:!process.env.CHROME_BIN},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'prop-preview-size-'));
 t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/local-project-page.css">
 <aside><div id="tools"></div><ul id="items"></ul></aside><main id="detail"></main><p id="result">running</p>
 <script type="module">
 import {mountPropWorkspace} from '/prop-workspace-ui.mjs';
 const el=id=>document.getElementById(id), item='test-prop';
 const prop={propId:item,title:'테스트',source:{revision:1},media:{
  detail:{url:'/api/prop-workspace?size=detail',width:1536,height:1024,mediaType:'image/png'},
  pixel:{url:'/api/prop-workspace?size=pixel',width:512,height:341,mediaType:'image/png'}}};
 const assert=(condition,error)=>{if(!condition)throw Error(error);};
 try{
 let controller=new AbortController(),listReads=0,detailReads=0,square=false;
 const pin={revision:1,sha256:'a'.repeat(64)},variant={propId:'prop-derived',title:'선택 변형',...pin,sourceProp:{propId:item,...pin}};
 const rows=[{...prop,...pin},...Array.from({length:40},(_,i)=>({title:'굿터 촛대 '+i,propId:'candle-v'+i}))];
 const mount=(propTab)=>mountPropWorkspace({propTab,items:el('items'),detail:el('detail'),tools:el('tools'),item,signal:controller.signal,
  deleteItem:async ()=>{throw Error('must not send a deletion');},navigate:opts=>'/?'+new URLSearchParams({projectId:'binari',catalogArea:'props',...opts}),request:async url=>{
   if(url.includes('propId=')){detailReads++;
    if(!square)return {prop};
    const detail={...prop.media.detail,url:'/api/prop-workspace?size=square',width:1024,height:1024};
    if(url.includes('propId=prop-derived'))return {prop:{...variant,media:{detail}}};
    return {prop:{...prop,media:{detail},renderOriginal:prop.media.detail}};
   }listReads++;return {props:square?[...rows,variant]:rows};
  }});
 await mount();
 assert(document.querySelectorAll('.prop-preview-pair img').length===1,'default must show only original portrait');
 controller.abort();controller=new AbortController();listReads=0;detailReads=0;
 await mount('placement');
 const [detail,pixel]=document.querySelectorAll('.prop-preview-pair img');
 assert(detail&&pixel,'both images render');
 const [d,p]=[detail,pixel].map(img=>img.getBoundingClientRect());
 assert(d.width>0&&p.width>0&&Math.abs(d.width-3*p.width)<0.2,'widths use a shared scale: '+d.width+' / '+p.width);
 assert(Math.abs(d.y-p.y)<0.2,'images top-aligned');
 assert(Math.abs((d.height/p.height)-(1024/341))<0.06,'heights use a shared scale');
 assert(getComputedStyle(detail).imageRendering==='auto'&&getComputedStyle(pixel).imageRendering==='pixelated','pixel rendering isolation');
 assert(document.querySelector('[data-lane=detail] figcaption').textContent.includes('1536 × 1024 px'),'detail label');
 assert(document.querySelector('[data-lane=pixel] figcaption').textContent.includes('512 × 341 px'),'pixel label');
 assert(p.right<=el('detail').getBoundingClientRect().right+0.2,'no horizontal overflow');
 const setSearch=value=>{const s=el('prop-search');s.value=value;s.dispatchEvent(new Event('input',{bubbles:true}));};
 setSearch('촛대 CANDLE');
 assert(el('items').children.length===25,'roster does not match title and ID');
 assert(!el('detail').querySelector('.prop-detail-heading')&&el('detail').querySelector('#prop-tab-placement').getAttribute('aria-selected')==='true','filter changed selected detail or restored duplicate header');
 const root=document.scrollingElement,items=el('items'),scrollStyle=getComputedStyle(items);
 assert(scrollStyle.maxHeight==='none'&&scrollStyle.overflowY==='visible','roster still uses an inner scrollbar');
 const tail=items.lastElementChild.getBoundingClientRect();
 assert(tail.bottom<=items.getBoundingClientRect().bottom+1,'page clipped its last row');
 root.scrollTop=180;
 assert(root.scrollTop>0&&items.scrollTop===0,'expected page-only scrolling');
 const top=root.scrollTop,search=el('prop-search');
 el('tools').querySelector('[aria-label="목록 새로고침"]').click();
 for(let i=0;i<25&&detailReads!==2;i++)await new Promise(r=>setTimeout(r,1));
 assert(search===el('prop-search')&&listReads===2&&detailReads===2&&Math.abs(root.scrollTop-top)<1,'refresh did not preserve scroll and read replica');
 controller.abort();controller=new AbortController();await mount();
 assert(el('prop-search').value==='촛대 CANDLE'&&el('items').scrollTop===0,'query lost or inner scroll restored on remount');
 setSearch('no such prop');
 assert(el('items').textContent==='검색 결과가 없습니다.','empty search message');
 setSearch('');
 assert(el('items').children.length===25,'clear did not restore first page');
 el('prop-search').nextElementSibling.querySelector('[data-page=next]').click();
 assert(el('items').children.length===16,'second page did not show remaining entries');
 controller.abort();controller=new AbortController();square=true;
 await mount();
 assert(document.querySelector('.prop-preview-pair img').src.endsWith('size=detail'),'original must serve unprocessed bytes');
 controller.abort();controller=new AbortController();await mount('variants');
 const list=el('detail').querySelector('.cinematic-animation-list'),preview=el('detail').querySelector('.cinematic-animation-preview');
 assert(preview.querySelector('img').src.endsWith('size=square')&&preview.textContent.includes('삭제할 수 없음'),'fixed normalization is missing or uses raw bytes');
 list.querySelector('[aria-label="목록 편집"]').click();
 const fixed=list.querySelector('input[aria-label="1024 × 1024 후처리본 선택"]'),editable=list.querySelector('input[aria-label="선택 변형 선택"]');
 assert(fixed?.disabled&&editable&&!editable.disabled,'only generated normalization should be protected');
 el('result').textContent='PASS';
 }catch(e){el('result').textContent=e.message;}
 </script>`;
 const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost'),path=url.pathname;
  if(path==='/api/prop-workspace'){
   const [w,h]=url.searchParams.get('size')==='detail'?[1536,1024]:url.searchParams.get('size')==='square'?[1024,1024]:[512,341];
   res.setHeader('Content-Type','image/svg+xml');res.end('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"></svg>');return;
  }
  if(path==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(!/^\/[a-z0-9.-]+\.(mjs|css)$/.test(path)){res.writeHead(404).end();return;}
  res.setHeader('Content-Type',path.endsWith('.css')?'text/css':'text/javascript');
  createReadStream(new URL('../build'+path,import.meta.url)).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 for(const width of [900,500]){
  const {stdout}=await promisify(execFile)(process.env.CHROME_BIN,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking',
   '--no-first-run','--user-data-dir='+profile,'--window-size='+width+',800','--virtual-time-budget=5000','--dump-dom',
   'http://127.0.0.1:'+server.address().port+'/'],{timeout:30000,maxBuffer:1024*1024});
  assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
 }
});
