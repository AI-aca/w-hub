// 확인용(넣지 않음): 날짜만 앞날로 보이게 한다. Node(--import) · Deno(serve.ts 맨 앞) · 브라우저(index.html)가 같이 쓴다
(() => {
  const g = globalThis, off = Number(g.CLK_OFF ?? g.process?.env?.CLK_OFF ?? 0);
  if (!off || g.__clkOn || g.__pwClock) return; // __pwClock = 시험이 시계를 직접 정한 화면
  g.__clkOn = true;
  const N = g.Date, real = N.now.bind(N), now = () => real() + off; // real 을 먼저 잡아 둔다: 시험 서버(serve.ts)가 Date.now 를 바꿔 끼우면 서로를 끝없이 불렀다(실행 53027369599)
  let put = null; // 누가 바꿔 끼운 Date.now
  g.Date = new Proxy(N, {
    construct: (t, a, nt) => Reflect.construct(t, a.length ? a : [now()], nt),
    apply: () => new N(now()).toString(),
    get: (t, k) => (k === "now" ? put ?? now : Reflect.get(t, k)),
    set: (t, k, v) => (k === "now" ? (put = v, true) : Reflect.set(t, k, v)),
  });
})();
