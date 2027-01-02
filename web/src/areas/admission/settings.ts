// 입시 › 생기부 진단 설정(관리만). 6-5.
// 원본: 생기부분석(7f88baf index.html 1199~1256) viewSettings — 카드 이름·안내 문구는 원본을 따른다(다르게 한 곳은 52번 4-6).
//   ① 목표 점수와 구간 기준(이미 만든 진단은 안 바뀌고 새 진단부터) ② AI 지시문 편집(저장 = 새 버전, 이전 버전으로 되돌리기 + 버전 이력).
//   원본의 센터 목록·비밀번호 변경은 W-HUB 의 다른 곳에 있어 안내만 한다. 숨긴 학생 표는 diaghidden.ts(생기부 목록에서만 숨김, 0030 · 항목 116 71번).
//   품질 1차: 머리의 [엑셀로 내보내기 (백업)] = 옛 과학고 CSV 백업(표 9종) — 서버 admBackup 이 시트 자료를 주고 공용 xlsx.ts 로 파일을 만든다(수업 영역 백업과 같은 장치·같은 단추 말).
//   6-8: 과학고 사이트 설정의 '과학고별 자소서 문항 및 글자수'·'문자 추가 안내' 카드를 이 화면 아래에 붙인다(sciset.ts — 설정 화면은 하나).
// 지시문 글은 이 화면에서만 받는다(관리 권한, 서버도 관리만). 고치는 중에 다른 화면으로 가면 저장하지 않은 글은 사라진다고 알린다.
// 저장 표시는 머리 오른쪽 끝 공용 saveState 하나(sciset.ts 의 SV). 목표·구간은 읽은 시각(base_at)을 보내 그새 다른 선생님이 저장했으면(409) 덮어쓰지 않고 서버 값을 다시 읽는다.
import "./tabs.css";
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../shared/core/api";
import { admHref, href } from "../../shared/core/route";
import { isAdmMenu } from "../../shared/core/admroute";
import { ask, dtcell, errMsg, toast, ymdhm } from "../../shared/ui/ui";
import { type DialogHandle, guardLeave, openDialog, savingLeave } from "../../shared/ui/dialog";
import { orgGo } from "../../shell/denied";
import { saveWait } from "../../shared/ui/leave_wait";
import { failHere } from "../../shared/ui/net";
import { downloadXlsx, type Sheet } from "../../shared/core/xlsx";
import { type App, can } from "../../shell/app";
import { deniedMain } from "../../shell/denied";
import { head } from "../../shell/layout";
import { refused } from "../../shared/ui/save_state";
import { rejected, sciSetCards, setSaveState, svSet } from "./sciset";
import { grow } from "../../shared/ui/textbox";
import { MORE, moreNote, typedMore } from "../../shared/ui/typed_more";
import { ciqSettingsTab } from "./common_iq";
import { isFo } from "./fowords";
import { hiddenReset, hiddenStudentsCard } from "./diaghidden";
import { admWide, targetAdd, wideNote } from "./wide";
import { kstStamp } from "../../shared/core/kst";
import { josa } from "../../shared/core/josa";
import { cameBack, newSeen } from "../../shell/fresh";
import { behind } from "../../shared/ui/behind";

interface Cut { min: number | null; label: string }
interface PromptRow { key: string; name: string; version: number; created_at: string | null; chars: number; by_name: string }
interface Scoring { target: number; cutoffs: Cut[] }
/** scoring = null: 작업공간 B(외고·국제고) — 400점 목표·구간이 없음(7단계) */
interface SettingsResp { ai?: boolean; scoring: Scoring | null; scoring_saved: boolean; scoring_at: string | null; prompts: PromptRow[] }
interface Hist { version: number; created_at: string; note: string; chars: number; by_name: string }
interface PromptResp { key: string; name: string; version: number; current: number; content: string; history: Hist[] }

const S = {
  ws: "", data: null as SettingsResp | null, err: "", loading: false, seq: 0,
  target: "", cuts: [] as { min: string; label: string }[], sMsg: "", sOk: false, sBusy: false,
  /** 작업공간 B 면접 설정 갈래: 예상질문 지시문 · 공통면접질문(공통과제는 면접 왼쪽 '공통과제' 줄로 옮김 — #163 검수 D1) */
  tab: "base" as "base" | "ciq",
  /** 다른 화면에서 [공통면접질문] 갈래로 바로 올 때 한 번 쓰는 표시(openCiqTab) */
  nextTab: "" as "" | "ciq",
  /** 지금 연 설정 갈래(메뉴) — '' = 아직 */
  part: "" as SetPart | "",
  key: "pdf", p: null as PromptResp | null, text: "", note: "", pMsg: "", pOk: false, pBusy: false, pErr: "",
};
/** 지금 버전을 열어 두고 글을 고쳤는데 저장하지 않음 */
const dirty = () => !!S.p && S.p.version === S.p.current && S.text !== S.p.content;
// 다른 화면을 열 때(주소의 ? 앞이 바뀜)·새로 고침·로그아웃: 고친 지시문이 있으면 공용 물음(dialog.ts guardLeave — 창과 같은 말·같은 순서, 기록도 거기서 되돌림)
const pathOf = (h: string) => h.split("?")[0];
guardLeave({ dirty, leaves: (old, now) => pathOf(old) !== pathOf(now), discard: () => { if (S.p) S.text = S.p.content; },
  msg: "저장하지 않은 AI 지시문이 있습니다. 옮기면 고친 내용이 없어집니다." });
