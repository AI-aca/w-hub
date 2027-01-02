// 입시 › 학생 목록의 '합격·링크' 보기(6-8) — 원본 과학고 사이트(eb11e38) 대시보드 칸:
//   학년도·센터·학생·현재 학교·지원학교·1차/2차/최종 합불·링크·문자·관리. 목록은 6-3 학생 목록 하나(view.ts)이고, 이 파일은 그 표의 칸과 [입시 정보] 창만 만든다.
//   학교 구분(W-HUB 더함, 원장님 12-08): [영재학교 | 과학고] 를 고르면 같은 자리의 지원학교·1차·2차·최종이 그 구분의 것으로 바뀐다(L.kind). 최종 칸 옆에 다른 구분의 최종(합·불)을 작게 보인다.
//     영재학교 최종 합격이면 과학고 쪽은 '영재학교 합격 — 과학고 지원 안 함'(고를 수 없음). 이미 있던 과학고 값은 지우지 않고 눈에 띄게(확인) 보인다.
//   합불: 고르면 바로 저장(원본과 같음). 1차 '불'이면 2차·최종은 '불'로 잠기고, 2차 '불'이면 최종이 잠긴다. 앞 단계를 바꾸면 뒤 단계가 따라 바뀐다(서버 passCascade). 영재학교도 같은 규칙.
//   링크·문자: 서버가 링크 값을 주면 화면이 주소(지금 사이트 주소?student=값, 52번 D-20 B안)와 원본 문구를 만들어 복사한다. 참고용 학생·끝낸 학생은 '-'(원본과 같음).
//   [입시 정보]: 지원학교·수학/과학 담당·참고용(입력 이상), 입시 학년도·입시 관리 끝내기/다시 관리·새 링크(관리). 이름·학교·센터·연락처는 [학생]에서 고친다(같은 정보를 두 곳에 두지 않음).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../shared/core/api";
import { href } from "../../shared/core/route";
import { ask, errMsg, leavingPage, openDialog, savingLeave, toast, ymd } from "../../shared/ui/ui";
import { moreNote, typedMore } from "../../shared/ui/typed_more";
import { type SaveSt, saveState } from "../../shared/ui/save_state";
import type { Col } from "../../shared/ui/table";
import { admYearSel } from "../../shared/ui/admyear";
import type { App } from "../../shell/app";
import { can, centersOf } from "../../shell/app";
import { studentEdit } from "../../shell/studentreg";
import { stuSlot } from "../../shell/stuslot";
import { awayWhy } from "./student";
import { L, label, loadList, regSaved, reloadAfter, type Row, sch, SHOWN, shownIn } from "./state";
import { refPick } from "../../shared/ui/ref_student";
import { refBlank } from "./work";
import { lastDay } from "../../shared/core/kst";
import { copyTurn } from "../../shared/core/copyturn";
import { essayLink, giftedOpen, giftedPassed, KIND_KO, kindKeys, kindOf, PASS_KEYS, PASS_KO, SCI_SKIPPED, type SciKind, smsText } from "./sciwords";
import { passWord } from "../../shared/ui/adm_school";
import { josa } from "../../shared/core/josa";
import { failHandled } from "../../shared/ui/net";
import { saidAs } from "../../shared/ui/net_lost";
import { leftPick, seenPick, seePick } from "../../shared/ui/pick_seen";

