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
