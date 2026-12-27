// 기출 분석: 선택 목록에 없는 값(형태 · 출처 · 유형 · 단원 · 난이도 · 변형 유무)을 막지 않고 알린다(고칠 것 틀56, 12-28).
//   여러 칸 붙여넣기는 넣기 전에 물음 · 넣은 뒤 그 칸은 AI 분석 검수 화면과 같은 빨간 칸 · 문항 리포트는 그런 문항 수. 엑셀 올리기(upload.ts)와 같은 셈(offList).
import { html } from "lit-html";
import { type CodeKind, CODE_KINDS, FIELD_LABEL, offList, type QField, type Question, tagUnit } from "../../shared/core/paper_calc";
import { ask } from "../../shared/ui/ui";
import { A, codesOf } from "./state";

const listOf = (level: string) => (k: CodeKind) => codesOf(k, A.subject, level);
/** 이 작업공간의 같은 갈래 목록 값 모두(과목 · 학교급 상관없이): 이 과목의 목록이 비어 있을 때 견줄 값 — 다른 과목에서 늘 쓰는 값을 틀렸다고 하지 않게 */
export const anyList = (k: CodeKind): string[] => (A.codes ?? []).filter((c) => c.kind === k).map((c) => c.name);
const BLANK: Question = { no: "", form: "", source: "", qtype: "", unit: "", difficulty: "", variant: "", content: "", note: "" };

/** 저장된 값이 목록에 없는 칸 — 열쇠 `<줄>:<칸>`(문항 입력 표) */
export const offKeys = (layout: string, level: string, qs: Question[]): Set<string> => new Set(offList(layout, level, A.year, A.grade, qs, listOf(level), anyList).map((x) => `${x.i}:${x.field}`));
/** 목록에 없는 값이 하나라도 든 문항 수(문항 리포트) */
export const offCount = (layout: string, level: string, qs: Question[]): number => new Set(offList(layout, level, A.year, A.grade, qs, listOf(level), anyList).map((x) => x.i)).size;

/** 여러 칸 붙여넣기 앞: 새로 넣는 값 가운데 목록에 없는 것이 있으면 어느 줄 · 칸 · 값인지 보이고 묻는다. 없으면 묻지 않음 */
export async function askOff(layout: string, level: string, cells: { row: number; field: QField; value: string; from: string }[]): Promise<boolean> {
  const odd = cells.filter((c) => c.value !== c.from && offList(layout, level, A.year, A.grade, [{ ...BLANK, [c.field]: c.value }], listOf(level), anyList).length);
  if (!odd.length) return true;
  return await ask("목록에 없는 값이 있습니다", html`<p style="margin-top:0">붙여넣는 ${cells.length}칸 가운데 <b>${odd.length}칸은 선택 목록에 없는 값</b>입니다. 그래도 넣으면 적힌 그대로 저장되고, 그 칸은 빨갛게 보입니다.</p>
    <div class="note" style="max-height:200px;overflow:auto" data-testid="paste-odd">${odd.map((c) => html`<div>${c.row + 1}번째 줄 ${FIELD_LABEL[c.field]} ‘${c.value}’</div>`)}</div>`, "그래도 넣기", "취소");
}

/** 기록 가져오기: 선택 목록에 새로 더해질 값(서버 anaImport 가 붙이는 것과 같은 셈 — 60자까지, 단원은 개정 표시를 붙인 뒤) */
export function newCodes(groups: { subject: string; school: string; year: number; grade: number; questions?: Question[] }[], levelOf: (school: string) => string): string[] {
  const out = new Set<string>(), have = new Set((A.codes ?? []).map((c) => [c.subject, c.level, c.kind, c.name].join("|")));
  for (const g of groups) for (const q of g.questions ?? []) for (const k of CODE_KINDS) {
    const v = k === "unit" ? tagUnit(q.unit, g.year, g.grade) : q[k], lv = levelOf(g.school);
    if (v && v.length <= 60 && !have.has([g.subject, lv, k, v].join("|"))) out.add(`${g.subject} ${lv} ${FIELD_LABEL[k]} ‘${v}’`);
  }
  return [...out];
}
