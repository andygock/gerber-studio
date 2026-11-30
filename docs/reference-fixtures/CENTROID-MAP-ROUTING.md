# Centroid map routing reference

For a 400 × 200 viewport at 10 px/mm, a board spanning X = −5 to 5 mm projects from x = 150 to x = 250. A centroid at (−2, 0) projects to (180, 100). The left and right leader elbows on that row are (138, 100) and (262, 100).

An unrelated pad with X from −4 to −3 mm and Y from −1 to 1 mm lies across the left horizontal leader. The right horizontal route has no artwork crossing. An obstacle surrounding the centroid itself must allow the leader to exit. For leader intersections, segments (0, 0) → (4, 4) and (0, 4) → (4, 0) cross at (2, 2). Horizontally separated segments on the same line do not cross.

Codex checked the projection, interval overlap and segment intersection independently with integer arithmetic on 2026-11-27. The fixture specifies screen placement only.
