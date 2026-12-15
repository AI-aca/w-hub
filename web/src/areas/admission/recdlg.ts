// [생기부 보기] 큰 창(목록 위, bigview.ts): 그 학생이 올린 생기부 원본 PDF 를 창 안에 바로 보인다. 올린 원본이 없으면 '원본 없음'.
//   파일 = 학생 한 명 자료(admStudent)의 올린 생기부 가운데 가장 최근 것(원본 파일이 남아 있는 것). 주소는 서버가 10분짜리로 만든다(열람 기록은 서버가 남김 — report.ts openOriginal 과 같은 길).
//   여러 번 올린 학생의 다른 파일은 학생 한 명 › 생기부 진단 탭의 '올린 생기부' 표에서 연다.
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { errMsg } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { D, label, openStudent, TERM_UP } from "./state";

const RV = { fid: 0, url: "", err: "", seq: 0 };

async function loadUrl(app: App, fid: number): Promise<void> {
  const my = ++RV.seq;
  Object.assign(RV, { fid, url: "", err: "" });
  try { const r = await api<{ url: string }>("admRecordUrl", { record_file_id: fid }); if (my === RV.seq) RV.url = r.url; } catch (e) { if (my === RV.seq) RV.err = errMsg(e); }
  app.redraw();
}

export function recordDialog(app: App, sid: string, editHref: string): { title: string | TemplateResult; actions?: TemplateResult; body: TemplateResult } {
  openStudent(app, sid);
  const s = D.id === sid ? D.data : null;
  const retry = html`<button class="btn pri" @click=${() => { RV.fid = 0; if (D.err) { D.id = ""; openStudent(app, sid); } app.redraw(); }}>다시 시도</button>`;
  if (D.id === sid && D.err) return { title: "생기부 보기", body: html`<div class="card"><div class="empty" role="alert">${D.err}<div style="margin-top:12px">${retry}</div></div></div>` };
  if (!s) return { title: "생기부 보기", body: html`<div class="loading" role="status" aria-live="polite">생기부 불러오는 중…</div>` };
  const f = s.files.filter((x) => x.has_file).sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at))[0];
  const title = html`${label(s.student)} 생기부${f ? html` <span class="chip">${TERM_UP[f.stage]}</span>` : nothing}`;
  const actions = html`<a class="btn sm" href=${editHref}>고치러 가기</a>`;
  if (!f) return { title, actions, body: html`<div class="card"><div class="empty">원본 없음 — 이 학생은 올린 생기부 원본 파일이 없습니다.</div></div>` };
  if (RV.fid !== f.id) void loadUrl(app, f.id);
  if (RV.err) return { title, actions, body: html`<div class="card"><div class="empty" role="alert">${RV.err}<div style="margin-top:12px">${retry}</div></div></div>` };
  if (!RV.url) return { title, actions, body: html`<div class="loading" role="status" aria-live="polite">원본 여는 중…</div>` };
  return { title, actions: html`<a class="btn sm" href=${RV.url} target="_blank" rel="noopener">새 창으로 열기</a>${actions}`,
    // 우리 저장소의 원본 PDF 를 창 안에 바로 보인다(브라우저 PDF 보기). 보지 못하는 기기는 [새 창으로 열기]
    body: html`<object class="bv-frame" type="application/pdf" aria-label=${`${label(s.student)} 생기부 원본`} data=${RV.url}>
      <div class="empty">이 기기에서는 창 안에 PDF 를 보일 수 없습니다. <a href=${RV.url} target="_blank" rel="noopener">새 창으로 열기</a></div></object>` };
}
