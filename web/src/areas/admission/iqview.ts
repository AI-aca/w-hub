// 입시 › 학생 한 명 › [예상질문] 탭(원본 과학고 사이트 '예상 면접 질문 연습' 창의 선생님 보기 = 답 확인). 6-10.
//   머리: 학생·학년도·학교·지원학교 칩 + 주 단추 (관리) [만들기/다시 만들기] + [인쇄] · [PDF로 저장]. 본문 위: [자소서 기반 | 생기부 기반] 고르기
//   맨 아래 만든 날 줄 옆: (관리) [○○ 질문과 답 삭제] — 지울 질문 수 · 답 수를 적은 확인 창. 답이 있는 묶음은 원장만(서버 resetIq · 다시 만들기와 같은 규칙, 항목 170)
//   안내 띠는 까닭이 있을 때 한 줄만(만드는 중 > 끝낸 학생 > 지원학교 미정 > 준비 까닭 > AI) · 긴 안내 문장 · 그림 글자 없음(총괄 msg_6193d5f6fc2e)
//   첨삭(6-14, 문서 65 — iqannot.ts): 질문 목록에 '첨삭 n' 칩, 질문 목록 아래 '첨삭 메모 n' 상자, 학생 답 칸에서 문장을 골라 색·메모 달기·색칠 미리 보기
//   왼쪽: 질문 목록(제목 = 원본과 같은 '📝 Q번호. [대분류 - 중분류] 소제목', 답을 썼으면 '답 있음')
//   오른쪽: 고른 질문의 면접 질문·출제 의도·꼬리 질문 + 학생 답(읽기만 — 학생은 링크 화면에서 씀, 6-11)
//   주소: #/<작업공간>/admission/<학생 id>/interview/<등록 줄 번호>
import { html, nothing, type TemplateResult } from "lit-html";

import { dt, toast, ymdhm } from "../../shared/ui/ui";
import { fitDown } from "../../shared/ui/fit";
import { accessOf, type App, can, wsName } from "../../shell/app";
import { head } from "../../shell/layout";
import { parseRoute } from "../../shared/core/route";
import { josa } from "../../shared/core/josa";
import { label, sch } from "./state";
import { essayTabs } from "./essayedit";
import { statusKo } from "./essayschools";
import { workCtl, workOffPage } from "./work";
import { iqFileName } from "./print";
import { menuPrint, type PaperJob, paperSheet, printJob } from "../../shared/ui/paper";
import { savePdf } from "../../shared/ui/paper_pdf";
import { asgBody, asgNow } from "./assignments";
import { stuHead } from "./stuhead";
import { copyLink } from "./scilist";
import { annotsOf, answered, answerOf, BASIS_KO, bOf, IQ_KO, type IqKind, type IqQ, jobKey, load, open, Q, readyWhy, reset, retry, setKo, setOf, split, start } from "./iqstate";
import { failView, loadingView } from "./loading";
import { annotSave, answerBox, notesCard } from "./iqannot";
import "./iq.css";
import { UNASSIGNED } from "./fowords";
import { asgAgain, asgTeacherCard } from "./assignments";
import { admCrumb } from "./crumb";
import { type AiBlock, aiWhy } from "./ailock";
import { noPic, noPicText, tailText } from "./nopic";

/** 다른 주소로 떠났다가 같은 학생 예상질문으로 다시 들어오면 새로 불러온다 — 그사이 3-1 생기부를 올렸거나(과학고용 만들기 잠금이 풀림)
 *  학생이 링크로 답을 썼으면(다시 만들기는 원장만) 앞 내용이 그대로 남아 있었다(입시 걷기 12-22). 불러오는 동안은 앞 내용을 그대로 보인다(load 는 같은 학생이면 고른 종류·기준을 지킴) */
let away = false;
addEventListener("hashchange", () => { const r = parseRoute(); if (r.menu !== "interview" || r.parts[1] !== String(Q.tid)) away = true; });

