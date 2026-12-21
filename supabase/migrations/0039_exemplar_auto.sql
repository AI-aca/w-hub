-- 0039 생기부 합격 사례 자동 등록(항목 169, 짜임 docs/화면짜임/생기부_합격사례.md). 추가만 한다(지우기·바꾸기 없음 — 다시 돌려도 같음).
--   지원·합격(admission.profiles)에 영재학교·과학고 '최종 합'이 들어가면 그 학생의 생기부가 합격 사례가 된다(서버 lib/admission_exauto.ts).
--   합격 여부는 profiles 한 곳에만 두고, 사례 파일 줄은 트랙 번호(track_id)로 잇는다. 파일은 복사하지 않고 학생 생기부 파일(record_file_id)을 가리킨다.
--   1) source: 어디서 온 사례인가 — legacy(옛 사이트에서 옮긴 초기 사례) · manual(손으로 올림) · auto(최종 합격으로 자동). 있는 줄은 legacy_key 로 나눈다.
--   2) track_id · record_file_id: 자동 사례의 원천(트랙)과 가리키는 학생 생기부. 손으로 올린 사례는 비어 있다.
--   3) 트랙마다 자동 사례 하나(고유 색인) — 저장을 두 번 눌러도, 채우기를 두 번 돌려도 한 줄.
--   번호 0039 는 총괄이 정함(0038 = 실전특강). 합칠 때 번호를 다시 확인한다.
--   잠금 기다림 한도: 칸 더하기(check 포함)는 표 독점 잠금을 잡는다 — 운영 중 요청과 겹치면 5초 넘게 기다리지 않고 실패(다시 돌리면 됨).

set lock_timeout = '5s';

alter table admission.exemplar_files add column if not exists source text not null default 'manual' check (source in ('legacy', 'manual', 'auto'));
update admission.exemplar_files set source = 'legacy' where legacy_key is not null and source = 'manual';

-- 등록 줄을 가리키는 다른 입시 표와 같이 restrict(자동 사례가 있는 등록 줄은 지울 수 없음 — 자료가 있는 등록 줄·학생은 지우지 않는다)
alter table admission.exemplar_files add column if not exists track_id bigint references people.student_tracks(id) on delete restrict;
alter table admission.exemplar_files add column if not exists record_file_id bigint references admission.record_files(id) on delete set null;

create unique index if not exists exemplar_files_auto_track on admission.exemplar_files(track_id) where source = 'auto';
create index if not exists exemplar_files_record on admission.exemplar_files(record_file_id) where record_file_id is not null;

reset lock_timeout;
