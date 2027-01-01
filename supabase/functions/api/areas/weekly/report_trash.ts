// 삭제한 학생 리포트 보기 · 되살리기 · 정말 삭제(관리 권한, 원장님 12-30 "되살릴 수 있게 한다", 0058). 감추기 = report_set.ts reportSetDelete(입력 권한).
import type { Tx } from "../../lib/db.ts";
import { defineAction } from "../../lib/registry.ts";
import { log } from "../../lib/audit.ts";
import { logChanges } from "../../lib/class_change.ts";
import { termOf } from "../../lib/scope.ts";
import { numIn } from "../../lib/util.ts";
import { courseWeeks, dayOf, kidsOf, rangeLabel, type RSet, setOf, setsOf } from "../../lib/report_range.ts";
import { backName, goneAll, purgeSet } from "../../lib/report_trash.ts";

type T = { id: number; course_id: number };
const lock = (tx: Tx, t: T) => tx`select pg_advisory_xact_lock(hashtext(${`report-sets|${t.course_id}`}))`;

async function trashOf(tx: Tx, t: T) {
  const terms = await courseWeeks(tx, t.course_id), kidsAt = await kidsOf(tx, t.course_id), sets = await setsOf(tx, terms.map((x) => x.id), true, terms);
  return { trash: sets.map((s) => {
    const term = terms.find((x) => x.id === s.term_id)!;
    return { term_id: s.term_id, no: s.no, name: s.name, ver: s.ver, mocks_only: s.mocks_only, label: s.from_term_id === s.term_id ? `${term.name} ${rangeLabel(terms, s)}` : rangeLabel(terms, s), n: kidsAt.of(s, dayOf(s, term)).length, deleted_on: s.deleted_on, deleted_name: s.deleted_name };
  }) };
}

export default [
  /** 삭제한 리포트 목록(과정의 모든 학기, 나중에 삭제한 것 먼저) */
  defineAction({
    name: "reportTrash", who: { area: "scores_weekly", need: "admin" },
    run: async ({ tx, ws, body }) => ({ ok: true, ...(await trashOf(tx, await termOf(tx, ws, body.term_id))) }),
  }),

  /** 되살리기: { term_id, no, ver, name? }. 그사이 이름 · 범위가 같고 학생이 겹치는 리포트가 생겼으면 되살리지 않고 { dup: { name: 새 이름, n: 겹치는 학생 수 } } 로 묻는다.
   *  그 새 이름을 name 으로 다시 보내면 이름을 바꿔 따로 되살린다(합치지 않음 — 두 리포트의 글이 섞이거나 하나가 안 보이게 되지 않는다) */
  defineAction({
    name: "reportSetRestore", who: { area: "scores_weekly", need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id), no = numIn(body.no, "리포트 번호");
      await lock(tx, t);
      const cur = await setOf(tx, t.id, no, true);
      if (!cur) return { ok: true, gone: true, ...(await trashOf(tx, t)) };
      if (cur.ver !== Number(body.ver)) return { ok: true, conflict: true, ...(await trashOf(tx, t)) };
      const terms = await courseWeeks(tx, t.course_id), term = terms.find((x) => x.id === t.id)!, kidsAt = await kidsOf(tx, t.course_id);
      const kids = (s: RSet) => kidsAt.of(s, dayOf(s, term)).map((k) => k.sid), mine = new Set(kids(cur));
      const near = (await setsOf(tx, [t.id], false, terms)).filter((s) => s.mocks_only === cur.mocks_only && s.from_on === cur.from_on && s.to_on === cur.to_on && s.from_term_id === cur.from_term_id)
        .map((s) => ({ name: s.name, both: kids(s).filter((k) => mine.has(k)) })).filter((x) => x.both.length);
      const name = backName(cur.name, (n) => near.some((x) => x.name === n));
      if (name !== cur.name && body.name !== name) return { ok: true, need_ack: true, dup: { name, n: new Set(near.filter((x) => x.name === cur.name).flatMap((x) => x.both)).size } };
      await tx`update class.report_sets set deleted_at = null, deleted_by = '', name = ${name}, ver = ver + 1, updated_at = now(), updated_by = ${me.email} where term_id = ${t.id} and no = ${no}`;
      await logChanges(tx, ws, me.email, [{ course_id: t.course_id, term_id: t.id, target: "report", kind: "add", field: "back", ref_id: no, before: null, after: name, label: name }]);
      await log(tx, me.email, "학생 리포트 되살림", { term_id: t.id, no, name }, ws, "scores_weekly");
      return { ok: true, name, ...(await trashOf(tx, t)) };
    },
  }),

  /** 정말 삭제(되살릴 수 없음): { term_id, no, ver, seen? }. 먼저 { ask: 글이 있는 학생 수, texts, plans } 로 묻고, 그 수를 seen('학생|총평|계획')으로 다시 보내면 지운다.
   *  그사이 수가 달라졌으면 다시 묻는다. 글 전체는 바뀐 내역에 학생마다 남긴다 */
  defineAction({
    name: "reportSetPurge", who: { area: "scores_weekly", need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id), no = numIn(body.no, "리포트 번호");
      await lock(tx, t);
      const cur = await setOf(tx, t.id, no, true);
      if (!cur) return { ok: true, gone: true, ...(await trashOf(tx, t)) };
      if (cur.ver !== Number(body.ver)) return { ok: true, conflict: true, ...(await trashOf(tx, t)) };
      const x = await goneAll(tx, ws, t.id, no), n = x.gone.length, texts = x.gone.reduce((a, g) => a + g.texts, 0), plans = x.gone.reduce((a, g) => a + g.plans, 0);
      if (body.seen !== `${n}|${texts}|${plans}`) return { ok: true, need_ack: true, ask: { n, texts, plans } };
      await purgeSet(tx, ws, me.email, t, cur, x);
      await log(tx, me.email, "학생 리포트 정말 삭제", { term_id: t.id, no, name: cur.name, edited: n, ...(n ? { texts, plans } : {}) }, ws, "scores_weekly");
      return { ok: true, ...(await trashOf(tx, t)) };
    },
  }),
];
