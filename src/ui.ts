// The CLI's look, after agent-tools' lib.sh: a block-letter banner in a gradient, one
// accent colour, and ▸ ✓ ✗ ! marks. Colour and motion only on a terminal that has colour
// (Node's hasColors: NO_COLOR, FORCE_COLOR, TERM=dumb), so what an agent or CI reads
// stays plain text.
import { spawn } from 'node:child_process';
import { isAbsolute, relative } from 'node:path';
import type { WriteStream } from 'node:tty';
import { stripVTControlCharacters } from 'node:util';
import { fail, homeAs, KIT_VERSION } from './util.ts';

type Stream = NodeJS.WriteStream & Partial<WriteStream>;
const fancy = (stream: Stream) => Boolean(stream.isTTY && stream.hasColors?.());
const out = process.stdout;
const err = process.stderr;
/** Whether stdout gets colour and motion. */
const lively = fancy(out);

/** agent-kit's gradient (256 colours), lime to teal: one step per banner letter. */
const GRADIENT = [118, 82, 46, 47, 48, 42, 43, 37, 36];
const ACCENT = 48;

/** Text in an SGR colour, when the stream it's written to (stdout by default) has colour. */
const sgr = (code: string, text: string, stream: Stream = out) => (fancy(stream) ? `\x1b[${code}m${text}\x1b[0m` : text);
export const bold = (text: string) => sgr('1', text);
export const dim = (text: string, stream?: Stream) => sgr('2', text, stream);
export const accent = (text: string) => sgr(`1;38;5;${ACCENT}`, text);
export const green = (text: string) => sgr('1;32', text);
export const red = (text: string, stream?: Stream) => sgr('1;31', text, stream);

/** A path as it's shown: relative to here when it's below, else with the home folder as ~. */
export function tidy(path: string): string {
  const here = relative(process.cwd(), path);
  return here && !here.startsWith('..') && !isAbsolute(here) ? `./${here}` : homeAs(path);
}

/** The width a string takes on screen, without its colour codes. */
export const width = (text: string) => stripVTControlCharacters(text).length;

// "agent-kit" in block letters, two rows each.
const TOP: Record<string, string> = { a: '▄▀▄', g: '▄▀▀', e: '██▀', n: '█▄ █', t: '▀█▀', '-': '▄▄', k: '█▄▀', i: '█' };
const BOTTOM: Record<string, string> = { a: '█▀█', g: '▀▄█', e: '█▄▄', n: '█ ▀█', t: ' █ ', '-': '  ', k: '█ █', i: '█' };

/** The banner: the name in block letters, then the tagline and version. A plain line without colour. */
export function banner(tagline: string): void {
  if (!lively) return void console.log(`agent-kit v${KIT_VERSION}: ${tagline}\n`);
  const rows = [TOP, BOTTOM].map((glyphs) =>
    [...'agent-kit'].map((l, i) => sgr(`1;38;5;${GRADIENT[i % GRADIENT.length]}`, glyphs[l] ?? '')).join(' '),
  );
  console.log(`\n  ${rows[0]}\n  ${rows[1]}  ${dim(`${tagline} · v${KIT_VERSION}`)}\n`);
}

// Messages. Without a terminal they're plain lines an agent can read.
export const step = (message: string) => console.log(`${accent('▸')} ${message}`);
const ok = (message: string, note = '') => console.log(`${green('✓')} ${message}${note && `  ${dim(note)}`}`);
export const warn = (message: string) =>
  console.error(fancy(err) ? `${sgr('1;33', '!', err)} ${message}` : `agent-kit: warning: ${message}`);
/** The last word on a failed run, on stderr. */
export const error = (message: string) => console.error(fancy(err) ? `${red('✗', err)} ${message}` : `agent-kit: ${message}`);

/**
 * A rounded box around key/value rows (empty values left out), with an optional bold
 * title. Plain "key: value" lines without colour.
 */
