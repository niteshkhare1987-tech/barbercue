/**
 * How today's fixed rules do on the AI Hub's question set. Free, no database, no AI:
 *   npx ts-node --transpile-only scripts/vi-ask-baseline.ts [--wrong]
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { routeByRules } from '../src/visitor-intel/vi-ask.service';

const rows = readFileSync(
  join(__dirname, '../../../services/ai-hub/evals/vi-ask.questions.txt'),
  'utf8',
)
  .split(/\r?\n/)
  .filter((l) => l && !l.startsWith('#'))
  .map((l) => {
    const [tool, period, lang, q] = l.split('|').map((x) => x.trim());
    const r = routeByRules(q);
    const got = r?.tool ?? 'OUTSIDE';
    return {
      tool,
      period,
      lang,
      q,
      got,
      right: got === tool,
      rightPeriod:
        tool === 'OUTSIDE' || period === '*' || (r?.period ?? '-') === period,
    };
  });
const count = (f: (r: (typeof rows)[number]) => boolean) =>
  rows.filter(f).length;
console.log({
  questions: rows.length,
  rightReport: count((r) => r.right),
  rightReportAndPeriod: count((r) => r.right && r.rightPeriod),
  wrongReport: count((r) => !r.right && r.got !== 'OUTSIDE'),
  notUnderstood: count((r) => !r.right && r.got === 'OUTSIDE'),
  byLanguage: Object.fromEntries(
    ['en', 'hing', 'hi'].map((l) => [
      l,
      `${count((r) => r.lang === l && r.right)}/${count((r) => r.lang === l)}`,
    ]),
  ),
});
if (process.argv.includes('--wrong'))
  for (const r of rows)
    if (!r.right && r.got !== 'OUTSIDE')
      console.log(`${r.got} instead of ${r.tool}: ${r.q}`);
