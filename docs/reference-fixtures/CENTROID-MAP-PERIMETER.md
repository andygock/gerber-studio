# Centroid map perimeter placement reference

Use a 400 × 200 viewport at 10 px/mm with a board spanning X = −5 to 5 mm and Y = −4 to 4 mm. The screen bounds are x = 150 to 250 and y = 60 to 140. The upper and lower elbows on the centre column are (200, 48) and (200, 152), with vertical landings ending at y = 36 and y = 164. Centred text sits at y = 27 and y = 173.

A centroid at (0, 3) mm projects to (200, 70). A centroid at (0, −3) mm projects to (200, 130). Their nearest perimeter routes are vertical with 22 px shafts to their elbows, versus at least 62 px to either side. Add pads with X = −1 to 1 mm and Y = 3.4 to 4 mm and −4 to −3.4 mm. Each pad crosses the corresponding straight vertical route, while horizontal routes at y = 70 and 130 clear them, even with 2 px of clearance.

Codex checked the independent screen projection, distances and pad intervals using standalone Python integer arithmetic on 2026-11-27.
