#!/usr/bin/env node
// 세부 점수표(항목 171) 1회 대조(기계): docs/점수/기준표.json 을 만든 코드와 따로 다시 읽어 맞춰 본다. 결과를 docs/점수/대조기록.md 에 덧붙인다(지우거나 고치지 않음).
//   ① 출처마다: 저장소 파일(또는 커밋:파일)·총괄 홈 reports 파일은 적힌 줄에 인용 글자가 그대로 있는가 · 총괄 메시지는 본문에 인용 글자가 있는가
//   ② 배점: 아래 합 = 위(따로 다시 더함) · 대분류 합 = 1000 · 같게 나눈 분류는 형제끼리 배점이 같은가
//   ③ 수: 이 파일이 따로 센 분류·기준 수 = count-criteria.mjs 출력 = 기준목록.md 본표에서 센 수 (= --reported 로 준 보고한 수)
//   ④ 원장님 요구 대조: 목록 파일에서 다시 센 줄 수·번호('| 번호 |' 표 줄 + '번호. (날짜)' 목록 줄) = 기준표의 줄 + 같은 판정 줄 · 같은 판정이 가리키는 기준 · 규칙이 있음
//      · '본 결과'(총괄 msg_bb1aafde0e68 다)가 어김 · 안 풀림 · 판정 안 함인 줄은 기계 조건만이 아님 · '판정 안 함'으로 시작하는 줄은 원장님 판정 칸
//   ⑤ 대상 수: tools/score/targets.mjs 를 새 폴더에 다시 돌려 나온 수 = 기준표.json 의 수
//   ⑥ 빠짐 대조(총괄 msg_5bdf196454ea): docs/품질_기준.md 의 표 줄 전부와 2절·4절·7절·9절의 글 줄마다, 재는 도구(커밋 80061e6c tools/ui-score-calc.mjs)의 깎는 줄마다
//      기준표의 어느 분류·기준 또는 '넣지 않은 것'이 그 줄을 출처로 대는가. 대는 것이 없으면 어긋남(= 멈춤)
//      + 총괄 확정 기준(총괄 홈 reports/ui/Kz4Pm8Tq2Wd7Rx5.md)의 '- ' · '번호. ' 줄마다(바꾼 기록 절 빼고 — 총괄 msg_bb1aafde0e68 다) — 규칙(rules)의 출처도 대는 것으로 셈
//   ⑦ 규칙: 배점 0 분류의 까닭에 '불합격' · 화면 기준과 U.E1 · E2 · E4 · E5 대상 단위에 R.widths 의 폭이 다 있음 · docs/점수 의 기록 셋은 git 이력에서 지운 줄 0 · docs/점수 아래 사진 0
//   ⑧ 글(총괄 msg_fe7f8339d953 라): 기준마다 이름과 합격 조건이 같은 것을 말하는가(합격 조건이 짧은 판정 말이 아니면 이름과 겹치는 낱말이 있어야 함) · 기준목록.md 본문의 수 = count-criteria 가 센 수
//   잰 값(맞음 · 어긋남에 넣지 않음): 기준표 판(커밋)마다 대조기록.md 의 1회 · 2회 · 3회 절 수 — S.W6 이 쓰는 값
//   돌리기: WHUB_TEST_SLOT=<자리> node tools/score/verify-criteria.mjs <새 out 폴더> [--reported <보고한 수 json 파일>] [--dry]
//   --dry = 대조기록.md 에 덧붙이지 않고 어긋난 줄만 찍음(커밋 전 미리 보기 — 기록으로 치지 않음)
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { REPORTS, msgBody } from "./sources.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const OUT = process.argv[2];
if (!OUT) { console.error("새 out 폴더를 주세요"); process.exit(2); }
const ri = process.argv.indexOf("--reported");
const reported = ri > 0 ? JSON.parse(readFileSync(process.argv[ri + 1], "utf8")) : null;
const doc = JSON.parse(readFileSync(resolve(ROOT, "docs/점수/기준표.json"), "utf8"));
const commit = execFileSync("git", ["rev-parse", "--short=8", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
const rows = [];
const now = () => new Date().toISOString();
const add = (what, ok, detail) => rows.push({ what, ok, detail, at: now() });

// ① 출처
const read = (x) => {
  try {
    if (x.r) return readFileSync(resolve(REPORTS, x.r), "utf8");
    if (x.c) return execFileSync("git", ["show", `${x.c}:${x.f}`], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "ignore"] });
    return existsSync(resolve(ROOT, x.f)) ? readFileSync(resolve(ROOT, x.f), "utf8") : null;
  } catch { return null; }
};
const nodes = [];
const flat = (n) => { nodes.push(n); (n.kids ?? []).forEach(flat); };
doc.tree.forEach(flat);
const srcList = [
  ...nodes.flatMap((n) => n.src.map((x) => [n.id, x])),
  ...nodes.flatMap((n) => (n.checks ?? []).flatMap((c) => (c.src ?? []).map((x) => [c.id, x]))),
  ...doc.excluded.flatMap((e) => e.src.map((x) => [`넣지 않은 것 '${e.what}'`, x])),
  ...doc.proposals.flatMap((p) => p.src.map((x) => [`제안 ${p.id}`, x])),
  ...(doc.rules ?? []).flatMap((r) => r.src.map((x) => [`규칙 ${r.id}`, x])),
];
for (const [id, x] of srcList) {
  if (x.msg) {
    const b = msgBody(x.msg);
    add(`${id} 출처 총괄 메시지 ${x.msg} 본문에「${x.q}」`, b != null && b.includes(x.q), b == null ? "메시지를 못 찾음" : b.includes(x.q) ? "글자 그대로 있음" : "본문에 없음");
    continue;
  }
  const t = read(x);
  const where = `${x.r ? `reports/${x.r}` : `${x.c ? `${x.c}:` : ""}${x.f}`}:${x.line}`;
  if (t == null) { add(`${id} 출처 ${where} 파일 있음`, false, "파일을 읽지 못함"); continue; }
  const line = t.split(/\r?\n/)[x.line - 1] ?? "";
  add(`${id} 출처 ${where} 줄에「${x.q}」`, line.includes(x.q), line.includes(x.q) ? "글자 그대로 있음" : `그 줄: ${line.slice(0, 120)}`);
  // 줄 전체가 만들 때와 같은가(줄 끝에 글을 덧붙인 변경도 잡음 — 총괄 msg_f553881130bd 다). 지문은 만드는 명령이 적은 sha256 앞 16자
  const sha = createHash("sha256").update(line).digest("hex").slice(0, 16);
  add(`${id} 출처 ${where} 줄 전체가 만들 때와 같음(지문)`, !!x.lineSha && sha === x.lineSha, x.lineSha ? (sha === x.lineSha ? "같음" : `지문 다름(만들 때 ${x.lineSha} · 지금 ${sha})`) : "만들 때 지문 없음");
}
// ② 배점
const sum = (n) => (n.kids ?? []).reduce((a, k) => a + k.w, 0);
for (const n of nodes) if (n.kids) {
  const s = sum(n);
  add(`${n.id} 아래 배점 합 = ${n.w}`, Math.abs(s - n.w) < 1e-9, `합 ${s}`);
  const eq = n.kids.filter((k) => k.eq);
  if (eq.length) add(`${n.id} 아래 같게 나눈 ${eq.length}개 배점이 서로 같음`, eq.every((k) => Math.abs(k.w - eq[0].w) < 1e-9), eq.map((k) => `${k.id} ${k.w}`).join(" · "));
}
const tot = doc.tree.reduce((a, n) => a + n.w, 0);
add("대분류 합 = 1000", Math.abs(tot - 1000) < 1e-9, `합 ${tot}`);
// ③ 수 — 세 곳(이 파일이 따로 셈 · count-criteria 출력 · 기준목록.md 본표)
const mine = { 대: doc.tree.length, 중: 0, 소: 0, 기준: 0 };
const walk = (n, d) => { if (d === 2) mine.중++; if (!n.kids) { mine.소++; mine.기준 += (n.checks ?? []).length; } (n.kids ?? []).forEach((k) => walk(k, d + 1)); };
doc.tree.forEach((b) => b.kids.forEach((k) => walk(k, 2)));
const cc = JSON.parse(execFileSync(process.execPath, [resolve(ROOT, "tools/score/count-criteria.mjs"), "--json"], { cwd: ROOT, encoding: "utf8" }));
const md = readFileSync(resolve(ROOT, "docs/점수/기준목록.md"), "utf8").split(/\r?\n/);
const mdMain = md.filter((l) => /^\| [A-Z][\w.]* \| (대|중|소|소\(아래\)) \|/.test(l));
const mdIds = new Set(mdMain.map((l) => l.split(" | ")[0].slice(2)));
const leafIds = nodes.filter((n) => !n.kids).map((n) => n.id);
const mdCount = { 대: mdMain.filter((l) => / \| 대 \|/.test(l)).length, 중: mdMain.filter((l) => / \| 중 \|/.test(l)).length, 소: leafIds.filter((id) => mdIds.has(id)).length,
  기준: (() => { // '## 기준(재는 것)' 표의 줄 + 요구 대조 절에 적힌 줄 수(세 갈래 합)
    const a = md.findIndex((l) => l.startsWith("## 기준(재는 것)")), b = md.findIndex((l, i) => i > a && l.startsWith("## "));
    return md.slice(a + 1, b).filter((l) => l.startsWith("| ") && !l.startsWith("| 기준 번호")).length; // 요구 대조 줄도 이 표에 줄마다 있음
  })() };
