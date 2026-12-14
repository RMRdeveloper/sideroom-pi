import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';

const SESSIONS_ROOT = join(homedir(), '.pi', 'agent', 'sessions');
const SESSION_FILE_SUFFIX = '.jsonl';
const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const FILENAME_DATE_PREFIX = /^(\d{4}-\d{2}-\d{2})/;

export function parseReportArgs(argv) {
  const inputs = [];
  let since;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--since') {
      const value = argv[index + 1];
      if (value === undefined) {
        throw new Error('Missing value for --since (expected YYYY-MM-DD).');
      }
      since = validateDateFlag(value);
      index += 1;
      continue;
    }
    if (arg.startsWith('--since=')) {
      since = validateDateFlag(arg.slice('--since='.length));
      continue;
    }
    if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    }
    inputs.push(arg);
  }

  return { since, inputs };
}

export function resolveSessionFiles(inputs, options = {}) {
  const resolved = inputs.map((input) => resolve(input));
  const targets = resolved.length > 0 ? resolved : [defaultSessionDir()];
  const files = collectSessionFiles(targets);
  if (options.since === undefined) {
    return files;
  }
  const cutoff = validateDateFlag(options.since);
  return files.filter((filePath) => sessionDateOf(filePath) >= cutoff);
}

export function readSessionLines(path) {
  return readFileSync(path, 'utf8').split('\n');
}

function validateDateFlag(value) {
  const match = DATE_ONLY_PATTERN.exec(value);
  if (match === null) {
    throw new Error(`Invalid --since date "${value}" (expected YYYY-MM-DD).`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new Error(`Invalid --since date "${value}" (expected YYYY-MM-DD).`);
  }
  return value;
}

function sessionDateOf(filePath) {
  const filenameMatch = FILENAME_DATE_PREFIX.exec(basename(filePath));
  if (filenameMatch !== null) {
    return filenameMatch[1];
  }
  const headerDate = readHeaderDate(filePath);
  if (headerDate !== undefined) {
    return headerDate;
  }
  return statSync(filePath).mtime.toISOString().slice(0, 10);
}

function readHeaderDate(filePath) {
  try {
    const firstLine = readFileSync(filePath, 'utf8').split('\n', 1)[0] ?? '';
    const entry = JSON.parse(firstLine);
    if (typeof entry?.timestamp !== 'string') {
      return undefined;
    }
    const match = FILENAME_DATE_PREFIX.exec(entry.timestamp);
    return match === null ? undefined : match[1];
  } catch {
    return undefined;
  }
}

function collectSessionFiles(targets) {
  const files = [];
  for (const target of targets) {
    if (!existsSync(target)) {
      throw new Error(`No session file or directory at ${target}`);
    }
    if (statSync(target).isDirectory()) {
      files.push(...listSessionFiles(target));
      continue;
    }
    files.push(target);
  }
  return files;
}

function listSessionFiles(directory) {
  return readdirSync(directory)
    .filter((name) => name.endsWith(SESSION_FILE_SUFFIX))
    .sort()
    .map((name) => join(directory, name));
}

function defaultSessionDir() {
  const encoded = `--${process.cwd().slice(1).replaceAll('/', '-')}--`;
  const directory = join(SESSIONS_ROOT, encoded);
  if (!existsSync(directory)) {
    throw new Error(
      `No session directory at ${directory}. Pass session files or directories as arguments.`,
    );
  }
  return directory;
}
