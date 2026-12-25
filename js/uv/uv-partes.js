/* ==========================================================================
   OBEMSTAR · ESTILO HAND PAINTED
   --------------------------------------------------------------------------
   Despliega como lo haría un artista:
   1. Busca el plano de simetría: todo lo que hace a un lado lo repite al otro.
   2. Los anillos de quads dibujan las partes (piernas, brazos, dedos, torso).
      Extremidad = una tira con el corte por dentro o detrás. Torso = delante y detrás.
   3. El resto (cara, manos, hombros, pies) se reparte en parches limitados por loops.
   4. Une parches vecinos solo si la textura sigue viéndose sin estirar.
   ========================================================================== */
export const hacerPintor = (Base, { preparar, arap, evaluar, Cola }) => class Pintor extends Base {
  constructor(M, lim, piezas) { super({ ...M, tipo: M.tipo.slice() }, lim, piezas); this.mano = true; }

  segmentar(ms, avisar) {
    this.simetria();
    this.total = {}; for (let f = 0; f < this.M.nCaras; f++) { const g = this.grupoCara(f); this.total[g] = (this.total[g] || 0) + this.M.A[f]; }
    this.areaGrupo = this.total;
    avisar(0.1); this.partes();
    avisar(0.25); this.parches();
    this.unirSim(ms * 0.8, (f) => avisar(0.4 + 0.45 * f));
    const lim = this.lim; this.lim = { media: 1.16, pico: 2.2 }; this.hechas = new Set(); // restos diminutos: mejor pegados que sueltos
    this.unirSim(ms * 0.2, () => {}, 0.004); this.lim = lim;
    for (const I of this.lista()) if (!I.recta && !I.espejoDe) { const uv = I.uv.slice(), n = I.nota; arap(I, I.caras.length > 15000 ? 8 : 40, 50); I.nota = evaluar(I); if (I.nota.giros || I.nota.solape || I.nota.media > n.media) { I.uv = uv; I.nota = n; } if (I.auto) this.igualar(I); }
    for (const I of this.lista()) if (I.par != null && this.islas.has(I.par) && I.id < I.par) this.calcar(I, this.islas.get(I.par));
  }

  /* ---------- utilidades de malla ---------- */
  grupoCara(f) { return this.piezas[this.M.piezaDeCara[f]].grupo || 0; }
  quad(f) { return this.M.ini[f + 1] - this.M.ini[f] === 4; }
  sg(c) { const { M } = this, f = M.caraDeEsq[c]; return c + 1 < M.ini[f + 1] ? c + 1 : M.ini[f]; }
  opu(c) { const { M } = this, e = M.aristaDeEsq[c]; return M.h1[e] === c ? M.h2[e] : M.h1[e]; }
  esq(c, k) { const { M } = this, a = M.ini[M.caraDeEsq[c]]; return a + ((c - a + k) & 3); }
  lar(c) { return this.M.largo[this.M.aristaDeEsq[c]]; }
  ejes(p) { const u = p.arriba || [0, 1, 0], f = p.frente || [0, 0, 1]; return { u, f, d: [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]] }; }

  /* ---------- 1 · simetría ---------- */
  simetria() {
    const { M } = this, { P, V, ini } = M, nV = P.length / 3;
    this.mf = new Int32Array(M.nCaras).fill(-1); this.mc = new Int32Array(M.nEsq).fill(-1); this.me = new Int32Array(M.nA).fill(-1); this.plano = [];
    const porPieza = new Map(); for (let f = 0; f < M.nCaras; f++) { const p = M.piezaDeCara[f]; if (!porPieza.has(p)) porPieza.set(p, []); porPieza.get(p).push(f); }
    for (const [ip, caras] of porPieza) {
      const vs = new Set(); for (const f of caras) for (let c = ini[f]; c < ini[f + 1]; c++) vs.add(V[c]);
      const { d, f: fr } = this.ejes(this.piezas[ip]), lista = [...vs]; let mejor = null;
      const deV = new Map(); for (const f of caras) for (let c = ini[f]; c < ini[f + 1]; c++) { const v = V[c]; if (!deV.has(v)) deV.set(v, []); deV.get(v).push(f); }
      for (const n of [d, fr]) {
        let a = Infinity, b = -Infinity, dg = 0; const o = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
        for (const v of lista) { const s = P[3 * v] * n[0] + P[3 * v + 1] * n[1] + P[3 * v + 2] * n[2]; a = Math.min(a, s); b = Math.max(b, s); for (let k = 0; k < 3; k++) { o[k] = Math.min(o[k], P[3 * v + k]); o[k + 3] = Math.max(o[k + 3], P[3 * v + k]); } }
        dg = Math.hypot(o[3] - o[0], o[4] - o[1], o[5] - o[2]) || 1; const tol = dg * 6e-4, cel = tol * 4, H = new Map(), K = (x, y, z) => x * 73856093 ^ y * 19349663 ^ z * 83492791;
        for (const v of lista) { const h = K(Math.floor(P[3 * v] / cel), Math.floor(P[3 * v + 1] / cel), Math.floor(P[3 * v + 2] / cel)); if (!H.has(h)) H.set(h, []); H.get(h).push(v); }
        for (const m of [(a + b) / 2, 0]) {
          if (m === 0 && !(a < 0 && b > 0)) continue;
          const mv = new Map(); let ok = 0;
          for (const v of lista) { const s = 2 * (P[3 * v] * n[0] + P[3 * v + 1] * n[1] + P[3 * v + 2] * n[2] - m), x = P[3 * v] - s * n[0], y = P[3 * v + 1] - s * n[1], z = P[3 * v + 2] - s * n[2]; let q = -1, dq = tol;
            const cx = x / cel, cy = y / cel, cz = z / cel;
            for (const i of new Set([Math.floor(cx - 0.26), Math.floor(cx + 0.26)])) for (const j of new Set([Math.floor(cy - 0.26), Math.floor(cy + 0.26)])) for (const k of new Set([Math.floor(cz - 0.26), Math.floor(cz + 0.26)])) for (const w of H.get(K(i, j, k)) || []) { const e = Math.hypot(P[3 * w] - x, P[3 * w + 1] - y, P[3 * w + 2] - z); if (e < dq) { dq = e; q = w; } }
            if (q >= 0) { mv.set(v, q); ok++; } }
          if (ok / lista.length > 0.6 && (!mejor || ok > mejor.ok * 1.05)) mejor = { ok, mv, n, m };
        }
        if (mejor && mejor.ok > 0.9 * lista.length) break;
      }
      if (!mejor) continue;
      this.plano[ip] = mejor;
      const { mv } = mejor;
      for (const f of caras) {
        const a = ini[f], n = ini[f + 1] - a, m = []; for (let c = a; c < a + n; c++) { const w = mv.get(V[c]); if (w === undefined || mv.get(w) !== V[c]) break; m.push(w); }
        if (m.length < n) continue;
        for (const g of deV.get(m[0])) { if (ini[g + 1] - ini[g] !== n) continue; let k = 0; while (k < n && V[ini[g] + k] !== m[0]) k++; let q = 0; while (q < n && V[ini[g] + (k - q + 2 * n) % n] === m[q]) q++; // el espejo recorre al revés
          if (q === n) { this.mf[f] = g; for (let i = 0; i < n; i++) this.mc[a + i] = ini[g] + (k - i + 2 * n) % n; break; } }
      }
    }
    for (let f = 0; f < M.nCaras; f++) if (this.mf[f] >= 0) for (let c = ini[f]; c < ini[f + 1]; c++) this.me[M.aristaDeEsq[c]] = M.aristaDeEsq[this.mc[this.sg(c)]];
  }
  lado(f) { const { M } = this, pl = this.plano[M.piezaDeCara[f]]; if (!pl) return 1; let s = 0; const a = M.ini[f], b = M.ini[f + 1]; for (let c = a; c < b; c++) for (let k = 0; k < 3; k++) s += M.P[3 * M.V[c] + k] * pl.n[k]; return s / (b - a) - pl.m; }

  // Copia una isla al otro lado del plano
  espejo(I) {
    const { M, cosida } = this, caras = I.caras.map((f) => this.mf[f]); if (caras.some((f) => f < 0)) return null;
    for (const c of I.esq) { const e = M.aristaDeEsq[c]; if (cosida[e]) cosida[this.me[e]] = 1; }
    const J = this.crear(caras, (e) => cosida[e] === 1); if (J.n !== I.n) return null;
    this.calcar(I, J); preparar(J); return J;
  }
  calcar(I, J) { for (const c of I.esq) { const v = I.loc[I.pos.get(c)], w = J.loc[J.pos.get(this.mc[c])]; J.uv[2 * w] = -I.uv[2 * v]; J.uv[2 * w + 1] = I.uv[2 * v + 1]; } J.nota = { ...I.nota }; J.recta = I.recta; J.tubo = I.tubo; J.fija = I.fija; }

  // Eje de simetría de una isla que cruza el plano, y ajuste para que las dos mitades sean idénticas
  reflejo(I) {
    let mx = 0, my = 0, n = 0; for (const c of I.esq) { const m = this.mc[c]; if (m < 0 || !I.pos.has(m)) return null; const v = I.loc[I.pos.get(c)]; mx += I.uv[2 * v]; my += I.uv[2 * v + 1]; n++; }
    mx /= n; my /= n; let a = 0, b = 0;
    for (const c of I.esq) { const v = I.loc[I.pos.get(c)], w = I.loc[I.pos.get(this.mc[c])], x = I.uv[2 * v] - mx, y = I.uv[2 * v + 1] - my, X = I.uv[2 * w] - mx, Y = I.uv[2 * w + 1] - my; a += X * x - Y * y; b += X * y + Y * x; }
    return { mx, my, t: Math.atan2(b, a) }; // reflexión respecto a la recta de ángulo t/2
  }
  igualar(I) {
    const r = this.reflejo(I); if (!r) return; const c2 = Math.cos(r.t), s2 = Math.sin(r.t), uv = I.uv.slice(), n = I.nota;
    for (const c of I.esq) { const v = I.loc[I.pos.get(c)], w = I.loc[I.pos.get(this.mc[c])], X = uv[2 * w] - r.mx, Y = uv[2 * w + 1] - r.my; I.uv[2 * v] = (uv[2 * v] + r.mx + c2 * X + s2 * Y) / 2; I.uv[2 * v + 1] = (uv[2 * v + 1] + r.my + s2 * X - c2 * Y) / 2; }
    I.nota = evaluar(I); if (I.nota.giros || I.nota.solape || I.nota.media > n.media + 0.02) { I.uv = uv; I.nota = n; }
  }

  componentes() { // área de cada trozo conectado de la malla
    const { M } = this, c = new Int32Array(M.nCaras).fill(-1), area = []; for (let f0 = 0; f0 < M.nCaras; f0++) { if (c[f0] >= 0) continue; const L = [f0]; c[f0] = area.length; let a = 0; for (let i = 0; i < L.length; i++) { a += M.A[L[i]]; for (let k = M.ini[L[i]]; k < M.ini[L[i] + 1]; k++) { if (!M.tipo[M.aristaDeEsq[k]]) continue; const g = M.caraDeEsq[this.opu(k)]; if (c[g] < 0) { c[g] = area.length; L.push(g); } } } area.push(a); } return (f) => area[c[f]];
  }

  /* ---------- 2 · partes: cadenas de anillos ---------- */
  datos(L) { const { M } = this; let g = 0, h = 0, a = 0; for (const x of L) { g += (this.lar(this.esq(x, 1)) + this.lar(this.esq(x, 3))) / 2; h += this.lar(x) / L.length; a += M.A[M.caraDeEsq[x]]; } return { L, g, h, a }; }
  partes() {
    const { M } = this, { N, A } = M, de = new Int32Array(M.nEsq).fill(-1), an = [];
    for (let c0 = 0; c0 < M.nEsq; c0++) {
      const f0 = M.caraDeEsq[c0]; if (!this.quad(f0) || c0 - M.ini[f0] > 1 || de[c0] >= 0 || de[this.esq(c0, 2)] >= 0) continue;
      const L = [], caras = new Set(); let c = c0, ok = false;
      while (L.length < 512) { const f = M.caraDeEsq[c]; if (!this.quad(f) || caras.has(f)) break; caras.add(f); L.push(c); const s = this.esq(c, 2); if (!M.tipo[M.aristaDeEsq[s]]) break; c = this.opu(s); if (c === c0) { ok = true; break; } }
      if (!ok || L.length < 3) continue; for (const x of L) de[x] = an.length; an.push(this.datos(L));
    }
    const cand = [], visto = new Uint8Array(an.length);
    for (let i = 0; i < an.length; i++) {
      if (visto[i]) continue; visto[i] = 1; const T = [an[i]], us = new Set(an[i].L.map((c) => M.caraDeEsq[c]));
      for (const lado of [1, 3]) for (let x = an[i]; ;) {
        const R = []; for (const c of x.L) { const q = this.esq(c, lado), e = M.aristaDeEsq[q]; if (M.tipo[e] !== 2) break; const d = this.opu(q); if (!this.quad(M.caraDeEsq[d])) break; R.push(this.esq(d, lado === 1 ? 1 : 3)); }
        if (R.length < x.L.length) break; const fs = R.map((c) => M.caraDeEsq[c]); if (fs.some((f) => us.has(f)) || new Set(fs).size < fs.length) break;
        if (R.some((c, k) => this.opu(this.esq(c, 2)) !== R[(k + 1) % R.length])) break; // hay un polo de por medio: ahí termina el tramo
        const y = this.datos(R); if (Math.abs(x.g - y.g) / (x.h + y.h) > 1.9) break;
        const id = de[R[0]] >= 0 ? de[R[0]] : de[this.esq(R[0], 2)]; if (id >= 0) visto[id] = 1; fs.forEach((f) => us.add(f)); lado === 1 ? T.push(y) : T.unshift(y); x = y;
      }
      this.candidata(T, cand);
    }
    const trozo = this.componentes(); const usada = (this.usada = new Uint8Array(M.nCaras));
    for (const { T, a, largo, g } of cand.sort((x, y) => y.nota - x.nota)) {
      const caras = T.flatMap((x) => x.L.map((c) => M.caraDeEsq[c])), tot = this.total[this.grupoCara(caras[0])];
      if (a < 0.0025 * tot || caras.some((f) => usada[f])) continue;
      // dedos y similares se quedan con su mano: las partes pequeñas solo se separan si ya son piezas sueltas
      if (a < 0.02 * tot && [[T[0], 3], [T[T.length - 1], 1]].some(([x, l]) => x.L.some((c) => M.tipo[M.aristaDeEsq[this.esq(c, l)]] === 2))) continue;
      const S = new Set(caras), esp = caras.map((f) => this.mf[f]), sim = esp.every((f) => f >= 0), auto = sim && esp.every((f) => S.has(f)), par = sim && !auto && esp.every((f) => !S.has(f) && !usada[f]);
      for (const I of this.abrir(T, { auto, par, largo, g, tot, bola: a > 0.42 * trozo(caras[0]) })) { I.caras.forEach((f) => (usada[f] = 1)); if (I.auto || !par) continue; const J = this.espejo(I); if (!J) continue; this.guardar(J); J.caras.forEach((f) => (usada[f] = 1)); I.par = J.id; J.par = I.id; }
    }
  }
  candidata(T, cand) {
    const { M } = this, { N, A } = M; let nx = 0, ny = 0, nz = 0, largo = 0, gh = 0, a = 0;
    for (const x of T) { largo += x.h; gh += x.g * x.h; a += x.a; for (const c of x.L) { const f = M.caraDeEsq[c]; nx += N[3 * f] * A[f]; ny += N[3 * f + 1] * A[f]; nz += N[3 * f + 2] * A[f]; } }
    const g = gh / (largo || 1); if (!(g > 0) || Math.hypot(nx, ny, nz) > 0.55 * a) return;
    // un anillo de verdad rodea la forma: su sección es redondeada, no una silueta enorme y plana
    const seccion = T.reduce((s, x) => { let X = 0, Y = 0, Z = 0; const o = 3 * M.V[x.L[0]]; for (let i = 0; i < x.L.length; i++) { const p = 3 * M.V[x.L[i]], q = 3 * M.V[x.L[(i + 1) % x.L.length]], P = M.P, u = [P[p] - P[o], P[p + 1] - P[o + 1], P[p + 2] - P[o + 2]], v = [P[q] - P[o], P[q + 1] - P[o + 1], P[q + 2] - P[o + 2]]; X += u[1] * v[2] - u[2] * v[1]; Y += u[2] * v[0] - u[0] * v[2]; Z += u[0] * v[1] - u[1] * v[0]; } return s + (Math.hypot(X, Y, Z) / 2) * 12.57 / (x.g * x.g || 1); }, 0) / T.length;
    const forma = largo / g; if (seccion < 0.3 || forma < (T.length >= 4 ? 0.2 : 0.28)) return;
    cand.push({ T, a, largo, g, nota: a * Math.min(3, forma) * Math.min(1, seccion * 1.3) });
  }

  visible(e, dentro) { // 0 escondido · 1 a la vista. En extremidades, la cara interior es el mejor sitio
    const { M } = this, f = M.caraDeEsq[M.h1[e]], g = M.caraDeEsq[M.h2[e]], ip = M.piezaDeCara[f], { u, f: fr } = this.ejes(this.piezas[ip]), pl = this.plano[ip]; let v = 0, y = 0, z = 0;
    for (let k = 0; k < 3; k++) { const n = (M.N[3 * f + k] + M.N[3 * g + k]) / 2; v += n * fr[k]; y += n * u[k]; if (pl) z += n * pl.n[k]; }
    if (dentro && pl) return 0.5 + 0.2 * v + 0.35 * z * Math.sign(this.lado(f) || 1);
    return 0.5 + 0.4 * v + 0.1 * y;
  }

  vertical(e) { const { M } = this, c = M.h1[e], a = 3 * M.V[c], b = 3 * M.V[this.sg(c)], { u } = this.ejes(this.piezas[M.piezaDeCara[M.caraDeEsq[c]]]); return Math.abs((M.P[a] - M.P[b]) * u[0] + (M.P[a + 1] - M.P[b + 1]) * u[1] + (M.P[a + 2] - M.P[b + 2]) * u[2]) / (M.largo[e] || 1); }
  coherente(I) { const g = this.subida(I); return g.suma < 0.15 * g.area || Math.hypot(g.x, g.y) >= 0.8 * g.suma; }

  abrir(T, o) {
    const { M } = this, n = T[0].L.length, col = (k) => T.map((x) => M.aristaDeEsq[x.L[(k + n) % n]]);
    const tope = (T.reduce((s, x) => s + x.a, 0) > 0.5 * o.tot ? 2 : 1.35) * Math.sqrt(o.tot); // una tira más larga obligaría a encoger toda la textura
    if (o.largo > tope && T.length > 1) { let ac = 0, k = 0; while (k < T.length - 1 && ac < o.largo / 2) ac += T[k++].h; return [T.slice(0, k), T.slice(k)].flatMap((t) => this.abrir(t, { ...o, largo: t.reduce((s, x) => s + x.h, 0) })); }
    let c1 = 0, mv = Infinity; for (let k = 0; k < n; k++) { let v = 0, l = 0; for (const e of col(k)) { v += (this.visible(e, o.par) - (M.tipo[e] === 1 ? 0.15 : 0)) * M.largo[e]; l += M.largo[e]; } if (v / (l || 1) < mv - 1e-6) { mv = v / (l || 1); c1 = k; } }
    const tira = this.tira(T, [c1], 1.1, 1.8);
    const gordo = o.largo / o.g < 0.95;
    if (tira && !(gordo && o.auto && tira.nota.media > 1.02)) { tira.fija = tira.tubo = true; tira.auto = o.auto; this.fijar(tira); return [tira]; }
    // forma ancha o muy curva: delante y detrás, con los cortes en los costados
    const { P, V } = M, ip = M.piezaDeCara[M.caraDeEsq[T[0].L[0]]], ej = this.ejes(this.piezas[ip]), pos = Array.from({ length: n }, (_, k) => { const r = [0, 0, 0]; for (const x of T) for (let q = 0; q < 3; q++) r[q] += P[3 * V[x.L[k]] + q] / T.length; return r; });
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], ext = (d) => { let a = 0, b = 0; pos.forEach((p, k) => { if (dot(p, d) < dot(pos[a], d)) a = k; if (dot(p, d) > dot(pos[b], d)) b = k; }); return [a, b, dot(pos[b], d) - dot(pos[a], d)]; };
    let [a, b, l] = ext(ej.d); { const v = ext(ej.u); if (v[2] > 1.5 * l && !o.auto) [a, b] = v; }
    if (o.auto) { const E = M.aristaDeEsq[T[0].L[b]], m = this.me[E], k = T[0].L.findIndex((c) => M.aristaDeEsq[c] === m); if (k >= 0) a = k; }
    if (a !== b) { const dos = this.tira(T, [a, b], 1.13, 1.9); if (dos) { const r = dos; for (const I of r) { I.fija = o.bola; I.auto = o.auto && I.caras.every((f) => I.setCaras.has(this.mf[f])); this.fijar(I); } return r; } }
    const una = tira || this.tira(T, [c1], 1.15, 2); if (una) { una.fija = una.tubo = true; una.auto = o.auto; this.fijar(una); return [una]; }
    if (T.length > 3) { const k = T.length >> 1; return [T.slice(0, k), T.slice(k)].flatMap((t) => this.abrir(t, { ...o, largo: t.reduce((s, x) => s + x.h, 0) })); }
    return [];
  }
  fijar(I) { for (const c of I.esq) { const e = this.M.aristaDeEsq[c]; if (I.una.has(e)) this.cosida[e] = 1; } this.guardar(I); }

  // Aplana los anillos cortando por las columnas dadas. Devuelve una isla (un corte) o dos
  tira(T, cortes, media, pico) {
    const { M } = this, n = T[0].L.length, res = [], tramos = cortes.length === 1 ? [[cortes[0], n]] : [[cortes[0], (cortes[1] - cortes[0] + n) % n], [cortes[1], (cortes[0] - cortes[1] + n) % n]];
    for (const [k0, w] of tramos) {
      const una = new Set(), caras = [];
      T.forEach((x, i) => { for (let j = 0; j < w; j++) { const c = x.L[(k0 + j) % n]; caras.push(M.caraDeEsq[c]); if (j) una.add(M.aristaDeEsq[c]); if (i < T.length - 1) una.add(M.aristaDeEsq[this.esq(c, 1)]); } });
      const I = this.crear(caras, (e) => una.has(e)); I.una = una; I.setCaras = new Set(caras); I.nota = { area: 0, giros: 1, media: 9, pico: 9 }; this.proyectar(I); preparar(I);
      let recta = this.cuadricular(I, 2, 20); // rejilla como punto de partida
      if (!recta) return null;
      const r = [I.uv.slice(), I.nota]; arap(I, 40, 40); I.nota = evaluar(I); I.recta = false;
      if (r[1].media < 1.045 && r[1].pico < 1.25) { I.uv = r[0]; I.nota = r[1]; I.recta = true; } // casi exacta: líneas perfectamente rectas
      if (I.nota.giros || I.nota.solape || I.nota.media > media || I.nota.pico > pico) return null;
      res.push(I);
    }
    return cortes.length === 1 ? res[0] : res;
  }

  /* ---------- 3 · parches limitados por loops ---------- */
  parches() {
    const { M, usada } = this, nV = M.P.length / 3, grado = new Uint16Array(nV), raro = new Uint8Array(nV), marca = new Uint8Array(M.nA), toca = new Uint8Array(nV), sale = new Map();
    for (let e = 0; e < M.nA; e++) if (M.h1[e] >= 0) { const a = M.V[M.h1[e]], b = M.V[this.sg(M.h1[e])]; grado[a]++; grado[b]++; const f = M.caraDeEsq[M.h1[e]], g = M.h2[e] >= 0 ? M.caraDeEsq[M.h2[e]] : -1; if (!M.tipo[e] || (g >= 0 && usada[f] !== usada[g])) { marca[e] = 1; toca[a] = toca[b] = 1; } }
    // desde cada vértice irregular salen "motos" que siguen el loop hasta chocar con otra o con un borde
    const motos = []; for (let c = 0; c < M.nEsq; c++) { const v = M.V[c]; if (usada[M.caraDeEsq[c]]) continue; if (grado[v] !== 4 && !toca[v]) motos.push(c); }
    for (const c of motos) { raro[M.V[c]] = 1; }
    for (const c of motos) toca[M.V[c]] = 1;
    let vivas = motos; while (vivas.length) { const nue = []; for (const c of vivas) { const e = M.aristaDeEsq[c]; if (marca[e]) continue; marca[e] = 1; const w = M.V[this.sg(c)]; if (toca[w] || raro[w]) continue; toca[w] = 1;
      const f = M.caraDeEsq[c]; if (!this.quad(f)) continue; const d = this.sg(c), o = this.opu(d); if (o < 0 || !M.tipo[M.aristaDeEsq[d]] || !this.quad(M.caraDeEsq[o])) continue; nue.push(this.sg(o)); } vivas = nue; }
    // caras no usadas del lado canónico, agrupadas en parches
    for (let f = 0; f < M.nCaras; f++) if (!usada[f] && this.mf[f] >= 0 && usada[this.mf[f]]) this.mf[f] = -1; // su pareja ya está colocada
    const canon = (f) => !usada[f] && (this.mf[f] < 0 || this.mf[f] === f || this.lado(f) > 0 || (this.lado(f) === 0 && f < this.mf[f])), atomo = new Int32Array(M.nCaras).fill(-1), at = [];
    for (let f0 = 0; f0 < M.nCaras; f0++) { if (atomo[f0] >= 0 || !canon(f0)) continue; const L = [f0]; atomo[f0] = at.length; for (let i = 0; i < L.length; i++) for (let c = M.ini[L[i]]; c < M.ini[L[i] + 1]; c++) { const e = M.aristaDeEsq[c]; if (marca[e] || M.tipo[e] !== 2) continue; const g = M.caraDeEsq[this.opu(c)]; if (atomo[g] < 0 && canon(g) && (this.mf[g] < 0) === (this.mf[f0] < 0)) { atomo[g] = at.length; L.push(g); } } at.push(L); }
    const pila = this.juntar(at, 0.12).map((g) => [g, 0.12]);
    while (pila.length) {
      const [g, lim] = pila.pop(), caras = g.flat(), S = new Set(caras); let auto = false;
      if (caras.some((f) => this.mf[f] === f)) { for (const f of caras.slice()) { const m = this.mf[f]; if (m >= 0 && !S.has(m)) { S.add(m); caras.push(m); } } auto = caras.every((f) => S.has(this.mf[f])); }
      const dentro = (e) => M.tipo[e] === 2 && S.has(M.caraDeEsq[M.h1[e]]) && S.has(M.caraDeEsq[M.h2[e]]), I = this.crear(caras, dentro);
      this.proyectar(I); preparar(I); arap(I, 15, 30); I.nota = evaluar(I);
      if (caras.length > (auto ? 2 : 1) && !(this.vale(I.nota) && I.B.length)) { const l = lim / 2.5; for (const q of g.length > 1 && lim > 1e-4 ? this.juntar(g, l) : g.flat().map((f) => [[f]])) pila.push([q, l]); continue; }
      for (const c of I.esq) if (dentro(M.aristaDeEsq[c])) this.cosida[M.aristaDeEsq[c]] = 1;
      I.auto = auto; this.guardar(I);
      if (!auto && caras.every((f) => this.mf[f] >= 0 && this.mf[f] !== f)) { const J = this.espejo(I); if (J) { this.guardar(J); I.par = J.id; J.par = I.id; } }
    }
    for (let f = 0; f < M.nCaras; f++) if (this.islaDe[f] < 0) { const I = this.crear([f], () => false); this.proyectar(I); preparar(I); I.nota = evaluar(I); this.guardar(I); }
  }

  // Junta parches con orientación parecida, dando prioridad a contornos cortos
  juntar(at, limite) {
    const { M } = this, { N, A } = M, n = at.length, de = new Map(), p = new Int32Array(n), ver = new Int32Array(n), S = [], vec = [], per = new Float64Array(n), grupos = at.map((x) => [x]);
    at.forEach((L, i) => { p[i] = i; const s = [0, 0, 0, 0]; for (const f of L) { de.set(f, i); s[3] += A[f]; for (let k = 0; k < 3; k++) s[k] += N[3 * f + k] * A[f]; } S.push(s); vec.push(new Map()); });
    at.forEach((L, i) => { for (const f of L) for (let c = M.ini[f]; c < M.ini[f + 1]; c++) { const e = M.aristaDeEsq[c]; const o = M.tipo[e] ? M.caraDeEsq[this.opu(c)] : -1, j = o >= 0 && de.has(o) ? de.get(o) : -1; if (j === i) continue; per[i] += M.largo[e]; if (j >= 0 && M.tipo[e] === 2 && (this.mf[L[0]] < 0) === (this.mf[at[j][0]] < 0)) vec[i].set(j, (vec[i].get(j) || 0) + M.largo[e]); } });
    const E = (s) => (s[3] > 0 ? s[3] - (s[0] ** 2 + s[1] ** 2 + s[2] ** 2) / s[3] : 0), cola = new Cola();
    const prop = (a, b) => { const s = S[a].map((x, k) => x + S[b][k]), e = E(s); if (s[3] > 0 && e / s[3] > limite) return; const r = vec[a].get(b) / (Math.min(per[a], per[b]) || 1); cola.mete(Math.max(0, e - E(S[a]) - E(S[b])) + 0.12 * (1 - Math.min(1, r)) * Math.min(S[a][3], S[b][3]), [a, b, ver[a], ver[b]]); };
    for (let i = 0; i < n; i++) for (const j of vec[i].keys()) if (i < j) prop(i, j);
    while (cola.n) { let [a, b, va, vb] = cola.saca(); if (p[a] !== a || p[b] !== b || ver[a] !== va || ver[b] !== vb) continue; if (vec[a].size < vec[b].size) [a, b] = [b, a];
      p[b] = a; ver[a]++; per[a] += per[b] - 2 * vec[a].get(b); S[a] = S[a].map((x, k) => x + S[b][k]); grupos[a] = grupos[a].concat(grupos[b]); vec[a].delete(b);
      for (const [j, l] of vec[b]) { if (j === a) continue; vec[j].delete(b); const s = (vec[a].get(j) || 0) + l; vec[a].set(j, s); vec[j].set(a, s); }
      for (const j of vec[a].keys()) prop(a, j); }
    return grupos.filter((_, i) => p[i] === i);
  }

  /* ---------- 4 · unión simétrica ---------- */
  unirSim(ms, avance, chico = 0) {
    const t0 = Date.now(), cola = new Cola(), { M, cosida } = this; this.hechas ||= new Set();
    const prop = (I) => { for (const [j, x] of this.vecinos(I)) { const J = this.islas.get(j); if (!J.per) this.vecinos(J); if (!x.ar.length || ((I.fija || J.fija) && !(chico && !(I.fija && J.fija)))) continue;
      if (chico && Math.min(I.nota.area, J.nota.area) > chico * this.total[this.grupoDe(I)]) continue;
      const r = x.suave / Math.min(I.per, J.per), peq = Math.min(I.nota.area, J.nota.area) / this.total[this.grupoDe(I)]; if (r < 0.18 && peq > 0.004) continue;
      let v = 0; for (const e of x.ar) v += (this.visible(e) + (this.quiebra(e) ? 0.6 * this.vertical(e) : 0)) * M.largo[e];
      const centro = I.auto && J.auto ? 0.25 : I.par === j ? 0.35 : I.auto || J.auto ? 0.1 : 0;
      cola.mete((I.fija || J.fija ? 2 : 0) + 0.6 * x.dura / (x.suave || 1) - 0.5 * v / (x.suave || 1) - r - centro + 0.03 * Math.log2(1 + Math.min(I.caras.length, J.caras.length)), [I.id, j]); } };
    for (const I of this.lista()) prop(I);
    let pasos = 0;
    while (cola.n && Date.now() - t0 < ms) {
      const [a, b] = cola.saca(); let I = this.islas.get(a), J = this.islas.get(b); if (!I || !J) continue;
      const cl = a < b ? a + "_" + b : b + "_" + a; if (this.hechas.has(cl)) continue; this.hechas.add(cl);
      if (I.par != null && J.par != null && I.par !== b) { const x = I.par, y = J.par; this.hechas.add(x < y ? x + "_" + y : y + "_" + x); }
      if (++pasos % 8 === 0) avance(Math.min(1, Math.max((Date.now() - t0) / ms, pasos / (pasos + cola.n))));
      const x = this.vecinos(I).get(b); if (!x) continue; const tr = this.tramos(x.ar);
      if (J.auto && !I.auto) [I, J] = [J, I];
      // nada de uniones que rompan la simetría, salvo restos minúsculos de una zona asimétrica
      const suelta = (Z) => !Z.auto && Z.par == null; if (suelta(I) !== suelta(J) && (suelta(I) ? I : J).nota.area > 0.002 * this.total[this.grupoDe(I)]) continue;
      const junta = (ar) => {
        // el tramo también debe ser simétrico, salvo al cerrar en anillo los lados de una caja
        const S = new Set(ar), torcido = (I.par === J.id || (I.auto && J.auto)) && ar.some((e) => !S.has(this.me[e])); if (torcido && !ar.every((e) => this.quiebra(e))) return null;
        const U = I.caras.length >= J.caras.length ? this.probar(I, J, ar) : this.probar(J, I, ar); if (!U) return null; const fuera = [I, J];
        if (torcido) return [[U], fuera];
        if (I.par === J.id) { U.auto = true; return [[U], fuera]; }
        if (I.auto && J.auto) { U.auto = true; return [[U], fuera]; }
        if (I.auto && J.par != null) { const K = this.islas.get(J.par), ar2 = ar.map((e) => this.me[e]), W = K && ar2.every((e) => e >= 0 && !cosida[e]) ? this.probar(U, K, ar2) : null; if (!W) { for (const e of ar) cosida[e] = 0; return null; } W.auto = true; return [[W], [...fuera, K]]; }
        if (I.par != null && J.par != null) { const I2 = this.islas.get(I.par), J2 = this.islas.get(J.par), Q = this.espejo(U); if (!Q) { for (const e of ar) { cosida[e] = 0; if (this.me[e] >= 0) cosida[this.me[e]] = 0; } return null; } Q.par = "x"; return [[U, Q], [...fuera, I2, J2]]; }
        for (const Z of [I, J]) if (Z.par != null && this.islas.has(Z.par)) this.islas.get(Z.par).par = null;
        return [[U], fuera];
      };
      const r = junta(x.ar) || (tr.length > 1 ? junta(tr[0]) || (I.par === J.id || (I.auto && J.auto) ? tr.slice(1).reduce((q, t) => q || junta(t), null) : null) : null); if (!r) continue;
      for (const o of r[1]) this.islas.delete(o.id);
      for (const n of r[0]) this.guardar(n); if (r[0].length === 2) { r[0][0].par = r[0][1].id; r[0][1].par = r[0][0].id; }
      for (const n of r[0]) prop(n);
    }
  }

  quiebra(e) { const { M } = this, { N } = M, a = 3 * M.caraDeEsq[M.h1[e]], b = 3 * M.caraDeEsq[M.h2[e]]; return N[a] * N[b] + N[a + 1] * N[b + 1] + N[a + 2] * N[b + 2] < 0.9; }
  probar(G, H, ar) { let l = 0, q = 0; for (const e of ar) { l += this.M.largo[e]; if (this.quiebra(e)) q += this.M.largo[e]; } this.cruza = q > 0.5 * l; return super.probar(G, H, ar); }
  formaBuena(U, G, H) {
    // al cruzar aristas duras, nada puede quedar boca abajo
    if (this.cruza && !this.coherente(U) && this.coherente(G) && this.coherente(H)) return false;
    const lado = Math.sqrt(this.total[this.grupoDe(U)]); for (const I of [U, G, H]) if (!I.caja) I.caja = this.caja(I);
    const largo = Math.max(...U.caja), antes = Math.max(...G.caja, ...H.caja); if (largo > (this.cruza ? 1.65 : 1.25) * lado && largo > 1.1 * antes) return false;
    const sobra = (I) => I.caja[0] * I.caja[1] - I.nota.area; return Math.min(G.nota.area, H.nota.area) < 0.004 * lado * lado || sobra(U) <= sobra(G) + sobra(H) + 0.35 * U.nota.area;
  }

  /* ---------- orientación ---------- */
  rumbo(I) {
    I.exacto = false; const { M } = this, ip = M.piezaDeCara[I.caras[0]], pl = this.plano[ip];
    if (I.tubo && I.par != null && pl) { // extremidad: lo que nace del cuerpo, arriba
      const s = Math.sign(this.lado(I.caras[0]) || 1), { u } = this.ejes(this.piezas[ip]), w = u.map((x, k) => x - 0.6 * s * pl.n[k]), g = this.subida(I, w); if (g.fuerza > 0.2) return Math.atan2(g.y, g.x); }
    const r = super.rumbo(I);
    if (I.auto && r !== null) { const e = this.reflejo(I); if (e) { const q = e.t / 2; I.exacto = true; return q + Math.round((r - q) / (Math.PI / 2)) * Math.PI / 2; } }
    return r;
  }
};

