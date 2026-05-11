# Privacy

MotionCue Desktop is designed to run locally.

- The phone sensor page streams motion data only to the desktop app on the same local network.
- The app does not send telemetry, analytics, sensor data, or personal data to an external server.
- The local HTTPS certificate/profile is generated on your machine and stored in the app's local user-data directory.
- App settings are stored locally through Electron's user-data storage.
- Built installers and source archives should not include `.omx`, `node_modules`, `dist`, Finder aliases, or local build logs.

Motion data can still reveal movement patterns while the sensor page is open. Use it only in environments where you are comfortable streaming that data between your own phone and laptop.

## 한국어

MotionCue Desktop은 로컬 실행을 기준으로 만들었습니다.

- 휴대폰 센서 페이지는 같은 로컬 네트워크의 데스크톱 앱으로만 모션 데이터를 보냅니다.
- 텔레메트리, 분석 데이터, 센서 데이터, 개인정보를 외부 서버로 전송하지 않습니다.
- 로컬 HTTPS 인증서/프로필은 사용자의 기기에서 생성되며 앱의 로컬 user-data 폴더에 저장됩니다.
- 앱 설정도 Electron의 로컬 user-data 저장소에 저장됩니다.
- 공개 저장소나 배포 아카이브에는 `.omx`, `node_modules`, `dist`, Finder alias, 로컬 빌드 로그를 포함하지 않는 것을 권장합니다.

센서 페이지가 열려 있는 동안의 모션 데이터는 이동 패턴을 드러낼 수 있습니다. 본인의 휴대폰과 노트북 사이에서 해당 데이터를 주고받아도 괜찮은 환경에서만 사용하세요.
