export const layerKinds = [
  'Unknown',
  'Copper top',
  'Copper bottom',
  'Copper inner',
  'Soldermask top',
  'Soldermask bottom',
  'Silkscreen top',
  'Silkscreen bottom',
  'Paste top',
  'Paste bottom',
  'Profile',
  'NC drill',
  'Other',
] as const;
export type LayerKind = (typeof layerKinds)[number];
// Classification is descriptive metadata, never proof of file validity or physical stack order.
export function classifyLayer(
  name: string,
  attributes: Readonly<Record<string, readonly string[]>>,
): {
  classification: LayerKind;
  classificationSource: 'attribute' | 'filename' | 'unknown';
} {
  const fn = attributes['.FileFunction'];
  // Source FileFunction metadata outranks filename conventions, including unfamiliar function types.
  if (fn) {
    const side = fn.includes('Top') ? 'top' : fn.includes('Bot') ? 'bottom' : null;
    const type = fn[0];
    let classification: LayerKind = 'Other';
    if (type === 'Copper') classification = side ? `Copper ${side}` : 'Copper inner';
    else if (type === 'Profile') classification = 'Profile';
    else if (side && type === 'Soldermask') classification = `Soldermask ${side}`;
    else if (side && type === 'Legend') classification = `Silkscreen ${side}`;
    else if (side && type === 'Paste') classification = `Paste ${side}`;
    return { classification, classificationSource: 'attribute' };
  }
  const extensions: Record<string, LayerKind> = {
    gtl: 'Copper top',
    gbl: 'Copper bottom',
    gts: 'Soldermask top',
    gbs: 'Soldermask bottom',
    gto: 'Silkscreen top',
    gbo: 'Silkscreen bottom',
    gtp: 'Paste top',
    gbp: 'Paste bottom',
    gko: 'Profile',
    gm1: 'Profile',
  };
  const classification = extensions[name.split('.').at(-1)?.toLowerCase() ?? ''];
  return classification
    ? { classification, classificationSource: 'filename' }
    : { classification: 'Unknown', classificationSource: 'unknown' };
}
