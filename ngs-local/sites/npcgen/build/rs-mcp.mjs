import {npcImageDesignType,validNpcImageDesign,validNpcPropReference} from './npc-image-design-contract.mjs';
import {motionPresetGenerateType,motionRequestMaxBytes,validMotionPresetGenerate} from './motion-preset-generate.mjs';
import {npcSpriteType,validNpcSpriteRequest,npcSpriteUpscaleType,validNpcSpriteUpscaleRequest} from './npc-spritesheet-contract.mjs';
import {backgroundLayerTypes,validBackgroundLayerCommand,adaptiveLayerType,validAdaptiveLayerRequest} from './background-layer-request-contract.mjs';
import {npcI2vType} from './npc-i2v-contract.mjs';
import {eightType} from './portrait-eight-contract.mjs';
import {titleType,validTitleGenerate} from './title-contract.mjs';
import {fileUpdateType,spriteUpdateRoot,assemblyUpdateRoot,isSceneAssemblyUpdate,validFileUpdate,spriteRedrawType as npcSpriteRedrawType,validSpriteRedraw} from './file-update-envelope.mjs';
import {mapStartRoot,runtimeMapStartRoot,mapPortalTarget,validMapPortalContent} from './map-start-contract.mjs';
import {storyTypes,validStoryRequest} from './story-contract.mjs';
import {actorTypes,validActorRequest} from './actor-contract.mjs';
import {validAssemblyOutro,assemblyTypes,validAssemblyTrailLinks,validStoryFlow} from './assembly-contract.mjs';
// Accept the reference-rendered spirit-v2 pipeline as well as frozen spirit-v1 queue rows.
import {fileDeleteType} from './prop-folder-delete-contract.mjs';
/** Same-Mac NGS queue -> existing official Request Service, both over MCP. */
import {createNgsHealthRelay} from './rs-ops-ngs-health.mjs';
import {startOpsHealthReport} from './local-ops-health-report.mjs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {setTimeout as pause} from 'node:timers/promises';
import {loopbackJsonMCP} from './folder-mcp-loopback.mjs';
import {createSpaceMachineMcp,spaceMachineConfiguration} from './space-machine-mcp.mjs';

const rsTool='request_submit',spaceRsTool='request_submit_space';
const projectId='binari',limit=16;
const cardTypes=new Set(['concept.category.workflow','card.character.generate','card.frame.generate','card.original.generate','card.variant.generate','deck.overview.generate','deck.card-detail.generate']);
const storedStatuses=new Set(['registered','planned','completed','failed','cancelled']);
import {backgroundAnimationUpscaleType,validBackgroundAnimationUpscale,cinematicNewTypes,cinematicUpscaleType,validCinematicUpscale,backgroundVisionType,backgroundAnimationType,backgroundAnimationSchema,splitBackgroundAnimationSchema,priorBackgroundAnimationSchema,validBackgroundAnimation,validBackgroundVisionRequest,cinematicSourceGenerateType,validCinematicSourceGenerate} from './cinematic-sequence-contract.mjs';
import {cinematicType} from './cinematic-contract.mjs';
import {propTypes} from './prop-workspace-contract.mjs';
// Release together with map-contract.mjs: the relay checks map.generate v2 stage
// options and optional start points, as well as older map and collider packets.
// Relay v3 map decoration candidates and authored spirit puzzle metadata unchanged.
import {mapTypes} from './map-contract.mjs';
import {validWorkspaceMapAssemblyCommand} from './workspace-map-assembly-admission.mjs';
import {backgroundPlacementRoot,validateBackgroundPlacement} from './background-layer-placement-contract.mjs';
import {uiSchemas,validUiRequest} from './ui-asset-contract.mjs';
// Request Service owns request family payload admission. Do not import a new relay dependency.
// This relay runs from a separately installed release. Do not start with a
// mismatched shared contract that would silently reject Character Design rows.
const characterDesignRequest='character.design';
const characterContractProbe={schemaVersion:'ngs.character-design',projectId:'binari',action:'generate',
 title:'Contract probe',intent:'Validate the active character request shape',source:null,sourceNpcId:null};
if(!storyTypes.includes(characterDesignRequest)||!validStoryRequest(characterContractProbe,characterDesignRequest)||
 validStoryRequest({...characterContractProbe,category:null},characterDesignRequest))
 throw Error('NGS_RS_CHARACTER_DESIGN_CONTRACT_MISSING');
const npcLinkProbe={...characterContractProbe,action:'link-npc',source:{id:'request.official.'+'6'.repeat(64),revision:1,
 officialRequestId:'request.official.'+'6'.repeat(64)},imageNpcIds:['npc.relay-contract-probe']};
if(!validStoryRequest(npcLinkProbe,characterDesignRequest)||
 validStoryRequest({...npcLinkProbe,imageNpcIds:['npc.relay-contract-probe','npc.relay-contract-probe']},characterDesignRequest))
 throw Error('NGS_RS_CHARACTER_IMAGE_LINK_CONTRACT_MISSING');
const storyPatchProbe={schemaVersion:'ngs.story-update.v1',projectId:'binari',storyId:'request.official.'+'7'.repeat(64),
 expectedRevision:1,expectedOfficialRequestId:'request.official.'+'7'.repeat(64),characterReferences:[]};
if(!validStoryRequest(storyPatchProbe,'story.update')||validStoryRequest({...storyPatchProbe,script:{}},'story.update'))
 throw Error('NGS_RS_STORY_REFERENCE_CONTRACT_MISSING');
const {characterReferences:_characterProbe,...storyPropBase}=storyPatchProbe;
if(!validStoryRequest({...storyPropBase,propReferences:['ritual-jar']},'story.update')||
 validStoryRequest({...storyPropBase,propReferences:['../outside']},'story.update'))
 throw Error('NGS_RS_STORY_PROP_REFERENCE_CONTRACT_MISSING');
