// 수업 › 평가 › 실전특강 평가 성적표(EV, 옛 이름 '모의고사 성적표'): 평가 회차(차수 안의 1·2·3회…)별 과목 원점수·평균·상위 %·환산·석차. 참고사이트 '모의고사 성적표'.
// 작업공간 A 모의고사와는 다른 시험이다(문서 61). 평균·상위 %(석차 ÷ 인원, 작을수록 잘함 — 참고사이트 백분위와 일부러 다름, 문서 61 1-5)·석차는 그 회차를 본 학생 모두 기준 — 반을 골라도 같음(원본 '3학년 전체'). 만점은 평가 설정에서 정한다(관리 권한).
// 열 = 그 회차에 점수가 있는 과목('정수'처럼 없는 회차가 있는 과목은 그 회차에서 빠짐, 서버 mockSheet).
// 주소: #/weiz/class/<학기>/mock/<회차>/<반 id>
import { html, nothing, type TemplateResult } from "lit-html";
import { stuHref } from "../../shared/core/sturoute";
import { api } from "../../shared/core/api";
import { EV } from "../../shared/core/class_words";
import { go, href } from "../../shared/core/route";
import { errMsg, mdw } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import type { App } from "../../shell/app";
import { can, wsName } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { f1 } from "./evaltext";
import { classes, mdText, S } from "./state";
import { classCond, classPicker, EVC } from "./cond";
import { type PaperMeta, paperSheet } from "../../shared/ui/paper";
import { openPaperOne, pagesOf } from "../../shared/ui/paper_one";
import { weeklyDirty } from "./week_state";

interface Row {
  student_id: string; name: string; class_id: number | null; class_name: string | null; v: Record<string, number | null>;
  ms: number | null; ss: number | null; tot: number | null; cm: number | null; cs: number | null; conv: number | null;
  pms: number | null; pss: number | null; pconv: number | null; rank: number | null;
  /** 이 학생의 수학·과학 만점(자기 반이 본 과목 중 학생이 본 과목 합)·총점 만점 */
  mx?: number | null; sx?: number | null; tx?: number | null;
  /** 안 본 과목 이름 — 있으면 '일부 과목'(본 과목만으로 합계·환산·등수, 문서 61 1-3-3). part: 수학·과학 갈래마다 빠진 과목이 있는지 */
  miss?: string[] | null; part?: { m: boolean; s: boolean } | null; miss_ids?: number[] | null;
  /** 결석이 아닌데 점수가 빈 과목('입력 전', 검수 M-1) — 있으면 합계·등수 없음 */
  wait?: string[] | null; wait_ids?: number[] | null;
}
interface Resp {
  rounds: { round: number; date: string; label: string; has: boolean }[]; round: number; subjects: { id: number; name: string; category: string }[];
  max: Record<string, number | null>; convMax: { m: number; s: number }; mx: number | null; sx: number | null; cnt: number; rows: Row[];
  avg: { sub: Record<string, number | null>; ms: number | null; ss: number | null; tot: number | null; cm: number | null; cs: number | null; conv: number | null };
  /** 반마다 본 과목이 다른 회차(수학·과학 따로)와 반별 과목·만점 */
  /** '입력 전' 학생(등수·인원에서 잠시 빠짐). row: 표에 줄이 있는지 */
  waiting?: { student_id: string; name: string; class_name: string | null; subjects: string[]; row: boolean }[];
  mixed?: { m: boolean; s: boolean }; groups?: { class_name: string; subjects: string[]; mx: number | null; sx: number | null; hasM?: boolean; hasS?: boolean }[];
}
/** open = 지금 그린 성적표를 공용 보기 창(종이·인쇄)으로 — body 가 그릴 때 채운다 */
const M = { key: "", dirty: -1, data: null as Resp | null, err: "", open: null as (() => void) | null };
/** 종이(A4 가로) 한 쪽에 넣는 학생 줄 수 — 머리·표 머리·만점·평균 줄과 꼬리를 빼고 남는 자리 */
export const SHEET_ROWS = 20;

async function load(app: App, key: string, round: number, cls: number | null): Promise<void> {
  M.key = key; M.dirty = weeklyDirty.n; M.data = null; M.err = "";
  try { const d = await api<Resp>("mockSheet", { term_id: S.termId, round: round || null, class_id: cls }); if (M.key === key) M.data = d; }
  catch (e) { if (M.key === key) M.err = errMsg(e); }
  app.redraw();
}

