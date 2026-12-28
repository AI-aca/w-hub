// 분석(문항) 계산 파일 하나(서버·화면이 같이 쓴다 — 화면은 web/src/shared/core/paper_calc.ts 가 이 파일을 다시 내보낸다). 5-D.
// 원본 내신 사이트 index.html(2385805)의 문항 분석 계산을 그대로 옮긴 것. 원본 함수는 tests/server/wnaesin/paper_original.js 에 손대지 않고 떼어 두었고,
// tests/e2e/paper_compare.spec.ts 가 무작위 자료로 둘을 비교한다(차이 0). 대조표 번호: 53번 §3 C-14~C-20·C-25·C-26, §3-1.
// 이 파일은 아무것도 가져오지 않는다(서버·화면·시험 어디서나 그대로 돌아가게).
import { josa } from "./josa.ts";

export const QF = ["no", "form", "source", "qtype", "unit", "difficulty", "variant", "content", "note"] as const;
export type QField = typeof QF[number];
export type Question = Record<QField, string>;
export const CODE_KINDS = ["form", "source", "qtype", "unit", "difficulty", "variant"] as const;
export type CodeKind = typeof CODE_KINDS[number];
export type Layout = "basic" | "english";
/** 선택 목록 종류 이름(KIND_LABEL L798) */
export const KIND_LABEL: Record<CodeKind, string> = { form: "형태", source: "출처", qtype: "유형", unit: "단원", difficulty: "난이도", variant: "변형 유무" };
/** 칸 이름(FIELD L799) */
export const FIELD_LABEL: Record<QField, string> = { no: "번호", form: "형태", source: "출처", qtype: "유형", unit: "단원", difficulty: "난이도", variant: "변형 유무", content: "문항 내용", note: "비고" };
/** 문항 리포트·출제 통계 도넛 색(PALETTE L821) */
export const PALETTE = ["#8b7cff", "#45d4c8", "#e6c27a", "#f472b6", "#60a5fa", "#a3e635", "#fb923c", "#c084fc", "#2dd4bf", "#f87171", "#94a3b8", "#facc15", "#34d399", "#818cf8", "#fda4af"];
export const LEVEL_NAME = (l: string): string => ({ 중: "중학교", 고: "고등학교" } as Record<string, string>)[l] || `${l}학교`;
/** 시험 4개(EXAMS4 L806) */
export const PAPER_SLOTS: [number, "중간" | "기말"][] = [[1, "중간"], [1, "기말"], [2, "중간"], [2, "기말"]];
/** 원본 서버 한도(§3-1): 문항 200개, 내용·비고 2,000자, 총평 10,000자, 비고(메모) 2,000자 */
export const PAPER_LIMIT = { questions: 200, content: 2000, comment: 10000, memo: 2000, author: 40 };

/** 입력 칸(layout L810): basic = 번호·형태·유형·단원·난이도·내용·비고, english = 번호·형태·출처·유형·난이도(고등은 변형 유무)·내용·비고 */
export function fieldsOf(layout: string, level: string): QField[] {
  if (layout === "english") return level === "고" ? ["no", "form", "source", "qtype", "variant", "content", "note"] : ["no", "form", "source", "qtype", "difficulty", "content", "note"];
  return ["no", "form", "qtype", "unit", "difficulty", "content", "note"];
}
/** 출제 통계 그래프 6개(chartPlan L814) */
export function chartPlan(layout: string, level: string): [CodeKind, "doughnut" | "bar"][] {
  if (layout === "english") {
    const d: CodeKind = level === "고" ? "variant" : "difficulty";
    return [["form", "doughnut"], ["source", "doughnut"], [d, "doughnut"], ["qtype", "doughnut"], ["qtype", "bar"], ["source", "bar"]];
  }
  return [["form", "doughnut"], ["unit", "doughnut"], ["difficulty", "doughnut"], ["qtype", "doughnut"], ["unit", "bar"], ["difficulty", "bar"]];
}
/** 엑셀 업로드 필수 열(upRequired L1397): 비고 빼고, 영어는 문항 내용도 선택 */
export const uploadRequired = (layout: string, level: string): QField[] => fieldsOf(layout, level).filter((f) => f !== "note" && !(f === "content" && layout === "english"));

