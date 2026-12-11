// 학생 링크 화면 › 예상질문 연습(6-11) — 원본(과학고 사이트 eb11e38) '예상 면접 질문 연습' 학생 보기.
//   첫 화면 = 자기 한 줄(학년도·센터명·학생명·현재 학교·지원학교·수학 담당·과학 담당·생기부 기반 연습·자소서 기반 연습). 질문이 있으면 [연습하기], 없으면 '미생성'.
//   연습 창: 왼쪽 질문 목록 → 🗣️ 면접 질문 · 🎯 출제 의도 · 🔗 꼬리 질문 · ✍️ 내 답(쓰기). 다른 질문으로 옮겨도 쓴 답은 이 창에 남는다.
//   위 줄에 '💾 답변이 변경된 질문(저장 반영)' · '🔒 답변의 변경이 없는 질문(저장 미반영)'. [답변 저장하기] = 확인 뒤 바뀐 답만 저장(규칙은 서버 lib saveAnswers).
//   [인쇄·PDF] = 왼쪽 질문·꼬리 질문, 오른쪽 내 답 표(출제 의도 뺌), 파일 이름 '[종류_예상질문] 이름(현재 학교)' — 원본과 같음.
import { html, nothing, type TemplateResult } from "lit-html";
import { ask, errMsg, leavingPage, toast, ymd } from "../../shared/ui/ui";
import { type Home, redraw, rowCard, sapi } from "./studentpage";
import { iqFileName, printAs } from "./print";
import "./iq.css";
import { grow } from "../../shared/ui/textbox";

type Kind = "ps" | "record";
const KO: Record<Kind, string> = { ps: "자소서", record: "생기부" };
interface IqQ { title: string; mainQuestion: string; intention: string; tailQuestions: string[] }
interface Resp { student: { name: string; school_name: string }; target: string; sets: { kind: Kind; questions: IqQ[] }[]; answers: { kind: Kind; title: string; answer: string }[] }
const Q = { kind: null as Kind | null, data: null as Resp | null, err: "", sel: "", drafts: {} as Record<string, string>, busy: false };
const qs = (): IqQ[] => Q.data?.sets.find((s) => s.kind === Q.kind)?.questions ?? [];
const orig = (title: string): string => Q.data?.answers.find((a) => a.kind === Q.kind && a.title === title)?.answer ?? "";
const draft = (title: string): string => Q.drafts[title] ?? orig(title);
const isChanged = (title: string): boolean => draft(title).trim() !== orig(title).trim();
const short = (title: string) => title.split(".")[0];
const iqDirty = (): boolean => !!Q.kind && qs().some((q) => isChanged(q.title));
addEventListener("beforeunload", (e) => { if (iqDirty() && !leavingPage()) { e.preventDefault(); e.returnValue = ""; } });

export function iqHome(h: Home): TemplateResult {
  if (Q.kind) return practice();
  const cell = (k: Kind) => (h.interviews[k] ? html`<button class="btn sm" @click=${() => open(k)}>연습하기</button> <span class="note">${h.interviews[k]}문항</span>` : html`<span class="note">미생성</span>`);
  return html`<h1 class="stu-h">예상질문 연습</h1>${rowCard([
    ["학년도", String(h.school_year)], ["센터명", h.student.center], ["학생명", h.student.name], ["현재 학교", h.student.school_name], ["지원학교", h.target || "미정"],
    ["수학 담당", h.math_teacher], ["과학 담당", h.science_teacher], ["생기부 기반 연습", cell("record")], ["자소서 기반 연습", cell("ps")],
  ], "내 예상질문 연습")}`;
}

async function open(k: Kind): Promise<void> {
  Q.kind = k; Q.data = null; Q.err = ""; Q.sel = ""; Q.drafts = {}; redraw(); scrollTo(0, 0);
  try { Q.data = await sapi<Resp>("stuIqGet"); Q.sel = qs()[0]?.title ?? ""; } catch (e) { Q.err = errMsg(e); }
  redraw();
}
async function close(): Promise<void> {
  if (iqDirty() && !(await ask("창 닫기", "저장하지 않은 내용은 모두 사라집니다. 정말 창을 닫으시겠습니까?", "닫기"))) return;
  Q.kind = null; Q.data = null; Q.drafts = {}; redraw();
}

