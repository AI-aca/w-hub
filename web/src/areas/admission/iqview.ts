// 입시 › 학생 한 명 › [예상질문] 탭(원본 과학고 사이트 '예상 면접 질문 연습' 창의 선생님 보기 = 답변 확인). 6-10.
//   머리: 학생·학년도·학교·지원학교 칩 + 주 단추 (관리) [만들기/다시 만들기] + [인쇄·PDF] · (관리) [전체 초기화]. 본문 위: [자소서 기반 | 생기부 기반] 고르기
//   첨삭(6-14, 문서 65 — iqannot.ts): 질문 목록에 '첨삭 n' 칩, 질문 목록 아래 '첨삭 메모 n' 상자, 학생 답 칸에서 문장을 골라 색·메모 달기·색칠 미리 보기
//   왼쪽: 질문 목록(제목 = 원본과 같은 '📝 Q번호. [대분류 - 중분류] 소제목', 답을 썼으면 '답 있음')
//   오른쪽: 고른 질문의 면접 질문·출제 의도·꼬리 질문 + 학생 답(읽기만 — 학생은 링크 화면에서 씀, 6-11)
//   주소: #/<작업공간>/admission/<학생 id>/interview/<등록 줄 번호>
import { html, nothing, type TemplateResult } from "lit-html";

import { dt, ymdhm } from "../../shared/ui/ui";
import { accessOf, type App, can, wsName } from "../../shell/app";
import { head } from "../../shell/layout";
import { label, sch } from "./state";
import { essayTabs } from "./essayedit";
import { workCtl, workOffPage } from "./work";
import { iqFileName } from "./print";
import { menuPrint, type PaperJob, paperSheet, printJob } from "../../shared/ui/paper";
import { stuHead } from "./stuhead";
import { annotsOf, answered, answerOf, BASIS_KO, bOf, IQ_KO, type IqKind, type IqQ, jobKey, load, open, Q, readyWhy, reset, retry, setKo, setOf, split, start } from "./iqstate";
import { failView, loadingView } from "./loading";
import { annotSave, answerBox, notesCard } from "./iqannot";
import "./iq.css";
import { UNASSIGNED } from "./fowords";
import { asgTeacherCard } from "./assignments";
import { admCrumb } from "./crumb";
import { type AiBlock, aiWhy } from "./ailock";

