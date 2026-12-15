// 학생 한 명 › 입시 탭 넷 [생기부]·[자소서]·[면접]·[지원·합격](studentAdmission 한 번 조회, docs/학생화면_탭_조회.md 2장 — 뼈대 확정 3절: 위 띠와 같은 이름·차례).
// 탭마다 입시 학년도(등록)마다 카드 한 장에 그 일의 줄만. admission 이 null 이면 네 탭이 숨고(detail.ts), registered === false 면 미등록 안내(탭은 흐리게 '대상 아님'). 숫자는 입시 화면 목록(admList·admEssayList·admIqList)과 같은 값.
// 건너가기: 줄마다 위 띠 입시 메뉴 이름 그대로 — [생기부 보기](#/<ws>/record/<학생>) · [지원·합격 보기](#/<ws>/apply/<학생>) ·
//   [자소서 보기]·[면접 보기](그 등록의 화면). 줄 이름도 위 띠 이름(생기부 진단 · 지원·합격 · 자소서 · 면접, 항목 117).
// 진단 단계·판정 글자는 입시 화면과 같은 말(영역끼리 코드를 나눠 쓰지 않아 여기 짧게 둔다 — 입시 state.ts STAGE_KO·GATE_KO).
import { html, nothing, type TemplateResult } from "lit-html";
import { admHref, href } from "../../shared/core/route";
import { dt, ymd } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import type { AdmResp, AdmTrack } from "./state";

const STAGE_KO: Record<string, string> = { A: "1학년 2학기까지 완료", B: "2학년 1학기까지 완료", C: "2학년 2학기까지 완료", ALL: "3학년 1학기까지(생기부 전체)" };
const GATE: Record<string, [string, string]> = { pass: ["통과", "ok"], warn: ["주의", "warn"], fail: ["위기", "bad"] };
const RES_CLS: Record<string, string> = { 합: "ok", 불: "bad", 대기: "warn" };
// 예상질문 묶음 열쇠(서버 admIqList): 작업공간 A 생기부 기반은 기준마다(record_gifted = 영재학교용, record = 과학고용 — 항목 116 (나))
const IQ_KO = { ps: "자소서", record: "생기부", record_gifted: "생기부(영재학교용)" } as const;

const res = (v: string | null) => (v ? html`<span class="chip ${RES_CLS[v] ?? ""}">${v}</span>` : html`<span class="note">-</span>`);
const steps = (a: string | null, b: string | null, c: string | null) => html`1차 ${res(a)} · 2차 ${res(b)} · 최종 ${res(c)}`;
/** 합격 단계: 값이 있는 쪽(영재학교·과학고)만. 둘 다 비었으면 '아직 결과 없음' */
function results(r: AdmTrack["results"]): TemplateResult {
  const gifted = !!(r.gifted_school || r.gifted_1st || r.gifted_2nd || r.gifted_final), sci = !!(r.result_1st || r.result_2nd || r.result_final);
  if (!gifted && !sci) return html`<span class="note">아직 결과 없음</span>`;
  return html`${gifted ? html`<div>영재학교${r.gifted_school ? ` (${r.gifted_school})` : ""} ${steps(r.gifted_1st, r.gifted_2nd, r.gifted_final)}</div>` : nothing}${sci ? html`<div>과학고 ${steps(r.result_1st, r.result_2nd, r.result_final)}</div>` : nothing}`;
}

/** 작업공간 B(외고·국제고, 7단계) 등록 줄에만 오는 칸: 학급·담당 1칸·160점 동점자 글자·🚨 */
type FoTrack = AdmTrack & { teacher_name?: string; class_group?: string; tb_string?: string; alert?: boolean };
const UNSET = "지원학교 미정";
/** 외고·국제고 160점 글자 — 입시 화면 목록과 같은 모양('158.8 점 (A-B-미정-A) 🚨') */
const foScore = (total: number, tb: string, alert: boolean) => `${total.toFixed(1).replace(".0", "")} 점 (${tb.split("-").slice(0, 4).join("-")})${alert ? " 🚨" : ""}`;

/** 입시 탭 넷(위 띠와 같은 이름·차례, 뼈대 확정 3절) */
export type AdmPart = "record" | "essay" | "interview" | "apply";
/** 작업공간 A '생기부 분석만'(입시 관리 끔, 0025): 자소서·면접·지원·합격은 대상 아님 */
const recOnly = (app: App, t: AdmTrack) => app.ws !== "yonsei" && t.work_manage === false;

