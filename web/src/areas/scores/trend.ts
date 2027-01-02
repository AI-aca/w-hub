// 모의고사 › 성적 추이(원본 학생별 성적 추이 탭 L1481~L1549 + 반·센터 추이): 고른 학년도의 모든 시험을 함께 본다(시험 하나를 고르지 않음 — 조건 줄에 시험 칸 없음).
//   학생 · 반 · 센터 = 화면 머리 4줄 탭(주소 m). 학생 고르기(이름 찾기 · 학생 · ◀ ▶)는 조건 줄 끝(성적표와 같은 자리·같은 학생 s).
//   학생: 명부 학생 번호로 묶은 시험별 점수·석차·백분위 표 + 그래프 12개(원본과 같은 값, trend_view.ts). 회차가 셋보다 적으면 표만(내신 추이와 같은 규칙, 반·센터도 같음). 보존용 기록은 학생 목록에 없다.
//   반·센터(원본에 없음): 그 반(지금 실전특강 반 배정)·센터(그 시험 응시 때 센터, 지금 운영 센터만) 학생만으로 다시 계산한 평균의 시험별 흐름.
//   조건 줄의 센터·학년·과거 자료 보기는 학생 목록과 보이는 반·센터 칸만 거른다(석차·백분위·평균은 그 시험 전체 기준).
// 다른 분이 새로 입력하면 '다른 분이 새로 입력한 점수가 있습니다 [다시 불러오기]'(원본 B-46, 자동으로 다시 그리지 않음 — 10초마다 시험 목록만 가볍게 확인).
import { withTag } from "../../shared/core/same_name";
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { calc, f1, type Num, scoredN } from "../../shared/core/mock_calc";
import { href, parseRoute, withQ } from "../../shared/core/route";
import { errMsg, every, loopAlive } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import { qtip } from "../../shared/ui/qtip";
import { MIN_TREND, trendFew } from "../../shared/ui/chart";
import type { App } from "../../shell/app";
import type { Tab } from "../../shell/layout";
import { type Opt, stuPick } from "./cond";
import { type ExamRow, gradeOk, M, qOf, type Sheet, toCalc } from "./state";
import { avgPick, groupAvg, lineIdx, lineSvg, type TExam, TG, trendChart, trendRows, trendTable } from "./trend_view";
import "./report.css";

interface Stu { id: string; name: string; name_no: number; tag?: string; center_id: number | null; center: string; center_kind: string; classes: string[] }
const T = {
  year: 0, loading: false, data: null as TExam[] | null, sheets: [] as Sheet[], students: [] as Stu[], grade: new Map<string, string>(), err: "", stamp: "", people: undefined as number | undefined, classes: undefined as string | undefined, fresh: false,
  stop: null as null | (() => void), metric: "conv",
  /** 새로 받은 자료에서 빠진, 보던 학생: 다른 학생으로 넘기지 않고 그렇다고 알린다(할 일 목록 143번) */
  gone: null as { key: string; label: string } | null,
};
/** 그사이 바뀐 시험이 모두 내가 고친 것인가(점수를 넣고 곧바로 이 화면을 열면, 늦게 끝난 내 저장을 남이 한 일로 알렸다) */
const onlyMine = (rows: ExamRow[], year: number, was: string, me: string): boolean => {
  const had = new Set(was.split("|")), now = rows.filter((e) => e.school_year === year);
  return now.length === had.size && now.every((e) => had.has(stampOf([e], year)) || e.updated_by === me);
};
/** 그 학년도 시험들의 마지막 고친 때와 응시자 수. 기준은 점수와 같은 답에서 꺼낸다 — 따로 받으면 그 사이에 끝난 다른 분의 저장이 기준에만 들어가 안내가 나오지 않았다(틀131) */
const stampOf = (rows: Pick<ExamRow, "id" | "school_year" | "updated_at" | "takers">[], year: number) => rows.filter((e) => e.school_year === year).map((e) => `${e.id}:${e.updated_at}:${e.takers}`).join("|");
const nameOf = (p: Stu) => withTag(p.name, p.tag);

