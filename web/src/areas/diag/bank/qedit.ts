// 문항 창(문제은행 편집): 영역·세부영역·유형(객관형·주관형)·난이도·배점(0.5 단위) · 질문·지문 · 그림 · 보기와 정답(객관형, 정답 여러 개 가능) ·
// 정답 낱말과 모범답안(주관형 — 쉼표로 여러 답, 괄호는 있어도 없어도 맞음) · 묶음. 새 문항은 맨 뒤 번호(서버가 매김).
// 서버: bankQuestionSave(새로 만들기는 다시 보내기 열쇠, 고치기는 ver) · bankQuestionDelete. 응답은 시험지의 문항·묶음 전부 → 목록을 바로 바꿈.
import { html, nothing } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../../shared/core/api";
import { DIFFS, QTYPES, SECTION_KO, SECTIONS } from "../../../shared/core/diag_calc";
import { lostKeys, sendKeys } from "../../../shared/core/resend";
import { grow } from "../../../shared/ui/textbox";
import { richEdit } from "../../../shared/ui/rich_edit";
import { richPlain } from "../../../shared/core/rich_text";
import { ask, busyFlag, errMsg, openDialog, toast } from "../../../shared/ui/ui";
import { refused } from "../../../shared/ui/save_state";
import { moreNote, typedMore } from "../../../shared/ui/typed_more";
import type { App } from "../../../shell/app";
import { dropOldUrls, loadParts, type Parts, type Question, S, setParts } from "./state";
import { mediaField, type Uploading, upLeave, upNote } from "./media";
import { aiPanel, aiState, type QForm } from "./qai";
import { bankHelp } from "./words";
import { withTaking } from "./taking";
import { type Side, sideButtons, sidePanel } from "./qside";
import "./bank.css";

const KEYS = sendKeys();
const CONFLICT = "그사이 다른 분이 이 문항을 고쳤습니다. 창을 닫고 다시 열면 지금 내용이 보입니다.";
const label = (n: number, t: string) => (t === "alpha" ? String.fromCharCode(64 + n) : String(n));

