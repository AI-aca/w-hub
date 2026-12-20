// 수업: 설정(관리 권한) — 과정·학기·과목(수학/과학, 이모지)·반(이름·약어·순서·담임 강사). 지우면 쓰인 곳이 있을 때 숨김. 강사는 관리 › 센터·학교·강사.
// 반: 묶인 자료 건수(학생·시간표·진도·성적·조치)를 목록과 지우기 확인 창에 보여 주고, 올리기 · 내리기 칸의 [위로] · [아래로]로 순서를 바꾼다.
// 이미 있는 항목을 고치면 바뀐 칸만 칸 저장(setupCell + from) — 그사이 다른 분이 같은 칸을 바꿨으면 충돌 창. 만들기·삭제는 그대로 classSetup.
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { go, href, parseRoute, replaceHash } from "../../shared/core/route";
import { ask, dt, errMsg, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import type { App } from "../../shell/app";
import { head } from "../../shell/layout";
import { classes, type Klass, loadMeta, type Meta, metaDirty, S, setMeta, staffName, subjects, terms } from "./state";
import { classCond, pickTerm } from "./cond";
import { letterTextsCard } from "./syllabus";
import { innerTabs } from "./inner";
import { classLogButton, conflictAsk, isCode, saveErr, saveOnce, saveView } from "./log";

/** students = 수강 중(있으면 숨기기도 서버가 막음), left = 그만둔 학생 */
interface Usage { id: number; students: number; left: number; slots: number; sessions: number; curriculum: number; records: number; followups: number }
/** err = 쓰임 수 읽기 실패 — 반 목록 자리에 까닭과 [다시 시도](항목 117 누름 점검: 알림만 뜨고 다시 받을 길이 없었다) */
const U = { course: 0, rows: [] as Usage[], ok: false, err: "" };
async function loadUsage(app: App): Promise<void> {
  // 과정을 빨리 바꾸면 늦게 온 앞 과정의 쓰임 수는 버린다(앞 과정 숫자로 새 과정 반을 숨기거나 지우는 판단을 하지 않게)
  const c = S.courseId;
  U.course = c; U.err = "";
  try { const rows = (await api<{ usage: Usage[] }>("classUsage", { course_id: c })).usage; if (U.course !== c) return; U.rows = rows; U.ok = true; }
  catch (e) { if (U.course !== c) return; U.rows = []; U.ok = false; U.err = errMsg(e); }
  app.redraw();
}
const usageOf = (id: unknown) => U.rows.find((u) => u.id === id);
const usageText = (u: Usage | undefined) => !u ? "" : [u.students && `학생 ${u.students}명`, u.left && `그만둔 학생 ${u.left}명`, (u.slots + u.sessions) && `시간표 ${u.slots + u.sessions}칸`,
  u.curriculum && `진도 ${u.curriculum}칸`, u.records && `성적 ${u.records}건`, u.followups && `조치 ${u.followups}건`].filter(Boolean).join(" · ");
const usedAny = (u: Usage | undefined) => !!u && u.students + u.left + u.slots + u.sessions + u.curriculum + u.records + u.followups > 0;

/** 수강 중 학생이 남은 반: 삭제하거나 숨기지 못한다고 알리고 반편성으로 가는 길을 준다(제목은 누른 일에 맞춰: 삭제 / 숨기기) */
async function toRoster(app: App, msg: string, close?: () => void, what: "삭제" | "숨기기" = "숨기기"): Promise<void> {
  if (!await ask(`반 ${what} 전에`, msg, S.termId ? "학생·반편성으로" : "확인") || !S.termId) return;
  close?.();
  go(app.ws, "class", String(S.termId), "roster");
}

type Kind = "course" | "term" | "subject" | "class";
const KO: Record<Kind, string> = { course: "과정", term: "학기", subject: "과목", class: "반" };

/** 칸 저장으로 고칠 수 있는 칸(서버 lib/class_tt.ts SETUP_FIELDS 와 같음) */
const FIELDS: Record<Kind, string[]> = {
  course: ["name", "sort", "active"], term: ["name", "starts_on", "ends_on", "sort"],
  subject: ["name", "category", "emoji", "sort", "active"], class: ["name", "short", "sort", "active", "homeroom_staff_id"],
};
const FIELD_KO: Record<string, string> = { name: "이름", short: "약어", sort: "순서", active: "목록에 보이기", homeroom_staff_id: "담임 강사", category: "구분", emoji: "이모지", starts_on: "시작일", ends_on: "끝나는 날" };
const ARR = { course: "courses", term: "terms", subject: "subjects", class: "classes" } as const;
/** 창의 글 → 보낼 값(순서는 숫자, 보이기는 참·거짓, 날짜·담임은 비우면 null) */
const norm = (k: string, v: unknown): unknown => k === "sort" ? (v === "" || v == null ? 0 : Number(v)) : k === "active" ? v !== false
  : k === "starts_on" || k === "ends_on" || k === "homeroom_staff_id" ? (v ? String(v) : null) : String(v ?? "").trim();
const showSetup = (k: string, v: unknown): string => k === "active" ? (v === false ? "숨김" : "보임") : k === "homeroom_staff_id" ? staffName(v == null ? null : String(v)) || "미정" : v == null ? "" : String(v);
/** 서버가 돌려준 그 항목 한 줄로 화면 자료를 고친다(설정 전체를 다시 받지 않음) */
function patchMeta(kind: Kind, row: Record<string, unknown>): void {
  const list = S.meta?.[ARR[kind]] as unknown as Record<string, unknown>[] | undefined;
  const x = list?.find((y) => y.id === row.id);
  if (x) { Object.assign(x, row); metaDirty.n++; }
}

/** 있는 항목 고치기: 바뀐 칸만 차례로 setupCell. 충돌이면 창으로 묻고, 내 값이면 지금 값을 from 으로 다시 */
async function saveCells(app: App, kind: Kind, cur: Record<string, unknown>, f: Record<string, unknown>, close: () => void, sent?: () => void): Promise<boolean> {
  const changed = FIELDS[kind].filter((k) => norm(k, f[k]) !== norm(k, cur[k]));
  if (!changed.length) return true;
  let kept = 0, resort = false;
  try {
    await saveOnce(app, "setup", async () => {
      for (const k of changed) {
        const value = norm(k, f[k]);
        let from: unknown = cur[k] ?? null;
        for (;;) {
          const r = await api<{ ok: boolean; conflict?: boolean; row: Record<string, unknown>; value: unknown }>("setupCell", { kind, id: cur.id, field: k, value, from });
          patchMeta(kind, r.row);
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
    if (isCode(e, "class_has_students")) await toRoster(app, errMsg(e), close, "숨기기");
    else toast(saveErr(e), "bad");
    app.redraw();
    return false;
  }
  if (resort) await loadMeta(app); // 순서를 바꿨으면 목록 순서를 서버 기준으로
  if (kind === "class") void loadUsage(app);
  toast(kept ? "다른 분이 먼저 바꾼 칸은 그대로 두었습니다." : "저장했습니다.", kept ? undefined : "ok");
  app.redraw();
  return true;
}

/** sent = 서버 응답을 받은 때(성공·실패 모두). 창의 '저장 중'(바쁨)을 여기서 끈다 — 이어서 주소를 바꾸면(새 과정·지운 학기) 저장 중 물음이 뜨지 않게 */
async function call(app: App, body: Record<string, unknown>, msg: string, close?: () => void, sent?: () => void): Promise<boolean> {
  try {
    const before = new Set((S.meta?.courses ?? []).map((c) => c.id));
    const r = await saveOnce(app, "setup", () => api<Meta & { result?: string }>("classSetup", { course_id: S.courseId, ...body }));
    sent?.();
    setMeta(r);
    // 지금 보던 학기를 지웠으면 '찾을 수 없음' 화면이 아니라 같은 과정의 기본 학기 설정으로(학기가 하나도 안 남으면 그 과정의 설정 c<과정 id>, #183 검수 1).
    // 과정을 새로 만들었으면 그 과정이 골라진 채 설정으로 — 학기 [+ 추가]가 새 과정에 붙는다(검수 2)
    const made = body.kind === "course" && !body.id ? r.courses.find((c) => !before.has(c.id)) : undefined;
    // 화면은 주소 그대로: 설정 주소에서 만들면 설정, 화면 없는 주소(빈 자료의 #/<ws>/class)면 화면도 비워 첫 학기를 넣으면 전처럼 수업 현황으로
    const keep = parseRoute().parts[1];
    if (made) go(app.ws, "class", `c${made.id}`, ...(keep ? [keep] : []));
    else if (S.termId && !r.terms.some((t) => t.id === S.termId)) {
      const t = pickTerm(r.terms.filter((x) => x.course_id === S.courseId));
      replaceHash(href(app.ws, "class", t ? String(t.id) : `c${S.courseId}`, "setup"));
    }
    toast(r.result === "hidden" ? "쓰인 곳이 있어 목록에서 숨겼습니다." : msg, "ok");
    if (body.kind === "class") void loadUsage(app);
    app.redraw();
    return true;
  } catch (e) {
    sent?.();
    if ((e as { code?: string }).code === "class_has_students") await toRoster(app, errMsg(e), close, body.remove === true ? "삭제" : "숨기기");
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

function edit(app: App, kind: Kind, cur: Record<string, unknown> | null): void {
  const f: Record<string, unknown> = { name: "", sort: 0, category: "수학", emoji: "", starts_on: "", ends_on: "", active: true, ...(kind === "class" ? { homeroom_staff_id: "", short: "" } : {}), ...(cur ?? {}) };
  const inp = (k: string, label: string, type = "text") => html`<label class="fld"><span>${label}</span><input type=${type} .value=${String(f[k] ?? "")}
    @input=${(e: Event) => { f[k] = (e.target as HTMLInputElement).value; }}></label>`;
  const st = { busy: false }; // 저장을 기다리는 동안 저장 단추를 막는다(느린 인터넷에서 두 번 눌러 두 개 생기지 않게)
  const save = async (close: () => void, redraw: () => void) => {
    if (st.busy) return;
    st.busy = true; redraw();
    const ok = cur ? await saveCells(app, kind, cur, f, close, () => { st.busy = false; }) : await call(app, { kind, ...f, course_id: kind === "course" ? undefined : S.courseId }, "저장했습니다.", close, () => { st.busy = false; });
    st.busy = false;
    if (ok) close(); else redraw(); // 실패 알림은 call() 이 띄운다(창은 열어 두어 고쳐서 다시 저장)
  };
  openDialog(`${KO[kind]} ${cur ? "고치기" : "추가"}`, (close, redraw) => html`<div class="db"><div class="form">
    ${inp("name", "이름")}${kind === "class" ? inp("short", "약어(선택, 10자 · 입력 현황 머리글·인원 막대)") : nothing}${inp("sort", "순서", "number")}
    ${kind === "subject" ? html`<label class="fld"><span>구분</span><select @change=${(e: Event) => { f.category = (e.target as HTMLSelectElement).value; }}>
      ${["수학", "과학", "기타"].map((c) => html`<option ?selected=${c === f.category}>${c}</option>`)}</select></label>${inp("emoji", "이모지(선택)")}` : nothing}
    ${kind === "term" ? html`${inp("starts_on", "시작일", "date")}${inp("ends_on", "끝나는 날", "date")}` : nothing}
    ${kind === "class" ? html`<label class="fld"><span>담임 강사</span><select aria-label="담임 강사" @change=${(e: Event) => { f.homeroom_staff_id = (e.target as HTMLSelectElement).value; }}>
      <option value="">미정</option>${(S.meta?.staff ?? []).filter((s) => s.active || s.id === f.homeroom_staff_id).map((s) => html`<option value=${s.id} ?selected=${s.id === f.homeroom_staff_id}>${s.name}</option>`)}</select></label>` : nothing}
    ${cur && kind !== "term" ? html`<label class="full" style="display:flex;gap:6px;align-items:center"><input type="checkbox" .checked=${f.active !== false}
      @change=${(e: Event) => { f.active = (e.target as HTMLInputElement).checked; }}>목록에 보이기</label>` : nothing}
  </div></div><div class="df">
    ${cur && kind !== "course" ? html`<button class="btn bad" ?disabled=${st.busy} @click=${async () => {
      // 지우는 동안도 바쁨(닫거나 옮기면 '저장은 끝까지 됩니다' 물음 — 확인 창(ask)에 답하는 동안은 빼고)
      const send: Send = (fn) => { st.busy = true; redraw(); const sent = () => { st.busy = false; }; return fn(sent).finally(() => { sent(); redraw(); }); };
      if (kind === "class") return void await removeClass(app, cur, close, send);
      if (await ask(`${KO[kind]} 삭제`, `${String(cur.name)} 을(를) 삭제할까요? 시간표·진도·조치 기록에 쓰인 적이 있으면 삭제하지 않고 목록에서만 숨깁니다.`, "삭제")
        && await send((sent) => call(app, { kind, id: cur.id, remove: true }, "삭제했습니다.", undefined, sent))) close();
    }}>삭제</button>` : nothing}
    <div class="sp"></div><button class="btn" @click=${close}>취소</button>
    <button class="btn pri" ?disabled=${st.busy} @click=${() => save(close, redraw)}>${st.busy ? "저장 중…" : "저장"}</button></div>`, { leave: savingLeave(() => st.busy) });
}

const list = (app: App, kind: Kind, items: Record<string, unknown>[], sub: (x: Record<string, unknown>) => string) => html`
  <div class="card"><div class="ch"><h3>${KO[kind]}</h3><span class="chip">${items.length}</span><div class="sp"></div>
    ${kind !== "course" && !S.courseId ? nothing : html`<button class="btn sm" @click=${() => edit(app, kind, null)}>+ 추가</button>`}</div>
    <div class="cb" style="padding:4px 8px">${items.length ? items.map((x) => html`<a class="item" @click=${() => edit(app, kind, x)}>
      ${String(x.name)}${x.active === false ? html`<span class="chip">숨김</span>` : nothing}<small>${dt(sub(x))}</small></a>`)
      : html`<div class="note" style="padding:8px">${kind === "term" && S.courseId ? "이 과정에 아직 학기가 없습니다. [+ 추가]로 첫 학기를 넣으세요." : kind !== "course" && !S.courseId ? "없습니다." : `아직 없습니다. [+ 추가]로 넣으세요.`}</div>`}</div></div>`;

async function move(app: App, id: number, d: -1 | 1): Promise<void> {
  const ids = classes(true).map((c) => c.id), i = ids.indexOf(id), j = i + d;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  try { setMeta(await saveOnce(app, "setup", () => api<Meta>("classOrder", { course_id: S.courseId, ids }))); app.redraw(); } catch (e) { toast(errMsg(e), "bad"); }
}

/** 반 목록 표: 반(이름 · 약어 · 묶인 자료 · 담임 — 누르면 고치기 창) · 올리기 · 내리기(사이트 순서 칸과 같은 꼴 — 총괄 12-21) */
function classList(app: App): TemplateResult {
  const ks = classes(true);
  const hr = (k: Klass) => S.meta?.staff.find((s) => s.id === k.homeroom_staff_id)?.name;
  return html`<div class="card"><div class="ch"><h3>반</h3><span class="chip">${ks.filter((k) => k.active).length}</span><div class="sp"></div>
    ${S.courseId ? html`<button class="btn sm" @click=${() => edit(app, "class", null)}>+ 추가</button>` : nothing}</div>
    ${U.err ? html`<div class="cb">${failHere(`반마다 묶인 자료 수를 받지 못했습니다 — ${U.err}`, () => { U.course = 0; U.err = ""; app.redraw(); })}</div>` : nothing}
    <div class="cb" style="padding:4px 8px">${ks.length ? html`<div class="tbox"><table class="t" aria-label="반 목록"><thead><tr><th>반</th><th>올리기</th><th>내리기</th></tr></thead><tbody>${ks.map((k, i) => html`<tr><td>
      <a class="item" style="display:block;min-width:0;text-align:center" @click=${() => edit(app, "class", k as unknown as Record<string, unknown>)}><span class="kn" style="display:inline-block;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis">${k.name}</span>${k.short ? html` <span class="chip">${k.short}</span>` : nothing}
        ${k.active ? nothing : html`<span class="chip">숨김</span>`}<small style="display:block">${[usageText(usageOf(k.id)), hr(k) ? `담임 ${hr(k)}` : ""].filter(Boolean).join(" · ")}</small></a></td>
      <td class="act"><button class="btn sm" aria-label=${`${k.name} 위로`} ?disabled=${i === 0} @click=${() => void move(app, k.id, -1)}>위로</button></td>
      <td class="act"><button class="btn sm" aria-label=${`${k.name} 아래로`} ?disabled=${i === ks.length - 1} @click=${() => void move(app, k.id, 1)}>아래로</button></td></tr>`)}</tbody></table></div>`
      : html`<div class="note" style="padding:8px">${S.courseId ? "아직 반이 없습니다. [+ 추가]로 넣으세요." : "없습니다."}</div>`}
      <div class="note" style="padding:6px 2px">반 이름을 바꾸면 시간표·진도·성적·리포트에 바로 바뀌어 보입니다. 수강 중 학생이 있는 반은 먼저 학생을 옮겨야 숨길 수 있고, 시간표·성적이 묶인 반은 삭제하지 않고 숨깁니다.</div></div></div>`;
}

export function setupMain(app: App): TemplateResult {
  const m = S.meta!;
  if (S.courseId && U.course !== S.courseId) void loadUsage(app);
  const course = m.courses.find((c) => c.id === S.courseId);
  return html`${head({ cond: classCond(app), title: "실전특강 설정", tabs: innerTabs(app, "settings"), tab: "setup", chips: course ? html`<span class="chip">${course.name}</span>` : undefined,
    save: saveView(app, "setup"), actions: classLogButton(app, "setup", () => loadMeta(app)) })}
  <div class="content">
    <div class="kpis" style="grid-template-columns:repeat(2,minmax(0,1fr))">
      ${list(app, "course", m.courses as unknown as Record<string, unknown>[], (x) => (x.id === S.courseId ? "지금 보는 과정" : ""))}
      ${list(app, "term", terms() as unknown as Record<string, unknown>[], (x) => [x.starts_on, x.ends_on].filter(Boolean).join(" ~ "))}
      ${list(app, "subject", subjects() as unknown as Record<string, unknown>[], (x) => `${String(x.category)} ${String(x.emoji)}`)}
      ${classList(app)}
    </div>
    <div class="card"><div class="ch"><h3>강사</h3><span class="chip">${m.staff.filter((s) => s.active).length}</span><div class="sp"></div>
      ${app.me.user.is_owner ? html`<a class="btn sm" href=${href(app.ws, "admin", "org")}>관리에서 고치기</a>` : nothing}</div>
      <div class="cb">${m.staff.length ? m.staff.map((s) => html`<span class="chip" style="margin:0 6px 6px 0">${s.name}${s.subjects.length ? ` · ${s.subjects.join("·")}` : ""}${s.active ? "" : " (숨김)"}</span>`)
        : html`<div class="note">강사는 원장님이 관리 › 센터·학교·강사에서 넣습니다.</div>`}</div></div>
    ${letterTextsCard(app)}
    ${S.termId ? nothing : html`<p class="note">과정과 학기를 만들면 시간표·진도 화면이 열립니다.</p>`}
    ${S.termId ? html`<p class="note"><a href="#" @click=${(e: Event) => { e.preventDefault(); go(app.ws, "class", String(S.termId), "overview"); }}>수업 현황으로</a></p>` : nothing}
  </div>`;
}
