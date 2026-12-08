# Independently verified reference fixtures

## BeagleBone Black NC drill — 2026-12-08

Codex checked the supplied Cadence Allegro drill and companion settings before implementing import. The drill SHA-256 is `d72d5b0aec7e91db9f95ed83e36bdfcf35a0210d0b10c9280351b59e7a25a8ca`, and `nc_param.txt` SHA-256 is `2e5daa7fa723d02a2a6039acb2911375dea3a4795f5e9a983649527d1863e2e3`. The settings specify absolute 2:5 inch coordinates with both zero suppressions off, which agrees with the matching copper film's 2:5 inch declaration.

An independent Python decimal calculation applied 0.000254 mm per coordinate step, accumulated each signed repeat increment and checked all pairwise squared centre distances against the squared sums of radii. It found 991 separate bores, with tool counts of 29, 801, 30, 97, 26, 2, 4 and 2. The outer bounds including tool radii are (1.803400, 1.460500)–(83.258660, 53.149500) mm. The first bore is centred at (32.345122, 42.910252) mm with radius 0.0762 mm. A five-hit X repeat starting at (42.545, 7.62) mm reaches (55.245, 7.62) mm in 2.54 mm steps, with radius 0.508 mm. Regression checks allow 10⁻⁹ mm for the analytic geometry.

## BeagleBone Black sample vector round trips — 2026-12-08

The [sample suite](../tests/unit/large-vector-roundtrip.test.ts) uses the workspace's resolved Gerber layers as interchange baselines. Codex checked the measurements across the 13 films. The measurements use UTF-8 output bytes, expanded model-space DXF group 10 records, HATCH boundary vertices excluding elevation and the count of values and containers visited in canonical project geometry JSON. The shared budgets are twice the largest observed requirement, rounded up to two significant figures. The HATCH boundary limit reserves one record for elevation within the rounded DXF coordinate budget.

| Stage | Limiting sample and mode | Measured requirement | New limit |
| --- | --- | ---: | ---: |
| DXF read and write | `fab.art`, outlines | 19,475,151 bytes | 39,000,000 bytes |
| DXF read and write | `fab.art`, filled HATCH | 566,995 coordinate records | 1,200,000 coordinate records |
| HATCH boundary read and write | `fab.art`, filled HATCH | 566,994 vertices | 1,199,999 vertices |
| Standalone board SVG import, export validation and project source member | `fab.art`, SVG outlines | 29,517,272 bytes | 60,000,000 bytes |
| Project canonical geometry save and open | `fab.art`, SVG artwork | 2,305,448 JSON nodes | 4,700,000 JSON nodes |

The fabrication sample SHA-256 is `18ab88c294e25ea96e1e4f312a35767b6e5359ed7d7139c1019628a41954ed43`. The bottom silkscreen sample SHA-256 is `047952788ebad03c91591d4c946d308f6066d5ce5f3b034f4633a30f8ab768b3`. Its resolved contours share a horizontal span at Y = 32.8422 mm from X = 41.55694 to 41.64330 mm and a vertical span at X = 49.3522 mm from Y = 36.334104 to 36.334192 mm. Direct coordinate comparison gives shared lengths of 0.08636 mm and 0.000088 mm. The paired bounds lie on opposite sides of the respective separating axes, so their interiors do not overlap. Reopening marked board DXF material retains these separate contours and their original analytic edges.

## BeagleBone Black top copper interchange — 2026-12-08

Codex checked [the BeagleBone Black sample](../samples/lyr1.art), SHA-256 `804513997da3ee899293669e826062d3dac4892bacba9756cdc14129d0258e59`. The imported Gerber provides the round-trip baseline of `(-34.884646, -48.4505)–(121.115582, 58.42)` mm, 1,929.933971244527 mm², 1,600 components and 211 holes. The [production-path regression](../tests/unit/large-vector-roundtrip.test.ts) compares exact DXF boundary endpoints, bulges and material parity, with circles represented by two semicircles in filled mode. It checks area to 5 × 10⁻¹⁰ mm². Both SVG modes restore the exact contours and parent indices from the Gerber baseline. This checks format interchange against the resolved source geometry.

## Dense DXF reopening — 2026-12-07

Codex authored and checked the analytic input in [the DXF regression](../tests/unit/dxf.test.ts). The 2,001 circles have radius 1 mm and centres `(3i, 0)` mm for `i = 0…2000`. The 1 mm gaps establish 2,001 separate components and no holes. Exact bounds are `(-1, -1)–(6001, 1)` mm and the area is `2001π mm²`, checked to 5 × 10⁻⁸ mm². SHA-256 of the compact UTF-8 JSON array of circle definitions is `9255116994a6e08281cddd856ed75581f4c53bd9f3673abeabd9980a0ea47995`. The outline and solid hatch exports are both checked against these expectations.

## SVG vector normalisation — 2026-12-07

Codex authored and reviewed [css-stroke-clip.svg](../tests/fixtures/svg-interchange/css-stroke-clip.svg). LF SHA-256 `ccbf1fe7f64e755d1b91dcfcd094d4510412258da58f798d239e9233502e26b3`. A 4 mm horizontal segment at (3, −3) mm with a 2 mm square-capped stroke covers X 2–8 mm and Y −4 to −2 mm. A clipping rectangle restricts X to 2–6 mm and leaves the Y interval unchanged. The result has area 8 mm². Acceptance tolerances are 5 × 10⁻⁶ mm and 5 × 10⁻⁶ mm² for this fixture.

The inline regressions additionally derive 6 mm² and 4 mm² for two overlapping squares under nonzero and evenodd fill, 4.5 mm² for a self-crossing path, and 4 mm² for two 2 × 1 mm dashes. The nested symbol uses a 5 mm square with four 1 mm-radius corners, giving 21 + π mm² before curve approximation. Round-trip comparisons check exact canonical bounds and preservation of both overlapping layers.

For the text check, Codex read the bundled DejaVu Sans 2.37 TrueType `head`, `cmap`, `loca` and `glyf` tables independently of usvg. At 4 mm per em and baseline (2, −7) mm, the `H` bounds follow from X 201–1339 and Y 0–1493 font units at 2048 units per em. The `O` has an outer contour and one counter. A 4 mm inherited font size gives 32 mm² for a 2 em × 1 em rectangle. The regressions use 5 × 10⁻⁶ mm for the straight-edge glyph coordinates and 5 × 10⁻⁶ mm² for the rectangle area.

The [regular face](../apps/web/artwork/svg-fonts/DejaVuSans.ttf) has SHA-256 `7da195a74c55bef988d0d48f9508bd5d849425c1770dba5d7bfc6ce9ed848954`. The text-on-path regression allows 0.05 mm for position along its straight baseline and verifies that the approximation diagnostic survives import.

The dense SVG regression takes 190,000 collinear 0.0001 mm steps along one side of a rectangle and expects 19 × 2 mm bounds and 38 mm² of material. The subdivided side exercises the import budget while the analytical rectangle defines its physical result.

## Annotated supplier DXF — 2026-12-07

Codex authored [annotated-mm.dxf](../tests/fixtures/dxf-supplier/annotated-mm.dxf) in ezdxf 1.4.3 and reopened the ASCII AC1027 drawing with a clean audit. LF SHA-256 `391a446409b449cdc105a234101d7909d614d3866ecfc8ef1fa30774b443036c`. Elementary circle, affine, and trapezoid calculations give the following expectations. Use 10⁻⁹ mm for analytic coordinates and 10⁻⁹ mm² for analytic areas.

| Source | Independent result |
| --- | --- |
| Board legacy polyline `35` | A positive unit bulge from (10, −6) to (14, −6) mm followed by the closing chord encloses the lower half of a radius 2 mm circle. Bounds (10, −8)–(14, −6) mm and area 2π mm². |
| Stencil legacy polyline `39` | An open 4 mm straight span widens from 2 to 4 mm. Its four corners are (20, −7), (20, −5), (24, −4), (24, −8) mm and its area is 12 mm². ezdxf TraceBuilder confirms the same footprint. |
| Array insert `42` | Base point (1, 1) mm, scale (−2, 3), rotation 90° and unscaled column offset (0, 8) mm yield lines (30, 5)–(24, 3) and (30, 13)–(24, 11) mm. The reflected quarter arcs become elliptical arcs centred at (30, 3) and (30, 11) mm, with endpoints (30, 1) and (27, 3), and the same endpoints translated by (0, 8) mm. ezdxf virtual inserts confirm both instances. The lines inherit Board and the arcs retain Cut. |
| Marks circle `44` | The OCS basis for extrusion (0, 0, −1) maps the source centre (−45, 2) to world (45, 2) mm. The radius remains 1 mm. ezdxf OCS conversion confirms the centre. |
| Cut ellipse `45` and rational spline `46` | The ellipse bounds (46, 3)–(54, 7) mm with area 8π mm². The spline is a radius 2 mm quarter circle about (60, 0) mm with endpoints (62, 0) and (60, 2) mm and midpoint (60 + √2, √2) mm, confirmed by ezdxf spline evaluation. |
| Review entities | Point `47`, text `48`, dimension `49` and ANSI31 hatch `5F` describe reference features. Circle `5D` is tilted by 45° and line `5E` is at world Z = 1 mm. Both belong to Reject. |

The [centimetre drawing](../tests/fixtures/dxf-supplier/units-cm.dxf) uses `$INSUNITS=5`. A centre of (2.5, −1.2) cm and radius of 0.3 cm convert to (25, −12) mm and 3 mm, with bounds (22, −15)–(28, −9) mm and area 9π mm². ezdxf 1.4.3 independently reopened and audited the file and confirmed the bounds. LF SHA-256 `2c00e32a8338196e58802e46a5af60fd730f36011bfc767a501609bd59619b8b`.

For the supplier circle `44`, a 0.05 mm drawn outline has radii 0.975 and 1.025 mm, one hole and area 0.1π mm². That cross-check distinguishes an independent closed cut path from a filled disc.

The [affine polyline drawing](../tests/fixtures/dxf-supplier/affine-polyline-mm.dxf) uses block scales (2, 3). The 2 mm-radius lower half-disc becomes a half-ellipse with bounds (100, 14)–(108, 20) mm and area 12π mm². The tapered strip becomes a trapezoid with corners (10, −8), (10, −2), (18, −11), (18, 1) mm and area 72 mm². Codex verified the affine coordinates and area scaling independently and cross-checked the insert transforms and strip with ezdxf 1.4.3 and TraceBuilder. LF SHA-256 `346cd9e4f7e6dc87ec8bc4c524833c607401b5ed683daebc95497912bcc57212`.

## Solid DXF hatch import — 2026-12-07

Codex authored and reviewed these ASCII AC1027 fixtures using ezdxf 1.4.3, independently of the production importer and exporter. Reopening both drawings with ezdxf confirmed clean audits, layer assignments, closed paths, signed bulges and physical bounds. Rectangle and circle formulae establish the expected geometry.

- `Stencil` bounds (20, −10)–(40, 6) mm. A 20 × 16 mm rectangle surrounds a radius 5 mm hole and a radius 2 mm island, both centred at (29, −2) mm. The area is 320 − 21π mm², with one hole and two material components. The child-first boundary order and common positive winding exercise parity independently of traversal order.
- `Marks` is a separate radius 0.5 mm hatch centred at (32.5, −2) mm, inside the first hatch's void. Selecting both layers yields 320 − 20.75π mm², one hole and three components.
- Physical read-back tolerances are 10⁻⁹ mm for independent fixture coordinates and 10⁻⁹ mm² for analytic areas. Generated Gerber round trips use 10⁻⁶ mm for bounds and 10⁻⁵ mm² for area to allow for the 1 nm coordinate grid.
- The synthetic linework check uses a radius 2 mm arc from (22, −4) to (24, −2) mm, counterclockwise about (22, −2) mm on `Cut`, and a horizontal line from (20, −2) to (23, −2) mm on `Guide`. Cardinal-point arithmetic gives bounds (20, −4)–(24, −2) mm. Both export units use the 10⁻⁹ mm coordinate tolerance.

| Fixture | LF SHA-256 |
| --- | --- |
| [Millimetres](../tests/fixtures/dxf-hatch/nested-mm.dxf) | `d239cb6aaa7304a10a4dcaa6ee003104c63d92da65b682724b1c7c540baf40b4` |
| [Inches](../tests/fixtures/dxf-hatch/nested-in.dxf) | `21beb286bb9f252d11634c155b65ace461184530c525f852b2eff99386289e3b` |

The negative-extrusion regression changes the two millimetre hatches' OCS normals to (0, 0, −1). The DXF arbitrary-axis basis reflects X. ezdxf 1.4.3 independently confirmed the resulting bounds (−40, −10)–(−20, 6) mm and the hole centre (−29, −2) mm. Both areas and the hole and island counts carry over unchanged.