export function box(rows: [string, string][], title?: string): void {
  const shown = rows.filter(([, value]) => value);
  if (!lively) {
    if (title) console.log(stripVTControlCharacters(title));
    for (const [key, value] of shown) console.log(`  ${key}: ${value}`);
    return;
  }
  const keyWidth = Math.max(...shown.map(([key]) => key.length));
  const lines = [...(title ? [title, ''] : []), ...shown.map(([key, value]) => `${dim(key.padEnd(keyWidth))}  ${value}`)];
  const inner = Math.max(...lines.map(width));
  console.log(dim(`╭${'─'.repeat(inner + 4)}╮`));
  for (const line of lines) console.log(`${dim('│')}  ${line}${' '.repeat(inner - width(line))}  ${dim('│')}`);
  console.log(dim(`╰${'─'.repeat(inner + 4)}╯`));
}

/** A run's ending: a ✓ box, then plain KEY=value lines last, for whoever ran it to read. */
export function done(title: string, rows: [string, string][], vars: Record<string, string>): void {
  console.log();
  box(rows, `${green('✓')} ${bold(title)}`);
  console.log(`\n${Object.entries(vars).map(([key, value]) => `${key}=${value}`).join('\n')}`);
}

const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const seconds = (since: number) => `${((Date.now() - since) / 1000).toFixed(1)}s`;

/**
 * Runs a long command under a label. On a terminal: a spinner with the command's latest
 * output line, then ✓ with the time taken, or ✗ with the end of its output. Without
 * one: the label as a step, and the command's output as it comes (or only its stderr,
 * with quiet), as an agent reads it.
 */
export async function task(label: string, cmd: string, args: string[], options: { cwd?: string; quiet?: boolean } = {}): Promise<void> {
  const started = Date.now();
  if (!lively) step(label);
  const child = spawn(cmd, args, {
    cwd: options.cwd,
    // Credentials can't be typed under a spinner: fail fast rather than wait on a hidden prompt.
    env: lively ? { ...process.env, GIT_TERMINAL_PROMPT: '0' } : process.env,
    stdio: lively ? ['ignore', 'pipe', 'pipe'] : ['ignore', options.quiet ? 'ignore' : 'inherit', 'inherit'],
  });

  let log = '';
  let latest = '';
  let timer: NodeJS.Timeout | undefined;
  if (lively) {
    const take = (chunk: Buffer) => {
      const text = chunk.toString();
      log += text;
      if (log.length > 128_000) log = log.slice(-64_000);
      const line = stripVTControlCharacters(text).split(/\r?\n|\r/).findLast((l) => l.trim());
      if (line) latest = line.trim();
    };
    child.stdout?.on('data', take);
    child.stderr?.on('data', take);
    const head = ` ${label}  `;
    let frame = 0;
    const draw = () => {
      const room = (out.columns || 80) - head.length - 2;
      const note = room > 10 ? (latest.length > room ? `${latest.slice(0, room - 1)}…` : latest) : '';
      out.write(`\r\x1b[K${accent(FRAMES[frame++ % FRAMES.length]!)}${head}${dim(note)}`);
    };
    draw();
    timer = setInterval(draw, 80);
  }

  const failed = (why: string) => fail(`${cmd} ${args.join(' ')} ${why}`);
  const code = await new Promise<number | null>((resolve, reject) => child.on('error', reject).on('close', resolve))
    .catch((e: Error) => failed(`couldn't start: ${e.message}`))
    .finally(() => {
      clearInterval(timer);
      if (lively) out.write('\r\x1b[K');
    });
  if (code === 0) return lively ? ok(label, seconds(started)) : undefined;
  if (lively) {
    console.log(`${red('✗')} ${label}  ${dim(seconds(started))}`);
    for (const line of log.trimEnd().split('\n').slice(-30)) console.error(dim(`  │ ${line}`, err));
  }
  failed(`failed (exit ${code})`);
}

/** A quick synchronous step under a label: the label while it runs, then ✓ or ✗. */
export function check<T>(label: string, work: () => T): T {
  if (!lively) {
    step(label);
    return work();
  }
  out.write(`${accent(FRAMES[0]!)} ${label}`);
  try {
    const result = work();
    out.write('\r\x1b[K');
    ok(label);
    return result;
  } catch (e) {
    out.write(`\r\x1b[K${red('✗')} ${label}\n`);
    throw e;
  }
}
