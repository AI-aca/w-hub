// 실전특강 › 수업 › 진도·계획의 수업 계획서 · 학부모 안내장(총괄 짜임 승인 12-20, migration 0044) + 발송 기록(리포트 · 안내장이 함께 쓰는 class.sends).
// 수업 계획서(class.syllabus, 학기 × 과목): 글 칸 넷(목표 · 내용 · 정규 수업과 다른 점 · 안내장 요약). 칸 하나씩 저장(진도와 같은 칸 길 — field · value · from, 충돌이면 conflict).
//   고치기: 수업 editor. 강사 연결이 있고 그 학기에 맡은 칸이 있는 계정은 자기가 맡은 과목만(teacherScope — 진도와 같은 담당 규칙).
// 안내장 손글(class.letter_texts, 과정마다 overview · rules · notice): 수업 admin 만 고침. 처음 값은 비어 있다(기관 이름이 든 글을 코드에 두지 않음).
// 발송 기록(class.sends, kind report · letter): 학생 × 기간(k, 안내장은 0)마다 보낸 날 · 메모. 보낸 날을 넣으면 보낸 사람 = 넣은 계정. 칸 하나씩 저장.
// 사람은 이름으로 돌려준다(이메일은 보내지 않음).
import type { Tx } from "../../lib/db.ts";
import { K_MAX } from "../../lib/report_periods.ts";
import { log } from "../../lib/audit.ts";
import { type AreaAccess, ROLE_RANK } from "../../lib/perm.ts";
import type { Me } from "../../lib/auth.ts";
import { defineAction } from "../../lib/registry.ts";
import { courseOf, termOf, ymdDate } from "../../lib/scope.ts";
import { mustOwn, same, teacherScope } from "../../lib/class_change.ts";
import { fail, numIn, str, strIn, uuidIn } from "../../lib/util.ts";
import { GUIDE_DEF, GUIDE_MAX, guideSlots, guideTexts } from "../../lib/send_guide.ts";
import { splitOn } from "../../lib/class_sci.ts";
import { membersOf } from "../../lib/class_on.ts";
import { trackOf } from "../../lib/class_track.ts";

/** 수업 계획서 칸: 화면 이름 · 저장 한도(권장 글자 수의 두 배 — 권장은 화면에서 보여 줌) */
export const SYL_FIELDS = { goal: ["목표는", 140], content: ["내용은", 260], diff: ["정규 수업과 다른 점은", 260], summary: ["학부모 안내장에 나갈 한 줄은", 160] } as const;
type SylField = keyof typeof SYL_FIELDS;
// plan_diff(계획 개요의 '작년과 달라지는 점') · tt_rules(시간표 요약의 운영 원칙) — 0044 로 더한 칸(총괄 항목 175). 같은 저장 길 · 같은 권한(수업 admin)
const PARTS = ["overview", "rules", "notice", "plan_diff", "tt_rules"] as const;
const isAdmin = (me: Me, acc: AreaAccess | null) => me.is_owner || (!!acc && ROLE_RANK[acc.role] >= ROLE_RANK.admin);

async function subjectOf(tx: Tx, courseId: number, id: unknown): Promise<{ id: number; name: string }> {
  const [s] = await tx`select id::int as id, name from class.subjects where id = ${numIn(id, "과목")} and course_id = ${courseId}`;
  if (!s) fail("이 과정의 과목이 아닙니다.", 404, "not_found");
  return s as { id: number; name: string };
}

/** 발송 기록 목록(한 학기 · 한 종류) — 리포트 화면도 이것을 쓴다. 수학 반과 과학 반을 따로 두는 과정(0060)은 줄마다 보낸 날의 과학 반(같거나 안 보냈으면 빈 값) */
export async function sendsOf(tx: Tx, t: { id: number; course_id: number }, kind: "report" | "letter") {
  const rows = await tx`select s.student_id::text as student_id, s.k, s.sent_on::text as sent_on, coalesce(u.name, '') as sent_by, s.note, s.guide, s.ver
                  from class.sends s left join core.users u on u.email = s.sent_by where s.term_id = ${t.id} and s.kind = ${kind} order by s.student_id, s.k`;
  if (!(await splitOn(tx, t.course_id))) return rows;
  const tr = trackOf(await membersOf(tx, t.course_id));
  return rows.map((r) => ({ ...r, sci_class_id: (r.sent_on ? tr.sciMark(r.student_id as string, r.sent_on as string).sci_class_id : null) ?? null }) as typeof r);
}

