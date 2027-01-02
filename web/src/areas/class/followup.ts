// 조치(사후관리) 기록: 집중관리·과목 경보가 같이 쓰는 기록 줄·적기 창(openFu). 저장은 followupSave(참고사이트 followups 와 같은 항목).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { lostKeys, type LostKeys, sendKeys } from "../../shared/core/resend";
import { ask, busyFlag, errMsg, mdw, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import { lostOr } from "./rowbase";
import { longCells } from "../../shared/ui/long_cells";
import { type Col, table, type TableState } from "../../shared/ui/table";
import { type App, can } from "../../shell/app";
import { track } from "./busy";
import { otherOk } from "./own_ask";
import { hereAt, S, subjName, today } from "./state";

export interface Fu {
  id: number; student_id: string; class_id: number | null; subject_id: number | null; staff_id: string | null; staff_name: string;
  on_date: string; kind: string; body: string; alert_key: string | null; /** 내가 쓴 기록이면 내 메일, 남의 것이면 빈 글(서버가 남의 메일을 싣지 않음) */ created_by: string;
}
export const KINDS = ["보충수업", "학생 상담", "학부모 상담", "과제 재제출", "기타"];
/** 조치 기록이 바뀔 때마다 늘어남(집중관리·과목 경보가 다시 불러오는 표시) */
export const fuDirty = { n: 0 };
/** 저장 뒤 커서를 돌려줄 [기록 남기기] 단추(data-fu). 창을 닫을 때 한 번 돌려주지만, 그 뒤 자료를 다시 받아 표를 다시 그리면
 *  (줄 열쇠 없이 그려 같은 자리 단추가 다른 줄 것이 되거나 새 단추로 바뀜) 커서가 사라진다 — 다시 그린 뒤 한 번 더 돌려준다(care.ts load · CI 흔들림 class.spec:559) */
export const fuBack = { key: "", at: 0 };
/** 다시 그린 뒤 부른다: 커서가 아무 데도 없거나 다른 [기록 남기기] 단추에 있으면 저장한 줄의 단추로 */
export function fuRefocus(): void {
  const k = fuBack.key;
  fuBack.key = "";
  if (!k || Date.now() - fuBack.at > 5000) return; // 저장 바로 뒤의 다시 받기만(다른 화면에서 저장하고 한참 뒤 들어온 때는 건드리지 않음)
  requestAnimationFrame(() => {
    const b = document.querySelector<HTMLElement>(`[data-fu="${CSS.escape(k)}"]`), a = document.activeElement as HTMLElement | null;
    if (b && a !== b && (!a || a === document.body || a.matches("[data-fu]"))) b.focus({ preventScroll: true });
  });
}
/** 방금 적은 기록 번호(그 줄만 나타나는 움직임 row-in — 뼈대 10절 '줄이 더해짐') */
let fresh = 0;
export const md = (s: string) => mdw(s);

/** 기록 삭제: 확인 창 뒤 응답을 기다리는 동안 [삭제]를 다시 누르지 못하게(?disabled=${DEL.busy}, UX 3차 점검 1) */
const DEL = busyFlag();
/** 새것부터(날짜 → 넣은 차례). 서버는 오래된 것부터 준다(경보의 '첫 조치'를 그 차례로 셈) */
const newest = (L: Fu[]): Fu[] => [...L].sort((a, b) => b.on_date.localeCompare(a.on_date) || b.id - a.id);

/** 관리 대상 '최근 조치 기록' 칸: 가장 최근 기록 한 건(날짜 · 종류 · 글 두 줄까지)과 [기록 n건 보기] 하나 — 칸 안에 누를 것은 하나만(원장님 12-28). 전체 글 · 쓴 사람 · 삭제는 창(openLogs) */
export function recentLogs(app: App, key: string, name: string, L: Fu[], after: () => void): TemplateResult {
  if (!L.length) return html`<span class="note">기록 없음</span>`;
  const f = newest(L)[0];
  return html`<div class=${f.id === fresh ? "lg-line row-in" : "lg-line"}><b>${md(f.on_date)}</b><span class="lg-t">${f.kind}</span></div>
    <div class="lg-x" title=${f.body}>${f.body}</div>
    <button class="btn sm lg-more" data-lg=${key} aria-label=${`${name} 기록 ${L.length}건 보기`} @click=${() => openLogs(app, key, name, L, after)}>기록 ${L.length}건 보기</button>`;
}

/** 그 줄의 기록 모두(새것부터). 삭제는 쓴 사람 · 관리 권한이면 줄마다 자기 칸에 하나. 삭제하면 창의 표에서 바로 빠지고 목록은 after 가 다시 받는다 */
function openLogs(app: App, key: string, name: string, L: Fu[], after: () => void): void {
  const adm = can(app, "scores_weekly", "admin"), me = app.me.user.email, ed = can(app, "scores_weekly", "editor");
  const mine = (f: Fu) => ed && (adm || f.created_by === me);
  let rows = newest(L);
  const st: TableState = { sort: "", desc: false };
  const act = rows.some(mine); // 삭제할 수 있는 줄이 하나도 없으면(보기 권한 등) 삭제 칸을 두지 않음
  const del = async (f: Fu, redraw: () => void) => {
    if (DEL.busy || !(await ask("기록 삭제", html`<div>${md(f.on_date)} ${f.kind} 기록을 삭제할까요?</div><div class="lg-q" title=${f.body}>“${f.body}”</div>`, "삭제"))) return;
    const out = () => { rows = rows.filter((x) => x.id !== f.id); fuDirty.n++; after(); };
    await DEL.run(redraw, async () => {
      try { await track(api("followupDelete", { id: f.id })); toast("삭제했습니다.", "ok"); out(); }
      catch (e) { toast(errMsg(e), "bad"); if ((e as { code?: string }).code === "not_found") out(); } // 다른 창이 먼저 삭제함 → 줄도 뺌
    });
  };
  openDialog(`조치 기록 보기 — ${name}`, (_close, redraw) => {
    const cols: Col<Fu>[] = [
      { key: "date", label: "날짜", fit: true, value: (f) => f.on_date, cell: (f) => html`<span class="nw">${md(f.on_date)}</span>` },
      { key: "kind", label: "종류", fit: true, value: (f) => f.kind, cell: (f) => html`<span class="nw">${f.kind}</span>` },
      { key: "subj", label: "과목", fit: true, value: (f) => subjName(f.subject_id) || "-" },
      { key: "body", label: "내용", wrap: true, mid: true, value: (f) => f.body },
      { key: "by", label: "쓴 사람", fit: true, value: (f) => f.staff_name || "-" },
      ...(act ? [{ key: "del", label: "삭제", act: true, value: () => "", cell: (f: Fu) => mine(f)
        ? html`<button class="btn sm bad" aria-label=${`${md(f.on_date)} ${f.kind} 기록 삭제`} ?disabled=${DEL.busy} @click=${() => del(f, redraw)}>삭제</button>` : "-" }] : []),
    ];
    return html`<div class="db">${table(rows, cols, st, { redraw, label: "조치 기록", narrow: ["date", "body"], empty: "기록 없음" })}</div>`;
  }, { size: "l", leave: savingLeave(() => DEL.busy), onClose: () => {
    // 삭제 뒤 표를 다시 그려 연 단추가 없어졌으면 같은 줄의 단추로(기록이 하나도 안 남으면 [기록 남기기]로)
    const q = CSS.escape(key);
    document.querySelector<HTMLElement>(`[data-lg="${q}"],[data-fu="${q}"]`)?.focus({ preventScroll: true });
  } });
}

export interface FormOpt { student_id: string; name: string; /** 그 줄의 반(맡지 않은 반이면 저장 전에 묻는다) */ class_id: number | null; subject_id: number | null; staff_id: string | null; from?: string; alert_key?: string | null; hint: string;
  /** 목록이 조치를 세는 기간(from 부터 to 전날까지 — 서버 inWin 과 같음)과 그 줄에 이미 보이는 기록 수. 날짜가 기간 밖이면 창에 한 줄로 알린다(막지 않음). 경보 줄은 기간과 상관없이 이어져 넘기지 않는다 */
  win?: { from: string; to: string; logs: number };
  /** 닫은 뒤 커서를 돌려줄 단추의 data-fu 값. 창이 열린 사이 표가 다시 그려지면(폭을 바꿔 표 ↔ 카드 등) 연 단추가 없어지므로 같은 줄의 새 단추를 찾는다 */
  back?: string }
/** 날짜가 목록의 기간 밖이면 알릴 글, 안이거나 빈 날짜면 "" */
function outText(w: FormOpt["win"], d: string): string {
  if (!w || !d || (d >= w.from && d < w.to)) return "";
  // 관리 대상의 기간은 늘 학기 처음 ~ 오늘(원장님 12-31) — 학기 시작 날을 안 적은 학기는 처음 날이 없음
  return `이 기록은 ${w.from < "1000" ? "" : `학기 처음(${md(w.from)}) ~ `}오늘까지의 기록이 아니라 이 목록에는 안 보${w.logs ? "입니다." : "이고 ‘조치 전’으로 남습니다."}`;
}
/** 조치 기록 적기 창(뼈대 9절 — 30초 일, 끝나면 보던 표로 돌아옴). 날짜·유형·작성 선생님·내용. 저장되면 done().
 *  글과 다시 보내기 열쇠는 창마다 제 것(할 일 목록 164번: 하나를 같이 쓰면 저장 중에 닫고 다시 연 창에 앞 글이 들어 있고, 앞 저장의 답이 새 창의 '고친 것'을 지웠다).
 *  고친 것이 있는 채 닫으면 묻고, [버리고 닫기]면 적던 것을 지운다(물음 글 그대로). 닫은 뒤에 저장이 실패한 글만 KEPT 에 남겨, 같은 학생·과목·경보로 다시 열면 그대로 보인다.
 *  저장 중에 닫으면 '저장은 끝까지 됩니다'라고 묻는다(savingLeave). 저장은 창을 연 그 학생(o.student_id)으로만 간다 */
interface Draft { on_date: string; kind: string; staff_id: string; body: string }
/** 창을 닫은 뒤에 저장이 실패한 글(새것이 앞). 답만 잃은 것일 수 있어 열쇠도 같이 둔다 — 다시 열어 고쳐 보내도 기록이 둘이 되지 않게 */
interface Kept { key: string; f: Draft; keys: LostKeys }
const KEPT: Kept[] = [];
/** 다시 보내기 열쇠(항목 128): 응답을 못 받아 [저장]을 다시 눌러도 같은 내용이면 같은 열쇠 — 서버가 두 번 남기지 않는다 */
const KEYS = sendKeys();
export function openFu(app: App, o: FormOpt, done: () => void): void {
  const key = `${hereAt().term}:${o.student_id}:${o.subject_id}:${o.alert_key ?? ""}`, was = KEPT.find((x) => x.key === key), t = today();
  const f: Draft = was ? { ...was.f } : { on_date: o.from && t < o.from ? o.from : t, kind: KINDS[0], staff_id: o.staff_id ?? "", body: "" };
  const drop = () => { const i = was ? KEPT.indexOf(was) : -1; if (i >= 0) KEPT.splice(i, 1); }; // 이 창이 이어 쓴 남긴 글(저장했거나 버림)
  const staff = (S.meta?.staff ?? []).filter((s) => s.active || s.id === o.staff_id);
  const st = { busy: false, shut: false }, keys = was?.keys ?? lostKeys(KEYS);
  const L = longCells("followup", { body: ["내용은", 500] });
  L.input("body", f.body, () => {}); // 앞서 쓰다 남긴 글
  const b0 = { ...f }; // 연 때의 값 — 이것과 달라야 고친 것
  const dirty = () => f.on_date !== b0.on_date || f.kind !== b0.kind || f.staff_id !== b0.staff_id || f.body !== b0.body;
  const save = async (close: () => void, redraw: () => void) => {
    if (st.busy) return;
    if (!f.on_date || !f.body.trim()) { document.querySelector<HTMLInputElement>("dialog[open] .fu-body")?.focus(); toast("날짜와 내용을 넣어 주세요.", "bad"); return; }
    if (L.stop()) return;
    const at = hereAt(), ok = otherOk(app, "scores_weekly", o.class_id);
    if (ok !== true && (!await ok || st.busy)) return; // 묻는 사이 한 번 더 누른 저장은 하나로
    st.busy = true; redraw();
    let sent: unknown = null;
    try {
      const body = { term_id: at.term, student_id: o.student_id, subject_id: o.subject_id, staff_id: f.staff_id || null,
        on_date: f.on_date, kind: f.kind, body: f.body.trim(), alert_key: o.alert_key ?? null };
      sent = body;
      const r = await track(api<{ id: number }>("followupSave", { ...body, ...keys.of(body) }));
      fresh = Number(r.id) || 0;
      keys.done(body);
      fuDirty.n++;
      drop();
      if (st.shut) toast(`${o.name} 학생의 조치를 기록했습니다.`, "ok", { away: true }); else toast("기록했습니다.", "ok"); // 닫은 뒤면 지금 열린 창은 다른 창 — 누구 것인지 적고 그 창의 '고친 것'은 그대로
      fuBack.key = o.back ?? ""; fuBack.at = Date.now(); // 다시 받은 자료로 표를 다시 그린 뒤에도 이 줄 단추로(fuRefocus)
      st.busy = false; // 바쁨을 끈 뒤 닫는다(닫힌 뒤 연 단추로 커서가 돌아가게)
      if (!st.shut) close();
      done();
      return;
    } catch (e) {
      if (sent) lostOr(keys, sent, e);
      if (st.shut) { drop(); KEPT.unshift({ key, f: { ...f }, keys }); toast(`${o.name} 학생의 조치 기록에 쓴 글은 남아 있습니다. 같은 줄의 [조치 기록 쓰기]를 다시 누르면 보입니다. ${errMsg(e)}`, "bad", { away: true }); }
      else toast(errMsg(e), "bad");
    }
    st.busy = false; redraw();
  };
  openDialog(`조치 기록 — ${o.name}`, (close, redraw, cancel) => { const out = outText(o.win, f.on_date); return html`<div class="db"><div class="form">
    <label class="fld"><span>날짜</span><input type="date" aria-describedby=${out ? "fu-out" : nothing} .value=${b0.on_date} @change=${(e: Event) => { f.on_date = (e.target as HTMLInputElement).value; redraw(); }}></label>
    <label class="fld"><span>조치 유형</span><select @change=${(e: Event) => { f.kind = (e.target as HTMLSelectElement).value; }}>${KINDS.map((k) => html`<option .selected=${live(k === f.kind)}>${k}</option>`)}</select></label>
    ${out ? html`<p class="note full" id="fu-out" role="status" style="margin:0;color:var(--warn)">${out}</p>` : nothing}
    <label class="fld full"><span>작성 선생님</span><select @change=${(e: Event) => { f.staff_id = (e.target as HTMLSelectElement).value; }}>
      <option value="">선생님 고르기</option>${staff.map((s) => html`<option value=${s.id} .selected=${live(s.id === f.staff_id)}>${s.name}</option>`)}</select></label>
    <label class="fld full"><span>내용</span><input class="fu-body" aria-invalid=${L.bad("body")} placeholder=${o.hint} .value=${f.body}
      @input=${(e: Event) => { f.body = (e.target as HTMLInputElement).value; L.input("body", f.body, redraw); }} @keydown=${(e: KeyboardEvent) => { if (e.key === "Enter" && !e.isComposing) void save(close, redraw); }}>${L.why("body")}</label>
  </div></div><div class="df"><div class="sp"></div><button class="btn" @click=${cancel}>취소</button>
    <button class="btn pri" ?disabled=${st.busy} @click=${() => save(close, redraw)}>${st.busy ? "저장 중…" : "저장"}</button></div>`; },
  { dirty, leave: savingLeave(() => st.busy), lock: () => st.busy, onClose: () => {
    L.clear(); st.shut = true;
    if (st.busy || dirty()) drop(); // 보내는 중(실패하면 그때 다시 남긴다) · 고친 채 닫힘 = [버리고 닫기]를 고른 것
    // 연 단추가 다시 그려져 없어졌으면 같은 줄의 새 단추로(창은 연 단추가 화면에 있을 때만 커서를 돌려준다)
    if (o.back) document.querySelector<HTMLElement>(`[data-fu="${CSS.escape(o.back)}"]`)?.focus({ preventScroll: true });
  } });
}
