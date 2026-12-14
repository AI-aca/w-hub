// 내신 계산 파일 하나(서버·화면이 같이 쓴다 — 화면은 web/src/shared/core/naesin_calc.ts 가 이 파일을 다시 내보낸다).
// 원본 wnaesin index.html(de72860)의 계산을 W-HUB 칸 이름으로 옮긴 것. 원본 함수는 tests/server/wnaesin/calc_original.js 에
// 손대지 않고 떼어 두었고, tests/server/naesin_calc_test.ts 가 무작위 자료로 둘을 비교한다(차이 0).
// 대조표 번호: 53_5단계_내신분석_원본대조표.md §3 (C-01·C-02·C-03·C-04·C-10·C-14·C-15·C-16·C-17 일부·C-18·C-21).
// 평균 표시는 한 가지(f1, Q-07 확정 — 원본 입력 화면의 toFixed 는 쓰지 않는다. '일부러 다름' C-05).

export type Period = "중간" | "기말";
export const PERIODS: Period[] = ["중간", "기말"];
export const STATUSES = ["정상", "미응시", "특강신청", "휴회", "기타"] as const; // 원본 R_STATUS(L2119)
export const GRADES = ["중1", "중2", "중3", "고1", "고2", "고3"] as const;
export type Band = "" | "만점" | "90점대" | "80점대" | "70점대" | "70점 미만";
export const BANDS: Band[] = ["만점", "90점대", "80점대", "70점대", "70점 미만"];

/** 시험 이름(원본 rExamName L2123): 2026학년도 1학기 중간고사 */
export const examName = (y: number, sem: number, p: string): string => `${y}학년도 ${sem}학기 ${p}고사`;
/** 짧은 이름(rShort L2124): 26-1 중간 */
export const examShort = (y: number, sem: number, p: string): string => `${String(y).slice(2)}-${sem} ${p}`;
/** 회차 순서(rOrd L2125, C-18): 학년도×10 + 학기×2 + (기말이면 1) */
export const examOrder = (y: number, sem: number, p: string): number => y * 10 + sem * 2 + (p === "기말" ? 1 : 0);
/** 중간/기말 글자 정리(normTerm L1522) */
export const normPeriod = (t: string): Period | null => (/기말/.test(t) ? "기말" : /중간/.test(t) ? "중간" : null);

/** 이름 뒤 번호 나누기(rSplit L2127, C-10): '김가현2'·'김가현(2)' → ['김가현', 2]. 공백은 지움. 1~2자리 숫자만 번호 */
export function splitName(v: unknown): [string, number] {
  const t = String(v || "").replace(/\s+/g, "");
  const m = t.match(/^(.*?)(?:\((\d{1,2})\)|(\d{1,2}))$/);
  return m && m[1] ? [m[1], Number(m[2] ?? m[3])] : [t, 0];
}
/** 이름 표시(rDisp L2126): 번호가 있으면 이름 뒤에 붙임 */
export const nameDisp = (name: string, no: number | string | null | undefined): string => `${name}${Number(no) ? `${no}` : ""}`;

/** 점수 글자 검사(L2512 조건, C-01): 빈칸이 아니고 '0~3자리 정수(.한 자리)'가 아니거나 100 초과면 틀림. 앞뒤 공백도 틀림(서버는 먼저 공백을 지운다) */
export const scoreBad = (v: string): boolean => v !== "" && !(/^\d{1,3}(\.\d)?$/.test(v) && Number(v) <= 100);

/** 점수 범위(rBand L2128, C-02) */
export function band(sc: number | string | null | undefined): Band {
  if (sc === null || sc === "" || sc === undefined) return "";
  const n = Number(sc);
  return n >= 100 ? "만점" : n >= 90 ? "90점대" : n >= 80 ? "80점대" : n >= 70 ? "70점대" : "70점 미만";
}

