// 실전특강 기록 넣기의 대조(읽기만): 엑셀 과목 종합점수 ↔ 서버가 지금 DB 로 셈한 과목 종합점수를 학생 × 과목으로 견준다. class_import.ts 의 check 가 부른다.
//   셈은 화면과 같은 서버 함수(termPre · evalOf)를 그대로 쓴다. 트랜잭션은 자료를 읽기 전에 읽기 전용으로 바꾸고 끝나면 되돌린다.
//   결과는 개수 · 반 · 과목 · 칸 이름뿐이다(학생 이름 · 점수 없음).
//   모의고사 점수는 이 도구가 넣지 않는다(모의고사 메뉴 것을 --record-mocks 로 잇기만). 그래서 두 가지로 견준다: '지금 그대로'(이은 시험의 점수까지) 와 '모의 몫만 엑셀 값으로 바꾼 것'.
import { evalOf, termPre } from "../../supabase/functions/api/areas/weekly/dashboard.ts";
import { type Comp, RULES_DEF } from "../../supabase/functions/api/lib/weekly_eval.ts";
import type { Tx } from "../../supabase/functions/api/lib/db.ts";
import { PARTS, type Row, type Total } from "./class_sheet.ts";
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

/** 모의 점수만 바꿔 넣은 과목 종합점수. 서버 셈(weekly_eval.ts)처럼 값이 없는 항목(off)의 비율은 빼고 나눈다 — 과정 학생의 점수가 있는 시험이 아직 없으면 모의도 빠져 있으므로, 바꿔 넣을 때 그 비율을 되돌려 넣는다 */
export function mockSwap(c: Comp, mock: number, weights: Record<string, number>): number {
  const all = Object.entries(weights).reduce((a, [key, w]) => a + (c.off.includes(key) ? 0 : Number(w)), 0), w = Number(weights.mock), was = c.off.includes("mock") ? 0 : w;
  return Math.max(0, ((c.total + c.ded) * all - (c.mock ?? 0) * was + mock * w) / (all - was + w) - c.ded);
}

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
      const k = comp.get(id)?.[m.subjects[t.subject]], c = k as unknown as Record<string, number | null> | undefined;
      const diff = Object.entries(PARTS).filter(([p, f]) => { const ok = near(c?.[f.comp] ?? 0, t.parts[p]); part[p][ok ? "같음" : "다름"]++; return !ok; }).map(([p]) => p);
      if (near(c?.total ?? 0, t.total)) same++;
      const swapped = k ? mockSwap(k, t.parts["모의"], r.weights as Record<string, number>) : t.parts["모의"] * Number((r.weights as Record<string, number>).mock) / sum;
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

