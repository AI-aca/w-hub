// 기출 문항 입력 표에 여러 칸 붙여넣기(엑셀 · 시트). 저장된 줄 · 아직 저장되지 않은 줄 · 빈 시험의 첫 줄이 모두 같은 길이다(틀121):
//   저장된 줄은 anaCells 한 번에(하나라도 틀리면 아무것도 넣지 않음), 새 줄은 그다음 한 줄씩 anaRowAdd. 줄이 모자라면 새 줄을 만들어 넣는다.
//   전에는 저장된 줄에만 이 길을 붙여, 새 줄에 붙이면 표 전체가 첫 칸 하나에 들어가 말없이 저장됐다.
import { api, ApiError } from "../../shared/core/api";
import { memoLines, PAPER_LIMIT, type QField } from "../../shared/core/paper_calc";
import { keptMsg, pasteCellsOf } from "../../shared/core/paste_grid";
import { mySaves } from "../../shared/ui/cell_queue";
import { errMsg, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { isMade, rowNow, rowsWait } from "./add_line";
import { applySheetRes, cKey, D, E, ensurePaper, hasContent, onPaper, openEditor, type PaperRow, paperHere, pasteHold, pasteTried, pushNew, rowSaving, saveQCell, type SheetQ } from "./editor";
import { withMemoAsk } from "./memo_ask";
import { askOff } from "./offlist";
import { pasteRows } from "./row_keep";

type Sheet = { paper: PaperRow | null; questions: SheetQ[]; ver: number; changed: number };
/** 한글 · 워드 · 웹에서 복사한 여러 줄 글(표가 아님)을 글 칸에 붙이는 것 — 줄로 나누지 않고 평소 붙여넣기처럼 그 칸에 */
const plainText = (dt: DataTransfer | null, lines: string[][], f: QField): boolean => {
  const h = dt?.getData("text/html") ?? "";
  return f === "content" && !!h && !/<t(able|r|d)\b/i.test(h) && lines.every((l) => l.length === 1);
};

export async function pasteCells(app: App, e: ClipboardEvent, r0: number, cols: QField[], c0: number): Promise<void> {
  const lines = pasteCellsOf(e.clipboardData?.getData("text") ?? "", true);
  if (!lines || plainText(e.clipboardData, lines, cols[c0])) return;
  e.preventDefault();
  const was = paperHere(), seen = E.rows.slice(r0, r0 + lines.length); // 누른 때에 보이던 줄: 기다리는 사이 윗줄이 빠지거나 자리가 바뀌면 몇 번째인지로는 다른 문항이 된다
  await mySaves(() => E.pend); if (!onPaper(was)) return; // 기다리는 사이 다른 시험으로 옮김
  const at = paperHere(), got = pasteRows(seen, lines.length, E.rows);
  if (!got) { toast("그사이 줄이 바뀌어 아무것도 넣지 않았습니다. 표를 확인한 뒤 다시 붙여넣어 주세요.", "bad"); return; }
  const { to, extra } = got; // extra = 모자라 더 만드는 줄
  const rows = [...E.rows, ...extra], cells: { q_id: number; field: QField; value: string; from: string }[] = [];
  const news: { row: SheetQ; set: Partial<Record<QField, string>> }[] = [], look: { row: number; field: QField; value: string; from: string }[] = [], over: string[] = [];
  let kept = 0; // 붙여넣은 글이 빈칸인데 값이 있는 칸(있던 값 그대로 — 지우지 않음, 총괄 12-27)
  lines.forEach((vals, i) => {
    const row = to[i], nth = rows.indexOf(row), set: Partial<Record<QField, string>> = {};
    vals.forEach((raw, j) => {
      const field = cols[c0 + j], value = (field === "content" ? memoLines(raw) : raw.replace(/\n+/g, " ")).trim(), from = field ? String(row[field] ?? "") : "";
      if (!field) { if (value) over.push(`${nth + 1}번째 줄 ‘${value.length > 20 ? `${value.slice(0, 20)}…` : value}’`); return; }
      if (!value && from) { if (row.id || field !== "no") kept++; return; }
      if (row.id) cells.push({ q_id: row.id, field, value, from }); else if (value) set[field] = value; else return;
      look.push({ row: nth, field, value, from });
    });
    if (Object.keys(set).length) news.push({ row, set });
  });
  const tell = () => { // 빠진 칸은 [닫기]까지 남긴다(다음 알림에 접히지 않게)
    if (over.length) toast(`표 밖으로 넘친 ${over.length}칸은 넣지 않았습니다: ${over.slice(0, 5).join(" · ")}${over.length > 5 ? ` 외 ${over.length - 5}칸` : ""}`, "", { keep: true });
    if (kept) toast(keptMsg(kept), "", { keep: true });
  };
  if (!look.length) { tell(); return; }
  if (look.length > 2000) { toast(`한 번에 붙여넣을 수 있는 칸은 2,000칸까지입니다(이번 ${look.length}칸).`, "bad"); return; }
  const total = E.rows.filter((x) => x.id).length + news.length;
  if (news.length && total > PAPER_LIMIT.questions) { toast(`문항은 ${PAPER_LIMIT.questions}개까지입니다(붙여넣으면 ${total}개). 아무것도 넣지 않았습니다.`, "bad"); return; }
  if (!(await askOff(E.layout, E.level, look)) || !onPaper(at)) return;
  let res: Sheet | null = null;
  const put = new Map(cells.map((c) => [cKey(c.q_id, c.field), c]));
  if (cells.length) {
    E.pend++; app.redraw();
    try {
      res = await withMemoAsk((memo_ok) => pasteHold(() => rowsWait(() => rowSaving(app, () => api<Sheet>("anaCells", { ws: at.ws, id: at.id, cells: [...put].map(([k, c]) => ({ ...c, was: pasteTried(k) })), why: "paste", memo_ok }))),
        (k, x) => { const c = put.get(k), q = c && x.questions.find((y) => y.id === c.q_id); return q && String(q[c!.field] ?? ""); }, new Map([...put].map(([k, c]) => [k, c.value]))), ` 붙여넣는 시험은 ${at.name}입니다.`);
      if (!res) { toast("붙여넣기를 그만두었습니다. 아무것도 넣지 않았습니다."); return; }
    } catch (err) {
      toast(errMsg(err), "bad");
      if (err instanceof ApiError && err.code === "cell_conflict" && onPaper(at)) await openEditor(app, true);
      return;
    } finally { E.pend--; app.redraw(); }
  }
  const here = onPaper(at); // 답을 기다리는 사이 옮겼으면 옮긴 시험의 표는 건드리지 않고(틀112), 새 줄은 붙여넣은 시험에 넣는다
  if (here) E.rows.push(...extra);
  const order = here ? E.rows.slice() : rows, add: SheetQ[] = [];
  for (const n of news) {
    const row = (here && rowNow(n.row, E.rows)) || n.row;
    if (row.id) for (const [f, v] of Object.entries(n.set)) void saveQCell(app, row.id, f as QField, v); // 묻는 사이 저장된 새 줄
    else { Object.assign(row, n.set); add.push(row); }
  }
  if (here) {
    if (res) { applySheetRes(res); for (const k of put.keys()) D.mine(k); keepPlace(order); E.saved = `자동 저장됨 ${new Date().toTimeString().slice(0, 5)}`; E.failed = false; }
    app.redraw();
  }
  const send = add.filter(hasContent), only = add.length - send.length, paper = send.length ? ensurePaper(app, at) : Promise.resolve(0);
  await Promise.all(send.map((row) => pushNew(app, row, order.slice(0, order.indexOf(row)), at, paper)));
  const lost = send.filter((x) => !isMade(x)).length, made = send.length - lost;
  if (lost) toast(`붙여넣은 새 줄 ${send.length}개 가운데 ${lost}개를 저장하지 못했습니다. 까닭은 그 줄 아래에 있습니다.`, "bad", { keep: true });
  else if (cells.length || made) toast(`${look.length}칸을 붙여넣어 저장했습니다(${[res ? `바뀐 칸 ${res.changed}` : "", made ? `새 줄 ${made}개` : ""].filter(Boolean).join(" · ")}).`, "ok");
  if (only) toast(`번호만 있는 새 줄 ${only}개는 아직 저장되지 않았습니다. 다른 칸을 채우면 저장됩니다.`, "", { keep: true });
  tell();
}
/** 서버가 준 표에 새 줄을 붙여넣던 자리 그대로 끼운다(applySheetRes 는 새 줄을 맨 아래로 보냄) */
function keepPlace(order: SheetQ[]): void {
  const out = E.rows.filter((x) => x.id);
  let prev: SheetQ | undefined;
  for (const x of order) {
    if (!x.id) out.splice(prev ? out.indexOf(prev) + 1 : 0, 0, x);
    prev = x.id ? out.find((y) => y.id === x.id) ?? prev : x;
  }
  E.rows = out;
}