/** 점수: 서버는 숫자·빈 값만 주지만, 입력 중인 화면 글자('')가 들어와도 원본처럼 빈칸으로 본다(검수 L-3) */
export interface ScoreRow { score: number | string | null; status: string }
/** 통계에 넣는 점수(rValid L2131, C-03): 점수가 있고(빈 값·빈 글자 아님) 상태가 정상(빈칸 = 정상) */
export const isValid = (r: ScoreRow): boolean => r.score !== null && r.score !== "" && r.score !== undefined && (r.status || "정상") === "정상";

export interface Stat { n: number; all: number; avg: number | null; full: number; p90: number; max: number | null; min: number | null }
/** 요약(rStat L2596, C-04): 응시 n·입력 all·평균·만점 수·90점 이상 수·최고·최저 */
export function stat(rows: ScoreRow[]): Stat {
  const v = rows.filter(isValid).map((r) => Number(r.score));
  const n = v.length, sum = v.reduce((a, b) => a + b, 0);
  return { n, all: rows.length, avg: n ? sum / n : null, full: v.filter((x) => x >= 100).length, p90: v.filter((x) => x >= 90).length,
    max: n ? Math.max(...v) : null, min: n ? Math.min(...v) : null };
}
/** 소수 한 자리 표시(f1 L2601). 빈 값은 '-' */
export const f1 = (x: number | null | undefined): string => (x === null || x === undefined ? "-" : (Math.round(x * 10) / 10).toString());
/** 비율 표시(pc L2602): a÷b 를 % 소수 한 자리. b=0 이면 '-' */
export const pc = (a: number, b: number): string => (b ? Math.round(a * 1000 / b) / 10 + "%" : "-");

/** 이름 가림(maskName L2133, C-21): 번호 꼬리·공백 지움. 1자 김O · 2자 김O · 3자 김O현 · 4자 이상 첫·끝만. 한글이 아니면 첫 글자 뒤 전부 O */
export function maskName(name: string): string {
  const n = String(name || "").replace(/\(\d+\)$/, "").replace(/\d+$/, "").replace(/\s+/g, "");
  const c = [...n];
  if (c.length <= 1) return c.length ? c[0] + "O" : "";
  if (!/^[가-힣]+$/.test(n)) return c[0] + "O".repeat(c.length - 1);
  if (c.length === 2) return c[0] + "O";
  if (c.length === 3) return c[0] + "O" + c[2];
  return c[0] + "O".repeat(c.length - 2) + c[c.length - 1];
}

/** 교육과정(curOf L1206, C-14): 학년도 − 학년 ≥ 2024 이면 22개정 */
export const curOf = (year: number, grade: number): "22개정" | "15개정" => (Number(year) - Number(grade) >= 2024 ? "22개정" : "15개정");
/** 단원 이름에서 [중2]·(22개정) 떼기(cleanUnit L1544) */
export const cleanUnit = (u: string): string => String(u || "").replace(/^\[[^\]]+\]\s*/, "").replace(/\s*\((15|22)개정\)$/, "");
/** 난이도 단계 0(가장 어려움)~4(가장 쉬움)(diffRank L1546, C-16): 첫 글자 먼저, 아니면 선택 목록 순서 */
export function diffRank(v: string, order: string[] = []): number {
  const k = ({ "특": 0, "상": 1, "중": 3, "하": 4, "유": 1, "무": 3 } as Record<string, number>)[String(v || "").trim()[0]];
  if (k !== undefined) return k;
  const i = order.indexOf(v);
  return i < 0 ? 4 : Math.min(4, Math.round(i * 4 / Math.max(order.length - 1, 1)));
}
/** 난이도 보정(normValue L1523, C-15): basic 형식 과목의 난이도 '특별' → '특상' */
export const normValue = (layout: string, field: string, v: string): string =>
  layout === "basic" && field === "difficulty" && v === "특별" ? "특상" : v;

