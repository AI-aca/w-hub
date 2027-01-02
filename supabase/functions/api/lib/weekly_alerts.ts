// 과목 경보(순수 함수). 참고사이트 computeAlerts 와 같은 규칙 — 문서 47 대조표 4절.
// 줄(series) = 학생 × 과목. 주차마다 그 줄의 값을 모아 차례로 본다. 경보의 담당 강사 = 그 주 그 칸의 강사.
// 원본은 한 반 한 과목을 강사 2명이 나눠 맡으면 줄을 따로 봤다. W-HUB 는 대체 강사·강사 빈 칸이 있어도 연속을 놓치지 않도록 합친다(문서 47).
// 실전특강 다시 짜기(0038): 복습 테스트 = class.review_scores(과목마다 회 번호 차례), 시험 = 학기에 이은 모의고사(class.term_mocks) 회마다 환산(세 과목 공통 값).
//   두 경보는 주차가 아니라 회 차례로 보고, 경보 id 는 `학생_과목_t회`·`학생_과목_r회`(주간 기록 경보 `학생_과목_주` 와 겹치지 않게).
//   시험 경보는 학생이 듣는 과목마다 한 줄(과목 담당 선생님이 각각 챙김). 반 평균 = 그 회 같은 반(시험 날의 반) 학생의 환산 평균.
import { type Session, weeksOf } from "./weekly_eval.ts";
import { EV } from "./class_words.ts";
import { type ExamS, in200 } from "./exam_calc.ts";
import { fix1, R9, sign1 } from "./round1.ts";

export interface AlertCfg { drop: number; gap: number; rep: number; days: number }
export interface ACell { session_id: number; class_id: number; subject_id: number | null; staff_id: string | null }
export interface ARec { session_id: number; class_id: number; student_id: string; att: string | null; hw: string | null; nt: number | null; book?: boolean | null; beh?: number | null; act_g?: string | null; act?: number | null }
/** 복습 테스트 한 칸. date = 본 날(수업 칸이 있으면 그 날, 없으면 넣은 날) */
export interface AReview { student_id: string; subject_id: number; no: number; score: number | null; state: string; date: string; session_id?: number | null }
/** 시험 회마다 학생 값(100점 기준 = 환산 ÷ 그 회 만점 × 100, 만점 200 이면 ÷ 2)과 그 회 반. avg = 그 회 그 반 평균(100점) */
export interface AExam { rounds: { round: number; date: string }[]; of: (round: number, sid: string) => { v: number; cls: number | null } | null; avg: (round: number, cls: number | null) => number | null }
/** 시험 회차 계산 → 경보가 읽는 값. 반 = 점수 칸의 반, 반 평균 = 그 회 같은 반 학생 값 평균('빼기' 회 · 환산이 없는 학생은 없음) */
export function examIn(rounds: { round: number; date: string }[], statsOf: (no: number) => ExamS): AExam {
  const avgs = new Map<string, number | null>(), at100 = (S: ExamS, conv: number) => in200(S, conv) / 2;
  return {
    rounds: rounds.map((x) => ({ round: x.round, date: x.date })),
    of: (no, sid) => { const S = statsOf(no), o = S.by[sid]; return o && o.conv != null && !S.skip.has(sid) ? { v: at100(S, o.conv), cls: S.cls[sid] ?? null } : null; },
    avg: (no, cls) => {
      const key = `${no}|${cls}`;
      if (!avgs.has(key)) {
        const S = statsOf(no), v = Object.entries(S.by).filter(([sid, o]) => o.conv != null && !S.skip.has(sid) && (S.cls[sid] ?? null) === cls).map(([, o]) => at100(S, o.conv!));
        avgs.set(key, v.length ? v.reduce((x, y) => x + y, 0) / v.length : null);
      }
      return avgs.get(key)!;
    },
  };
}
export interface AFollow { student_id: string; subject_id: number | null; on_date: string; alert_key: string | null }
export interface AInput {
  cfg: AlertCfg; subjects: { id: number; name: string; category: string }[]; sessions: Session[]; cells: ACell[];
  students: { student_id: string; name: string; class_id: number | null; /** 과학 반이 다를 때만(0060) — 과학 과목의 경보는 이 반으로 */ sci_class_id?: number }[]; records: ARec[];
  reviews: AReview[]; exam: AExam; follows: AFollow[]; today: string; /** 발표를 0~5점으로 넣는 학기(그 칸만 넣은 줄도 기록 있는 줄 — 전에 든 A · B · C 와 같게) */ five?: boolean;
  /** 테스트 경보 이름(셈 방식 test_mode week = 수업마다 테스트 칸 — '테스트', 기본 '복습 테스트') */
  testWord?: string;
}
export interface Reason { t: "mock" | "test" | "hw" | "nt" | "att"; x: string }
export interface Alert {
  id: string; student_id: string; name: string; class_id: number; subject_id: number; staff_id: string | null; week: number; week_label: string;
  date: string; due: string; rs: Reason[]; st: "wait" | "over" | "done" | "late"; days: number | null; left: number | null; logs: AFollow[];
}

