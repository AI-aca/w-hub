// [학생 등록] 창에 엑셀 · 시트 표 붙여넣기(틀43): 붙여넣은 칸부터 이름 · 학교 · 학년 · 센터 차례로 줄마다 나눠 넣는다(모자라는 줄은 더함).
//   첫 줄이 제목 줄(이름 · 학교 · 학년 · 센터)이면 그 제목대로 넣고 제목 줄은 뺀다. 한 칸짜리 글은 평소 붙여넣기 그대로.
//   빈칸은 있던 값을 그대로 둔다. 있던 값을 다른 값으로 바꾸게 되면 먼저 묻는다(점수 표 붙여넣기와 같은 규칙).
//   읽지 못한 학년 · 센터와 넣을 칸이 없는 열은 버리지 않고 알린다 — 등록 전에 사람이 고르게.
import { keptMsg, pasteCellsOf } from "../../shared/core/paste_grid";
import { markLong } from "../../shared/ui/lenguard";
import { ask, toast } from "../../shared/ui/ui";
import { josa } from "../../shared/core/josa";

export type PasteCol = "name" | "school" | "grade" | "center";
export interface PasteLine { name: string; school: string; grade: string; center: string; msg: string }
const COLS: PasteCol[] = ["name", "school", "grade", "center"];
const KO: Record<PasteCol, string> = { name: "이름", school: "학교", grade: "학년", center: "센터" };
/** 이름 · 학교 칸의 한도(서버와 같음) */
const MAX = 40;
const flat = (s: string) => s.replace(/\s+/g, "");
/** 제목 칸 → 넣을 칸('' = 이 창에 없는 칸) */
function headOf(t: string): PasteCol | "" {
  const s = flat(t).replace(/[*＊]/g, "");
  if (/^(이름|성명|학생|학생명|학생이름)$/.test(s)) return "name";
  if (/^(학교|학교명|중학교|재학학교|소속학교)$/.test(s)) return "school";
  if (/^(학년|현재학년)$/.test(s)) return "grade";
  if (/^(센터|센터명)$/.test(s)) return "center";
  return "";
}
/** 학년 글 → 고르기 값(초5 ~ 중3). '2' · '2학년' 처럼 학교 급이 없으면 1~3 = 중, 5~6 = 초. 못 읽으면 null */
export function gradeIn(t: string): string | null {
  const m = /^(중학교|중등|중|초등학교|초등|초)?([1-6])(학년)?$/.exec(flat(t));
  if (!m) return null;
  const n = Number(m[2]), k = m[1] ? (m[1].startsWith("중") ? "m" : "p") : n <= 3 ? "m" : "p";
  return k === "m" ? (n <= 3 ? `m${n}` : null) : n >= 5 ? `p${n}` : null;
}

/** 붙여넣기 하나. at = 붙여넣은 줄 · 칸, one = [한 명] 탭, centers = 고를 수 있는 센터 · sole = 센터가 하나뿐이라 고르는 칸이 없음, more = 새 줄 만들기, after = 다시 그리기 */
export async function pasteStudents<T extends PasteLine>(e: ClipboardEvent, o: { lines: () => T[]; at: number; one: boolean; centers: { id: number; name: string }[]; sole: boolean; more: () => T; after: () => void }): Promise<void> {
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-pc]"), from = COLS.indexOf(el?.dataset.pc as PasteCol);
  const grid = from < 0 ? null : pasteCellsOf(e.clipboardData?.getData("text") ?? "");
  if (!grid) return;
  e.preventDefault();
  const heads = grid[0].map(headOf), titled = heads.includes("name"); // '이름'이라는 학생은 없으므로 제목 줄
  const cols = titled ? heads : COLS.slice(from), rows = titled ? grid.slice(1) : grid;
  if (o.one && rows.length > 1) { toast(`${rows.length}명을 붙여넣으려면 [여러 명] 탭의 이름 칸에 붙여넣어 주세요. 아무것도 넣지 않았습니다.`, "bad", { keep: true }); return; }
  const puts: { i: number; k: PasteCol; v: string; old: string }[] = [], bad = new Map<number, string[]>(), lines = o.lines();
  let over = 0, kept = 0;
  rows.forEach((r, n) => r.forEach((raw, j) => {
    const k = cols[j], t = raw.replace(/\s+/g, " ").trim(), i = o.at + n;
    if (k === "center" && o.sole && (!t || o.centers.some((c) => flat(c.name) === flat(t)))) return; // 하나뿐인 센터와 같음
    if (!k || (k === "center" && o.sole)) { if (t) over++; return; }
    const old = lines[i]?.[k] ?? "";
    if (!t) { if (old) kept++; return; }
    const v = k === "grade" ? gradeIn(t) : k === "center" ? String(o.centers.find((c) => flat(c.name) === flat(t))?.id ?? "") || null : t;
    if (v === null) bad.set(i, [...(bad.get(i) ?? []), `${KO[k]} '${t.slice(0, 20)}'`]);
    else puts.push({ i, k, v, old });
  }));
  const chg = puts.filter((p) => p.old && p.old !== p.v && !(o.one && p.k === "center"));
  if (chg.length && !await ask("이미 쓴 칸을 바꿉니다", `이미 쓴 ${chg.length}칸이 붙여넣은 값으로 바뀝니다. 계속할까요?`, "계속", "취소")) return;
  const last = Math.max(-1, ...puts.map((p) => p.i), ...bad.keys());
  while (lines.length <= last) lines.push(o.more());
  for (const p of puts) { lines[p.i][p.k] = p.v; lines[p.i].msg = ""; }
  for (const [i, w] of bad) lines[i].msg = `${josa(w.join(" · "), "은")} 읽지 못해 넣지 않았습니다. 직접 골라 주세요.`;
  // 넘긴 이름 · 학교: [등록]을 누르기 전에 바로 빨간 칸 · 줄 아래 까닭(720 검수)
  const long = puts.filter((p) => (p.k === "name" || p.k === "school") && [...p.v].length > MAX);
  for (const p of long) lines[p.i].msg = [lines[p.i].msg, `${KO[p.k]}${p.k === "name" ? "은" : "는"} ${MAX}자까지입니다(지금 ${[...p.v].length}자). 줄여야 등록됩니다.`].filter(Boolean).join(" ");
  const box = el?.closest('[role="table"]');
  o.after();
  markLong(box);
  const n = new Set(puts.map((p) => p.i)).size;
  // 알림은 하나로(여럿이 쌓이면 표를 가림). 빠진 것이 있으면 [닫기]까지 남김
  const left = [long.length ? `${MAX}자를 넘긴 칸이 ${long.length}개 있습니다(빨간 칸). 글은 그대로 있으니 줄여 주세요.` : "", bad.size ? `읽지 못한 칸이 있는 줄이 ${bad.size}개 있습니다(줄 아래 글).` : "", over ? `넣을 칸이 없는 ${over}칸은 넣지 않았습니다(이름 · 학교 · 학년${o.sole ? "" : " · 센터"}만 넣음).` : "", kept ? keptMsg(kept) : ""].filter(Boolean);
  if (n || left.length) toast([n ? `${n}명을 붙여넣었습니다.` : "", ...left, n && !left.length ? "확인한 뒤 [등록]을 눌러 주세요." : ""].filter(Boolean).join(" "), long.length ? "bad" : left.length ? "" : "ok", { keep: left.length > 0 });
}