// ---- 우수자(명예의 전당, rHonorData L2732, C-21) ----
export type HonorGroup = "중1" | "중2" | "중3" | "고등";
export const HONOR_GROUPS: HonorGroup[] = ["중1", "중2", "중3", "고등"];
export interface HonorRow extends ScoreRow { semester: number; period: string; level: string; grade: number; school_name: string; name: string }
/** 그 시험(학기·중간/기말)의 유효 점수 ≥ 기준을 묶음(중1·중2·중3·고등)으로, 점수 내림차순 → 학교 → 이름 */
export function honorGroups<T extends HonorRow>(rows: T[], sem: number, period: string, cut: number, on: Record<HonorGroup, boolean>): [HonorGroup, T[]][] {
  const sel = rows.filter((r) => r.semester === sem && r.period === period && isValid(r) && Number(r.score) >= cut);
  const g: Record<HonorGroup, T[]> = { 중1: [], 중2: [], 중3: [], 고등: [] };
  for (const r of sel) { const k = (r.level === "고" ? "고등" : `중${r.grade}`) as HonorGroup; g[k]?.push(r); }
  for (const k of HONOR_GROUPS) g[k].sort((a, b) => Number(b.score) - Number(a.score) || a.school_name.localeCompare(b.school_name) || a.name.localeCompare(b.name));
  return HONOR_GROUPS.filter((k) => on[k] && g[k].length).map((k) => [k, g[k]]);
}
/** 두 단 나누기(L2741~L2742): 줄 수+2 가 적은 쪽(같으면 왼쪽)에 묶음을 넣음 */
export function honorCols<T>(groups: [HonorGroup, T[]][]): [HonorGroup, T[]][][] {
  const cols: [HonorGroup, T[]][][] = [[], []], h = [0, 0];
  for (const [k, v] of groups) { const c = h[0] <= h[1] ? 0 : 1; cols[c].push([k, v]); h[c] += v.length + 2; }
  return cols;
}

// ---- 우수자 명단 보내기(항목 99, exam_honors_list): 보내는 점수·줄 순서 — 화면 미리 보기와 서버 보내기(lib/homepage_push.ts)가 이 한 곳을 같이 쓴다 ----
/** 명단 한 줄(보내는 꼴): 가린 이름 · 학교 · 학년(중1~고3) · 점수 */
export interface HonorListRow { name: string; school: string; grade: string; score: number }
/** 점수 소수 둘째 자리 반올림(1.005 → 1.01 처럼 부동소수 오차 없이 사람 셈과 같게) */
export const round2 = (x: number): number => Math.round(Number((x * 100).toPrecision(15))) / 100;
/** 명단에 보내는 점수: 소수 둘째 자리 반올림. 만점이 아닌 점수(100 미만)는 100 으로 올리지 않는다(99.995 → 99.99, 검수 Rv137 참고 1) */
export const honorListScore = (x: number): number => (x < 100 ? Math.min(round2(x), 99.99) : round2(x));
/** 명단 줄 순서(받는 쪽 규격 4절): 보내는 점수 내림차순 → 학교 → 가린 이름. 미리 보기·보내기 모두 이 하나로 정렬한다(검수 Rv137 참고 2 —
 *  원래 점수로 정렬하면 95.125 와 95.13 처럼 보내는 점수가 같은 줄의 순서가 미리 보기와 달라질 수 있다) */
export const honorListOrder = (a: HonorListRow, b: HonorListRow): number => b.score - a.score || a.school.localeCompare(b.school) || a.name.localeCompare(b.name);
/** 서버가 보낼 명단 재료: honorGroups 결과의 이름을 가리고 원래 점수 그대로(90점·100점 검사는 원래 점수로 — lib/homepage_push.ts listRow) */
export function honorListRows<T extends HonorRow>(groups: [HonorGroup, T[]][]): { label: HonorGroup; rows: HonorListRow[] }[] {
  return groups.map(([label, rs]) => ({ label, rows: rs.map((r) => ({ name: maskName(r.name), school: r.school_name, grade: `${r.level}${r.grade}`, score: Number(r.score) })) }));
}
/** 미리 보기 명단: 서버가 실제로 보내는 줄과 같게(글자 NFC·앞뒤 빈칸 정리 · 보내는 점수 · 보내는 순서). 같은지는 homepage_push_lib_test 명단 ⑦ 이 본다 */
export function honorListPreview<T extends HonorRow>(groups: [HonorGroup, T[]][]): { label: HonorGroup; rows: HonorListRow[] }[] {
  const s = (v: string) => v.normalize("NFC").trim();
  return honorListRows(groups).map((g) => ({ label: g.label, rows: g.rows.map((r) => ({ name: s(r.name), school: s(r.school), grade: s(r.grade), score: honorListScore(r.score) })).sort(honorListOrder) }));
}

