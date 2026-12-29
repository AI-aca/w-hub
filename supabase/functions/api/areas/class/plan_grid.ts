// 실전특강 진도(화면 짜임 '실전특강' 2절 · 부록 A4): 학기 주차(수학 진도 주차 = 시간표 주차, 8-2) × 반 또는 과목 한 장. 수업 영역 권한.
//   planGrid = 읽기(view compare: 한 과목을 반끼리 나란히 · class: 한 반의 과목들)
//   planSave = 칸 하나 저장(진도 글 또는 중요 표시, from 확인 — 본체는 plan.ts currWrite, 바뀐 내역·담당 강사 규칙 같음)
//   weekAdd  = 학기 주차 하나 더하기(수학 줄, 번호 = 이름의 숫자 차례 — week_no.ts, 이름이 없으면 다음 번호). 같은 이름 수업은 그 주차에 붙는다.
// 과학 과목 진도도 같은 학기 주차(수학 줄)에 적는다(짜임 8-2 — 과학 진도 주차 줄은 실서버에 없음).
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { termOf } from "../../lib/scope.ts";
import { fail, numIn, str, strIn } from "../../lib/util.ts";
import { ROLE_RANK } from "../../lib/perm.ts";
import { logChanges, teacherScope } from "../../lib/class_change.ts";
import { kstToday } from "../../lib/week_score.ts";
import { termWeeks } from "../weekly/week.ts";
import { spansOf, weekNext } from "../../lib/week_days.ts";
import { currWrite } from "./plan.ts";
import { fillWeekIdTerm } from "./timetable.ts";
import { weekNoFor } from "../../lib/week_no.ts";

async function cellsOf(tx: Tx, termId: number, f: { class_id?: number; subject_id?: number }) {
  return await tx`select c.week_id::int as week_id, c.class_id::int as class_id, c.subject_id::int as subject_id, c.content as text, c.important, c.ver::int as ver,
                         coalesce(u.name, '') as by, coalesce(c.updated_at::text, '') as at
                  from class.curriculum c join class.weeks w on w.id = c.week_id left join core.users u on u.email = c.updated_by
                  where w.term_id = ${termId} and w.category = '수학'
                    ${f.class_id != null ? tx`and c.class_id = ${f.class_id}` : tx``} ${f.subject_id != null ? tx`and c.subject_id = ${f.subject_id}` : tx``}
                  order by w.no, c.class_id, c.subject_id`;
}

