import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  formatSkillsForPrompt,
  loadSkillsFromDir,
} from '@earendil-works/pi-coding-agent';

const EXPLICIT_INVOCATION_SKILLS = new Set([
  'sideroom-guidelines',
  'sideroom-improve-architecture',
]);

test('Pi discovers all packaged skills with expected invocation flags', () => {
  const dir = fileURLToPath(new URL('../../skills', import.meta.url));
  const { skills, diagnostics } = loadSkillsFromDir({ dir, source: 'package' });
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(skills.map((skill) => skill.name).sort(), [
    'sideroom-architecture',
    'sideroom-codebase-design',
    'sideroom-debug',
    'sideroom-domain-modeling',
    'sideroom-domain-scaffold',
    'sideroom-grill',
    'sideroom-guidelines',
    'sideroom-improve-architecture',
    'sideroom-persona',
    'sideroom-review',
    'sideroom-test-design',
    'sideroom-user-stories',
    'sideroom-visual-setup',
  ]);
  const prompt = formatSkillsForPrompt(skills);
  for (const skill of skills) {
    const expectsExplicit = EXPLICIT_INVOCATION_SKILLS.has(skill.name);
    assert.equal(skill.disableModelInvocation, expectsExplicit, skill.name);
    assert.equal(
      prompt.includes(`<name>${skill.name}</name>`),
      !expectsExplicit,
      skill.name,
    );
    assert.equal(
      prompt.includes(`<location>${skill.filePath}</location>`),
      !expectsExplicit,
      skill.name,
    );
    assert.ok(readFileSync(skill.filePath, 'utf8').length > 0);
  }
});
