import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {conceptRosterRows} from '../build/local-concept-category-ui.mjs';
import {workspaceRead} from '../build/project-workspace-view.mjs';

const bytes=value=>new TextEncoder().encode(typeof value==='string'?value:JSON.stringify(value));
const meta=(id,title,updatedAt,body)=>({id,title,updatedAt,officialRequestId:'request.official.'+'a'.repeat(64),revision:1,
 intent:'개요 정리',markdownSha256:createHash('sha256').update(body).digest('hex')});
const query=(item,file)=>new URLSearchParams({projectId:'binari',tab:'concept',...(item?{item}:{}),...(file?{file}:{})});
const call=(project,item,file)=>workspaceRead({openProject:async()=>project,query:query(item,file),authorize:p=>assert.equal(p,'binari')});

test('flat Concept lists newest first without the catalog; can list an item before its separate body',async()=>{
 const reads=[];
 const files=new Map([
  ['concept/one/metadata.json',bytes(meta('one','Old',1,'# Pending'))],
  ['concept/two/metadata.json',bytes(meta('two','New',4,'<!-- ngs/category:{} -->\n# Present'))],
  ['concept/two/content.md',bytes('<!-- ngs/category:{} -->\n# Present')],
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
 files.set('concept/two/content.md',bytes('# Wrong version'));
 await assert.rejects(call(project,'two','concept/two/content.md'),/REPLICA_UNAVAILABLE/);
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

test('verified concept map switches the roster to official copies without reading the old catalog',async()=>{
 const official='request.official.'+'1'.repeat(64),body='# Copy';
 const project={
  listChildren:async()=>[official,'meta','world'].map(name=>({name,kind:'directory'})),
  readBytes:async path=>{
   assert.notEqual(path,'concept/meta/content.json');
   if(path.endsWith('/'+official+'/metadata.json'))return bytes(meta(official,'World',100,body));
   return null;
  },
 };
 const invoke=conceptTargets=>workspaceRead({openProject:async()=>project,query:query(),authorize:()=>{},conceptTargets});
 const result=await invoke({world:official});
 assert.deepEqual(result.json.items.map(x=>x.id),[official]);
 await assert.rejects(invoke({world:'request.official.'+'2'.repeat(64)}),/REPLICA_UNAVAILABLE/);
});
