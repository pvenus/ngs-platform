# Assembly prop workspace (Local NGS)

Use **리소스 → 조립 프랍**. The common catalog roster supplies creation,
edit/selection, confirmed deletion, refresh, search and pagination. A formal
generation request creates one roof, pillar, wall or house; it never treats
the four types as axes of a single request. A selected published background
layer artifact is pinned by ID, revision, ID within the set, and SHA-256.
The image worker creates the dimensional original first, then uses that exact
saved original to produce the fixed-side and depth-face sheet.

The local browser submits to the existing queue using
`prop.assembly.generate` or `prop.assembly.revise`. Revision retains the
item ID and requires the current published revision. The official
`file.delete` workflow checks a single item folder and revision/request pin.
Local admission never writes catalog files directly. Store and publish are
separate; an original-only row identifies that the original is saved, not
that a sheet or the entire request is complete. If a draft retains its
original after cancellation or failure, its checked row submits the same
pinned deletion. The server prevents deletion while the workflow is active.

The standard per-item replica layout is
`cinematics/assembly-props/{itemId}/source.json` plus content-addressed
PNG assets. The authoritative index is `cinematics/assembly-props/meta/content.json`.
Synchronize item folders before the catalog; the Local reader serves only
matching row and image hashes and preserves already-read rows while an item
is being updated. Fresh rows come first by the authoritative timestamp. An
older source which has not negotiated this subtree may not prune Local
assembly-prop files.