// ---- W-HUB 칸 ↔ 원본 칸 ----
/** 학년 글자 '중2' → 학교급 '중'·학년 2 */
export function gradeParts(g: string): { level: string; grade: number } | null {
  const m = /^(중|고)([123])$/.exec(g);
  return m ? { level: m[1], grade: Number(m[2]) } : null;
}
/** 지금 학년도(1월 기준, 한국 시간, 57번 5절 4) */
export const thisSchoolYear = (now = new Date()): number => Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(now));

// ---- 성적 결과(5-C): 통계·학교별 추이·학생별 추이·우수자 — 원본 화면(L2593~L2752)의 계산과 화면 글자를 그대로 낸다(53번 C-06·C-07·C-08·C-21) ----
// 화면은 여기서 나온 글자를 그대로 그린다. 원본과 같은지는 tests/e2e/naesin_compare.spec.ts 가 원본 줄(wnaesin/result_original.js)과 무작위 자료로 본다.
/** 결과 화면 원자료 한 줄(원본 resultQuery S-35 의 줄을 W-HUB 칸 이름으로). grade = 학년 숫자(1~3), level = 중·고 */
export interface QRow extends ScoreRow {
  school_year: number; semester: number; period: string; school_id: number; school_name: string; level: string; grade: number;
  student_id: string | null; name: string; name_no: number; teacher_name: string; achievement: string; rank_grade: string; memo: string;
}
/** 사이드바에서 고른 것(시험·학교·학년·학교급). school = 학교 번호(0 = 전체), grade 0 = 전체, level '' = 전체 */
export interface QPick { sem: number; period: string; school: number; grade: number; level: string }
const qOrd = (r: QRow): number => examOrder(r.school_year, r.semester, r.period);
/** 고른 조건에 맞는 줄(rFilt L2593) */
export const qFilter = (rows: QRow[], f: QPick, exam = true): QRow[] =>
  rows.filter((r) => (!exam || (r.semester === f.sem && r.period === f.period)) && (!f.school || r.school_id === f.school) && (!f.grade || r.grade === f.grade) && (!f.level || r.level === f.level));
const p90Txt = (x: Stat): string => `${x.p90} (${pc(x.p90, x.n)})`;

export interface StatsView { kpi: [string, string][]; bands: [Band, number][]; bySchool: string[][]; byTeacher: string[][] }
/** 통계(rRenderStats L2607~L2633): 요약 5칸 · 점수 범위 5구간 · 학교·학년별 · 담당자별(빈 담당자 = (미입력)). 줄 순서는 원본처럼 키 글자 코드 순(기본 정렬) */
export function statsView(yearRows: QRow[], f: QPick): StatsView {
  const rows = qFilter(yearRows, f), st = stat(rows);
  const bySch: Record<string, QRow[]> = {}, byT: Record<string, QRow[]> = {};
  for (const r of rows) { (bySch[r.school_name + "|" + r.grade] ||= []).push(r); (byT[r.teacher_name || "(미입력)"] ||= []).push(r); }
  return {
    kpi: [[`${st.n}`, `응시 인원 (입력 ${st.all}명)`], [f1(st.avg), "평균"], [`${st.full}`, "만점 인원"], [`${st.p90}`, `90점 이상 (${pc(st.p90, st.n)})`], [`${st.max ?? "-"} / ${st.min ?? "-"}`, "최고 / 최저"]],
    bands: BANDS.map((b) => [b, rows.filter(isValid).filter((r) => band(r.score) === b).length]),
    bySchool: Object.entries(bySch).sort().map(([k, v]) => { const [s, g] = k.split("|"), x = stat(v); return [s, g, `${x.n}`, f1(x.avg), `${x.full}`, p90Txt(x)]; }),
    byTeacher: Object.entries(byT).sort().map(([t, v]) => { const x = stat(v); return [t, `${x.n}`, f1(x.avg), `${x.full}`, p90Txt(x)]; }),
  };
}

