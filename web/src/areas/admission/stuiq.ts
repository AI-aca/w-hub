// 학생 링크 화면 › 예상질문 연습(6-11) — 원본(과학고 사이트 eb11e38) '예상 면접 질문 연습' 학생 보기.
//   첫 화면 = 자기 한 줄(학년도·센터명·학생명·현재 학교·지원학교·수학 담당·과학 담당·생기부 기반 연습·자소서 기반 연습). 질문이 있으면 [연습하기], 없으면 '미생성'.
//   연습 창: 왼쪽 질문 목록 → 🗣️ 면접 질문 · 🎯 출제 의도 · 🔗 꼬리 질문 · ✍️ 내 답(쓰기). 다른 질문으로 옮겨도 쓴 답은 이 창에 남는다.
//   위 줄에 '💾 답변이 바뀐 질문(저장 반영)' · '🔒 답변이 바뀌지 않은 질문(저장 미반영)'. [답변 저장하기] = 확인 뒤 바뀐 답만 저장(규칙은 서버 lib saveAnswers).
//   [인쇄] · [PDF로 저장] = 왼쪽 질문·꼬리 질문, 오른쪽 내 답 표(출제 의도 뺌), 파일 이름 '[종류_예상질문] 이름(현재 학교)' — 원본과 같음.
//   동시 수정 보호(서버 SV4/5): 불러올 때 받은 종류별 마지막 저장 시각(answers_updated_at)을 저장할 때 base_at 으로 보낸다.
//     다른 창·선생님이 그사이 저장했으면 서버가 409 로 거절 → 내 답은 화면에 그대로 두고 [최신 불러오기] / [내 내용 유지]를 고르게 한다.
//   첨삭(6-14, 문서 65): 선생님이 단 색·메모를 읽기만 — 질문 단추 '첨삭 n', 내 답 칸 안에 색(항목 116, 원본 iv_annot.js — 칠한 곳을 누르면 메모), 질문 목록 아래 '첨삭 메모 n' 상자(원본 8816c74 자리).
//     첨삭이 없으면 상자·색 모두 안 보임. 위치는 쓰는 중인 답(Q.drafts)으로 바로 다시 계산(못 찾으면 '원문 수정됨'). 학생은 첨삭을 바꾸는 동작이 없다(서버에도 없음).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { ask, errMsg, leavingPage, toast } from "../../shared/ui/ui";
import { saveState, type SaveSt } from "../../shared/ui/save_state";
import { type Home, isFoHome, redraw, rowCard, sapi, ST } from "./studentpage";
import { homeSchools } from "./stuessay";
import { retryable, saveDone, saveFailed, stuFail } from "./stufail";
import { stuAsgOpen } from "./assignments";
import { iqFileName } from "./print";
import { stuButtons, type StuJob, stuJob, stuWho } from "./stupaper";
import { menuPrint } from "../../shared/ui/paper";
import { annotList, type AnnotView, layoutAnnots, segsOf } from "./annot_layout";
import { annotField, annotGoTo, annotSync } from "./annot_field";
import "./iq.css";
import { grow } from "../../shared/ui/textbox";
import { fitDown } from "../../shared/ui/fit";
import { noPic, noPicText, tailText } from "./nopic";

