import { Inflate } from 'fflate';

// Bound compressed input, declared expansion and actual output separately.
// Root gerber.config.ts supplies Gerber ZIP policy; project callers pass their separate policy.
import { zipLimits } from './config.js';

export { zipLimits } from './config.js';
// Project archives contain larger geometry entries; callers choose a separate bounded policy without
// relaxing Gerber ZIP import limits. The structural and CRC checks remain identical.
export interface ZipLimits {
  readonly compressed: number;
  readonly total: number;
  readonly entry: number | ((name: string) => number);
  readonly entries: number;
  readonly ratio: number;
}
export interface ZipEntry {
  readonly name: string;
  readonly bytes: Uint8Array;
}
interface Member {
  name: string;
  size: number;
  limit: number;
  compressed: number;
  crc: number;
  method: number;
  local: number;
  recordEnd: number;
  start: number;
  end: number;
  directory: boolean;
}
export class ZipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipError';
  }
}
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  let v = i;
  for (let j = 0; j < 8; j++) v = v & 1 ? 0xedb88320 ^ (v >>> 1) : v >>> 1;
  return v >>> 0;
});
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ (crcTable[(crc ^ byte) & 255] ?? 0);
  return (crc ^ 0xffffffff) >>> 0;
}
// Names are provenance labels only, but ambiguous/traversal/control names still fail admission.
function pathName(bytes: Uint8Array, utf8: boolean): string {
  if (!utf8 && bytes.some((b) => b > 127))
    throw new ZipError('Non-UTF-8 archive names are unsupported.');
  let name: string;
  try {
    name = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new ZipError('Invalid UTF-8 archive name.');
  }
  if (
    !name ||
    name.length > 512 ||
    Array.from(name).some(
      (c) =>
        c === ':' ||
        c === '\\' ||
        c.charCodeAt(0) < 32 ||
        (c.charCodeAt(0) >= 127 && c.charCodeAt(0) <= 159) ||
        /[\u202a-\u202e\u2066-\u2069]/.test(c),
    ) ||
    name.startsWith('/')
  )
    throw new ZipError('Unsafe archive path.');
  const parts = name.replace(/\/$/, '').split('/');
  if (parts.some((p) => !p || p === '.' || p === '..' || /[. ]$/.test(p)))
    throw new ZipError('Archive path traversal or ambiguous name.');
  return name;
}
export function inspectZip(bytes: Uint8Array, limits: ZipLimits): Member[] {
  if (bytes.length > limits.compressed)
    throw new ZipError(
      `Archive size is ${bytes.length} bytes (compressed size limit ${limits.compressed} bytes).`,
    );
  if (bytes.length < 22)
    throw new ZipError(`ZIP is truncated at ${bytes.length} bytes (minimum 22 bytes).`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (i: number) => view.getUint16(i, true),
    u32 = (i: number) => view.getUint32(i, true);
  let eocd = -1;
  // ZIP32 permits a 65535-byte trailing comment; accept only an EOCD whose comment reaches the actual end.
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--)
    if (u32(i) === 0x06054b50 && i + 22 + u16(i + 20) === bytes.length) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw new ZipError('Missing ZIP directory.');
  const count = u16(eocd + 10),
    size = u32(eocd + 12),
    offset = u32(eocd + 16);
  if (
    u16(eocd + 4) !== 0 ||
    u16(eocd + 6) !== 0 ||
    u16(eocd + 8) !== count ||
    count === 65535 ||
    size === 0xffffffff ||
    offset === 0xffffffff
  )
    throw new ZipError('Multi-disk and ZIP64 archives are unsupported.');
  if (count > limits.entries)
    throw new ZipError(`ZIP directory declares ${count} entries (limit ${limits.entries}).`);
  if (offset + size !== eocd) throw new ZipError('Invalid ZIP directory size or offset.');
  const members: Member[] = [];
  let cursor = offset,
    total = 0;
  for (let n = 0; n < count; n++) {
    if (cursor + 46 > eocd || u32(cursor) !== 0x02014b50)
      throw new ZipError('Truncated ZIP entry.');
    const flags = u16(cursor + 8),
      method = u16(cursor + 10),
      crc = u32(cursor + 16),
      compressed = u32(cursor + 20),
      original = u32(cursor + 24);
    const nameLength = u16(cursor + 28),
      extra = u16(cursor + 30),
      comment = u16(cursor + 32),
      local = u32(cursor + 42),
      next = cursor + 46 + nameLength + extra + comment;
    if (
      next > eocd ||
      u16(cursor + 34) !== 0 ||
      compressed === 0xffffffff ||
      original === 0xffffffff ||
      local === 0xffffffff
    )
      throw new ZipError('Invalid ZIP entry or ZIP64 sentinel.');
    if (flags & ~0x080e || flags & 1 || ![0, 8].includes(method))
      throw new ZipError('Encrypted or unsupported ZIP member.');
    const nameBytes = bytes.subarray(cursor + 46, cursor + 46 + nameLength),
      name = pathName(nameBytes, !!(flags & 0x0800));
    if (/\.zip$/i.test(name)) throw new ZipError('Nested archives are unsupported.');
    const mode = u32(cursor + 38) >>> 16;
    if ((mode & 0xf000) === 0xa000) throw new ZipError('Symbolic links are unsupported.');
    if (method === 0 && compressed !== original) throw new ZipError('Stored ZIP length mismatch.');
    total += original;
    const limit = typeof limits.entry === 'number' ? limits.entry : limits.entry(name);
    if (original > limit)
      throw new ZipError(
        `ZIP member "${name}" declares ${original} expanded bytes (per-member limit ${limit} bytes).`,
      );
    if (total > limits.total)
      throw new ZipError(
        `ZIP members through "${name}" declare ${total} expanded bytes (archive limit ${limits.total} bytes).`,
      );
    if (original > Math.max(1, compressed) * limits.ratio)
      throw new ZipError(
        `ZIP member "${name}" declares ${original} expanded bytes from ${compressed} compressed bytes (expansion ratio limit ${limits.ratio}:1).`,
      );
    if (
      local + 30 > offset ||
      u32(local) !== 0x04034b50 ||
      u16(local + 6) !== flags ||
      u16(local + 8) !== method
    )
      throw new ZipError('ZIP local header mismatch.');
    const localName = u16(local + 26),
      localExtra = u16(local + 28),
      start = local + 30 + localName + localExtra,
      end = start + compressed;
    if (
      start > offset ||
      end > offset ||
      localName !== nameLength ||
      !nameBytes.every((b, i) => b === bytes[local + 30 + i])
    )
      throw new ZipError('Invalid ZIP member boundaries/name.');
    if (
      !(flags & 8) &&
      (u32(local + 14) !== crc || u32(local + 18) !== compressed || u32(local + 22) !== original)
    )
      throw new ZipError('ZIP local size/CRC mismatch.');
    let recordEnd = end;
    if (flags & 8) {
      const descriptor = end + (end + 4 <= offset && u32(end) === 0x08074b50 ? 4 : 0);
      if (
        descriptor + 12 > offset ||
        u32(descriptor) !== crc ||
        u32(descriptor + 4) !== compressed ||
        u32(descriptor + 8) !== original
      )
        throw new ZipError('ZIP data descriptor mismatch.');
      recordEnd = descriptor + 12;
    }
    // Include headers and optional descriptors in overlap checks so one member cannot alias another record.
    if (members.some((m) => local < m.recordEnd && recordEnd > m.local))
      throw new ZipError('Overlapping ZIP member data.');
    members.push({
      name,
      size: original,
      limit,
      compressed,
      crc,
      method,
      local,
      recordEnd,
      start,
      end,
      directory: name.endsWith('/'),
    });
    cursor = next;
  }
  if (cursor !== offset + size) throw new ZipError('ZIP directory size mismatch.');
  return members;
}
/** Inspect all bounds before inflation; chunked input prevents lying size headers from causing unbounded allocation. */
export function extractZip(
  bytes: Uint8Array,
  onProgress: (name: string, index: number, total: number) => void = () => {},
  limits: ZipLimits = zipLimits,
): ZipEntry[] {
  const members = inspectZip(bytes, limits),
    result: ZipEntry[] = [];
  for (const [index, member] of members.entries()) {
    onProgress(member.name, index, members.length);
    let data: Uint8Array;
    if (member.method === 0) {
      data = bytes.slice(member.start, member.end);
    } else {
      data = new Uint8Array(member.size);
      let written = 0,
        finished = false;
      // Do not trust declared sizes: check each emitted chunk before copying into the bounded destination.
      const inflate = new Inflate((chunk, final) => {
        const expandedBytes = written + chunk.length;
        if (expandedBytes > member.size || expandedBytes > member.limit)
          throw new ZipError(
            `Actual ZIP expansion of "${member.name}" reached ${expandedBytes} bytes (declared ${member.size} bytes, per-member limit ${member.limit} bytes).`,
          );
        data.set(chunk, written);
        written += chunk.length;
        finished = final;
      });
      try {
        for (let cursor = member.start; cursor < member.end; cursor += 1024)
          inflate.push(
            bytes.subarray(cursor, Math.min(cursor + 1024, member.end)),
            cursor + 1024 >= member.end,
          );
      } catch (error) {
        if (error instanceof ZipError) throw error;
        throw new ZipError('Corrupt DEFLATE member.');
      }
      if (!finished || written !== member.size)
        throw new ZipError('Truncated or mismatched DEFLATE member.');
    }
    if (crc32(data) !== member.crc) throw new ZipError('ZIP checksum mismatch.');
    if (!member.directory) result.push({ name: member.name, bytes: data });
    onProgress(member.name, index + 1, members.length);
  }
  return result;
}
