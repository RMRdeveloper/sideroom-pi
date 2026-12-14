import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open, opendir, realpath, stat, type FileHandle } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import ignore, { type Ignore } from 'ignore';

const GIT_METADATA = '.git';
const MAX_FILE_BYTES = 64_000;
const MAX_DIRECTORY_ENTRIES = 200;
const MAX_SCANNED_ENTRIES = 1_024;
const MAX_LINE_LENGTH = 2_000;
const MAX_LINES = 200;
const MAX_GREP_FILES = 200;
const MAX_GREP_MATCHES = 50;
const MAX_GREP_MATCHES_PER_FILE = 5;
export const MAX_GREP_SEARCH_CHARS = 200;
const MAX_GREP_MESSAGE_CHARS = 300;
const GREP_IGNORE_FILE = '.gitignore';
const GREP_SKIPPED_DIRECTORIES = new Set([
  GIT_METADATA,
  'node_modules',
  'dist',
  'build',
  'coverage',
  'target',
  'vendor',
  '.venv',
  'venv',
  '__pycache__',
  '.next',
  '.cache',
]);

function normalizeSearchRoot(path: string): string {
  const withoutPrefix = path.replace(/^\.\/+/u, '');
  if (withoutPrefix === '.' || withoutPrefix === './') {
    return '';
  }
  return withoutPrefix.replace(/\/+$/u, '');
}

function allowedName(name: string): boolean {
  return name !== GIT_METADATA && ![...name].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);
}

function checkName(name: string): void {
  if (!allowedName(name)) {
    throw new Error('This path is not available for research.');
  }
}

function isMissingPath(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    (error.code === 'ENOENT' || error.code === 'ENOTDIR')
  );
}

function compareNames(
  left: { readonly name: string },
  right: { readonly name: string },
): number {
  if (left.name === right.name) {
    return 0;
  }
  return left.name < right.name ? -1 : 1;
}

function checkedParts(root: string, path: string): string[] {
  if (isAbsolute(path)) {
    throw new Error('Use a path relative to the project.');
  }
  const target = resolve(root, path);
  const inside = relative(root, target);
  if (inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
    throw new Error('The path is outside the project.');
  }
  const parts = inside.split(sep).filter(Boolean);
  for (const part of parts) {
    checkName(part);
  }
  return parts;
}

const DIRECTORY_FLAGS = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;
const FILE_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

interface ResearchRoot {
  readonly path: string;
  readonly device: number;
  readonly inode: number;
}

interface OpenResearchPathRequest {
  readonly root: ResearchRoot;
  readonly path: string;
  readonly directory: boolean;
  readonly signal?: AbortSignal;
}

async function openResearchPath({ root, path, directory, signal }: OpenResearchPathRequest): Promise<FileHandle> {
  signal?.throwIfAborted();
  const parts = checkedParts(root.path, path);
  const opened: FileHandle[] = [];
  let target: FileHandle | undefined;
  let failure: unknown;
  let failed = false;
  try {
    const base = await open(root.path, DIRECTORY_FLAGS);
    opened.push(base);
    const identity = await base.stat();
    signal?.throwIfAborted();
    if (identity.dev !== root.device || identity.ino !== root.inode) {
      throw new Error('The project directory changed. Start research again.');
    }
    let current = base;
    for (const [index, part] of parts.entries()) {
      signal?.throwIfAborted();
      const flags = directory || index < parts.length - 1 ? DIRECTORY_FLAGS : FILE_FLAGS;
      current = await open(`/proc/self/fd/${String(current.fd)}/${part}`, flags);
      opened.push(current);
    }
    signal?.throwIfAborted();
    target = opened.pop();
    if (target === undefined) {
      throw new Error('The project directory could not be opened.');
    }
  } catch (cause) {
    failed = true;
    failure = cause instanceof Error && 'code' in cause && (cause.code === 'ELOOP' || cause.code === 'ENOTDIR')
      ? new Error('Symbolic links and non-directory parents are not available for research.', { cause })
      : cause;
  }
  const closures = await Promise.allSettled(opened.reverse().map(async (handle) => handle.close()));
  const closeErrors = closures.flatMap((closure) => closure.status === 'rejected' ? [closure.reason] : []);
  if (!failed && signal?.aborted) {
    failed = true;
    failure = signal.reason;
  }
  if (closeErrors.length > 0 || failed) {
    if (target !== undefined) {
      try {
        await target.close();
      } catch (cause) {
        closeErrors.push(cause);
      }
    }
    if (closeErrors.length > 0) {
      throw new AggregateError(failed ? [failure, ...closeErrors] : closeErrors, 'Research file handles could not be closed.');
    }
    throw failure;
  }
  if (target === undefined) {
    throw new Error('The project directory could not be opened.');
  }
  return target;
}

