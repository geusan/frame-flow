//! Four inverse correspondence fields, accumulated in pairs of UVs.
//! Fixed buffers belong to each WebAssembly instance. No allocator or JS calls.
#![no_std]
use core::arch::wasm32::*;
use core::ptr::addr_of_mut;

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

const PINS: usize = 28;
const SEGMENTS: usize = 96;
static mut INPUT: [f32; PINS * 10] = [0.; PINS * 10];
static mut OUTPUT: [f32; (SEGMENTS + 1) * (SEGMENTS + 1) * 8] =
    [0.; (SEGMENTS + 1) * (SEGMENTS + 1) * 8];

#[no_mangle]
pub fn pins() -> *mut f32 {
    addr_of_mut!(INPUT).cast()
}
#[no_mangle]
pub fn field() -> *mut f32 {
    addr_of_mut!(OUTPUT).cast()
}

// Input per pin is target xy followed by four source-minus-target xy vectors.
// Interpolate displacement, not absolute position, so the identity is exact.
#[no_mangle]
#[target_feature(enable = "simd128")]
pub unsafe fn warp(cell: f32) {
    let mut output = field();
    for j in 0..=SEGMENTS {
        let y = (j as f32 * cell) / SEGMENTS as f32;
        for i in 0..=SEGMENTS {
            let x = (i as f32 * cell) / SEGMENTS as f32;
            let mut total = 0.;
            let mut ab = f32x4_splat(0.);
            let mut cd = ab;
            for n in 0..PINS {
                let p = pins().add(n * 10);
                let dx = x - *p;
                let dy = y - *p.add(1);
                let d = dx * dx + dy * dy + 16.;
                let w = 1. / (d * d);
                total += w;
                let v = f32x4_splat(w);
                ab = f32x4_add(ab, f32x4_mul(v, v128_load(p.add(2).cast())));
                cd = f32x4_add(cd, f32x4_mul(v, v128_load(p.add(6).cast())));
            }
            let inv = f32x4_splat(1. / total);
            v128_store(output.cast(), f32x4_mul(ab, inv));
            v128_store(output.add(4).cast(), f32x4_mul(cd, inv));
            output = output.add(8);
        }
    }
}
