import test from 'node:test';
import {createServer} from 'node:http';
import {accessSync,createReadStream} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {verifyChromeFixture} from './chrome-ready-fixture.mjs';

const browser=process.env.CHROME_BIN;
const available=()=>{try{accessSync(browser);return true;}catch{return false;}};
test('NPC aspect-preserving details, native popup, variant create and pinned delete, and center portrait picker',{skip:!available()},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'npc-image-authoring-'));
 t.after(()=>rm(profile,{recursive:true,force:true,maxRetries:4}));
 const html=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/local-project-page.css">
 <main id="owner" style="max-width:600px"><section id="original"></section><section id="variants"></section></main><p id="result">pending</p>
 <script type="module">
 import {renderNpcDesignOriginal,renderNpcDesignVariants,npcImageDesignButton,npcPortraitSourceRows,npcRepresentativeSelectButton} from '/npc-image-design-ui.mjs';
 const at=s=>document.querySelector(s),h=n=>n.repeat(64);
 const assert=(v,m)=>{if(!v)throw Error(m);};
 const until=async predicate=>{for(let i=0;i<300;i++){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,10));}throw Error('fixture timeout');};
 const signal=new AbortController().signal,owner=at('#owner'),intakes=new Map(),sent=[],deleted=[];
 const submit=async command=>{
  sent.push(command);
  return new Response(JSON.stringify({queueId:'ngs.local.11111111-1111-4111-8111-111111111111',status:'queued'}),{status:202});
 };
 const npcId='npc.fixture',original={id:'original',name:'기존 대표 포트레이트 원본',sha256:h('0'),url:'/fixture-wide.svg',legacy:true};
 const cut={id:'cutout-'+h('1'),name:'배경 제거',locked:true,sha256:h('1'),source:{id:'original',sha256:h('0')},url:'/fixture.gif'};
 const parent={id:'variant-'+h('2'),name:'부모 변형',sha256:h('2'),source:{id:cut.id,sha256:cut.sha256},url:'/fixture.gif'};
 const leaf={id:'variant-'+h('3'),name:'마지막 변형',sha256:h('3'),source:{id:parent.id,sha256:parent.sha256},url:'/fixture-tall.svg'};
 const named='named-portrait/old-center';
 const media=(id,npc=npcId)=>'/api/npc-workspace?'+new URLSearchParams({npcId:npc,media:id,sha256:h('4')});
 const data={npc:{id:npcId},design:{original,variants:[cut,parent,leaf]},portraits:[
  {id:named,label:'기존 초상',referenceType:'portrait',direction:'center',url:media(named)},
  {id:'portrait/idle/pixel',referenceType:'pixel',url:media('portrait/idle/pixel')},
  {id:'named-portrait/other',referenceType:'portrait',url:media('named-portrait/other','npc.other')},
 ]};
 const fabric={propId:'fabric',title:'천',revision:1,sha256:h('5')};
 const table={propId:'table',title:'매대',revision:1,sha256:h('6')};
 const wrap={propId:'fabric-wrap',title:'속싸개',revision:2,sha256:h('7'),sourceProp:{propId:fabric.propId}};
 const stand={propId:'table-stand',title:'진열대',revision:1,sha256:h('8'),sourceProp:{propId:table.propId}};
 const readPropReference=async(params)=>{
  if(!params.propId)return {props:[fabric,table,wrap,stand]};
  const row=[wrap,stand].find(x=>x.propId===params.propId);
  assert(row.revision===Number(params.revision)&&row.sha256===params.sha256,'request lost immutable pin');
  const {revision,sha256}=row;
  return {prop:{...row,source:{revision,sha256},media:{detail:{mediaType:'image/png',url:'/api/prop-workspace?'+new URLSearchParams({...params,projectId:'binari',asset:h('9')})}}}};
 };
 const config={owner,submit,intakes,signal,npcId,variants:data.design.variants,readPropReference};
 const fitted=async host=>{
  const img=at(host+' .npc-portrait-art img');
  await until(()=>img.naturalWidth>0);
  const {width,height}=img.getBoundingClientRect(),frame=img.closest('figure').getBoundingClientRect();
  assert(width<=frame.width&&height<=window.innerHeight*.65+1,host+' preview does not fit its pane and viewport');
  assert(Math.abs(height-width*img.naturalHeight/img.naturalWidth)<1,host+' preview lost its intrinsic aspect ratio');
 };
 const native=async host=>{
  at(host+' .npc-media-enlarge-trigger').click();
  const modal=at('dialog[open]'),large=modal.querySelector('img');
  await until(()=>large.naturalWidth!==0);
  const {width,height}=large.getBoundingClientRect();
  assert(width===large.naturalWidth&&height===large.naturalHeight,host+' popup is not at native size');
  modal.querySelector('button').click();await until(()=>!at('dialog[open]'));
 };
 try{
  renderNpcDesignOriginal(data,at('#original'));
  const size=at('#original .prop-preview-dimensions');
  await until(()=>size.textContent==='1200 × 500 px');
  assert(!at('#original').textContent.includes('기존 대표'),'original label was not removed');
  await fitted('#original');
  await native('#original');
  renderNpcDesignVariants(data,at('#variants'),{signal,
   makeAction:preferred=>npcImageDesignButton({...config,kind:'variant',preferred}),
   deleteVariant:async row=>deleted.push(row)});
  [...at('#variants').querySelectorAll('a')].find(x=>x.textContent==='마지막 변형').click();
  await fitted('#variants');
  await native('#variants');
  at('#variants [aria-label="변형 이미지 생성"]').click();
  let dialog=at('dialog[open]');
  assert(dialog.querySelector('select').required&&dialog.querySelector('select').value===leaf.id,'selected variant was not the exact reference');
  assert(dialog.querySelector('textarea').required,'intent not required');
  dialog.querySelector('textarea').value='다른 옷';
  dialog.querySelector('form').requestSubmit();
  await until(()=>sent.length===1);
  assert(sent[0].requestType==='npc.design.generate'&&sent[0].payload.source.sha256===leaf.sha256,'variant did not submit an exact official pin');
  await until(()=>dialog.querySelector('form > [role=status]').textContent.includes('정식 생성 요청을 접수했어요'));
  dialog.querySelectorAll('button')[1].click();await until(()=>!at('dialog[open]'));
  assert(!Object.hasOwn(sent[0].payload,'propReference'),'empty selection is not optional');
  at('#variants [aria-label="변형 이미지 생성"]').click();
  dialog=at('dialog[open]');
  const family=dialog.querySelector('[name=propReferenceFamily]'),variant=dialog.querySelector('[name=propReferenceVariant]');
  await until(()=>family.options.length===3);
  assert(variant.disabled,'variant enabled before root choice');
  family.value=fabric.propId;family.dispatchEvent(new Event('change'));
  assert([...variant.options].map(x=>x.value).join(',')===',fabric-wrap','picker escaped its chosen prop family');
  variant.value=wrap.propId;variant.dispatchEvent(new Event('change'));
  assert(dialog.querySelector('button[type=submit]').disabled,'unresolved pin was submittable');
  await until(()=>!dialog.querySelector('img').hidden);
  dialog.querySelector('textarea').value='아이를 안은 모습';
  dialog.querySelector('form').requestSubmit();
  await until(()=>sent.length===2);
  assert(sent[1].payload.intent==='아이를 안은 모습','prop choice modified user intent');
  assert(JSON.stringify(sent[1].payload.propReference)===JSON.stringify({propId:wrap.propId,revision:2,sha256:h('7'),imageSha256:h('9')}),'exact prop reference did not cross submission');
  await until(()=>dialog.querySelector('[role=status]:last-child').textContent.includes('정식 생성 요청을 접수했어요'));
  dialog.querySelectorAll('button')[1].click();await until(()=>!at('dialog[open]'));
  at('#variants .catalog-roster-edit-trigger').click();
  assert(at('[aria-label="배경 제거 선택"]').disabled&&!at('[aria-label="부모 변형 선택"]').disabled,'locked baseline must be protected but a historically referenced variant must be independently deletable');
  at('[aria-label="부모 변형 선택"]').click();
  at('#variants .prop-animation-delete').click();
  at('dialog[open] .prop-animation-delete').click();
  await until(()=>deleted.length===1&&!at('dialog[open]'));
  assert(deleted[0].id===parent.id&&deleted[0].sha256===parent.sha256&&deleted[0].npcId===npcId,'delete lost exact pin or owner');
  const portraitRows=npcPortraitSourceRows(data);
  assert(portraitRows.length===1&&portraitRows[0].id===named,'portrait picker included processed or cross-owner assets');
  const portrait=npcImageDesignButton({...config,kind:'portrait',portraits:portraitRows});
  owner.append(portrait.button);portrait.button.click();
  dialog=at('dialog[open]');
  assert(!dialog.querySelector('[name=propReferenceFamily]'),'prop picker leaked into portraits');
  assert([...dialog.querySelectorAll('optgroup')].map(x=>x.label).join('/')==='변형 이미지/포트레이트','missing reference category');
  dialog.querySelector('select').value=named;dialog.querySelector('textarea').value='차분하게';
  const name=dialog.querySelector('[name=name]');
  assert(name?.required&&name.labels[0].textContent==='포트레이트 이름','portrait needs accessible required display name');
  dialog.querySelector('form').requestSubmit();
  assert(sent.length===2,'blank portrait name must not enqueue');
  name.value='   ';dialog.querySelector('form').requestSubmit();
  assert(sent.length===2&&dialog.querySelector('[role=status]').textContent.includes('한 줄'),'spaces are not a portrait name');
  name.value='  연주 · 걱정  ';
  dialog.querySelector('form').requestSubmit();
  await until(()=>sent.length===3);
  assert(sent[2].payload.kind==='portrait'&&sent[2].payload.source.id===named&&sent[2].payload.intent==='차분하게'&&sent[2].payload.name==='연주 · 걱정','named center source or request was not submitted');
  await until(()=>dialog.querySelector('form > [role=status]').textContent.includes('정식 생성 요청을 접수했어요'));
  dialog.querySelectorAll('button')[1].click();await until(()=>!at('dialog[open]'));
  const promotion=npcRepresentativeSelectButton({...config,row:{id:'named-portrait/design-'+'a'.repeat(40),name:'후보',sha256:h('4')}});
  owner.append(promotion);
  promotion.querySelector('button').click();
  assert(sent.length===3,'viewing or opening confirmation must not designate');
  dialog=at('dialog[open]');
  dialog.querySelector('button').click();
  await until(()=>sent.length===4&&!at('dialog[open]'));
  assert(sent[3].requestType==='npc.design.generate'&&sent[3].payload.kind==='representative'&&
   sent[3].payload.source.id==='named-portrait/design-'+'a'.repeat(40)&&sent[3].payload.source.sha256===h('4'),
   'representative selection must be an exact pin');
  at('#result').textContent='PASS';
 }catch(e){at('#result').textContent=e.stack??e.message;}
 </script>`;
 const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(url.pathname==='/fixture-wide.svg'||url.pathname==='/fixture-tall.svg'){
   const [width,height]=url.pathname==='/fixture-wide.svg'?[1200,500]:[480,1200];
   res.setHeader('Content-Type','image/svg+xml');
   res.end('<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'"><rect width="100%" height="100%" fill="green"/></svg>');return;
  }
  if(url.pathname==='/fixture.gif'){res.setHeader('Content-Type','image/gif');res.end(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64'));return;}
  if(!/^\/[a-z0-9-]+\.(mjs|css)$/.test(url.pathname)){res.writeHead(404).end();return;}
  res.setHeader('Content-Type',url.pathname.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8');
  createReadStream(new URL('../build'+url.pathname,import.meta.url)).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 await verifyChromeFixture(t,{browser,profile,url:'http://127.0.0.1:'+server.address().port+'/',selector:'#result'});
});
