import {mkdir,readdir,readFile,writeFile,rename,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {idRe,uniqueTags} from './contract.mjs';

const DAY=86_400_000;
export const retention={minimumHot:96,keepPerScope:6,ageDays:30,limitRollup:600,compactEveryHours:24};
const md=(title,data)=>'# '+title+'\n\n```json\n'+JSON.stringify(data,null,2).replaceAll('`','\\u0060')+'\n```\n';
async function parse(file,dflt){
 try{
  const s=await readFile(file,'utf8');
  const i=s.indexOf('```json\n'),j=s.lastIndexOf('\n```');
  if(i<0||j<i)throw Error('INVALID_HISTORY_FILE');
  return JSON.parse(s.slice(i+8,j));
 }catch(e){if(e.code==='ENOENT')return dflt;throw e;}
}
async function atomic(file,data){
 const temp=file+'.'+randomUUID()+'.tmp';
 await writeFile(temp,data,{mode:0o600,flag:'wx'});
 try{await rename(temp,file);}finally{await unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e;});}
}
const score=(v,now)=>v.weight*Math.pow(0.5,Math.max(0,now-v.updatedAt)/(DAY*60));
function evidence(batch){
 const out=new Map();
 const seen=batch.candidates.filter(c=>batch.seen.includes(c.id));
 const selected=batch.candidates.filter(c=>batch.selected.includes(c.id));
 if(!selected.length)return out;
 for(const c of selected){
  const siblings=seen.filter(x=>x.id!==c.id&&!batch.selected.includes(x.id));
  const context=[...new Set([...batch.tags,...c.context])].sort();
  for(const trait of c.changes){
   if(!siblings.length&&!batch.parentSelected)continue;
   if(siblings.length&&siblings.every(x=>x.changes.includes(trait)))continue;
   if(batch.parentShared?.includes(trait))continue;
   const key=JSON.stringify([batch.requestType,context,trait]);
   const previous=out.get(key);
   const fan=siblings.length?1:0.5;
   const boost=batch.parentSelected?1.5:1;
   out.set(key,{requestType:batch.requestType,context,trait,weight:Math.max(previous?.weight??0,fan*boost),
     shownAlternatives:siblings.filter(x=>!x.changes.includes(trait)).length,updatedAt:batch.selectedAt??batch.createdAt});
  }
 }
 return out;
}
function combine(rollup,batches,now){
 const entries=new Map(Object.entries(rollup));
 for(const b of batches)for(const [k,e] of evidence(b)){
  const prior=entries.get(k);
  const updatedAt=Math.max(e.updatedAt,prior?.updatedAt??0);
  entries.set(k,{...e,updatedAt,weight:score(e,updatedAt)+(prior?score(prior,updatedAt):0),
   shownAlternatives:e.shownAlternatives+(prior?.shownAlternatives??0)});
 }
 return Object.fromEntries([...entries].sort((a,b)=>score(b[1],now)-score(a[1],now)).slice(0,retention.limitRollup));
}
export function makeHistory(root,{clock=Date.now}={}){
 const logs=join(root,'history');
 const rollupFile=join(root,'profile-summary.md'),prefsFile=join(root,'custom-preferences.md'),tagFile=join(root,'tags.md');
 let tail=Promise.resolve();
 const lock=fn=>{const job=tail.then(fn);tail=job.catch(()=>{});return job;};
 const ensure=()=>mkdir(logs,{mode:0o700,recursive:true});
 const f=id=>join(logs,id+'.md');
 const read=id=>idRe.test(id??'')?parse(f(id),null):null;
 const getSummary=()=>parse(rollupFile,{at:0,entries:{},absorbed:[]});
 async function readAll(){
  await ensure();
  return (await Promise.all((await readdir(logs)).filter(n=>idRe.test(n.slice(0,-3))&&n.endsWith('.md')).map(n=>parse(join(logs,n),null)))).filter(Boolean).sort((a,b)=>b.createdAt-a.createdAt);
 }
 async function compact(all){
  const now=clock(),summary=await getSummary();
  if(now-summary.at<retention.compactEveryHours*3_600_000)return summary;
  const protectedScopes=new Map(),archives=[];
  const priorAbsorbed=new Set(summary.absorbed);
  for(const [i,b] of all.entries()){
   if(priorAbsorbed.has(b.id)){await unlink(f(b.id)).catch(e=>{if(e.code!=='ENOENT')throw e;});continue;}
   const scope=b.requestType;
   const count=(protectedScopes.get(scope)??0)+1;protectedScopes.set(scope,count);
   if(i>=retention.minimumHot&&count>retention.keepPerScope&&now-b.createdAt>=retention.ageDays*DAY)archives.push(b);
  }
  // Persist the receipt before deleting the detailed inputs so crash replay cannot double count.
  const next={at:now,entries:combine(summary.entries,archives,now),absorbed:archives.map(b=>b.id)};
  await atomic(rollupFile,md('압축된 디자인 취향',next));
  for(const b of archives)await unlink(f(b.id)).catch(e=>{if(e.code!=='ENOENT')throw e;});
  return next;
 }
 async function state(){
  const all=await readAll(),summary=await compact(all),absorbed=new Set(summary.absorbed);
  return {all:all.filter(b=>!absorbed.has(b.id)),summary};
 }
 return {
  save(request,result){return lock(async()=>{
   await ensure();
   const parent=request.parent?await read(request.parent.batchId):null;
   const parentCandidate=parent?.candidates.find(c=>c.id===request.parent.candidateId);
   const batch={id:result.batchId,createdAt:clock(),requestType:request.requestType,
    tags:request.tags,hasReference:Boolean(request.reference?.imageDataUrl||request.reference?.description),
    ...(parentCandidate?{parent:{id:parent.id,candidateId:parentCandidate.id},parentSelected:parent.selected.includes(parentCandidate.id),parentShared:parentCandidate.changes}:{}),
    candidates:result.candidates.map(c=>({id:c.id,tags:c.display.tags,context:c.display.filters.context,changes:c.display.filters.changes,strategy:c.display.filters.strategy})),
    selected:[],seen:[]};
   await atomic(f(batch.id),md('디자인 추천 비교 기록',batch));
   const existing=await parse(tagFile,{}),now=clock();
   for(const t of new Set([...request.tags,...batch.candidates.flatMap(c=>c.tags)]))existing[t]=now;
   const tags=Object.fromEntries(Object.entries(existing).sort((a,b)=>b[1]-a[1]).slice(0,1000));
   await atomic(tagFile,md('디자인 태그',tags));
  });},
  select(req){return lock(async()=>{
   const {batchId,candidateIds,seenCandidateIds}=req??{},b=await read(batchId);
   if(!b||!Array.isArray(candidateIds)||!candidateIds.length||candidateIds.length>30||
    (seenCandidateIds!==undefined&&(!Array.isArray(seenCandidateIds)||seenCandidateIds.length>30)))throw Error('INVALID_SELECTION');
   const valid=new Set(b.candidates.map(c=>c.id));
   if([...candidateIds,...(seenCandidateIds??[])].some(id=>!valid.has(id)))throw Error('INVALID_SELECTION');
   const selected=[...new Set([...b.selected,...candidateIds])],seen=[...new Set([...b.seen,...candidateIds,...(seenCandidateIds??[])])];
   if(selected.length===b.selected.length&&seen.length===b.seen.length)return {recorded:true};
   await atomic(f(b.id),md('디자인 추천 비교 기록',{...b,selected,seen,selectedAt:selected.length===b.selected.length?b.selectedAt:clock()}));
   return {recorded:true};
  });},
  profile(request){return lock(async()=>{
   const {all,summary}=await state(),now=clock();
   const tags=new Set(request.tags),recent=combine(summary.entries,all,now);
   const phrases=[request.instructions,request.reference?.description,...request.fields.filter(f=>!f.recommendable).map(f=>f.value)].filter(x=>typeof x==='string').map(x=>x.normalize('NFKC').toLowerCase());
   const contextualMatch=t=>tags.has(t)||(t.length>=2&&phrases.some(x=>x.includes(t)));
   // Match context explicitly. Never promote an unmatched scoped preference to a global rule.
   const relevant=Object.values(recent).filter(e=>(e.requestType===request.requestType||e.context.length>0)&&e.context.every(contextualMatch)&&score(e,now)>=0.18);
   return {manual:await parse(prefsFile,''),matched:relevant.slice(0,6).map(({trait,context,shownAlternatives})=>({trait,context,shownAlternatives}))};
  });},
  async getPrefs(){return parse(prefsFile,'');},
  setPrefs(value){return lock(async()=>{await ensure();await atomic(prefsFile,md('직접 지정한 디자인 취향',value));});},
  dashboard(){return lock(async()=>{
   const {all,summary}=await state(),now=clock();
   return {batches:all.length,selected:all.filter(b=>b.selected.length>0).length,retention,hot:all.slice(0,12).map(({id,requestType,createdAt,tags,selected,candidates})=>({id,requestType,createdAt,tags,selected:selected.length,candidates:candidates.length})),profile:Object.values(combine(summary.entries,all,now)).slice(0,25),tags:Object.keys(await parse(tagFile,{})).slice(0,24)};
  });},
  clear(){return lock(async()=>{
   await ensure();
   for(const name of await readdir(logs))if(name.endsWith('.md')&&idRe.test(name.slice(0,-3)))await unlink(join(logs,name));
   for(const file of [rollupFile,tagFile])await unlink(file).catch(e=>{if(e.code!=='ENOENT')throw e;});
  });}
 };
}
