# Compact centroid map placement reference

Use a 400 × 640 px viewport centred at (0, 0) at 1 px/mm. The visible artwork is panned to screen x = −15 to 5 and y = 570 to 600. Only the right rail fits. Its elbow x is 17. The centroid projects to (0, 585). A slim pad at x = 3.9 to 4.1 and y = 570 to 600, padded by 2 px, blocks the close routes. The route to y = 14 clears it, since the shaft is already above y = 568 when it reaches x = 1.9.

With 17 px row spacing and a one-row allowance around the artwork, the compact rows are y = 558, 575, 592 and 609. The closest compact row for the centroid is y = 592. With eight callouts at the same point, the four additional rows should be y = 541, 524, 507 and 490, in increasing order of distance outside the compact region.

Codex verified the screen row arithmetic and padded pad intersections using standalone Python fractions on 2026-11-27.
