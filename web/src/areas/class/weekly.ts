// 수업 › 평가 › 성적 입력: 시간표 상세의 칸 하나(회차 × 반) = 입력표 한 장.
// 칸을 바꾸면 그 칸만 바로 저장한다(다른 선생님이 같은 반을 동시에 넣어도 서로 덮지 않음).
// 연결이 끊기거나 서버 오류가 나도 쓴 값을 버리지 않는다: 칸은 화면에 그대로 두고 보관했다가 다시 보낸다
// (shared/ui/cell_queue — 모의고사·내신 입력표와 같은 장치. 품질 97 재검수 1-1).
// 주소: #/weiz/class/<학기>/input/<회차 id>/<반 id>
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { go } from "../../shared/core/route";
import { cellQueue, type Held } from "../../shared/ui/cell_queue";
import { drafts } from "../../shared/ui/drafts";
import { errMsg, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { head } from "../../shell/layout";
import { className, dlabel, S, type Session, staffName, subjName, today } from "./state";
import { inOrder, saving, track } from "./busy";
import { inputAlerts } from "./alerts";
import { EV } from "../../shared/core/class_words";

interface Info { on_date: string; start_t: string; end_t: string; week_label: string; mock: boolean; mock_max: number | null; subject: string | null; category: string | null; staff: string | null; staff_email: string | null; class_name: string }
interface Rec { student_id: string; att: string | null; book: boolean | null; beh: number | null; nt: number | null; hw: string | null; act: number | null; test: number | null; mock: number | null; ver: number; updated_by: string }
interface Sheet { info: Info; students: { student_id: string; name: string; name_no: number }[]; records: Rec[] }
type Field = "att" | "book" | "beh" | "nt" | "hw" | "act" | "test" | "mock";
const FIELDS: Field[] = ["att", "book", "beh", "nt", "hw", "act", "test", "mock"];

const W = { key: "", sheet: null as Sheet | null, err: "", saved: "", paste: false, pf: "test" as Field, pt: "", pmsg: "" };
/** 칸(회차:반:학생:항목)마다 저장이 거절된 횟수 — 거절 전에 줄 서 있던 같은 칸 저장을 버리려고 */
const FAILS = new Map<string, number>();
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
 *  다시 받기가 실패해도(연결 끊김) 표는 그대로 두고 알리기만 한다 — 표를 오류 글로 바꾸면 입력한 값이 사라진다(품질 97 재검수 1-1). */
async function load(app: App, sid: number, cid: number, keep = false): Promise<void> {
  const k = cellKey(sid, cid);
  W.key = k; W.err = "";
  if (!keep) { W.sheet = null; W.saved = ""; }
  try {
    const d = await api<Sheet>("weeklySheet", { session_id: sid, class_id: cid });
    if (W.key === k) W.sheet = d;
  } catch (e) {
    if (W.key !== k) return;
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
/** sid·cid = 이 칸의 회차·반(보관한 뒤 다른 표로 옮겨 가도 이 번호로 마저 보낸다). el = 실패해 되돌릴 칸 */
interface Q extends Held { app: App; sid: number; cid: number; st: string; f: Field; value: unknown; el: HTMLInputElement | HTMLSelectElement }

/** 보낸 값을 지금 표에 얹는다(그 표가 아직 열려 있을 때만) */
function setRec(q: Q, v: unknown, ver: number): void {
  if (W.key !== cellKey(q.sid, q.cid) || !W.sheet) return;
  const sh = W.sheet;
  let rec = sh.records.find((x) => x.student_id === q.st);
  if (!rec) { rec = { student_id: q.st, att: null, book: null, beh: null, nt: null, hw: null, act: null, test: null, mock: null, ver: 0, updated_by: "" }; sh.records.push(rec); }
  Object.assign(rec, { [q.f]: v, ver });
}

const RQ = cellQueue<Q>({
  what: "성적",
  put: async (q) => {
    // 고치기 전 값(from)은 보낼 때의 표 값 = 서버가 돌려준 마지막 값(반올림된 값 포함)이다. 그사이 다른 분이 바꿨으면 서버가 거절(409)한다.
    // 다른 칸(회차·반)으로 옮겨 간 뒤 보내는 저장이면 그 표가 없어 고치기 전 값을 모른다 → from 없이(옛 방식) 보낸다
    const here = W.key === cellKey(q.sid, q.cid) && W.sheet != null;
    const from = here ? W.sheet!.records.find((x) => x.student_id === q.st)?.[q.f] ?? null : undefined;
    const r = await api<{ ver: number; value: unknown }>("recordSave", { session_id: q.sid, class_id: q.cid, student_id: q.st, field: q.f, value: q.value, ...(here ? { from } : {}) });
    setRec(q, r.value, r.ver);
    D.saved(q.key, q.raw);
    weeklyDirty.n++;
  },
  dropped: (q) => D.drop(q.key),
  // 다시 보내지 않고 버린 칸(그사이 다른 분이 바꿈·틀린 값·서버 오류 3번): 표를 새로 받아 그 칸을 서버 값으로 되돌린다
  failed: async (q) => {
    FAILS.set(q.key, (FAILS.get(q.key) ?? 0) + 1);
    if (W.key !== cellKey(q.sid, q.cid)) return;
    await load(q.app, q.sid, q.cid, true);
    // 그 칸은 직전에 그린 값과 서버 값이 같아 다시 그려도 바뀌지 않을 수 있으므로 직접
    const v = W.sheet?.records.find((x) => x.student_id === q.st)?.[q.f] ?? null;
    const el = q.el;
    if (el instanceof HTMLInputElement && el.type === "checkbox") el.checked = v === true;
    else el.value = q.f === "att" && v === "출석" ? "" : v == null ? "" : String(v);
  },
  busy: saving,
  cleared: () => { UI.failed = false; W.saved = ""; },
});
/** 보관을 모두 비운다(작업공간을 바꿀 때. 로그인이 바뀌면 cell_queue 가 스스로 비운다). 남은 칸이 있었으면 알린다. */
export const clearQueue = (why: string): void => RQ.clear(why);
function status(): void {
  if (RQ.size) { UI.failed = true; W.saved = `⚠ 저장 안 된 칸 ${RQ.size}개 · 연결되면 다시 보냅니다`; }
  else if (UI.failed) { UI.failed = false; W.saved = `저장됨 ${hm()}`; }
}
async function retryNow(app: App): Promise<void> { await RQ.retryNow(); status(); app.redraw(); }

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
    const v = sh?.records.find((x) => x.student_id === st)?.[f] ?? null;
    if (el instanceof HTMLInputElement) el.value = v == null ? "" : String(v);
    toast(`${who} ${FIELD_KO[f]}: ${bad}(넣은 값 ${String(raw)}). 저장하지 않았습니다.`, "bad");
    app.redraw();
    return;
  }
  // 같은 칸의 저장은 차례로 보낸다(inOrder): 앞 저장의 응답을 받은 뒤 다음 저장을 보낸다.
  // 앞 저장이 거절돼 칸을 서버 값으로 되돌렸으면, 그 전에 줄 서 있던 같은 칸 저장은 보내지 않는다(다른 분 값을 모르고 덮지 않게).
  const fails = FAILS.get(pk) ?? 0;
  const q: Q = { key: pk, app, sid, cid, st, f, value, el, label: `${who} ${FIELD_KO[f]}`, raw: value == null ? "" : String(value), ...RQ.stamp(), exam: sid, fails: 0 };
  if (!RQ.has(pk)) D.sending(pk); // 보관 중인 칸을 다시 고치면 보관 값만 바꿔 보낸다(보관은 저장 끝까지 유지)
  UI.pend++; app.redraw();
  try {
    await inOrder(`wk:${pk}`, async () => {
      if ((FAILS.get(pk) ?? 0) !== fails) { D.drop(pk); return; }
      const first = RQ.size === 0; // 알림은 처음 못 보낸 칸에서 한 번만(칸마다 띄우면 알림이 쌓여 표를 가린다. 그 뒤는 저장 상태 글자가 개수를 알림)
      const s = await RQ.send(q);
      if (s === "ok") { W.saved = `저장됨 ${hm()}`; UI.failed = false; }
      if (s === "offline") { if (first) toast("저장하지 못했습니다(연결 끊김·서버 오류). 쓴 값은 화면에 남겨 두고, 연결되면 다시 보냅니다.", "bad"); RQ.arm(() => { status(); app.redraw(); }); }
    });
  } finally { UI.pend--; status(); app.redraw(); }
}

export function inputMain(app: App, sidPart?: string, cidPart?: string): TemplateResult {
  const sid = Number(sidPart) || 0, cid = Number(cidPart) || 0;
  const ss = sessions();
  const sess = ss.find((s) => s.id === sid);
  if (!sess || !sess.cells.some((c) => c.class_id === cid)) {
    const d = defaultCell(app);
    if (d) { go(app.ws, "class", String(S.termId), "input", String(d[0]), String(d[1])); return html`<div class="loading">불러오는 중…</div>`; }
    return html`${head({ crumb: "수업 › 평가", title: "성적 입력" })}<div class="content"><div class="card"><div class="empty">이 학기에 수업 회차가 없습니다. 시간표 상세에 회차를 먼저 만드세요.</div></div></div>`;
  }
  if (W.key !== cellKey(sid, cid)) void load(app, sid, cid);
  const ed = can(app, "scores_weekly", "editor");
  const pick = (s: number, c: number) => go(app.ws, "class", String(S.termId), "input", String(s), String(c));
  const i = ss.indexOf(sess);
  const bar = html`<div class="pickbar">
    <button class="btn sm" ?disabled=${i <= 0} @click=${() => { const p = ss[i - 1]; pick(p.id, p.cells.find((c) => c.class_id === cid)?.class_id ?? p.cells[0].class_id); }} aria-label="이전 회차">◀</button>
    <select class="sel" style="width:auto" aria-label="회차" @change=${(e: Event) => { const p = ss.find((x) => x.id === Number((e.target as HTMLSelectElement).value))!; pick(p.id, p.cells.find((c) => c.class_id === cid)?.class_id ?? p.cells[0].class_id); }}>
      ${ss.map((s) => html`<option value=${String(s.id)} ?selected=${s.id === sid}>${s.week_label ? `${s.week_label} · ` : ""}${dlabel(s.on_date)} ${s.start_t}${s.mock ? ` · ${EV}` : ""}</option>`)}</select>
    <button class="btn sm" ?disabled=${i >= ss.length - 1} @click=${() => { const p = ss[i + 1]; pick(p.id, p.cells.find((c) => c.class_id === cid)?.class_id ?? p.cells[0].class_id); }} aria-label="다음 회차">▶</button>
    <div class="seg" role="tablist" aria-label="반">${sess.cells.map((c) => html`<button role="tab" class=${c.class_id === cid ? "on" : ""} @click=${() => pick(sid, c.class_id)}
      title=${`${subjName(c.subject_id)} ${staffName(c.staff_id)}`}>${className(c.class_id)}</button>`)}</div>
  </div>`;
  const sh = W.sheet;
  const inf = sh?.info;
  return html`${head({ crumb: "수업 › 평가", title: "성적 입력",
    chips: inf ? html`<span class="chip">${dlabel(inf.on_date)} ${inf.start_t}~${inf.end_t}</span><span class="chip info">${inf.class_name}</span>
      ${inf.subject ? html`<span class="chip">${inf.subject}</span>` : nothing}${inf.staff ? html`<span class="chip">${inf.staff}</span>` : nothing}
      ${inf.mock ? html`<span class="chip warn">${EV} 회차</span>` : nothing}
      <span class="note mk-st ${UI.failed ? "bad" : ""}" aria-live="polite" data-testid="weekly-save">${UI.pend ? "저장 중…" : W.saved}</span>
      ${RQ.size ? html`<button class="btn sm" @click=${() => retryNow(app)}>지금 다시 보내기</button>` : nothing}` : undefined,
    actions: ed && sh ? html`<button class="btn" @click=${() => { W.paste = !W.paste; app.redraw(); }}>엑셀에서 붙여넣기</button>` : undefined })}
  <div class="content">${bar}${inputAlerts(app, sid, cid, weeklyDirty.n)}${W.paste && ed && sh ? pastePanel(app, sh, sid, cid) : nothing}${W.err ? html`<div class="card"><div class="empty">${W.err}<br><button class="btn" style="margin-top:10px" @click=${() => load(app, sid, cid)}>다시 불러오기</button></div></div>`
    : !sh ? html`<div class="loading">불러오는 중…</div>` : grid(app, sh, sid, cid, ed)}</div>`;
}

function grid(app: App, sh: Sheet, sid: number, cid: number, ed: boolean): TemplateResult {
  const inf = sh.info;
  const byId = new Map(sh.records.map((r) => [r.student_id, r]));
  const sv = (st: string, f: Field) => (e: Event) => {
    const el = e.target as HTMLInputElement | HTMLSelectElement;
    const v = el instanceof HTMLInputElement && el.type === "checkbox" ? el.checked : el.value.trim();
    void save(app, sid, cid, st, f, v, el);
  };
  // 저장 안 된 칸(보관 중): 쓴 값을 그대로 보이고 빨간 테두리·설명을 단다. 숫자 칸의 쓰던 글은 drafts 가 다시 그려도 지킨다.
  const heldTip = "저장 안 됨 — 연결되면 다시 보냅니다";
  const held = (st: string, f: Field) => RQ.has(qKey(sid, cid, st, f));
  const mark = (st: string, f: Field) => (held(st, f) ? "outline:2px solid var(--bad);outline-offset:-2px" : "");
  const shown = (st: string, f: Field, v: unknown) => RQ.get(qKey(sid, cid, st, f))?.raw ?? (v == null ? "" : String(v));
  const num = (st: string, f: Field, v: number | null, max: number, step = "1", ph = "", tip = "") => {
    const k = qKey(sid, cid, st, f), saved = v == null ? "" : String(v), h = held(st, f);
    return html`<td class="inp"><input type="number" min="0" max=${String(max)} step=${step} inputmode="decimal" style=${mark(st, f)}
      .value=${live(h ? RQ.get(k)!.raw : D.value(k, saved))} @input=${D.input(k)} @blur=${D.blur(k, saved)} placeholder=${ph} title=${h ? heldTip : tip}
      ?disabled=${!ed} @change=${sv(st, f)} aria-label=${f} aria-invalid=${h ? "true" : "false"}></td>`;
  };
  const noteLab = inf.category === "과학" ? "이론노트 미흡" : "오답노트 미흡";
  const done = sh.records.filter((r) => FIELDS.some((f) => r[f] != null)).length;
  return html`
  ${inf.mock ? html`<div class="note" style="margin:0 0 8px">${inf.mock_max != null
    ? html`${EV} 만점 <b>${inf.mock_max}</b>점 (평가 설정에서 정함). 원점수만 넣으면 평가 때 (원점수 ÷ 만점 × 100)으로 바꿉니다.`
    : html`<span class="chip warn">만점 미정</span> 원점수는 지금 넣어도 됩니다. 만점은 원장님이 평가 설정에서 회차·과목별로 정합니다.`}
    와이즈만 모의고사 점수는 여기가 아니라 성적 › 모의고사에서 넣습니다.<br>시험을 안 본 학생은 출결을 <b>‘결석’</b>으로 고르면 원점수 칸이 <b>‘안 봄’</b>이 되고, 그 학생은 본 과목만으로 합계·등수를 냅니다. 결석이 아닌데 비워 두면 ‘입력 전’으로 보고 그 학생 합계·등수를 채울 때까지 미룹니다.</div>` : nothing}
  ${sh.students.length ? html`<div class="gridwrap"><table class="g wk">
    <thead><tr><th class="fx" style="left:0;min-width:110px">학생</th><th>출결</th><th>교재<br>미지참</th><th>태도<br>지적</th><th title=${noteLab}>${noteLab.split(" ")[0]}<br>미흡</th>
      <th>과제</th><th>발표</th><th>위클리<br>테스트</th>${inf.mock ? html`<th>${EV}<br>원점수</th>` : nothing}</tr></thead>
    <tbody>${sh.students.map((st) => {
      const r = byId.get(st.student_id);
      const id = st.student_id;
      return html`<tr class=${r?.att === "결석" ? "abs" : ""}>
        <td class="fx" style="left:0"><b>${st.name}</b>${st.name_no > 1 ? html`<small class="note"> (${st.name_no})</small>` : nothing}</td>
        <td class="inp sel3"><select ?disabled=${!ed} style=${mark(id, "att")} title=${held(id, "att") ? heldTip : ""} @change=${sv(id, "att")} aria-label="출결">${[["", "출석"], ["지각", "지각"], ["결석", "결석"]].map(([v, l]) => html`<option value=${v} ?selected=${shown(id, "att", r?.att === "출석" ? "" : r?.att) === v}>${l}</option>`)}</select></td>
        <td class="c"><input type="checkbox" .checked=${shown(id, "book", r?.book === true) === "true"} style=${mark(id, "book")} title=${held(id, "book") ? heldTip : ""} ?disabled=${!ed} @change=${sv(id, "book")} aria-label="교재 미지참"></td>
        ${num(id, "beh", r?.beh ?? null, 50)}${num(id, "nt", r?.nt ?? null, 50)}
        <td class="inp sel3"><select ?disabled=${!ed} style=${mark(id, "hw")} title=${held(id, "hw") ? heldTip : ""} @change=${sv(id, "hw")} aria-label="과제">${["", "A", "B", "C", "D"].map((o) => html`<option value=${o} ?selected=${shown(id, "hw", r?.hw) === o}>${o || "—"}</option>`)}</select></td>
        ${num(id, "act", r?.act ?? null, 50)}${num(id, "test", r?.test ?? null, 100, "0.1")}
        ${inf.mock ? num(id, "mock", r?.mock ?? null, inf.mock_max ?? 1000, "0.1", r?.att === "결석" ? "안 봄" : "",
          r?.att === "결석" ? "결석 — 이 과목은 '안 봄'으로 보고 본 과목만으로 합계·등수를 냅니다(점수를 넣으면 점수가 우선)" : "") : nothing}
      </tr>`;
    })}</tbody></table></div>
    <div class="note" style="margin-top:8px">${done}/${sh.students.length}명 입력. 칸을 바꾸면 바로 저장됩니다. 빈 칸은 기본값(출석·교재 지참·지적 0·미흡 0·발표 0)으로 계산합니다. 태도 지적·노트 미흡·발표는 횟수, 위클리테스트는 100점 기준.
      ${ed ? "" : " (보기 전용 — 입력 권한이 없습니다.)"}</div>`
    : html`<div class="card"><div class="empty">${inf.class_name}에 배정된 수강생이 없습니다. 학생·반편성에서 반을 정하세요.</div></div>`}`;
}

/** 엑셀에서 붙여넣기(참고사이트와 같은 규칙): 점수 열만 복사하면 표의 가나다 순서대로, '이름 점수' 두 열이면 이름으로 맞춘다. */
function pastePanel(app: App, sh: Sheet, sid: number, cid: number): TemplateResult {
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
    if (unknown.length) { W.pmsg = `이 반에서 찾지 못했거나 동명이인인 이름: ${unknown.join(", ")}. 아무것도 넣지 않았습니다.`; app.redraw(); return; }
    if (lines.length > sh.students.length && !byName) { W.pmsg = `줄 수(${lines.length})가 학생 수(${sh.students.length})보다 많습니다. 아무것도 넣지 않았습니다.`; app.redraw(); return; }
    if (!rows.length) { W.pmsg = "읽을 수 있는 값이 없습니다. 한 줄에 점수 하나, 또는 '이름 점수' 형식으로 붙여넣어 주세요."; app.redraw(); return; }
    try {
      W.sheet = await track(api<Sheet>("recordsPaste", { session_id: sid, class_id: cid, field: W.pf, rows }));
      weeklyDirty.n++;
      W.pmsg = `${rows.length}명에게 넣었습니다${byName ? "(이름으로 맞춤)" : "(표 순서대로)"}.`;
      W.pt = "";
    } catch (e) { W.pmsg = errMsg(e) + " 아무것도 넣지 않았습니다."; }
    app.redraw();
  };
  return html`<div class="card" style="margin-bottom:10px"><div class="ch"><b>엑셀에서 붙여넣기</b><span class="note">지금 고른 회차·반에 들어갑니다</span></div><div class="cb">
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-start">
      <select class="sel" style="width:auto" aria-label="붙여넣을 항목" @change=${(e: Event) => { W.pf = (e.target as HTMLSelectElement).value as Field; }}>
        ${fields.map(([f, l]) => html`<option value=${f} ?selected=${f === W.pf}>${l}</option>`)}</select>
      <textarea class="cellta" style="flex:1;min-width:260px;height:110px" aria-label="붙여넣을 내용" placeholder="엑셀에서 복사한 내용을 붙여넣으세요"
        .value=${W.pt} @input=${(e: Event) => { W.pt = (e.target as HTMLTextAreaElement).value; }}></textarea>
      <button class="btn pri" @click=${apply}>넣기</button>
    </div>
    <div class="note" style="margin-top:6px">엑셀에서 점수 열만 복사하면 아래 표의 가나다 순서대로, '이름 점수' 두 열을 복사하면 이름으로 맞춰 넣습니다. 동명이인은 순서대로 넣어 주세요. 하나라도 틀린 값이 있으면 아무것도 넣지 않습니다.</div>
    ${W.pmsg ? html`<div class="note" style="margin-top:6px"><b>${W.pmsg}</b></div>` : nothing}
  </div></div>`;
}
