// 성적 › 모의고사 › 시험 설정 칸 단위 자동 저장(서버 바탕 4 — S1, 관리): 커트라인 칸 하나 · 줄 더하기·삭제·옮기기 · 문항·커트라인 표 붙여넣기.
// 약속은 setup.ts 와 같다(칸마다 from 비교, 그사이 바뀜 = HTTP 200 { conflict: true }, 저장할 때마다 시험 ver 올림, 바뀐 내역은 assess.attempt_log).
// 커트라인 총점(total)은 늘 수학 + 과학(둘 다 빈칸이면 빈칸) — 통째 저장과 같다. 이름 빈 줄은 두지 않는다(통째 저장은 이름 빈 줄을 버림).
import { defineAction } from "../../lib/registry.ts";
import { guardItems } from "../../lib/mock_own.ts";
import { Fail, fail, numIn, numOpt, str } from "../../lib/util.ts";
import { badText, type CutIn, cutLimit, dupCuts, dupNos, fresh, overCuts } from "../../lib/mock_dup.ts";
import type { Tx } from "../../lib/db.ts";
import { areasOf, convOf, type Exam, examOf, SUBJ, type Subj, SUBJ_KO } from "../../lib/mock_data.ts";
import { bumpExam, cutNameIn, cutRows, type CutRow, examPart, itemRows, type ItemRow, MAX_CUTS, numOrNull, setLog, writeSort } from "../../lib/mock_setup.ts";
import {
  addAt, CUT_FIELD_KO, cutWant, fromOf, isCutField, isItemField, ITEM_FIELD_KO, itemOut, itemWant, moveOrder, overMax, putCut, putItem, sameVal, wasIn,
} from "../../lib/mock_setcell.ts";

const AREA = "scores_mock";
/** 표 붙여넣기 한 번의 칸 수(문항 200줄 × 3칸 × 2과목 + 커트라인 20줄 × 3칸 보다 넉넉히) */
export const MAX_SETUP_CELLS = 2000;
const list = (a: string[]) => `${a.slice(0, 15).join(", ")}${a.length > 15 ? " …" : ""}`;
const cutSnap = (c: CutRow, afterName: string) => ({ id: c.id, name: c.name, math: c.math, sci: c.sci, after_name: afterName });

/** 이번 저장으로 같은 이름 커트라인이 둘이 되거나 만점보다 큰 커트라인이 생기면 받지 않는다(lib/mock_dup.ts) */
async function cutsOk(tx: Tx, e: Exam, before: CutIn[], after: CutIn[]): Promise<void> {
  const lim = cutLimit({ math: await itemRows(tx, e.id, "math"), sci: await itemRows(tx, e.id, "sci") }, { math: areasOf(e, "math"), sci: areasOf(e, "sci") }, convOf(e));
  const of = (l: CutIn[]) => [...dupCuts(l), ...overCuts(l, lim)], bad = fresh(of(before), of(after));
  if (bad.length) fail(`${badText(bad)}. 저장하지 않았습니다.`, 400, "bad_cutoff");
}

