"""Read actual browser downloads using unrelated ZIP/JSON and ezdxf implementations."""

import hashlib
import json
import sys
import zipfile
from pathlib import Path

import ezdxf


def library(path):
    with zipfile.ZipFile(path) as archive:
        manifest = json.loads(archive.read("manifest.json"))
        records = archive.read("records.json")
        assert (
            hashlib.sha256(records).hexdigest() == manifest["members"]["records.json"]
        )
        state = json.loads(records)
    revisions = {(e["id"], r["id"]) for e in state["entries"] for r in e["revisions"]}
    assert all((r["entryId"], r["revisionId"]) in revisions for r in state["rules"])
    return state


def main():
    full_path, selected_path, project_path, dxf_path = map(Path, sys.argv[1:])
    full, selected = library(full_path), library(selected_path)
    assert len(full["entries"]) == 3 and len(full["rules"]) == 2
    assert sum("dcode" in rule for rule in full["rules"]) == 1
    assert len(selected["entries"]) == 1 and len(selected["rules"]) == 1
    ring = next(
        e for e in full["entries"] if e["revisions"][-1]["name"] == "Library QA ring"
    )["revisions"][-1]
    assert ring["geometry"]["areaMm2"] == 48 and ring["geometry"]["holes"] == 1
    assert ring["anchor"] == {"x": 5, "y": 5}
    with zipfile.ZipFile(project_path) as archive:
        manifest = json.loads(archive.read("project.json"))
        layer = manifest["layers"][0]
        geometry = json.loads(archive.read(layer["geometry"]))
        operation = layer["artworkReplacements"][0]
        recipe = json.loads(archive.read(operation["recipe"]))
        assert geometry["areaMm2"] == 8
        assert recipe["libraryDcode"]["indices"] == [0]
        assert recipe["libraryPattern"]["areaMm2"] == 8
        assert "dcode-flash-replay-v1" in manifest["requiredFeatures"]
    dxf = ezdxf.readfile(dxf_path)
    audit = dxf.audit()
    assert not audit.errors and not audit.fixes and dxf.units == 4
    boundaries = list(dxf.modelspace().query("LWPOLYLINE"))
    assert len(boundaries) == 1 and boundaries[0].closed
    vertices = list(boundaries[0].get_points("xy"))
    area = (
        abs(
            sum(
                a[0] * b[1] - b[0] * a[1]
                for a, b in zip(vertices, vertices[1:] + vertices[:1])
            )
        )
        / 2
    )
    assert area == 8
    assert (
        min(p[0] for p in vertices),
        min(p[1] for p in vertices),
        max(p[0] for p in vertices),
        max(p[1] for p in vertices),
    ) == (4, 3, 6, 7)
    receipt = {
        "independent": "Python zipfile/json/hashlib and ezdxf",
        "checks": "full and selected backup hashes/dependencies; ring48/hole/anchor; project snapshot/capability; DXF8/bounds/closure/mm/AUDIT",
        "files": {
            p.name: hashlib.sha256(p.read_bytes()).hexdigest()
            for p in [full_path, selected_path, project_path, dxf_path]
        },
    }
    output = Path("artifacts/library/native-independent.json")
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
    print("PASS independent native library/project/DXF readback")


if __name__ == "__main__":
    main()