export function iqMain(app: App, sid: string, tid: number): TemplateResult {
  const off = workOffPage(app, sid, tid);
  if (off) return off;
  // 앞 학생 요청을 기다리지 않는다(불러오는 열쇠 = 등록 번호, 검수 Es150)
  if ((Q.tid !== tid || (!Q.data && !Q.err) || away) && Q.loadingTid !== tid) { if (away) asgAgain(); away = false; void load(app, tid); }
  const d = Q.data;
  if (Q.err && Q.tid === tid) return failView(app, "예상질문을 열 수 없습니다", Q.err, () => retry(app, tid));
  if (!d || d.track_id !== tid) return loadingView(app, sid, "면접 예상질문", tid);
  if (d.student.id !== sid) return failView(app, "예상질문을 열 수 없습니다", "주소의 학생과 입시 등록이 서로 맞지 않습니다. 학생 목록에서 다시 열어 주세요.");
  const k = Q.kind, s = setOf(k), qs = s?.questions ?? [];
  const sel = qs.find((q) => q.title === Q.sel) ?? qs[0];
  const sh = stuHead(app, sid, d.student.school_name);
  if (s) menuPrint("body:not(.stu-body) .iq-grid", () => (Q.data ? iqJob(app, k, bOf(k), qs) : null)); // 브라우저 메뉴 인쇄(Ctrl+P)도 같은 종이(위 띠 · 목록 · 단추가 찍히지 않게)
  // 머리 = 학생 한 명 화면 꼴(항목 117 E9 — 자소서 보기와 같이): 사실 줄(학교 · 센터 등) · 목록으로 돌아가기
  return html`${head({
    crumb: admCrumb(app), title: label(d.student),
    chips: html`${sh.facts}<span class="chip info">${d.school_year}학년도 입시</span>
      <span class="chip">지원학교 ${d.target === UNASSIGNED || !d.target ? "미정" : d.target}</span>
      ${workCtl(app, sid, "interview", tid)}`,
    tabs: essayTabs(app, sid, tid), tab: "interview", save: annotSave(),
    // 주 단추 하나 = (관리) [만들기/다시 만들기] · 보조 = [인쇄] · [PDF로 저장] · (관리) [전체 초기화](삭제 단추)
    primary: makeBtn(app, k),
    actions: html`${sh.back}${s ? html`<button class="btn" @click=${() => void outIq(app, k, printJob)}>인쇄</button><button class="btn" @click=${() => void outIq(app, k, savePdf)}>PDF로 저장</button>` : nothing}
      ${can(app, "admission", "editor") && open() ? html`<button class="btn" data-act="adm-link-copy" title="학생이 이 링크로 예상질문 답을 연습합니다" @click=${() => void copyLink({ track_id: tid }, label(d.student))}>학생 링크 복사</button>` : nothing}`,
  })}<div class=${`content iqc-${k}`}>
    <div class="ps-top noprint">
      <div class="seg" role="tablist" aria-label="예상질문 종류">${(["ps", "record"] as const).map((x) => html`<button role="tab" aria-selected=${k === x ? "true" : "false"} class=${`iqt-${x}${k === x ? " on" : ""}`}
        @click=${() => { Q.kind = x; Q.sel = ""; app.redraw(); }}>${josa(IQ_KO[x], "으로")} 만든 질문 <span class="note">${countOf(x)}</span></button>`)}</div>
    </div>
    ${basisBar(app, k)}
    ${app.ws === "yonsei" ? asgTeacherCard(app, tid, () => void outAsg(app, tid)) : nothing}
    ${callouts(app, k)}
    ${s ? html`<div class="iq-grid noprint" ${fitDown(true)}>
        <div class="card iq-list" aria-label="질문 목록"><div class="ch"><h3>학생 답 ${answered(k)}/${qs.length}</h3></div>
          <div class="cb">${qs.map((q) => html`<button class="iq-item ${q === sel ? "on" : ""}" aria-pressed=${q === sel ? "true" : "false"} @click=${() => { Q.sel = q.title; app.redraw(); }}>
            <span class="iq-t">${noPic(q.title)}</span>${(answerOf(k, q.title)?.answer ?? "").trim() ? html`<span class="chip ok">답 있음</span>` : html`<span class="chip">답 없음</span>`}
            ${annotsOf(k, q.title).length ? html`<span class="chip">첨삭 ${annotsOf(k, q.title).length}</span>` : nothing}</button>`)}</div></div>
        ${sel ? detail(app, k, sel) : nothing}
        ${sel ? notesCard(app, k, sel.title, answerOf(k, sel.title)?.answer ?? "") : nothing}
      </div>
      <div class="noprint iq-made"><span class="note" data-testid="iq-made">${dt(ymdhm(s.created_at))} · ${s.by_name || "관리자"} 만듦</span>${resetBtn(app, k)}</div>`
      : html`<div class="card"><div class="empty">아직 만든 ${setKo(k)} 예상질문이 없습니다.${hereMake(app, k)}</div></div>`}
  </div>`;
}

