import {exactPropKeys as exact,propSlug,propSha,propRevision} from './prop-workspace-contract.mjs';
export const fileDeleteType='file.delete',fileDeleteSchema='ngs.file-delete.v1';
export const propsDeleteRoot='canonical-files/binari/props';
export function validPropFolderDelete(p){
 const t=p?.target,x=p?.expected;
 return exact(p,['schemaVersion','projectId','target','expected'])&&p.schemaVersion===fileDeleteSchema&&p.projectId==='binari'&&
  exact(t,['root','path','kind'])&&t.root===propsDeleteRoot&&t.kind==='directory'&&propSlug(t.path)&&
  exact(x,['revision','sha256'])&&propRevision(x.revision)&&x.revision<=2147483647&&propSha(x.sha256);
}
export function propFolderDeletePayload({id,expected}){
 const out={schemaVersion:fileDeleteSchema,projectId:'binari',target:{root:propsDeleteRoot,path:id,kind:'directory'},expected};
 if(!validPropFolderDelete(out))throw Error('NGS_PROP_FOLDER_DELETE_PAYLOAD_INVALID');
 return out;
}

export const npcDeleteRoot='canonical-files/binari/npcs';
export const isNpcCreationTask=id=>typeof id==='string'&&/^workflow\.task\.[a-f0-9]{64}$/u.test(id);
export function validNpcFolderDelete(p){
 const t=p?.target,x=p?.expected;
 return exact(p,['schemaVersion','projectId','target','expected'])&&p.schemaVersion===fileDeleteSchema&&p.projectId==='binari'&&
  exact(t,['root','path','kind'])&&t.root===npcDeleteRoot&&t.kind==='directory'&&typeof t.path==='string'&&
  /^(?:character|npc|entity|enemy)\.[a-z0-9._-]{2,80}$/u.test(t.path)&&exact(x,['creationTaskId'])&&isNpcCreationTask(x.creationTaskId);
}
export function npcFolderDeletePayload({id,expected}){
 const out={schemaVersion:fileDeleteSchema,projectId:'binari',target:{root:npcDeleteRoot,path:id,kind:'directory'},expected};
 if(!validNpcFolderDelete(out))throw Error('NGS_NPC_FOLDER_DELETE_PAYLOAD_INVALID');
 return out;
}


export const npcAnimationItemDeleteRoot=npcDeleteRoot+'/animation-items';
const npcAnimationItemDeletePath=/^(?:npc|character|entity|enemy)\.[a-z0-9._-]{2,80}\/(?:animation|request\.official)\.[a-f0-9]{64}$/u;
export function validNpcAnimationItemDelete(p){
 const t=p?.target,e=p?.expected;
 return exact(p,['schemaVersion','projectId','target','expected'])&&p.schemaVersion===fileDeleteSchema&&p.projectId==='binari'&&
  exact(t,['root','path','kind'])&&t.root===npcAnimationItemDeleteRoot&&t.kind==='directory'&&typeof t.path==='string'&&npcAnimationItemDeletePath.test(t.path)&&
  exact(e,['officialRequestId','sha256'])&&officialId(e.officialRequestId)&&propSha(e.sha256);
}
export function npcAnimationItemDeletePayload({npcId,id,expected}){
 const payload={schemaVersion:fileDeleteSchema,projectId:'binari',target:{root:npcAnimationItemDeleteRoot,path:npcId+'/'+id,kind:'directory'},
  expected:{officialRequestId:expected?.officialRequestId,sha256:expected?.sha256}};
 if(!validNpcAnimationItemDelete(payload))throw Error('NGS_NPC_ANIMATION_ITEM_DELETE_PAYLOAD_INVALID');
 return payload;
}
export const npcPortraitGroupDeleteRoot=npcDeleteRoot+'/portrait-groups';
export function validNpcPortraitGroupDelete(p){
 const t=p?.target,e=p?.expected;
 return exact(p,['schemaVersion','projectId','target','expected'])&&p.schemaVersion===fileDeleteSchema&&p.projectId==='binari'&&
  exact(t,['root','path','kind'])&&t.root===npcPortraitGroupDeleteRoot&&t.kind==='directory'&&
  typeof t.path==='string'&&t.path===t.path.trim()&&/^(?:npc|character)\.[A-Za-z0-9][A-Za-z0-9._-]{0,120}\/(?:standard-(?:idle|combat)|named-(?!(?:representative|con|prn|aux|nul|com[1-9]|lpt[1-9])$)[a-z0-9][a-z0-9_-]{0,47})$/u.test(t.path)&&
  exact(e,['sourceSha256'])&&propSha(e.sourceSha256);
}
export function npcPortraitGroupDeletePayload({npcId,sourceId,sourceSha256}){
 const out={schemaVersion:fileDeleteSchema,projectId:'binari',target:{root:npcPortraitGroupDeleteRoot,path:npcId+'/'+sourceId,kind:'directory'},expected:{sourceSha256}};
 if(!validNpcPortraitGroupDelete(out))throw Error('NGS_NPC_PORTRAIT_GROUP_DELETE_PAYLOAD_INVALID');
 return out;
}