function trackCard(app: App, sid: string, t: FoTrack, part: AdmPart): TemplateResult {
  const d = t.last_diag, e = t.essay, iq = t.interview, fo = app.ws === "yonsei";
  const rec = recOnly(app, t);
  const tid = String(t.track_id);
  const g = d?.gate ? GATE[d.gate] : undefined;
  const btn = (h: string, label: string) => html`<a class="btn sm" style="margin-left:8px" href=${h}>${label}</a>`;
  const recBtn = btn(href(app.ws, "record", sid), "생기부 보기"), applyBtn = btn(href(app.ws, "apply", sid), "지원·합격 보기");
  const line = (k: string, v: TemplateResult) => html`<li><div class="d">${k}</div><div class="t">${v}</div></li>`;
  let rows: TemplateResult;
  if (part === "record") {
    rows = fo
      ? line("생기부 진단", d && d.engine === "foreign" && d.total != null
        ? html`<b style=${t.alert ? "color:var(--bad)" : ""}>${foScore(d.total, t.tb_string ?? "", t.alert === true)}</b> <span class="note">${dt(ymd(d.created_at))} 진단</span>${recBtn}`
        : html`<span class="note">진단 전</span>${recBtn}`)
      : line("생기부 진단", d
        ? html`${STAGE_KO[d.stage] ?? d.stage} · 총점 ${d.total ?? "-"} ${g ? html`<span class="chip ${g[1]}">${g[0]}</span>` : nothing} <span class="note">${dt(ymd(d.created_at))}</span>${recBtn}`
        : html`<span class="note">진단 전 · 생기부 파일 ${t.files}개</span>${recBtn}`);
  } else if (rec) {
    rows = line("대상 아님", html`<span class="note">생기부 분석만 하는 학생입니다(자소서·면접·합불·학생 링크 없음). 입시 화면 학생 머리에서 입시 관리를 켜면 씁니다.</span>`);
  } else if (part === "apply") {
    rows = fo
      ? html`${line("지원학교", html`${t.target_school && t.target_school !== UNSET ? t.target_school : html`<span class="chip bad">미지정</span>`}
          <span class="note">· 담당 ${t.teacher_name || "-"} · 학급 ${t.class_group || "미정"}</span>`)}
        ${line("지원·합격", html`${t.results.result_1st || t.results.result_final
          ? html`서류 전형 ${res(t.results.result_1st)} · 최종 합격 ${res(t.results.result_1st === "불" ? "불" : t.results.result_final)}` : html`<span class="note">아직 결과 없음</span>`}${applyBtn}`)}`
      : html`${line("지원학교", html`${t.target_school || "-"}${t.math_teacher || t.science_teacher ? html` <span class="note">· 수학 ${t.math_teacher || "-"} · 과학 ${t.science_teacher || "-"}</span>` : nothing}`)}
        ${line("지원·합격", html`${results(t.results)}${applyBtn}`)}`;
  } else if (part === "essay") {
    rows = line("자소서", e
      ? html`${e.status}${e.locked ? html` <span class="chip warn">잠금</span>` : nothing}${e.progress ? html` · ${e.progress.percent}% (${e.progress.written}/${e.progress.limit}자)` : nothing}${e.teacher_edits ? html` · 선생님 고침 ${e.teacher_edits}번` : nothing}
          <a class="btn sm" style="margin-left:8px" href=${admHref(app.ws, sid, "essay", tid)}>자소서 보기</a>`
      : html`<span class="note">아직 없음</span>`);
  } else {
    rows = line("면접", iq?.sets
      ? html`${(["ps", "record_gifted", "record"] as const).filter((k) => iq.sets?.[k]).map((k, i) => html`${i ? " · " : ""}${k === "record" && !fo && iq.sets?.record_gifted ? "생기부(과학고용)" : IQ_KO[k]} ${iq.sets![k]!.count}개${iq.answered?.[k] ? ` (답 ${iq.answered[k]}개)` : ""}`)}
          <a class="btn sm" style="margin-left:8px" href=${admHref(app.ws, sid, "interview", tid)}>면접 보기</a>`
      : html`<span class="note">${iq?.running?.length ? "만드는 중" : "아직 없음"}</span>`);
  }
  return html`<div class="card" style="margin-bottom:14px" data-testid="stu-adm-track"><div class="ch">
      <h3>${t.school_year}학년도 입시</h3>
      ${t.track_status === "active" ? html`<span class="chip info">관리 중</span>` : html`<span class="chip">끝냄</span>`}
      ${fo ? nothing : html`<span class="chip info">${rec ? "생기부 분석만" : "입시 관리"}</span>`}
      ${t.is_reference ? html`<span class="chip">참고용</span>` : nothing}
      ${t.job ? html`<span class="chip info">진단 중</span>` : nothing}
      </div>
    <div class="cb"><ul class="tl">${rows}</ul></div></div>`;
}

/** 입시 탭 하나(생기부·자소서·면접·지원·합격)의 본문. admission 이 null 이면 null(탭이 숨는 경우) */
export function admissionTab(app: App, sid: string, d: AdmResp, part: AdmPart): TemplateResult | null {
  const a = d.admission;
  if (a == null) return null;
  if (!a.registered) {
    return html`<div class="card" data-testid="stu-adm-none"><div class="cb"><div class="empty">이 학생은 입시 관리에 등록되지 않았습니다. 등록은 [학생 정보] 탭의 구분 카드(관리 권한)에서 합니다.</div></div></div>`;
  }
  const tracks = [...a.tracks].sort((x, y) => y.school_year - x.school_year);
  return html`${tracks.map((t) => trackCard(app, sid, t, part))}`;
}

/** 탭이 흐린 까닭(뼈대 확정 3절: 기록이 없는 탭은 자리를 지키고 흐리게). 기록이 있으면 "" */
export function admDim(app: App, d: AdmResp, part: AdmPart): "" | "기록 없음" | "대상 아님" {
  const a = d.admission;
  if (!a) return "";
  if (!a.registered || !a.tracks.length) return "대상 아님";
  const ts = a.tracks;
  if (part === "record") return ts.some((t) => t.last_diag || t.files > 0) ? "" : "기록 없음";
  const mine = ts.filter((t) => !recOnly(app, t));
  if (!mine.length) return "대상 아님";
  if (part === "essay") return mine.some((t) => t.essay && (t.essay.status !== "작성전" || !!t.essay.last_at || (t.essay.progress?.written ?? 0) > 0)) ? "" : "기록 없음"; // 서버는 트랙마다 '작성전' 줄을 준다
  if (part === "interview") return mine.some((t) => t.interview?.sets) ? "" : "기록 없음";
  const r = (t: AdmTrack) => Object.values(t.results).some(Boolean) || (!!t.target_school && t.target_school !== UNSET);
  return mine.some(r) ? "" : "기록 없음";
}
