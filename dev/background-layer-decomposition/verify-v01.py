from pathlib import Path
import json,sys
from io import BytesIO
from PIL import Image
from compose import build
from verify_bundle import verify_bundle
d=Path(sys.argv[1])
data=json.loads((d/'layer-depth-manifest.json').read_text())
s=data['source']
plan={'reference':{'bundleId':'background.layers.b877f99831954e03b1f6f1a4767db8b0fcedf6e329aef5dedd73cb6a4ba83fba','sha256':s['sha256']},'parts':[]}
masks={}
for p in data['layers']:
    a=Image.new('L',(s['width'],s['height']))
    a.paste(Image.open(d/p['file']).getchannel('A'),(p['x'],p['y']))
    b=BytesIO();a.save(b,format='PNG');masks[p['id']]=b.getvalue()
    plan['parts'].append(dict(id=p['id'],meaning=p['meaning'],band={'원경':'far','중경':'middle','근경':'near'}[p['band']],
        depth=p['depth'],softness=p['look']['detailSoftening'],shade=p['look']['foregroundShade']))
result, files=build((d/'original.png').read_bytes(),plan,masks)
assert len(result['assets'])==15
print(f"{len(result['layers'])} layers, {s['width']}×{s['height']}, 0 changed pixels")
try: build((d/'original.png').read_bytes(),{**plan,'reference':{'sha256':'0'*64}},masks)
except ValueError as e: assert str(e)=='source pin mismatch'
else: raise AssertionError('accepted a mismatched source pin')

assert verify_bundle(result, lambda sha: files[sha+'.png']) == dict(parts=14,comparedPixels=3686400,mismatchedPixels=0)
moon=next(i for i in result['assets'] if i['id']=='moon')
assert moon['role']=='far'
assert Image.open(BytesIO(files[moon['sha256']+'.png'])).getchannel('A').getextrema()==(0,255)
try: verify_bundle(result, lambda sha: files[sha+'.png']+b'changed')
except ValueError as e: assert str(e)=='asset integrity mismatch'
else: raise AssertionError('accepted corrupted asset')
print('verified publish candidate: 14 parts, far layer alpha, digest and exact source pixel ownership')
