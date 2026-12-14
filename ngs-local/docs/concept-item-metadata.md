# Flat Master Concept

The target keeps existing item IDs and Markdown paths. New metadata has only
`id`, `title` and `updatedAt` (source save time, epoch milliseconds).

```text
concept/<item-id>/
  content.md
  metadata.json
```

There is no root `content.json`, group data, manual ordering, `mode`, or duplicated
source hash. The roster reads item metadata and sorts by source save time
descending, then by ID. Body absence never hides a metadata-backed row. The
sync engine continues to transfer any changed file independently.

The rehearsal tool verifies legacy metadata and Markdown hashes without
writing to the source. An optional new output directory receives only the
flat structure. Eight converted Markdown files had legacy category/field
markers removed without removing content or markers inside fenced code.
New writes must set source save time explicitly. The old catalog lacks
per-item savedAt, so the staging copy seeds it using the canonical body mtime;
the display does not use replica/download mtime.

## Cutover checks

- Shared NGS/Space/Viewer reading supports the flat source. The prior
  presentation is used only while the live source still has the old catalog.
- Story and TTS can resolve their flat guides by stable item ID and compute a
  digest from the actual guide text. Keep the active guide contract in request
  consumers, not the file synchronizer.
- Before replacing the live canonical tree, update Filex create/edit/delete,
  request UI, and remaining guide consumers (including image/Prop/UI and
  BGM selection); remove their root catalog/hierarchy dependencies. Replace
  any PDS publish fence tied to the catalog. Keep existing private audit
  history readable. Verify each reader and writer against the catalog-free
  staging layout and retire the old branches during the coordinated switch.
