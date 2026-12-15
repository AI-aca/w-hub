// 누름 점검(항목 117) 결과 JSON → 사람이 읽는 표(md).  node tools/click-audit-report.mjs <results.json[,results2.json…]> <report.md> [까닭.json]  (나눠 돌린 결과는 쉼표로 이어 줌)
//   까닭.json(선택): [{ "match": { "type": "...", "key": "정규식", "kind": "..." }, "where": "파일:줄", "fix": "공용 | 화면마다", "note": "..." }]
//   — 사람이 코드를 읽고 찾은 까닭을 표의 '파일:줄'·'고침' 칸에 붙인다(도구는 까닭을 짐작하지 않는다).
import { readFileSync, writeFileSync } from "node:fs";

const [, , inPath, outPath, causePath] = process.argv;
if (!inPath || !outPath) { console.error("쓰는 법: node tools/click-audit-report.mjs <results.json[,…]> <report.md> [까닭.json]"); process.exit(2); }
// 여러 번 나눠 돌린 결과는 쉼표로 이어 준다(예: a/results.json,b/results.json) — 배열은 이어 붙이고 화면은 합친다
const R = inPath.split(",").map((f) => JSON.parse(readFileSync(f, "utf8"))).reduce((a, b) => {
  for (const k of ["clicks", "unreachable", "reload", "back", "race", "save", "server", "notes"]) a[k] = [...(a[k] ?? []), ...(b[k] ?? [])];
  a.screens = { ...b.screens, ...a.screens };
  a.sets = [...new Set([...(a.sets ?? []), ...(b.sets ?? [])])];
  if (b.head && a.head && b.head !== a.head) a.head = `${a.head} / ${b.head}`;
  return a;
});
const CAUSES = causePath ? JSON.parse(readFileSync(causePath, "utf8")) : [];
const menuSrc = readFileSync(new URL("../web/src/shared/core/menu.ts", import.meta.url), "utf8");
const MENU = Object.fromEntries([...menuSrc.matchAll(/key: "(\w+)", name: "([^"]+)"/g)].map((m) => [m[1], m[2]]));
const NO_RESPONSE_MS = 200, SLOW_MS = 1000;
// 쓰는 동작(이름으로 가름 — click_audit.spec.ts 의 WRITE 와 같은 규칙)
const WRITE = /Save|Create|Add|Delete|Del$|Remove|Paste|Set$|Upload|Put|Gen|Run|Lock|Move|Restore|Undo|Push|Send|Import|Ensure|Hide|Pass|Done|Mark|Cell|Job|Reset|Toggle/i;
// 화면이 몇 초마다 스스로 부르는 확인(누른 것과 상관없는 배경 요청). 코드에서 찾은 것: scores/state.ts mockRev · scores/naesin/state.ts naesinRev ·
// scores/naesin/state.ts naesinPing ·
// admission essaystate admEssayAiJob · iqstate admIqAiJob · report admJobGet. 실패 시험에서 이것만 실패한 경우는 따로 센다.
const POLL = new Set(["mockRev", "naesinRev", "naesinPing", "admEssayAiJob", "admIqAiJob", "admJobGet"]);

const menuOf = (key) => MENU[(key ?? "").split("/")[1] ?? ""] ?? (key ?? "").split("/")[1] ?? "?";
// 줄 이름: 학생 이름처럼 자료에서 온 글자는 묶을 때 빼고(첫 줄·옆 건 명단) 단추 글자는 남긴다
const labelOf = (c) => ["첫 줄", "첫 줄 링크", "옆 건 명단"].includes(c.kind) || !c.label ? c.kind : `${c.kind} [${c.label}]`;
const where = (c) => `${c.ws} · ${menuOf(c.kind === "위 띠 메뉴" ? c.to : c.from)} › ${c.kind === "위 띠 메뉴" ? "(홈에서)" : (c.fromTitle || c.from.split("/").slice(1).join("/"))} › ${labelOf(c)}`;
const ms = (v) => v === null || v === undefined || v < 0 ? "없음" : `${v}ms`;

const clicks = R.clicks ?? [];
const base = clicks.filter((c) => !c.delay && !c.fail);
const targets = new Set(clicks.map((c) => `${c.ds}|${c.ws}|${c.role}|${c.from}|${c.kind}|${c.label}`));
const screens = Object.keys(R.screens ?? {});

/** 흠 모으기: 같은 자리·같은 종류는 한 줄로(자료·역할·잰 값은 모아 보임) */
const D = new Map();
function add(type, c, val, extra = {}) {
  const k = `${type}|${c.ws}|${c.from}|${labelOf(c)}`;
  const d = D.get(k) ?? { type, at: where(c), key: c.from, kind: c.kind, ws: c.ws, vals: [], who: new Set(), shots: new Set(), ...extra };
  d.vals.push(val); d.who.add(`${c.ds}/${c.role}`);
  if (c.shot) d.shots.add(c.shot);
  D.set(k, d);
}
for (const c of clicks) {
  const reqs = c.reqs ?? [];
  const own = reqs.filter((q) => !POLL.has(q.a));
  // 1. 무반응: 누른 뒤 200ms 안에 눈에 보이는 변화가 없음(주소·DOM·불러오는 표시 모두 없음)
  if (!c.fail && !(c.wasOn && !c.urlChanged) && (c.first === null || c.first > NO_RESPONSE_MS)) add("무반응", c, `첫 변화 ${ms(c.first)}${c.delay ? `(응답 ${c.delay / 1000}초 늦춤)` : ""}`);
  // 2. 불러오는 표시 없음: 응답을 늦춘 동안(0.25초~) 불러오는 표시가 한 번도 없음
  if (c.delay && own.length && c.pend && c.pend.n > 0 && !c.pend.loading) {
    const look = c.pend.frozen ? "앞 화면이 그대로 멈춰 보임" : c.pend.blank ? "빈 화면" : c.pend.noneWhileLoading ? "'없습니다' 안내가 잘못 보임" : "새 화면 틀만(표시 없음)";
    add("불러오는 표시 없음", c, `${c.delay / 1000}초 늦춤: ${look}`);
  } else if (c.delay && own.length && c.pend?.noneWhileLoading) add("불러오는 표시 없음", c, `${c.delay / 1000}초 늦춤: 불러오는 동안 '없습니다' 안내가 함께 보임`);
  // 3. 실패 때 안내 없음
  if (c.fail && reqs.length && !own.length) { if (!(c.seen ?? {}).error) add("배경 확인 실패 안내 없음", c, `${c.fail}: ${reqs.map((q) => q.a).join(", ")} 만 실패 — 화면은 앞 자료 그대로, 안내 없음`); }
  else if (c.fail && reqs.length) {
    const s = c.seen ?? c.after ?? {};
    if (!s.error) add("실패 때 안내 없음", c, `${c.fail}: ${c.after?.loading ? "끝없는 불러오기" : c.after?.blank ? "빈 화면" : c.after?.same ? "앞 화면 그대로(아무 안내 없음)" : "안내 없이 화면만 바뀜"}`);
    else if (c.after?.loading) add("실패 때 안내 없음", c, `${c.fail}: 오류 글은 있으나 불러오는 표시가 끝나지 않음`);
    else if (!s.retry) add("다시 시도 없음", c, `${c.fail}: '${(s.errText || "").slice(0, 40)}' — [다시 시도] 없음`);
  }
  // 4. 두 번 눌림: 응답 전에 한 번 더 눌렀을 때 같은 요청이 두 번
  // 쓰기(저장·옮기기 등)가 두 번 = 흠. 읽기만 두 번 = 따로(헛된 요청)
  const wDup = (c.dup ?? []).filter((d) => WRITE.test(d.split("×")[0])), rDup = (c.dup ?? []).filter((d) => !WRITE.test(d.split("×")[0]));
  if (c.dbl && wDup.length) add("두 번 눌림", c, wDup.join(", "));
  if (c.dbl && rDup.length) add("두 번 누르면 읽기 두 번", c, rDup.join(", "));
  // 같은 요청 되풀이(한 번 눌렀는데)
  if (!c.dbl && !c.fail && c.dup?.length) add("같은 요청 되풀이", c, c.dup.join(", "));
  // 6. 콘솔 오류(실패를 일부러 만든 경우는 뺌)
  if (!c.fail && c.logs?.length) for (const l of c.logs) add("콘솔 오류", c, l.slice(0, 120));
  // 늦은 응답 중 끝나지 않음
  // 늦춘 만큼보다 15초 넘게 더 걸림: 대개 요청이 앞 응답을 기다려 차례로 나가는 경우(늦춤 × 요청 수)
  // 자기 요청이 하나도 없으면 셈하지 않음(늦춘 주기 확인이 늘 떠 있어 도구가 '조용함'을 못 잰 것)
  if (!c.fail && c.settle === -1 && own.length && own.length === reqs.length) add("끝나지 않음", c, `${c.delay ? `${c.delay / 1000}초 늦춤에서 ` : ""}늦춤+15초 안에 다 뜨지 않음(그동안 요청 ${own.length}개: ${[...new Set(own.map((q) => q.a))].join(", ")})`);
}
for (const s of R.save ?? []) if (s.dup?.length) {
  const c = { ws: s.ws, from: s.key, kind: "저장 단추", label: s.label, ds: s.ds, role: s.role, fromTitle: "" };
  add("두 번 눌림", c, s.dup.join(", "));
}
// 5. 느린 서버 동작(서버 다시 부르기, 가운데 값 > 1초)
const slow = (R.server ?? []).filter((s) => s.med > SLOW_MS).sort((a, b) => b.med - a.med);
for (const r of R.race ?? []) if (!r.ok && !r.skip) {
  const c = { ws: r.ws, from: r.key, kind: r.what, label: "", ds: r.ds, role: r.role, fromTitle: "" };
  add("늦은 응답이 덮음", c, (r.urlOk ? "주소는 나중 것인데 화면 내용이 나중 것만 연 화면과 다름" : "주소가 앞 것으로 돌아감") + (r.want !== undefined ? ` (조건 기대 ${r.want || "-"} · 실제 ${r.got || "-"}${r.wantH1 !== r.gotH1 ? ` · 제목 기대 ${r.wantH1} · 실제 ${r.gotH1}` : ""})` : "") + (r.diff ? ` — ${r.diff}` : ""));
}
for (const b of R.back ?? []) if (!b.ok) add("뒤로 가기 다름", { ws: b.ws, from: b.from, kind: "뒤로 가기", label: "", ds: b.ds, role: b.role, fromTitle: "" }, `기대 ${b.expect} · 실제 ${b.got}`);
for (const r of R.reload ?? []) if (!r.same) add("새로 고침 다름", { ws: r.ws, from: r.key, kind: "새로 고침", label: "", ds: r.ds, role: r.role, fromTitle: "" }, `제목 '${r.before.t}' → '${r.after.t}' · 주소 ${r.before.h} → ${r.after.h}`);

for (const d of D.values()) {
  const m = CAUSES.find((x) => (!x.match.type || x.match.type === d.type) && (!x.match.kind || x.match.kind === d.kind) && (!x.match.key || new RegExp(x.match.key).test(d.key)));
  d.where = m?.where ?? ""; d.fix = m?.fix ?? ""; d.note = m?.note ?? "";
}
const all = [...D.values()];
const n = (t) => all.filter((d) => d.type === t).length;
const MAIN = ["무반응", "불러오는 표시 없음", "실패 때 안내 없음", "두 번 눌림", "콘솔 오류"];
const total = MAIN.reduce((a, t) => a + n(t), 0) + slow.length;
const L = [];
L.push(`화면 ${screens.length}개, 누른 곳 ${targets.size}개(누른 횟수 ${clicks.length}), 흠 ${total}개(무반응 ${n("무반응")} · 불러오는 표시 없음 ${n("불러오는 표시 없음")} · 실패 때 안내 없음 ${n("실패 때 안내 없음")} · 두 번 눌림 ${n("두 번 눌림")} · 느린 서버 동작 ${slow.length} · 콘솔 오류 ${n("콘솔 오류")})`);
L.push("");
L.push(`# 누름 점검 결과(항목 117)`);
L.push("");
L.push(`- 기준 커밋: \`${R.head || "?"}\` · 시작 ${R.started} · 자료 ${(R.sets ?? []).join(" / ")} · 깊이 재기 자료 ${R.deep} (관리 역할)`);
L.push(`- 그 밖에 본 것: 다시 시도 없음 ${n("다시 시도 없음")} · 배경 확인 실패 안내 없음 ${n("배경 확인 실패 안내 없음")} · 두 번 누르면 읽기 두 번 ${n("두 번 누르면 읽기 두 번")} · 같은 요청 되풀이 ${n("같은 요청 되풀이")} · 늦은 응답이 덮음 ${n("늦은 응답이 덮음")}(시험 ${(R.race ?? []).length}) · 새로 고침 다름 ${n("새로 고침 다름")}(시험 ${(R.reload ?? []).length}) · 뒤로 가기 다름 ${n("뒤로 가기 다름")}(시험 ${(R.back ?? []).length}) · 끝나지 않음 ${n("끝나지 않음")}`);
L.push(`- 한 번 누른 것(늦춤 없음) 기준 첫 변화: 가운데 ${median(base.map((c) => c.first).filter((x) => x !== null))}ms · 가장 늦은 것 ${Math.max(0, ...base.map((c) => c.first ?? 0))}ms · 다 뜰 때까지 가운데 ${median(base.map((c) => c.settle).filter((x) => x >= 0))}ms`);
L.push("");
L.push("## 흠 표");
L.push("");
L.push("| 메뉴 › 화면 › 누른 것 | 흠 종류 | 잰 값 | 파일:줄 | 고침 자리 | 자료/역할 |");
L.push("|---|---|---|---|---|---|");
const ORDER = [...MAIN, "다시 시도 없음", "배경 확인 실패 안내 없음", "두 번 누르면 읽기 두 번", "같은 요청 되풀이", "늦은 응답이 덮음", "새로 고침 다름", "뒤로 가기 다름", "끝나지 않음"];
for (const d of all.sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type) || a.at.localeCompare(b.at, "ko"))) {
  const vals = [...new Set(d.vals)];
  L.push(`| ${esc(d.at)} | ${d.type} | ${esc(vals.slice(0, 3).join(" / "))}${vals.length > 3 ? ` 외 ${vals.length - 3}` : ""}${d.shots.size ? ` (사진 ${[...d.shots][0]}.png)` : ""} | ${esc(d.where)} | ${esc(d.fix)}${d.note ? ` — ${esc(d.note)}` : ""} | ${[...d.who].join(", ")} |`);
}
L.push("");
L.push(`## 느린 서버 동작(자료 ${(R.server ?? [])[0]?.ds ?? "-"}, 1초 넘는 것)`);
L.push("");
if (!(R.server ?? []).length) L.push("서버 다시 부르기를 하지 않았다.");
else {
  L.push(`다시 부른 읽기 동작 ${(R.server ?? []).length}개 중 ${slow.length}개가 1초를 넘었다.`);
  L.push("");
  L.push("| 동작 | 부른 화면 | 걸린 시간(3번) | 느린 질의(시험 DB 기록, 200ms 넘는 것 위 3개) |");
  L.push("|---|---|---|---|");
  for (const s of slow) L.push(`| ${s.action} | ${esc((s.screens ?? []).slice(0, 3).join(", "))} | ${s.ms.join(" / ")}ms | ${esc((s.slowQ ?? []).map((q) => `${q.ms}ms: ${q.q.slice(0, 160)}`).join(" ‖ ") || "-")} |`);
  const top = [...(R.server ?? [])].sort((a, b) => b.med - a.med).slice(0, 10);
  L.push("");
  L.push("가장 느린 10개(1초 아래 포함): " + top.map((s) => `${s.action} ${s.med}ms`).join(" · "));
}
L.push("");
L.push("## 닿지 못한 것");
L.push("");
for (const u of R.unreachable ?? []) L.push(`- ${u.ds}/${u.ws}/${u.role}: ${u.what} — ${u.why}`);
for (const x of new Set(R.notes ?? [])) L.push(`- ${x}`);
writeFileSync(outPath, L.join("\n") + "\n");
console.log(L[0]);

function median(a) { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; }
function esc(s) { return String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " "); }
