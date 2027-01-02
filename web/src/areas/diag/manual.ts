// 온라인 진단 › 점수 직접 넣기(성적·온라인 진단 편집): 종이 시험·밖에서 본 응시의 점수를 선생님이 넣는다(원본 saveStudentScore, 대조표 C-13).
//   두 꼴: 문항별(문항마다 점수 — 문제은행 열람 권한으로 문항 목록을 받음) · 영역별(영역 5칸). 만점을 넘는 점수는 서버가 거절.
//   새로 넣기 = 응시 기록 한 줄(출처 '점수 직접 넣기', 확정) · 아래 목록의 [고치기] = 같은 줄의 점수를 바꿈(그사이 바뀜 확인).
//   문항별로 넣은 기록을 문제은행 열람 권한 없이 고치면 점수 칸을 보이지 않고 이름·학년·학급·응시일만 고친다(diagAttemptSave) — 안 보이는 점수를 0 으로 덮지 않게.
//   학년을 고르면 그 학년의 등록 학급만 고른다(classpick.ts, B-42). 점수를 넣으면 학급을 추천하고(원본 calcAndRecommendClass06 — 사람이 고르기 전까지는 추천을 따라감),
//   추천과 다른 학급을 고르면 묻는다(원본 학급 변경 경고). 학년은 시험지의 대상 학년이 저절로 들어가고 다른 학년을 고르면 묻는다(원본 handleScoreCategoryChange · handleGradeChange06).
//   넣은 뒤에는 방금 넣은 학년이 남는다(원본 clearScoreInputs — 다른 학년 학생 여럿을 이어 넣을 때 대상 학년으로 돌아가 틀리게 들어가지 않게). 문항별↔영역별을 바꿀 때 넣은 점수가 있으면 묻고(원본 toggleQScoreMode·switchScoreInputMode),
//   [초기화]는 넣은 것을 모두 비운다(원본 clearScoreInputs — 넣은 것이 있으면 묻는다).
//   서버: diagManualSave(supabase/functions/api/areas/diag/manual.ts) · 고칠 값 읽기 diagGradeGet(문항별)·diagReport(영역별) · 목록 diagAttempts.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { normGrade, SECTION_KO, SECTIONS } from "../../shared/core/diag_calc";
import { type LostKeys, lostKeys, sendKeys } from "../../shared/core/resend";
import { table, type TableState } from "../../shared/ui/table";
import { guardLeave } from "../../shared/ui/dialog";
import { pressEnd, saveWait } from "../../shared/ui/leave_wait";
import { refused } from "../../shared/ui/save_state";
import { saidAs } from "../../shared/ui/net_lost";
import { ask, busyFlag, errMsg, nw, openChoice, toast, ymd, ymdhm } from "../../shared/ui/ui";
import { type LinkAsk, sendRename } from "./link_ask";
import { paperMoved, seenOf } from "./manual_moved";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { head, withHead } from "../../shell/layout";
import { paperOf, S } from "./bank/state";
import { type AttemptRow, paperChip, pickFirst, pt, score, ymdIn } from "./common";
import { classesOf, classesReady, classField, classGrades, gradeField, loadClasses, recommendOf } from "./classpick";
import { enterNo, newest } from "./bank/fresh";
import { kstDay } from "../../shared/core/kst";
import { josa } from "../../shared/core/josa";

type Mode = "items" | "sections";
interface Form { id: number | null; ver: number; taker_name: string; grade: string; class_name: string; test_date: string; mode: Mode; items: Record<string, string>; sections: Record<string, string>;
  /** 점수는 그대로(문항별 기록인데 문항 목록을 볼 권한이 없음) — 이름·학년·학급·응시일만 고침 */ keep: boolean;
  /** 학급이 추천을 따라가는 중(사람이 학급을 고르면 false — 원본처럼 점수가 바뀌어도 덮지 않음) */ auto: boolean;
  /** 학년이 시험지의 대상 학년을 따라가는 중(사람이 다른 학년을 고르거나 비우면 false). 저절로 든 학년만으로는 고친 것으로 치지 않는다 */ gauto: boolean }
