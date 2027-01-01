// 입시 › 학생 한 명 › [점수 근거] 탭 = 진단 결과를 옛 과학고 '점수 근거' 모양으로 보기(52번 결정 P-3, 6-10, 항목 116 고칠 것 2). 읽기만.
//   원본(과학고 사이트): 생활기록부 칸의 '점수근거' 창 — 위 요약(이름·학교·지원학교·점수·평가일시) · AI 종합 평가 리포트 · 30개 세부 항목별 채점 주요 근거.
//   대상 = 옛 과학고 채점 결과 + 새 진단·옮겨 온 옛 생기부분석 결과(가장 최근이 기본, 위에서 고름 — 진단 이력 줄의 [점수 근거]로도 엶).
//   새 진단은 AI 를 다시 부르지 않고 저장된 항목 점수·근거·조언으로 채운다. 옛 과학고 화면에 있었는데 채울 수 없는 칸은 한 줄씩 알린다(서버 missing).
//   진단 결과표(학부모용 · 선생님용)는 [생기부 진단] 탭에 그대로 있다.
//   점수 · 배점은 입시 관리 권한만 본다(원장님 12-29 "옛 사이트처럼 · 옛 생기부분석 학생 쪽도 마찬가지로"). 그 밖의 선생님도 모든 진단을 열되 종합 평가 글과 항목 제목 · 찾은 내용만(점수 · 배점 · 탐색 범위 · 설명은 서버가 보내지 않음).
//   없앤 관리자용 결과표에만 있던 것(항목마다 남은 학기에 더 얻을 수 있는 점수 · 사례 부족 분류)도 여기 있다.
//   주소: #/<작업공간>/admission/<학생 id>/basis[/<결과 번호>]
import { numText as nt } from "../../shared/core/numtext";
import { html, nothing, type TemplateResult } from "lit-html";
import { NO_BASIS, ptText } from "../../shared/core/adm_pt";
import { api } from "../../shared/core/api";
import { admGo } from "../../shared/core/route";
import { errMsg, ymdhm } from "../../shared/ui/ui";
import { type App, centersOf } from "../../shell/app";
import { head } from "../../shell/layout";
import { D, L, label, noTermText, sch, type Stage, TERM_UP } from "./state";
import { openStudent, studentTabs } from "./student";
import { workCtl, workSave } from "./work";
import { md } from "./essayside";
import "./iq.css";
import { admCrumb } from "./crumb";
import { admSchoolText } from "../../shared/ui/adm_school";
import { noPicText } from "./nopic";
import { dgHead, dgStu } from "./dgframe";
import { cameBack, newSeen } from "../../shell/fresh";
import { askNote } from "./owner";

interface Card { title: string; range?: string; quote: unknown[]; /** 점수 · 배점은 입시 관리 권한에만 옴 */ max?: number; score?: number; desc?: string; remaining?: number }
interface BasisResp {
  /** 학생 연락처 — [연락처] 표를 볼 수 있는 권한에만 옴(없으면 머리에 적지 않음) */ student_phone?: string;
  list: { id: number; engine: string; stage: Stage; total: number | null; missing_terms: boolean; no_terms?: string[]; created_at: string }[];
  basis: { id: number; engine: string; stage: Stage; total: number | null; missing_terms: boolean; no_terms?: string[]; owner_ask?: boolean; created_at: string; report: string; cards: Card[]; missing: string[]; recomputed: boolean; shortage?: string[]; /** 점수도 근거도 빈 옮겨 온 기록 — 카드 대신 한 줄 */ none?: boolean } | null;
}
/** 결과 고르기 한 줄의 이름: 날짜 · 반영 학기 · 점수 · 어디서 채점 */
const optLabel = (x: BasisResp["list"][number]) => `${ymdhm(x.created_at)} · ${x.engine === "sci" ? "옮겨 온 채점 결과" : TERM_UP[x.stage] ?? x.stage} · ${ptText(x.total)}${x.missing_terms ? " · 성적 없는 학기 있음(만점으로 침)" : ""}`;
/** 옮겨 온 결과(항목 점수 없음): 30개 항목 점수만 저장된 근거로 다시 계산한다. 큰 점수는 진단 때 저장한 총점 그대로(서버 recordBasis — total 은 저장 값, 다시 계산 합은 카드 합).
 *  그래서 '다시 계산함' 표시는 큰 점수가 아니라 30개 항목 카드에 둔다(총괄 msg_8cab8b56987b). 칩에 올려도, 손가락 화면을 위해 한 줄로도 */
