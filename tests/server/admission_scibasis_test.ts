// 6-10 계산 대조(옛 과학고 채점 결과의 '점수 근거' 화면, 52번 P-3): 옛 과학고 원본 줄(그대로 떼어 온 wadmission/sci_more_original.js)과
// W-HUB(lib/admission_scicards.ts)를 무작위 가상 자료로 비교해 차이 0 인지 본다. DB 가 필요 없다.
//   비교: 30항목 카드(제목·배점·점수·설명·근거 문장) ↔ generateScoreCardsData(관리자) · 보고서 다듬기 ↔ openScoreDetailsModal(SYSTEM_DATA·영역 점수·ADMIN_ONLY)
//         · 역할별 근거 문장 거르기 ↔ renderScoreBasisCards(관리자·교사) · 점수는 W-HUB 계산(단계 '전체')으로 다시 만들어도 원본 calculateRecordScore 로 만든 카드와 같음.
//   자료: wadmission/gen.ts 의 근거 JSON(이상한 칸 섞음 포함 — 원본이 던지면 W-HUB 도 던지는지), 지어낸 보고서 글. 씨앗 SEEDS, 건수 ADMISSION_SCIB_CASES(기본 씨앗당 300).
import { deepStrictEqual, ok } from "node:assert";
import * as S0 from "./wadmission/sci_original.js";
import * as M0 from "./wadmission/sci_more_original.js";
import * as C from "../../supabase/functions/api/lib/admission_scicards.ts";
import * as E from "../../supabase/functions/api/lib/admission_essay.ts";
import { advicePrep } from "../../supabase/functions/api/lib/admission_advice.ts";
import * as W from "../../supabase/functions/api/lib/admission_score.ts";
import { sayAi, sayTo } from "../../supabase/functions/api/lib/admission_pub.ts";
import { mergeExtract, stageNote, unknownTerms } from "../../supabase/functions/api/lib/admission_termtag.ts";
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
/** 결과표가 비었을 때의 안내 한 줄만 일부러 다름(이름 통일: 분석 리포트 → 진단 결과표). 나머지는 원본과 글자까지 같아야 함 */
const EMPTY_OLD = "분석 리포트가 존재하지 않습니다.", EMPTY_NEW = "진단 결과표가 아직 없습니다.";
/** 성적 없는 학기를 이르는 말만 일부러 다름(원장님 12-31). 원본 카드의 근거 문장에서 그 말만 바꿔 견준다 */
const OLD_TERM = "미산출 (만점 반영)", NEW_TERM = "성적 없음 (감점 없음)";
/** 셈에 맞춘 글 세 곳만 일부러 다름(점수는 그대로): 1 · 2번 제목의 학기(전체 진단은 전 학기를 셈) · 3번 설명의 등급별 배수 */
const TITLE: Record<string, string> = { "1. 최근 3학기 수학 성취도": "1. 전 학기 수학 성취도", "2. 최근 3학기 과학 성취도": "2. 전 학기 과학 성취도" };
const DESC: Record<string, string> = { "국/영 -10점, 사/역/정 -5점, 도덕/기가 -3점 (1회당)": "국/영 -10점, 사/역/정 -5점, 도덕/기가 -3점 (B 1배 · C 2배 · D 3배 · E 4배)" };
const say = (t: string, to: Record<string, string>, stage: string): string => (to === TITLE && stage !== "ALL" ? t : to[t] ?? t);
// deno-lint-ignore no-explicit-any
const oldCards = (d: unknown, scores: unknown, stage = "ALL"): any[] => M.generateScoreCardsData(d, scores, "관리자").map((c: any) => ({ ...c, quote: c.quote.map((q: unknown) => (typeof q === "string" ? q.replaceAll(OLD_TERM, NEW_TERM) : q)), title: say(c.title, TITLE, stage), desc: say(c.desc, DESC, stage) }));
const opts = { sanitizeOps: false, sanitizeResources: false };

