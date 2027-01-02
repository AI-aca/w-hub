// 입시 › 학생 한 명 — 고른 진단의 결과 요약(진단 결과표 1쪽의 값: 총점·남은 학기 최대·목표·구간·영역별·내신 관문). 6-3.
// 문구는 원본 진단 결과표(52번 4-2) 1쪽과 같게. 진단 결과표 2종(학부모용·선생님용)·30항목·조언·실행 계획은 진단 결과표 화면(report.ts, 6-4)에서.
import { html, nothing, type TemplateResult } from "lit-html";
import { ptText } from "../../shared/core/adm_pt";
import { numText as nt } from "../../shared/core/numtext";
import { pct0 } from "../../shared/core/round1";
import { ymdhm } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import type { App } from "../../shell/app";
import { D, diagGone, GATE_BLANK, GATE_CLS, GATE_HEAD, gateOf, loadDiag, noTermText, STAGE_KO } from "./state";
import { reportLinks } from "./student";
import { noPicText } from "./nopic";
import { askNote } from "./owner";

const AREA_KO = ["영역 1 · 학업역량", "영역 2 · 진로적합성", "영역 3 · 인성"];
/** 진단에 그 값이 없을 때(점수 칸이 빈 옛 자료) — '-' · '목표 -점' 대신 말로(총괄 msg_6534f48c2746 3) */
const NONE = html`<span class="note">기록 없음</span>`;

function bar(name: string, cur: number, max: number, best: number | null): TemplateResult {
  const p = max ? Math.max(0, Math.min(100, (cur / max) * 100)) : 0, add = best != null ? Math.max(0, best - cur) : 0;
  const pa = max ? Math.max(0, Math.min(100 - p, (add / max) * 100)) : 0;
  return html`<div style="margin:8px 0" aria-label=${name}>
    <div style="display:flex;gap:8px;align-items:baseline;flex-wrap:wrap"><b style="min-width:150px">${name}</b><span>${nt(cur)} / ${nt(max)}점</span>
      <span class="note">달성 ${Math.min(100, Math.max(0, pct0(cur, max)))}%${add ? ` · 남은 학기에 최대 +${nt(add)}점` : ""} · 만점까지 ${nt(Math.max(0, max - cur))}점</span></div>
    <div style="display:flex;height:10px;border-radius:6px;overflow:hidden;background:var(--neutral-soft);margin-top:4px">
      <i style="width:${p}%;background:var(--brand)"></i><i style="width:${pa}%;background:var(--info-soft)"></i></div></div>`;
}

