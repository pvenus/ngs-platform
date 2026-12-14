import {workspaceDeleteActions} from '../ngs-local/sites/npcgen/build/prop-folder-delete-contract.mjs';
import {workspaceReleaseCapabilities} from '../ngs-local/sites/npcgen/build/workspace-release-capabilities.mjs';
export {mapAssemblyAction,validWorkspaceMapAssemblyCommand as validSpaceMapAssemblyCommand,admitWorkspaceMapAssembly as admitSpaceMapAssembly}
 from '../ngs-local/sites/npcgen/build/workspace-map-assembly-admission.mjs';

export const workspaceProjectWriteActions=Object.freeze([...workspaceDeleteActions,
 'actorEnabled','storyEnabled','mapEnabled','assemblyEnabled','fileUpdateEnabled']);

export function spaceMapAssemblyCapabilities(grant,writable,release={},cinematicSceneDelete=release.cinematicDeleteEnabled===true){
 if(grant?.projectId!=='binari'||!['owner','editor','viewer'].includes(grant.role))return {};
 const enabled={...workspaceReleaseCapabilities,...release,cinematicDeleteEnabled:cinematicSceneDelete};
 return {mapReadEnabled:true,assemblyReadEnabled:true,...(writable?Object.fromEntries(
  workspaceProjectWriteActions.filter(action=>enabled[action]===true).map(action=>[action,true])):{})};
}
