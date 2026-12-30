// 6-2 계산 대조(생기부 채점, 품질 고치기 1차에 합격 사례 거르기 더함): 원본 함수(그대로 떼어 온 wadmission/record_original.js · sci_original.js)와
// W-HUB 계산 파일(lib/admission_score.ts · lib/admission_plan.ts)을 무작위 가상 자료로 비교해 차이 0 인지 본다. DB 가 필요 없다.
//   비교: 단계 A·B·C 채점 전체 결과(30항목·남은 점수·최대 점수·구간·우선순위·감점 위험) ↔ 생기부분석 scoreByStage
//         단계 '전체' ↔ 옛 과학고 calculateRecordScore(30항목·영역·합계) + 점수 구간(305…) + 성적 누락(🚨)
//         내신 관문 ↔ gateByStage · 실행 계획 ↔ buildPlan · AI 문장 합치기 ↔ mergePlan · 조언 항목 ↔ adviceItemList
//         합격 사례 뽑기 ↔ selectExamples(같은 난수) · 사례 문장 정리 ↔ cleanCase · 구간 문구 ↔ bandFor
//   자료: 학기 표기(1-1~3-1·표기 없음·'누락')·중복·교과상·빈 칸·없는 칸·null·문자열 칸·숫자 섞임·학년 열쇠 1~3·이상한 열쇠·출결 글자 숫자 등.
//         원본이 오류를 내는 모양(예: 수상 칸이 글자)은 비교에서 빼고 W-HUB 가 오류 없이 처리하는지만 본다(일부러 다름, 52번 5-6).
//   모든 자료는 지어낸 가상 자료(학생·학교·문장 모두). 씨앗 SEEDS, 건수 ADMISSION_CALC_CASES(기본 씨앗당 700).
import { deepStrictEqual, ok } from "node:assert";
import * as R0 from "./wadmission/record_original.js";
import * as S0 from "./wadmission/sci_original.js";
import * as W from "../../supabase/functions/api/lib/admission_score.ts";
import * as P from "../../supabase/functions/api/lib/admission_plan.ts";
import { shortTerms } from "../../supabase/functions/api/lib/admission_terms.ts";
import { makeExtract, makeScoring, rng, shuffleBy } from "./wadmission/gen.ts";
import { type PassKey, passCascade, type PassValue } from "../../supabase/functions/api/lib/admission_essay.ts";
import { passOpen, type PassRow, yearOpen } from "../../supabase/functions/api/lib/admission_sci.ts";
import * as E0 from "./wadmission/ex_original.js";
import * as X from "../../supabase/functions/api/lib/admission_exemplar.ts";
import { exNorm } from "../../supabase/functions/api/lib/admission_exwords.ts";
// deno-lint-ignore no-explicit-any
const R: any = R0, S: any = S0, E: any = E0; // 원본은 타입 없는 JS

const SEEDS = [20261207, 61, 4242];
const CASES = Number(Deno.env.get("ADMISSION_CALC_CASES") ?? 700);
const COUNT: Record<string, { n: number; diff: number; skipped: number }> = {};
const tally = (k: string, d: Partial<{ n: number; diff: number; skipped: number }>) => {
  const c = (COUNT[k] ??= { n: 0, diff: 0, skipped: 0 });
  c.n += d.n ?? 0; c.diff += d.diff ?? 0; c.skipped += d.skipped ?? 0;
};

const tryRun = <T>(f: () => T): { ok: true; v: T } | { ok: false } => { try { return { ok: true, v: f() }; } catch { return { ok: false }; } };
const same = (a: unknown, b: unknown) => { try { deepStrictEqual(a, b); return true; } catch { return false; } };