## Gerber 2026.05 acceptance regressions — 2026-12-06

Codex derived these cases from the local specification and cross-checked the coordinate and arc arithmetic using Python fractions. Test generators hold the source strings and check the results through the normal importer, the interpreter and regenerated output as applicable. Existing approved fixture hashes are intact.

| Clause and case | Independent expected result |
| --- | --- |
| §§4.2, 4.14.2 [FS66 words](../tests/unit/gerber-export.test.ts) | The 12-digit maximum is 999,999.999999 in source units, or 25,399,999.9999746 mm when expressed in inches. A one-unit circle or 1 × 2-unit rectangle has area π/4 or 2 source units squared, with bounds at the exact flash centre ± half the aperture dimension. The permitted boundary error in these tests is 0.5 µm. |
| §4.5 [Zero-area primitives](../tests/unit/vertical-slice.test.ts) | A 4 × 2 mm rectangle at (10, 20) bounds (8, 19)–(12, 21) and has area 8 mm², one component and no holes. A zero-width, zero-height or zero-diameter operand contributes the empty area under either exposure. |
| §4.7.2.2 [Arc band](../tests/unit/arc-compatibility.test.ts) | The start and end are (4, 0) and (0, 4.006) about nominal centre (0, 0). The projection onto the endpoint bisector is approximately (−0.002997750003, 0.003002246628) mm. Interior radial probes stay between 4 and 4.006 mm. A centre near the extended line outside (4, 0)–(5, 0.000001) is rejected. |
| §§4.3, 4.14.1 [Zero-size frame](../tests/unit/vertical-slice.test.ts) | The fixture's C,0 flash, open lines and closed frame contribute no material. The only material is a 2 mm circle at (10, 10), area π mm². The fixture [source](../tests/fixtures/gerber/preview-zero-width-frame.gbr) SHA-256 is `0fe422d7ca29e4008de13c7364ba4637c299455fe0cae3c64e1e79853f14fdf6`. |
| §4.14.2 [Signed perturbations](../tests/unit/gerber-accuracy.test.ts) | Operand dimensions before perturbation give 8 × 6 − 4 × 2 + 2 × 1 = 42 source units squared. Perturbed integer-coordinate extents define the new exact box areas. The displacements are 500 nm on the metric grid and 482.6 nm on the inch grid. Reuse of coordinate words preserves the exact shared union edge. The result has a hole and restored island for every translation and perturbation. Each boundary stays within 0.5 µm of its independently calculated position. |
| §4.14.2 [Narrow regenerated notch](../tests/unit/gerber-export.test.ts) | A 4 × 4 mm square with a 3 mm long and 0.5 µm-wide notch has area 15.9985 mm² and one connected component. The two non-joining notch boundaries are only 0.5 µm apart. The layer writer rejects that contour during strict read-back. |
| §4.14.2 [Regenerated sampled stroke](../tests/unit/gerber-export.test.ts) | A 5 × 5 mm square path swept with a 5 µm-radius tool produces one component with one 4.99 × 4.99 mm hole. The external boundary is at distance 5 µm from the square. After editing discards source operands, regenerated edge probes stay within 0.5 µm and the area difference fits the perimeter times the same tolerance. |
| §§6.3, 6.5, 6.9 [Registration](../tests/unit/registration.test.ts) | The pin triangle distinguishes translation, 90° rotation, reflection and a factor-two relative scale. A 6 × 4 mm outline with a 0.5 mm-radius central cutout has two boundaries, while a later covering dark region removes the earlier clear boundary. Centred 0.4 mm and 1.2 mm radius openings are respectively inside and outside the perimeters of a 2 × 1 mm obround and 45° rotated rectangle. |
| §6.8 [Block terminal](../tests/unit/netlist.test.ts) | The 0.2 mm bore rim has 0.05 mm clearance from the inner edge and 0.3 mm from the outer edge of the nested block's annulus. It contacts both copper layers. A different assigned net makes the same geometry a short. |
| §6.9 [Partial copper set](../tests/unit/attribute-semantics.test.ts) | The outer indices 1 and 4 establish the through-span. Missing L2 and L3 are permitted for assembly and diagnosed for fabrication. L5 is outside the stack in both modes. |
| §8.2 [Rectangular sweep](../tests/unit/legacy-geometry.test.ts) | A fixed 2 × 1 mm rectangle swept around a 100 mm upper semicircle bounds (−101, −0.5)–(101, 100.5) mm and yields a solid connected strip. The second-derivative chord bound requires 1,111 samples at 0.1 µm, so a 998-segment budget must fail. |

## Labelled profile replicas — 2026-12-06

Codex used exact fractions and analytic rectangle and circle boundaries for the [registration fixtures](../tests/unit/registration.test.ts). The board measures 6 × 4 mm and its 0.5 mm radius cutout is centred at (3, 2) mm. Splitting the top edge and the full circle into separate tool moves preserves both boundaries. For circles of equal radius, the maximum boundary displacement equals the centre offset. The 0.4 µm offset is within the 1 µm comparison tolerance, the 2 µm offset exceeds it, and the exact 1 µm case is inconclusive within the numerical margin. The notched outline has identical outer bounds but a point at (4, 3) mm lies 1 mm from the nearest board edge. The labelled region replica has a 2 × 1 mm clear cutout, leaving 22 mm² after composing its labelled regions. An unrelated 0.4 mm diameter flash in the cutout has its nearest edge 0.3 mm from the cutout wall. The repeated rectangular replica has X bounds [0, 6] and [8, 14] mm, with a 2 mm gap.

| Synthetic source | UTF-8 SHA-256 |
| --- | --- |
| Reference tool profile | `cd9510b43ba4b005cb562db38cd0ca1ca0e2bbb43be09fd6b391f605451fadb6` |
| Coincident split-edge mask replica | `046359f60599bfe341793cf7cc492e42cf427b1fd16d14217b46362ff7a958f2` |
| Mask replica with 2 µm cutout offset | `8f5b96d8b8ba23d5a408ed74a8c5689974cd2547812ad1654a46652faf62d896` |
| Notched outline with equal outer bounds | `736da1f4b85d0e3b905181cea96069fb73cb9dc4eddf844ec810c576961268b6` |
| Labelled region replica | `c71e9f3f0c44e3192a5d6184ec48107233fc9ce6aafda72636814761c2f4162e` |
| Repeated rectangular replica | `c9d047c426d58287f7cf5e294254946a12d5a74b09e350947ee36031f95c866f` |

## Copper object redundancy — 2026-12-06

Codex used exact fractions and circle/rectangle area formulae to check the nominal material in the [redundancy fixtures](../tests/unit/attribute-semantics.test.ts). Coincident flashes at the origin give a 1 mm disc of area π/4 mm² even after a 0.5 mm tool is enlarged. The reversed straight sweep extends the 2 mm path by the 0.5 mm tool width and produces 5/8 mm². Two disjoint 1 mm radius quarter arcs with a 0.2 mm tool each give a total area of 11π/50 mm². Repeating a solid two-disc block gives π/2 mm². When a fill intervenes between two mixed-polarity blocks, the final block clears the 0.5 mm bore again and leaves 3π/16 mm². The tests check rectangular area exactly and circular areas within 10⁻¹² mm². Expected diagnostic spans identify the subsequent equivalent operations, with distinct attribute values and tool definitions providing controls.

| Synthetic source | UTF-8 SHA-256 |
| --- | --- |
| Re-entered flash attributes | `9242a2d27b83d418e948acad0f6244516f4266e4b8c9292ea6c322ac225c52ef` |
| Reassigned flash aperture | `0b7cc59713fe9664dbe659de265b5f8aa1f3585a8ee245086664917a0b50adce` |
| Repeated and reversed quarter arcs | `0f155eb87217a18baca6c108508f1fb142e6380995416b5eb25eae967d66eea4` |
| Reversed rectangular sweep | `ee3083e50499464c8ef85340210bc1c6ce69df51b6dfe4ba316eff89c7e5e3b1` |
| Repeated solid block | `d04048c172e5a2b21c0031b78eb8ef5e294c3e9154b26514922d3bf4b4213bfb` |
| Mixed block with intervening fill | `0cbb9bc95905a81465bde2d75400085584e25a54effd60934390418bb38fe69c` |

The fractional-repeat fixture uses a 0.1 mm diameter tool at X = 0.1 mm with a 0.2 mm pitch, followed by a direct flash at X = 0.3 mm. Exact fractions give two disjoint discs with X bounds 0.05 to 0.35 mm and area π/200 mm². The repeated copy and direct flash are coincident, so the direct command receives the advisory. A control at X = 0.30000000000000000001 mm is a different exact location even when both positions round to the same floating-point value. The UTF-8 source SHA-256 is `0f036cabab364fe097305fd51b506255e63963152bffba63337f44c6a48ad9d2`.

The fractional arc fixture repeats a 1 mm radius quarter arc by 4.2 mm, placing the second centre at X = 4.3 mm. Its reversed direct draw coincides with that copy. With a 0.2 mm tool the two components have area 11π/50 mm². The full-circle fixture uses phases at (1, 0) and (0, 1) mm and gives one annulus of area 2π/5 mm². The zero-pitch repeat plots an identical two-disc block three times at the same position and receives one warning. SHA-256 values are `62e2e599c22ac9930ba1075aa18e8083bdd940c896501599e572d1d3a9edd698`, `e528e0a7f1f4ce3d1e14c70dc7b64256ef1aba6fd27e4d5bab0743504859cb40` and `6f10ee560ff5d1a6da94f31eb26dc783175e23eba3431e5872f79dad54e2df90` respectively. Areas are checked within 10⁻¹² mm².

## Drawing elements in nested blocks — 2026-12-06

Codex verified that the original artwork contains three 1 mm discs centred at X = 0, 2 and 5 mm. The first two derive from the same declared drawing flash inside a nested block and the third is ordinary material. The image area is 3π/4 mm² within 10⁻¹² mm². One advisory identifies the original inner flash. When the block is unused or the file declares a drawing role, the mixing advisory is absent. The synthetic source SHA-256 is `3f0d54bc4536f3e217e22a2277ca6d24cd5115d2372940906f845245488b373b`.

## Unimplemented command recovery — 2026-12-06

Codex used exact fractions to verify two 1 mm circular flashes centred at (0, 0) and (2, 0) mm on either side of the unknown commands `%ZZfuture*%` and `G99*`. The nominal image contains two disjoint discs with a 1 mm gap. Its bounds are (−0.5, −0.5) to (2.5, 0.5) mm and its area is π/2 mm². Tests require exact bounds, area within 10⁻¹² mm² and one warning at each skipped command. The synthetic UTF-8 source SHA-256 is `e05b8c2c04150dff0da2f9f8e7f5b8eec97850a50b81a968c44c53170213816f`.

## Near-full and shallow arcs — 2026-12-06

Codex used independent decimal arithmetic for the near-full stroke with centre (0, 0) and endpoints (950000, ±0.00004) mm. The endpoints are 80 nm apart and the 10 nm tool radius leaves a 60 nm gap between caps. The sweep deficit is approximately 8.4211 × 10⁻¹¹ radians. Its nominal geometry is one open-ended stroke with no hole, and the expected X bounds are ±950000.00001 mm within 1 nm. Source SHA-256 `554ad4f498879a3755b9319398b65138d79a438a7cf3a91da9d58500227d41df`. This tests the nominal image. The 60 nm gap is below the robustness margin for fabrication.

In the synthetic shallow-path tessellation case a 10 mm chord and bulge 2.5 × 10⁻¹⁴ give a sagitta of 1.25 × 10⁻¹³ mm by the half-chord relation. At a chord tolerance of 5 × 10⁻¹⁴ mm the curve needs two chords. The exact two vertices remain in the sampled path and the midpoint agrees within 10⁻¹⁴ mm.

## Intrinsic arc clearance — 2026-12-06

Codex used exact fractions to check an upper semicircle with source radii 1 and 1.000004 mm. At the upper extreme, a horizontal edge at 1.001003 mm leaves 999 nm of clearance, although the nominal fitted arc clears the edge by approximately 1,001 nm. Raising the edge to 1.001008 mm leaves 1,004 nm even at the outer radius. The corresponding UTF-8 source SHA-256 values are `66f0a7cdcbc6698b87c00548fa333b0443b69b70c5070a5327fea2b9bbb80231` and `32994f5308494abe39748b01e1e267ef8820bdcc0d419e493cf0f6f4d3b1cd4a`. These cases test the 1 µm clearance threshold in compatibility and strict modes.

## Profile centrelines and translated aperture blocks — 2026-12-06

