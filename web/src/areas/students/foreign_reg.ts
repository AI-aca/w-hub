// 작업공간 B 학생 화면 [학생 정보] 탭의 '외고·국제고 입시' 카드(항목 117 PR4): 이미 있는 학생을 입시에 넣는 길.
//   작업공간 B 는 구분 카드(tracks.ts — 작업공간 A)가 없어, 전에는 학생 등록 창에서만 입시 등록을 할 수 있었다.
//   등록 줄 = 서버 studentGet 의 adm_regs(lib/student_tracks.ts admRegsOf). 끝냄·다시 관리는 구분 카드와 같은 서버 동작(studentTrackSave).
//   [입시 등록] 창은 학생 등록 창과 같은 서버 길(studentBulkSave 의 '이미 있는 학생' 줄 existing_id)로 입시 칸(지원학교·담당 강사·학급·참고용, #207)까지 한 번에 넣는다.
//   입시 칸은 입시 입력 권한 + 그 센터 입시 권한이 있을 때만 보인다(학생 등록 창과 같은 규칙 — 서버도 같은 검사).
import { refPick } from "../../shared/ui/ref_student";
import { html, nothing, type TemplateResult } from "lit-html";
import { qtip } from "../../shared/ui/qtip";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { lostKeys, sendKeys } from "../../shared/core/resend";
import { FO_CLASSES } from "../../shared/core/adm_fields";
import { admYearOf, admYearSel } from "../../shared/ui/admyear";
import { refused } from "../../shared/ui/save_state";
import { ask, errMsg, nw, openDialog, personName, toast, ymd } from "../../shared/ui/ui";
import { ARCHIVED_NOTE, endAsk, linksNote } from "./tracks";
import { accessOf, can, type App } from "../../shell/app";
import { admRegNote, admRegOk } from "../../shell/studentreg";
import type { Student } from "./state";

/** 입시 등록 줄 하나(서버 admRegsOf) */
export interface ForeignReg { id: number; school_year: number; status: "active" | "done"; memo: string; ver: number; updated_at: string; updated_by: string; updated_by_name?: string }

const KO = "외고·국제고 입시";
/** 학생 요약 옆 창의 구분 표: 관리 중인 입시 등록(작업공간 B 에는 구분이 없어 등록한 학생도 '구분 없음'이라고 나왔다) */
export const foreignChips = (regs: ForeignReg[]): TemplateResult => {
  const on = regs.filter((g) => g.status === "active");
  return on.length ? html`${on.map((g) => html`<span class="chip info">${KO} ${g.school_year}학년도</span>`)}` : html`<span class="chip">입시 등록 없음</span>`;
};

/** 입시 영역이 열렸는가(원장은 늘 — 학생 등록 창 bulkadd.ts admWs 와 같은 조건) */
export const admOpen = (app: App): boolean => !!app.me.user.is_owner || app.me.areas.some((a) => a.workspace_id === app.ws && a.area === "admission" && a.ready);

/** 입시 칸을 넣을 수 있는가: 입시 입력 권한 + 이 학생 센터가 내 입시 센터 범위 안 */
export function admInfoOk(app: App, s: Student): boolean {
  if (!can(app, "admission", "editor")) return false;
  const ids = accessOf(app, "admission")?.center_ids;
  return !ids || (s.center_id != null && ids.includes(s.center_id));
}