const RECOMP = "항목별 점수가 저장돼 있지 않아 저장된 근거로 다시 계산한 항목 점수입니다(위 큰 점수는 진단 때 저장한 총점).";
// key = 지금 보는(불러오는) 학생|진단 열쇠. 바뀌면 앞 요청을 기다리지 않고 바로 부르고, 늦게 온 앞 응답은 버린다(검수 Es150 — 예전에는 표시 하나로 앞 요청이 끝날 때까지 막힘)
export const newBasis = () => ({ key: "", data: null as BasisResp | null, err: "", seen: newSeen() });
export type BasisState = ReturnType<typeof newBasis>;
/** 점수 근거 화면(본문) 상태. 학생 화면 위 큰 겹침(stubig.ts)은 자기 상태를 따로 넘긴다 — 같은 상태를 두 열쇠로 번갈아 읽어 끝없이 부르지 않게(#204 검수 3) */
const BASE = newBasis();

async function loadBasis(app: App, sid: string, id: number, st: BasisState): Promise<void> {
  const key = `${sid}|${id}`;
  Object.assign(st, { key, data: st.key === key ? st.data : null, err: "" }); // 앞 학생 자료를 새 학생 이름 아래 보이지 않게
  try { const d = await api<BasisResp>("admSciBasis", { student_id: sid, diagnosis_id: id || undefined }); if (st.key === key) { st.data = d; st.err = ""; } } catch (e) { if (st.key === key) { st.data = null; st.err = errMsg(e); } }
  app.redraw();
}

export function basisMain(app: App, sid: string, id: number): TemplateResult {
  openStudent(app, sid);
  if (cameBack(BASE.seen) || BASE.key !== `${sid}|${id}`) void loadBasis(app, sid, id, BASE);
  const s = D.data?.student.id === sid ? D.data.student : null;
  const top = head({ crumb: admCrumb(app), title: s ? label(s) : "점수 근거", // 제목 = 학생 이름(탭 이름은 탭 줄이 보임, 미리 훑기 ⑤)
    chips: html`${s?.school_name ? html`<span class="chip">${sch(s.school_name)}</span>` : nothing}${workCtl(app, sid, "basis")}`,
    tabs: studentTabs(app, sid), tab: "basis", save: workSave() });
  return html`${top}${basisBody(app, sid, id, (v) => admGo(app.ws, sid, "basis", v))}`;
}

/** 점수 근거 본문(머리 없이) — 학생 한 명 화면과 목록 위 큰 창(진단 결과표 창의 '점수 근거' 탭)이 같이 쓴다. pick = 다른 채점 결과를 고를 때.
 *  paper = 진단 결과표 큰 창의 탭: 위 요약만 결과표 탭과 같은 종이 꼴 머리(dgframe.ts dgHead·dgStu), 그 아래 카드는 그대로(총괄 msg_5cc91d41c578 1) */