async function readBoundedFile(file: FileHandle, signal?: AbortSignal): Promise<Buffer> {
  const buffer = Buffer.alloc(MAX_FILE_BYTES + 1);
  let length = 0;
  while (length < buffer.length) {
    signal?.throwIfAborted();
    const { bytesRead } = await file.read(buffer, length, buffer.length - length, null);
    if (bytesRead === 0) {
      break;
    }
    length += bytesRead;
  }
  signal?.throwIfAborted();
  if (length > MAX_FILE_BYTES) {
    throw new Error('Only regular files of at most 64000 bytes can be read.');
  }
  return buffer.subarray(0, length);
}

async function listDirectory(directory: FileHandle, signal?: AbortSignal): Promise<string> {
  const stream = await opendir(`/proc/self/fd/${String(directory.fd)}`);
  const visible: string[] = [];
  let visited = 0;
  let limited = false;
  for await (const entry of stream) {
    signal?.throwIfAborted();
    if (visited >= MAX_SCANNED_ENTRIES) {
      limited = true;
      break;
    }
    visited += 1;
    if (allowedName(entry.name) && !entry.isSymbolicLink()) {
      visible.push(`${entry.name}${entry.isDirectory() ? '/' : ''}`);
    }
  }
  visible.sort();
  const shown = visible.slice(0, MAX_DIRECTORY_ENTRIES);
  if (shown.length < visible.length) {
    shown.push(`Only the first ${String(MAX_DIRECTORY_ENTRIES)} entries from the scanned entries are shown.`);
  }
  if (limited) {
    shown.push(`Stopped after scanning ${String(MAX_SCANNED_ENTRIES)} entries; the directory listing is incomplete.`);
  }
  return shown.join('\n');
}

export interface ResearchFileEvidence {
  readonly path: string;
  readonly sha256: string;
}

export interface ResearchReaderOptions {
  readonly onRead?: (evidence: ResearchFileEvidence) => void;
}

export interface ResearchReadRange {
  readonly path: string;
  readonly offset?: number;
  readonly signal?: AbortSignal;
}

export interface ResearchLines {
  readonly lines: readonly string[];
  readonly offset: number;
  readonly hasMore: boolean;
}

export interface ResearchGrepRequest {
  readonly path: string;
  readonly text: string;
  readonly signal?: AbortSignal;
}

interface ResearchDirectoryEntry {
  readonly name: string;
  readonly directory: boolean;
}

interface ResearchDirectoryScan {
  readonly entries: readonly ResearchDirectoryEntry[];
  readonly truncated: boolean;
}

interface ResearchIgnoreLayer {
  readonly base: string;
  readonly matcher: Ignore;
}

interface ResearchGrepOutcome {
  readonly matches: readonly string[];
  readonly couldNotRead: string | undefined;
  readonly truncated: string | undefined;
}

export interface ResearchReader {
  list(path: string, signal?: AbortSignal): Promise<string>;
  read(path: string, signal?: AbortSignal): Promise<string>;
  readRange(request: ResearchReadRange): Promise<string>;
  readLines(request: ResearchReadRange): Promise<ResearchLines>;
  grep(request: ResearchGrepRequest): Promise<string>;
}

function formatResearchLines({ lines, offset, hasMore }: ResearchLines): string {
  const shown = lines.map((line, index) => {
    const text = line.length > MAX_LINE_LENGTH ? `${line.slice(0, MAX_LINE_LENGTH)} [line truncated]` : line;
    return `${String(offset + index)}: ${text}`;
  });
  if (shown.length === 0) {
    shown.push(`No lines at or after ${String(offset)}.`);
  } else if (hasMore) {
    shown.push(offset === 1
      ? `Only the first ${String(MAX_LINES)} lines are shown.`
      : `Only lines ${String(offset)} through ${String(offset + MAX_LINES - 1)} are shown; later lines remain.`);
  }
  return shown.join('\n');
}