Codex used exact Python fractions for the synthetic 4 mm square profile with a 1 mm radius circular cutout. The circle's leftmost point falls 1,000 nm or 999 nm inside the boundary, or the circle crosses it by 0.1 mm. The first case meets the 1 µm clearance and the others fail. Source SHA-256 values in that order are `6d50bf322e2da7a68a7b1bb0224b4dd6ff91e3c8e5973bf1c198efa7e08a64c2`, `ad90fae6e09b87167674d7dbafab6bdabfbb2301099a0d28cbf8dd7f41039ccc` and `4ce39ed1a50447c356c402f5b9e8c1dbc75cc72c4c1d6fea5fbb83115be673fb`.

The square repeats at X pitches 4.001, 4.000999, 4 and 3.9 mm. Subtracting 4 mm gives a legal 1 µm gap, an insufficient 999 nm gap, coincident edges and a 0.1 mm overlap. Source SHA-256 values in that order are `d4b6f9adfa07e9fe051fe0d39f31620e6b9e4b29785a61f5af60658b71f3ebae`, `b15cab5ccef32fdf10d7017b760a0fbece6a726f44e090dc035b8716e43547f6`, `851e855d325f59500c7c2948c04d05acfacd40bdbd982c5c60b734e5f53fc49b` and `05d6115e24e49937c5377442bf47cc6a6fd2441145bd4fcd9cb9a94266a81716`.

The nested block adds offsets (1, 0), (0, 2) and (3, 4) mm before translation by (5, −2) mm. The regenerated image is one circle of radius 0.5 mm centred at (9, 4) mm. The two block-local offsets remain unchanged. LF source SHA-256 `2a609f789710f67c5d943169c23069e990680c56d70d9c846d61d3d7ee5c498b`. Existing goldens are unchanged.

## Composite clearances near the FS66 coordinate extremes — 2026-12-06

Codex checked the analytical reference independently with Python. Two unit disks 1 mm apart subtract a connected opening from a 6 × 4 mm plate. Their lens area is 2π/3 − √3/2 mm², so the plate retains 18.945184391429173 mm² with one hole. At the midpoint of the two centres, the exact opening edge lies at ±√3/2 mm. The accepted radial and probe tolerance is 0.0005 mm, with absolute area tolerance 0.004189576 mm² based on the clearance perimeter. The synthetic Gerbers at −999990 and 999990 mm have SHA-256 `6d927fb8c055800321b624495f3c3384dea792b4f1c562bb8be5dd1b75bb5df8` and `4aed01d9ef4b9a6f299f72a0183ede5521746c0c66408989d965c3589400670f`, respectively.

## Plated slot rim — 2026-12-06

Codex checked a 0.2 mm wide quarter-circle slot at radius 1 mm from (3, 2) to (2, 3) mm. The end caps and outer radius give bounds (1.9, 1.9)–(3.1, 3.1) mm. Both 3 × 3 mm copper lands centred at (2, 2) mm enclose the slot, with at least 0.4 mm to the edge of either land. A standalone interpretation and connectivity check confirmed the bounds, the same-net connection and the distinct-net short. Drill source SHA-256 `fd2c80b491471e86646e50551554e1b3c1f5e728937e47081117c48497e1025e`.

Codex used exact fractions to check the 0.2 mm wide L-shaped route from (1, 1) through (3, 1) to (3, 3) mm. Its material removal stays at least 0.4 mm inside the two 3 × 3 mm lands centred at (2, 2) mm. A 3 mm X repeat leaves a 0.8 mm gap between the two tool footprints and at least 0.4 mm between the second slot and either land. A D02 at the corner divides the same removed area between two independent cuts. The plain chain, separate cuts and repeated chain have SHA-256 `ddd74bb00ef6b7ee19f06c19331885f73069e5bbbd373619420da7a178c6efe9`, `ea87fbaae917f6e0815fb49cec97cad67efabbf617834bd2362876e7744c759b` and `855a9b6e9ba25c90bcbbdf44f75d2eb4efe85f9397e6e1a81b84a8b0aecef311`.

## Solder mask and legend registration — 2026-12-06

Codex checked circular pad, opening and legend distances with exact fractions. A 0.6 mm radius mask opening offset 0.05 mm from a 0.5 mm radius pad fully exposes it with 0.05 mm clearance. With a 0.3 mm offset, 0.2 mm of the pad is covered at the far edge. An equal-size coincident opening lies within the 1 µm comparison margin. A 0.1 mm radius legend mark offset 0.55 mm enters the pad by 0.05 mm, while one offset 0.8 mm leaves 0.2 mm clearance. UTF-8 SHA-256 for the pad, shifted opening and overlapping mark are `31c33afb1fcdfd58e8f8ed349a9542fe563b01b03ba22b49529e3e4158453361`, `44ed2ee0dcf0b3581498c2deea444fcefb8a2da6b2a84666f376ef5beaafa303` and `c58315640c8f9303819557944116bed01b35877896404ef311fbb7b0eea40a7a`.

Codex, 2026-12-06. The synthetic curved import regression repeats a 0.254 mm circular flash on a 200 × 110 grid at 1 mm pitch. Independent circle arithmetic gives 22,000 separate components, no holes, exact bounds (−0.127, −0.127)–(199.127, 109.127) mm and area 22,000π × 0.127² mm² (absolute tolerance 5 × 10⁻⁹ mm²). The 0.00025 mm chord tolerance requires 52 vertices per circle with a multiple of four for cardinal points, or 1,144,000 in total. UTF-8 source SHA-256 `abeb722be52d87f0c3ba8f3a24cc5e0f64402c82ac38d1b2ef4ac3acb5450b4c`. The separate exposure boundary case repeats 1 mm squares on a 200 × 200 grid at 2 mm pitch. The squares are disjoint, giving exactly 40,000 components, no holes and 40,000 mm² of material. UTF-8 source SHA-256 `44478788b20782290f534b9c1fdcb6f093d067df917ad7d3d5969109ee59aede`.

Codex, 2026-12-06. Doubled fixed rectangle on a unit quarter circle reaches (2 + 0.2, 2 + 0.4) mm in X/Y respectively, within 1 nm. SHA-256 999cedbf2cd95d93aeb7d194f99a1c7628e9468319b9264bcb43e18d8403ace8.

Codex, 2026-12-06. Two facing unit semicircles 1 mm apart cross at the same points (SHA-256 87979daeaab5cb1a77d68f0509515aee673c4a1080c50c209987537e1805485f). Synthetic upper unit semicircle crosses y = 0.5 mm at x = ±sqrt(0.75) mm. Reject before filling. UTF-8 SHA-256 35b5c5df7cb44f751c0ce3001a41b98bc2b7a35b1a31d08dfe797dd6ea63b9a6.

Codex, 2026-12-06. Synthetic doubled F026 thermal has four lobes, outer radius 6 mm, inner radius 4 mm and 2 mm cross gap. Compare with a direct doubled flash to 1e-8 mm² and maximum X sqrt(35) mm within 0.01 mm. LF SHA-256 1447a3c15f9a17c4490c7752c268fd5f1184e2702f7644de7f007a2c38de8571.

Codex, 2026-12-06. Independent tube area for the synthetic 270 degree arc (1 mm radius, 1.6 mm width) is length times width plus a disc minus the lens of two 0.8 mm discs separated by sqrt(2) mm. One hole, area tolerance 1e-8 mm². UTF-8 SHA-256 c239f633cc14e81d58a9a8a31376e790fbe6e80ad0573af300f89588eaddbe0c.

## Child-first vector boundaries — 2026-12-01

Codex checked the synthetic cases in the DXF and SVG unit tests by independent area arithmetic. Two concentric circles of radii 1 mm and 2 mm retain one hole and area 3π mm² in either source order (absolute tolerance 1 × 10⁻¹⁰ mm²). For the SVG path `M2 2V8H8V2Z M4 4H6V6H4Z M0 0H10V10H0Z`, the outer square, hole and island give 100 − 36 + 4 = 68 mm² exactly under either fill rule. SHA-256 of the UTF-8 path data without a trailing newline is `8a6e72775d56bd6cf89c9a2d53e889990e9a5dbca644b1406b287cfa0263affe`. Alpha-bearing hex fills require an import diagnostic before any artwork is published.

## Gerber flash reference points — 2026-12-01

Codex checked the [flash coordinates and centroid reference](reference-fixtures/GERBER-FLASH-REFERENCES.md) with standalone Python fractions and coordinate arithmetic before implementation. Reference SHA-256 `47524bb20ea1910cea3356315b793d31715e53d612822ee464b1fd4b1f420346`. Independent gerbv renders of the source and export containing a singleton rectangle, two vertical obrounds and an off-centre outline macro produced identical 1200 dpi PNGs, SHA-256 `524e0be6c8ed9c98d93d53b31f358d14f9d85b1ecaa1c5eef1e3a20a879f785d`.

## Radius Inverted Home Plate with split pad sides — 2026-11-27

Codex approved the [split-side and tolerance reference](reference-fixtures/RIHP-SPLIT-SIDES.md), SHA-256 `c59f3489a505ff365cf1246770955de4dd458d38301f18a4f6e0f81693ababa4`. Standalone Python checked the unchanged half-planes and the scale after offsetting them by the tolerance.

## Radius Inverted Home Plate on clipped pads — 2026-11-27

Codex approved the [clipped and rounded pad reference](reference-fixtures/RIHP-CLIPPED-PADS.md), SHA-256 `4bbc9acf2a62f68c90bd07439119419172515c8611ca86f81c85a87f15514d6d`. Standalone Python fractions checked the limiting corner half-planes and fitted dimensions independently.

## Placement radius groups — 2026-11-27

Codex approved the [placement group reference](reference-fixtures/CENTROID-GROUPS.md), SHA-256 `5730c992de658e08930c42b11ef6edb3d5bd5ade0421b170dc0b9a5dd5d233bf`. Standalone Python fractions checked the per-placement hits, quarter-turn equivalent pairs, spacing difference and shared-object warning.

## Aligned perimeter labels — 2026-11-27

Codex verified the [straight leader spacing reference](reference-fixtures/CENTROID-MAP-ALIGNED.md) with independent Python arithmetic. SHA-256 `7642fa9b2f635e826154e7a6ee4e25959874838bb97363aa0d8563502a206e50`.

## Single-elbow map leaders — 2026-11-27

Codex independently checked the [single-elbow witness](reference-fixtures/CENTROID-MAP-DETOUR.md) using Python fractions. SHA-256 of the reviewed fixture is `3cbc217a8e18b5b8a2dac57a6effea8da6560cbf59c1fdb9919d094fe30a3b97`.

## Centroid map PDF arrowheads — 2026-11-27

Codex approved the [arrowhead sizing reference](reference-fixtures/CENTROID-MAP-ARROWHEADS.md), SHA-256 `2ec4c94868e7d9426ebcdbe1ee88f88cef323ce5c151f860251f09d6bd5b49b7`. Standalone Python fractions and trigonometry checked the wing lengths and shaft junctions at 33%, 60% and full size.

## Compact centroid map placement and swaps — 2026-11-27

Codex approved the [leader swap reference](reference-fixtures/CENTROID-MAP-SWAPS.md), SHA-256 `71adfcd11f12fec1b4cfa2de6a5cbaea1b25afa11178b2617d4f11ebccf825fa`, and the [compact placement reference](reference-fixtures/CENTROID-MAP-COMPACT.md), SHA-256 `406fe11252946c432fffcafdd6c48e6f4b361a31c249cfaef72131aa5e6c6563`. Standalone Python fractions verified the swap intersections, the compact row order and the distant clear detour. Both layouts reproduced their respective regression before the fixes.

## Four-sided centroid map placement — 2026-11-27

Codex approved the [perimeter placement reference](reference-fixtures/CENTROID-MAP-PERIMETER.md), SHA-256 `49d98318d010b2bc1469e6421a514a7789482238185e629e1d68d0f6ffbf6048`. Standalone Python verified the top and bottom projections, distances and pad intervals before implementation.

## Pick and place units — 2026-11-27

Codex approved the [centroid unit reference](reference-fixtures/CENTROID-UNITS.md), SHA-256 `4fdc83df079a4bb327024ec2f67be4ee212254faca4f53590d1d9585ef9a210d`. Python's standard CSV reader and exact decimal arithmetic verified millimetre, inch, mil and micron positions and spans, including translated and mislabelled inputs.

## Centroid map leader routing — 2026-11-27

Codex approved the [screen projection and crossing reference](reference-fixtures/CENTROID-MAP-ROUTING.md), SHA-256 `5eb198f0702604270fc4e8fafa8f98a897514765cd643f868c20bc14a929173f`. Standalone Python checked the projected locations and pad intervals before implementation.

## Pick and place alignment and radius selection — 2026-11-26

