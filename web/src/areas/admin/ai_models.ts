// 관리 › 관리 설정 카드 'AI 기능별 모델'(총괄 결정 12-27 — 옛 사이트처럼 기능마다 모델을 따로): 서버 aiModels · aiModelsSave.
//   기능마다 지금 차례(첫 모델, 막히면 다음, …)와 옛 사이트 차례를 나란히. 어떤 모델 이름이든 넣을 수 있고, 비우면 공통 모델로 돈다.
//   [이전 사이트 값으로 채우기]는 칸만 채운다 — [저장]을 눌러야 바뀐다. AI 키는 서버가 보내지 않는다(여기서 보지도 고치지도 않음).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../shared/core/api";
import { guardLeave } from "../../shared/ui/dialog";
import { saveWait } from "../../shared/ui/leave_wait";
import { failHandled, failHere } from "../../shared/ui/net";
import { type Col, table, type TableState } from "../../shared/ui/table";
import { ask, clearToast, errMsg, toast, ymdhm } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { cameBack, newSeen } from "../../shell/fresh";
import { modelKey } from "./ai_order";

interface Stat { calls: number; failed: number; moved: number; limit: number; busy: number; last_model: string; last_at: string }
interface Feat { id: string; group: string; name: string; old: string[]; src: string; temp: number; models: string[]; no_temp: boolean; stat: Stat | null }
interface Res { days: number; has_key: boolean; common: string[]; features: Feat[] }
interface Edit { text: string; no_temp: boolean }
const S = { names: undefined as string[] | null | undefined, d: null as Res | null, err: "", busy: "", e: {} as Record<string, Edit>, hit: new Set<string>(), t: { sort: "", desc: false } as TableState };

const SEEN = newSeen();
/** old = 다른 화면에 다녀와 새로 받아야 함 · again = 그래서 새로 받는 중(칸은 막되 '저장하는 중'이라 하지 않음) */
let old = false, again = false;
/** 처음 열 때, 그리고 다른 화면에 갔다가 다시 들어올 때마다 받는다(그사이 다른 원장이 바꾼 모델이 새로 고칠 때까지 안 보였다 — 걷기 01-02). 받는 동안은 앞 표를 그대로 보인다 */
export function ensureAiModels(app: App): void {
  old = cameBack(SEEN) || old;
  if (S.busy) return; // 저장 · 받기가 끝나면 다시 그리면서 온다
  if (!S.d) { if (!S.err || old) { old = false; S.err = ""; void load(app); } } else if (old) { old = false; void refresh(app); }
}
/** 앞 표를 보인 채 새로 받는다. 고치던 칸이 남아 있으면 그대로 두고, 못 받으면 앞 표를 두고 알린다 */
async function refresh(app: App): Promise<void> {
  again = true;
  const err = await reload(app, (S.d?.features ?? []).filter(changed));
  again = false;
  if (err) toast(err, "bad");
  app.redraw();
}
async function load(app: App): Promise<void> {
  S.busy = "load";
  try { S.d = await api<Res>("aiModels"); S.err = ""; S.e = {}; S.hit.clear(); } catch (e) { S.err = errMsg(e); }
  S.busy = ""; old = false;
  app.redraw();
  if (S.d && S.names === undefined) void loadNames(app);
}
/** 저장하는 사이 다른 창이 먼저 바꿨을 때: 표만 새로 받고 내가 고친 칸(모델 · 온도 따로)은 남긴다. 내가 안 건드린 칸은 저쪽 값을 따른다(옛 값으로 되돌리지 않게).
 *  같은 칸을 함께 고친 기능(hit)은 줄에 알리고 [그 값 쓰기]로 고르게 한다. 새로 못 받으면 친 것을 그대로 두고 까닭을 돌려준다 */
async function reload(app: App, mine: Feat[]): Promise<string> {
  const keep = mine.map((f) => ({ f, e: now(f) })), hit = new Set(S.hit);
  await load(app);
  if (S.err || !S.d) { const err = S.err; S.err = ""; return err; }
  for (const { f, e } of keep) {
    const n = S.d.features.find((x) => x.id === f.id);
    if (!n) continue;
    const text = splitModels(e.text).join("\n") !== f.models.join("\n"), temp = e.no_temp !== f.no_temp;
    S.e[f.id] = { text: text ? e.text : n.models.join(", "), no_temp: temp ? e.no_temp : n.no_temp };
    if ((text && n.models.join("\n") !== f.models.join("\n")) || (temp && n.no_temp !== f.no_temp)) hit.add(f.id);
  }
  S.hit = hit;
  return "";
}
/** 지금 구글 목록(이름 옆 '오늘 목록에 없음'을 붙이는 데만 씀 — 못 받으면 표시 없이) */
async function loadNames(app: App): Promise<void> {
  S.names = null;
  try { S.names = (await api<{ names: string[] | null }>("aiModelNames")).names; } catch { /* 표시만 빠진다 */ }
  app.redraw();
}
const marksOf = (m: string): string[] => [...(S.names && !S.names.includes(m) ? ["오늘 목록에 없음"] : []), ...(/preview/i.test(m) ? ["미리 보기 판"] : [])];
/** 차례 글 + 이름마다 붙는 표시 */
const listOf = (ms: string[]): TemplateResult => html`${ms.map((m, i) => html`${i ? " → " : ""}<span><span class="aim-n">${m}</span>${marksOf(m).map((x) => html` <span class="chip warn">${x}</span>`)}</span>`)}`;

