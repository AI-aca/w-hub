// 실전특강 설정 › 평가·경보 기준: 가중치·과제 환산·노트 감점·경보 기준·셈 방식(과정 공통 + 학기마다 따로(0047) — 쓸 곳을 고르고 한 번에 적용 — rulesSave + from),
// 학기 모의고사(학기에 모의고사 잇기 — termMockSave · termMockDelete),
// 리포트 기간(학기별, 0044 — reportPeriods · reportPeriodSave: 기간마다 이름 + 고른 모의고사, 11월 진단 = 학기에 잇지 않은 모의고사. 저장본이 없으면 3회씩).
// 실전특강 시험 = 모의고사(총괄 결정 12-19): 점수·커트라인은 모의고사 한 곳에서 넣고 여기서는 학기에 잇기만 한다(짜임 글 3절 · 4-2 · 4-8).
// 회차별 만점 표 · 과목별 기본 만점 카드는 화면에서 뺐다(총괄 결정 12-21 — 어느 셈에도 쓰이지 않음). DB 표(class.mock_max · rules.mock_default)와 서버 동작(mockMaxList · mockMaxSave)은 그대로 둠.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { ask, errMsg, mdw, nw, personName, toast, ymdhm } from "../../shared/ui/ui";
import { badNum } from "../../shared/ui/numguard";
import { failHere } from "../../shared/ui/net";
import { MORE, typedMore } from "../../shared/ui/typed_more";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { href } from "../../shared/core/route";
import { head } from "../../shell/layout";
import { dlabel, S } from "./state";
import { classCond } from "./cond";
import { EV } from "../../shared/core/class_words";
import { innerTabs } from "./inner";
import { rulesChanged, weeklyDirty } from "./week_state";
import { actWord, PT_DEF, sheetWay, testWord } from "./evaltext";
import { classLogButton, clearSaveState, isCode, saveOnce, saveView } from "./log";

interface Rules {
  weights: Record<string, number>; hw_scale: Record<string, number>; note_penalty: number; alert: Record<string, number>; mock_default: Record<string, number | string>; cat_weights: Record<string, number>;
  /** 셈 방식(과정마다, 기본값 = 지금 셈): 모의 몫 avg·subject · 적극성 grade·count · 테스트 review·week · 복습 차수 */
  mock_mode: string; act_mode: string; test_mode: string; review_n: number;
  /** 감점 · 가점(0048). 배포 전 서버면 없음 → 카드를 그리지 않음 */
  points?: Record<string, number>;
  updated_at: string | null; updated_by: string; updated_by_name?: string;
  /** 학기에 따로 정한 기준인가 */
  own?: boolean;
}
interface Used { terms: number; students: number }
/** 학기에 이은 모의고사 한 회(evalRounds) */
/** evalRounds 의 회차 줄: no = 학기 회차 번호, on_date = 쓰는 시험 날(모의고사 날 · 없으면 학기 칸 날), own_date = 학기에서 넣은 날 */
interface TermMock { cuts?: number; skips?: number; no: number; id: number; name: string; on_date: string | null; own_date: string | null; rank_basis: string; ver: number; has: boolean; assessment_id: number; mock_date: string | null; school_year: number; mock_round: number }
interface MockOpt { id: number; school_year: number; round: number; title: string; date: string | null; takers: number }
/** term = 이 표를 받은 학기(잇기·풀기는 이 학기로 보낸다) */
type MockData = { rounds: TermMock[]; mocks: MockOpt[]; term: number };
// rulesErr = 읽기 실패(알림만 두면 본문이 '불러오는 중…'에 남거나 '회차가 없습니다'로 보인다 — 그 자리에 까닭 + [다시 시도], #161)
// at = 기준을 쓸 곳(0 = 과정 공통, 학기 번호 = 그 학기만) · forTerm = 이 화면을 연 학기 · ownTerms = 따로 정한 학기들(null = 배포 전 서버 — 고르는 칸을 그리지 않음)
const R = { course: 0, forTerm: 0, at: 0, ownTerms: null as number[] | null, tmTerm: 0, rules: null as Rules | null, used: null as Used | null, form: null as Rules | null, tm: null as MockData | null, tmErr: "", rulesErr: "", saving: false,
  /** 새로 이을 모의고사 · 보내는 중 */
  pick: 0, tmBusy: false };
