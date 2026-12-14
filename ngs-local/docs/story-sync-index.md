# Story diff index (Space → Viewer)

The existing folder-list and file transfer routes retain their old contract.
A Viewer reads the Story index at `/api/viewer/story-sync/v1/index` with an optional
last-complete cursor/digest. Per-folder manifests use `/api/viewer/story-sync/v1/files`.
New Viewers require this index for Stories and retain their last applied
Story data when Space does not support it. Other categories still sync.
An authorization failure is not negotiated away.

The index is separate from authored metadata. Space's object replica keeps
a private derived synchronization index on R2. It uses stored D1 file
versions (and the stored metadata of legacy objects during bootstrap),
not files decoded from the project. An unchanged cursor does not enumerate
Story file objects. After a change the server recomputes only the affected
folder digests from path and file SHA-256. The root digest is derived from
the ordered folder digests. Each unit has a private `files.json` under its
synchronization namespace; it records relative paths, file hashes and sizes.
The file is written before publishing the root index and is excluded from its
own digest. Viewers fetch that saved manifest for a changed scope; a digest
that no longer matches gets a conflict, never a mixed list. Initial discovery or an expired cursor can
return all folder digests, not a full list of files. Unindexed historical rows are retained locally, not transferred or deleted
through the old whole-Story inventory route.

An independent unit is `stories/<story-id>`, or a historical standalone
`stories/directions/<id>` folder. The receiver obtains a file manifest only
for an affected unit, matches it to the offered digest, and uses the existing
verified transfer and two-look deletion protocol. Every listed file is
independent: metadata, Markdown, and images may be added, updated, or removed
without companions. A folder is caught up only when its result matches the
authoritative manifest, including confirmed deletions. Successful folders keep
their own locally pinned replica
versions even if another folder fails. The root cursor advances only
after all changes are resolved; successful siblings retain their digest
so they are not rechecked on retry. Permission revocation clears the
authorized display rather than falling back to a less restrictive path.

The Codex-backed Viewer can poll the smaller Story index every 30 seconds
between ordinary project passes, with no concurrent writer and without
accelerating other categories. Browser Viewer uses the same Story index during its project sync.
The inbound source path is documented separately in folder-sync.md. No project
content, IDs, or authored metadata are migrated by the Viewer change.

On restart Viewer renders the previously verified disk projection without
waiting for its in-memory Story lookup. Only Story sync waits for that lookup,
which is built in short yielded batches. Each successful folder publishes a
new prepared view and persists the verified snapshot; failed siblings keep
their previous pins. The next pass reuses the prepared view rather than
recalculating earlier folder hashes.

The category index engine serves Master Concept through the dedicated
`/api/viewer/concept-sync/v1/index` and `/api/viewer/concept-sync/v1/files`
routes with the Concept grant. The v1 index owns only flat
`concept/request.official.<64hex>/` items. Each item's `metadata.json`
and `content.md` can change independently. Older IDs and the shared
catalog stay on the legacy read route and remain visible; v1 cannot compare,
replace, or delete them. Nothing switches the visible legacy catalog to
the copied items automatically. For projects without new IDs there is no
new Concept index until the first new item arrives.
