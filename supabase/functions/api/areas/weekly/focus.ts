// 집중관리·과목 경보·조치(사후관리) 기록 (성적·주말반 권한). 규칙은 lib/weekly_focus.ts, lib/weekly_alerts.ts(참고사이트와 같음).
// 교사 = 시간표 상세 칸의 담당 강사, 담임 = 반 설정의 담임 강사. 조치 기록은 학생 × 과목(비면 담임) 단위.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { resendOf } from "../../lib/resend.ts";
import { ROLE_RANK } from "../../lib/perm.ts";
import { defineAction } from "../../lib/registry.ts";
import { refsOf, termOf, ymdDate } from "../../lib/scope.ts";
import { fail, numIn, numOpt, str, uuidIn } from "../../lib/util.ts";
import { type ACell, type AFollow, type ARec, computeAlerts } from "../../lib/weekly_alerts.ts";
import { type Session, weeksOf } from "../../lib/weekly_eval.ts";
import { cause, inWin, windowsOf } from "../../lib/weekly_focus.ts";
import { rules } from "./actions.ts";
import { evalData, mockWorld, type TermPre } from "./dashboard.ts";

export const KINDS = ["보충수업", "학생 상담", "학부모 상담", "과제 재제출", "기타"];
const todayKST = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

export async function sessionsOf(tx: Tx, termId: number): Promise<Session[]> {
  return await tx`select id::int as id, on_date::text as on_date, start_t, week_label, mock from class.sessions
                  where term_id = ${termId} and kind = 'class' order by on_date, start_t, id` as unknown as Session[]; // 시간표와 같은 순서(순서 없는 읽기로 시험이 흔들림)
}
/** 그 학기에 반·과목을 맡은 강사(시간표 상세 칸) */
export async function assignOf(tx: Tx, termId: number) {
  return await tx`select distinct c.class_id::int as class_id, c.subject_id::int as subject_id, c.staff_id
                  from class.session_cells c join class.sessions s on s.id = c.session_id
                  where s.term_id = ${termId} and s.kind = 'class' and c.subject_id is not null and c.staff_id is not null`;
}
/** 집중관리 차수(리포트 구간): k 를 주면 그 차수, 아니면 성적이 들어온 가장 최근 리포트(원본 latestK). 학생 한 명 화면 [실전특강] 탭도 이것을 쓴다.
 *  pre(첫 화면만): 같은 학기 자료를 이미 읽었으면 회차·기록을 다시 읽지 않는다(같은 표·같은 조건). */
export async function focusWin(tx: Tx, termId: number, k: unknown, pre?: TermPre) {
  const [term] = await tx`select ends_on::text as ends_on from class.terms where id = ${termId}`;
  const sessions = pre ? pre.sessions : await sessionsOf(tx, termId);
  const { weeks, weekOf } = weeksOf(sessions);
  const wins = windowsOf(weeks, term?.ends_on ?? null);
  const ids = pre ? pre.records.map((x) => x.session_id as number)
    : (await tx`select distinct r.session_id::int as id from class.records r join class.sessions s on s.id = r.session_id where s.term_id = ${termId}`).map((x) => x.id as number);
  const used = new Set(ids.map((id) => weekOf.get(id)));
  let w = wins.find((x) => x.k === Number(k));
  if (!w) w = [...wins].reverse().find((x) => used.has(x.upto)) ?? wins[0];
  return { wins, w };
}
/** 집중관리 = 그 반에서 최종 점수가 가장 낮은 5명(평가가 있는 학생 중) */
export const focusTop = <T extends { final: number | null }>(list: T[]): T[] => [...list].sort((a, b) => a.final! - b.final!).slice(0, 5);

export async function followsOf(tx: Tx, termId: number) {
  return await tx`select f.id::int as id, f.student_id, f.class_id::int as class_id, f.subject_id::int as subject_id, f.staff_id,
                         coalesce(st.name, '') as staff_name, f.on_date::text as on_date, f.kind, f.body, f.alert_key, f.created_by
                  from class.followups f left join org.staff st on st.id = f.staff_id where f.term_id = ${termId} order by f.on_date, f.id`;
}
export async function meStaff(tx: Tx, ws: string, email: string) {
  const [s] = await tx`select id from org.staff where workspace_id = ${ws} and email = ${email} limit 1`;
  return (s?.id as string | undefined) ?? null;
}
/** '내 담당만' 보는 강사: 로그인한 계정이 강사로 연결되어 있고 그 학기에 맡은 칸이 있으면 그 강사 id, 아니면 null(= 전체).
 *  화면 과목 경보 왼쪽 메뉴 숫자(web class/alerts.ts mine)와 같은 규칙. 첫 화면(areas/core/home.ts)도 이것을 쓴다. */