export function foreignRegCard(app: App, s: Student, regs: ForeignReg[], o: { busy: boolean; setBusy: (b: boolean) => void; reload: () => void }): TemplateResult {
  // 입시 영역이 열린 작업공간에서만(학생 등록 창의 입시 등록 칸과 같은 조건 — bulkadd.ts admWs, #220 검수 6)
  if (!admOpen(app)) {
    return html`<div class="card stu-card" aria-label=${KO} data-testid="stu-foreign-reg"><div class="ch"><h3>${KO}</h3></div>
      <div class="cb"><span class="note">입시 메뉴가 아직 열리지 않아 입시 등록을 할 수 없습니다.</span></div></div>`;
  }
  const admin = can(app, "students", "admin"), canReg = admRegOk(app, s.center_id), note = admRegNote(admin, canReg), archived = s.status === "archived";
  const flip = async (g: ForeignReg) => {
    if (o.busy) return;
    const to = g.status === "active" ? "done" : "active";
    if (to === "done" && !await ask("입시 끝내기", endAsk(g.school_year), "끝내기")) return;
    o.setBusy(true);
    try {
      const r = await api<{ links_closed?: number }>("studentTrackSave", { student_id: s.id, school_year: g.school_year, status: to, ver: g.ver });
      toast(to === "active" ? `입시 ${g.school_year}학년도 관리 대상으로 두었습니다.` : `입시 ${g.school_year}학년도 관리를 끝냈습니다.${linksNote(r.links_closed)}`, "ok");
    } catch (e) { toast(errMsg(e), "bad"); }
    o.setBusy(false);
    o.reload(); // 실패해도(다른 사람이 먼저 바꿈 409 등) 다시 읽어 다음 누름이 새 값으로(#220 검수 3)
  };
  const active = regs.some((g) => g.status === "active");
  return html`<div class="card stu-card" aria-label=${KO} data-testid="stu-foreign-reg"><div class="ch"><h3>${KO}</h3></div>
    <div class="cb">
      ${regs.length ? regs.map((g) => html`<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:2px 0">
          <b>입시 ${g.school_year}학년도</b><span class=${g.status === "active" ? "chip info" : "chip"}>${g.status === "active" ? "관리 중" : "끝냄"}</span>
          <span class="note">${nw(ymd(g.updated_at))} · ${personName(g.updated_by, g.updated_by_name, app.me.user)}</span>
          ${admin && !(archived && g.status !== "active") ? html`<button class="btn sm" ?disabled=${o.busy} @click=${() => void flip(g)}>${g.status === "active" ? "끝냄" : "다시 관리"}</button>
            ${qtip(g.status === "active" ? "끝내면 입시 목록에서 빠집니다. 입시 목록 조건 줄의 '끝낸 학생도 보기'로 다시 봅니다(삭제하지 않음)." : "다시 관리하면 입시 목록에 다시 나옵니다.")}` : nothing}</div>`)
        : html`<span class="note">${KO}에 등록되지 않았습니다.</span>`}
      ${canReg && archived ? html`<div class="note" style="margin-top:6px">${ARCHIVED_NOTE}</div>`
        : canReg
        ? html`<div style="margin-top:6px"><button class="btn sm" ?disabled=${o.busy} @click=${() => regDialog(app, s, regs, o.reload)}>${active ? "다른 학년도 입시 등록" : "입시 등록"}</button></div>`
        : nothing}
      ${note ? html`<div class="note" style="margin-top:6px">${note}</div>` : nothing}
    </div></div>`;
}

