import type { GeometryDocument } from '@gerber-studio/geometry';
import type { PointMm } from '@gerber-studio/shared';
import { type StencilTemplate, validateStencilTemplate } from '../artwork/stencil-templates.js';
import { validateDocument } from '../project/geometry-admission.js';

// The portable model is independent of IndexedDB versions and React state. Revisions are immutable;
// rules pin their replacement revision so metadata edits never change an existing replacement.
export interface LibraryRevision {
  readonly id: string;
  readonly name: string;
  readonly notes: string;
  readonly tags: readonly string[];
  readonly created: string;
  readonly geometry: GeometryDocument;
  readonly stencil?: StencilTemplate;
  // Optional preview input shares the result geometry's physical frame, including offset and rotation.
  readonly stencilBefore?: GeometryDocument;
  readonly anchor: PointMm;
  readonly source?: { readonly format: 'gbr' | 'dxf' | 'svg'; readonly filename: string };
}
export interface LibraryEntry {
  readonly id: string;
  readonly current: string;
  readonly revisions: readonly LibraryRevision[];
}
export interface LibraryRule {
  // Exact definition identity for D-code rebinding; absent means resolved-geometry matching.
  readonly dcode?: { readonly fingerprint: string };
  readonly id: string;
  readonly name: string;
  readonly notes: string;
  readonly entryId: string;
  readonly revisionId: string;
  readonly source: GeometryDocument;
  readonly toleranceMm: number;
}
export interface ApertureLibrary {
  readonly id: string;
  readonly generation: number;
  readonly exportedGeneration: number;
  readonly entries: readonly LibraryEntry[];
  readonly rules: readonly LibraryRule[];
  // Unknown optional JSON extensions survive a compatible read/write cycle.
  readonly extensions: Readonly<Record<string, unknown>>;
}
export const libraryLimits = {
  compressed: 32_000_000,
  total: 64_000_000,
  entry: 60_000_000,
  entries: 8,
  ratio: 10_000,
  shapes: 1000,
  revisions: 5000,
  rules: 1000,
} as const;
export function emptyLibrary(): ApertureLibrary {
  return {
    id: crypto.randomUUID(),
    generation: 0,
    exportedGeneration: -1,
    entries: [],
    rules: [],
    extensions: {},
  };
}
const fail = (): never => {
  throw new Error('Invalid or unsupported aperture library records.');
};
const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const id = (v: unknown): v is string => text(v, 100) && /^[a-zA-Z0-9-]+$/.test(v);
// Bound untrusted optional fields too: JSON parsing alone does not enforce finite coordinates or safe keys.
export function boundedLibraryJson(value: unknown): void {
  let nodes = 0;
  const visit = (v: unknown, depth: number) => {
    if (++nodes > 2_000_000 || depth > 48) fail();
    if (typeof v === 'number' && !Number.isFinite(v)) fail();
    if (v && typeof v === 'object')
      for (const [key, child] of Object.entries(v)) {
        if (['__proto__', 'prototype', 'constructor'].includes(key)) fail();
        visit(child, depth + 1);
      }
  };
  visit(value, 0);
}
export function validateLibrary(value: unknown): ApertureLibrary {
  boundedLibraryJson(value);
  const state = value as ApertureLibrary;
  if (
    !state ||
    !id(state.id) ||
    !Number.isSafeInteger(state.generation) ||
    state.generation < 0 ||
    !Number.isSafeInteger(state.exportedGeneration) ||
    state.exportedGeneration < -1 ||
    state.exportedGeneration > state.generation ||
    !Array.isArray(state.entries) ||
    state.entries.length > libraryLimits.shapes ||
    !Array.isArray(state.rules) ||
    state.rules.length > libraryLimits.rules ||
    !state.extensions ||
    Array.isArray(state.extensions) ||
    typeof state.extensions !== 'object'
  )
    fail();
  const ids = new Set<string>(),
    revisions = new Set<string>();
  for (const entry of state.entries) {
    if (
      !entry ||
      !id(entry.id) ||
      ids.has(entry.id) ||
      !Array.isArray(entry.revisions) ||
      !entry.revisions.length
    )
      fail();
    ids.add(entry.id);
    for (const rev of entry.revisions) {
      if (
        !rev ||
        !id(rev.id) ||
        revisions.has(rev.id) ||
        !text(rev.name, 160) ||
        !rev.name.trim() ||
        !text(rev.notes, 10000) ||
        !Array.isArray(rev.tags) ||
        rev.tags.length > 30 ||
        !rev.tags.every((t) => text(t, 80)) ||
        !text(rev.created, 40) ||
        !Number.isFinite(Date.parse(rev.created)) ||
        !rev.anchor ||
        !Number.isFinite(rev.anchor.x) ||
        !Number.isFinite(rev.anchor.y) ||
        Math.abs(rev.anchor.x) > 1e9 ||
        Math.abs(rev.anchor.y) > 1e9
      )
        fail();
      if (
        rev.source &&
        (!['gbr', 'dxf', 'svg'].includes(rev.source.format) || !text(rev.source.filename, 500))
      )
        fail();
      revisions.add(rev.id);
      if (revisions.size > libraryLimits.revisions) fail();
      if (rev.stencil) validateStencilTemplate(rev.stencil);
      validateDocument(rev.geometry);
      if (rev.stencilBefore !== undefined) {
        if (!rev.stencil || !rev.stencilBefore) fail();
        const before = validateDocument(rev.stencilBefore);
        if (!before.boundsMm || !before.contours.length || before.sourceOperations?.length) fail();
      }
      if (
        !rev.geometry.boundsMm ||
        !rev.geometry.contours.length ||
        rev.geometry.sourceOperations?.length
      )
        fail();
    }
    if (!entry.revisions.some((r) => r.id === entry.current)) fail();
  }
  const ruleIds = new Set<string>();
  for (const rule of state.rules) {
    if (rule?.dcode && !/^[a-f0-9]{64}$/.test(rule.dcode.fingerprint)) fail();
    if (
      !rule ||
      !id(rule.id) ||
      ruleIds.has(rule.id) ||
      !text(rule.name, 160) ||
      !rule.name.trim() ||
      !text(rule.notes, 10000) ||
      !Number.isFinite(rule.toleranceMm) ||
      rule.toleranceMm <= 0 ||
      rule.toleranceMm > 10 ||
      !state.entries
        .find((e) => e.id === rule.entryId)
        ?.revisions.some((r) => r.id === rule.revisionId)
    )
      fail();
    ruleIds.add(rule.id);
    validateDocument(rule.source);
    if (!rule.source.boundsMm || rule.source.sourceOperations?.length) fail();
  }
  return state;
}
export function currentRevision(entry: LibraryEntry): LibraryRevision {
  const rev = entry.revisions.find((r) => r.id === entry.current);
  if (!rev) throw new Error('Library revision unavailable.');
  return rev;
}
// Search names, notes and tags together; every word must match, independent of case or word order.
export function searchLibrary(
  entries: readonly LibraryEntry[],
  query: string,
): readonly LibraryEntry[] {
  const words = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  return entries
    .filter((entry) => {
      const r = currentRevision(entry),
        haystack =
          `${r.name}\n${r.notes}\n${r.tags.join(' ')}\n${r.stencil?.customer ?? ''} ${r.stencil?.family ?? ''}`.toLocaleLowerCase();
      return words.every((word) => haystack.includes(word));
    })
    .sort((a, b) => currentRevision(a).name.localeCompare(currentRevision(b).name));
}
// Geometry snapshots deliberately exclude board-source provenance: an aperture is reusable local material.
export function libraryGeometry(geometry: GeometryDocument): GeometryDocument {
  const { sourceOperations: _source, ...material } = geometry;
  return validateDocument(structuredClone({ ...material, shapes: [] }));
}
export type ImportPolicy = 'skip' | 'copy' | 'replace';
export function mergeLibrary(
  local: ApertureLibrary,
  incoming: ApertureLibrary,
  policy: ImportPolicy,
): ApertureLibrary {
  validateLibrary(incoming);
  const entries = [...local.entries],
    rules = [...local.rules],
    remap = new Map<string, string>(),
    revmap = new Map<string, string>();
  for (const entry of incoming.entries) {
    const index = entries.findIndex((e) => e.id === entry.id);
    if (index < 0) entries.push(entry);
    else if (JSON.stringify(entries[index]) === JSON.stringify(entry) || policy === 'skip')
      continue;
    else if (policy === 'replace') entries[index] = entry;
    else {
      const next = crypto.randomUUID();
      remap.set(entry.id, next);
      entries.push({
        ...entry,
        id: next,
        current: '',
        revisions: entry.revisions.map((r) => {
          const rid = crypto.randomUUID();
          revmap.set(r.id, rid);
          return { ...r, id: rid };
        }),
      });
      const copied = entries[entries.length - 1];
      if (copied)
        entries[entries.length - 1] = { ...copied, current: revmap.get(entry.current) ?? fail() };
    }
  }
  for (const rule of incoming.rules) {
    const mapped = {
      ...rule,
      entryId: remap.get(rule.entryId) ?? rule.entryId,
      revisionId: revmap.get(rule.revisionId) ?? rule.revisionId,
    };
    // A skipped shape conflict may omit the rule's pinned revision; skip that dependent rule as well.
    if (
      !entries
        .find((e) => e.id === mapped.entryId)
        ?.revisions.some((r) => r.id === mapped.revisionId)
    )
      continue;
    const index = rules.findIndex((r) => r.id === mapped.id);
    if (index < 0) rules.push(mapped);
    else if (policy === 'replace') rules[index] = mapped;
    else if (policy === 'copy' && JSON.stringify(rules[index]) !== JSON.stringify(mapped))
      rules.push({ ...mapped, id: crypto.randomUUID() });
  }
  return validateLibrary({ ...local, entries, rules });
}
