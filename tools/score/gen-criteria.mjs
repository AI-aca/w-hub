#!/usr/bin/env node
// 세부 점수표(항목 171) 기준 목록 만들기: tools/score/criteria.mjs → docs/점수/기준표.json · docs/점수/기준목록.md
//   출처 인용을 그 파일(다른 가지 파일은 git show 커밋:경로)에서 글자 그대로 찾아 줄 번호를 채운다. 못 찾으면 멈춘다(지어낸 출처를 막음).
//   배점 합(소→중→대→1000)이 맞지 않으면 멈춘다. 대상 수는 tools/score/targets.mjs 가 돌려 나온 값(targets.json)이 있으면 같이 적는다.
//   돌리기: node tools/score/gen-criteria.mjs [targets.json]
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PROPOSALS, TREE } from "./criteria.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const head = execFileSync("git", ["rev-parse", "--short=8", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
const cache = new Map();
const textOf = (f, c) => {
  const k = `${c ?? ""}:${f}`;
  if (!cache.has(k)) cache.set(k, c ? execFileSync("git", ["show", `${c}:${f}`], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20 }) : readFileSync(resolve(ROOT, f), "utf8"));
  return cache.get(k);
};
const errs = [];
function resolveSrc(x) {
  if (x.msg) return { ...x };
  const lines = textOf(x.f, x.c).split("\n");
  const hits = lines.flatMap((l, i) => (l.includes(x.q) ? [i + 1] : []));
  if (!hits.length) errs.push(`인용을 못 찾음: ${x.c ? `${x.c}:` : ""}${x.f} 「${x.q}」`);
  return { ...x, line: hits[0] ?? null, hits: hits.length };
}
const EPS = 1e-9;
function walk(n, depth, parent) {
  const out = { ...n, depth, parent, src: (n.src ?? []).map(resolveSrc) };
  if (!(n.src ?? []).length && !n.p) errs.push(`${n.id}: 출처 없음(일꾼 제안 표시도 없음)`);
  if (n.kids) {
    out.kids = n.kids.map((k) => walk(k, depth + 1, n.id));
    const sum = n.kids.reduce((a, k) => a + k.w, 0);
    if (Math.abs(sum - n.w) > EPS) errs.push(`${n.id}: 아래 배점 합 ${sum} ≠ ${n.w}`);
  }
  return out;
}
const tree = TREE.map((n) => walk(n, 1, null));
const total = TREE.reduce((a, n) => a + n.w, 0);
if (Math.abs(total - 1000) > EPS) errs.push(`대분류 합 ${total} ≠ 1000`);
const ids = new Set();
const each = (n, f) => { f(n); (n.kids ?? []).forEach((k) => each(k, f)); };
tree.forEach((n) => each(n, (x) => { if (ids.has(x.id)) errs.push(`번호 겹침 ${x.id}`); ids.add(x.id); }));
if (errs.length) { console.error(errs.join("\n")); process.exit(1); }

const tPath = process.argv[2];
const tAll = tPath && existsSync(tPath) ? JSON.parse(readFileSync(tPath, "utf8")) : null;
const targets = tAll ? { command: tAll.command, at: tAll.at, commit: tAll.commit, counts: tAll.counts } : null; // 수만(목록 전체는 out 폴더)
const outDir = resolve(ROOT, "docs/점수");
mkdirSync(outDir, { recursive: true });
writeFileSync(resolve(outDir, "기준표.json"), JSON.stringify({ made_at: new Date().toISOString(), commit: head, total, tree, proposals: PROPOSALS, targets }, null, 1) + "\n");

const fmt = (w) => (Number.isInteger(w) ? String(w) : w.toFixed(4).replace(/0+$/, ""));
const srcTxt = (x) => (x.msg ? `총괄 메시지 ${x.msg}「${x.q}」` : `${x.c ? `${x.c}:` : ""}${x.f}:${x.line}「${x.q}」`);
const L = ["# 세부 점수표 — 기준 목록 (항목 171, 초안)", "",
  `만든 명령: \`node tools/score/gen-criteria.mjs${tPath ? " <out>/targets.json" : ""}\` · 커밋 ${head} · 정의: \`tools/score/criteria.mjs\``, "",
  "- 총점 1000. 대분류 넷 × 250. 소분류 점수 = 그 아래 잰 건 가운데 합격 비율 × 배점. 소분류 하나라도 만점이 아니면 그 소분류·중분류·대분류 불합격. 잴 수단 없음 = 불합격.",
  "- 출처: `파일:줄「인용」`(다른 가지 파일은 `커밋:파일:줄`) — 줄 번호는 인용 글자를 찾아 채운 값. 총괄 메시지는 파일이 아니어서 1회(기계) 대조에서 줄을 볼 수 없음.",
  "- **일꾼 제안** = 출처에 그 배점·나눔이 없어 일꾼이 정한 것(아래 '일꾼 제안' 절에도 모음). 총괄 확정 전.", "",
  "| 번호 | 단계 | 이름 | 배점 | 배점 까닭 | 일꾼 제안 | 출처 |", "|---|---|---|---|---|---|---|"];
const lvl = ["", "대", "중", "소"];
tree.forEach((n) => each(n, (x) => L.push(`| ${x.id} | ${lvl[x.depth] ?? "기준"} | ${x.name} | ${fmt(x.w)} | ${x.why} | ${x.p ? "예" : ""} | ${x.src.map(srcTxt).join("<br>").replace(/\|/g, "\\|")} |`)));
L.push("", "## 소분류마다 재는 것", "", "| 소분류 | 한 건(대상 단위) | 어떻게 재는가 | 합격 조건 |", "|---|---|---|---|");
tree.forEach((n) => each(n, (x) => { if (x.unit) L.push(`| ${x.id} ${x.name} | ${x.unit} | ${x.how.replace(/\|/g, "\\|")} | ${x.pass.replace(/\|/g, "\\|")} |`); }));
L.push("", "## 대상 수(명령을 돌려 나온 값)", "");
if (targets) {
  L.push(`명령: \`${targets.command}\` · 때 ${targets.at} · 커밋 ${targets.commit}`, "", "| 대상 | 수 | 뽑은 곳 |", "|---|---|---|");
  for (const t of targets.counts) L.push(`| ${t.name} | ${t.n ?? "확인 못 함"} | ${t.from} |`);
} else L.push("확인 못 함(targets.json 없음).");
L.push("", "## 일꾼 제안(출처 없음 — 본표에 섞지 않은 것)", "");
for (const p of PROPOSALS) L.push(`- **${p.id}** ${p.text}${p.src.length ? ` (관련: ${p.src.map(srcTxt).join(", ")})` : " (출처 없음)"}`);
writeFileSync(resolve(outDir, "기준목록.md"), L.join("\n") + "\n");
console.log(`기준 ${ids.size}개(대 ${tree.length}) · 합 ${total} → docs/점수/기준목록.md · 기준표.json`);
