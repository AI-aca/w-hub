// 실전특강 › 학생·반편성 › 담임 탭(항목 175 — 지금 사이트의 '교사별 담당 학생'): 선생님마다 담임 학생 · 모의고사 두 시험 합계 · 돌려 맡기.
//   학생 담임 = 고른 학기의 담임(0057 class.term_student_homerooms), 없으면 과정에 적힌 담임(0044 class.enrollments.homeroom_staff_id) — lib/class_term_home.ts. 한 명씩 바꾸기는 반편성 줄의 담임 칸(rosterSave 칸 길 — roster.ts).
//   모의고사 점수는 모의고사 메뉴의 시험을 읽기만 한다(lib/mock_data · mock_calc pairCalc = 종합성적 '시험 둘 합계'와 같은 계산).
//   '수업 권한만으로는 모의고사 점수가 보이지 않는다'(설계 규칙): 점수는 모의고사(scores_mock) 보기 권한도 있는 분에게만, 그 분의 센터 범위 응시 줄만 보낸다.
//   돌려 맡기(homeroomRotate)는 수업 편집 + 모의고사 전체 센터 보기 + 담당 강사 범위가 없는 분(원장·관리·과정 전체 편집)만 — 일부 점수로 차례를 정하지 않게.
//   이 파일의 액션은 roster.ts 의 액션 목록에 붙여 등록한다(handler.ts 를 바꾸지 않음).
import type { Tx } from "../../lib/db.ts";
import type { Me } from "../../lib/auth.ts";
import { defineAction } from "../../lib/registry.ts";
import { courseOf } from "../../lib/scope.ts";
import { fail, uuidIn } from "../../lib/util.ts";
import { areaOpen } from "../../lib/area_open.ts";
import { type AreaAccess, inCenters } from "../../lib/perm.ts";
import { badRatios, calc, pairCalc } from "../../lib/mock_calc.ts";
import { examOf, loadSheet, toCalc } from "../../lib/mock_data.ts";
import { NOT_READY_0044, ready0044, rotate, type RotScore } from "../../lib/class_homeroom.ts";
import { pickedTerm, rosterLog, teacherScope } from "../../lib/class_change.ts";
import { homeCol, homeTermOf, inhCol, ownKids, putKidHome, ready0057 } from "../../lib/class_term_home.ts";
import { enrollLog } from "../../lib/class_log.ts";
import { droppedIn } from "../../lib/class_drop.ts";

const exId = (v: unknown) => (v == null || v === "" ? null : v);

/** 모의고사 시험 목록(고르기용, 최근 학년도·차수 먼저) */
async function examList(tx: Tx, ws: string) {
  return await tx`select id::int as id, school_year, round, title, date::text as date, in_mock_total from assess.assessments
                  where workspace_id = ${ws} and kind = 'mock' and status = 'active' order by school_year desc, round desc, id desc limit 60`;
}
/** 처음 고를 두 시험: 가장 최근 학년도에서 11월에 본 시험이 둘 이상이면 그 마지막 둘(지금 사이트의 11월 1·2차), 아니면 그 학년도의 마지막 두 차수,
 *  그 학년도에 시험이 하나뿐이면 목록의 가장 최근 둘(학년도를 넘어). 조건 줄에서 바꿀 수 있다.
 *  모의고사 설정에서 '모의 종합 반영'을 끈 시험(형성평가 등)은 처음에 고르지 않는다(총괄 결정 12-30) — 직접 고르는 것은 막지 않는다 */
function pickTwo(all: { id: number; school_year: number; round: number; date: string | null; in_mock_total: boolean }[]): [number, number] | null {
  const list = all.filter((e) => e.in_mock_total);
  const y = list[0]?.school_year;
  const same = list.filter((e) => e.school_year === y);
  const nov = same.filter((e) => (e.date ?? "").slice(5, 7) === "11");
  const two = (nov.length >= 2 ? nov : same.length >= 2 ? same : list).slice(0, 2);
  return two.length === 2 ? [two[1].id, two[0].id] : null;
}