Deno.test({ name: "30항목 카드 = 원본 generateScoreCardsData(관리자) · W-HUB 점수로 만들어도 같음 · 이상한 칸이면 둘 다 던짐", ...opts, fn: () => {
  let threw = 0;
  for (const seed of SEEDS) {
    const r = rng(seed);
    for (let i = 0; i < CASES; i++) {
      const safe = r() < 0.7, d = makeExtract(r, safe);
      const os = run(() => S.calculateRecordScore(d).scores);
      if (os.threw) continue;
      const o = run(() => oldCards(d, os.v)), w = run(() => C.sciCards(d, os.v));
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
      const o = run(() => oldCards(d, {})), w = run(() => C.sciCards(d, {}));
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
    tally("sciReport", C.sciReport(rep, cards, total) === M.reportOf({ report: rep, scoreCards: cards, totalScore: total }).replace(EMPTY_OLD, EMPTY_NEW));
  }
  const Q = ["[2-1학기] 소계 3점", "[1학년] 소계 2.5점", "가상 문장 (-25점)", "소계  7점 가상", "(-25점)", "가상 문장", " 앞뒤 공백 ", "[상(탁월)] 가상 탐구"];
  for (let i = 0; i < CASES; i++) {
    const q = pick(Q) + (r() < 0.3 ? " " + pick(Q) : "");
    tally("sciQuote(관리)", C.sciQuote(q, true) === M.quoteOf(q, "관리자"));
    tally("sciQuote(교사)", C.sciQuote(q, false) === M.quoteOf(q, "교사"));
  }
  for (const k of ["sciReport", "sciQuote(관리)", "sciQuote(교사)"]) report(k);
}});

Deno.test({ name: "역할별로 보내는 것: 관리 = 점수/배점·탐색 범위·설명·소계 · 그 밖 = 종합 평가 글과 제목·근거 문장만(점수 글자 없음)", ...opts, fn: () => {
  const d = { mathGrades: ["2-1 수학 B (-25점)"], mathSeteukExtracted: { "2-1": { deepArr: ["가상 깊은 탐구"], basicArr: [], negativeArr: [] } } };
  const a = C.sciBasis(d, "**학업역량 (210점 만점)**: 1 점", 300, true), t = C.sciBasis(d, "**학업역량 (210점 만점)**: 1 점", 300, false);
  deepStrictEqual(a.cards.length, 30);
  ok("score" in a.cards[0] && "desc" in a.cards[0]);
  deepStrictEqual(Object.keys(t.cards[0]).sort(), ["quote", "title"]); // 탐색 범위도 관리만(원본과 같음)
  ok((a.cards[9].quote as string[]).some((q) => /소계 \d+점/.test(q)) && !(t.cards[9].quote as string[]).some((q) => /소계/.test(q)));
  ok((a.cards[0].quote as string[]).some((q) => q.includes("(-25점)")) && !(t.cards[0].quote as string[]).some((q) => q.includes("(-25점)")));
  ok(/학업역량 \(210점 만점\)\*\*: \d+ 점/.test(a.report) && a.report === t.report, "영역 점수는 원본처럼 누구에게나");
  // 원본 식으로는 남는 점수 글자까지: 0 보다 작은 소계 · -25점 아닌 감점 · 총평 속 항목 점수 · 깨진 관리자 구역
  const e = { mathGrades: ["2-1 수학 B (-15점)", "2-2 수학 A"], mathSeteukExtracted: { "2-1": { deepArr: [], basicArr: [], negativeArr: ["가상 아쉬운 점", "가상 아쉬운 점 둘"] } } };
  const R = "가상 총평 (+3점) 문장\n<!-- ADMIN_ONLY_START -->\n가상 1번 40점\n<!-- ADMIN_ONLY_END -->\n가상 끝 문장";
  const x = C.sciBasis(e, R, 300, true), y = C.sciBasis(e, R, 300, false);
  ok(JSON.stringify(x.cards).includes("소계 -2점") && JSON.stringify(x.cards).includes("(-15점)"), "관리에게는 그대로");
  ok(!/소계|점\)|"(score|max|desc|range|remaining)"/.test(JSON.stringify(y.cards)), "그 밖에는 카드에 점수 글자가 없음");
  ok(JSON.stringify(y.cards).includes("[2-1학기]") && JSON.stringify(y.cards).includes("가상 아쉬운 점"), "학기 머리 줄과 찾은 내용은 남음");
  ok(!/\+3점|가상 1번 40점/.test(y.report) && /가상 총평 문장/.test(y.report) && /가상 끝 문장/.test(y.report), y.report);
  deepStrictEqual(C.sciBasis(null, null, null, true).cards, [], "근거가 없으면 빈 카드(원본처럼)");
}});

Deno.test({ name: "옮겨 온 채점 결과의 영역별 점수(결과 요약의 막대) = [점수 근거] 항목 점수의 합 = 종합 평가 글의 영역 점수 = 원본 계산 · 근거가 없으면 null", ...opts, fn: () => {
  const r = rng(1229);
  let n = 0, none = 0;
  for (let i = 0; i < CASES; i++) {
    const d = makeExtract(r, r() < 0.8), a = C.sciAreas(d);
    const b = C.sciBasis(d, "**학업역량 (210점 만점)**: 1 점\n**진로적합성 (75점 만점)**: 1 점\n**인성 (115점 만점)**: 1 점", 300, true);
    if (!a) { none++; deepStrictEqual(b.cards.length, 0, "영역을 못 내면 점수 근거도 빈 카드"); continue; }
    n++;
    const cards = b.cards as { score: number; max: number }[], sum = (x: number, y: number, k: "score" | "max") => cards.slice(x, y).reduce((m, c) => m + c[k], 0);
    deepStrictEqual(a.areaCurrent, [sum(0, 12, "score"), sum(12, 18, "score"), sum(18, 30, "score")], "항목 점수의 합");
    deepStrictEqual(a.areaMax, [sum(0, 12, "max"), sum(12, 18, "max"), sum(18, 30, "max")], "배점의 합");
    deepStrictEqual([...b.report.matchAll(/만점\)\*\*: (-?[\d.]+) 점/g)].map((m) => Number(m[1])), a.areaCurrent, "종합 평가 글");
    deepStrictEqual(a.areaCurrent, W.scoreByStage(d, "ALL").areaCurrent, "계산 모듈의 영역 점수");
  }
  console.log(`  영역별 점수: 비교 ${n}건 · 낼 수 없는 근거 ${none}건`);
  ok(n > CASES / 2, "비교한 것이 너무 적음");
  for (const d of [null, undefined, {}, [], "글자", 3]) deepStrictEqual(C.sciAreas(d), null, `근거 ${JSON.stringify(d)}`);
}});

