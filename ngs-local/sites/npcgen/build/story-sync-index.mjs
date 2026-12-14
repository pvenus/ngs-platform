/** One independently publishable file group per Story artifact. No body reads. */
const oid='request\\.official\\.[a-f0-9]{64}';
const own=new RegExp('^stories/(?:'+oid+'/(?:overview|(?:chapters|dialogues|directions)/'+oid+')|directions/'+oid+')$','u');
const hash=/^[a-f0-9]{64}$/u;
export const storySyncFolder=value=>typeof value==='string'&&own.test(value);
export function storyFolderFor(path){
 const slash=path.lastIndexOf('/'),folder=path.slice(0,slash);
 return storySyncFolder(folder)&&/^(?:metadata\.json|story\.md|chapter\.md|dialogue\.md|source\.png)$/u.test(path.slice(slash+1))?folder:null;
}
export function storyManifestDigest(hashString,rows){
 return hashString(JSON.stringify(rows.map(r=>[r.path,r.sha256]).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0)));
}
export const validStoryCursor=x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,15})$/u.test(x)&&Number.isSafeInteger(Number(x));
export const validStoryDigest=x=>typeof x==='string'&&hash.test(x);
export const validStorySyncToken=t=>t&&Object.keys(t).sort().join(',')==='cursor,sha256'&&validStoryCursor(t.cursor)&&validStoryDigest(t.sha256);
export function storyIndexQuery(q){
 if(q.get('layout')!=='story-index')return null;
 if(q.size===1)return {};
 if(q.size===3&&validStoryCursor(q.get('since'))&&validStoryDigest(q.get('digest')))
  return {cursor:q.get('since'),sha256:q.get('digest')};
 return null;
}
export function storyChildIsComplete(folder,rows){
 if(!rows.length)return true; // confirmed deletion
 const body=folder.endsWith('/overview')?'story.md':folder.includes('/chapters/')?'chapter.md':folder.includes('/dialogues/')?'dialogue.md':'source.png';
 return rows.length===2&&['metadata.json',body].every(file=>rows.some(row=>row.path===folder+'/'+file));
}

export const validStoryFilePin=value=>value==='-'||validStoryDigest(value);