const blank = (): Form => ({ id: null, ver: 0, taker_name: "", grade: "", class_name: "", test_date: kstDay(), mode: "items", items: {}, sections: {}, keep: false, auto: true, gauto: true });
/** 이 시험지의 대상 학년(등록 학년에 있을 때만, 등록 학년이 하나도 없으면 글자 그대로). 없으면 "" */
function recGrade(): string {
  const t = (paperOf(S.pid)?.target_grade ?? "").trim(), gs = classGrades();
  if (!t || !classesReady()) return "";
  return gs.length ? gs.find((g) => normGrade(g) === normGrade(t)) ?? "" : t.length <= 10 ? t : "";
}
/** 넣은 뒤의 빈 칸: 대상 학년이 있는 시험지는 방금 넣은 학년을 남긴다 */
const after = (sent: Form): Form => (recGrade() ? { ...blank(), grade: sent.grade, gauto: sent.gauto } : blank());
const C = { ws: "", pid: -1, f: blank(), base: "", err: "", rows: null as AttemptRow[] | null, all: [] as AttemptRow[], at: 0 }, turn = newest(), editTurn = newest();
/** 고쳤는지 견줄 모양: 이름·학년·학급·응시일·넣은 점수(빈 칸은 뺌). 입력 꼴(문항별·영역별)만 바꾼 것은 고친 것으로 치지 않는다 */
const filled = (o: Record<string, string>) => Object.entries(o).filter(([, v]) => v.trim() !== "").sort(([a], [b]) => a.localeCompare(b));
const snap = (f: Form): string => JSON.stringify([f.id, f.taker_name.trim(), f.gauto ? "" : f.grade, f.class_name, f.test_date, filled(f.items), filled(f.sections)]);
/** 칸을 새로 채운다(빈 칸·고칠 기록 불러오기·저장 뒤) — 이때의 모양이 고치지 않은 기준 */
const setF = (f: Form): void => { C.f = f; C.base = snap(f); };
C.base = snap(C.f);
/** 넣거나 고친 것을 저장하지 않음 */
export const manualDirty = (): boolean => snap(C.f) !== C.base;
// 다른 화면으로 옮기거나(주소의 ? 앞) 시험지를 바꾸면(p=) 쓰던 칸이 비워지므로 공용 물음. 새로 고침·탭 닫기는 ui.ts beforeunload 가 같은 dirty 를 본다
const pidOf = (h: string) => new URLSearchParams(h.split("?")[1] ?? "").get("p") ?? "";
/** [넣기] · [저장]을 보내고 답을 기다리는 중이면 묻지 않고 기다린다(이미 들어간 것을 없어진다고 말하지 않게) */
const SW = saveWait();
guardLeave({ dirty: manualDirty, saving: SW.now, leaves: (old, now) => old.split("?")[0] !== now.split("?")[0] || pidOf(old) !== pidOf(now), discard: () => { setF(blank()); SW.drop(); },
  msg: "직접 넣던 점수를 아직 저장하지 않았습니다. 옮기면 넣은 이름·점수가 없어집니다." });
const KEYS = sendKeys();
/** 답을 못 받은(들어갔는지 모르는) 새 기록의 열쇠. 점수를 고쳐 다시 넣으면 앞 열쇠를 같이 보내 서버가 그 기록을 고친다(같은 학생이 둘이 되지 않게).
 *  칸은 늘 열려 있어 다음 학생을 이어 넣을 수 있다 — 시험지나 이름이 달라지면 앞 열쇠를 버린다(앞 학생 기록을 다음 학생으로 고치지 않게) */
let lost: { who: string; keys: LostKeys } | null = null;
const sv = busyFlag();
const TS: TableState = { sort: "", desc: false };

async function loadRows(app: App): Promise<void> {
  const on = turn();
  C.at = enterNo();
  try { const d = await api<{ rows: AttemptRow[] }>("diagAttempts", { paper_id: S.pid }); if (!on()) return; C.all = d.rows; C.rows = C.all.filter((r) => r.source === "manual"); } catch (e) { if (!on()) return; C.err = errMsg(e); }
  app.redraw();
}

