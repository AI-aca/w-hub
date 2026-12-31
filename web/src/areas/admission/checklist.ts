// 항목별 체크리스트 결과 그리기 — 원본(과학고 사이트 eb11e38) renderChecklistToHTML 과 같은 짜임(6-11).
//   결과 글이 JSON({exclusions:{found,detail}, checklist:[{category,status,feedback}]})이면: 결격 확인 띠(빨간 띠 위반 감지 / 초록 띠 결격사항 없음) + 체크 항목 · 상태 · 주요 확인사항 표.
//   JSON 이 아니면(원본도 같음) 글 모양 그대로(md). HTML 을 넣지 않고 글자로만 그린다.
//   학생 링크 화면과 선생님 자소서 화면(essayside)이 같이 쓴다.
import { html, nothing, type TemplateResult } from "lit-html";
import { md } from "./mdview";
import { foChecklistView } from "./foreign_checklist";

interface Item { category?: unknown; status?: unknown; feedback?: unknown }
interface Data { exclusions?: { found?: unknown; detail?: unknown }; checklist?: Item[] }
const s = (v: unknown) => (typeof v === "string" ? v : v === undefined || v === null ? "" : String(v));

/** foreign = 작업공간 B(외고·국제고): 4범주 13항목 + 배제 사항 두 형식(foreign_checklist.ts) */
export function checklistView(body: string, foreign = false): TemplateResult {
  if (foreign) return foChecklistView(body);
  let data: Data | null = null;
  try {
    const v: unknown = JSON.parse(body.replace(/^```(json)?\n?/i, "").replace(/```$/i, "").trim());
    if (v && typeof v === "object" && !Array.isArray(v)) data = v as Data;
  } catch { data = null; }
  if (!data) return md(body);
  const ex = data.exclusions, list = Array.isArray(data.checklist) ? data.checklist : [];
  const badge = (st: string) => (st === "완료" ? html`<span class="chip ok">[완료]</span>` : st === "위기" ? html`<span class="chip bad">[위기]</span>` : html`<span class="chip warn">[보완]</span>`);
  return html`${ex ? (ex.found ? html`<div class="ck-ex bad"><b>[위반 감지] 감점/결격 위험 문장이 발견되었습니다.</b><div class="note">예시: ${s(ex.detail)}</div></div>`
      : html`<div class="ck-ex ok"><b>0점 처리되는 외부 수상, 친인척 지위 등의 결격사항이 없습니다.</b></div>`) : nothing}
    ${list.length ? html`<div class="ck-grid" role="table" aria-label="항목별 체크리스트">
      <div class="ck-h" role="columnheader">체크 항목</div><div class="ck-h" role="columnheader">상태</div><div class="ck-h" role="columnheader">주요 확인사항</div>
      ${list.map((it) => html`<div class="ck-c" role="cell"><b>${s(it.category)}</b></div><div class="ck-c ck-st" role="cell">${badge(s(it.status))}</div><div class="ck-c" role="cell">${s(it.feedback)}</div>`)}
    </div>` : nothing}`;
}
