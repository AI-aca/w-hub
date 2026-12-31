#!/usr/bin/env node
// 서버 시험(tests/server/*_test.ts)이 두 이름 목록에 다 있는지 보는 검사(2027-01-01 총괄 결정).
//   GitHub 검사(.github/workflows/ci-deploy.yml)와 tools/verify.sh 는 서버 시험을 이름으로 돌린다. 새 시험을 만들고 목록에 안 넣으면
//   그 시험은 한 번도 돌지 않는데 검사는 통과로 보인다(class_sci_test.ts 가 그랬다).
//   node tools/test-list-check.mjs          검사     --self  표본으로 규칙이 걸리는지 · 통과하는지 확인
// 도는 것으로 치는 것: 목록에 이름이 있는 파일, 그 파일이 불러 주는(import) 시험 파일(ask_test.ts 처럼 다른 시험이 묶어 부르는 것)
// 걸리는 것: 두 목록 어디에도 없음 · 한 목록에만 있음 · 목록에는 있는데 파일이 없음(이름을 바꾸거나 지움)
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DIR = "tests/server";
const LISTS = [".github/workflows/ci-deploy.yml", "tools/verify.sh"];
/** 일부러 돌리지 않는 시험: 파일 이름 → 까닭. 지금은 없다 */
const EXCEPT = {};

