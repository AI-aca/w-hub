// 분석 › 문항 입력 바뀐 내역(anaLog)·한 건 되돌리기(anaUndo) — 새 [내신] 메뉴 화면용(서버 바탕 3). 칸·줄 저장은 cells.ts.
// 바뀐 내역 = exam_analysis.paper_log(0019) + 0019 전의 옛 통째 저장(core.audit_log, 부분 색인 audit_log_paper_save_idx).
// 권한: 바뀐 내역 = 열람, 되돌리기 = 입력. 센터 범위는 학교의 센터(lib/paper_cells.ts paperById).
import { defineAction } from "../../lib/registry.ts";
import { fail } from "../../lib/util.ts";
import { PAPER_LIMIT, POINTS_ONLY, type QField, type Question } from "../../lib/paper_calc.ts";
import type { Tx } from "../../lib/db.ts";
import { seenNotes } from "../../lib/paper_notes.ts";
import {
  blankRow, bumpPaper, type CellLog, idIn, isPaperField, isQField, logCell, type PaperField, logSel, paperById, pickQ, qRows, type RowSnap, snapOf, WHOLE_KINDS, writeOrder,
} from "../../lib/paper_cells.ts";
import { sheetOf } from "./cells.ts";

const AREA = "analysis";
const LOG_MAX = 300;
/** 옛 통째 저장 기록(같은 시험 번호): 바뀐 내역에 '되돌리기 없음'으로 같이 보인다 */
const OLD_ACTIONS = ["문항 분석 저장", "문항 분석 직전 저장본 되돌리기"];

/** 그 기록 뒤에 '더 나중 기록'이 있는가(되돌리기는 최근 기록부터, 성적 입력 naesinUndo 와 같은 규칙). 누가 했든 같다.
 *  기록 종류 × 그 뒤에 올 수 있는 기록(검수 Z7mK 중간-2, docs/내신화면_서버.md 4절 표):
 *   - 통째('*': 엑셀로 올리기·통째 저장·직전 저장본 되돌리기·일괄 가져오기·AI 분석 확정)가 뒤에 있으면 모든 기록이 막힌다. 통째 기록은 그 뒤의 모든 기록에 막힌다.
 *   - 줄 생김·없어짐(field ''): 같은 줄의 뒤 기록 전부(칸·자리·줄) — 줄을 지우는 되돌리기가 나중 내용까지 지우지 않게.
 *   - 칸·자리: 같은 줄·같은 칸(자리)의 뒤 기록 + 같은 줄의 줄 생김·없어짐. 같은 줄의 다른 칸·자리 기록은 막지 않는다(되돌려도 그것을 건드리지 않음).
 *   - 시험 칸(작성자·총평·비고): 같은 칸.
 *  0019 전(또는 옛 서버로 되돌려 배포한 동안)의 통째 저장은 core.audit_log 에만 있다 — 시험 번호·시각으로 찾는다(0019 색인 audit_log_paper_save_idx,
 *  조건 글자가 색인 조건과 같아야 색인을 씀). 시각은 DB 안의 값끼리 비교한다(JS 시각은 1/1000초까지라 같은 1/1000초 안이 틀어짐 — 검수 낮음-2) */
