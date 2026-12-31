// 학생 리포트 자료(반 하나 — reportData): 학생마다 총평 · 숫자 칸 · 흐름 · 강점/보완 · 성적표 · 지원 가능 학교 · 과목별 성취 · 습관 · 실행 계획.
// 셈은 평가(dashboard.ts evalData)의 결과를 글과 표로 바꾸는 것뿐이다. 저장된 기간의 리포트(report.ts)와 고른 범위의 리포트(report_set.ts)가 같은 함수를 쓴다.
import type { Tx } from "./db.ts";
import { type Adm, recommend, schoolOf } from "./weekly_admit.ts";
import { type Win } from "./weekly_focus.ts";
import { actionPlan, chartNote, f1, FOLLOW_KINDS, fuSummary, hwLetter, mockTable, strengths, summaryText } from "./weekly_report.ts";
import { mean, pointsOf, testWord } from "./weekly_eval.ts";
import { skipNotes } from "./class_mock.ts";
import { badTook } from "./exam_calc.ts";
import { EV } from "./class_words.ts";
import { FULL, fullShort } from "./mock_full.ts";
import { namesIn, type TCell } from "./class_teacher.ts";
import type { EvalD, World, XRow } from "../areas/weekly/dashboard.ts";
import { sciMarkOf, stOf } from "./class_sci.ts";

/** 그 반 · 과목을 리포트 범위(from ~ to) 안에서 맡은 선생님 이름(처음 맡은 차례) — 범위 안에서 바뀌었으면 두 분, 범위 밖의 선생님은 붙지 않는다(lib/class_teacher.ts namesIn).
 *  termIds = 범위에 든 학기들(여러 학기면 앞 학기에만 있던 과목도 그 학기 선생님으로) */
export async function tchOf(tx: Tx, termIds: number[], classId: number, from: string, to: string, /** 과학 과목은 그 학생의 과학 반 선생님(0061). on = 반을 보는 날 */ sci?: { W: World; on: string }) {
  const W = sci?.W.sciIds.size ? sci.W : null, ids = W ? W.classes.map((k) => k.id as number) : [classId];
  const all = await tx`select c.class_id::int as class_id, c.subject_id::int as subject_id, f.name, s.on_date::text as on_date from class.session_cells c join class.sessions s on s.id = c.session_id
                     join org.staff f on f.id = c.staff_id where s.term_id = any(${termIds}::bigint[]) and s.kind = 'class' and c.class_id = any(${ids}::bigint[]) and c.subject_id is not null
                     order by s.on_date, s.start_t, s.id` as unknown as (TCell & { class_id: number })[];
  return (sub: number, sid?: string) => {
    const k = W?.sciIds.has(sub) && sid ? W.track.sciOn(sid, sci!.on) ?? classId : classId;
    return namesIn(all.filter((x) => x.class_id === k), sub, from, to).join(" · ") || "담당";
  };
}
/** 저장된 기간 하나의 범위: 앞 기간의 마지막 시험 다음 날 ~ 이 기간의 마지막 시험 날(첫 기간은 학기 처음부터) */
export function spanOf(wins: Win[], w: Win): [string, string] {
  const prev = wins.map((x) => x.upto).filter((d) => d < w.upto).sort().at(-1);
  return [prev ? new Date(Date.parse(`${prev}T00:00:00Z`) + 864e5).toISOString().slice(0, 10) : "0000-01-01", w.upto];
}

