# Browser-local aperture library — implementation plan

**State:** IMPLEMENTED with scoped verification — authorised by Andy, 15 October 2026, with separate feature commits. Gerber/DXF/SVG imports, names/notes/search, browser storage, backup/restore, selection/matching/D-code replacement and self-contained projects are implemented. Exact1200×640 native verification was unavailable because the host ignored its viewport override; actual1280×720 reviewed. No separate Firefox or full historical milestone gate claim.

## Purpose and observable outcome

Users create and maintain their own reusable apertures and patterns, stored locally in their browser. They can replace selected artwork, find and replace saved source patterns, or replace occurrences of a chosen Gerber D-code. The library can be exported, backed up and restored independently of application releases and project files.

The library is separate from the application bundle and server. IndexedDB holds the working copy in the user's browser profile; a documented portable file format provides durable backups. Projects embed the exact definitions and replacement settings they use, so opening a project never requires the library to be present.

## Scope and boundaries

- Create entries from complete selected resolved artwork, imported DXF/SVG/Gerber replacement sources, and numerical circle/rectangle/obround/regular-polygon definitions. Reuse admitted import and geometry capabilities; do not introduce unverified geometry support.
- Name, tag, search, preview, duplicate, revise and delete entries. Preserve physical dimensions, holes, disconnected components and approximation evidence.
- Save source-to-replacement rules for geometry matching and explicitly configured D-code replacement.
- Preview changes, choose occurrences, acknowledge warnings and apply one undoable transaction through the existing canonical material pipeline.
- Export/import complete libraries and selected entries using standard file inputs and Blob downloads. No external filesystem picker/handle APIs, remote storage, account synchronisation or automatic disk writes.
- No modified original-Gerber command export promise. Existing resolved-artwork exports remain the output contract.

## 1. Durable records and coordinate contracts

Define UI-independent, versioned records before implementing storage or panels:

| Record | Required contents |
| --- | --- |
| Library identity | Stable library UUID, format version, creation/update times and revision |
| Shape revision | Stable entry UUID and immutable revision ID; name/tags/notes; local-mm geometry; anchor/orientation; optional editable definition; required capabilities; approximation budgets; provenance |
| Geometry rule | Saved source geometry/anchor; pinned replacement revision; matching tolerance in mm; rotation policy; explicit reflection/scale policy; placement transform |
| D-code rule | Pinned replacement revision; aperture-definition fingerprint; occurrence policy; source-transform policy; alignment; optional file/D-code hints and definition metadata |
| Backup state | Latest exported revision and time, distinguished from confirmed on-disk backup |

All geometry uses millimetres, Y up, in a local frame independent of board placement and display UCS. Preserve analytic circles/arcs and explicit contour ownership. An anchor need not lie within material. Defaults use a clearly labelled bounds centre; users may choose the source aperture origin or a picked reference point. Normalising an entry must preserve its physical anchor relationships and must not silently rotate, reflect or rescale it.

Retain numerical definitions for editable primitives and a resolved geometry snapshot with its geometry-format version. On migration or regeneration, validate that the definition and snapshot agree within recorded tolerance; never silently replace a saved result with newly generated geometry. Imported or captured artwork can remain geometry-only entries.

Store original source bytes and interpretation settings only when needed for provenance/reconstruction. Capturing a selection must not automatically include the entire board's Gerber source. Thumbnails, search indexes and runtime object IDs are disposable derived data, not portable geometry authority.

Revision IDs are immutable and content-addressed where useful. Editing creates a new revision. Rules pin a revision and offer an explicit update to a newer one. Retain revisions referenced by rules; deletion must expose dependencies before removing them. Projects retain independent snapshots.

## 2. Three replacement modes

### Selected artwork

Select complete current material items, choose a library entry and choose **each item** or **whole selection as one pattern**. Each-item placement has an explicit orientation; do not infer orientation from a bounds rectangle. Reuse current alignment, preview, warning, apply and undo behaviour. Removal must retain holes and other unselected material according to the existing replacement contract.

### Saved source matching