type Kind = "ps" | "record";
const KO: Record<Kind, string> = { ps: "자소서", record: "생기부" };
/** 생기부 기반 기준(항목 116 (나), 작업공간 A 만): '' = 과학고용(3학년 1학기까지 생기부) · 'gifted' = 영재학교용(2학년 2학기까지 생기부). 묶음마다 따로 연습·저장 */
type Basis = "" | "gifted";
const BASIS_KO: Record<Basis, string> = { "": "과학고용", gifted: "영재학교용" };
const setKey = (k: Kind, b: Basis): string => (b ? `${k}_${b}` : k);
interface IqQ { title: string; mainQuestion: string; intention: string; tailQuestions: string[] }
/** 답 첨삭(6-14 자리): 표 admission.interview_annotations 와 같은 칸(종류·기준·질문 제목·문장·몇 번째·색·메모) */
export interface IqAnnot extends AnnotView { id: number; kind: Kind; basis?: Basis; question_title: string }
interface Resp {
  student: { name: string; school_name: string }; target: string; sets: { kind: Kind; basis?: Basis; ko?: string; questions: IqQ[] }[];
  answers: { kind: Kind; basis?: Basis; title: string; answer: string }[];
  /** 묶음 열쇠(setKey)별 마지막 저장 시각(없으면 null) — 저장할 때 base_at */
  answers_updated_at?: Partial<Record<string, string | null>>;
  annotations?: IqAnnot[];
}
interface SaveResp { saved: number; answers_updated_at?: string | null }
const Q = {
  kind: null as Kind | null, basis: "" as Basis, data: null as Resp | null, err: "", again: false, sel: "", drafts: {} as Record<string, string>, busy: false,
  /** 보냈지만 답을 못 받은 답(묶음 열쇠별 — 서버에는 들어갔을 수 있음). 더 고쳐 다시 보낼 때 같이 보내, 내 앞 저장을 '다른 창이 먼저 저장'으로 알리지 않게 */
  lost: {} as Record<string, { title: string; answer: string }[]>,
  /** 저장 표시(공용 saveState) · 까닭 · 409 충돌(다른 창·선생님이 먼저 저장) 복구 창 · qchg = 409 질문이 바뀜(questions_changed — 충돌과 다른 안내) */
  st: "" as SaveSt, stMsg: "", conflict: false, qchg: false,
};
/** 질문이 바뀌어 저장하지 못함(서버 lib saveAnswers 409 questions_changed, 항목 117) — 쓴 답은 화면에 그대로 둔다 */
const QCHG = "선생님이 예상질문을 바꿔서 저장되지 않았습니다. 쓴 답은 이 화면에 그대로 있습니다. 필요하면 복사해 둔 뒤 새로 고침해서 다시 저장해 주세요.";
const mine = (x: { kind: Kind; basis?: Basis }): boolean => x.kind === Q.kind && (x.basis ?? "") === Q.basis;
const curSet = () => Q.data?.sets.find(mine);
const qs = (): IqQ[] => curSet()?.questions ?? [];
/** 연습 창 제목·인쇄에 쓰는 이름: '자소서' · '생기부' · '생기부(영재학교용)' */
const setName = (): string => (curSet()?.ko ? `${KO[Q.kind!]}(${curSet()!.ko})` : KO[Q.kind!]);
const orig = (title: string): string => Q.data?.answers.find((a) => mine(a) && a.title === title)?.answer ?? "";
const draft = (title: string): string => Q.drafts[title] ?? orig(title);
const isChanged = (title: string): boolean => draft(title).trim() !== orig(title).trim();
const short = (title: string) => noPic(title).split(".")[0]; // 그림 글자는 화면에서만 뗌(저장된 제목은 그대로)
const iqDirty = (): boolean => !!Q.kind && qs().some((q) => isChanged(q.title));
const annotsOf = (title: string): IqAnnot[] => (Q.data?.annotations ?? []).filter((a) => mine(a) && a.question_title === title);
addEventListener("beforeunload", (e) => { if (iqDirty() && !leavingPage()) { e.preventDefault(); e.returnValue = ""; } });

