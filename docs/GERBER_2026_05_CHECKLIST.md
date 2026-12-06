# Gerber Layer Format 2026.05 feature checklist

Local reference [gerber-layer-format-specification-revision-2026-05_en.pdf](../reference/gerber-layer-format-specification-revision-2026-05_en.pdf), SHA-256 `ac9e9899f573d69e472b2112f1ae879c70f6cd13e17db41a1c885caf69961662`. Chapters 1 and 9–11 provide context, references and history. Chapter 8 is reader compatibility only.

Baseline 540ffdd. Reference is the local Ucamco May 2026 PDF. See docs/SPEC_COVERAGE.md and docs/REFERENCE_FIXTURES.md for inherited coverage. Checkboxes require evidence. Unchecked clauses remain open for exhaustive verification. RS-274-D, XNC and Job are excluded.

## Stage log

- [x] 1. Index specification sections and identify inherited gaps. No product tests for this documentation stage.
- [ ] 2. Carry aperture and object snapshots through edits and project persistence.
- [ ] 3. Verify modern and deprecated syntax and state.
- [ ] 4. Verify geometry and cumulative accuracy.
- [ ] 5. Validate attributes and manufacturing sets.
- [ ] 6. Regenerate and verify X1 and X2.
- [x] Stage 2 pad milestone. Optional anchor snapshots survive subset edits, transforms and project admission. Distinct pin regression passed in project.test.ts. Conflicting coincident candidates are discarded. General split/merge provenance remains open.

- [x] Stage 3 name grammar and TD arity, including structured comments. Rebuilt stale dist with pnpm test:parser-package (passed), then 61 legacy tests passed. Exhaustive transition audit open.

- [x] Stage 4 repeated annulus accuracy fixture registered. 56 region and arc tests passed. General error bounds and degenerate topology audit remain open.

- [x] Stage 5 scope and value warnings plus separate fabrication metadata validator. Interpreter build and six attribute tests passed after fixing duplicate imports. Physical alignment, netlist and component consistency remain open.

- [x] Stage 6 X1/X2 selection for direct and ZIP output. Moved pad project regression verifies identical re-imported contours and distinct pin/net pairs. Typecheck, lint and focused tests passed. General metadata loss warning only.

## Resume points

| Commit | Evidence and next check |
| --- | --- |
| 32bbd20 | Initial index. Reconcile each clause against its prose, tables and examples. |
| c1ae7f0 | tests/unit/project.test.ts. Extend provenance to draws, regions and ambiguous merges. |
| fb5dcb7 | tests/unit/legacy-parser.test.ts. Audit all state transitions. |
| 879b572 | tests/unit/region-integrity.test.ts. Expand independent numerical bounds. |
| 3fa87a2 | tests/unit/attribute-semantics.test.ts. Audit qualifiers and cross-layer constraints. |
| 7d18ba9 | tests/unit/gerber-export.test.ts and project.test.ts. Check regenerated metadata beyond pads. |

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
- [x] Verify .MD5 placement and checksum on interpretation. A stale signature warns and prevents source replay. Ucamco sample_macro.gbr declares 075015E87FCFEF1B0F82B6B1CE7AEF0D, while Python hashlib independently gives 88accc42080c37ea7aeb831d1096012a excluding CR/LF.
- [ ] Audit all standard attribute semantics. Single unedited attributed text layers can replay verified source. Regenerated X2 single layers retain file identity and user fields plus identifiable pad snapshots. Object associations and combined-layer metadata can be lost.
- [x] Legacy G54/G55/G70/G71/G74/G90/G91, M00/M01, AS/IN/IP/IR/LN/MI/OF/SF, modal draws, older FS/SR forms, rectangular holes and sweeps, macro 2/6/22. IPNEG needs finite configured bounds.
- [x] Default chord tolerance 0.25 µm, legacy centreline and beam sampling 0.1 µm each. Source arc admission is independent.
- [x] Reject proper interior line/arc and arc/arc region crossings with bounded spatial queries. Tangencies and coincident arcs need further validation.
- [ ] Verify coincident points, curved self-intersections, touching contours and cumulative image error within +/-0.5 micrometres.
- [x] Bounded import defaults to 40,000 commands, 40,000 expanded exposures and 4,000,000 geometry vertices. Regenerated Ucamco sample_macro requires 31,804 terminated words.
- [ ] Verify all legal state transitions and numerical output against independent references. Enforce resource limits before expansion.