type PassKey = typeof PASS_KEYS[number];
const cn = (app: App, id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "";
const stop = (e: Event) => e.stopPropagation();
const PASS_CLS: Record<string, string> = { 합: "chip ok", 불: "chip bad" };
const shown = (v: string) => v || "대기";
/** 앞 단계가 '불'이라 잠긴 칸(원본: 1차 불 → 2차·최종, 2차 불 → 최종). 영재학교·과학고 각각 자기 단계 안에서만 */
const locked = (r: Row, k: PassKey) => {
  const [a, b, c] = kindKeys(kindOf(k));
  return ((k === b || k === c) && r[a] === "불") || (k === c && r[b] === "불");
};
/** 영재학교 최종 합격 → 과학고 지원 안 함(과학고 칸은 고를 수 없음) */
const skipped = (r: Row, k: PassKey) => kindOf(k) === "sci" && giftedPassed(r);
const other = (k: SciKind): SciKind => (k === "gifted" ? "sci" : "gifted");
/** 지금 고른 구분의 지원학교 */
export const schoolOf = (r: Row, k: SciKind = L.kind) => (k === "gifted" ? r.gifted_school : r.target_school);
/** 학교 구분 고르기(합격·링크) — 표 고르기 줄(infolist.ts infoBar) 안에 나란히. 영재학교가 먼저(시험이 먼저 — 떨어지면 과학고에 지원, 원장님 12-08). 지금 보는 구분 = 켜진 탭(따로 '지금 보는 것' 칩은 두지 않음 — 총괄 msg_4e09e65cf885 2) */
export function kindSeg(app: App): TemplateResult {
  return html`<span class="note">학교 구분</span><div class="seg" role="tablist" aria-label="학교 구분">${(["gifted", "sci"] as const).map((k) =>
    html`<button role="tab" aria-selected=${L.kind === k ? "true" : "false"} class=${L.kind === k ? "on" : ""}
      @click=${() => { L.kind = k; L.kindSet = true; L.school = ""; L.chip = ""; L.tbl.sort = ""; app.redraw(); }}>${KIND_KO[k]}</button>`)}</div>`;
}
/** 영재학교만 지원한 학생(원장님 12-22 12번): 영재학교 지원학교가 있고 과학고 지원학교가 없으며, 영재학교에 아직 떨어지지도 붙지도 않음.
 *  과학고 탭의 '지원학교 미정' 수에서 빼고 줄은 '영재학교만'으로 흐리게. 영재학교에서 떨어지면(1차·2차·최종 '불') 과학고를 정할 차례라 다시 미정 */
export const giftedOnly = (r: Row) => !!r.gifted_school?.trim() && !r.target_school?.trim() && !giftedPassed(r) && ![r.gifted_1st, r.gifted_2nd, r.gifted_final].includes("불");
/** 처음 연 탭(원장님 12-22 11번): 영재학교 지원학교가 있는 학생이 하나라도 있으면 영재학교, 없으면 과학고.
 *  한 번 정하면 그대로 — 보는 사이 지원학교를 넣어도 탭이 저절로 바뀌지 않게(사람이 고른 탭도 그대로) */
export function autoSciKind(rows: Row[]): void {
  if (L.kindSet) return;
  L.kind = rows.some((r) => r.gifted_school?.trim()) ? "gifted" : "sci";
  L.kindSet = true;
}
/** 학생 한 명으로 연 합격·링크(주소 ?s=, 작업공간 A — 찾기 시험 A35): 그 학생이 아직 넣을 것이 있는 학교 구분 탭으로.
 *  영재학교 지원학교가 있고 영재학교 최종이 아직 안 정해졌거나('대기' 포함) 합격이면 영재학교(합격이면 과학고는 지원 안 함), 아니면 과학고 */
export function kindForOne(): void {
  const r = L.data?.rows.find((x) => x.student_id === L.sid && (!L.year || String(x.school_year) === L.year));
  if (r) L.kind = r.gifted_school && (giftedOpen(r) || giftedPassed(r)) ? "gifted" : "sci";
}
/** 링크·문자가 없는 학생(원본 '-') */
export const noLink = (r: Row) => r.is_reference || r.track_status !== "active" || r.student_status !== "active";

/** 합불 자동 저장 상태(공용 저장 표시, 화면_기준 4-5): 서버가 답한 뒤에만 '저장됨'. n = 보내고 답을 기다리는 수 */
const PS = { st: "" as SaveSt, n: 0, err: "", retry: null as (() => void) | null };
/** 저장 중에 창을 닫으려 하면 경고(화면_기준 4-5) */
addEventListener("beforeunload", (e) => { if (PS.n && !leavingPage()) { e.preventDefault(); e.returnValue = ""; } });
/** 머리 오른쪽 저장 표시(합격·링크 보기에서만 view.ts 가 head({ save })에 넣는다). '저장 안 됨'을 누르면 고른 값을 최신 줄에 다시 보낸다(충돌이면 다시 보내지 않음) */
export const passSave = (): TemplateResult | typeof nothing => saveState(PS.st, { retry: PS.retry ?? undefined, detail: PS.err });

/** 방금 결과를 고른 줄(등록 번호). '결과 안 넣은 학생'처럼 거른 채 고르면 저장되자마자 그 줄이 빠지고 다음 학생이 같은 자리로 올라와, 이어서 누른 것이 다른 학생의 결과를 바꿀 수 있었다(틀313).
 *  조건을 바꾸거나 이 화면을 떠날 때까지 표에 남긴다(반편성의 '미배정'과 같은 방식). at = 이 줄들을 남긴 때의 조건(view.ts) */
export const STAY = { at: "", ids: new Set<number>() };
addEventListener("hashchange", (e) => { const p = (u: string) => u.split("#")[1]?.split("?")[0]; if (p(e.oldURL) !== p(e.newURL)) STAY.ids.clear(); });

/** baseVer = 사람이 값을 고를 때 화면에 있던 줄의 ver. [저장 안 됨]으로 다시 보낼 때도 이 값을 그대로 보낸다 —
 *  실패와 다시 보내기 사이에 다른 선생님이 같은 학생 합불을 바꿨으면 서버 ver 검사(409)가 잡아 남의 값을 덮지 않는다(PR #110 검수 중간) */
export function savePass(app: App, r: Row, k: PassKey, v: string, baseVer?: number): Promise<void> {
  // 같은 학생의 앞 저장이 끝난 뒤 새 판 번호로 보낸다(1차 · 2차 · 최종을 이어 고르면 뒤의 값이 '다른 분이 먼저 바꿨습니다'로 거절됐다)
  const at = `${r.track_id}|${k}`, pick = { v };
  PICKED.set(at, pick); STAY.ids.add(r.track_id);
  const job = send(app, r, k, v, baseVer, LINE.get(r.track_id));
  LINE.set(r.track_id, job);
  return job.then(() => { if (LINE.get(r.track_id) === job) LINE.delete(r.track_id); if (PICKED.get(at) === pick) PICKED.delete(at); app.redraw(); });
}
/** 고른 값(줄 | 칸 → 값): 답이 올 때까지 고른 대로 보인다. 앞 값으로 돌아가 보이면 앞 값을 다시 고를 수 없다(틀129) */
const PICKED = new Map<string, { v: string }>();
export const picked = (r: Row, k: PassKey): string | undefined => PICKED.get(`${r.track_id}|${k}`)?.v;
const LINE = new Map<number, Promise<boolean>>();
/** 결과 칸의 지금 값(보내는 중이면 고른 값) */
const passNow = (r: Row, k: PassKey): string => picked(r, k) ?? shown(r[k]);
/** 결과 칸을 펼칠 때(누름 · 글쇠) 보던 값과 판을 적어 둔다 */
export const seePass = (e: Event, r: Row, k: PassKey): void => seePick(e, `pass|${r.track_id}|${k}`, passNow(r, k), r.ver);
/** 결과를 고름. 펼쳐 둔 사이 목록을 새로 받아 그 칸이 다른 분의 값이 되었으면 펼칠 때의 판으로 보내, 서버가 덮지 않고 알리게 한다(틀365) */
export function pickPass(app: App, r: Row, k: PassKey, v: string): void {
  const s = seenPick(`pass|${r.track_id}|${k}`);
  void savePass(app, r, k, v, s && s.val !== passNow(r, k) ? s.ver : undefined);
}
async function send(app: App, r: Row, k: PassKey, v: string, chosenVer: number | undefined, before: Promise<boolean> | undefined): Promise<boolean> {
  PS.n++; PS.st = "saving"; PS.err = ""; PS.retry = null; app.redraw();
  if (before && !(await before)) { // 앞 값이 저장되지 않아 목록을 다시 불러오는 중 — 뒤의 값도 보내지 않고 알린다(까닭은 앞 저장이 이미 알림)
    PS.n--; toast(`${label(r)} 학생의 앞 결과가 저장되지 않아 '${PASS_KO[k]}'도 저장하지 않았습니다. 확인한 뒤 다시 골라 주세요.`, "bad"); app.redraw();
    return false;
  }
  const baseVer = chosenVer ?? r.ver;
  let done = false;
  try {
    const p = await api<Pick<Row, "ver" | PassKey>>("admPassSave", { track_id: r.track_id, key: k, value: v, ver: baseVer });
    Object.assign(r, p); done = true;
    // 같이 보낸 다른 칸이 그사이 실패했으면 '저장 안 됨'을 그대로 둔다
    PS.n--; if (!PS.n && (PS.st as SaveSt) !== "failed") PS.st = "saved";
  } catch (e) {
    PS.n--; PS.st = "failed";
    if (e instanceof ApiError && e.code === "conflict") {
      // 동시 수정(서버 ver 검사 409): 남의 값을 덮어쓰지 않는다 — 최신 값을 다시 불러와 보이고, 확인한 뒤 다시 고르게 한다
      PS.err = `다른 분이 먼저 ${label(r)} 학생의 결과를 바꿨습니다. 최신 값을 다시 불러왔으니 확인한 뒤 다시 골라 주세요.`;
      PS.retry = null; // 앞서 실패한 다른 칸의 다시 보내기 단추도 남기지 않는다(새 값을 본 뒤 다시 고르게)
      toast(saidAs(PS.err, { why: errMsg(e), of: ["track_id", "key"] }), "bad");
    } else {
      PS.err = `지원 결과 저장 실패: ${errMsg(e)}`;
      toast(PS.err, "bad");
      // 다시 시도 = 새로 불러온 같은 학생 줄에 같은 값을, 처음 고를 때의 ver(baseVer)로 보낸다(그사이 바뀌었으면 409 → 충돌 안내)
      PS.retry = () => { const n = L.data?.rows.find((x) => x.track_id === r.track_id); if (n) void savePass(app, n, k, v, baseVer); else toast("목록을 다시 불러오는 중입니다. 잠시 뒤 다시 눌러 주세요.", "bad"); };
    }
    L.data = null; void loadList(app);
  }
  app.redraw();
  return done;
}
/** 합불 칸 너비(두 구분에서 같게 — 구분을 바꿔도 표가 출렁이지 않게). 칸 이름 '영재학교 1차'보다 넓고, '과학고 지원 안 함' 알림이 칸 안에서 두 줄로 들어간다(6-A) */
const PASS_W = "width:var(--pass-w,112px);margin-inline:auto"; // 칸 가운데(머리와 같은 맞춤 — 요구 30)
/** 1차 칸: 머리에 구분 이름이 붙어(영재학교 1차) 좁은 폭에서는 머리가 칸을 밀어 구분마다 너비가 달라졌다 — 머리보다 넓게 따로 */
const PASS_W1 = "width:var(--pass-w1,112px);margin-inline:auto";
/** 꺾이지 않는 글(학년도·센터·학생·현재 학교) */
const one = (t: TemplateResult | string) => html`<span style="white-space:nowrap">${t}</span>`;
function passCell(app: App, r: Row, k: PassKey): TemplateResult {
  const kind = kindOf(k), [first] = kindKeys(kind), W = k === first ? PASS_W1 : PASS_W;
  if (skipped(r, k)) {
    // 영재학교 최종 합격 → 과학고 지원 안 함: 1차 자리에 줄마다 한 번만. 글은 칸 안에서 줄을 바꿔 칸 밖(2차·최종 자리)으로 넘치지 않는다(6-A, 화면_기준 4-3·5-5).
    //   사람이 넣어 둔 과학고 값(합·불)이 있으면 지우지 않고 한 번만 알린다('대기'는 아직 정하지 않은 값이라 알리지 않음)
    if (k !== first) return html`<div style=${W}></div>`;
    const kept = kindKeys(kind).filter((x) => r[x] === "합" || r[x] === "불");
    const what = kept.map((x) => `${PASS_KO[x].replace(/^과학고 | 합불$/g, "")} ${passWord(r[x] as string)}`).join(" · ");
    return html`<div style="${W};white-space:normal;word-break:keep-all;display:grid;gap:4px;justify-items:start"><span class="chip info wrap" style="border-radius:8px">${SCI_SKIPPED}</span>${kept.length
      // 남은 값은 글로 바로 보인다(마우스를 올리지 않아도 — 휴대폰·키보드, 검수 낮음 12-09)
      ? html`<span class="chip warn wrap" style="border-radius:8px" aria-label=${`${label(r)} 과학고 칸에 값이 남아 있습니다: ${what}`}>과학고 칸에 값이 남아 있습니다</span>
        <span class="note" aria-hidden="true">남은 값: ${what}</span>`
      : nothing}</div>`;
  }
  const v = locked(r, k) ? "불" : picked(r, k) ?? shown(r[k]);
  // 그 구분의 지원학교가 없으면 고를 수 없음(지원하지 않은 학교의 합격이 합격 사례로 들어가지 않게, 총괄 12-25). 이미 든 값은 지우지 않고 보이고, 값이 없으면 빈칸
  if (!schoolOf(r, kind)?.trim() && !(r[k] === "합" || v === "불")) return html`<div style="${W};min-height:16px" title=${`${KIND_KO[kind]} 지원학교를 먼저 넣으세요`}></div>`;
  if (!can(app, "admission", "editor") || !schoolOf(r, kind)?.trim()) return html`<div style=${W}><span class=${PASS_CLS[v] ?? "chip"}>${passWord(v)}</span></div>`;
  // 값(.selected)으로 맞춘다: 사람이 한 번 고른 칸은 'selected' 속성 바뀜을 따르지 않아, 학교 구분 탭을 오가면 앞 탭의 값이 남아 보였다(2차 '불'이 '합'으로 — 입시 걷기 12-25)
  return html`<div style=${W}><select class="sel pass" style="text-align-last:center" aria-label=${`${label(r)} ${PASS_KO[k]}`} ?disabled=${locked(r, k)} @click=${stop}
    @mousedown=${(e: Event) => seePass(e, r, k)} @keydown=${(e: Event) => seePass(e, r, k)} @blur=${leftPick} @change=${(e: Event) => pickPass(app, r, k, (e.target as HTMLSelectElement).value)}>
    ${["대기", "합", "불"].map((o) => html`<option value=${o} .selected=${live(v === o)}>${passWord(o)}</option>`)}</select></div>`;
}
/** 다른 구분의 최종(합·불만, 없으면 빈칸) — 한 줄에서 두 구분의 최종을 한눈에. 보던 구분의 최종 칸에 붙어 있어 '- 과학고 불'로 읽히던 것을 따로 칸으로(원장님 12-29).
 *  영재학교 합격 학생은 과학고에 지원하지 않으므로 과학고 쪽은 보이지 않음 */
function otherFinal(r: Row): "합" | "불" | null {
  const o = other(L.kind), v = r[kindKeys(o)[2]];
  return (v === "합" || v === "불") && !(o === "sci" && giftedPassed(r)) ? v : null;
}

/** 문자 글에 적을 학생(누를 때 서버가 주는 지금 이름 · 센터) */
type Who = Pick<Row, "name" | "center_id">;
/** 서버에서 링크 값 → 주소(지금 사이트 주소 + ?student=값) */
export async function linkOf(r: Pick<Row, "track_id">, o: { renew?: boolean; sms?: boolean } = {}): Promise<{ url: string; notice: string; until: string; head?: string; who?: Who }> {
  const t = await api<{ token: string; notice: string; expires_at?: string; sms_head?: string; who?: Who }>("admLink", { track_id: r.track_id, ...o });
  return { url: essayLink(location.origin + location.pathname, t.token), notice: t.notice, until: t.expires_at ? ymd(lastDay(t.expires_at)) : "", head: t.sms_head, who: t.who };
}
/** 링크가 열리는 마지막 날(서버 expires_at 바로 앞 날, 공용 날짜 형식) — 복사 알림 끝에 붙인다. 학생 화면의 복사(students/tab_admission.ts)도 같은 글 */
export const untilNote = (until: string) => (until ? ` 이 링크는 ${until}까지 열립니다.` : "");
export async function copy(text: string, ok: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); toast(ok, "ok"); } catch { toast("복사하지 못했습니다. 브라우저의 클립보드 권한을 확인해 주세요.", "bad"); }
}
/** 학생 링크 복사 — 합격·링크 표와 자소서·면접 화면 머리(셋째 찾기 시험 A36)가 같이 쓴다. who = 알림에 적을 학생 이름.
 *  답이 오기 전에 다른 것을 복사했으면 이 답은 버린다: 뒤에 누른 학생의 링크를 앞 학생 것이 덮지 않게(틀298) */
