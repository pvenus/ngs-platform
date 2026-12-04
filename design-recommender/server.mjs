import {createServer} from 'node:http';
import {existsSync} from 'node:fs';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {makeCodex} from './codex.mjs';
import {makeHistory} from './history.mjs';
import {normalizeRequest,normalizeOutput,limitString,idRe} from './contract.mjs';
import {readFile} from 'node:fs/promises';

const here=fileURLToPath(new URL('.',import.meta.url));
const MAX=4_500_000;
const cleanErrors=new Set(['INVALID_RECOMMENDATION_REQUEST','INVALID_RECOMMENDATION_FIELD','INVALID_RECOMMENDATION_OPTIONS','INVALID_CURRENT_VALUE','NO_RECOMMENDABLE_FIELDS','INVALID_REFERENCE_IMAGE','INVALID_SELECTION','BODY_TOO_LARGE','INVALID_JSON','INVALID_PREFERENCES','CODEX_RECOMMENDATION_FAILED','CODEX_PLAN_FAILED','CODEX_DRAFT_FAILED','INVALID_CODEX_PLAN','CODEX_RECOMMENDATION_INVALID_JSON','INVALID_CODEX_RECOMMENDATION','INVALID_CODEX_FIELD','DUPLICATE_CODEX_RECOMMENDATION','INVALID_CODEX_DISPLAY']);
function jsonBody(req){
 return new Promise((resolve,reject)=>{
  let size=0;
  const chunks=[];
  req.on('error',reject);
  req.on('data',chunk=>{
   size+=chunk.length;
   if(size>MAX){reject(Error('BODY_TOO_LARGE'));return;}
   chunks.push(chunk);
  });
  req.on('end',()=>{try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));}catch{reject(Error('INVALID_JSON'));}});
 });
}
function equal(a,b){
 if(typeof a!=='string'||a.length!==b.length)return false;
 const left=Buffer.from(a),right=Buffer.from(b);
 return left.length===right.length&&timingSafeEqual(left,right);
}
export function createDesignService({history,codex,port=5292,clock=Date.now}){
 const auth=randomBytes(32).toString('hex');
 let statusAt=-Infinity,statusPromise,inFlight=false;
 const jobs=new Map();
 const codeFor=error=>error==='BODY_TOO_LARGE'?413:error==='DESIGN_SERVICE_ERROR'?500:error.includes('CODEX')?502:400;
 const errorFor=e=>cleanErrors.has(e?.message)?e.message:'DESIGN_SERVICE_ERROR';
 function prune(){
  for(const [id,job] of jobs)if(job.doneAt!==undefined&&clock()-job.doneAt>15*60_000)jobs.delete(id);
  while(jobs.size>=12){
   const old=[...jobs].find(([,job])=>job.doneAt!==undefined);
   if(!old)break;
   jobs.delete(old[0]);
  }
 }
 async function generate(input,signal,onProgress){
  const profile=await history.profile(input);
  signal.throwIfAborted();
  const result=normalizeOutput(input,await codex.recommend(input,profile,{signal,onProgress}));
  signal.throwIfAborted();
  await history.save(input,result);
  return result;
 }

 const status=(force=false)=>{
  const now=clock();
  if(force||now-statusAt>5000){statusAt=now;statusPromise=Promise.resolve().then(()=>codex.status()).catch(()=>({connected:false,provider:null}));}
  return statusPromise;
 };
 return createServer(async(req,res)=>{
  const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
   'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"};
  const send=(code,body,kind='application/json; charset=utf-8')=>{
   res.writeHead(code,{...headers,'Content-Type':kind});
   res.end(kind.startsWith('application/json')?JSON.stringify(body):body);
  };
  const host=req.headers.host,origin=req.headers.origin;
  if((host!=='127.0.0.1:'+port&&host!=='localhost:'+port)||(origin&&origin!=='http://'+host)||req.headers['sec-fetch-site']==='cross-site'||req.headers['sec-fetch-site']==='same-site'){
   send(403,{error:'LOCAL_ORIGIN_REQUIRED'});return;
  }
  if(typeof req.url!=='string'||!req.url.startsWith('/')||req.url.startsWith('//')){send(404,{error:'NOT_FOUND'});return;}
  const path=req.url.split('?')[0];
  try{
   if(req.method==='GET'){
    if(path==='/api/status')return send(200,await status(req.url.endsWith('?refresh=1')));
    if(path==='/'){
     const html=(await readFile(join(here,'index.html'),'utf8')).replace('__NGS_LOCAL_CSRF__',auth);
     return send(200,html,'text/html; charset=utf-8');
    }
    if(path==='/manage.mjs')return send(200,await readFile(join(here,'manage.mjs'),'utf8'),'application/javascript; charset=utf-8');
    if(path==='/style.css')return send(200,await readFile(join(here,'style.css'),'utf8'),'text/css; charset=utf-8');
    if(path==='/api/manage'&&equal(req.headers['x-design-csrf'],auth))return send(200,{...await history.dashboard(),preferences:await history.getPrefs()});
    return send(404,{error:'NOT_FOUND'});
   }
   if(req.method!=='POST')return send(405,{error:'METHOD_NOT_ALLOWED'});
   if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']??''))return send(415,{error:'JSON_REQUIRED'});
   const mgmt=path.startsWith('/api/manage/');
   // Origin-bearing page requests must hold the page token for administration; NGS API proxy sends no browser Origin.
   if(mgmt&&(!origin||!equal(req.headers['x-design-csrf'],auth)))return send(403,{error:'CSRF_INVALID'});
   if(!mgmt&&origin)return send(403,{error:'SERVER_RELAY_REQUIRED'});
   if(path==='/api/manage/preferences'){
    const {value}=await jsonBody(req);
    if(typeof value!=='string'||value.trim()&&!limitString(value,4500))throw Error('INVALID_PREFERENCES');
    await history.setPrefs(value.trim());return send(200,{saved:true});
   }
   if(path==='/api/manage/clear'){
    const {confirm}=await jsonBody(req);
    if(confirm!=='clear')return send(400,{error:'CONFIRM_REQUIRED'});
    await history.clear();return send(200,{cleared:true});
   }
   if(path==='/api/selection')return send(200,await history.select(await jsonBody(req)));
   if(path==='/api/recommend-progress'||path==='/api/recommend-cancel'){
    prune();
    const {jobId}=await jsonBody(req);
    const job=typeof jobId==='string'&&idRe.test(jobId)?jobs.get(jobId):null;
    if(!job)return send(404,{error:'RECOMMENDATION_JOB_NOT_FOUND'});
    if(path==='/api/recommend-cancel'){
     if(!job.doneAt)job.lifetime.abort();
     return send(200,{ok:true});
    }
    if(job.result)return send(200,job.result);
    if(job.error)return send(codeFor(job.error),{error:job.error});
    return send(202,{jobId,progress:job.progress});
   }
   if(path==='/api/recommend'){
    if(!(await status()).connected)return send(503,{error:'CODEX_NOT_CONNECTED'});
    const payload=await jsonBody(req);
    const input=normalizeRequest(payload);
    if(inFlight)return send(409,{error:'RECOMMENDATION_BUSY'});
    inFlight=true;
    const lifetime=new AbortController();
    if(payload.delivery==='job'){
     prune();
     const jobId=randomUUID(),job={lifetime,progress:{phase:'plan',completed:0,total:input.count}};
     jobs.set(jobId,job);
     void generate(input,lifetime.signal,progress=>{job.progress=progress;}).then(result=>{job.result=result;})
      .catch(error=>{job.error=lifetime.signal.aborted?'RECOMMENDATION_CANCELLED':errorFor(error);})
      .finally(()=>{job.doneAt=clock();inFlight=false;});
     return send(202,{jobId,progress:job.progress});
    }
    const onClose=()=>{if(!res.writableFinished)lifetime.abort();};
    res.once('close',onClose);
    try{
     const result=await generate(input,lifetime.signal);
     if(!res.destroyed)return send(200,result);
    }finally{res.removeListener('close',onClose);inFlight=false;}
   }
   return send(404,{error:'NOT_FOUND'});
  }catch(e){
   if(res.destroyed)return;
   const error=errorFor(e);
   return send(codeFor(error),{error});
  }
 });
}

export function defaultCodex(){
 const app='/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex';
 return process.env.DESIGN_CODEX_BIN||(existsSync(app)?app:process.platform==='win32'?'codex.exe':'codex');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const port=Number(process.env.DESIGN_PORT||5292);
 if(!Number.isInteger(port)||port<1024||port>65535)throw Error('INVALID_DESIGN_PORT');
 const data=process.env.DESIGN_DATA_DIR??join(homedir(),'.ngs-design-recommender');
 const server=createDesignService({history:makeHistory(data),codex:makeCodex(defaultCodex()),port});
 server.on('error',e=>{console.error('Design recommender startup failed:',e.code);process.exitCode=1;});
 server.listen(port,'127.0.0.1',()=>console.log('Design recommender: http://127.0.0.1:'+port));
}
