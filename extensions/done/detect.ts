import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  projectRelativePath,
  resolveFileToolPath,
} from '../shared/file-path.ts';

export interface CheckCommand {
  readonly executable: string;
  readonly args: readonly string[];
  readonly display: string;
}

export const CHECK_RESOLUTION = {
  detected: 'detected',
  absent: 'absent',
  unknown: 'unknown',
} as const;

export type CheckResolution =
  | {
    readonly kind: typeof CHECK_RESOLUTION.detected;
    readonly command: CheckCommand;
  }
  | { readonly kind: typeof CHECK_RESOLUTION.absent }
  | { readonly kind: typeof CHECK_RESOLUTION.unknown };

const MAX_LOCKFILE_ASCENT = 8;

const DETECTION_FILE = {
  packageJson: 'package.json',
  pnpmLock: 'pnpm-lock.yaml',
  yarnLock: 'yarn.lock',
  bunLock: 'bun.lock',
  bunLockb: 'bun.lockb',
  packageLock: 'package-lock.json',
  pyproject: 'pyproject.toml',
  setupPy: 'setup.py',
  pytestIni: 'pytest.ini',
  goMod: 'go.mod',
  cargoToml: 'Cargo.toml',
  composerJson: 'composer.json',
  pomXml: 'pom.xml',
  buildGradle: 'build.gradle',
  buildGradleKts: 'build.gradle.kts',
  gradlew: 'gradlew',
  makefile: 'Makefile',
} as const;

const DETECTION_FILES = new Set<string>(Object.values(DETECTION_FILE));
const detectedCommands = new Map<string, CheckCommand | undefined>();
const detectedTestSetups = new Map<string, boolean>();

export const PACKAGE_MANAGER = {
  npm: 'npm',
  pnpm: 'pnpm',
  yarn: 'yarn',
  bun: 'bun',
} as const;

type PackageManager = (typeof PACKAGE_MANAGER)[keyof typeof PACKAGE_MANAGER];

const LOCKFILE_MANAGERS: ReadonlyArray<{
  readonly lockfile: string;
  readonly manager: PackageManager;
}> = [
  { lockfile: DETECTION_FILE.pnpmLock, manager: PACKAGE_MANAGER.pnpm },
  { lockfile: DETECTION_FILE.yarnLock, manager: PACKAGE_MANAGER.yarn },
  { lockfile: DETECTION_FILE.bunLockb, manager: PACKAGE_MANAGER.bun },
  { lockfile: DETECTION_FILE.bunLock, manager: PACKAGE_MANAGER.bun },
  { lockfile: DETECTION_FILE.packageLock, manager: PACKAGE_MANAGER.npm },
];

const SCRIPT_PRIORITY = [
  'check',
  'test',
  'lint',
  'typecheck',
  'types',
] as const;

const COMPOSER_SCRIPT_PRIORITY = ['check', 'test'] as const;

export function detectCheckCommand(cwd: string): CheckCommand | undefined {
  const packageCommand = detectPackageCommand(cwd);
  if (packageCommand !== undefined) {
    return packageCommand;
  }
  if (existsSync(join(cwd, DETECTION_FILE.goMod))) {
    return command('go', ['test', './...']);
  }
  if (existsSync(join(cwd, DETECTION_FILE.cargoToml))) {
    return command('cargo', ['test']);
  }
  if (hasPythonTestProject(cwd)) {
    return command('pytest', ['-q']);
  }
  const composerCommand = detectComposerCommand(cwd);
  if (composerCommand !== undefined) {
    return composerCommand;
  }
  if (existsSync(join(cwd, DETECTION_FILE.pomXml))) {
    return command('mvn', ['test']);
  }
  if (hasGradleProject(cwd)) {
    return existsSync(join(cwd, DETECTION_FILE.gradlew))
      ? command('./gradlew', ['test'])
      : command('gradle', ['test']);
  }
  if (hasMakeCheck(cwd)) {
    return command('make', ['check']);
  }
  return undefined;
}

export function commandMatches(text: string, check: CheckCommand): boolean {
  return (
    normalizeEquivalentCommand(text) ===
    normalizeEquivalentCommand(check.display)
  );
}

export function resolveCheckCommand(cwd: string): CheckResolution {
  if (detectedCommands.has(cwd)) {
    const detected = detectedCommands.get(cwd);
    return detected === undefined
      ? { kind: CHECK_RESOLUTION.absent }
      : { kind: CHECK_RESOLUTION.detected, command: detected };
  }
  try {
    const detected = detectCheckCommand(cwd);
    detectedCommands.set(cwd, detected);
    return detected === undefined
      ? { kind: CHECK_RESOLUTION.absent }
      : { kind: CHECK_RESOLUTION.detected, command: detected };
  } catch (error) {
    if (!(error instanceof Error)) {
      throw error;
    }
    return { kind: CHECK_RESOLUTION.unknown };
  }
}

export function resolveCachedTestSetup(cwd: string): boolean {
  const cached = detectedTestSetups.get(cwd);
  if (cached !== undefined) {
    return cached;
  }
  try {
    const hasTests = hasTestSetup(cwd);
    detectedTestSetups.set(cwd, hasTests);
    return hasTests;
  } catch (error) {
    if (!(error instanceof Error)) {
      throw error;
    }
    return false;
  }
}

export function invalidateProjectDetection(cwd: string): void {
  detectedCommands.delete(cwd);
  detectedTestSetups.delete(cwd);
}

