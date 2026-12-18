#!/usr/bin/env node
// 세부 점수표(항목 171) 기준 목록 만들기: tools/score/criteria.mjs → docs/점수/기준표.json · docs/점수/기준목록.md
//   출처 인용을 글자 그대로 찾는다. 못 찾으면 멈춘다(지어낸 출처를 막음).
//     저장소 파일(다른 가지는 git show 커밋:경로) → 줄 번호 · 총괄 홈 reports 파일(WHUB_REPORTS, 없으면 집 폴더/.orca/bots/w-hub/reports) → 줄 번호
//     총괄 메시지 → orca orchestration inbox(그 Run) 의 본문에 인용 글자가 있는가
//   배점 합(소→중→대→1000)이 맞지 않으면 멈춘다. 원장님 요구 점검 목록은 그 파일에서 '| 번호 |' 줄을 세어 줄마다 기준을 만든다(말씀 글자는 적지 않음).
//   돌리기: node tools/score/gen-criteria.mjs [targets.json]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { EQ_SRC, EXCLUDED, PROPOSALS, RULES, SCREEN_TOOL, TREE } from "./criteria.mjs";
import { BOTH, MACHINE, OWNER, SAME, SAME_WHY } from "./owner_rows.mjs";
import { BAD_SEEN, REPORTS, msgBody, ownerRows, seenKind } from "./sources.mjs";