if(!validStoryRequest({...storyPropBase,backgroundReferences:['background.layers.'+'a'.repeat(64)]},'story.update')||
 validStoryRequest({...storyPropBase,backgroundReferences:['wrong-family']},'story.update'))
 throw Error('NGS_RS_STORY_BACKGROUND_REFERENCE_CONTRACT_MISSING');
// RS has a separately installed bundle. Reject a release that paired this
// relay with the older background-ID scene contract instead of deferring saves.
const mapContractState='state-4765e24e-be60-400e-b5de-0cacc89f7342';
const mapContractId='map.instance.'+'a'.repeat(64);
const mapContractScene={
 schemaVersion:'ngs.file-update.v1',projectId,target:{root:assemblyUpdateRoot,path:'new',kind:'scene-graph'},
 expected:{revision:0,officialRequestId:null},
 content:{title:'Map contract probe',initialMainStateId:mapContractState,
  mainStates:[{id:mapContractState,title:'Start',x:0,y:0,entryStateId:null,exitStateId:null,subStates:[],subTransitions:[]}],
  mainTransitions:[],references:[],storyId:storyPatchProbe.storyId,dialogueBindings:[],actorBindings:[],
  maps:[],mapBindings:[{stateId:mapContractState,mapId:mapContractId}]}};
if(!validFileUpdate(mapContractScene)||validFileUpdate({...mapContractScene,content:{...mapContractScene.content,
  mapBindings:[{stateId:mapContractState,backgroundId:'background.layers.'+'a'.repeat(64)}]}}))
 throw Error('NGS_RS_LOGICAL_MAP_CONTRACT_MISSING');
// The request relay is installed independently. Fail at startup if its
// co-installed envelope predates independent player Actor frame references.
const actorFrameProbeId='actor-frame-'+'a'.repeat(32);
const actorFrameProbe={...mapContractScene,content:{...mapContractScene.content,maps:[],mapBindings:[],
 defaultPlayerActorFrameId:actorFrameProbeId,
 playerActorFrames:[{id:actorFrameProbeId,title:'Start Actor',actorId:storyPatchProbe.storyId}],
 mainStates:[{...mapContractScene.content.mainStates[0],playerActorFrameId:actorFrameProbeId}]}};
if(!validFileUpdate(actorFrameProbe)||validFileUpdate({...actorFrameProbe,content:{...actorFrameProbe.content,playerActorFrames:[]}}))
 throw Error('NGS_RS_PLAYER_ACTOR_FRAME_CONTRACT_MISSING');

// World Actors have an independent save contract. Verify the relay's own
// running copy, not the NGS UI bundle already serving this contract.
const worldActorProbeFrame={id:'world-actor-frame-'+'a'.repeat(32),title:'World Actor',
 actorId:storyPatchProbe.storyId,placement:{mapId:mapContractId,x:510,y:699,facing:'s',memoryId:'market-probe'}};
const worldActorProbe={...actorFrameProbe,content:{...actorFrameProbe.content,worldActorFrames:[worldActorProbeFrame]}};
if(!validFileUpdate(worldActorProbe)||
 validFileUpdate({...worldActorProbe,content:{...worldActorProbe.content,worldActorFrames:[
  {...worldActorProbeFrame,placement:{...worldActorProbeFrame.placement,y:1001}}]}}))
 throw Error('NGS_RS_WORLD_ACTOR_FRAME_CONTRACT_MISSING');

const formalPlaybackProbe={...mapContractScene,content:{...mapContractScene.content,
 playback:{schemaVersion:'ngs.scene-playback.v1',actions:[],propRecipes:[],audioCues:[]}}};
if(!validFileUpdate(formalPlaybackProbe))
 throw Error('NGS_RS_FORMAL_PLAYBACK_CONTRACT_MISSING');
// This entry point is installed independently. Check its co-installed wire
// contract before polling, so scene-edge saves cannot be silently rejected.
const sceneTriggerRoot='state-46a41de5-97c1-49f0-bbec-16c36f95692d';
const sceneTriggerNext='state-55bf86c9-78bd-44b8-8d06-9abd0ef9804d';
const sceneTriggerProbe=trigger=>({...formalPlaybackProbe,content:{...formalPlaybackProbe.content,
 mainStates:[{...formalPlaybackProbe.content.mainStates[0],
   entryStateId:sceneTriggerRoot,exitStateId:sceneTriggerNext,
   subStates:[{id:sceneTriggerRoot,title:'Puzzle start',x:0,y:0},{id:sceneTriggerNext,title:'Puzzle end',x:1,y:1}],
   subTransitions:[{from:sceneTriggerRoot,to:sceneTriggerNext,trigger}]}]}});
if(!validFileUpdate(sceneTriggerProbe({type:'puzzle-signal',puzzleId:'puzzle-contract',signal:'purchase-open'}))||
 validFileUpdate(sceneTriggerProbe({type:'unsupported-signal'})))
 throw Error('NGS_RS_SCENE_SIGNAL_CONTRACT_MISSING');

