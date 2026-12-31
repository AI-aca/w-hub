#!/usr/bin/env node
// 시험의 해 검사: 화면 시험이 '올해'를 스스로 세면(new Date().getFullYear() 꼴) 해가 넘어가는 달(1월 · 3월 · 8월)에 화면이 여는 해와 어긋나 한꺼번에 진다
//   (2027-01-01 에 실제로 짐). 해는 tests/e2e/naesin_year.ts 에서 화면과 같은 규칙의 것을 골라 받는다.
//   node tools/test-year-check.mjs          검사: 저장소에 올라간 tests/e2e 의 .ts(날짜 도구 파일 하나만 빼고)
//   node tools/test-year-check.mjs --self   표본으로 규칙이 걸리는지·통과하는지 확인
// 막는 것
//   get-year : new Date().getFullYear() · new Date().getUTCFullYear() · 오늘의 toISOString() 앞 네 글자
//   intl-year: Intl.DateTimeFormat 으로 '날' 없이 해만(또는 해와 달만) 뽑음
//   sql-year : SQL 의 extract(year from now()) · date_part('year', now()) · to_char(now(), 'YYYY')
// 보지 않는 것: 날짜 하나를 글자로 만드는 줄(t.getFullYear() 과 달 · 날을 같이 씀), 주석 줄.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SCOPE = /^tests\/e2e\/.*\.ts$/;
const TOOL = "tests/e2e/naesin_year.ts";
const HOW = `→ ${TOOL} 의 calYear(달력) · naesinYear(내신 · 기출, 3월) · gradeYear(학년, 3월) · mockYear(모의고사, 8월)`;
const GET_YEAR = /new Date\((?:Date\.now\(\)[^()]*)?\)\.(?:get(?:UTC)?FullYear\(\)|toISOString\(\)\.(?:slice|substring|substr)\(\s*0\s*,\s*4\s*\))/;
const INTL = /DateTimeFormat\([^{}]*\{([^{}]*\byear:[^{}]*)\}/g;
const SQL_YEAR = /extract\(\s*(?:iso)?year\s+from\s+(?:now\(\)|current_date|current_timestamp)|date_part\(\s*'year'\s*,\s*(?:now\(\)|current_date)|to_char\(\s*(?:now\(\)|current_date)[^,()]*,\s*'YYYY'\s*\)/i;

/** 한 파일의 글 → 위반 목록 */
export function checkTestYear(path, text) {
  if (path === TOOL) return [];
  const bad = [];
  text.split("\n").forEach((raw, i) => {
    const line = raw.trim();
    if (line.startsWith("//") || line.startsWith("*") || line.startsWith("/*")) return;
    const at = `${path}:${i + 1}`;
    if (GET_YEAR.test(line)) bad.push(`${at}: 오늘의 해를 바로 셈 ${HOW}`);
    if ([...line.matchAll(INTL)].some((x) => !/\bday:/.test(x[1]))) bad.push(`${at}: Intl 로 해만 뽑음 ${HOW}`);
    if (SQL_YEAR.test(line)) bad.push(`${at}: SQL 로 오늘의 해를 셈 ${HOW}`);
  });
  return bad;
}

const SAMPLES = {
  bad: [
    `const year = new Date().getFullYear();`,
    `const y = new Date(Date.now() + 9 * 3600e3).getUTCFullYear();`,
    `S.y = Number(new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 4));`,
    `const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));`,
    `const p = new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric" }).formatToParts(new Date());`,
    "  sql(`insert into x select extract(year from now())::int - 1`);",
    "  sql(`select date_part('year', current_date)`);",
    "  sql(`select to_char(now(), 'YYYY')`);",
  ],
  ok: [
    `import { calYear, naesinYear } from "./naesin_year";`,
    "const ymd = (t: Date) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, \"0\")}-${String(t.getDate()).padStart(2, \"0\")}`;",
    `const kst = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());`,
    `const year = NOW.getFullYear();`,
    `const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);`,
    `// new Date().getFullYear() 은 주석에서는 보지 않는다`,
    "  sql(`select extract(year from s.on_date)`);",
  ],
};

function self() {
  const missed = SAMPLES.bad.filter((t) => !checkTestYear("tests/e2e/a.spec.ts", t).length);
  const wrong = SAMPLES.ok.filter((t) => checkTestYear("tests/e2e/a.spec.ts", t).length);
  const tool = checkTestYear(TOOL, SAMPLES.bad.join("\n"));
  for (const t of missed) console.error(`걸려야 하는데 통과: ${t}`);
  for (const t of wrong) console.error(`통과해야 하는데 걸림: ${t}`);
  if (tool.length) console.error("날짜 도구 파일이 걸림");
  if (missed.length || wrong.length || tool.length) process.exit(1);
  console.log(`시험의 해 표본: 위반 ${SAMPLES.bad.length}개 모두 걸림, 정상 ${SAMPLES.ok.length}개 모두 통과`);
}

function main() {
  const files = execFileSync("git", ["-c", "core.quotepath=false", "ls-files"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter((f) => SCOPE.test(f));
  const bad = files.flatMap((f) => { try { return checkTestYear(f, readFileSync(`${ROOT}/${f}`, "utf8")); } catch { return []; } });
  if (bad.length) {
    console.error("화면 시험은 '올해'를 스스로 세지 않습니다(해가 넘어가는 달에 화면과 어긋나 짐):");
    for (const b of bad) console.error("  " + b);
    process.exit(1);
  }
  console.log(`시험의 해 검사 통과(시험 파일 ${files.length}개)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes("--self")) self(); else main();
}
