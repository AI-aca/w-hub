// 온라인 진단 › 채점 관리(성적·온라인 진단 편집): 제출한 응시의 채점 상태 · 줄을 누르면 옆 창(문항별 학생 답·정답·AI 판정 · 점수 고치기·확정 · AI 채점 다시 하기).
//   제출 즉시 객관형·단답형은 1단계 자동 채점, 서술형은 AI 가 매긴다(실패하면 점수 빈 칸 + 'AI 실패'). 선생님이 고친 뒤 [확정].
//   AI 를 못 쓰면(키 없음 · 주관형 채점 지시문 없음) 목록 위와 채점 창에 까닭을 보인다(서버 ai_off — 지시문은 온라인 진단 설정 › AI 지시문).
//   목록 거르기(원본 loadAIGradeList): 서버가 거른 뒤 최근 것부터 500건씩 준다(잘리면 그렇다고 말하고 [더 불러오기]). 응시 연도(응시일, 없으면 제출일) · '최근 1개월만'(기본 켬 — 원본과 같음, 응시일이 한 달 안. 최근 것이 없고 앞 것만 있으면 끈 채로 엶 — 12-30, 일부러 다름).
//   [AI 채점 다시 하기] 옆 '끝나면 바로 확정'(원본 runAIGradeAndVerify 의 autoConfirm): 켜면 AI 채점 뒤 빈 점수가 없을 때 바로 확정한다(빈 점수가 남으면 확정하지 않고 알림).
//   [다시 채점]: 정답을 바로잡은 뒤 객관식만 지금 정답으로(regrade.ts — 바뀌는 점수를 먼저 보임). 시험지를 골라야 눌린다.
//   서버: diagGradeList · diagGradeGet · diagGradeSave · diagGradeAi(supabase/functions/api/areas/diag/grade.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { SECTION_KO } from "../../shared/core/diag_calc";
import { noPicText } from "../../shared/core/nopic";
import { table, type Col, type TableState } from "../../shared/ui/table";
import { leftScreen } from "../../shared/ui/leave_wait";
import { saidAs } from "../../shared/ui/net_lost";
import { busyFlag, errMsg, nw, openSheet, savingLeave, toast, ymdhm } from "../../shared/ui/ui";
import { MORE, moreNote } from "../../shared/ui/typed_more";
import type { App } from "../../shell/app";
import { condBar, head, withHead } from "../../shell/layout";
import { S } from "./bank/state";
import { type AttemptRow, cutLine, gradeChip, paperChip, pt, score, STEP, waiting } from "./common";
import { monthAgo } from "./dates";
import { ANSWER_MAX, answerLen } from "./exam/answers";
import { enterNo, newest } from "./bank/fresh";
import { regradeDialog } from "./regrade";

type Row = AttemptRow & { pending: number; ai_failed: number; /** 답을 쓴 문항 수 · 모든 문항 수 */ answered: number; items: number };
/** 답안 수를 말할 수 있는 줄인가: 점수만 직접 넣은 기록(옮겨 온 것도)은 답안이 없다 */
const hasAnswers = (r: Row): boolean => r.source !== "manual" && (r.answered > 0 || (r.items > 0 && r.source !== "legacy"));
interface Item {
  item_id: number; question_id: number | null; no: number; section: string; difficulty: string; max: number; answer: string | null; score: number | null; correct: boolean | null;
  ai_graded: boolean; ai_failed: boolean; /** 지금 점수를 마지막으로 매긴 것이 AI */ ai_last: boolean; feedback: string; qtype: string | null; title: string; key: string | null; model_answer: string | null;
  /** 학생이 시작한 뒤 고친 지금 정답(그때와 다를 때만). key = 학생이 시작할 때의 정답 */
  key_now?: string | null;
}
/** 0점보다 크고 만점보다 작은 점수 = 부분 점수(성적표 △와 같은 뜻 — 4점에 3점을 준 문항이 '틀림'으로 적히던 것, 찾기 시험 B08) */
const partial = (it: Item): boolean => it.score !== null && it.score > 0 && it.score < it.max;
interface One { ai_off?: string; attempt: { id: number; taker_name: string; paper_title: string; ver: number; grade_status: string; total_score: number | null; max_score: number | null }; items: Item[]; conflict?: boolean; graded?: number; failed?: number }

