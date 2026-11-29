#!/usr/bin/env node

// src/adopt.ts
import { appendFileSync, chmodSync, cpSync, existsSync as existsSync2, mkdirSync, readdirSync as readdirSync2, readFileSync as readFileSync4, realpathSync, writeFileSync } from "node:fs";
import { basename as basename2, dirname as dirname2, join as join3, relative, resolve as resolve2 } from "node:path";
import { parseArgs as parseArgs2 } from "node:util";

// src/checks.ts
import { existsSync, readdirSync, readFileSync as readFileSync3 } from "node:fs";
import { join as join2 } from "node:path";

// src/options.ts
import { readFileSync as readFileSync2 } from "node:fs";
import { homedir } from "node:os";
import { basename, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";

// src/util.ts
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
var KIT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
var KIT_VERSION = JSON.parse(readFileSync(join(KIT_DIR, "package.json"), "utf8")).version;
var E2E_CACHE = join("packages", "e2e", ".e2e", "cache");
var KitError = class extends Error {
};
var today = () => (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
var briefFile = (brief) => `# Brief

<!-- The owner's brief, word for word. Received ${today()}. -->

${brief}`;
function fail(message) {
  throw new KitError(message);
}
function warn(message) {
  console.error(`agent-kit: warning: ${message}`);
}
function step(message) {
  console.log(`==> ${message}`);
}
function run(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, { stdio: "inherit", ...options });
  if (result.error) fail(`${cmd} couldn't start: ${result.error.message}`);
  if (result.status !== 0) fail(`${cmd} ${args.join(" ")} failed (exit ${result.status})`);
}
function output(cmd, args, cwd) {
  const result = spawnSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return result.status === 0 ? String(result.stdout).trim() : null;
}

// src/options.ts
var USAGE = `agent-kit [dir] [options]
agent-kit adopt [dir] [options]   (an existing repo: agent-kit adopt --help)

Creates a project in IRFANCODER's stack, ready for an agent team.

  --name <name>            Project name in kebab-case (defaults to the folder name)
  --title <title>          Display name (defaults to the name in Title Case)
  --variant <variant>      node-postgres (default), node-sqlite or hono-cloudflare
  --db <db>                hono-cloudflare only: hyperdrive (default) or d1
  --ui <library>           Headless components: base-ui (default, stable) or ui-sdk (beta)
  --brief-file <path|->    The owner's brief, word for word, for .agent/BRIEF.md ("-": stdin)
  --reason <text>          Why this variant, logged in .agent/DECISIONS.md
  --github                 Create the private GitHub repo, push, and open the Planner's issue
  --owner <owner>          GitHub owner for --github (default: the signed-in gh user)
  --check                  Check the options and the machine, then stop
  -y, --yes                Don't ask: use the defaults for anything not given
  -h, --help               Show this

[dir] defaults to ./<name>. Anything not given is asked for, unless --yes is set or
nobody is at a terminal (an agent, CI). The last lines printed are PROJECT_DIR=,
PROJECT_REPO= and PROJECT_ISSUE=.`;
var VARIANT_LAYERS = {
  "node-postgres": { stack: "node", db: "postgres" },
  "node-sqlite": { stack: "node", db: "sqlite" },
  "hono-cloudflare": { stack: "hono-cloudflare", db: void 0 }
};
var VARIANTS = Object.keys(VARIANT_LAYERS);
var UIS = ["base-ui", "ui-sdk"];
var NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
function titleFromName(name) {
  return name.replace(/(^|-)([a-z0-9])/g, (_, dash, c) => (dash ? " " : "") + c.toUpperCase());
}
function validate(o) {
  if (!NAME.test(o.name)) fail("--name must be kebab-case (for example budget-tracker)");
  if (o.name === "kitapp") fail("--name can't be the template placeholder 'kitapp'");
  if (o.name.length > 50) fail("--name must be 50 characters or fewer");
  if (/['"\\\n]/.test(o.title)) fail("--title can't contain quotes, backslashes or newlines");
  if (!VARIANTS.includes(o.variant)) fail(`--variant must be ${VARIANTS.join(", ")}`);
  if (o.variant !== "hono-cloudflare" && o.db) fail("--db only applies to --variant hono-cloudflare");
  if (o.variant === "hono-cloudflare") {
    o.db ??= "hyperdrive";
    if (o.db !== "hyperdrive" && o.db !== "d1") fail("--db must be hyperdrive or d1");
  }
  o.ui ??= UIS[0];
  if (!UIS.includes(o.ui)) fail(`--ui must be ${UIS.join(" or ")}`);
  if (o.brief !== void 0 && !o.brief.trim()) fail("the brief is empty");
  return o;
}
function usesPostgres(o) {
  return o.variant === "node-postgres" || o.db === "hyperdrive";
}
function describe(o) {
  return `${o.db ? `${o.variant} with ${o.db}` : o.variant}, ${o.ui}`;
}
function readBrief(path) {
  try {
    return readFileSync2(path === "-" ? 0 : path, "utf8");
  } catch {
    return fail(`can't read the brief from ${path === "-" ? "stdin" : path}`);
  }
}
async function getOptions(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      name: { type: "string" },
      title: { type: "string" },
      variant: { type: "string" },
      db: { type: "string" },
      ui: { type: "string" },
      "brief-file": { type: "string" },
      reason: { type: "string" },
      github: { type: "boolean", default: false },
      owner: { type: "string" },
      check: { type: "boolean", default: false },
      yes: { type: "boolean", short: "y", default: false },
      help: { type: "boolean", short: "h", default: false }
    }
  });
  if (values.help) {
    console.log(USAGE);
    return null;
  }
  if (positionals.length > 1) fail("only one [dir] is allowed");
  const briefFile2 = values["brief-file"];
  const interactive = !values.yes && briefFile2 !== "-" && process.stdin.isTTY && process.stdout.isTTY;
  let dirArg = positionals[0];
  let name = values.name ?? (dirArg ? basename(resolve(dirArg)) : void 0);
  let title = values.title;
  let variant = values.variant;
  let db = values.db;
  let ui = values.ui;
  let brief = briefFile2 ? readBrief(briefFile2) : void 0;
  let github = values.github;
  if (interactive) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const ask = async (question, fallback) => (await rl.question(fallback ? `${question} (${fallback}) ` : `${question} `)).trim() || fallback || "";
    try {
      name ??= await ask("Project name, kebab-case:");
      title ??= await ask("Display name:", titleFromName(name));
      variant ??= await ask(`Variant, ${VARIANTS.join(", ")}:`, VARIANTS[0]);
      if (variant === "hono-cloudflare") db ??= await ask("Database, hyperdrive or d1:", "hyperdrive");
      ui ??= await ask("Components, base-ui (stable) or ui-sdk (beta):", UIS[0]);
      dirArg ??= await ask("Folder:", `./${name}`);
      if (!briefFile2) {
        const path = await ask("Path to the owner's brief (blank to add it later):");
        if (path) brief = readBrief(path);
      }
      github ||= /^y/i.test(await ask("Create the private GitHub repo and push? y/N", "N"));
    } finally {
      rl.close();
    }
  }
  if (!name) fail("pass a [dir] or --name");
  return validate({
    // The shell expands ~ in arguments; a typed answer needs it done here.
    dir: resolve((dirArg ?? `./${name}`).replace(/^~(?=\/|$)/, homedir())),
    name,
    title: title || titleFromName(name),
    variant: variant ?? VARIANTS[0],
    db,
    ui: ui || void 0,
    brief,
    reason: values.reason,
    github,
    owner: values.owner,
    check: values.check
  });
}

