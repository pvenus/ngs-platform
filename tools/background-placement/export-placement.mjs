#!/usr/bin/env node
// Read-only for NGS/Filex, with atomic publication to an explicitly new output folder.
import {readFile,mkdir,mkdtemp,rename,rm,lstat,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {basename,dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {backgroundPlacementRenderPlan,backgroundPlacementBundleId,backgroundPropDepthMasks,backgroundPropOpaqueRects,backgroundFullCollisionMinAlpha,backgroundPlacementMaxMaskRects,backgroundPlacementMaxPlanBytes} from '../../ngs-local/sites/npcgen/build/background-layer-placement-contract.mjs';
import {decodeBackgroundPropMask} from '../../ngs-local/sites/npcgen/build/prop-package-contract.mjs';
const digest=b=>createHash('sha256').update(b).digest('hex');
async function bounded(path,limit){
 const s=await lstat(path);
 if(!s.isFile()||s.size>limit)throw Error('Not a bounded regular file: '+basename(path));
 const raw=await readFile(path);if(raw.length!==s.size)throw Error('Source changed while being read: '+basename(path));return raw;
}
export async function exportPlacement(source,out,revision){
 const sourceDir=resolve(source),outDir=resolve(out);
 if(outDir===sourceDir||outDir.startsWith(sourceDir+'/'))throw Error('Export outside the canonical source folder.');
 if(revision!==undefined&&(!Number.isSafeInteger(revision)||revision<2))throw Error('Invalid pinned revision.');
 try{await lstat(outDir);throw Error('Output folder already exists.');}catch(e){if(e.code!=='ENOENT')throw e;}
 const bytes=await bounded(join(sourceDir,'source.json'),65536),set=JSON.parse(bytes);
 if(!backgroundPlacementBundleId(set.id)||basename(sourceDir)!==set.id)throw Error('Wrong published detail folder.');
 let head=JSON.parse(await bounded(join(sourceDir,'placement.json'),65536));
 if(revision!==undefined&&head.revision!==revision)
  head=JSON.parse(await bounded(join(sourceDir,'placements',revision+'.json'),65536));
 if(head.source?.sha256!==digest(bytes)||revision!==undefined&&head.revision!==revision)throw Error('Placement is not pinned to the selected detail result.');
 const plan=backgroundPlacementRenderPlan(set,head);
 if(!plan)throw Error('Invalid or unlinked published placement.');
 await mkdir(dirname(outDir),{recursive:true});
 const staging=await mkdtemp(join(dirname(outDir),'.ngs-render-'));
 try{
  const seen=new Set(),masks=new Map();
  for(const item of plan.layers){
   const needsMask=(item.depth||item.fullCollision)&&item.visible&&item.clip;
   if(seen.has(item.png)&&!needsMask)continue;
   const raw=await bounded(join(sourceDir,item.png),item.bytes);
   if(raw.length!==item.bytes||digest(raw)!==item.sha256||raw.length<24||
      raw.readUInt32BE(16)!==item.imageWidth*(item.textureScale??1)||raw.readUInt32BE(20)!==item.imageHeight*(item.textureScale??1))throw Error('PNG failed source verification: '+item.id);
   if(!seen.has(item.png)){await writeFile(join(staging,item.png),raw,{flag:'wx'});seen.add(item.png);}
   if(needsMask){
    let mask=masks.get(item.png);
    if(!mask){mask=await decodeBackgroundPropMask(raw,item.imageWidth,item.imageHeight,item.textureScale??1);masks.set(item.png,mask);}
    const geometry=item.depth?backgroundPropDepthMasks(item.depth,mask):{collisionRects:backgroundPropOpaqueRects(mask,0,mask.height,0,mask.width,backgroundFullCollisionMinAlpha),frontOpaqueRects:[]};
    if(geometry.collisionRects.length>backgroundPlacementMaxMaskRects||geometry.frontOpaqueRects.length>backgroundPlacementMaxMaskRects)
     throw Error('The alpha geometry exceeds the supported complexity: '+item.id);
    if(item.depth)Object.assign(item.depth,geometry);
    else item.fullCollision=geometry.collisionRects;
   }
  }
  const output=JSON.stringify(plan)+'\n';
  if(Buffer.byteLength(output)>backgroundPlacementMaxPlanBytes)throw Error('The render plan exceeds the supported size.');
  await writeFile(join(staging,'placement-render-plan.json'),output,{flag:'wx'});
  await rename(staging,outDir);
 }finally{await rm(staging,{recursive:true,force:true});}
 return plan;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2);
 if(args.length<2||args.length>3){console.error('Usage: node tools/background-placement/export-placement.mjs PUBLISHED_DETAIL_DIRECTORY NEW_EXPORT_DIRECTORY [REVISION]');process.exitCode=2;}
 else try{const result=await exportPlacement(args[0],args[1],args[2]===undefined?undefined:Number(args[2]));console.log(result.bundleId+' revision '+result.revision+': '+result.layers.length+' PNG slots');}
 catch(e){console.error(e.message);process.exitCode=1;}
}
