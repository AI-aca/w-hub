// 입시 학생 화면(학생 한 명·자소서 편집·뷰어·면접·채점 근거)의 '불러오는 중'·'열 수 없음' 화면 한 곳.
//   자소서 [뷰어]·[편집] 무반응 고장(검수 Es150): 누른 직후 어느 학생의 무엇을 여는지 머리와 함께 보이고(빈 줄 한 줄이 아니라),
//   요청이 실패하거나 시간을 넘기면(api 60초) 끝없는 '불러오는 중' 대신 오류 글과 [다시 시도]를 보인다.
//   불러오기 자체는 화면마다 '불러오는 열쇠(등록 번호 등) + 요청 번호'로 한다 — 늦게 온 앞 응답은 버리고, 다른 학생을 누르면 앞 요청을 기다리지 않는다(진단지 report.ts R.key 와 같은 꼴).
import { html, type TemplateResult } from "lit-html";
import { href } from "../../shared/core/route";
import type { App } from "../../shell/app";
import { head } from "../../shell/layout";
import { D, L, label } from "./state";

/** 주소의 학생 이름: 받아 둔 학생 정보 → 학생 목록 줄(등록 번호, 없으면 학생 번호) 순서로 찾는다. 모르면 "" */
export function whoOf(sid: string, tid?: number): string {
  if (D.data?.student.id === sid) return label(D.data.student);
  const r = L.data?.rows.find((x) => (tid ? x.track_id === tid : x.student_id === sid));
  return r ? label(r) : "";
}

const crumb = (app: App) => html`입시 › <a href=${href(app.ws, "admission")}>학생 현황</a>`;

/** 불러오는 중: 머리(경로·학생 이름) + '○○ · 자소서 불러오는 중…' */
export function loadingView(app: App, sid: string, what: string, tid?: number): TemplateResult {
  const who = whoOf(sid, tid);
  return html`${head({ crumb: crumb(app), title: who || what })}<div class="loading" role="status" aria-live="polite">${who ? `${who} · ` : ""}${what} 불러오는 중…</div>`;
}

/** 열 수 없음: 오류 글 + [다시 시도](retry 가 있을 때) + [학생 목록으로] */
export function failView(app: App, title: string, msg: string, retry?: () => void): TemplateResult {
  return html`${head({ crumb: crumb(app), title })}<div class="content"><div class="card"><div class="empty" role="alert">${msg}
    <div style="margin-top:12px;display:flex;gap:8px;justify-content:center">${retry ? html`<button class="btn pri" @click=${retry}>다시 시도</button>` : ""}
      <a class="btn" href=${href(app.ws, "admission")}>학생 목록으로</a></div></div></div></div>`;
}