/** 주차마다 칸 수 대조(읽기만 · 수만): 엑셀 반 × 과목 탭의 채워진 칸 ↔ 사이트 같은 반 · 과목 · 주차의 기록. 엑셀 수는 '이은 학생 + 못 이은 학생'으로 나눠 적는다(못 이은 학생의 칸은 넣지 않으므로) */
export async function cells(target: Target, data: ExtractResult, opts: Record<string, unknown>, timeoutMin?: number) {
  const m = await preview({ ...job, plan: matchPlan }, target, data, opts, undefined, timeoutMin) as
    { term: number | null; who: { k: string; sid: string | null }[]; subjects: Record<string, number>; classes: Record<string, { id: number; name: string }> };
  if (!m.term) throw new Error("과정이나 기록 학기를 찾지 못했습니다.");
  const sid = new Map(m.who.map((w) => [w.k, w.sid])), rows = data.rows as Row[];
  return await readOnly(target, async (tx) => {
    const db = await tx`select c.class_id::int as cls, c.subject_id::int as sub, s.week_label as wk, count(distinct s.id)::int as ses, count(r.student_id)::int as n, count(r.hw)::int as hw, count(r.act_g)::int as act, count(r.att)::int as att
      from class.sessions s join class.session_cells c on c.session_id = s.id left join class.records r on r.session_id = s.id and r.class_id = c.class_id
      where s.term_id = ${m.term} and s.kind = 'class' group by 1, 2, 3`;
    const rev = await tx`select class_id::int as cls, subject_id::int as sub, no::int as no, count(*)::int as n from class.review_scores where term_id = ${m.term} group by 1, 2, 3`;
    const car = await tx`select e.class_id::int as cls, x.subject_id::int as sub, count(*)::int as n from class.carried_counts x join class.terms t on t.id = x.term_id join class.enrollments e on e.course_id = t.course_id and e.student_id = x.student_id where x.term_id = ${m.term} group by 1, 2`;
    const out: Record<string, Record<string, string>> = {}, odd: string[] = [];
    const of = (L: Row[], f: (r: Row) => boolean) => { const g = L.filter(f), a = g.filter((r) => sid.get(String(r.p))).length; return { a, b: g.length - a }; };
    const ko = (x: { a: number; b: number }) => `${x.a + x.b}${x.b ? `(못 이은 학생 ${x.b})` : ""}`;
    for (const tab of [...new Set(rows.filter((r) => ["rec", "rev", "cnt"].includes(r.t)).map((r) => `${r.cls}|${r.subject}`))]) {
      const [cls, subject] = tab.split("|"), k = m.classes[cls], sub = m.subjects[subject], name = `${cls}반(${k?.name ?? "정하지 못함"}) ${subject}`, line: Record<string, string> = {};
      const L = rows.filter((r) => r.cls === cls && r.subject === subject), R = L.filter((r) => r.t === "rec"), D = db.filter((x) => x.cls === k?.id && x.sub === sub);
      const no = (w: string) => Number(/\d+/.exec(w)?.[0] ?? 0);
      for (const w of [...new Set([...R.map((r) => `${r.week}주차`), ...D.map((x) => String(x.wk))])].sort((a, b) => no(a) - no(b) || a.localeCompare(b))) {
        const g = R.filter((r) => `${r.week}주차` === w), hw = of(g, (r) => r.hw != null), act = of(g, (r) => r.act != null), d = D.find((x) => x.wk === w);
        const ok = hw.a === (d?.hw ?? 0) && act.a === (d?.act ?? 0);
        line[w || "(주차 이름 없음)"] = `엑셀 과제 ${ko(hw)} · 적극성 ${ko(act)} | ${d ? `사이트 ${d.n}줄: 과제 ${d.hw} · 적극성 ${d.act} · 출결 ${d.att}${d.ses > 1 ? ` (수업 ${d.ses}번)` : ""}` : "사이트에 이 주차 수업이 없음"}${ok ? "" : " ← 다름"}`;
        if (!ok) odd.push(`${name} ${w}`);
      }
      for (const n of [1, 2]) { const x = of(L, (r) => r.t === "rev" && r.no === n), d = rev.find((y) => y.cls === k?.id && y.sub === sub && y.no === n)?.n ?? 0; line[`복습 ${n}`] = `엑셀 ${ko(x)} | 사이트 ${d}${x.a === d ? "" : " ← 다름"}`; if (x.a !== d) odd.push(`${name} 복습 ${n}`); }
      const x = of(L, (r) => r.t === "cnt"), d = car.find((y) => y.cls === k?.id && y.sub === sub)?.n ?? 0;
      line["날짜 없는 횟수(결석 · 지각 · 미지참 · 저해)가 있는 학생"] = `엑셀 ${ko(x)} | 사이트 ${d}${x.a === d ? "" : " ← 다름"}`; if (x.a !== d) odd.push(`${name} 날짜 없는 횟수`);
      out[name] = line;
    }
    return { "반 · 과목 · 주차마다": out, "수가 다른 곳": odd.length ? odd : "없음" };
  }, timeoutMin);
}
