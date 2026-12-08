import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  truncate,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { resolveExposures, selectionItems } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { replayDrawings } from '@gerber-studio/project/artwork/drawing';
import { replayReplacements } from '@gerber-studio/project/artwork/operations';
import { defaultProfileSnapshot } from '@gerber-studio/project/artwork/stencil-analysis';
import { withLayers } from '@gerber-studio/project/board';
import { gerberOptions } from '@gerber-studio/project/import/config';
import { encodeLibrary } from '@gerber-studio/project/library/codec';
import { emptyLibrary, libraryGeometry, libraryLimits } from '@gerber-studio/project/library/model';
import { decodeProject, encodeProject, projectLimits } from '@gerber-studio/project/project/codec';
import { defaultExportSettings } from '@gerber-studio/project/project/settings';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { runJob } from '../dist/run-job.js';

const executable = fileURLToPath(new URL('../dist/index.js', import.meta.url));

async function directory(t) {
  const root = await mkdtemp(join(tmpdir(), 'gerber-studio-mcp-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

async function connect(t, projectDir) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [executable, '--project-dir', projectDir],
    stderr: 'pipe',
  });
  const client = new Client({ name: 'sidecar integration', version: '1.0.0' });
  const errors = [];
  const stderr = [];
  client.onerror = (error) => errors.push(error);
  transport.stderr.on('data', (data) => stderr.push(data.toString()));
  t.after(async () => {
    await client.close();
    assert.deepEqual(errors, []);
    assert.equal(stderr.join(''), '');
  });
  await client.connect(transport);
  return client;
}

function call(client, name, args) {
  return client.callTool({ name, arguments: args });
}

function success(result) {
  assert.equal(result.isError, undefined, result.content[0]?.text);
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
  return result.structuredContent;
}

function failure(result, pattern) {
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, pattern);
}

function near(value, expected, tolerance) {
  assert.ok(
    Math.abs(value - expected) <= tolerance,
    `${value} differs from ${expected} by more than ${tolerance}`,
  );
}

const rectangle = {
  kind: 'create_rectangle',
  originMm: { x: 2, y: 4 },
  widthMm: 20,
  heightMm: 10,
};

async function fixture(root, pasteSource) {
  // Approved F004 and A001 inputs. F005 is explicitly designated as a paste layer in this project.
  const layers = await Promise.all(
    [
      ['ring', 'f004-clear-hole.gbr', 'Other', 'mm'],
      ['paste', 'f005-layer-mm-rectangle.gbr', 'Paste top', 'mm'],
      ['inch', 'f006-layer-inch-circle.gbr', 'Other', 'in'],
    ].map(async ([id, sourceName, classification, sourceUnits]) => {
      const source =
        (id === 'paste' ? pasteSource : undefined) ??
        (await readFile(
          new URL(`../../../tests/fixtures/gerber/${sourceName}`, import.meta.url),
          'utf8',
        ));
      const { geometry, diagnostics, fileAttributes, objects, parseResult } = interpretGerber(
        source,
        gerberOptions,
      );
      assert.ok(geometry);
      return {
        id,
        sourceName,
        displayName: sourceName,
        source,
        sourceUnits,
        geometry,
        diagnostics,
        parseResult,
        classification,
        classificationSource: 'manual',
        state: 'ready',
        attributes: fileAttributes,
        objectMetadata: objects,
        boundsMm: geometry.boundsMm,
        visible: true,
        colour: '#8ee1bf',
        opacity: 1,
      };
    }),
  );
  const snapshot = {
    board: withLayers(layers),
    interpretationOptions: gerberOptions,
    selected: 'paste',
    settings: defaultExportSettings,
    viewer: {
      camera: { centre: { x: 12, y: 8 }, pixelsPerMm: 12.5 },
      pins: [
        {
          id: 1,
          label: 'Ring',
          kind: 'point',
          clearance: null,
          targets: [
            { point: { x: 1, y: 1 }, label: 'Ring corner', pickKey: 'ring:item-0' },
            { point: { x: 9, y: 9 }, label: 'Other corner', pickKey: 'ring:item-0' },
          ],
        },
        {
          id: 2,
          label: 'Paste',
          kind: 'point',
          clearance: null,
          targets: [
            { point: { x: 25.4, y: 12.7 }, label: 'Paste centre', pickKey: 'paste:item-0' },
            { point: { x: 1, y: 1 }, label: 'Ring corner', pickKey: 'ring:item-0' },
          ],
        },
      ],
    },
  };
  const path = join(root, 'original.gerberstudio');
  await writeFile(path, await encodeProject(snapshot));
  return decodeProject(await readFile(path));
}

