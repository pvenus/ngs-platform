import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync,inflateSync,crc32} from 'node:zlib';
import {cropPropPng} from '../build/prop-package-contract.mjs';
import {backgroundPropSheetCuts} from '../build/background-prop-sheet-cuts.mjs';
const sig=Buffer.from('89504e470d0a1a0a','hex');
const chunk=(name,bytes)=>{
 const b=Buffer.alloc(bytes.length+12);b.writeUInt32BE(bytes.length);b.write(name,4);bytes.copy(b,8);
 b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
};
test('sprite downloads retain exact RGB even in pixels with low alpha and retain color metadata',async()=>{
 const w=96,h=80,boxes=[[5,5,80,29],[7,46,24,18],[53,47,38,28]],stride=4*w+1,wire=Buffer.alloc(h*stride);
 for(const [x0,y0,sw,sh] of boxes)for(let y=y0;y<y0+sh;y++)for(let x=x0;x<x0+sw;x++)
  wire.set([97,70,39,x===x0?3:255],y*stride+1+4*x);
 const header=Buffer.alloc(13);header.writeUInt32BE(w);header.writeUInt32BE(h,4);header.set([8,6],8);
 const srgb=chunk('sRGB',Buffer.of(1));
 const input=Buffer.concat([sig,chunk('IHDR',header),srgb,chunk('IDAT',deflateSync(wire)),chunk('IEND',Buffer.alloc(0))]);
 const parts=await cropPropPng(input,backgroundPropSheetCuts);
 assert.deepEqual(parts.map(p=>p.id),['scene-props','left-foreground-props','right-foreground-props']);
 for(const [i,{png}] of parts.entries()){
  const b=Buffer.from(await png.arrayBuffer()),[x,y,sw,sh]=boxes[i];
  assert.equal(b.readUInt32BE(16),sw);assert.equal(b.readUInt32BE(20),sh);
  assert.deepEqual(b.subarray(33,33+srgb.length),srgb);
  const p=33+srgb.length,length=b.readUInt32BE(p);
  const data=inflateSync(b.subarray(p+8,p+8+length));
  for(let r=0;r<sh;r++){
   const start=(y+r)*stride+1+x*4;
   assert.deepEqual(data.subarray(r*(4*sw+1)+1,(r+1)*(4*sw+1)),wire.subarray(start,start+sw*4));
  }
 }
});
