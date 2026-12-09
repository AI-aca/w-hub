-- W-HUB 0017: 6단계 — 영재학교 지원(원장님 결정 12-08). 영재학교와 과학고는 시험 기간이 달라 한 학생이 같은 해에 둘 다 볼 수 있다.
-- 입시 칸(등록 줄마다)에 영재학교 지원학교·1차·2차·최종 칸 추가만. 값 묶음·기본값은 과학고 칸과 같다(1차·2차·최종 = result_1st·result_2nd·result_final, 빈 값 = 아직 안 정함).
-- 과학고 지원학교는 admission.targets 표(학교 이름 1~60자)에 있고, 영재학교 지원학교는 이 칸(빈 값 = 미정, 60자까지)에 둔다.
alter table admission.profiles
  add column if not exists gifted_school text not null default '' check (length(gifted_school) <= 60),
  add column if not exists gifted_1st text not null default '' check (gifted_1st in ('', '합', '불', '대기')),
  add column if not exists gifted_2nd text not null default '' check (gifted_2nd in ('', '합', '불', '대기')),
  add column if not exists gifted_final text not null default '' check (gifted_final in ('', '합', '불', '대기'));