/** 단계 채점 비교. w = 비교할 W-HUB 함수(시험이 잡는지 볼 때 일부러 틀린 것을 넣는다) */
function compareStages(w: typeof W.scoreByStage, seeds = SEEDS, cases = CASES, key = "scoreByStage") {
  let diff = 0;
  for (const seed of seeds) {
    const r = rng(seed);
    for (let i = 0; i < cases; i++) {
      const d = makeExtract(r, false), opts = makeScoring(r);
      for (const st of ["A", "B", "C"] as const) {
        const o = tryRun(() => R.scoreByStage(d, st, opts ?? {}));
        const n = w(d, st, opts ?? {});
        if (!o.ok) { tally(key, { skipped: 1 }); continue; }
        const eq = same(n, o.v);
        if (!eq) { diff++; if (diff === 1 && key === "scoreByStage") console.error("첫 차이", seed, i, st, JSON.stringify(d)); }
        tally(key, { n: 1, diff: eq ? 0 : 1 });
      }
    }
  }
  return diff;
}
function compareAll(w: typeof W.scoreByStage, key = "calculateRecordScore") {
  let diff = 0;
  for (const seed of SEEDS) {
    const r = rng(seed + 1);
    for (let i = 0; i < CASES; i++) {
      const d = makeExtract(r, true);
      const o = S.calculateRecordScore(d), n = W.toSciShape(w(d, "ALL"));
      const eq = same(n, o) && W.bandFor(n.totalScore, W.SCI_CUTOFFS) === S.suitabilityOf(o.totalScore) && W.missingGradeTerms(d) === S.isMissingOf(d);
      if (!eq) diff++;
      tally(key, { n: 1, diff: eq ? 0 : 1 });
    }
  }
  return diff;
}

const opts = { sanitizeOps: false, sanitizeResources: false };

Deno.test({ name: "단계 A·B·C 채점 = 생기부분석 scoreByStage (전체 결과)", ...opts, fn: () => {
  eq0(compareStages(W.scoreByStage), "scoreByStage");
  ok(COUNT.scoreByStage.n >= SEEDS.length * CASES * 2, "비교 건수가 너무 적음(원본 오류로 빠진 것이 많음)");
}});

Deno.test({ name: "단계 '전체' = 옛 과학고 calculateRecordScore(30항목·영역·합계) + 구간 문구(305…) + 성적 누락 표시", ...opts, fn: () => {
  eq0(compareAll(W.scoreByStage), "calculateRecordScore");
}});

Deno.test({ name: "내신 관문 = gateByStage (단계 A·B·C)", ...opts, fn: () => {
  let diff = 0;
  for (const seed of SEEDS) {
    const r = rng(seed + 2);
    for (let i = 0; i < CASES; i++) {
      const d = makeExtract(r, false);
      for (const st of ["A", "B", "C"] as const) {
        const o = tryRun(() => R.gateByStage(d, st));
        if (!o.ok) { tally("gateByStage", { skipped: 1 }); continue; }
        const e = same(W.gateByStage(d, st), o.v);
        if (!e) diff++;
        tally("gateByStage", { n: 1, diff: e ? 0 : 1 });
      }
    }
  }
  eq0(diff, "gateByStage");
  // 상태 세 가지가 모두 나왔는지(자료가 한쪽으로 쏠리지 않았는지)
  const seen = new Set<string>(), r = rng(9);
  for (let i = 0; i < 400; i++) seen.add(W.gateByStage(makeExtract(r, false), "C").status);
  deepStrictEqual([...seen].sort(), ["fail", "pass", "warn"]);
}});

type It = { no: number; kind: "add" | "penalty"; remaining: number; title: string; current: number; max: number };
function randomItems(r: () => number): It[] {
  const out: It[] = [];
  for (let no = 1; no <= 30; no++) {
    if (r() < 0.15) continue;
    out.push({ no, kind: no <= 3 || no === 24 || no === 30 ? "penalty" : r() < 0.05 ? "penalty" : "add", remaining: r() < 0.3 ? 0 : Math.floor(r() * 16), title: "항목" + no, current: 0, max: 10 });
  }
  return shuffleBy(out, r);
}