Deno.test({ name: "성적 없는 학기를 이르는 말: 새로 만드는 줄 · 저장된 근거와 총평 · AI 글 속 옛 말 모두 '성적 없음 (감점 없음)' · 점수는 그대로 · 관리가 아닌 계정도 같은 글", ...opts, fn: () => {
  const base = { mathGrades: ["2-1 수학 A", "2-2학기 성취도"], sciGrades: ["2-1 과학 B"], gradeDropsExtracted: { korEng: ["3-1 국어 누락"], socHisInfo: [], moralTech: [] } };
  const old = { ...base, mathGrades: [...base.mathGrades, `3-1학기 ${OLD_TERM}`] }, rep = `가상 총평: 3-1학기 ${OLD_TERM}입니다.\n**미산출**(만점 반영) · 미산출 자료`;
  for (const admin of [true, false]) {
    const x = C.sciBasis(old, rep, 300, admin), q = x.cards.map((c) => c.quote as string[]);
    deepStrictEqual(q[0], ["2-1 수학 A", "2-2학기 성취도", `3-1학기 ${NEW_TERM}`], "저장된 옛 말");
    deepStrictEqual(q[1], ["2-1 과학 B", `2-2학기 ${NEW_TERM}`, `3-1학기 ${NEW_TERM}`], "새로 만드는 줄");
    deepStrictEqual(q[2], [`3-1 국어 ${NEW_TERM}`]);
    deepStrictEqual(x.report, `가상 총평: 3-1학기 ${NEW_TERM}입니다.\n**성적 없음** (감점 없음) · 미산출 자료`, "총평(다른 '미산출'은 그대로)");
    const y = C.recordBasis(old, W.scoreByStage(old, "ALL"), { summary: `가상 조언 ${OLD_TERM}.`, penaltyWarnings: [`가상 주의 ${OLD_TERM}`] }, "ALL", 300, admin, rep);
    ok(!JSON.stringify(y).includes("만점 반영") && y.report.includes(`가상 조언 ${NEW_TERM}.`) && y.report.includes(`- 가상 주의 ${NEW_TERM}`), y.report);
  }
  for (const m of ["parent", "teacher", "admin"] as const) deepStrictEqual([sayAi(rep, m, m === "admin"), sayTo(rep, m, m === "admin")].map((s) => s.includes("만점 반영")), [false, false], `결과표 ${m}`);
  deepStrictEqual(C.sciAreas(old), C.sciAreas(base), "점수는 말과 상관없음");
}});

// 항목 116 고칠 것 2: 새 진단·옮겨 온 옛 생기부분석 결과(engine 'record')도 같은 '점수 근거' 모양(recordBasis). AI 는 부르지 않는다.
/** 원본 카드에 없는 칸(탐색 범위)을 뺀 카드 — 나머지는 원본과 글자까지 같아야 함 */
// deno-lint-ignore no-explicit-any
const bare = (cards: any[]) => cards.map(({ range: _r, remaining: _l, ...c }) => c);
Deno.test({ name: "새 진단 점수 근거: 저장된 항목 점수로 30카드(다시 계산과 같음) · 점수가 없거나 모자라면 근거로 다시 계산 · 이상한 근거여도 던지지 않음", ...opts, fn: () => {
  const r = rng(116);
  for (let i = 0; i < CASES; i++) {
    const st = (["A", "B", "C", "ALL"] as const)[i % 4], d = makeExtract(r, r() < 0.8);
    const sc = run(() => W.scoreByStage(d, st));
    if (sc.threw) { tally("recordBasis(이상한 근거)", !run(() => C.recordBasis(d, null, null, st, null, true)).threw); continue; }
    const w0 = run(() => C.sciCards(W.withinStage(d, st), W.toSciShape(sc.v!).scores, st));
    // 원본 카드 함수가 던지는 근거(이상한 칸): 화면은 빈 카드로 열려야 함(던지지 않음)
    if (w0.threw) { const x = run(() => C.recordBasis(d, sc.v, null, st, null, true)); tally("recordBasis(이상한 근거)", !x.threw && x.v!.cards.length === 0); continue; }
    const want = w0.v!;
    const a = C.recordBasis(d, sc.v, null, st, sc.v!.currentTotal, true);
    tally("recordBasis(저장 점수)", same(bare(a.cards), want) && !a.recomputed);
    // 옮겨 온 옛 결과 모양: items 가 없거나(옛 이름 칸만) 30개가 안 됨 → 근거로 다시 계산
    const old = [{}, { total: 10, area1: 3 }, { items: (sc.v!.items as unknown[]).slice(0, 12) }, "글자", 7][i % 5];
    const b = C.recordBasis(d, old, null, st, null, true);
    tally("recordBasis(옛 모양 → 다시 계산)", same(bare(b.cards), want) && b.recomputed);
  }
  for (const k of ["recordBasis(저장 점수)", "recordBasis(옛 모양 → 다시 계산)"]) report(k);
  ok((COUNT["recordBasis(이상한 근거)"]?.diff ?? 0) === 0, "이상한 근거에서 던짐");
  for (const d of [null, undefined, {}, "글자", 3, []]) {
    const x = C.recordBasis(d, null, null, "?", null, false);
    ok(Array.isArray(x.cards) && typeof x.report === "string", `근거 ${JSON.stringify(d)} 에서도 화면 자료가 나옴`);
  }
}});

// PR #150 검수 낮음 4: 다시 계산한 카드 합이 저장 총점과 다르면 둘 다 보인다(같으면 예전 한 줄 그대로)
Deno.test({ name: "새 진단 점수 근거: 다시 계산 합 ≠ 저장 총점이면 '저장 총점 n점 / 다시 계산 합 m점'", ...opts, fn: () => {
  const d = { mathGrades: ["2-1 수학 B (-25점)"], mathSeteukExtracted: { "2-1": { deepArr: ["가상 깊은 탐구"], basicArr: [], negativeArr: [] } }, allGrades: [{ term: "2-1", subject: "수학", grade: "B" }] };
  const m = C.recordBasis(d, {}, null, "ALL", null, true);
  ok(m.recomputed, "옛 모양 → 다시 계산");
  const re = Number(/종합 생기부 평가 점수\*\*: (-?[\d.]+) 점/.exec(m.report)![1]);
  ok(C.recordBasis(d, {}, null, "ALL", re + 7, true).report.includes(`**🔥 종합 생기부 평가 점수**: 저장 총점 ${re + 7}점 / 다시 계산 합 ${re}점 / 400점 만점`), "다르면 둘 다");
  ok(C.recordBasis(d, {}, null, "ALL", re, true).report.includes(`**🔥 종합 생기부 평가 점수**: ${re} 점 / 400점 만점`), "같으면 한 줄");
  const sc = { ...W.scoreByStage(d, "ALL"), gate: W.gateByStage(d, "ALL") };
  ok(C.recordBasis(d, sc, null, "ALL", 1, true).report.includes("**🔥 종합 생기부 평가 점수**: 1 점"), "저장 점수로 그린 카드는 저장 총점 그대로(다시 계산 아님)");
}});

