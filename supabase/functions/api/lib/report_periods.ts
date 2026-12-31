// 리포트 기간(0044 class.report_periods — 총괄 승인 12-21). 줄이 없으면 3회씩: 그 학기 시험의 회차 '차례'로 끊는다(회차 번호가 4부터 시작하는 뒤 학기도 첫 세 시험이 1차).
//   기간 = 이름 + 고른 모의고사(시험 번호 assess.assessments.id). 1~9 = n차(학기에 이은 시험에서 고름), 0 = 11월 진단(학기에 잇지 않은 모의고사 — 학기 평가에 넣지 않음).
//   0044 전 DB(표 없음)에서도 화면이 멈추지 않게 표가 있는지 먼저 본다(naesinReady 와 같은 방식).
import type { Tx } from "./db.ts";
import { type Period, type Win, windowsFrom, windowsOf } from "./weekly_focus.ts";

/** 리포트 번호(총평 · 실행 계획 · 발송 기록의 k) 한도 — DB 검사(0052)와 같음 */
export const K_MAX = 9999;

export async function periodsReady(tx: Tx): Promise<boolean> {
  const [r] = await tx`select to_regclass('class.report_periods') is not null as ok`;
  return !!r?.ok;
}

/** 3회씩 기본 기간(줄이 없을 때 화면에 보이는 처음 값). k차 = 회차 차례로 3k-2~3k번째 */
export function defaultPeriods(rounds: { round: number; assessment_id?: number }[]): Period[] {
  const R = [...rounds].sort((a, b) => a.round - b.round), out: Period[] = [];
  for (let k = 1; k <= Math.floor(R.length / 3); k++) {
    const L = R.slice(3 * k - 3, 3 * k);
    out.push({ no: k, name: `${k}차`, ids: L.map((x) => Number(x.assessment_id ?? 0)), rounds: L.map((x) => x.round), ver: 0 });
  }
  return out;
}

export interface TermPeriods {
  /** 저장된 줄이 있는가(없으면 3회씩) */
  saved: boolean;
  /** 기간 목록(저장본, 없으면 3회씩 기본) — no 차례 */
  list: Period[];
  /** 기간 목록(windowsOf 꼴). 저장본이 없으면 windowsOf 그대로 */
  wins: Win[];
  /** k차에 넣는 회차 번호 = list 의 그 기간 rounds(저장본이 있든 없든 한 기준). 없는 기간은 빈 목록 */
  roundsOf: (k: number) => number[];
}

/** 학기의 리포트 기간. rounds = 학기 시험 회차(번호 · 날짜 · 시험 번호) */
export async function termPeriods(tx: Tx, termId: number, rounds: { round: number; date: string; assessment_id?: number }[], termEnd: string | null): Promise<TermPeriods> {
  const rows = await periodsReady(tx)
    ? await tx`select no::int as no, name, mock_ids::bigint[] as ids, ver::int as ver from class.report_periods where term_id = ${termId} order by no`
    : [];
  const of = (list: Period[]) => (k: number) => list.find((p) => p.no === k)?.rounds ?? [];
  if (!rows.length) { const list = defaultPeriods(rounds); return { saved: false, list, wins: windowsOf(rounds, termEnd), roundsOf: of(list) }; }
  const byId = new Map(rounds.map((x) => [Number(x.assessment_id), x.round]));
  const list: Period[] = rows.map((x) => {
    const ids = ((x.ids ?? []) as (string | number)[]).map(Number);
    const rs = x.no === 0 ? [] : ids.map((id) => byId.get(id)).filter((v): v is number => v != null).sort((a, b) => a - b);
    return { no: x.no as number, name: x.name as string, ids, rounds: rs, ver: x.ver as number };
  });
  return { saved: true, list, wins: windowsFrom(list, rounds, termEnd), roundsOf: of(list) };
}

/** 처음 보일 기간 = 마지막 회의 점수가 들어온 가장 최근 기간, 하나도 없으면 첫 기간. 관리 대상(focus.ts)과 학생 리포트(report.ts)가 같이 쓴다 —
 *  학생 리포트가 늘 1차로 열려 새 기간의 리포트가 없는 줄 알던 것(12-26, 보는 화면은 자료가 있는 가장 최근 것을 먼저) */
export function latestWin(wins: Win[], rounds: { date: string; has: boolean }[]): Win {
  const used = new Set(rounds.filter((x) => x.has).map((x) => x.date));
  return [...wins].reverse().find((x) => used.has(x.upto)) ?? wins[0];
}

export { roundsLabel } from "./weekly_focus.ts";
