import test from 'node:test';
import assert from 'node:assert/strict';
import {assemblySpriteBox,scaleOf} from '../build/assembly-sprite-layout.mjs';

test('Map sprite ratios use actual asset PNG pixels and are independent of board zoom',()=>{
 const input={role:'bowl',layout:{altar:{x:40,y:60,regionId:'zone-a'}},attachments:{bowl:{x:5,y:-2}},
  asset:{width:307,height:205},region:{id:'zone-a',width:1536,height:1024}};
 const original=assemblySpriteBox(input);
 assert.deepEqual(original,{x:45,y:58,width:30700/1536,height:20500/1024});
 const double=assemblySpriteBox({...input,scale:{bowl:200}});
 assert.equal(double.x,original.x);assert.equal(double.y,original.y);
 assert.equal(double.width,2*original.width);assert.equal(double.height,2*original.height);
 assert.equal(assemblySpriteBox({...input,region:{...input.region,id:'zone-b'}}),null);
 assert.equal(scaleOf(undefined,'bowl'),100);
});

test('placed broken prop uses its exact original portrait, not its world scale or base prop',async()=>{
 const {decorationArt,decorationBox,decorationPortraitCandidates}=await import('../build/assembly-sprite-layout.mjs');
 const {mapDecorPinKey,validDecorations}=await import('../build/map-contract.mjs');
 const pin=(propId,revision,ch)=>({propId,revision,sha256:ch.repeat(64)});
 const source=pin('jar-intact',1,'a'),broken=pin('jar-broken',2,'b');
 const image=(p,name,w)=>({width:w,height:w,mediaType:'image/png',url:'/api/prop-workspace?propId='+p.propId+'&revision='+p.revision+'&sha256='+p.sha256+'&asset='+name});
 const brokenPortrait=image(broken,'full',1000),brokenScale=image(broken,'small',200),basePortrait=image(source,'full',1000);
 const decode=(p,detail,scaled,rest={})=>decorationArt({propId:p.propId,source:{revision:p.revision,sha256:p.sha256},title:p.propId,
  media:{detail},scaleVariants:[{scalePercent:20,pixel:scaled,spirit:scaled}],...rest},p);
 const loaded=new Map([[mapDecorPinKey(source),decode(source,basePortrait,image(source,'small',200))],
  [mapDecorPinKey(broken),decode(broken,brokenPortrait,brokenScale,{sourceProp:source})]]);
 const placement={id:'broken-jar',regionId:'ruin',prop:broken,anchor:{x:450,y:800},scale:100,visibility:'both',imageScalePercent:20,inspectPortrait:true};
 assert.equal(validDecorations([placement],new Set(['ruin'])),true);
 assert.equal(validDecorations([{...placement,inspectPortrait:false}],new Set(['ruin'])),false);
 assert.equal(decorationBox(placement,loaded.get(mapDecorPinKey(broken)),{id:'ruin',width:1250,height:750},false).src,brokenScale.url);
 const shown=[],actions=decorationPortraitCandidates([placement],loaded,'ruin',false,(title,art)=>shown.push([title,art.url]));
 assert.equal(actions.length,1);
 assert.deepEqual(actions[0].point,{regionId:'ruin',x:45,y:80});actions[0].activate();
 assert.deepEqual(shown,[['jar-broken',brokenPortrait.url]]);
 for(const row of [{...placement,regionId:'next'},{...placement,visibility:'cinematic'},
  {...placement,prop:{...broken,revision:1}},{...placement,inspectPortrait:undefined}]){
  assert.deepEqual(decorationPortraitCandidates([row],loaded,'ruin',false,()=>assert.fail('unexpected portrait')),[]);
 }
});
