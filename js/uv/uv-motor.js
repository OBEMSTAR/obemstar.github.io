/* ==========================================================================
   OBEMSTAR · MOTOR DE UVs
   --------------------------------------------------------------------------
   1. Suelda vértices y busca aristas (sin tocar tu geometría original).
   2. Agrupa polígonos por orientación, sin cruzar nunca una arista dura.
   3. Aplana cada isla (ARAP: conserva tamaños, densidad de texel uniforme).
   4. Une islas vecinas mientras no haya estirón, giros ni solapes.
   5. Empaqueta todo en 0-1 con margen entre islas.
   Trabaja con polígonos completos: los quads siguen siendo quads.
   ========================================================================== */

export const CALIDADES = {
  menos:      { media: 1.14, pico: 1.75 },
  equilibrio: { media: 1.07, pico: 1.40 },
  precision:  { media: 1.03, pico: 1.18 },
  pintado:    { media: 1.16, pico: 1.85 }
};
/* Estilo "hand painted": islas grandes que cruzan aristas duras, orientadas como el modelo
   (arriba en 3D = arriba en la textura), tubos enderezados y costuras en zonas poco visibles.
   Cada pieza trae: arriba [x,y,z] y frente [x,y,z] en su propio espacio. */

/* piezas: [{ pos, inicio, vert, grupo }]
   pos: xyz por vértice · inicio: índice de la 1ª esquina de cada polígono (n+1) · vert: vértice de cada esquina */
export function hacerUVs(piezas, op, avisar = () => {}) {
  const o = { angulo: 65, calidad: "equilibrio", textura: 2048, margen: 8, segundos: 45, ...op };
  avisar("ANALIZANDO MALLA", 0.02);
  const M = o.malla || construirMalla(piezas, o.angulo);
  avisar("AGRUPANDO CARAS", 0.08);
  const mano = o.estilo === "pintado";
  const S = new Segmentador(M, mano ? CALIDADES.pintado : CALIDADES[o.calidad] || CALIDADES.equilibrio, piezas);
  S.mano = mano;
  if (mano) S.tubos();
  S.agrupar();
  avisar("APLANANDO ISLAS", 0.2);
  S.aplanarIniciales();
  S.unir(o.segundos * 1000, (f) => avisar("UNIENDO ISLAS", 0.3 + 0.4 * f));
  avisar("PULIENDO", 0.72);
  S.pulir();
  avisar("EMPAQUETANDO", 0.82);

  // Un atlas por cada grupo
  const uv = new Float64Array(M.nEsq * 2);
  const islaDeEsquina = new Int32Array(M.nEsq).fill(-1);
  const grupos = new Map();
  S.lista().forEach((isla, i) => {
    isla.id = i;
    const g = piezas[M.piezaDeCara[isla.caras[0]]].grupo || 0;
    if (!grupos.has(g)) grupos.set(g, []);
    grupos.get(g).push(isla);
  });
  const atlas = [];
  for (const [g, islas] of grupos) {
    for (const I of islas) enderezar(I, mano ? S.rumbo(I) : null);
    const r = empaquetar(islas, o.textura, o.margen, mano ? 1 : 4);
    atlas.push({ grupo: g, islas: islas.length, ocupacion: r.ocupacion, pxUnidad: r.escala * o.textura });
    for (const I of islas)
      for (let k = 0; k < I.esq.length; k++) {
        const c = I.esq[k], v = I.loc[k];
        uv[2 * c] = I.uv[2 * v]; uv[2 * c + 1] = I.uv[2 * v + 1];
        islaDeEsquina[c] = I.id;
      }
  }

  // Resumen de calidad
  let at = 0, est = 0, vert = 0, bien = 0;
  if (mano) for (const I of S.lista()) { const a = S.alineado(I); vert += a[0]; bien += a[1]; }
  for (const I of S.lista()) { at += I.nota.area; est += I.nota.media * I.nota.area; }
  avisar("LISTO", 1);
  // Reparto por pieza
  const salida = piezas.map((p, i) => ({
    uv: uv.slice(2 * M.baseEsq[i], 2 * M.baseEsq[i + 1]),
    isla: islaDeEsquina.slice(M.baseEsq[i], M.baseEsq[i + 1])
  }));
  return { piezas: salida, tri: M.triPorPieza, atlas, islas: S.lista().length, estiron: at ? est / at - 1 : 0,
           poligonos: M.nCaras, triangulos: M.tri.length / 3, textura: o.textura, derecho: mano && vert > 0 ? bien / vert : null, costura: S.costura() };
}

/* ---------- 1 · malla ---------- */
class Tabla { // tabla hash de enteros: (a,b,c) -> id
  constructor(n) { let t = 16; while (t < n * 2) t *= 2; this.m = t - 1; this.h = new Int32Array(t).fill(-1); this.k = new Float64Array(n * 3); this.n = 0; }
  id(a, b, c) {
    let h = (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663) ^ Math.imul(c | 0, 83492791));
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = (h ^ (h >>> 13)) & this.m;
    for (;;) {
      const i = this.h[h];
      if (i < 0) { const j = this.n++; this.h[h] = j; this.k[3 * j] = a; this.k[3 * j + 1] = b; this.k[3 * j + 2] = c; return j; }
      if (this.k[3 * i] === a && this.k[3 * i + 1] === b && this.k[3 * i + 2] === c) return i;
      h = (h + 1) & this.m;
    }
  }
}

export function soldar(pos) {
  const n = pos.length / 3;
  const mi = [Infinity, Infinity, Infinity], ma = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i++) { const k = i % 3, v = pos[i]; if (v < mi[k]) mi[k] = v; if (v > ma[k]) ma[k] = v; }
  const paso = (Math.hypot(ma[0] - mi[0], ma[1] - mi[1], ma[2] - mi[2]) || 1) * 2e-6;
  const T = new Tabla(n), de = new Uint32Array(n);
  for (let i = 0; i < n; i++)
    de[i] = T.id(Math.round((pos[3 * i] - mi[0]) / paso), Math.round((pos[3 * i + 1] - mi[1]) / paso), Math.round((pos[3 * i + 2] - mi[2]) / paso));
  return { de, total: T.n };
}

export function construirMalla(piezas, angulo = 65) {
  let nEsq = 0, nCaras = 0, nV = 0;
  const baseEsq = [0], sold = [];
  for (const p of piezas) {
    nEsq += p.vert.length; nCaras += p.inicio.length - 1; baseEsq.push(nEsq);
    const s = soldar(p.pos); s.base = nV; nV += s.total; sold.push(s);
  }
  const P = new Float64Array(nV * 3), V = new Uint32Array(nEsq), ini = new Uint32Array(nCaras + 1), piezaDeCara = new Uint32Array(nCaras);
  let c = 0, f = 0;
  piezas.forEach((p, i) => {
    const s = sold[i];
    for (let v = 0; v < s.de.length; v++) { const w = 3 * (s.base + s.de[v]); P[w] = p.pos[3 * v]; P[w + 1] = p.pos[3 * v + 1]; P[w + 2] = p.pos[3 * v + 2]; }
    const b = c;
    for (let k = 0; k < p.vert.length; k++) V[c++] = s.base + s.de[p.vert[k]];
    for (let k = 0; k < p.inicio.length - 1; k++) { ini[f] = b + p.inicio[k]; piezaDeCara[f++] = i; }
  });
  ini[nCaras] = nEsq;

  // normales (Newell) y áreas
  const N = new Float64Array(nCaras * 3), A = new Float64Array(nCaras), caraDeEsq = new Uint32Array(nEsq);
  for (f = 0; f < nCaras; f++) {
    let x = 0, y = 0, z = 0; const a = ini[f], b = ini[f + 1], o = 3 * V[a];
    for (let k = a; k < b; k++) {
      caraDeEsq[k] = f;
      const p = 3 * V[k], q = 3 * V[k + 1 < b ? k + 1 : a];
      const px = P[p] - P[o], py = P[p + 1] - P[o + 1], pz = P[p + 2] - P[o + 2], qx = P[q] - P[o], qy = P[q + 1] - P[o + 1], qz = P[q + 2] - P[o + 2];
      x += py * qz - pz * qy; y += pz * qx - px * qz; z += px * qy - py * qx;
    }
    const l = Math.hypot(x, y, z); A[f] = l / 2;
    if (l > 0) { N[3 * f] = x / l; N[3 * f + 1] = y / l; N[3 * f + 2] = z / l; }
  }

  // triangulación (solo interna, para aplanar y ver)
  const tri = [], triIni = new Uint32Array(nCaras + 1);
  for (f = 0; f < nCaras; f++) {
    triIni[f] = tri.length / 3;
    triangular(P, V, ini[f], ini[f + 1], N[3 * f], N[3 * f + 1], N[3 * f + 2], tri);
  }
  triIni[nCaras] = tri.length / 3;
  const triPorPieza = piezas.map(() => []);
  for (f = 0; f < nCaras; f++) { const i = piezaDeCara[f]; for (let t = 3 * triIni[f]; t < 3 * triIni[f + 1]; t++) triPorPieza[i].push(tri[t] - baseEsq[i]); }

  // aristas
  const T = new Tabla(nEsq), aristaDeEsq = new Int32Array(nEsq);
  const h1 = new Int32Array(nEsq).fill(-1), h2 = new Int32Array(nEsq).fill(-1), cuenta = new Uint8Array(nEsq);
  for (f = 0; f < nCaras; f++) for (let k = ini[f]; k < ini[f + 1]; k++) {
    const a = V[k], b = V[k + 1 < ini[f + 1] ? k + 1 : ini[f]], e = T.id(Math.min(a, b), Math.max(a, b), 0);
    aristaDeEsq[k] = e;
    if (cuenta[e] === 0) h1[e] = k; else if (cuenta[e] === 1) h2[e] = k;
    if (cuenta[e] < 3) cuenta[e]++;
  }
  const nA = T.n, tipo = new Uint8Array(nA), largo = new Float64Array(nA); // tipo: 0 borde · 1 dura · 2 suave
  const cosD = Math.cos(angulo * Math.PI / 180);
  for (let e = 0; e < nA; e++) {
    const a = 3 * T.k[3 * e], b = 3 * T.k[3 * e + 1];
    largo[e] = Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]);
    if (cuenta[e] !== 2 || V[h1[e]] === V[h2[e]] || a === b) continue; // borde, no-manifold o caras giradas
    const p = caraDeEsq[h1[e]], q = caraDeEsq[h2[e]];
    if (p === q) continue;
    const plano = A[p] === 0 || A[q] === 0;
    tipo[e] = plano || N[3 * p] * N[3 * q] + N[3 * p + 1] * N[3 * q + 1] + N[3 * p + 2] * N[3 * q + 2] > cosD ? 2 : 1;
  }
  return { P, V, ini, N, A, tri: Uint32Array.from(tri), triIni, triPorPieza, caraDeEsq, aristaDeEsq, h1, h2, tipo, largo, nA, nEsq, nCaras, piezaDeCara, baseEsq };
}

