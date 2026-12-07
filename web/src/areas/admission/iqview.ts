// 입시 › 학생 한 명 › [예상질문] 탭(원본 과학고 사이트 '예상 면접 질문 연습' 창의 선생님 보기 = 답변 확인). 6-10.
//   위: [자소서 기반 | 생기부 기반] 고르기 · [인쇄·PDF] · (관리) [만들기/다시 만들기] [전체 초기화]
//   왼쪽: 질문 목록(제목 = 원본과 같은 '📝 Q번호. [대분류 - 중분류] 소제목', 답을 썼으면 '답 있음')
//   오른쪽: 고른 질문의 면접 질문·출제 의도·꼬리 질문 + 학생 답(읽기만 — 학생은 링크 화면에서 씀, 6-11)
//   주소: #/<작업공간>/admission/<학생 id>/interview/<등록 줄 번호>
import { html, nothing, type TemplateResult } from "lit-html";
import { href } from "../../shared/core/route";
import { ymd, ymdhm } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { head } from "../../shell/layout";
import { label, sch } from "./state";
import { essayTabs } from "./essayedit";
import { answered, answerOf, IQ_KO, type IqKind, type IqQ, load, open, Q, reset, setOf, start } from "./iqstate";
import "./iq.css";

export function iqMain(app: App, sid: string, tid: number): TemplateResult {
  if ((Q.tid !== tid || (!Q.data && !Q.err)) && !Q.loading) void load(app, tid);
  const d = Q.data;
  const bad = (msg: string) => html`${head({ crumb: "입시 › 예상질문", title: "예상질문을 열 수 없습니다" })}<div class="content"><div class="card"><div class="empty">${msg}
    <div style="margin-top:12px"><a class="btn" href=${href(app.ws, "admission")}>학생 목록으로</a></div></div></div></div>`;
  if (Q.err && Q.tid === tid) return bad(Q.err);
  if (!d || d.track_id !== tid) return html`<div class="loading">불러오는 중…</div>`;
  if (d.student.id !== sid) return bad("주소의 학생과 입시 등록이 서로 맞지 않습니다. 학생 목록에서 다시 열어 주세요.");
  const k = Q.kind, s = setOf(k), qs = s?.questions ?? [];
  const sel = qs.find((q) => q.title === Q.sel) ?? qs[0];
  return html`${head({
    crumb: "입시 › 예상질문", title: `${label(d.student)} 예상질문`,
    chips: html`<span class="chip info">입시 ${d.school_year}학년도</span>${d.student.school_name ? html`<span class="chip">${sch(d.student.school_name)}</span>` : nothing}`,
    actions: html`<a class="btn sm" href=${href(app.ws, "admission")}>← 학생 목록</a>`, tabs: essayTabs(app, sid, tid), tab: "interview",
  })}<div class="content">
    <div class="ps-top noprint">
      <div class="seg" role="tablist" aria-label="예상질문 종류">${(["ps", "record"] as const).map((x) => html`<button role="tab" aria-selected=${k === x ? "true" : "false"} class=${k === x ? "on" : ""}
        @click=${() => { Q.kind = x; Q.sel = ""; app.redraw(); }}>${IQ_KO[x]} 기반 <span class="note">${setOf(x) ? `${setOf(x)!.questions.length}개` : "미생성"}</span></button>`)}</div>
      <span>지원학교 <b>${d.target || "미정"}</b></span><span class="sp"></span>
      ${s ? html`<button class="btn sm" @click=${() => printIt(`[${IQ_KO[k]}_예상질문] ${label(d.student)}(${sch(d.student.school_name) || "소속미상"})`)}>인쇄·PDF</button>` : nothing}
      ${adminBtns(app, k)}
    </div>
    ${callouts(app, k)}
    ${s ? html`<div class="iq-grid noprint">
        <div class="card iq-list" aria-label="질문 목록"><div class="ch"><h3>질문 ${qs.length}개</h3><span class="note">학생 답 ${answered(k)}개</span></div>
          <div class="cb">${qs.map((q) => html`<button class="iq-item ${q === sel ? "on" : ""}" aria-pressed=${q === sel ? "true" : "false"} @click=${() => { Q.sel = q.title; app.redraw(); }}>
            <span class="iq-t">${q.title}</span>${(answerOf(k, q.title)?.answer ?? "").trim() ? html`<span class="chip ok">답 있음</span>` : html`<span class="chip">답 없음</span>`}</button>`)}</div></div>
        ${sel ? detail(k, sel) : nothing}
      </div>
      <div class="note noprint" style="margin-top:8px">${ymdhm(s.created_at)}에 ${s.by_name || "관리자"}가 만들었습니다. 학생 답은 학생이 링크 화면에서 씁니다. 선생님 화면에서는 읽기만 합니다.</div>
      ${printPage(d.student, d.target, k, qs)}`
      : html`<div class="card"><div class="empty">아직 만든 ${IQ_KO[k]} 기반 예상질문이 없습니다(미생성).${can(app, "admission", "admin") ? " 위 [만들기]를 누르면 AI 가 만듭니다." : " 관리 권한이 있는 선생님이 만들 수 있습니다."}</div></div>`}
  </div>`;
}