function practice(): TemplateResult {
  const k = Q.kind!;
  const top = html`<div class="ps-top noprint"><button class="btn sm" @click=${() => close()}>← 닫기</button><span class="sp"></span>
    ${Q.data && qs().length ? html`<button class="btn sm" @click=${() => printAs(iqFileName(KO[k], Q.data!.student.name || "이름없음", Q.data!.student.school_name))}>인쇄·PDF</button>
      <button class="btn sm pri" ?disabled=${Q.busy} @click=${() => save()}>${Q.busy ? "저장 중…" : "답변 저장하기"}</button>` : nothing}</div>`;
  if (Q.err) return html`${top}<div class="card"><div class="empty" role="alert">${Q.err}</div></div>`;
  if (!Q.data) return html`${top}<div class="loading">불러오는 중…</div>`;
  const list = qs(), q = list.find((x) => x.title === Q.sel) ?? list[0];
  if (!q) return html`${top}<div class="card"><div class="empty">${KO[k]} 기반 예상질문이 아직 없습니다.</div></div>`;
  const ch = list.filter((x) => isChanged(x.title)).map((x) => short(x.title)), un = list.filter((x) => !isChanged(x.title)).map((x) => short(x.title));
  return html`${top}
    <h1 class="stu-h noprint">${Q.data.student.name} 학생 ${KO[k]} 기반 예상 면접 질문 연습</h1>
    <div class="card stu-ind noprint" role="status" aria-label="저장 상태"><div class="cb">
      <div><b>💾 답변이 변경된 질문(저장 반영) : </b><b class="stu-hi">${ch.join(" / ") || "없음"}</b></div>
      <div>🔒 답변의 변경이 없는 질문(저장 미반영) : ${un.join(" / ") || "없음"}</div></div></div>
    <div class="iq-grid noprint">
      <div class="card iq-list" aria-label="질문 목록"><div class="cb">${list.map((x) => html`<button class=${x.title === q.title ? "iq-item on" : "iq-item"}
        aria-current=${x.title === q.title ? "true" : "false"} @click=${() => { Q.sel = x.title; redraw(); }}><span class="iq-t">${x.title}</span>
        ${isChanged(x.title) ? html`<span class="chip info">고침</span>` : draft(x.title).trim() ? html`<span class="chip ok">답 있음</span>` : nothing}</button>`)}</div></div>
      <div class="card iq-detail" aria-label="고른 질문"><div class="cb">
        <h3 class="iq-h">${q.title}</h3>
        <div class="iq-sec"><b>🗣️ 면접 질문</b><div class="iq-txt">${q.mainQuestion || "내용 없음"}</div></div>
        <div class="iq-sec"><b>🎯 출제 의도</b><div class="iq-txt">${q.intention || "내용 없음"}</div></div>
        ${q.tailQuestions.length ? html`<div class="iq-sec"><b>🔗 꼬리 질문</b><ul>${q.tailQuestions.map((t) => html`<li>${t}</li>`)}</ul></div>` : nothing}
        <div class="iq-sec iq-ans"><b>✍️ 내 답</b>
          <textarea ${grow()} class="ps-ta" maxlength="20000" aria-label="내 답" .value=${draft(q.title)}
            placeholder="해당 질문에 대한 면접 답변을 작성하십시오… (질문 탭을 이동해도 내용은 임시 유지되지만, 반드시 [답변 저장하기]를 눌러야 최종 서버에 저장됩니다.)"
            @input=${(e: Event) => { Q.drafts[q.title] = (e.target as HTMLTextAreaElement).value; redraw(); }}></textarea></div>
      </div></div>
    </div>
    ${printPage(Q.data, k, list)}`;
}

async function save(): Promise<void> {
  const list = qs(), ch = list.filter((x) => isChanged(x.title));
  if (!ch.length) { toast("답변 변경 사항이 없어 서버에 저장할 내용이 없습니다."); return; }
  const un = list.filter((x) => !isChanged(x.title)).map((x) => short(x.title));
  const msg = `[저장 확인]\n- 💾 답변이 변경된 질문(저장 반영) : ${ch.map((x) => short(x.title)).join(" / ")}\n- 🔒 답변의 변경이 없는 질문(저장 미반영) : ${un.join(" / ") || "없음"}\n\n위 변경사항을 서버에 일괄 저장하시겠습니까?`;
  if (!(await ask("답변 저장하기", msg, "저장"))) return;
  Q.busy = true; redraw();
  try {
    await sapi("stuIqSave", { kind: Q.kind, items: ch.map((x) => ({ title: x.title, answer: draft(x.title) })) });
    toast("작성하신 모든 답변 내용을 저장했습니다.", "ok");
    Q.data = await sapi<Resp>("stuIqGet"); Q.drafts = {};
  } catch (e) { toast(`답변 저장 실패: ${errMsg(e)}`, "bad"); } finally { Q.busy = false; redraw(); }
}

/** 인쇄용 한 장(원본 PDF 짜임: 왼쪽 질문·꼬리 질문, 오른쪽 답. 출제 의도는 넣지 않음) — 화면에는 안 보이고 인쇄할 때만 */
function printPage(d: Resp, k: Kind, list: IqQ[]): TemplateResult {
  return html`<div class="iq-print" aria-hidden="true">
    <h1>${d.student.name} 학생 ${KO[k]} 기반 예상 면접 질문</h1>
    <div class="iq-pm">지원학교 ${d.target || "미정"} · ${ymd(new Date().toISOString())} 기준</div>
    <div class="tbox"><table><thead><tr><th>질문</th><th>학생 답</th></tr></thead><tbody>
      ${list.map((q) => html`<tr><td><b>${q.title}</b><div>${q.mainQuestion}</div>${q.tailQuestions.length ? html`<ul>${q.tailQuestions.map((t) => html`<li>${t}</li>`)}</ul>` : nothing}</td>
        <td>${draft(q.title)}</td></tr>`)}
    </tbody></table></div></div>`;
}
