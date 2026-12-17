# Folder-scoped replica sync

The canonical project root is a directory container. `projectMeta/project.json` and
`projectMeta/icon.png` live together under `projectMeta/`, alongside content folders such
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
wire/body limits still apply independently to each folder. The R2 Viewer
discovers a shallow granted folder index from Space, then compares just
one folder at a time using the same serial schedule. It commits a new
browser-facing snapshot only after completing the scoped pass. Old Viewer
installations keep their existing wire contract: newer Space presents virtual
root-header aliases backed by the exact `info/` object and SHA. The current
Viewer removes those aliases only after confirming the matching canonical
`info/` copies in its R2 mirror; the Space snapshot/manifest need not be
atomically updated across the migration.

Stories can opt into a separate [folder-digest protocol](story-sync-index.md); older Viewers still receive the existing folder list.

## Staged migration

Deploy compatible readers and the scoped PDS/receiver before enabling the
sender. `NGS_FILE_SYNC_FOLDER_MODE=1` opts in Local, and the separate
Space always uses folder-scoped passes.
Local and Space both discover published background layer set folders. Send each set
before the shared background-layer catalog so both browsers see complete entries.
Validate an unchanged second sweep transfers no bytes and a removed folder
only clears its own verified replica copies. Deploy Space before promoting
a Viewer with scoped manifest support; the prior Space response remains a
read-compatible fallback when explicitly reported as unsupported.

When authorized to move real data, retain an independent recovery copy of the
root metadata and compare both file digests; publish the `info/` pair first.
Verify the project card and icon through all environments that read it before
retiring the old root files. Do not retire an existing root copy if any
deployed reader still depends on it. No other content folder needs to move.

Legacy `info/` and root header files remain readable during a staged change. A negotiated Viewer receives the canonical scope; older viewers only receive projected aliases.

### 메인 스토리 원문

메인 스토리의 기준 파일은 `stories/<스토리 ID>/story.md` 한 개다. 같은 폴더의 `metadata.json`은 제목, 요청 사항, 리비전, 공식 요청 ID, 명시적으로 연결한 참조, 원문 무결성 해시만 가진다. 본문, 배역 또는 대본 데이터는 복제하지 않는다. 목록과 상세는 원문 해시를 검사하고 내용이 맞지 않으면 노출하지 않는다.

기존의 조립용 대본 문서는 마크다운 기획 문서로 바꾸지 않는다. 순수 메인 스토리 원본은 쓰기 없는 Filex 이관 사전 검증 후에, 원문이 화면에 보이던 내용과 동일하고 참조 및 리비전이 보존되는 경우에만 이관한다. 마크다운 생성·재생성의 공식 요청은 서비스, 문서 워커 및 Local 요청 릴레이를 함께 교체해야 한다.


### 캐릭터 개요·기획과 스토리 링크

캐릭터 개요의 본문은 `character-plans/<캐릭터 ID>/overview/overview.md`, 개별 기획 본문은 `character-plans/<캐릭터 ID>/plans/<기획 ID>/plan.md`에 한 개씩 저장한다. 각 폴더의 메타는 식별·리비전·공식 요청·요청 사항과 원문 해시를 갖는다. 기획의 기준 개요는 그 기획의 메타에 기록하며 기획 목록 전용 파일이나 개요에 집계된 기획 목록은 없다.

스토리의 캐릭터 참조 메타는 종류와 고유 ID만 가진다. 상세에서는 그 캐릭터의 현재 개요를 읽는다. 문서 생성 요청에서 선택하는 캐릭터 개요·기획은 생성 당시 정확한 버전으로 고정되지만 스토리의 링크 메타와는 별개다.

최초 스토리 생성에서는 캐릭터 설계 참조를 받지 않는다. 이전 스토리, 챕터, 독립 대사 참조만 선택할 수 있다. 게시된 스토리의 등장인물 연결은 별도 메타 수정 요청이다. 캐릭터 기획 재생성 역시 새 정식 요청이지만 새 기획을 만들지 않는다. 정확한 현재 `plan.md`와 수정 지시만으로 같은 기획 폴더의 다음 리비전을 게시하고, 개요의 현재 리비전이나 기획에 기록된 생성 당시 개요는 바꾸지 않는다.

