#!/usr/bin/env node

// src/adopt.ts
import { appendFileSync, chmodSync, cpSync, existsSync as existsSync3, mkdirSync, readdirSync as readdirSync2, readFileSync as readFileSync4, realpathSync, writeFileSync } from "node:fs";
import { basename as basename3, dirname as dirname3, join as join3, relative as relative2, resolve as resolve2 } from "node:path";
import { parseArgs as parseArgs2 } from "node:util";

// src/checks.ts
import { existsSync as existsSync2, readFileSync as readFileSync3 } from "node:fs";
import { join as join2 } from "node:path";

// src/options.ts
import { existsSync, readFileSync as readFileSync2 } from "node:fs";
import { basename as basename2, resolve } from "node:path";
import { parseArgs } from "node:util";

// src/prompts.ts
import { readdirSync } from "node:fs";
import { basename, dirname as dirname2 } from "node:path";
import { emitKeypressEvents } from "node:readline";
import { createInterface } from "node:readline/promises";

// src/ui.ts
import { spawn } from "node:child_process";
import { isAbsolute, relative } from "node:path";
import { stripVTControlCharacters } from "node:util";

// src/util.ts
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
var KIT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
var KIT_VERSION = JSON.parse(readFileSync(join(KIT_DIR, "package.json"), "utf8")).version;
var KitError = class extends Error {
};
var untilde = (path) => path.replace(/^~(?=\/|$)/, homedir());
var homeAs = (path) => path.startsWith(homedir()) ? `~${path.slice(homedir().length)}` : path;
var today = () => (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
var briefFile = (brief) => `# Brief

<!-- The owner's brief, word for word. Received ${today()}. -->

${brief}`;
function fail(message) {
  throw new KitError(message);
}
function run(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, { stdio: "inherit", ...options });
  if (result.error) fail(`${cmd} couldn't start: ${result.error.message}`);
  const said = result.stderr ? String(result.stderr).trim() : "";
  if (result.status !== 0) fail(`${cmd} ${args.join(" ")} failed (exit ${result.status})${said && `:
${said}`}`);
}
function output(cmd, args, cwd) {
  const result = spawnSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return result.status === 0 ? String(result.stdout).trim() : null;
}