/** 종류 단추의 개수 글: 묶음이 없으면 '미생성', 생기부 기반 두 기준 묶음이면 '영재학교용 n개 · 과학고용 m개' */
function countOf(k: IqKind): string {
  const sets = (Q.data?.sets ?? []).filter((s) => s.kind === k);
  if (!sets.length) return "아직 없음";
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
  // 그 기준이 무엇으로 만든 질문인지(설명 문장 대신 탭에 올리면 보이는 글 — 긴 안내 문장 없음, 항목 170)
  const what = (x: (typeof d.bases.list)[number]) => (ps ? `${x.ko} = ${x.school || "(지원학교 없음)"} 자소서로 만든 예상질문`
    : `${x.ko} = ${x.stage_ko} 생기부로 만든 예상질문${x.applied ? "" : " (이 학교는 지원학교에 없음)"}`);
  if (!two && !can(app, "admission", "admin")) return html`<div class="ps-top noprint"><span class="note" title=${cur ? what(cur) : ""}>${cur?.ko ?? ""}</span></div>`;
  return html`<div class="ps-top noprint">
    <div class="seg" role="tablist" aria-label=${`질문을 쓸 학교`}>${d.bases.list.map((x) => {
      const s = setOf(k, x.basis), on = x.basis === bOf(k);
      return html`<button role="tab" aria-selected=${on ? "true" : "false"} class=${on ? "on" : ""} title=${what(x)} @click=${() => { Q.basis = x.basis; Q.sel = ""; app.redraw(); }}>${x.ko}
        <span class="note">${s ? `${s.questions.length}개` : "아직 없음"}${ps ? (x.ps_status ? ` · ${statusKo(x.ps_status)}` : "") : x.applied ? " · 지원" : ""}</span></button>`;
    })}</div></div>`;
}

function makeBtn(app: App, k: IqKind): TemplateResult | undefined {
  if (!can(app, "admission", "admin")) return undefined;
  const d = Q.data!, s = setOf(k), run = !!Q.jobs[jobKey(k, bOf(k))], why = readyWhy(k);
  // 빈 묶음(만드는 중 아님)은 머리 단추를 두지 않는다 — 가운데 [질문 만들기] 하나만(총괄 12-22: 꺼진 단추 둘이 함께 보임)
  if (!s && !run) return undefined;
  // 지시문은 종류마다 따로(서버 이름 = "예상질문(자소서 기반)" 등)
  // 작업공간 B 지원학교 미정: 자소서 기반 예상질문은 막힘(생기부 기반은 됨) — 서버 409 target_unset 과 같은 규칙
  const off = !!Q.busy || run || !open() || !!why || !!iqBlock(k) || (k === "ps" && d.target === UNASSIGNED);
  // 학생 답이 있는 묶음은 원장만 다시 만든다 — 다른 계정은 단추 대신 까닭 한 줄(서버 startIq 도 막음, 총괄 msg_fea2cdb2e323)
  if (s && !run && answered(k) && accessOf(app, "admission")?.role !== "owner") return html`<span class="note" data-act="iq-redo-blocked">학생 답이 있어 원장님만 다시 만들 수 있습니다</span>`;
  return html`<button class="btn pri" ?disabled=${off} @click=${() => start(app, k)}>${run ? "만드는 중…" : s ? "다시 만들기" : "만들기"}</button>`;
}
/** 빈 묶음 칸 안의 [질문 만들기](관리 — 빈 묶음의 주 단추 하나, 머리에는 단추를 두지 않음). 못 만들면 단추는 꺼지고 옆에 '위 안내' 한 줄 — 까닭 글은 바로 위 안내 줄(callouts)에 이미 있어 되풀이하지 않음(찾기 시험 A33) */
function hereMake(app: App, k: IqKind): TemplateResult | typeof nothing {
  // 만드는 중이면 두지 않음(머리의 '만드는 중…'과 위 안내 줄이 보임 — 같은 단추 둘 X)
  if (Q.jobs[jobKey(k, bOf(k))]) return nothing;
  // 관리 아닌 계정(편집·열람): 단추 대신 누가 만드는지 한 줄 — 생기부 일괄 올리기의 '진단은 관리 권한 선생님이 합니다'와 같은 꼴(A 선생님 하루 걷기)
  if (!can(app, "admission", "admin")) return html`<p class="note" data-act="iq-make-who" style="margin:8px 0 0">예상질문은 관리 권한 선생님이 만듭니다.</p>`;
  const d = Q.data!, b = iqBlock(k);
  const why = !open() || (k === "ps" && d.target === UNASSIGNED) || !!readyWhy(k) || !!b;
  return html`<div style="margin-top:12px;display:flex;gap:8px;align-items:center;justify-content:center;flex-wrap:wrap">
    <button class="btn pri" data-act="iq-make-here" ?disabled=${!!Q.busy || why} @click=${() => start(app, k)}>질문 만들기</button>
    ${why ? html`<span class="note" data-act="iq-make-why">위 안내를 먼저 해결하면 만들 수 있습니다.</span>` : nothing}</div>`;
}
function resetBtn(app: App, k: IqKind): TemplateResult | typeof nothing {
  if (!can(app, "admission", "admin") || !setOf(k)) return nothing;
  // 학생 답이 있는 묶음은 원장만 삭제한다 — 다른 계정은 단추 대신 까닭 한 줄(서버 resetIq 도 막음, 다시 만들기와 같은 규칙)
  if (answered(k) && accessOf(app, "admission")?.role !== "owner") return html`<span class="note" data-act="iq-reset-blocked">학생 답이 있어 원장님만 삭제할 수 있습니다</span>`;
  const key = jobKey(k, bOf(k));
  return html`<button class="btn bad" data-act="iq-reset" ?disabled=${!!Q.busy || !!Q.jobs[key] || !open()} @click=${() => reset(app, k)}>${Q.busy === `reset-${key}` ? "삭제 중…" : resetKo(k)}</button>`;
}
/** 지우기 단추 · 확인 창 이름 = 하는 일 그대로(질문과 그 질문에 쓴 학생 답이 함께 삭제됨) */
export const resetKo = (k: IqKind): string => `${setKo(k)} 질문과 답 삭제`;

