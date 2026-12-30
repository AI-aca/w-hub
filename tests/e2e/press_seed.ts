// 누름 시험 준비(print_next · press_root): 과정 · 학기 · 과목 둘 · 반 · 시간표(첫 시험 날 모의고사 두 칸) · 학생 셋 · 모의고사 세 회(학기에 이음).
// 자료는 모두 가상(가명 학생 · 가명 센터 '달빛(지역)'). 작업공간은 시험 씨앗의 id 로만 쓴다.
import { execFileSync } from "node:child_process";
import type { APIRequestContext } from "@playwright/test";
import { seedTermMock } from "./term_mock_seed";
import { seedReport } from "./report_seed";
import { API, SIGN, WEB } from "./urls";

type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const C1 = "달빛(지역)";

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}

/** 준비한 것: owner 토큰 · term · cls · stu(학생 id 셋, 이름 차례) */
export async function seedPress(rq: APIRequestContext, names: { course: string; term: string; cls: string; stu: string[]; school: string; mock: string }): Promise<J> {
  const S: J = {};
  S.owner = await token(rq, "owner@test.kr", "원장");
  const call = async (action: string, body: J = {}): Promise<J> => {
    const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
    if (j.ok === false) throw new Error(`${action}: ${j.error}`);
    return j;
  };
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly', 'scores_mock')`);
  S.cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === "weiz" && c.name === C1)!.id;
  await call("staffSave", { name: `${names.cls}선생님` });
  await call("classSetup", { kind: "course", name: names.course });
  let m = await call("classMeta");
  S.course = m.courses.find((c: J) => c.name === names.course).id;
  await call("classSetup", { kind: "term", course_id: S.course, name: names.term, starts_on: "2026-03-01", ends_on: "2026-12-31" });
  await call("classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call("classSetup", { kind: "subject", course_id: S.course, name: "물리", category: "과학" });
  await call("classSetup", { kind: "class", course_id: S.course, name: names.cls });
  m = await call("classMeta");
  S.term = m.terms.find((t: J) => t.name === names.term).id;
  S.cls = m.classes.find((c: J) => c.name === names.cls).id;
  // 평가 화면은 시간표의 모의고사 칸이 있어야 반 명단을 셈한다
  const sj = (nm: string) => m.subjects.find((x: J) => x.name === nm && x.course_id === S.course).id;
  const tch = m.staff.find((x: J) => x.name === `${names.cls}선생님`).id;
  for (const [t, nm] of [["10:00", "대수"], ["13:00", "물리"]]) {
    await call("sessionSave", { term_id: S.term, on_date: "2026-03-07", start_t: t, end_t: `${Number(t.slice(0, 2)) + 2}:00`, week_label: "1주", mock: true,
      cells: [{ class_id: S.cls, subject_id: sj(nm), staff_id: tch }] });
  }
  S.stu = [];
  for (const nm of names.stu) {
    const s = await call("studentSave", { name: nm, center_id: S.cid, school_name: names.school });
    await call("rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = (await call("rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === s.id);
    await call("rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls });
    S.stu.push(s.id);
  }
  for (const [k, d] of ["2026-03-07", "2026-03-14", "2026-03-21"].entries()) {
    await seedTermMock((a, b) => call(a, b), { term_id: S.term, school_year: 2026, round: k + 1, date: d, mathMax: 40, sciMax: 30,
      rows: S.stu.map((sid: string, i: number) => ({ student_id: sid, m: 10 + 10 * i, s: 10 + k * 5 })), title: `${names.mock} ${k + 1}회` });
  }
  await seedReport((a, b) => call(a, b), S.term);
  return S;
}
