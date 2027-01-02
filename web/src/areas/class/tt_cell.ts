// 수업 시간표: 반 칸 하나 저장(slotCellSave · sessionCellSave + from)과 저장 뒤 시간표 줄 다시 받기 — 고치기 창과 표는 timetable.ts.
import { type Follow, followText } from "../../shell/record_follow";
import { api } from "../../shared/core/api";
import { myNextVer } from "../../shared/core/ver";
import { syncGuard } from "../../shared/ui/cell_queue";
import { pressEnd } from "../../shared/ui/leave_wait";
import { ask, errMsg, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { type Cell, S, type Session, type Slot, staffName, subjName, type TermData, termDirty } from "./state";
import { conflictAsk, isCode, saveErr, saveOnce } from "./log";
import { marksHeld } from "./tt_marks";

/** 담당 선생님이 선생님이 정해지지 않은 칸(빈칸 포함)에 넣으려 할 때: 무엇이 안 되고 누가 넣는지(총괄 결정 12-29). 첫 문장은 서버 글 그대로 — 달라지면 실패 띠(net.ts)가 같은 까닭을 또 띄운다. 다른 선생님 칸은 saveErr 의 글 그대로 */
const EMPTY_CELL = "담당하신 반·과목의 칸만 고칠 수 있습니다. 이 칸은 관리 권한이 넣습니다. 실전특강 관리 선생님께 요청하세요.";

export type Row = Slot | Session;
type Field = "subject_id" | "staff_id" | "note";
const FIELDS: Field[] = ["subject_id", "staff_id", "note"];
const FIELD_KO: Record<Field, string> = { subject_id: "과목", staff_id: "선생님", note: "메모" };
const showField = (k: Field, v: unknown): string => (v == null || v === "" ? "" : k === "subject_id" ? subjName(Number(v)) : k === "staff_id" ? staffName(String(v)) : String(v));
const showCell = (c: Cell | null | undefined): string => (c ? FIELDS.map((k) => showField(k, c[k])).filter(Boolean).join(" · ") : "");
const withCell = (cells: Cell[], classId: number, c: Cell | null): Cell[] =>
  [...cells.filter((x) => x.class_id !== classId), ...(c && (c.subject_id || c.staff_id || c.note) ? [c] : [])];
interface CellResp { /** 반 칸이 생겨 그 반으로 따라간 기록 */ records?: Follow; ok: boolean; conflict?: boolean; cell: Cell | null; ver: number; prev_ver?: number }

/** 반 칸 하나 저장: 바뀜 칸(과목·강사·메모)마다 from(창을 열 때 본 값)을 같이 보낸다. next = null 이면 칸 비우기.
 *  그사이 다른 분이 바꿨으면(200 conflict) 충돌 창 → 내 값이면 지금 값을 from 으로 다시. 서버가 돌려준 그 줄의 ver·칸만 화면 자료에 넣는다.
 *  성적이 있는 칸 비우기(400 has_records)·휴강 회차(400 holiday)·남의 칸(403 not_mine)은 알리고 창을 열어 둔다(false). */
export async function saveCell(app: App, kind: "slot" | "session", row: Row, classId: number, label: string, next: Cell | null): Promise<boolean> {
  const r = await G.saving(() => sendCell(app, kind, row, classId, label, next), () => void refreshRows(app));
  if (r.gap) void refreshRows(app); // 그사이 다른 분이 이 줄을 바꿨음 — 그 고침을 화면에 받는다
  return r.ok;
}
/** 다시 받기와 칸 저장이 겹칠 때: 받는 사이에 내 저장이 있었으면 그 응답은 옛 값일 수 있어 버리고 저장 뒤 다시 받는다(공용 syncGuard) */
const G = syncGuard();
/** 시간표 줄(시간대 · 회차)만 새로 받는다. 못 받으면 그대로 둔다 — 줄 ver 가 옛 것이라 줄 저장은 서버가 409 로 막는다(말없이 덮지 않음) */
async function refreshRows(app: App): Promise<void> {
  const tid = S.termId, was = S.term, t = G.begin();
  let d: TermData;
  try { d = await api<TermData>("classTerm", { term_id: tid }); } catch { return; }
  const f = t.fresh(true);
  if (f === "stale" || S.termId !== tid || !S.term) return;
  if (f === "later" || S.term !== was) { void refreshRows(app); return; } // 받는 사이 칸 저장이나 줄 저장이 끝남
  S.term = { ...S.term, slots: d.slots, sessions: d.sessions };
  termDirty.n++; app.redraw();
}
async function sendCell(app: App, kind: "slot" | "session", row: Row, classId: number, label: string, next: Cell | null): Promise<{ ok: boolean; gap: boolean }> {
  const action = kind === "slot" ? "slotCellSave" : "sessionCellSave";
  const tid = S.termId, base = { term_id: tid, [kind === "slot" ? "slot_id" : "session_id"]: row.id, class_id: classId };
  let cur = row.cells.find((x) => x.class_id === classId) ?? null, gap = false;
  // 창을 연 뒤 학기를 새로 받았으면 row 는 화면에서 빠진 옛 줄이다 — 저장한 값은 지금 화면의 그 줄에 얹는다(옛 줄에 얹으면 저장됐는데 화면은 옛 값)
  const live = (): Row => (S.termId === tid ? (kind === "slot" ? S.term?.slots : S.term?.sessions)?.find((x: Row) => x.id === row.id) : undefined) ?? row;
  const apply = (r: CellResp) => { const w = live(), v = r.conflict ? w.ver : myNextVer(w.ver, r.ver, r.prev_ver); gap ||= v !== r.ver && r.ver > w.ver; w.ver = v; w.cells = withCell(w.cells, classId, r.cell); cur = r.cell; termDirty.n++; app.redraw(); if (r.records) toast(followText(r.records).trim(), "ok"); }; // 칸이 바뀌면 주간 기록의 반 · 과목 목록도 다시 받게
  let kept = false, stop = false;
  try {
    await saveOnce(app, "timetable", async () => {
      if (!next) {
        if (!cur) return { ok: true };
        let from: Cell = cur;
        for (;;) {
          const r = await api<CellResp>(action, { ...base, remove: true, from });
          apply(r);
          if (!r.conflict) return r;
          if (!r.cell || !(await conflictAsk(`${label} 칸 비우기`, showCell(r.cell), "빈칸"))) { kept = true; return { conflict: true }; }
          from = r.cell;
        }
      }
      for (const k of FIELDS) {
        const want = k === "note" ? next.note.trim() : next[k];
        let from: unknown = cur?.[k] ?? null, moved = false;
        if ((from ?? "") === (want ?? "")) continue;
        for (;;) {
          let r: CellResp;
          try { r = await api<CellResp>(action, { ...base, field: k, value: want, from, ...(moved ? { with_records: true } : {}) }); }
          catch (e) { // 점수가 든 칸의 과목: 서버가 준 글로 한 번 묻는다. 과목이 첫 칸이라 [취소]면 아무것도 바뀌지 않는다
            if (moved || !isCode(e, "ask_records")) throw e;
            pressEnd(); // 넣은 값을 두고 묻는다 — 화면을 옮겼어도 묻는다
            if (!(await ask("점수가 든 수업의 과목", `${label}: ${errMsg(e)}`, "과목 바꾸기"))) { stop = true; return { conflict: true }; }
            moved = true; continue;
          }
          apply(r);
          if (!r.conflict) break;
          const now = r.cell?.[k] ?? null;
          if ((now ?? "") === (want ?? "")) break;
          if (!(await conflictAsk(`${label} ${FIELD_KO[k]}`, showField(k, now), showField(k, want)))) { kept = true; break; }
          from = now;
        }
      }
      return kept ? { conflict: true } : { ok: true };
    }, !next);
  } catch (e) {
    if (!marksHeld(app, e, { session_id: row.id, class_id: classId })) toast(isCode(e, "not_mine") && !cur?.staff_id ? EMPTY_CELL : saveErr(e), "bad");
    return { ok: false, gap };
  }
  if (stop) return { ok: false, gap }; // 고치던 창은 열어 둔다
  if (kept) toast(`${label}: 다른 분 값을 그대로 두었습니다.`);
  return { ok: true, gap };
}