export async function createResearchReader(cwd: string, options: ResearchReaderOptions = {}): Promise<ResearchReader> {
  if (process.platform !== 'linux') {
    throw new Error('Research is available only on Linux and WSL.');
  }
  const path = await realpath(cwd);
  const identity = await stat(path);
  const root: ResearchRoot = { path, device: identity.dev, inode: identity.ino };

  async function readLines({ path, offset = 1, signal }: ResearchReadRange): Promise<ResearchLines> {
    if (!Number.isSafeInteger(offset) || offset < 1 || offset > MAX_FILE_BYTES + 1) {
      throw new Error('The line offset must be between 1 and 64001.');
    }
    signal?.throwIfAborted();
    const file = await openResearchPath({ root, path, directory: false, signal });
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > MAX_FILE_BYTES) {
        throw new Error('Only regular files of at most 64000 bytes can be read.');
      }
      const bytes = await readBoundedFile(file, signal);
      if (bytes.includes(0)) {
        throw new Error('Binary files are not available for research.');
      }
      let body: string;
      try {
        body = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch (cause) {
        throw new Error('The file is not valid UTF-8 text.', { cause });
      }
      const lines = body.split('\n');
      const start = offset - 1;
      const selected = lines.slice(start, start + MAX_LINES);
      const evidence = {
        path: relative(root.path, resolve(root.path, path)).split(sep).join('/'),
        sha256: createHash('sha256').update(bytes).digest('hex'),
      };
      options.onRead?.(evidence);
      return { lines: selected, offset, hasMore: start + selected.length < lines.length };
    } finally {
      await file.close();
    }
  }

  async function readDirectoryEntries(
    directory: FileHandle,
    signal?: AbortSignal,
  ): Promise<ResearchDirectoryScan> {
    const stream = await opendir(`/proc/self/fd/${String(directory.fd)}`);
    const entries: ResearchDirectoryEntry[] = [];
    let visited = 0;
    let truncated = false;
    for await (const entry of stream) {
      signal?.throwIfAborted();
      if (visited >= MAX_SCANNED_ENTRIES) {
        truncated = true;
        break;
      }
      visited += 1;
      if (!allowedName(entry.name) || entry.isSymbolicLink()) {
        continue;
      }
      entries.push({ name: entry.name, directory: entry.isDirectory() });
    }
    entries.sort(compareNames);
    if (entries.length > MAX_DIRECTORY_ENTRIES) {
      return {
        entries: entries.slice(0, MAX_DIRECTORY_ENTRIES),
        truncated: true,
      };
    }
    return { entries, truncated };
  }

  async function readTextIfPresent(
    filePath: string,
    signal?: AbortSignal,
  ): Promise<string | undefined> {
    let file: FileHandle;
    try {
      file = await openResearchPath({
        root,
        path: filePath,
        directory: false,
        signal,
      });
    } catch (error) {
      signal?.throwIfAborted();
      if (isMissingPath(error)) {
        return undefined;
      }
      throw error;
    }
    try {
      const identity = await file.stat();
      if (!identity.isFile() || identity.size > MAX_FILE_BYTES) {
        return undefined;
      }
      const bytes = await readBoundedFile(file, signal);
      if (bytes.includes(0)) {
        return undefined;
      }
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch (error) {
        if (error instanceof TypeError) {
          return undefined;
        }
        throw error;
      }
    } finally {
      await file.close();
    }
  }

  async function readIgnoreLayer(
    directoryPath: string,
    signal?: AbortSignal,
  ): Promise<ResearchIgnoreLayer | undefined> {
    const ignorePath =
      directoryPath === ''
        ? GREP_IGNORE_FILE
        : `${directoryPath}/${GREP_IGNORE_FILE}`;
    const body = await readTextIfPresent(ignorePath, signal);
    if (body === undefined) {
      return undefined;
    }
    const rules: string[] = [];
    for (const line of body.split(/\r?\n/u)) {
      const trimmed = line.trim();
      if (trimmed.length === 0 || (trimmed.startsWith('#') && !trimmed.startsWith('\\#'))) {
        continue;
      }
      rules.push(line);
    }
    if (rules.length === 0) {
      return undefined;
    }
    return { base: directoryPath, matcher: ignore().add(rules) };
  }

  async function ancestorIgnoreLayers(
    searchRoot: string,
    signal?: AbortSignal,
  ): Promise<readonly ResearchIgnoreLayer[]> {
    if (searchRoot === '') {
      return [];
    }
    const parts = searchRoot.split('/').filter(Boolean);
    const prefixes = [''];
    let current = '';
    for (let index = 0; index < parts.length - 1; index += 1) {
      const part = parts[index];
      if (part === undefined) {
        continue;
      }
      current = current === '' ? part : `${current}/${part}`;
      prefixes.push(current);
    }
    const layers: ResearchIgnoreLayer[] = [];
    for (const prefix of prefixes) {
      const layer = await readIgnoreLayer(prefix, signal);
      if (layer !== undefined) {
        layers.push(layer);
      }
    }
    return layers;
  }

  function isIgnoredByLayers(
    layers: readonly ResearchIgnoreLayer[],
    childPath: string,
    isDirectory: boolean,
  ): boolean {
    for (const layer of layers) {
      let relativeTarget: string;
      if (layer.base === '') {
        relativeTarget = childPath;
      } else if (childPath.startsWith(`${layer.base}/`)) {
        relativeTarget = childPath.slice(layer.base.length + 1);
      } else {
        continue;
      }
      const target = isDirectory ? `${relativeTarget}/` : relativeTarget;
      if (layer.matcher.ignores(target)) {
        return true;
      }
    }
    return false;
  }

  async function searchFileForText({
    filePath,
    text,
    signal,
  }: {
    readonly filePath: string;
    readonly text: string;
    readonly signal?: AbortSignal;
  }): Promise<ResearchGrepOutcome> {
    let file: FileHandle;
    try {
      file = await openResearchPath({
        root,
        path: filePath,
        directory: false,
        signal,
      });
    } catch (error) {
      signal?.throwIfAborted();
      const message = error instanceof Error ? error.message : String(error);
      return {
        matches: [],
        couldNotRead: `${JSON.stringify(filePath)}: could not read: ${message.slice(0, MAX_GREP_MESSAGE_CHARS)}`,
        truncated: undefined,
      };
    }
    try {
      const identity = await file.stat();
      if (!identity.isFile() || identity.size > MAX_FILE_BYTES) {
        return { matches: [], couldNotRead: undefined, truncated: undefined };
      }
      const bytes = await readBoundedFile(file, signal);
      if (bytes.includes(0)) {
        return { matches: [], couldNotRead: undefined, truncated: undefined };
      }
      let body: string;
      try {
        body = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch (error) {
        if (error instanceof TypeError) {
          return { matches: [], couldNotRead: undefined, truncated: undefined };
        }
        throw error;
      }
      const found: string[] = [];
      for (const [index, line] of body.split('\n').entries()) {
        if (!line.includes(text)) {
          continue;
        }
        const shown =
          line.length > MAX_GREP_MESSAGE_CHARS
            ? `${line.slice(0, MAX_GREP_MESSAGE_CHARS)} [line shortened]`
            : line;
        found.push(
          `${JSON.stringify(filePath)}: ${String(index + 1)}: ${shown}`,
        );
        if (found.length > MAX_GREP_MATCHES_PER_FILE) {
          break;
        }
      }
      if (found.length > 0) {
        options.onRead?.({
          path: relative(root.path, resolve(root.path, filePath))
            .split(sep)
            .join('/'),
          sha256: createHash('sha256').update(bytes).digest('hex'),
        });
      }
      const truncated = found.length > MAX_GREP_MATCHES_PER_FILE;
      return {
        matches: found.slice(0, MAX_GREP_MATCHES_PER_FILE),
        couldNotRead: undefined,
        truncated: truncated
          ? `${JSON.stringify(filePath)}: only the first ${String(MAX_GREP_MATCHES_PER_FILE)} matches in this file are shown`
          : undefined,
      };
    } finally {
      await file.close();
    }
  }

  async function grep({
    path: searchPath,
    text,
    signal,
  }: ResearchGrepRequest): Promise<string> {
    if (text.length === 0) {
      throw new Error('The search text must not be empty.');
    }
    if (text.length > MAX_GREP_SEARCH_CHARS) {
      throw new Error(
        `The search text must be at most ${String(MAX_GREP_SEARCH_CHARS)} characters.`,
      );
    }

    const matches: string[] = [];
    const notes: string[] = [];
    let searched = 0;
    let limited = false;
    const searchRoot = normalizeSearchRoot(searchPath);
    const initialLayers = await ancestorIgnoreLayers(searchRoot, signal);
    const pending: {
      directory: string;
      layers: readonly ResearchIgnoreLayer[];
    }[] = [{ directory: searchRoot, layers: initialLayers }];

    while (pending.length > 0 && !limited) {
      signal?.throwIfAborted();
      const current = pending.shift();
      if (current === undefined) {
        break;
      }
      const localLayer = await readIgnoreLayer(current.directory, signal);
      const layers =
        localLayer === undefined
          ? current.layers
          : [...current.layers, localLayer];
      const directory = await openResearchPath({
        root,
        path: current.directory,
        directory: true,
        signal,
      });
      let scan: ResearchDirectoryScan;
      try {
        scan = await readDirectoryEntries(directory, signal);
      } finally {
        await directory.close();
      }
      if (scan.truncated) {
        const label = current.directory === '' ? '.' : current.directory;
        notes.push(
          `${JSON.stringify(label)}: only the first ${String(MAX_DIRECTORY_ENTRIES)} entries were scanned`,
        );
      }

      for (const entry of scan.entries) {
        signal?.throwIfAborted();
        const childPath =
          current.directory === ''
            ? entry.name
            : `${current.directory}/${entry.name}`;
        if (entry.directory) {
          if (
            GREP_SKIPPED_DIRECTORIES.has(entry.name) ||
            isIgnoredByLayers(layers, childPath, true)
          ) {
            continue;
          }
          pending.push({ directory: childPath, layers });
          continue;
        }
        if (isIgnoredByLayers(layers, childPath, false)) {
          continue;
        }
        if (searched >= MAX_GREP_FILES) {
          limited = true;
          break;
        }
        searched += 1;
        const outcome = await searchFileForText({
          filePath: childPath,
          text,
          signal,
        });
        if (outcome.couldNotRead !== undefined) {
          notes.push(outcome.couldNotRead);
          continue;
        }
        const remaining = MAX_GREP_MATCHES - matches.length;
        if (outcome.matches.length > remaining) {
          matches.push(...outcome.matches.slice(0, remaining));
          limited = true;
          break;
        }
        matches.push(...outcome.matches);
        if (outcome.truncated !== undefined) {
          notes.push(outcome.truncated);
        }
        if (matches.length >= MAX_GREP_MATCHES) {
          limited = true;
          break;
        }
      }
    }

    const scope = `${JSON.stringify(searchPath)}: searched ${String(searched)} ${searched === 1 ? 'file' : 'files'}`;
    const lines = [...matches, ...notes];
    if (matches.length === 0) {
      lines.push(
        `No matches for ${JSON.stringify(text)} in ${scope}. A search within this scope does not prove absence.`,
      );
    }
    if (limited) {
      lines.push(
        `Stopped after ${String(searched)} files or ${String(MAX_GREP_MATCHES)} matches; the rest of the subtree was not searched.`,
      );
    }
    return lines.join('\n');
  }

  return {
    async list(path, signal) {
      signal?.throwIfAborted();
      const directory = await openResearchPath({ root, path, directory: true, signal });
      try {
        return await listDirectory(directory, signal);
      } finally {
        await directory.close();
      }
    },
    async read(path, signal) {
      return formatResearchLines(await readLines({ path, signal }));
    },
    async readRange(request) {
      return formatResearchLines(await readLines(request));
    },
    readLines,
    grep,
  };
}
