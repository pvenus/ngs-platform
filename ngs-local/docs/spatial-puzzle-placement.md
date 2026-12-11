# 3D puzzle placements

In Map Production, select a published 3D map and open **3D 퍼즐 배치**.
Select a region and a published Puzzle Production record. The placed instance
copies its design and exact ON/OFF prop-release pins; it does not regenerate
the art or modify the reusable record. The optional OFF art can be omitted.
Position uses Unity-style X/right, Y/up, Z/depth in 0.5 world-unit increments.
The isometric grid and map-camera view are authoring controls; the latter
overlays the published backdrop as a camera reference, not a Unity render
or a collision test.

Save submits the existing official `file.update` flow. Each 3D map owns an
independently revisioned `spatial-puzzles.<map hash>.json` document, read
through `/api/map-start?projectId=binari&spatialPuzzleMap=<mapId>`. Start
position and point portals stay in their existing separate documents;
this save never writes them. The file worker only forwards the deterministic
metadata mutation. PDS checks exact published prop resources, and Filex
checks the map mode, region membership, recipe binding, and save revision.
No new worker, generation pipeline, or alternate 2D contract is introduced.