export function manualMain(app: App): TemplateResult {
  if (C.ws !== app.ws) { Object.assign(C, { ws: app.ws, pid: -1, err: "", rows: null, all: [] }); setF(blank()); }
  void loadClasses(app.ws, app.redraw);
  if (!S.pid) return withHead(head({ title: "점수 직접 넣기" }), pickFirst("점수 직접 넣기", app));
  if (C.pid !== S.pid) { C.pid = S.pid; setF(blank()); C.rows = null; C.err = ""; void loadRows(app); } else if (C.at !== enterNo()) void loadRows(app);
  const f = C.f, recG = recGrade();
  if (f.gauto && f.grade !== recG && (!f.grade || !manualDirty())) f.grade = recG; // 쓰는 중에 대상 학년이 바뀌어도 보이던 학년을 말없이 바꾸지 않는다
  const qs = S.parts?.questions ?? null, itemsOk = can(app, "bank", "viewer");
  if (!itemsOk && f.mode === "items" && !f.keep) f.mode = "sections";
  const maxOf = (sec: string) => (qs ?? []).filter((q) => q.section === sec).reduce((a, q) => a + q.score, 0);
  /** 영역별 칸: 문항이 있는 영역만(없는 영역은 만점 0 이라 서버가 받지 않음). 문항을 아직 못 받았거나 하나도 없으면 다섯 칸 모두 · 이미 점수가 든 칸도 보임 */
  const secs = SECTIONS.filter((s) => !qs?.length || maxOf(s) > 0 || Number(f.sections[s] ?? 0) !== 0);
  const set = (k: keyof Form, v: string) => { (f as unknown as Record<string, unknown>)[k] = v; app.redraw(); };
  const hd = head({ title: "점수 직접 넣기", chips: html`${paperChip()}${f.id ? html`<span class="chip warn">고치는 중</span>` : nothing}` });
  const sum = f.mode === "items" ? Object.values(f.items).reduce((a, v) => a + (Number(v) || 0), 0) : Object.values(f.sections).reduce((a, v) => a + (Number(v) || 0), 0);
  // 학급 추천(원본: 총점이 0 이면 추천하지 않음) — 사람이 학급을 고르기 전까지는 추천 학급을 따라간다
  const rec = f.keep ? null : recommendOf(C.all, f.grade, sum > 0 ? sum : null);
  if (f.auto && f.class_name !== (rec ?? "")) f.class_name = rec ?? ""; // 0점으로 고쳐 추천이 없어지면 앞 점수의 학급도 비움
  return withHead(hd, html`<div class="content diag">
    <div class="card" ?inert=${sv.busy && !!f.id}><div class="ch"><h3>${f.id ? "기록 고치기" : "새로 넣기"}</h3><span class="note">종이 시험 등 밖에서 본 점수를 넣으면 확정된 응시 기록이 됩니다.</span></div>
      <div class="cb"><div class="form">
        <label class="fld"><span>이름</span><input data-testid="diag-man-name" data-max="40" .value=${live(f.taker_name)} @input=${(e: Event) => set("taker_name", (e.target as HTMLInputElement).value)}></label>
        ${gradeField({ value: f.grade, testid: "diag-man-grade", onPick: (v) => void pickGrade(app, v) })}
        ${classField({ grade: f.grade, value: f.class_name, rec: f.keep ? undefined : rec, testid: "diag-man-class", onPick: (v) => void pickClass(app, v, rec) })}
        <label class="fld"><span>응시일</span><input type="date" .value=${live(f.test_date)} @input=${(e: Event) => set("test_date", (e.target as HTMLInputElement).value)}></label>
        ${f.keep ? html`<p class="fld full note" data-testid="diag-man-keep">이 기록은 문항별로 넣은 점수입니다. 문항별 점수는 문제은행 열람 권한이 있어야 보이므로 여기서는 이름·학년·학급·응시일만 고치고 점수는 그대로 둡니다.</p>` : html`<div class="fld full"><span>입력 꼴</span><div class="diag-row" role="group" aria-label="입력 꼴">
          <button class="btn sm" data-testid="diag-man-items-mode" aria-pressed=${f.mode === "items" ? "true" : "false"} ?disabled=${!itemsOk} @click=${() => void switchMode(app, "items")}>문항별</button>
          <button class="btn sm" data-testid="diag-man-sections" aria-pressed=${f.mode === "sections" ? "true" : "false"} @click=${() => void switchMode(app, "sections")}>영역별</button>
          ${itemsOk ? nothing : html`<span class="note">문항별 입력은 문제은행 열람 권한이 있어야 합니다.</span>`}</div></div>`}
      </div>
      ${f.keep ? nothing : f.mode === "items" ? (qs === null ? html`<div class="loading">불러오는 중…</div>` : qs.length ? html`<div class="diag-scores" data-testid="diag-man-items">${qs.map((q) => html`<label class="diag-sc">
          <span>${q.no}번 <small class="note">${SECTION_KO[q.section as keyof typeof SECTION_KO] ?? q.section}</small></span>
          <span class="diag-inline"><input class="diag-score" type="number" min="0" max=${q.score} step="0.5" inputmode="decimal" aria-label=${`${q.no}번 점수`} .value=${live(f.items[String(q.id)] ?? "")}
            @input=${(e: Event) => { f.items[String(q.id)] = (e.target as HTMLInputElement).value; app.redraw(); }}> / ${pt(q.score)}</span></label>`)}</div>`
        : html`<div class="empty">이 시험지에 문항이 없습니다. 영역별로 넣으세요.</div>`)
      : html`<div class="diag-scores" data-testid="diag-man-sec">${secs.map((s) => html`<label class="diag-sc"><span>${SECTION_KO[s]}</span>
          <span class="diag-inline"><input class="diag-score" type="number" min="0" step="0.5" inputmode="decimal" aria-label=${`${SECTION_KO[s]} 점수`} .value=${live(f.sections[s] ?? "")}
            @input=${(e: Event) => { f.sections[s] = (e.target as HTMLInputElement).value; app.redraw(); }}>${qs ? html` / ${pt(maxOf(s))}` : nothing}</span></label>`)}</div>`}
      ${f.keep ? nothing : html`<p class="note diag-gap">합계 <b>${pt(sum)}</b>점 · 빈 칸은 0점으로 저장합니다.</p>`}
      ${C.err ? html`<div class="diag-err diag-gap" role="alert">${C.err}</div>` : nothing}
      <div class="diag-row diag-gap"><button class="btn" data-testid="diag-man-reset" ?disabled=${sv.busy} @click=${() => void reset(app)}>비우기</button><div class="sp"></div>${f.id ? html`<button class="btn" @click=${() => void stopEdit(app)}>고치기 그만두기</button>` : nothing}
        <button class="btn pri" data-testid="diag-man-save" ?disabled=${sv.busy || !f.taker_name.trim()} @click=${() => void save(app)}>${f.id ? "저장" : "넣기"}</button></div>
    </div></div>
    <div class="card"><div class="ch"><h3>직접 넣은 기록</h3>${C.rows ? html`<span class="chip">${C.rows.length}건</span>` : nothing}</div>
      <div class="cb flush" data-testid="diag-man-list">${C.rows ? table(C.rows, [
        { key: "name", label: "이름", value: (r) => r.taker_name, left: true },
        { key: "grade", label: "학년", value: (r) => r.grade_at ?? "" },
        { key: "cls", label: "학급", value: (r) => r.class_name || "-" },
        { key: "date", label: "응시일", value: (r) => r.test_date, cell: (r) => nw(ymd(r.test_date)) || "-" },
        { key: "score", label: "점수", value: (r) => r.total, num: true, high: true, cell: (r) => score(r.total, r.max) },
        { key: "act", label: "고치기", value: () => null, cell: (r) => html`<button class="btn sm" @click=${() => void edit(app, r)}>고치기</button>` },
      ], TS, { redraw: app.redraw, empty: "아직 직접 넣은 기록이 없습니다." }) : html`<div class="loading">불러오는 중…</div>`}</div></div>
  </div>`);
}

