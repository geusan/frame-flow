# Studio character generation

## Mandatory body continuity — 2026-10-01

For all future wardrobe/pose transfers, the established White Pink Bob Character (art_f8f932740cf64e329c) is the anatomical source of truth. The user explicitly reported that the outfit transfer reduced the character's bust to the outfit model's body shape. Preserve the Character's bust volume and forward projection, shoulder/ribcage/waist/hip ratios and limb proportions across clothing changes. Use frontal, side and full-body Character views; fit and drape garments around that body. Never reshape the character to match the person wearing a reference outfit, flatten the chest to fit clothing, or exaggerate beyond the Character. Clothing/pose/environment references cannot override anatomy. Preserve approved facial relighting during body correction. Preserving anatomy does not mean tracing skin-level breast separation onto thick outer knitwear: allow hidden undergarment support, fabric thickness and ease to produce a gentle central bridge and a stable button placket without shrinking the character.

## Current active brief — White Pink Bob redesign (2026-09-30)

The user explicitly superseded the first-photo identity lock: the earlier results resembled source 1 too closely. Create a new adult identity informed by all three newly added photos, use original photo 2 only for its chin-length bob silhouette, and use pearl-white hair blended with pastel pink. Cheekbones/cheek apples must not appear round or inflated; retain natural volume, a softly tapered oval outline and smooth cheek-to-jaw transitions, without gaunt hollows or an extreme V-shaped chin. Keep the studio wardrobe and natural rose makeup. Original source 1 and the earlier generated characters must not be identity inputs for this redesign.

New references: art_976aef4273f34927a6, art_a2ebd13d73da42ccab, art_7dcdad56ec854778a7. Haircut reference: art_2bab21e4d772432fa5. The Canvas branch first creates an independent Image identity baseline (pink-bob-design), then uses it as the sole identity image for character.generate@2 (studio-character-pink-bob), producing a new 8-view Character. This avoids the old Character executor re-locking the original source-1 face. Existing characters remain historical results. Prompt/blueprint and run records: output/studio-character-pink-bob/.

The older requests below are historical and do not override this active brief.

`character.generate@2` adds an OpenAI studio shot plan to the existing Character capability. This is a new contract because the shot roles, default view count and default quality change. V1 definitions and its story-scene prompts remain unchanged.

V2 defaults to eight high-quality views: full-body front (`baseline`), front headshot, left/right three-quarter, left/right profile, full-body back and smiling portrait. The first supplied reference defines the person's face and hair. Three additional inputs are styling/posing references. The initial request uses all four inputs; subsequent requests include the generated baseline first, followed by all four originals. The provider supports these five images without dropping the fourth source.

The existing Registry capability and `NodeExecutionResult` produce one `Character` (`character.v1`) and eight `Image` (`character.view.v1`) artifacts. Original inputs have `reference_image` lineage; the bundle links generated views as `character_view`. The runtime snapshots `character-openai.v2`, the Definition digest, normalized config, provider and exact model. Studio provider errors are marked non-retryable so an explicit provider failure is not automatically billed again; a failure before the bundle is complete can leave provider-side work without a finished Character. Cost reporting retains the existing per-model estimate, not a provider invoice.

## Draft migration

There is no automatic migration. Replace a V1 node manually in a Draft with the Registry's Studio character node, reconnect the same typed ports in the original order, and copy the prompt and desired name. The UI uses Generic Inspector.

Review this diff before replacement:

| Setting | V1 | V2 default |
| --- | --- | --- |
| contract_version | 1 | 2 |
| model | Existing Google/OpenAI selection | OpenAI image alias |
| shot_count | 6, or saved value | 8 |
| quality | medium, or saved value | high |
| shot_style | Not available; story scenes | studio |
| reference inputs used | Up to 3 | Up to 4 + generated studio anchor |
| view roles | Baseline, cafe, work, action, night, etc. | Eight studio views |

Warnings: V2 generates new artifacts and incurs new API usage. It does not modify an existing Character or prior Run. Preserve existing settings intentionally, then publish a new WorkflowVersion to use this graph in a managed Workflow. Existing published Versions and their V1 execution remain unchanged.

