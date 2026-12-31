// 학생 한 명 화면의 탭 조회 — [성적] studentScores · [실전특강] studentClass · [입시] studentAdmission. ([바뀐 내역]은 studentGet.history)
// 화면 일꾼용 목록: docs/학생화면_탭_조회.md
//
// 권한(두 겹):
//   ① 학생 화면 자체 = 학생 영역 열람 + 그 학생이 담당 센터(studentGet 과 같은 loadOne). 다른 센터 학생은 403, 없는 학생 404.
//   ② 묶음마다 그 영역 자기 화면과 같은 검사(lib/area_open.ts: 권한 단계 + 원장이 아니면 영역이 켜져 있어야 함).
//      통과 못 하면 그 묶음은 null(= '없음', 화면은 탭·칸을 숨김). 센터 범위가 있는 영역(내신·입시)은 그 영역 권한의 센터로 다시 거른다.
//   기록이 0건이면 null 이 아니라 빈 목록. 보관한 학생도 기록은 그대로 보인다(성적·기록은 보관해도 남음).
// 계산은 새로 하지 않는다 — 각 영역 화면이 쓰는 함수를 그대로 부른다(같은 학생·같은 시험은 어느 화면에서나 같은 값):
//   모의고사 mockScoresFor(= mockScoresOf) · 내신 naesinRowsOfStudent(naesinQuery 와 같은 칸, 계산은 화면의 naesin_calc)
//   실전특강 평가 evalData(= evalClass·리포트·집중관리) · 집중관리 focusWin·focusTop(= focusData) · 입시 admList·admEssayList·admIqList(학생 한 명 거르기)
import type { Tx } from "../../lib/db.ts";
import type { Run } from "../../lib/registry.ts";
import { defineAction } from "../../lib/registry.ts";
import { areaOpen } from "../../lib/area_open.ts";
import { inCenters } from "../../lib/perm.ts";
import { loadOne } from "../../lib/student_one.ts";
import { ADM_WS_SET, AREA as ADM_AREA, isForeign, trackOfWs } from "../../lib/admission_scope.ts";
import { str, uuidIn } from "../../lib/util.ts";
import { diagRowsOf } from "../../lib/diag_student.ts";
import { mockScoresFor } from "../mock/report.ts";
import { naesinRowsOfStudent } from "../naesin/results.ts";
import { evalData, termPre } from "../weekly/dashboard.ts";
import { focusTop, focusWin } from "../weekly/focus.ts";
import { courseWeeks, dayOf, kidsOf, rangeLabel, setsOf } from "../../lib/report_range.ts";
import { hiddenKs } from "../../lib/report_trash.ts";
import { dropTexts } from "../../lib/class_drop.ts";
import { quitTexts } from "../../lib/class_quit.ts";
import admStudents from "../admission/students.ts";
import admEssay from "../admission/essay.ts";
import admIq from "../admission/interview.ts";
import { classTextCol, ready0060 } from "../../lib/class_sci.ts";

type J = Record<string, unknown>;

async function student(r: Run): Promise<{ id: string; center_id: number | null }> {
  const s = await loadOne(r.tx, r.ws, str(r.body.id, 40), r.access!);
  return { id: String(s.id), center_id: (s.center_id ?? null) as number | null };
}

/** 입시 목록 동작을 그 학생 줄만 받도록 부른다(권한은 이미 확인한 입시 권한으로). 목록과 같은 코드·같은 조건 */
async function admRows(list: { name: string; run: (r: Run) => Promise<unknown> }[], name: string, r: Run, sid: string): Promise<{ rows: J[]; out: J }> {
  const a = list.find((x) => x.name === name)!;
  const out = await a.run({ ...r, body: { student_id: sid, include_done: true } }) as J;
  return { rows: (out.rows ?? []) as J[], out };
}

