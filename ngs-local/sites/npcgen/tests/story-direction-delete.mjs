import test from 'node:test';
import assert from 'node:assert/strict';
import {storyFolderDeletePayload,validStoryFolderDelete,validPropDocumentFolderDelete} from '../build/prop-folder-delete-contract.mjs';
test('story direction pins only the selected image and cannot be repurposed as a document folder',()=>{
 const id=n=>'request.official.'+n.repeat(64);
 const p=storyFolderDeletePayload({storyId:id('b'),storyOwnerId:id('a'),officialRequestId:id('b'),sha256:'c'.repeat(64)});
 assert.deepEqual(p,{schemaVersion:'ngs.file-delete.v1',projectId:'binari',
  target:{root:'canonical-files/binari/stories',path:id('a')+'/directions/'+id('b'),kind:'directory'},
  expected:{officialRequestId:id('b'),sha256:'c'.repeat(64)}});
 assert.equal(validStoryFolderDelete(p),true);
 assert.equal(validPropDocumentFolderDelete({...p,target:{...p.target,root:'canonical-files/binari/prop-documents'}}),false);
 assert.equal(validStoryFolderDelete({...p,target:{...p.target,path:id('a')+'/directions/'+id('d')}}),false);
});
