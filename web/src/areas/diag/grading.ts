// 온라인 진단 › 채점 관리(성적·온라인 진단 편집): 제출한 응시의 채점 상태 · 줄을 누르면 옆 창(문항별 학생 답·정답·AI 판정 · 점수 고치기·확정 · AI 채점 다시 하기).
//   제출 즉시 객관형·단답형은 1단계 자동 채점, 서술형은 AI 가 매긴다(실패하면 점수 빈 칸 + 'AI 실패'). 선생님이 고친 뒤 [확정].
//   AI 를 못 쓰면(키 없음 · 주관형 채점 지시문 없음) 목록 위와 채점 창에 까닭을 보인다(서버 ai_off — 지시문은 온라인 진단 설정 › AI 지시문).
//   목록 거르기(원본 loadAIGradeList): 응시 연도(응시일, 없으면 제출일) · '최근 1개월만'(기본 켬 — 원본과 같음, 응시일이 한 달 안).
//   [AI 채점 다시 하기] 옆 '끝나면 바로 확정'(원본 runAIGradeAndVerify 의 autoConfirm): 켜면 AI 채점 뒤 빈 점수가 없을 때 바로 확정한다(빈 점수가 남으면 확정하지 않고 알림).
//   서버: diagGradeList · diagGradeGet · diagGradeSave · diagGradeAi(supabase/functions/api/areas/diag/grade.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { SECTION_KO } from "../../shared/core/diag_calc";
import { table, type Col, type TableState } from "../../shared/ui/table";
import { busyFlag, errMsg, openSheet, savingLeave, toast, ymdhm } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { head, withHead } from "../../shell/layout";
import { S } from "./bank/state";
import { type AttemptRow, gradeChip, paperChip, pt, score, waiting } from "./common";

type Row = AttemptRow & { pending: number; ai_failed: number };
interface Item {
  item_id: number; question_id: number | null; no: number; section: string; difficulty: string; max: number; answer: string | null; score: number | null; correct: boolean | null;
  ai_graded: boolean; ai_failed: boolean; feedback: string; qtype: string | null; title: string; key: string | null; model_answer: string | null;
}
interface One { ai_off?: string; attempt: { id: number; taker_name: string; paper_title: string; ver: number; grade_status: string; total_score: number | null; max_score: number | null }; items: Item[]; conflict?: boolean; graded?: number; failed?: number }

const FILTERS = [{ k: "", l: "전체" }, { k: "ungraded", l: "채점 중" }, { k: "graded", l: "채점함" }, { k: "confirmed", l: "확정" }] as const;
const C = { ws: "", key: "", rows: null as Row[] | null, err: "", status: "", aiOff: "", year: "", recent: true, auto: false, opened: "" };
const TS: TableState = { sort: "", desc: false };

async function load(app: App): Promise<void> {
  C.key = `${S.pid}|${C.status}`;
  try { const d = await api<{ rows: Row[]; ai_off?: string }>("diagGradeList", { ...(S.pid ? { paper_id: S.pid } : {}), status: C.status }); C.rows = d.rows; C.aiOff = d.ai_off ?? ""; C.err = ""; } catch (e) { C.err = errMsg(e); }
  app.redraw();
}

