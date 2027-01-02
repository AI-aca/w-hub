// 8-A 계산 대조: 원본 옛 온라인 진단 계산 함수(그대로 떼어 온 wdiag/calc_original.js, 9b987ec)와 W-HUB 계산 파일(lib/diag_calc.ts)을
// 무작위 자료로 비교해 차이 0 인지 본다. DB 가 필요 없다. 자료는 모두 지어낸 것(학급·학년 글자·점수·답 글자).
//   학급: 등록 학급(학년 글자 여러 꼴 '중2'·'중 2'·'중2학년', 숫자 이름 학급, 미달반) · 학급 평균 설정(0·음수·빈 칸·등록에 없는 학급) · 응시 기록 0~40줄
//         → 학급 추천(두 길) · 학급 평균 · 최저학급 · 평균 편차(고른 학급·추천 칸). 미달반은 W-HUB 칸(is_below) = 원본 글자 규칙과 같게 넣는다.
//   채점: 객관형·주관형(괄호 펼침·고유명사·짧은 정답 부분 일치) · 합계 · 제출 때 만점 · 백분위·성취 단계·라벨.
//   + 문서 66 2-4 의 경우 ①~⑪(정한 값과도 비교).
//   씨앗(seed)은 SEEDS(같은 씨앗 = 같은 자료). 건수는 DIAG_CALC_CASES(기본 씨앗마다 5,000 → 4씨앗 2만 건).
import { deepStrictEqual, ok, strictEqual } from "node:assert";
import * as O0 from "./wdiag/calc_original.js";
// deno-lint-ignore no-explicit-any
const O: any = O0; // 원본은 타입 없는 JS 라 그대로 받는다
import * as W from "../../supabase/functions/api/lib/diag_calc.ts";
import { fix1, pct0, pct1, R9 } from "../../supabase/functions/api/lib/round1.ts";

const SEEDS = [20261217, 8031, 42, 7];
const CASES = Number(Deno.env.get("DIAG_CALC_CASES") ?? 5000);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;

function rng(seed: number) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** 원본 편차 함수의 console.log 를 잠시 막고 부른다(2만 번 찍히지 않게) */
function quiet<T>(f: () => T): T { const l = console.log; console.log = () => {}; try { return f(); } finally { console.log = l; } }

const GRADES = [["중2", "중 2", "중2학년", " 중2 "], ["중1", "중1학년"], ["초6"], ["고1", "고 1"]];
const NAMES = ["A반", "B반", "C반", "미달반", "1", "2", "10", "Lv3", "기초미달", "D반", "가람", "다래"];
const SECMAP = { Grammar: "grammarScore", Writing: "writingScore", Reading: "readingScore", Listening: "listeningScore", Vocabulary: "vocabScore" };
const KO = (s: string) => `${s}_점수`;

/** 한 세계(등록 학급 · 학급 평균 · 응시 기록) — W-HUB 꼴과 원본 꼴을 함께 */
function world(r: () => number) {
  const pick = <T>(a: T[]): T => a[Math.floor(r() * a.length)];
  const num = (): number | null => { const x = r(); return x < 0.12 ? null : x < 0.2 ? 0 : x < 0.6 ? Math.floor(r() * 101) : Math.round(r() * 1000) / 10; };
  const classes: W.DiagClass[] = [];
  const gs = GRADES.filter(() => r() < 0.7);
  for (const g of gs) {
    const names = NAMES.filter(() => r() < 0.45);
    for (const name of names) classes.push({ id: classes.length + 1, grade: pick(g), name, sort: classes.length, is_below: name.includes("미달") });
  }
  const avgs: W.ClassAvg[] = [];
  const seen = new Set<string>();
  for (let i = 0, n = Math.floor(r() * 10); i < n; i++) {
    const g = pick(pick(GRADES)), cn = r() < 0.15 ? ` ${pick(NAMES)}` : pick(NAMES), k = `${W.normGrade(g)}|${cn.trim()}`;
    if (seen.has(k) && r() < 0.8) continue;
    seen.add(k);
    const tot = r() < 0.15 ? null : r() < 0.15 ? 0 : r() < 0.08 ? -Math.floor(r() * 10) : Math.round(r() * 1000) / 10;
    avgs.push({ grade: g, class_name: cn, listening: num(), reading: num(), writing: num(), vocab: num(), grammar: num(), total: tot });
  }
  const records: W.DiagRecord[] = [];
  for (let i = 0, n = r() < 0.1 ? 0 : Math.floor(r() * 41); i < n; i++) {
    const scores = Object.fromEntries(W.SECTIONS.map((s) => [s, num()])) as W.DiagRecord["scores"];
    records.push({ grade: r() < 0.05 ? null : pick(pick(GRADES)), class_name: r() < 0.08 ? "" : r() < 0.05 ? null : pick([...NAMES, "E반", "미달2"]), total: num(), scores });
  }
  return { classes, avgs, records, settingsNull: r() < 0.1, pick, num };
}
/** 원본 꼴로 바꿔 원본 전역(window·globalConfig)에 넣는다 */
function load(w: ReturnType<typeof world>) {
  O.globalConfig.classes = w.classes.map((c) => ({ grade: c.grade, name: c.name }));
  O.window.cachedClassAvgSettings = w.settingsNull ? null : w.avgs.map((a) => ({ grade: a.grade, className: a.class_name, listening: a.listening, reading: a.reading, writing: a.writing, vocab: a.vocab, grammar: a.grammar, total: a.total }));
  O.window.cachedStudentRecords = w.records.map(origRec);
  return { classes: w.classes, avgs: w.settingsNull ? [] : w.avgs, records: w.records } as W.ClassCtx;
}
const origRec = (x: W.DiagRecord): J => ({ 학년: x.grade, 등록학급: x.class_name, 총점: x.total, ...Object.fromEntries(W.SECTIONS.map((s) => [KO(s), x.scores?.[s] ?? null])) });
/** 원본 학급 평균 결과(한글 열쇠) → W-HUB 꼴 */
const fromOrig = (o: J | null): W.AvgSet | null => o == null ? null : Object.fromEntries(Object.entries(o).map(([k, v]) => [k === "총점" ? "total" : k.replace(/_점수$/, ""), v]));

