// AI 결과 글(마크다운 모양) → 화면 조각. 글자 그대로 HTML 로 넣지 않는다. 자소서 화면(essayside)·채점 근거(basis)·체크리스트(checklist)·학생 링크 화면이 같이 쓴다.
import { html, type TemplateResult } from "lit-html";

/** AI 결과 글 → 화면 조각: '#' 제목, '-'·'*'·'1.' 목록, '**굵게**', 빈 줄 = 문단 나눔. 그 밖은 글 그대로 */
export function md(src: string): TemplateResult {
  const out: TemplateResult[] = [];
  let list: TemplateResult[] = [];
  const flush = () => { if (list.length) { out.push(html`<ul>${list}</ul>`); list = []; } };
  for (const line of src.replace(/\r/g, "").split("\n")) {
    const h = /^\s*#{1,6}\s+(.*)$/.exec(line), li = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    if (li) { list.push(html`<li>${inline(li[1])}</li>`); continue; }
    flush();
    if (h) out.push(html`<h4>${inline(h[1])}</h4>`);
    else if (line.trim()) out.push(html`<p>${inline(line)}</p>`);
  }
  flush();
  return html`${out}`;
}
const inline = (s: string) => s.split(/\*\*(.+?)\*\*/g).map((p, i) => (i % 2 ? html`<b>${p}</b>` : p));