const FILTERS = [{ k: "", l: "전체" }, { k: "ungraded", l: "채점 중" }, { k: "graded", l: "채점함" }, { k: "confirmed", l: "확정" }] as const;
const C = { ws: "", key: "", rows: null as Row[] | null, total: 0, years: [] as string[], want: STEP, more: false, err: "", status: "", aiOff: "", year: "", recent: true, mine: false, auto: false, opened: "", at: 0 }, turn = newest();
const TS: TableState = { sort: "", desc: false };

/** 지금 고른 조건. 사람이 '최근 1개월만'을 누르기 전에는 서버가 정한다(최근 응시가 없고 앞 것만 있으면 끔) */
const cond = (): string => [S.pid, C.status, C.year, C.mine ? C.recent : "auto"].join("|");
async function load(app: App): Promise<void> {
  C.key = cond(); C.at = enterNo();
  const on = turn();
  try { const d = await api<{ rows: Row[]; total: number; years: string[]; recent: boolean; ai_off?: string }>("diagGradeList", { ...(S.pid ? { paper_id: S.pid } : {}), status: C.status, year: C.year, want: C.want,
      ...(C.mine ? (C.recent ? { since: monthAgo() } : {}) : { since: monthAgo(), auto: true }) });
    if (!on()) return;
    Object.assign(C, { rows: d.rows, total: d.total, years: d.years, aiOff: d.ai_off ?? "", err: "", more: false }); if (!C.mine) C.recent = d.recent;
  } catch (e) { if (!on()) return; C.err = errMsg(e); if (C.more) { C.more = false; C.want -= STEP; if (C.rows) toast(C.err, "bad"); } }
  app.redraw();
}

