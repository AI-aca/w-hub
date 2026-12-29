// 성적 › 내신 › 이름 칸: 명부에서 학생 찾기 · 명부에 없는 학생 새로 만들기(5-B).
// 원본은 이름 칸에 글자를 적고, 같은 학교의 옛 성적 이름을 후보로 보여 줬다(resultNames S-34, C-23). W-HUB 는 명부가 기준(D-03·D-04, X-04):
//   후보 = 명부 학생(같은 센터·같은 학교 먼저), 이름 뒤 번호는 명부 name_no 만. 명부에 없으면 새 학생을 만든다(내신 입력 권한만으로 — 원장님 결정 2026-12-28).
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { rosterReady } from "../../lib/new_student.ts";
import { fail, str, strIn } from "../../lib/util.ts";
import { naesinCenter, naesinExamOf, yearIn } from "../../lib/naesin_scope.ts";
import type { Tx } from "../../lib/db.ts";
import type { AreaAccess } from "../../lib/perm.ts";
import { splitName } from "../../lib/naesin_calc.ts";
import { gradeOf, schoolOf, tagsOf } from "../../lib/naesin_rows.ts";
import { type Findable, isNamed, splitTag, squash } from "../../lib/name_find.ts";

const AREA = "scores_naesin";
/** 시험 번호(id) 또는 아직 시험이 없을 때 센터·학년도(성적을 처음 넣기 전에도 이름을 찾고 학생을 만들 수 있게) */
async function unitOf(tx: Tx, ws: string, access: AreaAccess, b: Record<string, unknown>): Promise<{ id: number; center_id: number; school_year: number }> {
  if (b.id != null && b.id !== "") return await naesinExamOf(tx, ws, access, b.id);
  return { id: 0, center_id: await naesinCenter(tx, ws, access, b.center_id), school_year: yearIn(b.school_year) };
}
/** 비어 있는 동명 번호(2 부터) */
function freeNo(had: Iterable<Record<string, unknown>>): number {
  const used = new Set([...had].map((x) => Number(x.name_no)));
  let n = 2;
  while (used.has(n)) n++;
  return n;
}
const like = (q: string) => q.replace(/[%_\\]/g, "\\$&") + "%";

