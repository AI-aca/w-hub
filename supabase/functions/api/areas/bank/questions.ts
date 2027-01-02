// 온라인 진단 › 문항 관리(영역 bank). 원본: 마스터 코드의 문항 등록·수정(SAVE_FULL_TEST_DATA · UPDATE_QUESTION) — 대조표 55번 C-04·C-06·R-28.
// 원본은 시험지 문항 전체를 한 번에 덮어썼다(문항 0개면 저장 자체가 안 됨, F-07). W-HUB 는 문항 한 개씩 저장하고, 번호는 서버가 1부터 빈틈 없이 매긴다.
// 학생이 풀고 있는 시험지면 저장하기 전에 묻는다: 고치기 · 순서 · 삭제가 { taking: 풀고 있는 수, what } 으로 답하면 저장하지 않은 것(lib/diag_taking.ts).
// 권한: 보기 = 문제은행 보기 · 만들기·고치기·순서·삭제 = 문제은행 편집. 같은 시험지를 두 분이 같이 고치면 시험지 잠금으로 차례대로, 문항마다 ver 로 그사이 바뀜을 알린다.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { toTrashQuestion } from "../../lib/bank_trash.ts";
import { askTaking, questionWhat } from "../../lib/diag_taking.ts";
import { resendOf, sameAsSent } from "../../lib/resend.ts";
import { fail, numIn } from "../../lib/util.ts";
import { BANK, lockPaper, mediaIn, paperOf, paperParts, qValuesIn, relink, renumber, verIn } from "../../lib/bank_data.ts";