test('requires an explicit project directory', () => {
  const result = spawnSync(process.execPath, [executable], { encoding: 'utf8', timeout: 10_000 });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /--project-dir/);
});

test('discovers typed tools, creates editable drawings, applies exact previews and reopens', async (t) => {
  const root = await directory(t);
  const client = await connect(t, root);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(({ name }) => name).sort(), [
    'apply_edit',
    'close_project',
    'create_project',
    'find_apertures',
    'inspect_project',
    'open_project',
    'preview_edit',
    'save_project_as',
    'search_library',
  ]);
  const schema = JSON.stringify(tools.find(({ name }) => name === 'preview_edit').inputSchema);
  assert.match(schema, /areaReductionPercent/);
  assert.match(schema, /keeps 95% of its area/);
  assert.match(schema, /originMm/);
  const initial = success(await call(client, 'create_project', {}));
  assert.equal(initial.revision, 0);
  failure(await call(client, 'create_project', {}), /Close the current project/);
  const cancelled = new AbortController();
  const waiting = client.callTool(
    { name: 'preview_edit', arguments: { ...initial, edit: rectangle } },
    undefined,
    { signal: cancelled.signal },
  );
  cancelled.abort(new Error('Client cancelled the preview'));
  await assert.rejects(waiting, /Client cancelled/);
  assert.equal(
    success(await call(client, 'inspect_project', { projectId: initial.projectId })).layerCount,
    0,
  );
  const proposal = success(await call(client, 'preview_edit', { ...initial, edit: rectangle }));
  assert.equal(proposal.before.areaMm2, 0);
  assert.equal(proposal.after.areaMm2, 200);
  assert.deepEqual(proposal.after.boundsMm, { min: { x: 2, y: 4 }, max: { x: 22, y: 14 } });
  assert.equal(proposal.after.holes, 0);
  const circle = { kind: 'create_circle', centreMm: { x: 30, y: 5 }, radiusMm: 2 };
  const stale = success(await call(client, 'preview_edit', { ...initial, edit: circle }));
  const applied = success(
    await call(client, 'apply_edit', { ...initial, proposalId: proposal.proposalId }),
  );
  assert.deepEqual(applied.after, proposal.after);
  assert.equal(applied.revision, 1);
  const next = { projectId: initial.projectId, revision: applied.revision };
  failure(await call(client, 'apply_edit', { ...initial, proposalId: stale.proposalId }), /stale/);
  failure(await call(client, 'apply_edit', { ...next, proposalId: stale.proposalId }), /stale/);
  failure(
    await call(client, 'save_project_as', { ...initial, path: 'stale.gerberstudio' }),
    /stale/,
  );

  const output = 'rectangle.gerberstudio';
  assert.equal(
    success(await call(client, 'save_project_as', { ...next, path: output })).path,
    output,
  );
  const saved = await readFile(join(root, output));
  const [drawing] = (await decodeProject(saved)).board.layers;
  assert.equal(drawing.drawings[0].id, proposal.affected.drawingId);
  assert.deepEqual(drawing.drawings[0].primitive, {
    kind: 'rectangle',
    origin: { x: 2, y: 4 },
    width: 20,
    height: 10,
    angle: 0,
  });
  assert.equal(replayDrawings(drawing.drawingBase, drawing.drawings).areaMm2, 200);
  failure(await call(client, 'save_project_as', { ...next, path: output }), /already exists/);
  assert.deepEqual(await readFile(join(root, output)), saved);

  // A bounded proposal queue keeps the newest four candidates until apply or close.
  const alternatives = [];
  for (let index = 0; index < 5; index++) {
    alternatives.push(success(await call(client, 'preview_edit', { ...next, edit: circle })));
  }
  failure(
    await call(client, 'apply_edit', { ...next, proposalId: alternatives[0].proposalId }),
    /stale/,
  );
  const last = alternatives.at(-1);
  near(last.after.areaMm2, 4 * Math.PI, 1e-10);
  const circleApplied = success(
    await call(client, 'apply_edit', { ...next, proposalId: last.proposalId }),
  );
  const circleFile = 'with-circle.gerberstudio';
  success(
    await call(client, 'save_project_as', {
      ...next,
      revision: circleApplied.revision,
      path: circleFile,
    }),
  );
  const circleLayer = (await decodeProject(await readFile(join(root, circleFile)))).board.layers[1];
  assert.deepEqual(circleLayer.drawings[0].primitive, {
    kind: 'circle',
    centre: { x: 30, y: 5 },
    radius: 2,
  });
  near(circleLayer.geometry.areaMm2, 4 * Math.PI, 1e-10);

  success(await call(client, 'close_project', { projectId: next.projectId }));
  const reopened = success(await call(client, 'open_project', { path: output }));
  assert.notEqual(reopened.projectId, initial.projectId);
  assert.equal(reopened.revision, 0);
  const info = success(await call(client, 'inspect_project', { projectId: reopened.projectId }));
  assert.equal(info.layers[0].type, 'drawing');
  assert.equal(info.layers[0].drawingCount, 1);
  assert.deepEqual(info.layers[0].boundsMm, proposal.after.boundsMm);
  assert.equal(info.layers[0].areaMm2, 200);
});

