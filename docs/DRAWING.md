# Precision drawing

## Editing tools

After the first drawing point, type on the canvas to enter cursor-local dimensions; Tab switches fields and Enter places the result. Blank fields follow the pointer, typed fields lock dimensions for mouse placement too. Line/polyline uses length and UCS angle; rectangle uses width/height; circle has radius/diameter toggle. Escape cancels. Existing `@10,5` and `@20<45` command syntax remains available for exact relative coordinates.

Repeated clicks or Tab cycle enabled original drawing operands under the pointer; Shift+Tab reverses. The selected outline highlights even if material has merged. Its canvas dimension annotations accept a new value with Enter. Path grips drag with existing snapping, insert midpoint vertices, remove with Delete, or expose numerical world X/Y fields.

Use the **Draw** menu or drawing toolbar to start a shape. **Properties** shows the current drawing width and operation while you draw. **Draw → Edit drawn shapes** opens the saved shape editor in **Properties**, which retains unapplied dimensions and vertex text when switching between shapes. If the layer geometry changes, use **Discard draft and reload dimensions** to edit the current shape. Press Tab twice quickly or use **View → Focus command line** to focus Command. From Command, press Tab twice quickly to return to the previous control.

The saved shape editor exposes applicable editing groups as compact disclosures:

- **Booleans:** choose operand B and Union/Subtract A−B/Intersect/XOR. Preview shows the resulting shape and area. Apply retains operand references; select the source shapes to change their dimensions later. Select the result to update or dissolve the operation. Sources contribute through the result, without being added twice. Saved projects require `drawing-booleans-v1`; cycles/missing references fail. Dissolve a result before deleting or splitting a referenced source identity.
- **Trim / Extend / Break:** choose a finite primitive cutting boundary, then pick the unwanted path portion or endpoint. Straight and circular boundary intersections are analytic. Open centrelines are edited and their physical width regenerates. Break accepts a picked/typed interior point; **Join / Break** also accepts distance along the path. Join requires coincident endpoints, equal width and matching material polarity. Closed trimming and array/Boolean-result cutting boundaries are excluded.
- **Offset:** enter signed mm distance and choose whether to create a copy. Positive means outward for closed shapes and left for open paths; negative reverses. Circles, rectangles, regular polygons and straight mitre paths remain editable. Collapsed/self-crossing offsets and concave closed paths fail explicitly.
- **Chamfer:** choose a corner and enter two edge distances, or first distance plus the triangle angle at the first cut. Rectangles/polygons become editable filled vertex outlines; line/polyline width survives. Distances must fit the adjacent edges.

All changes use the existing immutable-owner Worker/history path. Editing controls do not change Gerber interpretation or exporter contracts.

Drawing definitions use physical millimetres in the immutable world frame. UCS controls entry/orientation; changing UCS never moves existing shapes. Preview and all exports use the resolved material, rather than screen pixels or original Gerber commands.

LINE and POLYLINE have an explicit physical width and round joins/caps. A closed polyline becomes a filled polygon; Add material/Cut hole determines dark/clear polarity. Clear shapes subtract from their own layer only. Self-crossing or degenerate closed shapes fail explicitly.

Editable drawing operations rebuild in order from their saved baseline. Material operations outside the drawing editor bake the current artwork and end parametric editing of those definitions; undo restores the prior definitions. This avoids a later dimension adjustment silently erasing independent edits.

Implementation and independent expectations: M15. Subsequent feature checkpoints extend this guide with command syntax and persistence guarantees.

`RECTANGLE` / `RECTANG` / `REC`: pick two opposite corners. Sides follow the UCS captured at command start. Reversed corners are admitted without negative dimensions; zero width/height is refused. Drawing toolbar buttons start the same prompts.

`CIRCLE` / `C`: specify centre, then a radius in mm or a circumference point. Analytic circle operands retain their exact radius; Boolean intersections inherit the existing documented clipping tolerance. `C` at a polyline prompt means Close.

`POLYGON` / `POL`: enter 3–256 sides, centre, then circumradius in mm or a vertex point. Numeric radius places the first vertex along captured UCS X; picking a vertex sets its world angle. This is a regular polygon, inscribed in the specified circle.

Ortho (F8 / `ORTHO ON/OFF`) constrains unsnapped line and polyline segments and polygon vertex directions to the nearest axis in the captured UCS. Hold Shift to temporarily toggle Ortho. Polar (F10 / `POLAR 15/30/45/90/OFF`) rounds the drawing angle while retaining distance. Ortho takes priority when both are active. Exact object snaps and typed coordinates take precedence. Pick rectangle corners in both dimensions and circle radius points in any direction. Both modes constrain the direction directly from the previous point. See [Orthogonal point picking](DRAFTING.md#orthogonal-point-picking).

For LINE/POLYLINE, a distance-only answer follows the current cursor direction; use `@distance<angle` for an explicit direction. `WIDTH mm` sets the current path's physical width. RECTANGLE: first corner, `D`, then `width,height` (or `D width,height`). CIRCLE: centre, `D`, then diameter (or `D diameter`). All values are in mm; zero/negative/non-finite dimensions fail.

The editor selects editable shapes independently of Boolean material-item IDs. Change world position, width/height/radius, polygon sides/angle, line/polyline vertices, polarity or enabled state, then **Apply dimensions**. **Delete shape** removes the operation and replays later shapes. Each application is one undo transaction through the cancellable edit Worker. Shape edits can merge/split material without losing definition identity.

Project save/open preserves immutable drawing definitions and a separate hashed baseline geometry asset, with an `editable-drawings-v1` capability flag. Old applications must refuse these projects rather than silently discard editability. Open retains saved canonical material; only an explicit shape adjustment rebuilds it. Source Gerber/SVG remains historical. Plain geometry copy/move/delete/paste/replacement operations bake definitions, as documented above; they are not parametric constraints between imported material and drawing shapes.

**Draw → Rectangular array**, **Rect array** on the toolbar, `ARRAYRECT` or `ARRAY` opens array settings in **Properties**. Choose selected material or an editable shape and set rows, columns, physical pitches and angle. Counts include the original. Pitches measure corresponding points along adjacent placements. Negative pitches reverse direction, and angle defaults to UCS rotation. Maximum 512 items plus the configured geometry budget. Material arrays are baked copies. Shape arrays retain editable dimensions and counts and survive project save/open with their own capability flag. Arrays of cut shapes subtract their union from the layer. **Remove array** restores the single editable shape.

**Draw → Polar array**, the toolbar button or `ARRAYPOLAR` opens the polar settings in **Properties**, with centre (world mm), total count, signed sweep and **Rotate items**. Full ±360° uses N evenly spaced angles without a duplicate endpoint. Partial sweeps use N−1 intervals including both ends. N=1 retains only the seed. Positive sweeps are anticlockwise. Rotate items turns each copy about the array centre. Turning it off translates each copy's bounding-box centre along the circular placement while retaining its original orientation. Polar arrays use the same source/undo/resource rules and have their own saved capability flag.