// 목표 점수 · 구간 기준도 같은 물음(보내는 중이면 답을 기다린다)
const SW = saveWait();
const typing = (): boolean => !!S.data?.scoring && JSON.stringify([S.target, S.cuts]) !== JSON.stringify(cellsOf(S.data.scoring));
guardLeave({ dirty: typing, leaves: (old, now) => pathOf(old) !== pathOf(now),
  discard: () => { if (S.data?.scoring) putScoring(S.data.scoring); SW.drop(); }, saving: SW.now, msg: "저장하지 않은 목표 점수 · 구간 기준이 있습니다. 옮기면 고친 내용이 없어집니다." });

/** 늦게 온 답은 버린다: 기다리는 사이 작업공간을 바꿔 다른 요청이 나갔으면 번호가 다르다(입시 목록 state.ts loadList 와 같은 꼴) */
async function load(app: App): Promise<void> {
  const my = ++S.seq;
  S.loading = true;
  try {
    const d = await api<SettingsResp>("admSettings");
    if (my !== S.seq) return;
    if (S.ws !== app.ws) { S.loading = false; return; } // 작업공간만 바꾸고 설정은 아직 안 연 때: 이어 부를 지시문이 새 작업공간 것이 되므로 싣지 않는다(돌아오면 새로 부름)
    S.data = d; S.err = "";
    if (d.scoring) putScoring(d.scoring);
    // 이 갈래의 지시문만(지금 고른 것이 다른 갈래 것이면 첫 것)
    const mine = myPrompts();
    if (mine.length) await loadPrompt(app, mine.some((x) => x.key === S.key) ? S.key : mine[0].key);
  } catch (e) { if (my === S.seq) S.err = errMsg(e); }
  if (my !== S.seq) return;
  S.loading = false;
  app.redraw();
}
const SEEN = newSeen();
/** 다른 화면에 갔다가 돌아옴: 보이던 것은 둔 채 뒤에서 새로(그사이 다른 분이 고친 목표 점수 · 지시문). 쓰던 점수 · 구간이 있으면 쓰지 않는다. 지시문 글은 [고치기] 창이 열 때마다 새로 받는다 */
async function again(app: App): Promise<void> {
  const seq = S.seq, ws = S.ws, was = S.data;
  const d = await behind(() => api<SettingsResp>("admSettings", { ws }), () => S.seq === seq && S.ws === ws && S.data === was && !typing() && !S.sBusy && !S.pBusy);
  if (d) { S.data = d; if (d.scoring) putScoring(d.scoring); app.redraw(); }
}
/** 서버 기준 → 칸(문자열) */
function cellsOf(v: Scoring): [string, { min: string; label: string }[]] { return [String(v.target), v.cutoffs.map((c) => ({ min: c.min == null ? "" : String(c.min), label: c.label }))]; }
function putScoring(v: Scoring): void { [S.target, S.cuts] = cellsOf(v); }
/** 지시문 받기 요청 번호 — 메뉴·지시문을 빨리 바꾸면 늦게 온 앞 응답은 버린다(다른 설정에 보이고 그 열쇠로 저장되는 일 막기) */
let pSeq = 0;
/** 마지막으로 열려 한 지시문(실패하면 S.key 는 그대로라 [다시 시도]가 이것을 다시 부른다) */
let wantKey = "";
async function loadPrompt(app: App, key: string, version?: number): Promise<void> {
  S.pErr = ""; wantKey = key;
  const n = ++pSeq;
  try {
    const p = await api<PromptResp>("admPromptGet", { key, ...(version ? { version } : {}) });
    if (n !== pSeq || partOf(key) !== S.part) return;
    S.key = key; S.p = p; S.text = p.content; S.note = ""; S.pMsg = "";
  } catch (e) { if (n === pSeq) S.pErr = errMsg(e); }
  app.redraw(); pDlg?.redraw();
}

/** 한 번에 받기에 큰 경우 서버가 돌려주는 학년도별 크기(품질 2차 — 글은 자르지 않고 나눠 받게) */
interface SplitYear { school_year: number; mb: number; essay_mb: number; record_mb: number; fits: boolean; essay_fits: boolean; record_fits: boolean }
interface BackupResp { sheets?: Sheet[]; too_big?: boolean; size_mb?: number; limit_mb?: number; years?: SplitYear[] }
type Part = "essay" | "record";
const PART_KO: Record<Part, string> = { essay: "자소서 쪽", record: "생기부 쪽" };
const B = { busy: "", split: null as BackupResp | null };
/** 엑셀 백업(관리 권한만): 학생(연락처 포함, 원장님 12-28)·자소서·피드백·AI 결과·첨삭·예상질문·답·생기부 파일·진단·문항 설정. 내려받은 사람·시각은 서버가 기록.
 *  자료가 한도보다 크면 서버가 글 대신 학년도별 크기를 주고, 화면은 '학년도를 골라 나눠 내려받으세요' 카드에 나눠 받는 단추를 보인다 */