## Canvas request: canvas_8fd18abfcd5f4c05aa

The user requested one reusable character built from the four existing Canvas images, eight photoreal studio images, NOTTALGGAK prompting and OpenAI API generation. The user explicitly selected: **keep the person in the first photograph; use the other three only for style**. This request must not be interpreted as face blending or four separate characters.

Source order:

1. `art_a734c3fe2b5d428aab`: identity and hair.
2. `art_2bab21e4d772432fa5`: style.
3. `art_fa932ce2915f4fe09f`: style.
4. `art_2c039d843a074b378e`: style.

The exact skill prompt, Korean translation and blueprint are saved in `output/studio-character-8/master-prompt.md` and the Canvas prompt/annotation. Local/Temporal contract, provider request, view count, source order, lineage and V1 compatibility are covered by `test_studio_character.py`.

## Completed result

- Character: `art_4c8b274d425943c2a9` — **Studio Character 01**.
- Canvas run: `canvasrun_866874f2faca4eebbb`, `SUCCEEDED`, one attempt.
- Experiment: `exp_856c1d22b87a4375a4`, `character-openai.v2`, exact model `gpt-image-2`.
- Eight PNG images verified at 1024 × 1536 and displayed in the Canvas node detail gallery. Copies: `output/studio-character-8/01-baseline.png` through `08-smile.png`.
- Original four reference artifacts retained in order; first reference identity, remaining references styling only. Canvas prompt and editable Sticky record the user's decision.
- The generated three-quarter views have similar orientation; the opposite profile views and rear view are present. These are a studio portrait set, not a calibrated 3D turnaround.
- Validation: 81 API/contract/provider/Local–Temporal tests passed; UI architecture and workflow contract checks passed. The live result and all eight images were visually inspected.

## Makeup revision request — 2026-09-30

The user added `art_1e0ef3b79f084995b9` (image.png) and explicitly confirmed: **preserve the first photograph's face and apply only the new photograph's makeup**. Do not blend in the new person's face or copy her tied-back hair, sweater, microphone or background.

The requested makeup is a natural satin complexion, diffused cool-pink cheek blush, understated brown/taupe eyes and muted rose satin lips. A new eight-image Character is being created, preserving the original eight-image Character. Inputs are ordered: original identity `art_a734c3fe2b5d428aab`, prior studio baseline `art_05f1dfcbba7f44b39b`, new makeup reference LAST. The prior baseline carries lineage to the original four inputs and preserves wardrobe/studio styling.

- New Canvas node: `studio-character-makeup` (`character.generate@2`).
- Run: `canvasrun_730028ddd0a8489b87`.
- Prompt, translation and blueprint: `output/studio-character-makeup/master-prompt.md`.
- Original pasted-image node was recovered from its already completed upload; no duplicate upload was made.

Completed makeup revision: Character `art_f8d6160eed97475aae` — **Studio Character 01 · Rosy Makeup**, eight PNG views generated with `gpt-image-2`; run `canvasrun_730028ddd0a8489b87` succeeded in one attempt. The original Character `art_4c8b274d425943c2a9` and its eight images remain unchanged. Canvas node detail gallery and saved output were verified; the frontal portraits show restrained pink blush, softer brown eye definition and muted rose lips while retaining the original identity, hairstyle, wardrobe and studio setting. Copies are in `output/studio-character-makeup/`.

## White Pink Bob execution records

- New identity baseline: `art_6e251204186748cd9e`, generated by `image.generate@1` with OpenAI `gpt-image-2` from original haircut photo 2 and all three newly added references; original photo 1 and previous Character outputs were excluded. Design run `canvasrun_fb8b1b5f05c84d309b` succeeded; experiment `exp_d7e833919a7e491596`.
- Baseline visually checked: visibly new face, smooth tapered cheek/jaw outline without protruding spherical cheek apples, chin-length blunt bob, pearl-white/pastel-pink blend. Baseline copy: `output/studio-character-pink-bob/design-baseline.png`.
- Eight-view run: `canvasrun_b6905d48140647cf9f`; experiment `exp_dbbe91de08444e8a9b`. The only direct identity input is the new baseline. Input lineage retains the four design references.

