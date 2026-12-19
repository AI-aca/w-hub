// 실전특강 시험용 가상 자료(학생·선생님 이름은 모두 지어낸 것). class_golden_test.ts(계산 고정·속도)가 쓴다.
// 크기(서버 바탕 5 지시): 과정 2 · 반 8 · 학생 160 · 한 학기 회차 40 · 과목 6(첫 과정).
// 평가 규칙을 건드리는 경우를 일부러 넣는다: 반마다 과목이 다름 · 어떤 반은 한 과목을 안 봄 · 결석(안 본 과목) · 입력 전 · 만점 없는 과목 ·
//   반을 옮긴 학생(옛 반 기록 + 반 이력 class_moves) · 휴회 학생 · 그만둔 학생 · 휴강 · 조치 기록·커트라인·지망·총평.
// 실전특강 다시 짜기(0038): 적극성 등급(act_g) · 복습 테스트(review_scores — 빈칸·미응시·빼기) · 시험 = 모의고사(모의고사 영역 assess.* 에 시험·문항·응시 줄·점수,
//   학기에 잇기 class.term_mocks — 날짜가 빈 모의고사는 학기 칸 날짜 · 수학 미응시 · 과학 빈칸 · 빼기 class.mock_skips, 응시자 전체 석차 회차에 특강 밖 응시자 1명).
//   옛 칸(act·test·mock·mock_max)도 그대로 넣는다(새 계산은 읽지 않음).
// 번호(uuid)는 정해 둔 값이라 응답을 글자 그대로 비교할 수 있다. 자료는 SQL 로 바로 넣는다(빠르게, 같은 순서로).
import type postgres from "postgres";

