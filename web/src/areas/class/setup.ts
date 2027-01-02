// 수업: 설정(관리 권한) — 과정·학기·과목(수학/과학 — 그림 글자 칸은 화면에서 뺌, 이미 든 값은 그대로 둠 · 원장님 12-18)·반(이름·약어·순서·담임 강사). 지우면 쓰인 곳이 있을 때 숨김. 강사는 관리 › 센터·학교·강사.
// 네 카드(과정·학기·과목·반)는 같은 꼴의 표 — 줄 끝 [고치기]로 고치는 창. 반은 묶인 자료 건수(학생·시간표·진도·성적·조치)를 쓰임 칸과 지우기 확인 창에 보여 주고, 올리기 · 내리기 칸의 [위로] · [아래로]로 순서를 바꾼다.
// 이미 있는 항목을 고치면 바뀐 칸만 칸 저장(setupCell + from) — 그사이 다른 분이 같은 칸을 바꿨으면 충돌 창. 만들기·삭제는 그대로 classSetup.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { josa } from "../../shared/core/josa";
import { go, href, onlyHere, parseRoute, replaceHash } from "../../shared/core/route";
import { lostKeys, type LostKeys, sendKeys } from "../../shared/core/resend";
import { lostOr } from "./rowbase";
import { refused } from "../../shared/ui/save_state";
import { ask, errMsg, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import { longCells } from "../../shared/ui/long_cells";
import { failHere } from "../../shared/ui/net";
import { pressEnd } from "../../shared/ui/leave_wait";
import { type App, can } from "../../shell/app";
import { head } from "../../shell/layout";
import { cameBack, newSeen } from "../../shell/fresh";
import { badDates, classes, className, hereAt, type Klass, loadMeta, type Meta, metaDirty, S, setMeta, staffName, subjects, termName, terms } from "./state";
import { classCond, pickTerm } from "./cond";
import { guideTextsCard, letterTextsCard } from "./syllabus";
import { linksCard } from "./links";
import { inhOption } from "./homeroom";
import { innerTabs } from "./inner";
import { sameSubj, subjKey } from "../../shared/core/subject_name";
import { classLogButton, conflictAsk, isCode, saveErr, saveOnce, saveView } from "./log";

/** students = 수강 중(있으면 숨기기도 서버가 막음), left = 그만둔 학생 */
interface Usage { id: number; students: number; left: number; slots: number; sessions: number; curriculum: number; records: number; followups: number; other?: number }
/** 학기 · 과목에 묶인 것(서버 lib/class_usage.ts — 지우면 함께 사라지는 줄). 배포 전 서버면 없음 */
interface Bound { id: number; n: number; text: string }
/** 학기에 이은 모의고사에 있는 영역 이름(서버 lib/class_usage.ts termAreas) */
interface Area { term_id: number; cat: string; area: string }
/** err = 쓰임 수 읽기 실패 — 반 목록 자리에 까닭과 [다시 시도](항목 117 누름 점검: 알림만 뜨고 다시 받을 길이 없었다) */
const U = { course: 0, rows: [] as Usage[], terms: [] as Bound[], subjects: [] as Bound[], areas: [] as Area[], ok: false, err: "" };
const SEEN = newSeen();
async function loadUsage(app: App): Promise<void> {
  // 과정을 빨리 바꾸면 늦게 온 앞 과정의 쓰임 수는 버린다(앞 과정 숫자로 새 과정 반을 숨기거나 지우는 판단을 하지 않게)
  const c = S.courseId;
  U.course = c; U.err = "";
  try { const r = await api<{ usage: Usage[]; terms?: Bound[]; subjects?: Bound[]; areas?: Area[] }>("classUsage", { course_id: c }); if (U.course !== c) return; U.rows = r.usage; U.terms = r.terms ?? []; U.subjects = r.subjects ?? []; U.areas = r.areas ?? []; U.ok = true; }
  catch (e) { if (U.course !== c) return; U.rows = []; U.terms = []; U.subjects = []; U.areas = []; U.ok = false; U.err = errMsg(e); }
  app.redraw();
}
const usageOf = (id: unknown) => U.rows.find((u) => u.id === id);
const usageText = (u: Usage | undefined) => !u ? "" : [u.students && `학생 ${u.students}명`, u.left && `그만둔 학생 ${u.left}명`, (u.slots + u.sessions) && `시간표 ${u.slots + u.sessions}칸`,
  u.curriculum && `진도 ${u.curriculum}칸`, u.records && `성적 ${u.records}건`, u.followups && `조치 ${u.followups}건`, u.other && `반 이동 · 다음 학기 자리 · 복습 점수 · 특이사항 ${u.other}건`].filter(Boolean).join(" · ");
const usedAny = (u: Usage | undefined) => !!u && u.students + u.left + u.slots + u.sessions + u.curriculum + u.records + u.followups + (u.other ?? 0) > 0;

/** 수강 중 학생이 남은 반: 삭제하거나 숨기지 못한다고 알리고 반편성으로 가는 길을 준다(제목은 누른 일에 맞춰: 삭제 / 숨기기) */
async function toRoster(app: App, msg: string, close?: () => void, what: "삭제" | "숨기기" = "숨기기"): Promise<void> {
  pressEnd(); // 묻는 것이 아니라 못 한 까닭과 갈 곳을 알린다 — 화면을 옮겼어도 알린다
  if (!await ask(`반 ${what} 전에`, msg, S.termId ? "학생·반편성으로" : "확인") || !S.termId) return;
  close?.();
  go(app.ws, "class", String(S.termId), "roster");
}

type Kind = "course" | "term" | "subject" | "class";
const KO: Record<Kind, string> = { course: "과정", term: "학기", subject: "과목", class: "반" };
const ADD: Record<Kind, string> = { course: "+ 과정 추가", term: "+ 학기 추가", subject: "+ 과목 추가", class: "+ 반 추가" };

/** 칸 저장으로 고칠 수 있는 칸(서버 lib/class_tt.ts SETUP_FIELDS 와 같음) */
const FIELDS: Record<Kind, string[]> = {
  course: ["name", "school_year", "sort", "active", "split_sci"], term: ["name", "starts_on", "ends_on", "sort"],
  subject: ["name", "category", "emoji", "sort", "active"], class: ["name", "short", "sort", "active", "homeroom_staff_id", "cap", "rank_grp"],
};
const FIELD_KO: Record<string, string> = { name: "이름", school_year: "학년도", short: "짧은 이름", sort: "순서", active: "목록에 보이기", homeroom_staff_id: "반 담임", cap: "정원", rank_grp: "같이 석차 낼 반", split_sci: "수학 반과 과학 반을 따로 두기", category: "구분", emoji: "과목 앞 그림 글자", starts_on: "시작일", ends_on: "끝나는 날" };
const KEYS = sendKeys();
const ARR = { course: "courses", term: "terms", subject: "subjects", class: "classes" } as const;
/** 창의 글 → 보낼 값(순서는 숫자, 보이기는 참·거짓, 날짜·담임·정원은 비우면 null) */
const norm = (k: string, v: unknown): unknown => k === "cap" || k === "school_year" ? (v === "" || v == null ? null : Number(v)) : k === "sort" ? (v === "" || v == null ? 0 : Number(v)) : k === "active" ? v !== false : k === "split_sci" ? v === true
  : k === "starts_on" || k === "ends_on" || k === "homeroom_staff_id" ? (v ? String(v) : null) : String(v ?? "").trim();
const showSetup = (k: string, v: unknown): string => k === "active" ? (v === false ? "숨김" : "보임") : k === "split_sci" ? (v === true ? "켬" : "끔") : k === "homeroom_staff_id" ? staffName(v == null ? null : String(v)) || "미정" : v == null ? "" : String(v);
/** 서버가 돌려준 그 항목 한 줄로 화면 자료를 고친다(설정 전체를 다시 받지 않음) */
function patchMeta(kind: Kind, row: Record<string, unknown>, term = 0, field = ""): void {
  // 서버가 준 반 담임은 그 학기 것 — 담임을 고친 때만 그 학기 줄로 넣고, 과정의 반 담임은 그대로 둔다
  if (kind === "class" && term && S.meta) {
    const { homeroom_staff_id: h, ...rest } = row;
    if (field === "homeroom_staff_id") S.meta.homerooms = [...(S.meta.homerooms ?? []).filter((x) => x.term_id !== term || x.class_id !== row.id), { term_id: term, class_id: Number(row.id), staff_id: (h ?? null) as string | null }];
    row = rest;
  }
  if (kind === "course") row = { ...row, split_sci: row.split_sci === true }; // 끄면 응답에 칸이 없다 — 켠 값이 화면에 남지 않게
  const list = S.meta?.[ARR[kind]] as unknown as Record<string, unknown>[] | undefined;
  const x = list?.find((y) => y.id === row.id);
  if (x) { Object.assign(x, row); metaDirty.n++; }
}

/** 있는 항목 고치기: 바뀐 칸만 차례로 setupCell. 충돌이면 창으로 묻고, 내 값이면 지금 값을 from 으로 다시 */
async function saveCells(app: App, kind: Kind, cur: Record<string, unknown>, f: Record<string, unknown>, close: () => void, sent?: () => void, /** 창을 연 때의 학기(반 담임을 적을 학기) */ term = 0, /** 과학 반이 다른 학생이 있어 끄지 못함 — 까닭을 창 안에 보인다 */ why?: (msg: string) => void): Promise<boolean> {
  // 이어받던 반 담임은 같은 분을 골라도 보낸다(이 학기에 적히게)
  const changed = FIELDS[kind].filter((k) => norm(k, f[k]) !== norm(k, cur[k]) || (k === "homeroom_staff_id" && cur.home_inh === true && f.home_inh === false));
  // 학기를 뒤로 미룰 때는 끝나는 날부터: 시작일을 먼저 보내면 아직 옛 끝나는 날보다 늦어 서버가 막는다
  if (kind === "term" && badDates(String(f.starts_on ?? ""), String(cur.ends_on ?? ""))) changed.sort((a, b) => Number(b === "ends_on") - Number(a === "ends_on"));
  if (kind === "subject") changed.sort((a, b) => Number(b === "category") - Number(a === "category")); // 구분은 물을 수 있어 먼저 — [취소]면 아무것도 바뀌지 않게
  if (!changed.length) return true;
  let kept = 0, resort = false, stop = false;
  try {
    await saveOnce(app, "setup", async () => {
      for (const k of changed) {
        const value = norm(k, f[k]);
        let from: unknown = k === "split_sci" ? norm(k, cur[k]) : cur[k] ?? null, moved = false; // 켜는 칸은 꺼져 있으면 서버가 값을 싣지 않는다 = 꺼짐
        for (;;) {
          let r: { ok: boolean; conflict?: boolean; row: Record<string, unknown>; value: unknown };
          try { r = await api<typeof r>("setupCell", { kind, id: cur.id, field: k, value, from, ...(kind === "class" && term ? { term_id: term } : {}), ...(moved ? { with_records: true } : {}) }); }
          catch (e) { // 점수가 든 과목의 구분: 서버가 준 글로 한 번 묻는다
            if (moved || !isCode(e, "ask_records")) throw e;
            pressEnd(); // 넣은 값을 두고 묻는다 — 화면을 옮겼어도 묻는다
            if (!(await ask("점수가 든 과목의 구분", errMsg(e), "구분 바꾸기"))) { stop = true; return { conflict: true }; }
            moved = true; continue;
          }
          patchMeta(kind, r.row, term, k);
          if (!r.conflict) { resort ||= k === "sort"; break; }
          if (norm(k, r.value) === value) break;
          if (!(await conflictAsk(`${KO[kind]} ${String(cur.name)} ${FIELD_KO[k]}`, showSetup(k, r.value), showSetup(k, value)))) { kept++; break; }
          from = r.value;
        }
      }
      return kept ? { conflict: true } : { ok: true };
    });
    sent?.(); // 저장 끝 — 아래 목록 다시 받기(loadMeta)는 저장 중이 아님
  } catch (e) {
    sent?.();
    if (isCode(e, "class_has_students")) await toRoster(app, `${String(cur.name)}: ${errMsg(e)}`, close, "숨기기");
    else if (why && isCode(e, "sci_students")) why(errMsg(e));
    else toast(saveErr(e), "bad");
    app.redraw();
    return false;
  }
  if (stop) { app.redraw(); return false; } // 고치던 창은 열어 둔다
  if (resort) await loadMeta(app); // 순서를 바꿨으면 목록 순서를 서버 기준으로
  if (kind === "class") void loadUsage(app);
  toast(kept ? "다른 분이 먼저 바꾼 칸은 그대로 두었습니다." : "저장했습니다.", kept ? undefined : "ok");
  app.redraw();
  return true;
}

/** sent = 서버 응답을 받은 때(성공·실패 모두). 창의 '저장 중'(바쁨)을 여기서 끈다 — 이어서 주소를 바꾸면(새 과정·지운 학기) 저장 중 물음이 뜨지 않게 */
async function call(app: App, body: Record<string, unknown>, msg: string, close?: () => void, sent?: () => void, /** 저장이 안 됐을 때(더하기의 답을 잃은 열쇠를 기억) */ lost?: (e: unknown) => void): Promise<boolean> {
  const here = onlyHere(), n = metaDirty.n; // 기다리는 사이 다른 화면으로 갔으면 끌고 가지 않는다(틀109)
  try {
    const before = new Set((S.meta?.courses ?? []).map((c) => c.id));
    const r = await saveOnce(app, "setup", () => api<Meta & { result?: string }>("classSetup", { course_id: S.courseId, ...body }), body.remove === true);
    sent?.();
    if (metaDirty.n === n) setMeta(r); else await loadMeta(app); // 답을 기다리는 사이 다른 것을 저장했다 — 이 답에는 그것이 없을 수 있다
    // 지금 보던 학기를 지웠으면 '찾을 수 없음' 화면이 아니라 같은 과정의 기본 학기 설정으로(학기가 하나도 안 남으면 그 과정의 설정 c<과정 id>, #183 검수 1).
    // 과정을 새로 만들었으면 그 과정이 골라진 채 설정으로 — [+ 학기 추가]가 새 과정에 붙는다(검수 2)
    const made = body.kind === "course" && !body.id ? r.courses.find((c) => !before.has(c.id)) : undefined;
    // 화면은 주소 그대로: 설정 주소에서 만들면 설정, 화면 없는 주소(빈 자료의 #/<ws>/class)면 화면도 비워 첫 학기를 넣으면 전처럼 수업 현황으로
    const keep = parseRoute().parts[1];
    if (made) here(() => go(app.ws, "class", `c${made.id}`, ...(keep ? [keep] : [])));
    else if (S.termId && !r.terms.some((t) => t.id === S.termId)) {
      const t = pickTerm(r.terms.filter((x) => x.course_id === S.courseId));
      here(() => replaceHash(href(app.ws, "class", t ? String(t.id) : `c${S.courseId}`, "setup")));
    }
    toast(r.result === "hidden" ? "쓰인 곳이 있어 목록에서 숨겼습니다." : msg, "ok");
    if (body.kind === "class") void loadUsage(app);
    app.redraw();
    return true;
  } catch (e) {
    sent?.(); lost?.(e);
    if (isCode(e, "conflict", "not_found")) await loadMeta(app); // 그사이 바뀌었거나 이미 지워진 것(삭제의 답만 잃고 다시 누름)이 목록에 옛 모양으로 남지 않게
    if ((e as { code?: string }).code === "class_has_students") await toRoster(app, `${className(Number(body.id))}: ${errMsg(e)}`, close, body.remove === true ? "삭제" : "숨기기");
    else toast(errMsg(e), "bad");
    return false;
  }
}

/** 지우기 보내기: fn 동안 창을 바쁨으로(sent 를 부르면 서버 응답을 받은 것 — 바쁨을 끔) */
type Send = (fn: (sent: () => void) => Promise<boolean>) => Promise<boolean>;
/** 반 삭제: 건수를 새로 세어, 수강 중 학생이 있으면 막고, 묶인 자료가 있으면 숨기기, 없으면 삭제. 건수를 못 불러왔으면 서버 판단에 맡긴다. */
async function removeClass(app: App, cur: Record<string, unknown>, close: () => void, send: Send): Promise<void> {
  await loadUsage(app); // 반편성에서 학생을 옮기고 돌아왔을 수 있으니 판단 직전에 다시 센다
  const u = usageOf(cur.id), name = String(cur.name);
  if (U.ok && u && u.students > 0) return void await toRoster(app, `${name} 에 수강 중인 학생 ${u.students}명이 있습니다. 학생·반편성에서 먼저 다른 반으로 옮기세요.`, close, "삭제");
  const [title, msg, okLabel] = !U.ok || !u
    ? ["반 삭제", `${name} 에 묶인 자료 건수를 불러오지 못했습니다. 계속하면 서버가 다시 확인해, 학생이 있으면 막고 자료가 묶여 있으면 삭제하지 않고 숨깁니다.`, "계속"]
    : usedAny(u) ? ["반 숨기기", `${name} 에 묶인 자료가 있습니다: ${usageText(u)}. 자료를 지키기 위해 삭제하지 않고 목록에서만 숨깁니다(나중에 '목록에 보이기'로 되살릴 수 있음).`, "숨기기"]
    : ["반 삭제", `${name} 에 묶인 학생·시간표·진도·성적·조치 기록이 없습니다. 완전히 삭제할까요?`, "삭제"];
  if (await ask(title, msg, okLabel) && await send((sent) => call(app, { kind: "class", id: cur.id, remove: true }, "삭제했습니다.", close, sent))) close();
}

type SetupLong = ReturnType<typeof setupLong>;
/** 창의 글 칸 한도(서버 setup.ts · cells.ts 와 같음) */
const setupLong = (kind: Kind) => longCells("setup", { name: ["이름은", kind === "class" || kind === "subject" ? 30 : 60], short: ["짧은 이름은", 10], rank_grp: ["같이 석차 낼 반 이름은", 20] });
/** 석차 묶음 고르기: 이 과정에 이미 있는 묶음에서 고르고, 새 이름은 '새 묶음 만들기'를 골랐을 때만 쓴다(오타로 다른 묶음이 되지 않게 — 총괄 12-25) */
function rankPick(f: Record<string, unknown>, st: { newGrp: boolean }, L: SetupLong, redraw: () => void): TemplateResult {
  const cur = String(f.rank_grp ?? ""), gs = [...new Set([...classes(true).map((k) => k.rank_grp ?? ""), st.newGrp ? "" : cur].filter(Boolean))];
  return html`<label class="fld"><span>같이 석차 낼 반(같은 것을 고른 반끼리 한 석차)</span><select aria-label="같이 석차 낼 반" @change=${(e: Event) => {
      const v = (e.target as HTMLSelectElement).value; st.newGrp = v === "new"; f.rank_grp = v.startsWith("g~") ? v.slice(2) : ""; L.input("rank_grp", "", () => {}); redraw(); }}>
      <option value="" .selected=${live(!st.newGrp && !cur)}>없음(이 반만)</option>${gs.map((g) => html`<option value=${`g~${g}`} .selected=${live(!st.newGrp && g === cur)}>${g}</option>`)}
      <option value="new" .selected=${live(st.newGrp)}>새로 만들기</option></select></label>
    ${st.newGrp ? html`<label class="fld"><span>새 이름(20자)</span><input aria-invalid=${L.bad("rank_grp")} .value=${live(cur)} @input=${(e: Event) => { f.rank_grp = (e.target as HTMLInputElement).value; L.input("rank_grp", String(f.rank_grp), redraw); }}>${L.why("rank_grp")}</label>` : nothing}`;
}

function edit(app: App, kind: Kind, cur: Record<string, unknown> | null): void {
  // 새 항목은 맨 끝에: 순서를 한 번이라도 바꾼 목록은 1부터라, 0 이면 새 반이 맨 위로 온다(전수조사 12-31). 순서를 안 쓴 목록은 전처럼 0(넣은 차례)
  const last = Math.max(0, ...(S.meta![ARR[kind]] as { sort: number; course_id?: number }[]).filter((x) => kind === "course" || x.course_id === S.courseId).map((x) => x.sort));
  const f: Record<string, unknown> = { name: "", sort: last > 0 ? last + 1 : 0, category: "수학", emoji: "", starts_on: "", ends_on: "", active: true, ...(kind === "class" ? { homeroom_staff_id: "", short: "", cap: 20, rank_grp: "" } : {}), ...(cur ?? {}) };
  const inp = (k: string, label: string, type = "text", redraw?: () => void, why = "") => html`<label class="fld"><span>${label}</span><input type=${type} .value=${String(f[k] ?? "")}
    aria-invalid=${why ? "true" : "false"} aria-describedby=${why ? "set-bad" : nothing} @input=${(e: Event) => { f[k] = (e.target as HTMLInputElement).value; redraw?.(); }}>${why ? html`<span class="note bad" id="set-bad" role="alert">${why}</span>` : nothing}</label>`;
  const L = setupLong(kind);
  /** 한도가 있는 글 칸 */
  const txt = (k: "name" | "short", label: string, redraw: () => void) => html`<label class="fld"><span>${label}</span><input type="text" .value=${live(String(f[k] ?? ""))} aria-invalid=${L.bad(k)}
    @input=${(e: Event) => { f[k] = (e.target as HTMLInputElement).value; L.input(k, String(f[k]), redraw); }}>${L.why(k)}</label>`;
  const bad = () => kind === "term" && badDates(String(f.starts_on ?? ""), String(f.ends_on ?? ""));
  const term = kind === "class" ? S.termId : 0; // 반 담임은 학기마다(0057) — 창을 연 때의 학기에 적는다
  const keys = lostKeys(KEYS), seen = (S.meta![ARR[kind]] as { id: number }[]).map((x) => x.id).join();
  const st = { busy: false, newGrp: false, asking: false, why: "" }; // 저장을 기다리는 동안 저장 단추를 막는다(느린 인터넷에서 두 번 눌러 두 개 생기지 않게)
  const save = async (close: () => void, redraw: () => void) => {
    if (st.busy) return;
    if (st.newGrp && !String(f.rank_grp ?? "").trim()) return void toast("새 이름을 쓰거나, 같이 석차 낼 반을 다시 고르세요.", "bad");
    if (L.stop()) return;
    const at = hereAt();
    st.busy = true; redraw();
    // 더하기: 답만 잃고 다시 눌러도 둘이 되거나 '같은 이름이 이미 있습니다'로 막히지 않게 열쇠를 같이 보낸다(k = 보낼 것 + 보이던 목록 — 만든 것을 본 뒤 같은 이름을 또 넣으면 전처럼 막힘)
    const b = { kind, ...f, ...(term ? { term_id: term } : {}), course_id: kind === "course" ? undefined : at.course }, k = { ...b, seen };
    const ok = cur ? await saveCells(app, kind, cur, f, close, () => { st.busy = false; }, term, (e) => { st.why = e; }) : await call(app, { ...b, ...keys.of(k) }, "저장했습니다.", close, () => { st.busy = false; }, (e) => lostOr(keys, k, e));
    if (ok && !cur) keys.done(k);
    st.busy = false;
    if (ok) close(); else redraw(); // 실패 알림은 call() 이 띄운다(창은 열어 두어 고쳐서 다시 저장)
  };
  openDialog(`${KO[kind]} ${cur ? "고치기" : "추가"}`, (close, redraw) => html`<div class="db"><div class="form">
    ${txt("name", "이름", redraw)}${kind === "class" ? txt("short", "짧은 이름(선택, 10자 · 주간 기록 표 머리글·인원 막대)", redraw) : nothing}${kind === "course" ? html`${inp("school_year", "학년도(선택)", "number")}<p class="note">비워 두면 과정 이름 앞의 네 자리 숫자를 학년도로 씁니다. 그 학년도의 모의고사가 모두 평가·경보 기준 목록에 나옵니다.</p>` : nothing}${inp("sort", "순서", "number")}
    ${kind === "course" ? html`<label class="full" style="display:flex;gap:6px;align-items:center"><input type="checkbox" .checked=${live(f.split_sci === true)}
      @change=${(e: Event) => { f.split_sci = (e.target as HTMLInputElement).checked; st.why = ""; redraw(); }}>수학 반과 과학 반을 따로 둔다</label>
      <p class="note full" data-testid="set-split">${st.why ? html`<span class="bad" role="alert">${st.why}</span>` : "켜면 학생·반편성에 ‘과학 반’ 칸이 생깁니다. 과학 반을 정하지 않은 학생은 수학 반과 같은 반으로 봅니다."}</p>` : nothing}
    ${kind === "subject" ? html`<label class="fld"><span>구분</span><select @change=${(e: Event) => { f.category = (e.target as HTMLSelectElement).value; redraw(); }}>
      ${["수학", "과학", "기타"].map((c) => html`<option .selected=${live(c === f.category)}>${c}</option>`)}</select></label>${f.category === "기타" ? html`<p class="note full" data-testid="etc-note">구분이 ‘기타’인 과목은 과목 점수만 보이고 총점에는 들어가지 않습니다.</p>` : nothing}` : nothing}
    ${kind === "term" ? html`${inp("starts_on", "시작일", "date", redraw)}${inp("ends_on", "끝나는 날", "date", redraw, bad() ? "끝나는 날이 시작일보다 이릅니다." : "")}` : nothing}
    ${kind === "class" ? html`<label class="fld"><span>반 담임</span><select aria-label="반 담임" @change=${(e: Event) => { f.homeroom_staff_id = (e.target as HTMLSelectElement).value; f.home_inh = false; }}>
      ${f.home_inh ? inhOption(f.homeroom_staff_id as string | null) : nothing}<option value="" .selected=${live(!f.home_inh && !f.homeroom_staff_id)}>미정</option>${(S.meta?.staff ?? []).filter((s) => s.active || s.id === f.homeroom_staff_id).map((s) => html`<option value=${s.id} .selected=${live(!f.home_inh && s.id === f.homeroom_staff_id)}>${s.name}</option>`)}</select></label>
      ${term && terms().length > 1 ? html`<p class="note full" data-testid="set-home-term">반 담임은 지금 보는 학기(${termName(term)})부터 바뀝니다. 앞 학기는 그대로이고, 뒤 학기는 담임을 따로 적지 않은 학기만 같이 바뀝니다.</p>` : nothing}
      ${inp("cap", "정원(비우면 없음 · 새 학기 반에서 씀)", "number")}${rankPick(f, st, L, redraw)}` : nothing}
    ${cur && kind !== "term" ? html`<label class="full" style="display:flex;gap:6px;align-items:center"><input type="checkbox" .checked=${f.active !== false}
      @change=${(e: Event) => { f.active = (e.target as HTMLInputElement).checked; }}>목록에 보이기</label><p class="note full">끄면 고르기 목록에서만 안 보이고 기록은 남습니다.</p>` : nothing}
    ${kind === "class" ? html`<p class="note full">반 이름을 바꾸면 시간표·진도·성적·리포트에 바로 바뀌어 보입니다. 수강 중 학생이 있는 반은 먼저 학생을 옮겨야 숨길 수 있고, 시간표·성적이 묶인 반은 삭제하지 않고 숨깁니다.</p>` : nothing}
  </div></div><div class="df">
    ${cur && kind !== "course" ? html`<button class="btn bad" ?disabled=${st.busy} @click=${async () => {
      // 지우는 동안도 바쁨(닫거나 옮기면 '저장은 끝까지 됩니다' 물음 — 확인 창(ask)에 답하는 동안은 빼고)
      const send: Send = (fn) => { st.busy = true; redraw(); const sent = () => { st.busy = false; }; return fn(sent).finally(() => { sent(); redraw(); }); };
      if (kind === "class") { // 물음 창 앞에서 건수를 새로 세는 동안 또 누르면 물음 창이 두 겹이 된다
        if (!st.asking) { st.asking = true; await removeClass(app, cur, close, send).finally(() => { st.asking = false; }); }
        return;
      }
      // 학기 · 과목에 묶인 것을 수와 함께 말한다(지우기 훑기 12-23). 학기는 묶인 것이 있으면 지우지 않고(서버도 거절), 과목은 숨긴다
      const b = (kind === "term" ? U.terms : U.subjects).find((x) => x.id === cur.id), nm = String(cur.name);
      if (kind === "term" && b && b.n > 0) return void toast(`${nm}에 묶인 자료가 있어 삭제할 수 없습니다: ${b.text}. 자료를 남기려면 학기를 그대로 두세요.`, "bad");
      const msg = !b ? `${josa(nm, "을")} 삭제할까요? 묶인 자료가 있으면 ${kind === "term" ? "서버가 삭제를 막습니다" : "삭제하지 않고 목록에서만 숨깁니다"}.`
        : b.n > 0 ? `${nm}에 묶인 자료가 있습니다: ${b.text}. 자료를 지키기 위해 삭제하지 않고 목록에서만 숨깁니다(나중에 '목록에 보이기'로 되살릴 수 있음).`
        : `${nm}에 묶인 자료가 없습니다. 완전히 삭제할까요?`;
      if (await ask(`${KO[kind]} ${b && b.n > 0 ? "숨기기" : "삭제"}`, msg, b && b.n > 0 ? "숨기기" : "삭제")
        && await send((sent) => call(app, { kind, id: cur.id, remove: true }, "삭제했습니다.", undefined, sent))) close();
    }}>삭제</button>` : nothing}
    <div class="sp"></div><button class="btn" @click=${close}>취소</button>
    <button class="btn pri" ?disabled=${st.busy || bad()} @click=${() => save(close, redraw)}>${st.busy ? "저장 중…" : "저장"}</button></div>`, { leave: savingLeave(() => st.busy), lock: () => st.busy, onClose: L.clear });
}

/** 머리 두 줄: 윗줄 묶음 이름, 아랫줄 칸 이름들 */
interface HeadGroup { name: string; subs: string[] }
/** 과정·학기·과목·반 네 카드는 같은 꼴: 머리(이름 · 수 · [+ … 추가]) + 표(줄 끝 [고치기]). 줄 전체를 누르게 하지 않는다(누르는 것만 눌리는 꼴 — 총괄 12-21) */
function setCard(app: App, kind: Kind, n: number, heads: (string | HeadGroup)[], rows: TemplateResult[], empty: string, err: TemplateResult | typeof nothing = nothing): TemplateResult {
  return html`<div class="card"><div class="ch"><h3>${KO[kind]}</h3><span class="chip">${n}</span><div class="sp"></div>
    ${kind !== "course" && !S.courseId ? nothing : html`<button class="btn sm" @click=${() => edit(app, kind, null)}>${ADD[kind]}</button>`}</div>${err}
    <div class="cb" style="padding:4px 8px">${rows.length ? html`<div class="tbox"><table class=${heads.some((h) => typeof h !== "string") ? "t many hd2" : "t many"} aria-label=${`${KO[kind]} 목록`}><thead>${headRows(heads)}</thead>
      <tbody>${rows}</tbody></table></div>` : html`<div class="note" style="padding:8px">${empty}</div>`}</div></div>`;
}
function headRows(heads: (string | HeadGroup)[]): TemplateResult {
  const gs = heads.filter((h): h is HeadGroup => typeof h !== "string");
  if (!gs.length) return html`<tr>${heads.map((h) => html`<th>${h}</th>`)}</tr>`;
  return html`<tr>${heads.map((h) => typeof h === "string" ? html`<th rowspan="2">${h}</th>` : html`<th colspan=${String(h.subs.length)} scope="colgroup">${h.name}</th>`)}</tr>
    <tr>${gs.flatMap((g) => g.subs).map((s) => html`<th>${s}</th>`)}</tr>`;
}
const NW = "white-space:nowrap";
/** 이름 칸(덧붙임 · 숨김) · 맨 끝 [고치기] 칸 */
// 덧붙임은 알약 대신 작은 글(.note — 틀 글자 크기 --fs-s, <small> 12px 은 규격 밖: uiux 규격_글자)(알약 안쪽 여백이 이름 칸을 한쪽으로 치우쳐 보이게 함 — 머리와 같은 가운데 맞춤)
//   칸은 한 줄(네 표 줄 높이 하나 — class_4a 시험). 1440 의 좁은 과정 카드에 들게 덧붙임은 짧게('· 보고 있는 과정' — 그 과정은 제목 옆 · 왼쪽 과정 고르기에도 있음, uiux 표_카드밖)
const nameTd = (x: Record<string, unknown>, more?: string) => html`<td style=${NW}><span class="kn nw" style="display:inline-block">${String(x.name)}</span>${more ? html` <span class="note nw">· ${more}</span>` : nothing}${x.active === false ? html` <span class="note nw">(숨김)</span>` : nothing}</td>`;
const editTd = (app: App, kind: Kind, x: Record<string, unknown>) => html`<td class="act"><button class="btn sm" aria-label=${`${String(x.name)} 고치기`} @click=${() => edit(app, kind, x)}>고치기</button></td>`;
const noneMsg = (kind: Kind) => kind === "term" && S.courseId ? "이 과정에 아직 학기가 없습니다. [+ 학기 추가]로 첫 학기를 넣으세요." : kind !== "course" && !S.courseId ? "없습니다." : `아직 없습니다. [+ ${KO[kind]} 추가]로 넣으세요.`;

function courseCard(app: App): TemplateResult {
  const xs = S.meta!.courses as unknown as Record<string, unknown>[];
  return setCard(app, "course", xs.length, ["과정", "고치기"], xs.map((x) => html`<tr>${nameTd(x, x.id === S.courseId ? "보고 있는 과정" : "")}${editTd(app, "course", x)}</tr>`), noneMsg("course"));
}
function termCard(app: App): TemplateResult {
  const xs = terms() as unknown as Record<string, unknown>[];
  return setCard(app, "term", xs.length, ["학기", "기간", "고치기"], xs.map((x) => html`<tr>${nameTd(x)}<td style=${NW}>${[x.starts_on, x.ends_on].filter(Boolean).join(" ~ ") || "-"}${badDates(x.starts_on as string, x.ends_on as string) ? html`<div class="note bad" data-bad-time>끝나는 날이 이름</div>` : nothing}</td>${editTd(app, "term", x)}</tr>`), noneMsg("term"));
}
/** 지금 학기에 이은 모의고사에 같은 이름의 영역이 없는 과목(이은 모의고사가 없으면 묻지 않음). 이름 규칙은 점수 입력 · 평가와 같음(shared/core/subject_name) */
function noArea(x: { name: string; category: string; active?: boolean }): boolean {
  const all = U.areas.filter((a) => a.term_id === S.termId);
  return !!all.length && x.active !== false && subjKey(x.name) !== x.category && !all.some((a) => a.cat === x.category && sameSubj(a.area, x.name));
}
function subjectCard(app: App): TemplateResult {
  const xs = subjects() as unknown as Record<string, unknown>[];
  const miss = subjects().filter(noArea), has = (cat: string) => U.areas.filter((a) => a.term_id === S.termId && a.cat === cat).map((a) => a.area).join(", ");
  const warn = miss.length ? html`<div class="cb"><div class="callout" role="status" data-testid="no-area">이 학기에 보는 모의고사에 같은 이름의 영역이 없는 과목: <b>${miss.map((x) => x.name).join(", ")}</b>.
    그 과목 선생님은 모의고사 점수를 넣을 수 없고, 평가에서도 모의고사 점수가 빠질 수 있습니다. [고치기]로 과목 이름을 영역 이름과 같게 맞추세요(있는 영역 — ${[...new Set(miss.map((x) => x.category))].map((c) => `${c}: ${has(c) || "없음"}`).join(" · ")}).</div></div>` : nothing;
  return setCard(app, "subject", xs.length, ["과목", "구분", "고치기"], xs.map((x) => html`<tr>${nameTd(x)}<td style=${NW}>${x.category}${miss.some((m) => m.id === x.id) ? html` <span class="note nw">· 모의고사에 같은 과목 없음</span>` : nothing}</td>${editTd(app, "subject", x)}</tr>`), noneMsg("subject"), warn);
}

/** 위로 · 아래로: 보던 순서(from)와 열쇠를 같이 보낸다 — 늦게 닿은 앞 누름이 나중 순서를 덮지 않고, 다른 분이 바꿨으면 알리고 목록을 새로 받는다 */
const ORDER = new Map<number, LostKeys>();
async function moveNow(app: App, id: number, d: -1 | 1): Promise<void> {
  const from = classes(true).map((c) => c.id), ids = [...from], i = ids.indexOf(id), j = i + d, course_id = S.courseId!;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  const keys = ORDER.get(course_id) ?? lostKeys(sendKeys()), b = { course_id, ids, from };
  ORDER.set(course_id, keys);
  const n = metaDirty.n;
  try {
    const r = await saveOnce(app, "setup", () => api<Meta>("classOrder", { ...b, ...keys.of(b) }), true);
    keys.done(b);
    if (metaDirty.n !== n) { await loadMeta(app); return; } // 답을 기다리는 사이 다른 칸을 저장했다 — 이 답에는 그것이 없을 수 있다
    setMeta(r); app.redraw();
  }
  catch (e) { keys.lost(b, refused(e)); toast(errMsg(e), "bad"); if (isCode(e, "conflict")) await loadMeta(app); }
}
/** 앞 누름의 답을 받은 뒤 그 순서에서 이어 옮긴다(잇달아 누른 것끼리 '그사이 바뀌었다'고 막지 않게). 같은 단추를 겹쳐 누른 것은 전처럼 하나 */
let moving: Promise<void> = Promise.resolve();
const waiting = new Set<string>();
function move(app: App, id: number, d: -1 | 1): void {
  const k = `${id}:${d}`;
  if (waiting.has(k)) return;
  waiting.add(k); moving = moving.then(() => moveNow(app, id, d)).finally(() => waiting.delete(k));
}

/** 반 표: 반 · 짧은 이름 · 딸린 기록(학생·시간표·진도·성적 — 칸마다 숫자 하나, 원장님 '한 열에 여러 개면 열 구분' 12-29) · 담임 · 고치기 · 위로 · 아래로 — 칸마다 한 줄(줄 높이 같게, 총괄 12-21) */
const USE: { t: string; h: string; v: (u: Usage) => number; rare?: true }[] = [{ t: "학생", h: "학생(명)", v: (u) => u.students }, { t: "그만둔", h: "그만둔 학생(명)", v: (u) => u.left, rare: true }, { t: "시간표", h: "시간표(칸)", v: (u) => u.slots + u.sessions },
  { t: "진도", h: "진도(칸)", v: (u) => u.curriculum }, { t: "성적", h: "성적(건)", v: (u) => u.records }, { t: "조치", h: "조치(건)", v: (u) => u.followups, rare: true }];
/** 그만둔 · 조치 칸은 어느 반에든 있을 때만(rare) — 없으면 네 칸 */
const useCols = (ks: Klass[]) => USE.filter((c) => !c.rare || ks.some((k) => { const u = usageOf(k.id); return !!u && c.v(u) > 0; }));
function classList(app: App): TemplateResult {
  const ks = classes(true), cols = useCols(ks);
  const hr = (k: Klass) => S.meta?.staff.find((s) => s.id === k.homeroom_staff_id)?.name;
  const err = U.err ? html`<div class="cb">${failHere(`반마다 묶인 자료 수를 받지 못했습니다 — ${U.err}`, () => { U.course = 0; U.err = ""; app.redraw(); })}</div>` : nothing;
  return setCard(app, "class", ks.filter((k) => k.active).length, ["반", "짧은 이름", { name: "딸린 기록", subs: cols.map((c) => c.h) }, "반 담임", "정원", "같이 석차 낼 반", "고치기", "위로", "아래로"], ks.map((k, i) => {
    const x = k as unknown as Record<string, unknown>, u = usageOf(k.id);
    return html`<tr>${nameTd(x)}<td style=${NW}>${k.short || "-"}</td>${cols.map((c) => html`<td data-use=${c.t}>${u ? c.v(u) : "-"}</td>`)}<td style=${NW}>${hr(k) ?? "-"}</td><td style=${NW}>${k.cap ?? "-"}</td><td style=${NW}>${k.rank_grp || "-"}</td>${editTd(app, "class", x)}
      <td class="act"><button class="btn sm" aria-label=${`${k.name} 위로`} ?disabled=${i === 0} @click=${() => move(app, k.id, -1)}>위로</button></td>
      <td class="act"><button class="btn sm" aria-label=${`${k.name} 아래로`} ?disabled=${i === ks.length - 1} @click=${() => move(app, k.id, 1)}>아래로</button></td></tr>`;
  }), S.courseId ? "아직 반이 없습니다. [+ 반 추가]로 넣으세요." : "없습니다.", err);
}

export function setupMain(app: App): TemplateResult {
  const m = S.meta!;
  if ((cameBack(SEEN) || U.course !== S.courseId) && S.courseId) void loadUsage(app); // 다시 들어올 때마다 다시 센다
  const course = m.courses.find((c) => c.id === S.courseId);
  return html`${head({ cond: classCond(app), title: "실전특강 설정", tabs: innerTabs(app, "settings"), tab: "setup", chips: course ? html`<span class="chip">${course.name}</span>` : undefined,
    save: saveView(app, "setup", can(app, "class", "editor")), actions: classLogButton(app, "setup", () => loadMeta(app)) })}
  <div class="content">
    <!-- 카드 사이 간격은 가로·세로 모두 --sp-3 하나(총괄 12-21). 과정·학기·과목은 넓으면 한 줄에 셋(학기는 기간 칸이 길어 기본 폭을 더 줌 — 1440 에서 학기 표가 카드 밖으로 48px 넘던 것), 좁으면 하나씩(공용 숫자 카드 묶음 .kpis 는 셋이면 좁은 화면에서 마지막을 두 칸으로 넓혀 이 화면의 한 칸 규칙과 겹침) · 반은 칸이 많아 아래 한 줄 전체 -->
    <div style="display:grid;grid-template-columns:minmax(0,1fr);gap:var(--sp-3)">
    <div style="display:flex;flex-wrap:wrap;gap:var(--sp-3)">${[[courseCard(app), 280], [termCard(app), 400], [subjectCard(app), 280]].map(([c, w]) => html`<div style=${`flex:1 1 ${w}px;min-width:0;display:grid;grid-template-columns:minmax(0,1fr)`}>${c}</div>`)}</div>
    ${classList(app)}
    <div class="card"><div class="ch"><h3>선생님</h3><span class="chip">${m.staff.filter((s) => s.active).length}</span><div class="sp"></div>
      ${app.me.user.is_owner ? html`<a class="btn sm" href=${href(app.ws, "admin", "org")}>관리에서 고치기</a>` : nothing}</div>
      <div class="cb">${m.staff.length ? m.staff.map((s) => html`<span class="chip" style="margin:0 6px 6px 0">${s.name}${s.subjects.length ? ` · ${s.subjects.join("·")}` : ""}${s.active ? "" : " (숨김)"}</span>`)
        : html`<div class="note">선생님은 원장님이 관리 › 센터·학교·선생님에서 넣습니다.</div>`}
        ${m.staff.length && !app.me.user.is_owner ? html`<div class="note">선생님 추가 · 고치기는 원장님이 관리 › 센터·학교·선생님에서 합니다.</div>` : nothing}</div></div>
    ${letterTextsCard(app)}
    ${guideTextsCard(app)}
    ${linksCard(app)}
    </div>
    ${S.termId ? nothing : html`<p class="note">과정과 학기를 만들면 시간표·진도 화면이 열립니다.</p>`}
  </div>`;
}