/** 추천이 견주는 학급과 평균(원본 차례: 설정 Total 이 있는 등록 학급, 없으면 기록에 나온 학급) — 일부러 다른 곳을 좁게 가려내는 데만 씀 */
function candidates(ctx: W.ClassCtx, grade: string | null): { cls: string; avg: number }[] {
  const set = W.settingTotals(ctx, grade);
  if (set.length) return set.map((x) => ({ cls: x.cls, avg: x.total }));
  const g = W.normGrade(grade ?? ""), by: Record<string, number[]> = {};
  for (const x of ctx.records) if (x.class_name && W.normGrade(x.grade ?? "") === g && !W.isBelow(ctx, grade ?? "", x.class_name)) (by[x.class_name] ??= []).push(Number(x.total || 0));
  return Object.entries(by).map(([c, v]) => {
    const s = ctx.avgs.find((a) => W.normGrade(a.grade) === g && a.class_name.trim() === c.trim());
    return { cls: c, avg: s && s.total != null ? Number(s.total) : v.reduce((a, b) => a + b, 0) / v.length };
  });
}

for (const seed of SEEDS) {
  Deno.test(`원본 학급 추천(두 길)·학급 평균·최저학급·평균 편차·백분위와 차이 0 (씨앗 ${seed}, ${CASES}건)`, () => {
    const r = rng(seed);
    for (let n = 0; n < CASES; n++) {
      const w = world(r), ctx = load(w);
      const grade = r() < 0.05 ? (r() < 0.5 ? null : "") : w.pick(w.pick(GRADES));
      for (const t of [null, NaN, 0, Math.floor(r() * 111), Math.round(r() * 1100) / 10, -3]) {
        const mine = W.recommendClass(ctx, t, grade), orig = O.recommendClassByScore(t, grade);
        if (mine === orig) continue;
        // 일부러 다름(대조표 D-20, 좁게): 두 학급이 손셈으로 똑같이 가까울 때만 — 원본은 소수 끝자리로 뒤 학급이 나오기도 하고, W-HUB 는 늘 앞 학급
        const list = candidates(ctx, grade), at = (c: string | null) => list.findIndex((x) => x.cls === c), far = (i: number) => R9(Math.abs(Number(t) - list[i].avg));
        ok(at(mine) >= 0 && at(mine) < at(orig) && far(at(mine)) === far(at(orig)), `씨앗 ${seed} ${n} 추천 ${t} ${grade}: ${mine} / 원본 ${orig}`);
      }
      deepStrictEqual(W.settingTotals(ctx, grade), O.getSettingClassTotals(grade), `${n} 설정 Total`);
      const cn = r() < 0.1 ? "" : w.pick([...NAMES, "E반"]);
      deepStrictEqual(W.classAvg(ctx, cn, grade), fromOrig(O.computeClassAvg(cn, grade, SECMAP)), `${n} 학급 평균 ${cn}`);
      deepStrictEqual(W.lowestClassAvg(ctx, grade), fromOrig(O.getLowestClassAvg(grade, SECMAP)), `${n} 최저학급`);
      // 편차: 학생 한 명(기록 중 하나 또는 새 사람) + 화면에서 고른 학급(없음·추천 칸·학급 이름)
      const rec: W.DiagRecord = w.records.length && r() < 0.7 ? w.pick(w.records) : { grade, class_name: w.pick(["", ...NAMES]), total: w.num() };
      const chosen = w.pick(["", "__RECOMMEND__", ...NAMES]);
      O.DOC.value = r() < 0.05 ? null : chosen;
      const av: J = {};
      quiet(() => O.recalculateStudentReportShifts(origRec(rec), av));
      const ch = O.DOC.value && O.DOC.value !== "__RECOMMEND__" ? O.DOC.value : "";
      deepStrictEqual(W.shifts(ctx, rec, ch), av.shifts, `${n} 편차 ${ch}`);
      // 백분위(총점·영역) · 성취 단계 · 라벨
      const mine = Number(rec.total || 0);
      const o = O.origTotalPct(O.window.cachedStudentRecords, mine);
      const pct = W.upperPct(w.records.map((x) => x.total), mine);
      deepStrictEqual({ pct, level: W.levelOf(pct) }, o, `${n} 총점 백분위`);
      for (const s of W.SECTIONS) strictEqual(W.upperPct(w.records.map((x) => x.scores?.[s] ?? null), rec.scores?.[s] ?? null), O.origSecPct(origRec(rec), O.window.cachedStudentRecords, s, SECMAP), `${n} ${s} 백분위`);
      for (const p of [pct, 0, 10, 10.4, 10.5, 20, 35, 55, 70, 85, 85.01, 100, "33", "x"]) strictEqual(W.pctLabel(p, "영역"), O._pctLabel(p, "영역"), `라벨 ${p}`);
    }
  });
}

