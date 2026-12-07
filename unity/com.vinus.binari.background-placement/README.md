# NGS published background placement → Unity

The published NGS placement remains the source of truth. Web uses the
DOM-free `background-layer-placement-contract.mjs` to resolve the saved
image files, rectangle, clipping, visibility and draw order. The Node exporter
calls the same code. Unity consumes the resulting render plan and PNGs, not
the editable placement metadata or web code. The Unity renderer only converts
the render plan's top-left pixels to Unity sprite coordinates.

1. In NGS, open the detail separation result, place the parts and save the placement.
2. Export its canonical detail result directory from a checkout of ngs-platform:
   `node tools/background-placement/export-placement.mjs <detail-folder> <new-output-folder> [revision]`.
   Specify a revision to pin an immutable edition; otherwise it exports the latest published placement.
3. Install this package with **Package Manager → Add package from disk…**, selecting its `package.json`.
4. In Unity choose **NGS → Background → Import Published Placement…** and select
   `placement-render-plan.json` from the exported folder. Drag the resulting
   `Background.prefab` into the scene. Import never saves or changes the open scene.

A prefab is stored under its exact detail-bundle/revision folder, with separate
PNG textures. Import refuses to replace an existing prefab for the same revision.
Defaults: QHD center at local origin, 160 pixels per unit (16 world units wide),
and sort order -100 plus layer index. No terrain, collision, shader customization,
NGS writes or runtime Node dependency are included.

## Optional per-prop depth band

An opted-in prop stores just `start` and `end` heights in original PNG
pixels counting from its bottom. The shared plan splits the single PNG at
start: the back slice sorts below the actor and the front slice above.
Without the option the prop remains one sprite. The Unity component exposes
the shared band bounds and can receive the game's existing upper-sprite
overlap result; NGS itself includes the pixel-alpha collision playtest.
