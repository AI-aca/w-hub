// [생기부 보기] 큰 창(목록 위, bigview.ts): 그 학생이 올린 생기부 원본 PDF 를 창 안에 바로 보인다. 올린 원본이 없으면 '원본 없음'.
//   파일 = 학생 한 명 자료(admStudent)의 올린 생기부 가운데 가장 최근 것(원본 파일이 남아 있는 것). 주소는 서버가 10분짜리로 만든다(열람 기록은 서버가 남김 — report.ts openOriginal 과 같은 길).
//   [내려받기]는 누를 때 주소를 새로 받고, 받는 이름은 옛 외고 사이트처럼 '[생기부] 이름(학교).pdf'(서버 admRecordUrl download).
//   여러 번 올린 학생의 다른 파일은 학생 한 명 › 생기부 진단 탭의 '올린 생기부' 표에서 연다.
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { errMsg } from "../../shared/ui/ui";
import { pdfView } from "../../shared/ui/pdf_view";
import type { App } from "../../shell/app";
import { fixLink } from "./bigview";
import { down } from "./exorig";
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
  const retry = html`<button class="btn" @click=${() => { RV.fid = 0; if (D.err) { D.id = ""; openStudent(app, sid); } app.redraw(); }}>다시 시도</button>`;
  if (D.id === sid && D.err) return { title: "생기부 보기", body: html`<div class="card"><div class="empty" role="alert">${D.err}<div style="margin-top:12px">${retry}</div></div></div>` };
  if (!s) return { title: "생기부 보기", body: html`<div class="loading" role="status" aria-live="polite">생기부 불러오는 중…</div>` };
  const f = s.files.filter((x) => x.has_file).sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at))[0];
  const title = html`${label(s.student)} 생기부${f ? html` <span class="chip">${TERM_UP[f.stage]}</span>` : nothing}`;
  const actions = fixLink(app, editHref);
  if (!f) return { title, actions, body: html`<div class="card"><div class="empty">원본 없음 — 이 학생은 올린 생기부 원본 파일이 없습니다.</div></div>` };
  if (RV.fid !== f.id) void loadUrl(app, f.id);
  if (RV.err) return { title, actions, body: html`<div class="card"><div class="empty" role="alert">${RV.err}<div style="margin-top:12px">${retry}</div></div></div>` };
  if (!RV.url) return { title, actions, body: html`<div class="loading" role="status" aria-live="polite">원본 여는 중…</div>` };
  return { title, actions: html`<button class="btn sm" data-act="record-down" @click=${() => void down(async () => (await api<{ url: string }>("admRecordUrl", { record_file_id: f.id, download: true })).url)}>내려받기</button><a class="btn sm" href=${RV.url} target="_blank" rel="noopener">새 창으로 열기</a>${actions}`,
    // 원본 PDF 를 창 안에 그린다(shared/ui/pdf_view — 브라우저 PDF 보기 설정·저장소 응답 머리와 상관없이). 그리지 못하면 까닭 + [새 창으로 열기]
    body: pdfView(RV.url, `${label(s.student)} 생기부 원본`) };
}