// ---- 채점 1단계 · 합계 · 제출 만점 ----
const TOK = ["tom", "Tom", "톰", "patrick", "패트릭", "페트릭", "(지켜)보다", "지켜보다", "보다", "a", "banana", "1", "2", "3", "1,2", "2, 1", " 3 ", "cat", "concatenate",
  "10", "1000", "Emma Watson", "엠마 왓슨", "", " ", "don't", "U.S.A", "—", "x(y)z", "(a)", "()", "Hello, world", "Sophia", "소피아", "clinton", "Jack", "잭", "말레", "mallet"];
for (const seed of SEEDS) {
  Deno.test(`원본 채점 1단계·합계·제출 만점과 차이 0 (씨앗 ${seed}, ${CASES}건)`, () => {
    const r = rng(seed);
    const pick = <T>(a: T[]): T => a[Math.floor(r() * a.length)];
    const text = () => Array.from({ length: 1 + Math.floor(r() * 3) }, () => pick(TOK)).join(pick([", ", " ", ",", ""]));
    for (let n = 0; n < CASES; n++) {
      const qs = Array.from({ length: 1 + Math.floor(r() * 8) }, (_, i) => ({
        no: i + 1, id: `p_${i + 1}`, type: pick(["객관형", "주관형", "주관형", "객관식", ""]),
        section: pick([...W.SECTIONS, "", "reading", "Speaking", null]), difficulty: pick([...W.DIFFS, "", "특상", null]),
        studentAnswer: r() < 0.05 ? undefined : text(), correctAnswer: r() < 0.1 ? "" : text(), maxScore: r() < 0.05 ? undefined : Math.floor(r() * 6), score: null as number | null,
      }));
      const og = O.origGrade(structuredClone(qs));
      qs.forEach((q, i) => {
        const w = W.gradeStep1({ qtype: q.type, answer: q.correctAnswer, student: q.studentAnswer ?? null, max: q.maxScore ?? null });
        const o = og.questionScores[i];
        // 일부러 다름(좁게): 객관형 · 정답 칸도 학생 답도 빈 때만 — 원본은 만점, W-HUB 는 안 쓴 답이라 0점
        const none = (x: unknown) => String(x ?? "").split(",").every((y) => !y.trim());
        if (q.type === "객관형" && none(q.correctAnswer) && none(q.studentAnswer)) {
          deepStrictEqual([w, o.correct], [{ score: 0, correct: false, graded: true, needAi: false }, true], `${n} 정답 없는 객관형의 빈 답`);
          return;
        }
        deepStrictEqual(w, { score: o.score ?? null, correct: o.correct ?? null, graded: !!o._graded, needAi: og.aiNeeded.some((x: J) => x.no === o.no) }, `씨앗 ${seed} ${n} 채점 '${q.studentAnswer}' / '${q.correctAnswer}' (${q.type})`);
      });
      // 합계(점수가 다 매겨진 뒤 — AI 몫은 무작위 점수)
      const graded = og.questionScores.map((q: J) => ({ ...q, score: q.score ?? (r() < 0.5 ? null : Math.floor(r() * 6)) }));
      const os = O.origSum(structuredClone(graded));
      const ws = W.sumScores(graded.map((q: J) => ({ section: q.section, difficulty: q.difficulty, score: q.score, max: q.maxScore })));
      deepStrictEqual(ws, os, `${n} 합계`);
      // 제출 때 만점(정수 배점 — 0.5 단위는 일부러 다름)
      const bank = qs.map((q) => ({ catId: "c1", no: q.no, id: q.id, type: q.type, section: q.section, difficulty: q.difficulty, answer: q.correctAnswer, score: q.maxScore ?? null }));
      const sub = O.origSubmit({ questions: [...bank].reverse() }, { categoryId: "c1", answers: {} });
      const wm = W.sumScores(bank.map((q) => ({ section: q.section, difficulty: q.difficulty, score: null, max: q.score })));
      strictEqual(wm.max, sub.maxScore, `${n} 만점`);
      for (const s of W.SECTIONS) strictEqual(wm.sections[s].m, sub.sections[s].max);
      for (const d of W.DIFFS) strictEqual(wm.difficulties[d].m, sub.difficulties[d].max);
    }
  });
}

