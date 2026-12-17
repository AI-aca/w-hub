// 서식 글(굵게·기울임·밑줄 등)을 화면에 그리는 공용 부품 하나 — 문항·지문·보기·묶음 글은 모두 이것으로 그린다.
//   글을 서버와 같은 거름(shared/core/rich_text.ts)으로 다시 걸러 나무로 푼 뒤, 정해진 태그만 lit 틀로 그린다.
//   innerHTML 을 쓰지 않으므로 거름을 지나도 태그·속성이 새로 생길 수 없다(저장 때 거름 + 그릴 때 거름, 둘).
import { html, nothing, type TemplateResult } from "lit-html";
import { richTree, type RichNode } from "../core/rich_text";
import "./rich.css";

function one(n: RichNode): unknown {
  if (typeof n === "string") {
    const lines = n.split("\n");
    return lines.map((l, i) => (i ? html`<br>${l}` : l));
  }
  const k = n.k.map(one);
  switch (n.t) {
    case "b": return html`<b>${k}</b>`;
    case "i": return html`<i>${k}</i>`;
    case "u": return html`<u>${k}</u>`;
    case "s": return html`<s>${k}</s>`;
    case "sub": return html`<sub>${k}</sub>`;
    case "sup": return html`<sup>${k}</sup>`;
    case "ul": return html`<ul>${k}</ul>`;
    case "ol": return html`<ol>${k}</ol>`;
    case "li": return html`<li>${k}</li>`;
  }
}

/** 서식 글 → 화면(빈 글이면 아무것도 그리지 않음) */
export function rich(raw: unknown): TemplateResult | typeof nothing {
  const t = richTree(raw);
  return t.length ? html`${t.map(one)}` : nothing;
}
