// Checks the .agent/ coordination files: feature_list.json against
// feature_list.schema.json's rules, each feature's review state in .agent/state/<id>.json,
// STATUS against its allowed values, and that the append-only logs end in a newline
// (.agent/.gitattributes merges them line by line).
// Runs in the pre-commit hook: node scripts/check-agent-state.ts
// Plain Node, no dependencies, so it runs in any repo that adopted the agent-kit layout.
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const STATUSES = ['RUNNING', 'DONE', 'BLOCKED'];
const KINDS = ['feature', 'design-polish'];
const ID = /^F-\d{3,}$/;

const isText = (v: unknown) => typeof v === 'string' && v.length > 0;
const isCount = (v: unknown, min: number) => Number.isInteger(v) && (v as number) >= min;
const isBool = (v: unknown) => typeof v === 'boolean';

/** Mirrors .agent/feature_list.schema.json. Keep the two in step. Each field's check, and its message. */
const FIELDS: Record<string, [(v: unknown) => boolean, string]> = {
  id: [(v) => typeof v === 'string' && ID.test(v), 'must look like F-012'],
  category: [isText, 'must be a non-empty string'],
  description: [isText, 'must be a non-empty string'],
  steps: [(v) => Array.isArray(v) && v.length > 0 && v.every(isText), 'must be a non-empty list of non-empty strings'],
  depends_on: [(v) => Array.isArray(v) && v.every((d) => typeof d === 'string' && ID.test(d)), 'must be a list of ids like F-012'],
  parallel_ok: [isBool, 'must be true or false'],
  touches: [(v) => Array.isArray(v) && v.every(isText), 'must be a list of non-empty path prefixes'],
  priority: [(v) => isCount(v, 1), 'must be a whole number, 1 or more'],
  kind: [(v) => KINDS.includes(v as string), `must be ${KINDS.join(' or ')}`],
};

/** Fields an item may leave out. */
const OPTIONAL = new Set(['touches']);

/** .agent/state/<id>.json: a feature's review state. A feature with no file hasn't passed and has no attempts. */
const STATE: Record<string, [(v: unknown) => boolean, string]> = {
  passes: [isBool, 'must be true or false'],
  attempts: [(v) => isCount(v, 0), 'must be a whole number, 0 or more'],
};
/** feature_list.json fields from before .agent/state/, which agent-kit upgrade moves. */
const MOVED = Object.keys(STATE);

const problems: string[] = [];

/** Problems with an object's fields against a spec: "<where><sep><field>: <message>". */
function checkFields(obj: Record<string, unknown>, spec: typeof FIELDS, where: string, sep: string, unknown: (field: string) => string): string[] {
  return [
    ...Object.entries(spec).flatMap(([field, [ok, message]]) =>
      !(field in obj) ? (OPTIONAL.has(field) ? [] : [`${where}${sep}${field}: is missing`]) : ok(obj[field]) ? [] : [`${where}${sep}${field}: ${message}`],
    ),
    ...Object.keys(obj).filter((field) => !(field in spec)).map((field) => `${where}${sep}${field}: ${unknown(field)}`),
  ];
}

/** Problems with one item, as "feature_list.json <index>.<field>: <message>". */
function checkItem(f: unknown, i: number): string[] {
  if (typeof f !== 'object' || f === null || Array.isArray(f)) return [`feature_list.json ${i}: must be an object`];
  return checkFields(f as Record<string, unknown>, FIELDS, `feature_list.json ${i}`, '.', (field) =>
    MOVED.includes(field) ? 'lives in .agent/state/<id>.json now (run agent-kit upgrade)' : "isn't a known field",
  );
}

let features: unknown = [];
try {
  features = JSON.parse(readFileSync('.agent/feature_list.json', 'utf8'));
} catch (error) {
  problems.push(`feature_list.json: ${(error as Error).message}`);
}
if (!Array.isArray(features)) problems.push('feature_list.json: must be a list');
else {
  const itemProblems = features.flatMap(checkItem);
  problems.push(...itemProblems);
  if (!itemProblems.length) {
    const list = features as { id: string; depends_on: string[] }[];
    const ids = new Set<string>();
    for (const f of list) {
      if (ids.has(f.id)) problems.push(`feature_list.json: duplicate id ${f.id}`);
      ids.add(f.id);
    }
    for (const f of list)
      for (const dep of f.depends_on) if (!ids.has(dep)) problems.push(`feature_list.json: ${f.id} depends on unknown ${dep}`);
    problems.push(...checkState(ids));
  }
}

/** Problems with .agent/state/: one file per feature id, holding only its review state. */
function checkState(ids: Set<string>): string[] {
  if (!existsSync('.agent/state')) return [];
  return readdirSync('.agent/state').flatMap((file) => {
    const id = file.replace(/\.json$/, '');
    const where = `state/${file}`;
    if (!file.endsWith('.json') || !ID.test(id)) return [`${where}: must be named <id>.json, like F-012.json`];
    if (!ids.has(id)) return [`${where}: ${id} isn't in feature_list.json`];
    let state: unknown;
    try {
      state = JSON.parse(readFileSync(`.agent/state/${file}`, 'utf8'));
    } catch (error) {
      return [`${where}: ${(error as Error).message}`];
    }
    if (typeof state !== 'object' || state === null || Array.isArray(state)) return [`${where}: must be an object`];
    return checkFields(state as Record<string, unknown>, STATE, where, ' ', () => "isn't a known field");
  });
}

let status = '';
try {
  status = readFileSync('.agent/STATUS', 'utf8').trim();
} catch {
  // a missing STATUS is reported below
}
if (!STATUSES.includes(status)) problems.push(`STATUS must be one of ${STATUSES.join(', ')}`);

// Without a final newline, a union merge joins the last line of one side to the first of the other.
for (const log of ['PROGRESS.md', 'DECISIONS.md']) {
  const path = `.agent/${log}`;
  if (existsSync(path)) {
    const text = readFileSync(path, 'utf8');
    if (text && !text.endsWith('\n')) problems.push(`${log}: must end with a newline`);
  }
}

if (problems.length) {
  console.error(`.agent/ check failed:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  process.exit(1);
}
console.log('.agent/ files are valid');