Deno.test({ name: "실행 계획 buildPlan · 조언 항목 adviceItemList · AI 문장 합치기 mergePlan", ...opts, fn: () => {
  let dPlan = 0, dAdv = 0, dMerge = 0;
  for (const seed of SEEDS) {
    const r = rng(seed + 3);
    for (let i = 0; i < CASES; i++) {
      const st = (["A", "B", "C"] as const)[i % 3];
      const items = i % 2 ? randomItems(r) : W.scoreByStage(makeExtract(r, true), st).items;
      const sc = { items: structuredClone(items) };
      const a = same(P.buildPlan(sc as W.StageScore, st), R.buildPlan(structuredClone(sc), st));
      const b = same(P.adviceItemList(structuredClone(sc)), R.adviceItemList(structuredClone(sc)));
      const plan = P.buildPlan(sc as W.StageScore, st);
      const ai = r() < 0.2 ? null : plan.tasks.filter(() => r() < 0.8).map((t) => ({ id: r() < 0.9 ? t.id : String(t.id), what: r() < 0.3 ? "" : "가상 할 일 " + t.id, how: r() < 0.2 ? undefined : " 가상 방법 " }));
      const titles: Record<number, string> = {};
      for (const it of items) if (r() < 0.8) titles[it.no] = it.title;
      const c = same(P.mergePlan(plan, ai, titles), R.mergePlan(structuredClone(plan), structuredClone(ai), titles));
      dPlan += a ? 0 : 1; dAdv += b ? 0 : 1; dMerge += c ? 0 : 1;
      tally("buildPlan", { n: 1, diff: a ? 0 : 1 }); tally("adviceItemList", { n: 1, diff: b ? 0 : 1 }); tally("mergePlan", { n: 1, diff: c ? 0 : 1 });
    }
  }
  eq0(dPlan, "buildPlan"); eq0(dAdv, "adviceItemList"); eq0(dMerge, "mergePlan");
  // 단계 '전체'(W-HUB 추가)는 남은 학기가 없어 방어 1줄만
  deepStrictEqual(P.buildPlan({ items: [{ no: 4, kind: "add", remaining: 5 }] } as W.StageScore, "ALL").tasks.length, 1);
}});

const CASE_TEXT = ["가상 동아리 활동에서 실험을 설계하고 결과를 발표함", "가상 탐구 보고서를 작성함 (2024.05.03)", "가상중학교 과학 축전 참가",
  "2023년 가상 대회 참가", "5월 3일 가상 행사", "가상 실험 (10시간)", "가상 수학 퍼즐 원리를 분석하고 일반화를 시도함", "가상 독서 토론",
  "  가상   공백   문장  ", "", "가상 도서(가상 지은이)", "가상 대회 (2학기)", "가상고등학교 견학", "가상 협업 프로젝트에서 역할을 나눔", "AB", "가상 별 관측 활동 (2025년 3월)"];
Deno.test({ name: "합격 사례 뽑기 selectExamples(같은 난수) · 문장 정리 cleanCase · 구간 문구 bandFor", ...opts, fn: () => {
  let dSel = 0, dClean = 0, dBand = 0;
  const cats = Object.values(P.ITEM_CATS);
  for (const seed of SEEDS) {
    const r = rng(seed + 4);
    for (let i = 0; i < CASES; i++) {
      const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
      const pool: Record<string, string[]> = {};
      for (const c of cats) if (r() < 0.7) pool[c] = Array.from({ length: Math.floor(r() * 12) }, () => pick(CASE_TEXT) + (r() < 0.5 ? "" : " " + Math.floor(r() * 30)));
      const nos = Array.from({ length: Math.floor(r() * 7) }, () => pick([4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 25, 27, 28, 29, 1]));
      const own = makeExtract(r, true);
      if (r() < 0.5) (own.sciResearchExtracted as string[]).push(pick(CASE_TEXT));
      const s = r() * 1e9;
      const e = same(P.selectExamples(nos, pool, own, rng(s)), R.selectExamples(nos, structuredClone(pool), own, rng(s)));
      dSel += e ? 0 : 1; tally("selectExamples", { n: 1, diff: e ? 0 : 1 });
      const t = pick(CASE_TEXT) + pick(["", " (가상)", " (2024. 3)", "（3월）"]);
      const c = P.cleanCase(t) === R.cleanCase(t);
      dClean += c ? 0 : 1; tally("cleanCase", { n: 1, diff: c ? 0 : 1 });
      const sc = makeScoring(r) ?? W.DEFAULT_SCORING, score = Math.floor(r() * 460) - 40;
      const b = W.bandFor(score, sc.cutoffs) === R.bandFor(score, sc.cutoffs) && W.bandFor(score) === R.bandFor(score);
      dBand += b ? 0 : 1; tally("bandFor", { n: 1, diff: b ? 0 : 1 });
    }
  }
  eq0(dSel, "selectExamples"); eq0(dClean, "cleanCase"); eq0(dBand, "bandFor");
}});

