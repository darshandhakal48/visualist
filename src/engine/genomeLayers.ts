import { getFontFamily, lerpColor, rgbToCss, type RgbColor } from './presets';
import {
  shiftRgbHue,
  type ActiveChoreography,
  type AudioBandRoute,
  type ChromaticPaletteRgb,
  type ColorDynamics,
  type ColorRole,
  type GenomeLayer,
  type GenomeTypography,
  type SymmetryMode,
} from './genome';
import type { AudioBands } from './audioMath';
import {
  applyScrimToLuminance,
  computeEffectiveBgLuminanceFromRgba,
  computeRelativeLuminance,
  computeScrimTint,
  computeSmartTextColor,
  computeWireframeClearanceAlpha,
  resolveEffectiveTextIntegration,
  resolveRibbonContrastPair,
  resolveTextSafeZone,
} from './textLegibility';

export interface LayerRenderEnv {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  time: number;
  rawTime: number;
  dt: number;
  bands: AudioBands;
  beatPulse: number;
  dropPulse: number;
  freqData: Uint8Array;
  palette: ChromaticPaletteRgb;
  colorDynamics: ColorDynamics;
  typography: GenomeTypography;
  showText?: boolean;
  showCornerMeta?: boolean;
  symmetry: { mode: SymmetryMode; folds: number; warp: number; projection: 'flat' | 'perspective' | 'spherical' };
  choreography: ActiveChoreography;
  bpm: number;
  detailScale?: number;
  shaderScale?: number;
  deferTypography?: boolean;
  hasActiveHeadline?: boolean;
  sampledBgLum?: number;
}

function bandValue(bands: AudioBands, route: AudioBandRoute): number {
  switch (route) {
    case 'sub':
      return bands.sub;
    case 'lowMid':
      return bands.lowMid;
    case 'highMid':
      return bands.highMid;
    case 'air':
      return bands.air;
    case 'transient':
      return bands.transient;
    default:
      return bands.energy;
  }
}

function pickColor(palette: ChromaticPaletteRgb, role: ColorRole): RgbColor {
  switch (role) {
    case 'primary':
      return palette.primary;
    case 'secondary':
      return palette.secondary;
    case 'accent':
      return palette.accent;
    case 'highlight':
      return palette.highlight;
    case 'shadowTint':
      return palette.shadowTint;
    default:
      return palette.primary;
  }
}

// =========================================================================
// 1. REAL-TIME CHROMATIC DOMAIN-WARPED GLSL FLUID FIELD
// =========================================================================
const FLUID_VS = `
attribute vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FLUID_FS = `
precision highp float;

uniform vec2 u_res;
uniform float u_time;
uniform float u_sub;
uniform float u_mid;
uniform float u_air;
uniform float u_beat;
uniform float u_warp;
uniform float u_folds;
uniform float u_density;
uniform float u_contrast;
uniform float u_hueShift;
uniform vec3 u_bg;
uniform vec3 u_shadow;
uniform vec3 u_primary;
uniform vec3 u_secondary;
uniform vec3 u_accent;
uniform vec3 u_highlight;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = rot * p * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

float field(vec2 p, float t, float warpAmt) {
  vec2 q = vec2(
    fbm(p + vec2(0.0, 0.0) + t * 0.14),
    fbm(p + vec2(5.2, 1.3) - t * 0.12)
  );
  vec2 r = vec2(
    fbm(p + warpAmt * q + vec2(1.7, 9.2) + t * 0.16),
    fbm(p + warpAmt * q + vec2(8.3, 2.8) - t * 0.13)
  );
  return fbm(p + warpAmt * 1.15 * r);
}