Completed White Pink Bob Character: `art_f8f932740cf64e329c` — **Studio Character · White Pink Bob**, eight views. Run `canvasrun_b6905d48140647cf9f` succeeded in one attempt (643943 ms) using OpenAI `gpt-image-2`. Canvas node `studio-character-pink-bob` is saved as SUCCEEDED with all eight images. The full gallery and frontal/angled portraits were visually checked: pearl-white and pastel-pink chin-length bob, airy bangs, a new face and a smoother cheek/jaw silhouette without the earlier round projecting cheek apples. Existing characters remain unchanged. Output copies: `output/studio-character-pink-bob/01-baseline.png` through `08-smile.png`.

## Outfit and pose image — 2026-10-01

The user requested the current White Pink Bob Character wearing the outfit and adopting the pose from Canvas node `upload-1790782239011-1` (`art_55b8c9977d3e44dfb2`). The character's face, white/pink bob and flatter cheek silhouette remain fixed. The reference supplies an open pale-blue oversized shirt, fitted white tank, gray striped drawstring shorts, black shoulder bag and an indoor mirror-selfie pose with the phone covering the lower face and the other hand making a V sign.

Completed one Image: `art_75d57681b7ba4599a3`, Canvas node `character-outfit-pose`. Run `canvasrun_2bdb1bfd3be84f2295` succeeded in one attempt using OpenAI `gpt-image-2`; experiment `exp_fa0b86ee527d4e088b`. Identity inputs: Character front `art_5257761348ca4de79d` and full-body baseline `art_1d90bd3d6e154053bd`, followed by the user-linked outfit/pose image. The generated result was visually verified in Canvas. Prompt, source reference, output and execution records are in `output/character-outfit-pose/`. Prior Character images remain unchanged.

## Facial shadow relighting — 2026-10-01

The user requested stronger facial shadows appropriate to the hallway lighting and explicitly required NOTTALGGAK prompt improvement. The current selfie itself, art_75d57681b7ba4599a3, became the primary edit input; art_55b8c9977d3e44dfb2 supplies ambient-light guidance only. Identity, white/pink bob, outfit, phone/V gesture, camera framing and room geometry remain locked.

The first prompt (high frontal overhead key, 2-stop weaker fill, 0.7-stop facial-midtones reduction) returned art_58814bc738554f019e but produced an insufficient change and was not retained as the final result. The revised prompt specifies high light slightly behind the head, 3-stop weaker frontal fill, a requested 1.3-stop facial-midtones reduction, and visibly feathered fringe/brow/upper-eye shadows with readable irises. Requested stop values are prompting targets, not measured exposure metadata.

Final result: art_a9e660a58cce4f96b9, same Canvas node character-outfit-pose; run canvasrun_61c22e3ee42141249d succeeded. The original and first attempt remain immutable in history. The current prompt node is outfit-lighting-prompt; the previous outfit-pose-prompt remains on Canvas as history. Final prompt, Korean translation and lighting blueprint: output/character-outfit-lighting/master-prompt.md. Original prompt iteration: master-prompt.v1.md. Final output copy: result.png.

Visual comparison confirmed stronger fringe/eye and side-face shadows while preserving pose, clothing and framing. Coarse same-position pixel-region checks supported the visible change: forehead/eye RGB average about 22% lower, one exposed side-face region about 31% lower, while a wall region changed about 2%. These are relative image-brightness checks, not calibrated photographic stop measurements.

## Canonical body restored under outfit — 2026-10-01

The user required the character's body to remain unchanged when clothing changes, specifically correcting reduced bust volume inherited from the outfit model. The latest relit selfie art_a9e660a58cce4f96b9 was edited using three explicit anatomical references from the White Pink Bob Character: front art_5257761348ca4de79d, side art_459c25dfa51240689e and full-body art_1d90bd3d6e154053bd. The external outfit-model image was excluded from this correction's direct inputs. The prompt makes anatomy the priority and fits the garments to the character, without enlarging beyond the character reference.