Deno.test("문서 14·C-09 예: 부분 문자열 정답(원본 그대로) · 괄호 펼침 · 고유명사 · 설정에서 바꾼 짝", () => {
  const g = (answer: string, student: string, pairs?: [string, string][]) => W.gradeStep1({ qtype: "주관형", answer, student, max: 3 }, pairs);
  strictEqual(g("a", "banana").correct, true);
  strictEqual(g("10", "1000").correct, true);
  strictEqual(g("(지켜)보다", "보다").score, 3);
  strictEqual(g("Patrick", "패트릭이 왔다").correct, true);
  strictEqual(g("Patrick", "패트릭이 왔다", W.pnPairs([])).needAi, true, "짝을 비우면 AI 로");
  strictEqual(g("Mina", "미나", W.pnPairs([["Mina", "미나"]])).correct, true, "설정에서 더한 짝");
  deepStrictEqual(g("", "아무 답"), { score: null, correct: null, graded: false, needAi: true });
  deepStrictEqual(g("x", "  "), { score: 0, correct: false, graded: true, needAi: false });
  deepStrictEqual(W.gradeStep1({ qtype: "객관형", answer: "1, 3", student: "3,1", max: 2 }), { score: 2, correct: true, graded: true, needAi: false });
  deepStrictEqual(W.gradeStep1({ qtype: "객관형", answer: "1, 3", student: "1", max: 2 }), { score: 0, correct: false, graded: true, needAi: false });
});

