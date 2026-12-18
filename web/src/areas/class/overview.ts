// 실전특강 › 수업 › 수업 현황: 다음 수업 · 진행한 회차 · 남은 휴강 · 반 · 다가오는 수업.
// 다가오는 수업의 반·과목 칸은 눌린다 → 그 회차·그 반의 성적 입력(눌릴 것처럼 생긴 것은 눌린다, 덧붙임 9-9). 실전특강 성적 권한이 없으면 글자만.
// [업무 일정] 화면은 원장님 결정(2026-12-10)으로 없앴다(화면만 — 서버 함수 eventSave·DB 표·자료는 그대로 남김).
import { html, type TemplateResult } from "lit-html";
import { href } from "../../shared/core/route";
import { type App, can } from "../../shell/app";
import { head } from "../../shell/layout";
import { dt, nw } from "../../shared/ui/ui";
import { classes, className, dlabel, S, sjKey, staffName, subjName, today } from "./state";
import { classCond } from "./cond";

export function overviewMain(app: App): TemplateResult {
  const d = S.term!;
  const now = today();
  const next = d.sessions.filter((s) => s.kind === "class" && s.on_date >= now).slice(0, 4);
  const holidays = d.sessions.filter((s) => s.kind === "holiday" && s.on_date >= now);
  const total = d.sessions.filter((s) => s.kind === "class").length;
  const done = d.sessions.filter((s) => s.kind === "class" && s.on_date < now).length;
  const link = (k: string) => href(app.ws, "class", String(S.termId), k);
  const goIn = can(app, "scores_weekly", "viewer"); // 성적 입력 화면을 볼 수 있을 때만 칸이 눌린다(없으면 글자만 — 3차 점검 C-7)
  return html`${head({ cond: classCond(app), title: "수업 진행 현황" })}
  <div class="content">
    <div class="kpis">
      <div class="kpi"><div class="k">다음 수업</div><div class="v">${next[0] ? dt(dlabel(next[0].on_date)) : "—"}</div><div class="s">${next[0] ? `${next[0].start_t}~${next[0].end_t} · ${next[0].week_label}` : "예정된 수업 없음"}</div></div>
      <div class="kpi"><div class="k">진행한 회차</div><div class="v">${done} / ${total}</div><div class="s">시간표 › 날짜별 회차 기준</div></div>
      <div class="kpi"><div class="k">남은 휴강</div><div class="v">${holidays.length}일</div><div class="s">${holidays[0] ? dt(`${dlabel(holidays[0].on_date)} ${holidays[0].note}`) : ""}</div></div>
      <div class="kpi"><div class="k">반</div><div class="v">${classes().length}개</div><div class="s">${classes().map((c) => className(c.id)).join(" · ") || "없음"}</div></div>
    </div>
    <div class="card"><div class="ch"><h3>다가오는 수업</h3><div class="sp"></div><a class="btn sm" href=${link("detail")}>날짜별 회차</a></div>
      ${next.length ? html`<div class="tbox"><table class="t"><thead><tr><th>날짜</th><th>시간</th>${classes().map((c) => html`<th>${c.name}</th>`)}</tr></thead><tbody>
        ${next.map((s) => html`<tr><td>${nw(dlabel(s.on_date))}<div class="note">${s.week_label}</div></td><td>${s.start_t}~${s.end_t}</td>
          ${classes().map((c) => { const x = s.cells.find((y) => y.class_id === c.id); if (!x) return html`<td></td>`;
            const body = html`<b class="sj" data-sj=${sjKey(x.subject_id)}>${subjName(x.subject_id)}</b><div class="note">${staffName(x.staff_id)}</div>`;
            return html`<td>${goIn ? html`<a class="ov-go" href=${href(app.ws, "class", String(S.termId), "input", String(s.id), String(c.id))}
            title="이 회차·이 반의 성적 입력으로" aria-label=${`${dlabel(s.on_date)} ${c.name} ${subjName(x.subject_id)} 성적 입력`}>${body}</a>` : body}</td>`; })}</tr>`)}
      </tbody></table></div>` : html`<div class="empty">예정된 수업이 없습니다.${can(app, "class", "editor") ? " 수업 날짜는 시간표 › [날짜별 회차]에서 넣습니다." : ""}</div>`}
    </div>
  </div>`;
}
