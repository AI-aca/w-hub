// 실전특강 설정 › 평가·경보 기준: 가중치·과제 환산·노트 감점·경보 기준·셈 방식(과정별, 한 번에 적용 — rulesSave + from),
// 회차×과목 만점(학기별, 칸 저장 — mockMaxSave + from), 학기 모의고사(학기에 모의고사 잇기 — termMockSave · termMockDelete),
// 리포트 기간(학기별, 0044 — reportPeriods · reportPeriodSave: 기간마다 이름 + 고른 모의고사, 11월 진단 = 학기에 잇지 않은 모의고사. 저장본이 없으면 3회씩).
// 실전특강 시험 = 모의고사(총괄 결정 12-19): 점수·커트라인은 모의고사 한 곳에서 넣고 여기서는 학기에 잇기만 한다(짜임 글 3절 · 4-2 · 4-8).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { gridMove, inputGrid } from "../../shared/ui/grid";
import { drafts } from "../../shared/ui/drafts";
import { ask, errMsg, mdw, nw, personName, toast, ymdhm } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import type { App } from "../../shell/app";
import { can, wsName } from "../../shell/app";
import { href } from "../../shared/core/route";
import { head } from "../../shell/layout";
import { dlabel, S, subjects } from "./state";
import { classCond } from "./cond";
import { EV } from "../../shared/core/class_words";
import { innerTabs } from "./inner";
import { weeklyDirty } from "./week_state";
import { cellSave, classLogButton, clearSaveState, heldRaw, isCode, saveOnce, saveView, sendingCell } from "./log";

interface Rules {
  weights: Record<string, number>; hw_scale: Record<string, number>; note_penalty: number; alert: Record<string, number>; mock_default: Record<string, number | string>; cat_weights: Record<string, number>;
  /** 셈 방식(과정마다, 기본값 = 지금 셈): 모의 몫 avg·subject · 적극성 grade·count · 테스트 review·week · 복습 차수 */
  mock_mode: string; act_mode: string; test_mode: string; review_n: number;
  updated_at: string | null; updated_by: string; updated_by_name?: string;
}
/** 학기에 이은 모의고사 한 회(evalRounds) */
/** evalRounds 의 회차 줄: no = 학기 회차 번호, on_date = 쓰는 시험 날(모의고사 날 · 없으면 학기 칸 날), own_date = 학기에서 넣은 날 */
interface TermMock { no: number; id: number; name: string; on_date: string | null; own_date: string | null; rank_basis: string; ver: number; has: boolean; assessment_id: number; mock_date: string | null; school_year: number; mock_round: number }
interface MockOpt { id: number; school_year: number; round: number; title: string; date: string | null; takers: number }
interface MaxRow { session_id: number; on_date: string; start_t: string; week_label: string; subject_id: number; subject: string; category: string; max_score: number | null; default_max: number | null }
/** term = 이 표를 받은 학기(잇기·풀기는 이 학기로 보낸다) */
type MockData = { rounds: TermMock[]; mocks: MockOpt[]; term: number };
// rulesErr·maxErr = 읽기 실패(알림만 두면 본문이 '불러오는 중…'에 남거나 '회차가 없습니다'로 보인다 — 그 자리에 까닭 + [다시 시도], #161)
const R = { course: 0, term: 0, tmTerm: 0, rules: null as Rules | null, form: null as Rules | null, maxes: null as MaxRow[] | null, tm: null as MockData | null, tmErr: "", rulesErr: "", maxErr: "", saving: false,
  /** 새로 이을 모의고사 · 날짜(모의고사에 날짜가 없을 때) · 보내는 중 */
  pick: 0, pickDate: "", tmBusy: false };
const WL: [string, string][] = [["att", "출결"], ["book", "교재"], ["beh", "태도 점수"], ["act", "발표 점수"], ["hw", "과제"], ["test", "위클리테스트"], ["mock", EV]];
const AL: [string, string, string][] = [["drop", `${EV} 반 평균 대비 위치 하락`, "점 이상"], ["gap", `${EV} 반 평균보다 낮음`, "점 이상"], ["rep", "연속 횟수", "회"], ["days", "대응 기한(수업일부터)", "일"]];
const txt = (v: unknown) => (v == null || v === "" ? "" : String(v));
// 만점 칸: 쓰던 글을 저장될 때까지 보관(다른 칸 저장 응답 등으로 화면을 다시 그려도 쓰던 값이 지워져 저장이 빠지지 않게, shared/ui/drafts.ts)
const D = drafts();
type Done = { ok: () => void; drop: () => void };
/** 칸 그리기 묶음: 보관 글 → 보관 중(못 보낸) 값 → 서버 값 순서. change 때 save(보낼 글, 끝났을 때 보관 정리) */
function keep(k: string, server: unknown, save: (raw: string, done: Done) => void) {
  const saved = heldRaw(k) ?? txt(server);
  return {
    v: live(D.value(k, saved)), input: D.input(k), blur: D.blur(k, saved),
    change: (e: Event) => { const v = (e.target as HTMLInputElement).value; D.sending(k); save(v.trim(), { ok: () => D.saved(k, v), drop: () => D.drop(k) }); },
  };
}

