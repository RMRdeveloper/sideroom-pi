import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  DEFAULT_SIDEROOM_SETTINGS,
  loadSideroomSettings,
  normalizeSideroomSettings,
  readRawConfigObject,
  sideroomConfigPath,
  updateRawConfigObject,
} from './config.ts';

function withTempDir(run: (directory: string) => void): void {
  const directory = mkdtempSync(join(tmpdir(), 'sideroom-config-'));
  try {
    run(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('returns zero-config defaults when sideroom.json is absent', () => {
  withTempDir((directory) => {
    const configPath = sideroomConfigPath(directory);
    const settings = loadSideroomSettings(configPath);
    assert.deepEqual(settings, {
      guidelines: { ttlTurns: 1 },
      review: { maxPasses: 2, skipWhenVerified: false },
      jev: {
        endpoint: 'https://api.typesafe.ai/v1/systemone',
        model: 'jev-latest',
        cutoff: 0.8,
        gate: 0.6,
        maxNotes: 3,
        timeoutMs: 3_000,
        maxRelatedFiles: 4,
        scanForConsumers: false,
        calibrate: false,
      },
    });
    assert.deepEqual(normalizeSideroomSettings(null), {
      settings: DEFAULT_SIDEROOM_SETTINGS,
      warnings: [],
    });
    assert.deepEqual(normalizeSideroomSettings(undefined), {
      settings: DEFAULT_SIDEROOM_SETTINGS,
      warnings: [],
    });
  });
});

test('applies valid overrides from sideroom.json while preserving defaults for omitted fields', () => {
  withTempDir((directory) => {
    const configPath = sideroomConfigPath(directory);
    writeFileSync(
      configPath,
      JSON.stringify({
        jevApiKey: 'secret-key',
        guidelines: { ttlTurns: 3 },
        review: { maxPasses: 1, skipWhenVerified: true },
        jev: {
          endpoint: 'https://jev.example.test/v1/systemone',
          model: 'jev-2026-05',
          cutoff: 0.75,
          gate: 0.55,
          maxNotes: 5,
          timeoutMs: 4500,
          maxRelatedFiles: 2,
          scanForConsumers: true,
          calibrate: true,
        },
      }),
    );

    assert.deepEqual(loadSideroomSettings(configPath), {
      guidelines: { ttlTurns: 3 },
      review: { maxPasses: 1, skipWhenVerified: true },
      jev: {
        endpoint: 'https://jev.example.test/v1/systemone',
        model: 'jev-2026-05',
        cutoff: 0.75,
        gate: 0.55,
        maxNotes: 5,
        timeoutMs: 4500,
        maxRelatedFiles: 2,
        scanForConsumers: true,
        calibrate: true,
      },
    });
  });
});

test('falls back to defaults and reports warnings for invalid override types', () => {
  const normalized = normalizeSideroomSettings({
    guidelines: { ttlTurns: 0 },
    review: { maxPasses: -1, skipWhenVerified: 'yes' },
    jev: {
      endpoint: 'ftp://invalid.example.test',
      model: '   ',
      cutoff: 1.5,
      gate: -0.1,
      maxNotes: -2,
      timeoutMs: 0,
      maxRelatedFiles: 1.5,
      scanForConsumers: 1,
      calibrate: null,
    },
  });

  assert.deepEqual(normalized.settings, DEFAULT_SIDEROOM_SETTINGS);
  assert.equal(normalized.warnings.length, 12);
});

test('handles non-object root and non-object sections safely', () => {
  const badRoot = normalizeSideroomSettings(['not', 'an', 'object']);
  assert.deepEqual(badRoot.settings, DEFAULT_SIDEROOM_SETTINGS);
  assert.deepEqual(badRoot.warnings, ['sideroom.json root must be a JSON object']);

  const badSections = normalizeSideroomSettings({
    guidelines: 'bad',
    review: 42,
    jev: [],
  });
  assert.deepEqual(badSections.settings, DEFAULT_SIDEROOM_SETTINGS);
  assert.equal(badSections.warnings.length, 3);
});

test('updateRawConfigObject merges keys, keeps 0600 permissions, and removes empty file', () => {
  withTempDir((directory) => {
    const configPath = sideroomConfigPath(join(directory, 'agent'));
    updateRawConfigObject(configPath, (current) => ({
      ...current,
      review: { maxPasses: 3 },
    }));
    updateRawConfigObject(configPath, (current) => ({
      ...current,
      jevApiKey: 'ts-key',
    }));

    assert.deepEqual(readRawConfigObject(configPath), {
      review: { maxPasses: 3 },
      jevApiKey: 'ts-key',
    });
    if (process.platform !== 'win32') {
      assert.equal(statSync(configPath).mode & 0o777, 0o600);
    }

    updateRawConfigObject(configPath, (current) => {
      const next = { ...current };
      delete next.jevApiKey;
      return next;
    });
    assert.deepEqual(readRawConfigObject(configPath), {
      review: { maxPasses: 3 },
    });

    updateRawConfigObject(configPath, () => ({}));
    assert.equal(existsSync(configPath), false);
  });
});

test('returns defaults when sideroom.json has invalid JSON or cannot be read', () => {
  withTempDir((directory) => {
    const configPath = sideroomConfigPath(directory);
    writeFileSync(configPath, '{broken json');
    assert.deepEqual(loadSideroomSettings(configPath), DEFAULT_SIDEROOM_SETTINGS);

    assert.deepEqual(loadSideroomSettings(directory), DEFAULT_SIDEROOM_SETTINGS);
    assert.throws(() => readRawConfigObject(directory));
  });
});

test('validates malformed URLs, empty endpoints, and null sections with warnings', () => {
  const invalidUrl = normalizeSideroomSettings({
    guidelines: null,
    review: null,
    jev: { endpoint: 'not a url' },
  });
  assert.deepEqual(invalidUrl.settings, DEFAULT_SIDEROOM_SETTINGS);
  assert.deepEqual(invalidUrl.warnings, [
    'jev.endpoint must be a valid http or https URL',
  ]);

  const emptyUrl = normalizeSideroomSettings({
    jev: { endpoint: '   ' },
  });
  assert.deepEqual(emptyUrl.settings, DEFAULT_SIDEROOM_SETTINGS);
  assert.deepEqual(emptyUrl.warnings, [
    'jev.endpoint must be a valid http or https URL',
  ]);

  const httpUrl = normalizeSideroomSettings({
    jev: { endpoint: '  http://localhost:8080/v1/systemone  ' },
  });
  assert.equal(httpUrl.settings.jev.endpoint, 'http://localhost:8080/v1/systemone');
  assert.deepEqual(httpUrl.warnings, []);
});