export function iqHome(h: Home): TemplateResult {
  if (Q.kind) return practice();
  // 작업공간 A 생기부 기반: 기준 묶음마다 [연습하기](영재학교용 먼저). 묶음이 하나면 그 하나만 — 기준 이름은 늘 보인다
  //   자소서 기반은 영재학교·과학고 자소서를 둘 다 쓰는 학생만 학교마다(항목 116) — 그때도 기준 이름을 늘 보인다
  const split = !isFoHome(h), psSplit = split && ((h.schools?.length ?? 0) > 1 || !!h.interviews.ps_gifted);
  const one = (k: Kind, b: Basis) => {
    const n = h.interviews[setKey(k, b) as keyof Home["interviews"]];
    return n ? html`<span style="display:inline-flex;gap:4px;align-items:center"><span class="note">${(k === "record" ? split : psSplit) ? `${BASIS_KO[b]} ` : ""}${n}문항</span>
      <button class="btn sm" @click=${() => open(k, b)}>연습하기</button></span>` : null; // 설명 다음 단추
  };
  const cell = (k: Kind) => {
    const list = (["gifted", ""] as Basis[]).map((b) => one(k, b)).filter((x) => !!x);
    return list.length ? html`<span style="display:inline-flex;flex-direction:column;gap:4px;align-items:flex-start">${list}</span>` : html`<span class="note">아직 없음</span>`;
  };
  // 작업공간 B(외고·국제고): 담당 1칸·공통과제 줄, 자소서 기반은 지원학교 미정이면 막힘(선생님도 만들 수 없음)
  if (isFoHome(h)) return html`<h1 class="stu-h">과제 및 예상질문 연습</h1>${rowCard([
    ["현재 학교", h.student.school_name], ["지원학교", h.undecided || !h.target ? "미정" : h.target],
    ["담당 선생님", h.teacher_name ?? ""], ["공통과제", h.has_common_assignment ? html`<button class="btn sm" @click=${() => stuAsgOpen(sapi, redraw)}>연습하기</button>` : html`<span class="note">아직 없음</span>`],
    ["생기부로 만든 질문", cell("record")], ["자소서로 만든 질문", h.undecided && !h.interviews.ps ? html`<span class="note">지원학교를 정한 뒤 만들어집니다</span>` : cell("ps")],
  ], "내 과제 및 예상질문 연습")}`;
  return html`<h1 class="stu-h">예상질문 연습</h1>${rowCard([
    ["센터명", h.student.center], ["현재 학교", h.student.school_name], ["지원학교", homeSchools(h)], // 학년도·학생명은 화면 맨 위 한 줄에 있음 · 지원학교는 자소서 카드와 같은 꼴
    ["수학 선생님", h.math_teacher], ["과학 선생님", h.science_teacher], ["생기부로 만든 질문", cell("record")], ["자소서로 만든 질문", cell("ps")],
  ], "내 예상질문 연습")}`;
}

async function open(k: Kind, b: Basis = ""): Promise<void> {
  Object.assign(Q, { kind: k, basis: b, data: null, err: "", sel: "", drafts: {}, st: "", stMsg: "", conflict: false, qchg: false }); redraw(); scrollTo(0, 0);
  try { Q.data = await sapi<Resp>("stuIqGet"); Q.lost = {}; Q.sel = qs()[0]?.title ?? ""; } catch (e) { Q.err = errMsg(e); Q.again = retryable(e); }
  redraw();
}
async function close(): Promise<void> {
  if (iqDirty() && !(await ask("창 닫기", "저장하지 않은 내용은 모두 사라집니다. 정말 창을 닫으시겠습니까?", "닫기"))) return;
  Object.assign(Q, { kind: null, data: null, drafts: {}, st: "", stMsg: "", conflict: false, qchg: false }); redraw();
}

