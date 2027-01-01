// 학생 한 명 › 입시 탭 넷 [생기부]·[자소서]·[면접]·[지원·합격](studentAdmission 한 번 조회, docs/학생화면_탭_조회.md 2장 — 뼈대 확정 3절: 위 띠와 같은 이름·차례).
// 탭마다 입시 학년도(등록)마다 카드 한 장에 그 일의 줄만. admission 이 null 이면 네 탭이 숨고(detail.ts), registered === false 면 미등록 안내(탭은 흐리게 '대상 아님'). 숫자는 입시 화면 목록(admList·admEssayList·admIqList)과 같은 값.
// 건너가기: 줄마다 위 띠 입시 메뉴 이름 그대로 — [생기부 보기](#/<ws>/record/<학생>) · [지원·합격 보기](#/<ws>/apply/<학생>) ·
//   [자소서 보기]·[면접 보기](그 등록의 화면). 줄 이름도 위 띠 이름(생기부 진단 · 지원·합격 · 자소서 · 면접, 항목 117).
// 진단 단계·판정 글자는 입시 화면과 같은 말(영역끼리 코드를 나눠 쓰지 않아 여기 짧게 둔다 — 입시 state.ts STAGE_KO·GATE_KO).
import { REF_MSG } from "../../shared/ui/ref_student";
import { html, nothing, type TemplateResult } from "lit-html";
import { NO_PT, ptText } from "../../shared/core/adm_pt";
import { lastDay } from "../../shared/core/kst";
import { copyTurn } from "../../shared/core/copyturn";
import { essayLink } from "../../../../supabase/functions/api/lib/admission_sci";
import { api } from "../../shared/core/api";
import { admHref, href, withQ } from "../../shared/core/route";
import { dt, errMsg, toast, ymd } from "../../shared/ui/ui";
import { can, type App } from "../../shell/app";
import { admSchoolNone, admSchoolText, passWord } from "../../shared/ui/adm_school";
import type { AdmResp, AdmTrack } from "./state";

const STAGE_KO: Record<string, string> = { A: "중1 2학기까지", B: "중2 1학기까지", C: "중2 2학기까지", ALL: "중3 1학기까지(생기부 전체)" };
const GATE: Record<string, [string, string]> = { pass: ["지금 가능", "ok"], warn: ["아슬아슬", "warn"], fail: ["어려움", "bad"], blank: ["성적 없음", "warn"] };
const RES_CLS: Record<string, string> = { 합: "ok", 불: "bad", 대기: "warn" };
// 예상질문 묶음 열쇠(서버 admIqList): 작업공간 A 생기부 기반은 기준마다(record_gifted = 영재학교용, record = 과학고용 — 항목 116 (나))
const IQ_KO = { ps: "자소서", record: "생기부", record_gifted: "생기부(영재학교용)" } as const;

/** 학생 링크 복사(입시 › 합격·링크 표의 [링크]와 같은 서버 값 · 같은 알림 — 찾기 시험 A36: 학생 화면에서도 바로 복사).
 *  학생 링크로 학생이 자소서를 쓰고 면접 질문을 연습하므로 [자소서]·[면접]·[지원·합격] 탭과 [학생 정보] 구분 카드(tracks.ts)가 같이 쓴다(셋째 찾기 시험 A36) */
export async function copyLink(trackId: number, who: string): Promise<void> {
  const last = copyTurn(); // 답이 오기 전에 다른 학생의 것을 복사했으면 덮지 않음(틀298)
  try {
    const t = await api<{ token: string; expires_at?: string }>("admLink", { track_id: trackId });
    if (!last()) return;
    const until = t.expires_at ? ymd(lastDay(t.expires_at)) : "";
    await navigator.clipboard.writeText(essayLink(location.origin + location.pathname, t.token));
    toast(`${who} 학생 링크를 복사했습니다.` + (until ? ` 이 링크는 ${until}까지 열립니다.` : ""), "ok");
  } catch (e) { toast(e instanceof DOMException ? "복사하지 못했습니다. 브라우저의 클립보드 권한을 확인해 주세요." : errMsg(e), "bad"); }
}

