// 0052 의 '처음 채우기'를 시험 자료에 다시 한다: 옛 꼴(class.term_mocks · class.mock_skips)로 넣은 가상 자료를 실제 DB 에서처럼 옮긴다.
//   학년도가 빈 과정만 채운다 — 전에 학기에 넣은 시험 = 체크, 그 밖에 지금 있는 그 학년도 시험 = 체크 안 함. 실서버에서 도는 파일 그대로 실행한다.
import type postgres from "postgres";
//   0052 가 보기 class.term_rounds 를 전 규칙으로 되돌리므로 0055 도 이어서 다시 하고, 지금 보기로 돌려놓게 0064 도 다시 한다(파일 차례 그대로).
export const fill0052 = async (sql: postgres.Sql) => { for (const f of ["0052_class_year_mocks", "0055_mock_total_default", "0064_eval_mocks"]) await sql.unsafe(await Deno.readTextFile(new URL(`../../supabase/migrations/${f}.sql`, import.meta.url))); };
