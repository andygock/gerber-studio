# Project progress

**Status:** IN_PROGRESS
**Active milestone:** M05
**Last completed milestone:** M04
**Current branch:** milestone/M05
**Last verified tag:** milestone/M04
**Last updated:** 2026-10-11 (Australia/Sydney)

M05 production exporter and UI are buildable. Separate checkpoint history is preserved by guarded fast-forward completion, per Andy’s latest instruction. Prior commits are unchanged. Twenty-four independently constructed DXF references were audited and frozen before production changes; actual outputs pass all 24 physical-boundary/area/topology/audit comparisons plus four grouped mixed-unit exports. HATCH uses normal odd parity with exterior/hole/island paths; closed CIRCLE/LWPOLYLINE outlines retain exact bulges. Units rescale coordinates, layers have deterministic case-insensitive unique sanitised names and preserve absolute alignment.

Executed: package build PASS; production build PASS; workflow regression suite nine tests PASS; focused DXF tests PASS after replacing a float string assertion with a physical numeric comparison. A CAD command-line import through available OpenSCAD preserved the nested-island outline’s three contours and 10 x 10 mm dimensions. OpenSCAD explicitly does not support HATCH; filled mode is validated through ezdxf. LibreCAD attempts stopped immediately on Andy’s instruction and will not resume. No GUI CAD check claimed.

Checkpoint 927b168 is saved. Real browser nested-island inch HATCH and grouped/per-layer downloads pass independent ezdxf read-back. Minimum desktop controls and unchanged F013 holes were rechecked; prior unaffected M04 evidence is explicitly inherited with its old fingerprint. Next: save evidence checkpoint, run all M05 gates via completion, preserve separate history, then begin authorised M06. No unrelated changes or remote activity.
