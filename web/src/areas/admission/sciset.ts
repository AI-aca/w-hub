// 입시 › 설정(관리) 중 과학고 쪽 카드 두 개(6-8) — 6-5 설정 화면(settings.ts) 아래에 붙는다(설정 화면은 하나).
//   ① 과학고별 자소서 문항 및 글자수(원본 과학고 사이트 eb11e38 설정 탭 2): 학교 목록(적용 학년도 거르기 — 원본 라디오 단추를 W-HUB 탭 모양으로) → [고치기]·[새로운 과학고 추가하기]
//      → 고치기 창(뼈대 9절 — 학교 하나를 고치고 닫는 짧은 일) 학교 이름·적용 학년도(비우면 모든 학년도)·공백 포함 계산 · 문항(항목명·문항 내용·글자수) · [상세 추가](소문항 제목·글자수) → [자소서 문항 저장].
//      원본은 설정 전체를 한 번에 저장했다. W-HUB 는 학교 하나씩 저장하고(여러 곳을 한 번에는 [여러 과학고 한 번에 고치기] — sciset_all.ts), 그 사이 다른 사람이 저장했으면 막는다(52번 4-8 S-10).
//      항목명을 바꾸거나 뺀 문항이 있으면 저장 전에 알린다(학생이 쓴 글은 항목명으로 이어지므로).
//   ② 문자 추가 안내(원본 설정 탭 1의 '문자 추가 안내' + [설정 저장]): 배포용 문자 가운데 들어가는 글(1000자). 미리 보기는 가상 이름·주소로.
//   저장 표시: 설정 화면 머리의 공용 saveState 하나를 settings.ts 와 같이 쓴다(SV). 문자 안내는 읽은 시각(base_at)을 보내 그새 다른 선생님이 저장했으면(409) 덮어쓰지 않는다.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../shared/core/api";
import { refused, saveState, type SaveSt } from "../../shared/ui/save_state";
import { type DialogHandle, guardLeave } from "../../shared/ui/dialog";
import { saveWait } from "../../shared/ui/leave_wait";
import { ask, dtcell, errMsg, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import { MORE, moreNote, typedMore } from "../../shared/ui/typed_more";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { href } from "../../shared/core/route";
import { lostKeys, sendKeys } from "../../shared/core/resend";
import { smsText } from "./sciwords";
import { grow } from "../../shared/ui/textbox";
import { bodyOf, type Edit, editOf, formOf, goneOf, limitHit, type Resp, type School } from "./sciset_form";
import { openAll } from "./sciset_all";
import { admWide, wideNote } from "./wide";
import { cameBack, newSeen } from "../../shell/fresh";
import { behind } from "../../shared/ui/behind";


/** 작업공간 B(외고·국제고, 7단계)는 학교 낱말이 '학교', 문자 머리말 칸(sms_head)이 더 있다 */
const K = () => (Q.ws === "yonsei" ? "학교" : "과학고");
/** 문항이 없는 선생님 화면(자소서 쓰기·뷰어)의 안내(#215 검수 2 — 다른 빈 자리와 같은 방식): 자소서 설정을 열 수 있으면(입시 관리 권한) 그 화면 링크, 아니면 권한 있는 분께.
 *  카드 이름은 이 파일이 그리는 카드 제목 그대로(작업공간마다 다름) */
export function qSetupGo(app: App): TemplateResult {
  const card = `${app.ws === "yonsei" ? "학교" : "과학고"}별 자소서 문항 및 글자 수`;
  return can(app, "admission", "admin")
    ? html`<a href=${href(app.ws, "essay", "settings")}>자소서 설정</a>의 '${card}'에서 넣으면 씁니다.`
    : html`자소서 설정 권한이 있는 분이 '${card}'에 넣으면 씁니다.`;
}
const Q = { ws: "", head: "", data: null as Resp | null, err: "", loading: false, seq: 0, year: "all", edit: null as Edit | null, busy: false, more: false, msg: "", notice: "", nBusy: false, nMsg: "", nBad: false };
// 고친 학생에게 보낼 문자 글(앞글 포함)을 두고 다른 화면 · 다른 작업공간 · 로그아웃 · 새로 고침: 공용 떠날 때 묻기. 보내는 중이면 답을 기다린다
const SW = saveWait();
const typing = (): boolean => !!Q.data && (Q.notice !== Q.data.sms_notice || Q.head !== (Q.data.sms_head ?? ""));
guardLeave({ dirty: typing, leaves: (old, now) => old.split("?")[0] !== now.split("?")[0],
  discard: () => { Q.notice = Q.data?.sms_notice ?? ""; Q.head = Q.data?.sms_head ?? ""; SW.drop(); }, saving: SW.now, msg: "저장하지 않은 학생에게 보낼 문자 글이 있습니다. 옮기면 고친 내용이 없어집니다." });
/** 설정 화면 저장 표시(머리 오른쪽 끝, 화면_기준 4-5): 마지막으로 누른 저장의 결과 */
export const SV = { st: "" as SaveSt, msg: "" };
export const setSaveState = () => saveState(SV.st, { detail: SV.msg });
export const svSet = (st: SaveSt, msg = "") => { SV.st = st; SV.msg = msg; };
/** 서버가 거절한 저장인지(권한 403 · 다른 사람이 먼저 고침 409) — 이때는 화면 값을 서버 값으로 되돌린다 */
export const rejected = (e: unknown) => e instanceof ApiError && (e.status === 403 || e.status === 409);

/** list = 학교 목록만 새로(문자 안내 칸에 쓰던 글은 그대로). 늦게 온 답은 버린다(settings.ts load 와 같음) */
function load(app: App, list = false): Promise<void> {
  if (Q.ws !== app.ws) { Q.data = null; return Promise.resolve(); } // 저장을 기다리는 사이 작업공간을 바꿈: 지금 부르면 새 작업공간 것이 온다. 돌아오면 새로 부른다
  return coming = loadIn(app, list);
}
/** 지금 오는 중인 목록(Q.loading 이 켜져 있는 동안) */
let coming: Promise<void> = Promise.resolve();
async function loadIn(app: App, list: boolean): Promise<void> {
  const my = ++Q.seq;
  Q.loading = true;
  try {
    const d = await api<Resp>("admSciSettings");
    if (my !== Q.seq) return;
    const keep = list && typing(); // 쓰던 글이 없으면 다른 분이 고친 문자 글도 함께 — 앞 글을 남기면 쓰지 않은 글을 두고 '저장하지 않은 글이 있다'고 물었다
    Q.data = d; Q.err = "";
    if (!keep) { Q.notice = d.sms_notice; Q.head = d.sms_head ?? ""; }
  } catch (e) { if (my !== Q.seq) return; Q.err = errMsg(e); }
  Q.loading = false; app.redraw();
}
const SEEN = newSeen();
/** 다른 화면(다른 설정 포함)에 갔다가 돌아옴: 보이던 것은 둔 채 뒤에서 새로(그사이 다른 분이 고친 문항 · 문자 글). 쓰던 문자 글이 있으면 쓰지 않는다 */
async function again(app: App): Promise<void> {
  const seq = Q.seq, ws = Q.ws, was = Q.data;
  const d = await behind(() => api<Resp>("admSciSettings", { ws }), () => Q.seq === seq && Q.ws === ws && Q.data === was && !typing() && !Q.nBusy && !Q.busy);
  if (d) { Q.data = d; Q.notice = d.sms_notice; Q.head = d.sms_head ?? ""; app.redraw(); }
}
/** 6-5 설정 화면이 부른다(관리만) */
//   항목 117 PR 3: 설정을 일마다 나눠 ① 은 '자소서 설정', ② 는 '지원·합격 설정'에 붙는다(which).
export function sciSetCards(app: App, which: "essay" | "sms"): TemplateResult {
  if (Q.ws !== app.ws) { Object.assign(Q, { ws: app.ws, data: null, err: "", edit: null, loading: false }); Q.seq++; }
  const back = cameBack(SEEN, which);
  if (back && !Q.data) Q.err = "";
  if (!Q.data && !Q.loading && !Q.err) void load(app);
  else if (back && Q.data && !Q.loading) void again(app);
  if (Q.err) return failHere(Q.err, () => { Q.err = ""; app.redraw(); });
  if (!Q.data) return html`<div class="loading">불러오는 중…</div>`;
  return which === "essay" ? essayCard(app) : smsCard(app);
}

function essayCard(app: App): TemplateResult {
  const all = Q.data!.schools, wide = admWide(app);
  const years = [...new Set([...all.map((s) => s.school_year), Number(Q.year) || null].filter((y): y is number => y != null))].sort((a, b) => b - a);
  const shown = (L: School[]) => L.filter((s) => Q.year === "all" || (Q.year === "base" ? s.school_year == null : String(s.school_year) === Q.year)), list = shown(all);
  const tab = (v: string, l: string) => html`<button role="tab" aria-selected=${Q.year === v ? "true" : "false"} class=${Q.year === v ? "on" : ""} @click=${() => { Q.year = v; app.redraw(); }}>${l}</button>`;
  return html`<div class="card" aria-label=${`${K()}별 자소서 문항 및 글자 수`}><div class="ch"><h3>${K()}별 자소서 문항 및 글자 수</h3></div><div class="cb">
    <p class="note" style="margin:0 0 8px">적용 학년도가 비면 모든 학년도에 쓰는 기본 문항입니다.</p>
    <div class="kindbar" style="margin:0 0 8px"><div class="seg" role="tablist" aria-label="적용 학년도 거르기">${tab("all", "전체")}${tab("base", "기본(모든 학년도)")}${years.map((y) => tab(String(y), `${y}학년도`))}</div></div>
    <div class="tbox"><table class=${wide ? "t many" : "t"}><thead><tr><th>${K()}명</th><th>적용 학년도</th><th>띄어쓰기</th><th>문항</th><th>고친 때</th><th>고친 사람</th>${wide ? html`<th>고치기</th><th>삭제</th>` : nothing}</tr></thead>
      <tbody>${list.length ? list.map((s) => html`<tr><td><b>${s.school_name}</b></td><td>${s.school_year ?? "기본"}</td><td>${s.include_spaces ? "포함" : "제외"}</td>
        <td>${s.questions.length}개</td><td>${dtcell(s.updated_at)}</td><td>${s.by_name || "-"}</td>
        ${wide ? html`<td><button class="btn sm" aria-label=${`${s.school_name} ${s.school_year ?? "기본"} 고치기`} ?disabled=${Q.busy} @click=${() => fresh(app, () => { const now = Q.data!.schools.find((x) => x.id === s.id); if (now) openEdit(app, now); else toast("그사이 다른 분이 이 문항 설정을 삭제했습니다.", "bad"); })}>고치기</button></td>
          <td><button class="btn sm bad" aria-label=${`${s.school_name} ${s.school_year ?? "기본"} 삭제`} ?disabled=${Q.busy} @click=${() => remove(app, s)}>삭제</button></td>` : nothing}</tr>`)
        : html`<tr><td colspan=${wide ? 8 : 6} class="empty">문항을 정한 학교가 없습니다.</td></tr>`}</tbody></table></div>
    ${wide ? html`<div style="margin-top:8px"><button class="btn" ?disabled=${Q.busy} @click=${() => openEdit(app, null)}>+ ${K()} 추가</button>
      <button class="btn" ?disabled=${Q.busy || !list.length} @click=${() => fresh(app, () => { const L = shown(Q.data!.schools); if (L.length) openAll(app, L, K(), { now: () => Q.data, load: () => load(app, true), set: svSet, saved }); })}>여러 ${K()} 한 번에 고치기</button></div>` : wideNote("자소서 문항")}
  </div></div>`;
}
/** 열린 고치기 창(하나) — 창 안의 줄 더하기·빼기는 창과 화면을 같이 다시 그린다 */
let dh: DialogHandle | null = null;
/** 새로 추가하는 창의 다시 보내기 열쇠(창을 열 때마다 새로): 답을 잃고 학교 이름을 고쳐 다시 저장해도 학교가 둘이 되지 않게 */
let keys = lostKeys(sendKeys());
const rd = (app: App) => { dh?.redraw(); app.redraw(); };
/** 저장한 바로 뒤에는 목록이 새로 오는 중이라 줄이 아직 앞 글이다: 다 받은 뒤에 연다(그사이 화면을 옮겼거나 못 받았거나 다른 창을 열었으면 열지 않음) */
async function fresh(app: App, open: () => void): Promise<void> {
  const at = location.hash, late = Q.loading;
  while (Q.loading) await coming;
  if (location.hash === at && Q.ws === app.ws && Q.data && !Q.err && !(late && document.querySelector("dialog[open]"))) open();
}
function openEdit(app: App, s: School | null): void {
  Q.msg = ""; Q.more = false; keys = lostKeys(sendKeys());
  Q.edit = s ? editOf(s) : { id: null, ver: 0, name: "", year: "", spaces: true, old: [], qs: [{ label: "", content: "", limit: "", details: [] }] };
  // 고친 것 = 연 때의 값과 다름(칸 글뿐 아니라 문항·소문항 더하기·빼기까지). 저장 중 닫기는 '저장은 끝까지 됩니다'
  const snap = JSON.stringify(Q.edit);
  dh = openDialog("자소서 문항 고치기", () => editor(app), { size: "l", dirty: () => !!Q.edit && JSON.stringify(Q.edit) !== snap, leave: savingLeave(() => Q.busy),
    onClose: () => { dh = null; Q.edit = null; Q.msg = ""; app.redraw(); } });
}
function editor(app: App): TemplateResult {
  const e = Q.edit;
  if (!e) return html`<div class="db"></div>`;
  return html`<div class="db" style="display:grid;grid-template-columns:minmax(0,1fr);gap:8px;align-content:start">
    <b>${e.id ? `${e.name} 문항 고치기` : `새로운 ${K()}`}</b>
    ${formOf(e, K(), () => rd(app))}
    ${Q.msg ? html`<div class="note" role="alert" style="color:var(--bad)">${Q.msg}</div>` : nothing}${moreNote(Q.more)}
  </div>
  <div class="df"><div class="sp"></div><button class="btn" ?disabled=${Q.busy} @click=${() => dh?.cancel()}>닫기</button>
    <button class="btn pri" ?disabled=${Q.busy} @click=${() => save(app)}>자소서 문항 저장</button></div>`;
}
/** 내가 저장해 받은 판 번호: 목록이 새로 오기 전에 바로 [삭제]해도, 내가 고친 것을 '다른 분이 먼저 고쳤습니다'로 막지 않게. [고치기]에는 쓰지 않는다(그 줄의 글은 아직 앞 것이라 방금 고친 것을 덮음 — 새 목록을 기다려 엶) */
const myVer = new Map<number, number>();
const saved = (L: { id: number; ver: number }[]) => { for (const x of L) myVer.set(x.id, x.ver); };
async function save(app: App): Promise<void> {
  const e = Q.edit;
  if (!e) return;
  const labels = e.qs.map((q) => q.label.trim().replace(/\s+/g, " "));
  const gone = goneOf(e);
  if (gone.length && !await ask("문항 이름 확인", `문항 이름이 바뀌거나 빠진 문항이 있습니다: ${gone.join(", ")}\n학생이 이미 쓴 자소서는 바뀌기 전 문항 이름에 남고('설정에서 없어진 문항'으로 보임), 새 문항 이름에는 이어지지 않습니다. 저장할까요?`, "저장")) return;
  const hit = limitHit(e, Q.data);
  if (hit && !await ask("글자 수 바꾸기", `${hit}\n이미 쓴 글은 그대로이고, 쓴 글자 수 · 넘음 표시 · AI 의견 받기 기준이 새 글자 수로 바뀝니다. 저장할까요?`, "저장")) return;
  const more = typedMore(() => [e.name, e.year, e.spaces, e.qs]);
  Q.busy = true; Q.msg = ""; Q.more = false; svSet("saving"); rd(app);
  const k = keys, b = { ...(e.id ? { id: e.id, ver: e.ver } : {}), ...bodyOf(e) };
  try {
    const r = await api<{ id: number; ver: number }>("admEssaySchoolSave", e.id ? b : { ...b, ...k.of(b) });
    if (!e.id) k.done(b);
    saved([r]);
    Q.busy = false; toast("자소서 문항을 저장했습니다.", "ok"); svSet("saved", "자소서 문항을 저장했습니다.");
    // 저장하는 동안 더 쓴 글이 있으면 창을 닫지 않는다: 새 판 번호로 이어 저장
    if (Q.edit === e && more()) { Object.assign(e, { id: r.id, ver: r.ver, old: labels }); Q.more = true; svSet(""); rd(app); } else dh?.close(); // 바쁨을 끈 뒤 닫기
    await load(app, true);
  } catch (err) { if (!e.id) k.lost(b, refused(err)); Q.msg = errMsg(err); svSet("failed", Q.msg); if (moved(err)) await load(app); }
  Q.busy = false; rd(app);
}
/** 다른 분이 먼저 고쳤거나(409) 지운(404) 설정 — 목록을 새로 받는다(전에는 옛 판이 남아 새로 고칠 때까지 고치기 · 삭제가 계속 거절됐다, 저장 걷기 12-24) */
const moved = (e: unknown): boolean => { const st = (e as { status?: number }).status; return st === 409 || st === 404; };
async function remove(app: App, s: School): Promise<void> {
  if (!await ask("문항 삭제", `${s.school_name} ${s.school_year ?? "기본"} 문항 설정을 삭제할까요? 학생이 이미 쓴 자소서 글은 삭제되지 않습니다.`, "삭제")) return;
  Q.busy = true; app.redraw();
  try { await api("admEssaySchoolDelete", { id: s.id, ver: Math.max(s.ver, myVer.get(s.id) ?? 0) }); toast("삭제했습니다.", "ok"); if (Q.edit?.id === s.id) dh?.close(); await load(app); } catch (err) { toast(errMsg(err), "bad"); if (moved(err)) await load(app); }
  Q.busy = false; app.redraw();
}

function smsCard(app: App): TemplateResult {
  const max = Q.data!.sms_max, wide = admWide(app);
  return html`<div class="card" aria-label="학생에게 보낼 문자 글"><div class="ch"><h3>학생에게 보낼 문자 글</h3></div><div class="cb" style="display:grid;gap:8px">
    <p class="note" style="margin:0">지원·합격 › 지원 결과 목록의 [문자] 단추로 복사하는 문자 가운데에 들어가는 글입니다. 비우면 그 줄은 빠집니다.</p>
    ${Q.data!.sms_head_max !== undefined ? html`<label class="fld"><span>문자 첫 줄(맨 위 [ ] 안 글자, 비우면 머리말 줄 없음)</span>
      <input aria-label="문자 첫 줄" data-max=${Q.data!.sms_head_max} ?disabled=${!wide} .value=${live(Q.head)} @input=${(e: Event) => { Q.head = (e.target as HTMLInputElement).value; app.redraw(); }}></label>` : nothing}
    <textarea ${grow()} class="adm-ta" aria-label="학생에게 보낼 문자 글" style="min-height:calc(var(--fs-m) * 1.5 * 4 + var(--sp-dense) * 2 + 2px)" data-max=${max} ?readonly=${!wide} .value=${live(Q.notice)} @input=${(e: Event) => { Q.notice = (e.target as HTMLTextAreaElement).value; app.redraw(); }}></textarea>
    <div class="note">${Q.notice.length} / ${max}자</div>
    <details><summary class="note">문자 미리 보기(가상 이름·주소)</summary><pre style="white-space:pre-wrap;font:inherit;margin:6px 0 0">${smsText("센터", "학생", "https://…?student=…", Q.notice, Q.data!.sms_head_max !== undefined ? { head: Q.head } : undefined, app.me.workspaces.find((w) => w.id === app.ws)?.name ?? "")}</pre></details>
    ${Q.nMsg ? html`<div class=${Q.nBad || Q.nMsg === MORE ? "callout al-in" : "note"} role=${Q.nBad ? "alert" : "status"}>${Q.nMsg}</div>` : nothing}
    ${wide ? html`<div><button class="btn pri" ?disabled=${Q.nBusy} @click=${() => saveNotice(app)}>저장</button></div>` : wideNote("학생에게 보낼 문자 글")}
  </div></div>`;
}
/** 문자 안내 저장(SV5): 읽은 시각(base_at, 아직 저장한 적 없으면 빈 글자)을 보낸다. 거절(403·409)되면 서버 글을 다시 읽어 칸을 되돌리고 알린다 */
async function saveNotice(app: App): Promise<void> {
  const more = typedMore(() => [Q.notice, Q.head]), head = Q.head, ws = Q.ws;
  /** 답을 기다리는 사이 다른 작업공간의 이 설정을 열었다 — 그쪽 칸을 건드리지 않는다(돌아오면 새로 받음) */
  const other = (): boolean => { if (Q.ws === ws) return false; Q.nBusy = false; svSet(""); app.redraw(); return true; };
  Q.nBusy = true; Q.nMsg = ""; Q.nBad = false; svSet("saving"); app.redraw();
  const done = SW.start(), wait = SW.now();
  try {
    const r = await api<{ notice: string; head?: string; updated_at: string }>("admSmsNoticeSave", { notice: Q.notice, base_at: Q.data!.updated_at ?? "", ...(Q.data!.sms_head_max !== undefined ? { head: Q.head } : {}) });
    if (other()) { done(true); return; }
    // 저장하는 동안 더 쓴 글은 칸에 그대로 둔다. [그래도 옮기기]로 떠났으면 칸에는 버리고 남은 앞 글이 있다 — 돌아와 새로 쓴 것이 있을 때만(틀438)
    const kept = SW.now() === wait ? more() : typing();
    if (!kept) { Q.notice = r.notice; Q.head = r.head ?? head; } // 첫 줄도 — 떠났으면 옛 첫 줄로 되돌아가 있다
    Q.data!.sms_notice = r.notice; if (Q.data!.sms_head_max !== undefined) Q.data!.sms_head = r.head ?? head; Q.data!.updated_at = r.updated_at; Q.nMsg = kept ? MORE : "저장했습니다."; svSet(kept ? "" : "saved", "학생에게 보낼 문자 글을 저장했습니다."); done(true);
  } catch (e) {
    done(false); if (other()) return;
    svSet("failed", errMsg(e)); Q.nBad = true;
    if (rejected(e)) {
      Q.notice = Q.data!.sms_notice; Q.head = Q.data!.sms_head ?? ""; // 먼저 마지막으로 받은 서버 글로(다시 읽기도 막혀도 거절된 글이 칸에 남지 않게)
      if ((e as ApiError).status === 409) await load(app); // 권한이 빠진(403) 때는 다시 읽어도 막히므로 되돌리기만
      Q.nMsg = (e as ApiError).status === 409 ? "다른 분이 학생에게 보낼 문자 글을 먼저 고쳤습니다. 덮어쓰지 않고 최신 글을 다시 불러왔습니다. 확인한 뒤 다시 저장하세요." : errMsg(e);
    } else Q.nMsg = errMsg(e);
  }
  Q.nBusy = false; app.redraw();
}