const WL: [string, string][] = [["att", "출결"], ["book", "교재"], ["beh", "태도 점수"], ["act", "발표 점수"], ["hw", "과제"], ["test", "위클리테스트"], ["mock", EV]];
const AL: [string, string, string][] = [["drop", `${EV} 반 평균 대비 위치 하락`, "점 이상"], ["gap", `${EV} 반 평균보다 낮음`, "점 이상"], ["rep", "연속 횟수", "회"], ["days", "대응 기한(수업일부터)", "일"]];
/** 감점 · 가점 칸: [키, 틀린 칸 이름(서버 ruleKo 와 같음), 카드 이름표, 단위] */
const PL: [string, string, string, string][] = [["abs", "결석", "결석 1주마다 뺌", "점"], ["late", "지각", "지각 1주마다 뺌", "점"], ["book", "교재", "교재 미지참 1주마다 뺌", "점"], ["beh", "태도 점수", "태도 지적 1회마다 뺌", "점"], ["act", "발표 점수", "발표 1회마다 더함", "점"]];
// ── 리포트 기간(0044) ──────────────────────────────────────────────
interface Period { no: number; name: string; ids: number[]; rounds: number[]; ver: number }
interface PeriodData { ready: boolean; saved: boolean; periods: Period[]; rounds: { round: number; date: string; assessment_id: number; title: string }[];
  choices: { id: number; title: string; date: string | null; takers: number; has_cut: boolean }[]; used?: { students: number; written: number } }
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
/** 리포트 기간을 바꾸면 다시 묶이는 것(묻기 창 글) — 서버 reportPeriods 의 used(배포 전이면 없음 → 수를 말하지 않음). 걸리는 학생이 없으면 빈 글 */
function periodsHit(d: PeriodData): string {
  const u = d.used;
  if (!u || !u.students) return "";
  return `이 학기에 기록이 있는 학생 ${u.students}명의 학생 리포트가 새 기간으로 다시 묶여, 기간마다의 평균 · 강점 · 보완할 점이 다시 계산됩니다.${u.written ? ` 이미 쓴 총평 · 실행 계획 ${u.written}건은 기간 번호에 붙은 채 남아, 기간이 바뀌면 다른 회차 묶음과 함께 보입니다.` : ""}`;
}
async function savePeriods(app: App, list: Draft[], done: string, asked = false): Promise<void> {
  const d = PR.data, t = PR.term;
  if (!d || PR.busy || t !== S.termId) return;
  // 저장하면 지난 리포트도 새 기간으로 보인다 → 걸리는 학생이 있으면 먼저 묻는다(총괄 결정 12-23). 바뀐 것이 없으면 묻지 않음
  const key = (xs: { no: number; name: string; ids: number[] }[]) => JSON.stringify([...xs].sort((a, b) => a.no - b.no).map((p) => [p.no, p.name.trim(), [...p.ids].sort((a, b) => a - b)]));
  const hit = periodsHit(d);
  if (!asked && hit && !(d.saved && key(d.periods) === key(list)) && !(await ask("리포트 기간 바꾸기", `${hit} 바꿀까요?`, "바꾸기"))) return;
  PR.busy = true; app.redraw();
  const more = typedMore(() => PR.draft);
  try {
    const from = d.saved ? d.periods.map((p) => ({ no: p.no, ver: p.ver })) : [];
    const x = await api<PeriodData & { conflict?: boolean }>("reportPeriodSave", { term_id: t, from, periods: list.map((p) => ({ no: p.no, name: p.name.trim(), ids: p.ids })) });
    if (PR.term !== t) return;
    PR.data = x;
    if (x.conflict) { toast("다른 분이 먼저 리포트 기간을 바꿨습니다. 바뀐 기간을 불러왔습니다 — 확인한 뒤 다시 고쳐 주세요.", "bad"); PR.draft = null; return; }
    weeklyDirty.n++;
    if (PR.draft && more()) toast(MORE, "warn"); else { PR.draft = null; toast(done, "ok"); }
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
    R.pick = 0;
  } catch (e) { toast(errMsg(e), "bad"); } finally { R.tmBusy = false; PR.term = 0; await loadTm(app); }
}

/** 과정의 기준을 받는다. 받기 전·못 받았을 때 앞 과정의 고치는 칸(form)이 남아 새 과정으로 저장되지 않게 둘 다 비운다(#161 두 번째 확인 검수 중간 1).
 *  늦게 온 앞 과정 응답은 버린다 */