## Feature verification

Each open box requires a positive and negative case where applicable, a source location for diagnostics, an independent image expectation and an export/re-import check. Record test paths and exceptions beside the box. Inherited implementation above does not establish exhaustive conformance. Page references use the printed PDF numbering.


### 2.1 File Structure (p. 11)

- [ ] Header
- [ ] Ordered command stream
- [ ] End marker
- [ ] Single physical image

### 2.2 Apertures (p. 11)

- [ ] Standard apertures
- [ ] Macro apertures
- [ ] Block apertures
- [ ] Local origin

### 2.3 Graphical objects (p. 12)

- [ ] Draw
- [ ] Arc
- [ ] Flash
- [ ] Region
- [ ] Dark union
- [ ] Clear subtraction
- [ ] Transparent aperture holes
- [ ] Draws and Arcs (p. 13)
- [ ] Polarity (p. 14)

### 2.4 Blocks (p. 15)

- [ ] Nested blocks
- [ ] Ordered instantiation

### 2.5 Attributes (p. 15)

- [ ] X1 without attributes
- [ ] X2 image invariance
- [ ] User metadata
- [ ] Reserved namespace

### 2.6 Operations (D01, D02, D03) (p. 16)

- [ ] Move
- [ ] Plot
- [ ] Flash

### 2.7 Graphics State (p. 16)

- [ ] Initial undefined state
- [ ] Current point
- [ ] Current aperture
- [ ] Interpolation
- [ ] Polarity
- [ ] Mirroring
- [ ] Rotation
- [ ] Scale
- [ ] Attribute dictionary

### 2.8 Commands Overview (p. 19)

- [ ] Verify Commands Overview

### 2.9 Processing a Gerber File (p. 20)

- [ ] Verify Processing a Gerber File

### 2.10 Glossary (p. 22)

- [ ] Verify Glossary

### 2.11 Annotated Example Files (p. 25)

- [ ] Verify Annotated Example Files
- [ ] Example: Two Square Boxes (p. 25)
- [ ] Example: Polarities and Apertures (p. 27)

### 2.12 Conformance (p. 31)

- [ ] Writer conformance
- [ ] Reader conformance
- [ ] Compatibility diagnostics

### 3.1 Character Set (p. 32)

- [ ] ASCII commands
- [ ] UTF-8 comments and fields
- [ ] CR/LF
- [ ] Invalid encoding

### 3.2 Formal Grammar (p. 32)

- [ ] PEG precedence
- [ ] Ordered choice
- [ ] Repetition and optional elements

### 3.3 Commands (p. 34)

- [ ] Word terminator
- [ ] Extended delimiters
- [ ] Macro delimiters
- [ ] Case sensitivity
- [ ] Whitespace

### 3.4 Data Types (p. 36)

- [ ] Signed integers
- [ ] Unsigned integers
- [ ] Decimals
- [ ] Coordinate numbers
- [ ] Names
- [ ] Strings
- [ ] Fields
- [ ] Unicode escapes
- [ ] Reserved characters
- [ ] Length and range limits
- [ ] Integers (p. 36)
- [ ] Decimals (p. 36)
- [ ] Strings (p. 36)
- [ ] Fields (p. 37)
- [ ] Names (p. 37)

### 3.5 Grammar of the Gerber Layer Format (p. 38)

- [ ] Complete grammar acceptance
- [ ] Invalid input locations
- [ ] Truncated input
- [ ] Unknown commands

### 3.6 File Extension, MIME Type and UTI (p. 45)

- [ ] .gbr extension
- [ ] MIME registration
- [ ] Uniform type identifier