export default [
  /** 수업 계획서(과목마다) · 안내장 손글 · 안내장 발송 기록. can = 이 과목 카드를 고칠 수 있는가, admin = 안내장 손글을 고칠 수 있는가 */
  defineAction({
    name: "syllabusList", who: { area: "class", need: "viewer" },
    run: async ({ tx, ws, body, me, access }) => {
      const t = await termOf(tx, ws, body.term_id);
      const editor = me.is_owner || (!!access && ROLE_RANK[access.role] >= ROLE_RANK.editor);
      const sc = editor ? await teacherScope(tx, ws, me, access, { term_id: t.id }) : null;
      const mineSub = new Set(sc ? [...sc.cells].map((k) => Number(k.split(":")[1])) : []);
      const subs = await tx`
        select s.id::int as id, s.name, s.category, coalesce(y.goal, '') as goal, coalesce(y.content, '') as content, coalesce(y.diff, '') as diff,
               coalesce(y.summary, '') as summary, coalesce(y.ver, 0) as ver, y.updated_at, coalesce(u.name, '') as updated_name,
               coalesce((select array_agg(distinct f.name order by f.name) from (
                   select c.staff_id from class.session_cells c join class.sessions x on x.id = c.session_id where x.term_id = ${t.id} and c.subject_id = s.id and c.staff_id is not null
                   union select c.staff_id from class.slot_cells c join class.slots x on x.id = c.slot_id where x.term_id = ${t.id} and c.subject_id = s.id and c.staff_id is not null
                 ) z join org.staff f on f.id = z.staff_id), '{}') as teachers
        from class.subjects s left join class.syllabus y on y.term_id = ${t.id} and y.subject_id = s.id left join core.users u on u.email = y.updated_by
        where s.course_id = ${t.course_id} and s.active order by s.sort, s.id`;
      const texts = await tx`select part, body, ver from class.letter_texts where course_id = ${t.course_id}`;
      return {
        ok: true, admin: isAdmin(me, access),
        subjects: subs.map((s) => ({ ...s, can: editor && (!sc || mineSub.has(s.id as number)) })),
        texts: Object.fromEntries(PARTS.map((p) => { const r = texts.find((x) => x.part === p); return [p, { body: r ? String(r.body) : "", ver: r ? Number(r.ver) : 0 }]; })),
        guide: await guideTexts(tx, t.course_id, t.id),
        sends: await sendsOf(tx, t, "letter"),
      };
    },
  }),

  /** 수업 계획서 칸 하나 저장: { term_id, subject_id, field, value, from } → { ver, value } 또는 { conflict, value } */
  defineAction({
    name: "syllabusSave", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      const t = await termOf(tx, ws, body.term_id);
      const s = await subjectOf(tx, t.course_id, body.subject_id);
      const f = String(body.field ?? "") as SylField;
      if (!(f in SYL_FIELDS)) fail("목표 · 내용 · 다른 점 · 요약 칸만 고칠 수 있습니다.");
      const sc = await teacherScope(tx, ws, me, access, { term_id: t.id });
      if (sc) mustOwn([...sc.cells].some((k) => Number(k.split(":")[1]) === s.id));
      await tx`select pg_advisory_xact_lock(hashtext(${`class-syl|${t.id}|${s.id}`}))`; // 같은 과목 칸 저장은 차례로(줄이 아직 없을 때도)
      const [cur] = await tx`select goal, content, diff, summary, ver from class.syllabus where term_id = ${t.id} and subject_id = ${s.id}`;
      const now = cur ? String(cur[f]) : "";
      const [what, max] = SYL_FIELDS[f];
      const val = strIn(body.value, max, what, now);
      if (same(now, val)) return { ok: true, ver: Number(cur?.ver ?? 0), value: now };
      if ("from" in body && !same(now, str(body.from, Infinity))) return { ok: true, conflict: true, value: now, ver: Number(cur?.ver ?? 0) };
      let ver: number;
      if (cur) {
        const [x] = await tx`update class.syllabus set ${tx({ [f]: val })}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                             where term_id = ${t.id} and subject_id = ${s.id} returning ver`;
        ver = Number(x.ver);
      } else {
        await tx`insert into class.syllabus ${tx({ term_id: t.id, subject_id: s.id, [f]: val, updated_by: me.email })}`;
        ver = 1;
      }
      await log(tx, me.email, "수업 계획서 저장", { term_id: t.id, subject_id: s.id, field: f }, ws, "class");
      return { ok: true, ver, value: val };
    },
  }),

  /** 안내장 손글 칸 하나(admin): { course_id, part, value, from } */
  defineAction({
    name: "letterTextSave", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      if (!isAdmin(me, access)) fail("안내장 글은 부원장 · 원장만 고칩니다.", 403, "forbidden");
      const cid = await courseOf(tx, ws, body.course_id);
      const part = String(body.part ?? "");
      if (!(PARTS as readonly string[]).includes(part)) fail("운영 개요 · 학생 관리 원칙 · 안내 사항 · 작년과 달라지는 점 · 운영 원칙 칸만 고칠 수 있습니다.");
      await tx`select pg_advisory_xact_lock(hashtext(${`class-letter|${cid}|${part}`}))`;
      const [cur] = await tx`select body, ver from class.letter_texts where course_id = ${cid} and part = ${part}`;
      const now = cur ? String(cur.body) : "";
      const val = strIn(body.value, 3000, "안내장 글은", now);
      if (same(now, val)) return { ok: true, ver: Number(cur?.ver ?? 0), value: now };
      if ("from" in body && !same(now, str(body.from, Infinity))) return { ok: true, conflict: true, value: now, ver: Number(cur?.ver ?? 0) };
      const [x] = await tx`insert into class.letter_texts (course_id, part, body, updated_by) values (${cid}, ${part}, ${val}, ${me.email})
                           on conflict (course_id, part) do update set body = excluded.body, ver = class.letter_texts.ver + 1, updated_at = now(), updated_by = excluded.updated_by returning ver`;
      await log(tx, me.email, "안내장 글 저장", { course_id: cid, part }, ws, "class");
      return { ok: true, ver: Number(x.ver), value: val };
    },
  }),

  /** 리포트 자동 안내 문구의 틀 하나(admin, 0050): { course_id, term_id(없으면 과정 틀), value, from }. 빈 글 = 과정 틀은 처음 문구로, 학기 틀은 과정 틀을 따르게(줄을 없앤다) */
  defineAction({
    name: "guideTextSave", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      if (!isAdmin(me, access)) fail("안내 문구 틀은 부원장 · 원장만 고칩니다.", 403, "forbidden");
      const cid = await courseOf(tx, ws, body.course_id), t = body.term_id ? await termOf(tx, ws, body.term_id) : null;
      if (t && t.course_id !== cid) fail("이 과정의 학기가 아닙니다.", 404, "not_found");
      const base = t ? "" : GUIDE_DEF, tid = t?.id ?? null;
      await tx`select pg_advisory_xact_lock(hashtext(${`class-guide|${cid}|${tid ?? 0}`}))`;
      const [cur] = await tx`select id, body, ver from class.guide_texts where course_id = ${cid} and term_id is not distinct from ${tid}::bigint`;
      const now = cur ? String(cur.body) : base;
      const val = strIn(body.value, GUIDE_MAX, "안내 문구 틀은", now) || base;
      if (same(now, val)) return { ok: true, ver: Number(cur?.ver ?? 0), value: now };
      if ("from" in body && !same(now, str(body.from, Infinity))) return { ok: true, conflict: true, value: now, ver: Number(cur?.ver ?? 0) };
      guideSlots(val);
      if (val === base) await tx`delete from class.guide_texts where id = ${cur.id}`;
      else if (cur) await tx`update class.guide_texts set body = ${val}, ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${cur.id}`;
      else await tx`insert into class.guide_texts (course_id, term_id, body, updated_by) values (${cid}, ${tid}, ${val}, ${me.email})`;
      await log(tx, me.email, "안내 문구 틀 저장", { course_id: cid, term_id: tid, from: now, to: val }, ws, "class");
      return { ok: true, ver: Number(cur?.ver ?? 0) + 1, value: val };
    },
  }),

  /** 발송 기록 칸 하나: { term_id, student_id, kind, k, field: sent_on | note | guide(안내 문구, 0050), value, from }. 보낸 날을 넣으면 보낸 사람 = 이 계정, 비우면 보낸 사람도 비움.
   *  guide 는 null 이 자동 문구(틀을 채운 글), 글(빈 글도)이 손으로 고친 글: value null = 자동으로 되돌림, from null = 자동이던 줄 */
  defineAction({
    name: "sendSave", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const sid = uuidIn(body.student_id, "학생");
      const kind = body.kind === "report" ? "report" : body.kind === "letter" ? "letter" : fail("리포트 · 안내장 가운데 고르세요.");
      const k = kind === "letter" ? 0 : numIn(body.k, "리포트 번호", 0);
      if (k < 0 || k > K_MAX) fail("리포트 번호가 올바르지 않습니다.");
      const [e] = await tx`select 1 from class.enrollments where course_id = ${t.course_id} and student_id = ${sid}`;
      if (!e) fail("이 과정의 학생이 아닙니다.");
      const f = String(body.field ?? "");
      if (f !== "sent_on" && f !== "note" && f !== "guide") fail("보낸 날 · 메모 · 안내 문구 칸만 고칠 수 있습니다.");
      await tx`select pg_advisory_xact_lock(hashtext(${`class-send|${t.id}|${sid}|${kind}|${k}`}))`;
      const [cur] = await tx`select sent_on::text as sent_on, note, guide, ver from class.sends where term_id = ${t.id} and student_id = ${sid} and kind = ${kind} and k = ${k}`;
      if (f === "guide") {
        const old = (cur?.guide ?? null) as string | null, next = body.value == null ? null : strIn(body.value, 1000, "안내 문구는", old);
        if (old === next) return { ok: true, ver: Number(cur?.ver ?? 0), value: old };
        if ("from" in body && old !== (body.from == null ? null : str(body.from, Infinity))) return { ok: true, conflict: true, value: old, ver: Number(cur?.ver ?? 0) };
        const [x] = await tx`insert into class.sends ${tx({ term_id: t.id, student_id: sid, kind, k, guide: next, updated_by: me.email })}
                             on conflict (term_id, student_id, kind, k) do update set guide = excluded.guide, ver = class.sends.ver + 1, updated_at = now(), updated_by = excluded.updated_by returning ver`;
        await log(tx, me.email, next === null ? "안내 문구 자동으로 되돌림" : "안내 문구 고침", { term_id: t.id, k, field: f }, ws, "class");
        return { ok: true, ver: Number(x.ver), value: next };
      }
      const now = cur ? String(cur[f] ?? "") : "";
      const val = f === "note" ? strIn(body.value, 200, "메모는", now) : body.value ? ymdDate(body.value) : "";
      if (same(now, val)) return { ok: true, ver: Number(cur?.ver ?? 0), value: now };
      if ("from" in body && !same(now, str(body.from, Infinity))) return { ok: true, conflict: true, value: now, ver: Number(cur?.ver ?? 0) };
      const v = f === "note" ? { note: val } : { sent_on: val || null, sent_by: val ? me.email : "" };
      const [x] = cur
        ? await tx`update class.sends set ${tx(v)}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                   where term_id = ${t.id} and student_id = ${sid} and kind = ${kind} and k = ${k} returning ver`
        : await tx`insert into class.sends ${tx({ term_id: t.id, student_id: sid, kind, k, ...v, updated_by: me.email })} returning ver`;
      await log(tx, me.email, kind === "report" ? "리포트 발송 기록" : "안내장 발송 기록", { term_id: t.id, k, field: f }, ws, "class");
      const [nm] = await tx`select coalesce((select name from core.users where email = s.sent_by), '') as sent_by from class.sends s
                            where term_id = ${t.id} and student_id = ${sid} and kind = ${kind} and k = ${k}`;
      return { ok: true, ver: Number(x.ver), value: val, sent_by: nm?.sent_by ?? "" };
    },
  }),
];
