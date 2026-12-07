// 6-2 계산 대조(생기부 채점): 원본 함수(그대로 떼어 온 wadmission/record_original.js · sci_original.js)와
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
import { makeExtract, makeScoring, rng, shuffleBy } from "./wadmission/gen.ts";
// deno-lint-ignore no-explicit-any
const R: any = R0, S: any = S0; // 원본은 타입 없는 JS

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

function eq0(diff: number, what: string) {
  const c = COUNT[what];
  console.log(`  ${what}: 비교 ${c?.n ?? 0}건 · 차이 ${diff}건${c?.skipped ? ` · 원본 오류로 뺀 것 ${c.skipped}건` : ""}`);
  deepStrictEqual(diff, 0, `${what} 차이 ${diff}건`);
}