// ---- 문서 66 2-4: 중2, 등록 A반·B반·C반·미달반, 기록 A반 80·82 · B반 50·47 ----
const BASE_REC: W.DiagRecord[] = [["A반", 80], ["A반", 82], ["B반", 50], ["B반", 47]].map(([c, t]) => ({ grade: "중2", class_name: c as string, total: t as number }));
const cls = (names: string[]): W.DiagClass[] => names.map((name, i) => ({ id: i + 1, grade: "중2", name, sort: i, is_below: name.includes("미달") }));
const avg = (g: string, c: string, total: number | null): W.ClassAvg => ({ grade: g, class_name: c, listening: 0, reading: 0, writing: 0, vocab: 0, grammar: 0, total });
const CASES66: { name: string; classes: string[]; avgs: W.ClassAvg[]; recs?: W.DiagRecord[]; want: [number, string][]; low: number | null }[] = [
  { name: "① 설정 없음", classes: ["A반", "B반", "C반", "미달반"], avgs: [], want: [[95, "A반"], [65, "A반"], [40, "B반"], [30, "미달반"]], low: 48.5 },
  { name: "② A90·B30·C60", classes: ["A반", "B반", "C반", "미달반"], avgs: [avg("중2", "A반", 90), avg("중2", "B반", 30), avg("중2", "C반", 60)], want: [[95, "A반"], [62, "C반"], [40, "B반"], [20, "미달반"]], low: 30 },
  { name: "③ A90·B30 기록 없음", classes: ["A반", "B반", "C반", "미달반"], avgs: [avg("중2", "A반", 90), avg("중2", "B반", 30)], recs: [], want: [[95, "A반"], [40, "B반"], [20, "미달반"]], low: 30 },
  { name: "④ A90·B0", classes: ["A반", "B반", "C반", "미달반"], avgs: [avg("중2", "A반", 90), avg("중2", "B반", 0)], want: [[95, "A반"], [60, "미달반"], [40, "미달반"], [10, "미달반"]], low: 90 },
  { name: "⑤ A0·B0(옛 길)", classes: ["A반", "B반", "C반", "미달반"], avgs: [avg("중2", "A반", 0), avg("중2", "B반", 0)], want: [], low: null },
  { name: "⑥ 뺀 D반에만 설정", classes: ["A반", "B반", "C반", "미달반"], avgs: [avg("중2", "D반", 70)], want: [[95, "A반"], [65, "A반"], [40, "B반"], [30, "미달반"]], low: 48.5 },
  { name: "⑦ 동점 등록 순서 B·A", classes: ["B반", "A반", "미달반"], avgs: [avg("중2", "A반", 80), avg("중2", "B반", 60)], want: [[70, "B반"]], low: 60 },
  { name: "⑧ 설정 학년 꼴", classes: ["A반", "B반", "C반", "미달반"], avgs: [avg("중2학년", "A반", 90), avg("중 2", "B반", 30), avg("중2", "C반", 60)], want: [[62, "C반"], [20, "미달반"]], low: 30 },
  { name: "⑨ A90·B−5", classes: ["A반", "B반", "C반", "미달반"], avgs: [avg("중2", "A반", 90), avg("중2", "B반", -5)], want: [[10, "미달반"], [0, "미달반"]], low: 90 },
  { name: "⑩ 설정 최저 A20·B50", classes: ["A반", "B반", "C반", "미달반"], avgs: [avg("중2", "A반", 20), avg("중2", "B반", 50)], want: [[15, "A반"], [13, "미달반"]], low: 20 },
  { name: "⑪ 미달반 등록 없음", classes: ["A반", "B반", "C반"], avgs: [avg("중2", "A반", 90), avg("중2", "B반", 30), avg("중2", "C반", 60)], want: [[20, "B반"]], low: 30 },
];
Deno.test("문서 66 2-4 경우 ①~⑪: 정한 값 그대로 · 원본과 차이 0", () => {
  for (const c of CASES66) {
    const ctx: W.ClassCtx = { classes: cls(c.classes), avgs: c.avgs, records: c.recs ?? BASE_REC };
    O.globalConfig.classes = ctx.classes.map((x) => ({ grade: x.grade, name: x.name }));
    O.window.cachedClassAvgSettings = c.avgs.map((a) => ({ ...a, className: a.class_name }));
    O.window.cachedStudentRecords = ctx.records.map(origRec);
    for (const [t, want] of c.want) strictEqual(W.recommendClass(ctx, t, "중2"), want, `${c.name} ${t}`);
    for (const t of [0, 10, 13, 15, 20, 30, 40, 60, 62, 65, 70, 95]) strictEqual(W.recommendClass(ctx, t, "중2"), O.recommendClassByScore(t, "중2"), `${c.name} 원본 ${t}`);
    const low = W.lowestClassAvg(ctx, "중2");
    if (c.low != null) strictEqual(low?.total, c.low, `${c.name} 최저학급`);
    deepStrictEqual(low, fromOrig(O.getLowestClassAvg("중2", SECMAP)), `${c.name} 최저학급 원본`);
  }
});

