// 입시 › 학생 한 명 — 올린 생기부 한 줄의 보기 단추(원본 PDF 10분 주소 · 글자로 바꾼 원문)와 작업 진행 여부.
//   작업공간 A [생기부 진단](student.ts)과 작업공간 B [생기부 채점](foreign_record.ts)이 같이 쓴다(7-D 에서 student.ts 에서 떼어 냄).
import { html } from "lit-html";
import { api } from "../../shared/core/api";
import { errMsg, openDialog, toast } from "../../shared/ui/ui";
import { D, type FileRow } from "./state";

/** 끝나지 않은 작업이 있는지(멈춤·끝남이면 다시 진단·올리기를 할 수 있음) */
export const jobBusy = () => !!D.job && !["done", "failed", "stopped"].includes(D.job.status);

/** 원본 PDF: 서버가 10분짜리 주소를 만들면 새 창으로 연다(창은 누르는 순간 먼저 열어 막힘을 피한다) */
export async function openOriginal(f: FileRow): Promise<void> {
  const w = window.open("", "_blank");
  try {
    const r = await api<{ url: string }>("admRecordUrl", { record_file_id: f.id });
    if (w) { w.opener = null; w.location.href = r.url; } else toast("새 창이 막혀 있습니다. 브라우저의 팝업 허용을 켜 주세요.", "bad");
  } catch (e) { w?.close(); toast(errMsg(e), "bad"); }
}

/** 글자로 바꾼 생기부 보기(관리) — 작업공간 A·B 같은 이름 [바꾼 글자 보기] · 창 제목 '바꾼 글자 — 파일 이름'(품질 E2: 옛 외고 이름 '파싱 원문'은 쓰지 않음) */
export async function showText(f: FileRow): Promise<void> {
  try {
    const r = await api<{ text: string; file_name: string }>("admRecordText", { record_file_id: f.id });
    openDialog(`바꾼 글자 — ${r.file_name}`, () => html`<div class="db"><pre style="white-space:pre-wrap;font-size:13px;line-height:1.5;font-family:inherit;max-height:70vh;overflow:auto;margin:0">${r.text}</pre></div>`, { leave: null });
  } catch (e) { toast(errMsg(e), "bad"); }
}
