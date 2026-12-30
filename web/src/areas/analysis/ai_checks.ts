// 시험지 사진·PDF 올려 분석(항목 150) — 검수 카드의 알림 줄·확정 전 확인 목록·쪽 그림 창(ai_view.ts 검수 · ai_hxview.ts 한글 변환 전용 검수가 같이 씀).
//   알림: AI 과목 확인 · 배점 합계 · 분석 빠짐/겹침/목록에 없음 · 원문 점검(전체 수 read_total — 화면에는 줄인 목록, '외 n건') · ③ 응답 점검(an_checks)
//   · 시험 정보 판정 까닭(1차 지필 → 중간 · 시·도 이름을 떼고 같은 학교 · 선생님 확인) · ③ 이 본 시험 범위(scope_units · 표지 글).
import { html, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { openDialog } from "../../shared/ui/dialog";
import { errMsg, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { AIS, type Run } from "./ai_state";
import { META_KO } from "./ai_meta";
import { curOf, unitOptions } from "../../shared/core/paper_calc";
import { codesOf } from "./state";
import { numHead, pageName, plainReason, plainTodo } from "./ai_words";

/** 확정 전 확인(서버 todo): 하나씩 확인했다고 눌러야 [확정 저장]이 켜진다(총괄 ㉰ · 독립 점검 Rvk98 꼭 고칠 것 5) */
export const todoOf = () => AIS.got?.checks?.todo ?? [];
export const todoLeft = () => todoOf().filter((t) => !AIS.acks.has(t.key)).length;
export function todoList(app: App): TemplateResult {
  const ts = todoOf();
  if (!ts.length) return html``;
  return html`<fieldset class="ai-todo" style="margin-top:12px" data-testid="ai-todo"><legend>확정 전에 확인할 것 ${ts.length - todoLeft()}/${ts.length}</legend>
    ${ts.map((t) => html`<label class="ck" style="display:block"><input type="checkbox" .checked=${live(AIS.acks.has(t.key))}
      @change=${(e: Event) => { if ((e.target as HTMLInputElement).checked) AIS.acks.add(t.key); else AIS.acks.delete(t.key); app.redraw(); }}> 확인함 — ${plainTodo(t.text)}</label>`)}</fieldset>`;
}
/** 앱 점검(서버 checksOf) · AI 의 과목 확인: 배점 합계와 배점 미확인 · 분석 빠짐/겹침/목록에 없음 · 원문 응답 점검 · 과목 불일치.
 *  warn = 빨간 줄(확정 전에 보아야 함) */
export function checkNotes(r: Run): { t: string; warn: boolean }[] {
  const c = AIS.got?.checks, out: { t: string; warn: boolean }[] = [];
  const sc = AIS.got?.ai?.subject_check ?? "";
  if (sc === "mismatch") out.push({ t: `AI 가 시험지 과목이 '${r.subject}' 와 다르다고 했습니다. 시험지가 맞는지 [쪽 그림 보기]로 확인해 주세요.`, warn: true });
  else if (sc === "unknown") out.push({ t: "AI 가 시험지 과목을 확인하지 못했습니다.", warn: false });
  if (!c) return out;
  const p = c.points;
  if (p.n) out.push({ t: `시험지 문항 ${p.n}개 · 배점 합계 ${Math.round(p.sum * 100) / 100}점${p.missing.length ? ` · 배점을 읽지 못한 문항 ${p.missing.length}개: ${p.missing.slice(0, 20).join(", ")}${p.missing.length > 20 ? " …" : ""}` : ""}`, warn: p.missing.length > 0 });
  const is = c.issues, list = (a: string[]) => `${a.slice(0, 20).join(", ")}${a.length > 20 ? " …" : ""}`;
  if (is?.missing.length) out.push({ t: `AI 분석에서 빠진 문항: ${list(is.missing)} — [+ 1문항]으로 넣거나 [분석 다시]를 눌러 주세요.`, warn: true });
  if (is?.dup.length) out.push({ t: `AI 분석에 두 번 들어간 문항: ${list(is.dup)} — 한 줄을 삭제하세요.`, warn: true });
  if (is?.extra.length) out.push({ t: `시험지 원문에 없는 문항 번호: ${list(is.extra)} — 번호를 확인해 주세요.`, warn: true });
  const rt = Math.max(c.read_total ?? 0, c.read.length);
  if (c.read.length) out.push({ t: `시험지 원문 점검: ${c.read.slice(0, 8).map((x) => `${pageName(x.page)}${x.number ? ` ${x.number}번` : ""} ${plainReason(x.reason)}`).join(" · ")}${rt > 8 ? ` 외 ${rt - 8}건` : ""}`, warn: false });
  const an = c.an_checks ?? [];
  if (an.length) out.push({ t: `AI 분석 결과 점검(고를 수 있는 값이 아닌 칸 등): ${an.slice(0, 8).map((x) => `${numHead(x.number)}${plainReason(x.reason)}`).join(" · ")}${an.length > 8 ? ` 외 ${an.length - 8}건` : ""}`, warn: true });
  if (c.tone?.length) out.push({ t: `'~입니다 · ~합니다'로 끝나지 않은 세부 내용: ${list(c.tone)} — 아래 표에서 고치거나 [분석 다시]를 눌러 주세요.`, warn: false });
  for (const [f, x] of Object.entries(r.meta_check?.fields ?? {})) {
    if (x.ok_by_teacher) out.push({ t: `${META_KO[f] ?? f}: 시험지의 '${x.text || x.sheet || ""}' 를 선생님이 같은 학교로 확인했습니다.`, warn: false });
    else if (x.note) out.push({ t: `${META_KO[f] ?? f}: ${x.note}${x.text ? ` (시험지 글: ${x.text})` : ""}`, warn: false });
  }
  if (c.scope_units?.length || c.cover_scope_text) out.push({ t: `AI 가 본 시험 범위: ${c.cover_scope_text ? `표지 '${c.cover_scope_text}'` : ""}${c.scope_units?.length ? `${c.cover_scope_text ? " · " : ""}단원 ${c.scope_units.join(", ")}` : ""}`, warn: false });
  return out;
}
/** 이 시험(과목·학교급·학년·학년도)에 AI 가 고를 단원이 없을 때의 알림(없으면 "").
 *  [내신 설정] 단원은 자유 글(한 줄에 하나)이라 '[중3] 단원명 (15개정)' 형식이 아니면 이 시험 목록에서 빠진다 — 조용히 빈 단원으로 넘기지 않게(실제 AI 시험 결함 4) */
export function unitGap(subject: string, level: string, grade: number, year: number): string {
  if (!level || !grade || !year) return "";
  const all = codesOf("unit", subject, level);
  if (unitOptions(all, level, grade, year, "").length) return "";
  const tag = `[${level}${grade}]`, cur = curOf(year, grade);
  return `${subject} ${tag} ${cur} 단원 목록이 비어 있어 AI 가 단원을 고르지 못합니다(단원 칸이 빈 채로 옵니다). ` +
    `[내신 설정]의 단원에 '${tag} 단원명 (${cur})' 형식으로 넣어 주세요.${all.length ? ` 지금 이 과목의 단원 ${all.length}개 중 이 학년·개정에 맞는 것이 없습니다.` : ""}`;
}
/** 스캔 PDF: AI 가 읽지 않은 쪽(그 쪽 문항이 통째로 빠졌을 수 있음) · 쪽 번호를 확인하지 못한 파일(그 파일 문항 그림은 한글 파일에 넣지 않음) */
export function gapNotes(): string[] {
  const gs = AIS.got?.pdf_gaps ?? [], many = new Set(gs.map((g) => g.file)).size > 1 || (AIS.got?.pages ?? []).some((p) => !p.page_key.startsWith("f1p"));
  return gs.map((g) => {
    const f = many ? `PDF ${g.file}번 파일: ` : "PDF: ";
    if (g.untrusted) return `${f}AI 가 쪽 번호를 바르게 적지 않아 어느 쪽인지 확인하지 못했습니다. 문항이 빠졌는지 [쪽 그림 보기]로 확인해 주세요(이 파일의 문항 그림은 한글 파일에 넣지 않습니다).`;
    return `${f}AI 가 ${g.missing.join(", ")}쪽을 읽지 않았습니다${g.pages ? `(전체 ${g.pages}쪽)` : ""}. 그 쪽 문항이 빠졌을 수 있으니 PDF 원본과 견주어 확인해 주세요.`;
  });
}
/** 쪽 그림 보기. 스캔 PDF 바로 분석의 쪽은 쪽 그림이 없어 서버가 PDF 원본 주소(pdf: true)를 준다 — 그림 대신 그 쪽을 여는 링크.
 *  링크 글의 쪽 번호는 실제로 여는 쪽(쪽 열쇠의 p 뒤 번호) — 받은 차례(seq)를 적으면 AI 가 쪽을 건너뛴 시험지에서 글과 여는 쪽이 어긋난다(둘러보기 Wk150) */
export async function pages(): Promise<void> {
  const ps = AIS.got?.pages ?? [], urls: Record<string, { url: string; pdf: boolean }> = {};
  const pdfPage = (key: string) => Number(key.match(/p(\d+)$/)?.[1] ?? 1);
  // 쪽 번호를 믿을 수 없는 PDF 파일(서버 pdf_gaps untrusted): 쪽 열쇠 번호는 받은 차례라 실제 쪽이 아닐 수 있음 — 쪽을 정하지 않고 PDF 처음부터 연다
  const loose = new Set((AIS.got?.pdf_gaps ?? []).filter((g) => g.untrusted).map((g) => g.file));
  const fileOf = (key: string) => Number(key.match(/^f(\d+)p/)?.[1] ?? 0);
  const shown = (p: { page_key: string; seq: number }) => {
    const u = urls[p.page_key];
    if (!u) return html`<span class="note">불러오는 중…</span>`;
    if (u.pdf && loose.has(fileOf(p.page_key))) return html`<a class="btn sm" href=${u.url} target="_blank" rel="noopener">PDF 원본 열기</a> <span class="note">AI 가 ${p.seq}번째로 읽은 쪽(실제 쪽 번호는 확인하지 못함)</span>`;
    return u.pdf ? html`<a class="btn sm" href=${`${u.url}#page=${pdfPage(p.page_key)}`} target="_blank" rel="noopener">PDF 원본에서 ${pdfPage(p.page_key)}쪽 열기</a>`
      : html`<img src=${u.url} alt=${`${p.seq}쪽 그림`}>`;
  };
  const h = openDialog("쪽 그림", () => html`<div class="db ai-pages">${ps.map((p) => html`<figure><figcaption class="note">${p.seq}쪽</figcaption>${shown(p)}</figure>`)}</div>`, { size: "l", leave: null });
  for (const p of ps) {
    try {
      const r = await api<{ url: string; pdf?: boolean }>("anaAiImage", { run_id: AIS.runId, page_key: p.page_key, which: "fixed" });
      urls[p.page_key] = { url: r.url, pdf: r.pdf === true };
    } catch (e) { toast(errMsg(e), "bad"); break; }
    h.redraw();
  }
}