async function laterOf(tx: Tx, ws: string, pid: number, l: { id: number; field: string; q_id: number | null }): Promise<boolean> {
  const row = l.q_id !== null;
  const [r] = await tx`select 1 from exam_analysis.paper_log where paper_id = ${pid} and id > ${l.id}
    and (${l.field === "*"} or field = '*' or (q_id is not distinct from ${l.q_id} and (field = ${l.field} or (${row} and (${l.field === ""} or field = ''))))) limit 1`;
  if (r) return true;
  const [o] = await tx`select 1 from core.audit_log where workspace_id = ${ws} and area = 'analysis' and action in ('문항 분석 저장', '문항 분석 직전 저장본 되돌리기')
    and detail->>'paper_id' = ${String(pid)} and at > (select at from exam_analysis.paper_log where id = ${l.id}) limit 1`;
  return !!o;
}
export default [

  defineAction({
    // 바뀐 내역(최근 300건): 누가·언제·무엇을(줄·칸)·무엇에서 무엇으로. 옛 통째 저장 기록은 undoable = false 로 같이.
    //   kind: edit(칸) · paste(붙여넣기) · spell(존칭·오타 정정) · add · delete · move · upload · undo · save(옛 저장) · restore(옛 직전 저장본) · import(일괄 가져오기).
    //   엑셀로 올리기는 이전·이후를 문항 수·총평 글자 수로 줄여 보낸다(내용 전체는 되돌리기에만 씀). save·restore·import 는 같은 모양 { n, comment_chars, author }(처음 만든 시험은 이전 null).
    //   0019 전의 옛 통째 저장(변경 기록에만 있는 줄)은 번호가 음수 · 이전·이후 null.
    name: "anaLog", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const { paper: p } = await paperById(tx, ws, access!, b.id);
      // 새 기록(paper_log, 시험·시각 색인) 300건 + 옛 통째 저장 기록(audit_log) 300건을 시각으로 합쳐 300건.
      //   통째 저장·되돌리기는 지금 서버에서는 paper_log 에도 남는다(같은 거래라 시각이 같음) — 그 audit_log 줄은 빼고, 0019 전(또는 옛 서버로 되돌려 배포한 동안)의 것만.
      //   audit_log 는 색인 audit_log_paper_save_idx(0019)로 찾는다: 조건 글자(area·action)가 색인 조건과 같아야 해서 값으로 넘기지 않고 적어 둔다(검수 낮음-4)
      const news = await tx`select l.*, coalesce(u.name, '') as by_name from (select ${logSel(tx)} from exam_analysis.paper_log where paper_id = ${p.id}
                             order by at desc, id desc limit ${LOG_MAX}) l left join core.users u on u.email = l.email`;
      const olds = await tx`select l.id::int as id, l.at, l.email, coalesce(u.name, '') as by_name, l.action from (select a.id, a.at, a.email, a.action from core.audit_log a
                             where a.workspace_id = ${ws} and a.area = 'analysis' and a.action in ('문항 분석 저장', '문항 분석 직전 저장본 되돌리기') and a.detail->>'paper_id' = ${String(p.id)}
                               and not exists (select 1 from exam_analysis.paper_log w where w.paper_id = ${p.id} and w.at = a.at and w.field = '*' and w.kind in ('save', 'restore'))
                             order by a.at desc, a.id desc limit ${LOG_MAX}) l left join core.users u on u.email = l.email`;
      const t = (v: unknown) => new Date(v as string).getTime();
      type R = { id: number; at: string; email: string; by_name: string; action: string; [k: string]: unknown };
      const rows = [...news.map((r) => ({ ...r, action: "" }) as unknown as R), ...(olds as unknown as R[])]
        .sort((x, y) => t(y.at) - t(x.at) || (x.action === "" ? 1 : 0) - (y.action === "" ? 1 : 0) || y.id - x.id).slice(0, LOG_MAX);
      const sum = (v: unknown) => {
        const o = (v ?? {}) as { questions?: unknown[]; comment?: string; author?: string };
        return { n: (o.questions ?? []).length, comment_chars: String(o.comment ?? "").length, author: String(o.author ?? "") };
      };
      // 옛 비고 칸의 배점뿐인 글('3점')은 응답에 싣지 않는다(원장님 12-29). 앞뒤가 모두 그런 글 · 빈 글이면 그 기록 줄도 뺌. 줄 통째 기록은 비고를 '[메모]' 줄로 합친 모양으로
      const noPts = (v: unknown) => (POINTS_ONLY.test(String(v ?? "").trim()) ? "" : v ?? null);
      const cellOf = (f: unknown, v: unknown) => {
        const o = v as { q?: Partial<Question> } | null;
        return f === "note" ? noPts(v) : o && typeof o === "object" && o.q ? { ...o, q: pickQ(o.q) } : v ?? null;
      };
      const show = rows.filter((r) => r.field !== "note" || !!noPts(r.before) || !!noPts(r.after));
      return {
        ok: true,
        rows: show.map((r) => {
          const d = r as Record<string, unknown>;
          if (r.action !== "") { // 옛 통째 저장: 번호는 음수(새 기록 번호와 겹치지 않게, 되돌리기 없음)
            return { id: -r.id, at: r.at, email: r.email, by_name: r.by_name, kind: r.action === OLD_ACTIONS[0] ? "save" : "restore", q_id: null, field: "", label: "통째 저장(옛 방식)", before: null, after: null, undoable: false };
          }
          const whole = d.field === "*", fixed = (WHOLE_KINDS as readonly string[]).includes(String(d.kind)); // 통째 바뀜: 이전·이후가 이미 수(문항 수·총평 글자 수·작성자)
          return { id: r.id, at: r.at, email: r.email, by_name: r.by_name, kind: d.kind, q_id: d.q_id ?? null, field: d.field, label: d.label === "직전 저장본 되돌리기" ? "이전 버전 되돌리기" : d.label ?? "", // 기록에 저장된 옛 이름은 그대로 두고 보일 때만 새 이름
            before: fixed ? d.before ?? null : whole ? sum(d.before) : cellOf(d.field, d.before), after: fixed ? d.after ?? null : whole ? sum(d.after) : cellOf(d.field, d.after), undoable: !fixed };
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
      if ((WHOLE_KINDS as readonly string[]).includes(d.kind)) fail("통째 저장·이전 버전 되돌리기·일괄 가져오기·AI 분석 확정은 한 건 되돌리기가 없습니다. 이전 버전 되돌리기를 쓰세요.", 400, "not_undoable");
      if (await laterOf(tx, ws, p.id, d)) fail("이 줄(칸)에 더 나중 기록이 있습니다. 최근 기록부터 되돌려 주세요.", 409, "not_latest");
      const rows = await qRows(tx, p.id);
      const undo = (x: Omit<CellLog, "paper_id" | "kind">) => logCell(tx, ws, me.email, { paper_id: p.id, kind: "undo", ...x });
      const same = (a: unknown, c: unknown) => JSON.stringify(a ?? "") === JSON.stringify(c ?? "");
      if (d.field === "*") {
        const cur = { author: p.author, comment: p.comment, questions: rows.map((r) => pickQ(r)) };
        const aft = d.after as { author: string; comment: string; questions: (Question & { id: number })[] };
        if (!same(cur, { author: aft.author, comment: aft.comment, questions: aft.questions.map((q) => pickQ(q)) })) fail("올린 뒤에 내용이 바뀌었습니다. 다시 불러온 뒤 해 주세요.", 409, "conflict");
        const bef = d.before as typeof aft;
        await writeOrder(tx, p.id, bef.questions.map((q) => ({ id: q.id, q: pickQ(q) })) /* 올리기 전 번호 그대로(올릴 때 지운 번호라 지금 줄과 겹치지 않음) */);
        await tx`update exam_analysis.papers set author = ${bef.author}, comment = ${bef.comment} where id = ${p.id}`;
        const now = await qRows(tx, p.id);
        await undo({ q_id: null, field: "*", before: { author: p.author, comment: p.comment, questions: rows.map((r) => ({ id: r.id, ...pickQ(r) })) },
          after: { author: bef.author, comment: bef.comment, questions: now.map((r) => ({ id: r.id, ...pickQ(r) })) }, label: "엑셀로 올리기 되돌리기" });
      } else if (d.field === "") {
        const has = rows.some((r) => r.id === d.q_id);
        const want = d.before as RowSnap | null, was = d.after as RowSnap | null;
        if (has !== (was !== null)) fail("그 뒤에 이 줄이 바뀌었습니다. 다시 불러온 뒤 해 주세요.", 409, "conflict");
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
        if (s.after_id !== Number(d.after)) fail("그 뒤에 줄 순서가 또 바뀌었습니다. 다시 불러온 뒤 해 주세요.", 409, "conflict");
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
        if (now !== String(d.after ?? "")) fail("그 뒤에 이 칸이 또 바뀌었습니다. 다시 불러온 뒤 해 주세요.", 409, "cell_conflict");
        await tx`update exam_analysis.papers set ${tx({ [f]: String(d.before ?? "") } as Record<string, string>)} where id = ${p.id}`;
        await undo({ q_id: null, field: f, before: now, after: String(d.before ?? ""), label: d.label });
      } else {
        if (!isQField(d.field)) fail("되돌릴 수 있는 칸이 아닙니다.");
        if (d.field === "note") fail("비고 칸은 세부 내용으로 합칩니다. 잠시 뒤 화면을 새로 고쳐 세부 내용에서 고쳐 주세요.", 409, "not_undoable");
        const f = d.field as QField, r = rows.find((x) => x.id === d.q_id);
        if (!r) fail("삭제된 줄입니다. 먼저 줄 삭제를 되돌리세요.", 409, "row_deleted");
        if (r![f] !== String(d.after ?? "")) fail("그 뒤에 이 칸이 또 바뀌었습니다. 다시 불러온 뒤 해 주세요.", 409, "cell_conflict");
        const v = String(d.before ?? "");
        if (blankRow({ ...pickQ(r!), [f]: v })) fail("되돌리면 빈 줄이 됩니다. 줄 삭제를 쓰세요.", 409, "empty_row");
        await tx`update exam_analysis.paper_questions set ${tx({ [f]: v } as Record<string, string>)} where id = ${r!.id}`;
        if (f === "content") await seenNotes(tx, [r!.id]);
        await undo({ q_id: r!.id, field: f, before: r![f], after: v, label: d.label });
      }
      const ver = await bumpPaper(tx, p.id, me.email);
      return { ok: true, ...(await sheetOf(tx, p.id)), ver };
    },
  }),
];
