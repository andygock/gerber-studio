# Import and simplify DXF

Drop one ASCII DXF onto the workspace, canvas or layers panel, choose it through the main artwork picker, or use **File → Import / simplify DXF…**. The open dialog also accepts a dropped replacement file. DXF opens a review without creating a Gerber layer or changing the board. Mixed DXF/artwork drops are refused before importing anything.

## Automatic Gerber recognition

The review automatically recognises shared apertures after units are available. **Import as Gerber** adds normal Gerber layers, retaining D-code inspection, source text, project save/open and one undoable transaction. Equal circles share a circular aperture; exact translated closed boundaries share outline macros (straight polygons) or aperture blocks (curved boundaries). Cyclic start vertices and reversed traversal are equivalent; arbitrary rotation, reflection and approximate shape fitting are not inferred. Recognition uses the 1 nm output grid, independently of the viewer matching tolerance. Singleton non-circular boundaries retain regions. Nested boundaries retain clear holes; explicit openings interpretation unions positive shapes.

**Separate enclosing rectangular frame as outline** defaults on. A candidate must be a closed straight axis-aligned four-corner rectangle, strictly enclose every other selected entity and accompany at least two other closed boundaries. This is a visible geometric rule, not proof of manufacturing intent; disable it to keep the rectangle in the material interpretation. Open lines/arcs/polylines also become separate outline artwork. **Outline line width (mm)** defaults to 0.05 mm; it defines the physical drawn stroke, not cutter compensation. Units and source placement are preserved. Missing units require an explicit preview before recognition/import/download.

**Download Gerber ZIP** saves the recognised sources directly, including outline D01 draws. Normal subsequent artwork exports derive from current geometry: shared circles/boundaries remain flashes where recognised, while an edited/resolved outline can export as filled regions. Original DXF authoring metadata is not retained. Selected unsupported, touching or ambiguous nested material fails explicitly and leaves ordinary static DXF export available. Gerber layers must all interpret successfully before either layer enters the board. Changes and cancellation cannot publish an earlier review.

The [synthetic cases and reader checks](DXF_GERBER_REFERENCE.md) cover shared apertures and curved boundaries. Older readers may lack aperture-block support. Straight repeated polygons use outline macros for wider compatibility.

Recognised header units show an immediate provisional linework preview. Confirm units, layers, entity types and individual entities before importing or downloading; changed settings invalidate that preview. Missing/unsupported header units require a manual units choice and Preview. Source placement is preserved; fitting changes only the camera.

Default output retains independent circles, arcs, lines and polylines, including separate closed shapes with shared edges. **Unique cutting edges** splits polylines into analytic edges and removes exact coincident copies within each layer. It never snaps nearby endpoints, bridges gaps or merges partial overlaps. Output is static R2013 DXF; layer visibility, colours, line styles and editing metadata are normalised, and all selected layers are included.

**Outside perimeter of selected polylines** unions selected closed straight polylines separately per layer and retains exterior boundaries only. Other selected primitive types remain separate. This deliberately removes internal divisions/holes and uses the displayed shared Boolean coordinate grid. Curved/open polylines are refused for this option.

**Add circles as openings** explicitly imports selected CIRCLE instances as positive openings, omitting enclosing outlines. It respects the chosen layers and individual source selection.

**Add material as new layer** uses the explicit boundary interpretation. **Nested boundaries** retains historical material/hole nesting and rejects crossing/touching boundaries. **Selected shapes are openings** unions independent closed shapes as positive material. Choose only CIRCLE entities when enclosing outlines are construction geometry. Shared-boundary errors explain how to choose positive openings or the circles-only action; they do not prevent static linework download. Lines, arcs and open polylines can be exported as linework, but cannot alone be imported as filled openings.

Replacement and aperture-library DXF imports expose the same boundary controls. Project adjustment retains choices; older recipes retain strict nesting. Capability admission prevents older applications from silently adjusting unsupported interpretation. Canonical material/library snapshots use existing geometry, undo and exports.

Supported blocks use base offsets, translation, rotation, uniform scale/reflection, layer-0 inheritance and bounded row/column INSERT repetition. Stored geometry is authoritative; associative regeneration is not implemented. Missing/cyclic/external blocks, attributed inserts, non-uniform scaling, tilted/non-zero-Z geometry, hidden entities and wide polylines fail where they affect selected output. Other selected entity types fail explicitly. General DWG, ellipse, spline, text, hatch and dynamic-object interpretation are outside scope.

Limits: 1 MB source, 2,000 top-level entities/block definitions, depth 32, 10,000 expanded/output entities, 50,000 expanded vertices, one million expansion/cleanup steps and 8 MB output. Dedicated Workers support cancellation; changed controls invalidate stale previews/downloads. The dialog is session-local. Added material stores resolved geometry, not an editable CAD document. Files use standard inputs and Blob downloads.

Independent synthetic references/readback verify dimensions, transforms, edge counts, units, closure and clean ezdxf AUDIT. Acceptance in a particular receiving CAD application needs testing in that application.
