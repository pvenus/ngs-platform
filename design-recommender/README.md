# PRS · 개인 추천 서비스

NGS·제작 워커와 독립적으로 동작하는 사용자 PC의 개인 서비스입니다. NGS는 현재 팝업에서 읽은 입력 정의를 보내고, 표시용 추천 정보와 편집 가능한 값만 받습니다. 정식 요청 변환·검증·접수는 NGS가 기존 계약을 사용해 수행합니다. 서비스는 NGS의 게시·생성 API를 호출하지 않습니다.

## 설치와 연결

1. Node.js 24 이상과 팀에서 승인한 Codex CLI를 설치합니다.
2. 본인의 OS 계정에서 Codex CLI의 공식 ChatGPT 로그인(`codex login`)을 완료합니다. 앱이 이미 로그인한 동일 CLI 환경이면 기존 인증을 이용할 수 있습니다. API 키 방식은 초기 버전 연결 정책에서 제외됩니다.
3. 저장소 루트에서 `node design-recommender/server.mjs`를 실행합니다.
4. <http://127.0.0.1:5292/>의 **연결 다시 확인**을 눌러 개인 취향과 기록을 관리합니다. 서비스나 로그인 연결이 없을 때 NGS 추천 버튼은 비활성화됩니다. Codex 인증 정보는 서비스에 입력하거나 복사하지 않습니다.

Windows는 PowerShell에서 `node .\design-recommender\server.mjs`로 실행합니다. `DESIGN_CODEX_BIN`으로 설치된 CLI 실행 경로를 지정할 수 있습니다. 데이터는 기본적으로 사용자 홈의 `.ngs-design-recommender`에 보관하며, `DESIGN_DATA_DIR`로 장소를 지정할 수 있습니다. NGS 로컬 연동은 기본 포트 5292를 사용합니다.

## Windows 팀원 설치

1. **Windows 10/11 일반 사용자 PowerShell**, Node.js 24+, Git, 네이티브 Codex CLI를 준비합니다. WSL이나 관리자 권한은 필요하지 않습니다. [NGS Viewer 설치 안내](../ngs-viewer/README.md)로 Viewer를 설치하고 본인 팀 계정으로 비나리 Space를 연결합니다.
2. Viewer와 PRS는 각각 연결합니다. PRS는 해당 Windows 사용자로 로그인한 Codex CLI를 사용합니다. 터미널에서 본인의 계정으로 `codex login` 후 `codex login status`로 로그인 상태를 확인합니다. 키나 쿠키를 복사할 필요는 없습니다. 실행 파일이 PATH에 없다면 PowerShell에서 `$env:DESIGN_CODEX_BIN = 'C:\path\to\codex.exe'`처럼 실제 네이티브 실행 파일을 지정합니다.
3. 검증된 Viewer 브랜치를 받은 저장소 루트에서 아래처럼 PRS를 시작합니다. 이미 Viewer용으로 클론했다면 다시 클론하지 않아도 됩니다. 서비스는 이 PowerShell을 열어 두는 동안 동작합니다.

   ```powershell
   git clone --branch team-viewer-stable --single-branch https://github.com/pvenus/ngs-platform.git
   cd ngs-platform
   node .\design-recommender\server.mjs
   ```

4. [PRS 관리 화면](http://127.0.0.1:5292/)에서 연결 상태를 확인합니다. [NGS Viewer](http://127.0.0.1:5281/)의 비나리 → NPC 설계에서 **✦ 디자인 추천**이 활성화되는지 확인하세요. Space 웹의 **Viewer에서 PRS 열기**도 기본 포트 5281로 이동합니다. Viewer 포트를 바꾼 팀원은 직접 해당 Viewer 주소를 열면 됩니다.
5. **업데이트:** 작업이 끝난 뒤 PRS 터미널에서 Ctrl+C를 누르고 `git pull --ff-only origin team-viewer-stable` 후 같은 실행 명령을 다시 사용합니다. Viewer 런타임도 업데이트하려면 Viewer의 `update-windows.ps1`을 별도로 실행하세요. PRS 데이터는 기본적으로 `$HOME\.ngs-design-recommender`에 있어 코드 업데이트와 별개입니다. 기존에 `DESIGN_DATA_DIR`을 지정했다면 같은 값을 유지하세요.

추천 버튼이 비활성화되어 있으면 먼저 Viewer의 Space 연결 및 로컬 사본, 그다음 PRS 5292 실행과 `codex login status`를 확인합니다. PRS 5292를 인터넷이나 LAN에 개방하지 않습니다.

## 개인 데이터와 추천

- 추천 배치당 Codex를 두 단계로 실행합니다. 첫 호출은 요청 조건과 취향 이력을 읽어 요청 수만큼의 서로 다른 태그 조합과 추천 태그 순위를 확정합니다. 다음 호출들은 각 조합·원래 요청·선택한 레퍼런스로 시안 하나씩 작성하며, 전체 취향 이력은 다시 보내지 않습니다. 30안이면 총 31회이며 시안 호출은 동시에 최대 4개입니다. 검증된 전체 응답만 1회 이력으로 저장합니다.

- 추천안은 디자인 목적별로 묶고 역할과 분위기를 담은 짧은 한 문장 제목, 중요한 디자인 요소부터 나열한 키워드 요약(NPC는 성별 표현 포함), 표시 태그(안당 최대 5개)를 제공합니다. 추천 태그 순위(최대 5개)는 별도로 받고 기타 태그와 분리하여 표시합니다. 두 줄의 태그는 함께 필터링할 수 있고, 표의 전체 선택은 현재 표시 중인 미접수 행에 적용됩니다. 전체 요청은 필터와 관계없이 모든 미접수 안을 대상으로 합니다.

- 추천 전에 입력 내용과 선택한 레퍼런스 이미지는 로그인한 Codex로 전달됩니다. 이미지/프롬프트 전문은 로컬 이력에 보관하지 않습니다. 개인 기록·인증 데이터·브라우저 세션은 NGS 백엔드/Space에 동기화하지 않습니다.
- 기준 태그, 표시 후보의 맥락/변경 태그, 실제 노출 후보 ID, 개별 선택, 부모 추천 연결을 Markdown에 기록합니다. 별도 평가 입력은 없습니다. 전체 일괄 제출은 비교 선택으로 기록하지 않습니다. 미노출/공통 조건은 취향 증거로 간주하지 않습니다.
- 연쇄 추천에서 이미 유지된 변경점은 그 자체로 추가 점수를 받지 않습니다. 선호는 오래될수록 약해지지만 미노출은 기피를 뜻하지 않습니다. 직접 쓴 취향은 별도 보존됩니다.
- 하루 최대 한 번 추천 또는 관리 화면 접근 시 압축을 검사합니다. 원본 비교는 전체 최소 96회 및 요청 유형별 최소 6회를 우선 보존합니다. 최소치를 넘고 30일이 지난 기록은 점수/비교 수 기반 요약으로 압축합니다. 압축 요약은 최대 600개 맥락 조합, 태그 목록은 최대 1,000개입니다. 모델에는 이번 맥락과 맞는 최대 6개 요약만 보냅니다.
- 개발용 HTTP API: NGS 서버의 같은 출처 릴레이를 거치는 `GET /api/status`, `POST /api/recommend`, `POST /api/selection`. 서비스 관리 화면은 별도 루트(`/`)입니다. 네트워크 공개는 지원하지 않습니다.
- 테스트: `node --test design-recommender/service.test.mjs`