export async function copyLink(r: Pick<Row, "track_id">, who: string): Promise<void> {
  const last = copyTurn();
  try { const l = await linkOf(r); if (last()) await copy(l.url, `${who} 학생 링크를 복사했습니다.` + untilNote(l.until)); } catch (e) { toast(errMsg(e), "bad"); }
}
/** [새 링크 만들기]의 답: 그사이 다른 것을 복사했으면 덮지 않고 그렇다고 알린다(앞 링크는 이미 막혀 새 링크를 보내야 하므로 말없이 버리지 않음) */
export async function copyRenewed(who: string, last: () => boolean, l: { url: string; until: string }): Promise<void> {
  if (last()) await copy(l.url, `${who} 학생의 새 링크를 만들어 복사했습니다. 앞 링크는 이제 열리지 않습니다.` + untilNote(l.until));
  else toast(`${who} 학생의 새 링크를 만들었지만, 그사이 다른 것을 복사해 이 링크는 복사하지 않았습니다. 앞 링크는 이제 열리지 않으니 [링크]를 눌러 복사해 보내 주세요.`, "warn");
}
/** 이름 · 센터는 목록에 보이던 것이 아니라 누를 때 서버가 준 것으로(틀394 — 목록을 연 사이 다른 분이 고친 이름). 목록과 다르면 목록도 새로 받는다 */
export async function copySms(app: App, r0: Row): Promise<void> {
  const last = copyTurn(), ws = app.ws;
  try {
    const l = await linkOf(r0, { sms: true }), r = { ...r0, ...l.who };
    if (r.name !== r0.name || r.center_id !== r0.center_id) void loadList(app);
    if (!last()) return;
    // 작업공간 B: 머리말은 설정 글(sms_head, 코드에 기관 글자를 적지 않음 — 54번 E-8 ②)
    await copy(smsText(cn(app, r.center_id), r.name, l.url, l.notice, l.head !== undefined ? { head: l.head } : undefined, app.me.workspaces.find((w) => w.id === ws)?.name ?? ""), `${label(r)} 학생의 문자 글과 링크를 복사했습니다. 카카오톡이나 문자 앱에 붙여넣기 하세요.` + untilNote(l.until));
  } catch (e) { toast(errMsg(e), "bad"); }
}
/** 입시 관리 끝내기 결과 알림(서버 links_closed = 막은 학생 링크 수). 같은 학생의 다른 학년도 입시 관리가 남아 있으면 링크는 그대로 열린다(링크는 학생 단위) */
export function hideNote(r: Row, hide: boolean, closed: number): string {
  if (!hide) return "다시 관리합니다. 막힌 링크는 되살아나지 않으니 링크를 새로 복사해 보내 주세요.";
  if (closed > 0) return `입시를 끝냈습니다. 학생 링크 ${closed}개를 막았습니다.`;
  const other = (L.data?.rows ?? []).some((x) => x.student_id === r.student_id && x.track_id !== r.track_id && x.track_status === "active");
  return other ? "입시를 끝냈습니다. 이 학생의 다른 학년도 입시 관리가 남아 있어 학생 링크는 그대로 열려 있습니다."
    : "입시를 끝냈습니다. 열려 있던 학생 링크가 없어 막은 링크는 없습니다.";
}

