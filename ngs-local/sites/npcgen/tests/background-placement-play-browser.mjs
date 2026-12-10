import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

test('each prop defaults to 0 through PNG height and test play never writes the layout',
 {skip:!process.env.CHROME_BIN},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'depth-band-test-'));t.after(()=>rm(profile,{force:true,recursive:true}));
 const html=`<!doctype html><meta charset="utf-8"><p id="result">pending</p><script type="module">
 import {openBackgroundPlacementDialog} from '/background-layer-placement-ui.mjs';
 const canvas=document.createElement('canvas');canvas.width=64;canvas.height=80;
 const ctx=canvas.getContext('2d');ctx.fillStyle='#36f';ctx.fillRect(2,3,60,70);
 const image=canvas.toDataURL(),dense=document.createElement('canvas');dense.width=128;dense.height=160;
 const denseCtx=dense.getContext('2d');denseCtx.imageSmoothingEnabled=false;denseCtx.drawImage(canvas,0,0,128,160);
 const denseImage=dense.toDataURL(),ref='background.layers.'+'a'.repeat(64);
 const ids=['sky','distant-scenery','whole-ground','scene-props','left-foreground-props','right-foreground-props'];
 const files=ids.map((id,i)=>({id,sha256:String(i+1).repeat(64),width:i===3?128:64,height:i===3?160:80,bytes:200}));
 const content={canvas:{width:2560,height:1440},assets:files.map((a,i)=>({id:a.id,sha256:a.sha256,
  sourceBundleId:ref,x:120+i*150,y:280,scale:100,visible:true}))};
 const owners=new AbortController();
 let writes=[];
 const set={id:ref,depthGroup:'detail-prop-sheet',assets:files.slice(0,2),placementAssets:files.slice(2),placement:{content}};
 const out=document.getElementById('result');
 const pick=text=>[...document.querySelectorAll('button')].find(b=>b.textContent===text||b.getAttribute('aria-label')===text);
 const field=s=>[...document.querySelectorAll('label')].find(x=>x.textContent.trim()===s)?.querySelector('input');
 const check=(x,m)=>{if(!x)throw Error(m);};
 try{
  let opened3D=0;
  openBackgroundPlacementDialog({set,open3D:async()=>{opened3D++;},assetUrl:sha=>sha===files[3].sha256?denseImage:image,signal:owners.signal,save:async p=>{writes.push(p);return {confirmed:true};}});
  for(let n=0;n<100&&!pick('집·언덕 등 주요 프랍');n++)await new Promise(r=>setTimeout(r,10));
  check(document.querySelectorAll('.background-placement-layer-list li img').length===6,'preview list missing');
  check(pick('닫기').closest('header')&&pick('배치 메타 저장').closest('header'),'header icons are missing');
  check(!pick('합성 PNG 다운로드')&&!document.querySelector('dialog').textContent.includes('드래그하세요'),'obsolete assembly UI remains');
  pick('집·언덕 등 주요 프랍').click();
  const eye=pick('레이어 표시');check(eye.closest('.background-placement-fixed')&&eye.querySelector('svg'),'fixed eye is missing');
  check(eye.getAttribute('aria-pressed')==='true','selected layer is not visible');eye.click();
  check(eye.getAttribute('aria-pressed')==='false','eye did not hide the selected layer');eye.click();
  check(field('중심 X').value==='-646'&&field('중심 Y').value==='-360','image center is not relative to the canvas center');
  field('크기 (%)').value='150';field('크기 (%)').dispatchEvent(new Event('change',{bubbles:true}));
  check(field('중심 X').value==='-646'&&field('중심 Y').value==='-360','resize did not preserve the center');
  field('중심 X').value='0';field('중심 X').dispatchEvent(new Event('change',{bubbles:true}));
  check(field('중심 X').value==='0'&&field('중심 Y').value==='-360','zero X did not center the layer');

  check(field('이 프랍에만 적용').closest('[hidden]')&&pick('플레이 테스트').hidden,'2D settings leaked into common step');
  check(pick('2. 3D 설정').disabled,'spatial editor opened against an unsaved base');
  pick('2. 2D 설정').click();
  check(field('중심 X').closest('[hidden]')&&!field('이 프랍에만 적용').closest('[hidden]'),'step did not separate placement from 2D settings');
  check(!field('이 프랍에만 적용').checked,'a prop was enabled by default');
  check(field('시작 높이').value==='0'&&field('끝 높이').value==='160','wrong default heights');
  field('이 프랍에만 적용').click();
  field('시작 높이').value='12';field('시작 높이').dispatchEvent(new Event('change',{bubbles:true}));
  const overlay=document.querySelector('dialog canvas').getContext('2d'), rectangles=[], lines=[];
  const strokeRect=overlay.strokeRect.bind(overlay), lineTo=overlay.lineTo.bind(overlay);
  overlay.strokeRect=(...args)=>{rectangles.push(args);return strokeRect(...args);};
  overlay.lineTo=(...args)=>{lines.push(args);return lineTo(...args);};
  field('충돌 왼쪽(px)').value='20';
  field('충돌 왼쪽(px)').dispatchEvent(new Event('change',{bubbles:true}));
  check(JSON.stringify(rectangles)===JSON.stringify([[1214,240,162,222]]),'guide does not match the selected collision rectangle');
  check(lines.length===0,'separate guide line extends outside the rectangle');
  field('충돌 회전 (°)').value='35';field('충돌 회전 (°)').dispatchEvent(new Event('change',{bubbles:true}));
  check(lines.length===3&&rectangles.length===1,'collider did not redraw as one rotated rectangle');
  pick('왼쪽 돌·식생').click();
  check(!field('이 프랍에만 적용').checked,'first prop toggled a neighbor');
  const board=document.querySelector('dialog canvas'), box=board.getBoundingClientRect();
  board.setPointerCapture=()=>{};
  function dragArea(kind,id,offset){
   pick(kind+' 추가').click();
   for(const [type,x,y] of [['pointerdown',.15,.15],['pointermove',.22,.22],['pointerup',.22,.22]])
    board.dispatchEvent(new PointerEvent(type,{pointerId:id,button:0,clientX:box.left+(x+offset)*box.width,clientY:box.top+y*box.height,bubbles:true}));
  }
  dragArea('Extra',11,0);dragArea('Clearance',12,.1);
  dragArea('왼쪽 언덕',21,.19);dragArea('오른쪽 언덕',22,.28);
  check(pick('왼쪽 언덕 1 삭제')&&pick('오른쪽 언덕 1 삭제'),'hill edits not shown');

  check(pick('Clearance 1 삭제')&&pick('Extra 1 삭제'),'added map areas are not visible');
  pick('Extra 1').click();
  const areaField=name=>document.querySelector('input[aria-label="Extra 1 '+name+'"]');
  const adjust=(name,value)=>{const input=areaField(name);input.value=String(value);input.dispatchEvent(new Event('change',{bubbles:true}));};
  adjust('각도 °',35);adjust('가로',330);adjust('중심 X',-600);
  check(areaField('각도 °').value==='35'&&areaField('가로').value==='330'&&Math.abs(Number(areaField('중심 X').value)+600)<1,
    'map area rotate/resize/move controls are not retained');
  const mouse=(type,x,y)=>{
   const bounds=board.getBoundingClientRect();
   board.dispatchEvent(new PointerEvent(type,{pointerId:19,button:0,
    clientX:bounds.left+x/2560*bounds.width,clientY:bounds.top+y/1440*bounds.height,bubbles:true}));
  };
  const cy=Number(areaField('중심 Y').value)+720;
  mouse('pointerdown',680,cy);mouse('pointermove',742,cy);mouse('pointerup',742,cy);
  check(Math.abs(Number(areaField('중심 X').value)+538)<=2,'drag did not move the selected region');
  const sample=(x,y)=>[...board.getContext('2d').getImageData(x,y,1,1).data].join(',');
  const inHole=sample(742,Math.round(cy)),inExtra=sample(635,Math.round(cy-75));
  pick('충돌 영역 표시').click();
  check(pick('충돌 영역 표시').getAttribute('aria-pressed')==='false','map area toggle failed');
  check(sample(742,Math.round(cy))===inHole&&sample(635,Math.round(cy-75))!==inExtra,
    'effective collision overlay did not subtract the clearance');
  const guideLabels=[];
  const fillText=overlay.fillText.bind(overlay);
  overlay.fillText=(label,...args)=>{guideLabels.push(label);return fillText(label,...args);};
  const changePerspective=(name,value)=>{
   const input=document.querySelector('input[aria-label="'+name+'"]');
   input.value=String(value);input.dispatchEvent(new Event('input',{bubbles:true}));
  };
  field('높이에 따른 크기 사용').click();
  changePerspective('끝 높이 (px)',700);changePerspective('끝 배율 (%)',50);
  check(lines.some(([x,y])=>x===2560&&y===740),'end guide does not use bottom-origin height');
  check(lines.some(([x,y])=>x===2560&&y===1438),'start guide is not visible at the bottom edge');
  check(guideLabels.includes('원근 시작 · 0 px · 100%')&&guideLabels.includes('원근 끝 · 700 px · 50%'),'guides do not label levels and scales');
  guideLabels.length=0;
  pick('플레이 테스트').click();
  check(!guideLabels.some(label=>label.startsWith('원근 ')),'editor guides were painted during play');
  check(pick('플레이 종료')&&pick('배치 메타 저장').disabled,'play mode remains editable');
  document.querySelector('dialog canvas').dispatchEvent(new KeyboardEvent('keydown',{key:'d',bubbles:true}));
  check(writes.length===0,'entered play and unexpectedly wrote the source');
  document.querySelector('dialog').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  check(pick('플레이 테스트'),'cannot leave play');
  pick('배치 메타 저장').click();
  await new Promise(r=>setTimeout(r,0));
  check(writes.length===1&&writes[0].assets[3].heightBand?.start===12&&writes[0].assets[3].heightBand?.end===160&&writes[0].assets[3].heightBand?.angle===35&&!writes[0].assets[4].heightBand,'saved band leaked or was lost');
  check(writes[0].assets[3].x===1184&&writes[0].assets[3].y===240&&writes[0].assets[3].scale===150,
    'centered transform not saved');
  check(writes[0].collisionOverrides.extra.length===1&&writes[0].collisionOverrides.extra[0].angle===35&&writes[0].collisionOverrides.extra[0].width===330&&writes[0].collisionOverrides.clearances.length===1,'map collision did not save');
  check(writes[0].actorPerspective.end.height===700&&writes[0].actorPerspective.end.scale===50,'guide inputs not in save');
  check(writes[0].hillZones.left.length===1&&writes[0].hillZones.right.length===1,'hill edit was not saved');
  check(!pick('2. 3D 설정').disabled,'3D step stayed locked after save');
  pick('2. 3D 설정').click();await Promise.resolve();
  check(opened3D===1,'3D step did not open its own editor');
  owners.abort();out.textContent='PASS';
 }catch(e){out.textContent=e.message;}
 </script>`;
 const server=createServer(async (req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/'){res.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end(html);return;}
  if(!/^\/[a-z0-9.-]+\.mjs$/.test(path)){res.writeHead(404).end();return;}
  try{const b=await readFile(new URL('../build'+path,import.meta.url));res.writeHead(200,{'content-type':'text/javascript'}).end(b);}
  catch{res.writeHead(404).end();}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const {stdout}=await promisify(execFile)(process.env.CHROME_BIN,['--headless','--no-sandbox','--disable-gpu',
 '--disable-background-networking','--no-first-run','--user-data-dir='+profile,'--virtual-time-budget=5000','--dump-dom',
 'http://127.0.0.1:'+server.address().port+'/'],{timeout:30000,maxBuffer:1024*1024});
 assert.equal(stdout.match(/<p id="result">([^<]*)<\/p>/)?.[1],'PASS');
});
