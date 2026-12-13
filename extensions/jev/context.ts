import {
  type Dirent,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { extname, isAbsolute, join, posix, relative, sep } from 'node:path';
import ignore from 'ignore';
import { LANGUAGE, languageForPath } from '../rules/catalog.ts';
import {
  buildFileState,
  isSensitivePath,
  isTestPath,
  JEV_MODEL,
  type JevFileState,
  type JevRelatedFile,
  stateFitsBudget,
} from './model.ts';

const MAX_RELATED_FILES = 4;
const MAX_SCAN_FILES = 1_024;
const MAX_SCAN_DEPTH = 10;
const MAX_CANDIDATE_BYTES = 32_000;
const MAX_NEARBY_ENTRIES = 200;
const IGNORE_FILES = ['.gitignore', '.ignore', '.fdignore'] as const;
const SKIP_DIRECTORIES = new Set(['node_modules', 'dist', 'build', 'coverage']);

const IMPORT_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.go',
  '.rs',
  '.php',
  '.java',
] as const;

const IMPORT_INDEX_STEMS = ['/index', '/mod', '/__init__'] as const;

const NEARBY_DIRECTORIES = ['', '__tests__', 'tests', 'test'] as const;

const TEST_DIRECTORY_NAMES = new Set(['__tests__', 'tests', 'test']);

const RELATIVE_IMPORT_PATTERNS: readonly RegExp[] = [
  /^[ \t]*(?:import|export)\s+(?:type\s+)?(?:\{[^}]*\}|[^\n;]+)\s*from\s*['"](\.[^'"]+)['"]/gmu,
  /^[ \t]*import\s*['"](\.[^'"]+)['"]/gmu,
  /^[ \t]*(?:(?:const|let|var)\s+[\w{} ,]+\s*=\s*)?require\s*\(\s*['"](\.[^'"]+)['"]/gmu,
];

const SPECIFIER_IMPORT_PATTERNS: readonly RegExp[] = [
  /^[ \t]*(?:import|export)\s+(?:type\s+)?(?:\{[^}]*\}|[^\n;]+)\s*from\s*['"]([^.'"][^'"]*)['"]/gmu,
  /^[ \t]*import\s*['"]([^.'"][^'"]*)['"]/gmu,
  /^[ \t]*(?:(?:const|let|var)\s+[\w{} ,]+\s*=\s*)?require\s*\(\s*['"]([^.'"][^'"]*)['"]/gmu,
];

export interface PathAlias {
  readonly prefix: string;
  readonly suffix: string;
  readonly wildcard: boolean;
  readonly targets: readonly string[];
}

export interface BuildContextOptions {
  readonly maxRelatedFiles?: number;
  readonly scanForConsumers?: boolean;
  readonly model?: string;
  readonly onWarning?: (message: string) => void;
}

interface Candidate {
  readonly path: string;
  readonly body: string;
}

interface ScanResult {
  readonly candidates: readonly Candidate[];
  readonly partial: boolean;
}

interface CachedAliases {
  readonly mtimeMs: number;
  readonly size: number;
  readonly aliases: readonly PathAlias[];
}

const tsconfigAliasCache = new Map<string, CachedAliases>();
const warnedTsconfigKeys = new Set<string>();

export function parseTsconfigAliases(raw: string): PathAlias[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripJsonComments(raw));
  } catch (error) {
    throw new Error('sideroom: invalid tsconfig.json', { cause: error });
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return [];
  }
  const compilerOptions = (parsed as { compilerOptions?: unknown })
    .compilerOptions;
  if (
    typeof compilerOptions !== 'object' ||
    compilerOptions === null ||
    Array.isArray(compilerOptions)
  ) {
    return [];
  }
  const baseUrlRaw = (compilerOptions as { baseUrl?: unknown }).baseUrl;
  const baseUrl =
    typeof baseUrlRaw === 'string' && baseUrlRaw.trim() !== ''
      ? baseUrlRaw.trim()
      : '.';
  const pathsRaw = (compilerOptions as { paths?: unknown }).paths;
  if (
    typeof pathsRaw !== 'object' ||
    pathsRaw === null ||
    Array.isArray(pathsRaw)
  ) {
    return [];
  }
  const aliases: PathAlias[] = [];
  for (const [pattern, targetList] of Object.entries(
    pathsRaw as Record<string, unknown>,
  )) {
    if (!Array.isArray(targetList)) {
      continue;
    }
    const targets = targetList
      .filter(
        (entry): entry is string =>
          typeof entry === 'string' && entry.trim() !== '',
      )
      .map((entry) => posix.normalize(posix.join(baseUrl, entry.trim())));
    if (targets.length === 0) {
      continue;
    }
    const starIndex = pattern.indexOf('*');
    if (starIndex === -1) {
      aliases.push({ prefix: pattern, suffix: '', wildcard: false, targets });
    } else if (pattern.indexOf('*', starIndex + 1) === -1) {
      aliases.push({
        prefix: pattern.slice(0, starIndex),
        suffix: pattern.slice(starIndex + 1),
        wildcard: true,
        targets,
      });
    }
  }
  return aliases;
}

