-- W-HUB 0060: 실전특강 — 수학 반과 과학 반을 따로 둔다(원장님 12-31). 서버 함수보다 먼저 넣는다.
--   지금 반(class.enrollments.class_id)이 곧 수학 반이고 대표 반이다. 과학 반만 새로 둔다.
--   1) class.courses.split_sci          : 이 과정이 수학 반과 과학 반을 따로 두는가. 처음 값 꺼짐 — 꺼진 과정은 아래 칸을 읽지 않는다.
--   2) class.enrollments.sci_class_id   : 과학 반. 비면 지금 반(수학 반)을 따른다.
--   3) class.next_places.sci_class_id   : 다음 학기 과학 반 예정. 비면 그 줄의 다음 반(class_id)을 따른다.
--   4) class.class_moves.track          : 비면 지금까지와 같은 뜻(수학 반이자 대표 반의 이력), '과학'이면 과학 반의 이력.
--      '과학' 줄의 from_class · to_class 가 비면 '수학 반과 같음'이라는 뜻이다.
-- 더하기만 한다. 있는 줄의 값은 하나도 고치지 않고 지우지 않는다. 두 번 실행해도 같다.
-- 넣기 전 확인(0줄이어야 함 — 아직 칸이 없음 / 줄 수를 적어 둔다):
--   select table_name, column_name from information_schema.columns where table_schema = 'class' and (column_name in ('split_sci', 'sci_class_id') or (table_name = 'class_moves' and column_name = 'track'));
--   select (select count(*) from class.courses) as courses, (select count(*) from class.enrollments) as enrollments, (select count(*) from class.next_places) as next_places, (select count(*) from class.class_moves) as class_moves;
-- 넣은 뒤 확인(첫 문장 4줄 / 둘째 문장은 앞에서 적은 줄 수와 같음 / 아래는 넷 다 0):
--   select (select count(*) from class.courses where split_sci) as split_on, (select count(*) from class.enrollments where sci_class_id is not null) as enr_sci,
--          (select count(*) from class.next_places where sci_class_id is not null) as next_sci, (select count(*) from class.class_moves where track is not null) as sci_moves;
-- 되돌리는 차례: 화면 → 서버 함수를 이 칸을 읽지 않는 판으로 먼저 되돌린다.
--   칸은 남겨 두어도 되지만, '과학' 이력 줄이 있으면(위 sci_moves > 0) 전 서버가 그 줄을 수학 반 이력으로 읽는다 → 그때는 아래 1)을 꼭 한다(과학 반 이력이 없어진다 — 먼저 백업).
--   1) delete from class.class_moves where track = '과학';
--   2) alter table class.class_moves drop column if exists track;
--      alter table class.next_places drop column if exists sci_class_id;
--      alter table class.enrollments drop column if exists sci_class_id;
--      alter table class.courses drop column if exists split_sci;

set lock_timeout = '5s';

alter table class.courses     add column if not exists split_sci boolean not null default false;
alter table class.enrollments add column if not exists sci_class_id bigint references class.classes(id) on delete set null;
alter table class.next_places add column if not exists sci_class_id bigint references class.classes(id) on delete set null;
alter table class.class_moves add column if not exists track text check (track is null or track = '과학');

create index if not exists enrollments_sci_class on class.enrollments (sci_class_id) where sci_class_id is not null;
create index if not exists next_places_sci_class on class.next_places (sci_class_id) where sci_class_id is not null;