// src/checks.ts
function layers(o) {
  const { stack, db = o.db } = VARIANT_LAYERS[o.variant];
  return [
    // The agent team's files, which `agent-kit adopt` also brings to an existing repo.
    join2(KIT_DIR, "templates/agent"),
    join2(KIT_DIR, "templates/shared"),
    join2(KIT_DIR, "templates", stack, "base"),
    ...db ? [join2(KIT_DIR, "templates", stack, `db-${db}`)] : [],
    // Files every Postgres variant shares, whichever stack it's on.
    ...usesPostgres(o) ? [join2(KIT_DIR, "templates/postgres")] : [],
    join2(KIT_DIR, "templates/ui", o.ui ?? "")
  ];
}
function majorMinor(version) {
  const [, major = "0", minor = "0"] = /(\d+)(?:\.(\d+))?/.exec(version) ?? [];
  return [Number(major), Number(minor)];
}
var templatePackage = () => JSON.parse(readFileSync3(join2(KIT_DIR, "templates/shared/package.json"), "utf8"));
function checkNode() {
  if (output("git", ["--version"]) === null) fail("git is not installed");
  const { engines } = templatePackage();
  const [needMajor, needMinor] = majorMinor(engines.node);
  const [major, minor] = majorMinor(process.versions.node);
  if (major < needMajor || major === needMajor && minor < needMinor)
    fail(`Node.js ${engines.node} is needed (found ${process.version})`);
}
function checkMachine(o) {
  if (existsSync(o.dir)) fail(`${o.dir} already exists`);
  checkNode();
  const pkg = templatePackage();
  const pnpm = output("pnpm", ["--version"]) ?? fail("pnpm is not installed");
  const [pnpmMajor] = majorMinor(pkg.packageManager);
  if (majorMinor(pnpm)[0] !== pnpmMajor) fail(`pnpm ${pnpmMajor} is needed (found ${pnpm})`);
  if (o.github && usesPostgres(o)) {
    const url = new URL(process.env.DATABASE_URL ?? "postgres://127.0.0.1:5432");
    const port = url.port || "5432";
    const probe = `require('net').connect(${port}, ${JSON.stringify(url.hostname)}).on('connect', () => process.exit(0)).on('error', () => process.exit(1)).setTimeout(3000, () => process.exit(1))`;
    if (output(process.execPath, ["-e", probe]) === null)
      fail(`no Postgres answers at ${url.hostname}:${port} (homenix's shared server, or DATABASE_URL), and the first push runs e2e against it`);
  }
  if (o.github) {
    o.owner ??= output("gh", ["api", "user", "-q", ".login"]) ?? fail("gh isn't installed or signed in (gh auth login)");
    if (output("gh", ["repo", "view", `${o.owner}/${o.name}`]) !== null) fail(`github.com/${o.owner}/${o.name} already exists`);
    if (!readdirSync(join2(KIT_DIR, "templates/shared", E2E_CACHE)).some((f) => f.endsWith(".json")))
      fail("agent-kit's e2e replay cache is missing, so the first push would fail (re-record it: pnpm record-cache)");
  }
  if (!/"loggedIn":\s*true/.test(output("claude", ["auth", "status"]) ?? ""))
    warn("Claude Code isn't signed in; the Builder can't record e2e steps until you run `claude` and sign in");
}

