// 사이트의 모양(CSS) 전부를 첫 화면에서 한 번에, 정해진 차례로 싣는다(main.ts 의 app·frame·paper 다음).
//   화면 코드는 메뉴마다 나눠 받지만(shell/views.ts) CSS 는 나누지 않는다 — 나누면 영역 CSS 가 들어간 차례대로 붙어 같은 선택자의 이김이
//   들어간 차례에 따라 달라진다. 이 차례 = 나누기 전 한 덩어리 빌드가 낸 차례(그때와 같은 CSS 파일이 나온다).
// 영역 파일이 CSS 를 새로 불러오면 여기에도 적는다(빠지면 web/vite.config.ts 의 검사가 빌드를 멈춘다).
import "../areas/home/home.css";
import "./guide/guide.css";
import "../areas/students/sheet.css";
import "../shared/ui/qchips.css";
import "../areas/admin/admin.css";
import "../areas/class/timetable.css";
import "../areas/class/week_phone.css";
import "../areas/class/roster.css";
import "../areas/class/report.css";
import "../areas/class/letter.css";
import "../areas/scores/report.css";
import "../areas/scores/mock.css";
import "../areas/scores/naesin/result.css";
import "../areas/analysis/analysis.css";
import "../areas/admission/essay.css";
import "../areas/admission/tabs.css";
import "../areas/admission/bigview.css";
import "../areas/admission/report.css";
import "../areas/admission/iq.css";
import "../areas/admission/stu.css";
import "../shared/ui/rich.css";
import "../areas/diag/exam/exam.css";
import "../areas/daily/daily.css";
import "../areas/diag/diag.css";
import "../areas/diag/report.css";
import "../areas/diag/bank/bank.css";
