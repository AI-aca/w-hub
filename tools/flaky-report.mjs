#!/usr/bin/env node
// 화면 시험 결과(test-results/e2e-results.json)에서 '흔들림'(실패했다가 다시 해서 통과한 시험)을 따로 모은다.
//   node tools/flaky-report.mjs [결과.json] [내보낼 폴더]
// 내보내는 것: <폴더>/flaky.json · flaky.md, GitHub 이면 작업 요약(GITHUB_STEP_SUMMARY)과 경고 표시.
// 흔들림은 숨기지 않는다: 통과로 끝났어도 목록·횟수를 남긴다. 진짜 실패(모든 시도 실패)는 시험 단계가 빨강으로 낸다.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// 묶음(shard)으로 나눠 돈 결과(총괄 승인 msg_6cf334e4b8af ①): 결과 JSON 을 여러 개 받아 합친다.
//   node tools/flaky-report.mjs --list <전체 목록.json> --out <폴더> <결과-s1.json> <결과-s2.json> ...
//   --list = playwright --list --reporter=json 결과. 목록의 시험 수와 묶음 결과의 합이 다르면 빨강(묶음 하나가 통째로 빠지거나 겹쳐도 조용히 지나가지 않게).
//   합친 결과는 <폴더>/e2e-results.json 으로도 남긴다(tools/quality-facts.mjs 가 읽는 이름).
const args = process.argv.slice(2), opt = (k) => { const i = args.indexOf(k); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const listPath = opt("--list"), outOpt = opt("--out");
const old = !outOpt && args.length === 2 && !args[1].endsWith(".json"); // 옛 꼴: <결과.json> <폴더>
const inputs = old ? [args[0]] : args.length ? args : ["test-results/e2e-results.json"];
const outDir = outOpt ?? (old ? args[1] : "test-results");
const missing = inputs.filter((f) => !existsSync(f));
if (missing.length) {
  // 없으면 빨강: 설정 경로가 바뀌어 결과가 안 생겨도 흔들림 기록이 조용히 빠지지 않게(앞 단계가 실패해 화면 시험을 못 돌았을 때도 빨강이 맞다)
  console.error(`흔들림 집계: ${missing.join(", ")} 이(가) 없습니다. 화면 시험 결과 JSON 경로(tests/e2e/playwright.config.ts 의 RESULTS · 묶음 결과 이름)를 확인하세요.`);
  process.exit(1);
}
const parts = inputs.map((f) => JSON.parse(readFileSync(f, "utf8")));
const report = parts.length === 1 ? parts[0] : { ...parts[0], suites: parts.flatMap((r) => r.suites ?? []), errors: parts.flatMap((r) => r.errors ?? []),
  stats: { ...parts[0].stats, duration: Math.max(...parts.map((r) => r.stats?.duration ?? 0)), ...Object.fromEntries(["expected", "unexpected", "flaky", "skipped"].map((k) => [k, parts.reduce((n, r) => n + (r.stats?.[k] ?? 0), 0)])) } };
const firstLine = (e) => String(e?.message ?? "").replace(/\x1b\[[0-9;]*m/g, "").split("\n").find((l) => l.trim()) ?? "";

const rows = [];
const walk = (suite, file) => {
  for (const s of suite.suites ?? []) walk(s, s.file ?? file);
  for (const spec of suite.specs ?? []) {
    for (const t of spec.tests ?? []) {
      rows.push({
        file: spec.file ?? file, line: spec.line, title: spec.title, status: t.status,
        attempts: t.results.length,
        failures: t.results.filter((r) => r.status !== "passed" && r.status !== "skipped").map((r) => ({ retry: r.retry, status: r.status, error: firstLine(r.error ?? r.errors?.[0]) })),
      });
    }
  }
};
for (const s of report.suites ?? []) walk(s, s.file);

if (!rows.length) {
  console.error(`흔들림 집계: ${input} 에 시험 결과가 하나도 없습니다(시험을 못 찾았거나 시험 파일이 깨짐).`);
  process.exit(1);
}
// 시험 수 대조: 전체 목록(--list)과 묶음 결과의 합
let countBad = "";
if (listPath) {
  if (!existsSync(listPath)) countBad = `전체 시험 목록 ${listPath} 이(가) 없습니다(첫 묶음이 목록을 남기기 전에 멈춤).`;
  else {
    let n = 0;
    const walkL = (suite) => { for (const x of suite.suites ?? []) walkL(x); for (const sp of suite.specs ?? []) n += (sp.tests ?? []).length; };
    for (const x of JSON.parse(readFileSync(listPath, "utf8")).suites ?? []) walkL(x);
    if (n !== rows.length) countBad = `시험 수가 다릅니다: 전체 목록 ${n}개 · 묶음 결과 합 ${rows.length}개(묶음 ${inputs.length}개).`;
  }
}
const flaky = rows.filter((r) => r.status === "flaky");
const failed = rows.filter((r) => r.status === "unexpected");
const sha = process.env.HEAD_SHA || process.env.GITHUB_SHA || "";
mkdirSync(outDir, { recursive: true });
if (parts.length > 1) writeFileSync(join(outDir, "e2e-results.json"), JSON.stringify(report));
writeFileSync(join(outDir, "flaky.json"), JSON.stringify({ sha, total: rows.length, flaky, failed }, null, 2));

const md = [
  `## 화면 시험 흔들림`,
  ``,
  ...(countBad ? [`**시험 수 대조 실패**: ${countBad}`, ``] : []),
  `전체 ${rows.length}${inputs.length > 1 ? `(묶음 ${inputs.length}개 합)` : ""} · 통과 ${rows.filter((r) => r.status === "expected").length} · **흔들림 ${flaky.length}** · 실패 ${failed.length}${sha ? ` · 커밋 ${sha.slice(0, 7)}` : ""}`,
  ``,
  ...(flaky.length
    ? [`흔들림 = 처음에 실패했다가 다시 해서 통과. 통과로 치지 말고 원인을 찾아 고친다(보고에 적기).`, ``,
       `| 시험 | 시도 | 처음 실패 내용 |`, `|---|---|---|`,
       ...flaky.map((r) => `| ${r.file}:${r.line} › ${r.title} | ${r.attempts} | ${(r.failures[0]?.error ?? "").replace(/\|/g, "\\|").slice(0, 200)} |`)]
    : [`흔들림 없음.`]),
  ...(failed.length ? [``, `### 실패(모든 시도 실패)`, ...failed.map((r) => `- ${r.file}:${r.line} › ${r.title} — ${r.failures.at(-1)?.error ?? ""}`)] : []),
  ``,
].join("\n");
writeFileSync(join(outDir, "flaky.md"), md);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
if (process.env.GITHUB_ACTIONS) for (const r of flaky) console.log(`::warning file=tests/e2e/${r.file},line=${r.line}::흔들림(시도 ${r.attempts}번): ${r.title}`);
console.log(md);
if (countBad) { console.error(`흔들림 집계: ${countBad}`); process.exit(1); }
