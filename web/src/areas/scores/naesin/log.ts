// 내신 › 성적 입력 [바뀐 내역] 옆 창(공용 openHistoryDrawer, docs/화면_기준.md 5-1).
// 보기 = 열람, 되돌리기 = 입력. 되돌리기는 그 줄(칸)의 가장 최근 기록부터만(서버가 막음).
import { api } from "../../../shared/core/api";
import { onlyHere } from "../../../shared/core/route";
import { openHistoryDrawer, type HistoryRow } from "../../../shared/ui/history_drawer";
import { ask, errMsg, toast } from "../../../shared/ui/ui";
import type { App } from "../../../shell/app";
import { can } from "../../../shell/app";
import { afterSheet, examId, loadMarks, loadSheet, N } from "./state";
import { FIELD_KO, type Field } from "./save";

interface Log {
  id: number; at: string; email: string; by_name: string; legacy_by: string; action: string; field: string; before: unknown; after: unknown;
  attempt_id: number | null; school_name: string; grade_at: string; name: string; name_no: number; /** 화면 표와 같은 이름(구별 글까지, 서버가 붙임) */ who: string; deleted: boolean;
}
const ACT: Record<string, string> = { add: "추가", edit: "고치기", paste: "붙여넣기", delete: "삭제", restore: "되살리기", undo: "되돌리기" };
const val = (v: unknown): string => (v == null ? "" : typeof v === "object" ? ("name" in (v as object) ? String((v as { name: unknown }).name) : "") : String(v));

let waitKey = "", waitHere = (): boolean => true;
export function openNaesinLog(app: App): void {
  const id = examId();
  // 시험을 받는 중에 누름: 버리지 않고 '불러오는 중' 알림 뒤 다 받으면 연다(같은 시험일 때만 — 그 사이 다른 시험을 고르면 열지 않음)
  if (!id && N.loading) {
    const k = N.loading;
    toast("성적을 불러오는 중입니다. 다 불러오면 바뀐 내역을 엽니다.");
    waitHere = onlyHere(); // 기다리는 사이 다른 화면으로 옮겼으면 그 위에 열지 않는다(돌아와 다시 누르면 그때 것으로 본다)
    if (waitKey === k) return; // 받는 중에 여러 번 눌러도 한 번만 연다
    waitKey = k;
    afterSheet(() => { waitKey = ""; if (N.sheetKey === k && !N.err && waitHere()) openNaesinLog(app); });
    return;
  }
  if (!id) { toast("이 시험에 입력된 성적이 없어 바뀐 내역도 없습니다."); return; }
  const ed = can(app, "scores_naesin", "editor");
  const sub = `${N.year}학년도 ${N.sem}학기 ${N.period} · ${N.subject}`;
  openHistoryDrawer({
    title: "바뀐 내역",
    subtitle: sub,
    empty: "바뀐 내역이 없습니다.",
    note: "최근 300건. 되돌리기는 그 학생 줄(칸)의 가장 최근 기록부터 됩니다. 되돌린 것도 기록에 남고 다시 되돌릴 수 있습니다.",
    why: ed ? undefined : "되돌리기는 내신 입력 권한이 있는 분만 할 수 있습니다.",
    load: async (): Promise<HistoryRow[]> => {
      const r = await api<{ rows: Log[] }>("naesinLog", { id });
      return r.rows.map((l) => {
        const deleted = l.action === "delete" || (l.field === "" && (l.after as { deleted?: boolean } | null)?.deleted);
        return {
          id: l.id,
          at: l.at,
          who: l.legacy_by || l.by_name || l.email,
          action: ACT[l.action] ?? l.action,
          target: `${l.school_name} ${l.grade_at} ${l.who}${l.deleted ? " (삭제됨)" : ""}`,
          field: FIELD_KO[l.field as Field] ?? "",
          diff: l.field ? `${val(l.before) || "빈칸"} → ${val(l.after) || "빈칸"}` : "",
          undoable: ed && !!l.attempt_id && !!ACT[l.action],
          undoLabel: deleted ? "되살리기" : "되돌리기",
        };
      });
    },
    onUndo: ed ? async (row, send) => {
      const what = row.undoLabel ?? "되돌리기";
      if (!(await ask(what, `${row.target} — 이 내역을 ${what === "되살리기" ? "되살릴" : "되돌릴"}까요?`, what))) return false;
      try {
        await send(() => api("naesinUndo", { id, log_id: row.id }));
        toast(`${what === "되살리기" ? "되살렸" : "되돌렸"}습니다.`, "ok");
        await loadSheet(app, true);
        void loadMarks(app, true);
        return true;
      } catch (e) { toast(errMsg(e), "bad"); return false; }
    } : undefined,
  });
}