/** 환산 만점 글자: 정수면 정수(원본 120·80), 비율이 소수를 만들면 소수 한 자리 */
const mxs = (v: number | null | undefined) => (v != null && Number.isInteger(v) ? String(v) : f1(v));

export function mockSheetMain(app: App, rPart?: string, cPart?: string): TemplateResult {
  // 반 칸이 없는 주소(다른 화면에서 왼쪽 목록으로 옴)면 평가 화면들이 같이 쓰는 고른 반
  const round = Number(rPart) || 0, cls = (cPart === undefined ? EVC.cls : Number(cPart)) || null;
  EVC.cls = cls ?? 0;
  const key = `${S.termId}:${round}:${cls ?? 0}`;
  if (M.key !== key || M.dirty !== weeklyDirty.n) void load(app, key, round, cls);
  const d = M.key === key ? M.data : null;
  const to = (r: number, c: number | null) => go(app.ws, "class", String(S.termId), "mock", String(r || 0), String(c ?? 0));
  // 회차·반 = 무엇을 볼지 → 조건 줄(제목 줄에는 두지 않음, 미리 훑기 ⑥)
  const rounds = d?.rounds.length ? cf(html`<div class="seg" role="tablist" aria-label="회차">${d.rounds.map((x) => html`<button role="tab" class=${x.round === d.round ? "on" : ""}
      aria-selected=${x.round === d.round ? "true" : "false"} title=${x.has ? "" : "원점수 없음"} @click=${() => to(x.round, cls)}>${x.round}회차${x.has ? "" : "·"}</button>`)}</div>`) : nothing;
  const cname = cls ? classes().find((c) => c.id === cls)?.name ?? "" : "전체";
  M.open = null;
  const ready = !!d?.round && !M.err;
  return html`${head({ title: "실전특강 성적표", primary: html`<button class="btn pri" ?disabled=${!ready || !d?.rows.length} title="종이 모양으로 보고 인쇄(인쇄 창에서 PDF로 저장도 됨)" @click=${() => M.open?.()}>보기·인쇄</button>`, cond: classCond(app, { summary: [d?.round ? `${d.round}회차` : "", cname].filter(Boolean).join(" · "),
    body: html`${rounds}${classPicker(cls ?? 0, true, (c) => to(round, c || null))}` }) })}
  <div class="content">${M.err ? failHere(M.err, () => { M.key = ""; M.err = ""; app.redraw(); }) : !d ? html`<div class="loading">계산 중…</div>` : body(app, d, cname)}</div>`;
}