export default [
  defineAction({
    // 커트라인 칸 하나: body id · cutoff_id · field(name·math·sci) · value · from. 돌려줌: { value, cutoff, ver } · { conflict: true, value, cutoff, ver } ·
    //   줄이 없어짐 { conflict: true, deleted: true, cutoff: null, ver }. 이름을 비우면 400(줄 삭제를 쓴다).
    name: "mockCutoffCell", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, me }) => {
      const cid = numIn(b.cutoff_id, "커트라인 줄 번호");
      if (!isCutField(b.field)) fail("커트라인 칸은 name·math·sci 입니다.");
      const f = b.field as "name" | "math" | "sci";
      const e = await examOf(tx, ws, b.id, true);
      const rows = await cutRows(tx, e.id), c = rows.find((x) => x.id === cid);
      if (!c) return { ok: true, conflict: true, deleted: true, cutoff: null, ver: e.ver };
      const want = cutWant(f, b.value, c);
      if (sameVal(f, want, c[f])) return { ok: true, value: c[f], cutoff: c };
      if (!sameVal(f, fromOf(f, b.from), c[f])) return { ok: true, conflict: true, value: c[f], cutoff: c, ver: e.ver };
      await cutsOk(tx, e, rows, rows.map((x) => (x.id === cid ? { ...x, [f]: want } : x)));
      const next = await putCut(tx, e.id, c, f, want, me.email);
      return { ok: true, value: want, cutoff: next, ver: await bumpExam(tx, e.id, me.email) };
    },
  }),

  defineAction({
    // 커트라인 줄 더하기: body id · rows[{ name, math?, sci? }] · after_id(0 = 맨 위, 빼면 맨 끝) · client_key. 이름은 꼭(빈 줄은 두지 않음). 20줄까지.
    //   돌려줌: { cutoffs(새 줄), order, moved, ver }. client_key 가 같으면 다시 만들지 않고 { exists: true }.
    name: "mockCutoffAdd", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, me }) => {
      const raw = (Array.isArray(b.rows) ? b.rows : []) as Record<string, unknown>[];
      if (!raw.length) fail("더할 커트라인 줄이 없습니다.");
      if (raw.length > MAX_CUTS) fail(`커트라인 줄은 ${MAX_CUTS}개까지입니다.`, 400, "too_many");
      const aid = numOpt(b.after_id, "위 줄 번호", 0);
      const ck = str(b.client_key, 40);
      const rowsIn = raw.map((x) => {
        const name = cutNameIn(x?.name);
        return { name, math: numOrNull(x?.math, `커트라인 '${name}' 수학`), sci: numOrNull(x?.sci, `커트라인 '${name}' 과학`) };
      });
      const e = await examOf(tx, ws, b.id, true);
      const rows = await cutRows(tx, e.id), ids = rows.map((x) => x.id);
      if (ck) {
        const had = await tx`select (after ->> 'id')::int as id from assess.attempt_log where assessment_id = ${e.id} and field = 'cutoff_add' and email = ${me.email}
                             and after ->> 'k' = ${ck} and at > now() - interval '1 day'`;
        // 앞서 더한 줄이 그사이 모두 지워졌으면 '이미 있음'으로 끝내지 않고 새로 더한다(#168 확인 검수 N4 와 같은 흠)
        const got = rows.filter((x) => had.some((h) => h.id === x.id));
        if (got.length) return { ok: true, exists: true, cutoffs: got, order: ids, moved: false, ver: e.ver };
      }
      if (rows.length + rowsIn.length > MAX_CUTS) fail(`커트라인 줄은 ${MAX_CUTS}개까지입니다(지금 ${rows.length}줄).`, 400, "too_many");
      const { at, moved } = addAt(ids, aid);
      await cutsOk(tx, e, rows, [...rows.slice(0, at), ...rowsIn, ...rows.slice(at)]);
      const made: CutRow[] = [];
      for (const x of rowsIn) {
        const total = x.math == null && x.sci == null ? null : (x.math ?? 0) + (x.sci ?? 0);
        const [r] = await tx`insert into assess.cutoffs (assessment_id, name, math, sci, total, sort) values (${e.id}, ${x.name}, ${x.math}, ${x.sci}, ${total}, 0) returning id::int as id`;
        made.push({ id: r.id as number, ...x, total });
      }
      const order = [...ids.slice(0, at), ...made.map((x) => x.id), ...ids.slice(at)];
      await writeSort(tx, "cutoffs", order);
      const prev = at > 0 ? rows[at - 1].name : "";
      for (const [i, x] of made.entries()) await setLog(tx, e.id, "cutoff_add", null, { ...cutSnap(x, i ? made[i - 1].name : prev), ...(ck ? { k: ck } : {}) }, me.email);
      return { ok: true, cutoffs: made, order, moved, ver: await bumpExam(tx, e.id, me.email) };
    },
  }),

  defineAction({
    // 커트라인 줄 삭제: body id · cutoff_id. 이름·값·자리를 바뀐 내역에 남기고 지운다. 이미 없으면 그대로 성공. 돌려줌: { order, ver }.
    name: "mockCutoffDelete", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, me }) => {
      const cid = numIn(b.cutoff_id, "커트라인 줄 번호");
      const e = await examOf(tx, ws, b.id, true);
      const rows = await cutRows(tx, e.id), i = rows.findIndex((x) => x.id === cid);
      if (i < 0) return { ok: true, order: rows.map((x) => x.id), ver: e.ver };
      // from(화면이 본 name·math·sci)을 보내면, 다르면 지우지 않고 지금 줄을 돌려준다(칸 저장과 같은 약속)
      const from = b.from as Record<string, unknown> | null | undefined;
      if (from != null) {
        if (typeof from !== "object" || Array.isArray(from)) fail("화면이 본 줄이 올바르지 않습니다.");
        if ((["name", "math", "sci"] as const).some((f) => f in from && !sameVal(f, fromOf(f, from[f]), rows[i][f]))) return { ok: true, conflict: true, cutoff: rows[i], ver: e.ver };
      }
      await setLog(tx, e.id, "cutoff_delete", cutSnap(rows[i], i > 0 ? rows[i - 1].name : ""), null, me.email);
      await tx`delete from assess.cutoffs where id = ${cid}`;
      const order = rows.filter((x) => x.id !== cid).map((x) => x.id);
      await writeSort(tx, "cutoffs", order);
      return { ok: true, order, ver: await bumpExam(tx, e.id, me.email) };
    },
  }),

  defineAction({
    // 커트라인 줄 옮기기(↑·↓): body id · cutoff_id · dir · over(필수). 약속은 mockItemMove 와 같다(409 order_changed).
    name: "mockCutoffMove", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, me }) => {
      const cid = numIn(b.cutoff_id, "커트라인 줄 번호"), over = numIn(b.over, "옆 줄 번호");
      if (b.dir !== "up" && b.dir !== "down") fail("옮길 쪽은 up 또는 down 입니다.");
      const e = await examOf(tx, ws, b.id, true);
      const rows = await cutRows(tx, e.id), ids = rows.map((x) => x.id);
      const next = moveOrder(ids, cid, over, b.dir === "up");
      if (next === "done") return { ok: true, order: ids, ver: e.ver };
      await writeSort(tx, "cutoffs", next);
      const nameOf = (l: number[]) => { const k = l.indexOf(cid); return k > 0 ? rows.find((x) => x.id === l[k - 1])!.name : ""; };
      const c = rows.find((x) => x.id === cid)!;
      await setLog(tx, e.id, "cutoff_move", { id: c.id, name: c.name, after_name: nameOf(ids) }, { id: c.id, name: c.name, after_name: nameOf(next) }, me.email);
      return { ok: true, order: next, ver: await bumpExam(tx, e.id, me.email) };
    },
  }),

  defineAction({
    // 문항·커트라인 표에 붙여넣기(여러 칸 한 번에): body id · cells[{ table: 'item' | 'cutoff', row_id, field, value, from }](2,000칸까지, 같은 칸은 처음 것만).
    //   하나라도 틀리면 400 bad_value(배점을 줄여 넘치는 점수가 생기는 칸 포함), 그사이 다른 분이 바꾼 칸·없어진 줄이 있으면 409 cell_conflict — 아무것도 넣지 않는다.
    //   표 밖으로 넘친 줄은 화면이 mockItemAdd·mockCutoffAdd 로 만든다(저장된 줄의 칸만 받음). 돌려줌: { exam, items{math,sci}, cutoffs, ver, changed }.
    name: "mockSetupPaste", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, me, access }) => {
      const raw = (Array.isArray(b.cells) ? b.cells : []) as Record<string, unknown>[];
      if (!raw.length) fail("넣을 값이 없습니다.");
      if (raw.length > MAX_SETUP_CELLS) fail(`한 번에 넣을 수 있는 칸은 ${MAX_SETUP_CELLS}칸까지입니다(보낸 칸 ${raw.length}). 아무것도 넣지 않았습니다.`, 400, "too_many");
      const cells = raw.map((x) => {
        const c = x && typeof x === "object" ? x : {};
        if (c.table !== "item" && c.table !== "cutoff") fail("칸의 표는 item 또는 cutoff 입니다.");
        if (c.table === "item" ? !isItemField(c.field) : !isCutField(c.field)) fail("고칠 수 없는 칸입니다.");
        return { table: c.table as "item" | "cutoff", id: numIn(c.row_id, "줄 번호"), field: c.field as string, value: c.value, from: c.from, was: wasIn(c.was) };
      });
      const e = await examOf(tx, ws, b.id, true);
      const items = new Map<number, { it: ItemRow; s: Subj }>();
      for (const s of SUBJ) for (const it of await itemRows(tx, e.id, s)) items.set(it.id, { it, s });
      const cuts = new Map((await cutRows(tx, e.id)).map((c) => [c.id, c]));
      const bad: string[] = [], clash: string[] = [], seen = new Set<string>();
      const todo: { table: "item" | "cutoff"; id: number; field: string; want: string | number | null }[] = [];
      for (const c of cells) {
        const k = `${c.table}:${c.id}:${c.field}`;
        if (seen.has(k)) continue;
        seen.add(k);
        const hit = c.table === "item" ? items.get(c.id) : null, cut = c.table === "cutoff" ? cuts.get(c.id) : null;
        if (!hit && !cut) { clash.push("없어진 줄"); continue; }
        const where = hit ? `${SUBJ_KO[hit.s]} ${hit.it.no}번 ${ITEM_FIELD_KO[c.field as "no"]}` : `커트라인 '${cut!.name}' ${CUT_FIELD_KO[c.field as "name"]}`;
        const now = hit ? hit.it[c.field as "no"] : cut![c.field as "name"];
        let want: string | number | null;
        try {
          want = hit ? itemWant(c.field as "no", c.value, hit.s, areasOf(e, hit.s), hit.it) : cutWant(c.field as "name", c.value, cut!);
          if (hit && c.field === "max" && !sameVal("max", want, now)) await overMax(tx, hit.it, hit.s, want as number);
        } catch (err) {
          if (err instanceof Fail && err.status === 400) { bad.push(`${where}(${err.message})`); continue; }
          throw err;
        }
        if (sameVal(c.field, want, now)) continue;
        if (![c.from, ...c.was].some((v) => sameVal(c.field, fromOf(c.field, v), now))) { clash.push(where); continue; } // was = 이 화면이 보냈지만 답을 잃은 값들(내 값이면 다른 분이 바꾼 것이 아님)
        todo.push({ table: c.table, id: c.id, field: c.field, want });
      }
      if (bad.length) fail(`틀린 칸이 ${bad.length}개 있어 아무것도 넣지 않았습니다: ${list(bad)}`, 400, "bad_value");
      if (clash.length) fail(`그사이 다른 분이 바꾼 칸이 ${clash.length}개 있어 아무것도 넣지 않았습니다: ${list(clash)}. 다시 불러온 뒤 해 주세요.`, 409, "cell_conflict");
      await guardItems(tx, ws, e.id, me, access!, todo.filter((t) => t.table === "item" && t.field === "area").map((t) => ({ ...items.get(t.id)!.it, s: items.get(t.id)!.s })));
      // 다 넣었을 때의 모습으로 본다(번호를 서로 바꾸는 붙여넣기는 된다)
      const will = <R extends { id: number }>(table: string, rows: R[]): R[] => rows.map((r) => todo.filter((t) => t.table === table && t.id === r.id).reduce((x, t) => ({ ...x, [t.field]: t.want }), r));
      for (const s of SUBJ) {
        const rows = [...items.values()].filter((x) => x.s === s).map((x) => x.it), dup = fresh(dupNos(rows, SUBJ_KO[s]), dupNos(will("item", rows), SUBJ_KO[s]));
        if (dup.length) fail(`${badText(dup)}. 아무것도 넣지 않았습니다.`, 400, "dup_no");
      }
      if (todo.some((t) => t.table === "cutoff")) await cutsOk(tx, e, [...cuts.values()], will("cutoff", [...cuts.values()]));
      const subj = new Set<Subj>();
      for (const t of todo) {
        if (t.table === "item") {
          const h = items.get(t.id)!;
          h.it = await putItem(tx, e.id, h.it, h.s, t.field as "no", t.want, me.email, true);
          subj.add(h.s);
        } else cuts.set(t.id, await putCut(tx, e.id, cuts.get(t.id)!, t.field as "name", t.want, me.email, true));
      }
      const ver = todo.length ? await bumpExam(tx, e.id, me.email, [...subj]) : e.ver;
      return {
        ok: true, exam: await examPart(tx, await examOf(tx, ws, e.id)),
        items: { math: (await itemRows(tx, e.id, "math")).map(itemOut), sci: (await itemRows(tx, e.id, "sci")).map(itemOut) },
        cutoffs: await cutRows(tx, e.id), ver, changed: todo.length,
      };
    },
  }),
];