// This is a wire probe, not a projected legacy graph: puzzle state and
// dialogue data appear only in the independent scene, and the host only links.
const puzzleSceneEntry='state-12345678-1111-4111-8111-111111111111';
const puzzleSceneDone='state-12345678-2222-4222-8222-222222222222';
const puzzleSceneContinue='state-12345678-3333-4333-8333-333333333333';
const independentPuzzleProbe={...formalPlaybackProbe,content:{...formalPlaybackProbe.content,
 mainStates:[{...formalPlaybackProbe.content.mainStates[0],entryStateId:sceneTriggerRoot,exitStateId:puzzleSceneContinue,
  subStates:[{id:sceneTriggerRoot,title:'Start',x:0,y:0},{id:sceneTriggerNext,title:'Return',x:3,y:0},{id:puzzleSceneContinue,title:'Continue',x:4,y:0}],
  subTransitions:[{from:sceneTriggerNext,to:puzzleSceneContinue}]}],
 playback:{...formalPlaybackProbe.content.playback,actions:[{type:'memory',stateId:sceneTriggerRoot,
  params:{id:'market-probe',puzzleSceneId:'market-probe-scene',triggerProp:'stored-prop',returnStateId:sceneTriggerNext,continuationStateId:puzzleSceneContinue}}]},
 puzzleScenes:[{id:'market-probe-scene',title:'Independent puzzle scene',entryStateId:puzzleSceneEntry,completionStateId:puzzleSceneDone,
  states:[{id:puzzleSceneEntry,title:'Puzzle start',x:1,y:0},{id:puzzleSceneDone,title:'Puzzle end',x:2,y:0}],
  transitions:[{from:puzzleSceneEntry,to:puzzleSceneDone,trigger:{type:'dialogue-complete'}}],
  dialogueBindings:[{id:'dialogue-'+puzzleSceneEntry,stateId:puzzleSceneEntry,trigger:'onEnter',presentation:'portrait',
   lines:[{dialogueId:storyPatchProbe.storyId,revision:1,officialRequestId:storyPatchProbe.storyId,lineId:'line-1'}]}],
  puzzle:{type:'market',params:{graphControl:true,coins:0,props:[],stateBridge:{},noticeStates:[]}}}]}};
const duplicateIndependentPuzzle=structuredClone(independentPuzzleProbe);
duplicateIndependentPuzzle.content.mainStates[0].subStates.push(independentPuzzleProbe.content.puzzleScenes[0].states[0]);
if(!validFileUpdate(independentPuzzleProbe)||validFileUpdate(duplicateIndependentPuzzle))
 throw Error('NGS_RS_INDEPENDENT_PUZZLE_SCENE_CONTRACT_MISSING');

// The independently installed relay must accept mounted craft scenes before
// reading its queue. This probe consumes the same wire shape as Local/Space.
const mechanicsMountProbe=structuredClone(independentPuzzleProbe);
const mechanicsScope=mechanicsMountProbe.content.puzzleScenes[0];
const mechanicsPlacement='prop-'+'a'.repeat(32);
mechanicsMountProbe.content.playback.actions=[];
mechanicsMountProbe.content.mapObjects={props:[{id:mechanicsPlacement,title:'Contract work surface',
 propDocumentId:storyPatchProbe.storyId,mapId:mapContractId,x:10,y:20,behavior:'inspect'}],zones:[],events:[]};
mechanicsScope.puzzle={type:'mechanics',params:{mechanics:[{id:'cut-probe',stateId:puzzleSceneEntry,
 placementId:mechanicsPlacement,kind:'cut',settings:{cut:{assistRadius:16}},completedSignal:'paper-ready'}],
 placements:[{placementId:mechanicsPlacement,size:{width:60,height:50},collision:'none',initialState:'ready',
  states:[{id:'ready',disabled:false},{id:'finished',disabled:true}]}],
 propEffects:[{stateId:puzzleSceneDone,placementId:mechanicsPlacement,propState:'finished'}]}};
mechanicsScope.dialogueBindings=[];
mechanicsScope.transitions[0].trigger={type:'puzzle-signal',puzzleId:'cut-probe',signal:'paper-ready'};
mechanicsMountProbe.content.puzzleMounts=[{id:'craft-mount-probe',puzzleSceneId:mechanicsScope.id,
 stateId:sceneTriggerRoot,triggerProp:mechanicsPlacement,returnStateId:sceneTriggerNext,continuationStateId:puzzleSceneContinue}];
const unmappedMechanic=structuredClone(mechanicsMountProbe);
unmappedMechanic.content.puzzleScenes[0].transitions[0].trigger.signal='missing-port';
if(!validFileUpdate(mechanicsMountProbe)||validFileUpdate(unmappedMechanic))
 throw Error('NGS_RS_AUTHORED_MECHANICS_CONTRACT_MISSING');

// Puzzle-owned reactions carry an authored trigger and pinned dialogue; they
// are not projected into the host or routed through a synthetic state.
const puzzleReactionProbe=structuredClone(independentPuzzleProbe);
const probePuzzle=puzzleReactionProbe.content.puzzleScenes[0];
probePuzzle.reactions=[{id:'market-reaction-probe',title:'Keep current phase',stateId:puzzleSceneEntry,
 trigger:{type:'prop-button',propId:'probe-prop',buttonIndex:1,propState:'lining-checked'},
 dialogue:{presentation:'portrait',lines:probePuzzle.dialogueBindings[0].lines}}];
const invalidPuzzleReaction=structuredClone(puzzleReactionProbe);
invalidPuzzleReaction.content.puzzleScenes[0].reactions[0].stateId=sceneTriggerRoot;
if(!validFileUpdate(puzzleReactionProbe)||validFileUpdate(invalidPuzzleReaction))
 throw Error('NGS_RS_PUZZLE_REACTION_CONTRACT_MISSING');

