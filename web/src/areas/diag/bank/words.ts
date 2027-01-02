// 온라인 진단 설정 › 탭 '세부영역·고유명사'(문제은행 관리만): 영역마다 세부영역 목록(문항 창에서 고르는 목록) · 고유명사 바꾸기(주관형 채점에서 같은 이름으로 보는 표기 묶음).
//   원본(옛 온라인 진단)은 둘 다 코드에 박혀 있었다(SUB_TYPE_MAP · PN_MAP, 대조표 C-09) — W-HUB 는 서버 bankConfigGet·bankConfigSave(areas/bank/config.ts)로 여기서 고친다.
//   글 칸 하나에 한 줄씩(세부영역은 한 줄에 하나, 고유명사는 한 줄에 한 묶음을 쉼표로). 그사이 다른 분이 저장했으면 덮지 않고 다시 불러온 값을 보인다.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../../shared/core/api";
import { SECTION_KO, SECTIONS } from "../../../shared/core/diag_calc";
import type { AiBlock } from "../../../shared/ui/ai_block";
import { guardLeave } from "../../../shared/ui/dialog";
import { failHere } from "../../../shared/ui/net";
import { grow } from "../../../shared/ui/textbox";
import { errMsg, toast } from "../../../shared/ui/ui";
import { MORE, typedMore } from "../../../shared/ui/typed_more";
import type { App } from "../../../shell/app";
import { enterNo, lines3, newest } from "./fresh";
import "./bank.css";

export interface BankConfig { proper_nouns: string[][]; sub_types: Record<string, string[]>; ver: number }
const W = { ws: "", c: null as BankConfig | null, err: "", busy: false, msg: "", subs: {} as Record<string, string>, nouns: "", at: 0, /** 저장의 답이 오기 전에 고친 것을 버림 — 저장은 이미 나갔으므로 답이 오면 저장된 값을 보인다(할 일 154번) */ dropped: false }, turn = newest();
const fill = (c: BankConfig) => {
  W.c = c;
  W.subs = Object.fromEntries(SECTIONS.map((s) => [s, (c.sub_types[s] ?? []).join("\n")]));
  W.nouns = c.proper_nouns.map((g) => g.join(", ")).join("\n");
};
const lines = (t: string) => t.split("\n").map((x) => x.trim()).filter(Boolean);
const values = () => ({
  sub_types: Object.fromEntries(SECTIONS.map((s) => [s, lines(W.subs[s] ?? "")])),
  proper_nouns: lines(W.nouns).map((l) => l.split(/[,，]/).map((x) => x.trim()).filter(Boolean)),
});
/** 불러온 값과 다르게 고쳤는지 */
export const wordsDirty = (): boolean => !!W.c && JSON.stringify(values()) !== JSON.stringify({ sub_types: Object.fromEntries(SECTIONS.map((s) => [s, W.c!.sub_types[s] ?? []])), proper_nouns: W.c.proper_nouns });
const tabOf = (h: string) => new URLSearchParams(h.split("?")[1] ?? "").get("t") ?? "";
guardLeave({ dirty: wordsDirty, leaves: (old, now) => old.split("?")[0] !== now.split("?")[0] || tabOf(old) !== tabOf(now), discard: () => { if (W.c) fill(W.c); W.dropped = true; },
  msg: "저장하지 않은 세부영역 · 같은 이름으로 볼 낱말이 있습니다. 옮기면 고친 내용이 없어집니다." });