/** 회차 목록(rExamsOf L2642): 기록에 있는 회차를 순서대로 */
export function examsOf(rows: QRow[]): { year: number; semester: number; period: string; ord: number }[] {
  return [...new Map(rows.map((r) => [qOrd(r), r])).values()].sort((a, b) => qOrd(a) - qOrd(b))
    .map((r) => ({ year: r.school_year, semester: r.semester, period: r.period, ord: qOrd(r) }));
}
/** 그래프 선 하나. center = 센터 전체 점선 */
export interface Series { label: string; data: (number | null)[]; center?: boolean }
const r1 = (x: number): number => Math.round(x * 10) / 10;
const avgPt = (x: Stat): number | null => (x.n ? r1(x.avg!) : null);

export interface SchoolTrend { labels: string[]; avg: Series[]; p90: Series[]; table: string[][] }
/** 학교별 재원생 평균 추이(rRenderTSchool L2650~L2670): 학교를 안 고르면 기록 줄이 많은 학교 8곳(같으면 먼저 나온 학교) + 센터 전체.
 *  학년·학교급만 거르고 전 학년도를 본다. 표는 고른 학교(없으면 센터 전체)의 회차별 요약 */
export function schoolTrend(all: QRow[], f: { school: number; schoolName: string; grade: number; level: string }): SchoolTrend {
  const rows = all.filter((r) => (!f.grade || r.grade === f.grade) && (!f.level || r.level === f.level));
  const exams = examsOf(rows), labels = exams.map((e) => examShort(e.year, e.semester, e.period));
  const names = new Map(rows.map((r) => [r.school_id, r.school_name]));
  const cnt = (id: number) => rows.filter((r) => r.school_id === id).length;
  const ids = f.school ? [f.school] : [...new Set(rows.map((r) => r.school_id))].sort((a, b) => cnt(b) - cnt(a)).slice(0, 8);
  const label = (id: number) => (id === f.school ? f.schoolName : names.get(id) ?? "");
  const pick = (id: number, ord: number) => stat(rows.filter((r) => r.school_id === id && qOrd(r) === ord));
  const cen = exams.map((e) => stat(rows.filter((r) => qOrd(r) === e.ord)));
  return {
    labels,
    avg: [...ids.map((id) => ({ label: label(id), data: exams.map((e) => avgPt(pick(id, e.ord))) })), ...(f.school ? [] : [{ label: "센터 전체", data: cen.map(avgPt), center: true }])],
    p90: ids.map((id) => ({ label: label(id), data: exams.map((e) => { const x = pick(id, e.ord); return x.n ? Math.round(x.p90 * 1000 / x.n) / 10 : null; }) })),
    table: exams.map((e, i) => { const x = f.school ? pick(f.school, e.ord) : cen[i]; return [examName(e.year, e.semester, e.period), `${x.n}`, f1(x.avg), `${x.full}`, p90Txt(x), `${x.max ?? "-"}`, `${x.min ?? "-"}`]; }),
  };
}

// ---- 학생별 추이(rRenderTStudent L2673~L2721) ----
/** 한 사람 키. 명부 학생은 학생 번호(학교가 바뀌거나 중→고로 올라가도 한 사람 — 원본은 학교+이름+번호+입학기준연도, '일부러 다름' 53번 17절).
 *  명부 밖 보존용 줄만 원본처럼 학교+이름+번호+입학기준연도(학년도 − 학년) */
