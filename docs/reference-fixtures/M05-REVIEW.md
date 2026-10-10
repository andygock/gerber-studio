# M05 independent review

Codex approved 24 independent ezdxf 1.4.3 reference constructions on 2026-10-11 before production changes, from approved F008/F010/F011/F013/F014/F019 analytical facts. Each covers outlines and filled normal HATCH in mm and inches. Build script scripts/reference/m05-references.py reconstructs candidates without production imports and cannot overwrite goldens. Final LF normalisation matches Git eol policy, with unchanged physical semantics and updated hashes after re-audit.

Production read-back uses an unrelated ezdxf reader: zero audit errors/fixes, unique handles, model-space ownership, layer tables, closed paths, physical bounds, exact signed areas and nested paths. Four A001 grouped cases preserve independent Gerber CAD layers and mixed-unit alignment. Real UI downloads were independently re-read.

Available OpenSCAD 2021.01 CLI imports F014 outlines and re-exports a 10 x 10 mm SVG with three nested exterior/hole/island loops. HATCH is explicitly unsupported by that importer; filled-mode geometry is read/audited through ezdxf, with CAD GUI filled-mode interoperability left unclaimed. LibreCAD was stopped on user instruction and is not used. QCAD/FreeCAD unavailable. Compatibility facts are recorded under tests/compatibility/m05-cad.json.
