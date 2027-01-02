// 관리의 목록(계정 · 센터 · 학교 · 선생님)에서 방금 저장한 줄. 저장 뒤 새 목록이 오기 전에 그 줄을 다시 열면 고치기 전 값과 지문으로 열려,
//   혼자 고쳐도 '다른 분이 먼저 바꿨습니다'로 거절됐다(걷기 01-02) → 그 줄만 새 목록이 온 뒤에 연다. 다른 줄은 기다리지 않는다.
export interface SavedRows {
  /** 저장이 된 줄(목록을 새로 받기 시작하기 전에 부른다) */ add(key: string): void;
  /** 새 목록을 받음 */ clear(): void;
  /** 열려고 기다리는 줄인가(단추를 '여는 중…'으로) */ waiting(key: string): boolean;
  /** 줄을 연다. fresh = 새 목록을 기다리기(못 받으면 false — 알림은 받는 쪽이 한다), open = 창 열기(목록에서 그 줄을 다시 찾는다) */
  open(key: string, fresh: () => Promise<boolean>, redraw: () => void, open: () => void): Promise<void>;
}
export function savedRows(): SavedRows {
  const ids = new Set<string>();
  let want = "";
  return {
    add: (k) => void ids.add(k), clear: () => ids.clear(), waiting: (k) => want === k,
    async open(k, fresh, redraw, open) {
      if (!ids.has(k)) { want = ""; open(); return; }
      const at = location.hash;
      want = k; redraw();
      const ok = await fresh(), mine = want === k;
      if (mine) { want = ""; redraw(); }
      if (ok && mine && location.hash === at && !document.querySelector("dialog[open]")) open(); // 기다리는 사이 다른 줄이나 화면을 열었으면 그만둔다
    },
  };
}
