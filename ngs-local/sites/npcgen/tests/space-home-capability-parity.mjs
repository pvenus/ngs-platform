import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {validPropActions} from '../build/prop-workspace-contract.mjs';

// Exercise the real home gate without booting the unrelated catalog widgets. This
// fixture matches the published Space session route after an optional capability is added.
const source=await readFile(new URL('../build/local-project-page.js',import.meta.url),'utf8');
const start=source.indexOf('const exact=(row,keys)');
const end=source.indexOf('function workspaceTransport',start);
assert.ok(start>=0&&end>start);
const accepts=new Function('validPropActions',source.slice(start,end)+'; return spaceSession;')(validPropActions);
const space={state:'authenticated',backend:'space',readOnly:false,queueEnabled:true,requestWritable:true,workspaceReady:true,contextId:'space.'+'a'.repeat(64),csrfToken:'b'.repeat(64)};

test('Space home opens the real replica catalog with its prop assembly deletion capability',()=>{
 assert.equal(accepts({...space,propAssemblyDeleteEnabled:true}),true);
 assert.equal(accepts(space),true);
});
test('unknown keys and malformed capabilities still cannot pass the Space home gate',()=>{
 for(const changes of [
  {propAssemblyDeleteEnabled:'true'},{propAssemblyDeleteEnabled:false},
  {propAssemblyDeleteEnabled:true,requestWritable:false},
  {propAssemblyDeleteEnabled:true,workspaceReady:false},
  {propAssemblyDeleteEnabled:true,unknownCapability:true}
 ])assert.equal(accepts({...space,...changes}),false);
});
