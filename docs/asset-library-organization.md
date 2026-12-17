# 영상·이미지·오디오 라이브러리 정리

2026-12-16 구현. `/asset/videos`, `/asset/images`, `/asset/audio`에서 같은 관리 도구를 사용한다.

## 사용 흐름

- **대표 결과**: 대표로 선택했거나 용도를 `결과물`로 지정한 자산. 최초에는 기존 `FinalVideo`도 포함한다.
- **전체**: 보관하지 않은 모든 자산. 검색과 필터는 서버에서 전체 목록에 적용한다.
- **정리할 항목**: 아직 검토하지 않은 자산. 대표 선택·수동 분류·명시적인 검토 완료로 정리할 수 있다.
- **보관함**: 목록에서 보관한 자산. 복원할 수 있고 파일·생성 이력은 삭제하지 않는다.

카드의 별은 대표 선택이다. `정리` 패널에서 표시 이름, 용도, 범위, 태그, 모음을 변경하고
직접 연결된 원본·소재와 파생 결과를 탐색한다. 여러 카드를 선택해 분류, 검토 완료, 보관,
태그 추가, 모음 추가·제거를 적용할 수 있다. 일괄 보관에는 되돌리기가 있다.

## 서로 다른 분류 축

- 용도: 원본·소재 / 중간 결과 / 결과물 / 미분류
- 범위: 전체본 / 구간 클립 / 추출 프레임 / 미분류. 이미지에서는 전체·부분 이미지로 표시한다.
- 대표 선택: 용도·범위와 독립적인 사용자의 선택이다. 짧은 구간도 대표 결과로 선택할 수 있다.

자동 분류는 원본 업로드 출처, 기록된 구간 시작 시각, output role, 프레임 캡처 기록,
기존 FinalVideo 타입만 사용한다. 길이나 파일명으로 완성본을 추측하지 않는다.
사용자 지정이 우선하며 `자동`으로 되돌릴 수 있다. 미분류 자산도 전체·정리할 항목에서 찾을 수 있다.
Workflow의 모든 말단이나 생성 결과를 자동으로 완성본으로 지정하지 않는다.

## 묶음과 관계

사용자가 선택한 **같은 매체의 수정 버전 또는 생성 후보**를 묶는다. 원본·추출 구간 관계는
기존 ArtifactEdge를 통해 별도로 표시하며, 공통 음악이나 이미지를 사용한다는 이유로 묶지 않는다.
동일 묶음에서 대표를 선택하면 이전 대표 선택은 해제된다. 기존 묶음의 자산을 다른 묶음으로
옮기려면 먼저 꺼내야 한다.

묶어 보기는 SQL window ranking으로 필터 적용 후, 페이지 분할 전에 처리한다.
검색어에 맞는 숨겨진 구성원도 검색 결과의 대표 카드로 표시된다. 카드의 묶음 개수는
보관된 항목을 포함한 전체 구성원 수이며, 펼친 목록에서는 전체/보관함을 전환할 수 있다.
접힌 묶음의 체크박스는 보이는 자산 하나만 선택한다. 묶음 전체에 일괄 작업하려면 펼쳐서 선택한다.

## 모음과 저장된 필터

수동 모음은 여러 매체를 함께 담으며 한 자산이 여러 모음에 속할 수 있다.
저장된 필터는 검색어·보기·용도·범위·태그·정렬·묶어 보기 조건을 저장한다.
매체 타입은 고정하지 않아 영상·이미지·오디오 화면에서 같은 필터를 사용할 수 있다.
저장된 필터는 현재 데이터에 다시 적용하므로 새 자산도 자동으로 포함된다.
모음·묶음 안에서 중첩 필터를 저장하는 기능은 제공하지 않는다.

## 데이터와 호환성

Alembic `0018`에서 다음 테이블을 추가한다.

- `asset_library`: 표시 이름, 분류 override, 대표·검토·보관 상태, 묶음 참조
- `asset_library_stacks`: 묶음 이름과 버전/후보 구분
- `asset_library_tags`: 검색 가능한 태그
- `asset_library_collections`, `asset_library_collection_members`: 저장된 필터와 수동 모음

모든 변경은 이 mutable 관리 레코드에만 쓴다. Artifact 바이트·hash·metadata,
ArtifactEdge, Node Definition, WorkflowVersion, Run Snapshot은 변경하지 않는다.
라이브러리 대표 선택은 제작 과정의 SelectionArtifact나 Workflow output을 대체하지 않는다.
기존 `/artifacts`, `/artifacts/page`, 다운로드와 생성 API는 그대로 유지한다.

새 API는 `/asset-library/page`, `/asset-library/items`, `/asset-library/items/{id}`,
`/asset-library/stacks`, `/asset-library/collections`다. 오류가 있는 일괄 변경은 전체 rollback한다.
범위 조회는 SQL 검색·페이지 분할을 사용하며 클라이언트로 전체 자산을 내려보내지 않는다.

## 검증

`apps/api/tests/test_asset_library.py`는 자동/수동 분류, 독립적인 대표 선택,
Artifact·lineage 보존, 보관·복원, 페이지 경계를 넘는 묶음, 숨은 구성원 검색,
다중 매체 모음, 실시간 저장 필터, 일괄 변경의 원자성과 입력 검증을 확인한다.
기존 pagination·routing·migration·character library·download 테스트도 함께 실행한다.
웹에서는 타입 검사, 변경 파일 ESLint, UI architecture 검사, production build를 수행한다.

로컬 반영 시 관련 API 테스트 42개와 PostgreSQL의 묶음·태그·모음·대표·보관 transaction 검증을
통과했다. PostgreSQL 검증 데이터는 전부 rollback했다. 세 라이브러리의 HTTP 200, 새 UI markup과
CSS 제공도 확인했다. 브라우저 제어 연결이 불가능해 실제 시각·클릭 검증은 수행하지 못했다.
빌드는 성공했으며, 기존 Tailwind 자동 탐색에서 발생하는 생성 CSS 경고 4개는 남아 있다.

현재 로컬 Docker 웹은 `output/asset-library-20261216/final` 빌드를 사용한다.
적용 전 `compose.override.yaml`은 `output/asset-library-20261216/compose.override.before.yaml`에 보관했다.
동시에 진행 중인 아바타 소스 변경을 배포하지 않도록, 해당 화면은 기존 실행 중인 빌드의 소스를 유지했다.

## 참고

- [Frame.io Versioning](https://help.frame.io/en/articles/9101068-versioning-in-frame-io): 수정본 묶음
- [Lightroom Stacks](https://helpx.adobe.com/lightroom-classic/desktop/organize-photos-in-lightroom-classic/grouping-photos-stacks.html): 대표 이미지와 펼침
- [Premiere Subclips](https://helpx.adobe.com/premiere/desktop/edit-projects/intro-to-editing/create-a-subclip-from-the-project-panel.html): 원본과 구간 구별
- [Eagle Smart folders](https://en.eagle.cool/support/article/smart-folders): 조건 기반 모음