Codex approved the [analytical centroid and material reference](reference-fixtures/PICK-AND-PLACE.md), SHA-256 `ba769d7caea3a0a69523a9becb2c5331e61f6b43ef0688c661f6310081662336`. Standalone Python checked translations, a quarter turn, diagonal reflection and disk contact with a rectangle and annulus. The [workbook fixture](../tests/fixtures/pick-and-place/first-tab.xlsx), SHA-256 `d3ca624380e82a2c779560e3e763f5a6d46f368a857176dedca04487d84a1a8a`, was created and read back with openpyxl 3.1.2. Its first tab points to the second physical worksheet part. The second tab is active. The first tab includes sparse, inline and rich shared-string cells.

## Replace Shape target coverage — 2026-11-26

Codex approved the [replacement coverage reference](reference-fixtures/STENCIL-SHAPE-TARGET-COVERAGE.md), SHA-256 `e05ce9f321218c35db27b3f75c2038eb0b4f02f0ceac3f6c907ce208c92dcdc7`. Standalone Python fractions and circular area calculations derived the expected dimensions. An ezdxf write, read-back and audit checked the rectangle, circle and both obround branches before implementation.

## Advanced grid coverage dimensions — 2026-11-26

Codex approved the [advanced grid coverage reference](reference-fixtures/STENCIL-ADVANCED-COVERAGE-SOLVE.md), SHA-256 `cb80f7de6fcc3828f36a99181dbb641f4f2013a3343c990826525187f7e9af29`. Standalone Python arithmetic and ezdxf 1.4.3 write, read-back and audit verified the five single-dimension cases and the clipped-hole reference before implementation. Python fractions checked the fitted spans after uniform shrinking.

## Locked pane coverage — 2026-11-26

Codex approved the [locked coverage reference](reference-fixtures/STENCIL-PANE-COVERAGE-LOCK.md), SHA-256 `3d9c91da70f4eca4b0222e61a29e3b98f1966dfda23642e49076c423345a3859`. Standalone Python fractions and ezdxf 1.4.3 write, read-back and audit checked both locked dimensions and a clipped hole before implementation.

## Replace Shape reduction first — 2026-11-26

Codex approved the [reduction-first reference](reference-fixtures/STENCIL-SHAPE-REDUCTION-FIRST.md), SHA-256 `0fb27c02dd0c5d7f9d0b80837bdacb59396b382655bc36c9356d067cc78ccc92`. Standalone Python fractions established exact spans and areas. An ezdxf 1.4.3 build, read-back and audit verified the reduced rectangle and circle/hole dimensions independently.

## Adjustable Radius Inverted Home Plate — 2026-11-26

Codex approved the [asymmetric profiles](reference-fixtures/RADIUS-INVERTED-HOME-PLATE-PARAMETERS.md), SHA-256 `af07bf6cafe8445744157f1a789af23599e008d4469a2ed533bd64fd21c8c903`. Standalone Python circular-segment arithmetic and an ezdxf 1.4.3 build, read-back and audit checked the adjusted notch depth, tangencies, radii and areas.

## Radius Inverted Home Plate, three arcs — 2026-11-26

Codex approved the [three-arc analytical reference](reference-fixtures/RADIUS-INVERTED-HOME-PLATE-THREE-ARCS.md), SHA-256 `12a8d017b4a1831b678c3fcbce4438620f6afef6adabab7348b53e64df3a4382`. Standalone Python geometry and an ezdxf 1.4.3 build, read-back and audit checked the arc count, joins, radius, depth and area on 4 × 2 mm and 2 × 2 mm pads.

## Radius Inverted Home Plate — 2026-11-26

Codex approved the [analytical reference](reference-fixtures/RADIUS-INVERTED-HOME-PLATE.md), SHA-256 `e9b0e025f77d7f79bb44d33221e02d1a4f10102e7820cb21afe4e45c25bc765c`. Standalone Python area calculations and an ezdxf 1.4.3 build, read-back and audit verify the 4 × 2 mm profile independently of Gerber Studio. The shallow 0.5 × 2 mm case uses separately checked circular-sector arithmetic.

## Advanced stencil grid — 17 October 2026

Approved six exact rounded cells:46/15×3.2 mm, radius0.1, webs0.4/0.6 and margins1/0.5 in12×8 opening. Area58.828495559215 mm², perimeter74.169911184308 mm; coverage61.279682874183% original96 versus49.023746299346% copper120. Target48 uses homothetic scale0.903289054189. Independent read-only arithmetic plus unrelated ezdxf construction/readback/AUDIT before implementation; frozen hash in tests/fixtures/stencil-grid/manifest.json. Existing approved references unchanged.

## Stencil modification references — 17 October 2026

Approved synthetic home/crown/V/U polygons and rounded-rectangle DXF references: tests/fixtures/stencil-modifications/manifest.json. Independent read-only arithmetic review plus parent shoelace/edge sums and unrelated ezdxf readback/AUDIT precede shape implementation. Two initial reviewer perimeter expressions were corrected before approval; details in docs/STENCIL_MODIFICATIONS_REFERENCE.md. Existing approved source goldens remain frozen.

Merged nested DXF material reference (16 October): independently audited synthetic grid plates tile a 6×8 exterior of area48; four strictly internal radius0.5 circles subtract π, giving48−π mm², one component/four holes. Existing source bytes remain frozen. New mathematical approval: tests/fixtures/dxf-simplification/material-expectations.json. Only touching exterior shapes may merge; contacting nested boundaries and ambiguous parent ownership remain failures.

## DXF simplification references — 16 October 2026

Independent ezdxf1.4.3 construction, recursive block decomposition and clean AUDIT establish nested mm/in circle centre (10,22), radius 1 and rectangle bounds (8,20)–(10,24). A synthetic 2×2 grid of 3×4 rectangles has 16 input edges/12 unique edges and four radius-0.5 circles of total area π. Independent read-only reviewer confirmed similarity/base-point/reflection mathematics and rotated, unscaled MINSERT spacing with ezdxf virtual instances. Sources, hashes and approval: tests/fixtures/dxf-simplification/manifest.json; generator: scripts/reference/dxf_simplification.py. Existing approved Gerber references unchanged.

## Aperture library replacement references — 15 October 2026

Before D-code replay/placement implementation: independent rectangle algebra gives overlapping4×2 flashes union12 mm²; replacing the first by2×2 retains the second and yields10 mm². An8×8 plate, clear4×2 and later dark2×2 yields60 mm². Local rectangle centre(2,0), width2/height1, X mirror then90° rotation and scale2 about anchor(0,0), placed at(10,20), gives centre(10,16), bounds(9,14)–(11,18), area8 mm². scripts/reference/library_apertures.py independently checks arithmetic and builds/re-reads/audits unrelated DXF references; review and hashes are in tests/fixtures/aperture-library/manifest.json. These approve mathematical output representations, not new Gerber-source golden fixtures. Existing approved fixtures remain unchanged.

## Stencil preparation references — 15 October 2026

M16 mathematical resize/window-pane expectations were established before implementation and cross-checked by a read-only GPT-6 Luna reviewer using twelve Python arithmetic assertions. Parent independently constructed six closed DXF examples and re-read them using ezdxf1.4.3, verifying units, areas, boundary counts and zero-error/fix AUDITs. Frozen SHA-256 values and approval are in tests/fixtures/stencil-preparation/manifest.json; scripts/reference/stencil_preparation.py has no production imports. Scope is analytical stencil operations, not new Gerber-source goldens. Existing approved references remain unchanged.

## PDF independent references — 2026-10-13

Five unrelated ReportLab PDFs and frozen SHA-256 hashes in `tests/fixtures/pdf/cases.json` cover F004's 48 mm² ring, F006's 2.54 mm radius inch circle, A001's aligned separate mixed-unit layers/opacity, F014's 68 mm² nested island and independently authored touching square holes (56 mm²). `docs/reference-fixtures/M13-REVIEW.md` records approval, mathematical Bernstein cubic bounds and separation of vector accuracy from raster evidence. No existing Gerber fixture changed. PDF production verification uses pypdf and Poppler, never production-generated expectations.

## S001 stencil DXF references — 2026-10-13

Independent read-only reference-design review established expectations with elementary rectangle algebra and unrelated ezdxf1.4.3 before replacement geometry implementation. Parent recorded and independently constructed/re-read/AUDITed the DXFs with scripts/reference/stencil.py (no production imports). Frozen sources/checksums and numerical truth are in tests/fixtures/stencil/manifest.json. Reviewer: Codex and reference-design agent; approved2026-10-13 for this bounded boundary-input scope, not general DXF import.

Equivalent mm/in plates have area1290.32−161.29=1129.03 mm² and bounds(0,0)–(50.8,25.4), one hole. The12×8 boundary minus three windows of areas18,18,12 has48 mm² and three holes; its webs are1 mm. Two-point mapping(10,20),(30,20)→(100,50),(100,70) gives90° and translation(120,40), window bounds(112,40)–(120,52). A radius2 semicircle has area2π and bounds(0,−2)–(4,0); X reflection changes bulge+1 to−1 and bounds to(−4,−2)–(0,0). Subtracting2×2 or8×6 from20×10 yields196 or152 mm². Overlapping4×4 rectangles with2×4 intersection union to24 mm². Source syntax and loop areas were cross-checked by unrelated ezdxf, with zero audit errors/fixes. Existing approved Gerber references unchanged.

## Why they are mandatory

A converter and its own generated expected output can share the same mistake. Therefore a screenshot produced by the application, or DXF generated by its own serializer, **must never establish correctness**. Create independent, reviewed physical truth before implementing complex behaviour. The M00 fixture pipeline is a release-critical requirement.

## Levels of confidence

1. **Draft**: source and mathematical expected values exist but have not been cross-checked with an independent reader/viewer.
2. **Analytically checked**: expectations have a derivation independent of production geometry; exact quantities verified with a second calculation/program; fixture input syntax still needs independent validation.
3. **Approved**: source parses in an independent Gerber reference tool; expected dimensions/topology agree with independently inspected reference imagery/measurements; provenance, review and hashes are recorded. Per Andy's 2026-10-11 instruction, the agent may make and record this decision without requesting user approval. Independent mathematics and unrelated tools must establish truth; a successful production test alone cannot approve a fixture.
4. **Disputed/retired**: reference programs or specs disagree; quarantine from blocking gates until resolved and documented.

Only **approved** fixtures block release. Keep drafts in exploratory suites and identify them clearly. Do not overwrite baselines to silence failures.

## Golden manifest requirements

Store a version-controlled JSON manifest (`tests/fixtures/manifest.json`, schema below is a **draft template**). Each fixture entry includes: unique ID and scope; input file path/source licence/spec reference; input SHA-256; units and format; analytical expected bounding box, area, centroid if relevant, number of holes/contours, exact arc/circle descriptions, orientation where relevant; numeric tolerance; independent rendering tool version/options and saved screenshot SHA-256; reference DXF/SVG source and independent validation; named review evidence; approval status; known disagreements.

Every generated file gets a hash. If source/test file and manifest hashes disagree, verification fails. Do not allow implicit fixture approval through test runs. Keep expected geometry separate from exporter-specific serialisation so equivalent DXF encodings pass even if bytes differ.

## Reference fixture pipeline

**Step 1, define truth before code.** Write mathematical shape specifications and expected properties on paper/in independent scripts. Build simple examples by mathematical formula: circle, rectangle, capsule, annulus, polygons with Boolean subtraction and translated/rotated copies. Prefer compact exact dimensions and rational coordinates. Record formulae and units.

**Step 2, generate input independently.** Use a separate generator under `scripts/reference/` with no imports from `packages/`, and avoid sharing coordinate-decoding or aperture geometry helpers with the production converter. Include coordinate format and explicit Gerber commands. Consult the official Ucamco spec for legal syntax.

**Step 3, cross-check source syntax and picture.** Open each input in at least one unrelated Gerber viewer, ideally Ucamco reference viewer and Gerbv when coverage permits. Record software and version, options and screenshot. If the viewers disagree, resolve with specification analysis and do not label approved until resolved. Official Ucamco test cases are independent coverage sources, not automatically numerical oracles.

**Step 4, create independent output examples.** Generate expected SVG from the analytical shape without using the converter renderer. For DXF, use ezdxf to construct the same geometry analytically, run its auditor, then open in another CAD viewer where possible. These are reference **representations**, not necessarily byte-for-byte golden targets. Compare reconstructed geometry and metadata.

**Step 5, approve and freeze.** Attach source SHA-256, expected geometry fields, independent renders/measurements, reviewer, date, licence and approval state. Hash references. Document any numerical tolerance justified by tessellation and verification tool precision.

**Step 6, test on every milestone.** Use approved cases in required CI suite. Validate semantic geometry (bounds, area, topology, holes, arcs), SVG physical dimensions and fill-rule, DXF AUDIT/re-import. Use raster diff as a supplemental signal, not the sole truth.

