// 공용 숫자 카드 묶음(docs/화면_기준.md 3-6): 홈·실전특강·내신·기출 분석·입시가 같은 부품을 쓴다.
import { html, nothing, type TemplateResult } from "lit-html";

export interface KpiItem {
  k: string;
  v: string | TemplateResult;
  s?: string | TemplateResult;
  bad?: boolean;
  href?: string;
}

export function kpiGrid(items: KpiItem[], cols?: 4 | 5 | 6): TemplateResult {
  const cls = cols === 5 ? "kpis k5" : cols === 6 ? "kpis k6" : "kpis";
  return html`<div class=${cls}>${items.map((x) => {
    const inner = html`<div class="k">${x.k}</div><div class="v num ${x.bad ? "bad" : ""}">${x.v}</div>${x.s ? html`<div class="s">${x.s}</div>` : nothing}`;
    return x.href ? html`<a class="kpi link" href=${x.href}>${inner}</a>` : html`<div class="kpi">${inner}</div>`;
  })}</div>`;
}
