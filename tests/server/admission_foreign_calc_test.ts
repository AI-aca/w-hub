// 7-A-1 외고·국제고 입시 시험: (1) 계산 대조 — 옛 외고 원본 함수(그대로 떼어 온 wadmission/foreign_original.js)와 W-HUB lib/admission_foreign.ts 를
// 무작위·경계 가상 자료로 비교해 차이 0 인지, 일부러 고장 낸 계산은 잡아내는지 본다. (2) 구조 — migration 0023 의 칸·표·제약·권한, 다시 실행해도 같은지.
//   비교: 160점 채점 전체 결과(점수 글자·감점·영어 점수·동점자 8칸) · 점수 근거 카드 4장 · DB 칸(total·tb_string·alert)으로 다시 만든 점수 글자
//         · 목록 정렬(점수 → 동점자, '미정' 짝 학기) · 반별 인원 한 줄 · 공통과제 학년도 판정 · 체크리스트 배제 사항(새/옛 형식)
//         · 모의면접 toMin·fromMin·slotTimes·dayLabel·parseMD·computeWarnings·autoRound
//   일부러 다름: 성적 칸에 숫자·참거짓이 오면 원본은 멈춘다 → 그런 자료는 비교에서 빼고 W-HUB 가 멈추지 않는지만 본다.
// 로컬 Postgres :5433(db_reset 후) — 주소는 SUPABASE_DB_URL 로 바꿀 수 있다. 학생·학교·문장 모두 지어낸 가상 자료.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok, rejects } from "node:assert";
import postgres from "postgres";
import * as O0 from "./wadmission/foreign_original.js";
import * as W from "../../supabase/functions/api/lib/admission_foreign.ts";
import { rng } from "./wadmission/gen.ts";
// deno-lint-ignore no-explicit-any
const O: any = O0; // 원본은 타입 없는 JS
type J = Record<string, unknown>;
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const same = (a: unknown, b: unknown) => { try { deepStrictEqual(a, b); return true; } catch { return false; } };
const tryRun = <T>(f: () => T): { ok: true; v: T } | { ok: false } => { try { return { ok: true, v: f() }; } catch { return { ok: false }; } };
const opts = { sanitizeOps: false, sanitizeResources: false };

const SEEDS = [20261213, 7, 777];
const CASES = Number(Deno.env.get("ADMISSION_FOREIGN_CASES") ?? 700); // 씨앗 3 × 700 = 함수마다 2,100건
const COUNT: Record<string, { n: number; diff: number; skipped: number }> = {};
const tally = (k: string, n: number, diff: number, skipped = 0) => {
  const c = (COUNT[k] ??= { n: 0, diff: 0, skipped: 0 });
  c.n += n; c.diff += diff; c.skipped += skipped;
};
type R = () => number;
const pick = <T>(r: R, a: T[]) => a[Math.floor(r() * a.length)];
const int = (r: R, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));

// ── 가상 자료 ──────────────────────────────────────────────────────────────
const GRADES: unknown[] = ["A", "A", "A", "B", "C", "D", "E", "a", "b", "", " ", "F", "미정", "A+", null, undefined];
function grades(r: R, numbers: boolean): unknown {
  if (r() < 0.08) return pick(r, [undefined, null, {}, "가상 글자", []]);
  const o: J = {};
  for (const s of ["2-1", "2-2", "3-1", "3-2", "1-1"]) if (r() < 0.85) o[s] = numbers && r() < 0.3 ? pick(r, [5, true, 1]) : pick(r, GRADES);
  return o;
}
const ATT: unknown[] = [0, 0, 0, 1, 2, 3, 5, 9, 12, 30, "3", "2회", "", "1.9", "가", null, undefined, -1, -12];
function record(r: R, numbers = false): J {
  const att: J = {};
  for (const k of ["unexcusedAbsences", "unexcusedLates", "unexcusedEarlyLeaves", "unexcusedResults"]) if (r() < 0.9) att[k] = pick(r, ATT);
  return {
    englishGrades: grades(r, numbers), koreanGrades: grades(r, numbers), socialGrades: grades(r, numbers),
    attendance: r() < 0.1 ? pick(r, [undefined, null, "가", 3]) : att,
    schoolViolence: pick(r, ["", "없음", "가상 학폭 기록 1건", undefined, null]),
  };
}

// ── 1. 160점 채점 · 카드 · DB 칸 ───────────────────────────────────────────
type Calc = (d: J) => ReturnType<typeof W.calculateRecordScore>;
function compareScore(calc: Calc, key = "calculateRecordScore") {
  let diff = 0;
  for (const seed of SEEDS) {
    const r = rng(seed);
    for (let i = 0; i < CASES; i++) {
      const d = record(r);
      const o = O.calculateRecordScore(d), w = calc(d);
      const s = W.scoreForeign(d), c = W.foreignColumns(s);
      const good = same(w, o) && W.scoreText(c.total, c.tb_string, c.alert) === o.totalScore && c.alert === o.totalScore.endsWith(" 🚨")
        && same(W.generateScoreCardsData(d, w), O.generateScoreCardsData(d, o)) && fillOf(d) === o.englishScore;
      if (!good && key === "calculateRecordScore" && diff === 0) console.error("첫 차이", seed, i, JSON.stringify(d));
      if (!good) diff++;
      tally(key, 1, good ? 0 : 1);
    }
  }
  return diff;
}
/** 원본 fillMissingGrades 는 calculateRecordScore 안에만 있다 → W-HUB 가 채운 4학기의 점수 합이 원본 영어 점수와 같은지로 본다 */
const fillOf = (d: J) => 160 - W.SEMS.reduce((a, s) => a + 40 - pointsOf(W.fillMissingGrades(d.englishGrades || {})[s]), 0);
const pointsOf = (g: string) => ({ A: 40, B: 36, C: 32, D: 28, E: 24 } as Record<string, number>)[g];

