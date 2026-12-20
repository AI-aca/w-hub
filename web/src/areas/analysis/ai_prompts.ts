// 내신 설정 › AI 지시문(시험지로 AI 분석, 항목 150): ai.prompts area exam_analysis 의 키 6개(공통·① 쪽 방향·② 원문 읽기·③ 문항 분석 둘·④ 총평).
//   줄을 누르면 큰 창에서 글 고치기 → [저장] = 새 버전(anaAiPromptSave content, base = 본 버전 — 그사이 바뀌면 409) · [이 버전으로 되돌리기](restore).
//   보기·저장 = 관리 권한. 지시문은 모든 센터가 같이 쓰므로 센터 제한 관리는 보기만(서버도 403).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { card } from "../../shared/ui/card";
import { type DialogHandle, openDialog } from "../../shared/ui/dialog";
import { grow } from "../../shared/ui/textbox";
import { errMsg, savingLeave, toast, ymdhm } from "../../shared/ui/ui";
import { accessOf, type App } from "../../shell/app";
import { AIS, loadReady } from "./ai_state";

interface Ver { version: number; at: string; by: string; note: string; chars: number }
interface Prompt { key: string; label: string; addon?: string; version: number; content: string; at: string | null; by: string; versions: Ver[] }
const P = { ws: "", list: null as Prompt[] | null, err: "", busy: false, text: "", restore: 0 };
let dlg: DialogHandle | null = null;
/** 지시문 이름의 동그라미 숫자(서버 이름 ① ~ ⑨)는 '1.' 꼴로 보인다 — 입시 쪽과 같게(항목 117 총괄 판정 msg_d25bb3d6a1a7) */
const nameOf = (label: string): string => label.replace(/[①-⑨]/g, (c) => `${c.charCodeAt(0) - 0x245f}.`);

async function load(app: App): Promise<void> {
  try { P.list = (await api<{ prompts: Prompt[] }>("anaAiPrompts", {})).prompts; P.err = ""; } catch (e) { P.err = errMsg(e); }
  app.redraw(); dlg?.redraw();
}
export const stalePrompts = (): void => { P.ws = ""; };

function open(app: App, p: Prompt, wide: boolean): void {
  P.text = p.content; P.restore = 0;
  dlg = openDialog(`AI 지시문 · ${nameOf(p.label)}`, () => {
    const cur = P.list?.find((x) => x.key === p.key) ?? p;
    return html`<div class="db">
      <p class="note">지금 버전 ${cur.version || "없음"}${cur.at ? ` · ${ymdhm(cur.at)} · ${cur.by}` : ""} · 저장하면 새 버전이 되고, 다음 분석부터 씁니다.</p>
      <textarea ${grow()} aria-label="지시문 글" ?disabled=${!wide || P.busy} style="width:100%;min-height:240px;font:inherit;padding:8px 10px;border:1px solid var(--input-line);border-radius:8px"
        .value=${live(P.text)} @input=${(e: Event) => { P.text = (e.target as HTMLTextAreaElement).value; }}></textarea>
      ${cur.versions.length > 1 ? html`<div class="an-tools" style="margin-top:8px"><label class="note">이전 버전
        <select class="sel" aria-label="되돌릴 버전" data-nodirty ?disabled=${!wide || P.busy} @change=${(e: Event) => { P.restore = Number((e.target as HTMLSelectElement).value); }}>
          <option value="0">고르세요</option>${cur.versions.slice(1).map((v) => html`<option value=${v.version}>${v.version}판 · ${ymdhm(v.at)} · ${v.chars}자</option>`)}</select></label>
        <button class="btn" ?disabled=${!wide || P.busy} @click=${() => void save(app, cur, true)}>이 버전으로 되돌리기</button></div>` : nothing}
      ${cur.addon ? html`<details style="margin-top:8px" data-testid="ai-addon"><summary class="note">앱이 이 지시문 뒤에 덧붙이는 글(원장님 지시문은 그대로 · 앱이 쓰는 칸을 받으려고)</summary><pre class="note" style="white-space:pre-wrap">${cur.addon}</pre></details>` : nothing}
      ${wide ? nothing : html`<p class="note">지시문은 모든 센터가 같이 씁니다. 바꾸려면 원장님이나 모든 센터를 맡은 관리 권한이 필요합니다(보기만).</p>`}</div>
      <div class="df"><button class="btn pri" ?disabled=${!wide || P.busy || !P.text.trim()} @click=${() => void save(app, cur, false)}>저장</button></div>`;
  }, { size: "l", leave: savingLeave(() => P.busy), onClose: () => { dlg = null; } });
}

async function save(app: App, p: Prompt, restore: boolean): Promise<void> {
  if (P.busy) return;
  if (restore && !P.restore) { toast("되돌릴 버전을 고르세요.", "bad"); return; }
  P.busy = true; dlg?.redraw();
  try {
    const r = await api<{ version: number }>("anaAiPromptSave", { key: p.key, base: p.version, ...(restore ? { restore: P.restore } : { content: P.text }) });
    toast(`저장했습니다(${r.version}판).`, "ok");
    AIS.readyWs = ""; // 준비 상태(지시문 있음/없음) 다시 받기
    P.busy = false;
    dlg?.close();
    await load(app);
  } catch (e) { toast(errMsg(e), "bad"); } finally { P.busy = false; dlg?.redraw(); }
}

/** 내신 설정 카드 */
export function promptsCard(app: App): TemplateResult {
  if (P.ws !== app.ws) { P.ws = app.ws; P.list = null; void load(app); }
  void loadReady(app);
  const wide = !accessOf(app, "analysis")?.center_ids;
  const ready = AIS.ready;
  // 과목 형식마다 막힘(지시문 없음 등)은 아래 표의 '없음'과 같은 말이라 되풀이하지 않는다 — 키·모델만 제목 옆 작은 표시(항목 117 총괄 판정 msg_d25bb3d6a1a7)
  const key = !ready ? html`<span class="chip">AI 키·모델 …</span>` : ready.basic?.code === "ai_off" ? html`<span class="chip warn">AI 키·모델 없음</span>` : html`<span class="chip ok">AI 키·모델 있음</span>`;
  return card("AI 지시문(시험지로 AI 분석)", html`
    ${P.err ? html`<p class="ai-warn" role="alert">${P.err}</p>` : nothing}
    <div class="tbox"><table class="t" aria-label="AI 지시문 목록"><thead><tr><th>지시문</th><th>지금 버전</th><th>고친 날</th><th>고친 분</th><th>${wide ? "고치기" : "보기"}</th></tr></thead>
      <tbody>${(P.list ?? []).map((p) => html`<tr><td>${nameOf(p.label)}</td><td>${p.version ? `${p.version}판` : "없음"}</td><td>${p.at ? ymdhm(p.at) : ""}</td><td>${p.by}</td>
        <td>${wide ? html`<button class="btn sm" @click=${() => open(app, p, wide)}>고치기</button>` : html`<button class="lnk" @click=${() => open(app, p, wide)}>보기</button>`}</td></tr>`)}</tbody></table></div>`,
  html`작업공간마다 · 저장하면 새 버전 ${key}`);
}