function triangular(P, V, a, b, nx, ny, nz, out) {
  const n = b - a;
  if (n < 3) return;
  if (n === 3) { out.push(a, a + 1, a + 2); return; }
  // proyección 2D sobre el plano del polígono
  const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
  let i = 0, j = 1, s = nz < 0 ? -1 : 1;
  if (ax >= ay && ax >= az) { i = 1; j = 2; s = nx < 0 ? -1 : 1; } else if (ay >= az) { i = 2; j = 0; s = ny < 0 ? -1 : 1; }
  const X = (k) => P[3 * V[k] + i] * s, Y = (k) => P[3 * V[k] + j];
  const cruz = (p, q, r) => (X(q) - X(p)) * (Y(r) - Y(p)) - (Y(q) - Y(p)) * (X(r) - X(p));
  const L = []; for (let k = a; k < b; k++) L.push(k);
  if (n === 4) {
    const d = (p, q) => Math.hypot(P[3 * V[p]] - P[3 * V[q]], P[3 * V[p] + 1] - P[3 * V[q] + 1], P[3 * V[p] + 2] - P[3 * V[q] + 2]);
    const ok1 = Math.min(cruz(a, a + 1, a + 2), cruz(a, a + 2, a + 3)), ok2 = Math.min(cruz(a + 1, a + 2, a + 3), cruz(a + 1, a + 3, a));
    if (ok2 > 0 && (ok1 <= 0 || d(a + 1, a + 3) < d(a, a + 2) * 0.999)) out.push(a + 1, a + 2, a + 3, a + 1, a + 3, a);
    else out.push(a, a + 1, a + 2, a, a + 2, a + 3);
    return;
  }
  let desde = 0;
  while (L.length > 3) { // recorte de orejas (en polígonos enormes vale la primera que sirva)
    const rapido = L.length > 60; let mejor = -1, nota = -Infinity;
    for (let i0 = 0; i0 < L.length; i0++) {
      const k = rapido ? (desde + i0) % L.length : i0;
      const p = L[(k + L.length - 1) % L.length], q = L[k], r = L[(k + 1) % L.length], z = cruz(p, q, r);
      if (z <= 0) continue;
      let dentro = false;
      for (const m of L) if (m !== p && m !== q && m !== r && V[m] !== V[p] && V[m] !== V[q] && V[m] !== V[r] && cruz(p, q, m) >= 0 && cruz(q, r, m) >= 0 && cruz(r, p, m) >= 0) { dentro = true; break; }
      if (dentro) continue;
      const l = Math.max((X(q) - X(p)) ** 2 + (Y(q) - Y(p)) ** 2, (X(r) - X(q)) ** 2 + (Y(r) - Y(q)) ** 2, (X(p) - X(r)) ** 2 + (Y(p) - Y(r)) ** 2);
      if (z / l > nota) { nota = z / l; mejor = k; }
      if (rapido) break;
    }
    if (mejor < 0) mejor = 0;
    out.push(L[(mejor + L.length - 1) % L.length], L[mejor], L[(mejor + 1) % L.length]);
    L.splice(mejor, 1); desde = mejor + 1;
  }
  out.push(L[0], L[1], L[2]);
}

/* ---------- montículo de prioridad ---------- */
class Cola {
  constructor() { this.c = []; this.d = []; }
  get n() { return this.c.length; }
  mete(c, d) { const C = this.c, D = this.d; let i = C.length; C.push(c); D.push(d);
    while (i) { const p = (i - 1) >> 1; if (C[p] <= c) break; C[i] = C[p]; D[i] = D[p]; i = p; } C[i] = c; D[i] = d; }
  saca() { const C = this.c, D = this.d, r = D[0], c = C.pop(), d = D.pop(), n = C.length;
    if (n) { let i = 0; for (;;) { let h = 2 * i + 1; if (h >= n) break; if (h + 1 < n && C[h + 1] < C[h]) h++; if (C[h] >= c) break; C[i] = C[h]; D[i] = D[h]; i = h; } C[i] = c; D[i] = d; }
    return r; }
}

/* ---------- 2 a 4 · segmentación ---------- */
class Segmentador {
  constructor(M, lim, piezas) { this.M = M; this.piezas = piezas; this.lim = lim; this.cosida = new Uint8Array(M.nA); this.islas = new Map(); this.sig = 0; this.islaDe = new Int32Array(M.nCaras).fill(-1); }
  lista() { return [...this.islas.values()]; }

  // Agrupa caras con orientación parecida (error L2,1 de las normales)
  agrupar(caras = null, limite = 0.14) {
    const { M } = this, { N, A } = M;
    const todas = caras || Array.from({ length: M.nCaras }, (_, i) => i), n = todas.length;
    let loc = null; if (caras) { loc = new Map(); caras.forEach((f, i) => loc.set(f, i)); }
    const idx = (f) => (loc ? (loc.has(f) ? loc.get(f) : -1) : f);
    const padre = new Int32Array(n), ver = new Int32Array(n), area = new Float64Array(n), per = new Float64Array(n), S = new Float64Array(3 * n), vec = new Array(n);
    let amed = 0; for (const f of todas) amed += A[f]; amed = amed / n || 1;
    for (let i = 0; i < n; i++) { const f = todas[i]; padre[i] = i; area[i] = A[f]; for (let k = 0; k < 3; k++) S[3 * i + k] = N[3 * f + k] * A[f]; vec[i] = new Map(); }
    for (let i = 0; i < n; i++) { const f = todas[i];
      for (let c = M.ini[f]; c < M.ini[f + 1]; c++) { const e = M.aristaDeEsq[c]; per[i] += M.largo[e];
        if (M.tipo[e] !== 2) continue;
        const j = idx(M.caraDeEsq[M.h1[e] === c ? M.h2[e] : M.h1[e]]); if (j >= 0 && j !== i) vec[i].set(j, (vec[i].get(j) || 0) + M.largo[e]); } }
    const E = (a, x, y, z) => (a > 0 ? a - (x * x + y * y + z * z) / a : 0);
    const cola = new Cola();
    const proponer = (a, b) => {
      const at = area[a] + area[b], x = S[3 * a] + S[3 * b], y = S[3 * a + 1] + S[3 * b + 1], z = S[3 * a + 2] + S[3 * b + 2], e = E(at, x, y, z);
      if (at > 0 && e / at > limite) return;
      const d = e - E(area[a], S[3 * a], S[3 * a + 1], S[3 * a + 2]) - E(area[b], S[3 * b], S[3 * b + 1], S[3 * b + 2]);
      const comp = 1 - Math.min(1, vec[a].get(b) / (Math.min(per[a], per[b]) || 1));
      cola.mete(Math.max(0, d) + 0.02 * comp * Math.min(area[a], area[b]), [a, b, ver[a], ver[b]]);
    };
    for (let i = 0; i < n; i++) for (const j of vec[i].keys()) if (i < j) proponer(i, j);
    while (cola.n) {
      let [a, b, va, vb] = cola.saca();
      if (padre[a] !== a || padre[b] !== b || ver[a] !== va || ver[b] !== vb) continue;
      if (vec[a].size < vec[b].size) [a, b] = [b, a];
      const comun = vec[a].get(b);
      padre[b] = a; ver[a]++; area[a] += area[b]; per[a] += per[b] - 2 * comun;
      for (let k = 0; k < 3; k++) S[3 * a + k] += S[3 * b + k];
      vec[a].delete(b); 
      for (const [j, l] of vec[b]) { if (j === a) continue; vec[j].delete(b); const s = (vec[a].get(j) || 0) + l; vec[a].set(j, s); vec[j].set(a, s); }
      vec[b] = null;
      for (const j of vec[a].keys()) proponer(a, j);
    }
    const raiz = (i) => { while (padre[i] !== i) i = padre[i] = padre[padre[i]]; return i; };
    if (!caras) this.alisar(raiz, padre);
    const g = new Map();
    for (let i = 0; i < n; i++) { const r = raiz(i); if (!g.has(r)) g.set(r, []); g.get(r).push(todas[i]); }
    if (caras) return [...g.values()];
    this.iniciales = [...g.values()].filter((c) => this.islaDe[c[0]] < 0);
  }

