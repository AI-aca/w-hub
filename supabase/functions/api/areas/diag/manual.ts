// 온라인 진단 › 점수 직접 넣기(성적·온라인 진단 편집): 종이 시험·밖에서 본 응시의 점수를 선생님이 넣는다. 원본 saveStudentScore(대조표 C-13).
//   두 꼴: 문항별(mode 'items' — 문항마다 점수, 영역·난이도는 문항 정보로 합계) · 영역별(mode 'sections' — 영역 5칸, 난이도 점수 없음).
//   영역 만점 = 그 시험지 문항 배점 합(원본 calcMax). 만점을 넘는 점수는 거절(원본 clampQScore 는 화면에서 막음).
//   새로 만들기 = 응시 줄 하나(출처 manual, 제출함·확정) · 고치기 = 같은 줄의 점수를 바꿈(ver 확인).
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { resendOf, sameAsSent } from "../../lib/resend.ts";
import { fail, numIn } from "../../lib/util.ts";
import { textIn, verIn } from "../../lib/bank_data.ts";
import { normGrade, SECTIONS } from "../../lib/diag_calc.ts";
import { resum, syncItems } from "../../lib/diag_grade.ts";
import { attemptOf, DIAG, paperAssessment, scoreIn, testDateIn } from "../../lib/diag_data.ts";
import { lockForRename, renameLink } from "../../lib/diag_rename.ts";

interface Vals { taker_name: string; grade: string; class_name: string; test_date: string | null; mode: "items" | "sections"; items: Record<string, unknown>; sections: Record<string, unknown> }
function valsIn(v: unknown): Vals {
  if (!v || typeof v !== "object" || Array.isArray(v)) fail("입력 칸이 올바르지 않습니다.");
  const o = v as Record<string, unknown>;
  const name = textIn(o.taker_name, 40, "이름", true).trim();
  if (!name) fail("이름을 넣으세요.");
  const d = testDateIn(o.test_date);
  const mode = o.mode === "sections" ? "sections" : "items";
  const obj = (x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? x as Record<string, unknown> : {});
  return { taker_name: name, grade: normGrade(textIn(o.grade ?? "", 10, "학년", true)), class_name: textIn(o.class_name ?? "", 40, "학급", true).trim(),
    test_date: d, mode, items: obj(o.items), sections: obj(o.sections) };
}

/** 고칠 때 보낸 점수가 이미 든 점수와 모두 같은가(이름·학급·응시일만 고침).
 *  같으면 점수를 다시 쓰지 않는다 — 다시 쓰면 지금 시험지의 문항·배점으로 맞춰져, 그사이 문항을 지웠거나 배점을 고친 시험지에서는 이름만 고쳐도 총점이 바뀐다.
 *  지운 문항의 점수는 화면이 보낼 수 없으므로 견주지 않는다 */
async function sameScores(tx: Tx, attemptId: number, v: Vals): Promise<boolean> {
  const same = (sent: unknown, had: number) => (sent == null || sent === "" ? 0 : Number(sent)) === had; // 빈 칸은 0점
  const rows = await tx`select i.bank_question_id::int as q, s.score::float8 as score from assess.item_scores s join assess.items i on i.id = s.item_id where s.attempt_id = ${attemptId}`;
  if (v.mode === "items") {
    const had = new Set(rows.filter((r) => r.q != null).map((r) => String(r.q)));
    if (!rows.length || Object.entries(v.items).some(([k, s]) => s != null && s !== "" && !had.has(k))) return false; // 새 문항에 넣은 점수가 있음
    return rows.every((r) => r.score != null && (r.q == null || same(v.items[String(r.q)], r.score as number)));
  }
  const [a] = await tx`select score_breakdown as b from assess.attempts where id = ${attemptId}`;
  const b = a.b as { mode?: string; sections?: Record<string, { s: number }> } | null;
  return !rows.length && b?.mode === "sections" && SECTIONS.every((k) => same(v.sections[k], Number(b.sections?.[k]?.s ?? 0)));
}