function practice(): TemplateResult {
  const top = html`<div class="ps-top noprint"><button class="btn sm" @click=${() => close()}>← 닫기</button><span class="sp"></span>
    ${saveState(Q.st === "saved" && iqDirty() ? "" : Q.st, { detail: Q.stMsg, retry: Q.st === "failed" && !Q.conflict && !Q.qchg ? () => void save() : undefined })}
    ${Q.data && qs().length ? html`${stuButtons(() => iqJob(Q.data!, qs()))}
      <button class="btn pri" ?disabled=${Q.busy || Q.conflict} @click=${() => save()}>${Q.busy ? "저장 중…" : "답 저장"}</button>` : nothing}</div>`;
  if (Q.err) return html`${top}<div class="card">${stuFail(Q.err, Q.again && Q.kind ? () => void open(Q.kind!, Q.basis) : null)}</div>`;
  if (!Q.data) return html`${top}<div class="loading">불러오는 중…</div>`;
  const list = qs(), q = list.find((x) => x.title === Q.sel) ?? list[0];
  if (!q) return html`${top}<div class="card"><div class="empty">${setName()} 예상질문이 아직 없습니다.</div></div>`;
  menuPrint("body.stu-body .iq-grid", () => (Q.data && qs().length ? iqJob(Q.data, qs()) : null)); // 브라우저 메뉴 인쇄(Ctrl+P)도 같은 종이
  const ch = list.filter((x) => isChanged(x.title)).map((x) => short(x.title)), un = list.filter((x) => !isChanged(x.title)).map((x) => short(x.title));
  return html`${top}
    <h1 class="stu-h noprint">${setName()} 예상 질문 연습</h1>
    ${Q.conflict ? conflictBox() : nothing}
    ${Q.qchg ? html`<div class="callout al-in noprint" role="alert" aria-label="질문이 바뀜"><b>질문이 바뀌었습니다.</b> ${QCHG}</div>` : nothing}
    <div class="card stu-ind noprint" role="status" aria-label="저장 상태"><div class="cb">
      <div><span class="chip info">저장 반영</span> <b>답이 바뀐 질문 : </b><b class="stu-hi">${ch.join(" / ") || "없음"}</b></div>
      <div><span class="chip">저장 미반영</span> 답이 바뀌지 않은 질문 : ${un.join(" / ") || "없음"}</div></div></div>
    <div class="iq-grid noprint" ${fitDown(true)}>
      <div class="card iq-list" aria-label="질문 목록"><div class="cb">${list.map((x) => html`<button class=${x.title === q.title ? "iq-item on" : "iq-item"}
        aria-current=${x.title === q.title ? "true" : "false"} @click=${() => { Q.sel = x.title; redraw(); }}><span class="iq-t">${noPic(x.title)}</span>
        ${isChanged(x.title) ? html`<span class="chip info">고침</span>` : draft(x.title).trim() ? html`<span class="chip ok">답 있음</span>` : nothing}
        ${annotsOf(x.title).length ? html`<span class="chip">첨삭 ${annotsOf(x.title).length}</span>` : nothing}</button>`)}</div></div>
      <div class="card iq-detail" aria-label="고른 질문"><div class="cb">
        <h3 class="iq-h">${noPic(q.title)}</h3>
        <div class="iq-sec"><b>면접 질문</b><div class="iq-txt">${noPicText(q.mainQuestion) || "내용 없음"}</div></div>
        <div class="iq-sec"><b>출제 의도</b><div class="iq-txt">${noPicText(q.intention) || "내용 없음"}</div></div>
        ${q.tailQuestions.length ? html`<div class="iq-sec"><b>꼬리 질문</b><ul>${q.tailQuestions.map((t) => html`<li>${tailText(noPicText(t))}</li>`)}</ul></div>` : nothing}
        <div class="iq-sec iq-ans"><b>내 답</b>
          ${answerField(q.title, html`<textarea ${grow()} ${annotSync(segsOf([draft(q.title)], "", false)[0], layoutAnnots(draft(q.title), annotsOf(q.title)).shown)} class="ps-ta" data-max="20000" aria-label="내 답" .value=${live(draft(q.title))}
            placeholder="해당 질문에 대한 면접 답을 쓰십시오… (질문 탭을 이동해도 내용은 임시 유지되지만, 반드시 [답 저장]을 눌러야 최종 서버에 저장됩니다.)"
            @input=${(e: Event) => { const v = (e.target as HTMLTextAreaElement).value; if (v === orig(q.title)) delete Q.drafts[q.title]; else Q.drafts[q.title] = v; redraw(); }}></textarea>`)}</div>
      </div></div>
      ${notes(q.title)}
    </div>`;
}

/** 내 답 한 칸(항목 116): 선생님 첨삭 색이 칸 안에(원본 iv_annot.js 학생 보기 — 칠한 곳을 누르면 메모). 답을 고치면 지금 글 기준으로 자리를 다시 찾는다 */
const answerField = (title: string, ta: TemplateResult) => annotField(draft(title), segsOf([draft(title)], "", false)[0], layoutAnnots(draft(title), annotsOf(title)).shown, ta);

