# Automatic DXF Gerber conversion — 26 October 2026

The synthetic cases establish geometry independently of the converter.

Independent synthetic expectations: two translated radius-1 disks have area 2pi and share one C aperture; translated 2 × 1 rectangles have total area 4 and share one block aperture; a reflected asymmetric polygon must not share its original aperture. Nested boundaries retain explicit clear-hole polarity. Equal shape keys use translation-normalised 1 nm output coordinates, never a user matching tolerance. Different radii must retain separate aperture definitions. Curved boundaries retain analytic arcs. Recognition has bounded edge/byte work and must reject collapsed coordinates.

An enclosing rectangle is only a frame candidate: closed, axis-aligned, four corners, no bulges, strictly enclosing the bounds of every other selected entity and at least two closed shapes. Geometry cannot prove manufacturing intent. The import dialogue explicitly controls separating such frames; separate linework uses a user-visible physical stroke width. Other closed boundaries retain strict nesting; unsupported selected geometry fails. No fuzzy fitting, arbitrary rotation equivalence, spline recognition or inferred aperture holes is claimed. Source axes, offsets and chosen units remain authoritative. These synthetic cases supplement the approved Gerber fixtures.

On 27 October 2026, PyGerber 2.2.1 independently read the synthetic curved-block output as two translated regions at x = 0 and 4 mm. Each contains a diameter and a clockwise radius-1 mm semicircle. Their combined area is π mm².

The synthetic two-half-disk block source has SHA-256 `2deb4bc742681aff568a125a6188c3dee5fb552e3e37d0a5c7ab68910908c2e0`. Gerbv produced an empty SVG for this block despite reporting no diagnostics. The older Tracespace reader explicitly rejected aperture blocks. Independent Tracespace checks cover standard circles and straight outline macros.
