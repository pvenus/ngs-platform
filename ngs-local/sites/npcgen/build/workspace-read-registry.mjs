import {assemblySourcePath,assemblySourceRead} from './assembly-source-read.mjs';
import {propAssemblyPath} from './prop-assembly-contract.mjs';
import {propAssemblyWorkspaceRead} from './prop-assembly-workspace-read.mjs';
import {backgroundLayerWorkspaceRead} from './background-layer-workspace-read.mjs';
import {mapStartPath,mapStartRead} from './map-start-read.mjs';
/** All file-backed workspace audiences receive identical route contracts. */
import {storyPath} from './story-contract.mjs';
import {storyWorkspaceRead} from './story-workspace.mjs';
import {actorPath} from './actor-contract.mjs';
import {actorWorkspaceRead} from './actor-workspace.mjs';
import {assemblyPath} from './assembly-contract.mjs';
import {assemblyWorkspaceRead} from './assembly-workspace.mjs';
import {assemblyPlaybackPath,assemblyPlaybackRead} from './assembly-playback-read.mjs';
import {mapPath,mapWorkspaceRead} from './map-workspace.mjs';
import {cinematicWorkspaceRead} from './cinematic-workspace.mjs';
import {backgroundPath} from './cinematic-sequence-contract.mjs';
import {backgroundWorkspaceRead} from './background-workspace.mjs';
import {cinematicPath} from './cinematic-contract.mjs';
import {workspaceRead} from './project-workspace-view.mjs';
import {propWorkspaceRead} from './prop-workspace.mjs';
import {titlePath} from './title-contract.mjs';
import {titleWorkspaceRead} from './title-workspace.mjs';
import {uiPath} from './ui-asset-contract.mjs';
import {uiWorkspaceRead} from './ui-workspace.mjs';
import {npcWorkspaceRead} from './npc-workspace.mjs';
export const workspaceReadRegistry=Object.freeze({
 '/api/project-workspace':'project',
 [uiPath]:'ui',
 [titlePath]:'title',
 '/api/npc-workspace':'npc',
 '/api/prop-workspace':'prop',
 [cinematicPath]:'cinematic',
 [backgroundPath]:'background',
 [mapPath]:'map',
 [mapStartPath]:'map-start',
 '/api/background-layers':'background-layers',
 [propAssemblyPath]:'assembly-props',
 [assemblyPath]:'assembly',
 [assemblyPlaybackPath]:'assembly-playback',
 [assemblySourcePath]:'assembly-source',
 [actorPath]:'actor',
 [storyPath]:'story',
});
const cinematicsWorkspaceSections=new Set(['map','map-start','background','background-layers','assembly-props','actor','story']);
export const isCinematicsWorkspaceSection=section=>cinematicsWorkspaceSections.has(section);
const resourceGrants=Object.freeze({concept:'concept',npcs:'npcs','motion-presets':'npcs'});
export function workspaceReadResource(view){
 return Object.hasOwn(resourceGrants,view)?resourceGrants[view]:null;
}
export function workspaceReadRoute(pathname){
 return Object.hasOwn(workspaceReadRegistry,pathname)?workspaceReadRegistry[pathname]:null;
}
// Keep previously published background playback available while immutable
// archive files arrive under their new prefix. No write or sync permission.
export function withBackgroundArchiveReadFallback(project){
 if(!project)return project;
 const next='cinematics/background-archive',old='cinematics/backgrounds';
 const legacy=path=>typeof path==='string'&&(path===next||path.startsWith(next+'/'))?old+path.slice(next.length):null;
 return {...project,
  async head(path){
   const value=await project.head(path),previous=legacy(path);
   return value??(previous?await project.head(previous):null);
  },
  async readBytes(path,max){
   const value=await project.readBytes(path,max),previous=legacy(path);
   return value??(previous?await project.readBytes(previous,max):null);
  },
  async listChildren(path){
   const value=await project.listChildren(path),previous=legacy(path);
   return previous&&!value.length?project.listChildren(previous):value;
  }
 };
}
export async function dispatchWorkspaceRead({pathname,query,openProject,authorize,backgroundRead=backgroundWorkspaceRead,npcRead=npcWorkspaceRead,mediaCache=false}){
 const route=workspaceReadRoute(pathname);
 if(!route)return null;
 const handler=route==='title'?titleWorkspaceRead:route==='ui'?uiWorkspaceRead:route==='project'?workspaceRead:route==='prop'?propWorkspaceRead:route==='cinematic'?cinematicWorkspaceRead:route==='background'?backgroundRead:route==='map'?mapWorkspaceRead:route==='map-start'?mapStartRead:route==='background-layers'?backgroundLayerWorkspaceRead:route==='assembly-props'?propAssemblyWorkspaceRead:route==='assembly'?assemblyWorkspaceRead:route==='assembly-playback'?assemblyPlaybackRead:route==='assembly-source'?assemblySourceRead:route==='actor'?actorWorkspaceRead:route==='story'?storyWorkspaceRead:npcRead;
 if(typeof handler!=='function')throw Object.assign(Error('PROJECT_WORKSPACE_REPLICA_UNAVAILABLE'),{status:503});
 const open=route==='background'||route==='cinematic'?async id=>withBackgroundArchiveReadFallback(await openProject(id)):openProject;
 return handler({query,openProject:open,authorize,...(route==='npc'?{mediaCache}:{})});
}
