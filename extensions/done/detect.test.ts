import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  type CheckCommand,
  commandMatches,
  detectCheckCommands,
  hasTestSetup,
  matchExpectedChecks,
  splitCheckChain,
} from './detect.ts';

const NPM_CHECK: CheckCommand = {
  executable: 'npm',
  args: ['run', 'check'],
  display: 'npm run check',
};

function detectCheckCommand(dir: string): CheckCommand | undefined {
  return detectCheckCommands(dir)[0];
}

function withDir(run: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'sideroom-done-'));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('detects npm check script from package.json', () => {
  withDir((dir) => {
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ scripts: { check: 'eslint .' } }),
    );
    assert.equal(detectCheckCommand(dir)?.display, 'npm run check');
  });
});

test('detects the package manager from lockfiles', () => {
  withDir((dir) => {
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ scripts: { test: 'node --test' } }),
    );
    writeFileSync(join(dir, 'pnpm-lock.yaml'), '');
    assert.equal(detectCheckCommand(dir)?.display, 'pnpm run test');
  });
});

test('prefers check over test in the script priority', () => {
  withDir((dir) => {
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ scripts: { test: 'a', check: 'b' } }),
    );
    assert.equal(detectCheckCommand(dir)?.display, 'npm run check');
  });
});

test('detects every available script when a project has no unified check', () => {
  withDir((dir) => {
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({
        scripts: { types: 'tsc', lint: 'eslint .', test: 'node --test' },
      }),
    );
    assert.deepEqual(
      detectCheckCommands(dir).map((entry) => entry.display),
      ['npm run types', 'npm run lint', 'npm run test'],
    );
  });
});

test('keeps one type check, one lint and one test script', () => {
  withDir((dir) => {
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({
        scripts: { typecheck: 'tsc', lint: 'eslint .', build: 'vite' },
      }),
    );
    assert.deepEqual(
      detectCheckCommands(dir).map((entry) => entry.display),
      ['npm run typecheck', 'npm run lint'],
    );
  });
});

test('keeps a unified check as the only expected command', () => {
  withDir((dir) => {
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ scripts: { check: 'x', lint: 'eslint .', test: 'y' } }),
    );
    assert.deepEqual(
      detectCheckCommands(dir).map((entry) => entry.display),
      ['npm run check'],
    );
  });
});

test('matches every check joined with &&', () => {
  withDir((dir) => {
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ scripts: { types: 'tsc', lint: 'eslint .', test: 'x' } }),
    );
    const matches = matchExpectedChecks({
      command: 'npm run types && npm run lint && npm test',
      cwd: dir,
    });
    assert.deepEqual(
      matches.map((match) => match.command.display),
      ['npm run types', 'npm run lint', 'npm run test'],
    );
    assert.equal(
      matches.every((match) => match.cwd === dir),
      true,
    );
  });
});

test('matches a check after an explicit directory change', () => {
  withDir((dir) => {
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ scripts: { check: 'x' } }),
    );
    const subpackage = join(dir, 'site');
    mkdirSync(subpackage);
    writeFileSync(
      join(subpackage, 'package.json'),
      JSON.stringify({ scripts: { check: 'y' } }),
    );

    const matches = matchExpectedChecks({
      command: 'cd site && npm run check',
      cwd: dir,
    });

    assert.equal(matches.length, 1);
    assert.equal(matches[0]?.cwd, subpackage);
  });
});

test('drops an environment prefix and keeps quoted operators', () => {
  withDir((dir) => {
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ scripts: { check: 'x' } }),
    );
    assert.equal(
      matchExpectedChecks({ command: 'CI=1 npm run check', cwd: dir }).length,
      1,
    );
    assert.equal(
      matchExpectedChecks({
        command: 'echo "a && b" && npm run check',
        cwd: dir,
      }).length,
      1,
    );
  });
});

test('refuses a command a shell could reshape', () => {
  withDir((dir) => {
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ scripts: { check: 'x', test: 'y' } }),
    );
    for (const command of [
      'npm test || true',
      'npm test; echo ok',
      'npm test | tee log',
      'npm test & echo ok',
      '(cd site && npm run check)',
      'echo $(npm test)',
      'npm run check > out.log',
      'npm run check --silent',
      'npx clippy',
    ]) {
      assert.deepEqual(
        matchExpectedChecks({ command, cwd: dir }),
        [],
        command,
      );
    }
  });
});

test('splits a chain outside quotes and reports unsafe forms', () => {
  assert.deepEqual(splitCheckChain('npm run types && npm test'), {
    segments: ['npm run types', 'npm test'],
    safe: true,
  });
  assert.deepEqual(splitCheckChain('echo "a && b" && npm test'), {
    segments: ['echo "a && b"', 'npm test'],
    safe: true,
  });
  assert.equal(splitCheckChain('npm test; echo ok').safe, false);
  assert.equal(splitCheckChain('npm test || true').safe, false);
});

