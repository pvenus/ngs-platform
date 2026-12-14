import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {publishedDocumentMetadata} from '../build/project-document-metadata.mjs';

const base={id:'item',title:'제목',updatedAt:1,officialRequestId:'request.official.'+'a'.repeat(64),
 revision:1,intent:'개요 갱신',markdownSha256:'1'.repeat(64)};

test('requires all common fields and keeps only category-specific options',()=>{
 assert.equal(publishedDocumentMetadata(base,'concept',base.id),base);
 for(const k of Object.keys(base)){
  const incomplete={...base};delete incomplete[k];
  assert.throws(()=>publishedDocumentMetadata(incomplete,'story',base.id),/UNAVAILABLE/);
 }
 assert.throws(()=>publishedDocumentMetadata({...base,officialRequestId:[base.officialRequestId]},'story',base.id),/UNAVAILABLE/);
 assert.throws(()=>publishedDocumentMetadata({...base,options:{revision:1}},'story',base.id),/UNAVAILABLE/);
 assert.throws(()=>publishedDocumentMetadata({...base,options:{imagePropIds:['one']}},'story',base.id),/UNAVAILABLE/);
 assert.doesNotThrow(()=>publishedDocumentMetadata({...base,options:{imagePropIds:['one']}},'prop',base.id));
});

test('checks all published common fields against the 55-item rehearsal tree',{skip:!process.env.NGS_CONCEPT_REHEARSAL},async()=>{
 const root=process.env.NGS_CONCEPT_REHEARSAL;
 let count=0;
 for(const [kind,folder,md] of [['concept','concept','content.md'],['story','stories','story.md'],
  ['character','character-plans','overview.md'],['prop','prop-documents','overview.md']]){
  for(const id of await readdir(join(root,folder))){
   const current=join(root,folder,id,...(kind==='concept'?[]:['overview']));
   const row=JSON.parse(await readFile(join(current,'metadata.json'),'utf8'));
   assert.equal(publishedDocumentMetadata(row,kind,id),row);
   const digest=createHash('sha256').update(await readFile(join(current,md))).digest('hex');
   assert.equal(row.markdownSha256,digest);
   count++;
  }
 }
 assert.equal(count,55);
});
