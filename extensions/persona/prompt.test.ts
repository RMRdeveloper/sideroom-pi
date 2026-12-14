import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appendPersonaPrompt,
  PERSONA_HEADING,
  PERSONA_PROMPT,
  VOICE_SCOPE,
} from './prompt.ts';
import { TOOL_TEXT_VOICE_NOTE } from '../shared/voice-text.ts';

test('returns the voice block when the system prompt is empty', () => {
  assert.equal(appendPersonaPrompt(''), PERSONA_PROMPT);
});

test('appends the voice block separated by a blank line and stays idempotent', () => {
  const once = appendPersonaPrompt('Base system prompt.');
  assert.equal(once, `Base system prompt.\n\n${PERSONA_PROMPT}`);
  assert.equal(appendPersonaPrompt(once), once);
});

test('covers plain language, directness, user language, no emojis, and tool scope', () => {
  assert.match(PERSONA_PROMPT, new RegExp(`^${PERSONA_HEADING}`));
  assert.equal(PERSONA_PROMPT.includes(VOICE_SCOPE), true);
  assert.match(PERSONA_PROMPT, /user's language and variant/);
  assert.match(PERSONA_PROMPT, /very plain, everyday words/);
  assert.match(PERSONA_PROMPT, /even when the user uses technical terms/);
  assert.match(PERSONA_PROMPT, /Avoid emojis and decorative symbols/);
  assert.match(PERSONA_PROMPT, /cache \(stored results\)/);
  assert.match(VOICE_SCOPE, /inside Sideroom tools/);
  assert.match(TOOL_TEXT_VOICE_NOTE, /everyday words/);
  assert.match(TOOL_TEXT_VOICE_NOTE, /enough detail for the user to decide/);
  assert.equal(PERSONA_PROMPT.length <= 1_400, true);
});