### 4.1 Comment (G04) (p. 46)

- [ ] G04 text
- [ ] Structured #@! attribute comments

### 4.2 Coordinate Commands (p. 47)

- [ ] FS digit ranges
- [ ] Matching X/Y precision
- [ ] Leading zero omission
- [ ] Absolute coordinates
- [ ] MO millimetres
- [ ] MO inches
- [ ] Header order and uniqueness
- [ ] Unit (MO) (p. 48)
- [ ] Format Specification (FS) (p. 49)

### 4.3 Aperture Definition (AD) (p. 50)

- [ ] D-code range
- [ ] Unique definition
- [ ] Template lookup
- [ ] Modifier count
- [ ] Definition before use
- [ ] AD Command (p. 50)
- [ ] Examples (p. 51)
- [ ] Zero-size Apertures (p. 51)

### 4.4 Standard Aperture Templates (p. 52)

- [ ] C diameter
- [ ] R width and height
- [ ] O obround
- [ ] P vertex count
- [ ] P rotation
- [ ] Optional circular hole
- [ ] Hole containment
- [ ] Zero diameter
- [ ] Overview (p. 52)
- [ ] Circle (p. 52)
- [ ] Rectangle (p. 54)
- [ ] Obround (p. 55)
- [ ] Polygon (p. 56)
- [ ] Transparency of Holes (p. 57)

### 4.5 Aperture Macro (AM) (p. 58)

- [ ] Primitive 0 comment
- [ ] 1 circle
- [ ] 20 vector line
- [ ] 21 centre line
- [ ] 4 closed outline
- [ ] 5 regular polygon
- [ ] 7 thermal
- [ ] Exposure on and off
- [ ] Local subtraction
- [ ] Primitive rotation about origin
- [ ] Variable assignment
- [ ] Undefined variables
- [ ] Parameter binding
- [ ] Unary signs
- [ ] Addition and subtraction
- [ ] Multiplication and division
- [ ] Parentheses and precedence
- [ ] Division by zero
- [ ] Outline vertex limits
- [ ] Primitives (p. 60)
- [ ] Exposure Parameter (p. 70)
- [ ] Rotation Parameter (p. 71)
- [ ] Macro Variables and Expressions (p. 72)
- [ ] Examples (p. 76)

### 4.6 Set Current Aperture (Dnn) (p. 79)

- [ ] Dnn selection
- [ ] Undefined aperture
- [ ] Selection persists

### 4.7 Plot State Commands (G01,G02,G03,G75) (p. 80)

- [ ] G01 linear
- [ ] G02 clockwise
- [ ] G03 anticlockwise
- [ ] G75 multi-quadrant
- [ ] Signed I/J
- [ ] Full circles
- [ ] Rounded endpoint deviation
- [ ] Near-coincident endpoints
- [ ] Linear Plotting (G01) (p. 80)
- [ ] Circular Plotting (G02, G03, G75) (p. 81)

### 4.8 Operations (D01/D02/D03) (p. 86)

- [ ] D01 circular sweep
- [ ] Zero-length draw
- [ ] Wide arc
- [ ] Overlapping arc ends
- [ ] D02 move
- [ ] D03 reference point
- [ ] Omitted X
- [ ] Omitted Y
- [ ] Undefined initial point
- [ ] Non-modal offsets
- [ ] Zero-width artwork
- [ ] Overview (p. 86)
- [ ] Plot (D01) (p. 88)
- [ ] Move (D02) (p. 88)
- [ ] Flash (D03) (p. 89)
- [ ] Example (p. 89)

### 4.9 Aperture Transformations (LP, LM, LR, LS) (p. 90)

- [ ] LPD
- [ ] LPC
- [ ] LMN
- [ ] LMX
- [ ] LMY
- [ ] LMXY
- [ ] LR angle
- [ ] LS positive factor
- [ ] Transform order
- [ ] State replacement
- [ ] Block polarity inversion
- [ ] Overview (p. 90)
- [ ] Load Polarity (LP) (p. 92)
- [ ] Load Mirroring (LM) (p. 92)
- [ ] Load Rotation (LR) (p. 92)
- [ ] Load Scaling (LS) (p. 93)
- [ ] Example (p. 93)

