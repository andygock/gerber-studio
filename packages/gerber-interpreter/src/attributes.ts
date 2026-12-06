import { type GerberDiagnostic, standardAttributeScope } from '@gerber-studio/gerber-parser';
import type { ObjectMetadata } from './apertures.js';

type Fields = readonly string[];
type Attributes = Readonly<Record<string, Fields>>;
const characteristics =
  '.CRot .CMfr .CMPN .CVal .CMnt .CFtp .CPgN .CPgD .CHgt .CLbN .CLbD .CSup'.split(' ');
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
const positive = (v: string) => /^\d+$/.test(v) && Number(v) > 0 && Number(v) <= 2147483647;
const layerNumber = (v: string | undefined) =>
  v?.startsWith('L') && positive(v.slice(1)) ? Number(v.slice(1)) : 0;
const oneOf = (value: string | undefined, options: string) =>
  value !== undefined && options.split(' ').includes(value);

function fileFunction(f: Fields): boolean {
  const [kind, layer, side, type, label] = f;
  const n = f.length;
  switch (kind) {
    case 'Copper':
      return (
        layerNumber(layer) > 0 &&
        (layerNumber(layer) === 1 ? side === 'Top' : oneOf(side, 'Inr Bot')) &&
        (n === 3 || (n === 4 && oneOf(type, 'Plane Signal Mixed Hatched')))
      );
    case 'Component':
      return n === 3 && layerNumber(layer) > 0 && oneOf(side, 'Top Bot');
    case 'Plated':
    case 'NonPlated':
      return (
        positive(layer ?? '') &&
        positive(side ?? '') &&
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
      if (
        oneOf(
          kind,
          'Soldermask Legend Carbonmask Heatsinkmask Goldmask Peelablemask Silvermask Tinmask',
        )
      )
        return oneOf(layer, 'Top Bot') && (n === 2 || (n === 3 && positive(side ?? '')));
      if (oneOf(kind, 'Paste Glue Depthrout Pads AssemblyDrawing'))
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
      'BackDrill CastellatedDrill WasherPad ComponentPad ConnectorPad HeatsinkPad ViaPad TestPad CastellatedPad ThermalReliefPad AntiPad Conductor EtchedComponent NonConductor CopperBalancing Border ComponentMain ComponentPin Profile NonMaterial Material',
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
        /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:[.,]\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(a) &&
        Number.isFinite(Date.parse(a.replace(',', '.'))) &&
        Number(a.slice(11, 13)) < 24 &&
        new Date(a.slice(0, 10)).toISOString().slice(0, 10) === a.slice(0, 10)
      );
    case '.GenerationSoftware':
      return n === 3;
    case '.ProjectId':
      return (
        n === 3 &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[14][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(f[1] ?? '')
      );
    case '.MD5':
      return n === 1 && /^[a-f0-9]{32}$/i.test(a);
    case '.DrillTolerance':
      return (
        n === 2 && f.every((v) => decimal.test(v) && Number.isFinite(Number(v)) && Number(v) > 0)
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
  const expected = standardAttributeScope(name);
  if (!expected) return 'Unknown reserved attribute ' + name + '.';
  if (scope !== expected) return name + ' requires ' + expected + '.';
  if (!validFields(name, fields)) return 'Invalid or deprecated fields for ' + name + '.';
}

// A standalone layer need not describe a complete fabrication set.
export function validateFabricationSet(
  layers: readonly Attributes[],
  complete: boolean | 'assembly' = false,
): string[] {
  const issues: string[] = [];
  const coordinates = new Set<string>();
  const copper: number[] = [];
  const images = new Map<string, string>();
  const projects = new Set<string>();
  const sideIndices = new Map<string, number[]>();
  const componentLayers = new Set<string>();
  const vcut = new Set<string>();
  for (const [i, layer] of layers.entries()) {
    for (const name of ['.FileFunction', '.FilePolarity', '.SameCoordinates']) {
      const fields = layer[name];
      const issue = fields ? attributeIssue('TF', name, fields) : 'Missing ' + name;
      if (issue) issues.push('Layer ' + (i + 1) + ': ' + issue);
    }
    if (layer['.SameCoordinates']) coordinates.add(layer['.SameCoordinates'][0] ?? '');
    const fn = layer['.FileFunction'];
    const [kind, side, index] = fn ?? [];
    if (complete) {
      const project = layer['.ProjectId'];
      if (project && validFields('.ProjectId', project))
        projects.add(JSON.stringify([project[1]?.toLowerCase(), project[2]]));
      if (
        side &&
        oneOf(
          kind,
          'Soldermask Legend Carbonmask Heatsinkmask Goldmask Peelablemask Silvermask Tinmask',
        ) &&
        fn &&
        fileFunction(fn)
      ) {
        const key = `${kind} ${side}`;
        const indices = sideIndices.get(key) ?? [];
        indices.push(index === undefined ? 1 : Number(index));
        sideIndices.set(key, indices);
      }
      if (kind === 'Vcut') vcut.add(side ?? '');
      if (kind === 'Component') {
        const key = JSON.stringify([layerNumber(side), index]);
        if (componentLayers.has(key))
          issues.push(`Layer ${i + 1}: Multiple component files for the same copper face.`);
        componentLayers.add(key);
      }
    }
    if (oneOf(fn?.[0], 'Plated NonPlated') && layer['.FilePolarity']?.[0] === 'Negative')
      issues.push(`Layer ${i + 1}: Drill/rout polarity must be positive.`);
    const polarity = layer['.FilePolarity']?.[0];
    if (complete && fn && polarity) {
      const key = JSON.stringify(fn);
      const previous = images.get(key);
      if (previous && previous !== polarity)
        issues.push(`Layer ${i + 1}: Conflicting polarities for the same layer function.`);
      images.set(key, polarity);
    }
    if (fn?.[0] === 'Copper') copper.push(Number(fn[1]?.slice(1)));
  }
  if (coordinates.size > 1) issues.push('Conflicting coordinate identifiers.');
  if (projects.size > 1) issues.push('Conflicting project identifiers or revisions.');
  if (
    vcut.size &&
    !((vcut.size === 1 && vcut.has('')) || (vcut.size === 2 && vcut.has('Top') && vcut.has('Bot')))
  )
    issues.push('V-cut requires either one common file or separate Top and Bot files.');
  for (const [side, indices] of sideIndices)
    if (indices.sort((a, b) => a - b).some((index, i) => index !== i + 1))
      issues.push(`${side} has duplicate or missing layer indices.`);
  copper.sort((a, b) => a - b);
  if (complete === true && !layers.some((l) => l['.FileFunction']?.[0] === 'Profile'))
    issues.push('Missing separate profile.');
  if (copper.some((v, i) => (complete === true ? v !== i + 1 : v === copper[i - 1])))
    issues.push('Duplicate or missing copper layer numbers.');
  const present = new Set(copper);
  const last = copper.at(-1);
  if (complete === 'assembly' && copper.length && !present.has(1))
    issues.push('Missing top copper layer.');
  if (complete && !copper.length) issues.push('Missing copper stack.');
  if (complete && layers.filter((l) => l['.FileFunction']?.[0] === 'Profile').length > 1)
    issues.push('Multiple separate profiles.');
  if (complete)
    for (const [i, layer] of layers.entries()) {
      const [kind, a, b, type] = layer['.FileFunction'] ?? [];
      const index = Number(a?.slice(1));
      const prefix = `Layer ${i + 1}: `;
      if (kind === 'Copper' && index > 1 && b !== (index === last ? 'Bot' : 'Inr'))
        issues.push(prefix + 'Copper side conflicts with stack.');
      if (kind === 'Component' && !present.has(index))
        issues.push(prefix + 'Component layer references missing copper.');
      if (kind === 'Plated' || kind === 'NonPlated') {
        const low = Math.min(Number(a), Number(b)),
          high = Math.max(Number(a), Number(b));
        const expected =
          low === 1 && high === last
            ? kind === 'Plated'
              ? 'PTH'
              : 'NPTH'
            : low === 1 || high === last
              ? 'Blind'
              : 'Buried';
        const spanPresent =
          complete === 'assembly'
            ? low >= 1 && last !== undefined && high <= last
            : present.has(high) && present.has(low);
        if (!spanPresent || type !== expected)
          issues.push(prefix + 'Drill span conflicts with stack.');
      }
    }
  return issues;
}

const drawingSeparationMessage =
  'Drawing elements should be supplied separately from manufacturing data.';
export function isMixedDrawingDiagnostic({ code, message }: GerberDiagnostic): boolean {
  // Projects created before the dedicated code store this diagnostic under object semantics.
  return (
    code === 'MIXED_DRAWING_DATA' ||
    (code === 'OBJECT_SEMANTICS' && message === drawingSeparationMessage)
  );
}

// Contextual checks use original objects, including invisible component markers.
export function* objectIssues(file: Fields, objects: readonly ObjectMetadata[]) {
  const mains = new Set<string>();
  const keyPins = new Map<string, string>();
  const pins = new Map<string, string>();
  const pinFunctions = new Map<string, string>();
  const refs = new Map<string, (typeof objects)[number]>();
  const seen = new Set<number>();
  const physicalLayer =
    file[0] && !file[0].endsWith('Drawing') && !oneOf(file[0], 'Drillmap Vcutmap Other');
  const visitedBlocks = new WeakSet<readonly ObjectMetadata[]>();
  const mixedDrawing = ({ span }: ObjectMetadata) => ({
    code: 'MIXED_DRAWING_DATA',
    message: drawingSeparationMessage,
    span,
  });
  function* drawingsInBlock(
    contents: readonly ObjectMetadata[],
  ): Generator<ReturnType<typeof mixedDrawing>> {
    // A definition can be flashed many times or reused by other blocks. Inspect its
    // stored commands once, and only when the block is actually plotted.
    const pending = [contents];
    for (let block = pending.pop(); block; block = pending.pop()) {
      if (visitedBlocks.has(block)) continue;
      visitedBlocks.add(block);
      for (const member of block) {
        if (member.apertureAttributes['.AperFunction']?.[0] === 'NonMaterial')
          yield mixedDrawing(member);
        if (member.contained) pending.push(member.contained);
      }
    }
  }
  for (const object of objects) {
    if (seen.has(object.span.startOffset)) continue;
    seen.add(object.span.startOffset);
    const { apertureAttributes: ta, objectAttributes: to, flash, definition, polarity } = object;
    const [role, qualifier] = ta['.AperFunction'] ?? [];
    const pin = to['.P'],
      net = to['.N'],
      ref = to['.C']?.[0];
    const issue = (message: string) => ({ message, span: object.span });
    const isFlash = !!(flash || object.blockFlashOrigin);
    if (
      (role !== 'ComponentMain' || !flash || (file.length && file[0] !== 'Component')) &&
      characteristics.some((name) => to[name])
    )
      yield issue('Component characteristics require a ComponentMain flash.');
    if (pin && ref && pin[0] !== ref) yield issue('Pin and component references disagree.');
    if (
      pin &&
      (!isFlash ||
        (file.length && !oneOf(file[0], 'Copper Component')) ||
        (file[0] === 'Component' && role !== 'ComponentPin'))
    )
      yield issue('Pin attributes require terminal flashes.');
    if (role === 'AntiPad' && polarity !== 'clear') yield issue('AntiPad requires clear polarity.');
    if (pin && oneOf(role, 'ViaPad WasherPad EtchedComponent ViaDrill'))
      yield issue('Non-terminal object carries a pin.');
    if (pin && !pin[1] && net?.some((n) => n && n !== 'N/C'))
      yield issue('An electrically connected pin requires a number or name.');
    if (pin?.[1] && net?.length === 1 && net[0] !== undefined) {
      const id = JSON.stringify(pin.slice(0, 2)),
        old = pins.get(id);
      if (old !== undefined && old !== net[0])
        yield issue('Conflicting net assignments for the same pin.');
      pins.set(id, net[0]);
    }
    if (pin?.[1] && pin[2]) {
      const id = JSON.stringify(pin.slice(0, 2));
      const previous = pinFunctions.get(id);
      if (previous && previous !== pin[2]) yield issue('Conflicting functions for the same pin.');
      pinFunctions.set(id, pin[2]);
    }
    if (!file.length) continue;
    if (oneOf(role, 'ComponentMain ComponentOutline ComponentPin') && file[0] !== 'Component')
      yield issue('Component markers belong on a Component layer.');
    if (physicalLayer) {
      if (role === 'NonMaterial') yield mixedDrawing(object);
      if (object.contained) yield* drawingsInBlock(object.contained);
    }
    if (
      oneOf(file[0], 'Plated NonPlated') &&
      ((file[4] === 'Drill' && !isFlash) || (file[4] === 'Rout' && isFlash))
    )
      yield issue('Drill/rout label conflicts with the object operation. Use Mixed for both.');

    if (
      net &&
      !(
        file[0] === 'NonPlated' &&
        role === 'MechanicalDrill' &&
        qualifier === 'Tooling' &&
        net.length === 1 &&
        net[0] === ''
      ) &&
      !oneOf(file[0], 'Copper Plated') &&
      !(file[0] === 'Component' && oneOf(role, 'ComponentMain ComponentPin'))
    )
      yield issue('Net attribute outside electrical artwork.');
    if (oneOf(role, 'ViaDrill CastellatedDrill') && file[0] !== 'Plated')
      yield issue('Drill function requires plated data.');
    if (role === 'ComponentDrill' && qualifier === 'PressFit' && file[3] !== 'PTH')
      yield issue('PressFit requires a plated through hole.');
    if (
      role?.endsWith('Pad') &&
      file[0] !== 'Copper' &&
      !(file[0] === 'Component' && role === 'FiducialPad') &&
      file[0] !== 'Pads'
    )
      yield issue('Pad functions belong on copper. Use Material for mask and paste openings.');
    if (
      file[0] === 'Copper' &&
      file[2] === 'Inr' &&
      oneOf(role, 'SMDPad BGAPad ConnectorPad TestPad')
    )
      yield issue('This pad function requires an outer copper layer.');
    if (file[0] === 'Copper' && role?.endsWith('Pad') && role !== 'AntiPad' && !isFlash)
      yield issue('Copper pads require flashes.');
    if (
      file[0] === 'Copper' &&
      isFlash &&
      polarity === 'dark' &&
      oneOf(role, 'Conductor NonConductor CopperBalancing Border OtherCopper')
    )
      yield issue('Reserve copper flashes for pads.');
    if ((file[0] === 'Profile' || role === 'Profile') && isFlash)
      yield issue('Profile requires a closed path or region.');
    if (
      oneOf(file[0], 'Plated NonPlated') &&
      (definition?.template !== 'C' ||
        definition.modifiers.length !== 1 ||
        Number(definition.modifiers[0]) <= 0)
    )
      yield issue('Drill/rout objects require circular apertures.');
    if (file[0] !== 'Component') continue;
    const inch = definition?.units === 'in';
    const diameter =
      Number(definition?.modifiers[0]) * (flash?.scale ?? object.transform?.scale ?? 1);
    // LS and the aperture diameter are parsed separately. Allow only
    // multiplication round-off, not a physical marker-size tolerance.
    const size = (mm: number, inches: number) => {
      const expected = inch ? inches : mm;
      return Math.abs(diameter - expected) <= 4 * Number.EPSILON * expected;
    };
    const circle = (mm: number, inches: number) =>
      definition?.template === 'C' && definition.modifiers.length === 1 && size(mm, inches);
    if (role === 'ComponentMain') {
      if (!flash || !ref || !circle(0.3, 0.012))
        yield issue('ComponentMain requires a circular centroid flash and .C.');
      if (ref && mains.has(ref)) yield issue('Duplicate component main reference.');
      if (ref) mains.add(ref);
    } else if (role === 'ComponentOutline') {
      if (flash || !ref || !circle(0.1, 0.004))
        yield issue('ComponentOutline requires circular draws and .C.');
      if (ref) refs.set(ref, object);
    } else if (role === 'ComponentPin') {
      // A single-axis reflection reverses the polygon angle before LR.
      // A diamond is invariant under quarter turns.
      const sign = flash?.mirror === 'X' || flash?.mirror === 'Y' ? -1 : 1;
      const angle =
        (sign * (Number(definition?.modifiers[2] ?? 0) % 90) + ((flash?.rotation ?? 0) % 90)) / 90;
      const key =
        definition?.template === 'P' &&
        size(0.36, 0.014) &&
        Number(definition.modifiers[1]) === 4 &&
        Math.abs(angle - Math.round(angle)) <= 4 * Number.EPSILON &&
        definition.modifiers.length <= 3;
      if (!flash || !pin?.[0] || !pin[1] || !(key || circle(0.1, 0.004)))
        yield issue('ComponentPin requires a pin marker flash and .P.');
      if (pin?.[0] && key) {
        const previous = keyPins.get(pin[0]);
        if (previous !== undefined && previous !== pin[1])
          yield issue('Multiple key pins for one component.');
        keyPins.set(pin[0], pin[1] ?? '');
      }
      if (pin?.[0]) refs.set(pin[0], object);
    } else if (role === 'FiducialPad' && qualifier === 'Local') {
      if (!flash || !ref || !circle(0, 0))
        yield issue('Local component fiducial requires a zero-size flash and .C.');
      if (ref) refs.set(ref, object);
    }
  }
  for (const [ref, object] of refs)
    if (!mains.has(ref))
      yield { message: 'Missing ComponentMain for ' + ref + '.', span: object.span };
}
