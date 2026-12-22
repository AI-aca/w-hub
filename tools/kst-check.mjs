#!/usr/bin/env node
// 한국 날짜 검사: 서버가 주는 시각 글(UTC, '2026-12-21T23:30:00Z')을 앞에서 잘라 날짜·시각으로 쓰면 한국 0~9시에 한 일이 전날로 보인다
//   (학생 화면 탭 PR 357 · 실전특강 마지막 답 PR 354 · 계획서 저장 날짜 PR 350 · 기출 분석 마지막 저장). 다시 생기지 않게 막는다.
//   node tools/kst-check.mjs          검사: 저장소에 올라간 web/src · supabase/functions 의 .ts(시험 파일 빼고)
//   node tools/kst-check.mjs --self   표본으로 규칙이 걸리는지·통과하는지 확인
// 막는 것
//   stamp     : 시각 칸(…_at · last_reply, String( ) 으로 감싼 at)을 글자로 잘라 씀 — .slice/.substring/.substr(0|5|8|11, …)
//   utc-today : new Date().toISOString() 을 잘라 '오늘'로 씀(UTC 날짜)
//   utc-stamp : new Date(…_at / at).toISOString() 을 잘라 씀(UTC 날짜)
// 고치는 길: 화면은 shared/core/kst.ts 의 kstDay(new Date(x)) · kstHm(…) 또는 shared/ui/ui.ts 의 ymd · ymdhm,
//   서버는 '+ 9 * 3600_000' 뒤 toISOString(lib/daily_data.ts todayKst) 이나 SQL 'at time zone 'Asia/Seoul''.
// 보지 않는 것: 날짜만 있는 칸(on_date · day · date 등 — 이미 한국 날짜 글자), 주석 줄.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SCOPE = /^(web\/src|supabase\/functions)\/.*\.ts$/;
const TEST = /(_test|\.test|\.spec)\.ts$/;
const CUT = String.raw`\.(?:slice|substring|substr)\(\s*(?:0|5|8|11)\s*(?:,\s*\d+\s*)?\)`;
/** 시각 칸을 바로 자름(q.created_at.slice …) 또는 String(… at …) 으로 감싸 자름. 맨 이름 at 은 배열 이름으로도 쓰여 String( ) 안에서만 본다 */
const STAMP = new RegExp(String.raw`(?:\b(?:\w+_at|last_reply)\b[?!]?|String\([^()]*\b(?:\w+_at|at|last_reply)\b[^()]*\))` + CUT);
const UTC_TODAY = /new Date\(\)\.toISOString\(\)\.(?:slice|substring|substr|split)\b/;
const UTC_STAMP = /new Date\([^()]*\b(?:\w+_at|at)\b[^()]*\)\.toISOString\(\)\.(?:slice|substring|substr|split)\b/;

/** 한 파일의 글 → 위반 목록 */
export function checkKst(path, text) {
  const bad = [];
  text.split("\n").forEach((raw, i) => {
    const line = raw.trim();
    if (line.startsWith("//") || line.startsWith("*") || line.startsWith("/*")) return;
    const at = `${path}:${i + 1}`;
    if (STAMP.test(line)) bad.push(`${at}: 시각 글을 잘라 날짜·시각으로 씀(UTC 라 한국 0~9시가 전날) → kstDay(new Date(x)) · kstHm · ymd · ymdhm`);
    if (UTC_TODAY.test(line)) bad.push(`${at}: new Date().toISOString() 을 잘라 오늘로 씀(UTC 날짜) → kstDay() · 서버는 todayKst()`);
    if (UTC_STAMP.test(line)) bad.push(`${at}: 시각을 toISOString() 으로 잘라 씀(UTC 날짜) → kstDay(new Date(x))`);
  });
  return bad;
}

const SAMPLES = {
  bad: [
    ["a.ts", `const md = (r: Row) => \`\${Number(r.diag_at.slice(5, 7))}.\${Number(r.diag_at?.slice(8, 10))}\`;`],
    ["b.ts", `{ key: "last", value: (q) => (q.last_reply ? String(q.last_reply).slice(0, 10) : "-") },`],
    ["c.ts", "<div class=\"note\">${r.by || \"-\"} · ${String(r.at).slice(0, 16).replace(\"T\", \" \")}</div>"],
    ["d.ts", "마지막 저장 ${String(c.paper.at ?? \"\").slice(0, 10)}"],
    ["e.ts", `const day = r.created_at.substring(0, 10);`],
    ["f.ts", `const today = new Date().toISOString().slice(0, 10);`],
    ["g.ts", `const d = new Date(row.updated_at).toISOString().split("T")[0];`],
  ],
  ok: [
    ["a.ts", `export const kstDay = (d: Date = new Date()): string => shift(d).toISOString().slice(0, 10);`],
    ["b.ts", `const todayKST = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);`],
    ["c.ts", `return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);`],
    ["d.ts", `const y0 = Number(t?.starts_on?.slice(0, 4)) || kstYear();`],
    ["e.ts", `const md = (s: string) => \`\${+s.slice(5, 7)}/\${+s.slice(8, 10)}\`;`],
    ["f.ts", "마지막 저장 ${savedDay(c.paper.at)}"],
    ["g.ts", `// String(r.at).slice(0, 10) 은 주석에서는 보지 않는다`],
    ["h.ts", `const names = picked.slice(0, 10).map((r) => r.taker_name).join(", ");`],
    ["i.ts", `return (await sha256(JSON.stringify(body))).slice(0, 16);`],
    ["k.ts", `const history = [...own].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, 50);`],
    ["l.ts", `pages: at.slice(0, 10), conflict: vals.size > 1,`],
    ["m.ts", "${dt(`${mdw(r.at).slice(0, 5)} ${hm(r.at)}`)}"],
    ["j.ts", `if (r.test_date && /^\\d{4}-\\d{2}-\\d{2}/.test(String(r.test_date))) return String(r.test_date).slice(0, 10);`],
  ],
};

function self() {
  const missed = SAMPLES.bad.filter(([p, t]) => !checkKst(p, t).length);
  const wrong = SAMPLES.ok.filter(([p, t]) => checkKst(p, t).length);
  if (missed.length || wrong.length) {
    for (const [p, t] of missed) console.error(`걸려야 하는데 통과: ${p} ${t}`);
    for (const [p, t] of wrong) console.error(`통과해야 하는데 걸림: ${p} ${t} → ${checkKst(p, t).join("; ")}`);
    process.exit(1);
  }
  console.log(`한국 날짜 표본: 위반 ${SAMPLES.bad.length}개 모두 걸림, 정상 ${SAMPLES.ok.length}개 모두 통과`);
}

function main() {
  const files = execFileSync("git", ["-c", "core.quotepath=false", "ls-files"], { cwd: ROOT, encoding: "utf8" })
    .split("\n").filter((f) => SCOPE.test(f) && !TEST.test(f));
  const bad = files.flatMap((f) => { try { return checkKst(f, readFileSync(`${ROOT}/${f}`, "utf8")); } catch { return []; } });
  if (bad.length) {
    console.error("서버 시각 글(UTC)을 잘라 날짜로 쓰지 않습니다(한국 0~9시가 전날로 보임):");
    for (const b of bad) console.error("  " + b);
    process.exit(1);
  }
  console.log(`한국 날짜 검사 통과(코드 파일 ${files.length}개)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes("--self")) self(); else main();
}
