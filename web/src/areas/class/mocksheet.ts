// 수업 › 평가 › 실전특강 평가 성적표(EV, 옛 이름 '모의고사 성적표'): 평가 회차(차수 안의 1·2·3회…)별 과목 원점수·평균·상위 %·환산·석차. 참고사이트 '모의고사 성적표'.
// 와이즈만 모의고사와는 다른 시험이다(문서 61). 평균·상위 %(석차 ÷ 인원, 작을수록 잘함 — 참고사이트 백분위와 일부러 다름, 문서 61 1-5)·석차는 그 회차를 본 학생 모두 기준 — 반을 골라도 같음(원본 '3학년 전체'). 만점은 평가 설정에서 정한다(관리 권한).
// 열 = 그 회차에 점수가 있는 과목('정수'처럼 없는 회차가 있는 과목은 그 회차에서 빠짐, 서버 mockSheet).
// 주소: #/weiz/class/<학기>/mock/<회차>/<반 id>
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { EV } from "../../shared/core/class_words";
import { go, href } from "../../shared/core/route";
import { errMsg } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { head } from "../../shell/layout";
import { f1 } from "./evaltext";
import { classes, S } from "./state";
import { weeklyDirty } from "./weekly";

interface Row {
  student_id: string; name: string; class_id: number | null; class_name: string | null; v: Record<string, number | null>;
  ms: number | null; ss: number | null; tot: number | null; cm: number | null; cs: number | null; conv: number | null;
  pms: number | null; pss: number | null; pconv: number | null; rank: number | null;
  /** 이 학생의 수학·과학 만점(자기 반이 본 과목 중 학생이 본 과목 합)·총점 만점 */
  mx?: number | null; sx?: number | null; tx?: number | null;
  /** 안 본 과목 이름 — 있으면 '일부 과목'(본 과목만으로 합계·환산·등수, 문서 61 1-3-3). part: 수학·과학 갈래마다 빠진 과목이 있는지 */
  miss?: string[] | null; part?: { m: boolean; s: boolean } | null;
}
interface Resp {
  rounds: { round: number; date: string; label: string; has: boolean }[]; round: number; subjects: { id: number; name: string; category: string }[];
  max: Record<string, number | null>; convMax: { m: number; s: number }; mx: number | null; sx: number | null; cnt: number; rows: Row[];
  avg: { sub: Record<string, number | null>; ms: number | null; ss: number | null; tot: number | null; cm: number | null; cs: number | null; conv: number | null };
  /** 반마다 본 과목이 다른 회차(수학·과학 따로)와 반별 과목·만점 */
  mixed?: { m: boolean; s: boolean }; groups?: { class_name: string; subjects: string[]; mx: number | null; sx: number | null; hasM?: boolean; hasS?: boolean }[];
}
const M = { key: "", dirty: -1, data: null as Resp | null, err: "" };

async function load(app: App, key: string, round: number, cls: number | null): Promise<void> {
  M.key = key; M.dirty = weeklyDirty.n; M.data = null; M.err = "";
  try { const d = await api<Resp>("mockSheet", { term_id: S.termId, round: round || null, class_id: cls }); if (M.key === key) M.data = d; }
  catch (e) { if (M.key === key) M.err = errMsg(e); }
  app.redraw();
}

/** 환산 만점 글자: 정수면 정수(원본 120·80), 비율이 소수를 만들면 소수 한 자리 */
const mxs = (v: number | null | undefined) => (v != null && Number.isInteger(v) ? String(v) : f1(v));

export function mockSheetMain(app: App, rPart?: string, cPart?: string): TemplateResult {
  const round = Number(rPart) || 0, cls = Number(cPart) || null;
  const key = `${S.termId}:${round}:${cls ?? 0}`;
  if (M.key !== key || M.dirty !== weeklyDirty.n) void load(app, key, round, cls);
  const d = M.key === key ? M.data : null;
  const to = (r: number, c: number | null) => go(app.ws, "class", String(S.termId), "mock", String(r || 0), String(c ?? 0));
  return html`${head({ crumb: "수업 › 평가", title: `${EV} 성적표`,
    chips: d?.rounds.length ? html`<div class="seg" role="tablist" aria-label="회차">${d.rounds.map((x) => html`<button role="tab" class=${x.round === d.round ? "on" : ""}
      title=${x.has ? "" : "원점수 없음"} @click=${() => to(x.round, cls)}>${x.round}회${x.has ? "" : "·"}</button>`)}</div>` : undefined,
    actions: html`<div class="seg" role="tablist" aria-label="반"><button role="tab" class=${!cls ? "on" : ""} @click=${() => to(round, null)}>전체</button>
      ${classes().map((c) => html`<button role="tab" class=${c.id === cls ? "on" : ""} @click=${() => to(round, c.id)}>${c.name}</button>`)}</div>` })}
  <div class="content">${M.err ? html`<div class="card"><div class="empty">${M.err}</div></div>` : !d ? html`<div class="loading">계산 중…</div>` : body(app, d)}</div>`;
}

