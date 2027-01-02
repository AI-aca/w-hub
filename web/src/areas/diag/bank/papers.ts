// 온라인 진단 › 시험지 관리(문제은행 보기): 시험지 목록(보기) · 만들기·이름 고치기·복사·삭제·비우기·되살리기(관리 — 결정 등록부 56:332 Q-14).
// 줄을 누르면 시험지 창(관리면 칸을 고치고 아래 줄에 복사·비우기·삭제, 보기만이면 내용만). [문항 보기]는 그 시험지를 고르고 문항 관리로.
// 서버: bankPapers · bankPaperSave · bankPaperCopy · bankPaperDelete · bankPaperRestore · bankPaperClear(응답의 rows 로 목록을 바로 바꿈).
// 구분(A/B)은 만들 때만 고른다(대조서 S-16, 고치기 때 잠김). 복사는 복사 창(paper_copy.ts), 되살리기·학생 기록 비우기는 trash.ts.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../../shared/core/api";
import { SECTION_KO } from "../../../shared/core/diag_calc";
import { lostKeys, sendKeys } from "../../../shared/core/resend";
import { href, onlyHere, withQ } from "../../../shared/core/route";
import { table, type Col, type TableState } from "../../../shared/ui/table";
import { saidAs } from "../../../shared/ui/net_lost";
import { ask, busyFlag, errMsg, openDialog, savingLeave, toast, ymdhm } from "../../../shared/ui/ui";
import { refused } from "../../../shared/ui/save_state";
import { moreNote, typedMore } from "../../../shared/ui/typed_more";
import type { App } from "../../../shell/app";
import { can } from "../../../shell/app";
import { head, withHead } from "../../../shell/layout";
import { NO_TIME, loadPapers, type Paper, paperOf, pickPaper, pts, S, setPapers } from "./state";
import { clearWait } from "./empty_words";
import { withTaking } from "./taking";
import { enterNo } from "./fresh";
import { copyDialog } from "./paper_copy";
import { paperExtraButtons } from "./trash";

const ST: TableState = { sort: "", desc: false };
const KEYS = sendKeys();
let showDeleted = false, at = 0;
type Rows = { rows: Paper[]; conflict?: boolean; /** codes = 비우기를 누른 사이 입장 코드를 새로 받은 학생이 있음 */ why?: string; id?: number };

const CONFLICT = "그사이 다른 분이 이 시험지를 고쳤습니다. 목록을 다시 불러왔으니 다시 해 주세요.";
const NEW_CODES = "그사이 이 시험지의 입장 코드를 새로 받은 학생이 있어 비우지 않았습니다. 목록을 다시 불러왔으니 다시 해 주세요.";
/** 시험지 창에서 저장이 막힐 때: 창은 연 때의 판을 들고 있어 다시 눌러도 막힌다 — 닫고 다시 열라고 창 안에 적는다 */
const SAVE_CONFLICT = "그사이 다른 분이 이 시험지를 고쳐 저장하지 않았습니다. 창을 닫고 다시 열면 지금 내용이 보입니다.";
/** 저장 응답: 목록을 바꾸고, 그사이 바뀜이면 알린다(true = 저장됨) */
function took(app: App, r: Rows, msg: string): boolean {
  setPapers(r.rows);
  app.redraw();
  if (r.conflict) { toast(saidAs(r.why === "codes" ? NEW_CODES : CONFLICT), "bad"); return false; }
  toast(msg, "ok");
  return true;
}

