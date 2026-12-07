// 6-10 계산 대조(옛 과학고 채점 결과의 '점수 근거' 화면, 52번 P-3): 옛 과학고 원본 줄(그대로 떼어 온 wadmission/sci_more_original.js)과
// W-HUB(lib/admission_scicards.ts)를 무작위 가상 자료로 비교해 차이 0 인지 본다. DB 가 필요 없다.
//   비교: 30항목 카드(제목·배점·점수·설명·근거 문장) ↔ generateScoreCardsData(관리자) · 보고서 다듬기 ↔ openScoreDetailsModal(SYSTEM_DATA·영역 점수·ADMIN_ONLY)
//         · 역할별 근거 문장 거르기 ↔ renderScoreBasisCards(관리자·교사) · 점수는 W-HUB 계산(단계 '전체')으로 다시 만들어도 원본 calculateRecordScore 로 만든 카드와 같음.
//   자료: wadmission/gen.ts 의 근거 JSON(이상한 칸 섞음 포함 — 원본이 던지면 W-HUB 도 던지는지), 지어낸 보고서 글. 씨앗 SEEDS, 건수 ADMISSION_SCIB_CASES(기본 씨앗당 300).
import { deepStrictEqual, ok } from "node:assert";
import * as S0 from "./wadmission/sci_original.js";
import * as M0 from "./wadmission/sci_more_original.js";
import * as C from "../../supabase/functions/api/lib/admission_scicards.ts";
import * as W from "../../supabase/functions/api/lib/admission_score.ts";
import { makeExtract, rng } from "./wadmission/gen.ts";
// deno-lint-ignore no-explicit-any
const S: any = S0;
// deno-lint-ignore no-explicit-any
const M: any = M0;

const SEEDS = [20261208, 31, 4242];
const CASES = Number(Deno.env.get("ADMISSION_SCIB_CASES") ?? 300);
const COUNT: Record<string, { n: number; diff: number }> = {};
const tally = (k: string, same: boolean) => { const c = (COUNT[k] ??= { n: 0, diff: 0 }); c.n++; if (!same) c.diff++; };
const same = (a: unknown, b: unknown) => { try { deepStrictEqual(a, b); return true; } catch { return false; } };
const run = <T>(f: () => T): { v?: T; threw?: boolean } => { try { return { v: f() }; } catch { return { threw: true }; } };
function report(k: string) {
  const c = COUNT[k];
  console.log(`  ${k}: 비교 ${c?.n ?? 0}건 · 차이 ${c?.diff ?? 0}건`);
  ok((c?.n ?? 0) > 0, `${k} 비교 0건`);
  deepStrictEqual(c.diff, 0, `${k} 차이 ${c.diff}건`);
}
const opts = { sanitizeOps: false, sanitizeResources: false };

Deno.test({ name: "30항목 카드 = 원본 generateScoreCardsData(관리자) · W-HUB 점수로 만들어도 같음 · 이상한 칸이면 둘 다 던짐", ...opts, fn: () => {
  let threw = 0;
  for (const seed of SEEDS) {
    const r = rng(seed);
    for (let i = 0; i < CASES; i++) {
      const safe = r() < 0.7, d = makeExtract(r, safe);
      const os = run(() => S.calculateRecordScore(d).scores);
      if (os.threw) continue;
      const o = run(() => M.generateScoreCardsData(d, os.v, "관리자")), w = run(() => C.sciCards(d, os.v));
      if (o.threw) threw++;
      tally("sciCards", same(w, o));
      const ws = run(() => W.toSciShape(W.scoreByStage(d, "ALL")).scores);
      // 점수 계산이 원본과 같은 범위(원본이 오류 없이 도는 자료 — admission_calc_test 와 같은 범위)에서
      if (safe && !ws.threw && !o.threw) tally("sciCards(W-HUB 점수)", same(C.sciCards(d, ws.v!), o.v));
    }
  }
  // 칸 하나가 이상한 모양(숫자·글자·null 이 든 묶음)일 때: 원본이 던지면 W-HUB 도 던지고, 아니면 같은 카드
  for (const k of ["mathGrades", "gradeDropsExtracted", "mathSeteukExtracted", "negativeCharacterExtracted", "volunteerHoursExtracted", "attendanceExtracted", "peerRelationsExtracted"]) {
    for (const v of [7, "가상 글자", null, { "2-1": null }, { korEng: 3 }, [1, 2, "가상"], {}]) {
      const d = { ...makeExtract(rng(k.length), true), [k]: v };
      const o = run(() => M.generateScoreCardsData(d, {}, "관리자")), w = run(() => C.sciCards(d, {}));
      if (o.threw) threw++;
      tally("sciCards", same(w, o));
    }
  }
  report("sciCards"); report("sciCards(W-HUB 점수)");
  ok(threw > 0, "이상한 칸 자료가 시험에 없음");
}});

