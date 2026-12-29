// 실전특강 넣기: 원본 파일 읽기(순수 계산 — DB 에 닿지 않는다). class_import.ts 가 부른다.
//   ① 기록 엑셀(반 × 과목 시트) → 과제 · 적극성(주차마다) · 복습 1 · 2차 · 날짜 없는 횟수
//   ② 새 학기 자료 JSON(아래 PlanFile) → 요일 틀 · 날짜별 회차 · 진도 · 수업 계획서 · 과정 글 · 새학기 예정 · 담임 · 달력 · 모의고사 잇기
// 이름은 파일에만 있고 코드에는 없다. 읽지 못한 것은 지어내지 않고 멈추거나(머리글이 다름) 개수로 알린다.
//
// 엑셀 시트 짜임(시트 이름 '<반>반 <과목>', 머리글 두 줄, 셋째 줄부터 학생, 끝에 '평균' 줄):
//   학생명 · 결석횟수 · 지각횟수 · 미지참 횟수 · 저해사례횟수(날짜 없는 합계 → 옮겨 온 횟수 class.carried_counts, 원장님 12-28) ·
//   과제n (w주차) A~D · 적극성n (w주차) A~C · 복습1 · 복습2 · 복습TEST 평균. 모의고사 점수는 넣지 않는다.
//   셈한 점수(출결 · 교재 · 태도 · 과제 · 적극성 · 복습 · 모의 · 종합)는 넣은 뒤 대조(class_check.ts)에만 쓴다(totals).
import type { ReadSheet } from "../../web/src/shared/core/xlsx_read.ts";

export type Row = { t: string } & Record<string, unknown>;
export interface Person { name: string; center?: string; cls?: string }
export interface MockLink { no: number; school_year: number; round: number; on_date: string }
interface Cell { class: string; subject: string; staff?: string; note?: string }
/** 새 학기 자료 파일. 반은 짧은 이름(예: W1), 과목은 이름(앞부분만 같아도 됨), 날짜 YYYY-MM-DD, 시각 HH:MM */
export interface PlanFile {
  slots?: { weekday: number; start: string; end: string; cells: Cell[] }[];
  sessions?: { date: string; start?: string; end?: string; kind?: "class" | "holiday"; week?: number; note?: string; cells?: Cell[] }[];
  curriculum?: { no: number; category: "수학" | "과학"; subject: string; class: string; content: string }[];
  syllabus?: { subject: string; goal: string; content: string; diff: string; summary: string }[];
  letters?: { part: string; body: string }[];
  next?: (Person & { to: string })[];
  homeroom?: (Person & { staff: string })[];
  events?: { date: string; title: string; note?: string }[];
  mocks?: MockLink[];
}

/** 이름 견주기 꼴: 한글만(붙은 번호 · 괄호 속 영문 · 빈칸은 뺌). SQL 쪽 NM 과 같은 규칙 */
export const nm = (v: unknown): string => String(v ?? "").replace(/[^가-힣]/g, "");
/** 선생님 이름 뒤에 붙는 직함(견줄 때 뗀다) */
export const TITLES = "선생님|선생|쌤|부원장|원장|팀장|실장|부장|과장|강사|님";
/** 선생님 이름 견주기 꼴: nm 에서 뒤의 직함까지 뺌('홍길동T' · '홍길동 팀장님' → 홍길동). 두 글자는 남긴다. SQL 쪽 TNM 과 같은 규칙 */
export const tnm = (v: unknown): string => nm(v).replace(new RegExp(`^(.{2,}?)(${TITLES})+$`), "$1");
const txt = (v: unknown): string => String(v ?? "").trim();
/** 실제로 있는 날짜(02-31 같은 날은 아님). 여기서 거르지 않으면 미리 보기는 지나가고 넣을 때 실패한다 */
const isDay = (v: unknown): boolean => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v ?? "")); return !!m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toISOString().slice(0, 10) === m[0]; };
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface SheetSummary {
  sheets: number; students: number; hw: number; act: number; review: number[]; /** 평균에서 뺀 회(1차 · 2차) */ dropped: number[];
  /** dropped 가운데 평균 칸이 비어 있어 1차를 뺀 줄(1차만 있음) */ avg_blank: number;
  /** 날짜 없는 횟수의 합(회)과 그 줄 수(0 이 아닌 학생 × 과목) — 옮겨 온 횟수로 넣는다 */ no_date: Record<string, number>; no_date_rows: number;
  /** 평균 칸이 그 줄의 칸 값으로 셈한 것과 다른 줄(손으로 친 평균) — 값은 맞추지 않고 세기만 한다 */ typed: Record<string, number>;
  /** 알 수 없는 글자라 넣지 않은 칸 */ odd: number;
  /** 평균 칸이 1차 · 2차 어느 셈과도 다른 줄(손으로 적은 숫자) */ avg_differs: number;
}

