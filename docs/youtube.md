# YouTube 메뉴

Frameflow의 `/youtube`는 본인 YouTube 채널을 관리하는 화면이다. 계정 연결, 영상 정보 수정과 업로드는 사용자가 화면에서 요청할 때만 실행한다. Canvas와 Workflow를 다시 실행해도 업로드되지 않는다.

## 최초 설정

1. [Google Cloud](https://console.cloud.google.com/apis/library/youtube.googleapis.com)에서 YouTube Data API v3를 사용 설정한다. Google Auth Platform에서 앱의 동의 화면을 구성한다. 테스트 중인 외부 앱이라면 사용할 Google 계정을 테스트 사용자에 등록한다.
2. [클라이언트](https://console.cloud.google.com/auth/clients)에서 웹 애플리케이션용 OAuth 클라이언트를 만든다. 승인된 리디렉션 URI로 `http://localhost:8000/youtube/callback`을 등록한다. API 주소가 다르면 **YouTube 계정 연결** 창에 표시된 주소를 그대로 등록한다.
3. 루트 `.env`에 `YOUTUBE_CLIENT_ID`와 `YOUTUBE_CLIENT_SECRET`을 입력한다. 시크릿은 API에서만 읽는다. 웹에 공개되는 환경 변수, Canvas, 프롬프트에는 넣지 않는다.
4. Docker Compose에서는 `docker compose up -d --no-deps api`를 실행한다. 소스 개발 환경에서는 `make dev-api`를 다시 시작한다. API가 시작될 때 Alembic 0021까지 적용한다. 기존 단일 계정의 연결과 만료일은 유지된다.
5. 사이드바 **Settings → YouTube 계정 → 계정 추가 → Google에서 계속**을 선택한다. 채널 조회, 영상 정보 수정과 업로드 권한에 동의한다. 인증 후 설정의 계정 목록에서 연결을 확인하고 **채널 관리**로 이동한다. **YouTube · 참고 영상 가져오기**의 쿠키 설정은 별도 기능이다.

`YOUTUBE_WEB_ORIGIN`은 웹 주소와 포트까지 일치해야 한다. 기본값은 `http://localhost:${WEB_PORT}`이다. 개발 서버가 다른 포트에서 시작됐다면 실제 주소로 설정하고 API를 다시 시작한다. API의 `API_PUBLIC_BASE_URL`과 웹의 `NEXT_PUBLIC_API_BASE_URL`도 동일한 외부 API 주소를 가리켜야 한다. 웹과 API에 같은 사이트의 주소를 사용한다. 로컬에서 `localhost`와 `127.0.0.1`을 섞으면 인증 쿠키가 전송되지 않을 수 있다. 프록시를 쓰면 HTTPS로 보호하고 콜백 쿼리를 로그에서 제외한다.

## 내 채널 관리

- **내 채널**에서 연결한 채널명과 핸들, 구독자, 총 조회수, 공개 영상 수를 확인한다. 제공되지 않은 수치는 대시로 표시한다.
- **내가 올린 영상**은 [본인 채널](https://developers.google.com/youtube/v3/docs/channels/list)의 [업로드 재생목록](https://developers.google.com/youtube/v3/docs/playlistItems/list)을 25개씩 읽고 [영상 정보](https://developers.google.com/youtube/v3/docs/videos/list)를 조회한다. 비공개와 일부 공개도 포함한다. 키워드 검색은 내 채널에서 실행하고 공개 범위 필터는 현재 페이지에 적용한다. 북마크를 누르면 브라우저 보관함에 링크가 저장된다.
- **수정**에서 제목, 설명과 공개 범위를 확인한 후 저장하면 [YouTube 영상 정보](https://developers.google.com/youtube/v3/docs/videos/update)에 적용된다. 서버는 연결된 채널과 영상 소유자를 다시 확인한다. 편집 중 다른 곳에서 제목, 설명, 공개 범위나 예약 시각이 바뀌었다면 목록을 새로고침하고 다시 편집한다. 예약된 영상의 공개 설정은 [YouTube Studio](https://studio.youtube.com)에서 변경한다.

## 여러 계정 관리

1. 설정 상단의 **YouTube 계정**(`/settings#youtube-accounts`)에서 **계정 추가**를 누른다. Google에서 다른 계정이나 채널을 선택하고 접근을 허용한다. 성공하면 기존 연결을 유지하면서 새 채널을 선택한다. 같은 채널로 다시 인증하면 해당 채널의 인증 정보가 갱신된다. 인증을 취소해도 기존 연결이 유지된다.
2. **YouTube** 메뉴에서 오른쪽 위 채널명을 누르면 이 브라우저에 연결된 계정이 표시된다. 채널명과 핸들을 확인하고 **전환**을 누른다. 선택은 새로고침 후에도 유지되며, 연결이 유효한 동안 다시 로그인할 필요가 없다.
3. 업로드 준비 화면의 **채널 변경**으로도 전환할 수 있다. 연결된 채널끼리 전환하면 제목과 설명은 유지하고 공개 범위를 비공개로 되돌린다. 업로드 권한을 다시 확인해야 한다. 업로드할 영상을 선택한 뒤 **YouTube 계정 설정**으로 이동해 계정을 연결하면 선택한 영상의 업로드 준비 화면으로 돌아간다. 인증 화면을 거치면 작성 중이던 입력값은 초기화된다.
4. 같은 브라우저의 여러 탭은 선택된 채널을 공유한다. 다른 탭에서 변경했다면 **계정 새로고침**을 누른다. 화면과 서버의 선택이 다르면 영상 수정과 업로드를 거부한다. 작업 영상과 브라우저 보관함은 채널 간에 공유한다.
5. **Settings → YouTube 계정**에서 해당 채널 옆 **연결 해제**를 누르고 대상을 확인한다. 사용 중인 채널을 해제하면 최근에 선택한 다른 채널로 돌아간다. 마지막 채널을 해제하면 브라우저 세션 쿠키도 삭제한다.

## 영상 제작과 업로드

- **영상 찾기**에서 키워드, 정렬 방법, 검색 범위(전체 또는 내 채널)를 고른다. 일반 영상과 Shorts의 링크를 직접 붙여 넣어도 된다. 링크 열기와 보관에는 로그인할 필요가 없다.
- **보관함**은 이 브라우저에 직접 선택한 영상 ID만 저장한다. 원본은 YouTube에서 연다. 연결되어 있을 때 제목과 채널 등은 API에서 다시 조회한다. 저장 해제로 개별 삭제할 수 있다. 계정을 바꿔도 이 브라우저의 보관함은 유지되므로 공용 기기에서는 링크도 지운다.
- **참고해 만들기**로 영상 링크를 옆에 두고 새로 만들 장면을 직접 쓴다. **영상 생성**은 기존 `prompt.input@1`과 `video.generate@1`으로 새 Canvas를 저장한 뒤 그 revision으로 실행한다. 프롬프트만 모델에 전달한다. 실제 모델 호출에는 별도의 Google 생성 설정이 필요하고 사용료가 발생할 수 있다. 결과는 Videos와 캔버스에 남는다.
- **업로드**에서 생성 결과, 기존 작업 영상 또는 직접 추가한 파일을 선택한다. 제목, 설명, 공개 범위, 아동용 여부, 사실적인 합성 콘텐츠 여부와 권리를 확인한다. 기본은 비공개이며 구독자 알림은 보내지 않는다. **YouTube에 업로드**를 누르고 대상 채널과 설정을 한 번 더 확인하면 전송을 시작한다.
- 서버는 선택한 Video 또는 FinalVideo 파일을 저장소에서 스트리밍한다. 외부 링크로 가져온 원본은 업로드 대상에서 제외한다. 업로드가 끝나면 YouTube가 반환한 영상 링크와 공개 상태를 확인한다. 전송 중 연결이 끊기면 자동으로 재제출하지 않는다. 다시 시도하기 전에 [YouTube Studio](https://studio.youtube.com)에서 중복 여부를 확인한다.

## 캔버스에서 고른 영상만 업로드 목록에 모으기

1. 캔버스에서 실행에 성공한 영상 노드를 선택한다. 오른쪽 패널 또는 노드 상세의 **UI → 영상 폴더 → 폴더에 추가**에서 기존 폴더를 고른다. 처음에는 **새 폴더 만들기**에서 이름을 입력하고 **만들고 추가**를 누른다.
2. **YouTube → 업로드**에서 검색창 옆 **모든 영상**을 열어 해당 폴더를 고른다. 영상 카드의 폴더 라벨을 눌러도 된다. 검색은 선택한 폴더 안에서 적용되고, 업로드 준비에서 **다른 영상 선택**으로 돌아오면 폴더가 유지된다.
3. 폴더는 **Videos → 모음**과 공유한다. 한 영상을 여러 폴더에 추가할 수 있다. 캔버스에서 라벨의 ×를 누르면 그 폴더에서만 빠진다. 보관한 영상과 업로드 대상에서 제외된 원본은 폴더에 담아도 업로드 목록에 표시되지 않는다.

선택한 영상 파일에만 분류가 적용된다. 같은 노드를 다시 실행해 새 영상이 만들어지면 별도로 선택해야 한다. 폴더 변경은 파일, 워크플로우 설정과 실행 기록을 유지하며 YouTube로 전송하지 않는다.

## 권한과 보관

[Google OAuth 웹 서버 흐름](https://developers.google.com/identity/protocols/oauth2/web-server)으로 `youtube.force-ssl` 권한을 요청한다. 이 권한은 동영상 수정 및 삭제까지 허용하지만 이 메뉴는 영상 삭제 기능을 제공하지 않는다. 기존 조회·업로드 전용 연결은 영상을 수정하기 전에 다시 연결해야 한다. 기존 Settings의 영상 가져오기용 로그인 쿠키와 독립적이다. 브라우저에는 HttpOnly 세션 식별자를 전달한다. 서버는 채널 정보와 토큰을 OAuth 시크릿을 이용해 암호화하고 세션 식별자의 해시로 조회한다. 각 채널을 연결한 날부터 30일이 지나면 해당 연결을 사용할 수 없으며 YouTube 상태 조회 시 만료된 기록을 정리한다. Google에서 권한을 취소하거나 클라이언트 시크릿을 교체하면 다시 연결해야 한다.

채널 옆 **연결 해제**는 해당 채널의 서버 연결 정보를 삭제하고 Google에 토큰 취소를 요청한다. [Google 권한 취소 범위](https://developers.google.com/identity/protocols/oauth2/web-server#tokenrevoke)에 따라 같은 Google 계정에 속한 다른 채널에도 재인증이 필요할 수 있다. 필요하면 [Google 권한 관리](https://myaccount.google.com/permissions)에서도 해제한다. 계정 연결 해제는 보관한 링크, 작업 영상, YouTube에 업로드한 영상을 삭제하지 않는다.

[YouTube 서비스 약관](https://www.youtube.com/t/terms)과 [Google 개인정보처리방침](https://policies.google.com/privacy)이 적용된다. 구현 참고 자료로 [YouTube 개발자 정책](https://developers.google.com/youtube/terms/developer-policies), [업로드 필수 항목](https://developers.google.com/youtube/terms/required-minimum-functionality), [검색](https://developers.google.com/youtube/v3/docs/search/list), [업로드 API](https://developers.google.com/youtube/v3/docs/videos/insert)와 [전송 프로토콜](https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol)을 사용했다.

## 검증

```sh
(cd apps/api && ../../.venv/bin/pytest -q tests/test_youtube.py tests/test_youtube_session.py tests/test_migrations.py)
npm run test:youtube --workspace apps/web
npm run ui:check
npm run typecheck
npm run lint
npm run build
```

테스트는 Google 요청을 모의 처리한다. 실제 채널에 영상을 올리거나 유료 생성을 실행하지 않는다.