// Typed state output is separate from the authored button's label and does
// not address the main scene directly.
const buttonStateProbe=structuredClone(puzzleReactionProbe);
const buttonStatePuzzle=buttonStateProbe.content.puzzleScenes[0];
const probeButton={id:'inspect-buy',label:'사기',index:1,initialState:'idle',action:{type:'set-button-state',stateId:'pressed'}};
buttonStatePuzzle.puzzle.params.props=[{id:'probe-prop',inspection:{buttons:[probeButton]}}];
buttonStatePuzzle.puzzle.params.stateBridge={unlock:{propId:'probe-prop',buttonIndex:1,buttonState:'pressed'}};
buttonStatePuzzle.reactions[0].trigger={type:'prop-button-state',propId:'probe-prop',buttonIndex:1,state:'pressed'};
const invalidButtonState=structuredClone(buttonStateProbe);
invalidButtonState.content.puzzleScenes[0].puzzle.params.props[0].inspection.buttons[0].action.stateId='idle';
if(!validFileUpdate(buttonStateProbe)||validFileUpdate(invalidButtonState))
 throw Error('NGS_RS_INDEXED_PUZZLE_BUTTON_STATE_CONTRACT_MISSING');

// Keep prop document actions in the independently deployed relay's startup contract.
const propDocumentRequest='prop.document',propDocId='request.official.'+'a'.repeat(64);
const propDocProbe={schemaVersion:'ngs.prop-document',projectId,title:'Prop contract probe',
 intent:'Validate the active prop document shape',action:'generate',source:null};
const propDocPin={id:propDocId,revision:1,officialRequestId:propDocId};
const propImagePatchProbe={...propDocProbe,action:'link-images',source:propDocPin,imagePropIds:['ritual-jar']};
if(!storyTypes.includes(propDocumentRequest)||!validStoryRequest(propDocProbe,propDocumentRequest)||
 !validStoryRequest({...propDocProbe,action:'regenerate',source:propDocPin},propDocumentRequest)||
 !validStoryRequest(propImagePatchProbe,propDocumentRequest)||
 !validStoryRequest({...propImagePatchProbe,imagePropIds:[]},propDocumentRequest)||
 validStoryRequest({...propImagePatchProbe,imagePropIds:['../outside']},propDocumentRequest)||
 !validStoryRequest({...storyPropBase,propDocumentReferences:[propDocId]},'story.update')||
 validStoryRequest({...storyPropBase,propDocumentReferences:['ritual-jar']},'story.update'))
 throw Error('NGS_RS_PROP_DOCUMENT_CONTRACT_MISSING');
// A stale admitted relay silently defers new chapter packets. Test both bare
// creation and pinned in-place regeneration before starting the polling loop.
const parentChapterId='request.official.'+'1'.repeat(64),childChapterId='request.official.'+'2'.repeat(64);
const chapterProbe={schemaVersion:'ngs.story-derive',projectId:'binari',title:'Chapter contract probe',
 intent:'Validate Markdown-only chapter relay',
 design:{kind:'chapter',story:{id:parentChapterId,revision:1,officialRequestId:parentChapterId},chapter:null}};
if(!validStoryRequest(chapterProbe,'story.derive')||!validStoryRequest({...chapterProbe,storyId:childChapterId,
 expectedRevision:1,expectedOfficialRequestId:childChapterId},'story.derive')||
 validStoryRequest({...chapterProbe,cast:[]},'story.derive'))throw Error('NGS_RS_CHAPTER_MARKDOWN_CONTRACT_MISSING');
// Refuse a stale relay bundle that would discard valid Markdown dialogue requests.
const dialogueProbe={...chapterProbe,design:{...chapterProbe.design,kind:'dialogue',
 chapter:{id:childChapterId,revision:1,officialRequestId:childChapterId}}};
if(!validStoryRequest(dialogueProbe,'story.derive')||
 validStoryRequest({...dialogueProbe,cast:[]},'story.derive')||
 validStoryRequest({...dialogueProbe,design:{...dialogueProbe.design,chapter:null}},'story.derive'))
 throw Error('NGS_RS_DIALOGUE_MARKDOWN_CONTRACT_MISSING');
const planRegenerateProbe={...characterContractProbe,action:'regenerate-plan',parentId:'request.official.'+'8'.repeat(64),
 source:{id:'request.official.'+'9'.repeat(64),revision:1,officialRequestId:'request.official.'+'9'.repeat(64)}};
if(!validStoryRequest(planRegenerateProbe,characterDesignRequest)||
 validStoryRequest({...planRegenerateProbe,parentId:planRegenerateProbe.source.id},characterDesignRequest))
 throw Error('NGS_RS_CHARACTER_PLAN_REGENERATION_CONTRACT_MISSING');
