// 입시 › 공통면접질문 — 작업공간 B(외고·국제고). 7단계 PR 7-B(54번 E-11·E-15, 원본 옛 외고 사이트 interview_common_questions).
//   ① 입시 설정 › [공통면접질문] 탭(관리 편집): 입시 학년도 × 학교('전체' = 모든 학교 공통) 질문 목록(질문 2,000자, 100개까지) · 학교마다 '전체 공통 질문 빼기'.
//      [저장] = 그 학교 목록을 통째로 한 번에(서버 트랜잭션 — 하나라도 틀리면 하나도 안 바뀜). 그사이 남이 고쳤으면 409(덮어쓰지 않음).
//   ② 보기 창(입력 권한 이상, 입시 각 목록 머리의 [공통면접질문]): 처음은 '전체'(모든 학교 공통) 목록, 학교를 고르면 그 학교 학생이 받는 목록(학교 질문 + 빼지 않았으면 '전체' 질문).
//   학생 링크 화면에는 없다(원본과 같음).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../shared/core/api";
import { ask, errMsg, openDialog, toast } from "../../shared/ui/ui";
import { guardLeave } from "../../shared/ui/dialog";
import { saveWait } from "../../shared/ui/leave_wait";
import { failHandled, failHere } from "../../shared/ui/net";
import { saidAs } from "../../shared/ui/net_lost";
import { grow } from "../../shared/ui/textbox";
import { admYearSel } from "../../shared/ui/admyear";
import type { App } from "../../shell/app";
import { L, loadList } from "./state";
import { admWide, wideNote } from "./wide";
import { nextAdmYear } from "../../shared/core/grade";
import { cameBack, newSeen } from "../../shell/fresh";
import { behind } from "../../shared/ui/behind";

interface Group { school_name: string; questions: string[]; exclude_common: boolean; sig: string }
interface Resp { school_year: number; groups: Group[]; for_school: { school_name: string; questions: { school_name: string; question: string }[] } | null; max: number; chars: number }
export const ALL = "전체";
const defYear = () => String(L.data?.years[0]?.school_year ?? nextAdmYear());

// ── ① 설정 탭(관리) ──────────────────────────────────────────────────────────
const C = { ws: "", year: "", school: ALL, /** 고른 학교가 목록에 있던 학년도 */ seen: "", data: null as Resp | null, err: "", qs: [] as string[], ex: false, dirty: false, busy: false, msg: "", bad: false, /** 저장하는 동안 더 고친 것이 남음 */ more: false, /** 다른 분이 먼저 고쳐 막힘 — 알림 줄에 [다시 불러오기] */ stale: false };
const pick = (s: string) => { const g = C.data?.groups.find((x) => x.school_name === s); C.school = s; if (g) C.seen = C.year; C.qs = [...(g?.questions ?? [])]; C.ex = g?.exclude_common ?? false; C.dirty = false; };
const clearMsg = () => { C.msg = ""; C.bad = C.more = C.stale = false; }; // 앞 학교 · 앞 학년도의 알림은 옮기면 내린다
// 고친 질문을 두고 다른 화면 · 다른 작업공간 · 로그아웃 · 새로 고침: 공용 떠날 때 묻기(dialog.ts guardLeave). 보내는 중이면 답을 기다린다
const SW = saveWait();
guardLeave({ dirty: () => C.dirty, leaves: (old, now) => old.split("?")[0] !== now.split("?")[0], discard: () => { pick(C.school); clearMsg(); SW.drop(); }, saving: SW.now,
  msg: "저장하지 않은 공통면접질문이 있습니다. 옮기면 고친 내용이 없어집니다." });
/** 학년도를 빨리 바꾸면 늦게 온 앞 학년도 응답은 버린다(받을 때 잡은 학년도와 지금 학년도 대조 — 누름 점검 항목 117 같은 꼴: 앞 학년도 질문이 지금 학년도 칸에 보였음).
 *  고친 것(저장하는 동안 또는 이 목록을 기다리는 사이 — 할 일 목록 163번)이 있으면 칸은 그대로 두고, 그 학교의 바탕(질문 · 판 sig)도 내가 본 것으로 둔다:
 *  그사이 다른 분이 저장했으면 다음 [저장]이 막혀 알린다(모르고 덮지 않게) */
