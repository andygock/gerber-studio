# Straight map leaders above isolated pads

Use a 600 by 300 viewport centred at the origin at one display unit per mm.
Board X limits are -180 and 180 mm. Y limits are -40 and 40 mm. Two
1 mm circular pads are centred at (-62, 35) and (50, 35) mm. The tips
project to (238, 115) and (350, 115). The upper rail elbow is at y = 98
and its label end is at y = 86. Both outward vertical segments are clear.
Their horizontal separation is 112 display units, so their two-character
labels can be centred on the tips without overlap. Each 29-unit vertical
leader attains the Euclidean lower bound from its tip to the label rail.

Codex independently verified the projections and lower bound using Python
integer arithmetic on 27 November 2026. This is a synthetic spacing case.
