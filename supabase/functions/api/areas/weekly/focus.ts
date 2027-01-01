// 집중관리·과목 경보·조치(사후관리) 기록 (성적·주말반 권한). 규칙은 lib/weekly_focus.ts, lib/weekly_alerts.ts(참고사이트와 같음).
// 교사 = 시간표 상세 칸의 담당 강사, 담임 = 반 설정의 담임 강사. 조치 기록은 학생 × 과목(비면 담임) 단위.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { resendOf } from "../../lib/resend.ts";
import { sentGone } from "../../lib/class_mine.ts";
import { ROLE_RANK } from "../../lib/perm.ts";
import { defineAction } from "../../lib/registry.ts";
import { refsOf, termOf, ymdDate } from "../../lib/scope.ts";
import { fail, numIn, numOpt, str, uuidIn, strIn } from "../../lib/util.ts";
import { type ACell, type AFollow, type ARec, type AReview, computeAlerts, examIn } from "../../lib/weekly_alerts.ts";
import { type Session, testWord, weeksOf } from "../../lib/weekly_eval.ts";
import { cause, inWin } from "../../lib/weekly_focus.ts";
import { focusPick, lowPick } from "../../lib/class_focus.ts";
import { classHomeCol, ready0057 } from "../../lib/class_term_home.ts";
import { sciMarkOf, sciSubjects, subListOf } from "../../lib/class_sci.ts";
import { type Assign, isNow, toNow } from "../../lib/class_teacher.ts";
import { latestWin, termPeriods } from "../../lib/report_periods.ts";
import { evalData, evalOf, termPre, type TermPre } from "./dashboard.ts";
import { kstToday as todayKST } from "../../lib/week_score.ts";

export const KINDS = ["보충수업", "학생 상담", "학부모 상담", "과제 재제출", "기타"];

export async function sessionsOf(tx: Tx, termId: number): Promise<Session[]> {
  return await tx`select id::int as id, on_date::text as on_date, start_t, week_label from class.sessions
                  where term_id = ${termId} and kind = 'class' order by on_date, start_t, id` as unknown as Session[]; // 시간표와 같은 순서(순서 없는 읽기로 시험이 흔들림)
}
/** 그 학기에 반·과목을 맡은 강사(시간표 상세 칸). 학기 도중 바뀐 앞 선생님도 now = false 로 들어 있다('내 담당' 계정인지 · 교사 고르기 목록은 학기 전체로 본다) */
export async function assignOf(tx: Tx, termId: number): Promise<Assign[]> {
  const rows = await tx`select c.class_id::int as class_id, c.subject_id::int as subject_id, c.staff_id, max(s.on_date)::text as last,
                    (max(max(s.on_date) filter (where s.on_date <= ${todayKST()}::date)) over (partition by c.class_id, c.subject_id))::text as held
                  from class.session_cells c join class.sessions s on s.id = c.session_id
                  where s.term_id = ${termId} and s.kind = 'class' and c.subject_id is not null and c.staff_id is not null
                  group by c.class_id, c.subject_id, c.staff_id order by 1, 2, 3`; // 차례를 못 박는다(없으면 같은 화면을 다시 열 때 과목 차례가 바뀔 수 있음)
  return rows.map((r) => ({ class_id: r.class_id, subject_id: r.subject_id, staff_id: r.staff_id, now: isNow(r.last, r.held) }));
}
/** 집중관리 차수(리포트 구간): k 를 주면 그 차수, 아니면 점수가 들어온 가장 최근 리포트(3k회 시험에 점수가 있는 차수, 원본 latestK).
 *  학생 한 명 화면 [실전특강] 탭도 이것을 쓴다. 차수 = 시험 회차(학기에 이은 모의고사 class.term_mocks) 3회씩. pre(첫 화면만): 이미 읽은 회차를 쓴다. */
