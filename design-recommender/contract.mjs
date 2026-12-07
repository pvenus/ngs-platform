import {randomUUID} from 'node:crypto';

export const maxDisplayTags=5;
export const summaryTitleSchema={type:'string',minLength:1,maxLength:48};
export const summaryKeywordSchema={type:'array',minItems:1,maxItems:6,items:{type:'string',maxLength:36}};
export const strategies=['stable','expand','explore'];
export const imageRe=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/u;
const keyRe=/^[A-Za-z][A-Za-z0-9_.-]{0,79}$/u;
export const idRe=/^[a-f0-9-]{36}$/u;
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const str=(v,n)=>typeof v==='string'&&v.isWellFormed()&&[...v].length<=n&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(v);
export const limitString=(v,n)=>str(v,n)?v.trim():'';
export const uniqueTags=(a,max=24)=>Array.isArray(a)?[...new Set(a.map(t=>limitString(t,70).normalize('NFKC').toLowerCase()).filter(Boolean))].slice(0,max):[];
export function validImage(v){
 if(!v)return true;
 if(typeof v!=='string'||v.length>4_200_000)return false;
 const m=imageRe.exec(v);
 if(!m)return false;
 const b=Buffer.from(m[2],'base64');
 return m[1]==='png'?b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')):m[1]==='jpeg'?b[0]===255&&b[1]===216&&b[2]===255:b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP';
}
export function normalizeRequest(v){
 if(!isObject(v)||!keyRe.test(v.requestType??'')||!str(v.formVersion,100)||!v.formVersion||!Number.isInteger(v.count)||v.count<1||v.count>30||!Array.isArray(v.fields)||v.fields.length<1||v.fields.length>40)throw Error('INVALID_RECOMMENDATION_REQUEST');
 const used=new Set();
 const fields=v.fields.map(f=>{
  if(!isObject(f)||!keyRe.test(f.key??'')||used.has(f.key)||!str(f.label,120)||!f.label||typeof f.required!=='boolean'||typeof f.recommendable!=='boolean'||!['text','textarea','string','select','number','boolean'].includes(f.type))throw Error('INVALID_RECOMMENDATION_FIELD');
  used.add(f.key);
  const maxLength=Number.isInteger(f.maxLength)&&f.maxLength>0&&f.maxLength<=3500?f.maxLength:3500;
  const options=f.type==='select'&&Array.isArray(f.options)?f.options.slice(0,100).map(o=>({value:limitString(o?.value,128),label:limitString(o?.label,120)})).filter(o=>o.value&&o.label):undefined;
  if(f.type==='select'&&!options?.length)throw Error('INVALID_RECOMMENDATION_OPTIONS');
  const field={key:f.key,label:f.label,type:f.type,required:f.required,recommendable:f.recommendable,maxLength,...(options?{options}:{})};
  // Fixed allowlist for patterns accepted from local adapters; the model never supplies executable regex.
  if(f.pattern==='^[a-z0-9]+(?:[-._][a-z0-9]+)*$')field.pattern=f.pattern;
  if(Number.isFinite(f.min))field.min=f.min;
  if(Number.isFinite(f.max))field.max=f.max;
  if(f.value!==undefined){if(!validFieldValue(field,f.value,true))throw Error('INVALID_CURRENT_VALUE');field.value=f.value;}
  return field;
 });
 if(!fields.some(f=>f.recommendable))throw Error('NO_RECOMMENDABLE_FIELDS');
 const reference=isObject(v.reference)?{name:limitString(v.reference.name,150),description:limitString(v.reference.description,4000),imageDataUrl:v.reference.imageDataUrl}:undefined;
 if(reference&&!validImage(reference.imageDataUrl))throw Error('INVALID_REFERENCE_IMAGE');
 const parent=isObject(v.parent)&&idRe.test(v.parent.batchId??'')&&idRe.test(v.parent.candidateId??'')?{batchId:v.parent.batchId,candidateId:v.parent.candidateId}:undefined;
 if(parent&&isObject(v.parent.values)){
  parent.values=Object.fromEntries(fields.filter(f=>f.recommendable&&f.key!=='slug'&&validFieldValue(f,v.parent.values[f.key])).map(f=>[f.key,v.parent.values[f.key]]));
 }
 if(v.submissionSchema!==undefined&&!keyRe.test(v.submissionSchema))throw Error('INVALID_RECOMMENDATION_REQUEST');
 return {requestType:v.requestType,formVersion:v.formVersion,submissionSchema:v.submissionSchema,fields,count:v.count,tags:uniqueTags(v.tags,maxDisplayTags),instructions:limitString(v.instructions,3500),reference,parent};
}
function validFieldValue(f,val,current=false){
 if((current||!f.required)&&val==='')return true;
 if(f.type==='boolean')return typeof val==='boolean';
 if(f.type==='number')return typeof val==='number'&&Number.isFinite(val)&&(f.min===undefined||val>=f.min)&&(f.max===undefined||val<=f.max);
 if(f.type==='select')return f.options.some(o=>o.value===val);
 return str(val,f.maxLength)&&(!f.required||!!val.trim())&&(!f.pattern||/^[a-z0-9]+(?:[-._][a-z0-9]+)*$/u.test(val.trim()));
}
const jsonType=f=>f.type==='number'?'number':f.type==='boolean'?'boolean':'string';
const obj=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const strings={type:'array',items:{type:'string'}};
export function modelSchema(r){
 return obj({preserved:strings,recommendedTags:strings,candidates:{type:'array',minItems:r.count,maxItems:r.count,items:obj({
 title:summaryTitleSchema,summaryKeywords:summaryKeywordSchema,purpose:{type:'string'},tags:strings,strategy:{type:'string',enum:strategies},
 contextTags:strings,changeTags:strings,values:obj(Object.fromEntries(r.fields.filter(f=>f.recommendable).map(f=>[f.key,{type:jsonType(f),...(f.options?{enum:f.options.map(o=>o.value)}:{})}]))),
 })}});
}
export function normalizeOutput(r,m){
 if(!isObject(m)||!Array.isArray(m.candidates)||m.candidates.length!==r.count)throw Error('INVALID_CODEX_RECOMMENDATION');
 const allowed=r.fields.filter(f=>f.recommendable),keys=new Set(allowed.map(x=>x.key));
 const seen=new Set();
 const preserved=[...new Set((Array.isArray(m.preserved)?m.preserved:[]).map(s=>limitString(s,70)).filter(Boolean))].slice(0,8);
 const notes=allowed.find(f=>f.key==='notes'&&(f.type==='text'||f.type==='textarea'||f.type==='string'));
 const candidates=m.candidates.map(c=>{
  if(!isObject(c)||!isObject(c.values)||Object.keys(c.values).some(k=>!keys.has(k))||!strategies.includes(c.strategy))throw Error('INVALID_CODEX_RECOMMENDATION');
  const values=Object.fromEntries(allowed.map(f=>{const value=c.values[f.key];if(!validFieldValue(f,value))throw Error('INVALID_CODEX_FIELD');return [f.key,typeof value==='string'?value.trim():value];}));
  if(notes&&preserved.length){
   const missing=preserved.filter(text=>!values.notes.includes(text));
   if(missing.length){
    const explicit='유지 조건: '+missing.join(' / ');
    const room=notes.maxLength-[...explicit].length-1;
    if(room<0)throw Error('INVALID_CODEX_FIELD');
    values.notes=([...(values.notes||'')].slice(0,room).join('').trim()+String.fromCharCode(10)+explicit).trim();
   }
  }
  const signature=JSON.stringify(Object.fromEntries(Object.entries(values).filter(([k])=>k!=='slug')));
  if(seen.has(signature))throw Error('DUPLICATE_CODEX_RECOMMENDATION');
  seen.add(signature);
  const title=limitString(c.title,c.summaryKeywords===undefined?150:summaryTitleSchema.maxLength);
  let summaryKeywords;
  if(c.summaryKeywords!==undefined){
   if(/[\r\n\u2028\u2029]/u.test(title)||!Array.isArray(c.summaryKeywords)||c.summaryKeywords.length>summaryKeywordSchema.maxItems)throw Error('INVALID_CODEX_DISPLAY');
   const keywords=c.summaryKeywords.map(value=>limitString(value,36).replace(/\s+/gu,' '));
   if(!keywords.length||keywords.some(value=>!value))throw Error('INVALID_CODEX_DISPLAY');
   summaryKeywords=[...new Set(keywords)];
  }
  // Keep the flat display string for clients that do not yet read summaryKeywords.
  const summary=summaryKeywords?.join(' · ')??limitString(c.summary,600).replace(/\s+/gu,' ');
  if(!title||!summary)throw Error('INVALID_CODEX_DISPLAY');
  const contextTags=uniqueTags(c.contextTags,12),changeTags=uniqueTags(c.changeTags,12);
  const direction=limitString(c.direction,500);
  return {id:randomUUID(),display:{title,summary,...(summaryKeywords?{summaryKeywords}:{}),...(direction?{direction}:{}),tags:uniqueTags(c.tags,maxDisplayTags),filters:{strategy:c.strategy,purpose:limitString(c.purpose,36),context:contextTags,changes:changeTags}},values};
 });
 // The model supplies an independent ranked list. Only keep tags that can filter a result.
 const available=new Set(candidates.flatMap(({display})=>display.tags));
 const recommendedTags=uniqueTags(m.recommendedTags,maxDisplayTags).filter(tag=>available.has(tag));
 return {batchId:randomUUID(),formVersion:r.formVersion,...(r.submissionSchema?{submissionSchema:r.submissionSchema}:{}),preserved,recommendedTags,candidates};
}
