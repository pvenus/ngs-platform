/** Published Markdown envelope. Folder kind selects only the allowed options. */
import {workspaceItemId,replicaUnavailable} from './workspace-read-storage.mjs';

const official=/^request\.official\.[a-f0-9]{64}$/u;
const sha=/^[a-f0-9]{64}$/u;
const required=['id','title','updatedAt','officialRequestId','revision','intent','markdownSha256'];
const byKind={
 concept:[],
 story:['references','propDocumentReferences','backgroundReferences'],
 character:['kind','base','category','sourceNpcId','imageNpcIds'],
 prop:['imagePropIds'],
};
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const text=value=>typeof value==='string'&&value.isWellFormed()&&Boolean(value.trim());
const idList=value=>Array.isArray(value)&&value.every(workspaceItemId)&&new Set(value).size===value.length;
const references=value=>Array.isArray(value)&&value.every(row=>record(row)&&Object.keys(row).length===2&&
 workspaceItemId(row.id)&&text(row.kind))&&new Set(value.map(row=>row.kind+':'+row.id)).size===value.length;

export function publishedDocumentMetadata(value,kind,id){
 if(!record(value)||!Object.hasOwn(byKind,kind)||!workspaceItemId(id)||value.id!==id||
    !required.every(key=>Object.hasOwn(value,key))||Object.keys(value).some(key=>key!=='options'&&!required.includes(key))||
    !text(value.title)||!text(value.intent)||typeof value.officialRequestId!=='string'||!official.test(value.officialRequestId)||
    typeof value.markdownSha256!=='string'||!sha.test(value.markdownSha256)||
    !Number.isSafeInteger(value.updatedAt)||value.updatedAt<0||!Number.isSafeInteger(value.revision)||value.revision<1)
  throw replicaUnavailable();
 if(Object.hasOwn(value,'options')){
  const options=value.options;
  if(!record(options)||!Object.keys(options).length||Object.keys(options).some(key=>!byKind[kind].includes(key)))
   throw replicaUnavailable();
  for(const [key,entry] of Object.entries(options)){
   const ok=key==='references'?references(entry):
    ['imageNpcIds','imagePropIds','propDocumentReferences','backgroundReferences'].includes(key)?idList(entry):
    key==='base'?record(entry):text(entry);
   if(!ok)throw replicaUnavailable();
  }
 }
 return value;
}
