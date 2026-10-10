# Project progress

**Status:** M04_COMPLETED
**Active milestone:** M04
**Last completed milestone:** M04
**Current branch:** main
**Last verified tag:** milestone/M04
**Last updated:** 2026-10-11 (Australia/Sydney)

## Current objective

Authorised M03/M04 implementation and individual verification are finished. Save final evidence checkpoint and complete M04 through the guarded milestone command. M03 is complete: main 06d5104, checkpoint 165d599, annotated milestone/M03. M04 implementation checkpoint 279fb10 and final reviewed evidence are retained on milestone/M04; successful completion creates one standalone main commit and annotated milestone/M04.

## Implemented and verified

M04 provides grouped/per-layer SVG artwork and closed outlines, mm/in physical units, immutable contour-based Canvas with cached Path2D, fit/zoom/pan, world-coordinate measurement and inspector, colour/opacity/visibility, rename/reorder/remove, repeated import summaries, Worker progress and termination-based cancellation. CSS Modules preserve a compact 1200 x 640 desktop workspace and independent panel scrolling.

Four independent grouped SVG constructions were frozen before serializer changes and pass XML/colour/alpha comparisons against approved A001 physical truth. F013 Canvas screenshot samples independently validate both clear holes and filled artwork. Metadata whitespace round-trips through an unrelated XML parser; derived SVG overflow fails explicitly. Andy�s standing instruction delegates necessary in-app checks and independently evidenced fixture approval to the agent without repeated questions; evidence and decisions remain recorded.

## Tests executed

All eleven suites have individual passing results: lint/styles, strict types, 116 unit tests, production build, reference checks, packed parser portability, layer tests, SVG XML/raster checks, DXF audit/read-back, 21 geometry tests with 13 independent reference read-backs, and ten DOM/camera/Worker contracts plus recorded in-app browser evidence/checksums and Canvas samples. Four reviewed JPEGs and thirteen check outcomes are retained under tests/e2e. Browser console: no errors observed. Final aggregate completion logs live in artifacts/milestones/M04.

The first aggregate verification failed only strict types in the new pixel sampler; its indexed tuple lookup was corrected and pnpm typecheck passed. All other gates passed that run. Completion reruns the complete gate list on final sources; no failed mandatory check is treated as completion.

## Limitations

The 1,000-flash stress case takes 31.38 s in its Worker while UI controls remain responsive and cancellation terminates work. Cached draw timing of 0.00 ms reflects timer precision, not a frame-time guarantee. Browser evidence is reviewed and fingerprinted; CLI validates it without launching another browser. Real picker/controls/Workers and DOM simulated drops are covered; OS file dragging and reduced-motion preference emulation were not performed. Static CSS has no animation/transition/smooth scrolling and includes the reduced-motion rule.

M03�s bounded arc/Boolean error policy remains: wide partial sweeps, overlapping caps and non-manifold point tangencies fail explicitly. Macros/advanced apertures/transforms, ZIP and grouped DXF/HATCH remain later milestones. No CAD GUI interoperability claim.

## Next exact action

Run pnpm milestone:complete M04 after the evidence checkpoint. If status reads M04_COMPLETED, the requested scope is complete; stop. M05 is the next planned milestone and requires a new instruction.