export function papersMain(app: App): TemplateResult {
  const ed = can(app, "bank", "admin"), admin = ed; // 만들기·고치기·복사도 문제은행 관리(Q-14 — 서버와 같음)
  const rows = S.papers;
  if (at !== enterNo()) { at = enterNo(); if (rows) void loadPapers(app, showDeleted); } // 다른 화면에서 문항을 더하고 오면 문항 수 · 배점 합이 바로 맞게(처음 받기는 view.ts)
  const hd = head({
    title: "시험지 관리",
    chips: rows ? html`<span class="chip">${rows.length}개</span>` : undefined,
    primary: ed ? html`<button class="btn pri" data-testid="diag-paper-new" @click=${() => paperDialog(app, null)}>+ 새 시험지</button>` : undefined,
    actions: admin ? html`<button class="btn" aria-pressed=${showDeleted ? "true" : "false"} @click=${() => { showDeleted = !showDeleted; void loadPapers(app, showDeleted); }}>${showDeleted ? "삭제한 시험지 접기" : "삭제한 시험지 보기"}</button>` : undefined,
  });
  if (!rows) return withHead(hd, html`<div class="content">${S.err ? html`<div class="card"><div class="empty" role="alert">${S.err}
    <div class="diag-gap"><button class="btn" @click=${() => void loadPapers(app)}>다시 불러오기</button></div></div></div>` : html`<div class="loading">불러오는 중…</div>`}</div>`);
  const cols: Col<Paper>[] = [
    { key: "name", label: "시험지 이름", value: (p) => p.name, left: true, cell: (p) => html`<b>${p.name}</b>` },
    { key: "classification", label: "구분", value: (p) => p.classification },
    { key: "target_grade", label: "대상 학년", value: (p) => p.target_grade || "-" },
    { key: "time", label: "시간(분)", value: (p) => p.time_limit_min, num: true },
    { key: "q", label: "문항", value: (p) => p.q_count, num: true },
    { key: "score", label: "배점 합", value: (p) => p.score_sum, num: true, cell: (p) => pts(p.score_sum) },
    { key: "bundle", label: "묶음", value: (p) => p.bundle_count, num: true },
    { key: "at", label: "마지막 저장", value: (p) => p.updated_at, cell: (p) => html`${ymdhm(p.updated_at)}${p.updated_by_name ? html` <span class="note">${p.updated_by_name}</span>` : nothing}` },
    // 줄 누르기 대신 칸(항목 117 짜임 글 20): 시험지 창은 [설정] 단추, 문항은 글 링크
    { key: "set", label: "설정", act: true, value: () => null, cell: (p) => html`<button class="btn sm" aria-label=${`${p.name} 설정`} @click=${() => paperDialog(app, p)}>설정</button>` },
    { key: "go", label: "문항", act: true, value: () => null, cell: (p) => html`<a class="lnk" href=${withQ(href(app.ws, "diag", ed ? "questions" : "papers"), { p: p.id })}>문항 보기</a>` },
  ];
  return withHead(hd, html`<div class="content diag">
    <div class="card"><div class="cb flush" data-testid="diag-papers">${table(rows, cols, ST, { redraw: app.redraw, narrow: ["name", "set", "go"],
      empty: ed ? "아직 시험지가 없습니다. 머리의 ‘+ 새 시험지’를 누르세요." : "아직 시험지가 없습니다." })}</div></div>
    ${S.pid && !ed ? viewOnly(app) : nothing}
    ${showDeleted && admin ? deletedCard(app) : nothing}
  </div>`);
}

/** 보기만 하는 분: 고른 시험지의 문항을 표로(고치는 칸 없음) */
function viewOnly(app: App): TemplateResult {
  const p = S.parts;
  if (!p) return html`<div class="loading">불러오는 중…</div>`;
  const cols: Col<(typeof p.questions)[number]>[] = [
    { key: "no", label: "번호", value: (q) => q.no, num: true },
    { key: "section", label: "영역", value: (q) => q.section, cell: (q) => SECTION_KO[q.section as keyof typeof SECTION_KO] ?? q.section },
    { key: "qtype", label: "유형", value: (q) => q.qtype },
    { key: "difficulty", label: "난이도", value: (q) => q.difficulty },
    { key: "score", label: "배점", value: (q) => q.score, num: true, cell: (q) => pts(q.score) },
  ];
  // 문항을 더할 수 없는 까닭을 한 줄로(입력 권한 선생님이 더하기 단추를 한참 찾던 것 — 항목 117 찾기 시험 B06)
  return html`<div class="card"><div class="ch"><h3>${p.paper?.name ?? ""} 문항</h3><span class="chip">${p.questions.length}문항</span></div>
    <p class="note" data-testid="diag-q-why" style="margin:0;padding:var(--sp-2) var(--sp-4)">보기만 할 수 있습니다. 문항을 추가하거나 고치려면 문제은행 관리 권한이 필요합니다(관리자에게 요청).</p>
    <div class="cb flush">${table(p.questions, cols, { sort: "no", desc: false }, { redraw: app.redraw })}</div></div>`;
}

