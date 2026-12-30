// 엑셀 · 시트에서 복사한 글 → 줄 × 칸. 붙여넣기 하는 화면이 모두 이것 하나로 읽는다(자리가 밀리지 않게 하는 약속).
//   · 가운데 · 맨 앞의 빈 줄과 빈 칸은 그 자리 학생 · 그 자리 칸의 것이라 버리지 않는다. 맨 끝의 빈 줄(엑셀이 붙이는 마지막 줄바꿈)만 버린다.
//   · 칸 안에 줄바꿈이 든 칸은 엑셀이 "…" 로 싸서 준다 → 한 칸으로 읽는다(줄로 나누면 아래가 한 줄씩 밀린다). 칸 안 줄바꿈은 빈칸 하나로(keepNl 이면 그대로 — 부른 쪽이 정리).

/** 줄마다 칸 글(앞뒤 빈칸은 떼지 않음). 빈 글이면 [] */
export function pasteRows(text: string, keepNl = false): string[][] {
  const s = text.replace(/\r\n?/g, "\n"), rows: string[][] = [[]];
  for (let i = 0; ;) {
    let cell = "";
    const q = s[i] === '"' ? /^"((?:[^"]|"")*)"(?=[\t\n]|$)/.exec(s.slice(i)) : null;
    if (q && /[\n\t]|""/.test(q[1])) { cell = q[1].replace(/""/g, '"'); if (!keepNl) cell = cell.replace(/\n+/g, " "); i += q[0].length; }
    else { while (i < s.length && s[i] !== "\t" && s[i] !== "\n") cell += s[i++]; }
    rows[rows.length - 1].push(cell);
    if (i >= s.length) break;
    if (s[i++] === "\n") rows.push([]);
  }
  while (rows.length && rows[rows.length - 1].every((c) => c.trim() === "")) rows.pop();
  return rows;
}

/** 표의 칸에 붙여넣은 글: 여러 칸이면 줄 × 칸, 한 칸짜리면 null(평소 입력처럼). 맨 앞이 빈 줄 · 빈 칸이어도 여러 칸이다(앞을 떼면 값이 한 칸 위 · 왼쪽으로 들어간다) */
export function pasteCellsOf(text: string, keepNl = false): string[][] | null {
  const rows = pasteRows(text, keepNl);
  return rows.length > 1 || (rows[0]?.length ?? 0) > 1 ? rows : null;
}
/** 빈칸이라 있던 값을 그대로 둔 칸 수 알림 */
export const keptMsg = (n: number) => `붙여넣은 글의 빈칸 ${n}개는 있던 값을 그대로 두었습니다. 비우려면 칸에서 직접 비워 주세요.`;
