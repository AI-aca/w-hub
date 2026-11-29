// 고치는 중인 칸의 글 보관. 칸은 보통 live(저장된 값) 으로 그리는데, 쓰는 도중에 다른 일(다른 줄 저장 응답,
// 왼쪽 경보 숫자 등)로 화면을 다시 그리면 쓰던 글이 저장된 값으로 돌아가고 change 가 일어나지 않아 저장이 빠진다.
// 그래서 입력한 글을 그 값이 저장될 때까지 따로 들고 있다가 그린다.
//   .value=${live(d.value(k, 저장값))} @input=${d.input(k)} @blur=${d.blur(k, 저장값)}
//   저장 실패면 d.drop(k) (칸이 저장된 값으로 돌아가 보임). 저장 성공은 할 일 없음: 다음에 그릴 때 저장값과 같아져 저절로 지워진다.

type Field = HTMLInputElement | HTMLTextAreaElement;

export interface Drafts {
  /** 그릴 값: 고치는 중인 글이 있으면 그것, 없으면 저장된 값. 저장된 값과 같아진 글은 지운다. */
  value(key: string, saved: string): string;
  /** @input 에 다는 처리: 쓰는 글을 보관 */
  input(key: string): (e: Event) => void;
  /** @blur 에 다는 처리: 원래 글로 되돌려 놓고 나가면(change 없음) 보관도 지운다(남아 있으면 나중에 서버 값을 가린다) */
  blur(key: string, saved: string): () => void;
  /** 저장 실패: 보관을 버린다 */
  drop(key: string): void;
}

export function drafts(): Drafts {
  const m = new Map<string, string>();
  return {
    value(key, saved) {
      const d = m.get(key);
      if (d === undefined) return saved;
      if (d === saved) { m.delete(key); return saved; }
      return d;
    },
    input: (key) => (e) => { m.set(key, (e.target as Field).value); },
    blur: (key, saved) => () => { if (m.get(key) === saved) m.delete(key); },
    drop(key) { m.delete(key); },
  };
}