Deno.test({ name: "점수 구간 설정: 처음 값 310·290·270·250·목표 310, 설정에서 바꾸고 틀린 모양은 처음 값", ...opts, fn: () => {
  deepStrictEqual(W.DEFAULT_SCORING.target, 310);
  deepStrictEqual(W.DEFAULT_SCORING.cutoffs.map((c) => c.min), [310, 290, 270, 250, -Infinity]);
  deepStrictEqual(W.normalizeScoring(null), W.DEFAULT_SCORING);
  deepStrictEqual(W.normalizeScoring({ target: 500, cutoffs: [{ min: 1, label: "가" }, { min: -1000, label: "나" }] }), W.DEFAULT_SCORING, "목표 400 넘음");
  deepStrictEqual(W.normalizeScoring({ target: 300, cutoffs: [{ min: 250, label: "가" }, { min: 260, label: "나" }] }), W.DEFAULT_SCORING, "높은 순 아님");
  const s = W.normalizeScoring({ target: 305, cutoffs: [{ min: 305, label: "가" }, { min: 280, label: "나" }, { min: -1000, label: "나머지" }] });
  deepStrictEqual(s, { target: 305, cutoffs: [{ min: 305, label: "가" }, { min: 280, label: "나" }, { min: -Infinity, label: "나머지" }] });
  const t = W.normalizeScoring({ target: 305, cutoffs: [{ min: 305, label: "가" }, { min: 280, label: "나" }] });
  deepStrictEqual(t.cutoffs.at(-1), { min: -Infinity, label: "서류 탈락 유력(지원 불가)" }, "나머지 줄이 없으면 붙임");
  deepStrictEqual(W.scoreByStage({}, "B", t).currentBand, W.bandFor(W.scoreByStage({}, "B").currentTotal, t.cutoffs));
}});

Deno.test({ name: "시험이 잡는가: 일부러 틀린 계산을 넣으면 차이가 나온다", ...opts, fn: () => {
  // 수학 성취도 B 감점을 15 → 14 로 바꾼 것처럼(항목 1이 40 미만이면 1점 더함)
  const bad1: typeof W.scoreByStage = (d, st, o) => {
    const x = W.scoreByStage(d, st, o);
    const it = x.items[0];
    if (it.current < 40 && it.current > 0) { it.current += 1; x.currentTotal += 1; }
    return x;
  };
  ok(compareStages(bad1, [1], 200, "bad") > 0, "항목 1 1점 차이를 잡지 못함");
  // 남은 점수 상한을 바꾼 것처럼(세특 남은 점수 +1)
  const bad2: typeof W.scoreByStage = (d, st, o) => { const x = W.scoreByStage(d, st, o); x.items[9].remaining += 1; return x; };
  ok(compareStages(bad2, [2], 50, "bad") > 0, "남은 점수 차이를 잡지 못함");
  const bad3: typeof W.scoreByStage = (d, st, o) => { const x = W.scoreByStage(d, st, o); if (x.items[25].current === 10) x.items[25].current = 9; return x; };
  ok(compareAll(bad3, "bad") > 0, "봉사 점수 차이를 잡지 못함");
}});

// ── 품질 고치기 1차: 합격 사례 추출 뒤 거르기 = 원본 v33 exemplarExtract·addExemplars(wadmission/ex_original.js, 만든 것 make_ex_original.mjs) ──
//   ① 근거 뽑기 결과 → 사례 후보(exItemsOf) ② 두 번째 거르기에 보낼 번호·목록 글·답 적용(keepTargets·keepList·applyKeep) ③ 저장할 줄 고르기(exRowsToAdd)
//   자료: 23칸(글자·목록·속 칸 deepArr 등·다른 열쇠·숫자·null·참거짓)·빈칸 섞임·같은 글 두 번·생기부에 없는 글·날짜 괄호·학교 이름·1/2/800/801자·
//         답(번호 목록·글자 번호·빈 목록·목록 아님)·이미 저장된 줄·모르는 분류·500줄 넘음. 모든 글은 지어낸 가상 글.
const EX_FIELDS: [string, string[]][] = [
  ["sciResearchExtracted", []], ["mathResearchExtracted", []], ["mathSeteukExtracted", ["deepArr"]], ["sciSeteukExtracted", ["deepArr"]],
  ["mathSciBehaviorExtracted", ["giftedArr", "excellentArr"]], ["interestMentionsExtracted", []], ["groupProjectsExtracted", []], ["logicDebatesExtracted", []],
  ["leadershipExtracted", []], ["leadershipRolesExtracted", []], ["mathRecommendExtracted", ["topRecArr"]], ["sciRecommendExtracted", ["topRecArr"]],
  ["infoRecommendExtracted", ["topRecArr"]], ["mathSciClubsExtracted", []], ["mathSciAwardsExtracted", []], ["mathSciBooksExtracted", []], ["generalBooksExtracted", []],
  ["careerGoalsExtracted", []], ["helpSharingExtracted", []], ["ruleComplianceExtracted", []], ["peerRelationsExtracted", ["altruisticArr"]],
  ["studyAttitudeExtracted", ["proactiveArr"]], ["totalAwardsExtracted", []],
];
const EX_CATS = ["sci_research", "math_research", "seteuk_math", "seteuk_sci", "behavior_gifted", "interest_activity", "group_project", "debate", "leadership",
  "officer_roles", "rec_math", "rec_sci", "rec_info", "clubs", "sci_awards", "books_mathsci", "books_general", "career", "help_share", "rule_comply", "peer_good",
  "study_proactive", "all_awards", "seteuk_deep", "group_debate", "leadership_roles", "teacher_top_rec", "zzz", ""];