const workspaceMutations=new Set([...mapTypes,...assemblyTypes,fileUpdateType]);
const kinds=new Set([npcImageDesignType,...backgroundLayerTypes,adaptiveLayerType,npcI2vType,npcSpriteType,npcSpriteRedrawType,npcSpriteUpscaleType,eightType,titleType,...Object.keys(uiSchemas),cinematicType,...cinematicNewTypes,...Object.values(propTypes),...mapTypes,...assemblyTypes,...actorTypes,...storyTypes,fileDeleteType,fileUpdateType,'prop.animation.remove','npc.portrait.regenerate','npc.animation.regenerate','npc.animation.generate-named','concept.category.workflow','audio.generate','audio.effect.generate','audio.tts.voice.generate','audio.tts.dialogue.generate','audio.delete','audio.separate',motionPresetGenerateType]);
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const queueId=(v,source)=>typeof v==='string'&&v.length===46&&v.startsWith('ngs.'+source+'.')&&uuid.test(v.slice(10));
const officialIdFor=(key,sourceId,owner=projectId)=>'request.official.'+createHash('sha256').update(JSON.stringify(['request.official.v1',sourceId,owner,key])).digest('hex');
const falseReceipt=()=>Error('NGS_RS_RECEIPT_UNCONFIRMED');
const localUnavailable=()=>Error('NGS_RS_MCP_UNAVAILABLE');
const invalid=()=>Error('NGS_REQUEST_QUEUE_RESPONSE_INVALID');
const definitive=new Map([
 ['NPC_PLANNING_WORKFLOW_RETIRED',410],
 ['NGS_STORY_PAYLOAD_INVALID',400],['STORY_REVISION_CONFLICT',409],
 ['NGS_ACTOR_PAYLOAD_INVALID',400],['ACTOR_REVISION_CONFLICT',409],
 ['NGS_NPC_SPRITESHEET_PAYLOAD_INVALID',400],['NGS_NPC_SPRITESHEET_FRAME_REDRAW_INVALID',400],
 ['NGS_NPC_I2V_UNAVAILABLE',503],['NGS_NPC_I2V_PAYLOAD_INVALID',400],
 ['NGS_NPC_PORTRAIT_SIX_WAY_REQUIRED',410],
 ['NGS_NPC_EIGHT_WAY_INVALID',400],['NGS_NAMED_PORTRAIT_INVALID',400],['NGS_TITLE_GENERATE_PAYLOAD_INVALID',400],['NGS_FILE_UPDATE_PAYLOAD_INVALID',400],['NGS_MAP_PAYLOAD_INVALID',400],['NGS_CINEMATIC_PAYLOAD_INVALID',400],['CINEMATIC_PLAYBACK_REVISION_CONFLICT',409],['CINEMATIC_SOURCE_NOT_FOUND',404],
 ['REQUEST_SUBMIT_INVALID',400],['NGS_ONE_STOP_PAYLOAD_INVALID',400],['NGS_NPC_ANIMATION_REGENERATE_PAYLOAD_INVALID',400],['NGS_NPC_PORTRAIT_REGENERATE_PAYLOAD_INVALID',400],['NPC_PORTRAIT_EDIT_TARGET_NOT_FOUND',404],['NPC_PORTRAIT_EDIT_SOURCE_NOT_FOUND',409],['NGS_CONCEPT_CATEGORY_PAYLOAD_INVALID',400],
 ['NGS_NPC_ANIMATION_SCALE_RETIRED',410],['NGS_NPC_ANIMATION_GENERATE_VERSION_RETIRED',410],['NGS_FILE_DELETE_PAYLOAD_INVALID',400],['NGS_NPC_ANIMATION_GENERATE_PAYLOAD_INVALID',400],
 ['NGS_NPC_PLANNING_ADD_PAYLOAD_INVALID',400],['NGS_NPC_PLANNING_UPDATE_PAYLOAD_INVALID',400],
 ['NGS_AUDIO_GENERATE_PAYLOAD_INVALID',400],['NGS_AUDIO_EFFECT_PAYLOAD_INVALID',400],['NGS_AUDIO_TTS_PAYLOAD_INVALID',400],['NGS_AUDIO_TTS_UNAVAILABLE',503],['NGS_AUDIO_DELETE_PAYLOAD_INVALID',400],
 ['NGS_MOTION_PRESET_GENERATE_PAYLOAD_INVALID',400],['NGS_MOTION_FOLDER_DELETE_PAYLOAD_INVALID',400],
 ['NGS_UI_FOLDER_DELETE_PAYLOAD_INVALID',400],['NGS_TITLE_FOLDER_DELETE_PAYLOAD_INVALID',400],
 ['OFFICIAL_REQUEST_IDEMPOTENCY_CONFLICT',409],['OFFICIAL_REQUEST_NPC_ALREADY_REGISTERED',409],
 ['OFFICIAL_REQUEST_CONCEPT_CATEGORY_ALREADY_REGISTERED',409],['OFFICIAL_AUDIO_DELETE_TARGET_NOT_COMPLETED',404],
 ['OFFICIAL_AUDIO_DELETE_ALREADY_REGISTERED',409],
]);

function verifyReceipt(r,idempotencyKey,source,owner){
 const local=source==='local';
 if(!(local?exact(r,['officialRequestId','status'])&&r.status==='registered':
    exact(r,['officialRequestId','status','registeredAt'])&&storedStatuses.has(r.status)&&
    Number.isSafeInteger(r.registeredAt)&&r.registeredAt>=0)||
  r.officialRequestId!==officialIdFor(idempotencyKey,source,owner))throw falseReceipt();
 // Forward the exact durable receipt to the private Site queue; its
 // browser-facing state distinguishes acceptance from generation.
 return r;
}
const validCursor=v=>typeof v==='string'&&/^q1\.[1-9][0-9]{0,15}$/.test(v)&&!/[\r\n]/.test(v)&&Number.isSafeInteger(Number(v.slice(3)));
function parseBatch(batch,previous,source){
 if(!exact(batch,['requests'])&&!exact(batch,['requests','nextCursor'])||!Array.isArray(batch.requests)||
  batch.requests.length>limit||batch.requests.length===limit&&!Object.hasOwn(batch,'nextCursor')||!batch.requests.length&&Object.hasOwn(batch,'nextCursor'))
  throw invalid();
 if(Object.hasOwn(batch,'nextCursor')&&(!validCursor(batch.nextCursor)||
  previous&&Number(batch.nextCursor.slice(3))<=Number(previous.slice(3))))throw invalid();
 const ids=new Set(),usedKeys=new Set();
 for(const r of batch.requests){
  if(!exact(r,['queueId','requestType','idempotencyKey','payload'])||!queueId(r.queueId,source)||r.queueId!==r.idempotencyKey||
     ids.has(r.queueId)||usedKeys.has(r.idempotencyKey))throw invalid();
  ids.add(r.queueId);usedKeys.add(r.idempotencyKey);
 }
 return {rows:batch.requests,next:batch.nextCursor??null};
}

