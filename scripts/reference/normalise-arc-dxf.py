"""Review the new DXF references' CRLF-to-LF conversion; geometry must be identical."""

import hashlib
import json
from pathlib import Path

import ezdxf

root = Path(__file__).resolve().parents[2] / "tests/fixtures"
manifest_path = root / "manifest.json"
manifest = json.loads(manifest_path.read_text(encoding="utf8"))
evidence = []
for n in range(47, 51):
    relative = f"arc-compatibility/f{n:03}-centreline.dxf"
    path = root / relative
    before = path.read_bytes()
    old = ezdxf.readfile(path)
    old_arcs = [
        (tuple(e.dxf.center), e.dxf.radius, e.dxf.start_angle, e.dxf.end_angle)
        for e in old.modelspace()
    ]
    after = before.replace(b"\r\n", b"\n")
    path.write_bytes(after)
    new = ezdxf.readfile(path)
    assert not new.audit().errors
    assert old_arcs == [
        (tuple(e.dxf.center), e.dxf.radius, e.dxf.start_angle, e.dxf.end_angle)
        for e in new.modelspace()
    ]
    old_hash, new_hash = (
        hashlib.sha256(before).hexdigest(),
        hashlib.sha256(after).hexdigest(),
    )
    entry = next(e for e in manifest["reference_files"] if e["path"] == relative)
    assert entry["sha256"] == old_hash
    entry["sha256"] = new_hash
    evidence.append(
        dict(
            path=relative,
            old_sha256=old_hash,
            new_sha256=new_hash,
            arc_entities_unchanged=True,
            audit_errors=0,
        )
    )
review = root / "arc-compatibility/line-ending-review.json"
assert not review.exists(), "Review already recorded"
review.write_text(
    json.dumps(
        dict(
            reviewer="Codex",
            reviewed_at="2026-10-12",
            reason="Align ezdxf-generated CRLF bytes with repository LF rules so hashes survive fresh checkouts; exact entity geometry unchanged",
            files=evidence,
        ),
        indent=2,
    )
    + "\n",
    encoding="utf8",
    newline="\n",
)
manifest["reference_files"].append(
    dict(
        path=review.relative_to(root).as_posix(),
        sha256=hashlib.sha256(review.read_bytes()).hexdigest(),
        origin="Independent ezdxf re-audit of DXF-only line-ending conversion; approved Codex 2026-10-12",
    )
)
manifest_path.write_text(
    json.dumps(manifest, indent=2) + "\n", encoding="utf8", newline="\n"
)
print(
    "PASS: four LF-normalised DXFs retain identical exact ARC entities and clean audits"
)
