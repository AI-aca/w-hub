// 분석 › 문항 입력 자동 저장(새 [내신] 메뉴 화면용, 서버 바탕 3) — 칸 하나·여러 칸·줄 더하기·줄 삭제·줄 옮기기·엑셀로 올리기. 바뀐 내역·한 건 되돌리기는 cells_log.ts.
// 성적 입력(areas/naesin/rows.ts naesinCell·naesinPaste)과 같은 약속: 화면이 '고치기 전 값(from)'을 같이 보내고, 그사이 다른 분이 바꿨으면
//   쓰지 않고 { conflict: true, 지금 값 }을 돌려준다(화면 shared/ui/cell_queue 가 409 로 바꿔 충돌 창). 이미 그 값이면 그대로 성공(다시 보내기 안전).
//   여러 칸·엑셀로 올리기는 하나라도 틀리거나 남이 바꾼 칸이 있으면 아무것도 넣지 않는다(400 bad_value · 409 cell_conflict · 409 conflict).
// 옛 동작(anaGet·anaSave·anaRestore·anaDelete …)과 응답은 그대로 — 지금 화면은 그대로 돈다. 모든 쓰기는 시험 저장 표시(ver)를 올려 옛 화면의 30초 확인도 알아챈다.
// 권한: 보기(anaSheet·anaLog) = 열람, 쓰기 = 입력. 센터 범위는 학교의 센터(lib/paper_cells.ts paperById·lib/paper_scope.ts paperKey).
// 바뀐 내역은 exam_analysis.paper_log(0019)에, 원장님 관리 › 변경 기록(core.audit_log)에는 사람·시험·날짜마다 한 줄만(lib/paper_cells.ts logCell).
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, Fail, numIn, numOpt, str } from "../../lib/util.ts";
import { PAPER_LIMIT, publicContent, QF, type QField, type Question } from "../../lib/paper_calc.ts";
import { askMemo, backupInfo, backupOf, keepMemo, memoOf, paperKey, questionsIn, textIn } from "../../lib/paper_scope.ts";
import type { Tx } from "../../lib/db.ts";
import { wasIn } from "../../lib/mock_setcell.ts";
import { seenNotes } from "../../lib/paper_notes.ts";
import {
  blankRow, bumpPaper, ensurePaper, idIn, isPaperField, isQField, logCell, PAPER_FIELD_KO, type PaperField, paperById, paperNow,
  paperValue, pickQ, qIdIn, qRows, Q_KO, qValue, rowLabel, snapOf, writeOrder,
} from "../../lib/paper_cells.ts";
import { josa } from "../../lib/josa.ts";

const AREA = "analysis";
/** 여러 칸 한 번에(붙여넣기·존칭·오타 정정 적용): 문항 200줄 × 9칸 + 시험 칸 3 을 넘지 않게 */
export const MAX_CELLS = 2000;
const list = (a: string[]) => `${a.slice(0, 15).join(", ")}${a.length > 15 ? " …" : ""}`;

interface Cell { q_id: number | null; field: QField | PaperField; value: unknown; from: unknown; was: unknown[] }
/** 칸 하나 받기(줄 번호가 있으면 문항 칸, 없으면 시험 칸) */
function cellIn(x: Record<string, unknown>): Cell {
  const q = qIdIn(x.q_id);
  if (q === null ? !isPaperField(x.field) : !isQField(x.field)) fail(q === null ? "시험 칸은 작성자·총평·비고입니다." : "고칠 수 없는 칸입니다.");
  if (q !== null && x.field === "note") fail("비고 칸은 세부 내용으로 합칩니다. 지금은 비고를 고칠 수 없습니다(적어 둔 비고는 그대로 있습니다). 잠시 뒤 화면을 새로 고쳐 세부 내용에 적어 주세요.", 400, "old_screen");
  return { q_id: q, field: x.field as QField | PaperField, value: x.value, from: x.from, was: wasIn(x.was) };
}
const fromText = (v: unknown) => (v == null ? "" : String(v));

/** 화면에 돌려주는 시험 하나(번호 포함 문항) */
export async function sheetOf(tx: Tx, id: number) {
  return { paper: await paperNow(tx, id), questions: await qRows(tx, id) };
}

/** 번호 칸이 있는 열쇠(학교·학년도·학년·학기)를 새 동작에서 먼저 검사(옛 동작이 같이 쓰는 paperKey 는 그대로 — 검수 낮음-3) */
const keyNums = (b: Record<string, unknown>) => {
  numIn(b.school_id, "학교"); numIn(b.school_year, "학년도"); numIn(b.grade, "학년"); numIn(b.semester, "학기");
};

