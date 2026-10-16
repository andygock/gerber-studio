"""Independent readback of the synthetic grid; no production imports."""

import math
import sys

import ezdxf
from ezdxf import bbox

doc = ezdxf.readfile(sys.argv[1])
factor = 25.4 if sys.argv[2] == "in" else 1
clean = sys.argv[3] == "true"
perimeter = sys.argv[3] == "perimeter"
assert doc.units == (1 if factor == 25.4 else 4)
audit = doc.audit()
assert not audit.errors and not audit.fixes, (audit.errors, audit.fixes)
space = doc.modelspace()
circles = list(space.query("CIRCLE"))
assert len(circles) == 4
assert all(math.isclose(c.dxf.radius * factor, 0.5) for c in circles)
assert len(space.query("LINE")) == (12 if clean else 0)
assert len(space.query("LWPOLYLINE")) == (0 if clean else 1 if perimeter else 4)
assert all(p.closed for p in space.query("LWPOLYLINE"))
if perimeter:
    from ezdxf.math import area

    assert math.isclose(
        sum(area(p.get_points("xy")) for p in space.query("LWPOLYLINE")) * factor**2, 48
    )
extent = bbox.extents(space)
assert all(
    math.isclose(a * factor, b, abs_tol=1e-9) for a, b in zip(extent.extmin, (0, 0, 0))
)
assert all(
    math.isclose(a * factor, b, abs_tol=1e-9) for a, b in zip(extent.extmax, (6, 8, 0))
)
assert not space.query("INSERT")
print("PASS independent static linework units/counts/bounds/closure/AUDIT")