export const mineOf = (assign: readonly Record<string, unknown>[], me: string | null): string | null =>
  me && assign.some((x) => x.staff_id === me) ? me : null;

/** 집중관리 계산(focusData 화면과 첫 화면이 같이 쓴다): 차수 구간·반마다 최종 하위 5명·맡은 반·과목마다 과목 하위 3명·그 구간 조치 기록.
 *  pre 는 첫 화면만 넘긴다(dashboard.ts termPre — 반마다 같은 표를 다시 읽지 않게, 계산은 같음). */
export async function focusCalc(tx: Tx, t: { id: number; course_id: number }, k: unknown, pre?: TermPre) {
  const { wins, w } = await focusWin(tx, t.id, k, pre);
  const assign = await assignOf(tx, t.id);
  const classes = await tx`select id::int as id, name, homeroom_staff_id from class.classes where course_id = ${t.course_id} and active order by sort, id`;
  const world = await mockWorld(tx, t); // 반마다 같은 학기 계산을 다시 하지 않게 한 번만(결과 같음)
  const out = [];
  for (const c of classes) {
    const d = await evalData(tx, t.id, t.course_id, c.id as number, w.upto, world, pre);
    const focus = focusTop(d.list)
      .map((r) => {
        const h1 = r.h1; // 1지망 판단 칸(원본 r.h1)
        return { student_id: r.student_id, name: r.name, score: r.final, avg: d.st.final, weak: r.weak, weakScore: r.weak != null ? r.sub[r.weak] : null,
          hope1: r.hope1, h1pv: h1?.pv ?? null, h1m: h1?.m ?? null, h1part: h1?.part ?? null };
      });
    const subjects = assign.filter((a) => a.class_id === c.id).map((a) => ({
      subject_id: a.subject_id as number, staff_id: a.staff_id as string,
      items: d.list.filter((r) => r.sub[a.subject_id] != null).sort((x, y) => x.sub[a.subject_id] - y.sub[a.subject_id]).slice(0, 3)
        .map((r) => ({ student_id: r.student_id, name: r.name, score: r.sub[a.subject_id], avg: d.st.sub[a.subject_id] ?? null, cause: cause(r.comp[a.subject_id]) })),
    }));
    out.push({ id: c.id, name: c.name, homeroom_staff_id: c.homeroom_staff_id, n: d.list.length, focus, subjects });
  }
  const follows = (await followsOf(tx, t.id)).filter((f) => inWin(f.on_date as string, w!));
  return { wins, w, assign, classes: out, follows };
}

/** 과목 경보 계산(alertsTerm 화면과 첫 화면이 같이 쓴다): 학기 전체 경보(상태 포함)·경보 기준·회차 칸.
 *  pre 는 첫 화면만 넘긴다(기준·과목·회차·기록·만점을 다시 읽지 않음, 같은 표·같은 조건). */
export async function alertsCalc(tx: Tx, t: { id: number; course_id: number }, pre?: TermPre) {
  const r = pre ? pre.r : await rules(tx, t.course_id);
  const a0 = (r.alert ?? {}) as Record<string, number>;
  const cfg = { drop: Number(a0.drop ?? 15), gap: Number(a0.gap ?? 20), rep: Number(a0.rep ?? 2), days: Number(a0.days ?? 7) };
  const subjects = pre ? pre.subjects : await tx`select id::int as id, name, category from class.subjects where course_id = ${t.course_id}`;
  const sessions = pre ? pre.sessions : await sessionsOf(tx, t.id);
  const cells = await tx`select c.session_id::int as session_id, c.class_id::int as class_id, c.subject_id::int as subject_id, c.staff_id
                         from class.session_cells c join class.sessions s on s.id = c.session_id where s.term_id = ${t.id} and s.kind = 'class'
                         order by c.session_id, c.class_id, c.subject_id, c.staff_id`; // 늘 같은 순서(순서 없는 읽기로 같은 학기 두 번 계산이 줄 순서만 달라 시험이 흔들림)
  const students = await tx`select e.student_id, s.name, e.class_id::int as class_id from class.enrollments e join people.students s on s.id = e.student_id
                            where e.course_id = ${t.course_id} and e.status = 'active'`;
  const records = pre ? pre.records : await tx`select r.session_id::int as session_id, r.class_id::int as class_id, r.student_id, r.att, r.hw, r.nt, r.test::float as test,
                                  r.mock::float as mock, r.book, r.beh, r.act
                           from class.records r join class.sessions s on s.id = r.session_id where s.term_id = ${t.id}`;
  const maxes = pre ? pre.maxes : await tx`select m.session_id::int as session_id, m.subject_id::int as subject_id, m.max_score::float as m from class.mock_max m
                         join class.sessions s on s.id = m.session_id where s.term_id = ${t.id}`;
  const mm = new Map(maxes.map((x) => [`${x.session_id}:${x.subject_id}`, x.m as number]));
  const def = (r.mock_default ?? {}) as Record<string, number>;
  const follows = await followsOf(tx, t.id);
  const today = todayKST();
  const alerts = computeAlerts({
    cfg, subjects: subjects as unknown as { id: number; name: string; category: string }[], sessions, cells: cells as unknown as ACell[],
    students: students as unknown as { student_id: string; name: string; class_id: number | null }[], records: records as unknown as ARec[],
    maxOf: (sid, sub) => mm.get(`${sid}:${sub}`) ?? (def[String(sub)] != null ? Number(def[String(sub)]) : null),
    follows: follows as unknown as AFollow[], today,
  });
  return { alerts, cfg, today, sessions, cells: cells as unknown as ACell[] };
}

