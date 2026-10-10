# M00 independent reference review packet

Prepared 2026-10-11. **Status: approved by Andy, 2026-10-11.** The coding agent prepared evidence; Andy supplied the reviewer name in response to the explicit approval request for F001–F006/A001. No disputes were reported. The approval record and reviewed source/expected hashes are frozen in `tests/fixtures/reference/approval-m00.json`.

![Reference comparison: Tracespace and analytical SVG](../../tests/fixtures/reference/review-sheet.png)

The left column is rendered from the Gerber source by unrelated `gerber-to-svg` 4.2.8, rasterised by sharp 0.35.5/librsvg. The right column is constructed directly from mathematical shape definitions by Python, with no production package imports. A001 uses Tracespace's raw layer geometry scaled from each source unit into a common millimetre frame; it retains two distinct groups without translations.

| ID | Expected physical truth | Evidence |
| --- | --- | --- |
| F001 | Centre (5,4) mm; radius 1 mm; bounds (4,3)–(6,5); area π mm²; no holes | Circle in both renderings; exact independent bounds |
| F002 | 4 × 2 mm at (5,5); bounds (3,4)–(7,6); area 8 mm²; no holes | Rectangle in both renderings |
| F003 | Circular diameter 1 mm swept (1,1)–(3,1); bounds (0.5,0.5)–(3.5,1.5); area 2+π/4 mm² | Capsule; DXF closed polyline with two exact semicircle bulges |
| F004 | Outer square (1,1)–(9,9), clear square (3,3)–(7,7); area 48 mm²; one hole | Clear centre in both renderings; two opposite-winding DXF boundaries |
| F005 | 6 × 4 mm at (25.4,12.7); bounds (22.4,10.7)–(28.4,14.7); area 24 mm² | Millimetre layer A |
| F006 | Diameter 0.2 inch = 5.08 mm at (1,0.5) inch = (25.4,12.7) mm; radius 2.54 mm; area π×2.54² mm² | Inch layer B, independently scaled |
| A001 | Two layers with shared centre (25.4,12.7); union bounds (22.4,10.16)–(28.4,15.24) mm | Orange circle and blue rectangle share centre; archive bytes equal the two source files |

`tests/fixtures/manifest.json` records full SHA-256 hashes of inputs, expected JSON, analytical SVG/DXF, independent SVG/PNG, parser audit and review sheet. `reference/viewer-evidence.json` records exact source hashes, versions, options, source units, independent bounds and zero warnings. Seed source provenance: project-authored analytical examples supplied with the planning kit, no third-party board designs. Reference code/assets are project-generated; original seed licence has not been supplied, so no external package/publication claim is made.

## Independent measurements and validation

- `pnpm test:reference`: manifest schema/checksums; independent reconstruction of all six source command programmes; reproducible analytical SVG/DXF rebuild; second high-precision Decimal calculation for all areas; supplied expected bounds/topology; physical SVG dimensions; archive/source equality and mixed-unit centre/union bounds.
- `pnpm test:dxf`: ezdxf 1.4.3 read-back; AC1027/R2013; INSUNITS=4; zero audit errors **and fixes**; model-space bounds, areas and exact circle/bulge/closed-boundary geometry.
- Independent Gerber viewer bounds agree to 1e-8 mm. No raster comparison is presented as a precision or topology oracle. No CAD GUI interoperability check performed in M00; that remains M05.
- Invalid syntax and legacy 2.4 coordinate cases have manually tabulated command expectations under `tests/fixtures/syntax/`; production-parser tests remain M01/M02.

## Draft baseline corrections and disagreements

The original sources used FS24, which describes four decimal places. The 2026.05 PDF §4.2.2 requires six. All six draft sources now use FS26 with coordinate integers multiplied by 100, retaining identical physical coordinates and aperture sizes. F003/F004 also have explicit G01 before drawing; the independent renderer initially warned about assumed linear plotting. A001 was rebuilt from corrected F005/F006 with a fixed ZIP timestamp. Old full hashes are in the initial Git baseline (`main` at e6a955e); new full hashes are in the manifest. Numerical expected JSON was not changed.

An overly broad first migration attempt modified format and aperture fields as well as operation coordinates. Independent source reconstruction and viewer bounds checks rejected it; the migration was restricted to operation lines and all inputs were repaired and revalidated before recording references. This was a tooling defect, not a baseline approval or an accepted geometry change.

The official downloaded EBNF advertises a 2022.02 grammar and fixes decimals to 5; the current PDF fixes decimals to 6. Record this upstream disagreement rather than rewriting or trusting the older grammar. Current seed syntax follows the 2026.05 PDF. Corpus inventory and hashes are in `tests/fixtures/official/inventory.json`; the downloads stay local because redistribution rights have not been assessed.

## Approval record

The user was asked to review this packet and confirm approval/disputes for **F001–F006 and A001**, with reviewer identity. The reply was **“Andy”**, recorded as approval under reviewer Andy on 2026-10-11. `reference/approval-m00.json` records that response and the exact reviewed input/expected hashes. Expected JSON review metadata and the manifest now record approval; mathematical geometry and prepared viewer assets were not changed. The sheet's DRAFT labels and viewer evidence's pending fields record the preparation state before review; current approval authority is this record and the manifest. No coding-agent approval was substituted.
