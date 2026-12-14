import {
  parseReportArgs,
  readSessionLines,
  resolveSessionFiles,
} from './session-files.mjs';
import { parseTurnLines } from './turn-report/parse.mjs';
import { formatTurnReport } from './turn-report/report.mjs';

const { since, inputs } = parseReportArgs(process.argv.slice(2));
const sessions = resolveSessionFiles(inputs, { since }).map((path) => ({
  path,
  ...parseTurnLines(readSessionLines(path)),
}));

process.stdout.write(`${formatTurnReport(sessions)}\n`);
