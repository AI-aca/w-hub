// 학생 리포트 종이가 쪽마다 들어가는지 재는 시험의 준비(과목 목록 · 모의고사 다섯 회 · 여덟 학교 커트라인 · 첫 학생만 주간 기록)와 재는 셈. 자료는 모두 가상.
import type { Locator } from "@playwright/test";
import { SCHOOL_NAMES } from "../../supabase/functions/api/lib/weekly_admit";
import type { J } from "./daily_kit";
import { linkMock } from "./term_mock_seed";

type Call = (a: string, b?: J) => Promise<J>;
/** 돌려줌 = 과정 · 학기 · 반 번호 · 학기에 잇지 않은 시험 둘 */
export async function seedPaper(call: Call, math: string[], sci: string[], kids: Record<string, string>): Promise<{ course: number; term: number; cls: number; nov: number[] }> {
  await call("classSetup", { kind: "course", name: "가상 쪽 과정" });
  const course = (await call("classMeta")).courses[0].id;
  await call("classSetup", { kind: "term", course_id: course, name: "[시험] 쪽", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call("classSetup", { kind: "class", course_id: course, name: "가상쪽반" });
  for (const name of [...math, ...sci]) await call("classSetup", { kind: "subject", course_id: course, name, category: math.includes(name) ? "수학" : "과학" });
  const m = await call("classMeta");
  const term = m.terms[0].id, cls = m.classes[0].id, nov: number[] = [];
  const ids: string[] = [];
  for (const name of Object.values(kids)) ids.push((await call("studentSave", { name })).id);
  await call("rosterAdd", { course_id: course, student_ids: ids });
  for (const r of (await call("rosterList", { course_id: course })).rows as J[]) await call("rosterSave", { course_id: course, student_id: r.student_id, ver: r.ver, class_id: cls });
  const it = (L: string[]) => L.map((area, i) => ({ id: null, no: String(i + 1), area, max: 20 }));
  // 앞의 셋 = 학기에 잇는 회, 뒤의 둘 = 잇지 않는 회(11월 진단에 씀)
  for (const [i, date] of ["2026-03-07", "2026-03-14", "2026-03-21", "2026-04-04", "2026-04-11"].entries()) {
    const id = (await call("mockCreate", { school_year: 2098, round: i + 1, title: `가상 모의 ${i + 1}회` })).id;
    let g = await call("mockGet", { id });
    await call("mockConfigSave", { id, ver: g.exam.ver, revs: g.exam.revs, school_year: 2098, round: i + 1, title: g.exam.title, date, conv: { math: `120/${20 * math.length}`, sci: `80/${20 * sci.length}` }, memo: "", areas: { math, sci }, in_mock_total: true, class_session_id: null,
      items: { math: it(math), sci: it(sci) }, cutoffs: SCHOOL_NAMES.map((s, k) => ({ name: s === "한국과학영재학교" ? "KSA" : s.slice(0, 2), math: 90, sci: 60 - 3 * k, grp: null })) });
    g = await call("mockTakerAdd", { id, student_ids: ids });
    await call("mockPaste", { id, cells: (g.takers as J[]).flatMap((t, j) => [...g.items.math, ...g.items.sci].map((x: J) => ({ attempt_id: t.id, item_id: x.id, value: 15 - 2 * j, from: null }))) });
    if (i < 3) linkMock(term, id, i + 1); else nov.push(id);
  }
  for (const id of ids) for (const [field, value] of [["hope1", "한국과학영재학교"], ["hope2", SCHOOL_NAMES[6]]]) await call("hopeSave", { term_id: term, student_id: id, field, value, from: "" });
  for (const [i, sub] of (m.subjects as J[]).entries()) {
    const day = `2026-03-0${i % 2 ? 4 : 5}`, h = 8 + i;
    const x = (await call("sessionSave", { term_id: term, on_date: day, start_t: `${String(h).padStart(2, "0")}:00`, end_t: `${String(h + 1).padStart(2, "0")}:00`, week_label: "1주차", cells: [{ class_id: cls, subject_id: sub.id, staff_id: null, note: "" }] })).sessions as J[];
    const ses = x.find((y) => y.on_date === day && y.start_t.startsWith(String(h).padStart(2, "0")))!;
    for (const [field, value] of [["att", "출석"], ["hw", "B"]]) await call("recordSave", { session_id: ses.id, class_id: cls, student_id: ids[0], field, value });
  }
  return { course, term, cls, nov };
}

/** 쪽마다: 넘친 높이(종이 · 본문 칸) · 본문 끝과 꼬리 사이. 잘림 표시와 같은 셈(shared/ui/paper.ts markOver) */
export const sheets = (root: Locator) => root.locator(".rp-page").evaluateAll((L) => L.map((p) => {
  const b = p.querySelector(".paper-b")!, end = Math.max(...[...b.querySelectorAll("*")].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height).map((r) => r.bottom));
  return { spill: Math.max(p.scrollHeight - p.clientHeight, b.scrollHeight - b.clientHeight), foot: Math.round(p.querySelector(".paper-f")!.getBoundingClientRect().top - end) };
}));