export async function focusWin(tx: Tx, termId: number, k: unknown, pre?: TermPre) {
  const [term] = await tx`select ends_on::text as ends_on from class.terms where id = ${termId}`;
  const rounds = pre ? pre.world.rounds
    : (await tx`select m.no::int as round, coalesce(coalesce(a.date, m.on_date)::text, '') as date, m.assessment_id::int as assessment_id,
                       exists (select 1 from assess.attempts t join assess.item_scores sc on sc.attempt_id = t.id
                               where t.assessment_id = a.id and t.student_id is not null and sc.score is not null) as has
                from class.term_rounds m join assess.assessments a on a.id = m.assessment_id
                where m.term_id = ${termId} order by m.no`) as unknown as { round: number; date: string; has: boolean; assessment_id: number }[];
  // 리포트 기간 설정이 있으면 그 기간대로(11월 진단은 빼고), 없으면 3회씩 — windowsOf 그대로(lib/report_periods.ts)
  const { wins } = await termPeriods(tx, termId, rounds, term?.ends_on ?? null);
  return { wins, w: wins.find((x) => x.k === Number(k)) ?? latestWin(wins, rounds) };
}
/** 집중관리(관리 대상 '반 하위 5') = 그 반에서 최종 점수가 가장 낮은 5명(평가가 있는 학생 중). 반이 5명 이하이면 반 평균보다 낮은 학생만(lib/class_focus.ts, 원장님 12-22 18번) */
export const focusTop = <T extends { final: number | null }>(list: T[]): T[] => focusPick(list);

/** 같은 요청에서 이미 읽은 맡은 칸 · 조치 기록(focusLight · alertsCalc 가 다시 읽지 않게) */
export interface Got { assign?: Awaited<ReturnType<typeof assignOf>>; follows?: Awaited<ReturnType<typeof followsOf>> }
/** 학기의 조치 기록. created_by(쓴 사람 메일)는 본 사람(mail) 자기 기록에만 싣고 남의 것은 빈 글 — 화면이 자기 기록에만 [삭제]를 보이는 데 씀 */
export async function followsOf(tx: Tx, termId: number, mail = "") {
  return await tx`select f.id::int as id, f.student_id, f.class_id::int as class_id, f.subject_id::int as subject_id, f.staff_id,
                         coalesce(st.name, '') as staff_name, f.on_date::text as on_date, f.kind, f.body, f.alert_key, case when f.created_by = ${mail} then f.created_by else '' end as created_by
                  from class.followups f left join org.staff st on st.id = f.staff_id where f.term_id = ${termId} order by f.on_date, f.id`;
}
export async function meStaff(tx: Tx, ws: string, email: string) {
  const [s] = await tx`select id from org.staff where workspace_id = ${ws} and email = ${email} limit 1`;
  return (s?.id as string | undefined) ?? null;
}
/** '내 담당만' 보는 강사: 로그인한 계정이 강사로 연결되어 있고 그 학기에 맡은 칸이 있으면 그 강사 id, 아니면 null(= 전체).
 *  화면 과목 경보 왼쪽 메뉴 숫자(web class/alerts.ts mine)와 같은 규칙. 첫 화면(areas/core/home.ts)도 이것을 쓴다. */
export const mineOf = (assign: readonly { staff_id?: unknown }[], me: string | null): string | null =>
  me && assign.some((x) => x.staff_id === me) ? me : null;

/** 이 과정의 보이는 반과 그 학기 반 담임(0057, 없으면 과정의 반 담임) */
async function termClasses(tx: Tx, t: { id: number; course_id: number }) {
  const h57 = await ready0057(tx);
  return await tx`select k.id::int as id, k.name, ${classHomeCol(tx, h57, t.id)} as homeroom_staff_id from class.classes k where k.course_id = ${t.course_id} and k.active order by k.sort, k.id`;
}

/** 집중관리 계산(focusData 화면과 첫 화면이 같이 쓴다): 차수 구간·반마다 최종 하위 5명·맡은 반·과목마다 과목 하위 3명·그 구간 조치 기록.
 *  pre 는 첫 화면만 넘긴다(dashboard.ts termPre — 반마다 같은 표를 다시 읽지 않게, 계산은 같음). */