export const motionDeleteRoot='canonical-files/binari/motion-presets';
export function validMotionFolderDelete(p){
 const t=p?.target,e=p?.expected;
 return exact(p,['schemaVersion','projectId','target','expected'])&&p.schemaVersion===fileDeleteSchema&&p.projectId==='binari'&&
  exact(t,['root','path','kind'])&&t.root===motionDeleteRoot&&t.kind==='directory'&&typeof t.path==='string'&&
  /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(t.path)&&!/^(meta|presets|assets)$/iu.test(t.path)&&
  exact(e,['presetSha256'])&&propSha(e.presetSha256);
}
export function motionFolderDeletePayload({id,expected}){
 const out={schemaVersion:fileDeleteSchema,projectId:'binari',target:{root:motionDeleteRoot,path:id,kind:'directory'},expected};
 if(!validMotionFolderDelete(out))throw Error('NGS_MOTION_FOLDER_DELETE_PAYLOAD_INVALID');
 return out;
}

export const backgroundDeleteRoot='canonical-files/binari/cinematics/backgrounds';
const officialId=id=>typeof id==='string'&&/^request\.official\.[a-f0-9]{64}$/u.test(id);
export const uiDeleteRoot='canonical-files/binari/ui-assets';
export const titleDeleteRoot='canonical-files/binari/titles';
export const ttsDeleteRoot='canonical-files/binari/tts';
export const effectDeleteRoot='canonical-files/binari/effect';
function validPublishedFolderDelete(p,root){
 const t=p?.target,e=p?.expected;
 return exact(p,['schemaVersion','projectId','target','expected'])&&p.schemaVersion===fileDeleteSchema&&p.projectId==='binari'&&
  exact(t,['root','path','kind'])&&t.root===root&&t.kind==='directory'&&officialId(t.path)&&
  exact(e,['sha256'])&&propSha(e.sha256);
}
export const validUiFolderDelete=p=>validPublishedFolderDelete(p,uiDeleteRoot);
export const validTitleFolderDelete=p=>validPublishedFolderDelete(p,titleDeleteRoot);
export const validTtsFolderDelete=p=>validPublishedFolderDelete(p,ttsDeleteRoot);
export const validEffectFolderDelete=p=>validPublishedFolderDelete(p,effectDeleteRoot);
function publishedFolderDelete({id,expected},root,validate,message){
 const payload={schemaVersion:fileDeleteSchema,projectId:'binari',target:{root,path:id,kind:'directory'},expected};
 if(!validate(payload))throw Error(message);
 return payload;
}
export const uiFolderDeletePayload=row=>publishedFolderDelete(row,uiDeleteRoot,validUiFolderDelete,'NGS_UI_FOLDER_DELETE_PAYLOAD_INVALID');
export const titleFolderDeletePayload=row=>publishedFolderDelete(row,titleDeleteRoot,validTitleFolderDelete,'NGS_TITLE_FOLDER_DELETE_PAYLOAD_INVALID');
export const ttsFolderDeletePayload=row=>publishedFolderDelete(row,ttsDeleteRoot,validTtsFolderDelete,'NGS_TTS_FOLDER_DELETE_PAYLOAD_INVALID');
export const effectFolderDeletePayload=row=>publishedFolderDelete(row,effectDeleteRoot,validEffectFolderDelete,'NGS_EFFECT_FOLDER_DELETE_PAYLOAD_INVALID');
export function validBackgroundFolderDelete(p){
 const t=p?.target,e=p?.expected;
 return exact(p,['schemaVersion','projectId','target','expected'])&&p.schemaVersion===fileDeleteSchema&&p.projectId==='binari'&&
  exact(t,['root','path','kind'])&&t.root===backgroundDeleteRoot&&t.kind==='directory'&&propSha(t.path)&&
  exact(e,['sourceRequestId'])&&officialId(e.sourceRequestId);
}
export function backgroundFolderDeletePayload({id,expected}){
 return publishedFolderDelete({id,expected},backgroundDeleteRoot,validBackgroundFolderDelete,'NGS_BACKGROUND_DELETE_PAYLOAD_INVALID');
}

