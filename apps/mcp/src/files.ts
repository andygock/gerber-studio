import { randomUUID } from 'node:crypto';
import {
  constants,
  linkSync,
  lstatSync,
  realpath,
  realpathSync,
  type Stats,
  statSync,
} from 'node:fs';
import { lstat, open, stat, unlink } from 'node:fs/promises';
import { basename, dirname, join, sep } from 'node:path';
import { promisify } from 'node:util';
import { projectLimits } from '@gerber-studio/project/import/config';
import { libraryLimits } from '@gerber-studio/project/library/model';

const canonicalPath = promisify(realpath.native);

const fileLimits = {
  '.gerberstudio': projectLimits.compressed,
  '.gsaplib': libraryLimits.compressed,
};
type FileExtension = keyof typeof fileLimits;

function relativePath(path: string, extension: FileExtension): string[] {
  const segments = path.split(/[\\/]/);
  // Also reject Win32 aliases and alternate streams when the server runs on another platform.
  if (
    !path.toLowerCase().endsWith(extension) ||
    segments.some(
      (segment) =>
        !segment ||
        /[<>:"|?*\p{Cc}]/u.test(segment) ||
        /[. ]$/.test(segment) ||
        /^(?:con|conin\$|conout\$|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?: *\.|$)/i.test(segment),
    )
  ) {
    throw new Error(
      `Use a relative ${extension} path without traversal or special path components.`,
    );
  }
  return segments;
}

function sameFile(a: Stats, b: Stats): boolean {
  return a.dev === b.dev && a.ino === b.ino;
}

function fileError(error: unknown): never {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  if (code === 'EEXIST') throw new Error('The destination already exists.');
  if (code === 'ENOENT') throw new Error('The project file or parent directory does not exist.');
  if (code === 'EXDEV' || code === 'ENOTSUP' || code === 'EOPNOTSUPP')
    throw new Error('The destination filesystem must support hard links for exclusive saves.');
  if (typeof code === 'string') throw new Error(`Project file access failed (${code}).`);
  throw error;
}

export class ProjectDirectory {
  private constructor(
    private readonly root: string,
    private readonly identity: Stats,
  ) {}

  static async open(path: string): Promise<ProjectDirectory> {
    const root = await canonicalPath(path);
    const identity = await stat(root);
    if (!identity.isDirectory()) throw new Error('The project directory must be a directory.');
    return new ProjectDirectory(root, identity);
  }

  private checkRoot() {
    if (!sameFile(statSync(this.root), this.identity))
      throw new Error('The configured project directory has changed.');
  }

  private async inside(path: string): Promise<string> {
    this.checkRoot();
    const resolved = await canonicalPath(path);
    // Compare canonical components exactly, including on case-sensitive Windows directories.
    const prefix = this.root.endsWith(sep) ? this.root : this.root + sep;
    if (resolved !== this.root && !resolved.startsWith(prefix))
      throw new Error('The path resolves outside the configured project directory.');
    return resolved;
  }

  async read(
    path: string,
    signal: AbortSignal,
    extension: FileExtension = '.gerberstudio',
  ): Promise<Uint8Array<ArrayBuffer>> {
    const segments = relativePath(path, extension);
    const limit = fileLimits[extension];
    try {
      const requested = join(this.root, ...segments);
      const resolved = await this.inside(requested);
      const entry = await lstat(resolved);
      if (!entry.isFile()) throw new Error('The project path must refer to a regular file.');
      if (entry.size > limit) throw new Error('File exceeds its size limit.');
      signal.throwIfAborted();
      const file = await open(
        resolved,
        constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
      );
      try {
        const actual = await file.stat();
        if (
          !actual.isFile() ||
          !sameFile(entry, actual) ||
          (await this.inside(requested)) !== resolved
        )
          throw new Error('The project path changed while opening.');
        if (actual.size > limit) throw new Error('File exceeds its size limit.');
        const bytes = new Uint8Array(actual.size);
        let offset = 0;
        while (offset < bytes.length) {
          signal.throwIfAborted();
          const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
          if (!bytesRead) throw new Error('The project file changed while reading.');
          offset += bytesRead;
        }
        const after = await file.stat();
        if (after.size !== actual.size || after.mtimeMs !== actual.mtimeMs)
          throw new Error('The project file changed while reading.');
        signal.throwIfAborted();
        return bytes;
      } finally {
        await file.close();
      }
    } catch (error) {
      fileError(error);
    }
  }

  async publish(
    path: string,
    encode: () => Promise<Uint8Array>,
    signal: AbortSignal,
  ): Promise<string> {
    const segments = relativePath(path, '.gerberstudio');
    const requested = join(this.root, ...segments);
    const requestedParent = dirname(requested);
    try {
      const parent = await this.inside(requestedParent);
      const identity = await stat(parent);
      if (!identity.isDirectory()) throw new Error('The output parent must be a directory.');
      const verifyParent = () => {
        this.checkRoot();
        if (
          realpathSync.native(requestedParent) !== parent ||
          !sameFile(statSync(parent), identity)
        )
          throw new Error('The destination directory changed while saving.');
      };
      const bytes = await encode();
      verifyParent();
      const target = join(parent, basename(requested));
      const temporary = join(parent, `.gerber-studio-${randomUUID()}.tmp`);
      signal.throwIfAborted();
      const file = await open(temporary, 'wx', 0o600);
      try {
        let staged: Stats;
        try {
          await file.writeFile(bytes, { signal });
          await file.sync();
          staged = await file.stat();
        } finally {
          await file.close();
        }
        // Linking publishes the validated file in one operation and fails for any existing name,
        // including dangling symlinks. The synchronous commit leaves no await after checking cancellation.
        verifyParent();
        if (!sameFile(lstatSync(temporary), staged))
          throw new Error('The temporary project file changed while saving.');
        signal.throwIfAborted();
        linkSync(temporary, target);
        return segments.join('/');
      } finally {
        // Skip cleanup if the canonical parent has changed.
        try {
          if (realpathSync.native(parent) === parent && sameFile(statSync(parent), identity))
            await unlink(temporary);
        } catch {
          process.stderr.write('Gerber Studio MCP could not clean up a temporary save file.\n');
        }
      }
    } catch (error) {
      fileError(error);
    }
  }
}
