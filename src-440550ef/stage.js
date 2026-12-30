/* Сцена, камера, постобработка (HDR → свечение → стекло маски → плёнка → sRGB), отдельный проход для рук, качество под устройство. */
import * as THREE from 'three';

const QUAD = new THREE.PlaneGeometry(2, 2), VS = 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const pass = (fs, uniforms, extra = {}) => new THREE.Mesh(QUAD, new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, ...extra }));
const NOLENS = 'vec3 lensApply(sampler2D s, sampler2D l, vec2 u){ return texture2D(s, u).rgb; }';

export function createStage(canvas, app) {
  const R = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
  R.outputColorSpace = THREE.LinearSRGBColorSpace; R.toneMapping = THREE.NoToneMapping; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFShadowMap; R.info.autoReset = false;
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#223a46');
  const cam = new THREE.PerspectiveCamera(56, 2, .12, 900); cam.rotation.order = 'YXZ';
  const handScene = new THREE.Scene(), handCam = new THREE.PerspectiveCamera(56, 2, .03, 12); handCam.layers.enable(3);   // руки: своя глубина, своя узкая оптика, свет общий по виду
  const S = { R, scene, cam, handScene, handCam, hands: false, W: 844, H: 390, dpr: 1, q: 2, rot: false, time: 0, lens: null, grade: { exposure: 1.0, vignette: .22, bloom: .24, warm: 0, sat: 1.05, fade: 0, fadeCol: new THREE.Color('#05090c'), contrast: .12, mist: 0 } };

  const gl = R.getContext(), HF = S.half = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float') ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const o = { type: HF, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
  let hdr = null; const mips = [], LV = 5, cam0 = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), fsq = new THREE.Scene();
  const down = pass(`uniform sampler2D t; uniform vec2 px; uniform float first; varying vec2 u;
    vec3 s(vec2 o){ vec3 c = min(texture2D(t, u + o * px).rgb, vec3(24.)); if (first > .5) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(1.1, 2.8, l); c /= 1. + l * .12; } return c; }
    void main(){ vec3 c = s(vec2(0.)) * .25 + (s(vec2(-1.,-1.)) + s(vec2(1.,-1.)) + s(vec2(-1.,1.)) + s(vec2(1.,1.))) * .125 + (s(vec2(-2.,0.)) + s(vec2(2.,0.)) + s(vec2(0.,-2.)) + s(vec2(0.,2.))) * .0625; gl_FragColor = vec4(c, 1.); }`, { t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } });
  const upm = pass(`uniform sampler2D t; uniform vec2 px; uniform float k; varying vec2 u;
    void main(){ vec3 c = texture2D(t, u).rgb * .25 + (texture2D(t, u + px * vec2(1.,0.)).rgb + texture2D(t, u - px * vec2(1.,0.)).rgb + texture2D(t, u + px * vec2(0.,1.)).rgb + texture2D(t, u - px * vec2(0.,1.)).rgb) * .125
      + (texture2D(t, u + px).rgb + texture2D(t, u - px).rgb + texture2D(t, u + px * vec2(1.,-1.)).rgb + texture2D(t, u + px * vec2(-1.,1.)).rgb) * .0625; gl_FragColor = vec4(c * k, 1.); }`, { t: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 1 } }, { blending: THREE.AdditiveBlending, transparent: true });
  const FIN = lensGlsl => `uniform sampler2D t, b, L; uniform float ex, vig, bl, warm, sat, fade, time, lensOn, ct, mist; uniform vec3 fc; uniform vec2 px; varying vec2 u;
    ${lensGlsl}
    vec3 film(vec3 x){ float p = max(x.r, max(x.g, x.b)); x = mix(x, vec3(p), smoothstep(1.1, 9., p) * .6); x *= .74; return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.5); }
    void main(){
      vec3 c = lensOn > .5 ? lensApply(t, L, u) : texture2D(t, u).rgb, g = texture2D(b, u).rgb;
      c += g * bl; c = mix(c, vec3(.62, .74, .78), mist * .5); vec2 q = u - .5; float v = dot(q * vec2(.9, 1.), q * vec2(.9, 1.)); c *= 1. - vig * smoothstep(.06, .5, v) * 1.4;
      c *= ex; c *= mix(vec3(1.), vec3(1.07, 1., .88), warm);
      c = film(c); float l = dot(c, vec3(.2126, .7152, .0722)); c = max(vec3(0.), mix(vec3(l), c, sat)); c = mix(c, c * c * (3. - 2. * c), ct);
      c = mix(c, fc, fade);
      gl_FragColor = vec4(mix(c * 12.92, 1.055 * pow(max(c, vec3(0.)), vec3(1. / 2.4)) - .055, step(.0031308, c)) + (h(u * 731. + time) - .5) * .010, 1.);
    }`;
  const black = new THREE.DataTexture(new Uint8Array([128, 128, 0, 0]), 1, 1); black.needsUpdate = true;
  const final = pass(FIN(NOLENS), { t: { value: null }, b: { value: null }, L: { value: black }, lensOn: { value: 0 }, ex: { value: 1 }, vig: { value: .3 }, bl: { value: .6 }, warm: { value: 0 }, sat: { value: 1 }, fade: { value: 0 }, ct: { value: .1 }, mist: { value: 0 }, fc: { value: null }, time: { value: 0 }, px: { value: new THREE.Vector2() } });
  S.setLens = lens => { S.lens = lens; if (lens && lens.glsl) { final.material.fragmentShader = FIN(lens.glsl); Object.assign(final.material.uniforms, lens.uniforms || {}); final.material.needsUpdate = true; } };
  const blit = (m, rt) => { fsq.children.length = 0; fsq.children.push(m); R.setRenderTarget(rt); R.render(fsq, cam0); };

  function targets() {
    const w = Math.round(S.W * S.dpr), h = Math.round(S.H * S.dpr); hdr && hdr.dispose(); mips.forEach(m => m.dispose()); mips.length = 0;
    hdr = new THREE.WebGLRenderTarget(w, h, { ...o, depthBuffer: true, samples: S.q >= 2 && !S.touch ? 4 : S.q >= 1 ? 2 : 0 });
    let mw = w >> 1, mh = h >> 1; for (let i = 0; i < LV && mh > 6; i++) { mips.push(new THREE.WebGLRenderTarget(mw, mh, o)); mw >>= 1; mh >>= 1; }
  }
  S.touch = navigator.maxTouchPoints > 0 && matchMedia('(pointer:coarse)').matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  S.resize = force => {
    const iw = innerWidth, ih = innerHeight, rot = S.touch && ih > iw, W = rot ? ih : iw, H = rot ? iw : ih, cap = S.q >= 2 ? 2 : S.q === 1 ? 1.5 : 1.15, area = Math.sqrt(1.9e6 / (W * H)), dpr = Math.min(devicePixelRatio || 1, cap, Math.max(1, area * 1.0));
    if (!force && W === S.W && H === S.H && dpr === S.dpr && rot === S.rot) return false; S.W = W; S.H = H; S.dpr = dpr; S.rot = rot;
    app.style.width = W + 'px'; app.style.height = H + 'px'; app.style.transform = rot ? `translateX(${iw}px) rotate(90deg)` : ''; app.classList.toggle('rot', rot); app.style.setProperty('--vw', W + 'px'); app.style.setProperty('--vh', H + 'px');
    R.setPixelRatio(dpr); R.setSize(W, H, false); canvas.style.width = W + 'px'; canvas.style.height = H + 'px'; cam.aspect = handCam.aspect = W / H; S.fov = 2 * Math.atan(Math.max(Math.tan(28 * Math.PI / 180), Math.tan(38 * Math.PI / 180) / (W / H))) * 180 / Math.PI; cam.fov = S.fov; handCam.fov = Math.min(56, S.fov); cam.updateProjectionMatrix(); handCam.updateProjectionMatrix(); targets(); S.onResize && S.onResize(W, H); return true;
  };
  /* координаты пальца → внутри #app */
  S.px = e => S.rot ? e.clientY : e.clientX; S.py = e => S.rot ? innerWidth - e.clientX : e.clientY;
  S.render = dt => {
    S.time += dt; R.setRenderTarget(hdr); R.render(scene, cam);
    if (S.hands) { R.autoClear = false; R.clearDepth(); const sh = R.shadowMap.enabled; R.shadowMap.enabled = false; handScene.environment = scene.environment; R.render(handScene, handCam); R.shadowMap.enabled = sh; R.autoClear = true; }
    const g = S.grade; let src = hdr;
    mips.forEach((m, i) => { down.material.uniforms.t.value = src.texture; down.material.uniforms.first.value = i ? 0 : 1; down.material.uniforms.px.value.set(1 / src.width, 1 / src.height); blit(down, m); src = m; });
    R.autoClear = false; for (let i = mips.length - 1; i > 0; i--) { upm.material.uniforms.t.value = mips[i].texture; upm.material.uniforms.px.value.set(1 / mips[i].width, 1 / mips[i].height); upm.material.uniforms.k.value = .85; blit(upm, mips[i - 1]); } R.autoClear = true;
    const U = final.material.uniforms, L = S.lens, on = L && L.active && L.texture; U.t.value = hdr.texture; U.b.value = mips[0].texture; U.lensOn.value = on ? 1 : 0; U.L.value = on ? L.texture : black; U.ex.value = g.exposure; U.vig.value = g.vignette; U.bl.value = g.bloom; U.warm.value = g.warm; U.sat.value = g.sat; U.fade.value = g.fade; U.fc.value = g.fadeCol; U.ct.value = g.contrast; U.mist.value = g.mist; U.time.value = S.time % 10; blit(final, null);
  };

  /* ── глаза: стоят на палубе, голова гасит часть крена, тряска, отдача, угол ── */
  const E = S.eye = { x: 0, y: 1.66, z: 6, yaw: 0, pitch: -.3, bob: 0, v: 0, shake: 0, kick: 0, kv: 0, zoom: 0, roll: 0, pit: 0, sway: 0, sv: 0 };
  const q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion(), eu = new THREE.Euler(0, 0, 0, 'YXZ'), eu2 = new THREE.Euler(0, 0, 0, 'XYZ'), P = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 56 }, rv = new THREE.Vector3();
  S.shake = a => { E.shake = Math.min(1.6, Math.max(E.shake, a)); }; S.kick = a => { E.kv -= a; };
  S.playPose = (dt, me, motion, head) => {   // поза игрового глаза без применения: заставка стыкуется с ним
    E.x = me.x; E.z = me.z; E.yaw = me.yaw; E.pitch = me.pitch; E.v += (me.v - E.v) * Math.min(1, dt * 8); E.bob = me.walked * 2.3; E.shake *= Math.exp(-dt * 5.5); E.kv += (-E.kick * 190 - E.kv * 20) * dt; E.kick += E.kv * dt;
    E.roll += (motion.roll - E.roll) * Math.min(1, dt * 6); E.pit += (motion.pitch - E.pit) * Math.min(1, dt * 6); E.sv += ((-motion.roll * .55 - E.sway) * 26 - E.sv * 6.5) * dt; E.sway += E.sv * dt;
    const k = Math.min(1, E.v / 3), a = E.shake * E.shake, T = S.time * 27, n = s => Math.sin(T * 1.31 + s) * .6 + Math.sin(T * 2.17 + s * 2.3) * .4; P.pos.set(E.x + E.sway * .16 + n(1) * a * .05, E.y - Math.abs(Math.sin(E.bob)) * .042 * k + .02 * k + n(2) * a * .06, E.z);
    q0.setFromEuler(eu2.set(-E.pit * head, 0, E.roll * head)); q1.setFromEuler(eu.set(E.pitch + E.kick + n(3) * a * .022, E.yaw + n(4) * a * .016, Math.cos(E.bob) * .004 * k + n(5) * a * .02 + E.sway * .04)); P.quat.copy(q0).multiply(q1); if (S.recoil) { P.pos.add(rv.copy(S.recoil.pos).applyQuaternion(P.quat)); if (S.recoil.lean) P.pos.add(S.recoil.lean); P.quat.multiply(q0.setFromEuler(eu.set(S.recoil.rot.x, S.recoil.rot.y, S.recoil.rot.z))); } P.fov = S.fov - E.zoom * 6; return P;
  };
  S.apply = p => { cam.position.copy(p.pos); cam.quaternion.copy(p.quat); if (Math.abs(cam.fov - p.fov) > .01) { cam.fov = p.fov; cam.updateProjectionMatrix(); } cam.updateMatrixWorld(); };
  S.setQuality = q => { S.q = q; S.resize(true); };
  S.resize(true); return S;
}