Deno.test({ name: "새 진단 점수 근거: 역할 거르기(관리 = 점수·설명 · 그 밖 = 근거 문장만) · 채울 수 없는 칸 알림 · 3학년 1학기까지는 '남은 학기' 문장 없음", ...opts, fn: () => {
  const d = { mathGrades: ["2-1 수학 B (-25점)"], mathSeteukExtracted: { "2-1": { deepArr: ["가상 깊은 탐구"], basicArr: [], negativeArr: [] } }, allGrades: [{ term: "2-1", subject: "수학", grade: "B" }] };
  const sc = { ...W.scoreByStage(d, "ALL"), gate: W.gateByStage(d, "ALL") };
  const adv = { summary: "가상 종합 의견입니다.", penaltyWarnings: ["가상 감점 주의"] };
  const a = C.recordBasis(d, sc, adv, "ALL", 250, true), t = C.recordBasis(d, sc, adv, "ALL", 250, false);
  deepStrictEqual(a.cards.length, 30);
  ok("score" in a.cards[0] && "desc" in a.cards[0]);
  deepStrictEqual(Object.keys(t.cards[0]).sort(), ["quote", "title"]); // 탐색 범위도 관리만(원본과 같음)
  ok(!(t.cards[0].quote as string[]).some((q) => q.includes("(-25점)")), "그 밖 역할에는 감점 숫자 없음");
  ok(a.report.includes("**🔥 종합 생기부 평가 점수**: 250 점") && a.report.includes("가상 종합 의견") && a.report.includes("- 가상 감점 주의"));
  ok(a.report.includes("3학년 1학기까지 반영한 내신") && !a.report.includes("남은 학기 전 과목"), "3-1까지: 끝난 생기부 문장");
  const b = C.recordBasis(d, { ...W.scoreByStage(d, "B"), gate: W.gateByStage(d, "B") }, adv, "B", 250, true);
  ok(b.report.includes("남은 학기"), "2-1까지: 저장된 관문 문장 그대로");
  // 없앤 관리자용 결과표에만 있던 것(원장님 12-29): 남은 학기에 더 얻을 수 있는 점수 · 사례 부족 분류 — 관리만
  const sb = { ...W.scoreByStage(d, "B"), gate: W.gateByStage(d, "B") }, short = { ...adv, exampleShortage: [{ label: "가상 분류", have: 1, need: 3 }] };
  const bs = C.recordBasis(d, sb, short, "B", 250, true), bt = C.recordBasis(d, sb, short, "B", 250, false), left = (c: object) => (c as { remaining?: number }).remaining ?? 0;
  deepStrictEqual(bs.cards.map(left), sb.items.map((i) => Math.max(0, i.remaining)), "남은 점수 = 저장 값");
  ok(bs.cards.some((c) => left(c) > 0) && !a.cards.some((c) => left(c) > 0), "3-1까지는 남은 점수 없음");
  deepStrictEqual([bs.shortage, bt.shortage, bt.cards.some((c) => left(c) > 0)], [["가상 분류 1/3건"], [], false]);
  deepStrictEqual(a.missing.length, 1, "조언이 있으면 강점·약점 글 한 줄만");
  deepStrictEqual(a.missing[0], "영역별 강점·약점 글이 없어 조언 요약으로 대신합니다.", "화면 글에 옛 사이트 이름 없음(둘러보기 7)");
  ok(a.missing.every((m: string) => !m.includes("옛")), "알림 줄에 '옛' 없음");
  deepStrictEqual(C.recordBasis(d, sc, null, "ALL", 250, true).missing, ["영역별 강점·약점 글과 조언이 없습니다. [생기부 진단] 탭에서 조언을 만들면 나옵니다."], "조언이 없어도 한 줄(항목 170)");
  const w = C.recordBasis(d, sc, adv, "ALL", 250, false, "학업역량은 가상 감점입니다. [종합 총평] 가상 결론입니다.");
  ok(w.report.includes("**영역별 총평**\n\n학업역량은 가상 감점입니다.\n\n[종합 총평] 가상 결론입니다.") && w.report.includes("**조언 요약**") && w.missing.length === 0, "영역별 총평이 있으면 알림 없음");
  ok(w.report.includes("지원학교 적합도") && w.report.includes(C.YEAR3_NOTE), "적합도 · 3학년 미반영 안내");
}});