// 미달반 글(설정 › 학급 목록 · 사용 안내)과 셈이 같은지(목록 147번): 70% · 견줄 것이 없을 때. 글만 바뀌거나 셈만 바뀌면 진다
Deno.test("미달반 추천: 학급 목록 글 · 사용 안내 글에 적힌 규칙 = 셈(70%보다 낮을 때 · 견줄 평균도 기록도 없으면 점수와 상관없이)", async () => {
  const names = ["A반", "B반", "미달반"], rec = (t: number, avgs: W.ClassAvg[], records: W.DiagRecord[]) => W.recommendClass({ classes: cls(names), avgs, records }, t, "중2");
  const avgs = [avg("중2", "A반", 90), avg("중2", "B반", 50)];
  // 셈이 미달반으로 바뀌는 점수의 비율(%): 0.5점씩 내려가며 처음 미달반이 되는 곳 바로 위. 평균을 정한 길 · 기록의 평균 길
  const edge = (a: W.ClassAvg[], r: W.DiagRecord[]) => { let t = 50; while (t > 0 && rec(t, a, r) !== "미달반") t -= 0.5; return ((t + 0.5) / 50) * 100; };
  const recs: W.DiagRecord[] = [{ grade: "중2", class_name: "A반", total: 90 }, { grade: "중2", class_name: "B반", total: 50 }];
  const other: W.DiagRecord[] = [{ grade: "중3", class_name: "A반", total: 90 }, { grade: "중2", class_name: "미달반", total: 20 }, { grade: "중2", class_name: "", total: 80 }]; // 견줄 수 없는 기록뿐
  const calc = { pct: edge(avgs, []), none: [0, 40, 100].every((t) => rec(t, [], []) === "미달반" && rec(t, [], other) === "미달반") };
  deepStrictEqual([calc, edge([], recs)], [{ pct: 70, none: true }, 70], "셈");
  for (const f of ["areas/diag/settings_classes.ts", "shell/guide/content_diag.ts"]) {
    const line = (await Deno.readTextFile(new URL(`../../web/src/${f}`, import.meta.url))).split("\n").find((t) => t.includes("가장 낮은 학급 평균의")) ?? "";
    deepStrictEqual({ pct: Number(line.match(/가장 낮은 학급 평균의 (\d+)%보다 낮을 때 /)?.[1]), none: line.includes("견줄 학급 평균도 그 시험지의 응시 기록도 없으면 점수와 상관없이 미달반을 추천") }, calc, `${f} 의 글이 셈과 다름`);
  }
});

// 총점이 두 학급 평균의 딱 한가운데(손셈으로 차가 같음)면 앞 학급(틀416). 설정 평균 · 기록 평균 두 길. 소수 한 자리 평균을 모두 짝지어 본다
Deno.test("학급 추천: 총점이 두 평균의 딱 한가운데이면 늘 앞 학급(설정 평균 · 기록 평균)", () => {
  const two = cls(["A반", "B반"]), set = (a: number, b: number): W.ClassCtx => ({ classes: two, avgs: [avg("중2", "A반", a), avg("중2", "B반", b)], records: [] });
  const rec = (a: number, b: number): W.ClassCtx => ({ classes: two, avgs: [], records: [{ grade: "중2", class_name: "A반", total: a }, { grade: "중2", class_name: "B반", total: b }] });
  strictEqual(W.recommendClass(set(64.9, 30.1), 47.5, "중2"), "A반", "설정 평균 64.9 · 30.1 에 47.5점");
  for (const [way, of] of [["설정", set], ["기록", rec]] as const) {
    let n = 0, bad = 0;
    for (let hi = 300; hi <= 1000; hi += 7) for (let lo = Math.ceil(hi * 0.5); lo < hi; lo += 3) {
      if ((hi + lo) % 10) continue;
      const mid = (hi + lo) / 20; // 0.5 점 단위(배점과 같음)
      n += 2;
      if (W.recommendClass(of(hi / 10, lo / 10), mid, "중2") !== "A반") bad++;
      if (W.recommendClass(of(lo / 10, hi / 10), mid, "중2") !== "A반") bad++;
    }
    ok(n > 1000, `${way} ${n}건`);
    strictEqual(bad, 0, `${way} 평균: 딱 한가운데 ${n}건 가운데 뒤 학급이 나온 것`);
  }
});

// 성적표 영역별 한 줄 평(틀415): 평균과의 차가 만점의 딱 5% 이면 '비슷'이 아니다. 영역 만점에 따라 갈리지 않는다
Deno.test("영역별 한 줄 평: 평균과의 차가 딱 5% 이면 늘 높습니다 · 낮습니다, 5% 보다 작으면 비슷합니다", () => {
  strictEqual(W.vsAvg(3, 2.7, 6), "up", "만점 6 · 점수 3 · 평균 2.7");
  let n = 0, bad = 0;
  for (let m = 5; m <= 60; m++) for (let s2 = 0; s2 <= m * 2; s2++) for (const sign of [1, -1]) {
    const a20 = s2 * 10 + sign * m; // 평균 × 20 = 점수 × 20 ± 만점(정수 셈)
    if (a20 % 2 || a20 < 0 || a20 > m * 20) continue; // 평균은 소수 한 자리까지만 보인다
    n++;
    if (W.vsAvg(s2 / 2, a20 / 20, m) !== (sign > 0 ? "down" : "up")) bad++;
  }
  ok(n > 2000, `${n}건`);
  strictEqual(bad, 0, `딱 5% 인 ${n}건 가운데 비슷으로 나온 것`);
  for (const [s, m, all] of [[3, 6, 2.8], [3, 6, 3.2], [10, 20, 10.9], [10, 20, 10]]) strictEqual(W.vsAvg(s, all, m), "same", `${m}점에 ${s}점 · 평균 ${all}`);
});

