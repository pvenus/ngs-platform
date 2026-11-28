# Folder-scoped replica sync

The canonical project root is a directory container. `info/project.json` and
`info/icon.png` live together under `info/`, alongside content folders such
as `audio/`, `cinematics/`, `concept/`, `npcs/` and `props/`. Readers accept
the legacy root pair during a staged migration, but prefer the new location.
Neither the browser-facing project ID nor the icon URL changes.

A sender pass:

1. Takes a monotonic start time. Gets shallow folder names from both the
   canonical PDS and the destination, including destination-only folders.
2. Processes their union in A–Z order. Each comparison inventories one folder
   at both ends using project-relative paths. File transfer and the digest
   confirmation before removing a vanished copy remain unchanged. An
   incomplete folder stays in this pass and is retried with a short backoff;
   it never starts a new sweep at the first folder.
3. Finally checks only direct root files to clear legacy replica copies once
   `info/` has arrived. No descendant search is done by that transition step.
4. Starts the next round at or after both the end of the pass and
   `start + 60 seconds`. If the pass takes longer, the next one starts
   immediately, never concurrently with the preceding round for that destination.

No new project-wide file count cap is used for this folder mode. The existing
wire/body limits still apply independently to each folder. The Viewer pull
manifest format remains unchanged; it recognizes the new `info/` paths.

## Staged migration

Deploy compatible readers and the scoped PDS/receiver before enabling the
sender. `NGS_FILE_SYNC_FOLDER_MODE=1` opts in Local, and the separate
`NGS_SPACE_FILE_SYNC_FOLDER_MODE=1` opts in Space after its own rollout.
Validate an unchanged second sweep transfers no bytes and a removed folder
only clears its own verified replica copies. Leave Viewer distribution and
canonical data unchanged while the new readers are being checked.

When authorized to move real data, retain an independent recovery copy of the
root metadata and compare both file digests; publish the `info/` pair first.
Verify the project card and icon through all environments that read it before
retiring the old root files. Do not retire an existing root copy if any
deployed reader still depends on it. No other content folder needs to move.