const EX_WORDS = "가상 탐구 실험 보고서 발표 토론 측정 모형 설계 관찰 분석 그래프 자료 협력 역할 정리 질문 수학 과학 동아리".split(" ");

function makeEx(r: () => number): { ex: Record<string, unknown>; doc: string } {
  const pick = <T>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const sentence = () => Array.from({ length: 2 + Math.floor(r() * 8) }, () => pick(EX_WORDS)).join(" ") + pick(["함.", "하였음.", "보임.", ""]);
  const docS = Array.from({ length: 3 + Math.floor(r() * 10) }, sentence);
  const doc = docS.join(pick(["\n", " ", "  "]));
  const text = (): unknown => {
    const x = r();
    if (x < 0.4) { const s = pick(docS); return r() < 0.3 ? s.replace(/ /g, pick(["  ", "\n", ""])) : s; } // 생기부에 있는 글(빈칸만 다름)
    if (x < 0.55) return sentence(); // 생기부에 없을 수 있는 글
    if (x < 0.62) return pick(docS) + pick([" (2024.05.13.)", "(3월 4일)", " (10시간)", "（2023년）"]); // 날짜 괄호
    if (x < 0.67) return pick(["가람중학교 ", "2024년 ", "3월 5일 ", ""]) + pick(docS); // 학교·날짜가 남음
    if (x < 0.72) return pick(["가", "가나", " 가 ", "", "   "]);
    if (x < 0.76) return "가".repeat(pick([799, 800, 801, 802]));
    if (x < 0.80) return pick([1, 0, null, true, undefined]);
    return pick(docS).slice(0, 2 + Math.floor(r() * 10));
  };
  const val = (keys: string[], depth = 0): unknown => {
    const x = r();
    if (x < 0.1) return pick([null, undefined, 3, "", true]);
    if (x < 0.35) return text();
    if (x < 0.7 || depth > 1) return Array.from({ length: Math.floor(r() * 5) }, () => (r() < 0.2 ? [text(), text()] : text()));
    const o: Record<string, unknown> = {};
    for (const k of [...keys, "otherArr", "note", "inner"]) if (r() < 0.6) o[k] = k === "inner" ? val(keys, depth + 1) : val([], depth + 1);
    if (r() < 0.2) o[keys[0] ?? "x"] = text();
    return o;
  };
  const ex: Record<string, unknown> = {};
  for (const [f, keys] of EX_FIELDS) if (r() < 0.75) ex[f] = val(keys);
  // 같은 글을 두 칸에(분류가 다르면 둘 다, 같은 분류 안에서는 한 번)
  if (r() < 0.3) { const s = pick(docS); ex.sciResearchExtracted = [s, s, ` ${s} `]; ex.mathResearchExtracted = s; }
  return { ex, doc };
}

function makeKeep(r: () => number, n: number): unknown {
  const x = r();
  if (x < 0.1) return pick3(r, [null, "1,2", { a: 1 }]);
  if (x < 0.2) return [];
  return Array.from({ length: Math.floor(r() * (n + 2)) }, () => (r() < 0.2 ? String(Math.floor(r() * (n + 2))) : Math.floor(r() * (n + 2))));
}
const pick3 = <T>(r: () => number, a: readonly T[]) => a[Math.floor(r() * a.length)];

