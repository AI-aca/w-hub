// 찾기 시험 결과(results.json) → 표(md). node tools/find-audit-report.mjs <results.json>[,<둘째 결과.json>] <out.md> [둘째 이름]
//   판정(일 하나 · 너비 하나): 통과 = 3번 안에 닿음(밀어야 보이는 것은 한 번 더) · 헷갈림 없음 · 일을 하는 칸이 첫 화면에 보임.
//   하나라도 어긋나면 흠. '재지 않음'(do·doSel 없음)도 통과로 치지 않는다. 끝 코드 = 흠이 있는 일(id) 수(250 에서 멈춤). 기준선(눈감아 줄 흠 목록)은 두지 않는다.
//   단계마다 누른 것의 글자에 say 의 낱말이 있는가는 판정에서 빼고 '참고: 이름 낱말 없음' 칸에만 적는다(총괄 결정 2, 2026-12-16 — 낱말 고르기가 거칠어 흠으로 세기 어렵다).
//   둘째 결과를 주면(예: 앞 회차 — find-audit.sh 의 FIND_AUDIT_PREV) 같은 일·너비의 판정을 옆 칸에 나란히 적고, 작업공간·역할·너비마다 모은 화면 수가
//   둘째 결과의 70% 아래면 그 묶음의 일은 판정하지 않고 '재지 않음(모은 화면 부족)'으로 센다(총괄 결정 4 — 길 모으기가 중간에 멈춘 회차를 흠·통과로 세지 않게).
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
    const conf = r.steps.map((s, i) => [s, i]).filter(([s]) => s.confuse.length);
    if (conf.length) why.push(`헷갈림(${conf.map(([s, i]) => `${i + 1}단계 '${s.label}' 옆에 ${s.confuse.map((c) => `'${c}'`).join("·")}`).join("; ")})`);
    if (r.look === "재지 않음") why.push("재지 않음(일을 시작하는 칸을 정하지 않음)");
    else if (r.look !== "첫 화면에 보임") why.push(`일을 하는 칸: ${r.look}`);
  }
  return why;
}
/** 참고 칸: 누른 것의 글자에 일의 낱말이 없는 단계(판정에 넣지 않음) */
const unnamed = (r) => (r.found && !r.crash ? r.steps.map((s, i) => [s, i]).filter(([s]) => !s.named).map(([s, i]) => `${i + 1}단계 '${s.label}'`).join(", ") : "") || "-";
/** 모은 화면이 앞 회차(둘째 결과)의 70% 아래인 작업공간·역할·너비: 'ws|role|w' → 까닭 */
const gk = (g) => `${g.ws}|${g.role}|${g.w}`;
const thin = new Map();
for (const g of O ? R.graphs : []) {
  const p = O.graphs.find((x) => gk(x) === gk(g));
  if (p && p.nodes > 0 && g.nodes < p.nodes * 0.7) thin.set(gk(g), `재지 않음(모은 화면 ${g.nodes}/앞 ${p.nodes})`);
}
const hidden = (r) => [r.viaTab ? "탭 안" : "", /숨어/.test(r.look) ? r.look : ""].filter(Boolean).join(" · ") || "-";
const path = (r) => (r.found ? r.steps.map((s) => `${s.where} '${s.label}'`).join(" → ") || "(홈)" : "-");
const all = R.results.map((r) => ({ r, why: verdict(r), skip: thin.get(`${r.ws}|${r.role}|${r.w}`) ?? "" }));
const rows = all.filter((x) => !x.skip), skipped = all.filter((x) => x.skip);
const bad = rows.filter((x) => x.why.length);
const otherOf = (r) => O?.results.find((x) => x.id === r.id && x.w === r.w);

