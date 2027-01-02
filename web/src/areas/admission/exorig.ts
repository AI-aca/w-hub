// 합격한 학생 생기부 원본 창 — [합격한 학생] 목록(excases.ts)과 옛 합격 사례 올리기 화면 ③(exemplars.ts)이 같이 쓴다.
//   옛 생기부분석 사이트 openRecordViewer 처럼 화면 안에서 보고 [내려받기]한다. 보기 주소에는 이름이 없고, 받는 파일 이름만 옛 꼴 '[생기부] 이름 학교 합격 구분.pdf'(서버 admExFileUrl download).
//   주소는 10분짜리라 내려받기 · 새 창은 누를 때 새로 받는다(오래 읽은 뒤에 눌러도 됨).
import { html, nothing } from "lit-html";
import { api, ApiError } from "../../shared/core/api";
import { onlyHere } from "../../shared/core/route";
import { pdfView } from "../../shared/ui/pdf_view";
import { errMsg, openDialog, toast } from "../../shared/ui/ui";
import { OUT_KO } from "./exwords";

const url = async (id: number, download = false): Promise<string> => (await api<{ url: string }>("admExFileUrl", { file_id: id, ...(download ? { download } : {}) })).url;
let asking = 0;
/** purge = 창 위 [완전히 삭제](없으면 단추도 없음) · gone = 부르는 쪽이 따로 보는 떠남. 그사이 다른 원본을 눌렀거나 화면을 옮겼으면 늦은 창을 띄우지 않는다(할 일 142번) */
export async function openOrig(f: { id: number; outcome: string; status: string }, purge: (() => void) | null, gone = (): boolean => false): Promise<void> {
  const my = ++asking, here = onlyHere(), late = () => my !== asking || !here() || gone();
  try {
    const u = await url(f.id);
    if (late()) return;
    const h = openDialog(`합격한 학생 생기부 원본 — ${OUT_KO[f.outcome] ?? ""}`, () => html`<div class="db">${pdfView(u, "합격한 학생 생기부 원본")}</div>`,
      { size: "l", leave: null, tools: () => html`${purge ? html`<button class="btn sm bad" data-act="case-purge" @click=${() => { h.close(); purge(); }}>완전히 삭제</button>` : nothing}<button class="btn sm" data-act="case-down" @click=${() => void down(() => url(f.id, true))}>내려받기</button><a class="btn sm" href=${u} target="_blank" rel="noopener">새 창으로 열기</a>` });
  } catch (e) {
    if (late()) return;
    // 삭제하다 멈춰 파일만 없어진 숨긴 줄: 이어서 삭제할 수 있게 창을 바로 연다
    if (purge && f.status !== "active" && e instanceof ApiError && e.code === "not_found") return purge();
    toast(errMsg(e), "bad");
  }
}
/** 받는 이름이 붙은 주소를 새로 받아 내려받기(생기부 보기 창 recdlg.ts 도 씀) */
export async function down(get: () => Promise<string>): Promise<void> {
  const here = onlyHere(); // 주소를 기다리는 사이 다른 화면으로 갔으면 받지 않는다
  try { const u = await get(); here(() => location.assign(u)); } catch (e) { toast(errMsg(e), "bad"); }
}