/** 자료가 갈래를 고루 지나는지 보는 수(후보·뺀 것·두 번째 거르기로 뺀 것·저장할 줄·건너뜀) */
const EXC = { items: 0, dropped: 0, plain: 0, rows: 0, skipped: 0 };
function compareEx(w: { items: typeof X.exItemsOf; add: typeof X.exRowsToAdd }, seeds = SEEDS, cases = CASES, key = "exemplar"): number {
  let diff = 0;
  for (const seed of seeds) {
    const r = rng(seed + 11);
    for (let i = 0; i < cases; i++) {
      const { ex, doc } = makeEx(r);
      tally(key, { n: 1 });
      // ① 후보
      const o = E.extractItems(structuredClone(ex), doc), x = w.items(structuredClone(ex), doc);
      if (!same(x, o)) { diff++; continue; }
      // ② 두 번째 거르기(원본은 후보 목록을 그 자리에서 바꾸므로 복사본)
      const keep = makeKeep(r, x.items.length);
      const ok2 = E.keepO(structuredClone(o.items), keep), t = X.keepTargets(x.items);
      const k = t.length ? X.applyKeep(x.items, { keep }, t.length) : { items: x.items, plainDropped: 0 };
      if (!same(t.map((y) => y.i), ok2.sent) || (t.length ? X.keepList(t) : "") !== ok2.list || !same(k.items, ok2.items) || k.plainDropped !== ok2.plainDropped) { diff++; continue; }
      // ③ 저장할 줄: 후보 + 아무 분류·글 섞기, 이미 저장된 줄 일부
      const extra = Array.from({ length: Math.floor(r() * 6) }, () => ({ category: pick3(r, EX_CATS), content: String(pick3(r, [...k.items.map((y) => y.content), " 가상  탐구 ", "가", "가".repeat(801), ""])) }));
      let list = [...k.items.map((y) => ({ category: y.category, content: r() < 0.2 ? ` ${y.content}  ` : y.content })), ...extra];
      if (r() < 0.03) list = Array.from({ length: 520 }, (_, j) => ({ category: pick3(r, EX_CATS), content: `가상 사례 ${j % 300}` }));
      const haveRows = list.filter(() => r() < 0.2).map((y) => ({ category: y.category, content: `${y.content} ` }));
      const oa = E.addO({ items: structuredClone(list) }, haveRows);
      const xa = w.add(list, new Set(haveRows.map((h) => `${h.category}|${exNorm(h.content)}`)));
      if (key === "exemplar") { EXC.items += x.items.length; EXC.dropped += x.dropped; EXC.plain += k.plainDropped; EXC.rows += xa.rows.length; EXC.skipped += xa.skipped; }
      if (!same(xa.rows.map((y) => [y.category, y.kind, y.content]), oa.rows.map((y: { category: string; kind: string; content: string }) => [y.category, y.kind, y.content])) || xa.skipped !== oa.skipped) diff++;
    }
  }
  return diff;
}

Deno.test({ name: "합격 사례 추출 뒤 거르기 = 원본 v33 exemplarExtract(후보·두 번째 거르기)·addExemplars(저장할 줄)", ...opts, fn: () => {
  eq0(compareEx({ items: X.exItemsOf, add: X.exRowsToAdd }), "exemplar");
  ok(COUNT.exemplar.n >= SEEDS.length * CASES, "비교 건수");
  console.log(`  갈래: 후보 ${EXC.items} · 뺀 것 ${EXC.dropped} · 두 번째 거르기로 뺀 것 ${EXC.plain} · 저장할 줄 ${EXC.rows} · 건너뜀 ${EXC.skipped}`);
  ok(EXC.items > 0 && EXC.dropped > 0 && EXC.plain > 0 && EXC.rows > 0 && EXC.skipped > 0, "자료가 모든 갈래를 지나지 않음");
}});

Deno.test({ name: "시험이 잡는가: 합격 사례 거르기를 일부러 틀리게 하면 차이가 나온다", ...opts, fn: () => {
  // 801자까지 받게(길이 상한 1 늘림) · 생기부에 없는 문장도 받게
  const long: typeof X.exRowsToAdd = (items, have) => X.exRowsToAdd(items.map((it) => ({ ...it, content: it.content.length === 801 ? it.content.slice(0, 800) : it.content })), have);
  ok(compareEx({ items: X.exItemsOf, add: long }, [1], 300, "bad") > 0, "길이 상한 차이를 잡지 못함");
  const loose: typeof X.exItemsOf = (e, d) => X.exItemsOf(e, d + " " + JSON.stringify(e));
  ok(compareEx({ items: loose, add: X.exRowsToAdd }, [2], 300, "bad") > 0, "생기부에 없는 문장 거르기 차이를 잡지 못함");
}});

