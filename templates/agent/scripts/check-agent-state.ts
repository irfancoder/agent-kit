// Checks the .agent/ coordination files: feature_list.json against
// feature_list.schema.json's rules, and STATUS against its allowed values.
// Runs in the pre-commit hook: node scripts/check-agent-state.ts
// Plain Node, no dependencies, so it runs in any repo that adopted the agent-kit layout.
import { readFileSync } from 'node:fs';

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
  passes: [isBool, 'must be true or false'],
  attempts: [(v) => isCount(v, 0), 'must be a whole number, 0 or more'],
  depends_on: [(v) => Array.isArray(v) && v.every((d) => typeof d === 'string' && ID.test(d)), 'must be a list of ids like F-012'],
  parallel_ok: [isBool, 'must be true or false'],
  priority: [(v) => isCount(v, 1), 'must be a whole number, 1 or more'],
  kind: [(v) => KINDS.includes(v as string), `must be ${KINDS.join(' or ')}`],
};

const problems: string[] = [];

/** Problems with one item, as "feature_list.json <index>.<field>: <message>". */
function checkItem(f: unknown, i: number): string[] {
  if (typeof f !== 'object' || f === null || Array.isArray(f)) return [`feature_list.json ${i}: must be an object`];
  const item = f as Record<string, unknown>;
  return [
    ...Object.entries(FIELDS).flatMap(([field, [ok, message]]) =>
      !(field in item) ? [`feature_list.json ${i}.${field}: is missing`] : ok(item[field]) ? [] : [`feature_list.json ${i}.${field}: ${message}`],
    ),
    ...Object.keys(item).filter((field) => !(field in FIELDS)).map((field) => `feature_list.json ${i}.${field}: isn't a known field`),
  ];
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
  }
}

let status = '';
try {
  status = readFileSync('.agent/STATUS', 'utf8').trim();
} catch {
  // a missing STATUS is reported below
}
if (!STATUSES.includes(status)) problems.push(`STATUS must be one of ${STATUSES.join(', ')}`);

if (problems.length) {
  console.error(`.agent/ check failed:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  process.exit(1);
}
console.log('.agent/ files are valid');
