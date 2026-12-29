// 0052 의 '처음 채우기'를 시험 자료에 다시 한다: 옛 꼴(class.term_mocks · class.mock_skips)로 넣은 가상 자료를 실제 DB 에서처럼 옮긴다.
//   학년도가 빈 과정만 채운다 — 전에 학기에 넣은 시험 = 체크, 그 밖에 지금 있는 그 학년도 시험 = 체크 안 함. 실서버에서 도는 파일 그대로 실행한다.
import type postgres from "postgres";
export const fill0052 = async (sql: postgres.Sql) => { await sql.unsafe(await Deno.readTextFile(new URL("../../supabase/migrations/0052_class_year_mocks.sql", import.meta.url))); };
