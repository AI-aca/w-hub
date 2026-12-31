// 외고·국제고(작업공간 B) 자소서 항목별 체크리스트 결과 그리기 — 원본 옛 외고 사이트(경어체 AI, 4범주 13항목 · 완료/보완/위기). 7단계 PR 7-B(54번 E-13).
//   배제 사항은 두 형식을 다 읽는다(판정은 서버와 한 파일 fowords exclusionVerdict — 원본 대조 차이 0):
//     새 형식 exclusions.items[] = 문장마다 level('0점 위험'·'감점 위험')·sentence·reason → 0점 위험 먼저, 감점 위험 다음으로 전부 보인다.
//     옛 형식 exclusions.found/detail → 원본 문구(빨간 띠 위반 감지 + 예시) 그대로. 문장이 없으면 초록 띠(옛 형식은 '다시 받으면 문장별로 보인다' 안내).
//   항목은 범주(category)마다 묶어 보인다. 항목 이름은 item·title·name 중 있는 것(원본 프롬프트 판마다 칸 이름이 조금 달랐음). JSON 이 아니면 글 모양 그대로(md).
//   HTML 을 넣지 않고 글자로만 그린다. 선생님 자소서 화면(essayside)·학생 링크 화면(stuedit)이 checklist.ts 를 거쳐 같이 쓴다.
import { html, nothing, type TemplateResult } from "lit-html";
import { md } from "./mdview";
import { exclusionVerdict, type ExItem, parseChecklist } from "./fowords";

type It = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" ? v : v === undefined || v === null ? "" : String(v));
const badge = (st: string) => (st.includes("완료") ? html`<span class="chip ok">완료</span>` : st.includes("위기") ? html`<span class="chip bad">꼭 고칠 것</span>` : html`<span class="chip warn">더 다듬을 것</span>`);

function exView(data: unknown): TemplateResult | typeof nothing {
  const v = exclusionVerdict(data);
  const line = (it: ExItem) => html`<li><b>${s(it.sentence) || "(문장 없음)"}</b>${it.reason ? html` <span class="note">— ${s(it.reason)}</span>` : nothing}</li>`;
  switch (v.kind) {
    case "none": return nothing;
    case "items": return html`<div class="ck-ex bad" role="alert"><b>쓰면 안 되는 내용이 있습니다. 아래 문장을 고치거나 빼세요.</b>
      ${v.zero.length ? html`<div style="margin-top:6px"><span class="chip bad">0점 위험 ${v.zero.length}</span><ul style="margin:4px 0 0;padding-left:18px">${v.zero.map(line)}</ul></div>` : nothing}
      ${v.minus.length ? html`<div style="margin-top:6px"><span class="chip warn">감점 위험 ${v.minus.length}</span><ul style="margin:4px 0 0;padding-left:18px">${v.minus.map(line)}</ul></div>` : nothing}</div>`;
    case "legacy": return html`<div class="ck-ex bad" role="alert"><b>점수가 깎이거나 떨어질 수 있는 문장이 있습니다.</b><div class="note">예시: ${s(v.detail)}</div></div>`;
    case "clean": return html`<div class="ck-ex ok"><b>쓰면 0점이 되는 내용(외부 수상, 부모·친인척 지위 등)이 없습니다.</b></div>`;
    default: return html`<div class="ck-ex ok"><b>쓰면 0점이 되는 내용(외부 수상, 부모·친인척 지위 등)이 없습니다.</b>
      <div class="note">이 결과에는 문장별 목록이 없습니다. 빠진 것 점검을 다시 하면 위험 문장을 하나씩 보여 줍니다.</div></div>`;
  }
}

export function foChecklistView(body: string): TemplateResult {
  let data: It | null = null;
  try { const v = parseChecklist(body); if (v && typeof v === "object" && !Array.isArray(v)) data = v as It; } catch { data = null; }
  if (!data) return md(body);
  const list = (Array.isArray(data.checklist) ? data.checklist : []) as It[];
  const groups = new Map<string, It[]>();
  for (const it of list) { const c = s(it.category) || "기타"; groups.set(c, [...(groups.get(c) ?? []), it]); }
  const name = (it: It) => s(it.item) || s(it.title) || s(it.name);
  return html`${exView(data)}
    ${[...groups].map(([cat, items]) => html`<div class="ck-grid" role="table" aria-label=${`${cat} 점검`} style="margin-top:8px">
      <div class="ck-h" role="columnheader">${cat}</div><div class="ck-h" role="columnheader">상태</div><div class="ck-h" role="columnheader">주요 확인사항</div>
      ${items.map((it) => html`<div class="ck-c" role="cell"><b>${name(it) || cat}</b></div><div class="ck-c ck-st" role="cell">${badge(s(it.status))}</div><div class="ck-c" role="cell">${s(it.feedback)}</div>`)}
    </div>`)}
    ${data.summary ? html`<div class="note" style="margin-top:8px"><b>총평</b> ${s(data.summary)}</div>` : nothing}`;
}
