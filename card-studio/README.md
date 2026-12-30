# NGS 카드 제작사 프로젝트 (가칭)

새 프로젝트 ID: `card-company`. 비나리의 운영 데이터, 요청 규칙, 화면, 8-way·애니메이션 파이프라인은 변경하지 않는다. 기존 공통 Native ImageGen 연결만 재사용한다. 동일한 NGS 홈 프로젝트 선택 및 기존 프로젝트 워크스페이스에 카드 프로필을 추가한다. 별도 웹앱 또는 포트는 없다. 기존 NGS 인증과 요청 CSRF 경계를 그대로 사용한다. 이 후보는 아직 운영 배포되지 않았다.

| 카테고리 | Root | 항목 상세 |
|---|---|---|
| 마스터 컨셉 | `master-concepts/` | `<concept-id>/concept.md`, `metadata.json` |
| UI | `ui-assets/` | `<frame-id>/source.png`, `metadata.json` |
| 캐릭터 | `characters/` | `<character-id>/source.png`, `metadata.json` |

- 카드 제작 전용 콘셉트(세계관/화풍/캐릭터 가이드) 문서 편집. 독립 UUID·revision·SHA256 보존. 배치 요청은 해당 리비전을 고정한다.
- 캐릭터 또는 카드 프레임 1~100개 요청: 개별 후보 ID/큐 작업 발행, 실행 성공 전 완료 표시하지 않는다. 각 후보는 독립 이미지. 재시도는 같은 작업/자산 ID를 보존한다.
- 캐릭터 이미지: 2:3 정적 원본, 테두리·텍스트·애니메이션·8방향 제외. UI 프레임: 독립 RGBA PNG, 중앙 실제 투명 픽셀 검사. 프레임과 캐릭터를 화면에서 조합한다.
- 외부 PNG 등록 무료·무제한(실제 생산량/경제는 게임에 구현할 별도 도메인). 등록의 원본과 게임에서 덱 생산·재고·판매 데이터를 혼합하지 않는다.
- 요청 선택은 `card-project` 지식 레지스트리의 두 operation과 실제 worker ID를 사용한다. 미지원 operation은 실패. 마스터 컨셉 핀·요청 원본·후보 번호·이미지 해시·개별 진행 상태 보존. Native ImageGen 호스트 설정은 기존 승인된 설정에서 직접 읽되 저장하거나 변경하지 않는다.
- 기존 Local NGS는 비공개 카드 프로젝트 설정 파일을 읽고 검증된 서비스 소스 스냅샷과 이미지 워커 배포본을 동일 프로세스에 연결한다. 비나리 런타임 설정은 그대로 둔다. 기존 NGS 프로젝트 홈에 `card-company`가 표시되며 `/?projectId=card-company`로 전환된다. 별도 서비스 리스너는 삭제했다. 인증/CSRF/프로젝트 사용 권한과 같이 게이트하고, 카드 프로필을 열 때만 3개 메뉴를 표시한다.
- 검증: `node --test ngs-services/card-studio/test.mjs`. 별도 샘플 PNG fixture는 자체 테스트 전용이며 제작 자산에 게시하지 않는다.
- 운영 배포 전 남은 검증: 실제 ImageGen 1개씩 성공/프레임 투명 검증, 운영 NGS 배포·PDS/Filex/Space/Viewer 개별 게시 계약 연결, Laya 공용 지식 카탈로그 등록·실제 선택 검증. 현재 공통 Local NGS 홈/프로젝트 라우팅, local registry와 native bridge는 구현·격리 테스트 통과했으며 production 배포나 GitHub push는 하지 않았다.
