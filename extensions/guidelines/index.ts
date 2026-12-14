import {
  type ExtensionAPI,
  getAgentDir,
} from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import {
  loadSideroomSettings,
  sideroomConfigPath,
  type SideroomSettings,
} from '../shared/config.ts';
import { GUIDELINE_SKILL_PATH, GUIDELINES_TOOL_NAME } from './catalog.ts';
import { executeGuidelines } from './execute.ts';
import {
  advanceGuidelineTurn,
  createGuidelineReadState,
  registerGuidelineGuard,
  resetGuidelineReadState,
} from './guard.ts';
import { appendGuidelinesReminder } from './prompt.ts';
import {
  createReviewState,
  registerReviewGuard,
  resetReviewTurn,
} from './review.ts';

export interface GuidelinesExtensionOptions {
  readonly loadSettings?: () => SideroomSettings;
  readonly hasTestSetup?: (cwd: string) => boolean;
}

export default function registerGuidelines(
  pi: ExtensionAPI,
  options: GuidelinesExtensionOptions = {},
): void {
  const configPath = sideroomConfigPath(getAgentDir());
  const readSettings =
    options.loadSettings ?? (() => loadSideroomSettings(configPath));
  const readState = createGuidelineReadState();
  registerGuidelineGuard(pi, readState);

  pi.registerTool({
    name: GUIDELINES_TOOL_NAME,
    label: 'Sideroom Guidelines',
    description:
      'Before write or edit of a source file, load the complete Sideroom coding skill and the language guide for the target path (or multiple paths in one call). Unsupported languages load only the general skill. Call directly, not from another tool. Reuse loaded guides across this session; reload after compaction, a branch change, or a new session. Full reads of the packaged documents through read remain supported.',
    parameters: Type.Object({
      path: Type.Optional(
        Type.String({
          minLength: 1,
          description:
            'Path of the file you will change; the file need not exist.',
        }),
      ),
      paths: Type.Optional(
        Type.Array(Type.String({ minLength: 1 }), {
          description:
            'Optional list of target file paths to load multiple language guides in one call.',
        }),
      ),
      force: Type.Optional(
        Type.Boolean({
          description:
            'Optional flag to reload the complete contract and language guides even if already active.',
        }),
      ),
    }),
    exposure: 'model-only',
    executionMode: 'parallel',
    async execute(toolCallId, params, signal, _onUpdate, ctx) {
      signal?.throwIfAborted();
      const loadedPaths = new Set(readState.languageGuidesRead);
      if (readState.skillRead) {
        loadedPaths.add(GUIDELINE_SKILL_PATH);
      }
      const targets = collectTargets(params.path, params.paths);
      const loaded = executeGuidelines(targets, {
        loadedPaths,
        force: params.force === true,
        cwd: ctx?.cwd,
        trustedProject:
          typeof ctx?.isProjectTrusted === 'function'
            ? ctx.isProjectTrusted()
            : false,
      });
      signal?.throwIfAborted();

      readState.pendingLoads.set(toolCallId, {
        content: loaded.content.map((part) => ({ ...part })),
        details: { paths: [...loaded.details.paths] },
      });
      return loaded;
    },
  });

  const reviewState = createReviewState();
  registerReviewGuard(pi, reviewState, {
    loadSettings: readSettings,
    hasTestSetup: options.hasTestSetup,
  });
  pi.on('session_start', () => {
    resetGuidelineReadState(readState);
    resetReviewTurn(reviewState);
  });

  pi.on('before_agent_start', (event) => {
    const settings = readSettings();
    advanceGuidelineTurn(readState, settings.guidelines.ttlTurns);
    const systemPrompt = appendGuidelinesReminder(event.systemPrompt);
    if (systemPrompt === event.systemPrompt) {
      return;
    }
    return { systemPrompt };
  });

  pi.on('session_compact', () => {
    resetGuidelineReadState(readState);
  });

  pi.on('session_tree', () => {
    resetGuidelineReadState(readState);
  });
}

function collectTargets(
  path: string | undefined,
  paths: readonly string[] | undefined,
): string[] {
  const collected: string[] = [];
  if (typeof path === 'string' && path.trim().length > 0) {
    collected.push(path.trim());
  }
  if (Array.isArray(paths)) {
    for (const entry of paths) {
      if (typeof entry === 'string' && entry.trim().length > 0) {
        collected.push(entry.trim());
      }
    }
  }
  return collected;
}
