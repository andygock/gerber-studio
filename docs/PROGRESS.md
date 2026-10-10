# Project progress

**Status:** M06_COMPLETED
**Active milestone:** M06
**Last completed milestone:** M06
**Current branch:** main
**Last verified tag:** milestone/M06
**Last updated:** 2026-10-11 (Australia/Sydney)

## Current objective

Finish authorised M05/M06 via guarded M06 completion. Preserve every buildable section commit and fast-forward main without squashing. M05 completed with eleven passing local gates: 927b168, ebe18c9, ed67780 and annotated milestone/M05. M06 checkpoints d09a584 (independent references/public parser) and d27b71d (advanced interpreter/metadata) are saved. The parser section was separately built/tested before its commit.

## Implemented and verified

M05 provides grouped/per-layer DXF R2013 outlines and normal solid HATCH, exact CIRCLE/bulge paths, physical mm/in rescaling, model-space ownership/unique handles and deterministic distinct CAD layers. Independent 24-case references plus four A001 grouping combinations pass. OpenSCAD 2021.01 imported nested outlines with three loops and correct dimensions; it rejects HATCH, which is audited/read back by ezdxf. LibreCAD is stopped and must not be launched.

M06 provides macro codes 1/20/21/4/5/7, variables/arithmetic/local exposure, standard O/P/circular holes, nested blocks and contained polarity inversion, ordered repeat copies, loaded transforms with region exclusion, separated metadata dictionaries and immutable snapshots, typed standalone parser 0.2.0 and attribute inspection. Wrapped macro expressions and attribute-domain collisions were fixed after independent review. Thermal grouping preserves earlier macro material; already approximated block enlargement fails rather than exceeding tolerance.

## Test evidence

F020–F041 were mathematically specified, reviewed and frozen before production changes. Exact analytical SVG/DXF and separate ezdxf area/bounds calculations plus 22 gerbv flat-equivalent renders establish independent physical truth. Six original advanced gerbv sources reject or disagree and remain quarantined; no false original-renderer approval is claimed. All 11 official corpus programmes passed the recorded syntax/interpretation acceptance audit; this does not establish their numerical truth.

Passing focused checks: 42 advanced interpreter tests, six portable AST tests, four DOM flows, parser numeric/modal regressions, packed 0.2.0 independent installation/declarations/browser bundle, strict types and production builds; 22 SVG and 88 DXF independent read-backs. The full completion run passed 167 unit tests and every gate except audit-JSON formatting; formatting was corrected and lint passed. Final completion reruns all twelve gates. Final in-app checks cover advanced Workers, metadata display/scrolling, grouped inch HATCH downloads, active cancellation, refreshed F013/thermal physical pixel samples and 1200 x 640 layout. No browser console errors observed. Recorded evidence is fingerprinted and hashed; CLI validates it without launching another browser.

The 1000-flash stress Worker took 30319.90 ms and retained the independently expected 1000 components/zero holes/785.398163 mm². Controls remained responsive and cancellation retained existing layers. Cached draw timing 0.00 ms is timer precision, not a frame-time guarantee. OS file drag and reduced-motion preference emulation were not performed; actual DOM drop handlers and static animation-free reduced-motion rules are checked.

## Discoveries and limitations

An M05 review-metadata checksum recorded from CRLF bytes was corrected in d09a584 to canonical Git LF after an isolated checkpoint rebuild exposed it; physical truths and prior commits were unchanged. Documentation/test UTF-8 normalisation corrected legacy local encoding bytes. A temporary stash restore conflicted only in the milestone report; evidence was retained, the conflict resolved and the agent-owned stash removed after the implementation checkpoint.

Zero-size apertures, deprecated macro primitives, unsupported legacy/image commands and enlarging already approximated block boundaries remain explicit limitations. CAD GUI filled-HATCH interoperability is unclaimed. ZIP/batch classification and later hardening remain M07/M08 scope.

## Next exact action

Save the final evidence checkpoint and run pnpm milestone:complete M06, which must pass all twelve mandatory gates and retain separate commits on main with annotated milestone/M06. If status is M06_COMPLETED, the requested scope is finished; stop. M07 requires a new instruction.

## Final identifier follow-up

M06 completion succeeded at 3c876d9 with twelve passing gates and 167 tests. A final numeric-boundary probe discovered aliasing of distinct macro variable IDs above 2^53. The separate follow-up uses exact decimal string identity, adds a regression tied to approved F001 truth and passes real Worker/browser verification. The tag and earlier commits remain unchanged. All twelve follow-up gates pass, including 168 unit tests, unchanged tested sources, independent references and final fingerprinted browser evidence. The verified correction is committed separately and main advances by fast-forward. Existing tags and prior checkpoints remain unchanged. Authorised M05/M06 work is complete; stop.
