import type { AssetCollection, AssetLibraryItem, frameflowApi } from "@/lib/api";
import type { StudioNodeData } from "@/lib/canvas-model";

type Library = Pick<typeof frameflowApi, "assetCollections" | "createAssetCollection" | "assetLibraryDetail" | "updateAssetLibrary">;
export type VideoFolder = Pick<AssetCollection, "id" | "name">;

export function canvasVideoId(data: StudioNodeData) {
  // The preview may play a proxy. Use the same original as the download action.
  if (data.status !== "SUCCEEDED" || data.outputType !== "Video" || data.output?.kind !== "video") return;
  return data.outputArtifactIds?.[0];
}

function folder(value: VideoFolder): VideoFolder {
  if (!value || typeof value.id !== "string" || !value.id || typeof value.name !== "string" || !value.name.trim()) {
    throw new Error("폴더 정보를 확인할 수 없습니다.");
  }
  return { id: value.id, name: value.name };
}

function memberships(assetId: string, asset?: AssetLibraryItem) {
  if (!asset || asset.id !== assetId || !["Video", "FinalVideo"].includes(asset.type) || !Array.isArray(asset.collections)) {
    throw new Error("선택한 영상의 폴더를 확인할 수 없습니다.");
  }
  return asset.collections.map(folder);
}

export function videoFolders(library: Library) {
  return {
    async list(signal?: AbortSignal) {
      const items = await library.assetCollections(signal);
      if (!Array.isArray(items)) throw new Error("폴더 목록을 불러올 수 없습니다.");
      return items.filter(item => item?.filters === null).map(folder);
    },
    async current(assetId: string, signal?: AbortSignal) {
      const { asset } = await library.assetLibraryDetail(assetId, signal);
      return memberships(assetId, asset);
    },
    async create(input: string, folders: VideoFolder[]) {
      const name = input.trim();
      if (!name || name.length > 120) throw new Error("폴더 이름을 1~120자로 입력해 주세요.");
      if (folders.some(item => item.name === name)) throw new Error("이미 있는 폴더입니다. 목록에서 선택해 주세요.");
      return folder(await library.createAssetCollection(name));
    },
    async change(assetId: string, folderId: string, action: "add" | "remove") {
      const { items } = await library.updateAssetLibrary([assetId], action === "add"
        ? { add_collection_id: folderId } : { remove_collection_id: folderId });
      return memberships(assetId, items[0]);
    },
  };
}
