# Stencil preparation

Select complete openings on the active layer, then open **Stencil**. Canonical material is treated as stencil openings, not the metal sheet. Historical Gerber commands remain unchanged.

In **Edit**, choose an aperture modification using its glyph button. The selected mode is named below the buttons. Hover or focus a button for a description, and use the arrow keys to switch modes from the keyboard.

## Visual adjustment

For edge offset, retained dimensions, area reduction, boundary-inset panes and target dimensions, select **Edit drawing…**. The movable editor overlays the first included opening and its live result at a shared scale. Use the visibility controls to inspect either outline separately. Width and height arrows follow the recipe axes. Area reduction shows the original and result areas and marks the shorter side. Edge offset uses a schematic detail. The pane overlay shows the finished right-edge clearance and one gap between neighbouring panes, projected along the grid axes after clipping and coverage reduction. The editable inset and bridge fields set the initial dimensions. Set pane counts separately in **Grid layout**.

With no object selected, **Edit drawing…** and **Edit window panes…** use a labelled 6 × 3 mm placeholder aperture. Change the settings to see the result, then select a real opening to apply the same settings to the board. Copper-relative coverage still requires an explicitly paired copper opening.

Use **Close editor** to keep the draft. Apply waits for the checks on all included targets. **Replace shape** uses its existing settings in the inspector.

## Resize openings