export function summaryCard(app: App): TemplateResult {
  const at = D.diagData?.id === D.diag ? D.diagData.created_at : "";
  if (diagGone()) return html`<div class="card" aria-label="결과 요약"><div class="empty" role="alert" data-testid="diag-gone">보던 진단${at ? html`(${ymdhm(at)})` : nothing}이 삭제되었거나 숨겨졌습니다.${D.data?.diagnoses.length ? " 위 진단 기록에서 다시 골라 주세요." : ""}</div></div>`;
  if (D.diagErr) return failHere(D.diagErr, () => void loadDiag(app, D.diag));
  const d = D.diagData;
  if (!d || d.id !== D.diag) return html`<div class="card"><div class="loading">결과 요약 불러오는 중…</div></div>`;
  const s = d.scores, g = d.gate, gs = g ? gateOf(g) : "", cur = s.currentTotal ?? d.total ?? null, best = s.bestCaseTotal ?? null, target = s.targetScore ?? null;
  const ac = s.areaCurrent ?? [], am = s.areaMax ?? [];
  const old = d.engine === "sci", sum = ac.reduce((a, b) => a + b, 0); // 옮겨 온 채점 결과: 영역 점수 = [점수 근거]와 같은 계산(서버 sciAreas)
  const gap = target != null && cur != null ? Math.max(0, target - cur) : null;
  const box = (k: string, v: string | TemplateResult) => html`<div class="kpi"><div class="k">${k}</div><div class="v">${v}</div></div>`;
  return html`<div class="card" aria-label="결과 요약"><div class="ch"><h3>결과 요약</h3>
      <span class="note">${ymdhm(d.created_at)} · 반영 학기 ${STAGE_KO[d.stage as keyof typeof STAGE_KO] ?? d.stage_label}${old ? " · 옮겨 온 채점 결과" : ""}</span></div>
    <div class="cb">
      ${d.owner_ask ? askNote() : nothing}
      ${d.no_terms?.length ? html`<div class="callout al-in" role="note" aria-label="성적 누락 안내">${noTermText(d.no_terms)}</div>` : nothing}
      ${g && gs ? html`<h4 style="margin:0 0 6px">① 내신으로 지원할 수 있나 <span class="note">※ 내신 등급 산정에서 음악·미술·체육 등의 과목은 제외됩니다.</span></h4>
        <div class="callout" style="padding:10px 12px;border:1px solid var(--line);border-radius:10px;margin-bottom:14px">
          <span class=${GATE_CLS[gs]}>${GATE_HEAD[gs]}</span>
          <div style="margin-top:6px">${gs === "blank" ? GATE_BLANK : gs === "fail" ? "지금 내신으로는 지원이 어렵습니다. 남은 학기 성취도 관리가 가장 중요합니다." : g.message}</div>
          <div class="note" style="margin-top:4px">반영 과목 ${g.counted}개${gs === "blank" ? nothing : html` · B 이하 과목: ${g.belowA?.length ? g.belowA.join(", ") : "없음 (전 과목 A)"}`}</div></div>` : nothing}
      <h4 style="margin:0 0 6px">② 생기부 점수</h4>
      <div class="kpis" style="margin:6px 0 14px">
        ${box("현재 점수", cur == null ? ptText(cur) : `${nt(cur)} / 400점`)}
        ${box(`목표 ${target == null ? "점수" : `${nt(target)}점`}까지 (3-1학기 생기부 기준)`, gap == null ? NONE : gap > 0 ? `${nt(gap)}점 부족` : "달성")}
        ${box("남은 학기를 다 채우면", best == null ? NONE : `${nt(best)}점`)}
        ${box("다 채웠을 때 지원 구간", s.bestCaseBand ?? NONE)}
      </div>
      <h4 style="margin:0 0 6px">③ 영역별 현황</h4>
      ${ac.map((c, i) => bar(AREA_KO[i] ?? `영역 ${i + 1}`, c, am[i] ?? 0, null))}
      ${cur == null ? nothing : bar("전체 합계", cur, am.reduce((a, b) => a + b, 0) || 400, best)}
      ${!old ? nothing : !ac.length ? html`<p class="note" style="margin:6px 0 0" data-testid="area-note">저장된 채점 근거가 없어 영역별 점수를 나눌 수 없습니다.</p>`
        : cur != null && Math.abs(sum - cur) > 0.005 ? html`<p class="note" style="margin:6px 0 0" data-testid="area-note">영역별 점수의 합(${nt(sum)}점)이 전체 합계(${nt(cur)}점)와 ${nt(Math.abs(sum - cur))}점 다릅니다. 전체 합계는 채점할 때 저장한 점수이고, 영역별 점수는 저장된 근거로 다시 계산한 것입니다.</p>` : nothing}
      ${d.summary ? html`<h4 style="margin:14px 0 6px">총평</h4><p style="margin:0;white-space:pre-wrap">${noPicText(d.summary)}</p>` : nothing}
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:12px"><span class="note">${d.has_advice ? "" : "조언이 아직 없습니다. "}진단 결과표(30개 항목·실행 계획·인쇄·PDF):</span>
        ${D.id ? reportLinks(app, D.id, d) : nothing}</div>
    </div></div>`;
}