async function edit(app: App, r0: AttemptRow): Promise<void> {
  let r = r0;
  // 쓰던 칸에 저장하지 않은 것이 있으면 덮기 전에 묻는다([머무르기]면 쓰던 값 그대로)
  const sure = async () => !manualDirty() || await ask("고칠 기록 불러오기", `직접 넣던 점수를 아직 저장하지 않았습니다. ‘${r.taker_name}’ 기록을 불러오면 넣은 이름·점수가 없어집니다. 불러올까요?`, "버리고 불러오기", "머무르기");
  if (!(await sure())) return;
  const turnOn = editTurn(), was = snap(C.f), pid = S.pid, on = () => turnOn() && S.pid === pid; // 기다리는 사이 다른 줄의 [고치기]를 누르거나 시험지를 바꾸면 열지도 알리지도 않는다
  try {
    const g = await api<{ attempt: { ver: number }; items: { question_id: number | null; score: number | null }[] }>("diagGradeGet", { attempt_id: r.id });
    // 목록을 받은 뒤 다른 분이 고쳤으면(판이 다름) 이름 · 학년 · 학급 · 응시일도 새 목록에서 — 옛 줄의 값에 새 판을 붙이면 저장할 때 그분이 고친 것을 말없이 되돌린다
    if (!on()) return;
    if (g.attempt.ver !== r.ver) { await loadRows(app); r = C.rows?.find((x) => x.id === r0.id) ?? r; if (r.ver !== g.attempt.ver) throw new Error("그사이 다른 분이 이 기록을 고치고 있습니다. 다시 [고치기]를 눌러 주세요."); }
    const f: Form = { ...blank(), auto: false, gauto: false, id: r.id, ver: g.attempt.ver, taker_name: r.taker_name, grade: r.grade_at ?? "", class_name: r.class_name, test_date: ymdIn(r.test_date) };
    if (g.items.length) {
      f.mode = "items"; f.keep = !can(app, "bank", "viewer");
      for (const it of g.items) if (it.question_id != null) f.items[String(it.question_id)] = it.score == null ? "" : String(it.score);
    } else {
      f.mode = "sections";
      const rep = await api<{ sections: { key: string; s: number }[] }>("diagReport", { attempt_id: r.id });
      for (const s of rep.sections) f.sections[s.key] = String(s.s);
    }
    if (!on() || (snap(C.f) !== was && !(await sure()))) return; // 칸을 새로 쳤으면 묻는다
    setF(f); C.err = "";
  } catch (e) { if (on()) toast(errMsg(e), "bad"); }
  app.redraw();
}

