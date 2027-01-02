// 공용 AI 지시문 표 + 고치기 창(항목 117 — 총괄 msg_50e8bd75bd03 '같은 일은 같은 모양'). 내신 설정의 꼴을 공용으로:
//   표(지시문 · 지금 버전 · 고친 날 · 고친 사람 · 고치기|보기) → [고치기] 창에서 글 고치기 → [저장] = 새 버전 · 이전 버전을 골라 [이 버전으로 되돌리기](새 버전으로 남음).
//   창 안에 쓰이는 때 · 함께 가는 자료 · 답 모양(있으면) · 앱이 덧붙이는 글(있으면). 고친 채 창을 닫으면 공용 물음(dialog.ts 가 창 안 칸을 봄).
//   화면은 자료 받기·저장만 넘긴다(AiPromptKit). 쓰는 곳: 내신 설정(areas/analysis/ai_prompts.ts) · 온라인 진단 설정(areas/diag/settings_prompts.ts). 입시 설정도 이것으로 바꾼다.
//   쓰는 법은 docs/화면_기준.md 'AI 지시문 표(aiPromptTable)'.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { type DialogHandle, openDialog } from "./dialog";
import { grow } from "./textbox";
import { errMsg, savingLeave, toast, ymdhm } from "./ui";

/** 표 한 줄 = 지시문 하나(version 0 = 아직 없음) */
export interface AiPromptRow { key: string; name: string; version: number; at: string | null; by: string }
/** 버전 하나(이력). note = 고친 까닭(있으면) */
export interface AiPromptVer { version: number; at: string; by: string; chars: number; note?: string }
/** 창을 열 때 받는 것: 지금 글 · 지금 버전 · 이력(새 것부터, 지금 버전 포함) */
export interface AiPromptOne { content: string; current: number; versions: AiPromptVer[] }
export interface AiPromptHelp { when: string; data: string; shape: string }
export interface AiPromptKit {
  /** 표 이름(읽는 이름 · 시험이 찾는 이름) */
  label: string;
  rows: AiPromptRow[] | null;
  /** false = 보기만(창의 칸·단추가 잠기고 viewOnly 글이 보임) */
  edit: boolean;
  get: (key: string) => Promise<AiPromptOne>;
  /** 저장(content) 또는 되돌리기(restore = 되돌릴 버전). base = 창을 연 때의 지금 버전(그사이 바뀌면 서버가 막음). 새 버전 번호를 돌려줌 */
  save: (key: string, base: number, what: { content: string; note: string } | { restore: number }) => Promise<number>;
  /** 저장 뒤 표 다시 받기 */
  after: () => Promise<void>;
  /** 저장하면 언제부터 쓰는지(예: '다음 분석부터') */
  apply: string;
  /** 고친 까닭 칸(서버가 받을 때만) */
  note?: boolean;
  help?: (key: string) => AiPromptHelp | undefined;
  addon?: (key: string) => string | undefined;
  /** 아직 없는 지시문일 때 창 위 알림(없으면 무엇이 안 되는지) */
  empty?: (key: string) => string;
  viewOnly?: string;
}

const D = { key: "", one: null as AiPromptOne | null, text: "", note: "", restore: 0, busy: false, err: "" };
let dlg: DialogHandle | null = null;
let seq = 0;

async function fetchOne(kit: AiPromptKit, key: string): Promise<void> {
  const n = ++seq;
  try {
    const one = await kit.get(key);
    if (n !== seq) return;
    D.one = one; D.text = one.content; D.err = "";
  } catch (e) { if (n === seq) D.err = errMsg(e); }
  dlg?.redraw();
}

async function save(kit: AiPromptKit, restore: boolean): Promise<void> {
  if (D.busy || !D.one) return;
  if (restore && !D.restore) { D.err = "되돌릴 버전을 고르세요."; dlg?.redraw(); return; }
  // 누른 때의 창 · 지시문. 답을 기다리는 사이 닫고 다른 지시문을 열었으면 그 창을 닫거나 고치지 않는다(쓰던 글이 사라졌다)
  const mine = dlg, { key, restore: back } = D, name = kit.rows?.find((r) => r.key === key)?.name ?? "", here = () => !!mine && dlg === mine;
  let saved = false;
  D.busy = true; D.err = ""; dlg?.redraw();
  try {
    const v = await kit.save(key, D.one.current, restore ? { restore: back } : { content: D.text, note: D.note.trim() });
    saved = true;
    toast(`${here() ? "" : `[${name}] `}${restore ? `${back}판으로 되돌렸습니다(${v}판).` : `저장했습니다(${v}판).`}`, "ok");
    if (here()) { D.busy = false; mine?.close(); }
    await kit.after();
  } catch (e) {
    if (here()) D.err = errMsg(e);
    else toast(saved ? errMsg(e) : `[${name}] 지시문을 저장하지 못했습니다. ${errMsg(e)}${(e as { status?: number }).status === 409 ? "" : " 다시 열어 저장해 주세요."}`, "bad", { keep: !saved });
  } finally { if (here() || !dlg) D.busy = false; dlg?.redraw(); }
}

