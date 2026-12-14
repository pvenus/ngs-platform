// These IDs identify authored audio roles, not a UI group or display label.
export const soundGuideIds=Object.freeze([
 'category.add.2f09359d691c17b6298a75e664efd15f',
 'category.add.0adcca8b3609488a9bb0c7caeb03a7d6',
]);

// Release configuration only; populate with verified copy receipts during the
// coordinated cutover. Empty keeps the existing production references active.
export const conceptReferenceTargets=Object.freeze({});

const officialId=/^request\.official\.[a-f0-9]{64}$/u;
export const officialConceptId=id=>typeof id==='string'&&officialId.test(id);
export function activeConceptReplacementIds(targets=conceptReferenceTargets){
 if(!targets||typeof targets!=='object'||Array.isArray(targets))throw Error('PROJECT_CONCEPT_TARGETS_INVALID');
 const ids=Object.values(targets);
 if(!ids.every(officialConceptId)||new Set(ids).size!==ids.length)throw Error('PROJECT_CONCEPT_TARGETS_INVALID');
 return new Set(ids);
}
