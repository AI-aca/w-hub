// 강점 · 보완할 점은 셈이 두 벌이다: 학부모 리포트(서버 lib/weekly_report.ts)와 평가 기록 대시보드(web class/evaltext.ts). 두 곳이 늘 같은 항목을 고르는지 브라우저 없이 견준다.
//   한쪽만 소수 끝자리를 맞추면(점수 62.6 · 반 평균 65.6 의 차이는 컴퓨터에서 −2.9999…) 리포트에는 있고 대시보드에는 없는 줄이 생긴다. 값은 모두 지어낸 것.
import { expect, test } from "@playwright/test";
import { strengths as paper } from "../../supabase/functions/api/lib/weekly_report";
import { type EvRow, type EvStats, nearOf, strengths as board } from "../../web/src/areas/class/evaltext";

const SUBJ = ["대수", "기하", "물리"].map((name, i) => ({ id: i + 1, name, category: i < 2 ? "수학" : "과학", sort: i }));
type Cell = Record<string, unknown>;
const row = (x: Cell) => ({ sub: {}, mockMath: null, mockSci: null, trend: [], note: 1, ntM: 1, ntS: 0, ...x, agg: { att: null, hw: null, test: null, act: 0, ...(x.agg as Cell) } });
const avg = (x: Cell) => ({ sub: {}, mockMath: null, mockSci: null, note: null, test: null, hw: null, act: null, ...x });
/** 두 곳이 고른 것: 항목의 크기(끝자리를 맞춘 것)를 놓인 차례대로 */
function both(r: Cell, s: Cell): [string, string] {
  const k = (x: { good: { d: number }[]; bad: { d: number }[] }) => JSON.stringify([x.good, x.bad].map((L) => L.map((y) => Number(y.d.toFixed(6)))));
  return [k(paper(r as never, s as never, SUBJ as never)), k(board(r as unknown as EvRow, s as unknown as EvStats, SUBJ as never, {}))];
}

test("딱 경계인 값: 반 평균과 딱 3점 · 딱 6점 흐름이 리포트와 대시보드에 똑같이 나옴", () => {
  expect(62.6 - 65.6 > -3, "컴퓨터 소수로는 3점이 안 됨").toBe(true);
  expect(both(row({ sub: { 1: 62.6 } }), avg({ sub: { 1: 65.6 } })), "딱 3점 낮음").toEqual(["[[],[3]]", "[[],[3]]"]);
  expect(64.1 - 61.1 < 3).toBe(true);
  expect(both(row({ sub: { 1: 64.1 } }), avg({ sub: { 1: 61.1 } })), "딱 3점 높음").toEqual(["[[3],[]]", "[[3],[]]"]);
  expect(both(row({ sub: { 1: 64 } }), avg({ sub: { 1: 61.1 } })), "2.9점은 안 나옴").toEqual(["[[],[]]", "[[],[]]"]);
  expect(128.2 - 122.2 < 6).toBe(true);
  expect(both(row({ trend: [{ round: 1, comp: 122.2 }, { round: 2, comp: 128.2 }] }), avg({})), "딱 6점 오름").toEqual(["[[3],[]]", "[[3],[]]"]);
});

test("지어낸 학생 2만 명: 고른 항목과 차례가 하나도 다르지 않음", () => {
  let seed = 7, bad = 0, first = "";
  const rnd = () => (seed = seed * 48271 % 2147483647) / 2147483647, v = (lo: number, hi: number) => Math.round((lo + rnd() * (hi - lo)) * 10) / 10;
  const three = (lo: number, hi: number) => Object.fromEntries(SUBJ.map((s) => [s.id, v(lo, hi)]));
  for (let i = 0; i < 20_000; i++) {
    const r = row({ sub: three(55, 75), mockMath: v(60, 90), mockSci: v(40, 70), trend: [{ round: 1, comp: v(100, 130) }, { round: 2, comp: v(100, 130) }], agg: { test: v(50, 90), hw: v(50, 90), act: v(0, 30) }, note: rnd() < .5 ? 0 : 1 });
    const [a, b] = both(r, avg({ sub: three(60, 70), mockMath: v(60, 90), mockSci: v(40, 70), note: v(0, 3), test: v(50, 90), hw: v(50, 90), act: v(0, 30) }));
    if (a !== b) { bad++; first ||= `리포트 ${a} · 대시보드 ${b}`; }
  }
  expect([bad, first]).toEqual([0, ""]);
});

test("1지망이 없는 학생의 가장 가까운 학교: 차이가 같으면 학교 차례(소수 끝자리로 갈리지 않음)", () => {
  const adm = [{ gi: 0, gname: "가상하나고", m: -5.000000000000014 }, { gi: 1, gname: "가상두리고", m: 5 }, { gi: 2, gname: "가상세찬고", m: -4.9 }];
  expect(nearOf({ adm: adm.slice(0, 2) } as unknown as EvRow)?.gi).toBe(0);
  expect(nearOf({ adm } as unknown as EvRow)?.gi, "정말 더 가까운 학교는 그대로 고름").toBe(2);
});
