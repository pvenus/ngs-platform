import {id as backgroundLayerId,text} from './background-layer-request-contract.mjs';
export const propAssemblyPath='/api/assembly-props';
export const propAssemblySubtree='cinematics/assembly-props';
export const propAssemblyCatalogSchema='ngs.assembly-prop-folder-catalog.v1';
export const propAssemblyKinds=Object.freeze({roof:'지붕',pillar:'기둥',wall:'담벼락',house:'집'});
export const propAssemblyId=v=>typeof v==='string'&&/^prop\.assembly\.[a-f0-9]{64}$/u.test(v);
export const propAssemblyDigest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
export const propAssemblyOfficialId=v=>typeof v==='string'&&/^request\.official\.[a-f0-9]{64}$/u.test(v);
const artifactId=v=>typeof v==='string'&&/^[a-z][a-z0-9-]{0,35}$/u.test(v);
export const exact=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
export const revision=v=>Number.isSafeInteger(v)&&v>=1;
export const validPropAssemblyReference=v=>exact(v,['itemId','revision','artifactKind','sha256'])&&backgroundLayerId(v.itemId)&&revision(v.revision)&&artifactId(v.artifactKind)&&propAssemblyDigest(v.sha256);
const utf8=new TextEncoder();
export const propAssemblyName=v=>text(v,105)&&utf8.encode(v).byteLength<=320;
export const propAssemblyRequirements=v=>typeof v==='string'&&v===v.trim()&&v.isWellFormed()&&
 [...v].length>=1&&[...v].length<=1400&&utf8.encode(v).byteLength<=3200&&!/[\p{Cc}\p{Cs}\u2028\u2029]/u.test(v.replace(/[\t\r\n]/gu,''));
