// 수업 › 평가 › 성적 입력: 시간표 › 날짜별 회차의 칸 하나(회차 × 반) = 입력표 한 장.
// 칸을 바꾸면 그 칸만 바로 저장한다(다른 선생님이 같은 반을 동시에 넣어도 서로 덮지 않음).
// 연결이 끊기거나 서버 오류가 나도 쓴 값을 버리지 않는다: 칸은 화면에 그대로 두고 보관했다가 다시 보낸다
// (shared/ui/cell_queue — 모의고사·내신 입력표와 같은 장치. 품질 97 재검수 1-1).
// 회차(◀ 고르기 ▶)·반은 조건 줄(화면_기준 3-0), 표는 공용 입력 표(shared/ui/grid — Enter·화살표로 칸 이동), 머리 오른쪽 [바뀐 내역](그 회차·반 기록, 되돌리기는 성적 편집),
// 학생 이름을 누르면 학생 요약 옆 창. 담당 강사는 자기 칸만 고친다(서버 403 not_mine — 남의 칸은 미리 잠그고 까닭을 적는다, 4회차 PR 4-B).
// 주소: #/weiz/class/<학기>/input/<회차 id>/<반 id>
import { html, nothing, type TemplateResult } from "lit-html";
import { stuHref } from "../../shared/core/sturoute";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../shared/core/api";
import { go, href, replaceHash } from "../../shared/core/route";
import { cellQueue, type Held } from "../../shared/ui/cell_queue";
import { drafts } from "../../shared/ui/drafts";
import { busyFlag, errMsg, openChoice, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can, wsName } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { gridMove, inputGrid } from "../../shared/ui/grid";
import { classLogButton, isCode, NOT_MINE, saveErr } from "./log";
import { className, dlabel, S, type Session, staffName, subjName, today } from "./state";
import { classCond } from "./cond";
import { saving, track } from "./busy";
import { inputAlerts } from "./alerts";
import { EV } from "../../shared/core/class_words";
import { grow } from "../../shared/ui/textbox";
import { saveState } from "../../shared/ui/save_state";

interface Info { on_date: string; start_t: string; end_t: string; week_label: string; mock: boolean; mock_max: number | null; subject: string | null; category: string | null; staff: string | null; staff_email: string | null; class_name: string }
interface Rec { student_id: string; att: string | null; book: boolean | null; beh: number | null; nt: number | null; hw: string | null; act: number | null; test: number | null; mock: number | null; ver: number; updated_by: string }
interface Sheet { info: Info; students: { student_id: string; name: string; name_no: number }[]; records: Rec[] }
type Field = "att" | "book" | "beh" | "nt" | "hw" | "act" | "test" | "mock";
const FIELDS: Field[] = ["att", "book", "beh", "nt", "hw", "act", "test", "mock"];

const W = { key: "", sheet: null as Sheet | null, err: "", saved: "", pf: "test" as Field, pt: "", pmsg: "" };
/** 입력 현황 화면이 다시 불러오도록 알리는 표시(저장할 때마다 바뀜) */
export const weeklyDirty = { n: 0 };

const cellKey = (sid: number, cid: number) => `${S.termId}:${sid}:${cid}`;
const sessions = (): Session[] => (S.term?.sessions ?? []).filter((s) => s.kind === "class" && s.cells.length);

/** 처음 들어오면: 내가 맡은 칸 중 오늘 이전 가장 최근 → 아무 칸 중 가장 최근 → 첫 회차 */
function defaultCell(app: App): [number, number] | null {
  const ss = sessions();
  if (!ss.length) return null;
  const now = today();
  const past = ss.filter((s) => s.on_date <= now).reverse();
  const mine = (S.meta?.staff ?? []).find((x) => x.email && x.email === app.me.user.email)?.id;
  for (const s of past) { const c = s.cells.find((x) => mine && x.staff_id === mine); if (c) return [s.id, c.class_id]; }
  const s = past[0] ?? ss[0];
  return [s.id, s.cells[0].class_id];
}

/** keep: 표를 비우지 않고 다시 받는다(저장 실패 뒤). 비우면 다른 칸에 쓰던 글까지 사라진다.
 *  다시 받기가 실패해도(연결 끊김) 표는 그대로 두고 알리기만 한다 — 표를 오류 글로 바꾸면 입력한 값이 사라진다(품질 97 재검수 1-1).
 *  다른 표로 옮겨도 저장 안 된 칸이 남아 있으면 그 안내는 지우지 않는다(PR #80 검수 R-8). */