Completed output: art_5f14c2fb23634d07b4 at the same Canvas node character-outfit-pose. Run canvasrun_4a8ec98bc9974db78c and experiment exp_fa896ab312534466ae succeeded using OpenAI gpt-image-2. The result was visually checked against the frontal/side Character views: fuller canonical bust contour is restored through garment fit, while the selfie pose, white/pink bob, face shadows, shorts, bag and room remain consistent. Prompt/translation/blueprint and output are in output/character-outfit-body-lock/. The mandatory body-continuity rule is also at the top of the Canvas Sticky and this document.

## Two additional outfit/pose references — 2026-10-01

The user requested the same body-preserving transfer for two more source nodes. Both prompts use Character front art_5257761348ca4de79d, side art_459c25dfa51240689e and full-body art_1d90bd3d6e154053bd as inputs 1–3, with the respective outfit/pose photo as input 4. Garments are fitted to the established character; reference wearers' face, hair and body proportions are excluded.

1. Source upload-1790782249973-2 / art_17d586acaf9e47f09c: open white shirt, white inner top, denim mini skirt, white socks/sneakers, net tote, sideways stepping pose on a blue-railed seaside road. Output art_f93db6e0a2da4d3594; node character-outfit-coastal. Run canvasrun_dfa2f36731b34bfabe, experiment exp_4e65675add2f43d3bd, OpenAI gpt-image-2, SUCCEEDED. Visually checked for outfit/pose, character proportions and cool shaded subject against bright outdoor surroundings.
2. Source upload-1790782346299-1 / art_dea2a904b7a74abf89: ivory cable-knit button cardigan, small black furry microphone, gentle speaking pose, plain wall and right-of-center upper-body framing. Output art_9fd16daadf7648168b; node character-outfit-knit-mic. Run canvasrun_4b671df703bb46ee87, experiment exp_9044205dae3d4827ba, OpenAI gpt-image-2, SUCCEEDED. Visually checked for character identity/white-pink bob, body/garment fit, microphone hand pose and soft room lighting. The screenshot's teaching captions/UI were not copied.

Both outputs and the earlier corrected selfie remain saved in Canvas. Prompt translations/blueprints, references, output PNGs and execution records: output/character-two-outfits/.


## Knitwear front-drape correction — 2026-10-01

The user identified an implausibly deep center indentation in the ivory cardigan. The correction assumes a well-fitting everyday bra hidden beneath the opaque closed knit, preserves the established bust volume and outer torso silhouette, and changes only the garment surface: a gentle fabric bridge, shallow center transitions, a nearly straight button band, continuous cables and natural folds. This is a garment-support assumption for the generated scene, not a universal anatomical claim.

Final output: art_10fbe202c92243c78b, same node character-outfit-knit-mic. Run canvasrun_072746bac7e44c9b9f and experiment exp_8e7cb143469c487db7 succeeded using OpenAI gpt-image-2; sole edit input art_9fd16daadf7648168b. The result was visually compared with the previous portrait: the deep central trench was removed and the button placket is straighter, while the character, full chest silhouette, microphone pose, framing and soft light remain consistent. Prior result remains immutable. Prompt/translation/blueprint, source snapshot and output: output/character-knit-drape-fix/.

## Avatar reference set V3

The Characters page creates a new editable Canvas and starts a run against its saved revision only after the user clicks Generate. A local file is uploaded as an Image artifact at that point. An existing image can be selected directly. Choosing an existing character supplies its cover and saved appearance criteria. The dialog stores the run, canvas and target IDs and creation mode in session storage for resuming progress in the same browser tab. Closing a running dialog leaves the run active.

- Basic avatars accept one to four images in the creation dialog. Each file or library image becomes a separate Image source connected to the same `images` port on `character.generate@3`, in selection order. A separate prompt connects to `prompt`. One Character appears in the library when all eight images finish. The first view uses the original images. The remaining seven use the generated full-body view first, followed by the original references. The model receives instructions to preserve the original medium and identity.
- Free scenes connect the same Image source to one to four independent prompts. Each prompt carries its image to an `image.generate@1` node with one output. Users can choose any finished image as the input to a new avatar draft. Each generation requires an explicit action.

