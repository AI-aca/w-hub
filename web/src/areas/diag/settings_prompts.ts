// 온라인 진단 설정 › 탭 'AI 지시문'(성적·온라인 진단 관리만): 키 4개(공통 지침 · 주관형 채점 · 종합 코멘트 · 영역별 코멘트) 보기·고치기.
//   입시 설정의 'AI 지시문 편집'(areas/admission/settings.ts promptCard)과 같은 모양·같은 흐름: 지시문 고르기 → 글 고치기 → [저장](묻고 새 버전) ·
//   [이전 버전으로 되돌리기] · 버전 이력(보기 → 이 버전으로 되돌리기). 고친 채 다른 탭·화면으로 가면 공용 물음(dialog.ts guardLeave).
//   원본(옛 온라인 진단)은 지시문이 코드 안 글이라 개발자만 고쳤다 — W-HUB 는 코드에 지시문을 두지 않고 여기서 넣는다(비어 있으면 AI 채점·코멘트가 돌지 않음).
//   서버: diagPrompts · diagPromptGet · diagPromptSave · diagPromptRestore(supabase/functions/api/areas/diag/prompts.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { guardLeave } from "../../shared/ui/dialog";
import { failHere } from "../../shared/ui/net";
import { saveState, type SaveSt } from "../../shared/ui/save_state";
import { grow } from "../../shared/ui/textbox";
import { ask, dtcell, errMsg } from "../../shared/ui/ui";
import type { App } from "../../shell/app";

interface Row { key: string; name: string; version: number; created_at: string | null; chars: number; by_name: string }
interface Hist { version: number; created_at: string; note: string; chars: number; by_name: string }
interface One { key: string; name: string; version: number; current: number; content: string; history: Hist[] }

/** 지시문마다: 언제 쓰이나 · AI 에 함께 가는 자료 · 답 모양(서버가 읽는 이름 — 저장할 때 이 이름이 없으면 막힘) */
const HELP: Record<string, { when: string; data: string; shape: string }> = {
  common: { when: "주관형 채점·종합 코멘트·영역별 코멘트 세 지시문 맨 앞에 늘 붙습니다(말투·금지 표현·학년별 어조처럼 모두에 쓰는 규칙). 문항 보조 지시문에는 붙지 않습니다.", data: "코멘트 자료에는 학년(grade)이 들어 있어 학년별 말투를 나눌 수 있습니다.", shape: "따로 없음" },
  grade: { when: "제출한 응시의 서술형·주관형 문항(답이 있고 점수가 빈 것)을 하나씩 매길 때.", data: "section(영역) · bundle(묶음 지문) · question(문항) · passage(개별 지문) · model_answer(모범답안) · answers(듣기 문항만 정답 목록) · student(학생 답) · max_score(배점)", shape: "{\"score\": 점수, \"feedback\": \"채점 근거\"}" },
  overall: { when: "성적표에서 [AI 로 종합·영역 코멘트 만들기]를 누를 때 — 종합 코멘트.", data: "name(이름 자리표 {{이름}} — 그대로 쓰면 저장할 때 학생 이름으로 바뀜) · grade(학년) · total·max(총점·만점) · overall(전체 백분위 pct · 성취 수준 level · 수준 글 label · 응시자 수 population · 전체 평균 avg) · sections(영역마다 점수·만점·백분위·성취 수준·전체 평균 avg·비교 학급 평균 class_avg) · compare(비교 학급: label 권장학급/최저학급 · class 이름 · total_avg 총점 평균 · total_pct 학급 안 총점 백분위, 최저학급이면 둘 다 빈 값) · difficulties(난이도마다 점수·만점) · wrong(틀린 문항의 번호·영역·세부 유형·난이도)", shape: "{\"comment\": \"종합 코멘트\"}" },
  section: { when: "같은 단추 — 영역별 코멘트(다섯 영역을 한 번에).", data: "종합과 같은 자료 + sections_ko(영역 한글 이름)", shape: "{\"comments\": {\"Listening\": \"…\", \"Reading\": \"…\", \"Writing\": \"…\", \"Vocabulary\": \"…\", \"Grammar\": \"…\"}}" },
  q_analyze: { when: "문항 창의 [AI 도움 › 문항 분석] — 난이도·세부영역·키워드를 제안받을 때(바로 저장되지 않고 선생님이 넣기를 누름).", data: "문항 자료: section(영역)·section_ko(영역 한글) · qtype(유형) · difficulty(지금 난이도) · sub_type(지금 세부영역) · question(질문) · passage(문항 지문) · bundle_passage(묶음 지문) · choices(보기) · sub_types(그 영역의 세부영역 목록) · difficulties(난이도 다섯)", shape: "{\"difficulty\": \"최상·상·중·하·기초 중 하나\", \"sub_type\": \"세부영역\", \"keywords\": \"키워드, 키워드\"}" },
  q_choices: { when: "문항 창의 [AI 도움 › 보기 만들기] — 객관형 정답 하나와 그럴듯한 오답을 제안받을 때(넣으면 정답 자리를 섞음).", data: "문항 자료: section(영역)·section_ko(영역 한글) · qtype(유형) · difficulty(지금 난이도) · sub_type(지금 세부영역) · question(질문) · passage(문항 지문) · bundle_passage(묶음 지문) · choices(보기) · sub_types(그 영역의 세부영역 목록) · difficulties(난이도 다섯)", shape: "{\"answer\": \"정답 보기\", \"wrong\": [\"오답 보기\", \"오답 보기\", \"오답 보기\", \"오답 보기\"]}" },
  q_model: { when: "문항 창의 [AI 도움 › 모범답안 제안] — 주관형 모범답안(또는 핵심 내용)을 제안받을 때.", data: "문항 자료: section(영역)·section_ko(영역 한글) · qtype(유형) · difficulty(지금 난이도) · sub_type(지금 세부영역) · question(질문) · passage(문항 지문) · bundle_passage(묶음 지문) · choices(보기) · sub_types(그 영역의 세부영역 목록) · difficulties(난이도 다섯)", shape: "{\"answer\": \"모범답안\"}" },
  q_refine: { when: "문항 창의 [AI 도움 › 지문 다듬기] — 지문을 자연스럽고 문법에 맞게 고친 글을 제안받을 때(원래 지문과 나란히 보고 넣기).", data: "문항 자료: section(영역)·section_ko(영역 한글) · qtype(유형) · difficulty(지금 난이도) · sub_type(지금 세부영역) · question(질문) · passage(문항 지문) · bundle_passage(묶음 지문) · choices(보기) · sub_types(그 영역의 세부영역 목록) · difficulties(난이도 다섯)", shape: "{\"text\": \"다듬은 지문\"}" },
};