프랍 문서의 개요는 `prop-documents/<프랍 문서 ID>/overview/overview.md` 한 개로 유지한다. 같은 폴더의 `metadata.json`에 문서 ID·리비전·공식 요청·원문 해시와 프랍 설계 ID 목록을 둔다. 스토리는 문서 ID만 연결한다. 이미지 원본·변형·축소본은 프랍 설계 저장소에 그대로 있고 복제하거나 삭제하지 않는다. Viewer에는 기존 스토리와 같은 cinematics 권한으로 개요와 메타만 동기화한다.

### Inbound document-category synchronization

The v1 protocol uses the dedicated PDS `npc_category_sync_v1_snapshot` tool and receiver
`ngs_category_sync_v1_index`, `ngs_category_sync_v1_begin`, and
`ngs_category_sync_v1_commit` tools. The established byte transport is reused.
PDS publishes a periodically prepared in-memory source index. Local and Space
object receivers build their own in-memory Stories inventory from D1/R2 file
metadata (not object bodies), and replace only changed immediate story folders
and the category digest when the replica advances. No storage schema or file
write is added. Before opening a transfer the sender requests the receiver's
category digest and checks it against PDS. On a difference it compares child
digests and opens one destination session per changed story folder. Commit verifies
the effective folder digest (or absence for removal) before closing. Failed
siblings do not stop the others; the next pass compares actual receiver state
again. File replacement and live source confirmation on deletion keep the
existing integrity checks.

Space has no whole-category Stories fallback. Local can temporarily keep its
existing category path until its source and object receiver are updated.

### Common category contract before the all-category cutover

A category's caller supplies the registered category ID only. The registered
adapter can specify its canonical root, what constitutes one independently
publishable folder, and the scoped read/write grant. The authoritative manifest
identifies individual files; matching the manifest is sufficient for completion. Category code does not choose comparisons, digests, retry,
deletion policy, scheduling, progress or cache invalidation. The inbound sender
already uses the same `withCategoryFolderSync` engine for Stories and the
`fixture-assets` conformance case. Viewer/receiver and PDS registries are still
Stories-specific in this candidate; do not assume other live catalogs are enabled.

The common protocol must maintain these invariants for every registration:

1. Compare the category digest first. A match reads no per-folder inventory and
   opens no receive session. On a difference, compare folder digests and request
   file lists and bytes only for mismatched folders.
2. Keep a reusable versioned interface for category index, folder inventory,
   begin, verified commit and abort; use identical wire normalization for every
   category. Sort stable keys by UTF-8 byte order, hash exact JSON tuples without
   extra whitespace, pin manifests to the source snapshot, and test with
   Unicode paths and removals. Path/identity rules and empty-folder behavior are
   explicit; no viewer transport silently falls back to a bulk read.
3. Treat a folder as the completion unit. Only a verified folder commit can
   advance its applied head; completing B must not advance or invalidate A if A
   failed. The engine handles live deletion confirmation. Missing, incomplete,
   unauthorized and definitely deleted are different states.
4. Keep ready state separate from saved content. Build indexes off to the side,
   publish the immutable memory view only when complete, and discard it if an
   overlapping source pass invalidates the scan. On restart, only sync waits;
   the last verified permitted data remains available to the app.
5. Before an all-category cutover, run the same contract suite against both
   transports for each registered policy, record dry-run coverage for every
   existing folder and authoritative file manifest, and verify cross-category concurrency
   limits and independent failures. A synthetic second category proves the
   engine can be reused, not that every live category is ready.

Master Concept uses the same v1 sender and receiver engines. Its new candidate
scope is only `concept/request.official.<64 hex>/`. The old IDs and legacy
catalog remain available through the previous path during copying, and the
new index has no deletion authority over them. A mixed project advertises
new folders only after a completed source scan; an initial scan is not an
empty inventory.
