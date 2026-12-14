/** One independently publishable file group per Story ID. No body reads. */
const oid='request\\.official\\.[a-f0-9]{64}';
const hash=/^[a-f0-9]{64}$/u;
const id=new RegExp('^'+oid+'$','u');
const branches=Object.freeze({
 stories:{overview:'story.md',chapters:'chapter.md',dialogues:'dialogue.md'},
 'character-plans':{overview:'overview.md',plans:'plan.md'},
 'prop-documents':{overview:'overview.md'},
});
export const documentSyncCategories=Object.freeze(['stories','concept','character-plans','prop-documents']);
const folderForCategory=(category,path)=>{
 if(typeof path!=='string')return null;
 const [root,item,branch,...tail]=path.split('/');
 if(root!==category||!id.test(item))return null;
 if(category==='concept')return !tail.length&&['metadata.json','content.md'].includes(branch)?root+'/'+item:null;
 const branchFile=branches[category]?.[branch];
 if(!branchFile)return null;
 if(branch!=='overview'&&!id.test(tail.shift()))return null;
 return tail.length===1&&[branchFile,'metadata.json'].includes(tail[0])?root+'/'+item:null;
};
const isCategoryFolder=(category,value)=>typeof value==='string'&&
 value.startsWith(category+'/')&&id.test(value.slice(category.length+1));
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
 const [alias,stateKey]=aliases[category],toolAlias=alias.replaceAll('-','_');
 const folderFor=path=>folderForCategory(category,path);
 return [category,Object.freeze({
  root:category,resource:category==='concept'?'concept':'cinematics',stateKey,route:alias+'-sync',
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