export async function focusCalc(tx: Tx, t: { id: number; course_id: number }, k: unknown, pre?: TermPre, mail = "") {
  // 서로 기대지 않는 읽기는 한꺼번에(같은 연결에 차례로 쌓임 — 결과 같음)
  const [{ wins, w }, assign, classes, P, follows0] = await Promise.all([
    focusWin(tx, t.id, k, pre), assignOf(tx, t.id),
    termClasses(tx, t),
    pre ?? termPre(tx, t), // 반마다 같은 학기 자료를 다시 읽지 않게 한 번만(결과 같음)
    followsOf(tx, t.id, mail),
  ]);
  const out = [];
  for (const c of classes) {
    const d = await evalData(tx, t.id, t.course_id, c.id as number, { upto: w.upto, pre: P });
    const focus = focusTop(d.list)
      .map((r) => {
        const h1 = r.h1; // 1지망 판단 칸(원본 r.h1)
        return { student_id: r.student_id, name: r.name, score: r.final, avg: d.st.final, weak: r.weak, weakScore: r.weak != null ? r.sub[r.weak] : null,
          hope1: r.hope1, h1pv: h1?.pv ?? null, h1m: h1?.m ?? null, h1part: h1?.part ?? null, ...sciMarkOf(d, r.student_id) };
      });
    const subjects = assign.filter((a) => a.class_id === c.id && a.now).map((a) => ({
      subject_id: a.subject_id as number, staff_id: a.staff_id as string,
      items: lowPick(subListOf(d, a.subject_id), (r) => r.sub[a.subject_id]) // 과학 과목은 이 반이 과학 반인 학생끼리(0060)
        .map((r) => ({ student_id: r.student_id, name: r.name, score: r.sub[a.subject_id], avg: d.st.sub[a.subject_id] ?? null, cause: cause(r.comp[a.subject_id], testWord(P.world.rules)) })),
    }));
    out.push({ id: c.id, name: c.name, homeroom_staff_id: c.homeroom_staff_id, n: d.list.length, focus, subjects });
  }
  const follows = follows0.filter((f) => inWin(f.on_date as string, w!));
  return { wins, w, assign, classes: out, follows };
}

/** 홈 숫자용 집중관리(가벼운 길 — 총괄 결정 12-20 홈 속도): focusCalc 와 같은 학생을 고르되, 반마다 evalData(지원 가능 판단 · 통계까지)를 돌리지 않고
 *  학기 평가(evalOf)를 한 번만 센 뒤 반으로 나눈다. 반 · 학생 차례를 evalData 와 같게 두어(반 → 이름 → 같은 이름 번호) 같은 점수일 때 고르는 학생도 같다.
 *  돌려주는 것은 홈이 쓰는 칸만(학생 id · 이름 · 과목 담당). 같은 결과인지는 class_screen_test 가 focusCalc 와 견준다.
 *  got: 같은 요청에서 이미 읽은 맡은 칸(assignOf) · 조치 기록(followsOf)을 넘기면 다시 읽지 않는다(홈 — 같은 거래 · 같은 질의라 값이 같다) */
export async function focusLight(tx: Tx, t: { id: number; course_id: number }, pre: TermPre, got: Got = {}) {
  const [{ w }, assign, classes, follows0] = await Promise.all([focusWin(tx, t.id, null, pre), got.assign ?? assignOf(tx, t.id),
    tx`select id::int as id, name from class.classes where course_id = ${t.course_id} and active order by sort, id`, got.follows ?? followsOf(tx, t.id)]);
  const W = pre.world, tr = W.track, today = todayKST();
  const on = w.upto && w.upto < today ? w.upto : today; // evalData(upto) 의 기준일과 같음
  const at = new Map(classes.map((c, i) => [c.id as number, i]));
  const pick = W.enr.map((e) => ({ e, c: tr.classOn(e.student_id as string, on) })).filter((x) => x.c != null && at.has(x.c))
    .sort((a, b) => at.get(a.c!)! - at.get(b.c!)! || String(a.e.name).localeCompare(String(b.e.name), "ko") || Number(a.e.name_no) - Number(b.e.name_no));
  const cOf = new Map(pick.map((x) => [x.e.student_id as string, x.c!]));
  const ev = evalOf(pre, pick.map((x) => x.e), w.upto);
  const out = classes.map((c) => {
    const list = ev.list.filter((r) => cOf.get(r.student_id) === c.id);
    return {
      id: c.id as number, name: c.name as string,
      focus: focusTop(list).map((r) => ({ student_id: r.student_id, name: r.name, ...tr.sciMark(r.student_id, on) })),
      subjects: assign.filter((a) => a.class_id === c.id && a.now).map((a) => ({
        subject_id: a.subject_id as number, staff_id: a.staff_id as string,
        items: lowPick(W.sciIds.has(a.subject_id) ? ev.list.filter((r) => tr.sciOn(r.student_id, on) === c.id) : list, (r) => r.sub[a.subject_id]).map((r) => ({ student_id: r.student_id, name: r.name })),
      })),
    };
  });
  return { w, classes: out, follows: follows0.filter((f) => inWin(f.on_date as string, w)) };
}