async function backup(app: App, pick?: { school_year: number; part?: Part }): Promise<void> {
  if (!pick && !await ask("엑셀로 내보내기", "입시 학생의 자소서·선생님 의견·예상질문 답·생기부 글자가 모두 들어간 엑셀 파일을 내려받습니다. 연락처(학생 · 학부모)가 들어 있는 파일입니다. 숨긴 생기부·진단도 '숨김' 표시를 달아 함께 들어갑니다. 내려받은 사람과 시각이 기록에 남습니다. 파일은 안전한 곳에 두고 다른 사람에게 보내지 마세요.", "내려받기")) return;
  const ws = app.ws;
  B.busy = pick ? `${pick.school_year}${pick.part ?? ""}` : "all"; app.redraw();
  try {
    const d = await api<BackupResp>("admBackup", pick ?? {});
    if (d.too_big) {
      if (app.ws === ws) B.split = d; // 그사이 작업공간을 옮겼으면 '학년도별로 내보내기' 카드를 그쪽에 띄우지 않음
      toast(`자료가 많아(약 ${d.size_mb}MB) 한 번에 내려받을 수 없습니다. 학년도를 골라 나눠 내려받으세요.`, "bad");
    } else {
      const tail = pick ? `_${pick.school_year}학년도${pick.part ? `_${PART_KO[pick.part].replace(" ", "")}` : ""}` : "";
      const name = `입시_백업_${kstStamp()}${tail}.xlsx`;
      downloadXlsx(name, d.sheets ?? []);
      toast(`${josa(name, "을")} 내려받습니다.`, "ok");
    }
  } catch (e) { toast(errMsg(e), "bad"); }
  B.busy = ""; app.redraw();
}

/** 나눠 받기 카드: 학년도마다 단추 하나, 그 학년도도 크면 '자소서 쪽'·'생기부 쪽' 두 단추 */
function splitCard(app: App): TemplateResult | typeof nothing {
  const d = B.split;
  if (!d?.years) return nothing;
  const btn = (label: string, pick: { school_year: number; part?: Part }) => {
    const key = `${pick.school_year}${pick.part ?? ""}`;
    return html`<button class="btn sm" ?disabled=${!!B.busy} @click=${() => void backup(app, pick)}>${B.busy === key ? "만드는 중…" : label}</button>`;
  };
  // 학년도 한 쪽도 한도보다 크면 이 화면에서는 더 나눌 수 없다 — 누가 봐도 할 일을 알게(다른 단추는 받고, 이 쪽은 관리 담당에게 알림)
  const tooBig = (part: Part, mb: number | undefined, sy: number, limit: number | undefined) => html`<span class="note">${PART_KO[part]}은 약 ${mb}MB로, 한 번에 받을 수 있는 ${limit}MB보다 커서 여기서는 받을 수 없습니다. 다른 단추는 그대로 받으세요. 이 쪽은 사이트 관리 담당에게 "${sy}학년도 ${PART_KO[part]} 백업이 커서 못 받는다"고 알려 주세요.</span>`;
  return html`<div class="card" aria-label="학년도별로 내보내기"><div class="cb">
    <h2 style="font-size:var(--fs-l);margin:0 0 6px">학년도별로 내보내기</h2>
    <p class="note" style="margin:0 0 10px">자료가 많아(약 ${d.size_mb}MB) 한 번에 내려받을 수 없습니다. 한 번에 ${d.limit_mb}MB까지 받을 수 있으니 <b>학년도를 골라 나눠 내려받으세요.</b>
      글은 자르지 않습니다. 생기부 파일·진단은 학생에 붙어 있어, 두 학년도에 등록된 학생은 두 파일 모두에 들어갑니다. 파일마다 연락처(학생 · 학부모)가 들어 있습니다.</p>
    <div style="display:flex;flex-direction:column;gap:6px">
      ${d.years.map((y) => html`<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
        <span style="min-width:150px">${y.school_year}학년도 (약 ${y.mb}MB)</span>
        ${y.fits ? btn(`${y.school_year}학년도 내려받기`, { school_year: y.school_year }) : html`
          ${y.essay_fits ? btn(`${PART_KO.essay} (약 ${y.essay_mb}MB)`, { school_year: y.school_year, part: "essay" }) : tooBig("essay", y.essay_mb, y.school_year, d.limit_mb)}
          ${y.record_fits ? btn(`${PART_KO.record} (약 ${y.record_mb}MB)`, { school_year: y.school_year, part: "record" }) : tooBig("record", y.record_mb, y.school_year, d.limit_mb)}`}
      </div>`)}
    </div>
    <div style="margin-top:10px"><button class="btn sm" @click=${() => { B.split = null; app.redraw(); }}>닫기</button></div>
  </div></div>`;
}

