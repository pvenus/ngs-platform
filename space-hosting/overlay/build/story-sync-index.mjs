/** One independently publishable file group per Story ID. No body reads. */
const oid='request\\.official\\.[a-f0-9]{64}';
const artifact=new RegExp('^stories/(?:'+oid+'/(?:overview|(?:chapters|dialogues|directions)/'+oid+')|directions/'+oid+')$','u');
const own=new RegExp('^stories/(?:'+oid+'|directions/'+oid+')$','u');
const hash=/^[a-f0-9]{64}$/u;
export const storySyncFolder=value=>typeof value==='string'&&own.test(value);
function artifactFor(path){
 if(typeof path!=='string')return null;
 const slash=path.lastIndexOf('/'),folder=path.slice(0,slash);
 return artifact.test(folder)&&/^(?:metadata\.json|story\.md|chapter\.md|dialogue\.md|source\.png)$/u.test(path.slice(slash+1))?folder:null;
}
export function storyFolderFor(path){
 const folder=artifactFor(path);
 if(!folder)return null;
 return folder.startsWith('stories/directions/')?folder:folder.split('/').slice(0,2).join('/');
}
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
export function storyManifestRowsValid(folder,rows){
 if(!Array.isArray(rows))return false;
 const seen=new Set();
 for(const row of rows){
  if(!row||storyFolderFor(row.path)!==folder||!validStoryDigest(row.sha256)||
     !Number.isSafeInteger(row.size)||row.size<0||seen.has(row.path))return false;
  seen.add(row.path);
 }
 return true;
}

export const validStoryFilePin=value=>value==='-'||validStoryDigest(value);
