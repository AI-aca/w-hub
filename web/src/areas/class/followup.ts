// 조치(사후관리) 기록: 집중관리·과목 경보가 같이 쓰는 기록 줄·적기 창(openFu). 저장은 followupSave(참고사이트 followups 와 같은 항목).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { sendKeys } from "../../shared/core/resend";
import { ask, busyFlag, errMsg, mdw, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import { type App, can } from "../../shell/app";
import { track } from "./busy";
import { S, today } from "./state";

export interface Fu {
  id: number; student_id: string; class_id: number | null; subject_id: number | null; staff_id: string | null; staff_name: string;
  on_date: string; kind: string; body: string; alert_key: string | null; created_by: string;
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

/** 기록 삭제: 확인 창 뒤 응답을 기다리는 동안 ✕ 를 다시 누르지 못하게(?disabled=${DEL.busy}, UX 3차 점검 1) */
const DEL = busyFlag();
/** 기록 줄들. 쓴 사람·관리 권한이면 ✕ 로 삭제할 수 있다. */
export function logLines(app: App, L: Fu[], after: () => void): TemplateResult {
  if (!L.length) return html`<span class="note">기록 없음</span>`;
  const adm = can(app, "scores_weekly", "admin"), me = app.me.user.email;
  return html`<div class="lg-list">${L.map((f) => html`<div class=${f.id === fresh ? "lg-line row-in" : "lg-line"}><b>${md(f.on_date)}</b><span class="lg-t">${f.kind}</span><span class="note">${f.staff_name}</span>
    <span class="lg-x">${f.body}</span>${(adm || f.created_by === me) && can(app, "scores_weekly", "editor") ? html`<button class="lg-del" title="기록 삭제" aria-label="기록 삭제" ?disabled=${DEL.busy}
      @click=${async () => {
        if (DEL.busy || !(await ask("기록 삭제", `${md(f.on_date)} ${f.kind} 기록을 삭제할까요?`, "삭제"))) return;
        await DEL.run(() => app.redraw(), async () => {
          try { await track(api("followupDelete", { id: f.id })); fuDirty.n++; toast("삭제했습니다.", "ok"); after(); }
          catch (e) { toast(errMsg(e), "bad"); if ((e as { code?: string }).code === "not_found") { fuDirty.n++; after(); } } // 다른 창이 먼저 지움 → 새로 받아 줄도 뺌
        });
      }}>✕</button>` : nothing}</div>`)}</div>`;
}

/** 관리 대상 '최근 기록' 칸: 새것부터 SHOW 개(날짜 → 넣은 차례), 나머지는 [모두 보기]. 서버는 오래된 것부터 준다(경보의 '첫 조치'를 그 차례로 셈) — 앞 두 개를 그대로 잘라
 *  셋째부터 방금 쓴 글이 안 보이던 것(찾기 시험 열째). 날짜를 앞당겨 적어 접힌 쪽에 든 글도 방금 쓴 것이면 펼쳐 보인다. key = 그 줄(펼침을 기억) */
const SHOW = 2;
const opened = new Map<string, boolean>();
export function recentLogs(app: App, key: string, L: Fu[], after: () => void): TemplateResult {
  const all = [...L].sort((a, b) => b.on_date.localeCompare(a.on_date) || b.id - a.id), rest = all.slice(SHOW);
  if (!rest.length) return logLines(app, all, after);
  const open = opened.get(key) ?? rest.some((f) => f.id === fresh);
  return html`${logLines(app, open ? all : all.slice(0, SHOW), after)}<button class="lnk lg-more" aria-expanded=${open ? "true" : "false"}
    @click=${() => { opened.set(key, !open); app.redraw(); }}>${open ? "접기" : `모두 보기 (${rest.length}건 더)`}</button>`;
}

export interface FormOpt { student_id: string; name: string; subject_id: number | null; staff_id: string | null; from?: string; alert_key?: string | null; hint: string;
  /** 목록이 조치를 세는 기간(from 부터 to 전날까지 — 서버 inWin 과 같음)과 그 줄에 이미 보이는 기록 수. 날짜가 기간 밖이면 창에 한 줄로 알린다(막지 않음). 경보 줄은 기간과 상관없이 이어져 넘기지 않는다 */
  win?: { from: string; to: string; logs: number };
  /** 닫은 뒤 커서를 돌려줄 단추의 data-fu 값. 창이 열린 사이 표가 다시 그려지면(폭을 바꿔 표 ↔ 카드 등) 연 단추가 없어지므로 같은 줄의 새 단추를 찾는다 */
  back?: string }
/** 날짜가 목록의 기간 밖이면 알릴 글, 안이거나 빈 날짜면 "" */
function outText(w: FormOpt["win"], d: string): string {
  if (!w || !d || (d >= w.from && d < w.to)) return "";
  const last = new Date(Date.parse(`${w.to}T00:00:00Z`) - 864e5).toISOString().slice(0, 10); // to 는 다음 기간 첫날
  const span = w.from < "1000" ? `${md(last)}까지` : `${md(w.from)} ~ ${w.to > "9999" ? "학기 끝" : md(last)}`; // 차수가 없으면(지금까지) 처음 날이 없음
  return `이 기록은 고른 기간(${span}) 밖이라 이 목록에는 안 보${w.logs ? "입니다." : "이고 미조치로 남습니다."}`;
}
/** 조치 기록 적기 창(뼈대 9절 — 30초 일, 끝나면 보던 표로 돌아옴). 날짜·유형·작성 선생님·내용. 저장되면 done().
 *  고친 것이 있는 채 닫으면 묻고, [버리고 닫기]면 적던 것을 지운다(물음 글 그대로). 묻지 않고 닫힌 것(고친 것 없음)은 남겨 같은 학생·과목·경보로 다시 열면 그대로(F.key).
 *  저장 중에 닫으면 '저장은 끝까지 됩니다'라고 묻는다(savingLeave). 저장은 창을 연 그 학생(o.student_id)으로만 간다 */
const F = { key: "", on_date: "", kind: KINDS[0], staff_id: "", body: "" };
/** 다시 보내기 열쇠(항목 128): 응답을 못 받아 [저장]을 다시 눌러도 같은 내용이면 같은 열쇠 — 서버가 두 번 남기지 않는다 */
const KEYS = sendKeys();
export function openFu(o: FormOpt, done: () => void): void {
  const key = `${o.student_id}:${o.subject_id}:${o.alert_key ?? ""}`;
  if (F.key !== key) { const t = today(); Object.assign(F, { key, on_date: o.from && t < o.from ? o.from : t, kind: KINDS[0], staff_id: o.staff_id ?? "", body: "" }); }
  const f = F;
  const staff = (S.meta?.staff ?? []).filter((s) => s.active || s.id === o.staff_id);
  const st = { busy: false };
  const b0 = { ...F }; // 연 때의 값 — 이것과 달라야 고친 것
  const dirty = () => F.key === key && (f.on_date !== b0.on_date || f.kind !== b0.kind || f.staff_id !== b0.staff_id || f.body !== b0.body);
  const save = async (close: () => void, redraw: () => void) => {
    if (st.busy) return;
    if (!f.on_date || !f.body.trim()) { document.querySelector<HTMLInputElement>("dialog[open] .fu-body")?.focus(); toast("날짜와 내용을 넣어 주세요.", "bad"); return; }
    st.busy = true; redraw();
    try {
      const body = { term_id: S.termId, student_id: o.student_id, subject_id: o.subject_id, staff_id: f.staff_id || null,
        on_date: f.on_date, kind: f.kind, body: f.body.trim(), alert_key: o.alert_key ?? null };
      const r = await track(api<{ id: number }>("followupSave", { ...body, client_key: KEYS.of(body) }));
      fresh = Number(r.id) || 0;
      opened.clear(); // 접어 둔 줄도 방금 쓴 글이 보이게
      KEYS.done(body);
      fuDirty.n++;
      toast("기록했습니다.", "ok");
      F.key = "";
      fuBack.key = o.back ?? ""; fuBack.at = Date.now(); // 다시 받은 자료로 표를 다시 그린 뒤에도 이 줄 단추로(fuRefocus)
      st.busy = false; // 바쁨을 끈 뒤 닫는다(닫힌 뒤 연 단추로 커서가 돌아가게)
      close();
      done();
      return;
    } catch (e) { toast(errMsg(e), "bad"); }
    st.busy = false; redraw();
  };
  openDialog(`조치 기록 — ${o.name}`, (close, redraw, cancel) => { const out = outText(o.win, f.on_date); return html`<div class="db"><div class="form">
    <label class="fld"><span>날짜</span><input type="date" aria-describedby=${out ? "fu-out" : nothing} .value=${b0.on_date} @change=${(e: Event) => { f.on_date = (e.target as HTMLInputElement).value; redraw(); }}></label>
    <label class="fld"><span>조치 유형</span><select @change=${(e: Event) => { f.kind = (e.target as HTMLSelectElement).value; }}>${KINDS.map((k) => html`<option ?selected=${k === f.kind}>${k}</option>`)}</select></label>
    ${out ? html`<p class="note full" id="fu-out" role="status" style="margin:0;color:var(--warn)">${out}</p>` : nothing}
    <label class="fld full"><span>작성 선생님</span><select @change=${(e: Event) => { f.staff_id = (e.target as HTMLSelectElement).value; }}>
      <option value="">선생님 고르기</option>${staff.map((s) => html`<option value=${s.id} ?selected=${s.id === f.staff_id}>${s.name}</option>`)}</select></label>
    <label class="fld full"><span>내용</span><input class="fu-body" maxlength="500" placeholder=${o.hint} .value=${f.body}
      @input=${(e: Event) => { f.body = (e.target as HTMLInputElement).value; }} @keydown=${(e: KeyboardEvent) => { if (e.key === "Enter" && !e.isComposing) void save(close, redraw); }}></label>
  </div></div><div class="df"><div class="sp"></div><button class="btn" @click=${cancel}>취소</button>
    <button class="btn pri" ?disabled=${st.busy} @click=${() => save(close, redraw)}>${st.busy ? "저장 중…" : "저장"}</button></div>`; },
  { dirty, leave: savingLeave(() => st.busy), lock: () => st.busy, onClose: () => {
    if (!st.busy && dirty()) F.key = ""; // 고친 채 닫힘 = [버리고 닫기]를 고른 것
    // 연 단추가 다시 그려져 없어졌으면 같은 줄의 새 단추로(창은 연 단추가 화면에 있을 때만 커서를 돌려준다)
    if (o.back) document.querySelector<HTMLElement>(`[data-fu="${CSS.escape(o.back)}"]`)?.focus({ preventScroll: true });
  } });
}
