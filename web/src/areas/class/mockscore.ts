// 실전특강 › 평가 › 모의고사 점수(왼쪽 메뉴였던 것을 평가 안 탭으로 — 원장님 결정 · 원장님 12-19 '시험은 위 띠의 모의고사 하나뿐' · 총괄 결정 12-25 묶음 다): 이 과정 학년도의 모의고사 전부와 [점수 넣기] 길만 있다.
//   목록은 학기와 상관없이 같다(원장님 12-29 "같은 학년도면 1회부터 다 보여야지") — 체크(평가 · 리포트에 넣기)는 과정에 하나, 학기마다는 그 학기가 끝나는 날까지 본 시험만 셈에 들어간다.
//   점수를 넣는 화면은 모의고사 › 성적 입력 하나다(여기에 새 입력 칸을 만들지 않는다). 과목 선생님이 자기 과목 칸만 고치는 규칙도 그 화면에 있다.
import { html, nothing, type TemplateResult } from "lit-html";
import { EV } from "../../shared/core/class_words";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { head } from "../../shell/layout";
import { evalTabs } from "./care";
import { classCond } from "./cond";
import { mockPick } from "./mock_pick";

export function mockScoreMain(app: App): TemplateResult {
  // me.areas 에는 켜진 영역만 온다 — 모의고사 영역이 꺼져 있으면 권한이 없는 것과 같다
  const ed = app.me.areas.some((a) => a.workspace_id === app.ws && a.area === "scores_mock" && a.ready) && can(app, "scores_mock", "editor");
  return html`${head({ cond: classCond(app, { summary: `${EV} 점수`, lead: evalTabs(app, "mockscore") }), title: "평가" })}<div class="content">
    ${ed ? nothing : html`<div class="callout" role="note" data-testid="need-mock" style="margin-bottom:var(--sp-3)">모의고사 입력 권한이 필요합니다 — 관리에 요청</div>`}
    ${mockPick(app)}
    <p class="note">점수는 모의고사 › 성적 입력 한 곳에서 넣습니다.</p></div>`;
}
