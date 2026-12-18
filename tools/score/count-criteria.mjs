#!/usr/bin/env node
// 세부 점수표(항목 171) 분류·기준 수 세기 — docs/점수/기준표.json 에서만 센다(보고 글의 수는 이 출력만 쓴다).
//   돌리기: node tools/score/count-criteria.mjs [--json]
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
export function countTree(doc) {
  const byBig = {};
  for (const big of doc.tree) {
    const c = { 중: 0, 소: 0, 기준: 0, 배점0_소: 0, 같게나눔_소: 0, 일꾼제안_분류: 0 };
    const walk = (n, depth) => {
      if (depth === 2) c.중++;
      const leaf = !n.kids;
      if (depth >= 2 && n.p) c.일꾼제안_분류++;
      if (leaf) { c.소++; c.기준 += (n.checks ?? []).length; if (n.w === 0) c.배점0_소++; if (n.eq) c.같게나눔_소++; }
      (n.kids ?? []).forEach((k) => walk(k, depth + 1));
    };
    (big.kids ?? []).forEach((k) => walk(k, 2));
    byBig[`${big.id} ${big.name}`] = c;
  }
  const sum = Object.values(byBig).reduce((a, c) => { for (const k of Object.keys(c)) a[k] = (a[k] ?? 0) + c[k]; return a; }, {});
  return { 대: doc.tree.length, byBig, sum };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const doc = JSON.parse(readFileSync(resolve(ROOT, "docs/점수/기준표.json"), "utf8"));
  const r = countTree(doc);
  if (process.argv.includes("--json")) console.log(JSON.stringify(r));
  else {
    console.log(`기준표.json(커밋 ${doc.commit}, 만든 때 ${doc.made_at}) — 대 ${r.대} · 중 ${r.sum.중} · 소(배점이 붙는 마지막 분류) ${r.sum.소} · 기준 ${r.sum.기준}`);
    for (const [k, c] of Object.entries(r.byBig)) console.log(`  ${k}: 중 ${c.중} · 소 ${c.소} · 기준 ${c.기준} · 배점 0(문턱) 소 ${c.배점0_소} · 같게 나눈 소 ${c.같게나눔_소} · 일꾼 제안 분류 ${c.일꾼제안_분류}`);
  }
}