test('reduces one paste opening by 5% of its area while preserving holes and alignment', async (t) => {
  const root = await directory(t);
  const original = await fixture(root);
  const client = await connect(t, root);
  const initial = success(await call(client, 'open_project', { path: 'original.gerberstudio' }));
  const { projectId } = initial;
  const board = success(await call(client, 'inspect_project', { projectId }));
  assert.deepEqual(board.boundsMm.min, { x: 1, y: 1 });
  near(board.boundsMm.max.x, 28.4, 1e-9);
  near(board.boundsMm.max.y, 15.24, 1e-9);
  assert.equal(board.layers[0].holes, 1);
  assert.equal(board.layers[0].areaMm2, 48);
  assert.equal(board.layers[2].sourceUnits, 'in');
  assert.doesNotMatch(JSON.stringify(board), /"(?:contours|vertices|sourceOperations|source)"/);
  const { apertures } = success(
    await call(client, 'inspect_project', { projectId, aperturePage: { layerId: 'paste' } }),
  );
  assert.equal(apertures.total, 1);
  assert.equal(apertures.nextOffset, null);
  assert.equal(apertures.items[0].areaMm2, 24);
  const edit = {
    kind: 'reduce_aperture_area',
    layerId: 'paste',
    apertureId: apertures.items[0].id,
    areaReductionPercent: 5,
  };
  failure(
    await call(client, 'preview_edit', { ...initial, edit: { ...edit, apertureId: 'item-999' } }),
    /references/,
  );
  failure(
    await call(client, 'preview_edit', {
      ...initial,
      edit: { ...edit, areaReductionPercent: 100 },
    }),
    /areaReductionPercent/,
  );
  const proposal = success(await call(client, 'preview_edit', { ...initial, edit }));
  assert.equal(proposal.before.areaMm2, 24);
  near(proposal.after.areaMm2, 22.8, 1e-5);
  assert.equal(proposal.affected.apertureBefore.areaMm2, 24);
  near(proposal.affected.apertureAfter.areaMm2, 22.8, 1e-5);
  const scale = Math.sqrt(0.95);
  const { min, max } = proposal.after.boundsMm;
  near(min.x, 25.4 - 3 * scale, 1e-6);
  near(max.x, 25.4 + 3 * scale, 1e-6);
  near(min.y, 12.7 - 2 * scale, 1e-6);
  near(max.y, 12.7 + 2 * scale, 1e-6);
  const applied = success(
    await call(client, 'apply_edit', { ...initial, proposalId: proposal.proposalId }),
  );
  assert.deepEqual(applied.after, proposal.after);
  const path = 'reduced.gerberstudio';
  success(await call(client, 'save_project_as', { projectId, revision: applied.revision, path }));
  const reopened = await decodeProject(await readFile(join(root, path)));
  const [ring, paste, inch] = reopened.board.layers;
  assert.deepEqual(ring.geometry, original.board.layers[0].geometry);
  assert.deepEqual(inch.geometry, original.board.layers[2].geometry);
  assert.equal(paste.source, original.board.layers[1].source);
  assert.deepEqual(paste.geometry.boundsMm, proposal.after.boundsMm);
  assert.equal(paste.geometry.areaMm2, proposal.after.areaMm2);
  assert.equal(paste.geometry.holes, 0);
  assert.deepEqual(
    replayReplacements(paste.artworkReplacementBase, paste.artworkReplacements),
    paste.geometry,
  );
  assert.deepEqual(reopened.viewer, { ...original.viewer, pins: original.viewer.pins.slice(0, 1) });
  assert.deepEqual(reopened.settings, original.settings);
  success(await call(client, 'close_project', { projectId }));
  const reloaded = success(await call(client, 'open_project', { path }));
  const info = success(await call(client, 'inspect_project', { projectId: reloaded.projectId }));
  assert.equal(info.layers.find(({ id }) => id === 'paste').areaMm2, proposal.after.areaMm2);
});

