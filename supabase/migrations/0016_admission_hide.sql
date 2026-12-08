-- W-HUB 0016: 6단계 품질 고치기 — 진단 숨기기(원본 deleteAnalysis 를 지우지 않는 숨기기로, 52번 4-1). 칸 추가만, 기본값 active 라 지금 있는 줄은 그대로.
alter table admission.diagnoses add column if not exists status text not null default 'active' check (status in ('active', 'archived'));
