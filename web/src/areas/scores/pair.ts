// 모의고사 › 종합성적의 '두 시험 합산 · 비교' 보기(옛 11월 모의고사 1·2차 합계 — 짜임 글 Mk2Sum7Rv4Nq9Xw.md, 총괄 결정 msg_401469450000).
//   같은 학년도 시험 둘(고른 시험 + 견줄 시험, 앞뒤는 차수 차례)을 명부 학생 번호로 이어 환산 점수만 본다: 합계 · 합계 석차 · 변화(뒤 − 앞) · 컷마다 '두 시험 평균 − 두 시험 커트라인 평균'(한 시험에만 있는 컷은 뺌).
//   계산은 서버와 같은 계산 파일(mock_calc pairCalc). 자료는 성적 추이와 같은 mockTrend(학년도 시험 전체)를 한 번 받아 쓴다(서버를 바꾸지 않음).
//   석차는 두 시험을 다 본 학생 전체 기준이고, 조건 줄의 센터 · 학년 · 과거 자료 보기는 보이는 줄만 거른다(종합성적과 같음). 반을 고르면 카드와 평균 줄도 그 반의 것. 보존용 기록(명부 학생 아님)은 잇지 못해 뺀다.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../shared/core/api";
import { calc, type Calc, cutGap, f1, fmax, gapFmt, type PairCalc, type PairRow, pairCalc, pairStat, upDown } from "../../shared/core/mock_calc";
import { href, parseRoute, withQ } from "../../shared/core/route";
import { type Cell, downloadXlsx, numFmt } from "../../shared/core/xlsx";
import { mySaves } from "../../shared/ui/cell_queue";
import { errMsg, every, loopAlive } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import type { App } from "../../shell/app";
import type { Tab } from "../../shell/layout";
import { classReady, classWait, inClass } from "./class_pick";
import { setQ } from "./cond";
import { convBad } from "./conv_bad";
import { UI } from "./input_save";
import { gradeAt, gradeTag, nameLink } from "./results";
import { putXls } from "./xls_btn";
import { type Sort, sortBy, sortTh } from "../../shared/ui/sort_rows";
import { goneText, isPast, labelOf, loadList, M, maxText, nameIn, qOf, type Sheet, shown, toCalc } from "./state";

const P = { key: "", loading: false, err: "", sheets: [] as Sheet[], calc: new WeakMap<Sheet, Calc>(), /** 지켜보는 견줄 시험(watch) */ at: 0, stop: null as null | (() => void) };
// 이 보기를 떠나면 받은 것을 버린다: 견줄 시험의 점수를 고치고 돌아와도 고른 시험은 그대로라 다시 받지 않아, 앞 점수로 더한 합계가 화면과 엑셀에 남았다
addEventListener("hashchange", () => { const r = parseRoute(); if (!(r.menu === "mock" && r.parts[1] === "total" && r.q.w === "sum")) { P.key = ""; P.loading = false; } });
/** 고른 정렬(처음 차례 = 합계 석차) */
const T = { sort: null as Sort | null };
const kOf = (s: Sheet): Calc => { let k = P.calc.get(s); if (!k) { k = calc(toCalc(s)); P.calc.set(s, k); } return k; };
/** 견줄 수 있는 시험: 같은 학년도의 다른 시험(차수 차례) */
const others = (s: Sheet) => (M.list ?? []).filter((e) => e.school_year === s.exam.school_year && e.id !== s.exam.id).sort((a, b) => a.round - b.round);
/** 사람이 고른 견줄 시험이 새로 받은 목록에 없음(그사이 삭제). 다른 학년도의 시험이면 아님 */
const pairGone = (): boolean => !!M.pairId && !!M.list && !M.list.some((e) => e.id === M.pairId);
/** 견줄 시험: 주소(b)에 있으면 그것(그 시험이 없어졌으면 0 — 다른 시험으로 넘기지 않음), 없으면 응시자가 있는 바로 앞 차수, 앞이 없으면 바로 뒤 차수(응시자가 있는 시험이 없으면 빈 시험에서 같은 차례로) */
export function partnerOf(s: Sheet): number {
  const o = others(s);
  if (o.some((e) => e.id === M.pairId)) return M.pairId;
  if (pairGone()) return 0;
  const near = (l: typeof o) => [...l].reverse().find((e) => e.round < s.exam.round) ?? l.find((e) => e.round >= s.exam.round);
  return (near(o.filter((e) => e.takers > 0)) ?? near(o))?.id ?? 0;
}

