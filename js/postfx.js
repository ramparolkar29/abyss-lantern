/* ABYSS LANTERN — WebGL2 post pipeline.
 * scene (2D canvas) -> bright pass -> 2-level separable bloom -> composite
 * composite does: water distortion, lamp darkness mask, volumetric god-rays,
 * caustics, depth colour grade, chromatic aberration, ACES tonemap, grain, vignette.
 * Falls back to RGBA8 + reduced effects when float buffers are unavailable.
 */
window.AL = window.AL || {};

(function (AL) {
  'use strict';

  var VS = [
    '#version 300 es',
    'in vec2 a_pos;',
    'out vec2 v_uv;',
    'void main(){ v_uv = a_pos * 0.5 + 0.5; gl_Position = vec4(a_pos, 0.0, 1.0); }'
  ].join('\n');

  var FS_COMMON = [
    '#version 300 es',
    'precision highp float;',
    'precision highp sampler2D;',
    'in vec2 v_uv;',
    'out vec4 o_col;',
    'vec3 hx(vec3 c){ return max(c, vec3(0.0)); }'
  ].join('\n');

  var FS_BRIGHT = FS_COMMON + [
    'uniform sampler2D u_tex;',
    'uniform float u_thr, u_knee;',
    'void main(){',
    '  vec3 c = hx(texture(u_tex, v_uv).rgb);',
    '  float l = max(max(c.r, c.g), c.b);',
    '  float w = smoothstep(u_thr, u_thr + u_knee, l);',
    '  o_col = vec4(c * w, 1.0);',
    '}'
  ].join('\n');

  var FS_BLUR = FS_COMMON + [
    'uniform sampler2D u_tex;',
    'uniform vec2 u_dir;',
    'void main(){',
    '  vec3 c = texture(u_tex, v_uv).rgb * 0.2270270270;',
    '  c += (texture(u_tex, v_uv + u_dir * 1.3846153846).rgb + texture(u_tex, v_uv - u_dir * 1.3846153846).rgb) * 0.3162162162;',
    '  c += (texture(u_tex, v_uv + u_dir * 3.2307692308).rgb + texture(u_tex, v_uv - u_dir * 3.2307692308).rgb) * 0.0702702703;',
    '  o_col = vec4(c, 1.0);',
    '}'
  ].join('\n');

  var FS_COMPOSITE = FS_COMMON + [
    'uniform sampler2D u_scene;',
    'uniform sampler2D u_b1;',
    'uniform sampler2D u_b2;',
    'uniform vec2  u_res;',
    'uniform float u_time;',
    'uniform vec3  u_lamp;      // screen px, GL origin (y from bottom)',
    'uniform float u_zone;      // 0 = abyss floor, 1 = surface',
    'uniform float u_danger;',
    'uniform float u_heat;',
    'uniform float u_flare;',
    'uniform float u_exposure;',
    'uniform float u_god;',
    'uniform float u_caustic;',
    'uniform float u_quality;   // 1 = full effects',
    'uniform float u_speed;',

    'float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }',
    'float vn(vec2 p){',
    '  vec2 i = floor(p), f = fract(p);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  float a = h21(i), b = h21(i + vec2(1,0)), c = h21(i + vec2(0,1)), d = h21(i + vec2(1,1));',
    '  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);',
    '}',
    'float fn(vec2 p){ return vn(p) * 0.6 + vn(p * 2.03 + 11.0) * 0.29 + vn(p * 4.11 - 7.0) * 0.11; }',
    'vec3 aces(vec3 x){',
    '  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;',
    '  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);',
    '}',

    'void main(){',
    '  vec2 uv = v_uv;',
    '  vec2 px = uv * u_res;',

    /* --- refraction wobble: stronger while moving fast and while hurt --- */
    '  float wob = 0.0016 + u_danger * 0.006 + u_speed * 0.0022;',
    '  vec2 nf = vec2(fn(px * 0.0055 + u_time * 0.11), fn(px * 0.0055 - u_time * 0.09 + 40.0)) - 0.5;',
    '  vec2 duv = uv + nf * wob * 2.0;',

    /* --- lamp mask (light is the only vision) --- */
    '  float ang = atan(px.y - u_lamp.y, px.x - u_lamp.x);',
    '  float turb = fn(vec2(ang * 2.4, u_time * 0.55)) - 0.5;',
    '  float lr = u_lamp.z * (0.62 + turb * 0.07 + u_flare * 0.06);',
    '  float d = distance(px, u_lamp.xy);',
    '  float mask = 1.0 / (1.0 + pow(max(d / max(lr, 1.0), 0.0), 4.6));',
    '  mask = mix(mask, pow(mask, 0.7), u_flare);',

    /* --- chromatic aberration grows with radius and pain --- */
    '  vec2 dir = uv - 0.5;',
    '  float ca = (0.0012 + u_danger * 0.007 + u_speed * 0.0018) * (0.35 + length(dir) * 2.0);',
    '  vec3 col;',
    '  col.r = texture(u_scene, duv + dir * ca).r;',
    '  col.g = texture(u_scene, duv).g;',
    '  col.b = texture(u_scene, duv - dir * ca).b;',

    /* --- depth grade colours --- */
    '  vec3 deep    = vec3(0.030, 0.085, 0.170);',
    '  vec3 mid     = vec3(0.055, 0.230, 0.300);',
    '  vec3 shallow = vec3(0.230, 0.620, 0.720);',
    '  vec3 tint = mix(deep, mid, smoothstep(0.0, 0.55, u_zone));',
    '  tint = mix(tint, shallow, smoothstep(0.5, 1.0, u_zone));',

    '  float ambient = mix(0.004, 0.30, u_zone * u_zone * u_zone);',
    '  float lit = mask * 1.12 + ambient;',
    '  col *= lit;',

    /* --- water fog toward the dark --- */
    '  float fog = pow(clamp(1.0 - lit, 0.0, 1.0), 1.6);',
    '  col += tint * fog * (0.05 + u_zone * 0.46);',

    /* --- bloom, held close to the lamp so the dark stays black --- */
    '  vec3 b1 = hx(texture(u_b1, duv).rgb);',
    '  vec3 b2 = hx(texture(u_b2, duv).rgb);',
    '  float bAmt = (0.55 + u_flare * 0.28) * (0.16 + mask * 1.25);',
    '  col += (b1 * 0.5 + b2 * 0.85) * bAmt;',

    /* --- volumetric god-rays from the surface --- */
    '  if (u_god > 0.001) {',
    '    vec2 sun = vec2(u_res.x * 0.5, u_res.y * 1.55);',
    '    vec2 spd = duv;',
    '    float illum = 0.0, decay = 1.0, w = 1.0;',
    '    int steps = int(9.0 + u_quality * 9.0);',
    '    for (int i = 0; i < 18; i++) {',
    '      if (i >= steps) break;',
    '      spd = mix(sun, spd, 0.952);',
    '      w *= 0.955;',
    '      illum += texture(u_b1, spd).r * w;',
    '    }',
    '    illum /= float(steps);',
    '    float beam = pow(clamp((spd.y - 0.15) * 1.2, 0.0, 1.0), 1.5);',
    '    vec3 rayCol = mix(vec3(0.35, 0.75, 1.0), vec3(0.85, 0.98, 1.0), u_zone);',
    '    col += rayCol * illum * u_god * (0.55 + 0.45 * beam);',
    '  }',

    /* --- surface caustics, upper band only: wide rippling bands, not foam --- */
    '  if (u_caustic > 0.001) {',
    '    float band = smoothstep(0.46, 1.0, uv.y);',
    '    vec2 cp = vec2(px.x * 0.006 + u_time * 0.06, px.y * 0.011 - u_time * 0.1);',
    '    float k = fn(cp * 1.8) + fn(cp * 3.7 + u_time * 0.22) * 0.5;',
    '    float st = pow(abs(sin(k * 3.14159 * 1.6)), 5.0);',
    '    col += mix(vec3(0.2, 0.7, 0.9), vec3(0.9, 1.0, 0.95), u_zone) * st * band * u_caustic * 0.42;',
    '  }',

    /* --- heat shimmer near vents / overheat warning --- */
    '  col += vec3(0.42, 0.13, 0.04) * u_heat * (0.25 + mask * 0.5);',

    /* --- low lamp: pulsing dark red edges, closing in --- */
    '  float edge = smoothstep(0.25, 0.95, length(dir) * 1.35);',
    '  float pulse = 0.55 + 0.45 * sin(u_time * (4.0 + u_danger * 7.0));',
    '  col = mix(col, col * vec3(0.85, 0.30, 0.32), u_danger * edge * pulse * 0.8);',
    '  col *= 1.0 - u_danger * edge * pulse * 0.25;',

    '  col = aces(col * u_exposure);',

    /* --- vignette + grain + final gamma --- */
    '  float vig = smoothstep(1.35, 0.28, length((uv - 0.5) * vec2(1.12, 1.0)) * 2.0);',
    '  col *= mix(0.26, 1.0, vig);',
    '  float g = h21(px + fract(u_time) * 137.0) - 0.5;',
    '  col += g * (0.020 + u_danger * 0.02);',
    '  o_col = vec4(pow(max(col, vec3(0.0)), vec3(1.0 / 2.2)), 1.0);',
    '}'
  ].join('\n');

  function PostFX() {
    this.gl = null;
    this.ok = false;
  }

  PostFX.prototype.init = function (canvas) {
    var gl;
    try {
      gl = canvas.getContext('webgl2', {
        alpha: false, antialias: false, depth: false, stencil: false,
        premultipliedAlpha: false, powerPreference: 'high-performance',
        preserveDrawingBuffer: false
      });
    } catch (e) { gl = null; }
    if (!gl) return false;
    this.gl = gl;

    this.hdr = !!gl.getExtension('EXT_color_buffer_float');
    gl.getExtension('OES_texture_float_linear');

    this.prog = {
      bright: this._program(gl, VS, FS_BRIGHT),
      blur: this._program(gl, VS, FS_BLUR),
      comp: this._program(gl, VS, FS_COMPOSITE)
    };
    if (!this.prog.bright || !this.prog.blur || !this.prog.comp) return false;

    var vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    var vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.vao = vao;

    this.u = {};
    ['bright', 'blur', 'comp'].forEach(function (k) {
      var n = gl.getProgramParameter(this.prog[k], gl.ACTIVE_UNIFORMS), map = {}, i, info;
      for (i = 0; i < n; i++) {
        info = gl.getActiveUniform(this.prog[k], i);
        map[info.name] = gl.getUniformLocation(this.prog[k], info.name);
      }
      this.u[k] = map;
    }, this);

    this.ok = true;
    return true;
  };

  PostFX.prototype._program = function (gl, vs, fs) {
    function sh(type, src) {
      var s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        this._log = gl.getShaderInfoLog(s);
        console.warn('[postfx] shader failed:', this._log);
        gl.deleteShader(s);
        return null;
      }
      return s;
    }
    var v = sh.call(this, gl.VERTEX_SHADER, vs), f = sh.call(this, gl.FRAGMENT_SHADER, fs);
    if (!v || !f) return null;
    var p = gl.createProgram();
    gl.attachShader(p, v); gl.attachShader(p, f);
    gl.bindAttribLocation(p, 0, 'a_pos');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.warn('[postfx] link failed:', gl.getProgramInfoLog(p));
      return null;
    }
    gl.deleteShader(v); gl.deleteShader(f);
    return p;
  };

  /* A canvas/ImageSource upload is always RGBA8 — internalformat must match, so the
   * scene target can't be float. Only the bloom pyramid benefits from HDR range. */
  PostFX.prototype._tex = function (w, h, hdr) {
    var gl = this.gl;
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    var fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex: tex, fbo: fbo, w: w, h: h };
  };

  PostFX.prototype._free = function (t) {
    if (!t) return;
    this.gl.deleteTexture(t.tex);
    this.gl.deleteFramebuffer(t.fbo);
  };

  PostFX.prototype.resize = function (w, h) {
    if (!this.ok) return;
    var gl = this.gl;
    ['scene', 'b1', 'b1t', 'b2', 'b2t'].forEach(function (k) { this._free(this[k]); this[k] = null; }, this);
    this.w = w; this.h = h;
    var hl = this.hdr ? 1 : 0;
    this.scene = this._tex(w, h, 0);
    var hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1);
    this.b1 = this._tex(hw, hh, hl);
    this.b1t = this._tex(hw, hh, hl);
    var qw = Math.max(1, w >> 2), qh = Math.max(1, h >> 2);
    this.b2 = this._tex(qw, qh, hl);
    this.b2t = this._tex(qw, qh, hl);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  };

  PostFX.prototype._bind = function (t) {
    var gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null);
    if (t) gl.viewport(0, 0, t.w, t.h);
    else gl.viewport(0, 0, this.w, this.h);
  };

  /* one separable tap-set: src texture -> dst fbo, direction in texel units */
  PostFX.prototype._blur1 = function (srcTex, dst, dx, dy) {
    var gl = this.gl, u = this.u.blur;
    gl.useProgram(this.prog.blur);
    gl.uniform1i(u.u_tex, 0);
    gl.uniform2f(u.u_dir, dx, dy);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    this._bind(dst);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  PostFX.prototype._bright = function (srcTex, dst, thr) {
    var gl = this.gl, u = this.u.bright;
    gl.useProgram(this.prog.bright);
    gl.uniform1i(u.u_tex, 0);
    gl.uniform1f(u.u_thr, thr);
    gl.uniform1f(u.u_knee, 0.42);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    this._bind(dst);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  /* Two blurs per level: tight then wide, so the halo has both shape and reach.
   * After the chain the result always sits in b1 / b2. */
  PostFX.prototype._bloom = function (sceneTex, thr, q) {
    var wide = q > 0.7;
    this._bright(sceneTex, this.b1, thr);
    this._blur1(this.b1.tex, this.b1t, 1.0 / this.b1.w, 0);
    this._blur1(this.b1t.tex, this.b1, 0, 1.0 / this.b1.h);
    this._blur1(this.b1.tex, this.b1t, 2.4 / this.b1.w, 0);
    this._blur1(this.b1t.tex, this.b1, 0, 2.4 / this.b1.h);
    if (wide) {
      this._blur1(this.b1.tex, this.b1t, 5.0 / this.b1.w, 0);
      this._blur1(this.b1t.tex, this.b1, 0, 5.0 / this.b1.h);
    }

    this._bright(sceneTex, this.b2, thr * 0.72);
    this._blur1(this.b2.tex, this.b2t, 1.4 / this.b2.w, 0);
    this._blur1(this.b2t.tex, this.b2, 0, 1.4 / this.b2.h);
    if (wide) {
      this._blur1(this.b2.tex, this.b2t, 3.4 / this.b2.w, 0);
      this._blur1(this.b2t.tex, this.b2, 0, 3.4 / this.b2.h);
      this._blur1(this.b2.tex, this.b2t, 7.0 / this.b2.w, 0);
      this._blur1(this.b2t.tex, this.b2, 0, 7.0 / this.b2.h);
    }
  };

  /* source: an HTMLCanvasElement drawn with 2D context. p: params object. */
  PostFX.prototype.render = function (source, p) {
    if (!this.ok) return false;
    var gl = this.gl, W = this.w, H = this.h;

    gl.bindTexture(gl.TEXTURE_2D, this.scene.tex);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    } catch (e) {
      this.ok = false;
      this.resize(W, H);
      return false;
    }

    this._bloom(this.scene.tex, p.threshold, p.quality === undefined ? 1 : p.quality);

    /* composite */
    var u = this.u.comp;
    gl.useProgram(this.prog.comp);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.scene.tex);
    gl.uniform1i(u.u_scene, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.b1.tex);
    gl.uniform1i(u.u_b1, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.b2.tex);
    gl.uniform1i(u.u_b2, 2);

    gl.uniform2f(u.u_res, W, H);
    gl.uniform1f(u.u_time, p.time);
    gl.uniform3f(u.u_lamp, p.lampX, H - p.lampY, p.lampR);
    gl.uniform1f(u.u_zone, p.zone);
    gl.uniform1f(u.u_danger, p.danger);
    gl.uniform1f(u.u_heat, p.heat);
    gl.uniform1f(u.u_flare, p.flare);
    gl.uniform1f(u.u_exposure, p.exposure);
    gl.uniform1f(u.u_god, p.god);
    gl.uniform1f(u.u_caustic, p.caustic);
    gl.uniform1f(u.u_quality, p.quality);
    gl.uniform1f(u.u_speed, p.speed);

    this._bind(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  };

  AL.PostFX = new PostFX();
})(window.AL);
