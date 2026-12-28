// 실전특강 기록 넣기의 대조(읽기만): 엑셀 과목 종합점수 ↔ 서버가 지금 DB 로 셈한 과목 종합점수를 학생 × 과목으로 견준다. class_import.ts 의 check 가 부른다.
//   셈은 화면과 같은 서버 함수(termPre · evalOf)를 그대로 쓴다. 트랜잭션은 자료를 읽기 전에 읽기 전용으로 바꾸고 끝나면 되돌린다.
//   결과는 개수 · 반 · 과목 · 칸 이름뿐이다(학생 이름 · 점수 없음).
//   모의고사 점수는 이 도구가 넣지 않는다(모의고사 메뉴 것을 --record-mocks 로 잇기만). 그래서 두 가지로 견준다: '지금 그대로'(이은 시험의 점수까지) 와 '모의 몫만 엑셀 값으로 바꾼 것'.
import { evalOf, termPre } from "../../supabase/functions/api/areas/weekly/dashboard.ts";
import { type Comp, RULES_DEF } from "../../supabase/functions/api/lib/weekly_eval.ts";
import type { Tx } from "../../supabase/functions/api/lib/db.ts";
import { PARTS, type Total } from "./class_sheet.ts";
import { matchPlan } from "./jobs/class_import.ts";
import job from "./jobs/class_import.ts";
import type { ExtractResult } from "./lib.ts";
import { preview, readOnly, type Target } from "./run.ts";

/** 지금 쓰시는 사이트의 식(총괄 12-28). 새 사이트 기본 규칙(규칙 줄이 없을 때)과 견줄 때만 쓴다 */
const NOW_WAY = { weights: { mock: 50, test: 20, hw: 10, att: 5, book: 5, beh: 5, act: 5 }, note_penalty: 2, cat_weights: { 수학: 60, 과학: 40 } };
const W_KO: Record<string, string> = { mock: "모의", test: "테스트", hw: "과제", att: "출결", book: "교재", beh: "태도", act: "적극성" };
export function defaultRuleDiff(def: { weights: Record<string, number>; note_penalty: number; cat_weights: Record<string, number> } = RULES_DEF): string[] {
  const out: string[] = [], cmp = (ko: string, a: number, b: number) => { if (a !== b) out.push(`${ko}: 새 사이트 ${a} · 지금 사이트 ${b}`); };
  for (const [k, v] of Object.entries(NOW_WAY.weights)) cmp(W_KO[k], def.weights[k], v);
  cmp("노트 미흡 1회", def.note_penalty, NOW_WAY.note_penalty);
  for (const [k, v] of Object.entries(NOW_WAY.cat_weights)) cmp(`최종 ${k}`, def.cat_weights[k], v);
  return out;
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.005;
const bump = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };

export async function check(target: Target, data: ExtractResult, opts: Record<string, unknown>, totals: Total[], timeoutMin?: number) {
  const m = await preview({ ...job, plan: matchPlan }, target, data, opts, undefined, timeoutMin) as { term: number | null; course: number | null; who: { k: string; sid: string | null }[]; subjects: Record<string, number> };
  if (!m.term || !m.course) throw new Error("과정이나 기록 학기를 찾지 못했습니다.");
  const sid = new Map(m.who.map((w) => [w.k, w.sid]));
  return await readOnly(target, async (tx) => {
    const P = await termPre(tx as unknown as Tx, { id: m.term!, course_id: m.course! }), r = P.world.rules;
    const comp = new Map(evalOf(P, P.world.enr).rows.map((x) => [x.student_id, x.comp as Record<number, Comp>]));
    const [own] = await tx`select (select count(*)::int from class.rules where course_id = ${m.course}) as course, (select count(*)::int from class.term_rules where term_id = ${m.term}) as term`;
    const sum = Object.values(r.weights as Record<string, number>).reduce((a, b) => a + Number(b), 0) || 100;
    const part: Record<string, { 같음: number; 다름: number }> = Object.fromEntries(Object.keys(PARTS).map((p) => [p, { 같음: 0, 다름: 0 }]));
    const why: Record<string, number> = {}, by: Record<string, number> = {};
    let lines = 0, none = 0, same = 0, sameMock = 0;
    for (const t of totals) {
      const id = sid.get(t.p);
      if (!id) { none++; continue; }
      lines++;
      const c = comp.get(id)?.[m.subjects[t.subject]] as unknown as Record<string, number | null> | undefined;
      const diff = Object.entries(PARTS).filter(([p, f]) => { const ok = near(c?.[f.comp] ?? 0, t.parts[p]); part[p][ok ? "같음" : "다름"]++; return !ok; }).map(([p]) => p);
      if (near(c?.total ?? 0, t.total)) same++;
      const swapped = (c?.total ?? 0) + (t.parts["모의"] - (c?.mock ?? 0)) * Number((r.weights as Record<string, number>).mock) / sum;
      if (near(swapped, t.total)) sameMock++;
      else { bump(why, diff.filter((p) => p !== "모의").join(" · ") || "식"); bump(by, `${t.cls}반 ${t.subject}`); }
    }
    return {
      "과목 종합점수(학생 × 과목)": { 견준_줄: lines, 같음: same, 다름: lines - same, 못_이은_학생의_줄: none },
      "모의 몫만 엑셀 값으로 바꾸면": { 같음: sameMock, 다름: lines - sameMock, 다른_까닭: why, 다른_반_과목: by },
      "항목마다": part,
      "이은 모의고사": { 시험: P.world.rounds.length, 점수_있는_시험: P.world.rounds.filter((x) => x.has).length },
      "평가 규칙 줄": { 과정: own.course, 이_학기: own.term, 셈_방식: [r.mock_mode, r.act_mode, r.test_mode].join(" · ") },
      "새 사이트 기본 규칙 ↔ 지금 사이트 식": defaultRuleDiff().length ? defaultRuleDiff() : "같음",
    };
  }, timeoutMin);
}
