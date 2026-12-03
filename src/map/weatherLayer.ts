import type {
  CustomLayerInterface,
  CustomRenderMethodInput,
  Map as MapLibreMap,
} from 'maplibre-gl';
import { MercatorCoordinate } from 'maplibre-gl';

/**
 * Weather3DLayer
 *
 * A MapLibre custom layer that draws a 3D weather volume with raw WebGL2.
 * It uses MapLibre's `defaultProjectionData.mainMatrix` to place particles in
 * spherical-mercator world coordinates, so the effect pans/zooms/pitches with
 * the map without any camera synchronisation code.
 *
 * - Rain / snow: instanced screen-space billboards falling through a volume.
 * - Clouds: two translucent, slowly drifting procedural cloud decks.
 *
 * The layer is intentionally dependency-free (no Three.js) to keep the bundle
 * small and avoid sharing the WebGL context with another renderer.
 */

const WORLD_SIZE = 40075016.686;
const RAIN_TOP_M = 2600;

export interface WeatherLayerState {
  precipitation: number;
  weatherCode: number;
  cloudCover: number;
  windSpeed: number;
  windDirection: number;
  rainy: boolean;
  snowy: boolean;
  intensity: number;
}

const DEFAULT_STATE: WeatherLayerState = {
  precipitation: 0,
  weatherCode: 0,
  cloudCover: 30,
  windSpeed: 8,
  windDirection: 0,
  rainy: false,
  snowy: false,
  intensity: 0,
};

type Uniforms = Record<string, WebGLUniformLocation | null>;

export class Weather3DLayer implements CustomLayerInterface {
  id = 'weather-3d';
  type = 'custom' as const;
  renderingMode = '3d' as const;

  private map: MapLibreMap | null = null;
  private gl: WebGL2RenderingContext | null = null;

  private rainProgram: WebGLProgram | null = null;
  private rainVao: WebGLVertexArrayObject | null = null;
  private rainQuadBuffer: WebGLBuffer | null = null;
  private rainInstanceBuffer: WebGLBuffer | null = null;
  private rainUniforms: Uniforms = {};

  private cloudProgram: WebGLProgram | null = null;
  private cloudVao: WebGLVertexArrayObject | null = null;
  private cloudQuadBuffer: WebGLBuffer | null = null;
  private cloudTexture: WebGLTexture | null = null;
  private cloudUniforms: Uniforms = {};

  private count = 0;
  private span = 0.01;
  private centerX = 0;
  private centerY = 0;
  private visible = true;
  private failed = false;
  private destroyed = false;
  private reducedMotion = false;
  private state: WeatherLayerState = { ...DEFAULT_STATE };
  private startedAt = performance.now();
  private demoUntil = 0;

  private readonly onMoveEnd = () => {
    this.rebuild();
    this.requestRepaint();
  };

  onAdd(map: MapLibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.map = map;
    this.gl = gl as WebGL2RenderingContext;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    try {
      this.initRain(this.gl);
      this.initCloud(this.gl);
      this.rebuild();
    } catch (error) {
      this.failed = true;
      console.error('[SkyWatch] 3D weather layer disabled:', error);
    }

    map.on('moveend', this.onMoveEnd);
    map.on('resize', this.onMoveEnd);
    this.requestRepaint();
  }

  onRemove(map: MapLibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.destroyed = true;
    this.visible = false;
    map.off('moveend', this.onMoveEnd);
    map.off('resize', this.onMoveEnd);

    const context = gl as WebGL2RenderingContext;
    if (this.rainProgram) context.deleteProgram(this.rainProgram);
    if (this.rainVao) context.deleteVertexArray(this.rainVao);
    if (this.rainQuadBuffer) context.deleteBuffer(this.rainQuadBuffer);
    if (this.rainInstanceBuffer) context.deleteBuffer(this.rainInstanceBuffer);
    if (this.cloudProgram) context.deleteProgram(this.cloudProgram);
    if (this.cloudVao) context.deleteVertexArray(this.cloudVao);
    if (this.cloudQuadBuffer) context.deleteBuffer(this.cloudQuadBuffer);
    if (this.cloudTexture) context.deleteTexture(this.cloudTexture);

    this.rainProgram = null;
    this.cloudProgram = null;
    this.rainVao = null;
    this.cloudVao = null;
    this.rainQuadBuffer = null;
    this.cloudQuadBuffer = null;
    this.rainInstanceBuffer = null;
    this.cloudTexture = null;
    this.map = null;
    this.gl = null;
  }

