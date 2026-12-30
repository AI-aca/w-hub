// 6-4 진단지 대조(DB 없음): W-HUB 진단지 값 고르기(lib/admission_report.ts)를 원본 화면 함수(wadmission/report_original.js — 7f88baf viewResult 를 그대로 떼어 옴)와 비교한다.
//   ① 거르기 함수 exList·xClean 은 원본과 결과가 같다(무작위 글자, '+N점'·'항목 N번'·날짜·학교 이름 섞음).
//   ② 무작위 가상 진단(6-2 무작위 근거 → 채점·관문 → 조언 합치기, AI 문장에 '(최대 +3점)'·'(연결 항목 4·5번)' 등을 섞음)마다 세 보기에서:
//      W-HUB 가 보내는 글자(요약·조언·오른쪽 표시·사례 칩·할 일·점검·관문 요약·30항목 %)가 원본 HTML 에 그대로 있고, 상자 수(조언·할 일·칸)가 같다.
//   ③ 보기 규칙(P-1·D-12): 학부모용에는 30항목 값이 없고, 선생님용 30항목에는 점수·배점 숫자가 없고, 사례 부족 분류 줄은 없다(관리자용을 없앰 — [점수 근거]로 옮김, admission_scibasis_test).
//   화면 전체 글자 대조는 화면 시험(tests/e2e/admission_report.spec.ts)이 한다. 자료는 모두 지어낸 가상 자료.
import { deepStrictEqual, ok } from "node:assert";
import * as O0 from "./wadmission/report_original.js";
import { makeExtract, rng } from "./wadmission/gen.ts";
import { DEFAULT_SCORING, gateByStage, scoreByStage, type Stage } from "../../supabase/functions/api/lib/admission_score.ts";
import { adviceOf, advicePrep, type Scores } from "../../supabase/functions/api/lib/admission_advice.ts";
import { aiTask, dropPoints, hasPoint, noPoints, sayAi, sayTo } from "../../supabase/functions/api/lib/admission_pub.ts";
import { exList, type Mode, MODES, pub, reportOf, xClean } from "../../supabase/functions/api/lib/admission_report.ts";
import "./admission_cutover_compare_test.ts"; // 6-13 전환 준비: 옛·새 진단지 나란히 대조(CI 가 이 파일을 부르므로 함께 돈다)
// deno-lint-ignore no-explicit-any
const O: any = O0;
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const CASES = Number(Deno.env.get("ADMISSION_REPORT_CASES") ?? 120);

const BITS = ["가상 활동을 꾸준히 하십시오", " (최대 +3점)", "(+2점)", " [+1.5점]", "（＋4점）", " (연결 항목 4·5번)", "항목 12번", " (항목 7, 8)", "(2025.03.02)", "(3월 5일)",
  "2026년", "가상초등학교", "가상중학교 대회", "(합격자 기록 사례)", "(학교에 개설된 것 중에서)", "  ", "(10시간)", "수학", "과학 탐구", ".", ",", "가상 독서"];
function text(r: () => number, n = 6): string {
  let s = "";
  for (let i = 0, k = 1 + Math.floor(r() * n); i < k; i++) s += BITS[Math.floor(r() * BITS.length)];
  return s;
}

Deno.test("거르기 함수 exList·xClean 이 원본과 같다(무작위 글자 3000개)", () => {
  const r = rng(6404);
  for (let i = 0; i < 3000; i++) {
    const list = Array.from({ length: Math.floor(r() * 5) }, () => (r() < 0.05 ? null : text(r)));
    eq(exList(list), O.exList(list));
    const t = text(r);
    eq(xClean(t), O.xClean(t));
  }
  eq(exList("가상"), [], "목록이 아니면 빈 목록(원본과 같음)");
});