function createConsumer({callNGS,callRS,now=Date.now,observeNgs},sourceId){
 const local=sourceId==='local';
 const listTool=local?'ngs_request_queue_list':'space_requests_pending';
 const ackTool=local?'ngs_request_queue_ack':'space_requests_ack';
 if(typeof callNGS!=='function'||typeof callRS!=='function')throw invalid();
 const memo=new Map();
 let cursor=null;
 const fingerprint=row=>createHash('sha256').update(JSON.stringify([row.idempotencyKey,row.requestType,row.payload])).digest('hex');
 function postpone(row,entry,error,retryMs){
  memo.delete(row.queueId);
  memo.set(row.queueId,{...entry,error,until:now()+retryMs});
  if(memo.size>256)memo.delete(memo.keys().next().value);
 }
 async function work(){
  const listArgs=cursor?{limit,cursor}:{limit};
  let commitSha;
  const batch=await callNGS(listTool,listArgs,{limit:8*1024*1024,responseMeta:value=>{commitSha=value;}});
  const {rows,next}=parseBatch(batch,cursor,sourceId);
  // Report successful contact independently of RS registration or NGS ACK.
  if(observeNgs)try{void Promise.resolve(observeNgs(sourceId,commitSha)).catch(()=>{});}catch{}
  // NGS returns an opaque cursor independent of ACK/removal. A full page
  // advances even if its deliveries were all rejected or remain unresolved.
  cursor=next;
  const result={seen:rows.length,acknowledged:0,unresolved:0,rejected:0,deferred:0};
  for(const row of rows){
   // Reject malformed per-cut timing at the relay boundary, before forwarding.
   // Keep this boundary explicit because the deployed relay is inspected separately.
   const incomingFlow=row.payload?.content?.storyFlow;
   const incomingOutro=row.payload?.content?.outro;
   const isPlacementSave=row.requestType===fileUpdateType&&row.payload?.target?.root===backgroundPlacementRoot;
   const isStartMapSave=row.requestType===fileUpdateType&&[mapStartRoot,runtimeMapStartRoot].includes(row.payload?.target?.root);
   // A first start-map save has no previous official request or revision.
   // Use the same typed file.update admission before handing it to RS.
   if(isStartMapSave&&(!validFileUpdate(row.payload)||
      row.payload.target.path===mapPortalTarget&&!validMapPortalContent(row.payload.content))){result.rejected++;continue;}
   // Check both envelope and authored placement at the independently installed relay.
   // This covers optional prop collision angles before the request can enter RS.
   if(isPlacementSave&&(!validateBackgroundPlacement(row.payload?.content)||!validFileUpdate(row.payload))){
    result.rejected++;continue;
   }
   const isSceneGraphSave=row.requestType===fileUpdateType&&isSceneAssemblyUpdate(row.payload?.target);
   // An authored graph is not an update to the old puzzle-assembly payload.
   if(isSceneGraphSave&&!validFileUpdate(row.payload)){result.rejected++;continue;}
   if(!isSceneGraphSave&&row.requestType===fileUpdateType&&row.payload?.target?.root===assemblyUpdateRoot&&
      (incomingFlow!==undefined&&!validStoryFlow(incomingFlow)||
       incomingOutro!==undefined&&incomingOutro!==null&&(!incomingFlow?.finishAfterTriggerId||!validAssemblyOutro(incomingOutro))||!validFileUpdate(row.payload)||
       incomingFlow&&!validAssemblyTrailLinks(row.payload.content.puzzles,incomingFlow))){
    result.rejected++;continue;
   }
   // Full and direction-replacement SpriteSheet requests share one typed relay.
   // Validate the complete request before handing the unchanged payload to RS.
   if(row.requestType===npcImageDesignType){
    const input=row.payload;
    // Designation is an exact named candidate pin, not another rendering.
    // Keep this acceptance explicit in the relay's independent release entry.
    // Keep the exact visual handoff explicit in the relay entry: its independent deploy
    // selector must refresh this runtime together with the shared browser contract.
    if(!validNpcImageDesign(input)||(Object.hasOwn(input,'propReference')&&
      (input.kind!=='variant'||!validNpcPropReference(input.propReference)))||(input.kind==='representative'&&
      !/^named-portrait\/design-[a-f0-9]{40}$/u.test(input.source.id))){result.rejected++;continue;}
   }
   if(row.requestType===npcSpriteType&&!validNpcSpriteRequest(row.payload)){result.rejected++;continue;}
   if(row.requestType===npcSpriteRedrawType&&!validSpriteRedraw(row.payload)){result.rejected++;continue;}
   // Story direction must forward numbered composite-background and catalog pins in order. Keep this
   // admission explicit in the independently deployed relay entry as well.
   if(row.requestType===cinematicSourceGenerateType&&!validCinematicSourceGenerate(row.payload)){
    result.rejected++;continue;
   }
   const card=local&&row.payload?.projectId==='card-company'&&cardTypes.has(row.requestType);
   if(!card&&(!kinds.has(row.requestType)||row.payload===null||typeof row.payload!=='object'||Array.isArray(row.payload)||
      row.payload.projectId!==projectId||Buffer.byteLength(JSON.stringify(row.payload))>(row.requestType===motionPresetGenerateType?motionRequestMaxBytes:isSceneGraphSave?2*1024*1024:90*1024)||
      (row.requestType===motionPresetGenerateType&&!validMotionPresetGenerate(row.payload))||
      (row.requestType===npcSpriteUpscaleType&&!validNpcSpriteUpscaleRequest(row.payload))||
      (row.requestType===adaptiveLayerType&&(!local||!validAdaptiveLayerRequest(row.payload)))||
      (backgroundLayerTypes.includes(row.requestType)&&!validBackgroundLayerCommand(row.requestType,row.payload))||
      (Object.hasOwn(uiSchemas,row.requestType)&&!validUiRequest(row.requestType,row.payload))||
      (row.requestType===titleType&&!validTitleGenerate(row.payload))||
      (row.requestType===cinematicUpscaleType&&!validCinematicUpscale(row.payload))||
      (row.requestType===backgroundAnimationUpscaleType&&!validBackgroundAnimationUpscale(row.payload))||
      (row.requestType===backgroundAnimationType&&(!validBackgroundAnimation(row.payload)||
       row.payload.playback.durationFrames===84&&![backgroundAnimationSchema,priorBackgroundAnimationSchema].includes(row.payload.schemaVersion)||
       row.payload.playback.durationFrames===17&&![backgroundAnimationSchema,splitBackgroundAnimationSchema].includes(row.payload.schemaVersion)))||
      (row.requestType===backgroundVisionType&&!validBackgroundVisionRequest(row.payload))||
      (actorTypes.includes(row.requestType)&&!validActorRequest(row.payload,row.requestType))|| // Includes optional motion timing, display scale, and movement.
      (storyTypes.includes(row.requestType)&&!validStoryRequest(row.payload,row.requestType))||
      (!isPlacementSave&&!isStartMapSave&&workspaceMutations.has(row.requestType)&&!validWorkspaceMapAssemblyCommand(row.requestType,row.payload)))){result.rejected++;continue;}
   // Background media v2 has real scheduler stages; relay the contract unchanged,
   // just as for already-queued v1 compatibility rows.
   const stamp=fingerprint(row);
   let entry=memo.get(row.queueId);
   if(entry&&entry.stamp!==stamp){result.unresolved++;continue;}
   if(entry?.until>now()){result[entry.error]++;continue;}
   entry??={stamp,receipt:null};
   try{
    if(!entry.receipt){
     // For Site origin the worker may supply only a ticket. RS re-fetches
     // that ticket via the configured trusted machine MCP connector.
     const value=await callRS(local?rsTool:spaceRsTool,local?{sourceId,requestType:row.requestType,
      idempotencyKey:row.idempotencyKey,payload:row.payload}:{queueId:row.queueId},{limit:8192});
     entry.receipt=verifyReceipt(value,row.idempotencyKey,sourceId,row.payload.projectId);
    }
    const ack=await callNGS(ackTool,{queueId:row.queueId,receipt:entry.receipt},{limit:8192});
    if(!exact(ack,['queueId','status'])||ack.queueId!==row.queueId||ack.status!=='acknowledged')throw falseReceipt();
    memo.delete(row.queueId);result.acknowledged++;
   }catch(e){
    // Once we have exact RS proof, retry only NGS receipt storage. If a
    // reply was lost before proof and RS advanced, its conflict is
    // explicitly unresolved; a derived ID alone does not prove acceptance.
    const code=e?.rsCode;
    const error=entry.receipt?'deferred':code==='OFFICIAL_REQUEST_IDEMPOTENCY_CONFLICT'?'unresolved':code&&definitive.has(code)?'rejected':'deferred';
    const delay=error==='unresolved'?120_000:error==='rejected'?60_000:5_000;
    postpone(row,entry,error,delay);result[error]++;
   }
  }
  return result;
 }
 let flight;
 return {pollOnce(){
  if(!flight)flight=work().finally(()=>{flight=undefined;});
  return flight;
 }};
}