  // Busca tubos hechos con anillos de quads (brazos, cuernos, mangos...) y los abre por la línea menos visible
  tubos() {
    const M = (this.M = { ...this.M, tipo: this.M.tipo.slice() }), { ini, V, P, A, N } = M;
    const quad = (f) => ini[f + 1] - ini[f] === 4, opu = (c) => (M.h1[M.aristaDeEsq[c]] === c ? M.h2 : M.h1)[M.aristaDeEsq[c]];
    const esq = (c, k) => { const f = M.caraDeEsq[c]; return ini[f] + ((c - ini[f] + k) & 3); }, lar = (c) => M.largo[M.aristaDeEsq[c]];
    const de = new Int32Array(M.nEsq).fill(-1), an = []; // an: esquinas de entrada; las aristas entrada+1 y entrada+3 son los lados del anillo
    for (let c0 = 0; c0 < M.nEsq; c0++) {
      const f0 = M.caraDeEsq[c0]; if (!quad(f0) || c0 - ini[f0] > 1) continue;
      const L = [], caras = new Set(); let c = c0, ok = false;
      while (L.length < 512) { const f = M.caraDeEsq[c]; if (!quad(f) || caras.has(f)) break; caras.add(f); L.push(c); const s = esq(c, 2); if (!M.tipo[M.aristaDeEsq[s]]) break; c = opu(s); if (c === c0) { ok = true; break; } }
      if (!ok || L.length < 3 || de[c0] >= 0 || de[esq(c0, 2)] >= 0) continue;
      const i = an.length; for (const x of L) de[x] = i;
      let g = 0, h = 0, a = 0; for (const x of L) { g += (lar(esq(x, 1)) + lar(esq(x, 3))) / 2; h += lar(x) / L.length; a += A[M.caraDeEsq[x]]; }
      an.push({ L, g, h, a });
    }
    // anillo contiguo por un lado: devuelve sus esquinas ordenadas igual que las del actual
    const vecino = (L, lado) => { const R = []; for (const x of L) { const c = esq(x, lado), e = M.aristaDeEsq[c]; if (M.tipo[e] !== 2) return null; const d = opu(c); if (!quad(M.caraDeEsq[d])) return null; R.push(esq(d, lado === 1 ? 1 : 3)); }
      return R; };
    const pend = (a, b) => Math.abs(a.g - b.g) / (a.h + b.h);
    const datos = (L) => { let g = 0, h = 0, a = 0; for (const x of L) { g += (lar(esq(x, 1)) + lar(esq(x, 3))) / 2; h += lar(x) / L.length; a += A[M.caraDeEsq[x]]; } return { L, g, h, a }; };
    const cand = [], visto = new Uint8Array(an.length);
    for (let i = 0; i < an.length; i++) {
      if (visto[i]) continue; visto[i] = 1;
      const T = [an[i]], usadas = new Set(an[i].L.map((c) => M.caraDeEsq[c])); let cerrado = false;
      for (const lado of [1, 3]) for (let x = an[i]; ;) {
        const R = vecino(x.L, lado); if (!R) break; const fs = R.map((c) => M.caraDeEsq[c]);
        if (fs.some((f) => usadas.has(f))) { cerrado = true; break; } if (new Set(fs).size < fs.length) break;
        const y = datos(R); if (pend(x, y) > 0.6) break;
        const id = de[R[0]] >= 0 ? de[R[0]] : de[esq(R[0], 2)]; if (id >= 0) visto[id] = 1;
        fs.forEach((f) => usadas.add(f)); lado === 1 ? T.push(y) : T.unshift(y); x = y;
      }
      const largo = T.reduce((q, x) => q + x.h, 0), g = T.reduce((q, x) => q + x.g * x.h, 0) / (largo || 1), a = T.reduce((q, x) => q + x.a, 0);
      let nx = 0, ny = 0, nz = 0; for (const f of usadas) { nx += N[3 * f] * A[f]; ny += N[3 * f + 1] * A[f]; nz += N[3 * f + 2] * A[f]; }
      if (g > 0 && largo / g >= 0.4 && Math.hypot(nx, ny, nz) < 0.6 * a) cand.push({ T, a, largo, nota: a * Math.min(4, largo / g) });
    }
    const areaG = {}; for (let f = 0; f < M.nCaras; f++) { const g = this.piezas[M.piezaDeCara[f]].grupo || 0; areaG[g] = (areaG[g] || 0) + A[f]; }
    const usada = new Uint8Array(M.nCaras);
    for (const { T: todo, a, largo } of cand.sort((x, y) => y.nota - x.nota)) {
      const c0 = M.caraDeEsq[todo[0].L[0]], tot = areaG[this.piezas[M.piezaDeCara[c0]].grupo || 0];
      if (a < 0.004 * tot || todo.some((x) => x.L.some((c) => usada[M.caraDeEsq[c]]))) continue;
      const trozos = Math.min(todo.length, Math.max(1, Math.ceil(largo / (1.9 * Math.sqrt(tot))))), partes = Array.from({ length: trozos }, () => []);
      let ac = 0; for (const x of todo) { partes[Math.min(trozos - 1, Math.floor((ac + x.h / 2) / largo * trozos))].push(x); ac += x.h; }
      const n = todo[0].L.length; let col = 0, mej = Infinity; // columna donde menos se ve el corte
      for (let k = 0; k < n; k++) { let v = 0; for (const x of todo) { const e = M.aristaDeEsq[x.L[k]]; v += (this.vista(e, false) - (M.tipo[e] === 1 ? 0.15 : 0)) * M.largo[e]; } if (v < mej) { mej = v; col = k; } }
      for (const T of partes) {
        if (!T.length) continue;
        const caras = T.flatMap((x) => x.L.map((c) => M.caraDeEsq[c])), una = new Set();
        T.forEach((x, i) => { x.L.forEach((c, k) => { if (k !== col) una.add(M.aristaDeEsq[c]); if (i < T.length - 1) una.add(M.aristaDeEsq[esq(c, 1)]); }); });
        const I = this.crear(caras, (e) => una.has(e)); this.proyectar(I); preparar(I); I.nota = { area: 0, giros: 1, media: 9, pico: 9 };
        if (!this.cuadricular(I, 1.25, 2.1)) continue;
        I.fija = true; for (const f of caras) usada[f] = 1; for (const e of una) this.cosida[e] = 1;
        for (const c of I.bordeEsq) if (M.tipo[M.aristaDeEsq[c]] === 2) M.tipo[M.aristaDeEsq[c]] = 1;
        this.guardar(I);
      }
    }
  }

  // Quita dientes de sierra: pasa cada cara suelta del contorno a la isla con la que comparte más borde
  alisar(raiz, padre) {
    const { M } = this, G = new Int32Array(M.nCaras); for (let f = 0; f < G.length; f++) G[f] = raiz(f);
    for (let v = 0, cambios = 1; v < 12 && cambios; v++) {
      cambios = 0;
      for (let f = 0; f < G.length; f++) {
        let propias = 0, lp = 0, a = -1, la = 0, b = -1, lb = 0, dura = false;
        for (let c = M.ini[f]; c < M.ini[f + 1]; c++) { const e = M.aristaDeEsq[c]; if (M.tipo[e] === 1) dura = true; if (M.tipo[e] !== 2) continue;
          const g = G[M.caraDeEsq[M.h1[e] === c ? M.h2[e] : M.h1[e]]], l = M.largo[e];
          if (g === G[f]) { propias++; lp += l; } else if (g === a) la += l; else if (g === b) lb += l; else if (a < 0) { a = g; la = l; } else if (b < 0) { b = g; lb = l; } }
        if (lb > la) { a = b; la = lb; }
        if (propias === 1 && !dura && a >= 0 && la > lp * 1.05) { G[f] = a; cambios++; }
      }
    }
    // la raíz de cada grupo es una cara cualquiera de las que quedan en él
    const pr = new Map(); for (let f = 0; f < G.length; f++) if (!pr.has(G[f])) pr.set(G[f], f);
    for (let f = 0; f < G.length; f++) padre[f] = pr.get(G[f]);
  }

