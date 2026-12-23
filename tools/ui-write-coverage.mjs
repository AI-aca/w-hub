// 화면으로 눌러 본 쓰기 동작 표(저장 걷기 범위 잡기).
//   들어오는 것: 시험 서버의 동작 기록(tests/local/serve.ts, ACTION_LOG — CI 는 묶음마다 test-results/actions-s<N>.tsv 로 남김).
//   한 줄 = 동작 \t 화면에서(1) \t 성공(1) \t DB 에 썼을 수 있음(1).
//   서버의 동작 전부(handler.ts 의 actionNames)와 대어, 동작마다: 화면에서 성공한 수 · 시험 코드로만 부른 수 · 쓴 흔적 · 화면 코드의 부르는 곳.
//   쓰기 동작 = 이름이 쓰기 꼴(Save·Delete·Add …) 또는 기록의 절반 이상에서 쓴 흔적. 이름이 읽기 꼴(List·Get …)이면 뺀다.
//   쓰기: node tools/ui-write-coverage.mjs [--md <파일>] [--json <파일>] <actions-*.tsv …>
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); if (i < 0) return ""; const v = args[i + 1]; args.splice(i, 2); return v; };
const mdOut = opt("--md"), jsonOut = opt("--json");
if (!args.length) { console.error("동작 기록 파일(actions-*.tsv)을 하나 이상 주세요."); process.exit(2); }

const root = join(import.meta.dirname, "..");
const deno = process.platform === "win32" ? join(root, "node_modules/deno/deno.exe") : "npx";
const dargs = process.platform === "win32" ? [] : ["deno"];
const names = JSON.parse(execFileSync(deno, [...dargs, "eval", "const m = await import('./supabase/functions/api/handler.ts'); console.log(JSON.stringify(m.actionNames()))"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));

/** 동작마다 모은 수 */
const st = new Map(names.map((n) => [n, { ui: 0, uiOk: 0, code: 0, wrote: 0, calls: 0 }]));
const unknown = new Set();
for (const f of args) for (const line of readFileSync(f, "utf8").split("\n")) {
  const [a, b, ok, w] = line.split("\t");
  if (!a) continue;
  const s = st.get(a);
  if (!s) { unknown.add(a); continue; }
  s.calls++;
  if (b === "1") { s.ui++; if (ok === "1") s.uiOk++; } else s.code++;
  if (w === "1") s.wrote++;
}

// 이름이 쓰기 꼴(기록에 쓴 흔적이 없어도 — 한 번도 안 불린 동작)
const WRITE_NAME = /(Save|Delete|Add|Remove|Archive|Restore|Move|Set|Paste|Create|Copy|Clear|Close|Reopen|Open|Issue|Revoke|Resume|Submit|Start|Undo|Apply|Place|Rotate|Pause|Import|Upload|Uploaded|Confirm|Cancel|Redo|Reset|Lock|Unlock|Hide|Decide|Answer|Ensure|Push|Send|Stamp|Fill|Update|Edit|Edits|Ai|Job|Spell|Convert|Bulk|Link|Draft|Cell|Rev)$/;
const READ_NAME = /(List|Get|Url|View|Log|Check|History|Stats|Report)$/;

// 화면 코드에서 그 동작을 부르는 파일(web/src)
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.ts$/.test(f) ? [p] : []; });
const web = walk(join(root, "web/src")).map((p) => ({ p: p.slice(root.length + 1).replace(/\\/g, "/"), s: readFileSync(p, "utf8") }));
const callers = (n) => web.filter((f) => new RegExp(`["'\`]${n}["'\`]`).test(f.s)).map((f) => f.p.replace(/^web\/src\//, ""));

const rows = names.map((n) => {
  const s = st.get(n);
  // 쓴 흔적은 같은 때 다른 요청이 쓴 것이 섞일 수 있어 절반 이상일 때만 믿는다. 이름이 읽기 꼴이면 흔적이 있어도 읽기로 본다
  const write = !READ_NAME.test(n) && (WRITE_NAME.test(n) || (s.calls > 0 && s.wrote * 2 >= s.calls));
  return { name: n, write, ...s, callers: callers(n) };
}).filter((r) => r.write);
const never = rows.filter((r) => r.uiOk === 0);
const area = (r) => r.callers[0]?.split("/").slice(0, 2).join("/") ?? "(화면에서 안 부름)";
never.sort((a, b) => area(a).localeCompare(area(b)) || a.name.localeCompare(b.name));

const md = [
  `# 화면으로 눌러 보지 않은 쓰기 동작`,
  "",
  `서버 동작 ${names.length}개 · 쓰기로 본 동작 ${rows.length}개 · 화면에서 한 번이라도 성공한 쓰기 ${rows.length - never.length}개 · **화면에서 성공한 적 없는 쓰기 ${never.length}개**`,
  "",
  "| 화면 코드 영역 | 동작 | 화면 실패만 | 시험 코드로만 부른 수 | 부르는 화면 코드 |",
  "|---|---|---|---|---|",
  ...never.map((r) => `| ${area(r)} | ${r.name} | ${r.ui ? r.ui : ""} | ${r.code || ""} | ${r.callers.join(" · ") || "없음"} |`),
  "",
  unknown.size ? `기록에만 있고 서버에 없는 이름: ${[...unknown].join(" ")}` : "",
].join("\n");
if (mdOut) writeFileSync(mdOut, md); else console.log(md);
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(rows, null, 1));