export function iqMain(app: App, sid: string, tid: number): TemplateResult {
  const off = workOffPage(app, sid, tid);
  if (off) return off;
  // 앞 학생 요청을 기다리지 않는다(불러오는 열쇠 = 등록 번호, 검수 Es150)
  if ((Q.tid !== tid || (!Q.data && !Q.err)) && Q.loadingTid !== tid) void load(app, tid);
  const d = Q.data;
  if (Q.err && Q.tid === tid) return failView(app, "예상질문을 열 수 없습니다", Q.err, () => retry(app, tid));
  if (!d || d.track_id !== tid) return loadingView(app, sid, "면접 예상질문", tid);
  if (d.student.id !== sid) return failView(app, "예상질문을 열 수 없습니다", "주소의 학생과 입시 등록이 서로 맞지 않습니다. 학생 목록에서 다시 열어 주세요.");
  const k = Q.kind, s = setOf(k), qs = s?.questions ?? [];
  const sel = qs.find((q) => q.title === Q.sel) ?? qs[0];
  const sh = stuHead(app, sid, d.student.school_name);
  if (s) menuPrint("body:not(.stu-body) .iq-grid", () => (Q.data ? iqJob(app, k, qs) : null)); // 브라우저 메뉴 인쇄(Ctrl+P)도 같은 종이(위 띠 · 목록 · 단추가 찍히지 않게)
  // 머리 = 학생 한 명 화면 꼴(항목 117 E9 — 자소서 보기와 같이): 사실 줄(학교 · 센터 등) · 목록으로 돌아가기
  return html`${head({
    crumb: admCrumb(app), title: label(d.student),
    chips: html`${sh.facts}<span class="chip info">${d.school_year}학년도 입시</span>
      <span class="chip">지원학교 ${d.target === UNASSIGNED || !d.target ? "미정" : d.target}</span>
      ${workCtl(app, sid, "interview", tid)}`,
    tabs: essayTabs(app, sid, tid), tab: "interview", save: annotSave(),
    // 주 단추 하나 = (관리) [만들기/다시 만들기] · 보조 = [인쇄·PDF] · (관리) [전체 초기화](삭제 단추)
    primary: makeBtn(app, k),
    actions: html`${sh.back}${s ? html`<button class="btn" @click=${() => void printJob(iqJob(app, k, qs))}>인쇄·PDF</button>` : nothing}${resetBtn(app, k)}`,
  })}<div class="content">
    <div class="ps-top noprint">
      <div class="seg" role="tablist" aria-label="예상질문 종류">${(["ps", "record"] as const).map((x) => html`<button role="tab" aria-selected=${k === x ? "true" : "false"} class=${k === x ? "on" : ""}
        @click=${() => { Q.kind = x; Q.sel = ""; app.redraw(); }}>${IQ_KO[x]} 기반 <span class="note">${countOf(x)}</span></button>`)}</div>
    </div>
    ${basisBar(app, k)}
    ${app.ws === "yonsei" ? asgTeacherCard(app, tid) : nothing}
    ${callouts(app, k)}
    ${s ? html`<div class="iq-grid noprint">
        <div class="card iq-list" aria-label="질문 목록"><div class="ch"><h3>질문 ${qs.length}개</h3><span class="note">학생 답 ${answered(k)}개</span></div>
          <div class="cb">${qs.map((q) => html`<button class="iq-item ${q === sel ? "on" : ""}" aria-pressed=${q === sel ? "true" : "false"} @click=${() => { Q.sel = q.title; app.redraw(); }}>
            <span class="iq-t">${q.title}</span>${(answerOf(k, q.title)?.answer ?? "").trim() ? html`<span class="chip ok">답 있음</span>` : html`<span class="chip">답 없음</span>`}
            ${annotsOf(k, q.title).length ? html`<span class="chip">첨삭 ${annotsOf(k, q.title).length}</span>` : nothing}</button>`)}</div></div>
        ${sel ? detail(app, k, sel) : nothing}
        ${sel ? notesCard(app, k, sel.title, answerOf(k, sel.title)?.answer ?? "") : nothing}
      </div>
      <div class="note noprint" style="margin-top:8px">${dt(ymdhm(s.created_at))}에 ${s.by_name || "관리자"}가 만들었습니다. 학생 답은 학생이 링크 화면에서 씁니다. 선생님 화면에서는 읽기만 합니다.</div>`
      : html`<div class="card"><div class="empty">아직 만든 ${setKo(k)} 기반 예상질문이 없습니다(미생성).${can(app, "admission", "admin") ? ` ${emptyWhy(app, k)}` : " 관리 권한이 있는 선생님이 만들 수 있습니다."}</div></div>`}
  </div>`;
}

/** 종류 단추의 개수 글: 묶음이 없으면 '미생성', 생기부 기반 두 기준 묶음이면 '영재학교용 n개 · 과학고용 m개' */
function countOf(k: IqKind): string {
  const sets = (Q.data?.sets ?? []).filter((s) => s.kind === k);
  if (!sets.length) return "미생성";
  if (sets.length === 1 || !split(k)) return `${sets[0].questions.length}개`;
  return (Q.data!.bases?.list ?? []).map((x) => setOf(k, x.basis)).filter((s) => !!s).map((s) => `${BASIS_KO[s!.basis]} ${s!.questions.length}개`).join(" · ");
}

/** 기준 고르기(작업공간 A, 항목 116 (나)): 생기부 기반 = 영재학교용(2학년 2학기까지 생기부) · 과학고용(3학년 1학기까지 생기부).
 *  두 학교 학생은 자소서 기반도 같은 고르기로 영재학교 자소서 · 과학고 자소서(고른 기준은 두 종류가 같이 씀 — 학교를 두 번 고르지 않음).
 *  한 번에 한 묶음만 보인다. 고르기 단추는 묶음이 둘일 때(보기) 또는 관리 권한(만들 기준 고르기)일 때만 — 아니면 지금 묶음의 기준만 알린다 */
