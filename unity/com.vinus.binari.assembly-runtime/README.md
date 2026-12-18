# VINUS NGS Assembly Runtime
This Unity 6000.3 package contains the NGS runtime, not the game content.
It includes only a neutral production bootstrap scene: no sample maps, actor art, dialogue, media,
or authoring/profile JSON. The editor compiles a local v2 assembly snapshot directly from published NGS authoring data.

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
   the latest published authoring revision and its referenced resources before entering
   Play. The normal Play button runs the same import. No server-side compiled
   snapshot or publication is required. If preparation fails, Unity stays in Edit Mode.
   The running player never connects to NGS.
   The editor compiler requires Python 3.9+ and Node.js 20+. It uses `python3`
   (Windows: `python`) and `node` from the editor PATH; `NGS_SOURCE_PYTHON`
   and `NGS_MAP_NODE` override those executables.
   The service origin must be HTTPS or loopback HTTP. Local NGS uses its normal
   same-machine authentication. HTTPS endpoints that accept scoped bearer
   authentication can supply `NGS_SOURCE_READ_TOKEN` in the editor environment.
   The service must implement the shared `/api/assembly-source` read endpoint.
   It accepts no compiler binaries, script paths or write commands from NGS.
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
   before building from the editor import cache.

Verification source is kept outside this installable package in the repository under `tools/unity/verification`.

## Distribution boundary

Only runtime/editor code, generic presentation shaders, and an empty formal bootstrap
scene are distributed here. Published NGS scene data, maps, actor art, dialogue,
and cinematics do not enter Git or the Unity package. They are fetched from
authenticated NGS source APIs and compiled into Unity's application-data cache.
Neither a ProjectBS checkout nor sample data are required.

Placed world Actors are separate scene instances. They never take over player input.
The editor preloads their exact Actor assets, and the runtime plays the assigned directional
idle clip when available, without moving the character. Player idle uses the same directional
clip after actual walking or running stops.

## Independently playable memory branches

In Assembly Play, wire the memory scenes from the same host state with different
trigger props and individual return states. Give each the same continuation.
On every return state, draw both links without an additional trigger: one back to
the shared host state, one to the continuation. The compiler checks the entire
group and derives its condition from the mounted scene IDs: return to the host
while any memory remains; advance only when all have finished. The runtime
consumes completed memory triggers, not prop names, colors, or card positions.
Single-memory and explicitly sequential routes retain their existing behavior.