export function gradingMain(app: App): TemplateResult {
  if (C.ws !== app.ws) Object.assign(C, { ws: app.ws, key: "", rows: null, total: 0, years: [], err: "", status: "", year: "", recent: true, mine: false });
  if (C.key !== cond()) { Object.assign(C, { rows: null, want: STEP, more: false }); void load(app); } else if (C.at !== enterNo()) void load(app);
  const rows = C.rows, years = C.year && !C.years.includes(C.year) ? [...C.years, C.year].sort().reverse() : C.years; // 고른 해의 응시가 없는 상태로 바꿔도 고른 해는 보이게
  const hd = head({
    title: "채점 관리", chips: html`${paperChip()}${rows ? html`<span class="chip">${C.total > rows.length ? `${rows.length.toLocaleString()} / ${C.total.toLocaleString()}건` : `${rows.length}건`}</span>` : nothing}`,
    actions: html`<button class="btn" data-testid="diag-regrade-open" ?disabled=${!S.pid} title=${S.pid ? "정답을 바로잡은 뒤 객관식만 지금 정답으로 다시 매깁니다" : "시험지를 먼저 고르세요"} @click=${() => void regradeDialog(S.pid!, () => void load(app))}>다시 채점</button>
      <button class="btn" @click=${() => void load(app)}>다시 불러오기</button>`,
    // 거름은 공용 조건 줄 한 곳(항목 117 — 고르기가 줄 끝까지 늘어나 두 줄로 쌓이던 것)
    cond: condBar(app, { summary: [FILTERS.find((f) => f.k === C.status)?.l ?? "전체", C.year ? `${C.year}년` : "모든 해", C.recent ? "최근 1개월만" : ""].filter(Boolean).join(" · "), body: html`<div class="diag-row diag-filter" role="group" aria-label="채점 상태">${FILTERS.map((f) => html`<button class="btn sm" aria-pressed=${C.status === f.k ? "true" : "false"}
      @click=${() => { C.status = f.k; app.redraw(); }}>${f.l}</button>`)}</div>
      <label class="cf"><span class="cf-l">응시 연도</span><select class="sel" data-testid="diag-grade-year" .value=${live(C.year)} @change=${(e: Event) => { C.year = (e.target as HTMLSelectElement).value; app.redraw(); }}>
        <option value="" ?selected=${!C.year}>모든 해</option>${years.map((y) => html`<option value=${y} ?selected=${y === C.year}>${y}년</option>`)}</select></label>
      <label class="cf diag-check"><input type="checkbox" data-testid="diag-grade-recent" .checked=${live(C.recent)} @change=${(e: Event) => { C.recent = (e.target as HTMLInputElement).checked; C.mine = true; app.redraw(); }}>최근 1개월만</label>` }),
  });
  // 주소에 a(응시 번호)가 있으면 그 학생 채점 창을 한 번 연다(성적표 [고치러 가기]). 주소의 a 는 화면 조건 적기(markQ)가 곧 지운다
  const want = /^\d+$/.test(app.route.q.a ?? "") ? `${S.pid}|${app.route.q.a}` : "";
  if (want !== C.opened) { C.opened = want; if (want) void gradeDialog(app, Number(app.route.q.a)); }
  if (!rows) return withHead(hd, waiting(C.err, () => void load(app)));
  const cols: Col<Row>[] = [
    { key: "name", label: "이름", value: (r) => r.taker_name, left: true, cell: (r) => html`<b>${r.taker_name}</b>` },
    { key: "grade", label: "학년", value: (r) => r.grade_at ?? "" },
    { key: "cls", label: "학급", value: (r) => r.class_name || "-" },
    ...(S.pid ? [] : [{ key: "paper", label: "시험지", value: (r: Row) => r.paper_title, left: true }]),
    { key: "sub", label: "제출", value: (r) => r.submitted_at, cell: (r) => ymdhm(r.submitted_at) || "-" },
    { key: "ot", label: "시간 넘김", value: (r) => (r.is_overtime ? 1 : null), cell: (r) => (r.is_overtime ? html`<span class="chip warn">넘김</span>` : "") },
    { key: "ans", label: "답안", value: (r) => (hasAnswers(r) ? r.answered : null), num: true, high: true, cell: (r) => (hasAnswers(r) ? nw(`${r.answered} / ${r.items}`) : "-") },
    { key: "score", label: "점수", value: (r) => r.total, num: true, high: true, cell: (r) => nw(score(r.total, r.max)) },
    { key: "pending", label: "빈 점수", value: (r) => r.pending, num: true, cell: (r) => (r.pending ? html`<b>${r.pending}</b>` : "0") },
    { key: "aif", label: "AI 실패", value: (r) => r.ai_failed, num: true, cell: (r) => (r.ai_failed ? html`<span class="chip bad">${r.ai_failed}</span>` : "0") },
    { key: "gs", label: "상태", value: (r) => r.grade_status, cell: (r) => gradeChip(r.grade_status) },
    // 줄 누르기 대신 칸 단추(항목 117 짜임 글 14 — 학생 목록 말고는 줄 누르기 없음)
    { key: "go", label: "채점", act: true, value: () => null, cell: (r) => html`<button class="btn sm" aria-label=${`${r.taker_name} 채점하기`} @click=${() => void gradeDialog(app, r.id)}>채점하기</button>` },
  ];
  return withHead(hd, html`<div class="content diag">
    ${C.aiOff ? html`<div class="callout al-in" role="status" data-testid="diag-ai-off">${C.aiOff}</div>` : nothing}
    <div class="card">${cutLine({ total: C.total, n: rows.length, busy: C.more, testid: "diag-grade-more", narrow: "더 오래된 응시는 시험지나 응시 연도를 골라 보세요.", more: () => { C.want = rows.length + STEP; C.more = true; app.redraw(); void load(app); } })}<div class="cb flush" data-testid="diag-grading">${table(rows, cols, TS, { redraw: app.redraw, narrow: ["name", "score", "gs", "go"],
      empty: C.years.length ? "고른 조건에 맞는 응시가 없습니다. ‘최근 1개월만’을 끄거나 연도를 바꿔 보세요." : "채점할 응시가 없습니다." })}</div></div>
    <p class="note">[채점하기]를 누르면 문항별 답과 점수를 보고 고칠 수 있습니다. 점수가 빈 문항이 없어야 [확정]할 수 있습니다.</p>
  </div>`);
}

// 응시 연도·최근 1개월 = 한국 날짜 기준 공용 규칙(dates.ts — 성적표·응시 기록과 같음)

const shown = (v: string | null | undefined) => (v == null || v === "" ? html`<span class="note">(없음)</span>` : html`<span class="diag-pre">${v}</span>`);