export function basisBody(app: App, sid: string, id: number, pick: (id: string) => void, wrap = true, B: BasisState = BASE, paper = false): TemplateResult {
  const box = (t: TemplateResult) => (wrap ? html`<div class="content">${t}</div>` : t); // wrap = false: 학생 화면 생기부 탭 안(그 화면의 본문 칸 안에 넣음)
  openStudent(app, sid);
  if (cameBack(B.seen) || B.key !== `${sid}|${id}`) void loadBasis(app, sid, id, B);
  const s = D.data?.student.id === sid ? D.data.student : null;
  // 실패·시간 넘김: 오류 글 + [다시 시도](열쇠를 비우면 다시 그릴 때 다시 부름)
  if (B.err) return box(html`<div class="card"><div class="empty" role="alert">${B.err}
    <div style="margin-top:12px"><button class="btn" @click=${() => { B.key = ""; B.err = ""; app.redraw(); }}>다시 시도</button></div></div></div>`);
  const d = B.data;
  if (!d || B.key !== `${sid}|${id}`) return html`<div class="loading" role="status" aria-live="polite">${s ? `${label(s)} · ` : ""}점수 근거 불러오는 중…</div>`;
  if (!d.basis) return box(html`<div class="card"><div class="empty">아직 진단 결과가 없습니다. [생기부 진단] 탭에서 생기부를 올리고 진단하면 여기에 30개 항목 근거가 나옵니다.</div></div>`);
  // 머리 '지원:' = 과학고 지원학교 + 영재학교(영재학교만 지원해도 '영재 ○○', 항목 116 — 원본은 과학고 칸 하나뿐이었음)
  const row = L.data?.rows.find((r) => r.student_id === sid && r.track_status === "active");
  const b = d.basis, target = admSchoolText(row?.target_school, row?.gifted_school);
  const old = b.engine === "sci";
  const sel = d.list.length > 1 ? html`<span class="note">채점 결과</span><select class="sel" style="width:auto" aria-label="채점 결과 고르기" .value=${String(b.id)}
        @change=${(e: Event) => pick((e.target as HTMLSelectElement).value)}>
        ${d.list.map((x) => html`<option value=${String(x.id)} ?selected=${x.id === b.id}>${optLabel(x)}</option>`)}</select>` : nothing;
  // 옛 화면 머리의 '연락처:' 줄. 화면에만(종이 · 저장한 PDF 는 학부모께 갈 수 있어 빼 둔다)
  const tel = d.student_phone === undefined ? nothing : html`<span class="note noprint" data-act="basis-tel">연락처: ${d.student_phone || "없음"}</span>`;
  const cn = paper ? centersOf(app).find((c) => c.id === s?.center_id)?.name ?? "" : "";
  const sum = paper ? html`<section class="dg-page" aria-label="진단 요약">${dgHead(app, "점수 근거", s?.center_id ?? null, cn)}
      <div class="bs-sum">${dgStu(s ? label(s) : "", [[s ? sch(s.school_name) || "학교 미입력" : ""], ...(cn ? [[cn] as [string]] : []), [`지원: ${target || "미정"}`],
        [`평가일시 ${ymdhm(b.created_at)}`], [old ? "옮겨 온 채점 결과" : `반영 학기 ${TERM_UP[b.stage] ?? b.stage}`, true]])}
        <div class="bs-tot"><b>${ptText(b.total)}</b>${b.missing_terms ? html` <span class="chip warn">성적 없는 학기 있음(만점으로 침)</span>` : nothing}
          ${b.missing_terms ? html`<div class="note">${b.no_terms?.length ? `${b.no_terms.join(" · ")} 성적을 만점으로 본 점수입니다` : "성적이 빠진 학기를 만점으로 본 점수입니다"}</div>` : nothing}
          ${b.recomputed && b.total != null ? html`<div class="note">진단 때 저장한 총점</div>` : nothing}</div></div>
      ${tel === nothing ? nothing : html`<div>${tel}</div>`}
      ${sel === nothing ? nothing : html`<div class="bs-pick">${sel}</div>`}</section>` : nothing;
  return box(html`<div class=${paper ? "bs-paper" : ""}>
    ${b.owner_ask ? askNote() : nothing}
    ${b.no_terms?.length ? html`<div class="callout al-in" role="note" aria-label="성적 누락 안내">${noTermText(b.no_terms)}</div>` : nothing}
    ${b.missing.length ? html`<div class="callout al-in" role="status">${b.missing.join(" ")}</div>` : nothing}
    ${paper ? sum : html`<div class="card" style="margin-bottom:12px" aria-label="진단 요약"><div class="ch">
      <h3 style="margin:0;font-size:var(--fs-l)">${s ? sch(s.school_name) || "학교 미입력" : ""} · 지원: ${target || "미정"}</h3><div class="sp"></div>
      ${sel}</div>
      <div class="cb" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
      <div style="flex:1;min-width:220px">${tel === nothing ? nothing : html`<div>${tel}</div>`}<span class="note">평가일시: ${ymdhm(b.created_at)}</span> <span class="chip">${old ? "옮겨 온 채점 결과" : `반영 학기 ${TERM_UP[b.stage] ?? b.stage}`}</span></div>
      <div style="text-align:right"><b style="font-size:var(--fs-xxl);color:var(--p-me)">${ptText(b.total)}</b>${b.missing_terms ? html` <span class="chip warn">성적 없는 학기 있음(만점으로 침)</span>` : nothing}
        ${b.missing_terms ? html`<div class="note">${b.no_terms?.length ? `${b.no_terms.join(" · ")} 성적을 만점으로 본 점수입니다` : "성적이 빠진 학기를 만점으로 본 점수입니다"}</div>` : nothing}
        ${b.recomputed && b.total != null ? html`<div class="note">진단 때 저장한 총점</div>` : nothing}</div>
    </div></div>`}
    <div class="card" style="margin-bottom:12px" aria-label="종합 평가"><div class="ch"><h3>${old ? "종합 평가" : "종합 평가(영역 점수·총평)"}</h3></div>
      <div class="cb bs-rep">${b.report.trim() ? noPicText(b.report).split(/^\s*-{3,}\s*$/m).map((part, i) => html`${i ? html`<hr>` : nothing}${md(part)}`) : html`<span class="note">종합 평가가 없습니다.</span>`}
        ${b.shortage?.length ? html`<p class="note" aria-label="사례 부족 분류" style="margin:var(--sp-2) 0 0"><b>사례 부족 분류:</b> ${b.shortage.join(" · ")} — 합격생 문장을 더 모으면 채워집니다.</p>` : nothing}</div></div>
    <div class="card" aria-label="30개 세부 항목별 채점 주요 근거"><div class="ch"><h3>30개 세부 항목별 채점 주요 근거</h3>${b.recomputed ? html`<span class="chip info" title=${RECOMP}>다시 계산함</span>` : nothing}</div>
      <div class="cb">${b.recomputed ? html`<p class="note" style="margin:0 0 var(--sp-2)">${RECOMP}</p>` : nothing}${b.cards.length ? AREAS.map(([name, from, to]) => html`<h4 class="bs-area">${name}</h4><div class="bs-grid">${b.cards.slice(from, to).map((c) => card(c))}</div>`) : html`<div class="empty">${b.none ? NO_BASIS : "근거 자료를 읽지 못했습니다."}</div>`}</div></div>
  </div>`);
}