/** 설정을 일마다 나눈 곳(항목 117 PR 3, 설계 8-2·9-3) — 주소는 그대로 <메뉴>/settings, 연 메뉴가 곧 갈래.
 *  생기부 설정 = 목표 점수·구간 · 다른 곳에 있는 설정 · 생기부 AI 지시문 / 자소서 설정 = 자소서 문항·글자수 · 자소서 AI 지시문
 *  면접 설정 = 예상질문 AI 지시문(B: + 공통면접질문. 공통과제는 날마다 하는 일이라 면접 왼쪽 줄 — assignments.ts asgMain) / 지원·합격 설정 = 문자 추가 안내 · 입시 전체 백업(갈 곳이 없어 여기, 설계 9-3) */
export type SetPart = "record" | "essay" | "interview" | "apply";
export const SET_TITLE: Record<SetPart, string> = { record: "생기부 설정", essay: "자소서 설정", interview: "면접 설정", apply: "지원·합격 설정" };
/** AI 지시문이 어느 설정에 사는가(자소서 도움·점검 = 자소서, 예상질문 = 면접, 나머지 = 생기부) */
export const partOf = (k: string): SetPart => (k.startsWith("essay_") ? "essay" : k.startsWith("iq_") ? "interview" : "record");
const myPrompts = () => (S.data?.prompts ?? []).filter((x) => partOf(x.key) === S.part);

/** 면접 설정의 [공통면접질문] 갈래로 바로 보낸다(작업공간 B 예상질문·답 › 공통면접질문 보기 창의 [공통 질문 고치기] — 찾기 시험 12-17). 이미 면접 설정을 열어 둔 때도 그 갈래로 */
export function openCiqTab(): void { S.tab = "ciq"; S.nextTab = "ciq"; }

export function settingsMain(app: App): TemplateResult {
  const want: SetPart = isAdmMenu(app.route.menu) ? app.route.menu : "record";
  // 주소가 바뀐 뒤 hashchange 보다 먼저 다른 일이 다시 그려도, 고친 지시문이 있으면 그 갈래를 버리지 않는다(물음은 dialog.ts 가 — #163 확인 검수 N3)
  const part: SetPart = S.part && S.part !== want && dirty() ? S.part : want, title = SET_TITLE[part];
  if (!can(app, "admission", "admin")) return deniedMain({ kind: "perm", msg: `‘${title}’ 화면은 입시 관리 권한이 있는 분만 볼 수 있습니다. 필요하면 관리자에게 권한을 요청하세요.`, go: { href: admHref(app.ws), label: "학생 목록으로 가기" } });
  if (S.ws !== app.ws) { Object.assign(S, { ws: app.ws, data: null, err: "", p: null, part: "", loading: false }); S.seq++; pSeq++; B.split = null; svSet(""); }
  // 다른 갈래로 옮기면 그 갈래의 첫 지시문을 연다(고치던 글이 있으면 옮기기 전에 위 hashchange 가 묻는다)
  if (S.part !== part) {
    // 작업공간 B 면접 설정은 공통면접질문 갈래를 먼저(찾기 시험 390 '모두에게 묻는 면접 질문 고치기' 4번 → 3번, 총괄 결정 12-17). 예상질문 지시문은 옆 갈래
    S.part = part; S.tab = S.nextTab || (part === "interview" && isFo(app.ws) ? "ciq" : "base"); S.p = null; S.pMsg = ""; svSet(""); hiddenReset();
    const first = myPrompts()[0]?.key;
    if (first) { S.key = first; if (S.data) void loadPrompt(app, first); }
  }
  S.nextTab = "";
  const hd = head({ title, chips: html`<span class="hfacts">관리 권한</span>`, save: setSaveState() });
  const back = cameBack(SEEN, part);
  if (back && !S.data) S.err = "";
  if (!S.data && !S.loading && !S.err) void load(app);
  else if (back && S.data && !S.loading) void again(app);
  if (S.err) return html`${hd}<div class="content">${failHere(S.err, () => { S.err = ""; app.redraw(); })}</div>`;
  if (!S.data) return html`${hd}<div class="loading">불러오는 중…</div>`;
  const fo = app.ws === "yonsei", prompts = myPrompts().length ? promptCard(app) : nothing;
  if (part === "essay") return html`${hd}<div class="content">${sciSetCards(app, "essay")}${prompts}</div>`;
  if (part === "apply") return html`${hd}<div class="content adm-cards">${backupCard(app)}${splitCard(app)}${sciSetCards(app, "sms")}</div>`;
  if (part === "interview") {
    // 작업공간 B: 공통면접질문 갈래(54번 E-11). 공통과제(E-6)는 예전 이 탭에서 찾던 분께 옮긴 곳을 한 줄로 알린다
    if (!fo) return html`${hd}<div class="content">${prompts}</div>`;
    const tab = (k: typeof S.tab, l: string) => html`<button role="tab" aria-selected=${S.tab === k ? "true" : "false"} class=${S.tab === k ? "on" : ""} @click=${() => { S.tab = k; app.redraw(); }}>${l}</button>`;
    return html`${hd}<div class="content">
      <div class="kindbar" style="margin:0 0 12px"><div class="seg" role="tablist" aria-label="면접 설정 갈래">${tab("base", "예상질문 지시문")}${tab("ciq", "공통면접질문")}</div></div>
      ${S.tab === "ciq" ? ciqSettingsTab(app) : prompts}
    </div>`;
  }
  // 생기부 설정. 작업공간 B(외고·국제고, 7단계)는 400점 목표·구간 카드가 없다
  return html`${hd}<div class="content">
    <div class="grid2" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr));gap:14px;align-items:start">
      ${fo ? nothing : scoringCard(app)}
      ${elsewhereCard(app)}
    </div>
    ${hiddenStudentsCard(app)}
    ${prompts}
  </div>`;
}