  setVisible(value: boolean): void {
    this.visible = value;
    if (value) this.requestRepaint();
  }

  setWeather(next: Partial<WeatherLayerState>): void {
    const wasSnowy = this.state.snowy;
    this.state = { ...this.state, ...next };
    if (wasSnowy !== this.state.snowy) this.rebuild();
    this.requestRepaint();
  }

  /** Force a short rain burst so visitors can see the effect even in dry weather. */
  previewRain(durationMs = 8000): void {
    this.demoUntil = performance.now() + durationMs;
    this.requestRepaint();
  }

  render(gl: WebGLRenderingContext | WebGL2RenderingContext, args: CustomRenderMethodInput): void {
    if (!this.visible || this.failed || this.destroyed || !this.rainProgram || !this.cloudProgram) {
      return;
    }

    const context = gl as WebGL2RenderingContext;
    const now = (performance.now() - this.startedAt) / 1000;

    const prevProgram = context.getParameter(context.CURRENT_PROGRAM) as WebGLProgram | null;
    const prevVao = context.getParameter(context.VERTEX_ARRAY_BINDING) as WebGLVertexArrayObject | null;
    const prevDepthTest = context.isEnabled(context.DEPTH_TEST);
    const prevDepthMask = context.getParameter(context.DEPTH_WRITEMASK) as boolean;
    const prevBlend = context.isEnabled(context.BLEND);
    const prevCull = context.isEnabled(context.CULL_FACE);

    context.disable(context.DEPTH_TEST);
    context.depthMask(false);
    context.disable(context.CULL_FACE);
    context.enable(context.BLEND);
    context.blendFunc(context.SRC_ALPHA, context.ONE_MINUS_SRC_ALPHA);

    const matrix = new Float32Array(args.defaultProjectionData.mainMatrix);

    this.drawClouds(context, matrix, now);
    this.drawRain(context, matrix, now);

    context.bindVertexArray(prevVao);
    context.useProgram(prevProgram);
    context.depthMask(prevDepthMask);
    if (prevDepthTest) context.enable(context.DEPTH_TEST);
    else context.disable(context.DEPTH_TEST);
    if (prevBlend) context.enable(context.BLEND);
    else context.disable(context.BLEND);
    if (prevCull) context.enable(context.CULL_FACE);
    else context.disable(context.CULL_FACE);

    if (!this.reducedMotion) this.requestRepaint();
  }

  private requestRepaint(): void {
    if (!this.destroyed && this.visible) this.map?.triggerRepaint();
  }