/** 칸 글 → 차례(쉼표 · 화살표 · 빈칸으로 나눔). 모델 이름에는 빈칸이 없다 */
export const splitModels = (t: string): string[] => t.split(/[\s,→>]+/).map((x) => x.trim()).filter(Boolean);
const now = (f: Feat): Edit => S.e[f.id] ?? { text: f.models.join(", "), no_temp: f.no_temp };
const changed = (f: Feat): boolean => { const e = now(f); return splitModels(e.text).join("\n") !== f.models.join("\n") || e.no_temp !== f.no_temp; };
// 고친 모델을 두고 다른 화면 · 로그아웃 · 새로 고침: 공용 떠날 때 묻기. 보내는 중이면 답을 기다린다
const SW = saveWait();
guardLeave({ dirty: () => !!S.d?.features.some(changed), leaves: (old, now) => old.split("?")[0] !== now.split("?")[0], discard: () => { S.e = {}; S.hit.clear(); SW.drop(); }, saving: SW.now,
  msg: "저장하지 않은 AI 모델이 있습니다. 옮기면 고친 내용이 없어집니다." });

/** 저장 실패 알림은 늘 마지막 하나만: 새로 실패하면 앞 것을 바꾸고, 저장이 되면 닫는다 */
let failed = "";
function failSay(msg: string, away = false): void {
  if (failed) clearToast(failed);
  failed = msg;
  if (msg) toast(msg, "bad", { away });
}

async function save(app: App, anyway = false): Promise<void> {
  const list = (S.d?.features ?? []).filter(changed);
  if (S.busy || !list.length) return;
  S.busy = "save"; app.redraw();
  const done = SW.start(), wait = SW.now();
  try {
    const r = await api<{ checked: boolean }>("aiModelsSave", { anyway, items: list.map((f) => ({ id: f.id, models: splitModels(now(f).text), no_temp: now(f).no_temp, from: { models: f.models, no_temp: f.no_temp } })) });
    failSay("");
    toast(`AI 모델을 저장했습니다(${list.length}개 기능). 다음에 AI 를 부를 때부터 쓰입니다.${r.checked || anyway ? "" : " 구글 모델 목록을 받지 못해 이름이 맞는지는 확인하지 못했습니다."}`, "ok");
    await load(app); done(true);
  } catch (e) {
    const left = SW.now() !== wait, LOST = "고친 것은 남아 있지 않으니 다시 고쳐 주세요."; // 답을 기다리지 않고 [그래도 옮기기]로 떠남 — 고친 것은 그때 버렸다
    done(false);
    if (e instanceof ApiError && e.code === "no_model") {
      S.busy = ""; app.redraw();
      // 떠났으면 묻지 않는다: 보낼 것이 이미 비어 [그대로 저장]을 눌러도 아무 일이 없었다(142번)
      if (left) { failHandled("aiModelsSave"); failSay(`AI 모델이 저장되지 않았습니다. ${errMsg(e)}. ${LOST}`, true); return; }
      if (await ask("목록에 없는 모델입니다", `${errMsg(e)} — 이 이름으로는 AI 가 답하지 않고 다음 모델로 넘어갑니다. 그래도 저장할까요?`, "그대로 저장")) await save(app, true);
      return;
    }
    if (e instanceof ApiError && e.code === "conflict") {
      failHandled("aiModelsSave"); // 아래 알림이 다음에 할 일까지 말한다 — 서버 글('다시 불러온 뒤 …')의 실패 띠를 함께 띄우지 않는다
      await reload(app, list);
      if (left) failSay(`그사이 다른 창에서 모델이 바뀌어 AI 모델이 저장되지 않았습니다. ${LOST}`, true);
      else failSay("그사이 다른 창에서 모델이 바뀌어 아직 저장하지 않았습니다. 고친 값은 그대로 두었습니다. " + (S.hit.size ? "표시된 기능을 확인하고 [저장]을 다시 누르세요." : "[저장]을 다시 누르세요."));
    } else failSay(errMsg(e), left);
  }
  S.busy = ""; app.redraw();
}

/** 최근 실패: 숫자가 있는 것만 적는다 */
function statCell(f: Feat): TemplateResult {
  const s = f.stat;
  if (!s) return html`<span class="note">부른 적 없음</span>`;
  const bad = [["실패", s.failed], ["한도", s.limit], ["붐빔", s.busy], ["다음 모델로", s.moved]].filter(([, n]) => n) as [string, number][];
  return html`<div>${s.calls}번${bad.length ? html` · <b class="aim-bad">${bad.map(([k, n]) => `${k} ${n}`).join(" · ")}</b>` : " · 실패 없음"}</div>
    ${s.last_model ? html`<div class="note" title=${ymdhm(s.last_at)}>${s.last_model}</div>` : nothing}`;
}