/** 입시 전체 백업(지원·합격 설정 안 '입시 전체' 칸) */
function backupCard(app: App): TemplateResult {
  return html`<div class="card" aria-label="엑셀로 내보내기"><div class="ch"><h3>엑셀로 내보내기</h3></div><div class="cb">
    <p class="note" style="margin:0 0 10px">생기부·자소서·면접·지원·합격 네 메뉴의 자료를 한 엑셀 파일로 내려받습니다. 연락처(학생 · 학부모)가 들어 있는 파일입니다.</p>
    <button class="btn" ?disabled=${!!B.busy} @click=${() => void backup(app)}>${B.busy === "all" ? "만드는 중…" : "엑셀로 내보내기"}</button>
  </div></div>`;
}

function scoringCard(app: App): TemplateResult {
  const last = S.cuts.length - 1, wide = admWide(app);
  return html`<div class="card" aria-label="목표 점수 · 몇 점이면 무엇이라고 적을지"><div class="ch"><h3>목표 점수 · 몇 점이면 무엇이라고 적을지</h3></div><div class="cb">
    <p class="note" style="margin:0 0 10px">중3 1학기까지 400점 만점 · 새로 진단할 때부터 적용${S.data!.scoring_saved ? "" : " · 지금은 처음 값"}</p>
    <label class="fld"><span>목표 점수</span><input type="number" aria-label="목표 점수" style="max-width:140px" ?disabled=${!wide} .value=${live(S.target)} @input=${(e: Event) => { S.target = (e.target as HTMLInputElement).value; }}></label>
    <div class="fld" style="margin-top:10px"><span>몇 점 이상이면 어떤 글을 적을지. 마지막 줄은 나머지 전부입니다.</span>
      ${S.cuts.map((c, i) => html`<div class="cut-row">
        <input type="number" class="cut-min" aria-label=${`${i + 1}번째 구간 점수`} .value=${live(i === last ? "" : c.min)} ?disabled=${i === last || !wide} placeholder=${i === last ? "나머지" : ""}
          @input=${(e: Event) => { c.min = (e.target as HTMLInputElement).value; }}>
        <input class="cut-lab" aria-label=${`${i + 1}번째 구간 문구`} data-max="40" ?disabled=${!wide} .value=${live(c.label)} @input=${(e: Event) => { c.label = (e.target as HTMLInputElement).value; }}>
        ${wide && S.cuts.length > 2 && i !== last ? html`<button class="btn sm bad" aria-label=${`${i + 1}번째 구간 삭제`} title="이 줄 삭제" @click=${() => void cutDel(app, i)}>삭제</button>` : nothing}
      </div>`)}
      ${wide && S.cuts.length < 10 ? html`<button class="btn sm" style="margin-top:4px;justify-self:start;align-self:flex-start;width:auto" @click=${() => { S.cuts.splice(last, 0, { min: "", label: "" }); app.redraw(); }}>+ 1줄</button>` : nothing}
    </div>
    ${S.sMsg === MORE ? moreNote(true) : S.sMsg ? S.sOk ? html`<div class="note" role="status" style="margin-top:8px;color:var(--ok)">${S.sMsg}</div>`
      : html`<div class="callout al-in" role="alert" style="margin-top:8px">${S.sMsg}</div>` : nothing}
    ${wide ? html`<div style="margin-top:10px"><button class="btn pri" ?disabled=${S.sBusy} @click=${() => saveScoring(app)}>저장</button></div>` : wideNote("목표 점수와 구간 기준")}
  </div></div>`;
}
/** 구간 한 줄 삭제 — 묻고 뺀다(뺀 줄은 [저장]을 눌러야 서버에 반영) */
async function cutDel(app: App, i: number): Promise<void> {
  const c = S.cuts[i];
  if (!c || !await ask("구간 삭제", `${i + 1}번째 구간(${c.min === "" ? "점수 없음" : `${c.min}점 이상`} · ${c.label.trim() || "문구 없음"})을 삭제할까요? [저장]을 눌러야 반영됩니다.`, "삭제")) return;
  if (S.cuts[i] === c) S.cuts.splice(i, 1);
  app.redraw();
}
/** 목표·구간 저장(SV4): 읽은 시각(base_at, 아직 저장한 적 없으면 빈 글자)을 보낸다. 거절(403·409)되면 서버 기준을 다시 읽어 칸을 되돌리고 알린다(거절된 값을 칸에 남기지 않음) */
async function saveScoring(app: App): Promise<void> {
  const more = typedMore(() => [S.target, S.cuts]), ws = S.ws;
  /** 답을 기다리는 사이 다른 작업공간의 설정을 열었다 — 그쪽 값을 건드리지 않는다(돌아오면 새로 받음) */
  const other = (): boolean => { if (S.ws === ws) return false; S.sBusy = false; svSet(""); app.redraw(); return true; };
  S.sBusy = true; S.sMsg = ""; svSet("saving"); app.redraw(); pDlg?.redraw();
  const done = SW.start(), wait = SW.now();
  try {
    const last = S.cuts.length - 1, sent = S.cuts.map((c, i) => ({ min: i === last ? null : c.min === "" ? "" : Number(c.min), label: c.label }));
    const r = await api<{ scoring: Scoring; updated_at: string }>("admScoringSave", {
      target: S.target === "" ? "" : Number(S.target), base_at: S.data!.scoring_at ?? "",
      cutoffs: sent,
    });
    if (other()) { done(true); return; }
    // 저장하는 동안 더 고친 값은 칸에 그대로 둔다. [그래도 옮기기]로 떠났으면 칸에는 버리고 남은 앞 값이 있다 — 돌아와 새로 고친 것이 있을 때만(틀438)
    const kept = SW.now() === wait ? more() : typing();
    const moved = r.scoring.cutoffs.some((c, i) => i < last && String(c.min) !== String(Number(sent[i].min))); // 서버가 높은 점수부터 다시 세웠다
    if (!kept) putScoring(r.scoring);
    S.data!.scoring = r.scoring; S.data!.scoring_saved = true; S.data!.scoring_at = r.updated_at;
    S.sMsg = kept ? MORE : `저장했습니다.${moved ? " 점수가 높은 구간부터 차례를 바꿨습니다." : ""} 이후 진단부터 적용됩니다.`; S.sOk = true; svSet(kept ? "" : "saved", "목표 점수와 구간 기준을 저장했습니다."); done(true);
  } catch (e) {
    done(false); if (other()) return;
    S.sOk = false; svSet("failed", errMsg(e));
    if (rejected(e)) {
      if (S.data!.scoring) putScoring(S.data!.scoring); // 먼저 마지막으로 받은 서버 값으로(다시 읽기도 막혀도 거절된 값이 칸에 남지 않게)
      if ((e as ApiError).status === 409) try { const d = await api<SettingsResp>("admSettings"); Object.assign(S.data!, { scoring: d.scoring, scoring_saved: d.scoring_saved, scoring_at: d.scoring_at }); if (d.scoring) putScoring(d.scoring); } catch { /* 다시 읽기 실패 — 아래 안내만 */ }
      S.sMsg = (e as ApiError).status === 409 ? "다른 분이 목표 점수·구간 기준을 먼저 고쳤습니다. 덮어쓰지 않고 최신 기준을 다시 불러왔습니다. 확인한 뒤 다시 저장하세요." : errMsg(e);
    } else S.sMsg = errMsg(e);
  }
  S.sBusy = false; app.redraw();
}

