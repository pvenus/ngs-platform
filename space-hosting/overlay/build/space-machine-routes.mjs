import {authoringPacketBytes,sceneSaveCommand} from '../ngs-local/sites/npcgen/build/scene-save-transport.mjs';
import {validCinematicSequenceFolderDelete} from '../ngs-local/sites/npcgen/build/prop-folder-delete-contract.mjs';
/** Explicit Site routes for one project. Native visitors and Mac relay have separate identities. */
import {csrf,sameToken} from './space-browser-auth.mjs';
import {motionPresetGenerateType,motionRequestMaxBytes,validMotionPresetGenerate} from '../ngs-local/sites/npcgen/build/motion-preset-generate.mjs';
import {titleType} from '../ngs-local/sites/npcgen/build/title-contract.mjs';
import {mapAssemblyAction,spaceMapAssemblyCapabilities,validSpaceMapAssemblyCommand,workspaceProjectWriteActions} from './space-map-assembly.mjs';
import {SpaceRequestQueue,exact,record,machineTools,validMachineToken,retiredNpcPlanningReason,retiredNpcPlanningType} from './space-request-queue.mjs';
import {wholeFileSyncPath,parseWholeFileHeaders,wholeFileError} from '../ngs-local/sites/npcgen/build/replica-whole-file-wire.mjs';
import {ttsVoiceType,validTtsVoicePayload,ttsDialogueType,validTtsDialoguePayload,audioSeparationType,validAudioSeparationPayload} from '../ngs-local/sites/npcgen/build/local-audio-workspace.mjs';
import {isPoseSelectionV2} from '../ngs-local/sites/npcgen/build/npc-motion-selection.mjs';
export const machineTokenConfigured=validMachineToken;
// Only call with the server-resolved participant, never browser-supplied roles.
export const spaceQueueParticipant=grant=>grant?.projectId==='binari'&&
 ['owner','editor','viewer'].includes(grant.role);
import {isRetiredStandaloneBackground,retiredStandaloneBackgroundReason,backgroundAnimationUpscaleType,cinematicCropType,cinematicUpscaleType,cinematicSequenceType,cinematicPlaybackUpdateType,cinematicSourceGenerateType,backgroundVisionType,backgroundAnimationType,cinematicSequencesRemoveType} from '../ngs-local/sites/npcgen/build/cinematic-sequence-contract.mjs';
import {cinematicType} from '../ngs-local/sites/npcgen/build/cinematic-contract.mjs';
import {propAction,propTypes,validPropActions} from '../ngs-local/sites/npcgen/build/prop-workspace-contract.mjs';
const queue='/api/requests',session='/__npcgen_session',machinePath='/api/space-machine-mcp';
const chunkTool='ngs_file_sync_file_chunk',small=32*1024;
const deploymentStatusTool=Object.freeze({name:'space_ngs_deployment_status',
 description:'Read the NGS canonical source revision currently serving this request and the last publication time when verified.',
 inputSchema:{type:'object',properties:{},additionalProperties:false}});
