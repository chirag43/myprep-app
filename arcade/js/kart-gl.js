// Turbo Karts, part 1: a small WebGL renderer for low-poly 3D, with no libraries.
// Shapes are built from boxes, cylinders and spheres with a colour per vertex.
(function () {
  'use strict';

  const KG = window.KG;

  // ---------- 4x4 matrices (column-major, as WebGL expects) ----------

  function mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
    }
    return o;
  }

  function perspective(fov, aspect, near, far) {
    const f = 1 / Math.tan(fov / 2), nf = 1 / (near - far);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
  }

  function lookAt(e, t) {
    let zx = e[0] - t[0], zy = e[1] - t[1], zz = e[2] - t[2];
    let l = Math.hypot(zx, zy, zz) || 1;
    zx /= l; zy /= l; zz /= l;
    let xx = zz, xy = 0, xz = -zx;   // up is +y
    l = Math.hypot(xx, xz) || 1;
    xx /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([
      xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
      -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1
    ]);
  }

  // Placement for one object: move to (x, y, z), turn by yaw (around y), tip by
  // pitch (nose up/down) and roll, then scale. Models face +z.
  function place(x, y, z, yaw, pitch, roll, sx, sy, sz) {
    const cy = Math.cos(yaw || 0), syw = Math.sin(yaw || 0), cp = Math.cos(pitch || 0), sp = Math.sin(pitch || 0), cr = Math.cos(roll || 0), sr = Math.sin(roll || 0);
    sx = sx == null ? 1 : sx; sy = sy == null ? sx : sy; sz = sz == null ? sx : sz;
    // R = Ry(yaw) * Rx(pitch) * Rz(roll)
    const r00 = cy * cr + syw * sp * sr, r01 = -cy * sr + syw * sp * cr, r02 = syw * cp;
    const r10 = cp * sr, r11 = cp * cr, r12 = -sp;
    const r20 = -syw * cr + cy * sp * sr, r21 = syw * sr + cy * sp * cr, r22 = cy * cp;
    return new Float32Array([r00 * sx, r10 * sx, r20 * sx, 0, r01 * sy, r11 * sy, r21 * sy, 0, r02 * sz, r12 * sz, r22 * sz, 0, x, y, z, 1]);
  }

  function rgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
  }

  // ---------- Shapes ----------

  function Shape() { this.data = []; }

  Shape.prototype.tri = function (a, b, c, n, col) {
    const d = this.data;
    [a, b, c].forEach(function (p) { d.push(p[0], p[1], p[2], n[0], n[1], n[2], col[0], col[1], col[2]); });
  };

  Shape.prototype.quad = function (a, b, c, d, col) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    const n = [nx / l, ny / l, nz / l];
    this.tri(a, b, c, n, col);
    this.tri(a, c, d, n, col);
  };

  // A box between two corners. top (optional) gives a different colour to the top face.
  // rise lets the top slope: the +z end is raised by rise (for ramps), along axis 'z' or 'x'.
  Shape.prototype.box = function (x0, y0, z0, x1, y1, z1, color, top, rise, axis) {
    const c = typeof color === 'string' ? rgb(color) : color, t = top ? (typeof top === 'string' ? rgb(top) : top) : c;
    const side = [c[0] * 0.86, c[1] * 0.86, c[2] * 0.86];
    rise = rise || 0;   // a number, or a function as below
    // rise may also be a function (x, z) giving the top height, for ramps that rise the other way.
    const h = typeof rise === 'function' ? rise : function (x, z) { return y1 + (axis === 'x' ? (x - x0) / ((x1 - x0) || 1) : (z - z0) / ((z1 - z0) || 1)) * rise; };
    const A = [x0, y0, z0], B = [x1, y0, z0], C = [x1, y0, z1], D = [x0, y0, z1];
    const E = [x0, h(x0, z0), z0], F = [x1, h(x1, z0), z0], G = [x1, h(x1, z1), z1], Hh = [x0, h(x0, z1), z1];
    this.quad(E, Hh, G, F, t);          // top
    this.quad(A, B, C, D, side);        // bottom
    this.quad(A, E, F, B, side);        // -z
    this.quad(D, C, G, Hh, c);          // +z
    this.quad(A, D, Hh, E, c);          // -x
    this.quad(B, F, G, C, side);        // +x
    return this;
  };

  // A box by centre and size.
  Shape.prototype.cube = function (cx, cy, cz, w, h, d, color, top) {
    return this.box(cx - w / 2, cy - h / 2, cz - d / 2, cx + w / 2, cy + h / 2, cz + d / 2, color, top);
  };

  // A cylinder along y (or along x / z for wheels and barrels). r2 makes a cone.
  Shape.prototype.cyl = function (cx, cy, cz, r, len, color, axis, seg, r2) {
    const c = typeof color === 'string' ? rgb(color) : color, n = seg || 12;
    r2 = r2 == null ? r : r2;
    const at = function (a, along, rad) {
      if (axis === 'x' || axis === 'z') a = -a;   // keeps faces pointing outwards for sideways cylinders
      const u = Math.cos(a) * rad, v = Math.sin(a) * rad;
      if (axis === 'x') return [cx + along, cy + u, cz + v];
      if (axis === 'z') return [cx + u, cy + v, cz + along];
      return [cx + u, cy + along, cz + v];
    };
    for (let i = 0; i < n; i++) {
      const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2;
      const p0 = at(a0, -len / 2, r), p1 = at(a1, -len / 2, r), q0 = at(a0, len / 2, r2), q1 = at(a1, len / 2, r2);
      this.quad(p0, q0, q1, p1, c);
      const bc = at(0, -len / 2, 0), tc = at(0, len / 2, 0);
      const cap = [c[0] * 0.8, c[1] * 0.8, c[2] * 0.8];
      this.quad(bc, p0, p1, bc, cap);
      if (r2 > 0) this.quad(tc, q1, q0, tc, c);
    }
    return this;
  };

  Shape.prototype.ball = function (cx, cy, cz, r, color, seg) {
    const c = typeof color === 'string' ? rgb(color) : color, n = seg || 8;
    const p = function (i, j) {
      const t = i / n * Math.PI, f = j / n * Math.PI * 2;
      return [cx + Math.sin(t) * Math.cos(f) * r, cy + Math.cos(t) * r, cz + Math.sin(t) * Math.sin(f) * r];
    };
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const a = p(i, j), b = p(i + 1, j), cc = p(i + 1, j + 1), d = p(i, j + 1);
        const m = [(a[0] + cc[0]) / 2 - cx, (a[1] + cc[1]) / 2 - cy, (a[2] + cc[2]) / 2 - cz], l = Math.hypot(m[0], m[1], m[2]) || 1;
        const nrm = [m[0] / l, m[1] / l, m[2] / l];
        this.tri(a, cc, b, nrm, c);
        this.tri(a, d, cc, nrm, c);
      }
    }
    return this;
  };

  // A flat ring on the ground (for shockwaves and shadows), facing up.
  Shape.prototype.disc = function (cx, cy, cz, r, color, seg) {
    const c = typeof color === 'string' ? rgb(color) : color, n = seg || 20;
    for (let i = 0; i < n; i++) {
      const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2;
      this.tri([cx, cy, cz], [cx + Math.cos(a1) * r, cy, cz + Math.sin(a1) * r], [cx + Math.cos(a0) * r, cy, cz + Math.sin(a0) * r], [0, 1, 0], c);
    }
    return this;
  };

  // ---------- Renderer ----------

  const VERT = [
    'attribute vec3 aPos; attribute vec3 aNrm; attribute vec3 aCol;',
    'uniform mat4 uVP; uniform mat4 uM;',
    'varying vec3 vCol; varying vec3 vN; varying float vDepth;',
    'void main() {',
    '  vec4 w = uM * vec4(aPos, 1.0);',
    '  gl_Position = uVP * w;',
    '  vN = mat3(uM) * aNrm; vCol = aCol; vDepth = gl_Position.w;',
    '}'
  ].join('\n');
  const FRAG = [
    'precision mediump float;',
    'varying vec3 vCol; varying vec3 vN; varying float vDepth;',
    'uniform vec3 uLight; uniform vec4 uTint; uniform float uAlpha; uniform float uGlow; uniform vec3 uFog; uniform vec2 uFogRange;',
    'void main() {',
    '  vec3 base = mix(vCol, uTint.rgb, uTint.a);',
    '  float d = max(dot(normalize(vN), uLight), 0.0);',
    '  vec3 c = mix(base * (0.5 + 0.6 * d), base, uGlow);',
    '  float f = clamp((vDepth - uFogRange.x) / (uFogRange.y - uFogRange.x), 0.0, 1.0);',
    '  gl_FragColor = vec4(mix(c, uFog, f), uAlpha);',
    '}'
  ].join('\n');

  function Renderer(canvas) {
    const gl = canvas.getContext('webgl', { antialias: true, alpha: false }) || canvas.getContext('experimental-webgl');
    if (!gl) throw new Error('This browser cannot show 3D graphics (WebGL is turned off).');
    this.gl = gl;
    this.canvas = canvas;
    const sh = function (type, src) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    gl.useProgram(p);
    this.loc = {};
    ['aPos', 'aNrm', 'aCol'].forEach(function (n) { this.loc[n] = gl.getAttribLocation(p, n); }, this);
    ['uVP', 'uM', 'uLight', 'uTint', 'uAlpha', 'uGlow', 'uFog', 'uFogRange'].forEach(function (n) { this.loc[n] = gl.getUniformLocation(p, n); }, this);
    ['aPos', 'aNrm', 'aCol'].forEach(function (n) { gl.enableVertexAttribArray(this.loc[n]); }, this);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    const l = [0.45, 0.8, 0.35], n = Math.hypot(l[0], l[1], l[2]);
    gl.uniform3f(this.loc.uLight, l[0] / n, l[1] / n, l[2] / n);
    this.noTint = new Float32Array([0, 0, 0, 0]);
  }

  // Sends a shape to the graphics card. Shapes are drawn from both sides only
  // where they were built that way, so keep faces pointing outwards.
  Renderer.prototype.upload = function (shape) {
    const gl = this.gl, buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(shape.data), gl.STATIC_DRAW);
    return { buf: buf, count: shape.data.length / 9 };
  };

  Renderer.prototype.free = function (mesh) { if (mesh) this.gl.deleteBuffer(mesh.buf); };

  // Matches the drawing buffer to the canvas's size on screen.
  Renderer.prototype.fit = function () {
    const c = this.canvas, dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(320, Math.min(1920, Math.round(c.clientWidth * dpr))), h = Math.round(w * 9 / 16);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  };

  Renderer.prototype.clear = function (color) {
    const gl = this.gl;
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(color[0], color[1], color[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  };

  // One view: part of the screen (fractions 0..1, from the top left) seen by a camera.
  Renderer.prototype.view = function (part, eye, target, fov, fog, fogNear, fogFar) {
    const gl = this.gl, W = this.canvas.width, H = this.canvas.height;
    const x = Math.round(part.x * W), w = Math.round(part.w * W), h = Math.round(part.h * H), y = H - Math.round(part.y * H) - h;
    gl.enable(gl.SCISSOR_TEST);
    gl.viewport(x, y, w, h);
    gl.scissor(x, y, w, h);
    gl.clearColor(fog[0], fog[1], fog[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.vp = mul(perspective(fov, w / h, 0.3, fogFar + 40), lookAt(eye, target));
    gl.uniformMatrix4fv(this.loc.uVP, false, this.vp);
    gl.uniform3f(this.loc.uFog, fog[0], fog[1], fog[2]);
    gl.uniform2f(this.loc.uFogRange, fogNear, fogFar);
    this.size = { w: w, h: h };
    return this.vp;
  };

  // opts: tint [r,g,b,amount], alpha, glow (0 lit .. 1 flat colour)
  Renderer.prototype.draw = function (mesh, model, opts) {
    const gl = this.gl, L = this.loc;
    opts = opts || {};
    const alpha = opts.alpha == null ? 1 : opts.alpha;
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
    gl.vertexAttribPointer(L.aPos, 3, gl.FLOAT, false, 36, 0);
    gl.vertexAttribPointer(L.aNrm, 3, gl.FLOAT, false, 36, 12);
    gl.vertexAttribPointer(L.aCol, 3, gl.FLOAT, false, 36, 24);
    gl.uniformMatrix4fv(L.uM, false, model);
    gl.uniform4fv(L.uTint, opts.tint || this.noTint);
    gl.uniform1f(L.uAlpha, alpha);
    gl.uniform1f(L.uGlow, opts.glow || 0);
    if (alpha < 1) { gl.enable(gl.BLEND); gl.depthMask(false); }
    if (opts.twoSided) gl.disable(gl.CULL_FACE);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    if (opts.twoSided) gl.enable(gl.CULL_FACE);
    if (alpha < 1) { gl.disable(gl.BLEND); gl.depthMask(true); }
  };

  // Screen position (in the view's own pixels, 0..w, 0..h) of a point, or null if behind.
  Renderer.prototype.project = function (x, y, z) {
    const m = this.vp;
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12], cy = m[1] * x + m[5] * y + m[9] * z + m[13], cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (cw <= 0.1) return null;
    return { x: (cx / cw * 0.5 + 0.5), y: (0.5 - cy / cw * 0.5) };
  };

  KG.kart3d = { Shape: Shape, Renderer: Renderer, place: place, rgb: rgb, mul: mul };
})();