const out = async (tx: Tx, ws: string, paperId: number, extra: Record<string, unknown> = {}) => ({ ok: true, ...extra, ...(await paperParts(tx, ws, paperId)) });
/** 문항 하나(이 작업공간 · 지우지 않은 시험지) */
async function questionOf(tx: Tx, ws: string, id: unknown) {
  const qid = numIn(id, "문항 번호");
  const [q] = await tx`select q.id::int as id, q.paper_id::int as paper_id, q.no, q.ver, q.bundle_id::int as bundle_id from bank.questions q
    join bank.papers p on p.id = q.paper_id where q.id = ${qid} and p.workspace_id = ${ws} and p.deleted_at is null`;
  if (!q) fail("없는 문항입니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
  return q as { id: number; paper_id: number; no: number; ver: number; bundle_id: number | null };
}
async function bundleIn(tx: Tx, paperId: number, v: unknown): Promise<number | null> {
  if (v == null || v === "") return null;
  const id = numIn(v, "묶음 번호");
  if (!(await tx`select 1 from bank.bundles where id = ${id} and paper_id = ${paperId}`).length) fail("같은 시험지의 묶음만 고를 수 있습니다.", 404, "not_found");
  return id;
}

export default [
  /** 시험지 하나의 문항·묶음·파일: { paper_id } */
  defineAction({
    name: "bankQuestions", who: { area: BANK, need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const p = await paperOf(tx, ws, body.paper_id);
      const [paper] = await tx`select id::int as id, name, classification, target_grade, time_limit_min, ver from bank.papers where id = ${p.id}`;
      return await out(tx, ws, p.id, { paper });
    },
  }),

  /** 문항 만들기 { paper_id, client_key, was_keys?, values } (맨 뒤 번호 · 답을 못 받은 앞 문항이 들어가 있으면 그 문항을 고침) · 고치기 { id, ver, values, taking } → 시험지의 문항·묶음 · 그사이 바뀜 { conflict: true } */
  defineAction({
    name: "bankQuestionSave", who: { area: BANK, need: "admin" },
    run: async ({ tx, ws, me, body }) => {
      const raw = body.values;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail("문항 칸이 올바르지 않습니다.");
      const v = qValuesIn(raw as Record<string, unknown>);
      const r = raw as Record<string, unknown>;
      /** 있는 문항을 이번 값으로 고친다. 학생이 풀고 있어 먼저 물어야 하면 고치지 않고 그 물음을 돌려준다 */
      const change = async (q: { id: number; paper_id: number; bundle_id: number | null }) => {
        const image = await mediaIn(tx, ws, r.image_media_id, "image", "문항 그림");
        const bundle = "bundle_id" in r ? await bundleIn(tx, q.paper_id, r.bundle_id) : q.bundle_id;
        const [was] = await tx`select qtype, answer, model_answer, choices, score::float8 as score, title_html, passage_html, image_media_id::int as image_media_id, label_type from bank.questions where id = ${q.id}`;
        const asked = await askTaking(tx, q.paper_id, body.taking, questionWhat(was as never, { ...v, image_media_id: image }));
        if (asked) return asked;
        await tx`update bank.questions set section = ${v.section}, sub_type = ${v.sub_type}, qtype = ${v.qtype}, difficulty = ${v.difficulty}, score = ${v.score},
                 title_html = ${v.title_html}, passage_html = ${v.passage_html}, image_media_id = ${image}, choices = ${tx.json(v.choices)}, answer = ${v.answer},
                 model_answer = ${v.model_answer}, bundle_id = ${bundle}, label_type = ${v.label_type}, ver = ver + 1, updated_by = ${me.email}, updated_at = now() where id = ${q.id}`;
        if (bundle !== q.bundle_id) await relink(tx, q.paper_id);
        await log(tx, me.email, "문항 고치기", { paper_id: q.paper_id, id: q.id }, ws, BANK);
        return null;
      };
      if (body.id == null || body.id === "") {
        const p = await paperOf(tx, ws, body.paper_id);
        await lockPaper(tx, p.id);
        const rs = await resendOf(tx, ws, "bankQuestionSave", body.client_key, me.email, body.was_keys);
        if (rs.had && !rs.fix) return await out(tx, ws, p.id, { again: true, id: Number(rs.had) });
        const [old] = rs.had ? await tx`select id::int as id, paper_id::int as paper_id, bundle_id::int as bundle_id, ver from bank.questions where id = ${Number(rs.had)} and paper_id = ${p.id}` : [];
        if (old) {
          sameAsSent(old.ver, rs);
          const asked = await change(old as never);
          if (asked) return { ok: true, ...asked };
          await rs.keep(old.id as number, rs.ver + 1);
          return await out(tx, ws, p.id, { id: old.id });
        }
        const image = await mediaIn(tx, ws, r.image_media_id, "image", "문항 그림");
        const bundle = await bundleIn(tx, p.id, r.bundle_id);
        const [n] = await tx`select count(*)::int as n from bank.questions where paper_id = ${p.id}`;
        if (n.n >= 999) fail("문항은 시험지 하나에 999개까지입니다.");
        const [q] = await tx`insert into bank.questions (paper_id, no, section, sub_type, qtype, difficulty, score, title_html, passage_html, image_media_id, choices, answer, model_answer, bundle_id, label_type, created_by, updated_by)
          values (${p.id}, ${n.n + 1}, ${v.section}, ${v.sub_type}, ${v.qtype}, ${v.difficulty}, ${v.score}, ${v.title_html}, ${v.passage_html}, ${image},
                  ${tx.json(v.choices)}, ${v.answer}, ${v.model_answer}, ${bundle}, ${v.label_type}, ${me.email}, ${me.email}) returning id::int as id`;
        await renumber(tx, p.id);
        if (bundle) await relink(tx, p.id);
        await rs.keep(q.id);
        await log(tx, me.email, "문항 만들기", { paper_id: p.id, id: q.id }, ws, BANK);
        return await out(tx, ws, p.id, { id: q.id });
      }
      const q0 = await questionOf(tx, ws, body.id);
      await lockPaper(tx, q0.paper_id);
      const q = await questionOf(tx, ws, body.id);
      if (verIn(body.ver) !== q.ver) return await out(tx, ws, q.paper_id, { conflict: true, id: q.id });
      const asked = await change(q);
      if (asked) return { ok: true, ...asked };
      return await out(tx, ws, q.paper_id, { id: q.id });
    },
  }),

  /** 문항 삭제: { id, ver, taking } — 뒤 문항 번호가 하나씩 당겨진다(원본 updateQuestionNumbers). 지난 응시의 시험 시점 문항(assess.items)은 그대로 */
  defineAction({
    name: "bankQuestionDelete", who: { area: BANK, need: "admin" },
    run: async ({ tx, ws, me, body }) => {
      const q0 = await questionOf(tx, ws, body.id);
      await lockPaper(tx, q0.paper_id);
      const [q] = await tx`select id::int as id, ver from bank.questions where id = ${q0.id}`;
      if (!q) fail("이미 삭제한 문항입니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
      if (verIn(body.ver) !== q.ver) return await out(tx, ws, q0.paper_id, { conflict: true });
      const asked = await askTaking(tx, q0.paper_id, body.taking, ["delete"]);
      if (asked) return { ok: true, ...asked };
      await toTrashQuestion(tx, ws, q0.paper_id, q.id, me.email);
      await tx`delete from bank.questions where id = ${q.id}`;
      await renumber(tx, q0.paper_id);
      await relink(tx, q0.paper_id);
      await log(tx, me.email, "문항 삭제", { paper_id: q0.paper_id, id: q.id, no: q0.no }, ws, BANK);
      return await out(tx, ws, q0.paper_id);
    },
  }),

  /** 문항 순서 바꾸기: { id, ver, over, dir, to, taking } — 번호를 다시 매기고 묶음 연결 번호도 고친다.
   *  over = 화면에서 옮길 자리에 보이던 문항 · dir = up(그 문항 바로 앞으로) · down(바로 뒤로): 그사이 다른 분이 문항을 빼거나 되살려 번호가 밀려도 보던 이웃과 자리를 바꾼다.
   *  over 가 없으면(옛 화면) to(새 번호 1~)로 옮긴다. 차례만 바꾼 것은 문항의 판(ver)을 올리지 않는다 — 글을 쓰던 분의 저장이 막히지 않게 */
  defineAction({
    name: "bankQuestionMove", who: { area: BANK, need: "admin" },
    run: async ({ tx, ws, me, body }) => {
      const q0 = await questionOf(tx, ws, body.id);
      await lockPaper(tx, q0.paper_id);
      const ids = (await tx`select id::int as id, ver from bank.questions where paper_id = ${q0.paper_id} order by no, id`);
      const at = ids.findIndex((x) => x.id === q0.id);
      if (at < 0) fail("이미 삭제한 문항입니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
      if (verIn(body.ver) !== ids[at].ver) return await out(tx, ws, q0.paper_id, { conflict: true });
      const order = ids.map((x) => x.id as number);
      order.splice(at, 1);
      let to = 0;
      if (body.over == null) to = Math.min(numIn(body.to, "옮길 번호"), ids.length);
      else {
        if (body.dir !== "up" && body.dir !== "down") fail("옮길 쪽은 up 또는 down 입니다.");
        const k = order.indexOf(numIn(body.over, "옆 문항 번호"));
        if (k < 0) return await out(tx, ws, q0.paper_id, { conflict: true }); // 그 문항이 그사이 빠짐
        to = body.dir === "up" ? k + 1 : k + 2;
      }
      if (to === at + 1) return await out(tx, ws, q0.paper_id, { same: true });
      const asked = await askTaking(tx, q0.paper_id, body.taking, ["move"]);
      if (asked) return { ok: true, ...asked };
      order.splice(to - 1, 0, q0.id);
      await renumber(tx, q0.paper_id, order);
      await tx`update bank.questions set updated_by = ${me.email}, updated_at = now() where id = ${q0.id}`;
      await relink(tx, q0.paper_id);
      await log(tx, me.email, "문항 순서 바꾸기", { paper_id: q0.paper_id, id: q0.id, from: at + 1, to }, ws, BANK);
      return await out(tx, ws, q0.paper_id);
    },
  }),
];