  private rebuild(): void {
    if (!this.map || !this.gl || !this.rainInstanceBuffer || this.failed) return;

    const map = this.map;
    const gl = this.gl;
    const center = map.getCenter();
    const mercator = MercatorCoordinate.fromLngLat(center);
    const canvas = map.getCanvas();
    const rect = canvas.getBoundingClientRect();
    const zoom = map.getZoom();
    const worldSize = 512 * Math.pow(2, zoom);
    const pixels = Math.max(rect.width, rect.height, 1);

    // A box roughly 1.6x the visible mercator span, clamped so it stays useful
    // at both city zoom and country zoom.
    this.span = Math.min(0.09, Math.max(0.0012, (pixels / worldSize) * 1.6));
    this.centerX = mercator.x;
    this.centerY = mercator.y;

    const target = this.particleTarget();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const kind = this.state.snowy ? 1 : 0;
    const data = new Float32Array(target * 6);

    for (let i = 0; i < target; i += 1) {
      const offset = i * 6;
      const x = this.centerX + (Math.random() - 0.5) * this.span;
      const y = this.centerY + (Math.random() - 0.5) * this.span;
      data[offset] = Math.min(1, Math.max(0, x));
      data[offset + 1] = Math.min(1, Math.max(0, y));
      data[offset + 2] = Math.random();
      data[offset + 3] = 0.1 + Math.random() * 0.2;
      data[offset + 4] = (kind === 1 ? 4.4 : 2.3) * (0.65 + Math.random() * 0.9) * dpr;
      data[offset + 5] = kind;
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, this.rainInstanceBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    this.count = target;
    map.triggerRepaint();
  }

  private particleTarget(): number {
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const cores = navigator.hardwareConcurrency || 4;
    if (coarse) return cores >= 8 ? 4500 : 3000;
    return cores >= 8 ? 11000 : 7000;
  }

  private drawRain(
    gl: WebGL2RenderingContext,
    matrix: Float32Array | number[],
    time: number,
  ): void {
    if (!this.rainProgram || !this.rainVao || this.count === 0) return;

    const demo = performance.now() < this.demoUntil;
    const intensity = demo ? Math.max(0.8, this.state.intensity) : this.state.intensity;
    if (intensity <= 0.01) return;

    const windTo = ((this.state.windDirection + 180) * Math.PI) / 180;
    const windSpeed = this.state.windSpeed / 3.6;
    const windScale = 0.0000045;
    const windX = Math.sin(windTo) * windSpeed * windScale;
    const windY = -Math.cos(windTo) * windSpeed * windScale;

    gl.useProgram(this.rainProgram);
    gl.uniformMatrix4fv(this.rainUniforms.matrix ?? null, false, matrix);
    gl.uniform1f(this.rainUniforms.time ?? null, this.reducedMotion ? 4.2 : time);
    gl.uniform2f(
      this.rainUniforms.viewport ?? null,
      gl.drawingBufferWidth,
      gl.drawingBufferHeight,
    );
    gl.uniform2f(this.rainUniforms.wind ?? null, windX, windY);
    gl.uniform1f(this.rainUniforms.intensity ?? null, intensity);

    gl.bindVertexArray(this.rainVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count);
    gl.bindVertexArray(null);
  }

  private drawClouds(
    gl: WebGL2RenderingContext,
    matrix: Float32Array | number[],
    time: number,
  ): void {
    if (!this.cloudProgram || !this.cloudVao || !this.cloudTexture) return;

    const opacity = Math.min(1, Math.max(0, this.state.cloudCover / 100));
    if (opacity <= 0.02) return;

    gl.useProgram(this.cloudProgram);
    gl.uniformMatrix4fv(this.cloudUniforms.matrix ?? null, false, matrix);
    gl.uniform2f(this.cloudUniforms.center ?? null, this.centerX, this.centerY);
    gl.uniform1f(this.cloudUniforms.time ?? null, this.reducedMotion ? 0 : time);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.cloudTexture);
    gl.uniform1i(this.cloudUniforms.texture ?? null, 0);
    gl.bindVertexArray(this.cloudVao);

    // Low deck: larger, softer, more opaque.
    gl.uniform1f(this.cloudUniforms.span ?? null, this.span * 1.5);
    gl.uniform1f(this.cloudUniforms.z ?? null, 1800);
    gl.uniform1f(this.cloudUniforms.opacity ?? null, opacity * 0.4);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // High deck: wider and fainter, gives parallax when the map is pitched.
    gl.uniform1f(this.cloudUniforms.span ?? null, this.span * 2.4);
    gl.uniform1f(this.cloudUniforms.z ?? null, 3400);
    gl.uniform1f(this.cloudUniforms.opacity ?? null, opacity * 0.28);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindVertexArray(null);
  }

