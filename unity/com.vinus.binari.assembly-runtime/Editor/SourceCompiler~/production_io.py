'''Media verification and snapshot I/O for the official NGS runtime compiler.'''
import hashlib,json,os,re,shutil,tempfile
from pathlib import Path
from http.cookiejar import CookieJar
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import Request,build_opener,HTTPCookieProcessor,HTTPRedirectHandler,ProxyHandler
OID=r'request\.official\.[0-9a-f]{64}'
PARTS={'scene-states.json','references.json','actor-bindings.json','dialogue-bindings.json',
       'map-bindings.json','map-objects.json','cinematic-bindings.json','puzzle-scenes.json','playback.json'}
ASSET_CACHE=None
PINNED_READS={}
DIRECTIONS='n ne e se s sw w nw'.split()
def read(path):
    raw=path.read_bytes()
    digest=sha(raw)
    prior=PINNED_READS.setdefault(path,digest)
    need(prior==digest,f'Published metadata changed while compiling: {path.name}')
    return json.loads(raw)
def sha(data):return hashlib.sha256(data).hexdigest()
def need(cond,message):
    if not cond:raise ValueError(message)
def put(path,data):path.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':'))+'\n')
def inside(root,relative):
    path=(root/relative).resolve(strict=True)
    need(path.is_relative_to(root.resolve()),f'Asset outside {root}: {relative}')
    return path
def verified(path,digest):
    raw=path.read_verified(digest) if hasattr(path,'read_verified') else path.read_bytes()
    need(re.fullmatch(r'[a-f0-9]{64}',digest) and sha(raw)==digest,f'Media digest mismatch: {path}')
    return raw
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):raise ValueError('Unexpected redirect from Local NGS.')

class LiveNgs:
    def __init__(self,origin):
        need(re.fullmatch(r'http://127[.]0[.]0[.]1:[0-9]{1,5}',origin),'Local NGS must be a loopback endpoint.')
        self.origin=origin
        self.client=build_opener(ProxyHandler({}),NoRedirect(),HTTPCookieProcessor(CookieJar()))
        self.get('/__npcgen_session')
    def get(self,path,**q):
        url=self.origin+path+('?' +urlencode(q) if q else '')
        try:
            with self.client.open(Request(url),timeout=10) as r:
                data=r.read(32*1024*1024+1)
                need(len(data)<=32*1024*1024,'Local NGS response exceeds the playback file limit.')
                return data
        except (URLError,TimeoutError,OSError) as e:
            raise ValueError(f'Local NGS unavailable: {path} ({getattr(e,"code","connection failed")})') from e
    def scene(self,aid):
        return json.loads(self.get('/api/assembly-workspace',projectId='binari',view='scene-graph',item=aid))['assembly']

def copy_link(src,dst):
    try:os.link(src,dst)
    except OSError:shutil.copy2(src,dst)
    return dst

def cache_object(src,digest,ext,fetch=None):
    if ASSET_CACHE is None:return None
    ASSET_CACHE.mkdir(parents=True,exist_ok=True)
    f=ASSET_CACHE/(digest+ext)
    if f.is_file() and sha(f.read_bytes())==digest:return f
    raw=fetch() if fetch else verified(src,digest)
    need(sha(raw)==digest,f'Resource SHA-256 mismatch: {src}')
    with tempfile.NamedTemporaryFile(dir=ASSET_CACHE,delete=False) as stream:
        stream.write(raw);tmp=Path(stream.name)
    tmp.replace(f)
    return f

def asset(root,src,digest,fetch=None):
    ext=src.suffix.lower()
    need(ext in ('.png','.wav') and re.fullmatch(r'[0-9a-f]{64}',digest),f'Unsupported media: {src}')
    key=f'Media/{digest}{ext}'
    target=root/key
    target.parent.mkdir(exist_ok=True)
    if not target.exists():
        cached=cache_object(src,digest,ext,fetch)
        if cached:copy_link(cached,target)
        else:
            raw=fetch() if fetch else verified(src,digest)
            need(sha(raw)==digest,f'Resource digest mismatch: {src}')
            target.write_bytes(raw)
    return {'path':key,'sha256':digest}