/** 머리 4줄 탭: 이 시험 · 두 시험 합산 · 비교(성적 입력의 수학만·과학만·전체와 같은 자리) */
export function pairTabs(app: App, id: number): { tabs: Tab[]; on: string } {
  const to = (sum: boolean) => withQ(href(app.ws, "mock", String(id), "total"), { ...qOf(), w: sum ? "sum" : "", b: sum && M.pairId ? M.pairId : "" });
  return { on: M.pair ? "sum" : "one", tabs: [{ key: "one", label: "이 시험", href: to(false) }, { key: "sum", label: "두 시험 합산 · 비교", href: to(true) }] };
}
/** 탭 줄 오른쪽 끝: 견줄 시험 고르기(합계 보기일 때만 — 조건 줄 고르기 다섯이 한 줄에 못 들어가 글이 잘리던 것, 총괄 msg_51e70bd50811) */
export function pairCond(app: App, s: Sheet): TemplateResult {
  const o = others(s), cur = partnerOf(s);
  return html`<span class="note" aria-hidden="true">함께 볼 시험</span><select class="sel" aria-label="함께 볼 시험" ?disabled=${!o.length} @change=${(e: Event) => setQ(app, () => { M.pairId = Number((e.target as HTMLSelectElement).value); })}>
    ${o.length && !cur ? html`<option value="" disabled .selected=${live(true)}>시험 고르기</option>` : nothing}${o.length ? o.map((e) => html`<option value=${String(e.id)} .selected=${live(e.id === cur)}>${e.round}차 · ${e.title}</option>`) : html`<option>없음</option>`}</select>`;
}

/** quiet: 보이는 표를 둔 채 새로 받는다(견줄 시험이 바뀜). 못 받으면 표를 그대로 두고 다음 확인 때 다시 */
async function load(app: App, key: string, year: number, bid: number, quiet = false): Promise<void> {
  P.key = key; P.loading = true; P.err = "";
  try {
    await mySaves(() => UI.pend); // 방금 고친 점수가 저장된 뒤의 것으로
    if (P.key !== key) return;
    const r = await api<{ exams: Sheet[] }>("mockTrend", { school_year: year });
    if (P.key === key) P.sheets = r.exams;
  } catch (e) { if (P.key === key && !quiet) P.err = errMsg(e); }
  if (P.key !== key) { app.redraw(); return; }
  P.loading = false;
  const b = P.sheets.find((x) => x.exam.id === bid)?.exam, row = M.list?.find((x) => x.id === bid);
  if (b && row) Object.assign(row, { title: b.title, round: b.round }); // [함께 볼 시험] 칸의 이름도 같은 판으로
  if (!b && !P.err) { await loadList(app); return; } // 그사이 지워졌거나 학년도가 바뀐 시험: 목록을 새로 받아 다른 시험으로('불러오는 중'에 머물지 않게)
  app.redraw();
}
/** 견줄 시험을 다른 분이 고쳤는지 5초마다 본다(고른 시험은 state.ts watch). 보고만 있는 것이라 '함께 보는 중' 신호는 보내지 않는다 */
function watch(app: App, bid: number, year: number): void {
  P.stop?.(); P.at = bid;
  P.stop = every(5000, async () => {
    if (P.at !== bid || !P.key) return false; // 다른 시험을 견주거나 이 보기를 떠남
    if (P.loading) return true;
    const key = P.key, was = P.sheets.find((x) => x.exam.id === bid)?.exam;
    let r: { ver: number; revs: Sheet["exam"]["revs"] };
    try { r = await api<typeof r>("mockRev", { id: bid }); } catch (e) {
      if (P.key === key && e instanceof ApiError && e.status === 404) { P.at = 0; await loadList(app); return false; }
      return true;
    }
    if (P.key !== key || P.loading || (was && r.ver === was.ver && r.revs.math === was.revs.math && r.revs.sci === was.revs.sci)) return true;
    await load(app, key, year, bid, true);
    return true;
  });
}

