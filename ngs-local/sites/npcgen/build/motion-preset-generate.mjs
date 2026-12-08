/** One binary FBX attachment goes through the same project queue on all surfaces. */
import {sha256Hex} from './browser-sha256.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';

export const motionPresetGenerateType='motion-preset.generate';
export const motionPresetGenerateSchema='ngs.motion-preset-generate';
export const motionFbxMaxBytes=768*1024;
export const motionRequestMaxBytes=4*Math.ceil(motionFbxMaxBytes/3)+4096;
export const motionQueuePageMaxBytes=1536*1024;
export const motionPresetIdPattern='[a-z][a-z0-9-]{1,63}';
const id=new RegExp('^'+motionPresetIdPattern+'$','u');
const magic=new TextEncoder().encode('Kaydara FBX Binary  \0\x1a\0');
const poses={idle:'대기 / 이동',combat:'전투',representative:'대표'};
const fields=['schemaVersion','projectId','presetId','label','posePreset','fbxBase64','fbxSha256'];
const controls=/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u;
const matchesMagic=bytes=>bytes.length>=27&&magic.every((v,i)=>bytes[i]===v);
function validBase64Fbx(value){
 if(typeof value!=='string'||value.length<36||value.length%4||value.length>4*Math.ceil(motionFbxMaxBytes/3))return false;
 const padding=value.endsWith('==')?2:value.endsWith('=')?1:0;
 if(value.length/4*3-padding>motionFbxMaxBytes)return false;
 const text=value.slice(0,value.length-padding);
 if(/[^A-Za-z0-9+/]/u.test(text))return false;
 try{return matchesMagic(Uint8Array.from(atob(value.slice(0,36)),ch=>ch.charCodeAt(0)))&&
   btoa(atob(value.slice(-4)))===value.slice(-4);}catch{return false;}
}
export function validMotionPresetGenerate(p){
 return Boolean(p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).length===fields.length&&
  fields.every(k=>Object.hasOwn(p,k))&&p.schemaVersion===motionPresetGenerateSchema&&p.projectId==='binari'&&
  typeof p.presetId==='string'&&p.presetId===p.presetId.trim()&&id.test(p.presetId)&&
  typeof p.label==='string'&&p.label===p.label.trim()&&[...p.label].length>=1&&[...p.label].length<=120&&!controls.test(p.label)&&
  typeof p.posePreset==='string'&&Object.hasOwn(poses,p.posePreset)&&
  typeof p.fbxSha256==='string'&&p.fbxSha256.length===64&&/^[a-f0-9]{64}$/u.test(p.fbxSha256)&&validBase64Fbx(p.fbxBase64));
}
function encode(bytes){
 let chars='';
 for(let offset=0;offset<bytes.length;offset+=8192)chars+=String.fromCharCode(...bytes.subarray(offset,offset+8192));
 return btoa(chars);
}
export async function motionPresetGenerateCommand({projectId,presetId,label,posePreset,file}){
 if(!file||typeof file.name!=='string'||!/\.fbx$/iu.test(file.name)||typeof file.arrayBuffer!=='function')
  throw Error('FBX 파일 하나를 선택하세요.');
 if(!Number.isSafeInteger(file.size)||file.size<27||file.size>motionFbxMaxBytes)
  throw Error('FBX는 768 KiB 이하로 첨부하세요.');
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(bytes.length!==file.size||!matchesMagic(bytes))throw Error('바이너리 FBX 파일만 지원합니다. ASCII FBX는 바이너리로 다시 내보내세요.');
 const fbxSha256=await sha256Hex(bytes),stem=file.name.slice(0,-4).toLowerCase().replace(/[^a-z0-9]+/gu,'-').replace(/^-+|-+$/gu,'');
 const suggested=(/^[a-z]/u.test(stem)?stem:'motion').slice(0,48)+'-'+fbxSha256.slice(0,12);
 const payload={schemaVersion:motionPresetGenerateSchema,projectId,presetId:presetId?.trim()||suggested,
  label:label?.trim()||[...file.name.slice(0,-4)].slice(0,120).join('').trim(),posePreset,fbxBase64:encode(bytes),fbxSha256};
 if(!validMotionPresetGenerate(payload))throw Error('프리셋 ID와 이름을 확인하세요.');
 const idempotencyKey='motion-fbx-'+await sha256Hex(new TextEncoder().encode(JSON.stringify(
  [motionPresetGenerateType,projectId,payload.presetId,payload.label,posePreset,payload.fbxSha256])));
 return {requestType:motionPresetGenerateType,idempotencyKey,payload};
}

