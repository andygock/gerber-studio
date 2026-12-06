# Gerber Layer Format 2026.05 feature checklist

Local reference [gerber-layer-format-specification-revision-2026-05_en.pdf](../reference/gerber-layer-format-specification-revision-2026-05_en.pdf), SHA-256 `ac9e9899f573d69e472b2112f1ae879c70f6cd13e17db41a1c885caf69961662`. Chapters 1 and 9–11 provide context, references and history. Chapter 8 is reader compatibility only.

Baseline 540ffdd. Reference is the local Ucamco May 2026 PDF. See docs/SPEC_COVERAGE.md and docs/REFERENCE_FIXTURES.md for inherited coverage. Feature ticks track implementation. The stage log and verification tasks track remaining work. RS-274-D, XNC and Job are excluded.

The [acceptance matrix](GERBER_2026_05_ACCEPTANCE.md) links clauses to implementation, positive evidence and boundary or rejection cases.

## Stage log

All six stages have committed implementations. The [feature inventory](#feature-implementation-and-evidence) separates implemented behaviour from partial coverage. The [follow-up log](#follow-up-verification) records subsequent fixes and test results.

| Stage | Delivered                                                              | Remaining verification                                                |
| ----- | ---------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 1     | Clause index, inherited evidence and feature inventory                 | Reconcile individual exceptions as new evidence arrives               |
| 2     | Retained pad and contour snapshots, project persistence and inspection | Provenance through ambiguous Boolean edits                            |
| 3     | Modern and legacy readers, diagnostics and state checks                | Exhaustive grammar and historical variants                            |
| 4     | Topology, clearance, affine accuracy and independent examples          | Composite error bounds across the full coordinate range               |
| 5     | Attribute, manufacturing, registration and electrical checks           | Uncertain contacts and physical alignment without matching references |
| 6     | X1/X2 regeneration, verified source moves and loss reports             | Full tool-stream preservation after arbitrary edits                   |

- [x] Stage 2 pad milestone. Optional anchor snapshots survive subset edits, transforms and project admission. Distinct pin regression passed in project.test.ts. Conflicting coincident candidates are discarded. General split/merge provenance remains open.

- [x] Stage 3 name grammar and TD arity, including structured comments. Rebuilt stale dist with pnpm test:parser-package (passed), then 61 legacy tests passed. Exhaustive transition audit open.

- [x] Stage 4 repeated annulus accuracy fixture registered. 56 region and arc tests passed. General error bounds and degenerate topology audit remain open.

- [x] Stage 5 scope and value warnings plus separate fabrication metadata validator. Interpreter build and six attribute tests passed after fixing duplicate imports. Physical alignment, netlist and component consistency remain open.

- [x] Stage 6 X1/X2 selection for direct and ZIP output. Moved pad project regression verifies identical re-imported contours and distinct pin/net pairs. Typecheck, lint and focused tests passed. General metadata loss warning only.

## Implementation and verification on 6 December 2026

| Clauses | Verified behaviour | Remaining limits |
| --- | --- | --- |
| 3.4–3.5, 4.11–4.12 | [Strict parser](../tests/unit/legacy-parser.test.ts) checks signed integer limits, finite decimal literals and AB closure inside SR. | Complete grammar and state-transition audit remains open. |
| 4.14 | [Topology tests](../tests/unit/region-integrity.test.ts) cover 1 nm arc endpoint separation, 1 µm conductors, exact joins and 1 µm gaps and overlaps. [Circular regions](../tests/unit/gerber-export.test.ts) reach both FS66 extremes with a test-only coordinate limit. | These examples do not bound every Boolean operation or accumulated approximation. |
| 5.6–5.7 | [X2 regeneration](../tests/unit/gerber-export.test.ts) preserves disjoint text strokes, circular regions and adjacent multi-net pieces of a sole dark region. After a clear cut, a region net also survives beside unrelated pads when only one dark operand can contribute. [Outlined glyphs](../tests/unit/stencil-svg.test.ts) use the SVG importer's 1 µm sampling tolerance. [Project persistence](../tests/unit/project.test.ts) retains original G75 offsets. | Native metric or inch circular-tool replay requires exact operand and image agreement. Arbitrary edits, interleaved pieces, nested blocks and combined layers can lose provenance. |
| 6.1–6.7, 7 | [Fabrication checks](../tests/unit/attribute-semantics.test.ts) cover missing copper, duplicate profiles, polarity fragments, open cutouts, intersections and sub-micrometre clearance between separate profile paths, drill/rout labels, non-material drawings, non-pad flashes, disconnected terminal macros, repeated flashes and zero-length strokes. [Archive tests](../tests/unit/zip.test.ts) cover individual files, ZIP and unsupported archive extensions. | Unlabelled shapes cannot reliably establish manufacturing intent. Profile containment and alignment across all layers remain open. |
| 6.8–6.9 | [Netlist](../tests/unit/netlist.test.ts) distinguishes absent and empty terminal nets and checks simple block pads. [Registration](../tests/unit/registration.test.ts) compares pin functions, nets and placement references. Marker tests cover metric and inch sizes. Orientation tests cover reflection about X followed by anticlockwise rotation. | Package-specific IPC zero, ambiguous contacts, complex blocks and complete assembly registration still require independent evidence. |

The integrated run passed 1,398 unit tests, workspace type checking, lint, the browser API check, the packed standalone parser check and the approved reference manifest check. No browser smoke test or independent fabrication sign-off was performed.

The local March 2026 Ucamco corpus contains 11 Gerber examples. Nine render without strict diagnostics. `sample_macro.gbr` renders with a two-field GenerationSoftware warning. `sample_macro_X1.gbr` omits initial plot state and renders in compatibility mode. This check exercised interpretation only.

## Resume points

| Specification stage | Evidence and next check                                                                       |
| ------------------- | --------------------------------------------------------------------------------------------- |
| 1                   | Initial index. Reconcile each clause against its prose, tables and examples.                  |
| 2                   | tests/unit/project.test.ts. Extend provenance to draws, regions and ambiguous merges.         |
| 3                   | tests/unit/legacy-parser.test.ts. Audit all state transitions.                                |
| 4                   | tests/unit/region-integrity.test.ts. Expand independent numerical bounds.                     |
| 5                   | tests/unit/attribute-semantics.test.ts. Audit qualifiers and cross-layer constraints.         |
| 6                   | tests/unit/gerber-export.test.ts and project.test.ts. Check regenerated metadata beyond pads. |

## Inherited implementation inventory

- [x] G04 comments, FS coordinate precision, MO units, M02 termination, omitted axes and modal graphics state.
- [x] AD standard C/R/O/P apertures, transparent holes, Dnn selection, D02 move, D03 flash.
- [x] AM parameters, arithmetic, variables, rotation, local exposure and primitives 0/1/4/5/7/20/21.
- [x] D01 draws, G01 lines, G02/G03 arcs, I/J offsets, G75 full circles and rounded coordinates.
- [x] Wide and overlapping-end circular draws.
- [x] G36/G37 regions, multiple contours, cut-ins, islands and holes.
- [x] LP ordered dark/clear operations, LM/LR/LS aperture transforms, nested AB blocks, SR ordered repeats.
- [x] Enlarging approximated macro artwork inside blocks.
- [x] TF/TA/TO/TD file, aperture and object attributes, deletion and inspection.
- [x] G04 #@! attribute comments and UTF-8 text and Unicode escapes in comments and attribute fields.
- [x] Verify .MD5 placement and checksum on interpretation. A stale signature warns and is removed if the exported drawing stream verifies without it. Ucamco sample_macro.gbr declares 075015E87FCFEF1B0F82B6B1CE7AEF0D, while Python hashlib independently gives 88accc42080c37ea7aeb831d1096012a excluding CR/LF.
- [ ] Audit all standard attribute semantics. Single unedited attributed text layers can replay verified source. Regenerated X2 single layers retain file identity and user fields plus identifiable pad snapshots. Object associations and combined-layer metadata can be lost.
  **Technical blocker (closed)** · Resolved contours can be identical for different pin, net and layer assignments. Recovery requires retained metadata or explicit associations from the edit.
- [x] Legacy G54/G55/G70/G71/G74/G90/G91, M00/M01, AS/IN/IP/IR/LN/MI/OF/SF, modal draws, older FS/SR forms, rectangular holes and sweeps, macro 2/6/22. IPNEG needs finite configured bounds.
- [x] Default chord tolerance 0.25 µm, legacy centreline and beam sampling 0.1 µm each. Source arc admission is independent.
- [x] Reject proper interior crossings, tangencies and coincident curved overlaps with bounded spatial queries. See [region integrity tests](../tests/unit/region-integrity.test.ts). Exhaustive contour and perturbation verification remains open.
- [ ] Verify coincident points, curved self-intersections, touching contours and cumulative image error within +/-0.5 micrometres.
- [x] Bounded import defaults to 40,000 commands, 40,000 expanded exposures and 4,000,000 geometry vertices. Regenerated Ucamco sample_macro requires 31,804 terminated words.
- [ ] Verify all legal state transitions and numerical output against independent references. Enforce resource limits before expansion.

## Feature implementation and evidence

| Implemented | Partial | Open | Reference |
| ----------: | ------: | ---: | --------: |
|         480 |       9 |    0 |        26 |

- A tick means the stated behaviour is implemented. For attribute tables it covers recognition, storage and value validation. For historical syntax it covers reading.
- **Partial** means only some cases or workflows are supported.
- **Open** means a behaviour or worked example still lacks implementation or direct evidence.
- **Reference** identifies explanatory material, repeated headings or platform-specific registrations.

Section links locate representative code and tests. They do not certify every combination. Page numbers refer to the printed specification. Counts include overlapping requirements and are not a conformance percentage.

### Verification still required

- [x] The [acceptance matrix](GERBER_2026_05_ACCEPTANCE.md) covers modern reading, modern writing, fabrication and assembly checks, and in-scope legacy reading. It links positive and boundary cases, source diagnostics and independent physical expectations. Open cases are carried below.
- [ ] Independently measure physical error and topology across the supported numerical range.
- [ ] Verify editing and regenerated output for each representable object association, including manufacturing paths.
  **Technical blocker (closed)** · Material-only geometry does not determine the original ordered tool stream. Different commands and polarities can produce the same result.
- [ ] Verify full fabrication and assembly sets, uncertain electrical contacts and unsupported historical variants.
  **Technical blockers (closed)** · Omitted design-specific layers leave no source evidence. Absolute alignment needs a trusted reference. Allowed perturbations can turn a marginal contact into either a connection or a gap.

### 2.1 File Structure (p. 11)

Evidence for this section includes [vertical-slice.test.ts](../tests/unit/vertical-slice.test.ts), [advanced.test.ts](../tests/unit/advanced.test.ts), [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [gerber-export.test.ts](../tests/unit/gerber-export.test.ts).

- [x] Header
- [x] Ordered command stream
- [x] End marker
- [x] Single physical image

### 2.2 Apertures (p. 11)

Evidence for this section includes [vertical-slice.test.ts](../tests/unit/vertical-slice.test.ts), [advanced.test.ts](../tests/unit/advanced.test.ts), [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [gerber-export.test.ts](../tests/unit/gerber-export.test.ts).

- [x] Standard apertures
- [x] Macro apertures
- [x] Block apertures
- [x] Local origin

### 2.3 Graphical objects (p. 12)

Evidence for this section includes [vertical-slice.test.ts](../tests/unit/vertical-slice.test.ts), [advanced.test.ts](../tests/unit/advanced.test.ts), [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [gerber-export.test.ts](../tests/unit/gerber-export.test.ts).

- [x] Draw
- [x] Arc
- [x] Flash
- [x] Region
- [x] Dark union
- [x] Clear subtraction
- [x] Transparent aperture holes
- [x] Draws and Arcs (p. 13)
- [x] Polarity (p. 14)

### 2.4 Blocks (p. 15)

Evidence for this section includes [vertical-slice.test.ts](../tests/unit/vertical-slice.test.ts), [advanced.test.ts](../tests/unit/advanced.test.ts), [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [gerber-export.test.ts](../tests/unit/gerber-export.test.ts).

- [x] Nested blocks
- [x] Ordered instantiation

### 2.5 Attributes (p. 15)

Evidence for this section includes [project.test.ts](../tests/unit/project.test.ts), [attribute-semantics.test.ts](../tests/unit/attribute-semantics.test.ts), [gerber-export.test.ts](../tests/unit/gerber-export.test.ts).

- [x] X1 without attributes
- [x] X2 image invariance
- [x] User metadata
- [x] Reserved namespace

### 2.6 Operations (D01, D02, D03) (p. 16)

Evidence for this section includes [vertical-slice.test.ts](../tests/unit/vertical-slice.test.ts), [advanced.test.ts](../tests/unit/advanced.test.ts), [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [gerber-export.test.ts](../tests/unit/gerber-export.test.ts).

- [x] Move
- [x] Plot
- [x] Flash

### 2.7 Graphics State (p. 16)

Evidence for this section includes [vertical-slice.test.ts](../tests/unit/vertical-slice.test.ts), [advanced.test.ts](../tests/unit/advanced.test.ts), [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [gerber-export.test.ts](../tests/unit/gerber-export.test.ts).

- [x] Undefined initial coordinate format, unit, point, aperture and plot mode. Initial transformations are dark polarity, no mirroring, no rotation and unit scale.
- [x] Current point
- [x] Current aperture
- [x] Interpolation
- [x] Polarity
- [x] Mirroring
- [x] Rotation
- [x] Scale
- [x] Attribute dictionary
- [x] Required state per operation, including omitted axes taking their current value, D02 and D03 independent of plot mode, and D01 in a region independent of aperture selection

### 2.8 Commands Overview (p. 19)

Evidence for this section includes [vertical-slice.test.ts](../tests/unit/vertical-slice.test.ts), [advanced.test.ts](../tests/unit/advanced.test.ts), [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [gerber-export.test.ts](../tests/unit/gerber-export.test.ts).

- **Reference** · Verify Commands Overview

### 2.9 Processing a Gerber File (p. 20)

Evidence for this section includes [vertical-slice.test.ts](../tests/unit/vertical-slice.test.ts), [advanced.test.ts](../tests/unit/advanced.test.ts), [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [gerber-export.test.ts](../tests/unit/gerber-export.test.ts).

- [x] Parser produces an ordered command stream, processor updates graphics state, and exposures compose in creation order
- [x] Standard templates are preloaded, AM adds templates, and AD instantiates them before Dnn can select an aperture

### 2.10 Glossary (p. 22)

Evidence for this section includes [vertical-slice.test.ts](../tests/unit/vertical-slice.test.ts), [advanced.test.ts](../tests/unit/advanced.test.ts), [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [gerber-export.test.ts](../tests/unit/gerber-export.test.ts).

- **Reference** · Verify Glossary

### 2.11 Annotated Example Files (p. 25)

Evidence for this section includes [official-gerber.test.ts](../tests/unit/official-gerber.test.ts).

- **Reference** · Verify Annotated Example Files
- [x] Example: Two Square Boxes (p. 25)
- [x] Example: Polarities and Apertures (p. 27)

### 2.12 Conformance (p. 31)

Evidence for this section includes [vertical-slice.test.ts](../tests/unit/vertical-slice.test.ts), [advanced.test.ts](../tests/unit/advanced.test.ts), [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [gerber-export.test.ts](../tests/unit/gerber-export.test.ts).

- [ ] **Partial** · The writer validates regenerated output through strict interpretation and checks component and hole counts. Verified source replay preserves drawings whose flattened contours fail the 1 µm rule. [Notched rectangle tests](../tests/unit/gerber-export.test.ts) cover macro-local clear cuts with a positive width throughout the allowed perturbation. Arbitrary edited outlines, curved contours and tighter cuts remain open.
- [ ] **Partial** · Reader renders valid files and may support deprecated reader constructs
- [x] The reader warns on unimplemented commands, skips them and continues by default. Recovered artwork is provisional. Malformed recognised commands still fail validation. See [reader recovery tests](../tests/unit/legacy-parser.test.ts).

### 3.1 Character Set (p. 32)

Evidence for this section includes [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [legacy-parser.test.ts](../tests/unit/legacy-parser.test.ts), [advanced-parser.test.ts](../tests/unit/advanced-parser.test.ts).

- [x] Printable ASCII outside the permitted text fields
- [x] UTF-8 comments and fields. [File and ZIP import tests](../tests/unit/zip.test.ts) reject malformed UTF-8 even inside an otherwise valid comment.
- [x] CR and LF after `*`, `%` or `,`. See [line endings and span tests](../tests/unit/parser-contract.test.ts).
- [x] Invalid encoding

### 3.2 Formal Grammar (p. 32)

Evidence for this section includes [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [legacy-parser.test.ts](../tests/unit/legacy-parser.test.ts), [advanced-parser.test.ts](../tests/unit/advanced-parser.test.ts).

- **Reference** · PEG precedence
- **Reference** · Ordered choice
- **Reference** · Repetition and optional elements
- **Reference** · Positive and negative lookahead, commitment to an alternative, end-of-input rule and grammar directives for name guards and whitespace

### 3.3 Commands (p. 34)

Evidence for this section includes [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [legacy-parser.test.ts](../tests/unit/legacy-parser.test.ts), [advanced-parser.test.ts](../tests/unit/advanced-parser.test.ts).

- [x] Word terminator
- [x] Extended delimiters
- [x] Macro delimiters
- [x] Case sensitivity
- [x] Spaces in strings and fields, and permitted line breaks between words or fields

### 3.4 Data Types (p. 36)

Evidence for this section includes [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [legacy-parser.test.ts](../tests/unit/legacy-parser.test.ts), [advanced-parser.test.ts](../tests/unit/advanced-parser.test.ts).

- [x] [Modern numeric boundaries](../tests/unit/legacy-parser.test.ts) · Signed 32-bit integer range
- [x] Unsigned and strictly positive integers
- [x] [Modern numeric boundaries](../tests/unit/legacy-parser.test.ts) · Signed and unsigned decimals within the IEEE double range, using a decimal point
- [x] Coordinate numbers
- [x] Case-sensitive names, initial `$` position, reserved dot prefix and positive-integer macro variable identifiers
- [x] Strings
- [x] Fields
- [x] Four-digit `\u` and eight-digit `\U` escapes. See [parser contract tests](../tests/unit/parser-contract.test.ts) for decoded fields and UTF-8 spans.
- [x] Reserved delimiters and literal backslash escapes, including escaped commas within fields
- [x] Length and range limits
- [x] [Modern numeric boundaries](../tests/unit/legacy-parser.test.ts) · Integers (p. 36)
- [x] [Modern numeric boundaries](../tests/unit/legacy-parser.test.ts) · Decimals (p. 36)
- [x] Strings (p. 36)
- [x] Fields (p. 37)
- [x] Names (p. 37)

### 3.5 Grammar of the Gerber Layer Format (p. 38)

Evidence for this section includes [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [legacy-parser.test.ts](../tests/unit/legacy-parser.test.ts), [advanced-parser.test.ts](../tests/unit/advanced-parser.test.ts).

- [ ] **Partial** · Complete grammar acceptance. Strict mode checks the reserved attribute namespaces, requires D02 to start a region, and checks macro unary placement and single-line comments. The [576-case plot, move and flash table](../tests/unit/gerber-accuracy.test.ts) checks modern aperture, point, plot and offset prerequisites with source-located failures.
- [x] Invalid input locations
- [x] Truncated input
- [x] Unknown commands

### 3.6 File Extension, MIME Type and UTI (p. 45)

Evidence for this section includes [page.tsx](../apps/web/app/page.tsx).

- [x] `.gbr` and `.GBR` extensions
- [x] `application/vnd.gerber` media type
- **Reference** · `com.ucamco.gerber.image` uniform type identifier

### 4.1 Comment (G04) (p. 46)

Evidence for this section includes [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [legacy-parser.test.ts](../tests/unit/legacy-parser.test.ts), [advanced.test.ts](../tests/unit/advanced.test.ts).

- [x] G04 text
- [x] Structured #@! attribute comments

### 4.2 Coordinate Commands (p. 47)

Evidence for this section includes [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [legacy-parser.test.ts](../tests/unit/legacy-parser.test.ts), [advanced.test.ts](../tests/unit/advanced.test.ts).

- [x] FS permits one to six integer digits and requires six fractional digits for modern files
- [x] Matching X/Y precision
- [x] Leading zero omission
- [x] Absolute coordinates
- [x] MO millimetres
- [x] MO inches
- [x] One FS and one MO in the header, both before coordinate use. See [parser contract tests](../tests/unit/parser-contract.test.ts) for invalid transitions and exact signed coordinates in both units.
- [x] Unit (MO) (p. 48)
- [x] Format Specification (FS) (p. 49)
- [x] [FS66 import and regeneration](../tests/unit/gerber-export.test.ts) cover both signs and MO units beyond 100,000 mm and at the extreme 12-digit words. Default decoded-word range is ±25,400,000 mm. Regeneration switches to inches for distant artwork. Apertures can extend beyond their legal flash coordinates. See [configuration](GERBER_CONFIGURATION.md) and [Gerber output](VECTOR_INTERCHANGE.md) for independent word, shape and export limits.

### 4.3 Aperture Definition (AD) (p. 50)

Evidence for this section includes [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [legacy-parser.test.ts](../tests/unit/legacy-parser.test.ts), [advanced.test.ts](../tests/unit/advanced.test.ts).

- [x] D-code range
- [x] Unique definition
- [x] Template lookup
- [x] Modifier count
- [x] Definition before use
- [x] AD Command (p. 50)
- [x] [Synthetic equivalent](../tests/unit/spec-examples.test.ts) · Examples (p. 51)
- [x] Zero-size Apertures (p. 51)

### 4.4 Standard Aperture Templates (p. 52)

Evidence for this section includes [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [legacy-parser.test.ts](../tests/unit/legacy-parser.test.ts), [advanced.test.ts](../tests/unit/advanced.test.ts).

- [x] C diameter
- [x] R width and height
- [x] O obround
- [x] P uses a positive circumscribed diameter and three to twelve vertices
- [x] P rotates anticlockwise from a vertex on the positive X axis
- [x] Optional circular hole
- [x] A specified circular hole has positive diameter, is centred and fits strictly within the aperture
- [x] A zero-diameter C aperture creates no material. Verify retained object metadata and reject zero-size non-circular apertures.
- **Reference** · Overview (p. 52)
- [x] Circle (p. 52)
- [x] Rectangle (p. 54)
- [x] Obround (p. 55)
- [x] Polygon (p. 56)
- [x] Transparency of Holes (p. 57)

### 4.5 Aperture Macro (AM) (p. 58)

Evidence for this section includes [advanced.test.ts](../tests/unit/advanced.test.ts), [legacy-parser.test.ts](../tests/unit/legacy-parser.test.ts), [official-gerber.test.ts](../tests/unit/official-gerber.test.ts).

- [x] Primitive 0 comment
- [x] 1 circle, including optional rotation
- [x] 20 vector line
- [x] 21 centre line
- [x] 4 closed outline
- [x] 5 regular polygon
- [x] [Zero-area macro cases](../tests/unit/vertical-slice.test.ts) cover zero diameter in primitives 1 and 5, zero width in 20 and either zero dimension in 21 (§§4.5.1.3–4.5.1.5 and 4.5.1.7). Both exposures leave the surrounding material unchanged. Negative dimensions, invalid polygon counts and macro resource overflows still fail.
- [x] 7 thermal with intrinsic exposure. See [thermal exposure regression](../tests/unit/advanced.test.ts).
- [x] Exposure on and off
- [x] Local subtraction
- [x] Primitive rotation about origin
- [x] Unique macro name, definition before use and no shadowing the standard templates
- [x] Variable assignment without redefining AD parameters or previously assigned variables
- [x] Undefined variables evaluate to zero
- [x] Parameter binding
- [x] Unary signs at the start of an expression or parenthesised subexpression. [Grammar cases](../tests/unit/legacy-parser.test.ts) cover historical unparenthesised operands and their current spellings.
- [x] Addition and subtraction
- [x] Lower-case `x` multiplication and decimal division without integer rounding
- [x] Parentheses and precedence
- [x] Division by zero and non-finite arithmetic. A large finite scalar can be reduced to a valid physical dimension.
- [x] Outline vertex count, exact closure and the applicable linear contour validity rules
- **Reference** · Primitives (p. 60)
- **Reference** · Exposure Parameter (p. 70)
- **Reference** · Rotation Parameter (p. 71)
- **Reference** · Macro Variables and Expressions (p. 72)
- [x] [Synthetic equivalent](../tests/unit/spec-examples.test.ts) · Worked macro examples for fixed parameters, variable parameters, new variables and the composite macro (pp. 76–78)

### 4.6 Set Current Aperture (Dnn) (p. 79)

Evidence for this section includes [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [legacy-parser.test.ts](../tests/unit/legacy-parser.test.ts), [advanced.test.ts](../tests/unit/advanced.test.ts).

- [x] Dnn selection
- [x] Undefined aperture
- [x] Selection persists

### 4.7 Plot State Commands (G01,G02,G03,G75) (p. 80)

Evidence for this section includes [arc-compatibility.test.ts](../tests/unit/arc-compatibility.test.ts), [parser-contract.test.ts](../tests/unit/parser-contract.test.ts).

- [x] G01 linear
- [x] G02 clockwise
- [x] G03 anticlockwise
- [x] G75 selects multi-quadrant behaviour and precedes the first circular plot
- [x] Circular plots have signed I and J from the start point. Both offsets are explicit, including zero. The formal grammar takes precedence over the inconsistent example on p. 87.
- [x] Equal start and end points describe a full-circle plot. Verify rounded start/centre offsets against the [independent full-circle reference](REFERENCE_FIXTURES.md#full-circle-offset-radius--2026-10-13). Region exceptions are listed in §4.10.
- [x] Rounded endpoint deviation
- [x] [Radial-band cases](../tests/unit/arc-compatibility.test.ts) admit an independently checked 6 µm quarter-turn in normal import and reject a near-collinear exterior centre with a source location (§4.7.2.2). Modern G75 uses the source radial band by default. Explicit caps and the separate G74 recovery budget remain supported. See [arc admission limits](GERBER_CONFIGURATION.md).
  **Technical blocker (closed)** · §4.7.2.2 (p. 84) gives no numerical threshold for an exterior centre being close to the chord line. Figure 23 depicts an exactly collinear exterior centre. The reader's guard uses the source radial deviation. An authoritative threshold for borderline cases requires a quantified rule or boundary examples from Ucamco.
- [x] Near-coincident endpoints, including unstable short and near-full arcs and the use of lines or split arcs by writers
- [x] Linear Plotting (G01) (p. 80)
- [x] Circular Plotting (G02, G03, G75) (p. 81)

### 4.8 Operations (D01/D02/D03) (p. 86)

Evidence for this section includes [arc-compatibility.test.ts](../tests/unit/arc-compatibility.test.ts), [vertical-slice.test.ts](../tests/unit/vertical-slice.test.ts), [parser-contract.test.ts](../tests/unit/parser-contract.test.ts).

- [x] D01 sweeps a solid circular aperture outside a region, including the restrictions on holes and non-circular apertures
- [x] Outside a region, a zero-length draw has the image of a flash but retains draw identity. Inside a region, modern contours forbid zero-length edges.
- [x] Wide arc
- [x] Overlapping arc ends
- [x] D02 move
- [x] D03 reference point
- [x] Omitted X
- [x] Omitted Y
- [x] Undefined initial point
- [x] Non-modal offsets
- [x] Required coordinate-field order, explicit zero digits and valid field sets for linear plots, moves and flashes
- [x] Zero-width artwork
- **Reference** · Overview (p. 86)
- [x] Plot (D01) (p. 88)
- [x] Move (D02) (p. 88)
- [x] Flash (D03) (p. 89)
- [x] [Synthetic equivalent](../tests/unit/spec-examples.test.ts) · Example (p. 89)

### 4.9 Aperture Transformations (LP, LM, LR, LS) (p. 90)

Evidence for this section includes [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [legacy-parser.test.ts](../tests/unit/legacy-parser.test.ts), [advanced.test.ts](../tests/unit/advanced.test.ts).

- [x] LPD
- [x] LPC
- [x] LMN
- [x] LMX
- [x] LMY
- [x] LMXY
- [x] LR angle
- [x] LS positive factor
- [x] Transform order
- [x] State replacement
- [x] Block polarity inversion
- **Reference** · Overview (p. 90)
- [x] Load Polarity (LP) (p. 92)
- [x] Load Mirroring (LM) (p. 92)
- [x] Load Rotation (LR) (p. 92)
- [x] Load Scaling (LS) (p. 93)
- [x] [Synthetic equivalent](../tests/unit/spec-examples.test.ts) · Example (p. 93)

### 4.10 Region Statement (G36/G37) (p. 96)

Evidence for this section includes [region-integrity.test.ts](../tests/unit/region-integrity.test.ts), [arc-contour-compatibility.test.ts](../tests/unit/arc-contour-compatibility.test.ts), [gerber-export.test.ts](../tests/unit/gerber-export.test.ts).

- [x] G36 start
- [x] G37 end
- [x] D02 contour break
- [x] Linear edges
- [x] Circular edges
- [x] Exact closure in command order. Consecutive segments meet at their shared endpoint and zero-length edges are forbidden. See [region integrity tests](../tests/unit/region-integrity.test.ts).
- [x] Each contour fills independently and contributes in order, including coincident, overlapping and touching separate contours. See [independent contour fill expectations](REFERENCE_FIXTURES.md#independent-region-contour-fill--2026-10-13).
- [x] Cut-ins use exactly reversed, fully coincident linear segments. They are horizontal or vertical, share one direction within a contour and meet the boundary only at their endpoints.
- [x] Islands
- [x] Orientation independence
- [x] Reject partially overlapping edges, coincident curves, diagonal paired segments, tangencies within a contour, vertex-to-edge contacts and invalid multi-edge junctions. See [region integrity tests](../tests/unit/region-integrity.test.ts) for crossings, tangency and positive clearance.
- [x] A full arc may form a whole contour or sit at the end of a valid cut-in. Other attached full arcs are invalid (pp. 98–99). See [region integrity tests](../tests/unit/region-integrity.test.ts) for the sole-arc, attached-loop and cut-in cases.
- [x] Diagnosed legacy cancellation of exactly reversed paired circular segments, including full arcs. Strict mode rejects these coincident pairs. See [arc contour compatibility tests](../tests/unit/arc-contour-compatibility.test.ts).
- [x] Forbidden commands
- [x] Region attribute snapshots
- [x] Region Overview (p. 96)
- [x] Region Statement Syntax (p. 96)
- [x] Valid Contours (p. 98)
- [x] [Synthetic equivalent](../tests/unit/spec-examples.test.ts) · Worked contour examples (pp. 100–116), including a simple contour, D02 starting another contour, overlapping contours, touching contours with and without overlap, polarity holes, a simple cut-in, fully coincident segments and valid and invalid cut-ins
- **Reference** · Copper Pours, Power and Ground Planes (p. 117)

### 4.11 Block Aperture (AB) (p. 120)

Evidence for this section includes [advanced.test.ts](../tests/unit/advanced.test.ts), [advanced-parser.test.ts](../tests/unit/advanced-parser.test.ts), [official-gerber.test.ts](../tests/unit/official-gerber.test.ts).

- [x] ABD definition
- [x] AB close publishes the aperture in the aperture dictionary. It cannot be selected before publication.
- [x] Nested definitions remain available outside the enclosing block after definition and until EOF. See [nested AB syntax and spans](../tests/unit/advanced-parser.test.ts).
- [x] Definition state persists after close except that the current point becomes undefined
- [x] Block origin is file coordinate (0, 0). Flash placement updates the current point and leaves the remaining state intact.
- [x] A clear flash toggles the polarity of every operand through nested blocks while preserving their order
- [x] Transformed blocks
- [x] Prohibited SR nesting
- **Reference** · Overview of block apertures (p. 120)
- [x] AB Statement Syntax (p. 120)
- **Reference** · Usage of Block Apertures (p. 123)
- [x] [Official archive](../tests/unit/official-gerber.test.ts) · Example (p. 124)

### 4.12 Step and Repeat (SR) (p. 126)

Evidence for this section includes [advanced.test.ts](../tests/unit/advanced.test.ts), [advanced-parser.test.ts](../tests/unit/advanced-parser.test.ts), [legacy-state.test.ts](../tests/unit/legacy-state.test.ts), [exposure-limits.test.ts](../tests/unit/exposure-limits.test.ts).

- [x] X and Y repeat counts are positive integers
- [x] I and J distances are non-negative decimals in MO units. A single-copy axis ignores its step before unit conversion. See [typed SR counts and decimal lexemes](../tests/unit/advanced-parser.test.ts) and [unused-step cases](../tests/unit/legacy-parser.test.ts).
- [x] Copies start at the source location, step in Y before X and retain operand order and polarity
- [x] Overlapping repeats
- [x] Clear objects
- [x] AB definitions within a repeat are allowed. Nested SR statements are forbidden in modern syntax.
- [x] SR close
- [x] Copies contain resolved objects, independent of later state changes. Closing the repeat resets the current point.
- [x] Expansion budgets

### 4.13 End-of-file (M02) (p. 130)

Evidence for this section includes [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [legacy-parser.test.ts](../tests/unit/legacy-parser.test.ts), [advanced.test.ts](../tests/unit/advanced.test.ts).

- [x] Missing M02
- [x] Only CR and LF may follow M02
- [x] Unclosed constructs

### 4.14 Numerical Accuracy (p. 131)

Evidence for this section includes [region-integrity.test.ts](../tests/unit/region-integrity.test.ts), [arc-compatibility.test.ts](../tests/unit/arc-compatibility.test.ts), [gerber-export.test.ts](../tests/unit/gerber-export.test.ts).

- [x] Input precision
- [x] Arc admission
- [x] Coincident points
- [x] Chord error
- [x] [Affine sweep](../tests/unit/gerber-accuracy.test.ts) · Cumulative transforms and large positive LS that fits the geometry limits. Successive LS commands replace one another.
- [ ] **Partial** · Boolean topology. Independent tests cover a composite opening cut by two overlapping circular tools near both metric FS66 limits, a near-full circular stroke retaining its gap, and [perturbed rectangles](../tests/unit/gerber-accuracy.test.ts) with a common edge, an ordered clear hole and a restored island near both limits in both units.
- [x] [Affine sweep](../tests/unit/gerber-accuracy.test.ts) · Output quantisation
- [x] [Affine sweep](../tests/unit/gerber-accuracy.test.ts) · Physical bounds
- [ ] **Partial** · Per-object device accuracy, invisible zero-size objects and absence of spurious objects or holes
- [x] [Material and guide cases](../tests/unit/vertical-slice.test.ts) verify zero-size draws and flashes are invisible in the base image and produce identical Gerber, SVG and DXF material. The [viewer regression](../tests/unit/browser-flows.test.ts) verifies that View → Stencil guides leaves the fit and downloaded Gerber bytes unchanged (§4.14.1).
- [ ] **Partial** · Image-processing perturbations within ±0.5 µm with coincident coordinates remaining coincident. [Perturbed source and regenerated boundaries](../tests/unit/gerber-accuracy.test.ts) check common edges, positive and negative coordinate changes and ordered hole/island topology. [Region clearance](../tests/unit/region-integrity.test.ts) reports uncertainty when an arc's source radial band can bring non-joining edges within 1 µm. General accumulated bounds for interacting curved operands remain open.
- [x] Robust conductor overlap, minimum feature size and arcs with near-coincident endpoints. The [numerical regressions](../tests/unit/region-integrity.test.ts) cover transformed annuli, 1 µm conductors and ±1 nm endpoint offsets. Broader numerical guarantees remain open above.
- **Reference** · Visualization (p. 131)
- **Reference** · Image Processing (p. 131)

### 5.1 Attributes Overview (p. 133)

Evidence for this section includes [advanced.test.ts](../tests/unit/advanced.test.ts), [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [attribute-semantics.test.ts](../tests/unit/attribute-semantics.test.ts), [gerber-export.test.ts](../tests/unit/gerber-export.test.ts).

- [x] User-defined names
- [x] Cross-domain uniqueness
- [x] Distinguish an absent value, one empty field and several fields containing empty values
- [x] Escaped delimiters
- [x] Dictionary starts empty. Publication fixes the applicable attribute values and all attribute commands are forbidden within a region.
- [x] Native attributes and `G04 #@!` attributes have identical meaning (p. 135). See [parser contract tests](../tests/unit/parser-contract.test.ts) and [X1 stripping tests](../tests/unit/gerber-export.test.ts).

### 5.2 File Attributes (TF) (p. 136)

Evidence for this section includes [advanced.test.ts](../tests/unit/advanced.test.ts), [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [attribute-semantics.test.ts](../tests/unit/attribute-semantics.test.ts), [gerber-export.test.ts](../tests/unit/gerber-export.test.ts).

- [x] Immutable TF
- [x] File-wide scope

### 5.3 Aperture Attributes (TA) (p. 136)

Evidence for this section includes [advanced.test.ts](../tests/unit/advanced.test.ts), [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [attribute-semantics.test.ts](../tests/unit/attribute-semantics.test.ts), [gerber-export.test.ts](../tests/unit/gerber-export.test.ts).

- [x] TA at AD
- [x] TA at AB
- [x] TA on regions comes from the dictionary at G36 independently of the selected aperture
- [x] Redefinition
- [x] Objects made with an aperture inherit its immutable TA snapshot. See [snapshot tests](../tests/unit/advanced.test.ts) and the [translated-region export test](../tests/unit/gerber-export.test.ts).

### 5.4 Object Attributes (TO) (p. 137)

Evidence for this section includes [advanced.test.ts](../tests/unit/advanced.test.ts), [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [attribute-semantics.test.ts](../tests/unit/attribute-semantics.test.ts), [gerber-export.test.ts](../tests/unit/gerber-export.test.ts).

- [x] Each draw, arc and flash carries its TO snapshot. All contours in a single region statement have the same snapshot.
- [x] Redefinition
- [x] Block propagation
- [x] Repeat propagation

### 5.5 Delete Attribute (TD) (p. 138)

Evidence for this section includes [advanced.test.ts](../tests/unit/advanced.test.ts), [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [attribute-semantics.test.ts](../tests/unit/attribute-semantics.test.ts), [gerber-export.test.ts](../tests/unit/gerber-export.test.ts).

- [x] Named TD
- [x] Complete TD
- [x] TF survives deletion
- [x] Undefined name
- [x] TD changes future objects and apertures while existing snapshots retain the attached values

### 5.6 Standard Attributes (p. 139)

Evidence for this section includes [attributes.ts](../packages/gerber-interpreter/src/attributes.ts), [attribute-semantics.test.ts](../tests/unit/attribute-semantics.test.ts), [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [gerber-export.test.ts](../tests/unit/gerber-export.test.ts).

- [x] `.Part` values Single, Array, FabricationPanel, Coupon and Other with a description
- [x] .FileFunction
- [x] `.FilePolarity` defines whether the image represents the presence or absence of material without changing the image. Drill and rout data require Positive.
- [x] `.SameCoordinates` supports an optional identifier that groups coordinate frames
- [x] `.CreationDate` uses ISO 8601 date and time with timezone
- [x] `.GenerationSoftware` gives vendor, application and version
- [x] `.ProjectId` gives name, RFC 4122 version 1 or 4 GUID, and revision
- [x] Standard file attributes belong in the header except for the `.MD5` trailer. See [attribute semantic tests](../tests/unit/attribute-semantics.test.ts).
- [x] .MD5
- [x] .AperFunction
- [x] `.DrillTolerance` gives the positive plus and minus tolerances in MO units, in that order
- [x] `.FlashText` metadata describes existing artwork with text, representation and optional readability, font, size and comment fields
- [x] `.N` scope on applicable conductive objects and component markers. Distinguish absent from empty and `N/C` as in §6.8, and include all nets for pieces disconnected by clear objects.
- [x] `.P` accepts one reference and one pin with an optional function. The semantic and netlist cases cover an empty pin number on an unconnected footprint, conflicting connected assignments and multiple flashes carrying the same pin identifier. Disconnected declared terminal macros are reported.
  **Technical blocker (closed)** · Flash geometry alone cannot distinguish a multipart pad from several pads with missing pin assignments.
- [x] `.C` can identify objects on any layer. On a component layer it links each main flash and outline draw to the same component reference.
- [x] `.CRot` retains the declared angle in the top-view coordinate system. [Writer cases](../tests/unit/gerber-export.test.ts) check anticlockwise updates and reflection about X. IPC-7351B package zero remains an external reference.
  **Technical blocker (closed)** · A free-text package name and a symmetric footprint do not establish package zero. Absolute verification requires a trusted package or placement reference.
- [x] .CMfr
- [x] .CMPN
- [x] .CVal
- [x] `.CMnt` enumerates TH, SMD, Pressfit and Other. See §8.4 for the historical Fiducial value.
- [x] .CFtp
- [x] .CPgN
- [x] .CPgD
- [x] `.CHgt` gives height in MO units
- [x] .CLbN
- [x] .CLbD
- [x] `.CSup` accepts one or more supplier name and supplier part name pairs
- [x] All twelve standard `.Cxxx` characteristics are checked on emitted objects for ComponentMain flash scope, including inheritance and named deletion. See [semantic and component-marker tests](../tests/unit/attribute-semantics.test.ts) and [retained pad metadata tests](../tests/unit/project.test.ts).
- [x] MD5 prefix and newline handling
- [x] MD5 placement
- [x] MD5 mismatch
- [x] Stale checksum removal
- [x] One semantic function per aperture even when dimensions match. Copper pad functions, non-copper Material, and AntiPad with explicit clear polarity need distinct contextual checks.
- [x] .FileFunction Copper and permitted qualifiers
- [x] .FileFunction Plated and permitted qualifiers
- [x] .FileFunction NonPlated and permitted qualifiers
- [x] .FileFunction Profile and permitted qualifiers
- [x] .FileFunction Soldermask and permitted qualifiers
- [x] .FileFunction Legend and permitted qualifiers
- [x] .FileFunction Component and permitted qualifiers
- [x] .FileFunction Paste and permitted qualifiers
- [x] .FileFunction Carbonmask and permitted qualifiers
- [x] .FileFunction Goldmask and permitted qualifiers
- [x] .FileFunction Peelablemask and permitted qualifiers
- [x] .FileFunction Silvermask and permitted qualifiers
- [x] .FileFunction Tinmask and permitted qualifiers
- [x] .FileFunction Depthrout and permitted qualifiers
- [x] .FileFunction Vcut and permitted qualifiers
- [x] .FileFunction Viafill and permitted qualifiers
- [x] .FileFunction Pads and permitted qualifiers
- [x] .FileFunction Glue and permitted qualifiers
- [x] .FileFunction Heatsinkmask and permitted qualifiers
- [x] .FileFunction Other and permitted qualifiers
- [x] .FileFunction Drillmap and permitted qualifiers
- [x] .FileFunction FabricationDrawing and permitted qualifiers
- [x] .FileFunction Vcutmap and permitted qualifiers
- [x] .FileFunction AssemblyDrawing and permitted qualifiers
- [x] .FileFunction ArrayDrawing and permitted qualifiers
- [x] .FileFunction OtherDrawing and permitted qualifiers
- [x] .AperFunction ViaDrill and optional IPC-4761 type (Ia, Ib, IIa, IIb, IIIa, IIIb, IVa, IVb, V, VI, VII or None)
- [x] .AperFunction BackDrill and permitted qualifiers
- [x] .AperFunction ComponentDrill and optional PressFit qualifier limited to plated through holes
- [x] .AperFunction MechanicalDrill and permitted qualifiers
- [x] .AperFunction OtherDrill and permitted qualifiers
- [x] .AperFunction ComponentPad and permitted qualifiers
- [x] .AperFunction SMDPad and mandatory CuDef or SMDef qualifier
- [x] .AperFunction BGAPad and mandatory CuDef or SMDef qualifier
- [x] .AperFunction ConnectorPad and permitted qualifiers
- [x] .AperFunction HeatsinkPad and permitted qualifiers
- [x] .AperFunction ViaPad and permitted qualifiers
- [x] .AperFunction TestPad and permitted qualifiers
- [x] .AperFunction CastellatedPad and permitted qualifiers
- [x] .AperFunction FiducialPad and mandatory Local, Global or Panel qualifier
- [x] .AperFunction ThermalReliefPad and permitted qualifiers
- [x] .AperFunction OtherPad and permitted qualifiers
- [x] .AperFunction AntiPad and permitted qualifiers
- [x] .AperFunction Conductor and permitted qualifiers
- [x] .AperFunction EtchedComponent and permitted qualifiers
- [x] .AperFunction NonConductor and permitted qualifiers
- [x] .AperFunction CopperBalancing and permitted qualifiers
- [x] .AperFunction Border and permitted qualifiers
- [x] .AperFunction OtherCopper and permitted qualifiers
- [x] .AperFunction ComponentMain and permitted qualifiers
- [x] .AperFunction ComponentOutline and permitted qualifiers
- [x] .AperFunction ComponentPin and permitted qualifiers
- [x] .AperFunction Profile and permitted qualifiers
- [x] .AperFunction NonMaterial and permitted qualifiers
- [x] .AperFunction Material and permitted qualifiers
- [x] .AperFunction WasherPad and permitted qualifiers
- [x] .AperFunction CastellatedDrill and permitted qualifiers
- [x] .AperFunction Other and permitted qualifiers
- **Reference** · Overview (p. 139)
- [x] .Part (p. 141)
- [x] .FileFunction (p. 142)
- [x] .FilePolarity (p. 147)
- [x] .SameCoordinates (p. 148)
- [x] .CreationDate (p. 148)
- [x] .GenerationSoftware (p. 149)
- [x] .ProjectId (p. 149)
- [x] .MD5 (p. 150)
- [x] .AperFunction (p. 151)
- [x] .DrillTolerance (p. 160)
- [x] .FlashText (p. 160)
- [x] .N (Net) (p. 162)
- [x] [Ordered copper replay](../tests/unit/netlist.test.ts) · Etched components can connect conductor artwork while having distinct CAD nets on each side and no `.P` (§5.6.13.1)
- [x] .P (Pin) (p. 164)
- [x] .C (Component Refdes) (p. 165)
- [x] . Cxxx (Component Characteristics) (p. 166)

### 5.7 Text in the Image (p. 168)

Evidence for this section includes [advanced.test.ts](../tests/unit/advanced.test.ts), [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [attribute-semantics.test.ts](../tests/unit/attribute-semantics.test.ts), [gerber-export.test.ts](../tests/unit/gerber-export.test.ts).

- [x] Text is drawn as image geometry. Outlined quadratic and cubic paths export as linear geometry. Disjoint region and block strokes retain text attributes after translation.
- [x] Barcode
- [x] Character text
- [x] Mirrored text
- [x] Font and size
- [x] Comments

### 5.8 Examples (p. 169)

Evidence for this section includes [advanced.test.ts](../tests/unit/advanced.test.ts), [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [attribute-semantics.test.ts](../tests/unit/attribute-semantics.test.ts), [gerber-export.test.ts](../tests/unit/gerber-export.test.ts).

- [x] Worked examples for aperture definition-time snapshots, dictionary redefinition, named and complete deletion, and region inheritance

### 6.1 Structure (p. 171)

Evidence for this section includes [attribute-semantics.test.ts](../tests/unit/attribute-semantics.test.ts), [index.ts](../packages/gerber-interpreter/src/index.ts).

- [x] Layer stack
- [x] [Fabrication stack checks](../tests/unit/attribute-semantics.test.ts) cover declared project revisions, indexed mask and legend layers, sided V-cut files, duplicate profile or component faces, copper and drill spans.
  **Technical blocker (closed)** · An absent design-specific layer leaves no commands or attributes from which to distinguish an omission from an intentionally unused process layer.
- [x] Fabrication sets may use a directory or a ZIP archive. Other archive formats are excluded.

### 6.2 Mandatory Attributes (p. 171)

Evidence for this section includes [attribute-semantics.test.ts](../tests/unit/attribute-semantics.test.ts), [index.ts](../packages/gerber-interpreter/src/index.ts).

- [x] FileFunction
- [x] FilePolarity
- [x] SameCoordinates

### 6.3 Alignment (p. 171)

Evidence for this section includes [vertical-slice.test.ts](../tests/unit/vertical-slice.test.ts), [attribute-semantics.test.ts](../tests/unit/attribute-semantics.test.ts).

- [x] Shared origin. Compare declared frames and fit relative offsets from named pin pairs when available. [Registration tests](../tests/unit/registration.test.ts) measure a bottom-side offset in the common top view.
  **Technical blocker (closed)** · Unlabelled layers without common identifiable features can admit several valid offsets.
- [x] Top view. When declared layers have common references, check registration without reversing bottom-side data. [Registration tests](../tests/unit/registration.test.ts) verify aligned and relatively rotated bottom-side triangles.
  **Technical blocker (closed)** · A consistent reflection of a whole unlabelled set preserves relative registration and cannot establish which view is absolute.
- [x] No mirroring. [Non-collinear pin pairs](../tests/unit/registration.test.ts) distinguish a reflection from rotation, including across different declarations. Uniform relative scale differences also have an independent positive and aligned control.
  **Technical blocker (closed)** · Symmetric or collinear reference features can fit both mirrored and unmirrored alignments.
- [x] Unit scale
- [x] Mixed-unit registration

### 6.4 Pads (p. 171)

Evidence for this section includes [attribute-semantics.test.ts](../tests/unit/attribute-semantics.test.ts), [index.ts](../packages/gerber-interpreter/src/index.ts).

- [x] [Copper semantics](../tests/unit/attribute-semantics.test.ts) require flashes for declared pads, including pads embedded in copper artwork, and report flashes with declared non-pad copper functions.
  **Technical blocker (closed)** · The finished copper shape alone cannot establish which unlabelled features are intended as pads.
- [x] Embedded pads
- [x] Pad function
- [x] Reference points

### 6.5 The Profile (p. 171)

Evidence for this section includes [attribute-semantics.test.ts](../tests/unit/attribute-semantics.test.ts), [index.ts](../packages/gerber-interpreter/src/index.ts).

- [x] Require a separate machine-readable profile to verify copies labelled `.AperFunction,Profile`. [Profile replica tests](../tests/unit/registration.test.ts) compare closed tool centrelines and effective region boundaries, including cutouts, expanded repeats and mixed drawn/region profiles. A later dark region covers an earlier contained clear region. Missing or unusable boundary provenance produces an inconclusive result.
  **Technical blocker (closed)** · An unlabelled outline can describe a profile replica or unrelated artwork with the same boundary.
- [x] Profile as a closed region or cleanly connected closed D01 path following the contour rules
- [x] Check closed drawn paths, circular cutouts and region boundaries for crossings, tangency and 1 µm clearance, including between step-and-repeat copies.
- [x] Profile P and NP distinguish edge plating (§5.6.3).
- [x] Profile centreline

### 6.6 Drill/rout files (p. 172)

Evidence for this section includes [attribute-semantics.test.ts](../tests/unit/attribute-semantics.test.ts), [official-gerber.test.ts](../tests/unit/official-gerber.test.ts), [gerber-export.test.ts](../tests/unit/gerber-export.test.ts).

- [x] Finished diameter
- [x] Positive drill/rout files separated by span and plating class. See [fabrication-set metadata diagnostics](../tests/unit/attribute-semantics.test.ts) for stack, span, plating and operation-label checks.
- [x] Through holes
- [x] Blind holes
- [x] Buried holes
- [x] Circular apertures only. Holes are flashes and slots are a single draw or arc or an open chain of them.
- [x] Routed widths follow the aperture diameter. General milled openings and cutouts belong to the profile.
- [x] [Castellation registration](../tests/unit/registration.test.ts) checks that declared plated castellated bores cross the outer or a cutout edge in the shared coordinate frame, including repeated flashes. Near tangency and unavailable or rounded profile evidence are inconclusive. Electrical contact is tracked under §6.8.
- [x] [Circular bore checks](../tests/unit/registration.test.ts) · Back drilling uses a separate non-plated sub-span file referring to the via diameter, with fabrication determining the back-drill tool diameter
- [x] Tool tolerances
- [x] Via protection
- [x] [Circular bore checks](../tests/unit/registration.test.ts) · Backdrilling (p. 172)
- [x] [Official archive](../tests/unit/official-gerber.test.ts) · Example Drill File (p. 173)

### 6.7 Drawings and Data (p. 176)

Evidence for this section includes [attribute-semantics.test.ts](../tests/unit/attribute-semantics.test.ts), [index.ts](../packages/gerber-interpreter/src/index.ts).

- [x] Recognise separate drawing files and report declared `.AperFunction,NonMaterial` drawing elements in manufacturing artwork, including inside flashed aperture blocks. Preserve the image and report affected fabrication checks as inconclusive.
  **Technical blocker (closed)** · Unlabelled graphics can describe either physical material or drawing elements with identical shapes.

### 6.8 The CAD Netlist (p. 177)

Evidence for this section includes [netlist.test.ts](../tests/unit/netlist.test.ts), [inspection.ts](../apps/web/viewer/inspection.ts).

- [x] Net names
- [x] Multiple nets
- [x] Empty net identifies deliberately unconnected objects, missing attribute means unspecified, and `N/C` represents a unique single-pad net
- [x] Pin mapping
- [x] Component references
- [x] Endpoints include component leads, edge connectors and test points. Via and washer pads cannot carry `.P`.
- [ ] **Partial** · Same reference and pin identify electrically joined flashes. Exclude etched components when checking same-net continuity and distinct-net isolation. Compare circular bores and connected routed-slot rims with copper boundaries, including step-and-repeat copies. [Netlist tests](../tests/unit/netlist.test.ts) verify labelled nested block terminals, castellations on an outer edge or a cutout, and electrically separate retained arcs of one plated bore. The castellation check trims copper to the board and subtracts the bore through its declared span. Collinear and cocircular seams are removed for contact verification, and transverse crossings at an exact profile vertex can be checked. Marginal rims and older snapshots without placed member provenance remain inconclusive. Backdrill contacts, general edge plating and more complex block ownership still require electrical checks.
  **Technical blocker (closed)** · When allowed perturbations can produce both contact and separation, the source does not establish a unique connectivity result.
  **Technical blocker (closed)** · §6.6 Backdrilling (p. 172) specifies the matching via diameter in the backdrill file and leaves the actual cutter diameter to the fabricator. The same Gerbers can therefore produce different residual copper contacts at a marginal backdrill. Physical verification requires the manufacturer's tool diameter, drill-stop depth and tolerances. Checking the declared layer span and matching bore remains in scope.
- **Reference** · Benefits of Including the CAD Netlist (p. 177)
- **Reference** · IP Considerations (p. 178)

### 6.9 Component Data (p. 179)

Evidence for this section includes [attribute-semantics.test.ts](../tests/unit/attribute-semantics.test.ts), [index.ts](../packages/gerber-interpreter/src/index.ts).

- [x] Top and bottom component layers
- [x] ComponentMain uses a circular centroid flash, 0.300 mm or 0.012 in, with `.C`
- [x] ComponentOutline uses consecutive closed, non-self-intersecting draws and arcs, 0.100 mm or 0.004 in, with `.C`. Types are Body, Lead2Lead, Footprint and Courtyard.
- [x] ComponentPin uses a four-vertex diamond of 0.360 mm or 0.014 in for the key pin, and a circle of 0.100 mm or 0.004 in for other pins
- [x] Mandatory pin identifiers
- [x] Component characteristics
- [x] Rotation convention. Physical registration keeps bottom-side data in the same top view as the copper. [Writer rotation cases](../tests/unit/gerber-export.test.ts) verify relative rotation and reflection updates.
  **Technical blocker (closed)** · Package zero cannot be verified from a symmetric or unlabelled footprint without an independent orientation reference.
- [x] Mount type
- [x] Supplier pairs
- [x] Assembly set consistency for supplied copper and component references, duplicate placement and declared frames. [Set validation](../tests/unit/attribute-semantics.test.ts) and [normal import and diagnostics](../tests/unit/browser-flows.test.ts) exercise assembly and fabrication policies.
  **Technical blocker (closed)** · Absent design-specific files and unlabelled symmetric features do not establish intended assembly contents or absolute orientation.
- [x] [Assembly set regression](../tests/unit/attribute-semantics.test.ts) verifies the four-layer §6.9 example with L1 and L4 copper, corresponding component faces, and through drill spans of 1–4. Fabrication mode still reports the omitted inner copper. Assembly mode checks out-of-stack drill spans and requires copper for each declared component layer.
- [ ] **Partial** · Component layers link to the declared copper layer and mounting face, including embedded placement. [Registration cases](../tests/unit/registration.test.ts) cover same-frame round, rectangular, rotated and obround pads, both mask polarities and both legend polarities. Resolved paste components with a unique footprint association are checked against copper-defined and mask-defined pads, including finite material in negative paste images. With later source clears, the checker measures copper that survives within the declared pad, preserving holes and restored islands. Shared apertures, marginal contacts and wholly removed pads remain inconclusive. Declared surface footprints inside complex aperture blocks and unassociated paste remain open.
  **Technical blocker (closed)** · Without declared side, shared coordinates or identifiable corresponding features, nearby shapes alone cannot establish which surfaces belong together.
  **Technical blocker (closed)** · §5.6.3 Paste (p. 143) declares where paste is applied. §5.6.14 .P (p. 164) attaches the pin to outer copper or a component layer. The same disjoint paste location can be intentional or an offset error, and the Gerbers carry no explicit association that distinguishes them. An explicit pad-to-aperture map or independent stencil recipe is required for that comparison.
- **Reference** · Overview (p. 179)
- **Reference** · Assembly Data Set (p. 179)
- [x] [Synthetic equivalent](../tests/unit/spec-examples.test.ts) · Annotated Example Component Layer (p. 180)

### 7.1 Errors (p. 182)

Evidence for this section includes [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [region-integrity.test.ts](../tests/unit/region-integrity.test.ts), [legacy-state.test.ts](../tests/unit/legacy-state.test.ts), [attribute-semantics.test.ts](../tests/unit/attribute-semantics.test.ts).

- [x] Missing definitions
- [x] Invalid arcs
- [x] Invalid contours
- [x] [Misalignment cases](../tests/unit/registration.test.ts) check profile bounds and cutouts, labelled profile replicas, component pins and circular drill flashes in a shared declared frame.
  **Technical blocker (closed)** · Without shared declarations or identifiable features, several relative alignments can produce the same geometric evidence.
- [x] Incomplete files
- [x] Concrete malformed examples include `%ICAS*%`, `%FSD…*%`, `%FSLAN2X26Y26*%` and an I offset without digits. Commands after M02, duplicate copper indices and opposing polarities for identical layer functions are diagnosed.
- [x] Verify polarity through standard and macro holes, macro rotation about the origin, circumscribed polygon diameters, and legacy MI/SF effects on coordinates

### 7.2 Bad Practices (p. 184)

Evidence for this section includes [parser-contract.test.ts](../tests/unit/parser-contract.test.ts), [region-integrity.test.ts](../tests/unit/region-integrity.test.ts), [legacy-state.test.ts](../tests/unit/legacy-state.test.ts), [attribute-semantics.test.ts](../tests/unit/attribute-semantics.test.ts).

- [x] [Painted-pad diagnostics](../tests/unit/attribute-semantics.test.ts) report declared pads plotted with contours or strokes, and give a source-located advisory for zero-length copper draws.
  **Technical blocker (closed)** · A painted or drawn shape can also be intentional copper. Unlabelled source shapes cannot establish pad intent.
- [ ] **Partial** · [Copper-pour advisories](../tests/unit/attribute-semantics.test.ts) detect overlapping straight strokes at any angle and straight clearance boundaries assembled from separate dark regions. A clear region or a valid cut-in with the same image produces no sliced-pour advisory. Curved slices, nonconsecutive or shorter stroke runs and approximate layers remain open.
  **Technical blocker (closed)** · Different construction methods and fabrication roles can yield the same copper image. Observable source patterns support advisories.
- [x] Warn at repeated copper flashes and draws that share the same aperture definition, transform, placement and attribute values within a single polarity run. Includes exact decimal step-and-repeat placement, reversed centrelines, full-circle phases and same-polarity aperture block flashes. Exact comparisons use the reader's source coordinate precision budget. [Redundancy diagnostics tests](../tests/unit/attribute-semantics.test.ts).
- [x] Report fewer than six coordinate decimals at FS and warn on imprecise arc centres. See [low-resolution and six-decimal controls](../tests/unit/legacy-parser.test.ts) and [arc compatibility tests](../tests/unit/arc-compatibility.test.ts).
  **Technical blocker (closed)** · The written coordinates cannot reveal precision already lost to rounding when several original positions produce the same values.
- [x] Report declared drawing elements mixed into manufacturing layers on import and Gerber export. [Drawing diagnostics tests](../tests/unit/attribute-semantics.test.ts).
  **Technical blocker (closed)** · The same unlabelled geometry may carry a drawing instruction or represent physical material.
- [x] Report missing machine-readable profiles and usable CAD net assignments, non-standard Gerber filename extensions and deprecated source constructs. Regenerated output uses current constructs.

### 8.1 Deprecated Commands (p. 186)

Evidence for this section includes [legacy-parser.test.ts](../tests/unit/legacy-parser.test.ts), [legacy-state.test.ts](../tests/unit/legacy-state.test.ts), [legacy-geometry.test.ts](../tests/unit/legacy-geometry.test.ts), [arc-compatibility.test.ts](../tests/unit/arc-compatibility.test.ts).

- [x] G54
- [x] G55
- [x] G70
- [x] G71
- [x] G74 centre disambiguation
- [x] G90
- [x] G91
- [x] M00
- [x] M01
- [x] AS
- [x] IN
- [x] IPPOS
- [x] IPNEG finite bounds
- [x] IR
- [x] LN
- [x] MI
- [x] OF
- [x] SF
- [x] Image transform order
- **Reference** · Overview (p. 186)
- [x] Axis Select (AS) (p. 188)
- [x] Image Name (IN) (p. 189)
- [x] Image Polarity (IP) (p. 190)
- [x] Image Rotation (IR) (p. 191)
- [x] Load Name (LN) (p. 192)
- [x] Mirror Image (MI) (p. 193)
- [x] Offset (OF) (p. 194)
- [x] Scale Factor (SF) (p. 195)
- [x] Single-quadrant arc mode (G74) (p. 196)

### 8.2 Deprecated Command Options (p. 200)

Evidence for this section includes [legacy-parser.test.ts](../tests/unit/legacy-parser.test.ts), [legacy-state.test.ts](../tests/unit/legacy-state.test.ts), [legacy-geometry.test.ts](../tests/unit/legacy-geometry.test.ts), [arc-compatibility.test.ts](../tests/unit/arc-compatibility.test.ts).

- [x] Trailing zero omission
- [x] Incremental FS
- [x] Historical precision
- [x] Rectangular holes
- [x] Rectangular linear sweeps
- [x] Rectangular arc sweeps
- [x] Primitive 2
- [x] Primitive 6
- [x] Primitive 22
- [x] Format Specification (FS) Options (p. 200)
- [x] Rectangular Hole in Standard Apertures (p. 201)
- [x] Draws and Arcs with Rectangular Apertures (p. 202)
- [x] Macro Primitive Code 2, Vector Line (p. 203)
- [x] Macro Primitive Code 22, Lower Left Line (p. 203)
- [x] Macro Primitive Code 6, Moiré (p. 204)

### 8.3 Deprecated Syntax Variations (p. 206)

Evidence for this section includes [legacy-parser.test.ts](../tests/unit/legacy-parser.test.ts), [legacy-state.test.ts](../tests/unit/legacy-state.test.ts), [legacy-geometry.test.ts](../tests/unit/legacy-geometry.test.ts), [arc-compatibility.test.ts](../tests/unit/arc-compatibility.test.ts).

- [x] Combined interpolation and operation
- [x] Modal D01
- [x] Short, lowercase or additionally zero-padded command codes
- [x] Implicit SR close
- [x] SR restart
- [x] Identity SR closes an open repeat and is ignored in the historical header form
- [x] Combining G01/G02/G03 and D01 in a single command. (p. 206)
- [x] Coordinate Data without Operation Code (p. 206)
- [x] Style Variations in Command Codes (p. 206)
- [x] Deprecated usage of SR (p. 207)

### 8.4 Deprecated Attribute Values (p. 207)

Evidence for this section includes [legacy-parser.test.ts](../tests/unit/legacy-parser.test.ts), [legacy-state.test.ts](../tests/unit/legacy-state.test.ts), [legacy-geometry.test.ts](../tests/unit/legacy-geometry.test.ts), [arc-compatibility.test.ts](../tests/unit/arc-compatibility.test.ts).

- [x] Drawing
- [x] CutOut
- [x] Slot
- [x] Cavity
- [x] Historical mount type Fiducial

### 8.5 Standard Gerber (RS-274-D) (p. 208)

Evidence for this section includes [legacy-parser.test.ts](../tests/unit/legacy-parser.test.ts), [legacy-state.test.ts](../tests/unit/legacy-state.test.ts), [legacy-geometry.test.ts](../tests/unit/legacy-geometry.test.ts), [arc-compatibility.test.ts](../tests/unit/arc-compatibility.test.ts).

- [x] Identify unsupported external aperture tables

## Follow-up verification

- [x] §§5.6, 6.4 and 6.9. [Object diagnostics](../tests/unit/attribute-semantics.test.ts) distinguish copper block flashes from draws, check conflicting pin and component references, and account for polygon rotation, mirroring and aperture rotation on key pins and scaling on outlines. Package zero orientation, nested block contents and assembly-wide consistency remain unverified.

- [x] Fabrication metadata findings available separately in layer diagnostics. Added stack side, component and drill span checks and four missing function values. First full suite passed 1191/1192. The snapshot test used reserved .Net for a custom name. Changed it to Net. Advanced and attribute suites passed, as did typecheck.

- [x] Intact attributed non-flash contours now carry source locations into inspection and regenerate path regions with TA and TO. Translation regression initially exposed a flash-only fast path. Both region and moved-pad regressions passed after correction. Split or overlapping operands remain ambiguous.

- [x] Modern grammar follow-up. Reserved macro and open block names, FS axis equality, plot state, explicit arc offsets, region commands, zero-width metadata, padded repeats and folded fields. Both writers separate G and D commands. Grammar takes precedence over the inconsistent arc example on p. 87. Packed parser passed. Updated strict arc test while retaining historical lexeme assertions, then 84 parser tests passed. Added repeat metadata preflight for invisible objects.

- [x] Correct embedded component support. Complete-set checks are opt-in and include the separate profile. Added object marker, terminal, plating, header, GUID, calendar, tolerance, multi-net and N/C handling. Typecheck, lint and 24 semantic/inspection tests passed. Electrical continuity and outline chain geometry still need independent verification.

- [x] Geometry follow-up. Reject interior tangencies and coincident curved overlaps. Full arcs allowed alone or terminating cut-ins (§4.10.3 pp. 98–99). Preflight cumulative repeat exposures before metadata to retain precise diagnostics. 122 focused tests and typecheck passed.

- [x] Verify replay against full operations and current grammar. X1 strips native and comment attributes by source spans, preserving coincident operands. Byte replay, reserved JavaScript property names and edited pad cases passed. Suppress redundant LP/tool changes and bound legacy hole searches. Transferred spans cannot be trusted against another layer.

- [x] Source path validation checks closure of profiles and component outlines, open routed slots and closed centreline intersections. Corrected nonzero 1 × 1 SR, AB opening state, repeated component diagnostics, fractional timestamps and embedded layer references. Curved broad-phase roundoff and vertex contacts covered. Strict mode checks 1 µm clearance using endpoints and common normals. 104 focused tests, typecheck, packed parser and reference manifest passed. Earlier concurrent full run used stale geometry and reported two failures, both now covered by passing focused tests.

- [x] Verified whole-layer translations of modern sources can preserve their tool stream in X1 and X2, including zero-width profiles and nested aperture blocks. Recheck contours, centrelines and anchors, enforce the source grid, discard stale generation/signature data and strictly re-interpret output. General rotations and selective edits without verifiable provenance may fall back to image export.

- [x] Complete-set diagnostics now compare supplied terminals against resolved copper islands and supported circular plated spans. Three independent netlist tests passed. Uncertain contact, unsupported shapes, edited provenance and work limits produce inconclusive results. This does not certify all board connections.

- [x] Modern parser checks unused primitive arities, literal outline counts, assignment aliases, finite tokens, names, operation spelling, paired offsets and escaped scalar values. Folded comment attributes preserve raw spans. 103 parser tests and packed consumer passed. Coordinate words retain FS precision independently of signed integer identifier limits.

- [x] Attribute function table regression covers valid names and wrong domains. Convert inch tolerances and component heights for regenerated metric output, update component rotation during rigid edits and admit zero-material profile replay. 96 focused tests, typecheck and lint passed.

- [x] Registered Gerber media type and direct zero-material export. Direct export status and ZIP report warn on X1 attribute removal, combined metadata and manufacturing fallback. Local official archive regression passed for 11 files, three paired X1 images and two independently checked examples. The optional archive test skips when the unredistributed archive is absent.

- [x] Full run exposed two historical macro variable identity failures and a DXF modal flash count regression. Preserve arbitrary legacy variable identities and track selected tools in the DXF summary. Opt-in provisional unknown-command recovery retains the default error policy. Strict outline clearance now shares the region check. Four targeted regressions, typecheck and parser package passed.

- [x] Eighteen worked equivalents caught local depth-zero islands erased by later clear holes. Paint enclosing boundaries first and preserve the standard component key-pin polygon. 38 focused tests passed. Edited component material is verified separately from preservation of invisible fiducials and outline tool paths.

- [x] Full suite passed 1311 tests before registration integration. Complete fabrication diagnostics now compare component pin positions with copper pads and backdrills with plated bore diameters and spans. Five registration/netlist tests passed. Missing provenance and ambiguous matches remain inconclusive.

- [x] Disambiguated explicitly closed single-copy SR from historical reset markers. Modern whitespace validation accepts wrapped macros after the opening delimiter. A possible painted-pour advisory identifies runs of overlapping parallel copper strokes without rejecting valid artwork. Sliced-pour detection remains heuristic. Packed parser and 215 focused tests passed.

- [x] Selective, source-identified D03 moves can preserve other operands and invisible markers. Restore the original modal point after each move, then verify every regenerated boundary, reference and attribute. Ambiguous edits and nested/repeated selective moves fall back. Major output arcs split and sub-grid sagittas use chords. 74 targeted tests followed by 41 export/registration tests, lint and typecheck passed.

- [x] Electrical replay excludes etched devices while preserving shared regular copper. Straight slots use conservative enclosing disks and arbitrary pad shapes require an unambiguous material reference. Five netlist tests passed. Partial annular contacts, curved slots and board repeats can still be inconclusive.

- [x] Added contextual mask, paste and inner-copper pad checks, connected pin naming and duplicate key-pin identification. Historical mount type retained with a semantic warning. 103 semantic, worked example, electrical and registration tests passed.

- [x] Independent affine sweep passed all 240 combinations of FS width, units, reflection and rotation before and after regeneration. General error guarantees remain open for composite Boolean geometry.

- [x] Official drill and oriented block examples passed independently derived area, topology and material probes on import and regeneration.

- [x] Modern numeric boundary tests cover maximum D-code, overflow in AD/AB/SR/Dnn, 12-digit FS coordinates, nonfinite decimals and malformed specification examples. Identical shapes with distinct aperture functions regenerate as distinct D-codes. 66 parser/export tests passed.

- [x] Count exact arc endpoints alongside straight edges at cut-ins and shared joins. Reject arc endpoints on line interiors and distinguish a four-edge self-join from two touching contours. 64 focused tests passed, including a rerun of the stencil-panel test that timed out under concurrent load.

- [x] Persist profile centrelines and use them for board containment, cutout checks and zero-width profile regeneration after rotation. Validate repeated and mixed region/draw boundaries with the same clearance rule. Keep the source available to Gerber ZIP workers for verified tool replay.

- [x] Preserve attributes on uniquely attributable regions through clear edits and replay selectively translated circular-tool draws with the original modal point restored. Report cases where merged operands or detached metadata cannot be assigned uniquely.

- [x] Preserve continuous routed-slot identifiers in project geometry and keep step-and-repeat copies separate. Check each connected slot by the rim of its combined strokes. Modern regeneration of supported legacy circular-tool streams preserves explicit moves, including moves back to the same endpoint.

- [x] Compare declared circular and axis-aligned rectangular CuDef and SMDef surface pads against the resolved negative solder mask. Check positive same-side legend against CuDef pads, and keep contacts within the registration margin inconclusive.

## Milestone commits

| Commit                | Milestone                                                            |
| --------------------- | -------------------------------------------------------------------- |
| `41a3172`             | Establish Gerber 2026.05 coverage and attributed X1/X2 export        |
| `12ff487`             | Validate Gerber inputs and preserve drawing provenance through edits |
| `fac9232`             | Verify manufacturing paths, connectivity and Gerber export fidelity  |
| `98c8c93`             | Extend Gerber registration, marker and connectivity checks           |
| Introduces this index | Record Gerber numerical and integrated verification                  |

## Integrated verification on 6 December 2026

The product and test files match the final milestone in the index. This run used a consistent build after earlier concurrent runs encountered stale package output and a transient stencil-panel failure.

- [x] `pnpm format:check`, `pnpm lint` including styles and browser API checks, and `pnpm typecheck`.
- [x] `pnpm test:parser-package` including the isolated packed consumer.
- [x] `pnpm test:reference` including the approved manifest and checksums.
- [x] `pnpm test` passed all 1,337 tests in 136 files. The registered official archive was available locally.
- [x] All local checklist links resolve. Fixture generator hashes match the register. No browser smoke tests, network downloads or pushes were performed.

The partial and open entries remain the work queue. Prioritise arbitrary-edit provenance and tool paths, independent composite geometry bounds, ambiguous drill contacts and assembly registration.

### Evidence needed for the remaining checks

| Area | Remaining evidence or constraint |
| --- | --- |
| Object and tool provenance | Preserve identifiable associations and carry explicit ownership through edits. Coincident and overlapping assignments still need a way to represent each known contributor. |
| Assembly alignment | Verify relative registration using labelled features and validate orientations against supplied package or placement references. |
| Fabrication intent | Validate declared layer and object roles and report geometric evidence in complete-set checks. |
| Numerical conformance | Existing analytical cases cover representative boundaries and tolerances. Arbitrary composite Boolean sequences and topology near degeneracy need separate error bounds and independent witnesses. |
| Syntax and historical reader coverage | Existing source-located tests cover reported grammar and state cases. Complete coverage requires a clause-by-clause corpus of positive and negative transitions, including surviving historical files. |

### Closed as indeterminable from Gerber artwork alone

The **Technical blocker (closed)** notes beside individual items mark inferences that are outside the remaining work queue. The rest of each item remains in scope.

### Current verification

- The 13 local legacy `reference/samples/*.art` layers all produced geometry in compatibility mode. Diagnostics covered historical format or syntax and accepted arc rounding. This run verified interpretation.
- The final unit run passed 1,436 tests. One simulated stencil rule preview timed out while the production build ran. Both tests in that file passed on an isolated rerun.
- The packed offline parser, type checking, production web build, lint, formatting and approved manifest checks passed.
- Independent SVG and DXF read-back passed, including all six registered DXF analytical references and production DXF round trips in millimetres and inches.
- After adding routed chains and surface registration, workspace type checking and 133 focused tests passed across the netlist, registration, Gerber exporter, project codec, specification examples and local official archive.
- After adding source arc clearance diagnostics, workspace type checking, lint, formatting and 178 focused tests passed. The independent semicircle case distinguishes 999 nm from 1,004 nm clearance in the source radial band.
- After stabilising circular strokes and shallow-arc sampling, all 1,446 unit tests passed in 136 files. The independent near-full regression retains a nominal 60 nm opening after Gerber regeneration. SVG and DXF reference read-back passed.
- After adding default reader recovery and verifying the source precision diagnostics, all 1,459 unit tests passed in 136 files. The offline parser package, approved reference manifest and independent SVG and DXF read-back checks passed.
- After extending copper redundancy diagnostics and verified Gerber replay, all 1,464 unit tests passed in 136 files. Workspace type checking, formatting, lint and approved reference manifest verification passed.
- After verifying exact repeat placement and declared drawing elements in manufacturing layers, all 1,474 unit tests passed in 136 files. Workspace type checking, formatting, lint, approved reference manifest verification and independent SVG and DXF read-back passed.
- After adding labelled profile replica comparison, all 1,480 unit tests passed in 136 files. Workspace type checking, formatting, lint and approved reference manifest verification passed.
- The Gerber Studio import and export entry points exercise both profiles on all 11 files in the local official archive. Strict read-back preserves the source contours after the documented source repairs. A translated macro example preserves its drawing commands and is verified without its stale checksum.
- Edited contours can replace short sampled segments within the remaining numerical budget. Independent bounds cover a square stroke. A 0.5 µm notch and a material-only regeneration of the translated `sample_macro.gbr` still fail the strict clearance check. Source-aware translation preserves the official example.
- The integrated suite passed 1,522 tests in 136 files. A focused 55-case reader run verified the zero-width legacy primitive 2 alias and the modern zero-dimension macros. Formatting, lint, type checking, the packed offline parser, approved references, independent SVG and DXF read-back and the production build passed. Viewer and dialog checks used the simulated DOM.
- After strict UTF-8 validation in loose-file and ZIP import and edge registration for declared castellated bores, the integrated suite passed 1,524 tests in 136 files. Formatting, lint, type checking, the packed offline parser, approved references, independent SVG and DXF read-back and the production build passed.
- After the copper-pour advisory changes, the integrated suite passed 1,527 tests in 136 files. An independent signed-segment comparison verified identical boundaries for all three clearance constructions, including cancellation of retraced edges. Another 48 strict-reader cases verified perpendicular stroke spacing across all quadrants near both metric FS66 limits. Formatting, lint, type checking, the packed offline parser, approved references, independent SVG and DXF read-back and the production build passed.
- After adding a verified macro encoding for rectangular notches, the integrated suite passed 1,536 tests in 136 files. Both profiles retained the 0.751 µm notch through normal import at all four cardinal orientations. Independent checks covered 4,096 parameter perturbations, inch output outside both metric FS66 limits and separated cuts on one side. Formatting, lint, type checking, the packed offline parser, approved references, independent SVG and DXF read-back and the production build passed.
- After adding paste footprint registration, the integrated suite passed 1,538 tests in 136 files and the focused registration suite passed 26 tests with the final tangency handling. Independent strict checks verified rotated footprints. Formatting, lint, type checking, the packed offline parser, approved references, independent SVG and DXF read-back and the production build passed.
- After resolving effective pad copper for surface checks, the integrated suite passed 1,540 tests in 136 files. Nine independent FS66 import cases and five strict annular-pad cases passed. Formatting, lint, type checking, the packed offline parser, approved references, independent SVG and DXF read-back and the production build passed.
- After recording placed block-member provenance and using it for terminal checks, the integrated suite passed 1,543 tests in 136 files. Final netlist coverage passed 18 focused cases. Independent checks exercised normal Gerber import and X2 replay, a pin attached to an intermediate block flash, step-and-repeat and legacy image transforms. Formatting, lint, type checking, the packed offline parser, approved references, independent SVG and DXF read-back and the production build passed.
- After adding castellated electrical contact, the integrated suite passed 1,546 tests in 136 files and the netlist and registration suites passed 49 focused tests. Independent checks used normal Gerber import for separate retained arcs and strict reading for filled-region and mixed profiles. Formatting, lint, type checking, the packed offline parser, approved references, independent SVG and DXF read-back and the production build passed.
- After adding castellation contact at exact transverse junctions and across equivalent subdivisions, the integrated suite passed 1,548 tests in 136 files and the netlist and registration suites passed 51 focused tests. Normal-file import verified nine straight junction cases and eighteen circular variants in both units. Formatting, lint, type checking, the packed offline parser, approved references, independent SVG and DXF read-back and the production build passed.
