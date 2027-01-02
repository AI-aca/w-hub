// 붙여 넣어 한꺼번에 추가 창(대조서 B-24 '전체 등록'): 시험지 글을 붙여 넣으면 문항·보기·정답·묶음 지문으로 나눠(parse.ts) 바로 미리 보이고,
//   선생님이 뺄 문항·묶음을 끈 뒤 [N문항 더하기]를 누르면 서버 bankQuestionBulk 가 한 번에 더한다(하나라도 틀리면 아무것도 더하지 않음).
//   영역·난이도·배점은 모두 같은 값으로 넣고, 더한 뒤 문항마다 고친다.
//   정답으로 읽은 줄은 문항마다 원문째 보이고, 잘못 읽었으면 [정답 줄 아님]으로 그 줄을 다시 글(질문·지문·보기)로 돌린다.
import { html, nothing } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../../shared/core/api";
import { DIFFS, SECTION_KO, SECTIONS } from "../../../shared/core/diag_calc";
import { sendKeys } from "../../../shared/core/resend";
import { grow } from "../../../shared/ui/textbox";
import { refused } from "../../../shared/ui/save_state";
import { ask, busyFlag, errMsg, openDialog, savingLeave, toast } from "../../../shared/ui/ui";
import type { App } from "../../../shell/app";
import { parsePaste, type Parsed } from "./parse";
import { type Parts, setParts } from "./state";
import { withTaking } from "./taking";
import "./bank.css";

const KEYS = sendKeys();
const NUM = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩"];
/** 글자 → 서식 글(꺾쇠는 글자로, 줄바꿈은 <br>) */
const asHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");