// 만점·학기 모의고사는 학기마다 받는다. 과정을 바꾸면 학기도 바뀌므로, 받을 때 학기를 잡아 두고 늦게 온 앞 학기 응답은 버린다
//   (앞 학기 표가 새 과정 이름 아래 보이고, 그 표의 회차로 새 학기에 저장되지 않게 — #161 세 번째 확인 검수 M2)
async function loadMaxes(app: App): Promise<void> {
  const t = S.termId;
  R.term = t; R.maxes = null; R.maxErr = "";
  try {
    const rows = (await api<{ rows: MaxRow[] }>("mockMaxList", { term_id: t })).rows;
    if (R.term !== t) return;
    R.maxes = rows;
  } catch (e) { if (R.term !== t) return; R.maxErr = errMsg(e); }
  app.redraw();
}
// ── 리포트 기간(0044) ──────────────────────────────────────────────
interface Period { no: number; name: string; ids: number[]; rounds: number[]; ver: number }
interface PeriodData { ready: boolean; saved: boolean; periods: Period[]; rounds: { round: number; date: string; assessment_id: number; title: string }[];
  choices: { id: number; title: string; date: string | null; takers: number; has_cut: boolean }[] }
type Draft = { no: number; name: string; ids: number[] };
/** term = 받은 학기 · draft = 고치는 중인 기간(없으면 보기만) */
const PR = { term: 0, data: null as PeriodData | null, err: "", draft: null as Draft[] | null, busy: false };
async function loadPeriods(app: App): Promise<void> {
  const t = S.termId;
  PR.term = t; PR.data = null; PR.err = ""; PR.draft = null;
  try { const d = await api<PeriodData>("reportPeriods", { term_id: t }); if (PR.term === t) PR.data = d; }
  catch (e) { if (PR.term === t) PR.err = errMsg(e); }
  app.redraw();
}
async function savePeriods(app: App, list: Draft[], done: string): Promise<void> {
  const d = PR.data, t = PR.term;
  if (!d || PR.busy || t !== S.termId) return;
  PR.busy = true; app.redraw();
  try {
    const from = d.saved ? d.periods.map((p) => ({ no: p.no, ver: p.ver })) : [];
    const x = await api<PeriodData & { conflict?: boolean }>("reportPeriodSave", { term_id: t, from, periods: list.map((p) => ({ no: p.no, name: p.name.trim(), ids: p.ids })) });
    if (PR.term !== t) return;
    PR.data = x;
    if (x.conflict) { toast("다른 분이 먼저 리포트 기간을 바꿨습니다. 바뀐 기간을 불러왔습니다 — 확인한 뒤 다시 고쳐 주세요.", "bad"); PR.draft = null; return; }
    PR.draft = null; weeklyDirty.n++; toast(done, "ok");
  } catch (e) { toast(errMsg(e), "bad"); } finally { PR.busy = false; app.redraw(); }
}

/** 학기에 이은 모의고사와 이을 수 있는 모의고사 목록 */
async function loadTm(app: App): Promise<void> {
  const t = S.termId;
  R.tmTerm = t; R.tm = null; R.tmErr = "";
  try {
    const d = await api<{ rounds: TermMock[]; mocks: MockOpt[] }>("evalRounds", { term_id: t });
    if (R.tmTerm !== t) return;
    R.tm = { rounds: d.rounds, mocks: d.mocks, term: t };
  } catch (e) { if (R.tmTerm !== t) return; R.tmErr = errMsg(e); }
  app.redraw();
}
/** 잇기 · 석차 기준 바꾸기 · 풀기. 끝나면 다시 읽고 평가·리포트가 다시 계산하게 한다 */
async function tmDo(app: App, action: "termMockSave" | "termMockDelete", body: Record<string, unknown>, done: string): Promise<void> {
  const term = R.tm?.term;
  if (!term || R.tmBusy) return;
  R.tmBusy = true; app.redraw();
  try {
    await api(action, { term_id: term, ...body });
    weeklyDirty.n++;
    toast(done, "ok");
    R.pick = 0; R.pickDate = "";
  } catch (e) { toast(errMsg(e), "bad"); } finally { R.tmBusy = false; PR.term = 0; await loadTm(app); }
}

