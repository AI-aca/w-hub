// 내신 › 성적 입력: 아직 저장되지 않은 새 줄에 여러 칸 붙여넣기(엑셀 · 시트). 저장된 줄의 붙여넣기는 save.ts paste.
//   전에는 저장된 줄에만 붙여넣기를 달아, 새 줄에 세로로 붙이면 '90 85 70' 이 한 칸에 몰리고 이름과 점수를 같이 붙이면 한 이름이 됐다(알림도 없었다).
//   규칙은 저장된 줄과 같다: 지금 칸부터 오른쪽 · 아래로, 틀린 칸이 하나라도 있으면 아무것도 넣지 않음, 빈칸은 있던 값을 그대로, 적은 값을 바꾸게 되면 먼저 물음.
//   다른 점 둘: 줄이 모자라면 새 줄을 더 만든다 · 이름은 글만 넣고 학생은 사람이 목록에서 고른다(같은 이름의 다른 학생에게 점수가 들어가지 않게 저절로 고르지 않는다).
import { scoreBad, STATUSES } from "../../../shared/core/naesin_calc";
import { keptMsg, pasteCellsOf } from "../../../shared/core/paste_grid";
import { ask, toast } from "../../../shared/ui/ui";
import type { App } from "../../../shell/app";
import { leftName, putName } from "./pick";
import { addRows, clean, FIELD_KO, MAX_PASTE, type NewRow, newRows } from "./save";

type NF = keyof NewRow["f"];
export type NewCol = "name" | NF;
const bare = (s: string) => s.replace(/\s+/g, "");
/** 그 칸에 사람이 적은 글(저절로 채운 담당 선생님 · '정상'은 뺌) */
const mineOf = (n: NewRow, f: NewCol): string => (f === "name" ? n.student?.name ?? leftName(`n${n.lk}`, false) : n.f[f] === (JSON.parse(n.f0 ?? "{}") as Partial<NewRow["f"]>)[f] ? "" : n.f[f]);
const badCell = (f: NewCol, v: string): boolean => (f === "score" ? scoreBad(v) : f === "status" && !(STATUSES as readonly string[]).includes(v));

/** rows = 그 덩이(중학교 · 고등학교)의 새 줄, r0 · c0 = 커서가 있는 줄 · 칸 */
export async function pasteNew(app: App, e: ClipboardEvent, rows: NewRow[], r0: number, cols: NewCol[], c0: number): Promise<void> {
  const lines = pasteCellsOf(e.clipboardData?.getData("text") ?? "");
  if (!lines) return; // 한 칸짜리는 평소 입력처럼
  e.preventDefault();
  const first = rows[r0], sets: { i: number; f: NewCol; v: string }[] = [], bad: string[] = [], over: string[] = [];
  let skipped = 0, kept = 0;
  lines.forEach((vals, i) => vals.forEach((raw, j) => {
    const f = cols[c0 + j], n = rows[r0 + i] as NewRow | undefined;
    if (!f) { if (raw.trim()) skipped++; return; }
    const v = f === "name" ? bare(raw) : clean(f, raw), now = n ? mineOf(n, f) : "";
    if (!v) { if (now) kept++; return; }
    if (badCell(f, v)) { bad.push(`${i + 1}번째 줄 ${FIELD_KO[f as NF]}(${v.slice(0, 10)})`); return; }
    if (now && (f === "score" ? Number(v) !== Number(now) : v !== now)) over.push(`${i + 1}번째 줄 ${f === "name" ? "이름" : FIELD_KO[f]} ${now} → ${v.slice(0, 20)}`);
    sets.push({ i, f, v });
  }));
  if (bad.length) { toast(`틀린 칸이 ${bad.length}개 있어 아무것도 넣지 않았습니다: ${bad.slice(0, 15).join(", ")}${bad.length > 15 ? " …" : ""}. 점수는 0~100(소수 첫째 자리까지), 상태는 ${STATUSES.join("·")}입니다.`, "bad"); return; }
  if (!sets.length) { if (kept) toast(keptMsg(kept)); return; }
  if (sets.length > MAX_PASTE) { toast(`한 번에 붙여넣을 수 있는 칸은 ${MAX_PASTE}칸까지입니다(이번 ${sets.length}칸). 아무것도 넣지 않았습니다. 나눠서 붙여넣어 주세요.`, "bad"); return; }
  // 이미 학생을 고른 줄에 다른 이름이 오면 그 줄의 점수가 다른 학생에게 간다 — 묻지 않고 멈춘다
  if (sets.some(({ i, f, v }) => { const n = rows[r0 + i]; return f === "name" && !!n?.student && bare(n.student.name) !== v; })) {
    toast("이미 학생을 고른 줄에 다른 이름이 있어 아무것도 넣지 않았습니다. 이름을 고르지 않은 새 줄에서 붙여넣어 주세요.", "bad"); return;
  }
  if (over.length) {
    const go = await ask("이미 값이 있는 칸을 바꿉니다", `이미 적은 ${over.length}칸이 바뀝니다 — ${over.slice(0, 5).join(", ")}${over.length > 5 ? ` 외 ${over.length - 5}칸` : ""}. 계속할까요?`, "계속", "취소");
    if (!go) return;
    const here = newRows(); // 묻는 사이 저장됐거나 지웠거나 다른 시험으로 옮긴 줄
    if (sets.some(({ i }) => rows[r0 + i] && !here.includes(rows[r0 + i]))) { toast("그사이 새 줄이 바뀌어 아무것도 넣지 않았습니다. 표를 확인한 뒤 다시 붙여넣어 주세요.", "bad"); return; }
  }
  const all = rows.slice(r0), more = Math.max(...sets.map((s) => s.i)) + 1 - all.length;
  if (more > 0) { // 커서가 있던 줄과 같은 학교 · 학년으로
    addRows(more, { school_id: first.school_id, grade: first.grade, teacher: first.f.teacher_name });
    all.push(...newRows().slice(-more));
  }
  for (const { i, f, v } of sets) {
    const n = all[i];
    if (f !== "name") n.f[f] = v;
    else if (!n.student) putName(app, `n${n.lk}`, v, n.school_id);
  }
  app.redraw();
  const wait = new Set(sets.filter(({ i }) => !all[i].student).map(({ i }) => i)).size;
  toast(`새 줄에 ${sets.length}칸을 넣었습니다.${wait ? ` ${wait}줄은 이름을 목록에서 고르면 저장됩니다.` : ""}`, "ok");
  if (skipped) toast(`표 밖으로 넘친 ${skipped}칸은 넣지 않았습니다.`, "", { keep: true });
  if (kept) toast(keptMsg(kept), "", { keep: true });
}
