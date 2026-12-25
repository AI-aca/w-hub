// 부딪힘(conflict)을 일부러 넘기고 넣는 시험용 load. n = 그 자리에서 나와야 하는 부딪힘 줄 수(다르면 tools/migrate/conflict.ts 가 멈춰 시험이 떨어진다).
//   그냥 load 는 부딪힘이 1줄이라도 있으면 멈추고 되돌린다(conflict_test.ts · sci_test.ts 명령 줄 시험).
import { load, type LoadOpt, type Target } from "../../tools/migrate/run.ts";
import type { ExtractResult, Job } from "../../tools/migrate/lib.ts";

export const loadOver = (n: number, job: Job, url: Target, data: ExtractResult, opt: LoadOpt) => load(job, url, data, { ...opt, allowConflicts: { n, reason: "가상 시험 까닭" } });