/** '합격·링크' 보기의 표 칸 */
export function sciCols(app: App): Col<Row>[] {
  const ed = can(app, "admission", "editor");
  const pass = (k: PassKey, lab: string): Col<Row> => ({ key: k, label: lab, value: (r) => (skipped(r, k) ? r[k] || "-" : locked(r, k) ? "불" : !schoolOf(r, kindOf(k))?.trim() && r[k] !== "합" && r[k] !== "불" ? "-" : shown(r[k])), cell: (r) => passCell(app, r, k) });
  const [k1, k2, kf] = kindKeys(L.kind), ko = KIND_KO[L.kind];
  return [
    { key: "n", label: "학생", value: (r) => (r.is_reference ? "1_" : "0_") + label(r),
      cell: (r) => one(html`<b>${r.is_reference ? html`<span class="chip">참고</span> ` : nothing}${shownIn(r, { school: r.school_name, center: cn(app, r.center_id) })}</b>${r.track_status === "done" ? html` <span class="chip">끝냄</span>` : nothing}`) },
    { key: "c", label: "센터", center: true, value: (r) => cn(app, r.center_id) || "-", cell: (r) => one(cn(app, r.center_id) || "-") },
    { key: "s", label: "현재 학교", value: (r) => sch(r.school_name), cell: (r) => one(sch(r.school_name)) },
    { key: "y", label: "입시 학년도", value: (r) => r.school_year, num: true, cell: (r) => one(String(r.school_year)) },
    // 지원학교 칸도 너비 고정(칸 이름 '영재학교 지원학교'·'과학고 지원학교'가 달라도 같은 너비, 긴 이름은 칸 안에서 줄바꿈)
    { key: `t_${L.kind}`, label: `${ko} 지원학교`, value: (r) => schoolOf(r) || null, cell: (r) => html`<div style="width:120px">${schoolOf(r) || (L.kind === "sci" && giftedOnly(r) ? html`<span class="note" data-testid="adm-gifted-only">영재학교만</span>` : html`<span class="note">미정</span>`)}</div>` },
    pass(k1, "1차"), pass(k2, "2차"), pass(kf, "최종"),
    { key: "of", label: `${KIND_KO[other(L.kind)]} 최종`, value: otherFinal, cell: (r) => { const v = otherFinal(r); return html`<div style="width:var(--pass-of,88px);margin-inline:auto">${v ? html`<span class=${PASS_CLS[v]}>${passWord(v)}</span>` : nothing}</div>`; } }, // 너비 고정 — 구분을 바꿔 머리 글이 달라져도 칸이 그대로
    ...(ed ? [
      refBlank({ key: "lk", label: "링크 복사", value: () => null, cell: (r: Row) => (noLink(r) ? html``
        : html`<button class="btn sm" aria-label=${`${label(r)} 링크 복사`} @click=${(e: Event) => { stop(e); void copyLink(r, label(r)); }}>링크</button>`) }),
      refBlank({ key: "sm", label: "문자 글", value: () => null, cell: (r: Row) => (noLink(r) ? html``
        : html`<button class="btn sm" aria-label=${`${label(r)} 문자에 붙일 글 복사`} @click=${(e: Event) => { stop(e); void copySms(app, r); }}>문자</button>`) }),
      { key: "m", label: "고치기", value: () => null, cell: (r: Row) => html`<button class="btn sm" aria-label=${`${label(r)} 지원학교 · 담당 고치기`} @click=${(e: Event) => { stop(e); editDialog(app, r); }}>고치기</button>` },
    ] as Col<Row>[] : []),
  ];
}

