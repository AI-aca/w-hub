import { html, nothing, type TemplateResult } from "lit-html";
import { parseRoute, withQ } from "../../../shared/core/route";
import { S } from "./state";

/** 본문에서 바로 고르는 시험지 단추(최근에 고친 것부터 열둘까지, 나머지는 왼쪽 위 ‘시험지’에서) — 왼쪽 고르기를 찾지 않아도 되게(찾기 시험 12-26: 일곱 화면이 안내 글만 있고 비어 있었다).
 *  지금 화면 · 보던 탭(t)은 그대로 두고 시험지(p)만 싣는다. but = 뺄 시험지(지워졌는데 목록에 남겨 둔 것) */
const PICK_MAX = 12;
export function paperLinks(but = 0): TemplateResult {
  const rows = (S.papers ?? []).filter((p) => p.id !== but).sort((a, b) => b.updated_at.localeCompare(a.updated_at)), at = location.hash.split("?")[0], t = parseRoute().q.t;
  return html`<div class="diag-gap diag-picks" data-testid="diag-pick-list">${rows.slice(0, PICK_MAX).map((p) => html`<a class="btn" href=${withQ(at, { p: String(p.id), ...(t ? { t } : {}) })}>${p.name}</a>`)}</div>
    ${rows.length > PICK_MAX ? html`<div class="note">나머지 ${rows.length - PICK_MAX}개는 ‘시험지’ 고르기에 있습니다.</div>` : nothing}`;
}