/** 무작위 가상 진단 한 건(원본 getAnalysis 모양) */
function makeDiag(r: () => number) {
  const stage = (["A", "B", "C"] as Stage[])[Math.floor(r() * 3)];
  const ex = makeExtract(r, true);
  const scores: Scores = { ...scoreByStage(ex, stage, DEFAULT_SCORING), gate: gateByStage(ex, stage) };
  const pool: Record<string, unknown[]> = { clubs: ["가상탐구반", "가상과학반 (2025.03)"], sci_research: ["가상 빛 실험 탐구"], books_mathsci: ["가상 수학책"] };
  const prep = advicePrep(scores, stage, ex, pool, r);
  const ai = {
    summary: text(r, 8),
    itemAdvice: prep.items.map((i) => ({ no: i.no, advice: text(r, 8) })),
    plan: prep.plan.tasks.map((t) => ({ id: t.id, what: text(r, 3), how: r() < 0.8 ? text(r, 6) : "" })),
    finalChecks: Array.from({ length: Math.floor(r() * 5) }, () => text(r, 4)),
  };
  let advice: unknown = adviceOf(prep, ai);
  // 사례 칩에 거를 것 섞기 · 가끔 조언 없음 · 가끔 옛 형식(학기 카드) 실행 계획
  const a = advice as { itemAdvice: { examples: string[] }[]; roadmap: unknown };
  for (const x of a.itemAdvice) if (r() < 0.5) x.examples = [...x.examples, text(r, 3), "가상중학교 과학대회", "가상 대회 (2025.05.01)"];
  if (r() < 0.25) {
    a.roadmap = [{ term: "2-2", focus: text(r, 3), actions: [text(r, 3), { what: text(r, 3), why: text(r, 3), how: text(r, 3) }], checks: [text(r, 3)] },
      { term: "3-1", focus: "", actions: [{ what: text(r, 2), how: "" }], checks: [] }];
  }
  if (r() < 0.1) a.roadmap = [];
  if (r() < 0.1) advice = null;
  return { stage, scores, advice };
}
/** 글마다 점수를 뺀 같은 모양 */
const bare = (v: unknown, key = "", n = 1): unknown => typeof v === "string" ? (key === "examples" ? noPoints(v) : ["what", "actions"].includes(key) ? aiTask(v, "parent", n) : dropPoints(v)) : Array.isArray(v) ? v.map((x, i) => bare(x, key, i + 1))
  : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, bare(x, k, n)])) : v;
const esc = (s: string) => O.esc(s);
const count = (h: string, cls: string) => h.split(`class="${cls}`).length - 1;