/** keep: 화면을 비우지 않고 다시 받는다(다른 메뉴에 다녀왔을 때·다시 불러오기) */
async function load(app: App, year: number, keep = false): Promise<void> {
  T.year = year; T.loading = true; T.err = ""; T.fresh = false;
  if (!keep) { T.data = null; T.gone = null; }
  try {
    const r = await api<{ exams: Sheet[]; students: Stu[]; people?: number; classes?: string }>("mockTrend", { school_year: year, classes_of: "year" });
    if (T.year !== year) return;
    const on = keep && T.data && M.mode === "stu" ? curStu(people().list) : undefined; // 받기 전에 보던 학생
    if (on) M.stu = on.key; // 고르지 않고 첫 학생을 보던 중이어도, 새로 받은 뒤 차례가 바뀌었다고 다른 학생으로 넘어가지 않게
    T.sheets = r.exams; T.students = r.students; T.people = r.people; T.classes = r.classes; T.stamp = stampOf(r.exams.map((s) => ({ ...s.exam, takers: s.takers.length })), year);
    T.data = r.exams.filter((s) => s.takers.length).map((s) => {
      const ex = toCalc(s), k = calc(ex), idx = new Map<string, number>();
      s.takers.forEach((t, i) => { if (t.student_id) idx.set(t.student_id, i); });
      return { id: s.exam.id, round: s.exam.round, title: s.exam.title, ex, k, idx };
    });
    // 학생의 학년 = 가장 늦은 차수 시험에 적힌 학년(조건 줄 학년 거르기용)
    T.grade = new Map();
    for (const s of [...r.exams].sort((a, b) => a.exam.round - b.exam.round)) for (const t of s.takers) if (t.student_id) T.grade.set(t.student_id, t.grade);
    if (on) T.gone = people().list.some((o) => o.key === on.key) ? null : on;
  } catch (e) { if (T.year === year) { T.err = errMsg(e); T.data = []; } }
  if (T.year !== year) return;
  T.loading = false;
  watch(app, year); // 다시 그리기 전에 켬: 그리기는 바로 돌아 trendMain 이 loopAlive=false 로 보고 한 번 더 받던 것을 막음
  app.redraw();
}
/** 10초마다 시험 목록만 받아 이 학년도 시험이 바뀌었는지 본다. 바뀌면 안내만(다시 불러오기는 사람이 누름). 명부에서 이름 · 학교만 고친 것(people)과 반 탭에서 학생의 반이 바뀐 것(classes)은 점수가 아니라 묻지 않고 바꿔 보인다 */
function watch(app: App, year: number): void { // 로그아웃 때 멈춤은 shared/ui/ui.ts stopLoops — 멈춘 손잡이는 loopAlive 가 false 라 화면에 들어오면 다시 켬
  T.stop?.();
  T.stop = every(10000, async () => {
    if (T.year !== year || !(parseRoute().menu === "mock" && parseRoute().parts[1] === "trend")) { T.stop = null; return false; }
    const { rows, people: now, classes } = await api<{ rows: ExamRow[]; people?: number; classes?: string }>("mockList", { people_year: year, ...(M.mode === "class" ? { classes: true } : {}) });
    if (T.year !== year) return false; // 답을 기다리는 사이 다른 학년도를 고름: 새 학년도의 기준과 견주면 늘 '바뀜'이 되어 앞 학년도를 다시 불렀다
    const same = stampOf(rows, year) === T.stamp;
    const moved = (a: unknown, b: unknown) => a !== undefined && b !== undefined && a !== b; // 배포 전 서버면 없음
    if ((same && !moved(now, T.people) && !moved(classes, T.classes)) || T.fresh || T.loading) return true;
    if (same && !M.stu) M.stu = people().list[0]?.key ?? ""; // 고르지 않고 첫 학생을 보던 중: 이름이 바뀌면 차례도 바뀌어 다른 학생으로 넘어가지 않게
    if (same || onlyMine(rows, year, T.stamp, app.me.user.email)) { void load(app, year, true); return false; } // 묻지 않고 새로 받는다(load 가 확인을 다시 켬)
    T.fresh = true; app.redraw();
    return true;
  });
}

const seen = (p: Stu) => M.showPast || p.center_kind !== "past";
/** 학생 목록: all = 이름 찾기(전체 센터), list = 조건 줄 센터·학년 안 */
function people(): { all: Opt[]; list: Opt[] } {
  const opt = (p: Stu) => ({ key: p.id, label: `${nameOf(p)} (${p.center || "센터 없음"})`, center: p.center, who: { name: p.name, name_no: p.name_no, tag: p.tag ?? "" } });
  const all = T.students.filter(seen).map(opt).sort((a, b) => a.label.localeCompare(b.label, "ko"));
  return { all, list: all.filter((o) => (!M.center || o.center === M.center) && gradeOk(T.grade.get(o.key) ?? "")) };
}
/** 보이는 학생: 고른 학생, 없으면 첫 학생. 보던 학생이 그사이 빠졌으면 없음(stuView 가 알림) */
const curStu = (list: Opt[]): Opt | undefined => list.find((o) => o.key === M.stu) ?? (T.gone && T.gone.key === M.stu ? undefined : list[0]);
/** 조건 줄: 센터 목록 + (학생 탭일 때) 학생 고르기 */
export function trendCond(app: App): { centers: string[]; extra?: TemplateResult; label: string } {
  const centers = [...new Set(T.students.filter(seen).map((p) => p.center).filter(Boolean))];
  if (M.mode !== "stu") return { centers, label: "" };
  const { all, list } = people();
  const cur = curStu(list);
  return { centers, extra: stuPick(app, { all, list, cur: cur?.key ?? "", id: "mk-tr-names", ready: T.err ? "fail" : !!T.data }), label: cur?.label ?? "" };
}
/** 머리 4줄 탭: 학생 · 반 · 센터 */
export function trendTabs(app: App): { tabs: Tab[]; on: string } {
  const id = parseRoute().parts[0] || "0";
  return { on: M.mode, tabs: ([["stu", "학생"], ["class", "반"], ["center", "센터"]] as const).map(([m, label]) => ({ key: m, label, href: withQ(href(app.ws, "mock", id, "trend"), { ...qOf(), m: m === "stu" ? "" : m }) })) };
}