export const personKey = (r: QRow): string => r.student_id ?? `${r.school_id}|${r.name}|${r.name_no}|${r.school_year - r.grade}`;
export interface Person { key: string; name: string; school: string; school_id: number; entry: number; grade: number }
/** 사람 목록(처음 나온 순서, 학교·학년은 그 사람의 마지막 줄). grade = (고른 학년도) − 입학기준연도 */
export const peopleOf = (all: QRow[], year: number): Person[] =>
  [...new Map(all.map((r) => [personKey(r), r])).values()].map((r) => ({ key: personKey(r), name: nameDisp(r.name, r.name_no), school: r.school_name, school_id: r.school_id, entry: r.school_year - r.grade, grade: year - (r.school_year - r.grade) }));
/** 사이드바 학교·학년으로 좁힌 사람(학교 → 이름 순) */
export const inSchoolOf = (people: Person[], school: number, grade: number): Person[] =>
  people.filter((p) => (!school || p.school_id === school) && (!grade || p.grade === grade)).sort((a, b) => a.school.localeCompare(b.school) || a.name.localeCompare(b.name));
/** 지금 학년 글자: 1~3 이면 'n학년', 아니면 'n입학' */
export const gradeTxt = (p: Person): string => (p.grade >= 1 && p.grade <= 3 ? `${p.grade}학년` : `${p.entry}입학`);
/** 점수 칸 색 구분: 100 이상 'full', 90 이상 'p90' */
export const scoreTone = (v: number | null): "" | "full" | "p90" => (v === null ? "" : v >= 100 ? "full" : v >= 90 ? "p90" : "");
/** 작은 꺾은선(rSpark L2722): 점 2개 이상이면 70×20 안의 점 좌표 글자, 아니면 '' */
export function sparkPoints(vals: (number | null)[]): string {
  const v = vals.map((x, i) => [i, x] as [number, number | null]).filter(([, x]) => x !== null) as [number, number][];
  if (v.length < 2) return "";
  const W = 70, H = 20, n = vals.length - 1 || 1, lo = Math.min(...v.map(([, x]) => x)), hi = Math.max(...v.map(([, x]) => x)), sp = hi - lo || 1;
  return v.map(([i, x]) => `${(i / n * (W - 4) + 2).toFixed(1)},${(H - 2 - (x - lo) / sp * (H - 4)).toFixed(1)}`).join(" ");
}
export interface TableLine { key: string; name: string; grade: string; cells: { text: string; tone: string }[]; spark: string; diff: { text: string; dir: number } }
/** 학교 안 학생 × 회차 표(L2694~L2703): 그 학교 줄만, 직전 대비 = 마지막 두 점수의 차(↑ dir 1 · ↓ −1 · → 0 · 없음 '-') */
export function schoolTable(all: QRow[], inSchool: Person[], school: number): { labels: string[]; lines: TableLine[] } {
  const keys = new Set(inSchool.map((p) => p.key));
  const rows = all.filter((r) => r.school_id === school && keys.has(personKey(r)));
  const exams = examsOf(rows);
  return {
    labels: exams.map((e) => examShort(e.year, e.semester, e.period)),
    lines: inSchool.map((p) => {
      const mine = rows.filter((r) => personKey(r) === p.key);
      const sc = exams.map((e) => { const x = mine.find((r) => qOrd(r) === e.ord); return x && isValid(x) ? Number(x.score) : null; });
      const got = sc.filter((v) => v !== null) as number[];
      const d = got.length > 1 ? got[got.length - 1] - got[got.length - 2] : null;
      return { key: p.key, name: p.name, grade: p.grade >= 1 && p.grade <= 3 ? `${p.grade}` : "-", cells: sc.map((v) => ({ text: `${v ?? ""}`, tone: scoreTone(v) })), spark: sparkPoints(sc),
        diff: d === null ? { text: "-", dir: 0 } : d > 0 ? { text: "↑" + f1(d), dir: 1 } : d < 0 ? { text: "↓" + f1(-d), dir: -1 } : { text: "→", dir: 0 } };
    }),
  };
}
/** 한 사람(L2705~L2713): 회차마다 점수·범위·같은 학교·학년 평균(그 회차 모든 줄의 평균)·성취도·등급·상태·담당자·비고 + 그래프 두 선 */
export function personView(all: QRow[], key: string): { cells: string[][]; tones: string[]; labels: string[]; score: (number | null)[]; avg: (number | null)[] } {
  const mine = all.filter((r) => personKey(r) === key).sort((a, b) => qOrd(a) - qOrd(b));
  const avgOf = (r: QRow) => stat(all.filter((x) => x.school_id === r.school_id && x.grade === r.grade && qOrd(x) === qOrd(r))).avg;
  return {
    cells: mine.map((r) => [examName(r.school_year, r.semester, r.period), `${r.grade}`, `${r.score ?? "-"}`, band(r.score) || "-", f1(avgOf(r)), r.achievement || "-", r.rank_grade || "-", r.status, r.teacher_name || "-", r.memo || ""]),
    tones: mine.map((r) => (isValid(r) ? scoreTone(Number(r.score)) : "")),
    labels: mine.map((r) => examShort(r.school_year, r.semester, r.period)),
    score: mine.map((r) => (isValid(r) ? Number(r.score) : null)),
    avg: mine.map((r) => { const a = avgOf(r); return a === null ? null : r1(a); }),
  };
}

