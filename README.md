# BKC Finance

Notion 회계 템플릿을 기반으로 제작된 **실시간 클라우드 회계 웹 애플리케이션**입니다.
**Supabase Cloud (London `eu-west-2`)** 에 모든 데이터가 안전하게 저장·백업되며, **Mac Mini · MacBook · iPhone 16**에서 실시간으로 동기화됩니다.

## 주요 기능

- **Main Dashboard (대시보드)**
  - 연간 Total Income, Total Expenses, Net Saving, Annual Budget Usage 요약
  - 누적 Net Saving 추이 그래프 + Income / Expenses Breakdown 도넛 차트
  - 항목별 예산 대비 사용 현황 및 **잔여 예산 10% 이하(사용률 90% 이상) 자동 경고 배너 & 배지**
  - 분기별(`All Months`, `Q1`–`Q4`) 월별 Income / Expenses / Net 카드
- **Income Tab (수입 · 헌금 관리)**
  - `WK40_주일헌금` 등 주간/일자별 수입 시트 관리
  - **헌금 종류 Select** + **헌금 드린 사람 Select** (새 사람 추가 시 즉시 Select 반영)
  - 세부 항목 자동 `SUM` 계산 및 메인 월별 수입 자동 합산
- **Expenses Tab (지출 관리)**
  - 분기별 탭(`All`, `Q1`–`Q4`) 및 월별 접기/펼치기 리스트
  - **코드별 지출 항목 다중 선택(Multi-select)** + 새 코드·항목 즉시 추가
  - 지출 일자 선택(Date Picker) + 저장 전 **실시간 예산 영향 미리보기 & 10% 이하 경고**
- **Budgets & Lists Tab (예산 · 항목 · 팀 설정)**
  - 연도별 항목별 연간 예산 및 경고 기준(%) 설정
  - 지출 코드/항목, 헌금 종류, 헌금자 명단(개별/일괄 등록) 관리
  - 팀원 이메일 초대(공동 회계 관리, Row Level Security 보호)
- **Excel (`.xlsx`) 전체 내보내기**
  - `Summary_Monthly`, `Budget_vs_Actual`, `Income_Summary`, `Income_Details`, `Expenses` 5개 시트로 구성된 Excel 파일 원클릭 다운로드

## iPhone 16 홈 화면 앱처럼 설치하기 (PWA)

1. iPhone 16 **Safari**에서 배포된 GitHub Pages URL 접속
2. 하단 **공유(□↑)** 버튼 탭 → **홈 화면에 추가** 선택
3. MacBook · Mac Mini · iPhone 16에서 동일한 계정(또는 초대된 팀원 계정)으로 로그인하면 즉시 실시간 동기화됩니다.

## 로컬 실행 방법

```bash
python3 -m http.server 8080
```
브라우저에서 `http://localhost:8080` 으로 접속하세요.
