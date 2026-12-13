import {
  type Prohibition,
  type ProhibitionId,
  prohibitionById,
  TEXT_SCOPE,
  type TextScope,
} from './catalog.ts';

export { addedLinesMissingFrom } from '../shared/added-lines.ts';

interface ProhibitionDetector {
  readonly prohibitionId: ProhibitionId;
  readonly pattern: RegExp;
}

const DETECTORS: readonly ProhibitionDetector[] = [
  {
    prohibitionId: 'decorative-symbols',
    pattern: /\p{Emoji_Presentation}|\uFE0F|[\u2713\u2714\u2717\u2718]/u,
  },
  {
    prohibitionId: 'flattery-and-filler',
    pattern:
      /^[ \t>*+-]*(?:[¡!]?\s*(?:great|excellent|awesome|fantastic|amazing|perfect|good)\s+(?:question|idea|point|catch|observation|call)\b[!.]?|certainly\b|of course\b|absolutely\b|sure thing\b|[¡!]?\s*(?:excelente|gran|buena|perfecta)\s+(?:pregunta|idea|observaci[oó]n|punto)\b[!.]?|por supuesto\b|claro que s[ií]\b)/imu,
  },
  {
    prohibitionId: 'hedging-and-apology',
    pattern:
      /\b(?:sorry (?:for|about)|i apologize|my apologies|perd[oó]n por|disculp[áa]|lamento (?:el|la|los|las|haber|no haber))\b|\b(?:maybe we could|might be worth|i think we could|we could consider|perhaps we could|quiz[áa]s podr[íi]amos|tal vez podr[íi]amos|podr[íi]amos considerar|creo que podr[íi]amos|you might want to consider)\b/iu,
  },
  {
    prohibitionId: 'ai-meta-commentary',
    pattern:
      /\b(?:as an ai\b|as a language model\b|i['’]?m an ai\b|i am an ai\b|como (?:un )?modelo de lenguaje\b|soy una? (?:ia|inteligencia artificial|asistente de ia)\b|no tengo acceso a (?:internet|tiempo real)\b|i (?:do not|don['’]?t) have access to (?:the )?internet\b)/iu,
  },
];

export interface ProhibitionViolation {
  readonly prohibition: Prohibition;
  readonly excerpt: string;
}

const FENCED_CODE = /```[\s\S]*?```|~~~[\s\S]*?~~~/gu;
const INLINE_CODE = /`[^`\n]*`/gu;

export function findViolations(
  text: string,
  scope: TextScope,
): readonly ProhibitionViolation[] {
  if (text.length === 0) {
    return [];
  }

  const scanned =
    scope === TEXT_SCOPE.prose ? withoutCodeExamples(text) : text;
  const violations: ProhibitionViolation[] = [];
  for (const detector of DETECTORS) {
    const prohibition = prohibitionById(detector.prohibitionId);
    if (!prohibition.scopes.includes(scope)) {
      continue;
    }
    const match = detector.pattern.exec(scanned);
    if (match === null) {
      continue;
    }
    violations.push({ prohibition, excerpt: excerptOf(match[0]) });
  }
  return violations;
}

export function withoutCodeExamples(text: string): string {
  return text
    .replaceAll(FENCED_CODE, (block) => ' '.repeat(block.length))
    .replaceAll(INLINE_CODE, (code) => ' '.repeat(code.length));
}

export function artifactViolations(
  addedLines: readonly string[],
): readonly ProhibitionViolation[] {
  return findViolations(addedLines.join('\n'), TEXT_SCOPE.artifact);
}

function excerptOf(match: string): string {
  const singleLine = match.replaceAll(/\s+/gu, ' ').trim();
  return singleLine.replace(/^[>*+-]+\s*/u, '');
}