Capture a source pattern, choose its replacement revision and save a rule. Search explicit layer scope using existing complete-boundary/hole matching. Defaults allow translation/rotation; reflection and scaling require explicit opt-in and verified support. Preserve physical tolerances and existing incomplete/uncertain states. Symmetry ambiguity requires review or an explicit saved orientation policy. Incomplete searches cannot be presented as exhaustive results.

Show occurrence count, rotation and source/replacement dimensions. Users can exclude matches. Detect overlapping accepted sets and refuse conflicting replacement rather than removing the same material twice. Preview and application use the same prepared result.

### Gerber D-code

D-codes are local to each Gerber file. The target selector identifies **layer + D-code + aperture-definition snapshot**, including redefinitions of the same number. Show definition type, physical dimensions, attributes, flash count and draw/arc use. Never match D12 across unrelated layers by number alone.

Initial D-code application supports explicitly selected flash occurrences (D03). A flash includes the aperture's complete local material, which may contain holes or several disconnected pieces. Place the replacement relative to the recorded aperture origin, carrying supported per-occurrence transforms, repeat placement and dark/clear ordering. Explain the default source-transform inheritance and expose any override explicitly. Do not substitute bounds-centre placement for aperture-origin placement.

Replacing a source aperture is an operation-level edit: substitute the selected flash operands and resolve the entire ordered source sequence. Do not subtract their visible footprint from final material and assume neighbouring overlaps are preserved. Preserve source history and store the override separately; preview/export consume the resulting canonical material.

D01 line/arc sweeps, nested aperture-block use, unsupported transformed image contexts and unavailable provenance require explicit diagnostics. If the chosen definition has draw uses, show them as unsupported and require a deliberate **flashes only** choice; never label this as replacement of every use. Full sweep substitution is later correctness-sensitive work, requiring independently validated sweep algorithms for library shapes. Nested block occurrences also require a separately proven replay contract before admission.

After resolved-artwork edits have invalidated source replay, refuse D-code application with a precise reason and offer the selected-artwork or geometry-matching mode. Do not discard edits, reinterpret original source as current artwork, or claim unique source contribution from a provenance highlight. Support coexistence only when the complete operation chain can be replayed without loss.

Saved D-code rules use a versioned aperture-definition fingerprint as their durable selector. Numbers, filenames and layer names are hints. Rebinding to another file requires an explicit layer/definition review. Fingerprints include physical units, macro/block dependencies and relevant definition state; tolerance-based equivalence belongs to geometry matching, not fingerprint identity. Similar geometry is not automatically the same definition.

## 3. IndexedDB working storage

Keep a browser-only repository adapter separate from codecs, geometry and the standalone parser. Use a dedicated library database with stores for entries, immutable revisions, rules, content blobs and metadata. Reuse existing workspace dependencies where suitable; add dependencies through pnpm only if necessary.

- Make saves and rule/dependency updates transactional. Show success only after transaction completion; surface quota, permission and storage failures while preserving recoverable drafts.
- Request persistent storage where available; show granted/best-effort/unavailable status. Persistence protects against normal eviction but is not an external backup.
- Explain that storage belongs to the current site origin and browser profile. Changing host, scheme or port, using another browser/profile, private browsing or clearing site data can make the library unavailable or remove it.
- Handle database upgrade blocking by other tabs, connection invalidation and concurrent revisions. Use optimistic revision checks; never silently overwrite a newer tab's changes. Notify other tabs to refresh their views.
- Keep IndexedDB schema version separate from portable format and geometry versions. Upgrade records transactionally; preserve the old database when an upgrade aborts.
- Do not store authoritative library geometry in localStorage, cookies, app settings or caches. Never clear this database as part of ordinary app-cache reset.

The library panel displays entry count, storage status and changes since last export. An export records that a download was initiated, not proof that a file was saved or retained. The application must not claim browser storage is permanent or automatically backed up.

## 4. Portable backup and restore

Specify `.gsaplib` as a ZIP-based container using the existing bounded ZIP/DEFLATE infrastructure. Publish a JSON schema and format description alongside the implementation. Include a manifest, JSON records, content-addressed geometry and optional original source assets; include SHA-256 checksums. Previews are optional and regenerable. Checksums detect corruption, not trusted authorship.

