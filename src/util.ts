import { spawnSync, type SpawnSyncOptions } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The kit's root: the folder holding package.json, templates/ and dist/. */
export const KIT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
export const KIT_VERSION: string = JSON.parse(readFileSync(join(KIT_DIR, 'package.json'), 'utf8')).version;

export class KitError extends Error {}

/** A typed path with ~ expanded (the shell does it for arguments, not for answers). */
export const untilde = (path: string): string => path.replace(/^~(?=\/|$)/, homedir());
/** A path with the home folder shown as ~. */
export const homeAs = (path: string): string => (path.startsWith(homedir()) ? `~${path.slice(homedir().length)}` : path);

/** Today, as YYYY-MM-DD, for the .agent/ logs. */
export const today = (): string => new Date().toISOString().slice(0, 10);

/** .agent/BRIEF.md with the owner's brief, word for word. */
export const briefFile = (brief: string): string =>
  `# Brief\n\n<!-- The owner's brief, word for word. Received ${today()}. -->\n\n${brief}`;

/** Stops the run with a message for the user (no stack trace). */
export function fail(message: string): never {
  throw new KitError(message);
}

/**
 * Runs a command, streaming its output (or, with stdio 'pipe', keeping it for the error).
 * Fails the run if it exits non-zero.
 */
export function run(cmd: string, args: string[], options: SpawnSyncOptions = {}): void {
  const result = spawnSync(cmd, args, { stdio: 'inherit', ...options });
  if (result.error) fail(`${cmd} couldn't start: ${result.error.message}`);
  const said = result.stderr ? String(result.stderr).trim() : '';
  if (result.status !== 0) fail(`${cmd} ${args.join(' ')} failed (exit ${result.status})${said && `:\n${said}`}`);
}

/** Runs a command quietly and returns its stdout, or null if it failed or isn't installed. */
export function output(cmd: string, args: string[], cwd?: string): string | null {
  const result = spawnSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return result.status === 0 ? String(result.stdout).trim() : null;
}
