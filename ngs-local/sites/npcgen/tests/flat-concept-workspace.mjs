import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {conceptRosterRows} from '../build/local-concept-category-ui.mjs';
import {workspaceRead} from '../build/project-workspace-view.mjs';

const bytes=value=>new TextEncoder().encode(typeof value==='string'?value:JSON.stringify(value));
const query=(item,file)=>new URLSearchParams({projectId:'binari',tab:'concept',...(item?{item}:{}),...(file?{file}:{})});
const call=(project,item,file)=>workspaceRead({openProject:async()=>project,query:query(item,file),authorize:p=>assert.equal(p,'binari')});

test('flat Concept lists newest first without the catalog; can list an item before its separate body',async()=>{
 const reads=[];
 const files=new Map([
  ['concept/one/metadata.json',bytes({id:'one',title:'Old',updatedAt:1})],
  ['concept/two/metadata.json',bytes({id:'two',title:'New',updatedAt:4})],
  ['concept/two/content.md',bytes('# Present')],
  ['concept/three/content.md',bytes('# Not registered')],
 ]);
 const project={
  listChildren:async p=>{assert.equal(p,'concept');return ['one','two','three'].map(name=>({name,kind:'directory'}));},
  readBytes:async path=>{reads.push(path);return files.get(path)??null;},
 };
 const list=(await call(project)).json;
 assert.deepEqual(list.items.map(x=>x.id),['two','one']);
 assert.deepEqual(conceptRosterRows(list.items).map(x=>x.id),['two','one']);
 assert.ok(!Object.hasOwn(list,'groups'));
 assert.ok(!reads.some(s=>s.endsWith('.md')||s.includes('/meta/')));
 assert.deepEqual((await call(project,'one')).json.files,[]);
 assert.equal((await call(project,'two','concept/two/content.md')).json.markdown,'# Present');
});

test('read local rehearsal data without a root catalog',{skip:!process.env.NGS_CONCEPT_REHEARSAL},async()=>{
 const root=process.env.NGS_CONCEPT_REHEARSAL;
 const project={
  listChildren:async path=>(await readdir(join(root,path),{withFileTypes:true})).map(x=>({name:x.name,kind:x.isDirectory()?'directory':'file'})),
  readBytes:async path=>{try{return await readFile(join(root,path));}catch(e){if(e.code==='ENOENT')return null;throw e;}},
 };
 const list=(await call(project)).json;
 assert.equal(list.items.length,22);
 assert.equal(Object.hasOwn(list,'groups'),false);
 for(const {id} of list.items){
  const response=await call(project,id,'concept/'+id+'/content.md');
  assert.ok(response.json.markdown.trim());
  assert.ok(!/^<!-- ngs\/(?:category|field):/m.test(response.json.markdown));
 }
});
