// 실전특강 설정 › 평가·경보 기준: 가중치·과제 환산·노트 감점·경보 기준·셈 방식(과정 공통 + 학기마다 따로(0047) — 쓸 곳을 고르고 한 번에 적용 — rulesSave + from),
// 학기 모의고사(학기에 모의고사 잇기 — termMockSave · termMockDelete),
// 리포트에 무엇을 넣을지는 여기서 정하지 않는다 — 학생 리포트 › [리포트 만들기](report_make.ts, 원장님 12-29).
// 실전특강 시험 = 모의고사(총괄 결정 12-19): 점수·커트라인은 모의고사 한 곳에서 넣고 여기서는 학기에 잇기만 한다(짜임 글 3절 · 4-2 · 4-8).
// 회차별 만점 표 · 과목별 기본 만점 카드는 화면에서 뺐다(총괄 결정 12-21 — 어느 셈에도 쓰이지 않음). DB 표(class.mock_max · rules.mock_default)와 서버 동작(mockMaxList · mockMaxSave)은 그대로 둠.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { lostKeys, type LostKeys, sendKeys } from "../../shared/core/resend";
import { refused } from "../../shared/ui/save_state";
import { behind } from "../../shared/ui/behind";
import { ask, errMsg, nw, personName, toast, ymdhm } from "../../shared/ui/ui";
import { guardLeave } from "../../shared/ui/dialog";
import { saveWait } from "../../shared/ui/leave_wait";
import { badNum } from "../../shared/ui/numguard";
import { failHandled, failHere } from "../../shared/ui/net";
import { saidAs } from "../../shared/ui/net_lost";
import { MORE, typedMore } from "../../shared/ui/typed_more";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { href } from "../../shared/core/route";
import { head } from "../../shell/layout";
import { cameBack, newSeen } from "../../shell/fresh";
import { S, termName } from "./state";
import { classCond } from "./cond";
import { EV } from "../../shared/core/class_words";
import { innerTabs } from "./inner";
import { hwFive, rulesChanged } from "./week_state";
import { ACT_WORD, PT_DEF, sheetWay, testWord } from "./evaltext";
import { mockPick } from "./mock_pick";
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
/** 마지막에 저장한 사람 이름. 이름이 없는 계정이고 내가 아니면 빈 글(서버가 남의 메일을 싣지 않음) */
const by = (app: App, r: Rules) => personName(r.updated_by, r.updated_by_name, app.me.user);
interface Used { terms: number; students: number }
// rulesErr = 읽기 실패(알림만 두면 본문이 '불러오는 중…'에 남거나 '회차가 없습니다'로 보인다 — 그 자리에 까닭 + [다시 시도], #161)
// at = 기준을 쓸 곳(0 = 과정 공통, 학기 번호 = 그 학기만) · forTerm = 이 화면을 연 학기 · ownTerms = 따로 정한 학기들(null = 배포 전 서버 — 고르는 칸을 그리지 않음)
const R = { course: 0, forTerm: 0, at: 0, ownTerms: null as number[] | null, rules: null as Rules | null, used: null as Used | null, form: null as Rules | null, rulesErr: "", saving: false };
const WL: [string, string][] = [["att", "출결"], ["book", "교재"], ["beh", "태도 점수"], ["act", "발표 점수"], ["hw", "과제"], ["test", "위클리테스트"], ["mock", EV]];
const AL: [string, string, string][] = [["drop", `${EV} 반 평균 대비 위치 하락`, "점 이상"], ["gap", `${EV} 반 평균보다 낮음`, "점 이상"], ["rep", "연속 횟수", "회"], ["days", "대응 기한(수업일부터)", "일"]];
/** 감점 · 가점 칸: [키, 틀린 칸 이름(서버 ruleKo 와 같음), 카드 이름표, 단위] */
const PL: [string, string, string, string][] = [["abs", "결석", "결석 1번마다 뺌", "점"], ["late", "지각", "지각 1번마다 뺌", "점"], ["book", "교재", "교재 미지참 1번마다 뺌", "점"], ["beh", "태도 점수", "태도 지적 1회마다 뺌", "점"], ["act", "발표 점수", "발표 1회마다 더함", "점"]];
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
const SEEN = newSeen();
/** 다시 들어왔을 때: 보이던 기준을 둔 채 같은 쓸 곳(과정 공통 · 이 학기)의 것을 새로 받는다. 받는 사이 고쳤으면 버린다 — 본 값(from)이 그대로여야 서버가 다른 분의 고침을 알려 준다 */
async function freshRules(app: App): Promise<void> {
  const c = R.course, at = R.at, was = R.rules, no = ++loadNo;
  const g = await behind(() => api<{ rules: Rules; used?: Used; used_course?: Used; own_terms?: number[] }>("rulesGet", { course_id: c, ...(at ? { term_id: at } : {}) }),
    () => no === loadNo && R.rules === was && !edited() && !R.saving);
  if (!g) return;
  R.rules = g.rules; R.form = structuredClone(g.rules); R.used = (at ? g.used : g.used_course ?? g.used) ?? null; R.ownTerms = g.own_terms ?? null;
  app.redraw();
}
/** 화면이 떠 있는 채 다시 받을 때: 받는 동안 옛 칸이 남아 있으면 그사이 친 값이 답에 덮여 사라진다 → 바로 다시 그려 칸 · [저장]을 '불러오는 중…'으로 바꾼다.
 *  쓸 곳 칸은 남아 있어 또 바꿀 수 있고, 늦게 온 앞 답은 loadNo 로 버린다 */
