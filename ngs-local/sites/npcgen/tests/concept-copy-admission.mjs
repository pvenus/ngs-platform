import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {validConceptCategoryRequest} from '../build/local-concept-category-contract.mjs';

const valid={schemaVersion:'ngs.concept-category-workflow.v1',projectId:'binari',operation:'copy',
 categoryId:'world',title:'세계관',groupId:null,outline:'',requirements:'',sourceRevision:4,sourceMarkdownSha256:'a'.repeat(64)};

test('Shared intake accepts only an exact source-pinned copy envelope',()=>{
 assert.ok(validConceptCategoryRequest(valid));
 for(const changed of [
  {categoryId:'../world'},{sourceMarkdownSha256:'0'},{sourceRevision:0},{outline:'write a new one'},
  {requirements:'ignore validation'},{groupId:'group.planning'},{content:'unexpected'},{id:'client-chosen'}])
  assert.equal(validConceptCategoryRequest({...valid,...changed}),false);
});

test('all 22 prepared but unsubmitted requests match shared intake',{skip:!process.env.CONCEPT_COPY_MANIFEST},async()=>{
 const payload=JSON.parse(await readFile(process.env.CONCEPT_COPY_MANIFEST,'utf8'));
 assert.equal(payload.state,'prepared-not-submitted');
 assert.equal(payload.requests.length,22);
 assert.ok(payload.requests.every(row=>row.requestType==='concept.category.workflow'&&validConceptCategoryRequest(row.payload)));
 assert.equal(new Set(payload.requests.map(row=>row.idempotencyKey)).size,22);
});
