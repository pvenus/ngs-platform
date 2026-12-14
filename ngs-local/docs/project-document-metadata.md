# Project Markdown document metadata

Use one envelope for Master Concept, Story overview, Character overview,
and Prop overview. The file remains next to its own Markdown; no common
catalog, folder rename, or Markdown front-matter dependency is introduced.

```json
{
  "id": "<stable item ID>",
  "title": "<display title>",
  "updatedAt": 1797264000000,
  "officialRequestId": "<actual completed request ID>",
  "revision": 1,
  "intent": "<verified editorial intent>",
  "markdownSha256": "<published Markdown SHA-256>",
  "options": { "imagePropIds": ["<prop image ID>"] }
}
```

All top-level fields shown except `options` are required for all four kinds.
The folder identifies document kind. `updatedAt` is source save time in epoch
milliseconds. `officialRequestId` comes from the actual publishing request,
`revision` is per item, and `markdownSha256` is calculated from the exact
published Markdown bytes. The file synchronizer still treats both files
independently and does not interpret this metadata hash as a pairing rule.
Do not copy the legacy `storyId` key into other kinds, and do not include
group, manual order, mode, body text, or delete protection.

| Kind | Domain-specific options only |
| --- | --- |
| Story | `references` (character/story), `propDocumentReferences`, `backgroundReferences` |
| Character | Existing character kind and source/base references where present, `imageNpcIds` |
| Prop | `imagePropIds` |
| Master Concept | None currently; omit `options` |

Markdown revision workflow must not vary by kind: the planner hands off a
revision with the same validate/generate/publish behavior, including retries.
Document kind selects its own prompt provider. The document worker outputs
Markdown only. The downstream metadata/file stage owns the common JSON form,
preserves prior options unless explicitly changed, and advances metadata only
on committed publication. The physical paths remain `concept/<id>/`,
`stories/<id>/overview/`, `character-plans/<id>/overview/`, and
`prop-documents/<id>/overview/`. Chapters, dialogue, cinematics and character
sub-plans are outside this overview migration.

## Rehearsal and provenance

`dev/preview-project-document-meta.py` never writes to the sources; it can optionally build an isolated rehearsal tree. For Master Concept,
require the legacy body's published hash to match a committed Filex receipt
and its completed Planner task for the same item. The matched item revision
is the count of distinct verified publishing requests up to the current
receipt. Preserve the request intent where provided. For an explicit old
Markdown-migration request without further instructions, record its verified
migration purpose rather than inventing an original creative brief. Hash the
normalized body that will actually be published. If no authenticated match
exists, reject the migration rather than manufacture a request ID.

Existing Story/Character/Prop overviews already contain real provenance and
hash values; retain them at top level. Rehearsal uses canonical file mtime
for overviews that did not yet save a timestamp, never the replica download
time. Before switching live writers, verify original IDs, provenance, hashes,
and references across all consumers.