/** 다른 분이 먼저 저장한 글(c)에 내가 더하고 뺀 줄을 얹는다 */
function merge(c: BankConfig): void {
  const old = W.c!, words = (g: string[][]) => g.map((x) => x.join(", "));
  const v = values(), subs = Object.fromEntries(SECTIONS.map((s) => [s, lines3(old.sub_types[s] ?? [], v.sub_types[s] ?? [], c.sub_types[s] ?? []).join("\n")]));
  const nouns = lines3(words(old.proper_nouns), words(v.proper_nouns), words(c.proper_nouns)).join("\n");
  Object.assign(W, { c, subs, nouns });
}
async function load(app: App): Promise<void> {
  W.at = enterNo();
  const on = turn();
  try { const c = (await api<{ config: BankConfig }>("bankConfigGet")).config; if (!on()) return; if (wordsDirty()) merge(c); else fill(c); W.err = ""; } catch (e) { if (!on()) return; W.err = errMsg(e); }
  app.redraw();
}
async function save(app: App): Promise<void> {
  if (!W.c || W.busy) return;
  W.busy = true; W.dropped = false; W.msg = ""; app.redraw();
  const more = typedMore(() => [W.subs, W.nouns]);
  try {
    const r = await api<{ config: BankConfig; conflict?: boolean; same?: boolean }>("bankConfigSave", { ver: W.c.ver, ...values() });
    turn();
    if (r.conflict) { merge(r.config); W.msg = "그사이 다른 분이 저장했습니다. 그분이 고친 줄과 내가 쓴 줄을 함께 보였으니 확인하고 다시 저장해 주세요."; }
    else if (W.dropped && wordsDirty()) { merge(r.config); toast(MORE, "warn"); } // 버린 뒤 다시 쓴 줄만 저장된 글에 얹는다
    else if (!W.dropped && more()) { W.c = r.config; toast(MORE, "warn"); } // 저장하는 동안 더 쓴 글은 칸에 남긴다
    else { fill(r.config); toast(r.same ? "바뀐 내용이 없습니다." : "저장했습니다.", "ok"); }
  } catch (e) { W.msg = errMsg(e); }
  W.busy = false; app.redraw();
}

export function wordsTab(app: App): { body: TemplateResult; save: TemplateResult } {
  if (W.ws !== app.ws) { Object.assign(W, { ws: app.ws, c: null, err: "", msg: "" }); void load(app); } else if (W.at !== enterNo() && !W.busy) void load(app);
  const dirty = wordsDirty();
  const save1 = html`<button class="btn pri" data-testid="diag-words-save" ?disabled=${W.busy || !dirty} @click=${() => void save(app)}>${W.busy ? "저장하는 중…" : "저장"}</button>`;
  if (!W.c) return { save: save1, body: html`<div class="content diag">${W.err ? failHere(W.err, () => void load(app)) : html`<div class="loading">불러오는 중…</div>`}</div>` };
  return { save: save1, body: html`<div class="content diag">
    ${W.msg ? html`<div class="diag-err" role="alert">${W.msg}</div>` : nothing}
    <div class="card"><div class="ch"><h3>세부영역 목록</h3><span class="note">문항 창의 '세부영역'에서 고르는 목록입니다. 한 줄에 하나씩 넣으세요(목록에 없는 말도 문항 창에서 직접 쓸 수 있습니다).</span></div>
      <div class="cb bk-words">${SECTIONS.map((s) => html`<label class="fld"><span>${SECTION_KO[s]} (${s})</span>
        <textarea ${grow()} data-testid=${`diag-subs-${s}`} placeholder="예: 시제" .value=${live(W.subs[s] ?? "")} @input=${(e: Event) => { W.subs[s] = (e.target as HTMLTextAreaElement).value; app.redraw(); }}></textarea></label>`)}</div></div>
    <div class="card"><div class="ch"><h3>같은 이름으로 볼 낱말</h3><span class="note">주관형 채점에서 같은 이름으로 보는 표기입니다. 한 줄에 한 묶음, 표기는 쉼표로 나눕니다(묶음마다 2~6개).</span></div>
      <div class="cb"><textarea ${grow()} class="bk-wide" aria-label="같은 이름으로 볼 낱말 묶음" data-testid="diag-nouns" placeholder="예: Tom, 톰" .value=${live(W.nouns)}
        @input=${(e: Event) => { W.nouns = (e.target as HTMLTextAreaElement).value; app.redraw(); }}></textarea></div></div>
    ${dirty ? html`<span class="chip warn">저장 안 됨</span>` : nothing}
  </div>` };
}

/** 문항 창이 쓰는 것: 세부영역 고르기 목록 + AI 도움을 못 쓰는 까닭(문항 창은 문제은행 관리만 열고, bankConfigGet 도 관리 — Q-14).
 *  창을 열 때마다 새로 받는다 — 설정에서 목록이나 지시문을 넣고 돌아오면 바로 맞게 */
export async function bankHelp(): Promise<{ subs: Record<string, string[]>; ai: AiBlock | null }> {
  const r = await api<{ config: BankConfig; ai?: AiBlock | null }>("bankConfigGet");
  return { subs: r.config.sub_types, ai: r.ai ?? null };
}