const validCommit=value=>typeof value==='string'&&value.length===40&&/^[0-9a-f]{40}$/.test(value);
const chunkRpc=4*Math.ceil(1024*1024/3)+32*1024;
const privateHeaders={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'};
const json=(value,status=200,commitSha)=>Response.json(value,{status,headers:{...privateHeaders,
 ...(validCommit(commitSha)?{'X-NGS-Commit-Sha':commitSha}:{})}});
const fail=(status,error)=>json({error},status);
const need=(allowed,status=400,code='SPACE_REQUEST_INVALID')=>{if(!allowed)throw Object.assign(Error(code),{status});};
const postJSON=req=>/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers.get('content-type')??'');
const utf8=new TextEncoder();
const hex=buffer=>Array.from(new Uint8Array(buffer),v=>v.toString(16).padStart(2,'0')).join('');
const hash=async v=>hex(await crypto.subtle.digest('SHA-256',utf8.encode(v)));
// Called only after Sites admits the signed-in user. The private team roster
// affects workspace access, not Site ownership or the master-concept grant.
export async function spaceWorkspacePrincipal(user,editorHashes,legacy){
 const email=typeof user?.email==='string'&&user.email.length<=320&&user.email.trim().toLowerCase();
 if(email&&Array.isArray(editorHashes)&&editorHashes.includes(await hash(email)))return {projectId:'binari',role:'editor'};
 return legacy(user);
}
// A signed-in project participant has the same workspace grant regardless of role.
export async function authorizeSpaceQueueWrite(user,participant){
 try { return spaceQueueParticipant(await participant(user)); }
 catch { return false; }
}
async function body(req,max){
 need(postJSON(req),415,'JSON_REQUIRED');
 const size=req.headers.get('content-length');
 need(size===null||/^\d{1,9}$/.test(size)&&Number(size)<=max,413,'SPACE_BODY_TOO_LARGE');
 const reader=req.body?.getReader();need(reader);
 const decoder=new TextDecoder('utf-8',{fatal:true});let raw='',read=0;
 try{
  while(true){
   const next=await reader.read();if(next.done)break;
   read+=next.value.length;need(read<=max,413,'SPACE_BODY_TOO_LARGE');
   raw+=decoder.decode(next.value,{stream:true});
  }
  return {value:JSON.parse(raw+decoder.decode()),read};
 }catch(error){if(error?.status)throw error;throw Object.assign(Error('SPACE_REQUEST_INVALID'),{status:400});}
 finally{void reader.cancel().catch(()=>{});}
}
const responseError=error=>{
 const status=[400,401,403,404,405,409,410,413,415].includes(error?.status)?error.status:503;
 return fail(status,status===503?'SPACE_QUEUE_UNAVAILABLE':error.message);
};
const rpc=(id,result,commitSha)=>json({jsonrpc:'2.0',id,result},200,commitSha);
const rpcResult=(id,value,isError=false,commitSha)=>rpc(id,{content:[{type:'text',text:JSON.stringify(value)}],structuredContent:value,isError},commitSha);
const rpcError=(id,code,message)=>json({jsonrpc:'2.0',id,error:{code,message}});
const idOK=id=>typeof id==='string'&&id.length<=128||Number.isSafeInteger(id);
const fields=(v,keys)=>record(v)&&Object.keys(v).every(k=>keys.includes(k));