/** 질문 목록 아래 '첨삭 메모 n'(읽기만, 없으면 안 보임). 문장을 누르면 내 답 칸의 그 문장으로 */
function notes(title: string): TemplateResult | typeof nothing {
  const list = annotsOf(title);
  if (!list.length) return nothing;
  return html`<div class="card iq-notes" aria-label="첨삭 메모"><div class="ch"><h3>첨삭 메모 ${list.length}</h3></div><div class="cb">
    <p class="note" style="margin:0 0 4px">선생님이 내 답에 단 색과 메모입니다. 답을 고치면 위치를 다시 찾습니다(못 찾으면 '원문 수정됨').</p>${annotList(draft(title), list, (x) => annotGoTo(document.querySelector(".iq-detail") ?? document, x))}</div></div>`;
}

/** 409 충돌 복구: 내 답은 그대로 두고 고르게 한다 — 최신 불러오기(내 고친 답 버림) / 내 내용 유지(최신 저장 시각만 받아 다시 저장) */
const conflictBox = () => html`<div class="callout al-in noprint" role="alert" aria-label="저장 충돌"><b>다른 창이나 선생님이 이 답을 먼저 저장했습니다.</b>
  내가 쓴 답은 이 화면에 그대로 있고, 아직 저장되지 않았습니다. 어떻게 할지 골라 주세요.
  <div class="ps-row" style="margin:8px 0 0"><button class="btn" ?disabled=${Q.busy} @click=${() => takeLatest()}>다시 불러오기</button>
    <button class="btn" ?disabled=${Q.busy} @click=${() => keepMine()}>내 내용 유지</button></div></div>`;

/** 서버의 최신 답·저장 시각 받기(내 고친 답 Q.drafts 는 건드리지 않음) */
async function refresh(): Promise<boolean> {
  try { Q.data = await sapi<Resp>("stuIqGet"); Q.lost = {}; return true; } catch (e) { toast(errMsg(e), "bad"); return false; }
}
async function takeLatest(): Promise<void> {
  if (iqDirty() && !(await ask("다시 불러오기", "먼저 저장된 답을 불러옵니다. 이 화면에서 고친 답(저장 안 됨)은 사라집니다. 불러오시겠습니까?", "불러오기"))) return;
  Q.busy = true; redraw();
  if (await refresh()) Object.assign(Q, { drafts: {}, conflict: false, st: "", stMsg: "" });
  Q.busy = false; redraw();
}
async function keepMine(): Promise<void> {
  Q.busy = true; redraw();
  const ok = await refresh();
  Q.busy = false;
  if (!ok) { redraw(); return; }
  Object.assign(Q, { conflict: false, st: "", stMsg: "" }); redraw();
  // 먼저 저장된 답 대신 이 화면의 답으로 저장(다시 확인 창) — 고치지 않은 질문은 최신 답이 그대로 보인다
  await save();
}