  private initRain(gl: WebGL2RenderingContext): void {
    const vertexSource = `#version 300 es
      precision highp float;

      uniform mat4 u_matrix;
      uniform float u_time;
      uniform vec2 u_viewport;
      uniform vec2 u_wind;
      uniform float u_intensity;

      in vec2 a_corner;
      in vec2 a_center;
      in float a_phase;
      in float a_speed;
      in float a_size;
      in float a_kind;

      out vec2 v_uv;
      out float v_kind;
      out float v_alpha;

      void main() {
        float t = fract(a_phase + u_time * a_speed);
        float altitude = (1.0 - t) * ${RAIN_TOP_M.toFixed(1)};
        float z = altitude / ${WORLD_SIZE.toFixed(3)};
        vec2 xy = a_center + u_wind * (1.0 - t);

        vec4 clip = u_matrix * vec4(xy, z, 1.0);
        vec2 offset = a_corner * a_size / u_viewport * 2.0;
        clip.xy += offset * clip.w;

        gl_Position = clip;
        v_uv = a_corner + 0.5;
        v_kind = a_kind;
        v_alpha = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.86, 1.0, t)) * u_intensity;
      }
    `;

    const fragmentSource = `#version 300 es
      precision highp float;

      in vec2 v_uv;
      in float v_kind;
      in float v_alpha;
      out vec4 outColor;

      void main() {
        if (v_kind < 0.5) {
          // Rain: a thin vertical streak.
          float line = 1.0 - smoothstep(0.0, 0.18, abs(v_uv.x - 0.5));
          float ends = smoothstep(0.0, 0.18, v_uv.y) * smoothstep(1.0, 0.82, v_uv.y);
          float alpha = line * ends * v_alpha;
          if (alpha < 0.01) discard;
          outColor = vec4(0.55, 0.78, 1.0, alpha * 0.5);
        } else {
          // Snow: a soft round flake.
          float radius = length(v_uv - 0.5);
          float alpha = (1.0 - smoothstep(0.18, 0.5, radius)) * v_alpha;
          if (alpha < 0.01) discard;
          outColor = vec4(0.92, 0.97, 1.0, alpha * 0.75);
        }
      }
    `;

    this.rainProgram = createProgram(gl, vertexSource, fragmentSource);
    this.rainUniforms = {
      matrix: gl.getUniformLocation(this.rainProgram, 'u_matrix'),
      time: gl.getUniformLocation(this.rainProgram, 'u_time'),
      viewport: gl.getUniformLocation(this.rainProgram, 'u_viewport'),
      wind: gl.getUniformLocation(this.rainProgram, 'u_wind'),
      intensity: gl.getUniformLocation(this.rainProgram, 'u_intensity'),
    };

    const aCorner = gl.getAttribLocation(this.rainProgram, 'a_corner');
    const aCenter = gl.getAttribLocation(this.rainProgram, 'a_center');
    const aPhase = gl.getAttribLocation(this.rainProgram, 'a_phase');
    const aSpeed = gl.getAttribLocation(this.rainProgram, 'a_speed');
    const aSize = gl.getAttribLocation(this.rainProgram, 'a_size');
    const aKind = gl.getAttribLocation(this.rainProgram, 'a_kind');

    this.rainVao = gl.createVertexArray();
    gl.bindVertexArray(this.rainVao);

    this.rainQuadBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.rainQuadBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(aCorner);
    gl.vertexAttribPointer(aCorner, 2, gl.FLOAT, false, 0, 0);

    this.rainInstanceBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.rainInstanceBuffer);
    const stride = 6 * 4;
    enableInstanceAttrib(gl, aCenter, 2, stride, 0);
    enableInstanceAttrib(gl, aPhase, 1, stride, 8);
    enableInstanceAttrib(gl, aSpeed, 1, stride, 12);
    enableInstanceAttrib(gl, aSize, 1, stride, 16);
    enableInstanceAttrib(gl, aKind, 1, stride, 20);