/** 입시 정보 창 안의 [정보 고치기](항목 117 뼈대 9절): 학생 화면과 같은 [학생 정보 고치기] 창.
 *  입시 정보에 고친 것이 있으면 먼저 묻는다(공용 창의 닫기 물음과 같은 글). 학생을 받는 동안 단추를 막고 기다림을 보이며(두 번 누름 막음),
 *  받은 뒤에 입시 정보 창을 닫고 연다(창 위에 창이 아님). 못 받으면 입시 정보 창은 그대로, 그 안에 실패 글(#199 검수 4).
 *  받는 사이 이 창이 닫혔으면 열지 않는다(검수 3). 고치기 창이 닫히면(저장이든 취소든) 같은 화면에 있을 때만 목록을 새로 받아 입시 정보 창을 새 값으로 다시 연다(검수 2).
 *  학생을 볼 수 있으면 「학생 화면에서 보기」 링크도 둔다(검수 9). 고칠 권한이 없으면 예전처럼 학생 화면 링크. 센터 밖 학생이면 둘 다 없이 그 까닭 한 줄 */
export function editStudentBtn(app: App, r: Row, o: { dirty: () => boolean; close: () => void; redraw: () => void; again: (r: Row) => void; f: { busy: boolean; err: string } }): TemplateResult {
  // 학생 권한의 센터 밖 학생(입시 목록이 적어 둔 stuSlot.away): 학생 화면·학생 정보를 받을 수 없어 링크·단추 대신 한 줄
  if (stuSlot.away.has(r.student_id) || !can(app, "students", "viewer")) return html`학생 화면에서 고칩니다(<span data-testid="adm-away">${awayWhy(app)}</span>).`;
  const view = can(app, "students", "viewer") ? html` · <a href=${href(app.ws, "students", r.student_id)}>학생 화면에서 보기</a>` : nothing;
  if (!can(app, "students", "editor") || !studentEdit.open) return html`<a href=${href(app.ws, "students", r.student_id)}>학생</a> 화면에서 고칩니다.`;
  const go = async (btn: HTMLElement) => {
    if (o.f.busy) return;
    if (o.dirty() && !await ask("닫을까요?", "고친 내용이 저장되지 않았습니다. 닫으면 고친 내용이 없어집니다.", "버리고 닫기", "취소")) return;
    const at = location.hash.split("?")[0];
    o.f.busy = true; o.f.err = ""; o.redraw();
    await studentEdit.open?.(app, r.student_id, {
      ready: () => { if (!btn.isConnected) return false; o.close(); return true; },
      fail: (m) => { o.f.err = `학생 정보를 받지 못했습니다: ${m}`; },
      closed: () => void (async () => {
        if (location.hash.split("?")[0] !== at) return; // 그사이 다른 화면으로 갔으면 다시 열지 않음
        await loadList(app); // 목록을 비우지 않고 새로 받음(뒤 목록이 '불러오는 중'으로 바뀌지 않게)
        if (location.hash.split("?")[0] === at) o.again(L.data?.rows.find((x) => x.track_id === r.track_id) ?? r);
      })(),
    });
    o.f.busy = false; o.redraw();
  };
  return html`<button class="btn sm" ?disabled=${o.f.busy} @click=${(e: Event) => void go(e.currentTarget as HTMLElement)}>${o.f.busy ? "여는 중…" : "정보 고치기"}</button>로 고칩니다${view}.`;
}