const P = { ws: "", rows: null as Row[] | null, ready: true, err: "", key: "common", p: null as One | null, text: "", note: "", msg: "", ok: false, busy: false, pErr: "", sv: "" as SaveSt };
/** 지금 버전을 열어 두고 글을 고쳤는데 저장하지 않음 */
export const promptDirty = (): boolean => !!P.p && P.p.version === P.p.current && P.text !== P.p.content;
// 다른 화면·다른 설정 탭으로 옮기면(주소의 ? 앞이나 t= 가 바뀜) 고친 지시문이 있으면 공용 물음(입시 설정과 같은 말)
const tabOf = (h: string) => new URLSearchParams(h.split("?")[1] ?? "").get("t") ?? "";
const pathOf = (h: string) => h.split("?")[0];
guardLeave({ dirty: promptDirty, leaves: (old, now) => pathOf(old) !== pathOf(now) || tabOf(old) !== tabOf(now), discard: () => { if (P.p) P.text = P.p.content; },
  msg: "저장하지 않은 AI 지시문이 있습니다. 옮기면 고친 내용이 없어집니다." });

async function load(app: App): Promise<void> {
  try {
    const d = await api<{ prompts: Row[]; ai_ready: boolean }>("diagPrompts");
    P.rows = d.prompts; P.ready = d.ai_ready; P.err = "";
    if (!P.p) await loadOne(app, P.key);
  } catch (e) { P.err = errMsg(e); }
  app.redraw();
}
/** 지시문 받기 요청 번호 — 빨리 바꾸면 늦게 온 앞 응답은 버린다(다른 지시문 글이 보이고 그 열쇠로 저장되는 일 막기) */
let seq = 0;
async function loadOne(app: App, key: string, version?: number): Promise<void> {
  P.pErr = ""; P.key = key;
  const n = ++seq;
  try {
    const p = await api<One>("diagPromptGet", { key, ...(version ? { version } : {}) });
    if (n !== seq) return;
    P.p = p; P.text = p.content; P.note = ""; P.msg = "";
  } catch (e) { if (n === seq) P.pErr = errMsg(e); }
  app.redraw();
}
/** 저장·되돌리기 뒤: 목록의 버전 숫자와 지금 글을 새로 읽는다 */
async function refresh(app: App): Promise<void> {
  const d = await api<{ prompts: Row[]; ai_ready: boolean }>("diagPrompts");
  P.rows = d.prompts; P.ready = d.ai_ready;
  await loadOne(app, P.key);
}

