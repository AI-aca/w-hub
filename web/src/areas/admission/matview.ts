// 입학요강 · 지난 입학시험 [보기] 창 — 선생님 화면(materials.ts)과 학생 링크 화면(stumore.ts)이 같이 쓴다.
//   옛 과학고 사이트처럼 화면을 떠나지 않고 본다(새 탭을 열지 않음). 파일은 비공개 저장소의 10분 주소로 받아 창 안에 쪽마다 그린다(shared/ui/pdf_view — 구글 문서 뷰어는 쓰지 않음).
//   [새 창으로 열기]는 누를 때 주소를 새로 받는다 — 10분 넘게 읽은 뒤에 눌러도 열리게. 창 안에 그리지 못하면 창 안에 그 말과 새 창 길이 나온다.
import { html } from "lit-html";
import { onlyHere } from "../../shared/core/route";
import { pdfView } from "../../shared/ui/pdf_view";
import { errMsg, openDialog, toast } from "../../shared/ui/ui";

let asking = 0;
/** name = 파일 이름, url = 10분 주소를 받아 오는 일(선생님 · 학생 링크가 부르는 길이 다름) · gone = 주소가 그대로인 화면(학생 링크)에서 메뉴를 옮겼는지 */
export async function openMat(name: string, url: () => Promise<string>, gone = (): boolean => false): Promise<void> {
  const my = ++asking, here = onlyHere(), late = () => my !== asking || !here() || gone(); // 주소를 기다리는 사이 다른 파일을 눌렀으면 나중에 누른 것만 열고, 화면을 옮겼으면 열지 않는다(할 일 142번)
  try {
    const u = await url();
    if (late()) return;
    openDialog(name, () => html`<div class="db">${pdfView(u, name)}</div>`,
      { size: "l", leave: null, tools: () => html`<button class="btn sm" @click=${() => void openMatTab(url)}>새 창으로 열기</button>` });
  } catch (e) { if (!late()) toast(errMsg(e), "bad"); }
}
/** 새 창(탭)은 누르는 순간 먼저 연다 — 주소를 받은 뒤에 열면 브라우저가 막는다. 그래도 막혔으면 아직 이 화면일 때만 이 창에서 연다 */
async function openMatTab(url: () => Promise<string>): Promise<void> {
  const w = window.open("about:blank", "_blank"), here = onlyHere();
  try { const u = await url(); if (w) w.location.href = u; else here(() => location.assign(u)); } catch (e) { w?.close(); toast(errMsg(e), "bad"); }
}
