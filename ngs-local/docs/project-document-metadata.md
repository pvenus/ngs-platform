# Project Markdown document metadata

Use one envelope for Master Concept, Story overview, Character overview,
and Prop overview. The file remains next to its own Markdown; no common
catalog, folder rename, or Markdown front-matter dependency is introduced.

```json
{
  "id": "<stable item ID>",
  "title": "<display title>",
  "updatedAt": 1797264000000,
  "options": { "imagePropIds": ["<prop image ID>"] }
}
```

`id`, `title`, and `updatedAt` are the only common required fields.
Use the original save time as epoch milliseconds. The folder determines the
document kind; do not copy the generic legacy `storyId` key into new character
or prop records. Master Concept generally omits `options` entirely. No order,
mode, group, body text, or delete-protection flag is included.

| Kind | Domain options |
| --- | --- |
| Story | `references` (character/story), `propDocumentReferences`, `backgroundReferences` |
| Character | Existing character kind and source/base references where present, `imageNpcIds` |
| Prop | `imagePropIds` |
| Master Concept | None currently |

Optional generated-document fields keep their existing request/revision
and intent semantics under `options`: `officialRequestId`, `revision`, and
`intent`. The rehearsal also retains `options.markdownSha256` while source
readers still enforce the old pin. It is not a required part of this form,
not a pairing rule for sync, and should be dropped after those consumers use
a verified file revision/hash instead. A missing option is not a request to
delete data: only the respective mutation command may remove a reference.

The document worker outputs Markdown only. The downstream metadata/file
stage owns this JSON and updates the save timestamp only on committed changes.
The current physical file paths are retained: `concept/<id>/`,
`stories/<id>/overview/`, `character-plans/<id>/overview/`, and
`prop-documents/<id>/overview/`. Other storages (chapters, dialogue,
cinematics, and character sub-plans) have their own contracts for now.

`dev/preview-project-document-meta.py` is intentionally read-only. It checks
known current fields and refuses unknown fields rather than dropping useful
data silently. Older overviews have no stored per-item time; rehearsal seeds
it from the source metadata file's time, not the replica's download time.
Before switching writers, use available published timestamps where reliable
and verify the original IDs, provenance, pins, and references across readers.