/** 앞 시험보다: 두 시험의 환산 만점이 다르면 셀 수 없어 '-'(합계 · 합계 석차는 점수를 그대로 더해 낸다 — 원장님 2026-12-30) */
const change = (v: number | null) => (v == null ? "-" : upDown(v));
const kpi = (k: string, v: string) => html`<div class="kpi"><div class="k">${k}</div><div class="v num">${v}</div></div>`;
/** 평균(빈 값은 뺌) */
const mean = (l: (number | null)[]): number | null => { const v = l.filter((x): x is number => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };

export function pairMain(app: App, s: Sheet): TemplateResult {
  const bid = partnerOf(s);
  if (!bid && pairGone() && others(s).length) return html`<div class="content"><div class="card"><div class="empty" role="alert" data-testid="pair-gone">${goneText(M.pairId, "함께 보던 시험")}</div></div></div>`;
  if (!bid) return html`<div class="content"><div class="card"><div class="empty">같은 학년도에 시험이 하나뿐입니다. 두 시험 합산 · 비교는 같은 학년도의 두 시험을 봅니다.</div></div></div>`;
  // 고른 시험이 바뀌거나(다른 분 입력 포함) 견줄 시험이 바뀌면 다시 받는다
  const key = `${s.exam.school_year}:${s.exam.id}:${s.exam.ver}:${s.exam.revs.math}:${s.exam.revs.sci}:${M.people ?? ""}:${bid}`; // M.people = 응시자 명부 번호: 이름을 고치면 표의 이름도 새로
  if (P.key !== key && !P.loading) { void load(app, key, s.exam.school_year, bid); }
  if (P.err) return html`<div class="content">${failHere(P.err, () => { P.key = ""; P.err = ""; app.redraw(); })}</div>`;
  const two = [s.exam.id, bid].map((id) => P.sheets.find((x) => x.exam.id === id)).filter((x): x is Sheet => !!x).sort((x, y) => x.exam.round - y.exam.round);
  if (P.key !== key || two.length < 2) return html`<div class="loading">불러오는 중…</div>`;
  if (P.at !== bid || !loopAlive(P.stop)) watch(app, bid, s.exam.school_year);
  // 환산 비율이 잘못된 시험이 끼면 환산 총점을 셀 수 없다: '두 시험을 모두 본 학생이 없습니다'로 잘못 보이거나 빈 엑셀이 나가지 않게
  const bad = two.filter((x) => convBad(x.exam));
  if (bad.length) return html`<div class="content"><div class="card"><div class="empty" data-testid="pair-bad">${bad.map((x) => html`<p>${x.exam.round}차 · ${x.exam.title}: ${convBad(x.exam)}</p>`)}</div></div></div>`;
  const [sa, sb] = two, ka = kOf(sa), kb = kOf(sb);
  const k: PairCalc = pairCalc(ka, kb, sa.takers.map((t) => t.student_id), sb.takers.map((t) => t.student_id));
  // 반을 고르면 줄 · 카드 · 평균 줄이 그 반의 것(석차는 두 시험을 본 학생 전체)
  const byCls = !!M.cls && classReady(), of = byCls ? k.rows.filter((r) => inClass(sb.takers[r.ib])) : k.rows, st = byCls ? pairStat(of, k.cuts) : k;
  // 칸마다 정렬에 쓸 값. 커트라인 칸은 이름으로 찾는다 — 다른 시험으로 옮겨 그 커트라인이 없으면 처음 차례
  const val: Record<string, (r: PairRow) => string | number | null> = { rk: (r) => r.rk, name: (r) => labelOf(sb.takers[r.ib]), center: (r) => sb.takers[r.ib].center, school: (r) => sb.takers[r.ib].school ?? null, grade: (r) => gradeAt(sb.takers[r.ib].grade || ""),
    am: (r) => r.am, as: (r) => r.as, a: (r) => r.a, bm: (r) => r.bm, bs: (r) => r.bs, b: (r) => r.b, sum: (r) => r.sum, diff: (r) => r.diff };
  for (const c of k.cuts) val[`cut:${c.name}`] = (r) => r.avg - c.tot;
  const seen = of.filter((r) => shown(sb.takers[r.ib])), by = T.sort && Object.hasOwn(val, T.sort.key) ? val[T.sort.key] : null, rows = by ? sortBy(seen, by, T.sort!.asc) : seen;
  const big = (key: string, label: TemplateResult | string, cls = "") => sortTh(app, T, key, label, { num: true, big: true, cls });
  const tA = `${sa.exam.round}차`, tB = `${sb.exam.round}차`;
  // 만점이 다르면 표 위(화면 · 엑셀)에 두 만점을 적는다. 합계 · 합계 석차는 점수를 그대로 더해 낸다(원장님 2026-12-30)
  const full = k.even ? "" : `${tA} ${fmax(ka.max.ct)}점 · ${tB} ${fmax(kb.max.ct)}점. 합계는 두 점수를 그대로 더한 것입니다.`, FULL = "두 시험의 만점이 다릅니다:";
  const xls = () => {
    const head: Cell[] = ["합계 석차", "이름", "센터", "학교", "학년", ...[tA, tB].flatMap((t) => [`${t} 수학 환산`, `${t} 과학 환산`, `${t} 환산 총점`]), `합계(만점 ${fmax(k.max)})`, "앞 시험보다", ...k.cuts.map((c) => `${c.name} 커트라인보다(두 시험 평균)`)];
    const n = (v: number | null) => (v == null ? "-" : numFmt(v, "0.0")), gap = (v: number | null) => (v == null ? "-" : numFmt(v, gapFmt(v)));
    const body = rows.map((r) => { const t = sb.takers[r.ib]; return [r.rk, nameIn(t), t.center, t.school || "", t.grade || "", n(r.am), n(r.as), n(r.a), n(r.bm), n(r.bs), n(r.b), n(r.sum), gap(r.diff), ...k.cuts.map((c) => gap(r.avg - c.tot))] as Cell[]; });
    downloadXlsx(`${s.exam.school_year}학년도 ${tA}·${tB} 두 시험 합산 · 비교${M.center ? "_" + M.center : ""}${gradeTag()}${byCls ? "_" + M.cls : ""}.xlsx`, [{ name: "두 시험 합산 · 비교", rows: [...(full ? [[`${FULL} ${full}`]] : []), head, ...body], head: full ? 2 : 1 }]);
  };
  putXls(xls, M.cls && classWait() ? "반을 받은 뒤에 내보낼 수 있습니다." : "");
  return html`<div class="content">
    <div class="pickbar"><span class="note">${tA} · ${sa.exam.title} + ${tB} · ${sb.exam.title} — 환산 총점으로 셈</span>${by ? html`<button class="btn sm" @click=${() => { T.sort = null; app.redraw(); }}>석차순으로</button>` : nothing}</div>
    <div class="kpis">${kpi(byCls ? `${M.cls} 두 시험 응시` : "두 시험 응시", `${st.N}명`)}${kpi(`${tA} 환산 총점 평균`, f1(st.avgA))}${kpi(`${tB} 환산 총점 평균`, f1(st.avgB))}${kpi(`합계 평균(만점 ${fmax(k.max)})`, f1(st.avgSum))}${kpi("오른 학생", k.even ? `${st.up}명` : "-")}${kpi("내린 학생", k.even ? `${st.down}명` : "-")}
      ${st.cuts.map((c) => kpi(`${c.name} 커트라인 이상`, `${c.over}명`))}</div>
    ${!full ? nothing : html`<p class="note" data-testid="pair-full-diff" style="margin:0 0 var(--sp-2)"><b>${FULL}</b> ${full}</p>`}
    ${k.cuts.length ? html`<p class="note" data-testid="pair-cuts" style="margin:0 0 var(--sp-2)">두 시험 커트라인 평균(환산 총점): ${k.cuts.map((c) => `${c.name} ${f1(c.tot)}`).join(" · ")}</p>` : nothing}
    <div class="gridwrap tbox tbox-wide"><table class="t mkr res" aria-label="두 시험 합산 · 비교">
      <thead><tr>${sortTh(app, T, "rk", "합계 석차", { num: true, span: 2 })}${sortTh(app, T, "name", "이름", { cls: "stk", span: 2 })}${sortTh(app, T, "center", "센터", { span: 2 })}${sortTh(app, T, "school", "학교", { span: 2 })}${sortTh(app, T, "grade", "학년", { span: 2 })}
        <th class="grp" colspan="3">${tA} (앞)</th><th class="grp" colspan="3">${tB} (뒤)</th><th class="grp sum" colspan="2">합계</th>
        ${k.cuts.length ? html`<th class="grp" colspan=${k.cuts.length}>커트라인보다(두 시험 평균)</th>` : nothing}</tr>
        <tr class="r2">${["a", "b"].map((x) => html`${big(x + "m", "수학 환산")}${big(x + "s", "과학 환산")}${big(x, "환산 총점")}`)}
          ${big("sum", "합계", "sum")}${big("diff", "앞 시험보다")}${k.cuts.map((c) => big(`cut:${c.name}`, c.name))}</tr>
        <tr class="mx" data-testid="pair-max"><th class="mk-rl">만점</th><th class="stk"></th><th></th><th></th><th></th>${[ka.max.cm, ka.max.cs, ka.max.ct, kb.max.cm, kb.max.cs, kb.max.ct, k.max].map((x) => html`<th class="num">${maxText(x)}</th>`)}<th></th>${k.cuts.map(() => html`<th></th>`)}</tr>
        ${st.N ? html`<tr class="av" data-testid="pair-avg"><th class="mk-rl">평균</th><th class="stk">${st.N}명</th><th colspan="3">${byCls ? M.cls : "전체"}</th>${[(r: PairRow) => r.am, (r: PairRow) => r.as, (r: PairRow) => r.a, (r: PairRow) => r.bm, (r: PairRow) => r.bs, (r: PairRow) => r.b, (r: PairRow) => r.sum].map((f) => html`<th class="num">${f1(mean(of.map(f)))}</th>`)}
          <th class="num">${change(k.even ? (st.avgB ?? 0) - (st.avgA ?? 0) : null)}</th>${st.cuts.map((c) => html`<th class="num">${cutGap((st.avgSum ?? 0) / 2 - c.tot)}</th>`)}</tr>` : nothing}</thead>
      <tbody>${rows.length ? rows.map((r) => { const t = sb.takers[r.ib]; return html`<tr class=${isPast(t) ? "past" : ""}>
        <td class="num"><b>${r.rk}</b></td><td class="nw stk">${nameLink(app, t)}</td><td class="nw">${t.center || "-"}</td><td class="nw">${t.school || "-"}</td><td class="nw">${t.grade || "-"}</td>
        <td class="num">${f1(r.am)}</td><td class="num">${f1(r.as)}</td><td class="num">${f1(r.a)}</td><td class="num">${f1(r.bm)}</td><td class="num">${f1(r.bs)}</td><td class="num">${f1(r.b)}</td>
        <td class="num sum"><b>${f1(r.sum)}</b></td><td class="num">${change(r.diff)}</td>${k.cuts.map((c) => html`<td class="num">${cutGap(r.avg - c.tot)}</td>`)}</tr>`; })
        : html`<tr><td colspan=${13 + k.cuts.length} class="empty">${k.N ? `고른 센터·학년${byCls ? "·반" : ""}에 해당하는 학생이 없습니다. 제목 옆에서 [전체 센터]를, 조건 줄에서 [전체 학년]${byCls ? "·[전체 반]" : ""}을 고르세요.` : "두 시험을 모두 본 학생이 없습니다."}</td></tr>`}</tbody></table></div>
    <p class="note" style="margin:var(--sp-2) 0 0">합계 석차는 두 시험을 모두 본 전체 센터 학생 기준입니다.${byCls ? ` 평균과 학생 수는 ${M.cls}(지금 반) 학생의 것입니다.` : ""}${k.onlyA + k.onlyB ? ` 한 시험만 본 학생 ${k.onlyA + k.onlyB}명(${tA}만 ${k.onlyA}명 · ${tB}만 ${k.onlyB}명)은 합계에서 빠집니다.` : ""}${k.even ? "" : ` 두 시험의 만점이 달라 앞 시험보다 오르내린 점수와 오른 · 내린 학생은 셈하지 않습니다.`}
      ${k.cuts.length ? "커트라인은 두 시험 커트라인의 평균입니다." : "두 시험에 같은 이름의 커트라인이 없어 커트라인과 견주지 않았습니다."}${([[tA, k.onlyIn.a], [tB, k.onlyIn.b]] as [string, string[]][]).map(([t, l]) => (l.length ? ` ${t}에만 있는 커트라인(${l.join(", ")})은 뺐습니다.` : ""))}</p></div>`;
}
