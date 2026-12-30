const HINDI_DIGITS = '०१२३४५६७८९';
const numbers = (text: string): string[] =>
  (
    text
      .replace(/[०-९]/g, (d) => String(HINDI_DIGITS.indexOf(d)))
      .match(/\d[\d,]*(?:\.\d+)?/g) ?? []
  ).map((n: string) => String(Number(n.replace(/,/g, ''))));

/** Sizes said in words cannot be checked against the report. */
const SIZE_WORDS =
  /\b(?:hundreds?|thousands?|lakhs?|crores?|millions?|billions?|dozens?|doubled?|twice|tripled?|halved?|half|majority|most of|all of|none of|per ?cent)\b|हज़ार|हजार|लाख|करोड़|दोगुन|आधा|आधे/iu;
const DONE =
  /\b(?:i|we) (?:have |has )?(?:launched|started|sent|paused|changed|updated|created|booked|spent|scheduled)\b/i;
const LINK = /https?:|www\.|<[a-z/]/i;

/**
 * Why a model's summary of a report may not be shown; null when it may. Every number must be in the
 * report, in the question or in the name of the period. This catches invented numbers, not a right
 * number beside the wrong name, so the report's own table is always shown with the text.
 */
export function summaryProblem(
  text: string,
  question: string,
  report: {
    periodLabel: string;
    answer: string;
    metrics: unknown;
    table: unknown;
  },
): 'empty' | 'long' | 'link' | 'claim' | 'words' | 'number' | null {
  const t = text.trim();
  if (!t) return 'empty';
  if (t.length > 1200) return 'long';
  if (LINK.test(t)) return 'link';
  if (DONE.test(t)) return 'claim';
  const facts = JSON.stringify([
    report.periodLabel,
    report.answer,
    report.metrics,
    report.table,
  ]);
  const word = SIZE_WORDS.exec(t)?.[0];
  if (word && !facts.toLowerCase().includes(word.toLowerCase())) return 'words';
  const allowed = new Set([...numbers(facts), ...numbers(question)]);
  return numbers(t).every((n) => allowed.has(n)) ? null : 'number';
}