/** 새로 넣는 동안 사람이 새로 친 것만(다음 학생 이름 등 — 고칠 것 34번에 더함: 칸을 비우며 같이 지웠음). 없으면 null. 저절로 따라간 추천 학급은 새로 친 것이 아님 */
function typedSince(f: Form, sent: Form): Form | null {
  const n = after(sent), empty = snap(n);
  for (const k of ["taker_name", "test_date"] as const) if (f[k] !== sent[k]) n[k] = f[k];
  if (f.grade !== sent.grade) { n.grade = f.grade; n.gauto = f.gauto; }
  if (!f.auto && f.class_name !== sent.class_name) { n.class_name = f.class_name; n.auto = false; withGrade(n, f); }
  for (const k of ["items", "sections"] as const) for (const [q, v] of Object.entries(f[k])) if (v !== (sent[k][q] ?? "")) n[k][q] = v;
  if (snap(n) === empty) return null;
  n.mode = f.mode;
  return n;
}

interface Had { grade: string; class_name: string; total: number | null }
/** 답을 못 받은 앞 기록과 이름은 같은데 학년 · 학급이 다름: 같은 학생을 고친 것(true) · 다른 학생(false) · 취소(null) */
function sameKid(v: { taker_name: string; grade: string; class_name: string }, had: Had): Promise<boolean | null> {
  const who = (x: { grade: string; class_name: string }) => [x.grade || "학년 없음", x.class_name || "학급 없음"].join(" · ");
  return new Promise((done) => openChoice("같은 학생인가요?", (close) => { const pick = (x: boolean | null) => () => { done(x); close(); }; return html`<div class="db">앞서 보낸 ‘${v.taker_name}’ 기록이 이미 들어가 있습니다.<br>
      앞 기록: <b>${who(had)}</b> · ${had.total == null ? "-" : pt(had.total)}점<br>지금 넣는 것: <b>${who(v)}</b></div>
    <div class="df"><button class="btn" @click=${pick(null)}>취소</button><div class="sp"></div>
      <button class="btn" data-testid="diag-man-other" @click=${pick(false)}>다른 학생(새로 넣기)</button>
      <button class="btn pri" data-testid="diag-man-same" @click=${pick(true)}>같은 학생(앞 기록 고치기)</button></div>`; }, { leave: null, onClose: () => done(null) }));
}