type Follow = { student_id: string; on_date: string; kind: string };
export interface RepIn {
  t: { id: number; course_id: number }; d: EvalD; W: World; /** 넣은 회차 번호 */ R: number[]; /** 글에 쓰는 회차(없으면 3k-2~3k) */ RR?: number[];
  k: number; pname?: string; saved: Map<string, string>; tch: (sub: number, sid?: string) => string; wins: Win[]; follows: Follow[];
  /** 고른 범위의 리포트일 때: 뺀 회(학생|회차) · 범위 날짜와 이름 · 학생마다 알림 줄 */
  range?: { from: string; to: string; label: string; skipped: Set<string>; notesOf: (r: XRow) => string[] };
}
/** 고른 범위 안의 조치 기록 한 줄(없으면 null) */
function fuRange(sid: string, g: { from: string; to: string; label: string }, follows: Follow[]): string | null {
  const L = follows.filter((f) => f.student_id === sid && f.on_date >= g.from && f.on_date <= g.to), n = (k: string) => L.filter((f) => f.kind === k).length;
  return L.length ? `이 기간(${g.label})에 학원에서 ${FOLLOW_KINDS.filter(n).map((k) => `${k} ${n(k)}회`).join(", ")}를 진행했습니다.` : null;
}

/** 환산 비율이 잘못된 회가 든 리포트에서, 리포트가 없는 학생의 까닭: ratio = 봤지만 환산이 없음 · absent = 하나도 안 봄. 그 밖(빼 둔 회 등)과 비율이 바른 리포트는 칸이 없다 */
export function noneOf(W: World, R: number[], sid: string, has: boolean): { none?: "ratio" | "absent" } {
  if (has || !badRounds(W, R).bad_rounds) return {};
  if (R.some((m) => badTook(W.statsOf(m), sid))) return { none: "ratio" };
  return R.some((m) => W.statsOf(m).skip.has(sid) || W.statsOf(m).by[sid]?.tot != null) ? {} : { none: "absent" };
}
/** 고른 회 가운데 환산 비율이 잘못된 시험 · 환산 만점이 200 이 아닌 시험(선생님 화면 위 알림, 종이에는 넣지 않음). 없으면 칸을 싣지 않는다 */
export function badRounds(W: World, R: number[], nameOf = (m: number) => `${m}회`): { bad_rounds?: { name: string; bad: string[] }[]; odd_rounds?: { name: string; full: number }[] } {
  const xs = W.rounds.filter((x) => x.bad && x.has && R.includes(x.round)).map((x) => ({ name: nameOf(x.round), bad: x.bad! }));
  const odd = W.rounds.filter((x) => x.full && x.has && R.includes(x.round)).map((x) => ({ name: nameOf(x.round), full: x.full! }));
  return { ...(xs.length ? { bad_rounds: xs } : {}), ...(odd.length ? { odd_rounds: odd } : {}) };
}
/** 회차 → 환산 만점(보통 200) */
export const fullIn = (W: World) => (m: number): number => W.rounds.find((x) => x.round === m)?.full ?? FULL;
/** 200 이 아닌 회가 든 그래프에만 싣는 칸: 회차 → 환산 만점 */
export function chartFull(W: World, rounds: number[]): { full?: Record<number, number> } {
  const xs = W.rounds.filter((x) => x.full && rounds.includes(x.round)).map((x) => [x.round, x.full!]);
  return xs.length ? { full: Object.fromEntries(xs) } : {};
}

