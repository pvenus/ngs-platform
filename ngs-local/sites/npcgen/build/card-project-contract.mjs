// GENERATED FROM ngs-services 4556f2c (card-studio/contract.mjs); do not edit independently.
import {createHash,randomUUID} from 'node:crypto';
export const PROJECT='card-company';
export const categories=Object.freeze({concept:{label:'마스터 컨셉',root:'master-concepts'},frame:{label:'UI',root:'ui-assets'},character:{label:'캐릭터',root:'characters'}});
export const operations=Object.freeze({character:'card.character.generate',frame:'card.frame.generate'});
export const hash=value=>createHash('sha256').update(value).digest('hex');
export const id=kind=>`${kind}.${randomUUID()}`;
export const safeId=value=>typeof value==='string'&&/^[a-z]+\.[a-f0-9-]{36}$/.test(value);
export const knowledge=Object.freeze([{id:'card-static-illustration',role:'static character card illustration',operation:operations.character,output:'PNG 2:3 opaque illustration',worker:'card-image',score:100},{id:'card-transparent-frame',role:'card UI border variations',operation:operations.frame,output:'PNG 2:3 RGBA with transparent interior',worker:'card-image',score:100}]);
export function selectWorker(operation){const matches=knowledge.filter(x=>x.operation===operation).sort((a,b)=>b.score-a.score);if(matches.length!==1||matches[0].score<80)throw Error('CARD_WORKER_UNSUPPORTED');return matches[0]}
export function text(value,label,max=2500,{optional=false}={}){if(typeof value!=='string'||(!optional&&!value.trim())||value.length>max||Buffer.byteLength(value)>max*4)throw Error(`${label}_INVALID`);return value.trim()}
export function validateBatch(v){const kind=v?.kind;if(!['character','frame'].includes(kind))throw Error('CARD_KIND_INVALID');const count=Number(v.count);if(!Number.isInteger(count)||count<1||count>100)throw Error('CARD_COUNT_INVALID');if(!safeId(v.conceptId))throw Error('CARD_CONCEPT_REQUIRED');return {kind,count,title:text(v.title,'CARD_TITLE',120),brief:text(v.brief,'CARD_BRIEF',2400),conceptId:v.conceptId};}
export function workerInput(kind,title,brief,concept,variant,total){return {project:PROJECT,kind,title,brief,concept:{id:concept.id,revision:concept.revision,sha256:concept.sha256,markdown:concept.markdown},variant,total,aspect:'2:3'};}
