// 화면 시험 준비: 실전특강 시험 = 모의고사(총괄 결정 2026-12-19). 옛 evalRoundSave · evalScoresPaste 대신
// 모의고사 영역 동작(mockCreate → mockConfigSave → mockTakerAdd → mockPaste)으로 가상 모의고사 한 회를 만들고 학기에 잇는다(linkMock).
// 어느 시험이 평가에 드는지는 서버가 셈으로 정하고(0064 — 과정 학년도 · 학기 기간 · 과정 학생의 점수) 화면에서 손으로 넣는 길은 없다. 학년도 · 날짜가 과정과 다른 가상 시험은 전에 손으로 이은 것(class.term_mocks)처럼 시험 DB 에 바로 넣는다.
// 모두 지어낸 자료다. 칸 = 수학 한 문항(대수) · 과학 한 문항(물리), 만점은 부르는 쪽이 정한다. 환산은 만점과 상관없이 수학 120 · 과학 80 눈금(옛 시험 회차 셈과 같게 120/만점 · 80/만점).
import { execFileSync } from "node:child_process";

type J = Record<string, any>;
export type Call = (action: string, body: J) => Promise<J>;

export interface TermMockIn {
  term_id: number;
  /** 모의고사 학년도 · 회차(같은 작업공간 안에서 겹치지 않게 부르는 쪽이 고른다) */
  school_year: number; round: number;
  /** 시험 날(모의고사 날짜) */
  date: string;
  /** 칸 만점 */
  mathMax: number; /** 0 = 과학 문항이 없는 시험(rows 의 s 는 null) */ sciMax: number;
  /** 환산 비율(기본 = 만점과 상관없이 수학 120 · 과학 80 눈금) */
  conv?: { math: string; sci: string };
  /** 학생마다 원점수(수학 · 과학). null = 그 칸 빈칸 */
  rows: { student_id: string; m: number | null; s: number | null }[];
  /** 모의고사 커트라인 줄(이름 · 수학 · 과학, 환산 눈금) */
  cutoffs?: { name: string; math: number | null; sci: number | null }[];
  title?: string;
  /** false 면 학기에 잇지 않고 모의고사만 만든다(잇기 화면 시험용) */
  link?: boolean;
}

/** 모의고사를 학기에 잇는다(전에 손으로 이은 것과 같은 줄). no 를 안 주면 그 학기의 다음 번호. on = 모의고사에 날짜가 없을 때 쓰는 날 */
export function linkMock(term_id: number, aid: number, no?: number, on = ""): void {
  const n = no ?? `(select coalesce(max(p.no), 0) + 1 from class.term_mock_plan p where p.term_id = ${term_id} and p.assessment_id <> ${aid})`;
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", `insert into class.term_mocks (term_id, no, assessment_id, on_date) values (${term_id}, ${n}, ${aid}, ${on ? `'${on}'` : "null"}) on conflict (term_id, assessment_id) do update set no = excluded.no, on_date = excluded.on_date`], { stdio: "inherit" });
}

/** 가상 모의고사 한 회를 만들고 학기에 잇는다. 돌려줌 { aid(모의고사 번호), id(평가 회차 번호), no(회차 번호) } — link: false 이거나 아직 과정 학생의 점수가 없으면 id·no 는 null */
export async function seedTermMock(call: Call, x: TermMockIn): Promise<{ aid: number; id: number | null; no: number | null }> {
  // 부르는 쪽 함수가 오류를 던지지 않고 { ok: false } 를 돌려줄 수도 있어 여기서 멈춘다(어느 동작이 왜 실패했는지 보이게)
  const c: Call = async (a, b) => { const r = await call(a, b); if (!r || r.ok === false) throw new Error(`${a}: ${JSON.stringify(r)}`); return r; };
  const aid = (await c("mockCreate", { school_year: x.school_year, round: x.round, title: x.title ?? `가상 모의 ${x.round}회` })).id as number;
  let g = await c("mockGet", { id: aid });
  await c("mockConfigSave", {
    id: aid, ver: g.exam.ver, revs: g.exam.revs, school_year: x.school_year, round: x.round, title: g.exam.title, date: x.date, conv: x.conv ?? { math: `120/${x.mathMax}`, sci: x.sciMax ? `80/${x.sciMax}` : "2/3" }, memo: "",
    areas: g.exam.areas, in_mock_total: true, class_session_id: null,
    items: { math: [{ id: null, no: "1", area: "대수", max: x.mathMax }], sci: x.sciMax ? [{ id: null, no: "1", area: "물리", max: x.sciMax }] : [] },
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
  linkMock(x.term_id, aid);
  const r = ((await c("evalRounds", { term_id: x.term_id })).rounds as J[]).find((y) => y.assessment_id === aid);
  return { aid, id: r?.id ?? null, no: r?.no ?? null };
}
