# 노드별 우측 패널 점검표

[진단·개편 논의안으로 돌아가기](../canvas-inspector-audit.md) · [구버전](#기존-초안의-추가-32개-계약) · [화면 기록](#화면-기록) · [검증 방법](#검증-방법)

2026-12-15 개편 전 기록. 라이브러리에서 추가 가능한 **64종**을 사용자 작업별로 묶었다. 오른쪽 열에는 당시 제안을 남겼다. [개편 후 화면과 검증 결과](implementation.md)에서 실제 반영 내용을 확인할 수 있다.

- **경로**에서 일반은 스키마 기반 편집기, 전용은 명시적 Custom, 호환은 버전별 Legacy 편집기, 대체는 읽기 전용 설정 요약 경로다. `execution.kind=provider`인 최신 18종에는 모델 선택기가 붙는다.
- **설정 / 노출**은 최상위 Config 속성 수와 그중 Workflow 입력으로 노출 가능한 수다. 카드 편집, 고정값과 미지원 항목도 포함하므로 화면의 편집 칸 수와 다르다.
- **본문 높이**는 1,440 × 900 Workflow Draft에서 기본 상태의 스크롤 콘텐츠 전체 높이(px)다. 실제 보이는 높이는 실행 노드 544 px, 소스 589 px다. **↔**는 이때 가로 스크롤 범위도 생긴 경우다.
- 설정 열은 공통 이름·설명·연결·실행 영역을 제외한 요약이다. 모든 행의 공통 구조와 표기 기준은 [본문](../canvas-inspector-audit.md)에 있다.

## 소스와 프롬프트

| 라이브러리 이름과 계약 | 경로 | 설정 / 노출 | 본문 높이 | 현재 설정 | 우선 보완할 내용 |
| --- | --- | ---: | ---: | --- | --- |
| Prompt<br>`prompt.input@1` | 대체 | 1 / 1 | 894 | 카드에서 본문·이미지 토큰 편집, 패널은 JSON | 본문 요약·카드 편집 이동. 빈 입력에 Blocked가 뜨는 이유를 표시하고 입력 노출 기본값 동기화 |
| Assets<br>`asset.select@2` | 일반 | 2 / 2 | 905 | ID와 타입을 직접 입력, 카드에 별도 선택기 | 선택기와 동일한 파일명·미리보기·교체 동작으로 통일. 타입은 선택 결과로 확인 |
| Character<br>`character.select@1` | 대체 | 1 / 1 | 824 | 카드에서 캐릭터 선택, 패널은 ID가 든 JSON | 이름·대표 이미지·선택 변경. Workflow 기본값이 선택과 일치하는지 검사 |
| Combine prompts<br>`prompt.combine@1` | 일반 | 1 / 0 | 936 | 구분자 한 줄과 같은 이름의 Prompt 두 행 | 고정·가변 순서와 개별 준비 상태. 줄바꿈 수와 합친 예시 표시 |
| Prompt section<br>`prompt.extract_section@1` | 일반 | 1 / 1 | 1,008 ↔ | 섹션 제목 | 본문에서 찾을 제목과 일치 여부. 결과가 없으면 검사한 제목 안내 |
| Reference segment to motion prompt<br>`prompt.reference_motion@1` | 일반 | 4 / 4 | 1,301 ↔ | 시작·보존 길이·생성 길이·고정 조건 | 세 값에 초 표기, 원본 구간과 생성 길이 구분. 긴 조건은 여러 줄로 |
| LLM assistant<br>`llm.assistant@2` | 호환 | 2 / 1 | 931 | 연결 Prompt와 모델, Temperature 노출 버튼 | 모델별 temperature·seed 지원 여부와 현재 값. 같은 표시명은 별칭으로 구분 |
| Skill executor<br>`skill.execute@2` | 호환 | 5 / 1 | 1,134 | Prompt·프로젝트 Skill·모델 | Skill 설명과 버전 고정 상태 확인. 버전·해시 직접 입력은 제외, 지원 생성 옵션은 고급으로 |
| Local Subscription Agent<br>`agent.execute@1` | 일반 | 3 / 3 | 1,345 ↔ | 고정 지시 한 줄·시간 제한·Prompt·모델 | 구독 세션과 설정 필요 여부 우선. 지시 여러 줄, 대기 제한은 고급으로 |

## 이미지와 캐릭터

| 라이브러리 이름과 계약 | 경로 | 설정 / 노출 | 본문 높이 | 현재 설정 | 우선 보완할 내용 |
| --- | --- | ---: | ---: | --- | --- |
| Image description<br>`image.describe@1` | 일반 | 3 / 1 | 1,382 | 분석 지시·세밀도·토큰 한도 | 선택 Prompt는 생성 제약으로 설명. 이미지 미연결 때 ‘Image-only mode’ 단정 제거. 2,400 토큰 표시 |
| Image generator<br>`image.generate@1` | 호환 | 5 / 3 | 1,135 | Prompt·모델·해상도·비율·고정 출력 1 | 실제 개수 확인. [두 모델의 호출 인자 비교](../canvas-inspector-audit.md#화면에-있지만-생성-요청에는-쓰이지-않는-설정)에 따라 해상도 미적용 안내, Google seed와 OpenAI quality 구분 |
| LoRA image generator<br>`lora.image.generate@1` | 호환 | 7 / 3 | 1,428 | URL·트리거·강도·모델·화면 규격·고정 출력 1 | 연결 캐릭터의 가중치 출처와 직접 URL 중 실제 적용 경로 안내. 출력 수 정책 확인 |
| LoRA Trainer<br>`lora.train@1` | 일반 | 4 / 3 | 1,417 | 트리거·단계·학습률·시간 제한 | 1,000회, 0.00005, 30분을 구분. 학습 데이터 확인과 과금 안내 우선 |
| Studio character<br>`character.generate@2` | 일반 | 7 / 3 | 1,764 ↔ | 화면 규격·이름·뷰 수·seed·품질·단일 촬영 계획 | 기준 인물과 스타일 이미지 순서, 이름과 뷰 수 우선. studio 고정값은 요약 |
| Character 3D Input<br>`character.reference.validate@1` | 일반 | 7 / 6 | 1,576 ↔ | 최소 폭·높이·투명도·캐릭터 및 출처 정보 | 실제 해상도와 허용 기준을 나란히. 원본 Prompt와 출처는 접기 |
| Character Multiview Reference<br>`character.reference.multiview@1` | 일반 | 7 / 0 | 1,297 ↔ | 네 방향 역할·최소 뷰 수·크기 | 방향별 미리보기와 누락 표시. 최소 규격은 고급으로 |
| 3D Turnaround · 4 Views<br>`character.turnaround.generate@1` | 일반 | 2 / 1 | 1,242 ↔ | 최소 해상도·시간 제한·모델 | 입력 이미지와 네 방향 결과 확인 중심. 최소 px와 대기 제한 단위 명시 |
| Image to 3D · Tripo<br>`character.image_to_3d@3` | 일반 | 9 / 8 | 1,806 ↔ | 면 수·텍스처·PBR·UV·H3.1 옵션·seed·대기·모델 | 모델과 20,000면 우선. 텍스처 및 H3.1에 종속된 값은 조건부로 |
| 3D Asset Validation<br>`character.model.validate@1` | 일반 | 3 / 3 | 1,186 ↔ | 최대 정점 수·텍스처와 비율 검사 | 500,000개 한도와 실제 수 비교. 검증 보고서도 별도 출력으로 안내 |
| Auto Rig · Tripo<br>`character.auto_rig@2` | 일반 | 4 / 0 | 1,223 ↔ | 단일 리그·뼈 이름 규칙·사전 검사·시간 제한 | 고정 규격을 한 줄로, 검사 여부와 결과 중심. 스켈레톤 메타데이터 안내 |

## 모션과 레이아웃

| 라이브러리 이름과 계약 | 경로 | 설정 / 노출 | 본문 높이 | 현재 설정 | 우선 보완할 내용 |
| --- | --- | ---: | ---: | --- | --- |
| Full-source image motion<br>`image.motion@4` | 전용 | 16 / 15 | 2,479 | 경로·시작과 종료 확대·완료 시점·속도·장면 길이 | 시각 편집 유지, 24/30 fps 선택 보완. 정지 시점과 장면 길이 분리 |
| Media frame<br>`layout.media_frame@1` | 전용 | 8 / 8 | 1,811 | 공유 프레임 드래그·비율·맞춤·위치·크기 | 해상도와 배경색 추가. 공유 대상 수와 실제 출력 크기 안내 |
| Holistic motion extractor<br>`motion.extract@1` | 호환 | 4 / 3 | 1,057 | 샘플링·신뢰도 프리셋·표정·미리보기 | 분석 폭 추가. 프리셋 밖 신뢰도 보존. 미리보기 최대 12 fps와 추출 fps 구분 |
| Motion Control Video<br>`motion.control_video@1` | 일반 | 8 / 8 | 1,843 ↔ | 너비·fps·배경·신체 부위·선과 점 설정 | 선택 부위와 미리보기 우선. 선·점 세부 옵션 접기 |
| Motion Segment<br>`motion.segment@1` | 일반 | 3 / 3 | 1,239 | 시작·원본 길이·느리게 할 배율 | 시작·길이에 초 표기. 원본 5초 × 2 → 10초처럼 실제 선택 구간 기준 예상값 제공 |
| Motion Video Input<br>`motion.video.validate@1` | 일반 | 4 / 2 | 1,244 ↔ | 최대 길이·최소 fps와 해상도 | 원본과 통과 기준 비교. 초·fps·px 표기 |
| Humanoid Motion Extraction<br>`motion.humanoid.extract@1` | 일반 | 6 / 4 | 1,441 ↔ | 단일 제공자·추출 fps·폭·신뢰도·손·얼굴 | 고정 제공자는 요약. 모션과 메타데이터 두 결과로 구분 |
| Motion Cleanup<br>`motion.humanoid.cleanup@1` | 일반 | 6 / 6 | 1,478 ↔ | 평활화·신뢰도·누락 프레임·관절·루트·발 | 손실 프레임 처리와 보정 강도 우선. 세부 보정 묶기 |
| Motion Retarget<br>`motion.humanoid.retarget@1` | 일반 | 6 / 4 | 1,455 ↔ | 리그·본 맵 한 줄·루트·배율·fps·시간 제한 | Custom에만 매핑 도구 제공. 애니메이션 캐릭터와 Blender 파일 구분 |
| Blender Render<br>`video.blender_render@1` | 일반 | 10 / 9 | 1,768 ↔ | 해상도·직접 크기·fps·스타일·카메라·배경·샘플·품질·대기 | 해상도 프리셋 선택부터. 직접 크기는 custom에만, 샘플과 대기는 고급으로 |

## 음성, 자막과 학습 콘텐츠

| 라이브러리 이름과 계약 | 경로 | 설정 / 노출 | 본문 높이 | 현재 설정 | 우선 보완할 내용 |
| --- | --- | ---: | ---: | --- | --- |
| Voiceover<br>`tts.generate@1` | 호환 | 3 / 3 | 931 | 연결 Prompt·모델, 음성·언어·스타일은 노출 버튼 | 직접 음성·스타일 편집, 언어 적용 범위와 오디오 재생 제공 |
| Audio Extract<br>`audio.extract@1` | 일반 | 0 / 0 | 794 | 설정 없음, Video 입력 | 원본 오디오 스트림 추출 안내. 입력에 오디오가 있는지와 결과 재생 우선 |
| Audio segment<br>`audio.segment@1` | 일반 | 2 / 2 | 1,078 | 시작과 길이 | 시작·종료·길이를 함께 표시하고 범위 초과와 길이 0 방지 |
| Voice performance conversion<br>`audio.voice_convert@1` | 일반 | 5 / 1 | 1,359 ↔ | Voice ID·안정성·유사도·seed·잡음 제거 | 선택한 음성과 원본을 비교하고 ID 유효성 확인. seed는 고급으로 |
| 듣기·따라 말하기 음성<br>`audio.practice_track@1` | 일반 | 7 / 0 | 1,372 ↔ | BPM·박자·시점과 여백·게인·고정 fps | 발음·비트 구분. 0.1초, 0.25초, 1.5초 단위 보완. 음성·타이밍 둘 다 표시 |
| 학습 앱 화면<br>`image.study_screen@1` | 일반 | 4 / 2 | 1,222 ↔ | 일본어·한국어·화면 상태·렌더러 revision | 문장과 빈칸/정답 상태 우선. 고정 revision은 기술 정보로 |
| 학습 구간 길이<br>`image.practice_motion@1` | 일반 | 1 / 0 | 934 ↔ | 구간 선택 | 연결된 타이밍에서 결정되는 실제 길이와 화면 상태 확인 |
| 학습 안내 자막<br>`subtitle.practice_guide@1` | 일반 | 4 / 0 | 1,086 ↔ | 반복·듣기 문구, 크기와 색 코드 | 각 문구가 나오는 시점과 색상 견본 표시 |
| Speech subtitles<br>`subtitle.align@1` | 대체 | 2 / 1 | 937 | 설정 JSON, 음성 언어 노출 버튼 | 음성 언어·자동 감지 직접 편집. 예전 language 값과 우선순위 안내 |
| Caption document<br>`subtitle.design@1` | 전용 | 1 / 0 | 997 | 문서·폰트·시간 표시 및 승인 | 미연결 시 샘플을 저장하지 않기. 문서가 준비되면 편집·승인을 최우선으로 |
| Caption placement<br>`subtitle.layout@3` | 전용 | 5 / 5 | 1,787 | 미디어 프레임·정렬·좌표와 크기 | 미디어 프레임은 읽기 전용 기준선, 자막 영역만 편집. 누락 입력 2개 구분 |
| Caption designer<br>`timeline.compose@2` | 전용 | 5 / 4 | 1,925 | 영상 위 자막 위치·크기·문서와 승인 | 문서와 배치 도구를 구분하고 승인 고정. 단순 조회 시 자동 변경 방지 |
| Restore reference captions<br>`video.reference_captions@1` | 일반 | 12 / 0 | 1,799 ↔ | 글꼴·색상과 트랙별 보정 객체·배열 | 트랙 선택 후 텍스트·타이밍·강조 편집. 유효한 원래 타입 보존 |
| Burn captions<br>`video.caption_burn@2` | 일반 | 0 / 0 | 883 ↔ | 설정 없음, 영상과 자막 레이아웃 입력 | 배치 미리보기·오디오 유지 안내. 수정할 상위 노드로 이동 |
| Render rich captions<br>`video.render@2` | 일반 | 0 / 0 | 774 | 설정 없음, 타임라인 입력 | 렌더 대상과 고정 글꼴 준비 상태, 결과 영상 확인 |

## 영상 생성과 레퍼런스

| 라이브러리 이름과 계약 | 경로 | 설정 / 노출 | 본문 높이 | 현재 설정 | 우선 보완할 내용 |
| --- | --- | ---: | ---: | --- | --- |
| Video reference analyzer<br>`reference.decompose@2` | 일반 | 5 / 4 | 1,375 ↔ | 언어·음원 분리·장면 민감도·샘플 간격·프레임 한도 | 분석 항목·언어 우선. 추출 밀도 묶기. 결과 분석 상세로 이동 |
| Video generator<br>`video.generate@1` | 호환 | 5 / 4 | 1,437 | Prompt·모델·해상도·비율·길이·고정 출력 1 | 참조 역할과 실제 수, seed와 모델 제약 확인. 예상 비용과 실제 비용 분리 |
| Animate image with motion prompt<br>`video.animate_image@2` | 일반 | 4 / 3 | 1,531 ↔ | 해상도·비율·길이·대기 제한 후 모델 | 시작 이미지·동작 지시 먼저. 요청 길이와 대기 시간을 분리 |
| Generate from media references<br>`video.reference_generate@2` | 일반 | 4 / 3 | 1,708 ↔ | 해상도·요청 길이·비율·대기 제한 | 이미지 1~9개, 영상·음성 각 최대 3개, 총 12개 제한과 순서. 요청 길이와 실제 길이 구분 |
| Edit character performance<br>`video.performance_transfer@2` | 일반 | 3 / 2 | 1,282 ↔ | 인물 교체 지시 한 줄·해상도·시간 제한 | 캐릭터와 원본 영상 역할, 3~10초 조건 표시. 지시는 여러 줄로 |
| Speech lip sync<br>`video.lip_sync@1` | 일반 | 1 / 0 | 1,038 | 대기 제한과 모델 | 영상·대상 음성 길이의 일치 여부 우선. 무음 출력 안내 |
| Translate video<br>`video.translate@1` | 호환 | 3 / 3 | 1,094 | 고정 파이프라인 설명·원본/대상 언어·음성 | 언어 방향과 음성 우선. 지원 목록 외 저장값 보존, 권한 정보는 필요할 때만 |

## 영상 구간과 조립

| 라이브러리 이름과 계약 | 경로 | 설정 / 노출 | 본문 높이 | 현재 설정 | 우선 보완할 내용 |
| --- | --- | ---: | ---: | --- | --- |
| Video frame extract<br>`video.frame_extract@1` | 일반 | 1 / 1 | 1,008 ↔ | 추출 시점 | 원본 타임코드와 선택 프레임 미리보기 |
| Video segment<br>`video.segment@1` | 일반 | 4 / 3 | 1,302 | 시작·길이·fps·끝 프레임 유지 허용값 | 끝 시점과 무음 출력 표시. 0초 길이는 거부하고 끝 유지 0초는 허용 |
| Video Split<br>`video.split@1` | 일반 | 4 / 3 | 1,274 | 구간 길이·잔여 처리·fps·최대 조각 수 | 길이 단위 추가. 예상 개수와 버려질 잔여 구간 안내 |
| Video Clip Select<br>`video.clip.select@1` | 일반 | 1 / 1 | 990 | 클립 인덱스 | 첫 값 0의 의미, 실제 순번과 구간·썸네일 안내 |
| Video Retime<br>`video.retime@1` | 일반 | 3 / 3 | 1,215 | 재생 배율·fps·오디오 처리 | 원본 길이와 변경 예상 길이, 오디오 처리 결과 병기 |
| Render full-source motion<br>`video.frame_apply@5` | 일반 | 0 / 0 | 883 | 설정 없음, 모션과 공유 프레임 입력 | 두 입력 요약과 합성 미리보기, 수정할 상위 노드로 이동 |
| Connect videos<br>`video.concatenate@1` | 일반 | 0 / 0 | 794 | 설정 없음, 연결 개수 | 순서·길이·포맷을 클립별 표시. 개별 해제와 전체 해제 구분 |
| Video editor<br>`video.edit@1` | 호환 | 4 / 3 | 1,052 | 연결 수·전환·비율·길이 프리셋. Workflow에서 같은 설정 3개가 버튼으로 반복 | [필드별 입력 연결과 기본값](../canvas-inspector-audit.md#영상-편집기에서-같은-설정이-두-번-보이는-이유). 사용 순서·해상도·최대 길이 1~180초. 한 클립만 쓰면 전환 접기 |
| Replace video audio<br>`video.change_voice@1` | 대체 | 0 / 0 | 877 ↔ | 설정 없음, 대체 화면에 빈 JSON | 원본 영상과 교체 음성 구분. 두 길이와 출력 오디오 확인 |
| Compose video<br>`video.compose@1` | 일반 | 0 / 0 | 933 | 설정 없음, 영상·자막·내레이션 입력 | 세 재료의 준비 상태와 최종 미리보기, 원본 편집 위치 안내 |
| Image Story Video<br>`video.image_story@1` | 일반 | 14 / 14 | 2,810 | 화면·장면·모션·이미지 영역·자막 14개 설정 | 장면 순서와 타이밍 우선. 모션·자막 그룹 접기 |
| Media Story Video<br>`video.media_story@1` | 일반 | 29 / 29 | 4,220 | 타이밍·크롭·기본/직접 모션·자막 포함 29개 설정 | 미디어 순서와 타이밍 우선. 모션 프리셋과 직접 입력 분리, 기존 계약 유지 |

## 기존 초안의 추가 32개 계약

신규 64종 이외의 경로는 Registry와 편집기 매핑으로 확인했다. 화면 실측 통계에는 포함하지 않았다. 같은 이름을 표시하더라도 저장된 버전에 따라 입력과 편집 UI가 다르다.

| 상태와 경로 | 수 | 해당 계약 |
| --- | ---: | --- |
| 이전 ACTIVE · 일반 | 10 | `character.auto_rig@1`, `character.image_to_3d@1`, `character.image_to_3d@2`, `video.animate_image@1`, `video.caption_burn@1`, `video.frame_apply@2`, `video.frame_apply@3`, `video.frame_apply@4`, `video.performance_transfer@1`, `video.reference_generate@1` |
| 이전 ACTIVE · 전용 | 6 | `image.motion@1`, `image.motion@2`, `image.motion@3`, `subtitle.layout@1`, `subtitle.layout@2`, `video.frame_apply@1` |
| 이전 ACTIVE · 호환 | 5 | `character.generate@1`, `llm.assistant@1`, `skill.execute@1`, `reference.decompose@1`, `timeline.compose@1` |
| 이전 ACTIVE · 대체 | 2 | `asset.select@1`, `video.render@1` |
| DEPRECATED · 호환 | 3 | `candidate.select@1`, `script.generate@1`, `script.generate@2` |
| DEPRECATED · 대체 | 6 | `format.profile@1`, `generation.brief@1`, `generation.resolve@1`, `media.qc@1`, `script.fit_duration@1`, `shot.plan@1` |

특히 `reference.decompose@1`은 패널 안에 분석 결과의 타임라인과 음원 재생이 있고 `@2`는 일반 설정과 공통 상세 창을 쓴다. `video.frame_apply@1`은 직접 프레임을 편집하지만 `@5`는 연결한 프레임을 사용한다. `image.motion`은 버전별로 경로, 완료 시점과 좌표의 의미가 다르다. 새 편집기를 일괄 적용하면 이 차이가 사라질 수 있다.

### 캔버스 전용 요소

| 항목 | 현재 흐름 | 정리 방향 |
| --- | --- | --- |
| `utility.sticky` | 카드에서 메모와 색 편집. 일반 패널 숨김 | 메모 편집 유지. 실행과 분리 |
| `utility.drawing` | 일반 패널 숨김. 전용 드로잉 편집기 사용 | 저장 전후 상태와 결과 이미지 중심 |
| `asset.upload` | 카드에 파일·URL 입력. 패널에 정의 누락 안내. 성공 후 [자산 소스로 전환](../../apps/web/src/features/nodes/artifact-source.ts) | 가져오기 진행·실패와 복구, 완료 후 선택 파일 확인 |
| `folder.group` | 신규 목록에서 숨김. 저장된 요소의 패널은 정의 없는 경로로 갈 수 있음 | 그룹 이름·정리만 제공. 실행 정보 제외 |
| `utility.text` | 과거 메모 호환 대상 | 신규 편집기 대상에서 제외하고 메모로 처리 |

## 화면 기록

실제 로컬 Web에서 테스트용 데이터로 촬영했다. 캡처의 금액·시간·입력 문구는 실거래나 사용자 이력이 아니다. 원본 링크를 누르면 확대해 볼 수 있다.

| [영상 6개 연결 · 15초 설정](video-edit-six.png) | [실행 입력을 만든 뒤 상단만 30초로 변경](video-edit-bound.png) |
| --- | --- |
| ![상단 설정 세 개를 하단에서 입력 연결 버튼으로 반복하는 영상 편집기](video-edit-six.png) | ![길이 30초와 연결된 키는 보이지만 입력 기본값 15초는 보이지 않는 화면](video-edit-bound.png) |

| [음성 생성](tts.generate.png) | [학습 설정](lora.train.png) | [자막 보정](caption-fields.png) |
| --- | --- | --- |
| ![음성 값은 편집할 수 없고 입력 노출 버튼만 있는 화면](tts.generate.png) | ![학습 횟수와 대기 제한에 단위나 구분 기호가 없는 화면](lora.train.png) | ![객체가 문자열로 표시되는 자막 보정 필드](caption-fields.png) |

| [실행 기록](history.png) | [실패 기록](fail-history.png) | [좁은 패널](small-character.image_to_3d.png) |
| --- | --- | --- |
| ![시간이 ms로 표시되는 성공 이력](history.png) | ![실패했지만 결과 적용과 기준 지정이 가능한 이력](fail-history.png) | ![계약 키가 우측으로 넘친 270px 패널](small-character.image_to_3d.png) |

추가 화면은 [Prompt 원문 대체 표시](prompt.input.png), [두 필수 Prompt 중 하나만 연결된 상태](two-prompts.png), [입력 연결 전 자막 예시](subtitle.design.png), [휴대폰 너비에서 도구 겹침](phone.png)이다. 두 Prompt는 상단과 연결 행을 함께 확인하기 위해 높이 1,200 px에서 촬영했다.

## 검증 방법

- 기준은 `1fd6bd8` 위의 2026-12-15 작업 트리다. 커밋되지 않은 기존 작업도 포함한다. [정의 파일](../../apps/api/app/nodes/definitions/)은 한 파일에 여러 계약이 있을 수 있다. `GET /node-definitions?include_inactive=true` 응답을 `type_key@contract_version` 단위로 집계하고 [digest](../../apps/api/tests/fixtures/node_definition_digests.v1.json)와 대조했다.
- 브라우저는 Playwright Chromium, 한국어 로케일, 기본 배율이다. 로컬 Web과 Registry·모델 조회를 사용했다. 빈 Canvas, 자산, 이력 등은 브라우저에서 테스트 응답으로 대체하고 모든 API 쓰기를 가로챘다. 실험·유료 모델을 실행하지 않았다.
- `workflow_definition_id` 유무를 바꿔 노드마다 새로 추가 → 맨 위에서 측정 → 제거했다. 두 너비 모두 `.inspector-content`의 `scrollHeight`, `clientHeight`, `scrollWidth - clientWidth > 0`을 확인했다. 본문 상단 기준 첫 `.port-contract`의 시작점이 보이는 높이 이상이면 ‘첫 행이 화면 밖’으로 집계했다. 헤더와 하단 고정 버튼은 본문 측정에서 제외했다.
- 같은 크기의 Workflow Draft에서 노드 라이브러리를 열거나 닫아도 64종의 큰 화면 본문 높이가 동일했다. 화면 너비, 폰트, 모델 카탈로그, 연결 내용, 이력 개수에 따라 실제 길이는 달라질 수 있다.
- 영상 편집기의 추가 검증에서는 브라우저 저장 요청을 바탕으로 [캔버스 실행 값](../../apps/api/app/canvas_runs.py)과 [Workflow 실행 값](../../apps/api/app/workflow_definitions.py)을 메모리에서 계산했다. 별도로 320 × 180 px, 24 fps, 각 4초인 테스트 영상 6개를 [로컬 편집 함수](../../apps/api/app/canvas_operations.py)에 넣었다. 길이는 ffprobe의 영상 스트림 기준이다. 실제 프로젝트 게시나 사용자 영상 처리는 하지 않았다.

### 회귀 확인용 재현 절차

아래는 쓰기 요청을 격리한 테스트 초안 기준이다. 실제 작업 중인 초안에서 결과 교체나 일괄 해제를 시험하지 않는다.

| 조작 | 현재 관찰 결과 | 이후 통과 조건 |
| --- | --- | --- |
| Prompt 카드에 `Sample title` 입력 후 포커스 이동 → `+ Prompt` | Config에는 입력문, `draft_contract.inputs[0].default`에는 빈 문자열 | 같은 현재 값, 템플릿 바인딩은 키 목록으로 표시 |
| Prompt 템플릿 `{{topic}}`이 연결된 초안 열기 | 버튼에 `Prompt · undefined` | 실제 토큰명을 표시하고 Inputs로 이동 가능 |
| Combine prompts의 `fixed`에만 내용 있는 Prompt 연결 → 실행 버튼과 하단 행 비교 → 해제 | 실행 가능, 다른 행은 필수 누락, `fixed` 핸들 해제 무반응 | 가변 입력 누락 안내와 실행 차단, 해제 후 정확히 0건 |
| 연결 순서가 있는 영상 2개를 `input-Video-0`에 연결하고 해제 | 한 번에 2건 제거 | 명시적 전체 해제 외에는 선택한 한 건만 제거 |
| Video segment의 길이 삭제 → 포커스 이동 | `0`으로 확정, HTML 유효 판정. Registry에서 거부 | 배타적 하한 안내, 잘못된 Config 저장 방지 |
| Restore reference captions의 Text corrections와 Accent text tracks 편집 | 객체·배열이 문자열로 바뀌어 두 필드 각각 [검증](../../apps/api/app/nodes/registry.py) 실패 | 객체·배열 타입을 유지하고 재로딩 후 항목별 편집 가능 |
| 기존 설정 `target_duration_seconds=75` 및 `output_count=3`을 각각 로드 | Video editor는 15초, Image generator는 1개 표시 | 실제 값 그대로 표시. 변경 없이 열고 닫으면 저장값 동일 |
| Image generator에서 한 필드씩 바꿔 두 모델의 `generate_images` 인자 비교 | 해상도 변경은 양쪽 모두 동일. 시드는 Google, 품질은 OpenAI에서만 변경 | 현재 요청에 적용되는 옵션을 표시. 모델을 전환해도 기존 값과 연결 보존 |
| 영상 6개 연결 → 15초에서 `+ Target length` → 위에서 30초로 변경 → Workflow 입력 생략 또는 45초 지정 | 캔버스 30초, 입력 생략 시 15초, 지정 시 45초. 패널에는 15초가 보이지 않음 | 한 필드에서 두 저장값과 수정 대상을 확인. 기존 입력 재사용·해제 가능. 다른 연결의 기본값은 자동 변경하지 않음 |
| 4초 영상 6개, 9:16, 1080p에서 15초로 제한 → 하드 컷과 크로스페이드 비교 | 앞 4개를 사용해 각각 15초와 약 13.96초. 연결 수는 6개로 표시 | 사용 예정 순서·제외된 2개와 길이 상한의 의미를 표시 |
| 동일 원본에서 해상도 `source`, 최대 3초 → 전환 변경 → 최대 15초로 복원 | 3초에는 첫 영상만 사용해 전환 효과 없음. 15초에는 경계 3곳에 적용 | 한 개만 사용할 때 사유 표시. 다시 여러 개를 쓸 때 기존 전환과 입력 연결 유지 |
| 성공 상태의 자막 노드 두 종류와 각 하위 노드를 선택 전후 비교 | Caption document와 Caption designer 모두 열기만 해도 저장 요청이 생기고 자막과 하위가 `STALE` | 편집 전까지 두 상태와 원문 유지 |
| 연결된 Prompt가 있는 음성 노드를 `RUNNING`으로 표시 | 위 실행은 잠기나 Retry·Regenerate는 활성 | 동일한 실행 가능 판정을 공유 |
| 실패한 실험을 `output={}`, Artifact 없음으로 표시 → Show result | Draft가 성공으로 바뀌고 기존 출력 참조가 사라진 요청 생성 | 실패 정보만 조회 가능. 기존 결과·상태·하위 노드 불변 |
| 과거 성공 결과에서 Show result → 상세 창 UI와 Raw data 비교 | 조회만으로 출력 ID 교체 요청 발생. 오디오 전용 상세 미리보기 없음 | 조회 시 미변경, 결과 적용은 명시적으로 수행 |

### 주요 코드 위치

| 확인할 내용 | 파일과 진입점 |
| --- | --- |
| 표시 순서, 선택, 실행, 이력, 입력 노출 | [generation-canvas.tsx](../../apps/web/src/components/views/generation-canvas.tsx) · `NodeDetailSurface`, `updateSelectedData`, `runStep`, `applyCanvasRunUpdate`, `exposeWorkflowInput`, `showInspector` |
| 계약과 편집 경로 | [contracts.ts](../../apps/web/src/features/nodes/contracts.ts) · [node-inspector-editor.tsx](../../apps/web/src/features/nodes/node-inspector-editor.tsx) · [generic-inspector.tsx](../../apps/web/src/features/nodes/generic-inspector.tsx) |
| 전용 편집기와 카드 | [registry.tsx](../../apps/web/src/features/nodes/custom-editors/registry.tsx) · [sro-video-editors.tsx](../../apps/web/src/features/nodes/custom-editors/sro-video-editors.tsx) · [workflow-node.tsx](../../apps/web/src/features/workflows/components/workflow-node.tsx) |
| 연결·값·모델 | [canvas-model.ts](../../apps/web/src/lib/canvas-model.ts) · [port-contracts.ts](../../apps/web/src/features/nodes/port-contracts.ts) · [canvas-document-adapter.ts](../../apps/web/src/features/nodes/canvas-document-adapter.ts) · [model-options.ts](../../apps/web/src/features/nodes/model-options.ts) |
| 패널 크기와 반응형 | [generation-canvas.css](../../apps/web/src/styles/features/generation-canvas.css) · [responsive.css](../../apps/web/src/styles/responsive.css) |
| 저장과 실행 검증 | [canvas_documents.py](../../apps/api/app/canvas_documents.py) · [registry.py](../../apps/api/app/nodes/registry.py) · [실행기](../../apps/api/app/nodes/executors/) · [참조 수 제한](../../apps/api/app/nodes/executors/reference_video.py) |
| 기존 검증을 확장할 위치 | [UI 구조 검사](../../apps/web/scripts/check-ui-architecture.mjs) · [Workflow 계약](../../apps/web/scripts/test-workflow-contract.mjs) · [비용 표시](../../apps/web/scripts/test-cost.mjs) |
