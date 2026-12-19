// 입시 › 학생 한 명 › [생기부 진단] 탭(작업공간 B, 외고·국제고)의 '생기부 PDF' 카드. 7단계 PR 7-D.
//   원본(옛 외고 사이트 bb17e28): 생활기록부 목록의 [생기부 보기](10분 서명 주소)·[업로드] · 관리자 [AI 채점](파싱 → evaluateStudentRecord) · 파싱 원문.
//   W-HUB: 올리기 = 입력 이상(작업공간 A 와 같은 흐름 upload.ts, 학기 고르기 없음) → 서버가 글자로 바꾸기까지.
//     [원본 보기] = 열람 이상(10분 주소 새 창) · [바꾼 글자 보기]·[AI 자동 채점] = 관리(이름은 작업공간 A 와 같음, 품질 E2).
//     AI 자동 채점은 서버 작업 한 단계(admDiagStart → 진행은 jobCard): AI 가 뽑은 성적·출결로 서버가 160점을 계산해 채점 이력에 새 줄로 남긴다.
//     같은 파일을 다시 채점하면 AI 요금이 한 번 더 들어 확인 창을 거친다(서버도 redo 없이는 막음).
//   주 단추(.btn.pri)는 머리의 [채점 저장] 하나 — 여기 단추는 모두 보통 단추.
import { html, nothing, type TemplateResult } from "lit-html";
import { REC_ACT } from "../../shared/core/rec_words";
import { api, ApiError } from "../../shared/core/api";
import { ask, dtcell, errMsg, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { D, type FileRow, loadStudent } from "./state";
import { FO_REDO_ASK, jobCard, uploadCard, watchJob } from "./upload";
import { jobBusy, openOriginal, showText, startOnce } from "./recview";
import { aiWhy, blockOf } from "./ailock";

const mb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);

export function foRecordCard(app: App, sid: string): TemplateResult {
  const d = D.data;
  if (!d || d.student.id !== sid) return html`${nothing}`;
  if (d.job_id && D.job?.id !== d.job_id) watchJob(app, d.job_id); // 끝나지 않은 작업(창을 닫아 쉬는 중 포함)은 이어서 보여 줌
  const admin = can(app, "admission", "admin"), editor = can(app, "admission", "editor"), busy = jobBusy();
  // 잠금 = 서버 판정(ready: 글자로 바꾸기 · 자동 채점). 옛 서버는 ai 만(지금처럼) — ailock.ts
  const rd = d.ready, upOff = blockOf(rd && [rd.parse], d.ai), diagOff = blockOf(rd && [rd.diag], d.ai), why = blockOf(rd && [rd.parse, rd.diag], d.ai);
  return html`${D.job ? jobCard(app) : nothing}<div class="card" style="margin-bottom:12px" aria-label="생기부 PDF"><div class="ch"><h3>생기부 PDF</h3>
      <span class="note">원본은 비공개 저장소에 있고, 보기 주소는 10분 동안만 열립니다.</span><div class="sp"></div>
      ${editor && !D.up.open && !busy ? html`<button class="btn sm" ?disabled=${!!upOff}
        @click=${() => { D.up.open = true; app.redraw(); }}>${d.files.length ? REC_ACT.reup : REC_ACT.up}</button>` : nothing}</div>
    <div class="cb">
      ${aiWhy(app, why, "AI 키가 아직 없어 올리기·진단을 할 수 없습니다. 원장님이 서버 설정에 직접 넣으면 쓸 수 있습니다.")}
      ${D.up.open ? uploadCard(app, sid) : nothing}
      <div class="tbox" style="margin-top:8px"><table class="t"><thead><tr><th>올린 날</th><th>파일</th><th>올린 사람</th><th>글자로 바꾸기</th><th></th></tr></thead><tbody>
      ${d.files.length ? d.files.map((f) => html`<tr>
        <td>${dtcell(f.uploaded_at)}</td>
        <td data-wrap>${f.file_name}${f.file_size ? html` <span class="note">${mb(f.file_size)}</span>` : nothing}</td><td>${f.by_name || html`<span class="note">이름 없음</span>`}</td>
        <td>${f.has_text ? html`<span class="chip ok">마침</span>` : html`<span class="chip warn">안 됨</span>`}</td>
        <td style="text-align:right;white-space:nowrap">
          ${admin && f.has_text ? html`<button class="btn sm" ?disabled=${busy || !!diagOff} @click=${() => void aiScore(app, f)}>${f.diagnosed ? REC_ACT.rediag : REC_ACT.diag}</button>` : nothing}
          ${editor && !f.has_text && f.has_file ? html`<button class="btn sm" ?disabled=${busy || !!upOff} @click=${() => void reparse(app, f)}>글자로 다시 바꾸기</button>` : nothing}
          ${f.has_file ? html`<button class="lnk adm-lnk" @click=${() => openOriginal(f)}>원본 보기</button>` : html`<span class="note">원본 PDF 없음</span>`}
          ${admin && f.has_text ? html`<button class="lnk adm-lnk" @click=${() => showText(f)}>바꾼 글자 보기</button>` : nothing}
        </td></tr>`) : html`<tr><td colspan="5" class="empty">올린 생기부가 없습니다.</td></tr>`}
      </tbody></table></div>
    </div></div>`;
}

/** AI 자동 채점(관리): 이미 이 파일로 채점했으면 확인 뒤 redo */
function aiScore(app: App, f: FileRow): Promise<void> {
  return startOnce(app, async () => {
    const redo = f.diagnosed > 0;
    if (redo && !await ask(...FO_REDO_ASK)) return;
    try {
      const r = await api<{ job_id: string; running?: boolean }>("admDiagStart", { record_file_id: f.id, diagnose: true, ...(redo ? { redo: true } : {}) });
      toast(r.running ? "이 파일은 이미 진단 중입니다. 진행 상황을 이어서 보여 드립니다." : "진단을 시작했습니다. 1~3분 걸립니다.", "ok");
      watchJob(app, r.job_id);
    } catch (e) {
      toast(errMsg(e), "bad");
      if (e instanceof ApiError && e.code === "already_diagnosed" && D.id) await loadStudent(app, D.id);
    }
  });
}

function reparse(app: App, f: FileRow): Promise<void> {
  return startOnce(app, async () => {
    try {
      const r = await api<{ job_id: string }>("admDiagStart", { record_file_id: f.id, diagnose: false });
      toast("글자로 바꾸기를 시작했습니다.", "ok");
      watchJob(app, r.job_id);
    } catch (e) { toast(errMsg(e), "bad"); }
  });
}