### 4.10 Region Statement (G36/G37) (p. 96)

- [ ] G36 start
- [ ] G37 end
- [ ] D02 contour break
- [ ] Linear edges
- [ ] Circular edges
- [ ] Closure
- [ ] Multiple contours
- [ ] Cut-ins
- [ ] Islands
- [ ] Orientation independence
- [ ] Coincident edges
- [ ] Self-intersection
- [ ] Tangency
- [ ] Touching contours
- [ ] Forbidden commands
- [ ] Region attribute snapshots
- [ ] Region Overview (p. 96)
- [ ] Region Statement Syntax (p. 96)
- [ ] Valid Contours (p. 98)
- [ ] Examples (p. 100)
- [ ] Copper Pours, Power and Ground Planes (p. 117)

### 4.11 Block Aperture (AB) (p. 120)

- [ ] ABD definition
- [ ] AB close
- [ ] Nested definitions
- [ ] Definition scope
- [ ] State on entry and exit
- [ ] Flash placement
- [ ] Clear operands
- [ ] Transformed blocks
- [ ] Prohibited SR nesting
- [ ] Overview of block apertures (p. 120)
- [ ] AB Statement Syntax (p. 120)
- [ ] Usage of Block Apertures (p. 123)
- [ ] Example (p. 124)

### 4.12 Step and Repeat (SR) (p. 126)

- [ ] X and Y counts
- [ ] I and J spacing
- [ ] Repeat order
- [ ] Overlapping repeats
- [ ] Clear objects
- [ ] AB within repeat
- [ ] SR close
- [ ] State after repeat
- [ ] Expansion budgets

### 4.13 End-of-file (M02) (p. 130)

- [ ] Missing M02
- [ ] Trailing commands
- [ ] Unclosed constructs

### 4.14 Numerical Accuracy (p. 131)

- [ ] Input precision
- [ ] Arc admission
- [ ] Coincident points
- [ ] Chord error
- [ ] Cumulative transforms
- [ ] Boolean topology
- [ ] Output quantisation
- [ ] Physical bounds
- [ ] Visualization (p. 131)
- [ ] Image Processing (p. 131)

### 5.1 Attributes Overview (p. 133)

- [ ] User-defined names
- [ ] Cross-domain uniqueness
- [ ] Empty fields
- [ ] Escaped delimiters
- [ ] Dictionary lifetime
- [ ] Comment attributes (p. 135)

### 5.2 File Attributes (TF) (p. 136)

- [ ] Immutable TF
- [ ] File-wide scope

### 5.3 Aperture Attributes (TA) (p. 136)

- [ ] TA at AD
- [ ] TA at AB
- [ ] TA on regions
- [ ] Redefinition
- [ ] Aperture Attributes on Regions (p. 137)

### 5.4 Object Attributes (TO) (p. 137)

- [ ] TO snapshots
- [ ] Redefinition
- [ ] Block propagation
- [ ] Repeat propagation

### 5.5 Delete Attribute (TD) (p. 138)

- [ ] Named TD
- [ ] Complete TD
- [ ] TF survives deletion
- [ ] Undefined name

### 5.6 Standard Attributes (p. 139)