let loadNo = 0;
/** at 을 주지 않으면 지금 학기에 따로 정한 기준이 있을 때 그 학기, 없으면 과정 공통으로 연다 */
async function loadRules(app: App, at?: number): Promise<void> {
  const c = S.courseId, t = S.termId, no = ++loadNo, ask1 = at ?? t;
  R.course = c; R.forTerm = t; R.rules = null; R.form = null; R.rulesErr = "";
  try {
    const g = await api<{ rules: Rules; used?: Used; used_course?: Used; own_terms?: number[] }>("rulesGet", { course_id: c, ...(ask1 ? { term_id: ask1 } : {}) });
    if (no !== loadNo) return;
    R.at = at ?? (g.rules.own ? t : 0);
    R.rules = g.rules; R.form = structuredClone(g.rules); R.used = (R.at ? g.used : g.used_course ?? g.used) ?? null; R.ownTerms = g.own_terms ?? null;
  } catch (e) { if (no === loadNo) { R.at = at ?? 0; R.rulesErr = errMsg(e); } }
  app.redraw();
}
const termName = (id: number): string => S.meta?.terms.find((t) => t.id === id)?.name ?? "";
/** 고친 채 저장하지 않은 것이 있는가 */
const edited = (): boolean => !!R.form && !!R.rules && JSON.stringify(R.form) !== JSON.stringify(R.rules);
/** 이 학기에 따로 정한 기준을 지우고 과정 공통 기준을 따르게 한다 */
async function clearTermRules(app: App): Promise<void> {
  const t = R.at, from = R.rules;
  if (!t || !from?.own || R.saving) return;
  const n = R.used?.students ?? 0;
  if (!(await ask("과정 공통 기준으로 되돌리기", `${termName(t)}에 따로 정한 기준을 삭제하고 과정 공통 기준으로 셈합니다.${n ? ` 이 학기에 기록이 있는 학생 ${n}명의 평가 · 경보 · 리포트가 다시 계산됩니다.` : ""} 넣은 기록은 그대로입니다. 되돌릴까요?`, "되돌리기"))) return;
  R.saving = true; app.redraw();
  try {
    await api("rulesTermClear", { term_id: t, from });
    clearSaveState("rules"); rulesChanged(); toast("과정 공통 기준으로 되돌렸습니다.", "ok");
  } catch (e) { toast(errMsg(e), "bad"); } finally { R.saving = false; if (R.at === t) await loadRules(app, t); else app.redraw(); }
}
/** 기준을 쓸 곳: 과정 공통(따로 정하지 않은 학기가 씀) 또는 학기 하나 */
function scopeCard(app: App, ad: boolean): TemplateResult {
  const own = R.ownTerms;
  if (!own || !(S.meta?.terms.length)) return html``;
  const terms = S.meta.terms.filter((t) => t.course_id === S.courseId);
  const has = own.includes(R.at);
  return html`<div class="card" style="margin-bottom:12px" data-card="rules-at"><div class="ch"><b>기준을 쓸 곳</b><span class="note">학기마다 비율 · 셈 방식을 따로 정할 수 있음</span></div><div class="cb rl">
    <label style="max-width:100%"><span style="white-space:nowrap">쓸 곳</span><select class="sel" style="max-width:100%" aria-label="기준을 쓸 곳" ?disabled=${R.saving} @change=${async (e: Event) => {
      const el = e.target as HTMLSelectElement, to = Number(el.value), was = R.at;
      if (edited() && !(await ask("고친 것 버리기", "저장하지 않은 고친 값이 있습니다. 버리고 옮길까요?", "버리고 옮기기"))) { el.value = String(was); return; }
      clearSaveState("rules"); await loadRules(app, to);
    }}><option value="0" ?selected=${R.at === 0}>과정 공통(따로 정하지 않은 학기)</option>
      ${terms.map((t) => html`<option value=${String(t.id)} ?selected=${R.at === t.id}>${t.name} · ${own.includes(t.id) ? "따로 정함" : "과정 공통 따름"}</option>`)}</select></label>
    ${ad && has ? html`<button class="btn" ?disabled=${R.saving} @click=${() => void clearTermRules(app)}>과정 공통으로 되돌리기</button>` : nothing}
    <p class="note" style="margin:0;flex:1 1 100%" data-testid="rules-at-why">${R.at === 0
      ? own.length ? `따로 정한 학기(${own.map(termName).filter(Boolean).join(" · ")})는 아래 기준을 바꿔도 그대로입니다.` : "모든 학기가 아래 기준을 씁니다. 학기를 고르면 그 학기만의 기준을 정할 수 있습니다."
      : has ? "이 학기의 주간 기록 · 평가 · 관리 대상 · 학생 리포트만 아래 기준으로 셈합니다."
      : "이 학기는 지금 과정 공통 기준을 씁니다. 아래를 고쳐 [저장]하면 이 학기만의 기준이 생깁니다."}</p></div></div>`;
}
/** 기준 칸 검사(서버 rulesSave 와 같은 범위): 틀린 칸마다 [묶음 키, 칸 키, 알림 글] */
/** 항목 가중치 칸 이름: 발표 · 테스트는 셈 방식에 따라 */
const wlName = (f: Rules, k: string, l: string): string => k === "act" ? actWord(f) : k === "test" ? testWord(f) : l;
const GROUPS: [keyof Rules, string, [string, string][], number][] = [
  ["weights", "항목 가중치", WL, 100], ["cat_weights", "최종 점수 비율", [["수학", "수학"], ["과학", "과학"]], 100],
  ["hw_scale", "과제 등급", [["A", "A"], ["B", "B"], ["C", "C"], ["D", "D"]], 100], ["alert", "경보 기준", AL.map(([k, l]) => [k, l]), 100],
  ["points", "감점 · 가점", PL.map(([k, l]) => [k, l]), 100]];