**Step 7, update safely.** Proposed reference change must include old/new expected data, spec citation, reason, independent revalidation, reviewer and checksum changes. It must not be automatically accepted because new production output differs.

## Seed fixtures included in this planning kit

F001–F006/A001 are **approved by Andy on 2026-10-11**, with independent Tracespace, analytical SVG/DXF, Decimal arithmetic and hashed review evidence. This supersedes their initial planning-kit draft state. New M02 syntax tables remain explicitly draft specification-derived regression cases.

| ID | Gerber source | Shape and expected properties | Review state |
| --- | --- | --- | --- |
| `F001` | `f001-circle-flash.gbr` | Circle centred (5, 4), radius 1 mm; bounds (4,3)-(6,5); area π mm²; 0 holes | Approved 2026-10-11 |
| `F002` | `f002-rect-flash.gbr` | 4×2 mm rectangular flash centred (5,5); bounds (3,4)-(7,6); area 8 mm²; 0 holes | Approved 2026-10-11 |
| `F003` | `f003-round-track.gbr` | Diameter-1 mm circular-aperture stroke from (1,1) to (3,1); bounds (0.5,0.5)-(3.5,1.5); area 2+π/4 mm²; 0 holes | Approved 2026-10-11 |
| `F004` | `f004-clear-hole.gbr` | Dark rectangle x/y 1..9 with clear square x/y 3..7; area 48 mm²; bounds (1,1)-(9,9); 1 hole | Approved 2026-10-11 |
| `F005` | `f005-layer-mm-rectangle.gbr` | Layer A, mm rectangle 6×4 centred (25.4,12.7) mm, area 24 mm² | Approved 2026-10-11 |
| `F006` | `f006-layer-inch-circle.gbr` | Layer B, inch circle 0.2 inch diameter centred (1.0,0.5) inch = (25.4,12.7) mm | Approved 2026-10-11 |
| `A001` | `a001-aligned-mixed-units.zip` | Two Gerber sources F005/F006; expected **two distinct aligned layers**, combined bounds `(22.4,10.16)-(28.4,15.24)` mm; no merging | Approved 2026-10-11 |

This is a minimum smoke-test seed set, **not** sufficient evidence of broad Gerber compliance. Build the full reference suite as described below.

## Expanded fixtures required by milestones

**M00**: seeds plus invalid Gerber, units and coordinate format examples; parser-command golden expectations; A001 two-file alignment manifest; manifest generator and checksums; independent viewer verification of initial seeds.

**M02**: portable parser library fixtures (commands/spans/diagnostics), no state leaking across multiple parse calls; all documented coordinate modes, omitted coordinates, sign/zero suppression, aperture selection, units, errors and input extremes. Expected parser states independently tabulated.

**M03**: clockwise/anticlockwise quarter/half/full arcs and centre/radius; diagonal capsule; polygon clipping; region with two holes; nested islands; overlapping flashes; clear-first/dark-next; degenerate and near-tangent shapes. Expected area and boundary deviation from independently derived geometry.

**M04**: SVG viewBox/unit/orientation cross-check; layers with holes; mixed-unit layer alignment A001; repeated drag-and-drop and keyboard picker flows; transparency and visible groups; independent SVG examples; browser screenshot fixtures.

**M05**: independent DXF R2013 generated with ezdxf: circle, line/arc boundary with LWPOLYLINE bulges, hole in HATCH, multi-layer model-space document; validated `$INSUNITS`, layer tables and entity behaviour. Verify both reference and application outputs in an unrelated DXF reader.

**M06**: complete macros with variables/exposure, aperture blocks and transformations, step/repeat, LP interactions, X2/X3 semantics. Obtain independent Gerber renderer proofs and reviewer notes before declaring approved.

**M07**: extend already-working multi-file drag-and-drop to ZIP archives and batch output. Test multi-layer Gerber archives with varied input origins, duplicate names, alignment fiducials, non-Gerber files, malformed and highly compressed ZIPs.

**M08**: curated real-world design packages (with redistribution/licence permission), official Ucamco corpus inventory, benchmarks and fuzz seeds. Capture versions of tools used for the goldens.

## Verification and tolerance policy

- Coordinate values represented exactly by the input format should remain exactly scaled until explicit numeric approximation.
- Propose default curve approximation tolerance of 0.005 mm, with absolute max boundary deviation verified through an independent analytical or high-accuracy source.
- Verify **number and nesting of holes** and contour closure independently of raster comparisons.
- Compare DXF geometry by reading entities and reconstructing topology, never by file-byte comparison alone.
- Preserve orientation transformations in SVG/DXF as physical geometry, not CSS/display-only transforms when manufacturing output requires independent interpretation.
- Require correct measurements in mm and inches and compare both.
- If an independent renderer conflicts with mathematical specification, mark fixture `disputed` until investigated; do not auto-update the expected value.

## Suggested manifest shape

The included `tests/fixtures/manifest.json` is a proposal. Draft A001 is a multi-file fixture collection; its sources and archive have hashes, and it must receive independent cross-viewer approval before becoming a CI golden. Implement JSON Schema validation in M00, then extend it for analytical arcs, holes, rendering evidence and approval signatures. The current manifest contains the seven approved M00 seed/assembly entries. New syntax reference-file hashes record draft provenance and do not imply independent physical approval.

## Move-only region contours — 2026-10-13

Before implementation, independently validated a variant of approved F013 with `D02*`, a move to (20,20) mm and another `D02*` before each G37. These moves draw no segments: the analytical expectation remains 10×8−2×2−3×4=64 mm², bounds (0,0)–(10,8), one component and two holes. Ucamco 2026.05 §4.10 defines D01 segments and D02 contour termination; move-only pending starts contribute no boundary. Source specification: https://www.ucamco.com/files/downloads/file_en/554/gerber-layer-format-specification-revision-2026-05_en.pdf.

Independent gerber-to-svg 4.2.8 and sharp/librsvg render both programmes identically, without warnings; viewBox (0,0,10000,8000). Reviewer: Codex, 2026-10-13. Base source SHA256 22b79c13983144bc78f53e2b997a33d13b874bda94982116ee8fa9406110297e; variant f2f5fc532468e5303641e72b7ca8056825902fb2fb113591a02f9646e43ab812; identical SVG 4e710d62cb59d79b150fb1f53b7a91a03e8025b32eb8c27da0b85ee9e96679ff and raw RGBA f2e3d677c5a4036aa75af8e64b176c2831816cffa4c74de71b74035a303ed063.  The independent renderer comparison verifies the effect of adding empty moves to the synthetic reference. Drawn degenerate contours must still fail, as must an entirely empty region.

## Full-circle offset radius — 2026-10-13

Before implementation, independently specified the full-circle regression as a 0.6 mm diameter aperture swept around a full circle of radius 0.3 mm: the result is a radius-0.6 mm disc centred at (9.609,91.991), area π×0.6²=1.1309733552923256 mm², bounds (9.009,91.391)–(10.209,92.591), one component/no holes. I/J define the radius directly; subtracting rounded absolute coordinates must not invent a positive inner radius. Independently rendered with gerber-to-svg 4.2.8, no warnings, viewBox (9009,91391,1200,1200), exact circular disc SVG. Reviewer: Codex, 2026-10-13; source SHA256 272097277cc26d667dc4f56cdc0466789a4ee872e073eb18b97808be14f8ffb2; SVG 84851996bb938f029f37b731c2d3fbcbeb04be6121f259a53ea5d13487f83392.  Approved fixtures unchanged; this analytical/independent renderer regression does not approve entire sample artwork. Genuine positive inner radii must remain holes.

## Region closure review — 2026-10-13

Before implementation, checked the hash-registered local Ucamco 2026.05 specification (§4.10, pp96–99) with pdftotext: D02 and G37 finalise only explicitly closed drawn contours; the terminal point must equal the starting point. Neither command adds a closing edge. Independently specified a triangle (0,0)→(2,0)→(0,2)→(0,0): area2 mm², bounds(0,0)–(2,2), one component/no holes. Omitting its final segment before G37 or a subsequent D02 is invalid and must yield INVALID_REGION with null geometry. The same rejection applies after valid preceding contours and to curved open boundaries; move-only pending starts remain inert and closed two-arc circles remain supported. No approved source/reference changes; invalid programmes are specification-derived regressions, not numerical goldens.

## Independent region contour fill — 2026-10-13

Before implementation, independently derived Ucamco 2026.05 §4.10 union semantics: two2×2 mm contours offset1 mm horizontally have union area4+4−2=6 mm² and bounds(0,0)–(3,2); a2×2 contour nested in a4×4 contour leaves area16/no holes; two coincident2×2 contours leave area4/no holes. Under clear polarity these same unions remove6/16/4 mm² from an enclosing plane. Each contour's direction is immaterial, and cut-in holes within one contour retain their fill interpretation.

Original source programmes render through unrelated gerbv2.13.0 as two independently filled SVG paths, with no diagnostics. Reviewer Codex,2026-10-13. overlap source/SVG SHA256 bf3c0cf2485fd9a4bf633f791100e7ff17f1bea86dba5ff7d6e0c47dea50c2f9 / 7f7aef8df0681bc6accb2e2376d29b767ba8328129bbb9ffab6d7c6114fccb7a; nested9c4083a4b08734bbb04c8762f5b030a701e83a002c23f4c81edacb8293b96e68 / 442cd91fc0fbcc48be02ae0676acece12fe534b16dd4e2f438158088110f0ca5; coincident c16bbc43f0c832ce1dd0d008b3ec30487a0d83273154b0a636be56b906a93fc3 / 7ea99fbf1126f9c71e5da1c80bb33097cd3732a51260867ab7745d932a9b246f.  Tracespace4.2.8 instead combines paths under EvenOdd and disagrees; that renderer's result is quarantined for this scope, not used as truth. Existing approved fixtures stay frozen. Interpreter contours must become separate operands; internal geometry's intentionally EvenOdd multi-contour Shape contract need not change.

## Exact source coordinate and arc admission review — 2026-10-13

Before implementation, independently specified incremental closure in rational decimal millimetres: (0,0)+(0.1,0)+(0.2,0.1)+(−0.3,−0.1) returns exactly to(0,0), triangle area0.005 mm². Unit conversion is exact multiplication by25.4 and omitted incremental axes have zero displacement. Closure must compare exact source positions, not epsilon-rounded floating differences. Explicit decimal compatibility follows the same rational model; extremely long numeric fields need bounded precision work rather than unbounded BigInt exponent growth.

For zero arc-deviation admission, independently derived squared-radius difference dx²+dy²−2(dx·i+dy·j). It must equal zero exactly. A source start(1000,0), end(0.044721,999.999999), I/J(−1000,0) gives difference−0.000000032158 mm² and 60-digit Decimal radial mismatch1.6079e−11 mm: zero budget must reject, at both origin and translation(90000,90000). An exact3–4–5 offset circle (I/J−0.3,−0.4; endpoint displacement−0.6,−0.8) has exactly equal radii and must retain0.5 mm radius under translation. Positive source-deviation budgets and approved fuzzy-arc references retain their existing scope; arc fitting should occur relative to the start before translation back. Expectations/reviewer Codex,2026-10-13, from independent decimal arithmetic/specification; approved references unchanged.

## Invalid region segment review — 2026-10-13

The local Ucamco2026.05 §4.10.3 explicitly forbids zero-length line segments, proper self-intersection, partial overlap and self-touch outside specified horizontal/vertical paired cut-ins. Independent source-coordinate review found a nonzero-area crossing walk(0,0)→(4,0)→(1,3)→(4,3)→(0,1)→(0,0) previously accepted as material. Invalid input has no specified material: these cases must fail before EvenOdd assigns it a picture. Exact predicates must not depend on absolute coordinate translation or a clipping-grid epsilon. A6×6 outer boundary with a paired horizontal cut-in to the reversed2×2 inner boundary has area36−4=32 mm² and one hole; that valid topology must remain. Full-circle-only contours and zero-degree historical G74 arcs retain their separate documented semantics. Line checks also apply to line portions of mixed curved contours; this change does not claim a complete analytic arc/arc or arc/line self-intersection validator. Pair work is explicitly bounded at2000000 candidate pairs per contour. Mathematical/specification review Codex,2026-10-13; approved fixtures unchanged.

Valid cut-in additionally cross-checked with unrelated gerbv2.13.0: no diagnostics and its SVG retains the paired bridge and inner loop.  Reviewer Codex,2026-10-13; no existing golden replaced.

## Clipping-grid numerical review — 2026-10-13

