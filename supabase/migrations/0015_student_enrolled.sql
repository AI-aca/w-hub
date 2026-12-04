-- W-HUB 0015: 학생 '수강 중' 표시(두 작업공간 같음)
--   기준: docs/인수인계/57_구분_기준.md 5절(처음 열면 지금 학생만, 지난 학생은 찾을 때만, 지우지 않고 숨기기만),
--         설계: docs/인수인계/60_수강중_표시_설계.md.
--   추가만 한다(새 칸·새 색인). 기존 칸·자료는 바꾸지 않는다. 두 번 실행해도 결과가 같다.
--   파일 번호(0015)는 총괄이 정한다 — 다른 migration 과 겹치면 번호만 바꾼다(내용은 순서와 무관).
--
--   enrolled = 지금 학원에 다니는 학생인가(학생마다 한 칸).
--     구분(영재학교·과학고 / 실전특강 / 내신)은 저장하지 않고 지금처럼 서버 lib/student_tracks.ts 가 계산한다.
--     학생 탭 처음 화면 = 수강 중(enrolled) 이면서 고른 구분에 드는 학생. 수강 안 함 학생은 검색·'수강 안 함' 고르기로만 보인다.
--     보관(status 'archived')은 그대로: 잘못 넣은 학생·중복 등 명부에서 빼 두는 것(관리 권한). 수강 안 함은 다녔던 학생(입력 권한).
--   처음 값: 기존 학생은 모두 true(지금 보이는 학생이 그대로 보이게). 화면·내신 입력에서 새로 만든 학생도 true.
--            옛 자료를 옮겨 오는 도구는 값을 직접 넣는다(설계 문서 6절).

alter table people.students add column if not exists enrolled boolean not null default true;
comment on column people.students.enrolled is '수강 중(지금 다니는 학생). false = 지난 학생, 학생 탭에서 찾을 때만 보임. 보관(status)과 별개';
create index if not exists students_ws_enrolled_idx on people.students(workspace_id, enrolled) where status = 'active';
