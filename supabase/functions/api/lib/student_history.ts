// 학생 한 명 화면 [바뀐 내역]의 학생 정보 줄(core.audit_log). 실전특강 수강 줄은 lib/class_log.ts enrollHistory.
//   구분(입시 관리 ↔ 생기부 진단만 · 끝냄 ↔ 다시 관리)은 입시 화면 동작으로도 바뀌고 그 기록은 입시 영역에 학생 번호 없이 등록 줄 번호로 남는다(areas/admission/sci.ts).
//   그것이 빠지면 마지막 줄이 지금 구분과 다르게 읽히므로(학생 · 홈 · 관리 걷기 12-25) 같이 찾아 '구분 변경' 모양으로 맞춘다. 기록은 고치지 않는다.
//   지금 구분은 학생 열람이면 이미 보이는 값(studentGet.tracks)이라 더 보이는 것은 없다. 합불 · 지원학교 같은 입시 자료의 기록은 넣지 않는다.
import type { Tx } from "./db.ts";
import { WORK_KO } from "./admission_work.ts";
import { admTrackKo } from "./student_tracks.ts";

type Detail = Record<string, unknown>;
interface Row { at: string; email: string; name: string; action: string; detail: Detail; area: string }

const WORK = "입시 구분 바꾸기", DONE = "입시 관리 끝냄", BACK = "입시 다시 관리";

/** 입시 영역 기록 → 학생 정보의 '구분 변경' 줄(studentTrackSave 가 남기는 것과 같은 말) */
function asTrack(ws: string, action: string, d: Detail): Detail {
  const y = `입시 ${d.school_year}학년도`;
  if (action !== WORK) return { changes: { [admTrackKo(ws)]: action === DONE ? [`${y} 관리 중`, `${y} 끝냄`] : [`${y} 끝냄`, `${y} 관리 중`] } };
  const pair = (d.changes as Record<string, unknown[]> | undefined)?.[WORK_KO.manage] ?? [];
  const ko = (v: unknown) => `${y} ${v === "켬" ? WORK_KO.manage : WORK_KO.record}`;
  return { changes: { [admTrackKo(ws)]: [ko(pair[0]), ko(pair[1])] } };
}

/** 처음부터 생기부 진단만으로 등록한 줄: '관리 중' 뒤에 구분을 붙인다(기록에는 changes 밖 adm_work 로 남아 안 보였음) */
function withWork(ws: string, d: Detail): Detail {
  const ch = d.changes as Record<string, unknown[]> | undefined, k = admTrackKo(ws);
  return d.adm_work && ch?.[k] ? { ...d, changes: { ...ch, [k]: [ch[k][0], `${ch[k][1]} · ${WORK_KO.record}`] } } : d;
}

/** 새것부터 50줄. 고친 사람은 이메일 대신 이름으로 보이게 이름 칸을 더한다(화면 기준 3절). 담당 센터 확인은 부르는 쪽(loadOne)이 먼저 */
export async function studentHistory(tx: Tx, ws: string, id: string): Promise<Row[]> {
  const rows = await tx`
    select l.at, l.email, coalesce(u.name, '') as name, l.action, l.detail, l.area
    from core.audit_log l left join core.users u on u.email = l.email
    where l.workspace_id = ${ws} and ((l.area = 'students' and l.detail->>'id' = ${id})
      or (l.area = 'admission' and l.action in ${tx([WORK, DONE, BACK])}
          and l.detail->>'track_id' in (select t.id::text from people.student_tracks t where t.student_id = ${id})))
    order by l.at desc limit 50` as unknown as Row[];
  return rows.map((r) => r.area === "admission"
    ? { ...r, action: "구분 변경", detail: asTrack(ws, r.action, r.detail), area: "students" }
    : { ...r, detail: withWork(ws, r.detail) });
}
