# Confirmed Intent: Shared Calendar Statutory Holidays (`nygc` & `mindmap`)

- **Confirmed At**: 2026-12-10 (JST)
- **Outcome**: `nygc`와 `mindmap`의 공유 캘린더에 일본·한국 공식 법정공휴일 정보와 빨간날(휴일 날짜 강조) 표시를 추가한다.
- **User**: `nygc`(일본 사업장 기준 사용자) 및 `mindmap`(일본·한국 일정을 함께 보는 개인/팀 사용자).
- **Why**: 공유 캘린더에서 일요일 외의 법정공휴일(대체공휴일·음력 공휴일 포함)을 바로 식별할 수 없어 일정 확인 시 불편함이 있음.

## Success Criteria

1. **`nygc` 공유 캘린더**
   - ON/OFF 설정 없이 **항상 일본 법정공휴일만** 표시한다.
   - 일본 공휴일만 표시되므로 **🇯🇵 국기 이모지는 포함하지 않고** 공휴일명만 표시한다.
   - 일본 법정공휴일(振替休日·国民の休日 포함) 날짜 숫자를 빨간색(`text-rose-600`)으로 표시한다.

2. **`mindmap` 공유 캘린더**
   - `기념일 · D-Day 관리` 모달(`AnniversaryManagerModal`) 안에 **로그인한 사용자 개인(=기기) 설정**(`localStorage` 등)을 추가한다:
     - 공휴일 표시 대상: `[일본 공휴일 / 한국 공휴일 / 둘 다 / 끄기]`
     - `둘 다` 선택 시 하위 옵션: **빨간날로 표시할 국가 기준**(`[일본만 / 한국만 / 둘 다]`)
   - 빨간날 적용 여부와 무관하게 표시되는 모든 공휴일명 앞에는 **`🇯🇵` 또는 `🇰🇷` 국기 이모지**를 붙여 어느 국가의 공휴일인지 바로 알 수 있게 한다.

3. **공통 표시 규칙 (반응형 & 다국어)**
   - 앱 UI 언어(`ko`/`ja`/`en`)에 맞는 3개 국어 공식 공휴일 명칭을 자동 매핑해 표시한다.
   - **월간 뷰**:
     - 태블릿 이상(`sm` 이상: 태블릿·노트북·PC)에서는 날짜 숫자 우측에 작은 라벨로 공휴일명을 표시한다.
     - 스마트폰(`sm` 미만)에서는 월간 셀 내 공휴일명 텍스트 라벨은 숨기고(빨간 날짜 색상은 유지), 날짜 클릭 시 열리는 일간 상세 시트(`MobileDayBottomSheet`)에 공휴일명을 표시한다.
   - **주간·일간 뷰**: 날짜 헤더/상단에 공휴일명과 빨간날 색상을 표시한다.

## Constraints

- 모든 날짜·공휴일 계산은 JST(`Asia/Tokyo`) 기준을 준수한다.
- 외부 공휴일 API 호출 없이 클라이언트 내장 계산/사전(일본 공휴일법 + `korean-lunar-calendar` 기반 한국 음력 공휴일 및 대체공휴일)으로 즉시 동작해야 한다.
- `nygc`는 `npm run lint:i18n`, `npm run lint:jst`, `npm run lint:dialogs`, `npm run lint:modals`, `npm run build`를 모두 통과해야 하며, `mindmap`도 타입체크 및 빌드를 통과해야 한다.

## Out of Scope

- 온디맨드 AI 본문 번역(`useContentTranslation` / `TranslateButton`)
- `mindmap` 공휴일 설정의 서버 DB(스페이스 공통) 저장
- `nygc` 근태/연장근로(`jpOvertimeEngine`) 계산 로직 변경
- 정부 임시공휴일 실시간 외부 API 크롤링/조회
- `nygc` 공휴일명 앞 `🇯🇵` 국기 이모지 표시