export default [
  defineAction({
    // 시험 하나 열기(번호 포함): 열쇠(학교·학년도·과목·학년·학기·시험)로. 시험이 아직 없으면 paper = null, 문항 없음.
    //   anaGet 과 같은 검사·같은 시험 — 다른 점: 문항마다 줄 번호(id)·순서(seq)가 있어 칸 저장에 쓴다. 직전 저장본은 시험이 없을 때만 요약을 준다(backup — 지운 시험 [되살리기] anaRestore). 있을 때는 바뀐 내역이 대신함.
    name: "anaSheet", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      keyNums(b);
      const k = await paperKey(tx, ws, access!, b);
      const [p] = await tx`select id::int as id from exam_analysis.papers where workspace_id = ${ws} and school_id = ${k.school_id} and school_year = ${k.year}
                             and subject = ${k.subject} and grade = ${k.grade} and semester = ${k.semester} and period = ${k.period}`;
      if (!p) return { ok: true, layout: k.layout, level: k.level, paper: null, questions: [], ver: 0, backup: backupInfo(await backupOf(tx, ws, k)) };
      const s = await sheetOf(tx, p.id as number);
      return { ok: true, layout: k.layout, level: k.level, ...s, ver: s.paper.ver };
    },
  }),

  defineAction({
    // 시험 만들기(입력): 처음 칸을 저장하기 전에 화면이 부른다(성적 입력 naesinExamEnsure 와 같음). 같은 열쇠가 있으면 그 시험(created = false).
    name: "anaEnsure", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      keyNums(b);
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
        if (want === now) return { ok: true, paper: p, ver: p.ver, prev_ver: p.ver };
        if (fromText(c.from) !== now) return { ok: true, conflict: true, paper: p, ver: p.ver, prev_ver: p.ver };
        await tx`update exam_analysis.papers set ${tx({ [f]: want } as Record<string, string>)} where id = ${p.id}`;
        await logCell(tx, ws, me.email, { paper_id: p.id, q_id: null, field: f, kind: "edit", before: now, after: want, label: PAPER_FIELD_KO[f] });
        const ver = await bumpPaper(tx, p.id, me.email);
        return { ok: true, paper: await paperNow(tx, p.id), ver, prev_ver: p.ver };
      }
      const rows = await qRows(tx, p.id), f = c.field as QField;
      const r = rows.find((x) => x.id === c.q_id);
      if (!r) return { ok: true, conflict: true, deleted: true, row: null, ver: p.ver, prev_ver: p.ver };
      const where = rowLabel(rows, r.id), want = qValue(f, c.value, k, where), now = r[f];
      if (want === now) return { ok: true, row: r, ver: p.ver, prev_ver: p.ver };
      if (fromText(c.from) !== now) return { ok: true, conflict: true, row: r, ver: p.ver, prev_ver: p.ver };
      const next = { ...pickQ(r), [f]: want };
      if (blankRow(next)) {
        await tx`delete from exam_analysis.paper_questions where id = ${r.id}`;
        await logCell(tx, ws, me.email, { paper_id: p.id, q_id: r.id, field: "", kind: "delete", before: snapOf(rows, r.id), after: null, label: where });
        return { ok: true, removed: true, row: null, ver: await bumpPaper(tx, p.id, me.email), prev_ver: p.ver };
      }
      await tx`update exam_analysis.paper_questions set ${tx({ [f]: want } as Record<string, string>)} where id = ${r.id}`;
      if (f === "content") await seenNotes(tx, [r.id]);
      await logCell(tx, ws, me.email, { paper_id: p.id, q_id: r.id, field: f, kind: "edit", before: now, after: want, label: where });
      const ver = await bumpPaper(tx, p.id, me.email);
      return { ok: true, row: { ...r, [f]: want }, ver, prev_ver: p.ver };
    },
  }),

  defineAction({
    // 여러 칸 한 번에(엑셀에서 붙여넣기 · 존칭·오타 정정 적용): cells = [{ q_id?, field, value, from, was?(답을 잃은 앞 값들) }], why = 'paste' | 'spell'(바뀐 내역 이름).
    //   아무것도 넣지 않고 목록을 알리는 경우: 틀린 칸(400 bad_value) · 그사이 다른 분이 바꾼 칸·없어진 줄(409 cell_conflict) · 2,000칸 초과(400 too_many).
    //   빈 줄이 된 줄은 지운다(칸 하나와 같음). 붙여넣어 세부 내용의 메모가 없어지면 409 memo_lost(memo_ok = 보고 그대로 하라고 함). 돌려줌: 시험 전체(paper·questions) · ver · changed(바뀐 칸 수) · removed(지운 줄 번호).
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
      const lost: string[] = []; // 붙여넣으면 없어질 메모(문항 번호) — 엑셀로 올리기와 같이 저장하기 전에 묻는다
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
        // was = 이 화면이 앞서 보냈지만 답을 잃은 값들: 지금 값이 그것이면 다른 분이 바꾼 것이 아니다(답만 끊긴 뒤 고친 표를 다시 붙임)
        const mine = () => c.was.some((w) => { try { return (r ? qValue(c.field as QField, w, k, "") : paperValue(c.field as PaperField, w)) === now; } catch { return false; } });
        if (fromText(c.from) !== now && !mine()) { clash.push(where); continue; }
        if (r && why === "paste" && c.field === "content" && memoOf(now) && memoOf(v) !== memoOf(now)) {
          if (!memoOf(v) && publicContent(v) === publicContent(now) && now.length <= PAPER_LIMIT.content) continue; // 세부 내용은 그대로이고 메모만 빠진 글 → 메모를 남긴다(합쳐서 한도를 넘으면 keepMemo 와 같이 묻는다)
          lost.push(r.no ? `${r.no}번` : "번호 없는 줄");
        }
        todo.push({ c, where, before: now, v });
      }
      if (bad.length) fail(`틀린 칸이 ${bad.length}개 있어 아무것도 넣지 않았습니다: ${list(bad)}`, 400, "bad_value");
      if (clash.length) fail(`그사이 다른 분이 바꾼 칸이 ${clash.length}개 있어 아무것도 넣지 않았습니다: ${list(clash)}. 다시 불러온 뒤 해 주세요.`, 409, "cell_conflict");
      askMemo(lost, b.memo_ok);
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
        await tx`update exam_analysis.paper_questions set ${tx(next.get(id)! as unknown as Record<string, string>, ...QF.filter((f) => f !== "note"))} where id = ${id}`;
      }
      await seenNotes(tx, todo.filter((t) => t.c.field === "content").map((t) => t.c.q_id!));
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
        if (had) return { ok: true, exists: true, row: had, order: rows.map((r) => r.id), ver: p.ver, prev_ver: p.ver };
      }
      const vals = (b.values && typeof b.values === "object" && !Array.isArray(b.values) ? b.values : {}) as Record<string, unknown>;
      const where = `${rows.length + 1}번째 줄`;
      const q = pickQ(Object.fromEntries(QF.map((f) => [f, qValue(f, vals[f], k, where)])) as Question);
      if (q.note) fail(`${where}은 비고를 세부 내용에 합치면 ${PAPER_LIMIT.content.toLocaleString()}자를 넘습니다. 글을 줄여 주세요.`); // 새로 고치지 않은 화면이 보낸 비고
      if (blankRow(q)) fail("빈 줄은 저장하지 않습니다. 번호 말고 칸 하나 이상에 값을 넣어 주세요.", 400, "empty_row");
      if (rows.length >= PAPER_LIMIT.questions) fail(`문항은 ${PAPER_LIMIT.questions}개까지입니다.`, 400, "too_many");
      let at = rows.length, moved = false;
      const aid = numOpt(b.after_id, "위 줄 번호", 0);
      if (aid !== null) {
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
      return { ok: true, row: now.find((r) => r.id === nid), order: now.map((r) => r.id), moved, ver, prev_ver: p.ver };
    },
  }),

  defineAction({
    // 줄 삭제: 바뀐 내역에 줄 내용과 자리를 남기고 지운다(되돌리기로 같은 번호·같은 자리에 되살림). 이미 없으면 그대로 성공.
    //   from(화면이 본 문항 칸 값들)을 보내면, 하나라도 다르면 지우지 않고 { conflict: true, row(지금 줄), ver }.
    name: "anaRowDelete", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const qid = idIn(b.q_id, "줄 번호");
      const { paper: p } = await paperById(tx, ws, access!, b.id, true);
      const rows = await qRows(tx, p.id);
      const s = snapOf(rows, qid);
      if (!s) return { ok: true, order: rows.map((r) => r.id), ver: p.ver, prev_ver: p.ver };
      const now = rows.find((r) => r.id === qid)!, from = b.from as Record<string, unknown> | null | undefined;
      if (from != null) {
        if (typeof from !== "object" || Array.isArray(from)) fail("화면이 본 줄이 올바르지 않습니다.");
        if (QF.some((f) => f !== "note" && f in from && fromText(from[f]) !== now[f])) return { ok: true, conflict: true, row: now, ver: p.ver, prev_ver: p.ver };
      }
      await tx`delete from exam_analysis.paper_questions where id = ${qid}`;
      await logCell(tx, ws, me.email, { paper_id: p.id, q_id: qid, field: "", kind: "delete", before: s, after: null, label: rowLabel(rows, qid) });
      const ver = await bumpPaper(tx, p.id, me.email);
      return { ok: true, order: rows.filter((r) => r.id !== qid).map((r) => r.id), ver, prev_ver: p.ver };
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
      if (i < 0 || j < 0) fail("그사이 줄이 삭제됐습니다. 다시 불러온 뒤 해 주세요.", 409, "order_changed");
      const done = up ? i === j - 1 : i === j + 1;
      if (done) return { ok: true, order: ids, ver: p.ver, prev_ver: p.ver };
      if (up ? j !== i - 1 : j !== i + 1) fail("그사이 줄 순서가 바뀌었습니다. 다시 불러온 뒤 해 주세요.", 409, "order_changed");
      const before = snapOf(rows, qid)!.after_id;
      const order = rows.map((r) => ({ id: r.id, q: pickQ(r) }));
      [order[i], order[j]] = [order[j], order[i]];
      await writeOrder(tx, p.id, order);
      const now = await qRows(tx, p.id);
      await logCell(tx, ws, me.email, { paper_id: p.id, q_id: qid, field: "#order", kind: "move", before, after: snapOf(now, qid)!.after_id, label: rowLabel(rows, qid) });
      const ver = await bumpPaper(tx, p.id, me.email);
      return { ok: true, order: now.map((r) => r.id), ver, prev_ver: p.ver };
    },
  }),

  defineAction({
    // 엑셀로 올리기 적용(한 번에 적용하는 일): body id · base(화면이 연 ver) · questions(주면 문항 통째로) · comment · author(주면 그 칸만) · force.
    //   그사이 다른 분이 고쳤으면(ver 다름) 409 conflict — force = true 면 그래도 적용. 바뀐 내역에 올리기 전 내용 전체를 남겨 한 건 되돌리기로 살린다.
    name: "anaUpload", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const base = numOpt(b.base, "저장 표시", 0);
      const { key: k, paper: p } = await paperById(tx, ws, access!, b.id, true);
      if (b.questions == null && b.comment == null && b.author == null) fail("올릴 내용이 없습니다.");
      const qs = b.questions == null ? null : questionsIn(b.questions, k.year, k.grade);
      const comment = b.comment == null ? p.comment : textIn(b.comment, PAPER_LIMIT.comment, "총평");
      const author = b.author == null ? p.author : textIn(b.author, PAPER_LIMIT.author, "작성자");
      if (b.force !== true && base !== p.ver) {
        fail(`이 시험을 여신 뒤 ${josa(p.by_name || "다른 분", "이")} 고쳤습니다. 최신 내용을 불러온 뒤 다시 올리거나, 그래도 올리기를 고르세요.`, 409, "conflict");
      }
      const rows = await qRows(tx, p.id);
      const before = { author: p.author, comment: p.comment, questions: rows.map((r) => ({ id: r.id, ...pickQ(r) })) };
      const kept = qs && keepMemo(before.questions, qs);
      if (kept) { askMemo(kept.lost, b.memo_ok); await writeOrder(tx, p.id, kept.questions.map((q) => ({ q: pickQ(q) }))); }
      await tx`update exam_analysis.papers set author = ${author}, comment = ${comment} where id = ${p.id}`;
      const now = await qRows(tx, p.id);
      const after = { author, comment, questions: now.map((r) => ({ id: r.id, ...pickQ(r) })) };
      await logCell(tx, ws, me.email, { paper_id: p.id, q_id: null, field: "*", kind: "upload", before, after, label: "엑셀로 올리기" });
      const ver = await bumpPaper(tx, p.id, me.email);
      return { ok: true, ...(await sheetOf(tx, p.id)), ver };
    },
  }),
];
