# Document folder synchronization
The indexed synchronization owns exactly four project roots:

| Root | Indexed, per official item ID |
| --- | --- |
| `concept` | `content.md`, `metadata.json` |
| `stories` | `overview/{story.md,metadata.json}`, `chapters/<id>/{chapter.md,metadata.json}`, `dialogues/<id>/{dialogue.md,metadata.json}` |
| `character-plans` | `overview/{overview.md,metadata.json}`, `plans/<id>/{plan.md,metadata.json}` |
| `prop-documents` | `overview/{overview.md,metadata.json}` |

The project-root pass is shallow. The Story legacy pass receives the inverse
path set of the Story document pass; both the manifest and its deletion input
are filtered. All of `directions/` (metadata and imagery) stays legacy, as do
older Concept IDs and the old Concept catalog. NPC art, prop art, audio and
production folders do not enter this index. No content is copied or reordered
by defining these scopes.

PDS hashes only the owned document files, then publishes atomically in memory.
It skips categories in use and discards a scan if a lease started in the
meantime. An uninitialized index does not authorize a sync. Space uses stored
object digests, not body reads, and returns the small root token first.
Changed folders return their own individual-file manifests. Each file advances
independently, and deletion must be reconfirmed against the appropriate source
scope. A denied request is never retried through a broader route.

Space → Viewer uses dedicated `story-sync`, `concept-sync`, `character-sync`,
and `prop-document-sync` v1 read routes over the existing grants. Viewer
retains its verified display during initial in-memory indexing and persists
per-folder progress. Ordinary material uses its existing sync schedule.
