// 입시 › 학생 한 명 — 올린 생기부 한 줄의 보기 단추(원본 PDF 10분 주소 · 읽은 글)와 작업 진행 여부.
//   작업공간 A [생기부 진단](student.ts)과 작업공간 B [생기부 채점](foreign_record.ts)이 같이 쓴다(7-D 에서 student.ts 에서 떼어 냄).
import { html } from "lit-html";
import { api } from "../../shared/core/api";
import { errMsg, openDialog, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { D, type FileRow, stayed } from "./state";

/** AI 작업(진단·PDF 읽기·다시 시작)을 시작하는 요청이 오가는 중인지. 응답 전에는 D.job 이 아직 없어 jobBusy 만으로는 두 번 누름을 못 막는다 */
let STARTING = false;
export const aiStarting = (): boolean => STARTING;
/** AI 작업 시작을 한 번만: 이미 시작하는 중이면 보내지 않고, 끝나면(성공·실패 모두) 풀고 다시 그린다. 확인 창(ask)도 fn 안에서 묻는다 */
export async function startOnce(app: App, fn: () => Promise<void>): Promise<void> {
  if (STARTING) return;
  STARTING = true; app.redraw();
  try { await fn(); } finally { STARTING = false; app.redraw(); }
}
/** 끝나지 않은 작업이 있는지(멈춤·끝남이면 다시 진단·올리기를 할 수 있음). 시작 요청이 오가는 중도 바쁨 */
export const jobBusy = () => STARTING || (!!D.job && !["done", "failed", "stopped"].includes(D.job.status));

/** 원본 PDF: 서버가 10분짜리 주소를 만들면 새 창으로 연다(창은 누르는 순간 먼저 열어 막힘을 피한다) */
export async function openOriginal(f: FileRow): Promise<void> {
  const w = window.open("", "_blank");
  try {
    const r = await api<{ url: string }>("admRecordUrl", { record_file_id: f.id });
    if (w) { w.opener = null; w.location.href = r.url; } else toast("새 창이 막혀 있습니다. 브라우저의 팝업 허용을 켜 주세요.", "bad");
  } catch (e) { w?.close(); toast(errMsg(e), "bad"); }
}

/** 읽어 둔 생기부 보기(관리) — 작업공간 A·B 같은 이름 [읽은 글 보기] · 창 제목 '읽은 글 — 파일 이름'(품질 E2: 옛 외고 이름 '파싱 원문'은 쓰지 않음) */
export async function showText(f: FileRow): Promise<void> {
  const here = stayed();
  try {
    const r = await api<{ text: string; file_name: string }>("admRecordText", { record_file_id: f.id });
    if (!here()) return; // 그사이 다른 학생을 엶: 앞 학생의 글을 그 학생 화면에 띄우지 않음
    openDialog(`읽은 글 — ${r.file_name}`, () => html`<div class="db"><pre style="white-space:pre-wrap;font-size:var(--fs-s);line-height:1.5;font-family:inherit;max-height:70vh;overflow:auto;margin:0">${r.text}</pre></div>`, { leave: null });
  } catch (e) { toast(errMsg(e), "bad"); }
}