async function save(app: App): Promise<void> {
  if (P.busy) return;
  const p = P.p!;
  if (!await ask("지시문 저장", `‘${p.name}’ 지시문을 저장합니다. 새 ${p.current + 1}번째 버전으로 남고, 이후 AI 채점·코멘트부터 적용됩니다.`, "저장") || P.busy) return;
  P.busy = true; P.sv = "saving"; app.redraw();
  try {
    const r = await api<{ version: number }>("diagPromptSave", { key: P.key, content: P.text, note: P.note, base: p.current });
    await refresh(app);
    P.msg = `저장했습니다(${r.version}번째 버전).`; P.ok = true; P.sv = "saved";
  } catch (e) { P.msg = errMsg(e); P.ok = false; P.sv = "failed"; } finally { P.busy = false; app.redraw(); }
}
async function restore(app: App, version?: number): Promise<void> {
  if (P.busy) return;
  const p = P.p!, from = version ?? p.current - 1;
  if (!await ask("지시문 되돌리기", `${from}번째 버전의 글로 되돌립니다(새 ${p.current + 1}번째 버전으로 저장되고, 지금 글은 이력에 남습니다). 이후 AI 채점·코멘트부터 적용됩니다.`, "되돌리기") || P.busy) return;
  P.busy = true; P.sv = "saving"; app.redraw();
  try {
    const r = await api<{ version: number; from: number }>("diagPromptRestore", { key: P.key, version: from, base: p.current });
    await refresh(app);
    P.msg = `이전 버전으로 되돌렸습니다(${r.from}번째 → ${r.version}번째 버전).`; P.ok = true; P.sv = "saved";
  } catch (e) { P.msg = errMsg(e); P.ok = false; P.sv = "failed"; } finally { P.busy = false; app.redraw(); }
}

/** 탭 본문 + 머리 오른쪽 끝 저장 표시 */
export function promptsTab(app: App): { body: TemplateResult; save: TemplateResult | typeof nothing } {
  if (P.ws !== app.ws) { Object.assign(P, { ws: app.ws, rows: null, err: "", key: "common", p: null, msg: "", pErr: "", sv: "" }); void load(app); }
  const sv = saveState(P.sv, { detail: P.ok ? "" : P.msg });
  if (!P.rows) return { save: sv, body: html`<div class="content diag">${P.err ? failHere(P.err, () => { P.err = ""; void load(app); }) : html`<div class="loading">불러오는 중…</div>`}</div>` };
  return { save: sv, body: html`<div class="content diag">
    ${P.ready ? nothing : html`<div class="callout al-in" role="status">AI 키가 아직 없습니다. 원장님이 서버 설정에 직접 넣어야 AI 채점·코멘트가 돕니다(화면에서 받지도 보이지도 않습니다).</div>`}
    ${card(app)}
  </div>` };
}

function card(app: App): TemplateResult {
  const p = P.p, old = !!p && p.version !== p.current, h = HELP[P.key];
  return html`<div class="card" aria-label="AI 지시문 편집"><div class="ch"><h3>AI 지시문 편집</h3></div><div class="cb">
    <p class="note diag-lead">AI 채점 점수와 성적표 코멘트가 달라질 수 있습니다. 저장하면 새 버전으로 남고 이전 버전이 모두 보관되어 어느 버전으로든 되돌릴 수 있습니다.
      지시문 안의 '답 모양'(중괄호 { } 로 된 부분)은 이름을 바꾸지 마세요(AI 가 이 모양대로 답해야 서버가 점수·코멘트를 읽습니다). 지시문이 비어 있으면 그 AI 는 돌지 않습니다.</p>
    <select class="sel diag-wide" aria-label="지시문 고르기" data-testid="diag-prompt-pick" .value=${live(P.key)} @change=${async (e: Event) => {
      const k = (e.target as HTMLSelectElement).value;
      if (promptDirty() && !await ask("지시문 바꾸기", "저장하지 않은 글이 있습니다. 다른 지시문을 열면 고친 글은 사라집니다. 계속할까요?")) { (e.target as HTMLSelectElement).value = P.key; app.redraw(); return; }
      void loadOne(app, k);
    }}>${(P.rows ?? []).map((x) => html`<option value=${x.key} ?selected=${x.key === P.key}>${x.name} (${x.version ? `${x.version}번째 버전` : "아직 없음"})</option>`)}</select>
    ${h ? html`<dl class="diag-help" aria-label="이 지시문이 쓰이는 곳">
      <dt>쓰이는 때</dt><dd>${h.when}</dd><dt>함께 가는 자료</dt><dd>${h.data}</dd><dt>답 모양</dt><dd><code>${h.shape}</code></dd></dl>` : nothing}
    ${P.pErr && p ? html`<div class="diag-gap">${failHere(P.pErr, () => void loadOne(app, P.key), true)}</div>` : nothing}
    ${p ? body(app, p, old) : P.pErr ? html`<div class="diag-gap">${failHere(P.pErr, () => void loadOne(app, P.key))}</div>` : html`<div class="note diag-gap">불러오는 중…</div>`}
  </div></div>`;
}