  crear(caras, cosidas) { // isla con sus vértices UV, soldados a través de las aristas cosidas
    const { M } = this, esq = [], pos = new Map();
    for (const f of caras) for (let c = M.ini[f]; c < M.ini[f + 1]; c++) { pos.set(c, esq.length); esq.push(c); }
    const p = new Int32Array(esq.length); for (let i = 0; i < p.length; i++) p[i] = i;
    const R = (i) => { while (p[i] !== i) i = p[i] = p[p[i]]; return i; };
    const sig = (c) => { const f = M.caraDeEsq[c]; return c + 1 < M.ini[f + 1] ? c + 1 : M.ini[f]; };
    const borde = [];
    for (const c of esq) {
      const e = M.aristaDeEsq[c];
      if (!cosidas(e)) { borde.push(c); continue; }
      if (M.h1[e] !== c) continue;
      const d = M.h2[e];
      p[R(pos.get(c))] = R(pos.get(sig(d))); p[R(pos.get(sig(c)))] = R(pos.get(d));
    }
    const num = new Int32Array(esq.length).fill(-1), loc = new Int32Array(esq.length); let n = 0;
    for (let i = 0; i < esq.length; i++) { const r = R(i); if (num[r] < 0) num[r] = n++; loc[i] = num[r]; }
    const nt = caras.reduce((s, f) => s + M.triIni[f + 1] - M.triIni[f], 0), T = new Int32Array(nt * 3);
    let t = 0; for (const f of caras) for (let k = 3 * M.triIni[f]; k < 3 * M.triIni[f + 1]; k++) T[t++] = loc[pos.get(M.tri[k])];
    const xyz = new Float64Array(3 * n);
    for (let i = 0; i < esq.length; i++) { const v = 3 * M.V[esq[i]], w = 3 * loc[i]; xyz[w] = M.P[v]; xyz[w + 1] = M.P[v + 1]; xyz[w + 2] = M.P[v + 2]; }
    const B = new Int32Array(borde.length * 2);
    borde.forEach((c, i) => { B[2 * i] = loc[pos.get(c)]; B[2 * i + 1] = loc[pos.get(sig(c))]; });
    return { caras, esq, loc, n, T, xyz, B, bordeEsq: borde, pos, uv: new Float64Array(2 * n) };
  }

  proyectar(I) {
    const { N, A } = this.M; let x = 0, y = 0, z = 0;
    for (const f of I.caras) { x += N[3 * f] * A[f]; y += N[3 * f + 1] * A[f]; z += N[3 * f + 2] * A[f]; }
    const l = Math.hypot(x, y, z); if (l > 0) { x /= l; y /= l; z /= l; } else z = 1;
    let ux, uy, uz; if (Math.abs(z) < 0.9) { ux = -y; uy = x; uz = 0; } else { ux = 0; uy = -z; uz = y; }
    const m = Math.hypot(ux, uy, uz); ux /= m; uy /= m; uz /= m;
    const vx = y * uz - z * uy, vy = z * ux - x * uz, vz = x * uy - y * ux;
    for (let i = 0; i < I.n; i++) { const a = I.xyz[3 * i], b = I.xyz[3 * i + 1], c = I.xyz[3 * i + 2]; I.uv[2 * i] = a * ux + b * uy + c * uz; I.uv[2 * i + 1] = a * vx + b * vy + c * vz; }
  }

  guardar(I) { I.id = this.sig++; I.v = 0; this.islas.set(I.id, I); for (const f of I.caras) this.islaDe[f] = I.id; return I; }

  aplanarIniciales() {
    const { M } = this, marca = new Int32Array(M.nCaras).fill(-1); let m = 0;
    const pila = this.iniciales.map((c) => [c, 0.14]);
    while (pila.length) {
      const [caras, lim] = pila.pop(); m++;
      for (const f of caras) marca[f] = m;
      const dentro = (e) => M.tipo[e] === 2 && marca[M.caraDeEsq[M.h1[e]]] === m && marca[M.caraDeEsq[M.h2[e]]] === m;
      const I = this.crear(caras, dentro);
      this.proyectar(I); preparar(I); arap(I, caras.length > 20000 ? 6 : 12, 30); I.nota = evaluar(I);
      if (caras.length > 1 && !this.vale(I.nota)) {
        let partes = this.agrupar(caras, lim / 2.5);
        if (partes.length < 2) partes = lim > 1e-5 ? [caras] : caras.map((f) => [f]);
        for (const p of partes) pila.push([p, lim / 2.5]);
        continue;
      }
      for (const c of I.esq) if (dentro(M.aristaDeEsq[c])) this.cosida[M.aristaDeEsq[c]] = 1;
      this.guardar(I);
    }
  }

  vale(n) { return n.giros === 0 && n.media <= this.lim.media && n.pico <= this.lim.pico && !n.solape; }