interface Dup { grade: string; class_name: string; at: string; /** 같은 기록의 건수 */ n: number }
/** 이 시험지에 이름 · 응시일 · 총점이 같은 기록이 이미 있음: 하나 더 넣을지(목록 90번). 이름이 같은 다른 학생일 수 있어 막지 않는다 */
const addMore = (v: { taker_name: string }, d: Dup): Promise<boolean> =>
  ask("같은 기록이 이미 있습니다", html`이 시험지에 이름 · 응시일 · 총점이 같은 기록이 이미 있습니다.<br>
    이미 있는 기록: <b>${v.taker_name}</b> · ${d.grade || "학년 없음"} · ${d.class_name || "학급 없음"} · <span style="white-space:nowrap">${ymdhm(d.at)}에 넣음</span>${d.n > 1 ? ` (같은 기록 ${d.n}건 가운데 마지막)` : ""}<br>
    이름이 같은 다른 학생이면 하나 더 넣으세요.`, "하나 더 넣기", "취소");

async function save(app: App): Promise<void> {
  const done = SW.start();
  let ok = false;
  try { ok = await put(app); } finally { done(ok); }
}
/** 보내고 칸을 비운다. 들어갔으면 true */
async function put(app: App): Promise<boolean> {
  const f = C.f, sent = structuredClone(f);
  const pick = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v.trim() !== "").map(([k, v]) => [k, Number(v)]));
  const values = { taker_name: f.taker_name.trim(), grade: f.grade.trim(), class_name: f.class_name.trim(), test_date: f.test_date || null, mode: f.mode,
    items: f.mode === "items" ? pick(f.items) : {}, sections: f.mode === "sections" ? pick(f.sections) : {} };
  C.err = "";
  if (f.id && f.keep) return await keepSave(app, f);
  const pid = S.pid, paper = paperOf(pid)?.name ?? "", who = JSON.stringify([pid, values.taker_name]), sig = [pid, values];
  let keys = lost?.who === who ? lost.keys : lostKeys(KEYS);
  try {
    const seen = seenOf(f.mode), body = f.id ? { id: f.id, ver: f.ver, paper_id: pid, values, seen } : { paper_id: pid, ...keys.of(sig), values, seen, dup_ok: false };
    const send = (b: Record<string, unknown>) => sv.run(app.redraw, () => api<{ id: number; conflict?: boolean; again?: boolean; ask_same?: boolean; had?: Had; ask_dup?: Dup; ask_link?: LinkAsk; ask_items?: boolean }>("diagManualSave", b));
    let r = f.id ? await sendRename(values.taker_name, (link) => send({ ...body, link })) : await send(body);
    if (r?.ask_same && r.had) {
      const same = await sameKid(values, r.had);
      if (same === null) return false; // 쓴 값은 칸에 그대로
      if (!same) { lost = null; keys = lostKeys(KEYS); } // 앞 기록은 두고 새로 넣는다
      r = await send({ paper_id: pid, ...keys.of(sig), values, seen, ...(same ? { same_student: true } : { dup_ok: true }) }); // 다른 학생이라고 답했으면 같은 기록인지 또 묻지 않음
    }
    if (r?.ask_dup) {
      pressEnd(); // 넣은 값을 두고 묻는다 — 화면을 옮겼어도 묻는다
      if (!(await addMore(values, r.ask_dup))) return false; // 쓴 값은 칸에 그대로
      r = await send({ ...body, dup_ok: true });
    }
    if (!r) return false;
    if (r.ask_items) { // 넣은 것 없음 — 새 문항을 보이고 친 점수는 칸에 남긴다
      const why = await paperMoved(app, pid, f, f.id ? "저장" : "넣기");
      if (C.f === f && S.pid === pid) C.err = why;
      else toast(`‘${values.taker_name}’ 점수를 ${f.id ? "저장하지" : "넣지"} 않았습니다. 그사이 ${paper ? `‘${paper}’ ` : ""}시험지의 문항이 바뀌었습니다. 점수 직접 넣기에서 다시 ${f.id ? "고쳐" : "넣어"} 주세요.`, "bad", { away: true, keep: true }); // [그래도 옮기기]로 떠나 칸이 비었다 — 알리지 않으면 들어간 줄 안다
      app.redraw();
      return false;
    }
    if (r.conflict) { toast(saidAs("그사이 다른 분이 이 기록을 고쳤습니다. 다시 불러와 고쳐 주세요.", { of: ["id"] }), "bad"); return false; }
    if (!f.id) { keys.done(sig); lost = null; }
    const next = f.id ? null : typedSince(f, sent);
    toast(`${f.id ? "저장했습니다." : r.again ? "앞서 넣은 기록이 있습니다." : "넣었습니다."}${next ? " 그사이 새로 친 것은 칸에 남겨 두었습니다." : ""}`, next ? "warn" : "ok");
    if (C.f === f) { setF(f.id ? blank() : after(sent)); if (next) C.f = next; if (f.mode !== sent.mode) C.f.mode = f.mode; } // 그사이 다른 기록을 불러왔으면 그 칸을 비우지 않는다
    void loadRows(app);
    app.redraw();
    return true;
  } catch (e) {
    if (!f.id && !refused(e)) {
      keys.lost(sig, false); lost = { who, keys };
      void loadRows(app);
      C.err = `${errMsg(e)} ‘${values.taker_name}’ 기록이 들어갔는지 답을 받지 못했습니다. 아래 [직접 넣은 기록]에 있는지 확인해 주세요. [넣기]를 다시 눌러도 두 번 들어가지 않습니다(점수를 고쳐 넣으면 그 기록이 고쳐집니다).`;
    } else C.err = `${errMsg(e)}${!f.id && typedSince(f, sent) ? ` ‘${sent.taker_name.trim()}’ 기록은 아직 들어가지 않았습니다. 그사이 고친 칸이 섞여 있으니 이름과 점수를 확인하고 다시 넣어 주세요.` : ""}`;
  }
  app.redraw();
  return false;
}