export function gradingMain(app: App): TemplateResult {
  if (C.ws !== app.ws) Object.assign(C, { ws: app.ws, key: "", rows: null, err: "", status: "", year: "", recent: true });
  if (C.key !== `${S.pid}|${C.status}`) { C.rows = null; void load(app); }
  const all = C.rows, years = yearsOf(all ?? []);
  const rows = all ? all.filter((r) => (!C.year || yearOf(r) === C.year) && (!C.recent || recent(r))) : null;
  const hd = head({
    title: "채점 관리", chips: html`${paperChip()}${rows ? html`<span class="chip">${rows.length}건</span>` : nothing}`,
    actions: html`<button class="btn" @click=${() => void load(app)}>새로 불러오기</button>`,
    cond: html`<div class="diag-row diag-filter" role="group" aria-label="채점 상태">${FILTERS.map((f) => html`<button class="btn sm" aria-pressed=${C.status === f.k ? "true" : "false"}
      @click=${() => { C.status = f.k; app.redraw(); }}>${f.l}</button>`)}</div>
      <label class="cf"><span class="cf-l">응시 연도</span><select class="sel" data-testid="diag-grade-year" @change=${(e: Event) => { C.year = (e.target as HTMLSelectElement).value; app.redraw(); }}>
        <option value="" ?selected=${!C.year}>모든 해</option>${years.map((y) => html`<option value=${y} ?selected=${y === C.year}>${y}년</option>`)}</select></label>
      <label class="cf diag-check"><input type="checkbox" data-testid="diag-grade-recent" .checked=${live(C.recent)} @change=${(e: Event) => { C.recent = (e.target as HTMLInputElement).checked; app.redraw(); }}>최근 1개월만</label>`,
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
    { key: "sub", label: "제출", value: (r) => r.submitted_at, cell: (r) => html`${ymdhm(r.submitted_at) || "-"}${r.is_overtime ? html` <span class="chip warn">시간 넘김</span>` : nothing}` },
    { key: "score", label: "점수", value: (r) => r.total, num: true, cell: (r) => score(r.total, r.max) },
    { key: "pending", label: "빈 점수", value: (r) => r.pending, num: true, cell: (r) => (r.pending ? html`<b>${r.pending}</b>` : "0") },
    { key: "aif", label: "AI 실패", value: (r) => r.ai_failed, num: true, cell: (r) => (r.ai_failed ? html`<span class="chip bad">${r.ai_failed}</span>` : "0") },
    { key: "gs", label: "상태", value: (r) => r.grade_status, cell: (r) => gradeChip(r.grade_status) },
  ];
  return withHead(hd, html`<div class="content diag">
    ${C.aiOff ? html`<div class="callout al-in" role="status" data-testid="diag-ai-off">${C.aiOff}</div>` : nothing}
    <div class="card"><div class="cb flush" data-testid="diag-grading">${table(rows, cols, TS, { redraw: app.redraw, narrow: ["name", "score", "gs"], onRow: (r) => void gradeDialog(app, r.id),
      empty: all?.length ? "고른 조건에 맞는 응시가 없습니다. ‘최근 1개월만’을 끄거나 연도를 바꿔 보세요." : "채점할 응시가 없습니다." })}</div></div>
    <p class="note">줄을 누르면 문항별 답과 점수를 보고 고칠 수 있습니다. 점수가 빈 문항이 없어야 [확정]할 수 있습니다.</p>
  </div>`);
}

/** 응시일(없으면 제출일) — 연도·최근 1개월 거르기의 기준(원본은 응시일) */
/** 날짜 칸(test_date)은 앞 10자, 제출 시각(UTC)은 이 브라우저의 날짜로 — 한국 0~9시 제출이 앞날로 잡히지 않게(검수 Rv277 낮음 4) */
const localDay = (v: string): string => { const d = new Date(v); return isNaN(d.getTime()) ? v.slice(0, 10) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const dayOf = (r: Row): string => (r.test_date ? String(r.test_date).slice(0, 10) : r.submitted_at ? localDay(r.submitted_at) : "");
const yearOf = (r: Row): string => dayOf(r).slice(0, 4);
const yearsOf = (rows: Row[]): string[] => [...new Set(rows.map(yearOf).filter((y) => /^\d{4}$/.test(y)))].sort((a, b) => b.localeCompare(a));
/** 응시일이 한 달 안(원본: 오늘에서 달을 하나 뺀 날 이후, 날짜가 없으면 뺌) */
function recent(r: Row): boolean {
  const d = dayOf(r);
  if (!d) return false;
  const ago = new Date(); ago.setMonth(ago.getMonth() - 1);
  return d >= `${ago.getFullYear()}-${String(ago.getMonth() + 1).padStart(2, "0")}-${String(ago.getDate()).padStart(2, "0")}`;
}

const shown = (v: string | null | undefined) => (v == null || v === "" ? html`<span class="note">(없음)</span>` : html`<span class="diag-pre">${v}</span>`);

async function gradeDialog(app: App, id: number): Promise<void> {
  let one: One;
  try { one = await api<One>("diagGradeGet", { attempt_id: id }); } catch (e) { toast(errMsg(e), "bad"); return; }
  const edit = new Map<number, string>();
  const sv = busyFlag();
  let err = "";
  const valOf = (it: Item) => edit.get(it.item_id) ?? (it.score == null ? "" : String(it.score));
  const scores = () => Object.fromEntries([...edit].filter(([k, v]) => {
    const it = one.items.find((x) => x.item_id === k);
    return it && v !== (it.score == null ? "" : String(it.score));
  }).map(([k, v]) => [String(k), v.trim() === "" ? null : Number(v)]));
  const took = (r: One | undefined, msg: string) => {
    if (!r) return;
    one = r; edit.clear(); void load(app);
    if (r.conflict) toast("그사이 다른 분이 이 채점을 고쳤습니다. 새로 불러온 값을 보고 다시 해 주세요.", "bad"); else toast(msg, "ok");
  };
  const save = async (redraw: () => void, confirm: boolean) => {
    err = "";
    try { took(await sv.run(redraw, () => api<One>("diagGradeSave", { attempt_id: id, ver: one.attempt.ver, scores: scores(), confirm })), confirm ? "확정했습니다." : "저장했습니다."); }
    catch (e) { err = errMsg(e); }
    redraw();
  };
  const ai = async (redraw: () => void) => {
    err = "";
    try {
      const r = await sv.run(redraw, () => api<One>("diagGradeAi", { attempt_id: id }));
      const msg = r ? `AI 채점: ${r.graded ?? 0}문항 매김${r.failed ? `, ${r.failed}문항 실패` : ""}` : "";
      const left = r ? r.items.filter((it) => it.score == null).length : 0;
      if (r && C.auto && !r.conflict && r.attempt.grade_status !== "confirmed") {
        if (left) took(r, `${msg} · 빈 점수가 ${left}문항 남아 확정하지 않았습니다.`);
        else took(await sv.run(redraw, () => api<One>("diagGradeSave", { attempt_id: id, ver: r.attempt.ver, scores: {}, confirm: true })), `${msg} · 바로 확정했습니다.`);
      } else took(r, msg);
    } catch (e) { err = errMsg(e); }
    redraw();
  };
  openSheet("채점", (close, redraw) => {
    const a = one.attempt, pending = one.items.filter((it) => valOf(it).trim() === "").length, dirty = Object.keys(scores()).length > 0;
    const sum = one.items.reduce((s, it) => s + (Number(valOf(it)) || 0), 0), max = one.items.reduce((s, it) => s + it.max, 0);
    return html`<div class="db" data-testid="diag-grade-dlg">
      <p class="diag-lead"><b>${a.taker_name}</b> · ${a.paper_title} · ${gradeChip(a.grade_status)} · 합계 <b>${pt(sum)}</b> / ${pt(max)}${pending ? html` · 빈 점수 <b>${pending}</b>` : nothing}</p>
      <div class="tbox"><table class="t wide"><thead><tr><th>번호</th><th>영역</th><th class="l">문항</th><th class="l">학생 답</th><th class="l">정답·모범답안</th><th>판정</th><th>점수</th></tr></thead>
      <tbody>${one.items.map((it) => html`<tr>
        <td>${it.no}</td><td>${SECTION_KO[it.section as keyof typeof SECTION_KO] ?? it.section}</td>
        <td class="l">${it.title || "-"}</td><td class="l">${shown(it.answer)}</td>
        <td class="l">${shown(it.key)}${it.model_answer ? html`<div class="note">모범답안: ${it.model_answer}</div>` : nothing}</td>
        <td>${it.ai_failed ? html`<span class="chip bad">AI 실패</span>` : it.ai_graded ? html`<span class="chip">AI</span>` : it.correct === true ? "맞음" : it.correct === false ? "틀림" : "-"}
          ${it.feedback ? html`<div class="note">${it.feedback}</div>` : nothing}</td>
        <td><span class="diag-inline"><input class="diag-score" type="number" min="0" max=${it.max} step="0.5" inputmode="decimal" aria-label=${`${it.no}번 점수`}
          data-testid=${`diag-score-${it.no}`} .value=${live(valOf(it))} @input=${(e: Event) => { edit.set(it.item_id, (e.target as HTMLInputElement).value); redraw(); }}> / ${pt(it.max)}</span></td>
      </tr>`)}</tbody></table></div>
      ${one.ai_off ? html`<div class="callout al-in diag-gap" role="status" data-testid="diag-ai-off-dlg">${one.ai_off}</div>` : nothing}
      ${err ? html`<div class="diag-err diag-gap" role="alert">${err}</div>` : nothing}</div>
    <div class="df"><button class="btn" ?disabled=${sv.busy || dirty} title=${dirty ? "고친 점수를 먼저 저장하세요" : "점수가 빈 서술형 문항만 AI 가 다시 매깁니다"} @click=${() => void ai(redraw)}>AI 채점 다시 하기</button>
      <label class="diag-check note"><input type="checkbox" data-testid="diag-grade-auto" .checked=${live(C.auto)} @change=${(e: Event) => { C.auto = (e.target as HTMLInputElement).checked; redraw(); }}>끝나면 바로 확정</label>
      ${sv.busy ? html`<span class="note" role="status">보내는 중…</span>` : nothing}
      <div class="sp"></div><button class="btn" @click=${close}>닫기</button>
      <button class="btn" data-testid="diag-grade-save" ?disabled=${sv.busy || !dirty} @click=${() => void save(redraw, false)}>저장</button>
      <button class="btn pri" data-testid="diag-grade-confirm" ?disabled=${sv.busy || pending > 0} @click=${() => void save(redraw, true)}>확정</button></div>`;
  }, { leave: savingLeave(() => sv.busy), dirty: () => Object.keys(scores()).length > 0, className: "diag-sheet" });
}