/** 지름길(총괄 결정 2, 12-17): 낱말이 겹친 후보 가운데 고른 길과 같은 곳으로 가거나 눌러도 목표에서 멀어지지 않아 헷갈림으로 세지 않은 것 */
const cutOf = (r) => (r.steps ?? []).flatMap((s, i) => (s.shortcut ?? []).map((c) => `${i + 1}단계 '${s.label}' 옆 '${c}'`));
const cutRows = rows.filter((x) => cutOf(x.r).length);
const cutN = cutRows.reduce((a, x) => a + cutOf(x.r).length, 0);
/** 메뉴 낱말로 뺀 후보(총괄 결정 12-17): 고른 길과 같은 메뉴 안으로 가는 후보를 그 메뉴를 가리키는 낱말로만 걸었던 것 — 이 규칙이 없었으면 남은 헷갈림 표의 한 줄 */
const skipOf = (r) => (r.steps ?? []).flatMap((s, i) => (s.menuSkip ?? []).map((c) => ({ i, s, c })));
const skipRows = rows.filter((x) => skipOf(x.r).length);
const skipN = skipRows.reduce((a, x) => a + skipOf(x.r).length, 0);
/** 12-26 규칙으로 헷갈림에서 뺀 후보 — 옛 자와 견줄 수 있게 표로도 남긴다 */
const lessOf = (r, k) => (r.steps ?? []).flatMap((s, i) => (s[k] ?? []).map((c) => `${i + 1}단계 '${s.label}' 옆 '${c}'`));
const lessN = (k) => rows.reduce((a, x) => a + lessOf(x.r, k).length, 0);
const L = [];
const tasks =new Set(R.results.map((r) => r.id)).size;
const badIds = new Set(bad.map((x) => x.r.id));
const n = (re) => rows.filter((x) => x.why.some((w) => re.test(w))).length;
L.push(`일 ${tasks}개 × 너비 ${[...new Set(R.results.map((r) => r.w))].join("·")} = 판정 ${rows.length}건, 통과 ${rows.length - bad.length} · 흠 ${bad.length}(일 ${badIds.size}개)` +
  (skipped.length ? ` · 재지 않음(모은 화면 부족) ${skipped.length}건` : "") +
  ` (3번 넘음 ${n(/3번 넘음/)} · 닿지 못함 ${n(/닿지 못함|길 모으기 실패/)} · 헷갈림 ${n(/^헷갈림/)}` +
  ` · 밀어야 보임 ${n(/^밀어야 보임|: 밀어야 보임/)} · 첫 화면에 안 보임 ${n(/^일을 하는 칸/)} · 재지 않음 ${n(/^재지 않음/)})` +
  ` · 참고: 이름 낱말 없음 ${rows.filter((x) => unnamed(x.r) !== "-").length}` +
  ` · 지름길(헷갈림으로 세지 않은 후보) ${cutN}개(판정 ${cutRows.length}건)` +
  ` · 메뉴 낱말로 뺀 헷갈림 ${skipN}줄(판정 ${skipRows.length}건)` +
  ` · 12-26 에 헷갈림에서 뺀 후보(고른 이름이 더 맞음 ${lessN("weaker")} · 앞 단계에서 지나친 것 ${lessN("passed")})` +
  (R.head ? ` — 기준 ${R.head}` : "") + (O ? "" : " — 앞 회차 결과를 주지 않아 모은 화면 수(70%)는 견주지 않음"));
