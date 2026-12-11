// 분석 › 문항 입력 자동 저장(새 [내신] 메뉴 화면용, 서버 바탕 3) — 칸 하나·여러 칸·줄 더하기·줄 삭제·줄 옮기기·엑셀로 올리기·바뀐 내역·한 건 되돌리기.
// 성적 입력(areas/naesin/rows.ts naesinCell·naesinPaste)과 같은 약속: 화면이 '고치기 전 값(from)'을 같이 보내고, 그사이 다른 분이 바꿨으면
//   쓰지 않고 { conflict: true, 지금 값 }을 돌려준다(화면 shared/ui/cell_queue 가 409 로 바꿔 충돌 창). 이미 그 값이면 그대로 성공(다시 보내기 안전).
//   여러 칸·엑셀로 올리기는 하나라도 틀리거나 남이 바꾼 칸이 있으면 아무것도 넣지 않는다(400 bad_value · 409 cell_conflict · 409 conflict).
// 옛 동작(anaGet·anaSave·anaRestore·anaDelete …)과 응답은 그대로 — 지금 화면은 그대로 돈다. 모든 쓰기는 시험 저장 표시(ver)를 올려 옛 화면의 30초 확인도 알아챈다.
// 권한: 보기(anaSheet·anaLog) = 열람, 쓰기 = 입력. 센터 범위는 학교의 센터(lib/paper_cells.ts paperById·lib/paper_scope.ts paperKey).
// 바뀐 내역은 exam_analysis.paper_log(0019)에, 원장님 관리 › 변경 기록(core.audit_log)에는 사람·시험·날짜마다 한 줄만(lib/paper_cells.ts logCell).
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, Fail, str } from "../../lib/util.ts";
import { PAPER_LIMIT, QF, type QField, type Question } from "../../lib/paper_calc.ts";
import { paperKey, questionsIn, textIn } from "../../lib/paper_scope.ts";
import type { Tx } from "../../lib/db.ts";
import {
  blankRow, bumpPaper, type CellLog, ensurePaper, idIn, isPaperField, isQField, logCell, PAPER_FIELD_KO, type PaperField, logSel, paperById, paperNow,
  paperValue, pickQ, qIdIn, qRows, Q_KO, qValue, rowLabel, type RowSnap, snapOf, writeOrder,
} from "../../lib/paper_cells.ts";

const AREA = "analysis";
/** 여러 칸 한 번에(붙여넣기·존칭·오타 정정 적용): 문항 200줄 × 9칸 + 시험 칸 3 을 넘지 않게 */
export const MAX_CELLS = 2000;
const LOG_MAX = 300;
/** 옛 통째 저장 기록(같은 시험 번호): 바뀐 내역에 '되돌리기 없음'으로 같이 보인다 */
const OLD_ACTIONS = ["문항 분석 저장", "문항 분석 직전 저장본 되돌리기"];
const list = (a: string[]) => `${a.slice(0, 15).join(", ")}${a.length > 15 ? " …" : ""}`;

interface Cell { q_id: number | null; field: QField | PaperField; value: unknown; from: unknown }
/** 칸 하나 받기(줄 번호가 있으면 문항 칸, 없으면 시험 칸) */
function cellIn(x: Record<string, unknown>): Cell {
  const q = qIdIn(x.q_id);
  if (q === null ? !isPaperField(x.field) : !isQField(x.field)) fail(q === null ? "시험 칸은 작성자·총평·비고입니다." : "고칠 수 없는 칸입니다.");
  return { q_id: q, field: x.field as QField | PaperField, value: x.value, from: x.from };
}
const fromText = (v: unknown) => (v == null ? "" : String(v));

/** 화면에 돌려주는 시험 하나(번호 포함 문항) */
async function sheetOf(tx: Tx, id: number) {
  return { paper: await paperNow(tx, id), questions: await qRows(tx, id) };
}

/** 그 기록 뒤 같은 줄·같은 칸에 더 나중 기록이 있는가(되돌리기는 최근 기록부터, 성적 입력 naesinUndo 와 같은 규칙). 통째 올리기('*')는 모든 줄의 뒤.
 *  옛 통째 저장·직전 저장본 되돌리기(core.audit_log, 같은 시험 번호)가 그 기록보다 뒤에 있어도 '더 나중'(줄 번호가 바뀌었으므로) */
