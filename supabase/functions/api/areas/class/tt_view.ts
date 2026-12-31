// 실전특강 시간표 읽기(화면 짜임 '실전특강' 9절 · 부록 A5): 간략·상세 모두 날짜별 수업(class.sessions)에서 나온다(간략을 따로 넣지 않음).
//   brief  = 요일·시간 × 반(과목·강사). week_id 가 있으면 그 주의 실제 수업(휴강 줄 포함), 없으면 학기 전체를 '같은 틀이 이어진 기간'마다 한 표.
//            기간 나누기: 주마다 수업 줄(요일·시작·끝·반·과목·강사) 묶음이 앞 기간 틀과 같으면 이어 붙인다. 휴강이 있는 주는 남은 수업이 앞 틀 안에 다 들어 있으면 같은 기간(머리에 휴강 n회).
//            todo = 그 주(없으면 오늘이 든 주) 할 일: 시험 날(시험 회차 날짜) · 휴강 · 과목은 있는데 강사가 빈 칸 수.
//   detail = 줄 = 수업 하나(날짜·요일·주차·시작·끝·휴강·사유·시험 날), 칸 = 반마다 과목·n차(그 반 그 과목 학기 몇 번째 수업)·강사. class_id·month(YYYY-MM)로 거름.
// 저장은 지금 동작 그대로(sessionCellSave · sessionSave · sessionsFromSlots).
import { defineAction } from "../../lib/registry.ts";
import { termOf } from "../../lib/scope.ts";
import { fail, numOpt, str } from "../../lib/util.ts";
import { ROLE_RANK } from "../../lib/perm.ts";
import { kstToday } from "../../lib/week_score.ts";
import { termWeeks, type Week } from "../weekly/week.ts";
import { inWeek, weekNext, weekNow } from "../../lib/week_days.ts";

const dowOf = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
interface S { id: number; on_date: string; start_t: string; end_t: string; kind: string; note: string; week_id: number | null; ver: number }
interface C { session_id: number; class_id: number; subject_id: number | null; staff_id: string | null }