/** 그래프 카드 제목: '환산 총점 점수 추이'처럼 낱말이 겹치지 않게 — 환산 총점 추이 · 환산 석차 추이 · 환산 상위 % 추이 · 총점 추이(항목 117 총괄 판정 msg_d25bb3d6a1a7) */
const chartTitle = (l: string, t: string): string => (t === "점수" ? (l.endsWith("총점") ? `${l} 추이` : `${l} 점수 추이`) : `${l.replace(/^환산 총점$/, "환산")} ${t} 추이`);

/** 회차가 셋보다 적으면 그래프 자리에 안내 한 줄(내신 추이와 같은 규칙 · 같은 글) */
const few = (n: number): TemplateResult => html`<p class="note" data-testid="mk-few">${trendFew(n)}</p>`;

function stuView(data: TExam[]): TemplateResult {
  const { list } = people();
  const sid = curStu(list)?.key ?? "";
  if (!sid && T.gone && T.gone.key === M.stu) return html`<div class="card"><div class="empty" role="alert" data-testid="stu-gone">보던 학생(${T.gone.label})이 삭제되었거나 고른 센터 · 학년의 응시자에서 빠졌습니다. 다시 골라 주세요.</div></div>`;
  const rows = sid ? trendRows(data, sid) : [];
  const labels = rows.map((r) => r.round + "차");
  if (!list.length) return html`<div class="card"><div class="empty">${T.students.length ? "고른 센터·학년에 해당하는 학생이 없습니다. 제목 옆에서 [전체 센터]를, 조건 줄에서 [전체 학년]을 고르세요." : "이 학년도 시험에 응시한 명부 학생이 없습니다. [성적 입력]에서 + 학생 넣기로 응시자를 넣으세요."}</div></div>`;
  return html`${trendTable(rows)}
    <div class="mk-tip">${qtip(`${T.year}학년도 시험 ${data.length}개(전체 차수)에서 같은 학생(명부의 한 사람)을 묶어 보여 줍니다. 위 조건 줄의 학년도를 바꾸면 바뀝니다. 석차·상위 %는 그 시험을 본 전체 센터 학생 기준입니다. 상위 %는 석차 ÷ 응시자 수(작을수록 상위)입니다.`)}</div>
    ${!rows.length ? nothing : rows.length < MIN_TREND ? few(rows.length) : html`<div class="trgrid">${TG.map(([g, l]) => ["점수", "석차", "상위 %"].map((t) => {
      const c = trendChart(rows, g, t);
      return html`<div class="card trc"><div class="trt">${chartTitle(l, t)}</div><div class="trbox">${lineSvg(labels, c.raw, t === "석차" ? 1 : 0, c.maxY, t !== "점수", c.fmt, lineIdx(g))}</div></div>`; }))}</div>`}`;
}

