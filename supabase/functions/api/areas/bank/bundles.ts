// 온라인 진단 › 문항 관리의 묶음(세트 — 지문·그림·듣기 소리를 여러 문항이 같이 씀). 원본: Bundles 8열 · saveRegGroup(연결 문항 번호를 실제 번호로 다시 씀).
// 권한: 문제은행 편집. 문항은 묶음 하나에만 든다(다른 묶음에 있던 문항을 고르면 이 묶음으로 옮겨진다).
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { toTrashBundle } from "../../lib/bank_trash.ts";
import { type Resend, resendOf, sameAsSent } from "../../lib/resend.ts";
import { fail, numIn } from "../../lib/util.ts";
import { BANK, lockPaper, mediaIn, paperOf, paperParts, relink, richIn, verIn } from "../../lib/bank_data.ts";

const out = async (tx: Tx, ws: string, paperId: number, extra: Record<string, unknown> = {}) => ({ ok: true, ...extra, ...(await paperParts(tx, ws, paperId)) });
async function bundleOf(tx: Tx, ws: string, id: unknown) {
  const bid = numIn(id, "묶음 번호");
  const [b] = await tx`select b.id::int as id, b.paper_id::int as paper_id, b.ver from bank.bundles b join bank.papers p on p.id = b.paper_id
    where b.id = ${bid} and p.workspace_id = ${ws} and p.deleted_at is null`;
  if (!b) fail("없는 묶음입니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
  return b as { id: number; paper_id: number; ver: number };
}
/** 묶을 문항 번호 목록(같은 시험지 것만) */
async function qidsIn(tx: Tx, paperId: number, v: unknown): Promise<number[]> {
  if (v == null) return [];
  if (!Array.isArray(v) || v.length > 200) fail("묶을 문항 목록이 올바르지 않습니다.");
  const ids = [...new Set((v as unknown[]).map((x) => numIn(x, "문항 번호")))];
  if (ids.length && (await tx`select count(*)::int as n from bank.questions where paper_id = ${paperId} and id = any(${ids}::bigint[])`)[0].n !== ids.length) {
    fail("같은 시험지의 문항만 묶을 수 있습니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
  }
  return ids;
}

export default [
  /** 묶음 만들기 { paper_id, client_key, was_keys?, values }(답을 못 받은 앞 묶음이 들어가 있으면 그 묶음을 고침) · 고치기 { id, ver, values }. values: title · body_html · image_media_id · audio_media_id · audio_max_play · question_ids
   *  고칠 때는 question_ids(묶을 문항 전부) 대신 add_ids · remove_ids(내가 켜고 끈 문항만)를 보낼 수 있다 — 그사이 다른 분이 묶은 문항을 풀지 않게 */
  defineAction({
    name: "bankBundleSave", who: { area: BANK, need: "admin" },
    run: async ({ tx, ws, me, body }) => {
      const r = body.values;
      if (!r || typeof r !== "object" || Array.isArray(r)) fail("묶음 칸이 올바르지 않습니다.");
      const v = r as Record<string, unknown>;
      // 최대 재생 횟수: 1~20. 0·빈칸은 1(원본 기본 — 응시도 1번으로 셈, lib/diag_exam_rules.ts maxPlays). 저장 값과 응시 때 실제 횟수가 같게(검수 Rv274 낮음 3)
      const raw = v.audio_max_play;
      const play = raw == null || raw === 0 || (typeof raw === "string" && /^\s*0*\s*$/.test(raw)) ? 1 : raw;
      const maxPlay = typeof play === "number" ? play : typeof play === "string" && /^\s*\d+\s*$/.test(play) ? Number(play) : NaN;
      if (!Number.isInteger(maxPlay) || maxPlay < 1 || maxPlay > 20) fail("최대 재생 횟수는 1부터 20까지 정수로 넣으세요(0·빈칸은 1번).");
      const vals = { title: richIn(v.title, 2000, "묶음 질문"), body_html: richIn(v.body_html, 100000, "묶음 지문") };
      const isNew = body.id == null || body.id === "";
      const paperId = isNew ? (await paperOf(tx, ws, body.paper_id)).id : (await bundleOf(tx, ws, body.id)).paper_id;
      await lockPaper(tx, paperId);
      const image = await mediaIn(tx, ws, v.image_media_id, "image", "묶음 그림");
      const audio = await mediaIn(tx, ws, v.audio_media_id, "audio", "듣기 소리");
      const qids = await qidsIn(tx, paperId, v.question_ids);
      const some = !isNew && (v.add_ids != null || v.remove_ids != null), add = some ? await qidsIn(tx, paperId, v.add_ids) : [];
      if (some && v.remove_ids != null && (!Array.isArray(v.remove_ids) || v.remove_ids.length > 200)) fail("풀 문항 목록이 올바르지 않습니다.");
      const off = some ? ((v.remove_ids ?? []) as unknown[]).map((x) => numIn(x, "문항 번호")).filter((x) => !add.includes(x)) : []; // 그사이 지워진 문항은 풀 것이 없으니 그냥 지나감
      let id: number, rs: Resend | null = null, old: { id: number; ver: number } | undefined;
      if (isNew) {
        rs = await resendOf(tx, ws, "bankBundleSave", body.client_key, me.email, body.was_keys);
        if (rs.had && !rs.fix) return await out(tx, ws, paperId, { again: true, id: Number(rs.had) });
        if (rs.had) [old] = await tx`select id::int as id, ver from bank.bundles where id = ${Number(rs.had)} and paper_id = ${paperId}` as unknown as [typeof old];
        if (old) sameAsSent(old.ver, rs);
      }
      const made = isNew && !old;
      if (made) {
        const [s] = await tx`select coalesce(max(sort), -1)::int + 1 as n from bank.bundles where paper_id = ${paperId}`;
        const [b] = await tx`insert into bank.bundles (paper_id, title, body_html, image_media_id, audio_media_id, audio_max_play, sort, created_by, updated_by)
          values (${paperId}, ${vals.title}, ${vals.body_html}, ${image}, ${audio}, ${maxPlay}, ${s.n}, ${me.email}, ${me.email}) returning id::int as id`;
        id = b.id;
        await rs!.keep(id);
      } else {
        if (!old) {
          const [b] = await tx`select id::int as id, ver from bank.bundles where id = ${numIn(body.id, "묶음 번호")}`;
          if (!b) fail("이미 삭제한 묶음입니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
          if (verIn(body.ver) !== b.ver) return await out(tx, ws, paperId, { conflict: true, id: b.id });
          old = { id: b.id, ver: b.ver };
        }
        id = old.id;
        await tx`update bank.bundles set title = ${vals.title}, body_html = ${vals.body_html}, image_media_id = ${image}, audio_media_id = ${audio}, audio_max_play = ${maxPlay},
                 ver = ver + 1, updated_by = ${me.email}, updated_at = now() where id = ${id}`;
        await rs?.keep(id, old.ver + 1);
      }
      if (some) {
        if (off.length) await tx`update bank.questions set bundle_id = null, ver = ver + 1, updated_by = ${me.email}, updated_at = now()
                 where paper_id = ${paperId} and bundle_id = ${id} and id = any(${off}::bigint[])`;
        if (add.length) await tx`update bank.questions set bundle_id = ${id}, ver = ver + 1, updated_by = ${me.email}, updated_at = now()
                 where paper_id = ${paperId} and id = any(${add}::bigint[]) and bundle_id is distinct from ${id}`;
      } else if (v.question_ids != null) {
        await tx`update bank.questions set bundle_id = null, ver = ver + 1, updated_by = ${me.email}, updated_at = now()
                 where paper_id = ${paperId} and bundle_id = ${id} and not (id = any(${qids}::bigint[])) and (${!rs} or updated_by = ${me.email})`; // 답을 못 받은 앞 묶음을 고칠 때: 그사이 다른 분이 이 묶음에 넣은 문항은 풀지 않는다
        if (qids.length) await tx`update bank.questions set bundle_id = ${id}, ver = ver + 1, updated_by = ${me.email}, updated_at = now()
                 where paper_id = ${paperId} and id = any(${qids}::bigint[]) and bundle_id is distinct from ${id}`;
      }
      await relink(tx, paperId);
      await log(tx, me.email, made ? "묶음 만들기" : "묶음 고치기", { paper_id: paperId, id, ...(some ? { add: add.length, remove: off.length } : { questions: qids.length }) }, ws, BANK);
      return await out(tx, ws, paperId, { id });
    },
  }),

  /** 묶음 삭제: { id, ver } — 묶였던 문항은 남고 묶음만 풀린다 */
  defineAction({
    name: "bankBundleDelete", who: { area: BANK, need: "admin" },
    run: async ({ tx, ws, me, body }) => {
      const b0 = await bundleOf(tx, ws, body.id);
      await lockPaper(tx, b0.paper_id);
      const [b] = await tx`select id::int as id, ver from bank.bundles where id = ${b0.id}`;
      if (!b) fail("이미 삭제한 묶음입니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
      if (verIn(body.ver) !== b.ver) return await out(tx, ws, b0.paper_id, { conflict: true });
      await toTrashBundle(tx, ws, b0.paper_id, b.id, me.email);
      await tx`update bank.questions set bundle_id = null, ver = ver + 1, updated_by = ${me.email}, updated_at = now() where bundle_id = ${b.id}`;
      await tx`delete from bank.bundles where id = ${b.id}`;
      await log(tx, me.email, "묶음 삭제", { paper_id: b0.paper_id, id: b.id }, ws, BANK);
      return await out(tx, ws, b0.paper_id);
    },
  }),
];