const OWN_UNIT = "화면(주소 · 폭 1707 또는 390 · 상태 · 계정) 하나 — 폭마다 따로 한 건";
const OWN_JUDGE_UNIT = "화면(주소 · 폭 1707 또는 390 · 계정 — 한 센터만 맡은 계정 화면 포함) 하나 — 폭마다 따로 한 건";
const SAME_SRC = { 9: { msg: "msg_5bdf196454ea", q: "요구 9 · 17 · 23번은 S.X3(없앤 이름)과 같은 판정이다." }, 17: { msg: "msg_5bdf196454ea", q: "요구 9 · 17 · 23번은 S.X3(없앤 이름)과 같은 판정이다." } };
const SAME_SRC_REST = { msg: "msg_bb1aafde0e68", q: "화면 대조 대상이 아니면 어디서 재는지(다른 대분류의 기준 번호)를 적고, 없으면 만든다." };

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const head = execFileSync("git", ["rev-parse", "--short=8", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
const cache = new Map();
const textOf = (x) => {
  const k = x.r ? `r:${x.r}` : `${x.c ?? ""}:${x.f}`;
  if (!cache.has(k)) cache.set(k, x.r ? readFileSync(resolve(REPORTS, x.r), "utf8") : x.c ? execFileSync("git", ["show", `${x.c}:${x.f}`], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20 }) : readFileSync(resolve(ROOT, x.f), "utf8"));
  return cache.get(k);
};
const errs = [];
function resolveSrc(x) {
  if (x.msg) {
    const b = msgBody(x.msg);
    if (b == null) errs.push(`총괄 메시지를 못 찾음: ${x.msg}`);
    else if (!b.includes(x.q)) errs.push(`메시지 ${x.msg} 에 인용이 없음 「${x.q}」`);
    return { ...x };
  }
  const lines = textOf(x).split(/\r?\n/);
  const hits = lines.flatMap((l, i) => (l.includes(x.q) ? [i + 1] : []));
  if (!hits.length) errs.push(`인용을 못 찾음: ${x.r ? `reports/${x.r}` : `${x.c ? `${x.c}:` : ""}${x.f}`} 「${x.q}」`);
  // 인용한 줄 전체의 지문(sha256 앞 16자) — 1회 대조가 줄에 글이 덧붙은 변경도 잡게(총괄 msg_f553881130bd 다). 원장님 말씀 파일 줄도 있어 글자 대신 지문만 남김
  return { ...x, line: hits[0] ?? null, hits: hits.length, lineSha: hits.length ? createHash("sha256").update(lines[hits[0] - 1]).digest("hex").slice(0, 16) : null };
}
const EPS = 1e-9;
function walk(n, depth, parent) {
  const src = [...(n.src ?? []), ...(n.eq ? [EQ_SRC] : [])].map(resolveSrc);
  const out = { ...n, depth, parent, src, split: n.eq ? "총괄 결정(같게 나눔)" : n.p ? "일꾼 제안" : "" };
  if (!(n.src ?? []).length) errs.push(`${n.id}: 출처 없음`);
  if (n.checks) out.checks = n.checks.map((c) => {
    const o = { ...c, src: (c.src ?? []).map(resolveSrc) };
    if (c.countOf) { // 목록 파일의 수(손으로 적지 않음)
      const j = JSON.parse(textOf(c.countOf));
      const v = j[c.countOf.key];
      const k = Array.isArray(v) ? v.length : v && typeof v === "object" ? Object.keys(v).length : null;
      if (k == null) errs.push(`${c.id}: ${c.countOf.f} 에 ${c.countOf.key} 가 없음`);
      o.count = k;
      o.name = `${c.name} — ${c.countOf.what} ${k}개(${c.countOf.c}:${c.countOf.f} 의 ${c.countOf.key}, 이 명령이 셈)`;
    }
    return o;
  });
  if (n.ownerRows) {
    const rows = ownerRows(n.ownerRows), nos = rows.map((r) => r.no);
    if (new Set(nos).size !== nos.length) errs.push(`${n.id}: 요구 목록 줄 번호 겹침`);
    const groups = { MACHINE: Object.keys(MACHINE).map(Number), BOTH: Object.keys(BOTH).map(Number), OWNER, SAME: Object.keys(SAME).map(Number) };
    const seenIn = new Map();
    for (const [g, ks] of Object.entries(groups)) for (const k of ks) {
      if (!nos.includes(k)) errs.push(`${n.id}: owner_rows ${g} 의 ${k}번이 목록에 없음`);
      if (seenIn.has(k)) errs.push(`${n.id}: ${k}번이 ${seenIn.get(k)} 와 ${g} 두 갈래에 있음`);
      seenIn.set(k, g);
    }
    for (const k of groups.SAME) if (!SAME_WHY[k]) errs.push(`${n.id}: 같은 판정 ${k}번에 까닭(SAME_WHY) 없음`);
    out.ownerSame = rows.filter((r) => SAME[r.no]).map((r) => ({ no: r.no, line: r.line, seen: seenKind(r.seen), same: SAME[r.no], why: SAME_WHY[r.no] }));
    out.checks = rows.filter((r) => !SAME[r.no]).map(({ no, line, seen }) => {
      const base = { id: `${n.id}.${no}`, name: `요구 ${no}번`, row: no, rowLine: line, seen: seenKind(seen) };
      if (MACHINE[no]) return { ...base, unit: OWN_UNIT, how: MACHINE[no].how, pass: MACHINE[no].cond, kind: "machine", p: true };
      if (BOTH[no]) return { ...base, unit: OWN_UNIT, how: BOTH[no].how, pass: BOTH[no].cond, kind: "both", p: true };
      if (OWNER.includes(no)) return { ...base, unit: "원장님께 보인 화면 묶음 하나", how: "원장님 판정(총괄이 전달한 말씀 그대로)", pass: "좋다고 하심", kind: "owner" };
      return { ...base, unit: OWN_JUDGE_UNIT, how: "총괄 판정 칸(예/아니오 + 사진 + 판정 까닭)", pass: "예", kind: "judge" };
    });
    for (const r of rows) if (/^판정 안 함/.test(r.seen.trim()) && !OWNER.includes(r.no)) errs.push(`${n.id}.${r.no}: 본 결과가 '판정 안 함'으로 시작하는데 원장님 판정 칸이 아님`);
    for (const c of out.checks) if (c.kind === "machine" && BAD_SEEN.includes(c.seen)) errs.push(`${c.id}: 본 결과가 '${c.seen}'인데 기계 조건만 — 총괄 판정으로(총괄 msg_bb1aafde0e68 나 2)`);
    out.ownerCount = nos.length;
  }
  if (n.kids) {
    out.kids = n.kids.map((k) => walk(k, depth + 1, n.id));
    const sum = n.kids.reduce((a, k) => a + k.w, 0);
    if (Math.abs(sum - n.w) > EPS) errs.push(`${n.id}: 아래 배점 합 ${sum} ≠ ${n.w}`);
  } else if (!out.checks?.length) errs.push(`${n.id}: 아래 분류도 기준도 없음`);
  return out;
}
const tree = TREE.map((n) => walk(n, 1, null));
const total = TREE.reduce((a, n) => a + n.w, 0);
if (Math.abs(total - 1000) > EPS) errs.push(`대분류 합 ${total} ≠ 1000`);
const ids = new Set();
const each = (n, f) => { f(n); (n.kids ?? []).forEach((k) => each(k, f)); };
tree.forEach((n) => each(n, (x) => { for (const id of [x.id, ...(x.checks ?? []).map((c) => c.id)]) { if (ids.has(id)) errs.push(`번호 겹침 ${id}`); ids.add(id); } }));
const rules = RULES.map((r) => ({ ...r, src: r.src.map(resolveSrc) }));
const ruleIds = new Set(rules.map((r) => r.id));
for (const r of rules) if (ids.has(r.id)) errs.push(`규칙 번호 ${r.id} 가 분류 · 기준 번호와 겹침`);
const sameRows = []; tree.forEach((n) => each(n, (x) => { for (const r of x.ownerSame ?? []) { if (!ids.has(r.same) && !ruleIds.has(r.same)) errs.push(`요구 ${r.no}번의 같은 판정 ${r.same} 이 표 · 규칙에 없음`); sameRows.push({ what: `${x.id} 요구 ${r.no}번(목록 ${r.line}줄 · 본 결과 갈래 ${r.seen})`, why: `${r.same} 와 같은 판정 — 두 번 세지 않음: ${r.why}`, src: [SAME_SRC[r.no] ?? SAME_SRC_REST] }); } }));
const excluded = [...EXCLUDED, ...sameRows].map((e) => ({ ...e, src: e.src.map(resolveSrc) }));
// 화면 기준의 대상 단위에 두 폭이 다 적혔는가(R.widths)
const W = rules.find((r) => r.id === "R.widths")?.widths ?? [];
tree.filter((n) => n.id === "S").forEach((n) => each(n, (x) => { for (const c of x.checks ?? []) if (/^화면\(/.test(c.unit ?? "") && !W.every((w) => c.unit.includes(String(w)))) errs.push(`${c.id}: 화면 대상 단위에 폭 ${W.join(" · ")} 이 다 없음`); }));
const proposals = PROPOSALS.map((p) => ({ ...p, src: p.src.map(resolveSrc) }));
if (errs.length) { console.error(errs.join("\n")); process.exit(1); }

const tPath = process.argv[2];
const tAll = tPath && existsSync(tPath) ? JSON.parse(readFileSync(tPath, "utf8")) : null;
// 공개 저장소: 사이트·옮길 곳 글에 기관 이름이 들어 있어 번호로만 적는다(번호 = docs/feature-map.json legacy 에 처음 나온 차례). 이름이 든 목록은 out 폴더(targets.json)에만.
const anon = (b) => {
  if (!b || !tAll.legacy) return null;
  const sites = [...new Set(tAll.legacy.map((x) => x.site))], tos = [...new Set(tAll.legacy.map((x) => x.to))];
  return { bySite: b.bySite.map((x) => ({ site: `사이트 ${sites.indexOf(x.site) + 1}`, rows: x.rows })), byTo: b.byTo.map((x) => ({ to: `옮길 곳 ${tos.indexOf(x.to) + 1}`, menus: x.menus, rows: x.rows, guideTasks: x.guideTasks })) };
};
const targets = tAll ? { command: tAll.command, at: tAll.at, commit: tAll.commit, counts: tAll.counts, b1Order: anon(tAll.b1Order) } : null; // 수만(목록 전체는 out 폴더)
const outDir = resolve(ROOT, "docs/점수");
mkdirSync(outDir, { recursive: true });
writeFileSync(resolve(outDir, "기준표.json"), JSON.stringify({ made_at: new Date().toISOString(), commit: head, screen_tool: SCREEN_TOOL, total, rules, tree, excluded, proposals, targets }, null, 1) + "\n");

const fmt = (w) => (Number.isInteger(w) ? String(w) : w.toFixed(4).replace(/0+$/, "").replace(/\.$/, ""));
const esc = (t) => String(t).replace(/\|/g, "\\|");
const srcTxt = (x) => (x.msg ? `총괄 메시지 ${x.msg}「${x.q}」` : `${x.r ? `reports/${x.r}` : `${x.c ? `${x.c}:` : ""}${x.f}`}:${x.line}「${x.q}」`);
const L = ["# 세부 점수표 — 기준 목록 (항목 171)", "",
  `만든 명령: \`node tools/score/gen-criteria.mjs${tPath ? " <out>/targets.json" : ""}\` · 커밋 ${head} · 정의: \`tools/score/criteria.mjs\` · 화면 재는 도구 커밋 ${SCREEN_TOOL}`, "",
  "- 총점 1000. 대분류 넷 × 250. 소분류 점수 = 그 아래 잰 건 가운데 합격 비율 × 배점. 통과 · 폭 · 기록 규칙은 바로 아래 '표 전체 규칙'(기준표.json 의 rules 와 같음).",
  "", "## 표 전체 규칙", "", "| 번호 | 이름 | 규칙 | 출처 |", "|---|---|---|---|",
  ...rules.map((r) => `| ${r.id} | ${esc(r.name)} | ${esc(r.text)}${r.widths ? ` (폭: ${r.widths.join(" · ")})` : ""} | ${esc(r.src.map(srcTxt).join("<br>"))} |`), "",
  "- 출처: `파일:줄「인용」`(다른 가지 파일은 `커밋:파일:줄`, 총괄 홈 파일은 `reports/…:줄`, 총괄 메시지는 번호와 인용). 줄 번호는 인용 글자를 찾아 채운 값이고, 메시지 인용은 본문에 글자 그대로 있는지 만든 명령이 확인했다.",
  "- 나눔: **총괄 결정(같게 나눔)** = 출처에 그 배점이 없어 같게 나눔(총괄 msg_7e04a641bf72 마). **일꾼 제안** = 총괄 확정 전.",
  "- 분류·기준 수는 `node tools/score/count-criteria.mjs` 출력으로만 적는다.",
  (() => { // md 본문의 수는 손으로 적지 않는다 — 방금 쓴 기준표.json 을 count-criteria 가 센 값(총괄 msg_fe7f8339d953 가 2)
    const cc = JSON.parse(execFileSync(process.execPath, [resolve(ROOT, "tools/score/count-criteria.mjs"), "--json"], { cwd: ROOT, encoding: "utf8" }));
    const all = []; tree.forEach((n) => each(n, (x) => all.push(x)));
    const leaf = (d) => all.filter((x) => !x.kids && (d === 4 ? x.depth >= 4 : x.depth === d));
    const l2 = leaf(2), l3 = leaf(3), l4 = leaf(4);
    if (l2.length + l3.length + l4.length !== cc.sum.소) { console.error(`끝 분류 수 어긋남: 단계별 합 ${l2.length + l3.length + l4.length} ≠ count-criteria ${cc.sum.소}`); process.exit(1); }
    return `- 수(\`node tools/score/count-criteria.mjs\` 가 이 표에서 센 값 — 손으로 적지 않음): 대 ${cc.대} · 중 ${cc.sum.중} · 끝 분류(배점이 붙는 마지막 분류, 단계와 상관없이 아래 분류가 없는 분류) ${cc.sum.소} · 기준 ${cc.sum.기준}. 끝 분류를 아래 표의 단계로 나누면 '중' 줄 ${l2.length}(${l2.map((x) => x.id).join(" · ") || "없음"}) + '소' 줄 ${l3.length} + '소(아래)' 줄 ${l4.length}.`;
  })(), "",
  "| 번호 | 단계 | 이름 | 배점 | 배점 까닭 | 나눔 | 출처 |", "|---|---|---|---|---|---|---|"];
const lvl = ["", "대", "중", "소", "소(아래)"];
tree.forEach((n) => each(n, (x) => L.push(`| ${x.id} | ${lvl[x.depth] ?? "소(아래)"} | ${esc(x.name)} | ${fmt(x.w)} | ${esc(x.why ?? "")} | ${x.split} | ${esc(x.src.map(srcTxt).join("<br>"))} |`)));
L.push("", "## 기준(재는 것) — 한 건 = 기준 하나 × 대상 하나", "", "| 기준 번호 | 소분류 | 기준 | 한 건(대상 단위) | 어떻게 재는가 | 합격 조건 | 출처(기준에만 붙은 것) |", "|---|---|---|---|---|---|---|");
tree.forEach((n) => each(n, (x) => { for (const c of x.checks ?? []) L.push(`| ${c.id} | ${x.id} | ${esc(c.name)} | ${esc(c.unit)} | ${esc(c.how)} | ${esc(c.pass)} | ${esc((c.src ?? []).map(srcTxt).join("<br>"))} |`); }));
tree.forEach((n) => each(n, (x) => {
  if (!x.ownerRows) return;
  const by = (k) => x.checks.filter((c) => c.kind === k);
  const nm = (k) => by(k).map((c) => c.row).join(" · ") || "없음";
  L.push("", `## ${x.id} 원장님 요구 대조 — 줄마다`, "", `목록 파일(총괄 홈 reports/${x.ownerRows}, 공개 저장소에 올리지 않음)에서 센 줄 ${x.ownerCount}개('| 번호 |' 표 줄과 '번호. (날짜)' 목록 줄). 말씀 글자 · 본 결과 글자는 적지 않고 번호 · 갈래 · 조건만 적는다.`,
    "본 결과 갈래가 어김 · 안 풀림 · 판정 안 함인 줄은 기계 조건만으로 두지 않는다(만드는 명령이 멈춤 — 총괄 msg_bb1aafde0e68 나 2).", "",
    `- 총괄 판정 칸 ${by("judge").length}(미채점 = 불합격): ${nm("judge")}`,
    `- 원장님 판정 칸 ${by("owner").length}(합격 = 원장님이 좋다고 하심): ${nm("owner")}`,
    `- 기계 조건 + 총괄 판정 둘 다 ${by("both").length}: ${nm("both")}`,
    `- 기계로 잼(조건은 일꾼 제안, 총괄 확정 전) ${by("machine").length}: ${nm("machine")}`,
    `- 다른 기준 · 규칙과 같은 판정(따로 세지 않음, 아래 '넣지 않은 것') ${x.ownerSame.length}: ${x.ownerSame.map((r) => `${r.no} = ${r.same}`).join(" · ")}`, "",
    "| 번호 | 목록 줄 | 본 결과 갈래 | 갈래 | 기준 · 같은 판정 | 합격 조건 |", "|---|---|---|---|---|---|",
    ...[...x.checks.map((c) => ({ no: c.row, line: c.rowLine, seen: c.seen, kind: c.kind, at: c.id, pass: c.pass })), ...x.ownerSame.map((r) => ({ no: r.no, line: r.line, seen: r.seen, kind: "같은 판정", at: r.same, pass: "그 기준 · 규칙대로" }))]
      .sort((a, b) => a.no - b.no).map((r) => `| ${r.no} | ${r.line} | ${r.seen} | ${r.kind} | ${r.at} | ${esc(r.pass)} |`));
}));
L.push("", "## 대상 수(명령을 돌려 나온 값)", "");
if (targets) {
  L.push(`명령: \`${targets.command}\` · 때 ${targets.at} · 커밋 ${targets.commit}`, "", "| 대상 | 수 | 뽑은 곳 |", "|---|---|---|");
  for (const t of targets.counts) L.push(`| ${t.name} | ${t.n ?? "확인 못 함"} | ${esc(t.from)} |`);
  if (targets.b1Order) {
    L.push("", "### 기능 B1 잴 수단을 만드는 차례(총괄 msg_7e04a641bf72 자) — 줄이 많은 곳부터(차례 매김은 일꾼 제안)", "",
      "사이트·옮길 곳 이름에 기관 이름이 들어 있어 번호로 적는다(번호 = docs/feature-map.json legacy 에 처음 나온 차례). 잴 수단 없는 단계 다섯(넣기 · 저장 · 다시 열어 값 확인 · 고치기 · 지우기 또는 되돌리기) × 줄 수가 그곳의 불합격 건이다.", "",
      "| 차례 | 사이트 | 기능 지도 줄 | 잴 수단 없는 건(× 5) |", "|---|---|---|---|", ...targets.b1Order.bySite.map((x, i) => `| ${i + 1} | ${x.site} | ${x.rows} | ${x.rows * 5} |`), "",
      "| 차례 | 옮길 곳 | 메뉴(menu.ts 열쇠) | 기능 지도 줄 | 그 메뉴의 사용 안내 일 |", "|---|---|---|---|---|", ...targets.b1Order.byTo.map((x, i) => `| ${i + 1} | ${x.to} | ${x.menus.join(" · ") || "못 찾음"} | ${x.rows} | ${x.guideTasks} |`));
  }
} else L.push("확인 못 함(targets.json 없음).");
L.push("", "## 출처에 있으나 넣지 않은 것", "");
for (const e of excluded) L.push(`- **${e.what}** — ${e.why} (${e.src.map(srcTxt).join(", ")})`);
L.push("", "## 일꾼 제안(총괄 확정 전 — 본표 밖)", "");
for (const p of proposals) L.push(`- **${p.id}** ${p.text} (관련: ${p.src.map(srcTxt).join(", ")})`);
writeFileSync(resolve(outDir, "기준목록.md"), L.join("\n") + "\n");
console.log(`기준표 만듦 · 합 ${total} → docs/점수/기준목록.md · 기준표.json (수는 node tools/score/count-criteria.mjs)`);