export function pasteDialog(app: App, paperId: number): void {
  const f = { text: "", section: "Reading", difficulty: "중", score: "1" };
  /** 답을 못 받은(들어갔는지 모르는) 앞 글. 고쳐서 다시 추가하면 새 열쇠라 두 번 들어갈 수 있어 묻는다 */
  let unsure: { sig: string; n: number } | null = null;
  let parsed: Parsed = { bundles: [], questions: [] };
  let offQ = new Set<number>(), offB = new Set<number>(), notAns = new Set<number>();
  let err = "";
  const sv = busyFlag();
  const reparse = () => { notAns = new Set(); parsed = parsePaste(f.text); offQ = new Set(); offB = new Set(); };
  /** 정답으로 읽은 줄을 글로 되돌림(문항 수는 그대로라 끈 문항·묶음은 둔다) */
  const notAnswer = (at: number) => { notAns.add(at); parsed = parsePaste(f.text, notAns); };
  const picked = () => parsed.questions.map((q, i) => ({ q, i })).filter((x) => !offQ.has(x.i));
  const body = () => {
    const qs = picked();
    const used = [...new Set(qs.map((x) => x.q.bundle).filter((b): b is number => b != null && !offB.has(b)))];
    return {
      bundles: used.map((b) => ({ title: asHtml(parsed.bundles[b].title), body_html: asHtml(parsed.bundles[b].body) })),
      questions: qs.map(({ q }) => ({
        bundle: q.bundle != null && used.includes(q.bundle) ? used.indexOf(q.bundle) : null,
        values: { section: f.section, difficulty: f.difficulty, score: Number(f.score), qtype: q.choices.length ? "객관형" : "주관형",
          title_html: asHtml(q.title), passage_html: asHtml(q.passage), choices: q.choices.map(asHtml), answer: q.answer, label_type: "number" },
      })),
    };
  };
  const sel = (v: string, opts: readonly string[], set: (x: string) => void, name: string, show: (x: string) => string = (x) => x) =>
    html`<select class="sel" aria-label=${name} .value=${live(v)} @change=${(e: Event) => set((e.target as HTMLSelectElement).value)}>${opts.map((o) => html`<option value=${o} ?selected=${o === v}>${show(o)}</option>`)}</select>`;
  openDialog("붙여 넣어 한꺼번에 추가", (close, redraw) => {
    const n = picked().length;
    return html`<div class="db"><div class="form">
      <label class="fld full"><span>시험지 글(문항은 "1." 처럼 번호로 시작, 보기는 ①·(1)·(A), 정답은 "정답: ③" 줄)</span>
        <textarea ${grow()} data-testid="diag-paste-text" placeholder=${"1. 질문\n① 보기 ② 보기 ③ 보기\n정답: ②"} .value=${live(f.text)}
          @input=${(e: Event) => { f.text = (e.target as HTMLTextAreaElement).value; reparse(); redraw(); }}></textarea></label>
      <label class="fld"><span>영역(모두)</span>${sel(f.section, SECTIONS, (x) => { f.section = x; }, "영역", (x) => `${SECTION_KO[x as keyof typeof SECTION_KO]} (${x})`)}</label>
      <label class="fld"><span>난이도(모두)</span>${sel(f.difficulty, DIFFS, (x) => { f.difficulty = x; }, "난이도")}</label>
      <label class="fld"><span>배점(모두)</span><input type="number" min="0" step="0.5" inputmode="decimal" .value=${live(f.score)} @input=${(e: Event) => { f.score = (e.target as HTMLInputElement).value; }}></label>
      <div class="fld full"><span>미리 보기 — 넣지 않을 문항·묶음은 끄세요</span>
        ${parsed.questions.length ? html`<div class="bk-prev" data-testid="diag-paste-preview">
          ${parsed.bundles.map((b, i) => html`<div class="bk-pb ${offB.has(i) ? "off" : ""}">
            <label class="diag-inline"><input type="checkbox" aria-label=${`묶음 ${i + 1} 넣기`} .checked=${live(!offB.has(i))}
              @change=${(e: Event) => { if ((e.target as HTMLInputElement).checked) offB.delete(i); else offB.add(i); redraw(); }}><b>묶음 지문 ${i + 1}</b></label>
            <span class="note">${b.from != null ? `${b.from}~${b.to}번` : "이어지는 문항"}${b.title ? ` · ${b.title}` : ""}</span>
            ${b.body ? html`<div class="bk-pt">${b.body}</div>` : nothing}</div>`)}
          ${parsed.questions.map((q, i) => html`<div class="bk-pq ${offQ.has(i) ? "off" : ""}" data-testid="diag-paste-q">
            <label class="diag-inline"><input type="checkbox" aria-label=${`${q.no}번 넣기`} .checked=${live(!offQ.has(i))}
              @change=${(e: Event) => { if ((e.target as HTMLInputElement).checked) offQ.delete(i); else offQ.add(i); redraw(); }}><b>${q.no}번</b></label>
            <span class="chip">${q.choices.length ? "객관형" : "주관형"}</span>${q.bundle != null && !offB.has(q.bundle) ? html`<span class="chip">묶음 ${q.bundle + 1}</span>` : nothing}
            <div class="bk-pt">${q.title || html`<span class="note">질문 없음</span>`}</div>
            ${q.passage ? html`<div class="bk-pt note">${q.passage}</div>` : nothing}
            ${q.choices.length ? html`<ol class="bk-pc">${q.choices.map((c, k) => html`<li class=${q.answer.split(",").includes(String(k + 1)) ? "ok" : ""}>${NUM[k] ?? `${k + 1}.`} ${c}</li>`)}</ol>` : nothing}
            <span class=${`note ${q.answer ? "" : "bk-warn"}`}>정답: ${q.answer ? (q.choices.length ? q.answer.split(",").map((x) => NUM[Number(x) - 1]).join(" ") : q.answer) : "없음 — 추가한 뒤 문항 창에서 넣으세요"}</span>
            ${q.answerLine ? html`<div class="bk-pans"><span class="note" data-testid="diag-paste-ansline">정답으로 읽은 줄: “${q.answerLine}”</span>
              <button type="button" class="btn sm" data-testid="diag-paste-notans" @click=${() => { notAnswer(q.answerAt); redraw(); }}>정답 줄 아님</button></div>` : nothing}
          </div>`)}</div>`
        : html`<p class="note">${f.text.trim() ? "번호로 시작하는 문항을 찾지 못했습니다. 문항 줄이 \"1.\" 처럼 번호로 시작하는지 보세요." : "글을 붙여 넣으면 여기에 나눈 결과가 보입니다."}</p>`}</div>
      ${err ? html`<div class="fld full diag-err" role="alert">${err}</div>` : nothing}
    </div></div><div class="df"><div class="sp"></div><button class="btn" @click=${close}>취소</button>
      <button class="btn pri" data-testid="diag-paste-save" ?disabled=${sv.busy || !n} @click=${async () => {
        err = "";
        const b = body(), sig = [paperId, b], now = JSON.stringify(sig);
        if (unsure && unsure.sig !== now && !(await ask("앞서 보낸 문항", `앞서 보낸 ${unsure.n}문항이 들어갔는지 답을 받지 못했습니다. 이미 들어갔다면 지금 추가하는 문항과 겹쳐 두 번 들어갑니다. [취소]를 누르고 창을 닫은 뒤 [다시 불러오기]로 문항 목록을 먼저 확인하세요. 그래도 추가할까요?`, "그래도 추가"))) return;
        try {
          const r = await withTaking((taking) => sv.run(redraw, async () => api<Parts & { added: number }>("bankQuestionBulk", { paper_id: paperId, client_key: KEYS.of(sig), taking, ...b })), paperId);
          if (!r) return;
          KEYS.done(sig);
          setParts(paperId, r);
          app.redraw();
          toast(`${r.added}문항을 추가했습니다.`, "ok");
          close();
        } catch (e) { if (!refused(e)) unsure = { sig: now, n }; err = errMsg(e); redraw(); }
      }}>${n ? `${n}문항 추가` : "추가할 문항 없음"}</button></div>`;
  }, { size: "l", leave: savingLeave(() => sv.busy), lock: () => sv.busy });
}
