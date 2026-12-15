-- W-HUB 0026: 영재학교 자소서 상태를 따로(항목 116 검수 중간 1, 원장님 12-08: 영재학교가 먼저이고 떨어져도 과학고에 지원할 수 있다).
--   영재학교 자소서를 최종 제출해도 과학고 자소서는 계속 쓸 수 있어야 한다 → 최종 제출·반려·상태(작성전·작성중·최종제출)를 지원 학교마다.
--   자리: 입시 칸(admission.profiles)에 영재학교 칸 하나만 더한다(0017 의 gifted_1st·gifted_2nd·gifted_final 이 result_* 옆에 있는 것과 같은 모양).
--     essay_status        = 과학고 지원학교(작업공간 B 는 외고·국제고 지원학교) 자소서 상태 — 지금 뜻 그대로(옛 자료 옮기기 tools/migrate 도 이 칸을 쓴다)
--     gifted_essay_status = 영재학교 지원학교(gifted_school) 자소서 상태 — 새 칸
--   같은 정보를 두 곳에 두지 않는다: 학생 전체 '요약' 칸은 만들지 않고, 목록·숫자 칸은 서버가 두 칸에서 계산한다(lib/admission_essaysave.ts).
--   선생님 잠금(essay_teacher_lock)은 학생 전체에 하나 그대로.
-- 더하기만 한다(새 칸·기본값·처음 값 채우기). 지우거나 이름을 바꾸지 않는다. 두 번 실행해도 같다(칸이 이미 있으면 아무것도 하지 않음 — 처음 값 채우기도 한 번만).
--
-- 처음 값(이미 있는 학생): 지금 상태를 그 학생이 글을 쓴 학교에 그대로 준다.
--   과학고 자소서 상태(essay_status)는 바꾸지 않는다. 영재학교 칸은 아래 둘 가운데 하나일 때만 지금 상태를 그대로 받고, 그 밖은 '작성전'.
--     ① 작업공간 A 학생이 영재학교만 지원(과학고 지원학교 줄 없음) — 이 학생의 자소서는 영재학교 자소서였다.
--     ② 두 학교 다 지원했고 영재학교 이름 꼬리표로 쓴 글(빈 칸 아님)이 있다 — 지금까지는 상태 하나로 두 학교가 함께 잠겼으므로 그대로 둔다.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'admission' and table_name = 'profiles' and column_name = 'gifted_essay_status') then
    alter table admission.profiles
      add column gifted_essay_status text not null default '작성전' check (gifted_essay_status in ('작성전', '작성중', '최종제출'));
    update admission.profiles p set gifted_essay_status = p.essay_status
      from people.student_tracks t
      where t.id = p.track_id and t.track = 'sci' and p.essay_status <> '작성전' and btrim(p.gifted_school) <> ''
        and btrim(p.gifted_school) is distinct from (select x.school_name from admission.targets x where x.track_id = p.track_id order by x.sort, x.id limit 1)
        and (not exists (select 1 from admission.targets x where x.track_id = p.track_id)
          or exists (select 1 from admission.essays e where e.track_id = p.track_id and e.school_name = btrim(p.gifted_school)
                       and e.content is not null and regexp_replace(replace(e.content, '[상세분할]', ''), '\s', '', 'g') <> ''));
  end if;
end $$;

-- 예상질문 기준 넓히기(PR #151 — 0025 다음): 두 학교(영재학교·과학고) 학생의 자소서 기반 예상질문도 학교마다 묶음 —
--   'gifted' = 영재학교 자소서로 만든 묶음, '' = 과학고 자소서(전과 같음). 0025 의 검사 '영재학교용은 생기부 기반만'을 '기준은 두 값 중 하나'로 넓힌다.
--   넓히기만 한다(지금 있는 줄은 모두 새 검사도 통과 — 자료를 바꾸지 않음). 이미 넓혔으면 아무것도 하지 않는다(두 번 실행해도 같음).
do $$
declare t text;
begin
  foreach t in array array['interviews', 'interview_answers', 'interview_annotations'] loop
    if exists (select 1 from pg_constraint x where x.conrelid = format('admission.%I', t)::regclass and x.conname = t || '_basis_check'
                 and pg_get_constraintdef(x.oid) like '%kind%') then
      execute format('alter table admission.%I drop constraint %I', t, t || '_basis_check');
      execute format('alter table admission.%I add constraint %I check (basis in (%L, %L))', t, t || '_basis_check', '', 'gifted');
    end if;
  end loop;
end $$;
