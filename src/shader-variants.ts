// Background variants for shader.ts. Each one is a WGSL `field()` that returns
// ink coverage 0..1 for a point; the shared prelude and fragment shader turn
// that into a faint accent-coloured layer that fades out over the text column.
// All motion is continuous and slow: these are meant to be barely noticed.

export interface Variant {
  name: string;
  /** "soft" renders at half resolution (blurry is fine); "sharp" at device resolution for thin lines. */
  res: "soft" | "sharp";
  /** Peak opacity in the light (paper) and dark (amber) themes. */
  alpha: [light: number, dark: number];
  /** fn field(w: vec2f, css: vec2f, t: f32) -> f32. w = page-anchored CSS px, css = screen CSS px. */
  wgsl: string;
}

export const PRELUDE = /* wgsl */ `
struct U {
  res: vec2f,    // canvas size, canvas px
  view: vec2f,   // viewport, CSS px
  color: vec3f,  // accent, sRGB 0..1
  alpha: f32,
  time: f32,     // seconds
  scroll: f32,   // CSS px
  scale: f32,    // canvas px per CSS px
  pointer: vec2f, // eased mouse position, CSS px
  lens: f32,     // 0..1, eased: is the mouse over the page
};
@group(0) @binding(0) var<uniform> u: U;

@vertex
fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  // One triangle that covers the screen.
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

fn hash(p: vec2f) -> f32 {
  var q = fract(p * vec2f(123.34, 456.21));
  q += dot(q, q + 45.32);
  return fract(q.x * q.y);
}

fn hash2(p: vec2f) -> vec2f {
  return vec2f(hash(p), hash(p + vec2f(19.19, 7.31)));
}

fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), w.x),
             mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), w.x), w.y);
}

fn fbm(p: vec2f) -> f32 {
  var v = 0.0;
  var a = 0.5;
  var q = p;
  for (var k = 0; k < 4; k++) {
    v += a * noise(q);
    q = q * 2.03 + vec2f(17.0, 9.0);
    a *= 0.5;
  }
  return v;
}

// Anti-aliased line wherever f crosses a whole number, about one canvas px wide.
fn iso(f: f32) -> f32 {
  let d = abs(fract(f + 0.5) - 0.5) / max(fwidth(f), 1e-5);
  return 1.0 - smoothstep(0.0, 1.0, d);
}
`;

export const MAIN = /* wgsl */ `
// Full strength in the page margins, quieter under the 72rem reading column.
const CENTER = 0.6;
fn margin(css: vec2f) -> f32 {
  let half = min(u.view.x * 0.5, 576.0);
  return mix(CENTER, 1.0, smoothstep(half - 32.0, half + 140.0, abs(css.x - u.view.x * 0.5)));
}

@fragment
fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let screen = pos.xy / u.scale;
  // A soft lens follows the mouse: it magnifies and brightens the pattern under it.
  let off = screen - u.pointer;
  let near = exp(-dot(off, off) / 26000.0) * u.lens;
  let css = screen - off * near * 0.35;
  let w = css + vec2f(0.0, u.scroll * 0.25);
  let v = clamp(field(w, css, u.time) * (1.0 + 0.7 * near), 0.0, 1.0);
  let a = u.alpha * v * margin(screen);
  return vec4f(u.color * a, a); // premultiplied
}
`;