Manifest fields include a format identifier, major/minor format version, library UUID, export revision/time, required capabilities and member hashes. Specify coordinate system, units, numeric representation and contour topology. Keep any allowed precision loss explicit; do not use an undocumented application-memory serialisation as the interchange format.

Export all entries/rules or a selected dependency closure, including pinned revisions. Restore into an empty browser and merge into an existing library. Validate archive structure, paths, decompressed size, member counts, numeric values, geometry budgets, hashes and references before publishing anything. Reuse resource-policy patterns from project files, with separate library limits.

Present an import summary with new, identical and conflicting records. Identical revisions deduplicate. Conflicting identities offer skip, import as copy (remapping dependent IDs), or explicit replacement after dependency review. Default to preserving existing records. Validate in a Worker, then publish in one IndexedDB transaction; cancellation or failure leaves existing data unchanged. Whole-library replacement needs an explicit destructive-action confirmation and an export opportunity.

Support explicit migrations from released older schemas. Reject unknown required capabilities and newer incompatible major versions without mutating the library. Preserve documented optional extension fields through export/resave. Maintain frozen old-format files and migration expectations. Never modify the user's original backup in place.

No format is guaranteed future-proof. The durable recovery contract is a published schema, portable geometry, retained sources where relevant, controlled migrations and independently readable backup files.

## 5. Project and operation persistence

Reuse `apps/web/project/{schema,codec,state}.ts` capability/version admission. Projects embed exact replacement revisions, placement/matching settings, authoritative material and any replay baseline/overrides required to adjust operations later. Library UUID/revision links are informational only.

Reopening a project without its library must retain geometry and editable admitted operations. Changing or deleting a library entry must not alter an existing project. Updating a project operation to another library revision is explicit, previews the change and creates one undoable edit. A source-replay D-code override must survive save/reopen with its exact definition/occurrence identities or be explicitly rejected as unsupported before saving.

## 6. Compact user interface

Add a Library view in the existing replacement dock, with compact searchable rows and a selected-entry preview showing dimensions, anchor, revision and approximation status. Use CSS Modules and shared tokens; retain the 1200 × 640 minimum workspace, keyboard navigation and independent scrolling.

Actions: **New**, **Save selection**, **Import shape**, **Duplicate**, **Edit**, **Delete**, **Export library**, **Import library**. Replacement target mode: **Selection**, **Geometry match**, **D-code**. Rule actions: **Save rule**, **Find/Preview**, **Apply**. Keep terminology generic for both apertures and multi-item patterns. Do not add promotional content or duplicate the existing placement tools.

Library edits and imports are separate from artwork undo. Applying any replacement changes artwork through the existing atomic history mechanism. Async previews capture layer, geometry revision, entry revision and settings; cancellation, target changes or stale ownership prevent publication.

## 7. Independently designed reference cases

Before production geometry changes, document mathematical expectations and obtain unrelated readback evidence. Preserve approved fixtures and hashes. Minimum cases:

- A radius-1 circle replaced by a centred 2 × 2 square: area changes from π to 4 mm²; anchors stay fixed.
- A ring and a disconnected two-pad pattern survive capture, backup/restore and replacement with unchanged hole ownership and relative coordinates.
- An asymmetric off-centre pattern retains its picked aperture origin under rotation, mirror, repeat placement and supported scaling; mm/in source equivalents produce the same world geometry.
- Two overlapping dark flashes, only one replaced: the other flash remains intact. Ordered clear flashes and later dark exposure verify replay polarity rather than footprint subtraction.
- D12 in two layers denotes different apertures; only the chosen layer/definition is replaced. D12 redefinition within one file creates separate selectable definition snapshots.
- A mixed flash/draw definition exposes excluded sweep uses. Region, block and edited-provenance limitations fail explicitly, with no material loss.
- Saved geometry matching retains existing hole/symmetry/approximation constraints; ambiguous orientation and overlapping matched sets are reviewed/refused.

Use analytical area/bounds/topology calculations and unrelated SVG/DXF or Gerber reference tools appropriate to each case. Record reviewer, date, versions and hashes. Production-generated results must not establish reference truth.

## 8. Feature checkpoints and verification