/* ---------- mallas trianguladas ----------
   Un STL o un FBX triangulado ha perdido sus quads. Aquí se emparejan los triángulos para recuperar los loops.
   Solo se usa para calcular: tu archivo conserva sus triángulos. */
export function cuadrar(p) {
  const n = p.inicio.length - 1; let tri = 0; for (let f = 0; f < n; f++) if (p.inicio[f + 1] - p.inicio[f] === 3) tri++;
  if (tri < 0.6 * n || tri < 8) return null;
  const { pos: P } = p, V = p.vert, { de } = p.sold, ar = new Map(), N = new Float64Array(3 * n), es3 = (f) => p.inicio[f + 1] - p.inicio[f] === 3, B = p.pos.length;
  for (let f = 0; f < n; f++) { if (!es3(f)) continue; const c = p.inicio[f], [a, b, d] = [3 * V[c], 3 * V[c + 1], 3 * V[c + 2]], u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], v = [P[d] - P[a], P[d + 1] - P[a + 1], P[d + 2] - P[a + 2]], w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...w) || 1; for (let k = 0; k < 3; k++) N[3 * f + k] = w[k] / l;
    for (let i = 0; i < 3; i++) { const x = de[V[c + i]], y = de[V[c + (i + 1) % 3]], h = Math.min(x, y) * B + Math.max(x, y); if (!ar.has(h)) ar.set(h, []); ar.get(h).push([f, i]); } }
  const cos = (a, b, c) => { const u = [P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2]], v = [P[3 * c] - P[3 * b], P[3 * c + 1] - P[3 * b + 1], P[3 * c + 2] - P[3 * b + 2]]; return (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v) || 1); };
  const ops = [];
  for (const L of ar.values()) { if (L.length !== 2) continue; const [[f, i], [g, j]] = L, c = p.inicio[f], d = p.inicio[g], pl = N[3 * f] * N[3 * g] + N[3 * f + 1] * N[3 * g + 1] + N[3 * f + 2] * N[3 * g + 2];
    if (pl < 0.75 || de[V[c + i]] !== de[V[d + (j + 1) % 3]]) continue;
    // quad: esquina i, vértice opuesto de g, esquina i+1, vértice opuesto de f
    const q = [c + i, d + (j + 2) % 3, c + (i + 1) % 3, c + (i + 2) % 3], v = q.map((x) => V[x]); let peor = 0, s = 0; for (let k = 0; k < 4; k++) { const x = Math.abs(cos(v[(k + 3) % 4], v[k], v[(k + 1) % 4])); peor = Math.max(peor, x); s += x; }
    if (peor > 0.85) continue; ops.push([s / 4 + peor + 2 * (1 - pl), f, g, q, i, j]); }
  ops.sort((a, b) => a[0] - b[0]); const usado = new Uint8Array(n), mapa = new Int32Array(V.length), vert = [], inicio = [0]; let pares = 0;
  for (const [, f, g, q, i, j] of ops) { if (usado[f] || usado[g]) continue; usado[f] = usado[g] = 1; pares++; const b = vert.length, c = p.inicio[f], d = p.inicio[g]; for (const x of q) vert.push(V[x]); inicio.push(vert.length);
    mapa[c + i] = b; mapa[d + (j + 2) % 3] = b + 1; mapa[c + (i + 1) % 3] = b + 2; mapa[c + (i + 2) % 3] = b + 3; mapa[d + (j + 1) % 3] = b; mapa[d + j] = b + 2; }
  if (pares < 0.15 * n) return null;
  for (let f = 0; f < n; f++) if (!usado[f]) { for (let c = p.inicio[f]; c < p.inicio[f + 1]; c++) { mapa[c] = vert.length; vert.push(V[c]); } inicio.push(vert.length); }
  return { pieza: { ...p, vert: Uint32Array.from(vert), inicio: Uint32Array.from(inicio) }, mapa };
}