/** 반·센터 평균 흐름: 줄 = 차수, 칸 = 무리마다 평균(인원). 맨 앞 칸 = 시험 전체 평균 */
function groupView(app: App, data: TExam[]): TemplateResult {
  const byClass = M.mode === "class";
  const sById = new Map(T.students.map((p) => [p.id, p]));
  const groups: { key: string; label: string; take: (d: TExam, j: number) => boolean }[] = byClass
    ? [...new Set(T.students.flatMap((p) => p.classes))].sort((a, b) => a.localeCompare(b, "ko")).map((c) => ({ key: c, label: c,
      take: (d, j) => { const sid = T.sheets.find((s) => s.exam.id === d.id)!.takers[j].student_id; return !!sid && !!sById.get(sid)?.classes.includes(c); } }))
    : [...new Set(T.sheets.flatMap((s) => s.takers.filter((t) => t.student_id && t.center_kind === "current").map((t) => t.center)))].filter((c) => !M.center || c === M.center)
      .sort((a, b) => a.localeCompare(b, "ko")).map((c) => ({ key: c, label: c, take: (d, j) => { const t = T.sheets.find((s) => s.exam.id === d.id)!.takers[j]; return !!t.student_id && t.center === c; } }));
  const metric = TG.find((x) => x[0] === T.metric) ?? TG[0];
  const cells = data.map((d) => ({ d, all: { v: avgPick(d.k.A, metric[0]), n: scoredN(d.k) }, g: groups.map((gr) => { const a = groupAvg(d.ex, (j) => gr.take(d, j)); return a ? { v: avgPick(a.A, metric[0]), n: a.N } : null; }) }));
  const labels = data.map((d) => d.round + "차");
  const top = Math.max(...data.map((d) => metric[2](d.k)));
  const show = (c: { v: Num; n: number } | null) => (c ? html`<td class="num big">${f1(c.v)}</td><td class="num muted">${c.n}명</td>` : html`<td class="num muted">-</td><td class="num muted">-</td>`);
  return html`<div class="mk-pbar"><span class="note">값</span>
      <select class="sel" style="width:auto" aria-label="평균 값" @change=${(e: Event) => { T.metric = (e.target as HTMLSelectElement).value; app.redraw(); }}>
        ${TG.map(([g, l]) => html`<option value=${g} .selected=${live(g === T.metric)}>${l} 평균</option>`)}</select>
    </div>
    ${!groups.length ? html`<div class="card"><div class="empty">${byClass ? "실전특강 반에 배정된 응시 학생이 없습니다. 실전특강 › 학생·반편성에서 학생을 반에 넣으면 보입니다." : "고른 센터에 지금 운영 센터의 응시 학생이 없습니다. 제목 옆에서 [전체 센터]를 고르세요."}</div></div>` : html`
    <div class="gridwrap tbox" style="margin-bottom:16px"><table class="t mk-tr" aria-label=${byClass ? "반 평균 추이" : "센터 평균 추이"}><thead>
      <tr><th rowspan="2">차수</th><th colspan="2" class="grp">전체</th>${groups.map((g) => html`<th colspan="2" class="grp">${g.label}</th>`)}</tr>
      <tr class="r2"><th class="num">${metric[1]} 평균</th><th class="num">인원</th>${groups.map(() => html`<th class="num">${metric[1]} 평균</th><th class="num">인원</th>`)}</tr></thead>
      <tbody>${cells.map((c) => html`<tr><td class="l"><b>${c.d.round}차</b></td>${show(c.all)}${c.g.map(show)}</tr>`)}</tbody></table></div>
    <div class="mk-tip">${qtip(`${byClass ? "반 = 지금 실전특강 반 배정(쓰는 중인 과정에서 수강 중)." : "센터 = 그 시험을 볼 때 센터(지금 운영 센터만)."} 평균은 그 ${byClass ? "반" : "센터"} 학생만으로 다시 계산한 평균입니다(성적표 학년 평균과 같은 방법). ${T.year}학년도 전체 차수를 함께 봅니다(위 조건 줄의 학년도를 바꾸면 바뀝니다).`)}</div>
    ${data.length < MIN_TREND ? few(data.length) : html`<div class="trgrid">${[{ label: "전체", raw: cells.map((c) => c.all.v) }, ...groups.map((g, n) => ({ label: g.label, raw: cells.map((c) => c.g[n]?.v ?? null) }))].map((x, n) =>
      html`<div class="card trc"><div class="trt">${x.label} ${metric[1]} 평균 추이</div><div class="trbox">${lineSvg(labels, x.raw, 0, top, false, (y) => f1(y), lineIdx(TG[n % TG.length][0]))}</div></div>`)}</div>`}`}`;
}

export function trendMain(app: App): TemplateResult {
  const year = M.year;
  if (T.year !== year) void load(app, year);
  else if (!T.loading && !loopAlive(T.stop)) void load(app, year, true); // 다른 메뉴·탭에 다녀오면 멈춘 확인을 다시 켜고 새로 받음
  const body = T.err ? failHere(T.err, () => void load(app, year))
    : !T.data ? html`<div class="loading">${year}학년도 시험 자료를 불러오는 중…</div>`
    : !T.data.length ? html`<div class="card"><div class="empty">${year}학년도에 학생이 입력된 시험이 없습니다. [성적 입력]에서 점수를 넣으면 보입니다.</div></div>`
    : M.mode === "stu" ? stuView(T.data) : groupView(app, T.data);
  return html`<div class="content mtrend">
    ${body}
    ${T.fresh ? html`<div class="mk-fresh" role="status">다른 분이 새로 입력한 점수가 있습니다 <button class="btn sm" @click=${() => load(app, year, true)}>다시 불러오기</button></div>` : nothing}
  </div>`;
}
