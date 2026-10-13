# Navigation compatibility profiles

Authorised 2026-10-14. Profiles adapt desktop navigation to the fixed Y-up, world-mm 2D viewer; they do not change artwork or promise full desktop command compatibility. Default: AutoCAD, including old browser preferences without navigation settings. Preferences are browser-owned across projects, with validated scalar overrides and no executable configuration.

## Independent vendor evidence

Reviewed by Codex and two read-only GPT-6 Luna research agents on 2026-10-14; no production output establishes shortcut truth.

- AutoCAD: [pointing devices](https://help.autodesk.com/cloudhelp/2026/ENU/AutoCAD-LT-Customization/files/GUID-B1CDEE41-F8BF-48A4-A895-273DBB295378.htm), [view commands](https://help.autodesk.com/cloudhelp/2026/ENU/AutoCAD-GettingStarted/files/GUID-FFD36F14-5A5E-4DF3-86E9-4B811B158138.htm), [ZOOM](https://help.autodesk.com/cloudhelp/2026/ENU/AutoCAD-Core/files/GUID-66E7DB72-B2A7-4166-9970-9E19CC06F739.htm). Middle drag pan, wheel forward zoom in, double middle Extents, Z followed by E/W/P options. F is an explicit Gerber Studio Fit extension, not an AutoCAD default.
- SOLIDWORKS: [middle mouse functions](https://help.solidworks.com/2021/english/SolidWorks/sldworks/r_Middle_Mouse_Button.htm?id=5.8.1.17), [Fit](https://help.solidworks.com/2025/english/SolidWorks/sldworks/t_zoom_to_fit.htm), [zoom](https://help.solidworks.com/2025/english/SolidWorks/Sldworks/t_zoom_in_out.htm). Ctrl+middle pan and Shift+middle drag zoom. An active drawing also allows bare middle pan; this profile deliberately uses the familiar model-view Ctrl modifier. F fits. The Design help does not specify the initial wheel direction; forward-out is chosen from the vendor's [eDrawings reference](https://help.solidworks.com/2025/English/edrawings/t_zoom_edrawings.htm), with a visible reversal override. This is a documented adaptation, not a verified universal Design default.
- Fusion: [official navigation guide](https://www.autodesk.com/products/fusion-360/blog/autodesk-fusion-interface/), [official mouse preset guide](https://www.autodesk.com/products/fusion-360/blog/quick-tip-pan-zoom-orbit-preferences/), [keyboard reference](https://help.autodesk.com/cloudhelp/ENU/Fusion-GetStarted/files/GUID-F0491540-0324-470A-B651-2238D0EFAC30.htm), [double middle fit](https://next.au-uw2-prd.autodesk.com/autodesk-university/article/11-Fusion-360-Tips-Tricks-2019). Middle pan, wheel zoom, double middle Fit. F6 is explicitly documented for Electronics; no claim it is a general Design default. Forward-in is an application choice with reversal because the accessible navigation reference does not specify direction. The older preferences URL returns Page Not Found and is not relied on as current evidence.
- Altium PCB 2D: [PCB shortcuts](https://www.altium.com/documentation/altium-designer/shortcut-keys/pcb-editors), [system mouse-wheel preferences](https://www.altium.com/documentation/altium-designer/preferences/system). Right drag pan; plain wheel vertical scroll; Shift+wheel horizontal scroll; Ctrl+wheel zoom; PageUp/PageDown zoom at cursor; sequential V F fits board and V D fits document. This viewer has no separate PCB outline/document frame, so both fit visible artwork, explicitly labelled.
- Directional selection: [AutoCAD selection](https://www.autodesk.com/learn/ondemand/curated/autocad-quick-start-guide/1OLNDL7EJyKJvuIgEHVoXB), [Fusion selection](https://help.autodesk.com/cloudhelp/ENU/Fusion-Model/files/SLD-SELECTION.htm), and the Altium PCB reference above. Window selects wholly contained items; crossing includes touched material. SOLIDWORKS uses this convention as a viewer adaptation, without claiming all vendor workspaces share it.

## Browser and scope boundaries

Function keys are best-effort while the canvas is focused; browser/OS-reserved shortcuts cannot be guaranteed. Every action has a menu route and editable key mapping. Text fields retain native keys. F3/F7 map existing geometry snap/grid visibility for AutoCAD. F8/F9/F10/F11 drafting constraints, polar/object tracking, 3D orbit, desktop joystick pan, lasso/fence and time-sensitive command right-click are not provided by these navigation profiles. Unsupported 3D modifier combinations must not silently pan or edit.

## Feature checkpoints

Zoom behaviour is additionally checked against [SOLIDWORKS Zoom In/Out](https://help.solidworks.com/2020/english/solidworks/sldworks/t_zoom_in_out.htm): upward drag zooms in, downward out; Z zooms out and Shift+Z in. Relative nX is supported; numeric absolute drawing/paper-space scales, Zoom Centre/Dynamic and saved named views remain outside this implementation. Realtime/window temporarily override picking and retain the previous tool/selection. History is bounded to 50 snapshots and excludes project persistence/artwork undo.

1. Profile schema, browser preferences, mapping editor and independent evidence.
2. Profile-specific pointer/wheel/key navigation and cancellation, scoped DOM verification.
3. Zoom Window/Selected/Previous/Realtime and command options, camera history separate from artwork undo.
4. Directional selection and profile modifiers, independent material/hole/arc reference maths and DOM checks.

Each feature receives a separate master commit after applicable tests, root formatting, Python formatting and diff review. No new milestone tag or broad Gerber/export conformance claim.