export function aiModelsCard(app: App): TemplateResult {
  const d = S.d, off = !!S.busy; // 저장한 뒤 새로 받는 동안에도 막음(그사이 친 글이 새 값에 덮이지 않게)
  if (!d) return html`<div class="card" aria-label="AI 기능별 모델"><div class="ch"><h3>AI 기능별 모델</h3></div><div class="cb">
    ${S.err ? failHere(S.err, () => { S.err = ""; app.redraw(); }) : html`<div class="loading">불러오는 중…</div>`}</div></div>`;
  const set = (f: Feat, p: Partial<Edit>) => { S.e[f.id] = { ...now(f), ...p }; app.redraw(); };
  const n = d.features.filter(changed).length;
  const cols: Col<Feat>[] = [
    { key: "group", label: "메뉴", value: (f) => f.group },
    { key: "name", label: "기능", left: true, value: (f) => f.name },
    { key: "models", label: "지금 모델(차례대로)", value: modelKey, cell: (f) => html`<input class="aim-in" aria-label=${`${f.group} ${f.name} 모델 차례`}
      placeholder="공통 모델" spellcheck="false" autocomplete="off" ?disabled=${off} .value=${live(now(f).text)}
      @input=${(e: Event) => set(f, { text: (e.target as HTMLInputElement).value })}>${S.hit.has(f.id) && changed(f) ? html`<div class="note aim-hit" role="alert"><b class="aim-bad">그사이 바뀐 값:</b> ${f.models.length ? f.models.join(" → ") : "공통 모델"}${f.no_temp ? " · 온도 빼기" : ""}
        <button type="button" class="btn sm" ?disabled=${off} @click=${() => { delete S.e[f.id]; S.hit.delete(f.id); app.redraw(); }}>그 값 쓰기</button> 저장하면 내가 고친 값으로 바뀝니다.</div>` : nothing}${splitModels(now(f).text).some((m) => marksOf(m).length) ? html`<div class="note">${listOf(splitModels(now(f).text).filter((m) => marksOf(m).length))}</div>` : nothing}` },
    { key: "old", label: "이전 사이트 모델", wrap: true, mid: true, value: (f) => f.old.join(" → "), cell: (f) => (f.old.length ? html`<span title=${`확인한 곳: ${f.src}`}>${listOf(f.old)}</span>` : html`<span class="note">이전 사이트에 없던 기능</span>`) },
    { key: "temp", label: "온도", value: (f) => f.temp, cell: (f) => html`<label class="aim-temp">${f.temp} <span class="aim-n"><input type="checkbox" aria-label=${`${f.group} ${f.name} 온도 보내지 않기`} ?disabled=${off} .checked=${live(now(f).no_temp)}
        @change=${(e: Event) => set(f, { no_temp: (e.target as HTMLInputElement).checked })}> 빼기</span></label>` },
    { key: "stat", label: `최근 ${d.days}일`, value: (f) => f.stat?.failed ?? null, cell: statCell },
  ];
  return html`<div class="card" aria-label="AI 기능별 모델"><div class="ch"><h3>AI 기능별 모델</h3><span class="note">첫 모델이 막히면 다음 모델을 부릅니다 · 쉼표로 나눠 5개까지 · 비우면 공통 모델</span></div>
    <div class="cb">
      ${d.has_key ? nothing : html`<div class="callout al-in" role="status">AI 키가 아직 없습니다. 모델을 정해도 AI 는 돌지 않습니다.</div>`}
      <p class="note">공통 모델(따로 정하지 않은 기능이 씀): <b data-testid="ai-common">${d.common.length ? listOf(d.common) : "없음"}</b></p>
      <div class="aim-tbl">${table(d.features, cols, S.t, { redraw: app.redraw, label: "AI 기능별 모델", rowKey: (f) => f.id, empty: "기능이 없습니다." })}</div>
      <div class="aim-act">
        <button type="button" class="btn" ?disabled=${off} @click=${() => { for (const f of d.features) if (f.old.length) S.e[f.id] = { ...now(f), text: f.old.join(", ") }; app.redraw(); }}>이전 사이트 값으로 채우기</button>
        <button type="button" class="btn" ?disabled=${off || !n} @click=${() => { S.e = {}; S.hit.clear(); app.redraw(); }}>고친 것 되돌리기</button>
        <button type="button" class="btn pri" ?disabled=${off || !n} @click=${() => void save(app)}>${off && !again ? "저장하는 중…" : "저장"}</button>
        <span class="note" role="status">${n ? `${n}개 기능을 고쳤습니다. 저장해야 바뀝니다.` : ""}</span>
      </div>
    </div></div>`;
}
