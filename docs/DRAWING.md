# Precision drawing

Drawing definitions use physical millimetres in the immutable world frame. UCS controls entry/orientation; changing UCS never moves existing shapes. Preview and all exports use the resolved material, rather than screen pixels or original Gerber commands.

LINE and POLYLINE have an explicit physical width and round joins/caps. A closed polyline becomes a filled polygon; Add material/Cut hole determines dark/clear polarity. Clear shapes subtract from their own layer only. Self-crossing or degenerate closed shapes fail explicitly.

Editable drawing operations rebuild in order from their saved baseline. Material operations outside the drawing editor bake the current artwork and end parametric editing of those definitions; undo restores the prior definitions. This avoids a later dimension adjustment silently erasing independent edits.

Implementation and independent expectations: [M15](milestones/M15.md). Subsequent feature checkpoints extend this guide with command syntax and persistence guarantees.

`RECTANGLE` / `RECTANG` / `REC`: pick two opposite corners. Sides follow the UCS captured at command start. Reversed corners are admitted without negative dimensions; zero width/height is refused. Drawing toolbar buttons start the same prompts.

`CIRCLE` / `C`: specify centre, then a radius in mm or a circumference point. Analytic circle operands retain their exact radius; Boolean intersections inherit the existing documented clipping tolerance. `C` at a polyline prompt means Close.

`POLYGON` / `POL`: enter 3–256 sides, centre, then circumradius in mm or a vertex point. Numeric radius places the first vertex along captured UCS X; picking a vertex sets its world angle. This is a regular polygon, inscribed in the specified circle.

Ortho (F8 / `ORTHO ON/OFF`) constrains unsnapped line/polyline mouse points to the dominant captured-UCS axis. Polar (F10 / `POLAR 15/30/45/90/OFF`) rounds the mouse angle while retaining distance. Ortho takes priority if both are enabled. Real object snaps and explicit typed coordinates remain exact; rectangle corners and circle radii are not projected. These are direct angle constraints, without hover-acquired AutoCAD tracking paths.

For LINE/POLYLINE, a distance-only answer follows the current cursor direction; use `@distance<angle` for an explicit direction. `WIDTH mm` sets the current path's physical width. RECTANGLE: first corner, `D`, then `width,height` (or `D width,height`). CIRCLE: centre, `D`, then diameter (or `D diameter`). All values are in mm; zero/negative/non-finite dimensions fail.
