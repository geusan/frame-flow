# 호국소녀

채널 표시명과 핸들 `@호국소녀`를 실시간으로 대조한다. 로컬 분류 접두어는 `호국소녀`다. ‘①’과 ‘②’는 제작 단계다. ‘1편’, ‘2편’처럼 적힌 회차와 구분한다.

## 기존 영상

- `find`에서 해당 회차와 주제가 맞는 ‘완성본 … · 호국소녀’ 캔버스를 먼저 찾는다. 대본 캔버스는 해설 음성용이다.
- ‘호국소녀 ② · 뉴스 쇼츠 1.4배속’의 기본 출력은 `short.video`다. `check`에서 `node=short`, `port=video`, `speed=1.4`, `has_audio=true`를 대조한다. `master`는 1배속 검수본, `layers`는 중간 합성본이다. 파일명이 비슷하거나 파일 유형이 모두 Video일 수 있다.
- 새 버전의 출력 계약이나 배속이 달라졌다면 차이를 확인한다. 화면의 위아래 문구와 출처, 두 줄 자막의 겹침, 현장음·해설의 동기화와 마지막 문장 잘림을 검수한다. 화면 제목은 실행 기록의 `headline`과 `emphasis` 설정에서도 확인할 수 있다.
- 제목에는 인물·쟁점과 영상에서 확인되는 질문 또는 답변을 담는다. 발언자와 보도·논평을 구분한다. 자막이나 소스에서 확인한 출처를 사용하고 후원 정보를 임의로 복제하지 않는다.

## 새 회차 제작

1. `find`로 워크플로우의 현재 버전과 초안을 확인한다. ‘호국소녀 ① · 편집본 해설 낭독’은 `script`에 검토한 원고를 받아 `narration` 1배속 음성을 만든다. 해설이 이미 들어간 완성 믹스가 있으면 생략한다.
2. ‘호국소녀 ② · 뉴스 쇼츠 1.4배속’에는 `picture`(1080×1920, 자막과 오른쪽 출처가 있는 바탕 영상), `mix`(1배속 해설과 현장음 합본), `headline`(제목 첫 줄), `emphasis`(강조할 둘째 줄)가 필요하다. ①의 음성만으로는 현장음 합본이 완성되지 않는다. 회차별 원본과 합본을 먼저 찾고, 부족하면 요청 범위에서 제작하거나 누락된 입력을 명시한다. 과거 회차의 기본 파일이 남아 있는지 확인한다. 제목·하단 프레임이 구워진 영상을 다시 합성하지 않는다.
3. 게시된 워크플로우는 실행할 버전의 입력 스키마를 확인한다. Frameflow 실행 화면 또는 로컬 API `POST /workflows/{id}/runs`에 `version`(버전 번호)과 `inputs`를 전달한다. 버전이 없으면 아래 초안 경로를 사용한다. 유료 생성은 사용자가 요청한 제작 범위에서만 수행한다.
4. 초안은 `GET /canvases/{draft_canvas_id}`로 읽고 원본을 보존한다. 회차별 복사본에 `draft_contract.bindings`에 선언된 입력만 반영한다. 현재 템플릿은 `script → /config/text`, `picture·mix → /config/artifact_id`, `headline·emphasis → /config/content`다. 배치와 고정 자산을 유지한다. 필요하면 저장소의 `docs/template-regions.md`를 참고한다.
5. 복사한 `document`에서 이전 실행 ID와 생성 결과를 제외한다. 소스 입력은 유지한다. `asset.select`는 실행 없이 읽히므로 새 입력을 캔버스에서 선택하거나, 새 초안의 `runtime.nodes[입력 노드 ID].outputArtifactIds`를 선택한 파일 ID 한 개로 맞추고 예전 미리보기를 지운다. `POST /canvases`에 새 `name`, `document`, `draft_contract`를 보낸다. 저장 응답에서 `picture`, `mix`, `portrait`, `footer` 각각의 `data.config.artifact_id`가 `data.outputArtifactIds`의 유일한 ID와 일치하는지 확인한다. `POST /canvas-runs`에 새 `canvas_id`, 저장된 `canvas_revision`, `name`을 보내 전체를 실행한다.
6. `GET /canvas-runs/{id}`에서 상태를 확인한다. ②가 성공하면 `check --run`으로 선별하고 검수한다. 새로 실행한 파일은 기존 파일과 별도로 분류한다. 사용자 요청이 ‘업로드 대기’까지라면 여기서 대기 분류와 문안 작성으로 마친다.
