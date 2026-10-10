# ADR 002: M00 parser and clipping audit

Date: 2026-10-11. Decision: portable lossless syntax implementation in M01; Tracespace only in independent tooling. Clipper2 is the preferred boolean-engine candidate, subject to M03 WASM/precision gates.

## Parser candidates

| Candidate | Licence / runtime | Evidence | Decision |
| --- | --- | --- | --- |
| Tracespace `gerber-parser` 4.2.7 | MIT; CommonJS, Node streams; browser distribution via bundling | Executed six probes in `tests/fixtures/reference/parser-audit.json`: F001/F006 coordinates correct; unknown raw command dropped with warning; missing M02 accepted; LM/LR/LS and AB dropped with warnings. Source `lib/_parse-gerber.js` converts coordinate lexemes to numbers and records lines, not exclusive source spans. | Rejected as the public syntax foundation: wrapping cannot recover raw commands/spans already lost without a second lexer. Retain independent fixture renderer. |
| Tracespace v5 parser | MIT; AST-based design and browser intention | [Upstream](https://github.com/tracespace/tracespace) says v5 is unfinished and the project is on indefinite hiatus. No local v5 coverage/portability benchmark performed. | Do not add an unfinished unmaintained production dependency. |
| Official Ucamco PEG | Reference grammar, no package licence/distribution claim | Acquired published EBNF and spec separately; EBNF identifies itself as 2022.02 and restricts decimals to 5, whereas revision 2026.05 PDF §4.2.2 requires 6. The grammar download cannot be treated as a current unquestionable oracle. | Use current PDF grammar/requirements to guide a small lossless lexer/typed parser. Preserve unknown commands, diagnose completeness and add independent command expectations first. Do not embed downloaded copyrighted documents in the parser package. |

The source audit is bounded: it is not a full official-corpus conformance test or a claim that all syntax is understood. Full command/state-transition coverage remains M02/M06. Publication suitability requires Node ESM, packed declarations, browser bundling and licence review; M00 has no parser runtime dependencies. Names/versions are pinned; no registry publishing is authorised.

## Clipping candidates

| Candidate | Licence / distribution | Precision and runtime constraints | Decision |
| --- | --- | --- | --- |
| [Clipper2](https://github.com/AngusJohnson/Clipper2) upstream C++ | BSL-1.0; preserve licence notices | Integer clipping with 64-bit paths; JavaScript/WASM binding is additional code, not an upstream browser API. Browser Worker lifecycle, BigInt/number crossing, scaled range, winding/holes and offset tolerance require explicit tests. Upstream warns about triangulation bugs; no triangulation needed for the planned booleans. | Preferred M03 engine, behind geometry-only adapter. No runtime added in M00. |
| [Clipper1 JavaScript port](https://sourceforge.net/projects/jsclipper/) | Boost licence, JS distribution | Number-based integer arithmetic must stay in JavaScript safe-integer range; older engine and port need range/degeneracy benchmarks. | Fallback only if Clipper2 binding fails validation. |

Neither engine preserves analytical arcs through polygon clipping. Keep intact arcs/circles in immutable geometry until a boolean requires tessellation; prove the 0.005 mm boundary tolerance independently. M00 does not choose a scale or claim clipping correctness without fixtures. WASM suitability is a documented risk, not a completed runtime benchmark.

## Independent tools and dependency findings

- `gerber-to-svg` 4.2.8 / parser 4.2.7: MIT, installed as development-only tools, outside production packages. Six current-spec seed sources render with zero warnings and matching physical bounds; A001 composites raw geometry with per-source unit scaling and no translations.
- ezdxf 1.4.3: MIT, Python test environment; analytical R2013 builder and unrelated DXF read-back auditor, never a production serializer.
- Seven-day pnpm `minimumReleaseAge` preserved. Next 16.4.0 was too recent; selected 16.3.8. ESLint 10 broke current React lint plugins; selected compatible eligible 9.39.5 after checking peers. `allowBuilds` explicitly allows esbuild, sharp and unrs-resolver with pnpm 12; no release-age bypass.
- Official [Ucamco downloads](https://www.ucamco.com/en/guest/downloads/gerber-format) acquired locally: specification, EBNF and test archive. Inventory records URLs, hashes, byte counts and archive entries; downloaded assets are ignored pending redistribution rights review. Official corpus execution is deferred to parser milestones.