/** AI 키 없음 · 이 종류의 지시문 없음(서버 응답 ai_ready · missing) → 공용 까닭 줄(ailock.ts — 이 화면의 꼴을 공용으로 올림) */
function iqBlock(k: IqKind): AiBlock | null {
  const d = Q.data!, miss = d.missing.filter((n) => n.includes(`${IQ_KO[k]} 기반`));
  if (!d.ai_ready) return { code: "ai_off", msg: "" };
  return miss.length ? { code: "prompt_missing", msg: `AI 지시문이 아직 없습니다(${miss.join(", ")}). 원장님이 면접 › 면접 설정 › AI 지시문에서 넣으면 만들 수 있습니다.`, keys: ["iq_ps"] } : null;
}
function callouts(app: App, k: IqKind): TemplateResult | typeof nothing {
  // 까닭이 있을 때 한 줄만(우선순위 순 — 만드는 중이면 다른 까닭은 뜻이 없음)
  const d = Q.data!, admin = can(app, "admission", "admin"), j = Q.jobs[jobKey(k, bOf(k))], why = readyWhy(k);
  const line = (t: TemplateResult | string) => html`<div class="callout al-in noprint" role="status">${t}</div>`;
  if (j) return line(html`<b>${j.msg}</b> · 1~2분(다른 화면에 가도 계속 만듭니다)`);
  if (!open()) return line("입시를 끝냈거나 명단에서 뺀 학생이라 볼 수만 있습니다.");
  if (k === "ps" && d.target === UNASSIGNED) return line("지원학교가 미정입니다. 지원·합격 › 지원 결과 표의 [고치기]에서 정해 주세요.");
  if (admin && why) return line(why);
  return admin ? aiWhy(app, iqBlock(k), "AI 키가 아직 없어 만들 수 없습니다. 원장님이 서버 설정에 직접 넣으면 쓸 수 있습니다.") : nothing;
}

function detail(app: App, k: IqKind, q: IqQ): TemplateResult {
  const a = answerOf(k, q.title);
  return html`<div class="card iq-detail" aria-label="고른 질문"><div class="cb">
    <h3 class="iq-h">${noPic(q.title)}</h3>
    <div class="iq-sec"><b class="iq-n">${IQ_KO[k]} 질문</b><div class="iq-txt">${noPicText(q.mainQuestion) || "내용 없음"}</div></div>
    <div class="iq-sec"><b>출제 의도</b><div class="iq-txt">${noPicText(q.intention) || "내용 없음"}</div></div>
    ${q.tailQuestions.length ? html`<div class="iq-sec"><b>꼬리 질문</b><ul>${q.tailQuestions.map((t) => html`<li>${tailText(noPicText(t))}</li>`)}</ul></div>` : nothing}
    <div class="iq-sec iq-ans"><b class="iq-n">학생 답</b>${a?.answer.trim() ? html`<span class="note"> ${dt(ymdhm(a.updated_at))} 저장</span>${answerBox(app, k, q.title, a.answer)}`
      : html`<div class="note">학생이 아직 답을 쓰지 않았습니다.</div>`}</div>
  </div></div>`;
}