function basisBar(app: App, k: IqKind): TemplateResult | typeof nothing {
  const d = Q.data!;
  if (!split(k) || !d.bases) return nothing;
  const cur = d.bases.list.find((x) => x.basis === bOf(k));
  const two = d.sets.filter((s) => s.kind === k).length > 1;
  const ps = k === "ps";
  const info = !cur ? nothing : ps ? html`<span class="note">${cur.ko} = ${cur.school || "(지원학교 없음)"} 자소서로 만든 예상질문</span>`
    : html`<span class="note">${cur.ko} = ${cur.stage_ko} 생기부로 만든 예상질문${cur.applied ? "" : " (이 기준 학교는 지원학교에 없음)"}</span>`;
  if (!two && !can(app, "admission", "admin")) return html`<div class="ps-top noprint">${info}</div>`;
  return html`<div class="ps-top noprint">
    <div class="seg" role="tablist" aria-label=${`${IQ_KO[k]} 기반 기준`}>${d.bases.list.map((x) => {
      const s = setOf(k, x.basis), on = x.basis === bOf(k);
      return html`<button role="tab" aria-selected=${on ? "true" : "false"} class=${on ? "on" : ""} @click=${() => { Q.basis = x.basis; Q.sel = ""; app.redraw(); }}>${x.ko}
        <span class="note">${s ? `${s.questions.length}개` : "미생성"}${ps ? (x.ps_status ? ` · ${x.ps_status}` : "") : x.applied ? " · 지원" : ""}</span></button>`;
    })}</div>${info}</div>`;
}

function makeBtn(app: App, k: IqKind): TemplateResult | undefined {
  if (!can(app, "admission", "admin")) return undefined;
  const d = Q.data!, s = setOf(k), run = !!Q.jobs[jobKey(k, bOf(k))], why = readyWhy(k);
  // 지시문은 종류마다 따로(서버 이름 = "예상질문(자소서 기반)" 등)
  // 작업공간 B 지원학교 미정: 자소서 기반 예상질문은 막힘(생기부 기반은 됨) — 서버 409 target_unset 과 같은 규칙
  const off = !!Q.busy || run || !open() || !!why || !!iqBlock(k) || (k === "ps" && d.target === UNASSIGNED);
  // 학생 답이 있는 묶음은 원장만 다시 만든다 — 다른 계정은 단추 대신 까닭 한 줄(서버 startIq 도 막음, 총괄 msg_fea2cdb2e323)
  if (s && !run && answered(k) && accessOf(app, "admission")?.role !== "owner") return html`<span class="note" data-act="iq-redo-blocked">답변이 있어 다시 만들 수 없음</span>`;
  return html`<button class="btn pri" ?disabled=${off} @click=${() => start(app, k)}>${run ? "만드는 중…" : s ? "다시 만들기" : "만들기"}</button>`;
}
function resetBtn(app: App, k: IqKind): TemplateResult | typeof nothing {
  if (!can(app, "admission", "admin") || !setOf(k)) return nothing;
  const key = jobKey(k, bOf(k));
  return html`<button class="btn bad" ?disabled=${!!Q.busy || !!Q.jobs[key] || !open()} @click=${() => reset(app, k)}>${Q.busy === `reset-${key}` ? "삭제 중…" : `${setKo(k)} 예상질문 전체 초기화`}</button>`;
}

