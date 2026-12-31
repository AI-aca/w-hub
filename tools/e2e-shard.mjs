#!/usr/bin/env node
// 화면 시험 나누기: 시험 파일마다 걸린 시간(tests/e2e/shard_times.json, 초)으로 묶음마다 비슷한 시간이 되게 파일 목록을 정한다.
//   Playwright 의 --shard 는 시험 '수'로만 나눠, 짧은 시험이 몰린 첫 묶음은 28분 · 넷째 묶음은 55분이 걸렸다(2027-01-01 실행).
//   node tools/e2e-shard.mjs 2/4        → 둘째 묶음이 돌릴 파일(그대로 npm run test:e2e -- 뒤에 붙임)
//   node tools/e2e-shard.mjs --plan 4   → 묶음마다 파일 수 · 예상 분
//   node tools/e2e-shard.mjs --times <e2e-results-s1.json …>  → 새 실행의 결과로 시간 표를 다시 만듦
// 빠지는 파일이 없게: 목록은 표가 아니라 폴더에서 읽는다. 표에 없는 새 파일은 가운데 값으로 셈하고, 표에만 있는 파일은 무시한다.
//   (한 번 더: e2e-report 가 전체 시험 수와 묶음 합을 견줘 다르면 빨강)
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const DIR = fileURLToPath(new URL("../tests/e2e/", import.meta.url)), TABLE = `${DIR}shard_times.json`;
const names = () => readdirSync(DIR).filter((f) => f.endsWith(".spec.ts")).map((f) => f.slice(0, -8)).sort();

/** 파일 이름 · 시간 표 → 묶음 n 개(긴 파일부터 지금 가장 짧은 묶음에). 같은 입력이면 늘 같은 답 */
export function split(files, times, n) {
  const known = files.map((f) => times[f]).filter((t) => t > 0).sort((a, b) => a - b), mid = known[known.length >> 1] ?? 1;
  const out = Array.from({ length: n }, () => ({ sec: 0, files: [] }));
  const byTime = files.map((f) => ({ f, t: times[f] > 0 ? times[f] : mid })).sort((a, b) => b.t - a.t || (a.f < b.f ? -1 : 1));
  for (const { f, t } of byTime) { const s = out.reduce((a, b) => (b.sec < a.sec ? b : a)); s.sec += t; s.files.push(f); }
  return out.map((s) => ({ sec: s.sec, files: s.files.sort() }));
}

function times(paths) {
  const o = {};
  for (const p of paths) {
    const j = JSON.parse(readFileSync(p, "utf8")), own = {};
    const walk = (su, f) => { for (const sp of su.specs ?? []) for (const t of sp.tests) own[f] = (own[f] ?? 0) + (t.results.at(-1)?.duration ?? 0); for (const x of su.suites ?? []) walk(x, f); };
    for (const su of j.suites) walk(su, su.file.replace(/^.*[\\/]/, "").slice(0, -8));
    // 시험 밖 시간(파일 앞 준비 · 브라우저 켜기)은 파일마다 잰 값이 없어 그 묶음의 파일 수로 고르게 얹음
    const all = j.suites.flatMap(function f(s) { return [...(s.specs ?? []).flatMap((x) => x.tests.flatMap((t) => t.results.map((r) => r.duration))), ...(s.suites ?? []).flatMap(f)]; }).reduce((a, b) => a + b, 0);
    const add = Math.max(0, j.stats.duration - all) / Math.max(1, Object.keys(own).length);
    for (const [f, ms] of Object.entries(own)) o[f] = (o[f] ?? 0) + Math.round((ms + add) / 1000);
  }
  return Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
}

function main(a) {
  if (a[0] === "--times") { writeFileSync(TABLE, JSON.stringify(times(a.slice(1)), null, 1) + "\n"); return; }
  const table = JSON.parse(readFileSync(TABLE, "utf8")), plan = a[0] === "--plan", m = (plan ? `1/${a[1] ?? 4}` : a[0] ?? "").match(/^(\d+)\/(\d+)$/);
  if (!m || +m[1] < 1 || +m[1] > +m[2]) { console.error("쓰는 법: node tools/e2e-shard.mjs 2/4 | --plan 4 | --times <결과 파일…>"); process.exit(2); }
  const out = split(names(), table, +m[2]);
  if (plan) { out.forEach((s, i) => console.log(`${i + 1}묶음: 파일 ${s.files.length}개 · ${(s.sec / 60).toFixed(1)}분`)); return; }
  // Playwright 의 파일 고르기는 정규식이고 전체 경로와 견줌: 앞에 폴더 이름을 붙여 'home' 이 'wsb_home' 에 걸리지 않게(점은 / 와 \ 를 함께 받음)
  console.log(out[+m[1] - 1].files.map((f) => `e2e.${f}.spec.ts`).join(" "));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