/** 정해 둔 지원학교를 다른 학교로 바꿀 때(비울 때도) 확인: 서버가 자소서 상태를 새 학교 글 기준으로 다시 계산해 최종 제출이 풀린다. what = 무엇을(지원학교 · 과학고 지원학교 · 영재학교 지원학교) */
export const askSwap = (what: string, from: string, to: string, more = ""): Promise<boolean> => ask("지원학교 바꾸기",
  `${what}를 '${from}'에서 ${josa(`'${to || "미정"}'`, "으로")} 바꿉니다. 자소서 상태를 새 학교 글 기준으로 다시 계산하고, 최종 제출했으면 최종 제출이 풀립니다. 이미 쓴 글은 삭제되지 않습니다.${more}`, "바꾸기");

/** [지원학교 · 담당] 창의 저장이 막힌 뒤(409): 목록을 새로 받아 이 줄의 새 값 · 새 판 번호로 바꾼다 — 다시 누르면 저장되게. 손대지 않은 칸(f)은 새 값으로, 고친 칸은 쓴 그대로 두고 무엇이 바뀌었는지 적는다.
 *  at = 줄에서 창의 칸을 읽는 법 · ko = 칸 이름. 돌려줌 = 새 줄과 창에 적을 글. 그사이 바뀐 것이 없으면(막힌 까닭이 다른 것) null */
