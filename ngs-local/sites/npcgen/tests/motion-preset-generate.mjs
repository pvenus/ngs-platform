import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises';
import {realpathSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {motionFbxMaxBytes,motionPresetGenerateCommand,validMotionPresetGenerate} from '../build/motion-preset-generate.mjs';
import {createLocalProjectPageServer} from '../build/local-project-page-server.mjs';
import {createLocalRequestQueueMcp} from '../build/local-request-queue-mcp.mjs';
import {openLocalRequestQueue} from '../build/local-request-queue.mjs';
import {createRSQueueConsumer} from '../build/rs-mcp.mjs';
import {loopbackJsonMCP} from '../build/folder-mcp-loopback.mjs';
import {verifyChromeFixture} from './chrome-ready-fixture.mjs';

const source=Buffer.alloc(motionFbxMaxBytes,0);
Buffer.from('Kaydara FBX Binary  \0\x1a\0').copy(source);
source.writeUInt32LE(7400,23);
const input={projectId:'binari',posePreset:'idle',file:new File([source],'걷기.fbx')};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const listen=async (t,server)=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 return 'http://127.0.0.1:'+server.address().port;
};
const temp=async(t)=>{
 const path=await mkdtemp(join(realpathSync(tmpdir()),'ngs-fbx-ui-'));
 t.after(()=>rm(path,{recursive:true,force:true}));return path;
};

test('binary one-clip command has deterministic retry, label and source hash; non-binary/oversize/incorrect shape are rejected',async()=>{
 const command=await motionPresetGenerateCommand(input);
 assert.equal(command.requestType,'motion-preset.generate');
 assert.equal(command.payload.schemaVersion,'ngs.motion-preset-generate');
 assert.equal(command.payload.label,'걷기');assert.equal(command.payload.fbxSha256,sha(source));
 assert.deepEqual(Buffer.from(command.payload.fbxBase64,'base64'),source);
 assert.equal(command.payload.presetId,'motion-'+sha(source).slice(0,12));
 assert.deepEqual(await motionPresetGenerateCommand(input),command);
 for(const data of [{posePreset:'walk'},{presetId:'../walk'},{foreign:true},{fbxSha256:'wrong'},{fbxBase64:'A'.repeat(36)}])
  assert.equal(validMotionPresetGenerate({...command.payload,...data}),false);
 await assert.rejects(motionPresetGenerateCommand({...input,file:new File([Buffer.alloc(32)],'bad.fbx')}),/바이너리/);
 await assert.rejects(motionPresetGenerateCommand({...input,file:new File([source,Uint8Array.of(1)],'big.fbx')}),/768/);
 await assert.rejects(motionPresetGenerateCommand({...input,file:new File([source],'asset.blend')}),/하나/);
});

test('Local authenticated HTTP -> bounded MCP pages -> chosen RS lane for two FBXs and one normal job',async t=>{
 const root=await temp(t);const queue=openLocalRequestQueue(join(root,'queue.sqlite'));
 const web=await listen(t,createLocalProjectPageServer({root:join(root,'workspace'),requestQueue:queue}));
 const machine=await listen(t,createLocalRequestQueueMcp(queue));t.after(()=>queue.close());
 const callNGS=loopbackJsonMCP(machine+'/mcp');
 const session=await fetch(web+'/__npcgen_session'),cookie=session.headers.get('set-cookie').split(';')[0],s=await session.json();
 const headers={cookie,origin:web,'content-type':'application/json','x-npcgen-csrf':s.csrfToken,'x-npcgen-frontend-context':s.contextId};
 const post=(command,override={})=>fetch(web+'/api/requests',{method:'POST',headers:{...headers,...override},body:JSON.stringify(command)});
 const walk=await motionPresetGenerateCommand({...input,presetId:'walk-fixture'});
 const run=await motionPresetGenerateCommand({...input,presetId:'run-fixture',label:'달리기'});
 assert.equal((await fetch(web+'/motion-preset-generate.mjs')).status,200);
 assert.equal((await post(walk,{'x-npcgen-csrf':'wrong'})).status,403);
 assert.equal((await post({...walk,payload:{...walk.payload,wrong:true}})).status,400);
 const small={requestType:'audio.generate',idempotencyKey:'small-fixture',payload:{projectId:'binari',title:'fixture'}};
 assert.equal((await post({...small,payload:{...small.payload,title:'z'.repeat(65*1024)}})).status,413);
 assert.equal((await post(walk)).status,202);assert.equal((await post(run)).status,202);
 queue.enqueue(small);
 const first=await callNGS('ngs_request_queue_list',{limit:16});
 assert.equal(first.requests.length,1);assert.match(first.nextCursor,/^q1\./);
 const calls=[];
 const service=createRSQueueConsumer({callNGS,callRS:async(tool,args)=>{
  calls.push([tool,args]);
  return {status:'registered',officialRequestId:'request.official.'+sha(JSON.stringify(['request.official.v1','local','binari',args.idempotencyKey]))};
 }});
 assert.equal((await service.pollOnce()).acknowledged,1);
 assert.equal((await service.pollOnce()).acknowledged,2);
 assert.deepEqual(calls.map(([tool,{payload}])=>[tool,payload.presetId??payload.title]),[['request_submit','walk-fixture'],['request_submit','run-fixture'],['request_submit','fixture']]);
 assert.deepEqual(calls[0][1].payload,walk.payload);
 assert.deepEqual(queue.list(),{requests:[]});
});