/** 빈 문항 한 줄 */
export const blankQ = (): Question => Object.fromEntries(QF.map((f) => [f, ""])) as Question;
/** 문항 n개 더하기(addRows L1230): 앞 줄의 형태·출처·유형·단원·난이도·변형을 복사, 번호는 앞 번호(숫자일 때)+1, 첫 줄은 1 */
export function addRows(rows: Question[], n: number): Question[] {
  for (let k = 0; k < n; k++) {
    const prev = rows[rows.length - 1];
    const row = blankQ();
    if (prev) {
      for (const f of ["form", "source", "qtype", "unit", "difficulty", "variant"] as const) row[f] = prev[f] || "";
      const pn = parseInt(prev.no, 10); row.no = Number.isFinite(pn) ? String(pn + 1) : "";
    } else row.no = "1";
    rows.push(row);
  }
  return rows;
}

/** 교육과정(curOf L1206, C-14): 학년도 − 학년 ≥ 2024 이면 22개정 — naesin_calc 과 같은 식 */
export const curOf = (year: number, grade: number): "22개정" | "15개정" => (Number(year) - Number(grade) >= 2024 ? "22개정" : "15개정");
/** 단원 고르기 목록(unitOptions·sortUnits L1209~L1218): 선택 목록 중 '[급학년]' 으로 시작하고 그 학년도 개정으로 끝나는 것(목록 순서). 지금 값이 없으면 끝에 붙임 */
export function unitOptions(units: string[], level: string, grade: number, year: number, v: string): string[] {
  const tag = `[${level}${grade}]`, cur = `(${curOf(year, grade)})`;
  const list = units.filter((u) => u.startsWith(tag) && u.endsWith(cur));
  if (v && !list.includes(v)) list.push(v);
  return list;
}
/** 저장할 때 단원에 개정 표시 붙이기(원본 서버 tagUnits L99~L105, C-14): '[중2] …' 처럼 학년 표시가 있고 '(15개정)/(22개정)' 이 없으면
 *  **시험의** 학년도·학년으로 정한 개정을 붙임(단원 앞 [중N] 의 학년이 아님 — 2026학년도 중3 시험의 [중2] 단원은 15개정).
 *  원본 줄과 대조: tests/server/paper_server_compare_test.ts */
export function tagUnit(unit: string, year: number, grade: number): string {
  const u = String(unit ?? "").trim();
  if (!/^\[(중|고)[1-3]\]/.test(u) || /\((15|22)개정\)$/.test(u)) return unit; // 원본처럼 붙이지 않을 때는 받은 그대로(저장 칸은 이미 앞뒤 공백 정리됨)
  return `${u} (${curOf(year, grade)})`;
}
/** 단원 이름에서 [중2]·(22개정) 떼기(cleanUnit L1544) */
export const cleanUnit = (u: string): string => String(u || "").replace(/^\[[^\]]+\]\s*/, "").replace(/\s*\((15|22)개정\)$/, "");
/** 난이도 단계 0(가장 어려움)~4(가장 쉬움)(diffRank L1546, C-16) */
export function diffRank(v: string, order: string[] = []): number {
  const k = ({ "특": 0, "상": 1, "중": 3, "하": 4, "유": 1, "무": 3 } as Record<string, number>)[String(v || "").trim()[0]];
  if (k !== undefined) return k;
  const i = order.indexOf(v);
  return i < 0 ? 4 : Math.min(4, Math.round(i * 4 / Math.max(order.length - 1, 1)));
}
/** 난이도 보정(normValue L1523, C-15): basic 형식 과목의 난이도 '특별' → '특상' */
export const normValue = (layout: string, field: string, v: string): string => (layout === "basic" && field === "difficulty" && v === "특별" ? "특상" : v);
/** 중간/기말 글자 정리(normTerm L1522) */
export const normTerm = (t: string): "중간" | "기말" | null => (/기말/.test(t) ? "기말" : /중간/.test(t) ? "중간" : null);
/** 학년 칸 글 → 학년(과 적혀 있으면 학교급). '2' · '2학년' · '중2' · '중학교 2학년' · '２' · ' 2 ' 를 모두 읽는다. 못 읽으면 null(원본은 숫자만 읽어 '2학년' 줄이 말없이 빠졌음, 12-28) */
export function parseGrade(t: string): { grade: number; level: "" | "중" | "고" } | null {
  const s = String(t || "").normalize("NFKC").trim();
  const m = s.match(/^(중|고)?(?:등|학교|등학교)?\s*(\d+)\s*(?:학년)?$/);
  if (m) return { grade: Number(m[2]), level: (m[1] ?? "") as "" | "중" | "고" };
  return s !== "" && Number.isInteger(Number(s)) ? { grade: Number(s), level: "" } : null;
}
/** '26년 1학기'·'2026학년도 2학기' → 학년도·학기(parseSem L1515) */
export function parseSem(t: string): { year: number; semester: number } | null {
  const s = String(t || "");
  const y = s.match(/(\d{4}|\d{2})\s*(년|학년도)?/); const m = s.match(/([12])\s*학기/);
  if (!y || !m) return null;
  let year = Number(y[1]); if (year < 100) year += 2000;
  return { year, semester: Number(m[1]) };
}