Before implementation, independently computed integer-grid triangle offsets(0,0),(−13,33),(37,−94): signed twice-area1 grid², physical area0.5×10⁻¹² mm². Both origin and translated placements must fail the existing minimum-area gate of1 grid², rather than translation changing rejection into empty success. The permitted clipping range includes grid origin10¹⁴; exact integer coordinate round-trip was checked independently. Clipper's absolute-coordinate area products lose this cancellation. Local-coordinate area with an exact integer fallback near the threshold and local-origin Boolean evaluation must preserve decisions, orientation and integer boundaries under translation. Valid neighboring triangle offsets(0,0),(1,0),(0,2) have twice-area2 and must retain one component. Absolute floating-point source coordinates at extreme API ranges have representational uncertainty; exact analytical source contours remain authoritative and this is not a claim of arbitrary relative precision for sub-grid features at billion-millimetre offsets. Review Codex,2026-10-13; approved fixtures unchanged.

## Macro outline integrity review — 2026-10-13

A second source path shares the region rules: Ucamco2026.05 §4.5.1.6 requires primitive4 outline contours to obey §4.10.3. Independently specified the same proper-crossing walk as a five-edge outline primitive; prior interpreter accepted it with two components. It must fail aperture definition rather than assign unspecified material. Closed non-crossing triangle outline(0,0),(2,0),(0,2),(0,0) retains area2 mm²; the independently checked axial cut-in retains area32/one hole. Validation applies to the evaluated physical outline before rotation and does not change macro-expression arithmetic or approved macro fixtures. Reviewer Codex,2026-10-13, specification/analytical evidence above.

## Redundant region draw compatibility — 2026-10-13

Before implementation, independently checked a triangle (0,0)–(2,0)–(0,2) with three redundant linear D01 commands at (2,0). Their displacement is exactly zero: ignoring them preserves area2 mm², bounds(0,0)–(2,2), one component/no holes. Modern contour syntax forbids zero-length draws, so acceptance must remain a diagnosed compatibility exception, disabled by allowLegacySyntax:false. Independent Tracespace4.2.8/sharp renders are pixel-identical: base source SHA2568aa211ba2d610ef4aa2af22095a43e50f69a838e3fc2af62057e7bfd7e8dca41, variant a44fd1a7b1aef4f6996b11927918277595c381a0dbaff654a43cd4d2da420936, common RGBA SHA2561bc66e3d4fdcca5e6221f29ae9a356798d847921b311857107176808033690ec.  No epsilon, implicit closure, self-crossing repair or approved-source change is authorised by this exception.

## Exact paired region retraces — 2026-10-13

Before implementation, independently checked a closed triangle plus A→B→A straight retraces, including a pair across the contour's start/end. A path followed immediately by its exact reverse contributes zero winding/area. Removing only such paired line segments preserves area2 mm² and triangle material, without changing the source current point or accepting an open path. Compatibility mode may diagnose and remove these inert pairs; strict mode retains the specification rejection. Real cut-in hole boundaries, partial overlaps, crossings and curved return paths must not be simplified as spikes. Independent Tracespace4.2.8/sharp pixels match on a fixed physical viewport: base source SHA2568aa211ba2d610ef4aa2af22095a43e50f69a838e3fc2af62057e7bfd7e8dca41; interior-pair source34dae1c04c94f09858e915389360bc26778a1106de59776be2910c1e0c73ad55; cyclic-pair source3e90f1fbbae16e5386aa2b057797952adc96d56d99aca9570e2765ea0429bbc6; common RGBA92f9c67c2796435bfba71b24fa9daed78e90c391d69fe13ca1dcdd01f264ea9f.  Approved sources unchanged.

## Macro contour compatibility parity — 2026-10-13

Before implementation, independently checked primitive4 triangle outlines with a duplicate vertex, an adjacent exact reverse line pair and a cyclic reverse pair. These describe the same area2 mm²/bounds(0,0)–(2,2)/one component/no holes as the base triangle. Each zero-edge or reversed pair contributes zero winding; default compatibility may remove only these identities, with diagnostics, after explicit closure. Strict mode and genuine crossings/overlaps remain fatal; empty outlines must not become successful apertures. Independent Tracespace4.2.8/sharp fixed-viewport pixels are identical: base source SHA256f437aef95d5dcc8170b624c94481068c416808b5ea661f88e886dab5154eb63f; duplicate58e68b611c28a24093cce94acc860eb409b743c0885307ec88ee117a47b97072; interior-retrace e4264d6e8809d9de007d8d41107137088e4cf88ddf75d3c7e9b359ff19923761; cyclic-retrace d96cc47ee09d57d7e31ad86d33903245575caa7176ba58397e9af18488218f3f; common RGBA73bad92f3a8a451ecdd1f7f08ac9d16a8f38643a7b339c90104ec23d783e570d.  The initial rendering harness accidentally changed stroke-width while setting viewport width; corrected attribute matching established the comparison above. Approved references unchanged.

## Exact circular retrace compatibility — 2026-10-13

Before implementation, independently specified a triangle(0,0)–(10,0)–(0,10), area50 mm², with a semicircle from(10,0) to(10,10), centre(10,5), immediately followed by its exact reverse. Equal source centres/reversed endpoints/opposite directions and exact squared radii identify the same curve traversed twice in opposite directions: its winding and signed circular-sector terms cancel exactly. Opposite full-circle pairs likewise contribute zero. These identities may be removed only in diagnosed compatibility mode; strict mode retains rejection. Fuzzy fits, different centres and same-direction circular paths must not be cancelled. Snapshot rollback must remove all physical vertices added by the source arc, including full-circle midpoints. Cyclic pairs require the same identity proof and explicit original closure; source current position must remain unchanged. A same-centre pair in the same direction forms a disc, areaπ for radius1; different-centre opposite arcs through(0,0)/(2,0), centres(1,0)/(1,1), enclose areaπ/2−(π/2−1)=1 mm². Both must remain material. Reviewer Codex,2026-10-13; independent mathematics and Tracespace SVG curve-command inspection before code changes; existing golden sources unchanged.


The independent arc comparison recorded these source hashes: base source SHA256d88987e3111eebccc8a2d5988edbd1d44e0fa690d3a33f123d2c0cc8970fa318; semicircle-pair877821ab34b48237aad2b2bee540174744dfa3811ef484e378a263dd2a236435; full-pair1143d676588fc7695bc4abadce2b2781e059c37592920d8581b90148bace1610. Fixed-viewport source render material masks agree; librsvg produces113/114 faint antialias pixels along the zero-area curves (maximum alpha difference8/255), so raw pixels are not claimed identical. Tracespace SVG commands have identical radii/endpoints and opposite sweep flags; exact winding/sector cancellation is the numerical authority. This renderer artifact is supplemental evidence, not a tolerance repair or an approved golden change.

Codex, 2026-12-06. Stage 4 synthetic repeated annuli (region-integrity.test.ts). Reflection and rotation preserve radii. Scaling by three gives radii 3 and 1.5 mm, centres 10 mm apart, two holes and two components. Check radial extrema on straight chords within 0.0005 mm before and after regeneration. SHA-256 26d14c834c33c3f39f7f8e3dba1a4d9dd65b809374c49a15a85ebcc02e90e72e.

Codex, 2026-12-06. Region self-contact regression (§4.10.3). A lower semicircle centred at (3,6) mm with radius 3 mm touches the horizontal edge y=3 at its interior. Reject it. Lowering the edge by 1 µm gives a simple contour. SHA-256 60046ea11bed629c184cc3ed02729ce395ad2245cd400ee74a87af8efaa5157b.

Codex, 2026-12-06. Companion exact self-contact cases at (3,3) mm. Opposed radius 3 mm semicircles with centres 6 mm apart, then a vertex at the lower extremum of the upper arc. Both invalid. SHA-256 respectively b4b59f8bc192906802488063bc50da59eb0d452a1c767fb751ee177090face2c, 734f540d4c861b016ca8cc25c255c057b92e57e1a27d3e58249e460b6cffd4bd.

Codex, 2026-12-06. Strict contour clearance (§4.14.2). A 2 mm rectangle with width 500 nm violates the 1 µm parallel-edge requirement. Width 1000 nm meets it, area 0.002 mm². SHA-256 e152f256eb8c43f8e0a3a2c8b8d62b1ebe118985727e0a5fa5f28c41babc6ece.

Codex and Sol, 2026-12-06. Synthetic netlist checks in tests/unit/netlist.test.ts. Independent circle arithmetic gives a 0.3 mm ring around the coaxial bore and 1 mm clearance to the isolated land. Contact within 1 µm plus geometry uncertainty is inconclusive. UTF-8 SHA-256 hashes follow.

| Source | SHA-256 |
| --- | --- |
| Profile | 943dca13ddd6dbb10b26642ce21f45f7108b8d5bcc02fc1fd43d52c09be664af |
| Top | 59a674e932dc441d54c75877ab953d7d9a1afd8a5e87f7bc83982277c9e2a603 |
| Bottom | 7bb2fd5ae338f2c5372864efd4d6ebebac3d0f26ecdeb4231a4b8d9aa3ef7211 |
| Offset bottom | a832d1c8c40bae1bff52b09669fff01b3b2149012a9271761793fd7a7f714032 |
| Other net | 6e48422976b1181a70079ad92621e00ed424e06fd6402953cc09f49f8b4e1cac |
| Drill | ae7c0fa5e9314a0c25f2d588f9cea54f15630935284a40e569214ec590876dc2 |
| Partial contact | 665505bfd4459da0b014184c46af9a222ec45f33321d424b1a837d0733652239 |
| Adjacent N/C | 20b447f7c27e089d00dde68dfba3bd83a7c08879e8e87963b7da1871eb209778 |
| Repeated pin | a214c1fd94102afbaa02c45f9d20a1f0023c0691c4967cbaad08f14847028acf |

Codex, 2026-12-06. Official ZIP SHA-256 7e1e6bacdc24deb92fbf08940d37ccd26cff25fc9e5ca608b919d4d542d2698f, individual provenance in tests/fixtures/official/inventory.json. Two square boxes have two holes and two components. Each area is 25 + 20r + πr² − (5 − 2r)² mm² for r = 0.005 mm, total tolerance 0.00002 mm². Polarity probes in official-gerber.test.ts sample the rectangular pour, clear window and interior and rim of the 2.5 mm circular stroke. Check both original and regenerated images.

Codex and Sol, 2026-12-06. The independently authored worked-example generator and per-case expectations in tests/unit/spec-examples.test.ts have SHA-256 1ff177b1d52ad30660d0d2b975f673191dc3e09bd1cb474a7ed5579ea6008850. The diagnostic assertions now cover characteristics inherited by four courtyard draws and two pins. The source and physical expectations are unchanged. Component source SHA-256 197973c62df51c4780692544dd0d515c06da578925cd2e8ff3a0d13ddf5d8553. A 0.1 mm stroke around a 6 × 4 mm courtyard encloses two discs and a square. Area 2.1411937979737194 mm² within 0.002 mm², four components, one hole. The hexagon example allows 0.00001 mm² for 1 nm vertex quantisation. No approved golden changed.

Codex and Sol, 2026-12-06. Registration fixtures and expected outcomes in tests/unit/registration.test.ts, generator SHA-256 bba714ab27a5bd0d02d62622f83f43eb0a1d263a98198edc67e1533a0e118265. A 0.1 inch reference is 2.54 mm. The offset from (2,2) mm exceeds the 0.5 mm land radius. A coaxial backdrill must match nominal diameter and occupy a proper sub-span. Position and diameter tolerance 1 µm.

Codex, 2026-12-06. Extended netlist generator SHA-256 9cc357d669507f9c1cf9cd0c9cd5a131d5c6c34d60035ef3b94cd054505c4d6e. Two 1 mm lands 2 mm apart are electrically isolated when joined solely by an etched device. An overlapping ordinary trace must retain the short. A 0.2 mm straight slot of centreline length 0.2 mm has enclosing radius 0.2 mm, strictly inside both 0.5 mm lands.

Codex, 2026-12-06. The affine sweep in tests/unit/gerber-accuracy.test.ts (generator SHA-256 0bd17a8b53aebd0bdbd1382a23a19d7c70ba974d6ecb863b32b561f4c2478878) checks 240 combinations. Reflect, rotate and scale the off-centre aperture, then translate and convert to millimetres. The expected radius is 0.05 source units. Bound each extremum within 0.0005 mm and area error by the area of a 0.0005 mm outer annulus. Check one component without holes on both interpretations.

Codex, 2026-12-06. Additional checks on the same hashed official archive. Four disjoint transformed blocks each contain a ring, a disc and a bent stroke, giving 12 components and four holes. The drill example has 29 separate holes represented as dark disks with respective counts 8, 8, 2 and 11 and radii 0.07, 0.12, 0.215 and 0.11 mm. Check their summed circular area within 5 × 10⁻⁹ mm² on import and regeneration.

