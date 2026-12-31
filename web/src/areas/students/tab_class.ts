// 학생 한 명 › [실전특강] 탭(studentClass, docs/학생화면_탭_조회.md 2장): 수강 과정마다 카드 한 장.
// courses 가 null 이면 탭이 숨고(detail.ts), 빈 목록이면 빈 안내. 평가 묶음(weekly)은 평가를 볼 수 있고 반에 수강 중인 줄만 서버가 준다.
// 값(최종·등수·평균·약한 과목·집중관리)은 서버가 평가 대시보드·집중관리 화면과 같은 함수로 낸 것 그대로(화면에서 다시 계산하지 않음).
// 건너가기: 과정 → 실전특강 › 학생·반편성(수업 권한이 없으면 평가 대시보드), 리포트 차수 → 학생 리포트(학기·반·차수), 집중관리 → 집중관리.
import { html, nothing, type TemplateResult } from "lit-html";
import { mockMean } from "../../shared/core/mock_mean";
import { href, withQ } from "../../shared/core/route";
import { kpiGrid } from "../../shared/ui/kpi";
import { dt, ymd } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { retryTab, S as SS, type ClassResp, type Course, type Weekly } from "./state";
import { openMoveDialog } from "../../shell/classmove";

const n1 = (v: number | null | undefined) => (v == null ? "-" : (Math.round(v * 10) / 10).toFixed(1)); // 평가 기록 대시보드 · 리포트와 같은 꼴('58.0')

function weeklyPart(app: App, c: Course, w: Weekly): TemplateResult {
  const ev = w.eval;
  const t = c.term_id ? String(c.term_id) : "";
  const report = (k: number, termId = t, cid = c.class_id) => (termId && cid ? withQ(href(app.ws, "class", termId, "report", String(cid), k ? String(k) : "nov"), { o: SS.tabs.id }) : ""); // o = 그 학생 리포트를 연 채
  return html`
    ${ev ? kpiGrid([
      { k: "총점", v: n1(ev.final), s: `수학 평균 ${n1(ev.math)} · 과학 평균 ${n1(ev.sci)} · ${mockMean(ev.mock_n)} ${n1(ev.mock_recent)}` },
      { k: "반 석차", v: ev.rank == null ? "-" : `${ev.rank} / ${ev.n}`, s: `평가 학생 ${ev.n}명` },
      { k: "반 평균", v: n1(ev.avg) },
      { k: "점수가 가장 낮은 과목", v: ev.weak_name || "-", bad: !!ev.weak_name },
    ]) : html`<p class="note" style="margin:0 0 10px">이번 학기 평가 기록이 아직 없습니다.</p>`}
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 10px">
      ${w.focus ? html`<span class="chip ${w.focus.in_focus ? "warn" : ""}" data-testid="stu-focus">${w.focus.label} 관리 ${w.focus.in_focus ? "대상" : "대상 아님"}</span>
        ${t ? html`<a class="btn sm" href=${withQ(href(app.ws, "class", t, "care", "class", String(c.class_id ?? "all")), { f: "all", s: SS.tabs.id })}>관리 대상 화면</a>` : nothing}` : nothing}
      ${c.hope1 || c.hope2 ? html`<span class="note">1지망 ${c.hope1 || "-"} · 2지망 ${c.hope2 || "-"}</span>` : nothing}
    </div>
    ${w.report_ks.length ? html`<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:0 0 10px"><span class="note">학생 리포트</span>
      ${w.report_ks.map((k) => html`<a class="btn sm" href=${report(k.k, String(k.term_id), k.class_id)}>${k.label}</a>`)}</div>` : nothing}
    ${w.reports.length ? html`<div class="note">저장한 총평: ${w.reports.map((r, i) => html`${i ? " · " : ""}${report(r.k, String(r.term_id)) ? html`<a href=${report(r.k, String(r.term_id))}>${r.term} ${r.name}</a>` : `${r.term} ${r.name}`} ${dt(ymd(r.updated_at))}`)}</div>` : nothing}`;
}

function courseCard(app: App, c: Course, seeEval: boolean): TemplateResult {
  const t = c.term_id ? String(c.term_id) : "";
  // 그 학생만 추린 명단(수업 권한이 없으면 그 반 명단에서 그 학생을 연 채)
  const go = !t ? href(app.ws, "class") : can(app, "class", "viewer") ? withQ(href(app.ws, "class", t, "roster"), { s: SS.tabs.id })
    : c.class_id ? href(app.ws, "class", t, "dash", String(c.class_id), SS.tabs.id) : href(app.ws, "class", t, "dash");
  return html`<div class="card" style="margin-bottom:14px" data-testid="stu-course"><div class="ch">
      <h3>${c.course}</h3>
      ${c.dropped && c.status === "active" ? nothing : c.status === "active" ? html`<span class="chip ok">수강 중</span>` : c.status === "paused" ? html`<span class="chip warn">휴회</span>` : html`<span class="chip">그만둠</span>${c.left_text ? html` <span class="note" data-testid="stu-left">${c.left_text.replace("그만둠 ", "")}</span>` : nothing}`}
      ${c.course_active ? nothing : html`<span class="chip">쓰지 않는 과정</span>`}
      <div class="sp"></div>
      ${can(app, "class", "editor") && c.status !== "left" ? html`<button class="btn sm" @click=${() => openMoveDialog({ course_id: c.course_id, term_id: c.term_id, student_id: SS.tabs.id, name: SS.detail?.student.name ?? "",
        onDone: () => retryTab(app, SS.tabs.id, "cls") })}>반 옮기기·쉬기</button>` : nothing}
      <a class="btn sm" href=${go}>실전특강 화면에서 보기</a></div>
    <div class="cb">
      <p style="margin:0 0 10px">반: <b>${c.dropped ?? (c.class_name || "반 없음")}</b>${c.term && !c.dropped ? html` <span class="note">· 학기 ${c.term}</span>` : nothing}</p>
      ${c.weekly ? weeklyPart(app, c, c.weekly) : c.dropped || c.left_text ? html`<p class="note" style="margin:0">그 전까지의 기록 · 평가 · 리포트는 실전특강 화면에 그대로 있습니다(지난 학기 것은 그 학기를 고르세요).</p>` : seeEval && c.status === "active" && !c.class_id ? html`<p class="note" style="margin:0">반을 정하면 평가 기록이 보입니다.</p>` : nothing}
    </div></div>`;
}

/** [실전특강] 본문. courses 가 null 이면 null(탭이 숨는 경우) */
export function classTab(app: App, d: ClassResp): TemplateResult | null {
  if (d.courses == null) return null;
  if (!d.courses.length) return html`<div class="card"><div class="cb"><div class="empty">아직 실전특강 수강 기록이 없습니다.</div>${can(app, "class", "editor")
    ? html`<p style="margin:8px 0 0;text-align:center"><a class="btn sm" href=${href(app.ws, "class", "0", "roster")}>실전특강 반에 넣으러 가기</a></p>` : nothing}</div></div>`;
  return html`${d.courses.map((c) => courseCard(app, c, d.see_eval))}`;
}