export const cinematicDeleteRoot='canonical-files/binari/cinematics';
const seq=/^sequences\/request\.official\.[a-f0-9]{64}$/u;
const legacy=/^results\/request\.official\.[a-f0-9]{64}\.(?:mp4|json)$/u;
export function validCinematicSequenceFolderDelete(p){
 const t=p?.target,e=p?.expected;
 return exact(p,['schemaVersion','projectId','target','expected'])&&p.schemaVersion===fileDeleteSchema&&p.projectId==='binari'&&
  exact(t,['root','path','kind'])&&t.root===cinematicDeleteRoot&&t.kind==='directory'&&
  exact(e,['sourceSha256','sequenceId'])&&propSha(e.sourceSha256)&&officialId(e.sequenceId)&&
  (t.path==='sequences/'+e.sequenceId||t.path==='scenes/'+e.sourceSha256+'/sequences/'+e.sequenceId);
}
export function cinematicSequenceDeletePayload({sourceSha256,sequenceId,sceneFolder}){
 if(typeof sceneFolder!=='boolean')throw Error('NGS_CINEMATIC_DELETE_PAYLOAD_INVALID');
 const path=(sceneFolder?'scenes/'+sourceSha256+'/':'')+'sequences/'+sequenceId;
 const payload={schemaVersion:fileDeleteSchema,projectId:'binari',target:{root:cinematicDeleteRoot,path,kind:'directory'},
  expected:{sourceSha256,sequenceId}};
 if(!validCinematicSequenceFolderDelete(payload))throw Error('NGS_CINEMATIC_DELETE_PAYLOAD_INVALID');
 return payload;
}
export function validCinematicFileDelete(p){
 if(validCinematicSequenceFolderDelete(p))return true;
 const t=p?.target,e=p?.expected;
 return exact(p,['schemaVersion','projectId','target','expected'])&&p.schemaVersion===fileDeleteSchema&&p.projectId==='binari'&&
  exact(t,['root','path','kind'])&&t.root===cinematicDeleteRoot&&typeof t.path==='string'&&
  exact(e,['sourceSha256'])&&propSha(e.sourceSha256)&&
  (t.kind==='directory'&&(seq.test(t.path)||t.path==='scenes/'+e.sourceSha256)||t.kind==='file'&&(legacy.test(t.path)||
    t.path==='sources/'+e.sourceSha256+'.png'||t.path==='sources/'+e.sourceSha256+'.json'));
}
export function cinematicDeletePayloads(sourceSha256,inventory){
 if(!propSha(sourceSha256)||!exact(inventory,['sourceSha256','targets'])||inventory.sourceSha256!==sourceSha256||
  !Array.isArray(inventory.targets)||inventory.targets.length<1||inventory.targets.length>1024)
  throw Error('NGS_CINEMATIC_DELETE_INVENTORY_INVALID');
 const rows=inventory.targets.map(target=>({schemaVersion:fileDeleteSchema,projectId:'binari',target,expected:{sourceSha256}}));
 if(!rows.every(validCinematicFileDelete)||new Set(rows.map(x=>x.target.path)).size!==rows.length||
  rows.at(-1).target.path!=='sources/'+sourceSha256+'.png'&&!(rows.length===1&&rows[0].target.path==='scenes/'+sourceSha256))throw Error('NGS_CINEMATIC_DELETE_INVENTORY_INVALID');
 return rows;
}