// ---- 시트 읽기(C-25·C-26) ----
/** CSV·TSV 나누기(parseDelimited L1487): 따옴표 안 구분자·줄바꿈·"" 처리, 빈 줄 뺌 */
export function parseDelimited(text: string, D: string): string[][] {
  const out: string[][] = []; let row: string[] = [], cell = "", q = false;
  text = String(text || "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"' && cell === "") q = true;
    else if (ch === D) { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); out.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); out.push(row); }
  return out.filter((r) => r.some((c) => c.trim() !== ""));
}
type HKey = QField | "school" | "semtext" | "term" | "grade" | "author" | "comment";
/** 제목 줄 별칭(HEADERS L1503) */
const HEADERS: [RegExp, HKey][] = [
  [/^학교$/, "school"], [/^학기$/, "semtext"], [/^(중간\/기말|구분|시험)$/, "term"], [/^학년$/, "grade"],
  [/^(문항번호|번호)$/, "no"], [/^(문항형태|형태|문제 ?형태)$/, "form"], [/^출처$/, "source"], [/^유형$/, "qtype"],
  [/^단원$/, "unit"], [/^난이도$/, "difficulty"], [/^변형 ?유무$/, "variant"], [/^(문항 ?내용|세부 ?내용)$/, "content"],
  [/^비고/, "note"], [/(작성자|담당자)/, "author"], [/(총평|코멘트\(|시험 특징)/, "comment"],
];
export type HMap = Partial<Record<HKey, number>>;
/** 제목 줄 → 열 번호(headerMap L1509): 같은 열이 여러 별칭에 맞으면 앞 것, 같은 뜻 열이 둘이면 앞 열 */
export function headerMap(row: string[]): HMap {
  const m: HMap = {};
  row.forEach((h, i) => { const t = String(h).trim(); for (const [re, k] of HEADERS) if (re.test(t) && !(k in m)) { m[k] = i; break; } });
  return m;
}
export const rowFromHeader = (r: string[], m: HMap): Record<string, string> => {
  const o: Record<string, string> = {};
  for (const k in m) o[k] = String(r[m[k as HKey]!] ?? "").trim();
  return o;
};
export interface Sheet { name: string; grid: string[][] }
export interface ExamCtx { layout: string; level: string; schoolName: string; grade: number; year: number; sem: number; period: string }
/** 넣지 않는 문항 줄 하나: 시트 · 엑셀 줄 번호 · 까닭 */
export interface SkipRow { sheet: string; row: number; why: string }
/** total = 문항 칸에 글이 있는 줄 수(= 넣는 문항 + 빠지는 줄), skips = 빠지는 줄, rows = 넣는 문항마다의 엑셀 줄 번호 */
export interface Extracted { qs: Record<string, string>[]; comment: string; author: string; used: string[]; errors: string[]; total: number; skips: SkipRow[]; rows: number[] }
const LABEL_C = /^(문항\s*분석\s*)?(총평|코멘트)/, LABEL_A = /^(코멘트\s*)?(작성자|담당자)/;
/** 엑셀 업로드에서 지금 시험의 문항·총평·작성자 찾기(extractExam L1399, C-25) */
export function extractExam(sheets: Sheet[], c: ExamCtx): Extracted {
  const req = uploadRequired(c.layout, c.level);
  const out: Extracted = { qs: [], comment: "", author: "", used: [], errors: [], total: 0, skips: [], rows: [] };
  /** 지금 시험의 줄이 아니면 그 까닭, 맞으면 "" */
  const otherWhy = (o: Record<string, string>): string => {
    if (o.school && c.schoolName && o.school !== c.schoolName) return `다른 학교(${o.school})`;
    if (o.grade) {
      const g = parseGrade(o.grade);
      if (!g) return `학년 ${josa(`‘${o.grade}’`, "을")} 읽지 못함`;
      if (g.grade !== c.grade || (g.level && c.level && g.level !== c.level)) return `다른 학년(${o.grade})`;
    }
    if (o.term) {
      const t = normTerm(o.term);
      if (t !== c.period) return t ? `다른 시험(${o.term})` : `중간/기말 ${josa(`‘${o.term}’`, "을")} 읽지 못함`;
    }
    if (o.semtext) {
      const p = parseSem(o.semtext);
      if (p ? p.semester !== c.sem || p.year !== c.year : !new RegExp(`${c.sem}\\s*학기`).test(o.semtext)) return p || /[12]\s*학기/.test(o.semtext) ? `다른 학기(${o.semtext})` : `학기 ${josa(`‘${o.semtext}’`, "을")} 읽지 못함`;
    }
    return "";
  };
  for (const { name, grid } of sheets) {
    let hi = -1, m: HMap = {};
    for (let i = 0; i < Math.min(grid.length, 15); i++) {
      const mm = headerMap(grid[i]);
      if (Object.keys(mm).filter((k) => (QF as readonly string[]).includes(k) || k === "comment").length >= 1 && (req.some((k) => k in mm) || "comment" in mm)) { hi = i; m = mm; break; }
    }
    const qCols = req.filter((k) => k in m);
    let qs: Record<string, string>[] = [], comment = "", author = "", at: number[] = [];
    const labelAt = (r: string[]) => { const ci = r.findIndex((x) => String(x).trim()); return ci < 0 ? null : { c: ci, t: String(r[ci]).trim() }; };
    const labelRows = new Set<number>();
    grid.forEach((r, i) => {
      if (i === hi) return;
      const L = labelAt(r); if (!L) return;
      const rest = r.slice(L.c + 1).map((x) => String(x).trim()).filter(Boolean).join(" ");
      if (LABEL_C.test(L.t) && L.t.length <= 12) {
        labelRows.add(i); let txt = rest || L.t.replace(LABEL_C, "").replace(/^[\s:：]+/, "");
        if (!txt) {
          const lines: string[] = [];
          for (let j = i + 1; j < grid.length; j++) {
            const t = grid[j].map((x) => String(x).trim()).filter(Boolean).join(" "); if (!t) break;
            const L2 = labelAt(grid[j]); if (L2 && LABEL_A.test(L2.t)) break;
            lines.push(t); labelRows.add(j);
          }
          txt = lines.join("\n");
        }
        if (txt && !comment) comment = txt;
      } else if (LABEL_A.test(L.t) && L.t.length <= 10) { labelRows.add(i); if (rest && !author) author = rest; }
    });
    if (hi >= 0) {
      const all = grid.slice(hi + 1).map((r, k) => ({ i: hi + 1 + k, o: rowFromHeader(r, m) })).filter(({ i }) => !labelRows.has(i)).map((x) => ({ ...x, why: otherWhy(x.o) }));
      const rows = all.filter((x) => !x.why), hasQ = ({ o }: { o: Record<string, string> }) => QF.some((f) => o[f]);
      if (qCols.length) {
        const miss = req.filter((k) => !(k in m));
        if (miss.length) { out.errors.push(`'${name}' 시트에 ${miss.map((k) => FIELD_LABEL[k]).join(", ")} 열이 없습니다.`); continue; }
        const inQ = rows.filter(hasQ), used1 = out.qs.length > 0; // 문항은 앞 시트 하나 것만 넣는다(원본과 같음)
        qs = inQ.map(({ o }) => o); at = inQ.map(({ i }) => i + 1);
        out.total += all.filter(hasQ).length;
        for (const x of all.filter(hasQ)) if (x.why || used1) out.skips.push({ sheet: name, row: x.i + 1, why: x.why || "앞 시트의 문항만 넣음" });
      }
      if ("comment" in m && !comment) comment = (rows.find(({ o }) => o.comment) || { o: {} as Record<string, string> }).o?.comment || "";
      if ("author" in m && !author) author = (rows.find(({ o }) => o.author) || { o: {} as Record<string, string> }).o?.author || "";
    }
    if (qs.length || comment || author) {
      out.used.push(`${name}${qs.length ? ` (문항 ${qs.length})` : ""}${comment ? " (총평)" : ""}`);
      if (qs.length && !out.qs.length) { out.qs = qs; out.rows = at; }
      if (comment && !out.comment) out.comment = comment;
      if (author && !out.author) out.author = author;
    }
  }
  return out;
}
/** 업로드 적용: 읽은 문항 → 칸 9개(normValue 보정) */
export const toQuestions = (layout: string, qs: Record<string, string>[]): Question[] =>
  qs.map((o) => Object.fromEntries(QF.map((f) => [f, normValue(layout, f, o[f] || "")])) as Question);

/** 영어(출처·유형형) 출처 고르기에 늘 두는 값: 듣기 문항은 따로 칸 없이 출처 '듣기'로 넣는다(원장님 12-22 15번). 설정의 출처 목록에 없어도 고를 수 있게 — 저장된 값은 그대로 */
export const EN_SOURCE_ALWAYS = "듣기";
/** 선택 목록에 없는 값(막지 않고 알리기만): 몇째 문항 · 칸 · 값. 단원은 개정 표시를 붙여 견준다(저장할 때와 같음).
 *  목록이 비어 있는 칸은 보지 않되, 단계가 정해진 난이도 · 변형 유무는 아는 값(STEP 으로 시작 · known = 같은 작업공간 다른 과목 · 학교급의 목록)이 아니면 센다(12-28: 빈 목록이면 난이도 '7.5점'이 말없이 들어감) */
// 코드에 있는 단계 말: 특·상·중·하 · 유·무 = 위 diffRank(특상 · 특별 · 중상 · '상(예외/변형)' 도 이 글자로 시작) · 최상·기초 = 온라인 진단 DIFFS · 변형 '기타' = 실제 선택 목록(12-28 확인). AI 분석 AN_DIFFS(하·중·상·특상)도 여기 들어감 — 시험(import_tell)이 서로 맞는지 본다
const STEP: Partial<Record<CodeKind, string[]>> = { difficulty: ["특", "상", "중", "하", "최상", "기초"], variant: ["유", "무", "기타"] };
export function offList(layout: string, level: string, year: number, grade: number, qs: Question[], codes: (k: CodeKind) => string[], known: (k: CodeKind) => string[] = () => []): { i: number; field: CodeKind; value: string }[] {
  const ok = (k: CodeKind, v: string) => STEP[k]!.some((x) => v.trim().startsWith(x)) || known(k).includes(v);
  const kinds = fieldsOf(layout, level).filter((f): f is CodeKind => (CODE_KINDS as readonly string[]).includes(f)).map((k) => ({ k, set: new Set(codes(k)) })).filter((x) => x.set.size || STEP[x.k]);
  return qs.flatMap((q, i) => kinds.filter(({ k, set }) => q[k] && !set.has(q[k]) && (set.size || !ok(k, q[k])) && !(k === "source" && layout === "english" && q[k] === EN_SOURCE_ALWAYS) && !(k === "unit" && set.has(tagUnit(q[k], year, grade)))).map(({ k }) => ({ i, field: k, value: q[k] })));
}

/** 일괄 가져오기 파일 구분(classify L2007): 첫 줄에 학교·학기·중간/기말·학년 + 총평 → 총평 파일, + 번호 → 문항 파일 */
export function classify(grid: string[][]): "comment" | "question" | null {
  if (!grid.length) return null;
  const m = headerMap(grid[0]);
  const base = "school" in m && "semtext" in m && "term" in m && "grade" in m;
  if (base && "comment" in m) return "comment";
  if (base && "no" in m) return "question";
  return null;
}
export interface ImportFile { name: string; subject: string; kind: "comment" | "question" | null; grid: string[][] }
export interface ImportGroup { subject: string; school: string; year: number; semester: number; term: string; grade: number; questions?: Question[]; comment?: string; author?: string }
/** 일괄 가져오기 묶기(buildImport L2047, C-26): (과목·학교·학년도·학기·시험·학년) 묶음, 문항 파일 먼저, 총평 파일이 총평·작성자를 덮음 */
export function buildImport(files: ImportFile[], known: Set<string>, layoutOf: (subject: string) => string): { groups: ImportGroup[]; qn: number; cn: number; skipped: string[]; newSchools: string[]; whys: string[] } {
  const sources = files.filter((f) => f.kind).map((f) => ({ ...f }));
  if (!sources.length) throw new Error("가져올 CSV 파일을 먼저 고르세요.");
  const groups = new Map<string, ImportGroup>(); const skipped: string[] = [], whys: string[] = []; const newSchools = new Set<string>();
  let qn = 0, cn = 0;
  sources.sort((a, b) => Number(a.kind === "comment") - Number(b.kind === "comment"));
  for (const src of sources) {
    const m = headerMap(src.grid[0]);
    src.grid.slice(1).forEach((r, i) => {
      const o = rowFromHeader(r, m);
      const sem = parseSem(o.semtext), term = normTerm(o.term), grade = parseGrade(o.grade)?.grade ?? 0;
      if (!o.school || !sem || !term || ![1, 2, 3].includes(grade)) {
        if (!Object.values(o).some(Boolean)) return;
        const bad = [!o.school ? "학교 없음" : "", !sem ? `학기 ‘${o.semtext}’` : "", !term ? `중간/기말 ‘${o.term}’` : "", ![1, 2, 3].includes(grade) ? `학년 ‘${o.grade}’` : ""].filter(Boolean);
        skipped.push(`${src.name} ${i + 2}행`); whys.push(`${src.name} ${i + 2}행: ${bad.join(", ")}`);
        return;
      }
      if (!known.has(o.school)) newSchools.add(o.school);
      const k = [src.subject, o.school, sem.year, sem.semester, term, grade].join("|");
      if (!groups.has(k)) groups.set(k, { subject: src.subject, school: o.school, year: sem.year, semester: sem.semester, term, grade });
      const g = groups.get(k)!;
      if (src.kind === "question") { (g.questions ||= []).push(Object.fromEntries(QF.map((f) => [f, normValue(layoutOf(src.subject), f, o[f] || "")])) as Question); qn++; }
      else { g.comment = o.comment || ""; if ("author" in m) g.author = o.author || ""; cn++; }
    });
  }
  return { groups: [...groups.values()], qn, cn, skipped, newSchools: [...newSchools], whys };
}

// ---- 문항 리포트·출제 통계(C-17·C-19·C-20) ----
export type Entry = [string, number];
/** 칸 값별 개수(countBy L1534): 빈칸은 '(미입력)', 처음 나온 순서 */
export function countBy(list: Partial<Question>[], f: QField): Entry[] {
  const m = new Map<string, number>();
  for (const q of list) { const k = q[f] || "(미입력)"; m.set(k, (m.get(k) || 0) + 1); }
  return [...m.entries()];
}
/** 선택 목록 순서로(orderBy L1538): 목록 밖은 뒤로, 같으면 개수 큰 순 */
export function orderBy(entries: Entry[], order: string[]): Entry[] {
  return entries.sort((a, b) => { const ia = order.indexOf(a[0]), ib = order.indexOf(b[0]); return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || b[1] - a[1]; });
}
/** 도넛 항목(rpDonut L1553): 0개·'(미입력)' 빼고, 6개를 넘으면 상위 5개 + '그 외' */
export function donutList(entries: Entry[]): Entry[] {
  let list = entries.filter(([k, c]) => c > 0 && k !== "(미입력)");
  if (list.length > 6) { const rest = list.slice(5).reduce((t, e) => t + e[1], 0); list = [...list.slice(0, 5), ["그 외", rest]]; }
  return list;
}
/** 도넛 색(rpPal L1551) */
export const palColor = (k: string, i: number): string => (k === "그 외" && i === 5 ? "#9aa1b5" : PALETTE[i % PALETTE.length]);
export interface Panel { label: string; entries: Entry[]; diff: boolean; clean: boolean }
export interface ReportView {
  eng: boolean; dkey: "difficulty" | "variant"; isVar: boolean; curTxt: string; n: number; formTxt: string; hard: number; pct: number;
  kinds: number; kindsLabel: string; hardLabel: string; panels: Panel[]; dOrder: string[];
}
/** 문항 리포트 수치(renderReport L1636~L1686): 총 문항·형태별 수·상위 난이도(또는 변형) 비율·출제 단원(영어는 유형) 수·도넛 3개 */
export function reportView(qs: Question[], layout: string, level: string, year: number, grade: number, codes: (kind: CodeKind) => string[]): ReportView {
  const eng = layout === "english", dkey = eng && level === "고" ? "variant" : "difficulty";
  const curTxt = !eng ? `${curOf(year, grade) === "22개정" ? "2022" : "2015"} 개정 교육과정` : "";
  const dOrder = codes(dkey);
  const dIdx = (v: string) => diffRank(v, dOrder);
  const diffEntries = countBy(qs, dkey).sort((a, b) => dIdx(a[0]) - dIdx(b[0]));
  const n = qs.length;
  const pct = (k: number) => (n ? Math.round(k * 100 / n) : 0);
  const byN = (f: QField) => countBy(qs, f).sort((a, b) => b[1] - a[1]);
  const isVar = dkey === "variant";
  const forms = countBy(qs, "form").filter(([k]) => k !== "(미입력)");
  const hard = isVar ? qs.filter((q) => String(q.variant || "").startsWith("유")).length : dOrder.length ? qs.filter((q) => q[dkey] && dIdx(q[dkey]) <= 1).length : 0;
  return {
    eng, dkey, isVar, curTxt, n, formTxt: forms.map(([k, c]) => `${k} ${c}`).join(" · ") || "-", hard, pct: pct(hard), dOrder,
    kinds: eng ? new Set(qs.map((q) => q.qtype).filter(Boolean)).size : new Set(qs.map((q) => q.unit).filter(Boolean)).size,
    kindsLabel: eng ? "출제 유형 수" : "출제 단원 수", hardLabel: isVar ? "변형 문항 비율" : "상위 난이도 비율",
    panels: [
      { label: `${FIELD_LABEL[dkey]} 분포`, entries: donutList(diffEntries), diff: true, clean: false },
      eng ? { label: "유형", entries: donutList(byN("qtype")), diff: false, clean: false } : { label: "단원 구성", entries: donutList(byN("unit")), diff: false, clean: true },
      eng ? { label: "출처", entries: donutList(byN("source")), diff: false, clean: false } : { label: "유형", entries: donutList(byN("qtype")), diff: false, clean: false },
    ],
  };
}
/** 리포트 표 열 너비(txtW·colW L1652~L1653): 들어간 글자 길이로 */
const txtW = (v: string, fs: number) => [...String(v || "")].reduce((a, c) => a + (/[ㄱ-힝]/.test(c) ? 1 : /[\s()·/.,]/.test(c) ? 0.42 : 0.62), 0) * fs;
export const colW = (qs: Question[], f: QField, label: string, fs: number, extra: number, min: number, max: number): number =>
  Math.round(Math.min(max, Math.max(min, txtW(label, fs * 0.9) + extra, ...qs.map((q) => (q[f] ? txtW(q[f], fs) + extra : 0)))));

/** 출제 통계 집계(원본 서버 stats S-23): 고른 시험들의 문항을 모아 칸 값별 개수, 빈칸 '(미입력)', 개수 큰 순(같으면 처음 나온 순) */
export interface StatsResult { exams: number; total: number; by: Record<CodeKind, { name: string; n: number }[]> }
export function statsOf(exams: number, qs: Partial<Question>[]): StatsResult {
  const by = {} as StatsResult["by"];
  for (const f of CODE_KINDS) by[f] = countBy(qs, f).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n }));
  return { exams, total: qs.length, by };
}
/** 출제 통계 화면 그래프 자료(loadStats L1778~L1783): 난이도·변형은 선택 목록 순서, 도넛 10개 넘으면 상위 9 + '기타(나머지)', 막대 15개까지 */
export function statsCharts(r: StatsResult, layout: string, level: string, codes: (kind: CodeKind) => string[]): { f: CodeKind; t: "doughnut" | "bar"; title: string; data: Entry[] }[] {
  return chartPlan(layout, level).map(([f, t]) => {
    let data: Entry[] = (r.by[f] || []).map((x) => [x.name, x.n]);
    if (f === "difficulty" || f === "variant") data = orderBy(data, codes(f));
    if (t === "doughnut" && data.length > 10) { const rest = data.slice(9).reduce((a, x) => a + x[1], 0); data = [...data.slice(0, 9), ["기타(나머지)", rest]]; }
    if (t === "bar") data = data.slice(0, 15);
    return { f, t, title: `${KIND_LABEL[f]}${t === "bar" ? "별 문항수" : " 비율"}`, data };
  });
}
export interface StatsArgs { year: number; level: string; school_id: number | null; grade: number | null; semester: number | null; term: string | null }
/** 출제 통계 이미지 수치(statsImageHtml L1787~L1802) */
export function statsImageView(r: StatsResult, a: StatsArgs, layout: string, subject: string, schoolName: string, centerName: string, codes: (kind: CodeKind) => string[]) {
  const eng = layout === "english", dkey = eng && a.level === "고" ? "variant" : "difficulty";
  const by = (f: CodeKind): Entry[] => (r.by[f] || []).map((x): Entry => [x.name, x.n]).filter(([k]) => k !== "(미입력)");
  const who = schoolName ? schoolName : `${centerName} 전체 ${LEVEL_NAME(a.level)}`;
  const scope = [a.grade ? `${a.grade}학년` : "전 학년", a.semester ? `${a.semester}학기` : "", a.term ? `${a.term}고사` : ""].filter(Boolean).join(" ");
  const dOrder = codes(dkey);
  const dEntries = by(dkey).sort((x, y) => diffRank(x[0], dOrder) - diffRank(y[0], dOrder));
  const hardN = dEntries.filter(([k]) => diffRank(k, dOrder) <= 1).reduce((t, e) => t + e[1], 0);
  return {
    eng, dkey, dOrder, title: `${who} ${scope} ${subject} 출제 통계`, pct: r.total ? Math.round(hardN * 100 / r.total) : 0, hardN,
    hardLabel: dkey === "variant" ? "변형 문항 비율" : "상위 난이도 비율", kinds: eng ? by("qtype").length : by("unit").length, kindsLabel: eng ? "출제 유형 수" : "출제 단원 수",
    panels: [
      { label: "문항 형태", entries: donutList(by("form").sort((x, y) => y[1] - x[1])), diff: false, clean: false },
      eng ? { label: "출처", entries: donutList(by("source").sort((x, y) => y[1] - x[1])), diff: false, clean: false }
        : { label: "단원 구성", entries: donutList(by("unit").sort((x, y) => y[1] - x[1])), diff: false, clean: true },
      { label: `${FIELD_LABEL[dkey]} 분포`, entries: donutList(dEntries), diff: true, clean: false },
      { label: "유형", entries: donutList(by("qtype").sort((x, y) => y[1] - x[1])), diff: false, clean: false },
    ] as Panel[],
  };
}
/** 출제 통계 이미지 파일 이름(btnStatImg L1821) */
export const statsFileBase = (a: StatsArgs, schoolName: string, centerName: string, subject: string): string =>
  `${a.year}학년도_${schoolName ? schoolName : centerName + "_전체"}_${a.grade ? a.grade + "학년" : "전학년"}${a.semester ? "_" + a.semester + "학기" : ""}${a.term ? "_" + a.term : ""}_${subject}_출제통계`;