function badList(f: Rules): [string, string, string][] {
  const out: [string, string, string][] = [];
  const chk = (g: string, k: string, v: unknown, max: number, what: string, int = false) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > max || (int && !Number.isInteger(n))) out.push([g, k, `${what} 칸은 ${int ? "" : "0~"}${max}${int ? " 까지의 정수" : " 사이 수"}로 넣어 주세요.`]);
  };
  for (const [g, gl, keys, max] of GROUPS) if (f[g] != null) for (const [k, l] of keys) chk(g, k, (f[g] as Record<string, unknown>)[k], max, `${gl} ${g === "weights" || g === "points" ? wlName(f, k, l) : l}`);
  chk("note_penalty", "note_penalty", f.note_penalty, 20, "노트 미흡 감점 1회당");
  if (f.test_mode === "review" && (!Number.isInteger(Number(f.review_n)) || Number(f.review_n) < 1 || Number(f.review_n) > 20)) out.push(["review_n", "n", "복습 차수 칸은 1~20 사이 정수로 넣어 주세요."]);
  return out;
}
/** 셈 방식을 바꾸면 주간 기록에서 안 보이게 되는 칸과 대신 나오는 칸(넣은 값은 남음 — 걷기 12-25 표 7). 바뀌는 칸이 없으면 빈 글 */
function hiddenCells(f: Rules, from: Rules): string {
  const act = (r: Rules) => (r.act_mode === "grade" ? "수업 참여(A~C)" : "발표(횟수)"), test = (r: Rules) => (r.test_mode === "review" ? "복습 차수" : "테스트(점수)");
  const xs = [...(act(f) !== act(from) ? [[act(from), act(f)]] : []), ...(test(f) !== test(from) ? [[test(from), test(f)]] : [])];
  return xs.length ? ` 주간 기록에서 '${xs.map((x) => x[0]).join("' · '")}' 칸이 안 보이고 '${xs.map((x) => x[1]).join("' · '")}' 칸이 나옵니다(셈 방식을 되돌리면 전에 넣은 값이 다시 보임).` : "";
}
/** 바뀐 기준 묶음 이름과, 다시 계산되는 것을 알리는 확인 글(걸리는 기록이 없으면 빈 글) */
function recalcAsk(f: Rules, from: Rules): string {
  const u = R.used;
  if (!u || !u.students) return "";
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const names = [...GROUPS.filter(([g]) => g !== "alert" && !same(f[g], from[g])).map(([, l]) => l),
    ...(Number(f.note_penalty) !== Number(from.note_penalty) ? ["노트 미흡 감점"] : []),
    ...(f.mock_mode !== from.mock_mode || f.act_mode !== from.act_mode || f.test_mode !== from.test_mode ? ["셈 방식"] : []),
    ...(Number(f.review_n) !== Number(from.review_n) ? ["복습 차수"] : [])];
  const alert = !same(f.alert, from.alert);
  if (!names.length && !alert) return "";
  const what = [names.length ? "평가 점수(과목 종합 · 수학 · 과학 · 최종)" : "", alert ? "경보(위험 학생 목록)" : ""].filter(Boolean).join("와 ");
  const where = R.at ? `이 학기(${termName(R.at)})에 이미 기록이 있는 학생 ${u.students}명` : `이 과정에 이미 기록이 있는 ${u.terms}개 학기 · 학생 ${u.students}명`;
  return `바꾼 기준(${[...names, ...(alert ? ["경보 기준"] : [])].join(" · ")})으로 ${where}의 ${what}가 다시 계산됩니다. 지난 평가 · 리포트도 새 기준으로 보입니다. 넣은 기록은 그대로입니다.${hiddenCells(f, from)} 바꿀까요?`;
}
/** 평가·경보 기준 묶음 저장. from = 화면을 연 때의 기준. 그사이 다른 분이 바꿨으면(409 conflict) 저절로 다시 보내지 않고 묻는다:
 *  바뀐 기준 불러오기(내가 고친 값은 버림) / 취소 = 내 값 남기기(다시 [저장]을 누르면 내 값으로 바뀜) */
async function saveRules(app: App): Promise<void> {
  // 받은 과정의 기준이 있을 때만(받는 중·실패 중에는 단추도 눌리지 않음). 과정 번호는 받은 과정(R.course)으로 보낸다
  const f = R.form, from = R.rules, c = R.course, at = R.at, scope = at ? { term_id: at } : {};
  if (!f || !from || c !== S.courseId || R.saving) return;
  if (badList(f).length) return; // 틀린 칸이 있으면 단추도 꺼져 있다(다른 길로 불려도 보내지 않음)
  // 이미 쌓인 평가가 다시 계산되면 먼저 묻는다(총괄 결정 12-23). 걸리는 기록이 없거나(배포 전 서버 포함) 바뀐 것이 없으면 묻지 않는다
  const why = recalcAsk(f, from);
  if (why && !(await ask("평가·경보 기준 바꾸기", why, "바꾸기"))) return;
  // 409 뒤 다시 받기·묻기 동안에도 [저장]을 다시 누르지 못하게(UX 3차 점검 3)
  R.saving = true; app.redraw();
  const more = typedMore(() => R.form);
  try {
    const got = await saveOnce(app, "rules", () => api<{ rules: Rules; own_terms?: number[] }>("rulesSave", { course_id: c, ...scope, ...f, from }));
    rulesChanged();
    if (R.course !== c || R.at !== at) return; // 그사이 과정이나 쓸 곳을 바꿨으면 새 화면을 건드리지 않음
    R.rules = got.rules; R.ownTerms = got.own_terms ?? R.ownTerms;
    const left = more(); // 저장하는 동안 더 고친 값은 칸에 남긴다
    if (!left) R.form = structuredClone(R.rules);
    toast(left ? MORE : "저장했습니다.", left ? "warn" : "ok");
  } catch (e) {
    if (!isCode(e, "conflict")) { toast(errMsg(e), "bad"); return; }
    const now = (await api<{ rules: Rules }>("rulesGet", { course_id: c, ...scope }).catch(() => null))?.rules;
    if (!now) { toast(errMsg(e), "bad"); return; }
    if (R.course !== c || R.at !== at) return;
    R.rules = now;
    const fresh = await ask("다른 분이 먼저 바꿨습니다",
      `화면을 연 뒤에 ${personName(now.updated_by, now.updated_by_name, app.me.user)} 님이 평가·경보 기준을 바꿨습니다(${ymdhm(now.updated_at ?? "")}). 바뀐 기준을 불러올까요? [취소]를 누르면 내가 고친 값이 화면에 그대로 남고, 확인한 뒤 다시 [저장]을 누르면 내 값으로 바뀝니다.`,
      "바뀐 기준 불러오기");
    if (R.course !== c) return; // 창이 떠 있는 동안 과정을 바꿨으면 새 과정 화면을 건드리지 않음(L1)
    // 바뀐 기준으로 맞췄으면 내 저장이 없으므로 머리의 '저장 안 됨'도 지운다(4-A 검수 낮음 2)
    if (fresh) { R.form = structuredClone(now); clearSaveState("rules"); }
  } finally { R.saving = false; app.redraw(); }
}