export const backgroundLayerDeleteRoot='canonical-files/binari/background-layers';
const backgroundLayerId=id=>typeof id==='string'&&/^background\.layers\.[a-f0-9]{64}$/u.test(id);
const backgroundLayerRevisionPin=x=>Number.isSafeInteger(x?.revision)&&x.revision>=1&&officialId(x.officialRequestId);
export function validBackgroundLayerFolderDelete(p){
 const t=p?.target,e=p?.expected,whole=Object.hasOwn(e??{},'family');
 return exact(p,['schemaVersion','projectId','target','expected'])&&p.schemaVersion===fileDeleteSchema&&p.projectId==='binari'&&
  exact(t,['root','path','kind'])&&t.root===backgroundLayerDeleteRoot&&t.kind==='directory'&&backgroundLayerId(t.path)&&
  exact(e,whole?['revision','officialRequestId','family']:['revision','officialRequestId'])&&backgroundLayerRevisionPin(e)&&
  (!whole||Array.isArray(e.family)&&e.family.length<=256&&e.family.every((pin,i)=>exact(pin,['id','revision','officialRequestId'])&&
   backgroundLayerId(pin.id)&&pin.id!==t.path&&backgroundLayerRevisionPin(pin)&&(i===0||e.family[i-1].id<pin.id)));
}
export function backgroundLayerFolderDeletePayload({id,expected}){
 return publishedFolderDelete({id,expected},backgroundLayerDeleteRoot,validBackgroundLayerFolderDelete,'NGS_BACKGROUND_LAYER_DELETE_PAYLOAD_INVALID');
}
export const propAssemblyDeleteRoot='canonical-files/binari/cinematics/assembly-props';
export function validPropAssemblyFolderDelete(p){
 const t=p?.target,e=p?.expected;
 return exact(p,['schemaVersion','projectId','target','expected'])&&p.schemaVersion===fileDeleteSchema&&p.projectId==='binari'&&
  exact(t,['root','path','kind'])&&t.root===propAssemblyDeleteRoot&&t.kind==='directory'&&typeof t.path==='string'&&
  /^prop[.]assembly[.][a-f0-9]{64}$/u.test(t.path)&&exact(e,['revision','officialRequestId'])&&
  Number.isSafeInteger(e.revision)&&e.revision>=1&&officialId(e.officialRequestId);
}
export function propAssemblyFolderDeletePayload({id,expected}){
 return publishedFolderDelete({id,expected},propAssemblyDeleteRoot,validPropAssemblyFolderDelete,'NGS_PROP_ASSEMBLY_DELETE_PAYLOAD_INVALID');
}
export const mapDeleteRoot='canonical-files/binari/maps';
export function validMapFolderDelete(p){
 const t=p?.target,e=p?.expected;
 return exact(p,['schemaVersion','projectId','target','expected'])&&p.schemaVersion===fileDeleteSchema&&p.projectId==='binari'&&
  exact(t,['root','path','kind'])&&t.root===mapDeleteRoot&&t.kind==='directory'&&officialId(t.path)&&
  exact(e,['revision','officialRequestId'])&&Number.isSafeInteger(e.revision)&&e.revision>=1&&officialId(e.officialRequestId);
}
export function mapFolderDeletePayload({id,expected}){
 const payload={schemaVersion:fileDeleteSchema,projectId:'binari',target:{root:mapDeleteRoot,path:id,kind:'directory'},expected};
 if(!validMapFolderDelete(payload))throw Error('NGS_MAP_DELETE_PAYLOAD_INVALID');
 return payload;
}

export const assemblyDeleteRoot='canonical-files/binari/assemblies';
export function validAssemblyFolderDelete(p){
 const t=p?.target,e=p?.expected;
 return exact(p,['schemaVersion','projectId','target','expected'])&&p.schemaVersion===fileDeleteSchema&&p.projectId==='binari'&&
  exact(t,['root','path','kind'])&&t.root===assemblyDeleteRoot&&t.kind==='directory'&&officialId(t.path)&&
  exact(e,['revision','officialRequestId'])&&Number.isSafeInteger(e.revision)&&e.revision>=1&&officialId(e.officialRequestId);
}
export function assemblyFolderDeletePayload({id,expected}){
 const payload={schemaVersion:fileDeleteSchema,projectId:'binari',target:{root:assemblyDeleteRoot,path:id,kind:'directory'},expected};
 if(!validAssemblyFolderDelete(payload))throw Error('NGS_ASSEMBLY_DELETE_PAYLOAD_INVALID');
 return payload;
}

