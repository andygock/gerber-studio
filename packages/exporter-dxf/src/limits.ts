// The workspace reader and both DXF writers share the static interchange limits.
const vertices = 1_200_000;
export const dxfLimits = {
  bytes: 39_000_000,
  entities: 10_000,
  vertices,
  // Each HATCH uses one coordinate record for its elevation in addition to boundary vertices.
  hatchVertices: vertices - 1,
} as const;