/** 엑셀의 셈한 점수 칸(줄바꿈 · 빈칸 뺀 머리글) ↔ 서버 평가의 항목 이름 */
export const PARTS = {
  출결: { head: "출결점수", comp: "attendance" }, 교재: { head: "교재점수", comp: "textbook" }, 태도: { head: "수업태도점수", comp: "attitude" }, 과제: { head: "과제환산점수", comp: "homework" },
  적극성: { head: "적극성환산점수", comp: "activity" }, 복습: { head: "복습TEST평균", comp: "test" }, 모의: { head: "모의고사평균", comp: "mock" },
} as const;
/** 학생 × 과목의 셈한 점수(대조용 — 넣지 않는다). p = person 줄의 k */
export interface Total { p: string; cls: string; subject: string; total: number; parts: Record<string, number> }

const SHEET = /^(\S+)반\s+(\S+)$/;
/** 기록 엑셀 → 줄(person · rec · rev · cnt). centers = 학생 이름(견주기 꼴) → 센터 글자(석차원본 시트) */
export function readRecordSheets(sheets: ReadSheet[]): { rows: Row[]; summary: SheetSummary; totals: Total[] } {
  const sum: SheetSummary = { sheets: 0, students: 0, hw: 0, act: 0, review: [0, 0], dropped: [0, 0], avg_blank: 0, no_date: { 결석: 0, 지각: 0, 미지참: 0, 저해: 0 }, no_date_rows: 0, typed: { 과제: 0, 적극성: 0, 복습: 0 }, odd: 0, avg_differs: 0 };
  const centers = centersOf(sheets), people = new Map<string, string>(), rows: Row[] = [], totals: Total[] = [];
  for (const s of sheets) {
    const m = SHEET.exec(s.name.trim());
    if (!m || m[2] === "종합") continue;
    const [, cls, subject] = m;
    const heads = (s.rows[1] ?? []).map((c) => txt(c).replace(/\s+/g, ""));
    const at = (h: string) => heads.findIndex((x) => x === h);
    const weeks = (w: string) => heads.flatMap((h, j) => { const k = new RegExp(`^${w}\\d+\\((\\d+)주차\\)$`).exec(h); return k ? [{ j, week: Number(k[1]) }] : []; });
    const hw = weeks("과제"), act = weeks("적극성"), r1 = at("복습1"), r2 = at("복습2"), avg = r2 + 1, calc = Object.entries(PARTS).map(([k, v]) => [k, at(v.head)] as const), top = (s.rows[0] ?? []).map((c) => txt(c).replace(/\s+/g, "")), all = top.indexOf(`${subject}종합점수`); // 종합점수 머리글만 첫 줄에 있다
    const tot = { 결석: at("결석횟수"), 지각: at("지각횟수"), 미지참: at("미지참횟수"), 저해: at("저해사례횟수") };
    if (txt(s.rows[0]?.[0]) !== "학생명" || !hw.length || hw.length !== act.length || r1 < 0 || r2 !== r1 + 1 || all < 0 || calc.some(([, j]) => j < 0) || Object.values(tot).some((j) => j < 0)) {
      throw new Error(`시트 '${cls}반 ${subject}' 의 머리글이 아는 꼴과 다릅니다. 아무것도 하지 않았습니다.`);
    }
    sum.sheets++;
    const seen = new Set<string>();
    for (const r of s.rows.slice(2)) {
      const name = txt(r[0]);
      if (!name) continue;
      if (/평균/.test(name)) break;
      if (seen.has(name)) throw new Error(`시트 '${cls}반 ${subject}' 에 같은 이름이 두 줄 있습니다. 어느 학생인지 정할 수 없어 멈춥니다.`);
      seen.add(name);
      const pk = `${cls}|${name}`;
      if (!people.has(pk)) { people.set(pk, `s${people.size + 1}`); rows.push({ t: "person", k: people.get(pk), name: nm(name), center: centers.get(nm(name)) ?? "", cls }); }
      const p = people.get(pk)!, val = (j: number) => { const v = j < 0 ? "" : r[j]; return v === "" || v == null || !Number.isFinite(Number(v)) ? 0 : Number(v); };
      totals.push({ p, cls, subject, total: val(all), parts: Object.fromEntries(calc.map(([k, j]) => [k, val(j)])) });
      const got: Record<"과제" | "적극성", string[]> = { 과제: [], 적극성: [] };
      // 날짜 없는 횟수: 0~200 의 정수만(아니면 넣지 않고 '읽지 못한 칸'으로 센다)
      const cnt = Object.fromEntries(Object.entries(tot).map(([k, j]) => { const v = txt(r[j]), n = v === "" ? 0 : Number(v); if (!Number.isInteger(n) || n < 0 || n > 200) { sum.odd++; return [k, 0]; } sum.no_date[k] += n; return [k, n]; }));
      if (Object.values(cnt).some((n) => n > 0)) { sum.no_date_rows++; rows.push({ t: "cnt", p, cls, subject, abs: cnt["결석"], late: cnt["지각"], book: cnt["미지참"], beh: cnt["저해"] }); }
      const grade = (j: number, ok: RegExp) => { const v = txt(r[j]).toUpperCase(); if (v && !ok.test(v)) { sum.odd++; return null; } return v || null; };
      for (const h of hw) {
        const a = act.find((x) => x.week === h.week);
        const g = grade(h.j, /^[A-D]$/), v = a ? grade(a.j, /^[A-C]$/) : null;
        if (g) { sum.hw++; got.과제.push(g); }
        if (v) { sum.act++; got.적극성.push(v); }
        if (g || v) rows.push({ t: "rec", p, cls, subject, week: h.week, hw: g, act: v });
      }
      const PT: Record<string, number> = { A: 100, B: 60, C: 20, D: 0 };
      for (const k of ["과제", "적극성"] as const) {
        const j = at(PARTS[k].head), mean = got[k].length ? got[k].reduce((x, g) => x + PT[g], 0) / got[k].length : 0;
        if (j >= 0 && Math.abs(val(j) - mean) > 0.01) sum.typed[k]++;
      }
      // 빈칸만 있는 칸은 빈 것(0점이 아님), 숫자가 아닌 글자는 넣지 않고 센다. 평균 칸이 글자면 비었다고 보지 않는다(NaN — 어느 회도 빼지 않음)
      const num = (j: number, text: null | number = null) => { const v = txt(r[j]); if (v === "") return null; if (Number.isFinite(Number(v))) return Number(v); sum.odd++; return text; };
      const a = num(r1), b = num(r2), v = num(avg, NaN), near = (x: number | null, y: number | null) => x === y || (x != null && y != null && Math.abs(x - y) < 0.01);
      // 평균 칸이 한 회 점수와만 같으면 다른 회를 뺀 것(기록표 식이 AVERAGE 말고 '2차만' · MAX(둘 중 높은 것)인 학생) → 뺀 회를 빼기로. 2차가 비었는데 평균도 비었으면 1차를 뺀 것. 둘의 평균과 같으면 그대로
      const mean = a != null && b != null ? (a + b) / 2 : a ?? b, one = !near(v, mean);
      const drop = [a != null && one && near(v, b), b != null && one && near(v, a)];
      if (one && !drop[0] && !drop[1]) { sum.avg_differs++; sum.typed.복습++; }
      drop.forEach((d, i) => { if (d) sum.dropped[i]++; });
      if (drop[0] && v == null) sum.avg_blank++;
      [a, b].forEach((x, i) => {
        if (x == null) return;
        if (x < 0 || x > 100) { sum.odd++; return; }
        sum.review[i]++;
        rows.push({ t: "rev", p, cls, subject, no: i + 1, score: x, state: drop[i] ? "빼기" : "응시" });
      });
    }
  }
  if (!sum.sheets) throw new Error("'<반>반 <과목>' 시트가 없습니다. 실전특강 기록 엑셀인지 확인하세요. 아무것도 하지 않았습니다.");
  sum.students = people.size;
  return { rows, summary: sum, totals };
}