export default [
  defineAction({
    name: "timetableView", who: { area: ["class", "scores_weekly"], need: "viewer" },
    run: async ({ tx, ws, body, access }) => {
      const t = await termOf(tx, ws, body.term_id);
      const view = str(body.view, 8);
      if (view !== "brief" && view !== "detail") fail("보기는 brief · detail 중 하나입니다.");
      const [classes, subjects, staff, sessions, cells, rounds, weeks] = await Promise.all([
        tx`select id::int as id, name from class.classes where course_id = ${t.course_id} and active order by sort, name, id`,
        tx`select id::int as id, name from class.subjects where course_id = ${t.course_id} order by sort, id`,
        tx`select id::text as id, name from org.staff where workspace_id = ${ws} order by active desc, name, id`,
        tx`select id::int as id, on_date::text as on_date, start_t, end_t, kind, note, week_id::int as week_id, ver::int as ver
           from class.sessions where term_id = ${t.id} order by on_date, start_t, id` as unknown as Promise<S[]>,
        tx`select c.session_id::int as session_id, c.class_id::int as class_id, c.subject_id::int as subject_id, c.staff_id::text as staff_id
           from class.session_cells c join class.sessions s on s.id = c.session_id where s.term_id = ${t.id} order by c.session_id, c.class_id` as unknown as Promise<C[]>,
        // 시험 표시 = 그 학기 모의고사(실전특강 시험 = 모의고사, 총괄 결정 12-19). 아직 점수가 없는 시험도 보인다(0061 term_mock_plan — termMockDays 와 같은 줄). 날 = 모의고사 날짜, 비면 학기 칸 날짜
        tx`select m.no::int as no, coalesce(a.date, m.on_date)::text as on_date from class.term_mock_plan m join assess.assessments a on a.id = m.assessment_id
           where m.term_id = ${t.id} and coalesce(a.date, m.on_date) is not null order by m.no`,
        termWeeks(tx, t.id),
      ]);
      const cellsBy = new Map<number, C[]>();
      for (const c of cells) cellsBy.set(c.session_id, [...(cellsBy.get(c.session_id) ?? []), c]);
      const weekBy = new Map<number, Week>(weeks.map((w) => [w.id, w]));
      const examOn = new Map(rounds.map((r) => [r.on_date as string, r.no as number]));

      if (view === "detail") {
        const cls = numOpt(body.class_id, "반");
        const month = body.month == null || body.month === "" ? null : str(body.month, 7);
        if (month != null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) fail("월은 YYYY-MM 입니다.");
        // n차 = 그 반 그 과목의 학기 몇 번째 수업(거르기 전 학기 전체로 센다)
        const cnt = new Map<string, number>(), nth = new Map<string, number>();
        for (const s of sessions) if (s.kind === "class") for (const c of cellsBy.get(s.id) ?? []) if (c.subject_id != null) {
          const k = `${c.class_id}|${c.subject_id}`, n = (cnt.get(k) ?? 0) + 1;
          cnt.set(k, n); nth.set(`${s.id}|${k}`, n);
        }
        const rows = sessions.filter((s) => !month || s.on_date.startsWith(month)).map((s) => ({
          session_id: s.id, on_date: s.on_date, dow: dowOf(s.on_date), week: s.week_id != null ? weekBy.get(s.week_id) ?? null : null,
          start_t: s.start_t, end_t: s.end_t, kind: s.kind === "holiday" ? "holiday" : "class", note: s.note, exam: examOn.has(s.on_date) ? { round_no: examOn.get(s.on_date)! } : null, ver: s.ver,
          cells: (cellsBy.get(s.id) ?? []).filter((c) => cls == null || c.class_id === cls)
            .map((c) => ({ class_id: c.class_id, subject_id: c.subject_id, nth: c.subject_id != null ? nth.get(`${s.id}|${c.class_id}|${c.subject_id}`) ?? null : null, staff_id: c.staff_id })),
        }));
        return { ok: true, view, classes: cls == null ? classes : classes.filter((k) => k.id === cls), rows, subjects, staff,
          can_edit: !!access && ROLE_RANK[access.role] >= ROLE_RANK.editor };
      }

      const subName = new Map(subjects.map((s) => [s.id as number, s.name as string])), staffName = new Map(staff.map((s) => [s.id as string, s.name as string]));
      type Row = { dow: number; start_t: string; end_t: string; cells: { class_id: number; subject: string | null; staff: string | null }[]; holiday?: string };
      const rowOf = (s: S): Row => ({ dow: dowOf(s.on_date), start_t: s.start_t, end_t: s.end_t,
        cells: classes.map((k) => { const c = (cellsBy.get(s.id) ?? []).find((x) => x.class_id === k.id);
          return { class_id: k.id as number, subject: c?.subject_id != null ? subName.get(c.subject_id) ?? null : null, staff: c?.staff_id ? staffName.get(c.staff_id) ?? null : null }; }) });
      const keyOf = (r: Row) => JSON.stringify([r.dow, r.start_t, r.end_t, r.cells]);
      const sortRows = (rs: Row[]) => rs.sort((a, b) => ((a.dow + 6) % 7) - ((b.dow + 6) % 7) || a.start_t.localeCompare(b.start_t)); // 월요일부터
      const today = kstToday();
      const nowWeek = weekNow(weeks, today) ?? weekNext(weeks, today) ?? null;
      const wid = numOpt(body.week_id, "주차");
      if (wid != null && !weekBy.has(wid)) fail("이 학기의 주차가 아닙니다.");
      const todoWeek = wid != null ? weekBy.get(wid)! : nowWeek;
      const inW = (w: Week | null) => (s: S) => !!w && s.week_id === w.id;
      const tw = sessions.filter(inW(todoWeek));
      const todo = {
        week: todoWeek,
        exams: rounds.filter((r) => todoWeek && inWeek(todoWeek, r.on_date)).map((r) => ({ round_no: r.no, on_date: r.on_date })),
        holidays: tw.filter((s) => s.kind === "holiday").map((s) => ({ on_date: s.on_date, note: s.note })),
        no_staff: tw.filter((s) => s.kind === "class").flatMap((s) => cellsBy.get(s.id) ?? []).filter((c) => c.subject_id != null && !c.staff_id).length,
      };
      let periods: { weeks: [number, number]; holidays: number; rows: Row[] }[];
      if (wid != null) {
        const w = weekBy.get(wid)!, ss = sessions.filter(inW(w));
        const rows = sortRows(ss.map((s) => s.kind === "holiday" ? { dow: dowOf(s.on_date), start_t: s.start_t, end_t: s.end_t, cells: [], holiday: s.note } : rowOf(s)));
        periods = [{ weeks: [w.no, w.no], holidays: ss.filter((s) => s.kind === "holiday").length, rows }];
      } else {
        periods = [];
        let cur: { weeks: [number, number]; holidays: number; rows: Row[]; keys: Set<string> } | null = null;
        for (const w of weeks) {
          const ss = sessions.filter(inW(w));
          if (!ss.length) continue;
          const rows = ss.filter((s) => s.kind === "class").map(rowOf), keys = new Set(rows.map(keyOf)), hol = ss.filter((s) => s.kind === "holiday").length;
          const sameSet = cur && keys.size === cur.keys.size && [...keys].every((k) => cur!.keys.has(k));
          const within = cur && hol > 0 && [...keys].every((k) => cur!.keys.has(k));
          if (cur && (sameSet || within)) { cur.weeks[1] = w.no; cur.holidays += hol; continue; }
          const uniq = [...new Map(rows.map((r) => [keyOf(r), r])).values()];
          cur = { weeks: [w.no, w.no], holidays: hol, rows: sortRows(uniq), keys };
          periods.push(cur);
        }
        periods = periods.map(({ weeks, holidays, rows }) => ({ weeks, holidays, rows }));
      }
      return { ok: true, view, classes, periods, todo, no_week: sessions.filter((s) => s.week_id == null).length };
    },
  }),
];