export const storyDeleteRoot='canonical-files/binari/stories';
export const storyDirectionDeletePath=/^request[.]official[.][a-f0-9]{64}\/directions\/request[.]official[.][a-f0-9]{64}$/u;
export const validStoryDirectionDeletePath=path=>typeof path==='string'&&path===path.trim()&&storyDirectionDeletePath.test(path)&&path.split('/')[0]!==path.split('/')[2];
export function validStoryFolderDelete(p){
 const t=p?.target,e=p?.expected;
 return exact(p,['schemaVersion','projectId','target','expected'])&&p.schemaVersion===fileDeleteSchema&&p.projectId==='binari'&&
  exact(t,['root','path','kind'])&&t.root===storyDeleteRoot&&t.kind==='directory'&&(validStoryDirectionDeletePath(t.path)?
   exact(e,['officialRequestId','sha256'])&&e.officialRequestId===t.path.split('/')[2]&&typeof e.sha256==='string'&&e.sha256.length===64&&/^[a-f0-9]{64}$/u.test(e.sha256):officialId(t.path)&&
  exact(e,['revision','officialRequestId'])&&Number.isSafeInteger(e.revision)&&e.revision>=1&&officialId(e.officialRequestId));
}
export function storyFolderDeletePayload({storyId,revision,officialRequestId,storyOwnerId,sha256}){
 const direction=storyOwnerId!==undefined;
 const payload={schemaVersion:fileDeleteSchema,projectId:'binari',target:{root:storyDeleteRoot,
  path:direction?storyOwnerId+'/directions/'+storyId:storyId,kind:'directory'},
  expected:direction?{officialRequestId,sha256}:{revision,officialRequestId}};
 if(!validStoryFolderDelete(payload))throw Error('NGS_STORY_DELETE_PAYLOAD_INVALID');
 return payload;
}

export const propDocumentDeleteRoot='canonical-files/binari/prop-documents';
export function validPropDocumentFolderDelete(p){
 return p?.target?.root===propDocumentDeleteRoot&&officialId(p.target.path)&&validStoryFolderDelete({...p,target:{...p.target,root:storyDeleteRoot}});
}
export function propDocumentFolderDeletePayload({id,expected}){
 const payload={schemaVersion:fileDeleteSchema,projectId:'binari',target:{root:propDocumentDeleteRoot,path:id,kind:'directory'},expected};
 if(!validPropDocumentFolderDelete(payload))throw Error('NGS_PROP_DOCUMENT_DELETE_PAYLOAD_INVALID');
 return payload;
}
export const characterPlanDeleteRoot='canonical-files/binari/character-plans';
export function validCharacterPlanFolderDelete(p){
 const t=p?.target,e=p?.expected;
 const parts=typeof t?.path==='string'?t.path.split('/'):[];
 return exact(p,['schemaVersion','projectId','target','expected'])&&p.schemaVersion===fileDeleteSchema&&p.projectId==='binari'&&
  exact(t,['root','path','kind'])&&t.root===characterPlanDeleteRoot&&t.kind==='directory'&&
  parts.length===3&&officialId(parts[0])&&parts[1]==='plans'&&officialId(parts[2])&&parts[0]!==parts[2]&&
  exact(e,['revision','officialRequestId'])&&Number.isSafeInteger(e.revision)&&e.revision>=1&&officialId(e.officialRequestId);
}
export function characterPlanFolderDeletePayload({parentId,planId,revision,officialRequestId}){
 const payload={schemaVersion:fileDeleteSchema,projectId:'binari',
  target:{root:characterPlanDeleteRoot,path:parentId+'/plans/'+planId,kind:'directory'},expected:{revision,officialRequestId}};
 if(!validCharacterPlanFolderDelete(payload))throw Error('NGS_CHARACTER_PLAN_DELETE_PAYLOAD_INVALID');
 return payload;
}

/** Only the existing protected, single-target queue families are allowed on Space. */
export const actorDeleteRoot='canonical-files/binari/actors';
export function validActorFolderDelete(p){
 const t=p?.target,e=p?.expected;
 return exact(p,['schemaVersion','projectId','target','expected'])&&p.schemaVersion===fileDeleteSchema&&p.projectId==='binari'&&
  exact(t,['root','path','kind'])&&t.root===actorDeleteRoot&&t.kind==='directory'&&officialId(t.path)&&
  exact(e,['revision','officialRequestId'])&&Number.isSafeInteger(e.revision)&&e.revision>=1&&officialId(e.officialRequestId);
}
export function actorFolderDeletePayload({actorId,revision,officialRequestId}){
 const payload={schemaVersion:fileDeleteSchema,projectId:'binari',target:{root:actorDeleteRoot,path:actorId,kind:'directory'},expected:{revision,officialRequestId}};
 if(!validActorFolderDelete(payload))throw Error('NGS_ACTOR_DELETE_PAYLOAD_INVALID');
 return payload;
}