/** 회차별 만점 칸 하나(빈칸 = 지움) */
function saveMax(app: App, r: MaxRow, raw: string, done: Done): void {
  const term = R.term; // 이 줄을 받은 학기(서버도 회차·과목이 그 학기 것인지 본다)
  void cellSave({
    app, screen: "rules", key: `rules:max:${r.session_id}:${r.subject_id}`, label: `${dlabel(r.on_date)} ${r.subject} 만점`, raw, before: r.max_score,
    put: async (from) => {
      const x = await api<{ rows: MaxRow[]; conflict?: boolean; max_score: number | null }>("mockMaxSave", { term_id: term, session_id: r.session_id, subject_id: r.subject_id, max_score: raw, from });
      if (R.term === term) R.maxes = x.rows; // 그사이 학기를 바꿨으면 새 학기 표를 덮지 않음
      weeklyDirty.n++; // 성적 입력·대시보드가 만점을 다시 읽게
      return x.conflict ? { conflict: x.max_score } : { value: x.max_score };
    },
    show: txt, ok: done.ok, drop: done.drop,
    set: (v) => { const m = R.maxes?.find((y) => y.session_id === r.session_id && y.subject_id === r.subject_id); if (m) m.max_score = v == null || v === "" ? null : Number(v); },
  });
}
/** 과정의 기준을 받는다. 받기 전·못 받았을 때 앞 과정의 고치는 칸(form)이 남아 새 과정으로 저장되지 않게 둘 다 비운다(#161 두 번째 확인 검수 중간 1).
 *  늦게 온 앞 과정 응답은 버린다 */
async function loadRules(app: App): Promise<void> {
  const c = S.courseId;
  R.course = c; R.rules = null; R.form = null; R.rulesErr = "";
  try {
    const r = (await api<{ rules: Rules }>("rulesGet", { course_id: c })).rules;
    if (R.course !== c) return;
    R.rules = r; R.form = structuredClone(r);
  } catch (e) { if (R.course === c) R.rulesErr = errMsg(e); }
  app.redraw();
}
/** 평가·경보 기준 묶음 저장. from = 화면을 연 때의 기준. 그사이 다른 분이 바꿨으면(409 conflict) 저절로 다시 보내지 않고 묻는다:
 *  바뀐 기준 불러오기(내가 고친 값은 버림) / 취소 = 내 값 남기기(다시 [저장]을 누르면 내 값으로 바뀜) */
async function saveRules(app: App): Promise<void> {
  // 받은 과정의 기준이 있을 때만(받는 중·실패 중에는 단추도 눌리지 않음). 과정 번호는 받은 과정(R.course)으로 보낸다
  const f = R.form, from = R.rules, c = R.course;
  if (!f || !from || c !== S.courseId || R.saving) return;
  // 409 뒤 다시 받기·묻기 동안에도 [저장]을 다시 누르지 못하게(UX 3차 점검 3)
  R.saving = true; app.redraw();
  try {
    const got = (await saveOnce(app, "rules", () => api<{ rules: Rules }>("rulesSave", { course_id: c, ...f, from }))).rules;
    if (R.course !== c) return; // 그사이 과정을 바꿨으면 새 과정 화면을 건드리지 않음
    R.rules = got;
    R.form = structuredClone(R.rules);
    toast("저장했습니다.", "ok");
  } catch (e) {
    if (!isCode(e, "conflict")) { toast(errMsg(e), "bad"); return; }
    const now = (await api<{ rules: Rules }>("rulesGet", { course_id: c }).catch(() => null))?.rules;
    if (!now) { toast(errMsg(e), "bad"); return; }
    if (R.course !== c) return;
    R.rules = now;
    const fresh = await ask("다른 분이 먼저 바꿨습니다",
      `화면을 연 뒤에 ${personName(now.updated_by, now.updated_by_name, app.me.user)} 님이 평가·경보 기준을 바꿨습니다(${ymdhm(now.updated_at ?? "")}). 바뀐 기준을 불러올까요? [취소]를 누르면 내가 고친 값이 화면에 그대로 남고, 확인한 뒤 다시 [저장]을 누르면 내 값으로 바뀝니다.`,
      "바뀐 기준 불러오기");
    if (R.course !== c) return; // 창이 떠 있는 동안 과정을 바꿨으면 새 과정 화면을 건드리지 않음(L1)
    // 바뀐 기준으로 맞췄으면 내 저장이 없으므로 머리의 '저장 안 됨'도 지운다(4-A 검수 낮음 2)
    if (fresh) { R.form = structuredClone(now); clearSaveState("rules"); }
  } finally { R.saving = false; app.redraw(); }
}

