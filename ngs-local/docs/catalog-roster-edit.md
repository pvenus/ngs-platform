# Catalog roster edit mode

Cinematic scenes and their animation lists, background, props, NPC, maps, and assembly share one toolbar, row checkboxes, and a confirmation dialog.
The left slot shows selected deletion only in edit mode. The right slot orders green create, edit and refresh icons, with an accessible label on each. The search input belongs on the next line without a duplicate visible label. Refresh rereads the published catalog, not the PDS sync queue. Checkboxes are hidden until edit mode.
Selecting a checkbox does not navigate, and submitting a deletion does not
remove a row optimistically. Once the canonical deletion is published and
replicated, a normal list refresh removes its entry. A partial intake failure
keeps only the failed entries selected for explicit retry.

The controller accepts a `deleteItem({id,title})` function from its authorized
workspace. It does not accept paths from the user or infer what to delete. Only
mount the controls when the folder deletion route for this type is truly ready.
The read path, search state and normal selection are unchanged in read-only
sessions. Background and cinematic scene search still use the same tokenization and scroll-anchor persistence.

Master concept and NPC mount one roster layout for create, edit, refresh,
search, 25-item pagination, rows and selection. While editing, the checkbox left
of the pager selects only deletable rows on that page; it never submits a
request. Each category supplies labels, filtering, grouping, read behavior and
authorized request callbacks.

Do not invent delete or create capabilities to make a toolbar look complete. UI and title have no existing selection-delete flow; master concept keeps grouped documents and detail edits; motion presets use detail conversion; the puzzle list comprises built-in demos. Standardize the supported catalog controls without replacing their detail actions. The audio layout keeps generation by category and track actions in the playlist; its selection controls appear only after edit, and the same checkboxes support both selection playback and deletion. Prop animation keeps its existing atomic batch request and shows checkboxes only after edit.

## Relationship-only edits

Story Design's cast tab uses the same edit toggle, row checkboxes and page
selection as the catalogs. One selection submits a single revision-guarded
`story.update` metadata request, not a file delete. Only the selected character
links (including old plan links grouped in the same row) are removed.
The add popup also supports selecting multiple published overviews in one
request. Story Markdown, character files and non-character references are kept.
The roster still shows published data until reloaded after publication.

## Physical scope

The user selects an entire catalog item, not its currently shown tab or a
version thumbnail. Every common `file.delete` request authorizes one physical
file **or** directory. Specify only published resources backed by the exact
current catalog identity. Do not delete shared preset/reference files or select
a parent directory that includes other rows.

- Props: one prop-owned folder including every revision and animation.
- NPCs: one NPC-owned folder, plus roster bookkeeping through the existing
  generation-fenced workflow delete authority. Never bypass the authority with
  an arbitrary folder move.
- Backgrounds: the current catalog uses independent PNG and metadata files, not
  item directories. Bind the exact pair by the source hash and existing receipt
  before using separate common requests, or migrate to individual owned
  directories before enabling. Do not pass the shared backgrounds directory.
- Cinematic scenes: the source PNG and its metadata pair, all (even archived)
  linked PNG sequence folders, and any related legacy MP4/metadata files must be
  bound to the same scene before removal. Do not infer membership from a
  filtered UI list. A write in flight for that scene must not re-publish it
  during deletion. Do not replace the feature with a hidden-items list.

The browser component can be tested with a mocked exact intake, but that does
not prove canonical deletion, stale target rejection, or Local/Space sync.
Never enable a category based on the browser test alone.
