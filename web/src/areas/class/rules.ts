// 실전특강 설정 › 평가·경보 기준: 가중치·과제 환산·노트 감점·경보 기준·실전특강 평가 기본 만점(과정별, 한 번에 적용 — rulesSave + from),
// 평가 회차×과목 만점(학기별, 칸 저장 — mockMaxSave + from), 회차별 커트라인(학기별, 칸 저장 — cutSave + from). 칸 이름 mock = 실전특강 평가(문서 61).
// 커트라인 입력은 관리 권한 설정이라 평가 대시보드 맨 위에서 이곳으로 옮겼다(4회차 결정). 칸 저장은 공용 칸 저장 줄(log.ts cellSave · 충돌 창 · 저장 표시).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { gridMove, inputGrid } from "../../shared/ui/grid";
import { drafts } from "../../shared/ui/drafts";
import { ask, errMsg, mdw, nw, personName, toast, ymdhm } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import type { App } from "../../shell/app";
import { can, wsName } from "../../shell/app";
import { head } from "../../shell/layout";
import { classes, dlabel, S, subjects } from "./state";
import { classCond } from "./cond";
import { EV } from "../../shared/core/class_words";
import { innerTabs } from "./inner";
import type { EvResp } from "./evaltext";
import { weeklyDirty } from "./week_state";
import { cellSave, classLogButton, clearSaveState, heldRaw, isCode, saveOnce, saveView, sendingCell } from "./log";

interface Rules { weights: Record<string, number>; hw_scale: Record<string, number>; note_penalty: number; alert: Record<string, number>; mock_default: Record<string, number | string>; cat_weights: Record<string, number>; updated_at: string | null; updated_by: string; updated_by_name?: string }
interface MaxRow { session_id: number; on_date: string; start_t: string; week_label: string; subject_id: number; subject: string; category: string; max_score: number | null; default_max: number | null }
/** term = 이 표를 받은 학기(칸 저장은 이 학기로 보낸다) */
type CutData = Pick<EvResp, "rounds" | "groups" | "cut"> & { term: number };
// rulesErr·maxErr = 읽기 실패(알림만 두면 본문이 '불러오는 중…'에 남거나 '회차가 없습니다'로 보인다 — 그 자리에 까닭 + [다시 시도], #161)
const R = { course: 0, term: 0, cutTerm: 0, rules: null as Rules | null, form: null as Rules | null, maxes: null as MaxRow[] | null, cut: null as CutData | null, cutErr: "", rulesErr: "", maxErr: "", saving: false };
const WL: [string, string][] = [["att", "출결"], ["book", "교재"], ["beh", "태도 점수"], ["act", "발표 점수"], ["hw", "과제"], ["test", "위클리테스트"], ["mock", EV]];
const AL: [string, string, string][] = [["drop", `${EV} 반 평균 대비 위치 하락`, "점 이상"], ["gap", `${EV} 반 평균보다 낮음`, "점 이상"], ["rep", "연속 횟수", "회"], ["days", "대응 기한(수업일부터)", "일"]];
const txt = (v: unknown) => (v == null || v === "" ? "" : String(v));
// 만점·커트라인 칸: 쓰던 글을 저장될 때까지 보관(다른 칸 저장 응답 등으로 화면을 다시 그려도 쓰던 값이 지워져 저장이 빠지지 않게, shared/ui/drafts.ts)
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

