import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const SESSIONS_ROOT = join(homedir(), '.pi', 'agent', 'sessions');
const SESSION_FILE_SUFFIX = '.jsonl';

export function resolveSessionFiles(inputs) {
  const resolved = inputs.map((input) => resolve(input));
  const targets = resolved.length > 0 ? resolved : [defaultSessionDir()];
  return collectSessionFiles(targets);
}

export function readSessionLines(path) {
  return readFileSync(path, 'utf8').split('\n');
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