  // ¿Compensa la forma? Evita tiras que no caben y siluetas que desperdician textura
  formaBuena(U, G, H) {
    for (const I of [U, G, H]) if (!I.caja) I.caja = cajaMinima(I);
    const mano = this.mano, lado = Math.sqrt(this.areaGrupo[this.grupoDe(U)]), largo = Math.max(...U.caja), antes = Math.max(...G.caja, ...H.caja);
    if (largo > (mano ? 1.9 : 1.5) * lado && largo > 1.15 * antes) return false;
    const sobra = (I) => I.caja[0] * I.caja[1] - I.nota.area;
    return U.nota.area < 0.02 * lado * lado || sobra(U) <= sobra(G) + sobra(H) + (mano ? 0.6 : 0.22) * U.nota.area;
  }
  // Altura del modelo medida sobre la isla: hacia dónde queda "arriba" en la textura
  subida(I, eje = "arriba", cada = null) {
    const { T, uv, xyz } = I, p = this.piezas[this.M.piezaDeCara[I.caras[0]]], u = p.arriba || [0, 1, 0], f = p.frente || [0, 0, 1];
    const e = eje === "arriba" ? u : eje === "frente" ? f : [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]];
    const h = (v) => xyz[3 * v] * e[0] + xyz[3 * v + 1] * e[1] + xyz[3 * v + 2] * e[2];
    let sx = 0, sy = 0, suma = 0, area = 0;
    for (let t = 0; t < T.length; t += 3) {
      const a = T[t], b = T[t + 1], c = T[t + 2], x1 = uv[2 * b] - uv[2 * a], y1 = uv[2 * b + 1] - uv[2 * a + 1], x2 = uv[2 * c] - uv[2 * a], y2 = uv[2 * c + 1] - uv[2 * a + 1], d = x1 * y2 - x2 * y1, A = I.s.area[t / 3];
      if (!(d > 1e-12 * I.nota.area) || !(A > 0)) continue;
      const h1 = h(b) - h(a), h2 = h(c) - h(a), gx = (h1 * y2 - h2 * y1) / d, gy = (h2 * x1 - h1 * x2) / d;
      sx += gx * A; sy += gy * A; suma += Math.hypot(gx, gy) * A; area += A; if (cada) cada(gx, gy, A);
    }
    return { x: sx, y: sy, suma, area, fuerza: area ? Math.hypot(sx, sy) / area : 0 };
  }
  coherente(I) { const s = this.subida(I); return s.suma < 0.15 * s.area || Math.hypot(s.x, s.y) >= 0.8 * s.suma; }
  rumbo(I) { // giro que deja la isla del derecho; en suelos y tapas, "arriba" es alejarse del frente
    let s = this.subida(I); if (s.fuerza > 0.25) return Math.atan2(s.y, s.x);
    const f = this.subida(I, "frente"); let n = 0; const a = this.piezas[this.M.piezaDeCara[I.caras[0]]].arriba || [0, 1, 0], { N, A } = this.M;
    for (const c of I.caras) n += A[c] * (N[3 * c] * a[0] + N[3 * c + 1] * a[1] + N[3 * c + 2] * a[2]);
    // piezas tumbadas (cañones, mangos): se quedan en horizontal, con su derecha a la derecha
    const g = this.subida(I, "derecha"); if (f.fuerza < 0.5 && g.fuerza > 0.5) return Math.atan2(g.y, g.x) + Math.PI / 2;
    if (f.fuerza > 0.1) s = n >= 0 ? { x: -f.x, y: -f.y } : f; else if (s.fuerza < 0.02) return null;
    return Math.atan2(s.y, s.x);
  }
  alineado(I) { let v = 0, b = 0; this.subida(I, "arriba", (x, y, A) => { const l = Math.hypot(x, y); if (l < 0.5) return; v += A; if (y > 0.9 * l) b += A; }); return [v, b]; }
  costura() { const { M } = this; let l = 0; for (let e = 0; e < M.nA; e++) if (M.tipo[e] && !this.cosida[e]) l += M.largo[e]; return l; }
  // 0 = buen sitio para esconder un corte · 1 = muy a la vista
  vista(e, conDireccion = true) {
    const { M } = this, { N, P } = M, p = this.piezas[M.piezaDeCara[M.caraDeEsq[M.h1[e]]]], u = p.arriba || [0, 1, 0], f = p.frente || [0, 0, 1];
    const a = 3 * M.caraDeEsq[M.h1[e]], b = 3 * M.caraDeEsq[M.h2[e]]; let v = 0, y = 0;
    for (let k = 0; k < 3; k++) { const n = (N[a + k] + N[b + k]) / 2; v += n * f[k]; y += n * u[k]; }
    const c = M.h1[e], g = M.caraDeEsq[c], d = c + 1 < M.ini[g + 1] ? c + 1 : M.ini[g], i = 3 * M.V[c], j = 3 * M.V[d];
    const vertical = Math.abs((P[i] - P[j]) * u[0] + (P[i + 1] - P[j + 1]) * u[1] + (P[i + 2] - P[j + 2]) * u[2]) / (M.largo[e] || 1);
    return 0.25 * (v + 1) + 0.1 * y + (conDireccion ? 0.35 * vertical : 0);
  }

  grupoDe(I) { return this.piezas[this.M.piezaDeCara[I.caras[0]]].grupo || 0; }

  vecinos(I) { // aristas suaves compartidas con cada isla vecina
    const { M } = this, r = new Map();
    I.per = 0;
    for (const c of I.bordeEsq) {
      const e = M.aristaDeEsq[c]; I.per += M.largo[e];
      if (M.tipo[e] === 0) continue;
      const d = M.h1[e] === c ? M.h2[e] : M.h1[e], j = this.islaDe[M.caraDeEsq[d]];
      if (j === I.id) continue;
      if (!r.has(j)) r.set(j, { suave: 0, dura: 0, ar: [] });
      const x = r.get(j);
      if (M.tipo[e] === 2 || this.mano) { if (M.tipo[e] === 1) x.dura += M.largo[e]; x.suave += M.largo[e]; x.ar.push(e); } else x.dura += M.largo[e];
    }
    return r;
  }

  tramos(ar) { // separa las aristas compartidas en tramos continuos, el más largo primero
    const { M } = this, porV = new Map(), fuera = new Set(ar), res = [];
    const ext = (e) => { const c = M.h1[e], f = M.caraDeEsq[c]; return [M.V[c], M.V[c + 1 < M.ini[f + 1] ? c + 1 : M.ini[f]]]; };
    for (const e of ar) for (const v of ext(e)) { if (!porV.has(v)) porV.set(v, []); porV.get(v).push(e); }
    for (const e0 of ar) { if (!fuera.has(e0)) continue; fuera.delete(e0); const p = [e0], t = []; let l = 0;
      while (p.length) { const e = p.pop(); t.push(e); l += M.largo[e]; for (const v of ext(e)) for (const x of porV.get(v)) if (fuera.has(x)) { fuera.delete(x); p.push(x); } }
      res.push({ t, l }); }
    return res.sort((a, b) => b.l - a.l).map((x) => x.t);
  }

  unir(ms, avance) {
    const t0 = Date.now(), cola = new Cola(), { M } = this;
    this.areaGrupo = {}; for (const I of this.lista()) { const g = this.grupoDe(I); this.areaGrupo[g] = (this.areaGrupo[g] || 0) + I.nota.area; }
    const proponer = (I) => {
      for (const [j, x] of this.vecinos(I)) {
        const J = this.islas.get(j); if (I.fija || J.fija) continue; if (!J.per) this.vecinos(J);
        if (!x.ar.length || (!this.mano && x.dura > 0.25 * x.suave)) continue;
        const chico = Math.min(I.caras.length, J.caras.length), r = x.suave / Math.min(I.per, J.per);
        let extra = 0; // al pintar: primero lo suave y lo visible, así los cortes acaban detrás o debajo
        if (this.mano) { let v = 0; for (const e of x.ar) v += this.vista(e) * M.largo[e]; extra = (0.4 * x.dura - 0.6 * v) / (x.suave || 1); }
        cola.mete(extra - r + 0.03 * Math.log2(1 + chico), [I.id, j, I.v, J.v]);
      }
    };
    for (const I of this.lista()) proponer(I);
    let pasos = 0;
    while (cola.n && Date.now() - t0 < ms) {
      const [a, b] = cola.saca(), I = this.islas.get(a), J = this.islas.get(b);
      if (!I || !J) continue;
      const clave = a < b ? a + "_" + b : b + "_" + a;
      if ((this.hechas ||= new Set()).has(clave)) continue; this.hechas.add(clave);
      if (++pasos % 8 === 0) avance(Math.min(1, Math.max((Date.now() - t0) / ms, pasos / (pasos + cola.n))));
      const x = this.vecinos(I).get(b); if (!x) continue;
      const [G, H] = I.caras.length >= J.caras.length ? [I, J] : [J, I];
      const tr = this.tramos(x.ar);
      let U = this.probar(G, H, x.ar);
      if (!U && tr.length > 1) U = this.probar(G, H, tr[0]);
      if (!U) continue;
      this.islas.delete(a); this.islas.delete(b);
      proponer(this.guardar(U));
    }
    this.agotado = cola.n > 0;
  }

  probar(G, H, ar) {
    const { M, cosida } = this;
    for (const e of ar) cosida[e] = 1;
    const U = this.crear(G.caras.concat(H.caras), (e) => cosida[e] === 1);
    let ok = U.B.length > 0;
    if (ok) {
      // coloca H junto a G con un giro rígido que alinea el tramo común
      const uvDe = (I, c, i) => { const v = I.loc[I.pos.get(c)]; return I.uv[2 * v + i]; };
      const sig = (c) => { const f = M.caraDeEsq[c]; return c + 1 < M.ini[f + 1] ? c + 1 : M.ini[f]; };
      const pg = [], ph = [];
      for (const e of ar) { let g = M.h1[e], h = M.h2[e]; if (!G.pos.has(g)) [g, h] = [h, g];
        pg.push(uvDe(G, g, 0), uvDe(G, g, 1), uvDe(G, sig(g), 0), uvDe(G, sig(g), 1)); ph.push(uvDe(H, sig(h), 0), uvDe(H, sig(h), 1), uvDe(H, h, 0), uvDe(H, h, 1)); }
      let gx = 0, gy = 0, hx = 0, hy = 0; const k = pg.length / 2;
      for (let i = 0; i < k; i++) { gx += pg[2 * i]; gy += pg[2 * i + 1]; hx += ph[2 * i]; hy += ph[2 * i + 1]; }
      gx /= k; gy /= k; hx /= k; hy /= k; let co = 0, se = 0;
      for (let i = 0; i < k; i++) { const a = ph[2 * i] - hx, b = ph[2 * i + 1] - hy, c = pg[2 * i] - gx, d = pg[2 * i + 1] - gy; co += a * c + b * d; se += a * d - b * c; }
      const l = Math.hypot(co, se) || 1; co /= l; se /= l; if (!co && !se) co = 1;
      for (let i = 0; i < U.esq.length; i++) { const c = U.esq[i], v = U.loc[i];
        if (H.pos.has(c)) { const a = uvDe(H, c, 0) - hx, b = uvDe(H, c, 1) - hy; U.uv[2 * v] = co * a - se * b + gx; U.uv[2 * v + 1] = se * a + co * b + gy; } }
      for (let i = 0; i < U.esq.length; i++) { const c = U.esq[i], v = U.loc[i];
        if (G.pos.has(c)) { U.uv[2 * v] = uvDe(G, c, 0); U.uv[2 * v + 1] = uvDe(G, c, 1); } }
      preparar(U);
      const grande = U.caras.length > 15000;
      arap(U, grande ? 4 : 10, grande ? 20 : 30);
      U.nota = evaluar(U);
      if (!this.vale(U.nota) && !grande && U.nota.media < this.lim.media * 1.25) { arap(U, 30, 40); U.nota = evaluar(U); }
      if (this.mano && !this.vale(U.nota) && !grande) this.cuadricular(U);
      ok = this.vale(U.nota) && this.formaBuena(U, G, H);
      // cruzar una arista dura solo compensa si nada queda boca abajo; en superficies suaves manda la continuidad
      if (ok && this.mano && ar.some((e) => M.tipo[e] === 1) && !this.coherente(U) && this.coherente(G) && this.coherente(H)) ok = false;
    }
    if (ok) return U;
    for (const e of ar) cosida[e] = 0;
    return null;
  }

  // Si la isla es una rejilla de quads (tubo, correa, cuerno...), la endereza: el trazo va recto a lo largo de la forma
  cuadricular(I, media = 1.2, pico = 1.9) {
    const { M } = this; if (I.caras.length < 3) return false;
    for (const f of I.caras) if (M.ini[f + 1] - M.ini[f] !== 4) return false;
    const L = (c) => I.loc[I.pos.get(c)], porAr = new Map(), k = (a, b) => (a < b ? a * I.n + b : b * I.n + a);
    for (const f of I.caras) for (let i = 0; i < 4; i++) { const h = k(L(M.ini[f] + i), L(M.ini[f] + (i + 1) % 4)); if (!porAr.has(h)) porAr.set(h, []); porAr.get(h).push(f); }
    const X = new Int32Array(I.n), Y = new Int32Array(I.n), puesto = new Uint8Array(I.n), hecha = new Set([I.caras[0]]), pila = [I.caras[0]];
    [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([x, y], i) => { const v = L(M.ini[I.caras[0]] + i); X[v] = x; Y[v] = y; puesto[v] = 1; });
    while (pila.length) { const f = pila.pop();
      for (let i = 0; i < 4; i++) { const a = L(M.ini[f] + i), b = L(M.ini[f] + (i + 1) % 4);
        for (const g of porAr.get(k(a, b))) { if (hecha.has(g)) continue; hecha.add(g); pila.push(g);
          let j = 0; while (j < 4 && L(M.ini[g] + j) !== b) j++;
          if (j > 3 || L(M.ini[g] + (j + 1) % 4) !== a) return false;
          const dx = X[b] - X[a], dy = Y[b] - Y[a], c = L(M.ini[g] + (j + 2) % 4), d = L(M.ini[g] + (j + 3) % 4); // la cara vecina queda a la derecha de a→b
          for (const [v, x, y] of [[c, X[a] + dy, Y[a] - dx], [d, X[b] + dy, Y[b] - dx]]) { if (puesto[v]) { if (X[v] !== x || Y[v] !== y) return false; } else { X[v] = x; Y[v] = y; puesto[v] = 1; } } } } }
    if (hecha.size !== I.caras.length) return false;
    const vistos = new Set(); for (let v = 0; v < I.n; v++) { const h = X[v] * 1e6 + Y[v]; if (vistos.has(h)) return false; vistos.add(h); }
    const col = new Map(), fil = new Map(), mete = (m, i, l) => { const x = m.get(i) || [0, 0]; x[0] += l; x[1]++; m.set(i, x); };
    for (const f of I.caras) for (let i = 0; i < 4; i++) { const a = L(M.ini[f] + i), b = L(M.ini[f] + (i + 1) % 4), l = Math.hypot(I.xyz[3 * a] - I.xyz[3 * b], I.xyz[3 * a + 1] - I.xyz[3 * b + 1], I.xyz[3 * a + 2] - I.xyz[3 * b + 2]);
      if (Y[a] === Y[b]) mete(col, Math.min(X[a], X[b]), l); else mete(fil, Math.min(Y[a], Y[b]), l); }
    const eje = (m) => { const o = new Map(); let s = 0; for (const i of [...m.keys()].sort((a, b) => a - b)) { o.set(i, s); s += m.get(i)[0] / m.get(i)[1]; o.set(i + 1, s); } return o; };
    const cx = eje(col), cy = eje(fil), uv = I.uv, nota = I.nota, op = [];
    const prueba = (fx, fy) => { I.uv = new Float64Array(2 * I.n); for (let v = 0; v < I.n; v++) { I.uv[2 * v] = fx(v); I.uv[2 * v + 1] = fy(v); } I.nota = evaluar(I); if (!I.nota.giros && !I.nota.solape && I.nota.media <= media && I.nota.pico <= pico) op.push([I.nota.media, I.uv, I.nota]); };
    prueba((v) => cx.get(X[v]), (v) => cy.get(Y[v]));
    // rejilla completa: cada fila con su ancho real y centrada, para formas que se estrechan
    if (I.n === cx.size * cy.size) {
      const centrar = (U, W) => { const m = new Map(); for (let v = 0; v < I.n; v++) { if (!m.has(W[v])) m.set(W[v], []); m.get(W[v]).push(v); } const p = new Float64Array(I.n);
        for (const q of m.values()) { q.sort((a, b) => U[a] - U[b]); let l = 0; for (let i = 1; i < q.length; i++) { const a = 3 * q[i - 1], b = 3 * q[i]; l += Math.hypot(I.xyz[a] - I.xyz[b], I.xyz[a + 1] - I.xyz[b + 1], I.xyz[a + 2] - I.xyz[b + 2]); p[q[i]] = l; } for (const v of q) p[v] -= l / 2; } return p; };
      const px = centrar(X, Y), py = centrar(Y, X);
      prueba((v) => px[v], (v) => cy.get(Y[v])); prueba((v) => cx.get(X[v]), (v) => py[v]);
    }
    if (!op.length) { I.uv = uv; I.nota = nota; return false; }
    // si la rejilla recta casi empata, gana: es la más cómoda de pintar
    op[0][0] -= 0.03; op.sort((a, b) => a[0] - b[0]); I.uv = op[0][1]; I.nota = op[0][2];
    return (I.recta = true);
  }

  pulir() {
    if (this.mano) for (const I of this.lista()) if (!I.recta) this.cuadricular(I);
    for (const I of this.lista()) {
      if (I.recta || I.nota.media < 1.002) continue;
      const uv = I.uv.slice(), nota = I.nota;
      arap(I, I.caras.length > 15000 ? 8 : 30, 40); I.nota = evaluar(I);
      if (!this.vale(I.nota) || I.nota.media > nota.media) { I.uv = uv; I.nota = nota; }
    }
  }
}