// 만점·커트라인은 학기마다 받는다. 과정을 바꾸면 학기도 바뀌므로, 받을 때 학기를 잡아 두고 늦게 온 앞 학기 응답은 버린다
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
/** 회차별 커트라인: 학기마다 하나(반과 상관없음). 따로 읽는 동작이 없어 평가 대시보드 계산(evalClass)을 첫 반으로 불러 회차·그룹·값만 쓴다 */
async function loadCut(app: App): Promise<void> {
  const t = S.termId;
  R.cutTerm = t; R.cut = null; R.cutErr = "";
  const k = classes()[0];
  // 반이 없으면 읽은 것으로 치지 않는다: 같은 학기에 반을 넣고 돌아오면 다시 읽는다(4-A 검수 낮음 1 — '불러오는 중…'에 멈춤)
  if (!k) R.cutTerm = 0;
  else {
    try {
      const d = await api<EvResp>("evalClass", { term_id: t, class_id: k.id });
      if (R.cutTerm !== t) return;
      R.cut = { rounds: d.rounds, groups: d.groups, cut: d.cut, term: t };
    } catch (e) { if (R.cutTerm !== t) return; R.cutErr = errMsg(e); }
  }
  app.redraw();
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
/** 커트라인 칸 하나(빈칸 = 비움, 0~200). 학기 번호는 이 표를 받은 학기, week_from = 그 회차 주의 첫 날(서버가 그 학기의 그 회차인지 본다 — M2) */
function saveCut(app: App, round: number, grp: number, g: string, raw: string, done: Done): void {
  const cut = R.cut!, term = cut.term;
  const wf = cut.rounds.find((w) => w.round === round)?.date ?? ""; // 서버는 회차 번호로만 본다(시험 회차 표)
  void cellSave({
    app, screen: "rules", key: `rules:cut:${term}:${round}:${grp}`, label: `${round}회차 ${g} 커트라인`, raw, before: cut.cut[round]?.[grp] ?? null,
    put: async (from) => {
      const x = await api<{ cut: EvResp["cut"]; conflict?: boolean; value: number | null }>("cutSave", { term_id: term, round, grp, week_from: wf, value: raw, from });
      cut.cut = x.cut;
      weeklyDirty.n++; // 평가 대시보드·리포트의 지원 가능 판단을 다시 계산
      return x.conflict ? { conflict: x.value } : { value: x.value };
    },
    show: txt, ok: done.ok, drop: done.drop,
    set: (v) => { cut.cut[round] = { ...(cut.cut[round] ?? {}), [grp]: v == null || v === "" ? null : Number(v) }; },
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
  if (R.cutTerm !== S.termId && classes().length) void loadCut(app); // 반이 없으면 읽을 것이 없다(반을 넣으면 그때 읽음)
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
    actions: html`${ad ? html`<button class="btn" @click=${() => { if (R.rules) R.form = structuredClone(R.rules); app.redraw(); }}>고친 것 취소</button>` : nothing}${classLogButton(app, "rules", async () => { await loadRules(app); await loadMaxes(app); await loadCut(app); })}` })}
  <div class="content"><div class="rules">
    <div class="card"><div class="ch"><b>항목 가중치</b><span class=${sum === 100 ? "note" : "note bad"}>합 ${sum}${sum === 100 ? "" : " — 100 이어야 함"}</span></div><div class="cb rl">
      ${WL.map(([k, l]) => html`<label>${l}${n(f.weights, k, 100)}</label>`)}</div></div>
    <div class="card"><div class="ch"><b>최종 점수 비율</b><span class="note">${EV} 종합(200점)도 같은 비율</span></div><div class="cb rl">
      ${["수학", "과학"].map((k) => html`<label>${k}${n(f.cat_weights, k, 100)}</label>`)}</div></div>
    <div class="card"><div class="ch"><b>과제 등급 → 점수</b></div><div class="cb rl">${["A", "B", "C", "D"].map((k) => html`<label>${k}${n(f.hw_scale, k, 100)}</label>`)}</div></div>
    <div class="card"><div class="ch"><b>노트 미흡 감점</b></div><div class="cb rl"><label>1회당${n(f as unknown as Record<string, number>, "note_penalty", 20, "0.5")}점</label></div></div>
    <div class="card"><div class="ch"><b>경보 기준</b></div><div class="cb rl">${AL.map(([k, l, u]) => html`<label>${l}${n(f.alert, k, 100)}${u}</label>`)}</div></div>
    <div class="card"><div class="ch"><b>${EV} 과목별 기본 만점</b><span class="note">회차 만점을 안 정하면 이 값</span></div><div class="cb rl">
      ${subjects().filter((s) => s.active).map((s) => html`<label>${s.name}<input class="sel" style="width:80px" type="number" min="1" max="1000" step="0.5"
        .value=${live(String(f.mock_default[String(s.id)] ?? ""))} ?disabled=${!ad} placeholder="없음" aria-label=${`${s.name} 기본 만점`}
        @input=${(e: Event) => { f.mock_default[String(s.id)] = (e.target as HTMLInputElement).value; }}></label>`)}</div></div>
  </div>
  <div class="note" style="margin-top:10px;line-height:1.7">위 기준은 고친 뒤 [저장]을 눌러야 한 번에 적용됩니다. 아래 회차별 만점·커트라인은 칸을 벗어나면 그 칸만 바로 저장됩니다.<br>
    평가 점수(100점) = 항목 점수 × 가중치(합 100) 를 더함, 빈 항목은 0점 − 노트 미흡 횟수 × 감점.
    최종 = 수학 평균 × 수학 비율 + 과학 평균 × 과학 비율 (기본 60 : 40). ${EV} 종합 = 같은 비율 × 2 (기본 수학×1.2 + 과학×0.8, 200점, 그 회차에 본 과목만).<br>
    출결 100 − 결석×5 − 지각×2 · 교재 100 − 미지참×5 · 태도 100 − 지적×3 · 발표 횟수×5(100까지) · 과제 등급 점수 평균 · 위클리 평균 · ${EV} (원점수÷만점×100) 평균.<br>
    경보: ${EV} 위치 하락·반 평균보다 낮음(100점 환산) · 테스트 연속 하락 · 과제 C·D 연속 · 노트 미흡 연속 · 최근 3회 중 결석·지각이 ‘연속 횟수’ 이상.<br>
    이 기준은 평가 대시보드·학생 리포트·집중관리·과목 경보가 씁니다.${R.rules?.updated_at ? ` 마지막 저장 ${ymdhm(R.rules.updated_at)} · ${personName(R.rules.updated_by, R.rules.updated_by_name, app.me.user)}` : " 아직 저장한 적 없음(기본값)."}
    ${ad ? "" : " (보기 전용 — 평가 관리 권한이 없습니다.)"}</div>
  ${mockMaxCard(app, ad)}
  ${cutCard(app, ad)}</div>`;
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

/** 회차별 실전특강 평가 커트라인(합격 안전선, 200점 만점). 줄 = 커트라인 그룹, 열 = 평가 회차(1회, 2회…). 칸을 벗어나면 그 칸만 저장(관리 권한) */
function cutCard(app: App, ad: boolean): TemplateResult {
  const d = R.cut;
  const rounds = d ? d.rounds.map((x) => ({ round: x.round, from: x.date })) : [];
  const k = (round: number, gi: number) => `rules:cut:${d?.term ?? S.termId}:${round}:${gi}`;
  const body = (): TemplateResult => {
    if (R.cutErr) return failHere(R.cutErr, () => { R.cutTerm = 0; R.cutErr = ""; app.redraw(); });
    if (!classes().length) return html`<div class="empty">반이 없습니다. 과정·반 탭에서 반을 먼저 넣으세요.</div>`;
    if (!d) return html`<div class="loading">불러오는 중…</div>`;
    if (!rounds.length) return html`<div class="empty">이 학기에는 ${EV} 회차가 없습니다. 시간표 › 날짜별 회차에서 회차를 열고 ‘${EV} 회차’에 표시하면 여기에 나옵니다.</div>`;
    return inputGrid({
      label: `회차별 ${EV} 커트라인 표`, cls: "cutt", style: "width:auto",
      head: html`<tr><th class="fx" style="left:0">커트라인 그룹</th>${rounds.map((w) => html`<th class="c">${w.round}회차<br><span class="note">${nw(mdw(w.from))}</span></th>`)}</tr>`,
      body: html`${d.groups.map((g, gi) => html`<tr><td class="fx" style="left:0;white-space:nowrap"><b>${g}</b></td>${rounds.map((w, ci) => {
        const c = keep(k(w.round!, gi), d.cut[w.round!]?.[gi], (raw, done) => saveCut(app, w.round!, gi, g, raw, done));
        return html`<td class="inp ${sendingCell(k(w.round!, gi)) ? "saving" : ""}" style="width:90px"><input type="number" step="0.5" min="0" max="200" aria-label=${`${w.round}회차 ${g} 커트라인`}
          .value=${c.v} @input=${c.input} @blur=${c.blur} ?disabled=${!ad} data-gr=${gi} data-gc=${ci} @keydown=${(e: KeyboardEvent) => gridMove(e, gi, ci)}
          @change=${c.change}></td>`;
      })}</tr>`)}`,
    });
  };
  return html`<div class="card" style="margin-top:12px"><div class="ch"><b>회차별 ${EV} 커트라인</b>
    <span class="note">200점 만점 · 합격 안전선 = 합격률 80% 이상 · ${ad ? "칸을 벗어나면 그 칸만 저장" : "보기 전용(관리 권한이 입력)"}</span></div>
    <div class="cb">${body()}
    <div class="note" style="margin-top:8px">커트라인은 ‘${EV} 회차’로 표시한 순서(1회, 2회…)에 붙습니다. 평가 회차를 모두 정한 뒤 입력하세요. 나중에 시간표에서 그 표시를 더하거나 빼면 입력한 값이 다른 회차로 밀립니다.
      평가 대시보드·학생 리포트의 지원 가능 판단이 이 값을 씁니다.</div></div></div>`;
}
