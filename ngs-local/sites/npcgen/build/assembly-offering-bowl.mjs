// Post-offer inventory is separate from the published well puzzle's completed
// solution. Preserve that solution (including its one-time completion event).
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
  restore(saved,offered){
   if(offered&&['on-altar','held','spent'].includes(saved))phase=saved;
  },
  reset(){phase='awaiting-offer';}
 };
}
