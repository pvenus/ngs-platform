# NGS title package importer

Copy `NgsTitlePackageImporter.cs` into the existing NGS Unity Editor assembly beside `NgsTitleConverter.cs`. It is the editor adapter for the ZIP exported by the NGS Title workspace. It depends on the Unity title metadata converter and runtime already installed in the project, not on the NGS service at Editor runtime.

The import validates bounded entries, exact paths, the published manifest hash and each asset SHA before extracting an independent title revision. It delegates clip construction and scene creation to `NgsTitleConverter`; it does not add any runtime download code.

## Title button sounds

For the optional per-button WAV, update `NgsTitlePackageImporter.cs` and
`NgsTitleConverter.cs` in `Assets/NGS/Editor/Title` and copy both scripts in
`unity/TitleRuntime` into `Assets/NGS/Runtime/Title` alongside the existing
layout and opening classes. Replace the matching scripts in place so existing
scenes retain their MonoBehaviour GUID references.

An NGS title may pin a separate published effect and volume for each of
`enter` and `quit`. Its archive carries the effect only as `Art/enter.wav`
or `Art/quit.wav`. The importer checks the canonical path, the exact
published effect hash and matching volume. Titles with no effect do not need
a new export. Unity copies the sound into each newly generated scene's assets
and links it as a non-looping, two-dimensional cue, independent from BGM and
its fade. Enter can transition without cutting the cue; Quit allows its short
tail to finish before closing. This does not change the default scene or
Build Settings unless the importer checkbox is selected.
