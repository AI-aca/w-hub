// 서버 시험의 가짜 서버(구글 키 · 파일 저장소 · live_check 의 API)가 뜨기 전에, 그 포트를 다른 프로그램이 127.0.0.1(또는 ::1)에서
// 이미 잡고 있으면 멈춘다.
//   Windows 에서는 그래도 Deno.serve(0.0.0.0)가 오류 없이 뜨고, localhost 로 보낸 요청은 먼저 잡은 프로그램이 받는다
//   → 시험이 엉뚱한 까닭으로 떨어진다(예행 보고 Fw1223: 구글 키 포트가 잡혀 로그인이 모두 실패 → diag_locks 0/12 · daily_test 1/22
//   'no_session', 포트를 일부러 잡아 같은 꼴을 재현).
//   127.0.0.1 에만 뜨는 가짜 홈페이지(fake_homepage.ts)는 겹치면 Deno.serve 가 바로 AddrInUse 로 멈추므로 따로 보지 않는다.
export function portFree(port: number, what: string, effect: string) {
  for (const hostname of ["127.0.0.1", "::1"]) {
    let l: Deno.Listener | null = null;
    try {
      l = Deno.listen({ hostname, port });
    } catch (e) {
      if (e instanceof Deno.errors.AddrInUse) {
        throw new Error(`${what} 포트 ${port}(${hostname})를 다른 프로그램이 이미 쓰고 있습니다. 이대로면 ${effect}. 그 프로그램을 끄거나 다른 WHUB_TEST_SLOT 으로 돌려 주세요.`);
      }
      // ::1 이 없는 PC 등 — 잡혀 있는 것이 아니므로 넘어간다
    }
    l?.close();
  }
}
