# Arrangement, authored map and Assembly Play
- A detailed background layout is the independent visual source: sprites, transforms,
  draw order, prop collision, extra and clearance. Do not add navigation or actor
  perspective to its placement JSON.
- A map produced in Map Creation owns regions, movement, spawn, links/warps and
  per-region perspective. The arrangement belongs on the map's background reference
  side, not inside the movement or actor contract. Changing map movement does not
  rewrite a detailed layout.
- An Assembly Play publication selects a map and an Actor. The renderer consumes
  the authored map and the Actor's actual emitted motion frames together. When
  `regions[].perspective.actorScalePercent` is present, `{near,far}` are integer
  `1..400` ratios of the final frame, anchored to existing near/far points. At 100%
  a final frame measures its native pixels in the QHD reference map; 50% is half that
  height. Do not divide by the upscale factor or apply a second actor display/clip
  size multiplier. Camera zoom is independent of the map-space size. Earlier
  published maps lacking the field retain their previously authored appearance.
