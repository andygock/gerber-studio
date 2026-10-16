# Import and simplify DXF

Drop one ASCII DXF onto the workspace, canvas or layers panel, choose it through the main artwork picker, or use **File → Import / simplify DXF…**. The open dialog also accepts a dropped replacement file. DXF opens a review without creating a Gerber layer or changing the board. Mixed DXF/artwork drops are refused before importing anything.

Recognised header units show an immediate provisional linework preview. Confirm units, layers, entity types and individual entities before importing or downloading; changed settings invalidate that preview. Missing/unsupported header units require a manual units choice and Preview. Source placement is preserved; fitting changes only the camera.

Default output retains independent circles, arcs, lines and polylines, including separate closed shapes with shared edges. **Unique cutting edges** splits polylines into analytic edges and removes exact coincident copies within each layer. It never snaps nearby endpoints, bridges gaps or merges partial overlaps. Output is static R2013 DXF; layer visibility, colours, line styles and editing metadata are normalised, and all selected layers are included.

**Outside perimeter of selected polylines** unions selected closed straight polylines separately per layer and retains exterior boundaries only. Other selected primitive types remain separate. This deliberately removes internal divisions/holes and uses the displayed shared Boolean coordinate grid. Curved/open polylines are refused for this option.

**Add circles as openings** explicitly imports selected CIRCLE instances as positive openings, omitting enclosing outlines. It respects the chosen layers and individual source selection.

**Add material as new layer** uses the explicit boundary interpretation. **Nested boundaries** retains historical material/hole nesting and rejects crossing/touching boundaries. **Selected shapes are openings** unions independent closed shapes as positive material. Choose only CIRCLE entities when enclosing outlines are construction geometry. Shared-boundary errors explain how to choose positive openings or the circles-only action; they do not prevent static linework download. Lines, arcs and open polylines can be exported as linework, but cannot alone be imported as filled openings.

Replacement and aperture-library DXF imports expose the same boundary controls. Project adjustment retains choices; older recipes retain strict nesting. Capability admission prevents older applications from silently adjusting unsupported interpretation. Canonical material/library snapshots use existing geometry, undo and exports.

Supported blocks use base offsets, translation, rotation, uniform scale/reflection, layer-0 inheritance and bounded row/column INSERT repetition. Stored geometry is authoritative; associative regeneration is not implemented. Missing/cyclic/external blocks, attributed inserts, non-uniform scaling, tilted/non-zero-Z geometry, hidden entities and wide polylines fail where they affect selected output. Other selected entity types fail explicitly. General DWG, ellipse, spline, text, hatch and dynamic-object interpretation are outside scope.

Limits: 1 MB source, 2,000 top-level entities/block definitions, depth 32, 10,000 expanded/output entities, 50,000 expanded vertices, one million expansion/cleanup steps and 8 MB output. Dedicated Workers support cancellation; changed controls invalidate stale previews/downloads. The dialog is session-local. Added material stores resolved geometry, not an editable CAD document. Files use standard inputs and Blob downloads.

Independent synthetic references/readback verify dimensions, transforms, edge counts, units, closure and clean ezdxf AUDIT. Acceptance in a particular receiving CAD application needs testing in that application.