test('detects pytest, go, cargo, and make check', () => {
  withDir((dir) => {
    writeFileSync(join(dir, 'pyproject.toml'), '');
    assert.equal(detectCheckCommand(dir)?.display, 'pytest -q');
  });
  withDir((dir) => {
    writeFileSync(join(dir, 'go.mod'), 'module x');
    assert.equal(detectCheckCommand(dir)?.display, 'go test ./...');
  });
  withDir((dir) => {
    writeFileSync(join(dir, 'Cargo.toml'), '');
    assert.equal(detectCheckCommand(dir)?.display, 'cargo test');
  });
  withDir((dir) => {
    writeFileSync(join(dir, 'Makefile'), 'check:\n\tnpm test\n');
    assert.equal(detectCheckCommand(dir)?.display, 'make check');
  });
});

test('returns undefined when nothing is detectable', () => {
  withDir((dir) => {
    assert.equal(detectCheckCommand(dir), undefined);
  });
});

test('detects a test setup separately from the check command', () => {
  withDir((dir) => {
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ scripts: { check: 'x' } }),
    );
    assert.equal(hasTestSetup(dir), false);
  });
  withDir((dir) => {
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ scripts: { test: 'x' } }),
    );
    assert.equal(hasTestSetup(dir), true);
  });
  withDir((dir) => {
    writeFileSync(join(dir, 'pyproject.toml'), '');
    assert.equal(hasTestSetup(dir), true);
  });
  withDir((dir) => {
    writeFileSync(join(dir, 'Cargo.toml'), '');
    assert.equal(hasTestSetup(dir), true);
  });
  withDir((dir) => {
    writeFileSync(join(dir, 'Makefile'), 'check:\n\tnpm test\n');
    assert.equal(hasTestSetup(dir), false);
  });
});

test('confirms only the exact detected command', () => {
  assert.equal(commandMatches('npm run check', NPM_CHECK), true);
  assert.equal(commandMatches('  npm   run check  ', NPM_CHECK), true);
  assert.equal(commandMatches('npm\trun\tcheck', NPM_CHECK), true);
  assert.equal(commandMatches('npm run check\n', NPM_CHECK), true);
  assert.equal(commandMatches('npm run check --silent', NPM_CHECK), false);
  assert.equal(commandMatches('npm run check && npm test', NPM_CHECK), false);
  assert.equal(
    commandMatches('cd packages/api && npm run check', NPM_CHECK),
    false,
  );
  assert.equal(commandMatches('npm run check:ci', NPM_CHECK), false);
  assert.equal(commandMatches('npm run checklint', NPM_CHECK), false);
  assert.equal(commandMatches('npm run check; echo done', NPM_CHECK), false);
  assert.equal(commandMatches('npm run check | tee check.log', NPM_CHECK), false);
  assert.equal(commandMatches('npm run check || true', NPM_CHECK), false);
  assert.equal(commandMatches('echo "npm run check"', NPM_CHECK), false);
  assert.equal(commandMatches('CI=1 npm run check', NPM_CHECK), false);
});

test('does not confirm a quoted copy or a chain that only contains the command', () => {
  assert.equal(
    commandMatches('echo "a || b" && npm run check', NPM_CHECK),
    false,
  );
  assert.equal(
    commandMatches("echo 'a || b' && npm run check", NPM_CHECK),
    false,
  );
  assert.equal(
    commandMatches('echo `a || b` && npm run check', NPM_CHECK),
    false,
  );
});

test('does not confirm a check hidden by a later command or another directory', () => {
  assert.equal(commandMatches('cd site && npm run check', NPM_CHECK), false);
  assert.equal(
    commandMatches('cd packages/api && npm run check && echo done', NPM_CHECK),
    false,
  );
  assert.equal(commandMatches('npm run check\ntrue', NPM_CHECK), false);
  assert.equal(commandMatches('npm run check -- --help', NPM_CHECK), false);
  assert.equal(commandMatches('npm run check -- src/app.test.ts', NPM_CHECK), false);
  assert.equal(commandMatches('go test ./pkg', {
    executable: 'go',
    args: ['test', './...'],
    display: 'go test ./...',
  }), false);
});

test('does not confirm a check joined by a sequence or background operator', () => {
  assert.equal(commandMatches('npm run check ; echo done', NPM_CHECK), false);
  assert.equal(commandMatches('npm run check & echo done', NPM_CHECK), false);
});

test('detects go from go.mod as a test setup', () => {
  withDir((dir) => {
    writeFileSync(join(dir, 'go.mod'), 'module x');
    assert.equal(hasTestSetup(dir), true);
  });
});