// src/github.ts
var PLAN_ISSUE = `Read \`AGENTS.md\`, then plan the project from \`.agent/BRIEF.md\`: \`GOAL.md\`, \`SPEC.md\` and \`feature_list.json\`.

Then open the issues the team works from, each labelled \`ready\` once nothing it depends on is still open: the design ticket first (its steps: "Setting the look" in \`.agent/DESIGN.md\`), then one per feature. For a question only the owner can answer, comment here with your recommendation and add \`needs-decision\`.`;
function ensureLabels(slug) {
  for (const [label, color, description] of [
    ["ready", "0e8a16", "Can be picked up now"],
    ["needs-decision", "d93f0b", "Waiting on the owner"]
  ]) {
    run("gh", ["label", "create", label, "--repo", slug, "--color", color, "--description", description, "--force"], {
      stdio: "ignore"
    });
  }
}
function publish(o) {
  const here = { cwd: o.dir };
  step("Installing the e2e browser for the pre-push hook (cached per machine)");
  run("pnpm", ["--dir", "packages/e2e", "exec", "e2e-web", "install", "chromium"], { ...here, stdio: ["ignore", "ignore", "inherit"] });
  const slug = `${o.owner}/${o.name}`;
  step(`Creating github.com/${slug}`);
  run("gh", ["repo", "create", slug, "--private", "--source", ".", "--remote", "origin", "--push"], here);
  ensureLabels(slug);
  const repo = `https://github.com/${slug}`;
  const issue = output("gh", ["issue", "create", "--repo", slug, "--label", "ready", "--title", "Plan the project from the brief", "--body", PLAN_ISSUE]) ?? fail(`the repo was created (${repo}) but the Planner's issue wasn't`);
  return { repo, issue };
}