    gl.bindVertexArray(null);
  }

  private initCloud(gl: WebGL2RenderingContext): void {
    const vertexSource = `#version 300 es
      precision highp float;

      uniform mat4 u_matrix;
      uniform vec2 u_center;
      uniform float u_span;
      uniform float u_z;

      in vec2 a_corner;
      out vec2 v_uv;

      void main() {
        v_uv = a_corner + 0.5;
        vec2 xy = u_center + a_corner * u_span;
        gl_Position = u_matrix * vec4(xy, u_z / ${WORLD_SIZE.toFixed(3)}, 1.0);
      }
    `;

    const fragmentSource = `#version 300 es
      precision highp float;

      uniform sampler2D u_texture;
      uniform float u_time;
      uniform float u_opacity;

      in vec2 v_uv;
      out vec4 outColor;

      void main() {
        vec2 uv = v_uv + vec2(u_time * 0.003, u_time * 0.0012);
        float density = texture(u_texture, uv).r;
        float edge = smoothstep(0.0, 0.2, v_uv.x) * smoothstep(1.0, 0.8, v_uv.x)
                   * smoothstep(0.0, 0.2, v_uv.y) * smoothstep(1.0, 0.8, v_uv.y);
        float alpha = density * u_opacity * edge;
        if (alpha < 0.004) discard;
        outColor = vec4(0.82, 0.91, 1.0, alpha);
      }
    `;

    this.cloudProgram = createProgram(gl, vertexSource, fragmentSource);
    this.cloudUniforms = {
      matrix: gl.getUniformLocation(this.cloudProgram, 'u_matrix'),
      center: gl.getUniformLocation(this.cloudProgram, 'u_center'),
      span: gl.getUniformLocation(this.cloudProgram, 'u_span'),
      z: gl.getUniformLocation(this.cloudProgram, 'u_z'),
      texture: gl.getUniformLocation(this.cloudProgram, 'u_texture'),
      time: gl.getUniformLocation(this.cloudProgram, 'u_time'),
      opacity: gl.getUniformLocation(this.cloudProgram, 'u_opacity'),
    };

    const aCorner = gl.getAttribLocation(this.cloudProgram, 'a_corner');
    this.cloudVao = gl.createVertexArray();
    gl.bindVertexArray(this.cloudVao);
    this.cloudQuadBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cloudQuadBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(aCorner);
    gl.vertexAttribPointer(aCorner, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.cloudTexture = createCloudTexture(gl);
  }
}

function enableInstanceAttrib(
  gl: WebGL2RenderingContext,
  location: number,
  size: number,
  stride: number,
  offset: number,
): void {
  gl.enableVertexAttribArray(location);
  gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset);
  gl.vertexAttribDivisor(location, 1);
}

function createProgram(
  gl: WebGL2RenderingContext,
  vertexSource: string,
  fragmentSource: string,
): WebGLProgram {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (!program) throw new Error('Unable to create WebGL program');
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(`WebGL program link failed: ${log}`);
  }
  return program;
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Unable to create WebGL shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`WebGL shader compile failed: ${log}`);
  }
  return shader;
}

function createCloudTexture(gl: WebGL2RenderingContext): WebGLTexture {
  const size = 256;
  const source = document.createElement('canvas');
  source.width = size;
  source.height = size;
  const sourceContext = source.getContext('2d');
  if (!sourceContext) throw new Error('Unable to create cloud texture canvas');

  sourceContext.fillStyle = '#000';
  sourceContext.fillRect(0, 0, size, size);
  sourceContext.globalCompositeOperation = 'lighter';

  for (let i = 0; i < 90; i += 1) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const radius = 10 + Math.random() * 46;
    const gradient = sourceContext.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, `rgba(255,255,255,${0.08 + Math.random() * 0.1})`);
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    sourceContext.fillStyle = gradient;
    sourceContext.beginPath();
    sourceContext.arc(x, y, radius, 0, Math.PI * 2);
    sourceContext.fill();
  }

  // Soften the texture. If canvas filters are unavailable the raw blobs still work.
  const output = document.createElement('canvas');
  output.width = size;
  output.height = size;
  const outputContext = output.getContext('2d');
  if (!outputContext) throw new Error('Unable to create cloud texture output canvas');
  outputContext.filter = 'blur(5px)';
  outputContext.drawImage(source, 0, 0);

  const texture = gl.createTexture();
  if (!texture) throw new Error('Unable to create cloud texture');
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, output);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return texture;
}
