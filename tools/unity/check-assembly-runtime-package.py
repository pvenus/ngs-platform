"""Verify that the team-facing UPM is strictly code and a neutral entry scene."""
from pathlib import Path
import json,re

p=Path(__file__).resolve().parents[2]/'unity/com.vinus.binari.assembly-runtime'
manifest=json.loads((p/'package.json').read_text())
assert manifest['name']=='com.vinus.binari.assembly-runtime' and manifest['unity']=='6000.3'
filetypes={'.cs','.asmdef','.json','.meta','.unity','.shader','.tss','.md'}
for f in p.rglob('*'):
 assert not f.is_symlink(),f
 if not f.is_file():continue
 assert f.suffix in filetypes,f
 assert not re.search(r'(?:playtest|fixture|testdata|samples~|walkthrough)',f.relative_to(p).as_posix(),re.I),f
 if f.suffix=='.json':assert f==p/'package.json',f
 if f.suffix=='.cs':
  spec=f.read_text()
  assert 'Vinus.Binari.BackgroundPlacement' not in spec and 'Vinus.Binari.Experimental' not in spec,f
  # The formal-layout denylist may name prohibited files, but it never opens them.
  if f.name!='ProductionAssemblyLayout.cs':
   for field in ('dig-playtest.json','prologue-runtime-profile.json','market-dialogue.json','AdventurePlaytest'):
    assert field not in spec,(f,field)
scenes=list(p.rglob('*.unity'))
assert len(scenes)==1 and scenes[0].name=='NGSAssemblyProduction.unity'
assert re.search(r'(?m)^  packageDirectory:\s*$',scenes[0].read_text()),'The neutral scene must not pin any real content path.'
print('UNITY_RUNTIME_ONLY_PACKAGE_OK',sum(f.is_file() for f in p.rglob('*')))
