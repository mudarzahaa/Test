/**
 * RaceView for the web: a real-time three.js night-drag-strip stage.
 *
 * WORLD SCALE INVARIANT (same contract as the native RaceView.tsx)
 * ----------------------------------------------------------------
 * The camera is ORTHOGRAPHIC with its horizontal pixels-per-metre equal to
 * `camScale`, derived each frame from the same auto-zoom as the native view
 * (computeCameraFrame semantics: gap = |x_A - x_B|, requiredSpan =
 * max(gap + 4.7 m, 16 m), usableWidth = width * (1 - 2 * 0.12)). There is no
 * horizontal yaw, so screen-x is a pure linear function of world-x metres:
 *   screenX = width / 2 + (worldX - camCenter) * camScale
 * for both lanes. Cars sit at world x = position metres on two lanes offset
 * in depth (z), scaled so the model is exactly CAR_LENGTH_M (4.7 m) long, and
 * the gap bracket spans |posA - posB| in the same world metres. Nothing is
 * exaggerated; zooming only changes how many metres fit across the viewport.
 *
 * Positions are read from the Reanimated shared values inside the
 * requestAnimationFrame loop (no React re-render per frame). Camera smoothing
 * (5 Hz) is cosmetic and applied to the camera only; reducedMotion snaps the
 * camera and disables every decorative streak / trail.
 */
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { CAR_LENGTH_M } from '../../core/constants';
import { DEFAULT_CAMERA, chooseGridPitchMeters } from '../../core/view/camera';
import type { RaceControllerValues } from '../../state/useRaceController';
import type { CarSpec } from '../../core/types';
import { decodeCarGlb } from '../assets/carModel';

// ── Stage geometry · all metres, X = track direction, Y = up, Z = toward viewer
/** Downward camera pitch around X only (no yaw / roll). */
const CAMERA_PITCH = (26 * Math.PI) / 180;
const PITCH_SIN = Math.sin(CAMERA_PITCH);
const PITCH_COS = Math.cos(CAMERA_PITCH);
/** Lane centres sit at z = -LANE_Z (car A, upper) and z = +LANE_Z (car B). */
const LANE_Z = 2.35;
/** World height the screen centre looks at; leaves room for the sky band. */
const FOCUS_Y = 0.22;
const CAMERA_DISTANCE = 40;
const CAMERA_NEAR = 0.1;
const CAMERA_FAR = 6000;
/**
 * Sky band height as a fraction of the stage. The backdrop wall is set
 * dressing (never part of the measured world) and slides back along -Z with
 * the zoom so the neon horizon keeps this proportion at every camera scale.
 */
const HORIZON_FRAC = 0.235;
const MIN_WALL_Z = 4.6;
const MAX_WALL_Z = 1500;
const ROAD_WIDTH = 14000;
// Centred on z = 0 (Reflector's orthographic clip plane requires it) and deep
// enough to reach the bottom of the viewport even at the 0.25 px/m floor.
const ROAD_DEPTH = 4200;
const RAIL_Z = 3.82;
const FOREGROUND_RAIL_Z = RAIL_Z + 1.5;
const HALF_CAR_LENGTH = CAR_LENGTH_M / 2;

const CAMERA_SMOOTH_HZ = 5;
const MAX_DT = 0.1;
const MAX_DASHES = 32;
const MAX_STREAKS = 26;
const BACKDROP_OVERSCAN = 1.02;

const HDR_AMBER = new THREE.Color(2.05, 1.18, 0.35);
const HDR_GOLD = new THREE.Color(3.4, 2.55, 1.22);

// ── Deterministic procedural skyline ────────────────────────────────────────
interface SkyWindow {
  x: number;
  y: number;
  w: number;
  h: number;
  c: number;
  a: number;
}
interface SkyBuilding {
  x: number;
  w: number;
  h: number;
  antenna: number;
  neon: number;
  windows: SkyWindow[];
}

const WINDOW_COLORS = ['#63f3ff', '#ff6fbe', '#ffc45c', '#b392ff'];
const NEON_EDGE_COLORS = ['#5ff2ff', '#ff5fb4', '#ffc45c'];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeSkyline(
  seed: number,
  count: number,
  minH: number,
  maxH: number,
  winCount: number,
): SkyBuilding[] {
  const rng = mulberry32(seed);
  const slot = 1 / count;
  const list: SkyBuilding[] = [];
  for (let i = 0; i < count; i += 1) {
    const w = slot * (0.56 + rng() * 0.36);
    const h = minH + rng() * (maxH - minH);
    const antenna = rng() < 0.32 ? 0.15 + rng() * 0.35 : 0;
    const neon = rng() < 0.38 ? 1 + Math.floor(rng() * 3) : 0;
    const windows: SkyWindow[] = [];
    for (let k = 0; k < winCount; k += 1) {
      windows.push({
        x: 0.1 + rng() * 0.76,
        y: 0.08 + rng() * 0.82,
        w: 0.055 + rng() * 0.055,
        h: 0.035 + rng() * 0.035,
        c: Math.floor(rng() * WINDOW_COLORS.length),
        a: 0.45 + rng() * 0.5,
      });
    }
    list.push({ x: i * slot + rng() * slot * 0.06, w, h, antenna, neon, windows });
  }
  return list;
}

const FAR_BUILDINGS = makeSkyline(0x51a7c3, 40, 0.14, 0.42, 0);
const NEAR_BUILDINGS = makeSkyline(0x9e2147, 26, 0.24, 0.7, 8);

interface Star {
  x: number;
  y: number;
  r: number;
  a: number;
  c: string;
}
const STARS: Star[] = (() => {
  const rng = mulberry32(0x5eed1234);
  const out: Star[] = [];
  for (let i = 0; i < 150; i += 1) {
    const roll = rng();
    out.push({
      x: rng(),
      y: rng(),
      r: 0.45 + rng() * 1.15,
      a: 0.22 + rng() * 0.66,
      c: roll < 0.22 ? '#9fe8ff' : roll < 0.46 ? '#ffb3e2' : '#ffffff',
    });
  }
  return out;
})();

type Ctx2D = CanvasRenderingContext2D;

function make2dCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: Ctx2D } {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  return { canvas, ctx };
}

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function drawSkyline(
  ctx: Ctx2D,
  buildings: SkyBuilding[],
  W: number,
  H: number,
  bandPx: number,
  dpr: number,
  fill: string,
  withWindows: boolean,
): void {
  const unit = Math.max(1, dpr);
  for (let i = 0; i < buildings.length; i += 1) {
    const b = buildings[i];
    if (!b) continue;
    const bw = b.w * W;
    const bh = b.h * bandPx;
    const x0 = b.x * W;
    for (let pass = 0; pass < 2; pass += 1) {
      const dx = x0 - pass * W;
      if (dx > W || dx + bw < 0) continue;
      ctx.fillStyle = fill;
      ctx.fillRect(dx, H - bh, bw, bh + 1);
      if (b.antenna > 0) {
        ctx.fillRect(dx + bw * 0.5, H - bh - bh * b.antenna, unit, bh * b.antenna);
      }
      if (b.neon > 0) {
        ctx.fillStyle = NEON_EDGE_COLORS[(b.neon - 1) % NEON_EDGE_COLORS.length] ?? '#5ff2ff';
        ctx.globalAlpha = 0.85;
        ctx.fillRect(dx, H - bh, bw, Math.max(1, 1.3 * unit));
        ctx.globalAlpha = 1;
      }
      if (withWindows) {
        for (let k = 0; k < b.windows.length; k += 1) {
          const w = b.windows[k];
          if (!w) continue;
          ctx.globalAlpha = w.a;
          ctx.fillStyle = WINDOW_COLORS[w.c] ?? '#63f3ff';
          ctx.fillRect(
            dx + w.x * bw,
            H - bh + w.y * bh,
            Math.max(1.4 * unit, w.w * bw),
            Math.max(1.5 * unit, w.h * bh),
          );
        }
        ctx.globalAlpha = 1;
      }
    }
  }
}

