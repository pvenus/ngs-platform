# Binari Viewer 3D Preview

이 패키지는 Unity 프로젝트 전체를 복제하지 않고, 테스트 씬과 런타임 코드만 설치합니다. Unity 6000.3.10f1에서 확인 대상으로 삼으며 Git과 Node.js 24가 필요합니다.

1. Unity Package Manager → **Install package from git URL**에서 아래 주소를 입력합니다.
   `https://github.com/pvenus/ngs-platform.git?path=/unity/com.vinus.binari.viewer-preview#unity-viewer-preview`
2. 패키지의 **Samples**에서 **3D Map Preview**를 Import합니다.
3. 같은 PC에서 NGS Viewer를 실행해 Space의 비나리 맵과 배경을 동기화합니다.
4. 가져온 `BinariPublishedMap3D.unity`를 열고 Play합니다. WASD/방향키 이동, Shift 달리기, F 포털 이동입니다.

편집 상태에서는 충돌체가 보이지 않고, Play에서 생성됩니다. 데이터는 Viewer(127.0.0.1:5281)의 게시본을 읽기만 하며 패키지에 배경이나 캐릭터 원본은 들어 있지 않습니다. 캐릭터 프레임이 없으면 민트색 이동 마커를 표시합니다. 인증 정보나 운영 경로는 필요하지 않습니다. 이동 테스트용 에디터 샘플이며 독립 실행 빌드 배포용 패키지는 아닙니다.