/** 점수는 두고 이름·학년·학급·응시일만 고치기(응시 기록 고치기와 같은 동작) */
async function keepSave(app: App, f: Form): Promise<boolean> {
  try {
    const to = f.taker_name.trim(), r = await sendRename(to, (link) => sv.run(app.redraw, () => api<{ conflict?: boolean; ask_link?: LinkAsk }>("diagAttemptSave", { id: f.id, ver: f.ver, link, values: { taker_name: to, grade: f.grade.trim(), class_name: f.class_name.trim(), test_date: f.test_date || null } })));
    if (!r) return false;
    if (r.conflict) { toast(saidAs("그사이 다른 분이 이 기록을 고쳤습니다. 다시 불러와 고쳐 주세요."), "bad"); return false; }
    toast("저장했습니다.", "ok");
    if (C.f === f) setF(blank()); // 그사이 다른 기록을 불러왔으면 그 칸을 비우지 않는다
    void loadRows(app);
    app.redraw();
    return true;
  } catch (e) { C.err = errMsg(e); }
  app.redraw();
  return false;
}

/** 넣은 점수가 있는가(입력 꼴 하나) */
const hasScores = (o: Record<string, string>) => Object.values(o).some((v) => v.trim() !== "" && Number(v) !== 0);

/** 학년 바꾸기: 시험지의 대상 학년과 다르면 묻는다(고르기 칸일 때만 — 글자 칸은 치는 중마다 묻게 됨). 그 학년에 없는 학급이면 비우고 다시 추천을 따라간다(원본 updateClassDropdown06) */
async function pickGrade(app: App, v: string): Promise<void> {
  const was = C.f, pid = S.pid, rec = recGrade(), other = !!v && !!rec && normGrade(v) !== normGrade(rec);
  if (other && classGrades().length && !(await ask("학년 바꾸기", `이 시험지의 대상 학년은 ‘${rec}’입니다. ${josa(`‘${v}’`, "으로")} 바꿀까요?`, "바꾸기", "그대로 두기"))) { app.redraw(); return; }
  const f = C.f; // 묻는 사이 [넣기]의 답이 와 새 칸이 되었으면 그 칸(다음 학생)에 적는다
  if (S.pid !== pid || f.id !== was.id) { app.redraw(); return; } // 그사이 시험지가 바뀌었거나 [고치기]로 다른 기록이 열렸으면 적지 않는다
  f.grade = v; f.gauto = !f.id && !!rec && v === rec;
  if (f.class_name && !classesOf(v).some((c) => c.name === f.class_name)) { f.class_name = ""; f.auto = true; }
  app.redraw();
}
/** 고른 학급은 그 학년의 것: 넣은 뒤 학년까지 비워지는 시험지(대상 학년 없음)면 고를 때의 학년을 같이 남긴다 */
function withGrade(f: Form, was: Form): void { if (!f.grade && was.grade) { f.grade = was.grade; f.gauto = was.gauto; } }
/** 학급 고르기: 추천과 다른 학급이면 묻는다(원본 학급 변경 경고). 비우면 다시 추천을 따라간다 */
async function pickClass(app: App, v: string, rec: string | null): Promise<void> {
  const was = C.f, pid = S.pid;
  if (!v) { was.class_name = ""; was.auto = true; app.redraw(); return; }
  if (rec && v !== rec && !(await ask("학급 바꾸기", `점수로 추천한 학급은 ‘${rec}’입니다. ${josa(`‘${v}’`, "으로")} 바꿀까요?`, "바꾸기", "추천 학급 그대로"))) { app.redraw(); return; }
  const f = C.f; // pickGrade 와 같음: 묻는 사이 새 칸이 되었으면 그 칸(다음 학생)에, 시험지가 바뀌었거나 다른 기록이 열렸으면 적지 않는다
  if (S.pid !== pid || f.id !== was.id) { app.redraw(); return; }
  withGrade(f, was); f.class_name = v; f.auto = false; app.redraw();
}
/** 문항별 ↔ 영역별: 지금 꼴에 넣은 점수가 있으면 묻는다(저장할 때는 고른 꼴의 점수만 씀) */
async function switchMode(app: App, m: Mode): Promise<void> {
  const was = C.f, pid = S.pid;
  if (was.mode === m) return;
  const cur = was.mode === "items" ? was.items : was.sections;
  if (hasScores(cur) && !(await ask("입력 꼴 바꾸기", `${was.mode === "items" ? "문항별" : "영역별"} 점수를 넣었습니다. ${m === "items" ? "문항별" : "영역별"}로 바꾸면 저장할 때 지금 넣은 점수는 쓰지 않습니다. 바꿀까요?`, "바꾸기", "그대로 두기"))) return;
  const f = C.f; // pickGrade 와 같음: 묻는 사이 새 칸이 되었으면 그 칸에, 시험지가 바뀌었거나 다른 기록이 열렸으면 그대로 둔다
  if (S.pid === pid && f.id === was.id) f.mode = m;
  app.redraw();
}
/** 고치기 그만두기: 고친 것이 있으면 먼저 묻는다 */
async function stopEdit(app: App): Promise<void> {
  if (manualDirty() && !(await ask("고치기 그만두기", "고친 내용이 저장되지 않았습니다. 그만두면 고친 내용이 없어집니다.", "버리고 그만두기", "계속 고치기"))) return;
  setF(blank()); C.err = ""; app.redraw();
}
/** 초기화: 넣은 것을 모두 비움(고치는 중이면 새로 넣기로) */
async function reset(app: App): Promise<void> {
  const f = C.f, b = blank();
  const any = f.id != null || f.taker_name.trim() || (f.grade && manualDirty()) || f.class_name || hasScores(f.items) || hasScores(f.sections);
  if (any && !(await ask("비우기", `넣은 이름·학년·학급·점수를 모두 비웁니다.${recGrade() ? ` 학년은 이 시험지의 대상 학년(${recGrade()})으로 돌아갑니다.` : ""} 저장하지 않은 것은 사라집니다. 비울까요?`, "비우기", "그대로 두기"))) return;
  setF(b); C.err = ""; app.redraw();
}
