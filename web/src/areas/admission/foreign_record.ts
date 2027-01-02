// 입시 › 학생 한 명 › [생기부 진단] 탭(작업공간 B, 외고·국제고)의 '올린 생기부' 카드. 7단계 PR 7-D.
//   원본(옛 외고 사이트 bb17e28): 생활기록부 목록의 [생기부 보기](10분 서명 주소)·[업로드] · 관리자 [AI 채점](파싱 → evaluateStudentRecord) · 파싱 원문.
//   W-HUB: 올리기 = 입력 이상(작업공간 A 와 같은 흐름 upload.ts, 학기 고르기 없음) → 서버가 PDF 읽기까지.
//     표는 작업공간 A 와 같은 꼴(recfiles.ts): 파일 이름 = 원본 보기 글 링크(열람 이상, 10분 주소 새 창) · 읽은 글 '보기'·[진단] = 관리 · [관리] 창 = PDF 다시 읽기.
//     AI 자동 채점은 서버 작업 한 단계(admDiagStart → 진행은 jobCard): AI 가 뽑은 성적·출결로 서버가 160점을 계산해 채점 이력에 새 줄로 남긴다.
//     같은 파일을 다시 채점하면 AI 요금이 한 번 더 들어 확인 창을 거친다(서버도 redo 없이는 막음).
//   주 단추(.btn.pri)는 머리의 [채점 저장] 하나 — 여기 단추는 모두 보통 단추.
import { diagStarted } from "../../shared/core/rec_words";
import { html, nothing, type TemplateResult } from "lit-html";
import { api, ApiError } from "../../shared/core/api";
import { ask, errMsg, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { D, type FileRow, loadStudent } from "./state";
import { FO_REDO_ASK, jobCard, openUp, ownFile, uploadCard, watchJob } from "./upload";
import { jobBusy, startOnce } from "./recview";
import { filesTable } from "./recfiles";
import { hiddenCard, reread } from "./hiddencard";
import { aiWhy, blockOf } from "./ailock";

export function foRecordCard(app: App, sid: string): TemplateResult {
  const d = D.data;
  if (!d || d.student.id !== sid) return html`${nothing}`;
  if (d.job_id && D.job?.id !== d.job_id) watchJob(app, sid, d.job_id); // 끝나지 않은 작업(창을 닫아 쉬는 중 포함)은 이어서 보여 줌
  const editor = can(app, "admission", "editor"), busy = jobBusy();
  // 잠금 = 서버 판정(ready: PDF 읽기 · 자동 채점). 옛 서버는 ai 만(지금처럼) — ailock.ts
  const rd = d.ready, upOff = blockOf(rd && [rd.parse], d.ai), diagOff = blockOf(rd && [rd.diag], d.ai), why = blockOf(rd && [rd.parse, rd.diag], d.ai);
  return html`${D.job ? jobCard(app) : nothing}<div class="card" style="margin-bottom:12px" aria-label="올린 생기부"><div class="ch"><h3>올린 생기부</h3><div class="sp"></div>
      ${editor && !D.up.open && !busy ? html`<button class="btn sm" ?disabled=${!!upOff}
        @click=${() => { openUp(sid); app.redraw(); }}>${d.files.length ? "생기부 다시 올리기" : "생기부 올리기"}</button>` : nothing}</div>
    <div class="cb">
      ${aiWhy(app, why, "AI 키가 아직 없어 올리기·진단을 할 수 없습니다. 원장님이 서버 설정에 직접 넣으면 쓸 수 있습니다.")}
      ${D.up.open ? uploadCard(app, sid) : nothing}
      <div style="margin-top:8px">${filesTable(app, d.files, { stage: false, name: d.student.name, school: d.student.school_name, own: (f) => void ownFile(app, f), diag: (f) => void aiScore(app, f), reparse: (f) => void reparse(app, f), diagOff: !!diagOff, upOff: !!upOff, reread: () => reread(app) })}</div>
    </div></div>${hiddenCard(app, sid, d.hidden)}`;
}

/** AI 자동 채점(관리): 이미 이 파일로 채점했으면 확인 뒤 redo */
function aiScore(app: App, f: FileRow): Promise<void> {
  const sid = D.id; // 누른 때의 학생 — 답을 기다리는 사이 다른 학생을 열 수 있다
  return startOnce(app, async () => {
    const redo = f.diagnosed > 0;
    if (redo && !await ask(...FO_REDO_ASK)) return;
    try {
      const r = await api<{ job_id: string; running?: boolean }>("admDiagStart", { record_file_id: f.id, diagnose: true, ...(redo ? { redo: true } : {}) });
      toast(r.running ? "이 파일은 이미 진단 중입니다. 진행 상황을 이어서 보여 드립니다." : diagStarted(true), "ok");
      watchJob(app, sid, r.job_id);
    } catch (e) {
      toast(errMsg(e), "bad");
      if (e instanceof ApiError && e.code === "already_diagnosed" && D.id) await loadStudent(app, D.id);
    }
  });
}

function reparse(app: App, f: FileRow): Promise<void> {
  const sid = D.id;
  return startOnce(app, async () => {
    try {
      const r = await api<{ job_id: string }>("admDiagStart", { record_file_id: f.id, diagnose: false });
      toast("PDF 읽기를 시작했습니다.", "ok");
      watchJob(app, sid, r.job_id);
    } catch (e) {
      toast(errMsg(e), "bad");
      if (e instanceof ApiError && e.code === "already_text" && D.id) await loadStudent(app, D.id); // 이미 읽은 파일이면 [다시 읽기]가 남지 않게
    }
  });
}