function body(app: App, d: Resp, cname: string): TemplateResult {
  if (!d.round) return html`<div class="card"><div class="empty">이 학기에는 ${EV} 회차가 없습니다. 시간표 › 날짜별 회차에서 회차를 열고 ‘${EV} 회차’에 표시하면 여기에 나옵니다.</div></div>`;
  const math = d.subjects.filter((s) => s.category === "수학"), sci = d.subjects.filter((s) => s.category === "과학");
  const mk = (id: number) => d.max[String(id)];
  const noMax = d.mx == null || d.sx == null;
  const sub = (x: { name: string; id: number }) => html`<th class="num">${x.name}</th>`;
  const rd = d.rounds.find((x) => x.round === d.round), date = rd ? mdw(rd.date) || mdText(rd.label) : "";
  const mixM = !!d.mixed?.m, mixS = !!d.mixed?.s, mix = mixM || mixS;
  // 알림 한 줄의 반 하나: 과목과, 반마다 다른 갈래의 만점. 그 갈래 점수가 아직 없는 반은 '입력 전'(검수 L-1·L-2)
  const part = (on: boolean, name: string, v: number | null, has?: boolean) => on ? ` · ${name} ${!has ? "입력 전" : v == null ? "만점 없음" : `${v}점`}` : "";
  const gtext = (g: NonNullable<Resp["groups"]>[number]) => `${g.class_name} ${g.subjects.join("·")}${(part(mixM, "수학", g.mx, g.hasM) + part(mixS, "과학", g.sx, g.hasS)).replace(/^ · /, "(")}${mixM || mixS ? ")" : ""}`;
  const own = (v: number | null, mx: number | null | undefined, on: boolean, bold = true) => html`${bold ? html`<b>${v ?? "-"}</b>` : v ?? "-"}${on && v != null && mx != null ? html`<span class="note">/${mx}</span>` : nothing}`;
  // 결석(출결 '결석')으로 안 본 과목이 있는 학생 = '일부 과목'(본 과목만으로 계산), 결석이 아닌데 점수가 빈 학생 = '입력 전'(채울 때까지 합계·등수 없음, 검수 M-1)
  const parts = d.rows.filter((r) => r.miss && !r.wait), waits = d.waiting ?? [];
  const few = (xs: string[]) => xs.slice(0, 8).join(", ") + (xs.length > 8 ? ` 외 ${xs.length - 8}명` : "");
  const tag = (r: Row) => r.wait ? html` <span class="mk-tag info" title=${`점수가 아직 없는 과목: ${r.wait.join("·")} — 채우면 합계·등수가 나옵니다`}>입력 전</span>`
    : r.miss ? html` <span class="mk-tag warn" title=${`결석한 과목: ${r.miss.join("·")} — 본 과목만으로 계산`}>일부 과목</span>` : nothing;
  // 과목 칸: 점수 · 결석이면 '안 봄' · 결석이 아닌 빈칸은 '입력 전'
  const cell = (r: Row, id: number) => {
    const v = r.v[String(id)];
    if (v != null) return v;
    if (r.miss_ids?.includes(id)) return html`<span class="note">안 봄</span>`;
    if (r.wait_ids?.includes(id)) return html`<span class="note" style="color:var(--info)">입력 전</span>`;
    return "-";
  };
  // 수학이나 과학을 통째로 결석한 학생의 환산 총점 = 본 쪽 % × 2 — 환산 수학 + 환산 과학과 달라서 칸에 적는다(검수 L-1)
  const x2 = (r: Row) => r.conv != null && (r.cm == null) !== (r.cs == null)
    ? html` <span class="note" title=${`${r.cm == null ? "수학" : "과학"}을 안 봐서 ${r.cm == null ? "과학" : "수학"} 점수 비율(만점 대비 %) × 2로 200점에 맞췄습니다`}>${r.cm == null ? "과학" : "수학"}만 ×2</span>` : nothing;
  // 알림은 한 줄(칩 + 짧은 말), 자세한 설명은 눌러서 펼치기(검수 L-2)
  const has = mix || parts.length || waits.length || noMax;
  // 학생 이름 → 학생 요약 옆 창(학생 열람 권한이 있을 때만, 화면_기준 1-8)
  const toStudent = can(app, "students", "viewer");
  const who = (r: Row) => toStudent ? html`<a href=${stuHref(app.ws, "class", r.student_id)} data-sheet=${r.student_id} title="학생 요약 보기">${r.name}</a>` : r.name;
  // 표 하나(화면 = 모든 줄 · 이름은 학생 요약 옆 창, 종이 = 그 쪽 줄만 · 이름 글자만). 만점·평균 줄은 쪽마다 되풀이
  // 종이 글자: 칸 수(과목 수 + 고정 11칸)에 따라 종이 폭을 채우되 넘치지 않게 한 단계씩 줄인다(반마다 과목 수가 다름, 둘러보기 12-17 결정 5)
  const ncol = math.length + sci.length + 11, paperFs = ncol <= 14 ? "pf-l" : ncol <= 18 ? "pf-m" : "pf-s";
  const table = (rows: Row[], link: boolean) => html`<div class="tbox"><table class=${link ? "t mk" : `t mk ${paperFs}`}><thead><tr><th>학생</th>${math.map(sub)}<th class="num">수학</th><th class="num">상위 %</th>${sci.map(sub)}<th class="num">과학</th><th class="num">상위 %</th>
    <th class="num">총점</th><th class="num">환산 수학</th><th class="num">환산 과학</th><th class="num">환산 총점</th><th class="num">상위 %</th><th class="num">석차</th></tr></thead>
  <tbody>
    <tr class="sub-h"><td>만점</td>${math.map((s) => html`<td class="num">${mk(s.id) ?? "-"}</td>`)}<td class="num">${mixM ? "반마다" : d.mx ?? "-"}</td><td></td>${sci.map((s) => html`<td class="num">${mk(s.id) ?? "-"}</td>`)}<td class="num">${mixS ? "반마다" : d.sx ?? "-"}</td><td></td>
      <td class="num">${mix ? "반마다" : d.mx != null && d.sx != null ? d.mx + d.sx : "-"}</td><td class="num">${mxs(d.convMax.m)}</td><td class="num">${mxs(d.convMax.s)}</td><td class="num">200</td><td></td><td></td></tr>
    <tr class="sub-h"><td>평균</td>${math.map((s) => html`<td class="num">${f1(d.avg.sub[String(s.id)])}</td>`)}<td class="num">${f1(d.avg.ms)}</td><td></td>${sci.map((s) => html`<td class="num">${f1(d.avg.sub[String(s.id)])}</td>`)}<td class="num">${f1(d.avg.ss)}</td><td></td>
      <td class="num">${f1(d.avg.tot)}</td><td class="num">${f1(d.avg.cm)}</td><td class="num">${f1(d.avg.cs)}</td><td class="num">${f1(d.avg.conv)}</td><td></td><td></td></tr>
    ${rows.length ? rows.map((r) => html`<tr><td style="white-space:nowrap"><b>${link ? who(r) : r.name}</b> <span class="note">${r.class_name ?? ""}</span></td>
      ${math.map((s) => html`<td class="num">${cell(r, s.id)}</td>`)}<td class="num">${own(r.ms, r.mx, mixM || !!r.part?.m)}</td><td class="num pc">${r.pms == null ? "-" : `${r.pms}%`}</td>
      ${sci.map((s) => html`<td class="num">${cell(r, s.id)}</td>`)}<td class="num">${own(r.ss, r.sx, mixS || !!r.part?.s)}</td><td class="num pc">${r.pss == null ? "-" : `${r.pss}%`}</td>
      <td class="num" style="white-space:nowrap">${own(r.tot, r.tx ?? (r.mx != null && r.sx != null ? r.mx + r.sx : null), mix || !!r.miss, false)}${tag(r)}</td><td class="num">${f1(r.cm)}</td><td class="num">${f1(r.cs)}</td><td class="num" style="white-space:nowrap"><b style="color:var(--accent)">${f1(r.conv)}</b>${x2(r)}</td><td class="num pc">${r.pconv == null ? "-" : `${r.pconv}%`}</td><td class="num">${r.rank ?? "-"}</td></tr>`)
      : html`<tr><td colspan="19" class="empty">${d.round}회차 ${EV} 원점수가 아직 없습니다. 성적 입력에서 그 회차를 골라 ‘${EV} 원점수’ 칸에 넣어 주세요.</td></tr>`}
  </tbody></table></div>`;
  // 종이(공용 틀, A4 가로): 쪽마다 SHEET_ROWS 줄 + 표 머리·만점·평균, 마지막 쪽 아래 알림·석차 기준 한 줄
  const meta: PaperMeta = { ws: app.ws, org: wsName(app), title: `${EV} 성적표`, info: `${d.round}회차 · ${date} · ${cname} · 석차 기준 ${d.cnt}명` };
  const notes = [mix ? `반마다 본 과목이 다름 — ${(d.groups ?? []).map(gtext).join(", ")}` : "", parts.length ? `일부 과목(본 과목만으로 계산) ${parts.length}명` : "", waits.length ? `입력 전(등수에서 뺌) ${waits.length}명` : "", noMax ? "만점 미정(환산 못 냄)" : ""].filter(Boolean);
  const pages = () => { const ps = pagesOf(d.rows, SHEET_ROWS); return html`${ps.map((rs, i) => paperSheet(meta, html`${table(rs, false)}${i === ps.length - 1 ? html`<p class="note p-keep">상위 %는 작을수록 잘한 것 · 환산 총점 200점(수학 ${mxs(d.convMax.m)} + 과학 ${mxs(d.convMax.s)})${notes.length ? ` · 알림: ${notes.join(" · ")}` : ""}</p>` : ""}`, { page: i + 1, pages: ps.length, cls: "mk-paper", land: true }))}`; };
  M.open = () => openPaperOne({ title: `${EV} 성적표`, label: `${d.round}회차 · ${cname}`, pages, land: true });
  return html`
  ${has ? html`<details class="note" style="margin-bottom:8px"><summary style="cursor:pointer">
      <b>알림</b> ${[mix ? "반마다 과목 다름" : "", parts.length ? `일부 과목 ${parts.length}명(본 과목만으로 계산)` : "", waits.length ? `입력 전 ${waits.length}명(채울 때까지 등수에서 뺌)` : "", noMax ? "만점 미정(환산 못 냄)" : ""].filter(Boolean).join(" · ")} — <u>자세히</u></summary>
    <ul style="margin:6px 0 0 18px;padding:0">
      ${mix ? html`<li>반마다 본 과목이 달라요 — ${(d.groups ?? []).map(gtext).join(", ")}. 합계는 자기 반 과목으로 내고, 등수는 환산 총점(200점)으로 매깁니다.</li>` : nothing}
      ${parts.length ? html`<li>결석으로 안 본 과목이 있는 학생 ${parts.length}명 — ${few(parts.map((r) => `${r.name}(${r.miss!.join("·")} 안 봄)`))}. 본 과목만으로 합계·환산 총점을 내고 등수에 넣었어요.</li>` : nothing}
      ${waits.length ? html`<li>점수가 아직 비어 있는 학생 ${waits.length}명 — ${few(waits.map((w) => `${w.name}(${w.subjects.join("·")})`))}. 그 학생의 합계·등수는 점수를 채울 때까지 내지 않고, 다른 학생 등수에서도 뺐어요. 시험을 안 봤다면 성적 입력에서 출결을 ‘결석’으로 고르면 ‘안 봄’이 됩니다.</li>` : nothing}
      ${noMax ? html`<li>이 회차의 만점이 없는 과목이 있어 그 반의 환산 점수를 못 냅니다. 실전특강 설정 › 평가·경보 기준에서 회차·과목 만점을 정하세요.</li>` : nothing}
    </ul></details>` : nothing}
  <div class="card" style="overflow:auto"><div class="ch"><b class="nw">${d.round}회차 · ${date}</b><span class="note">석차 기준 ${d.cnt}명(이 회차를 본 학생 모두 — 반을 골라도 같음)${mix ? " · 만점 ‘반마다’ = 반마다 본 과목이 달라 학생 칸의 /숫자가 그 학생 만점" : ""}</span></div>
  ${table(d.rows, true)}</div>
  <details class="note" style="margin-top:8px"><summary style="cursor:pointer"><b>계산 방법 보기</b> · 상위 %는 작을수록 잘한 것 · 환산 총점 200점(수학 ${mxs(d.convMax.m)} + 과학 ${mxs(d.convMax.s)})</summary><p class="note" style="margin:6px 0 0">평균·상위 %는 그 칸 점수가 있는 학생끼리 냅니다. 석차는 이 회차를 본 학생 모두(반을 골라도 같음) 중 환산 총점(200점)이 있는 학생 기준입니다. 만점 줄의 ‘반마다’는 반마다 본 과목이 달라 만점이 다르다는 뜻이고, 학생 칸의 ‘/숫자’가 그 학생의 만점입니다. 상위 % = 석차 ÷ 그 칸 점수가 있는 학생 수 × 100 — 작을수록 잘한 것입니다(모의고사와 같은 뜻, 상위 10% = 10명 중 1등). 수학·과학 합계는 그 학생의 반이 이 회차에 본 과목만 더합니다(어느 반도 안 본 과목은 열에서 빠지고, 반마다 과목이 다르면 위에 한 줄로 알림). 학생이 결석(성적 입력의 출결 ‘결석’)으로 안 본 과목은 칸에 ‘안 봄’으로 보이고, 그 과목을 빼고 본 과목만으로 합계·환산 총점을 내며 총점 옆에 ‘일부 과목’이 붙습니다. 수학이나 과학을 통째로 안 봤으면 환산 총점은 본 쪽의 만점 대비 점수 × 2로 200점에 맞추고 칸에 ‘과학만 ×2’처럼 적습니다. 결석이 아닌데 점수가 비어 있으면 ‘입력 전’ — 그 학생의 합계·등수는 채울 때까지 내지 않습니다. 환산 = 수학 100환산 × 비율 + 과학 100환산 × 비율(기본 60 : 40 → 120 + 80 = 200점). 커트라인(합격 안전선)은 환산 총점 200점 기준으로 비교합니다.</p></details>
  <p class="note">${wsName(app)} 모의고사 성적은 이 표가 아니라 ${can(app, "scores_mock", "viewer") ? html`<a href=${href(app.ws, "mock")}>모의고사</a>` : "모의고사"} 메뉴에서 넣고 봅니다.</p>`;
}
