import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { parseReportArgs, resolveSessionFiles } from './session-files.mjs';

test('parses --since in both separated and equals forms alongside paths', () => {
  assert.deepEqual(parseReportArgs(['--since', '2026-11-01', 'a.jsonl']), {
    since: '2026-11-01',
    inputs: ['a.jsonl'],
  });
  assert.deepEqual(parseReportArgs(['--since=2026-12-13', 'dir']), {
    since: '2026-12-13',
    inputs: ['dir'],
  });
  assert.deepEqual(parseReportArgs(['a.jsonl', 'b.jsonl']), {
    since: undefined,
    inputs: ['a.jsonl', 'b.jsonl'],
  });
});

test('rejects missing, malformed, impossible dates, and unknown options', () => {
  assert.throws(() => parseReportArgs(['--since']), /Missing value/);
  assert.throws(() => parseReportArgs(['--since', '2026-13-01']), /Invalid --since/);
  assert.throws(() => parseReportArgs(['--since=2026-02-30']), /Invalid --since/);
  assert.throws(() => parseReportArgs(['--since=yesterday']), /Invalid --since/);
  assert.throws(() => parseReportArgs(['--unknown']), /Unknown option/);
});

test('filters resolved session files by filename date and session header timestamp', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sideroom-sessions-'));
  try {
    writeFileSync(join(dir, '2026-09-10T01-00-00-000Z_a.jsonl'), '');
    writeFileSync(join(dir, '2026-12-13T06-23-54-507Z_b.jsonl'), '');
    writeFileSync(
      join(dir, 'custom-name.jsonl'),
      `${JSON.stringify({ type: 'session', timestamp: '2026-11-05T01-00-00.000Z' })}\n`,
    );

    const filtered = resolveSessionFiles([dir], { since: '2026-11-01' }).map(
      (file) => basename(file),
    );
    assert.deepEqual(filtered, [
      '2026-12-13T06-23-54-507Z_b.jsonl',
      'custom-name.jsonl',
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