function eq0(diff: number, what: string) {
  const c = COUNT[what];
  console.log(`  ${what}: 비교 ${c?.n ?? 0}건 · 차이 ${diff}건${c?.skipped ? ` · 원본 오류로 뺀 것 ${c.skipped}건` : ""}`);
  deepStrictEqual(diff, 0, `${what} 차이 ${diff}건`);
}

// ---- 손셈 대조(12-24): 문턱 값 바로 위 · 바로 아래 ----
Deno.test("내신 관문 문턱(손으로 적은 판정): B 2개 = 주의 · 3개 = 위기 · C 1개 = 위기 · 수학·과학 B 1개 = 위기 · 예체능·한문은 안 셈 · 반영 학기 밖은 안 셈", () => {
  const g = (list: string, stage: W.Stage) => W.gateByStage({ allGrades: list.split(",").filter(Boolean).map((x) => { const [term, subject, grade] = x.split(" "); return { term, subject, grade }; }) }, stage).status;
  const T: [string, W.Stage, W.GateStatus][] = [
    ["", "A", "pass"], ["1-1 국어 B", "A", "pass"], ["1-1 국어 B,1-2 영어 B", "A", "warn"], ["1-1 국어 B,1-2 영어 B,1-2 역사 B", "A", "fail"],
    ["1-1 국어 C", "A", "fail"], ["1-1 수학 B", "A", "fail"], ["1-2 과학 B", "A", "fail"], ["1-1 음악 C,1-1 체육 B,1-2 한문 D,1-2 중국어 E", "A", "pass"],
    ["2-1 수학 B", "A", "pass"], ["2-1 수학 B", "B", "fail"], ["2-2 국어 C", "B", "pass"], ["2-2 국어 C", "C", "fail"], ["3-1 수학 B", "C", "pass"], ["3-1 수학 B", "ALL", "fail"],
    ["1-1 국어 B,2-1 영어 B,3-1 사회 B", "A", "pass"], ["1-1 국어 B,2-1 영어 B,3-1 사회 B", "B", "warn"], ["1-1 국어 B,2-1 영어 B,3-1 사회 B", "C", "warn"], ["1-1 국어 B,2-1 영어 B,3-1 사회 B", "ALL", "fail"],
  ];
  for (const [list, st, want] of T) deepStrictEqual(g(list, st), want, `${st}: ${list || "성적 없음"}`);
});
Deno.test("지원 구간 문턱: 310 · 290 · 270 · 250 은 그 구간, 1점 아래는 다음 구간", () => {
  const L = W.CUTOFFS.map((c) => c.label);
  for (const [i, m] of [310, 290, 270, 250].entries()) deepStrictEqual([W.bandFor(m), W.bandFor(m - 1), W.bandFor(m - 0.5)], [L[i], L[i + 1], L[i + 1]], String(m));
});
Deno.test("결과 안 넣은 학생(알약 · 홈 할 일 · 첫 학년도 고르기): 최종이 합·불일 때만 정해진 것 — 1차 합 뒤 저절로 적힌 '대기'도 미입력", () => {
  const sci = (k: PassKey, v: PassValue) => ({ target: "가상과고", ...passCascade(k, v) }), gif = (k: PassKey, v: PassValue) => ({ gifted_school: "가상영재", ...passCascade(k, v) });
  // [줄, 과학고(B 는 외고) 지원학교, 작업공간 B, 합불 미입력, 학년도 고르기에서 안 정해짐]
  const T: [string, PassRow & { target?: string }, boolean, boolean, boolean][] = [
    ["과학고 지원 · 아무것도 안 넣음", { target: "가상과고" }, false, true, true],
    ["과학고 1차 합(2차·최종 '대기'로 저장됨)", sci("result_1st", "합"), false, true, true],
    ["과학고 2차 합", sci("result_2nd", "합"), false, true, true],
    ["과학고 최종 대기", sci("result_final", "대기"), false, true, true],
    ["과학고 1차 불", sci("result_1st", "불"), false, false, false],
    ["과학고 2차 불", sci("result_2nd", "불"), false, false, false],
    ["과학고 최종 합", sci("result_final", "합"), false, false, false],
    ["영재학교 1차 합 · 과학고 없음", gif("gifted_1st", "합"), false, true, true],
    ["영재학교 최종 합 · 과학고 지원학교 있고 '대기'", { ...sci("result_1st", "대기"), ...gif("gifted_final", "합") }, false, false, false],
    ["영재학교 최종 합 · 과학고 지원학교 있고 빈 칸", { target: "가상과고", ...gif("gifted_final", "합") }, false, false, false],
    ["영재학교 1차 불 · 과학고 아직 빈 칸", { target: "가상과고", ...gif("gifted_1st", "불") }, false, true, true],
    ["영재학교 1차 합 · 과학고 최종 불", { ...sci("result_final", "불"), ...gif("gifted_1st", "합") }, false, true, true],
    ["지원학교 없음", {}, false, false, true],
    ["작업공간 B 서류 합", sci("result_1st", "합"), true, true, true],
    ["작업공간 B 서류 불", sci("result_1st", "불"), true, false, false],
    ["작업공간 B 최종 불", sci("result_final", "불"), true, false, false],
    ["작업공간 B 지원학교 미정", {}, true, false, true],
  ];
  for (const [name, r, fo, pass, year] of T) deepStrictEqual([passOpen(r, r.target ?? "", fo), yearOpen(r, r.target ?? "", fo)], [pass, year], name);
});

