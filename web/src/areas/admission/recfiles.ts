// 입시 › 학생 한 명 › 생기부 탭의 '올린 생기부' 표 — 작업공간 A(student.ts) · B(foreign_record.ts) 같은 꼴(항목 170 · 총괄 msg_6193d5f6fc2e).
//   칸마다 한 종류(목록 규칙과 같음): 파일 = 글 링크(원본 보기 — 10분 주소 새 창) · 읽은 글 = 관리는 글 링크 '보기', 그 밖은 상태 글
//   · 진단 = 단추(못 하면 '-') · 파일 관리 = [관리] 단추 하나 → 작은 창에 [PDF 다시 읽기] · [이 파일 숨기기](A 만) · [완전히 삭제]와 못 할 때의 까닭.
//   긴 글이 드는 칸(파일 이름)만 data-wrap(왼쪽 · 꺾임), 나머지는 가운데 한 줄(표 기본 — 틀 frame.css).
import { html, nothing, type TemplateResult } from "lit-html";
import { dtcell, openDialog } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { type FileRow, STAGE_KO } from "./state";
import { jobBusy, openOriginal, showText } from "./recview";
import { OWNER_OK, ownerNote } from "./owner";
import { purgeRecord } from "./purge";
import "./tabs.css";

/** 작업공간 B: 읽은 글이 진단 최소(100자, 서버 FO_MIN_TEXT)보다 짧은 파일은 [진단]을 누를 수 없게 그 자리에 까닭(총괄 msg_7708709a43c2 2 · 서버 막이는 그대로).
 *  to = 다시 올리는 곳(학생 화면 [생기부 진단] 탭)의 주소 — 그 화면 안이면 없음(위 [생기부 다시 올리기] 단추) */
export const shortWhy = (to?: string): TemplateResult =>
  html`<span class="note" data-act="record-short">글자가 너무 짧아 진단할 수 없음 — ${to ? html`<a href=${to}>다시 올리기</a>` : "다시 올리기"}</span>`;

export interface FileOps {
  /** 반영 학기 칸(작업공간 A 만 — B 는 학기 없이 올림) */
  stage: boolean;
  diag: (f: FileRow) => void;
  reparse: (f: FileRow) => void;
  /** [이 학생 것이 맞음] — 이름 · 학교 확인이 필요한 파일(입력 이상) · name · school = 등록 이름 · 학교 */
  own: (f: FileRow) => void;
  name: string;
  school: string;
  /** 이 파일 숨기기(작업공간 A, 관리만 — B 는 숨기기가 없음) */
  hide?: (f: FileRow) => void;
  /** 완전히 삭제한 뒤 화면을 새로 받기 */
  reread: () => unknown;
  /** AI 잠금(서버 판정 ready — ailock.ts blockOf): 진단 · PDF 읽기 */
  diagOff: boolean;
  upOff: boolean;
}

const mb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);

export function filesTable(app: App, files: FileRow[], o: FileOps): TemplateResult {
  const admin = can(app, "admission", "admin"), editor = can(app, "admission", "editor"), busy = jobBusy();
  const cols = 5 + (o.stage ? 1 : 0) + (editor ? 1 : 0);
  return html`<div class="tbox rec-t"><table class="t many"><thead><tr><th>올린 날</th>${o.stage ? html`<th>반영 학기</th>` : nothing}<th>파일</th><th>올린 사람</th>
      <th>읽은 글</th><th>진단</th>${editor ? html`<th>파일 관리</th>` : nothing}</tr></thead><tbody>
    ${files.length ? files.map((f) => html`<tr>
      <td>${dtcell(f.uploaded_at)}</td>${o.stage ? html`<td><span class="chip">${STAGE_KO[f.stage]}</span></td>` : nothing}
      <td data-wrap>${f.has_file ? html`<button class="lnk" data-act="record-original" aria-label=${`${f.file_name} 원본 보기`} @click=${() => void openOriginal(f)}>${f.file_name}</button>`
        : html`${f.file_name} <span class="note">원본 PDF 없음</span>`}${f.file_size ? html` <span class="note">${mb(f.file_size)}</span>` : nothing}${ownerNote(f, o.name, o.school)}</td>
      <td>${f.by_name || html`<span class="note">이름 없음</span>`}</td>
      <td>${!f.has_text ? html`<span class="chip warn">안 됨</span>`
        : admin ? html`<button class="lnk" data-act="record-text" aria-label=${`${f.file_name} 읽은 글 보기`} @click=${() => void showText(f)}>보기</button>` : "마침"}</td>
      <td>${f.check === "ask" ? (editor ? html`<button class="btn sm" data-act="record-own" ?disabled=${busy} @click=${() => o.own(f)}>${OWNER_OK}</button>` : html`<span class="note">확인 전</span>`)
        : admin && f.has_text && f.short_text ? shortWhy() : admin && f.has_text ? html`<button class="btn sm" data-act="record-diag" ?disabled=${busy || o.diagOff} @click=${() => o.diag(f)}>${f.diagnosed ? "다시 진단" : "진단"}</button>`
        : html`<span class="note">-</span>`}</td>
      ${editor ? html`<td><button class="btn sm" data-act="record-file-manage" aria-label=${`${f.file_name} ${o.hide ? "숨기기 · 삭제" : "삭제"}`} @click=${() => manage(app, f, o)}>${o.hide ? "숨기기 · 삭제" : "삭제"}</button></td>` : nothing}
    </tr>`) : html`<tr><td colspan=${cols} class="empty">올린 생기부가 없습니다.</td></tr>`}
  </tbody></table></div>`;
}

/** [관리] 창: 드문 일을 모아 둔다. 못 하는 일은 단추를 끄고 까닭 한 줄 */
function manage(app: App, f: FileRow, o: FileOps): void {
  openDialog("파일 관리", (close) => {
    const admin = can(app, "admission", "admin"), busy = jobBusy();
    const rp = f.has_text ? "이미 읽은 PDF입니다." : !f.has_file ? "원본 PDF가 없어 다시 읽을 수 없습니다."
      : busy ? "진행 중인 작업이 끝난 뒤 할 수 있습니다." : o.upOff ? "지금은 PDF를 읽을 수 없습니다(화면 위 안내)." : "";
    const hd = !admin ? "관리 권한만 숨길 수 있습니다." : busy ? "진행 중인 작업이 끝난 뒤 숨길 수 있습니다." : "";
    const pg = !admin ? "관리 권한만 삭제할 수 있습니다." : busy ? "진행 중인 작업이 끝난 뒤 삭제할 수 있습니다." : "원본 PDF와 읽은 글을 삭제합니다. 되돌릴 수 없습니다.";
    const row = (btn: TemplateResult, why: string) => html`<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${btn}${why ? html`<span class="note">${why}</span>` : nothing}</div>`;
    return html`<div class="db" style="display:grid;gap:12px">
      <div class="note">${f.file_name}</div>
      ${row(html`<button class="btn" data-act="record-reparse" ?disabled=${!!rp} @click=${() => { close(); o.reparse(f); }}>PDF 다시 읽기</button>`, rp)}
      ${o.hide ? row(html`<button class="btn" data-act="record-hide" ?disabled=${!!hd} @click=${() => { close(); o.hide!(f); }}>이 파일 숨기기</button>`, hd) : nothing}
      ${row(html`<button class="btn bad" data-act="record-purge" ?disabled=${!admin || busy} @click=${() => { close(); purgeRecord(f, o.reread); }}>완전히 삭제</button>`, pg)}
    </div>`;
  }, { size: "s", leave: null });
}
