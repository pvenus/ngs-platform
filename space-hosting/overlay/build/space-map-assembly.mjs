export {mapAssemblyAction,validWorkspaceMapAssemblyCommand as validSpaceMapAssemblyCommand,admitWorkspaceMapAssembly as admitSpaceMapAssembly}
 from '../ngs-local/sites/npcgen/build/workspace-map-assembly-admission.mjs';

export function spaceMapAssemblyCapabilities(grant,writable,cinematicSceneDelete=false,motionFolderDelete=false,uiFolderDelete=false,titleFolderDelete=false,actor=false,story=false){
 if(grant?.projectId!=='binari'||!['owner','editor','viewer'].includes(grant.role))return {};
 const editable=writable;
 return {mapReadEnabled:true,assemblyReadEnabled:true,
  ...(editable?{...(actor?{actorEnabled:true,actorDeleteEnabled:true}:{}),...(story?{storyEnabled:true}:{}),mapEnabled:true,assemblyEnabled:true,fileUpdateEnabled:true,mapDeleteEnabled:true,assemblyDeleteEnabled:true,
   npcFolderDeleteEnabled:true,...(uiFolderDelete?{uiFolderDeleteEnabled:true}:{}),...(titleFolderDelete?{titleFolderDeleteEnabled:true}:{}),...(motionFolderDelete?{motionFolderDeleteEnabled:true}:{}),propFolderDeleteEnabled:true,backgroundLayerDeleteEnabled:true,backgroundDeleteEnabled:true,...(cinematicSceneDelete?{cinematicDeleteEnabled:true}:{})}:{})};
}