// ── 빠진 학기(대조표 52 의 12-2): 채점 뒤 = 저장된 성적으로(missingTermsOf) · 시작 전 = 생기부 글로(shortTerms) ──
Deno.test("빠진 학기: 고른 반영 학기 안에서 수학·과학 성취도가 없는 2-1·2-2·3-1(한 과목만 없으면 그 과목)", () => {
  const upTo22 = { mathGrades: ["2-1 수학 A", "2-2 수학 B"], sciGrades: ["2-1 과학 A", "2-2 과학 A"], allGrades: [] };
  const T: [string, unknown, W.Stage, string[]][] = [
    ["1-2까지는 보지 않음", {}, "A", []],
    ["2-2까지 적힌 생기부 · 2-2까지", upTo22, "C", []],
    ["2-2까지 적힌 생기부 · 3-1까지", upTo22, "ALL", ["3-1"]],
    ["수학만 있으면 과학이 빠진 것", { mathGrades: ["2-1 수학 A"] }, "B", ["2-1 과학"]],
    ["과학만 있으면 수학이 빠진 것", { sciGrades: ["2-1학기 A"] }, "B", ["2-1 수학"]],
    ["전 과목 줄에 수학 · 물리가 있으면 빠진 것이 아님", { allGrades: [{ term: "2-1", subject: "수학", grade: "A" }, { term: "2-1", subject: "물리학", grade: "B" }] }, "B", []],
    ["전 과목 줄에 국어만 있으면 빠진 것", { allGrades: [{ term: "2-1", subject: "국어", grade: "A" }] }, "B", ["2-1"]],
    ["성적이 하나도 없음", { mathGrades: [], sciGrades: [], allGrades: [] }, "ALL", ["2-1", "2-2", "3-1"]],
    ["성적 자료가 없는 진단은 알 수 없음", null, "B", []],
    ["성적 칸이 비어 있는 진단은 알 수 없음", { mathGrades: null, sciGrades: null, allGrades: null }, "ALL", []],
  ];
  for (const [name, d, st, want] of T) deepStrictEqual(W.missingTermsOf(d, st), want, name);
});
Deno.test("진단 시작 전 확인: 생기부 글에 보이지 않는 학기(알 수 없으면 알리지 않음)", () => {
  const T: [string, string, W.Stage, string[]][] = [
    ["학년 표기가 없는 글은 알 수 없음", "가상 생기부 글자", "ALL", []],
    ["1학년만 · 2-1까지", "[1학년] 가상", "B", ["2-1"]],
    ["1학년만 · 3-1까지", "[1학년] 가상", "ALL", ["2-1", "2-2", "3-1"]],
    ["1-2까지는 보지 않음", "[1학년] 가상", "A", []],
    ["2학년까지 · 3-1까지", "[1학년] 가상 [2 학년] 가상 (2학기)수학", "ALL", ["3-1"]],
    ["3학년까지", "1학년 2학년 3학년", "ALL", []],
    ["2학년 1학기까지 · 2-2까지", "1학년 2학기 가상 2학년 1학기 가상", "C", ["2-2"]],
    ["2학년 1학기 회장 글이 있어도 2학기 글이 있으면 알리지 않음", "2학년 1학기 학급회장 (2학기)수학: 가상", "C", []],
    ["학기를 2-1 꼴로 적은 글", "1학년 가상 2-1 수학 A 2-2 수학 A", "C", []],
  ];
  for (const [name, t, st, want] of T) deepStrictEqual(shortTerms(t, st), want, name);
});
