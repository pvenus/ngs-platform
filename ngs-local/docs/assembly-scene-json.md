# 조립 플레이 씬 상태 JSON

| 카테고리 이름 | root 폴더 | 세부 구조 |
| --- | --- | --- |
| 조립 플레이 | `assemblies/` | `<조립 ID>/metadata.json`, `<조립 ID>/data/<revision>/{scene-states.json,references.json,dialogue-bindings.json,actor-bindings.json,map-bindings.json}` |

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

## 액터 프레임, 감정 포트레이트, 대사 구간

씬 상태의 대사 선택은 한 문서 안에서 시작·끝 줄을 고른다. 그 사이의 정확한 줄 참조를 원문 순서대로 저장한다.
대사 프레임에는 연결된 묶음만 그리며, 묶음 내부 화살표가 줄 순서다. 원본 전체를 따로 그리는 열과 순서 바꾸기 버튼은 없다.
화자별 액터는 연결된 스토리의 캐릭터 문서로만 매핑한다. `actor-bindings.json`은 `actorBindings` 배열에
`speaker`, `characterId`, `portraits`를 저장한다. 감정별 `portraits`에는 감정명, 캐릭터 문서의 참조 NPC ID,
선택한 이미지 위치 식별자, 원본 SHA-256이 들어간다. 외부 이미지 URL이나 MD 원문을 복제하지 않는다. Unity 재생은 이 단계에서 변경하지 않는다.

## 스토리 배경 → 상세 레이어 배치 → 맵 프레임

`map-bindings.json`의 각 항목은 상태 ID, 스토리에 연결된 원본 배경 ID, 상세 레이어 번들 ID,
배치 리비전·정식 요청 ID 및 배치가 가리키는 원본 SHA-256을 저장한다. 상태마다 맵 배치 하나를 지정한다.
선택 목록에는 스토리의 배경 참조에서 정확한 원본 핀으로 이어지고, 실제로 저장·검증된 상세 배치만 나온다.
씬 캔버스에서는 동일한 배치 버전을 맵 프레임 카드 하나로 표시하고 해당 상태에서 연결선을 그린다.
기존에 쓰인 범용 맵 참조는 보존하며, 새 배치를 자동으로 선택하거나 원본 배경·배치 파일을 수정하지 않는다.