export function rulesMain(app: App): TemplateResult {
  if (R.course !== S.courseId) void loadRules(app);
  if (R.term !== S.termId) void loadMaxes(app);
  if (R.tmTerm !== S.termId) void loadTm(app);
  if (PR.term !== S.termId) void loadPeriods(app);
  const f = R.rules ? R.form : null; // 화면은 받은 기준(R.rules)으로 가른다 — 받는 중·실패 중에는 고치는 칸·[저장]을 그리지 않음
  const ad = can(app, "scores_weekly", "admin");
  const top = (extra?: Partial<Parameters<typeof head>[0]>) => head({ cond: classCond(app), title: "실전특강 설정", tabs: innerTabs(app, "settings"), tab: "rules", save: saveView(app, "rules"), ...extra });
  if (!f) return R.rulesErr ? html`${top()}<div class="content">${failHere(R.rulesErr, () => { R.course = 0; R.rulesErr = ""; app.redraw(); })}</div>` : html`${top()}<div class="loading">불러오는 중…</div>`;
  const n = (o: Record<string, number>, k: string, max: number, step = "1") => html`<input class="sel" style="width:80px" type="number" min="0" max=${String(max)} step=${step}
    .value=${live(String(o[k] ?? 0))} ?disabled=${!ad} @input=${(e: Event) => { o[k] = Number((e.target as HTMLInputElement).value); app.redraw(); }}>`;
  const sum = Math.round(Object.values(f.weights).reduce((a, b) => a + (Number(b) || 0), 0) * 1000) / 1000;
  // 합 100 이 아니면 저장하지 못한다(서버 rulesSave 와 같은 규칙 — 기록표는 비율을 곱해 더한다). 이미 저장된 비율 그대로면 다른 기준은 저장됨
  const kept = !!R.rules && WL.every(([k]) => Number(R.rules!.weights[k]) === Number(f.weights[k]));
  const sumBad = sum !== 100 && !kept;
  return html`${top({ chips: html`<span class="chip">${S.meta?.courses.find((c) => c.id === S.courseId)?.name ?? ""}</span>`,
    primary: ad ? html`${sumBad ? html`<span class="note bad" id="rules-sum-why">항목 가중치 합이 100 이어야 저장됩니다(지금 ${sum})</span>` : nothing}<button class="btn pri" ?disabled=${R.saving || sumBad}
      aria-describedby=${sumBad ? "rules-sum-why" : nothing} @click=${() => void saveRules(app)}>저장</button>` : undefined,
    actions: html`${ad ? html`<button class="btn" @click=${() => { if (R.rules) R.form = structuredClone(R.rules); app.redraw(); }}>고친 것 취소</button>` : nothing}${classLogButton(app, "rules", async () => { await loadRules(app); await loadMaxes(app); await loadTm(app); await loadPeriods(app); })}` })}
  <div class="content"><div class="rules">
    <div class="card"><div class="ch"><b>항목 가중치</b><span class=${sum === 100 ? "note" : "note bad"}>합 ${sum}${sum === 100 ? "" : " — 100 이어야 함"}</span></div><div class="cb rl">
      ${WL.map(([k, l]) => html`<label>${l}${n(f.weights, k, 100)}</label>`)}</div></div>
    <div class="card"><div class="ch"><b>최종 점수 비율</b><span class="note">${EV} 종합(200점)도 같은 비율</span></div><div class="cb rl">
      ${["수학", "과학"].map((k) => html`<label>${k}${n(f.cat_weights, k, 100)}</label>`)}</div></div>
    <div class="card"><div class="ch"><b>과제 등급 → 점수</b></div><div class="cb rl">${["A", "B", "C", "D"].map((k) => html`<label>${k}${n(f.hw_scale, k, 100)}</label>`)}</div></div>
    <div class="card"><div class="ch"><b>노트 미흡 감점</b></div><div class="cb rl"><label>1회당${n(f as unknown as Record<string, number>, "note_penalty", 20, "0.5")}점</label></div></div>
    ${modeCard(app, f, ad)}
    <div class="card"><div class="ch"><b>경보 기준</b></div><div class="cb rl">${AL.map(([k, l, u]) => html`<label>${l}${n(f.alert, k, 100)}${u}</label>`)}</div></div>
    <div class="card"><div class="ch"><b>${EV} 과목별 기본 만점</b><span class="note">회차 만점을 안 정하면 이 값</span></div><div class="cb rl">
      ${subjects().filter((s) => s.active).map((s) => html`<label>${s.name}<input class="sel" style="width:80px" type="number" min="1" max="1000" step="0.5"
        .value=${live(String(f.mock_default[String(s.id)] ?? ""))} ?disabled=${!ad} placeholder="없음" aria-label=${`${s.name} 기본 만점`}
        @input=${(e: Event) => { f.mock_default[String(s.id)] = (e.target as HTMLInputElement).value; }}></label>`)}</div></div>
  </div>
  <div class="note" style="margin-top:10px;line-height:1.7">위 기준은 고친 뒤 [저장]을 눌러야 한 번에 적용됩니다. 아래 회차별 만점은 칸을 벗어나면 그 칸만 바로 저장되고, 학기 모의고사는 단추를 누르면 바로 바뀝니다.<br>
    평가 점수(100점) = 항목 점수 × 가중치(합 100) 를 더함, 빈 항목은 0점 − 노트 미흡 횟수 × 감점.
    최종 = 수학 평균 × 수학 비율 + 과학 평균 × 과학 비율 (기본 60 : 40). ${EV} 종합 = 같은 비율 × 2 (기본 수학×1.2 + 과학×0.8, 200점, 그 회차에 본 과목만).<br>
    출결 100 − 결석×5 − 지각×2 · 교재 100 − 미지참×5 · 태도 100 − 지적×3 · 발표 횟수×5(100까지) · 과제 등급 점수 평균 · 위클리 평균 · ${EV} (원점수÷만점×100) 평균.<br>
    경보: ${EV} 위치 하락·반 평균보다 낮음(100점 환산) · 테스트 연속 하락 · 과제 C·D 연속 · 노트 미흡 연속 · 최근 3회 중 결석·지각이 ‘연속 횟수’ 이상.<br>
    이 기준은 평가(반 명단 · 관리 대상)·학생 리포트가 씁니다.${R.rules?.updated_at ? ` 마지막 저장 ${ymdhm(R.rules.updated_at)} · ${personName(R.rules.updated_by, R.rules.updated_by_name, app.me.user)}` : " 아직 저장한 적 없음(기본값)."}
    ${ad ? "" : " (보기 전용 — 평가 관리 권한이 없습니다.)"}</div>
  ${mockMaxCard(app, ad)}
  ${termMockCard(app, ad)}
  ${periodCard(app, ad)}</div>`;
}