Deno.test(`진단지 값이 원본 화면 HTML 과 맞는다(가상 진단 ${CASES}건 × 두 보기)`, async () => {
  const r = rng(20261207);
  let n = 0;
  for (let c = 0; c < CASES; c++) {
    const d = makeDiag(r);
    for (const mode of MODES) {
      const h: string = await O.viewResultHtml({ student_id: "x", stage: d.stage, scores_json: d.scores, advice_json: mode === "parent" ? bare(d.advice) : d.advice }, { name: "가상학생", school: "가상중학교", center_name: "송도" }, mode);
      const rep = reportOf(d.scores, d.advice, mode, { admin: true }); // 관리 계정의 선생님용 = 원본 거르기 그대로. 학부모용은 누가 열어도 점수가 든 문장을 먼저 뺀다
      // 글자는 원본 esc 로 바꿔 찾는다. pre·post = 둘레 태그(그대로)
      const has = (t: string, what: string, pre = "", post = "") => ok(h.includes(pre + esc(t) + post), `${mode} ${what}: ${JSON.stringify(t)}`);
      if (rep.gate?.sum) has(rep.gate.sum, "관문 요약");
      if (rep.advice) {
        has(rep.advice.summary, "요약");
        eq(count(h, "adv\""), rep.advice.items.length, `${mode} 조언 상자 수`);
        for (const x of rep.advice.items) {
          has(x.advice, "조언"); if (x.right) has(x.right, "오른쪽", '<span class="w">', "</span>"); for (const e of x.examples) has(e, "사례 칩", "<span>", "</span>");
          has((x.no != null ? x.no + ". " : "") + x.title, "조언 제목", "<b>", "</b>");
        }
        ok(!("shortage" in rep.advice), "사례 부족 분류는 결과표 값에 없음");
      } else ok(h.includes("조언을 만들지 못했습니다."));
      const rm = rep.roadmap;
      if (rm.kind === "new") {
        eq(count(h, "ac\""), rm.tasks.length, `${mode} 할 일 수`);
        for (const t of rm.tasks) { has(t.what, "할 일", "<b>", "</b>"); if (t.how) has(t.how, "방법"); if (t.why) has(t.why, "왜"); }
        for (const t of rm.finalChecks) has(t, "점검", "<li>", "</li>");
      } else if (rm.kind === "old") {
        eq(count(h, "rt\""), rm.terms.length, `${mode} 학기 카드 수`);
        for (const t of rm.terms) {
          if (t.focus) has(t.focus, "중점", '<span class="f">', "</span>");
          for (const a of t.actions) { if (typeof a === "string") has(a, "할 일", "<b>", "</b>"); else { has(a.what, "할 일", "<b>", "</b>"); if (a.why) has(a.why, "왜", '<span class="w">', "</span>"); if (a.how) has(a.how, "방법"); } }
          for (const k of t.checks) has(k, "학기 말 점검", "<li>", "</li>");
        }
      } else ok(h.includes("실행 계획이 아직 없습니다."));
      if (mode === "parent") eq([rep.items, count(h, "cell ")], [null, 0], "학부모용은 30항목 쪽 없음");
      else {
        eq(count(h, "cell "), rep.items!.length, "30항목 칸 수");
        for (const i of rep.items!) {
          eq(["current" in i, "max" in i], [false, false], "선생님용에는 점수·배점 숫자를 보내지 않음(P-1)");
          if (i.pct != null) has(i.pct.toFixed(1), "칸 %", `data-no="${i.no}"><div class="ct">${i.no}. ${esc(i.title)}</div><div class="cv"><b>`, "</b><span>%</span>");
          else has(i.status === "penalized" ? "감점 발생" : "감점 없음", "칸 감점형", `data-no="${i.no}"><div class="ct">${i.no}. ${esc(i.title)}</div><div class="cv"><b style="font-size:16px">`, "</b>");
          ok(h.includes(`data-no="${i.no}"`) && (i.xp === h.includes(`xp" data-no="${i.no}"`)), "합격자 근거 창 연결 항목");
        }
      }
      // 그 밖의 계정: 같은 모양에서 '숫자+점'만 빠진다
      const low = reportOf(d.scores, d.advice, mode), raw = JSON.stringify(low);
      ok(!/\d\s*점/.test(raw), raw.match(/.{0,40}\d\s*점.{0,20}/)?.[0]);
      eq([low.scores, low.items, low.advice?.items.length, low.roadmap.kind], [rep.scores, rep.items, rep.advice?.items.length, rep.roadmap.kind], "점수 칸 · 상자 수는 그대로");
      n++;
    }
  }
  ok(n === CASES * 2);
});

Deno.test("AI 문장 거르기(pub): 보기마다 원본 규칙", () => {
  const t = "가상 활동 (최대 +3점) 하기 (연결 항목 4·5번)";
  eq(([...MODES, "admin"] as const).map((m) => pub(t, m)), ["가상 활동 하기", "가상 활동 하기 (연결 항목 4·5번)", t]);
});

// 원장님 12-29: 항목 점수 · 배점은 입시 관리 권한만 — 저장된 글에서 '숫자 + 점'을 모두 지우고 찌꺼기 없이 읽히는지
Deno.test("점수 글자 지우기(noPoints): 실제 글의 꼴마다 · 점수가 없는 줄은 글자 그대로", () => {
  for (const [t, want] of [
    ["출결 (성실성: +3점, 태도: -2점) / 5점", "출결 (성실성, 태도)"], ["수학 성취도: 25점 / 40점", "수학 성취도"], ["- **독서활동**: 3점", "- **독서활동**"],
    ["가상 앞\n소계: 3점\n가상 뒤", "가상 앞\n가상 뒤"], ["수학 40점 만점에 25점, 보완 필요", "수학, 보완 필요"], ["수학 B등급 -15점", "수학 B등급"], ["미인정 지각 (−10점 × 2회)", "미인정 지각"],
    ["동아리 [+3점]", "동아리"], ["배점 40점, 남은 점수 4점", ""], ["수학에서 15점을 잃었습니다.", "수학에서 점수를 잃었습니다."], ["현재 점수는 25점이며, 보완이 필요합니다.", "보완이 필요합니다."],
    ["(15점 감점)", "(감점)"], ["수학 (25/40점) 보완", "수학 보완"], ["**수학: 25점**", "**수학**"], ["* **세특 (상: +2점, 하: -1점)**: 12점 / 15점", "* **세특 (상, 하)**"],
    ["1. 수학 성취도 : -15점 (2-1 수학 B)", "1. 수학 성취도 (2-1 수학 B)"], ["| 수학 | 25점 | 좋음 |", "| 수학 | - | 좋음 |"], ["소계: 3", ""], ["수학 **25**점", "수학"], ["- **수학 성취도**: 25점 / 40점 — 2-1 성적", "- **수학 성취도** — 2-1 성적"],
    ['> "[2-1학기] 소계 3점 (깊은 탐구: +3점)"', '> "[2-1학기] (깊은 탐구)"'], ['> "수학 B (-15점)", "국어 B (-10점)"', '> "수학 B", "국어 B"'], ['가\n> "소계 3점"\n나', "가\n나"], ["> “세특: 25점 / 40점”", "> “세특”"],
  ]) eq(noPoints(t), want, t);
  for (const t of ["- 항목 3 점검하기", "[2-1학기] 가상 탐구", "  들여 쓴  글 :", "독서 5권 (3월 5일)", "", "2. 점검 사항"]) eq(noPoints(t), t, "그대로");
});