const opening = newest();
async function gradeDialog(app: App, id: number): Promise<void> {
  let one: One;
  const on = opening(); // 답이 오기 전에 다른 학생을 또 누르면 나중에 누른 학생의 창만 연다
  try { one = await api<One>("diagGradeGet", { attempt_id: id }); } catch (e) { if (on()) toast(errMsg(e), "bad"); return; }
  if (!on() || leftScreen("view")) return; // 답을 기다리는 사이 화면을 옮겼으면 그 위에 열지 않는다(할 일 142번)
  const edit = new Map<number, string>();
  /** 다른 분이 같은 문항을 먼저 저장해 새 점수를 보인 것 → 내가 친 점수(칸 아래 글로 남긴다) */
  const mine = new Map<number, string>();
  const sv = busyFlag();
  let err = "", more = false;
  const valOf = (it: Item) => edit.get(it.item_id) ?? (it.score == null ? "" : String(it.score));
  const scores = () => Object.fromEntries([...edit].filter(([k, v]) => {
    const it = one.items.find((x) => x.item_id === k);
    return it && v !== (it.score == null ? "" : String(it.score));
  }).map(([k, v]) => [String(k), v.trim() === "" ? null : Number(v)]));
  /** at = 보낼 때 칸에 있던 값. 보내는 동안 고친 점수는 남긴다(고칠 것 36번 — 모두 비워 '저장했습니다'와 함께 옛 점수로 돌아갔음) */
  const took = (r: One | undefined, msg: string, at: Map<number, string>) => {
    if (!r) return;
    if (r.conflict) {
      // 저장이 막힘: 친 점수를 버리지 않는다. 다른 분도 고친 문항만 그분 점수를 보이고(내 점수는 아래 글로), 비어 있던 점수를 뒤에서 돈 AI 가 채운 문항은 친 점수를 그대로 둔다(AI 가 매긴 표시는 선생님이 고친 뒤에도 남으므로 마지막으로 매긴 것이 AI 인지를 봄)
      for (const [k, v] of [...edit]) {
        const was = one.items.find((x) => x.item_id === k), now = r.items.find((x) => x.item_id === k);
        if (!now) edit.delete(k);
        else if (was && was.score !== now.score && !(was.score == null && now.ai_last) && Number(v) !== now.score) { edit.delete(k); if (v.trim() !== "") mine.set(k, v); }
      }
    } else { mine.clear(); for (const [k, v] of at) if (edit.get(k) === v) edit.delete(k); }
    one = r; more = !r.conflict && Object.keys(scores()).length > 0; void load(app);
    if (r.conflict) toast(saidAs(`그사이 다른 분이 이 채점을 고쳤습니다. ${Object.keys(scores()).length ? "새 점수를 불러왔고 내가 친 점수는 칸에 남겨 두었습니다. 확인하고 다시 저장해 주세요." : "다시 불러온 값을 보고 다시 해 주세요."}`, { of: ["attempt_id"] }), "bad"); // [저장] · [확정]은 이 응시에서 아직 저장하지 않은 점수를 늘 모두 보낸다
    else if (more) toast(MORE.replace("저장했습니다.", msg.endsWith(".") ? msg : `${msg}.`), "warn"); // 남은 것이 있으면 초록 알림을 내지 않음
    else toast(msg, "ok");
  };
  const save = async (redraw: () => void, confirm: boolean) => {
    err = ""; more = false;
    const at = new Map(edit);
    try { took(await sv.run(redraw, () => api<One>("diagGradeSave", { attempt_id: id, ver: one.attempt.ver, scores: scores(), confirm })), confirm ? "확정했습니다." : "저장했습니다.", at); }
    catch (e) { err = errMsg(e); }
    redraw();
  };
  const ai = async (redraw: () => void) => {
    err = ""; more = false;
    const at = new Map(edit);
    try {
      const r = await sv.run(redraw, () => api<One>("diagGradeAi", { attempt_id: id }));
      const msg = r ? `AI 채점: ${r.graded ?? 0}문항 매김${r.failed ? `, ${r.failed}문항 실패` : ""}` : "";
      const left = r ? r.items.filter((it) => it.score == null).length : 0;
      if (r && C.auto && !r.conflict && r.attempt.grade_status !== "confirmed") {
        if (left) took(r, `${msg} · 빈 점수가 ${left}문항 남아 확정하지 않았습니다.`, at);
        else took(await sv.run(redraw, () => api<One>("diagGradeSave", { attempt_id: id, ver: r.attempt.ver, scores: {}, confirm: true })), `${msg} · 바로 확정했습니다.`, at);
      } else took(r, msg, at);
    } catch (e) { err = errMsg(e); }
    redraw();
  };
  openSheet("채점", (_close, redraw, cancel) => {
    const a = one.attempt, pending = one.items.filter((it) => valOf(it).trim() === "").length, dirty = Object.keys(scores()).length > 0;
    const sum = one.items.reduce((s, it) => s + (Number(valOf(it)) || 0), 0), max = one.items.reduce((s, it) => s + it.max, 0);
    return html`<div class="db" data-testid="diag-grade-dlg">
      <p class="diag-lead"><b>${a.taker_name}</b> · ${a.paper_title} · ${gradeChip(a.grade_status)} · 합계 <b>${pt(sum)}</b> / ${pt(max)}${pending ? html` · 빈 점수 <b>${pending}</b>` : nothing}</p>
      <div class="tbox"><table class="t wide"><thead><tr><th>번호</th><th>영역</th><th class="l">문항</th><th class="l">학생 답</th><th class="l">정답·모범답안</th><th>판정</th><th>점수</th></tr></thead>
      <tbody>${one.items.map((it) => html`<tr>
        <td>${it.no}</td><td>${SECTION_KO[it.section as keyof typeof SECTION_KO] ?? it.section}</td>
        <td class="l">${it.title || "-"}</td><td class="l">${shown(it.answer)}${answerLen(it.answer ?? "") >= ANSWER_MAX ? html`<div class="note" data-testid="diag-ans-full"><b>한도(${ANSWER_MAX.toLocaleString()}자)까지 찬 답</b> — 시간이 끝날 때 넘긴 글이 잘려 제출됐을 수 있습니다. 학생이 내려받은 답 파일이 있는지 확인하세요.</div>` : nothing}</td>
        <td class="l">${shown(it.key)}${it.key_now ? html`<div class="note" data-testid=${`diag-keynow-${it.no}`}>시작할 때의 정답입니다. 지금 정답: <b>${it.key_now}</b></div>` : nothing}${it.model_answer ? html`<div class="note">모범답안: ${it.model_answer}</div>` : nothing}</td>
        <td>${it.ai_failed ? html`<span class="chip bad">AI 실패</span>` : it.ai_graded ? html`<span class="chip">AI</span>` : it.correct === true ? "맞음" : it.correct === false ? (partial(it) ? "부분 점수" : "틀림") : "-"}
          ${it.feedback ? html`<div class="note">${noPicText(it.feedback)}</div>` : nothing}</td>
        <td><span class="diag-inline"><input class="diag-score" type="number" min="0" max=${it.max} step="0.5" inputmode="decimal" aria-label=${`${it.no}번 점수`}
          data-testid=${`diag-score-${it.no}`} .value=${live(valOf(it))} @input=${(e: Event) => { edit.set(it.item_id, (e.target as HTMLInputElement).value); mine.delete(it.item_id); redraw(); }}> / ${pt(it.max)}</span>
          ${mine.has(it.item_id) ? html`<div class="note bad" data-testid=${`diag-mine-${it.no}`}>내가 친 ${mine.get(it.item_id)}점은 저장되지 않음</div>` : nothing}</td>
      </tr>`)}</tbody></table></div>
      ${one.ai_off ? html`<div class="callout al-in diag-gap" role="status" data-testid="diag-ai-off-dlg">${one.ai_off}</div>` : nothing}
      ${moreNote(more && Object.keys(scores()).length > 0)}
      ${err ? html`<div class="diag-err diag-gap" role="alert">${err}</div>` : nothing}</div>
    <div class="df"><button class="btn" ?disabled=${sv.busy || dirty} title=${dirty ? "고친 점수를 먼저 저장하세요" : "점수가 빈 서술형 문항만 AI 가 다시 매깁니다"} @click=${() => void ai(redraw)}>AI 채점 다시 하기</button>
      <label class="diag-check note"><input type="checkbox" data-testid="diag-grade-auto" .checked=${live(C.auto)} @change=${(e: Event) => { C.auto = (e.target as HTMLInputElement).checked; redraw(); }}>끝나면 바로 확정</label>
      ${sv.busy ? html`<span class="note" role="status">보내는 중…</span>` : nothing}
      <div class="sp"></div><button class="btn" @click=${cancel}>닫기</button>
      <button class="btn" data-testid="diag-grade-save" ?disabled=${sv.busy || !dirty} @click=${() => void save(redraw, false)}>저장</button>
      <button class="btn pri" data-testid="diag-grade-confirm" ?disabled=${sv.busy || pending > 0} @click=${() => void save(redraw, true)}>확정</button></div>`;
  }, { leave: savingLeave(() => sv.busy), dirty: () => Object.keys(scores()).length > 0, className: "diag-sheet" });
}
