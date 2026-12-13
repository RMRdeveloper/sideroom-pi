import { parseTurnLines } from './turn-report/parse.mjs';
import { formatTurnReport } from './turn-report/report.mjs';
import { readSessionLines, resolveSessionFiles } from './session-files.mjs';

const sessions = resolveSessionFiles(process.argv.slice(2)).map((path) => ({
  path,
  ...parseTurnLines(readSessionLines(path)),
}));

process.stdout.write(`${formatTurnReport(sessions)}\n`);
