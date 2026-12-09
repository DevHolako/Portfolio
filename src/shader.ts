// WebGPU background. Each visit picks one of the variants in shader-variants.ts
// at random (never the same one twice in a row); ?bg=<name> forces one.
// Pure enhancement: without WebGPU (or on any error) nothing is added.

import { MAIN, PRELUDE, VARIANTS, type Variant } from "./shader-variants.ts";

const FAR = -1e5;
const MIN_FRAME_MS = 15; // at most about 60 fps, also on 120 Hz screens

function pickVariant(): Variant {
  const asked = new URLSearchParams(location.search).get("bg");
  const forced = VARIANTS.find((v) => v.name === asked);
  if (forced) return forced;
  let last: string | null = null;
  try {
    last = localStorage.getItem("bg");
  } catch {
    // Storage blocked: any variant will do.
  }
  const pool = VARIANTS.filter((v) => v.name !== last);
  const pick = pool[Math.floor(Math.random() * pool.length)] ?? VARIANTS[0]!;
  try {
    localStorage.setItem("bg", pick.name);
  } catch {
    // Same as above.
  }
  return pick;
}

export async function startShader(motionOn: () => boolean): Promise<void> {
  const gpu = navigator.gpu;
  if (!gpu) return;

  try {
    const adapter = await gpu.requestAdapter({ powerPreference: "low-power" });
    if (!adapter) return;
    const device = await adapter.requestDevice();
    const variant = pickVariant();

    const canvas = document.createElement("canvas");
    canvas.className = "bg-shader";
    canvas.dataset.variant = variant.name;
    canvas.setAttribute("aria-hidden", "true");
    const ctx = canvas.getContext("webgpu");
    if (!ctx) return;

    const format = gpu.getPreferredCanvasFormat();
    ctx.configure({ device, format, alphaMode: "premultiplied" });

    const module = device.createShaderModule({ code: PRELUDE + variant.wgsl + MAIN });
    const info = await module.getCompilationInfo();
    for (const m of info.messages) {
      if (m.type === "error") console.error(`[shader:${variant.name}] ${m.lineNum}:${m.linePos} ${m.message}`);
    }

    const pipeline = await device.createRenderPipelineAsync({
      layout: "auto",
      vertex: { module, entryPoint: "vs" },
      fragment: { module, entryPoint: "fs", targets: [{ format }] },
      primitive: { topology: "triangle-list" },
    });

    run(device, canvas, ctx, pipeline, variant, motionOn);
  } catch (error) {
    console.warn("[shader] WebGPU background disabled:", error);
  }
}

function run(
  device: GPUDevice,
  canvas: HTMLCanvasElement,
  ctx: GPUCanvasContext,
  pipeline: GPURenderPipeline,
  variant: Variant,
  motionOn: () => boolean,
): void {
  const root = document.documentElement;
  const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
  const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const u = new Float32Array(16);
  const buffer = device.createBuffer({ size: u.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer } }],
  });
  const mouse = { x: FAR, y: FAR, tx: FAR, ty: FAR, lens: 0, over: false };
  // The clock only runs while animation is on; start somewhere different on every visit.
  let clock = Math.random() * 600;
  let tickedAt = performance.now();
  let moving = false;
  let raf = 0;
  let last = 0;

  function readColors(): void {
    const hex = getComputedStyle(root).getPropertyValue("--accent").trim();
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
    if (m) for (let i = 0; i < 3; i++) u[4 + i] = parseInt(m[i + 1]!, 16) / 255;
    const dark = root.dataset.theme === "dark" || (!root.dataset.theme && darkQuery.matches);
    u[7] = variant.alpha[dark ? 1 : 0];
  }

  function resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const scale = variant.res === "soft" ? 0.5 : Math.min(dpr, 1.5);
    canvas.width = Math.max(1, Math.round(window.innerWidth * scale));
    canvas.height = Math.max(1, Math.round(window.innerHeight * scale));
    u[0] = canvas.width;
    u[1] = canvas.height;
    u[2] = window.innerWidth;
    u[3] = window.innerHeight;
    u[10] = scale;
  }

  function draw(now: number): void {
    if (moving) {
      clock += (now - tickedAt) / 1000;
      u[9] = window.scrollY;
    }
    tickedAt = now;
    // Ease the lens towards the mouse, and in or out as it enters or leaves.
    if (mouse.x === FAR) {
      mouse.x = mouse.tx;
      mouse.y = mouse.ty;
    } else {
      mouse.x += (mouse.tx - mouse.x) * 0.08;
      mouse.y += (mouse.ty - mouse.y) * 0.08;
    }
    mouse.lens += ((moving && mouse.over ? 1 : 0) - mouse.lens) * 0.04;
    if (!moving) mouse.lens = 0;
    u[8] = clock;
    u[12] = mouse.x;
    u[13] = mouse.y;
    u[14] = mouse.lens;
    device.queue.writeBuffer(buffer, 0, u);

    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: "clear", storeOp: "store", clearValue: [0, 0, 0, 0] }],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.draw(3);
    pass.end();
    device.queue.submit([encoder.finish()]);
  }

  function frame(now: number): void {
    raf = requestAnimationFrame(frame);
    if (now - last < MIN_FRAME_MS) return;
    last = now;
    draw(now);
  }

  // Animation off: a still frame, redrawn only when something changes.
  function redrawIfStill(): void {
    if (!moving) draw(performance.now());
  }

  function setMoving(on: boolean): void {
    if (on === moving) return;
    moving = on;
    if (on) {
      tickedAt = performance.now();
      raf = requestAnimationFrame(frame);
    } else {
      cancelAnimationFrame(raf);
      draw(performance.now());
    }
  }

  function attach(): void {
    for (const stray of document.querySelectorAll(".bg-shader")) if (stray !== canvas) stray.remove();
    if (!canvas.isConnected) document.body.prepend(canvas);
    redrawIfStill();
  }

  readColors();
  resize();
  attach();
  draw(performance.now());
  setMoving(motionOn());
  requestAnimationFrame(() => canvas.classList.add("is-on"));

  const update = (): void => {
    readColors();
    if (motionOn() !== moving) setMoving(motionOn());
    else redrawIfStill();
  };
  new MutationObserver(update).observe(root, { attributes: true, attributeFilter: ["data-theme", "data-motion"] });
  darkQuery.addEventListener("change", update);
  reducedQuery.addEventListener("change", update);
  window.addEventListener("resize", () => {
    resize();
    redrawIfStill();
  });

  // htmx boost swaps <body>. Keep the canvas out of the history snapshot (htmx
  // copies the body right after this event, so put it straight back), and
  // re-attach it during the swap so view transitions see it on both sides.
  document.addEventListener("htmx:beforeHistorySave", () => {
    canvas.remove();
    queueMicrotask(attach);
  });
  document.addEventListener("htmx:afterSwap", attach);
  document.addEventListener("htmx:afterSettle", attach);
  document.addEventListener("htmx:historyRestore", attach);

  window.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    mouse.tx = e.clientX;
    mouse.ty = e.clientY;
    mouse.over = true;
  }, { passive: true });
  root.addEventListener("mouseleave", () => { mouse.over = false; });

  device.lost.then(() => {
    cancelAnimationFrame(raf);
    canvas.remove();
  });
}
