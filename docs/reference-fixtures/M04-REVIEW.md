# M04 independent SVG and browser evidence

Reviewed by Codex on 2026-10-11.

Four A001 SVG references (artwork/outlines, mm/in) were constructed before production serializer changes by `scripts/reference/m04-references.py` from approved independent F005/F006 mathematical coordinates. The generator imports no production converter. The registered files and review metadata are frozen and hashed in the reference manifest. Independent ElementTree physical checks and Sharp colour/alpha raster comparisons pass all four modes; reference generation refuses to overwrite registered truth.

F013 screenshots are checked at independently specified interior physical points: (2,2) and (7.5,4) mm are clear, (5,1) mm is filled. The observed camera is centre (5,4) mm, 58 px/mm, Canvas rectangle (300,72)-(1200,584) pixels. Downloaded SVG was independently parsed: 10 x 8 mm, three closed evenodd subpaths. Grouped inch outlines retain two separate layers, opacity 1/0.5 and padded physical dimensions 6.05 x 5.13 mm. XML metadata whitespace now round-trips through an unrelated XML parser.

The 1,000-flash stress input was a 40 × 25 grid of disjoint diameter-1 mm circles with 2 mm spacing. Independent expectation is 1,000 components, zero holes, area 1000*pi/4 mm² and bounds (-0.5,-0.5)-(78.5,48.5) mm. The actual Worker took 31,379.30 ms. Cached redraw reported 0.00 ms at browser timer precision; this does not establish a frame-time guarantee. Zoom stayed responsive while processing; active cancellation terminated processing and preserved existing layers.

Real multi-file picker, repeated imports, error siblings, edit/order/remove, colours, opacity, visibility, keyboard and pointer camera controls, negative-coordinate measurement, downloads and minimum desktop size passed. DOM handler tests separately cover simulated repeated drops and drag-active affordance. OS dragging and browser reduced-motion emulation were not performed; CSS has no animations/transitions or smooth scrolling, and includes the reduced-motion base rule. These scope distinctions are retained in the evidence rather than represented as browser-emulated checks.

Supplemental screenshots document the implemented UI; they never establish or approve their own geometry truth. `test:e2e` validates recorded evidence and independent Canvas samples without launching a second browser. Changed production sources invalidate the fingerprint and require refreshed browser review.
