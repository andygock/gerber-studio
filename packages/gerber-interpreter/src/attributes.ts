type Fields = readonly string[];
type Attributes = Readonly<Record<string, Fields>>;
const domains = {
  TF: 'Part FileFunction FilePolarity SameCoordinates CreationDate GenerationSoftware ProjectId MD5',
  TA: 'AperFunction DrillTolerance FlashText',
  TO: 'N P C CRot CMfr CMPN CVal CMnt CFtp CPgN CPgD CHgt CLbN CLbD CSup',
};
const scopes = new Map(
  Object.entries(domains).flatMap(([scope, names]) =>
    names.split(' ').map((name) => ['.' + name, scope] as const),
  ),
);
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
const positive = /^[1-9]\d*$/;
const oneOf = (value: string | undefined, options: string) =>
  value !== undefined && options.split(' ').includes(value);

function fileFunction(f: Fields): boolean {
  const [kind, layer, side, type, label] = f;
  const n = f.length;
  switch (kind) {
    case 'Copper':
      return (
        /^L[1-9]\d*$/.test(layer ?? '') &&
        (layer === 'L1' ? side === 'Top' : oneOf(side, 'Inr Bot')) &&
        (n === 3 || (n === 4 && oneOf(type, 'Plane Signal Mixed Hatched')))
      );
    case 'Component':
      return n === 3 && /^L[1-9]\d*$/.test(layer ?? '') && oneOf(side, 'Top Bot');
    case 'Plated':
    case 'NonPlated':
      return (
        positive.test(layer ?? '') &&
        positive.test(side ?? '') &&
        oneOf(type, kind === 'Plated' ? 'PTH Blind Buried' : 'NPTH Blind Buried') &&
        (n === 4 || (n === 5 && oneOf(label, 'Drill Rout Mixed')))
      );
    case 'Profile':
      return n === 2 && oneOf(layer, 'P NP');
    case 'Other':
    case 'OtherDrawing':
      return n === 2 && !!layer;
    case 'Vcut':
      return n === 1 || (n === 2 && oneOf(layer, 'Top Bot'));
    default:
      if (oneOf(kind, 'Soldermask Legend Carbonmask Goldmask Peelablemask Silvermask Tinmask'))
        return oneOf(layer, 'Top Bot') && (n === 2 || (n === 3 && positive.test(side ?? '')));
      if (oneOf(kind, 'Paste Depthrout Pads AssemblyDrawing'))
        return n === 2 && oneOf(layer, 'Top Bot');
      return n === 1 && oneOf(kind, 'Viafill Drillmap FabricationDrawing Vcutmap ArrayDrawing');
  }
}

function apertureFunction(f: Fields): boolean {
  const [kind, value] = f;
  if (oneOf(kind, 'Other OtherCopper OtherPad OtherDrill')) return f.length === 2 && !!value;
  const qualified = new Map([
    ['ViaDrill', 'Ia Ib IIa IIb IIIa IIIb IVa IVb V VI VII None'],
    ['ComponentDrill', 'PressFit'],
    ['MechanicalDrill', 'Tooling Breakout Other'],
    ['SMDPad', 'CuDef SMDef'],
    ['BGAPad', 'CuDef SMDef'],
    ['FiducialPad', 'Local Global Panel'],
    ['ComponentOutline', 'Body Lead2Lead Footprint Courtyard'],
  ]);
  const options = qualified.get(kind ?? '');
  if (options)
    return (
      (f.length === 2 && oneOf(value, options)) ||
      (f.length === 1 && oneOf(kind, 'ViaDrill ComponentDrill MechanicalDrill'))
    );
  return (
    f.length === 1 &&
    oneOf(
      kind,
      'BackDrill ComponentPad ConnectorPad HeatsinkPad ViaPad TestPad CastellatedPad ThermalReliefPad AntiPad Conductor EtchedComponent NonConductor CopperBalancing Border ComponentMain ComponentPin Profile NonMaterial Material',
    )
  );
}

function validFields(name: string, f: Fields): boolean {
  const n = f.length,
    a = f[0] ?? '';
  switch (name) {
    case '.FileFunction':
      return fileFunction(f);
    case '.AperFunction':
      return apertureFunction(f);
    case '.Part':
      return (
        (n === 1 && oneOf(a, 'Single Array FabricationPanel Coupon')) ||
        (n === 2 && a === 'Other' && !!f[1])
      );
    case '.FilePolarity':
      return n === 1 && oneOf(a, 'Positive Negative');
    case '.SameCoordinates':
      return n <= 1;
    case '.CreationDate':
      return (
        n === 1 &&
        /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-]\d\d:\d\d)$/.test(a) &&
        Number.isFinite(Date.parse(a))
      );
    case '.GenerationSoftware':
      return n >= 2 && n <= 3;
    case '.ProjectId':
      return n === 3;
    case '.MD5':
      return n === 1 && /^[a-f0-9]{32}$/i.test(a);
    case '.DrillTolerance':
      return (
        n === 2 && f.every((v) => decimal.test(v) && Number.isFinite(Number(v)) && Number(v) >= 0)
      );
    case '.FlashText':
      return n >= 2 && n <= 6 && oneOf(f[1], 'B C') && (!f[2] || oneOf(f[2], 'R M'));
    case '.P':
      return n >= 2 && n <= 3 && !!a;
    case '.N':
      return n >= 1;
    case '.CSup':
      return n >= 2 && n % 2 === 0;
    case '.CMnt':
      return n === 1 && oneOf(a, 'TH SMD Pressfit Other');
    case '.CRot':
    case '.CHgt':
      return (
        n === 1 &&
        decimal.test(a) &&
        Number.isFinite(Number(a)) &&
        (name !== '.CHgt' || Number(a) >= 0)
      );
    default:
      return n === 1;
  }
}

export function attributeIssue(scope: string, name: string, fields: Fields): string | undefined {
  if (!name.startsWith('.')) return;
  const expected = scopes.get(name);
  if (!expected) return 'Unknown reserved attribute ' + name + '.';
  if (scope !== expected) return name + ' requires ' + expected + '.';
  if (!validFields(name, fields)) return 'Invalid or deprecated fields for ' + name + '.';
}

// A standalone layer need not describe a complete fabrication set.
export function validateFabricationSet(layers: readonly Attributes[]): string[] {
  const issues: string[] = [];
  const coordinates = new Set<string>();
  const copper: number[] = [];
  for (const [i, layer] of layers.entries()) {
    for (const name of ['.FileFunction', '.FilePolarity', '.SameCoordinates']) {
      const fields = layer[name];
      const issue = fields ? attributeIssue('TF', name, fields) : 'Missing ' + name;
      if (issue) issues.push('Layer ' + (i + 1) + ': ' + issue);
    }
    if (layer['.SameCoordinates']) coordinates.add(layer['.SameCoordinates'][0] ?? '');
    const fn = layer['.FileFunction'];
    if (fn?.[0] === 'Copper') copper.push(Number(fn[1]?.slice(1)));
  }
  if (coordinates.size > 1) issues.push('Conflicting coordinate identifiers.');
  if (copper.sort((a, b) => a - b).some((v, i) => v !== i + 1))
    issues.push('Duplicate or missing copper layer numbers.');
  return issues;
}