// src/adopt.ts
var USAGE2 = `agent-kit adopt [dir] [options]

Brings an existing git repo into the agent-kit layout, so an agent team (crew) can work
on it. It adds what's missing and never overwrites a file: .agent/, scripts/env.ts,
scripts/check-agent-state.ts, the agent rules in AGENTS.md, and the .agent/ check in the
repo's pre-commit hook (lefthook or husky). What it can't work out (the dev command, the
health URL, a hook to put the check in) becomes the first feature, F-000, for the team.
It commits on the branch agent-kit/adopt, never on the default branch.

  --title <title>          Display name (defaults to the folder name in Title Case)
  --brief-file <path|->    The owner's brief, word for word, for .agent/BRIEF.md ("-": stdin)
  --pr                     Push the branch and open a pull request (needs gh)
  -h, --help               Show this

[dir] defaults to the current folder. Run it again to pick up where it stopped. The last
lines printed are PROJECT_DIR= and PROJECT_PR=.`;
var BRANCH = "agent-kit/adopt";
var CHECK = "node scripts/check-agent-state.ts";
var HAS_CHECK = /check-agent-state|check:agent/;
var MARKER = "<!-- agent-kit:begin";
var SCAFFOLDED = "Scaffolded by agent-kit";
var AGENT_LAYER = join3(KIT_DIR, "templates/agent");
var ADOPT_LAYER = join3(KIT_DIR, "templates/adopt");
var git = (dir, ...args) => output("git", ["-C", dir, ...args]);
var read = (a, path) => readFileSync4(join3(a.dir, path), "utf8");
function add(a, path, content) {
  const target = join3(a.dir, path);
  if (existsSync2(target)) return false;
  mkdirSync(dirname2(target), { recursive: true });
  if (typeof content === "string") writeFileSync(target, content);
  else cpSync(content.from, target);
  if (path.endsWith(".sh")) chmodSync(target, 493);
  a.changed.add(path);
  return true;
}
function append(a, path, text) {
  const target = join3(a.dir, path);
  const before = existsSync2(target) ? readFileSync4(target, "utf8") : "";
  appendFileSync(target, `${before && !before.endsWith("\n") ? "\n" : ""}${text}`);
  a.changed.add(path);
}
function filesIn(layer) {
  return readdirSync2(layer, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => relative(layer, join3(entry.parentPath, entry.name)));
}
function projectJson(dir) {
  const pkgPath = join3(dir, "package.json");
  if (!existsSync2(pkgPath)) return { install: "", dev: "", health: "" };
  const [, pm, install] = [
    ["pnpm-lock.yaml", "pnpm", "pnpm install --frozen-lockfile"],
    ["yarn.lock", "yarn", "yarn install --immutable"],
    ["bun.lock", "bun", "bun install --frozen-lockfile"],
    ["bun.lockb", "bun", "bun install --frozen-lockfile"],
    ["package-lock.json", "npm", "npm ci"]
  ].find(([file]) => existsSync2(join3(dir, file))) ?? ["", "npm", "npm install"];
  let scripts = {};
  try {
    scripts = JSON.parse(readFileSync4(pkgPath, "utf8")).scripts ?? {};
  } catch {
    warn("package.json isn't valid JSON; leaving the dev command to F-000");
  }
  return { install, dev: scripts.dev ? `${pm} run dev` : "", health: "" };
}
function wireHook(a) {
  const lefthook = ["lefthook.yml", ".lefthook.yml", "lefthook.yaml", ".lefthook.yaml"].find((f) => existsSync2(join3(a.dir, f)));
  const husky = existsSync2(join3(a.dir, ".husky/pre-commit")) ? ".husky/pre-commit" : void 0;
  if ([lefthook, husky].some((file) => file && HAS_CHECK.test(read(a, file)))) return true;
  if (lefthook) {
    const lines = read(a, lefthook).split("\n");
    const start = lines.findIndex((l) => /^pre-commit:\s*$/.test(l));
    if (start === -1) {
      append(a, lefthook, `
pre-commit:
  commands:
    agent-state:
      run: ${CHECK}
`);
      return true;
    }
    const end = lines.findIndex((l, i) => i > start && /^\S/.test(l));
    const block = lines.slice(start + 1, end === -1 ? void 0 : end);
    const at = block.findIndex((l) => /^\s+commands:\s*$/.test(l));
    if (at === -1) return false;
    const outer = /^\s*/.exec(block[at])[0];
    const next = block.slice(at + 1).find((l) => l.trim() && !l.trim().startsWith("#"));
    const inner = next ? /^\s*/.exec(next)[0] : `${outer}  `;
    const indent = inner.slice(outer.length) || "  ";
    lines.splice(start + 1 + at + 1, 0, `${inner}agent-state:`, `${inner}${indent}run: ${CHECK}`);
    writeFileSync(join3(a.dir, lefthook), lines.join("\n"));
    a.changed.add(lefthook);
    return true;
  }
  if (husky) {
    append(a, husky, `${CHECK}
`);
    return true;
  }
  return false;
}
function f000(todo) {
  return {
    id: "F-000",
    category: "setup",
    description: "Finish adopting the agent-kit layout, so the team can boot, check and work on this repo",
    steps: [
      ...todo,
      "./.agent/init.sh starts the app from a fresh clone, and again in a git worktree at the same time, with its own ports (and database)",
      "AGENTS.md describes this repo's layout, commands and conventions, and SECURITY_CHECKLIST.md fits its stack",
      "Every check the repo has (format, lint, types, tests) runs in its git hooks, so a passing hook means a mergeable change"
    ],
    passes: false,
    attempts: 0,
    depends_on: [],
    parallel_ok: false,
    priority: 1,
    kind: "feature"
  };
}
function addFiles(a) {
  if (!existsSync2(join3(a.dir, "scripts"))) add(a, "scripts/package.json", '{ "type": "module" }\n');
  for (const layer of [AGENT_LAYER, ADOPT_LAYER])
    for (const path of filesIn(layer).filter((p) => p !== "AGENTS.section.md")) add(a, path, { from: join3(layer, path) });
  if (read(a, ".agent/init.sh").includes("project.json") && add(a, ".agent/project.json", `${JSON.stringify(projectJson(a.dir), null, 2)}
`))
    a.todo.push(
      "Fill in .agent/project.json: install, dev, and health (a URL that answers once the app is up), so ./.agent/init.sh can boot the app"
    );
  if (!existsSync2(join3(a.dir, ".env.example")))
    a.todo.push(
      "Add .env.example with every setting the app reads, each port as PORT or <NAME>_PORT and each Postgres database as a postgres:// URL, so scripts/env.ts gives every worktree its own"
    );
  else if (!/^(\w+_)?PORT=/m.test(read(a, ".env.example")))
    a.todo.push("Name the app's ports PORT or <NAME>_PORT in .env.example, so scripts/env.ts gives every worktree its own");
  const section = readFileSync4(join3(ADOPT_LAYER, "AGENTS.section.md"), "utf8");
  const agents = `# ${a.title}

Guide for people and agents working in this repo. Adopted into the agent-kit layout.

## Layout

<!-- F-000: what lives where. -->

## Commands

<!-- F-000: install, run, test, and run a hook by hand. -->

## Conventions

<!-- F-000: how this repo does things. -->

${section}`;
  if (!add(a, "AGENTS.md", agents) && ![MARKER, SCAFFOLDED].some((s) => read(a, "AGENTS.md").includes(s))) append(a, "AGENTS.md", `
${section}`);
  if (!add(a, "CLAUDE.md", "@AGENTS.md\n") && !read(a, "CLAUDE.md").includes("@AGENTS.md")) append(a, "CLAUDE.md", "\n@AGENTS.md\n");
  const ignored = existsSync2(join3(a.dir, ".gitignore")) ? read(a, ".gitignore").split("\n").map((l) => l.trim()) : [];
  const missing = [".env", ".agent/logs/"].filter((l) => !ignored.includes(l) && !ignored.includes(`/${l}`));
  if (missing.length) append(a, ".gitignore", `${missing.join("\n")}
`);
  if (!wireHook(a))
    a.todo.push(`Add a pre-commit hook (lefthook or husky) that runs ${CHECK} and the repo's own checks; agents never skip it`);
  add(a, ".agent/feature_list.json", `${JSON.stringify([f000(a.todo)], null, 2)}
`);
  if (a.brief !== void 0 && read(a, ".agent/BRIEF.md") === readFileSync4(join3(AGENT_LAYER, ".agent/BRIEF.md"), "utf8")) {
    writeFileSync(join3(a.dir, ".agent/BRIEF.md"), briefFile(a.brief));
    a.changed.add(".agent/BRIEF.md");
  }
  if (a.changed.size) {
    append(a, ".agent/DECISIONS.md", `${today()} \u2014 adopted the agent-kit layout (agent-kit ${KIT_VERSION}) \u2014 so an agent team can work on this repo
`);
    append(
      a,
      ".agent/PROGRESS.md",
      `${today()} | lead | adopt | adopted the agent-kit layout via agent-kit ${KIT_VERSION} | F-000 first, then the Planner: GOAL, SPEC and feature list
`
    );
  }
}
function prBody(a, added) {
  const list = (items) => items.map((i) => `- ${i}`).join("\n");
  return `Brings this repo into the agent-kit layout, so an agent team (crew) can work on it. Nothing that was here is overwritten.

## Added or changed
${list(added.map((p) => `\`${p}\``))}

