// Post-offer inventory is separate from the published well puzzle's completed
// solution. Preserve that solution (including its one-time completion event).
// A settled cue can outlive an older puzzle snapshot. Never infer completion
// for a cue that was active when the game stopped.
export function offeringCueSettled(flow,checkpoint,triggerId){
 const cues=flow?.triggers;
 const index=cues?.findIndex(cue=>cue.id===triggerId&&cue.kind==='puzzle.completed')??-1;
 return index>=0&&checkpoint?.activeId!==triggerId&&checkpoint?.index>index&&
  Array.isArray(checkpoint.donePuzzles)&&checkpoint.donePuzzles.includes(cues[index].targetId);
}
export function createAssemblyOfferingBowl(triggerId) {
 let phase='awaiting-offer';
 return {
  finishCue(id,offered){
   if(id!==triggerId||!offered||phase!=='awaiting-offer')return false;
   phase='on-altar';return true;
  },
  canPickup:()=>phase==='on-altar',
  pickup(){
   if(phase!=='on-altar')return false;
   phase='held';return true;
  },
  canSprinkle:()=>phase==='held',
  used(){
   if(phase!=='held')return false;
   phase='spent';return true;
  },
  bowlState(original){
   return phase==='held'?'carried-filled':phase==='spent'?'carried-empty':original;
  },
  snapshot:()=>phase,
  restore(saved,offered,cueSettled=false){
   if(!offered)return;
   if(['on-altar','held','spent'].includes(saved))phase=saved;
   else if(cueSettled)phase='on-altar';
  },
  reset(){phase='awaiting-offer';}
 };
}
