// 주간 기록 › [엑셀에서 붙여넣기]의 글 읽기(그리기 없음): 붙여넣은 글 → '몇 번째 줄 · 어느 학생 · 넣을 값'. 미리 보기와 넣기가 이것 하나를 쓴다.
//   정한 규칙(총괄 12-27): 가운데 · 맨 앞의 빈 줄은 그 자리 학생의 것 — 자리를 지키고 있던 값을 그대로 둔다(지우지 않음). 맨 끝의 빈 줄만 버린다.
//   줄이 학생보다 많거나, 읽히지 않는 줄이 하나라도 있으면 아무것도 넣지 않는다(일부만 넣어 밀리지 않게).
import { pasteRows } from "../../shared/core/paste_grid";
import { readNum } from "../../shared/core/read_num";
import type { Field, Modes } from "./week_state";

/** 발표를 0~5점으로 넣는 학기인가 */
export const five = (m: Modes | undefined): boolean => m?.act === "grade";
/** 횟수 · 점수 칸에 넣을 수 있는 값(서버 lib/weekly_cell.ts 와 같은 범위). hint = 넣지 않은 칸에 흐리게 보이는 글: 횟수 · 발표는 0(0~5점 학기의 빈 발표는 평균에 들지 않음 — 표 아래 글에 적음), 테스트는 안 봄 */
export function range(f: Field, m: Modes | undefined): { max: number; int: boolean; say: string; hint: string } {
  if (f === "test") return { max: 100, int: false, say: "0~100 점", hint: "안 봄" };
  return f === "act" && five(m) ? { max: 5, int: true, say: "0~5 점(정수)", hint: "0" } : { max: 50, int: true, say: "0~50 회(정수)", hint: "0" };
}

/** shown = 화면에 보이는 이름 글('이름 (2)' · '이름 (학교)' — state.ts dupName). 없으면 이름 */
export interface PStu { id: string; name: string; shown?: string }
export interface PLine { no: number; stu: PStu | null; /** 넣을 값. "" = 빈 줄(그대로 둠) */ value: string; /** 넣을 수 없는 까닭 */ bad: string }
export interface PRead { lines: PLine[]; byName: boolean; /** 표에서 하나로 찾지 못한 이름 */ unknown: string[] }

const PICKS: Partial<Record<Field, string[]>> = { hw: ["A", "B", "C", "D"], att: ["출석", "지각", "결석"] };
/** 값 글 → 서버에 보낼 값. 틀리면 bad(서버 lib/weekly_cell.ts 와 같은 범위) */
function valueOf(f: Field, raw: string, m?: Modes): { value: string; bad: string } {
  const t = raw.normalize("NFKC").trim(), opts = PICKS[f];
  if (t === "") return { value: "", bad: "" };
  if (opts) { const v = t.toUpperCase(); return opts.includes(v) ? { value: v, bad: "" } : { value: t, bad: `${opts.join(" · ")} 가운데 하나가 아닙니다` }; }
  // 발표를 0~5점으로 넣는 학기: 전에 쓰던 A · B · C 를 붙여넣으면 5 · 3 · 1 로(미리 보기에 숫자로 보임)
  const grade = f === "act" && five(m) ? ({ A: "5", B: "3", C: "1" } as Record<string, string>)[t.toUpperCase()] : undefined;
  if (grade) return { value: grade, bad: "" };
  const n = readNum(t), { max, int, say } = range(f, m);
  if (n == null) return { value: t, bad: "숫자로 읽을 수 없습니다" };
  if (Number(n) < 0 || Number(n) > max || (int && !Number.isInteger(Number(n)))) return { value: t, bad: `${say}${int && max !== 5 ? "가" : "이"} 아닙니다` };
  return { value: n, bad: "" };
}

/** 한 줄 → 칸(엑셀 = 탭). 손으로 친 '이름 값' · '이름, 값'은 빈칸 · 쉼표로 나눈다(값 하나로 읽히면 나누지 않음) */
const cellsOf = (row: string[], f: Field, m?: Modes): string[] => {
  if (row.length > 1) return row.map((c) => c.trim());
  const t = (row[0] ?? "").trim();
  // '이름 (2) 85' · '이름 (학교) 85': 괄호까지가 이름이다 — 떼면 이름만 같은 다른 학생에게 들어간다
  const nm = /^([^\d,(][^,(]*\([^)]*\))[\s,]*(.*)$/.exec(t);
  if (nm) return [nm[1].trim(), nm[2].trim()].filter(Boolean);
  return t === "" || !valueOf(f, t, m).bad ? [t] : t.split(/[,\s]+/).filter(Boolean);
};
const shownOf = (s: PStu) => s.shown ?? s.name;
const isName = (s: string) => s !== "" && readNum(s) == null;

/** off = 이 반이지만 넣는 줄이 없는 학생(휴회) — 이름이 같으면 누구 것인지 모르므로 이름만으로는 넣지 않는다 */
export function readPaste(text: string, list: PStu[], f: Field, off: PStu[] = [], md?: Modes): PRead {
  const raw = pasteRows(text), rows = raw.map((r) => cellsOf(r, f, md)), names = new Set(list.flatMap((s) => [s.name, shownOf(s)]));
  const byName = rows.some((c) => (c.length > 1 && isName(c[0])) || (c.length === 1 && names.has(c[0])));
  const unknown: string[] = [], seen = new Set<string>();
  // 화면에 보이는 이름 글과 똑같거나 이름만 같은 학생이 이 반에 꼭 한 명일 때만(화면 · 엑셀의 이름을 복사해 붙여넣는 길, 총괄 12-29)
  // 이름이 같은 학생이 둘이면 바로 옆 칸이 학교일 때(표에서 이름 · 학교 · 값을 함께 복사) 그 학교로 가른다
  const find = (nm: string, next = ""): PStu | null => {
    const all = [...list, ...off].filter((s) => shownOf(s) === nm || s.name === nm), L = all.length > 1 && next ? all.filter((s) => shownOf(s) === `${nm} (${next})`) : all;
    return L.length === 1 && list.includes(L[0]) ? L[0] : null;
  };
  const lines: PLine[] = [];
  rows.forEach((c, i) => {
    const blank = c.every((x) => x === "");
    if (!byName) { lines.push({ no: i + 1, stu: list[i] ?? null, ...(blank ? { value: "", bad: "" } : valueOf(f, raw[i][raw[i].length - 1], md)) }); return; } // 탭 없이 '3 5' 처럼 둘이 든 줄은 하나를 고르지 않고 틀린 줄로
    if (blank) return; // 이름으로 맞출 때 빈 줄은 누구의 것도 아님
    const nm = c[0];
    if (!isName(nm)) { lines.push({ no: i + 1, stu: null, value: c[c.length - 1], bad: "이름이 없습니다" }); return; }
    const stu = find(nm, c.length > 2 ? c[1] : "");
    if (!stu) { unknown.push(nm); lines.push({ no: i + 1, stu: null, value: c.slice(1).join(" "), bad: `‘${nm}’ 학생을 하나로 찾지 못했습니다` }); return; }
    const v = c.length > 1 ? valueOf(f, c[c.length - 1], md) : { value: "", bad: "" };
    lines.push({ no: i + 1, stu, value: v.value, bad: seen.has(stu.id) ? "같은 이름이 두 번 있습니다" : v.bad });
    seen.add(stu.id);
  });
  return { lines, byName, unknown };
}
