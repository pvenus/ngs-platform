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
2. For live NGS playback, add **VINUS > NGS Assembly Player** to an empty
   GameObject in a saved Unity scene. Set **Ngs Service Url**, **Ngs Project Id**,
   and **Ngs Assembly Id**, select the GameObject, and use
   **Tools > VINUS > Prepare NGS Assembly and Play**. This verifies and installs
   the latest published revision before entering Play. Plain Play/runtime
   startup also checks the latest revision before creating the gameplay world.
   The service origin must be HTTPS or loopback HTTP. Local NGS uses its
   normal same-machine authentication; applications with authenticated
   remote access can pass a temporary read-session bearer to `SetNgsSource`.
3. For an intentional offline run, use **VINUS > NGS > Open Published Assembly**
   to select a compiled package directory with `preload-manifest.json`,
   or use `-ngsAssemblyPackage /absolute/path`. The package directory is not
   a ZIP or Unity checkout. Live playback never falls back to an old revision
   on a network or validation failure. Any previously verified asset with the
   same digest is reused, and a revision appears only once all its files are
   installed and verified.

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

Only runtime code, generic presentation shaders, and an empty formal bootstrap
scene are distributed here. Published NGS scene data, maps, actor art, dialogue,
and cinematics do not enter Git or the Unity package. They are fetched from
the configured NGS playback endpoint into Unity's application-data cache.
Neither a ProjectBS checkout nor sample data are required.