/** 두 시험 합계(앞 = 1차, 뒤 = 2차: 학년도 · 차수 차례). 명부 학생마다 { a, b, sum, rk }. 센터 범위 밖 응시 줄은 뺀다 */
async function pairOf(tx: Tx, ws: string, ma: AreaAccess, xa: unknown, xb: unknown) {
  const e1 = await examOf(tx, ws, xa), e2 = await examOf(tx, ws, xb);
  if (e1.id === e2.id) fail("서로 다른 시험 둘을 고르세요.");
  const [a, b] = [e1, e2].sort((x, y) => x.school_year - y.school_year || x.round - y.round || x.id - y.id);
  const sa = await loadSheet(tx, a.id), sb = await loadSheet(tx, b.id);
  const ca = calc(toCalc(a, sa)), cb = calc(toCalc(b, sb));
  const k = pairCalc(ca, cb, sa.takers.map((t) => t.student_id), sb.takers.map((t) => t.student_id));
  const map = new Map<string, RotScore>();
  for (const r of k.rows) {
    if (!inCenters(ma, sa.takers[r.ia].center_id) || !inCenters(ma, sb.takers[r.ib].center_id)) continue;
    map.set(r.key, { a: Number(r.a), b: Number(r.b), sum: r.sum, rk: r.rk }); // 합계에 든 줄은 두 시험 모두 점수가 있다(pairCalc)
  }
  const lab = (e: typeof a) => ({ id: e.id, school_year: e.school_year, round: e.round, title: e.title });
  // 환산 비율이 잘못된 시험은 합계를 셀 수 없다: 모두 점수 없는 학생으로 보고 이름순으로 나눠 주지 않게 까닭을 돌려준다
  const bad = [a, b].flatMap((e) => { const w = badRatios(e.config?.conv); return w.length ? [`${e.round}차 시험의 환산 비율이 잘못돼(${w.join(" · ")}) 합계와 차례를 셀 수 없습니다.`] : []; });
  return { map, a: lab(a), b: lab(b), max: bad.length ? 0 : k.max, bad: bad.length ? `${bad.join(" ")} 모의고사 설정에서 1.2 나 2/3 처럼 0 보다 큰 수로 고쳐 주세요.` : "", full: [ca.max.ct, cb.max.ct] };
}

/** 담임 보기 · 차례로 나눠 주기의 학생 = 수강 중. 고른 학기에서 빠진 학생은 뺀다(앞 학기를 고르면 그대로 — 총괄 결정 12-31) */
async function students(tx: Tx, cid: number, term?: number) {
  const h57 = await ready0057(tx), out = await droppedIn(tx, cid, term);
  const rows = await tx`select e.student_id::text as student_id, s.name, s.name_no, s.center_id::int as center_id, e.class_id::int as class_id,
                         ${homeCol(tx, h57, term)} as homeroom_staff_id, ${inhCol(tx, h57, term)} as home_inh
                  from class.enrollments e join people.students s on s.id = e.student_id
                  where e.course_id = ${cid} and e.status = 'active' order by s.name, s.name_no`;
  return rows.filter((r) => !out.has(r.student_id as string));
}

/** 고른 학기(term) 시간표(요일 틀 · 날짜별 회차)에 칸이 있는 선생님 → 맡은 '반 · 과목' 글(반 차례). 학기를 보내지 않으면(옛 화면) 과정의 모든 학기 */
async function ttStaff(tx: Tx, cid: number, term: number | null): Promise<Map<string, string[]>> {
  const rows = await tx`select distinct x.staff_id::text as staff_id, k.name as cls, k.sort, k.id::int as kid, coalesce(j.name, '') as subj from (
      select c.staff_id, c.class_id, c.subject_id from class.slot_cells c join class.slots s on s.id = c.slot_id join class.terms t on t.id = s.term_id where t.course_id = ${cid} and (${term}::bigint is null or t.id = ${term})
      union select c.staff_id, c.class_id, c.subject_id from class.session_cells c join class.sessions s on s.id = c.session_id join class.terms t on t.id = s.term_id
        where t.course_id = ${cid} and (${term}::bigint is null or t.id = ${term}) and s.kind = 'class') x
    join class.classes k on k.id = x.class_id left join class.subjects j on j.id = x.subject_id
    where x.staff_id is not null order by k.sort, kid, subj`;
  const m = new Map<string, string[]>();
  for (const r of rows) {
    const L = m.get(r.staff_id as string) ?? [];
    const t = r.subj ? `${r.cls}·${r.subj}` : String(r.cls);
    if (!L.includes(t)) L.push(t);
    m.set(r.staff_id as string, L);
  }
  return m;
}

