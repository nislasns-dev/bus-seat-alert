# 🚌 시외버스 취소표 알림

매진된 시외버스 노선·시간대를 등록해 두면, 자리가 새로 났을 때 폰으로 푸시 알림을 보내요. 전부 무료로 돌아가요.

- **사이트**: GitHub Pages (`web/`)
- **잔여석 확인**: GitHub Actions가 약 5분마다 티머니 시외버스를 조회 (`checker/check.js`)
- **저장·로그인·푸시**: Firebase 무료 요금제 (Firestore, 익명 로그인, Cloud Messaging)

> 고속버스는 예매 사이트(코버스)가 자동 접속을 막고 있어서 지원하지 않아요.
> GitHub 예약 실행은 붐빌 때 몇 분~십몇 분 늦어질 수 있어요.

## 처음 설정 (한 번만)

1. **Firebase 서비스 계정 키 만들기**
   [Firebase 콘솔 → 프로젝트 설정 → 서비스 계정](https://console.firebase.google.com/project/nis-bus-seat-alert/settings/serviceaccounts/adminsdk)에서 **새 비공개 키 생성** → JSON 파일이 받아져요.
2. **GitHub 시크릿에 넣기**
   저장소 → Settings → Secrets and variables → Actions → **New repository secret**
   - Name: `FIREBASE_SERVICE_ACCOUNT`
   - Secret: 받은 JSON 파일 내용을 통째로 붙여넣기
   - 붙여넣은 뒤 JSON 파일은 지워도 돼요. **절대 저장소에 올리지 마세요.**
3. **초기 설정 실행**
   Actions 탭 → "Firebase 초기 설정" → Run workflow
   (Firestore 생성, 보안 규칙 적용, 익명 로그인 켜기를 자동으로 해요)
4. 폰 크롬에서 사이트를 열고 **알림 켜기** → 메뉴에서 **홈 화면에 추가**

## 사용법
1. 출발·도착·날짜·시간대·좌석 수를 고르고 **알림 등록**
2. 몇 분 뒤 첫 확인이 돌면 그 시간대 버스 목록이 뜸 → **알림 받을 버스만 눌러서 고르고 "완료"**
   - 고른 버스만 보이고 나머지는 숨겨져요. "다시 고르기"로 언제든 바꿀 수 있어요
   - 안 고르면 시간대 전체 버스를 봐요
3. 고른 버스에 자리가 새로 나면 푸시 알림 → 눌러서 바로 예매

처음 확인 때 이미 자리가 있는 버스가 있으면 바로 한 번 알려줘요(푸시가 잘 오는지 확인용).

## 파일
| 경로 | 역할 |
|---|---|
| `web/` | 사이트 (노선 선택, 알림 등록·관리) |
| `web/data/terminals.json` | 전국 시외버스 터미널·노선 목록 (매주 자동 갱신) |
| `checker/txbus.js` | 티머니 시외버스 터미널·잔여석 조회 |
| `checker/check.js` | 등록된 알림 확인 + 푸시 발송 |
| `checker/setup.js` | Firebase 초기 설정 |
| `firestore.rules` | 본인 알림만 보고 고칠 수 있게 하는 보안 규칙 |

## 참고
- 공개 저장소에서 60일 동안 커밋이 없으면 GitHub가 예약 실행을 꺼요. 매주 도는 "터미널 목록 갱신"이 50일마다 자동 커밋을 남겨서 꺼지지 않게 해 둬요.
- 확인 간격은 `.github/workflows/check.yml`의 cron에서 바꿀 수 있어요. 사이트에 부담 주지 않게 5분보다 짧게 하지 마세요.