Deno.test({ name: "보고서 다듬기 = 원본(SYSTEM_DATA 뒤 지우기·영역/합계 점수 바꿔 끼우기·ADMIN_ONLY 지우기) · 근거 문장 거르기 = 원본(관리자·교사)", ...opts, fn: () => {
  const r = rng(99);
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
  const LINES = ["# 가상 학생 종합 평가", "**학업역량 (210점 만점)**: 999 점", "**진로적합성 (75점 만점)**: 12점", "**인성 (115점 만점)**: 0 점 입니다", "**🔥 종합 생기부 평가 점수**: 1 점 / 400점 만점",
    "가상 총평 문장입니다.", "<!-- ADMIN_ONLY_START -->", "가상 관리자 전용 문장", "<!-- ADMIN_ONLY_END -->", "---", "## SYSTEM_DATA", "{\"가상\":1}", "", "- 가상 목록", "**학업역량** 점수 없음"];
  for (let i = 0; i < CASES * 3; i++) {
    const rep = r() < 0.05 ? pick([null, undefined, ""]) : Array.from({ length: Math.floor(r() * 14) }, () => pick(LINES)).join(pick(["\n", "\n\n"]));
    const d = makeExtract(r, true);
    const cards = C.sciCards(d, S.calculateRecordScore(d).scores);
    const total = pick([null, 0, 305, 287.5, undefined]);
    tally("sciReport", C.sciReport(rep, cards, total) === M.reportOf({ report: rep, scoreCards: cards, totalScore: total }));
  }
  const Q = ["[2-1학기] 소계 3점", "[1학년] 소계 2.5점", "가상 문장 (-25점)", "소계  7점 가상", "(-25점)", "가상 문장", " 앞뒤 공백 ", "[상(탁월)] 가상 탐구"];
  for (let i = 0; i < CASES; i++) {
    const q = pick(Q) + (r() < 0.3 ? " " + pick(Q) : "");
    tally("sciQuote(관리)", C.sciQuote(q, true) === M.quoteOf(q, "관리자"));
    tally("sciQuote(교사)", C.sciQuote(q, false) === M.quoteOf(q, "교사"));
  }
  for (const k of ["sciReport", "sciQuote(관리)", "sciQuote(교사)"]) report(k);
}});

Deno.test({ name: "역할별로 보내는 것: 관리 = 점수/배점·설명·소계 · 그 밖 = 제목과 근거 문장만(소계·'(-25점)' 없음)", ...opts, fn: () => {
  const d = { mathGrades: ["2-1 수학 B (-25점)"], mathSeteukExtracted: { "2-1": { deepArr: ["가상 깊은 탐구"], basicArr: [], negativeArr: [] } } };
  const a = C.sciBasis(d, "**학업역량 (210점 만점)**: 1 점", 300, true), t = C.sciBasis(d, "**학업역량 (210점 만점)**: 1 점", 300, false);
  deepStrictEqual(a.cards.length, 30);
  ok("score" in a.cards[0] && "desc" in a.cards[0]);
  deepStrictEqual(Object.keys(t.cards[0]).sort(), ["quote", "title"]);
  ok((a.cards[9].quote as string[]).some((q) => /소계 \d+점/.test(q)) && !(t.cards[9].quote as string[]).some((q) => /소계/.test(q)));
  ok((a.cards[0].quote as string[]).some((q) => q.includes("(-25점)")) && !(t.cards[0].quote as string[]).some((q) => q.includes("(-25점)")));
  ok(/학업역량 \(210점 만점\)\*\*: \d+ 점/.test(a.report) && a.report === t.report, "보고서는 역할과 상관없이 같음");
  deepStrictEqual(C.sciBasis(null, null, null, true).cards, [], "근거가 없으면 빈 카드(원본처럼)");
}});