test('Chrome accepts one FBX file and submits the exact official command from the catalog add dialog',
 {skip:!process.env.CHROME_BIN},async t=>{
 const root=await temp(t),fixtureRoot=join(root,'replica'),profile=join(root,'chrome');
 await mkdir(join(fixtureRoot,'binari'),{recursive:true,mode:0o700});
 await writeFile(join(fixtureRoot,'binari','project.json'),'{"name":"Binari"}');
 const queue=openLocalRequestQueue(join(root,'queue.sqlite'));
 const local=createLocalProjectPageServer({root:fixtureRoot,requestQueue:queue});
 await listen(t,local);
 // Execute the production page on its own authenticated HTTP server and add
 // just a same-origin fixture driver, never replacing any production module.
 const handler=local.listeners('request')[0];local.removeListener('request',handler);
 local.on('request',(req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(path==='/fbx-fixture.mjs'){
   res.setHeader('Content-Type','text/javascript');
   res.end(`const p=document.createElement('p');p.id='result';p.textContent='pending';document.body.append(p);
   const check=(condition,message)=>{if(!condition)throw Error(message);};
   try{
    let button;
    for(let n=0;n<100&&!button;n++){
     await new Promise(r=>setTimeout(r,40));button=document.querySelector('button[aria-label="모션 프리셋 추가"]');
    }
    check(button&&!button.disabled,'authorized modal trigger is absent');
    button.click();
    const form=document.querySelector('.motion-preset-generate form'),file=form.querySelector('input[type=file]');
    check(file.accept==='.fbx'&&!file.multiple,'request accepts more than one input');
    const files=new DataTransfer(), bytes=new Uint8Array(73*1024);
    bytes.set(new TextEncoder().encode('Kaydara FBX Binary  \\0\\x1a\\0'));
    files.items.add(new File([bytes],'달리기.fbx'));file.files=files.files;
    check(form.querySelector('select').value==='idle','motion pose differs from current walk preset');
    form.requestSubmit();
    let status;
    for(let n=0;n<100;n++){
     await new Promise(r=>setTimeout(r,40));status=form.querySelector('[role=status]').textContent;
     if(status.includes('대기열에 넣었습니다.')||form.querySelector('.error'))break;
    }
    check(status.includes('대기열에 넣었습니다.'),status);p.textContent='PASS';
   }catch(e){p.textContent=e.message;}`);
   return;
  }
  if(path==='/'){
   const original=res.end.bind(res);
   res.end=(body,...rest)=>{
    const html=Buffer.isBuffer(body)?body.toString('utf8'):body;
    if(typeof html==='string'&&html.includes('</body>')){
     res.removeHeader('Content-Length');body=html.replace('</body>','<script type="module" src="/fbx-fixture.mjs"></script></body>');
    }
    return original(body,...rest);
   };
  }
  handler(req,res);
 });
 t.after(()=>queue.close());
 await verifyChromeFixture(t,{browser:process.env.CHROME_BIN,profile,
  url:'http://127.0.0.1:'+local.address().port+'/?projectId=binari&catalogArea=motion-presets',selector:'#result',chromeArgs:['--no-sandbox']});
 const rows=queue.list().requests;
 assert.equal(rows.length,1);assert.equal(rows[0].requestType,'motion-preset.generate');
 assert.equal(rows[0].payload.label,'달리기');assert.equal(rows[0].payload.posePreset,'idle');
});
