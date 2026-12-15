// 학생 한 명 › [입시] 탭(studentAdmission, 작업공간 A, docs/학생화면_탭_조회.md 2장): 입시 학년도(등록)마다 카드 한 장.
// admission 이 null 이면 탭이 숨고(detail.ts), registered === false 면 미등록 안내. 숫자는 입시 화면 목록(admList·admEssayList·admIqList)과 같은 값.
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

function trackCard(app: App, sid: string, t: FoTrack): TemplateResult {
  const d = t.last_diag, e = t.essay, iq = t.interview, fo = app.ws === "yonsei";
  // 작업공간 A '생기부 분석만'(입시 관리 끔, 0025): 생기부 진단 줄만 — 지원학교·합격·자소서·면접 줄은 내지 않고 한 줄로 알림
  const rec = !fo && t.work_manage === false;
  const tid = String(t.track_id);
  const g = d?.gate ? GATE[d.gate] : undefined;
  const btn = (h: string, label: string) => html`<a class="btn sm" style="margin-left:8px" href=${h}>${label}</a>`;
  const recBtn = btn(href(app.ws, "record", sid), "생기부 보기"), applyBtn = btn(href(app.ws, "apply", sid), "지원·합격 보기");
  return html`<div class="card" style="margin-bottom:14px" data-testid="stu-adm-track"><div class="ch">
      <h3>${t.school_year}학년도 입시</h3>
      ${t.track_status === "active" ? html`<span class="chip info">관리 중</span>` : html`<span class="chip">끝냄</span>`}
      ${fo ? nothing : html`<span class="chip info">${rec ? "생기부 분석만" : "입시 관리"}</span>`}
      ${t.is_reference ? html`<span class="chip">참고용</span>` : nothing}
      ${t.job ? html`<span class="chip info">진단 중</span>` : nothing}
      </div>
    <div class="cb">
      <ul class="tl">
        ${fo ? html`<li><div class="d">지원학교</div><div class="t">${t.target_school && t.target_school !== UNSET ? t.target_school : html`<span class="chip bad">미지정</span>`}
          <span class="note">· 담당 ${t.teacher_name || "-"} · 학급 ${t.class_group || "미정"}</span></div></li>
        <li><div class="d">지원·합격</div><div class="t">${t.results.result_1st || t.results.result_final
          ? html`서류 전형 ${res(t.results.result_1st)} · 최종 합격 ${res(t.results.result_1st === "불" ? "불" : t.results.result_final)}` : html`<span class="note">아직 결과 없음</span>`}${applyBtn}</div></li>
        <li><div class="d">생기부 진단</div><div class="t">${d && d.engine === "foreign" && d.total != null
          ? html`<b style=${t.alert ? "color:var(--bad)" : ""}>${foScore(d.total, t.tb_string ?? "", t.alert === true)}</b> <span class="note">${dt(ymd(d.created_at))} 진단</span>`
          : html`<span class="note">진단 전</span>`}${recBtn}</div></li>` : html`${rec ? nothing : html`<li><div class="d">지원학교</div><div class="t">${t.target_school || "-"}${t.math_teacher || t.science_teacher ? html` <span class="note">· 수학 ${t.math_teacher || "-"} · 과학 ${t.science_teacher || "-"}</span>` : nothing}</div></li>
        <li><div class="d">지원·합격</div><div class="t">${results(t.results)}${applyBtn}</div></li>`}
        <li><div class="d">생기부 진단</div><div class="t">${d
          ? html`${STAGE_KO[d.stage] ?? d.stage} · 총점 ${d.total ?? "-"} ${g ? html`<span class="chip ${g[1]}">${g[0]}</span>` : nothing} <span class="note">${dt(ymd(d.created_at))}</span>`
          : html`<span class="note">진단 전 · 생기부 파일 ${t.files}개</span>`}${recBtn}</div></li>`}
        ${rec ? html`<li><div class="d">자소서·면접</div><div class="t"><span class="note">생기부 분석만 하는 학생입니다(자소서·면접·합불·학생 링크 없음). 입시 화면 학생 머리에서 입시 관리를 켜면 씁니다.</span></div></li>` : html`
        <li><div class="d">자소서</div><div class="t">${e
          ? html`${e.status}${e.locked ? html` <span class="chip warn">잠금</span>` : nothing}${e.progress ? html` · ${e.progress.percent}% (${e.progress.written}/${e.progress.limit}자)` : nothing}${e.teacher_edits ? html` · 선생님 고침 ${e.teacher_edits}번` : nothing}
              <a class="btn sm" style="margin-left:8px" href=${admHref(app.ws, sid, "essay", tid)}>자소서 보기</a>`
          : html`<span class="note">아직 없음</span>`}</div></li>
        <li><div class="d">면접</div><div class="t">${iq?.sets
          ? html`${(["ps", "record_gifted", "record"] as const).filter((k) => iq.sets?.[k]).map((k, i) => html`${i ? " · " : ""}${k === "record" && !fo && iq.sets?.record_gifted ? "생기부(과학고용)" : IQ_KO[k]} ${iq.sets![k]!.count}개${iq.answered?.[k] ? ` (답 ${iq.answered[k]}개)` : ""}`)}
              <a class="btn sm" style="margin-left:8px" href=${admHref(app.ws, sid, "interview", tid)}>면접 보기</a>`
          : html`<span class="note">${iq?.running?.length ? "만드는 중" : "아직 없음"}</span>`}</div></li>`}
      </ul>
    </div></div>`;
}

/** [입시] 본문. admission 이 null 이면 null(탭이 숨는 경우) */
export function admissionTab(app: App, sid: string, d: AdmResp): TemplateResult | null {
  const a = d.admission;
  if (a == null) return null;
  if (!a.registered) {
    return html`<div class="card" data-testid="stu-adm-none"><div class="cb"><div class="empty">이 학생은 입시 관리에 등록되지 않았습니다. 등록은 [기본 정보] 탭의 구분 카드(관리 권한)에서 합니다.</div></div></div>`;
  }
  const tracks = [...a.tracks].sort((x, y) => y.school_year - x.school_year);
  return html`${tracks.map((t) => trackCard(app, sid, t))}`;
}