function body(app: App, p: One, old: boolean): TemplateResult {
  return html`
    ${old ? html`<div class="callout al-in diag-gap" role="status">${p.version}번째 버전(이전 버전)을 보고 있습니다. 지금 쓰는 것은 ${p.current}번째 버전입니다.
      <button class="btn sm" @click=${() => loadOne(app, P.key)}>지금 버전 보기</button>
      <button class="btn sm" ?disabled=${P.busy} @click=${() => restore(app, p.version)}>이 버전으로 되돌리기</button></div>` : nothing}
    ${!p.current ? html`<div class="callout al-in diag-gap" role="status" data-testid="diag-prompt-empty">아직 이 지시문이 없습니다. 없으면 ${P.key === "grade" ? "서술형 문항을 AI 가 매기지 못합니다(점수 빈 칸 + 'AI 실패')." : P.key === "common" ? "공통 규칙 없이 다른 지시문만 보냅니다." : P.key.startsWith("q_") ? "문항 창의 AI 도움 가운데 이 종류를 쓸 수 없습니다." : "성적표의 AI 코멘트를 만들 수 없습니다."} 내용을 넣고 저장하면 1번째 버전이 됩니다.</div>` : nothing}
    <textarea ${grow()} class="diag-ta" aria-label="지시문 내용" data-testid="diag-prompt-text" ?readonly=${old || P.busy} .value=${live(P.text)}
      @input=${(e: Event) => { P.text = (e.target as HTMLTextAreaElement).value; app.redraw(); }}></textarea>
    <div class="diag-row diag-gap">
      <input class="diag-grow" aria-label="고친 까닭(선택)" placeholder="고친 까닭(선택, 200자)" maxlength="200" ?disabled=${old} .value=${live(P.note)} @input=${(e: Event) => { P.note = (e.target as HTMLInputElement).value; }}>
      <button class="btn pri" data-testid="diag-prompt-save" ?disabled=${P.busy || old || !promptDirty()} @click=${() => save(app)}>저장</button>
      <button class="btn" ?disabled=${P.busy || old || p.current < 2} @click=${() => restore(app)}>이전 버전으로 되돌리기</button>
      ${promptDirty() ? html`<span class="chip warn">저장 안 됨</span>` : nothing}
    </div>
    ${P.msg ? html`<div class=${P.ok ? "note diag-gap" : "diag-err diag-gap"} role=${P.ok ? "status" : "alert"}>${P.msg}</div>` : nothing}
    ${p.history.length ? html`<h4 class="diag-h4">버전 이력</h4>
      <div class="tbox"><table class="t" aria-label="지시문 버전 이력"><thead><tr><th>버전</th><th>저장한 때</th><th>저장한 사람</th><th class="num">글자 수</th><th class="left">메모</th><th>보기</th></tr></thead><tbody>
        ${p.history.map((x) => html`<tr><td>${x.version}번째${x.version === p.current ? html` <span class="chip ok">지금 씀</span>` : nothing}</td><td>${dtcell(x.created_at)}</td><td>${x.by_name || "이름 없음"}</td>
          <td class="num">${x.chars.toLocaleString()}</td><td class="left note">${x.note}</td>
          <td class="act">${x.version !== p.version ? html`<button class="lnk" aria-label=${`${x.version}번째 버전 보기`} @click=${async () => { if (!promptDirty() || await ask("이전 버전 보기", "저장하지 않은 글이 있습니다. 이전 버전을 열면 고친 글은 사라집니다. 계속할까요?")) void loadOne(app, P.key, x.version); }}>보기</button>` : html`<span class="note">보는 중</span>`}</td></tr>`)}
      </tbody></table></div>` : nothing}`;
}
