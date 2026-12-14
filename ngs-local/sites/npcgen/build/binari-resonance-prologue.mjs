import {appliedRecipeGraphics,validPuzzleProduction} from './puzzle-production-contract.mjs';
// Authored starting level, not a constraint on the reusable puzzle type.
import {aimAt,assembleRitualDraft,composeRitualAssembly,inspectRitualPlacement,makeRitualPlacement} from './ritual-grid.mjs';
export function newResonancePrologue({start,portals,grids,meta,art=[],production=null,regions=null,includeRelay=false}){
 const find=(name)=>[...meta].find(([,m])=>m.title.includes(name))?.[0];
 const {gate,front,back}=regions??{gate:find('폐가 입구'),front:find('폐가 앞마당'),back:find('폐가 뒷마당')};
 const linkFor=(from,to)=>portals.content.portals.find(p=>p.from===from&&p.to===to);
 const left=linkFor(gate,front),right=linkFor(back,front);
 if(!meta.has(gate)||!meta.has(front)||!meta.has(back)||new Set([gate,front,back]).size!==3||!left||!right)throw Error('폐가 입구·앞마당·뒷마당과 두 이동 연결이 모두 필요해요.');
 const context={start,portals,grids};
 const make=(ids)=>makeRitualPlacement(start,portals,ids.map(id=>meta.get(id).pin));
 const p=make([gate,front,back]), prep=make([gate]);
 const add=(draft,id,kind,map,x,y,h,extra={},active=true)=>{
  const grid=grids.get(map),pt=grid.snap({x,y,h},draft.rules.grid);
  if(!pt||kind!=='blocker'&&grid.wall(grid.toGround(pt)))throw Error('새 리비전에서 시작 배치 '+id+'가 벽에 닿아요. 빈 초안에서 다시 배치하세요.');
  return draft.pieces.push({id,kind,map,...pt,active,...extra});
 };
 const bell=(d,id,map,x,y,h,strength,active=true)=>add(d,id,'bell',map,x,y,h,{strength,range:9,heading:0,spread:120},active);
 const link=(d,from,to)=>d.links.push({from,to});
 add(p,'main-goal','goal',front,500,785,2,{required:100});
 add(p,'left-candle','candle',front,475,860,.25);
 add(p,'right-candle','candle',front,690,800,.25);
 add(p,'back-candle','candle',back,355,865,.25);
 bell(p,'gate-bell',gate,535,720,1.75,32.25);
 bell(p,'front-bell',front,404,850,1.25,27);
 bell(p,'right-bell',front,775,830,1.25,18);
 bell(p,'back-bell',back,435,825,1.5,55,false);
 link(p,'gate-bell','out:'+left.id);link(p,'in:'+left.id,'left-candle');link(p,'front-bell','left-candle');
 link(p,'left-candle','main-goal');link(p,'right-bell','right-candle');
 if(includeRelay){
  add(p,'front-relay','relay',front,595,792,.25,{minInput:0,gain:1,phase:0});
  link(p,'right-candle','front-relay');link(p,'front-relay','main-goal');
 }else link(p,'right-candle','main-goal');
 link(p,'back-bell','back-candle');link(p,'back-candle','out:'+right.id);link(p,'in:'+right.id,'right-candle');
 const fn=grids.get(front),origin=fn.toGround(left.arrival),candle=fn.toGround(p.pieces.find(n=>n.id==='left-candle'));
 const cut=fn.toImage({x:(origin.x+candle.x)/2,z:(origin.z+candle.z)/2});
 add(p,'gate-shadow','blocker',front,cut.x,cut.y,1.95,{radius:.65,bottom:0,propId:'',transmission:0});
 add(prep,'prep-goal','goal',gate,618,830,2,{required:24});
 add(prep,'prep-candle','candle',gate,595,870,.25);
 bell(prep,'prep-bell',gate,571,905,1.25,39,false);
 link(prep,'prep-bell','prep-candle');link(prep,'prep-candle','prep-goal');
 const candidates={bell:'ritual-seal-eave-bell-v1-pixel2',candle:'ritual-seal-candle-v1-pixel2',
  blocker:'ritual-seal-hanji-charm-v1-pixel2',goal:'ritual-seal-altar-v1-pixel2'};
 for(const d of [p,prep]){
  for(const n of d.pieces){
   const row=art.find(x=>x.propId===candidates[n.kind]);
   if(row)d.graphics.push({node:n.id,on:{propId:row.propId,revision:row.revision,sha256:row.sha256},off:null});
  }
  const {nodes,links}=inspectRitualPlacement(d,context);
  for(const b of d.pieces.filter(n=>n.kind==='bell'))b.heading=+aimAt(nodes.get(b.id).at,nodes.get(links.get(b.id)).at).toFixed(3);
 }
 const assembly=assembleRitualDraft(null,prep);
 assembly.puzzles[0].id='gate-clearing';
 assembly.puzzles.push({id:'courtyard-ritual',type:p.type,placement:p,required:true});
 assembly.effects.push({sources:[{puzzle:'gate-clearing',goal:'prep-goal'}],mode:'all',targetPuzzle:'courtyard-ritual',target:'gate-shadow',active:false});
 if(production){
  if(!validPuzzleProduction(production))throw Error('선택한 제작 퍼즐이 게시본과 일치하지 않아요.');
  assembly.production=structuredClone(production);
  for(const puzzle of assembly.puzzles)puzzle.placement.graphics=appliedRecipeGraphics(puzzle.placement.pieces,assembly.production);
 }
 const solved=structuredClone(assembly);
 for(const puzzle of solved.puzzles)for(const row of puzzle.placement.pieces)if(['prep-bell','back-bell'].includes(row.id))row.active=true;
 const expected=composeRitualAssembly(solved,context);
 if(!expected.ready){
  const readings=[...expected.results.values()].flatMap(result=>[...result.goals.values()].map(goal=>goal.wave.net.toFixed(1)+' / '+goal.required));
  throw Error('현재 리비전의 폐가 예시 배치가 기준을 통과하지 못했어요. (집결 세기: '+readings.join(', ')+')');
 }
 return assembly;
}