Deno.test({ name: "적힌 학기 표시: 고른 학기 뒤의 수상 · 탐구 · 독서 · 봉사 · 출결 · 부정 표현은 점수에 들어가지 않고, 표시가 없는 진단은 그대로", ...opts, fn: () => {
  const L = ["totalAwardsExtracted", "mathSciBooksExtracted", "helpSharingExtracted"], three = ["가상 하나", "가상 둘", "가상 셋"];
  const base = { ...Object.fromEntries(L.map((k) => [k, three])), volunteerHoursExtracted: [30, 31], negativeCharacterExtracted: { lowArr: ["가상 부정"] },
    attendanceExtracted: { unexcusedLates: 2 }, mathGrades: ["2-1학기 A", "2-2학기 A"], sciGrades: [] };
  const tag = { ...base, itemTerms: { ...Object.fromEntries(L.map((k) => [k, ["1-1", "2-1", "2-2"]])), volunteerHoursExtracted: ["1", "2"], "negativeCharacterExtracted.lowArr": ["2-2"] },
    attendanceByYear: { "1": { unexcusedLates: 0 }, "2": { unexcusedLates: 2 } } };
  const of = (d: unknown, st: W.Stage) => { const s = W.scoreByStage(d, st).items; return [5, 9, 21, 24, 26, 30].map((n) => s.find((i) => i.no === n)!.current + 0); };
  deepStrictEqual(of(base, "A"), [6, 6, 6, 10, 10, -3], "표시 없음 = 예전 셈 그대로");
  deepStrictEqual([of(tag, "A"), of(tag, "B"), of(tag, "C"), of(tag, "ALL")], [[2, 2, 2, 20, 5, 0], [4, 4, 4, 20, 5, 0], [6, 6, 6, 10, 10, -3], [6, 6, 6, 10, 10, -3]]);
  for (const st of ["A", "B", "C", "ALL"] as W.Stage[]) deepStrictEqual(W.scoreByStage(W.withinStage(tag, st), st), W.scoreByStage(tag, st), "두 번 걸러도 같음");
  // 2-1까지만 적힌 생기부: 학년만 아는 2학년 기록도 고른 학기 안의 것
  const only21 = { volunteerHoursExtracted: [30, 31], mathGrades: ["2-1학기 A"], itemTerms: { volunteerHoursExtracted: ["1학년", "2학년"] } };
  deepStrictEqual([of(only21, "A")[4], of(only21, "B")[4]], [5, 10]);
  // 개수가 어긋나거나 학기를 모르는 기록은 빼지 않고 수를 알린다(생기부가 고른 학기를 지나 더 쓰였을 때만)
  const bad = { ...tag, itemTerms: { ...tag.itemTerms, totalAwardsExtracted: ["1-1"], mathSciBooksExtracted: ["1-1", "", "2-2"] } };
  deepStrictEqual([of(bad, "A").slice(0, 2), unknownTerms(bad, W.STAGES.A), unknownTerms(tag, W.STAGES.A), unknownTerms(bad, W.STAGES.ALL)], [[6, 4], 4, 0, 0]);
  ok(C.recordBasis(bad, W.scoreByStage(bad, "A"), null, "A", 1, false).missing.some((m) => m.includes("알 수 없는 기록 4건")));
  deepStrictEqual(mergeExtract([{ a: 1, itemTerms: { x: ["1-1"] }, _think_scratchpad: "가상" }, null, { b: 2, itemTerms: { y: ["2"] } }]), { a: 1, b: 2, itemTerms: { x: ["1-1"], y: ["2"] } });
}});