export function buildContextualState(
  cwd: string,
  path: string,
  body: string,
  kind: string,
  lines: Parameters<typeof buildFileState>[3],
  options: BuildContextOptions = {},
): JevFileState | undefined {
  if (isSensitivePath(path)) {
    return undefined;
  }
  const model = options.model ?? JEV_MODEL;
  const base = buildFileState(path, body, kind, lines);
  if (!stateFitsBudget(base, model)) {
    return undefined;
  }

  const maxRelatedFiles = options.maxRelatedFiles ?? MAX_RELATED_FILES;
  const scanForConsumers = options.scanForConsumers ?? true;
  const root = realpathSync(cwd);
  const language = languageForPath(path);
  const aliases =
    language === LANGUAGE.typescript || language === LANGUAGE.javascript
      ? readTsconfigAliases(root, options.onWarning)
      : [];
  const imported = references(path, body, aliases);

  if (maxRelatedFiles === 0) {
    const partial = imported.size > 0;
    const state = buildFileState(path, body, kind, lines, [], partial);
    return stateFitsBudget(state, model) ? state : undefined;
  }

  const scan = scanForConsumers
    ? scanSourceFiles(root, path)
    : directCandidates({ root, path, imported });
  const isRelatedTest = scanForConsumers ? isCompanionTest : isNearbyTest;
  const related: JevRelatedFile[] = [];
  let partial = scan.partial;
  const matches = scan.candidates
    .flatMap((candidate) => {
      const importedByTarget = matchesReference(imported, candidate.path);
      const consumesTarget =
        scanForConsumers &&
        matchesReference(
          references(candidate.path, candidate.body, aliases),
          path,
        );
      const companionTest = isRelatedTest(path, candidate.path);
      const testedSource = isRelatedTest(candidate.path, path);
      if (
        !importedByTarget &&
        !consumesTarget &&
        !companionTest &&
        !testedSource
      ) {
        return [];
      }
      return [
        {
          ...candidate,
          relation: isTestPath(candidate.path)
            ? 'test'
            : importedByTarget || testedSource
              ? 'imported'
              : 'consumer',
        } as const,
      ];
    })
    .sort((left, right) => {
      if (left.relation !== right.relation) {
        const priority = { test: 0, consumer: 1, imported: 2 };
        return priority[left.relation] - priority[right.relation];
      }
      return compareText(left.path, right.path);
    });

  for (const candidate of matches) {
    if (related.length >= maxRelatedFiles) {
      partial = true;
      break;
    }
    const next = [...related, candidate];
    if (!stateFitsBudget(buildFileState(path, body, kind, lines, next), model)) {
      partial = true;
      continue;
    }
    related.push(candidate);
  }
  if (
    [...imported].some(
      (name) =>
        !related.some((file) => matchesReference(new Set([name]), file.path)),
    )
  ) {
    partial = true;
  }
  while (
    related.length > 0 &&
    !stateFitsBudget(
      buildFileState(path, body, kind, lines, related, partial),
      model,
    )
  ) {
    related.pop();
    partial = true;
  }
  const state = buildFileState(path, body, kind, lines, related, partial);
  return stateFitsBudget(state, model) ? state : undefined;
}