for (const k of ["대", "중", "소", "기준"]) {
  const c = k === "대" ? cc.대 : cc.sum[k];
  add(`${k} 수: 따로 셈 ${mine[k]} = count-criteria ${c} = 기준목록.md ${mdCount[k]}${reported ? ` = 보고 ${reported[k]}` : ""}`, mine[k] === c && c === mdCount[k] && (!reported || reported[k] === c), `따로 ${mine[k]} · 명령 ${c} · md ${mdCount[k]}${reported ? ` · 보고 ${reported[k]}` : " · 보고한 수 안 줌"}`);
}
// ④ 원장님 요구 대조 — 목록 파일을 여기서 따로 읽음(만든 코드의 읽기와 따로)
const ruleIds = new Set((doc.rules ?? []).map((r) => r.id)), allIds = new Set([...nodes.map((x) => x.id), ...nodes.flatMap((x) => (x.checks ?? []).map((c) => c.id))]);
const ownerFile = (rel) => readFileSync(resolve(REPORTS, rel), "utf8").split(/\r?\n/).flatMap((l) => {
  let m = /^\|\s*(\d+)\s*\|/.exec(l); if (m) { const c = l.split("|"); return [{ no: Number(m[1]), seen: (c[c.length - 2] ?? "").trim() }]; }
  m = /^(\d+)\.\s*\(\d{4}-\d{2}-\d{2}\)/.exec(l); if (m) { const k = l.indexOf("본 결과:"); return [{ no: Number(m[1]), seen: k >= 0 ? l.slice(k + 6).trim() : "" }]; }
  return [];
});
for (const n of nodes.filter((x) => x.ownerRows)) {
  const file = ownerFile(n.ownerRows), nos = file.map((r) => r.no);
  const got = [...n.checks.map((c) => Number(c.id.split(".").pop())), ...(n.ownerSame ?? []).map((r) => r.no)].sort((a, b) => a - b);
  add(`${n.id} 목록 파일 줄 수 = 기준표 줄 + 같은 판정 줄`, nos.length === got.length && [...nos].sort((a, b) => a - b).every((x, i) => x === got[i]), `파일 ${nos.length}줄(가장 큰 번호 ${Math.max(...nos)}) · 기준표 ${n.checks.length}줄 + 같은 판정 ${(n.ownerSame ?? []).length}줄`);
  for (const r of n.ownerSame ?? []) {
    add(`${n.id} 요구 ${r.no}번 같은 판정 ${r.same} 이 기준표 · 규칙에 있음`, allIds.has(r.same) || ruleIds.has(r.same), allIds.has(r.same) ? "기준표에 있음" : ruleIds.has(r.same) ? "규칙에 있음" : "없음");
    add(`${n.id} 요구 ${r.no}번이 '넣지 않은 것'에 적힘`, doc.excluded.some((e) => e.what.startsWith(`${n.id} 요구 ${r.no}번(`)), r.why ?? "");
  }
  for (const r of file) {
    const c = n.checks.find((x) => Number(x.id.split(".").pop()) === r.no), same = (n.ownerSame ?? []).find((x) => x.no === r.no);
    const kind = c ? c.kind : same ? `같은 판정 ${same.same}` : "없음";
    if (/어김|안 풀림|판정 안 함/.test(r.seen)) {
      const sameCheck = same && nodes.flatMap((x) => x.checks ?? []).find((x) => x.id === same.same || x.id.startsWith(`${same.same}.`));
      const machineOnly = c ? c.kind === "machine" : sameCheck ? !/잴 수단 없음|판정|아직 안 돌림/.test(sameCheck.how) : false;
      add(`${n.id} 요구 ${r.no}번 본 결과가 어김 · 안 풀림 · 판정 안 함 → 기계 조건만이 아님`, !machineOnly && kind !== "없음", kind);
    }
    if (/^판정 안 함/.test(r.seen)) add(`${n.id} 요구 ${r.no}번 본 결과 '판정 안 함' → 원장님 판정 칸`, c?.kind === "owner", kind);
  }
}
// ⑤ 대상 수
if (doc.targets) {
  execFileSync(process.execPath, [resolve(ROOT, "tools/score/targets.mjs"), OUT], { cwd: ROOT, env: process.env, stdio: ["ignore", "ignore", "inherit"] });
  const again = JSON.parse(readFileSync(resolve(OUT, "targets.json"), "utf8"));
  for (const c of doc.targets.counts) {
    const b = again.counts.find((x) => x.name === c.name);
    add(`대상 수 '${c.name.trim()}' = ${c.n ?? "확인 못 함"}`, b ? b.n === c.n : false, b ? `다시 뽑음 ${b.n ?? "확인 못 함"}(${again.at})` : "다시 뽑은 목록에 없음");
  }
} else add("대상 수", false, "기준표.json 에 대상 수가 없음");

