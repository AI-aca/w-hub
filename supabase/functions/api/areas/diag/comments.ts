// 온라인 진단 › 성적표 코멘트(성적·온라인 진단 편집): 종합 · 영역별 5 · 기타사항. 원본 학생DB 30~32열 · generateOverallComment·generateSectionComments.
//   선생님이 고쳐 쓰기(source teacher) · AI 로 만들기(source ai — 지시문 ai.prompts 영역 diag 의 overall·section, 없으면 까닭을 알림).
//   AI 를 기다리는 동안 DB 연결을 잡지 않는다(after 훅). AI 로 만들면 그 응시의 종합·영역 코멘트를 새 글로 바꾼다(기타사항은 그대로).
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail } from "../../lib/util.ts";
import { oneOf, textIn } from "../../lib/bank_data.ts";
import { SECTIONS } from "../../lib/diag_calc.ts";
import { afterAi, aiComments } from "../../lib/diag_ai.ts";
import { attemptOf, DIAG, reportOf } from "../../lib/diag_data.ts";

const listOf = async (tx: Tx, id: number) => (await tx`select kind, section, body, source, ver from assess.attempt_comments where attempt_id = ${id} order by kind, section`).map((c) => ({ ...c }));

export default [
  /** 고쳐 쓰기: { attempt_id, kind('overall'|'section'|'note'), section?, body, ver?(있던 글이면) } → comments · 그사이 바뀜 { conflict } */
  defineAction({
    name: "diagCommentSave", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      const a = await attemptOf(tx, ws, body.attempt_id, true);
      const kind = oneOf(body.kind, ["overall", "section", "note"] as const, "코멘트 종류");
      const section = kind === "section" ? oneOf(body.section, SECTIONS, "영역") : "";
      const text = textIn(body.body ?? "", 10000, "코멘트");
      const [cur] = await tx`select id, ver from assess.attempt_comments where attempt_id = ${a.id} and kind = ${kind} and section = ${section} for update`;
      if (cur && Number(body.ver) !== cur.ver) return { ok: true, conflict: true, comments: await listOf(tx, a.id) };
      if (!cur && body.ver != null && body.ver !== "" && Number(body.ver) !== 0) return { ok: true, conflict: true, comments: await listOf(tx, a.id) };
      if (cur) await tx`update assess.attempt_comments set body = ${text}, source = 'teacher', model = '', ver = ver + 1, updated_by = ${me.email}, updated_at = now() where id = ${cur.id}`;
      else {
        const r = await tx`insert into assess.attempt_comments (attempt_id, kind, section, body, source, updated_by) values (${a.id}, ${kind}, ${section}, ${text}, 'teacher', ${me.email})
          on conflict (attempt_id, kind, section) do nothing returning id`;
        if (!r.length) return { ok: true, conflict: true, comments: await listOf(tx, a.id) };
      }
      await log(tx, me.email, "진단 코멘트 고치기", { id: a.id, kind, section }, ws, DIAG);
      return { ok: true, comments: await listOf(tx, a.id) };
    },
  }),

  /** AI 로 만들기: { attempt_id } → comments(종합·영역 5 새 글) · AI 를 쓸 수 없으면 409 와 까닭 */
  defineAction({
    name: "diagCommentAi", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      const a = await attemptOf(tx, ws, body.attempt_id);
      if (a.status !== "submitted" || a.total_score == null) fail("점수가 있는 응시만 코멘트를 만들 수 있습니다.", 409, "not_graded");
      const r = await reportOf(tx, ws, a);
      await log(tx, me.email, "진단 AI 코멘트 만들기", { id: a.id }, ws, DIAG);
      return {
        id: a.id, by: me.email,
        data: { grade: r.attempt.grade, total: r.attempt.total, max: r.attempt.max, overall: r.overall, sections: r.sections, difficulties: r.difficulties,
          wrong: r.items.filter((i) => i.correct === false).map((i) => ({ no: i.no, section: i.section, sub_type: i.sub_type, difficulty: i.difficulty })) },
      };
    },
    after: async (prep, { ws }) => {
      const p = prep as { id: number; by: string; data: unknown };
      const out = await aiComments(ws, p.data, Date.now() + 120_000);
      if ("error" in out) fail(out.error, 409, "ai_off");
      const c = out as { overall: string; sections: Partial<Record<string, string>>; model: string };
      return await afterAi(async (tx) => {
        const put = async (kind: string, section: string, text: string) => {
          await tx`insert into assess.attempt_comments (attempt_id, kind, section, body, source, model, updated_by) values (${p.id}, ${kind}, ${section}, ${text}, 'ai', ${c.model}, ${p.by})
            on conflict (attempt_id, kind, section) do update set body = excluded.body, source = 'ai', model = excluded.model, ver = assess.attempt_comments.ver + 1,
            updated_by = excluded.updated_by, updated_at = now()`;
        };
        if (c.overall) await put("overall", "", c.overall);
        for (const k of SECTIONS) if (c.sections[k]) await put("section", k, c.sections[k]!);
        return { ok: true, comments: await listOf(tx, p.id) };
      });
    },
  }),
];