/* ---------- ARAP: aplanado que conserva formas y tamaños ---------- */
function preparar(I) {
  const { T, xyz, n } = I, nt = T.length / 3, q = new Float64Array(nt * 3), w = new Float64Array(nt * 3), area = new Float64Array(nt);
  // q = triángulo en su propio plano: (0,0) (q0,0) (q1,q2)
  for (let t = 0; t < nt; t++) {
    const a = 3 * T[3 * t], b = 3 * T[3 * t + 1], c = 3 * T[3 * t + 2];
    const x1 = xyz[b] - xyz[a], y1 = xyz[b + 1] - xyz[a + 1], z1 = xyz[b + 2] - xyz[a + 2], x2 = xyz[c] - xyz[a], y2 = xyz[c + 1] - xyz[a + 1], z2 = xyz[c + 2] - xyz[a + 2];
    const l = Math.hypot(x1, y1, z1), cx = y1 * z2 - z1 * y2, cy = z1 * x2 - x1 * z2, cz = x1 * y2 - y1 * x2, d = Math.hypot(cx, cy, cz);
    area[t] = d / 2; const px = l ? (x1 * x2 + y1 * y2 + z1 * z2) / l : 0, py = l ? d / l : 0;
    q[3 * t] = l; q[3 * t + 1] = px; q[3 * t + 2] = py;
    // cotangentes opuestas a las aristas 12, 20, 01 (acotadas para que sea estable)
    const L = Math.max(l * l, px * px + py * py, (px - l) ** 2 + py * py);
    if (d > L * 1e-7) {
      const lim = (v) => Math.min(20, Math.max(0.02, v));
      w[3 * t] = lim((l * px) / d); w[3 * t + 1] = lim((l * (l - px)) / d); w[3 * t + 2] = lim((px * (px - l) + py * py) / d);
    } else w[3 * t] = w[3 * t + 1] = w[3 * t + 2] = 0.02;
  }
  // laplaciano disperso
  const cab = new Int32Array(n).fill(-1), sg = new Int32Array(nt * 6), ds = new Int32Array(nt * 6), ps = new Float64Array(nt * 6), D = new Float64Array(n); let m = 0;
  const suma = (i, j, v) => { D[i] += v; for (let k = cab[i]; k >= 0; k = sg[k]) if (ds[k] === j) { ps[k] += v; return; } ds[m] = j; ps[m] = v; sg[m] = cab[i]; cab[i] = m++; };
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) { const i = T[3 * t + (k + 1) % 3], j = T[3 * t + (k + 2) % 3], v = w[3 * t + k]; if (i !== j) { suma(i, j, v); suma(j, i, v); } }
  const fil = new Int32Array(n + 1), col = new Int32Array(m), val = new Float64Array(m); let p = 0;
  for (let i = 0; i < n; i++) { fil[i] = p; for (let k = cab[i]; k >= 0; k = sg[k]) { col[p] = ds[k]; val[p++] = ps[k]; } } fil[n] = p;
  I.s = { q, w, area, fil, col, val, D };
}