function body(kit: AiPromptKit, row: AiPromptRow): TemplateResult {
  const one = D.one, h = kit.help?.(row.key), add = kit.addon?.(row.key), lock = !kit.edit || D.busy || !one;
  const old = one ? one.versions.filter((v) => v.version !== one.current) : [];
  return html`<div class="db aip">
    <p class="note">지금 버전 ${row.version ? `${row.version}판 · ${row.at ? ymdhm(row.at) : ""} · ${row.by}` : "없음"} · 저장하면 새 버전이 되고, ${kit.apply} 씁니다.</p>
    ${h ? html`<dl class="aip-help" aria-label="이 지시문이 쓰이는 곳"><dt>쓰이는 때</dt><dd>${h.when}</dd><dt>함께 가는 자료</dt><dd>${h.data}</dd><dt>답 모양</dt><dd><code>${h.shape}</code></dd></dl>` : nothing}
    ${one && !one.current && kit.empty ? html`<div class="callout al-in" role="status" data-testid="ai-prompt-empty">${kit.empty(row.key)}</div>` : nothing}
    ${!one && !D.err ? html`<p class="note">불러오는 중…</p>` : nothing}
    <textarea ${grow()} class="aip-ta" aria-label="지시문 글" data-testid="ai-prompt-text" ?disabled=${lock} .value=${live(D.text)}
      @input=${(e: Event) => { D.text = (e.target as HTMLTextAreaElement).value; dlg?.redraw(); }}></textarea>
    ${kit.note ? html`<label class="fld"><span>고친 까닭(선택)</span><input aria-label="고친 까닭(선택)" data-max="200" placeholder="200자까지" ?disabled=${lock} .value=${live(D.note)}
      @input=${(e: Event) => { D.note = (e.target as HTMLInputElement).value; }}></label>` : nothing}
    ${old.length ? html`<div class="aip-row"><label class="cf"><span class="cf-l">이전 버전</span>
      <select class="sel" aria-label="되돌릴 버전" data-nodirty ?disabled=${lock} @change=${(e: Event) => { D.restore = Number((e.target as HTMLSelectElement).value); }}>
        <option value="0">고르세요</option>${old.map((v) => html`<option value=${v.version}>${v.version}판 · ${ymdhm(v.at)} · ${v.by || "이름 없음"} · ${v.chars.toLocaleString()}자${v.note ? ` · ${v.note}` : ""}</option>`)}</select></label>
      <button class="btn" ?disabled=${lock} @click=${() => void save(kit, true)}>이 버전으로 되돌리기</button></div>` : nothing}
    ${add ? html`<details class="aip-add" data-testid="ai-addon"><summary class="note">앱이 이 지시문 뒤에 덧붙이는 글(지시문은 그대로 · 앱이 쓰는 칸을 받으려고)</summary><pre class="note">${add}</pre></details>` : nothing}
    ${kit.edit ? nothing : html`<p class="note">${kit.viewOnly ?? "보기만 할 수 있습니다."}</p>`}
    ${D.err ? html`<p class="aip-err" role="alert">${D.err}</p>` : nothing}</div>
    <div class="df"><button class="btn pri" data-testid="ai-prompt-save" ?disabled=${lock || !D.text.trim() || D.text === one?.content} @click=${() => void save(kit, false)}>저장</button></div>`;
}

function open(kit: AiPromptKit, row: AiPromptRow): void {
  Object.assign(D, { key: row.key, one: null, text: "", note: "", restore: 0, busy: false, err: "" });
  dlg = openDialog(`AI 지시문 · ${row.name}`, () => body(kit, kit.rows?.find((x) => x.key === row.key) ?? row),
    { size: "l", leave: savingLeave(() => D.busy), onClose: () => { dlg = null; seq++; } });
  void fetchOne(kit, row.key);
}

/** AI 지시문 표(카드 안에 넣음). 줄마다 [고치기](보기만이면 '보기' 글자 링크) → 고치기 창 */
export function aiPromptTable(kit: AiPromptKit): TemplateResult {
  const rows = kit.rows ?? [];
  return html`<div class="tbox"><table class="t" aria-label=${kit.label}><thead><tr><th>지시문</th><th>지금 버전</th><th>고친 날</th><th>고친 사람</th><th>${kit.edit ? "고치기" : "보기"}</th></tr></thead>
    <tbody>${kit.rows === null ? html`<tr><td colspan="5" class="empty">불러오는 중…</td></tr>` : rows.map((p) => html`<tr><td class="l">${p.name}</td><td>${p.version ? `${p.version}판` : "없음"}</td><td>${p.at ? ymdhm(p.at) : "-"}</td><td>${p.by || "-"}</td>
      <td class="act">${kit.edit ? html`<button class="btn sm" aria-label=${`${p.name} 고치기`} @click=${() => open(kit, p)}>고치기</button>` : html`<button class="lnk" aria-label=${`${p.name} 보기`} @click=${() => open(kit, p)}>보기</button>`}</td></tr>`)}</tbody></table></div>`;
}