- [ ] .Part
- [ ] .FileFunction
- [ ] .FilePolarity
- [ ] .SameCoordinates
- [ ] .CreationDate
- [ ] .GenerationSoftware
- [ ] .ProjectId
- [ ] .MD5
- [ ] .AperFunction
- [ ] .DrillTolerance
- [ ] .FlashText
- [ ] .N
- [ ] .P
- [ ] .C
- [ ] .CRot
- [ ] .CMfr
- [ ] .CMPN
- [ ] .CVal
- [ ] .CMnt
- [ ] .CFtp
- [ ] .CPgN
- [ ] .CPgD
- [ ] .CHgt
- [ ] .CLbN
- [ ] .CLbD
- [ ] .CSup
- [ ] MD5 prefix and newline handling
- [ ] MD5 placement
- [ ] MD5 mismatch
- [ ] Stale checksum removal
- [ ] .FileFunction Copper and permitted qualifiers
- [ ] .FileFunction Plated and permitted qualifiers
- [ ] .FileFunction NonPlated and permitted qualifiers
- [ ] .FileFunction Profile and permitted qualifiers
- [ ] .FileFunction Soldermask and permitted qualifiers
- [ ] .FileFunction Legend and permitted qualifiers
- [ ] .FileFunction Component and permitted qualifiers
- [ ] .FileFunction Paste and permitted qualifiers
- [ ] .FileFunction Carbonmask and permitted qualifiers
- [ ] .FileFunction Goldmask and permitted qualifiers
- [ ] .FileFunction Peelablemask and permitted qualifiers
- [ ] .FileFunction Silvermask and permitted qualifiers
- [ ] .FileFunction Tinmask and permitted qualifiers
- [ ] .FileFunction Depthrout and permitted qualifiers
- [ ] .FileFunction Vcut and permitted qualifiers
- [ ] .FileFunction Viafill and permitted qualifiers
- [ ] .FileFunction Pads and permitted qualifiers
- [ ] .FileFunction Glue and permitted qualifiers
- [ ] .FileFunction Heatsinkmask and permitted qualifiers
- [ ] .FileFunction Other and permitted qualifiers
- [ ] .FileFunction Drillmap and permitted qualifiers
- [ ] .FileFunction FabricationDrawing and permitted qualifiers
- [ ] .FileFunction Vcutmap and permitted qualifiers
- [ ] .FileFunction AssemblyDrawing and permitted qualifiers
- [ ] .FileFunction ArrayDrawing and permitted qualifiers
- [ ] .FileFunction OtherDrawing and permitted qualifiers
- [ ] .AperFunction ViaDrill and permitted qualifiers
- [ ] .AperFunction BackDrill and permitted qualifiers
- [ ] .AperFunction ComponentDrill and permitted qualifiers
- [ ] .AperFunction MechanicalDrill and permitted qualifiers
- [ ] .AperFunction OtherDrill and permitted qualifiers
- [ ] .AperFunction ComponentPad and permitted qualifiers
- [ ] .AperFunction SMDPad and permitted qualifiers
- [ ] .AperFunction BGAPad and permitted qualifiers
- [ ] .AperFunction ConnectorPad and permitted qualifiers
- [ ] .AperFunction HeatsinkPad and permitted qualifiers
- [ ] .AperFunction ViaPad and permitted qualifiers
- [ ] .AperFunction TestPad and permitted qualifiers
- [ ] .AperFunction CastellatedPad and permitted qualifiers
- [ ] .AperFunction FiducialPad and permitted qualifiers
- [ ] .AperFunction ThermalReliefPad and permitted qualifiers
- [ ] .AperFunction OtherPad and permitted qualifiers
- [ ] .AperFunction AntiPad and permitted qualifiers
- [ ] .AperFunction Conductor and permitted qualifiers
- [ ] .AperFunction EtchedComponent and permitted qualifiers
- [ ] .AperFunction NonConductor and permitted qualifiers
- [ ] .AperFunction CopperBalancing and permitted qualifiers
- [ ] .AperFunction Border and permitted qualifiers
- [ ] .AperFunction OtherCopper and permitted qualifiers
- [ ] .AperFunction ComponentMain and permitted qualifiers
- [ ] .AperFunction ComponentOutline and permitted qualifiers
- [ ] .AperFunction ComponentPin and permitted qualifiers
- [ ] .AperFunction Profile and permitted qualifiers
- [ ] .AperFunction NonMaterial and permitted qualifiers
- [ ] .AperFunction Material and permitted qualifiers
- [ ] .AperFunction WasherPad and permitted qualifiers
- [ ] .AperFunction CastellatedDrill and permitted qualifiers
- [ ] .AperFunction Other and permitted qualifiers
- [ ] Overview (p. 139)
- [ ] .Part (p. 141)
- [ ] .FileFunction (p. 142)
- [ ] .FilePolarity (p. 147)
- [ ] .SameCoordinates (p. 148)
- [ ] .CreationDate (p. 148)
- [ ] .GenerationSoftware (p. 149)
- [ ] .ProjectId (p. 149)
- [ ] .MD5 (p. 150)
- [ ] .AperFunction (p. 151)
- [ ] .DrillTolerance (p. 160)
- [ ] .FlashText (p. 160)
- [ ] .N (Net) (p. 162)
- [ ] .P (Pin) (p. 164)
- [ ] .C (Component Refdes) (p. 165)
- [ ] . Cxxx (Component Characteristics) (p. 166)