test('rejects invalid archives and path escapes and publishes only one competing save', async (t) => {
  const root = await directory(t);
  const outside = await directory(t);
  await fixture(root);
  await fixture(outside);
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  await symlink(outside, join(root, 'escape'), linkType);
  const nested = join(root, 'Nested');
  await mkdir(nested);
  await symlink(nested, join(root, 'inside'), linkType);
  const linkedFile = 'escape-file.gerberstudio';
  let fileSymlink = true;
  try {
    await symlink(join(outside, 'original.gerberstudio'), join(root, linkedFile), 'file');
  } catch (error) {
    if (process.platform !== 'win32' || error.code !== 'EPERM') throw error;
    fileSymlink = false;
    t.diagnostic(
      'Windows file symlink creation requires a privilege unavailable to the test process.',
    );
  }
  await writeFile(join(root, 'invalid.gerberstudio'), 'wrong format');
  await writeFile(join(root, 'oversize.gerberstudio'), '');
  await truncate(join(root, 'oversize.gerberstudio'), projectLimits.compressed + 1);
  const first = await connect(t, root);
  const second = await connect(t, root);

  for (const path of [
    '../original.gerberstudio',
    '..\\original.gerberstudio',
    'C:original.gerberstudio',
    join(outside, 'original.gerberstudio'),
    'CON.gerberstudio',
    'original.gerberstudio:alternate.gerberstudio',
  ]) {
    failure(await call(first, 'open_project', { path }), /relative/);
  }
  failure(await call(first, 'open_project', { path: 'escape/original.gerberstudio' }), /outside/);
  if (fileSymlink) failure(await call(first, 'open_project', { path: linkedFile }), /outside/);
  failure(await call(first, 'open_project', { path: 'invalid.gerberstudio' }), /archive|ZIP/i);
  failure(await call(first, 'open_project', { path: 'oversize.gerberstudio' }), /size limit/);

  const a = success(await call(first, 'open_project', { path: 'original.gerberstudio' }));
  const b = success(await call(second, 'open_project', { path: 'original.gerberstudio' }));
  failure(
    await call(first, 'save_project_as', { ...a, path: 'escape/output.gerberstudio' }),
    /outside/,
  );
  assert.ok(!(await readdir(outside)).includes('output.gerberstudio'));
  const nestedSave = success(
    await call(first, 'save_project_as', { ...a, path: 'inside\\safe.gerberstudio' }),
  );
  assert.equal(nestedSave.path, 'inside/safe.gerberstudio');
  assert.equal(
    (await decodeProject(await readFile(join(nested, 'safe.gerberstudio')))).board.layers.length,
    3,
  );
  const path = 'competing.gerberstudio';
  const outcomes = await Promise.all([
    call(first, 'save_project_as', { ...a, path }),
    call(second, 'save_project_as', { ...b, path }),
  ]);
  assert.equal(outcomes.filter(({ isError }) => !isError).length, 1);
  failure(
    outcomes.find(({ isError }) => isError),
    /already exists/,
  );
  assert.equal((await decodeProject(await readFile(join(root, path)))).board.layers.length, 3);
  assert.ok(!(await readdir(root)).some((file) => file.endsWith('.tmp')));
});

