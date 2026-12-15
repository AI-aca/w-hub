// 찾기 시험 결과(results.json) → 표(md). node tools/find-audit-report.mjs <results.json>[,<둘째 결과.json>] <out.md> [둘째 이름]
//   판정(일 하나 · 너비 하나): 통과 = 3번 안에 닿음(밀어야 보이는 것은 한 번 더) · 단계마다 누른 것의 글자에 say 의 낱말이 있음 · 헷갈림 없음 · 일을 하는 칸이 첫 화면에 보임.
//   하나라도 어긋나면 흠. '재지 않음'(do·doSel 없음)도 통과로 치지 않는다. 끝 코드 = 흠이 있는 일(id) 수(250 에서 멈춤). 기준선(눈감아 줄 흠 목록)은 두지 않는다.
//   둘째 결과를 주면(예: 다른 가지에서 돈 것) 같은 일·너비의 판정을 옆 칸에 나란히 적는다.
import { readFileSync, writeFileSync } from "node:fs";

const [inArg, outPath, otherName = "비교"] = process.argv.slice(2);
if (!inArg || !outPath) { console.error("쓰는 법: node tools/find-audit-report.mjs <results.json>[,<비교.json>] <out.md> [비교 이름]"); process.exit(2); }
const [mainPath, otherPath] = inArg.split(",");
const R = JSON.parse(readFileSync(mainPath, "utf8"));
const O = otherPath ? JSON.parse(readFileSync(otherPath, "utf8")) : null;
const MAX = 3;

function verdict(r, depth = R.depth) {
  const why = [];
  if (r.crash) why.push(r.look);
  else if (!r.found) why.push(`${depth ?? 4}번 안에 닿지 못함` + (r.near ? `(가장 가까이: '${r.near.title || r.near.key}', 보인 이름 ${r.near.seen.slice(0, 12).map((x) => `'${x}'`).join("·")}${r.near.seen.length > 12 ? " …" : ""}, 사진 ${r.near.shot})` : ""));
  else {
    const total = r.clicks + (r.look === "밀어야 보임" ? 1 : 0);
    if (total > MAX) why.push(`${total}번 누름(3번 넘음)`);
    const pushed = r.steps.map((s, i) => [s, i]).filter(([s]) => s.push);
    if (pushed.length) why.push(`밀어야 보임(${pushed.map(([s, i]) => `${i + 1}단계 '${s.label}'`).join(", ")})`);
    const unnamed = r.steps.map((s, i) => [s, i]).filter(([s]) => !s.named);
    if (unnamed.length) why.push(`이름으로는 못 찾음(${unnamed.map(([s, i]) => `${i + 1}단계 '${s.label}'`).join(", ")})`);
    const conf = r.steps.map((s, i) => [s, i]).filter(([s]) => s.confuse.length);
    if (conf.length) why.push(`헷갈림(${conf.map(([s, i]) => `${i + 1}단계 '${s.label}' 옆에 ${s.confuse.map((c) => `'${c}'`).join("·")}`).join("; ")})`);
    if (r.look === "재지 않음") why.push("재지 않음(일을 시작하는 칸을 정하지 않음)");
    else if (r.look !== "첫 화면에 보임") why.push(`일을 하는 칸: ${r.look}`);
  }
  return why;
}
const hidden = (r) => [r.viaTab ? "탭 안" : "", /숨어/.test(r.look) ? r.look : ""].filter(Boolean).join(" · ") || "-";
const path = (r) => (r.found ? r.steps.map((s) => `${s.where} '${s.label}'`).join(" → ") || "(홈)" : "-");
const rows = R.results.map((r) => ({ r, why: verdict(r) }));
const bad = rows.filter((x) => x.why.length);
const otherOf = (r) => O?.results.find((x) => x.id === r.id && x.w === r.w);

const L = [];
const tasks = new Set(R.results.map((r) => r.id)).size;
const badIds = new Set(bad.map((x) => x.r.id));
const n = (re) => rows.filter((x) => x.why.some((w) => re.test(w))).length;
L.push(`일 ${tasks}개 × 너비 ${[...new Set(R.results.map((r) => r.w))].join("·")} = 판정 ${rows.length}건, 통과 ${rows.length - bad.length} · 흠 ${bad.length}(일 ${badIds.size}개)` +
  ` (3번 넘음 ${n(/3번 넘음/)} · 닿지 못함 ${n(/닿지 못함|길 모으기 실패/)} · 이름으로는 못 찾음 ${n(/^이름/)} · 헷갈림 ${n(/^헷갈림/)}` +
  ` · 밀어야 보임 ${n(/^밀어야 보임|: 밀어야 보임/)} · 첫 화면에 안 보임 ${n(/^일을 하는 칸/)} · 재지 않음 ${n(/^재지 않음/)})` +
  (R.head ? ` — 기준 ${R.head}` : ""));
L.push("", "# 찾기 시험 결과(항목 117)", "");
L.push(`- 모은 화면: ${R.graphs.map((g) => `${g.ws}/${g.role}/${g.w} ${g.nodes}개(${g.sec}초)`).join(" · ")} — 홈에서 ${R.depth ?? 4}번 누름까지`);
L.push("- 판정: 통과 = 3번 안(밀어야 보이면 한 번 더) · 단계마다 누른 것의 글자에 say 의 낱말이 있음(조사를 뗀 두 글자 넘는 낱말, 넓은 낱말 새·반·학생·관리·보기·기록 뺌, 그림 단추의 aria-label·title 은 이름으로 치지 않음) · 헷갈림 없음 · 일을 하는 칸이 첫 화면(밀기 전)에 보임. 재지 않음은 통과로 치지 않는다. 숨음(⑤)은 따로 적고 판정에는 넣지 않는다.");
for (const g of R.graphs) {
  if (g.crash) L.push(`- 길 모으기 실패: ${g.ws}/${g.role}/${g.w} — ${g.crash}`);
  if (g.emptySide?.length) L.push(`- 왼쪽 목록을 읽지 못한 화면(${g.ws}/${g.role}/${g.w}): ${g.emptySide.join(", ")}`);
}
L.push("", "## 일마다", "", `| 일 | 작업공간·역할 | 너비 | 누름 수 | 길 | 판정 | 어긋난 까닭 | 숨음 |${O ? ` ${otherName} |` : ""}`, `|---|---|---|---|---|---|---|---|${O ? "---|" : ""}`);
for (const { r, why } of rows) {
  const o = O ? otherOf(r) : null;
  const ov = o ? (verdict(o, O.depth).length ? `흠: ${verdict(o, O.depth).join(" / ")}` : `통과(${o.clicks}번)`) : "";
  L.push(`| ${r.say} _[${(r.words ?? []).join("·")}]_${r.note ? ` _(${r.note})_` : ""} | ${r.ws}·${r.role} | ${r.w} | ${r.found ? r.clicks : "-"} | ${path(r)} | ${why.length ? "흠" : "통과"} | ${why.join(" / ") || "-"} | ${hidden(r)} |${O ? ` ${o ? ov : "(없음)"} |` : ""}`);
}
writeFileSync(outPath, L.join("\n") + "\n");
console.log(L[0]);
process.exit(Math.min(badIds.size, 250));