/** 그 과정에서 지금(한국 날짜) 걸친 학기, 없으면 가장 늦게 시작한 학기 */
const termPick = (tx: Tx) => tx`(select t.id from class.terms t where t.course_id = e.course_id
  order by ((now() at time zone 'Asia/Seoul')::date between coalesce(t.starts_on, '-infinity'::date) and coalesce(t.ends_on, 'infinity'::date)) desc,
           t.starts_on desc nulls last, t.sort desc, t.id desc limit 1)`;

export default [
  /** 여러 학생의 학부모 연락처(리포트 발송 기록 표). 읽기만. 학생 화면(studentGet)과 같은 규칙: 학생 영역 열람 + 담당 센터 — 담당 밖 · 없는 학생은 줄을 주지 않는다 */
  defineAction({
    name: "studentPhones", who: { area: "students", need: "viewer" },
    run: async ({ tx, ws, body, access }) => {
      const ids = (Array.isArray(body.ids) ? body.ids : []).slice(0, 2000).map((x) => uuidIn(x, "학생"));
      const rows = await tx`select id::text as id, center_id::int as center_id, coalesce(parent_phone, '') as parent_phone from people.students
                            where workspace_id = ${ws} and id = any(${ids}::uuid[]) order by id`;
      return { ok: true, rows: rows.filter((s) => inCenters(access!, s.center_id as number | null)).map((s) => ({ id: s.id, parent_phone: s.parent_phone })) };
    },
  }),

  /** [모의고사]·[내신]·[온라인 진단] 탭: 모의고사(시험마다 수학 계·과학 계·총점·환산·석차/응시자, 최근 30개) + 내신(줄마다 점수·성취도·석차 등급) + 이은 진단 응시 */
  defineAction({
    name: "studentScores", who: { area: "students", need: "viewer" },
    run: async (r) => {
      const sid = (await student(r)).id;
      const ma = await areaOpen(r.tx, r.me, r.ws, "scores_mock");
      const na = await areaOpen(r.tx, r.me, r.ws, "scores_naesin");
      const da = await areaOpen(r.tx, r.me, r.ws, "scores_diag");
      return {
        ok: true, student_id: sid,
        mock: ma ? await mockScoresFor(r.tx, r.ws, [sid]) : null,
        naesin: na ? { rows: await naesinRowsOfStudent(r.tx, r.ws, na, sid) } : null,
        diag: da ? { rows: await diagRowsOf(r.tx, r.ws, sid) } : null,
      };
    },
  }),

  /** [실전특강] 탭: 듣는(들었던) 과정·반 + 지금 수강 반의 평가 요약·집중관리 여부·저장된 리포트.
   *  영역마다 그 화면이 보여 주는 것만(검수 R8kP 높음-2):
   *    수업 화면(수업 열람) = 수강 줄 전부(빠짐·닫은 과정 포함, rosterList 와 같이 과정·반·상태. 1·2지망 없음)
   *    성적·주말반 화면(성적·주말반 열람) = 반에 수강 중인 줄만(evalClass·reportData 가 보는 학생) + 그 줄의 1·2지망·평가·집중관리·리포트
   *    둘 다 있으면 합친 것. 둘 다 없으면 courses = null */
  defineAction({
    name: "studentClass", who: { area: "students", need: "viewer" },
    run: async (r) => {
      const { tx, ws, me } = r;
      const sid = (await student(r)).id;
      const seeClass = !!(await areaOpen(tx, me, ws, "class"));
      const seeEval = !!(await areaOpen(tx, me, ws, "scores_weekly"));
      if (!seeClass && !seeEval) return { ok: true, student_id: sid, courses: null, see_eval: false };
      const rows = await tx`
        select e.course_id::int as course_id, c.name as course, c.active as course_active, e.class_id::int as class_id, ${classTextCol(tx, await ready0060(tx))} as class_name,
               e.status, e.hope1, e.hope2, ${termPick(tx)}::int as term_id
        from class.enrollments e join class.courses c on c.id = e.course_id and c.workspace_id = ${ws} left join class.classes k on k.id = e.class_id
        where e.student_id = ${sid}
        order by (e.status = 'active' and c.active) desc, c.sort, c.name`;
      const courses: J[] = [];
      for (const e of rows) {
        const evalRow = seeEval && e.status !== "left" && e.class_id != null; // 성적·주말반 화면에 이 학생이 보이는 줄(휴회 학생도 명단·평가에 남음 — 짜임 5절 D9)
        if (!seeClass && !evalRow) continue;
        const term = e.term_id as number | null;
        const [t] = term ? await tx`select name from class.terms where id = ${term}` : [];
        const now = e.status !== "left" && e.course_active === true;
        const c: J = { course_id: e.course_id, course: e.course, course_active: e.course_active, class_id: e.class_id, class_name: e.class_name,
          status: e.status, now, term_id: term, term: t?.name ?? "", weekly: null };
        const gone = e.class_id == null && e.status !== "left" ? (await dropTexts(tx, e.course_id as number, sid)).get(sid) : undefined;
        const quit = e.status === "left" ? (await quitTexts(tx, e.course_id as number, sid)).get(sid) : undefined;
        if (quit) c.left_text = quit.text; // "그만둠 (12월 30일까지 수강)"
        if (gone) c.dropped = gone.text; // 새 학기에서 빠진 학생: "2차에서 빠짐 (1차까지 수강)"
        if (evalRow) {
          c.hope1 = e.hope1 ?? ""; c.hope2 = e.hope2 ?? "";
          const reports = await tx`select r.term_id::int as term_id, t.name as term, r.k, r.updated_at from class.reports r join class.terms t on t.id = r.term_id
                                   where r.student_id = ${sid} and t.course_id = ${e.course_id} order by t.starts_on desc nulls last, t.id desc, r.k`;
          let ev: J | null = null, focus: J | null = null, report_ks: J[] = [];
          // 평가는 쓰는 과정의 학기가 있을 때(evalClass 와 같이 그 반 수강 중 학생 기준 계산)
          if (now && term) {
            const pre = await termPre(tx, { id: term, course_id: e.course_id as number });
            const d = await evalData(tx, term, e.course_id as number, e.class_id as number, { pre });
            const me1 = d.rows.find((x) => x.student_id === sid);
            if (me1 && me1.final != null && me1.nrec > 0) { // 기록 없음(nrec 0)은 평가 없음으로(석차 · 반 통계에서 빠짐) · mock_n = 이 학생이 본 회 수(평가 화면의 학생 줄과 같음)
              ev = { final: me1.final, rank: me1.rank, n: d.st.n, avg: d.st.final, math: me1.math, sci: me1.sci, mock_recent: me1.mockRecent, mock_n: me1.trend.length,
                weak: me1.weak, weak_name: me1.weak != null ? (d.subjects.find((x) => x.id === me1.weak)?.name ?? "") : "" };
            }
            const { w } = await focusWin(tx, term, undefined, pre);
            // 집중관리 차수(그 날짜까지)를 집중관리 화면과 같은 반으로 계산(반 = 차수 끝 날의 반)
            const d2 = await evalData(tx, term, e.course_id as number, e.class_id as number, { upto: w.upto, pre });
            focus = { k: w.k, label: w.label, in_focus: focusTop(d2.list).some((x) => x.student_id === sid) };
            }
          // 이 학생이 든 리포트(과정의 모든 학기 · 나중에 만든 것 먼저)와 그때의 반
          const terms = await courseWeeks(tx, e.course_id as number), kidsAt = await kidsOf(tx, e.course_id as number), sets = await setsOf(tx, terms.map((x) => x.id), false, terms);
          const nameOf = new Map(sets.map((s) => [`${s.term_id}|${s.no}`, s.name]));
          const hid = new Set((await hiddenKs(tx, terms.map((x) => x.id))).map((h) => `${h.term_id}|${h.k}`)), shown = reports.filter((r) => !hid.has(`${r.term_id}|${r.k}`)); // 삭제한(감춘) 리포트의 총평은 빼고
          for (const r of shown) r.name = nameOf.get(`${r.term_id}|${r.k}`) ?? (Number(r.k) ? `${r.k}차` : "11월 진단");
          report_ks = sets.flatMap((s) => { const cls = kidsAt.of(s, dayOf(s, terms.find((x) => x.id === s.term_id)!)).find((x) => x.sid === sid)?.cls ?? null;
            return cls != null ? [{ term_id: s.term_id, class_id: cls, k: s.no, label: `${s.name} · ${s.mocks_only ? "모의고사만" : rangeLabel(terms, s)}` }] : []; });
          report_ks = report_ks.map((x) => report_ks.some((y) => y !== x && y.label === x.label) ? { ...x, label: `${terms.find((t) => t.id === x.term_id)?.name ?? ""} · ${x.label}` } : x); // 두 학기에 이름 · 주가 같은 리포트가 있으면 학기 이름을 앞에
          c.weekly = { eval: ev, focus, report_ks, reports: shown };
        }
        courses.push(c);
      }
      return { ok: true, student_id: sid, courses, see_eval: seeEval };
    },
  }),

  /** [입시] 탭: 입시 등록 줄(입시 학년도 — 작업공간 A 영재학교·과학고, B 외고·국제고)마다 합격 단계·지원학교·최근 진단·자소서·예상질문 요약 */
  defineAction({
    name: "studentAdmission", who: { area: "students", need: "viewer" },
    run: async (r) => {
      const { tx, ws, me } = r;
      const s = await student(r), sid = s.id;
      const aa = ADM_WS_SET.has(ws) ? await areaOpen(tx, me, ws, ADM_AREA) : null;
      // 입시 권한의 센터 범위 밖이면 등록 여부와 상관없이 '없음' — 입시 화면(admStudent)처럼 등록했는지조차 알리지 않는다(검수 R8kP 중간-1)
      if (!aa || !inCenters(aa, s.center_id)) return { ok: true, student_id: sid, admission: null };
      const ra: Run = { ...r, access: aa };
      const [reg] = await tx`select exists (select 1 from people.student_tracks where student_id = ${sid} and track = ${trackOfWs(ws)}) as ok`;
      if (!reg.ok) return { ok: true, student_id: sid, admission: { registered: false, target: null, tracks: [] } };
      const list = await admRows(admStudents, "admList", ra, sid);
      if (!list.rows.length) return { ok: true, student_id: sid, admission: null };
      const essay = new Map((await admRows(admEssay, "admEssayList", ra, sid)).rows.map((x) => [x.track_id, x]));
      const iq = new Map((await admRows(admIq, "admIqList", ra, sid)).rows.map((x) => [x.track_id, x]));
      const tracks = list.rows.map((x) => {
        const es = essay.get(x.track_id), q = iq.get(x.track_id);
        return {
          track_id: x.track_id, school_year: x.school_year, track_status: x.track_status, target_school: x.target_school, is_reference: x.is_reference,
          math_teacher: x.math_teacher, science_teacher: x.science_teacher, files: x.files, job: x.job, last_diag: x.last,
          // 외고·국제고: 담당 1칸·학급·160점 목록 칸(동점자 글자·🚨, 54번 E-2·E-9)
          // 작업공간 A: 입시 관리 표시(0025 · 항목 116 — 끄면 생기부 진단만)
          ...(isForeign(ws) ? { teacher_name: x.teacher_name, class_group: x.class_group, tb_string: x.tb_string, alert: x.alert } : { work_manage: x.work_manage }),
          results: { result_1st: x.result_1st, result_2nd: x.result_2nd, result_final: x.result_final,
            gifted_school: x.gifted_school, gifted_1st: x.gifted_1st, gifted_2nd: x.gifted_2nd, gifted_final: x.gifted_final },
          essay: es ? { status: es.essay_status, locked: es.locked, progress: es.progress, teacher_edits: es.teacher_edits, last_at: es.last_at, has_conf: es.has_conf } : null,
          interview: q ? { sets: q.sets ?? null, answered: q.answered ?? null, running: q.running ?? null } : null,
        };
      });
      return { ok: true, student_id: sid, admission: { registered: true, target: list.out.target, tracks } };
    },
  }),
];