/** 실전특강 평가 회차 × 과목 만점. 칸을 벗어나면 그 칸만 저장(관리 권한). */
function mockMaxCard(app: App, ad: boolean): TemplateResult {
  const rows = R.maxes;
  const k = (r: MaxRow) => `rules:max:${r.session_id}:${r.subject_id}`;
  return html`<div class="card" style="margin-top:12px"><div class="ch"><b>${EV} 회차별 만점</b>
    <span class="note">${S.meta?.terms.find((t) => t.id === S.termId)?.name ?? ""} · 시간표 › 날짜별 회차에서 ‘${EV} 회차’로 표시한 수업만 나옵니다</span></div>
    <div class="cb">${R.maxErr ? failHere(R.maxErr, () => { R.term = 0; R.maxErr = ""; app.redraw(); }) : !rows ? html`<div class="loading">불러오는 중…</div>` : rows.length ? inputGrid({
      label: `${EV} 회차별 만점 표`, style: "width:auto",
      head: html`<tr><th>주차</th><th>날짜</th><th>과목</th><th>만점</th></tr>`,
      body: html`${rows.map((r, i) => { const d = keep(k(r), r.max_score, (raw, done) => saveMax(app, r, raw, done)); return html`<tr><td>${r.week_label}</td><td>${nw(dlabel(r.on_date))} ${r.start_t}</td><td>${r.subject}</td>
        <td class="inp ${sendingCell(k(r)) ? "saving" : ""}" style="width:90px"><input type="number" min="1" max="1000" step="0.5" .value=${d.v} @input=${d.input} @blur=${d.blur} ?disabled=${!ad}
          placeholder=${r.default_max == null ? "미정" : `기본 ${r.default_max}`} aria-label=${`${r.on_date} ${r.subject} 만점`} data-gr=${i} data-gc=${0}
          @keydown=${(e: KeyboardEvent) => gridMove(e, i, 0)} @change=${d.change}></td></tr>`; })}`,
    }) : html`<div class="empty">이 학기에는 ${EV} 회차가 없습니다.</div>`}
    <div class="note" style="margin-top:8px">빈 칸이면 위의 과목별 기본 만점을 씁니다. 둘 다 없으면 그 회차 ${EV} 점수는 평가에서 빠집니다. 선생님 입력표에는 만점이 보이기만 합니다.
      ${wsName(app)} 모의고사 만점은 여기가 아니라 모의고사 › 모의고사 설정(문항 배점)에서 정합니다.</div></div></div>`;
}

/** 셈 방식(짜임 글 4-8): 과정마다 고른다. 기본값은 지금 셈. 위 [저장]으로 다른 기준과 한 번에 적용 */
function modeCard(app: App, f: Rules, ad: boolean): TemplateResult {
  const sel = (k: "mock_mode" | "act_mode" | "test_mode", label: string, opts: [string, string][]) => html`<label>${label}<select class="sel" ?disabled=${!ad} aria-label=${label}
    @change=${(e: Event) => { f[k] = (e.target as HTMLSelectElement).value; app.redraw(); }}>${opts.map(([v, l]) => html`<option value=${v} ?selected=${f[k] === v}>${l}</option>`)}</select></label>`;
  return html`<div class="card"><div class="ch"><b>셈 방식</b><span class="note">과정마다 · 기본은 지금 셈</span></div><div class="cb rl">
    ${sel("mock_mode", `${EV} 몫`, [["avg", "회 환산 평균(모든 과목 같은 값)"], ["subject", "과목마다(그 과목 원점수 ÷ 만점)"]])}
    ${sel("act_mode", "발표 점수", [["grade", "등급 평균"], ["count", "발표 1회 +5점(100까지)"]])}
    ${sel("test_mode", "테스트", [["review", "복습 테스트 차수"], ["week", "수업마다 테스트 칸(빈칸 뺌)"]])}
    ${f.test_mode === "review" ? html`<label>복습 차수<input class="sel" style="width:80px" type="number" min="1" max="20" step="1" .value=${live(String(f.review_n ?? 2))} ?disabled=${!ad}
      @input=${(e: Event) => { f.review_n = Number((e.target as HTMLInputElement).value); app.redraw(); }}>회</label>` : nothing}</div></div>`;
}

