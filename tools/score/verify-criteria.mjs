#!/usr/bin/env node
// 세부 점수표(항목 171) 1회 대조(기계): docs/점수/기준표.json 을 만든 코드와 따로 다시 읽어 맞춰 본다. 결과를 docs/점수/대조기록.md 에 덧붙인다(지우거나 고치지 않음).
//   ① 출처마다: 저장소 파일(또는 커밋:파일)·총괄 홈 reports 파일은 적힌 줄에 인용 글자가 그대로 있는가 · 총괄 메시지는 본문에 인용 글자가 있는가
//   ② 배점: 아래 합 = 위(따로 다시 더함) · 대분류 합 = 1000 · 같게 나눈 분류는 형제끼리 배점이 같은가
//   ③ 수: 이 파일이 따로 센 분류·기준 수 = count-criteria.mjs 출력 = 기준목록.md 본표에서 센 수 (= --reported 로 준 보고한 수)
//   ④ 원장님 요구 대조: 목록 파일에서 다시 센 줄 수·번호 = 기준표의 줄 · 화면 대조 대상 아님 줄 = 총괄이 정한 번호
//   ⑤ 대상 수: tools/score/targets.mjs 를 새 폴더에 다시 돌려 나온 수 = 기준표.json 의 수
//   ⑥ 빠짐 대조(총괄 msg_5bdf196454ea): docs/품질_기준.md 의 표 줄 전부와 2절·4절·7절·9절의 글 줄마다, 재는 도구(커밋 80061e6c tools/ui-score-calc.mjs)의 깎는 줄마다
//      기준표의 어느 분류·기준 또는 '넣지 않은 것'이 그 줄을 출처로 대는가. 대는 것이 없으면 어긋남(= 멈춤)
//   돌리기: WHUB_TEST_SLOT=<자리> node tools/score/verify-criteria.mjs <새 out 폴더> [--reported <보고한 수 json 파일>] [--dry]
//   --dry = 대조기록.md 에 덧붙이지 않고 어긋난 줄만 찍음(커밋 전 미리 보기 — 기록으로 치지 않음)
import { execFileSync } from "node:child_process";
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
// ④ 원장님 요구 대조
for (const n of nodes.filter((x) => x.ownerRows)) {
  const nos = readFileSync(resolve(REPORTS, n.ownerRows), "utf8").split(/\r?\n/).map((l) => /^\|\s*(\d+)\s*\|/.exec(l)).filter(Boolean).map((m) => Number(m[1]));
  const got = [...n.checks.map((c) => Number(c.id.split(".").pop())), ...(n.ownerSame ?? []).map((r) => r.no)].sort((a, b) => a - b);
  add(`${n.id} 목록 파일 줄 수 = 기준표 줄 + 같은 판정 줄`, nos.length === got.length && [...nos].sort((a, b) => a - b).every((x, i) => x === got[i]), `파일 ${nos.length}줄 · 기준표 ${n.checks.length}줄 + 같은 판정 ${(n.ownerSame ?? []).length}줄`);
  const sameEx = (n.ownerSame ?? []).filter((r) => doc.excluded.some((e) => e.what === `${n.id} 요구 ${r.no}번`));
  add(`${n.id} 같은 판정 줄마다 '넣지 않은 것'에 적힘`, sameEx.length === (n.ownerSame ?? []).length, (n.ownerSame ?? []).map((r) => `${r.no}=${r.same}`).join(" · ") || "없음");
  const ns = n.checks.filter((c) => c.kind === "not_screen").map((c) => Number(c.id.split(".").pop()));
  const want = [44, 45, 46, 47, 48, 49, 50, 53]; // 총괄 msg_ae06dd346cb1 「44~50 · 53번」
  add(`${n.id} 화면 대조 대상 아님 = 44~50 · 53`, ns.length === want.length && want.every((x) => ns.includes(x)), ns.join(","));
  const body = msgBody("msg_ae06dd346cb1") ?? "";
  add(`${n.id} 그 번호의 출처 메시지에「44~50 · 53번」`, body.includes("44~50 · 53번"), body ? "본문 읽음" : "메시지를 못 찾음");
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
      if (fence || !l.trim() || l.startsWith("#") || sep(l)) return;
      if (l.startsWith("|")) { if (!sep(ls[i + 1] ?? "")) out.push([i + 1, `${sec}절 표 줄`]); return; } // 머리 줄(다음 줄이 구분선)은 뺌
      if ([2, 4, 7, 9].includes(sec)) out.push([i + 1, `${sec}절 글 줄`]);
    });
    return out;
  }, "docs/품질_기준.md");
  const CL = execFileSync("git", ["show", "80061e6c:tools/ui-score-calc.mjs"], { cwd: ROOT, encoding: "utf8" }).split(/\r?\n/);
  const CUT = /\b[A-Z]t? -= |Math\.max\(0, [A-Z] - |instant\.push|unscored\.push|const unscored =|add\("잴 수 없음"|\b[A-Z] \+= |(?<!let )\bE = 0;/; // 'let E = 0' 은 처음 값(깎는 줄 아님)
  need("80061e6c:tools/ui-score-calc.mjs", CL, (ls) => ls.flatMap((l, i) => (CUT.test(l) ? [[i + 1, "깎는·더하는·불합격·미채점 줄"]] : [])), "80061e6c:tools/ui-score-calc.mjs");
}

const ok = rows.filter((r) => r.ok === true).length, bad = rows.filter((r) => r.ok === false).length;
const L = ["", `## 1회 대조(기계) — ${now()}`, "", `명령: \`WHUB_TEST_SLOT=<자리> node tools/score/verify-criteria.mjs <새 out>${reported ? " --reported <보고한 수>" : ""}\` · 커밋 ${commit} · 대조한 기준표 커밋 ${doc.commit} · 만든 때 ${doc.made_at}`, "",
  `맞음 ${ok} · 어긋남 ${bad}`, "", "| 번호 | 무엇을 대조 | 결과 | 자세히 | 때 |", "|---|---|---|---|---|",
  ...rows.map((r, i) => `| ${i + 1} | ${r.what.replace(/\|/g, "\\|")} | ${r.ok ? "맞음" : "**어긋남**"} | ${String(r.detail).replace(/\|/g, "\\|")} | ${r.at} |`)];
if (process.argv.includes("--dry")) { for (const r of rows.filter((x) => !x.ok)) console.log(`어긋남: ${r.what} — ${r.detail}`); console.log(`(미리 보기) 맞음 ${ok} · 어긋남 ${bad}`); process.exit(bad ? 1 : 0); }
const file = resolve(ROOT, "docs/점수/대조기록.md");
if (!existsSync(file)) appendFileSync(file, "# 세부 점수표 — 대조 기록 (항목 171)\n\n덧붙이기만 한다(지우거나 고쳐 쓰지 않음). 1회 = 일꾼 기계 대조, 2회 = 총괄, 3회 = 만든 과정을 모르는 다른 일꾼.\n");
appendFileSync(file, L.join("\n") + "\n");
console.log(`맞음 ${ok} · 어긋남 ${bad} → docs/점수/대조기록.md`);
process.exit(bad ? 1 : 0);
