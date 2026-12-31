// 반을 지난 날짜로 옮기면 그날부터의 기록이 새 반을 따라간다(서버 lib/class_follow.ts). 반 옮기기 창 · 새 학기 적용 · 시간표 저장(회차의 날짜를 고침)의 알림 뒤에 붙이는 글.
export interface Follow { /** 새 반으로 따라간 기록 */ moved: number; /** 새 반에 그날 수업이 없어 옛 반에 남은 기록 */ kept: number; /** 값이 부딪혀 새 반 것을 남긴 칸 */ clash: number }
export function followText(f: Follow | undefined): string {
  if (!f) return "";
  return [f.moved ? ` 기록 ${f.moved}개가 새 반으로 따라갔습니다.` : "", f.kept ? ` 새 반에 그날 수업이 없는 기록 ${f.kept}개는 앞 반의 주간 기록에 남았습니다.` : "",
    f.clash ? ` 값이 부딪혀 새 반 것을 남긴 칸 ${f.clash}개는 바뀐 내역에서 앞 반의 값을 볼 수 있습니다.` : ""].join("");
}