// ⑥ 빠짐 대조
{
  const keyOf = (x) => (x.r ? `r:${x.r}` : `${x.c ?? ""}:${x.f}`);
  const cited = new Map(); // "열쇠#줄" → 대는 것들
  for (const [id, x] of srcList) if (!x.msg && x.line) { const k = `${keyOf(x)}#${x.line}`; cited.set(k, [...(cited.get(k) ?? []), id]); }
  const need = (key, lines, pick, label) => {
    for (const [no, why] of pick(lines)) {
      const by = cited.get(`${key}#${no}`) ?? [];
      add(`빠짐 대조 ${label}:${no} (${why}) 를 대는 분류·기준·넣지 않은 것`, by.length > 0, by.length ? [...new Set(by)].join(" · ") : `없음 — 그 줄: ${lines[no - 1].slice(0, 100)}`);
    }
  };
  const QL = readFileSync(resolve(ROOT, "docs/품질_기준.md"), "utf8").split(/\r?\n/);
  need(":docs/품질_기준.md", QL, (ls) => {
    const out = []; let sec = 0, fence = false;
    const sep = (l) => /^\|[\s:|-]+\|$/.test(l);
    ls.forEach((l, i) => {
      const h = /^## (\d+)\./.exec(l); if (h) sec = Number(h[1]);
      if (l.startsWith("```")) { fence = !fence; return; }
      if (fence) { if (l.trim()) out.push([i + 1, `${sec}절 코드 블록 줄`]); return; } // 코드 블록 안(8절 점수표 틀 174~185)도 대조(총괄 msg_e4f117a06902 다)
      if (!l.trim() || l.startsWith("#") || sep(l)) return;
      if (l.startsWith("|")) { if (!sep(ls[i + 1] ?? "")) out.push([i + 1, `${sec}절 표 줄`]); return; } // 머리 줄(다음 줄이 구분선)은 뺌
      out.push([i + 1, sec ? `${sec}절 글 줄` : "머리 글 줄"]); // 모든 절의 글 줄 · 머리 '>' 줄(총괄 msg_68dc15daa130 8 — 1 · 3 · 5 · 6 · 8절도)
    });
    return out;
  }, "docs/품질_기준.md");
  const PL = readFileSync(resolve(REPORTS, "ui/Kz4Pm8Tq2Wd7Rx5.md"), "utf8").split(/\r?\n/);
  need("r:ui/Kz4Pm8Tq2Wd7Rx5.md", PL, (ls) => { let on = true; return ls.flatMap((l, i) => { if (/^## /.test(l)) on = !l.startsWith("## 바꾼 기록"); return on && /^(- |\d+\. )/.test(l) ? [[i + 1, "총괄 확정 기준 줄"]] : []; }); }, "reports/ui/Kz4Pm8Tq2Wd7Rx5.md");
  const CL = execFileSync("git", ["show", "80061e6c:tools/ui-score-calc.mjs"], { cwd: ROOT, encoding: "utf8" }).split(/\r?\n/);
  const CUT = /\b[A-Z]t? -= |Math\.max\(0, [A-Z] - |instant\.push|unscored\.push|const unscored =|add\("잴 수 없음"|\b[A-Z] \+= |(?<!let )\bE = 0;/; // 'let E = 0' 은 처음 값(깎는 줄 아님)
  need("80061e6c:tools/ui-score-calc.mjs", CL, (ls) => ls.flatMap((l, i) => (CUT.test(l) ? [[i + 1, "깎는·더하는·불합격·미채점 줄"]] : [])), "80061e6c:tools/ui-score-calc.mjs");
  // 총괄 msg_68dc15daa130 8: RULE · JUDGE 항목 줄, crossScreens out.push 줄, 판정을 모으는 줄, 머리 주석 줄도 줄마다 댐
  const block = (ls, head) => { const a = ls.findIndex((l) => l.startsWith(head)); const b = ls.findIndex((l, i) => i > a && l.startsWith("};")); return [a, b]; };
  const [ra, rb] = block(CL, "export const RULE = {"), [ja, jb] = block(CL, "export const JUDGE = {");
  need("80061e6c:tools/ui-score-calc.mjs", CL, (ls) => ls.flatMap((l, i) => {
    if (i > ra && i < rb && /^\s+[A-Z_]+:/.test(l)) return [[i + 1, "RULE 항목 줄"]];
    if (i > ja && i < jb && /^\s+J\d:/.test(l)) return [[i + 1, "JUDGE 항목 줄"]];
    if (/\bout\.push\(/.test(l)) return [[i + 1, "crossScreens out.push 줄"]];
    if (/^\s+const (low|verdict) = /.test(l)) return [[i + 1, "판정 모으는 줄"]];
    if (i < ra && /^\/\/ /.test(l)) return [[i + 1, "머리 주석 줄"]];
    return [];
  }), "80061e6c:tools/ui-score-calc.mjs");
}

// ⑦ 규칙
for (const n of nodes.filter((x) => x.w === 0)) add(`${n.id} 배점 0 분류의 까닭에 '불합격'`, /불합격/.test(n.why ?? ""), n.why ?? "까닭 없음");
const R = (doc.rules ?? []).find((r) => r.id === "R.pass");
add("규칙 R.pass 가 기준표.json 에 있고 '불합격'이 적힘", !!R && /불합격/.test(R.text), R ? R.text.slice(0, 80) : "없음");
const Wd = (doc.rules ?? []).find((r) => r.id === "R.widths")?.widths ?? [];
add("규칙 R.widths 의 폭 = 1707 · 390", Wd.join(",") === "1707,390", Wd.join(",") || "없음");
for (const n of nodes.filter((x) => /^U\.E[1-5][a-z]?$/.test(x.id))) for (const c of n.checks ?? []) if (c.id !== "U.E3a.base") add(`${c.id} 사용자 편의 대상 단위에 폭 ${Wd.join(" · ")}(총괄 msg_fe7f8339d953 가 4 · msg_68dc15daa130 3)`, Wd.length > 0 && Wd.every((w) => c.unit.includes(String(w))), c.unit);
for (const n of nodes.filter((x) => x.id.startsWith("S"))) for (const c of n.checks ?? []) if (/^(화면|보기 표가 있는 화면)\(/.test(c.unit ?? "")) add(`${c.id} 화면 대상 단위에 폭 ${Wd.join(" · ")}`, Wd.length > 0 && Wd.every((w) => c.unit.includes(String(w))), c.unit);
for (const f of ["docs/점수/쳐낸기록.md", "docs/점수/바꾼기록.md", "docs/점수/대조기록.md"]) {
  const log = execFileSync("git", ["-c", "core.quotepath=false", "log", "-p", "--format=", "--", f], { cwd: ROOT, encoding: "utf8", maxBuffer: 256 << 20 }).split(/\r?\n/);
  const del = log.filter((l) => l.startsWith("-") && !/^--- (a\/|\/dev\/null)/.test(l)); // 파일 머리 줄만 뺌 — 지운 줄의 글이 '--' 로 시작해도 셈(총괄 msg_f553881130bd 다)
  add(`${f} git 이력에서 지운 줄 0(덧붙이기만)`, del.length === 0, del.length ? `지운 줄 ${del.length}: ${del[0].slice(0, 80)}` : "지운 줄 0");
}
{ // S.W10: 쳐낸기록 번호가 1부터 빈 곳 없이 이어짐 · 올린 기준표.json 판마다 대조기록.md 에 그 판의 1회 대조 절(총괄 msg_68dc15daa130 7 — 지운 줄 0 만이 아니라 판마다 덧붙었는지)
  const cutRows = readFileSync(resolve(ROOT, "docs/점수/쳐낸기록.md"), "utf8").split(/\r?\n/).filter((l) => /^\| \d+ \|/.test(l));
  const cut = cutRows.map((l) => Number(/^\| (\d+) \|/.exec(l)[1]));
  const gap = cut.map((n, i) => (n === i + 1 ? null : `${i + 1}번 자리에 ${n}`)).filter(Boolean);
  add("쳐낸기록.md 번호가 1부터 빈 곳 · 겹침 없이 이어짐", cut.length > 0 && gap.length === 0, gap.join(" · ") || `1~${cut.length}`);
  // 쳐낸 줄마다 근거 칸(다섯째 칸 '불합격 건과 근거')이 비지 않음(총괄 msg_f553881130bd 가 일부만 2)
  const cells = (l) => l.replace(/\\\|/g, "\u0000").split("|").slice(1, -1).map((c) => c.replace(/\u0000/g, "|").trim());
  const noWhy = cutRows.filter((l) => { const c = cells(l); return c.length < 7 || !c[4] || /^[—-]?$/.test(c[4]) || !c[5]; }).map((l) => cells(l)[0]);
  add("쳐낸기록.md 줄마다 근거 칸 · 판정한 이 칸이 비지 않음", noWhy.length === 0, noWhy.length ? `빈 줄 ${noWhy.join(" · ")}` : `${cutRows.length}줄 모두 있음`);
  const one = new Set();
  { let on = false; for (const l of readFileSync(resolve(ROOT, "docs/점수/대조기록.md"), "utf8").split(/\r?\n/)) { if (/^## /.test(l)) on = /^## 1회/.test(l); const c = on && /대조한 기준표 커밋 ([0-9a-f]{8})/.exec(l); if (c) one.add(c[1]); } }
  const vers = execFileSync("git", ["-c", "core.quotepath=false", "log", "--format=%h", "--abbrev=8", "--", "docs/점수/기준표.json"], { cwd: ROOT, encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
  const cutText = cutRows.join("\n");
  for (const [i, v] of vers.entries()) {
    const made = String(JSON.parse(execFileSync("git", ["show", `${v}:docs/점수/기준표.json`], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20 })).commit ?? "").slice(0, 8);
    add(`올린 기준표 판 ${v}(만든 커밋 ${made}) 의 1회 대조 절이 대조기록.md 에 있음`, one.has(made), one.has(made) ? "있음" : "없음");
    // 뒤에 고친 판이 올라간 지난 판 = 돌려보낸 판 → 쳐낸기록에 그 판(올린 커밋 또는 만든 커밋)이 적힌 줄(총괄 msg_f553881130bd 가 일부만 3). 맨 위(가장 새 판)는 판정 기다림이라 뺌
    if (i > 0) { const hit = cutText.includes(v) || cutText.includes(made); add(`지난 기준표 판 ${v}(만든 커밋 ${made}) 을 돌려보낸 줄이 쳐낸기록.md 에 있음`, hit, hit ? "있음" : "없음"); }
  }
}
const pics = execFileSync("git", ["-c", "core.quotepath=false", "ls-files", "docs/점수"], { cwd: ROOT, encoding: "utf8" }).split(/\r?\n/).filter((f) => /\.(png|jpe?g|webp|gif)$/i.test(f));
add("docs/점수 아래 사진 파일 0(사진은 총괄 홈에만)", pics.length === 0, pics.join(" · ") || "0");

// ⑧ 글
{
  const P1 = ["을", "를", "이", "가", "은", "는", "의", "에", "로", "와", "과", "도", "만", "서"];
  const toks = (s) => new Set(String(s).replace(/\([^)]*\)/g, " ").split(/[^0-9A-Za-z가-힣.]+/).filter((w) => w.length >= 2).map((w) => (w.length > 2 && P1.includes(w.slice(-1)) ? w.slice(0, -1) : w)).filter((w) => w.length >= 2));
  // 짧은 판정 말을 저절로 통과시키지 않음(총괄 msg_68dc15daa130 8). '그 검사의 어긋남 0건'만 따로: 그 검사 = 부모 소분류가 인용한 재는 도구 줄이라, 부모 출처에 재는 도구 줄이 있는지 봄
  const SCREEN_GEN = "그 검사의 어긋남 0건";
  const parentOf = new Map(); for (const n of nodes) for (const c of n.checks ?? []) parentOf.set(c.id, n);
  for (const n of nodes) for (const c of n.checks ?? []) {
    if (c.kind) continue; // 요구 목록 줄은 이름이 '요구 N번'(말씀 글자를 적지 않음) — 조건은 owner_rows 에서
    const p = String(c.pass), nameT = toks(c.name);
    if (p === SCREEN_GEN) {
      const calc = (parentOf.get(c.id)?.src ?? []).filter((x) => x.c && x.line);
      add(`${c.id} 합격 조건 '${SCREEN_GEN}'의 그 검사가 재는 도구 줄로 정해짐`, calc.length > 0, calc.length ? `재는 도구 ${calc.map((x) => x.line).join(" · ")}줄` : "부모 출처에 재는 도구 줄 없음");
      continue;
    }
    const hit = [...toks(p)].filter((w) => nameT.has(w) || [...nameT].some((x) => x.startsWith(w) || w.startsWith(x)));
    add(`${c.id} 이름과 합격 조건이 같은 것을 말함`, nameT.size > 0 && hit.length > 0, hit.length ? `겹치는 낱말: ${hit.join(" · ")}` : `겹치는 낱말 없음 — 이름「${c.name.slice(0, 50)}」 합격「${p.slice(0, 50)}」`);
  }
  const line = md.find((l) => l.startsWith("- 수(")) ?? "";
  const num = (re) => Number((re.exec(line) ?? [])[1]);
  const got = { 대: num(/대 (\d+)/), 중: num(/ 중 (\d+)/), 소: num(/끝 분류\([^)]*\) (\d+)/), 기준: num(/기준 (\d+)/) };
  const want = { 대: cc.대, 중: cc.sum.중, 소: cc.sum.소, 기준: cc.sum.기준 };
  for (const k of Object.keys(want)) add(`기준목록.md 본문의 수 ${k} = count-criteria`, got[k] === want[k], `md ${got[k]} · 명령 ${want[k]}`);
  for (const n of nodes.filter((x) => x.ownerRows)) {
    const sec = md.findIndex((l) => l.startsWith(`## ${n.id} 원장님 요구 대조`));
    const body = md.slice(sec, sec + 12).join("\n");
    const cnt = (k) => n.checks.filter((c) => c.kind === k).length;
    for (const [lab, k] of [["총괄 판정 칸", "judge"], ["원장님 판정 칸", "owner"], ["기계 조건 + 총괄 판정 둘 다", "both"], ["기계로 잼", "machine"]]) {
      const m = new RegExp(`- ${lab.replace(/[+()]/g, (c) => `\\${c}`)}[^0-9]*?(\\d+)`).exec(body);
      add(`기준목록.md ${n.id} '${lab}' 수 = 기준표`, !!m && Number(m[1]) === cnt(k), `md ${m ? m[1] : "못 찾음"} · 기준표 ${cnt(k)}`);
    }
    const sm = /센 줄 (\d+)개/.exec(body);
    add(`기준목록.md ${n.id} 센 줄 수 = 기준표 ownerCount`, !!sm && Number(sm[1]) === n.ownerCount, `md ${sm ? sm[1] : "못 찾음"} · 기준표 ${n.ownerCount}`);
  }
}
// 잰 값: 대조 세 번 기록(S.W6)
const rounds = (() => {
  const f = resolve(ROOT, "docs/점수/대조기록.md");
  const by = new Map();
  if (existsSync(f)) {
    let cur = null, com = null; // 절(## n회) 안에서 '대조한 기준표 커밋' 과 2회 '어긋남 N' · 3회 (가) '[가] 빠짐 N · 일부만 N · 어긋남 N · 부당 N' 또는 (나) '앞 전체 대조 판 … 남은 N건, 고쳐진 N건' 을 읽음(총괄 msg_e4f117a06902 · msg_53d44d229d29 — S.W6 합격 조건)
    for (const l of readFileSync(f, "utf8").split(/\r?\n/)) {
      if (l.startsWith("## ")) { const h = /^## ([123])회/.exec(l); cur = h ? h[1] : null; com = null; continue; }
      if (!cur) continue;
      const c = /대조한 기준표 커밋 ([0-9a-f]{8})/.exec(l);
      if (c && !com) { com = c[1]; const e = by.get(com) ?? { n: new Set(), r2: null, r3: null }; e.n.add(cur); by.set(com, e); continue; }
      if (!com) continue;
      const e = by.get(com);
      // 3회 (나) 남은 건 대조: '앞 전체 대조 판 <커밋> … → 남은 N건, 고쳐진 M건'(총괄 msg_53d44d229d29) — 이 줄의 [가] 수는 앞 판 것이라 (가)로 읽지 않음
      const nb = /앞 전체 대조 판 ([0-9a-f]{8}).*남은 (\d+)건, 고쳐진 (\d+)건/.exec(l);
      if (cur === "3" && nb) { e.r3b = { prev: nb[1], left: Number(nb[2]), fixed: Number(nb[3]) }; continue; }
      const g = /\[가\] 빠짐 (\d+) · 일부만 (\d+) · 어긋남 (\d+) · 부당 (\d+)/.exec(l);
      if (cur === "3" && g) e.r3 = g.slice(1).map(Number);
      const b2 = /^결과: .*어긋남 (\d+)/.exec(l);
      if (cur === "2" && b2) e.r2 = Number(b2[1]);
    }
  }
  return [...by].map(([c, e]) => `${c}: ${[...e.n].sort().join("·")}회${e.r2 !== null ? ` · 2회 어긋남 ${e.r2}` : ""}${e.r3 ? ` · 3회 [가] ${e.r3.join("/")}` : ""}${e.r3b ? ` · 3회 (나) 앞 판 ${e.r3b.prev} · 남은 ${e.r3b.left} · 고쳐진 ${e.r3b.fixed}` : ""}`).join(" / ");
})();
rows.push({ what: "잰 값(S.W6 — 참고 값, 맞음 · 어긋남을 내지 않음. 합격 · 불합격은 score-all) 기준표 판마다 대조기록.md 의 대조 절", ok: null, detail: rounds || "없음", at: now() });

const ok = rows.filter((r) => r.ok === true).length, bad = rows.filter((r) => r.ok === false).length;
const L = ["", `## 1회 대조(기계) — ${now()}`, "", `명령: \`WHUB_TEST_SLOT=<자리> node tools/score/verify-criteria.mjs <새 out>${reported ? " --reported <보고한 수>" : ""}\` · 커밋 ${commit} · 대조한 기준표 커밋 ${doc.commit} · 만든 때 ${doc.made_at}`, "",
  `맞음 ${ok} · 어긋남 ${bad}`, "", "| 번호 | 무엇을 대조 | 결과 | 자세히 | 때 |", "|---|---|---|---|---|",
  ...rows.map((r, i) => `| ${i + 1} | ${r.what.replace(/\|/g, "\\|")} | ${r.ok === null ? "잰 값" : r.ok ? "맞음" : "**어긋남**"} | ${String(r.detail).replace(/\|/g, "\\|")} | ${r.at} |`)];
if (process.argv.includes("--dry")) { for (const r of rows.filter((x) => x.ok === false)) console.log(`어긋남: ${r.what} — ${r.detail}`); console.log(`(미리 보기) 맞음 ${ok} · 어긋남 ${bad}`); process.exit(bad ? 1 : 0); }
const file = resolve(ROOT, "docs/점수/대조기록.md");
if (!existsSync(file)) appendFileSync(file, "# 세부 점수표 — 대조 기록 (항목 171)\n\n덧붙이기만 한다(지우거나 고쳐 쓰지 않음). 1회 = 일꾼 기계 대조, 2회 = 총괄, 3회 = 만든 과정을 모르는 다른 일꾼.\n");
appendFileSync(file, L.join("\n") + "\n");
console.log(`맞음 ${ok} · 어긋남 ${bad} → docs/점수/대조기록.md`);
process.exit(bad ? 1 : 0);
