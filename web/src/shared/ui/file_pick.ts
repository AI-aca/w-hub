// 공용 파일 고르기: 브라우저 기본 파일 칸(영어 'Choose Files / No file chosen')을 보이지 않고 한국어 단추 하나로 고른다.
// 단추는 키보드(Tab·Enter)로도 눌린다. 숨은 파일 칸에는 이름(aria-label)을 붙여 화면 시험이 setInputFiles 로 찾을 수 있다.
// 고른 뒤 칸을 비워 같은 파일을 다시 골라도 다시 불린다. 창 안에 있어도 '고친 칸'으로 세지 않는다(data-nodirty — 고른 파일은 창이 따로 다룸).
import { html, nothing, type TemplateResult } from "lit-html";

export function filePick(o: {
  /** 단추 글자(기본 '파일 고르기') */ label?: string;
  /** 마우스를 올리면 뜨는 긴 이름(단추 글자를 줄였을 때) */ title?: string;
  /** 숨은 파일 칸 이름(aria-label) */ name: string;
  accept: string; multiple?: boolean; disabled?: boolean; primary?: boolean;
  /** 단추 옆 흐린 안내(예: 고를 수 있는 파일 종류) */ hint?: string;
  onFiles: (files: File[]) => void | Promise<void>;
}): TemplateResult {
  return html`<span class="filepick">
    <button type="button" class="btn ${o.primary ? "pri" : ""}" ?disabled=${o.disabled} title=${o.title ?? nothing}
      @click=${(e: Event) => ((e.currentTarget as HTMLElement).nextElementSibling as HTMLInputElement | null)?.click()}>${o.label ?? "파일 고르기"}</button><input
      type="file" data-nodirty accept=${o.accept} ?multiple=${!!o.multiple} ?disabled=${o.disabled} aria-label=${o.name}
      @change=${async (e: Event) => { const inp = e.target as HTMLInputElement; const fs = [...(inp.files ?? [])]; inp.value = ""; if (fs.length) await o.onFiles(fs); }}>
    ${o.hint ? html`<span class="note">${o.hint}</span>` : nothing}</span>`;
}
