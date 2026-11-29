import assert from 'node:assert/strict';
import test from 'node:test';
import {conceptRosterPage} from '../build/local-concept-category-ui.mjs';
import {paginateCatalogRoster,submitCatalogSelections} from '../build/catalog-roster-edit.mjs';

test('each confirmed item is separate and partial failures never drop remaining choices',async()=>{
 const calls=[];
 const rows=['foo','bar','baz'].map(id=>({id,title:id}));
 const result=await submitCatalogSelections(rows,async row=>{
  calls.push(row.id);if(row.id==='bar')throw Error('request rejected');
 });
 assert.deepEqual(calls,['foo','bar','baz']);
 assert.deepEqual(result,{accepted:['foo','baz'],failed:['bar']});
});

test('shared roster pagination opens the selected page, clamps and handles empty rows',()=>{
 const rows=Array.from({length:51},(_,i)=>({id:String(i)}));
 assert.deepEqual(paginateCatalogRoster(rows,null,'25'),{number:2,total:3,rows:rows.slice(25,50)});
 assert.deepEqual(paginateCatalogRoster(rows,5),{number:3,total:3,rows:rows.slice(50)});
 assert.deepEqual(paginateCatalogRoster([],2),{number:1,total:1,rows:[]});
});

test('master concept keeps newest-first ordering and label-based search with the shared pager',()=>{
 const rows=Array.from({length:32},(_,i)=>({id:String(i),label:i%2?'비나리 '+i:'컨셉 '+i}));
 assert.equal(conceptRosterPage(rows).rows.length,25);
 assert.equal(conceptRosterPage(rows).rows[0].id,'31');
 assert.deepEqual(conceptRosterPage(rows,'비나리',2).rows.map(row=>row.id),rows.filter(row=>row.label.includes('비나리')).reverse().map(row=>row.id));
});

test('common list text search follows only declared field paths',async()=>{
 const {searchCatalogRoster}=await import('../build/catalog-roster-edit.mjs');
 const rows=[{name:'봄',info:{role:'  Spell  '}},{name:'Spell',info:{role:'궁수'}},{info:Object.create({role:'Spell'})}];
 assert.deepEqual(searchCatalogRoster(rows,' spell ',['info.role']),[rows[0]]);
 assert.deepEqual(searchCatalogRoster(rows,'spell',['name','info.role']),rows.slice(0,2));
 assert.deepEqual(searchCatalogRoster(rows,'',['name']),rows);
 assert.deepEqual(searchCatalogRoster(rows,'spell',['name','info.role'],{predicate:row=>row.name==='봄'}),[rows[0]]);
 assert.deepEqual(searchCatalogRoster(rows,'',[],{predicate:row=>row.name==='Spell'}),[rows[1]]);
});