export const VARIANTS: Variant[] = [
  {
    name: "mist",
    res: "soft",
    alpha: [0.14, 0.18],
    wgsl: /* wgsl */ `
fn field(w: vec2f, css: vec2f, t: f32) -> f32 {
  let p = w / 420.0;
  let q = vec2f(fbm(p + vec2f(0.0, t * 0.018)), fbm(p + vec2f(5.2, 1.3) - t * 0.014));
  return smoothstep(0.4, 0.85, fbm(p + q * 1.5 + vec2f(t * 0.008, 0.0)));
}`,
  },
  {
    name: "contours",
    res: "sharp",
    alpha: [0.3, 0.36],
    wgsl: /* wgsl */ `
fn field(w: vec2f, css: vec2f, t: f32) -> f32 {
  let f = fbm(w / 480.0 + vec2f(t * 0.01, -t * 0.007)) * 10.0;
  let index = abs(fract(f / 5.0 + 0.5) - 0.5) * 5.0;
  return iso(f) * select(0.45, 1.0, index < 0.5); // every fifth line is darker
}`,
  },
  {
    name: "halftone",
    res: "sharp",
    alpha: [0.22, 0.3],
    wgsl: /* wgsl */ `
fn field(w: vec2f, css: vec2f, t: f32) -> f32 {
  let s = 12.0;
  let c = (floor(w / s) + 0.5) * s;
  let n = smoothstep(0.35, 0.8, fbm(c / 320.0 + vec2f(t * 0.012, t * 0.008)));
  let r = n * s * 0.34;
  let aa = 0.7 / u.scale;
  return (1.0 - smoothstep(r - aa, r + aa, distance(w, c))) * smoothstep(0.0, 0.15, n);
}`,
  },
  {
    name: "waves",
    res: "sharp",
    alpha: [0.24, 0.32],
    wgsl: /* wgsl */ `
fn field(w: vec2f, css: vec2f, t: f32) -> f32 {
  let warp = (fbm(vec2f(w.x / 340.0 + t * 0.015, w.y / 700.0)) - 0.5) * 3.0;
  let vis = smoothstep(0.3, 0.7, fbm(w / 520.0 - vec2f(t * 0.01, 0.0)));
  return iso(w.y / 26.0 + warp) * (0.3 + 0.7 * vis);
}`,
  },
  {
    name: "aurora",
    res: "soft",
    alpha: [0.12, 0.17],
    wgsl: /* wgsl */ `
fn field(w: vec2f, css: vec2f, t: f32) -> f32 {
  let x = css.x / 160.0;
  let folds = fbm(vec2f(x * 0.6 + t * 0.02, css.y / 900.0 + t * 0.01));
  let ray = pow(0.5 + 0.5 * sin((x + folds * 4.0) * 2.4), 8.0);
  let y = css.y / u.view.y;
  let height = 0.4 + 0.35 * fbm(vec2f(x * 0.5 - t * 0.015, 3.0));
  let curtain = smoothstep(0.0, 0.12, y) * (1.0 - smoothstep(height - 0.3, height + 0.15, y));
  return (ray * 0.8 + folds * 0.25) * curtain;
}`,
  },
  {
    name: "graph-paper",
    res: "sharp",
    alpha: [0.22, 0.28],
    wgsl: /* wgsl */ `
fn field(w: vec2f, css: vec2f, t: f32) -> f32 {
  let g = w / 24.0;
  let d = abs(fract(g - 0.5) - 0.5) / fwidth(g);
  let minor = 1.0 - smoothstep(0.0, 1.0, min(d.x, d.y));
  let G = w / 96.0;
  let D = abs(fract(G - 0.5) - 0.5) / fwidth(G);
  let major = 1.0 - smoothstep(0.0, 1.0, min(D.x, D.y));
  let vis = smoothstep(0.3, 0.75, fbm(w / 380.0 + vec2f(t * 0.012, t * 0.006)));
  return max(minor * 0.45, major) * vis;
}`,
  },
  {
    name: "rings",
    res: "sharp",
    alpha: [0.24, 0.32],
    wgsl: /* wgsl */ `
fn field(w: vec2f, css: vec2f, t: f32) -> f32 {
  let c1 = u.view * vec2f(-0.05 + 0.04 * sin(t * 0.03), 0.25 + 0.08 * cos(t * 0.025));
  let c2 = u.view * vec2f(1.05 + 0.04 * cos(t * 0.027), 0.8 + 0.08 * sin(t * 0.021));
  let wobble = (fbm(css / 380.0 + t * 0.01) - 0.5) * 1.2;
  let d1 = distance(css, c1);
  let d2 = distance(css, c2);
  let r1 = iso(d1 / 30.0 - t * 0.04 + wobble) * exp(-d1 / (u.view.x * 0.4));
  let r2 = iso(d2 / 30.0 - t * 0.04 + wobble) * exp(-d2 / (u.view.x * 0.4));
  return max(r1, r2);
}`,
  },
  {
    name: "stars",
    res: "sharp",
    alpha: [0.45, 0.6],
    wgsl: /* wgsl */ `
fn star(p: vec2f, s: f32, seed: f32, t: f32, size: f32) -> f32 {
  let c = floor(p / s);
  let h = hash(c + seed);
  let at = (c + 0.15 + hash2(c + seed + 3.7) * 0.7) * s;
  let d = distance(p, at);
  let twinkle = 0.6 + 0.4 * sin(t * (0.25 + h * 0.5) + h * 50.0);
  return step(0.55, h) * exp(-d * d / (size * size)) * twinkle;
}

fn field(w: vec2f, css: vec2f, t: f32) -> f32 {
  let drift = vec2f(t * 1.2, -t * 0.5);
  return star(css + vec2f(0.0, u.scroll * 0.06) + drift * 0.4, 110.0, 71.3, t, 1.8) * 0.7
       + star(css + vec2f(0.0, u.scroll * 0.12) + drift * 0.7, 70.0, 13.7, t, 1.4) * 0.85
       + star(css + vec2f(0.0, u.scroll * 0.2) + drift, 46.0, 0.0, t, 1.1);
}`,
  },
  {
    name: "cells",
    res: "sharp",
    alpha: [0.22, 0.3],
    wgsl: /* wgsl */ `
fn field(w: vec2f, css: vec2f, t: f32) -> f32 {
  let p = w / 130.0 + vec2f(t * 0.01, 0.0);
  let px = fwidth(p.x);
  let i = floor(p);
  let f = fract(p);
  var f1 = 8.0;
  var f2 = 8.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let o = vec2f(f32(x), f32(y));
      let seed = o + 0.5 + 0.38 * sin(t * 0.12 + 6.2831 * hash2(i + o));
      let d = distance(f, seed);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
    }
  }
  let edge = 1.0 - smoothstep(0.3, 1.2, (f2 - f1) / (2.0 * px));
  let vis = smoothstep(0.3, 0.7, fbm(w / 420.0 - t * 0.01));
  return edge * (0.35 + 0.65 * vis);
}`,
  },
  {
    name: "flow",
    res: "sharp",
    alpha: [0.28, 0.36],
    wgsl: /* wgsl */ `
fn field(w: vec2f, css: vec2f, t: f32) -> f32 {
  // Short strokes, like iron filings, that turn slowly to follow a drifting flow.
  let s = 14.0;
  let c = (floor(w / s) + 0.5) * s;
  let angle = fbm(c / 360.0 + vec2f(t * 0.01, -t * 0.007)) * 9.42;
  let dir = vec2f(cos(angle), sin(angle));
  let grow = smoothstep(0.3, 0.7, fbm(c / 500.0 - vec2f(t * 0.008, 0.0)));
  let len = s * 0.42 * grow;
  let p = w - c;
  let d = length(p - dir * clamp(dot(p, dir), -len, len));
  let aa = 0.7 / u.scale;
  return (1.0 - smoothstep(0.6 - aa, 0.6 + aa, d)) * smoothstep(0.0, 0.2, grow);
}`,
  },
];