async function load(app: App): Promise<void> {
  const y = C.year, ws = C.ws;
  try {
    const d = await api<Resp>("admCiqGet", { ws, school_year: Number(y) });
    if (C.year !== y || C.ws !== ws) return;
    const mine = C.dirty && !!C.data, base = mine ? C.data!.groups.find((x) => x.school_name === C.school) : undefined; // C.data 가 비었으면 학년도를 막 바꾼 것 — 앞 학년도의 글을 새 학년도에 두지 않는다
    C.data = base ? { ...d, groups: d.groups.map((x) => x.school_name === C.school ? base : x) } : d; C.err = ""; if (!mine) pick(C.school);
  } catch (e) { if (C.year !== y || C.ws !== ws) return; C.err = errMsg(e); }
  app.redraw();
}
const SEEN = newSeen();
/** 다른 화면에 갔다가 돌아옴: 보이던 질문은 둔 채 뒤에서 새로(그사이 다른 분이 고친 질문). 그사이 글을 치기 시작했거나 저장했으면 쓰지 않는다 */
async function again(app: App): Promise<void> {
  const was = C.data, ws = C.ws, year = C.year;
  const d = await behind(() => api<Resp>("admCiqGet", { ws, school_year: Number(year) }), () => C.data === was && C.ws === ws && C.year === year && !C.dirty && !C.busy);
  if (d) { C.data = d; pick(C.school); app.redraw(); }
}
export function ciqSettingsTab(app: App): TemplateResult {
  // 처음 학년도는 입시 명단에서 정한다 — 명단이 오기 전에 정하면 '다음 학년도'가 골라져, 저장해 둔 질문이 0개로 보였다(틀135). 한 번 정한 뒤에는 명단을 다시 받아도 그대로
  if (C.ws !== app.ws && !L.data) return L.err ? failHere(L.err, () => { L.err = ""; void loadList(app); app.redraw(); }) : html`<div class="loading">불러오는 중…</div>`;
  const back = cameBack(SEEN);
  if (C.ws !== app.ws) { clearMsg(); Object.assign(C, { ws: app.ws, year: defYear(), data: null, err: "", school: ALL }); void load(app); }
  else if (back && C.data && !C.dirty && !C.busy) void again(app);
  if (C.err) return failHere(C.err, () => { C.err = ""; void load(app); });
  if (!C.data) return html`<div class="loading">불러오는 중…</div>`;
  const guard = async () => !C.dirty || await ask("다른 목록 열기", "저장하지 않은 질문이 있습니다. 다른 목록을 열면 고친 내용은 사라집니다. 계속할까요?");
  const years = [...new Set([...(L.data?.years ?? []).map((y) => String(y.school_year)), C.year])].sort().reverse();
  const set = () => { C.dirty = true; app.redraw(); }, wide = admWide(app), gone = !C.data.groups.some((g) => g.school_name === C.school), busy = gone || C.busy && C.stale; // gone = 보던 학교를 다른 분이 삭제함: '모든 학교 질문'으로 넘어가면 그 학교에 쓰려던 질문이 모든 학교에 들어가므로 머물러 알린다(할 일 목록 143번) · busy = 다시 불러오는 중(그사이 친 글이 새 내용에 덮이지 않게 막음) · wide = 고칠 수 있음(센터 제한 관리는 보기만 — 서버 admWideOnly)
  return html`<div class="card" aria-label="공통면접질문"><div class="ch"><h3>공통면접질문</h3></div><div class="cb" style="display:grid;gap:10px">
    <p class="note" style="margin:0">'모든 학교 질문'에 넣은 질문은 모든 학교 학생이 받습니다(학교마다 빼기 가능) · 학생 화면에는 보이지 않습니다.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <select class="sel" style="width:auto" aria-label="공통면접질문 학년도" ?disabled=${busy && !gone} .value=${live(C.year)} @change=${async (e: Event) => {
        const y = (e.target as HTMLSelectElement).value; if (!await guard()) { app.redraw(); return; } C.year = y; C.data = null; C.dirty = false; clearMsg(); void load(app); app.redraw(); }}>
        ${years.map((y) => html`<option value=${y} ?selected=${y === C.year}>${y}학년도 입시</option>`)}</select>
      <select class="sel" style="width:auto" aria-label="공통면접질문 학교" ?disabled=${busy && !gone} .value=${live(C.school)} @change=${async (e: Event) => {
        const s = (e.target as HTMLSelectElement).value; if (!await guard()) { app.redraw(); return; } pick(s); clearMsg(); app.redraw(); }}>
        ${C.data.groups.map((g) => html`<option value=${g.school_name} ?selected=${g.school_name === C.school}>${g.school_name === ALL ? "모든 학교 질문" : g.school_name} · ${g.questions.length}개</option>`)}
        ${gone ? html`<option value=${C.school} selected>${C.school}</option>` : nothing}</select>
      ${C.school !== ALL ? html`<label class="chk"><input type="checkbox" ?disabled=${!wide || busy} .checked=${C.ex} @change=${(e: Event) => { C.ex = (e.target as HTMLInputElement).checked; set(); }}>이 학교는 '모든 학교 질문' 빼기</label>` : nothing}</div>
    ${gone ? html`<div class="callout al-in" role="alert" data-testid="ciq-gone">${C.seen === C.year ? `보던 학교(${C.school})가 삭제되었거나 꺼졌습니다.` : `${C.year}학년도 입시 목록에는 보던 학교(${C.school})가 없습니다.`} 다시 골라 주세요.</div>` : C.qs.length ? C.qs.map((q, i) => html`<div style="display:flex;gap:6px;align-items:flex-start">
      <span class="note" style="min-width:28px;padding-top:8px">${i + 1}.</span>
      <textarea ${grow()} class="adm-ta" style="flex:1;min-width:0" aria-label=${`${i + 1}번째 질문`} data-max=${C.data!.chars} ?readonly=${!wide || busy} .value=${live(q)} @input=${(e: Event) => { C.qs[i] = (e.target as HTMLTextAreaElement).value; set(); }}></textarea>
      ${wide ? html`<button class="btn sm bad" ?disabled=${busy} aria-label=${`${i + 1}번째 질문 삭제`} @click=${() => { C.qs.splice(i, 1); set(); }}>삭제</button>` : nothing}</div>`)
      : html`<div class="empty">${C.school === ALL ? "모든 학교" : C.school} 질문이 없습니다. 아래 [+ 1문항]으로 추가하세요.</div>`}
    ${wide ? html`<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <button class="btn" ?disabled=${busy || C.qs.length >= C.data.max} @click=${() => { C.qs.push(""); set(); }}>+ 1문항</button>
      <button class="btn pri" ?disabled=${C.busy || !C.dirty} @click=${() => save(app)}>${C.busy && !busy ? "저장 중…" : "저장"}</button>
      ${C.dirty ? html`<span class="note">저장하지 않은 고친 내용이 있습니다.</span>` : nothing}</div>` : wideNote("공통면접질문")}
    ${C.msg ? html`<div class=${C.bad || C.more ? "callout al-in" : "note"} role=${C.bad ? "alert" : "status"} data-testid="ciq-msg">${C.msg}${C.stale ? html`<div style="margin-top:8px"><button class="btn" ?disabled=${C.busy} @click=${() => reload(app)}>다시 불러오기</button></div>` : nothing}</div>` : nothing}
  </div></div>`;
}
async function save(app: App): Promise<void> {
  const to = { ws: C.ws, year: C.year, school: C.school }; // 누른 때의 작업공간 · 학년도 · 학교
  const g = C.data!.groups.find((x) => x.school_name === C.school);
  const qs = C.qs.map((q) => q.trim()).filter(Boolean);
  // 빠진 질문은 저장하면 삭제된다 — 수와 함께 묻고, 지운 글은 관리 › 바뀐 내역에 남긴다(지우기 훑기 12-23)
  const gone = (g?.questions ?? []).filter((q) => !qs.includes(q)).length;
  if (gone && !await ask("질문 삭제", `저장하면 이 학교 공통면접질문 ${gone}개가 삭제됩니다(고친 질문은 고치기 전 글이 삭제됨). 삭제한 질문 글은 관리 › 바뀐 내역에 남습니다. 저장할까요?`, "저장")) return;
  const here = () => `${C.ws}|${C.year}|${C.school}`, at = `${to.ws}|${to.year}|${to.school}`, now = () => JSON.stringify([C.qs, C.ex]), sent = now();
  if (here() !== at) return; // 묻는 사이 옮김
  C.busy = true; clearMsg(); app.redraw();
  const done = SW.start(), wait = SW.now(), left = () => SW.now() !== wait; // left = 답을 기다리지 않고 [그래도 옮기기]로 떠남 — 고친 것은 그때 버렸다(done 을 부르기 전에 봄)
  try {
    const r = await api<Group>("admCiqSave", { ws: to.ws, school_year: Number(to.year), school_name: to.school, questions: qs, exclude_common: C.ex, sig: g?.sig ?? "|0" });
    // 저장하는 동안 더 고친 질문을 새로 받은 글로 덮지 않는다(그사이 다른 학교로 옮겼으면 그 학교에서 고친 것)
    //   떠났으면 칸에는 버리고 남은 앞 글이 있다 — '더 고친 것'이 아니다(틀438). 돌아와 새로 고친 것이 있을 때만 남긴다
    const more = at === here() && !left() ? now() !== sent : C.dirty;
    C.msg = more ? "저장했습니다. 저장하는 동안 더 고친 내용은 아직 저장 전입니다." : "저장했습니다."; C.bad = false; C.more = more; toast(more ? C.msg : "공통면접질문을 저장했습니다.", more ? "warn" : "ok"); C.dirty = more; done(true);
    if (at === here() && C.data) C.data = { ...C.data, groups: C.data.groups.map((x) => x.school_name === to.school ? { school_name: to.school, questions: r.questions, exclude_common: r.exclude_common, sig: r.sig } : x) }; // 저장된 것이 새 바탕
    await load(app);
  } catch (e) {
    const gone = left() && !C.dirty;
    done(false); C.bad = true; C.stale = e instanceof ApiError && e.status === 409;
    if (C.stale) failHandled("admCiqSave"); // 까닭과 [다시 불러오기]를 이 화면이 보여 준다 — 위 붉은 줄에 또 적으면 다시 불러온 뒤에도 남는다
    C.msg = C.stale ? `다른 분이 ${to.school === ALL ? "모든 학교 질문" : `${to.school} 질문`}을 먼저 고쳤습니다. 덮어쓰지 않았습니다. 고친 내용을 따로 적어 두고 [다시 불러오기]를 누른 뒤 다시 고쳐 주세요.` : errMsg(e);
    // 떠난 뒤 거절됨: 카드의 알림은 안 보이고 고친 글도 없다 — 지금 화면에서 알리고 다른 분의 글을 받아 둔다
    if (gone && C.stale) { toast(saidAs(`다른 분이 ${to.year}학년도 입시 공통면접질문(${to.school === ALL ? "모든 학교" : to.school})을 먼저 고쳐 저장되지 않았습니다. 고친 것은 남아 있지 않으니 다시 고쳐 주세요.`, { why: errMsg(e) }), "bad", { away: true }); clearMsg(); await load(app); }
  }
  C.busy = false; app.redraw(); showMsg();
}
/** 알림 줄은 질문들 아래라 화면 밖일 수 있다 — 보이는 데까지 내린다 */
const showMsg = () => requestAnimationFrame(() => document.querySelector("[data-testid=ciq-msg]")?.scrollIntoView({ block: "nearest" }));
/** 다른 분이 먼저 고쳐 저장이 막혔을 때의 [다시 불러오기](공통과제와 같음): 고친 글이 사라지므로 먼저 묻고, 받지 못하면 까닭을 그 자리에 적고 고친 글을 그대로 둔다 */
async function reload(app: App): Promise<void> {
  if (C.dirty && !await ask("다시 불러오기", "먼저 저장된 공통면접질문을 불러옵니다. 이 화면에서 고친 내용(저장 안 됨)은 사라집니다. 불러올까요?", "불러오기")) return;
  const ws = C.ws, year = C.year;
  C.busy = true; app.redraw();
  try {
    const d = await api<Resp>("admCiqGet", { ws, school_year: Number(year) });
    if (C.ws === ws && C.year === year) { C.data = d; pick(C.school); clearMsg(); }
  } catch (e) { C.msg = `${errMsg(e)} 고친 내용은 그대로 있습니다. [다시 불러오기]를 다시 눌러 주세요.`; }
  C.busy = false; app.redraw(); showMsg();
}