vec3 hueRotate(vec3 col, float angle) {
  const vec3 k = vec3(0.57735);
  float cosA = cos(angle);
  return col * cosA + cross(k, col) * sin(angle) + k * dot(k, col) * (1.0 - cosA);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_res) / min(u_res.x, u_res.y);
  float dist = length(uv);

  // Subtle kaleidoscopic symmetry folding when u_folds >= 3
  if (u_folds >= 3.0) {
    float ang = atan(uv.y, uv.x);
    float sector = 6.2831853 / u_folds;
    ang = abs(mod(ang, sector) - sector * 0.5);
    uv = vec2(cos(ang), sin(ang)) * dist;
  }

  // Sub-bass lens breathing
  uv *= 1.0 - (u_sub * 0.14 + u_beat * 0.07) * exp(-dist * 1.15);

  float warpAmt = 1.35 + u_warp * 2.5 + u_sub * 1.8 + u_beat * 0.7;
  vec2 p = uv * (1.35 + u_density * 1.45 + u_mid * 0.35);

  float eps = 0.02;
  float h = field(p, u_time, warpAmt);
  float hx = field(p + vec2(eps, 0.0), u_time, warpAmt);
  float hy = field(p + vec2(0.0, eps), u_time, warpAmt);

  vec3 normal = normalize(vec3((h - hx) * 12.0, (h - hy) * 12.0, 1.0));
  vec3 viewDir = vec3(0.0, 0.0, 1.0);
  vec3 lightA = normalize(vec3(sin(u_time * 0.42) * 0.85, cos(u_time * 0.31) * 0.72, 0.8));
  vec3 lightB = normalize(vec3(-0.75, -0.5, 0.65));

  float specA = pow(max(dot(reflect(-lightA, normal), viewDir), 0.0), 22.0);
  float specB = pow(max(dot(reflect(-lightB, normal), viewDir), 0.0), 10.0);
  float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 2.3);

  // Full 6-color chromatic ramp with deep studio dark floor (never milky or grayscale)
  float f = smoothstep(0.24, 0.90, h);
  vec3 col = mix(u_bg * 0.85, u_shadow * 0.72, smoothstep(0.18, 0.50, f));
  col = mix(col, u_secondary * 0.86, smoothstep(0.46, 0.78, f) * (0.48 + u_mid * 0.42));
  col = mix(col, u_primary * 0.94, smoothstep(0.64, 0.96, f) * (0.46 + u_sub * 0.44));

  // Sharp iridescent contour ribbons shimmering with air frequencies
  float ribbon = smoothstep(0.84, 0.99, abs(sin(h * 11.0 - u_time * 0.95 + u_air * 2.2)));
  col += u_accent * ribbon * (0.34 + u_air * 0.42 + u_beat * 0.28);

  // Crisp chromatic specular highlights
  col += u_highlight * specA * (0.68 + u_air * 0.52 + u_beat * 0.30);
  col += u_accent * specB * (0.28 + u_mid * 0.26);
  col += mix(u_primary, u_accent, 0.55) * fresnel * (0.30 + u_sub * 0.32);

  // Controlled real-time hue shift driven by harmonic drift + drop flash
  col = max(vec3(0.0), hueRotate(col, u_hueShift));

  // Deep tinted studio edge vignette (preserves shadowTint color)
  float vig = 1.0 - smoothstep(0.28, 1.28, dist);
  col = mix(u_bg * 0.82, col, 0.24 + 0.76 * vig);

  // Rich velvet-dark contrast grade preserving vivid saturation (never milky or pastel)
  float cExp = mix(1.28, 1.72, clamp(u_contrast - 0.8, 0.0, 1.0));
  col = pow(max(col, 0.0), vec3(cExp));
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = max(vec3(0.0), mix(vec3(lum), col, 1.32));
  col = clamp((col / (col + vec3(1.12))) * 1.72, 0.0, 1.0);

  gl_FragColor = vec4(col, 1.0);
}
`;

export class ComposableLayerRenderer {
  private glCanvas: HTMLCanvasElement | null = null;
  private gl: WebGLRenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private vertexShader: WebGLShader | null = null;
  private fragmentShader: WebGLShader | null = null;
  private vertexBuffer: WebGLBuffer | null = null;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private isSoftwareGl = false;
  private glInitAttempted = false;
  private glReady = false;
  private contextLost = false;

  private echoCanvas: HTMLCanvasElement;
  private echoCtx: CanvasRenderingContext2D;
  private orbitalCanvas: HTMLCanvasElement;
  private orbitalCtx: CanvasRenderingContext2D;
  private orbitalCacheKey = '';
  private orbitalCacheSize = 0;
  private orbitalBaseRadius = 0;
  private topoRows: Float32Array[] = [];
  private topoScroll = 0;

  // Pre-allocated scratch RGB colors for zero-churn foreground typography contrast pass
  private readonly scratchScrim: RgbColor = { r: 11, g: 10, b: 9 };
  private readonly scratchInk: RgbColor = { r: 242, g: 237, b: 228 };
  private readonly scratchSecondary: RgbColor = { r: 240, g: 140, b: 190 };
  private readonly scratchGlow: RgbColor = { r: 224, g: 79, b: 46 };
  private readonly scratchRibbonInk: RgbColor = { r: 11, g: 10, b: 9 };
  private readonly scratchRibbonFill: RgbColor = { r: 224, g: 79, b: 46 };
  private readonly scratchMetaInk: RgbColor = { r: 242, g: 237, b: 228 };
  private readonly scratchBadgeCol: RgbColor = { r: 240, g: 220, b: 190 };

  constructor() {
    this.echoCanvas = document.createElement('canvas');
    this.echoCtx = this.echoCanvas.getContext('2d')!;
    this.orbitalCanvas = document.createElement('canvas');
    this.orbitalCtx = this.orbitalCanvas.getContext('2d')!;
    this.resetTopo();
  }

  private resetTopo(): void {
    this.topoRows = [];
    for (let r = 0; r < 26; r++) {
      const arr = new Float32Array(48);
      for (let i = 0; i < 48; i++) {
        const u = i / 47;
        arr[i] = Math.pow(Math.sin(u * Math.PI), 1.8) * (0.14 + 0.1 * Math.sin(r * 0.4 + u * 10));
      }
      this.topoRows.push(arr);
    }
  }

  private ensureFluidGl(): boolean {
    if (this.glReady && !this.contextLost) return true;
    if (this.glInitAttempted && !this.glReady) return false;
    this.glInitAttempted = true;

    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl', { antialias: false, preserveDrawingBuffer: false }) as WebGLRenderingContext | null) ||
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
    if (!gl) return false;

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.glInitAttempted = false;
      this.ensureFluidGl();
    });

    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const r = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
      this.isSoftwareGl = /swiftshader|llvmpipe|software|mesa offscreen/i.test(r);
    }

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };

    const vs = compile(gl.VERTEX_SHADER, FLUID_VS);
    const fs = compile(gl.FRAGMENT_SHADER, FLUID_FS);
    if (!vs || !fs) return false;
    const prog = gl.createProgram();
    if (!prog) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return false;
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.deleteProgram(prog);
      return false;
    }

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.useProgram(prog);

    for (const name of [
      'u_res',
      'u_time',
      'u_sub',
      'u_mid',
      'u_air',
      'u_beat',
      'u_warp',
      'u_folds',
      'u_density',
      'u_contrast',
      'u_hueShift',
      'u_bg',
      'u_shadow',
      'u_primary',
      'u_secondary',
      'u_accent',
      'u_highlight',
    ]) {
      this.uniforms[name] = gl.getUniformLocation(prog, name);
    }

    this.glCanvas = canvas;
    this.gl = gl;
    this.program = prog;
    this.vertexShader = vs;
    this.fragmentShader = fs;
    this.vertexBuffer = buf;
    this.glReady = true;
    return true;
  }

  renderLayer(layer: GenomeLayer, env: LayerRenderEnv): void {
    if (!layer.enabled || layer.opacity <= 0.02) return;
    if (layer.type === 'kineticTypo') {
      if (env.deferTypography || env.showText === false) return;
      this.renderForegroundTypography(layer, env);
      return;
    }

    const { ctx } = env;
    const reactive = bandValue(env.bands, layer.audioBand);
    const layerColor = pickColor(env.palette, layer.colorRole);
    const rawAlpha = Math.max(
      0.08,
      Math.min(1, layer.opacity * (0.68 + env.choreography.intensity * 0.42)),
    );
    const alpha = computeWireframeClearanceAlpha(layer.type, Boolean(env.hasActiveHeadline), rawAlpha);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = layer.blendMode;

    switch (layer.type) {
      case 'fluidField':
        this.renderFluidField(layer, env, reactive);
        break;
      case 'radialHarmonics':
        this.renderWithSymmetry(layer, env, () => this.renderRadialHarmonics(layer, env, reactive, layerColor));
        break;
      case 'topoContours':
        this.renderTopoContours(layer, env, reactive, layerColor);
        break;
      case 'halftoneMatrix':
        this.renderHalftoneMatrix(layer, env, reactive, layerColor);
        break;
      case 'prismSlits':
        this.renderWithSymmetry(layer, env, () => this.renderPrismSlits(layer, env, reactive, layerColor));
        break;
      case 'vectorShards':
        this.renderWithSymmetry(layer, env, () => this.renderVectorShards(layer, env, reactive, layerColor));
        break;
      case 'orbitalArcs':
        this.renderOrbitalArcs(layer, env, reactive, layerColor);
        break;
      case 'feedbackEcho':
        this.renderFeedbackEcho(layer, env, reactive, layerColor);
        break;
    }

    ctx.restore();
  }

  private renderWithSymmetry(layer: GenomeLayer, env: LayerRenderEnv, draw: () => void): void {
    const { ctx, width, height, symmetry } = env;
    const mode = symmetry.mode;
    if (mode === 'none' || layer.type === 'kineticTypo') {
      draw();
      return;
    }

    const cx = width * 0.5;
    const cy = height * 0.5;

    if (mode === 'mirrorX') {
      draw();
      ctx.save();
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
      draw();
      ctx.restore();
      return;
    }

    if (mode === 'mirrorXY') {
      for (const sx of [1, -1]) {
        for (const sy of [1, -1]) {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(sx, sy);
          ctx.translate(-cx, -cy);
          draw();
          ctx.restore();
        }
      }
      return;
    }

    if (mode === 'diagonal') {
      draw();
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI);
      ctx.translate(-cx, -cy);
      draw();
      ctx.restore();
      return;
    }

    if (mode === 'radial') {
      const folds = Math.max(2, Math.min(6, symmetry.folds));
      for (let i = 0; i < folds; i++) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate((i / folds) * Math.PI * 2);
        ctx.translate(-cx, -cy);
        draw();
        ctx.restore();
      }
      return;
    }

    draw();
  }

  private renderFluidField(layer: GenomeLayer, env: LayerRenderEnv, reactive: number): void {
    const { ctx, width, height, palette, colorDynamics, symmetry } = env;
    if (this.ensureFluidGl() && this.gl && this.glCanvas && this.program) {
      const detail = env.detailScale ?? 1.0;
      const requestedShader = env.shaderScale ?? (0.48 + detail * 0.52);
      const scale = this.isSoftwareGl
        ? Math.min(0.36, requestedShader * 0.5)
        : Math.max(0.4, Math.min(1.0, requestedShader));
      const tw = Math.max(140, Math.round(width * scale));
      const th = Math.max(100, Math.round(height * scale));
      if (this.glCanvas.width !== tw || this.glCanvas.height !== th) {
        this.glCanvas.width = tw;
        this.glCanvas.height = th;
      }

      const gl = this.gl;
      gl.viewport(0, 0, tw, th);
      gl.useProgram(this.program);

      const hueDriftRad =
        ((Math.sin(env.rawTime * colorDynamics.harmonicDriftSpeed * 0.9) * 14 +
          env.dropPulse * colorDynamics.beatFlashHueDelta * 0.45 +
          colorDynamics.temperatureShift * 12) *
          Math.PI) /
        180;

      gl.uniform2f(this.uniforms.u_res, tw, th);
      gl.uniform1f(this.uniforms.u_time, env.time * layer.speed + layer.seedOffset * 0.03);
      gl.uniform1f(this.uniforms.u_sub, Math.max(env.bands.sub, reactive * 0.9));
      gl.uniform1f(this.uniforms.u_mid, env.bands.lowMid * 0.55 + env.bands.highMid * 0.45);
      gl.uniform1f(this.uniforms.u_air, env.bands.air);
      gl.uniform1f(this.uniforms.u_beat, env.beatPulse);
      gl.uniform1f(this.uniforms.u_warp, symmetry.warp);
      gl.uniform1f(this.uniforms.u_folds, symmetry.mode === 'radial' ? symmetry.folds : 0);
      gl.uniform1f(this.uniforms.u_density, layer.density);
      gl.uniform1f(this.uniforms.u_contrast, colorDynamics.contrastCurve);
      gl.uniform1f(this.uniforms.u_hueShift, hueDriftRad);

      const setRgb = (name: string, c: RgbColor) =>
        gl.uniform3f(this.uniforms[name], c.r / 255, c.g / 255, c.b / 255);
      setRgb('u_bg', palette.baseBg);
      setRgb('u_shadow', palette.shadowTint);
      setRgb('u_primary', palette.primary);
      setRgb('u_secondary', palette.secondary);
      setRgb('u_accent', palette.accent);
      setRgb('u_highlight', palette.highlight);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.glCanvas, 0, 0, width, height);
      return;
    }

    // Rich multi-hue 2D fluid plasma fallback (never grayscale)
    ctx.fillStyle = rgbToCss(palette.baseBg);
    ctx.fillRect(0, 0, width, height);
    const cols = [palette.shadowTint, palette.primary, palette.secondary, palette.accent, palette.highlight];
    for (let i = 0; i < 5; i++) {
      const a = env.time * (0.4 + i * 0.13) + layer.seedOffset;
      const cx = width * (0.5 + 0.34 * Math.sin(a * 1.1 + i));
      const cy = height * (0.5 + 0.32 * Math.cos(a * 0.85 + i * 1.5));
      const r = Math.min(width, height) * (0.36 + reactive * 0.22);
      const grad = ctx.createRadialGradient(cx, cy, r * 0.04, cx, cy, r);
      grad.addColorStop(0, rgbToCss(cols[i], 0.62));
      grad.addColorStop(0.55, rgbToCss(cols[(i + 2) % cols.length], 0.22));
      grad.addColorStop(1, rgbToCss(palette.baseBg, 0));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }
  }

  private renderRadialHarmonics(
    layer: GenomeLayer,
    env: LayerRenderEnv,
    reactive: number,
    color: RgbColor,
  ): void {
    const { ctx, width, height, freqData, palette, rawTime } = env;
    const minDim = Math.min(width, height);
    const cx = width * 0.5;
    const cy = height * 0.5;
    const detail = env.detailScale ?? 1.0;
    const rings = Math.max(2, Math.round((2 + layer.density * 4) * detail));
    const segments = 96;
    const harmonicK = 2 + (layer.variant % 4) * 2 + Math.floor(env.bands.lowMid * 3);

    for (let r = 0; r < rings; r++) {
      const rn = r / Math.max(1, rings - 1);
      const baseRadius = minDim * (0.14 + rn * 0.32) * layer.scale * (1 + reactive * 0.16);
      const col = lerpColor(color, r % 2 === 0 ? palette.accent : palette.highlight, rn * 0.65);

      ctx.strokeStyle = rgbToCss(col, 0.38 + (1 - rn) * 0.55);
      ctx.lineWidth = Math.max(1.2, (1.4 + (1 - rn) * 2.2) * (1 + env.beatPulse * 0.4));
      ctx.beginPath();
      for (let i = 0; i <= segments; i++) {
        const theta = (i / segments) * Math.PI * 2;
        const bin = Math.floor(((i % segments) / segments) * freqData.length * 0.35);
        const fft = freqData[bin] / 255;
        const wave =
          Math.sin(theta * harmonicK + rawTime * layer.speed * (r % 2 === 0 ? 1.8 : -1.4) + layer.seedOffset) *
          minDim *
          (0.025 + reactive * 0.08 + env.symmetry.warp * 0.045);
        const rad = baseRadius + wave + fft * minDim * 0.085;
        const x = cx + Math.cos(theta) * rad;
        const y = cy + Math.sin(theta) * rad;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }

  private renderTopoContours(
    layer: GenomeLayer,
    env: LayerRenderEnv,
    reactive: number,
    color: RgbColor,
  ): void {
    const { ctx, width, height, freqData, palette, rawTime, dt } = env;
    const ridgeCount = this.topoRows.length;
    const pts = 48;
    const speed = 5 + layer.speed * 11 + reactive * 8;
    this.topoScroll += dt * speed;

    while (this.topoScroll >= 1) {
      this.topoScroll -= 1;
      const recycled = this.topoRows.pop()!;
      for (let i = 0; i < pts; i++) {
        const u = i / (pts - 1);
        const c = Math.abs(u - 0.5) * 2;
        const envShape = Math.pow(Math.max(0, 1 - c * c), 1.45);
        const bin = Math.min(freqData.length - 1, Math.floor(Math.pow(c, 1.3) * freqData.length * 0.32));
        const f = freqData[bin] / 255;
        recycled[i] =
          envShape *
          (0.14 + f * (0.62 + env.symmetry.warp * 0.4) + reactive * 0.28 * Math.exp(-c * 2.2) + 0.1 * Math.sin(i * 0.45 + rawTime * 3.5));
      }
      this.topoRows.unshift(recycled);
    }

    const horizonY = height * (layer.variant % 2 === 0 ? 0.24 : 0.32);
    const bottomY = height * 0.96;
    const maxPeak = height * (0.24 + layer.density * 0.16) * layer.scale;
    const xs = new Float32Array(pts);
    const ys = new Float32Array(pts);

    for (let r = ridgeCount - 1; r >= 0; r--) {
      const row = this.topoRows[r];
      const depth = (r + this.topoScroll) / ridgeCount;
      const persp = Math.pow(1 - depth, 1.45);
      const yBase = horizonY + (bottomY - horizonY) * (1 - Math.pow(depth, 0.85));
      const rowW = width * (0.58 + 0.72 * (1 - depth * 0.5));
      const sx = (width - rowW) * 0.5;
      const peakScale = maxPeak * (0.24 + 0.92 * persp);

      for (let i = 0; i < pts; i++) {
        xs[i] = sx + (i / (pts - 1)) * rowW;
        ys[i] = yBase - row[i] * peakScale;
      }

      // Shadow-tinted occlusion skirt (rich deep hue, never flat pure black)
      const skirtY = Math.min(height + 10, yBase + peakScale * 0.38 + 24);
      ctx.beginPath();
      ctx.moveTo(xs[0], skirtY);
      for (let i = 0; i < pts; i++) ctx.lineTo(xs[i], ys[i]);
      ctx.lineTo(xs[pts - 1], skirtY);
      ctx.closePath();
      ctx.fillStyle = rgbToCss(lerpColor(palette.baseBg, palette.shadowTint, (1 - depth) * 0.45), 0.92);
      ctx.fill();

      const strokeCol =
        r % 4 === 0
          ? lerpColor(palette.accent, palette.highlight, (1 - depth) * 0.4)
          : lerpColor(palette.secondary, color, 1 - depth * 0.65);
      ctx.strokeStyle = rgbToCss(strokeCol, (1 - depth * 0.72) * (r % 4 === 0 ? 0.98 : 0.78));
      ctx.lineWidth = Math.max(1, (1.1 + persp * 1.5) * (width / 1280));
      ctx.beginPath();
      ctx.moveTo(xs[0], ys[0]);
      for (let i = 1; i < pts; i++) ctx.lineTo(xs[i], ys[i]);
      ctx.stroke();
    }
  }

  private renderHalftoneMatrix(
    layer: GenomeLayer,
    env: LayerRenderEnv,
    reactive: number,
    color: RgbColor,
  ): void {
    const { ctx, width, height, rawTime, palette, beatPulse } = env;
    const detail = env.detailScale ?? 1.0;
    const cols = Math.max(10, Math.round(((width >= height ? 24 : 16) + layer.density * 14) * detail));
    const rows = Math.max(10, Math.round(((width >= height ? 14 : 24) + layer.density * 10) * detail));
    const spX = (width * 0.9) / Math.max(1, cols - 1);
    const spY = (height * 0.9) / Math.max(1, rows - 1);
    const cell = Math.min(spX, spY) * layer.scale;
    const cx = width * 0.5;
    const cy = height * 0.5;
    const maxD = Math.hypot(cx, cy);

    for (let r = 0; r < rows; r++) {
      const py = height * 0.05 + r * spY;
      const stag = (r % 2) * spX * 0.45;
      for (let c = 0; c < cols; c++) {
        const px = width * 0.05 + c * spX + stag - spX * 0.22;
        const d = Math.hypot(px - cx, py - cy);
        const nd = d / maxD;
        const wave = 0.5 + 0.5 * Math.sin(nd * 14 - rawTime * (2.2 + layer.speed * 2.4) + layer.seedOffset);
        const e = Math.min(1, Math.max(0.08, wave * (0.45 + reactive * 0.72) * (1 - nd * 0.35)));
        const rad = cell * (0.06 + e * 0.28);

        const hueShift = nd * 34 + env.bands.air * env.colorDynamics.beatFlashHueDelta * 0.5;
        const dotCol =
          e > 0.82
            ? shiftRgbHue(lerpColor(palette.accent, palette.highlight, (e - 0.82) * 3.5), hueShift)
            : lerpColor(palette.secondary, color, e);
        ctx.fillStyle = rgbToCss(dotCol, 0.16 + e * 0.64);
        ctx.strokeStyle = ctx.fillStyle;

        if (layer.variant === 1 && e > 0.55) {
          const s = rad * 1.45;
          ctx.fillRect(px - s * 0.5, py - s * 0.5, s, s);
        } else if (layer.variant === 2 && e > 0.65) {
          const arm = rad * (1.2 + beatPulse * 0.4);
          ctx.lineWidth = Math.max(1.2, cell * 0.075);
          ctx.beginPath();
          ctx.moveTo(px - arm, py);
          ctx.lineTo(px + arm, py);
          ctx.moveTo(px, py - arm);
          ctx.lineTo(px, py + arm);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(px, py, rad, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  private renderPrismSlits(
    layer: GenomeLayer,
    env: LayerRenderEnv,
    reactive: number,
    color: RgbColor,
  ): void {
    const { ctx, width, height, rawTime, palette, beatPulse } = env;
    const cx = width * 0.5;
    const cy = height * 0.5;
    const minDim = Math.min(width, height);
    const frames = Math.max(8, Math.round(10 + layer.density * 14));
    const speed = (rawTime * (0.45 + layer.speed * 0.9) + layer.seedOffset * 0.01) % 1;

    for (let i = frames - 1; i >= 0; i--) {
      const t = (i + (1 - speed)) / frames;
      const depth = Math.pow(t, 2.0);
      const scale = Math.max(0.03, (1.7 - depth * 1.65) * layer.scale);
      const hw = minDim * 0.52 * scale * (width > height ? 1.3 : 0.9);
      const hh = minDim * 0.52 * scale * (1 + reactive * 0.14 * (1 - t));
      const rot = depth * (0.55 + env.symmetry.warp * 1.2) * Math.sin(rawTime * 0.55 + layer.seedOffset);

      const isAccent = i % 3 === 0;
      const col = isAccent
        ? lerpColor(palette.accent, palette.highlight, (1 - depth) * 0.45)
        : lerpColor(color, palette.secondary, depth * 0.72);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.strokeStyle = rgbToCss(col, (1 - depth * 0.88) * (isAccent ? 0.95 : 0.65));
      ctx.lineWidth = Math.max(1, (1.2 + (1 - depth) * 3.4) * (isAccent ? 1.4 : 0.85) * (1 + beatPulse * 0.35));

      const cham = Math.min(hw, hh) * (0.14 + (layer.variant % 3) * 0.1);
      ctx.beginPath();
      ctx.moveTo(-hw + cham, -hh);
      ctx.lineTo(hw - cham, -hh);
      ctx.lineTo(hw, -hh + cham);
      ctx.lineTo(hw, hh - cham);
      ctx.lineTo(hw - cham, hh);
      ctx.lineTo(-hw + cham, hh);
      ctx.lineTo(-hw, hh - cham);
      ctx.lineTo(-hw, -hh + cham);
      ctx.closePath();
      ctx.stroke();

      if (isAccent && t < 0.72) {
        const capAlpha = env.hasActiveHeadline ? 0.16 : 0.28;
        ctx.fillStyle = rgbToCss(palette.highlight, (1 - t) * (capAlpha + env.bands.air * 0.26));
        const sw = hw * (0.45 + beatPulse * 0.35);
        ctx.fillRect(-sw * 0.5, -hh - 2, sw, 4);
        ctx.fillRect(-sw * 0.5, hh - 2, sw, 4);
      }
      ctx.restore();
    }
  }

  private renderVectorShards(
    layer: GenomeLayer,
    env: LayerRenderEnv,
    reactive: number,
    color: RgbColor,
  ): void {
    const { ctx, width, height, rawTime, palette } = env;
    const cx = width * 0.5;
    const cy = height * 0.5;
    const minDim = Math.min(width, height);
    const detail = env.detailScale ?? 1.0;
    const count = Math.max(4, Math.round((6 + layer.density * 18) * detail));

    for (let i = 0; i < count; i++) {
      const seed = layer.seedOffset + i * 37.3;
      const orbitA = rawTime * layer.speed * (0.28 + (i % 5) * 0.11) + seed;
      const dist = minDim * (0.12 + ((i * 0.173) % 0.42)) * layer.scale * (1 + reactive * 0.22);
      const x = cx + Math.cos(orbitA) * dist * (width > height ? 1.2 : 0.9);
      const y = cy + Math.sin(orbitA * 1.13) * dist;
      const size = minDim * (0.025 + ((i * 0.041) % 0.06)) * (0.8 + reactive * 0.65);

      const col = i % 3 === 0 ? palette.accent : i % 3 === 1 ? color : palette.highlight;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rawTime * (0.8 + (i % 4) * 0.35) + seed);
      ctx.beginPath();
      const sides = 3 + (layer.variant % 2);
      for (let v = 0; v < sides; v++) {
        const a = (v / sides) * Math.PI * 2;
        const r = v === 0 ? size * 1.45 : size * 0.72;
        const vx = Math.cos(a) * r;
        const vy = Math.sin(a) * r;
        if (v === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.closePath();
      if (i % 2 === 0) {
        ctx.fillStyle = rgbToCss(col, 0.26 + reactive * 0.32);
        ctx.fill();
      }
      ctx.strokeStyle = rgbToCss(col, 0.75 + reactive * 0.25);
      ctx.lineWidth = Math.max(1, width / 900);
      ctx.stroke();
      ctx.restore();
    }
  }

  private renderOrbitalArcs(
    layer: GenomeLayer,
    env: LayerRenderEnv,
    reactive: number,
    color: RgbColor,
  ): void {
    const { ctx, width, height, rawTime, palette } = env;
    const cx = width * 0.5;
    const cy = height * 0.5;
    const minDim = Math.min(width, height);
    const arcs = Math.round(4 + layer.density * 8);

    for (let i = 0; i < arcs; i++) {
      const n = i / Math.max(1, arcs - 1);
      const rad = minDim * (0.14 + n * 0.36) * layer.scale * (1 + reactive * 0.09);
      const start = rawTime * layer.speed * (i % 2 === 0 ? 0.65 : -0.45) + i * 1.1 + layer.seedOffset;
      const span = Math.PI * (0.35 + ((i * 0.29) % 1.15) + reactive * 0.35);
      const col = i % 3 === 0 ? palette.highlight : i % 2 === 0 ? palette.accent : color;

      ctx.save();
      ctx.strokeStyle = rgbToCss(col, 0.38 + (1 - n) * 0.52);
      ctx.lineWidth = Math.max(1.2, (1.4 + (i % 3) * 1.3) * (1 + env.bands.air * 0.5));
      if (i % 3 === 1) {
        ctx.setLineDash([6, 8]);
      }
      ctx.beginPath();
      ctx.arc(cx, cy, rad, start, start + span);
      ctx.stroke();
      ctx.restore();
    }

    // Subtle precision astrolabe crosshairs tinted with highlight
    ctx.save();
    ctx.strokeStyle = rgbToCss(palette.highlight, 0.22 + env.bands.air * 0.35);
    ctx.lineWidth = 1;
    const arm = minDim * 0.44 * layer.scale;
    ctx.beginPath();
    ctx.moveTo(cx - arm, cy);
    ctx.lineTo(cx + arm, cy);
    ctx.moveTo(cx, cy - arm);
    ctx.lineTo(cx, cy + arm);
    ctx.stroke();
    ctx.restore();
  }

  private renderFeedbackEcho(
    layer: GenomeLayer,
    env: LayerRenderEnv,
    reactive: number,
    color: RgbColor,
  ): void {
    const { ctx, width, height, rawTime, palette } = env;
    const ew = Math.max(160, Math.round(width * 0.5));
    const eh = Math.max(160, Math.round(height * 0.5));
    if (this.echoCanvas.width !== ew || this.echoCanvas.height !== eh) {
      this.echoCanvas.width = ew;
      this.echoCanvas.height = eh;
    }

    // Copy current frame into echo buffer, draw gently scaled & rotated tinted echo back
    this.echoCtx.clearRect(0, 0, ew, eh);
    this.echoCtx.drawImage(ctx.canvas, 0, 0, ew, eh);

    ctx.save();
    const zoom = 1.04 + reactive * 0.08 + layer.density * 0.04;
    const twist = Math.sin(rawTime * layer.speed * 0.65) * 0.04 * (0.4 + env.symmetry.warp);
    ctx.translate(width * 0.5, height * 0.5);
    ctx.rotate(twist);
    ctx.scale(zoom, zoom);
    ctx.drawImage(this.echoCanvas, -width * 0.5, -height * 0.5, width, height);
    ctx.restore();

    // Subtle colored echo border frame
    const pad = Math.min(width, height) * (0.08 + reactive * 0.03);
    ctx.strokeStyle = rgbToCss(lerpColor(color, palette.accent, 0.5), 0.25 + reactive * 0.4);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(pad, pad, width - pad * 2, height - pad * 2);
  }

  /**
   * Dedicated foreground typography composite pass rendered ABOVE fluid shaders,
   * dense wireframes, motion trails, and heavy chromatic aberration.
   * Preserves dynamic audio-reactive song colors while enforcing crisp legibility via:
   * - Wide, feathered elliptical dark scrim well tinted toward baseBg/shadowTint
   * - Auto-lightness separation against sampled background luminance
   * - Subtle secondary outer chromatic glow behind primary glyphs
   * - Dark tinted outer shadow halo + ultra-thin dark backing stroke
   * - Forced source-over + high primary opacity (0.92–1.0)
   */
  private quantizeChannel(v: number): number {
    return Math.max(0, Math.min(255, Math.round(v / 8) * 8));
  }

  private renderOrbitalRingToCache(
    line1: string,
    line2: string,
    font1: string,
    font2: string,
    size1Mult: number,
    size2Mult: number,
    baseSize: number,
    baseRadius: number,
    strokePx: number,
    haloAlpha: number,
    darkStrokeCss: string,
    haloShadowCss: string,
    inkCol: RgbColor,
    secCol: RgbColor,
    primaryAlpha: number,
  ): void {
    const qInk = `${this.quantizeChannel(inkCol.r)},${this.quantizeChannel(inkCol.g)},${this.quantizeChannel(inkCol.b)}`;
    const qSec = `${this.quantizeChannel(secCol.r)},${this.quantizeChannel(secCol.g)},${this.quantizeChannel(secCol.b)}`;
    const qAlpha = Math.round(primaryAlpha * 20) / 20;
    const maxGlyphSize = Math.max(baseSize * size1Mult, baseSize * size2Mult);
    const pad = Math.ceil(maxGlyphSize * 1.4 + strokePx * 3);
    const canvasSize = Math.max(64, Math.ceil((baseRadius + pad) * 2));
    const cacheKey = [
      line1,
      line2,
      font1,
      font2,
      size1Mult.toFixed(2),
      size2Mult.toFixed(2),
      Math.round(baseSize),
      Math.round(baseRadius),
      strokePx.toFixed(1),
      haloAlpha.toFixed(2),
      qInk,
      qSec,
      qAlpha.toFixed(2),
    ].join('|');

    if (cacheKey === this.orbitalCacheKey && this.orbitalCacheSize === canvasSize) {
      return;
    }

    this.orbitalCacheKey = cacheKey;
    this.orbitalCacheSize = canvasSize;
    this.orbitalBaseRadius = baseRadius;
    if (this.orbitalCanvas.width !== canvasSize || this.orbitalCanvas.height !== canvasSize) {
      this.orbitalCanvas.width = canvasSize;
      this.orbitalCanvas.height = canvasSize;
    }

    const octx = this.orbitalCtx;
    octx.clearRect(0, 0, canvasSize, canvasSize);
    octx.save();
    octx.translate(canvasSize * 0.5, canvasSize * 0.5);
    octx.textAlign = 'center';
    octx.textBaseline = 'middle';
    octx.lineJoin = 'round';
    octx.miterLimit = 2;

    // Build glyph ring descriptors tagged with their line's font & size
    const glyphs: Array<{ ch: string; lineIdx: 0 | 1; angle: number; isAccent: boolean }> = [];
    const segs: Array<{ text: string; lineIdx: 0 | 1 }> = [];
    if (line1) segs.push({ text: `${line1}  ·  `, lineIdx: 0 });
    if (line2) segs.push({ text: `${line2}  ·  `, lineIdx: 1 });
    if (segs.length === 0) {
      octx.restore();
      return;
    }

    const rawChars: Array<{ ch: string; lineIdx: 0 | 1 }> = [];
    for (let rep = 0; rep < 2 && rawChars.length < 44; rep++) {
      for (let s = 0; s < segs.length && rawChars.length < 44; s++) {
        const seg = segs[s];
        for (let c = 0; c < seg.text.length && rawChars.length < 44; c++) {
          rawChars.push({ ch: seg.text[c], lineIdx: seg.lineIdx });
        }
      }
    }

    for (let i = 0; i < rawChars.length; i++) {
      glyphs.push({
        ch: rawChars[i].ch,
        lineIdx: rawChars[i].lineIdx,
        angle: (i / rawChars.length) * Math.PI * 2,
        isAccent: i % 5 === 0,
      });
    }

    const fontDecl1 = `700 ${baseSize * size1Mult}px ${font1}`;
    const fontDecl2 = `700 ${baseSize * size2Mult}px ${font2}`;
    const drawGlyphSet = (mode: 'stroke' | 'fill-ink' | 'fill-sec') => {
      let currentFont = '';
      for (let i = 0; i < glyphs.length; i++) {
        const g = glyphs[i];
        if (mode === 'fill-ink' && g.isAccent) continue;
        if (mode === 'fill-sec' && !g.isAccent) continue;
        const targetFont = g.lineIdx === 0 ? fontDecl1 : fontDecl2;
        if (targetFont !== currentFont) {
          octx.font = targetFont;
          currentFont = targetFont;
        }
        const cos = Math.cos(g.angle);
        const sin = Math.sin(g.angle);
        // Equivalent to rotate(angle) + translate(0, -baseRadius) without save/restore per char
        octx.setTransform(cos, sin, -sin, cos, canvasSize * 0.5 + sin * baseRadius, canvasSize * 0.5 - cos * baseRadius);
        if (mode === 'stroke') {
          octx.strokeText(g.ch, 0, 0);
        } else {
          octx.fillText(g.ch, 0, 0);
        }
      }
    };

    // Pass 1: single batched stroke/halo pass (zero per-char blend flushes!)
    if (strokePx > 0.05) {
      octx.globalCompositeOperation = 'source-over';
      octx.strokeStyle = darkStrokeCss;
      octx.lineWidth = strokePx * 1.4;
      if (haloAlpha > 0.05) {
        octx.shadowColor = haloShadowCss;
        octx.shadowBlur = Math.max(4, maxGlyphSize * 0.16);
      }
      drawGlyphSet('stroke');
      octx.shadowBlur = 0;
    } else if (haloAlpha > 0.05) {
      octx.globalCompositeOperation = 'source-over';
      octx.shadowColor = haloShadowCss;
      octx.shadowBlur = Math.max(4, maxGlyphSize * 0.16);
      octx.fillStyle = `rgba(${qInk},${qAlpha})`;
      drawGlyphSet('fill-ink');
      octx.fillStyle = `rgba(${qSec},${qAlpha})`;
      drawGlyphSet('fill-sec');
      octx.shadowBlur = 0;
    }

    // Pass 2: batched primary ink glyphs, then accent glyphs (only 2 fillStyle changes total)
    octx.globalCompositeOperation = 'source-over';
    octx.fillStyle = `rgba(${qInk},${qAlpha})`;
    drawGlyphSet('fill-ink');
    octx.fillStyle = `rgba(${qSec},${qAlpha})`;
    drawGlyphSet('fill-sec');
    octx.restore();
  }

  renderForegroundTypography(layer: GenomeLayer, env: LayerRenderEnv): void {
    const { ctx, width, height, rawTime, palette, typography, beatPulse, dropPulse, bpm } = env;
    if (env.showText === false) return;
    const reactive = bandValue(env.bands, layer.audioBand);
    const layerColor = pickColor(env.palette, layer.colorRole);
    const minDim = Math.min(width, height);
    const fallbackLines = typography.headline
      .replace(/\\n/gi, '\n')
      .split(/\r?\n/)
      .map((s) => s.trim());
    const resolvedL1 = (typography.line1 !== undefined ? typography.line1 : fallbackLines[0] ?? '').trim();
    const resolvedL2 = (typography.line2 !== undefined ? typography.line2 : fallbackLines[1] ?? '').trim();
    const lineEntries: Array<{ text: string; lineIdx: 0 | 1 }> = [];
    if (resolvedL1) lineEntries.push({ text: resolvedL1, lineIdx: 0 });
    if (resolvedL2) lineEntries.push({ text: resolvedL2, lineIdx: 1 });
    const lines = lineEntries.map((e) => e.text);
    const showCornerMeta = env.showCornerMeta !== false;
    const hasSubtext = showCornerMeta && typography.subtext.trim().length > 0;
    if (lines.length === 0 && !showCornerMeta) return;

    const font1 = getFontFamily(typography.line1Font ?? typography.fontStyle);
    const font2 = getFontFamily(typography.line2Font ?? typography.fontStyle);
    const size1Mult = Math.max(0.5, Math.min(1.6, typography.line1Size ?? 1));
    const size2Mult = Math.max(0.5, Math.min(1.6, typography.line2Size ?? 1));
    const font = font1;
    const layout = typography.layout;

    // 1. Resolve live Typography Integration & Blend parameters
    const rawBgLum = env.sampledBgLum ?? 0.16;
    const integration = resolveEffectiveTextIntegration(
      typography,
      rawBgLum,
      beatPulse,
      dropPulse,
      minDim,
    );
    const scrimTint = computeScrimTint(palette.baseBg, palette.shadowTint, this.scratchScrim);
    const scrimLum = computeRelativeLuminance(scrimTint);
    const effBgLum = applyScrimToLuminance(rawBgLum, scrimLum, integration.scrimAlpha);

    // Dynamic audio-reactive song colors; Auto contrast guard kicks in ONLY when needed
    const baseInk = palette.ink;
    const baseSecondary = lerpColor(
      palette.highlight,
      lerpColor(palette.accent, palette.primary, 0.35 + env.bands.lowMid * 0.25),
      0.55,
    );
    const baseGlow = lerpColor(palette.accent, layerColor, 0.48);

    const smartInk = integration.applyAutoContrastGuard
      ? computeSmartTextColor(baseInk, effBgLum, integration.minContrast, this.scratchInk)
      : baseInk;
    const smartSecondary = integration.applyAutoContrastGuard
      ? computeSmartTextColor(baseSecondary, effBgLum, Math.max(4.4, integration.minContrast - 0.8), this.scratchSecondary)
      : baseSecondary;
    const smartGlow = integration.applyAutoContrastGuard
      ? computeSmartTextColor(baseGlow, effBgLum, 3.2, this.scratchGlow)
      : baseGlow;

    const strokePx = integration.outlinePx * Math.max(1, minDim / 480);
    const shiftPx = integration.chromaticShiftPx;
    const primaryAlpha = integration.effectiveOpacity;
    const glyphOp = integration.compositeOp;

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;

    if (lines.length > 0 && primaryAlpha > 0.005) {
      // Soft feathered elliptical contrast well scaled by Depth & Blend Mode (zero hard boxes)
      if (integration.scrimAlpha > 0.015) {
        const zone = resolveTextSafeZone(width, height, layout, lines.length);
        ctx.save();
        ctx.translate(zone.cx, zone.cy);
        ctx.scale(1, zone.ry / Math.max(1, zone.rx));
        const wellGrad = ctx.createRadialGradient(0, 0, zone.rx * 0.06, 0, 0, zone.rx);
        wellGrad.addColorStop(0, rgbToCss(scrimTint, integration.scrimAlpha));
        wellGrad.addColorStop(0.4, rgbToCss(scrimTint, integration.scrimAlpha * 0.72));
        wellGrad.addColorStop(0.75, rgbToCss(scrimTint, integration.scrimAlpha * 0.28));
        wellGrad.addColorStop(1, rgbToCss(scrimTint, 0));
        ctx.fillStyle = wellGrad;
        ctx.beginPath();
        ctx.arc(0, 0, zone.rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      const darkStrokeCss = rgbToCss(scrimTint, Math.min(0.9, 0.56 + integration.depth * 0.34));
      const haloShadowCss = rgbToCss(scrimTint, integration.haloAlpha);

      if (layout === 'orbital') {
        const baseSize = Math.max(20, minDim * 0.054);
        const baseRadius = minDim * 0.28 * layer.scale;
        const radiusScale = 1 + (reactive * 0.045) / 0.28;
        this.renderOrbitalRingToCache(
          resolvedL1,
          resolvedL2,
          font1,
          font2,
          size1Mult,
          size2Mult,
          baseSize,
          baseRadius,
          strokePx,
          integration.haloAlpha,
          darkStrokeCss,
          haloShadowCss,
          smartInk,
          smartSecondary,
          primaryAlpha,
        );
        if (this.orbitalCacheSize > 0) {
          ctx.save();
          ctx.globalCompositeOperation = glyphOp;
          ctx.translate(width * 0.5, height * 0.5);
          ctx.rotate(rawTime * 0.32 * layer.speed);
          if (Math.abs(radiusScale - 1) > 0.002) {
            ctx.scale(radiusScale, radiusScale);
          }
          const half = this.orbitalCacheSize * 0.5;
          ctx.drawImage(this.orbitalCanvas, -half, -half, this.orbitalCacheSize, this.orbitalCacheSize);
          ctx.restore();
        }
      } else if (layout === 'ribbon') {
        const rows = 3;
        const bandH = minDim * 0.22;
        const baseFontSize = minDim * 0.14;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';

        const rawRibbonFill = lerpColor(palette.accent, layerColor, 0.32);
        const ribbonPair = resolveRibbonContrastPair(
          scrimTint,
          smartInk,
          rawRibbonFill,
          integration.blendMode === 'normal' ? 6.5 : 5.0,
          this.scratchRibbonInk,
          this.scratchRibbonFill,
        );
        const ribbonFill = ribbonPair.fill;
        const ribbonInk = ribbonPair.ink;

        for (let r = 0; r < rows; r++) {
          const entry = lineEntries[r % lineEntries.length];
          const phrase = `${entry.text}   /   `;
          const rowFont = entry.lineIdx === 0 ? font1 : font2;
          const rowSize = baseFontSize * (entry.lineIdx === 0 ? size1Mult : size2Mult);
          ctx.font = `800 ${rowSize}px ${rowFont}`;
          const uw = Math.max(120, ctx.measureText(phrase).width);
          const dir = r % 2 === 0 ? 1 : -1;
          const shift = ((rawTime * 110 * layer.speed * dir) % uw + uw) % uw;
          const y = height * 0.5 + (r - 1) * bandH;
          const isCenter = r === 1;
          if (isCenter) {
            ctx.save();
            ctx.globalCompositeOperation = glyphOp;
            ctx.shadowColor = haloShadowCss;
            ctx.shadowBlur = minDim * (0.015 + integration.depth * 0.03);
            ctx.fillStyle = rgbToCss(ribbonFill, Math.min(0.95, primaryAlpha));
            ctx.fillRect(0, y - bandH * 0.38, width, bandH * 0.76);
            ctx.restore();
          }
          let x = -shift - uw * 0.5;
          while (x < width + uw) {
            if (isCenter) {
              ctx.save();
              ctx.globalCompositeOperation = 'source-over';
              ctx.fillStyle = rgbToCss(ribbonInk, Math.min(0.98, Math.max(0.55, primaryAlpha)));
              ctx.fillText(phrase, x, y);
              ctx.restore();
            } else {
              ctx.save();
              if (strokePx > 0.05) {
                ctx.globalCompositeOperation = 'source-over';
                ctx.strokeStyle = darkStrokeCss;
                ctx.lineWidth = strokePx * 1.9;
                ctx.strokeText(phrase, x, y);
              }
              if (integration.haloAlpha > 0.05) {
                ctx.shadowColor = haloShadowCss;
                ctx.shadowBlur = Math.max(5, rowSize * (0.06 + integration.depth * 0.1));
              }
              ctx.globalCompositeOperation = glyphOp;
              ctx.fillStyle = rgbToCss(r === 0 ? smartInk : smartSecondary, primaryAlpha * 0.9);
              ctx.fillText(phrase, x, y);
              ctx.restore();
            }
            x += uw;
          }
        }
      } else {
        // Stack / Shear / GlyphField hero lockup with per-line font style & size
        const baseFontSize = Math.min(height * 0.18, minDim * 0.22) * layer.scale;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const lineH = baseFontSize * 1.02;
        const startY = height * 0.5 - ((lineEntries.length - 1) * lineH) * 0.5;
        const tintB = shiftRgbHue(smartGlow, 150, 1.05, 1.05);

        for (let i = 0; i < lineEntries.length; i++) {
          const entry = lineEntries[i];
          const text = entry.text;
          const lineFont = entry.lineIdx === 0 ? font1 : font2;
          const fontSize = baseFontSize * (entry.lineIdx === 0 ? size1Mult : size2Mult);
          ctx.font = `900 ${fontSize}px ${lineFont}`;
          const w = Math.max(1, ctx.measureText(text).width);
          const fit = Math.min(1, (width * 0.84) / w);
          const y = startY + i * lineH;
          const driftX =
            layout === 'shear'
              ? Math.sin(rawTime * 3.8 + i * 1.4) * width * 0.025 * (0.35 + reactive * 0.7)
              : 0;
          const skew = layout === 'shear' ? -0.14 + beatPulse * 0.16 : 0;
          const isAlt = i % 2 === 1;
          const glyphFill = isAlt ? smartSecondary : smartInk;

          ctx.save();
          ctx.translate(width * 0.5 + driftX, y);
          ctx.transform(
            fit * (1 + reactive * 0.06),
            0,
            skew,
            fit * (1 + beatPulse * 0.06),
            0,
            0,
          );

          // Pass A: subtle shader-echo chromatic displacement scaled by Depth
          if (shiftPx >= 0.4 && primaryAlpha > 0.15) {
            ctx.save();
            ctx.globalCompositeOperation = 'screen';
            const echoAlpha = Math.min(0.28, (0.08 + integration.depth * 0.16) * primaryAlpha);
            ctx.fillStyle = rgbToCss(smartGlow, echoAlpha);
            ctx.fillText(text, -shiftPx, -shiftPx * 0.18);
            ctx.fillStyle = rgbToCss(tintB, echoAlpha * 0.85);
            ctx.fillText(text, shiftPx, shiftPx * 0.18);
            ctx.restore();
          }

          // Pass B: atmospheric glow behind primary glyphs (softly scaled by depth)
          if (integration.depth > 0.15) {
            ctx.save();
            ctx.globalCompositeOperation = 'screen';
            ctx.shadowColor = rgbToCss(smartGlow, (0.28 + beatPulse * 0.22) * integration.depth);
            ctx.shadowBlur = Math.max(8, fontSize * (0.1 + integration.depth * 0.14 + beatPulse * 0.06));
            ctx.fillStyle = rgbToCss(smartGlow, (0.12 + beatPulse * 0.08) * primaryAlpha);
            ctx.fillText(text, 0, 0);
            ctx.restore();
          }

          // Pass C: optional subtle dark separation stroke / halo (strictly obeys Outline slider!)
          if (strokePx > 0.05) {
            ctx.save();
            ctx.globalCompositeOperation = 'source-over';
            ctx.shadowColor = haloShadowCss;
            ctx.shadowBlur = Math.max(6, fontSize * (0.08 + integration.depth * 0.16));
            ctx.shadowOffsetY = Math.max(1, fontSize * 0.02);
            ctx.strokeStyle = darkStrokeCss;
            ctx.lineWidth = strokePx * 1.9;
            ctx.strokeText(text, 0, 0);
            ctx.restore();
          } else if (integration.haloAlpha > 0.08) {
            // Feather-soft edge shadow only (no hard dark border outline!)
            ctx.save();
            ctx.globalCompositeOperation = glyphOp;
            ctx.shadowColor = haloShadowCss;
            ctx.shadowBlur = Math.max(6, fontSize * (0.1 + integration.depth * 0.18));
            ctx.fillStyle = rgbToCss(glyphFill, primaryAlpha);
            ctx.fillText(text, 0, 0);
            ctx.restore();
          }

          // Pass D: primary dynamically colored glyph fill honoring chosen Blend Mode & Opacity
          ctx.globalCompositeOperation = glyphOp;
          ctx.fillStyle = rgbToCss(glyphFill, primaryAlpha);
          ctx.fillText(text, 0, 0);

          ctx.restore();
        }
      }
    }

    // Minimal editorial subtext + live section badge with gentle bottom edge scrim
    if (showCornerMeta) {
      const botGrad = ctx.createLinearGradient(0, height * 0.84, 0, height);
      botGrad.addColorStop(0, rgbToCss(scrimTint, 0));
      botGrad.addColorStop(1, rgbToCss(scrimTint, 0.34 + integration.depth * 0.22));
      ctx.fillStyle = botGrad;
      ctx.fillRect(0, height * 0.84, width, height * 0.16);

      const pad = minDim * 0.055;
      const metaSize = Math.max(10, Math.round(minDim * 0.019));
      ctx.font = `500 ${metaSize}px "IBM Plex Mono", monospace`;
      ctx.textBaseline = 'bottom';
      ctx.shadowColor = rgbToCss(scrimTint, 0.78);
      ctx.shadowBlur = 5;

      const metaInk = computeSmartTextColor(palette.ink, 0.08, 6.2, this.scratchMetaInk);
      const badgeCol = computeSmartTextColor(palette.highlight, 0.08, 5.8, this.scratchBadgeCol);

      if (hasSubtext) {
        ctx.fillStyle = rgbToCss(metaInk, 0.84);
        ctx.textAlign = 'left';
        ctx.fillText(typography.subtext, pad, height - pad);
      }

      ctx.textAlign = 'right';
      ctx.fillStyle = rgbToCss(badgeCol, 0.92);
      ctx.fillText(
        `${env.choreography.section.toUpperCase()} · ${Math.round(bpm)} BPM`,
        width - pad,
        height - pad,
      );
    }

    ctx.restore();
  }

  /**
   * Explicitly deletes WebGL shaders, buffers, and program and clears cached offscreen canvases
   * so preset/genome swaps release GPU memory cleanly before the next shader initializes.
   */
  resetResources(): void {
    const gl = this.gl;
    if (gl) {
      if (this.vertexBuffer) {
        gl.deleteBuffer(this.vertexBuffer);
        this.vertexBuffer = null;
      }
      if (this.vertexShader) {
        gl.deleteShader(this.vertexShader);
        this.vertexShader = null;
      }
      if (this.fragmentShader) {
        gl.deleteShader(this.fragmentShader);
        this.fragmentShader = null;
      }
      if (this.program) {
        gl.deleteProgram(this.program);
        this.program = null;
      }
      const loseExt = gl.getExtension('WEBGL_lose_context');
      loseExt?.loseContext();
    }
    this.gl = null;
    this.glCanvas = null;
    this.uniforms = {};
    this.glReady = false;
    this.glInitAttempted = false;
    this.contextLost = false;
    this.echoCtx.clearRect(0, 0, this.echoCanvas.width, this.echoCanvas.height);
    this.orbitalCtx.clearRect(0, 0, this.orbitalCanvas.width, this.orbitalCanvas.height);
    this.orbitalCacheKey = '';
    this.orbitalCacheSize = 0;
    this.resetTopo();
  }

  disposeGenomeResources(): void {
    this.resetResources();
  }

  dispose(): void {
    this.resetResources();
    this.echoCanvas.width = 0;
    this.echoCanvas.height = 0;
    this.orbitalCanvas.width = 0;
    this.orbitalCanvas.height = 0;
  }
}