On the Canvas, drag an Image output to the spare `+` handle or use **이미지 노드 연결** to choose an existing node. Each direct connection gets a numbered handle. Removing one preserves the order of the remaining connections. Images arriving through the prompt are marked **프롬프트 경유** and count toward the same limit. Remove those links at the prompt. The numbered handles exist only in the editor. Saving preserves the original port keys and edge order.

V3 is a Workflow execution contract. The Registry dispatches both Local and Temporal through the shared `character-generation` executor and snapshots revision `character-avatar.v3`, the definition digest, normalized config, provider and exact model. The Generic Inspector uses the manifest. Ordered inputs use `media.image.v1` and `prompt.text.v1`. The `artifact.character.v1` output stores a `character.v1` manifest with `reference_image` input lineage and `character_view` links to the generated `character.view.v1` images. Each provider call uses the common billing ledger. Missing charges remain unreported. Explicit provider failures stop the set without automatic retry. A partial failure may incur charges for the completed calls without creating a library entry.

The canvas shows the failed step and the image number as soon as it receives the failure. Choose **상세 보기** for the error, cost status and execution log. The character dialog and workflow results show the same cause. For OpenAI image requests, the worker identifies connection failures from the underlying exception types when available. Older records that only say `Connection error.` cannot identify a more specific cause. Check the cost status before starting another run. A new run can incur charges for earlier views again.

### Manual Draft upgrade

| Setting | V1 | V2 | V3 |
| --- | --- | --- | --- |
| Shot plan | Story scenes | Studio photography | Avatar in the source medium |
| Default view count | 6 | 8 | 8, with 4 and 6 available in the inspector |
| Image provider | Google or OpenAI | OpenAI | Google or OpenAI, default `google.image.fast` |
| Original references | Up to 3 | Up to 4 | Up to 4, extra inputs rejected |
| OpenAI quality default | Medium | High | High |

In an editable Draft, replace the old node with **Avatar reference set**, reconnect the original ports in order and check the model, name, prompt, aspect ratio, count and workflow bindings. Use the V3 `avatar` shot style and verify provider-specific options. Execution creates new artifacts and can incur new charges. Publish a new WorkflowVersion to use the updated graph. Existing saved versions, run snapshots, artifacts and V1/V2 definitions stay unchanged.

### Image services in the character dialog

Users select Google or OpenAI and then an image model. Both avatar and scene creation use the live model catalog and the chosen contract's model families. A saved alias stays pinned to its existing model. New choices group duplicate exact IDs within each provider, retain the existing configured default and exclude disabled entries. The dialog shows setup guidance if the chosen service has no active credentials. OpenAI image generation uses API key authentication. Switching the workspace to that method affects ChatGPT subscription routing.