## Left for the team, as F-000
${a.todo.length ? list(a.todo) : "- Nothing beyond the checks below"}

F-000 also checks that \`./.agent/init.sh\` boots the app in a fresh clone and a worktree, and that the repo's checks run in its hooks.

Once this is merged: \`crew start\` (crew asks for its token the first time), and the team does F-000 first.

Made by agent-kit ${KIT_VERSION} (\`agent-kit adopt\`).`;
}
function openPr(a, base, added) {
  output("gh", ["auth", "status"]) ?? fail("gh isn't installed or signed in (gh auth login)");
  const slug = output("gh", ["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"], a.dir) ?? fail(`${a.dir} has no GitHub repo for gh`);
  step(`Pushing ${BRANCH} and opening its pull request on ${slug}`);
  run("git", ["push", "-u", "origin", BRANCH], { cwd: a.dir });
  ensureLabels(slug);
  const open = output("gh", ["pr", "view", BRANCH, "--repo", slug, "--json", "url,state", "-q", 'select(.state == "OPEN") | .url']);
  if (open) return open;
  return output("gh", ["pr", "create", "--repo", slug, "--base", base, "--head", BRANCH, "--title", "chore: adopt the agent-kit layout", "--body", prBody(a, added)]) ?? fail(`${BRANCH} was pushed, but its pull request wasn't opened`);
}
async function adopt(argv) {
  const { values, positionals } = parseArgs2({
    args: argv,
    allowPositionals: true,
    options: {
      title: { type: "string" },
      "brief-file": { type: "string" },
      pr: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false }
    }
  });
  if (values.help) return void console.log(USAGE2);
  if (positionals.length > 1) fail("only one [dir] is allowed");
  const given = resolve2(positionals[0] ?? ".");
  if (!existsSync2(given)) fail(`${given} doesn't exist`);
  const dir = realpathSync(given);
  const top = git(dir, "rev-parse", "--show-toplevel") ?? fail(`${dir} isn't a git repo`);
  if (realpathSync(top) !== dir) fail(`${dir} isn't the top of its git repo (that's ${top})`);
  git(dir, "rev-parse", "--verify", "-q", "HEAD") ?? fail(`${dir} has no commits yet`);
  const current = git(dir, "branch", "--show-current");
  if (git(dir, "status", "--porcelain") && current !== BRANCH) fail(`${dir} has uncommitted changes; commit or stash them first`);
  checkNode();
  const title = values.title ?? titleFromName(basename2(dir).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""));
  if (title.includes("\n")) fail("--title can't contain newlines");
  const base = git(dir, "symbolic-ref", "--short", "refs/remotes/origin/HEAD")?.replace(/^origin\//, "");
  if (current !== BRANCH) {
    if (base && current !== base) warn(`${dir} is on ${current || "a detached HEAD"}, not ${base}; ${BRANCH} starts from here`);
    run("git", ["switch", "-q", ...git(dir, "rev-parse", "--verify", "-q", `refs/heads/${BRANCH}`) ? [] : ["-c"], BRANCH], { cwd: dir });
  }
  const a = { dir, title, brief: values["brief-file"] ? readBrief(values["brief-file"]) : void 0, changed: /* @__PURE__ */ new Set(), todo: [] };
  step(`Adopting ${dir} into the agent-kit layout, on ${BRANCH}`);
  addFiles(a);
  if (git(dir, "status", "--porcelain")) {
    run("git", ["add", "-A"], { cwd: dir });
    const staged = git(dir, "diff", "--cached", "--name-only")?.split("\n").filter(Boolean) ?? [];
    run("git", ["commit", "-q", "-m", `chore: adopt the agent-kit layout (agent-kit ${KIT_VERSION})`], { cwd: dir });
    for (const path of staged) console.log(`  + ${path}`);
  } else console.log("  nothing to add: the agent-kit layout is already here");
  const added = base && git(dir, "diff", "--name-only", `origin/${base}...HEAD`)?.split("\n").filter(Boolean) || [...a.changed];
  const pr = values.pr ? openPr(a, base ?? "main", added) : "";
  console.log(`
Done: ${dir}, on ${BRANCH}`);
  if (a.todo.length) console.log(`Left for the team, as F-000:
${a.todo.map((t) => `  - ${t}`).join("\n")}`);
  console.log(pr ? `Next: review and merge ${pr}, then crew start.` : `Next: review ${BRANCH}, merge it, then crew start.`);
  console.log(`
PROJECT_DIR=${dir}
PROJECT_PR=${pr}`);
}

