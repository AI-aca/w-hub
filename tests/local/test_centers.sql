-- 시험 DB 전용(실서버에 쓰지 않음): 씨앗(0002)에서 이름에 괄호가 든 작업공간 A 센터 둘(정렬 3·5)을 가명으로 바꾼다.
-- 시험은 이 가명만 쓴다(공개 저장소). 옛 표기 = '가명(지역)', 옛 글자 = 가명 하나(옛 이름 목록 aliases, 0021).
-- 이름을 바꾸면 0021 트리거가 옛 이름을 aliases 에 넣으므로, 그 뒤 aliases 를 가명 글자로 다시 정한다. 여러 번 돌려도 같은 결과.
update org.centers set name = case sort when 3 then '달빛(지역)' else '물빛(지역)' end
  where workspace_id = 'weiz' and sort in (3, 5) and position('(' in name) > 1;
update org.centers set aliases = case sort when 3 then array['달빛'] else array['물빛'] end
  where workspace_id = 'weiz' and sort in (3, 5) and name in ('달빛(지역)', '물빛(지역)');
