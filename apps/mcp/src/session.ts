import { randomUUID } from 'node:crypto';
import { emptyBoard, withLayers } from '@gerber-studio/project/board';
import { gerberOptions } from '@gerber-studio/project/import/config';
import { initialCamera } from '@gerber-studio/project/project/camera';
import type { ProjectSnapshot } from '@gerber-studio/project/project/codec';
import { defaultExportSettings } from '@gerber-studio/project/project/settings';
import type { ProjectDirectory } from './files.js';
import { layerSummary } from './measurements.js';
import type { Jobs } from './project-worker.js';
import { runJob } from './run-job.js';
import type { ApertureFilters, Edit, LibrarySearch } from './schema.js';

type Version = { projectId: string; revision: number };
type Preview = Exclude<Jobs['drawing' | 'aperture-edit']['output'], { layer: null }>;
type AperturePage = { layerId: string; offset?: number | undefined };
const maxPreviews = 4;
const maxQueuedCalls = 32;

export class Session {
  private active: { version: Version; snapshot: ProjectSnapshot } | undefined;
  private readonly previews = new Map<string, Preview>();
  private pending = 0;
  private tail = Promise.resolve();

  constructor(private readonly directory: ProjectDirectory) {}

  enqueue<T>(signal: AbortSignal, work: () => T | Promise<T>): Promise<T> {
    if (this.pending >= maxQueuedCalls) throw new Error('Too many pending project requests.');
    this.pending++;
    const result = this.tail.then(() => {
      signal.throwIfAborted();
      return work();
    });
    const release = () => {
      this.pending--;
    };
    this.tail = result.then(release, release);
    return result;
  }

  private requireClosed() {
    if (this.active)
      throw new Error('Close the current project before creating or opening another.');
  }

  private start(snapshot: ProjectSnapshot): Version {
    const version = { projectId: randomUUID(), revision: 0 };
    this.active = { version, snapshot };
    return version;
  }

  private current(projectId: string, revision?: number) {
    if (!this.active || this.active.version.projectId !== projectId)
      throw new Error('The requested project is no longer open.');
    if (revision !== undefined && this.active.version.revision !== revision)
      throw new Error('The project revision is stale. Inspect the current project and retry.');
    return this.active;
  }

  create() {
    this.requireClosed();
    return this.start({
      board: emptyBoard,
      selected: null,
      settings: defaultExportSettings,
      viewer: { camera: initialCamera, pins: [] },
      interpretationOptions: gerberOptions,
    });
  }

  async open(path: string, signal: AbortSignal) {
    this.requireClosed();
    const bytes = await this.directory.read(path, signal);
    const snapshot = await runJob('decode', bytes, signal, [bytes.buffer]);
    signal.throwIfAborted();
    return this.start(snapshot);
  }

  close(projectId: string) {
    this.current(projectId);
    this.active = undefined;
    this.previews.clear();
    return { projectId, closed: true };
  }

  async inspect(projectId: string, aperturePage: AperturePage | undefined, signal: AbortSignal) {
    const { version, snapshot } = this.current(projectId);
    const { board } = snapshot;
    if (aperturePage) {
      const layer = board.layers.find(({ id }) => id === aperturePage.layerId);
      if (!layer) throw new Error('The requested layer is unavailable.');
      const apertures = await runJob(
        'apertures',
        { layer, offset: aperturePage.offset ?? 0 },
        signal,
      );
      return { ...version, apertures };
    }
    return {
      ...version,
      units: 'mm',
      boundsMm: board.boundsMm,
      selectedLayerId: snapshot.selected,
      layerCount: board.layers.length,
      layers: board.layers.map(layerSummary),
    };
  }

  async findApertures(
    version: Version,
    layerId: string,
    filters: ApertureFilters,
    offset: number,
    signal: AbortSignal,
  ) {
    const { snapshot } = this.current(version.projectId, version.revision);
    const layer = snapshot.board.layers.find(({ id }) => id === layerId);
    if (!layer) throw new Error('The requested layer is unavailable.');
    const apertures = await runJob('find-apertures', { layer, filters, offset }, signal);
    return { ...version, apertures };
  }

  async searchLibrary({ path, ...search }: LibrarySearch, signal: AbortSignal) {
    const bytes = await this.directory.read(path, signal, '.gsaplib');
    return runJob('search-library', { bytes, search }, signal, [bytes.buffer]);
  }

  async preview(version: Version, edit: Edit, signal: AbortSignal) {
    const { snapshot } = this.current(version.projectId, version.revision);
    let proposal: Jobs['drawing' | 'aperture-edit']['output'];
    if ('layerId' in edit) {
      const layer = snapshot.board.layers.find(({ id }) => id === edit.layerId);
      if (!layer) throw new Error('The requested layer is unavailable.');
      const bytes =
        'library' in edit
          ? await this.directory.read(edit.library.path, signal, '.gsaplib')
          : undefined;
      proposal = await runJob(
        'aperture-edit',
        { layer, edit, ...(bytes ? { bytes } : {}) },
        signal,
        bytes ? [bytes.buffer] : [],
      );
    } else {
      const layers = snapshot.board.layers.map(({ colour }) => ({ colour }));
      proposal = await runJob('drawing', { layers, edit }, signal);
    }
    signal.throwIfAborted();
    if (!proposal.layer) return { ...version, proposalId: null, ...proposal.summary };
    // The retained layer is the exact resolved preview. Applying never recomputes the edit.
    const proposalId = randomUUID();
    if (this.previews.size >= maxPreviews) {
      const oldest = this.previews.keys().next();
      if (!oldest.done) this.previews.delete(oldest.value);
    }
    this.previews.set(proposalId, proposal);
    return { ...version, proposalId, ...proposal.summary };
  }

  apply(version: Version, proposalId: string) {
    const { snapshot } = this.current(version.projectId, version.revision);
    const proposal = this.previews.get(proposalId);
    if (!proposal) throw new Error('The proposal is stale or unavailable. Preview the edit again.');
    const { layer, summary } = proposal;
    const layers = [...snapshot.board.layers];
    const index = layers.findIndex(({ id }) => id === layer.id);
    if (index < 0) layers.push(layer);
    else layers[index] = layer;
    const pins = snapshot.viewer.pins.filter(({ targets }) =>
      // A pick key ends in the item/source ID. Layer IDs in older projects may themselves contain ':'.
      targets.every(
        ({ pickKey }) =>
          pickKey === null || pickKey.slice(0, pickKey.lastIndexOf(':')) !== layer.id,
      ),
    );
    const next = { projectId: version.projectId, revision: version.revision + 1 };
    this.active = {
      version: next,
      snapshot: {
        ...snapshot,
        selected: layer.id,
        board: withLayers(layers),
        viewer: { ...snapshot.viewer, pins },
      },
    };
    // All pending proposals were produced against the previous revision.
    this.previews.clear();
    return { ...next, proposalId, ...summary };
  }

  async save(version: Version, path: string, signal: AbortSignal) {
    const { snapshot } = this.current(version.projectId, version.revision);
    const outputPath = await this.directory.publish(
      path,
      () => runJob('encode', snapshot, signal),
      signal,
    );
    return { ...version, path: outputPath };
  }
}