/** 돌려 맡기를 할 수 있는가(까닭 글 = 못 함) */
async function rotateWhy(tx: Tx, ws: string, me: Me, acc: AreaAccess | null, cid: number, ma: AreaAccess | null, term?: number): Promise<string> {
  if (!ma) return "모의고사 열람 권한이 있어야 차례로 나눠 줄 수 있습니다(차례를 모의고사 점수로 정합니다).";
  if (ma.center_ids) return "모의고사 점수를 전체 센터에서 볼 수 있는 분만 차례로 나눠 줄 수 있습니다(일부 학생 점수만으로 차례를 정하지 않게).";
  if (await teacherScope(tx, ws, me, acc, { course_id: cid, term_id: term })) return "담당 선생님 계정은 담임을 차례로 나눠 줄 수 없습니다. [지금 반] 표의 학생 담임 칸에서 맡은 반 학생만 바꿉니다.";
  return "";
}

export default [
  /** 담임 탭: 학생(수강 중) · 강사(사용 중 + 시간표 칸) · 시험 목록과 두 시험 합계(모의고사 보기 권한이 있을 때만) */
  defineAction({
    name: "homeroomList", who: { area: "class", need: "viewer" },
    run: async ({ tx, ws, body, me, access }) => {
      const cid = await courseOf(tx, ws, body.course_id);
      if (!(await ready0044(tx))) fail(NOT_READY_0044, 503, "not_ready");
      const term = await pickedTerm(tx, cid, body.term_id), tt = await ttStaff(tx, cid, term ?? null);
      const kids = await students(tx, cid, term), has = new Set(kids.map((s) => s.homeroom_staff_id)); // 담임을 맡고 있는 분은 이 학기 시간표에 없거나 사용을 꺼도 이름이 보이게
      const staff = (await tx`select id::text as id, name, title, active from org.staff where workspace_id = ${ws} order by name`)
        .filter((s) => s.active || tt.has(s.id as string) || has.has(s.id as string)).map((s) => ({ id: s.id, name: s.name, title: s.title ?? "", active: s.active, tt: tt.get(s.id as string) ?? [] }));
      const ma = await areaOpen(tx, me, ws, "scores_mock");
      const ed = await areaOpen(tx, me, ws, "class", "editor");
      const why = ed ? await rotateWhy(tx, ws, me, access, cid, ma, term) : "수업 입력 권한이 있어야 차례로 나눠 줄 수 있습니다.";
      const base = { ok: true, students: kids, staff, rotate_why: why };
      if (!ma) return { ...base, mock: null };
      const exams = await examList(tx, ws);
      const two = exId(body.exam_a) && exId(body.exam_b) ? [body.exam_a, body.exam_b] : pickTwo(exams as never);
      if (!two) return { ...base, mock: { exams, pair: null } };
      const p = await pairOf(tx, ws, ma, two[0], two[1]);
      return { ...base, mock: { exams, pair: { a: p.a, b: p.b, max: p.max, full: p.full, bad: p.bad, rows: [...p.map].map(([student_id, v]) => ({ student_id, ...v })) } } };
    },
  }),

  /** 담임 돌려 맡기: exam_a · exam_b(모의고사 두 시험) · staff_ids(맡을 선생님, 창에서 정한 차례). apply=false → 미리보기만, true → 저장(바뀐 내역은 바뀐 학생만).
   *  학기를 고르면 나눠 준 학생 모두를 그 학기 줄로 적는다(이어받던 분과 같아도 — keep = 그런 학생 수).
   *  seen = 미리 보기에서 본 [학생, 지금 담임, 새 담임]: 그사이 달라졌으면(다른 분이 먼저 적용 · 점수가 바뀜) 쓰지 않고 { stale: true } 와 새 미리 보기를 준다.
   *  need_ack = 적용을 눌렀는데 쓰지 않은 답(stale): 화면 공용 셈(notSaved)이 저장됨으로 여겨 앞서 안 된 저장의 붉은 알림을 걷지 않게.
   *  미리보기 답에는 넣지 않는다(답을 잃었다가 다시 받아도 끊김 띠가 남는다) */
  defineAction({
    name: "homeroomRotate", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      const cid = await courseOf(tx, ws, body.course_id);
      if (!(await ready0044(tx))) fail(NOT_READY_0044, 503, "not_ready");
      const ma = await areaOpen(tx, me, ws, "scores_mock");
      const term = await pickedTerm(tx, cid, body.term_id), ht = await homeTermOf(tx, term);
      const why = await rotateWhy(tx, ws, me, access, cid, ma, term);
      if (why) fail(why, 403, "forbidden");
      const ids = (Array.isArray(body.staff_ids) ? body.staff_ids : []).slice(0, 60).map((x) => uuidIn(x, "선생님"));
      if (!ids.length) fail("맡을 선생님을 한 분 이상 고르세요.");
      if (new Set(ids).size !== ids.length) fail("같은 선생님을 두 번 고를 수 없습니다.");
      const ok = await tx`select id from org.staff where id = any(${ids}::uuid[]) and workspace_id = ${ws}`;
      if (ok.length !== ids.length) fail("이 작업공간의 선생님이 아닌 것이 있습니다.");
      const p = await pairOf(tx, ws, ma!, body.exam_a, body.exam_b);
      if (p.bad) fail(p.bad);
      const apply = body.apply === true;
      // 적용: 수강 줄을 먼저 잠그고 나서 읽는다(기다렸다 들어온 적용이 앞 적용의 담임을 보게)
      if (apply) await tx`select 1 from class.enrollments where course_id = ${cid} and status = 'active' order by student_id for update`;
      const st = await students(tx, cid, term);
      const cur = new Map(st.map((s) => [s.student_id as string, (s.homeroom_staff_id ?? null) as string | null]));
      const plan = rotate(st.map((s) => ({ student_id: s.student_id as string, name: String(s.name), name_no: Number(s.name_no) })), p.map, ids);
      const diff = plan.filter((x) => cur.get(x.student_id) !== x.staff_id);
      const inh = new Set(st.filter((s) => s.home_inh).map((s) => s.student_id as string));
      const res = { ok: true, a: p.a, b: p.b, rows: plan.map((x) => ({ ...x, before: cur.get(x.student_id) ?? null, ...(p.map.get(x.student_id) ?? {}) })),
        changed: diff.length, overwrite: diff.filter((x) => cur.get(x.student_id) != null).length,
        keep: plan.filter((x) => inh.has(x.student_id) && cur.get(x.student_id) === x.staff_id).length };
      if (!apply) return res;
      if (Array.isArray(body.seen)) {
        const was = new Set(body.seen.map((x) => (Array.isArray(x) ? x.slice(0, 3).map((v) => v ?? "").join("|") : "")));
        if (was.size !== plan.length || plan.some((x) => !was.has(`${x.student_id}|${cur.get(x.student_id) ?? ""}|${x.staff_id}`))) return { ...res, stale: true, need_ack: true };
      }
      const [c] = await tx`select name from class.courses where id = ${cid}`;
      const nm = new Map((await tx`select id::text as id, name from org.staff where workspace_id = ${ws}`).map((s) => [s.id as string, String(s.name)]));
      const own = ht != null ? await ownKids(tx, ht, plan.map((x) => x.student_id)) : new Set<string>();
      if (ht != null) for (const x of plan) if (!own.has(x.student_id) || cur.get(x.student_id) !== x.staff_id) await putKidHome(tx, ht, x.student_id, x.staff_id, me.email);
      for (const x of diff) {
        const before = cur.get(x.student_id) ?? null;
        await tx`update class.enrollments set ${ht != null ? tx`` : tx`homeroom_staff_id = ${x.staff_id}, `}ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                 where course_id = ${cid} and student_id = ${x.student_id}`;
        await enrollLog(tx, me.email, ws, { what: "수강생 저장", course_id: cid, course: String(c?.name ?? ""), student_id: x.student_id,
          changes: { 담임: [before ? nm.get(before) ?? "" : "", nm.get(x.staff_id) ?? ""] } });
        await rosterLog(tx, ws, me.email, cid, x.student_id, "edit", { homeroom_staff_id: before }, { homeroom_staff_id: x.staff_id }, ht, ht != null && !own.has(x.student_id));
      }
      return res;
    },
  }),
];
