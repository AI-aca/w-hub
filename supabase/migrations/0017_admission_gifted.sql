-- W-HUB 0017: 6단계 — 영재학교 합격 결과(옛 과학고 result_gifted, 원장님 결정 12-08). 입시 칸(등록 줄마다)에 칸 추가만. 값 묶음·기본값은 1차·2차·최종 결과 칸과 같다(빈 값 = 아직 안 정함).
alter table admission.profiles add column if not exists result_gifted text not null default '' check (result_gifted in ('', '합', '불', '대기'));
