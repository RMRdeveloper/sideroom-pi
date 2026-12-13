export const LANGUAGE = {
  typescript: 'typescript',
  javascript: 'javascript',
  go: 'go',
  java: 'java',
  php: 'php',
  python: 'python',
  rust: 'rust',
  generic: 'generic',
} as const;

export const SEVERITY = {
  block: 'block',
  warn: 'warn',
  hint: 'hint',
} as const;

export type LanguageId = (typeof LANGUAGE)[keyof typeof LANGUAGE];

export type RuleId =
  | 'braced-conditionals'
  | 'explicit-any'
  | 'explicit-error-handling'
  | 'clear-names'
  | 'comments'
  | 'debug-artifacts'
  | 'suppressed-type-errors'
  | 'focused-tests';

export type RuleSeverity = (typeof SEVERITY)[keyof typeof SEVERITY];

export const RULE_SEVERITY: Readonly<Record<RuleId, RuleSeverity>> = {
  'braced-conditionals': SEVERITY.block,
  'explicit-any': SEVERITY.block,
  'explicit-error-handling': SEVERITY.block,
  'clear-names': SEVERITY.hint,
  comments: SEVERITY.warn,
  'debug-artifacts': SEVERITY.warn,
  'suppressed-type-errors': SEVERITY.warn,
  'focused-tests': SEVERITY.warn,
};

export const RULE_LABEL: Readonly<Record<RuleId, string>> = {
  'braced-conditionals': 'Braced conditionals',
  'explicit-any': 'Explicit any',
  'explicit-error-handling': 'Explicit error handling',
  'clear-names': 'Clear names',
  comments: 'Comments',
  'debug-artifacts': 'Debug artifacts',
  'suppressed-type-errors': 'Suppressed type errors',
  'focused-tests': 'Focused tests',
};

export function languageForPath(path: string): LanguageId {
  const normalized = path.replaceAll('\\', '/').toLowerCase();
  const separator = normalized.lastIndexOf('/');
  const fileName = normalized.slice(separator + 1);
  if (
    fileName.endsWith('.ts') ||
    fileName.endsWith('.tsx') ||
    fileName.endsWith('.mts') ||
    fileName.endsWith('.cts')
  ) {
    return LANGUAGE.typescript;
  }
  if (
    fileName.endsWith('.js') ||
    fileName.endsWith('.jsx') ||
    fileName.endsWith('.mjs') ||
    fileName.endsWith('.cjs')
  ) {
    return LANGUAGE.javascript;
  }
  if (fileName.endsWith('.go')) {
    return LANGUAGE.go;
  }
  if (fileName.endsWith('.java')) {
    return LANGUAGE.java;
  }
  if (fileName.endsWith('.php')) {
    return LANGUAGE.php;
  }
  if (fileName.endsWith('.py') || fileName.endsWith('.pyi')) {
    return LANGUAGE.python;
  }
  if (fileName.endsWith('.rs')) {
    return LANGUAGE.rust;
  }
  return LANGUAGE.generic;
}

export function supportsBracedConditionals(language: LanguageId): boolean {
  return language !== LANGUAGE.python && language !== LANGUAGE.generic;
}

export function supportsExplicitAny(language: LanguageId): boolean {
  return language === LANGUAGE.typescript;
}
