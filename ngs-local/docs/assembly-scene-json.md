# 조립 플레이 씬 상태 JSON

| 카테고리 이름 | root 폴더 | 세부 구조 |
| --- | --- | --- |
| 조립 플레이 | `assemblies/` | `<조립 ID>/metadata.json`, `<조립 ID>/data/<revision>/{scene-states.json,references.json,dialogue-bindings.json}` |

새 저장 요청은 `initialMainStateId`, `mainStates`, `mainTransitions`를 사용한다.
각 메인 상태는 `id`, `title`, `x`, `y`, `entryStateId`, `exitStateId`, `subStates`, `subTransitions`를 갖는다.
서브 상태는 메인 프레임을 기준으로 한 상대 좌표와 고유 ID를 가진다. 경계 상태를 아직 정하지 않은 초안은 해당 ID에 null을 사용한다.
메인 전이는 항상 메인 상태끼리, 서브 전이는 해당 메인 안에서만 연결한다. 화면의 이동·편집을 위한 캔버스 좌표와 상태 연결은 보존된다.

`references.json`은 개별 상태 ID로 원본 자산을 참조한다. 저장 경로, 메타데이터의 리비전·해시 검증, 외부 참조 형식은 변경하지 않는다.
게시된 평면 JSON은 계속 조회할 수 있으나 새 쓰기와 재접수는 중첩 계약만 받는다. 기존 항목을 새 포맷으로 저장할 때는 동일 ID와 기존 리비전 조건을 사용한다.

## 씬에서 대사를 줄 단위로 연결

`dialogue-bindings.json`은 씬의 연결 스토리 `storyId`와 상태별 대사 묶음·재생 순서를 보관한다.
새 씬을 만들거나 저장하려면 연결 스토리를 먼저 선택한다. 대사 목록은 해당 스토리 아래 게시본만 읽으며 다른 스토리의 원문은 조회하지 않는다. 한 상태에는 순서가 있는 묶음 한 개를 연결한다.
묶음의 `id`는 `dialogue-<stateId>`여서 화면의 연결 지점과 완료 신호의 식별자로 쓸 수 있다.
`trigger`는 `onEnter`, `presentation`은 `portrait` 또는 `billboard`다.
각 줄 참조는 `dialogueId`, `revision`, `officialRequestId`, `lineId`를 사용한다.
Markdown 대사는 해당 게시본 안의 줄 순서(`line-N`), 구조형 원본은 비트 ID(`beat-ID`)를 식별자로 사용한다.
원본이 바뀌면 다른 문장을 같은 줄로 간주하지 않고 원본 버전을 확인하라는 표시를 남긴다.
대사 원문은 복제·수정하지 않는다. 씬 전이와 대사 묶음 연결은 서로 다른 화살표이며, 재생 완료 후 전이와 Unity 실행 연결은 후속 런타임의 책임이다.