/** [되살리기] 보내는 중(화면을 다시 그려도 남도록 모듈에 둔다) */
const restoreBusy = busyFlag();

function deletedCard(app: App): TemplateResult {
  const b = restoreBusy;
  const restore = async (p: Paper) => {
    try { await b.run(app.redraw, async () => took(app, await api<Rows>("bankPaperRestore", { id: p.id }), `‘${p.name}’ 시험지를 되살렸습니다.`)); }
    catch (e) { toast(errMsg(e), "bad"); }
    void loadPapers(app, true);
  };
  return html`<div class="card" data-testid="diag-papers-deleted"><div class="ch"><h3>삭제한 시험지</h3><span class="chip">${S.deleted.length}개</span>
    <span class="note">되살리면 문항·묶음도 그대로 돌아옵니다.</span></div>
    <div class="cb flush">${table(S.deleted, [
      { key: "name", label: "시험지 이름", value: (p) => p.name, left: true },
      { key: "q", label: "문항", value: (p) => p.q_count, num: true },
      { key: "at", label: "삭제한 때", value: (p) => p.deleted_at, cell: (p) => ymdhm(p.deleted_at) },
      { key: "act", label: "되살리기", value: () => null, cell: (p) => html`<button class="btn sm" ?disabled=${b.busy} @click=${() => void restore(p)}>되살리기</button>` },
    ], { sort: "", desc: false }, { redraw: app.redraw, empty: "삭제한 시험지가 없습니다." })}</div></div>`;
}

/** 시험지 목록에서 그 시험지의 줄(이름 칸으로 찾음 — 살아 있는 시험지 이름은 작업공간에서 하나뿐). 없으면 null */
function rowOf(name: string): HTMLElement | null {
  const rows = document.querySelectorAll<HTMLTableRowElement>("[data-testid=diag-papers] tbody tr");
  return [...rows].find((tr) => [...tr.cells].some((td) => td.textContent?.trim() === name)) ?? null;
}

