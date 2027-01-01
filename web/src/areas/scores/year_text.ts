// 학년도 기간 글의 '2028학년도' 가 좁은 칸에서 '2028 / 학년도' 로 꺾이지 않게 묶어 그린다(글은 서버와 같이 쓰는 mock_year.ts).
import type { TemplateResult } from "lit-html";
import { nw } from "../../shared/ui/ui";

export const yearText = (s: string): (TemplateResult | string)[] => s.split(/(\d{4}학년도)/).map((x, i) => (i % 2 ? nw(x) : x));
