// 학생 › 학생 등록 › 여러 명(원본 생기부분석 viewNew '학생 등록(여러 명)': 처음 3줄 · [+ 1줄] · [+ 5줄] · 줄 ✕ · 기본 센터 + 줄마다 센터 · 한 번에 등록).
// 서버 studentBulkSave 가 줄마다 한 명 만들기(studentSave 와 같은 길)를 부른다 — 권한·센터 범위·같은 학생 규칙이 한 명 등록과 같다.
// 원본과 다르게 한 곳(52번 4-8a):
//   - 줄에 '학년'(초5~중3)을 둔다. 명부 칸은 '중1 입학 연도'라 올해(한국 시간) 기준으로 바꿔 저장한다(내신 입력 화면과 같은 셈: 학년 = 올해 − 입학 연도 + 1).
//   - '영재학교·과학고 입시 등록까지 함께'(작업공간 B 는 '외고·국제고')를 켜면 입시 학년도 하나를 모든 줄에 적용해 등록까지 한다(관리 권한, 한 명 화면의 입시 등록과 같음).
//     [한 명] 탭은 입시 등록을 켜면 입시 정보 칸도 보인다(대조표 118·142 — 원본 등록 창의 지원학교·참고용): A = 영재학교·과학고 지원학교·참고용,
//     B = 지원학교·담당·학급·참고용. 서버는 입시 정보 창과 같은 규칙(lib/admission_info.ts)이고 입시 입력 권한이 없으면 칸을 보이지 않는다(보내면 서버가 그 줄을 실패로).
//     입시 등록 칸·입시 정보 칸은 그 작업공간의 입시 영역이 켜져(ready) 있을 때만(원장은 예외 — 서버 areaOpen 과 같은 셈, #207 검수 2).
//     고른 센터가 입시 권한 범위 밖이면 칸 대신 안내(검수 3). A '생기부 진단만'은 칸을 두지 않는다 — 그 학생은 지원·합격 목록([입시 정보] 창이 있는 곳)에 나오지 않음(검수 B).
//     서버가 줄을 실패시키면 [한 명] 탭은 사유를 [등록] 단추 가까이 창의 오류 자리에, 입시 칸 사유는 입시 정보 상자 안에도 한 줄 + 그 칸 aria-invalid(검수 6).
//     실전특강·내신은 저장하는 구분이 아니라(반 등록·내신 성적에서 계산) 고르지 않는다.
//     입시 등록을 켜면 '입시 관리 / 생기부 진단만'을 고른다(항목 116, 0025). 입시 화면에서 오면 그 목록이 주소 ?w= 로 미리 고른다.
//   - 같은 학생으로 보이는 줄은 원본처럼 '이미 등록됨'으로 건너뛰지 않고 사람이 고른다: 이미 있는 학생으로 · 동명이인으로 새로(동명 번호) · 빼기.
//   - 줄 수를 막지 않음(원본과 같음). 서버는 한 번에 100명까지 받으므로 화면이 나눠 차례로 보낸다(bulkGroups). 도중에 멈추면 어느 줄까지 됐는지 줄 아래와 표 아래에 보인다.
//   - 한 줄이 실패해도 나머지는 저장(원본과 같음). 저장된 줄은 표에서 빠지고 남은 줄 옆에 사유가 보인다(원본과 같음).
// 좁은 화면(390px)에서는 한 줄의 칸들이 아래로 접힌다.
import { refPick } from "../../shared/ui/ref_student";
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { repeat } from "lit-html/directives/repeat.js";
import { api } from "../../shared/core/api";
import { type LostKeys, lostKeys, sendKeys } from "../../shared/core/resend";
import { href, parseRoute } from "../../shared/core/route";
import { refused } from "../../shared/ui/save_state";
import { ask, errMsg, openChoice, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { NEW_REG_WHY, newCenters, newRegOk, type RegStudent } from "../../shell/studentreg";
import { accessOf, can, centersOf } from "../../shell/app";
import { gradeYear } from "../../shared/core/grade";
import { shownName } from "../../shared/core/same_name";
import { grow } from "../../shared/ui/textbox";
import { admYearAway, admYearOf, admYearSel } from "../../shared/ui/admyear";
import { FO_CLASSES } from "../../shared/core/adm_fields";
import { pasteStudents } from "./bulkpaste";
import { type Picked, pickedText, unput, unputNote } from "./bulkpick";
import { unseenNew } from "./state";
import { markLong } from "../../shared/ui/lenguard";

/** 학년 고르기(빈칸 = 모름). 값 = 올해 기준 학년 */
export const GRADES = [["", "학년 모름"], ["p5", "초5"], ["p6", "초6"], ["m1", "중1"], ["m2", "중2"], ["m3", "중3"]] as const;
type Grade = typeof GRADES[number][0];
/** 학년 → 중1 입학 연도(학년 해 year 기준 — shared/core/grade.ts gradeYear). 중g = year − g + 1, 초g = year + 7 − g. 모르면 null */
export function entryOf(g: Grade | string, year: number): number | null {
  const m = /^(p|m)([1-6])$/.exec(g);
  if (!m) return null;
  const n = Number(m[2]);
  return m[1] === "m" ? year - n + 1 : year + 7 - n;
}

interface Same { id: string; name: string; name_no: number; same_tag?: string; school_name: string; center_id: number | null }
interface Line {
  key: string; name: string; school: string; grade: Grade | string; center: string;
  /** 한 명 탭에만 있는 칸(옛 한 명 등록 화면의 칸 — 연락처 둘·중1 입학 연도 직접·메모). entry 가 비면 학년으로 셈 */
  sp: string; pp: string; entry: string; memo: string;
  /** 한 명 탭 · 입시 등록을 켰을 때만: 입시 정보 칸(tgt = 지원학교(A 과학고), gif = 영재학교 지원학교(A), tch = 담당·cls = 학급(B), ref = 참고용) */
  tgt: string; gif: string; tch: string; cls: string; ref: boolean;
  /** 서버가 입시 칸 때문에 그 줄을 실패시킨 사유 · 어느 칸인지(모르면 '') */
  admErr: string; admBad: "" | "tgt" | "gif" | "tch" | "cls" | "ref";
  msg: string; same: Same | null; next_no: number; choice: "" | "existing" | "new" | "skip";
  /** 다시 보내기 열쇠(shared/core/resend.ts) · 답만 잃은 앞 보내기에 입시 칸이 있었는가(비워서 다시 보내도 비우게) */
  lk: LostKeys; admSent: boolean;
  /** 답만 잃은 앞 보내기의 이름(한 명 탭: 그 뒤 이름이 달라졌으면 묻는다) · 앞 학생을 고친다고 고른 이름(다시 묻지 않게) */
  was: string; fix: string;
}
type Result = { key: string; result: "saved" | "existing" | "no_name" | "same" | "failed"; id?: string; sci?: boolean; message?: string; same?: Same; next_no?: number; /** 답만 잃은 앞 등록이 들어가 있어 그 학생을 고침 — 고치기 전 이름 */ fixed?: string };

const KEYS = sendKeys();
let seq = 0;
const line = (): Line => ({ key: `n${++seq}`, name: "", school: "", grade: "", center: "", sp: "", pp: "", entry: "", memo: "", tgt: "", gif: "", tch: "", cls: "", ref: false,
  admErr: "", admBad: "", msg: "", same: null, next_no: 0, choice: "", lk: lostKeys(KEYS), admSent: false, was: "", fix: "" });
/** 입시 정보 칸에 쓴 것이 있는가 */
const admFilled = (l: Line) => !!(l.tgt.trim() || l.gif.trim() || l.tch.trim() || l.cls || l.ref);
/** 입시 등록을 고를 수 있는가: 입시 관리가 있는 작업공간(A = 영재학교·과학고, B = 외고·국제고)이고 그 입시 영역이 켜져 있음(원장은 예외 — 서버 areaOpen, 검수 2) */
const admWs = (app: App) => (app.ws === "weiz" || app.ws === "yonsei")
  && (!!app.me.user.is_owner || app.me.areas.some((a) => a.workspace_id === app.ws && a.area === "admission" && a.ready));
/** 입시 정보 칸을 쓸 수 있는가(입시 입력 이상 · 영역 켜짐) */
const admEdit = (app: App) => admWs(app) && can(app, "admission", "editor");
/** 그 센터 학생의 입시 정보를 넣을 수 있는가(입시 권한의 센터 범위 — 서버 trackOf 와 같은 셈, 검수 3) */
const admCenterOk = (app: App, center: string) => { const ids = accessOf(app, "admission")?.center_ids; return !ids || (!!center && ids.includes(Number(center))); };
/** 이 줄의 입시 칸을 보이고 보내는가: 한 명 탭 · 입시 등록 켬 · A 는 입시 관리(생기부 진단만은 지원학교를 쓰지 않음, 검수 B) */
const admBox = (app: App, F: BulkState) => F.one && F.sci && (app.ws === "yonsei" || F.work === "manage");
/** 서버가 준 줄 실패 사유가 입시 칸 때문인가(입시 칸 글: lib/admission_info.ts) → 어느 칸('' = 칸을 모름, null = 입시 칸 사유 아님) */
function admKey(msg: string): Line["admBad"] | null {
  if (msg.startsWith("영재학교 지원학교")) return "gif";
  if (msg.startsWith("지원학교")) return "tgt";
  if (/^담당 선생님/.test(msg)) return "tch";
  if (msg.startsWith("학급")) return "cls";
  if (msg.startsWith("참고용")) return "ref";
  return /지원학교|입시 정보|입시 칸/.test(msg) ? "" : null;
}
/** 그 줄을 등록할 센터: [한 명] 탭은 줄의 센터 칸 하나뿐(둘러보기 2), [여러 명] 탭은 줄에서 고르지 않으면 기본 센터 */
const centerOf = (F: BulkState, l: Line): string => (F.one ? l.center : l.center || (F.center === NO_CENTER ? "" : F.center));
/** [여러 명] 탭 기본 센터의 '(센터 없음)'(전체 센터 권한일 때만). 빈 값은 '아직 고르지 않음'이라 따로 둔다 */
const NO_CENTER = "none";
/** 새 줄 — [한 명] 탭은 처음부터 기본 센터(내 학생 권한의 첫 센터)를 줄 칸에 */
const fresh = (F: { one: boolean; center: string }): Line[] => (F.one ? [{ ...line(), center: F.center }] : [line(), line(), line()]);
const blank = (l: Line) => !l.name.trim() && !l.school.trim() && !l.grade;

/** 등록 칸 한 벌(창의 탭마다 하나 — 탭을 오가도 쓴 줄이 남음, #199 검수 1). alive = 그 창이 열려 있음(닫힌 뒤 온 응답은 그 창에 쓰지 않음, 검수 6) */
export interface BulkState { /** 창을 연 다른 영역(없으면 학생 화면) */ via?: string; one: boolean; lines: Line[]; center: string; sci: boolean; year: string; year0: string; /** 창을 연 입시 명단이 보던 학년도("" = 없음) */ view: string; yearSet: boolean; work: "manage" | "record"; busy: boolean; note: string; alive: boolean; schools: string[]; /** 답을 못 받은 등록에 보낸 줄 열쇠 — 다음에 보낼 때 들어갔는지 물어(past_keys) 알린다 */ lost: Set<string>; /** 나눠 보내는 동안 '100 / 251명' · 나눠 보내다 멈춘 적이 있음(줄 아래 까닭을 다시 적음) */ prog: string; part: boolean }
/** 입시 화면에서 열 때(항목 117): 입시 등록을 켜 두고(등록할 수 있을 때 — newRegOk) 그 메뉴의 구분·학년도를 미리 고름 */
export interface BulkOpt { via?: string; one?: boolean; sci?: boolean; work?: "manage" | "record"; year?: string; schools?: string[] }
/** 새 칸 한 벌 — 원본처럼 처음 3줄(한 명 탭은 1줄) */
export function bulkNew(app: App, o: BulkOpt = {}): BulkState {
  const cens = newCenters(app, o.via), first = String(cens[0]?.id ?? "");
  // [여러 명] 탭의 기본 센터는 비워 두고 고르게 한다(첫 센터가 미리 골라져 있어 센터를 안 보고 넣으면 그 센터로 들어가던 것 — 학생 걷기 12-23). 센터가 하나뿐인 계정은 그 센터
  const center = o.one || cens.length === 1 ? first : "";
  return { via: o.via, one: !!o.one, lines: fresh({ one: !!o.one, center: first }), center,
    sci: !!o.sci && admWs(app) && newRegOk(app), year: admYearOf(null), year0: admYearOf(null), view: o.year ?? "", yearSet: false, // 보던 명단의 학년도를 처음 값으로 쓰지 않음 — 넣는 화면에 따라 학년도가 달라지던 것(찾기 시험 여섯째 3절)
    work: app.ws === "yonsei" ? "manage" : o.work ?? (app.route.q.w === "record" ? "record" : "manage"), busy: false, note: "", alive: true, schools: o.schools ?? [], lost: new Set(), prog: "", part: false };
}
/** 학년(또는 중1 입학 연도)을 고르면 입시 학년도도 그 학년에 맞춘다(중3 = 다음 학년도, 총괄 12-25). 학년도를 사람이 고친 뒤에는 그대로.
 *  학년도는 창에 하나라 [여러 명] 탭은 쓴 줄의 학년이 모두 같을 때만 맞추고, 학년이 없거나 섞이면 처음 값 */
const entryAt = (l: Line): number | null => (/^\d{4}$/.test(l.entry.trim()) ? Number(l.entry) : entryOf(l.grade, gradeYear()));
function followGrade(F: BulkState): void {
  if (F.yearSet) return;
  const es = [...new Set(F.lines.map(entryAt).filter((x) => x !== null))];
  F.year = es.length === 1 ? admYearOf(es[0]) : F.year0;
}
/** 넣기 전에 알릴 것: 고른 학년도가 학년으로 정한 학년도와 다른 줄(여러 명 탭에서 학년이 섞였을 때 · 손으로 고쳤을 때) · 보던 명단과 다른 학년도 */
function yearNotes(F: BulkState): TemplateResult {
  const off = F.lines.map((l, i) => ({ who: l.name.trim() || `${i + 1}번째 줄`, e: entryAt(l) })).filter((x) => x.e !== null && admYearOf(x.e) !== F.year);
  return html`${off.length ? html`<div class="callout al-in" role="status" data-testid="year-off" style="margin:8px 0"><span>학년으로 정한 학년도와 다릅니다: ${off.slice(0, 5).map((x) => `${x.who} ${admYearOf(x.e)}학년도`).join(" · ")}${off.length > 5 ? ` 외 ${off.length - 5}명` : ""}. 이대로 등록하면 모두 <b>${F.year}학년도</b>로 들어갑니다. 학년이 다르면 나눠서 등록하세요.</span></div>` : nothing}${admYearAway(F.view, F.year, F.one ? "이 학생은" : "이 학생들은")}`;
}
/** 쓴 것이 있는가(닫기 물음 — 두 탭 어느 쪽이든). 입시 칸은 입시 등록을 켜 칸이 보일 때만 센다(검수 7) */
export const bulkDirty = (F: BulkState): boolean => F.lines.some((l) => !blank(l) || !!(l.sp.trim() || l.pp.trim() || l.entry.trim() || l.memo.trim()) || (F.one && F.sci && admFilled(l)));

type Done = (saved: number, sci: boolean, finished: boolean, made: RegStudent[]) => void;
/** done: 한 명이라도 저장한 뒤(명단 새로 불러오기는 부르는 쪽) — 저장한 사람 수·입시 등록 여부·표가 다 비었는지(다 비면 창을 닫음).
 *  body = 창 본문(.db 안), foot = 아래 줄(.df — [취소]·[등록], 줄이 늘어도 늘 보임 · 검수 7) */
export function bulkForm(app: App, F: BulkState, done: Done, cancel: () => void): { body: TemplateResult; foot: TemplateResult; submit: () => void } {
  const cens = newCenters(app, F.via), oneCenter = centersOf(app).length <= 1, noCenter = cens.length === centersOf(app).length;
  const canReg = newRegOk(app), fo = app.ws === "yonsei", admOk = admWs(app), admEd = admEdit(app);
  const cn = (id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "센터 없음";
  const redraw = () => app.redraw();
  const add = (n: number) => { for (let i = 0; i < n; i++) F.lines.push(line()); redraw(); };
  const del = (l: Line) => { if (F.lines.length > 1) F.lines = F.lines.filter((x) => x !== l); else Object.assign(l, line(), { key: l.key }); followGrade(F); redraw(); markLong(document.querySelector('[role="table"][aria-label="등록할 학생"]')); };
  const fld = (l: Line, k: "name" | "school") => (e: Event) => { l[k] = (e.target as HTMLInputElement).value; if (l.msg && !l.same) { l.msg = ""; redraw(); } };
  // 한 명 탭: 꼭 쓸 칸(이름·학교·학년·센터) 아래에 나머지 칸을 다 보이게(접지 않음). 입학 연도는 비우면 학년으로 셈(그 값을 흐린 글로 보임)
  const txt = (l: Line, k: "sp" | "pp" | "entry" | "memo") => (e: Event) => { l[k] = (e.target as HTMLInputElement).value; if (k === "entry") { followGrade(F); redraw(); } };
  const more = (l: Line) => html`<div style="flex:1 1 100%;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:6px var(--sp-3);margin-top:var(--sp-2)">
      <label class="fld"><span>학생 연락처</span><input type="tel" placeholder="010-0000-0000" aria-label="학생 연락처" data-max="30" .value=${live(l.sp)} @input=${txt(l, "sp")}></label>
      <label class="fld"><span>학부모 연락처</span><input type="tel" placeholder="010-0000-0000" aria-label="학부모 연락처" data-max="30" .value=${live(l.pp)} @input=${txt(l, "pp")}></label>
      <label class="fld"><span>중1 입학 연도</span><input aria-label="중1 입학 연도" type="number" min="2000" max="2100"
        placeholder=${String(entryOf(l.grade, gradeYear()) ?? "")} .value=${live(l.entry)} @input=${txt(l, "entry")}><small class="note">비우면 학년으로 셈</small></label>
      <label class="fld" style="grid-column:1/-1"><span>메모</span><textarea ${grow()} aria-label="메모" data-max="2000" .value=${live(l.memo)} @input=${txt(l, "memo")}></textarea></label>
    </div>`;
  const adm = (l: Line) => {
    const bad = (k: Line["admBad"]) => (l.admBad === k ? "true" : "false");
    const inp = (lab: string, k: "tgt" | "gif" | "tch", max: number, list = "") => html`<label class="fld"><span>${lab}</span>
      <input aria-label=${lab} aria-invalid=${bad(k)} data-max=${max} list=${list} .value=${live(l[k])} @input=${txt2(l, k)}></label>`;
    // 고르기 칸은 option 마다 ?selected — 칸이 다시 그려져도(입시 등록 껐다 켜기·탭 오가기) 보이는 값 = 보내는 값(검수 1, foreign_pass.ts 와 같은 방법)
    const sel = (lab: string, k: "tgt" | "cls", opts: [string, string][]) => html`<label class="fld"><span>${lab}</span>
      <select class="sel" aria-label=${lab} aria-invalid=${bad(k)} .value=${live(l[k])} @change=${txt2(l, k)}>${opts.map(([v, t]) => html`<option value=${v} ?selected=${l[k] === v}>${t}</option>`)}</select></label>`;
    const ref = html`<label style="display:flex;gap:6px;align-items:center;grid-column:1/-1"><input type="checkbox" aria-label="참고용 학생" aria-invalid=${bad("ref")} .checked=${live(l.ref)}
      @change=${refPick(fo, (on) => { l.ref = on; })}>참고용 학생(목록 맨 뒤, 링크·문자 없음)</label>`;
    const inScope = admCenterOk(app, centerOf(F, l));
    return html`<div role="group" aria-label="지원학교 · 담당" style="flex:1 1 100%;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:6px var(--sp-3);margin-top:var(--sp-2);padding-top:var(--sp-2);border-top:1px dashed var(--line)">
      <b style="grid-column:1/-1">지원학교 · 담당${admEd && inScope ? html` <small class="note">비워도 됩니다(나중에 지원·합격 표의 [고치기]에서 고침)</small>` : nothing}</b>
      ${l.admErr ? html`<div role="alert" style="grid-column:1/-1;color:var(--bad);font-size:var(--fs-s)">${l.admErr}</div>` : nothing}
      ${!admEd ? html`<span class="note" style="grid-column:1/-1">지원학교 · 담당을 넣으려면 입시 입력 권한이 필요합니다.</span>`
        : !inScope ? html`<span class="note" style="grid-column:1/-1">이 센터 학생의 지원학교 · 담당을 넣으려면 그 센터 입시 권한이 필요합니다.</span>`
        : fo ? html`${F.schools.length ? sel("지원학교", "tgt", [["", "미정(아직 정하지 않음)"], ...F.schools.map((s): [string, string] => [s, s])]) : inp("지원학교", "tgt", 60)}
          ${inp("담당 선생님", "tch", 40)}${sel("학급", "cls", [["", "미정"], ...FO_CLASSES.map((c): [string, string] => [c, c])])}${ref}`
        : html`${inp("영재학교 지원학교", "gif", 60, "reg-adm-schools")}${inp("과학고 지원학교", "tgt", 60, "reg-adm-schools")}
          <datalist id="reg-adm-schools">${F.schools.map((s) => html`<option value=${s}></option>`)}</datalist>${ref}`}
    </div>`;
  };
  /** 읽지 못한 칸 알림(붙여넣기)은 사람이 고르면 지운다. 돌려줌 = 지웠는지 */
  const clearMsg = (l: Line) => { const had = !!l.msg && !l.same; if (had) l.msg = ""; return had; };
  const txt2 = (l: Line, k: "tgt" | "gif" | "tch" | "cls") => (e: Event) => { l[k] = (e.target as HTMLInputElement | HTMLSelectElement).value; if (l.admBad === k) { l.admBad = ""; l.admErr = ""; } };
  // 엑셀 표 붙여넣기(bulkpaste.ts): 붙여넣은 칸부터 줄마다 나눠 넣음. 저장 중에는 막음
  const paste = (i: number) => (e: ClipboardEvent) => { if (F.busy) { e.preventDefault(); return; } void pasteStudents(e, { lines: () => F.lines, at: i, one: F.one, centers: cens, sole: oneCenter, more: line, after: () => { followGrade(F); redraw(); } }); };
  // 줄의 센터 칸. [한 명] 탭은 이것 하나(이름 '센터', 빈 값 = 센터 없음 — 전체 센터 권한일 때만), [여러 명] 탭은 빈 값 = 기본 센터. 보이는 값 = 보내는 값(option 마다 ?selected)
  const ctrSel = (l: Line, lab: string, st = "flex:0 1 130px;margin:0;min-width:0") => html`<select class="sel" data-pc="center" aria-label=${lab} style=${st} .value=${live(l.center)} @change=${(e: Event) => { l.center = (e.target as HTMLSelectElement).value; if (F.sci || clearMsg(l)) redraw(); }}>
      ${F.one ? (noCenter ? html`<option value="" ?selected=${!l.center}>(센터 없음)</option>` : nothing) : html`<option value="" ?selected=${!l.center}>${F.center && F.center !== NO_CENTER ? `위와 같음(${cn(Number(F.center))})` : "위와 같음"}</option>`}
      ${cens.map((c) => html`<option value=${String(c.id)} ?selected=${l.center === String(c.id)}>${c.name}</option>`)}</select>`;
  const gradeSel = (l: Line, i: number, st = "flex:0 1 110px;margin:0") => html`<select class="sel" data-pc="grade" aria-label=${`${i + 1}번째 줄 학년`} style=${st} .value=${live(l.grade)} @change=${(e: Event) => { l.grade = (e.target as HTMLSelectElement).value; followGrade(F); if (clearMsg(l) || F.one || F.sci) redraw(); }}>
          ${GRADES.map(([v, t]) => html`<option value=${v} ?selected=${l.grade === v}>${t}</option>`)}</select>`;
  // [한 명] 탭의 꼭 쓸 칸: 아래 칸들(연락처·입학 연도·메모)처럼 칸마다 위에 이름(이름·학교만 흐린 글이던 것, 맨 위 빈 구분선 없음 — 항목 117 S3). 칸 이름(aria-label)은 [여러 명] 탭과 같음
  const oneCore = (l: Line, i: number) => html`<div style="flex:1 1 100%;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:6px var(--sp-3)">
      <label class="fld"><span>이름 *</span><input data-pc="name" aria-label=${`${i + 1}번째 줄 이름`} data-max="40" .value=${live(l.name)} @input=${fld(l, "name")}></label>
      <label class="fld"><span>학교</span><input data-pc="school" aria-label=${`${i + 1}번째 줄 학교`} data-max="40" .value=${live(l.school)} @input=${fld(l, "school")}></label>
      <label class="fld"><span>학년</span>${gradeSel(l, i, "margin:0")}</label>
      ${oneCenter ? nothing : html`<label class="fld"><span>센터</span>${ctrSel(l, "센터", "margin:0;min-width:0")}</label>`}
    </div>`;
  const sameText = (s: Same) => `${shownName(s)}${s.school_name ? ` · ${s.school_name}` : ""} · ${cn(s.center_id)}`;
  const submit = () => void send(app, F, done);
  // 답을 기다리는 동안은 칸을 모두 막는다(들어간 줄이 빠지며 아래 줄이 올라와, 치던 글이 다른 학생 것이 되던 것)
  const body = html`<div class="card" aria-label="여러 명 등록"><div class="cb"><fieldset ?disabled=${F.busy} style="display:contents">
    ${F.one ? nothing : html`<p class="note" style="margin:0 0 10px">${oneCenter ? "이름만 꼭 넣으면 됩니다." : "센터와 줄마다 이름은 꼭 넣습니다."} 빈 줄은 건너뜁니다. 엑셀 표(이름 · 학교 · 학년${oneCenter ? "" : " · 센터"} 차례)를 복사해 첫 이름 칸에 붙여넣으면 줄마다 나뉘어 들어갑니다.</p>`}
    ${F.one && !oneCenter ? nothing : html`<div style="display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;margin-bottom:10px">
      ${oneCenter ? html`<label style="display:flex;gap:6px;align-items:center"><b style="white-space:nowrap">센터</b>
        <input aria-label="센터" style="max-width:200px;margin:0" .value=${live(cn(F.center ? Number(F.center) : null))} disabled></label>` : F.one ? nothing : html`<label style="display:flex;gap:6px;align-items:center"><b style="white-space:nowrap">모두 이 센터로 *</b>
        <select class="sel" aria-label="모두 이 센터로" style="max-width:200px;margin:0" .value=${live(F.center)} @change=${(e: Event) => { F.center = (e.target as HTMLSelectElement).value; F.note = ""; redraw(); }}>
          <option value="" disabled ?selected=${!F.center}>고르세요</option>
          ${noCenter ? html`<option value=${NO_CENTER} ?selected=${F.center === NO_CENTER}>(센터 없음)</option>` : nothing}
          ${cens.map((c) => html`<option value=${String(c.id)} ?selected=${F.center === String(c.id)}>${c.name}</option>`)}</select></label>
        <span class="note">줄마다 센터를 따로 고르지 않으면 이 센터로 등록합니다.</span>`}
    </div>`}
    ${admOk ? html`<div style="display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;margin-bottom:4px">
        <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" aria-label=${`${fo ? "외고·국제고" : "영재학교·과학고"} 입시 등록까지 함께`} .checked=${live(F.sci)} ?disabled=${!canReg}
          @change=${(e: Event) => { F.sci = (e.target as HTMLInputElement).checked; redraw(); }}><b>${fo ? "외고·국제고" : "영재학교·과학고"} 입시 등록까지 함께</b></label>
        ${F.sci ? html`<label style="display:flex;gap:6px;align-items:center">입시 학년도
          ${admYearSel({ value: F.year, style: "width:auto", onChange: (v) => { F.year = v; F.yearSet = true; redraw(); } })}</label>
          ${fo ? nothing : html`<label style="display:flex;gap:6px;align-items:center;white-space:nowrap">입시 구분<select class="sel" aria-label="입시 구분" style="margin:0" .value=${live(F.work)} @change=${(e: Event) => { F.work = (e.target as HTMLSelectElement).value as "manage" | "record"; redraw(); }}>
            <option value="manage">입시 관리(생기부 + 자소서·면접·합불·링크)</option><option value="record">생기부 진단만</option></select></label>`}` : nothing}
        ${canReg ? nothing : html`<span class="note">${NEW_REG_WHY}</span>`}
      </div>${F.sci ? yearNotes(F) : nothing}` : nothing}
    <div role="table" aria-label="등록할 학생" style="display:flex;flex-direction:column;gap:6px">
      ${repeat(F.lines, (l) => l.key, (l, i) => html`<div role="row" @paste=${paste(i)} style=${`display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 0${F.one ? "" : ";border-top:1px solid var(--line)"}`}>
        ${F.one ? oneCore(l, i) : html`<input data-pc="name" aria-label=${`${i + 1}번째 줄 이름`} placeholder="이름 *" data-max="40" style="flex:1 1 120px;min-width:0" .value=${live(l.name)} @input=${fld(l, "name")}>
        <input data-pc="school" aria-label=${`${i + 1}번째 줄 학교`} placeholder="학교" data-max="40" style="flex:1 1 140px;min-width:0" .value=${live(l.school)} @input=${fld(l, "school")}>
        ${gradeSel(l, i)}
        ${oneCenter ? nothing : ctrSel(l, `${i + 1}번째 줄 센터`)}`}
        ${F.one ? nothing : html`<button class="btn sm" type="button" aria-label=${`${i + 1}번째 줄 삭제`} title="이 줄 삭제" @click=${() => del(l)}>✕</button>`}
        ${admBox(app, F) ? adm(l) : nothing}
        ${F.one ? more(l) : nothing}
        ${l.msg && !F.one ? html`<div role="status" style="flex:1 1 100%;color:var(--bad);font-size:var(--fs-s)">${l.msg}</div>` : nothing}
        ${l.same ? html`<div style="flex:1 1 100%;display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:var(--fs-s)">
          <span>같은 학생으로 보입니다: <b>${sameText(l.same)}</b>. 어떻게 할까요?</span>
          ${([["existing", "이미 있는 학생으로(새로 만들지 않음)"], ["new", `이름이 같은 다른 학생으로 새로(이름 뒤 번호 ${l.next_no})`], ["skip", "빼기"]] as const).map(([v, t]) => html`
            <label style="display:flex;gap:4px;align-items:center"><input type="radio" name=${`same-${l.key}`} .checked=${live(l.choice === v)} @change=${() => { l.choice = v; redraw(); }}>${t}</label>`)}
          ${unputNote(l) ? html`<span class="note" style="flex:1 1 100%" data-testid="same-unput">${unputNote(l)}</span>` : nothing}
        </div>` : nothing}
      </div>`)}
    </div>
    ${F.note ? html`<div role=${F.part ? "alert" : "status"} style="margin-top:8px;color:var(--bad)">${F.note}</div>` : nothing}
    ${F.one ? nothing : html`<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px">
      <button class="btn" type="button" @click=${() => add(1)}>+ 1줄</button>
      <button class="btn" type="button" @click=${() => add(5)}>+ 5줄</button></div>`}
  </fieldset></div></div>`;
  const foot = html`<button class="btn" type="button" @click=${cancel}>취소</button>
      <button class="btn pri" type="button" ?disabled=${F.busy} @click=${submit}>${F.busy ? `등록 중…${F.prog && ` ${F.prog}`}` : "등록"}</button>`;
  return { body, foot, submit };
}

/** 한 명 탭에서 답을 못 받은 뒤 이름이 달라짐 — 이름을 고친 것인지 다른 학생인지 화면은 모른다. "" = 취소 */
const askFix = (was: string, now: string) => new Promise<"fix" | "new" | "">((ok) => {
  let v: "fix" | "new" | "" = "";
  openChoice("앞서 보낸 학생을 고칠까요?", (close) => {
    const go = (x: typeof v) => () => { v = x; close(); };
    return html`<div class="db">앞서 [등록]을 눌렀을 때 답을 받지 못했습니다. 그때 보낸 '${was}' 학생이 이미 명단에 들어갔을 수 있습니다.<br>이름을 고친 것이면 [앞 학생 고치기]를, 다른 학생이면 [새로 넣기]를 누르세요.</div>
      <div class="df"><button class="btn" type="button" @click=${close}>취소</button><div class="sp"></div>
      <button class="btn" type="button" @click=${go("new")}>'${now}' 새로 넣기</button>
      <button class="btn pri" type="button" @click=${go("fix")}>앞 학생 고치기</button></div>`;
  }, { size: "s", leave: null, onClose: () => ok(v) });
});

/** 서버가 한 번에 받는 줄 수(areas/students/actions.ts BULK_MAX) */
const MAX = 100;
/** 나눠 보낼 묶음. 답을 못 받은 줄(was)은 저희끼리 맨 앞 묶음 — 고치지 않았으면 앞과 똑같은 요청이 되어, 답이 오면 앞 요청이 어떻게 됐는지도 안다(붉은 줄이 걷힘) */
export function bulkGroups<T>(rows: T[], was: (r: T) => boolean): T[][] {
  const cut = (L: T[]) => Array.from({ length: Math.ceil(L.length / MAX) }, (_, i) => L.slice(i * MAX, (i + 1) * MAX));
  return [...cut(rows.filter(was)), ...cut(rows.filter((r) => !was(r)))];
}
const NO_ANSWER = "답을 받지 못해 들어갔는지 모릅니다. [등록]을 다시 누르면 확인하고, 이미 들어갔으면 두 번 넣지 않습니다.", NOT_SENT = "아직 보내지 않았습니다.";
/** 줄 묶음을 사람이 찾을 수 있게: '가' ~ '나' 100줄 */
const span = (L: { name: string }[]) => (L.length > 1 ? `'${L[0]!.name || "(이름 없음)"}' ~ '${L.at(-1)!.name || "(이름 없음)"}' ${L.length}줄` : `'${L[0]!.name || "(이름 없음)"}' 1줄`);

async function send(app: App, F: BulkState, done: Done): Promise<void> {
  if (F.busy) return;
  F.note = "";
  const sendL = F.lines.filter((l) => !blank(l) && l.choice !== "skip");
  if (!sendL.length) { F.note = "이름을 한 명 이상 입력하세요."; app.redraw(); return; }
  if (!F.one && !F.center && sendL.some((l) => !l.center)) { F.note = "위의 [모두 이 센터로]에서 센터를 고르세요. 줄마다 따로 고르지 않은 학생은 그 센터로 등록합니다."; app.redraw(); return; }
  if (sendL.some((l) => l.same && !l.choice)) { F.note = "같은 학생으로 보이는 줄을 어떻게 할지 먼저 고르세요."; app.redraw(); return; }
  const y = Number(F.year);
  if (F.sci && (!Number.isInteger(y) || y < 2000 || y > 2100)) { F.note = "입시 학년도를 확인하세요(예: 2028)."; app.redraw(); return; }
  if (sendL.some((l) => l.entry.trim() && !/^\d{4}$/.test(l.entry.trim()))) { F.note = "중1 입학 연도를 확인하세요(예: 2024)."; app.redraw(); return; }
  const one = F.one ? sendL[0]! : null, name = one?.name.trim() ?? "";
  if (one?.was && one.was !== name && one.fix !== name) {
    const a = await askFix(one.was, name);
    if (!a) { app.redraw(); return; }
    if (a === "new") Object.assign(one, { lk: lostKeys(KEYS), admSent: false, was: "" }); else one.fix = name; // 새로 = 앞 열쇠를 보내지 않음(앞 학생은 그대로)
  }
  const admOn = admBox(app, F) && admEdit(app), fo = app.ws === "yonsei";
  const now = gradeYear(); // 학년은 3월에 오름(shared/core/grade.ts — 학생 화면 머리의 학년과 같은 셈)
  const pays = new Map<Line, unknown>(); // 줄마다 보내는 내용(열쇠의 짝) — 줄 번호가 들어 있어 같은 이름 두 줄이 한 열쇠를 쓰지 않는다
  const redo: string[] = [], redoN: string[] = []; // 답을 못 받은 뒤 고친 줄의 열쇠 · 이름
  const rows = sendL.map((l) => {
    const c = centerOf(F, l);
    const row = {
      key: l.key, name: l.name.trim(), school_name: l.school.trim(), entry_year: l.entry.trim() ? Number(l.entry) : entryOf(l.grade, now), center_id: c ? Number(c) : null,
      ...(l.sp.trim() || l.pp.trim() || l.memo.trim() ? { student_phone: l.sp.trim(), parent_phone: l.pp.trim(), memo: l.memo.trim() } : {}),
      ...(l.same && l.choice === "existing" ? { existing_id: l.same.id } : {}),
      ...(l.same && l.choice === "new" ? { name_no: l.next_no } : {}),
      ...(admOn && (admFilled(l) || l.admSent) && admCenterOk(app, c) ? { adm: fo ? { target_school: l.tgt.trim(), teacher_name: l.tch.trim(), class_group: l.cls, is_reference: l.ref }
        : { target_school: l.tgt.trim(), gifted_school: l.gif.trim(), is_reference: l.ref } } : {}),
    };
    const pay = { ...row, ...(F.sci ? { y, work: F.work } : {}) }, k = l.lk.of(pay);
    pays.set(l, pay);
    if (k.was_keys) { redo.push(l.key); redoN.push(row.name); }
    return { ...row, ...(F.one ? k : { client_key: k.client_key }) }; // 한 명: 앞서 들어간 학생을 고침 · 여러 명: 어느 줄이 어느 학생인지 알 수 없어 아래에서 물음
  });
  if (!F.one && redo.length && !await ask("앞서 보낸 등록을 먼저 확인할까요?", `앞서 [등록]을 눌렀을 때 답을 받지 못했습니다. 그때 보낸 학생이 이미 명단에 들어갔을 수 있습니다. 그 뒤에 고친 줄 ${redo.length}개(${redoN.slice(0, 5).join(", ")}${redo.length > 5 ? " …" : ""})를 등록하면 고치기 전 학생과 고친 학생이 둘 다 남을 수 있습니다. 학생 목록에서 먼저 확인해 주세요.`, "그대로 등록")) { app.redraw(); return; }
  const sci = F.sci, ws = app.ws;
  const skipped = F.lines.filter((l) => l.choice === "skip").length, groups = bulkGroups(rows, (w) => F.lost.has(w.client_key) || redo.includes(w.key));
  const used = new Set(rows.flatMap((w) => [w.client_key, ...("was_keys" in w ? w.was_keys ?? [] : [])])), past = [...F.lost].filter((k) => !used.has(k)).slice(-500); // 고치거나 뺀 줄 · [새로 넣기]로 남겨 둔 앞 학생(서버는 한 번에 500개까지)
  let saved = 0, lastId = "", fixed = "", also = "", stop = "", at = 0;
  const made: RegStudent[] = [], picked: Picked[] = []; // picked = '이미 있는 학생으로'(새로 만들지 않음 — 등록한 수와 따로 말한다)
  const news = () => saved - picked.length, says = () => pickedText(picked, sci ? y : null);
  F.busy = true;
  for (const [i, g] of groups.entries()) {
    F.prog = groups.length > 1 ? `${at} / ${rows.length}명` : ""; app.redraw();
    const ask1 = i ? [] : past; // 앞서 답을 못 받은 것은 첫 묶음에 한 번만 묻는다
    try {
      const r = await api<{ results: Result[]; past?: { id: string; name: string }[] }>("studentBulkSave", { rows: g, sci, ...(ask1.length ? { past_keys: ask1 } : {}), ...(F.via ? { via: F.via } : {}), ...(sci ? { school_year: y, adm_work: F.work } : {}) });
      for (const k of [...ask1, ...g.flatMap((w) => [w.client_key, ...("was_keys" in w ? w.was_keys ?? [] : [])])]) F.lost.delete(k);
      if (r.past?.length) also = ` 앞서 답을 못 받은 등록도 들어가 있습니다: ${r.past.slice(0, 5).map((x) => x.name).join(", ")}${r.past.length > 5 ? ` 외 ${r.past.length - 5}명` : ""}. 잘못 들어간 학생이면 학생 화면에서 [명단에서 빼기]를 누르세요.`;
      const by = new Map(r.results.map((x) => [x.key, x]));
      F.lines = F.lines.filter((l) => {
        if (l.choice === "skip") return false;
        const x = by.get(l.key);
        if (!x) return !blank(l);
        if (x.result === "saved" || x.result === "existing") {
          saved++; lastId = x.id ?? "";
          const w = g.find((rw) => rw.key === l.key)!;
          l.lk.done(pays.get(l));
          if (x.result === "existing") picked.push({ name: w.name, lost: unput(l), sci: !!x.sci });
          if (x.fixed !== undefined) fixed = `앞서 보낸 등록이 이미 들어가 있어, 새로 만들지 않고 그 학생을 고쳤습니다${x.fixed === w.name ? "" : `(${x.fixed} → ${w.name})`}.`;
          made.push(x.result === "existing" && l.same ? { ...l.same, entry_year: null } : { id: lastId, name: w.name, name_no: l.choice === "new" ? l.next_no : 0, school_name: w.school_name, center_id: w.center_id, entry_year: w.entry_year });
          return false;
        }
        l.same = x.result === "same" ? x.same ?? null : null;
        l.next_no = x.next_no ?? 0;
        l.choice = "";
        l.msg = x.result === "no_name" ? "이름 비어 있음" : x.result === "failed" ? x.message ?? "등록하지 못했습니다." : "";
        const ak = admKey(l.msg);
        l.admErr = g.find((rw) => rw.key === l.key && "adm" in rw) && ak !== null ? l.msg : ""; l.admBad = ak ?? "";
        return true;
      });
      at += g.length;
    } catch (e) {
      const sure = refused(e), keys = new Set(g.map((w) => w.key)), rest = groups.slice(i + 1).flat(), dim = g.some((w) => F.lost.has(w.client_key)) ? " 앞서 보낸 것이 들어갔는지는 아직 모릅니다." : ""; // dim = 답을 못 받은 줄을 다시 보냈는데 이번에는 막힘
      if (!sure) for (const w of g) F.lost.add(w.client_key);
      for (const [l, p] of pays) { if (!keys.has(l.key)) continue; l.lk.lost(p, sure); if (sure) continue; l.was = l.name.trim(); if (g.some((rw) => rw.key === l.key && "adm" in rw)) l.admSent = true; }
      stop = errMsg(e);
      // 나눠 보내다 멈춤: 들어간 수 · 모르는 줄 · 보내지 않은 줄을 표 아래에, 줄마다 까닭을 줄 아래에
      if (groups.length > 1 || F.part) {
        F.part = true;
        for (const l of F.lines) { if (keys.has(l.key)) l.msg = sure ? stop + dim : NO_ANSWER; else if (rest.some((w) => w.key === l.key)) l.msg ||= NOT_SENT; }
        stop = `${news() ? `${news()}명을 등록했고, 그다음에서 멈췄습니다. ` : "등록하다가 멈췄습니다. "}${sure ? `${stop} ${dim ? "들어갔는지 모르는 줄" : "등록되지 않은 줄"}: ` : "서버의 답을 받지 못했습니다(인터넷 연결을 확인해 주세요). 들어갔는지 모르는 줄: "}${span(g)}${rest.length ? ` · 아직 보내지 않은 줄: ${span(rest)}` : ""}. [등록]을 다시 누르면 남은 줄만 이어서 등록합니다${sure ? "" : "(이미 들어간 학생은 두 번 넣지 않음)"}.`;
      }
      break;
    }
  }
  F.prog = "";
  const hid = !F.via && parseRoute().menu === "students" ? unseenNew(app, made) : ""; // 학생 목록에서 연 창이면, 등록한 학생이 거른 조건에 가려질 때 그렇다고 알린다
  const left = F.lines.length, top = () => { if (F.alive && (F.part || groups.length > 1)) toast(F.note, "bad"); }; // 줄이 많으면 표 아래 글이 안 보인다 — 창 맨 위 오류 줄에도(표 아래 글이 보이면 그 줄은 숨음)
  if (stop) {
    F.note = stop + (picked.length ? ` ${says()}` : "") + also + hid; if (!F.alive) toast(`학생 등록: ${F.note}`, "bad", { away: true }); top();
    if (saved) done(saved, sci, false, made);
  } else if (!left) {
    // 한 명 등록 뒤에는 목록에 남고(보던 자리) 알림에 [학생 화면 열기](검수 8). 창이 이미 닫혔으면 알림만(창 쪽 자리를 쓰지 않음)
    const open = F.one && saved === 1 && lastId && can(app, "students", "viewer") && (!F.via || F.via === "admission") ? { label: "학생 화면 열기", run: () => { location.hash = href(ws, "students", lastId); } } : undefined;
    toast(`${[fixed || news() || !picked.length ? `${fixed || `${news()}명을 등록했습니다.`}${sci ? ` (입시 ${y}학년도 등록까지)` : ""}` : "", says()].filter(Boolean).join(" ")}${skipped ? ` 뺀 줄 ${skipped}개는 등록하지 않았습니다.` : ""}${also}${hid}`, "ok", { away: !F.alive, keep: skipped > 0 || !!fixed || !!also || picked.some((p) => p.lost.length > 0), ...(open ? { act: open } : {}) }); // 뺀 줄 · 넣지 않은 칸이 있으면 [닫기]까지 남김
    F.lines = fresh(F); F.part = false;
    done(saved, sci, true, made);
  } else {
    F.note = F.one && F.lines[0]?.msg ? F.lines[0].msg : saved ? `${[news() ? `${news()}명을 등록했습니다.` : "", says()].filter(Boolean).join(" ")} 표에 남은 ${left}줄은 등록되지 않았습니다(줄 아래 사유 확인).` : `등록한 학생이 없습니다. 표에 남은 ${left}줄의 줄 아래 사유를 확인하세요.`;
    F.note += also + hid; top();
    if (!F.alive) toast(F.note, saved ? "" : "bad", { away: true });
    if (saved) done(saved, sci, false, made);
  }
  F.busy = false; app.redraw();
}