/** Drop the tail rather than inflating the authenticated machine MCP response. */
export function motionBoundQueuePage(rows){
 const utf8=new TextEncoder();
 let bytes=0;
 for(let i=0;i<rows.length;i++){
  bytes+=utf8.encode(rows[i].payload).length+512;
  if(bytes>motionQueuePageMaxBytes&&i>0)return rows.slice(0,i);
 }
 return rows;
}

export function motionPresetGenerateTrigger({projectId,owner,submit,signal,publishedIds}){
 const doc=owner.ownerDocument,node=(tag,text)=>{const el=doc.createElement(tag);if(text)el.textContent=text;return el;};
 const trigger=node('button');trigger.type='button';trigger.disabled=projectId!=='binari'||typeof submit!=='function';
 if(trigger.disabled)return trigger;
 let current=null;
 trigger.addEventListener('click',()=>{
  if(current||signal?.aborted)return;
  const dialog=node('dialog'),form=node('form'),title=node('h3','모션 프리셋 추가'),hint=node('p','바이너리 FBX 1개에서 8방향 모션 영상(MP4)을 만듭니다. 최대 768 KiB.'),
   name=node('input'),presetId=node('input'),pose=node('select'),fbx=node('input'),
   send=node('button','정식 생성 요청'),close=node('button','닫기'),status=node('p');
  dialog.className='prop-workspace-dialog motion-preset-generate';title.id='motion-fbx-title';dialog.setAttribute('aria-labelledby',title.id);
  hint.className='meta';status.className='meta';status.setAttribute('role','status');
  name.placeholder='비우면 파일 이름 사용';name.maxLength=240;name.autocomplete='off';
  presetId.placeholder='비우면 자동 생성';presetId.pattern=motionPresetIdPattern.replace('[a-z0-9-]','[a-z0-9\\-]');
  presetId.maxLength=64;presetId.spellcheck=false;presetId.autocomplete='off';
  fbx.type='file';fbx.accept='.fbx';fbx.required=true;
  for(const [value,text] of Object.entries(poses)){const option=node('option',text);option.value=value;pose.append(option);}
  close.type='button';send.type='submit';
  const label=(text,control)=>{const wrap=node('label');wrap.append(node('span',text),control);return wrap;};
  const actions=node('div');actions.className='prop-actions';actions.append(close,send);
  form.append(label('FBX 파일',fbx),label('프리셋 이름',name),label('프리셋 ID',presetId),label('기준 포즈',pose),actions,status);
  dialog.append(title,hint,form);owner.append(dialog);current=dialog;
  const cleanup=()=>{dialog.remove();current=null;signal?.removeEventListener('abort',cleanup);};
  dialog.addEventListener('close',cleanup,{once:true});signal?.addEventListener('abort',cleanup,{once:true});
  close.addEventListener('click',()=>dialog.close());
  let pending=false;
  dialog.addEventListener('cancel',e=>{if(pending)e.preventDefault();});
  form.addEventListener('submit',async event=>{
   event.preventDefault();
   if(pending||signal?.aborted)return;
   pending=true;send.disabled=true;close.disabled=true;status.className='meta';status.textContent='FBX를 확인하고 있습니다.';
   let queued=false;
   try{
    if(fbx.files?.length!==1)throw Error('FBX 파일 하나를 선택하세요.');
    const command=await motionPresetGenerateCommand({projectId,presetId:presetId.value,label:name.value,posePreset:pose.value,file:fbx.files[0]});
    if(publishedIds().has(command.payload.presetId))throw Error('이미 게시된 프리셋 ID입니다.');
    if(signal?.aborted||!dialog.isConnected)return;
    status.textContent='정식 요청을 접수하고 있습니다.';
    const response=await submit(command),value=await response.json().catch(()=>null);
    if(signal?.aborted||!dialog.isConnected)return;
    if(!isQueuedRequest(response,value))throw Error('접수를 확인하지 못했습니다. 같은 입력으로 다시 시도할 수 있습니다.');
    queued=true;status.textContent='접수 대기열에 넣었습니다. 8방향 영상이 게시되면 모션 프리셋 목록에 표시됩니다.';
    for(const control of [name,presetId,pose,fbx])control.disabled=true;
   }catch(error){
    if(!signal?.aborted&&dialog.isConnected){status.className='meta error';status.textContent=error.message;}
   }finally{pending=false;close.disabled=false;if(!queued)send.disabled=false;}
  });
  dialog.showModal();
 },{signal});
 return trigger;
}