Deno.test({ name: "봉사활동 시간 충족도(26번)는 해마다 더함(원장님 2027-01-03): 새 진단은 학년마다 한 번씩, 이미 저장된 진단은 예전 셈 그대로", ...opts, fn: () => {
  // 새 진단 = 근거 뽑기 AI 의 답(a)을 합친 것(mergeExtract). old = 학년별 칸이 없는, 이미 저장된 진단
  const item = (d: unknown, st: W.Stage) => { const i = W.scoreByStage(d, st).items.find((x) => x.no === 26)!; return [i.current, i.remaining]; }, fresh = (a: unknown) => mergeExtract([{ mathGrades: ["2-2학기 A"] }, {}, a, {}]);
  const by = (o: unknown, list: unknown[] = Object.values(o as object)) => fresh({ volunteerHoursExtracted: list, volunteerHoursByYear: o }), one = (d: unknown, st: W.Stage = "ALL") => item(d, st)[0];
  deepStrictEqual([by({ 1: 30, 2: 30 }), by({ 1: 20, 2: 20 }), by({ 1: 30, 2: 31 }), by({ 1: 30 }), by({ 2: "30시간" }), by({ "1학년": 10, "2학년": 10 })].map((d) => one(d)), [10, 6, 10, 5, 5, 2], "학년별 칸");
  deepStrictEqual([one(by({ 1: 30 }, [30, 30])), one(by({ 1: 30, 2: 30, 3: 30 }))], [5, 10], "같은 해를 두 번 뽑아도 한 해만 · 최대 10점");
  const tag = (list: unknown[], t: string[]) => fresh({ volunteerHoursExtracted: list, itemTerms: { volunteerHoursExtracted: t } });
  deepStrictEqual([one(tag([30, 30], ["1", "2"]), "C"), one(tag([30, 30], ["1", "1"]), "C"), one(tag([12, 31], ["1-1", "1학년"]), "C"), one(tag([30, 30], ["1", "2"]), "A")], [10, 5, 5, 5], "학년별 칸이 빠지면 학년 표시로(같은 학년은 큰 값 하나)");
  deepStrictEqual([[30, 30], [20, 20], [30], [30, 30, 30], [10, 10, 30], [], [0]].map((l) => one(fresh({ volunteerHoursExtracted: l }))), [10, 6, 5, 10, 2, 0, 1], "학년 표시도 없으면 뽑은 차례대로 앞의 둘까지");
  deepStrictEqual([one(by({ 1: 30, 2: 0 }, [30])), one(by({ 1: 30, 2: 0 }, [30, 0]))], [5, 6], "기록이 없는 학년을 0으로 채운 것은 세지 않음(0시간이라고 뽑았으면 예전처럼 1점)");
  // 청한 꼴과 다르게 온 답(검수 oarfish): 3학년은 세지 않음(원본도 1 · 2학년만) · 일부만 표시된 목록도 고른 학기 뒤는 뺌 · 한 학년만 적었으면 표시에서 채움 · 학기로 나눠 적었으면 그 해의 합
  deepStrictEqual([one(by({ 1: 10, 2: 10, 3: 10 })), one(by({ 1: 20, 2: 10, 3: 5 })), one(tag([10, 10, 10], ["1", "2", "3"]))], [2, 4, 2], "3학년은 세지 않음");
  deepStrictEqual([one(tag([30, 30], ["3-1", ""])), one(tag([30, 30, 20], ["3", "", ""])), one(tag([30], ["3"])), one(by({ 3: 30 }, [30])), one(by({ 3: 30 }, [20, 30]))], [5, 8, 0, 0, 3], "학년을 일부만 알아도 3학년이라고 적힌 것은 뺌");
  deepStrictEqual([one(tag([30, 25], ["2-2", ""]), "A"), one(tag([30, 25], ["2-2", ""]), "C"), one(W.withinStage(tag([30, 25], ["2-2", ""]), "A"), "A")], [3, 8, 3], "표시가 일부뿐이어도 고른 학기 뒤로 표시된 것은 뺌");
  deepStrictEqual([one(fresh({ volunteerHoursExtracted: [30, 30], volunteerHoursByYear: { 1: 30 }, itemTerms: { volunteerHoursExtracted: ["1", "2"] } }), "C"), one(by({ "1-1": 15, "1-2": 15 }, [30])), one(by({ 1: 20, "1-1": 15, "1-2": 15 }, [20])), one(tag([15, 15], ["1-1", "1-2"]), "C")], [10, 5, 3, 5], "빠진 학년 채움 · 학기로 나눈 것은 더함(학년 합계가 있으면 그것)");
  deepStrictEqual((["A", "B", "C", "ALL"] as W.Stage[]).map((st) => item(by({ 1: 30, 2: 30 }), st)), [[5, 5], [5, 5], [10, 0], [10, 0]], "고른 학기 뒤의 해는 빼고, 남은 학년만큼 더 오를 수 있음");
  // 남은 점수(171번): 2-1까지만 쓰인 생기부의 '2-1까지' 진단은 2학년 봉사가 이미 셈에 있으므로, 남은 것은 한 학년 만점(5점)에서 그 학년 점수를 뺀 만큼
  const now = (o: unknown, list?: unknown[]) => ({ ...by(o, list), mathGrades: ["2-1학기 A"] });
  deepStrictEqual([now({ 1: 10, 2: 30 }), now({ 1: 10, 2: 20 }), now({ 1: 20, 2: 10 }), now({ 1: 30, 2: 30 }), now({ 1: 10 }), now({ 2: 20 }), now({}, [])].map((d) => item(d, "B")), [[6, 0], [4, 2], [4, 4], [10, 0], [1, 5], [3, 2], [0, 5]], "한 학년에 5점을 넘게 잡지 않음");
  deepStrictEqual([item(now({ 1: 10, 2: 30 }), "A"), item(now({ 1: 10, 2: 30 }), "C"), item(by({ 1: 10, 2: 30 }), "B")], [[1, 5], [6, 0], [1, 5]], "아직 셈에 없는 학년은 5점 그대로");
  deepStrictEqual([item(now({}, [10, 30]), "B"), item(now({}, [20]), "B"), item({ mathGrades: ["2-1학기 A"], volunteerHoursExtracted: [10, 30] }, "B"), item(now({}, [10, 20]), "A")], [[6, 0], [3, 5], [6, 4], [4, 2]], "학년 없는 목록은 차례를 학년으로 · 이미 저장된 진단은 그대로");
  // 2-2 이상 쓰인 생기부를 '2-1까지'로 진단: 2학년 봉사 가운데 2-1 에 적힌 것은 남고 그 뒤 것만 빠짐. 학년만 아는 2학년은 전처럼 뺌
  const half = (list: number[], t: string[], o: unknown) => fresh({ volunteerHoursExtracted: list, volunteerHoursByYear: o, itemTerms: { volunteerHoursExtracted: t } });
  const H = [half([20, 30], ["1", "2-1"], { 1: 20, 2: 30 }), half([20, 30], ["1", "2-1"], null), half([20, 20, 15], ["1", "2-1", "2-2"], { 1: 20, 2: 35 }), half([20, 30], ["1", "2-2"], { 1: 20, 2: 30 }), half([20, 30], ["1", "2"], { 1: 20, 2: 30 })];
  deepStrictEqual(H.map((d) => item(d, "B")), [[8, 0], [8, 0], [6, 2], [3, 5], [3, 5]], "고른 학기까지의 봉사는 남고 그 뒤 것만 빠짐(남은 점수도 같은 기준)");
  for (const d of H) { deepStrictEqual(item(W.withinStage(d, "B"), "B"), item(d, "B"), "두 번 걸러도 같음"); deepStrictEqual([item(d, "A"), item(d, "C")[1]], [[3, 5], 0], "1-2까지 · 2-2까지는 그대로"); }
  for (const st of ["A", "B", "C", "ALL"] as W.Stage[]) { const d = by({ 1: 30, 2: 30 }); deepStrictEqual(W.scoreByStage(W.withinStage(d, st), st), W.scoreByStage(d, st), "두 번 걸러도 같음"); }
  deepStrictEqual([[30, 30], [20, 20], [30, 31], [30]].map((l) => one({ volunteerHoursExtracted: l })), [5, 3, 10, 5], "이미 저장된 진단: 예전 셈 그대로");
  deepStrictEqual(unknownTerms({ ...by({ 1: 30, 2: 30 }), itemTerms: {}, allGrades: [{ term: "3-1", grade: "A" }] }, W.STAGES.C), 0, "학년별 칸이 있으면 '학기를 알 수 없는 기록'이 아님");
  // 점수 근거 카드: 해마다 적고 채점 기준에도 해마다 더한다고 적음. 옮겨 온 진단(학년별 칸 없음)은 글 · 점수 모두 예전 그대로
  const card = (d: unknown, st: W.Stage = "ALL") => C.sciCards(W.withinStage(d, st), W.toSciShape(W.scoreByStage(d, st)).scores, st)[25];
  deepStrictEqual(card(by({ 1: 30, 2: 30 })), { title: "26. 봉사활동 시간 충족도", max: 10, score: 10, desc: "학년마다 30시간 이상 5점, 20시간 이상 3점, 그외 1점을 더함", quote: ["1학년 30시간", "2학년 30시간"] });
  deepStrictEqual([card(by({ 1: 30, 2: 30 }), "A").quote, card(fresh({ volunteerHoursExtracted: [30, 30] })).quote], [["1학년 30시간"], ["30시간", "30시간"]]);
  deepStrictEqual([card({ volunteerHoursExtracted: [30, 30] }).desc, card({ volunteerHoursExtracted: [30, 30] }).score, card({ volunteerHoursExtracted: [30, 30] }).quote], ["30시간 이상 5점, 20시간 이상 3점, 그외 1점", 5, ["30시간"]]);
  // 지시문 뒤에 붙는 글: 3-1까지 진단에서도 청하고, 영역 3에만
  const note = (k: "area1" | "area3" | "gate", st: "C" | "ALL") => stageNote(W.STAGES[st], k, st === "ALL").includes("volunteerHoursByYear");
  deepStrictEqual([note("area3", "ALL"), note("area3", "C"), note("area1", "ALL"), note("gate", "C")], [true, true, false, false]);
}});

