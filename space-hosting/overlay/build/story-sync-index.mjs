/** One independently publishable file group per Story ID. No body reads. */
const oid='request\\.official\\.[a-f0-9]{64}';
const hash=/^[a-f0-9]{64}$/u;
const id=new RegExp('^'+oid+'$','u');
const catalogItem=/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;
const catalogRules=Object.freeze({"cinematics": "cinematics","titles": "ui", "assemblies": "assembly", "actors": "cinematics", "maps": "cinematics", "scenes": "cinematics", "background-layers": "cinematics", "ui-assets": "ui", "npcs": "npcs", "props": "props", "motion-presets": "motion-presets", "tts": "audio", "bgm": "audio", "effect": "audio"});
export const indexedAssetCategories=Object.freeze(Object.keys(catalogRules));
const cinemaItems=new Set(['map-start','character-designs','assembly-props','background-archive','meta','scene-index','sources','results','sequences','stories']);
const catalogId=(category,item)=>category==='cinematics'?cinemaItems.has(item):category==='scenes'?hash.test(item):category==='maps'?item==='meta'||item==='start-map-workspace'||id.test(item):category==='background-layers'?item==='meta'||/^background[.]layers[.][a-f0-9]{64}$/u.test(item):catalogItem.test(item);
const branches=Object.freeze({
 stories:{overview:'story.md',chapters:'chapter.md',dialogues:'dialogue.md'},
 'character-plans':{overview:'overview.md',plans:'plan.md'},
 'prop-documents':{overview:'overview.md'},
});
export const documentSyncCategories=Object.freeze(['stories','concept','character-plans','prop-documents',...indexedAssetCategories]);
const folderForCategory=(category,path)=>{
 if(typeof path!=='string')return null;
 const [root,item,branch,...tail]=path.split('/');
 if(root!==category)return null;
 if(Object.hasOwn(catalogRules,category))return catalogId(category,item)&&branch&&(category!=='background-layers'||!tail.length)&&[branch,...tail].every(v=>v&&!v.startsWith('.')&&!/[\\\u0000-\u001f\u007f]/u.test(v))?root+'/'+item:null;
 if(category==='stories'&&item==='directions')
  return id.test(branch)&&tail.length===1&&['metadata.json','source.png'].includes(tail[0])?root+'/'+item:null;
 if(!id.test(item))return null;
 if(category==='concept')return !tail.length&&['metadata.json','content.md'].includes(branch)?root+'/'+item:null;
 const branchFile=branches[category]?.[branch];
 if(category==='stories'&&branch==='directions')return id.test(tail[0])&&tail.length===2&&['metadata.json','source.png'].includes(tail[1])?root+'/'+item:null;
 if(!branchFile)return null;
 if(branch!=='overview'&&!id.test(tail.shift()))return null;
 return tail.length===1&&[branchFile,'metadata.json'].includes(tail[0])?root+'/'+item:null;
};
const isCategoryFolder=(category,value)=>typeof value==='string'&&
 value.startsWith(category+'/')&&((category==='stories'&&value===category+'/directions')||
  (Object.hasOwn(catalogRules,category)?catalogId(category,value.slice(category.length+1)):id.test(value.slice(category.length+1))));
export const storySyncFolder=value=>isCategoryFolder('stories',value);
export const storyFolderFor=path=>folderForCategory('stories',path);
export function storyManifestDigest(hashString,rows){
 return hashString(JSON.stringify(rows.map(r=>[r.path,r.sha256]).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0)));
}
export const validStoryCursor=x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,15})$/u.test(x)&&Number.isSafeInteger(Number(x));
export const validStoryDigest=x=>typeof x==='string'&&hash.test(x);
export const validStorySyncToken=t=>t&&Object.keys(t).sort().join(',')==='cursor,sha256'&&validStoryCursor(t.cursor)&&validStoryDigest(t.sha256);
export function storyIndexQuery(q){
 if(q.size===0)return {};
 if(q.size===2&&validStoryCursor(q.get('since'))&&validStoryDigest(q.get('digest')))
  return {cursor:q.get('since'),sha256:q.get('digest')};
 return null;
}
/** A manifest describes individual files, not required content pairs. */
function rowsValid(folder,rows,folderFor){
 if(!Array.isArray(rows))return false;
 const seen=new Set();
 for(const row of rows){
  if(!row||folderFor(row.path)!==folder||!validStoryDigest(row.sha256)||
     !Number.isSafeInteger(row.size)||row.size<0||seen.has(row.path))return false;
  seen.add(row.path);
 }
 return true;
}

export const validStoryFilePin=value=>value==='-'||validStoryDigest(value);

export const storyManifestRowsValid=(folder,rows)=>rowsValid(folder,rows,storyFolderFor);
export const conceptSyncFolder=value=>isCategoryFolder('concept',value);
export const conceptFolderFor=path=>folderForCategory('concept',path);
export const conceptManifestRowsValid=(folder,rows)=>rowsValid(folder,rows,conceptFolderFor);
const aliases={
 stories:['story','storySync'],
 concept:['concept','conceptSync'],
 'character-plans':['character','characterSync'],
 'prop-documents':['prop-document','propDocumentSync'],
};
const policies=Object.fromEntries(documentSyncCategories.map(category=>{
 const [alias,stateKey]=aliases[category]??[category,'categorySync:'+category],toolAlias=alias.replaceAll('-','_');
 const folderFor=path=>folderForCategory(category,path);
 return [category,Object.freeze({
  root:category,resource:catalogRules[category]??(category==='concept'?'concept':'cinematics'),stateKey,route:alias+'-sync',
  indexTool:'ngs_viewer_'+toolAlias+'_index_v1',filesTool:'ngs_viewer_'+toolAlias+'_files_v1',
  isFolder:value=>isCategoryFolder(category,value),folderFor,validRows:(folder,rows)=>rowsValid(folder,rows,folderFor),
 })];
}));
export const categorySyncPolicy=category=>Object.hasOwn(policies,category)?policies[category]:null;
export const documentSyncCategoryFor=path=>{
 const category=typeof path==='string'?path.split('/')[0]:null;
 return categorySyncPolicy(category)?.folderFor(path)?category:null;
};
export const categoryForViewerRoute=pathname=>documentSyncCategories.find(category=>{
 const prefix='/api/viewer/'+policies[category].route+'/v1/';
 return pathname===prefix+'index'||pathname===prefix+'files';
})??null;
