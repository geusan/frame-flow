export const SEGMENTS = 96;
export const PIN_COUNT = 28;
const LENGTH = (SEGMENTS + 1) ** 2 * 8;
export type Warp = { pins: Float32Array; field: Float32Array; run: (cell: number) => void; engine: string };

export async function wasmWarp(bytes: ArrayBuffer): Promise<Warp> {
  const { instance } = await WebAssembly.instantiate(bytes);
  const api = instance.exports as {
    memory: WebAssembly.Memory; pins(): number; field(): number; warp(cell: number): void;
  };
  return {
    pins: new Float32Array(api.memory.buffer, api.pins(), PIN_COUNT * 10),
    field: new Float32Array(api.memory.buffer, api.field(), LENGTH),
    run: api.warp, engine: "Rust · WASM SIMD",
  };
}

export function jsWarp(): Warp {
  const pins = new Float32Array(PIN_COUNT * 10), field = new Float32Array(LENGTH);
  function run(cell: number) {
    let offset = 0;
    field.fill(0);
    for (let j = 0; j <= SEGMENTS; j++) for (let i = 0; i <= SEGMENTS; i++) {
      const x = Math.fround(i * cell / SEGMENTS), y = Math.fround(j * cell / SEGMENTS);
      let total = 0;
      for (let k = 0; k < pins.length; k += 10) {
        const d = (x - pins[k]) ** 2 + (y - pins[k+1]) ** 2 + 16;
        const w = 1 / (d*d);
        total += w;
        for (let c = 0; c < 8; c++) field[offset+c] += w * pins[k+2+c];
      }
      for (let c = 0; c < 8; c++) field[offset+c] /= total;
      offset += 8;
    }
  }
  return { pins, field, run, engine: "JavaScript" };
}