const KEYS = sendKeys(); // 새 입시 등록의 화면 열쇠(shared/core/resend.ts)
/** [입시 등록] 창: 입시 학년도(학생 학년으로 처음 값) + 입시 칸(권한이 있을 때) */
function regDialog(app: App, s: Student, regs: ForeignReg[], reload: () => void): void {
  const taken = new Set(regs.map((g) => String(g.school_year)));
  let first = admYearOf(s.entry_year);
  while (taken.has(first)) first = String(Number(first) + 1);
  const f = { year: first, tgt: "", tch: "", cls: "", ref: false, busy: false, err: "" };
  const info = admInfoOk(app, s), keys = lostKeys(KEYS);
  let admSent = false; // 답만 잃은 앞 보내기에 입시 칸이 있었으면, 비워서 다시 보내도 비운 값을 보냄
  const dirty = () => !!(f.tgt.trim() || f.tch.trim() || f.cls || f.ref);
  // 저장 중 창을 닫아도 저장은 끝까지 간다 — 그 뒤 실패는 닫힌 창 대신 알림으로(#220 검수 1). 성공 알림은 늘 뜸
  let alive = true;
  const failed = (msg: string, redraw: () => void) => { f.err = msg; f.busy = false; if (alive) redraw(); else toast(`입시 ${f.year}학년도 등록 — ${msg}`, "bad"); reload(); };
  openDialog("입시 등록", (close, redraw, cancel) => {
    const go = async (e?: Event) => {
      e?.preventDefault();
      if (f.busy) return;
      if (taken.has(f.year)) { f.err = `이미 입시 ${f.year}학년도에 등록되어 있습니다. 다른 학년도를 고르세요.`; redraw(); return; }
      f.busy = true; f.err = ""; redraw();
      const adm = info && (dirty() || admSent) ? { target_school: f.tgt.trim(), teacher_name: f.tch.trim(), class_group: f.cls, is_reference: f.ref } : undefined, pay = [s.id, f.year, adm];
      try {
        const r = await api<{ results: { result: string; sci?: boolean; message?: string }[] }>("studentBulkSave",
          { rows: [{ key: "0", existing_id: s.id, name: s.name, ...(adm ? { adm } : {}), ...keys.of(pay) }], sci: true, school_year: Number(f.year), adm_work: "manage" });
        const one = r.results[0];
        // 줄 실패(다른 사람이 먼저 등록한 뒤 입시 칸을 보냄 · 보관한 학생 등)도 다시 읽어 카드가 서버 값으로(#220 검수 2)
        if (one?.result === "failed") { failed(one.message ?? "등록하지 못했습니다.", redraw); return; }
        if (one?.result === "existing" && !one.sci) { failed(`이미 입시 ${f.year}학년도에 등록되어 있습니다.`, redraw); return; }
        keys.done(pay);
        toast(`입시 ${f.year}학년도 ${KO}에 등록했습니다.`, "ok");
        f.busy = false;
        close();
        reload();
      } catch (err) { keys.lost(pay, refused(err)); if (adm && !refused(err)) admSent = true; failed(errMsg(err), redraw); }
    };
    const txt = (k: "tgt" | "tch") => (e: Event) => { f[k] = (e.target as HTMLInputElement).value; };
    return html`<form class="db" style="display:grid;grid-template-columns:minmax(0,1fr);align-content:start;gap:var(--sp-3)" @submit=${go}>
        ${f.err ? html`<div role="alert" style="color:var(--bad);font-size:var(--fs-s)">${f.err}</div>` : nothing}
        <label class="fld"><span>입시 학년도</span>${admYearSel({ value: f.year, label: `${KO} 학년도`, have: [...taken], disabled: f.busy, bad: !!f.err && f.err.startsWith("이미 입시"), onChange: (v) => { f.year = v; f.err = ""; redraw(); } })}</label>
        <p class="note" style="margin:0">처음 값은 학생 학년으로(중3 = 다음 학년도 입시). 끝내도 삭제하지 않고 '끝냄'으로 남습니다.</p>
        ${info ? html`<div role="group" aria-label="지원학교 · 담당" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:6px var(--sp-3)">
            <b style="grid-column:1/-1">지원학교 · 담당 <small class="note">비워도 됩니다(나중에 지원·합격 표의 [고치기]에서 고침)</small></b>
            <label class="fld"><span>지원학교</span><input aria-label="지원학교" data-max="60" ?readonly=${f.busy} .value=${live(f.tgt)} @input=${txt("tgt")}></label>
            <label class="fld"><span>담당 선생님</span><input aria-label="담당 선생님" data-max="40" ?readonly=${f.busy} .value=${live(f.tch)} @input=${txt("tch")}></label>
            <label class="fld"><span>학급</span><select class="sel" aria-label="학급" ?disabled=${f.busy} @change=${(e: Event) => { f.cls = (e.target as HTMLSelectElement).value; }}>
              <option value="" .selected=${live(!f.cls)}>미정</option>${FO_CLASSES.map((c) => html`<option value=${c} .selected=${live(f.cls === c)}>${c}</option>`)}</select></label>
            <label style="display:flex;gap:6px;align-items:center;grid-column:1/-1"><input type="checkbox" aria-label="참고용 학생" ?disabled=${f.busy} .checked=${live(f.ref)}
              @change=${refPick(true, (on) => { f.ref = on; })}>참고용 학생(목록 맨 뒤, 링크·문자 없음)</label></div>`
          : html`<span class="note">지원학교 · 담당 선생님 · 학급은 지원·합격 표의 [고치기]에서 넣습니다(입시 입력 권한).</span>`}
      </form>
      <div class="df"><button class="btn" ?disabled=${f.busy} @click=${cancel}>취소</button>
        <button class="btn pri" ?disabled=${f.busy} @click=${() => void go()}>${f.busy ? "등록 중…" : "입시 등록"}</button></div>`;
  }, {
    size: "s", dirty, onClose: () => { alive = false; },
    leave: (how) => (f.busy ? { msg: `입시 등록을 저장하는 중입니다. ${how === "close" ? "닫아도" : "옮겨도"} 저장은 끝까지 됩니다.`, go: how === "close" ? "닫기" : "옮기기", stay: "기다리기" } : null),
  });
}