/** 목록 글 → tests/server 에서 이름으로 돌리는 시험(주석 줄은 보지 않는다. tests/migrate 에 같은 이름의 파일이 있어 자리까지 본다) */
export function listed(text) {
  const out = new Set();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("#")) continue;
    for (const m of line.matchAll(/\bcd tests\/server\b([^)]*)/g)) if (/\btest\b/.test(m[1])) for (const f of m[1].matchAll(/([\w-]+_test\.ts)\b/g)) out.add(f[1]);
  }
  return out;
}
/** 시험 글 → 불러 주는 시험 파일(import "./x_test.ts" · import("./x_test.ts") · export … from) */
export function calls(text) {
  const code = text.split(/\r?\n/).filter((l) => !l.trim().startsWith("//")).join("\n");
  return [...code.matchAll(/\b(?:import|from)\s*\(?\s*["'`]\.\/([\w-]+_test\.ts)["'`]/g)].map((m) => m[1]);
}
/** files = { 이름: 글 }, lists = { 목록: 글 } → 걸린 줄 */
export function check(files, lists, except = EXCEPT) {
  const bad = [], runs = Object.entries(lists).map(([name, text]) => {
    const names = listed(text), all = new Set(), add = (f) => { if (all.has(f) || !(f in files)) return; all.add(f); calls(files[f]).forEach(add); };
    for (const f of names) { if (!(f in files)) bad.push(`${name}: ${f} 를 돌리라고 적혀 있는데 ${DIR} 에 그 파일이 없음 → 이름을 고치거나 줄을 지운다`); add(f); }
    return { name, all };
  });
  for (const f of Object.keys(files).sort()) {
    const no = runs.filter((r) => !r.all.has(f)).map((r) => r.name);
    if (f in except) { if (!no.length) bad.push(`${f}: 돌고 있는데 예외 목록(tools/test-list-check.mjs EXCEPT)에도 있음 → 예외에서 뺀다`); continue; }
    if (no.length) bad.push(`${DIR}/${f}: ${no.join(" · ")} 에 없어 돌지 않음 → 같은 메뉴의 시험 바로 아래에 ${no.length === runs.length ? "두 목록 모두" : "그 목록에도"} 한 줄 더한다`);
  }
  for (const f of Object.keys(except)) if (!(f in files)) bad.push(`예외 목록의 ${f} 파일이 없음 → 예외에서 뺀다`);
  return bad;
}

const ci = (...a) => a.map((x) => `          bash tests/local/db_reset.sh && (cd tests/server && npx deno test -A ${x})`).join("\n");
const sh = (...a) => a.map((x) => `bash tests/local/db_reset.sh\n(cd tests/server && "\${DENO[@]}" test -A -q ${x})`).join("\n");
const F = { "a_test.ts": "", "b_test.ts": "" };
/** [무엇, 파일들, GitHub 목록, verify 목록, 예외] */
const SAMPLES = {
  bad: [
    ["두 목록 어디에도 없음", F, ci("a_test.ts"), sh("a_test.ts")],
    ["GitHub 목록에만 있음", F, ci("a_test.ts", "b_test.ts"), sh("a_test.ts")],
    ["verify 목록에만 있음", F, ci("a_test.ts"), sh("a_test.ts", "b_test.ts")],
    ["주석으로 막은 줄", F, `${ci("a_test.ts")}\n          # ${ci("b_test.ts").trim()}`, sh("a_test.ts", "b_test.ts")],
    ["다른 폴더의 같은 이름", F, `${ci("a_test.ts")}\n          (cd tests/migrate && npx deno test -A b_test.ts)`, sh("a_test.ts", "b_test.ts")],
    ["타입만 보고 돌리지 않음", F, `${ci("a_test.ts")}\n          (cd tests/server && npx deno check b_test.ts)`, sh("a_test.ts", "b_test.ts")],
    ["부르는 파일도 돌지 않음", { "a_test.ts": "", "b_test.ts": `import "./c_test.ts";`, "c_test.ts": "" }, ci("a_test.ts"), sh("a_test.ts")],
    ["부르는 줄이 주석", { "a_test.ts": `// import "./b_test.ts";`, "b_test.ts": "" }, ci("a_test.ts"), sh("a_test.ts")],
    ["목록에만 있고 파일이 없음", { "a_test.ts": "" }, ci("a_test.ts", "gone_test.ts"), sh("a_test.ts")],
    ["예외인데 돌고 있음", F, ci("a_test.ts b_test.ts"), sh("a_test.ts b_test.ts"), { "b_test.ts": "까닭" }],
    ["예외 파일이 없음", { "a_test.ts": "" }, ci("a_test.ts"), sh("a_test.ts"), { "b_test.ts": "까닭" }],
  ],
  ok: [
    ["한 줄에 하나씩", F, ci("a_test.ts", "b_test.ts"), sh("a_test.ts", "b_test.ts")],
    ["한 줄에 둘", F, ci("a_test.ts b_test.ts"), sh("a_test.ts b_test.ts")],
    ["줄바꿈이 CRLF", F, ci("a_test.ts", "b_test.ts").replaceAll("\n", "\r\n"), sh("a_test.ts b_test.ts")],
    ["다른 시험이 불러 줌", { "a_test.ts": `import "./b_test.ts";`, "b_test.ts": "" }, ci("a_test.ts"), sh("a_test.ts")],
    ["기다려 부름 · 두 번 건너 부름", { "a_test.ts": `await import("./b_test.ts");`, "b_test.ts": `import { x } from "./c_test.ts";`, "c_test.ts": "" }, ci("a_test.ts"), sh("a_test.ts")],
    ["까닭을 적은 예외", F, ci("a_test.ts"), sh("a_test.ts"), { "b_test.ts": "까닭" }],
  ],
};

function self() {
  const run = ([, files, a, b, ex]) => check(files, { [LISTS[0]]: a, [LISTS[1]]: b }, ex ?? {});
  const missed = SAMPLES.bad.filter((s) => !run(s).length), wrong = SAMPLES.ok.filter((s) => run(s).length);
  for (const s of missed) console.error(`걸려야 하는데 통과: ${s[0]}`);
  for (const s of wrong) console.error(`통과해야 하는데 걸림: ${s[0]} → ${run(s).join("; ")}`);
  if (missed.length || wrong.length) process.exit(1);
  console.log(`시험 목록 표본: 위반 ${SAMPLES.bad.length}개 모두 걸림, 정상 ${SAMPLES.ok.length}개 모두 통과`);
}

function main() {
  const read = (p) => readFileSync(`${ROOT}/${p}`, "utf8");
  const files = Object.fromEntries(readdirSync(`${ROOT}/${DIR}`).filter((f) => f.endsWith("_test.ts")).map((f) => [f, read(`${DIR}/${f}`)]));
  const bad = check(files, Object.fromEntries(LISTS.map((l) => [l, read(l)])));
  if (bad.length) {
    console.error("돌지 않는 서버 시험이 있습니다(목록에 없으면 검사는 통과로 보이지만 그 시험은 돌지 않습니다):");
    for (const b of bad) console.error("  " + b);
    process.exit(1);
  }
  console.log(`시험 목록 검사 통과(서버 시험 ${Object.keys(files).length}개가 두 목록에 모두 있음)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes("--self")) self(); else main();
}