function adminBtns(app: App, k: IqKind): TemplateResult | typeof nothing {
  if (!can(app, "admission", "admin")) return nothing;
  const d = Q.data!, s = setOf(k), run = !!Q.jobs[k], why = d.ready[k];
  // 지시문은 종류마다 따로(서버 이름 = "예상질문(자소서 기반)" 등)
  const off = !!Q.busy || run || !open() || !!why || !d.ai_ready || d.missing.some((n) => n.includes(`${IQ_KO[k]} 기반`));
  return html`<button class="btn sm pri" ?disabled=${off} @click=${() => start(app, k)}>${run ? "만드는 중…" : s ? "다시 만들기" : "만들기"}</button>
    ${s ? html`<button class="btn sm bad" ?disabled=${!!Q.busy || run || !open()} @click=${() => reset(app, k)}>${Q.busy === `reset-${k}` ? "삭제 중…" : `${IQ_KO[k]} 예상질문 전체 초기화`}</button>` : nothing}`;
}

function callouts(app: App, k: IqKind): TemplateResult {
  const d = Q.data!, admin = can(app, "admission", "admin"), j = Q.jobs[k], miss = d.missing.filter((n) => n.includes(`${IQ_KO[k]} 기반`));
  return html`
    ${!open() ? html`<div class="callout al-in noprint" role="status">입시 관리를 끝낸 학생이거나 보관한 학생입니다. 예상질문은 볼 수만 있습니다(다시 관리하면 만들거나 지울 수 있습니다).</div>` : nothing}
    ${j ? html`<div class="callout al-in noprint" role="status"><b>${j.msg}</b> 1~2분쯤 걸립니다. 다른 화면에 가도 서버에서 계속 만듭니다.</div>` : nothing}
    ${admin && open() && d.ready[k] ? html`<div class="callout al-in noprint" role="status">${d.ready[k]}</div>` : nothing}
    ${admin && !d.ai_ready ? html`<div class="callout al-in noprint" role="status">AI 키가 아직 없어 만들 수 없습니다. 원장님이 관리 › 설정에서 넣으면 쓸 수 있습니다.</div>` : nothing}
    ${admin && miss.length ? html`<div class="callout al-in noprint" role="status">AI 지시문이 아직 없습니다(${miss.join(", ")}). 원장님이 입시 › 설정 › AI 지시문에서 넣으면 만들 수 있습니다.</div>` : nothing}`;
}

function detail(k: IqKind, q: IqQ): TemplateResult {
  const a = answerOf(k, q.title);
  return html`<div class="card iq-detail" aria-label="고른 질문"><div class="cb">
    <h3 class="iq-h">${q.title}</h3>
    <div class="iq-sec"><b>🗣️ 면접 질문</b><div class="iq-txt">${q.mainQuestion || "내용 없음"}</div></div>
    <div class="iq-sec"><b>🎯 출제 의도</b><div class="iq-txt">${q.intention || "내용 없음"}</div></div>
    ${q.tailQuestions.length ? html`<div class="iq-sec"><b>🔗 꼬리 질문</b><ul>${q.tailQuestions.map((t) => html`<li>${t}</li>`)}</ul></div>` : nothing}
    <div class="iq-sec iq-ans"><b>✍️ 학생 답</b>${a?.answer.trim() ? html`<span class="note"> ${ymdhm(a.updated_at)} 저장</span><div class="iq-txt">${a.answer}</div>`
      : html`<div class="note">학생이 아직 답을 쓰지 않았습니다.</div>`}</div>
  </div></div>`;
}

/** 인쇄용 한 장(원본 PDF 와 같은 짜임: 왼쪽 질문·꼬리 질문, 오른쪽 학생 답. 출제 의도는 원본처럼 넣지 않음) — 화면에는 안 보이고 인쇄할 때만 */
function printPage(st: { name: string; name_no: number }, target: string, k: IqKind, qs: IqQ[]): TemplateResult {
  return html`<div class="iq-print" aria-hidden="true">
    <h1>${label(st)} 학생 ${IQ_KO[k]} 기반 예상 면접 질문</h1>
    <div class="iq-pm">지원학교 ${target || "미정"} · ${ymd(new Date().toISOString())} 기준</div>
    <table><thead><tr><th>질문</th><th>학생 답</th></tr></thead><tbody>
      ${qs.map((q) => html`<tr><td><b>${q.title}</b><div>${q.mainQuestion}</div>${q.tailQuestions.length ? html`<ul>${q.tailQuestions.map((t) => html`<li>${t}</li>`)}</ul>` : nothing}</td>
        <td>${answerOf(k, q.title)?.answer || ""}</td></tr>`)}
    </tbody></table></div>`;
}

/** 문서 제목을 파일 이름으로 잠깐 바꿔 브라우저 인쇄(자소서 뷰어·진단지와 같은 방식) */
function printIt(fname: string): void {
  const ot = document.title;
  document.title = fname;
  const done = () => { document.title = ot; removeEventListener("afterprint", done); };
  addEventListener("afterprint", done);
  window.print();
}