Deno.test("160점 채점·카드 4장·DB 칸: 원본과 무작위 2,100건 차이 0, 고장 낸 계산은 잡음", () => {
  eq(compareScore(W.calculateRecordScore), 0);
  // 고장 변이 1: 지각을 빼먹음 · 2: 영어 빈 학기를 B 로 채움
  ok(compareScore((d) => W.calculateRecordScore({ ...d, attendance: { ...(d.attendance as J ?? {}), unexcusedLates: 0 } }), "고장:지각") > 0);
  ok(compareScore((d) => W.calculateRecordScore({ ...d, englishGrades: { "2-1": "B", ...(d.englishGrades as J ?? {}) } }), "고장:빈학기B") > 0);
});

Deno.test("경계: 빈 학기 채우기 규칙 · 출결 감점 4점 상한 · 동점자 미정 · 원본이 멈추는 입력(숫자 성적)은 W-HUB 가 멈추지 않음", () => {
  eq(W.fillMissingGrades({ "2-2": "C" }), { "2-1": "C", "2-2": "C", "3-1": "C", "3-2": "C" });
  eq(W.fillMissingGrades({ "3-1": "B", "3-2": "D" }), { "2-1": "B", "2-2": "D", "3-1": "B", "3-2": "D" });
  eq(W.fillMissingGrades({}), { "2-1": "A", "2-2": "A", "3-1": "A", "3-2": "A" });
  const s = W.scoreForeign({ englishGrades: { "2-1": "A", "2-2": "B" }, attendance: { unexcusedAbsences: 9, unexcusedLates: 5 } });
  eq([s.englishScore, s.deduction, s.alert], [152, 4, true]);
  eq(W.foreignColumns(s), { total: 148, tb_string: "미정-미정-미정-미정-미정-미정-미정-미정", alert: true });
  eq([W.scoreText(null, "", false), W.foPt(null), W.foPt(0), W.scoreSay(null, "", false)], ["점수 없음", "점수 없음", "0점", "생기부 점수 없음"], "점수가 빈 기록(옮겨 온 것)의 글 — 0점과 다름");
  eq(W.scoreText(148, "미정-미정-미정-미정-미정-미정-미정-미정", true), O.calculateRecordScore({ englishGrades: { "2-1": "A", "2-2": "B" }, attendance: { unexcusedAbsences: 9, unexcusedLates: 5 } }).totalScore);
  let skipped = 0;
  for (const seed of SEEDS) {
    const r = rng(seed + 9);
    for (let i = 0; i < 300; i++) {
      const d = record(r, true);
      const o = tryRun(() => O.calculateRecordScore(d));
      const w = W.calculateRecordScore(d); // 멈추지 않아야 함
      ok(typeof w.totalScore === "string");
      if (!o.ok) { skipped++; continue; }
      eq(w, o.v);
    }
  }
  ok(skipped > 0, "원본이 멈추는 자료가 실제로 섞였어야 함");
  tally("숫자 성적(원본 멈춤 제외)", 900 - skipped, 0, skipped);
});

Deno.test("동점자 카드의 쉬운 말: '컷오프' 가 한 글자도 안 남고, 점수 · 순서 · 경고가 붙는 줄 · 다른 카드는 그대로", () => {
  let warn = 0, calm = 0;
  for (const seed of SEEDS) {
    const r = rng(seed + 5);
    for (let i = 0; i < 300; i++) {
      const d = record(r), a = W.generateScoreCardsData(d, W.calculateRecordScore(d)), b = W.plainTie(a), t = b[2];
      ok(!/컷오프|경합|발목/.test(JSON.stringify(b)), JSON.stringify(t));
      eq([b[0], b[1], b[3]], [a[0], a[1], a[3]]);
      eq([t.key, t.score, t.max, t.range, t.quote.length], [a[2].key, a[2].score, a[2].max, a[2].range, a[2].quote.length]);
      eq(t.quote.map((q) => q.includes("(동점일 때 불리한 요인)")), a[2].quote.map((q) => q.includes("(컷오프 감점 요인)")));
      eq(t.quote.map((q) => q.split(" 🚨")[0]), a[2].quote.map((q) => q.split(" 🚨")[0]));
      const risky = a[2].title.includes("[컷오프 위험]");
      eq(t.title.includes("[동점이면 밀릴 수 있음]"), risky);
      if (risky) { warn++; eq(t.desc?.match(/: (\d+)순위\)$/)?.[1], a[2].desc?.match(/: (\d+)순위\)$/)?.[1]); } else calm++;
    }
  }
  ok(warn > 0 && calm > 0, "두 경우가 모두 섞였어야 함");
});

