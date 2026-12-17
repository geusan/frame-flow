import { parseHead, preset, type HeadProfile } from "./head-profile";

export type HeadLibrary = { profiles: HeadProfile[]; selected: number; enabled: boolean };
export const defaults = (): HeadLibrary => ({ profiles: [preset(0),preset(1)], selected: 0, enabled: true });

function validate(value: HeadLibrary) {
  if (!Number.isInteger(value.selected) || !Array.isArray(value.profiles) || value.profiles.length < 2 ||
      !value.profiles[value.selected] || typeof value.enabled !== "boolean") throw new Error("캐릭터 목록을 확인해 주세요.");
  return { ...value, profiles: value.profiles.map(parseHead) };
}

// Keep larger local image data out of synchronous localStorage and out of the
// original cat expression document. Only an explicit save writes the library.
export async function headLibrary(save?: HeadLibrary): Promise<HeadLibrary | undefined> {
  if (save) validate(save);
  const db = await new Promise<IDBDatabase>((resolve,reject) => {
    const open = indexedDB.open("frameflow-head-angles",1);
    open.onupgradeneeded = () => open.result.createObjectStore("libraries");
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise((resolve,reject) => {
      const tx = db.transaction("libraries",save?"readwrite":"readonly");
      const store = tx.objectStore("libraries");
      const request = save ? store.put(save,"local") : store.get("local");
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => {
        try { resolve(save ?? (request.result ? validate(request.result) : undefined)); }
        catch (error) { reject(error); }
      };
    });
  } finally { db.close(); }
}

export async function imageData(blob: Blob) {
  if (blob.size > 12000000 || !["image/png", "image/webp"].includes(blob.type))
    throw new Error("12MB 이하의 PNG 또는 WebP 파일이 필요합니다.");
  return new Promise<string>((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

// Repack one replacement cell in memory. The source file and other eight views
// are preserved, and the portable profile still contains a single texture.
export async function replaceTile(sheet: string, tile: number, file: File) {
  const source = new Image(), replacement = new Image();
  source.src = sheet;
  replacement.src = await imageData(file);
  await Promise.all([source.decode(),replacement.decode()]);
  if (replacement.width !== replacement.height || replacement.width < 128 || replacement.width > 4096)
    throw new Error("한 변이 128~4096px인 정사각형 머리 그림을 선택하세요.");
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = source.width;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(source,0,0);
  const cell = source.width/3;
  const x = Math.round(tile%3*cell), y = Math.round(Math.floor(tile/3)*cell);
  const w = Math.round((tile%3+1)*cell)-x, h = Math.round((Math.floor(tile/3)+1)*cell)-y;
  ctx.clearRect(x,y,w,h);
  ctx.drawImage(replacement,x,y,w,h);
  const data = canvas.toDataURL("image/png");
  if (data.length > 16000000) throw new Error("교체한 시트가 12MB를 넘었습니다. 해상도를 줄여 주세요.");
  return data;
}
