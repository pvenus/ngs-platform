# 제작 탭 저장 경로

| 메뉴 | 프로젝트 루트 | 항목 구조 |
|---|---|---|
| 타이틀 제작 | `titles/` | `<타이틀 ID>/metadata.json`, 리비전과 게시 목록 |
| 조립 플레이 | `assemblies/` | `<조립 ID>/metadata.json`, `<조립 ID>/data/<리비전>/scene-states.json`, `<조립 ID>/data/<리비전>/references.json`, `<조립 ID>/data/<리비전>/dialogue-bindings.json`, `<조립 ID>/data/<리비전>/actor-bindings.json`, `<조립 ID>/data/<리비전>/map-bindings.json` |
| Actor 제작 | `actors/` | `<Actor ID>/metadata.json` |
| 맵 제작 | `maps/` | `<맵 ID>/<리비전>.json`; 시작점·포털·충돌 등 하위 파일은 `<맵 ID>/map-start/` |

기존 5개 배경이 연결된 시작 맵 편집 작업공간은 게시 맵과 별도의
`maps/start-map-workspace/map-start/`에 저장한다. 기존 시작점, 포털, 표시 설정,
고정된 이미지를 유지하며 기존 굿·공간 퍼즐 데이터는 옮기지 않는다.

퍼즐 제작과 스토리 조립은 독립 메뉴와 작성 요청에서 제외한다. 기존 게시
데이터, 다른 탭에서의 읽기 및 조립 플레이는 남긴다.

새 제작 폴더는 PDS에서 독립 항목 단위로 동기화한다. 공유 읽기 권한은
기존대로 타이틀=UI, 조립 플레이=Assembly, 맵·Actor=Cinematics를 사용한다.
이 경로 전환은 문서 전용 신규 동기화 범위를 바꾸지 않는다.


### 조립 플레이: 씬 상태 편집

새 그래프 편집기는 이전 퍼즐 조립본을 가져오거나 삭제하지 않는다. 상태 카드 추가·배치, 시작 상태, 출발 → 도착 화살표와 외부 참조만 작성한다. 개별 씬·프랍·시네마틱·맵·워프 데이터는 복제하지 않고 종류와 ID를 보관한다. 참조 누락은 경고이고 저장 조건이 아니다. 그래프 내부 화살표는 존재하는 상태만 가리킬 수 있다.

Local·Space·Viewer는 같은 편집기, `GET /api/assembly-workspace?view=scene-graph&projectId=binari`, 기존 권한 검사를 통한 `file.update`를 쓴다. 저장 타입은 `target.kind: scene-graph`이다. Filex가 생성 요청 ID에 기반한 조립 ID를 발급한다. 수정은 현재 리비전·직전 게시 요청 ID 일치가 필요하다. 새 리비전의 두 JSON을 쓴 뒤 `metadata.json`을 원자 교체하고 메타에 두 파일의 해시를 보관한다. 읽기는 메타가 가리키는 리비전 파일만 검증한다. NGS는 저장 요청 접수와 게시 완료를 구분한다.