function body(app: App, d: Resp): TemplateResult {
  if (!d.round) return html`<div class="card"><div class="empty">이 학기에는 ${EV} 회차가 없습니다. 시간표 상세에서 회차를 열고 ‘${EV} 회차’에 표시하면 여기에 나옵니다.</div></div>`;
  const math = d.subjects.filter((s) => s.category === "수학"), sci = d.subjects.filter((s) => s.category === "과학");
  const mk = (id: number) => d.max[String(id)];
  const noMax = d.mx == null || d.sx == null;
  const sub = (x: { name: string; id: number }) => html`<th class="num">${x.name}</th>`;
  const date = d.rounds.find((x) => x.round === d.round)?.label ?? "";
  const mixM = !!d.mixed?.m, mixS = !!d.mixed?.s, mix = mixM || mixS;
  // 알림 한 줄의 반 하나: 과목과, 반마다 다른 갈래의 만점. 그 갈래 점수가 아직 없는 반은 '입력 전'(검수 L-1·L-2)
  const part = (on: boolean, name: string, v: number | null, has?: boolean) => on ? ` · ${name} ${!has ? "입력 전" : v == null ? "만점 없음" : `${v}점`}` : "";
  const gtext = (g: NonNullable<Resp["groups"]>[number]) => `${g.class_name} ${g.subjects.join("·")}${(part(mixM, "수학", g.mx, g.hasM) + part(mixS, "과학", g.sx, g.hasS)).replace(/^ · /, "(")}${mixM || mixS ? ")" : ""}`;
  const own = (v: number | null, mx: number | null | undefined, on: boolean, bold = true) => html`${bold ? html`<b>${v ?? "-"}</b>` : v ?? "-"}${on && v != null && mx != null ? html`<span class="note">/${mx}</span>` : nothing}`;
  // 안 본 과목이 있는 학생: 총점 옆 '일부 과목'과 표 위 한 줄(누가 무엇을 안 봤는지)
  const parts = d.rows.filter((r) => r.miss), few = parts.slice(0, 8).map((r) => `${r.name}(${r.miss!.join("·")} 안 봄)`).join(", ") + (parts.length > 8 ? ` 외 ${parts.length - 8}명` : "");
  const tag = (r: Row) => r.miss ? html` <span class="chip warn" title=${`안 본 과목: ${r.miss.join("·")} — 본 과목만으로 계산`}>일부 과목</span>` : nothing;
  return html`
  ${mix ? html`<div class="note" style="margin-bottom:8px"><span class="chip info">반마다 과목 다름</span> 반마다 본 과목이 달라요 — ${(d.groups ?? []).map(gtext).join(", ")}. 합계는 자기 반 과목으로 내고, 등수는 환산 총점(200점)으로 매깁니다.</div>` : nothing}
  ${parts.length ? html`<div class="note" style="margin-bottom:8px"><span class="chip warn">일부 과목</span> 안 본 과목이 있는 학생 ${parts.length}명 — ${few}. 본 과목만으로 합계·환산 총점을 내고 등수에 넣었어요.</div>` : nothing}
  ${noMax ? html`<div class="note" style="margin-bottom:8px"><span class="chip warn">만점 미정</span> 이 회차의 만점이 없는 과목이 있어 환산 점수를 못 냅니다. 평가 설정에서 회차·과목 만점을 정하세요.</div>` : nothing}
  <div class="card" style="overflow:auto"><div class="ch"><b>${d.round}회 · ${date}</b><span class="note">평균·상위 %는 그 칸 점수가 있는 학생끼리 · 석차는 이 회차를 본 학생 모두(반을 골라도 같음) 중 환산 총점(200점)이 있는 ${d.cnt}명 기준</span></div>
  <table class="t mk"><thead><tr><th>학생</th>${math.map(sub)}<th class="num">수학</th><th class="num">상위 %</th>${sci.map(sub)}<th class="num">과학</th><th class="num">상위 %</th>
    <th class="num">총점</th><th class="num">환산 수학</th><th class="num">환산 과학</th><th class="num">환산 총점</th><th class="num">상위 %</th><th class="num">석차</th></tr></thead>
  <tbody>
    <tr class="sub-h"><td>만점</td>${math.map((s) => html`<td class="num">${mk(s.id) ?? "-"}</td>`)}<td class="num">${mixM ? "반마다" : d.mx ?? "-"}</td><td></td>${sci.map((s) => html`<td class="num">${mk(s.id) ?? "-"}</td>`)}<td class="num">${mixS ? "반마다" : d.sx ?? "-"}</td><td></td>
      <td class="num">${mix ? "반마다" : d.mx != null && d.sx != null ? d.mx + d.sx : "-"}</td><td class="num">${mxs(d.convMax.m)}</td><td class="num">${mxs(d.convMax.s)}</td><td class="num">200</td><td></td><td></td></tr>
    <tr class="sub-h"><td>평균</td>${math.map((s) => html`<td class="num">${f1(d.avg.sub[String(s.id)])}</td>`)}<td class="num">${f1(d.avg.ms)}</td><td></td>${sci.map((s) => html`<td class="num">${f1(d.avg.sub[String(s.id)])}</td>`)}<td class="num">${f1(d.avg.ss)}</td><td></td>
      <td class="num">${f1(d.avg.tot)}</td><td class="num">${f1(d.avg.cm)}</td><td class="num">${f1(d.avg.cs)}</td><td class="num">${f1(d.avg.conv)}</td><td></td><td></td></tr>
    ${d.rows.length ? d.rows.map((r) => html`<tr><td style="white-space:nowrap"><b>${r.name}</b> <span class="note">${r.class_name ?? ""}</span></td>
      ${math.map((s) => html`<td class="num">${r.v[String(s.id)] ?? "-"}</td>`)}<td class="num">${own(r.ms, r.mx, mixM || !!r.part?.m)}</td><td class="num pc">${r.pms == null ? "-" : `${r.pms}%`}</td>
      ${sci.map((s) => html`<td class="num">${r.v[String(s.id)] ?? "-"}</td>`)}<td class="num">${own(r.ss, r.sx, mixS || !!r.part?.s)}</td><td class="num pc">${r.pss == null ? "-" : `${r.pss}%`}</td>
      <td class="num" style="white-space:nowrap">${own(r.tot, r.tx ?? (r.mx != null && r.sx != null ? r.mx + r.sx : null), mix || !!r.miss, false)}${tag(r)}</td><td class="num">${f1(r.cm)}</td><td class="num">${f1(r.cs)}</td><td class="num"><b style="color:var(--accent)">${f1(r.conv)}</b></td><td class="num pc">${r.pconv == null ? "-" : `${r.pconv}%`}</td><td class="num">${r.rank ?? "-"}</td></tr>`)
      : html`<tr><td colspan="19" class="empty">${d.round}회 ${EV} 원점수가 아직 없습니다. 성적 입력에서 그 회차를 골라 ‘${EV} 원점수’ 칸에 넣어 주세요.</td></tr>`}
  </tbody></table></div>
  <p class="note" style="margin-top:8px">상위 % = 석차 ÷ 그 칸 점수가 있는 학생 수 × 100 — 작을수록 잘한 것입니다(성적 › 모의고사와 같은 뜻, 상위 10% = 10명 중 1등). 수학·과학 합계는 그 학생의 반이 이 회차에 본 과목만 더합니다(어느 반도 안 본 과목은 열에서 빠지고, 반마다 과목이 다르면 위에 한 줄로 알림). 학생이 안 본 과목이 있으면 그 과목을 빼고 본 과목만으로 합계·환산 총점을 내며, 총점 옆에 ‘일부 과목’이 붙습니다. 수학이나 과학을 통째로 안 봤으면 환산 총점은 본 쪽의 만점 대비 점수를 200점에 맞춰 냅니다. 환산 = 수학 100환산 × 비율 + 과학 100환산 × 비율(기본 60 : 40 → 120 + 80 = 200점). 커트라인(합격 안전선)은 환산 총점 200점 기준으로 비교합니다.</p>
  <p class="note">와이즈만 모의고사 성적은 이 표가 아니라 <a href=${href(app.ws, "scores")}>성적 › 모의고사</a>에서 넣고 봅니다.</p>`;
}
