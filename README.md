# Frameflow

레퍼런스 영상의 원본 자산을 생성 단계와 격리하고, 추상적인 영상 포맷만 구조화해 새로운 숏츠를 만드는 그래프 기반 AI 영상 제작 시스템입니다.

> **Source-available, noncommercial software.** Frameflow는 PolyForm Noncommercial License 1.0.0으로 제공됩니다. 개인 연구·학습·취미와 비영리 기관 사용은 허용되지만 상업적 사용에는 별도 서면 라이선스가 필요합니다. 비상업 제한 때문에 OSI 승인 오픈소스는 아닙니다.

현재 구현과 Canvas 사용법은 [`GUIDE.md`](./GUIDE.md)를 참고하세요.
오픈소스·셀프호스트·BYOK·데이터 이동 요구사항과 구현 순서는 [`docs/open-source-requirements.md`](./docs/open-source-requirements.md)를 참고하세요.

이 저장소는 실제 Google Cloud Provider와 로컬 FFmpeg 실행을 사용하는 실행 가능한 MVP입니다. 운영 기본 모드는 `live`이며 Google Cloud 프로젝트와 Application Default Credentials가 없으면 AI 생성·분석 Step이 명확히 실패합니다. 자동화 테스트만 명시적인 `fixture` 모드를 사용합니다.

## 현재 구현

- React Flow 기반 Generation Canvas
- URL 기반 분리 화면: Canvas·Image/Video Assets·Runs·Settings·Model Registry
- Settings의 Google/OpenAI/xAI Provider 연결 정보 DB 관리와 `.env` 최초 자동 이관
- Run 목록, Model Registry, Candidate Compare
- Workspace 카운트·통합 Run·모델 사용량·Format evidence를 실제 저장 데이터로 표시하는 UI
- PostgreSQL 기반 Canvas 문서 목록·자동 저장·localStorage 데이터 1회 이관
- `frameflow.package.v1` 기반 Canvas template export/import와 checksum·ZIP 안전 검증
- DB 기반 immutable Skill Definition/Version Registry와 `SKILL.md` 관리 UI
- `/imports` read-only mount를 사용하는 Skill·Asset Seed CLI
- FastAPI Reference·Format·Generation·Run·Artifact API
- Node Registry 기반 Workflow 작성·게시·실행 MCP server(stdio/Streamable HTTP)
- URL 정규화와 중복 감지, analysis-only 권한 강제
- Format 추출·변형·가중 병합과 필드별 Lineage
- 실행 전 그래프 확장량·비용·예산 검사
- 불변 Artifact와 NodeRun Attempt 이력
- Prompt·모델·입력·파라미터 Snapshot을 보존하는 단일 Experiment 실행 이력
- Gemini Image·Veo·Gemini-TTS 결과를 MinIO에 저장하고 Canvas에서 재생하는 실제 생성 경로
- 교체 가능한 Video Downloader Adapter(`yt-dlp` 기본)를 통한 Canvas URL 업로드 Artifact와 FFmpeg 기반 Video Editor·오디오 교체·드래그 자막 배치·승인 후 이어지는 하드 자막 최종 렌더·ffprobe QC
- Canvas `Video Reference Analyzer` composite 노드의 STT·음악 구간/선택적 Demucs 2-stem·컷·액션·화면 자막 위치 변화·효과음 타임라인과 `reference.decomposition.v1` Artifact
- `curl_cffi` Chrome impersonation, 제한 재시도, 성공한 메타데이터 재사용을 이용한 TikTok TLS/JS 챌린지 대응
- Asset Library 비디오 seek·현재 프레임 캡처와 원본 Video → Image Artifact lineage
- Images의 브라우저 Canvas 수동 편집과 Nano Banana/GPT Image 자연어 편집, 원본을 보존하는 파생 Image Artifact lineage
- 정규화된 `artifact_edges`, 양방향 Lineage API·그래프·Before/After·생성 Prompt/모델 상세
- Google/OpenAI 모델 선택형 Prompt 장면 검색·후보 seek/캡처
- `memory`·`minio`·`r2`·`s3`로 교체 가능한 S3 호환 Storage Provider
- Artifact SHA-256·Object Key·MIME·크기 보존과 Signed GET/PUT URL
- 동일 요청 해시 캐시와 노드별 Baseline 지정
- Retry·Regenerate·Fork·Candidate Select API
- SSE Run Event 스트림과 사용자 선택 후 재개
- Canvas DAG Run·NodeRun 영속화, 독립 노드 병렬 Worker 실행과 SSE 실시간 상태 복구
- 실제 Google Provider request hash와 Veo operation submit/poll·결과 다운로드
- Google Gen AI SDK 기반 Structured Output·Gemini Image·Veo·Gemini-TTS 운영 Adapter
- OpenAI Responses API·ChatGPT Latest·GPT-5.6·GPT Image 2·GPT-4o Mini TTS Provider
- xAI Responses API·Grok 4.6 Text Provider
- Translate Video의 Chirp 3 STT → Gemini 세그먼트 번역 → Gemini-TTS → FFmpeg Mux 파이프라인
- Temporal Workflow/Activity/Signal Worker와 `EXECUTION_BACKEND` 전환
- yt-dlp Ingest Adapter의 권리 승인 Gate, DNS 기반 SSRF 차단과 취소
- FFmpeg 세로형 렌더, ffprobe 기반 기본 QC, Provenance Manifest
- PostgreSQL/Temporal/MinIO 로컬 Compose
- GCS 버킷과 Reference/Generation 서비스 계정 분리 Terraform