// ── 2. 목록 정렬 ───────────────────────────────────────────────────────────
function compareSort(cmp: typeof W.compareForeign, key = "정렬") {
  let diff = 0;
  for (const seed of SEEDS) {
    const r = rng(seed + 1);
    for (let i = 0; i < CASES; i++) {
      const n = int(r, 2, 25), rows: { id: number; recordScore: string; total: number | null; tb_string: string }[] = [];
      for (let k = 0; k < n; k++) {
        if (r() < 0.15) { rows.push({ id: k, recordScore: "", total: null, tb_string: "" }); continue; }
        const d = r() < 0.3 && rows.length ? record(rng(seed * 100 + k)) : record(r);
        const c = W.foreignColumns(W.scoreForeign(d));
        rows.push({ id: k, recordScore: O.calculateRecordScore(d).totalScore, ...c });
      }
      const dir = r() < 0.5 ? "asc" : "desc";
      const o = O.sortRows(rows.map((x) => ({ ...x })), "recordScoreOnly", dir).map((x: { id: number }) => x.id);
      const w = rows.slice().sort((a, b) => cmp(a, b, dir === "asc" ? 1 : -1)).map((x) => x.id);
      const t = rows.slice().sort((a, b) => W.compareScoreText(a.recordScore, b.recordScore, dir === "asc" ? 1 : -1)).map((x) => x.id);
      const good = same(w, o) && same(t, o);
      if (!good) diff++;
      tally(key, 1, good ? 0 : 1);
    }
  }
  return diff;
}
Deno.test("목록 정렬(점수 → 동점자 앞 4칸, '미정'은 짝 학기): 원본과 2,100건 차이 0, 동점자를 안 보는 정렬은 잡음", () => {
  eq(compareSort(W.compareForeign), 0);
  ok(compareSort((a, b, dir) => ((a.total || 0) - (b.total || 0)) * dir, "고장:동점자무시") > 0);
});

// ── 3. 반별 인원 · 공통과제 ─────────────────────────────────────────────────
function compareClass(f: typeof W.classCounts, key = "반별 인원") {
  let diff = 0;
  for (const seed of SEEDS) {
    const r = rng(seed + 2);
    for (let i = 0; i < CASES; i++) {
      const n = int(r, 0, 30), list: J[] = [];
      for (let k = 0; k < n; k++) {
        list.push({ classGroup: pick(r, ["A반", "B반", "C반", "", " ", "가상반", " A반 ", "1반", "10반", "2반", null]), is_hidden: r() < 0.2, admissionYear: pick(r, ["2027", "2028", ""]) });
      }
      const hide = r() < 0.7, year = pick(r, ["전체", "2027", "2028", "2029"]);
      const o = O.dashboardSummary(list, hide, year);
      const w = f(list.map((s) => ({ class_group: s.classGroup as string, hidden: s.is_hidden as boolean, school_year: s.admissionYear as string })), hide, year);
      const good = n === 0 ? o === "" && w.text === "전체 0명" : o === w.text && w.total + 0 === w.groups.reduce((a, [, c]) => a + c, 0);
      if (!good) diff++;
      tally(key, 1, good ? 0 : 1);
    }
  }
  return diff;
}
Deno.test("반별 인원 한 줄(숨김·학년도 기준, 학급 미정 맨 뒤): 원본과 2,100건 차이 0, 고장(숨김 무시)은 잡음", () => {
  eq(compareClass(W.classCounts), 0);
  ok(compareClass((rows, _h, y) => W.classCounts(rows, false, y), "고장:숨김무시") > 0);
});

function assignList(r: R): unknown {
  const kind = r();
  if (kind < 0.05) return pick(r, [null, "가", 3, {}]);
  const n = int(r, 0, 4), out: unknown[] = [];
  const old = r() < 0.35;
  for (let i = 0; i < n; i++) {
    if (r() < 0.05) { out.push(pick(r, [null, 0, "가"])); continue; }
    const year = pick(r, ["2027", "2028", "2029", 2027, ""]);
    if (old || r() < 0.05) out.push({ year, content: pick(r, ["", "가상 과제 글", "가상 과제 2"]) });
    else out.push({ year, questions: r() < 0.1 ? "가" : Array.from({ length: int(r, 0, 3) }, (_, k) => ({ label: `과제${k + 1}`, content: "가상" })) });
  }
  return out;
}
Deno.test("공통과제 학년도 판정(새 묶음·옛 단일형·잘못된 값): 원본과 2,100건 차이 0, DB 줄 판정도 같음", () => {
  let n = 0, diff = 0, rowsChecked = 0;
  for (const seed of SEEDS) {
    const r = rng(seed + 3);
    for (let i = 0; i < CASES; i++) {
      const list = assignList(r), year = pick(r, ["2027", "2028", 2027, "", null, undefined]);
      const o = O.hasCommon(list, year), w = W.hasCommonAssignmentForYear(list, year);
      n++; if (o !== w) diff++;
      // 새 묶음 형식이고 학년도가 겹치지 않을 때: W-HUB 표(과제 한 줄 = 한 문항)로 바꿔도 같은 답
      if (Array.isArray(list) && list.length && list.every((a) => a && Array.isArray((a as J).questions) && /^\d{4}$/.test(String((a as J).year)) && typeof (a as J).year === "string")
        && new Set(list.map((a) => (a as J).year)).size === list.length && typeof year === "string" && /^\d{4}$/.test(year)) {
        const rows = list.flatMap((a) => ((a as J).questions as unknown[]).map(() => ({ school_year: Number((a as J).year) })));
        rowsChecked++;
        if (W.hasAssignmentRows(rows, Number(year)) !== o) diff++;
      }
    }
  }
  tally("공통과제", n, diff);
  eq(diff, 0);
  ok(rowsChecked > 50, `DB 줄 판정 비교 건수 ${rowsChecked}`);
  ok([...Array(50)].some((_, i) => { const l = assignList(rng(i)); return O.hasCommon(l, "2027") !== (!W.hasCommonAssignmentForYear(l, "2027")); }), "고장(뒤집기)은 잡음");
});

