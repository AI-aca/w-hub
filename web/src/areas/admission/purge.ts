// 입시 › [완전히 삭제] 확인 창 하나(생기부 원본 · 합격 사례 원본 · 입학요강/기출) — 관리 권한만, 서버 areas/admission/purge.ts.
//   파일 이름 · 삭제되는 것 · 남는 것 · '되돌릴 수 없습니다'를 보이고, 주된 단추와 처음 커서는 [취소](그대로 두는 쪽)에 둔다.
import { html, nothing } from "lit-html";
import { api } from "../../shared/core/api";
import { errMsg, openDialog, savingLeave, toast } from "../../shared/ui/ui";

/** 삭제되는 것 · 남는 것 */
interface Words { gone: string; keep: string }
/** load = 창을 열 때 서버가 센 수로 글을 만든다(다 셀 때까지 · 못 세면 삭제 단추를 끔) */
export interface Purge { file: string; words?: Words; load?: () => Promise<Words>; action: "admRecordPurge" | "admExFilePurge" | "admMatPurge"; body: Record<string, unknown>; after: () => unknown }

export function purgeDialog(p: Purge): void {
  const v = { busy: false, err: "", w: p.words ?? null };
  const go = async (close: () => void, redraw: () => void) => {
    v.busy = true; v.err = ""; redraw();
    try { await api(p.action, p.body); close(); toast("완전히 삭제했습니다.", "ok"); } catch (e) { v.err = errMsg(e); }
    v.busy = false; redraw();
    void p.after(); // 도중에 멈춰도 숨긴 줄로 바뀌어 있으므로 목록은 늘 새로 받는다
  };
  let paint = () => {};
  openDialog("완전히 삭제", (close, redraw) => { paint = redraw; return html`<div class="db" style="display:grid;gap:10px">
      <b style="overflow-wrap:anywhere">${p.file}</b>
      ${v.w ? html`<div>삭제되는 것: ${v.w.gone}</div>
      <div>남는 것: ${v.w.keep}</div>` : v.err ? nothing : html`<div class="note">무엇이 삭제되고 무엇이 남는지 확인하는 중…</div>`}
      <div style="color:var(--bad);font-weight:700">되돌릴 수 없습니다.</div>
      ${v.err ? html`<div class="note" role="alert" style="color:var(--bad)">${v.err}</div>` : nothing}</div>
    <div class="df"><button class="btn bad" data-act="purge-go" ?disabled=${v.busy || !v.w} @click=${() => void go(close, redraw)}>${v.busy ? "삭제하는 중…" : "완전히 삭제"}</button>
      <button class="btn pri" data-act="purge-no" ?disabled=${v.busy} @click=${close}>취소</button></div>`; }, { size: "s", leave: savingLeave(() => v.busy) });
  requestAnimationFrame(() => document.querySelector<HTMLElement>("dialog[open] [data-act='purge-no']")?.focus());
  if (p.load) void p.load().then((w) => { v.w = w; }, (e) => { v.err = errMsg(e); }).then(() => paint());
}
/** 생기부 원본(두 작업공간) */
export const purgeRecord = (f: { id: number; file_name: string }, after: () => unknown): void => purgeDialog({
  file: f.file_name,
  load: async () => {
    const n = await api<{ diagnoses?: number; ex_files?: number; ex_cases?: number }>("admRecordPurge", { record_file_id: f.id, dry: true });
    return {
      gone: `원본 PDF, 이 파일에서 바꾼 글자${n.ex_files && !n.ex_cases ? ", 이 파일로 등록된 합격 사례 줄(저장한 사례가 없음)" : ""}`,
      keep: [n.diagnoses ? `이 파일로 만든 진단 ${n.diagnoses}건(숨긴 진단도 셈), 이미 만든 예상질문. 파일 이름은 '숨긴 생기부·진단'에 '원본 삭제됨'으로 남습니다.` : "이미 만든 예상질문. 진단 기록이 없어 목록 줄까지 사라집니다.",
        n.ex_cases ? `이 파일의 합격 사례에 저장한 사례 ${n.ex_cases}건도 남습니다.` : "",
        n.ex_files ? "이 학생의 다른 생기부가 있거나 새로 올리면 그 파일로 합격 사례가 다시 이어집니다." : ""].filter(Boolean).join(" "),
    };
  },
  action: "admRecordPurge", body: { record_file_id: f.id }, after,
});
/** 합격 사례 원본. at = 삭제한 뒤 줄이 보이는 자리(화면마다 다름) */
export const purgeCase = (f: { id: number; cases: number }, name: string, after: () => unknown, at = "목록 줄은"): void => purgeDialog({
  file: name, words: { gone: "원본 PDF, 이 파일에서 바꾼 글자",
    keep: f.cases ? `이 파일에서 저장한 사례 ${f.cases}건. ${at} '원본 삭제됨'으로 남습니다.` : "저장한 사례가 없어 목록 줄까지 사라집니다." },
  action: "admExFilePurge", body: { file_id: f.id }, after,
});