export async function reportsOf(tx: Tx, ws: string, x: RepIn): Promise<Record<string, unknown>[]> {
  const { t, d, W, R, RR, k, pname, saved, tch, wins, follows } = x, a = R.length ? Math.min(...R) : 0, b = R.length ? Math.max(...R) : 0;
  const dateOf = (m: number) => W.rounds.find((y) => y.round === m)?.label ?? "";
  const anyWeek = d.rows.some((r) => !d.noWeek.has(r.student_id)); // 반에 주간 기록이 하나라도 있음(없으면 반 평균도 적지 않음)
  const tw = testWord(d.rules), byCount = d.rules.act_mode === "count", per = pointsOf(d.rules.points).act;
  // 빈 회(그래프 · 성적표 · 설명 글): 반이 본 회인데 이 학생 점수가 셈에 없는 회 = 결시, 그 회를 학생 상세에서 뺐으면 '뺌', 시험 날 휴회 중이었으면 '휴회'(평가 화면 학생 상세 회차 표와 같은 뜻)
  const roundOfMock = new Map(W.rounds.map((x) => [x.id, x.round]));
  const skipped = x.range?.skipped ?? new Set((await skipNotes(tx, ws, t.id, d.rows.map((r) => r.student_id))).map((z) => `${z.student_id}|${roundOfMock.get(z.mock_id)}`));
  const reports: Record<string, unknown>[] = [], full = fullIn(W);
  const badR = new Set(W.rounds.filter((x) => x.bad && x.has).map((x) => x.round)); // 환산 비율이 잘못된 회
  const tested = !x.range || d.rows.some((r) => r.trend.some((y) => R.includes(y.round))); // 반에서 누군가 본 모의고사가 들었는가
  for (const r of d.rows) {
    const st = { ...stOf(d, r.student_id), hw_scale: d.rules.hw_scale }; // 과학 과목의 반 평균은 이 학생의 과학 반 것(0061)
    const rs = r.trend.filter((x) => R.includes(x.round));
    // 기간 안에 본 회가 하나라도 있으면 리포트를 낸다(끝 회 결시도 — 총괄 결정 12-23 1). 숫자는 본 회만으로(평가 화면과 같은 셈)
    if (!rs.length && (tested || d.noWeek.has(r.student_id))) continue; // 모의고사를 넣지 않은 범위 리포트는 수업 기록이 있으면 낸다(넣은 모의고사를 하나도 안 본 학생은 전과 같이 내지 않음)
    const part = rs.filter((x) => x.part).map((x) => x.round); // 이 기간의 '일부 과목' 회차(검수 M-2)
    const pm = (f: "comp" | "math" | "sci") => mean(rs.map((x) => x[f]).filter((v): v is number => v != null));
    const pc = (f: "comp" | "math" | "sci") => mean(rs.map((x) => st.round[x.round] && st.round[x.round][f]).filter((v): v is number => v != null));
    const g1 = schoolOf(r.hope1), h1: Adm | null = g1 != null ? r.adm[g1] : null, rec = recommend(r.adm);
    const sw = strengths(r, st, d.subjects, undefined, tw, byCount, per, full);
    const auto = summaryText(r, st, r.adm, k, d.subjects, r.hope1, RR, pname, tw, byCount, full);
    const rounds: number[] = [];
    const isBad = (m: number) => badTook(W.statsOf(m), r.student_id); // 봤지만 환산 비율이 잘못돼 환산이 없는 회
    const drawn = (m: number) => !!st.round[m] || r.trend.some((x) => x.round === m);
    for (let m = 1; m <= b; m++) if (drawn(m) || badR.has(m)) rounds.push(m); // 비율 오류 회도 그래프에 자리를 두고 까닭을 적는다
    if (!rounds.some(drawn)) rounds.length = 0; // 그릴 값이 하나도 없음
    const gap = rounds.filter((m) => (st.round[m] || badR.has(m)) && !r.trend.some((x) => x.round === m))
      .map((m) => ({ round: m, date: dateOf(m), t: skipped.has(`${r.student_id}|${m}`) ? "뺌" : isBad(m) ? "비율 오류" : r.pause?.includes(m) ? "휴회" : "미응시" }));
    const gapR = gap.filter((g) => R.includes(g.round) && !isBad(g.round)), mineBad = R.filter(isBad); // 비율 오류 회는 성적표에 원점수 칸이 있다(환산 칸만 '비율 오류')
    const gapNote = gapR.length ? ` ${gapR.map((g) => `${g.round}회는 ${g.t}`).join(", ")}(점수 없음)이라 기간 평균은 본 회차만으로 냈습니다.` : "";
    const badNote = mineBad.length ? ` ${mineBad.map((m) => `${m}회`).join(", ")}는 환산 비율이 잘못돼(비율 오류) 환산 점수를 내지 않았고 기간 평균에서 뺐습니다.` : "";
    reports.push({
      student_id: r.student_id, name: r.name, ...sciMarkOf(d, r.student_id), rank: r.rank, n: d.list.length, hope1: r.hope1, hope2: r.hope2,
      summary: { text: saved.get(r.student_id) ?? auto, auto, saved: saved.has(r.student_id) },
      kpi: [
        { l: `${EV} 환산 총점 (${fullShort(rs.map((x) => x.round), full)})`, v: pm("comp"), c: pc("comp"), part }, { l: `${EV} 수학 (100)`, v: pm("math"), c: pc("math"), part },
        { l: `${EV} 과학 (100 환산)`, v: pm("sci"), c: pc("sci"), part }, { l: "최종 종합점수", v: r.nrec ? r.final : null, c: st.final }, // 기록 없음(nrec 0) = 빈 값(평가 화면 '기록 없음'과 같게)
      ],
      chart: {
        rounds, from: a, to: b, me: r.trend.filter((x) => rounds.includes(x.round)).map((x) => ({ round: x.round, comp: x.comp })),
        avg: rounds.filter((m) => st.round[m]).map((m) => ({ round: m, comp: st.round[m].comp })),
        cut: g1 != null ? rounds.filter((m) => d.cut[m] && d.cut[m][g1] != null).map((m) => ({ round: m, value: d.cut[m][g1] as number })) : [],
        // 빈 회가 있을 때만 싣는다(없는 학생의 응답은 고치기 전과 글자까지 같게 — class_golden)
        ...chartFull(W, rounds), ...(gap.length ? { gap: gap.map((g) => ({ round: g.round, t: g.t })) } : {}),
      },
      chartNote: chartNote(r, st, k, h1, r.hope1, RR) + gapNote + badNote,
      good: sw.good.map((x) => x.t), bad: sw.bad.map((x) => x.t),
      mock: mockTable(r, a, b, W.partSubjects, W.statsOf, dateOf, RR), ...(gapR.length ? { mockGap: gapR } : {}),
      adm: r.adm, rec: rec ? { gname: rec.gname, pv: rec.pv } : null, hopeG: [schoolOf(r.hope1), schoolOf(r.hope2)],
      bars: d.subjects.filter((s) => r.sub[s.id] != null).map((s) => ({ name: s.name, v: r.sub[s.id], avg: st.sub[s.id] ?? null })),
      habit: ((no, avg) => ({ // 주간 기록이 하나도 없는 학생은 모든 칸이 빈 값('기록 없음') — 0.0 · 0회로 적지 않는다
        att: no ? null : r.agg.att, attAvg: avg(st.att), hw: no ? null : r.agg.hw, hwAvg: avg(st.hw), hwL: hwLetter(r.agg.hw, st.hw_scale), act: no ? null : r.agg.act, actAvg: avg(st.act),
        test: no ? null : r.agg.test, testAvg: avg(st.test), ntM: no ? null : r.ntM, ntMAvg: avg(st.ntM), ntS: no ? null : r.ntS, ntSAvg: avg(st.ntS),
      }))(d.noWeek.has(r.student_id), (v: number | null) => anyWeek ? v : null),
      // 옮겨 온 횟수가 있는 과목만(출결 · 교재 · 태도 점수에 이미 더해져 있음 — 따로 밝힌다)
      ...((xs) => (xs.length ? { carried: xs } : {}))(d.subjects.flatMap((s) => { const c = r.comp[s.id]?.car; return c ? [{ name: s.name, ...c }] : []; })),
      care: x.range ? fuRange(r.student_id, x.range, follows) : fuSummary(r.student_id, k, wins, follows),
      ...(x.range ? { notes: x.range.notesOf(r) } : {}),
      // 주간 기록이 없어 최종 종합이 비면 '최종 종합 - 이상 유지'가 되므로 이 기간 모의고사 평균으로(11월 진단과 같은 꼴)
      plan: actionPlan(r, st, r.adm, d.subjects, r.hope1, (sub) => tch(sub, r.student_id), { tw, byCount, per, full, keep: r.final == null ? `${EV} 종합 ${f1(pm("comp"))}점 이상 유지` : undefined }),
    });
  }
  return reports;
}