Deno.test({ name: "반영할 성적이 한 과목도 없으면 관문을 '안정적'이라 하지 않음(셈은 원본대로 통과): 점수 근거 글 · 조언 AI 에 보내는 값. 한 과목이라도 있으면 그대로", ...opts, fn: () => {
  const none = { allGrades: [{ term: "2-1", subject: "음악", grade: "A" }] }, one = { allGrades: [{ term: "2-1", subject: "국어", grade: "A" }] };
  for (const st of ["B", "ALL"] as const) {
    const sc = (d: unknown) => ({ ...W.scoreByStage(d, st), gate: W.gateByStage(d, st) }), n = sc(none), o = sc(one);
    deepStrictEqual([n.gate.status, n.gate.counted, W.gateBlank(n.gate), o.gate.counted, W.gateBlank(o.gate)], ["pass", 0, true, 1, false]);
    const rn = C.recordBasis(none, n, null, st, n.currentTotal, true).report, ro = C.recordBasis(one, o, null, st, o.currentTotal, true).report;
    ok(rn.includes(`**내신으로 지원할 수 있나**: ${W.GATE_BLANK_MSG}`) && !rn.includes("안정적"), `${st}: 성적 없음`);
    ok(ro.includes("안정적") && !ro.includes(W.GATE_BLANK_MSG), `${st}: 한 과목`);
    deepStrictEqual([advicePrep(n, st, none, {}).payload.gate!.message, advicePrep(o, st, one, {}).payload.gate!.message], [W.GATE_BLANK_MSG, W.gateMessage("pass")]);
  }
}});

Deno.test({ name: "새 진단 점수 근거: 반영 학기 밖의 기록은 근거로 보이지 않음(셈에서 빼는 것과 같은 규칙) — 뺀 근거로 다시 셈해도 점수가 같음 · 손으로 본 '1-2까지'", ...opts, fn: () => {
  let n = 0;
  for (const seed of SEEDS) {
    const r = rng(seed);
    for (let i = 0; i < CASES; i++) {
      const d = makeExtract(r, true);
      for (const st of ["A", "B", "C", "ALL"] as W.Stage[]) { deepStrictEqual(W.scoreByStage(W.withinStage(d, st), st), W.scoreByStage(d, st)); n++; }
      deepStrictEqual(W.withinStage(d, "ALL"), d);
    }
  }
  console.log(`  학기 거르기: 비교 ${n}건 · 차이 0건`);
  const d = { mathGrades: ["1-1 수학 A", "2-1 수학 B", "3-1 수학 C"], sciGrades: ["2-2 과학 B"], gradeDropsExtracted: { korEng: ["2-1 국어 B"], socHisInfo: [], moralTech: [] },
    mathSeteukExtracted: { "1-1": { deepArr: ["가상 깊은 탐구"], basicArr: [], negativeArr: [] }, "2-2": { deepArr: ["가상 둘째"], basicArr: [], negativeArr: [] } },
    mathSciBehaviorExtracted: { "1": { giftedArr: ["가상 영재성"], excellentArr: [] }, "2": { giftedArr: [], excellentArr: ["가상 우수"] } }, mathResearchExtracted: ["2-1 가상 탐구"] };
  const q = (st: W.Stage) => C.recordBasis(d, W.scoreByStage(d, st), null, st, W.scoreByStage(d, st).currentTotal, true).cards.map((c) => c.quote as string[]);
  const a = q("A"), all = q("ALL");
  deepStrictEqual(a[0], ["1-1 수학 A", "2-1학기 성적 없음 (감점 없음)", "2-2학기 성적 없음 (감점 없음)", "3-1학기 성적 없음 (감점 없음)"]);
  deepStrictEqual(a[1], ["2-1학기 성적 없음 (감점 없음)", "2-2학기 성적 없음 (감점 없음)", "3-1학기 성적 없음 (감점 없음)"]);
  deepStrictEqual(a[2], [], "하락 과목도 학기 밖이면 없음");
  deepStrictEqual(a[9], ["[1-1학기] 소계 2점", "[상(탁월)] 가상 깊은 탐구"]);
  deepStrictEqual(a[11], ["[1학년] 소계 5점", "[상(탁월)] 가상 영재성"]);
  deepStrictEqual(a[6], ["2-1 가상 탐구"], "개수로 세는 항목은 셈도 학기를 가리지 않으므로 그대로");
  deepStrictEqual([all[0], all[2], all[9].length, all[11].length], [["1-1 수학 A", "2-1 수학 B", "3-1 수학 C", "2-2학기 성적 없음 (감점 없음)"], ["2-1 국어 B"], 4, 4]);
}});

