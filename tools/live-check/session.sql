-- 실제 사이트 점검용 시험 세션(초안 — 원장님 승인 뒤 총괄이 돌린다. 이 저장소에서는 돌리지 않는다).
-- 돌리는 법: SQL 편집기에 붙여 실행, 또는 `supabase db query --linked --yes -f <지문을 넣은 파일>`(cleanup 과 같은 방법 — 총괄 12-09 확인).
-- 실제 원장님 계정·세션은 건드리지 않는다: 점검 전용 계정(이메일 live-check@w-hub.invalid — 받을 수 없는 주소)을 따로 만들고 1시간짜리 세션 하나만 넣는다.
-- 서버는 세션 글자를 저장하지 않고 sha256 지문(16진수 64자)만 core.sessions.token_hash 에 둔다(lib/auth.ts requireUser). 그래서 여기에는 지문만 넣는다.
-- 지문 얻기: npx deno run -A tools/live-check/admission.ts --make-session --out=<폴더> → 세션 글자는 <폴더>/live-check-session.txt, 화면에 지문.
-- 영역이 꺼져 있어도 원장(is_owner)은 서버를 쓸 수 있다(registry.ts). 점검 계정은 원장으로 만들되 1시간 뒤 세션이 끝나고, 점검 뒤 계정째 지운다.

-- 1) 만들기(지문 자리만 바꿈)
begin;
insert into core.users (email, name, is_owner, status) values ('live-check@w-hub.invalid', '점검 프로그램(임시)', true, 'approved');
insert into core.sessions (token_hash, email, expires_at, user_agent)
  values ('<지문>', 'live-check@w-hub.invalid', now() + interval '1 hour', 'live-check');
commit;

-- 2) 점검과 가상 학생 지우기(cleanup_<번호>.sql)가 끝난 뒤: 계정 지우기(세션은 함께 지워짐). 감사 기록의 이메일 글자는 남는다(누가 시험했는지).
--    cleanup_<번호>.sql 맨 끝에도 같은 줄이 주석으로 들어 있다(잊지 않게).
-- delete from core.users where email = 'live-check@w-hub.invalid';