// ── 4. 체크리스트 배제 사항 ─────────────────────────────────────────────────
const EX_WORDS = ["가상 대회 수상", "토익 900점 & 상", "<가상> 기관 이름", "부모님이 \"가상\" 직업", "해외 가상 연수", "", "가"];
function checklistJson(r: R): string {
  const data: J = { checklist: [] };
  const k = r();
  if (k < 0.15) { /* 배제 사항 칸 없음 */ } else if (k < 0.2) data.exclusions = pick(r, ["가", 0, null, true]);
  else {
    const ex: J = {};
    if (r() < 0.5) ex.found = pick(r, [true, false, "", "예", 0]);
    if (r() < 0.4) ex.detail = pick(r, EX_WORDS);
    if (r() < 0.65) {
      ex.items = r() < 0.05 ? "가" : Array.from({ length: int(r, 0, 5) }, () => r() < 0.1 ? pick(r, [null, "가", 0]) as unknown : {
        level: pick(r, ["0점 위험", "감점 위험", "0점", "", undefined, "감점"]), sentence: r() < 0.8 ? pick(r, EX_WORDS) : undefined, reason: r() < 0.7 ? pick(r, EX_WORDS) : undefined,
      });
    }
    data.exclusions = ex;
  }
  const s = JSON.stringify(data);
  return pick(r, [s, "```json\n" + s + "\n```", "```\n" + s + "```", "  " + s + "  "]);
}
const exEsc = (v: unknown) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** 원본 HTML → 판정 모양(갈래·문장 순서·0점 여부·글자) */
function sigOfHtml(h: string): J {
  if (!h) return { kind: "none" };
  if (h.includes("[배제 사항 발견]")) {
    const items = [...h.matchAll(/<li[\s\S]*?>(0점 위험|감점 위험)<\/span>\s*<span style="font-weight: normal;">'([\s\S]*?)'<\/span>\s*<div[^>]*>→ ([\s\S]*?)<\/div>/g)]
      .map((m) => [m[1] === "0점 위험", m[2], m[3]]);
    return { kind: "items", n: Number(/문장이 (\d+)개/.exec(h)![1]), items };
  }
  if (h.includes("[위반 감지]")) return { kind: "legacy", detail: /예시: ([\s\S]*?)<\/span>/.exec(h)![1] };
  if (h.includes("(이전 기준 검사)")) return { kind: "clean_legacy" };
  return { kind: "clean" };
}
function sigOfVerdict(v: W.ExVerdict): J {
  if (v.kind === "items") {
    const items = [...v.zero.map((it) => [true, exEsc(it.sentence), exEsc(it.reason)]), ...v.minus.map((it) => [false, exEsc(it.sentence), exEsc(it.reason)])];
    return { kind: "items", n: items.length, items };
  }
  if (v.kind === "legacy") return { kind: "legacy", detail: exEsc(v.detail) };
  return { kind: v.kind };
}
Deno.test("체크리스트 배제 사항(새 형식 0점/감점 위험 · 옛 형식 found/detail · 칸 없음): 원본과 2,100건 차이 0, 고장(순서 뒤집기)은 잡음", () => {
  let diff = 0, caught = 0;
  const kinds = new Set<string>();
  for (const seed of SEEDS) {
    const r = rng(seed + 4);
    for (let i = 0; i < CASES; i++) {
      const s = checklistJson(r);
      const o = sigOfHtml(O.exclusionsOf(s)), v = W.exclusionVerdict(W.parseChecklist(s)), w = sigOfVerdict(v);
      kinds.add(String(o.kind));
      if (!same(w, o)) diff++;
      if (v.kind === "items" && v.zero.length && v.minus.length && !same(sigOfVerdict({ kind: "items", zero: v.minus, minus: v.zero }), o)) caught++;
    }
  }
  tally("배제 사항", SEEDS.length * CASES, diff);
  eq(diff, 0);
  eq([...kinds].sort(), ["clean", "clean_legacy", "items", "legacy", "none"], "다섯 갈래가 모두 나와야 함");
  ok(caught > 50, `0점/감점 순서를 바꾼 고장을 잡은 건수 ${caught}`);
  for (const bad of ["{", "```json\n{\n```x"]) { ok(!tryRun(() => O.exclusionsOf(bad)).ok); ok(!tryRun(() => W.parseChecklist(bad)).ok); }
});