/** 이름표 한 줄 + 칸은 그 아래 줄(카드 폭) — 이름표가 꺾이지 않게(총괄 사진 판정 12-21 1·2). 카드 차례는 긴 카드 셋(가중치 · 셈 방식 · 경보) 한 줄, 짧은 카드 셋 한 줄 — 한 줄 안 높이가 비슷해 빈 곳이 덜 남게 */
const COL = "flex:1 1 100%;flex-direction:column;align-items:stretch;gap:var(--sp-1)";

/** 고치고 저장하지 않은 기준 · 리포트 기간이 있는가 */
const leftOver = (): boolean => !!PR.draft || (!!R.form && !!R.rules && JSON.stringify(R.form) !== JSON.stringify(R.rules));
export function rulesMain(app: App): TemplateResult {
  // 학기를 바꾸면 그 학기가 쓰는 기준으로 다시 연다. 고치던 값이 있으면 그대로 둔다(쓸 곳 칸이 어느 기준인지 보여 준다)
  if (R.course !== S.courseId || (R.forTerm !== S.termId && !edited() && !R.saving)) void loadRules(app);
  if (R.tmTerm !== S.termId) void loadTm(app);
  if (PR.term !== S.termId) void loadPeriods(app);
  const f = R.rules ? R.form : null; // 화면은 받은 기준(R.rules)으로 가른다 — 받는 중·실패 중에는 고치는 칸·[저장]을 그리지 않음
  const ad = can(app, "scores_weekly", "admin");
  const top = (extra?: Partial<Parameters<typeof head>[0]>) => head({ cond: classCond(app), title: "실전특강 설정", tabs: innerTabs(app, "settings"), tab: "rules", save: saveView(app, "rules", false, leftOver()), ...extra });
  if (!f) return R.rulesErr ? html`${top()}<div class="content">${failHere(R.rulesErr, () => { R.course = 0; R.rulesErr = ""; app.redraw(); })}</div>` : html`${top()}<div class="loading">불러오는 중…</div>`;
  const bads = badList(f), badOf = (g: string, k: string) => bads.find(([x, y]) => x === g && y === k);
  // 틀린 칸은 빨간 테두리 · aria-invalid · 그 칸 글(아래 '틀린 칸' 줄과 이어짐)
  const n = (o: Record<string, number>, k: string, max: number, step = "1", g = "") => { const b = g ? badOf(g, k) : undefined; return html`<input class="sel" style=${`width:80px${b ? ";border-color:var(--bad);outline:2px solid var(--bad);outline-offset:-1px" : ""}`} type="number" min="0" max=${String(max)} step=${step}
    aria-invalid=${b ? "true" : "false"} title=${b ? b[2] : ""} aria-describedby=${b ? "rules-bad-why" : nothing}
    .value=${live(String(o[k] ?? 0))} ?disabled=${!ad} @input=${(e: Event) => { if (badNum(e)) return; o[k] = Number((e.target as HTMLInputElement).value); app.redraw(); }}>`; };
  const sum = Math.round(Object.values(f.weights).reduce((a, b) => a + (Number(b) || 0), 0) * 1000) / 1000;
  // 합 100 이 아니면 저장하지 못한다(서버 rulesSave 와 같은 규칙 — 기록표는 비율을 곱해 더한다). 이미 저장된 비율 그대로면 다른 기준은 저장됨
  const kept = !!R.rules && WL.every(([k]) => Number(R.rules!.weights[k]) === Number(f.weights[k]));
  const sumBad = sum !== 100 && !kept, off = sumBad || bads.length > 0;
  return html`${top({ chips: html`<span class="chip">${S.meta?.courses.find((c) => c.id === S.courseId)?.name ?? ""}</span>`,
    primary: ad ? html`${bads.length ? html`<span class="note bad" id="rules-bad-why" role="alert">틀린 칸: ${bads.map(([, , m]) => m).join(" ")}</span>` : sumBad ? html`<span class="note bad" id="rules-sum-why">항목 가중치 합이 100 이어야 저장됩니다(지금 ${sum})</span>` : nothing}<button class="btn pri" ?disabled=${R.saving || off}
      aria-describedby=${bads.length ? "rules-bad-why" : sumBad ? "rules-sum-why" : nothing} @click=${() => void saveRules(app)}>저장</button>` : undefined,
    actions: html`${ad ? html`<button class="btn" @click=${() => { if (R.rules) R.form = structuredClone(R.rules); app.redraw(); }}>고친 것 버리기</button>` : nothing}${classLogButton(app, "rules", async () => { await loadRules(app, R.at); await loadTm(app); await loadPeriods(app); })}` })}
  <div class="content">${scopeCard(app, ad)}<div class="rules" style="grid-template-columns:repeat(auto-fit,minmax(min(420px,100%),1fr))">
    <div class="card"><div class="ch"><b>항목 가중치</b><span class=${sum === 100 ? "note" : "note bad"}>합 ${sum}${sum === 100 ? "" : " — 100 이어야 함"}</span></div><div class="cb rl">
      ${WL.map(([k, l]) => html`<label>${wlName(f, k, l)}${n(f.weights, k, 100, "1", "weights")}</label>`)}</div></div>
    ${modeCard(app, f, ad)}
    <div class="card"><div class="ch"><b>경보 기준</b></div><div class="cb rl">${AL.map(([k, l, u]) => html`<label style=${COL}><span style="white-space:nowrap">${l}</span><span style="display:flex;align-items:center;gap:var(--sp-2);white-space:nowrap">${n(f.alert, k, 100, "1", "alert")}${u}</span></label>`)}</div></div>
    <div class="card"><div class="ch"><b>최종 점수 비율</b><span class="note">${EV} 종합(200점)도 같은 비율</span></div><div class="cb rl">
      ${["수학", "과학"].map((k) => html`<label>${k}${n(f.cat_weights, k, 100, "1", "cat_weights")}</label>`)}</div></div>
    <div class="card"><div class="ch"><b>과제 등급 → 점수</b></div><div class="cb rl">${["A", "B", "C", "D"].map((k) => html`<label>${k}${n(f.hw_scale, k, 100, "1", "hw_scale")}</label>`)}</div></div>
    <div class="card"><div class="ch"><b>노트 미흡 감점</b></div><div class="cb rl"><label>1회당${n(f as unknown as Record<string, number>, "note_penalty", 20, "0.5", "note_penalty")}점</label></div></div>
    ${f.points ? html`<div class="card" data-card="points" style="grid-column:1/-1"><div class="ch"><b>감점 · 가점</b><span class="note">감점은 100점에서 뺌 · 발표는 0점에서 더함(100까지)</span></div><div class="cb rl">${PL.map(([k, , l, u]) => html`<label>${l}${k === "act" && f.act_mode === "grade" ? "(등급 평균이면 안 씀)" : ""}${n(f.points!, k, 100, "0.5", "points")}${u}</label>`)}</div></div>` : nothing}
  </div>
  <div class="note" style="margin-top:10px">위 기준은 [저장]을 눌러야 적용됩니다 · ${R.rules?.updated_at ? html`마지막 저장 ${nw(ymdhm(R.rules.updated_at))} · ${personName(R.rules.updated_by, R.rules.updated_by_name, app.me.user)}` : "아직 저장한 적 없음(기본값)"} · 셈 규칙은 위 [사용 안내]${ad ? "" : " · 보기 전용(평가 관리 권한 없음)"}</div>
  ${termMockCard(app, ad)}
  ${periodCard(app, ad)}</div>`;
}