/** 같은 씨앗이면 늘 같은 수열(mulberry32) */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hex = (n: number, w: number) => n.toString(16).padStart(w, "0");
export const sid = (i: number) => `00000000-0000-4000-8000-${hex(i + 1, 12)}`; // 학생
export const stid = (i: number) => `00000000-0000-4000-9000-${hex(i + 1, 12)}`; // 강사
const addDays = (ymd: string, n: number) => new Date(Date.parse(ymd + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

export interface World {
  courses: number[]; terms: number[]; classes: number[][]; subjects: number[][]; students: string[]; staff: string[];
  sessions: number[][]; mockSessions: number[]; teacherEmails: string[];
  /** 학기마다 시험 회차 id(번호 차례) */
  rounds: number[][];
}

/** sql: 시험 DB(관리자). teacherEmails: 강사와 이어 둘 계정(이미 로그인해 core.users 에 있어야 함). */
export async function buildWorld(sql: postgres.Sql, teacherEmails: string[]): Promise<World> {
  const R = rng(20261211), R2 = rng(20261219); // R2 = 0038 새 자료(옛 자료 차례를 흔들지 않게 따로)
  const ws = "weiz";
  const center = (await sql`select id::int as id from org.centers where workspace_id = ${ws} order by id limit 1`)[0].id as number;
  const W: World = { courses: [], terms: [], classes: [], subjects: [], students: [], staff: [], sessions: [], mockSessions: [], teacherEmails, rounds: [] };
  for (let i = 0; i < 6; i++) {
    await sql`insert into org.staff (id, workspace_id, name, email, center_id) values (${stid(i)}, ${ws}, ${"가상강사" + (i + 1)}, ${teacherEmails[i] ?? null}, ${center})`;
    W.staff.push(stid(i));
  }
  const plan = [
    { name: "가상 2028반", subs: [["대수", "수학"], ["기하", "수학"], ["정수", "수학"], ["물리", "과학"], ["화학", "과학"], ["생명", "과학"]], weeks: 20, start: "2025-03-01", end: "2025-07-31" },
    { name: "가상 2029반", subs: [["수학A", "수학"], ["과학A", "과학"]], weeks: 5, start: "2025-03-08", end: "2025-05-31" },
  ];
  let stu = 0;
  for (const [ci, p] of plan.entries()) {
    const [{ id: course }] = await sql`insert into class.courses (workspace_id, name, sort) values (${ws}, ${p.name}, ${ci + 1}) returning id::int as id`;
    W.courses.push(course);
    const [{ id: term }] = await sql`insert into class.terms (course_id, name, starts_on, ends_on, sort) values (${course}, '1차', ${p.start}, ${p.end}, 1) returning id::int as id`;
    W.terms.push(term);
    const subs: number[] = [];
    for (const [si, [n, cat]] of p.subs.entries()) {
      subs.push((await sql`insert into class.subjects (course_id, name, category, sort) values (${course}, ${n}, ${cat}, ${si + 1}) returning id::int as id`)[0].id as number);
    }
    W.subjects.push(subs);
    const cls: number[] = [];
    for (let k = 0; k < 4; k++) {
      cls.push((await sql`insert into class.classes (course_id, name, short, sort, homeroom_staff_id) values (${course}, ${`${ci ? "Q" : "W"}${k + 1}반`}, ${`${ci ? "Q" : "W"}${k + 1}`}, ${k + 1}, ${stid(k)}) returning id::int as id`)[0].id as number);
    }
    W.classes.push(cls);
    // 평가 규칙: 첫 과정은 바꾼 가중치·정수 기본 만점 없음(만점 없는 과목), 둘째 과정은 기본값
    if (ci === 0) {
      await sql`insert into class.rules (course_id, weights, hw_scale, note_penalty, alert, mock_default, cat_weights)
                values (${course}, ${sql.json({ att: 5, book: 5, beh: 5, act: 5, hw: 15, test: 20, mock: 45 })}, ${sql.json({ A: 100, B: 70, C: 30, D: 0 })}, 2.5,
                        ${sql.json({ drop: 10, gap: 15, rep: 2, days: 7 })}, ${sql.json({ [subs[0]]: 100, [subs[1]]: 100, [subs[3]]: 100, [subs[4]]: 80, [subs[5]]: 100 })},
                        ${sql.json({ 수학: 60, 과학: 40 })})`;
    }
    // 학생 80명(반마다 20명). 4명은 반을 옮김(옛 반 기록이 남음), 2명은 그만둠
    const mine: string[] = [];
    for (let i = 0; i < 80; i++, stu++) {
      const id = sid(stu);
      await sql`insert into people.students (id, workspace_id, name, name_no, center_id, school_name, entry_year)
                values (${id}, ${ws}, ${`가상${ci ? "을" : "갑"}${String(i + 1).padStart(2, "0")}`}, 0, ${center}, '가상중', 2024)`;
      mine.push(id);
      W.students.push(id);
    }
    const classOf = (i: number) => cls[Math.floor(i / 20)];
    // 세션: 주마다 토(수학)·일(과학). 홀수 주는 실전특강 평가 회차. 첫 과정 10주차 일요일은 휴강
    const sess: number[] = [];
    const moved = new Set([3, 24, 45, 66]);
    for (let w = 0; w < p.weeks; w++) {
      for (const d of [0, 1]) {
        const on = addDays(p.start, 7 * w + d);
        const holiday = ci === 0 && w === 9 && d === 1;
        const mock = !holiday && w % 2 === 1;
        const [{ id: s }] = await sql`insert into class.sessions (term_id, on_date, start_t, end_t, kind, week_label, mock)
          values (${term}, ${on}, ${d ? "13:00" : "18:30"}, ${d ? "16:00" : "21:30"}, ${holiday ? "holiday" : "class"}, ${`${w + 1}주차`}, ${mock}) returning id::int as id`;
        sess.push(s);
        if (mock) W.mockSessions.push(s);
        if (holiday) continue;
        for (const [k, c] of cls.entries()) {
          // 반마다 과목이 다름. W3반은 3주차 일요일 칸이 없음(그 회차 과학을 안 봄)
          if (ci === 0 && k === 2 && w === 2 && d === 1) continue;
          const pool = ci === 0 ? (d ? [3, 4, 5] : [0, 1, 2]) : [d];
          const sub = subs[pool[(k + w) % pool.length]];
          const staff = stid((pool[(k + w) % pool.length] + k) % 6);
          await sql`insert into class.session_cells (session_id, class_id, subject_id, staff_id, note) values (${s}, ${c}, ${sub}, ${staff}, '')`;
          // 회차별 만점: 정수(기본 만점 없음)는 일부 평가 회차만 50점
          if (mock && ci === 0 && sub === subs[2] && w % 4 === 1) {
            await sql`insert into class.mock_max (session_id, subject_id, max_score) values (${s}, ${sub}, 50) on conflict do nothing`;
          }
          const rows: Record<string, unknown>[] = [];
          for (let i = 0; i < 80; i++) {
            const home = moved.has(i) && w < 5 ? cls[(Math.floor(i / 20) + 3) % 4] : classOf(i); // 옮긴 학생: 5주차 전엔 옛 반
            if (home !== c) continue;
            const r = R();
            if (r < 0.04) continue; // 기록 없음
            const att = r < 0.08 ? "결석" : r < 0.16 ? "지각" : r < 0.5 ? "출석" : null;
            const mx = sub === subs[2] ? 50 : sub === subs[4] ? 80 : 100;
            const pre = R() < 0.03; // 입력 전(결석 아님, 원점수 빔)
            rows.push({
              session_id: s, class_id: c, student_id: mine[i], att, book: R() < 0.1 ? true : null,
              beh: R() < 0.2 ? Math.floor(R() * 3) : null, nt: R() < 0.3 ? Math.floor(R() * 3) : null,
              hw: ["A", "B", "C", "D"][Math.floor(R() * 4)], act: Math.floor(R() * 4), test: Math.round(R() * 1000) / 10,
              mock: mock && att !== "결석" && !pre ? Math.round(R() * mx * 10) / 10 : null, updated_by: "",
              act_g: R2() < 0.3 ? null : ["A", "B", "C"][Math.floor(R2() * 3)],
            });
          }
          if (rows.length) await sql`insert into class.records ${sql(rows)}`;
        }
      }
    }
    W.sessions.push(sess);
    // 반 이력: 옮긴 학생은 6주차 첫날 옛 반 → 지금 반(승급), 한 명은 8주차에 휴회(지금 상태 paused)
    for (const i of moved) {
      if (Math.floor(i / 20) >= 4) continue;
      await sql`insert into class.class_moves (course_id, student_id, on_date, from_class, to_class, kind, note)
                values (${course}, ${mine[i]}, ${addDays(p.start, 35)}, ${cls[(Math.floor(i / 20) + 3) % 4]}, ${classOf(i)}, '승급', '가상 이동')`;
    }
    const pausedI = 11;
    await sql`insert into class.class_moves (course_id, student_id, on_date, kind) values (${course}, ${mine[pausedI]}, ${addDays(p.start, 49)}, '휴회')`;
    // 복습 테스트: 과목마다 2회. 빈칸 10% · 미응시 5% · 빼기 5%
    const rv: Record<string, unknown>[] = [];
    for (let i = 0; i < 80; i++) for (const sub of subs) for (const no of [1, 2]) {
      const r = R2();
      if (r < 0.1) continue;
      const state = r < 0.15 ? "미응시" : r < 0.2 ? "빼기" : "응시";
      rv.push({ term_id: term, subject_id: sub, student_id: mine[i], no, score: state === "미응시" ? null : Math.round(R2() * 1000) / 10, state, class_id: classOf(i), updated_by: "" });
    }
    await sql`insert into class.review_scores ${sql(rv)}`;
    // 시험 = 모의고사(홀수 주 토요일). 모의고사 영역 꼴: 수학 = 대수 40(20점 2문항) · 기하 30 · 조합 30, 과학 = 첫 과정 물리·화학·생명과학·지구과학 30 · 둘째 과정 과학 60.
    //   환산 1.2 · 2/3(첫 과정 과학 120 → 80) / 둘째 과정 과학 60 → 4/3(80). 짝수 회는 모의고사 날짜가 비어 학기 칸 날짜(term_mocks.on_date)를 쓴다.
    //   첫 과정 3회 = 응시자 전체 석차 + 특강 밖 응시자. 학년도는 과정마다 따로(같은 작업공간 모의고사 회차 번호가 겹치지 않게).
    const rids: number[] = [], aids: number[] = [];
    const sciAreas = ci === 0 ? ["물리", "화학", "생명과학", "지구과학"] : ["과학"];
    const items: [string, string, string, number][] = [["math", "1", "대수", 20], ["math", "2", "대수", 20], ["math", "3", "기하", 30], ["math", "4", "조합", 30],
      ...sciAreas.map((ar, k): [string, string, string, number] => ["sci", String(k + 1), ar, ci === 0 ? 30 : 60])];
    for (let w = 1, no = 1; w < p.weeks; w += 2, no++) {
      const on = addDays(p.start, 7 * w);
      const [{ id: aid }] = await sql`insert into assess.assessments (workspace_id, kind, school_year, round, title, date, config)
        values (${ws}, 'mock', ${2090 + ci}, ${no}, ${`가상 모의 ${no}회`}, ${no % 2 ? on : null},
                ${sql.json({ conv: { math: "1.2", sci: ci === 0 ? "2/3" : "4/3" }, areas: { math: ["대수", "기하", "조합"], sci: sciAreas } })}) returning id::int as id`;
      aids.push(aid);
      const secs: Record<string, number> = {};
      for (const [k, key] of ["math", "sci"].entries()) secs[key] = (await sql`insert into assess.sections (assessment_id, key, name, sort) values (${aid}, ${key}, ${key === "math" ? "수학" : "과학"}, ${k}) returning id::int as id`)[0].id as number;
      const iids: number[] = [];
      for (const [k, [key, ino, area, mx]] of items.entries()) {
        iids.push((await sql`insert into assess.items (assessment_id, section_id, no, area, max, sort) values (${aid}, ${secs[key]}, ${ino}, ${area}, ${mx}, ${k}) returning id::int as id`)[0].id as number);
      }
      const [{ id: rid }] = await sql`insert into class.term_mocks (term_id, no, assessment_id, on_date, rank_basis) values (${term}, ${no}, ${aid}, ${no % 2 ? null : on}, ${ci === 0 && no === 3 ? "all" : "course"}) returning id::int as id`;
      rids.push(rid);
      const att = async (student: string) => (await sql`insert into assess.attempts (assessment_id, center_id, student_id) values (${aid}, ${center}, ${student}) returning id::int as id`)[0].id as number;
      const sc: Record<string, unknown>[] = [], skips: Record<string, unknown>[] = [];
      for (let i = 0; i < 80; i++) {
        const r = R2();
        if (r < 0.04) continue; // 응시 줄 없음(입력 전)
        const skip = r < 0.07, noMath = r < 0.12, noSci = r > 0.95;
        const tid = await att(mine[i]);
        if (skip) skips.push({ mock_id: rid, student_id: mine[i], updated_by: "" });
        for (const [k, [key, , , mx]] of items.entries()) {
          if ((key === "sci" && noSci) || (key === "math" && noMath && !skip)) continue;
          sc.push({ attempt_id: tid, item_id: iids[k], score: Math.round(R2() * mx), updated_by: "" });
        }
      }
      if (ci === 0 && no === 3) {
        const out = sid(199);
        await sql`insert into people.students (id, workspace_id, name, name_no, center_id, school_name, entry_year) values (${out}, ${ws}, '가상밖', 0, ${center}, '가상중', 2024) on conflict do nothing`;
        const tid = await att(out);
        for (const [k, [, , , mx]] of items.entries()) sc.push({ attempt_id: tid, item_id: iids[k], score: Math.round(mx * 0.9), updated_by: "" });
      }
      if (sc.length) await sql`insert into assess.item_scores ${sql(sc)}`;
      if (skips.length) await sql`insert into class.mock_skips ${sql(skips)}`;
    }
    W.rounds.push(rids);
    for (let i = 0; i < 80; i++) {
      const left = i === 7 || i === 58, paused = i === 11;
      await sql`insert into class.enrollments (course_id, student_id, class_id, scores, note, status, hope1, hope2)
                values (${course}, ${mine[i]}, ${classOf(i)}, ${sql.json({ alg: 10 + (i % 30), geo: 5 + (i % 20), com: i % 15, total: 15 + (i % 30) + (i % 20) + (i % 15) })},
                        ${i % 9 === 0 ? "메모" + i : ""}, ${left ? "left" : paused ? "paused" : "active"},
                        ${i % 5 === 0 ? "서울과학고" : i % 5 === 1 ? "경기과학고" : ""}, ${i % 7 === 0 ? "한국과학영재학교" : ""})`;
    }
    // 커트라인 1~3회(옛 실전특강 표 class.cutlines — 셈이 읽지 않음을 지키려고 그대로 넣음), 조치 기록, 총평
    for (let rd = 1; rd <= 3; rd++) for (let g = 0; g < 4; g++) {
      await sql`insert into class.cutlines (term_id, round, grp, value) values (${term}, ${rd}, ${g}, ${120 + rd * 3 + g * 5})`;
    }
    // 모의고사 커트라인 줄(assess.cutoffs — 셈이 읽는 것) 1~3회: 묶음 이름이 회마다 다름(대전이 둘째 · 셋째 묶음에 번갈아), 3회는 '서울'이 두 줄에 들어 서울과학고 = 커트라인 없음
    const cutNames = [["서울, 경기, KSA", "인천, 대구", "광주, 대전"], ["서울, 경기, KSA", "인천, 대구, 대전", "광주"], ["서울, 경기, KSA", "서울, 인천", "광주"]];
    for (let rd = 1; rd <= Math.min(3, aids.length); rd++) for (const [g, name] of cutNames[rd - 1].entries()) {
      await sql`insert into assess.cutoffs (assessment_id, name, math, sci, sort) values (${aids[rd - 1]}, ${name}, ${70 + rd * 2 + g * 3}, ${50 + g * 2}, ${g})`;
    }
    for (let i = 0; i < 10; i++) {
      await sql`insert into class.followups (course_id, term_id, student_id, class_id, subject_id, staff_id, on_date, kind, body, created_by)
                values (${course}, ${term}, ${mine[i * 7]}, ${classOf(i * 7)}, ${i % 3 ? subs[i % subs.length] : null}, ${stid(i % 6)},
                        ${addDays(p.start, 10 + i * 9)}, ${["보충수업", "학생 상담", "학부모 상담", "과제 재제출", "기타"][i % 5]}, ${"가상 조치 " + i}, '')`;
    }
    await sql`insert into class.reports (term_id, student_id, k, body) values (${term}, ${mine[0]}, 1, '가상 총평')`;
  }
  return W;
}