/** 보낸 점수의 총점(넣기 전에 셈). 점수 꼴과 만점 확인은 writeScores 와 같음 */
async function totalOf(tx: Tx, paperId: number, v: Vals): Promise<number> {
  if (v.mode === "items") {
    const qs = await tx`select id::int as id, no, score::float8 as max from bank.questions where paper_id = ${paperId} order by no, id`;
    return qs.reduce((a, q) => a + (scoreIn(v.items[String(q.id)], q.max as number, `${q.no}번 점수`) ?? 0), 0);
  }
  const mx = new Map((await tx`select section, sum(score)::float8 as m from bank.questions where paper_id = ${paperId} group by section`).map((r) => [r.section as string, r.m as number]));
  return SECTIONS.reduce((a, k) => a + (scoreIn(v.sections[k], mx.get(k) ?? 0, `${k} 점수`) ?? 0), 0);
}
/** 이 시험지에 이름 · 응시일 · 총점이 모두 같은 살아 있는 기록: 마지막에 넣은 것과 건수(없으면 null). 이름이 같은 다른 학생이 같은 점수일 수 있어 막지 않고 묻는다 */
async function sameRecord(tx: Tx, p: { id: number; assessment_id: number }, v: Vals): Promise<{ grade: string; class_name: string; at: string; n: number } | null> {
  const [r] = await tx`select coalesce(grade_at, '') as grade, class_name, coalesce(submitted_at, created_at) as at, count(*) over ()::int as n from assess.attempts
    where assessment_id = ${p.assessment_id} and deleted_at is null and taker_name = ${v.taker_name} and test_date is not distinct from ${v.test_date}::date
      and total_score = ${await totalOf(tx, p.id, v)} order by 3 desc, id desc limit 1`;
  return r ? { grade: r.grade as string, class_name: r.class_name as string, at: (r.at as Date).toISOString(), n: r.n as number } : null;
}

/** 화면이 점수를 칠 때 보던 문항(문항별 { 문항 번호: 배점 } · 영역별 { 영역: 만점 })이 지금 시험지와 다른가.
 *  다르면 보지 못한 문항이 말없이 0점이 되거나 뺀 문항에 친 점수가 말없이 버려진다. 보내지 않는 옛 화면 · 문항을 볼 권한이 없는 화면은 견주지 않는다 */