/** 원본 설정의 센터 목록·숨긴 학생·비밀번호 변경 → W-HUB 에서는 다른 곳(안내만) */
function elsewhereCard(app: App): TemplateResult {
  const fo = app.ws === "yonsei", st = can(app, "students", "viewer");
  const row = (what: string, where: TemplateResult) => html`<li><b>${what}</b> → ${where}</li>`;
  return html`<div class="card" aria-label="다른 곳에 있는 설정"><div class="ch"><h3>다른 곳에 있는 설정</h3></div><div class="cb">
    <ul class="note" style="margin:0;padding-left:18px;line-height:1.9">
      ${row("센터 목록", orgGo(app, "고칩니다", "센터 목록 고치기를"))}
      ${row("명단에서 뺀 학생·끝낸 학생", st ? html`<a href=${href(app.ws, "students")}>학생</a> 목록` : html`학생 목록`)}
      ${fo ? row("지원학교 고르기 목록", targetAdd(app)) : nothing}
      ${row(`자소서 문항·자소서 AI 지시문`, html`<a href=${href(app.ws, "essay", "settings")}>자소서 설정</a>`)}
      ${row(`예상질문 AI 지시문${fo ? "·공통면접질문" : ""}`, html`<a href=${href(app.ws, "interview", "settings")}>면접 설정</a>`)}
      ${row("엑셀로 내보내기·학생에게 보낼 문자 글", html`<a href=${href(app.ws, "apply", "settings")}>지원·합격 설정</a>`)}
    </ul>
  </div></div>`;
}