async function load(app: App, sid: number, cid: number, keep = false): Promise<void> {
  const k = cellKey(sid, cid);
  W.key = k; W.err = "";
  if (!keep) { W.sheet = null; if (!RQ.size && !UI.failed) W.saved = ""; }
  try {
    const d = await api<Sheet>("weeklySheet", { session_id: sid, class_id: cid });
    if (W.key === k) W.sheet = d;
  } catch (e) {
    if (W.key !== k || (e instanceof ApiError && e.status === 401)) return; // 로그인 만료는 로그인 화면이 알린다(검수 R-9)
    if (W.sheet) toast(`표를 새로 받지 못했습니다(${errMsg(e)}). 보이는 표는 그대로 둡니다.`, "bad");
    else W.err = errMsg(e);
  }
  app.redraw();
}

// ---- 칸 저장(보관·다시 보내기) ----
const D = drafts();
const UI = { pend: 0, failed: false };
const hm = () => new Date().toTimeString().slice(0, 5);
const FIELD_KO: Record<Field, string> = { att: "출결", book: "교재 미지참", beh: "태도 지적", nt: "노트 미흡", hw: "과제", act: "발표", test: "위클리테스트", mock: `${EV} 원점수` };
/** 칸 열쇠: 회차:반:학생:항목(회차 번호는 학기를 건너 겹치지 않음) */
const qKey = (sid: number, cid: number, st: string, f: Field) => `${sid}:${cid}:${st}:${f}`;
/** sid·cid = 이 칸의 회차·반(보관한 뒤 다른 표로 옮겨 가도 이 번호로 마저 보낸다).
 *  raw = 보낼 값의 글자(교재는 "true"/"false", 빈칸은 ""). before = 이 칸을 처음 고칠 때 본 값 — 다시 보낼 때도 늘 이것을 '고치기 전 값'으로 보내
 *  그사이 다른 분이 바꿨으면 서버가 거절하게 한다(다시 보낼 때의 표 값을 쓰면 남의 값을 내 값으로 덮는다 — PR #80 검수 R-1). */
interface Q extends Held { app: App; sid: number; cid: number; st: string; f: Field; before: unknown }
const valueOf = (f: Field, raw: string): unknown => (f === "book" ? raw === "true" : raw === "" ? null : raw);
/** 칸 값을 사람이 읽는 글로(충돌 창) */
const showVal = (f: Field, v: unknown): string => (f === "book" ? (v === true || v === "true" ? "미지참" : "지참") : f === "att" && (v == null || v === "" || v === "출석") ? "출석" : v == null || v === "" ? "빈칸" : String(v));
const recOf = (sh: Sheet | null, st: string) => sh?.records.find((x) => x.student_id === st);

