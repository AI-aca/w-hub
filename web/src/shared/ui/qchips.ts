// 목록 위 빠른 거름 칩(숫자 붙음, 화면 설계 2-2 · 뼈대 확정 2·5절): 통계 상자 대신 같은 숫자를 칩으로 보이고, 누르면 그 조건으로 표를 거른다.
// 칩 하나 = 이름 + 그 조건의 줄 수. 하나만 켤 수 있고, '전체'(key '')를 누르면 끈다. 숫자는 칩 바깥 거름(찾기·센터 등)을 지난 줄로 센다.
import "./qchips.css";
import { html, nothing, type TemplateResult } from "lit-html";

export interface QChip<T> { key: string; label: string; test: (r: T) => boolean; title?: string; tone?: "warn" | "bad" | "ok";
  /** 칩 바로 뒤에 붙는 짧은 설명(마우스를 올려야 보이는 title 대신 늘 보임, 검수 Rv162 ⑧) */
  note?: string }

/** 칩 줄. rows = 칩을 빼고 거른 줄, on = 켜진 칩 열쇠('' = 전체), set = 칩을 누를 때 */
export function qchips<T>(rows: T[], chips: QChip<T>[], on: string, set: (k: string) => void, label = "빠른 거름"): TemplateResult {
  const all: QChip<T> = { key: "", label: "전체", test: () => true };
  return html`<div class="qchips" role="group" aria-label=${label}>${[all, ...chips].map((c) => {
    const n = rows.filter(c.test).length, cur = c.key === on;
    return html`<button type="button" class="qc ${cur ? "on" : ""} ${c.tone ?? ""}" data-chip=${c.key || "all"} aria-pressed=${cur ? "true" : "false"} title=${c.title ?? ""}
      @click=${() => set(cur && c.key ? "" : c.key)}>${c.label}<b>${n}</b></button>${c.note ? html`<span class="qc-note">${c.note}</span>` : nothing}`;
  })}</div>`;
}

/** 켜진 칩으로 거른 줄(없는 열쇠면 거르지 않음) */
export function byChip<T>(rows: T[], chips: QChip<T>[], on: string): T[] {
  const c = chips.find((x) => x.key === on);
  return c ? rows.filter(c.test) : rows;
}