/** 셈 방식(짜임 글 4-8): 과정 공통 또는 학기마다 고른다. 맨 위 것이 기본(구성 정리 방식, 항목 186), 셋을 모두 아래 것으로 두면 엑셀 기록표 방식(빈 항목 0점). 위 [저장]으로 다른 기준과 한 번에 적용 */
function modeCard(app: App, f: Rules, ad: boolean): TemplateResult {
  const sel = (k: "mock_mode" | "act_mode" | "test_mode", label: string, opts: [string, string][]) => html`<label style=${COL}><span style="white-space:nowrap">${label}</span><select class="sel" style="width:100%;max-width:none" ?disabled=${!ad} aria-label=${label}
    @change=${(e: Event) => { f[k] = (e.target as HTMLSelectElement).value; app.redraw(); }}>${opts.map(([v, l]) => html`<option value=${v} ?selected=${f[k] === v}>${l}</option>`)}</select></label>`;
  return html`<div class="card"><div class="ch"><b>셈 방식</b><span class="note">${R.at ? "이 학기만" : "과정 공통"}</span></div><div class="cb rl">
    ${sel("mock_mode", `${EV} 몫`, [["subject", "과목마다(그 과목 원점수 ÷ 만점)"], ["avg", "회 환산 평균(모든 과목 같은 값)"]])}
    ${sel("act_mode", actWord(f), [["count", `발표 1회 +${f.points?.act ?? PT_DEF.act}점(100까지)`], ["grade", "등급 평균"]])}
    ${sel("test_mode", "테스트", [["week", "위클리테스트(수업마다 점수 칸)"], ["review", "복습 차수"]])}
    ${f.test_mode === "review" ? html`<label style="white-space:nowrap">복습 차수<input class="sel" style="width:80px" type="number" min="1" max="20" step="1" .value=${live(String(f.review_n ?? 2))} ?disabled=${!ad}
      @input=${(e: Event) => { if (badNum(e)) return; f.review_n = Number((e.target as HTMLInputElement).value); app.redraw(); }}>회</label>` : nothing}
    <p class="note" style="margin:0;flex:1 1 100%" data-testid="blank-how">${sheetWay(f) ? "빈 항목: 0점으로 셈(엑셀 기록표 방식)" : "빈 항목: 과제 · 테스트 · 모의고사가 비면 빼고 남은 비율로 셈"}</p></div></div>`;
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
    return html`${d.rounds.length ? html`<div class="tbox" style="overflow:auto"><table class="t" aria-label="학기 모의고사 표"><thead><tr><th class="num">회차</th><th>모의고사</th><th>시험 날</th><th>석차 기준</th><th>점수</th>${ad ? html`<th>풀기</th>` : nothing}</tr></thead>
      <tbody>${d.rounds.map((r) => html`<tr><td class="num">${r.no}회</td>
        <td><a href=${href(app.ws, "mock", String(r.assessment_id), "total")} title="모의고사 종합성적으로 갑니다">${mlabel(r.school_year, r.mock_round, r.name)}</a></td>
        <td>${r.on_date ? nw(dlabel(r.on_date)) : html`<span class="note">날짜 없음</span>`}${r.mock_date || !r.on_date ? nothing : html` <span class="note">(전에 학기에서 넣은 날 · 모의고사에 시행일을 넣으면 그 날로 바뀜)</span>`}</td>
        <td>${ad ? html`<select class="sel" style="min-width:120px;text-align:center;text-align-last:center" aria-label=${`${r.no}회 석차 기준`} ?disabled=${R.tmBusy}
          @change=${async (e: Event) => {
            const el = e.target as HTMLSelectElement, v = el.value, ko = (x: string) => (x === "all" ? "응시자 전체" : "특강 수강생");
            // 점수가 있는 회는 석차 · 백분위가 다시 계산되므로 묻는다(총괄 결정 12-23)
            if (r.has && !(await ask("석차 기준 바꾸기", `${r.no}회(${r.name})의 석차 기준을 '${ko(r.rank_basis)}' → '${ko(v)}'(으)로 바꾸면 이 학기 평가 · 리포트에서 이 회의 석차 · 백분위가 다시 계산됩니다. 모의고사 점수는 그대로입니다. 바꿀까요?`, "바꾸기"))) { el.value = r.rank_basis; return; }
            await tmDo(app, "termMockSave", { id: r.id, ver: r.ver, assessment_id: r.assessment_id, on_date: r.own_date ?? "", rank_basis: v }, "석차 기준을 바꿨습니다.");
          }}>
          <option value="course" ?selected=${r.rank_basis === "course"}>특강 수강생</option><option value="all" ?selected=${r.rank_basis === "all"}>응시자 전체</option></select>`
          : r.rank_basis === "all" ? "응시자 전체" : "특강 수강생"}</td>
        <td>${r.has ? "있음" : html`<span class="note">아직 없음</span>`}</td>
        ${ad ? html`<td><button class="btn sm" ?disabled=${R.tmBusy} @click=${async () => {
          if (!await ask("학기에서 풀까요?", `${r.no}회(${r.name})를 이 학기에서 풉니다. 모의고사 점수는 그대로 남고, 이 학기 평가·리포트에서만 빠집니다.${r.cuts || r.skips ? ` 이 회차에 넣은 ${[r.cuts ? `커트라인 ${r.cuts}칸` : "", r.skips ? `빼기 표시 ${r.skips}명` : ""].filter(Boolean).join(" · ")}도 함께 삭제됩니다(값은 관리 › 변경 기록에 남음).` : ""}`, "풀기")) return;
          await tmDo(app, "termMockDelete", { id: r.id, ver: r.ver }, "학기에서 풀었습니다.");
        }}>풀기</button></td>` : nothing}</tr>`)}</tbody></table></div>`
      : html`<div class="empty">이 학기에 이은 모의고사가 없습니다.${ad ? " 아래에서 모의고사를 골라 이으세요." : ""}</div>`}
    ${ad ? html`<div class="rl" style="margin-top:var(--sp-3)">
      <label><span style="white-space:nowrap">이을 모의고사</span><select class="sel" aria-label="이을 모의고사" ?disabled=${R.tmBusy} @change=${(e: Event) => { R.pick = Number((e.target as HTMLSelectElement).value); app.redraw(); }}>
        <option value="0" ?selected=${!pick}>고르세요</option>${opts.map((m) => html`<option value=${String(m.id)} ?selected=${m.id === R.pick}>${mlabel(m.school_year, m.round, m.title)}${m.date ? ` (${dlabel(m.date)})` : " (날짜 없음)"} · 응시 ${m.takers}명</option>`)}</select></label>
      ${pick ? html`<span data-testid="tm-date" style="align-self:center">시험 날 ${pick.date ? html`<b>${dlabel(pick.date)}</b>` : html`<b>없음</b> <span class="note bad">${can(app, "scores_mock", "admin") ? html`<a href=${href(app.ws, "mock", String(pick.id), "settings")}>모의고사 설정</a>에서 시행일을 먼저 넣어 주세요` : "시행일을 넣어 달라고 관리자에게 요청하세요"}</span>`}</span>` : nothing}
      <button class="btn" ?disabled=${!pick || R.tmBusy || needDate}
        @click=${async () => {
          // 응시가 있는 모의고사를 이으면 이 학기 평가의 모의고사 몫이 다시 계산되므로 묻는다
          if (pick && pick.takers && !(await ask("학기에 잇기", `${mlabel(pick.school_year, pick.round, pick.title)}(응시 ${pick.takers}명)을 이 학기에 이으면 이 학기 평가 · 리포트의 모의고사 몫(${EV})이 이 회차를 넣어 다시 계산됩니다. 이을까요?`, "잇기"))) return;
          await tmDo(app, "termMockSave", { assessment_id: R.pick }, "학기에 이었습니다.");
        }}>학기에 잇기</button></div>` : nothing}`;
  };
  return html`<div class="card" style="margin-top:12px"><div class="ch"><b>학기 모의고사</b>
    <span class="note">${S.meta?.terms.find((t) => t.id === S.termId)?.name ?? ""} · ${ad ? "잇기·풀기는 바로 바뀜" : "보기 전용(관리 권한이 바꿈)"}</span></div>
    <div class="cb">${body()}
    <div class="note" style="margin-top:8px">시험 날(시행일)·점수·만점·커트라인은 <a href=${href(app.ws, "mock")}>모의고사</a>에서 넣습니다.</div></div></div>`;
}

