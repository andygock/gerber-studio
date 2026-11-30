export const layerPalette = ['#8ee1bf', '#e5bc74', '#8ab6ed', '#e49bc8', '#c6b7ed'];

// Compare against all retained layers, including hidden layers and custom colours from projects.
export function availableLayerColour(layers: readonly { colour: string }[]): string {
  const used = new Set(layers.map(({ colour }) => colour.toLowerCase()));
  const preferred = layerPalette.find((colour) => !used.has(colour));
  if (preferred) return preferred;

  // A step coprime to 216 visits every entry in the six-level RGB cube, spreading successive hues.
  // This gives more candidates than the layer limit and keeps every channel above the dark canvas.
  for (let index = 0; index < 216; index++) {
    const sample = (index * 89) % 216;
    const colour =
      '#' +
      [36, 6, 1]
        .map((divisor) => (80 + (Math.floor(sample / divisor) % 6) * 32).toString(16))
        .join('');
    if (!used.has(colour)) return colour;
  }
  throw new Error('No unused layer colour is available.');
}