Implement on master in one writing checkout, as separate coherent, buildable commits after implementation authorisation. Update this document and PROGRESS at every checkpoint. Suggested order:

1. **Portable record/backup contract:** schema, pure validators, archive codec, limits, reference backup files and migration policy. Verify round trips, independent JSON/archive reading, corrupt/unsupported files and dependency closure.
2. **Browser-local repository:** IndexedDB transactions, revision/dependency management, persistence reporting, multi-tab conflicts and recoverable failures. Focused repository tests and an actual browser reload/upgrade check.
3. **Library management:** primitive/capture/import creation, compact browsing/editor, export/import preview and atomic restore. Verify dimensions/topology, conflict policies and restore into empty storage.
4. **Selected-artwork replacement:** integrate immutable library revisions with the existing replacement Worker/panel/history. Verify both per-item and whole-pattern placement, cancellation, stale refusal and undo/export consistency.
5. **Saved geometry rules:** source capture, persisted settings, scoped search, reviewed occurrences and replacement. Focused matching/hole/symmetry/conflict tests.
6. **D-code flash replacement:** first establish source replay admission and independent references, then definition-snapshot selectors, occurrence review, transforms/polarity, overrides and diagnostics. Verify overlapping material, redefinition, layers, clear operations and unsupported uses.
7. **Self-contained projects and final integration:** persistence must ship with each applicable replacement feature; this checkpoint verifies all modes together, library deletion independence, reopen/adjust and older-format migration.

Run the smallest relevant geometry, Worker, repository, codec and DOM suites at each feature. Run types/build/lint where affected contracts justify them. Required whole-project pnpm and Python formatter/check pairs precede every implementation commit. Do not reopen all historical milestone gates routinely.

For final acceptance, use the in-app browser under standing authorisation to verify create/save/reload, library export and restore, all three replacement modes, cancel/undo/redo, project save/reopen without the library, and the minimum desktop layout. Verify ordinary file-input/Blob paths and Firefox compatibility where affected; keep `pnpm check:browser-apis` passing. Independently inspect a downloaded backup and representative replacement exports. Distinguish actual browser evidence from mocked tests and skipped checks.

## Acceptance criteria

- [x] User-created entries persist locally across reloads; no server or bundled library storage.
- [x] Complete and selected backups preserve shapes, anchors, revisions, rules and dependencies; actual restore into empty origin storage verified.
- [x] Version/capability refusal and independent frozen v1 archive verified; no earlier released format exists to migrate yet.
- [x] Selected-artwork, saved geometry matching and explicit layer/definition-scoped D-code flash replacement work with reviewed previews and undo.
- [x] D-code overlap/polarity/transforms are independently evidenced; unsupported sweep/block/provenance cases fail clearly.
- [x] Projects retain their own snapshots and reopen/adjust without library access; no live library dependency.
- [x] Quota/cancellation rollback and stale concurrent edits verified; blocked-upgrade diagnostics implemented, with no prior-version upgrade to exercise yet.
- [x] Shared preview and exports retain physical units, hole topology and approximation budgets within documented scope.
- [x] Focused checks and actual backup/browser/export evidence recorded in tests/e2e/aperture-library-browser-evidence.json.
- [ ] Exact1200×640 native check: host capability ineffective; actual1280×720 inspected. No separate Firefox run.

## Final handover — 15 October 2026

Nine separate master feature checkpoints through f411214. PASS62 distinct focused tests across scoped runs (61 integrated, then final storage/import/D-code UI checks adding cancellation), final root types/production build, lint/style/browser-API policy and both whole-project formatter/check pairs. Native evidence covers all three format readers, metadata/search/reload, full and selected backups, empty-origin restore, D-code apply/toggle/adjust/rule rebind, geometry-rule8→48/undo8/redo48 and project adjustment with no library. Python independently inspects real downloaded ZIP/JSON/checksums/project snapshots and ezdxf units/closed-loop/area/bounds/AUDIT. Source-bound receipt distinguishes final failure-path refinements from native-tested application checkpoint. Screenshot: artifacts/ui/aperture-library.jpg. Guide: APERTURE_LIBRARY.md; format/schema: APERTURE_LIBRARY_FORMAT.md. Numerical creation stores geometry snapshots; sweep/block/negative/source-replay restrictions remain explicit. No mandatory unrun check is claimed. Next: user use/review, with exact-minimum/Firefox checks available as a follow-up when the host permits.