Choose **Edge offset** (negative shrinks, positive enlarges), **Retained dimensions** (independent world X/Y percentages about each opening's bounds centre), or **Area reduction** (isotropic square-root scaling). An inset enlarges internal holes. Straight offsets use mitre joins with limit2; acute corners are clipped by that limit. General curves use bounded sampling; isolated circles remain exact. Anisotropic circles/arcs become sampled ellipses with reported uncertainty.

The millimetre and percentage fields are linked by default. Editing either field updates the equivalent value in the other field. When several openings are selected, the conversion uses the first included opening. The entered unit governs the edit across the selection, so a percentage scales each opening separately and a millimetre setting uses the same value in each opening’s working frame.

Enable **Add mm and %** in the editor footer to enter independent terms. Blank adjustment fields contribute zero. Edge offset adds a percentage of the original shorter side to the signed millimetre distance and applies the result to each boundary. Retained dimensions add signed millimetres to the percentage-derived width and height. Target dimensions add a percentage of the original width or height to the corresponding millimetre value. Area reduction applies the percentage first, then adjusts the shorter side by the entered millimetres while keeping the aspect ratio.

Preview shows removed material in red and inserted material in green. Review area, bounds, opening and hole counts, or choose **Show result**. Topology warnings and approximation affecting the edited openings or boundaries changed by the edit require acknowledgement before Apply. Existing approximation elsewhere on the layer stays out of the edit warnings. A geometry, selection or settings change invalidates the preview. Apply creates one undo transaction and bakes earlier editable definitions. Saved projects and exports retain canonical results. Stencil settings are currently session-local.

Limits:1–1000 selected openings; offset±1000 mm; retained dimensions above0% and up to1000%; area reduction0% to below100%; bounded geometry vertices and cancellable Worker execution. Unsupported/over-budget geometry fails explicitly.

Independent reference mathematics and unrelated ezdxf evidence: `tests/fixtures/stencil-preparation/manifest.json`, `scripts/reference/stencil_preparation.py`. No existing approved Gerber golden is changed.

## Window panes

Choose **Window panes with boundary inset**, then set rows, columns, bridge width and edge inset. Each distance can combine millimetres with a percentage of the original shorter side. Inset follows the physical boundaries, including concavities and holes. Enter a target coverage to choose how the editor adjusts the grid. **Shrink panes uniformly** reduces the centred windows. **Lock boundary inset** calculates the bridge width and requires multiple windows. **Lock bridge width** calculates the inset. The automatic field shows the value for the opening in the diagram, and the solver calculates it for each included opening using clipped area. On irregular outlines the inset search is bounded and can report that it found no matching inset. The target uses original opening area. Clipping can change the number of resulting windows.

Limits:100 rows/columns,1000 windows per opening and2000 grid windows per edit; multiple windows require positive bridges. Coverage solving is bounded to28 iterations. Preview/apply/undo/save/export use the resize contracts.

## Manufacturability checks

Choose **Inspect → Stencil checks…** to open the checks for the active layer in **Properties**. The starting profile assumes laser-cut stainless steel foil and Type 4 solder paste. Use the foil thickness, paste guidance and limits from your supplier for the actual job.

| Setting | Starting value | Basis |
| --- | --- | --- |
| Foil thickness | 0.127 mm (0.005 in) | Use the ordered foil thickness for release calculations. |
| Minimum area ratio | 0.66 | Published paste-release guideline for opening area divided by wall area. [Indium stencil design guidance](https://documents.indium.com/qdynamo/download.php?docid=645) |
| Minimum web | 0.15 mm at 0.127 mm foil | The greater of 0.15 mm and foil thickness + 0.015 mm. The allowance comes from published print trials and the floor is a conservative screening choice. [IPC-hosted print study](https://www.ipc.org/system/files/technical_resource/E7%26S27_02.pdf) |
| Minimum opening | 0.20 mm at 0.127 mm foil | The greater of 0.20 mm and 1.5 × foil thickness. The floor rounds up Indium’s 0.19 mm Type 4 rectangular-aperture guidance. Indium recommends 0.266 mm for squares and circles. Run **Analyse release** as well. [Eurocircuits aspect ratio guidance](https://www.eurocircuits.com/technical-guidelines/assembly-manufacturing-technology/solder-paste-data-preparation/) · [Indium powder and aperture guidance](https://documents.indium.com/qdynamo/download.php?docid=645) |
| Minimum opening area and corner angle | Off (0 mm² and 0°) | Enter these limits when specified for the job. Release depends on wall area as well as opening area. |
| Blank-edge clearance | 0 mm additional clearance | Define the actual rectangular blank in world millimetres. Openings outside it are flagged, and a positive limit adds the specified inside margin. |
| Rectangular blank | Off, with empty coordinates when enabled | Use the actual minimum and maximum X/Y in artwork coordinates. |

Foil thickness can be entered in millimetres (0.01 mm steps) or inches (0.001 in steps). Switching units preserves physical thickness. All other millimetre spinners step by 0.01 mm.

Manual limits appear in red with an **Override** label. Hover over the field or focus it to see why it is highlighted. Manually set web and opening limits stay fixed when thickness changes. Use **Restore automatic** to calculate them from thickness again. Save up to 20 named browser-local profiles. New profiles store which limits are automatic and profiles saved before this feature keep their fixed limits. Recipe snapshots capture the effective numeric limits for analysis.

Run checks off-thread. Click a current finding to select its openings and fit the view. Editing limits leaves the previous results in place and disables their controls until a rerun. Changing the artwork clears the previous results.

Stencil checks compare measured values directly with the limits by default. To include geometry tolerance and report **Uncertain** when a measurement overlaps a limit, set `stencilChecksUseGeometryTolerance: true` in [`gerber.config.ts`](../gerber.config.ts) and rebuild or restart as appropriate. This setting applies to **Run checks** and the before and after findings in edit analysis and reports. **Analyse release** uses its own uncertainty model.

Web checks use analytic line/arc closest boundary pairs with a witness segment that cannot cross intervening openings. Same-loop concave gaps in metal are considered. Hole-to-outer gaps inside opening material count as opening widths. Exact circles, rectangles and obrounds use the local width regardless of rotation. Other openings use world-axis span and non-adjacent boundary separations, which can miss narrow features. Corner checks can flag adjacent-edge taper on exact geometry.

Budgets:20000 boundaries,2million work steps,1000 unique findings and15 seconds. Exceeding a budget reports incomplete results and retains only labelled partial findings. The rectangular blank supports edge checks only, not arbitrary sheet connectivity or mechanical strength analysis.

## Thickness and release analysis

In **Release analysis** within the stencil checks, enter uniform foil thickness in mm and minimum area ratio, then choose **Analyse release**. The named local profile also stores thickness and ratio limits. Earlier profiles without those fields use the starting thickness and ratio.

Each connected opening reports area, total perimeter (including hole walls), wall area, nominal filled-opening volume and dimensionless area ratio. Ratio is `A/(P×t)`; nominal volume is `A×t`. Exact arcs use arc length. These follow the opening-area/wall-area definition in [Indium's stencil design reference](https://www.indium.com/blog/smt-stencil-design-formula-for-area-ratio-of-elongated-d/). Nominal volume does not predict deposited paste or transfer efficiency; the model assumes straight walls and the entered uniform thickness.

Exact boundaries include conservative grid intervals: below-limit, within-limit or uncertain. Approximate boundary error cannot establish an arbitrary perimeter bound, so these ratios remain explicitly unverified. Click a result to select/fit the opening; filter flagged results and page through100 rows at a time. Limits:10000 openings,200000 boundaries, thickness above0 and up to10 mm, ratio limit0–100. Analysis is cancellable and invalidated by geometry/settings changes. No geometry edit occurs.

## Editable aperture modifications

Modify apertures reviews either complete resolved openings or original D03 source occurrences. Review the selected items or a complete geometry search; source mode reviews one exact layer-local definition and individual indices/origins. Exclude unwanted candidates before preview. Source replay preserves overlapping retained flashes and later polarity operations. Material edits prevent appending source overrides; use resolved mode or adjust an existing operation. Named operations support adjust, enable/disable and undo/redo, and remain adjustable in saved projects without the local library.

Choose physical world axes or source-local axes (explicit angle for resolved material). Target dimensions and percentages use that frame; local source dimensions inherit scale. Edge offsets always use world mm. Basic rectangle/circle/rounded rectangle/obround and custom-library snapshots support rotation, centre/source-frame-origin anchor and offsets. Shape widths, heights and offsets use the original corresponding axis span for their percentage terms. Circle diameter and split gap use original width, and radius uses the original shorter side. Custom shapes retain their physical size unless Fit is explicitly selected. Shape replacement may remove original holes and requires topology review. Invalid radius/circle dimensions fail instead of clamping. The original-source commands remain historical.

Every **Replace Shape** pattern has an optional **Reduction first** step. It starts off. Turn it on and enter an area reduction from 0% to below 100%. The editor reduces the nominal size uniformly before generating the selected pattern. This includes dimensions entered in millimetres and custom library shapes. Placement offsets keep their original meaning. Preview and Apply handle both steps as one undoable edit.

**Actual coverage** shows replacement material area as a percentage of original opening area. Preview findings list coverage per opening. Enter **Target coverage (%)** to size each replacement to the requested share of its original opening material. **Scale proportionally** resizes the outline around its anchor. Rectangles, rounded rectangles and obrounds can also keep width or height fixed while solving the other side. The rounded rectangle keeps its entered radius with either axis lock. The greyed-out controls show which dimensions are fixed and update the calculated values for the first included opening as the live preview runs. Clear the target to restore the manual dimensions and Reduction first setting.

## Directional shapes

**Stencil → Replace Shape** lists every pattern. Home plate, Crown, V homebase and U are greyed out until you select two pads or complete pairs through Matching or Pick and place. Radius selections use the group membership on the active stencil layer. A shared pad must be resolved before using it in a paired modification. Both **Radius Inverted Home Plate** variants require solid pads with four long, perpendicular or parallel sides. Convex chamfered, faceted and rounded corners are supported. Each principal side can comprise several straight segments. Hover over a greyed-out option or highlight it with the arrow keys to see the reason for the current selection.

For pads with corner relief, the preset fits inside a centred rectangle with the pad's aspect ratio. Rounded corners use their straight chords as a conservative bound. If the layer reports geometric approximation, the fit reserves its recorded tolerance along each supporting line. The output keeps its analytic arcs and may be slightly smaller than the original pad. Coverage still uses the original pad area. Lower the target if it exceeds the fitted profile.

The **4 arcs** option uses two rounded notch corners. **3 arcs** uses one continuous circular notch with tangent joins. In **Replace Shape**, edit the two shoulder percentages, notch width and notch inset. The default face proportions are 20%–60%–20% and the default inset is 33%. The three face values must be positive and total 100%. Inset is measured along the facing axis and must be between 0% and 100%, exclusive. On shallow pads the three-arc joins can angle to preserve a circular notch at the requested inset.

**Inward** points the notches towards the other pad and **Outward** reverses them. Switching between the two variants keeps the entered percentages and facing. Use the live preview and Apply to review and record the edit.

Home plate has a truncated +X nose; crown has a full-height triangular end notch; V has a finite triangular mouth with shoulders; U has a rectangular notch. These are explicitly defined presets because manufacturer names vary. Depth combines millimetres with a percentage of the finished width, and nose/mouth combines millimetres with a percentage of the finished height. Crown always spans the full height. Review the directional end before preview. Rotation/flip operate before inherited source placement. Exact tangent corner fillets require a radius that fits every edge and a conservative feature-width limit; invalid combinations refuse. Split removes a centred vertical strip after rounding and must leave exactly two non-empty openings per target. Curved Boolean splits may require an acknowledged approximation.

For two targets enter/review the physical pair-axis angle, then choose inward/outward. The axis must align with distinct datums; symmetric pads do not infer component orientation. Per-target world direction overrides supersede shared rotation and compensate for source mirror/rotation. Clear overrides to return to shared settings. Direction and split settings survive project save/open. Preview foil thickness only provides nominal straight-wall volume, not predicted deposited paste; full profiles/reporting remain later stages.

Limits:32 operations per layer;1–1000 reviewed targets per operation; shape/target dimensions above0 and up to1000 mm, existing retained-dimension limit1000%; custom Fit retains that scaling limit. Source blocks/draw substitution, negative-image replay and baked provenance remain explicit refusals. Approximate patterns cannot be enlarged beyond their admitted error budget; this includes some rounded-and-split patterns under inherited scale above1. Native preserved arcs/straight shapes remain available where supported. Fixed world offsets remain physical; local values inherit source scale. References: STENCIL_MODIFICATIONS_REFERENCE.md.

## Advanced grids and copper coverage

In **Stencil Mod**, choose **Advanced window panes** and select **Edit window panes…**. Drag the title bar to move the editor, or focus **Centre** and use the arrow keys. The editor overlays the clipped panes on the original outline of the first included opening, using a shared scale in the rotated grid frame. Toggle either part of the overlay to inspect it separately. Set **Columns** and **Rows** in **Grid layout** by typing or using the − and + buttons. Edit webs, margins, corner radius and rotation beside their dimension arrows. Arrows measure the fitted grid after coverage adjustment. Dashed guides show the grid faces and corners before clipping. **Close editor** keeps the draft. **Apply window panes** commits the operation for the included targets once checks finish.

Advanced window panes uses independent horizontal and vertical webs and edge margins in a rotated grid field. Each web or margin can combine millimetres with a percentage of the original opening's span along the corresponding grid axis. The corner radius uses the shorter span for its percentage. Actual paste material, including holes, clips the grid. Margins are measured from the rotated bounds.

Enter target coverage to reveal **Coverage adjustment**. **Shrink panes uniformly** scales cells and corner radii about their fixed centres and shows the resulting grid dimensions alongside the editable inputs. Choose a web, margin or corner radius to calculate that dimension for each opening while holding the other settings fixed. The automatic field shows the current preview opening's value. Web solving requires neighbours on the corresponding axis. Use the original paste opening or explicitly paired copper area as the denominator. The solver verifies the clipped area and reports a failure when it cannot find a match within its bounded search. Preview also reports actual windows, world-axis span and bounded inter-opening gap, with incomplete measurements labelled. Limits are 100 rows or columns, 1000 cells per target and 2000 cells per operation. Uniform fitting uses up to 28 iterations. Single-dimension fitting uses up to 32 bisection steps and can sample additional points for a margin on an irregular outline.

Both pane modes keep **Actual coverage** visible in the Stencil footer, including when Target coverage is blank. The footer shows a dash until the first measurement and keeps the last measurement labelled while different settings are pending. Across multiple targets, the readout divides total clipped area by total original opening area. When every target has a reviewed copper pairing, the panel also shows the percentage of total paired copper area. Copper targets require an explicitly selected aligned layer/item for every target and a checked pairing review. Snapshots retain physical world coordinates and travel in project recipes. Changed live references must be reviewed again.

## Integrated analysis profiles

Each new recipe captures a named/revisioned profile containing foil thickness, area-ratio and manufacturing thresholds and optional rectangular blank. Loading a local profile explicitly copies its values; future local edits do not alter saved operations. Preview analysis identifies its immutable snapshot and profile. Settings/geometry changes invalidate results. Before/after area/perimeter include hole walls; nominal volume is area×thickness and aggregate ratio is A/(P×t). Minimum opening ratio is reported separately for segmented targets. Regular exact circles, rectangles and obrounds support narrow diameter/side divided by thickness; other shapes/rings/approximations show unavailable aspect.

Checks preserve partial/incomplete, uncertain and unverified results, plus skipped blank-edge/corner checks and unavailable copper references. A complete bounded calculation is not a manufacturing certification. Fit target shows the captured target geometry; it does not assert a unique connected-material owner for an overlapping source flash.

### Parameterised library recipes

With a preview ready, choose **Save as preset…** to name it and optionally add it to favourites. To use it, select openings on the active stencil layer, then right-click the canvas and choose **Stencil presets**. The triangle beside **Stencil presets** marks its submenu. Press Right Arrow on that item to open it with the keyboard. The menu shows up to five favourites and **More presets…** opens the searchable picker. From the command line, **STENCILPRESETS** opens the same picker. Enter in the search field previews the first result.

**Repeat last stencil edit** is in the canvas menu and available as **STENCILREPEAT**. It previews the parameters of the last successfully applied individual or multi-opening edit in the current project session. In **Preferences → Keyboard mappings**, assign canvas shortcuts for finding presets, repeating the last edit, or each of three direct preset slots. Choose the recipe for each slot in **Find stencil preset**. Slots point to saved recipes and use the current revision. Favourites and slots are browser-local preferences.

Quick actions open the Stencil panel and request a preview even when live preview is paused. Directional recipes can retain inward or outward facing. Each use rebuilds the pairs from the current selection, and copper-relative settings require fresh pairing. Review the result and choose **Apply** to make one undoable artwork edit.

Preview an opening, expand Reusable stencil recipes, load the library and save a named recipe. Customer and package-family labels are user-defined; for example a QFN thermal grid is a starting point requiring reviewed dimensions, coverage and foil thickness. Use copies parameters/profile; target IDs, copper references and world directions require fresh review. Edit details saves a new immutable revision. Custom material is embedded with provenance pins, so selected backups restore independently using Library → Backup. Existing applied project operations retain their snapshots. IndexedDB v2 upgrades existing records in place; close older tabs if blocked.

Under **Manage selected recipe**, hold Shift while clicking **Delete stencil recipe**, or press Shift+Delete while that button has focus, to skip the confirmation.

### Component/package rule batches

Use **Selected pad group** to load a complete group from Matching or Pick and place into the reviewed target IDs. Review those IDs, then assign component/package labels and explicit world body/pair axis and facing direction. A group shares its facing direction; use separate groups for differently facing pads. Supplied Gerber .C attributes can populate groups only after explicit review; no component/package identity is inferred from geometry. In resolved mode, existing complete boundary searches can supply reviewed geometry-rule candidates. Rule scope uses exact occurrence IDs, component/package labels or layer-local definition keys. Each Add rule copies current modification parameters/profile. Precedence is occurrence, component, package, definition/geometry; ties and overlapping assignments are conflicts. Dry-run lists every target, exclusions and overrides. Review the accepted set, preview, acknowledge and apply one undoable batch. Adjust/toggle saved batches here; assignments and immutable rule snapshots are saved inside the applied project operation. Unapplied drafts are not project data. Limit500 targets/64 rules/2000 generated cells. Optional external component-data readers remain separate work.

### Reports and manufacturing handover

Open detailed stencil report from a modification preview, batch preview or assignment dry-run. Filter/sort/page targets and assignments; Select/fit closes the report and fits/highlights that immutable target result. Unassigned targets fit their original operand. Full-layer findings use resolved IDs and are not attributed uniquely to overlapping source flashes. Minimum target-centre distance is a geometric observation; component pin pitch remains unavailable. Reports identify snapshot UUID, source/layer, recipe/rule/profile versions, physical units, thresholds, nominal volume, coverage denominators, uncertainty and skipped scopes. Bounded checks complete does not mean findings passed.

Set an optional project/report label, then download CSV or PDF. Both export every snapshot row, irrespective of the filter, including exclusions and unavailable metrics. CSV retains UTF-8 text and neutralises spreadsheet formula prefixes. PDF uses A4 pages with measured wrapping; unsupported Unicode is preserved as code-point escapes because standard PDF fonts have a limited character set. Changing artwork/settings cancels stale preview/download work. Reopen/adjust a saved operation to regenerate its report; reports are not the artwork PDF.

Step-region thickness and wall-taper fields are manufacturing notes only, saved with the operation/project and reproduced in reports. Neither 2D contours nor uniform straight-wall volume/ratio calculations encode regional thickness or taper. No coating, laser toolpath, mechanical-strength, transfer-efficiency or yield certification is supplied.

Use existing Export visible Gerber/SVG/DXF/PDF for canonical artwork. Export ZIP with individual arrangement keeps each layer separate; review visibility before exporting. Resolved Gerber exports material regions, without promising original apertures or object metadata. 

Resolved local-axis rules use the explicitly reviewed world body axis as local X; source-flash rules retain their captured aperture placement. No geometry-match transform silently establishes a component-facing direction. Source draw/block/region operands are excluded from flash assignment and their count is recorded in reports.

Assignment-only reports precede geometric acceptance: ready candidates can be checked in the dry-run table, but report acceptance flags/metrics remain unset until Preview accepted rule batch. Limits are1000 modification targets or500 batch targets,64 rules and2000 generated cells. Batch whole-layer checks evaluate the first eight distinct profile snapshots and explicitly flag any further scope as skipped. Report downloads are limited to8 MB; printable PDFs additionally cap100000 lines,2000000 characters and500 pages.

Adjusting a saved batch loads its immutable setup and accepted subset. Run Dry-run rule assignments before previewing; previously excluded targets remain unchecked, and can be deliberately included after review. Geometry admission stays in the cancellable Worker.