async function paperMoved(tx: Tx, paperId: number, v: Vals, seen: unknown): Promise<boolean> {
  if (seen == null) return false;
  if (typeof seen !== "object" || Array.isArray(seen)) fail("보던 문항 칸이 올바르지 않습니다.");
  const now = v.mode === "items" ? await tx`select id::text as k, score::float8 as m from bank.questions where paper_id = ${paperId}`
    : await tx`select section as k, sum(score)::float8 as m from bank.questions where paper_id = ${paperId} group by section having sum(score) > 0`;
  const had = new Map(Object.entries(seen as Record<string, unknown>).filter(([, m]) => v.mode === "items" || Number(m) > 0).map(([k, m]) => [k, Number(m)]));
  return now.length !== had.size || now.some((q) => had.get(q.k as string) !== q.m);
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

/** 그사이 문항이 바뀜: 넣지 않고, 화면이 새 문항을 불러와 점수를 다시 보게 한다 */
const itemsMoved = () => {
  return { ok: true, need_ack: true, ask_items: true };
};
/** 이미 넣은 기록 고치기: 점수를 고치지 않았으면 점수는 두고 판만 올린다 */
async function rewrite(tx: Tx, attemptId: number, paper: { id: number; assessment_id: number }, v: Vals, by: string): Promise<void> {
  if (await sameScores(tx, attemptId, v)) await tx`update assess.attempts set ver = ver + 1 where id = ${attemptId}`;
  else await writeScores(tx, attemptId, paper, v, by);
}

export default [
  /** 아래 need_ack = 저장하지 않고 되물음(화면 api.ts notSaved 가 저장 안 됨으로 셈 — 앞서 안 된 저장의 붉은 알림을 거두지 않게). 응시 기록 고치기 · 학급 목록 저장의 물음도 같음
   *  seen = 점수를 칠 때 보던 문항의 배점(또는 영역 만점): 그사이 문항이 바뀌었으면 { ask_items }(새로 넣기 · 점수를 고치는 고치기)
   *  새로 만들기 { client_key, was_keys?, same_student?, dup_ok?, seen?, paper_id, values } → { id } 또는 { ask_same, had }(답 못 받은 앞 기록이 이름만 같음) · { ask_dup }(dup_ok: false 를 보냈고 이름 · 응시일 · 총점이 같은 기록이 이미 있음 — 그래도 넣으면 같은 열쇠로 dup_ok: true. 보내지 않는 옛 화면은 물음을 모르므로 묻지 않음) · 고치기 { id, ver, paper_id?(화면에 고른 시험지 — 그 기록의 시험지가 아니면 막음), values, link?, seen? } → { id } 또는 { ask_link }(이은 응시의 이름을 다른 사람으로 — lib/diag_rename.ts) · 그사이 바뀜 { conflict } */
  defineAction({
    name: "diagManualSave", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      const v = valsIn(body.values);
      if (body.id == null || body.id === "") {
        const p = await paperAssessment(tx, ws, body.paper_id);
        const rs = await resendOf(tx, ws, "diagManualSave", body.client_key, me.email, body.was_keys);
        // 답을 못 받고 점수를 고쳐 보냈으면 앞서 들어간 기록을 고친다(같은 시험지의 것만). 그사이 지운 기록이면 새로 만든다
        const [old] = rs.had ? await tx`select ver, grade_at, class_name, total_score::float8 as total from assess.attempts where id = ${Number(rs.had)} and assessment_id = ${p.assessment_id} and deleted_at is null for update` : [];
        if (old && !rs.fix) return { ok: true, again: true, id: Number(rs.had) };
        if (old) sameAsSent(old.ver, rs);
        else if ((await tx`select deleted_at from bank.papers where id = ${p.id}`)[0].deleted_at) fail("삭제한 시험지에는 점수를 새로 넣을 수 없습니다."); // 입장 코드 발급과 같은 규칙. 이미 넣은 기록 고치기는 됨
        // 이름은 같은데 학년 · 학급이 다르면 이름이 같은 다른 학생일 수 있다 — 고치지 않고 화면이 묻게 한다(같은 학생이면 same_student 로 다시 보냄)
        if (old && body.same_student !== true && ((old.grade_at ?? "") !== v.grade || old.class_name !== v.class_name)) return { ok: true, need_ack: true, ask_same: true, had: { grade: old.grade_at ?? "", class_name: old.class_name, total: old.total } };
        if (!(old && await sameScores(tx, Number(rs.had), v)) && await paperMoved(tx, p.id, v, body.seen)) return itemsMoved();
        const ask_dup = !old && body.dup_ok === false ? await sameRecord(tx, p, v) : null;
        if (ask_dup) return { ok: true, need_ack: true, ask_dup };
        const [a] = old ? await tx`update assess.attempts set taker_name = ${v.taker_name}, grade_at = ${v.grade || null}, class_name = ${v.class_name}, test_date = ${v.test_date}::date,
          updated_by = ${me.email}, updated_at = now() where id = ${Number(rs.had)} returning id::int as id` : await tx`insert into assess.attempts (assessment_id, taker_name, grade_at, class_name, status, source, test_date, submitted_at, grade_status, created_by, updated_by)
          values (${p.assessment_id}, ${v.taker_name}, ${v.grade || null}, ${v.class_name}, 'submitted', 'manual', ${v.test_date}::date, now(), 'confirmed', ${me.email}, ${me.email})
          returning id::int as id`;
        await (old ? rewrite : writeScores)(tx, a.id as number, p, v, me.email);
        const [now] = await tx`update assess.attempts set grade_status = 'confirmed' where id = ${a.id} returning ver`;
        await rs.keep(a.id as number, now.ver as number);
        await log(tx, me.email, old ? "진단 수동 입력 고치기" : "진단 수동 입력", { id: a.id, paper_id: p.id, mode: v.mode }, ws, DIAG);
        return { ok: true, id: a.id };
      }
      await lockForRename(tx, ws, body.link);
      const a = await attemptOf(tx, ws, body.id, true);
      // 화면에 고른 시험지(paper_id)와 다른 시험지의 기록이면 막는다 — 시험지를 바꾼 화면에서 앞 학생의 기록을 고치지 않게. 보내지 않는 옛 화면은 전처럼
      if (body.paper_id != null && numIn(body.paper_id, "시험지") !== a.paper_id) fail("고르신 시험지의 기록이 아니어서 저장하지 않았습니다. 그 기록의 시험지를 고르고 [고치기]를 다시 눌러 주세요.", 409, "other_paper");
      if (verIn(body.ver) !== a.ver) return { ok: true, conflict: true, id: a.id };
      if (a.status !== "submitted" || !a.paper_id) fail("제출한 응시만 고칠 수 있습니다.", 409, "not_submitted");
      if (a.source !== "manual") fail("[점수 직접 넣기]로 넣은 기록만 여기서 고칠 수 있습니다. 온라인 응시·옮겨 온 기록의 점수는 채점 관리에서 고치세요.", 409, "not_manual");
      if (!(await sameScores(tx, a.id, v)) && await paperMoved(tx, a.paper_id as number, v, body.seen)) return itemsMoved();
      const ask_link = await renameLink(tx, { ws, id: a.id, was: a.taker_name, now: v.taker_name, link: body.link, by: me.email });
      if (ask_link) return { ok: true, need_ack: true, ask_link, id: a.id };
      const p = await paperAssessment(tx, ws, a.paper_id);
      await tx`update assess.attempts set taker_name = ${v.taker_name}, grade_at = ${v.grade || null}, class_name = ${v.class_name}, test_date = ${v.test_date}::date,
               updated_by = ${me.email}, updated_at = now() where id = ${a.id}`;
      await rewrite(tx, a.id, p, v, me.email);
      await tx`update assess.attempts set grade_status = 'confirmed' where id = ${a.id}`;
      await log(tx, me.email, "진단 수동 입력 고치기", { id: a.id, mode: v.mode }, ws, DIAG);
      return { ok: true, id: a.id };
    },
  }),
];