def pin(path,revision,oid):
    row=read(path)
    need((row.get('revision'),row.get('officialRequestId'))==(revision,oid),f'Published revision unavailable: {path}')
    return row
def hydrate_actor(catalog,out,actor_id,*,descriptor="PointRouteActor.json",require_walking=True):
    need(re.fullmatch(OID,actor_id),'No published playable Actor selected.')
    folder=catalog/'actors'/actor_id
    row=read(folder/'metadata.json')
    need(row['actorId']==actor_id and row['schemaVersion']=='ngs.actor-metadata.v1','Invalid Actor publication')
    clips=[]
    for motion in row['settings']['motions']:
        key=motion['key']
        slots=motion.get('variants',{}).get('quarter',motion.get('slots',{}))
        for facing,slot in slots.items():
            if not slot:continue
            need(facing in DIRECTIONS,'Unknown actor facing')
            seq=inside(catalog,slot['folderPath'])
            manifest=read(seq.parent/'metadata.json')
            q=manifest['artifacts']['quarter']
            need(manifest['npcId']==row['settings']['npcId'] and manifest['direction']==facing and len(q['frames'])==q['frameCount'],'Actor motion has a different owner or facing')
            frames=[]
            count=len(q['frames'])
            keep=max(1,round(count*motion.get('framePercent',100)/100))
            picks=sorted({round(i*(count-1)/max(1,keep-1)) for i in range(keep)})
            for i in picks:
                frames.append(asset(out/'Actor',seq/f'raw-{i}.png',q['frames'][i]['sha256']))
            fps=1000*len(frames)/motion.get('durationMs',round(1000*count/manifest['fps']))
            clips.append({'direction':facing,'motion':key,'fps':fps,'frames':frames})
    need(not require_walking or all(any(x['motion']=='walk' and x['direction']==d for x in clips) for d in DIRECTIONS),'Player Actor requires eight walking directions.')
    fields={k:row[k] for k in ('actorId','officialRequestId','revision')}
    movement=row['settings'].get('movement',{})
    put(out/'Actor'/descriptor,{**fields,'name':row['settings']['name'],'clips':clips,'walkSpeed':movement.get('walkSpeed',0),'runSpeed':movement.get('runSpeed',0),
        'displayScalePercent':row['settings'].get('displayScalePercent',100)})
    return fields,{'id':actor_id,'officialRequestId':row['officialRequestId'],'revision':row['revision'],'npcId':row['settings']['npcId']}
def write_preload_manifest(root):
    files=[]
    for file in sorted(root.rglob('*')):
        if not file.is_file() or file.suffix not in ('.png','.wav','.json') or file.name=='preload-manifest.json':
            continue
        raw=file.read_bytes()
        files.append({'path':file.relative_to(root).as_posix(),'sha256':sha(raw),'bytes':len(raw)})
    put(root/'preload-manifest.json',{'schemaVersion':'ngs.unity-assembly-preload.v1','files':files})

def prop_variant_image(catalog,out,roots,ref):
    folder=inside(catalog,'props/'+ref['propId'])
    head=read(folder/'metadata.json')
    need(head['revision']>=ref['revision'],'Selected prop image release is unavailable')
    manifest=json.loads(verified(folder/'releases'/str(ref['revision'])/'manifest.json',ref['sha256']))
    need(manifest['propId']==ref['propId'] and manifest['revision']==ref['revision'] and (ref['propId'] in roots or
         any((manifest.get(key) or {}).get('propId') in roots for key in ('sourceProp','familyProp'))),
         'Selected detail image is not a published original or variant of the linked prop document')
    pin=manifest['media']['detail']
    need(pin['sha256']==ref['imageSha256'] and pin['mediaType']=='image/png','Selected detail image SHA-256 changed')
    return asset(out,folder/'assets'/pin['assetId'],pin['sha256'])