function arap(I, vueltas, cg) {
  const { T, uv, n } = I, { q, w, fil, col, val, D } = I.s, nt = T.length / 3;
  const b = new Float64Array(2 * n), r = new Float64Array(2 * n), z = new Float64Array(2 * n), p = new Float64Array(2 * n), Ap = new Float64Array(2 * n);
  const mult = (x, y) => { for (let i = 0; i < n; i++) { let u = D[i] * x[2 * i], v = D[i] * x[2 * i + 1]; for (let k = fil[i]; k < fil[i + 1]; k++) { const j = 2 * col[k], c = val[k]; u -= c * x[j]; v -= c * x[j + 1]; } y[2 * i] = u; y[2 * i + 1] = v; } };
  const X = [0, 0, 0], Y = [0, 0, 0];
  for (let it = 0; it < vueltas; it++) {
    b.fill(0);
    for (let t = 0; t < nt; t++) {
      X[1] = q[3 * t]; X[2] = q[3 * t + 1]; Y[2] = q[3 * t + 2];
      let c = 0, s = 0;
      for (let k = 0; k < 3; k++) { const i = (k + 1) % 3, j = (k + 2) % 3, a = 2 * T[3 * t + i], d = 2 * T[3 * t + j], g = w[3 * t + k], ex = X[i] - X[j], ey = Y[i] - Y[j], fx = uv[a] - uv[d], fy = uv[a + 1] - uv[d + 1]; c += g * (ex * fx + ey * fy); s += g * (ex * fy - ey * fx); }
      const l = Math.hypot(c, s); if (l > 0) { c /= l; s /= l; } else { c = 1; s = 0; }
      for (let k = 0; k < 3; k++) { const i = (k + 1) % 3, j = (k + 2) % 3, a = 2 * T[3 * t + i], d = 2 * T[3 * t + j]; if (a === d) continue; const g = w[3 * t + k], ex = X[i] - X[j], ey = Y[i] - Y[j], gx = g * (c * ex - s * ey), gy = g * (s * ex + c * ey); b[a] += gx; b[a + 1] += gy; b[d] -= gx; b[d + 1] -= gy; }
    }
    // gradiente conjugado, partiendo de la solución anterior
    mult(uv, Ap); let rz = 0, bb = 0;
    for (let i = 0; i < 2 * n; i++) { r[i] = b[i] - Ap[i]; z[i] = D[i >> 1] ? r[i] / D[i >> 1] : 0; p[i] = z[i]; rz += r[i] * z[i]; bb += D[i >> 1] ? b[i] * b[i] / D[i >> 1] : 0; }
    if (rz <= bb * 1e-14) break;
    for (let k = 0; k < cg && rz > bb * 1e-12; k++) {
      mult(p, Ap); let pa = 0; for (let i = 0; i < 2 * n; i++) pa += p[i] * Ap[i]; if (!(pa > 0)) break;
      const al = rz / pa; let nz = 0;
      for (let i = 0; i < 2 * n; i++) { uv[i] += al * p[i]; r[i] -= al * Ap[i]; z[i] = D[i >> 1] ? r[i] / D[i >> 1] : 0; nz += r[i] * z[i]; }
      const be = nz / rz; rz = nz; for (let i = 0; i < 2 * n; i++) p[i] = z[i] + be * p[i];
    }
  }
}

function evaluar(I) {
  const { T, uv } = I, { q, area } = I.s, nt = area.length; let at = 0, sm = 0, giros = 0; const e = [];
  let mayor = 0; for (let t = 0; t < nt; t++) { at += area[t]; if (area[t] > mayor) mayor = area[t]; }
  for (let t = 0; t < nt; t++) {
    const l = q[3 * t], px = q[3 * t + 1], py = q[3 * t + 2];
    if (!(area[t] > mayor * 1e-9) || !(py > l * 1e-5)) continue;
    const a = 2 * T[3 * t], b = 2 * T[3 * t + 1], c = 2 * T[3 * t + 2];
    const j11 = (uv[b] - uv[a]) / l, j21 = (uv[b + 1] - uv[a + 1]) / l, j12 = (uv[c] - uv[a] - j11 * px) / py, j22 = (uv[c + 1] - uv[a + 1] - j21 * px) / py;
    const det = j11 * j22 - j12 * j21; if (!(det > 1e-4)) { giros++; continue; }
    const f = j11 * j11 + j12 * j12 + j21 * j21 + j22 * j22, s1 = Math.sqrt((f + Math.sqrt(Math.max(0, f * f - 4 * det * det))) / 2), s2 = det / s1, m = Math.max(s1, 1 / s2);
    sm += m * area[t]; e.push([m, area[t]]);
  }
  const nota = { area: at, giros, media: at ? sm / at : 1, pico: 1, solape: false };
  if (giros) return nota;
  e.sort((x, y) => y[0] - x[0]); let ac = 0; for (const [m, a] of e) { ac += a; if (ac > at * 0.02) { nota.pico = m; break; } }
  if (nota.media < 1.5) nota.solape = seCruza(I);
  return nota;
}

function seCruza(I) { // ¿el contorno se corta a sí mismo?
  const { B, uv } = I, n = B.length / 2; if (n < 4) return false;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, lt = 0;
  for (let i = 0; i < n; i++) { const a = 2 * B[2 * i], b = 2 * B[2 * i + 1]; x0 = Math.min(x0, uv[a]); x1 = Math.max(x1, uv[a]); y0 = Math.min(y0, uv[a + 1]); y1 = Math.max(y1, uv[a + 1]); lt += Math.hypot(uv[a] - uv[b], uv[a + 1] - uv[b + 1]); }
  const lado = Math.max(x1 - x0, y1 - y0) || 1, cel = Math.max(lt / n * 1.5, lado / 400), eps = lado * lado * 1e-10, W = Math.ceil((x1 - x0) / cel) + 2, H = new Map();
  const cruz = (a, b, c) => (uv[b] - uv[a]) * (uv[c + 1] - uv[a + 1]) - (uv[b + 1] - uv[a + 1]) * (uv[c] - uv[a]);
  for (let i = 0; i < n; i++) {
    const a = 2 * B[2 * i], b = 2 * B[2 * i + 1];
    const i0 = Math.floor((Math.min(uv[a], uv[b]) - x0) / cel), i1 = Math.floor((Math.max(uv[a], uv[b]) - x0) / cel), j0 = Math.floor((Math.min(uv[a + 1], uv[b + 1]) - y0) / cel), j1 = Math.floor((Math.max(uv[a + 1], uv[b + 1]) - y0) / cel);
    for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) {
      const h = j * W + k; let L = H.get(h); if (!L) H.set(h, (L = []));
      for (const m of L) { const c = 2 * B[2 * m], d = 2 * B[2 * m + 1]; if (c === a || c === b || d === a || d === b) continue;
        const s = cruz(a, b, c), t = cruz(a, b, d), u = cruz(c, d, a), v = cruz(c, d, b);
        if (((s > eps && t < -eps) || (s < -eps && t > eps)) && ((u > eps && v < -eps) || (u < -eps && v > eps))) return true; }
      L.push(i);
    }
  }
  return false;
}

function cajaMinima(I) { // rectángulo más ajustado, probando giros de 5 en 5 grados
  const { B, uv } = I; let r = null;
  for (let g = 0; g < 90; g += 5) { const c = Math.cos(g * Math.PI / 180), s = Math.sin(g * Math.PI / 180); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < B.length; i += 2) { const u = uv[2 * B[i]], v = uv[2 * B[i] + 1], x = u * c - v * s, y = u * s + v * c; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (!r || (x1 - x0) * (y1 - y0) < r[0] * r[1]) r = [x1 - x0, y1 - y0]; }
  return r;
}