L.push("", "# 찾기 시험 결과(항목 117)", "");
L.push(`- 모은 화면: ${R.graphs.map((g) => `${g.ws}/${g.role}/${g.w} ${g.nodes}개(${g.sec}초${g.skipped ? `, 돌아가지 못해 건너뛴 상태 ${g.skipped}` : ""})${thin.has(gk(g)) ? " ⚠ 앞 회차의 70% 아래" : ""}`).join(" · ")} — 홈에서 ${R.depth ?? 4}번 누름까지`);
L.push("- 판정: 통과 = 3번 안(밀어야 보이면 한 번 더) · 헷갈림 없음(일의 낱말을 가진 다른 후보가 다른 곳으로 가고, 누르면 목표까지 남은 거리가 늘어날 때만 헷갈림. 고른 길의 다음 화면과 같은 곳으로 가거나 멀어지지 않는 후보는 '지름길'로 따로 적음. 메뉴를 가리키는 낱말(tasks.json menus)은 고른 길과 같은 메뉴 안으로 가는 후보끼리는 가르지 않음 — 그 낱말로만 걸린 후보는 '메뉴 낱말로 뺀 헷갈림'으로 따로 적음) ·일을 하는 칸이 첫 화면(밀기 전)에 보임. 재지 않음은 통과로 치지 않는다. 숨음(⑤)과 '참고: 이름 낱말 없음'(누른 것의 글자에 say 의 낱말이 없는 단계 — 조사를 뗀 두 글자 넘는 낱말, 넓은 낱말 새·반·학생·관리·보기·기록 뺌, 그림 단추의 aria-label·title 은 이름으로 치지 않음)은 따로 적고 판정에는 넣지 않는다.");
for (const g of R.graphs) {
  if (g.crash) L.push(`- 길 모으기 실패: ${g.ws}/${g.role}/${g.w} — ${g.crash}`);
  if (g.emptySide?.length) L.push(`- 왼쪽 목록을 읽지 못한 화면(${g.ws}/${g.role}/${g.w}): ${g.emptySide.join(", ")}`);
  if (g.skippedKeys?.length) L.push(`- 돌아가지 못해 건너뛴 상태(${g.ws}/${g.role}/${g.w}): ${g.skippedKeys.join(", ")}`);
}
L.push("", "## 일마다", "", `| 일 | 작업공간·역할 | 너비 | 누름 수 | 길 | 판정 | 어긋난 까닭 | 숨음 | 참고: 이름 낱말 없음 |${O ? ` ${otherName} |` : ""}`, `|---|---|---|---|---|---|---|---|---|${O ? "---|" : ""}`);
for (const { r, why, skip } of all) {
  const o = O ? otherOf(r) : null;
  const ov = o ? (verdict(o, O.depth).length ? `흠: ${verdict(o, O.depth).join(" / ")}` : `통과(${o.clicks}번)`) : "";
  L.push(`| ${r.say} _[${(r.words ?? []).join("·")}]_${r.note ? ` _(${r.note})_` : ""} | ${r.ws}·${r.role} | ${r.w} | ${r.found ? r.clicks : "-"} | ${path(r)} | ${skip ? "재지 않음" : why.length ? "흠" : "통과"} | ${skip || why.join(" / ") || "-"} | ${hidden(r)} | ${unnamed(r)} |${O ? ` ${o ? ov : "(없음)"} |` : ""}`);
}
// 남은 헷갈림: 사람이 말한 낱말 / 화면에 보인 후보 / 각 후보가 가는 곳 — 이름이 문제인지 사람이 보고 가르게(총괄 결정 2)
const esc = (s) => String(s).replace(/\|/g, "\\|");
const confRows = rows.flatMap(({ r }) => (r.steps ?? []).flatMap((s, i) => s.confuse.map((c, j) => ({ r, i, s, c, to: s.confuseTo?.[j] ?? "?" }))));
if (confRows.length) {
  L.push("", "## 남은 헷갈림", "", "| 일 | 작업공간·역할·너비 | 단계 | 사람이 말한 낱말 | 고른 길 → 가는 곳 | 화면에 보인 후보 → 가는 곳 |", "|---|---|---|---|---|---|");
  for (const { r, i, s, c, to } of confRows) L.push(`| ${esc(r.say)} | ${r.ws}·${r.role}·${r.w} | ${i + 1} | ${(r.words ?? []).filter((w) => c.includes(w)).join("·") || "-"} | '${esc(s.label)}' → ${esc(s.next ?? "?")} | '${esc(c)}' → ${esc(to)} |`);
}
const lessRows = rows.filter(({ r }) => lessOf(r, "weaker").length + lessOf(r, "passed").length);
if (lessRows.length) {
  L.push("", "## 12-26 에 헷갈림에서 뺀 후보(옛 자로는 헷갈림)", "", "| 일 | 작업공간·역할·너비 | 고른 이름이 더 맞음 | 앞 단계에서 지나친 것 |", "|---|---|---|---|");
  for (const { r } of lessRows) L.push(`| ${esc(r.say)} | ${r.ws}·${r.role}·${r.w} | ${esc(lessOf(r, "weaker").join(" / ") || "-")} | ${esc(lessOf(r, "passed").join(" / ") || "-")} |`);
}
if (cutRows.length) {
  L.push("", "## 지름길(헷갈림으로 세지 않은 후보)", "", "| 일 | 작업공간·역할·너비 | 후보 → 가는 곳 |", "|---|---|---|");
  for (const { r } of cutRows) L.push(`| ${esc(r.say)} | ${r.ws}·${r.role}·${r.w} | ${esc(cutOf(r).join(" / "))} |`);
}
if (skipRows.length) {
  L.push("", "## 메뉴 낱말로 뺀 헷갈림(같은 메뉴 안 후보 — 세지 않음)", "", "| 일 | 작업공간·역할·너비 | 단계 | 고른 길 → 가는 곳 | 후보 → 가는 곳 |", "|---|---|---|---|---|");
  for (const { r } of skipRows) for (const { i, s, c } of skipOf(r)) L.push(`| ${esc(r.say)} | ${r.ws}·${r.role}·${r.w} | ${i + 1} | '${esc(s.label)}' → ${esc(s.next ?? "?")} | ${esc(c)} |`);
}
// 밀어야 보임 잰 값: 일을 하는 칸의 맨 위가 화면 위에서 몇 px · 창 높이 · 그 위에 쌓인 덩어리(높이 px) · 사진(로컬)
const pushed = rows.filter(({ r }) => r.push);
if (pushed.length) {
  L.push("", "## 밀어야 보임 잰 값", "", "| 일 | 작업공간·역할·너비 | 일을 하는 칸 | 맨 위(px) / 창 높이 | 위에 쌓인 것(높이 px) | 사진 |", "|---|---|---|---|---|---|");
  for (const { r } of pushed) L.push(`| ${esc(r.say)} | ${r.ws}·${r.role}·${r.w} | ${esc(r.push.target ?? "?")} | ${r.push.top ?? "?"} / ${r.push.vh ?? "?"} | ${esc((r.push.above ?? []).map((a) => `${a.what} ${a.h}`).join(" · ") || "-")} | ${r.push.shot} |`);
}
writeFileSync(outPath, L.join("\n") + "\n");
console.log(L[0]);
process.exit(Math.min(badIds.size, 250));
