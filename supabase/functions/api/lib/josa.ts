// 낱말 뒤에 받침에 맞는 조사를 붙인다: 나반은 · 진도는 · '3주차'로 · 가상1로. 서버와 화면이 같이 쓴다.
//   끝의 따옴표 · 괄호 · 문장 부호는 건너뛰고 마지막 글자로 본다. 숫자는 읽는 소리(1 일 · 3 삼 · 6 육 · 7 칠 · 8 팔 · 0 영), 영어는 글자 이름(L · M · N · R 만 받침).
//   '으로'는 받침이 ㄹ 이면 '로'. 읽을 글자가 없으면 두 가지를 다 적는다(은(는)).

export type Josa = "은" | "이" | "을" | "으로";
const NO: Record<Josa, string> = { 은: "는", 이: "가", 을: "를", 으로: "로" };
const BOTH: Record<Josa, string> = { 은: "은(는)", 이: "이(가)", 을: "을(를)", 으로: "(으)로" };
/** 받침: 0 없음 · 8 ㄹ · 그 밖은 있음 */
const DIGIT = [21, 8, 0, 16, 0, 0, 1, 8, 8, 0];
const ALPHA: Record<string, number> = { l: 8, r: 8, m: 16, n: 4 };

export function josa(w: string, j: Josa): string {
  const c = (w.match(/[가-힣0-9A-Za-z](?=[^가-힣0-9A-Za-z]*$)/) ?? [""])[0];
  if (!c) return w + BOTH[j];
  const b = /\d/.test(c) ? DIGIT[Number(c)] : /[a-z]/i.test(c) ? ALPHA[c.toLowerCase()] ?? 0 : (c.charCodeAt(0) - 0xac00) % 28;
  return w + (b === 0 || (j === "으로" && b === 8) ? NO[j] : j);
}
