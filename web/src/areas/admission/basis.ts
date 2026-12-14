// 입시 › 학생 한 명 › [채점 근거] 탭 = 옛 과학고 채점 결과 보기(52번 결정 P-3, 6-10). 읽기만.
//   원본(과학고 사이트): 생활기록부 칸의 '점수근거' 창 — 위 요약(이름·학교·지원학교·점수·평가일시) · AI 종합 평가 리포트 · 30개 세부 항목별 채점 주요 근거.
//   새로 진단한 결과는 [생기부 진단] 탭의 진단지 3종으로 본다(진단 화면을 둘로 만들지 않음). 이 탭은 옛 과학고 채점(engine 'sci') 결과만.
//   역할별 거르기는 서버가 한다: 관리 = 점수/배점·설명·소계, 그 밖 = 제목과 근거 문장만(원본 '교사' 보기).
//   주소: #/<작업공간>/admission/<학생 id>/basis[/<결과 번호>]
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { go, href } from "../../shared/core/route";
import { errMsg, ymdhm } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { head } from "../../shell/layout";
import { D, L, label, sch } from "./state";
import { openStudent, studentTabs } from "./student";
import { md } from "./essayside";
import "./iq.css";

interface Card { title: string; quote: unknown[]; max?: number; score?: number; desc?: string }
interface BasisResp {
  list: { id: number; total: number | null; missing_terms: boolean; created_at: string }[]; admin?: boolean;
  basis: { id: number; total: number | null; missing_terms: boolean; created_at: string; report: string; cards: Card[] } | null;
}
// key = 지금 보는(불러오는) 학생|진단 열쇠. 바뀌면 앞 요청을 기다리지 않고 바로 부르고, 늦게 온 앞 응답은 버린다(검수 Es150 — 예전에는 표시 하나로 앞 요청이 끝날 때까지 막힘)
const B = { key: "", data: null as BasisResp | null, err: "" };

async function loadBasis(app: App, sid: string, id: number): Promise<void> {
  const key = `${sid}|${id}`;
  Object.assign(B, { key, data: null, err: "" }); // 앞 학생 자료를 새 학생 이름 아래 보이지 않게
  try { const d = await api<BasisResp>("admSciBasis", { student_id: sid, diagnosis_id: id || undefined }); if (B.key === key) { B.data = d; B.err = ""; } } catch (e) { if (B.key === key) { B.data = null; B.err = errMsg(e); } }
  app.redraw();
}