// src/ui.ts
var fancy = (stream) => Boolean(stream.isTTY && stream.hasColors?.());
var out = process.stdout;
var err = process.stderr;
var lively = fancy(out);
var GRADIENT = [118, 82, 46, 47, 48, 42, 43, 37, 36];
var ACCENT = 48;
var sgr = (code, text2, stream = out) => fancy(stream) ? `\x1B[${code}m${text2}\x1B[0m` : text2;
var bold = (text2) => sgr("1", text2);
var dim = (text2, stream) => sgr("2", text2, stream);
var accent = (text2) => sgr(`1;38;5;${ACCENT}`, text2);
var green = (text2) => sgr("1;32", text2);
var red = (text2, stream) => sgr("1;31", text2, stream);
function tidy(path) {
  const here = relative(process.cwd(), path);
  return here && !here.startsWith("..") && !isAbsolute(here) ? `./${here}` : homeAs(path);
}
var width = (text2) => stripVTControlCharacters(text2).length;
var TOP = { a: "\u2584\u2580\u2584", g: "\u2584\u2580\u2580", e: "\u2588\u2588\u2580", n: "\u2588\u2584 \u2588", t: "\u2580\u2588\u2580", "-": "\u2584\u2584", k: "\u2588\u2584\u2580", i: "\u2588" };
var BOTTOM = { a: "\u2588\u2580\u2588", g: "\u2580\u2584\u2588", e: "\u2588\u2584\u2584", n: "\u2588 \u2580\u2588", t: " \u2588 ", "-": "  ", k: "\u2588 \u2588", i: "\u2588" };
function banner(tagline) {
  if (!lively) return void console.log(`agent-kit v${KIT_VERSION}: ${tagline}
`);
  const rows2 = [TOP, BOTTOM].map(
    (glyphs) => [..."agent-kit"].map((l, i) => sgr(`1;38;5;${GRADIENT[i % GRADIENT.length]}`, glyphs[l] ?? "")).join(" ")
  );
  console.log(`
  ${rows2[0]}
  ${rows2[1]}  ${dim(`${tagline} \xB7 v${KIT_VERSION}`)}
`);
}
var step = (message) => console.log(`${accent("\u25B8")} ${message}`);
var ok = (message, note = "") => console.log(`${green("\u2713")} ${message}${note && `  ${dim(note)}`}`);
var warn = (message) => console.error(fancy(err) ? `${sgr("1;33", "!", err)} ${message}` : `agent-kit: warning: ${message}`);
var error = (message) => console.error(fancy(err) ? `${red("\u2717", err)} ${message}` : `agent-kit: ${message}`);
function box(rows2, title) {
  const shown = rows2.filter(([, value]) => value);
  if (!lively) {
    if (title) console.log(stripVTControlCharacters(title));
    for (const [key, value] of shown) console.log(`  ${key}: ${value}`);
    return;
  }
  const keyWidth = Math.max(...shown.map(([key]) => key.length));
  const lines = [...title ? [title, ""] : [], ...shown.map(([key, value]) => `${dim(key.padEnd(keyWidth))}  ${value}`)];
  const inner = Math.max(...lines.map(width));
  console.log(dim(`\u256D${"\u2500".repeat(inner + 4)}\u256E`));
  for (const line of lines) console.log(`${dim("\u2502")}  ${line}${" ".repeat(inner - width(line))}  ${dim("\u2502")}`);
  console.log(dim(`\u2570${"\u2500".repeat(inner + 4)}\u256F`));
}
function done(title, rows2, vars) {
  console.log();
  box(rows2, `${green("\u2713")} ${bold(title)}`);
  console.log(`
${Object.entries(vars).map(([key, value]) => `${key}=${value}`).join("\n")}`);
}
var FRAMES = ["\u280B", "\u2819", "\u2839", "\u2838", "\u283C", "\u2834", "\u2826", "\u2827", "\u2807", "\u280F"];
var seconds = (since) => `${((Date.now() - since) / 1e3).toFixed(1)}s`;
async function task(label, cmd, args, options = {}) {
  const started = Date.now();
  if (!lively) step(label);
  const child = spawn(cmd, args, {
    cwd: options.cwd,
    // Credentials can't be typed under a spinner: fail fast rather than wait on a hidden prompt.
    env: lively ? { ...process.env, GIT_TERMINAL_PROMPT: "0" } : process.env,
    stdio: lively ? ["ignore", "pipe", "pipe"] : ["ignore", options.quiet ? "ignore" : "inherit", "inherit"]
  });
  let log = "";
  let latest = "";
  let timer;
  if (lively) {
    const take = (chunk) => {
      const text2 = chunk.toString();
      log += text2;
      if (log.length > 128e3) log = log.slice(-64e3);
      const line = stripVTControlCharacters(text2).split(/\r?\n|\r/).findLast((l) => l.trim());
      if (line) latest = line.trim();
    };
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);
    const head = ` ${label}  `;
    let frame = 0;
    const draw = () => {
      const room = (out.columns || 80) - head.length - 2;
      const note = room > 10 ? latest.length > room ? `${latest.slice(0, room - 1)}\u2026` : latest : "";
      out.write(`\r\x1B[K${accent(FRAMES[frame++ % FRAMES.length])}${head}${dim(note)}`);
    };
    draw();
    timer = setInterval(draw, 80);
  }
  const failed = (why) => fail(`${cmd} ${args.join(" ")} ${why}`);
  const code = await new Promise((resolve3, reject) => child.on("error", reject).on("close", resolve3)).catch((e) => failed(`couldn't start: ${e.message}`)).finally(() => {
    clearInterval(timer);
    if (lively) out.write("\r\x1B[K");
  });
  if (code === 0) return lively ? ok(label, seconds(started)) : void 0;
  if (lively) {
    console.log(`${red("\u2717")} ${label}  ${dim(seconds(started))}`);
    for (const line of log.trimEnd().split("\n").slice(-30)) console.error(dim(`  \u2502 ${line}`, err));
  }
  failed(`failed (exit ${code})`);
}
function check(label, work) {
  if (!lively) {
    step(label);
    return work();
  }
  out.write(`${accent(FRAMES[0])} ${label}`);
  try {
    const result = work();
    out.write("\r\x1B[K");
    ok(label);
    return result;
  } catch (e) {
    out.write(`\r\x1B[K${red("\u2717")} ${label}
`);
    throw e;
  }
}

