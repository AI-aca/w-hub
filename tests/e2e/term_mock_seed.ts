// 화면 시험 준비: 실전특강 시험 = 모의고사(총괄 결정 2026-12-19). 옛 evalRoundSave · evalScoresPaste 대신
// 모의고사 영역 동작(mockCreate → mockConfigSave → mockTakerAdd → mockPaste)으로 가상 모의고사 한 회를 만들고 학기에 잇는다(termMockSave).
// 모두 지어낸 자료다. 칸 = 수학 한 문항(대수) · 과학 한 문항(물리), 만점은 부르는 쪽이 정한다. 환산은 만점과 상관없이 수학 120 · 과학 80 눈금(옛 시험 회차 셈과 같게 120/만점 · 80/만점).
type J = Record<string, any>;
export type Call = (action: string, body: J) => Promise<J>;

export interface TermMockIn {
  term_id: number;
  /** 모의고사 학년도 · 회차(같은 작업공간 안에서 겹치지 않게 부르는 쪽이 고른다) */
  school_year: number; round: number;
  /** 시험 날(모의고사 날짜) */
  date: string;
  /** 칸 만점 */
  mathMax: number; sciMax: number;
  /** 학생마다 원점수(수학 · 과학). null = 그 칸 빈칸 */
  rows: { student_id: string; m: number | null; s: number | null }[];
  /** 모의고사 커트라인 줄(이름 · 수학 · 과학, 환산 눈금) */
  cutoffs?: { name: string; math: number | null; sci: number | null }[];
  title?: string;
  /** false 면 학기에 잇지 않고 모의고사만 만든다(잇기 화면 시험용) */
  link?: boolean;
}

/** 가상 모의고사 한 회를 만들고 학기에 잇는다. 돌려줌 { aid(모의고사 번호), id(학기 회차 번호 term_mocks.id), no(회차 번호) } — link: false 면 id·no 는 null */
export async function seedTermMock(call: Call, x: TermMockIn): Promise<{ aid: number; id: number | null; no: number | null }> {
  // 부르는 쪽 함수가 오류를 던지지 않고 { ok: false } 를 돌려줄 수도 있어 여기서 멈춘다(어느 동작이 왜 실패했는지 보이게)
  const c: Call = async (a, b) => { const r = await call(a, b); if (!r || r.ok === false) throw new Error(`${a}: ${JSON.stringify(r)}`); return r; };
  const aid = (await c("mockCreate", { school_year: x.school_year, round: x.round, title: x.title ?? `가상 모의 ${x.round}회` })).id as number;
  let g = await c("mockGet", { id: aid });
  await c("mockConfigSave", {
    id: aid, ver: g.exam.ver, revs: g.exam.revs, school_year: x.school_year, round: x.round, title: g.exam.title, date: x.date, conv: { math: `120/${x.mathMax}`, sci: `80/${x.sciMax}` }, memo: "",
    areas: g.exam.areas, in_mock_total: true, class_session_id: null,
    items: { math: [{ id: null, no: "1", area: "대수", max: x.mathMax }], sci: [{ id: null, no: "1", area: "물리", max: x.sciMax }] },
    cutoffs: (x.cutoffs ?? []).map((k) => ({ ...k, grp: null })),
  });
  if (x.rows.length) g = await c("mockTakerAdd", { id: aid, student_ids: x.rows.map((r) => r.student_id) });
  const by = new Map(x.rows.map((r) => [r.student_id, r]));
  const cells: J[] = [];
  for (const t of (x.rows.length ? g.takers : []) as J[]) {
    const r = by.get(t.student_id);
    if (!r) continue;
    if (r.m != null) cells.push({ attempt_id: t.id, item_id: g.items.math[0].id, value: r.m, from: null });
    if (r.s != null) cells.push({ attempt_id: t.id, item_id: g.items.sci[0].id, value: r.s, from: null });
  }
  if (cells.length) await c("mockPaste", { id: aid, cells });
  // 회차 번호 = 이 학기에 넣은 차례(부르는 쪽이 1부터 센다 — 학년도 회차 번호와 다를 수 있음)
  if (x.link === false) return { aid, id: null, no: null };
  const had = ((await c("evalRounds", { term_id: x.term_id })).rounds as J[]).filter((r) => r.assessment_id !== aid);
  const tm = await c("termMockSave", { term_id: x.term_id, assessment_id: aid, no: Math.max(0, ...had.map((r) => r.no as number)) + 1 });
  return { aid, id: tm.id as number, no: tm.no as number };
}