// ── 5. 모의면접 일정 ───────────────────────────────────────────────────────
const TIMES = ["09:00", "9:00", "10:30", "12:00", "13:10", "18:00", " 14:00 ", "25:00", "7:5", "", "가"];
function mockWorld(r: R) {
  const links = ["stuA", "stuB", "stuC", "stuD", "stuE", "stuX"]; // stuX = 명단에 없는 학생
  const schools = ["별빛국제고", "하늘외고", "가상외고", ""];
  const students = links.slice(0, 5).map((l, i) => ({ studentLink: l, name: `가상학생${i + 1}`, targetSchool: pick(r, schools) + (r() < 0.1 ? " " : "") }));
  const days = Array.from({ length: int(r, 1, 5) }, (_, i) => ({
    id: i + 1, day_date: `2027-${String(int(r, 9, 11)).padStart(2, "0")}-${String(int(r, 1, 28)).padStart(2, "0")}`,
    start_time: pick(r, TIMES), end_time: pick(r, TIMES), slot_minutes: pick(r, [20, 30, 20, "30", "", 0, "가"]),
  }));
  const slots = Array.from({ length: int(r, 0, 14) }, (_, i) => {
    const link = pick(r, links);
    return { id: i + 1, day_id: int(r, 1, days.length + 1), slot_time: pick(r, ["09:00", "09:20", "09:40", "10:00"]), interviewer: pick(r, ["가", "나"]),
      student_link: link, student_id: link, round: pick(r, [1, 1, 2, 2, "2", 3]) };
  });
  const sch = schools.filter(Boolean).map((s) => ({ school: s, actual_date: pick(r, ["10/18", "10.5", "10월 20일 (토)", "", "9/1", "미정", "11 / 3"]) }));
  return { students, days, slots, sch };
}
function compareMock(f: typeof W.computeWarnings, key = "모의면접") {
  let diff = 0;
  for (const seed of SEEDS) {
    const r = rng(seed + 5);
    for (let i = 0; i < CASES; i++) {
      const m = mockWorld(r);
      const cur = r() < 0.5 && m.slots.length ? pick(r, m.slots) : null;
      const o = O.mockOf({ days: m.days, slots: m.slots, schools: m.sch }, m.students, cur);
      const stuOf = (id: string) => { const s = m.students.find((x) => String(x.studentLink) === String(id)); return s ? { name: s.name, target_school: s.targetSchool } : null; };
      const act = (school: string) => m.sch.find((x) => x.school === school)?.actual_date || "";
      const ow = o.computeWarnings(), w = f(m.days, m.slots, stuOf, act);
      let good = same(w.list, ow.list) && same(w.cells, ow.cells);
      for (const d of m.days) good &&= same(W.slotTimes(d), o.slotTimes(d)) && W.dayLabel(d.day_date) === o.dayLabel(d.day_date);
      for (const t of TIMES) good &&= Object.is(W.toMin(t), o.toMin(t));
      const n = int(r, 0, 1500);
      good &&= W.fromMin(n) === o.fromMin(n);
      const md = pick(r, ["10/18", "1.2", "12월 31일", "가", "", "13/40"]), y = int(r, 2026, 2028);
      good &&= same(W.parseMD(md, y)?.getTime() ?? null, o.parseMD(md, y)?.getTime() ?? null);
      const link = pick(r, ["stuA", "stuB", "stuC", "stuX"]);
      good &&= W.autoRound(m.slots, link, cur?.id) === o.autoRound(link);
      if (!good && key === "모의면접" && diff === 0) console.error("첫 차이", seed, i, JSON.stringify(m));
      if (!good) diff++;
      tally(key, 1, good ? 0 : 1);
    }
  }
  return diff;
}
Deno.test("모의면접 일정(칸 시각·날짜 글자·실제 면접일 읽기·확인 필요 5가지·차수 자동): 원본과 2,100건 차이 0, 고장은 잡음", () => {
  eq(compareMock(W.computeWarnings), 0);
  ok(compareMock((d, s, so, a) => { const x = W.computeWarnings(d, s, so, a); return { ...x, list: x.list.filter((t) => !t.includes("먼저")) }; }, "고장:순서경고빠짐") > 0);
  eq(W.slotTimes({ start_time: "09:00", end_time: "10:10", slot_minutes: 30 }), ["09:00", "09:30"], "끝 시각을 넘는 칸은 만들지 않음");
  eq(W.slotTimes({ start_time: "00:00", end_time: "23:59", slot_minutes: 20 }).length, 60, "최대 60칸");
  for (const [k, v] of Object.entries(COUNT)) console.log(`대조 ${k}: ${v.n}건, 차이 ${v.diff}, 원본 오류로 뺀 것 ${v.skipped}`);
});