### 5.7 Text in the Image (p. 168)

- [ ] Barcode
- [ ] Character text
- [ ] Mirrored text
- [ ] Font and size
- [ ] Comments

### 5.8 Examples (p. 169)

- [ ] Verify Examples

### 6.1 Structure (p. 171)

- [ ] Layer stack
- [ ] Fabrication set completeness

### 6.2 Mandatory Attributes (p. 171)

- [ ] FileFunction
- [ ] FilePolarity
- [ ] SameCoordinates

### 6.3 Alignment (p. 171)

- [ ] Shared origin
- [ ] Top view
- [ ] No mirroring
- [ ] Unit scale
- [ ] Mixed-unit registration

### 6.4 Pads (p. 171)

- [ ] Flash pads
- [ ] Embedded pads
- [ ] Pad function
- [ ] Reference points

### 6.5 The Profile (p. 171)

- [ ] Closed profile
- [ ] Cutouts
- [ ] Plated edges
- [ ] Profile centreline

### 6.6 Drill/rout files (p. 172)

- [ ] Finished diameter
- [ ] Plating
- [ ] Layer span
- [ ] Through holes
- [ ] Blind holes
- [ ] Buried holes
- [ ] Slots
- [ ] Routed paths
- [ ] Back drilling
- [ ] Tool tolerances
- [ ] Via protection
- [ ] Backdrilling (p. 172)
- [ ] Example Drill File (p. 173)

### 6.7 Drawings and Data (p. 176)

- [ ] Separate drawings from physical data

### 6.8 The CAD Netlist (p. 177)

- [ ] Net names
- [ ] Multiple nets
- [ ] No-connect
- [ ] Pin mapping
- [ ] Component references
- [ ] Connectivity consistency
- [ ] Benefits of Including the CAD Netlist (p. 177)
- [ ] IP Considerations (p. 178)

### 6.9 Component Data (p. 179)

- [ ] Top and bottom component layers
- [ ] Main flash
- [ ] Outline types
- [ ] Pin one
- [ ] Other pins
- [ ] Mandatory pin identifiers
- [ ] Component characteristics
- [ ] Rotation convention
- [ ] Mount type
- [ ] Supplier pairs
- [ ] Assembly set consistency
- [ ] Overview (p. 179)
- [ ] Assembly Data Set (p. 179)
- [ ] Annotated Example Component Layer (p. 180)

### 7.1 Errors (p. 182)

- [ ] Missing definitions
- [ ] Invalid arcs
- [ ] Invalid contours
- [ ] Misalignment
- [ ] Incomplete files
- [ ] Ambiguous commands

### 7.2 Bad Practices (p. 184)

- [ ] Painted pads
- [ ] Painted fills
- [ ] Redundant objects
- [ ] Poor precision
- [ ] Mixed drawing and manufacturing data

### 8.1 Deprecated Commands (p. 186)

