import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {viewerAssets} from '../lib/assets.mjs';
import {browserAssets} from '../../ngs-local/sites/npcgen/build/browser-assets.generated.mjs';

test('Viewer ships all and only the shared code/style assets plus its host adapter',()=>{
 const map=viewerAssets();
 assert.deepEqual([...map.keys()].sort(),
  [...browserAssets.map(([route])=>route),'/__viewer/browser.mjs','/__viewer/style.css','/assets/vinus-mark.png'].sort());
 for(const [route,file,type] of browserAssets){
  if(route==='/')continue;
  assert.deepEqual(map.get(route),{type,body:readFileSync(new URL('../../ngs-local/sites/npcgen/build/'+file,import.meta.url),'utf8')},route);
 }
 assert.match(map.get('/').body,/src="\/__viewer\/browser\.mjs"/u);
 assert.equal(map.has('/pds-mcp-file-sync.mjs'),false);
});