/** 리포트 기간(0044): 기간마다 이름과 묶을 모의고사. 저장본이 없으면 학기 모의고사를 3회씩 나눈 기간(흐린 글)을 쓰고, [고치기]로 고치기 시작한다(카드 단추는 보통 모양 — 주된 단추는 화면 위 [저장] 하나).
 *  11월 진단 = 새학기 전 11월 모의고사(학기에 잇지 않은 모의고사에서 고름 — 학기 평가에는 들어가지 않고 학생 리포트 '11월 진단'에만). 저장은 [리포트 기간 저장]으로 한 번에(관리 권한) */
function periodCard(app: App, ad: boolean): TemplateResult {
  const d = PR.data;
  const termName = S.meta?.terms.find((t) => t.id === S.termId)?.name ?? "";
  const wrap = (inner: TemplateResult, note: string) => html`<div class="card" style="margin-top:12px" data-card="report-periods"><div class="ch"><b>리포트 기간</b><span class="note">${note}</span></div><div class="cb">${inner}
    <div class="note" style="margin-top:8px">저장한 기간이 없으면 학기 모의고사를 3회씩 묶습니다.</div></div></div>`;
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
          if (!await ask("3회씩으로 되돌릴까요?", `저장한 리포트 기간을 모두 삭제하고 3회씩 자동으로 묶습니다. 11월 진단도 빠집니다. ${periodsHit(d) || "손으로 고친 총평 · 실행 계획은 남습니다."}`, "되돌리기")) return;
          await savePeriods(app, [], "3회씩으로 되돌렸습니다.", true);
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
      <button class="btn" ?disabled=${PR.busy || !nextNo()} @click=${() => { const n = nextNo(); dr.push({ no: n, name: `${n}차`, ids: [] }); app.redraw(); }}>기간 추가</button>
      ${dr.some((p) => p.no === 0) ? nothing : html`<button class="btn" ?disabled=${PR.busy} @click=${() => { dr.push({ no: 0, name: "11월 진단", ids: [] }); app.redraw(); }}>11월 진단 추가</button>`}
      <span style="flex:1"></span>
      ${bad ? html`<span class="note bad" id="rp-why">${bad}</span>` : nothing}
      <button class="btn" ?disabled=${PR.busy} @click=${() => { PR.draft = null; app.redraw(); }}>고친 것 버리기</button>
      <button class="btn" ?disabled=${PR.busy || !!bad} aria-describedby=${bad ? "rp-why" : nothing} @click=${() => void savePeriods(app, dr, "리포트 기간을 저장했습니다.")}>리포트 기간 저장</button></div>`,
    `${termName} · 고치는 중 — [리포트 기간 저장]을 눌러야 바뀝니다`);
}
