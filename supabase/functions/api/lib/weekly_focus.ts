// 집중관리(순수 함수). 참고사이트 fuWin·cause 와 같은 규칙 — 문서 47 대조표 3절.
// n차 리포트 = 시험(모의) 3n회까지의 성적. 조치 기록은 시험 3n회 날부터 시험 3(n+1)회 날 전까지(마지막은 학기 끝까지)만 센다.
// 시험 회차 = 학기에 이은 모의고사 class.term_mocks(번호 차례). 예전에는 시간표의 평가 주였다.
import type { Comp } from "./weekly_eval.ts";
import { EV } from "./class_words.ts";
import { fix1 } from "./round1.ts";

/** upto = 이 차수 성적의 마지막 날(3k회 시험 날, 그 날까지의 기록·시험으로 계산). k=0 '지금까지'는 학기 끝 */
export interface Win { k: number; upto: string; from: string; to: string; label: string }

const md = (s: string) => `${+s.slice(5, 7)}/${+s.slice(8, 10)}`;
const addD = (s: string, k: number) => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + k)).toISOString().slice(0, 10); };

/** 기간 목록. rounds = 학기 시험 회차(번호 차례, date = 시험 날). 시험이 3회 미만이면 k=0 '지금까지'(학기 전체 성적·전체 기록) 하나. */
export function windowsOf(rounds: { round: number; date: string }[], termEnd: string | null): Win[] {
  const R = [...rounds].sort((a, b) => a.round - b.round);
  const K = Math.floor(R.length / 3), out: Win[] = [];
  const end = termEnd ?? "9999-12-30";
  for (let k = 1; k <= K; k++) {
    const a = R[3 * k - 1], b = R[3 * k + 2];
    const to = b ? b.date : addD(end, 1);
    out.push({ k, upto: a.date, from: a.date, to, label: `${md(a.date)} ~ ${b ? md(b.date) : termEnd ? md(termEnd) : "학기 끝"}` });
  }
  if (!out.length) out.push({ k: 0, upto: end, from: "0000-01-01", to: addD(end, 1), label: "지금까지" });
  return out;
}
/** 관리 대상의 기간(원장님 12-31 총괄 결정): 점수는 반 명단과 같이 학기 전체 기록, 조치 기록은 학기 처음 ~ 오늘. 리포트 차수와 상관없다 */
export function careWin(startsOn: string | null, today: string): Win {
  return { k: 0, upto: today, from: startsOn ?? "0000-01-01", to: addD(today, 1), label: "학기 처음 ~ 오늘" };
}
export const inWin = (d: string, w: Win) => d >= w.from && d < w.to;

/** 회차 목록 글: 이어지면 'a~b', 아니면 'a·b·c' */
export const roundsLabel = (R: number[]): string => {
  if (!R.length) return "";
  const s = [...R].sort((a, b) => a - b);
  return s.every((v, i) => i === 0 || v === s[i - 1] + 1) && s.length > 1 ? `${s[0]}~${s[s.length - 1]}` : s.join("·");
};

/** 리포트 기간 하나(0044 class.report_periods). no 0 = 11월 진단(학기에 잇지 않은 모의 — rounds 없음), 1~9 = n차.
 *  ids = 고른 모의고사 시험 번호(assess.assessments.id), rounds = 그중 이 학기에 이은 시험의 회차 번호(차례대로) */
export interface Period { no: number; name: string; ids: number[]; rounds: number[]; ver: number }

/** 저장된 기간으로 만든 기간 목록(windowsOf 와 같은 꼴). k = 기간 번호(1~9), upto = 그 기간 마지막 회차 날,
 *  조치 셈 기간 = upto ~ 다음 기간의 upto 전(마지막은 학기 끝까지). 11월 진단(no 0)과 회차가 없는 기간은 넣지 않는다(총괄 승인 12-21).
 *  기간 줄이 하나도 없으면 이 함수를 쓰지 않고 windowsOf(3회씩) 그대로 — 바꾸기 전과 같은 값 */
export function windowsFrom(ps: Period[], rounds: { round: number; date: string }[], termEnd: string | null): Win[] {
  const dateOf = (n: number) => rounds.find((x) => x.round === n)?.date ?? "";
  const L = ps.filter((p) => p.no >= 1 && p.rounds.length).sort((a, b) => a.no - b.no);
  const end = termEnd ?? "9999-12-30", out: Win[] = [];
  L.forEach((p, i) => {
    const a = dateOf(Math.max(...p.rounds)), nx = L[i + 1], b = nx ? dateOf(Math.max(...nx.rounds)) : "";
    out.push({ k: p.no, upto: a, from: a, to: b || addD(end, 1), label: `${md(a)} ~ ${b ? md(b) : termEnd ? md(termEnd) : "학기 끝"}` });
  });
  if (!out.length) out.push({ k: 0, upto: end, from: "0000-01-01", to: addD(end, 1), label: "지금까지" });
  return out;
}

/** 과목 종합이 낮은 까닭: 모의·테스트·과제 중 가장 낮은 것, 노트 미흡, 태도 지적 */
export function cause(c: Comp | undefined, test = "복습 테스트"): string {
  if (!c) return "";
  const out: string[] = [];
  const parts = ([[EV, c.mock], [test, c.test], ["과제", c.homework]] as [string, number | null][])
    .filter((x) => x[1] != null).sort((a, b) => a[1]! - b[1]!);
  if (parts[0]) out.push(`${parts[0][0]} ${fix1(parts[0][1])}`);
  if (c.nt) out.push(`노트 미흡 ${c.nt}회`);
  if (c.attitude < 100) out.push(`태도 지적 ${c.behN}회`);
  return out.join(" · ");
}