/** 학기 모의고사: 이 학기의 ${EV} 회차 = 모의고사 시험을 잇는다(관리 권한). 점수·커트라인은 모의고사에서 넣고 여기서는 잇기·풀기·석차 기준만 */
function termMockCard(app: App, ad: boolean): TemplateResult {
  const d = R.tm;
  const linked = new Set((d?.rounds ?? []).map((r) => r.assessment_id));
  const opts = (d?.mocks ?? []).filter((m) => !linked.has(m.id));
  const pick = opts.find((m) => m.id === R.pick);
  const needDate = !!pick && !pick.date;
  const mlabel = (y: number, r: number, t: string) => `${y}학년도 ${r}회 · ${t}`;
  const body = (): TemplateResult => {
    if (R.tmErr) return failHere(R.tmErr, () => { R.tmTerm = 0; R.tmErr = ""; app.redraw(); });
    if (!d) return html`<div class="loading">불러오는 중…</div>`;
    return html`${d.rounds.length ? html`<div class="tbox" style="overflow:auto"><table class="t" aria-label="학기 모의고사 표"><thead><tr><th class="num">회차</th><th>모의고사</th><th>시험 날</th><th>석차 기준</th><th>점수</th>${ad ? html`<th></th>` : nothing}</tr></thead>
      <tbody>${d.rounds.map((r) => html`<tr><td class="num">${r.no}회</td>
        <td><a href=${href(app.ws, "mock", String(r.assessment_id), "total")} title="모의고사 종합성적으로 갑니다">${mlabel(r.school_year, r.mock_round, r.name)}</a></td>
        <td>${r.on_date ? nw(dlabel(r.on_date)) : html`<span class="note">날짜 없음</span>`}${r.mock_date || !r.on_date ? nothing : html` <span class="note">(학기 칸 날짜)</span>`}</td>
        <td>${ad ? html`<select class="sel" style="min-width:120px;text-align:center;text-align-last:center" aria-label=${`${r.no}회 석차 기준`} ?disabled=${R.tmBusy}
          @change=${(e: Event) => void tmDo(app, "termMockSave", { id: r.id, ver: r.ver, assessment_id: r.assessment_id, on_date: r.own_date ?? "", rank_basis: (e.target as HTMLSelectElement).value }, "석차 기준을 바꿨습니다.")}>
          <option value="course" ?selected=${r.rank_basis === "course"}>특강 수강생</option><option value="all" ?selected=${r.rank_basis === "all"}>응시자 전체</option></select>`
          : r.rank_basis === "all" ? "응시자 전체" : "특강 수강생"}</td>
        <td>${r.has ? "있음" : html`<span class="note">아직 없음</span>`}</td>
        ${ad ? html`<td><button class="btn sm" ?disabled=${R.tmBusy} @click=${async () => {
          if (!await ask("학기에서 풀까요?", `${r.no}회(${r.name})를 이 학기에서 풉니다. 모의고사 점수는 그대로 남고, 이 학기 평가·리포트에서만 빠집니다.`, "풀기")) return;
          await tmDo(app, "termMockDelete", { id: r.id, ver: r.ver }, "학기에서 풀었습니다.");
        }}>풀기</button></td>` : nothing}</tr>`)}</tbody></table></div>`
      : html`<div class="empty">이 학기에 이은 모의고사가 없습니다.${ad ? " 아래에서 모의고사를 골라 이으세요." : ""}</div>`}
    ${ad ? html`<div class="rl" style="margin-top:var(--sp-3)">
      <label><span style="white-space:nowrap">이을 모의고사</span><select class="sel" aria-label="이을 모의고사" ?disabled=${R.tmBusy} @change=${(e: Event) => { R.pick = Number((e.target as HTMLSelectElement).value); app.redraw(); }}>
        <option value="0" ?selected=${!pick}>고르세요</option>${opts.map((m) => html`<option value=${String(m.id)} ?selected=${m.id === R.pick}>${mlabel(m.school_year, m.round, m.title)}${m.date ? ` (${dlabel(m.date)})` : " (날짜 없음)"} · 응시 ${m.takers}명</option>`)}</select></label>
      ${needDate ? html`<label>시험 날<input class="sel" type="date" aria-label="시험 날" .value=${live(R.pickDate)} @input=${(e: Event) => { R.pickDate = (e.target as HTMLInputElement).value; app.redraw(); }}></label>` : nothing}
      <button class="btn" ?disabled=${!pick || R.tmBusy || (needDate && !R.pickDate)}
        @click=${() => void tmDo(app, "termMockSave", { assessment_id: R.pick, on_date: needDate ? R.pickDate : "" }, "학기에 이었습니다.")}>학기에 잇기</button></div>` : nothing}`;
  };
  return html`<div class="card" style="margin-top:12px"><div class="ch"><b>학기 모의고사</b>
    <span class="note">${S.meta?.terms.find((t) => t.id === S.termId)?.name ?? ""} · ${ad ? "잇기·풀기는 바로 바뀜" : "보기 전용(관리 권한이 바꿈)"}</span></div>
    <div class="cb">${body()}
    <div class="note" style="margin-top:8px">실전특강의 시험은 모의고사입니다. 점수·만점·커트라인은 <a href=${href(app.ws, "mock")}>모의고사</a>에서 넣고, 여기서는 이 학기에 어느 시험을 셀지만 정합니다.
      회차 번호는 이은 차례(1회, 2회…)이고 평가·학생 리포트 차수·지원 가능 판단이 씁니다. 시험 날은 학생의 그날 반을 찾는 데 씁니다(모의고사에 날짜가 없으면 여기서 넣은 날).
      석차 기준 ‘응시자 전체’는 특강 밖 응시자까지 넣어 석차를 냅니다.</div></div></div>`;
}