/**
 * Paint the synthwave backdrop. Canvas bottom edge = horizon (the far edge of
 * the road). `bandPx` is how many pixels above the horizon are visible in the
 * current viewport; skyline and sun scale with it so the composition stays
 * whole when the camera zooms out.
 */
function paintBackdrop(ctx: Ctx2D, W: number, H: number, bandPx: number, dpr: number): void {
  const band = Math.max(8, Math.min(bandPx, H));
  const unit = Math.max(1, dpr);

  // Deep indigo sky -> magenta -> cyan right at the horizon.
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#03020a');
  sky.addColorStop(0.55, '#060416');
  sky.addColorStop(0.8, '#170a36');
  sky.addColorStop(0.905, '#45124f');
  sky.addColorStop(0.955, '#9e1b70');
  sky.addColorStop(0.984, '#ff459f');
  sky.addColorStop(1, '#46dcff');
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // Stars in the visible sky above the skyline.
  for (let i = 0; i < STARS.length; i += 1) {
    const s = STARS[i];
    if (!s) continue;
    const sx = s.x * W;
    const sy = H - band * (0.14 + s.y * 0.8);
    ctx.globalAlpha = s.a;
    ctx.fillStyle = s.c;
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(0.5, s.r * unit * 0.72), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Warm/magenta atmospheric bloom centred on the sun.
  const sunX = W * 0.63;
  const sunR = band * 0.7;
  const glow = ctx.createRadialGradient(sunX, H, 0, sunX, H, Math.max(W * 0.34, sunR * 4.2));
  glow.addColorStop(0, 'rgba(255,150,90,0.55)');
  glow.addColorStop(0.22, 'rgba(255,62,150,0.36)');
  glow.addColorStop(0.55, 'rgba(150,40,190,0.15)');
  glow.addColorStop(1, 'rgba(70,20,160,0)');
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Sun dome peeking over the horizon (lower half is hidden by the road).
  const sunGrad = ctx.createLinearGradient(0, H - sunR, 0, H);
  sunGrad.addColorStop(0, '#fff6b8');
  sunGrad.addColorStop(0.42, '#ffb347');
  sunGrad.addColorStop(1, '#ff3d94');
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = sunGrad;
  ctx.beginPath();
  ctx.arc(sunX, H + sunR * 0.2, sunR, 0, Math.PI * 2);
  ctx.fill();
  // Subtle retro bands across the sun dome.
  ctx.save();
  ctx.beginPath();
  ctx.arc(sunX, H + sunR * 0.2, sunR, Math.PI, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = 'rgba(30,8,46,0.72)';
  const gapStep = Math.max(3.5 * unit, sunR * 0.17);
  for (let y = H - sunR * 0.62; y < H; y += gapStep) {
    ctx.fillRect(sunX - sunR, y, sunR * 2, Math.max(1.2 * unit, gapStep * 0.32));
  }
  ctx.restore();

  // Two parallax-free skyline layers (far hazy violet, near near-black).
  drawSkyline(ctx, FAR_BUILDINGS, W, H, band, dpr, '#180c35', false);
  drawSkyline(ctx, NEAR_BUILDINGS, W, H, band, dpr, '#06040f', true);

  // Neon haze + crisp horizon line.
  const haze = ctx.createLinearGradient(0, H - band * 0.5, 0, H);
  haze.addColorStop(0, 'rgba(255,70,170,0)');
  haze.addColorStop(0.55, 'rgba(255,70,170,0.26)');
  haze.addColorStop(0.86, 'rgba(110,225,255,0.4)');
  haze.addColorStop(1, 'rgba(190,248,255,0.85)');
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = haze;
  ctx.fillRect(0, H - band * 0.5, W, band * 0.5);
  ctx.fillStyle = 'rgba(196,248,255,0.92)';
  ctx.fillRect(0, H - Math.max(1.5, 1.3 * unit), W, Math.max(1.5, 1.3 * unit));
  ctx.globalCompositeOperation = 'source-over';
}

// ── Procedural textures ─────────────────────────────────────────────────────
function makeAsphaltTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const { canvas, ctx } = make2dCanvas(size, size);
  ctx.fillStyle = '#0a0c15';
  ctx.fillRect(0, 0, size, size);
  const rng = mulberry32(0xa59fa17);
  // Wrapped aggregate speckle so the tile is seamless.
  for (let i = 0; i < 2400; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 0.35 + rng() * 1.05;
    const light = rng() < 0.55;
    ctx.fillStyle = light
      ? `rgba(58,68,98,${(0.1 + rng() * 0.22).toFixed(3)})`
      : `rgba(0,0,0,${(0.18 + rng() * 0.3).toFixed(3)})`;
    const wrapX = x < r || x > size - r;
    const wrapY = y < r || y > size - r;
    const ox = [-size, 0, size];
    const oy = [-size, 0, size];
    for (let a = 0; a < (wrapX ? 3 : 1); a += 1) {
      for (let b = 0; b < (wrapY ? 3 : 1); b += 1) {
        const dx = wrapX ? ox[a] ?? 0 : 0;
        const dy = wrapY ? oy[b] ?? 0 : 0;
        ctx.beginPath();
        ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  // Faint wet sheen streaks.
  for (let i = 0; i < 6; i += 1) {
    const y = rng() * size;
    const g = ctx.createLinearGradient(0, y, size, y);
    g.addColorStop(0, 'rgba(96,120,176,0)');
    g.addColorStop(0.5, `rgba(96,120,176,${(0.04 + rng() * 0.05).toFixed(3)})`);
    g.addColorStop(1, 'rgba(96,120,176,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, size, 1 + rng() * 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, anisotropy);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function makeGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = make2dCanvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.62)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.26)');
  g.addColorStop(0.78, 'rgba(255,255,255,0.07)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSoftBarTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 32;
  const { canvas, ctx } = make2dCanvas(w, h);
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y += 1) {
    const v = (y + 0.5) / h;
    const sy = smoothstep01(v / 0.24) * smoothstep01((1 - v) / 0.24);
    for (let x = 0; x < w; x += 1) {
      const u = (x + 0.5) / w;
      const sx = smoothstep01(u / 0.06) * smoothstep01((1 - u) / 0.09);
      const idx = (y * w + x) * 4;
      img.data[idx] = 255;
      img.data[idx + 1] = 255;
      img.data[idx + 2] = 255;
      img.data[idx + 3] = Math.round(255 * sx * sy);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBeamTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 96;
  const { canvas, ctx } = make2dCanvas(w, h);
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y += 1) {
    const v = (y + 0.5) / h;
    const dv = Math.abs(v - 0.5);
    for (let x = 0; x < w; x += 1) {
      const u = (x + 0.5) / w;
      const halfW = 0.13 + 0.37 * u;
      const cross = Math.max(0, 1 - dv / halfW);
      const a = cross * cross * Math.pow(1 - u, 1.55);
      const idx = (y * w + x) * 4;
      img.data[idx] = 255;
      img.data[idx + 1] = 255;
      img.data[idx + 2] = 255;
      img.data[idx + 3] = Math.round(255 * Math.min(1, a));
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeTrailTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 32;
  const { canvas, ctx } = make2dCanvas(w, h);
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y += 1) {
    const v = (y + 0.5) / h;
    const sy = smoothstep01(v / 0.4) * smoothstep01((1 - v) / 0.4);
    for (let x = 0; x < w; x += 1) {
      const u = (x + 0.5) / w;
      const a = Math.pow(u, 1.9) * sy;
      const idx = (y * w + x) * 4;
      img.data[idx] = 255;
      img.data[idx + 1] = 255;
      img.data[idx + 2] = 255;
      img.data[idx + 3] = Math.round(255 * a);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSpillTexture(): THREE.CanvasTexture {
  const w = 8;
  const h = 256;
  const { canvas, ctx } = make2dCanvas(w, h);
  // Canvas top = far edge (horizon), bottom = toward the viewer.
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(200,248,255,0.9)');
  g.addColorStop(0.04, 'rgba(255,84,180,0.58)');
  g.addColorStop(0.11, 'rgba(168,64,224,0.26)');
  g.addColorStop(0.24, 'rgba(70,110,255,0.095)');
  g.addColorStop(0.52, 'rgba(40,60,170,0.028)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Small procedural HDR-ish environment so the metallic car paint reflects neon. */
function createEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const disposables: Array<{ dispose: () => void }> = [];
  const panel = (
    r: number,
    g: number,
    b: number,
    px: number,
    py: number,
    pz: number,
    sx: number,
    sy: number,
    sz: number,
  ): void => {
    const geo = new THREE.BoxGeometry(sx, sy, sz);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(r, g, b),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(px, py, pz);
    envScene.add(mesh);
    disposables.push(geo, mat);
  };
  // Soft cool overhead strip, magenta and cyan side walls, amber horizon strip.
  panel(1.5, 1.6, 2.0, 0, 9, 0, 18, 0.2, 18);
  panel(4.4, 0.32, 1.8, -9, 3, -3, 0.2, 6, 16);
  panel(0.22, 2.0, 3.4, 9, 3, 2, 0.2, 6, 16);
  panel(2.6, 1.05, 0.25, 0, 3.6, -10, 16, 0.7, 0.2);
  panel(0.1, 0.14, 0.5, 0, 2, 10, 18, 8, 0.2);
  panel(0.02, 0.02, 0.03, 0, -1, 0, 20, 0.2, 20);
  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  for (let i = 0; i < disposables.length; i += 1) disposables[i]?.dispose();
  return rt;
}

// ── Car materials ───────────────────────────────────────────────────────────
// Material names come from the GLB: body, glass, trim, tire, rim, rimDark,
// caliper, neon, lightFront, lightRear.
function tuneCarMaterial(src: THREE.Material, carColor: string): THREE.MeshPhysicalMaterial {
  const kind = src.name || '';
  const m = src.clone() as THREE.MeshPhysicalMaterial;
  m.name = kind;
  switch (kind) {
    case 'body':
      m.color.set(carColor);
      m.metalness = 0.52;
      m.roughness = 0.32;
      m.clearcoat = 1;
      m.clearcoatRoughness = 0.035;
      m.envMapIntensity = 0.85;
      break;
    case 'glass':
      m.color.set('#03050b');
      m.metalness = 0.9;
      m.roughness = 0.045;
      m.clearcoat = 1;
      m.clearcoatRoughness = 0.02;
      m.envMapIntensity = 1.25;
      m.side = THREE.DoubleSide;
      break;
    case 'trim':
      m.color.set('#07090f');
      m.metalness = 0.55;
      m.roughness = 0.4;
      m.envMapIntensity = 0.7;
      m.side = THREE.DoubleSide;
      break;
    case 'tire':
      m.color.set('#050609');
      m.metalness = 0;
      m.roughness = 0.93;
      m.envMapIntensity = 0.2;
      break;
    case 'rim':
      m.color.set('#9aa4bc');
      m.metalness = 1;
      m.roughness = 0.22;
      m.envMapIntensity = 1.05;
      break;
    case 'rimDark':
      m.color.set('#080a12');
      m.metalness = 0.9;
      m.roughness = 0.32;
      m.envMapIntensity = 0.75;
      break;
    case 'caliper':
      m.color.set(carColor);
      m.emissive.set(carColor);
      m.emissiveIntensity = 0.28;
      m.metalness = 0.4;
      m.roughness = 0.35;
      break;
    case 'neon':
      m.color.set(carColor);
      m.emissive.set(carColor);
      m.emissiveIntensity = 1.95;
      m.metalness = 0;
      m.roughness = 0.3;
      break;
    case 'lightFront':
      m.color.set('#c4f4ff');
      m.emissive.setRGB(0.42, 0.85, 1.0);
      m.emissiveIntensity = 2.4;
      m.roughness = 0.25;
      break;
    case 'lightRear':
      m.color.set('#ff2c3c');
      m.emissive.setRGB(1.0, 0.045, 0.055);
      m.emissiveIntensity = 2.9;
      m.roughness = 0.25;
      break;
    default:
      m.envMapIntensity = 0.8;
      break;
  }
  m.needsUpdate = true;
  return m;
}

function applyCarColor(mats: Map<string, THREE.MeshPhysicalMaterial>, carColor: string): void {
  const body = mats.get('body');
  if (body) body.color.set(carColor);
  const caliper = mats.get('caliper');
  if (caliper) {
    caliper.color.set(carColor);
    caliper.emissive.set(carColor);
  }
  const neon = mats.get('neon');
  if (neon) {
    neon.color.set(carColor);
    neon.emissive.set(carColor);
  }
}

// ── Engine ──────────────────────────────────────────────────────────────────
export type StagePhase = 'loading' | 'ready' | 'no-cars';

interface StageEngine {
  resize: (width: number, height: number) => void;
  setCarColors: (colorA: string, colorB: string) => void;
  setInputs: (values: RaceControllerValues, reducedMotion: boolean) => void;
  dispose: () => void;
}

type FxMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

interface CarFx {
  shadow: FxMesh;
  underglow: FxMesh;
  beam: FxMesh;
  trail: FxMesh;
  halo: FxMesh;
}

interface CarVisual {
  group: THREE.Group;
  mats: Map<string, THREE.MeshPhysicalMaterial>;
}

interface CreateStageArgs {
  host: HTMLDivElement;
  width: number;
  height: number;
  values: RaceControllerValues;
  carA: CarSpec;
  carB: CarSpec;
  reducedMotion: boolean;
  onStatus: (phase: StagePhase) => void;
}

function createStage(args: CreateStageArgs): StageEngine {
  const { host } = args;
  let width = Math.max(Math.round(args.width), 1);
  let height = Math.max(Math.round(args.height), 1);
  let inputs = args.values;
  let reducedMotion = args.reducedMotion;
  let colorA = args.carA.color;
  let colorB = args.carB.color;
  let disposed = false;

  const canvas = document.createElement('canvas');
  canvas.style.position = 'absolute';
  canvas.style.top = '0';
  canvas.style.left = '0';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';
  host.appendChild(canvas);

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
  } catch (err) {
    canvas.remove();
    throw err;
  }
  renderer.setClearColor(0x03020a, 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x03020a);

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, CAMERA_NEAR, CAMERA_FAR);
  camera.position.set(0, FOCUS_Y + CAMERA_DISTANCE * PITCH_SIN, CAMERA_DISTANCE * PITCH_COS);
  // Orientation is constant: the camera only ever translates along world X
  // (no yaw, no roll), so the look-at is computed once here.
  camera.lookAt(0, FOCUS_Y, 0);
  camera.updateMatrixWorld();

  // Lighting: neon environment + a few directional accents for crisp highlights.
  const envRT = createEnvironment(renderer);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.62;
  const keyLight = new THREE.DirectionalLight(new THREE.Color(0.72, 0.84, 1.0), 0.85);
  keyLight.position.set(6, 10, 8);
  const magentaRim = new THREE.DirectionalLight(new THREE.Color(1.0, 0.2, 0.52), 0.95);
  magentaRim.position.set(-8, 4, -2);
  const cyanRim = new THREE.DirectionalLight(new THREE.Color(0.18, 0.72, 1.0), 0.85);
  cyanRim.position.set(3, 3, 9);
  scene.add(keyLight, magentaRim, cyanRim);

  // Shared geometry (unit plane lying flat on the road: local X = track, local Z = depth).
  const groundGeo = new THREE.PlaneGeometry(1, 1);
  groundGeo.rotateX(-Math.PI / 2);
  const trailGeo = groundGeo.clone();
  trailGeo.translate(-0.5, 0, 0);
  // Camera-facing billboard quad (XY plane; the camera never yaws).
  const billboardGeo = new THREE.PlaneGeometry(1, 1);

  // Textures.
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const asphaltTex = makeAsphaltTexture(Math.min(8, maxAniso));
  const glowTex = makeGlowTexture();
  const softBarTex = makeSoftBarTexture();
  const beamTex = makeBeamTexture();
  const trailTex = makeTrailTexture();
  const spillTex = makeSpillTexture();

  // ── Backdrop wall ─────────────────────────────────────────────────────────
  const backdropCanvas = document.createElement('canvas');
  backdropCanvas.width = Math.max(2, Math.round(width * Math.min(window.devicePixelRatio || 1, 2)));
  backdropCanvas.height = Math.max(2, Math.round(height * Math.min(window.devicePixelRatio || 1, 2)));
  const backdropCtx = backdropCanvas.getContext('2d');
  if (!backdropCtx) throw new Error('2D canvas context unavailable');
  const backdropTex = new THREE.CanvasTexture(backdropCanvas);
  backdropTex.colorSpace = THREE.SRGBColorSpace;
  backdropTex.minFilter = THREE.LinearFilter;
  backdropTex.magFilter = THREE.LinearFilter;
  backdropTex.generateMipmaps = false;
  const backdropGeo = new THREE.PlaneGeometry(1, 1);
  const backdropMat = new THREE.MeshBasicMaterial({
    map: backdropTex,
    depthWrite: true,
    fog: false,
  });
  const backdrop = new THREE.Mesh(backdropGeo, backdropMat);
  backdrop.position.z = -MIN_WALL_Z;
  backdrop.frustumCulled = false;
  scene.add(backdrop);

  // ── Reflective road ───────────────────────────────────────────────────────
  const roadGeo = new THREE.PlaneGeometry(ROAD_WIDTH, ROAD_DEPTH);
  roadGeo.rotateX(-Math.PI / 2);
  const reflector = new Reflector(roadGeo, {
    clipBias: 0.003,
    textureWidth: Math.max(180, Math.round(width * 0.3)),
    textureHeight: Math.max(84, Math.round(height * 0.3)),
    color: 0xb2b2c8,
    multisample: 0,
  });
  reflector.position.set(0, 0, 0);
  scene.add(reflector);

  // Dark asphalt veil over the mirror, tiled every 6 m so the grain measures the road.
  // The low-resolution reflection target + this noisy dark veil read as wet asphalt.
  const asphaltGeo = new THREE.PlaneGeometry(ROAD_WIDTH, ROAD_DEPTH);
  asphaltGeo.rotateX(-Math.PI / 2);
  asphaltTex.repeat.set(ROAD_WIDTH / 6, ROAD_DEPTH / 6);
  const asphaltMat = new THREE.MeshBasicMaterial({
    map: asphaltTex,
    transparent: true,
    opacity: 0.66,
    depthWrite: false,
    fog: false,
  });
  const asphalt = new THREE.Mesh(asphaltGeo, asphaltMat);
  asphalt.position.set(0, 0.01, 0);
  asphalt.renderOrder = 1;
  scene.add(asphalt);

  // Horizon light spill on the road: stretched each frame to span the visible
  // ground from the horizon line to the bottom of the viewport, so the neon
  // haze keeps its proportions at every zoom level.
  const spillGeo = new THREE.PlaneGeometry(ROAD_WIDTH, 1);
  spillGeo.rotateX(-Math.PI / 2);
  const spillMat = new THREE.MeshBasicMaterial({
    map: spillTex,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const spill = new THREE.Mesh(spillGeo, spillMat);
  spill.position.set(0, 0.026, -MIN_WALL_Z + 30);
  spill.scale.set(1, 1, 60);
  spill.renderOrder = 2;
  scene.add(spill);

  // ── Road markings ─────────────────────────────────────────────────────────
  // A marking's stroke is re-scaled each frame to keep a couple of pixels on
  // screen when the camera zooms far out (its position/length stay world-true).
  interface Rail {
    mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    baseDepth: number;
    minPx: number;
  }
  const rails: Rail[] = [];
  const addRail = (
    z: number,
    color: THREE.Color,
    baseDepth: number,
    minPx: number,
    opacity: number,
  ): void => {
    const geo = new THREE.PlaneGeometry(ROAD_WIDTH, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, 0.03, z);
    mesh.scale.z = baseDepth;
    mesh.renderOrder = 2;
    scene.add(mesh);
    rails.push({ mesh, baseDepth, minPx });
  };
  // Outer light rails and inner median lines.
  addRail(-RAIL_Z, new THREE.Color(0.22, 1.45, 2.0), 0.075, 2.2, 0.95);
  addRail(RAIL_Z, new THREE.Color(2.0, 0.32, 1.25), 0.075, 2.2, 0.95);
  // Foreground shoulder guide (amber), well outside the near lane.
  addRail(FOREGROUND_RAIL_Z, new THREE.Color(0.9, 0.55, 0.2), 0.035, 1.3, 0.5);

  // Lane-centre dashes, re-spaced at world-metre pitch from chooseGridPitchMeters.
  const dashMat = new THREE.MeshBasicMaterial({
    map: softBarTex,
    color: HDR_AMBER,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const dashes = new THREE.InstancedMesh(groundGeo, dashMat, MAX_DASHES);
  dashes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  dashes.frustumCulled = false;
  dashes.renderOrder = 3;
  dashes.count = 0;
  dashes.position.y = 0.032;
  scene.add(dashes);

  // Start line at world x = 0 plus two marker pylons at the lane edges.
  const startMat = new THREE.MeshBasicMaterial({
    map: softBarTex,
    color: new THREE.Color(1.45, 1.32, 1.15),
    transparent: true,
    opacity: 0.7,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const startLine = new THREE.Mesh(groundGeo, startMat);
  startLine.scale.set(0.11, 1, RAIL_Z * 2 - 0.12);
  startLine.position.set(0, 0.034, 0);
  startLine.renderOrder = 3;
  scene.add(startLine);
  const pylonGeo = new THREE.BoxGeometry(0.06, 0.55, 0.06);
  for (let i = 0; i < 2; i += 1) {
    const side = i === 0 ? -1 : 1;
    const pylonMat = new THREE.MeshBasicMaterial({
      color: side < 0 ? new THREE.Color(0.35, 1.9, 2.6) : new THREE.Color(2.6, 0.42, 1.6),
      fog: false,
    });
    const pylon = new THREE.Mesh(pylonGeo, pylonMat);
    pylon.position.set(0, 0.275, side * RAIL_Z);
    scene.add(pylon);
  }

  // ── Gap bracket ───────────────────────────────────────────────────────────
  // A camera-facing rule floating in the median between the lanes. Its width
  // is exactly |posA - posB| world metres (projected through the one world
  // scale); only its stroke thickness has a minimum pixel size so it stays
  // legible when the camera zooms out. Tick posts pin the two car centres.
  const BRACKET_Y = 0.62;
  const bracketLineMat = new THREE.MeshBasicMaterial({
    map: softBarTex,
    color: new THREE.Color(2.85, 1.72, 0.48),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const bracketGlowMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: new THREE.Color(1.3, 0.75, 0.22),
    transparent: true,
    opacity: 0.32,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const bracketTickMat = new THREE.MeshBasicMaterial({
    map: softBarTex,
    color: HDR_GOLD,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const bracketGlow = new THREE.Mesh(groundGeo, bracketGlowMat);
  bracketGlow.position.set(0, 0.04, 0);
  bracketGlow.scale.set(0.001, 1, 1.15);
  bracketGlow.renderOrder = 5;
  const bracketLine = new THREE.Mesh(billboardGeo, bracketLineMat);
  bracketLine.position.set(0, BRACKET_Y, 0);
  bracketLine.scale.set(0.001, 0.08, 1);
  bracketLine.renderOrder = 6;
  const tickA = new THREE.Mesh(billboardGeo, bracketTickMat);
  tickA.position.set(0, BRACKET_Y, 0);
  tickA.scale.set(0.08, 0.6, 1);
  tickA.renderOrder = 7;
  const tickB = new THREE.Mesh(billboardGeo, bracketTickMat);
  tickB.position.set(0, BRACKET_Y, 0);
  tickB.scale.set(0.08, 0.6, 1);
  tickB.renderOrder = 7;
  scene.add(bracketGlow, bracketLine, tickA, tickB);

  // ── Per-car ground FX (shadow, underglow, headlight pool, light trail) ───
  const makeFx = (laneZ: number, initialColor: string): CarFx => {
    const shadowMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0x000000,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      fog: false,
    });
    const shadow = new THREE.Mesh(groundGeo, shadowMat);
    shadow.position.set(0, 0.012, laneZ);
    shadow.scale.set(5.8, 1, 3.0);
    shadow.renderOrder = 3;

    const underMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: new THREE.Color(initialColor).multiplyScalar(0.95),
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const underglow = new THREE.Mesh(groundGeo, underMat);
    underglow.position.set(0, 0.016, laneZ);
    underglow.scale.set(6.6, 1, 3.8);
    underglow.renderOrder = 4;

    const beamMat = new THREE.MeshBasicMaterial({
      map: beamTex,
      color: new THREE.Color(0.5, 0.8, 1.0),
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const beam = new THREE.Mesh(groundGeo, beamMat);
    beam.position.set(HALF_CAR_LENGTH + 3.6, 0.02, laneZ);
    beam.scale.set(7.2, 1, 2.3);
    beam.renderOrder = 4;

    const trailMat = new THREE.MeshBasicMaterial({
      map: trailTex,
      color: new THREE.Color(initialColor).multiplyScalar(1.4),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const trail = new THREE.Mesh(trailGeo, trailMat);
    trail.position.set(-HALF_CAR_LENGTH, 0.022, laneZ);
    trail.scale.set(1, 1, 1.9);
    trail.visible = false;
    trail.renderOrder = 4;

    // Zoom-out readability halo: only fades in once the car itself becomes
    // small on screen (a glow marker, never a change to position or scale).
    const haloMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: new THREE.Color(initialColor).multiplyScalar(1.6),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      fog: false,
    });
    const halo = new THREE.Mesh(billboardGeo, haloMat);
    halo.position.set(0, 0.56, laneZ);
    halo.scale.set(2.4, 2.0, 1);
    halo.renderOrder = 8;
    halo.visible = false;

    shadow.visible = false;
    underglow.visible = false;
    beam.visible = false;
    scene.add(shadow, underglow, beam, trail, halo);
    return { shadow, underglow, beam, trail, halo };
  };
  const fxA = makeFx(-LANE_Z, colorA);
  const fxB = makeFx(LANE_Z, colorB);

  // ── Speed streaks (decorative ground light trails, reducedMotion off) ────
  interface StreakSeed {
    u: number;
    z: number;
    len: number;
    wid: number;
    r: number;
    g: number;
    b: number;
  }
  const streakSeeds: StreakSeed[] = (() => {
    const rng = mulberry32(0x51ea4c);
    const palette: Array<[number, number, number]> = [
      [0.4, 1.55, 2.15],
      [2.15, 0.38, 1.35],
      [1.95, 1.25, 0.42],
      [1.05, 1.15, 1.75],
    ];
    const arr: StreakSeed[] = [];
    for (let i = 0; i < MAX_STREAKS; i += 1) {
      const zPick = rng();
      const z =
        zPick < 0.34
          ? (rng() - 0.5) * 1.7 // median
          : zPick < 0.67
            ? -RAIL_Z + 0.25 + (rng() - 0.5) * 0.4 // outer shoulder (far)
            : RAIL_Z - 0.25 + (rng() - 0.5) * 0.4; // outer shoulder (near)
      const c = palette[Math.floor(rng() * palette.length)] ?? palette[0]!;
      arr.push({
        u: rng(),
        z,
        len: 2.0 + rng() * 4.0,
        wid: 0.03 + rng() * 0.03,
        r: c[0],
        g: c[1],
        b: c[2],
      });
    }
    return arr;
  })();
  const streakMat = new THREE.MeshBasicMaterial({
    map: softBarTex,
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const streaks = new THREE.InstancedMesh(groundGeo, streakMat, MAX_STREAKS);
  streaks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  streaks.frustumCulled = false;
  streaks.renderOrder = 4;
  streaks.visible = false;
  const streakTint = new THREE.Color();
  for (let i = 0; i < MAX_STREAKS; i += 1) {
    const s = streakSeeds[i];
    if (!s) continue;
    streakTint.setRGB(s.r, s.g, s.b);
    streaks.setColorAt(i, streakTint);
  }
  if (streaks.instanceColor) streaks.instanceColor.needsUpdate = true;
  streaks.position.y = 0.036;
  scene.add(streaks);

  // ── Post-processing ───────────────────────────────────────────────────────
  const dprOf = (): number => Math.min(window.devicePixelRatio || 1, 2);
  const composerTarget = new THREE.WebGLRenderTarget(
    Math.max(1, Math.round(width * dprOf())),
    Math.max(1, Math.round(height * dprOf())),
    { type: THREE.HalfFloatType, samples: 4 },
  );
  const composer = new EffectComposer(renderer, composerTarget);
  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.4, 0.6, 0.8);
  const outputPass = new OutputPass();
  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(outputPass);

  // ── Cars (loaded asynchronously from the embedded GLB) ────────────────────
  let carA: CarVisual | null = null;
  let carB: CarVisual | null = null;
  let modelSource: THREE.Object3D | null = null;
  let modelScale = 1;
  let modelOffset = new THREE.Vector3();

  const instantiateCar = (carColor: string, laneZ: number): CarVisual => {
    if (!modelSource) throw new Error('car model not loaded');
    const model = modelSource.clone(true);
    model.scale.setScalar(modelScale);
    model.position.copy(modelOffset);
    const mats = new Map<string, THREE.MeshPhysicalMaterial>();
    model.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (!srcMat) return;
      const kind = srcMat.name || 'default';
      let tuned = mats.get(kind);
      if (!tuned) {
        tuned = tuneCarMaterial(srcMat, carColor);
        mats.set(kind, tuned);
      }
      mesh.material = tuned;
    });
    const group = new THREE.Group();
    group.position.set(0, 0, laneZ);
    group.add(model);
    group.visible = false;
    scene.add(group);
    return { group, mats };
  };

  const applyFxColors = (): void => {
    fxA.underglow.material.color.set(colorA).multiplyScalar(0.95);
    fxA.trail.material.color.set(colorA).multiplyScalar(1.4);
    fxA.halo.material.color.set(colorA).multiplyScalar(1.6);
    fxB.underglow.material.color.set(colorB).multiplyScalar(0.95);
    fxB.trail.material.color.set(colorB).multiplyScalar(1.4);
    fxB.halo.material.color.set(colorB).multiplyScalar(1.6);
  };
  applyFxColors();

  const onModelLoaded = (gltf: GLTF): void => {
    if (disposed) {
      gltf.scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry.dispose();
          const m = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (let i = 0; i < m.length; i += 1) m[i]?.dispose();
        }
      });
      return;
    }
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    if (size.x > 0.01) {
      // Same world scale as the gap: the model is exactly CAR_LENGTH_M long.
      modelScale = CAR_LENGTH_M / size.x;
      modelOffset = new THREE.Vector3(-center.x * modelScale, -box.min.y * modelScale, -center.z * modelScale);
      modelSource = root;
      carA = instantiateCar(colorA, -LANE_Z);
      carB = instantiateCar(colorB, LANE_Z);
      carA.group.visible = true;
      carB.group.visible = true;
      applyCarColor(carA.mats, colorA);
      applyCarColor(carB.mats, colorB);
      fxA.shadow.visible = true;
      fxA.underglow.visible = true;
      fxA.beam.visible = true;
      fxA.halo.visible = true;
      fxB.shadow.visible = true;
      fxB.underglow.visible = true;
      fxB.beam.visible = true;
      fxB.halo.visible = true;
      args.onStatus('ready');
    } else {
      args.onStatus('no-cars');
    }
  };

  const onModelError = (error: unknown): void => {
    if (disposed) return;
    console.warn('[RaceView.web] car model could not be parsed:', error);
    args.onStatus('no-cars');
  };

  try {
    const loader = new GLTFLoader();
    const buffer = decodeCarGlb();
    loader.parse(buffer, '', onModelLoaded, onModelError);
  } catch (err) {
    onModelError(err);
  }

  // ── Sizing ────────────────────────────────────────────────────────────────
  let bdDpr = 1;
  let sized = false;

  const repaintBackdrop = (bandPxCanvas: number): void => {
    paintBackdrop(backdropCtx, backdropCanvas.width, backdropCanvas.height, bandPxCanvas, bdDpr);
    backdropTex.needsUpdate = true;
  };

  /**
   * Distance (metres, positive) at which the backdrop wall sits behind z = 0.
   * Chosen so its base projects to HORIZON_FRAC of the stage height at the
   * current camera scale, clamped to stay behind the lanes and on the road.
   */
  const wallZFor = (scale: number): number => {
    const targetUp = ((0.5 - HORIZON_FRAC) * height) / Math.max(scale, 1e-4);
    return Math.max(
      MIN_WALL_Z,
      Math.min(MAX_WALL_Z, (targetUp + FOCUS_Y * PITCH_COS) / PITCH_SIN),
    );
  };

  const applySize = (): void => {
    const dpr = dprOf();
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    composer.setPixelRatio(dpr);
    composer.setSize(width, height);
    // Low-resolution reflection target: bilinear upsampling softens the mirror
    // into a wet-asphalt sheen instead of a razor-sharp duplicate.
    const rt = reflector.getRenderTarget();
    rt.setSize(
      Math.max(180, Math.round(width * dpr * 0.3)),
      Math.max(84, Math.round(height * dpr * 0.3)),
    );
    bdDpr = dpr;
    const cw = Math.max(2, Math.round(width * bdDpr));
    const ch = Math.max(2, Math.round(height * bdDpr));
    if (backdropCanvas.width !== cw || backdropCanvas.height !== ch) {
      backdropCanvas.width = cw;
      backdropCanvas.height = ch;
    }
    // Repaint immediately so the first rendered frame already has a backdrop.
    const approxScale = Math.max(
      (width * (1 - 2 * DEFAULT_CAMERA.edgeMarginFraction)) / DEFAULT_CAMERA.minSpanMeters,
      DEFAULT_CAMERA.minPixelsPerMeter,
    );
    const horizonUp = wallZFor(approxScale) * PITCH_SIN - FOCUS_Y * PITCH_COS;
    const horizonY = height / 2 - horizonUp * approxScale;
    const bandFrac = Math.max(0, Math.min(1, horizonY / (height * BACKDROP_OVERSCAN)));
    repaintBackdrop(bandFrac * ch);
    backdropDirty = true;
    camDirty = true;
    sized = true;
  };

  const resize = (w: number, h: number): void => {
    const nw = Math.max(Math.round(w), 1);
    const nh = Math.max(Math.round(h), 1);
    if (sized && nw === width && nh === height) return;
    width = nw;
    height = nh;
    applySize();
  };

  // ── Per-frame state ────────────────────────────────────────────────────────
  let camScale = -1;
  let camCenter = 0;
  let camDirty = true;
  let backdropDirty = true;
  let backdropBand = -1;
  let prevPosA = NaN;
  let prevPosB = NaN;
  let speedEma = 0;
  let trailOpacity = 0;
  let streakOpacity = 0;
  let lastTime = 0;
  let rafId = 0;
  let lastPitch = -1;

  const tmpPos = new THREE.Vector3();
  const tmpScale = new THREE.Vector3();
  const tmpMat = new THREE.Matrix4();
  const IDENTITY_QUAT = new THREE.Quaternion();

  const frame = (nowMs: number): void => {
    if (disposed) return;
    rafId = requestAnimationFrame(frame);

    const dt = lastTime > 0 ? Math.min(Math.max((nowMs - lastTime) / 1000, 0), MAX_DT) : 0;
    lastTime = nowMs;

    const posA = inputs.positionA.value;
    const posB = inputs.positionB.value;

    // ── Camera: identical zoom/framing rule to the native RaceView ──────────
    const edgeMargin = DEFAULT_CAMERA.edgeMarginFraction;
    const gap = Math.abs(posA - posB);
    const requiredSpan = Math.max(gap + CAR_LENGTH_M, DEFAULT_CAMERA.minSpanMeters);
    const usableWidth = Math.max(width, 1) * (1 - 2 * edgeMargin);
    const targetScale = Math.max(usableWidth / requiredSpan, DEFAULT_CAMERA.minPixelsPerMeter);
    const targetCenter = (posA + posB) / 2;

    let cameraMoved = camDirty;
    if (camScale < 0 || reducedMotion) {
      if (camScale !== targetScale || camCenter !== targetCenter) cameraMoved = true;
      camScale = targetScale;
      camCenter = targetCenter;
    } else if (dt > 0) {
      const alpha = 1 - Math.exp(-CAMERA_SMOOTH_HZ * dt);
      const ns = camScale + (targetScale - camScale) * alpha;
      const nc = camCenter + (targetCenter - camCenter) * alpha;
      if (ns !== camScale || nc !== camCenter) cameraMoved = true;
      camScale = ns;
      camCenter = nc;
    }
    // Framing guard: the 5 Hz centre smoothing lags a moving midpoint by about
    // v/5 metres, which would otherwise carry the leading car past the edge the
    // +4.7 m required span was meant to keep it inside. Clamp the smoothed
    // centre to the band where both full cars stay visible; during gentle
    // motion the clamp is inactive and pure exponential smoothing runs.
    if (camScale > 0) {
      const halfVisible = width / (2 * camScale);
      const maxLag = Math.max(0, halfVisible - HALF_CAR_LENGTH - 0.5 - gap * 0.5);
      if (camCenter > targetCenter + maxLag) {
        camCenter = targetCenter + maxLag;
        cameraMoved = true;
      } else if (camCenter < targetCenter - maxLag) {
        camCenter = targetCenter - maxLag;
        cameraMoved = true;
      }
    }
    camDirty = false;

    // Orthographic projection: horizontal pixels-per-metre === camScale exactly.
    const halfW = width / (2 * camScale);
    const halfH = height / (2 * camScale);
    if (camera.right !== halfW || camera.top !== halfH || camera.left !== -halfW || camera.bottom !== -halfH) {
      camera.left = -halfW;
      camera.right = halfW;
      camera.top = halfH;
      camera.bottom = -halfH;
      camera.updateProjectionMatrix();
    }
    camera.position.x = camCenter;
    camera.updateMatrixWorld();

    // ── Backdrop wall: pins the neon horizon at HORIZON_FRAC of the stage ────
    const wallZ = wallZFor(camScale);
    const horizonUp = wallZ * PITCH_SIN - FOCUS_Y * PITCH_COS;
    const horizonY = height / 2 - horizonUp * camScale;
    const bandFrac = Math.max(0, Math.min(1, horizonY / (height * BACKDROP_OVERSCAN)));
    const Wp = (width / camScale) * BACKDROP_OVERSCAN;
    const Hp = (height / camScale / PITCH_COS) * BACKDROP_OVERSCAN;
    backdrop.scale.set(Wp, Hp, 1);
    backdrop.position.set(camCenter, Hp * 0.5, -wallZ - 0.01);
    const bandPxCanvas = bandFrac * backdropCanvas.height;
    if (bandFrac > 0.002 && (backdropDirty || Math.abs(bandPxCanvas - backdropBand) > 0.75)) {
      backdropDirty = false;
      backdropBand = bandPxCanvas;
      repaintBackdrop(bandPxCanvas);
    }
    backdrop.visible = bandFrac > 0.002;

    // The neon road haze always spans horizon -> bottom of the visible ground,
    // so zooming out reveals more reflective highway instead of dead asphalt.
    const zBottom = (halfH - FOCUS_Y * PITCH_COS) / PITCH_SIN;
    const spillDepth = Math.max(9, zBottom + wallZ + 1.5);
    spill.scale.z = spillDepth;
    spill.position.set(camCenter, 0.026, -wallZ + spillDepth * 0.5);

    // Marking strokes keep a minimum on-screen thickness at any zoom.
    const pxPerDepth = PITCH_SIN * camScale;
    for (let i = 0; i < rails.length; i += 1) {
      const r = rails[i];
      if (!r) continue;
      const d = Math.max(r.baseDepth, r.minPx / pxPerDepth);
      if (r.mesh.scale.z !== d) r.mesh.scale.z = d;
    }
    const startThick = Math.max(0.11, 1.6 / camScale);
    if (startLine.scale.x !== startThick) startLine.scale.x = startThick;

    // ── Lane dashes at world-metre pitch from the camera scale ──────────────
    const pitch = chooseGridPitchMeters(camScale, 90);
    if (pitch !== lastPitch || cameraMoved) {
      lastPitch = pitch;
      const dashLen = pitch * 0.42;
      const viewLeft = camCenter - halfW;
      const viewRight = camCenter + halfW;
      const firstCell = Math.floor(viewLeft / pitch) - 1;
      const needed = Math.min(MAX_DASHES, Math.ceil((viewRight - viewLeft) / pitch) + 3);
      tmpScale.set(dashLen, 1, Math.max(0.085, 2.1 / pxPerDepth));
      for (let i = 0; i < needed; i += 1) {
        tmpPos.set((firstCell + i) * pitch + pitch * 0.5, 0, 0);
        tmpMat.compose(tmpPos, IDENTITY_QUAT, tmpScale);
        dashes.setMatrixAt(i, tmpMat);
      }
      dashes.count = needed;
      dashes.instanceMatrix.needsUpdate = true;
    }

    // ── Cars + ground FX ────────────────────────────────────────────────────
    let speedNow = 0;
    if (Number.isFinite(prevPosA) && Number.isFinite(prevPosB) && dt > 0) {
      speedNow = (Math.abs(posA - prevPosA) + Math.abs(posB - prevPosB)) / (2 * dt);
      if (!Number.isFinite(speedNow)) speedNow = 0;
      speedNow = Math.min(speedNow, 140);
      const k = 1 - Math.exp(-7 * dt);
      speedEma += (speedNow - speedEma) * k;
    }
    prevPosA = posA;
    prevPosB = posB;

    if (carA) carA.group.position.x = posA;
    if (carB) carB.group.position.x = posB;

    fxA.shadow.position.x = posA;
    fxA.underglow.position.x = posA;
    fxA.beam.position.x = posA + HALF_CAR_LENGTH + 3.6;
    fxA.trail.position.x = posA - HALF_CAR_LENGTH;
    fxB.shadow.position.x = posB;
    fxB.underglow.position.x = posB;
    fxB.beam.position.x = posB + HALF_CAR_LENGTH + 3.6;
    fxB.trail.position.x = posB - HALF_CAR_LENGTH;

    // Zoom-out readability halos: fade in only once a car gets small on screen.
    const carsReady = carA !== null && carB !== null;
    const haloStrength = Math.max(0, Math.min(1, (22 - camScale) / 10)) * 0.95;
    const haloOn = carsReady && haloStrength > 0.01;
    fxA.halo.visible = haloOn;
    fxB.halo.visible = haloOn;
    if (haloOn) {
      const hs = Math.max(2.4, 48 / camScale);
      fxA.halo.material.opacity = haloStrength;
      fxB.halo.material.opacity = haloStrength;
      fxA.halo.scale.set(hs, hs * 0.82, 1);
      fxB.halo.scale.set(hs, hs * 0.82, 1);
      fxA.halo.position.x = posA;
      fxB.halo.position.x = posB;
    }

    // Light trails and speed streaks: decorative only, off for reducedMotion.
    const motionAllowed = !reducedMotion;
    const trailTarget = motionAllowed && speedEma > 0.8 ? Math.min(speedEma / 22, 1) * 0.62 : 0;
    const streakTarget = motionAllowed && speedEma > 1.2 ? Math.min(speedEma / 26, 1) * 0.76 : 0;
    const fade = dt > 0 ? 1 - Math.exp(-8 * dt) : 0;
    trailOpacity += (trailTarget - trailOpacity) * fade;
    streakOpacity += (streakTarget - streakOpacity) * fade;
    if (!motionAllowed) {
      trailOpacity = 0;
      streakOpacity = 0;
    }
    const trailVisible = trailOpacity > 0.012;
    fxA.trail.visible = trailVisible;
    fxB.trail.visible = trailVisible;
    if (trailVisible) {
      const len = Math.max(0.7, Math.min(speedEma * 0.22, 9));
      fxA.trail.material.opacity = trailOpacity;
      fxB.trail.material.opacity = trailOpacity;
      fxA.trail.scale.x = len;
      fxB.trail.scale.x = len;
    }

    const streaksVisible = streakOpacity > 0.012;
    streaks.visible = streaksVisible;
    if (streaksVisible) {
      streakMat.opacity = streakOpacity;
      const span = (width / camScale) * 1.3;
      const speedFactor = 0.65 + 0.35 * Math.min(speedEma / 34, 1);
      for (let i = 0; i < MAX_STREAKS; i += 1) {
        const s = streakSeeds[i];
        if (!s) continue;
        let rel = (s.u * span - camCenter) % span;
        if (rel < 0) rel += span;
        tmpPos.set(camCenter - span * 0.5 + rel, 0, s.z);
        tmpScale.set(s.len * speedFactor, 1, Math.max(s.wid, 1.8 / pxPerDepth));
        tmpMat.compose(tmpPos, IDENTITY_QUAT, tmpScale);
        streaks.setMatrixAt(i, tmpMat);
      }
      streaks.instanceMatrix.needsUpdate = true;
    }

    // ── Gap bracket: exact |posA - posB| world metres between the car centres
    const showBracket = gap > 0.02;
    bracketGlow.visible = showBracket;
    bracketLine.visible = showBracket;
    tickA.visible = showBracket;
    tickB.visible = showBracket;
    if (showBracket) {
      const mid = (posA + posB) * 0.5;
      const lineH = Math.max(0.085, 3.0 / camScale);
      const tickW = Math.max(0.075, 2.4 / camScale);
      const tickH = Math.max(0.62, 18 / camScale);
      bracketLine.position.x = mid;
      bracketLine.scale.set(gap, lineH, 1);
      tickA.position.x = posA;
      tickA.scale.set(tickW, tickH, 1);
      tickB.position.x = posB;
      tickB.scale.set(tickW, tickH, 1);
      bracketGlow.position.x = mid;
      bracketGlow.scale.set(gap + 1.2, 1, 1.15);
    }

    composer.render();
  };

  applySize();
  rafId = requestAnimationFrame(frame);

  const setInputs = (values: RaceControllerValues, rm: boolean): void => {
    inputs = values;
    reducedMotion = rm;
  };

  const setCarColors = (nextA: string, nextB: string): void => {
    colorA = nextA;
    colorB = nextB;
    if (carA) applyCarColor(carA.mats, colorA);
    if (carB) applyCarColor(carB.mats, colorB);
    applyFxColors();
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(rafId);
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const textures = new Set<THREE.Texture>();
    scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) geometries.add(mesh.geometry);
      const mat = (mesh as { material?: THREE.Material | THREE.Material[] }).material;
      const list = Array.isArray(mat) ? mat : mat ? [mat] : [];
      for (let i = 0; i < list.length; i += 1) {
        const m = list[i];
        if (!m) continue;
        materials.add(m);
        const record = m as unknown as Record<string, unknown>;
        for (const key of Object.keys(record)) {
          const value = record[key];
          if (value && (value as THREE.Texture).isTexture) textures.add(value as THREE.Texture);
        }
      }
    });
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
    backdropTex.dispose();
    envRT.dispose();
    reflector.dispose();
    composer.dispose();
    renderer.dispose();
    try {
      renderer.forceContextLoss();
    } catch {
      // Context may already be gone.
    }
    canvas.remove();
  };

  return { resize, setCarColors, setInputs, dispose };
}

// ── React component ─────────────────────────────────────────────────────────
interface Props {
  values: RaceControllerValues;
  carA: CarSpec;
  carB: CarSpec;
  width: number;
  height: number;
  reducedMotion: boolean;
}

const FILL = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 };
const SANS_FONT = '"Chakra Petch", system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const MONO_FONT = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

export function RaceView({
  values,
  carA,
  carB,
  width,
  height,
  reducedMotion,
}: Props): React.ReactElement {
  const hostRef = useRef<View>(null);
  const engineRef = useRef<StageEngine | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'no-cars' | 'fallback'>('loading');
  const initRef = useRef({ values, carA, carB, width, height, reducedMotion });
  initRef.current = { values, carA, carB, width, height, reducedMotion };

  useEffect(() => {
    const host = hostRef.current as unknown as HTMLDivElement | null;
    if (!host) return undefined;
    const init = initRef.current;
    let engine: StageEngine;
    let engineDisposed = false;
    try {
      engine = createStage({
        host,
        width: init.width,
        height: init.height,
        values: init.values,
        carA: init.carA,
        carB: init.carB,
        reducedMotion: init.reducedMotion,
        onStatus: (nextPhase) => {
          if (!engineDisposed) setPhase(nextPhase);
        },
      });
    } catch (err) {
      console.warn('[RaceView.web] WebGL stage unavailable:', err);
      host.replaceChildren();
      setPhase('fallback');
      return undefined;
    }
    engineRef.current = engine;
    return () => {
      engineDisposed = true;
      if (engineRef.current === engine) engineRef.current = null;
      engine.dispose();
    };
  }, []);

  useEffect(() => {
    engineRef.current?.resize(width, height);
  }, [width, height]);

  useEffect(() => {
    engineRef.current?.setCarColors(carA.color, carB.color);
  }, [carA.color, carB.color]);

  useEffect(() => {
    engineRef.current?.setInputs(values, reducedMotion);
  }, [values, reducedMotion]);

  const tagTopA = Math.max(height * 0.5 - height * 0.34 - 22, 8);
  const tagTopB = Math.min(Math.max(height * 0.5 + 4, tagTopA + 28), Math.max(8, height - 32));
  const tagMaxWidth = Math.max(80, width * 0.6);

  return (
    <View style={[styles.root, { width, height }]}>
      {phase !== 'fallback' && <View ref={hostRef} style={styles.canvasHost} collapsable={false} />}
      {phase === 'fallback' && <FallbackStage height={height} />}

      {/* Glassy lane name pills, anchored per lane like the native view. */}
      <View pointerEvents="none" style={styles.overlay}>
        <View style={[styles.tag, { top: tagTopA, maxWidth: tagMaxWidth }]}>
          <View style={[styles.tagDot, { backgroundColor: carA.color }]} />
          <Text style={styles.tagText} numberOfLines={1}>
            {carA.name}
          </Text>
        </View>
        <View style={[styles.tag, { top: tagTopB, maxWidth: tagMaxWidth }]}>
          <View style={[styles.tagDot, { backgroundColor: carB.color }]} />
          <Text style={styles.tagText} numberOfLines={1}>
            {carB.name}
          </Text>
        </View>
      </View>

      {phase === 'loading' && (
        <View pointerEvents="none" style={styles.noticeCenter}>
          <View style={styles.noticePill}>
            <Text style={styles.noticeText}>LOADING NIGHT RUN…</Text>
          </View>
        </View>
      )}
      {phase === 'no-cars' && (
        <View pointerEvents="none" style={styles.noticeTop}>
          <View style={styles.noticePill}>
            <Text style={styles.noticeText}>CAR MODEL UNAVAILABLE · TRACK ONLY</Text>
          </View>
        </View>
      )}
    </View>
  );
}

/** Shown only when WebGL cannot start: a pure-view dark synthwave gradient. */
function FallbackStage({ height }: { height: number }): React.ReactElement {
  const horizonTop = Math.round(height * 0.42);
  return (
    <View style={styles.fallback} pointerEvents="none">
      <LinearGradient
        colors={['#04030c', '#110a2e', '#3a1152', '#0b1830']}
        locations={[0, 0.45, 0.78, 1]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={['rgba(255,70,160,0)', 'rgba(255,70,160,0.45)', 'rgba(90,225,255,0.6)']}
        style={[styles.fallbackHorizon, { top: horizonTop - 40, height: 40 }]}
      />
      <View style={[styles.fallbackGround, { top: horizonTop }]}>
        <View style={[styles.fallbackLane, { top: '28%' }]} />
        <View style={[styles.fallbackLane, { top: '58%' }]} />
      </View>
      <Text style={styles.fallbackText}>WEBGL UNAVAILABLE · SIMPLIFIED STAGE</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    overflow: 'hidden',
    borderRadius: 14,
    backgroundColor: '#03020a',
    borderWidth: 1,
    borderColor: '#242544',
  },
  canvasHost: {
    ...FILL,
  },
  overlay: {
    ...FILL,
  },
  tag: {
    position: 'absolute',
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 5,
    paddingLeft: 8,
    paddingRight: 12,
    borderRadius: 999,
    backgroundColor: 'rgba(7,9,22,0.66)',
    borderWidth: 1,
    borderColor: 'rgba(150,185,255,0.26)',
  },
  tagDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  tagText: {
    color: '#F2F6FF',
    fontFamily: SANS_FONT,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.0,
  },
  noticeCenter: {
    ...FILL,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noticeTop: {
    position: 'absolute',
    top: 10,
    right: 10,
    alignItems: 'flex-end',
  },
  noticePill: {
    backgroundColor: 'rgba(6,8,20,0.74)',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(140,180,255,0.25)',
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  noticeText: {
    color: 'rgba(214,230,255,0.88)',
    fontFamily: MONO_FONT,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.8,
  },
  fallback: {
    ...FILL,
  },
  fallbackHorizon: {
    position: 'absolute',
    left: 0,
    right: 0,
  },
  fallbackGround: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#070912',
    borderTopWidth: 1,
    borderTopColor: 'rgba(120,235,255,0.55)',
  },
  fallbackLane: {
    position: 'absolute',
    left: '10%',
    right: '10%',
    height: 2,
    borderRadius: 1,
    backgroundColor: 'rgba(255,176,32,0.35)',
  },
  fallbackText: {
    position: 'absolute',
    left: 12,
    bottom: 10,
    color: 'rgba(190,210,240,0.7)',
    fontFamily: MONO_FONT,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1.4,
  },
});
