import { parseSessionLines } from './cache-report/parse.mjs';
import { formatReport } from './cache-report/report.mjs';
import { readSessionLines, resolveSessionFiles } from './session-files.mjs';

const sessions = resolveSessionFiles(process.argv.slice(2)).map((path) => ({
  path,
  ...parseSessionLines(readSessionLines(path)),
}));

process.stdout.write(`${formatReport(sessions)}\n`);
