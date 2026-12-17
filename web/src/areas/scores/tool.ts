// 엑셀 가져오기·내보내기 양식(기존 구글 시트 '성적입력 툴'): [N차] 성적입력 · [N차] 성적표 출력 두 탭.
// parseTool 은 원본 parseTool(L1927~L1961)·fixNo(L391)·AREA_MAP(L326)을 연산 순서까지 그대로 옮겼다(원본과 같은 결과인지는 tests/e2e/mock_compare.spec.ts 가 무작위 자료로 본다).
// toolSheets 는 W-HUB 시험 한 장을 같은 양식으로 내보낸다(다시 가져오면 같은 시험이 된다 — 원본에는 없던 내보내기).
// 이 파일은 아무것도 가져오지 않는다(화면·시험 어디서나 그대로 돌아가게).
type V = string | number | boolean | null | undefined;
type Num = number | null;
/** 엑셀 칸(shared/core/xlsx 의 Cell 과 같은 꼴 — 이 파일은 아무것도 가져오지 않으므로 여기 적는다). { n, fmt } = 값은 그대로, 보이는 자리만 */
type Cell = string | number | null | { n: number; fmt: string };
const numFmt = (v: Num | undefined, fmt: string): Cell => (v == null || !Number.isFinite(v) ? "" : { n: v, fmt });
export interface ToolItem { no: string; area: string; max: number }
export interface ToolExam {
  file: string; year: number; round: number;
  config: { title: string; date: string; math: { areas: string[]; items: ToolItem[] }; sci: { areas: string[]; items: ToolItem[] }; conv: { math: string; sci: string }; cutoffs: { name: string; math: Num; sci: Num }[]; memo: string };
  students: { name: string; center: string; m: Num[]; s: Num[] }[];
}

export const AREA_MAP: Record<string, string> = { 기: "기하", 조: "조합", 대: "대수", 물: "물리", 화: "화학", 생: "생명과학", 지: "지구과학" };
/** 엑셀이 '1-1' 같은 문항번호를 날짜 숫자로 바꿔 놓은 것을 되돌린다(C-20) */
export function fixNo(v: V): string {
  if (typeof v === "number" && v >= 20000 && v < 80000 && Number.isInteger(v)) {
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000);
    return `${d.getUTCMonth() + 1}-${d.getUTCDate()}`;
  }
  const t = String(v ?? "").trim();
  return /^\d{5}$/.test(t) && +t >= 20000 && +t < 80000 ? fixNo(+t) : t;
}
/** 센터 글자 정리(원본 normCenter L1413). 서버 가져오기(areas/mock/import.ts)도 같은 규칙 */
export const normCenter = (v: V): string => { const t = String(v ?? "").replace(/\s+/g, ""); return t !== "센터" ? t.replace(/센터$/, "") : t; };

/** 시트 목록(엑셀 읽기 결과) → 시험. 원본 parseTool 과 같은 결과 */
export function parseTool(sheets: { name: string; rows: V[][] }[], file: string): ToolExam {
  const names = sheets.map((s) => s.name);
  const inName = names.find((n) => n.includes("성적입력"));
  if (!inName) throw new Error("'성적입력' 탭을 찾지 못했습니다.");
  const rpName = names.find((n) => n.includes("성적표 출력"));
  const aoa = (n: string) => sheets.find((s) => s.name === n)!.rows;
  const A = aoa(inName), RP = rpName ? aoa(rpName) : [];
  const flat = RP.slice(0, 3).flat().map(String).join(" ");
  const roundM = (inName + " " + file).match(/\[?(\d+)\s*차\]?/), yearM = (flat + " " + file).match(/(20\d\d)\s*학년도/);
  if (!roundM) throw new Error("차수를 알 수 없습니다(탭 이름에 [N차]가 없음).");
  if (!yearM) throw new Error("학년도를 알 수 없습니다(성적표 제목에 'OOOO학년도'가 없음).");
  const r2 = A[1] || [], r3 = A[2] || [], r4 = A[3] || [], r5 = A[4] || [];
  const cM = r2.findIndex((x) => String(x).trim() === "수학"), cS = r2.findIndex((x) => String(x).trim() === "과학");
  if (cM < 0 || cS < 0) throw new Error("성적입력 탭 2행에서 '수학'/'과학' 제목을 찾지 못했습니다.");
  let cEndM = r2.findIndex((x, i) => i > cM && String(x).trim() === "이름"); if (cEndM < 0) cEndM = cS;
  let cEndS = r2.findIndex((x, i) => i > cS && /영역별|자동/.test(String(x))); if (cEndS < 0) cEndS = r2.length;
  const cAuto = (A[0] || []).findIndex((x) => /자동 산출/.test(String(x))); if (cAuto > cS && cAuto < cEndS) cEndS = cAuto;
  const cols = (a: number, b: number) => { const out: number[] = []; for (let c = a; c < b; c++) if (String(r3[c] ?? "").trim() !== "") out.push(c); return out; };
  const mC = cols(cM, cEndM), sC = cols(cS, cEndS);
  const item = (c: number): ToolItem => ({ no: fixNo(r3[c]), area: AREA_MAP[String(r4[c]).trim()[0]] || String(r4[c]).trim(), max: Number(r5[c]) || 0 });
  const num = (x: V): Num => { if (x === "" || x == null) return null; const n = typeof x === "number" ? x : Number(String(x).replace(/,/g, "")); return Number.isFinite(n) ? n : null; };
  const students: ToolExam["students"] = [];
  for (let r = 6; r < A.length; r++) {
    const row = A[r] || [], name = String(row[1] ?? "").trim();
    if (!name) continue;
    students.push({ name, center: String(row[2] ?? "").trim(), m: mC.map((c) => num(row[c])), s: sC.map((c) => num(row[c])) });
  }
  const cutoffs: ToolExam["config"]["cutoffs"] = [];
  RP.forEach((row) => { if (String(row[7] ?? "").trim() === "점수" && String(row[5] ?? "").trim()) cutoffs.push({ name: String(row[5]).trim(), math: num(row[8]), sci: num(row[9]) }); });
  const t2 = RP.slice(0, 3).map((r) => String(r[0] ?? "")).find((s) => /결과표/.test(s)) || "";
  const title = t2.replace(/\[\s*\d+\s*차\s*\]/, "").replace(/결과표/, "").trim(); // 제목이 없으면 비워 둔다 — 서버가 작업공간 이름으로 채운다(mockImportCheck·mockImport, 원본은 기관 이름을 박아 둠 — 일부러 다름)
  return { file, year: Number(yearM[1]), round: Number(roundM[1]),
    config: { title, date: "", math: { areas: ["기하", "조합", "대수"], items: mC.map(item) }, sci: { areas: ["물리", "화학", "생명과학", "지구과학"], items: sC.map(item) }, conv: { math: "1.2", sci: "2/3" }, cutoffs, memo: "" },
    students };
}

