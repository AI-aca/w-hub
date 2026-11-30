// 화면 시험이 쓰는 주소는 여기 한 곳에서만 정한다(설정·시험 파일은 이것을 가져다 쓴다).
// 화면(vite) 포트는 E2E_WEB_PORT 로 바꿀 수 있다. 시험 서버(tests/local/serve.ts)도 같은 값으로 허용 출처를 정한다.
export const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 5199);
export const WEB = `http://localhost:${WEB_PORT}`;
// 시험 서버 포트도 E2E_API_PORT · E2E_SIGN_PORT 로 바꿀 수 있다(tests/local/serve.ts 와 같은 값).
export const API = `http://localhost:${process.env.E2E_API_PORT ?? 8000}/api`;
export const SIGN = `http://localhost:${process.env.E2E_SIGN_PORT ?? 8099}/sign`;