function readTsconfigAliases(
  root: string,
  onWarning?: (message: string) => void,
): readonly PathAlias[] {
  const tsconfigPath = join(root, 'tsconfig.json');
  let stats: ReturnType<typeof statSync>;
  try {
    stats = statSync(tsconfigPath);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      tsconfigAliasCache.delete(root);
      return [];
    }
    throw error;
  }
  if (!stats.isFile() || stats.size > MAX_CANDIDATE_BYTES) {
    return [];
  }
  const cached = tsconfigAliasCache.get(root);
  if (
    cached !== undefined &&
    cached.mtimeMs === stats.mtimeMs &&
    cached.size === stats.size
  ) {
    return cached.aliases;
  }
  try {
    const aliases = parseTsconfigAliases(readFileSync(tsconfigPath, 'utf8'));
    tsconfigAliasCache.set(root, {
      mtimeMs: stats.mtimeMs,
      size: stats.size,
      aliases,
    });
    return aliases;
  } catch {
    tsconfigAliasCache.set(root, {
      mtimeMs: stats.mtimeMs,
      size: stats.size,
      aliases: [],
    });
    const warningKey = `${root}:${String(stats.mtimeMs)}:${String(stats.size)}`;
    if (!warnedTsconfigKeys.has(warningKey)) {
      warnedTsconfigKeys.add(warningKey);
      onWarning?.('Invalid tsconfig.json; skipping TypeScript path aliases.');
    }
    return [];
  }
}

function stripJsonComments(text: string): string {
  let output = '';
  let inString = false;
  let inLineComment = false;
  let inBlockComment = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    const next = text[index + 1];
    if (inLineComment) {
      if (character === '\n') {
        inLineComment = false;
        output += character;
      }
      continue;
    }
    if (inBlockComment) {
      if (character === '*' && next === '/') {
        inBlockComment = false;
        index += 1;
      }
      continue;
    }
    if (inString) {
      output += character;
      if (character === '\\' && next !== undefined) {
        output += next;
        index += 1;
      } else if (character === '"') {
        inString = false;
      }
      continue;
    }
    if (character === '"') {
      inString = true;
      output += character;
      continue;
    }
    if (character === '/' && next === '/') {
      inLineComment = true;
      index += 1;
      continue;
    }
    if (character === '/' && next === '*') {
      inBlockComment = true;
      index += 1;
      continue;
    }
    output += character;
  }
  return output.replace(/,\s*([}\]])/gu, '$1');
}

function scanSourceFiles(root: string, editedPath: string): ScanResult {
  const candidates: Candidate[] = [];
  let visited = 0;
  let partial = false;

  function visit(
    directory: string,
    depth: number,
    patterns: readonly string[],
  ): void {
    if (depth > MAX_SCAN_DEPTH || visited >= MAX_SCAN_FILES) {
      partial = true;
      return;
    }
    const localPatterns = [...patterns, ...readIgnorePatterns(directory, root)];
    const matcher = ignore().add(localPatterns);
    const entries = readdirSync(directory, { withFileTypes: true }).sort(
      (a, b) => compareText(a.name, b.name),
    );
    for (const entry of entries) {
      if (visited >= MAX_SCAN_FILES) {
        partial = true;
        return;
      }
      const absolute = join(directory, entry.name);
      const path = relative(root, absolute).split(sep).join('/');
      if (isSensitivePath(path)) {
        continue;
      }
      if (entry.isDirectory()) {
        if (!SKIP_DIRECTORIES.has(entry.name) && !matcher.ignores(`${path}/`)) {
          visit(absolute, depth + 1, localPatterns);
        }
        continue;
      }
      if (
        !entry.isFile() ||
        matcher.ignores(path) ||
        path === editedPath ||
        languageForPath(path) === LANGUAGE.generic
      ) {
        continue;
      }
      visited += 1;
      if (statSync(absolute).size > MAX_CANDIDATE_BYTES) {
        partial = true;
        continue;
      }
      candidates.push({ path, body: readFileSync(absolute, 'utf8') });
    }
  }

  visit(root, 0, []);
  return { candidates, partial };
}