export default [
  defineAction({
    // 이름 찾기(앞글자 일치, 원본 C-23 과 같음). 괄호까지 적은 새 꼴('이름 (2)' · '이름 (학교)')은 그 학생만 — 괄호 숫자는 차례, 괄호 없는 끝 숫자는 저장된 번호(lib/name_find.ts).
    //   tag = 같은 이름 구별 글(이 시험의 학생과 후보를 함께 놓고). 같은 센터 → 같은 학교 → 이름 순, 30명. 이 시험에 이미 있는 줄은 표시만(합치기 안내용).
    name: "naesinStudents", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, access }) => {
      const e = await unitOf(tx, ws, access!, b);
      // 끝 숫자는 동명이인 번호로도, 이름 글자 그대로로도 찾는다 — 명부 이름에 숫자가 든 학생(예: 가상학생13, 번호 0)을
      //   끝까지 적으면 번호 13 으로만 찾아 '명부에 없음 · 새 학생 만들기'가 뜨던 것(항목 117 찾기 시험 A06)
      const typed = str(b.q, 60), at = splitTag(typed), full = at.parts ? at.base : squash(typed).replace(/\([^()]*$/, ""); // 괄호를 치는 중이면 앞 이름으로 찾는다
      const [q, no] = at.parts ? [full, 0] : splitName(full);
      if (!q) return { ok: true, rows: [] };
      const school = b.school_id == null || b.school_id === "" ? "" : (await schoolOf(tx, e.center_id, b.school_id)).name;
      const cids = access!.center_ids;
      const rows = await tx`
        select s.id::text as id, s.name, s.name_no, coalesce(c.name, '') as center, s.center_id::int as center_id, s.school_name, s.entry_year,
               coalesce((select string_agg(coalesce(sc.name, a.school_name_at) || ' ' || a.grade_at, ', ') from assess.attempts a left join org.schools sc on sc.id = a.school_id
                         where a.assessment_id = ${e.id} and a.student_id = s.id and a.deleted_at is null), '') as in_exam
        from people.students s left join org.centers c on c.id = s.center_id
        where s.workspace_id = ${ws} and s.status = 'active' and (${cids === null} or s.center_id = any(${cids ?? []}::bigint[]))
          and (s.name like ${like(full)} or (s.name like ${like(q)} and (${no === 0} or s.name_no = ${no})))
        order by (s.center_id is distinct from ${e.center_id}), (s.school_name <> ${school}), s.name, s.name_no
        limit 30`;
      const tags = await tagsOf(tx, e.id, rows.map((r) => r.id as string));
      const out = rows.map((r) => ({ ...r, tag: tags[r.id as string] ?? "" })) as unknown as Findable[];
      return { ok: true, rows: at.parts?.length ? out.filter((r) => isNamed(typed, r)) : out };
    },
  }),

  defineAction({
    // 명부에 없는 학생 새로 만들기: 내신 입력 권한(그 센터까지 — unitOf 가 봄). 센터 = 시험 센터, 학교 = 고른 학교.
    //   입학연도: 중학생은 그 학년도 기준 중1 입학 학년도(명부 규칙), 고등학생은 규칙이 정해지기 전이라 비움(Q-08 ④).
    //   이름 끝 1~2자리 숫자는 동명이인 번호로 나눈다(원본 C-10). 괄호 숫자는 화면이 센 차례라 번호로 저장하지 않는다. 같은 센터에 같은 이름·번호가 있으면 만들지 않고 빈 번호를 권한다.
    name: "naesinStudentAdd", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, me, access }) => {
      const e = await unitOf(tx, ws, access!, b);
      await rosterReady(tx, me, ws); // 학생 명부 영역이 닫혀 있으면(원장 아님) 막는다(3차 점검 C-3)
      const sc = await schoolOf(tx, e.center_id, b.school_id);
      const g = gradeOf(b.grade_at, sc);
      const typed = strIn(b.name, 40, "이름은"), at = splitTag(typed);
      // 괄호가 붙은 이름은 화면에 보이는 새 꼴일 수 있다: 괄호를 뗀 이름의 학생이 있으면 만들지 않고 먼저 묻는다. 괄호 숫자는 저장하지 않는다
      const order = !!at.parts && /^\d*$/.test(at.parts.at(-1) ?? "");
      const [name, no0] = at.parts ? [order ? at.base : squash(typed), 0] : splitName(typed);
      const no = b.name_no == null || b.name_no === "" ? no0 : Number(b.name_no);
      if (!name) fail("이름을 입력하세요.");
      if (!Number.isInteger(no) || no < 0 || no > 99) fail("동명이인 번호는 0~99 입니다.");
      // 같은 센터·같은 이름을 두 분이 동시에 만들면 차례로(검수 L-3): 뒤 요청은 앞 요청이 만든 학생을 보고 409 로 안내한다
      await tx`select pg_advisory_xact_lock(hashtext(${`student-name|${ws}|${e.center_id}|${name}`}))`;
      const same = await tx`select name_no from people.students where workspace_id = ${ws} and status = 'active' and center_id = ${e.center_id} and name = ${name}`;
      if (at.parts) {
        const had = order ? same : await tx`select name_no from people.students where workspace_id = ${ws} and status = 'active' and center_id = ${e.center_id} and name = ${at.base}`;
        if (had.length) fail(`이 센터에 ${at.base} 학생이 이미 명부에 ${had.length}명 있습니다. 같은 학생이면 목록에서 고르세요. 다른 학생이면 괄호 없이 ${at.base}${freeNo(had)} 처럼 적어 만드세요(괄호 숫자는 명부에 저장하지 않습니다).`, 409, "same_name");
      }
      // 이름 글자 그대로(끝 숫자까지)인 학생이 이미 있으면 같은 학생으로 본다 — '가상학생13'(번호 0)이 있는데
      //   '가상학생' 번호 13 을 새로 만들어 같은 학생이 둘이 되지 않게(A06)
      const raw = str(b.name, 40).replace(/\s+/g, "");
      if (!at.parts && raw !== name) {
        const [dup] = await tx`select 1 from people.students where workspace_id = ${ws} and status = 'active' and center_id = ${e.center_id} and name = ${raw}`;
        if (dup) fail(`이 센터에 ${raw} 학생이 이미 명부에 있습니다. 같은 학생이면 목록에서 고르세요.`, 409, "same_name");
      }
      const used = new Set(same.map((x) => Number(x.name_no)));
      if (used.has(no)) {
        fail(`이 센터에 ${name}${no || ""} 학생이 이미 명부에 있습니다. 같은 학생이면 목록에서 고르고, 다른 학생이면 번호 ${freeNo(same)}로 만드세요.`, 409, "same_name");
      }
      const entry = sc.level === "중" ? e.school_year - Number(g.slice(1)) + 1 : null;
      let s: { id: string };
      try {
        [s] = await tx`insert into people.students (workspace_id, name, name_no, center_id, school_name, entry_year, created_by, updated_by)
                       values (${ws}, ${name}, ${no}, ${e.center_id}, ${sc.name}, ${entry}, ${me.email}, ${me.email}) returning id::text as id` as unknown as { id: string }[];
      } catch (err) { // 다른 길(학생 탭 등)로 같은 이름·번호·센터·학교 학생이 그사이 생김 → 500 대신 안내
        if ((err as { code?: string }).code === "23505") fail(`${name}${no || ""} 학생이 그사이 명부에 생겼습니다. 목록에서 고르거나 다른 번호로 만드세요.`, 409, "same_name");
        throw err;
      }
      await log(tx, me.email, "학생 등록", { id: s.id, from: "내신 성적 입력" }, ws, "students"); // 이름은 남기지 않음(학생 번호로 명부에서 찾음)
      return { ok: true, student: { id: s.id, name, name_no: no, tag: (await tagsOf(tx, e.id, [s.id]))[s.id] ?? "" } };
    },
  }),
];