/** 이름 · 센터 칸이 함께 있는 시트(석차원본)에서 센터 글자. 한 이름에 센터가 둘이면 비운다 */
function centersOf(sheets: ReadSheet[]): Map<string, string> {
  const out = new Map<string, string>(), s = sheets.find((x) => x.name.trim().startsWith("석차원본"));
  const head = (s?.rows[0] ?? []).map(txt), c = head.indexOf("센터");
  if (s && c > 0) for (const r of s.rows.slice(1)) { const n = nm(r[0]), v = txt(r[c]); if (n) out.set(n, out.has(n) && out.get(n) !== v ? "" : v); }
  return out;
}

/** 모의고사 잇기 옵션 '1:2028-1:2026-11-07,2:…' (회:학년도-차수:날짜) */
export function mocksOpt(v: string): MockLink[] {
  return v.split(",").map((x) => {
    const m = /^(\d{1,2}):(\d{4})-(\d{1,2}):(\d{4}-\d{2}-\d{2})$/.exec(x.trim());
    if (!m || !isDay(m[4])) throw new Error("--record-mocks 는 회:학년도-차수:날짜 모양이고 실제로 있는 날짜여야 합니다(예: 1:2028-1:2026-11-07).");
    return { no: Number(m[1]), school_year: Number(m[2]), round: Number(m[3]), on_date: m[4] };
  });
}

