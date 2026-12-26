-- 같은 학생이 두 입시 학년도에 들어가 있는지 세기 (찾기 시험 여섯째 3절). 읽기 전용 · 숫자만(이름 · 학생 번호는 내지 않음).
--   왜: [지원·합격] 화면의 [이미 있는 학생]으로 넣으면 학생 학년이 아니라 보던 명단의 학년도로 들어갔다(같은 중2 가 화면에 따라 2027 또는 2028).
--   학년으로 정한 학년도 = 중1 입학 연도 + 3 (화면 web/src/shared/ui/admyear.ts admYearOf 와 같음). 이미 그 해를 지난 학생은 견주지 않는다.
--   두 학년도에 든 학생이 모두 잘못은 아니다(재수 등 일부러 둘 다 넣은 경우가 있을 수 있음). 이 조회는 아무것도 고치지 않는다.
begin transaction read only;
with t as (
  select s.workspace_id as ws, k.track, k.student_id, k.school_year, k.status, s.entry_year + 3 as want
  from people.student_tracks k join people.students s on s.id = k.student_id
  where s.status = 'active'
), per as (
  select ws, track, student_id,
         count(*) as years,
         count(*) filter (where status = 'active') as active_years,
         bool_or(school_year = want) as has_want,
         bool_or(school_year <> want and status = 'active') as has_other
  from t group by ws, track, student_id
)
select per.ws as "작업공간", per.track as "구분",
       count(*) as "입시 학생",
       count(*) filter (where years >= 2) as "두 학년도 이상(끝냄 포함)",
       count(*) filter (where active_years >= 2) as "두 학년도 이상 관리 중",
       count(*) filter (where active_years >= 2 and has_want and has_other) as "그 가운데 하나는 학년과 맞고 하나는 다름",
       (select count(*) from t where t.ws = per.ws and t.track = per.track and t.status = 'active' and t.school_year < t.want) as "학년보다 이른 학년도로 든 줄",
       (select count(*) from t where t.ws = per.ws and t.track = per.track and t.status = 'active' and t.school_year > t.want) as "학년보다 늦은 학년도로 든 줄",
       (select count(*) from t where t.ws = per.ws and t.track = per.track and t.status = 'active' and t.want is null) as "입학 연도가 비어 견주지 못한 줄"
from per group by per.ws, per.track order by per.ws, per.track;
rollback;
