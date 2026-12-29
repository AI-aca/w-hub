// 화면 시험 준비: 학생 리포트는 [리포트 만들기]로 만든 것만 있다(원장님 12-29, reportSetSave). 모의고사 회차 묶음마다 리포트 하나를 서버 동작으로 만든다. 모두 가상 자료.
type J = Record<string, any>;
type Call = (action: string, body: J) => Promise<J>;

export interface RepSeed { name?: string; /** 모의고사만(수업 기록 없이) — 회차 대신 시험 번호로 고름 */ only?: number[]; /** 이 학기 평가의 회차 번호(기본 1~3회) */ rounds?: number[]; /** 끝 주를 이 날이 든 주로(기본 = 고른 회차의 마지막 시험 날까지) */ upto?: string }

/** 학기 첫 주 ~ 마지막 시험 날이 든 주로 만든다(수업이 없는 학기는 모의고사만). 돌려줌 = 리포트 번호 */
export async function seedReport(call: Call, term_id: number, x: RepSeed = {}): Promise<number> {
  const c: Call = async (a, b) => { const r = await call(a, b); if (!r || r.ok === false) throw new Error(`${a}: ${JSON.stringify(r)}`); return r; };
  const rounds = x.rounds ?? [1, 2, 3], R = ((await c("evalRounds", { term_id })).rounds as J[]).filter((r) => rounds.includes(r.no as number));
  const L = await c("reportSets", { term_id }), weeks = (L.terms as J[]).find((t) => t.id === term_id)!.weeks as J[];
  const none = !!x.only || !weeks.length, last = x.upto ?? R.map((r) => String(r.on_date ?? r.date)).sort().at(-1) ?? "9999", end = weeks.filter((w) => w.from <= last).at(-1) ?? weeks[0];
  const r = await c("reportSetSave", { term_id, name: x.name ?? "1차", mocks_only: none, from: none ? null : { term_id, on: weeks[0].from }, to: none ? null : { term_id, on: end.to },
    mock_ids: x.only ?? R.map((m) => m.assessment_id), target: "all", class_ids: [], student_ids: [] });
  if (!r.made) throw new Error(`reportSetSave: ${JSON.stringify(r).slice(0, 300)}`);
  return r.made.no as number;
}
