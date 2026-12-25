/* OBEMSTAR · Visor 3D del generador de UVs (three.js) */
import * as T from "./lib/three.js";

export function crearVisor(caja) {
  const r = new T.WebGLRenderer({ antialias: true, alpha: true });
  r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); caja.appendChild(r.domElement);
  const esc = new T.Scene(), cam = new T.PerspectiveCamera(35, 1, 0.01, 100), con = new T.OrbitControls(cam, r.domElement), grupo = new T.Group();
  con.enablePan = false; r.domElement.style.touchAction = "pan-y";
  esc.add(grupo, new T.HemisphereLight(0xdff6ff, 0x1a2a30, 2.2)); const luz = new T.DirectionalLight(0xffffff, 2.2); luz.position.set(2, 3, 4); esc.add(luz);
  const pintar = () => r.render(esc, cam);
  con.addEventListener("change", pintar);
  const medir = () => { const w = caja.clientWidth, h = caja.clientHeight; if (!w || !h) return; r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); pintar(); };
  new ResizeObserver(medir).observe(caja);

  const liso = new T.MeshStandardMaterial({ color: 0x9fb8c4, flatShading: true, roughness: 0.7, side: T.DoubleSide });
  const tex = new T.CanvasTexture(tablero()); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 8;
  const tz = new T.CanvasTexture(trazos()); tz.colorSpace = T.SRGBColorSpace; tz.anisotropy = 8;
  const mats = { trazos: new T.MeshStandardMaterial({ map: tz, flatShading: true, roughness: 0.8, side: T.DoubleSide }), modelo: liso, cuadros: new T.MeshStandardMaterial({ map: tex, flatShading: true, roughness: 0.8, side: T.DoubleSide }), islas: new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8, side: T.DoubleSide }) };

  return {
    modelo(d) {
      grupo.children.slice().forEach((m) => { m.geometry.dispose(); grupo.remove(m); });
      grupo.rotation.set(d.zArriba ? -Math.PI / 2 : 0, 0, 0); grupo.position.set(0, 0, 0); grupo.scale.setScalar(1);
      for (const p of d.piezas) { const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(p.pos, 3)); const m = new T.Mesh(g, liso); if (p.matriz) { m.matrix.fromArray(p.matriz); m.matrixAutoUpdate = false; } grupo.add(m); }
      grupo.updateMatrixWorld(true);
      const b = new T.Box3().setFromObject(grupo), e = b.getBoundingSphere(new T.Sphere()), k = 1 / (e.radius || 1);
      grupo.scale.setScalar(k); grupo.position.copy(e.center).multiplyScalar(-k); grupo.updateMatrixWorld(true);
      medir(); cam.position.set(1.9, 1.3, 2.9).multiplyScalar(cam.aspect < 1 ? 0.95 / cam.aspect : 0.9); con.target.set(0, 0, 0); con.update(); pintar();
    },
    uvs(d) {
      const c = new T.Color();
      d.piezas.forEach((p, i) => { const g = grupo.children[i].geometry, col = new Float32Array(3 * p.isla.length);
        for (let k = 0; k < p.isla.length; k++) { c.setHSL(((p.isla[k] * 137.5) % 360) / 360, 0.65, 0.5); col.set([c.r, c.g, c.b], 3 * k); }
        g.setAttribute("uv", new T.BufferAttribute(p.uv, 2)); g.setAttribute("color", new T.BufferAttribute(col, 3)); });
    },
    modo(m) { grupo.children.forEach((x) => { x.material = mats[m]; }); pintar(); }
  };
}

function trazos() { // pinceladas verticales con flecha: enseñan hacia dónde corre el pincel y dónde se corta
  const S = 2048, N = 16, q = S / N, cv = document.createElement("canvas"); cv.width = cv.height = S; const c = cv.getContext("2d");
  c.fillStyle = "#123441"; c.fillRect(0, 0, S, S); let s = 7; const az = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 420; i++) { const x = az() * S, w = 3 + az() * 9; c.strokeStyle = `hsla(${190 + az() * 30} 70% ${35 + az() * 40}% / .55)`; c.lineWidth = w; c.beginPath(); c.moveTo(x, 0); c.bezierCurveTo(x + az() * 14 - 7, S / 3, x + az() * 14 - 7, S * 2 / 3, x, S); c.stroke(); }
  c.strokeStyle = "#ffb35c"; c.lineWidth = q * 0.09; c.lineCap = c.lineJoin = "round";
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = (i + 0.5) * q, y = (j + 0.5) * q; c.beginPath(); c.moveTo(x, y + q * 0.28); c.lineTo(x, y - q * 0.28); c.moveTo(x - q * 0.15, y - q * 0.1); c.lineTo(x, y - q * 0.28); c.lineTo(x + q * 0.15, y - q * 0.1); c.stroke(); }
  return cv;
}

function tablero() { // cuadros con letra y número: si se ven cuadrados y al derecho, las UVs están bien
  const N = 16, S = 2048, q = S / N, cv = document.createElement("canvas"); cv.width = cv.height = S; const c = cv.getContext("2d");
  c.textAlign = "center"; c.textBaseline = "middle"; c.font = `bold ${q * 0.4}px monospace`;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const o = (i + j) % 2; c.fillStyle = o ? "#0e2a36" : "#d8f3ff"; c.fillRect(i * q, j * q, q, q); c.fillStyle = o ? "#4fd1ff" : "#0e2a36"; c.fillText(String.fromCharCode(65 + j) + (i + 1), (i + 0.5) * q, (j + 0.53) * q); }
  return cv;
}
