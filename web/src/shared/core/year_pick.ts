// 처음 고르는 연도·학년도 규칙은 서버와 한 파일을 같이 쓴다(supabase/functions/api/lib/year_pick.ts — 첫 화면 카드와 같은 값). 화면은 여기서 가져다 쓴다.
export { mockSchoolYear, pickYear } from "../../../../supabase/functions/api/lib/year_pick";
