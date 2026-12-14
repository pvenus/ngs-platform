import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as policy from '../build/story-sync-index.mjs';
import {documentReplicaPolicy as embedded,nestedCatalogScope} from '../build/replica-whole-file-wire.mjs';

const item='request.official.'+'a'.repeat(64),child='request.official.'+'b'.repeat(64);
const paths={
 'background-layers':['background.layers.'+'a'.repeat(64)+'/source.json'],
 scenes:['c'.repeat(64)+'/source.png'],
 tts:[item+'/samples/voice.wav'],
 props:[item+'/source.png'],
 stories:[item+'/overview/story.md',item+'/chapters/'+child+'/chapter.md',item+'/dialogues/'+child+'/metadata.json'],
 concept:[item+'/content.md',item+'/metadata.json'],
 'character-plans':[item+'/overview/overview.md',item+'/plans/'+child+'/plan.md'],
 'prop-documents':[item+'/overview/overview.md',item+'/overview/metadata.json'],
};
test('category snapshots use their declared paths and exclude private data',()=>{
 for(const [category,list] of Object.entries(paths)){
  const p=policy.categorySyncPolicy(category);
  for(const path of list){
   const full=category+'/'+path;
   assert.equal(p.folderFor(full),category+'/'+path.split('/')[0]);
   assert.equal(policy.documentSyncCategoryFor(full),category);
   assert.equal(embedded.categorySyncPolicy(category).folderFor(full),p.folderFor(full));
  }
 }
 for(const key of ['concept/world/content.md','concept/meta/content.json','stories/directions/'+child+'/.private.json',
  'character-plans/'+item+'/overview/source.png','props/'+item+'/.private.json','audio/'+item+'/metadata.json']){
  assert.equal(policy.documentSyncCategoryFor(key),null,key);
 }
});
test('pinned Workerd wire and Space overlay policy match the browser source verbatim',async()=>{
 const read=p=>readFile(new URL(p,import.meta.url),'utf8');
 const source=await read('../build/story-sync-index.mjs');
 const wire=await read('../build/replica-whole-file-wire.mjs');
 assert.ok(wire.includes(source.replaceAll('export ','')));
 const hosted=await read('../../../../space-hosting/overlay/build/story-sync-index.mjs').catch(error=>{if(error.code!=='ENOENT')throw error;return null;});
 if(hosted!==null)assert.equal(hosted,source);
});

test('known historical Space story folder is a valid Viewer inventory scope',()=>{
 assert.equal(nestedCatalogScope('cinematics/stories'),true);
 assert.equal(nestedCatalogScope('cinematics/stories-private'),false);
});