Deno.test("AI 가 쓴 글(dropPoints): 점수가 든 문장은 통째로 빠지고 남은 문장은 그대로 — 글자만 지우면 말이 깨지는 꼴 · '점' 없는 꼴", () => {
  const A = "가상 탐구가 좋습니다.", Z = "가상 독서를 이어 가세요.";
  for (const bad of ["총점은 310점으로 목표 320점에 10점이 모자랍니다.", "남은 점수가 4점뿐이라 먼저 채우기 어렵습니다.", "수학 성취도는 25/40 입니다.", "독서를 더하면 (+3) 오릅니다.", "수학 B (-15) 때문입니다.",
    "출결에서 15 감점 되었습니다.", "추가로 +3점을 얻으려면 독서가 필요합니다.", "봉사는 3 가점 입니다.", "모두 15 포인트 입니다.", "평균은 3.5점입니다."]) {
    eq(dropPoints(A + " " + bad + " " + Z), A + " " + Z, bad);
    eq(dropPoints(bad), "", bad);
    eq(dropPoints("1. " + bad + "\n2. " + Z), "2. " + Z, bad);
  }
  eq(dropPoints(A + " 25점입니다. [종합 총평] 3점이 남았습니다. " + Z), A + " [종합 총평] " + Z, "머리말은 뒤에 글이 있으면 남음");
  eq(dropPoints(A + " [종합 총평] 3점이 남았습니다."), A, "뒤가 비면 머리말도 뺌");
  for (const t of [A + "  " + Z, "[2-1학기] 독서 5권 (3월 5일)", ""]) eq(dropPoints(t), t, "점수가 없으면 그대로");
  eq(dropPoints("가상 활동 (최대 +3점) 하기. 수학은 25점입니다. " + Z), "가상 활동 하기. " + Z, "덧붙인 괄호는 그것만 떼고 문장은 남김");
  eq([aiTask("독서 2권 (+4점)", "teacher", 1), aiTask("가상 할 일", "teacher", 1)], ["독서 2권", "가상 할 일"], "할 일 이름은 비우지 않음");
});

