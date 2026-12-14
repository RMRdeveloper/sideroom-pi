import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import registerAsk, { ASK_PROMPT_GUIDELINES } from './index.ts';
import { type AskResult, TOOL_NAME } from './model.ts';

test('registers sideroom_ask as a sequential parent-agent tool', () => {
  const tools: Array<{
    readonly name: string;
    readonly executionMode?: string;
    readonly promptSnippet?: string;
    readonly promptGuidelines?: readonly string[];
    prepareArguments?: (args: unknown) => unknown;
  }> = [];
  registerAsk({
    registerTool: (tool) => {
      tools.push(tool);
    },
  } as Pick<ExtensionAPI, 'registerTool'> as ExtensionAPI);

  assert.equal(tools.length, 1);
  assert.equal(tools[0]?.name, TOOL_NAME);
  assert.equal(tools[0]?.executionMode, 'sequential');
  assert.equal(
    tools[0]?.promptSnippet,
    'Ask the user one or more questions with a recommended option, in their language.',
  );
  assert.deepEqual(tools[0]?.promptGuidelines, ASK_PROMPT_GUIDELINES);
  for (const guideline of ASK_PROMPT_GUIDELINES) {
    assert.match(guideline, /sideroom_ask/);
  }
  const guidelines = ASK_PROMPT_GUIDELINES.join('\n');
  assert.match(guidelines, /option descriptions in the language/);
  assert.match(guidelines, /language the user is speaking/);
  assert.match(guidelines, /project fact/);
  assert.match(guidelines, /minor decision/);
  assert.match(guidelines, /architectural decision/);
  assert.match(guidelines, /never assume it/);
  assert.match(guidelines, /sideroom-architecture skill/);
  assert.match(guidelines, /practical consequences/);
  assert.match(guidelines, /one-line justification/);
  assert.match(guidelines, /evidence-backed long-term quality/);
  assert.match(guidelines, /Sideroom's voice/);
  assert.match(guidelines, /everyday words/);
  assert.match(guidelines, /enough detail for the user to decide/);
  assert.match(guidelines, /growth for known needs over initial speed/);
  assert.match(guidelines, /ask for them first through sideroom_ask/);
  assert.match(guidelines, /not an unsupported solution/);
  assert.match(guidelines, /free note from the user/);
  assert.match(guidelines, /as part of the answer/);
  assert.equal(guidelines.length <= 1750, true);
});

test('keeps the architecture decision contract self-contained', () => {
  const skillPath = join(
    dirname(fileURLToPath(import.meta.url)),
    '../../skills/sideroom-architecture/SKILL.md',
  );
  const skill = readFileSync(skillPath, 'utf8');

  assert.match(skill, /No architectural default reaches the code without being asked or read/);
  assert.match(skill, /A\s+dimension the change does not touch is not asked/);
  assert.match(skill, /Quantify a dimension only when a number would change the decision/);
  assert.match(skill, /Ask for a figure that could flip the choice before\s+recommending one/);
  assert.match(skill, /out of scope/i);
  assert.match(skill, /maintainability and\s+known growth over the cheapest first build/);
});

test('keeps the grill decision classification self-contained', () => {
  const skillPath = join(
    dirname(fileURLToPath(import.meta.url)),
    '../../skills/sideroom-grill/SKILL.md',
  );
  const skill = readFileSync(skillPath, 'utf8');

  assert.match(skill, /project fact/);
  assert.match(skill, /minor\s+decisions/);
  assert.match(skill, /architectural/);
  assert.match(skill, /maintainability and room for known growth/);
  assert.match(skill, /cheapest\s+first build/);
  assert.match(skill, /preliminary round/);
});

test('renders the note under the answers', () => {
  const tools: Array<Record<string, unknown>> = [];
  registerAsk({
    registerTool: (tool) => {
      tools.push(tool as unknown as Record<string, unknown>);
    },
  } as Pick<ExtensionAPI, 'registerTool'> as ExtensionAPI);
  type AskResultRenderer = (
    result: unknown,
    options: unknown,
    theme: unknown,
    context: unknown,
  ) => { render(width: number): string[] };
  const renderResult = tools[0]?.renderResult as
    AskResultRenderer | undefined;
  assert.ok(renderResult);

  const theme = {
    fg: (_color: string, text: string) => text,
    bold: (text: string) => text,
  };
  const details: AskResult = {
    questions: [],
    answers: [
      {
        id: 'scope',
        value: 'pilot',
        label: 'Pilot with one team',
        wasCustom: false,
        outOfScope: false,
        index: 1,
      },
    ],
    note: 'Only one team is ready',
    cancelled: false,
  };

  const output = renderResult(
    { content: [{ type: 'text', text: '' }], details },
    {},
    theme,
    {},
  )
    .render(120)
    .join('\n');

  assert.match(output, /scope: 1\. Pilot with one team/u);
  assert.match(output, /Note: Only one team is ready/u);
});

test('prepares stringified questions before execute sees native arrays', () => {
  const tools: Array<{
    prepareArguments?: (args: unknown) => unknown;
  }> = [];
  registerAsk({
    registerTool: (tool) => {
      tools.push(tool);
    },
  } as Pick<ExtensionAPI, 'registerTool'> as ExtensionAPI);

  const questions = [
    {
      id: 'scope',
      prompt: 'Who should receive the first rollout?',
      options: [
        { value: 'pilot', label: 'Pilot with one team' },
        { value: 'all', label: 'Roll out to every team now' },
      ],
      recommendationIndex: 0,
    },
  ];
  const tool = tools[0];
  assert.ok(tool?.prepareArguments);
  assert.deepEqual(
    tool.prepareArguments({ questions: JSON.stringify(questions) }),
    {
      questions,
    },
  );
});
