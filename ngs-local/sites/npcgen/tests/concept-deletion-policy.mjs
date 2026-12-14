import assert from 'node:assert/strict';
import {test} from 'node:test';
import {conceptDeletionProtected,makeConceptCategoryRequest,validConceptCategoryRequest} from '../build/local-concept-category-contract.mjs';
import {conceptCanRemove,createConceptCategoryIntake} from '../build/local-concept-category-ui.mjs';

const projectId='binari',uuid=()=>'00234567-89ab-4000-8000-000000000001';
const custom={id:'category.add.'+'a'.repeat(32),title:'일반 문서'};
const optional=makeConceptCategoryRequest({projectId,operation:'remove',target:custom},uuid);

test('the shared NGS validator and roster both protect all eight core concepts, not titles',async()=>{
 const intake=createConceptCategoryIntake(async()=>assert.fail('must not submit'),{uuid});
 for(const id of ['experience','world','story','gameplay','character','timeSpace','expression','governance']){
  const target={id,title:'이름을 바꾼 문서'};
  assert.equal(conceptDeletionProtected(id),true);
  assert.equal(conceptCanRemove(target),false);
  assert.equal(validConceptCategoryRequest({...optional,categoryId:id,title:target.title}),false);
  await assert.rejects(intake.send({projectId,operation:'remove',target}),/REMOVAL_DENIED/);
  assert.equal(validConceptCategoryRequest(makeConceptCategoryRequest({projectId,operation:'update',target,requirements:'설명 수정'},uuid)),true);
 }
 assert.equal(conceptDeletionProtected(custom.id),false);
 assert.equal(conceptCanRemove(custom),true);
 assert.equal(validConceptCategoryRequest(optional),true);
});

test('an activated copy of a protected root cannot be removed under its new official identity',()=>{
 const next='request.official.'+'9'.repeat(64);
 assert.equal(conceptDeletionProtected(next,{world:next}),true);
 assert.equal(conceptDeletionProtected(next,{'optional-item':next}),false);
});