/** AI 키 없음 · 이 종류의 지시문 없음(서버 응답 ai_ready · missing) → 공용 까닭 줄(ailock.ts — 이 화면의 꼴을 공용으로 올림) */
function iqBlock(k: IqKind): AiBlock | null {
  const d = Q.data!, miss = d.missing.filter((n) => n.includes(`${IQ_KO[k]} 기반`));
  if (!d.ai_ready) return { code: "ai_off", msg: "" };
  return miss.length ? { code: "prompt_missing", msg: `AI 지시문이 아직 없습니다(${miss.join(", ")}). 원장님이 면접 › 면접 설정 › AI 지시문에서 넣으면 만들 수 있습니다.`, keys: ["iq_ps"] } : null;
}
/** 아직 만든 예상질문이 없을 때 빈 자리 글(관리): [만들기]가 꺼져 있으면 꺼진 까닭에 맞게(자세한 까닭·링크는 위 안내 줄) */
function emptyWhy(app: App, k: IqKind): string {
  const d = Q.data!, b = iqBlock(k);
  if (!open()) return "입시 관리를 끝낸 학생이거나 보관한 학생이라 만들 수 없습니다.";
  if (k === "ps" && d.target === UNASSIGNED) return "지원학교를 정하면 만들 수 있습니다.";
  if (readyWhy(k)) return "위 안내의 준비가 끝나면 [만들기]로 만들 수 있습니다.";
  if (b?.code === "ai_off") return app.me.user.is_owner ? "서버 설정에 AI 키를 넣으면 만들 수 있습니다." : "AI 키가 들어오면 만들 수 있습니다(원장님이 서버 설정에 넣습니다).";
  if (b) return "AI 지시문을 넣으면 만들 수 있습니다(위 안내의 링크).";
  return "위 [만들기]를 누르면 AI 가 만듭니다.";
}
function callouts(app: App, k: IqKind): TemplateResult {
  const d = Q.data!, admin = can(app, "admission", "admin"), j = Q.jobs[jobKey(k, bOf(k))], why = readyWhy(k);
  return html`
    ${k === "ps" && d.target === UNASSIGNED ? html`<div class="callout al-in noprint" role="status">지원학교가 정해지지 않아 자소서 기반 예상질문을 만들 수 없습니다(생기부 기반은 만들 수 있습니다). 지원·합격 › 합격·링크 › [입시 정보]에서 지원학교를 먼저 정해 주세요.</div>` : nothing}
    ${!open() ? html`<div class="callout al-in noprint" role="status">입시 관리를 끝낸 학생이거나 보관한 학생입니다. 예상질문은 볼 수만 있습니다(다시 관리하면 만들거나 지울 수 있습니다).</div>` : nothing}
    ${j ? html`<div class="callout al-in noprint" role="status"><b>${j.msg}</b> 1~2분쯤 걸립니다. 다른 화면에 가도 서버에서 계속 만듭니다.</div>` : nothing}
    ${admin && open() && why ? html`<div class="callout al-in noprint" role="status">${why}</div>` : nothing}
    ${admin ? aiWhy(app, iqBlock(k), "AI 키가 아직 없어 만들 수 없습니다. 원장님이 서버 설정에 직접 넣으면 쓸 수 있습니다.") : nothing}`;
}

function detail(app: App, k: IqKind, q: IqQ): TemplateResult {
  const a = answerOf(k, q.title);
  return html`<div class="card iq-detail" aria-label="고른 질문"><div class="cb">
    <h3 class="iq-h">${q.title}</h3>
    <div class="iq-sec"><b>🗣️ 면접 질문</b><div class="iq-txt">${q.mainQuestion || "내용 없음"}</div></div>
    <div class="iq-sec"><b>🎯 출제 의도</b><div class="iq-txt">${q.intention || "내용 없음"}</div></div>
    ${q.tailQuestions.length ? html`<div class="iq-sec"><b>🔗 꼬리 질문</b><ul>${q.tailQuestions.map((t) => html`<li>${t}</li>`)}</ul></div>` : nothing}
    <div class="iq-sec iq-ans"><b>✍️ 학생 답</b>${a?.answer.trim() ? html`<span class="note"> ${dt(ymdhm(a.updated_at))} 저장</span>${answerBox(app, k, q.title, a.answer)}`
      : html`<div class="note">학생이 아직 답을 쓰지 않았습니다.</div>`}</div>
  </div></div>`;
}

/** [인쇄·PDF] · 메뉴 인쇄 = 공용 종이 틀(흐르는 종이 — 로고 · 작업공간 · 만든 날 · 쪽 번호 · 누구 것, 출력물 둘러보기 12-17 결정 3).
 *  원본 PDF 와 같은 짜임: 왼쪽 질문·꼬리 질문, 오른쪽 학생 답. 출제 의도는 원본처럼 넣지 않음 */
function iqJob(app: App, k: IqKind, qs: IqQ[]): PaperJob {
  const d = Q.data!, target = d.target === UNASSIGNED || !d.target ? "미정" : d.target;
  const info = [label(d.student), sch(d.student.school_name), `지원학교 ${target}`].filter(Boolean).join(" · ");
  return { t: () => paperSheet({ ws: app.ws, org: wsName(app), title: `${setKo(k)} 기반 예상 면접 질문`, info, center: d.student.center_id },
    html`<div class="tbox"><table class="sp-t"><thead><tr><th>질문</th><th>학생 답</th></tr></thead><tbody>
      ${qs.map((q) => html`<tr><td><b>${q.title}</b><div>${q.mainQuestion}</div>${q.tailQuestions.length ? html`<ul>${q.tailQuestions.map((t) => html`<li>${t}</li>`)}</ul>` : nothing}</td>
        <td>${answerOf(k, q.title)?.answer || ""}</td></tr>`)}
    </tbody></table></div>`, { page: 1, pages: 1, cls: "flow" }), name: iqFileName(setKo(k), label(d.student), sch(d.student.school_name)) };
}
