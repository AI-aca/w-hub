// 온라인 진단 › 점수 직접 넣기(성적·온라인 진단 편집): 종이 시험·밖에서 본 응시의 점수를 선생님이 넣는다. 원본 saveStudentScore(대조표 C-13).
//   두 꼴: 문항별(mode 'items' — 문항마다 점수, 영역·난이도는 문항 정보로 합계) · 영역별(mode 'sections' — 영역 5칸, 난이도 점수 없음).
//   영역 만점 = 그 시험지 문항 배점 합(원본 calcMax). 만점을 넘는 점수는 거절(원본 clampQScore 는 화면에서 막음).
//   새로 만들기 = 응시 줄 하나(출처 manual, 제출함·확정) · 고치기 = 같은 줄의 점수를 바꿈(ver 확인).
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { resendOf, sameAsSent } from "../../lib/resend.ts";
import { fail } from "../../lib/util.ts";
import { textIn, verIn } from "../../lib/bank_data.ts";
import { normGrade, SECTIONS } from "../../lib/diag_calc.ts";
import { resum, syncItems } from "../../lib/diag_grade.ts";
import { attemptOf, DIAG, paperAssessment, scoreIn } from "../../lib/diag_data.ts";

interface Vals { taker_name: string; grade: string; class_name: string; test_date: string | null; mode: "items" | "sections"; items: Record<string, unknown>; sections: Record<string, unknown> }
function valsIn(v: unknown): Vals {
  if (!v || typeof v !== "object" || Array.isArray(v)) fail("입력 칸이 올바르지 않습니다.");
  const o = v as Record<string, unknown>;
  const name = textIn(o.taker_name, 40, "이름", true).trim();
  if (!name) fail("이름을 넣으세요.");
  const d = o.test_date == null || o.test_date === "" ? null : String(o.test_date);
  if (d && (!/^\d{4}-\d{2}-\d{2}$/.test(d) || isNaN(Date.parse(d)))) fail("응시일은 2026-12-17 꼴로 넣으세요.");
  const mode = o.mode === "sections" ? "sections" : "items";
  const obj = (x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? x as Record<string, unknown> : {});
  return { taker_name: name, grade: normGrade(textIn(o.grade ?? "", 10, "학년", true)), class_name: textIn(o.class_name ?? "", 40, "학급", true).trim(),
    test_date: d, mode, items: obj(o.items), sections: obj(o.sections) };
}

/** 점수 쓰기(문항별: 문항 줄마다 · 영역별: 합계 칸) */
async function writeScores(tx: Tx, attemptId: number, paper: { id: number; assessment_id: number }, v: Vals, by: string): Promise<void> {
  if (v.mode === "items") {
    const items = await syncItems(tx, paper.assessment_id, paper.id);
    const maxOf = new Map((await tx`select id::int as id, max::float8 as max, no from assess.items where id = any(${items.map((i) => i.item_id)}::bigint[])`).map((r) => [r.id as number, r]));
    await tx`delete from assess.item_scores where attempt_id = ${attemptId} and item_id <> all(${items.map((i) => i.item_id)}::bigint[])`;
    for (const it of items) {
      const m = maxOf.get(it.item_id)!;
      const s = scoreIn(v.items[String(it.question_id)], m.max as number, `${m.no}번 점수`) ?? 0;
      await tx`insert into assess.item_scores (attempt_id, item_id, score, correct, updated_by) values (${attemptId}, ${it.item_id}, ${s}, ${s >= (m.max as number)}, ${by})
               on conflict (attempt_id, item_id) do update set score = excluded.score, correct = excluded.correct, ver = assess.item_scores.ver + 1, updated_at = now(), updated_by = excluded.updated_by`;
    }
    await resum(tx, attemptId);
    return;
  }
  const mx = await tx`select section, coalesce(sum(score), 0)::float8 as m from bank.questions where paper_id = ${paper.id} group by section`;
  const maxs = Object.fromEntries(mx.map((r) => [r.section as string, r.m as number]));
  const sections: Record<string, { s: number; m: number }> = {};
  let total = 0, max = 0;
  for (const k of SECTIONS) {
    const m = maxs[k] ?? 0, s = scoreIn(v.sections[k], m, `${k} 점수`) ?? 0;
    sections[k] = { s, m }; total += s; max += m;
  }
  await tx`delete from assess.item_scores where attempt_id = ${attemptId}`;
  await tx`update assess.attempts set total_score = ${total}, max_score = ${max}, score_breakdown = ${tx.json({ sections, difficulties: {}, mode: "sections" } as never)},
           ver = ver + 1, updated_at = now() where id = ${attemptId}`;
}

