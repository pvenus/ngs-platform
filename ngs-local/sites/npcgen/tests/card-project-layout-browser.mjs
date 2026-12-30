import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {accessSync,readFileSync,mkdtempSync,rmSync,mkdirSync,writeFileSync,realpathSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {crc32,deflateSync} from 'node:zlib';
import {verifyChromeFixture} from './chrome-ready-fixture.mjs';
import {createCardProjectFeature} from '../build/card-project-feature.mjs';
const chrome=process.env.CHROME_BIN;
function available(){try{accessSync(chrome);return true;}catch{return false;}}
const build=join(dirname(fileURLToPath(import.meta.url)),'../build');
function fixturePng(frame=false){
 const w=32,h=48,header=Buffer.alloc(13);header.writeUInt32BE(w,0);header.writeUInt32BE(h,4);header[8]=8;header[9]=6;
 const raw=Buffer.alloc((w*4+1)*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*(w*4+1)+1+x*4;raw[i]=80;raw[i+1]=140;raw[i+2]=200;raw[i+3]=frame&&x>=4&&x<28&&y>=6&&y<42?0:255;}
 const chunk=(name,bytes)=>{const payload=Buffer.concat([Buffer.from(name),bytes]),length=Buffer.alloc(4),crc=Buffer.alloc(4);length.writeUInt32BE(bytes.length);crc.writeUInt32BE(crc32(payload));return Buffer.concat([length,payload,crc]);};
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
test('card project uses the real NGS entry point, grouped navigation, shared roster, revision-safe detail and image forms',{skip:!available()},async t=>{
 const root=mkdtempSync(join(realpathSync(tmpdir()),'ngs-card-layout-')),data=join(root,'card-company');mkdirSync(data,{mode:0o700});
 writeFileSync(join(data,'project.json'),JSON.stringify({id:'card-company',profile:'card-company',name:'DECK//HACK (가칭)',categories:['concept','character','frame']}),{mode:0o600});
 const feature=await createCardProjectFeature({root:data});
 const original=feature.mutate('concept',{title:'세계관',markdown:'# 세계관\n픽셀 복원'});
 const character=feature.mutate('import',{kind:'character',title:'원본 캐릭터',base64:fixturePng().toString('base64')});
 const frame=feature.mutate('import',{kind:'frame',title:'픽셀 프레임',base64:fixturePng(true).toString('base64')});
 for(let n=0;n<26;n++)feature.mutate('concept',{title:'자료 '+n,markdown:'본문 '+n});
 const html=readFileSync(join(build,'local-project-page.html'),'utf8').replace('</body>',`<p id="qa-result">pending</p><script type="module" src="/fixture-test.mjs"></script></body>`);
 const script=`
 const get=id=>document.getElementById(id),find=(s,r=document)=>r.querySelector(s),check=(v,m)=>{if(!v)throw Error(m)},wait=async(f,m)=>{for(let i=0;i<120;i++){if(f())return;await new Promise(r=>setTimeout(r,25))}throw Error(m)};
 const click=(s,r=document)=>{const x=find(s,r);check(x,s);x.click()};
 try{
  await wait(()=>find('#workspace-items .npc-roster-entry'),'card roster missing');
  check(get('workspace-title').textContent==='DECK//HACK (가칭)','project metadata');
  check(get('project-workspace').classList.contains('catalog-roster-workspace')&&!get('workspace-items').closest('aside').hidden,'shared roster missing');
  check([...get('project-category-groups').querySelectorAll('button')].map(b=>b.textContent).join('/')==='문서/이미지','group layout');
  check(get('workspace-items').children.length===25,'page size');
  click('[aria-label="다음 페이지"]');check(get('workspace-items').children.length===2,'second page');
  const query=find('input[type=search]');query.value='세계관';query.dispatchEvent(new Event('input'));
  check(get('workspace-items').children.length===1,'search');
  click('#workspace-items a');
  check(find('#workspace-detail .concept-markdown').textContent.includes('픽셀 복원')&&!get('workspace-detail').querySelector('textarea'),'read-only markdown detail');
  click('[aria-label="마스터 컨셉 수정"]');const dialog=find('dialog[open]');
  dialog.querySelector('textarea').value='# 세계관\\n수정 본문';
  dialog.querySelector('form').requestSubmit();
  await wait(()=>!find('dialog[open]')&&get('workspace-detail').textContent.includes('수정 본문'),'revision save');
  check(get('workspace-items').textContent.includes('Rev 2'),'updated revision');
  click('[aria-label="마스터 컨셉 수정"]');let stale=find('dialog[open] form');
  stale.querySelector('textarea').value='덮어쓰기 금지';
  const other=await fetch('/api/card-company/concept',{method:'POST',headers:{'Content-Type':'application/json','X-NPCGen-Csrf':'fixture-only'},body:JSON.stringify({id:'${original.id}',expectedRevision:2,title:'세계관',markdown:'# 다른 수정'})});
  check(other.ok,'external revision fixture');stale.requestSubmit();
  await wait(()=>find('dialog[open] .error')?.textContent.includes('CARD_CONCEPT_REVISION_CONFLICT'),'stale revision guard');
  check(stale.querySelector('textarea').value==='덮어쓰기 금지','stale draft lost');click('dialog[open] button[type=button]');
  click('[aria-label="마스터 컨셉 추가"]');let create=find('dialog[open] form');
  create.querySelector('[name=title]').value='신규 컨셉';create.querySelector('textarea').value='# 새 컨셉';create.requestSubmit();
  await wait(()=>!find('dialog[open]')&&get('workspace-detail').textContent.includes('새 컨셉'),'new concept');
  click('[aria-label="이미지"]');check([...get('project-categories').querySelectorAll('a')].map(a=>a.textContent).join('/')==='UI/캐릭터','image group');
  click('#project-categories a[href*="catalogArea=character"]');
  await wait(()=>find('[aria-label="캐릭터 생성 요청"]')&&find('#card-detail-tab-jobs')&&get('workspace-items').textContent.includes('원본 캐릭터'),'image shared detail tabs');
  click('#workspace-items a');await wait(()=>find('#workspace-detail img')?.naturalWidth===32,'published character image');
  click('[aria-label="캐릭터 생성 요청"]');let form=find('dialog[open] form');form.querySelector('[name=title]').value='픽셀 카드';form.querySelector('[name=brief]').value='픽셀 형식';form.querySelector('[name=count]').value='2';form.requestSubmit();
  await wait(()=>!find('dialog[open]')&&find('#card-detail-tab-jobs[aria-selected="true"]')&&get('workspace-detail').textContent.includes('전체 2건'),'batch route');
  click('[aria-label="외부 PNG 등록"]');check(find('dialog[open] [type=file]').accept==='image/png','PNG form');
  click('dialog[open] button[type=button]');
  click('#card-detail-tab-preview');check(find('.card-company-preview')&&find('[name=art]')&&find('[name=frame]'),'preview');
  find('[name=art]').value='${character.id}';find('[name=art]').dispatchEvent(new Event('change'));find('[name=frame]').value='${frame.id}';find('[name=frame]').dispatchEvent(new Event('change'));await wait(()=>[...document.querySelectorAll('.card-company-preview img')].length===2&&[...document.querySelectorAll('.card-company-preview img')].every(i=>i.naturalWidth===32),'combined two real PNGs');
  click('#project-categories a[href*="catalogArea=frame"]');await wait(()=>find('[aria-label="UI 생성 요청"]')&&find('#card-detail-tab-asset'),'frame category');
  check(!find('input[type=search][aria-label="캐릭터 검색"]'),'stale roster after switch');
  await wait(()=>get('workspace-items').textContent.includes('픽셀 프레임'),'frame list');click('#workspace-items a');await wait(()=>find('#workspace-detail img')?.naturalWidth===32,'published frame image');
  get('qa-result').textContent='PASS';
 }catch(e){get('qa-result').textContent=e.stack||String(e);}
 `;
 const server=createServer(async(req,res)=>{
  try{
   const u=new URL(req.url,'http://localhost');
   if(u.pathname==='/'){res.setHeader('Content-Type','text/html;charset=utf-8');return res.end(html);}
   if(u.pathname==='/fixture-test.mjs'){res.setHeader('Content-Type','text/javascript');return res.end(script);}
   const json=v=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(v))};
   if(u.pathname==='/__npcgen_session')return json({csrfToken:'fixture-only',contextId:'fixture-only'});
   if(u.pathname==='/api/project-folders')return json({projects:[feature.profile]});
   if(u.pathname==='/api/card-company/state')return json(feature.state());
   if(u.pathname.startsWith('/api/card-company/image/')){res.setHeader('Content-Type','image/png');return res.end(feature.image(u.pathname.split('/').at(-1)));}
   if(req.method==='POST'&&u.pathname.startsWith('/api/card-company/')){
    const chunks=[];for await(const c of req)chunks.push(c);
    assert.equal(req.headers['x-npcgen-csrf'],'fixture-only');
    return json(feature.mutate(u.pathname.split('/').at(-1),JSON.parse(Buffer.concat(chunks))));
   }
   if(/^\/[\w.-]+\.(mjs|js|css)$/.test(u.pathname)){
    res.setHeader('Content-Type',u.pathname.endsWith('.css')?'text/css':'text/javascript');return res.end(readFileSync(join(build,u.pathname.slice(1))));
   }
   res.statusCode=404;res.end();
  }catch(e){res.statusCode=500;res.end(JSON.stringify({error:e.message}));}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await new Promise(r=>server.close(r));feature.close();rmSync(root,{recursive:true,force:true})});
 await verifyChromeFixture(t,{browser:chrome,profile:join(root,'chrome'),url:'http://127.0.0.1:'+server.address().port+'/?projectId=card-company&catalogArea=concept',selector:'#qa-result',chromeArgs:['--disable-gpu']});
 const result=feature.state();
 assert.equal(result.records.find(r=>r.id===original.id).revision,3);assert.equal(result.records.find(r=>r.id===original.id).markdown,'# 다른 수정');assert.equal(result.records.length,30);assert.equal(result.jobs.length,2);
 assert.ok(result.jobs.every(j=>j.status==='queued'&&j.input.title==='픽셀 카드'));
});