export default [
  /** 진도 읽기: { term_id, view: compare|class, subject_id?(compare), class_id?(class) } → 부록 A4 모양.
   *  now = 오늘이 그 주차 수업 날짜 사이(처음 ~ 끝)인 주. own = 담당 강사가 고칠 수 있는 '반:과목'(null = 모두, 원장·관리·강사 연결 없음). */
  defineAction({
    name: "planGrid", who: { area: "class", need: "viewer" },
    run: async ({ tx, ws, body, me, access }) => {
      const t = await termOf(tx, ws, body.term_id);
      const view = str(body.view, 8);
      if (view !== "compare" && view !== "class") fail("보기는 compare · class 중 하나입니다.");
      const today = kstToday();
      const weeks = (await termWeeks(tx, t.id)).map((w) => ({ ...w, now: spansOf(w.days).some(([a, b]) => a <= today && today <= b) }));
      // 오늘이 주차 사이(지난 주 끝 ~ 이번 주 처음)면 다음 주를 '이번 주'로
      if (!weeks.some((w) => w.now)) { const nx = weekNext(weeks, today); if (nx && weeks.some((w) => w.from && w.from < today)) nx.now = true; }
      let cols: { class_id?: number; subject_id?: number; label: string }[];
      let cells;
      if (view === "compare") {
        const sub = numIn(body.subject_id, "과목");
        if (!(await tx`select 1 from class.subjects where id = ${sub} and course_id = ${t.course_id}`).length) fail("이 과정의 과목이 아닙니다.");
        cols = (await tx`select id::int as id, name from class.classes where course_id = ${t.course_id} and active order by sort, name, id`).map((k) => ({ class_id: k.id as number, label: k.name as string }));
        cells = await cellsOf(tx, t.id, { subject_id: sub });
      } else {
        const cls = numIn(body.class_id, "반");
        if (!(await tx`select 1 from class.classes where id = ${cls} and course_id = ${t.course_id}`).length) fail("이 과정의 반이 아닙니다.");
        cols = (await tx`select id::int as id, name from class.subjects where course_id = ${t.course_id} and active order by sort, id`).map((s) => ({ subject_id: s.id as number, label: s.name as string }));
        cells = await cellsOf(tx, t.id, { class_id: cls });
      }
      const sc = await teacherScope(tx, ws, me, access, { term_id: t.id });
      return { ok: true, view, weeks, cols, cells, can_edit: !!access && ROLE_RANK[access.role] >= ROLE_RANK.editor, own: sc ? [...sc.cells] : null };
    },
  }),

  /** 진도 칸 저장: { term_id, week_id, class_id, subject_id, text? | important?, from } — 둘 중 하나만.
   *  → { ok, ver, text, important } · 그사이 남이 고쳤으면 { ok, conflict: true, ver, text, important }(덮어쓰지 않음) */
  defineAction({
    name: "planSave", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      const t = await termOf(tx, ws, body.term_id);
      const wid = numIn(body.week_id, "주차");
      if (!(await tx`select 1 from class.weeks where id = ${wid} and term_id = ${t.id} and category = '수학'`).length) fail("이 학기의 주차가 아닙니다.");
      const hasText = "text" in body, hasImp = "important" in body;
      if (hasText === hasImp) fail("진도 글과 중요 표시 중 하나만 보내 주세요.");
      const r = await currWrite(tx, ws, me, access, { week_id: wid, class_id: body.class_id, subject_id: body.subject_id,
        field: hasText ? "content" : "important", value: hasText ? body.text : body.important, ...("from" in body ? { from: body.from } : {}) }) as { conflict?: boolean };
      const [c] = await tx`select content, important, ver::int as ver from class.curriculum where week_id = ${wid} and class_id = ${Number(body.class_id)} and subject_id = ${Number(body.subject_id)}`;
      return { ok: true, ...(r.conflict ? { conflict: true } : {}), ver: (c?.ver as number | undefined) ?? 0, text: String(c?.content ?? ""), important: c?.important === true };
    },
  }),

  /** 학기 주차 더하기: { term_id, label? } → { ok, week }. 번호 = 마지막 + 1(같은 학기 더하기는 차례로 — 둘이 같은 순간 눌러도 번호가 겹치지 않고 둘 다 들어감). 이름이 비면 'n주차' */
  defineAction({
    name: "weekAdd", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      await tx`select pg_advisory_xact_lock(hashtext(${`class-week|${t.id}|수학`}))`;
      const [m] = await tx`select coalesce(max(no), 0) + 1 as n from class.weeks where term_id = ${t.id} and category = '수학'`;
      const given = strIn(body.label, 30, "주차 이름은");
      if (Number(m.n) > 200) fail("주차는 200개까지입니다.");
      const label = given || `${Number(m.n)}주차`;
      if ((await tx`select 1 from class.weeks where term_id = ${t.id} and category = '수학' and label = ${label}`).length) fail("같은 이름의 주차가 이미 있습니다.");
      // 이름을 주면 이름의 숫자 차례 자리(week_no.ts), 이름이 없으면 지금처럼 맨 뒤
      const no = given ? await weekNoFor(tx, t.id, "수학", label) ?? fail("주차는 200개까지입니다.") : Number(m.n);
      // 옛 주차 저장(weekSave)과 같은 순간이면 번호가 겹칠 수 있다(그쪽은 이 잠금을 쓰지 않음) → 쉬운 말
      const [x] = await tx`insert into class.weeks (term_id, category, no, label) values (${t.id}, '수학', ${no}, ${label}) returning id::int as id`
        .catch((e) => { if ((e as { code?: string }).code === "23505") fail("같은 주차가 이미 있습니다. 다시 불러온 뒤 해 주세요.", 409, "conflict"); throw e; });
      await logChanges(tx, ws, me.email, [{ course_id: t.course_id, term_id: t.id, target: "week", kind: "add", field: "", ref_id: x.id, before: null, after: { category: "수학", no, label }, label }]);
      await fillWeekIdTerm(tx, t.id);
      await log(tx, me.email, "진도 주차 저장", { term_id: t.id, category: "수학", label }, ws, "class");
      return { ok: true, week: (await termWeeks(tx, t.id)).find((w) => w.id === x.id) };
    },
  }),
];