const addD = (s: string, k: number) => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + k)).toISOString().slice(0, 10); };
const dDiff = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);
const BADHW = (v: string) => v === "C" || v === "D", BADATT = (v: string) => v === "결석" || v === "지각";

/** 한 주의 값. atts = 그 주 수업마다의 출결(수업 차례 — 한 주에 같은 과목 수업이 둘이면 둘 다 센다. 원장님 결정 12-28) */
interface Entry { atts: string[]; hw?: string; nt?: number; date: string; staff: string | null }

export function computeAlerts(inp: AInput): Alert[] {
  const { cfg } = inp, R = cfg.rep;
  const { weeks, weekOf } = weeksOf(inp.sessions);
  const sess = new Map(inp.sessions.map((s) => [s.id, s]));
  const when = new Map(inp.sessions.map((s) => [s.id, s.on_date + s.start_t]));
  const cell = new Map(inp.cells.map((c) => [`${c.session_id}:${c.class_id}`, c]));
  const stu = new Map(inp.students.filter((s) => s.class_id != null).map((s) => [s.student_id, s]));
  const subj = new Map(inp.subjects.map((s) => [s.id, s]));
  const clsOf = (sid: string, sub: number): number => { const s = stu.get(sid)!; return (subj.get(sub)?.category === "과학" ? s.sci_class_id : undefined) ?? s.class_id!; };
  const ser = new Map<string, Map<number, Entry>>();
  const recs = inp.records.filter((r) => stu.has(r.student_id) && weekOf.has(r.session_id))
    .sort((a, b) => { const x = when.get(a.session_id)!, y = when.get(b.session_id)!; return x < y ? -1 : x > y ? 1 : 0; }); // "날짜시각"은 글자 차례 그대로(localeCompare 보다 훨씬 빠르고 차례 같음 — 기록 수천 줄)
  for (const r of recs) {
    const c = cell.get(`${r.session_id}:${r.class_id}`);
    if (!c || c.subject_id == null || !subj.has(c.subject_id)) continue;
    if ([r.att, r.hw, r.nt, r.book ? true : null, r.beh, r.act_g, inp.five ? r.act : null].every((v) => v == null)) continue; // 교재는 미지참(true)만 값
    const n = weekOf.get(r.session_id)!;
    const key = `${r.student_id}|${c.subject_id}`;
    const o = ser.get(key) ?? new Map<number, Entry>();
    ser.set(key, o);
    const e = o.get(n) ?? { atts: [], date: "", staff: null };
    o.set(n, e);
    e.date = sess.get(r.session_id)!.on_date;
    e.staff = c.staff_id ?? e.staff;
    e.atts.push(r.att ?? "");
    if (r.hw != null) e.hw = r.hw;
    if (r.nt != null) e.nt = r.nt;
  }
  const out: Alert[] = [];
  for (const [key, o] of ser) {
    const [sid, subStr] = key.split("|");
    const subId = Number(subStr), s = stu.get(sid)!, sb = subj.get(subId)!;
    const hws: string[] = [], nts: number[] = [], atts: string[] = [];
    for (const n of [...o.keys()].sort((a, b) => a - b)) {
      const e = o.get(n)!, rs: Reason[] = [];
      if (e.hw != null) {
        hws.push(e.hw);
        const t = hws.slice(-R);
        if (t.length === R && t.every(BADHW) && !(hws.length > R && BADHW(hws[hws.length - R - 1]))) rs.push({ t: "hw", x: `과제 ${t.join("·")} ${R}회 연속` });
      }
      nts.push(e.nt ?? 0);
      {
        const t = nts.slice(-R);
        if (t.length === R && t.every((v) => v > 0) && !(nts.length > R && nts[nts.length - R - 1] > 0)) rs.push({ t: "nt", x: `${sb.category === "수학" ? "오답" : "이론"}노트 미흡 ${R}회 연속` });
      }
      let bad = 0; // 수업마다 하나씩 본다. 한 주에 두 번 걸려도 이유는 한 줄(큰 횟수)
      for (const v of e.atts) {
        atts.push(v);
        if (!BADATT(v)) continue;
        const k = atts.slice(-3).filter(BADATT).length, k0 = atts.slice(-4, -1).filter(BADATT).length;
        if (k >= R && (k0 < R || bad)) bad = Math.max(bad, k);
      }
      if (bad) rs.push({ t: "att", x: `결석·지각 최근 3회 중 ${bad}회` });
      if (rs.length) {
        const w = weeks[n - 1];
        out.push({ id: `${sid}_${subId}_${n}`, student_id: sid, name: s.name, class_id: clsOf(sid, subId), subject_id: subId, staff_id: e.staff,
          week: n, week_label: w.label, date: e.date, due: addD(e.date, cfg.days), rs, st: "wait", days: null, left: null, logs: [] });
      }
    }
  }
  // 담당 강사: 그 날짜까지 그 반·그 과목 칸의 마지막 강사(없으면 첫 칸)
  const staffOf = (cls: number | null, sub: number, date: string): string | null => {
    const L = inp.cells.filter((c) => c.class_id === cls && c.subject_id === sub && c.staff_id != null && sess.has(c.session_id));
    const before = L.filter((c) => sess.get(c.session_id)!.on_date <= date);
    return (before.length ? before[before.length - 1] : L[0])?.staff_id ?? null;
  };
  const weekAt = (date: string): number => { let n = 0; for (const w of weeks) if (w.from <= date) n = w.no; return n; };
  const push = (sid: string, subId: number, tag: string, date: string, rs: Reason[], week0?: number) => {
    const s = stu.get(sid)!, n = week0 ?? weekAt(date);
    out.push({ id: `${sid}_${subId}_${tag}`, student_id: sid, name: s.name, class_id: clsOf(sid, subId), subject_id: subId, staff_id: staffOf(clsOf(sid, subId), subId, date),
      week: n, week_label: n ? weeks[n - 1].label : "", date, due: addD(date, cfg.days), rs, st: "wait", days: null, left: null, logs: [] });
  };
  // 복습 테스트: 학생 × 과목마다 회 번호 차례. 점수가 있는 '응시'만(빼기·미응시는 건너뜀)
  const rv = new Map<string, AReview[]>();
  for (const x of inp.reviews) if (stu.has(x.student_id) && subj.has(x.subject_id) && x.state === "응시" && x.score != null) {
    const k = `${x.student_id}|${x.subject_id}`;
    rv.set(k, [...(rv.get(k) ?? []), x]);
  }
  for (const [key, L] of rv) {
    const [sid, subStr] = key.split("|"), subId = Number(subStr), tests: number[] = [];
    for (const x of L.sort((a, b) => a.no - b.no)) {
      tests.push(x.score!);
      const t = tests.slice(-(R + 1));
      if (t.length === R + 1 && t.every((v, i) => i === 0 || R9(v) < R9(t[i - 1])) && R9(t[0] - t[R]) >= cfg.drop && !(tests.length > R + 1 && R9(tests[tests.length - R - 2]) > R9(t[0])))
        push(sid, subId, `t${x.no}`, x.date, [{ t: "test", x: `${inp.testWord ?? "복습 테스트"} ${R}회 연속 하락 (${t.join(" → ")})` }], x.session_id != null ? weekOf.get(x.session_id) : undefined);
    }
  }
  // 시험(모의): 학생마다 회 차례로 반 평균 대비 위치. 학생이 들은 과목(주간 기록 줄이 있는 과목)마다 같은 경보
  const subsOf = new Map<string, number[]>();
  for (const key of ser.keys()) { const [sid, sub] = key.split("|"); subsOf.set(sid, [...(subsOf.get(sid) ?? []), Number(sub)]); }
  const rounds = [...inp.exam.rounds].sort((a, b) => a.round - b.round);
  for (const s of stu.values()) {
    const subs = (subsOf.get(s.student_id) ?? []).sort((a, b) => a - b);
    if (!subs.length) continue;
    const mocks: { pos: number | null; gap: boolean }[] = [];
    for (const x of rounds) {
      const o = inp.exam.of(x.round, s.student_id);
      if (!o) continue;
      const av = inp.exam.avg(x.round, o.cls), pos = av == null ? null : o.v - av, prev = mocks[mocks.length - 1], rs: Reason[] = [];
      if (prev && prev.pos != null && pos != null && R9(prev.pos - pos) >= cfg.drop) rs.push({ t: "mock", x: `${EV} 반 평균 대비 ${sign1(prev.pos)} → ${sign1(pos)} (${fix1(prev.pos - pos)}점 하락)` });
      const gp = pos != null && R9(-pos) >= cfg.gap;
      if (gp && !(prev && prev.gap) && !rs.length) rs.push({ t: "mock", x: `${EV} 반 평균보다 −${fix1(-pos!)}` });
      mocks.push({ pos, gap: gp });
      if (rs.length) for (const sub of subs) push(s.student_id, sub, `r${x.round}`, x.date, rs.map((y) => ({ ...y })));
    }
  }
  for (const a of out) {
    const L = inp.follows.filter((f) => f.student_id === a.student_id && f.subject_id === a.subject_id && (f.alert_key === a.id || f.on_date >= a.date))
      .sort((x, y) => x.on_date.localeCompare(y.on_date));
    a.logs = L;
    if (L.length) { a.days = Math.max(0, dDiff(L[0].on_date, a.date)); a.st = L[0].on_date <= a.due ? "done" : "late"; }
    else { a.st = inp.today > a.due ? "over" : "wait"; a.left = dDiff(a.due, inp.today); }
  }
  const ko = new Intl.Collator("ko"); // localeCompare(…, "ko") 와 같은 차례 — 견줄 때마다 새로 만들지 않아 빠름(경보 수천 건)
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.class_id - b.class_id || ko.compare(a.name, b.name));
}

export const isOpen = (a: Alert) => a.st === "wait" || a.st === "over";
