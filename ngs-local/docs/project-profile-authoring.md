# Project-profile authoring contract

Shared NGS UI, request transport, and execution policy; project profiles supply content and storage ownership, never a second app/service.

## Shared authoring

- One project home, document/image groups, roster, search, pager, detail tabs, reference picker, and request envelope. Master Concept uses the same `createConceptCategoryActions`, `concept.category.workflow`, required-section contract, read-only Markdown and regeneration affordance as Binari. Card project updates additionally carry the displayed revision and SHA-256 because its original catalog uses exact revision CAS. Add/update are supported; deletion is not introduced.
- All generation requests go to authenticated `POST /api/requests` with the existing `requestType/idempotencyKey/payload` envelope. Binari continues its existing RS/Planner/Filex writer path. The already operating card-company profile is an in-process adapter for its existing original root and job store, not a second listener or replica. Routing is only by authorized project ID; the card adapter returns a registered job receipt, not a fabricated RS receipt. Same key + same payload returns the same receipt; different payload rejects. Selection is registry-based and persists the selected knowledge ID; job execution dispatches only the corresponding registered worker. Actual completion requires validated output and original publication. Failed/interrupted jobs keep ID and asset ID for retry; no model fallback.
- Master Concept uses the existing document worker's `createRepresentativeRenderer`, `formatConceptSections`, exact source/outline, and restricted Codex CLI session. Deck and card-detail reuse its `buildAuthoringPrompt` and `executeTypedCodexDocument` with the selected art images and source data. Model output is one Markdown document; the worker never writes canonical data. The new domain-specific prompt templates are minimal; design and stylistic requirements are the selected Master Concept and user brief.
- Image authoring uses existing native ImageGen runner/session, pinned provider descriptor, exact source-reference inspection, tool result proof and publication validation. Card profile supplies 2:3, source image identity and material/style guide. The frame profile alone uses transparent aperture validation. Variants are independent outputs of a verified existing original; no copy-as-generation or animation/8-way processing. Future projects should define profile data/output constraints upfront and reuse these request/worker components.

## Card project original roots (no existing migration)

| Category | Root | Relative item |
|---|---|---|
| Master Concept | master-concepts/ | <concept-id>/concept.md, metadata.json |
| UI | ui-assets/ | <frame-id>/source.png, metadata.json |
| Character | characters/ | <character-id>/source.png, metadata.json |
| Card | cards/ | <card-id>/source.png, metadata.json |
| Card variant | cards/ | <card-id>/variants/<variant-id>/source.png, metadata.json |
| Deck | decks/ | <deck-id>/overview/overview.md, metadata.json |
| Deck card detail | decks/ | <deck-id>/card-details/<detail-id>/detail.md, metadata.json |

The existing card-company root is the canonical original storage for this profile; SQLite records are catalog metadata and the existing persisted queue. Document Markdown is read from its original file and hash verified, not duplicated in new metadata/records. A new card, deck or variant receives a fixed backend ID; document regeneration keeps the ID and increments revision only on a validated new publication. The deck references card/variant ID, revision and SHA-256; detail additionally pins one deck overview. Worker input snapshots the selected concept text and exact identity at intake. At execution the referenced art is read from the original and verified; ephemeral copies exist only inside worker scratch. No persistent cross-category artwork copy. All existing original assets, project name, concept IDs/revisions and permissions remain unchanged. The previous manual concept write endpoint is retired; the original concept files still read through the same ID.

## Verification and rollout

- Fixture coverage: real NGS common authenticated request intake, browser shared authoring controls and reference picker, mocked CLI document output, native exact-source descriptor proof, canonical write/readback, repeated receipt, revision conflict, retry and existing Binari contracts. No production model call.
- Deployment requires the corresponding worker bundle, including the unchanged shared document dependencies, before the Local NGS candidate is applied; previous pinned image-only worker does not gain a document renderer automatically. Use the worker repository’s `tools/release/prepare-card-studio.py` to prepare the exact approved Git commit, manifest and private bundle. It does not install or modify bindings. Install/activate by the existing approved worker release path, ensuring existing host binding and permission checks remain unchanged; verify actual worker manifest and Local NGS SHA after authorized rollout. No Space/Viewer/PDS-MCP reintroduction.
- The adapter is deliberately project-local because the deployed CardStore ID and root contracts differ from Binari's approved Filex category paths; moving those historical originals into Binari or sending to existing RS/Planner handlers with a fabricated project would break identity and authorization. A future unified persistent execution adapter may be planned separately after defining a migration, rather than silently relocating old data or claiming this adapter uses the Binari RS queue.