const bad = (what: string, i: number) => new Error(`새 학기 자료의 ${what} ${i + 1}번째 줄이 모양에 맞지 않습니다. 아무것도 하지 않았습니다.`);
/** 새 학기 자료 → 줄. 모양이 틀리면 접속하기 전에 멈춘다(값은 오류 글에 내지 않는다) */
export function readPlan(f: PlanFile): Row[] {
  const rows: Row[] = [], cells = (cs: Cell[] | undefined, what: string, i: number) => (cs ?? []).map((c) => {
    if (!txt(c.class) || !txt(c.subject)) throw bad(what, i);
    return { cls: txt(c.class), subject: txt(c.subject), staff: tnm(c.staff), note: txt(c.note) };
  });
  (f.slots ?? []).forEach((x, i) => {
    if (!Number.isInteger(x.weekday) || x.weekday < 0 || x.weekday > 6 || !HM.test(x.start) || !HM.test(x.end)) throw bad("요일 틀", i);
    rows.push({ t: "slot", weekday: x.weekday, start: x.start, end: x.end, sort: i + 1, cells: cells(x.cells, "요일 틀", i) });
  });
  const weekNos = new Set<number>();
  (f.sessions ?? []).forEach((x, i) => {
    const off = x.kind === "holiday";
    if (!isDay(x.date) || (!off && (!HM.test(x.start ?? "") || !HM.test(x.end ?? "") || !Number.isInteger(x.week)))) throw bad("회차", i);
    if (!off) weekNos.add(x.week!);
    rows.push({ t: "sess", date: x.date, start: off ? "" : x.start, end: off ? "" : x.end, kind: off ? "holiday" : "class", label: off ? "" : `${x.week}주차`, note: txt(x.note), cells: off ? [] : cells(x.cells, "회차", i) });
  });
  (f.curriculum ?? []).forEach((x, i) => {
    if (!Number.isInteger(x.no) || !["수학", "과학"].includes(x.category) || !txt(x.content) || !txt(x.class) || !txt(x.subject)) throw bad("진도", i);
    weekNos.add(x.no);
    rows.push({ t: "curr", no: x.no, category: x.category, subject: txt(x.subject), cls: txt(x.class), content: txt(x.content) });
  });
  for (const no of [...weekNos].sort((a, b) => a - b)) for (const category of ["수학", "과학"]) rows.push({ t: "week", no, category, label: `${no}주차` });
  const LEN = { goal: 140, content: 260, diff: 260, summary: 160 } as const;
  (f.syllabus ?? []).forEach((x, i) => {
    if (!txt(x.subject) || Object.entries(LEN).some(([k, n]) => [...txt(x[k as keyof typeof LEN])].length > n)) throw bad("수업 계획서", i);
    rows.push({ t: "syl", subject: txt(x.subject), goal: txt(x.goal), content: txt(x.content), diff: txt(x.diff), summary: txt(x.summary) });
  });
  (f.letters ?? []).forEach((x, i) => {
    if (!["overview", "rules", "notice", "plan_diff", "tt_rules"].includes(x.part) || !txt(x.body) || [...txt(x.body)].length > 3000) throw bad("과정 글", i);
    rows.push({ t: "letter", part: x.part, body: txt(x.body) });
  });
  const people = new Map<string, string>();
  const person = (x: Person, what: string, i: number) => {
    const n = nm(x.name), key = `${n}|${txt(x.center)}|${txt(x.cls)}`;
    if (n.length < 2) throw bad(what, i);
    if (!people.has(key)) { people.set(key, `n${people.size + 1}`); rows.push({ t: "person", k: people.get(key), name: n, center: txt(x.center), cls: txt(x.cls) }); }
    return people.get(key);
  };
  (f.next ?? []).forEach((x, i) => { if (!txt(x.to)) throw bad("새학기 반", i); rows.push({ t: "next", p: person(x, "새학기 반", i), cls: txt(x.to) }); });
  (f.homeroom ?? []).forEach((x, i) => { if (!tnm(x.staff)) throw bad("담임", i); rows.push({ t: "home", p: person(x, "담임", i), staff: tnm(x.staff) }); });
  (f.events ?? []).forEach((x, i) => { if (!isDay(x.date) || !txt(x.title)) throw bad("달력", i); rows.push({ t: "event", date: x.date, title: txt(x.title), note: txt(x.note) }); });
  (f.mocks ?? []).forEach((m, i) => { if (![m.no, m.school_year, m.round].every(Number.isInteger) || m.no < 1 || m.no > 99 || !isDay(m.on_date)) throw bad("모의고사 잇기", i); rows.push({ t: "mock", term: "plan", ...m }); });
  return rows;
}

/** 줄 묶음 → 넣을 자료(줄 번호 i 를 붙임). 대조값: 줄 수 그대로 다 가려졌고, 넣은 뒤 다시 보면 '넣을 것'이 0 */
export function toExtract(rows: Row[]) {
  return { rows: rows.map((r, i) => ({ ...r, i })), check: { rows: rows.length, left: 0 } };
}