test('terminates a started project worker on cancellation', async () => {
  const controller = new AbortController();
  const request = runJob('drawing', { layers: [], edit: rectangle }, controller.signal);
  controller.abort(new Error('Stop project worker'));
  await assert.rejects(request, /Stop project worker/);
  const available = await runJob(
    'drawing',
    { layers: [], edit: rectangle },
    new AbortController().signal,
  );
  assert.equal(available.summary.after.areaMm2, 200);
});

const multiApertureSource = [
  '%FSLAX26Y26*%',
  '%MOMM*%',
  '%ADD10R,6X4*%',
  '%ADD11R,2X1*%',
  '%ADD12C,2*%',
  'D10*',
  'X25400000Y12700000D03*',
  'X35400000Y12700000D03*',
  'D11*',
  'X45400000Y12700000D03*',
  'D12*',
  'X55400000Y12700000D03*',
  'M02*',
].join('\n');

async function makeLibrary(root) {
  const circle = (radius, polarity) => ({
    polarity,
    shape: { kind: 'circle', centre: { x: 0.5, y: 0 }, radius },
  });
  const ring = libraryGeometry(resolveExposures([circle(1, 'dark'), circle(0.5, 'clear')]));
  const libraryPath = 'review.gsaplib';
  const revision = {
    geometry: ring,
    name: 'Annular pattern',
    notes: 'Approved stencil trial',
    anchor: { x: 0, y: 0 },
    tags: ['ring'],
    created: '2026-12-09T00:00:00Z',
  };
  await writeFile(
    join(root, libraryPath),
    await encodeLibrary({
      ...emptyLibrary(),
      entries: [
        {
          id: 'ring',
          current: 'ring-new',
          revisions: [
            { ...revision, id: 'ring-old' },
            {
              ...revision,
              id: 'ring-new',
              name: 'Alternate pattern',
              geometry: libraryGeometry(resolveExposures([circle(0.75, 'dark')])),
            },
          ],
        },
        {
          id: 'offset',
          current: 'offset-v1',
          revisions: [
            {
              ...revision,
              id: 'offset-v1',
              name: 'Inset 0.75',
              tags: ['inset'],
              stencil: {
                version: 1,
                frame: { axes: 'world', angleDegrees: 0 },
                edit: { kind: 'offset', distanceMm: -0.75 },
                customer: '',
                family: '',
                profile: defaultProfileSnapshot,
              },
            },
          ],
        },
      ],
    }),
  );
  return libraryPath;
}

test('finds openings by physical dimensions, shape and layer-local D-code and applies one batch', async (t) => {
  const root = await directory(t);
  await fixture(root, multiApertureSource);
  const client = await connect(t, root);
  const initial = success(await call(client, 'open_project', { path: 'original.gerberstudio' }));
  const search = { ...initial, layerId: 'paste' };
  const filters = {
    widthMm: { min: 5.999999, max: 6.000001 },
    heightMm: { min: 3.999999, max: 4.000001 },
    areaMm2: { min: 23.999999, max: 24.000001 },
    shape: 'rectangle',
    dcode: 10,
  };
  const { apertures } = success(await call(client, 'find_apertures', { ...search, filters }));
  assert.equal(apertures.total, 2);
  assert.ok(apertures.items.every(({ dcode, shape }) => dcode === 10 && shape === 'rectangle'));
  assert.deepEqual(
    success(await call(client, 'find_apertures', { ...search, filters, offset: 1 })).apertures
      .items,
    apertures.items.slice(1),
  );
  const circle = success(
    await call(client, 'find_apertures', { ...search, filters: { shape: 'circle' } }),
  );
  assert.equal(circle.apertures.total, 1);
  assert.equal(circle.apertures.items[0].dcode, 12);
  near(circle.apertures.items[0].areaMm2, Math.PI, 1e-10);
  failure(
    await call(client, 'find_apertures', { ...search, filters: { widthMm: { min: 6, max: 5 } } }),
    /minimum/i,
  );
  const apertureIds = apertures.items.map(({ id }) => id);
  const edit = {
    kind: 'reduce_aperture_area_batch',
    layerId: 'paste',
    apertureIds,
    areaReductionPercent: 5,
  };
  failure(
    await call(client, 'preview_edit', {
      ...initial,
      edit: { ...edit, apertureIds: [apertureIds[0], apertureIds[0]] },
    }),
    /unique/i,
  );
  const none = success(
    await call(client, 'preview_edit', {
      ...initial,
      edit: { ...edit, apertureIds: ['item-999'] },
    }),
  );
  assert.equal(none.proposalId, null);
  assert.equal(none.affected.skipped[0].apertureId, 'item-999');
  const proposal = success(
    await call(client, 'preview_edit', {
      ...initial,
      edit: { ...edit, apertureIds: [...apertureIds, 'item-999'] },
    }),
  );
  assert.equal(proposal.affected.editedCount, 2);
  assert.deepEqual(
    proposal.affected.skipped.map(({ apertureId }) => apertureId),
    ['item-999'],
  );
  near(proposal.affected.apertureAfter.areaMm2, 45.6, 2e-5);
  near(proposal.after.areaMm2, 47.6 + Math.PI, 2e-5);
  const applied = success(
    await call(client, 'apply_edit', { ...initial, proposalId: proposal.proposalId }),
  );
  assert.equal(applied.revision, 1);
  assert.deepEqual(applied.after, proposal.after);
  failure(await call(client, 'find_apertures', search), /stale/);
  const output = 'batch.gerberstudio';
  success(
    await call(client, 'save_project_as', {
      projectId: initial.projectId,
      revision: 1,
      path: output,
    }),
  );
  const paste = (await decodeProject(await readFile(join(root, output)))).board.layers[1];
  assert.equal(paste.artworkReplacements.length, 1);
  assert.deepEqual(JSON.parse(paste.artworkReplacements[0].recipe).stencil.targets, apertureIds);
  assert.deepEqual(
    replayReplacements(paste.artworkReplacementBase, paste.artworkReplacements),
    paste.geometry,
  );
});