// ── 화면의 글과 셈이 같이 가는가(글이 적은 숫자를 그대로 읽어 셈에 넣어 본다 — 어느 한쪽만 바꾸면 진다) ──
const webText = (f: string) => Deno.readTextFileSync(new URL(`../../web/src/areas/admission/${f}`, import.meta.url));
const TERMS = ["1-1", "1-2", "2-1", "2-2", "3-1"];

Deno.test("글과 셈: 3번 주요과목 등급 유지도 — 설명 글의 과목별 감점 × 등급별 배수 = 실제로 깎이는 점수", () => {
  const desc = C.sciBasis({ mathGrades: [] }, null, null, true).cards[2] as { desc: string };
  const base = [...desc.desc.matchAll(/([가-힣/]+) -(\d+)점/g)].map((m) => Number(m[2])), times = Object.fromEntries([...desc.desc.matchAll(/([B-E]) (\d)배/g)].map((m) => [m[1], Number(m[2])]));
  deepStrictEqual([base.length, Object.keys(times).join("")], [3, "BCDE"], `과목 셋과 B · C · D · E 를 모두 적음: ${desc.desc}`);
  ["korEng", "socHisInfo", "moralTech"].forEach((k, i) => {
    for (const g of "BCDE") {
      const it = W.scoreByStage({ gradeDropsExtracted: { [k]: [`2-1 가상 과목 ${g}`] } }, "ALL").items[2];
      deepStrictEqual(it.max - it.current, Math.min(it.max, base[i] * times[g]), `${k} ${g}`);
    }
  });
});

Deno.test("글과 셈: 1 · 2번 성취도 — 제목이 말하는 학기 = 점수를 깎는 학기(전 학기 진단 · 옮겨 온 채점 · 학기까지 진단)", () => {
  const bad = (t: string) => ({ mathGrades: [`${t} 수학 B`], sciGrades: [`${t} 과학 B`] });
  const check = (title: string, used: string[], what: string) => {
    if (/전 학기/.test(title)) deepStrictEqual(used, TERMS, `${what}: ${title}`);
    else { ok(/최근 3학기/.test(title), `${what}: ${title}`); ok(used.every((t) => ["2-1", "2-2", "3-1"].includes(t)), `${what}: ${title} 인데 ${used.join(" · ")} 를 셈`); }
  };
  for (const i of [0, 1]) {
    const cut = (st: "A" | "B" | "C" | "ALL") => TERMS.filter((t) => W.scoreByStage(bad(t), st).items[i].current < 40);
    for (const admin of [true, false]) {
      check((C.sciBasis(bad("1-1"), null, null, admin).cards[i] as { title: string }).title, cut("ALL"), "옮겨 온 채점");
      for (const st of ["A", "B", "C", "ALL"] as const) check((C.recordBasis(bad("1-1"), W.scoreByStage(bad("1-1"), st), null, st, null, admin).cards[i] as { title: string }).title, cut(st), `진단 ${st}`);
    }
  }
});

Deno.test("글과 셈: 사용 설명서의 지원 구간 글 = 처음 점수 구간(맨 아래 '아래' 줄까지)", () => {
  const line = webText("guide.ts").split("\n").find((l) => l.includes('"지원 구간"'))!;
  const say = [...line.matchAll(/(\d+)점 (이상|아래) ([가-힣 ]+?)(?= ·|")/g)].map((m) => ({ n: Number(m[1]), up: m[2] === "이상", word: m[3] }));
  deepStrictEqual(say.length, W.CUTOFFS.length, `구간 ${W.CUTOFFS.length}개를 모두 적음: ${line.trim()}`);
  for (const x of say) ok(W.bandFor(x.up ? x.n : x.n - 1).includes(x.up ? `(${x.word})` : x.word), `${x.n}점 ${x.up ? "이상" : "아래"} ${x.word} ↔ ${W.bandFor(x.up ? x.n : x.n - 1)}`);
});

Deno.test("글과 셈: 사용 설명서의 'AI 의견 받기 · 빠진 것 점검' 글 = 받을 수 있는 글자 수(제한이 있는 문항 · 없는 문항)", () => {
  const line = webText("guide.ts").split("\n").find((l) => l.includes("AI 의견 받기·AI로 빠진 것 점검하기:"))!;
  const pct = Number(/제한 글자 수의 (\d+)% 이상/.exec(line)?.[1]), m = /제한 글자 수가 없는 문항은 의견 (\d+)자 · 점검 (\d+)자/.exec(line);
  ok(pct && m, `제한이 없는 문항의 글자 수도 적음: ${line.trim().slice(0, 160)}`);
  const can = (n: number, limit: number | null, kind: "help" | "checklist") => E.aiTextEnough("가".repeat(n), { limit, details: [] }, true, kind);
  for (const [kind, n] of [["help", Number(m![1])], ["checklist", Number(m![2])]] as const) {
    deepStrictEqual([can(pct, 100, kind), can(pct - 1, 100, kind)], [true, false], `${kind} 제한 100자`);
    deepStrictEqual([can(n, null, kind), can(n - 1, null, kind)], [true, false], `${kind} 제한 없음`);
  }
});