/** test_mode week 의 테스트 칸을 경보 차례 칸으로: 학생 × 과목마다 수업 날 · 시작 차례로 1, 2, … (점수가 있는 칸만 — 빈칸은 안 본 것) */
function weekTests(P: TermPre): AReview[] {
  const at = new Map(P.sessions.map((s) => [s.id, s]));
  const L = P.records.filter((x) => x.test != null && x.subject_id != null && at.has(x.session_id))
    .map((x) => ({ x, s: at.get(x.session_id)! }))
    .sort((a, b) => (a.s.on_date + a.s.start_t).localeCompare(b.s.on_date + b.s.start_t) || a.x.session_id - b.x.session_id);
  const n = new Map<string, number>();
  return L.map(({ x, s }) => {
    const k = `${x.student_id}|${x.subject_id}`, no = (n.get(k) ?? 0) + 1;
    n.set(k, no);
    return { student_id: x.student_id, subject_id: x.subject_id!, no, score: x.test, state: "응시", date: s.on_date, session_id: x.session_id };
  });
}

/** 과목 경보 계산(alertsTerm 화면과 첫 화면이 같이 쓴다): 학기 전체 경보(상태 포함)·경보 기준·회차 칸.
 *  pre 는 첫 화면만 넘긴다(기준·과목·회차·기록·만점을 다시 읽지 않음, 같은 표·같은 조건). got.follows 도 같음(focusLight 와 같은 뜻) */
export async function alertsCalc(tx: Tx, t: { id: number; course_id: number }, pre?: TermPre, got: Got = {}) {
  const P = pre ?? await termPre(tx, t);
  const r = P.r, W = P.world;
  const a0 = (r.alert ?? {}) as Record<string, number>;
  const cfg = { drop: Number(a0.drop ?? 15), gap: Number(a0.gap ?? 20), rep: Number(a0.rep ?? 2), days: Number(a0.days ?? 7) };
  const cells = P.cells as unknown as ACell[];
  // 학생의 반 = 지금 반(수강 중·휴회). 경보는 지금 반 담당이 챙긴다
  const now = todayKST(); // 과학 과목의 경보는 과학 반 담당이(0060)
  const students = W.enr.filter((e) => e.status !== "left").map((e) => ({ student_id: e.student_id as string, name: e.name as string, class_id: e.class_id as number | null, ...W.track.sciMark(e.student_id as string, now) }));
  // 테스트 경보 = 셈이 읽는 테스트: test_mode week 면 수업마다 테스트 칸(records.test — 학생 × 과목마다 수업 차례, 빈칸 = 안 봄),
  //   아니면 복습 테스트(review_scores 회 번호 차례)
  const byWeek = r.test_mode === "week";
  const reviews = byWeek ? weekTests(P) : P.reviews.map((x) => ({ ...x, date: (x.on_date ?? x.upd) as string })) as unknown as AReview[];
  const exam = examIn(W.rounds, W.statsOf); // 시험: 그 회 학생 값(100점) · 반 평균
  const follows = got.follows ?? await followsOf(tx, t.id), assign = got.assign ?? await assignOf(tx, t.id);
  const today = todayKST();
  const alerts = toNow(computeAlerts({
    cfg, subjects: P.subjects as unknown as { id: number; name: string; category: string }[], sessions: P.sessions, cells,
    students, records: P.records.filter((x) => !(x as { auto?: true }).auto) as unknown as ARec[], reviews, exam, follows: follows as unknown as AFollow[], today, five: r.act_mode === "grade", testWord: byWeek ? "테스트" : undefined,
  }), assign);
  return { alerts, assign, cfg, today, sessions: P.sessions, cells };
}

