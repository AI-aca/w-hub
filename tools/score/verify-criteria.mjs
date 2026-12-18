#!/usr/bin/env node
// 세부 점수표(항목 171) 1회 대조(기계): docs/점수/기준표.json 을 만든 코드와 따로 다시 읽어 맞춰 본다. 결과를 docs/점수/대조기록.md 에 덧붙인다(지우거나 고치지 않음).
//   ① 출처 줄마다: 파일(또는 커밋:파일)이 있는가 · 적힌 줄 번호의 글에 인용 글자가 그대로 들어 있는가
//   ② 배점: 소분류 합 = 중분류 · 중분류 합 = 대분류 · 대분류 합 = 1000(따로 다시 더함)
//   ③ 대상 수: tools/score/targets.mjs 를 새 폴더에 다시 돌려 나온 수 = 기준표.json 의 수
//   돌리기: WHUB_TEST_SLOT=<자리> node tools/score/verify-criteria.mjs <새 out 폴더>
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const OUT = process.argv[2];
if (!OUT) { console.error("새 out 폴더를 주세요"); process.exit(2); }
const doc = JSON.parse(readFileSync(resolve(ROOT, "docs/점수/기준표.json"), "utf8"));
const commit = execFileSync("git", ["rev-parse", "--short=8", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
const rows = [];
const now = () => new Date().toISOString();
const add = (what, ok, detail) => rows.push({ what, ok, detail, at: now() });

// ① 출처
const read = (f, c) => {
  try { return c ? execFileSync("git", ["show", `${c}:${f}`], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "ignore"] }) : existsSync(resolve(ROOT, f)) ? readFileSync(resolve(ROOT, f), "utf8") : null; } catch { return null; }
};
const nodes = [];
const flat = (n) => { nodes.push(n); (n.kids ?? []).forEach(flat); };
doc.tree.forEach(flat);
for (const n of nodes) for (const x of n.src) {
  if (x.msg) { add(`${n.id} 출처 총괄 메시지 ${x.msg}「${x.q}」`, null, "파일이 아니어서 기계 대조 불가 — 2회(총괄)에서 확인"); continue; }
  const t = read(x.f, x.c);
  const where = `${x.c ? `${x.c}:` : ""}${x.f}:${x.line}`;
  if (t == null) { add(`${n.id} 출처 ${where} 파일 있음`, false, "파일을 읽지 못함"); continue; }
  const line = t.split(/\r?\n/)[x.line - 1] ?? "";
  add(`${n.id} 출처 ${where} 줄에「${x.q}」`, line.includes(x.q), line.includes(x.q) ? "글자 그대로 있음" : `그 줄: ${line.slice(0, 120)}`);
}
// ② 배점
const sum = (n) => (n.kids ?? []).reduce((a, k) => a + k.w, 0);
for (const n of nodes) if (n.kids) { const s = sum(n); add(`${n.id} 아래 배점 합 = ${n.w}`, Math.abs(s - n.w) < 1e-9, `합 ${s}`); }
const tot = doc.tree.reduce((a, n) => a + n.w, 0);
add("대분류 합 = 1000", Math.abs(tot - 1000) < 1e-9, `합 ${tot}`);
// ③ 대상 수
if (doc.targets) {
  execFileSync(process.execPath, [resolve(ROOT, "tools/score/targets.mjs"), OUT], { cwd: ROOT, env: process.env, stdio: ["ignore", "ignore", "inherit"] });
  const again = JSON.parse(readFileSync(resolve(OUT, "targets.json"), "utf8"));
  for (const c of doc.targets.counts) {
    const b = again.counts.find((x) => x.name === c.name);
    add(`대상 수 '${c.name.trim()}' = ${c.n ?? "확인 못 함"}`, b ? b.n === c.n : false, b ? `다시 뽑음 ${b.n ?? "확인 못 함"}(${again.at})` : "다시 뽑은 목록에 없음");
  }
} else add("대상 수", false, "기준표.json 에 대상 수가 없음");

const ok = rows.filter((r) => r.ok === true).length, bad = rows.filter((r) => r.ok === false).length, na = rows.filter((r) => r.ok === null).length;
const L = ["", `## 1회 대조(기계) — ${now()}`, "", `명령: \`WHUB_TEST_SLOT=<자리> node tools/score/verify-criteria.mjs <새 out>\` · 커밋 ${commit} · 대조한 기준표 커밋 ${doc.commit} · 만든 때 ${doc.made_at}`, "",
  `맞음 ${ok} · 어긋남 ${bad} · 기계로 못 봄 ${na}`, "", "| 번호 | 무엇을 대조 | 결과 | 자세히 | 때 |", "|---|---|---|---|---|",
  ...rows.map((r, i) => `| ${i + 1} | ${r.what.replace(/\|/g, "\\|")} | ${r.ok === true ? "맞음" : r.ok === false ? "**어긋남**" : "못 봄"} | ${String(r.detail).replace(/\|/g, "\\|")} | ${r.at} |`)];
const file = resolve(ROOT, "docs/점수/대조기록.md");
if (!existsSync(file)) appendFileSync(file, "# 세부 점수표 — 대조 기록 (항목 171)\n\n덧붙이기만 한다(지우거나 고쳐 쓰지 않음). 1회 = 일꾼 기계 대조, 2회 = 총괄, 3회 = 만든 과정을 모르는 다른 일꾼.\n");
appendFileSync(file, L.join("\n") + "\n");
console.log(`맞음 ${ok} · 어긋남 ${bad} · 기계로 못 봄 ${na} → docs/점수/대조기록.md`);
process.exit(bad ? 1 : 0);