// ── ② 보기 창(입력 권한 이상) — 처음부터 '전체'(모든 학교 공통)를 골라 둔다(입시 둘러보기 117) ────────────────────────────────────────────────
/** edit = 관리 권한일 때만: 면접 설정 › [공통면접질문] 갈래로 가는 링크(주소 + 갈래를 고르는 일) */
export function ciqViewDialog(edit?: { href: string; go: () => void }): void {
  const v = { year: defYear(), school: ALL, data: null as Resp | null, err: "" };
  let redrawRef = () => {};
  let seq = 0; // 학년도·학교를 빨리 바꾸면 늦게 온 앞 응답은 버린다(설정 탭 load 와 같은 까닭)
  const get = async () => {
    const my = ++seq;
    try { const d = await api<Resp>("admCiqGet", { school_year: Number(v.year), ...(v.school ? { school_name: v.school } : {}) }); if (my !== seq) return; v.data = d; v.err = ""; }
    catch (e) { if (my !== seq) return; v.err = errMsg(e); }
    redrawRef();
  };
  openDialog("공통면접질문", (close, redraw) => {
    redrawRef = redraw;
    const list = v.data?.for_school?.questions ?? [];
    return html`<div class="db" style="display:grid;gap:10px;min-width:min(520px,82vw)">
      <div style="display:flex;gap:8px 16px;flex-wrap:wrap;align-items:center">
        <label style="display:inline-flex;gap:6px;align-items:center"><span>학년도</span>${admYearSel({ value: v.year, style: "width:auto", suffix: "학년도 입시", have: (L.data?.years ?? []).map((y) => y.school_year), onChange: (y) => { v.year = y; void get(); } })}</label>
        <label style="display:inline-flex;gap:6px;align-items:center"><span>지원학교</span><select class="sel" style="width:auto" aria-label="지원학교" .value=${v.school} @change=${(e: Event) => { v.school = (e.target as HTMLSelectElement).value; void get(); }}>
          <option value=${ALL} ?selected=${v.school === ALL}>모든 학교 질문</option>${(v.data?.groups ?? []).filter((g) => g.school_name !== ALL).map((g) => html`<option value=${g.school_name} ?selected=${g.school_name === v.school}>${g.school_name}</option>`)}</select></label></div>
      ${v.err ? failHere(v.err, () => { v.err = ""; redrawRef(); void get(); }) : !v.data ? html`<div class="loading">불러오는 중…</div>`
        : list.length ? html`<ol style="margin:0;padding-left:22px;line-height:1.7">${list.map((q) => html`<li style="white-space:pre-wrap">${q.question} ${q.school_name === ALL && v.school !== ALL ? html`<span class="chip">모든 학교 질문</span>` : nothing}</li>`)}</ol>`
        : html`<div class="empty">${v.school === ALL ? "모든 학교 공통 질문이 없습니다." : `${v.school} 공통면접질문이 없습니다.`}</div>`}</div>
      <div class="df">${edit ? html`<a class="btn" href=${edit.href} @click=${() => { edit.go(); close(); }}>공통 질문 고치기</a>` : nothing}<button class="btn" @click=${close}>닫기</button></div>`;
  }, { leave: null });
  void get();
}
