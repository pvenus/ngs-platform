// Entity IDs are bound to the immutable source revision, not the displayed text.
const markdownLine=/^- \*\*([^*]+)\*\* \[감정: ([^\]]+)\]: (\S[^\r\n]*)$/u;
export function sceneDialogueDocuments(data){
 const names=new Map([...(data?.stories??[]),...(data?.variants??[])].map(r=>[r.storyId,r.title]));
 return (data?.variants??[]).filter(r=>r.design?.kind==='dialogue').map(r=>{
  const roles=new Map((r.script?.roles??[]).map(x=>[x.id,x.label]));
  const lines=typeof r.markdown==='string'?r.markdown.trim().split(/\r?\n/u).filter(s=>s.trim()).flatMap((s,i)=>{
   const match=markdownLine.exec(s);
   return match?[{id:'line-'+(i+1),ordinal:i+1,speaker:match[1],emotion:match[2],text:match[3]}]:[];
  }):(r.script?.beats??[]).filter(x=>x.kind==='dialogue').map((x,i)=>({
   id:'beat-'+x.id,ordinal:i+1,speaker:roles.get(x.roleId)??x.roleId,emotion:x.direction,text:x.text,
  }));
  return {id:r.storyId,revision:r.revision,officialRequestId:r.officialRequestId,title:r.title,
   story:names.get(r.design.story.id)??'',chapter:names.get(r.design.chapter?.id)??'',lines};
 }).filter(r=>r.lines.length);
}
export const sceneDialogueDocumentLabel=r=>[r.story,r.chapter,r.title].filter(Boolean).join(' / ');
export const sceneDialogueLineRef=(doc,line)=>({dialogueId:doc.id,revision:doc.revision,officialRequestId:doc.officialRequestId,lineId:line.id});
export const sceneDialogueDocKey=r=>[r.dialogueId??r.id,r.revision,r.officialRequestId].join('|');
export function displaySceneDialogueLine(source,line){
 return source?.lines.find(x=>x.id===line.lineId)??null;
}

export function sceneDialogueSpeakers(bindings,sourceFor,stored=[]){
 const bySpeaker=new Map(stored.map(x=>[x.speaker,new Set(x.portraits.map(p=>p.emotion))]));
 for(const binding of bindings)for(const ref of binding.lines){
  const line=displaySceneDialogueLine(sourceFor(ref),ref),speaker=line?.speaker?.trim(),emotion=line?.emotion?.trim();
  if(!speaker)continue;
  if(!bySpeaker.has(speaker))bySpeaker.set(speaker,new Set());
  if(emotion)bySpeaker.get(speaker).add(emotion);
 }
 return [...bySpeaker].map(([speaker,emotions])=>({speaker,emotions:[...emotions]}));
}
const portraitMedia=/^(?:(?:portrait|named-portrait|portrait-production)(?:\/[A-Za-z0-9][A-Za-z0-9_-]{0,63}){1,4}|design\/(?:original|variant\/(?:cutout|variant)-[a-f0-9]{64}))$/u;
export function sceneActorPortraitOptions(npcId,data){
 if(data?.npc?.id!==npcId)return [];
 const rows=new Map();
 const designs=[data.design?.original,...(data.design?.variants??[])].filter(Boolean).map(x=>({...x,referenceType:'portrait',label:x.name}));
 for(const asset of [...(data.portraits??[]),...designs]){
  if(asset.referenceType!=='portrait'||asset.expansion||asset.direction&&asset.direction!=='center')continue;
  if(typeof asset.url!=='string'||!asset.url.startsWith('/api/npc-workspace?'))continue;
  const query=new URLSearchParams(asset.url.split('?')[1]),media=query.get('media'),sha256=query.get('sha256');
  if(query.get('npcId')!==npcId||!portraitMedia.test(media??'')||!(/^[a-f0-9]{64}$/u.test(sha256??'')))continue;
  const row={npcId,media,sha256,title:[data.npc.name,asset.portraitName??asset.label].filter(Boolean).join(' · ')};
  rows.set(scenePortraitKey(row),row);
 }
 return [...rows.values()];
}
export const scenePortraitKey=p=>[p.npcId,p.media,p.sha256].join('|');
export const scenePortraitUrl=(projectId,ref)=>'/api/npc-workspace?'+new URLSearchParams({projectId,npcId:ref.npcId,media:ref.media,sha256:ref.sha256});