/** 공통과제 답 종이(작업공간 B): 머리는 아래 예상질문 종이와 같고, 표는 학생 링크의 공통과제 종이와 같음 */
function asgPaper(app: App, s: NonNullable<typeof Q.data>["student"], year: string, body: TemplateResult): PaperJob & { name: string } {
  const info = html`<b>${label(s)}</b>${["", sch(s.school_name), year].filter((x, i) => !i || x).join(" · ")}`;
  return { t: () => paperSheet({ ws: app.ws, org: wsName(app), title: "공통과제", info, center: s.center_id }, body, { page: 1, pages: 1, cls: "flow" }), name: `[공통과제] ${s.name}` };
}
/** [공통과제 답 PDF로 저장]: outIq 와 같게 누를 때 새로 받은 답으로. 못 받았거나 그사이 다른 학생으로 옮겼으면 내보내지 않음 */
async function outAsg(app: App, tid: number): Promise<void> {
  const s = Q.data!.student, d = await asgNow(app, tid);
  if (!d || !parseRoute().parts.includes(String(tid))) return;
  if (!d.generated) return toast("그사이 다른 분이 이 학년도 공통과제를 삭제해 내보낼 것이 없습니다.", "bad");
  return savePdf(asgPaper(app, s, `${d.school_year}학년도`, asgBody(d)));
}
/** [인쇄] · [PDF로 저장]: 누를 때 새로 받은 질문 · 답으로 만든다(화면을 열어 둔 사이 학생이 고친 답 · 다른 분이 만든 질문, 목록 109번 — 자소서 outEssay 와 같은 길).
 *  못 받았으면 내보내지 않는다 — 화면에 까닭과 [다시 시도]. 메뉴 인쇄(Ctrl+P)는 브라우저가 기다려 주지 않아 화면에 보이는 것 그대로 */
async function outIq(app: App, k: IqKind, out: (j: PaperJob & { name: string }) => Promise<void>): Promise<void> {
  const b = bOf(k); // 기다리는 사이 다른 묶음을 골라도 누른 묶음으로
  if (!await load(app, Q.tid)) return;
  const s = setOf(k, b);
  if (!s) return toast("그사이 다른 분이 이 질문을 삭제해 내보낼 것이 없습니다.", "bad");
  return out(iqJob(app, k, b, s.questions));
}
/** [인쇄] · [PDF로 저장] · 메뉴 인쇄 = 공용 종이 틀(흐르는 종이 — 로고 · 작업공간 · 만든 날 · 쪽 번호 · 누구 것, 출력물 둘러보기 12-17 결정 3).
 *  원본 PDF 와 같은 짜임: 왼쪽 질문·꼬리 질문, 오른쪽 학생 답. 출제 의도는 원본처럼 넣지 않음 */
function iqJob(app: App, k: IqKind, b: ReturnType<typeof bOf>, qs: IqQ[]): PaperJob & { name: string } {
  const d = Q.data!, target = d.target === UNASSIGNED || !d.target ? "미정" : d.target;
  const info = html`<b>${label(d.student)}</b>${["", sch(d.student.school_name), `지원학교 ${target}`].filter((x, i) => !i || x).join(" · ")}`;
  const meta = { ws: app.ws, org: wsName(app), title: `${setKo(k, b)} 예상 면접 질문`, info, center: d.student.center_id };
  // 글을 여기서 다 정해 둔다: 로고 · PDF 도구를 기다리는 사이 다른 학생을 열어도 그 학생의 답이 이 종이에 들어가지 않게
  const body = html`<div class="tbox"><table class="sp-t"><thead><tr><th>질문</th><th>학생 답</th></tr></thead><tbody>
      ${qs.map((q) => html`<tr><td><b>${noPic(q.title)}</b><div>${noPicText(q.mainQuestion)}</div>${q.tailQuestions.length ? html`<ul>${q.tailQuestions.map((t) => html`<li>${tailText(noPicText(t))}</li>`)}</ul>` : nothing}</td>
        <td>${answerOf(k, q.title, b)?.answer || ""}</td></tr>`)}
    </tbody></table></div>`;
  return { t: () => paperSheet(meta, body, { page: 1, pages: 1, cls: "flow" }), name: iqFileName(setKo(k, b), label(d.student), sch(d.student.school_name)) };
}
