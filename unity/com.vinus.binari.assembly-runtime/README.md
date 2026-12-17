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
   the latest published revision before entering Play. The normal Unity Play button
   waits for the same preparation. If preparation fails, Unity stays in Edit Mode.
   The running player never connects to NGS.
   The service origin must be HTTPS or loopback HTTP. Local NGS uses its
   normal same-machine authentication; custom editor/build automation can
   pass a temporary read-session bearer to `NgsAssemblyDownload.PrepareAsync`.
3. For an intentional offline run, use **VINUS > NGS > Open Published Assembly**
   to select a compiled package directory with `preload-manifest.json`,
   or use `-ngsAssemblyPackage /absolute/path`. The package directory is not
   a ZIP or Unity checkout. Live playback never falls back to an old revision
   on a network or validation failure. Any previously verified asset with the
   same digest is reused, and a revision appears only once all its files are
   installed and verified.
4. For an offline desktop build, use **Tools > VINUS > Stage Published Assembly
   for Offline Build** (or `NgsAssemblyBuildSnapshot.Stage` in build automation).
   In the build scene, set **Streaming Assets Snapshot** to `NGS/PublishedAssembly`
   and include that scene in the player build. The packaged snapshot is local;
   no account, endpoint, or command-line path is required. Do not commit the
   staged data. The build machine must prepare the sealed official snapshot
   before building.

Verification source is kept outside this installable package in the repository under `tools/unity/verification`.

## Distribution boundary

Only runtime code, generic presentation shaders, and an empty formal bootstrap
scene are distributed here. Published NGS scene data, maps, actor art, dialogue,
and cinematics do not enter Git or the Unity package. They are fetched from
the configured NGS playback endpoint into Unity's application-data cache.
Neither a ProjectBS checkout nor sample data are required.
