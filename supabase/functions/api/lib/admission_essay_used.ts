// 자소서 설정(학교별 문항 · 글자수 · 공백 포함 계산)을 바꾸기 전에 화면이 묻는 데 쓰는 것: 이미 쓴 자소서 글의 길이(총괄 결정 12-23).
//   화면은 새 글자수 · 새 공백 규칙으로 "이미 쓴 n건 가운데 넘는 것 m건"을 센다 — 그래서 글이 아니라 길이 두 개(공백 포함 · 공백 뺌)만 보낸다.
//   글 = 등록 줄(학생 × 학년도) · 학교 · 문항마다 마지막으로 저장한 글(admission.essays 는 이력이라 마지막 줄). 빈 글은 세지 않는다.
//   학교 설정과 잇기: 학교 이름 + 문항 항목명. 적용 학년도가 있는 설정은 그 학년도 등록 줄만, 빈 설정(기본)은 그 학교에 학년도 설정이 따로 없는 학년도의 줄만.
import type { Tx } from "./db.ts";
import { SPLIT_MARK } from "./admission_essay.ts";

type School = { id: number; school_name: string; school_year: number | null };
/** 학교 설정 번호 → 항목명 → [공백 포함 길이, 공백 뺀 길이][] */
export async function essayLens(tx: Tx, ws: string, schools: School[]): Promise<Record<string, Record<string, [number, number][]>>> {
  const out: Record<string, Record<string, [number, number][]>> = {};
  if (!schools.length) return out;
  const rows = await tx`select distinct on (e.track_id, e.school_name, e.question_label) t.school_year::int as year, e.school_name, e.question_label as label, e.content
    from admission.essays e join people.student_tracks t on t.id = e.track_id join people.students s on s.id = t.student_id
    where s.workspace_id = ${ws} and e.school_name = any(${[...new Set(schools.map((x) => x.school_name))]})
    order by e.track_id, e.school_name, e.question_label, e.saved_at desc, e.id desc`;
  const yearly = new Set(schools.filter((x) => x.school_year != null).map((x) => `${x.school_name}|${x.school_year}`));
  for (const sc of schools) {
    const m: Record<string, [number, number][]> = {};
    for (const r of rows) {
      if (r.school_name !== sc.school_name) continue;
      if (sc.school_year != null ? r.year !== sc.school_year : yearly.has(`${r.school_name}|${r.year}`)) continue;
      const t = String(r.content ?? "").split(SPLIT_MARK).join("");
      if (!t.trim()) continue;
      (m[r.label as string] ??= []).push([t.length, t.replace(/\s+/g, "").length]);
    }
    out[String(sc.id)] = m;
  }
  return out;
}