## 빠른 시작

필요 조건은 Node.js 22+, Python 3.11+, FFmpeg, Docker입니다.

```bash
cp .env.example .env
make up
```

- Web: <http://localhost:3001>
- API: <http://localhost:8000/docs>
- 종료: `make down` — 데이터 Volume은 보존됩니다.
- 상태/로그: `make ps`, `make logs`

기본적으로 모든 포트는 `127.0.0.1`에만 바인딩됩니다. 인증 Reverse Proxy 없이 `FRAMEFLOW_BIND_ADDRESS=0.0.0.0`으로 변경하지 마세요.

소스 기반 개별 개발 환경은 `make setup`, `make dev-api`, `make dev-web`을 사용합니다.

터미널 두 개에서 실행합니다.

```bash
make dev-api
make dev-web
```

`make dev-api`는 로컬 MinIO를 먼저 시작하고 Alembic Migration을 적용한 뒤 API를 실행합니다. 필요한 Bucket은 API 시작 시 자동 생성합니다.

MCP server는 로컬 stdio 또는 별도 Streamable HTTP endpoint로 실행할 수 있습니다.

```bash
# MCP host가 subprocess로 실행
cd apps/api && ../../.venv/bin/python -m app.mcp_server --transport stdio

# 로컬 HTTP: http://127.0.0.1:8001/mcp
make dev-mcp
```

지원 Tool, Workflow 작성 계약과 보안 범위는 [`docs/mcp-server.md`](docs/mcp-server.md)를 참고하세요.

Web은 3000번부터 사용 가능한 포트를 자동으로 선택합니다. 시작 포트를 직접 지정하려면
`WEB_PORT=3100 make dev-web`을 사용합니다. API 포트를 바꿔야 할 때는
`API_PORT=8100 make dev-api`로 실행한 다음 Web도
`NEXT_PUBLIC_API_BASE_URL=http://localhost:8100 make dev-web`로 실행합니다.