/** 문항 리포트 파일 이름(btnSaveImg·btnSavePdf L1735·L1742) */
export const reportFileBase = (year: number, school: string, grade: number, sem: number, period: string, subject: string): string =>
  `${year}학년도_${school}_${grade}학년_${sem}학기_${period}_${subject}`;

/** 존칭·오타 분석 대상(spellTargets L1248): 보이는 칸 중 내용·비고, 총평(존칭도)·비고(메모). 한글이 있고 이미 점검한 글이 아닌 것 */
export interface SpellTarget { id: string; text: string; label: string; honor?: boolean }
export function spellTargets(rows: Question[], fields: QField[], comment: string, memo: string, ok: Set<string>): SpellTarget[] {
  const out: SpellTarget[] = [];
  rows.forEach((r, i) => (["content", "note"] as const).forEach((f) => {
    if (!fields.includes(f)) return;
    const t = String(r[f] ?? "");
    if (t.trim()) out.push({ id: `r${i}.${f}`, text: t, label: `${r.no || i + 1}번 문항 · ${FIELD_LABEL[f]}` });
  }));
  if (comment.trim()) out.push({ id: "comment", text: comment, label: "문항 분석 총평", honor: true });
  if (memo.trim()) out.push({ id: "memo", text: memo, label: "비고" });
  return out.filter((x) => /[가-힣]/.test(x.text) && !ok.has(x.text));
}
/** 고친 글 앞뒤 28자 보기(spCtx L1267) */
export function spellCtx(text: string, wrong: string): { pre: string; post: string; found: boolean; more0: boolean; more1: boolean } {
  const i = text.indexOf(wrong);
  if (i < 0) return { pre: "", post: "", found: false, more0: false, more1: false };
  return { pre: text.slice(Math.max(0, i - 28), i), post: text.slice(i + wrong.length, i + wrong.length + 28), found: true, more0: i > 28, more1: i + wrong.length + 28 < text.length };
}
/** 정정 적용(spApply L1315): 처음 나온 곳 하나만 바꿈 */
export const applyFix = (cur: string, wrong: string, right: string): string | null => {
  const i = cur.indexOf(wrong);
  return i >= 0 ? cur.slice(0, i) + right + cur.slice(i + wrong.length) : null;
};