/** 보낸 값을 지금 표에 얹는다(그 표가 아직 열려 있을 때만) */
function setRec(q: Q, v: unknown, ver: number): void {
  if (W.key !== cellKey(q.sid, q.cid) || !W.sheet) return;
  const sh = W.sheet;
  let rec = recOf(sh, q.st);
  if (!rec) { rec = { student_id: q.st, att: null, book: null, beh: null, nt: null, hw: null, act: null, test: null, mock: null, ver: 0, updated_by: "" }; sh.records.push(rec); }
  Object.assign(rec, { [q.f]: v, ver });
}
/** 칸을 서버 값으로 되돌린다(그 칸은 직전에 그린 값과 서버 값이 같아 다시 그려도 바뀌지 않을 수 있으므로 직접 — 지금 화면의 칸을 열쇠로 찾음) */
function revert(q: Q): void {
  const el = document.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-k="${q.key}"]`);
  if (!el) return;
  const v = recOf(W.sheet, q.st)?.[q.f] ?? null;
  if (el instanceof HTMLInputElement && el.type === "checkbox") el.checked = v === true;
  else el.value = q.f === "att" && v === "출석" ? "" : v == null ? "" : String(v);
}

const RQ = cellQueue<Q>({
  what: "성적",
  put: async (q) => {
    const r = await api<{ ver: number; value: unknown }>("recordSave", { session_id: q.sid, class_id: q.cid, student_id: q.st, field: q.f, value: valueOf(q.f, q.raw), from: q.before });
    setRec(q, r.value, r.ver);
    D.saved(q.key, q.raw);
    weeklyDirty.n++;
    return r.value;
  },
  dropped: (q) => D.drop(q.key),
  skipped: (q) => D.saved(q.key, q.raw),
  // 다시 보내지 않고 버린 칸: 그사이 다른 분이 바꿨으면 두 값을 보여 고르게 하고, 틀린 값 등은 표를 새로 받아 서버 값으로 되돌린다
  failed: async (q, e) => {
    UI.failed = true;
    const here = W.key === cellKey(q.sid, q.cid);
    if (here) { await load(q.app, q.sid, q.cid, true); revert(q); }
    if (e instanceof ApiError && e.code === "cell_conflict") void conflict(q, here); // 기다리지 않는다(창이 열린 동안 이 칸 저장 줄이 막히지 않게)
    else if (isCode(e, "not_mine")) toast(`${q.label}: ${NOT_MINE}`, "bad"); // 담당 강사: 남의 반·과목 칸(서버가 막음) — 무엇을 하면 되는지까지
  },
  // 충돌은 두 값을 고르는 창이 알린다(알림의 '다시 넣어 주세요'와 창의 고르기가 엇갈리지 않게)
  quiet: (e) => isCode(e, "cell_conflict", "not_mine"),
  busy: saving,
  cleared: () => { UI.failed = false; W.saved = ""; },
});
/** 보관을 모두 비운다(작업공간을 바꿀 때. 로그인이 바뀌면 cell_queue 가 스스로 비운다). 남은 칸이 있었으면 알린다. */
export const clearQueue = (why: string): void => RQ.clear(why);
function status(): void {
  if (RQ.size) {
    UI.failed = true;
    W.saved = RQ.stuck ? `저장 못 한 칸 ${RQ.size}개 · 서버 오류 — 머리 오른쪽 [저장 안 됨]을 눌러 다시 보내 주세요`
      : `저장 안 된 칸 ${RQ.size}개 · 연결되면 다시 보냅니다(이 탭을 닫거나 새로 고치면 사라집니다)`;
  } else if (UI.failed) {
    // 보관이 비었어도 마지막 저장이 성공일 때만 '저장됨'(버렸거나 충돌로 끝났으면 실패로 남긴다 — PR #80 검수 R-3)
    if (RQ.last === "ok") { UI.failed = false; W.saved = `저장됨 ${hm()}`; } else W.saved = "저장하지 못한 칸이 있습니다 · 알림을 확인해 주세요";
  }
}
async function retryNow(app: App): Promise<void> { await RQ.retryNow(); status(); app.redraw(); }

/** 충돌 창: 내가 처음 본 뒤 다른 분이 이 칸을 바꿨다 → 덮지 않고 두 값을 보여 고르게 한다(PR #80 검수 R-1) */
let chain: Promise<unknown> = Promise.resolve();
async function conflict(q: Q, here: boolean): Promise<void> {
  const sh = here ? W.sheet : await api<Sheet>("weeklySheet", { session_id: q.sid, class_id: q.cid }).catch(() => null);
  if (!sh) { toast(`${q.label}: 다른 분이 먼저 바꿔 내 값(${showVal(q.f, q.raw)})을 저장하지 않았습니다. 표를 다시 열어 확인해 주세요.`, "bad"); return; }
  const theirs = recOf(sh, q.st)?.[q.f] ?? null;
  const mine = showVal(q.f, q.raw), t = showVal(q.f, theirs);
  const pick = await (chain = chain.catch(() => {}).then(() => new Promise<string>((ok) => {
    openChoice("다른 분이 먼저 바꿨습니다", (close) => html`<div class="db" data-testid="weekly-conflict">
      <p style="margin:0 0 8px"><b>${q.label}</b> 칸을 내가 고치는 사이에 다른 분이 먼저 바꿨습니다. 어느 값으로 둘지 골라 주세요.</p>
      <p style="margin:0">다른 분이 넣은 값: <b>${t}</b><br>내가 넣은 값: <b>${mine}</b></p></div>
      <div class="df"><button class="btn" @click=${() => { ok("theirs"); close(); }}>다른 분 값(${t}) 그대로 두기</button>
        <button class="btn pri" @click=${() => { ok("mine"); close(); }}>내 값(${mine})으로 바꾸기</button></div>`, { leave: null });
    // 닫기(✕·Esc)로 닫으면 '그대로 두기'(덮지 않는 쪽)
    document.querySelector("[data-testid=weekly-conflict]")?.closest("dialog")?.addEventListener("close", () => ok("theirs"));
  }))) as string;
  if (pick === "mine") { await enqueue(q.app, q.sid, q.cid, q.st, q.f, q.raw, q.label, theirs); return; }
  // 다른 칸이 아직 저장 안 됐으면 그 안내를 지우지 않는다(PR #80 고침 확인 검수 F-3)
  // 내 값은 저장되지 않았으므로 저장 표시는 '저장됨'이 아니라 비우고(서버가 확인한 내 저장이 없음), 고른 결과는 알림으로
  if (RQ.size) status(); else { UI.failed = false; W.saved = ""; toast(`다른 분 값을 그대로 두었습니다 ${hm()}`); }
  q.app.redraw();
}

/** 보내기 전에 화면에서 거르는 틀린 값(서버와 같은 규칙: areas/weekly/actions.ts clean·putRecord). 맞으면 "" */
function badValue(f: Field, v: unknown, mockMax: number | null): string {
  if (v == null || f === "att" || f === "hw" || f === "book") return "";
  const n = Number(v);
  if (!Number.isFinite(n)) return "숫자만 넣을 수 있습니다";
  if (n < 0) return "0보다 작은 수는 넣을 수 없습니다";
  if (f === "beh" || f === "nt" || f === "act") return Number.isInteger(n) && n <= 50 ? "" : "횟수는 0~50 사이의 정수입니다";
  if (f === "test" && n > 100) return "100점까지입니다";
  if (f === "mock" && mockMax != null && n > mockMax) return `만점(${mockMax}점)을 넘을 수 없습니다`;
  return "";
}

async function save(app: App, sid: number, cid: number, st: string, f: Field, raw: unknown, el: HTMLInputElement | HTMLSelectElement): Promise<void> {
  const value = raw === "" ? null : raw;
  const pk = qKey(sid, cid, st, f);
  const sh = W.key === cellKey(sid, cid) ? W.sheet : null;
  const who = sh?.students.find((x) => x.student_id === st)?.name ?? "";
  const bad = badValue(f, value, sh?.info.mock_max ?? null);
  if (bad) {
    // 틀린 값은 보내지 않고, 칸을 저장된 값으로 되돌린 뒤 누구의 어느 칸인지 알린다
    D.drop(pk);
    const v = recOf(sh, st)?.[f] ?? null;
    if (el instanceof HTMLInputElement) el.value = v == null ? "" : String(v);
    toast(`${who} ${FIELD_KO[f]}: ${bad}(넣은 값 ${String(raw)}). 저장하지 않았습니다.`, "bad");
    app.redraw();
    return;
  }
  // 고치기 전 값: 이 칸에 보내는 중·보관 중인 값이 있으면 그 값의 before 를 이어받고(내 앞 저장이 성공하면 cell_queue 가 새 값으로 넘겨 줌),
  // 없으면 지금 표의 값(서버가 돌려준 마지막 값, 반올림 포함)
  const before = RQ.current(pk)?.before ?? recOf(sh, st)?.[f] ?? null;
  await enqueue(app, sid, cid, st, f, f === "book" ? String(value === true) : value == null ? "" : String(value), `${who} ${FIELD_KO[f]}`, before);
}

/** 한 칸을 줄에 세워 보낸다(같은 칸은 차례로, 더 새 값이 있으면 옛 값은 건너뜀 — shared/ui/cell_queue) */
async function enqueue(app: App, sid: number, cid: number, st: string, f: Field, raw: string, label: string, before: unknown): Promise<void> {
  const pk = qKey(sid, cid, st, f);
  const q: Q = { key: pk, app, sid, cid, st, f, before, label, raw, ...RQ.stamp(), exam: sid, fails: 0 };
  if (!RQ.has(pk)) D.sending(pk); // 보관 중인 칸을 다시 고치면 보관 값만 바꿔 보낸다(보관은 저장 끝까지 유지)
  const first = RQ.size === 0; // 알림은 처음 못 보낸 칸에서 한 번만(칸마다 띄우면 알림이 쌓여 표를 가린다. 그 뒤는 저장 상태 글자가 개수를 알림)
  // 먼저 줄에 세운 뒤 그린다: 고르기·체크 칸은 '보내는 중인 값'(RQ.current)을 보이므로, 그리기 전에 세워야 고른 값이 옛 값으로 튀지 않는다
  const sent = RQ.send(q);
  UI.pend++; app.redraw();
  try {
    const s = await track(sent);
    if (s === "ok") { W.saved = `저장됨 ${hm()}`; UI.failed = false; }
    if (s === "offline") { if (first) toast("저장하지 못했습니다(연결 끊김·서버 오류). 쓴 값은 화면에 남겨 두고, 연결되면 다시 보냅니다.", "bad"); RQ.arm(() => { status(); app.redraw(); }); }
  } finally { UI.pend--; status(); app.redraw(); }
}

/** 담당 강사(원장·관리 아님 + 강사로 이어진 계정 + 이 학기에 맡은 칸이 있음)인데 이 칸의 강사가 자기가 아니면 그 까닭. 서버 teacherScope·mustOwnCell 과 같은 생각.
 *  남의 칸은 미리 잠근다(넣어 봐야 서버가 403 not_mine 으로 막음) — 맞는 판정이 아니어도 서버가 최종으로 막고 알림이 까닭을 말한다. */
function notMine(app: App, sid: number, cid: number): string {
  if (app.me.user.is_owner || can(app, "scores_weekly", "admin")) return "";
  const me = (S.meta?.staff ?? []).find((x) => x.email && x.email === app.me.user.email)?.id;
  if (!me || !sessions().some((s) => s.cells.some((c) => c.staff_id === me))) return "";
  const cell = sessions().find((s) => s.id === sid)?.cells.find((c) => c.class_id === cid);
  if (cell?.staff_id === me) return "";
  return `이 칸(${className(cid)}${cell?.subject_id ? ` ${subjName(cell.subject_id)}` : ""})의 담당은 ${staffName(cell?.staff_id ?? null) || "아직 정하지 않은 선생님"}입니다. ${NOT_MINE}`;
}

export function inputMain(app: App, sidPart?: string, cidPart?: string): TemplateResult {
  const sid = Number(sidPart) || 0, cid = Number(cidPart) || 0;
  const ss = sessions();
  const sess = ss.find((s) => s.id === sid);
  if (!sess || !sess.cells.some((c) => c.class_id === cid)) {
    const d = defaultCell(app);
    if (d) { replaceHash(href(app.ws, "class", String(S.termId), "input", String(d[0]), String(d[1]))); return html`<div class="loading">불러오는 중…</div>`; }
    return html`${head({ cond: classCond(app), title: "성적 입력" })}<div class="content"><div class="card"><div class="empty">이 학기에 수업 회차가 없습니다. 시간표 › 날짜별 회차에 회차를 먼저 만드세요.</div></div></div>`;
  }
  if (W.key !== cellKey(sid, cid)) void load(app, sid, cid);
  const lock = can(app, "scores_weekly", "editor") ? notMine(app, sid, cid) : ""; // 열람 전용은 원래 못 고치므로 담당 안내를 띄우지 않는다
  const ed = can(app, "scores_weekly", "editor") && !lock;
  const pick = (s: number, c: number) => go(app.ws, "class", String(S.termId), "input", String(s), String(c));
  const i = ss.indexOf(sess);
  const near = (p: Session) => pick(p.id, p.cells.find((c) => c.class_id === cid)?.class_id ?? p.cells[0].class_id); // 옆 회차도 같은 반(없으면 첫 반)
  const label = (s: Session) => `${s.week_label ? `${s.week_label} · ` : ""}${dlabel(s.on_date)} ${s.start_t}${s.mock ? ` · ${EV}` : ""}`;
  // 회차·반 = 무엇을 볼지 → 조건 줄(화면_기준 3-0). 반 단추에 마우스를 올리면 그 칸의 과목·담당 강사
  const cond = classCond(app, { summary: `${label(sess)} · ${className(cid)}`, body: html`
    ${cf(html`<div style="display:flex;gap:4px;align-items:center">
      <button class="btn sm" ?disabled=${i <= 0} @click=${() => near(ss[i - 1])} aria-label="이전 회차">◀</button>
      <select class="sel" style="width:auto" aria-label="회차" @change=${(e: Event) => near(ss.find((x) => x.id === Number((e.target as HTMLSelectElement).value))!)}>
        ${ss.map((s) => html`<option value=${String(s.id)} ?selected=${s.id === sid}>${label(s)}</option>`)}</select>
      <button class="btn sm" ?disabled=${i >= ss.length - 1} @click=${() => near(ss[i + 1])} aria-label="다음 회차">▶</button></div>`)}
    ${cf(html`<div class="seg" role="tablist" aria-label="반">${sess.cells.map((c) => html`<button role="tab" class=${c.class_id === cid ? "on" : ""} aria-selected=${c.class_id === cid ? "true" : "false"}
      @click=${() => pick(sid, c.class_id)} title=${[subjName(c.subject_id), staffName(c.staff_id)].filter(Boolean).join(" · ")}>${className(c.class_id)}</button>`)}</div>`)}` });
  const sh = W.sheet;
  const inf = sh?.info;
  // 저장 상태·다시 보내기: 공용 저장 표시(머리 오른쪽). 표가 없어도(다른 반 불러오기 실패) 저장 안 된 칸이 있으면 보인다(PR #80 검수 R-8).
  // 서버가 답한 뒤에만 '저장됨'. 자세한 말(몇 칸 보관 중·다른 분 값을 둠 등)은 마우스를 올리면 보인다.
  const save = saveState(UI.pend ? "saving" : UI.failed || RQ.size ? "failed" : W.saved ? "saved" : "",
    { detail: UI.pend ? "" : W.saved, retry: RQ.size ? () => void retryNow(app) : undefined });
  return html`${head({ cond, title: "성적 입력",
    chips: inf ? html`<span class="chip">${dlabel(inf.on_date)} ${inf.start_t}~${inf.end_t}</span><span class="chip info">${inf.class_name}</span>
      ${inf.subject ? html`<span class="chip">${inf.subject}</span>` : nothing}${inf.staff ? html`<span class="chip">${inf.staff}</span>` : nothing}
      ${inf.mock ? html`<span class="chip warn">${EV} 회차</span>` : nothing}` : undefined, save,
    actions: html`${classLogButton(app, "weekly", () => { weeklyDirty.n++; return load(app, sid, cid, true); }, { session_id: sid, class_id: cid, extra: `${label(sess)} ${className(cid)}` })}
      ${ed && sh ? html`<button class="btn" @click=${() => pasteDialog(app, sid, cid)}>엑셀에서 붙여넣기</button>` : nothing}` })}
  <div class="content">${lock ? html`<div class="callout warn" style="margin-bottom:10px">${lock}</div>` : nothing}${inputAlerts(app, sid, cid, weeklyDirty.n)}
    ${W.err ? html`<div class="card"><div class="empty">${W.err}<br><button class="btn" style="margin-top:10px" @click=${() => load(app, sid, cid)}>다시 불러오기</button></div></div>`
    : !sh ? html`<div class="loading">불러오는 중…</div>` : grid(app, sh, sid, cid, ed)}</div>`;
}

function grid(app: App, sh: Sheet, sid: number, cid: number, ed: boolean): TemplateResult {
  const inf = sh.info;
  const byId = new Map(sh.records.map((r) => [r.student_id, r]));
  const toStudent = can(app, "students", "viewer");
  const sv = (st: string, f: Field) => (e: Event) => {
    const el = e.target as HTMLInputElement | HTMLSelectElement;
    const v = el instanceof HTMLInputElement && el.type === "checkbox" ? el.checked : el.value.trim();
    void save(app, sid, cid, st, f, v, el);
  };
  // 저장 안 된 칸(보관 중): 쓴 값을 그대로 보이고 빨간 테두리·설명을 단다. 숫자 칸의 쓰던 글은 drafts 가 다시 그려도 지킨다.
  const heldTip = "저장 안 됨 — 연결되면 다시 보냅니다(서버 오류가 이어지면 머리 오른쪽 [저장 안 됨])";
  const held = (st: string, f: Field) => RQ.has(qKey(sid, cid, st, f));
  const mark = (st: string, f: Field) => (held(st, f) ? "outline:2px solid var(--bad);outline-offset:-2px" : "");
  // 보내는 중·보관 중인 값이 있으면 그 값, 없으면 서버 값
  const shown = (st: string, f: Field, v: unknown) => RQ.current(qKey(sid, cid, st, f))?.raw ?? RQ.get(qKey(sid, cid, st, f))?.raw ?? (v == null ? "" : String(v));
  const noteLab = inf.category === "과학" ? "이론노트 미흡" : "오답노트 미흡";
  const ko = (f: Field) => (f === "nt" ? noteLab : FIELD_KO[f]);
  const who = (st: { name: string; name_no: number }) => `${st.name}${st.name_no > 1 ? ` (${st.name_no})` : ""}`;
  // 칸 이동(공용 gridMove): 열 번호 = 출결 0 · 교재 1 · 태도 2 · 노트 3 · 과제 4 · 발표 5 · 위클리 6 · 원점수 7. 체크 칸은 글자 커서가 없어 ←·→ 를 바로 옆 칸으로
  const mv = (r: number, c: number) => (e: KeyboardEvent) => {
    const t = e.target;
    if (t instanceof HTMLInputElement && t.type === "checkbox" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      const next = document.querySelector<HTMLElement>(`[data-gr="${r}"][data-gc="${c + (e.key === "ArrowLeft" ? -1 : 1)}"]`);
      if (next) { e.preventDefault(); next.focus(); }
      return;
    }
    gridMove(e, r, c);
  };
  const aria = (st: { name: string; name_no: number }, f: Field) => `${who(st)} ${ko(f)}`;
  // 고르기·체크 칸은 .value/.checked 를 live() 로 묶는다: 충돌 때 revert 가 칸을 직접 바꾼 뒤에도 다시 그리면 지금 값으로 맞춘다
  // (option 의 selected 만으로는 한 번 바뀐 고르기 칸이 따라오지 않음 — PR #80 고침 확인 검수 F-1). 처음 그릴 때는 ?selected 가 맞춘다.
  const num = (st: { student_id: string; name: string; name_no: number }, r: number, c: number, f: Field, v: number | null, max: number, step = "1", ph = "", tip = "") => {
    const id = st.student_id, k = qKey(sid, cid, id, f), saved = v == null ? "" : String(v), h = held(id, f);
    return html`<td class="inp"><input type="number" min="0" max=${String(max)} step=${step} inputmode="decimal" style=${mark(id, f)}
      .value=${live(h ? RQ.get(k)!.raw : D.value(k, saved))} @input=${D.input(k)} @blur=${D.blur(k, saved)} placeholder=${ph} title=${h ? heldTip : tip}
      ?disabled=${!ed} @change=${sv(id, f)} aria-label=${aria(st, f)} aria-invalid=${h ? "true" : "false"} data-k=${k} data-gr=${r} data-gc=${c} @keydown=${mv(r, c)}></td>`;
  };
  const sel = (st: { student_id: string; name: string; name_no: number }, r: number, c: number, f: "att" | "hw", cur: string, opts: [string, string][]) => html`<td class="inp sel3"><select
    .value=${live(cur)} ?disabled=${!ed} style=${mark(st.student_id, f)} title=${held(st.student_id, f) ? heldTip : ""} @change=${sv(st.student_id, f)} aria-label=${aria(st, f)}
    aria-invalid=${held(st.student_id, f) ? "true" : "false"} data-k=${qKey(sid, cid, st.student_id, f)} data-gr=${r} data-gc=${c} @keydown=${mv(r, c)}>
    ${opts.map(([v, l]) => html`<option value=${v} ?selected=${cur === v}>${l}</option>`)}</select></td>`;
  const done = sh.records.filter((r) => FIELDS.some((f) => r[f] != null)).length;
  return html`
  ${inf.mock ? html`<div class="note" style="margin:0 0 8px">${inf.mock_max != null
    ? html`${EV} 만점 <b>${inf.mock_max}</b>점 (실전특강 설정 › 평가·경보 기준에서 정함). 원점수만 넣으면 평가 때 (원점수 ÷ 만점 × 100)으로 바꿉니다.`
    : html`${can(app, "scores_weekly", "admin") ? html`<a class="chip warn" href=${href(app.ws, "class", String(S.termId), "rules")} title="실전특강 설정 › 평가·경보 기준으로 갑니다">만점 미정 →</a>` : html`<span class="chip warn">만점 미정</span>`} 원점수는 지금 넣어도 됩니다. 만점은 원장님이 실전특강 설정 › 평가·경보 기준에서 회차·과목별로 정합니다.`}
    ${wsName(app)} 모의고사 점수는 여기가 아니라 모의고사에서 넣습니다.<br>시험을 안 본 학생은 출결을 <b>‘결석’</b>으로 고르면 원점수 칸이 <b>‘안 봄’</b>이 되고, 그 학생은 본 과목만으로 합계·등수를 냅니다. 결석이 아닌데 비워 두면 ‘입력 전’으로 보고 그 학생 합계·등수를 채울 때까지 미룹니다.</div>` : nothing}
  ${sh.students.length ? inputGrid({
    label: `${inf.class_name} 성적 입력 표`, cls: "wk",
    head: html`<tr><th class="fx" style="left:0;min-width:110px">학생</th><th style="min-width:72px">출결</th><th>교재<br>미지참</th><th>태도<br>지적</th><th title=${noteLab}>${noteLab.split(" ")[0]}<br>미흡</th>
      <th>과제</th><th>발표</th><th>위클리<br>테스트</th>${inf.mock ? html`<th>${EV}<br>원점수</th>` : nothing}</tr>`,
    body: html`${sh.students.map((st, ri) => {
      const r = byId.get(st.student_id);
      const id = st.student_id;
      const book = shown(id, "book", r?.book === true) === "true";
      return html`<tr class=${r?.att === "결석" ? "abs" : ""}>
        <td class="fx" style="left:0"><b>${toStudent ? html`<a href=${stuHref(app.ws, "class", id)} data-sheet=${id} title="학생 요약 보기">${st.name}</a>` : st.name}</b>${st.name_no > 1 ? html`<small class="note"> (${st.name_no})</small>` : nothing}</td>
        ${sel(st, ri, 0, "att", shown(id, "att", r?.att === "출석" ? "" : r?.att), [["", "출석"], ["지각", "지각"], ["결석", "결석"]])}
        <td class="c"><input type="checkbox" .checked=${live(book)} style=${mark(id, "book")} title=${held(id, "book") ? heldTip : ""} ?disabled=${!ed} @change=${sv(id, "book")}
          aria-label=${aria(st, "book")} aria-invalid=${held(id, "book") ? "true" : "false"} data-k=${qKey(sid, cid, id, "book")} data-gr=${ri} data-gc=${1} @keydown=${mv(ri, 1)}></td>
        ${num(st, ri, 2, "beh", r?.beh ?? null, 50)}${num(st, ri, 3, "nt", r?.nt ?? null, 50)}
        ${sel(st, ri, 4, "hw", shown(id, "hw", r?.hw), ["", "A", "B", "C", "D"].map((o) => [o, o || "—"]))}
        ${num(st, ri, 5, "act", r?.act ?? null, 50)}${num(st, ri, 6, "test", r?.test ?? null, 100, "0.1")}
        ${inf.mock ? num(st, ri, 7, "mock", r?.mock ?? null, inf.mock_max ?? 1000, "0.1", r?.att === "결석" ? "안 봄" : "",
          r?.att === "결석" ? "결석 — 이 과목은 '안 봄'으로 보고 본 과목만으로 합계·등수를 냅니다(점수를 넣으면 점수가 우선)" : "") : nothing}
      </tr>`;
    })}`,
    viewOnly: ed ? undefined : "점수는",
    note: html`${done}/${sh.students.length}명 입력.${ed ? html` 칸을 바꾸면 바로 저장됩니다. Enter·화살표로 칸을 옮기고, 학생 이름을 누르면 학생 요약이 옆에 열립니다. 빈 칸은 기본값(출석·교재 지참·지적 0·미흡 0·발표 0)으로 계산합니다. 태도 지적·노트 미흡·발표는 횟수, 위클리테스트는 100점 기준.` : nothing}`,
  }) : html`<div class="card"><div class="empty">${inf.class_name}에 배정된 수강생이 없습니다. 학생·반편성에서 반을 정하세요.</div></div>`}`;
}

/** 엑셀에서 붙여넣기(참고사이트와 같은 규칙): 점수 열만 복사하면 표의 가나다 순서대로, '이름 점수' 두 열이면 이름으로 맞춘다.
 *  창 안에서 한 번에 넣는다(주 단추 [넣기]는 창 안에만 — 화면의 주 단추와 겹치지 않게). 하나라도 틀리면 아무것도 넣지 않는다. */
function pasteDialog(app: App, sid: number, cid: number): void {
  const sh = W.key === cellKey(sid, cid) ? W.sheet : null;
  if (!sh) return;
  W.pmsg = ""; W.pt = "";
  const sv = busyFlag();
  openDialog("엑셀에서 붙여넣기", (close, redraw) => {
    const fields: [Field, string][] = [["test", "위클리테스트 점수"], ...(sh.info.mock ? [["mock", `${EV} 원점수`] as [Field, string]] : []),
      ["hw", "과제 (A~D)"], ["act", "발표 횟수"], ["beh", "태도 지적"], ["nt", "노트 미흡"], ["att", "출결 (출석/지각/결석)"]];
    if (!fields.some(([f]) => f === W.pf)) W.pf = "test";
    const apply = async () => {
      const lines = W.pt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const count = new Map<string, number>();
      for (const s of sh.students) count.set(s.name, (count.get(s.name) ?? 0) + 1);
      const rows: { student_id: string; value: string }[] = [];
      const unknown: string[] = [];
      let byName = 0;
      lines.forEach((l, i) => {
        const parts = l.split(/\t|,|\s+/).filter(Boolean);
        const nameLike = parts.length >= 2 && Number.isNaN(Number(parts[0]));
        if (nameLike && count.get(parts[0]) !== 1) { unknown.push(parts[0]); return; }
        const st = nameLike ? sh.students.find((s) => s.name === parts[0]) : sh.students[i];
        if (nameLike) byName++;
        if (st) rows.push({ student_id: st.student_id, value: parts[parts.length - 1] });
      });
      if (unknown.length) W.pmsg = `이 반에서 찾지 못했거나 동명이인인 이름: ${unknown.join(", ")}. 아무것도 넣지 않았습니다.`;
      else if (lines.length > sh.students.length && !byName) W.pmsg = `줄 수(${lines.length})가 학생 수(${sh.students.length})보다 많습니다. 아무것도 넣지 않았습니다.`;
      else if (!rows.length) W.pmsg = "읽을 수 있는 값이 없습니다. 한 줄에 점수 하나, 또는 '이름 점수' 형식으로 붙여넣어 주세요.";
      else {
        try {
          const got = await sv.run(redraw, () => track(api<Sheet>("recordsPaste", { session_id: sid, class_id: cid, field: W.pf, rows })));
          if (!got) return; // 앞 붙여넣기를 보내는 중(겹친 요청은 보내지 않음)
          W.sheet = got;
          weeklyDirty.n++;
          W.pmsg = `${rows.length}명에게 넣었습니다${byName ? "(이름으로 맞춤)" : "(표 순서대로)"}.`;
          W.pt = "";
          app.redraw();
        } catch (e) { W.pmsg = `${saveErr(e)} 아무것도 넣지 않았습니다.`; }
      }
      redraw();
    };
    return html`<div class="db">
      <div class="note" style="margin-bottom:8px">${dlabel(sh.info.on_date)} ${sh.info.class_name}에 들어갑니다. 엑셀에서 점수 열만 복사하면 표의 가나다 순서대로, '이름 점수' 두 열을 복사하면 이름으로 맞춰 넣습니다. 동명이인은 순서대로 넣어 주세요. 하나라도 틀린 값이 있으면 아무것도 넣지 않습니다.</div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-start">
        <select class="sel" style="width:auto" aria-label="붙여넣을 항목" @change=${(e: Event) => { W.pf = (e.target as HTMLSelectElement).value as Field; }}>
          ${fields.map(([f, l]) => html`<option value=${f} ?selected=${f === W.pf}>${l}</option>`)}</select>
        <textarea ${grow()} class="cellta" style="flex:1;min-width:240px;border-color:var(--input-line)" aria-label="붙여넣을 내용" placeholder="엑셀에서 복사한 내용을 붙여넣으세요"
          .value=${live(W.pt)} @input=${(e: Event) => { W.pt = (e.target as HTMLTextAreaElement).value; }}></textarea>
      </div>
      ${W.pmsg ? html`<div class="note" style="margin-top:8px"><b>${W.pmsg}</b></div>` : nothing}
    </div><div class="df"><button class="btn" @click=${close}>닫기</button><button class="btn pri" ?disabled=${sv.busy} @click=${apply}>넣기</button></div>`;
  }, { leave: savingLeave(() => sv.busy) });
}
