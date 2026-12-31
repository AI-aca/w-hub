// 보낸 때의 리포트 종이(원장님 12-31 "보낸 때의 값을 남긴다 (지금 값도 함께 보임)", 0063 class.sends.paper): 담는 모양과 지금 것과의 비교. DB 는 areas/weekly/report_sent.ts.
//   담는 것 = 화면이 종이를 그릴 때 읽는 것 전부(web areas/class/report.ts sheet · report_paper.ts novSheet). 다시 세지 않고 그대로 그린다.
//   실행 계획은 손으로 적은 칸을 자동 문안 위에 덮은 결과로 담는다(화면 report_extra.ts planOf 와 같은 규칙).
import { classText } from "./class_sci.ts";
import { round1 } from "./round1.ts";

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
export interface PlanRow { line: number; title: string; academy: string; home: string; goal: string }
/** 종이 머리의 반 · 과정 · 학기. names = 과정의 반 이름(과학 반을 글로 적을 때) */
export interface At { class_id: number; cls: string; course: string; term: string; names: Record<string, string> }
export interface Copy { v: 1; class_id: number; /** 머리에 찍히는 반 글. 과학 반이 다르면 '수학 W1 · 과학 W2' 그대로(번호로 담으면 반 이름을 바꿀 때 종이도 바뀜) */ cls: string; course: string; term: string; d: J; r: J }

const planOf = (auto: J[], rows: PlanRow[]): J[] => {
  const out: J[] = auto.slice(0, 3).map((x) => ({ ...x }));
  for (const p of rows) {
    const i = p.line - 1, b = out[i] ?? { t: "", tag: "학원", a: "", h: "", goal: "" };
    out[i] = { ...b, t: p.title || b.t, a: p.academy || b.a, h: p.home || b.h, goal: p.goal || b.goal };
  }
  return out.filter(Boolean);
};
/** 반 자료(reportData 응답)에서 한 학생의 종이. 리포트가 없는 학생이면 null */
export function copyOf(D: J, sid: string, plans: PlanRow[], at: At): Copy | null {
  const r = (D.reports as J[] | undefined)?.find((x) => x.student_id === sid);
  if (!r) return null;
  const { summary, sci_class_id: sci, ...rest } = r, { names, ...head } = at, k = D.k as number;
  const d = { k, nov: !!D.nov, set: D.set ?? null, win: D.win ?? null, periods: ((D.periods ?? []) as J[]).filter((p) => p.no === k).map((p) => ({ no: p.no, name: p.name, rounds: p.rounds })),
    cut: D.cut ?? {}, act_mode: D.act_mode ?? null, test_mode: D.test_mode ?? null, names: D.names ?? null, title: D.title ?? null };
  return JSON.parse(JSON.stringify({ v: 1, ...head, cls: classText(head.cls, sci == null ? null : names[sci]), d, r: { ...rest, summary: { text: summary.text }, plan: planOf(r.plan ?? [], plans) } })) as Copy;
}
/** 종이에 찍히는 값만, 찍히는 자릿수로(점수 한 자리 · 성적표의 원점수와 상위 %는 두 자리까지) · 칸 차례와 상관없이 같은 글로 */
function printed(c: Copy): string {
  const flat = (v: unknown, raw: boolean): unknown => typeof v === "number" ? (raw ? Math.round(v * 100) / 100 : round1(v)) : Array.isArray(v) ? v.map((x) => flat(x, raw))
    : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => x != null).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, flat(x, raw || k === "mock")])) : v;
  // 리포트 번호(k · 기간의 no)는 찍히지 않는다 — 리포트를 합치면 번호만 바뀐다. 이름이 없는 기간만 'n차'로 찍힘. 모의고사만 넣은 종이에는 범위 글이 없다
  const { cut: _c, win: _w, k, periods, ...d } = c.d, p = (periods as J[])[0], name = p?.name ?? (d.nov ? "" : `${k}차`), { student_id: _s, rank: _r, n: _n, ...r } = c.r; // 커트라인 · 기준일은 다른 칸(판단 · 범위 글)으로 찍힌다. 석차 · 인원은 종이에 없다
  return JSON.stringify(flat({ cls: c.cls, course: c.course, term: c.d.set && !c.d.nov ? "" : c.term, d: { ...d, name, rounds: p?.rounds ?? [], set: d.set ? { label: d.nov ? "" : d.set.label } : null }, r }, false));
}
/** 보낸 때의 종이와 지금 종이에 다른 값이 하나라도 있는가. 지금 리포트가 없으면(시험을 삭제함 등) 다름 */
export const copyChanged = (was: Copy, now: Copy | null): boolean => !now || printed(was) !== printed(now);
