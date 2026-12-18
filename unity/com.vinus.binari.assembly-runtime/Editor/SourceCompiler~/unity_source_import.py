"""Read published authoring data over authenticated NGS GETs and compile in the Unity editor cache."""
import argparse
from dataclasses import dataclass
import json
import os
from pathlib import Path, PurePosixPath
import re
import sys
import tempfile
from urllib.parse import urlsplit
from urllib.error import HTTPError
import production_io as io
from export_production_assembly import compile_into

class Ngs(io.LiveNgs):
    def __init__(self, origin, project):
        u=urlsplit(origin)
        self.local=u.scheme=='http' and u.hostname in ('127.0.0.1','localhost','::1')
        io.need(project=='binari' and (self.local or u.scheme=='https') and u.hostname
                and not(u.username or u.password or u.query or u.fragment or u.path.rstrip('/')),
                'Use an HTTPS NGS origin or a localhost NGS origin.')
        self.origin=origin.rstrip('/')
        self.project=project
        self.client=io.build_opener(io.ProxyHandler({}) if self.local else io.ProxyHandler(),
                                    io.NoRedirect(),io.HTTPCookieProcessor(io.CookieJar()))
        self.bearer=os.environ.get('NGS_SOURCE_READ_TOKEN') if not self.local else None
        if self.local:
            io.need(json.loads(self.get('/__npcgen_session')).get('state')=='authenticated','NGS sign-in is required.')

    def get(self,route,**q):
        headers={'Cache-Control':'no-cache, no-store'}
        if self.bearer: headers['Authorization']='Bearer '+self.bearer
        url=self.origin+route+('?' +io.urlencode(q) if q else '')
        try:
            with self.client.open(io.Request(url,headers=headers),timeout=30) as res:
                raw=res.read(32*1024*1024+1)
                io.need(len(raw)<=32*1024*1024,'NGS source exceeds the per-resource size limit.')
                return raw
        except HTTPError as error:
            if error.code==404: raise FileNotFoundError(f'NGS source missing ({route}): {q.get("path",q.get("item",""))}') from None
            raise ValueError(f'NGS source read failed (HTTP {error.code}): {route}') from None

    def source(self, path, **q):
        return self.get('/api/assembly-source',projectId=self.project,path=path,**q)

    def map_media(self,path,**q):
        digest=q['assetSha256']
        slot=io.cache_object(None,digest,'.png',lambda:self.get(path,**q))
        return slot.read_bytes() if slot else self.get(path,**q)

@dataclass(frozen=True)
class Catalog:
    live: Ngs
    key: str=''
    source_catalog=True
    def __truediv__(self, rest):
        path=PurePosixPath(rest)
        io.need(not path.is_absolute() and '..' not in path.parts and '\\' not in str(path),
                'Invalid NGS source path.')
        return Catalog(self.live, '/'.join(filter(None,(self.key,path.as_posix()))))
    def resolve(self,strict=False): return self
    def is_relative_to(self, other): return self.live is other.live and (not other.key or self.key.startswith(other.key+'/') or self.key==other.key)
    def relative_to(self, other): return PurePosixPath(self.key).relative_to(other.key)
    @property
    def parent(self): return Catalog(self.live, self.key.rpartition('/')[0])
    @property
    def name(self): return PurePosixPath(self.key).name
    @property
    def suffix(self): return PurePosixPath(self.key).suffix
    def read_bytes(self): return self.live.source(self.key)
    def read_verified(self,digest):
        return self.live.source(self.key,sha256=digest) if self.suffix in ('.png','.wav') else self.read_bytes()
    def is_file(self):
        try:
            self.read_bytes()
            return True
        except FileNotFoundError: return False
    def portraits(self,digest):
        io.need(re.fullmatch(r'[a-f0-9]{64}',digest),'Invalid portrait digest.')
        base=self/'assets/portraits'
        files=json.loads(self.live.source(base.key,view='portrait-files',sha256=digest))['files']
        return [Catalog(self.live,p) for p in files if isinstance(p,str) and p.startswith(base.key+'/')]

def main():
    parser=argparse.ArgumentParser()
    for field in ('origin','project','assembly','cache'): parser.add_argument('--'+field,required=True)
    args=parser.parse_args()
    cache=Path(args.cache).resolve()
    cache.mkdir(parents=True,exist_ok=True)
    io.ASSET_CACHE=cache/'objects'
    live=Ngs(args.origin,args.project)
    with tempfile.TemporaryDirectory(prefix='source-stage-',dir=cache) as temp:
        root=Path(temp)/'package';root.mkdir()
        meta=compile_into(Catalog(live),args.assembly,root,live)
        manifest=(root/'preload-manifest.json').read_bytes()
        identity=io.sha((args.origin+'\n'+args.project+'\n'+meta['id']+'\n'+meta['officialRequestId']+'\n').encode()+manifest)
        bundle=cache/('r'+str(meta['revision'])+'-'+identity)
        if bundle.exists():
            # An existing immutable folder must still match this compilation. No fallback to an old revision.
            io.need((bundle/'preload-manifest.json').read_bytes()==manifest,'Existing Unity import cache differs; clear that cache and retry.')
        else:
            try: root.rename(bundle)
            except OSError:
                io.need(bundle.is_dir() and (bundle/'preload-manifest.json').read_bytes()==manifest,
                        'Could not atomically install the Unity import cache.')
    print(json.dumps({k:meta[k] for k in ('id','officialRequestId','revision')} | {'path':str(bundle)}))

if __name__=='__main__':
    try: main()
    except Exception as e:
        print(str(e),file=sys.stderr)
        raise SystemExit(1)