## Planning handover — 15 October 2026

Final cancellation review: library saves accept AbortSignal and abort their transaction before publication; D-code rule save shares this contract. Artwork application has a separate busy flag instead of pretending preview cancellation can undo an already requested history edit. Focused storage/import/rule tests protect rollback and retained generations. Native evidence predates this isolated failure-path refinement.

Recovery-contract checkpoint: published records JSON Schema, deterministic independent v1 archive fixture, actual-download Python/ezdxf verifier, recoverable synchronous quota abort and whole-image placement regression. Native final-build rule save/rebinding, geometry-rule8→48/undo8/redo48, D-code toggle/adjust, backup dependency closure and restore to empty origin pass. Exact1200×640 viewport capability did not take effect; actual screenshot/DOM are1280×720. No unsupported minimum-viewport or Firefox claim. Final receipt and scoped verification details follow.

Integration refinement: replace browser prompt/confirm APIs with inline rule name/notes forms and explicit confirmations, refresh idle library views automatically, ignore duplicate own-save notifications, add selected-shape dependency-closed export and separate the archive Worker entry. The original worker-global comment was obsolete after splitting browser transport from dispatch; the new boundary comment explains the recursive bundling constraint. Focused UI cases/types/production build pass; native final review follows.

Implementation checkpoint 6: D03 placement provenance, definition-scoped occurrence selection, ordered source replay, multiple override chains and saved fingerprint rules implemented. Project recipes retain original source baseline, pinned replacement geometry and exact occurrence settings; capability guards/ref validation precede open. Subsequent ordinary material edits prevent D-code adjustment when source-only replay is no longer valid. D01 sweeps, blocks, zero-exposure flashes and negative images are explicit limitations. Independent analytical/DXF references precede geometry changes. Next: final native backup/reload/replacement/project verification and guide.

Implementation checkpoint 5: named saved source/replacement rules, pinned revisions, tolerances, active-layer Worker search and existing occurrence-review handoff implemented. Synthetic source IDs are filtered and target-relative transforms preserve physical placement. Incomplete/uncertain results and orientation ambiguity remain visible. Matching allows existing rigid translation/rotation only; no reflection/scaling. Next: D-code flash replay.

Implementation checkpoint 4: selected shape snapshots feed existing replacement preview/apply, saved anchors and each-item/whole-selection placement. Project recipes admit/validate embedded canonical snapshots under a required capability and Adjust uses those snapshots without source reimport. Per-item DOM and project persistence cases cover the new contract. Next: saved source matching rules.

Implementation checkpoint 3: Library dock, actual Gerber/DXF/SVG readers, unit confirmation, names/notes/tags/search, capture/numerical creation, anchors, revision metadata, backup/merge controls implemented. Three format-specific DOM cases verify independently specified area and persisted notes/search; tool-context tests/types pass. Geometry-only snapshots are authoritative; numerical definitions are currently creation controls rather than retained parametric editors. Native checks remain for final integration.

Implementation checkpoint 2: IndexedDB repository and cancellable archive Worker implemented. Transactional stale-tab and failure tests use fake-indexeddb; native browser integration remains for the management workflow. Next: import/editor panel.

Implementation checkpoint 1: portable records, validation, backup codec, search and dependency-aware merge implemented. Four focused tests and root types pass; required formatters and focused lint pass before commit. Format contract: [APERTURE_LIBRARY_FORMAT.md](APERTURE_LIBRARY_FORMAT.md). Next: browser-local repository. The initial planning handover below remains historical.

Documentation only. Reviewed current progress/plans, M12 replacement and M14 project contracts, M16 active milestone, reference-fixture, layer and styling requirements, and current replacement interfaces. No implementation, browser checks, package changes, geometry references or coverage claims made. Next action after implementation authorisation: checkpoint 1, with D-code replay feasibility investigated before fixing its detailed schema. Existing M16 work remains unchanged.