Deno.test("꾸밈 표시가 낀 점수: 문장째 빼는 길(dropPoints) · 글자만 지우는 길(noPoints) · 할 일 이름 모두에서 새지 않음", () => {
  const A = "가상 탐구가 좋습니다.", Z = "가상 **독서**를 이어 가세요.";
  const nums = ["**25**점", "__25__점", "*25*점", "_25_점", "~~25~~점", "`25`점", "***25***점", "25**점**", "25 **점**", "**25** 점", "**25**/**40**점", "2**5**점", "<b>25</b>점", "２５점", "25\u200B점", "**-**15점"];
  for (const n of nums) {
    ok(hasPoint(n), n);
    for (const t of ["수학은 " + n + "입니다.", "총점 " + n + "으로 충분합니다.", n + " 더 얻습니다.", "수학 (" + n + ") 때문입니다."]) {
      eq(dropPoints(A + " " + t + " " + Z), A + " " + Z, t);
      for (const mode of MODES) ok(!hasPoint(sayAi(A + " " + t, mode, false)) && !hasPoint(sayTo(A + " " + t, mode, false)), t);
    }
    for (const t of ["- **수학 성취도**: " + n + " / 40점", "> \"[2-1학기] 소계 " + n + "\"", "수학 " + n]) ok(!/\d/.test(noPoints(t).replace("2-1", "")), t + " → " + noPoints(t));
    ok(!hasPoint(aiTask("독서 2권 (" + n + ")", "teacher", 1)) && aiTask("독서 2권 (" + n + ")", "teacher", 1).startsWith("독서 2권"), n);
  }
  for (const t of ["수학 (**+3**점) 보완", "수학 **(+3점)** 보완", "수학 (**최대 +3점**) 보완"]) eq(dropPoints(t), "수학 보완", t);
  for (const t of ["수학은 **25**/**40** 입니다.", "출결 **15** 감점 입니다.", "독서로 (**+3**) 오릅니다.", "배점 **40** 가운데 낮습니다."]) eq(dropPoints(A + " " + t), A, t);
  eq([noPoints("**가상 하나** **가상 둘** 3점"), dropPoints("**가상 하나** **가상 둘** (+3점)")], ["**가상 하나** **가상 둘**", "**가상 하나** **가상 둘**"], "나란한 굵은 말은 그대로");
  eq(dropPoints("**수학은 25점입니다. 가상 뒤 문장**"), "가상 뒤 문장", "짝이 깨진 꾸밈은 벗김");
  for (const t of [Z, "_가상_ 활동 `가` **3-1학기** 준비", "* 항목 **3** 점검하기"]) eq([dropPoints(t), noPoints(t)], [t, t], "점수가 없으면 꾸밈도 그대로");
});

Deno.test("AI 글: 점수 낱말 + 맨 숫자면 문장째 뺌 · 세는 숫자 · 날짜 · 분수 · 학기는 남김 · 빈 할 일 이름은 '할 일 n'", () => {
  const A = "가상 탐구가 좋습니다.";
  for (const t of ["점수가 25이고 배점은 40입니다", "현재 25, 최대 40", "+3 가산", "40 만점에 25", "최대치 40 가운데 25", "수학은 25/40까지 왔습니다", "수학은 25/40 입니다", "수학은 3/5점입니다", "총점은 310 입니다.", "총점이 310으로 모자랍니다.",
    "배점이 40이나 됩니다.", "점수 25 개선이 필요합니다.", "수학은 25/40 개선이 필요합니다.", "감점은 -15", "점수를 25에서 40으로 올리세요", "점수 25, 독서 3권", "2점 척도입니다."]) {
    eq(dropPoints(A + " " + t), A, t); eq(dropPoints(t), "", t);
  }
  eq(dropPoints("가상 독서 (최대 +3) 하기"), "가상 독서 하기", "괄호만 뗌");
  for (const t of ["1등급을 유지하면 점수가 오릅니다.", "2학년 때 감점 요인이 있었습니다.", "3단계로 나누어 점수를 확인하세요.", "3개월 동안 점수 변화를 적으세요.", "2차 시험에서 만점을 받았습니다.", "50자 이상 적으면 가산 요소가 됩니다.",
    "세특 3줄에 감점 표현이 있습니다.", "B등급이 2개라 감점이 있습니다.", "감점 요인은 미인정 지각 2회입니다.", "최대 3권까지 읽으세요.", "3/4분기 탐구를 이어 가세요.", "1/2 확률", "독서 2/3권", "3/15 까지 내세요.", "3/15까지 내세요.", "1/2 크기로 줄이세요.",
    "5/6 단계를 견주세요.", "4/5 지점에서 쟀습니다.", "2-2학기에 감점 요인을 줄이세요.", "점수를 올리려면 독서 2~3권이 필요합니다.", "점수가 고르게 높습니다."]) {
    eq(dropPoints(t), t, t); eq(dropPoints(A + " " + t), A + " " + t, t);
  }
  eq([aiTask("+3 가산", "teacher", 2), aiTask("항목 4번", "parent", 3), aiTask("", "teacher", 1), aiTask("독서 2권 (+4점)", "parent", 1)], ["할 일 2", "할 일 3", "", "독서 2권"]);
  const rep = reportOf({}, { summary: "", itemAdvice: [], roadmap: [{ what: "가상 할 일" }, { what: "배점 40" }] }, "teacher").roadmap;
  eq(rep.kind === "new" && rep.tasks.map((x) => x.what), ["가상 할 일", "할 일 2"]);
});