// ---- 우수자 이미지(rHonorHtml L2739~L2752) ----
export interface HonorText { t1: string; t2a: string; t2b: string; t3: string }
/** 문구 4칸: 비우면 기본 문구(nm = 학원 표시 이름) */
export const honorTexts = (nm: string, year: number, sem: number, period: string, t: HonorText): HonorText =>
  ({ t1: t.t1 || nm + " 명예의 전당", t2a: t.t2a || nm, t2b: t.t2b || "내신우수", t3: t.t3 || `${year}학년도 ${sem}학기 ${period}고사` });
export interface HonorView { groups: number; cols: [HonorGroup, [string, string, string][]][][] }
const honorOut = (g: [HonorGroup, QRow[]][], real: boolean): HonorView => ({ groups: g.length, cols: honorCols(g).filter((c) => c.length).map((c) => c.map(([k, v]) => [k, v.map((r) =>
  [r.level === "고" ? r.school_name + r.grade : r.school_name, real ? nameDisp(r.name, r.name_no) : maskName(r.name), f1(Number(r.score))] as [string, string, string])])) });
/** 두 단 × 묶음 × 줄[학교(고등은 학교+학년) · 이름(real 이 아니면 가림) · 점수]. 빈 단은 뺀다 */
export function honorView(rows: QRow[], sem: number, period: string, cut: number, on: Record<HonorGroup, boolean>, real: boolean): HonorView {
  return honorOut(honorGroups(rows, sem, period, cut, on), real);
}
/** 묶음 순서를 지킨 채 학생 줄을 pages 쪽으로 고르게 나눔(검수 L-2: 그림 한 장이 브라우저 캔버스 한도를 넘지 않게). 묶음이 쪽을 넘어가면 다음 쪽에 같은 묶음 머리가 다시 나옴 */
export function honorSplit<T>(groups: [HonorGroup, T[]][], pages: number): [HonorGroup, T[]][][] {
  const flat = groups.flatMap(([k, v]) => v.map((x) => [k, x] as [HonorGroup, T]));
  const n = Math.max(1, Math.min(pages, flat.length || 1)), per = Math.ceil(flat.length / n);
  return Array.from({ length: n }, (_, i) => {
    const out: [HonorGroup, T[]][] = [];
    for (const [k, x] of flat.slice(i * per, (i + 1) * per)) { const last = out[out.length - 1]; if (last && last[0] === k) last[1].push(x); else out.push([k, [x]]); }
    return out;
  });
}
/** 저장용: pages 쪽으로 나눈 그림마다의 view(1쪽이면 honorView 와 같음) */
export function honorViewPages(rows: QRow[], sem: number, period: string, cut: number, on: Record<HonorGroup, boolean>, real: boolean, pages: number): HonorView[] {
  return honorSplit(honorGroups(rows, sem, period, cut, on), pages).map((g) => honorOut(g, real));
}