export interface ToolSrc {
  year: number; round: number; title: string;
  items: { math: ToolItem[]; sci: ToolItem[] };
  cutoffs: { name: string; math: Num; sci: Num }[];
  rows: { name: string; center: string; m: Num[]; s: Num[] }[];
  avg?: { m: Num[]; s: Num[] };
}
/** 시험 → 같은 양식의 두 시트(엑셀 시트 이름에는 [ ] 를 못 써서 'N차 성적입력'·'N차 성적표 출력'). parseTool 로 다시 읽으면 같은 시험 */
export function toolSheets(x: ToolSrc): { name: string; rows: Cell[][]; head?: number }[] {
  const nm = x.items.math.length, ns = x.items.sci.length;
  const cM = 3, cEndM = cM + Math.max(nm, 1), cS = cEndM + 1, cEndS = cS + Math.max(ns, 1);
  const width = cEndS + 1;
  const blank = () => Array<Cell>(width).fill("");
  const r0 = blank(), r1 = blank(), r2 = blank(), r3 = blank(), r4 = blank(), r5 = blank();
  r0[0] = `${x.year}학년도 ${x.round}차 ${x.title} 성적입력`;
  r1[0] = "No"; r1[1] = "이름"; r1[2] = "센터"; r1[cM] = "수학"; r1[cEndM] = "이름"; r1[cS] = "과학"; r1[cEndS] = "영역별 점수(자동)";
  r5[0] = "평균"; // 평균 줄: 값은 그대로, 엑셀에서는 화면처럼 소수 한 자리로 보임(둘러보기 12-17 결정 6)
  const put = (c0: number, its: ToolItem[], av: Num[] | undefined) => its.forEach((it, j) => { r2[c0 + j] = it.no; r3[c0 + j] = it.area; r4[c0 + j] = it.max; r5[c0 + j] = numFmt(av?.[j], "0.0"); });
  put(cM, x.items.math, x.avg?.m); put(cS, x.items.sci, x.avg?.s);
  const rows = x.rows.map((s, n) => {
    const r = blank();
    r[0] = n + 1; r[1] = s.name; r[2] = s.center; r[cEndM] = s.name;
    s.m.forEach((v, j) => { r[cM + j] = v ?? ""; });
    s.s.forEach((v, j) => { r[cS + j] = v ?? ""; });
    return r;
  });
  const rp: Cell[][] = [[`${x.year}학년도 영재학교 대비`], [`${x.title} [${x.round}차] 결과표`], []];
  for (const c of x.cutoffs) rp.push(["", "", "", "", "", c.name, "", "점수", c.math ?? "", c.sci ?? ""]);
  // 머리 줄(굵게 · 틀 고정) = 제목 · 칸 이름 · 문항 번호 · 영역 · 배점 다섯 줄. 성적표 출력 시트는 짜임 시트라 꾸미지 않음
  return [{ name: `${x.round}차 성적입력`, rows: [r0, r1, r2, r3, r4, r5, ...rows], head: 5 }, { name: `${x.round}차 성적표 출력`, rows: rp }];
}