- [ ] G54
- [ ] G55
- [ ] G70
- [ ] G71
- [ ] G74 centre disambiguation
- [ ] G90
- [ ] G91
- [ ] M00
- [ ] M01
- [ ] AS
- [ ] IN
- [ ] IPPOS
- [ ] IPNEG finite bounds
- [ ] IR
- [ ] LN
- [ ] MI
- [ ] OF
- [ ] SF
- [ ] Image transform order
- [ ] Overview (p. 186)
- [ ] Axis Select (AS) (p. 188)
- [ ] Image Name (IN) (p. 189)
- [ ] Image Polarity (IP) (p. 190)
- [ ] Image Rotation (IR) (p. 191)
- [ ] Load Name (LN) (p. 192)
- [ ] Mirror Image (MI) (p. 193)
- [ ] Offset (OF) (p. 194)
- [ ] Scale Factor (SF) (p. 195)
- [ ] Single-quadrant arc mode (G74) (p. 196)

### 8.2 Deprecated Command Options (p. 200)

- [ ] Trailing zero omission
- [ ] Incremental FS
- [ ] Historical precision
- [ ] Rectangular holes
- [ ] Rectangular linear sweeps
- [ ] Rectangular arc sweeps
- [ ] Primitive 2
- [ ] Primitive 6
- [ ] Primitive 22
- [ ] Format Specification (FS) Options (p. 200)
- [ ] Rectangular Hole in Standard Apertures (p. 201)
- [ ] Draws and Arcs with Rectangular Apertures (p. 202)
- [ ] Macro Primitive Code 2, Vector Line (p. 203)
- [ ] Macro Primitive Code 22, Lower Left Line (p. 203)
- [ ] Macro Primitive Code 6, Moiré (p. 204)

### 8.3 Deprecated Syntax Variations (p. 206)

- [ ] Combined interpolation and operation
- [ ] Modal D01
- [ ] Leading zeros in command codes
- [ ] Implicit SR close
- [ ] SR restart
- [ ] Identity SR
- [ ] Combining G01/G02/G03 and D01 in a single command. (p. 206)
- [ ] Coordinate Data without Operation Code (p. 206)
- [ ] Style Variations in Command Codes (p. 206)
- [ ] Deprecated usage of SR (p. 207)

### 8.4 Deprecated Attribute Values (p. 207)

- [ ] Drawing
- [ ] CutOut
- [ ] Slot
- [ ] Cavity
- [ ] Historical mount type Fiducial

### 8.5 Standard Gerber (RS-274-D) (p. 208)

- [ ] Identify unsupported external aperture tables

## Follow-up verification

- [x] Fabrication metadata findings available separately in layer diagnostics. Added stack side, component and drill span checks and four missing function values. First full suite passed 1191/1192. The snapshot test used reserved .Net for a custom name. Changed it to Net. Advanced and attribute suites passed, as did typecheck.

- [x] Intact attributed non-flash contours now carry source locations into inspection and regenerate path regions with TA and TO. Translation regression initially exposed a flash-only fast path. Both region and moved-pad regressions passed after correction. Split or overlapping operands remain ambiguous.

- [x] Modern grammar follow-up. Reserved macro and open block names, FS axis equality, plot state, explicit arc offsets, region commands, zero-width metadata, padded repeats and folded fields. Both writers separate G and D commands. Grammar takes precedence over the inconsistent arc example on p. 87. Packed parser passed. Updated strict arc test while retaining historical lexeme assertions, then 84 parser tests passed. Added repeat metadata preflight for invisible objects.

- [x] Correct embedded component support. Complete-set checks are opt-in and include the separate profile. Added object marker, terminal, plating, header, GUID, calendar, tolerance, multi-net and N/C handling. Typecheck, lint and 24 semantic/inspection tests passed. Electrical continuity and outline chain geometry still need independent verification.

- [x] Geometry follow-up. Reject interior tangencies and coincident curved overlaps. Full arcs allowed alone or terminating cut-ins (§4.10.3 pp. 98–99). Preflight cumulative repeat exposures before metadata to retain precise diagnostics. 122 focused tests and typecheck passed.

- [x] Verify replay against full operations and current grammar. X1 strips native and comment attributes by source spans, preserving coincident operands. Byte replay, reserved JavaScript property names and edited pad cases passed. Suppress redundant LP/tool changes and bound legacy hole searches. Transferred spans cannot be trusted against another layer.
