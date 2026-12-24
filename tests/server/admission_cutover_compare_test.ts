// 6-13 전환 준비 — 옛·새 진단지 나란히 대조(DB 없음, 실제 AI 안 부름).
//   지어낸 가상 생기부 몇 벌마다 옛 서버 사본의 계산(wadmission/record_original.js — v33 계산 부분을 그대로 떼어 온 것)과
//   W-HUB 계산(lib/admission_score·advice)을 칸마다 나란히 놓고, 진단지 3종(학부모용·선생님용·관리자용)에서는
//   W-HUB 서버가 보내는 값(lib/admission_report reportOf)이 '옛 계산 + 옛 화면'(wadmission/report_original.js viewResult)이 그린 글자에 그대로 있는지 센다.
//   AI 가 만드는 글 칸(요약·항목 조언·할 일 문장·마지막 점검·감점 주의)은 두 쪽에 같은 가상 문장을 넣으므로 비교하지 않고 '실서버 시험 때 확인'으로 둔다.
//   옛 서버의 조언 조립(값 묶기) 코드는 사본에 없어, 옛 쪽 조언은 옛 함수(adviceItemList·buildPlan·mergePlan·selectExamples)로 W-HUB 와 같은 모양으로 묶는다.
//   옛 쪽 점수는 옛 사본 자기 기준(목표 310·CUTOFFS)으로 계산한다. 등급 경계는 경계마다 바로 아래·경계·바로 위 점수와 -40~420점(0.5점씩)을 옛 bandFor ↔ 새 bandFor 로 견준다.
//   CUTOVER_TABLE=<파일> 을 주면 나란히 표(마크다운)를 그 파일에 쓴다. 차이는 '일부러 다른 곳(결정 번호)'과 '설명 안 되는 차이'로 나눈다.
import { deepStrictEqual, ok } from "node:assert";
import * as R0 from "./wadmission/record_original.js";
import * as O0 from "./wadmission/report_original.js";
import { makeExtract, rng } from "./wadmission/gen.ts";
import { bandFor, DEFAULT_SCORING, gateByStage, gateMessage, scoreByStage, type Stage } from "../../supabase/functions/api/lib/admission_score.ts";
import { adviceOf, advicePrep, FINAL_CHECKS_FILL, type Scores } from "../../supabase/functions/api/lib/admission_advice.ts";
import { MODES, reportOf } from "../../supabase/functions/api/lib/admission_report.ts";
// deno-lint-ignore no-explicit-any
const R: any = R0, O: any = O0;
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;

const SEEDS = [61301, 61302, 61303, 61304, 61305, 61306];
const POOL: Record<string, unknown[]> = { clubs: ["가상탐구반", "가상과학반 (2025.03)"], sci_research: ["가상 빛 실험 탐구"], books_mathsci: ["가상 수학책"] };
const js = (v: unknown) => JSON.stringify(v);
/** 일부러 다른 곳(결정 번호) — 값이 다를 때 이 목록에 있으면 '일부러', 없으면 '설명 안 됨' */
const ON_PURPOSE: Record<string, string> = {};

type Row = { c: string; field: string; old: string; neu: string; same: boolean; why?: string };

function aiFor(prep: ReturnType<typeof advicePrep>, r: () => number) {
  const s = (n: number) => Array.from({ length: n }, () => ["가상 활동", "꾸준히", "탐구 보고서", "(최대 +3점)", "(연결 항목 4·5번)"][Math.floor(r() * 5)]).join(" ");
  return {
    summary: s(6), itemAdvice: prep.items.map((i) => ({ no: i.no, advice: s(5) })),
    plan: prep.plan.tasks.map((t) => ({ id: t.id, what: s(3), how: s(4) })), finalChecks: [s(3)], penaltyWarnings: [],
  };
}

