// 옮겨 오기 작업 목록. 새 작업은 파일 하나 만들고 여기에 더한다.
import type { Job } from "../lib.ts";
import mockExams from "./mock_exams.ts";
import mockUsers from "./mock_users.ts";
import naesinPapers from "./naesin_papers.ts";
import naesinResults from "./naesin_results.ts";
import weiz2028 from "./weiz2028.ts";
import record from "./record.ts";
import sci from "./sci.ts";
import ysie from "./ysie.ts";

export const JOBS: Job[] = [mockUsers, weiz2028, mockExams, naesinPapers, naesinResults, record, sci, ysie];