/** 지시문이 없을 때 막히는 일(고른 지시문마다 — 자소서·면접 설정에 생기부 말이 나오던 것, 총괄 msg_a4987f725cdb) */
function blockedBy(key: string): string {
  if (key === "advice") return "조언은 건너뜁니다.";
  if (key === "fo_report" || key === "sci_report") return "총평만 건너뜁니다.";
  if (key === "guard") return "진단은 되지만 이 규칙 없이 근거를 찾습니다.";
  if (key === "essay_help") return "자소서 AI 의견 받기를 쓸 수 없습니다.";
  if (key === "essay_check") return "자소서 AI 점검을 쓸 수 없습니다.";
  if (key.startsWith("iq_")) return "예상질문을 만들 수 없습니다.";
  if (key === "ex_keep") return "합격생 문장은 모을 수 있지만 두 번째 거르기는 건너뜁니다.";
  return "생기부 올리기·진단을 시작할 수 없습니다.";
}

/** AI 지시문 카드: 내신 설정과 같은 꼴 — 표(지시문 · 지금 버전 · 고친 날 · 고친 사람 · 고치기) + [고치기]로 여는 창(analysis/ai_prompts.ts) */
function promptCard(app: App): TemplateResult {
  const wide = admWide(app), ai = S.data?.ai;
  const key = ai == null ? nothing : ai ? html`<span class="chip ok">AI 키·모델 있음</span>` : html`<span class="chip warn">AI 키·모델 없음</span>`;
  return html`<div class="card" style="margin-top:14px" aria-label="AI 지시문"><div class="ch"><h3>AI 지시문</h3>${key}</div><div class="cb">
    <div class="tbox"><table class="t" aria-label="AI 지시문 목록"><thead><tr><th>지시문</th><th>지금 쓰는 글</th><th>고친 날</th><th>고친 사람</th><th>${wide ? "고치기" : "보기"}</th></tr></thead>
      <tbody>${myPrompts().map((x) => html`<tr><td class="l">${x.name}</td><td>${x.version ? `${x.version}번째 글` : html`<span class="chip warn">없음</span>`}</td>
        <td>${x.created_at ? ymdhm(x.created_at) : "-"}</td><td>${x.by_name || "-"}</td>
        <td>${wide ? html`<button class="btn sm" aria-label=${`${x.name} 고치기`} @click=${() => openPrompt(app, x.key, x.name)}>고치기</button>`
          : html`<button class="lnk" style="min-height:24px" aria-label=${`${x.name} 보기`} @click=${() => openPrompt(app, x.key, x.name)}>보기</button>`}</td></tr>`)}</tbody></table></div>
    ${wide ? nothing : wideNote("AI 지시문")}
  </div></div>`;
}

let pDlg: DialogHandle | null = null;
/** [고치기] 창: 지금 글 · 저장(새 버전) · 이전 버전으로 되돌리기 · 버전 이력(옛 버전 보기·그 버전으로 되돌리기) */
function openPrompt(app: App, key: string, name: string): void {
  S.p = null; S.pErr = ""; S.pMsg = ""; S.note = ""; S.key = key;
  void loadPrompt(app, key);
  pDlg = openDialog(`AI 지시문 · ${name}`, () => promptBody(app), { size: "l", dirty, leave: savingLeave(() => S.pBusy), onClose: () => { pDlg = null; if (dirty() && S.p) S.text = S.p.content; } });
}

