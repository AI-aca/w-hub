// 실전특강 '옮겨 온 횟수'(class.carried_counts, 0051) 고치기 — 날짜를 모르고 횟수만 있는 지난 결석 · 지각 · 교재 미지참 · 태도 지적(원장님 12-28).
//   읽기는 평가(evalClass)의 과목 칸 comp.car 로 같이 간다. 셈 = lib/weekly_eval.ts(그 학기 출결 · 교재 · 태도 점수에 더함). 주마다 보는 경보에는 넣지 않는다.
//   고치기는 관리 권한만. 바뀐 내역(class.change_log 'carried')에 남는다.
import { log } from "../../lib/audit.ts";
import { logChanges } from "../../lib/class_change.ts";
import { defineAction } from "../../lib/registry.ts";
import { termOf } from "../../lib/scope.ts";
import { fail, numIn, numVal, str, uuidIn } from "../../lib/util.ts";

const FIELDS = { abs: "결석", late: "지각", book: "교재 미지참", beh: "태도 지적" } as const;
type F = keyof typeof FIELDS;
export const CARRIED_MAX = 200;

/** 횟수: 빈 값 = 0, 0~200 의 정수 */
function countIn(v: unknown, ko: string): number {
  if (v == null || v === "") return 0;
  const n = numVal(v, `${ko} 횟수는 숫자로 넣으세요.`);
  if (!Number.isInteger(n) || n < 0 || n > CARRIED_MAX) fail(`${ko} 횟수는 0~${CARRIED_MAX} 의 정수입니다.`);
  return n;
}

export default [
  /** 한 칸 저장: { term_id, student_id, subject_id, field(abs · late · book · beh), value, from }. from(보던 값)이 지금 값과 다르면 쓰지 않고 { conflict, value(지금 값) } */
  defineAction({
    name: "carriedSave", who: { area: "scores_weekly", need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const sid = uuidIn(body.student_id, "학생"), sub = numIn(body.subject_id, "과목"), f = str(body.field, 4) as F;
      if (!Object.hasOwn(FIELDS, f)) fail("고칠 수 없는 칸입니다.");
      const v = countIn(body.value, FIELDS[f]), from = countIn(body.from, FIELDS[f]);
      if (!(await tx`select 1 from class.subjects where id = ${sub} and course_id = ${t.course_id}`).length) fail("이 과정의 과목이 아닙니다.");
      // 수강 줄을 잠가 같은 학생의 저장을 차례로(아직 줄이 없는 칸도 from 검사가 맞게)
      if (!(await tx`select 1 from class.enrollments where course_id = ${t.course_id} and student_id = ${sid} for update`).length) fail("이 과정의 학생이 아닙니다.");
      const [had] = await tx`select ${tx(f)}::int as v from class.carried_counts where term_id = ${t.id} and subject_id = ${sub} and student_id = ${sid}`;
      const cur = had ? had.v as number : 0;
      if (cur === v) return { ok: true, value: cur };
      if (cur !== from) return { ok: true, conflict: true, value: cur };
      const row = { term_id: t.id, subject_id: sub, student_id: sid, [f]: v, updated_by: me.email };
      await tx`insert into class.carried_counts ${tx([row])} on conflict (term_id, subject_id, student_id) do update
               set ${tx(f)} = ${v}, ver = class.carried_counts.ver + 1, updated_at = now(), updated_by = ${me.email}`;
      await log(tx, me.email, "옮겨 온 횟수 저장", { term: t.id, subject: sub, student: sid, field: f, value: v }, ws, "scores_weekly");
      await logChanges(tx, ws, me.email, [{ course_id: t.course_id, term_id: t.id, target: "carried", kind: "edit", field: f, student_id: sid, subject_id: sub, before: cur, after: v }]);
      return { ok: true, value: v };
    },
  }),
];