async function save(): Promise<void> {
  const list = qs(), ch = list.filter((x) => isChanged(x.title)), k = Q.kind!;
  if (!ch.length) { toast("고친 답이 없어 서버에 저장할 내용이 없습니다."); return; }
  const un = list.filter((x) => !isChanged(x.title)).map((x) => short(x.title));
  const msg = `[저장 확인]\n- 답이 바뀐 질문(저장 반영) : ${ch.map((x) => short(x.title)).join(" / ")}\n- 답이 바뀌지 않은 질문(저장 미반영) : ${un.join(" / ") || "없음"}\n\n바뀐 답을 서버에 일괄 저장하시겠습니까?`;
  if (!(await ask("답 저장", msg, "저장"))) return;
  const items = ch.map((x) => ({ title: x.title, answer: draft(x.title) }));
  const was = Q.data!, at = was.answers_updated_at, b = Q.basis, key = setKey(k, b);
  Q.busy = true; Q.st = "saving"; Q.stMsg = ""; Q.qchg = false; redraw();
  try {
    // basis = 보고 있는 묶음의 기준(생기부 기반 · 두 학교 학생의 자소서 기반 — 서버가 그 묶음 답만 저장. 나뉘지 않는 묶음의 ''는 서버가 그대로 받음)
    const r = await sapi<SaveResp>("stuIqSave", { kind: k, basis: b, items, ...(at ? { base_at: at[key] ?? "" } : {}), ...(Q.lost[key] ? { was: Q.lost[key] } : {}) });
    delete Q.lost[key];
    if (Q.data !== was) { // 기다리는 사이 연습 창을 닫음(또는 다른 묶음을 엶): 저장된 것을 알리고, 그 묶음의 칸은 건드리지 않음(틀304)
      saveDone("iq"); toast("작성하신 답을 저장했습니다.", "ok", { away: true });
      if (Q.data && Q.kind === k && Q.basis === b) await refresh(); // 같은 묶음을 다시 연 것: 저장 앞의 답이 남지 않게
      return;
    }
    // 서버가 받은 답을 이 화면의 원본으로(다시 불러오지 않음 — 그사이 남이 저장한 것을 몰래 섞지 않게), 새 저장 시각을 다음 base_at 으로
    const d = Q.data!;
    for (const it of items) {
      const now = draft(it.title), a = d.answers.find((x) => mine(x) && x.title === it.title);
      if (a) a.answer = it.answer; else d.answers.push({ kind: k, basis: b, title: it.title, answer: it.answer });
      if (now === it.answer) delete Q.drafts[it.title]; else Q.drafts[it.title] = now; // 저장하는 동안 더 쓴 답은 남긴다
    }
    if (r.answers_updated_at !== undefined) d.answers_updated_at = { ...d.answers_updated_at, [key]: r.answers_updated_at };
    Q.st = "saved"; saveDone("iq");
    toast(items.some((it) => Q.drafts[it.title] !== undefined) ? "저장했습니다. 저장하는 동안 더 쓴 답은 아직 저장 전입니다." : "작성하신 모든 답을 저장했습니다.", items.some((it) => Q.drafts[it.title] !== undefined) ? "warn" : "ok");
  } catch (e) {
    const x = e as { status?: number; code?: string };
    if (retryable(e)) Q.lost[key] = [...(Q.lost[key] ?? []), ...items].slice(-20);
    if (Q.data !== was) { saveFailed("iq", `답 저장 실패: ${errMsg(e)}`); return; } // 닫은 뒤: 지금 연 묶음의 저장 표시는 그대로
    Q.st = "failed";
    if (x.status === 409 && x.code === "conflict") { Q.conflict = true; Q.stMsg = "다른 창이나 선생님이 먼저 저장했습니다."; }
    else if (x.status === 409 && x.code === "questions_changed") { Q.qchg = true; Q.stMsg = "질문이 바뀌어 저장하지 못했습니다."; saveFailed("iq", QCHG); }
    else { Q.stMsg = errMsg(e); saveFailed("iq", `답 저장 실패: ${Q.stMsg}`); }
  } finally { Q.busy = false; redraw(); }
}

/** [인쇄] · [PDF로 저장] · 메뉴 인쇄 = 공용 종이 틀(stupaper.ts — 만든 날 · 쪽 번호 · 누구 것). 원본 PDF 짜임: 왼쪽 질문·꼬리 질문, 오른쪽 답. 출제 의도는 넣지 않음 */
function iqJob(d: Resp, list: IqQ[]): StuJob {
  const info = [stuWho(ST.home, d.student.name || "이름없음"), `지원학교 ${d.target || "미정"}`].join(" · ");
  return stuJob(ST.home, `${setName()} 예상 면접 질문`, info, html`<div class="tbox"><table class="sp-t"><thead><tr><th>질문</th><th>학생 답</th></tr></thead><tbody>
      ${list.map((q) => html`<tr><td><b>${noPic(q.title)}</b><div>${noPicText(q.mainQuestion)}</div>${q.tailQuestions.length ? html`<ul>${q.tailQuestions.map((t) => html`<li>${tailText(noPicText(t))}</li>`)}</ul>` : nothing}</td>
        <td>${draft(q.title)}</td></tr>`)}
    </tbody></table></div>`, iqFileName(setName(), d.student.name || "이름없음", d.student.school_name));
}