test('detects yarn and bun lockfiles as the package manager', () => {
  const lockfiles: ReadonlyArray<{
    readonly lockfile: string;
    readonly display: string;
  }> = [
    { lockfile: 'yarn.lock', display: 'yarn test' },
    { lockfile: 'bun.lockb', display: 'bun run test' },
    { lockfile: 'bun.lock', display: 'bun run test' },
  ];

  for (const { lockfile, display } of lockfiles) {
    withDir((dir) => {
      writeFileSync(
        join(dir, 'package.json'),
        JSON.stringify({ scripts: { test: 'node --test' } }),
      );
      writeFileSync(join(dir, lockfile), '');
      assert.equal(detectCheckCommand(dir)?.display, display, lockfile);
    });
  }
});

test('ignores a Makefile target that only ends with check', () => {
  withDir((dir) => {
    writeFileSync(join(dir, 'Makefile'), 'precheck:\n\ttrue\n');
    assert.equal(detectCheckCommand(dir), undefined);
  });
});

test('names the file when package.json cannot be parsed', () => {
  withDir((dir) => {
    const packagePath = join(dir, 'package.json');
    writeFileSync(packagePath, '{');
    assert.throws(
      () => detectCheckCommand(dir),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.equal(error.message, `Failed to read scripts from ${packagePath}`);
        assert.equal((error.cause as Error).name, 'SyntaxError');
        return true;
      },
    );
  });
});

test('names the file when the Makefile cannot be read', () => {
  withDir((dir) => {
    const makefilePath = join(dir, 'Makefile');
    mkdirSync(makefilePath);
    assert.throws(
      () => detectCheckCommand(dir),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.equal(error.message, `Failed to read ${makefilePath}`);
        assert.equal((error.cause as { code?: string }).code, 'EISDIR');
        return true;
      },
    );
  });
});

test('ascends to a monorepo lockfile and stops at .git boundaries', () => {
  withDir((dir) => {
    writeFileSync(join(dir, 'pnpm-lock.yaml'), '');
    const child = join(dir, 'packages/web');
    mkdirSync(child, { recursive: true });
    writeFileSync(
      join(child, 'package.json'),
      JSON.stringify({ scripts: { check: 'eslint .' } }),
    );
    assert.equal(detectCheckCommand(child)?.display, 'pnpm run check');
  });
});

test('matches equivalent package manager and pytest command forms', () => {
  assert.equal(
    commandMatches('npm test', {
      executable: 'npm',
      args: ['run', 'test'],
      display: 'npm run test',
    }),
    true,
  );
  assert.equal(
    commandMatches('bun test', {
      executable: 'bun',
      args: ['run', 'test'],
      display: 'bun run test',
    }),
    true,
  );
  assert.equal(
    commandMatches('pnpm check', {
      executable: 'pnpm',
      args: ['run', 'check'],
      display: 'pnpm run check',
    }),
    true,
  );
  assert.equal(
    commandMatches('yarn run test', {
      executable: 'yarn',
      args: ['test'],
      display: 'yarn test',
    }),
    true,
  );
  for (const equivalent of [
    'pytest',
    'uv run pytest',
    'uv run pytest -q',
    'poetry run pytest',
    'poetry run pytest -q',
  ]) {
    assert.equal(
      commandMatches(equivalent, {
        executable: 'pytest',
        args: ['-q'],
        display: 'pytest -q',
      }),
      true,
      equivalent,
    );
  }
});

test('detects composer, maven, gradle, pytest.ini, strips BOM, and surfaces invalid composer.json', () => {
  withDir((dir) => {
    writeFileSync(
      join(dir, 'package.json'),
      `\uFEFF${JSON.stringify({ scripts: { check: 'true' } })}`,
    );
    assert.equal(detectCheckCommand(dir)?.display, 'npm run check');
  });
  withDir((dir) => {
    writeFileSync(join(dir, 'pytest.ini'), '');
    assert.equal(detectCheckCommand(dir)?.display, 'pytest -q');
    assert.equal(hasTestSetup(dir), true);
  });
  withDir((dir) => {
    writeFileSync(
      join(dir, 'composer.json'),
      JSON.stringify({ scripts: { test: 'phpunit' } }),
    );
    assert.equal(detectCheckCommand(dir)?.display, 'composer test');
    assert.equal(hasTestSetup(dir), true);
  });
  withDir((dir) => {
    writeFileSync(join(dir, 'composer.json'), '{');
    assert.throws(() => detectCheckCommand(dir), /Failed to read scripts/);
  });
  withDir((dir) => {
    writeFileSync(join(dir, 'pom.xml'), '<project/>');
    assert.equal(detectCheckCommand(dir)?.display, 'mvn test');
    assert.equal(hasTestSetup(dir), true);
  });
  withDir((dir) => {
    writeFileSync(join(dir, 'build.gradle.kts'), '');
    assert.equal(detectCheckCommand(dir)?.display, 'gradle test');
    writeFileSync(join(dir, 'gradlew'), '');
    assert.equal(detectCheckCommand(dir)?.display, './gradlew test');
  });
});