export const npcDesignVariantDeleteRoot=npcDeleteRoot+'/design-variants';
export const npcDesignVariantDeletePath=(npcId,id)=>npcId+'/'+id;
export const validNpcDesignVariantDeletePath=p=>typeof p==='string'&&
 /^(?:npc|character)[.][A-Za-z0-9][A-Za-z0-9._-]{0,120}\/variant-[a-f0-9]{64}$/u.test(p);
export function validNpcDesignVariantDelete(p){
 const t=p?.target,e=p?.expected;
 return exact(p,['schemaVersion','projectId','target','expected'])&&p.schemaVersion===fileDeleteSchema&&p.projectId==='binari'&&
  exact(t,['root','path','kind'])&&t.root===npcDesignVariantDeleteRoot&&t.kind==='directory'&&validNpcDesignVariantDeletePath(t.path)&&
  exact(e,['sha256'])&&propSha(e.sha256);
}
export function npcDesignVariantDeletePayload({npcId,id,sha256}){
 const out={schemaVersion:fileDeleteSchema,projectId:'binari',
  target:{root:npcDesignVariantDeleteRoot,path:npcDesignVariantDeletePath(npcId,id),kind:'directory'},expected:{sha256}};
 if(!validNpcDesignVariantDelete(out))throw Error('NGS_NPC_DESIGN_VARIANT_DELETE_PAYLOAD_INVALID');
 return out;
}

/** Only the existing protected, single-target queue families are allowed on Space. */
export const validHostedRosterDelete=p=>validNpcFolderDelete(p)||validNpcPortraitGroupDelete(p)||validNpcDesignVariantDelete(p)||validPropFolderDelete(p)||validBackgroundFolderDelete(p)||validMotionFolderDelete(p)||validUiFolderDelete(p)||validTitleFolderDelete(p)||validEffectFolderDelete(p)||validTtsFolderDelete(p)||validCharacterPlanFolderDelete(p);


