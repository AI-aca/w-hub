// 실전특강 › 성적 › 학생 리포트에 더하는 것(총괄 짜임 승인 12-20, migration 0044): 실행 계획(class.report_plans — 학생 × 차수마다 최대 3줄) · 리포트 발송 기록(class.sends kind report).
// 리포트 본문 계산은 그대로 weekly/report.ts reportData(3회씩 묶는 차수). 이 파일은 손으로 적는 칸만 맡는다.
// 실행 계획 칸 저장: 칸 하나씩(제목 · 학원에서 할 일 · 가정에서 할 일 · 목표, from 충돌) — 성적 영역 editor. 발송 기록 저장은 syllabus.ts sendSave(kind report).
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { termOf } from "../../lib/scope.ts";
import { same } from "../../lib/class_change.ts";
import { fail, numIn, str, strIn, uuidIn } from "../../lib/util.ts";
import { sendsOf } from "./syllabus.ts";

/** 실행 계획 칸: 화면 이름 · 저장 한도(migration 0044 검사와 같음) */
export const PLAN_FIELDS = { title: ["제목은", 40], academy: ["학원에서 할 일은", 300], home: ["가정에서 할 일은", 300], goal: ["목표는", 120] } as const;
type PlanField = keyof typeof PLAN_FIELDS;

export default [
  /** 한 학기 · 한 차수의 실행 계획 줄 · 리포트 발송 기록(학생마다) */
  defineAction({
    name: "reportExtra", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const t = await termOf(tx, ws, body.term_id);
      const k = numIn(body.k, "차수");
      const plans = await tx`select student_id::text as student_id, line, title, academy, home, goal, ver from class.report_plans
                             where term_id = ${t.id} and k = ${k} order by student_id, line`;
      return { ok: true, plans, sends: (await sendsOf(tx, t.id, "report")).filter((s) => Number(s.k) === k) };
    },
  }),

  /** 실행 계획 칸 하나: { term_id, student_id, k, line(1~3), field, value, from } → { ver, value } 또는 { conflict, value }. 넷 다 비면 줄을 지운다 */
  defineAction({
    name: "reportPlanSave", who: { area: "scores_weekly", need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const sid = uuidIn(body.student_id, "학생");
      const k = numIn(body.k, "차수"), line = numIn(body.line, "줄");
      if (k < 0 || k > 9) fail("차수가 올바르지 않습니다.");
      if (line < 1 || line > 3) fail("실행 계획은 3줄까지입니다.");
      const [e] = await tx`select 1 from class.enrollments where course_id = ${t.course_id} and student_id = ${sid}`;
      if (!e) fail("이 과정의 학생이 아닙니다.");
      const f = String(body.field ?? "") as PlanField;
      if (!(f in PLAN_FIELDS)) fail("제목 · 학원 · 가정 · 목표 칸만 고칠 수 있습니다.");
      await tx`select pg_advisory_xact_lock(hashtext(${`class-plan|${t.id}|${sid}|${k}|${line}`}))`;
      const [cur] = await tx`select title, academy, home, goal, ver from class.report_plans where term_id = ${t.id} and student_id = ${sid} and k = ${k} and line = ${line}`;
      const now = cur ? String(cur[f]) : "";
      const [what, max] = PLAN_FIELDS[f];
      const val = strIn(body.value, max, what, now);
      if (same(now, val)) return { ok: true, ver: Number(cur?.ver ?? 0), value: now };
      if ("from" in body && !same(now, str(body.from, Infinity))) return { ok: true, conflict: true, value: now, ver: Number(cur?.ver ?? 0) };
      let ver = 0;
      if (cur) {
        const next = { title: String(cur.title), academy: String(cur.academy), home: String(cur.home), goal: String(cur.goal), [f]: val };
        if (Object.values(next).every((v) => v === "")) await tx`delete from class.report_plans where term_id = ${t.id} and student_id = ${sid} and k = ${k} and line = ${line}`;
        else ver = Number((await tx`update class.report_plans set ${tx({ [f]: val })}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                                    where term_id = ${t.id} and student_id = ${sid} and k = ${k} and line = ${line} returning ver`)[0].ver);
      } else {
        await tx`insert into class.report_plans ${tx({ term_id: t.id, student_id: sid, k, line, [f]: val, updated_by: me.email })}`;
        ver = 1;
      }
      await log(tx, me.email, "리포트 실행 계획 저장", { term_id: t.id, k, line, field: f }, ws, "scores_weekly");
      return { ok: true, ver, value: val };
    },
  }),
];