function readIgnorePatterns(directory: string, root: string): string[] {
  const prefix = relative(root, directory).split(sep).join('/');
  const rules: string[] = [];
  for (const name of IGNORE_FILES) {
    const file = join(directory, name);
    if (!exists(file)) {
      continue;
    }
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/u)) {
      const trimmed = line.trim();
      if (!trimmed || (trimmed.startsWith('#') && !trimmed.startsWith('\\#'))) {
        continue;
      }
      const negative = line.startsWith('!');
      const pattern = (negative ? line.slice(1) : line).replace(/^\//u, '');
      rules.push(
        `${negative ? '!' : ''}${prefix ? `${prefix}/` : ''}${pattern}`,
      );
    }
  }
  return rules;
}

function exists(path: string): boolean {
  try {
    statSync(path);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

function modulePath(path: string): string {
  const extension = extname(path);
  const withoutExtension = extension ? path.slice(0, -extension.length) : path;
  return withoutExtension.endsWith('/index')
    ? withoutExtension.slice(0, -'/index'.length)
    : withoutExtension;
}

function resolveAliasedSpecifier(
  specifier: string,
  aliases: readonly PathAlias[],
): string[] {
  const resolved: string[] = [];
  for (const alias of aliases) {
    if (!alias.wildcard) {
      if (specifier === alias.prefix) {
        for (const target of alias.targets) {
          resolved.push(modulePath(posix.normalize(target)));
        }
      }
      continue;
    }
    if (
      specifier.length >= alias.prefix.length + alias.suffix.length &&
      specifier.startsWith(alias.prefix) &&
      specifier.endsWith(alias.suffix)
    ) {
      const captured = specifier.slice(
        alias.prefix.length,
        specifier.length - alias.suffix.length,
      );
      for (const target of alias.targets) {
        resolved.push(
          modulePath(posix.normalize(target.replace('*', captured))),
        );
      }
    }
  }
  return resolved;
}

function references(
  path: string,
  body: string,
  aliases: readonly PathAlias[] = [],
): Set<string> {
  const names = new Set<string>();
  const language = languageForPath(path);
  const code = body.replace(/\/\*[\s\S]*?\*\/|^[ \t]*\/\/[^\n]*$/gmu, '');
  if (language === LANGUAGE.typescript || language === LANGUAGE.javascript) {
    for (const pattern of RELATIVE_IMPORT_PATTERNS) {
      for (const match of code.matchAll(pattern)) {
        const specifier = match[1];
        if (specifier) {
          names.add(
            modulePath(
              posix.normalize(posix.join(posix.dirname(path), specifier)),
            ),
          );
        }
      }
    }
    if (aliases.length > 0) {
      for (const pattern of SPECIFIER_IMPORT_PATTERNS) {
        for (const match of code.matchAll(pattern)) {
          const specifier = match[1];
          if (specifier) {
            for (const target of resolveAliasedSpecifier(specifier, aliases)) {
              names.add(target);
            }
          }
        }
      }
    }
  }
  if (language === LANGUAGE.python) {
    for (const match of code.matchAll(
      /^[ \t]*from\s+(\.+)([\w.]*)\s+import\b/gmu,
    )) {
      const dots = match[1]?.length ?? 0;
      const specifier = match[2]?.replaceAll('.', '/') ?? '';
      const parent = posix.resolve(
        '/',
        posix.dirname(path),
        ...Array(dots - 1).fill('..'),
      );
      names.add(modulePath(posix.join(parent.slice(1), specifier)));
    }
  }
  if (language === LANGUAGE.rust) {
    let sourceRoot = posix.dirname(path);
    if (path.startsWith('src/')) {
      sourceRoot = 'src';
    } else if (path.includes('/src/')) {
      sourceRoot = path.slice(0, path.indexOf('/src/') + '/src'.length);
    }
    for (const match of code.matchAll(
      /^[ \t]*(?:pub\s+)?(?:use|mod)\s+(crate::)?([\w:]+)\s*[;{]/gmu,
    )) {
      const specifier = match[2]?.replaceAll('::', '/');
      if (specifier) {
        const from = match[1] ? sourceRoot : posix.dirname(path);
        names.add(modulePath(posix.join(from, specifier)));
      }
    }
  }
  if (language === LANGUAGE.php) {
    for (const match of code.matchAll(
      /^[ \t]*(?:require|include)(?:_once)?\s*(?:\(?\s*__DIR__\s*\.\s*)?['"](\.[^'"]+|\/[^'"]+)['"]/gmu,
    )) {
      const specifier = match[1];
      if (specifier) {
        names.add(
          modulePath(
            posix.normalize(posix.join(posix.dirname(path), specifier)),
          ),
        );
      }
    }
  }
  if (language === LANGUAGE.java) {
    for (const match of code.matchAll(
      /^[ \t]*import\s+(?:static\s+)?([\w.]+)\s*;/gmu,
    )) {
      const specifier = match[1]?.replaceAll('.', '/');
      if (specifier) {
        names.add(specifier);
      }
    }
  }
  if (language === LANGUAGE.go) {
    for (const declaration of code.matchAll(
      /^[ \t]*import\s*(?:\(([^)]*)\)|"([^"\n]+)")/gmu,
    )) {
      const quoted = declaration[1] ?? `"${declaration[2] ?? ''}"`;
      for (const match of quoted.matchAll(/"([^"\n]+)"/gu)) {
        if (match[1]) {
          names.add(match[1]);
        }
      }
    }
  }
  return names;
}

function compareText(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

function matchesReference(names: ReadonlySet<string>, path: string): boolean {
  const target = modulePath(path);
  if (names.has(target)) {
    return true;
  }
  for (const name of names) {
    if (path.endsWith('.java') && target.endsWith(`/${name}`)) {
      return true;
    }
    if (path.endsWith('.go')) {
      const packageParts = name.split('/');
      const packageSuffix = packageParts.slice(-2).join('/');
      if (
        packageParts.length >= 2 &&
        posix.dirname(path).endsWith(`/${packageSuffix}`)
      ) {
        return true;
      }
    }
  }
  return false;
}

function isCompanionTest(source: string, candidate: string): boolean {
  if (
    isTestPath(source) ||
    !isTestPath(candidate) ||
    posix.dirname(source) !== posix.dirname(candidate)
  ) {
    return false;
  }
  const stem = posix.basename(source, extname(source));
  const testStem = posix.basename(candidate, extname(candidate));
  return (
    testStem === `${stem}.test` ||
    testStem === `${stem}.spec` ||
    testStem === `${stem}_test` ||
    testStem === `test_${stem}` ||
    testStem === `${stem}Test`
  );
}

function isNearbyTest(source: string, candidate: string): boolean {
  if (isTestPath(source) || !isTestPath(candidate)) {
    return false;
  }
  const stem = posix.basename(source, extname(source));
  const testStem = posix.basename(candidate, extname(candidate));
  if (
    testStem !== `${stem}.test` &&
    testStem !== `${stem}.spec` &&
    testStem !== `${stem}_test` &&
    testStem !== `test_${stem}` &&
    testStem !== `${stem}Test`
  ) {
    return false;
  }
  const sourceDirectory = posix.dirname(source);
  const candidateDirectory = posix.dirname(candidate);
  if (sourceDirectory === candidateDirectory) {
    return true;
  }
  return (
    TEST_DIRECTORY_NAMES.has(posix.basename(candidateDirectory)) &&
    posix.dirname(candidateDirectory) === sourceDirectory
  );
}

function directCandidates({
  root,
  path,
  imported,
}: {
  readonly root: string;
  readonly path: string;
  readonly imported: ReadonlySet<string>;
}): ScanResult {
  const candidates: Candidate[] = [];
  const seen = new Set<string>([path]);
  let partial = false;

  for (const name of imported) {
    const resolved = resolveImportedCandidate(root, name);
    if (resolved === undefined) {
      partial = true;
      continue;
    }
    if (seen.has(resolved.path)) {
      continue;
    }
    seen.add(resolved.path);
    candidates.push(resolved);
  }

  for (const candidate of nearbyTestCandidates(root, path)) {
    if (seen.has(candidate.path)) {
      continue;
    }
    seen.add(candidate.path);
    candidates.push(candidate);
  }

  return { candidates, partial };
}

function resolveImportedCandidate(
  root: string,
  name: string,
): Candidate | undefined {
  if (name.length === 0 || name.startsWith('..') || isAbsolute(name)) {
    return undefined;
  }
  for (const path of importProbePaths(name)) {
    const candidate = readCandidate(root, path);
    if (candidate !== undefined) {
      return candidate;
    }
  }
  return undefined;
}

function importProbePaths(name: string): readonly string[] {
  if (IMPORT_EXTENSIONS.some((extension) => name.endsWith(extension))) {
    return [name];
  }
  const paths: string[] = [];
  for (const extension of IMPORT_EXTENSIONS) {
    paths.push(`${name}${extension}`);
  }
  for (const extension of IMPORT_EXTENSIONS) {
    for (const stem of IMPORT_INDEX_STEMS) {
      paths.push(`${name}${stem}${extension}`);
    }
  }
  return paths;
}

function nearbyTestCandidates(root: string, editedPath: string): Candidate[] {
  const directory = posix.dirname(editedPath);
  const parent = posix.dirname(directory);
  const directories = new Set<string>();
  for (const base of [directory, parent]) {
    for (const name of NEARBY_DIRECTORIES) {
      directories.add(name === '' ? base : posix.join(base, name));
    }
  }

  const candidates: Candidate[] = [];
  for (const current of directories) {
    for (const candidatePath of listFiles(root, current)) {
      if (candidatePath === editedPath) {
        continue;
      }
      if (
        !isNearbyTest(editedPath, candidatePath) &&
        !isNearbyTest(candidatePath, editedPath)
      ) {
        continue;
      }
      const candidate = readCandidate(root, candidatePath);
      if (candidate !== undefined) {
        candidates.push(candidate);
      }
    }
  }
  return candidates;
}

function listFiles(root: string, directory: string): readonly string[] {
  if (directory.startsWith('..') || isAbsolute(directory)) {
    return [];
  }
  let entries: Dirent[];
  try {
    entries = readdirSync(join(root, directory), { withFileTypes: true });
  } catch (error) {
    if (isMissingPath(error)) {
      return [];
    }
    throw error;
  }
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort(compareText)
    .slice(0, MAX_NEARBY_ENTRIES)
    .map((name) => posix.join(directory, name));
}

function readCandidate(
  root: string,
  relativePath: string,
): Candidate | undefined {
  if (
    relativePath.startsWith('..') ||
    isAbsolute(relativePath) ||
    isSensitivePath(relativePath) ||
    languageForPath(relativePath) === LANGUAGE.generic
  ) {
    return undefined;
  }
  const absolute = join(root, relativePath);
  try {
    const stats = statSync(absolute);
    if (!stats.isFile() || stats.size > MAX_CANDIDATE_BYTES) {
      return undefined;
    }
    return { path: relativePath, body: readFileSync(absolute, 'utf8') };
  } catch (error) {
    if (isMissingPath(error)) {
      return undefined;
    }
    throw error;
  }
}

function isMissingPath(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    (error.code === 'ENOENT' || error.code === 'ENOTDIR')
  );
}