export async function movedRow<F extends Record<string, string | boolean>>(app: App, r: Row, f: F, at: (x: Row) => F, ko: Record<keyof F, string>): Promise<{ r: Row; err: string } | null> {
  for (const a of ["admProfileSave", "admHide"]) failHandled(a); // 까닭은 창 안 붉은 글로 알린다(위 붉은 띠로 또 알리지 않게)
  await loadList(app); // 비우지 않고 새로 받는다(뒤 목록이 '불러오는 중'으로 바뀌지 않게)
  const x = L.data?.rows.find((y) => y.track_id === r.track_id);
  if (L.err || (x && x.ver === r.ver && x.track_ver === r.track_ver)) return null;
  if (!x) return { r, err: "그사이 이 학생의 입시가 끝났거나 목록에서 빠져 저장하지 않았습니다. 창을 닫고 목록에서 확인해 주세요." };
  const was = at(r), now = at(x), say = (v: string | boolean) => (typeof v === "boolean" ? (v ? "예" : "아니요") : v || "빈칸");
  const ch = (Object.keys(ko) as (keyof F)[]).filter((k) => was[k] !== now[k]);
  for (const k of ch) if (f[k] === was[k]) f[k] = now[k];
  const ended = x.track_status !== r.track_status ? [x.track_status === "done" ? "입시가 끝남" : "다시 관리 중"] : [];
  const list = [...ended, ...ch.map((k) => `${ko[k]} '${say(was[k])}' → '${say(now[k])}'`)];
  return { r: x, err: `이 학생의 입시 정보가 그사이 바뀌어 저장하지 않았습니다. 새 값을 불러왔습니다${list.length ? `(${list.join(" · ")})` : ""}. 내가 고친 칸은 그대로 있으니 확인한 뒤 다시 눌러 주세요.` };
}
const EDIT_KO = { gifted: "영재학교 지원학교", target: "과학고 지원학교", math: "수학 선생님", sci: "과학 선생님", ref: "참고용 학생", year: "입시 학년도" };
const editAt = (r: Row) => ({ gifted: r.gifted_school, target: r.target_school, math: r.math_teacher, sci: r.science_teacher, ref: r.is_reference, year: String(r.school_year) });

