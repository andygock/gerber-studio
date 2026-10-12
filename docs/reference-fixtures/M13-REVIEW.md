# Independent PDF reference approval — 2026-10-13

Reviewer: Codex parent, with completed read-only GPT-6 Luna mathematical review. Status: approved for the documented PDF scope before production exporter implementation.

`scripts/reference/pdf_reference.py` imports ReportLab and pypdf only; it neither imports production packages nor reads converter outputs. Five separately constructed PDFs were read back with unrelated pypdf; page sizes agree within 0.00001 mm. `tests/fixtures/pdf/cases.json` freezes their SHA-256 hashes. Ring F004: 8×8 minus 4×4 = 48 mm². Circle F006: radius 0.1×25.4 = 2.54 mm, area πr², diameter 14.4 points. A001: F005/F006 centre (25.4,12.7) mm, union bounds (22.4,10.16)–(28.4,15.24); red rectangle then 50% blue circle retain distinct layer filling. Nested F014: 100−36+4 = 68 mm². Independently specified touching square holes: 64−4−4 = 56 mm²; shared vertex changes no interior area. Existing approved Gerber references remain frozen.

PDF coordinates and canonical geometry both use Y-up. Page translation is subtraction of the common lower bound, not a separate origin reset per layer. Physical conversion is exactly the rational 72/25.4 points/mm. Negative translations and paper placement can be validated by those same independent dimensions and fixed pixel locations.

## Cubic evidence and contract

PDF has cubic paths rather than native circular arcs. For sweep δ≤π/2 on a unit circle, set k=(4/3)tan(δ/4), P0=(1,0), P1=(1,k), P2=(cosδ+k sinδ,sinδ−k cosδ), P3=(cosδ,sinδ). The squared radius is a degree-six Bernstein polynomial with coefficients

q[m] = Σ(i+j=m) C(3,i)C(3,j)/C(6,m) · dot(P[i],P[j]).

The non-negative Bernstein basis sums to one, hence |radius²−1|≤max|q[m]−1|=E. Since |radius−1|=|radius²−1|/(radius+1), radial error≤E, or R·E mm at radius R. This is a conservative vector bound, not a raster tolerance. Quarter-circle E≈0.0058874503; subdivision reduces the bound. Allocate half the fixed 0.0001 mm PDF curve budget to this bound, reserving the remainder for floating-point arithmetic with explicit coordinate guards. Split at cardinal angles before subdivision so cubic control hulls remain within analytic axis bounds. Endpoint tangent controls keep CW/CCW, major sweeps and closure; exact source endpoints are retained.

Independent Python computes Bernstein coefficients and sampled radial distances without importing exporter code. Later output checks inspect emitted cubic controls and actual radial samples with pypdf, while Poppler rendering compares these unrelated ReportLab references. ReportLab circle rendering is a visual reference only: it does not establish the exporter's 0.0001 mm numerical curve guarantee. Source geometry uncertainty and PDF conversion uncertainty are distinct and additive; no exact-circle PDF or broad manufacturing accuracy claim follows.

## Review evidence

PASS: independent mathematical source/reference review and five ReportLab/pypdf page-box readbacks. Poppler visual/reference-output comparison, production vector controls, paper layout and native downloads are implementation gates and remain pending. Dependency pdf-lib 1.17.1 was published in 2021, eligible under unchanged pnpm minimumReleaseAge; no override used. No existing approved reference changed.

Final M13 verification: twelve production vector/page cases, five unrelated Poppler reference comparisons and seven native PDF/ZIP download readbacks pass, including emitted Bernstein bounds, signed sweeps and fit/actual placement matrices. Frozen reference construction used ReportLab 4.4.9/pypdf 6.10.0; production readback uses pypdf 6.12.2 and Poppler 26.07.0. Generator reruns now write only ignored `artifacts/pdf-reference-candidate`; existing approved references/hashes cannot be replaced by that command.