export default [
  defineAction({
    name: "focusData", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const { wins, w, classes, follows } = await focusCalc(tx, t, numOpt(body.k, "차수", 0));
      return { ok: true, wins, k: w.k, win: w, classes, follows, me_staff: await meStaff(tx, ws, me.email), kinds: KINDS, today: todayKST() };
    },
  }),

  defineAction({
    name: "alertsTerm", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const calc = await alertsCalc(tx, t);
      const { cfg, today, sessions, cells } = calc;
      let alerts = calc.alerts;
      const qs = numOpt(body.session_id, "회차"), qc = numOpt(body.class_id, "반");
      if (qs != null) { // 성적 입력 화면: 그 칸(회차 × 반)의 이번 주 그 과목 경보만
        const c = cells.find((x) => x.session_id === qs && x.class_id === qc);
        const wk = weeksOf(sessions).weekOf.get(qs);
        alerts = c ? alerts.filter((a) => a.class_id === c.class_id && a.subject_id === c.subject_id && a.week === wk) : [];
      }
      return { ok: true, alerts, cfg, today, assign: await assignOf(tx, t.id), me_staff: await meStaff(tx, ws, me.email), kinds: KINDS };
    },
  }),

  defineAction({
    name: "followupSave", who: { area: "scores_weekly", need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const sid = uuidIn(body.student_id, "학생");
      const [e] = await tx`select class_id::int as class_id from class.enrollments where course_id = ${t.course_id} and student_id = ${sid}`;
      if (!e) fail("이 과정의 학생이 아닙니다.");
      const ref = await refsOf(tx, ws, t.course_id, { subject_id: body.subject_id, staff_id: body.staff_id });
      const on = ymdDate(body.on_date);
      const kind = str(body.kind, 10);
      if (!KINDS.includes(kind)) fail("조치 유형을 고르세요.");
      const text = str(body.body, 500);
      if (!text) fail("내용을 입력하세요.");
      const ak = str(body.alert_key ?? "", 120) || null;
      const rs = await resendOf(tx, ws, "followupSave", body.client_key, me.email); // 다시 보내기(항목 128): 같은 열쇠면 조치 기록을 또 남기지 않는다
      // 처음 것이 그사이 지워졌으면(#168 확인 검수 N4) 새로 만들고 keep 이 열쇠를 새 번호로 덮는다
      if (rs.had && (await tx`select 1 from class.followups where id = ${Number(rs.had)} and term_id = ${t.id}`).length) return { ok: true, id: Number(rs.had), again: true };
      const [row] = await tx`insert into class.followups (course_id, term_id, student_id, class_id, subject_id, staff_id, on_date, kind, body, alert_key, created_by)
                             values (${t.course_id}, ${t.id}, ${sid}, ${e.class_id}, ${ref.subject_id}, ${ref.staff_id}, ${on}, ${kind}, ${text}, ${ak}, ${me.email})
                             returning id::int as id`;
      await rs.keep(row.id as number);
      await log(tx, me.email, "조치 기록", { id: row.id, term: t.id, subject: ref.subject_id, kind, alert: ak }, ws, "scores_weekly");
      return { ok: true, id: row.id };
    },
  }),

  defineAction({
    name: "followupDelete", who: { area: "scores_weekly", need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      const id = numIn(body.id, "기록 번호");
      const [f] = await tx`select f.id, f.created_by from class.followups f join class.courses c on c.id = f.course_id where f.id = ${id} and c.workspace_id = ${ws}`;
      if (!f) fail("없는 기록입니다.", 404, "not_found");
      if (f.created_by !== me.email && ROLE_RANK[access!.role] < ROLE_RANK.admin) fail("직접 쓴 기록만 지울 수 있습니다.", 403, "forbidden");
      await tx`delete from class.followups where id = ${id}`;
      await log(tx, me.email, "조치 기록 지움", { id }, ws, "scores_weekly");
      return { ok: true };
    },
  }),
];
