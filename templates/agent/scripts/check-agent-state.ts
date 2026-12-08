// Checks the .agent/ coordination files: feature_list.json against
// feature_list.schema.json's rules, each feature's review state in .agent/state/<id>.json,
// STATUS against its allowed values, that the append-only logs end in a newline
// (.agent/.gitattributes merges them line by line), and the product layer's shape
// (.agent/product/, written with the product-translate skill).
// Runs in the pre-commit hook: node scripts/check-agent-state.ts
// Plain Node, no dependencies, so it runs in any repo that adopted the agent-kit layout.
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const STATUSES = ['RUNNING', 'DONE', 'BLOCKED'];
const KINDS = ['feature', 'design-polish'];
const ID = /^F-\d{3,}$/;
/** A product feature's id: .agent/product/features/<id>.yaml. */
const PRODUCT_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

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
  product: [(v) => Array.isArray(v) && v.every((p) => typeof p === 'string' && PRODUCT_ID.test(p)), 'must be a list of product feature ids like order-preview'],
  priority: [(v) => isCount(v, 1), 'must be a whole number, 1 or more'],
  kind: [(v) => KINDS.includes(v as string), `must be ${KINDS.join(' or ')}`],
};

/** Fields an item may leave out. */
const OPTIONAL = new Set(['touches', 'product']);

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

/**
 * A top-level YAML key's value: its text, or a list (flow `[a, b]` or block `- a` lines).
 * Only what the product layer's files use; whether a file parses is the skill's own check.
 */
function yamlKey(text: string, key: string): string | string[] | undefined {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l.startsWith(`${key}:`));
  if (at < 0) return undefined;
  const value = (lines[at] ?? '').slice(key.length + 1).replace(/\s+#.*$/, '').trim();
  const items = (s: string) => s.split(',').map((i) => i.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
  if (value.startsWith('[')) return items(value.replace(/^\[|\]$/g, ''));
  if (value) return value;
  const block: string[] = [];
  for (const l of lines.slice(at + 1)) {
    const m = /^\s+- (.*)$/.exec(l);
    if (!m) break;
    block.push((m[1] ?? '').trim());
  }
  return block;
}

/** Words that belong to how it's built, not what it does: warned about, not failed (a business term can match). */
const JARGON = /\b(api|apis|endpoints?|components?|hooks?|functions?|class(es)?|tables?|columns?|quer(y|ies)|schemas?|props|state management|env|null|boolean|http|json)\b|\S+\.(tsx?|jsx?|php)\b|\bsrc\//i;
const MAINTENANCE = '# ---- maintenance fields';

/** .agent/product/: each feature file's id, required fields and references. Prints jargon as warnings. */
function checkProduct(): string[] {
  const dir = '.agent/product';
  if (!existsSync(`${dir}/features`)) return [];
  const out: string[] = [];
  const roles = existsSync(`${dir}/roles.yaml`)
    ? new Set([...readFileSync(`${dir}/roles.yaml`, 'utf8').matchAll(/^\s*-?\s*id:\s*['"]?([\w-]+)/gm)].map((m) => m[1] ?? ''))
    : new Set<string>();
  const files = readdirSync(`${dir}/features`).filter((f) => f !== '.gitkeep');
  const ids = new Set(files.map((f) => f.replace(/\.yaml$/, '')));
  for (const file of files) {
    const where = `product/features/${file}`;
    const id = file.replace(/\.yaml$/, '');
    if (!file.endsWith('.yaml') || !PRODUCT_ID.test(id)) {
      out.push(`${where}: must be named <id>.yaml, like order-preview.yaml`);
      continue;
    }
    const text = readFileSync(`${dir}/features/${file}`, 'utf8');
    if (yamlKey(text, 'id') !== id) out.push(`${where}: id must be ${id}, the file's name`);
    for (const key of ['name', 'summary', 'verified']) if (yamlKey(text, key) === undefined) out.push(`${where}: ${key} is missing`);
    const verified = yamlKey(text, 'verified');
    if (verified !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(verified))) out.push(`${where}: verified must be a date, like 2026-12-08`);
    const status = yamlKey(text, 'status');
    if (status !== undefined && status !== 'removed') out.push(`${where}: status is only ever removed (leave it out for a live feature)`);
    if (status === 'removed' && yamlKey(text, 'removed') === undefined) out.push(`${where}: a removed feature needs its removed date`);
    const list = (key: string) => {
      const v = yamlKey(text, key);
      return Array.isArray(v) ? v : [];
    };
    for (const r of list('roles')) if (!roles.has(r)) out.push(`${where}: role ${r} isn't in roles.yaml`);
    for (const d of list('depends_on')) if (!ids.has(d)) out.push(`${where}: depends on unknown feature ${d}`);
    (text.split(MAINTENANCE)[0] ?? '')
      .split('\n')
      .forEach((line, i) => {
        const hit = JARGON.exec(line.replace(/\s+#.*$/, ''));
        if (hit) console.warn(`warning: ${where}:${i + 1}: "${hit[0]}" reads as implementation; describe the behaviour (product-translate's writing rules)`);
      });
  }
  return out;
}

problems.push(...checkProduct());

if (problems.length) {
  console.error(`.agent/ check failed:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  process.exit(1);
}
console.log('.agent/ files are valid');