// src/prompts.ts
var out2 = process.stdout;
var HIDE = "\x1B[?25l";
var SHOW = "\x1B[?25h";
process.on("exit", () => out2.isTTY && out2.write(SHOW));
function rows(frame) {
  const columns = out2.columns || 80;
  return frame.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(width(line) / columns)), 0);
}
var erase = (drawn) => out2.write(`\r${drawn > 1 ? `\x1B[${drawn - 1}A` : ""}\x1B[J`);
function cancelled() {
  const e = new Error("cancelled");
  e.name = "AbortError";
  return e;
}
var isEnter = (key) => key.name === "return" || key.name === "enter";
var labelOf = (choices, value) => choices.find((c) => c.value === value)?.label ?? value;
var answered = (question, answer) => out2.write(`${green("\u2713")} ${question}  ${dim(answer)}
`);
var header = (question) => `${accent("?")} ${bold(question)}`;
function keyed(question, draw, onKey, shown) {
  emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  let drawn = 0;
  const render = () => {
    if (drawn) erase(drawn);
    const frame = draw();
    out2.write(frame);
    drawn = rows(frame);
  };
  out2.write(HIDE);
  render();
  return new Promise((resolve3, reject) => {
    const finish = (then) => {
      process.stdin.off("keypress", listener);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      erase(drawn);
      out2.write(SHOW);
      then();
    };
    const listener = (_, key = {}) => {
      if (key.ctrl && (key.name === "c" || key.name === "d")) return finish(() => reject(cancelled()));
      const answer = onKey(key);
      if (answer === void 0) return render();
      finish(() => {
        answered(question, shown(answer));
        resolve3(answer);
      });
    };
    process.stdin.on("keypress", listener);
  });
}
function move(key, cursor, count) {
  if (key.name === "up" || key.name === "k") return (cursor - 1 + count) % count;
  if (key.name === "down" || key.name === "j" || key.name === "tab") return (cursor + 1) % count;
  if (key.name === "home") return 0;
  if (key.name === "end") return count - 1;
  const n = Number(key.sequence);
  return Number.isInteger(n) && n >= 1 && n <= count ? n - 1 : cursor;
}
function list(choices, cursor, mark) {
  const labelWidth = Math.max(...choices.map((c) => labelOf(choices, c.value).length));
  return choices.map((c, i) => {
    const here = i === cursor;
    const label = labelOf(choices, c.value).padEnd(labelWidth);
    return `${here ? accent("\u276F") : " "} ${mark(c, i)} ${here ? bold(label) : label}${c.hint ? `  ${dim(c.hint)}` : ""}`;
  }).map((line) => `  ${line}`).join("\n");
}
function select(question, choices, initial = choices[0].value) {
  let cursor = Math.max(0, choices.findIndex((c) => c.value === initial));
  return keyed(
    question,
    () => `${header(question)}
${list(choices, cursor, (_, i) => i === cursor ? accent("\u25CF") : dim("\u25CB"))}
  ${dim("\u2191\u2193 move \xB7 enter select")}`,
    (key) => {
      if (isEnter(key) || key.name === "space") return choices[cursor].value;
      cursor = move(key, cursor, choices.length);
      return void 0;
    },
    (value) => labelOf(choices, value)
  );
}
function multiselect(question, choices, checked = []) {
  let cursor = 0;
  const on = new Set(checked);
  return keyed(
    question,
    () => `${header(question)}
${list(choices, cursor, (c) => on.has(c.value) ? accent("\u25FC") : dim("\u25FB"))}
  ${dim("\u2191\u2193 move \xB7 space tick \xB7 a all \xB7 enter confirm")}`,
    (key) => {
      if (isEnter(key)) return choices.map((c) => c.value).filter((v) => on.has(v));
      const value = choices[cursor].value;
      if (key.name === "space") on.has(value) ? on.delete(value) : on.add(value);
      else if (key.name === "a") on.size === choices.length ? on.clear() : choices.forEach((c) => on.add(c.value));
      else cursor = move(key, cursor, choices.length);
      return void 0;
    },
    (values) => values.map((v) => labelOf(choices, v)).join(", ") || "none"
  );
}
function confirm(question, initial = true) {
  let yes = initial;
  const option = (label, picked) => picked ? `${accent("\u25CF")} ${bold(label)}` : `${dim("\u25CB")} ${dim(label)}`;
  return keyed(
    question,
    () => `${header(question)}  ${option("Yes", yes)} ${dim("/")} ${option("No", !yes)}`,
    (key) => {
      if (isEnter(key)) return yes;
      if (key.name === "y") return true;
      if (key.name === "n") return false;
      if (["left", "right", "tab", "h", "l", "space"].includes(key.name ?? "")) yes = !yes;
      return void 0;
    },
    (answer) => answer ? "yes" : "no"
  );
}
function completePath(line) {
  const typed = untilde(line);
  const folder = typed.endsWith("/") ? typed : dirname2(typed);
  const start = typed.endsWith("/") ? "" : basename(typed);
  try {
    const prefix = line.slice(0, line.length - start.length);
    const hits = readdirSync(folder || ".", { withFileTypes: true }).filter((entry) => entry.name.startsWith(start) && (start.startsWith(".") || !entry.name.startsWith("."))).map((entry) => `${prefix}${entry.name}${entry.isDirectory() ? "/" : ""}`);
    return [hits, line];
  } catch {
    return [[], line];
  }
}
async function text(question, options = {}) {
  const { initial = "", hint, paths, check: check2 } = options;
  const shown = initial || hint;
  const prompt = `${header(question)}${shown ? ` ${dim(`(${shown})`)}` : ""} ${accent("\u203A")} `;
  let problem = "";
  for (; ; ) {
    if (problem) out2.write(`${problem}
`);
    const rl = createInterface({ input: process.stdin, output: out2, ...paths && { completer: completePath } });
    let typed;
    try {
      typed = await rl.question(prompt);
    } catch (e) {
      out2.write("\n");
      throw e;
    } finally {
      rl.close();
    }
    erase(rows(`${problem ? `${problem}
` : ""}${prompt}${typed}`) + 1);
    const answer = typed.trim() || initial;
    const why = check2?.(answer);
    if (!why) {
      answered(question, answer || "none");
      return answer;
    }
    problem = `  ${red("\u2717")} ${why}`;
  }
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
var VARIANT_CHOICES = [
  { value: "node-postgres", hint: "Fastify on Node.js, Postgres on the shared server" },
  { value: "node-sqlite", hint: "Fastify on Node.js, SQLite in a file: nothing to run" },
  { value: "hono-cloudflare", hint: "Hono on Cloudflare Workers" }
];
var DB_CHOICES = [
  { value: "hyperdrive", hint: "Postgres through Hyperdrive" },
  { value: "d1", hint: "Cloudflare's SQLite" }
];
var UI_CHOICES = [
  { value: "base-ui", hint: "Base UI, stable" },
  { value: "ui-sdk", hint: "ui-sdk, beta and changing quickly" }
];
var EXTRA_CHOICES = [
  { value: "github", label: "GitHub repo", hint: "private, pushed, with the Planner's issue (needs gh)" },
  { value: "brief", label: "Owner's brief", hint: "add it now from a file, rather than later" }
];
var NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
function titleFromName(name) {
  return name.replace(/(^|-)([a-z0-9])/g, (_, dash, c) => (dash ? " " : "") + c.toUpperCase());
}
function nameProblem(name) {
  if (!NAME.test(name)) return "must be kebab-case (for example budget-tracker)";
  if (name === "kitapp") return "can't be the template placeholder 'kitapp'";
  if (name.length > 50) return "must be 50 characters or fewer";
  return void 0;
}
var titleProblem = (title) => /['"\\\n]/.test(title) ? "can't contain quotes, backslashes or newlines" : void 0;
function validate(o) {
  const name = nameProblem(o.name);
  if (name) fail(`--name ${name}`);
  const title = titleProblem(o.title);
  if (title) fail(`--title ${title}`);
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
var stack = (variant, db) => db ? `${variant} with ${db}` : variant;
function describe(o) {
  return `${stack(o.variant, o.db)}, ${o.ui}`;
}
function projectDir(dir) {
  return resolve(untilde(dir));
}
function briefProblem(path) {
  if (!path) return "the brief's path, or Ctrl+C to stop";
  try {
    return readFileSync2(projectDir(path), "utf8").trim() ? void 0 : "that file is empty";
  } catch {
    return `can't read ${path}`;
  }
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
  let name = values.name ?? (dirArg ? basename2(resolve(dirArg)) : void 0);
  let title = values.title;
  let variant = values.variant;
  let db = values.db;
  let ui = values.ui;
  let brief = briefFile2 ? readBrief(briefFile2) : void 0;
  let github = values.github;
  if (interactive) {
    let asked = false;
    const ask = (question) => {
      if (!asked) banner("Start a project, ready for an agent team");
      asked = true;
      return question();
    };
    name ??= await ask(() => text("Project name", { hint: "kebab-case, like budget-tracker", check: nameProblem }));
    title ??= await ask(() => text("Display name", { initial: titleFromName(name), check: titleProblem }));
    variant ??= await ask(() => select("Stack", VARIANT_CHOICES));
    if (variant === "hono-cloudflare") db ??= await ask(() => select("Database", DB_CHOICES));
    ui ??= await ask(() => select("Components", UI_CHOICES));
    dirArg ??= await ask(
      () => text("Folder", {
        initial: `./${name}`,
        paths: true,
        check: (dir) => existsSync(projectDir(dir)) ? `${tidy(projectDir(dir))} already exists` : void 0
      })
    );
    const extras = EXTRA_CHOICES.filter((c) => c.value === "github" ? !github : !briefFile2);
    const picked = extras.length ? await ask(() => multiselect("Extras", extras)) : [];
    github ||= picked.includes("github");
    if (picked.includes("brief")) {
      const path = await text("Path to the owner's brief", { check: briefProblem, paths: true });
      brief = readBrief(projectDir(path));
    }
    if (asked) {
      console.log();
      box(
        [
          ["name", name],
          ["title", title],
          ["stack", stack(variant, db)],
          ["components", ui],
          ["folder", tidy(projectDir(dirArg))],
          ["brief", brief === void 0 ? "later" : "added"],
          ["github", github ? "private repo, pushed, with the Planner's issue" : "no"]
        ],
        bold("Ready to create")
      );
      if (!await confirm("Create it?")) fail("cancelled");
      console.log();
    }
  }
  if (!name) fail("pass a [dir] or --name");
  return validate({
    dir: projectDir(dirArg ?? `./${name}`),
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
  const { stack: stack2, db = o.db } = VARIANT_LAYERS[o.variant];
  return [
    // The agent team's files, which `agent-kit adopt` also brings to an existing repo.
    join2(KIT_DIR, "templates/agent"),
    join2(KIT_DIR, "templates/shared"),
    join2(KIT_DIR, "templates", stack2, "base"),
    ...db ? [join2(KIT_DIR, "templates", stack2, `db-${db}`)] : [],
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
  if (existsSync2(o.dir)) fail(`${o.dir} already exists`);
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
  }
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
async function publish(o) {
  const here = { cwd: o.dir };
  await task("Installing the e2e browser for the pre-push hook (cached per machine)", "pnpm", ["--dir", "packages/e2e", "exec", "playwright", "install", "--only-shell", "chromium"], { ...here, quiet: true });
  const slug = `${o.owner}/${o.name}`;
  await task(`Creating github.com/${slug} and pushing, through the pre-push hook`, "gh", ["repo", "create", slug, "--private", "--source", ".", "--remote", "origin", "--push"], here);
  const repo = `https://github.com/${slug}`;
  const issue = check("Opening the Planner's issue", () => {
    ensureLabels(slug);
    return output("gh", ["issue", "create", "--repo", slug, "--label", "ready", "--title", "Plan the project from the brief", "--body", PLAN_ISSUE]) ?? fail(`the repo was created (${repo}) but the Planner's issue wasn't`);
  });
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
var UPGRADE_USAGE = `agent-kit upgrade [dir] [options]

Brings a project that an older agent-kit scaffolded or adopted up to this version's
.agent/ layout. It replaces agent-kit's own files (scripts/check-agent-state.ts,
.agent/feature_list.schema.json, .agent/.gitattributes, the product-translate skill), adds
the product layer's starting files (.agent/product/) and moves each feature's review
state (passes, attempts) out of feature_list.json into .agent/state/<id>.json. It commits
on the branch agent-kit/upgrade, never on the default branch.

  --pr                     Push the branch and open a pull request (needs gh)
  -h, --help               Show this

[dir] defaults to the current folder. Run it again to pick up where it stopped. The last
lines printed are PROJECT_DIR= and PROJECT_PR=.`;
var CHECK = "node scripts/check-agent-state.ts";
var HAS_CHECK = /check-agent-state|check:agent/;
var MARKER = "<!-- agent-kit:begin";
var SCAFFOLDED = "Scaffolded by agent-kit";
var AGENT_LAYER = join3(KIT_DIR, "templates/agent");
var ADOPT_LAYER = join3(KIT_DIR, "templates/adopt");
var KIT_OWNED = [
  "scripts/check-agent-state.ts",
  ".agent/feature_list.schema.json",
  ".agent/.gitattributes",
  ".claude/skills/product-translate/SKILL.md"
];
var PRODUCT_STARTER = [".agent/product/roles.yaml", ".agent/product/glossary.yaml", ".agent/product/features/.gitkeep"];
var KIT_OWNED_SCAFFOLDED = ["packages/e2e/scripts/pre-push.ts"];
var SHARED_LAYER = join3(KIT_DIR, "templates/shared");
var HOOK_BLOCKS = [
  ["    typecheck:\n      run: pnpm typecheck\n", '    typecheck:\n      exclude: [".agent/**"]\n      run: pnpm typecheck\n'],
  ["    test:\n      run: pnpm turbo run test\n", '    test:\n      exclude: [".agent/**"]\n      run: pnpm turbo run test\n'],
  [
    "    # The @smoke e2e tests; the reviewer runs the whole suite (pnpm e2e).\n    e2e-smoke:\n      run: pnpm e2e:smoke\n",
    '    # The @smoke e2e tests, then the e2e tests this branch changed or touched; the\n    # reviewer runs the whole suite (pnpm e2e).\n    e2e:\n      exclude: [".agent/**"]\n      run: node packages/e2e/scripts/pre-push.ts\n'
  ]
];
var TOOL_LINE = "The tool that runs the agents";
var stateNote = () => /^Each feature's review state.*\n\n/m.exec(readFileSync4(join3(ADOPT_LAYER, "AGENTS.section.md"), "utf8"))[0];
var productNote = () => /^`product\/` is the product layer.*\n\n/m.exec(readFileSync4(join3(ADOPT_LAYER, "AGENTS.section.md"), "utf8"))[0];
var git = (dir, ...args) => output("git", ["-C", dir, ...args]);
var read = (a, path) => readFileSync4(join3(a.dir, path), "utf8");
function write(a, path, text2) {
  mkdirSync(dirname3(join3(a.dir, path)), { recursive: true });
  writeFileSync(join3(a.dir, path), text2);
  a.changed.add(path);
}
function add(a, path, content) {
  const target = join3(a.dir, path);
  if (existsSync3(target)) return false;
  mkdirSync(dirname3(target), { recursive: true });
  if (typeof content === "string") writeFileSync(target, content);
  else cpSync(content.from, target);
  if (path.endsWith(".sh")) chmodSync(target, 493);
  a.changed.add(path);
  return true;
}
function append(a, path, text2) {
  const target = join3(a.dir, path);
  const before = existsSync3(target) ? readFileSync4(target, "utf8") : "";
  appendFileSync(target, `${before && !before.endsWith("\n") ? "\n" : ""}${text2}`);
  a.changed.add(path);
}
function filesIn(layer) {
  return readdirSync2(layer, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => relative2(layer, join3(entry.parentPath, entry.name)));
}
function packageManager(dir) {
  const [, pm, install] = [
    ["pnpm-lock.yaml", "pnpm", "pnpm install --frozen-lockfile"],
    ["yarn.lock", "yarn", "yarn install --immutable"],
    ["bun.lock", "bun", "bun install --frozen-lockfile"],
    ["bun.lockb", "bun", "bun install --frozen-lockfile"],
    ["package-lock.json", "npm", "npm ci"]
  ].find(([file]) => existsSync3(join3(dir, file))) ?? ["", "npm", "npm install"];
  return { pm, install };
}
function scriptsOf(dir) {
  const pkgPath = join3(dir, "package.json");
  if (!existsSync3(pkgPath)) return void 0;
  try {
    return JSON.parse(readFileSync4(pkgPath, "utf8")).scripts ?? {};
  } catch {
    return void 0;
  }
}
function projectJson(dir) {
  if (!existsSync3(join3(dir, "package.json"))) return { install: "", dev: "", e2e: "", health: "" };
  const { pm, install } = packageManager(dir);
  const scripts = scriptsOf(dir);
  if (!scripts) warn("package.json isn't valid JSON; leaving the dev command to F-000");
  return { install, dev: scripts?.dev ? `${pm} run dev` : "", e2e: "", health: "" };
}
function wireHook(a) {
  const lefthook = ["lefthook.yml", ".lefthook.yml", "lefthook.yaml", ".lefthook.yaml"].find((f) => existsSync3(join3(a.dir, f)));
  const husky = existsSync3(join3(a.dir, ".husky/pre-commit")) ? ".husky/pre-commit" : void 0;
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
    depends_on: [],
    parallel_ok: false,
    priority: 1,
    kind: "feature"
  };
}
function addFiles(a) {
  if (!existsSync3(join3(a.dir, "scripts"))) add(a, "scripts/package.json", '{ "type": "module" }\n');
  for (const layer of [AGENT_LAYER, ADOPT_LAYER])
    for (const path of filesIn(layer).filter((p) => p !== "AGENTS.section.md")) add(a, path, { from: join3(layer, path) });
  if (read(a, ".agent/init.sh").includes("project.json") && add(a, ".agent/project.json", `${JSON.stringify(projectJson(a.dir), null, 2)}
`))
    a.todo.push(
      "Fill in .agent/project.json: install, dev, and health (a URL that answers once the app is up), so ./.agent/init.sh can boot the app"
    );
  if (!existsSync3(join3(a.dir, ".env.example")))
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
  const ignored = existsSync3(join3(a.dir, ".gitignore")) ? read(a, ".gitignore").split("\n").map((l) => l.trim()) : [];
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
  const logged = `adopted the agent-kit layout (agent-kit ${KIT_VERSION})`;
  const decisions = existsSync3(join3(a.dir, ".agent/DECISIONS.md")) ? read(a, ".agent/DECISIONS.md") : "";
  if (a.changed.size && !decisions.includes(logged)) {
    append(a, ".agent/DECISIONS.md", `${today()} \u2014 ${logged} \u2014 so an agent team can work on this repo
`);
    append(
      a,
      ".agent/PROGRESS.md",
      `${today()} | lead | adopt | adopted the agent-kit layout via agent-kit ${KIT_VERSION} | F-000 first, then the Planner: GOAL, SPEC and feature list
`
    );
  }
}
function upgradeHooks(a) {
  if (!existsSync3(join3(a.dir, "packages/e2e/package.json")) || !existsSync3(join3(a.dir, "lefthook.yml"))) return;
  for (const path of KIT_OWNED_SCAFFOLDED) refresh(a, SHARED_LAYER, path);
  const hooks = read(a, "lefthook.yml");
  const next = HOOK_BLOCKS.reduce((text2, [before, after]) => text2.replace(before, after), hooks);
  if (next !== hooks) write(a, "lefthook.yml", next);
  if (HOOK_BLOCKS.some(([, after]) => !next.includes(after)))
    warn("lefthook.yml isn't agent-kit's: give typecheck, test and the pre-push e2e `exclude: [\".agent/**\"]`, and have pre-push run node packages/e2e/scripts/pre-push.ts");
}
function refresh(a, layer, path) {
  const from = readFileSync4(join3(layer, path), "utf8");
  if (!existsSync3(join3(a.dir, path)) || read(a, path) !== from) write(a, path, from);
}
function upgradeFiles(a) {
  for (const path of KIT_OWNED) refresh(a, AGENT_LAYER, path);
  if (!existsSync3(join3(a.dir, ".agent/product"))) for (const path of PRODUCT_STARTER) add(a, path, { from: join3(AGENT_LAYER, path) });
  upgradeHooks(a);
  const list2 = JSON.parse(read(a, ".agent/feature_list.json"));
  let moved = false;
  for (const item of list2) {
    if (!("passes" in item || "attempts" in item)) continue;
    const { passes = false, attempts = 0 } = item;
    delete item.passes;
    delete item.attempts;
    moved = true;
    if (passes || attempts) write(a, `.agent/state/${item.id}.json`, `${JSON.stringify({ passes, attempts }, null, 2)}
`);
  }
  if (moved) write(a, ".agent/feature_list.json", `${JSON.stringify(list2, null, 2)}
`);
  for (const log of [".agent/PROGRESS.md", ".agent/DECISIONS.md"]) {
    const text2 = existsSync3(join3(a.dir, log)) ? read(a, log) : "";
    if (text2 && !text2.endsWith("\n")) append(a, log, "");
  }
  const notes = [
    ["state/<id>.json", stateNote, ".agent/state/"],
    ["product-translate", productNote, ".agent/product/"]
  ];
  for (const [has, note, what] of notes) {
    const agents = existsSync3(join3(a.dir, "AGENTS.md")) ? read(a, "AGENTS.md") : "";
    if (!agents || agents.includes(has)) continue;
    if (agents.includes(TOOL_LINE)) write(a, "AGENTS.md", agents.replace(TOOL_LINE, `${note()}${TOOL_LINE}`));
    else warn(`AGENTS.md has no agent-kit section to note ${what} in; add a line about it yourself`);
  }
  const decisions = existsSync3(join3(a.dir, ".agent/DECISIONS.md")) ? read(a, ".agent/DECISIONS.md") : "";
  const logged = `upgraded the agent-kit layout (agent-kit ${KIT_VERSION})`;
  if (a.changed.size && !decisions.includes(logged)) {
    const bullet = /^- /.test(decisions.trimEnd().split("\n").at(-1) ?? "") ? "- " : "";
    append(a, ".agent/DECISIONS.md", `${bullet}${today()} \u2014 ${logged}: review state in .agent/state/, the logs merge line by line, the product layer in .agent/product/ \u2014 so PRs stop conflicting in feature_list.json and the logs, and the product can be read without the code
`);
    append(a, ".agent/PROGRESS.md", `${today()} | lead | upgrade | upgraded the agent-kit layout via agent-kit ${KIT_VERSION} | carry on
`);
  }
  formatChanged(a);
}
function formatChanged(a) {
  const files = [...a.changed].filter((p) => existsSync3(join3(a.dir, p)));
  if (!files.length || !scriptsOf(a.dir)?.format) return;
  const { pm } = packageManager(a.dir);
  if (output(pm, ["run", "format", ...pm === "npm" ? ["--"] : [], ...files], a.dir) === null)
    warn(`${pm} run format didn't succeed (is the repo installed?); format the changed files before committing`);
}
function prBody(a, added) {
  const list2 = (items) => items.map((i) => `- ${i}`).join("\n");
  return `Brings this repo into the agent-kit layout, so an agent team (crew) can work on it. Nothing that was here is overwritten.

## Added or changed
${list2(added.map((p) => `\`${p}\``))}

## Left for the team, as F-000
${a.todo.length ? list2(a.todo) : "- Nothing beyond the checks below"}

F-000 also checks that \`./.agent/init.sh\` boots the app in a fresh clone and a worktree, and that the repo's checks run in its hooks.

Once this is merged: \`crew start\` (crew asks for its token the first time), and the team does F-000 first.

Made by agent-kit ${KIT_VERSION} (\`agent-kit adopt\`).`;
}
function upgradeBody(a, added) {
  return `Brings this project up to agent-kit ${KIT_VERSION}'s \`.agent/\` layout, so pull requests stop conflicting in the shared agent files.

- Each feature's review state (\`passes\`, \`attempts\`) moves out of \`feature_list.json\` into \`.agent/state/<id>.json\`, which only the Reviewer writes. A feature with no file hasn't passed and has no attempts.
- \`.agent/.gitattributes\` merges \`PROGRESS.md\` and \`DECISIONS.md\` line by line (\`merge=union\`), so two PRs that both append never conflict there on a local rebase.
- agent-kit's own files (\`scripts/check-agent-state.ts\`, \`.agent/feature_list.schema.json\`, the \`product-translate\` skill) are this version's.
- \`.agent/product/\` is the product layer: what the app does now, in plain language. It starts empty (or keeps what the project has); the \`product-translate\` skill fills it, and each PR that changes what users see keeps it current.

## Changed
${added.map((p) => `- \`${p}\``).join("\n")}

Merge it before the crew's next start: crew reads review state from \`.agent/state/\`.

Made by agent-kit ${KIT_VERSION} (\`agent-kit upgrade\`).`;
}
var ADOPT = {
  name: "adopt",
  usage: USAGE2,
  branch: "agent-kit/adopt",
  options: { title: { type: "string" }, "brief-file": { type: "string" } },
  doing: (dir) => `Adopting ${dir} into the agent-kit layout`,
  subject: "chore: adopt the agent-kit layout",
  nothing: "the agent-kit layout is already here",
  next: "crew start",
  body: prBody,
  work: addFiles
};
var UPGRADE = {
  name: "upgrade",
  usage: UPGRADE_USAGE,
  branch: "agent-kit/upgrade",
  options: {},
  doing: (dir) => `Upgrading ${dir} to agent-kit ${KIT_VERSION}'s layout`,
  subject: "chore: upgrade the agent-kit layout",
  nothing: `already at agent-kit ${KIT_VERSION}'s layout`,
  next: "crew start or resume",
  body: upgradeBody,
  work: upgradeFiles,
  refuse: (dir) => existsSync3(join3(dir, ".agent/feature_list.json")) ? void 0 : `${dir} isn't in the agent-kit layout yet; run agent-kit adopt`
};
function openPr(job, a, base, added) {
  output("gh", ["auth", "status"]) ?? fail("gh isn't installed or signed in (gh auth login)");
  const slug = output("gh", ["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"], a.dir) ?? fail(`${a.dir} has no GitHub repo for gh`);
  step(`Pushing ${job.branch} and opening its pull request on ${slug}`);
  run("git", ["push", "-u", "origin", job.branch], { cwd: a.dir });
  ensureLabels(slug);
  const open = output("gh", ["pr", "view", job.branch, "--repo", slug, "--json", "url,state", "-q", 'select(.state == "OPEN") | .url']);
  if (open) return open;
  return output("gh", ["pr", "create", "--repo", slug, "--base", base, "--head", job.branch, "--title", job.subject, "--body", job.body(a, added)]) ?? fail(`${job.branch} was pushed, but its pull request wasn't opened`);
}
var adopt = (argv) => onBranch(ADOPT, argv);
var upgrade = (argv) => onBranch(UPGRADE, argv);
async function onBranch(job, argv) {
  const { values: parsed, positionals } = parseArgs2({
    args: argv,
    allowPositionals: true,
    options: { ...job.options, pr: { type: "boolean", default: false }, help: { type: "boolean", short: "h", default: false } }
  });
  const values = parsed;
  if (values.help) return void console.log(job.usage);
  if (positionals.length > 1) fail("only one [dir] is allowed");
  const given = resolve2(positionals[0] ?? ".");
  if (!existsSync3(given)) fail(`${given} doesn't exist`);
  const dir = realpathSync(given);
  const top = git(dir, "rev-parse", "--show-toplevel") ?? fail(`${dir} isn't a git repo`);
  if (realpathSync(top) !== dir) fail(`${dir} isn't the top of its git repo (that's ${top})`);
  git(dir, "rev-parse", "--verify", "-q", "HEAD") ?? fail(`${dir} has no commits yet`);
  const current = git(dir, "branch", "--show-current");
  if (git(dir, "status", "--porcelain") && current !== job.branch) fail(`${dir} has uncommitted changes; commit or stash them first`);
  checkNode();
  const refused = job.refuse?.(dir);
  if (refused) fail(refused);
  const title = values.title ?? titleFromName(basename3(dir).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""));
  if (title.includes("\n")) fail("--title can't contain newlines");
  const base = git(dir, "symbolic-ref", "--short", "refs/remotes/origin/HEAD")?.replace(/^origin\//, "");
  if (current !== job.branch) {
    if (base && current !== base) warn(`${dir} is on ${current || "a detached HEAD"}, not ${base}; ${job.branch} starts from here`);
    run("git", ["switch", "-q", ...git(dir, "rev-parse", "--verify", "-q", `refs/heads/${job.branch}`) ? [] : ["-c"], job.branch], { cwd: dir });
  }
  const briefPath = values["brief-file"];
  const a = { dir, title, brief: briefPath ? readBrief(briefPath) : void 0, changed: /* @__PURE__ */ new Set(), todo: [] };
  step(`${job.doing(dir)}, on ${job.branch}`);
  job.work(a);
  if (git(dir, "status", "--porcelain")) {
    run("git", ["add", "-A"], { cwd: dir });
    const staged = git(dir, "diff", "--cached", "--name-only")?.split("\n").filter(Boolean) ?? [];
    run("git", ["commit", "-q", "-m", `${job.subject} (agent-kit ${KIT_VERSION})`], { cwd: dir });
    for (const path of staged) console.log(`  ${green("+")} ${path}`);
  } else console.log(`  ${dim(`nothing to change: ${job.nothing}`)}`);
  const added = base && git(dir, "diff", "--name-only", `origin/${base}...HEAD`)?.split("\n").filter(Boolean) || [...a.changed];
  const pr = values.pr ? openPr(job, a, base ?? "main", added) : "";
  if (a.todo.length) console.log(`
Left for the team, as F-000:
${a.todo.map((t) => `  - ${t}`).join("\n")}`);
  done(
    "Done",
    [
      ["folder", tidy(dir)],
      ["branch", job.branch],
      ["pr", pr],
      ["next", pr ? `review and merge the PR, then ${job.next}` : `review ${job.branch}, merge it, then ${job.next}`]
    ],
    { PROJECT_DIR: dir, PROJECT_PR: pr }
  );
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
import { basename as basename4, join as join4, sep } from "node:path";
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
      filter: (src) => !SKIP.has(basename4(src)) && src !== join4(layer, "ui.json")
    });
  }
  const entries = readdirSync3(o.dir, { recursive: true, withFileTypes: true }).map((entry) => ({ path: join4(entry.parentPath, entry.name), isDir: entry.isDirectory() })).sort((a, b) => b.path.split(sep).length - a.path.split(sep).length);
  for (const { path, isDir } of entries) {
    const name = basename4(path);
    if (!isDir) {
      const buffer = readFileSync5(path);
      const text2 = buffer.includes(0) ? "" : buffer.toString("utf8");
      if (text2.includes("kitapp") || text2.includes("Kit App")) {
        writeFileSync2(path, text2.replaceAll("Kit App", o.title).replaceAll("kitapp", o.name));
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
  run(process.execPath, ["scripts/env.ts", ...server], { cwd: o.dir, stdio: "pipe" });
}
async function scaffold(o) {
  check(`Writing ${o.name} (${describe(o)}) into ${tidy(o.dir)}`, () => {
    copyTemplates(o);
    addComponentLibrary(o);
    writeEnv(o);
    recordBrief(o);
    run("git", ["init", "-q", "-b", "main"], { cwd: o.dir });
  });
  const here = { cwd: o.dir };
  await task("Installing dependencies", "pnpm", ["install"], here);
  await task("Formatting", "pnpm", ["exec", "oxfmt"], { ...here, quiet: true });
  run("git", ["add", "-A"], here);
  await task("Making the first commit, through the pre-commit hook", "git", ["commit", "-q", "-m", `chore: scaffold via agent-kit ${KIT_VERSION}`], here);
}

// src/index.ts
async function main() {
  const argv = process.argv.slice(2);
  if (argv[0] === "adopt") return adopt(argv.slice(1));
  if (argv[0] === "upgrade") return upgrade(argv.slice(1));
  const o = await getOptions(argv);
  if (!o) return;
  check("Checking the machine", () => checkMachine(o));
  if (o.check) return;
  await scaffold(o);
  const { repo, issue } = o.github ? await publish(o) : { repo: "", issue: "" };
  done(
    `Created ${o.title}`,
    [
      ["folder", tidy(o.dir)],
      ["repo", repo],
      ["issue", issue],
      ["next", o.github ? "" : `cd ${tidy(o.dir)} && ./.agent/init.sh, then read AGENTS.md`]
    ],
    { PROJECT_DIR: o.dir, PROJECT_REPO: repo, PROJECT_ISSUE: issue }
  );
}
main().catch((e) => {
  if (e instanceof Error && e.name === "AbortError") e = new KitError("cancelled");
  error(e instanceof KitError ? e.message : String(e));
  process.exit(1);
});
