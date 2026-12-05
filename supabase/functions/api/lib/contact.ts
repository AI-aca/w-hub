// 학생·강사 칸 글자 정리(서버 저장 한 곳). 원본 규칙을 그대로 옮긴다.
//  - 연락처: 옛 2028win script_v2.js formatPhone — 숫자만 남겨 11자리 3-4-4, 10자리 3-3-4, 그 밖은 숫자만.
//    원본은 연락처 칸을 고칠 때만 정리하므로, 여기서도 칸 값이 바뀐 때만 정리한다(다른 칸만 고친 저장이 옛 연락처를 바꾸지 않게).
//  - 학교: 옛 School-Record index.html sch() — 앞뒤 빈칸 없애고, 겹친 빈칸은 하나로, 끝의 '중학교'는 '중'으로.

export function formatPhone(v: string): string {
  if (!v) return "";
  const n = v.replace(/[^0-9]/g, "");
  if (n.length === 11) return n.replace(/(\d{3})(\d{4})(\d{4})/, "$1-$2-$3");
  if (n.length === 10) return n.replace(/(\d{3})(\d{3})(\d{4})/, "$1-$2-$3");
  return n;
}

/** 저장할 연락처: 이전 값과 글자가 같으면 그대로, 바뀌었으면 formatPhone */
export function phoneIn(raw: string, before?: string | null): string {
  return before != null && raw === before ? before : formatPhone(raw);
}

/** 원본 sch() 와 같은 정리 */
export function schoolName(v: unknown): string {
  return String(v ?? "").trim().replace(/\s+/g, " ").replace(/중학교$/, "중");
}