const res = (v: string | null) => (v ? html`<span class="chip ${RES_CLS[v] ?? ""}">${passWord(v)}</span>` : html`<span class="note">-</span>`);
const steps = (a: string | null, b: string | null, c: string | null) => html`1차 ${res(a)} · 2차 ${res(b)} · 최종 ${res(c)}`;
/** 합격 단계: 값이 있는 쪽(영재학교·과학고)만. 둘 다 비었으면 '아직 결과 없음' */
const hasResult = (r: AdmTrack["results"]) => !!(r.gifted_school || r.gifted_1st || r.gifted_2nd || r.gifted_final || r.result_1st || r.result_2nd || r.result_final);
function results(r: AdmTrack["results"]): TemplateResult {
  const gifted = !!(r.gifted_school || r.gifted_1st || r.gifted_2nd || r.gifted_final), sci = !!(r.result_1st || r.result_2nd || r.result_final);
  if (!gifted && !sci) return html`<span class="note">아직 결과 없음</span>`;
  return html`${gifted ? html`<div>영재학교${r.gifted_school ? ` (${r.gifted_school})` : ""} ${steps(r.gifted_1st, r.gifted_2nd, r.gifted_final)}</div>` : nothing}${sci ? html`<div>과학고 ${steps(r.result_1st, r.result_2nd, r.result_final)}</div>` : nothing}`;
}

/** 작업공간 B(외고·국제고, 7단계) 등록 줄에만 오는 칸: 학급·담당 1칸·160점 동점자 글자·🚨 */
type FoTrack = AdmTrack & { teacher_name?: string; class_group?: string; tb_string?: string; alert?: boolean };
const UNSET = "지원학교 미정";
/** 외고·국제고 160점 글자('158.8점')와 동점일 때 보는 성적 — 입시 화면 목록과 같은 말. 주의(영어·국어·사회 B 이하)는 그림 글자 대신 점수 옆 알약 '주의'(입시 목록과 같음 — 총괄 msg_29167e16f833) */
const foScore = (total: number, tb: string) => html`<b>${total.toFixed(1).replace(".0", "")}점</b> <span class="note">동점일 때 보는 성적 ${tb.split("-").slice(0, 4).join("-")}</span>`;

/** 입시 탭 넷(위 띠와 같은 이름·차례, 뼈대 확정 3절) */
export type AdmPart = "record" | "essay" | "interview" | "apply";
/** 작업공간 A '생기부 진단만'(입시 관리 끔, 0025): 자소서·면접·지원·합격은 대상 아님 */
const recOnly = (app: App, t: AdmTrack) => app.ws !== "yonsei" && t.work_manage === false;

