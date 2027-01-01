// 그만둠 · 다시 수강 · 그만둔 날 고치기 창(학생·반편성 표의 단추, 서버 rosterSave 의 status_on — supabase/functions/api/lib/class_quit.ts).
// 그만둔 날부터 명단에 나오지 않고, 그 전 날의 주간 기록 · 평가 · 학생 리포트에는 그대로 나온다. 다시 수강하면 그날부터 다시 반 학생이고 사이는 비어 있다.
import { html, nothing } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { kstDay as today } from "../../shared/core/kst";
import { lostKeys, sendKeys } from "../../shared/core/resend";
import { refused } from "../../shared/ui/save_state";
import { saidAs } from "../../shared/ui/net_lost";
import { errMsg, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { type Follow, followText } from "../../shell/record_follow";
import { saveOnce } from "./log";
import { dupName, type Enr, loadRoster, rosterSaving, S } from "./state";

const before = (d: string): string => new Date(Date.parse(`${d}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);
const ko = (d: string): string => `${d.slice(0, 4) === today().slice(0, 4) ? "" : `${d.slice(0, 4)}년 `}${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;
interface Resp { conflict?: boolean; left_text?: string; late?: number; records?: Follow }

const KEYS = sendKeys();
/** what = quit 그만둠 · day 그만둔 날 고치기 · back 다시 수강 */
export function openQuit(app: App, r: Enr, what: "quit" | "day" | "back"): void {
  const name = dupName(r), back = what === "back", title = back ? "다시 수강" : what === "day" ? "그만둔 날 고치기" : "그만둠";
  const label = back ? "다시 듣는 날" : "그만둔 날", ok = what === "day" ? "저장" : title, on0 = what === "day" ? r.left_on ?? today() : today();
  const keys = lostKeys(KEYS); // 답만 잃고 날짜를 고쳐 다시 누르면 서버가 내 앞 저장을 알아보고 그 날짜를 고친다
  let on = on0, busy = false, err = "";
  const course = S.courseId, term = S.termId, from = r.status;
  const send = async (close: () => void, redraw: () => void) => {
    if (!on) { err = `${label}을 넣으세요.`; return redraw(); }
    busy = true; err = ""; redraw();
    const b = { course_id: course, term_id: term || undefined, student_id: r.student_id, field: "status", value: back ? "active" : "left", from, status_on: on, ...(what === "day" ? { from_on: r.left_on ?? null } : {}) };
    try {
      const x = await saveOnce(app, "roster", () => rosterSaving(app, () => api<Resp>("rosterSave", { ...b, ...keys.of(b) })));
      keys.done(b);
      busy = false; close();
      if (x.conflict) toast(saidAs("그사이 다른 분이 이 학생의 수강 상태를 바꿨습니다. 다시 불러왔으니 확인한 뒤 다시 하세요.", { of: ["course_id", "student_id", "field"] }), "bad"); // 날짜를 고쳐 다시 해도 같은 칸
      else toast(back ? `${name} 학생이 ${ko(on)}부터 다시 수강합니다.` : `${name} ${x.left_text ?? "그만둠"}${x.late ? ` · 그만둔 날부터의 수업에 적힌 기록 ${x.late}개는 주간 기록에 보이지 않습니다. 날짜가 맞는지 확인하세요.` : ""}${followText(x.records)}`, "ok");
      if (S.courseId === course) await loadRoster(app, course);
    } catch (e) { keys.lost(b, refused(e)); busy = false; err = errMsg(e); redraw(); }
  };
  openDialog(title, (close, redraw, cancel) => html`<div class="db" data-testid="quit-dlg"><p style="margin:0 0 10px"><b>${name}</b>${r.left_text ? html` <span class="note">${r.left_text}</span>` : nothing}</p>
      <div class="form"><label class="fld full"><span>${label}</span><input type="date" aria-label=${label} max=${today()} min=${back && r.left_on ? r.left_on : nothing} .value=${live(on)} @input=${(e: Event) => { on = (e.target as HTMLInputElement).value; err = ""; redraw(); }}></label>
        <p class="note full" data-testid="quit-say" style="margin:0">${!on ? "" : back ? `${ko(on)}부터 다시 이 과정의 학생입니다. 그만둔 날부터 그 전날까지는 비어 있습니다.`
          : html`<b>${ko(before(on))}까지 수강</b>한 것으로 적습니다. 그날까지의 주간 기록 · 평가 · 학생 리포트에는 그대로 나오고, ${ko(on)}부터는 나오지 않습니다.`}</p>
        <p class="note full" style="margin:0">${back ? "그만둔 것이 잘못이었으면 [바뀐 내역]에서 되돌리세요. 사이가 비지 않습니다." : what === "quit" ? "나중에 [다시 수강]으로 다시 넣거나 [바뀐 내역]에서 되돌릴 수 있습니다." : ""}</p></div>
      ${err ? html`<p role="alert" style="margin:10px 0 0;color:var(--bad)">${err}</p>` : nothing}</div>
    <div class="df"><div class="sp"></div><button class="btn" @click=${cancel}>취소</button><button class="btn pri" ?disabled=${busy} @click=${() => void send(close, redraw)}>${busy ? "저장 중…" : ok}</button></div>`,
  { size: "s", dirty: () => on !== on0, leave: savingLeave(() => busy), lock: () => busy });
}