Deno.test("옛·새 진단지 나란히 대조(가상 생기부 6벌 × 계산 칸 + 진단지 3종)", async () => {
  const rows: Row[] = [];
  /** same 을 주면 글자 비교 대신 그 값(요약 줄: 옛·새 칸에 설명을 적는 줄) */
  const add = (c: string, field: string, old: unknown, neu: unknown, same?: boolean) => {
    const o = typeof old === "string" ? old : js(old), n = typeof neu === "string" ? neu : js(neu), eqv = same ?? o === n;
    rows.push({ c, field, old: o, neu: n, same: eqv, why: eqv ? undefined : ON_PURPOSE[field] });
  };
  for (const [k, seed] of SEEDS.entries()) {
    const r = rng(seed);
    const stage = (["A", "B", "C"] as Stage[])[k % 3];
    const ex = makeExtract(r, true);
    const c = `가상${k + 1}(${stage})`;
    // ── 계산 칸: 점수 ──
    // 옛 쪽은 옛 사본 자기 기준(목표·등급 기준 점수 기본값), 새 쪽은 W-HUB 처음 값 — 기준이 서로 달라지면 여기서 잡힌다
    const os = R.scoreByStage(ex, stage), ns = scoreByStage(ex, stage, DEFAULT_SCORING);
    for (const f of ["currentTotal", "bestCaseTotal", "targetScore", "gapToTarget", "bestCaseBand", "currentBand", "areaCurrent", "areaMax", "stageLabel"]) add(c, `점수 ${f}`, os[f], (ns as J)[f]);
    const oi = (os.items as J[]), ni = ns.items as J[];
    const cellDiff = ni.filter((x) => js(x) !== js(oi.find((y) => y.no === x.no))).map((x) => x.no);
    add(c, "30항목 칸(번호·제목·점수·배점·남은 점수·상태)", `${oi.length}칸`, `${ni.length}칸, 다른 칸 ${cellDiff.length ? cellDiff.join("·") : "없음"}`, cellDiff.length === 0 && oi.length === ni.length);
    // ── 계산 칸: 내신 관문 ──
    const og = R.gateByStage(ex, stage), ng = gateByStage(ex, stage);
    for (const f of ["status", "counted", "belowA", "reasons", "remainingTerms"]) add(c, `관문 ${f}`, og[f], (ng as J)[f]);
    add(c, "관문 문구", R.gateMessage(og.status), gateMessage(ng.status));
    // ── 계산 칸: 조언 항목·실행 계획 뼈대·합격 사례 칩(같은 무작위 씨앗) ──
    const nsc: Scores = { ...ns, gate: ng }, osc = { ...os, gate: og };
    const prep = advicePrep(nsc, stage, ex, POOL, rng(seed + 7));
    const oItems = R.adviceItemList(osc), oPlan = R.buildPlan(osc, stage), oSel = R.selectExamples(oItems.map((i: J) => i.no), POOL, ex, rng(seed + 7));
    add(c, "조언 항목(번호)", oItems.map((i: J) => i.no), prep.items.map((i) => i.no));
    add(c, "실행 계획 뼈대(할 일 번호·학기·항목·개수·방어)", oPlan.tasks, prep.plan.tasks);
    add(c, "실행 계획 남은 학기·부족 표시", [oPlan.terms, oPlan.short], [prep.plan.terms, prep.plan.short]);
    add(c, "합격 사례 칩(항목별)·사례 부족 분류", [oSel.byItem, oSel.shortage], [prep.sel.byItem, prep.sel.shortage]);
    // ── AI 글 칸: 두 쪽에 같은 가상 문장(비교 안 함) ──
    const ai = aiFor(prep, rng(seed + 11));
    const nAdv = adviceOf(prep, ai);
    const titles: Record<number, string> = {};
    for (const i of oi) titles[i.no] = i.title;
    const fc = [...ai.finalChecks]; for (const g of FINAL_CHECKS_FILL) if (fc.length < 3) fc.push(g);
    const oAdv = { summary: ai.summary, itemAdvice: oItems.map((i: J) => ({ no: i.no, title: i.title, advice: ai.itemAdvice.find((x) => x.no === i.no)?.advice ?? "", examples: oSel.byItem[i.no] || [] })),
      roadmap: R.mergePlan(oPlan, ai.plan, titles), finalChecks: fc, penaltyWarnings: [], exampleShortage: oSel.shortage, planShort: oPlan.short };
    // ── 진단지 3종: W-HUB 가 보내는 값이 옛 계산·옛 화면 글자에 있는지 ──
    for (const mode of MODES) {
      const h: string = await O.viewResultHtml({ student_id: "x", stage, scores_json: osc, advice_json: oAdv }, { name: "가상학생", school: "가상중학교", center_name: "송도" }, mode);
      const rep = reportOf(nsc, nAdv, mode);
      const want: string[] = [];
      const sc = rep.scores;
      want.push(String(sc.currentTotal), String(sc.bestCaseTotal), String(sc.targetScore));
      if (rep.gate?.sum) want.push(rep.gate.sum);
      if (rep.advice) for (const x of rep.advice.items) { want.push((x.no != null ? x.no + ". " : "") + x.title); for (const e of x.examples) want.push(e); if (x.right) want.push(x.right); }
      if (rep.items) for (const i of rep.items) want.push(mode === "teacher" ? (i.pct != null ? i.pct.toFixed(1) : i.status === "penalized" ? "감점 발생" : "감점 없음") : String(i.current));
      if (rep.roadmap.kind === "new") for (const t of rep.roadmap.tasks) want.push(t.what);
      const miss = want.filter((t) => !h.includes(O.esc(t)));
      add(c, `진단지 ${mode} — 새 서버 값(점수·관문·조언 제목·사례 칩·30항목·할 일)이 옛 화면에 있음`, `${want.length}개`, `${want.length - miss.length}개 있음${miss.length ? `, 없음: ${miss.slice(0, 3).join(" / ")}` : ""}`, miss.length === 0);
    }
    rows.push({ c, field: "AI 글 칸(요약·항목 조언 문장·할 일 문장·마지막 점검·감점 주의)", old: "실서버 시험 때 확인", neu: "실서버 시험 때 확인", same: true });
  }
  // ── 등급 경계: 옛 사본 기준(R.CUTOFFS·목표 310) vs W-HUB 처음 값. 경계마다 바로 아래·경계·바로 위 점수 하나씩(생기부 없이 점수만) ──
  add("기준", "목표 점수", 310, DEFAULT_SCORING.target);
  add("기준", "등급 경계 점수·이름", (R.CUTOFFS as J[]).map((x) => [x.min, x.label]), DEFAULT_SCORING.cutoffs.map((x) => [x.min, x.label]));
  const edges = [...new Set([...(R.CUTOFFS as J[]), ...DEFAULT_SCORING.cutoffs].map((x) => x.min as number).filter(Number.isFinite))].sort((a, b) => a - b);
  for (const b of edges) for (const [what, s] of [["바로 아래", b - 0.5], ["경계", b], ["바로 위", b + 0.5]] as [string, number][]) add(`경계 ${b}`, `${what} ${s}점 등급`, R.bandFor(s), bandFor(s, DEFAULT_SCORING.cutoffs));
  const sweep: number[] = [];
  for (let s = -40; s <= 420; s += 0.5) if (R.bandFor(s) !== bandFor(s, DEFAULT_SCORING.cutoffs)) sweep.push(s);
  add("경계 전체", "-40~420점(0.5점씩) 등급이 다른 점수", "옛 사본 기준", sweep.length ? sweep.slice(0, 10).join("·") : "없음", sweep.length === 0);
  const diff = rows.filter((x) => !x.same);
  const out = Deno.env.get("CUTOVER_TABLE");
  if (out) {
    const esc = (s: string) => s.replace(/\|/g, "\\|").slice(0, 160);
    const md = ["| 가상 생기부 | 칸 | 옛(사본 계산·화면) | 새(W-HUB 서버) | 결과 |", "|---|---|---|---|---|",
      ...rows.map((x) => `| ${x.c} | ${esc(x.field)} | ${esc(x.old)} | ${esc(x.neu)} | ${x.same ? "같음" : x.why ? `일부러 다름(${x.why})` : "**설명 안 되는 차이**"} |`)].join("\n");
    await Deno.writeTextFile(out, md + `\n\n칸 ${rows.length}개 · 같음 ${rows.length - diff.length} · 일부러 다름 ${diff.filter((x) => x.why).length} · 설명 안 되는 차이 ${diff.filter((x) => !x.why).length}\n`);
  }
  console.log(`나란히 대조: 칸 ${rows.length}개, 다름 ${diff.length}개`);
  for (const d of diff) console.log(`  다름 ${d.c} ${d.field}: 옛 ${d.old.slice(0, 120)} / 새 ${d.neu.slice(0, 120)}`);
  deepStrictEqual(diff.filter((x) => !x.why).map((x) => `${x.c} ${x.field}`), [], "설명 안 되는 차이 0");
  ok(rows.length > 0);
});
