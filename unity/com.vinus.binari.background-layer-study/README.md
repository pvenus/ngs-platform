# Binari Background Layer Study

Isolated Unity 6000.3 authoring tool for comparing a single scenery composition. Uses the original Binari project's Built-in rendering pipeline; it does not depend on any gameplay package. No colliders, interactable props, or runtime loaders. The shared reference PNG is available in the Inspector and never rendered or counted as a layer.

1. In the intended Unity 6000.3.10f1 project, add this package by selecting **Window → Package Manager → + → Install package from disk** and choosing this package's `package.json`.
2. Prepare the verified PNGs below the manifest directory. Keep authored dimensions and proportions; `shasum -a 256 path/to/image.png` supplies the checksum. Save JSON as below, expanding the two arrays to three far and three near to start. Each array supports one through six entries and is ordered back to front.
3. Outside Play mode, select **NGS → Background Layers → Import Study Manifest…**. The importer refuses to overwrite an existing study. It saves and highlights `Assets/NGS/DepthLayerStudy/<id>/Study.unity` and does not save or close the existing open project scenes. Open Study.unity alone to preview; edit layer transforms and the **Depth Layer Study** component in that scene.
4. In Game view choose 16:9 (QHD is 2560×1440). Compare **Off**, **Gentle**, and **Strong** in the Inspector. Check a layer's **Override Look** for that one layer. Off bypasses both profiles and overrides. Effective sample height defaults to **0 (native)** for now; it is a later comparison control, not a prescribed reduction.

```json
{
  "id": "abandoned-yard-study-01",
  "reference": {"file":"png/reference.png", "sha256":"<64 hex>"},
  "far": [
    {"file":"png/far-01.png","sha256":"<64 hex>","x":0,"y":0,"width":16}
  ],
  "near": [
    {"file":"png/near-01.png","sha256":"<64 hex>","x":0,"y":-3.7,"width":17}
  ]
}
```

**Placement:** fixed 16×9 world-unit camera, world center (0,0), +Y up. x/y describe each panel's centered pivot, including any transparent padding. Width sets uniform scale; visible height follows the authored aspect ratio, with no stretching. Art should be predominantly horizontal, with especially wide, low silhouette bands close to the camera, transparent above the band, and the playable center clear. Do not cut those bands out of the reference. Start with three planes of independently authored scenery in each group; adjust placement and group count based on the composed screen, not the isolated layers. 

**Look:** the reference and panel PNGs are byte-for-byte copies. The shader lets far panels recede via lower contrast and softening, and near panels recede via restrained shadow-weighted darkening. No destructive source processing. Compare all looks in the same camera with unchanged layer placement. A live Unity render and visual QA are still required.

Verification: C# runtime and Editor importer compiled separately against installed Unity 6000.3.10f1 reference assemblies. The editor was not launched and no study or shader render was created during this source-only check.