export default [
  /** 새로 만들기 { client_key, paper_id, values } · 고치기 { id, ver, values } → { id } · 그사이 바뀜 { conflict } */
  defineAction({
    name: "diagManualSave", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      const v = valsIn(body.values);
      if (body.id == null || body.id === "") {
        const p = await paperAssessment(tx, ws, body.paper_id);
        const rs = await resendOf(tx, ws, "diagManualSave", body.client_key, me.email, body.was_keys);
        // 답을 못 받고 점수를 고쳐 보냈으면 앞서 들어간 기록을 고친다(같은 시험지의 것만). 그사이 지운 기록이면 새로 만든다
        const [old] = rs.had ? await tx`select ver from assess.attempts where id = ${Number(rs.had)} and assessment_id = ${p.assessment_id} and deleted_at is null for update` : [];
        if (old && !rs.fix) return { ok: true, again: true, id: Number(rs.had) };
        if (old) sameAsSent(old.ver, rs);
        const [a] = old ? await tx`update assess.attempts set taker_name = ${v.taker_name}, grade_at = ${v.grade || null}, class_name = ${v.class_name}, test_date = ${v.test_date}::date,
          updated_by = ${me.email}, updated_at = now() where id = ${Number(rs.had)} returning id::int as id` : await tx`insert into assess.attempts (assessment_id, taker_name, grade_at, class_name, status, source, test_date, submitted_at, grade_status, created_by, updated_by)
          values (${p.assessment_id}, ${v.taker_name}, ${v.grade || null}, ${v.class_name}, 'submitted', 'manual', ${v.test_date}::date, now(), 'confirmed', ${me.email}, ${me.email})
          returning id::int as id`;
        await writeScores(tx, a.id as number, p, v, me.email);
        const [now] = await tx`update assess.attempts set grade_status = 'confirmed' where id = ${a.id} returning ver`;
        await rs.keep(a.id as number, now.ver as number);
        await log(tx, me.email, old ? "진단 수동 입력 고치기" : "진단 수동 입력", { id: a.id, paper_id: p.id, mode: v.mode }, ws, DIAG);
        return { ok: true, id: a.id };
      }
      const a = await attemptOf(tx, ws, body.id, true);
      if (verIn(body.ver) !== a.ver) return { ok: true, conflict: true, id: a.id };
      if (a.status !== "submitted" || !a.paper_id) fail("제출한 응시만 고칠 수 있습니다.", 409, "not_submitted");
      if (a.source !== "manual") fail("[점수 직접 넣기]로 넣은 기록만 여기서 고칠 수 있습니다. 온라인 응시·옮겨 온 기록의 점수는 채점 관리에서 고치세요.", 409, "not_manual");
      const p = await paperAssessment(tx, ws, a.paper_id);
      await tx`update assess.attempts set taker_name = ${v.taker_name}, grade_at = ${v.grade || null}, class_name = ${v.class_name}, test_date = ${v.test_date}::date,
               updated_by = ${me.email}, updated_at = now() where id = ${a.id}`;
      await writeScores(tx, a.id, p, v, me.email);
      await tx`update assess.attempts set grade_status = 'confirmed' where id = ${a.id}`;
      await log(tx, me.email, "진단 수동 입력 고치기", { id: a.id, mode: v.mode }, ws, DIAG);
      return { ok: true, id: a.id };
    },
  }),
];