// Use the same protected target and payload classification for each intake.
// A transport may only advertise operations with a successfully wired provider.
const deleteFamilies=new Map([
 [propAssemblyDeleteRoot,{action:'propAssemblyDeleteEnabled',valid:validPropAssemblyFolderDelete,unavailable:'PROP_ASSEMBLY_DELETE_UNAVAILABLE',invalid:'NGS_PROP_ASSEMBLY_DELETE_PAYLOAD_INVALID'}],
 [backgroundLayerDeleteRoot,{action:'backgroundLayerDeleteEnabled',valid:validBackgroundLayerFolderDelete,unavailable:'BACKGROUND_LAYER_DELETE_UNAVAILABLE',invalid:'NGS_BACKGROUND_LAYER_DELETE_PAYLOAD_INVALID'}],
 [ttsDeleteRoot,{action:'ttsFolderDeleteEnabled',valid:validTtsFolderDelete,unavailable:'TTS_FOLDER_DELETE_UNAVAILABLE',invalid:'NGS_TTS_FOLDER_DELETE_PAYLOAD_INVALID'}],
 [effectDeleteRoot,{action:'effectFolderDeleteEnabled',valid:validEffectFolderDelete,unavailable:'EFFECT_FOLDER_DELETE_UNAVAILABLE',invalid:'NGS_EFFECT_FOLDER_DELETE_PAYLOAD_INVALID'}],
 [uiDeleteRoot,{action:'uiFolderDeleteEnabled',valid:validUiFolderDelete,unavailable:'UI_FOLDER_DELETE_UNAVAILABLE',invalid:'NGS_UI_FOLDER_DELETE_PAYLOAD_INVALID'}],
 [titleDeleteRoot,{action:'titleFolderDeleteEnabled',valid:validTitleFolderDelete,unavailable:'TITLE_FOLDER_DELETE_UNAVAILABLE',invalid:'NGS_TITLE_FOLDER_DELETE_PAYLOAD_INVALID'}],
 [propDocumentDeleteRoot,{action:'propDocumentDeleteEnabled',valid:validPropDocumentFolderDelete,unavailable:'PROP_DOCUMENT_DELETE_UNAVAILABLE',invalid:'NGS_PROP_DOCUMENT_DELETE_PAYLOAD_INVALID'}],
 [characterPlanDeleteRoot,{action:'characterPlanDeleteEnabled',valid:validCharacterPlanFolderDelete,unavailable:'CHARACTER_PLAN_DELETE_UNAVAILABLE',invalid:'NGS_CHARACTER_PLAN_DELETE_PAYLOAD_INVALID'}],
 [storyDeleteRoot,{action:'storyDeleteEnabled',valid:validStoryFolderDelete,unavailable:'STORY_DELETE_UNAVAILABLE',invalid:'NGS_STORY_DELETE_PAYLOAD_INVALID'}],
 [actorDeleteRoot,{action:'actorDeleteEnabled',valid:validActorFolderDelete,unavailable:'ACTOR_DELETE_UNAVAILABLE',invalid:'NGS_ACTOR_DELETE_PAYLOAD_INVALID'}],
 [assemblyDeleteRoot,{action:'assemblyDeleteEnabled',valid:validAssemblyFolderDelete,unavailable:'ASSEMBLY_DELETE_UNAVAILABLE',invalid:'NGS_ASSEMBLY_DELETE_PAYLOAD_INVALID'}],
 [mapDeleteRoot,{action:'mapDeleteEnabled',valid:validMapFolderDelete,unavailable:'MAP_DELETE_UNAVAILABLE',invalid:'NGS_MAP_DELETE_PAYLOAD_INVALID'}],
 [cinematicDeleteRoot,{action:'cinematicDeleteEnabled',valid:validCinematicFileDelete,unavailable:'CINEMATIC_DELETE_UNAVAILABLE',invalid:'NGS_CINEMATIC_DELETE_PAYLOAD_INVALID'}],
 [backgroundDeleteRoot,{action:'backgroundDeleteEnabled',valid:validBackgroundFolderDelete,unavailable:'BACKGROUND_DELETE_UNAVAILABLE',invalid:'NGS_BACKGROUND_DELETE_PAYLOAD_INVALID'}],
 [npcAnimationItemDeleteRoot,{action:'npcAnimationItemDeleteEnabled',valid:validNpcAnimationItemDelete,unavailable:'NPC_ANIMATION_ITEM_DELETE_UNAVAILABLE',invalid:'NGS_NPC_ANIMATION_ITEM_DELETE_PAYLOAD_INVALID'}],
 [npcPortraitGroupDeleteRoot,{action:'npcPortraitGroupDeleteEnabled',valid:validNpcPortraitGroupDelete,unavailable:'NPC_PORTRAIT_GROUP_DELETE_UNAVAILABLE',invalid:'NGS_NPC_PORTRAIT_GROUP_DELETE_PAYLOAD_INVALID'}],
 [npcDesignVariantDeleteRoot,{action:'npcDesignVariantDeleteEnabled',valid:validNpcDesignVariantDelete,unavailable:'NPC_DESIGN_VARIANT_DELETE_UNAVAILABLE',invalid:'NGS_NPC_DESIGN_VARIANT_DELETE_PAYLOAD_INVALID'}],
 [npcDeleteRoot,{action:'npcFolderDeleteEnabled',valid:validNpcFolderDelete,unavailable:'NPC_FOLDER_DELETE_UNAVAILABLE',invalid:'NGS_NPC_FOLDER_DELETE_PAYLOAD_INVALID'}],
 [motionDeleteRoot,{action:'motionFolderDeleteEnabled',valid:validMotionFolderDelete,unavailable:'MOTION_FOLDER_DELETE_UNAVAILABLE',invalid:'NGS_MOTION_FOLDER_DELETE_PAYLOAD_INVALID'}],
 [propsDeleteRoot,{action:'propFolderDeleteEnabled',valid:validPropFolderDelete,unavailable:'PROP_WORKSPACE_ACTION_UNAVAILABLE',invalid:'NGS_PROP_FOLDER_DELETE_PAYLOAD_INVALID'}],
].map(([root,family])=>[root,Object.freeze(family)]));
export const workspaceDeleteActions=Object.freeze([...new Set([...deleteFamilies.values()].map(family=>family.action))]);
export const workspaceDeleteFamily=payload=>deleteFamilies.get(payload?.target?.root);

export function cinematicSceneDeletePayload(sourceSha256){
 const payload={schemaVersion:fileDeleteSchema,projectId:'binari',target:{root:cinematicDeleteRoot,path:'scenes/'+sourceSha256,kind:'directory'},expected:{sourceSha256}};
 if(!validCinematicFileDelete(payload))throw Error('NGS_CINEMATIC_DELETE_PAYLOAD_INVALID');
 return payload;
}