Codex, 2026-12-06. Two pairs of unit semicircles meet at the origin in one contour. Four incident circular edges without a linear cut-in are invalid. Splitting into two contours is valid. Source SHA-256 0c49c3fecfd63b06929c65224cb8e2d9d49af13ae5f22cdac5cdbcd04b7baa1b.

### Additional synthetic Gerber checks on 6 December 2026

Codex reviewed the analytical expectations. No approved golden changed. A 1 mm radius anticlockwise track starting on +X with a ±1 nm endpoint displacement in Y makes a short or nearly full sweep respectively. A 0.005 mm tool radius gives left extrema 0.995 mm and −1.005 mm within 0.0005 mm, with zero and one hole respectively. Two 1 × 0.001 mm strips have union area equal to their combined area less the overlap. A translated disc of radius 0.125 mm has area π/64 mm² and extrema at centre ± radius within 0.0005 mm. A 1 mm through-cut in a 3 × 2 mm region leaves two 1 × 2 mm pieces. The quadratic and cubic outline areas integrate to 16/3 and 9.6 mm², with combined sampling error below 0.01 mm². A circular cutout of radius 1 mm inside a 4 mm square has left clearance equal to its centre X minus 1 mm. Check 1 µm, 0.999 µm, tangency and a 0.1 mm crossing. Generator SHA-256 values follow.

- region-integrity.test.ts bcaa4266aa56a2834e30f6cd91dcd1c68810013e9ec2246f4d3c93f48f25719e
- gerber-export.test.ts 261f9fa29ab2ae79fa47db99fda49f56f1c0c615ca0729f01416eb1879cfdd99
- stencil-svg.test.ts bff3c84084d8d6aba2f241956f8d0426e186c9dccaff4b84658870f96b8b253c
- attribute-semantics.test.ts 0a006abbd23550c18a1c2334229f9c79669a352530a4fb0c34e2137deffa2a2b
- project.test.ts d0866821c6221c763b1253aca2aa1bf80940cf3520737d5d1327fd239926add5
- registration.test.ts bba714ab27a5bd0d02d62622f83f43eb0a1d263a98198edc67e1533a0e118265
- netlist.test.ts 9cc357d669507f9c1cf9cd0c9cd5a131d5c6c34d60035ef3b94cd054505c4d6e

### UTF-8 import and castellation registration

Codex, 2026-12-06. The [file and ZIP case](../tests/unit/zip.test.ts) uses a valid multibyte comment followed by a single circular flash of diameter 1 mm. The expected area is π/4 mm², with an absolute tolerance of 5 × 10⁻¹³ mm². Replacing continuation byte B5 with ASCII 41 after C2 makes the comment invalid UTF-8. The same corrupted bytes must fail as a loose file and as an archive member. SHA-256 for the valid and corrupted sources are `390330c7ca1141e0fa0a6d7e415bbf2747bfddffa3544c02744dfadfec59bde5` and `7470eae4b3889d50dbce6e7052c30cf00632e8cdd6ecd9289d00e64038d2afa6`.

Codex, 2026-12-06. The synthetic [castellation case](../tests/unit/registration.test.ts) uses a 6 × 4 mm board with a 0.5 mm radius circular cutout at (3, 2) mm. The centreline of the drawn left edge lies at X = 0 mm. The 0.2 mm radius bores centred at X = ±0.1 mm cross that edge by 0.1 mm. The bore at (3.4, 2) mm also crosses the cutout by 0.1 mm. Bores at X = 0.202 mm and X = 0.200 mm leave 2 µm clearance and exact tangency respectively. With a 1 µm margin these produce a mismatch and an inconclusive finding. The rectangular edge and cutout source SHA-256 is `b179d9306381802406ea2049909ca8515fff152c98220a8becb18eb5384422b3`. The crossing, clearance and tangency drill sources have SHA-256 `6070523e8222d8b50d0a179ea5629fe817ae9e739b3fc53dfd1ac3f6404d6968`, `41a9c60dd4842f49c9a6f764b9e86c6dcff68933e0008e307819c0f89c20eb52` and `d6c2193743a12af501d0c5b1e06829141d623490b5e4360bae009a4c1b7de2b7`.

### Painted and sliced copper pours

Codex, 2026-12-06. The synthetic [copper-pour cases](../tests/unit/attribute-semantics.test.ts) use exact rectangular area and parallel-line distance. A 4 × 4 mm square with a central 2 × 2 mm clearance has exactly 12 mm² of copper, one component and one hole. Four independently filled dark rectangles share sides and form the same clearance as the clear-region and horizontal cut-in controls. A 0.2 mm circular tool yields one component across eight horizontal strokes pitched at 0.1 mm. For the 45° strokes the corresponding perpendicular pitch is 0.1/√2 mm, also less than the tool diameter. Increasing the vertical pitch to 0.4 mm gives 0.4/√2 mm between centrelines, so all eight tracks are separate. The tests use exact counts and area for the integer-millimetre clearance.

| Synthetic Gerber source | UTF-8 SHA-256 |
| --- | --- |
| Four filled slices | `55b4f289264a46b6d2c0562bfce7de17e8b4532c9d5ad12b7c96a5806665b113` |
| Clear-region control | `57156ed0f9e3c4dc05dee5643cf6d3688acf398876c5169178a3f5b4e2c493b6` |
| Horizontal cut-in control | `bd801730ac975ddb6801613dd55d8dd2ac7863c653a7f1223e298cc71f21c43e` |
| Overlapping horizontal strokes | `e7ebd4b5e5319cb87805a1e5ca7d48b368d44e5d58172043ad6a7b0eb03d5d5e` |
| Overlapping diagonal strokes | `a192989a93cd05a07f4ba1e4ec68037c3b0c60004efeb29c903d7d5ce60b42b3` |
| Separated diagonal strokes | `30084c8fb1a8d1ea161dd2c53606b809618dc394bb54280c29cecd6f68123248` |

A separate strict-reader check generated 48 cases from integer 3-4-5 direction vectors. It used all quadrant and axis permutations at opposing X/Y datums of 0 and ±999,996 mm. Offsets of 0.1 mm and 0.3 mm along the perpendicular give one and eight components respectively for the 0.2 mm tool. All cases retained zero holes and produced an advisory only for the overlapping pitch.

### Narrow rectangular notches in Gerber regeneration

Codex, 2026-12-06. The [writer case](../tests/unit/gerber-export.test.ts) uses a 4 × 4 mm rectangle, a 0.5 × 0.5 mm side cut and a 0.000751 × 3 mm top cut. The independent area is 15.747747 mm², with one component and zero holes. The 1 nm grid retains the odd-width cut by placing its macro centre at a half word. Its independently perturbed width ranges from 0.251 µm to 1.251 µm. The separate 0.5 µm width control can collapse to zero.

Each rectangle edge moves at most 0.75 µm under independent ±0.5 µm changes to its centre ordinate and dimension. Two unrelated edges can therefore approach by at most 1.5 µm. The writer uses at least 2 µm of clearance and extends each cutter past the matched exterior edge by at least 2 µm. An independent rectangular-area oracle checked all 4,096 endpoint combinations for the 12 dimensions and centre ordinates. The strict reader retained one component and zero holes with area error at most 3 × 10⁻⁸ mm². The nominal unrotated Gerber source SHA-256 is `53829025a0025728e07cb7a328e6fca9cc86bb6672b82e24cf80ccba6927bc5e`.

An independent inch case used a 5.08 × 5.08 mm square and a 0.7366 µm wide notch, 29 words on the inch FS66 grid, cut to a depth of 3.81 mm. At X datums of ±1,016,000 mm, both profiles reproduced each boundary vertex within 1 nm and retained one component and zero holes. The independent area is 25.803593554 mm². The comparison allows 3 × 10⁻⁵ mm², which covers a 1 nm boundary displacement along the perimeter.

A separate pair of cuts on one side, 0.8 µm wide by 3 mm deep and 0.9 µm wide by 3.5 mm deep, leaves exactly 15.99445 mm² in a 4 × 4 mm square. Strict read-back agreed within 10⁻¹⁰ mm² when the cuts were isolated. The alternate placement with a 1.2 µm ligament was rejected because independent boundary perturbations can close a gap that small.

### Stencil paste footprint registration

Codex, 2026-12-06. The [stencil cases](../tests/unit/registration.test.ts) use independent circle and rectangle arithmetic. The copper disc has radius 0.5 mm, and the mask opening has radius 0.4 mm in both polarity representations. A 0.4 mm radius paste disc offset by 0.05 mm clears the CuDef edge by 0.05 mm. A 0.45 mm radius concentric paste disc fits the copper and extends 0.05 mm beyond the SMDef opening. A 0.6 mm radius disc or annulus extends 0.1 mm beyond the copper. For a 0.4 mm radius paste disc offset by 0.9 mm and 0.902 mm, the boundary gap is 0 and 2 µm respectively. The registration comparison uses a 1 µm margin. A 1.6 × 0.5 mm aperture centred between two 0.6 mm pads spaced 1 mm apart overlaps both.

| Synthetic Gerber source | UTF-8 SHA-256 |
| --- | --- |
| CuDef BGA copper | `590da8e774d9bc2461ec967a0f4618cc91cebe38f13c788fc00ffe204a08bdfa` |
| SMDef BGA copper | `c26edbe985b0bf35c7ccebc8050fd58171144eaaf8e121ca5428d221f83bdc07` |
| Negative mask | `f92f2a239a60e25f65d94e567a8ea9ab086b3660ad3aa51e78980f03c1d72272` |
| Overhanging SMDef paste | `7f72512814d4009fe4bc7b909b98db2e95b7fc4b106f69c89accc6f29713b006` |
| Negative paste | `1cf951164725ff85b65cecf353de2b56cf704c50c6f05d55f1457c9349598bb5` |
| Paste annulus | `8d4c5d08432863f0f158fb22fd85c614c89c0622218f2ff5fd2664c29ccfcdcc` |

A separate strict check rotates a 2 × 1 mm pad by 45° about (2, 2) mm. At (2, 2.1) mm a 0.25 mm radius paste disc clears the long edge by 0.25 − 0.1/√2 mm. A concentric 0.6 mm radius disc crosses the long edge by 0.1 mm. At (1.2, 2.8) mm the centre is 1.6/√2 − 0.5 mm from the nearest edge. A 0.7 mm radius disc still overlaps the pad and gets an advisory. A 0.6 mm radius disc is disjoint.

### Effective pad material after copper clears

Codex, 2026-12-06. The [surface registration cases](../tests/unit/registration.test.ts) use a nominal 2 × 1 mm pad centred at (2, 2) mm. A later clear removes the left half and leaves 1 mm². A prior clear leaves the full 2 mm². Restoring a separate 0.4 × 0.6 mm rectangle in the cleared half brings the surviving area to 1.24 mm² with two components. The right-side mask opening exposes the remaining right half and a left-side legend mark can only overlap after the left island is restored. A separate 4 × 4 mm pad with a central 2 × 2 mm clear and a 0.6 × 0.6 mm restored island retains 12.36 mm², two components and one hole. The exact rectangular expectations use an area tolerance of 5 × 10⁻¹³ mm² in the test.

| Synthetic copper source | UTF-8 SHA-256 |
| --- | --- |
| Clear after pad | `95b1f51e37082bc7a0383dff480941620a4d0e7112e2274f7dbd6436898ec3f1` |
| Clear before pad | `06167767c52212258c556813218496044955714b9c5efa5575e74ceb3a03711d` |
| Restored island | `d06c67af09ca9ee47d5afa8cd4c3360c6386ef9329e90020d6fc0f9c082ac530` |
| Fully erased pad | `e56f517d11048746c053ceec4b21e74cc71b13a2613ea426fd920fd814fcc417` |
| Nested restored island | `0375130f293893d863c6b903e195216682a1662f135101e4450652a52c74cc80` |

A separate normal-file import check translated the prior-clear, later-clear and restored cases to opposing X/Y datums of 0 and ±999,996 mm on the FS66 grid. Nine cases matched their expected area within 10⁻⁹ mm² and retained the expected component counts. Paste within the nominal left half produced an overhang advisory only when the later clear left that half empty.

Five strict-reader cases also used an annular footprint with radii 0.2 mm and 0.5 mm, obtained by clearing the centre of a circular pad. Its independent area is 0.21π mm², checked within 10⁻¹² mm². A 0.05 mm radius paste disc centred at X = 0.248, 0.250 or 0.252 mm overlaps the hole by 2 µm, touches it, or clears it by 2 µm respectively. The observed outcomes were an overhang advisory, an inconclusive finding and no finding. The concentric disc and a disc at X = 0.3 mm served as removed-area and contained controls.