/** 리포트 기간(0044): 기간마다 이름과 묶을 모의고사. 저장본이 없으면 학기 모의고사를 3회씩 나눈 기간(흐린 글)을 쓰고, [고치기]로 고치기 시작한다(카드 단추는 보통 모양 — 주된 단추는 화면 위 [저장] 하나).
 *  11월 진단 = 새학기 전 11월 모의고사(학기에 잇지 않은 모의고사에서 고름 — 학기 평가에는 들어가지 않고 학생 리포트 '11월 진단'에만). 저장은 [리포트 기간 저장]으로 한 번에(관리 권한) */
function periodCard(app: App, ad: boolean): TemplateResult {
  const d = PR.data;
  const termName = S.meta?.terms.find((t) => t.id === S.termId)?.name ?? "";
  const wrap = (inner: TemplateResult, note: string) => html`<div class="card" style="margin-top:12px" data-card="report-periods"><div class="ch"><b>리포트 기간</b><span class="note">${note}</span></div><div class="cb">${inner}
    <div class="note" style="margin-top:8px">학생 리포트는 기간마다 한 장입니다. 저장한 기간이 없으면 학기 모의고사를 이은 차례대로 3회씩 묶습니다(1~3회 = 1차).
      11월 진단은 새학기 전 11월 모의고사로 내는 리포트이고, 학기 평가 · 관리 대상에는 넣지 않습니다. 손으로 고친 총평은 기간을 바꿔도 그대로 남습니다.</div></div></div>`;
  if (PR.err) return wrap(failHere(PR.err, () => { PR.term = 0; PR.err = ""; app.redraw(); }), termName);
  if (!d) return wrap(html`<div class="loading">불러오는 중…</div>`, termName);
  if (!d.ready) return wrap(html`<div class="empty">리포트 기간을 저장할 곳이 아직 준비되지 않았습니다. 지금은 3회씩 묶습니다.</div>`, termName);
  const rl = (rs: number[]) => { const s = [...rs].sort((a, b) => a - b); return !s.length ? "-" : s.length > 1 && s.every((v, i) => !i || v === s[i - 1] + 1) ? `${s[0]}~${s[s.length - 1]}회` : `${s.join("·")}회`; };
  const novName = (id: number) => { const c = d.choices.find((x) => x.id === id); return c ? `${c.title}${c.date ? ` (${mdw(c.date)})` : ""}` : `시험 ${id}(지금 고를 수 없음)`; };
  const view = (p: Period) => p.no === 0 ? p.ids.map(novName).join(" · ") || "-" : rl(p.rounds);
  const order = (a: { no: number }, b: { no: number }) => a.no - b.no;
  // 기간 한 줄(표가 아니라 줄 — 좁은 폭에서도 고른 시험 글이 줄바꿈되어 다 보이게): 이름 칸 · 내용
  const line = (no: number, name: TemplateResult | string, inner: TemplateResult | string) => html`<div data-no=${String(no)} style="display:flex;flex-wrap:wrap;gap:var(--sp-2) var(--sp-4);align-items:center;padding:var(--sp-3) 0;border-bottom:1px solid var(--line)">
    <div style="flex:none;min-width:120px;font-weight:700">${name}</div><div style="flex:1 1 280px;min-width:0">${inner}</div></div>`;
  if (!PR.draft) {
    const list = [...d.periods].sort(order);
    return wrap(html`${list.length ? html`<div role="list" aria-label="리포트 기간">${list.map((p) => html`<div role="listitem">${line(p.no, d.saved ? p.name : html`<span class="note">${p.name}</span>`,
        d.saved ? view(p) : html`<span class="note">${view(p)} (3회씩 자동)</span>`)}</div>`)}</div>`
      : html`<div class="empty">아직 리포트 기간이 없습니다. 학기 모의고사가 3회 이상이면 3회씩 자동으로 묶습니다.</div>`}
      ${ad ? html`<div class="rl" style="margin-top:var(--sp-3)"><button class="btn" ?disabled=${PR.busy}
        @click=${() => { PR.draft = d.periods.map((p) => ({ no: p.no, name: p.name, ids: [...p.ids] })); app.redraw(); }}>고치기</button>
        ${d.saved ? html`<button class="btn" ?disabled=${PR.busy} @click=${async () => {
          if (!await ask("3회씩으로 되돌릴까요?", "저장한 리포트 기간을 모두 지우고 3회씩 자동으로 묶습니다. 11월 진단도 빠집니다. 손으로 고친 총평 · 실행 계획은 남습니다.", "되돌리기")) return;
          await savePeriods(app, [], "3회씩으로 되돌렸습니다.");
        }}>3회씩으로 되돌리기</button>` : nothing}</div>` : nothing}`,
      `${termName} · ${d.saved ? "저장한 기간" : "저장한 기간 없음 — 3회씩 자동"}${ad ? "" : " · 보기 전용(관리 권한이 바꿈)"}`);
  }
  const dr = PR.draft;
  const used = (id: number, me: Draft) => dr.some((p) => p !== me && p.ids.includes(id));
  const toggle = (p: Draft, id: number, on: boolean) => { p.ids = on ? [...p.ids, id] : p.ids.filter((x) => x !== id); app.redraw(); };
  const nextNo = () => { for (let n = 1; n <= 9; n++) if (!dr.some((p) => p.no === n)) return n; return 0; };
  const box = (p: Draft, id: number, label: string) => html`<label class="nw" style="display:inline-flex;gap:4px;align-items:center;margin:2px 14px 2px 0">
    <input type="checkbox" .checked=${live(p.ids.includes(id))} ?disabled=${PR.busy || (used(id, p) && !p.ids.includes(id))} aria-label=${`${p.name || "이름 없는 기간"} ${label}`}
      @change=${(e: Event) => toggle(p, id, (e.target as HTMLInputElement).checked)}>${label}</label>`;
  const bad = dr.find((p) => !p.name.trim()) ? "기간 이름을 넣어 주세요." : dr.find((p) => !p.ids.length) ? "기간마다 모의고사를 하나 이상 고르세요." : "";
  const rows = [...dr].sort(order);
  return wrap(html`<div role="list" aria-label="리포트 기간 고치기">${rows.map((p) => html`<div role="listitem">${line(p.no, html`<span style="display:inline-flex;gap:var(--sp-2);align-items:center">
      <input class="sel" style="width:150px" maxlength="30" aria-label=${`${p.no === 0 ? "11월 진단" : `${p.no}번째 기간`} 이름`} .value=${live(p.name)}
        @input=${(e: Event) => { p.name = (e.target as HTMLInputElement).value; app.redraw(); }}>
      <button class="btn sm" ?disabled=${PR.busy} aria-label=${`${p.name || "기간"} 빼기`} @click=${() => { PR.draft = dr.filter((x) => x !== p); app.redraw(); }}>빼기</button></span>`,
      html`${p.no === 0
        ? (d.choices.length ? d.choices.map((c) => box(p, c.id, `${c.title}${c.date ? ` (${mdw(c.date)})` : " (날짜 없음)"} · 응시 ${c.takers}명${c.has_cut ? "" : " · 커트라인 없음"}`))
          : html`<span class="note">학기에 잇지 않은 모의고사가 없습니다.</span>`)
        : d.rounds.map((r) => box(p, r.assessment_id, `${r.round}회 · ${r.date ? mdw(r.date) : "날짜 없음"}`))}`)}</div>`)}</div>
    <div class="rl" style="margin-top:var(--sp-3)">
      <button class="btn" ?disabled=${PR.busy || !nextNo()} @click=${() => { const n = nextNo(); dr.push({ no: n, name: `${n}차`, ids: [] }); app.redraw(); }}>기간 더하기</button>
      ${dr.some((p) => p.no === 0) ? nothing : html`<button class="btn" ?disabled=${PR.busy} @click=${() => { dr.push({ no: 0, name: "11월 진단", ids: [] }); app.redraw(); }}>11월 진단 더하기</button>`}
      <span style="flex:1"></span>
      ${bad ? html`<span class="note bad" id="rp-why">${bad}</span>` : nothing}
      <button class="btn" ?disabled=${PR.busy} @click=${() => { PR.draft = null; app.redraw(); }}>고친 것 취소</button>
      <button class="btn" ?disabled=${PR.busy || !!bad} aria-describedby=${bad ? "rp-why" : nothing} @click=${() => void savePeriods(app, dr, "리포트 기간을 저장했습니다.")}>리포트 기간 저장</button></div>`,
    `${termName} · 고치는 중 — [리포트 기간 저장]을 눌러야 바뀝니다`);
}
