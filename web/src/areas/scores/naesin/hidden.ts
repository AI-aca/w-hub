// 내신 › 성적 입력: 조건 줄(학교급 · 학교 · 학년)로 거른 채 일할 때. 저장한 줄이 거르기 밖으로 나가면 까닭을 말하고, 안 보이는 칸의 [저장 안 됨]은 거르기를 풀고 그 칸으로 간다.
import { josa } from "../../../shared/core/josa";
import { toast } from "../../../shared/ui/ui";
import type { App } from "../../../shell/app";
import { blankOff, blankOnly } from "./blank";
import { N, nameOf, type Row } from "./state";

/** 지금 거르기에 걸리는 까닭(그 조건의 이름). 보이는 줄이면 빈 목록 */
const out = (r: Row): string[] => [N.level && r.level !== N.level ? (N.level === "중" ? "중학교" : "고등학교") : "",
  N.school && r.school_id !== N.school ? N.boot?.schools.find((s) => s.id === N.school)?.name ?? "고른 학교" : "", N.grade && Number(r.grade_at.slice(1)) !== N.grade ? `${N.grade}학년` : ""].filter(Boolean);
/** 조건 줄에서 고른 학교급 · 학교 · 학년의 줄인가 */
export const inView = (r: Row): boolean => !out(r).length;

/** 방금 저장한 줄이 거르기 밖이면 알린다(전에는 줄이 말없이 사라져 지워진 줄 알았다). to = 바꾼 값("" = 새 줄) */
export function tellHidden(id: number, to = ""): void {
  const r = N.sheet?.rows.find((x) => x.id === id), why = r ? out(r) : [];
  if (r && why.length) toast(`${nameOf(r)} 학생을 ${to ? josa(to, "으로") + " " : ""}저장했습니다. 지금은 ${why.join(" · ")}만 보고 있어 이 표에서는 빠집니다.`, "ok");
}

/** 머리의 [저장 안 됨]: 첫 빨간 칸(sel)으로. 거르기에 가려 보이지 않으면 그 줄(has)이 보이게 거르기를 푼 뒤 간다(전에는 눌러도 아무 일이 없었다 — 모의고사 input_save.ts goBad 와 같은 동작) */
export async function goBad(app: App, sel: string, has: (r: Row) => boolean): Promise<void> {
  const find = () => document.querySelector<HTMLInputElement>(sel), r = find() ? undefined : N.sheet?.rows.find(has);
  if (r) {
    if (!inView(r)) { N.level = ""; N.school = 0; N.grade = 0; }
    if (!blankOnly([r]).length) blankOff();
    app.redraw();
    for (let n = 0; n < 120 && !find(); n++) await new Promise((ok) => requestAnimationFrame(ok));
  }
  const el = find(); el?.scrollIntoView({ block: "center" }); el?.focus(); el?.select?.();
}
