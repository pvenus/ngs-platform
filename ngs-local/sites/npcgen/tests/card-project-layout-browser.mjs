import test from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'node:http';import {accessSync,readFileSync,mkdtempSync,rmSync,mkdirSync,writeFileSync,realpathSync} from 'node:fs';
import {join,dirname} from 'node:path';import {tmpdir} from 'node:os';import {fileURLToPath} from 'node:url';import {randomUUID,createHash} from 'node:crypto';
import {crc32,deflateSync} from 'node:zlib';
import {verifyChromeFixture} from './chrome-ready-fixture.mjs';import {CardStore} from '../build/card-project-store.mjs';import {createCardProjectFeature} from '../build/card-project-feature.mjs';
const chrome=process.env.CHROME_BIN;function available(){try{accessSync(chrome);return true}catch{return false}}
const build=join(dirname(fileURLToPath(import.meta.url)),'../build');
function fixturePng(frame=false){
 const w=32,h=48,header=Buffer.alloc(13);header.writeUInt32BE(w,0);header.writeUInt32BE(h,4);header[8]=8;header[9]=6;
 const raw=Buffer.alloc((w*4+1)*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*(w*4+1)+1+x*4;raw[i]=80;raw[i+1]=140;raw[i+2]=200;raw[i+3]=frame&&x>=4&&x<28&&y>=6&&y<42?0:255;}
 const chunk=(name,bytes)=>{const payload=Buffer.concat([Buffer.from(name),bytes]),length=Buffer.alloc(4),crc=Buffer.alloc(4);length.writeUInt32BE(bytes.length);crc.writeUInt32BE(crc32(payload));return Buffer.concat([length,payload,crc])};
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
test('card project real entry shares Binari concept forms, registered request transport, card variants and deck detail references',{skip:!available()},async t=>{
 const root=mkdtempSync(join(realpathSync(tmpdir()),'ngs-card-layout-')),data=join(root,'card-company');mkdirSync(data,{mode:0o700});
 writeFileSync(join(data,'project.json'),JSON.stringify({id:'card-company',profile:'card-company',name:'DECK//HACK (가칭)',categories:['concept','character','frame']}),{mode:0o600});
 const store=new CardStore(data),original=store.concept({title:'세계관',markdown:'# 세계관\n픽셀 복원'}),character=store.importAsset({kind:'character',title:'원본 캐릭터'},fixturePng()),frame=store.importAsset({kind:'frame',title:'픽셀 프레임'},fixturePng(true)),card=store.importAsset({kind:'card',title:'원본 카드'},fixturePng());
 for(let n=0;n<26;n++)store.concept({title:'자료 '+n,markdown:'본문 '+n});store.db.close();
 const feature=await createCardProjectFeature({root:data});
 const fixtureStore=new CardStore(data);
 const html=readFileSync(join(build,'local-project-page.html'),'utf8').replace('</body>',`<p id="qa-result">pending</p><script type="module" src="/fixture-test.mjs"></script></body>`);
 const script=`
 const get=id=>document.getElementById(id),find=(s,r=document)=>r.querySelector(s),check=(v,m)=>{if(!v)throw Error(m)},wait=async(f,m)=>{for(let i=0;i<100;i++){if(f())return;await new Promise(r=>setTimeout(r,30))}throw Error(m)};
 const click=(s,r=document)=>{const x=find(s,r);check(x,s);x.click()};
 const refreshUntil=async(f,m)=>{for(let i=0;i<30;i++){if(f())return;await new Promise(r=>setTimeout(r,100));const b=find('[aria-label="목록 새로고침"]');if(b&&!b.disabled)b.click()}throw Error(m)};
 try{
  await wait(()=>find('#workspace-items .npc-roster-entry'),'card roster missing');
  check(!get('concept-category-tools').textContent.includes('작업 내역'),'no private concept job UI');
  check(get('workspace-title').textContent==='DECK//HACK (가칭)','project metadata');
  check(get('project-workspace').classList.contains('catalog-roster-workspace')&&!get('workspace-items').closest('aside').hidden,'shared roster missing');
  check([...get('project-category-groups').querySelectorAll('button')].map(b=>b.textContent).join('/')==='문서/이미지','group layout');
  check(get('workspace-items').children.length===25,'page size');click('[aria-label="다음 페이지"]');check(get('workspace-items').children.length===2,'second page');
  const searchBox=find('input[type=search]');searchBox.value='세계관';searchBox.dispatchEvent(new Event('input'));check(get('workspace-items').children.length===1,'search');
  click('#workspace-items a');check(find('#workspace-detail .concept-markdown').textContent.includes('픽셀 복원'),'read-only markdown');
  click('[aria-label="재생성 요청"]');let modal=find('dialog[open]');check(!modal.querySelector('textarea').value,'no manual Markdown editing');
  modal.querySelector('textarea').value='수정 요청';modal.querySelector('form').requestSubmit();
  await wait(()=>modal.textContent.includes('NGS 대기열에 저장했습니다'),'formal concept receipt');click('[aria-label="닫기"]',modal);
  click('[aria-label="마스터 컨셉 추가"]');modal=find('dialog[open]');modal.querySelector('input').value='신규 컨셉';modal.querySelector('textarea').value='새 기준';modal.querySelector('form').requestSubmit();
  await wait(()=>modal.textContent.includes('NGS 대기열에 저장했습니다'),'new concept formal receipt');click('[aria-label="닫기"]',modal);
  await refreshUntil(()=>find('#workspace-detail .concept-markdown')?.textContent.includes('수정 요청'),'generated updated source');
  click('[aria-label="이미지"]');check([...get('project-categories').querySelectorAll('a')].map(a=>a.textContent).join('/')==='UI/캐릭터/카드','image group');
  click('#project-categories a[href*="catalogArea=card"]');await wait(()=>get('workspace-items').textContent.includes('원본 카드'),'card list');
  click('#workspace-items a');await wait(()=>find('#workspace-detail img')?.naturalWidth===32,'card original');check(!find('[aria-label="외부 PNG 등록"]'),'no manual card PNG import');
  click('#card-detail-tab-variants');click('#workspace-detail button');modal=find('dialog[open]');check(modal.querySelector('img').alt==='원본 카드','pinned original in variation form');
  let form=modal.querySelector('form');form.querySelector('[name=brief]').value='복원 변형';form.querySelector('[name=conceptId]').value='${original.id}';form.querySelector('[name=count]').value='2';form.requestSubmit();
  await wait(()=>!find('dialog[open]')&&get('workspace-status').textContent.includes('NGS 대기열에 저장했습니다'),'variant receipt');check(find('#card-detail-tab-variants[aria-selected=true]')&&!find('#card-detail-tab-jobs'),'stay in variant tab');
  click('#project-categories a[href*="catalogArea=character"]');await wait(()=>get('workspace-items').textContent.includes('원본 캐릭터'),'character list');
  click('#workspace-items a');await wait(()=>find('#workspace-detail img')?.naturalWidth===32,'character image');check(!find('#card-detail-tab-jobs'),'no character job tab');check(!find('[aria-label="외부 PNG 등록"]'),'no manual character PNG import');click('#card-detail-tab-preview');
  find('[name=art]').value='${character.id}';find('[name=art]').dispatchEvent(new Event('change'));find('[name=frame]').value='${frame.id}';find('[name=frame]').dispatchEvent(new Event('change'));
  await wait(()=>[...document.querySelectorAll('.card-company-preview img')].length===2&&[...document.querySelectorAll('.card-company-preview img')].every(i=>i.naturalWidth===32),'combined PNG');
  click('#project-categories a[href*="catalogArea=frame"]');await wait(()=>get('workspace-items').textContent.includes('픽셀 프레임'),'frame list');click('#workspace-items a');check(!find('#card-detail-tab-jobs'),'no frame job tab');check(!find('[aria-label="외부 PNG 등록"]'),'no manual UI PNG import');
  click('[aria-label="문서"]');click('#project-categories a[href*="catalogArea=deck"]');await wait(()=>find('[aria-label="덱 생성 요청"]')&&!find('[aria-label="덱 생성 요청"]').disabled,'deck category');
  click('[aria-label="덱 생성 요청"]');form=find('dialog[open] form');form.querySelector('[name=title]').value='의뢰 덱';form.querySelector('[name=brief]').value='덱 기획';form.querySelector('[name=conceptId]').value='${original.id}';form.querySelector('.story-character-picker-list input[type=checkbox]').click();form.requestSubmit();
  await wait(()=>!find('dialog[open]'),'deck accepted');await refreshUntil(()=>get('workspace-items').textContent.includes('의뢰 덱'),'deck document');
  click('#workspace-items a');check(get('workspace-detail').textContent.includes('덱 기획'),'deck overview');check(!find('#card-detail-tab-jobs')&&!find('#workspace-detail img'),'only document in overview');check(find('[data-catalog-tab-row=main]').textContent==='덱 기획세부 카드 정보','main tab row');check(find('[data-catalog-tab-row=references]').textContent==='카드','references row');click('#card-detail-tab-references');await wait(()=>find('#workspace-detail img')?.naturalWidth===32,'pinned card reference');
  click('#card-detail-tab-details');click('#workspace-detail button');form=find('dialog[open] form');form.querySelector('[name=title]').value='세부 카드';form.querySelector('[name=brief]').value='카드 설명';form.querySelector('[name=conceptId]').value='${original.id}';form.querySelector('.story-character-picker-list input[type=checkbox]').click();form.requestSubmit();
  await wait(()=>!find('dialog[open]')&&find('#card-detail-tab-details[aria-selected=true]'),'detail registration stays on document tab');
  await refreshUntil(()=>find('#workspace-detail li a')?.textContent.includes('세부 카드'),'detail completed');click('#workspace-detail li a');check(get('workspace-detail').textContent.includes('카드 설명')&&!find('#workspace-detail img'),'detail Markdown only');click('#card-detail-tab-references');await wait(()=>find('#workspace-detail img')?.naturalWidth===32,'references after detail');check(get('workspace-detail').textContent.includes('세부 카드'),'detail reference owner');
  get('qa-result').textContent='PASS';
 }catch(e){get('qa-result').textContent=e.stack||String(e);}
 `;
 const server=createServer(async(req,res)=>{
  try{
   const u=new URL(req.url,'http://localhost');
   if(u.pathname==='/'){res.setHeader('Content-Type','text/html;charset=utf-8');return res.end(html);}
   if(u.pathname==='/fixture-test.mjs'){res.setHeader('Content-Type','text/javascript');return res.end(script);}
   const json=v=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(v))};
   if(u.pathname==='/__npcgen_session')return json({state:'authenticated',csrfToken:'fixture-only',contextId:'fixture-only'});
   if(u.pathname==='/api/project-folders')return json({projects:[feature.profile]});
   if(u.pathname==='/api/card-company/state')return json(feature.state());
   if(u.pathname.startsWith('/api/card-company/image/')){res.setHeader('Content-Type','image/png');return res.end(feature.image(u.pathname.split('/').at(-1)));}
   if(req.method==='POST'&&u.pathname==='/api/requests'){
    const chunks=[];for await(const c of req)chunks.push(c);assert.equal(req.headers['x-npcgen-csrf'],'fixture-only');res.statusCode=202;
    // UI-only fixture: queue receipt, then emulate asynchronous readback
    // independently of the production dispatcher (tested with isolated RS).
    const c=feature.preflight(JSON.parse(Buffer.concat(chunks))),queueId='ngs.local.'+randomUUID();
    const oid='request.official.'+createHash('sha256').update(queueId).digest('hex');
    const p=c.payload,doc=c.requestType==='concept.category.workflow'||['deck','detail'].includes(p.kind);
    for(let i=1;i<=(p.count??1);i++){
     const row={official_request_id:oid,task_id:'workflow.task.'+createHash('sha256').update(oid+':'+i).digest('hex'),payload:JSON.stringify(p),payload_sha256:createHash('sha256').update(JSON.stringify(p)).digest('hex'),request_type:c.requestType,task_input:JSON.stringify({ordinal:i,total:p.count??1})};
     const job=fixtureStore.prepareOfficialTask(row);
     if(doc){const running=fixtureStore.startOfficialTask(job);fixtureStore.publish(running,'# '+p.title+'\n'+(running.input.brief||'생성 본문'));}
    }
    return json({queueId,status:'queued'});
   }
   if(/^\/[\w.-]+\.(mjs|js|css)$/.test(u.pathname)){res.setHeader('Content-Type',u.pathname.endsWith('.css')?'text/css':'text/javascript');return res.end(readFileSync(join(build,u.pathname.slice(1))));}
   res.statusCode=404;res.end();
  }catch(e){res.statusCode=500;res.end(JSON.stringify({error:e.message}));}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{await new Promise(r=>server.close(r));feature.close();fixtureStore.db.close();rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100})});
 await verifyChromeFixture(t,{browser:chrome,profile:join(root,'chrome'),url:'http://127.0.0.1:'+server.address().port+'/?projectId=card-company&catalogArea=concept',selector:'#qa-result',chromeArgs:['--disable-gpu']});
 const result=feature.state();assert.equal(result.records.find(r=>r.id===original.id).revision,2);assert.equal(result.records.filter(r=>r.kind==='deck').length,1);assert.equal(result.records.filter(r=>r.kind==='detail').length,1);assert.ok(fixtureStore.state().jobs.filter(j=>j.kind==='variant').every(j=>j.status==='queued'&&j.parentId===card.id));
});