### Electrical attribution inside aperture blocks

Codex, 2026-12-06. The [nested block cases](../tests/unit/netlist.test.ts) place two local terminal centres at (1, 0) and (1, −0.75) mm after the inner flash translation. The outer X mirror, 90° anticlockwise rotation, scale of two and translation by (2, 4) mm give (2, 2) and (3.5, 2) mm. Each pad has radius 0.5 mm. The 0.2 mm radius via rim contacts the first pad and the opposite copper. The gap between the two top-pad edges is 0.5 mm. Matching N1 gives continuity, a different assigned net produces a short, and assigning N3 from the isolated terminal also gives an open. The ordinary file import, verified X2 replay and reimport reproduce that result. UTF-8 source SHA-256 `8709a2fa406526dae2e2b3aeaff87fb769c7ac706837f79a2c6de7ff38015c11`.

A later clear sibling of radius 0.15 mm leaves an annular member whose inner edge is 0.05 mm inside the via rim. An independent step-and-repeat case starts with the rotated member at (2, 4) mm, repeats at a 3 mm X pitch, adds the image offset (1, −1) mm and rotates anticlockwise by 90°. Both placed circles and their member origins agree with (−3, 3) and (−3, 6) mm within 10⁻¹² mm. UTF-8 source SHA-256 `616b5b08c55fe393c6186a7713e2cd3080ab21381bd8afedd62e2369ed15f07b`.

A separate strict control places the annular terminal at (2, 2) mm via two 1 mm X translations and assigns the pin to an intermediate block flash. Its ordered dark and clear leaf shapes produce the same through connection and the same short when the opposite net differs.

### Castellated electrical contact after profiling

Codex, 2026-12-06. The [electrical cases](../tests/unit/netlist.test.ts) use independent circle and line intersections. A 0.2 mm radius bore centred on the straight profile X = 0 leaves an inboard semicircle of length 0.2π mm. A 0.5 mm radius land retains a 0.3 mm concentric ring. The same bore at (3.5, 2) mm crosses the 0.5 mm radius cutout centred at (3, 2) mm. Its rim point at angle θ has squared distance 0.29 + 0.2 cos θ mm² from the cutout centre. The board retains the arc where cos θ > −0.2. Both arrangements verify matched and conflicting nets and a displaced individual land. A 0.15 mm radius opposing pad centred 0.35 mm from the bore centre is tangent and gives an inconclusive result. An external copper bridge connects two lands in the source image and leaves separate copper islands after profiling.

The narrow profile X = ±0.125 mm retains two arcs of the 0.2 mm bore. Each arc has length 0.2 × [π − 2 arccos(0.625)] mm, approximately 0.270052613175 mm. Separate copper pads on either side of the bore contact these arcs. Normal file import verifies the two through connections without shorting them together. Changing the net on the positive Y arc yields one short on that arc.

| Synthetic Gerber source | UTF-8 SHA-256 |
| --- | --- |
| Narrow drawn board profile | `6ef7af670091371ac82d8c23315ce120d0819865dcdbb15505b065e82dae8fef` |
| Top paired-pad copper | `b0712be99563a6771056c5f1cc2b8e41b4635ad25785b164c568ab74ca7a3573` |
| Bottom paired-pad copper | `c691a4305f0abf286575d2abaea8d5b4161d06a923089ccd44b52ede4930c05f` |
| Castellated drill | `7e5a0598659a7cae0b341c8dd946c445831f41be4a4e64b5af0c6c1e4414b3d6` |

Independent strict read-back also verifies the cutout contact with a filled outer region and with a nonzero-width drawn outer centreline. In both controls a clear region defines the same circular cutout and the through-net remains continuous.

### Castellated contact at profile junctions

Codex, 2026-12-06. The [junction controls](../tests/unit/netlist.test.ts) split a straight X = 0 profile at the two rim points (0, 1.8) and (0, 2.2) mm of a 0.2 mm radius bore centred at (0, 2) mm. The surviving half-circle has length 0.2π mm. A control starts and closes the profile at (0, 2.2) mm. In the transverse corner case, the profile turns at (0, 2.2) mm and continues to (−0.25, 1.7) mm. The incident unit tangents project onto the outward bore normal as −1 and −2/√5. Solving the straight-segment equation gives the other crossing at (−0.16, 1.88) mm and a retained arc of approximately 0.813777574318 mm. A horizontal continuation from the same corner has zero radial slope at the junction and gives an inconclusive result. Nine normal-file import cases verified those outcomes at opposing X/Y datums of 0 and ±999,990 mm.

A 0.5 mm radius circular cutout centred at (3, 2) mm crosses the 0.2 mm radius rim centred at (3.62, 1.84) mm at (3.5, 2) mm, the shared endpoint of two quarter circles. The vector from the bore centre to the shared endpoint is (−0.12, 0.16) mm. The intersection is transverse to the cutout tangent. The full circle and clockwise and anticlockwise quarters give the same result.

Eighteen additional normal-import cases used those three circular constructions at coordinate datums of 0 and ±999,990 in each unit. The inch cases scale all nominal lengths by 25.4 mm per inch, preserving the geometric crossing. Every case retained the matched through-net.

| Synthetic profile source | UTF-8 SHA-256 |
| --- | --- |
| Straight split at zero datum | `85bba087484966ae33c6e222ffab7b98d8f9b6216c6efeccabca1e18dc3a9ca6` |
| Transverse corner at zero datum | `917e4d1e60fbe8dacf6f5da52597228e2a774d43a2b80a2691528a8a9e0150e6` |
| Tangent corner at zero datum | `a52bedd1dfbe83fb91480eeb772f910aa88b1ed23b95a14ea128253099541414` |
| Full circular cutout | `7c332c5c5832147d8e11ffbc85ecd16a3d8b28aff8482914da42b856d9ed2ef1` |
| Anticlockwise quarter-circle cutout | `fdcf4b24a1798eb924c86170bfbd0ab701aec8b37dbe55e04b43c1b0a08d10bb` |
| Clockwise quarter-circle cutout | `37dcd0a455a7223534be6724189bfcaca37f5481270e59f7dc029fb0d6d3d82f` |

### Macro grammar and repeated-object state

Codex, 2026-12-06. An independent recursive recogniser derived from the §3.5 expression, term and factor grammar agreed with the standalone parser for all 19,607 non-empty strings up to five characters over `1 + - x / ( )`. The [macro cases](../tests/unit/legacy-parser.test.ts) distinguish unary signs at expression starts from signs directly after binary operators, and check a single-line UTF-8 primitive-zero comment against a folded-comment rejection. A 2 × 10¹² assignment divided by 10¹² produces a 2 mm diameter disc, area π mm² and bounds (1, 2)–(3, 4) mm. The same initial scalar used directly as a diameter exceeds the physical limit. Division by an overflowing intermediate is rejected.

In the single-copy-axis SR cases, 10³⁰⁸ inches is an unused finite decimal. The active 0.1 inch pitch gives 2.54 mm of spacing between the two 0.254 mm radius discs, with area 2π × 0.254² mm². The [ordering case](../tests/unit/gerber-accuracy.test.ts) starts with an external square at (2, −3) mm and repeats a block containing a dark square at (0, 0) mm and a clear at (2, −3) mm. The four block copies start at (0, 0), (0, 3), (2, 0) and (2, 3) mm. Y-first order clears the external square and leaves the dark square at (2, 0) mm, giving exactly 4 mm². X-first order would erase the latter square and leave 3 mm². The final clear polarity remains in effect after SR and a fully specified flash can remove another square. The current point is undefined. Normal import and strict X1/X2 read-back passed for all four sources, with area agreement within 10⁻¹¹ mm² and exact topology.

| Synthetic Gerber source | UTF-8 SHA-256 |
| --- | --- |
| Large finite macro scalar | `4b6a0d007577e4294f873d480e8d6b363abef05db8318140d02670b339def1cf` |
| Unused Y pitch in inches | `1ff95cb63849b9e476da8bb9d43f81819a1660a6ce7907eb10224c8fa66e7078` |
| Unused X pitch in inches | `c791329d3b88b040a03d0175c33a649055b6926020a6487584d81a55484c82fb` |
| Ordered SR clear | `600955d33e2938c228a26f43b08e9d19aaeab8a3915371d16206da93a0cfffcb` |

Using the same 10³⁰⁸ inch pitch on either active axis would need an offset of 2.54 × 10³⁰⁹ mm. Both variants fail at the closing SR with a source-located resource diagnostic before any copies are allocated.

Twelve further strict macro cases divided 2 × 10ⁿ by 10ⁿ for n = 12, 18, 50, 150, 300 and 307 in both units. The result is a disc of radius 1 mm or 25.4 mm, with exact topology, radius agreement within 10⁻¹² mm and area agreement within 10⁻¹⁰ mm².

### Mixed profile cut-ins and cleared component pads

Codex, 2026-12-06. The [registration cases](../tests/unit/registration.test.ts) use a 4 × 4 mm region with a 2 × 2 mm square hole, plus a separate drawn rectangle. The paired cut-in from (0, 1) to (1, 1) mm contributes no physical edge. A 0.4 mm bore centred at (0.5, 1) mm is 0.5 mm from the nearest physical edge. Moving it to (1.1, 1) mm brings it within 0.1 mm of the hole edge. Both distances differ from the bore radius by more than the 1 µm registration tolerance. A second 0.4 × 0.4 mm cutout centred at (0.5, 1) mm crosses the bridge in two places and remains 0.3 mm from the nearest physical edges.

For pin registration, a 2 mm diameter clear centred on the 1 mm diameter attributed pad erases all its copper. Moving the clear centre from (2, 2) to (3.2, 2) mm leaves the pin position 0.2 mm outside the clear and preserves copper at the pin. A clear centred at (3, 2) mm puts the pin on the clear boundary. An attributed flash after the clear supplies a new pad, while an unlabelled flash supplies copper without a pin association.

| Synthetic Gerber source | UTF-8 SHA-256 |
| --- | --- |
| Mixed profile with horizontal cut-in | `8243d28bdbd966e5cf4ba558b51b6bba76da628ce3f31d68b6568b814b40e422` |
| Copper with fully erased component pad | `682b0506deba9a96f49d724aab7232b173b7955e924fa6170548e7a2375d709b` |

### Local MCP project workflows

The stdio integration test reuses Andy’s 2026-10-11 approval and source hashes for F004 and A001. It saves the F005 rectangle as a paste layer alongside the F004 ring and F006 inch circle. The source files retain their registered contents. Reviewed by Codex on 2026-12-08 against the fixture register and the following independent calculations.

- A 20 × 10 mm rectangle starting at (2, 4) mm reaches (22, 14) mm and has 200 mm² of material with zero holes. A 2 mm radius circle has area 4π mm², checked within 10⁻¹⁰ mm².
- The F005 rectangle has area 6 × 4 = 24 mm². A 5% area reduction leaves 22.8 mm², checked within 10⁻⁵ mm². The predicted extrema are (25.4 ± 3√0.95, 12.7 ± 2√0.95) mm, checked within 10⁻⁶ mm.
- F004 remains a 48 mm² ring with one hole. F006 retains its inch source and centre at (25.4, 12.7) mm. The original board bounds are (1, 1)–(28.4, 15.24) mm, checked within 10⁻⁹ mm. Both unedited layer geometries match the originals after saving and reopening.

The Node project round trip uses the same F004 source to check persistence through the browser Worker save adapter. The saved aperture edit and drawing definitions replay to the same material after reopening.

#### Aperture search, patterns and batch edits

The stdio test constructs a paste layer using the F005 dimensions and centre. It adds a second 6 × 4 mm flash 10 mm to the right, a 2 × 1 mm rectangle another 10 mm to the right, and a radius 1 mm circle a further 10 mm to the right. The synthetic source SHA-256 is `759272c12049e77e468b705017b032da91ed274ff757189d03bc783fb44ee41c`. Codex reviewed the calculations on 2026-12-09 using closed-form areas and translations. The approved F004 and F006 sources remain the accompanying layers.

- The two D10 rectangles have a combined area of 48 mm². Reducing each by 5% leaves 45.6 mm². The retained rectangle and circle bring the layer to 47.6 + π mm², within 2 × 10⁻⁵ mm².
- The library annulus has radii 1 and 0.5 mm, area 0.75π mm² and one hole. A 90° rotation carries its (0.5, 0) mm centre offset to (0, 0.5) mm. Area is checked within 10⁻¹⁰ mm² and placed bounds within 10⁻⁹ mm.
- A 0.75 mm inset on each side reduces a 6 × 4 mm rectangle to 4.5 × 2.5 mm, or 11.25 mm² within 10⁻⁸ mm². The same inset consumes the 2 × 1 mm rectangle, so the batch should report it as skipped and retain its original material.
