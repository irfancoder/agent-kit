// The questions agent-kit asks at a terminal: text, a single choice (radio), several
// (checkboxes) and yes/no. Each one collapses to a "✓ question  answer" line once
// answered. Only used when stdin and stdout are terminals.
import { readdirSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { emitKeypressEvents } from 'node:readline';
import { createInterface } from 'node:readline/promises';
import { accent, bold, dim, green, red, width } from './ui.ts';
import { untilde } from './util.ts';

export interface Choice<T extends string> {
  value: T;
  label?: string;
  hint?: string;
}

interface Key {
  name?: string;
  sequence?: string;
  ctrl?: boolean;
}

const out = process.stdout;
const HIDE = '\x1b[?25l';
const SHOW = '\x1b[?25h';
// The cursor comes back however the run ends.
process.on('exit', () => out.isTTY && out.write(SHOW));

/** Rows a frame takes on screen, wrapped lines included. */
function rows(frame: string): number {
  const columns = out.columns || 80;
  return frame.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(width(line) / columns)), 0);
}

/** Moves to the top of what was drawn (the cursor on its last row) and clears it. */
const erase = (drawn: number) => out.write(`\r${drawn > 1 ? `\x1b[${drawn - 1}A` : ''}\x1b[J`);

/** Ctrl+C or Ctrl+D: the run ends with 'cancelled', as it does at a text question. */
function cancelled(): Error {
  const e = new Error('cancelled');
  e.name = 'AbortError';
  return e;
}

const isEnter = (key: Key) => key.name === 'return' || key.name === 'enter';
const labelOf = <T extends string>(choices: Choice<T>[], value: T) => choices.find((c) => c.value === value)?.label ?? value;

const answered = (question: string, answer: string) => out.write(`${green('✓')} ${question}  ${dim(answer)}\n`);
const header = (question: string) => `${accent('?')} ${bold(question)}`;

/**
 * Draws a question that's answered with keys (arrows, space, enter), redrawing after each,
 * until a key returns its answer.
 */
function keyed<T>(question: string, draw: () => string, onKey: (key: Key) => T | undefined, shown: (answer: T) => string): Promise<T> {
  emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  let drawn = 0;
  const render = () => {
    if (drawn) erase(drawn);
    const frame = draw();
    out.write(frame);
    drawn = rows(frame);
  };
  out.write(HIDE);
  render();
  return new Promise((resolve, reject) => {
    const finish = (then: () => void) => {
      process.stdin.off('keypress', listener);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      erase(drawn);
      out.write(SHOW);
      then();
    };
    const listener = (_: string, key: Key = {}) => {
      if (key.ctrl && (key.name === 'c' || key.name === 'd')) return finish(() => reject(cancelled()));
      const answer = onKey(key);
      if (answer === undefined) return render();
      finish(() => {
        answered(question, shown(answer));
        resolve(answer);
      });
    };
    process.stdin.on('keypress', listener);
  });
}

/** Up, down, j, k, home and end move the cursor round a list; a number jumps to its row. */
function move(key: Key, cursor: number, count: number): number {
  if (key.name === 'up' || key.name === 'k') return (cursor - 1 + count) % count;
  if (key.name === 'down' || key.name === 'j' || key.name === 'tab') return (cursor + 1) % count;
  if (key.name === 'home') return 0;
  if (key.name === 'end') return count - 1;
  const n = Number(key.sequence);
  return Number.isInteger(n) && n >= 1 && n <= count ? n - 1 : cursor;
}

function list<T extends string>(choices: Choice<T>[], cursor: number, mark: (choice: Choice<T>, i: number) => string): string {
  const labelWidth = Math.max(...choices.map((c) => labelOf(choices, c.value).length));
  return choices
    .map((c, i) => {
      const here = i === cursor;
      const label = labelOf(choices, c.value).padEnd(labelWidth);
      return `${here ? accent('❯') : ' '} ${mark(c, i)} ${here ? bold(label) : label}${c.hint ? `  ${dim(c.hint)}` : ''}`;
    })
    .map((line) => `  ${line}`)
    .join('\n');
}

/** One of several choices (radio buttons). */
export function select<T extends string>(question: string, choices: Choice<T>[], initial: T = choices[0]!.value): Promise<T> {
  let cursor = Math.max(0, choices.findIndex((c) => c.value === initial));
  return keyed(
    question,
    () => `${header(question)}\n${list(choices, cursor, (_, i) => (i === cursor ? accent('●') : dim('○')))}\n  ${dim('↑↓ move · enter select')}`,
    (key) => {
      if (isEnter(key) || key.name === 'space') return choices[cursor]!.value;
      cursor = move(key, cursor, choices.length);
      return undefined;
    },
    (value) => labelOf(choices, value),
  );
}

/** Any number of choices (checkboxes). Those in `checked` start ticked. */
export function multiselect<T extends string>(question: string, choices: Choice<T>[], checked: T[] = []): Promise<T[]> {
  let cursor = 0;
  const on = new Set(checked);
  return keyed(
    question,
    () =>
      `${header(question)}\n${list(choices, cursor, (c) => (on.has(c.value) ? accent('◼') : dim('◻')))}\n  ${dim('↑↓ move · space tick · a all · enter confirm')}`,
    (key) => {
      if (isEnter(key)) return choices.map((c) => c.value).filter((v) => on.has(v));
      const value = choices[cursor]!.value;
      if (key.name === 'space') on.has(value) ? on.delete(value) : on.add(value);
      else if (key.name === 'a') on.size === choices.length ? on.clear() : choices.forEach((c) => on.add(c.value));
      else cursor = move(key, cursor, choices.length);
      return undefined;
    },
    (values) => values.map((v) => labelOf(choices, v)).join(', ') || 'none',
  );
}

/** Yes or no: left and right (or y and n) to choose, enter to answer. */
export function confirm(question: string, initial = true): Promise<boolean> {
  let yes = initial;
  const option = (label: string, picked: boolean) => (picked ? `${accent('●')} ${bold(label)}` : `${dim('○')} ${dim(label)}`);
  return keyed(
    question,
    () => `${header(question)}  ${option('Yes', yes)} ${dim('/')} ${option('No', !yes)}`,
    (key) => {
      if (isEnter(key)) return yes;
      if (key.name === 'y') return true;
      if (key.name === 'n') return false;
      if (['left', 'right', 'tab', 'h', 'l', 'space'].includes(key.name ?? '')) yes = !yes;
      return undefined;
    },
    (answer) => (answer ? 'yes' : 'no'),
  );
}

/** Tab completion for a path: the entries of the folder typed so far that start with the rest. */
function completePath(line: string): [string[], string] {
  const typed = untilde(line);
  const folder = typed.endsWith('/') ? typed : dirname(typed);
  const start = typed.endsWith('/') ? '' : basename(typed);
  try {
    const prefix = line.slice(0, line.length - start.length);
    const hits = readdirSync(folder || '.', { withFileTypes: true })
      .filter((entry) => entry.name.startsWith(start) && (start.startsWith('.') || !entry.name.startsWith('.')))
      .map((entry) => `${prefix}${entry.name}${entry.isDirectory() ? '/' : ''}`);
    return [hits, line];
  } catch {
    return [[], line];
  }
}

/**
 * A line of text. Enter on a blank line takes `initial`. While `check` returns a problem,
 * it's shown under the question and the question asked again.
 */
export async function text(
  question: string,
  /** hint: what to type, shown when there's no initial answer. paths: tab completes paths. */
  options: { initial?: string; hint?: string; paths?: boolean; check?: (answer: string) => string | undefined } = {},
): Promise<string> {
  const { initial = '', hint, paths, check } = options;
  const shown = initial || hint;
  const prompt = `${header(question)}${shown ? ` ${dim(`(${shown})`)}` : ''} ${accent('›')} `;
  let problem = '';
  for (;;) {
    if (problem) out.write(`${problem}\n`);
    const rl = createInterface({ input: process.stdin, output: out, ...(paths && { completer: completePath }) });
    let typed: string;
    try {
      typed = await rl.question(prompt);
    } catch (e) {
      out.write('\n'); // Ctrl+C or Ctrl+D leaves the cursor after the question.
      throw e;
    } finally {
      rl.close();
    }
    // The question (and any problem above it) gives way to its answer, or to the next try.
    erase(rows(`${problem ? `${problem}\n` : ''}${prompt}${typed}`) + 1);
    const answer = typed.trim() || initial;
    const why = check?.(answer);
    if (!why) {
      answered(question, answer || 'none');
      return answer;
    }
    problem = `  ${red('✗')} ${why}`;
  }
}