export default [
  defineAction({
    name: "focusData", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const { wins, w, classes, follows } = await focusCalc(tx, t, numOpt(body.k, "차수", 0), undefined, me.email);
      return { ok: true, wins, k: w.k, win: w, classes, follows, me_staff: await meStaff(tx, ws, me.email), kinds: KINDS, today: todayKST() };
    },
  }),

  defineAction({
    name: "alertsTerm", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const calc = await alertsCalc(tx, t, undefined, { follows: await followsOf(tx, t.id, me.email) }); // 경보마다 딸린 조치 기록(logs)에도 남의 메일이 없게
      const { cfg, today, sessions, cells } = calc;
      let alerts = calc.alerts;
      const qs = numOpt(body.session_id, "회차"), qc = numOpt(body.class_id, "반");
      if (qs != null) { // 성적 입력 화면: 그 칸(회차 × 반)의 이번 주 그 과목 경보만
        const c = cells.find((x) => x.session_id === qs && x.class_id === qc);
        const wk = weeksOf(sessions).weekOf.get(qs);
        alerts = c ? alerts.filter((a) => a.class_id === c.class_id && a.subject_id === c.subject_id && a.week === wk) : [];
      }
      return { ok: true, alerts, cfg, today, assign: calc.assign.map(({ class_id, subject_id, staff_id }) => ({ class_id, subject_id, staff_id })), me_staff: await meStaff(tx, ws, me.email), kinds: KINDS };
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
      // 과학 과목의 조치는 과학 반으로 남긴다(0060)
      if (ref.subject_id != null && (await sciSubjects(tx, t.course_id)).has(ref.subject_id as number)) e.class_id = (await tx`select coalesce(sci_class_id, class_id)::int as k from class.enrollments where course_id = ${t.course_id} and student_id = ${sid}`)[0].k;
      const kind = str(body.kind, 10);
      if (!KINDS.includes(kind)) fail("조치 유형을 고르세요.");
      const text = strIn(body.body, 500, "내용은");
      if (!text) fail("내용을 입력하세요.");
      const ak = str(body.alert_key ?? "", 120) || null;
      const rs = await resendOf(tx, ws, "followupSave", body.client_key, me.email, body.was_keys); // 다시 보내기(항목 128): 같은 열쇠면 조치 기록을 또 남기지 않는다. 답을 못 받고 값을 고쳐 보냈으면 앞서 들어간 기록을 고친다(기록은 고치는 길이 없어 다른 분이 고칠 수 없음)
      const [old] = rs.had ? await tx`select id from class.followups where id = ${Number(rs.had)} and term_id = ${t.id} and student_id = ${sid} for update` : [];
      if (old && !rs.fix) return { ok: true, id: Number(rs.had), again: true };
      if (!old && rs.had) sentGone(rs, (await tx`select 1 from class.followups where id = ${Number(rs.had)}`).length); // 지운 기록을 되살리지 않음
      const [row] = old ? await tx`update class.followups set class_id = ${e.class_id}, subject_id = ${ref.subject_id}, staff_id = ${ref.staff_id}, on_date = ${on}, kind = ${kind}, body = ${text}, alert_key = ${ak} where id = ${old.id} returning id::int as id`
        : await tx`insert into class.followups (course_id, term_id, student_id, class_id, subject_id, staff_id, on_date, kind, body, alert_key, created_by)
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
      if (f.created_by !== me.email && ROLE_RANK[access!.role] < ROLE_RANK.admin) fail("직접 쓴 기록만 삭제할 수 있습니다.", 403, "forbidden");
      await tx`delete from class.followups where id = ${id}`;
      await log(tx, me.email, "조치 기록 지움", { id }, ws, "scores_weekly");
      return { ok: true };
    },
  }),
];
