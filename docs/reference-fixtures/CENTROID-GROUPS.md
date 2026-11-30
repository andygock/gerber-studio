# Placement radius groups

Use circular pads of radius 0.1 mm. A 0.65 mm search radius about (0, 0), (4, 0) and (8, 0) finds horizontal pads at (±0.5, 0), vertical pads at (4, ±0.5) and three pads at (7.5, 0), (8.5, 0), (8, 0.5), respectively. The selection has seven distinct pads, three groups, two pairs and two unique shapes. A quarter turn and translation map the first pair to the second. Three pads cannot match two pads. A further horizontal pair centred at (12, 0) with offsets ±0.6 mm has a spacing of 1.2 mm rather than 1.0 mm, making it another shape at 0.01 mm tolerance.

Add a search at (0.26, 0) with the same radius. It shares the pad at (0.5, 0) with the first group. Two placements therefore claim one selected object even though each object is highlighted once. Searches at (4, -0.6) and (4, 0.6) have intersecting radii but each claims a different pad, so they do not create a shared-object conflict.

Codex reviewed the synthetic reference on 2026-11-27 before implementation using standalone Python rational arithmetic for disk contact and exact rigid transforms.