function promptBody(app: App): TemplateResult {
  const p = S.p, old = !!p && p.version !== p.current, wide = admWide(app);
  return html`<div class="db" aria-label="AI 지시문 고치기">
    <p class="note" style="margin:0 0 10px">저장할 때마다 새 버전으로 남고 언제든 되돌릴 수 있습니다. { } 로 묶인 부분은 그대로 두세요(AI 답을 읽는 자리).</p>
    ${S.part === "record" && S.key === "advice" ? html`<dl class="phold" aria-label="조언 지시문 자리 표시" style="display:grid;grid-template-columns:auto 1fr;gap:4px 10px;margin:0 0 10px;font-size:var(--fs-s);color:var(--mute)">
      <dt><code>{{PAYLOAD}}</code></dt><dd style="margin:0">학생 자료 자리(학생 점수·항목이 들어갈 자리). 없으면 저장되지 않습니다.</dd>
      <dt><code>{{PLAN}}</code></dt><dd style="margin:0">학기별 계획 자리. 없으면 조언은 건너뛰고 진단(점수)만 저장합니다.</dd>
    </dl>` : nothing}
    ${p ? html`
      ${old ? html`<div class="callout al-in" role="status">${p.version}번째 버전(이전 버전)을 보고 있습니다. 지금 쓰는 것은 ${p.current}번째 버전입니다.
        <button class="btn sm" @click=${() => loadPrompt(app, S.key)}>지금 버전 보기</button>
        ${wide ? html`<button class="btn sm" ?disabled=${S.pBusy} @click=${() => restore(app, p.version)}>이 버전으로 되돌리기</button>` : nothing}</div>` : nothing}
      ${!p.current ? html`<div class="callout al-in" role="status">아직 이 지시문이 없습니다. 없으면 ${blockedBy(p.key)} 내용을 넣고 저장하면 1번째 버전이 됩니다.</div>` : nothing}
      <textarea ${grow()} class="adm-ta" aria-label="지시문 내용" style="margin-top:8px;font-size:var(--fs-s);line-height:1.6;font-family:inherit;min-height:calc(var(--fs-s) * 1.6 * 10 + var(--sp-dense) * 2 + 2px)" ?readonly=${old || S.pBusy || !wide} .value=${live(S.text)}
        @input=${(e: Event) => { S.text = (e.target as HTMLTextAreaElement).value; }}></textarea>
      ${wide ? html`<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px">
        <input aria-label="고친 까닭(선택)" placeholder="고친 까닭(선택, 200자)" data-max="200" style="flex:1;min-width:200px" ?disabled=${old || S.pBusy} .value=${live(S.note)} @input=${(e: Event) => { S.note = (e.target as HTMLInputElement).value; }}>
        <button class="btn" ?disabled=${S.pBusy || old || p.current < 2} @click=${() => restore(app)}>이전 버전으로 되돌리기</button>
        <button class="btn pri" ?disabled=${S.pBusy || old} @click=${() => save(app)}>저장</button>
      </div>` : wideNote("AI 지시문")}
      ${S.pMsg ? html`<div class="note" role=${S.pOk ? "status" : "alert"} style=${`margin-top:8px;color:var(${S.pOk ? "--ok" : "--bad"})`}>${S.pMsg}</div>` : nothing}
      ${p.history.length ? html`<h3 style="font-size:var(--fs-l);margin:16px 0 6px">이전 버전</h3>
        <div class="tbox"><table class="t" aria-label="지시문 이전 버전"><thead><tr><th>버전</th><th>저장한 때</th><th>저장한 사람</th><th style="text-align:right">글자 수</th><th>메모</th><th>보기</th></tr></thead><tbody>
          ${p.history.map((h) => html`<tr><td>${h.version}번째${h.version === p.current ? html` <span class="chip ok">지금 씀</span>` : nothing}</td><td>${dtcell(h.created_at)}</td><td>${h.by_name || "이름 없음"}</td>
            <td style="text-align:right">${h.chars.toLocaleString()}</td><td class="note">${h.note}</td>
            <td style="white-space:nowrap">${h.version !== p.version ? html`<button class="btn sm" @click=${async () => { if (!dirty() || await ask("이전 버전 보기", "저장하지 않은 글이 있습니다. 이전 버전을 열면 고친 글은 사라집니다. 계속할까요?")) void loadPrompt(app, S.key, h.version); }}>보기</button>` : html`<span class="note">보는 중</span>`}</td></tr>`)}
        </tbody></table></div>` : nothing}` : S.pErr
      ? html`<div style="margin-top:8px">${failHere(S.pErr, () => void loadPrompt(app, wantKey || S.key))}</div>` : html`<div class="note" style="margin-top:8px">불러오는 중…</div>`}
  </div>`;
}

async function save(app: App): Promise<void> {
  const p = S.p!, key = S.key, text = S.text, note = S.note; // 누른 때의 지시문
  if (!await ask("지시문 저장", "이 지시문을 저장합니다. 이후 진단부터 적용됩니다.")) return;
  S.pBusy = true; svSet("saving"); app.redraw(); pDlg?.redraw();
  try {
    const r = await api<{ version: number; plan_ok: boolean }>("admPromptSave", { key, content: text, note, base: p.current });
    await refresh(app);
    S.pMsg = `저장했습니다(${r.version}번째 버전).` + (r.plan_ok ? "" : " 이 조언 지시문에는 학기별 계획 자리(위 안내의 두 번째 자리 표시)가 없어 조언은 건너뜁니다."); S.pOk = r.plan_ok; svSet("saved", "지시문을 저장했습니다.");
  } catch (e) { S.pMsg = errMsg(e); S.pOk = false; svSet("failed", S.pMsg); }
  S.pBusy = false; app.redraw(); pDlg?.redraw();
}
async function restore(app: App, version?: number): Promise<void> {
  const p = S.p!, key = S.key, from = version ?? p.current - 1;
  if (!await ask("지시문 되돌리기", `${from}번째 버전의 글로 되돌립니다(새 ${p.current + 1}번째 버전으로 저장되고, 지금 글은 이전 버전에 남습니다). 이후 진단부터 적용됩니다.`, "되돌리기")) return;
  S.pBusy = true; svSet("saving"); app.redraw(); pDlg?.redraw();
  try {
    const r = await api<{ version: number; from: number }>("admPromptRestore", { key, version: from, base: p.current });
    await refresh(app);
    S.pMsg = `이전 버전으로 되돌렸습니다(${r.from}번째 → ${r.version}번째 버전).`; S.pOk = true; svSet("saved", "지시문을 되돌렸습니다.");
  } catch (e) { S.pMsg = errMsg(e); S.pOk = false; svSet(refused(e) ? "" : "failed", S.pMsg); } // 막힌 되돌리기는 저장할 것이 없음(까닭은 창 안 글)
  S.pBusy = false; app.redraw(); pDlg?.redraw();
}
/** 저장·되돌리기 뒤: 목록의 버전 숫자와 지금 글을 새로 읽는다 */
async function refresh(app: App): Promise<void> {
  const d = await api<SettingsResp>("admSettings");
  S.data!.prompts = d.prompts;
  await loadPrompt(app, S.key);
}