// AI 코멘트 자료(8-B): 원본 generateOverallComment 의 권장학급 안 총점 백분위(8434~8446)를 그대로 옮긴 식과 classUpperPct · 전체 평균(loadStudentReport averages) 과 allAvg
Deno.test("AI 코멘트 자료: 학급 안 총점 백분위(편차 더함 · 0 점 뺌 · 음수 편차) · 전체 평균 — 원본 식과 차이 0", () => {
  const origClsPct = (recs: W.DiagRecord[], grade: string, cls: string, total: number, shift: number) => {
    const s = recs.filter((r) => O.normalizeGrade(r.grade || "") === O.normalizeGrade(grade) && String(r.class_name || "").trim() === String(cls).trim())
      .map((r) => parseFloat(String(r.total || 0))).filter((v) => !isNaN(v) && v > 0).map((v) => v + shift);
    const above = s.filter((v) => v > total).length;
    return s.length > 0 ? Math.min(100, Math.round((above / s.length) * 100) + 1) : null;
  };
  const r = rng(99);
  for (let i = 0; i < 2000; i++) {
    const recs: W.DiagRecord[] = Array.from({ length: Math.floor(r() * 30) }, () => ({
      grade: ["중2", "중 2", "중1"][Math.floor(r() * 3)], class_name: ["A반", " A반", "B반", ""][Math.floor(r() * 4)],
      total: r() < 0.1 ? null : Math.round(r() * 40) / 2, scores: { Grammar: Math.round(r() * 10), Reading: r() < 0.2 ? null : Math.round(r() * 10) } }));
    const ctx: W.ClassCtx = { classes: [], avgs: [], records: recs };
    const total = Math.round(r() * 40) / 2, shift = Math.round((r() - 0.6) * 30);
    strictEqual(W.classUpperPct(ctx, "중2", "A반", total, shift), origClsPct(recs, "중2", "A반", total, shift), `${i}`);
    const valid = recs.filter((x) => x.total != null), cnt = valid.length || 1;
    const a = W.allAvg(ctx);
    strictEqual(a.total, valid.reduce((s, x) => s + parseFloat(String(x.total || 0)), 0) / cnt);
    strictEqual(a.reading, valid.reduce((s, x) => s + parseFloat(String(x.scores?.Reading || 0)), 0) / cnt);
  }
  strictEqual(W.classUpperPct({ classes: [], avgs: [], records: [] }, "중2", "A반", 5, 0), null, "기록 없음");
});