- Web: 실행 로그에 표시되는 URL (기본값 <http://localhost:3000>)
- API 문서: <http://localhost:8000/docs>
- API 상태: <http://localhost:8000/health>

### YouTube 계정 연결

사이드바의 **YouTube → 내 채널**(`/youtube`)에서 본인 채널의 구독자와 조회수를 확인하고, 올린 영상을 검색해 제목·설명·공개 범위를 수정할 수 있습니다.
**Settings → YouTube 계정**(`/settings#youtube-accounts`)에서 계정을 추가하거나 개별 연결을 해제합니다.
**YouTube** 메뉴에서는 오른쪽 위 채널명을 눌러 관리할 채널을 전환합니다.
영상 링크 보관, 새 영상 생성, 내 채널 업로드도 지원합니다.
처음 사용할 때는 [Google Cloud에서 YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com)를 켜고
[웹 애플리케이션용 OAuth 클라이언트](https://console.cloud.google.com/auth/clients)를 만드세요.
API 기본 포트를 쓰면 승인된 리디렉션 URI는 `http://localhost:8000/youtube/callback`입니다.
프로젝트 `.env`에 `YOUTUBE_CLIENT_ID`와 `YOUTUBE_CLIENT_SECRET`을 설정한 뒤
`docker compose up -d --no-deps api`로 적용합니다.
[세부 설정, 권한, 데이터 보관과 검증 절차](docs/youtube.md)를 참고하세요.

### Google Fonts 자막 폰트

등록 폰트 목록은 `/fonts/page`에서 서버 검색·태그·언어 필터를 적용한 뒤 설정 화면 12개, 자막 선택창 36개씩 받습니다. 개수와 필터 선택지는 `/fonts/facets`로 별도 집계하므로 페이지에 없는 폰트도 검색됩니다. 검색 변경 시 이전 요청은 취소하며, 미리보기용 폰트는 페이지를 떠나면 해제합니다. 자막 편집기는 문서에서 참조하는 Font ID만 `/fonts/selected`로 불러오고, 과거 문서의 보관된 폰트도 그대로 조회합니다. Google/눈누 카탈로그에는 해당 페이지의 등록 여부만 반환합니다. 기존 `/fonts` 전체 조회는 관리 스크립트 호환용이며 웹 화면에서 호출하지 않습니다.

**렌더링 언어** 필터는 수정 가능한 태그와 별도로 실제 폰트의 Unicode `cmap`과 `maxp`를 검사합니다. 한국어·영어·일본어·중국어 등 42개 언어의 고정된 기본 문자표(Fontconfig 2.15.0 orthography + 미리보기 문구에 필요한 문자)를 모두 포함한 폰트만 기본으로 표시합니다. **일부 문자 지원 포함**은 기준 문자의 50% 이상을 포함한 폰트까지 보여주며 카드에 실제 지원 문자 수를 표시합니다. 이 판정은 모든 희귀 문자나 복잡한 조합의 완전한 렌더링을 보장하지 않습니다. 선택한 언어로 미리보기가 바뀌고 Caption Designer의 등록 글꼴 선택창에서도 같은 필터를 사용합니다.

언어 분석은 파일 SHA-256과 기준표 revision에 연결된 검색용 metadata이며, 태그 편집이나 렌더링 프로필 변경으로 판정이 바뀌지 않습니다. 새 파일은 등록할 때 자동으로 분석합니다. 기존 파일은 `docker compose exec -T api python - --workers 24 < scripts/backfill-font-languages.py`로 분석하며 완료된 결과를 재사용합니다. 저장소의 부분 읽기와 ETag·테이블 체크섬 검증을 사용하고, 필요한 경우에만 전체 파일 hash 검증으로 전환합니다. 폰트 파일·Caption Snapshot은 수정하지 않습니다. 기준표의 생성 도구와 출처 라이선스는 `scripts/generate-font-language-catalog.py`, `app/font_languages.LICENSE`에 있습니다.

등록된 폰트는 이름·별칭·특징 태그로 검색할 수 있습니다. `한글 손글씨`, `고딕 700`처럼 여러 단어를 입력하면 모든 조건에 맞는 폰트만 표시합니다. 눈누의 형태·특징 태그, Google의 공식 분류와 지원 언어, 폰트 파일의 문자·굵기·고정폭 정보를 자동으로 저장하며 태그를 직접 편집할 수도 있습니다. 태그와 카탈로그 별칭은 검색용 metadata로, 파일·렌더링 프로필·기존 자막 Snapshot에 영향을 주지 않습니다. 목록은 페이지당 12개 미리보기만 불러오며 Caption Designer에서도 태그 검색과 페이지 나누기를 제공합니다. 외부 카탈로그는 **폰트 더 찾기**에서 엽니다.

전체 카탈로그 등록은 저장소 루트에서 `.venv/bin/python scripts/import-font-catalogs.py --output output/font-catalog-import --workers 8 --noonnu-workers 4`로 실행할 수 있습니다. 화면과 같은 import API를 호출하며 스타일별 결과를 원자적으로 저장합니다. 같은 출력 디렉터리로 다시 실행하면 완료한 항목을 재사용하고, `--retry-errors`는 실패한 항목만 다시 시도합니다. 눈누 요청은 전체 작업에서 초당 1회 이하로 시작하며 사용 범위가 제한된 항목은 별도 기록합니다. 중복 파일은 SHA-256으로 재사용하면서 두 카탈로그의 이름·태그를 보존합니다.

`/settings/fonts`에서 Google Fonts 전체 목록을 이름으로 검색하고, 한글 지원 필터와 스타일 미리보기로 선택한 뒤 **다운로드 · 적용**을 누릅니다. Caption Designer의 글꼴 선택창에서도 전체 Google Fonts를 검색할 수 있으며, **선택 · 적용**하면 필요한 굵기의 파일을 자동 등록하고 선택한 텍스트에 적용합니다. 선택창을 닫으면 완료 중인 다운로드가 자막을 변경하지 않습니다. 선택한 굵기/스타일의 전체 TTF/OTF를 기존 Font Registry에 저장하므로 서버 렌더러도 같은 파일을 사용하며, 기존 자막의 폰트 Snapshot과 Node 계약은 바뀌지 않습니다.

별도 API 키는 필요하지 않습니다. 서버는 Google Fonts의 공개 웹 카탈로그(`fonts.google.com/metadata/fonts`, 6시간 메모리 캐시)와 CSS2 API, `fonts.gstatic.com`에 접근해야 하며, 브라우저는 미리보기용 Google Fonts CSS를 사용합니다. 공개 웹 카탈로그는 버전이 보장되는 Developer API가 아니므로 응답 형식 변경 시 `app/google_fonts.py` 어댑터를 갱신해야 합니다. 원본 파일의 라이선스/저작권 정보와 다운로드 출처를 Artifact에 보존하며 동일 파일은 SHA-256 기준으로 중복 등록하지 않습니다.

Google의 기본 CSS 경로에 없는 굵기는 공식 다운로드 manifest의 전체 가변 폰트에서 고정합니다. CSS와 오래된 파일의 내부 굵기가 다른 경우 공식 CSS 굵기에 맞춰 metadata만 보정하며 원본 hash와 변환 이력을 보존합니다. 완전한 한글 장식체의 대용량 원본을 지원하기 위해 개별 파일 한도는 96 MiB입니다. 눈누 WOFF에 family 이름이 누락된 경우에는 제작사가 제공한 CSS의 family로 누락된 이름만 복원하며, 일부 글자만 포함된 미리보기 파일은 원본 TTF/OTF 경로를 찾아야 합니다.

등록된 Font Artifact는 API가 원본 바이트를 직접 전달하므로 R2/MinIO의 브라우저 CORS 설정에 의존하지 않습니다. 편집기는 현재 문서에서 사용하는 파일과 사용자가 선택한 파일만 로드합니다.

### 눈누 자막 폰트

자막 렌더러는 저장된 폰트 바이트의 렌더링용 family 이름을 사용합니다. 표시용 이름이 다른 폰트도 대체 글꼴로 바뀌지 않으며, 과거 Font/Caption Snapshot은 수정하지 않습니다.

같은 설정 화면과 자막 글꼴 선택창의 **눈누** 탭에서 무료 폰트를 검색합니다. **스타일 선택**에서 굵기, 영상·웹사이트·서버 탑재 허용 범위와 원본 라이선스를 확인하고 다운로드/적용할 수 있습니다. 지원되는 전체 WOFF/WOFF2 파일은 글리프와 이름을 유지한 TTF/OTF로 변환하고 출처·원본 hash·변환 revision·라이선스를 Font Artifact에 보존합니다. 폰트 파일은 선택했을 때 등록되며 기존 Node/CaptionDocument 계약과 과거 Snapshot은 유지됩니다.

눈누의 공개 목록 JSON과 상세 HTML을 `app/noonnu_fonts.py`에서 읽고 최대 128개 응답을 10분 동안 캐시합니다. 가져오기 직전에 상세 사용 범위를 다시 확인합니다. Google Fonts/제작사 CSS, 프로토콜 생략 주소와 한글·공백 파일명을 해석하며, 가변 폰트는 선택한 굵기와 나머지 축의 기본값을 고정한 파일로 저장합니다. 분할 웹폰트는 일부 글자 파일을 임의로 등록하지 않고 확인된 전체 파일을 사용합니다.

2026-10-03 눈누 무료 목록 1,188종의 상세 페이지와 제작사 링크를 전수 조사했습니다. 검증된 파일 주소·스타일·출처·확인 시점은 `app/noonnu_sources.v1.json`에 보관합니다. 오래된 Google Early Access 주소는 Google 공식 저장소의 해당 원본으로 보완하고, 제작사 ZIP은 확인된 항목만 메모리에서 읽습니다. ZIP 경로·크기·리다이렉트의 공개 IP를 검증하며 다운로드 URL을 클라이언트에서 받지 않습니다. 기존 Font Artifact와 자막 Snapshot을 변경하지 않습니다.

조사·파일 응답 검증·예외 파일 분석·카탈로그 생성 도구는 `scripts/audit-noonnu-fonts.py`, `scripts/verify-noonnu-sources.py`, `scripts/repair-noonnu-source-records.py`, `scripts/build-noonnu-source-catalog.py`입니다. 조사 기록은 `output/noonnu-source-audit-20261003/`에 체크포인트로 저장하며 완료된 방문을 재사용하고 요청 제한에는 지연 재시도합니다. 인기순 페이지 순위가 변해 누락되지 않도록 이름순으로 전체 개수를 대조합니다. 결과 HTML/JSON에는 제작사 페이지의 접속 오류와 별도로 확인된 다운로드 경로를 구분합니다.

다운로드 경로 확인과 사용 허가는 별개입니다. 유료 마켓과 조건부/불명확한 서버 탑재는 자동 등록하지 않으며 원본 라이선스와 확인된 파일 링크를 표시합니다. 원본 TTF/OTF를 직접 업로드할 수도 있습니다. 사이트 형식 변경은 어댑터 수정이 필요하며 API 키는 사용하지 않습니다.

Web 화면 경로는 `/canvases`, `/canvases/{id}`, `/workflows`, `/workflows/{id}`, `/asset/images`,
`/asset/videos`, `/runs`, `/settings`, `/settings/models`로 분리되어 있습니다.

API를 실행하지 않아도 Canvas 그래프 편집은 가능하지만 생성·미디어 편집 노드 실행, 업로드 Artifact, 실행 이력은 API가 필요합니다. API가 연결되면 상단에 `API connected`가 표시되고 Reference Metadata Inspect 및 Experiment 계약을 사용합니다.

Experiment의 이미지·영상·음성은 각각 Gemini Image, Veo, Gemini-TTS에서 생성되고 MinIO에 불변 Artifact로 저장됩니다. `GENERATION_PROVIDER_MODE=fixture`는 자동화 테스트에서만 사용합니다.

전체 로컬 서비스는 다음 명령으로 실행할 수 있습니다.

```bash
docker compose up --build
```

- Web: <http://localhost:3001>
- API 문서: <http://localhost:8000/docs>
- Temporal UI: <http://localhost:8081>
- MinIO Console: <http://localhost:9001>

Compose의 호스트 포트는 `.env`에서 `WEB_PORT`, `API_PORT`, `POSTGRES_PORT`,
`TEMPORAL_PORT`, `TEMPORAL_UI_PORT`, `MINIO_PORT`, `MINIO_CONSOLE_PORT`로 변경할 수 있습니다.

신뢰할 로컬 데이터를 먼저 등록하려면 전용 import directory를 사용합니다.

```bash
# Host 개발 환경
IMPORT_ROOT=/absolute/path/to/skills make seed-skills
IMPORT_ROOT=/absolute/path/to/assets make seed-assets

# Compose 환경: FRAMEFLOW_IMPORTS_DIR가 read-only /imports로 mount됨
docker compose run --rm api python -m app.seed skills --root /imports --dry-run
docker compose run --rm api python -m app.seed assets --root /imports
```

Skill directory는 `<skill-id>/SKILL.md` 구조만 등록합니다. Seed CLI는 symlink, hidden file, root 이탈, 허용되지 않은 MIME과 250 MB 초과 파일을 거부하며 Asset은 SHA-256으로 중복 제거합니다. 일반 HTTP API는 서버의 임의 로컬 경로를 읽지 않습니다.

## 검증

```bash
make check
make security-deps
make security-secrets
```

전체 Git 이력 Secret 검사, 해시가 고정된 Python 의존성, npm/Python 취약점 검사,
컨테이너 검사와 SBOM 생성 정책은 [`docs/security-automation.md`](./docs/security-automation.md)를 참고하세요.

개별 명령:

```bash
npm run lint
npm run typecheck
npm run build
cd apps/api && ../../.venv/bin/pytest -q
cd apps/worker && ../../.venv/bin/pytest -q
```

Worker 테스트는 실제 FFmpeg로 9:16 MP4를 생성한 후 해상도, 길이, 오디오, 픽셀 포맷과 재생 가능 여부를 ffprobe로 검사합니다.

## 구조

```text
apps/
  web/       Next.js, React Flow, Zustand UI
  api/       FastAPI control plane and local/Temporal execution engine
  worker/    FFmpeg/ffprobe render and QC contracts
packages/
  schemas/   FormatCore, GenerationSpec, Timeline JSON Schema
infra/
  terraform/ GCS, IAM separation, Cloud SQL foundations
docs/
  adr/       Architecture decisions
```

```text
Reference bucket ──▶ Reference Analyzer ──▶ FormatProfile bucket
       ▲                                          │
       │ no access from generation worker         ▼
       └─────────────────────────────── Generation Worker
                                                  │
                         Images · Clips · Voice · Timeline · Final MP4
```

PostgreSQL이 사용자에게 보이는 상태의 기준입니다. 일반 Generation Run과 Canvas DAG Run 모두 Local Worker와 Temporal Activity가 같은 실제 NodeRun/Experiment/Artifact 실행 계약을 사용합니다. 브라우저는 실행을 직접 수행하지 않고 Canvas Run을 생성한 뒤 SSE 상태를 구독합니다.

## 실제 Google Provider 연결

Image, Voiceover, LLM과 Script는 Google 또는 OpenAI Provider를 선택할 수 있고, Video·Format extraction·Speech Subtitle·Translate Video는 실제 Google Cloud API를 사용합니다. Google AI 연결은 Settings에 등록한 Service Account JSON만 사용합니다. 프로젝트 ID는 JSON에서 가져오며 Gemini·Veo는 Vertex AI, Chirp 3 자막은 Speech-to-Text V2에서 같은 Service Account로 인증합니다. API key와 사용자 ADC 파일 경로는 Google Provider 인증에 사용하지 않습니다. Translate Video는 현재 60초 이하를 지원하며 Transcript, 번역문, WAV, SRT와 최종 MP4를 각각 불변 Artifact로 저장합니다.

Service Account에는 사용하는 API를 활성화한 뒤 최소한 Vertex AI User(`roles/aiplatform.user`)와 Cloud Speech Client(`roles/speech.client`)를 부여합니다. Veo 결과를 GCS에 저장하면 대상 버킷에 필요한 Object 권한도 별도로 제한해 부여합니다.

Provider별 인증 방식과 최소 권한은 [`docs/provider-auth-roles.md`](docs/provider-auth-roles.md)를 참고하세요.

Canvas의 Image, Voiceover, LLM Assistant와 Script 노드는 모델 선택에서 OpenAI를 선택할 수 있습니다. Voiceover는 Vertex AI의 Gemini 2.5 Flash TTS, Gemini 3.1 Flash TTS Preview, Gemini 2.5 Pro TTS와 OpenAI GPT-4o Mini TTS, TTS-1, TTS-1 HD를 지원합니다. `OPENAI_API_KEY`를 설정하면 Responses API의 GPT-5.6/ChatGPT Latest, GPT Image 2와 OpenAI TTS 모델이 활성화됩니다. Video Generator는 Vertex AI의 Veo를 사용합니다.

ChatGPT 또는 Claude 구독은 API Provider와 분리된 `Local Subscription Agent` Node에서 사용합니다. 이 Node는 빈 임시 작업 디렉터리에서 도구를 비활성화하거나 read-only로 제한한 로컬 Codex/Claude Code CLI를 실행하고 Text Artifact를 반환합니다.

1. 로컬 실행은 API와 Worker 호스트에 `codex`, `claude` CLI가 설치되어 있어야 합니다.
2. ChatGPT: Settings → OpenAI → `ChatGPT OAuth`를 선택하고 실행 호스트에서 `codex login --device-auth`를 완료합니다.
3. Claude: 호스트에서 `claude setup-token`을 실행하고 Settings → Claude → `Setup token`에 발급 토큰을 저장합니다.
4. Canvas에서 Prompt → `Local Subscription Agent`를 연결하고 ChatGPT 또는 Claude Code 모델을 선택합니다.

Compose 이미지는 두 CLI를 포함합니다. `docker compose run --rm api codex login --device-auth`로 로그인하면 세션이 `FRAMEFLOW_CODEX_AUTH_DIR`에 영속화되어 API와 Temporal Worker가 함께 사용합니다. Claude setup token은 Settings DB에 write-only로 저장되어 Worker 실행 직전에 `CLAUDE_CODE_OAUTH_TOKEN`으로 주입됩니다.

xAI Grok는 Settings → xAI에서 `XAI_API_KEY`를 등록한 뒤 기존 LLM Assistant, Skill Executor 또는 Script Generator의 Provider에서 `xAI`를 선택해 실행합니다. 신규 Draft Node는 xAI model family를 추가한 `@2` 계약을 사용하고, 기존 `@1` WorkflowVersion과 Draft는 그대로 유지합니다. 논리 별칭 `xai.text.quality`는 Run 시점의 `grok-4.6`으로 Snapshot하며 xAI가 권장하는 `prompt_cache_key`에는 Node request hash를 사용합니다. Imagine 이미지·영상 API는 텍스트 출력 계약과 다르므로 이 생성 인터페이스에 포함하지 않습니다.

1. `.env.example`을 `.env`로 복사합니다.
2. `GOOGLE_CLOUD_PROJECT`, `GOOGLE_CLOUD_LOCATION`, 인증 방식을 설정합니다. API 최초 시작 시 Google/OpenAI/xAI 연결 값이 `provider_settings` 테이블로 자동 이관됩니다.
3. `GENERATION_PROVIDER_MODE`, `REFERENCE_PROVIDER_MODE`, `FORMAT_PROVIDER_MODE`, `SUBTITLE_ALIGNMENT_MODE`, `REFERENCE_ANALYSIS_MODE`가 `live`인지 확인하고 `VIDEO_DOWNLOADER_PROVIDER=yt-dlp`를 설정합니다. 음악 stem이 필요하면 `REFERENCE_AUDIO_SEPARATOR=demucs`와 `demucs` 실행 파일도 준비합니다.
4. Provider 결과를 반환하기 전에 `provider_request_id`, `provider_operation_id`, `request_hash`를 NodeRun에 저장합니다.
5. video operation은 제출과 완료를 분리하고 Reconciler가 operation ID로 재연결하게 합니다.

이관 이후 Provider 값은 `/settings`에서 관리하며 DB 값이 `.env`보다 우선합니다. OpenAI API Provider는 `OPENAI_API_KEY`와 필요에 따라 `OPENAI_BASE_URL`, `OPENAI_ORG_ID`, `OPENAI_PROJECT_ID`를 사용하고 xAI Grok는 `XAI_API_KEY`를 사용합니다. 로컬 구독 실행은 `CODEX_EXECUTABLE`, `CODEX_HOME`, `CLAUDE_CODE_EXECUTABLE`, `CLAUDE_CODE_OAUTH_TOKEN`을 사용합니다. fal.ai 연결은 서버 전용 `FAL_KEY`를 사용합니다.

Workflow에는 실제 모델 ID를 넣지 않습니다. 논리적 별칭만 사용하고 Run 생성 시점에 정확한 모델 ID를 Snapshot합니다.

## Storage Provider 전환

기본 로컬 Provider는 `minio`입니다. API는 시작할 때 필요한 버킷을 만들고, Artifact 본문을 저장한 뒤 DB에는 S3 URI, SHA-256, Bucket, Object Key, MIME과 크기를 기록합니다. Canvas에는 안정적인 Artifact Content URL을 전달하고, API가 요청마다 짧은 수명의 Signed GET URL로 연결합니다.

지원 Provider:

- `minio`: 로컬 Compose와 로컬 개발 기본값
- `r2`: Cloudflare R2 S3 API
- `s3`: 기타 S3 호환 저장소
- `memory`: 자동화 테스트 전용

R2로 바꿀 때는 `STORAGE_PROVIDER=r2`, `R2_ACCOUNT_ID`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`를 설정하고 버킷을 미리 생성합니다. 자세한 변수는 [`.env.example`](./.env.example)에 있습니다.

## 보안 기준

- Reference 원본은 분석 전용 버킷에 저장합니다.
- `analysis_only`와 `unknown`은 요청값과 무관하게 생성 입력 권한이 `false`로 강제됩니다.
- Generation Worker에는 Reference 원본 버킷 IAM Binding이 없습니다.
- URL Ingest는 HTTP(S)만 허용하고 localhost를 차단합니다. 운영 Adapter에서는 전체 사설 IP 대역과 Redirect도 검사해야 합니다.
- 외부 프로세스는 shell 문자열 없이 인자 배열로 실행합니다.
- Artifact는 덮어쓰지 않고 새 ID와 Hash를 발급합니다.

## 운영 전 남은 외부 설정

소스 코드 밖의 고객 환경 값은 자동 완성할 수 없습니다. 운영 전 다음 항목을 채워야 합니다.

- Google Cloud 프로젝트·결제·Quota·Region
- Temporal Cloud Namespace와 인증서
- 실제 GCS Signed URL signer
- YouTube Data API와 권리 확인 UX의 법무 승인 문구
- Gemini/Veo/TTS/STT Provider Adapter 자격증명
- Cloud Run/GKE 이미지 Registry와 배포 환경 변수
- Sentry DSN과 OpenTelemetry Exporter

외부 자격증명 없이 검증할 때는 테스트 스위트가 격리된 `fixture` Provider를 사용합니다. 애플리케이션 실행은 실데이터 모드에서 가짜 결과로 폴백하지 않습니다.

## Terraform

`infra/terraform`은 GCS, 분리된 서비스 계정과 Cloud SQL 기반만 준비합니다. Web/API/Worker 운영 배포는 아직 포함하지 않습니다.

```bash
cp infra/terraform/environments/dev.tfvars.example infra/terraform/environments/dev.tfvars
export TF_VAR_database_password='replace-with-a-generated-secret'
make tf-plan TF_ENV=dev
make tf-apply TF_ENV=dev
```

자세한 내용은 [`infra/terraform/README.md`](./infra/terraform/README.md)를 참고하세요.

## License

Copyright 2026 geusan. PolyForm Noncommercial License 1.0.0. 상업적 이용 문의는 저장소 소유자에게 별도 라이선스를 요청하세요.