export function basisMain(app: App, sid: string, id: number): TemplateResult {
  openStudent(app, sid);
  if (B.key !== `${sid}|${id}`) void loadBasis(app, sid, id);
  const s = D.data?.student.id === sid ? D.data.student : null;
  const top = head({ crumb: html`입시 › <a href=${href(app.ws, "admission")}>학생 현황</a>`, title: s ? label(s) : "채점 근거", // 제목 = 학생 이름(탭 이름은 탭 줄이 보임, 미리 훑기 ⑤)
    chips: s?.school_name ? html`<span class="chip">${sch(s.school_name)}</span>` : undefined,
    tabs: studentTabs(app, sid), tab: "basis" });
  // 실패·시간 넘김: 오류 글 + [다시 시도](열쇠를 비우면 다시 그릴 때 다시 부름)
  if (B.err) return html`${top}<div class="content"><div class="card"><div class="empty" role="alert">${B.err}
    <div style="margin-top:12px"><button class="btn pri" @click=${() => { B.key = ""; B.err = ""; app.redraw(); }}>다시 시도</button></div></div></div></div>`;
  const d = B.data;
  if (!d || B.key !== `${sid}|${id}`) return html`${top}<div class="loading" role="status" aria-live="polite">${s ? `${label(s)} · ` : ""}채점 근거 불러오는 중…</div>`;
  if (!d.basis) return html`${top}<div class="content"><div class="card"><div class="empty">이 학생은 옛 과학고 채점 결과가 없습니다. 새로 한 진단은 [생기부 진단] 탭의 진단지로 봅니다.</div></div></div>`;
  const b = d.basis, target = L.data?.rows.find((r) => r.student_id === sid && r.track_status === "active")?.target_school ?? "";
  return html`${top}<div class="content">
    <p class="note" style="margin:0 0 8px">옛 과학고 사이트에서 채점한 결과입니다(읽기만). 새로 한 진단은 [생기부 진단] 탭의 진단지로 봅니다.</p>
    ${d.list.length > 1 ? html`<div class="ps-top"><span>채점 결과</span><select class="sel" style="width:auto" aria-label="채점 결과 고르기" .value=${String(b.id)}
      @change=${(e: Event) => go(app.ws, "admission", sid, "basis", (e.target as HTMLSelectElement).value)}>
      ${d.list.map((x) => html`<option value=${String(x.id)} ?selected=${x.id === b.id}>${ymdhm(x.created_at)} · ${x.total ?? "-"}점${x.missing_terms ? " 🚨" : ""}</option>`)}</select></div>` : nothing}
    <div class="card" style="margin-bottom:12px" aria-label="채점 요약"><div class="cb" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
      <div style="flex:1;min-width:220px"><h3 style="margin:0 0 4px;font-size:14px">${s ? label(s) : ""} 학생 (${s ? sch(s.school_name) || "학교 미입력" : ""} / 지원: ${target || "미정"})</h3>
        <span class="note">평가일시: ${ymdhm(b.created_at)}</span></div>
      <div style="text-align:right"><b style="font-size:22px;color:var(--accent)">${b.total ?? 0}점${b.missing_terms ? " 🚨" : ""}</b>
        ${b.missing_terms ? html`<div class="note">🚨 성적이 빠진 학기를 만점으로 본 점수입니다</div>` : nothing}</div>
    </div></div>
    <div class="card" style="margin-bottom:12px" aria-label="AI 종합 평가 리포트"><div class="ch"><h3>AI 종합 평가 리포트</h3></div>
      <div class="cb bs-rep">${b.report.trim() ? b.report.split(/^\s*-{3,}\s*$/m).map((part, i) => html`${i ? html`<hr>` : nothing}${md(part)}`) : html`<span class="note">분석 리포트가 존재하지 않습니다.</span>`}</div></div>
    <div class="card" aria-label="30개 세부 항목별 채점 주요 근거"><div class="ch"><h3>30개 세부 항목별 채점 주요 근거</h3></div>
      <div class="cb">${b.cards.length ? html`<div class="bs-grid">${b.cards.map((c) => card(c, !!d.admin))}</div>` : html`<div class="empty">근거 자료를 읽지 못했습니다.</div>`}</div></div>
  </div>`;
}

/** 원본 renderScoreBasisCards 와 같은 짜임: '학기]'·'학년]' 줄은 ▶ 머리줄, 그 밑이 비면 '- 기재 내용 없음 -' */
function card(c: Card, admin: boolean): TemplateResult {
  const qs = Array.isArray(c.quote) ? c.quote.map((q) => String(q)) : [];
  const head = (q: string) => q.includes("학기]") || q.includes("학년]");
  return html`<div class="bs-card"><h4>${c.title}<span class="sp"></span>${admin ? html`<span class="chip info">${c.score} / ${c.max} 점</span>` : nothing}</h4>
    ${admin && c.desc ? html`<div class="bs-desc">${c.desc}</div>` : nothing}
    ${qs.length ? html`<ul>${qs.map((q, i) => (head(q) ? html`<li style="list-style:none;margin:8px 0 0 -18px;font-weight:700">▶ ${q}</li>
        ${i + 1 >= qs.length || head(qs[i + 1]) ? html`<li class="note" style="list-style:none;margin-left:-4px">- 기재 내용 없음 -</li>` : nothing}` : html`<li>${q}</li>`))}</ul>`
      : html`<span class="note">- 기재 내용 없음 -</span>`}</div>`;
}