// ---- 손셈 대조(12-24): 원본도 같은 오차를 가진 자리라 원본 대조로는 잡히지 않는다. 기대 값은 정수 나눗셈(BigInt)이나 손으로 적은 수 ----
Deno.test("비율 반올림: 0.5점 단위 점수 ÷ 만점 400까지 모두 = 정수 나눗셈으로 반올림한 값(컴퓨터 소수 오차 없음)", () => {
  const half = (a: number, b: number, k: number) => Number((2n * BigInt(a) * BigInt(k) + BigInt(b)) / (2n * BigInt(b)));
  let ties = 0;
  for (let m = 1; m <= 400; m++) for (let s = 0; s <= m; s++) {
    strictEqual(pct0(s / 2, m / 2), half(s, m, 100), `${s / 2}/${m / 2} 정수 %`);
    strictEqual(pct1(s / 2, m / 2), half(s, m, 1000) / 10, `${s / 2}/${m / 2} 소수 한 자리 %`);
    if (Math.round((s / m) * 100) !== half(s, m, 100)) ties++;
  }
  ok(ties > 0, "그대로 반올림하면 틀리는 짝이 있어야 뜻이 있는 시험");
  strictEqual(pct0(11.5, 20), 58); strictEqual(pct0(230, 400), 58); strictEqual(fix1(pct1(23, 80)), "28.8"); strictEqual(pct1(100.5, 200), 50.3);
  strictEqual(pct0(0, 0), 0); strictEqual(pct1(3, 0), 0);
});
Deno.test("상위 %: 40명 가운데 나보다 높은 23명 = 57.5 → 58 + 1 = 59 · 동점은 나보다 높지 않음 · 0점은 모집단에서 빠짐", () => {
  const all = [...Array.from({ length: 23 }, () => 9), ...Array.from({ length: 17 }, () => 5), 0, 0, null];
  strictEqual(W.upperPct(all, 5), 59); strictEqual(W.upperPct(all, 9), 1); strictEqual(W.upperPct(all, 0), 100); strictEqual(W.upperPct([], 5), 50);
  const ctx: W.ClassCtx = { classes: [], avgs: [], records: all.map((total) => ({ grade: "중2", class_name: "A반", total })) };
  strictEqual(W.classUpperPct(ctx, "중2", "A반", 5, 0), 59);
});
Deno.test("채점 경계: 객관형은 하나라도 틀리면 0점 · 안 쓰면 0점(정답 칸이 비어도) · 부분 점수(0.5)는 합계에 그대로 · 점수 없는 문항은 0 으로 더하고 만점에는 듦", () => {
  const g = (answer: string, student: string | null) => W.gradeStep1({ qtype: "객관형", answer, student, max: 2.5 }).score;
  deepStrictEqual([g("2", "2"), g("1,3", "3, 1"), g("1,3", "1"), g("1,3", "1,2,3"), g("2", null), g("2", ""), g("", ""), g("", null), g("", " , "), g("", "2")], [2.5, 2.5, 0, 0, 0, 0, 0, 0, 0, 0]);
  const s = W.sumScores([{ section: "Reading", difficulty: "상", score: 1.5, max: 2.5 }, { section: "Reading", difficulty: "하", score: null, max: 2 }, { section: "Writing", difficulty: "상", score: 3.5, max: 4 }]);
  deepStrictEqual([s.total, s.max, s.sections.Reading, s.sections.Writing, s.sections.Grammar, s.difficulties["상"], s.difficulties["하"]],
    [5, 8.5, { s: 1.5, m: 4.5 }, { s: 3.5, m: 4 }, { s: 0, m: 0 }, { s: 5, m: 6.5 }, { s: 0, m: 2 }]);
});

Deno.test("코멘트 자료 셈: 유형별 문항 수·맞은 수·강점/취약(정답률 50% 이하 — 경계 포함) · 난이도별 문항 수·틀린 수 · 채점 전 문항은 세지 않음", () => {
  const q = (section: string, sub_type: string | null, difficulty: string, score: number | null, max = 2, correct: boolean | null = score == null ? null : score >= max) => ({ section, sub_type, difficulty, score, max, correct });
  const items = [
    q("Reading", "빈칸 추론", "상", 0), q("Reading", "빈칸 추론", "중", 2), // 1/2 = 50% → 취약(이하)
    q("Reading", "주제", "하", 2), q("Reading", "주제", "하", 2), // 모두 맞음 → 강점
    q("Grammar", "시제", "상", 2), q("Grammar", "시제", "상", 2), q("Grammar", "시제", "중", 0), // 2/3 → 표시 없음
    q("Writing", null, "상", 3, 4, null), q("Writing", " ", "상", null), // 부분 점수 = 틀림 · 채점 전은 빠짐 · 유형이 비면 기타
    q("Listening", "세부 정보", "하", null), // 채점 전만 있는 유형은 없음
  ];
  deepStrictEqual(W.subTypeStats(items), [
    { section: "Reading", sub_type: "빈칸 추론", n: 2, right: 1, rate: 50, mark: "취약" },
    { section: "Reading", sub_type: "주제", n: 2, right: 2, rate: 100, mark: "강점" },
    { section: "Grammar", sub_type: "시제", n: 3, right: 2, rate: 67, mark: "" },
    { section: "Writing", sub_type: "기타", n: 1, right: 0, rate: 0, mark: "취약" },
  ]);
  // 반올림하면 50 이 되는 51/101 은 취약이 아님(표시는 반올림 전 값으로)
  const many = Array.from({ length: 101 }, (_, i) => q("Reading", "많음", "중", i < 51 ? 2 : 0));
  deepStrictEqual(W.subTypeStats(many).map((x) => [x.rate, x.mark]), [[50, ""]]);
  deepStrictEqual(["상", "중", "하"].map((d) => W.diffCount(items, d)), [{ n: 4, wrong: 2 }, { n: 2, wrong: 1 }, { n: 2, wrong: 0 }]);
  deepStrictEqual([W.subTypeStats([]), W.diffCount([], "상")], [[], { n: 0, wrong: 0 }]);
});