/** [입시 정보] 창 */
export function editDialog(app: App, r: Row): void {
  const listed = SHOWN.ids().includes(r.track_id); // 창을 열 때 표에 보이던 줄인지(저장 뒤 빠졌으면 알림)
  const admin = can(app, "admission", "admin");
  const f = { gifted: r.gifted_school, target: r.target_school, math: r.math_teacher, sci: r.science_teacher, ref: r.is_reference, year: String(r.school_year), busy: false, saving: false, err: "", kept: false }; // busy = 저장·[정보 고치기] 받기 모두(단추 막기), saving = 저장만(닫기·옮기기 물음)
  const dirty = () => f.gifted !== r.gifted_school || f.target !== r.target_school || f.math !== r.math_teacher || f.sci !== r.science_teacher || f.ref !== r.is_reference || f.year !== String(r.school_year);
  const schools = [...new Set([...(L.data?.schools ?? []), ...[r.gifted_school, r.target_school].filter(Boolean)])];
  const reload = () => { L.data = null; void loadList(app); };
  // 정해 둔 학교를 바꿀 때만 묻는다(처음 정할 때는 묻지 않음 — 풀릴 최종 제출이 없음). 영재학교 · 과학고를 함께 바꾸면 차례로
  const swapOk = async () => {
    for (const [what, a, b] of [["영재학교 지원학교", r.gifted_school, f.gifted], ["과학고 지원학교", r.target_school, f.target]]) if (a.trim() && a.trim() !== b.trim() && !await askSwap(what, a.trim(), b.trim())) return false;
    return true;
  };
  // busy = 단추를 누른 뒤 끝날 때까지(확인 창에 답하는 동안 포함 — 두 번 누름 막기), saving = 서버에 보내는 동안만(send — 닫기·옮기기 물음)
  const run = async (fn: (send: <T>(p: () => Promise<T>) => Promise<T>) => Promise<void>, redraw: () => void) => {
    const send = async <T>(p: () => Promise<T>): Promise<T> => { f.saving = true; redraw(); try { return await p(); } finally { f.saving = false; redraw(); } };
    f.busy = true; f.err = ""; f.kept = false; redraw();
    try { await fn(send); } catch (e) {
      f.err = errMsg(e);
      const m = e instanceof ApiError && e.status === 409 ? await movedRow(app, r, f as ReturnType<typeof editAt>, editAt, EDIT_KO) : null;
      if (m) { r = m.r; f.err = m.err; }
    }
    f.busy = false; redraw();
  };
  const inp = (lab: string, v: string, set: (x: string) => void, o: { max?: number; list?: string } = {}) => html`<label class="fld"><span>${lab}</span>
    <input aria-label=${lab} data-max=${o.max ?? 40} list=${o.list ?? ""} .value=${v} @input=${(e: Event) => set((e.target as HTMLInputElement).value)}></label>`;
  openDialog("지원학교 · 담당", (close, redraw, cancel) => html`<div class="db" style="display:grid;gap:10px;min-width:min(420px,80vw)">
    <div class="note">${label(r)} · ${sch(r.school_name) || "학교 없음"} · ${cn(app, r.center_id) || "센터 없음"} — 이름·학교·센터·연락처는
      ${editStudentBtn(app, r, { dirty, close, redraw, again: (x) => editDialog(app, x), f })}</div>
    ${inp("영재학교 지원학교", f.gifted, (x) => { f.gifted = x; }, { max: 60, list: "adm-schools" })}
    ${inp("과학고 지원학교", f.target, (x) => { f.target = x; }, { max: 60, list: "adm-schools" })}
    <div class="note">영재학교와 과학고는 시험 기간이 달라 둘 다 지원할 수 있습니다. 영재학교 최종 합격이면 과학고에는 지원하지 않습니다.</div>
    <datalist id="adm-schools">${schools.map((s) => html`<option value=${s}></option>`)}</datalist>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(180px,100%),1fr));gap:8px">
      ${inp("수학 선생님", f.math, (x) => { f.math = x; })}${inp("과학 선생님", f.sci, (x) => { f.sci = x; })}</div>
    <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" .checked=${f.ref} @change=${refPick(false, (on) => { f.ref = on; })}>
      참고용 학생(목록 맨 뒤, 링크·문자 없음)</label>
    ${admin ? html`<label class="fld"><span>입시 학년도(관리 권한)</span>${admYearSel({ value: f.year, style: "max-width:140px", have: (L.data?.years ?? []).map((y) => y.school_year), onChange: (v) => { f.year = v; } })}</label>` : nothing}
    ${f.err ? html`<div class="note" role="alert" style="color:var(--bad)">${f.err}</div>` : nothing}${moreNote(f.kept)}
  </div>
  <div class="df" style="flex-wrap:wrap">
    ${admin ? html`<button class="btn" ?disabled=${f.busy} @click=${() => run(async (send) => {
      const hide = r.track_status === "active";
      const msg = hide ? "이 학생의 입시를 끝내시겠습니까?\n끝내면 학생 링크가 막히고 입시 학생 목록에서 빠집니다('끝냄'). 학생 정보와 입시 자료는 삭제하지 않습니다('끝낸 학생도 보기'로 다시 볼 수 있음)."
        : "이 학생을 다시 관리하시겠습니까?\n다시 목록에 보입니다. 막힌 링크는 되살아나지 않으니 링크를 새로 복사해 보내 주세요.";
      if (!await ask(hide ? "입시 끝내기" : "다시 관리", msg, hide ? "끝내기" : "다시 관리")) return;
      const res = await send(() => api<{ links_closed?: number }>("admHide", { track_id: r.track_id, hidden: hide, track_ver: r.track_ver }));
      toast(hideNote(r, hide, Number(res.links_closed ?? 0)), "ok"); close(); reload();
    }, redraw)}>${r.track_status === "active" ? "입시 끝내기(학생이 자소서를 못 열게 됨)" : "다시 관리"}</button>
    ${noLink(r) ? nothing : html`<button class="btn" ?disabled=${f.busy} @click=${() => run(async (send) => {
      if (!await ask("새 링크 만들기", "새 링크를 만들면 지금까지 보낸 링크는 바로 막힙니다. 새 링크는 복사되니 학생에게 다시 보내 주세요.", "새 링크 만들기")) return;
      await copyRenewed(label(r), copyTurn(), await send(() => linkOf(r, { renew: true })));
    }, redraw)}>새 링크 만들기</button>`}` : nothing}
    <div class="sp"></div>
    <button class="btn" @click=${cancel}>닫기</button>
    <button class="btn pri" ?disabled=${f.busy} @click=${() => run(async (send) => {
      if (!await swapOk()) return;
      const more = typedMore(() => [f.gifted, f.target, f.math, f.sci, f.ref, f.year]), sent = { gifted_school: f.gifted, target_school: f.target };
      const res = await send(() => api<{ unchanged?: boolean; ver?: number; track_ver?: number }>("admProfileSave", { track_id: r.track_id, ver: r.ver, track_ver: r.track_ver, ...sent, math_teacher: f.math,
        science_teacher: f.sci, is_reference: f.ref, ...(admin ? { school_year: f.year === "" ? r.school_year : Number(f.year) } : {}) }));
      regSaved(app, r.student_id, [{ id: r.track_id, is_reference: f.ref }]); // 자소서 · 면접 화면의 참고용 막이가 바로 따라오게
      toast(res.unchanged ? "바뀐 것이 없습니다." : "저장했습니다.", "ok"); f.kept = more();
      if (f.kept) r = { ...r, ...sent, ver: res.ver ?? r.ver, track_ver: res.track_ver ?? r.track_ver }; else close(); // 저장하는 동안 더 고친 것이 있으면 닫지 않고 새 판 번호로 이어 저장
      void reloadAfter(app, r.track_id, listed);
    }, redraw)}>저장</button>
  </div>`, { leave: savingLeave(() => f.saving) });
}
