// 자소서 글자 수·문항 제한·'[상세분할]' 표지는 서버와 한 파일(6-2 계산 모듈, supabase/functions/api/lib/admission_essay.ts)을 같이 쓴다. 화면은 여기서 가져다 쓴다.
export { charCount, questionLimit, SPLIT_MARK } from "../../../../supabase/functions/api/lib/admission_essay";
