# Master Concept without a shared content index

The target contract keeps both existing category IDs and existing Markdown
paths. A display name is metadata, never a folder name.

```text
concept/
  <category-id>/
    content.md
    metadata.json           # item ID, name, placement/order, archive, body hash, revision
  groups/<group-id>/
    metadata.json           # group ID, title and group order; no category membership list
```

The group is an independently editable entity. Store each item's group
membership and position on that item, not in a shared category list. A group
without members must still survive. Root title/note/revision receipts used for
history remain in project metadata or existing private revision history, not
in a new mandatory public root catalog. Keep legacy history as an archive; a
new writer must not keep publishing the old shared catalog.

The read model derives category/group lists in memory from item and group
metadata. Callers that need a specific Story, TTS, or Prop guide resolve the
item ID, check active state / expected group and use its independently pinned
Markdown. Format and body-hash checks are consumer checks, not file-sync pair
requirements. The file synchronizer compares individual paths and SHA-256;
it does not inspect these JSON fields.

## Before switching the live tree

- The dry run (`dev/preview-concept-item-metadata.py`) reconstructs placement,
  order, archived fields, and existing body hashes. It detects missing or
  changed Markdown, duplicate IDs and ambiguous membership. It never writes
  to the canonical tree.
- Adapt Filex mutations and revisions, PDS guide resolution (Story, TTS,
  image/Prop/UI/background consumers), and NGS/Space/Viewer projections.
  Replace any PDS domain-checkpoint dependency on the old catalog with a
  publish/journal fence independent of UI metadata.
- Verify the new read and mutation paths on a copy without
  `concept/meta/content.json`. Cover add, rename, move, reorder, archive,
  restore and empty groups; ensure visual and guide requests still resolve
  existing IDs and hashes. Do not remove the live catalog before the
  replacement services have been verified together.