/** 시험지 창: 새로 만들기(p = null) · 고치기 · 보기만 */
function paperDialog(app: App, p: Paper | null): void {
  const ed = can(app, "bank", "admin"), admin = ed; // 만들기·고치기·복사도 문제은행 관리(Q-14 — 서버와 같음)
  const f = { name: p?.name ?? "", classification: p?.classification ?? "A", target_grade: p?.target_grade ?? "", time_limit_min: String(p?.time_limit_min ?? 40) };
  const sv = busyFlag();
  /** 답을 못 받은 앞 열쇠를 함께 보낸다 — 값을 고쳐 다시 보내도 둘이 되지 않고 앞서 들어간 것이 고쳐지게(shared/core/resend.ts) */
  const keys = lostKeys(KEYS);
  /** 지금 저장된 판(저장하는 동안 더 쓴 글이 남으면 새 판으로 바꿔 이어 저장한다). null 이면 아직 만들기 전 */
  let err = "", kept = false, at = p;
  const values = () => ({ name: f.name.trim(), classification: f.classification, target_grade: f.target_grade.trim(), time_limit_min: Number(f.time_limit_min) });
  const send = async (redraw: () => void, close: () => void, action: string, body: Record<string, unknown>, msg: string, done?: (r: Rows) => void, lost?: (e: unknown) => void) => {
    err = ""; kept = false;
    const more = typedMore(() => f);
    try {
      const r = await withTaking((taking) => sv.run(redraw, async () => api<Rows>(action, { ...body, taking })), p?.id);
      if (r?.conflict && action === "bankPaperSave") { setPapers(r.rows); app.redraw(); err = SAVE_CONFLICT; redraw(); return; } // 쓴 글은 창에 남긴다
      if (!r) return;
      if (took(app, r, msg)) done?.(r);
      const row = action === "bankPaperSave" && more() ? r.rows.find((x) => x.id === r.id) : undefined;
      if (row) { at = row; kept = true; redraw(); return; } // 저장하는 동안 더 쓴 글이 있으면 닫지 않고 저장된 판으로 이어 저장
      close(); // 삭제·비우기가 막혔을 때도 닫는다(새로 받은 목록에서 다시 열어 하게)
    } catch (e) { err = errMsg(e); lost?.(e); redraw(); }
  };
  /** 비우기: 지우기 직전에 다시 받아, 그사이 문항·묶음 수가 달라졌으면 멈추고 새 수로 다시 묻는다
   *  (문항·묶음 저장은 시험지의 판을 올리지 않음). 코드를 받고 아직 시작하지 않은 학생 수도 알리고, 그사이 늘었으면 다시 묻는다. 받은 뒤 비우기까지의 짧은 틈은 본 수를 같이 보내 서버가 막는다(저장 걷기 12-24) */
  const clear = async (x: Paper, redraw: () => void, close: () => void) => {
    const count = (y: Paper) => `문항 ${y.q_count}개와 묶음 ${y.bundle_count}개`;
    const wait = (y: Paper) => (y.q_count ? y.code_wait ?? 0 : 0);
    let at = x, seen = count(x), was = "", more = "";
    for (;;) {
      const say = `${was ? `그사이 다른 분이 고쳐 ${was}에서 바뀌었습니다. ` : ""}‘${x.name}’의 ${seen}를 모두 삭제할까요? 시험지 이름과 올린 파일은 남고, ‘되살리기’에서 되돌릴 수 있습니다.`, left = clearWait(wait(at));
      if (!await ask("시험지 비우기", left ? html`<p>${say}</p><p data-testid="diag-clear-wait">${more}${left}</p>` : say, "비우기")) return;
      err = "";
      try {
        const r = await sv.run(redraw, async () => api<Rows>("bankPapers", {}));
        if (!r) return;
        setPapers(r.rows);
        app.redraw();
      } catch (e) { err = errMsg(e); redraw(); return; }
      const now = paperOf(x.id);
      if (!now || (count(now) === seen && wait(now) <= wait(at))) break; // 시험지가 없어졌으면 서버가 알린다
      was = count(now) === seen ? "" : seen; more = wait(now) > wait(at) ? "그사이 코드를 새로 받은 학생이 있습니다. " : "";
      at = now; seen = count(now);
    }
    await send(redraw, close, "bankPaperClear", { id: x.id, ver: x.ver, q_count: at.q_count, bundle_count: at.bundle_count, code_wait: wait(at) }, "시험지를 비웠습니다.", () => { if (S.pid === x.id) S.partsFor = 0; });
  };
  const lock = !ed;
  /** 시험지 창 안 단추가 여는 다른 창(복사·되살리기·학생 기록 비우기): 창 위에 보통 창을 겹치지 않게 시험지 창을 먼저 닫는다(화면 기준 '겹침').
   *  고친 칸이 있으면 먼저 묻는다(확인 창은 겹쳐도 됨) */
  const changed = () => !!at && JSON.stringify(values()) !== JSON.stringify({ name: at.name.trim(), classification: at.classification, target_grade: (at.target_grade ?? "").trim(), time_limit_min: Number(at.time_limit_min) });
  const go = (close: () => void) => async (open: () => void) => {
    if (changed() && !(await ask("시험지 창 닫기", "고친 내용을 저장하지 않았습니다. 저장하지 않고 시험지 창을 닫은 뒤 열까요?", "닫고 열기"))) return;
    close();
    // 창을 닫으면 커서는 연 줄로 돌아간다. 그사이 목록이 다시 그려져 그 줄이 없어졌으면 본문에 떨어지므로 같은 시험지의 새 줄로 옮긴 뒤 연다 —
    //   다음 창(복사·되살리기·학생 기록 비우기)도 그 줄을 연 곳으로 적어 닫을 때 그리로 돌아온다(검수 Rv282 4).
    const at = document.activeElement;
    if (p && (!(at instanceof HTMLElement) || at === document.body || !at.isConnected)) rowOf(p.name.trim())?.focus({ preventScroll: true });
    open();
  };
  openDialog(p ? (ed ? "시험지 고치기" : "시험지") : "새 시험지", (close, redraw) => html`<div class="db"><div class="form">
    <label class="fld full"><span>시험지 이름</span><input data-testid="diag-paper-name" data-max="80" ?disabled=${lock} .value=${live(f.name)}
      @input=${(e: Event) => { f.name = (e.target as HTMLInputElement).value; redraw(); }}></label>
    <label class="fld"><span>구분${p && ed ? html` <span class="note">(만든 뒤에는 못 바꿈 — 복사할 때 고름)</span>` : nothing}</span><select class="sel" data-testid="diag-paper-class" ?disabled=${lock || !!at || sv.busy} .value=${live(f.classification)} @change=${(e: Event) => { f.classification = (e.target as HTMLSelectElement).value; }}>
      <option value="A" ?selected=${f.classification === "A"}>A</option><option value="B" ?selected=${f.classification === "B"}>B</option></select></label>
    <label class="fld"><span>대상 학년</span><input data-max="20" placeholder="예: 중2" ?disabled=${lock} .value=${live(f.target_grade)}
      @input=${(e: Event) => { f.target_grade = (e.target as HTMLInputElement).value; }}></label>
    <label class="fld"><span>제한 시간(분)</span><input type="number" min="0" max="600" inputmode="numeric" ?disabled=${lock} .value=${live(f.time_limit_min)}
      @input=${(e: Event) => { f.time_limit_min = (e.target as HTMLInputElement).value; }}></label>
    ${p ? html`<div class="fld full note">문항 ${p.q_count}개 · 배점 합 ${pts(p.score_sum)} · 묶음 ${p.bundle_count}개</div>` : nothing}
    ${err ? html`<div class="fld full diag-err" role="alert">${err}</div>` : nothing}${moreNote(kept)}
  </div></div><div class="df">
    ${p && admin ? html`<button class="btn bad" ?disabled=${sv.busy} @click=${async () => {
      if (await ask("시험지 삭제", `‘${p.name}’ 시험지를 삭제할까요? 삭제한 시험지는 관리 권한으로 ‘삭제한 시험지 보기’에서 되살릴 수 있습니다.`, "삭제")) await send(redraw, close, "bankPaperDelete", { id: p.id, ver: at?.ver ?? p.ver }, "시험지를 삭제했습니다.", () => { if (showDeleted) void loadPapers(app, true); }); // 펼쳐 둔 '삭제한 시험지'에 바로
    }}>삭제</button>
    <button class="btn" ?disabled=${sv.busy || !p.q_count && !p.bundle_count} @click=${() => void clear(at ?? p, redraw, close)}>비우기</button>` : nothing}
    ${p && ed ? html`<button class="btn" data-testid="diag-paper-copy" ?disabled=${sv.busy} @click=${() => void go(close)(() => copyDialog(app, p))}>복사…</button>` : nothing}
    ${p ? paperExtraButtons(app, p, sv.busy, (open) => void go(close)(open)) : nothing}
    <div class="sp"></div><button class="btn" @click=${close}>${ed ? "취소" : "닫기"}</button>
    ${ed ? html`<button class="btn pri" data-testid="diag-paper-save" ?disabled=${sv.busy || !f.name.trim()} @click=${async () => {
      if (!f.time_limit_min.trim()) { err = NO_TIME; redraw(); return; }
      const v = values(), here = onlyHere(true);
      if (at) await send(redraw, close, "bankPaperSave", { id: at.id, ver: at.ver, values: v }, "저장했습니다.");
      else await send(redraw, close, "bankPaperSave", { ...keys.of(v), values: v }, "시험지를 만들었습니다.", (r) => { keys.done(v); const id = r.id; if (id) here(() => pickPaper(app, id)); }, // 만든 시험지를 바로 고름(왼쪽 위 칸). 기다리는 사이 다른 화면 · 다른 시험지로 갔으면 그대로 둔다(치던 점수가 사라졌다 — 걷기 01-02)
        (e) => { keys.lost(v, refused(e)); if (e instanceof ApiError && e.sent) void loadPapers(app, showDeleted); }); // 앞서 들어간 시험지가 바뀌어 있으면 창 뒤 목록도 새로
    }}>${at ? "저장" : "만들기"}</button>` : nothing}</div>`, { leave: ed ? savingLeave(() => sv.busy) : null });
}