// ── 6. 구조: migration 0023 ────────────────────────────────────────────────
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const MIG = new URL("../../supabase/migrations/0023_admission_yonsei.sql", import.meta.url);
const NEW = ["assignments", "assignment_answers", "common_interview_questions", "common_interview_flags", "mock_interview_days", "mock_interview_slots", "mock_interview_schools"];
const COLS: Record<string, string[]> = {
  assignments: ["id", "workspace_id", "school_year", "label", "content", "sort", "ver", "created_by", "updated_by", "created_at", "updated_at", "legacy_key"],
  assignment_answers: ["id", "track_id", "label", "answer", "ver", "updated_by", "updated_at", "legacy_key"],
  common_interview_questions: ["id", "workspace_id", "school_year", "school_name", "sort_order", "question", "created_by", "created_at", "legacy_key"],
  common_interview_flags: ["id", "workspace_id", "school_year", "school_name", "exclude_common", "ver", "updated_by", "updated_at"],
  mock_interview_days: ["id", "workspace_id", "school_year", "day_date", "category", "start_time", "end_time", "slot_minutes", "breaks", "interviewers", "ver",
    "created_by", "updated_by", "created_at", "updated_at", "legacy_key", "kind"], // kind = 0041 에서 더함(영재학교·과학고 탭, 항목 170)
  mock_interview_slots: ["id", "workspace_id", "day_id", "slot_time", "interviewer", "student_id", "round", "ver", "created_by", "updated_by", "created_at", "updated_at", "legacy_key"],
  mock_interview_schools: ["id", "workspace_id", "school_year", "school_name", "actual_date", "ver", "updated_by", "updated_at"],
};

Deno.test({ name: "0023 구조: 새 표 7개 칸 · RLS 켜짐 · 정책 whub_app_all 하나 · 공개 키 권한 0 · whub_app 읽기·쓰기 · 넓힌 칸 3개 · 입시 영역은 꺼진 그대로", ...opts, fn: async () => {
  const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
  try {
    for (const t of NEW) {
      const c = await sql`select array_agg(column_name::text order by column_name) as a from information_schema.columns where table_schema = 'admission' and table_name = ${t}`;
      eq(c[0].a, [...COLS[t]].sort(), t);
      const [p] = await sql`select c.relrowsecurity as rls,
          has_table_privilege('anon', c.oid, 'select,insert,update,delete,truncate,references,trigger') as anon,
          has_table_privilege('authenticated', c.oid, 'select,insert,update,delete,truncate,references,trigger') as auth,
          has_table_privilege('whub_app', c.oid, 'select') and has_table_privilege('whub_app', c.oid, 'insert') and has_table_privilege('whub_app', c.oid, 'update')
            and has_table_privilege('whub_app', c.oid, 'delete') as app,
          has_sequence_privilege('anon', (${"admission." + t + "_id_seq"})::regclass, 'usage,select,update') as seq_anon,
          has_sequence_privilege('whub_app', (${"admission." + t + "_id_seq"})::regclass, 'usage') as seq_app,
          (select array_agg(policyname::text || ':' || array_to_string(roles, ',')) from pg_policies x where x.schemaname = 'admission' and x.tablename = c.relname) as pol
        from pg_class c where c.oid = (${"admission." + t})::regclass`;
      eq({ ...p }, { rls: true, anon: false, auth: false, app: true, seq_anon: false, seq_app: true, pol: ["whub_app_all:whub_app"] }, t);
      // 모든 새 표는 작업공간 또는 등록 줄 칸이 있다(작업공간 격리)
      ok(COLS[t].includes("workspace_id") || COLS[t].includes("track_id"), t);
    }
    const con = async (rel: string, name: string) => (await sql`select pg_get_constraintdef(oid) as d from pg_constraint where conrelid = ${rel}::regclass and conname = ${name}`)[0]?.d;
    eq(await con("people.student_tracks", "student_tracks_track_check"), "CHECK ((track = ANY (ARRAY['sci'::text, 'foreign'::text])))");
    eq(await con("admission.diagnoses", "diagnoses_engine_check"), "CHECK ((engine = ANY (ARRAY['record'::text, 'sci'::text, 'foreign'::text])))");
    const add = await sql`select table_name || '.' || column_name || ' ' || data_type || ' ' || is_nullable || ' ' || coalesce(column_default, '') as x from information_schema.columns
                          where (table_schema, table_name, column_name) in (('admission', 'diagnoses', 'tb_string'), ('admission', 'diagnoses', 'alert'), ('admission', 'profiles', 'class_group')) order by 1`;
    eq(add.map((r) => r.x), ["diagnoses.alert boolean NO false", "diagnoses.tb_string text NO ''::text", "profiles.class_group text NO ''::text"]);
    const a = await sql`select workspace_id, ready from core.workspace_areas where area = 'admission' order by 1`;
    eq(a.map((r) => [r.workspace_id, r.ready]), [["weiz", false], ["yonsei", false]], "입시 영역 켜기 값은 그대로");
    const body = (await Deno.readTextFile(MIG)).split(/\r?\n/).filter((l) => !l.trimStart().startsWith("--")).join("\n");
    ok(!/workspace_areas|\bdrop\s+(table|column|schema)\b|\binsert\s+into\b|\bdelete\s+from\b|\bupdate\s+\w+\.\w+\s+set\b|\btruncate\b/i.test(body), "자료·표 지우기·바꾸기 없음");
    eq([...body.matchAll(/drop constraint if exists (\w+)/g)].map((m) => m[1]), ["student_tracks_track_check", "diagnoses_engine_check"], "허용 값 넓히기 2건만 갈아 끼움");
  } finally { await sql.end(); }
}});

