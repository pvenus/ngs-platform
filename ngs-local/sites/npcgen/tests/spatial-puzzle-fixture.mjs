import {puzzleAssetRoles,puzzleRecipeSchema} from '../build/puzzle-production-contract.mjs';
export const oid=c=>'request.official.'+c.repeat(64);
export const bid=c=>'background.layers.'+c.repeat(64);
export const pin={propId:'paper-candle',revision:2,sha256:'c'.repeat(64)};
export const recipe={id:'recipe-candle',title:'촛불 경유',design:{id:'binari.resonance-candle',revision:1},
 resources:Object.fromEntries(Object.keys(puzzleAssetRoles).map(role=>[role,{on:role==='candle'?pin:null,off:null}]))};
export const catalog={schemaVersion:puzzleRecipeSchema,projectId:'binari',officialRequestId:oid('d'),revision:3,content:{recipes:[recipe]}};
export const layer={bundleId:bid('b'),placementRevision:2,placementOfficialRequestId:oid('e')};
export const map={schemaVersion:'ngs.map-metadata.v1',mapId:oid('a'),officialRequestId:oid('a'),projectId:'binari',revision:1,updatedAt:1,
 graph:{title:'동굴',layers:[layer],mode:'3d'}};
