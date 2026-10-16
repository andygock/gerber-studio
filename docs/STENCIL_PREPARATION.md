# Stencil preparation

Select complete openings on the active layer, then open **Stencil**. Canonical material is treated as stencil openings, not the metal sheet. Historical Gerber commands remain unchanged.

## Resize openings

Choose **Edge offset** (negative shrinks, positive enlarges), **Retained dimensions** (independent world X/Y percentages about each opening's bounds centre), or **Area reduction** (isotropic square-root scaling). An inset enlarges internal holes. Straight offsets use mitre joins with limit2; acute corners are clipped by that limit. General curves use bounded sampling; isolated circles remain exact. Anisotropic circles/arcs become sampled ellipses with reported uncertainty.

Preview shows removed material in red and inserted material in green. Review area, bounds, opening/hole counts and topology warnings, or choose **Show result**. Disappearance, splitting, merging and approximation require acknowledgement before Apply. A geometry/selection/settings change invalidates the preview. Apply creates one undo transaction and bakes earlier editable definitions; saved projects and all exports retain canonical results. Stencil settings are currently session-local.

Limits:1–1000 selected openings; offset±1000 mm; retained dimensions above0% and up to1000%; area reduction0% to below100%; bounded geometry vertices and cancellable Worker execution. Unsupported/over-budget geometry fails explicitly.

Independent reference mathematics and unrelated ezdxf evidence: `tests/fixtures/stencil-preparation/manifest.json`, `scripts/reference/stencil_preparation.py`, `docs/milestones/M16.md`. No existing approved Gerber golden is changed.

## Window panes

Choose **Window panes**, rows/columns, bridge width and edge inset. The world-axis grid is clipped to the actual inset opening, including concavities and holes. Inset applies to physical boundaries. Optional target coverage reduces centred window dimensions until measured clipped area reaches the target; unattainable targets fail explicitly. The percentage uses original selected opening area, not copper area. Clipping can change window counts, shown in preview.

Limits:100 rows/columns,1000 windows per opening and2000 grid windows per edit; multiple windows require positive bridges. Coverage solving is bounded to28 iterations. Preview/apply/undo/save/export use the resize contracts.

## Manufacturability checks

Open **Checks** for the active layer. Enter minimum web, opening span/boundary width, area, corner angle and blank-edge clearance. Initial numbers are editable starting values, not endorsed process rules. Save up to20 named local profiles containing scalar limits and optional rectangular blank bounds; profiles are browser-local, outside project files. A zero threshold disables that check. Blank-edge checks require an explicit world-mm blank.

Run checks off-thread; click a finding to select its openings and fit the view. Values include boundary uncertainty; near-limit results are **Uncertain**, not definite failures. Geometry/limit changes invalidate findings. No artwork changes occur.

Web checks use analytic line/arc closest boundary pairs with a witness segment that cannot cross intervening openings. Same-loop concave gaps in metal are considered; hole-to-outer gaps inside opening material are opening widths, not metal webs. Opening checks include world-axis span and non-adjacent boundary separations. Adjacent-edge taper is handled by corner checks, not an exhaustive medial-axis calculation. Original corner angles are not asserted for approximated geometry; this skipped scope is explicit. Checks are not a complete manufacturing certification.

Budgets:20000 boundaries,2million work steps,1000 unique findings and15 seconds. Exceeding a budget reports incomplete results and retains only labelled partial findings. The rectangular blank supports edge checks only, not arbitrary sheet connectivity or mechanical strength analysis.

## Thickness and release analysis

In **Checks → Release analysis**, enter uniform foil thickness in mm and minimum area ratio, then **Analyse release**. The named local profile also stores thickness and ratio limits; earlier profiles receive defaults. The initial0.1 mm/0.66 values are editable starting values, not universal process approval.

Each connected opening reports area, total perimeter (including hole walls), wall area, nominal filled-opening volume and dimensionless area ratio. Ratio is `A/(P×t)`; nominal volume is `A×t`. Exact arcs use arc length. These follow the opening-area/wall-area definition in [Indium's stencil design reference](https://www.indium.com/blog/smt-stencil-design-formula-for-area-ratio-of-elongated-d/). Nominal volume does not predict deposited paste or transfer efficiency; the model assumes straight walls and the entered uniform thickness.

Exact boundaries include conservative grid intervals: below-limit, within-limit or uncertain. Approximate boundary error cannot establish an arbitrary perimeter bound, so these ratios remain explicitly unverified. Click a result to select/fit the opening; filter flagged results and page through100 rows at a time. Limits:10000 openings,200000 boundaries, thickness above0 and up to10 mm, ratio limit0–100. Analysis is cancellable and invalidated by geometry/settings changes. No geometry edit occurs.

## Editable aperture modifications

Modify apertures reviews either complete resolved openings or original D03 source occurrences. Review the selected items or a complete geometry search; source mode reviews one exact layer-local definition and individual indices/origins. Exclude unwanted candidates before preview. Source replay preserves overlapping retained flashes and later polarity operations. Material edits prevent appending source overrides; use resolved mode or adjust an existing operation. Named operations support adjust, enable/disable and undo/redo, and remain adjustable in saved projects without the local library.

Choose physical world axes or source-local axes (explicit angle for resolved material). Target dimensions and percentages use that frame; local source dimensions inherit scale. Edge offsets always use world mm. Basic rectangle/circle/rounded rectangle/obround and custom-library snapshots support rotation, centre/source-frame-origin anchor and offsets. Custom shapes retain their physical size unless Fit is explicitly selected. Shape replacement may remove original holes and requires topology review. Invalid radius/circle dimensions fail instead of clamping. The original-source commands remain historical. Legacy resolved resize/window panes remain available in their own section.

## Directional shapes

Home plate has a truncated +X nose; crown has a full-height triangular end notch; V has a finite triangular mouth with shoulders; U has a rectangular notch. These are explicitly defined presets because manufacturer names vary. Depth is in mm or a percentage of width; nose/mouth is in mm or a percentage of height. Crown always spans the full height. Review the directional end before preview. Rotation/flip operate before inherited source placement. Exact tangent corner fillets require a radius that fits every edge and a conservative feature-width limit; invalid combinations refuse. Split removes a centred vertical strip after rounding and must leave exactly two non-empty openings per target. Curved Boolean splits may require an acknowledged approximation.

For two targets enter/review the physical pair-axis angle, then choose inward/outward. The axis must align with distinct datums; symmetric pads do not infer component orientation. Per-target world direction overrides supersede shared rotation and compensate for source mirror/rotation. Clear overrides to return to shared settings. Direction and split settings survive project save/open. Preview foil thickness only provides nominal straight-wall volume, not predicted deposited paste; full profiles/reporting remain later stages.

Limits:32 operations per layer;1–1000 reviewed targets per operation; shape/target dimensions above0 and up to1000 mm, existing retained-dimension limit1000%; custom Fit retains that scaling limit. Source blocks/draw substitution, negative-image replay and baked provenance remain explicit refusals. Approximate patterns cannot be enlarged beyond their admitted error budget; this includes some rounded-and-split patterns under inherited scale above1. Native preserved arcs/straight shapes remain available where supported. Fixed world offsets remain physical; local values inherit source scale. References: STENCIL_MODIFICATIONS_REFERENCE.md.

## Advanced grids and copper coverage

Advanced window panes uses independent horizontal/vertical webs and edge margins in a rotated grid field. The field is clipped against actual paste material, including holes. Margins refer to the rotated bounds, not a general boundary inset. Target coverage shrinks cells and corner radii homothetically about fixed centres; impossible targets fail. Preview reports actual windows, world-axis span and bounded inter-opening gap; incomplete measurements remain labelled. Limits:100 rows/columns,1000 cells per target and2000 per operation,28 solver iterations.

Original coverage divides by the original paste opening. Copper coverage requires an explicitly selected aligned layer/item for every target and a checked pairing review; no registration or copper inference occurs. Snapshots retain physical world coordinates and travel in project recipes. Changed live references must be reviewed again; saved project snapshots remain self-contained. Both percentages are labelled separately.

## Integrated analysis profiles

Each new recipe captures a named/revisioned profile containing foil thickness, area-ratio and manufacturing thresholds and optional rectangular blank. Loading a local profile explicitly copies its values; future local edits do not alter saved operations. Preview analysis identifies its immutable snapshot and profile. Settings/geometry changes invalidate results. Before/after area/perimeter include hole walls; nominal volume is area×thickness and aggregate ratio is A/(P×t). Minimum opening ratio is reported separately for segmented targets. Regular exact circles, rectangles and obrounds support narrow diameter/side divided by thickness; other shapes/rings/approximations show unavailable aspect.

Checks preserve partial/incomplete, uncertain and unverified results, plus skipped blank-edge/corner checks and unavailable copper references. A complete bounded calculation is not a manufacturing certification. Fit target shows the captured target geometry; it does not assert a unique connected-material owner for an overlapping source flash.

### Parameterised library recipes

Preview an opening, expand Reusable stencil recipes, load the library and save a named recipe. Customer and package-family labels are user-defined; for example a QFN thermal grid is a starting point requiring reviewed dimensions, coverage and foil thickness. Use copies parameters/profile; target IDs, copper references and world directions require fresh review. Edit details saves a new immutable revision. Custom material is embedded with provenance pins, so selected backups restore independently using Library → Backup. Existing applied project operations retain their snapshots. IndexedDB v2 upgrades existing records in place; close older tabs if blocked.

### Component/package rule batches

Review target IDs above, then assign component/package labels and explicit world body/pair axis and facing direction. A group shares its facing direction; use separate groups for differently facing pads. Supplied Gerber .C attributes can populate groups only after explicit review; no component/package identity is inferred from geometry. In resolved mode, existing complete boundary searches can supply reviewed geometry-rule candidates. Rule scope uses exact occurrence IDs, component/package labels or layer-local definition keys. Each Add rule copies current modification parameters/profile. Precedence is occurrence, component, package, definition/geometry; ties and overlapping assignments are conflicts. Dry-run lists every target, exclusions and overrides. Review the accepted set, preview, acknowledge and apply one undoable batch. Adjust/toggle saved batches here; assignments and immutable rule snapshots are saved inside the applied project operation. Unapplied drafts are not project data. Limit500 targets/64 rules/2000 generated cells. Optional external component-data readers remain separate work.

### Reports and manufacturing handover

Open detailed stencil report from a modification preview, batch preview or assignment dry-run. Filter/sort/page targets and assignments; Select/fit closes the report and fits/highlights that immutable target result. Unassigned targets fit their original operand. Full-layer findings use resolved IDs and are not attributed uniquely to overlapping source flashes. Minimum target-centre distance is a geometric observation; component pin pitch remains unavailable. Reports identify snapshot UUID, source/layer, recipe/rule/profile versions, physical units, thresholds, nominal volume, coverage denominators, uncertainty and skipped scopes. Bounded checks complete does not mean findings passed.

Set an optional project/report label, then download CSV or PDF. Both export every snapshot row, irrespective of the filter, including exclusions and unavailable metrics. CSV retains UTF-8 text and neutralises spreadsheet formula prefixes. PDF uses A4 pages with measured wrapping; unsupported Unicode is preserved as code-point escapes because standard PDF fonts have a limited character set. Changing artwork/settings cancels stale preview/download work. Reopen/adjust a saved operation to regenerate its report; reports are not the artwork PDF.

Step-region thickness and wall-taper fields are manufacturing notes only, saved with the operation/project and reproduced in reports. Neither 2D contours nor uniform straight-wall volume/ratio calculations encode regional thickness or taper. No coating, laser toolpath, mechanical-strength, transfer-efficiency or yield certification is supplied.

Use existing Export visible Gerber/SVG/DXF/PDF for canonical artwork. Export ZIP with individual arrangement keeps each layer separate; review visibility before exporting. Resolved Gerber exports material regions, without promising original apertures or object metadata. Stage4–8 native report/artwork/backup/project evidence and independent readbacks are recorded in tests/e2e/stencil-stages-4-8-browser-evidence.json.

Resolved local-axis rules use the explicitly reviewed world body axis as local X; source-flash rules retain their captured aperture placement. No geometry-match transform silently establishes a component-facing direction. Source draw/block/region operands are excluded from flash assignment and their count is recorded in reports.

Assignment-only reports precede geometric acceptance: ready candidates can be checked in the dry-run table, but report acceptance flags/metrics remain unset until Preview accepted rule batch. Limits are1000 modification targets or500 batch targets,64 rules and2000 generated cells. Batch whole-layer checks evaluate the first eight distinct profile snapshots and explicitly flag any further scope as skipped. Report downloads are limited to8 MB; printable PDFs additionally cap100000 lines,2000000 characters and500 pages.

Adjusting a saved batch loads its immutable setup and accepted subset. Run Dry-run rule assignments before previewing; previously excluded targets remain unchecked, and can be deliberately included after review. Geometry admission stays in the cancellable Worker.
