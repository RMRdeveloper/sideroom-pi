import { parseSessionLines } from './cache-report/parse.mjs';
import { formatReport } from './cache-report/report.mjs';
import {
  parseReportArgs,
  readSessionLines,
  resolveSessionFiles,
} from './session-files.mjs';

const { since, inputs } = parseReportArgs(process.argv.slice(2));
const sessions = resolveSessionFiles(inputs, { since }).map((path) => ({
  path,
  ...parseSessionLines(readSessionLines(path)),
}));

process.stdout.write(`${formatReport(sessions)}\n`);