export function isDirectDetectionFile(cwd: string, path: string): boolean {
  let relativePath: string | undefined;
  try {
    const absolute = resolveFileToolPath(cwd, path);
    relativePath =
      absolute === undefined ? undefined : projectRelativePath(cwd, absolute);
  } catch (error) {
    if (!(error instanceof Error)) {
      throw error;
    }
    return false;
  }
  return relativePath !== undefined && DETECTION_FILES.has(relativePath);
}

export function hasTestSetup(cwd: string): boolean {
  if (hasPackageTestScript(cwd)) {
    return true;
  }
  if (hasPythonTestProject(cwd)) {
    return true;
  }
  if (existsSync(join(cwd, DETECTION_FILE.goMod))) {
    return true;
  }
  if (existsSync(join(cwd, DETECTION_FILE.cargoToml))) {
    return true;
  }
  if (hasComposerTestScript(cwd)) {
    return true;
  }
  if (existsSync(join(cwd, DETECTION_FILE.pomXml))) {
    return true;
  }
  return hasGradleProject(cwd);
}

function hasPythonTestProject(cwd: string): boolean {
  return (
    existsSync(join(cwd, DETECTION_FILE.pyproject)) ||
    existsSync(join(cwd, DETECTION_FILE.setupPy)) ||
    existsSync(join(cwd, DETECTION_FILE.pytestIni))
  );
}

function hasGradleProject(cwd: string): boolean {
  return (
    existsSync(join(cwd, DETECTION_FILE.buildGradle)) ||
    existsSync(join(cwd, DETECTION_FILE.buildGradleKts))
  );
}

function hasPackageTestScript(cwd: string): boolean {
  const packagePath = join(cwd, DETECTION_FILE.packageJson);
  if (!existsSync(packagePath)) {
    return false;
  }
  return typeof readScripts(packagePath).test === 'string';
}

function hasComposerTestScript(cwd: string): boolean {
  const composerPath = join(cwd, DETECTION_FILE.composerJson);
  if (!existsSync(composerPath)) {
    return false;
  }
  const scripts = readScripts(composerPath);
  return typeof scripts.test === 'string' || Array.isArray(scripts.test);
}

function detectPackageCommand(cwd: string): CheckCommand | undefined {
  const packagePath = join(cwd, DETECTION_FILE.packageJson);
  if (!existsSync(packagePath)) {
    return undefined;
  }

  const scripts = readScripts(packagePath);
  const script = SCRIPT_PRIORITY.find(
    (name) => typeof scripts[name] === 'string',
  );
  if (script === undefined) {
    return undefined;
  }

  const manager = packageManager(cwd);
  if (manager === PACKAGE_MANAGER.yarn) {
    return command(PACKAGE_MANAGER.yarn, [script]);
  }
  return command(manager, ['run', script]);
}

function detectComposerCommand(cwd: string): CheckCommand | undefined {
  const composerPath = join(cwd, DETECTION_FILE.composerJson);
  if (!existsSync(composerPath)) {
    return undefined;
  }
  const scripts = readScripts(composerPath);
  const script = COMPOSER_SCRIPT_PRIORITY.find(
    (name) => typeof scripts[name] === 'string' || Array.isArray(scripts[name]),
  );
  if (script === undefined) {
    return undefined;
  }
  return command('composer', [script]);
}

function readTextWithoutBom(path: string): string {
  return readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
}

function readScripts(path: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(readTextWithoutBom(path)) as {
      scripts?: Record<string, unknown>;
    };
    return parsed.scripts ?? {};
  } catch (error) {
    throw new Error(`Failed to read scripts from ${path}`, { cause: error });
  }
}

function packageManager(cwd: string): PackageManager {
  let current = cwd;
  for (let depth = 0; depth <= MAX_LOCKFILE_ASCENT; depth += 1) {
    for (const entry of LOCKFILE_MANAGERS) {
      if (existsSync(join(current, entry.lockfile))) {
        return entry.manager;
      }
    }
    if (existsSync(join(current, '.git'))) {
      break;
    }
    const parent = dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
  return PACKAGE_MANAGER.npm;
}

function hasMakeCheck(cwd: string): boolean {
  const path = join(cwd, DETECTION_FILE.makefile);
  if (!existsSync(path)) {
    return false;
  }
  try {
    return /^check:/m.test(readTextWithoutBom(path));
  } catch (error) {
    throw new Error(`Failed to read ${path}`, { cause: error });
  }
}

function command(executable: string, args: readonly string[]): CheckCommand {
  return {
    executable,
    args,
    display: [executable, ...args].join(' '),
  };
}

function collapseHorizontalSpace(value: string): string {
  return value.replaceAll(/[ \t]+/g, ' ').trim();
}

function normalizeEquivalentCommand(raw: string): string {
  const collapsed = collapseHorizontalSpace(raw);
  if (collapsed === 'npm test') {
    return 'npm run test';
  }
  if (collapsed === 'bun test') {
    return 'bun run test';
  }
  if (
    collapsed === 'pytest' ||
    collapsed === 'uv run pytest' ||
    collapsed === 'uv run pytest -q' ||
    collapsed === 'poetry run pytest' ||
    collapsed === 'poetry run pytest -q'
  ) {
    return 'pytest -q';
  }
  const pnpmRun = /^pnpm run ([A-Za-z0-9:_-]+)$/.exec(collapsed);
  if (pnpmRun !== null) {
    return `pnpm ${pnpmRun[1]}`;
  }
  const yarnRun = /^yarn run ([A-Za-z0-9:_-]+)$/.exec(collapsed);
  if (yarnRun !== null) {
    return `yarn ${yarnRun[1]}`;
  }
  return collapsed;
}