/* ---------- 5 · colocación ---------- */
function enderezar(I, rumbo = null) { // alinea el contorno con los ejes: líneas rectas = texturas más limpias
  const { B, uv, n } = I, h = new Float64Array(90), ang = [], C = 180 / Math.PI;
  for (let i = 0; i < B.length / 2; i++) { const a = 2 * B[2 * i], b = 2 * B[2 * i + 1], x = uv[b] - uv[a], y = uv[b + 1] - uv[a + 1], l = Math.hypot(x, y); if (!l) continue;
    const g = ((Math.atan2(y, x) * C) % 90 + 90) % 90; ang.push([g, l]); h[Math.floor(g) % 90] += l; }
  let m = 0, mv = -1; for (let i = 0; i < 90; i++) { const v = h[(i + 89) % 90] + 1.5 * h[i] + h[(i + 1) % 90]; if (v > mv) { mv = v; m = i + 0.5; } }
  let s = 0, p = 0; for (const [g, l] of ang) { const d = ((g - m + 135) % 90) - 45; if (Math.abs(d) < 2) { s += d * l; p += l; } }
  let t = I.recta ? 0 : -(m + (p ? s / p : 0)) / C;
  if (rumbo !== null) { // del derecho; si hay líneas rectas casi alineadas, se ajusta a ellas
    const giro = Math.PI / 2 - rumbo, q = t + Math.round((giro - t) / (Math.PI / 2)) * Math.PI / 2;
    const recto = ang.reduce((a, [, l]) => a + l, 0); t = Math.abs(giro - q) < (I.recta || p > 0.35 * recto ? 0.79 : 0.09) ? q : giro;
  }
  const co = Math.cos(t), se = Math.sin(t);
  const e = (() => { let a = 0; const T = I.T; for (let k = 0; k < T.length; k += 3) { const x = 2 * T[k], y = 2 * T[k + 1], z = 2 * T[k + 2]; a += (uv[y] - uv[x]) * (uv[z + 1] - uv[x + 1]) - (uv[y + 1] - uv[x + 1]) * (uv[z] - uv[x]); } a /= 2; return a > 0 && I.nota.area > 0 ? Math.sqrt(I.nota.area / a) : 1; })();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) { const x = (uv[2 * i] * co - uv[2 * i + 1] * se) * e, y = (uv[2 * i] * se + uv[2 * i + 1] * co) * e; uv[2 * i] = x; uv[2 * i + 1] = y; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  for (let i = 0; i < n; i++) { uv[2 * i] -= x0; uv[2 * i + 1] -= y0; }
  I.an = x1 - x0; I.al = y1 - y0;
}

function mascara(I, k, p) { // silueta de la isla en celdas, engordada p celdas
  const w = Math.max(1, Math.floor(I.an * k) + 1), h = Math.max(1, Math.floor(I.al * k) + 1), W = w + 2 * p, H = h + 2 * p, m = new Uint8Array(W * H), { T, uv } = I;
  for (let t = 0; t < T.length; t += 3) {
    const x = [uv[2 * T[t]] * k, uv[2 * T[t + 1]] * k, uv[2 * T[t + 2]] * k], y = [uv[2 * T[t] + 1] * k, uv[2 * T[t + 1] + 1] * k, uv[2 * T[t + 2] + 1] * k];
    const j0 = Math.floor(Math.min(y[0], y[1], y[2])), j1 = Math.min(h - 1, Math.floor(Math.max(y[0], y[1], y[2])));
    for (let j = j0; j <= j1; j++) {
      let a = Infinity, b = -Infinity;
      for (let q = 0; q < 3; q++) { const r = (q + 1) % 3; if (y[q] >= j && y[q] <= j + 1) { a = Math.min(a, x[q]); b = Math.max(b, x[q]); }
        for (const l of [j, j + 1]) if ((y[q] < l && y[r] > l) || (y[q] > l && y[r] < l)) { const v = x[q] + (x[r] - x[q]) * (l - y[q]) / (y[r] - y[q]); a = Math.min(a, v); b = Math.max(b, v); } }
      if (a <= b) m.fill(1, (j + p) * W + p + Math.floor(a), (j + p) * W + p + Math.min(w - 1, Math.floor(b)) + 1);
    }
  }
  const fino = { W, H, m: m.slice() };
  if (p) { // dilatación separable
    const g = new Uint8Array(W * H);
    for (let j = 0; j < H; j++) { let u = -1e9; for (let i = 0; i < W; i++) { if (m[j * W + i]) u = i; if (i - u <= p) g[j * W + i] = 1; } u = 1e9; for (let i = W - 1; i >= 0; i--) { if (m[j * W + i]) u = i; if (u - i <= p) g[j * W + i] = 1; } }
    for (let i = 0; i < W; i++) { let u = -1e9; for (let j = 0; j < H; j++) { if (g[j * W + i]) u = j; m[j * W + i] = j - u <= p ? 1 : 0; } u = 1e9; for (let j = H - 1; j >= 0; j--) { if (g[j * W + i]) u = j; if (u - j <= p) m[j * W + i] = 1; } }
  }
  return { gordo: { W, H, m }, fino };
}
const girar = ({ W, H, m }) => { const r = new Uint8Array(W * H); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (m[j * W + i]) r[i * H + (H - 1 - j)] = 1; return { W: H, H: W, m: r }; };
const filas = ({ W, H, m }) => { const r = []; for (let j = 0; j < H; j++) { for (let i = 0; i < W; i++) if (m[j * W + i]) { const a = i; while (i < W && m[j * W + i]) i++; r.push(j, a, i - a); } } return Int32Array.from(r); };

function empaquetar(islas, textura, margen, giros = 4) {
  const G = islas.length > 1500 ? Math.min(textura, 2048) : Math.min(textura, 1024), p = Math.max(1, Math.ceil(margen * G / textura));
  const orden = [...islas].sort((a, b) => Math.max(b.an, b.al) - Math.max(a.an, a.al) || b.nota.area - a.nota.area);
  const area = islas.reduce((s, I) => s + I.nota.area, 0) || 1, tope = Math.max(...islas.map((I) => Math.max(I.an, I.al))) || 1;
  let k = Math.min(G * Math.sqrt(0.92 / area), (G - 2 * p - 1) / tope), bien = null, mal = null;
  for (let v = 0; v < 60; v++) { // baja hasta que cabe y luego afina
    const r = intentar(orden, k, G, p, giros);
    if (r) { bien = { r, k }; if (!mal || mal / k < 1.012) break; k = Math.sqrt(k * mal); } else { mal = k; if (bien && k / bien.k < 1.012) break; k = bien ? Math.sqrt(k * bien.k) : k * 0.95; }
  }
  if (!bien) throw new Error("Hay demasiadas piezas para una sola textura. Prueba con «Un atlas por objeto» o con una textura mayor.");
  let uso = 0;
  for (const { I, x, y, g, w, h } of bien.r) {
    uso += I.nota.area * bien.k * bien.k;
    for (let i = 0; i < I.n; i++) {
      let a = I.uv[2 * i] * bien.k + p, b = I.uv[2 * i + 1] * bien.k + p, W = w, H = h;
      for (let t = 0; t < g; t++) { [a, b] = [H - b, a]; [W, H] = [H, W]; }
      I.uv[2 * i] = (x + a) / G; I.uv[2 * i + 1] = (y + b) / G;
    }
  }
  return { ocupacion: uso / (G * G), escala: bien.k / G };
}

function intentar(orden, k, G, p, giros) {
  const libre = new Uint16Array(G * G); // casillas libres seguidas hacia la derecha
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) libre[j * G + i] = G - i;
  const res = [], suelo = new Map();
  // medio margen con el borde de la textura: la máscara gorda puede salirse la mitad
  for (const I of orden) {
    const { gordo, fino } = mascara(I, k, p); let g = gordo, f = fino, mejor = null;
    for (let r = 0; r < giros; r++) {
      if (r) { g = girar(g); f = girar(f); }
      const F = filas(g), W = g.W, H = g.H;
      if (W > G || H > G) continue;
      const cl = W + "x" + H + (F.length === 3 * H ? "r" : "i" + I.id), y0 = F.length === 3 * H && W * H === F.reduce((s, v, i) => s + (i % 3 === 2 ? v : 0), 0) ? suelo.get(cl) || 0 : 0;
      const topeY = Math.min(G - H, mejor ? mejor.y + mejor.H - H : G);
      busca: for (let y = y0; y <= topeY; y++) {
        let x = 0;
        otra: while (x <= G - W) {
          for (let i = 0; i < F.length; i += 3) {
            const fila = (y + F[i]) * G, l = libre[fila + x + F[i + 1]];
            if (l < F[i + 2]) { let q = x + F[i + 1] + l; while (q < G && libre[fila + q] === 0) q++; x = q - F[i + 1]; continue otra; }
          }
          if (!mejor || y + H < mejor.y + mejor.H || (y + H === mejor.y + mejor.H && x < mejor.x)) mejor = { I, x, y, g: r, W, H, w: gordo.W, h: gordo.H, f };
          if (y0 || F.length === 3 * H) suelo.set(cl, y);
          break busca;
        }
      }
    }
    if (!mejor) return null;
    res.push(mejor);
    const { f: { W, H, m }, x, y } = mejor;
    for (let j = 0; j < H; j++) { const fila = (y + j) * G; let u = -1; for (let i = 0; i < W; i++) if (m[j * W + i]) { libre[fila + x + i] = 0; u = i; }
      if (u >= 0) for (let i = x + u; i >= 0; i--) if (libre[fila + i]) libre[fila + i] = i + 1 < G ? libre[fila + i + 1] + 1 : 1; }
    mejor.f = null;
  }
  return res;
}
