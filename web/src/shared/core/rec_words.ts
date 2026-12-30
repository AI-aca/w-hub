// 생기부 일 이름 넷(총괄 msg_6534f48c2746 — 같은 일은 어디서나 같은 이름). 목록 · 학생 화면 · 창 제목 · 홈 할 일 · 작업공간 B · 사용 안내 · 시험 글자가 모두 여기서 가져온다.
// 서버가 돌려주는 안내 글(supabase/functions/api/lib/admission_job.ts already_diagnosed)은 이 파일을 가져올 수 없어 같은 낱말을 그대로 적는다.
export const REC_ACT = { up: "생기부 올리기", reup: "생기부 다시 올리기", diag: "진단하기", rediag: "다시 진단하기" } as const;
/** 진단을 시작한 알림 — 두 작업공간 같은 글, 걸리는 시간만 다름(A 는 근거 뽑기 · 채점 · 조언, B 는 한 단계) */
export const diagStarted = (fo: boolean): string => `진단을 시작했습니다. ${fo ? "1~3분" : "2~5분"} 걸립니다.`;
