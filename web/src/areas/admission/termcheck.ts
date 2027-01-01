// 진단을 시작하기 전, 고른 반영 학기보다 생기부의 학기가 모자라면 한 번 알린다(막지 않음 — 총괄 msg_6efeedaf53b6).
// 가리는 식은 서버와 한 파일(supabase/functions/api/lib/admission_terms.ts). 이미 올린 파일은 서버가(admDiagStart check), 올리려는 PDF 는 여기서 글자를 읽어 가린다.
import { html } from "lit-html";
import { shortTerms } from "../../../../supabase/functions/api/lib/admission_terms";
import { Tables } from "../../shared/ui/pdf_view";
import { openChoice } from "../../shared/ui/ui";
import { type Stage, TERM_UP } from "./state";

/** 올리려는 PDF 의 글자. 스캔본·깨진 파일은 ""(알 수 없음 → 알리지 않고 그대로 진행) */
async function pdfText(file: File): Promise<string> {
  try {
    const [pdfjs, worker] = await Promise.all([import("pdfjs-dist/legacy/build/pdf.mjs"), import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url")]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), BinaryDataFactory: Tables });
    try {
      const doc = await task.promise, out: string[] = [];
      for (let i = 1; i <= doc.numPages; i++) out.push((await (await doc.getPage(i)).getTextContent()).items.map((x) => ("str" in x ? x.str : "")).join(" "));
      return out.join("\n");
    } finally { void task.destroy(); }
  } catch { return ""; }
}
export const fileShortTerms = async (file: File, stage: Stage): Promise<string[]> => (stage === "A" ? [] : shortTerms(await pdfText(file), stage));

/** 묻기: go = 그대로 진행 · pick = 반영 학기 다시 고르기 · "" = 창을 닫음(아무것도 하지 않음). who = 여러 명일 때 이름들 */
export function askShort(terms: string[], stage: Stage | "", who: string[] = []): Promise<"go" | "pick" | ""> {
  return new Promise((resolve) => {
    let v: "go" | "pick" | "" = "";
    const many = who.length > 0;
    openChoice("반영 학기 확인", (close) => {
      const end = (x: "go" | "pick") => { v = x; close(); };
      return html`<div class="db">
        ${many ? html`<p style="margin:0 0 8px">고른 반영 학기의 내용이 생기부 글에 보이지 않는 학생이 ${who.length}명 있습니다.</p><ul style="margin:0 0 8px;padding-left:20px">${who.map((x) => html`<li>${x}</li>`)}</ul>`
          : html`<p style="margin:0 0 8px">반영 학기를 <b>${stage ? TERM_UP[stage] : ""}</b>로 골랐는데, 이 생기부 글에 <b>${terms.join(" · ")}</b> 내용이 보이지 않습니다.</p>`}
        <p class="note" style="margin:0">성적이 없는 학기는 만점으로 셈하므로 점수가 실제보다 높게 나옵니다.</p></div>
      <div class="df"><button class="btn" @click=${() => end("pick")}>${many ? "이 학생들은 빼기" : "반영 학기 다시 고르기"}</button>
        <button class="btn pri" @click=${() => end("go")}>없는 학기는 만점으로 치고 진단하기</button></div>`;
    }, { size: "s", leave: null, onClose: () => resolve(v) });
  });
}