/** 문항 창. q = null 이면 새 문항 */
export function questionDialog(app: App, paperId: number, q: Question | null): void {
  const f: QForm & { score: string; image_media_id: number | null } = {
    section: q?.section ?? "Reading", sub_type: q?.sub_type ?? "", qtype: q?.qtype ?? "객관형", difficulty: q?.difficulty ?? "중", score: String(q?.score ?? 1),
    title_html: q?.title_html ?? "", passage_html: q?.passage_html ?? "", image_media_id: q?.image_media_id ?? null,
    choices: [...(q?.choices ?? ["", "", "", ""])], answer: q?.answer ?? "", model_answer: q?.model_answer ?? "", bundle_id: q?.bundle_id ?? null, label_type: q?.label_type ?? "number",
  };
  dropOldUrls();
  const picked = () => new Set(f.answer.split(",").map((x) => x.trim()).filter(Boolean));
  const toggle = (n: number) => { const s = picked(); const k = String(n); if (s.has(k)) s.delete(k); else s.add(k); f.answer = [...s].sort((a, b) => Number(a) - Number(b)).join(","); };
  const sv = busyFlag(), up: Uploading = new Set();
  /** 답을 못 받은 앞 열쇠를 함께 보낸다 — 값을 고쳐 다시 보내도 둘이 되지 않고 앞서 들어간 것이 고쳐지게(shared/core/resend.ts) */
  const keys = lostKeys(KEYS);
  /** 지금 고치는 줄(저장하는 동안 더 쓴 글이 남으면 저장된 판으로 바꿔 이어 저장한다). null 이면 아직 만들기 전 */
  let at = q ? { id: q.id, ver: q.ver } : null, kept = false;
  const ai = aiState();
  let help: Awaited<ReturnType<typeof bankHelp>> | null = null; // 받기 전 · 못 받음 = null(잠그지 않고 알리지 않음)
  const subsNow = () => help?.subs[f.section] ?? [];
  let side: Side = "";
  let redrawNow = () => {};
  void bankHelp().then((c) => { help = c; redrawNow(); }).catch(() => {}); // 목록이 없어도 직접 쓸 수 있다
  let err = "";
  // 끝에 남은 빈 보기는 빼고 저장(새 문항 창은 빈 칸 넷으로 열림 — 셋만 쓰면 학생 화면에 빈 ④가 보였다)
  const filled = (cs: string[]) => { const a = [...cs]; while (a.length > 1 && !richPlain(a[a.length - 1])) a.pop(); return a; };
  const values = () => ({ ...f, score: Number(f.score), choices: f.qtype === "객관형" ? filled(f.choices) : [] });
  const send = async (redraw: () => void, close: () => void, action: string, body: Record<string, unknown>, msg: string, done?: () => void, lost?: (e: unknown) => void) => {
    err = ""; kept = false;
    const more = typedMore(() => f);
    try {
      const r = await withTaking((taking) => sv.run(redraw, async () => api<Parts>(action, { ...body, taking })), paperId);
      if (!r) return;
      setParts(paperId, r);
      app.redraw();
      if (r.conflict) { err = CONFLICT; redraw(); return; }
      done?.();
      toast(msg, "ok");
      const row = action === "bankQuestionSave" && more() ? r.questions.find((x) => x.id === r.id) : undefined;
      if (row) { at = { id: row.id, ver: row.ver }; kept = true; redraw(); return; } // 저장하는 동안 더 쓴 글이 있으면 닫지 않는다
      close();
    } catch (e) { err = errMsg(e); lost?.(e); redraw(); }
  };
  const bundles = S.parts?.bundles ?? [];
  const sel = (v: string, opts: readonly string[], set: (x: string) => void, name: string, show: (x: string) => string = (x) => x) =>
    html`<select class="sel" aria-label=${name} .value=${live(v)} @change=${(e: Event) => set((e.target as HTMLSelectElement).value)}>${opts.map((o) => html`<option value=${o} ?selected=${o === v}>${show(o)}</option>`)}</select>`;
  openDialog(q ? `${q.no}번 문항 고치기` : "새 문항", (close, redraw) => { redrawNow = redraw; const pv = () => { if (side === "preview") redraw(); }; // 미리 보기는 칸을 고칠 때마다 다시 그림
    return html`<div class="db">${sideButtons(side, (x) => { side = x; redraw(); })}<div class="bk-split ${side ? "on" : ""}"><div class="form diag-qform">
    <label class="fld"><span>영역</span>${sel(f.section, SECTIONS, (x) => { f.section = x; redraw(); }, "영역", (x) => `${SECTION_KO[x as keyof typeof SECTION_KO]} (${x})`)}</label>
    <label class="fld"><span>세부영역</span><input data-max="60" placeholder=${subsNow().length ? "고르거나 직접 쓰기" : "예: 시제"} list="diag-subs" data-testid="diag-q-sub"
      .value=${live(f.sub_type)} @input=${(e: Event) => { f.sub_type = (e.target as HTMLInputElement).value; }}>
      <datalist id="diag-subs">${subsNow().map((x) => html`<option value=${x}></option>`)}</datalist>
      ${help && !subsNow().length ? html`<span class="note" data-testid="diag-q-sub-none">이 영역의 세부영역 목록이 비어 있습니다. 직접 쓰거나 온라인 진단 설정 › 세부영역·같은 이름으로 볼 낱말에서 넣어 주세요.</span>` : nothing}</label>
    <label class="fld"><span>유형</span>${sel(f.qtype, QTYPES, (x) => { f.qtype = x; redraw(); }, "유형")}</label>
    <label class="fld"><span>난이도</span>${sel(f.difficulty, DIFFS, (x) => { f.difficulty = x; }, "난이도")}</label>
    <label class="fld"><span>배점</span><input type="number" min="0" step="0.5" inputmode="decimal" data-testid="diag-q-score" .value=${live(f.score)}
      @input=${(e: Event) => { f.score = (e.target as HTMLInputElement).value; }}></label>
    <label class="fld"><span>묶음</span><select class="sel" aria-label="묶음" .value=${live(String(f.bundle_id ?? ""))} @change=${(e: Event) => { f.bundle_id = Number((e.target as HTMLSelectElement).value) || null; }}>
      <option value="">묶지 않음</option>${bundles.map((b, i) => html`<option value=${String(b.id)} ?selected=${b.id === f.bundle_id}>묶음 ${i + 1}${richPlain(b.title) ? ` · ${richPlain(b.title).slice(0, 30)}` : ""}</option>`)}</select></label>
    <div class="fld full"><span>질문</span>${richEdit({ value: f.title_html, set: (v) => { f.title_html = v; pv(); }, label: "질문", testid: "diag-q-title" })}</div>
    <div class="fld full"><span>지문(있을 때만)</span>${richEdit({ value: f.passage_html, set: (v) => { f.passage_html = v; pv(); }, label: "지문", testid: "diag-q-passage" })}</div>
    ${mediaField(app, { paperId, kind: "image", label: "문항 그림", id: f.image_media_id, disabled: sv.busy, up, set: (id) => { f.image_media_id = id; }, redraw })}
    ${f.qtype === "객관형" ? html`<div class="fld full"><span>보기 · 정답(맞는 보기를 모두 켜세요)</span>
      <div class="diag-choices">${f.choices.map((c, i) => html`<div class="diag-choice">
        <label class="diag-ok"><input type="checkbox" aria-label=${`보기 ${i + 1} 정답`} .checked=${live(picked().has(String(i + 1)))} @change=${() => { toggle(i + 1); redraw(); }}>
          <b>${label(i + 1, f.label_type)}</b></label>
        ${richEdit({ value: c, set: (v) => { f.choices[i] = v; pv(); }, label: `보기 ${i + 1}`, testid: `diag-q-choice-${i + 1}`, oneLine: true })}
        <button type="button" class="btn sm bad" aria-label=${`보기 ${i + 1} 빼기`} ?disabled=${f.choices.length <= 1}
          @click=${() => { f.choices.splice(i, 1); f.answer = [...picked()].map(Number).filter((n) => n !== i + 1).map((n) => (n > i + 1 ? n - 1 : n)).join(","); redraw(); }}>빼기</button></div>`)}</div>
      <div class="diag-row"><button type="button" class="btn sm" ?disabled=${f.choices.length >= 10} @click=${() => { f.choices.push(""); redraw(); }}>+ 1개 보기</button>
        <label class="diag-inline"><span>보기 번호</span>${sel(f.label_type, ["number", "alpha"], (x) => { f.label_type = x; redraw(); }, "보기 번호 모양", (x) => (x === "alpha" ? "A B C" : "1 2 3"))}</label>
        <span class="note">정답: ${f.answer ? f.answer.split(",").map((n) => label(Number(n), f.label_type)).join(", ") : "아직 없음"}</span></div></div>`
    : html`<label class="fld full"><span>정답 낱말(쉼표로 여러 답, 괄호 안은 있어도 없어도 맞음)</span><input data-max="2000" data-testid="diag-q-answer" placeholder="예: went, (has) gone"
        .value=${live(f.answer)} @input=${(e: Event) => { f.answer = (e.target as HTMLInputElement).value; }}></label>
      <label class="fld full"><span>모범답안</span><textarea ${grow()} data-max="10000" .value=${live(f.model_answer)} @input=${(e: Event) => { f.model_answer = (e.target as HTMLTextAreaElement).value; }}></textarea></label>`}
    ${aiPanel(app, paperId, f, ai, help?.ai ?? null, redraw)}
    ${err ? html`<div class="fld full diag-err" role="alert">${err}</div>` : nothing}${moreNote(kept)}
  </div>${sidePanel(app, side, paperId, f, redraw)}</div></div><div class="df">
    ${q ? html`<button class="btn bad" ?disabled=${sv.busy} @click=${async () => {
      if (await ask("문항 삭제", `${q.no}번 문항을 삭제할까요? 뒤 문항의 번호가 하나씩 당겨집니다. 문항 관리 머리의 ‘되살리기’에서 같은 자리로 되돌릴 수 있습니다.`, "삭제")) await send(redraw, close, "bankQuestionDelete", { ...at }, "문항을 삭제했습니다.");
    }}>삭제</button>` : nothing}
    <div class="sp"></div>${upNote(up)}<button class="btn" @click=${close}>취소</button>
    <button class="btn pri" data-testid="diag-q-save" ?disabled=${sv.busy || up.size > 0} @click=${async () => {
      const v = values();
      if (at) await send(redraw, close, "bankQuestionSave", { ...at, values: v }, "저장했습니다.");
      else await send(redraw, close, "bankQuestionSave", { paper_id: paperId, ...keys.of([paperId, v]), values: v }, "문항을 추가했습니다.", () => keys.done([paperId, v]), (e) => {
        keys.lost([paperId, v], refused(e));
        if (e instanceof ApiError && e.sent) void loadParts(app, paperId); // 앞서 들어간 문항이 바뀌어 있으면 창 뒤 목록도 새로
      });
    }}>${at ? "저장" : "추가"}</button></div>`; }, { size: "l", leave: upLeave(up, () => sv.busy) });
}