// src/scaffold.ts
import {
  appendFileSync as appendFileSync2,
  chmodSync as chmodSync2,
  cpSync as cpSync2,
  mkdirSync as mkdirSync2,
  readdirSync as readdirSync3,
  readFileSync as readFileSync5,
  renameSync,
  writeFileSync as writeFileSync2
} from "node:fs";
import { basename as basename3, join as join4, relative as relative2, sep } from "node:path";
var SKIP = /* @__PURE__ */ new Set(["node_modules", ".turbo", "dist"]);
function addComponentLibrary(o) {
  const ui = JSON.parse(
    readFileSync5(join4(KIT_DIR, "templates/ui", o.ui ?? "", "ui.json"), "utf8")
  );
  const webPath = join4(o.dir, "apps/web/package.json");
  const web = JSON.parse(readFileSync5(webPath, "utf8"));
  for (const name of Object.keys(ui.catalog)) web.dependencies[name] = "catalog:";
  web.dependencies = Object.fromEntries(Object.entries(web.dependencies).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync2(webPath, `${JSON.stringify(web, null, 2)}
`);
  const workspacePath = join4(o.dir, "pnpm-workspace.yaml");
  const pins = Object.entries(ui.catalog).map(([name, version]) => `  '${name}': ${version}`);
  const workspace = readFileSync5(workspacePath, "utf8").replace(
    /^ {2}# component library: .*$/m,
    [`  # component library: ${o.ui}`, ...pins].join("\n")
  );
  writeFileSync2(workspacePath, workspace);
  if (ui.renovate.length) {
    const renovatePath = join4(o.dir, "renovate.json");
    const renovate = JSON.parse(readFileSync5(renovatePath, "utf8"));
    renovate.packageRules.push(...ui.renovate);
    writeFileSync2(renovatePath, `${JSON.stringify(renovate, null, 2)}
`);
  }
}
function copyTemplates(o) {
  mkdirSync2(o.dir, { recursive: true });
  for (const layer of layers(o)) {
    cpSync2(layer, o.dir, {
      recursive: true,
      filter: (src) => !SKIP.has(basename3(src)) && src !== join4(layer, "ui.json")
    });
  }
  const entries = readdirSync3(o.dir, { recursive: true, withFileTypes: true }).map((entry) => ({ path: join4(entry.parentPath, entry.name), isDir: entry.isDirectory() })).filter(({ path }) => !relative2(o.dir, path).startsWith(E2E_CACHE)).sort((a, b) => b.path.split(sep).length - a.path.split(sep).length);
  for (const { path, isDir } of entries) {
    const name = basename3(path);
    if (!isDir) {
      const buffer = readFileSync5(path);
      const text = buffer.includes(0) ? "" : buffer.toString("utf8");
      if (text.includes("kitapp") || text.includes("Kit App")) {
        writeFileSync2(path, text.replaceAll("Kit App", o.title).replaceAll("kitapp", o.name));
      }
      if (name.endsWith(".sh")) chmodSync2(path, 493);
    }
    const renamed = name === "_gitignore" ? ".gitignore" : name.replaceAll("kitapp", o.name);
    if (renamed !== name) renameSync(path, join4(path, "..", renamed));
  }
}
function recordBrief(o) {
  if (o.brief === void 0) return;
  const agent = join4(o.dir, ".agent");
  writeFileSync2(join4(agent, "BRIEF.md"), briefFile(o.brief));
  appendFileSync2(join4(agent, "DECISIONS.md"), `${today()} \u2014 stack: ${describe(o)} \u2014 ${o.reason ?? "the defaults"}
`);
  appendFileSync2(
    join4(agent, "PROGRESS.md"),
    `${today()} | lead | kickstart | scaffolded via agent-kit ${KIT_VERSION} with the brief | Planner: GOAL, SPEC and feature list
`
  );
}
function writeEnv(o) {
  const server = process.env.DATABASE_URL ? ["--server", process.env.DATABASE_URL] : [];
  run(process.execPath, ["scripts/env.ts", ...server], { cwd: o.dir, stdio: ["ignore", "ignore", "inherit"] });
}
function scaffold(o) {
  step(`Scaffolding ${o.name} (${describe(o)}) into ${o.dir}`);
  copyTemplates(o);
  addComponentLibrary(o);
  writeEnv(o);
  recordBrief(o);
  const here = { cwd: o.dir };
  run("git", ["init", "-q", "-b", "main"], here);
  run("pnpm", ["install"], here);
  run("pnpm", ["exec", "oxfmt"], { ...here, stdio: ["ignore", "ignore", "inherit"] });
  run("git", ["add", "-A"], here);
  run("git", ["commit", "-q", "-m", `chore: scaffold via agent-kit ${KIT_VERSION}`], here);
}

// src/index.ts
async function main() {
  const argv = process.argv.slice(2);
  if (argv[0] === "adopt") return adopt(argv.slice(1));
  const o = await getOptions(argv);
  if (!o) return;
  step("Checking the machine");
  checkMachine(o);
  if (o.check) return;
  scaffold(o);
  const { repo, issue } = o.github ? publish(o) : { repo: "", issue: "" };
  console.log(`
Done: ${o.dir} (${o.title})`);
  if (!o.github) console.log(`Next: cd ${o.dir} && ./.agent/init.sh, then read AGENTS.md.`);
  console.log(`
PROJECT_DIR=${o.dir}
PROJECT_REPO=${repo}
PROJECT_ISSUE=${issue}`);
}
main().catch((error) => {
  if (error instanceof Error && error.name === "AbortError") error = new KitError("cancelled");
  console.error(`agent-kit: ${error instanceof KitError ? error.message : String(error)}`);
  process.exit(1);
});