/** 30개 항목의 영역 나눔(결과표의 산정 근거 쪽에만 있던 머리를 옮김, 원장님 12-29) */
const AREAS: [string, number, number][] = [["영역 1 · 학업역량", 0, 12], ["영역 2 · 진로적합성", 12, 18], ["영역 3 · 인성", 18, 30]];

/** 원본 renderScoreBasisCards 와 같은 짜임: '학기]'·'학년]' 줄은 굵은 머리줄(원본 ▶ 는 그림 글자라 뺌, 항목 170), 그 밑이 비면 '- 기재 내용 없음 -' */
function card(c: Card): TemplateResult {
  const qs = Array.isArray(c.quote) ? c.quote.map((q) => String(q)) : [];
  const head = (q: string) => q.includes("학기]") || q.includes("학년]");
  return html`<div class="bs-card"><h4>${c.title}<span class="sp"></span>${c.remaining ? html`<span class="note bs-rem">남은 학기 최대 +${nt(c.remaining)}점</span>` : nothing}${c.score == null || c.max == null ? nothing : html`<span class="chip info">${nt(c.score)} / ${nt(c.max)} 점</span>`}</h4>
    ${c.desc ? html`<div class="bs-desc">${c.desc}</div>` : nothing}
    ${c.range ? html`<div class="bs-range">탐색 범위: ${c.range}</div>` : nothing}
    ${qs.length ? html`<ul>${qs.map((q, i) => (head(q) ? html`<li style="list-style:none;margin:8px 0 0 -18px;font-weight:700">${q}</li>
        ${i + 1 >= qs.length || head(qs[i + 1]) ? html`<li class="note" style="list-style:none;margin-left:-4px">- 기재 내용 없음 -</li>` : nothing}` : html`<li>${q}</li>`))}</ul>`
      : html`<span class="note">- 기재 내용 없음 -</span>`}</div>`;
}