export const createRSQueueConsumer=options=>createConsumer(options,'local');
export const createSpaceRSQueueConsumer=options=>createConsumer(options,'space');
export function watchSpaceRSQueue({pump,signal,onResult=()=>{},onError=()=>{},sleep=pause}){
 return (async()=>{
  while(!signal?.aborted){
   try{onResult(await pump.pollOnce());}
   catch(error){if(!signal?.aborted)onError(error);}
   try{await sleep(1000,undefined,{signal});}
   catch(error){if(!signal?.aborted)throw error;}
  }
 })();
}
export const ngsQueueMcpUrl='http://127.0.0.1:5275/mcp';
export const rsRequestMcpUrl='http://127.0.0.1:8770/mcp';
/** Read the admitted request families, not the presence of a generic submit tool. */
export function rsPropActions(list){
 const entries=Array.isArray(list?.tools)?list.tools.filter(t=>t?.name===rsTool):[];
 if(entries.length!==1)return [];
 const input=entries[0].inputSchema;
 const types=input?.properties?.requestType?.enum;
 const branches=input?.oneOf;
 if(!Array.isArray(types)||!Array.isArray(branches))return [];
 const matchesKeys=(values,keys)=>Array.isArray(values)&&values.length===keys.length&&keys.every(k=>values.includes(k));
 return ['generate','animation','scale','compact'].filter(action=>{
  const type=propTypes[action],schema='ngs.prop-'+(action==='animation'?'animation-generate':action==='scale'?'scale-generate':action==='compact'?'metadata-compact':action)+'.v1';
  const exactBranches=branches.filter(x=>x?.properties?.requestType?.const===type);
  const payload=exactBranches[0]?.properties?.payload,fields=payload?.properties;
  if(types.filter(x=>x===type).length!==1||exactBranches.length!==1||
   fields?.schemaVersion?.const!==schema||fields?.projectId?.const!=='binari')return false;
  if(action==='compact')return payload.type==='object'&&payload.additionalProperties===false&&
   matchesKeys(payload.required,['schemaVersion','projectId','propId','source'])&&exact(fields,['schemaVersion','projectId','propId','source']);
  if(action==='scale'){
   const keys=['schemaVersion','projectId','propId','source','scalePercents'];
   const list=fields.scalePercents;
   const initial=branches.find(x=>x?.properties?.requestType?.const===propTypes.generate)?.properties?.payload?.properties?.scalePercents;
   return payload.type==='object'&&payload.additionalProperties===false&&matchesKeys(payload.required,keys)&&exact(fields,keys)&&
    list?.type==='array'&&initial?.type==='array'&&matchesKeys(list?.items?.enum,[100,90,80,70,60,50,40,30,20,10,5]);
  }
  if(action!=='animation')return fields?.motion?.const==='still';
  const keys=['schemaVersion','projectId','propId','source','motionId','prompt'];
  const hasCandleProfile=Object.hasOwn(fields,'renderProfile');
  const wireKeys=hasCandleProfile?[...keys,'renderProfile']:keys;
  if(hasCandleProfile&&!(exact(fields.renderProfile,['const'])&&fields.renderProfile.const==='candle-chroma-headroom-v1'&&
      exact(payload.if,['required'])&&matchesKeys(payload.if.required,['renderProfile'])&&exact(payload.then,['properties'])&&
      exact(payload.then.properties,['propId'])&&exact(payload.then.properties.propId,['const'])&&
      payload.then.properties.propId.const==='candle-brass-petal-unlit-clean'))return false;
  return payload.type==='object'&&payload.additionalProperties===false&&matchesKeys(payload.required,keys)&&exact(fields,wireKeys)&&
   fields.propId?.type==='string'&&fields.motionId?.type==='string'&&fields.prompt?.type==='string'&&fields.prompt?.maxLength===2000&&
   fields.source?.type==='object'&&fields.source.additionalProperties===false&&
   matchesKeys(fields.source.required,['revision','sha256'])&&
   exact(fields.source.properties,['revision','sha256'])&&fields.source.properties.revision?.type==='integer'&&
   fields.source.properties.sha256?.type==='string';
 });
}
export function createRSPropReadiness({url=rsRequestMcpUrl}={}){
 const call=loopbackJsonMCP(url,{clientName:'ngs-prop-readiness',transportError:localUnavailable,timeoutMs:2500});
 let pending;
 return ()=>{
  pending??=call.listTools({limit:128*1024}).then(rsPropActions,()=>[]).finally(()=>{pending=undefined;});
  return pending;
 };
}
export function sameMacRSQueue({ngsUrl=ngsQueueMcpUrl,rsUrl=rsRequestMcpUrl,signal,observeNgs}={}){
 // Ports are an injected test seam; the executable takes no host or URL.
 const callNGS=loopbackJsonMCP(ngsUrl,{clientName:'ngs-rs-mcp-consumer',signal,timeoutMs:4000,transportError:localUnavailable});
 const callRS=loopbackJsonMCP(rsUrl,{clientName:'ngs-rs-mcp-consumer',signal,timeoutMs:4000,transportError:localUnavailable,
  decodeToolError(name,result){
   const e=result.structuredContent;
   return name===rsTool&&exact(e,['error','status'])&&definitive.get(e.error)===e.status
    ?Object.assign(Error(e.error),{rsCode:e.error}):null;
  }});
 return createRSQueueConsumer({callNGS,callRS,observeNgs});
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const mode=process.argv.length===3?process.argv[2]:null;
 if(!['--watch','--once'].includes(mode)){
  console.error('NGS_RS_MCP_EXPLICIT_MODE_REQUIRED');process.exitCode=2;
 }else{
  const controller=new AbortController();
  const observeNgs=mode==='--watch'?createNgsHealthRelay({signal:controller.signal}):undefined;
  const pump=sameMacRSQueue({signal:controller.signal,observeNgs});
  const health=mode==='--watch'?startOpsHealthReport({serverName:'rs-mcp'}):null;
  let timer,wake,last='';
  const stop=()=>{health?.stop();controller.abort();clearTimeout(timer);wake?.();};
  for(const action of ['SIGTERM','SIGINT'])process.once(action,stop);
  let space;
  if(mode==='--watch'&&process.env.NGS_SPACE_REQUEST_RELAY_ENABLED==='1'){
   try{
    const callNGS=createSpaceMachineMcp({...spaceMachineConfiguration(),signal:controller.signal});
    const callRS=loopbackJsonMCP(rsRequestMcpUrl,{clientName:'ngs-rs-mcp-consumer-space',
     signal:controller.signal,timeoutMs:30_000,transportError:localUnavailable,decodeToolError(name,result){
      const e=result.structuredContent;
      return name===spaceRsTool&&exact(e,['error','status'])&&definitive.get(e.error)===e.status
       ?Object.assign(Error(e.error),{rsCode:e.error}):null;
     }});
    let spaceLast='';
    space=watchSpaceRSQueue({pump:createSpaceRSQueueConsumer({callNGS,callRS,observeNgs}),signal:controller.signal,
     onResult:status=>{
      const safe=JSON.stringify(status);
      if(status.acknowledged||status.seen&&safe!==spaceLast)console.log('NGS_RS_MCP_SPACE_POLL',safe);
      spaceLast=safe;
     },onError:()=>{
      if(spaceLast!=='unavailable')console.error('NGS_RS_MCP_SPACE_UNAVAILABLE');
      spaceLast='unavailable';
     }}).catch(()=>console.error('NGS_RS_MCP_SPACE_UNAVAILABLE'));
   }catch{console.error('NGS_RS_MCP_SPACE_CONFIGURATION_REQUIRED');}
  }
  do{
   try{
    const status=await pump.pollOnce();
    const safe=JSON.stringify(status);
    if(mode==='--once'||status.acknowledged||status.seen&&safe!==last)console.log('NGS_RS_MCP_POLL',safe);
    last=safe;
   }catch{
    if(!controller.signal.aborted&&last!=='unavailable')console.error('NGS_RS_MCP_UNAVAILABLE');
    last='unavailable';if(mode==='--once')process.exitCode=1;
   }
   if(mode==='--watch'&&!controller.signal.aborted)await new Promise(resolve=>{wake=resolve;timer=setTimeout(resolve,1000);});
  }while(mode==='--watch'&&!controller.signal.aborted);
  await space;
 }
}