test('withholds the D-code of coincident flashes with different definitions', async (t) => {
  const root = await directory(t);
  const source = multiApertureSource
    .replace('%ADD12C,2*%', '%ADD12C,2*%\n%ADD13R,6X4*%')
    .replace('M02*', 'D13*\nX25400000Y12700000D03*\nM02*');
  await fixture(root, source);
  const client = await connect(t, root);
  const initial = success(await call(client, 'open_project', { path: 'original.gerberstudio' }));
  const search = { ...initial, layerId: 'paste' };
  const all = success(await call(client, 'find_apertures', search)).apertures.items;
  assert.equal(all.find(({ boundsMm }) => boundsMm.min.x === 22.4).dcode, null);
  const matches = success(
    await call(client, 'find_apertures', { ...search, filters: { dcode: 10 } }),
  ).apertures.items;
  assert.equal(matches.length, 1);
  assert.equal(matches[0].boundsMm.min.x, 32.4);
});

test('searches a local library backup and saves a pinned pattern and preset with partial results', async (t) => {
  const root = await directory(t);
  const path = await makeLibrary(root);
  await fixture(root, multiApertureSource);
  const client = await connect(t, root);
  await writeFile(join(root, 'bad.gsaplib'), 'damaged backup');
  await writeFile(join(root, 'large.gsaplib'), '');
  await truncate(join(root, 'large.gsaplib'), libraryLimits.compressed + 1);
  failure(await call(client, 'search_library', { path: '../review.gsaplib' }), /relative/);
  failure(await call(client, 'search_library', { path: 'original.gerberstudio' }), /gsaplib/);
  failure(await call(client, 'search_library', { path: 'bad.gsaplib' }), /archive|ZIP/i);
  failure(await call(client, 'search_library', { path: 'large.gsaplib' }), /size limit/);
  const patterns = success(
    await call(client, 'search_library', { path, kind: 'pattern', query: 'STENCIL ring' }),
  );
  assert.equal(patterns.total, 1);
  const history = success(
    await call(client, 'search_library', { path, entryId: 'ring', query: 'annular' }),
  );
  assert.equal(history.total, 1);
  const pattern = history.entries[0];
  assert.equal(pattern.revisionId, 'ring-old');
  assert.equal(pattern.current, false);
  assert.equal(pattern.holes, 1);
  assert.doesNotMatch(JSON.stringify(pattern), /"(?:contours|vertices|sourceOperations)"/);
  const {
    entries: [preset],
  } = success(await call(client, 'search_library', { path, kind: 'stencil_preset' }));
  assert.equal(preset.editKind, 'offset');
  assert.equal(preset.ineligibility, null);

  const initial = success(await call(client, 'open_project', { path: 'original.gerberstudio' }));
  const { apertures } = success(
    await call(client, 'find_apertures', { ...initial, layerId: 'paste', filters: { dcode: 10 } }),
  );
  const target = apertures.items[0];
  const centreX = (target.boundsMm.min.x + target.boundsMm.max.x) / 2;
  const edit = {
    kind: 'apply_library_pattern',
    layerId: 'paste',
    apertureIds: [target.id],
    rotationDegrees: 90,
    library: { path, entryId: pattern.entryId, revisionId: pattern.revisionId },
  };
  failure(
    await call(client, 'preview_edit', {
      ...initial,
      edit: { ...edit, library: { ...edit.library, revisionId: 'missing' } },
    }),
    /revision/,
  );
  const replacement = success(await call(client, 'preview_edit', { ...initial, edit }));
  near(replacement.affected.apertureAfter.areaMm2, 0.75 * Math.PI, 1e-10);
  assert.equal(replacement.affected.apertureAfter.holes, 1);
  near(replacement.affected.apertureAfter.boundsMm.min.x, centreX - 1, 1e-9);
  near(replacement.affected.apertureAfter.boundsMm.max.y, 14.2, 1e-9);
  assert.equal(replacement.affected.library.revisionId, 'ring-old');
  await rm(join(root, path));
  const applied = success(
    await call(client, 'apply_edit', { ...initial, proposalId: replacement.proposalId }),
  );
  assert.deepEqual(applied.after, replacement.after);
  const output = 'library.gerberstudio';
  success(
    await call(client, 'save_project_as', {
      projectId: initial.projectId,
      revision: 1,
      path: output,
    }),
  );
  const restored = (await decodeProject(await readFile(join(root, output)))).board.layers[1];
  assert.equal(restored.geometry.holes, 1);
  assert.equal(restored.geometry.areaMm2, replacement.after.areaMm2);
  const recipe = JSON.parse(restored.artworkReplacements[0].recipe);
  assert.equal(recipe.libraryPattern.holes, 1);
  assert.equal(recipe.alignment.angleDegrees, 90);
  assert.deepEqual(
    replayReplacements(restored.artworkReplacementBase, restored.artworkReplacements),
    restored.geometry,
  );

  await makeLibrary(root);
  const next = { projectId: initial.projectId, revision: 1 };
  const remaining = success(
    await call(client, 'find_apertures', {
      ...next,
      layerId: 'paste',
      filters: { shape: 'rectangle' },
    }),
  ).apertures.items;
  assert.equal(remaining.length, 2);
  const presetProposal = success(
    await call(client, 'preview_edit', {
      ...next,
      edit: {
        kind: 'apply_stencil_preset',
        layerId: 'paste',
        apertureIds: remaining.map(({ id }) => id),
        library: { path, entryId: preset.entryId, revisionId: preset.revisionId },
      },
    }),
  );
  assert.equal(presetProposal.affected.editedCount, 1);
  const small = remaining.find(({ areaMm2 }) => areaMm2 < 3);
  assert.equal(presetProposal.affected.skipped[0].apertureId, small.id);
  assert.match(presetProposal.affected.skipped[0].reason, /entire target/);
  near(presetProposal.affected.apertureAfter.areaMm2, 11.25, 1e-8);
  assert.equal(presetProposal.after.holes, 1);
  const stencilApplied = success(
    await call(client, 'apply_edit', { ...next, proposalId: presetProposal.proposalId }),
  );
  assert.deepEqual(stencilApplied.after, presetProposal.after);
  const presetOutput = 'preset.gerberstudio';
  success(await call(client, 'save_project_as', { ...next, revision: 2, path: presetOutput }));
  const reopened = (await decodeProject(await readFile(join(root, presetOutput)))).board.layers[1];
  const savedPreset = JSON.parse(reopened.artworkReplacements[1].recipe).stencil;
  assert.deepEqual(savedPreset.preset, {
    entryId: 'offset',
    revisionId: 'offset-v1',
    name: 'Inset 0.75',
  });
  assert.deepEqual(savedPreset.edit, { kind: 'offset', distanceMm: -0.75 });
  assert.equal(reopened.geometry.areaMm2, presetProposal.after.areaMm2);
  assert.ok(selectionItems(reopened.geometry).some(({ geometry }) => geometry.holes === 1));
});