/** No machine request falls through to visitor MCP, even with an invalid token. */
export async function machineResponse(request,{db,secret,fileReplica,fileTools=[],commitSha}={}){
 const url=new URL(request.url),supplied=request.headers.get('X-NGS-Machine-Token');
 const whole=url.pathname===wholeFileSyncPath;
 if(!whole&&url.pathname!==machinePath)return supplied===null?null:fail(404,'SPACE_MACHINE_ROUTE_NOT_FOUND');
 if(url.search||request.method!=='POST')return fail(404,'SPACE_MACHINE_ROUTE_NOT_FOUND');
 if(request.headers.has('Origin')||request.headers.has('Sec-Fetch-Site')||
    request.headers.has('Access-Control-Request-Method'))return fail(403,'SPACE_MACHINE_BROWSER_DENIED');
 if(!await sameToken(supplied,secret))return fail(403,'SPACE_MACHINE_AUTH_REQUIRED');
 if(whole){
  if(typeof fileReplica?.receiveWholeFile!=='function')return fail(503,'NGS_FILE_SYNC_UNAVAILABLE');
  try{
   const args=parseWholeFileHeaders(name=>request.headers.get(name));
   const bytes=request.body??new ReadableStream({start:c=>c.close()});
   return json(await fileReplica.receiveWholeFile(args,bytes));
  }catch(e){
   const failure=wholeFileError(e);
   return fail(failure.status,failure.error);
  }
 }

 try{
  const configuredFileTools=fileReplica?fileTools:[];
  const names=new Set(configuredFileTools.map(x=>x.name));
  const {value:message,read}=await body(request,chunkRpc);
  need(fields(message,['jsonrpc','id','method','params'])&&message.jsonrpc==='2.0'&&typeof message.method==='string'&&
    (!Object.hasOwn(message,'id')||idOK(message.id)));
  const {id,method,params}=message;
  if(read>small)need(method==='tools/call'&&params?.name===chunkTool&&names.has(chunkTool),413,'SPACE_BODY_TOO_LARGE');
  if(id===undefined){
   return method==='notifications/initialized'&&(!params||exact(params,[]))?new Response(null,{status:202,headers:privateHeaders}):
    fail(400,'SPACE_REQUEST_INVALID');
  }
  if(method==='server/discover')return rpc(id,{supportedVersions:['2026-07-28'],capabilities:{tools:{}}});
  if(method==='initialize')return rpc(id,{protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'ngs-space-machine',version:'1'}});
  if(method==='ping')return rpc(id,{});
  if(method==='tools/list'&&(!params||fields(params,['_meta'])))return rpc(id,{tools:[...machineTools,deploymentStatusTool,...configuredFileTools]});
  if(method!=='tools/call')return rpcError(id,-32601,'Method not found');
  if(!fields(params,['name','arguments','_meta'])||typeof params.name!=='string'||!record(params.arguments))
   return rpcError(id,-32602,'Invalid tool or arguments');
  if(params.name===deploymentStatusTool.name){
   if(!exact(params.arguments,[]))return rpcError(id,-32602,'Invalid tool or arguments');
   // The compiled source stamp is the serving artifact, not a mutable Site env.
   // Sites control-plane activation is not available to this Worker.
   return rpcResult(id,{commitSha:validCommit(commitSha)?commitSha:null,deployedAt:null});
  }
  try{
   if(machineTools.some(tool=>tool.name===params.name))return rpcResult(id,await new SpaceRequestQueue(db).call(params.name,params.arguments),
    false,params.name==='space_requests_pending'?commitSha:undefined);
   if(fileReplica&&names.has(params.name))return rpcResult(id,await fileReplica.call(params.name,params.arguments));
   return rpcError(id,-32602,'Invalid tool or arguments');
  }catch(error){
   const status=Number.isInteger(error?.status)&&error.status>=400&&error.status<500?error.status:503;
   return rpcResult(id,{status,error:status===503?'SPACE_MACHINE_OPERATION_UNAVAILABLE':error.message},true);
  }
 }catch(error){return responseError(error);}
}
export async function browserQueueResponse(request,{db,secret,authorize,authorizeWrite,replicaReads=false,workspaceReady=false,releaseCapabilities,puzzleCoreVersion,npcBasicPortraitEnabled=false,poseSelectionV2Enabled=false,hasAudioSeparationSource,ttsVoiceAvailable,propActions,admitProp,cinematicEnabled=false,cinematicSequenceEnabled=false,cinematicPlaybackEnabled=false,cinematicSourceEnabled=false,backgroundGenerationEnabled=false,cinematicRemoveEnabled=false,cinematicSceneDeleteEnabled=false,propAnimationRemoveEnabled=false,admitPropAnimationRemove,admitCinematic,mapAssemblyGrant,admitMapAssembly}={}){
 const url=new URL(request.url);
 if(![queue,session].includes(url.pathname))return null;
 // Keep the exact existing session shape when the machine relay is disabled.
 if(!validMachineToken(secret))return null;
 const id=request.headers.get('oai-authenticated-user-id'),email=request.headers.get('oai-authenticated-user-email');
 if(!id||!email||id.length>200||email.length>320)return fail(401,'SIGN_IN_REQUIRED');
 try{
  need(typeof authorize==='function'&&await authorize({userId:id,email})===true,403,'PROJECT_OR_RESOURCE_DENIED');
  const actor=await hash(JSON.stringify(['space.queue.actor.v1',id])),tokens=await csrf(secret,actor),service=new SpaceRequestQueue(db);
  const activeProps=replicaReads&&workspaceReady&&validPropActions(propActions)&&typeof admitProp==='function'?propActions.filter(action=>Object.hasOwn(propTypes,action)):[];
  const nativeReady=replicaReads&&workspaceReady&&typeof admitCinematic==='function';
  const activeNpcBasic=replicaReads&&workspaceReady&&npcBasicPortraitEnabled===true;
  const activeCinematic=nativeReady&&cinematicEnabled===true;
  const activeSequence=nativeReady&&cinematicSequenceEnabled===true;
  const activePlayback=nativeReady&&cinematicPlaybackEnabled===true;
  const activeSource=nativeReady&&cinematicSourceEnabled===true;
  const activeBackground=false; // Archive playback remains read-only; no standalone authoring.
  const activeRemove=nativeReady&&cinematicRemoveEnabled===true;
  const activePropRemove=replicaReads&&workspaceReady&&propAnimationRemoveEnabled===true&&typeof admitPropAnimationRemove==='function';
  const participant={userId:id,email};
  const workspaceCapabilities=async writable=>replicaReads&&workspaceReady&&typeof mapAssemblyGrant==='function'
   ?spaceMapAssemblyCapabilities(await mapAssemblyGrant(participant),writable&&typeof admitMapAssembly==='function',releaseCapabilities,cinematicSceneDeleteEnabled===true||releaseCapabilities?.cinematicDeleteEnabled===true):{};

  const ttsReady=()=>replicaReads&&workspaceReady&&typeof ttsVoiceAvailable==='function'&&ttsVoiceAvailable(participant);

  if(url.pathname===session){
   need(request.method==='GET'&&!url.search,405,'METHOD_NOT_ALLOWED');
   await service.ready();
   const requestWritable=typeof authorizeWrite==='function'&&await authorizeWrite({userId:id,email})===true;
   const releasedSession=Object.fromEntries(Object.entries(releaseCapabilities??{}).filter(([key])=>!workspaceProjectWriteActions.includes(key)&&!['backgroundVisionEnabled','backgroundAnimationEnabled','backgroundAnimationUpscaleEnabled'].includes(key)));
   return json({state:'authenticated',backend:'space',readOnly:!replicaReads,queueEnabled:true,requestWritable,...(requestWritable&&replicaReads&&workspaceReady?{audioFullLengthEnabled:true}:{}),...(requestWritable&&activeCinematic?{cinematicEnabled:true}:{}),...(requestWritable&&activeSequence?{cinematicSequenceEnabled:true}:{}),...(requestWritable&&activePlayback?{cinematicPlaybackEnabled:true}:{}),...(requestWritable&&activeSource?{cinematicSourceEnabled:true}:{}),...(requestWritable&&activeBackground?{backgroundVisionEnabled:true,backgroundAnimationEnabled:true}:{}),...(requestWritable&&activeRemove?{cinematicRemoveEnabled:true}:{}),...(requestWritable&&activePropRemove?{propAnimationRemoveEnabled:true}:{}),...(requestWritable&&activeProps.length?{propActions:activeProps}:{}),...(replicaReads&&workspaceReady?{workspaceReady:true}:{}),...(requestWritable&&activeNpcBasic?{npcBasicPortraitEnabled:true}:{}),...(requestWritable&&replicaReads&&workspaceReady&&poseSelectionV2Enabled===true?{poseSelectionV2Enabled:true}:{}),...(requestWritable&&replicaReads&&workspaceReady&&typeof hasAudioSeparationSource==='function'?{audioSeparationEnabled:true}:{}),...await workspaceCapabilities(requestWritable),...(requestWritable&&await ttsReady()?{ttsVoiceEnabled:true}:{}),...(requestWritable&&replicaReads&&workspaceReady&&releaseCapabilities?releasedSession:{}),...(requestWritable&&replicaReads&&workspaceReady&&puzzleCoreVersion?{puzzleCoreVersion}:{}),...tokens});
  }
  if(request.method==='GET'){
   if(!url.search)return json(await service.browserSummary(actor));
   const keys=[...url.searchParams.keys()];
   need(keys.length===1&&keys[0]==='queueId');
   return json(await service.browserStatus(actor,url.searchParams.get('queueId')));
  }
  need(request.method==='POST'&&!url.search,405,'METHOD_NOT_ALLOWED');
  need(request.headers.get('Origin')===url.origin,403,'ORIGIN_FORBIDDEN');
  need(typeof authorizeWrite==='function'&&await authorizeWrite({userId:id,email})===true,403,'SPACE_QUEUE_WRITE_NOT_GRANTED');
  need(await sameToken(request.headers.get('X-NPCGen-Csrf'),tokens.csrfToken)&&
    request.headers.get('X-NPCGen-Frontend-Context')===tokens.contextId,403,'CSRF_INVALID');
  const {value,read}=await body(request,Math.max(motionRequestMaxBytes,authoringPacketBytes));
  need(!retiredNpcPlanningType(value?.requestType),410,retiredNpcPlanningReason);
  need(!isRetiredStandaloneBackground(value?.requestType),410,retiredStandaloneBackgroundReason);
  need(value?.requestType!=='motion-preset.convert-2d',410,'NGS_MOTION_PRESET_CONVERT_2D_RETIRED');
  const motion=value?.requestType===motionPresetGenerateType;
  if(motion)need(read<=motionRequestMaxBytes&&validMotionPresetGenerate(value.payload),400,'NGS_MOTION_PRESET_GENERATE_PAYLOAD_INVALID');
  const mapAction=mapAssemblyAction(value?.requestType,value?.payload);
  need(motion||sceneSaveCommand(value)||read<=64*1024&&(mapAction||read<=small),413,'SPACE_BODY_TOO_LARGE');
  if(mapAction){
   need(validSpaceMapAssemblyCommand(value.requestType,value.payload),400,
    value.requestType===titleType?'NGS_TITLE_GENERATE_PAYLOAD_INVALID':'SPACE_REQUEST_INVALID');
   const caps=await workspaceCapabilities(true);
   need(caps[mapAction]===true,403,'SPACE_MAP_ASSEMBLY_ACTION_DENIED');
   if(mapAction==='cinematicDeleteEnabled')need(value.payload.target.path==='scenes/'+value.payload.expected.sourceSha256||
    validCinematicSequenceFolderDelete(value.payload),400,'SPACE_REQUEST_INVALID');
   await admitMapAssembly(participant,value);
  }

  if(value?.requestType==='npc.animation.regenerate'&&isPoseSelectionV2(value.payload?.schemaVersion))
   need(replicaReads&&workspaceReady&&poseSelectionV2Enabled===true,404,'NPC_POSE_SELECTION_V2_UNAVAILABLE');
  const cinematicCapabilities={[cinematicType]:activeCinematic,[cinematicSequenceType]:activeSequence,[cinematicCropType]:nativeReady&&releaseCapabilities?.cinematicCropEnabled===true,[cinematicUpscaleType]:nativeReady&&releaseCapabilities?.cinematicUpscaleEnabled===true,[backgroundAnimationUpscaleType]:activeBackground&&releaseCapabilities?.backgroundAnimationUpscaleEnabled===true,[cinematicPlaybackUpdateType]:activePlayback,[cinematicSourceGenerateType]:activeSource,[backgroundVisionType]:activeBackground,[backgroundAnimationType]:activeBackground,[cinematicSequencesRemoveType]:activeRemove};
  if(Object.hasOwn(cinematicCapabilities,value?.requestType)){
   need(cinematicCapabilities[value.requestType],404,'CINEMATIC_GENERATION_UNAVAILABLE');
   await admitCinematic({userId:id,email},value);
  }
  if(value?.requestType==='prop.animation.remove'){
   need(activePropRemove,404,'PROP_WORKSPACE_ACTION_UNAVAILABLE');
   await admitPropAnimationRemove({userId:id,email},value);
  }
  const action=propAction(value?.requestType);
  if(action){
   need(activeProps.includes(action),404,'PROP_WORKSPACE_ACTION_UNAVAILABLE');
   await admitProp({userId:id,email},value,activeProps);
  }
  if(value?.requestType===ttsDialogueType){
   need((await workspaceCapabilities(true)).actorEnabled===true,403,'SPACE_QUEUE_WRITE_NOT_GRANTED');
   need(validTtsDialoguePayload(value.payload),400,'NGS_AUDIO_TTS_PAYLOAD_INVALID');
  }
  if(value?.requestType===ttsVoiceType){
   need(await ttsReady(),403,'NGS_AUDIO_TTS_UNAVAILABLE');
   need(validTtsVoicePayload(value.payload),400,'NGS_AUDIO_TTS_PAYLOAD_INVALID');
  }
  if(value?.requestType===audioSeparationType){
   need(replicaReads&&workspaceReady&&typeof hasAudioSeparationSource==='function',404,'AUDIO_SEPARATION_UNAVAILABLE');
   need(validAudioSeparationPayload(value.payload),400,'NGS_AUDIO_SEPARATE_PAYLOAD_INVALID');
   need(await hasAudioSeparationSource(value.payload),404,'AUDIO_SEPARATION_SOURCE_NOT_FOUND');
  }
  return json(await service.enqueue(actor,value),202);
 }catch(error){return responseError(error);}
}
