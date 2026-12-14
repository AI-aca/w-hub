// 일일보고서(영역 daily, 작업공간 B 운영실) 서버 동작 묶음 — handler.ts 는 이 파일 하나만 들인다.
// 권한(총괄 결정 2026-12-14): 보기 = 열람 이상 · 줄·비용·가등록 = 입력 이상 · 설정·기준값·마감 = 관리. 영역이 꺼져 있으면(ready = false) 원장만(lib/registry.ts).
// 원본: 운영실 일일보고서 시트(대조표 docs/인수인계/65_일일보고서_원본대조표.md). 계산 lib/daily_calc.ts · 공용 lib/daily_data.ts.
import view from "./view.ts";
import entries from "./entries.ts";
import expenses from "./expenses.ts";
import pre from "./pre.ts";
import settings from "./settings.ts";

export default [...view, ...entries, ...expenses, ...pre, ...settings];
