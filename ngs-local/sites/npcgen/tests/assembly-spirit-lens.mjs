import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {assemblySpiritLensFrame} from '../build/assembly-spirit-lens.mjs';

test('spirit lens applies a constant screen-space round radius at 2x and 7.5x',()=>{
 const layoutHeight=360,viewport={height:360};
 for(const zoom of [2,7.5]){
  const world={left:-250,top:-480,width:640*zoom,height:360*zoom};
  const body={left:world.left+world.width*.7-25,top:world.top+world.height*.4-40,width:50,height:80};
  const lens=assemblySpiritLensFrame(world,body,viewport,layoutHeight);
  assert.equal(lens.x,70);assert.equal(lens.y,40);
  assert.ok(Math.abs(lens.radius*zoom-187.2)<1e-7);
 }
 assert.equal(assemblySpiritLensFrame({width:0},null,viewport,layoutHeight),null);
});

test('formal assembly keeps pixel art and moves a masked circular spirit layer with the actor',{skip:!process.env.CHROME_BIN},async t=>{
 const root=new URL('../build/',import.meta.url);
 const html=`<!doctype html><link rel="stylesheet" href="/local-project-page.css">
 <style>#wrap{width:640px;height:360px}.well-demo-scene{width:640px;height:360px;box-sizing:border-box}</style>
 <main id="wrap" class="assembly-perspective-viewport"><div class="well-demo-scene"><img class="well-demo-map-bg" src="/pixel"><div class="assembly-actor" style="left:50%;top:60%;width:30px;height:80px"></div></div></main><p id="result">pending</p>
 <script type="module">
 import {mountAssemblySpiritLens} from '/assembly-spirit-lens.mjs';
 const check=(pass,reason)=>{if(!pass)throw Error(reason);};
 const world=document.querySelector('.well-demo-scene'),actor=world.querySelector('.assembly-actor'),pixel=world.querySelector('img');
 const result=document.querySelector('#result'),c=new AbortController();
 try{
  const lens=mountAssemblySpiritLens(world,{signal:c.signal,decorations:true});
  const spirit=world.querySelector('img.assembly-spirit-lens');
  check(spirit.previousElementSibling===pixel,'incorrect image stacking');
  lens.update({enabled:false,alternate:'/spirit'});
  check(spirit.hidden,'visible when off');
  for(const zoom of [2,7.5]){
   world.style.transform='translate(-5%,-10%) scale('+zoom+')';
   lens.update({enabled:true,alternate:'/spirit'});
   check(!spirit.hidden && pixel.getAttribute('src')==='/pixel' && spirit.getAttribute('src')==='/spirit','pixel source replaced');
   const mask=getComputedStyle(spirit).maskImage;
   const radius=parseFloat(world.style.getPropertyValue('--spirit-lens-radius'));
   check(mask.startsWith('radial-gradient(') && mask.split(' at ')[0].trim().endsWith('px') && Math.abs(radius*zoom-187.2)<1,'not round or radius was zoom-dependent: '+mask);
  }
  const x=parseFloat(world.style.getPropertyValue('--spirit-lens-x'));
  actor.style.left='80%';lens.paint();
  check(parseFloat(world.style.getPropertyValue('--spirit-lens-x'))>x+29,'circle did not follow body');
  check(Math.abs(parseFloat(world.style.getPropertyValue('--spirit-lens-y'))-49)<1,'circle is not centered above the feet');
  lens.update({enabled:false});
  check(spirit.hidden&&lens.decorations.hidden,'did not hide the spirit layers');
  c.abort();result.textContent='PASS';
 }catch(e){result.textContent=e.message;}
 </script>`;
 const server=createServer(async(req,res)=>{
  try{
   if(req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
   if(['/pixel','/spirit'].includes(req.url)){res.setHeader('Content-Type','image/svg+xml');res.end('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="'+(req.url==='/pixel'?'blue':'yellow')+'"/></svg>');return;}
   if(!['/local-project-page.css','/assembly-spirit-lens.mjs'].includes(req.url)){res.writeHead(404).end();return;}
   res.setHeader('Content-Type',req.url.endsWith('.css')?'text/css':'text/javascript');
   res.end(await readFile(new URL(req.url.slice(1),root)));
  }catch{res.writeHead(500).end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 const profile=await mkdtemp(join(tmpdir(),'ngs-spirit-lens-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const {stdout}=await promisify(execFile)(process.env.CHROME_BIN,['--headless','--no-sandbox','--no-first-run','--disable-background-networking','--user-data-dir='+profile,'--window-size=900,620','--virtual-time-budget=3500','--dump-dom','http://127.0.0.1:'+server.address().port+'/'],{timeout:30000,maxBuffer:1024*1024});
 assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
});