function trackCard(app: App, sid: string, who: string, t: FoTrack, part: AdmPart): TemplateResult {
  const d = t.last_diag, e = t.essay, iq = t.interview, fo = app.ws === "yonsei";
  const rec = recOnly(app, t);
  const tid = String(t.track_id);
  const g = d?.gate ? GATE[d.gate] : undefined;
  const btn = (h: string, label: string) => html`<a class="btn sm" style="margin-left:8px" href=${h}>${label}</a>`;
  const recBtn = btn(href(app.ws, "record", sid), "생기부 보기");
  // 빈 칸의 다음 할 일(둘러보기 6): 그 일을 하는 입시 화면으로 — 입시 입력 권한이 있을 때만(열람은 글만)
  const ed = can(app, "admission", "editor");
  const go = (h: string, label: string) => (ed ? btn(h, label) : nothing);
  // 넣는 곳 = 그 학생 줄만 보이는 합격·링크 목록(찾기 시험 A35 — 예전에는 같은 학생 화면 주소라 눌러도 그대로였음)
  const applyGo = go(withQ(href(app.ws, "apply"), { y: String(t.school_year), s: sid }), "지원·합격에서 넣기");
  const resGo = go(withQ(href(app.ws, "apply"), { y: String(t.school_year), s: sid }), "결과 고치기"); // 결과가 있어도 고치러 갈 곳을 보임(12-30 낱말 목록)
  // 학생 링크: 관리 중 · 참고용 아님(입시 목록 noLink 와 같은 조건 — 끝낸 학생은 서버가 까닭을 알림)
  const linkBtn = ed && t.track_status === "active" && !t.is_reference
    ? html`<button class="btn sm" data-act="stu-link-copy" @click=${() => void copyLink(t.track_id, who)}>학생 링크 복사</button>` : nothing;
  const line = (k: string, v: TemplateResult) => html`<li><div class="d">${k}</div><div class="t">${v}</div></li>`;
  let rows: TemplateResult;
  if (part === "record") {
    const before = `진단 전 · 생기부 파일 ${t.files}개`;
    rows = fo
      ? line("생기부 진단", d && d.engine === "foreign" && d.total != null
        ? html`${foScore(d.total, t.tb_string ?? "")}${t.alert === true ? html` <span class="chip bad" title="영어 B 이하 또는 국어·사회 B 이하">주의</span>` : nothing} <span class="note">${dt(ymd(d.created_at))} 진단</span>${recBtn}`
        : d && d.engine === "foreign" ? html`<b>${NO_PT}</b> <span class="note">${dt(ymd(d.created_at))} 진단</span>${recBtn}` : html`<span class="note">${before}</span>${recBtn}`) // '진단 전'은 기록이 아예 없을 때만
      : line("생기부 진단", d
        ? html`${STAGE_KO[d.stage] ?? d.stage} · <b>${ptText(d.total)}</b> ${g ? html`<span class="chip ${g[1]}">${g[0]}</span>` : nothing} <span class="note">${dt(ymd(d.created_at))} 진단</span>${recBtn}`
        : html`<span class="note">${before}</span>${recBtn}`);
  } else if (t.is_reference && !rec && (fo || part !== "apply")) {
    rows = line("대상 아님", html`<span class="note">${REF_MSG}. 이미 있는 자료는 그대로 있습니다.</span>`);
  } else if (rec) {
    // 체크칸 켜기 안내는 그 칸을 바꿀 수 있는 입시 입력 권한일 때만(열람은 사실만)
    rows = line("대상 아님", html`<span class="note">${ed
      ? "생기부 진단만 하는 학생입니다(자소서·면접·합불·학생 링크 없음). [생기부] 탭 위쪽의 [자소서 · 면접도 쓰기]를 누르면 씁니다."
      : "생기부 진단만 등록된 학생입니다."}</span>`);
  } else if (part === "apply") {
    rows = fo
      ? html`${line("지원학교", html`${t.target_school && t.target_school !== UNSET ? t.target_school : html`<span class="note">미정</span>${applyGo}`}`)}
        ${line("담당 선생님", html`${t.teacher_name || html`<span class="note">미정</span>`} <span class="note">· 학급 ${t.class_group || "미정"}</span>`)}
        ${line("지원·합격", html`${t.results.result_1st || t.results.result_final
          ? html`서류 전형 ${res(t.results.result_1st)} · 최종 합격 ${res(t.results.result_1st === "불" ? "불" : t.results.result_final)}${resGo}` : html`<span class="note">아직 결과 없음</span>${applyGo}`}`)}
        ${linkBtn === nothing ? nothing : line("학생 링크", html`${linkBtn}`)}`
      : html`${line("지원학교", html`${admSchoolNone(t.target_school, t.results.gifted_school) ? html`<span class="note">미정</span>${applyGo}` : admSchoolText(t.target_school, t.results.gifted_school)}`)}
        ${line("담당 선생님", t.math_teacher || t.science_teacher ? html`수학 ${t.math_teacher || "미정"} · 과학 ${t.science_teacher || "미정"}` : html`<span class="note">미정</span>`)}
        ${line("지원·합격", html`${results(t.results)}${hasResult(t.results) ? resGo : applyGo}`)}
        ${linkBtn === nothing ? nothing : line("학생 링크", html`${linkBtn}`)}`;
  } else if (part === "essay") {
    rows = html`${line("자소서", e
      ? html`${e.status}${e.locked ? html` <span class="chip warn">학생이 못 고침</span>` : nothing}${e.progress ? html` · ${e.progress.percent}% (${e.progress.written}/${e.progress.limit}자)` : nothing}${e.teacher_edits ? html` · 선생님이 고친 횟수 ${e.teacher_edits}번` : nothing}
          <a class="btn sm" style="margin-left:8px" href=${admHref(app.ws, sid, "essay", tid)}>자소서 보기</a>`
      : html`<span class="note">아직 없음</span>${go(admHref(app.ws, sid, "essay", tid), "자소서 화면으로")}`)}
      ${linkBtn === nothing ? nothing : line("학생 링크", html`${linkBtn} <span class="note">학생이 이 링크로 자소서를 씁니다</span>`)}`;
  } else {
    rows = html`${line("면접", iq?.sets
      ? html`${(["ps", "record_gifted", "record"] as const).filter((k) => iq.sets?.[k]).map((k, i) => html`${i ? " · " : ""}${k === "record" && !fo && iq.sets?.record_gifted ? "생기부(과학고용)" : IQ_KO[k]} ${iq.sets![k]!.count}개${iq.answered?.[k] ? ` (답 ${iq.answered[k]}개)` : ""}`)}
          <a class="btn sm" style="margin-left:8px" href=${admHref(app.ws, sid, "interview", tid)}>면접 보기</a>`
      : html`<span class="note">${iq?.running?.length ? "만드는 중" : "아직 없음"}</span>${(can(app, "admission", "admin") ? btn(admHref(app.ws, sid, "interview", tid), "면접 화면에서 만들기") : nothing)}`)}
      ${linkBtn === nothing ? nothing : line("학생 링크", html`${linkBtn} <span class="note">학생이 이 링크로 예상질문 답을 연습합니다</span>`)}`;
  }
  return html`<div class="card" style="margin-bottom:14px" data-testid="stu-adm-track"><div class="ch">
      <h3>${t.school_year}학년도 입시</h3>
      ${t.track_status === "active" ? nothing : html`<span class="chip">끝냄</span>`}
      ${rec ? html`<span class="chip info">생기부 진단만</span>` : t.track_status === "active" ? html`<span class="chip info">입시 진행 중</span>` : nothing}
      ${t.is_reference ? html`<span class="chip">참고용</span>` : nothing}
      ${t.job ? html`<span class="chip info">진단 중</span>` : nothing}
      </div>
    <div class="cb"><ul class="tl">${rows}</ul></div></div>`;
}

/** 입시 탭 하나(생기부·자소서·면접·지원·합격)의 본문. admission 이 null 이면 null(탭이 숨는 경우) */
export function admissionTab(app: App, sid: string, who: string, d: AdmResp, part: AdmPart): TemplateResult | null {
  const a = d.admission;
  if (a == null) return null;
  if (!a.registered) {
    return html`<div class="card" data-testid="stu-adm-none"><div class="cb"><div class="empty">이 학생은 입시 관리에 등록되지 않았습니다. 등록은 [학생 정보] 탭의 ${app.ws === "yonsei" ? "'외고·국제고 입시' 카드" : "구분 카드"}(학생 관리, 또는 학생 입력 + 입시 입력 권한)에서 합니다.</div></div></div>`;
  }
  const tracks = [...a.tracks].sort((x, y) => y.school_year - x.school_year);
  return html`${tracks.map((t) => trackCard(app, sid, who, t, part))}`;
}
