// 실전특강 › 학생·반편성 › [담임] 탭(항목 175 — 지금 사이트의 '교사별 담당 학생'): 선생님 단추(전체 + 선생님마다 담임 수) · 고른 선생님의 담임 학생 표
//   (모의고사 두 시험 합계 석차 · 학생 · 반 · 센터 · 앞 시험 · 뒤 시험 · 합계) · [담임 차례로 나눠 주기] 창(규칙 넷을 창 안에 글로, 미리보기 → [적용], 덮어쓰기 확인).
//   학생과 지금 담임은 반편성 명단(S.roster)을 그대로 쓴다 — 반편성 줄의 담임 칸에서 한 명씩 바꾼 것이 바로 보인다.
//   점수 · 강사 · 시험 목록은 서버 homeroomList(모의고사 열람 권한이 있을 때만 점수). 돌려 맡기는 homeroomRotate(서버가 차례를 셈 — lib/class_homeroom.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { fix1 as f1 } from "../../shared/core/round1";
import { behind } from "../../shared/ui/behind";
import { ask, errMsg, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import type { App } from "../../shell/app";
import { can, centersOf } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { cameBack, newSeen } from "../../shell/fresh";
import { classCond } from "./cond";
import { classCols, classes, loadRoster, S, staffName, termName, terms } from "./state";
import { rosterViews } from "./nextsem";
import { kidCol, schoolTd } from "./kid_name";
import { type ColSort, colSorted, colTh } from "./col_sort";
import { href } from "../../shared/core/route";
import { SEL_LONG } from "./syllabus";

interface HStaff { id: string; name: string; title: string; active: boolean; tt: string[] }
interface HExam { id: number; school_year: number; round: number; title: string; date: string | null }
interface HScore { student_id: string; a: number; b: number; sum: number; rk: number }
/** bad = 합계를 셀 수 없는 까닭(환산 비율이 잘못된 시험) */
interface HPair { a: HExam; b: HExam; max: number; /** 앞 · 뒤 시험의 환산 만점 */ full: [number, number]; bad?: string; rows: HScore[] }
interface HList { staff: HStaff[]; rotate_why: string; mock: { exams: HExam[]; pair: HPair | null } | null }
interface RotRow { student_id: string; staff_id: string; order: number; before: string | null; a?: number; b?: number; sum?: number }
interface RotResp { rows: RotRow[]; changed: number; overwrite: number; /** 앞 학기에서 이어받던 분 그대로 이 학기에 적는 학생 */ keep: number; /** 미리 본 뒤 담임이나 점수가 달라져 적용하지 않음 */ stale?: boolean; a: HExam; b: HExam }

/** 탭 상태: key = 과정 · 고른 두 시험(바뀌면 다시 받음). pick = 고른 선생님(""= 전체 · "none" = 담임 없음) */
const H = { key: "", /** 받은 자료의 과정 · 학기(앞 학기 것이면 쓰지 않음) */ at: "", loading: false, err: "", data: null as HList | null, ea: 0, eb: 0, pick: "" };
/** 학생 표의 칸 머리 정렬. 처음 = 합계 석차 차례(점수가 없는 학생은 뒤에 이름순) */
const HS: ColSort = { by: "", desc: false, home: true };
const RULES = [
  "① 맡을 선생님과 차례는 아래에서 고릅니다(처음 = 고른 학기 시간표에 칸이 있는 선생님, 이름순). 끌거나 [위로]·[아래로]로 차례를 바꿉니다.",
  "② 고른 모의고사 두 시험(앞 시험 · 뒤 시험)의 환산 총점 합계가 높은 학생부터 차례를 매깁니다. 한 시험이라도 점수가 없는 학생은 맨 뒤에 이름순입니다.",
  "③ 합계가 같으면 뒤 시험 점수가 높은 학생이 먼저, 그래도 같으면 이름순입니다.",
  "④ 차례대로 선생님 1 → 2 → … → 마지막 → 다시 1 처럼 한 명씩 나눠 줍니다. 적용한 뒤에도 [지금 반] 표의 학생 담임 칸에서 한 명씩 바꿀 수 있습니다.",
];
/** [담임 차례로 나눠 주기]가 잠긴 까닭(모의고사 시험이 둘 없을 때) — 한 명씩 손으로 정하는 길도 같이 */
const NO_PAIR = "모의고사 시험이 둘 있어야 차례로 나눠 줄 수 있습니다 — 모의고사 › 시험 목록에서 만듭니다. 그 전에도 [지금 반] 표의 학생 담임 칸에서 한 명씩 정할 수 있습니다.";
/** 종합 반영을 켠 시험이 둘보다 적어 처음 고를 두 시험이 없을 때(시험은 둘 이상) */
const PICK_TWO = "모의 종합 반영을 켠 모의고사가 둘보다 적습니다. 위에서 앞 시험 · 뒤 시험을 직접 고르면 합계를 보고 차례로 나눠 줄 수 있습니다.";
const pt = (v: number) => f1(v).replace(/\.0$/, "");
/** 두 시험의 만점이 다르면 한 줄(합계는 점수를 그대로 더한 것이라 만점이 큰 시험이 더 크게 든다) */
const fullDiff = (p: HPair | null) => p && !p.bad && pt(p.full[0]) !== pt(p.full[1])
  ? html`<p class="note" data-testid="hr-full-diff" style="margin:0 0 var(--sp-2)"><b>두 시험의 만점이 다릅니다:</b> 앞 시험 ${pt(p.full[0])}점 · 뒤 시험 ${pt(p.full[1])}점. 합계는 두 점수를 그대로 더한 것입니다.</p>` : nothing;
const exLabel = (e: HExam) => `${e.school_year} ${e.round}차 · ${e.title}`;

/** 받은 자료의 열쇠: '맡은 반 · 과목'이 고른 학기 것이라 학기도 든다 */
const keyOf = (at = `${S.courseId}:${S.termId}`) => `${at}:${H.ea}:${H.eb}`;
const SEEN = newSeen();
let no = 0; // 요청 번호 — 답이 오기 전에 시험 · 학기를 또 바꾸면 늦게 온 앞 답은 버린다
async function load(app: App, key: string): Promise<void> {
  const me = ++no, at = key.split(":").slice(0, 2).join(":");
  H.key = key; H.loading = true; H.err = "";
  try {
    const d = await api<HList>("homeroomList", { course_id: S.courseId, term_id: S.termId || undefined, ...(H.ea && H.eb ? { exam_a: H.ea, exam_b: H.eb } : {}) });
    if (me !== no) return;
    H.data = d; H.at = at;
    if (d.mock?.pair) { H.ea = d.mock.pair.a.id; H.eb = d.mock.pair.b.id; H.key = keyOf(at); }
  } catch (e) { if (me !== no) return; H.err = errMsg(e); }
  H.loading = false;
  app.redraw();
}

/** 다시 들어왔을 때: 보이던 표를 둔 채 같은 두 시험으로 새로 받는다 */
async function freshList(app: App): Promise<void> {
  const me = ++no, key = H.key;
  const d = await behind(() => api<HList>("homeroomList", { course_id: S.courseId, term_id: S.termId || undefined, ...(H.ea && H.eb ? { exam_a: H.ea, exam_b: H.eb } : {}) }), () => me === no && H.key === key);
  if (d) { H.data = d; H.err = ""; app.redraw(); }
}

export function homeroomMain(app: App): TemplateResult {
  const key = keyOf();
  const back = cameBack(SEEN);
  if (H.key !== key || (back && !H.data && !H.loading)) void load(app, key); else if (back && !H.loading) void freshList(app); // 다시 들어올 때마다: 그사이 다른 분이 바꾼 시험 점수 · 선생님 칸
  const d = H.at === `${S.courseId}:${S.termId}` ? H.data : null, mock = d?.mock ?? null;
  const exams = mock?.exams ?? [];
  // 같은 시험을 둘 다 고르면 두 칸을 맞바꾼다(서로 다른 두 시험만 합계를 낸다)
  const setEx = (k: "ea" | "eb", v: string) => { const o = k === "ea" ? "eb" : "ea"; if (Number(v) === H[o]) H[o] = H[k]; H[k] = Number(v); app.redraw(); };
  // 폭은 가장 긴 시험 이름대로(원장님 12-24 — 152px 고정이라 이름이 잘렸다). 한 줄에 안 들어가면 다음 줄로
  const exSel = (k: "ea" | "eb", label: string) => cf(html`<select class="sel fit" style=${SEL_LONG} aria-label=${label} @change=${(e: Event) => setEx(k, (e.target as HTMLSelectElement).value)}>
    ${H[k] ? nothing : html`<option value="0" .selected=${live(true)}>시험 고르기</option>`}${exams.map((x) => html`<option value=${String(x.id)} .selected=${live(H[k] === x.id)}>${exLabel(x)}</option>`)}</select>`, label);
  const pair = mock?.pair ?? null, wait = H.loading && !!pair && (pair.a.id !== H.ea || pair.b.id !== H.eb); // 바꾼 시험의 점수가 아직 안 옴
  const act = (S.roster ?? []).filter((r) => r.status === "active" && !r.drop_here); // 고른 학기에서 빠진 학생은 세지 않음(서버 students 와 같음)
  const cnt = (id: string | null) => act.filter((r) => (r.homeroom_staff_id ?? null) === id).length;
  // 담임 고르기: 담임 학생이 있거나 시간표에 칸이 있는 선생님(이름순) + 담임 없는 학생
  const teachers = (d?.staff ?? []).filter((t) => t.tt.length || cnt(t.id) > 0), none = cnt(null);
  if (d && S.roster && H.pick && H.pick !== "none" && !teachers.some((t) => t.id === H.pick)) H.pick = "";
  const opt = (k: string, label: string, n: number) => html`<option value=${k} .selected=${live(H.pick === k)}>${label} · 학생 ${n}명</option>`;
  const who = d && S.roster ? cf(html`<select class="sel fit" style=${SEL_LONG} aria-label="담임 고르기" @change=${(e: Event) => { H.pick = (e.target as HTMLSelectElement).value; app.redraw(); }}>
    ${opt("", "전체", act.length)}${teachers.map((x) => opt(x.id, x.name, cnt(x.id)))}${none ? opt("none", "담임 없음", none) : nothing}</select>`, "담임") : nothing;
  const cond = classCond(app, {
    lead: rosterViews(app, "home"),
    summary: pair ? `${pair.a.round}차 + ${pair.b.round}차 합계` : "담임",
    body: html`${who}${exams.length > 1 ? html`${exSel("ea", "앞 시험")}${exSel("eb", "뒤 시험")}` : nothing}`,
  });
  const why = d?.rotate_why ?? "";
  const ed = can(app, "class", "editor");
  // 모의고사 시험이 둘 없으면 단추를 잠근 채 보이고 까닭을 단추 아래 한 줄로(실전특강 걷기 12-22 총괄 결정 — 전에는 단추가 아예 안 보여 새 과정에서 찾지 못함)
  const noPair = !!(ed && d && !why && mock && !pair), off = noPair ? exams.length > 1 ? PICK_TWO : NO_PAIR : pair?.bad ?? "";
  const hd = head({ cond, title: "학생·반편성",
    primary: ed && d && !why && pair && !off ? html`<button class="btn pri" ?disabled=${wait} title=${wait ? "고른 시험의 점수를 불러오는 중입니다." : nothing} @click=${() => rotateDialog(app, d, pair)}>담임 차례로 나눠 주기</button>`
      : ed && d && !why && off ? html`<button class="btn pri" disabled aria-describedby="hr-rotate-why" title=${off}>담임 차례로 나눠 주기</button>` : undefined });
  if (H.err) return html`${hd}<div class="content">${failHere(H.err, () => { H.key = ""; H.err = ""; app.redraw(); })}</div>`;
  if (!d || !S.roster) return html`${hd}<div class="loading">불러오는 중…</div>`;

  const cn = (id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "";
  const sc = new Map((pair?.rows ?? []).map((r) => [r.student_id, r]));
  /** 머리 칸의 만점: 앞 시험 · 뒤 시험의 환산 총점, 합계는 둘을 더한 것 */
  const full = (n: 0 | 1 | 2) => (pair && !pair.bad ? ` (${pt(n === 2 ? pair.max : pair.full[n])}점)` : "");
  const list = act.filter((r) => !H.pick || (H.pick === "none" ? !r.homeroom_staff_id : r.homeroom_staff_id === H.pick))
    .sort((x, y) => { const a = sc.get(x.student_id), b = sc.get(y.student_id);
      return a && b ? a.rk - b.rk || b.b - a.b || x.name.localeCompare(y.name, "ko") : a ? -1 : b ? 1 : x.name.localeCompare(y.name, "ko"); });
  const cc = classCols();
  const val = (r: (typeof list)[number], by: string): string | number | null | undefined => { const s = sc.get(r.student_id); return by === "rk" ? s?.rk : by === "a" ? s?.a : by === "b" ? s?.b : by === "sum" ? s?.sum
    : by === "center" ? cn(r.center_id) : by === "class" || by === "sci" ? cc.find((c) => c.by === by)?.at(r) : staffN(r.homeroom_staff_id); };
  const th = (by: string, label: string, cls = "c") => colTh(HS, by, label, app.redraw, cls, ["a", "b", "sum"].includes(by)); // 점수 셋은 높은 것부터
  const t = teachers.find((x) => x.id === H.pick);
  const byCls = classes().map((c) => [c.short || c.name, list.filter((r) => r.class_id === c.id).length] as const).filter(([, n]) => n > 0);
  const title = H.pick === "" ? `전체 · 수강 중 ${act.length}명` : H.pick === "none" ? `담임 없음 · ${list.length}명`
    : `${t?.name ?? ""} 선생님${t?.tt.length ? ` · ${t.tt.join(", ")}` : ""} · 학생 ${list.length}명${byCls.length ? ` (${byCls.map(([k, n]) => `${k} ${n}`).join(" · ")})` : ""}`;
  const staffN = (id: string | null) => d.staff.find((x) => x.id === id)?.name ?? "";
  return html`${hd}
  <div class="content">
    ${classHomeroomLine(app)}
    ${off ? html`<p class="note" id="hr-rotate-why" data-testid="hr-rotate-why" style="margin:0 0 var(--sp-2)">${off}</p>` : nothing}
    <div class="card"><div class="ch"><h3 data-hr-title>${title}</h3></div><div class="cb">
      ${fullDiff(pair)}${list.length ? html`<div class="tbox"><table class="t" aria-label="담임 학생 목록"><thead><tr>${th("rk", "합계 석차")}${th("name", "학생", "")}${th("center", "센터")}${th("school", "학교")}${cc.map((c) => th(c.by, c.label))}
        ${th("a", `앞 시험${full(0)}`)}${th("b", `뒤 시험${full(1)}`)}${th("sum", `합계${full(2)}`)}${H.pick === "" ? th("staff", "학생 담임") : nothing}</tr></thead>
        <tbody>${colSorted(HS, list, val).map((r) => { const s = sc.get(r.student_id); return html`<tr><td class="c num">${s ? s.rk : "-"}</td><td>${kidCol(r)}</td><td class="c">${cn(r.center_id) || "-"}</td>${schoolTd(r.student_id, "c")}
          ${cc.map((c) => html`<td class="c">${c.text(r) || "미배정"}</td>`)}<td class="c num">${f1(s?.a)}</td><td class="c num">${f1(s?.b)}</td><td class="c num">${f1(s?.sum)}</td>${H.pick === "" ? html`<td class="c">${staffN(r.homeroom_staff_id) || "-"}</td>` : nothing}</tr>`; })}</tbody></table></div>`
        : html`<div class="empty">이 선생님이 맡은 학생이 없습니다.</div>`}
    </div></div>
    <div class="note" style="margin-top:var(--sp-2)">담당 학생은 추후 반편성 후 다시 배정될 수 있습니다. 한 명씩 바꾸기는 [지금 반] 표의 학생 담임 칸에서 합니다.
      ${!mock ? " 모의고사 점수는 모의고사 열람 권한이 있는 분에게만 보입니다." : !pair && !noPair ? exams.length > 1 ? " 위에서 앞 시험 · 뒤 시험을 고르면 합계를 봅니다." : " 모의고사 시험이 둘 이상 있어야 합계를 봅니다." : ""}${ed && why ? ` ${why}` : ""}</div>
  </div>`;
}

/** 반 담임(반마다 한 명 — 실전특강 설정 › 반 [고치기]에서만 고침) 보기 한 줄 + 고치는 곳으로 가는 길. 학생·반편성 두 탭 위에(찾기 시험 A45:
 *  가1반 담임을 정하려던 분이 학생마다 담임 칸 · 담임 탭을 먼저 열었다). 학생 담임(학생마다 · 차례로 나눠 주기)은 다른 것이라 그대로 */
export function classHomeroomLine(app: App): TemplateResult {
  const ks = classes();
  if (!ks.length) return html``;
  const list = ks.map((c) => `${c.short || c.name} ${staffName(c.homeroom_staff_id ?? "") || "정하지 않음"}`).join(" · ");
  return html`<p class="note" data-testid="class-homeroom" style="margin:0 0 var(--sp-2)">반 담임${terms().length > 1 && S.termId ? `(${termName(S.termId)})` : ""}: ${list}.
    ${can(app, "class", "admin") ? html`<a class="lnk" href=${href(app.ws, "class", String(S.termId), "setup")}>반 담임 고치기(실전특강 설정 › 반)</a>` : "반 담임은 실전특강 설정에서 관리 권한이 있는 분이 정합니다."}
    아래 학생 담임은 학생마다 따로 정하는 담임입니다.${terms().length > 1 && S.termId ? !(S.roster ?? []).some((r) => r.home_inh && r.homeroom_staff_id) ? " 반 담임을 따로 적지 않은 학기는 바로 앞 학기 반 담임을 이어받습니다." : " 담임을 따로 적지 않은 학기는 바로 앞 학기 담임을 이어받습니다(이름 앞 ↳). 같은 분을 고르면 이 학기 담임으로 정해집니다." : ""}</p>`;
}

/** 담임 고르기의 첫 줄: 보는 학기에 따로 적지 않아 앞 학기 담임을 이어받는 중. 같은 분을 다시 고르면 이 학기에 적힌다(이 줄이 없으면 이미 고른 이름이라 다시 고를 수 없음) */
export const INH = "inh";
//   short = 표의 칸: 이름 앞 ↳ 만(글까지 넣으면 칸이 넓어져 1280 에서 메모 칸이 가려짐) — 뜻은 표 위 한 줄(classHomeroomLine)과 칸의 title. 이어받을 분이 없으면 ↳ 도 그 줄도 없이 "없음"
export const inhOption = (id: string | null, short = false): TemplateResult => html`<option value=${INH} selected disabled hidden>${short && id ? "↳ " : ""}${staffName(id ?? "") || "없음"}${short ? "" : " (이어받음)"}</option>`;

/** [담임 차례로 나눠 주기] 창: 선생님 고르기(체크) · 차례(끌기 · [위로]·[아래로]) · 규칙 넷 · [미리보기] → [적용](이미 담임이 있는 학생이 바뀌면 확인 창) */
function rotateDialog(app: App, d: HList, pair: HPair): void {
  const order = [...d.staff].sort((a, b) => a.name.localeCompare(b.name, "ko")).filter((t) => t.active || t.tt.length).map((t) => t.id);
  const on = new Set(order.filter((id) => d.staff.find((t) => t.id === id)!.tt.length));
  if (!on.size) order.forEach((id) => on.add(id));
  const st = { busy: false, stale: false, prev: null as RotResp | null, drag: -1 };
  const nm = (id: string | null) => d.staff.find((t) => t.id === id)?.name ?? "";
  /** 이 화면을 연 뒤 다른 분이 넣은 학생이 나뉘면 명단을 다시 받아 이름을 보인다(없으면 누구인지 모르고 적용하게 됨 — 셋째 길 걷기 01-02) */
  const known = async (r: RotResp) => { const ids = new Set((S.roster ?? []).map((x) => x.student_id)); if (r.rows.some((x) => !ids.has(x.student_id))) await loadRoster(app, S.courseId); };
  const touch = (redraw: () => void) => { st.prev = null; st.stale = false; redraw(); };
  const move = (i: number, j: number, redraw: () => void) => { if (j < 0 || j >= order.length || i === j) return; const [x] = order.splice(i, 1); order.splice(j, 0, x); touch(redraw); };
  const body = () => ({ course_id: S.courseId, term_id: S.termId || undefined, exam_a: pair.a.id, exam_b: pair.b.id, staff_ids: order.filter((id) => on.has(id)) });
  const preview = async (redraw: () => void) => {
    st.busy = true; st.stale = false; redraw();
    try { const r = await api<RotResp>("homeroomRotate", { ...body(), apply: false }); await known(r); st.prev = r; } catch (e) { toast(errMsg(e), "bad"); }
    st.busy = false; redraw();
  };
  const apply = async (close: () => void, redraw: () => void) => {
    const p = st.prev;
    if (!p) return;
    if (p.overwrite > 0 && !(await ask("담임 덮어쓰기", `이미 담임이 있는 학생 ${p.overwrite}명의 담임이 바뀝니다(모두 ${p.changed}명 바뀜). 적용할까요? 바뀐 내역에 남습니다.`, "적용"))) return;
    st.busy = true; redraw();
    try {
      const r = await api<RotResp>("homeroomRotate", { ...body(), apply: true, seen: p.rows.map((r) => [r.student_id, r.before, r.staff_id]) });
      if (r.stale) { st.prev = r; st.stale = true; st.busy = false; redraw(); await loadRoster(app, S.courseId); redraw(); return; }
      toast(`담임을 정했습니다(${r.changed}명 바뀜).`, "ok"); close();
      H.key = ""; await loadRoster(app, S.courseId);
    } catch (e) { toast(errMsg(e), "bad"); st.busy = false; redraw(); }
  };
  openDialog("담임 차례로 나눠 주기", (close, redraw) => {
    const picked = order.filter((id) => on.has(id)), stu = new Map((S.roster ?? []).map((r) => [r.student_id, r]));
    const per = st.prev ? picked.map((id) => [nm(id), st.prev!.rows.filter((r) => r.staff_id === id).length] as const) : [];
    return html`<div class="db">
    <div class="note" data-rules style="display:grid;gap:var(--sp-1);margin-bottom:var(--sp-3)">${RULES.map((x) => html`<div>${x}</div>`)}</div>
    <div class="note" style="margin-bottom:var(--sp-2)">앞 시험 = ${exLabel(pair.a)} · 뒤 시험 = ${exLabel(pair.b)} (조건 줄에서 바꿉니다)</div>
    <div class="note" data-testid="hr-all" style="margin-bottom:var(--sp-2)">화면에서 고른 담임과 상관없이 수강 중인 학생 전체를 나눕니다.</div>
    ${fullDiff(pair)}
    <ol aria-label="맡을 선생님 차례" style="list-style:none;margin:0;padding:0;display:grid;gap:var(--sp-1)">${order.map((id, i) => { const t = d.staff.find((x) => x.id === id)!; return html`
      <li draggable="true" data-staff=${id} style="display:flex;align-items:center;gap:var(--sp-2);padding:var(--sp-1) var(--sp-2);border:1px solid var(--line);border-radius:var(--r-s);cursor:grab"
        @dragstart=${() => { st.drag = i; }} @dragover=${(e: DragEvent) => e.preventDefault()} @drop=${(e: DragEvent) => { e.preventDefault(); move(st.drag, i, redraw); st.drag = -1; }}>
        <span class="num" style="width:24px;text-align:right">${on.has(id) ? picked.indexOf(id) + 1 : ""}</span>
        <label style="display:flex;gap:var(--sp-1);align-items:center;flex:1;min-width:0"><input type="checkbox" .checked=${live(on.has(id))} aria-label=${`${t.name} 맡기`}
          @change=${(e: Event) => { if ((e.target as HTMLInputElement).checked) on.add(id); else on.delete(id); touch(redraw); }}>
          <span>${t.name}${t.title ? ` (${t.title})` : ""}</span><small class="note">${t.tt.join(", ")}</small></label>
        <button type="button" class="btn sm" aria-label=${`${t.name} 위로`} ?disabled=${i === 0} @click=${() => move(i, i - 1, redraw)}>위로</button>
        <button type="button" class="btn sm" aria-label=${`${t.name} 아래로`} ?disabled=${i === order.length - 1} @click=${() => move(i, i + 1, redraw)}>아래로</button></li>`; })}</ol>
    ${st.stale ? html`<div class="callout al-in" role="alert" data-testid="hr-stale" style="margin-top:var(--sp-3)">미리 본 뒤에 담임이나 점수가 달라져 적용하지 않았습니다. 아래는 지금 값으로 다시 만든 미리 보기입니다. 확인하고 다시 적용하세요.</div>` : nothing}
    ${st.prev ? html`<div style="margin-top:var(--sp-3)"><div class="note" data-preview-sum>미리 보기: ${per.map(([n, k]) => `${n} ${k}명`).join(" · ")} — 바뀌는 학생 ${st.prev.changed}명(이미 담임이 있던 학생 ${st.prev.overwrite}명)${st.prev.keep ? ` · 이어받은 담임 그대로 이 학기에 적는 학생 ${st.prev.keep}명` : ""}</div>
      <div class="tbox" style="max-height:280px;overflow:auto"><table class="t" aria-label="나눠 주기 미리 보기"><thead><tr><th class="c">차례</th><th>학생</th><th class="c">학교</th>${classCols().map((c) => html`<th class="c">${c.label}</th>`)}<th class="c">합계</th><th class="c">지금 담임</th><th class="c">새 담임</th></tr></thead>
      <tbody>${st.prev.rows.map((r) => { const s = stu.get(r.student_id); return html`<tr><td class="c num">${r.order}</td><td>${s ? kidCol(s) : "-"}</td>${schoolTd(r.student_id, "c")}${classCols().map((c) => html`<td class="c">${(s && c.text(s)) || "-"}</td>`)}
        <td class="c num">${f1(r.sum)}</td><td class="c">${nm(r.before) || "-"}</td><td class="c" style=${r.before !== r.staff_id ? "font-weight:700" : ""}>${nm(r.staff_id)}</td></tr>`; })}</tbody></table></div></div>` : nothing}
  </div><div class="df"><span class="note">${picked.length}명 고름</span><div class="sp"></div><button class="btn" @click=${close}>취소</button>
    <button class="btn" ?disabled=${!picked.length || st.busy} @click=${() => preview(redraw)}>미리 보기</button>
    <button class="btn pri" ?disabled=${!st.prev || st.busy} @click=${() => apply(close, redraw)}>적용</button></div>`;
  }, { size: "l", leave: savingLeave(() => st.busy), lock: () => st.busy });
}
