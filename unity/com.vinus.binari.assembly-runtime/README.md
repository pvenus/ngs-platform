# VINUS NGS Assembly Runtime
This Unity 6000.3 package contains the NGS runtime, not the game content.
It includes only a neutral production bootstrap scene: no sample maps, actor art, dialogue, media,
or authoring/profile JSON. A separate, compiled v2 NGS assembly snapshot is required.

1. In a Unity 6000.3 3D (Built-In Render Pipeline) project, choose
   **Window > Package Manager > Add package from git URL** and use the repository URL
   with its package subdirectory, pinned to an approved Git ref:

   https://github.com/pvenus/ngs-platform.git?path=/unity/com.vinus.binari.assembly-runtime#APPROVED_REF

   A local repository checkout can instead use **Add package from disk** with this
   package.json. Use **Input Manager (Old)** or **Both** in Player Settings for
   WASD, arrow keys, and F.
2. Choose **VINUS > NGS > Open Published Assembly**, select the directory with
   `preload-manifest.json`, then enter Play. Alternatively, add the **VINUS >
   NGS Assembly Player** component to an empty GameObject, set its package
   directory, and use this scene in your build. A native player build can
   override the directory with `-ngsAssemblyPackage /absolute/path`.
3. The package directory is an ordinary local directory, not a ZIP, Unity
   checkout, NGS endpoint, or asset-cache fallback. The runtime rejects legacy
   playtests and loads only indexed/hash-checked package bytes. Keep the
   complete hierarchy, including `Actor/`, `Map/` and any content resources.

To verify the package in a blank Unity project without generating project
content or using NGS network access:

```sh
Unity -batchmode -nographics -projectPath "/path/to/blank/project" \
  -executeMethod Vinus.Binari.Runtime.Editor.BinariAssemblyVerifier.Run \
  -ngsAssemblyPackage "/path/to/compiled/snapshot" -logFile "/tmp/ngs-verify.log"
```

Successful setup is printed as `NGS_FORMAL_BLANK_PROJECT_PASS`; a failed
validation or startup exits nonzero. Do not add Unity's `-quit` flag because the
verifier enters Play mode before it exits. The verifier opens the package’s neutral production bootstrap scene
and does not save it. No Laya, Local NGS, Python or ProjectBS checkout is
required on the teammate's computer.

## Distribution boundary

Only runtime code, generic presentation shaders, and an empty formal bootstrap scene are distributed here. NGS scene data, maps, actor art, dialogue, and cinematics are versioned and distributed separately from this package. The package does not resolve a published revision from a Viewer URL yet; its stable input is an exact compiled v2 package directory sealed by its manifest. Neither a ProjectBS checkout nor AdventurePlaytest data are required.
