import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  parseTurnLines,
  splitShellSegments,
  turnsPerPrompt,
} from './parse.mjs';

test('counts prompts and the model calls each one took', () => {
  const facts = parseTurnLines([
    userMessage(),
    assistantCall([readCall('read')]),
    assistantCall([readCall('read')]),
    userMessage(),
    assistantCall([readCall('read')]),
  ]);

  assert.equal(facts.userTurns, 2);
  assert.equal(facts.assistantCalls, 3);
  assert.equal(turnsPerPrompt(facts.userTurns, facts.assistantCalls), 1.5);
  assert.equal(turnsPerPrompt(0, 4), 0);
});

test('counts guide loads, gate blocks, persona calls and persona steers', () => {
  const facts = parseTurnLines([
    userMessage(),
    assistantCall([readCall('sideroom_guidelines'), readCall('sideroom_persona')]),
    toolResult(
      'write',
      'Blocked README.md: the required guide is not loaded yet.\nLoad it and save again.',
      true,
    ),
    toolResult('edit', 'All good.'),
    steer('sideroom-persona-steer'),
    assistantCall([]),
  ]);

  assert.equal(facts.guidelineLoads, 1);
  assert.equal(facts.guidelineBlocks, 1);
  assert.equal(facts.personaCalls, 1);
  assert.equal(facts.personaSteers, 1);
});

test('splits review outcomes into edits, shell only, no-op, and other tools', () => {
  const facts = parseTurnLines([
    userMessage(),
    assistantCall([readCall('edit')]),
    steer('sideroom-guidelines-review'),
    assistantCall([readCall('edit')]),
    assistantCall([readCall('bash')]),
    steer('sideroom-guidelines-review'),
    assistantCall([readCall('bash')]),
    steer('sideroom-guidelines-review'),
    assistantCall([{ type: 'text', text: 'Done.' }]),
    assistantCall([readCall('edit')]),
    steer('sideroom-guidelines-review'),
    assistantCall([readCall('read'), readCall('grep')]),
  ]);

  assert.equal(facts.reviews, 4);
  assert.equal(facts.editReviews, 1);
  assert.equal(facts.shellOnlyReviews, 1);
  assert.equal(facts.noopReviews, 1);
  assert.equal(facts.otherReviews, 1);
});

test('counts a multi-step review that reads before editing as an edit review', () => {
  const facts = parseTurnLines([
    userMessage(),
    steer('sideroom-guidelines-review'),
    assistantCall([readCall('read')]),
    assistantCall([readCall('edit')]),
    assistantCall([{ type: 'text', text: 'Fixed.' }]),
    userMessage(),
    steer('sideroom-guidelines-review'),
    assistantCall([readCall('read')]),
    assistantCall([{ type: 'text', text: 'Looks fine.' }]),
  ]);

  assert.equal(facts.reviews, 2);
  assert.equal(facts.editReviews, 1);
  assert.equal(facts.shellOnlyReviews, 0);
  assert.equal(facts.otherReviews, 1);
  assert.equal(facts.noopReviews, 0);
});

test('recognizes wrapper check commands such as gradlew, uv and poetry pytest', () => {
  const facts = parseTurnLines([
    userMessage(),
    shellCall('bash', './gradlew test'),
    shellCall('bash', 'uv run pytest -q'),
    shellCall('bash', 'poetry run pytest'),
  ]);

  assert.equal(facts.checkCommands, 3);
  assert.equal(facts.singleChecks, 3);
});

test('files rule blocks under their rule and counts the softer notes', () => {
  const facts = parseTurnLines([
    userMessage(),
    toolResult(
      'write',
      [
        'Blocked src/a.ts: Sideroom rules reject these added lines.',
        '- [clear-names] Rename \'x\' to a name that reveals its role.',
        '- [braced-conditionals] Wrap the conditional body in braces.',
        'Fix them and save again.',
      ].join('\n'),
      true,
    ),
    toolResult(
      'edit',
      "Blocked src/b.ts: Sideroom rules reject these added lines.\n- [clear-names] Rename 'val' to a name that reveals its role.",
      true,
    ),
    toolResult(
      'write',
      'Sideroom rules found these in src/c.ts:\n- [debug-artifacts] Remove debug output.',
    ),
  ]);

  assert.equal(facts.ruleBlocks, 2);
  assert.equal(facts.ruleNotes, 1);
  assert.deepEqual(
    [...facts.ruleBlocksByRule.entries()].sort(),
    [
      ['braced-conditionals', 1],
      ['clear-names', 2],
    ],
  );
});

test('classifies check commands, distinguishes root cd from subpackages, and flags pipes', () => {
  const facts = parseTurnLines([
    sessionHeader('/work/repo'),
    userMessage(),
    shellCall('bash', 'npm run types'),
    shellCall('bash', 'npm run types && npm run lint && npm test'),
    shellCall('bash', 'cd /work/repo && npm run check'),
    shellCall('bash', 'cd site && npm run check'),
    shellCall('bash', 'npm run check 2>&1 | tail -20'),
    shellCall('bash', 'npm test -- src/a.test.ts'),
    shellCall('bash', 'NODE_ENV=test pnpm test'),
    shellCall('bash', 'go test ./...'),
    shellCall('bash', 'ls -la'),
    shellCall('bash', 'echo "npm test | cat" && npm run check'),
  ]);

  assert.equal(facts.checkCommands, 9);
  assert.equal(facts.singleChecks, 3);
  assert.equal(facts.compoundChecks, 4);
  assert.equal(facts.subpackageChecks, 1);
  assert.equal(facts.pipedChecks, 1);
  assert.equal(facts.narrowedChecks, 1);
});

test('counts torn lines instead of failing the session', () => {
  const facts = parseTurnLines([
    userMessage(),
    '{"type":"message","message":',
    assistantCall([]),
  ]);

  assert.equal(facts.skippedLines, 1);
  assert.equal(facts.assistantCalls, 1);
});

test('splits shell segments outside quotes and drops environment prefixes', () => {
  assert.deepEqual(splitShellSegments('npm run types && npm test'), [
    'npm run types',
    'npm test',
  ]);
  assert.deepEqual(
    splitShellSegments('echo "a && b"; CI=1 npm run check'),
    ['echo "a && b"', 'npm run check'],
  );
  assert.deepEqual(splitShellSegments('   '), []);
});

function sessionHeader(cwd) {
  return JSON.stringify({ type: 'session', cwd });
}

function userMessage() {
  return line({ message: { role: 'user', content: [] } });
}

function assistantCall(content) {
  return line({
    message: {
      role: 'assistant',
      content,
      usage: { input: 10, cacheRead: 0, cacheWrite: 0, output: 0 },
    },
  });
}

function shellCall(toolName, command) {
  return assistantCall([{ type: 'toolCall', id: command, name: toolName, arguments: { command } }]);
}

function readCall(name) {
  return { type: 'toolCall', id: name, name, arguments: {} };
}

function toolResult(toolName, text, isError = false) {
  return line({
    message: {
      role: 'toolResult',
      toolName,
      content: [{ type: 'text', text }],
      isError,
    },
  });
}

function steer(customType) {
  return JSON.stringify({ type: 'custom_message', customType, content: '', display: false });
}

function line(entry) {
  return JSON.stringify({ type: 'message', ...entry });
}
