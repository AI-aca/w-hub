// 기출 분석 › 문항 입력 [바뀐 내역] 옆 창(공용 openHistoryDrawer, docs/내신화면_서버.md anaLog·anaUndo).
import { api } from "../../shared/core/api";
import { FIELD_LABEL, type QField } from "../../shared/core/paper_calc";
import { openHistoryDrawer, type HistoryRow } from "../../shared/ui/history_drawer";
import { ask, errMsg, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { A, loadList, loadMarks, schoolOf } from "./state";
import { applySheetRes, E, onPaper, paperHere, type PaperRow, type SheetQ } from "./editor";

interface AnaLogRow {
  id: number; at: string; email: string; by_name: string; kind: string; q_id: number | null;
  field: string; label: string; before: unknown; after: unknown; undoable: boolean;
}
const KIND_KO: Record<string, string> = {
  edit: "고치기", paste: "붙여넣기", spell: "존칭·오타 고치기", add: "줄 추가", delete: "줄 삭제",
  move: "순서 바꾸기", upload: "엑셀로 넣기", undo: "되돌리기", save: "저장", restore: "되돌리기", import: "기록 가져오기",
};
const PAPER_FIELD: Record<string, string> = { author: "총평 작성자", comment: "문항 분석 총평", memo: "비고", "#order": "순서", "*": "전체" };
const fieldKo = (f: string) => PAPER_FIELD[f] ?? FIELD_LABEL[f as QField] ?? f;

function fmtVal(v: unknown, kind: string): string {
  if (v == null || v === "") return "없음";
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("n" in o) return `${o.n}문항${o.comment_chars ? ` · 총평 ${o.comment_chars}자` : ""}`;
    if ("q" in o && o.q && typeof o.q === "object") {
      const q = o.q as Record<string, unknown>;
      return [q.no ? `번호 ${q.no}` : "", q.content || q.unit || q.form || ""].filter(Boolean).join(" · ") || "문항";
    }
    if (kind === "move") return String(v);
  }
  return "";
}
function fmtDiff(l: AnaLogRow): string {
  if (l.before == null && l.after == null) return "";
  if (l.kind === "move" || l.field === "#order") return "줄 순서 이동"; // 되돌린 기록(kind undo)도: 값은 위 줄의 안 번호라 보이지 않는다
  return `${fmtVal(l.before, l.kind)} → ${fmtVal(l.after, l.kind)}`;
}

export function openPaperLog(app: App): void {
  const at = paperHere(), id = at.id;
  if (!id) { toast("이 시험에 저장된 문항이 없어 바뀐 내역도 없습니다."); return; }
  const ed = can(app, "analysis", "editor");
  const sub = `${schoolOf()?.name ?? ""} ${A.grade}학년 ${A.sem}학기 ${A.period} · ${A.subject}`;
  openHistoryDrawer({
    title: "바뀐 내역",
    subtitle: sub,
    empty: "바뀐 내역이 없습니다.",
    note: "최근 300건. 되돌리기는 가장 최근 기록부터 됩니다. 되돌린 것도 기록에 남고 다시 되돌릴 수 있습니다.",
    why: ed ? undefined : "되돌리기는 내신 기출 분석 입력 권한이 있는 분만 할 수 있습니다.",
    load: async (): Promise<HistoryRow[]> => {
      const r = await api<{ rows: AnaLogRow[] }>("anaLog", { id });
      return r.rows.map((l) => ({
        id: l.id,
        at: l.at,
        who: l.by_name || l.email,
        action: KIND_KO[l.kind] ?? l.kind,
        target: l.kind === "upload" || l.kind === "import" ? "시험 전체" : l.label.replace("엑셀로 올리기 되돌리기", "엑셀로 넣기") /* 서버에 이미 적힌 옛 이름도 지금 이름으로 */ || (l.field ? fieldKo(l.field) : "시험"),
        field: l.field && l.field !== "*" && l.field !== "#order" ? fieldKo(l.field) : "",
        diff: fmtDiff(l),
        undoable: ed && l.undoable && !E.busy,
        undoLabel: l.kind === "delete" ? "되살리기" : "되돌리기",
      }));
    },
    onUndo: ed ? async (row, send) => {
      if (E.busy) { toast("다른 작업이 끝난 뒤 다시 시도해 주세요."); return false; }
      const what = row.undoLabel ?? "되돌리기";
      if (!(await ask(what, `${row.target} — 이 내역을 ${what === "되살리기" ? "되살릴" : "되돌릴"}까요?`, what))) return false;
      try {
        const r = await send(() => api<{ paper: PaperRow | null; questions: SheetQ[]; ver: number }>("anaUndo", { ws: at.ws, id, log_id: row.id }));
        if (onPaper(at)) applySheetRes(r);
        void loadMarks(app, true);
        void loadList(app, true, false);
        toast(`${what === "되살리기" ? "되살렸" : "되돌렸"}습니다.`, "ok");
        app.redraw();
        return true;
      } catch (e) { toast(errMsg(e), "bad"); return false; }
    } : undefined,
  });
}
