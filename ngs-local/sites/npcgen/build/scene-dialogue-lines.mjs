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