async function laterOf(tx: Tx, ws: string, pid: number, l: { id: number; at: string; field: string; q_id: number | null }): Promise<boolean> {
  const [r] = await tx`select 1 from exam_analysis.paper_log where paper_id = ${pid} and id > ${l.id}
    and (${l.field === "*"} or field = '*' or (q_id is not distinct from ${l.q_id} and field = ${l.field})) limit 1`;
  if (r) return true;
  const [o] = await tx`select 1 from core.audit_log where workspace_id = ${ws} and area = ${AREA} and action = any(${OLD_ACTIONS})
    and detail->>'paper_id' = ${String(pid)} and at > ${l.at} limit 1`;
  return !!o;
}

export default [
  defineAction({
    // 시험 하나 열기(번호 포함): 열쇠(학교·학년도·과목·학년·학기·시험)로. 시험이 아직 없으면 paper = null, 문항 없음.
    //   anaGet 과 같은 검사·같은 시험 — 다른 점: 문항마다 줄 번호(id)·순서(seq)가 있어 칸 저장에 쓴다. 직전 저장본은 주지 않는다(바뀐 내역이 대신함).
    name: "anaSheet", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const k = await paperKey(tx, ws, access!, b);
      const [p] = await tx`select id::int as id from exam_analysis.papers where workspace_id = ${ws} and school_id = ${k.school_id} and school_year = ${k.year}
                             and subject = ${k.subject} and grade = ${k.grade} and semester = ${k.semester} and period = ${k.period}`;
      if (!p) return { ok: true, layout: k.layout, level: k.level, paper: null, questions: [], ver: 0 };
      const s = await sheetOf(tx, p.id as number);
      return { ok: true, layout: k.layout, level: k.level, ...s, ver: s.paper.ver };
    },
  }),

  defineAction({
    // 시험 만들기(입력): 처음 칸을 저장하기 전에 화면이 부른다(성적 입력 naesinExamEnsure 와 같음). 같은 열쇠가 있으면 그 시험(created = false).
    name: "anaEnsure", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const k = await paperKey(tx, ws, access!, b);
      const r = await ensurePaper(tx, ws, k, me.email);
      if (r.created) await log(tx, me.email, "문항 분석 시험 만들기", { paper_id: r.id }, ws, AREA);
      return { ok: true, ...r };
    },
  }),

  defineAction({
    // 칸 하나: body id(시험 번호) · q_id(줄 번호, 없으면 시험 칸 author·comment·memo) · field · value · from(화면이 보던 값).
    //   돌려줌: { row | paper, ver }. 그사이 다른 분이 바꿨으면 { conflict: true, row | paper, ver } · 줄이 없어졌으면 { conflict: true, deleted: true }.
    //   번호 말고 모두 빈 줄이 되면 그 줄을 지우고 { removed: true }(옛 저장의 빈 줄 빼기와 같음, 바뀐 내역에서 되살림).
    name: "anaCell", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const c = cellIn(b);
      const { key: k, paper: p } = await paperById(tx, ws, access!, b.id, true);
      if (c.q_id === null) {
        const f = c.field as PaperField, want = paperValue(f, c.value), now = String(p[f] ?? "");
        if (want === now) return { ok: true, paper: p, ver: p.ver };
        if (fromText(c.from) !== now) return { ok: true, conflict: true, paper: p, ver: p.ver };
        await tx`update exam_analysis.papers set ${tx({ [f]: want } as Record<string, string>)} where id = ${p.id}`;
        await logCell(tx, ws, me.email, { paper_id: p.id, q_id: null, field: f, kind: "edit", before: now, after: want, label: PAPER_FIELD_KO[f] });
        const ver = await bumpPaper(tx, p.id, me.email);
        return { ok: true, paper: await paperNow(tx, p.id), ver };
      }
      const rows = await qRows(tx, p.id), f = c.field as QField;
      const r = rows.find((x) => x.id === c.q_id);
      if (!r) return { ok: true, conflict: true, deleted: true, row: null, ver: p.ver };
      const where = rowLabel(rows, r.id), want = qValue(f, c.value, k, where), now = r[f];
      if (want === now) return { ok: true, row: r, ver: p.ver };
      if (fromText(c.from) !== now) return { ok: true, conflict: true, row: r, ver: p.ver };
      const next = { ...pickQ(r), [f]: want };
      if (blankRow(next)) {
        await tx`delete from exam_analysis.paper_questions where id = ${r.id}`;
        await logCell(tx, ws, me.email, { paper_id: p.id, q_id: r.id, field: "", kind: "delete", before: snapOf(rows, r.id), after: null, label: where });
        return { ok: true, removed: true, row: null, ver: await bumpPaper(tx, p.id, me.email) };
      }
      await tx`update exam_analysis.paper_questions set ${tx({ [f]: want } as Record<string, string>)} where id = ${r.id}`;
      await logCell(tx, ws, me.email, { paper_id: p.id, q_id: r.id, field: f, kind: "edit", before: now, after: want, label: where });
      const ver = await bumpPaper(tx, p.id, me.email);
      return { ok: true, row: { ...r, [f]: want }, ver };
    },
  }),

  defineAction({
    // 여러 칸 한 번에(엑셀에서 붙여넣기 · 존칭·오타 정정 적용): cells = [{ q_id?, field, value, from }], why = 'paste' | 'spell'(바뀐 내역 이름).
    //   아무것도 넣지 않고 목록을 알리는 경우: 틀린 칸(400 bad_value) · 그사이 다른 분이 바꾼 칸·없어진 줄(409 cell_conflict) · 2,000칸 초과(400 too_many).
    //   빈 줄이 된 줄은 지운다(칸 하나와 같음). 돌려줌: 시험 전체(paper·questions) · ver · changed(바뀐 칸 수) · removed(지운 줄 번호).
    name: "anaCells", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const raw = (Array.isArray(b.cells) ? b.cells : []) as Record<string, unknown>[];
      if (!raw.length) fail("넣을 값이 없습니다.");
      if (raw.length > MAX_CELLS) fail(`한 번에 넣을 수 있는 칸은 ${MAX_CELLS}칸까지입니다(보낸 칸 ${raw.length}). 아무것도 넣지 않았습니다.`, 400, "too_many");
      const why = b.why === "spell" ? "spell" : "paste";
      const cells = raw.map((x) => cellIn(x && typeof x === "object" ? x : {}));
      const { key: k, paper: p } = await paperById(tx, ws, access!, b.id, true);
      const rows = await qRows(tx, p.id), byId = new Map(rows.map((r) => [r.id, r]));
      const bad: string[] = [], clash: string[] = [], seen = new Set<string>();
      const todo: { c: Cell; where: string; before: string; v: string }[] = [];
      for (const c of cells) {
        const sk = `${c.q_id ?? 0}:${c.field}`;
        if (seen.has(sk)) continue;
        seen.add(sk);
        const r = c.q_id === null ? null : byId.get(c.q_id);
        if (c.q_id !== null && !r) { clash.push("없어진 줄"); continue; }
        const where = r ? `${rowLabel(rows, r.id)} ${Q_KO[c.field as QField]}` : PAPER_FIELD_KO[c.field as PaperField];
        let v: string;
        try { v = r ? qValue(c.field as QField, c.value, k, rowLabel(rows, r.id)) : paperValue(c.field as PaperField, c.value); } catch (e) {
          if (e instanceof Fail) { bad.push(`${where}(${e.message})`); continue; }
          throw e;
        }
        const now = r ? r[c.field as QField] : String(p[c.field as PaperField] ?? "");
        if (v === now) continue;
        if (fromText(c.from) !== now) { clash.push(where); continue; }
        todo.push({ c, where, before: now, v });
      }
      if (bad.length) fail(`틀린 칸이 ${bad.length}개 있어 아무것도 넣지 않았습니다: ${list(bad)}`, 400, "bad_value");
      if (clash.length) fail(`그사이 다른 분이 바꾼 칸이 ${clash.length}개 있어 아무것도 넣지 않았습니다: ${list(clash)}. 새로 불러온 뒤 다시 해 주세요.`, 409, "cell_conflict");
      const next = new Map(rows.map((r) => [r.id, pickQ(r)]));
      const pset: Record<string, string> = {};
      for (const t of todo) {
        if (t.c.q_id === null) pset[t.c.field] = t.v;
        else next.get(t.c.q_id)![t.c.field as QField] = t.v;
      }
      if (Object.keys(pset).length) await tx`update exam_analysis.papers set ${tx(pset)} where id = ${p.id}`;
      const touched = [...new Set(todo.filter((t) => t.c.q_id !== null).map((t) => t.c.q_id!))];
      const removed = touched.filter((id) => blankRow(next.get(id)!));
      for (const id of touched) {
        if (removed.includes(id)) continue;
        await tx`update exam_analysis.paper_questions set ${tx(next.get(id)! as unknown as Record<string, string>, ...QF)} where id = ${id}`;
      }
      if (removed.length) await tx`delete from exam_analysis.paper_questions where id = any(${removed}::bigint[])`;
      for (const t of todo) {
        if (t.c.q_id !== null && removed.includes(t.c.q_id)) continue;
        await logCell(tx, ws, me.email, { paper_id: p.id, q_id: t.c.q_id, field: t.c.field, kind: why, before: t.before, after: t.v, label: t.c.q_id === null ? PAPER_FIELD_KO[t.c.field as PaperField] : rowLabel(rows, t.c.q_id) }); // 줄 이름만(칸은 field) — 칸 하나와 같은 모양
      }
      for (const id of removed) await logCell(tx, ws, me.email, { paper_id: p.id, q_id: id, field: "", kind: "delete", before: snapOf(rows, id), after: null, label: rowLabel(rows, id) });
      const ver = todo.length ? await bumpPaper(tx, p.id, me.email) : p.ver;
      return { ok: true, ...(await sheetOf(tx, p.id)), ver, changed: todo.length, removed };
    },
  }),

  defineAction({
    // 줄 더하기: 화면의 빈 줄(+ 1줄·+ 5줄)은 화면에만 두고, 처음 값을 넣을 때 그 값과 함께 서버에 만든다(성적 입력 새 줄과 같음).
    //   body id · after_id(바로 위 저장된 줄 번호, 0 = 맨 위, 빼면 맨 끝) · values(문항 칸들, 번호 말고 하나 이상) · client_key(화면이 줄마다 정한 글자, 다시 보내도 한 줄만).
    //   위 줄이 그사이 지워졌으면 맨 끝에 넣고 moved = true. 돌려줌: row(새 줄) · order(줄 번호 순서) · ver.
    name: "anaRowAdd", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const { key: k, paper: p } = await paperById(tx, ws, access!, b.id, true);
      const ck = str(b.client_key, 40);
      const rows = await qRows(tx, p.id);
      if (ck) {
        const [dup] = await tx`select q_id::int as id from exam_analysis.paper_log where paper_id = ${p.id} and email = ${me.email} and kind = 'add' and client_key = ${ck}
          and at > now() - interval '1 day' order by id desc limit 1`;
        const had = dup ? rows.find((r) => r.id === dup.id) : undefined;
        if (had) return { ok: true, exists: true, row: had, order: rows.map((r) => r.id), ver: p.ver };
      }
      const vals = (b.values && typeof b.values === "object" && !Array.isArray(b.values) ? b.values : {}) as Record<string, unknown>;
      const where = `${rows.length + 1}번째 줄`;
      const q = Object.fromEntries(QF.map((f) => [f, qValue(f, vals[f], k, where)])) as Question;
      if (blankRow(q)) fail("빈 줄은 저장하지 않습니다. 번호 말고 칸 하나 이상에 값을 넣어 주세요.", 400, "empty_row");
      if (rows.length >= PAPER_LIMIT.questions) fail(`문항은 ${PAPER_LIMIT.questions}개까지입니다.`, 400, "too_many");
      let at = rows.length, moved = false;
      if (b.after_id != null && b.after_id !== "") {
        const aid = Number(b.after_id);
        if (!Number.isSafeInteger(aid) || aid < 0) fail("위 줄 번호가 올바르지 않습니다.");
        if (aid === 0) at = 0;
        else { const i = rows.findIndex((r) => r.id === aid); if (i < 0) moved = true; else at = i + 1; }
      }
      const order: { id?: number; q: Question }[] = rows.map((r) => ({ id: r.id, q: pickQ(r) }));
      order.splice(at, 0, { q });
      const ids = await writeOrder(tx, p.id, order);
      const nid = ids[at];
      const now = await qRows(tx, p.id);
      await logCell(tx, ws, me.email, { paper_id: p.id, q_id: nid, field: "", kind: "add", before: null, after: snapOf(now, nid), label: rowLabel(now, nid), ...(ck ? { client_key: ck } : {}) });
      const ver = await bumpPaper(tx, p.id, me.email);
      return { ok: true, row: now.find((r) => r.id === nid), order: now.map((r) => r.id), moved, ver };
    },
  }),

  defineAction({
    // 줄 삭제: 바뀐 내역에 줄 내용과 자리를 남기고 지운다(되돌리기로 같은 번호·같은 자리에 되살림). 이미 없으면 그대로 성공.
    name: "anaRowDelete", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const qid = idIn(b.q_id, "줄 번호");
      const { paper: p } = await paperById(tx, ws, access!, b.id, true);
      const rows = await qRows(tx, p.id);
      const s = snapOf(rows, qid);
      if (!s) return { ok: true, order: rows.map((r) => r.id), ver: p.ver };
      await tx`delete from exam_analysis.paper_questions where id = ${qid}`;
      await logCell(tx, ws, me.email, { paper_id: p.id, q_id: qid, field: "", kind: "delete", before: s, after: null, label: rowLabel(rows, qid) });
      const ver = await bumpPaper(tx, p.id, me.email);
      return { ok: true, order: rows.filter((r) => r.id !== qid).map((r) => r.id), ver };
    },
  }),

  defineAction({
    // 줄 옮기기(↑·↓): body q_id · dir('up' | 'down') · over(화면에서 바로 위·아래에 보이던 줄 번호). 서버 순서에서도 over 가 바로 위(아래)일 때만 맞바꾼다.
    //   이미 옮겨진 상태면(다시 보내기) 그대로 성공. 그사이 순서가 바뀌었으면 409 order_changed(화면이 새로 받음). 돌려줌: order · ver.
    name: "anaRowMove", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const qid = idIn(b.q_id, "줄 번호"), over = idIn(b.over, "옆 줄 번호");
      if (b.dir !== "up" && b.dir !== "down") fail("옮길 쪽은 up 또는 down 입니다.");
      const up = b.dir === "up";
      const { paper: p } = await paperById(tx, ws, access!, b.id, true);
      const rows = await qRows(tx, p.id), ids = rows.map((r) => r.id);
      const i = ids.indexOf(qid), j = ids.indexOf(over);
      if (i < 0 || j < 0) fail("그사이 줄이 지워졌습니다. 새로 불러온 뒤 다시 해 주세요.", 409, "order_changed");
      const done = up ? i === j - 1 : i === j + 1;
      if (done) return { ok: true, order: ids, ver: p.ver };
      if (up ? j !== i - 1 : j !== i + 1) fail("그사이 줄 순서가 바뀌었습니다. 새로 불러온 뒤 다시 해 주세요.", 409, "order_changed");
      const before = snapOf(rows, qid)!.after_id;
      const order = rows.map((r) => ({ id: r.id, q: pickQ(r) }));
      [order[i], order[j]] = [order[j], order[i]];
      await writeOrder(tx, p.id, order);
      const now = await qRows(tx, p.id);
      await logCell(tx, ws, me.email, { paper_id: p.id, q_id: qid, field: "#order", kind: "move", before, after: snapOf(now, qid)!.after_id, label: rowLabel(rows, qid) });
      const ver = await bumpPaper(tx, p.id, me.email);
      return { ok: true, order: now.map((r) => r.id), ver };
    },
  }),

  defineAction({
    // 엑셀로 올리기 적용(한 번에 적용하는 일): body id · base(화면이 연 ver) · questions(주면 문항 통째로) · comment · author(주면 그 칸만) · force.
    //   그사이 다른 분이 고쳤으면(ver 다름) 409 conflict — force = true 면 그래도 적용. 바뀐 내역에 올리기 전 내용 전체를 남겨 한 건 되돌리기로 살린다.
    name: "anaUpload", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const { key: k, paper: p } = await paperById(tx, ws, access!, b.id, true);
      if (b.questions == null && b.comment == null && b.author == null) fail("올릴 내용이 없습니다.");
      const qs = b.questions == null ? null : questionsIn(b.questions, k.year, k.grade);
      const comment = b.comment == null ? p.comment : textIn(b.comment, PAPER_LIMIT.comment, "총평");
      const author = b.author == null ? p.author : textIn(b.author, PAPER_LIMIT.author, "작성자");
      const base = Number(b.base);
      if (b.force !== true && (!Number.isSafeInteger(base) || base !== p.ver)) {
        fail(`이 시험을 여신 뒤 ${p.by_name || "다른 분"}이(가) 고쳤습니다. 최신 내용을 불러온 뒤 다시 올리거나, 그래도 올리기를 고르세요.`, 409, "conflict");
      }
      const rows = await qRows(tx, p.id);
      const before = { author: p.author, comment: p.comment, questions: rows.map((r) => ({ id: r.id, ...pickQ(r) })) };
      if (qs) await writeOrder(tx, p.id, qs.map((q) => ({ q: pickQ(q) })));
      await tx`update exam_analysis.papers set author = ${author}, comment = ${comment} where id = ${p.id}`;
      const now = await qRows(tx, p.id);
      const after = { author, comment, questions: now.map((r) => ({ id: r.id, ...pickQ(r) })) };
      await logCell(tx, ws, me.email, { paper_id: p.id, q_id: null, field: "*", kind: "upload", before, after, label: "엑셀로 올리기" });
      const ver = await bumpPaper(tx, p.id, me.email);
      return { ok: true, ...(await sheetOf(tx, p.id)), ver };
    },
  }),

  defineAction({
    // 바뀐 내역(최근 300건): 누가·언제·무엇을(줄·칸)·무엇에서 무엇으로. 옛 통째 저장 기록은 undoable = false 로 같이.
    //   kind: edit(칸) · paste(붙여넣기) · spell(존칭·오타 정정) · add · delete · move · upload · undo · save(옛 저장) · restore(옛 직전 저장본).
    //   엑셀로 올리기는 이전·이후를 문항 수·총평 글자 수로 줄여 보낸다(내용 전체는 되돌리기에만 씀).
    name: "anaLog", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const { paper: p } = await paperById(tx, ws, access!, b.id);
      // 새 기록(paper_log, 시험·시각 색인) 300건 + 옛 통째 저장 기록(audit_log) 300건을 시각으로 합쳐 300건
      const news = await tx`select l.*, coalesce(u.name, '') as by_name from (select ${logSel(tx)} from exam_analysis.paper_log where paper_id = ${p.id}
                             order by at desc, id desc limit ${LOG_MAX}) l left join core.users u on u.email = l.email`;
      const olds = await tx`select l.id::int as id, l.at, l.email, coalesce(u.name, '') as by_name, l.action from (select id, at, email, action from core.audit_log
                             where workspace_id = ${ws} and area = ${AREA} and action = any(${OLD_ACTIONS}) and detail->>'paper_id' = ${String(p.id)}
                             order by at desc, id desc limit ${LOG_MAX}) l left join core.users u on u.email = l.email`;
      const t = (v: unknown) => new Date(v as string).getTime();
      type R = { id: number; at: string; email: string; by_name: string; action: string; [k: string]: unknown };
      const rows = [...news.map((r) => ({ ...r, action: "" }) as unknown as R), ...(olds as unknown as R[])]
        .sort((x, y) => t(y.at) - t(x.at) || (x.action === "" ? 1 : 0) - (y.action === "" ? 1 : 0) || y.id - x.id).slice(0, LOG_MAX);
      const sum = (v: unknown) => {
        const o = (v ?? {}) as { questions?: unknown[]; comment?: string; author?: string };
        return { n: (o.questions ?? []).length, comment_chars: String(o.comment ?? "").length, author: String(o.author ?? "") };
      };
      return {
        ok: true,
        rows: rows.map((r) => {
          const d = r as Record<string, unknown>;
          if (r.action !== "") { // 옛 통째 저장: 번호는 음수(새 기록 번호와 겹치지 않게, 되돌리기 없음)
            return { id: -r.id, at: r.at, email: r.email, by_name: r.by_name, kind: r.action === OLD_ACTIONS[0] ? "save" : "restore", q_id: null, field: "", label: "통째 저장(옛 방식)", before: null, after: null, undoable: false };
          }
          const whole = d.field === "*";
          return { id: r.id, at: r.at, email: r.email, by_name: r.by_name, kind: d.kind, q_id: d.q_id ?? null, field: d.field, label: d.label ?? "",
            before: whole ? sum(d.before) : d.before ?? null, after: whole ? sum(d.after) : d.after ?? null, undoable: true };
        }),
      };
    },
  }),

  defineAction({
    // 한 건 되돌리기(입력): body id · log_id. 그 줄·그 칸에 더 나중 기록이 있으면 409 not_latest(최근 기록부터, 성적 입력과 같음).
    //   칸: 지금 값이 그 기록의 '이후'일 때만 '이전'으로(아니면 409 cell_conflict). 줄 생김 → 지움, 줄 지움 → 같은 번호·같은 자리(위 줄 다음, 없으면 그때 자리)에 되살림.
    //   자리: 지금 위 줄이 그 기록의 '이후'일 때만 '이전' 위 줄 다음으로. 엑셀로 올리기: 지금 내용이 올린 직후 그대로일 때만 올리기 전 내용으로.
    //   되돌린 것도 바뀐 내역(kind undo, 이전·이후가 뒤바뀐 기록)에 남아 그것을 다시 되돌릴 수 있다.
    name: "anaUndo", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const lid = idIn(b.log_id, "기록 번호");
      const { paper: p } = await paperById(tx, ws, access!, b.id, true);
      const [l] = await tx`select ${logSel(tx)} from exam_analysis.paper_log where id = ${lid} and paper_id = ${p.id} and workspace_id = ${ws}`;
      if (!l) fail("되돌릴 수 있는 기록이 아닙니다.", 404, "not_found");
      const d = l as unknown as CellLog & { id: number; at: string };
      if (await laterOf(tx, ws, p.id, d)) fail("이 줄(칸)에 더 나중 기록이 있습니다. 최근 기록부터 되돌려 주세요.", 409, "not_latest");
      const rows = await qRows(tx, p.id);
      const undo = (x: Omit<CellLog, "paper_id" | "kind">) => logCell(tx, ws, me.email, { paper_id: p.id, kind: "undo", ...x });
      const same = (a: unknown, c: unknown) => JSON.stringify(a ?? "") === JSON.stringify(c ?? "");
      if (d.field === "*") {
        const cur = { author: p.author, comment: p.comment, questions: rows.map((r) => pickQ(r)) };
        const aft = d.after as { author: string; comment: string; questions: (Question & { id: number })[] };
        if (!same(cur, { author: aft.author, comment: aft.comment, questions: aft.questions.map((q) => pickQ(q)) })) fail("올린 뒤에 내용이 바뀌었습니다. 새로 불러온 뒤 다시 하세요.", 409, "conflict");
        const bef = d.before as typeof aft;
        await writeOrder(tx, p.id, bef.questions.map((q) => ({ id: q.id, q: pickQ(q) })) /* 올리기 전 번호 그대로(올릴 때 지운 번호라 지금 줄과 겹치지 않음) */);
        await tx`update exam_analysis.papers set author = ${bef.author}, comment = ${bef.comment} where id = ${p.id}`;
        const now = await qRows(tx, p.id);
        await undo({ q_id: null, field: "*", before: { author: p.author, comment: p.comment, questions: rows.map((r) => ({ id: r.id, ...pickQ(r) })) },
          after: { author: bef.author, comment: bef.comment, questions: now.map((r) => ({ id: r.id, ...pickQ(r) })) }, label: "엑셀로 올리기 되돌리기" });
      } else if (d.field === "") {
        const has = rows.some((r) => r.id === d.q_id);
        const want = d.before as RowSnap | null, was = d.after as RowSnap | null;
        if (has !== (was !== null)) fail("그 뒤에 이 줄이 바뀌었습니다. 새로 불러온 뒤 다시 하세요.", 409, "conflict");
        if (want === null) {
          const s = snapOf(rows, d.q_id!);
          await tx`delete from exam_analysis.paper_questions where id = ${d.q_id}`;
          await undo({ q_id: d.q_id, field: "", before: s, after: null, label: d.label });
        } else {
          if (rows.length >= PAPER_LIMIT.questions) fail(`문항은 ${PAPER_LIMIT.questions}개까지라 되살릴 수 없습니다.`, 400, "too_many");
          const i = want.after_id === 0 ? 0 : rows.findIndex((r) => r.id === want.after_id) + 1;
          const at = i > 0 || want.after_id === 0 ? i : Math.min(Math.max(want.seq - 1, 0), rows.length);
          const order: { id?: number; q: Question }[] = rows.map((r) => ({ id: r.id, q: pickQ(r) }));
          order.splice(at, 0, { id: d.q_id!, q: pickQ(want.q) });
          await writeOrder(tx, p.id, order);
          await undo({ q_id: d.q_id, field: "", before: null, after: snapOf(await qRows(tx, p.id), d.q_id!), label: d.label });
        }
      } else if (d.field === "#order") {
        const s = snapOf(rows, d.q_id!) ?? fail("삭제된 줄입니다. 먼저 줄 삭제를 되돌리세요.", 409, "row_deleted");
        if (s.after_id !== Number(d.after)) fail("그 뒤에 줄 순서가 또 바뀌었습니다. 새로 불러온 뒤 다시 하세요.", 409, "conflict");
        const target = Number(d.before);
        if (target !== 0 && !rows.some((r) => r.id === target && r.id !== d.q_id)) fail("원래 위에 있던 줄이 지워져 자리를 되돌릴 수 없습니다.", 409, "conflict");
        const order: { id?: number; q: Question }[] = rows.filter((r) => r.id !== d.q_id).map((r) => ({ id: r.id, q: pickQ(r) }));
        const me0 = rows.find((r) => r.id === d.q_id)!;
        order.splice(target === 0 ? 0 : order.findIndex((x) => x.id === target) + 1, 0, { id: me0.id, q: pickQ(me0) });
        await writeOrder(tx, p.id, order);
        await undo({ q_id: d.q_id, field: "#order", before: s.after_id, after: target, label: d.label });
      } else if (d.q_id == null) {
        if (!isPaperField(d.field)) fail("되돌릴 수 있는 칸이 아닙니다.");
        const f = d.field as PaperField, now = String(p[f] ?? "");
        if (now !== String(d.after ?? "")) fail("그 뒤에 이 칸이 또 바뀌었습니다. 새로 불러온 뒤 다시 하세요.", 409, "cell_conflict");
        await tx`update exam_analysis.papers set ${tx({ [f]: String(d.before ?? "") } as Record<string, string>)} where id = ${p.id}`;
        await undo({ q_id: null, field: f, before: now, after: String(d.before ?? ""), label: d.label });
      } else {
        if (!isQField(d.field)) fail("되돌릴 수 있는 칸이 아닙니다.");
        const f = d.field as QField, r = rows.find((x) => x.id === d.q_id);
        if (!r) fail("삭제된 줄입니다. 먼저 줄 삭제를 되돌리세요.", 409, "row_deleted");
        if (r![f] !== String(d.after ?? "")) fail("그 뒤에 이 칸이 또 바뀌었습니다. 새로 불러온 뒤 다시 하세요.", 409, "cell_conflict");
        const v = String(d.before ?? "");
        if (blankRow({ ...pickQ(r!), [f]: v })) fail("되돌리면 빈 줄이 됩니다. 줄 삭제로 지워 주세요.", 409, "empty_row");
        await tx`update exam_analysis.paper_questions set ${tx({ [f]: v } as Record<string, string>)} where id = ${r!.id}`;
        await undo({ q_id: r!.id, field: f, before: r![f], after: v, label: d.label });
      }
      const ver = await bumpPaper(tx, p.id, me.email);
      return { ok: true, ...(await sheetOf(tx, p.id)), ver };
    },
  }),
];
