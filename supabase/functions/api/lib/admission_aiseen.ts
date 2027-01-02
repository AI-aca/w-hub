// 입시 AI 를 다시 부르기 전에 '화면이 본 것이 지금 것인지' 견주는 표시 둘. 그사이 다른 분이 새로 만들었으면 시작하지 않는다 —
//   못 본 새 결과를 묻지 않고 바꾸거나 AI 요금을 한 번 더 쓰지 않게. 화면이 표시를 보내지 않으면(옛 화면) 전처럼 견주지 않는다.
import type { Tx } from "./db.ts";
import { AREA } from "./admission_scope.ts";

/** 진단(d)의 조언 표시. 조언이 새로 만들어지면 바뀐다 */
export const adviceSum = (tx: Tx) => tx`md5(coalesce(d.advice_json::text, ''))`;
/** 합격 사례 파일(f)의 마지막으로 마친 문장 모으기 작업(없으면 null) */
export const doneJob = (tx: Tx, ws: string) => tx`(select x.id::text from core.jobs x where x.workspace_id = ${ws} and x.area = ${AREA} and x.kind = 'ex_extract' and x.status = 'done'
  and x.target->>'exemplar_file_id' = f.id::text order by x.created_at desc limit 1)`;