Deno.test({ name: "0023 제약·다시 실행: 외고 등록·160점 진단·학급 · 새 표 유일 키·값 묶음·작업공간 짝·지우기 막음, 한 번 더 돌려도 자료·제약 그대로", ...opts, fn: async () => {
  const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
  // 정리는 이 시험이 넣은 줄의 id 로만 한다(같은 DB 의 다른 시험 줄을 지우지 않게 — PR #120 검수 N-1)
  const ids: Record<"st" | "tr" | "asg" | "ciq" | "flag" | "day" | "slot" | "school", (string | number)[]> = { st: [], tr: [], asg: [], ciq: [], flag: [], day: [], slot: [], school: [] };
  const keep = (k: keyof typeof ids, rows: { id: string | number }[]) => { ids[k].push(...rows.map((r) => r.id)); return rows; };
  try {
    const [s1] = await sql`insert into people.students (workspace_id, name, school_name) values ('yonsei', '가상외고생', '가상중') returning id`;
    const [s2] = await sql`insert into people.students (workspace_id, name, school_name) values ('weiz', '가상과학생', '가상중') returning id`;
    ids.st.push(s1.id, s2.id);
    const [tr] = await sql`insert into people.student_tracks (student_id, track, school_year) values (${s1.id}, 'foreign', 2027) returning id`;
    ids.tr.push(tr.id);
    await rejects(sql`insert into people.student_tracks (student_id, track, school_year) values (${s1.id}, 'gifted', 2027)`, /check/, "모르는 구분");
    const [p] = await sql`insert into admission.profiles (track_id, teacher_name) values (${tr.id}, '가상 선생님') returning class_group`;
    eq(p.class_group, "", "학급 기본 빈 값(학급 미정)");
    await sql`update admission.profiles set class_group = 'A반' where track_id = ${tr.id}`;
    await rejects(sql`update admission.profiles set class_group = ${"가".repeat(21)} where track_id = ${tr.id}`, /check/);
    const c = W.foreignColumns(W.scoreForeign({ englishGrades: { "2-1": "A", "2-2": "B" }, koreanGrades: { "3-2": "B" } }));
    const [dg] = await sql`insert into admission.diagnoses (student_id, engine, stage, total, tb_string, alert) values (${s1.id}, 'foreign', 'ALL', ${c.total}, ${c.tb_string}, ${c.alert})
                           returning total::float as total, tb_string, alert`;
    eq({ ...dg }, c, "160점 칸 그대로 저장");
    await rejects(sql`insert into admission.diagnoses (student_id, engine, stage) values (${s1.id}, 'essay', 'ALL')`, /check/);
    // 공통과제
    keep("asg", await sql`insert into admission.assignments (workspace_id, school_year, label, content) values ('yonsei', 2027, '과제1', '가상 과제'), ('weiz', 2027, '과제1', '가상') returning id`);
    await rejects(sql`insert into admission.assignments (workspace_id, school_year, label) values ('yonsei', 2027, '과제1')`, /duplicate|unique/);
    await rejects(sql`insert into admission.assignments (workspace_id, school_year, label) values ('nowhere', 2027, '과제1')`, /foreign key/);
    await sql`insert into admission.assignment_answers (track_id, label, answer) values (${tr.id}, '과제1', '가상 답')`;
    await rejects(sql`insert into admission.assignment_answers (track_id, label) values (${tr.id}, '과제1')`, /duplicate|unique/);
    await rejects(sql`delete from people.student_tracks where id = ${tr.id}`, /foreign key/, "답이 있는 등록 줄은 지워지지 않음");
    // 공통면접질문
    keep("ciq", await sql`insert into admission.common_interview_questions (workspace_id, school_year, school_name, sort_order, question) values ('yonsei', 2027, '전체', 1, '가상 공통 질문'), ('yonsei', 2027, '별빛국제고', 1, '가상 학교 질문') returning id`);
    await rejects(sql`insert into admission.common_interview_questions (workspace_id, school_year, school_name, question) values ('yonsei', 2027, '하늘외고', ${"가".repeat(2001)})`, /check/, "2,000자 넘음");
    await rejects(sql`insert into admission.common_interview_questions (workspace_id, school_year, school_name, question) values ('yonsei', 2027, '하늘외고', '')`, /check/);
    keep("flag", await sql`insert into admission.common_interview_flags (workspace_id, school_year, school_name, exclude_common) values ('yonsei', 2027, '별빛국제고', true) returning id`);
    await rejects(sql`insert into admission.common_interview_flags (workspace_id, school_year, school_name) values ('yonsei', 2027, '별빛국제고')`, /duplicate|unique/);
    // 모의면접 일정
    const [day] = keep("day", await sql`insert into admission.mock_interview_days (workspace_id, school_year, day_date, category, start_time, end_time, slot_minutes, breaks, interviewers)
                            values ('yonsei', 2027, '2027-10-05', '외고', '09:00', '12:00', 20, ${["10:00"]}, ${["가", "나"]}) returning id`);
    for (const [col, v] of [["start_time", "9:00"], ["end_time", "08:00"], ["slot_minutes", 25], ["start_time", "24:00"]] as [string, unknown][]) {
      const row = { workspace_id: "yonsei", school_year: 2027, day_date: "2027-10-06", start_time: "09:00", end_time: "12:00", [col]: v };
      await rejects(sql`insert into admission.mock_interview_days ${sql(row)}`, /check/, `날짜 ${col}`);
    }
    keep("slot", await sql`insert into admission.mock_interview_slots (workspace_id, day_id, slot_time, interviewer, student_id, round) values ('yonsei', ${day.id}, '09:00', '가', ${s1.id}, 1) returning id`);
    await rejects(sql`insert into admission.mock_interview_slots (workspace_id, day_id, slot_time, interviewer, student_id, round) values ('yonsei', ${day.id}, '09:00', '가', ${s1.id}, 2)`,
      /duplicate|unique/, "한 칸에 한 학생(동시 배정은 늦은 쪽이 거절)");
    await rejects(sql`insert into admission.mock_interview_slots (workspace_id, day_id, slot_time, interviewer, student_id, round) values ('yonsei', ${day.id}, '09:20', '가', ${s1.id}, 3)`, /check/);
    await rejects(sql`insert into admission.mock_interview_slots (workspace_id, day_id, slot_time, interviewer, student_id) values ('weiz', ${day.id}, '09:40', '가', ${s2.id})`,
      /foreign key/, "다른 작업공간 날짜에 칸을 붙일 수 없음");
    await rejects(sql`delete from people.students where id = ${s1.id}`, /foreign key/, "칸에 든 학생은 지워지지 않음");
    keep("school", await sql`insert into admission.mock_interview_schools (workspace_id, school_year, school_name, actual_date) values ('yonsei', 2027, '하늘외고', '10/18') returning id`);
    await rejects(sql`insert into admission.mock_interview_schools (workspace_id, school_year, school_name) values ('yonsei', 2027, '하늘외고')`, /duplicate|unique/);
    // 다시 실행(세 번째): 자료·제약·색인 그대로
    const count = async () => (await sql`select (select count(*) from admission.assignments)::int a, (select count(*) from admission.assignment_answers)::int b,
        (select count(*) from admission.common_interview_questions)::int c, (select count(*) from admission.common_interview_flags)::int d,
        (select count(*) from admission.mock_interview_days)::int e, (select count(*) from admission.mock_interview_slots)::int f,
        (select count(*) from admission.mock_interview_schools)::int g, (select class_group from admission.profiles where track_id = ${tr.id}) h,
        (select tb_string from admission.diagnoses where student_id = ${s1.id}) i`)[0];
    const shape = async () => (await sql`select array_agg(x order by x) as a from (
        select conrelid::regclass::text || ' ' || conname || ' ' || pg_get_constraintdef(oid) as x from pg_constraint
          where connamespace in ('admission'::regnamespace, 'people'::regnamespace)
        union all select indexdef from pg_indexes where schemaname in ('admission', 'people')
        union all select tablename || ' ' || policyname from pg_policies where schemaname = 'admission') s`)[0].a;
    const before = { ...await count() }, shapeBefore = await shape();
    await sql.unsafe(await Deno.readTextFile(MIG)).simple();
    eq({ ...await count() }, before);
    eq(await shape(), shapeBefore, "제약·색인·정책 그대로");
    // 날짜를 지우면 칸도 지워짐(원본과 같음)
    await sql`delete from admission.mock_interview_days where id = ${day.id}`;
    eq((await sql`select count(*)::int as n from admission.mock_interview_slots where day_id = ${day.id}`)[0].n, 0);
  } finally {
    // 시험 자료 정리(이 시험이 넣은 id 만, 자식 먼저)
    for (const [t, k] of [["mock_interview_slots", "slot"], ["mock_interview_days", "day"], ["mock_interview_schools", "school"], ["common_interview_flags", "flag"],
      ["common_interview_questions", "ciq"], ["assignments", "asg"]] as const) {
      if (ids[k].length) await sql`delete from ${sql("admission." + t)} where id in ${sql(ids[k])}`;
    }
    if (ids.tr.length) {
      await sql`delete from admission.assignment_answers where track_id in ${sql(ids.tr)}`;
      await sql`delete from admission.profiles where track_id in ${sql(ids.tr)}`;
    }
    if (ids.st.length) {
      await sql`delete from admission.diagnoses where student_id in ${sql(ids.st)}`;
      await sql`delete from people.student_tracks where student_id in ${sql(ids.st)}`;
      await sql`delete from people.students where id in ${sql(ids.st)}`;
    }
    await sql.end();
  }
}});