On 2026-12-17, the insert-only `google-nano-banana.v1` catalog seed added `google.image.nano-banana-3` and `google.image.nano-banana-2.1`. Both use the global Vertex endpoint with one candidate per request. These models reject explicit sampling seeds. Character generation makes one call per view and free scenes make one call per prompt. The cost ledger records the effective location and leaves unpriced usage unresolved. Other providers and model aliases retain their configured regions. See the Google model specifications for [Nano Banana 3](https://docs.cloud.google.com/gemini/platform/models/gemini/nano-banana-3) and [Nano Banana 2.1](https://docs.cloud.google.com/gemini/platform/models/gemini/nano-banana-2-1).

## 캐릭터 신체 기준과 3D 마네킹

캐릭터 상세의 **3D 마네킹** 탭에서 선 자세의 전신을 확인한다. 치수 입력을 바꾸면 즉시 모델을 다시 만들며, 정면·사선·측면·후면 보기와 드래그 회전, 확대·축소, 치수선 표시를 지원한다. 입력 칸에 초점을 두면 해당 기준선이 강조된다. WebGL을 사용할 수 없는 환경에서도 치수 확인과 GLB 다운로드가 가능하다.

- **치수 저장**은 기존 캐릭터 라이브러리의 공통 프로필을 갱신한다. 연결한 룩과 특징 프롬프트가 같은 값을 사용한다. 마네킹에서 저장하거나 변경을 취소해도 다른 설명과 프롬프트의 편집 초안은 남는다.
- **GLB 다운로드**는 저장 전 변경을 포함한 화면의 입체 모델을 미터 단위로 내보낸다. 바닥 격자와 치수선은 제외한다. 모델의 extras에 `mannequin.v1`, 입력 및 적용 치수, 자동 계산 필드 목록과 측정 결과를 기록한다. 특정 시점의 형상을 보존하려면 이 파일을 사용한다.
- 웹에서 프로필로부터 매번 같은 버전의 형상을 계산하는 작성 도구다. 별도 생성 서비스나 유료 호출을 사용하지 않는다. 캔버스의 기존 이미지 생성에는 프로필 텍스트가 반영된다. 3D 파일을 자동으로 전달하거나 과거 실행 결과를 변경하지 않는다.

### 입력과 검증

`PATCH /characters/{id}/library`의 `profile`에 선택 필드 `underbust_cm`을 추가했다. 다른 치수처럼 0보다 크고 9999 이하인 유한한 숫자를 허용하며 null로 삭제한다. 기존 `build` 전체가 ‘밑가슴둘레 72cm’ 같은 단일 치수이면 편집기에 숫자 필드로 표시한다. 해당 값이나 체형 설명을 저장할 때만 분리한다. 다른 설명이 섞인 문장은 자동으로 바꾸지 않는다.

정수리와 바닥 사이의 높이, 어깨 기준점 간 거리, 몸통의 가슴·밑가슴·허리·엉덩이 단면 네 곳의 닫힌 다각형 길이를 모델의 꼭짓점에서 읽는다. 입력과 차이가 0.01cm 미만인 항목에 체크 표시를 한다. 이 오차는 모델의 기하학적 일치 여부를 나타낸다. 인물 사진의 실제 치수나 최종 생성 이미지의 체형을 보증하지 않는다. 체중은 팔다리 굵기에 제한적으로 반영하며 모델의 질량은 측정하지 않는다.

비어 있는 필드는 기본 키 170cm와 비율을 이용해 마네킹에서만 보완하고 자동 값을 프로필에 저장하지 않는다. 지원 범위를 벗어나는 경우 해당 칸의 범위를 표시한다. 형상은 하나의 기본 체형에서 시작하며 손과 발, 얼굴은 단순화했다.

검증은 `npm run test:character-library --workspace apps/web` 및 API의 `tests/test_character_library.py`에서 수행한다. 3D 테스트는 단면 길이, 모서리 연결과 방향, 기존 설명 호환성, 누락·잘못된 입력을 확인한다.

### 자세와 구도를 정해 한 장 생성하기

1. 캐릭터 상세에서 **포즈 · 이미지**를 연다. **3D 마네킹 → 포즈 만들기**로도 이동할 수 있다. 편집 중인 신체 치수와 특징이 이번 장면에 반영된다.
2. 기본, 독서, 앉기, 걷기, 손 인사, 셀카 중 하나를 고른다. 머리, 팔꿈치, 손목, 무릎, 발목의 점을 드래그한다. 깊이 방향은 시점을 돌려 조정하고 손목이나 발목의 각도는 부위별 슬라이더로 맞춘다. 좌우는 인물 기준이다. 드래그 한 번을 한 단계로 실행 취소하거나 다시 실행할 수 있다.
3. 화면 비율을 정하고 배경을 끌어 시점을 조정한다. 이동 모드, 확대·축소, 전신 맞춤으로 구도를 잡는다. **포즈 PNG**는 긴 변 1920픽셀로 현재 구도를 내보낸다. 관절 표시와 조작 요소는 제외한다.
4. 외형 참조 사진을 확인하고 장면, 의상, 소품을 입력한다. **초안 저장**은 포즈를 보관함에 저장하거나 이미 저장한 이미지 자산을 재사용하고 새 캔버스에 두 참조와 프롬프트를 저장한다. **이 포즈로 이미지 생성**은 새 캔버스를 저장한 후 그 리비전으로 한 장을 요청하며 비용이 발생할 수 있다. 실행 응답이 끊기면 캔버스에서 기존 실행 여부를 먼저 확인한다.

저장 전의 포즈와 카메라, 장면 입력은 캐릭터별로 현재 브라우저 탭에 임시 보관한다. 캔버스에는 완성된 포즈 PNG와 선택한 룩의 대표 사진이 이 순서로 저장된다. 두 이미지가 기존 `prompt.input@1`의 다중 이미지 포트를 통해 `image.generate@1`에 전달된다. 관절 편집 상태나 WebGL 객체는 실행 그래프에 포함하지 않는다. 이전 캔버스와 게시된 버전은 그대로 유지한다.

생성 모델은 첫 이미지에서 자세와 구도를, 두 번째 이미지에서 얼굴과 외형을 참조한다. 포즈 PNG는 렌더링한 자세를 그대로 담지만 최종 이미지의 관절 각도, 손가락 및 물체 접촉, 정확한 치수는 보장되지 않는다. 같은 포즈를 다른 장면에 사용하려면 저장한 캔버스의 포즈 이미지를 재사용한다.

### 포즈 보관함

**포즈 · 이미지 → 포즈 저장**을 누르면 현재 캐릭터에 포즈가 저장된다. 이 작업에는 이미지 생성이나 AI 검수가 필요 없다. 다른 기기에서도 같은 서버의 캐릭터 상세에서 **저장한 포즈**를 선택하면 관절, 시점, 화면 비율과 장면 설명을 불러올 수 있다. **다시 불러오기**는 선택한 포즈의 원본 상태를 복원한다. 신체 치수가 변경된 경우에는 현재 캐릭터의 치수에 맞게 자세를 적용하고 안내를 표시한다. 기존 파일은 보존한다.

- 저장한 포즈 아래에서 원본 PNG, GLB, Blender 파일을 받는다. 편집기 상단의 PNG와 GLB 버튼은 편집 중인 화면의 로컬 다운로드다.
- **초안 저장**과 **이 포즈로 이미지 생성**도 저장한 포즈를 우선 사용한다. 관절·신체 치수·카메라·화면 비율이 같으면 기존 PNG를 재사용한다. 장면 설명만 바꿔도 이미지 생성에 새 설명이 적용된다. 새 장면 설명까지 보관하려면 **포즈 저장**을 누른다.
- 저장 대상은 설정에서 선택한 저장소다. 캐릭터별 포즈 API는 `GET /characters/{id}/poses`와 `POST /characters/{id}/poses`를 제공한다. POST는 카메라 설정과 장면을 담은 `settings`, 포즈 PNG와 카메라를 포함한 자체 완결형 GLB를 받는다. Blender 작업자가 GLB를 변환한다. 새 포즈를 저장하려면 API와 Blender 작업자를 함께 배포한다.
- `character.pose.v1` 문서에 세 파일의 자산 ID, 치수, 관절과 카메라를 보존한다. 주소의 `?pose=<문서 자산 ID>`로 이 포즈를 직접 열 수 있다. 같은 저장 요청을 재시도하면 동일한 문서를 반환한다. 이전 문서, 파일과 게시된 워크플로 버전은 그대로 유지된다.

### 높은 시점의 셀카 포즈

**포즈 · 이미지 → 셀카**를 선택하면 인물의 오른팔이 화면 왼쪽 아래로 이어지고, 얼굴 쪽으로 가까이 다가간 카메라가 위에서 아래를 내려다본다. 기본 화면 비율은 4:5이며 세로 화각 75도의 원근 카메라를 쓴다. 사진 한 장에서 보이지 않는 손과 다리는 추정한 자세이므로 필요하면 다른 시점에서 조정한다.

- **사선**, **측면**, **전신 맞춤**으로 화면 밖에 있던 손목을 확인한다. 관절을 수정한 뒤 시점 목록의 카메라 버튼을 누르면 수정한 자세를 유지하면서 셀카 구도로 돌아온다. **셀카** 동작을 다시 누르면 관절도 초기화된다.
- 캐릭터 주소 뒤에 `?pose=selfie`를 붙이면 셀카 편집 화면을 바로 연다. 이 링크로 연 작업은 기존 포즈 편집 세션과 분리되며 캐릭터의 생성 메모를 덮어쓰지 않는다. 링크를 여는 것만으로 생성이나 검수가 실행되지 않는다.
- **PNG**는 현재 구도 그대로, **GLB**는 화면 밖을 포함한 전신과 현재 카메라를 내보낸다. GLB는 해당 자세로 고정한 3D 모델이다. 관절 편집은 앱에서 진행한다. 외부 도구에서는 포함된 카메라를 선택하고 화면 비율을 맞춘다.

<a id="pose-review"></a>
### 포즈 이미지 검수

- 이미 생성한 한 장은 캐릭터 상세의 **포즈 · 이미지 → 기존 결과 검수**에서 고른다. 목록은 해당 캐릭터 사진과 포즈 프롬프트가 있는 캔버스별 마지막 실행을 보여 준다. 생성 당시의 실행 기록에서 결과와 두 참조 이미지, 캐릭터 설정, 장면을 불러온다. 세 이미지가 모두 같은 이전 검수 보고서가 있으면 먼저 보여 준다. **겹쳐 보기**에서 불투명도를 바꿔 자세와 여백을 비교한다.
- **검수 프롬프트 및 기준**과 **중점 검수 사항**을 확인한다. **검수만 실행** 또는 **다시 검수**는 이미지 자산 세 개와 검수 단계로 구성된 새 캔버스를 만든다. 이 경로에는 이미지 생성 단계가 없다.
- 새 장면에서 **생성 후 자동 검수**를 켜면 이미지가 완성된 뒤 검수도 실행한다. 기본값은 꺼짐이다. 검수는 결과, 마네킹, 외형 사진을 OpenAI에 전송하며 별도 비용이 발생할 수 있다. 보고서를 다시 열거나 이미지를 겹쳐 보는 작업은 검수 요청을 보내지 않는다. 검수 결과가 ‘수정 필요’여도 이미지가 자동으로 재생성되지는 않는다.

검수 프롬프트는 보이는 자세와 외형을 구분하고, 각 판정의 시각적 근거를 요구한다. ‘판단 불가’인 항목에는 가려진 부위나 식별이 어려운 이유, 필요한 추가 자료를 적는다. 정확한 신체 치수는 사진 검수의 종합 판정에서 제외한다.

키는 기본 자세의 머리부터 발바닥까지 잰다. 어깨너비는 몸통의 양쪽 어깨 기준점 사이 거리이며 팔의 바깥쪽 윤곽까지 포함하면 더 넓게 보일 수 있다. 가슴·밑가슴·허리·엉덩이 둘레는 자세를 바꾸기 전후에 같은 단면의 정점들을 따라 측정한다. 체중은 팔다리 두께를 조절하는 참고값으로 쓴다. 웹 테스트는 여섯 기본 자세와 비대칭 자세에서 치수를 검증한다.

#### 실행 계약과 게시

`image.pose_review@1`은 `result`, `pose`, `appearance` 포트에 서로 다른 `media.image.v1` 자산을 한 장씩 받는다. 연결을 만든 순서와 관계없이 생성 결과, 마네킹 포즈, 외형 사진 순으로 전달한다. `report` 출력은 `data.text.v1`이며 보고서의 자산 스키마는 `text.pose_review.v1`이다. 검수 단계는 한 번만 시도하며 응답이 끊겼을 때는 해당 캔버스의 실행 상태를 먼저 확인한다.

기존 계약을 교체할 필요는 없다. 기존 Workflow에 검수를 추가하려면 새 Draft에서 검수 노드를 연결한다. 게시 시 보고서를 기본 또는 보조 출력으로 지정해야 검수 단계가 실행 그래프에 포함된다. 생성 이미지와 보고서를 모두 쓰려면 두 출력을 함께 선언한다. 기존 게시 버전과 과거 실행에는 영향을 주지 않는다.

API 검증은 `tests/test_pose_review.py`, 웹 검증은 `npm run test:character-library --workspace apps/web`과 `npm run test:workflow-contract --workspace apps/web`에서 수행한다.