const reloadRules = (app: App, at: number): Promise<void> => { const p = loadRules(app, at); R.at = at; app.redraw(); return p; };
/** 고친 채 저장하지 않은 것이 있는가 */
const edited = (): boolean => !!R.form && !!R.rules && JSON.stringify(R.form) !== JSON.stringify(R.rules);
const SW = saveWait();
const isRules = (h: string): boolean => /\/class\/[^/]+\/rules(\/|\?|$)/.test(h);
/** 같은 과정의 다른 학기로 바꾸는 것은 고치던 값이 그대로 남아 묻지 않는다 */
const sameCourse = (h: string): boolean => { const t = Number(/\/class\/([^/]+)\//.exec(h)?.[1]); return S.meta?.terms.find((x) => x.id === t)?.course_id === R.course; };
guardLeave({
  dirty: edited, leaves: (old, now) => isRules(old) && !(isRules(now) && sameCourse(now)), saving: SW.now,
  discard: () => { if (R.rules) R.form = structuredClone(R.rules); SW.drop(); },
  msg: "저장하지 않은 평가·경보 기준이 있습니다. 옮기면 고친 내용이 없어집니다.",
});
/** 이 학기에 따로 정한 기준을 지우고 과정 공통 기준을 따르게 한다 */
async function clearTermRules(app: App): Promise<void> {
  const t = R.at, from = R.rules, term = S.termId;
  if (!t || !from?.own || R.saving) return;
  const n = R.used?.students ?? 0;
  if (!(await ask("과정 공통 기준으로 되돌리기", `${termName(t)}에 따로 정한 기준을 삭제하고 과정 공통 기준으로 셈합니다.${n ? ` 이 학기에 기록이 있는 학생 ${n}명의 평가 · 경보 · 리포트가 다시 계산됩니다.` : ""} 넣은 기록은 그대로입니다. 되돌릴까요?`, "되돌리기"))) return;
  R.saving = true; app.redraw();
  const done = SW.start();
  try {
    await api("rulesTermClear", { term_id: t, from });
    clearSaveState("rules"); rulesChanged(); toast("과정 공통 기준으로 되돌렸습니다.", "ok");
    if (R.rules) R.form = structuredClone(R.rules);
    done(true);
  } catch (e) { toast(errMsg(e), "bad", { away: true }); } finally { done(false); R.saving = false; if (R.at === t && S.termId === term) await reloadRules(app, t); else app.redraw(); } // 기다리는 사이 학기를 바꿨으면 다시 그릴 때 그 학기의 기준을 받는다 — 앞 학기 것을 열어 두면 모르고 앞 학기 기준을 고치게 된다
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
      clearSaveState("rules"); const p = reloadRules(app, to), back = () => document.querySelector<HTMLElement>('.main select[aria-label="기준을 쓸 곳"]')?.focus(); // 다시 그려져도 커서는 고른 칸으로
      back(); await p; if (R.at === to && (document.activeElement === document.body || !document.activeElement)) back();
    }}><option value="0" .selected=${live(R.at === 0)}>과정 공통(따로 정하지 않은 학기)</option>
      ${terms.map((t) => html`<option value=${String(t.id)} .selected=${live(R.at === t.id)}>${t.name} · ${own.includes(t.id) ? "따로 정함" : "과정 공통 따름"}</option>`)}</select></label>
    ${ad && has ? html`<button class="btn" ?disabled=${R.saving} @click=${() => void clearTermRules(app)}>과정 공통으로 되돌리기</button>` : nothing}
    <p class="note" style="margin:0;flex:1 1 100%" data-testid="rules-at-why">${R.at === 0
      ? own.length ? `따로 정한 학기(${own.map(termName).filter(Boolean).join(" · ")})는 아래 기준을 바꿔도 그대로입니다.` : "모든 학기가 아래 기준을 씁니다. 학기를 고르면 그 학기만의 기준을 정할 수 있습니다."
      : has ? "이 학기의 주간 기록 · 평가 · 관리 대상 · 학생 리포트만 아래 기준으로 셈합니다."
      : "이 학기는 지금 과정 공통 기준을 씁니다. 아래를 고쳐 [저장]하면 이 학기만의 기준이 생깁니다."}</p></div></div>`;
}
/** 기준 칸 검사(서버 rulesSave 와 같은 범위): 틀린 칸마다 [묶음 키, 칸 키, 알림 글] */
/** 항목 가중치 칸 이름: 테스트는 셈 방식에 따라 */
const wlName = (f: Rules, k: string, l: string): string => k === "test" ? testWord(f) : l;
const GROUPS: [keyof Rules, string, [string, string][], number][] = [
  ["weights", "항목 가중치", WL, 100], ["cat_weights", "총점 비율", [["수학", "수학"], ["과학", "과학"]], 100],
  ["hw_scale", "과제 등급", [["A", "A"], ["B", "B"], ["C", "C"], ["D", "D"]], 5], ["alert", "경보 기준", AL.map(([k, l]) => [k, l]), 100],
  ["points", "감점 · 가점", PL.map(([k, l]) => [k, l]), 100]];
function badList(f: Rules): [string, string, string][] {
  const out: [string, string, string][] = [];
  const chk = (g: string, k: string, v: unknown, max: number, what: string, int = false) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > max || (int && !Number.isInteger(n))) out.push([g, k, `${what} 칸은 ${int ? "" : "0~"}${max}${int ? " 까지의 정수" : " 사이 수"}로 넣어 주세요.`]);
  };
  for (const [g, gl, keys, max] of GROUPS) if (f[g] != null) for (const [k, l] of keys) chk(g, k, g === "hw_scale" ? Number(f.hw_scale[k]) / 20 : (f[g] as Record<string, unknown>)[k], max, `${gl} ${g === "weights" || g === "points" ? wlName(f, k, l) : l}`);
  chk("note_penalty", "note_penalty", f.note_penalty, 20, "노트 미흡 감점 1회당");
  if (f.test_mode === "review" && (!Number.isInteger(Number(f.review_n)) || Number(f.review_n) < 1 || Number(f.review_n) > 20)) out.push(["review_n", "n", "복습 테스트 횟수 칸은 1~20 사이 정수로 넣어 주세요."]);
  return out;
}
/** 셈 방식을 바꾸면 이미 넣은 주간 기록이 어떻게 달리 읽히는지(칸과 넣은 값은 그대로). 달라지는 것이 없으면 빈 글 */
function hiddenCells(f: Rules, from: Rules): string {
  const xs = [...(f.act_mode !== from.act_mode ? [f.act_mode === "grade" ? "이미 넣은 발표 횟수를 0~5점으로 읽습니다(5를 넘으면 5)." : "이미 넣은 발표 0~5점을 횟수로 읽습니다(전에 든 A · B · C 는 세지 않음)."] : []),
    ...(f.test_mode !== from.test_mode ? [f.test_mode === "review" ? "테스트 점수에 복습 테스트 점수를 함께 평균합니다." : "복습 테스트 점수를 테스트 평균에서 뺍니다."] : [])];
  return xs.length ? ` ${xs.join(" ")}` : "";
}
/** 바뀐 기준 묶음 이름과, 다시 계산되는 것을 알리는 확인 글(걸리는 기록이 없으면 빈 글) */
function recalcAsk(f: Rules, from: Rules): string {
  const u = R.used;
  if (!u || !u.students) return "";
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const names = [...GROUPS.filter(([g]) => g !== "alert" && !same(f[g], from[g])).map(([, l]) => l),
    ...(Number(f.note_penalty) !== Number(from.note_penalty) ? ["노트 미흡 감점"] : []),
    ...(f.mock_mode !== from.mock_mode || f.act_mode !== from.act_mode || f.test_mode !== from.test_mode ? ["셈 방식"] : []),
    ...(Number(f.review_n) !== Number(from.review_n) ? ["복습 테스트 횟수"] : [])];
  const alert = !same(f.alert, from.alert);
  if (!names.length && !alert) return "";
  const what = [names.length ? "평가 점수(과목 점수 · 수학 평균 · 과학 평균 · 총점)" : "", alert ? "경보(위험 학생 목록)" : ""].filter(Boolean).join("와 ");
  const where = R.at ? `이 학기(${termName(R.at)})에 이미 기록이 있는 학생 ${u.students}명` : `이 과정에 이미 기록이 있는 ${u.terms}개 학기 · 학생 ${u.students}명`;
  return `바꾼 기준(${[...names, ...(alert ? ["경보 기준"] : [])].join(" · ")})으로 ${where}의 ${what}가 다시 계산됩니다. 지난 평가 · 리포트도 새 기준으로 보입니다. 넣은 기록은 그대로입니다.${hiddenCells(f, from)} 바꿀까요?`;
}
/** 답을 못 받은 저장의 열쇠 — 과정 · 쓸 곳마다 따로(쓸 곳을 바꿔 저장한 것이 앞 쓸 곳 저장의 '저장됐는지 알 수 없습니다' 줄을 걷지 않게) */
const KEYS = new Map<string, LostKeys>();
const lostAt = (c: number | null, at: number): LostKeys => { const k = `${c}|${at}`, x = KEYS.get(k) ?? lostKeys(sendKeys()); KEYS.set(k, x); return x; };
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
  const LOST = lostAt(c, at), more = typedMore(() => R.form), done = SW.start(), wait = SW.now(), body = { course_id: c, ...scope, rules_at: at, ...structuredClone(f), from }; // rules_at: 어느 기준의 저장인지(0 = 과정 공통) — 서버는 보지 않고, 같은 기준이 저장되면 아래 알림을 거두는 데만 쓴다
  try {
    const got = await saveOnce(app, "rules", () => api<{ rules: Rules; own_terms?: number[] }>("rulesSave", { ...body, ...LOST.of(body) })); // 답만 잃고 다시 누르면 서버가 내 앞 저장으로 알아본다
    LOST.done(body);
    rulesChanged();
    if (R.course !== c || R.at !== at) { done(true); return; } // 그사이 과정이나 쓸 곳을 바꿨으면 새 화면을 건드리지 않음(저장은 됨)
    R.rules = got.rules; R.ownTerms = got.own_terms ?? R.ownTerms;
    const left = SW.now() === wait && more(); // 저장하는 동안 더 고친 값은 칸에 남긴다
    if (!left) R.form = structuredClone(R.rules);
    toast(left ? MORE : "저장했습니다.", left ? "warn" : "ok");
    done(true);
  } catch (e) {
    done(false); LOST.lost(body, refused(e));
    if (!isCode(e, "conflict")) { toast(errMsg(e), "bad", { away: true }); return; }
    const said = saidAs("다른 분이 먼저 바꿔 평가·경보 기준이 저장되지 않았습니다. 고친 것은 남아 있지 않으니 다시 고쳐 주세요.", { why: errMsg(e), of: ["course_id", "rules_at"] });
    failHandled("rulesSave"); // 아래가 어느 길로든 창이나 알림으로 말한다 — 위 띠로 또 알리지 않게
    const now = (await api<{ rules: Rules }>("rulesGet", { course_id: c, ...scope }).catch(() => null))?.rules;
    const here = R.course === c && R.at === at;
    // 저장을 기다리다가, 또는 새 기준을 받는 사이에 고친 것을 버리고 떠났으면(남은 고친 것이 없음) 묻지 않고 알린다. 버리고 남은 옛 기준을 새 기준과 견주면 '고친 것'이 되어, 돌아와 [저장]을 누르면 다른 분의 기준이 옛것으로 되돌아갔다(142번). 돌아와 다시 고치던 값이 있으면 아래에서 묻는다
    if (!here || !edited()) { if (here && now) { R.rules = now; R.form = structuredClone(now); clearSaveState("rules"); } toast(said, "bad", { away: true }); return; }
    if (!now) { toast(errMsg(e), "bad"); return; }
    R.rules = now;
    const fresh = await ask("다른 분이 먼저 바꿨습니다",
      `화면을 연 뒤에 ${by(app, now) ? `${by(app, now)} 님이` : "다른 분이"} 평가·경보 기준을 바꿨습니다(${ymdhm(now.updated_at ?? "")}). 바뀐 기준을 불러올까요? [취소]를 누르면 내가 고친 값이 화면에 그대로 남고, 확인한 뒤 다시 [저장]을 누르면 내 값으로 바뀝니다.`,
      "바뀐 기준 불러오기");
    if (R.course !== c) return; // 창이 떠 있는 동안 과정을 바꿨으면 새 과정 화면을 건드리지 않음(L1)
    // 바뀐 기준으로 맞췄으면 내 저장이 없으므로 머리의 '저장 안 됨'도 지운다(4-A 검수 낮음 2)
    if (fresh) { R.form = structuredClone(now); clearSaveState("rules"); }
  } finally { done(false); R.saving = false; app.redraw(); }
}

/** 이름표 한 줄 + 칸은 그 아래 줄(카드 폭) — 이름표가 꺾이지 않게(총괄 사진 판정 12-21 1·2). 카드 차례는 긴 카드 셋(가중치 · 셈 방식 · 경보) 한 줄, 짧은 카드 셋 한 줄 — 한 줄 안 높이가 비슷해 빈 곳이 덜 남게 */
const COL = "flex:1 1 100%;flex-direction:column;align-items:stretch;gap:var(--sp-1)";

/** 고치고 저장하지 않은 기준이 있는가 */
const leftOver = (): boolean => (!!R.form && !!R.rules && JSON.stringify(R.form) !== JSON.stringify(R.rules));
export function rulesMain(app: App): TemplateResult {
  // 학기를 바꾸면 그 학기가 쓰는 기준으로 다시 연다. 고치던 값이 있으면 그대로 둔다(쓸 곳 칸이 어느 기준인지 보여 준다)
  const back = cameBack(SEEN);
  if (R.course !== S.courseId || (R.forTerm !== S.termId && !edited() && !R.saving)) void loadRules(app);
  else if (back && R.rules) void freshRules(app);
  const f = R.rules ? R.form : null; // 화면은 받은 기준(R.rules)으로 가른다 — 받는 중·실패 중에는 고치는 칸·[저장]을 그리지 않음
  const ad = can(app, "scores_weekly", "admin");
  const top = (extra?: Partial<Parameters<typeof head>[0]>) => head({ cond: classCond(app), title: "실전특강 설정", tabs: innerTabs(app, "settings"), tab: "rules", save: saveView(app, "rules", false, leftOver()), ...extra });
  if (!f) return R.rulesErr ? html`${top()}<div class="content">${failHere(R.rulesErr, () => { R.course = 0; R.rulesErr = ""; app.redraw(); })}</div>` : html`${top()}${R.course === S.courseId && R.forTerm === S.termId && R.ownTerms ? html`<div class="content">${scopeCard(app, false)}<div class="loading">불러오는 중…</div></div>` : html`<div class="loading">불러오는 중…</div>`}`;
  const bads = badList(f), badOf = (g: string, k: string) => bads.find(([x, y]) => x === g && y === k);
  // 틀린 칸은 빨간 테두리 · aria-invalid · 그 칸 글(아래 '틀린 칸' 줄과 이어짐)
  // x = 저장하는 값 ÷ 보이는 값(과제 등급은 5점 만점으로 보이고 100점 기준으로 저장 — ×20)
  const n = (o: Record<string, number>, k: string, max: number, step = "1", g = "", x = 1) => { const b = g ? badOf(g, k) : undefined; return html`<input class="sel" style=${`width:80px${b ? ";border-color:var(--bad);outline:2px solid var(--bad);outline-offset:-1px" : ""}`} type="number" min="0" max=${String(max)} step=${step}
    aria-invalid=${b ? "true" : "false"} title=${b ? b[2] : ""} aria-describedby=${b ? "rules-bad-why" : nothing}
    .value=${live(x === 1 ? String(o[k] ?? 0) : hwFive(o[k] ?? 0))} ?disabled=${!ad} @input=${(e: Event) => { if (badNum(e)) return; o[k] = Math.round(Number((e.target as HTMLInputElement).value) * x * 100) / 100; app.redraw(); }}>`; };
  const sum = Math.round(Object.values(f.weights).reduce((a, b) => a + (Number(b) || 0), 0) * 1000) / 1000;
  // 합 100 이 아니면 저장하지 못한다(서버 rulesSave 와 같은 규칙 — 기록표는 비율을 곱해 더한다). 이미 저장된 비율 그대로면 다른 기준은 저장됨
  const kept = !!R.rules && WL.every(([k]) => Number(R.rules!.weights[k]) === Number(f.weights[k]));
  const sumBad = sum !== 100 && !kept, off = sumBad || bads.length > 0;
  return html`${top({ chips: html`<span class="chip">${S.meta?.courses.find((c) => c.id === S.courseId)?.name ?? ""}</span>`,
    primary: ad ? html`${bads.length ? html`<span class="note bad" id="rules-bad-why" role="alert">틀린 칸: ${bads.map(([, , m]) => m).join(" ")}</span>` : sumBad ? html`<span class="note bad" id="rules-sum-why">항목 가중치 합이 100 이어야 저장됩니다(지금 ${sum})</span>` : nothing}<button class="btn pri" ?disabled=${R.saving || off}
      aria-describedby=${bads.length ? "rules-bad-why" : sumBad ? "rules-sum-why" : nothing} @click=${() => void saveRules(app)}>저장</button>` : undefined,
    actions: html`${ad ? html`<button class="btn" ?disabled=${!edited() || R.saving} @click=${() => { if (R.rules) R.form = structuredClone(R.rules); app.redraw(); }}>고친 것 버리기</button>` : nothing}${classLogButton(app, "rules", () => reloadRules(app, R.at))}` })}
  <div class="content">${scopeCard(app, ad)}<div class="rules" style="grid-template-columns:repeat(auto-fit,minmax(min(420px,100%),1fr))">
    <div class="card"><div class="ch"><b>항목 가중치</b><span class=${sum === 100 ? "note" : "note bad"}>합 ${sum}${sum === 100 ? "" : " — 100 이어야 함"}</span></div><div class="cb rl">
      ${WL.map(([k, l]) => html`<label>${wlName(f, k, l)}${n(f.weights, k, 100, "1", "weights")}</label>`)}</div></div>
    ${modeCard(app, f, ad)}
    <div class="card"><div class="ch"><b>경보 기준</b></div><div class="cb rl">${AL.map(([k, l, u]) => html`<label style=${COL}><span style="white-space:nowrap">${l}</span><span style="display:flex;align-items:center;gap:var(--sp-2);white-space:nowrap">${n(f.alert, k, 100, "1", "alert")}${u}</span></label>`)}</div></div>
    <div class="card"><div class="ch"><b>총점 비율</b><span class="note">${EV} 종합은 그 시험의 환산 비율을 씀(처음 값은 200점 만점)</span></div><div class="cb rl">
      ${["수학", "과학"].map((k) => html`<label>${k}${n(f.cat_weights, k, 100, "1", "cat_weights")}</label>`)}</div></div>
    <div class="card"><div class="ch"><b>과제 등급 → 점수</b><span class="note">5점 만점</span></div><div class="cb rl">${["A", "B", "C", "D"].map((k) => html`<label>${k}${n(f.hw_scale, k, 5, "0.5", "hw_scale", 20)}</label>`)}</div></div>
    <div class="card"><div class="ch"><b>노트 미흡 감점</b></div><div class="cb rl"><label>1회당${n(f as unknown as Record<string, number>, "note_penalty", 20, "0.5", "note_penalty")}점</label></div></div>
    ${f.points ? html`<div class="card" data-card="points" style="grid-column:1/-1"><div class="ch"><b>감점 · 가점</b><span class="note">감점은 100점에서 뺌 · ${f.act_mode === "grade" ? "발표는 넣은 값(0~5점)의 평균" : "발표는 0점에서 더함(100까지)"}</span></div><div class="cb rl">${PL.map(([k, , l, u]) => html`<label>${l}${k === "act" && f.act_mode === "grade" ? "(0~5점 평균이면 안 씀)" : ""}${n(f.points!, k, 100, "0.5", "points")}${u}</label>`)}</div></div>` : nothing}
  </div>
  <div class="note" style="margin-top:10px">위 기준은 [저장]을 눌러야 적용됩니다 · ${R.rules?.updated_at ? html`마지막 저장 ${nw(ymdhm(R.rules.updated_at))}${by(app, R.rules) ? ` · ${by(app, R.rules)}` : ""}` : "아직 저장한 적 없음(기본값)"} · 셈 규칙은 위 [사용 안내]${ad ? "" : " · 보기 전용(평가 관리 권한 없음)"}</div>
  ${termMockCard(app, ad)}
</div>`;
}

/** 셈 방식(짜임 글 4-8): 과정 공통 또는 학기마다 고른다. 맨 위 것이 기본(구성 정리 방식, 항목 186), 셋을 모두 아래 것으로 두면 엑셀 기록표 방식(빈 발표 · 모의 0점). 위 [저장]으로 다른 기준과 한 번에 적용 */
function modeCard(app: App, f: Rules, ad: boolean): TemplateResult {
  const sel = (k: "mock_mode" | "act_mode" | "test_mode", label: string, opts: [string, string][]) => html`<label style=${COL}><span style="white-space:nowrap">${label}</span><select class="sel" style="width:100%;max-width:none" ?disabled=${!ad} aria-label=${label}
    @change=${(e: Event) => { f[k] = (e.target as HTMLSelectElement).value; app.redraw(); }}>${opts.map(([v, l]) => html`<option value=${v} .selected=${live(f[k] === v)}>${l}</option>`)}</select></label>`;
  return html`<div class="card"><div class="ch"><b>셈 방식</b><span class="note">${R.at ? "이 학기만" : "과정 공통"}</span></div><div class="cb rl">
    ${sel("mock_mode", `${EV} 몫`, [["subject", "과목마다(그 과목 원점수 ÷ 만점)"], ["avg", "회 환산 평균(모든 과목 같은 값)"]])}
    ${sel("act_mode", ACT_WORD, [["count", `발표 1회 +${f.points?.act ?? PT_DEF.act}점(100까지)`], ["grade", "넣은 값(0~5점)의 평균 × 20"]])}
    ${sel("test_mode", "테스트", [["week", "위클리테스트(수업마다 점수 칸)"], ["review", "복습 테스트와 주간 테스트를 함께 평균"]])}
    ${f.test_mode === "review" ? html`<label style="white-space:nowrap">복습 테스트 횟수<input class="sel" style="width:80px" type="number" min="1" max="20" step="1" .value=${live(String(f.review_n ?? 2))} ?disabled=${!ad}
      @input=${(e: Event) => { if (badNum(e)) return; f.review_n = Number((e.target as HTMLInputElement).value); app.redraw(); }}>회</label>` : nothing}
    <p class="note" style="margin:0;flex:1 1 100%" data-testid="blank-how">${sheetWay(f) ? "빈 항목: 발표 · 모의고사는 0점으로 셈(엑셀 기록표 방식), 안 본 테스트는 빼고 남은 비율로 셈" : "빈 항목: 테스트 · 모의고사가 비면 빼고 남은 비율로 셈"}</p></div></div>`;
}

/** 평가 · 리포트에 드는 모의고사: 시험 목록과 석차 기준(점수·커트라인은 모의고사에서 넣음) */
function termMockCard(app: App, ad: boolean): TemplateResult {
  return html`<div class="card" style="margin-top:12px"><div class="ch"><b>평가 · 리포트에 드는 모의고사</b>
    <span class="note">${S.meta?.courses.find((c) => c.id === S.courseId)?.name ?? ""} · ${ad ? "석차 기준은 고르면 바로 바뀜" : "보기 전용(관리 권한이 바꿈)"}</span></div>
    <div class="cb">${mockPick(app)}
    <div class="note" style="margin-top:8px">시험 날(시행일)·점수·만점·커트라인은 <a href=${href(app.ws, "mock")}>모의고사</a>에서 넣습니다.</div></div></div>`;
}
