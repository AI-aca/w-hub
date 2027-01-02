// 온라인 진단 › 시험지 복사 창(대조서 S-17 — 원본 COPY EXAM 의 새 이름·구분·학년·시간 + '문항 복사'·'학생 기록 복사').
//   구분(A/B)은 만든 뒤 바꿀 수 없어(S-16) 다른 구분이 필요하면 여기서 고른다. 학생 기록 복사는 관리 권한만 보인다.
// 서버: bankPaperCopy(다시 보내기 열쇠 — 같은 칸으로 두 번 눌러도 한 번만 만든다. 답을 못 받은 뒤 이름·구분·학년·시간을 고쳐 보내면 앞서 만든 복사본을 고친다).
import { html, nothing } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../../shared/core/api";
import { lostKeys, sendKeys } from "../../../shared/core/resend";
import { onlyHere } from "../../../shared/core/route";
import { busyFlag, errMsg, openDialog, savingLeave, toast } from "../../../shared/ui/ui";
import { refused } from "../../../shared/ui/save_state";
import type { App } from "../../../shell/app";
import { can } from "../../../shell/app";
import { loadPapers, NO_TIME, type Paper, pickPaper, setPapers } from "./state";

const KEYS = sendKeys();

export function copyDialog(app: App, p: Paper, onDone: () => void = () => {}): void {
  const admin = can(app, "bank", "admin") && can(app, "scores_diag", "admin"); // 학생 기록 복사 = 문제은행 관리 + 성적·온라인 진단 관리(서버 bankPaperCopy 와 같음)
  const f = { name: `${p.name} (복사본)`.slice(0, 80), classification: p.classification, target_grade: p.target_grade, time_limit_min: String(p.time_limit_min), questions: true, records: false };
  const sv = busyFlag(), keys = lostKeys(KEYS);
  let err = "";
  openDialog("시험지 복사", (close, redraw) => {
    const go = async () => {
      err = f.time_limit_min.trim() ? "" : NO_TIME;
      if (err) { redraw(); return; }
      const body = { values: { name: f.name.trim(), classification: f.classification, target_grade: f.target_grade.trim(), time_limit_min: Number(f.time_limit_min) }, questions: f.questions, records: f.records };
      const k = ["copy", p.id, p.ver, body], here = onlyHere(true);
      try {
        const r = await sv.run(redraw, async () => api<{ id: number; rows: Paper[]; records?: number }>("bankPaperCopy", { id: p.id, ...keys.of(k), ...body }));
        if (!r) return;
        keys.done(k);
        setPapers(r.rows);
        toast(`복사본을 만들었습니다.${f.records ? ` 응시 기록 ${r.records ?? 0}건도 복사했습니다.` : ""}`, "ok");
        here(() => pickPaper(app, r.id)); // 기다리는 사이 다른 화면 · 다른 시험지로 갔으면 고른 시험지를 바꾸지 않는다(치던 점수가 사라졌다 — 걷기 01-02)
        close();
        onDone();
      } catch (e) { err = errMsg(e); keys.lost(k, refused(e)); if (e instanceof ApiError && e.sent) void loadPapers(app); redraw(); } // 앞서 만든 복사본이 있어 막혔으면 창 뒤 목록도 새로
    };
    return html`<div class="db"><div class="form" data-testid="diag-copy">
      <label class="fld full"><span>새 시험지 이름</span><input data-testid="diag-copy-name" data-max="80" .value=${live(f.name)}
        @input=${(e: Event) => { f.name = (e.target as HTMLInputElement).value; redraw(); }}></label>
      <label class="fld"><span>구분</span><select class="sel" data-testid="diag-copy-class" .value=${live(f.classification)} @change=${(e: Event) => { f.classification = (e.target as HTMLSelectElement).value; }}>
        <option value="A" ?selected=${f.classification === "A"}>A</option><option value="B" ?selected=${f.classification === "B"}>B</option></select></label>
      <label class="fld"><span>대상 학년</span><input data-max="20" placeholder="예: 중2" .value=${live(f.target_grade)}
        @input=${(e: Event) => { f.target_grade = (e.target as HTMLInputElement).value; }}></label>
      <label class="fld"><span>제한 시간(분)</span><input type="number" min="0" max="600" inputmode="numeric" .value=${live(f.time_limit_min)}
        @input=${(e: Event) => { f.time_limit_min = (e.target as HTMLInputElement).value; }}></label>
      <div class="fld full"><label class="chk"><input type="checkbox" data-testid="diag-copy-q" .checked=${live(f.questions)} @change=${(e: Event) => { f.questions = (e.target as HTMLInputElement).checked; redraw(); }}>
        <span>문항·묶음 복사 (문항 ${p.q_count}개 · 묶음 ${p.bundle_count}개, 그림·소리 파일 포함)</span></label></div>
      ${admin ? html`<div class="fld full"><label class="chk"><input type="checkbox" data-testid="diag-copy-r" .checked=${live(f.records)} @change=${(e: Event) => { f.records = (e.target as HTMLInputElement).checked; redraw(); }}>
        <span>학생 기록 복사 (응시·점수·코멘트 — 입장 코드는 복사하지 않음)</span></label></div>` : nothing}
      ${f.records && !f.questions ? html`<div class="fld full note">문항을 복사하지 않으면 복사한 응시의 문항 내용(정답·지문)은 새 시험지에서 보이지 않고 점수만 남습니다.</div>` : nothing}
      ${err ? html`<div class="fld full diag-err" role="alert">${err}</div>` : nothing}
    </div></div><div class="df"><div class="sp"></div><button class="btn" @click=${close}>취소</button>
      <button class="btn pri" data-testid="diag-copy-go" ?disabled=${sv.busy || !f.name.trim()} @click=${() => void go()}>복사본 만들기</button></div>`;
  }, { leave: savingLeave(() => sv.busy), lock: () => sv.busy });
}
