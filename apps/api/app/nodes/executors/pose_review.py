"""Compare three named stills without regenerating the supplied result."""

from .image_description import ImageDescriptionError, VisionTextExecutor


class PoseReviewExecutor(VisionTextExecutor):
    title = "포즈 이미지 검수 보고서"
    filename = "pose-review.txt"
    progress = "생성 결과와 마네킹 자세, 캐릭터 외형을 비교하고 있습니다."
    fixture = "종합 판정 — 추가 확인\n테스트 환경에서 세 이미지의 입력을 확인했습니다."
    prefix = "첨부 순서 — 1번 생성 결과, 2번 마네킹 포즈, 3번 캐릭터 외형. 검수 대상은 1번입니다.\n\n"

    @staticmethod
    def render_text(context, observation):
        if not observation.strip():
            raise ImageDescriptionError("검수 보고서가 비어 있습니다.")
        return observation.strip()

    def execute(self, context, config, typed_inputs):
        if not config["instructions"].strip():
            raise ImageDescriptionError("검수 프롬프트를 입력하세요.")
        # Edge order is editable. The frozen port order defines the provider request.
        ports = [port.key for port in context.definition.ports.inputs]
        by_port = {}
        for item in typed_inputs:
            port = item.get("target_port")
            if port not in ports or port in by_port:
                raise ImageDescriptionError("검수 입력을 결과, 포즈, 외형에 각각 한 번씩 연결하세요.")
            by_port[port] = item
        if set(by_port) != set(ports):
            raise ImageDescriptionError("생성 결과와 포즈, 외형 이미지가 모두 필요합니다.")
        store = context.require_artifact_store()
        images, roles = [], {}
        for port in ports:
            items = store.read_inputs([by_port[port]])
            if len(items) != 1 or items[0].type != "Image":
                raise ImageDescriptionError("각 검수 입력에 이미지 한 장이 필요합니다.")
            image = items[0]
            if image.id in roles:
                raise ImageDescriptionError("결과, 포즈, 외형에는 서로 다른 이미지를 연결하세요.")
            images.append(image)
            roles[image.id] = context.definition.artifact_contract.input_roles[port]
        return self.analyze(context, config, images, list(roles), roles)
