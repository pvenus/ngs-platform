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
and sort order -100 plus layer index for back/background and +100 plus index
for the front slices. Put the actor on the same Sorting Layer (Default at import),
with its sorting order between those two bands (e.g. 0). No terrain generation,
shader replacement, NGS writes or runtime Node dependency are included.

## Optional per-prop depth band

An opted-in prop stores just `start` and `end` heights in the original PNG's
pixels counting from its bottom (defaults: 0 and image height). The shared
export plan contains both clipped sprite slices and exact opaque-pixel
rectangles derived from the original alpha. Unity does not decode alpha or
reimplement extraction. The two renderers reuse the same PNG; the back slice
sorts below the actor and the front slice above. A prop with depth turned off
remains a single sprite with no depth collision.

Each opted-in prop has its own `BackgroundPropDepth` and one
`CustomCollider2D` containing all opaque portions of the collision band.
Transparent holes and pixels outside the band do not block movement.
Place the actor on a layer that collides with the prop layer and move it
through Unity 2D physics (for example, a Dynamic Rigidbody2D with zero gravity
and a non-trigger movement collider). Moving a Transform directly does not
give physics-driven blocking. An actor registered to the prop can subscribe
to `ActorCollisionEntered`; the prop exposes `CollisionShape` for any additional
project-specific contact queries.

After instantiating the background, provide the actor's feet transform and
body collider explicitly. This searches only the supplied prefab instance
once and leaves all decisions inside each prop:

```csharp
using Vinus.Binari.BackgroundPlacement;

BackgroundPlacement.RegisterActor(backgroundInstance, seojinFoot, seojinBodyCollider);
```

Alternatively call `prop.RegisterActor(seojinFoot, seojinBodyCollider)` for a
single prop or assign the references on the scene instance in the Inspector.
Use `BackgroundPlacement.RegisterActor(backgroundInstance, null, null)` to
unregister. The body is used for occlusion bounds and may be separate from the
actor's movement collider. A trigger/body on the same Rigidbody2D as the actor's
movement collider is supported for collision event matching.

A prop fades only its front slice to 50% when the foot is strictly above the
band's end and the body's screen-plane bounds overlap the upper slice's opaque
pixels. Its back slice is unaffected and walking away restores normal opacity.
No global actor lookup or scene-specific rule code is required.

## Optional passed-prop perspective

Some published layers include a perspective profile sampled by the common
placement contract. The same actor registration supplies the foot; it can
also be assigned directly to `BackgroundPropPerspective` when no depth band
is needed. The prop stays at 100% until the foot crosses its original,
unscaled top. Moving farther up enlarges the prop using the shared samples,
while moving back restores the original size. The original bottom-center
anchor remains fixed. Both sprite slices and any collision band follow the
same parent transform. A perspective-only prop does not gain a collider.

## Far-layer parallax

The exported render plan defines the sky and distant-scenery parallax without
modifying saved placement data. Both layers start enlarged to 120% about their
shared-plan pivots, and use the registered foot's horizontal position to move
opposite the actor at different rates. The common plan caps shifts to preserve
its intended coverage. Unity creates these sprites from the full source rather
than a pre-cropped viewport rectangle, so previously off-camera pixels remain
available; frame the placement canvas with the game camera. Only horizontal
motion is applied on top of the static zoom. Without an actor reference the
layers keep the enlarged baseline.
