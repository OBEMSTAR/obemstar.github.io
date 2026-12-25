/* ==========================================================================
   OBEMSTAR · LECTURA Y ESCRITURA DE OBJ, FBX Y STL
   --------------------------------------------------------------------------
   OBJ y FBX se devuelven "parcheados": se reescriben SOLO las UVs y todo lo
   demás (quads, materiales, jerarquía, rig, animaciones) queda como estaba.
   El formato STL no puede guardar UVs, así que se convierte a FBX u OBJ.
   ========================================================================== */
import { unzlibSync, zlibSync } from "./lib/fflate.js";
import { soldar } from "./uv-motor.js?v=20261225c";

const err = (t) => { throw new Error(t); };
const latin = (b) => { let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return s; };
const bytesLatin = (s) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
const visible = (s) => { try { return new TextDecoder("utf-8", { fatal: true }).decode(bytesLatin(s)); } catch (e) { return s; } };

export function leer(nombre, buffer) {
  const ext = (nombre.split(".").pop() || "").toLowerCase(), b = new Uint8Array(buffer);
  if (!b.length) err("El archivo está vacío.");
  const m = ext === "obj" ? leerOBJ(b) : ext === "stl" ? leerSTL(b, nombre.replace(/\.[^.]+$/, "")) : ext === "fbx" ? leerFBX(b) : err("Formato no admitido. Usa STL, FBX u OBJ.");
  if (!m.piezas.some((p) => p.vert.length)) err("No he encontrado ninguna malla de polígonos en el archivo.");
  for (const p of m.piezas) for (let i = 0; i < p.pos.length; i++) if (!Number.isFinite(p.pos[i])) err("El archivo contiene coordenadas no válidas.");
  m.formato = ext;
  return m;
}

// Junta UVs repetidas: [lista de uv, índice por esquina]
function indexar(r) {
  const n = r.isla.length, idx = new Int32Array(n), uv = [], porIsla = new Map();
  for (let i = 0; i < n; i++) {
    const u = Math.fround(r.uv[2 * i]), v = Math.fround(r.uv[2 * i + 1]);
    let M = porIsla.get(r.isla[i]); if (!M) porIsla.set(r.isla[i], (M = new Map()));
    const k = Math.round(u * 16777216) * 33554432 + Math.round(v * 16777216);
    let j = M.get(k); if (j === undefined) { j = uv.length / 2; uv.push(u, v); M.set(k, j); }
    idx[i] = j;
  }
  return [uv, idx];
}

/* ---------- OBJ ---------- */
function leerOBJ(b) {
  const texto = latin(b), salto = texto.includes("\r\n") ? "\r\n" : "\n";
  const lineas = texto.replace(/\\\r?\n/g, " ").split(/\r?\n/), pos = [], porNombre = new Map(), piezas = [], caras = [];
  let nombre = "", grupo = "", hayO = lineas.some((l) => /^\s*o\s/.test(l));
  for (let n = 0; n < lineas.length; n++) {
    const l = lineas[n].trim(), c = l.charCodeAt(0);
    if (c === 118 && /\s/.test(l[1])) { const t = l.split(/\s+/); pos.push(+t[1], +t[2], +t[3]); }
    else if (c === 111 && /\s/.test(l[1])) nombre = l.slice(2).trim();
    else if (c === 103 && !hayO && (l.length === 1 || /\s/.test(l[1]))) grupo = l.slice(2).trim();
    else if (c === 102 && /\s/.test(l[1])) {
      const k = hayO ? nombre : grupo; let p = porNombre.get(k);
      if (!p) { p = { nombre: visible(k) || "malla", vert: [], inicio: [0], grupo: piezas.length }; porNombre.set(k, p); piezas.push(p); }
      const t = l.replace(/#.*/, "").trim().split(/\s+/); t.shift();
      const esq = [];
      for (const x of t) { const i = parseInt(x, 10), v = i < 0 ? pos.length / 3 + i : i - 1; if (!(v >= 0)) err(`Cara no válida en la línea ${n + 1} del OBJ.`); p.vert.push(v); const q = x.split("/"); esq.push([v + 1, q[2] ? (+q[2] < 0 ? q[2] : +q[2]) : ""]); }
      p.inicio.push(p.vert.length); caras.push([n, p, p.vert.length - t.length, esq]);
    }
  }
  const nv = pos.length / 3;
  for (const p of piezas) { // cada pieza solo con sus vértices
    const M = new Map(), P = [];
    for (let i = 0; i < p.vert.length; i++) { const v = p.vert[i]; if (v >= nv) err("El OBJ usa vértices que no existen."); let j = M.get(v); if (j === undefined) { j = P.length / 3; M.set(v, j); P.push(pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]); } p.vert[i] = j; }
    p.pos = Float64Array.from(P); p.vert = Uint32Array.from(p.vert); p.inicio = Uint32Array.from(p.inicio);
  }
  return { piezas, extension: "obj", escribir(res) {
    const base = new Map(), vt = []; let n = 1; const idx = new Map();
    piezas.forEach((p, i) => { const [uv, id] = indexar(res[i]); base.set(p, n); idx.set(p, id); n += uv.length / 2; for (let k = 0; k < uv.length; k += 2) vt.push(`vt ${uv[k].toFixed(6)} ${uv[k + 1].toFixed(6)}`); });
    const sal = lineas.slice(), quitar = (l) => /^\s*vt\s/.test(l);
    for (const [ln, p, ini, esq] of caras) { const id = idx.get(p), bs = base.get(p); sal[ln] = "f " + esq.map(([v, vn], k) => `${v}/${bs + id[ini + k]}${vn === "" ? "" : "/" + vn}`).join(" "); }
    const pri = caras[0][0], out = [];
    for (let i = 0; i < sal.length; i++) { if (i === pri) for (const x of vt) out.push(x); if (quitar(sal[i])) continue; out.push(/^\s*l\s/.test(sal[i]) ? sal[i].replace(/\/\S*/g, "") : sal[i]); }
    return new Blob([bytesLatin(out.join(salto))]);
  } };
}

/* ---------- STL ---------- */
function leerSTL(b, nombre) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); let P;
  const n = b.length >= 84 ? dv.getUint32(80, true) : 0;
  const esTexto = /^\s*solid/.test(latin(b.subarray(0, 80))) && /facet|endsolid/.test(latin(b.subarray(0, 2000)));
  if (n && 84 + 50 * n <= b.length && !(esTexto && 84 + 50 * n !== b.length)) {
    P = new Float64Array(9 * n);
    for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) P[9 * i + k] = dv.getFloat32(84 + 50 * i + 12 + 4 * k, true);
  } else if (esTexto) {
    const v = [], re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g, t = latin(b); let m; while ((m = re.exec(t))) v.push(+m[1], +m[2], +m[3]);
    P = Float64Array.from(v.slice(0, v.length - (v.length % 9)));
  } else err("El STL está dañado o incompleto.");
  for (let i = 0; i < P.length; i++) if (!Number.isFinite(P[i])) err("El STL contiene coordenadas no válidas.");
  // suelda la sopa de triángulos y quita los degenerados
  const { de, total } = soldar(P), pos = new Float64Array(3 * total), vert = [];
  for (let i = 0; i < de.length; i++) for (let k = 0; k < 3; k++) pos[3 * de[i] + k] = P[3 * i + k];
  for (let i = 0; i < de.length; i += 3) if (de[i] !== de[i + 1] && de[i + 1] !== de[i + 2] && de[i] !== de[i + 2]) vert.push(de[i], de[i + 1], de[i + 2]);
  const inicio = new Uint32Array(vert.length / 3 + 1); for (let i = 0; i < inicio.length; i++) inicio[i] = 3 * i;
  const pieza = { nombre: nombre || "Modelo", pos, vert: Uint32Array.from(vert), inicio, grupo: 0 };
  return { piezas: [pieza], extension: "fbx", convertir: true, zArriba: true, escribir: (res, a = "fbx") => (a === "obj" ? nuevoOBJ(pieza, res[0]) : nuevoFBX(pieza, res[0])) };
}

function normales(p) { // por esquina, con aristas duras a partir de 40°
  const n = p.vert.length, F = new Float64Array(n), cos = Math.cos(40 * Math.PI / 180), nv = p.pos.length / 3, cab = new Int32Array(nv).fill(-1), sig = new Int32Array(n), sal = new Float64Array(3 * n), L = new Float64Array(n / 3);
  for (let t = 0; t < n; t += 3) { const [a, b, c] = [p.vert[t] * 3, p.vert[t + 1] * 3, p.vert[t + 2] * 3], P = p.pos, x1 = P[b] - P[a], y1 = P[b + 1] - P[a + 1], z1 = P[b + 2] - P[a + 2], x2 = P[c] - P[a], y2 = P[c + 1] - P[a + 1], z2 = P[c + 2] - P[a + 2];
    F[t] = y1 * z2 - z1 * y2; F[t + 1] = z1 * x2 - x1 * z2; F[t + 2] = x1 * y2 - y1 * x2; L[t / 3] = Math.hypot(F[t], F[t + 1], F[t + 2]) || 1;
    for (let k = 0; k < 3; k++) { sig[t + k] = cab[p.vert[t + k]]; cab[p.vert[t + k]] = t + k; } }
  for (let c = 0; c < n; c++) { const t = c - (c % 3); let x = 0, y = 0, z = 0;
    for (let d = cab[p.vert[c]]; d >= 0; d = sig[d]) { const u = d - (d % 3); if (u === t || (F[t] * F[u] + F[t + 1] * F[u + 1] + F[t + 2] * F[u + 2]) / (L[t / 3] * L[u / 3]) > cos) { x += F[u]; y += F[u + 1]; z += F[u + 2]; } }
    const l = Math.hypot(x, y, z) || 1; sal[3 * c] = x / l; sal[3 * c + 1] = y / l; sal[3 * c + 2] = z / l; }
  return sal;
}

function nuevoOBJ(p, r) {
  const [uv, id] = indexar(r), N = normales(p), o = ["# OBEMSTAR - Generador de UVs", "o " + p.nombre.replace(/\s+/g, "_")], vn = [], M = new Map(), ni = new Int32Array(p.vert.length);
  for (let i = 0; i < p.pos.length; i += 3) o.push(`v ${+p.pos[i].toFixed(6)} ${+p.pos[i + 1].toFixed(6)} ${+p.pos[i + 2].toFixed(6)}`);
  for (let i = 0; i < uv.length; i += 2) o.push(`vt ${uv[i].toFixed(6)} ${uv[i + 1].toFixed(6)}`);
  for (let c = 0; c < p.vert.length; c++) { const k = `vn ${N[3 * c].toFixed(4)} ${N[3 * c + 1].toFixed(4)} ${N[3 * c + 2].toFixed(4)}`; let j = M.get(k); if (!j) { vn.push(k); M.set(k, (j = vn.length)); } ni[c] = j; }
  for (const x of vn) o.push(x);
  const e = (c) => `${p.vert[c] + 1}/${id[c] + 1}/${ni[c]}`;
  for (let c = 0; c < p.vert.length; c += 3) o.push(`f ${e(c)} ${e(c + 1)} ${e(c + 2)}`);
  return new Blob([o.join("\n") + "\n"]);
}

/* ---------- FBX binario: árbol de nodos ---------- */
const MAGIA = "Kaydara FBX Binary  \x00\x1a\x00";
const PIE = [0xf8, 0x5a, 0x8c, 0x6a, 0xde, 0xf5, 0xd9, 0x7e, 0xec, 0xe9, 0x0c, 0xe3, 0x75, 0x8f, 0x29, 0x0b];
const TAM = { Y: 2, C: 1, B: 1, I: 4, F: 4, D: 8, L: 8 }, TAMV = { f: 4, i: 4, d: 8, l: 8, b: 1, c: 1 };

function leerFBX(b) {
  if (latin(b.subarray(0, 23)) !== MAGIA) return leerFBXTexto(b);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), ver = dv.getUint32(23, true), g = ver >= 7500, cab = g ? 25 : 13;
  const u = (p) => (g ? Number(dv.getBigUint64(p, true)) : dv.getUint32(p, true)), pasoU = g ? 8 : 4;
  const nodo = (p) => {
    const fin = u(p); if (!fin) return null;
    if (fin > b.length || fin <= p) err("El FBX está dañado o incompleto.");
    const np = u(p + pasoU), lp = u(p + 2 * pasoU), ln = b[p + 3 * pasoU]; let q = p + cab + ln;
    const n = { nombre: latin(b.subarray(p + cab, q)), props: [], hijos: [], bloque: false };
    const finP = q + lp;
    for (let i = 0; i < np; i++) { const a = q, t = String.fromCharCode(b[q++]);
      if (TAM[t]) q += TAM[t]; else if (t === "S" || t === "R") q += 4 + dv.getUint32(q, true); else if (TAMV[t]) q += 12 + dv.getUint32(q + 8, true); else err("El FBX tiene un tipo de dato desconocido.");
      n.props.push(b.subarray(a, q)); }
    q = finP;
    if (q < fin) { n.bloque = true; while (q < fin) { const h = nodo(q); if (!h) break; n.hijos.push(h); q = u(q); } }
    return n;
  };
  const raiz = []; let p = 27; for (;;) { const n = p + cab <= b.length ? nodo(p) : null; if (!n) break; raiz.push(n); p = u(p); }
  const pie = b.slice(p + cab, p + cab + 16);
  const M = mallasFBX(raiz);
  return { piezas: M.piezas, zArriba: M.zArriba, extension: "fbx", escribir(res) { M.parchear(res); return escribirFBX(raiz, ver, pie.length === 16 ? pie : null); } };
}

const valor = (p) => { const d = new DataView(p.buffer, p.byteOffset, p.byteLength), t = String.fromCharCode(p[0]);
  switch (t) { case "Y": return d.getInt16(1, true); case "C": case "B": return p[1]; case "I": return d.getInt32(1, true); case "F": return d.getFloat32(1, true); case "D": return d.getFloat64(1, true); case "L": return d.getBigInt64(1, true).toString(); case "S": case "R": return latin(p.subarray(5)); }
  const n = d.getUint32(1, true), comp = d.getUint32(5, true); let x = p.subarray(13); x = comp ? unzlibSync(x) : x.slice();
  if (x.byteOffset) x = x.slice(); const C = { f: Float32Array, d: Float64Array, i: Int32Array, l: BigInt64Array, b: Uint8Array, c: Uint8Array }[t]; return new C(x.buffer, 0, n); };
const pr = {
  I: (v) => { const b = new Uint8Array(5); b[0] = 73; new DataView(b.buffer).setInt32(1, v, true); return b; },
  D: (v) => { const b = new Uint8Array(9); b[0] = 68; new DataView(b.buffer).setFloat64(1, v, true); return b; },
  L: (v) => { const b = new Uint8Array(9); b[0] = 76; new DataView(b.buffer).setBigInt64(1, BigInt(v), true); return b; },
  C: (v) => new Uint8Array([67, v ? 1 : 0]),
  S: (s, t = 83) => { const x = typeof s === "string" ? bytesLatin(s) : s, b = new Uint8Array(5 + x.length); b[0] = t; new DataView(b.buffer).setUint32(1, x.length, true); b.set(x, 5); return b; },
  V: (t, a) => { const cr = new Uint8Array(a.buffer, a.byteOffset, a.byteLength), z = zlibSync(cr, { level: 6 }), b = new Uint8Array(13 + z.length), d = new DataView(b.buffer); b[0] = t.charCodeAt(0); d.setUint32(1, a.length, true); d.setUint32(5, 1, true); d.setUint32(9, z.length, true); b.set(z, 13); return b; }
};
const N = (nombre, props = [], hijos = [], bloque = hijos.length > 0) => ({ nombre, props, hijos, bloque });

// Matriz local de un modelo (solo para la vista previa): T · Rprevia · R · S
const por = (a, b) => { const r = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let f = 0; f < 4; f++) for (let k = 0; k < 4; k++) r[4 * c + f] += a[4 * k + f] * b[4 * c + k]; return r; };
const giro = ([x, y, z]) => { const g = Math.PI / 180, R = (a, i, j) => { const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], c = Math.cos(a * g), s = Math.sin(a * g); m[5 * i] = m[5 * j] = c; m[4 * i + j] = s; m[4 * j + i] = -s; return m; }; return por(R(z, 0, 1), por(R(y, 2, 0), R(x, 1, 2))); };
const matriz = (T = [0, 0, 0], R = [0, 0, 0], S = [1, 1, 1], P = [0, 0, 0]) => por([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...T, 1], por(giro(P), por(giro(R), [S[0], 0, 0, 0, 0, S[1], 0, 0, 0, 0, S[2], 0, 0, 0, 0, 1])));
const cadena = (id, mats, padres) => { let m = null; for (let k = 0; id && id !== "0" && k < 200; k++) { const l = mats.get(id); if (l) m = m ? por(l, m) : l; id = padres.get(id); } return m; };
const hijo = (n, k) => n && n.hijos.find((h) => h.nombre === k);

function mallasFBX(raiz) {
  const obj = raiz.find((n) => n.nombre === "Objects"), con = raiz.find((n) => n.nombre === "Connections"), piezas = [], nodos = [];
  if (!obj) err("El FBX no contiene objetos.");
  // escala de cada modelo, para repartir bien la densidad de texel
  const padres = new Map(), esc = new Map(), nom = new Map(), mats = new Map();
  if (con) for (const c of con.hijos) if (c.props.length > 2 && valor(c.props[0]) === "OO") { const h = String(valor(c.props[1])); if (!padres.has(h)) padres.set(h, String(valor(c.props[2]))); }
  for (const m of obj.hijos) if (m.nombre === "Model") { const id = String(valor(m.props[0])), pp = hijo(m, "Properties70"); let s = 1; const tr = {}; nom.set(id, visible(String(valor(m.props[1])).split("\x00")[0]));
    if (pp) for (const p of pp.hijos) { const k = valor(p.props[0]); if (/^(Lcl |PreRotation)/.test(k) && p.props.length > 6) tr[k] = p.props.slice(4, 7).map((x) => Number(valor(x))); if ((k === "Lcl Scaling" || k === "GeometricScaling") && p.props.length > 6) s *= Math.cbrt(Math.abs(p.props.slice(4, 7).reduce((a, x) => a * Number(valor(x)), 1))) || 1; }
    esc.set(id, s); mats.set(id, matriz(tr["Lcl Translation"], tr["Lcl Rotation"], tr["Lcl Scaling"], tr.PreRotation)); }
  if (obj.hijos.some((m) => m.nombre === "Model" && hijo(m, "Vertices"))) err("Este FBX es de una versión muy antigua (6.1). Vuelve a exportarlo como FBX 7.4 o posterior.");
  for (const g of obj.hijos) {
    if (g.nombre !== "Geometry" || !hijo(g, "PolygonVertexIndex") || !hijo(g, "Vertices")) continue;
    const id = String(valor(g.props[0])); let s = 1, m = padres.get(id); const mio = m; for (let k = 0; m && m !== "0" && k < 200; k++) { s *= esc.get(m) || 1; m = padres.get(m); }
    const pieza = piezaFBX(valor(hijo(g, "Vertices").props[0]), valor(hijo(g, "PolygonVertexIndex").props[0]), s, piezas.length);
    if (!pieza) continue;
    pieza.nombre = nom.get(mio) || visible(String(valor(g.props[1])).split("\x00")[0]) || "malla";
    pieza.matriz = cadena(mio, mats, padres); pieza.escala = s;
    piezas.push(pieza); nodos.push(g);
  }
  const gs = raiz.find((n) => n.nombre === "GlobalSettings"), up = gs && hijo(gs, "Properties70") && hijo(gs, "Properties70").hijos.find((p) => valor(p.props[0]) === "UpAxis");
  return { piezas, zArriba: !!up && Number(valor(up.props[4])) === 2, parchear(res) {
    nodos.forEach((g, i) => {
      const [uv, idx] = indexar(res[i]), viejo = g.hijos.find((h) => h.nombre === "LayerElementUV" && Number(valor(h.props[0])) === 0);
      const nombre = viejo && hijo(viejo, "Name") ? hijo(viejo, "Name").props[0] : pr.S("UVMap");
      const nuevo = capaUV(nombre, uv, idx);
      // las tangentes antiguas dependían de las UVs antiguas
      g.hijos = g.hijos.filter((h) => h !== viejo && h.nombre !== "LayerElementTangent" && h.nombre !== "LayerElementBinormal");
      for (const l of g.hijos) if (l.nombre === "Layer") l.hijos = l.hijos.filter((e) => { const t = hijo(e, "Type"); return !t || !/Tangent|Binormal/.test(valor(t.props[0])); });
      let capa = g.hijos.find((h) => h.nombre === "Layer" && Number(valor(h.props[0])) === 0);
      if (!capa) { capa = N("Layer", [pr.I(0)], [N("Version", [pr.I(100)])]); g.hijos.push(capa); }
      const ya = capa.hijos.some((e) => { const t = hijo(e, "Type"); return t && valor(t.props[0]) === "LayerElementUV"; });
      if (!ya) capa.hijos.push(N("LayerElement", [], [N("Type", [pr.S("LayerElementUV")]), N("TypedIndex", [pr.I(0)])]));
      const donde = g.hijos.findIndex((h) => h.nombre === "Layer" || h.nombre === "LayerElementUV" || h.nombre === "LayerElementMaterial");
      g.hijos.splice(donde, 0, nuevo);
    });
  } };
}
const capaUV = (nombre, uv, idx) => N("LayerElementUV", [pr.I(0)], [N("Version", [pr.I(101)]), N("Name", [nombre]), N("MappingInformationType", [pr.S("ByPolygonVertex")]), N("ReferenceInformationType", [pr.S("IndexToDirect")]), N("UV", [pr.V("d", Float64Array.from(uv))]), N("UVIndex", [pr.V("i", idx)])]);

function piezaFBX(V, I, s, grupo) {
  if (!I.length || !V.length) return null;
  const vert = new Uint32Array(I.length), ini = [0], pos = new Float64Array(V.length);
  for (let i = 0; i < V.length; i++) pos[i] = V[i] * s;
  for (let i = 0; i < I.length; i++) { const v = I[i] < 0 ? ~I[i] : I[i]; if (v * 3 + 2 >= V.length) err("El FBX usa vértices que no existen."); vert[i] = v; if (I[i] < 0) ini.push(i + 1); }
  if (ini[ini.length - 1] !== I.length) ini.push(I.length);
  return { pos, vert, inicio: Uint32Array.from(ini), grupo };
}

function escribirFBX(raiz, ver, pie) {
  const g = ver >= 7500, cab = g ? 25 : 13, w = g ? 8 : 4;
  const medir = (n) => { n.lp = n.props.reduce((s, p) => s + p.length, 0); let t = cab + n.nombre.length + n.lp; for (const h of n.hijos) t += medir(h); if (n.bloque) t += cab; return (n.t = t); };
  let t = 27; for (const n of raiz) t += medir(n); t += cab;
  const conPie = t + 20, rell = 16 - (conPie % 16), total = conPie + rell + 4 + 120 + 16, b = new Uint8Array(total), d = new DataView(b.buffer);
  const u = (p, v) => (g ? d.setBigUint64(p, BigInt(v), true) : d.setUint32(p, v, true));
  b.set(bytesLatin(MAGIA)); d.setUint32(23, ver, true);
  const pon = (n, p) => { u(p, p + n.t); u(p + w, n.props.length); u(p + 2 * w, n.lp); b[p + 3 * w] = n.nombre.length; let q = p + cab; b.set(bytesLatin(n.nombre), q); q += n.nombre.length; for (const x of n.props) { b.set(x, q); q += x.length; } for (const h of n.hijos) q = pon(h, q); return p + n.t; };
  let p = 27; for (const n of raiz) p = pon(n, p); p += cab;
  b.set(pie || [0xfa, 0xbc, 0xab, 0x09, 0xd0, 0xc8, 0xd4, 0x66, 0xb1, 0x76, 0xfb, 0x83, 0x1c, 0xf7, 0x26, 0x7e], p); p += 20 + rell;
  d.setUint32(p, ver, true); b.set(PIE, p + 124);
  return new Blob([b]);
}

/* FBX nuevo a partir de un STL. El STL se mide en mm; Unreal trabaja en cm. */
function nuevoFBX(p, r) {
  const [uv, idx] = indexar(r), S = pr.S, I = pr.I, L = pr.L, D = pr.D, nom = latin(new TextEncoder().encode(p.nombre));
  const P = (n, a, b, c, ...v) => N("P", [S(n), S(a), S(b), S(c), ...v]);
  const pos = Float64Array.from(p.pos, (x) => x / 10), pvi = new Int32Array(p.vert.length); for (let i = 0; i < pvi.length; i++) pvi[i] = i % 3 === 2 ? ~p.vert[i] : p.vert[i];
  const malla = N("Geometry", [L(1001), S(nom + "\x00\x01Geometry"), S("Mesh")], [
    N("Properties70", [], [], true), N("GeometryVersion", [I(124)]), N("Vertices", [pr.V("d", pos)]), N("PolygonVertexIndex", [pr.V("i", pvi)]),
    N("LayerElementNormal", [I(0)], [N("Version", [I(101)]), N("Name", [S("")]), N("MappingInformationType", [S("ByPolygonVertex")]), N("ReferenceInformationType", [S("Direct")]), N("Normals", [pr.V("d", normales(p))])]),
    capaUV(S("UVMap"), uv, idx),
    N("LayerElementMaterial", [I(0)], [N("Version", [I(101)]), N("Name", [S("")]), N("MappingInformationType", [S("AllSame")]), N("ReferenceInformationType", [S("IndexToDirect")]), N("Materials", [pr.V("i", new Int32Array(1))])]),
    N("Layer", [I(0)], [N("Version", [I(100)]), ...["LayerElementNormal", "LayerElementMaterial", "LayerElementUV"].map((t) => N("LayerElement", [], [N("Type", [S(t)]), N("TypedIndex", [I(0)])]))])]);
  const modelo = N("Model", [L(1002), S(nom + "\x00\x01Model"), S("Mesh")], [N("Version", [I(232)]), N("Properties70", [], [
    P("Lcl Translation", "Lcl Translation", "", "A", D(0), D(0), D(0)), P("Lcl Rotation", "Lcl Rotation", "", "A", D(0), D(0), D(0)), P("Lcl Scaling", "Lcl Scaling", "", "A", D(1), D(1), D(1)), P("DefaultAttributeIndex", "int", "Integer", "", I(0))]),
    N("MultiLayer", [I(0)]), N("MultiTake", [I(0)]), N("Shading", [pr.C(1)]), N("Culling", [S("CullingOff")])]);
  const mat = N("Material", [L(1003), S("M_" + nom + "\x00\x01Material"), S("")], [N("Version", [I(102)]), N("ShadingModel", [S("Phong")]), N("MultiLayer", [I(0)]), N("Properties70", [], [P("DiffuseColor", "Color", "", "A", D(0.8), D(0.8), D(0.8))])]);
  const def = (t, k = 1) => N("ObjectType", [S(t)], [N("Count", [I(k)])]);
  const f = new Date();
  const raiz = [
    N("FBXHeaderExtension", [], [N("FBXHeaderVersion", [I(1003)]), N("FBXVersion", [I(7400)]), N("EncryptionType", [I(0)]),
      N("CreationTimeStamp", [], [N("Version", [I(1000)]), N("Year", [I(f.getFullYear())]), N("Month", [I(f.getMonth() + 1)]), N("Day", [I(f.getDate())]), N("Hour", [I(f.getHours())]), N("Minute", [I(f.getMinutes())]), N("Second", [I(f.getSeconds())]), N("Millisecond", [I(0)])]),
      N("Creator", [S("OBEMSTAR - Generador de UVs")])]),
    N("FileId", [S(new Uint8Array([0x28, 0xb3, 0x2a, 0xeb, 0xb6, 0x24, 0xcc, 0xc2, 0xbf, 0xc8, 0xb0, 0x2a, 0xa9, 0x2b, 0xfc, 0xf1]), 82)]),
    N("CreationTime", [S("1970-01-01 10:00:00:000")]), N("Creator", [S("OBEMSTAR - Generador de UVs")]),
    N("GlobalSettings", [], [N("Version", [I(1000)]), N("Properties70", [], [ // Z arriba, como en el STL
      P("UpAxis", "int", "Integer", "", I(2)), P("UpAxisSign", "int", "Integer", "", I(1)), P("FrontAxis", "int", "Integer", "", I(1)), P("FrontAxisSign", "int", "Integer", "", I(-1)), P("CoordAxis", "int", "Integer", "", I(0)), P("CoordAxisSign", "int", "Integer", "", I(1)),
      P("OriginalUpAxis", "int", "Integer", "", I(2)), P("OriginalUpAxisSign", "int", "Integer", "", I(1)), P("UnitScaleFactor", "double", "Number", "", D(1)), P("OriginalUnitScaleFactor", "double", "Number", "", D(1))])]),
    N("Documents", [], [N("Count", [I(1)]), N("Document", [L(1000), S("Scene"), S("Scene")], [N("RootNode", [L(0)])])]),
    N("References", [], [], true),
    N("Definitions", [], [N("Version", [I(100)]), N("Count", [I(4)]), def("GlobalSettings"), def("Geometry"), def("Model"), def("Material")]),
    N("Objects", [], [malla, modelo, mat]),
    N("Connections", [], [N("C", [S("OO"), L(1002), L(0)]), N("C", [S("OO"), L(1001), L(1002)]), N("C", [S("OO"), L(1003), L(1002)])])
  ];
  return escribirFBX(raiz, 7400, null);
}

/* ---------- FBX de texto (ASCII): se sustituye el bloque de UVs ---------- */
function leerFBXTexto(b) {
  const t = latin(b);
  if (!/FBXHeaderExtension/.test(t.slice(0, 5000))) err("El archivo no parece un FBX válido.");
  if (!/^\s*Geometry:\s/m.test(t)) err("Este FBX es muy antiguo o no tiene mallas. Vuelve a exportarlo como FBX 7.4 o posterior.");
  const cierre = (i) => { let n = 0, q = false; for (; i < t.length; i++) { const c = t.charCodeAt(i); if (c === 34) q = !q; else if (!q) { if (c === 123) n++; else if (c === 125 && --n === 0) return i + 1; } } err("El FBX está incompleto."); };
  const lista = (s, k) => { const m = new RegExp(`(^|\\n)\\s*${k}:\\s*\\*\\d+\\s*\\{\\s*a:([^}]*)\\}`).exec(s); return m ? m[2].split(",").map(Number) : null; };
  // escalas y jerarquía
  const esc = new Map(), padres = new Map(), nom = new Map(), mats = new Map(); let m;
  const reM = /\n\s*Model:\s*(\d+),\s*"(?:Model::)?([^"]*)"[^{\n]*\{/g;
  while ((m = reM.exec(t))) { const s = t.slice(m.index, cierre(m.index)), e = /"Lcl Scaling"(?:\s*,\s*"[^"]*"){3}\s*,\s*([^\s,]+)\s*,\s*([^\s,]+)\s*,\s*([^\s,]+)/.exec(s); nom.set(m[1], visible(m[2])); esc.set(m[1], e ? Math.cbrt(Math.abs(e[1] * e[2] * e[3])) || 1 : 1);
    const v3 = (k) => { const x = new RegExp(`"${k}"(?:\\s*,\\s*"[^"]*"){3}\\s*,\\s*([^\\s,]+)\\s*,\\s*([^\\s,]+)\\s*,\\s*([^\\s,]+)`).exec(s); return x ? [+x[1], +x[2], +x[3]] : undefined; };
    mats.set(m[1], matriz(v3("Lcl Translation"), v3("Lcl Rotation"), v3("Lcl Scaling"), v3("PreRotation"))); }
  const reC = /C:\s*"OO",\s*(\d+),\s*(\d+)/g; while ((m = reC.exec(t))) if (!padres.has(m[1])) padres.set(m[1], m[2]);
  const piezas = [], tr = [], reG = /\n[ \t]*Geometry:\s*(\d+),[^{\n]*"Mesh"\s*\{/g;
  while ((m = reG.exec(t))) {
    const a = m.index + 1, z = cierre(a), s = t.slice(a, z), V = lista(s, "Vertices"), I = lista(s, "PolygonVertexIndex"); reG.lastIndex = z; if (!V || !I) continue;
    let k = 1, q = padres.get(m[1]); const mio = q; for (let i = 0; q && q !== "0" && i < 200; i++) { k *= esc.get(q) || 1; q = padres.get(q); }
    const p = piezaFBX(V, I, k, piezas.length); if (!p) continue; p.nombre = nom.get(mio) || "malla"; p.matriz = cadena(mio, mats, padres); p.escala = k; piezas.push(p); tr.push([a, z]);
  }
  return { piezas, zArriba: /"UpAxis"[^\n]*,\s*2\s*\n/.test(t), extension: "fbx", escribir(res) {
    let out = "", fin = 0;
    tr.forEach(([a, z], i) => {
      let s = t.slice(a, z), nombre = "UVMap"; const [uv, idx] = indexar(res[i]);
      const quitar = (re, f) => { let x; while ((x = re.exec(s))) { let n = 0, j = s.indexOf("{", x.index); for (; j < s.length; j++) { if (s[j] === "{") n++; else if (s[j] === "}" && --n === 0) break; } const blo = s.slice(x.index, j + 1); if (f) f(blo); s = s.slice(0, x.index) + s.slice(j + 1); } };
      quitar(/\n[ \t]*LayerElementUV:\s*0\s*\{/, (x) => { const y = /Name:\s*"([^"]*)"/.exec(x); if (y) nombre = y[1]; });
      quitar(/\n[ \t]*LayerElement(Tangent|Binormal):\s*\d+\s*\{/);
      s = s.replace(/\n[ \t]*LayerElement:\s*\{\s*Type:\s*"LayerElement(Tangent|Binormal)"\s*TypedIndex:\s*\d+\s*\}/g, "");
      const blo = `\n\t\tLayerElementUV: 0 {\n\t\t\tVersion: 101\n\t\t\tName: "${nombre}"\n\t\t\tMappingInformationType: "ByPolygonVertex"\n\t\t\tReferenceInformationType: "IndexToDirect"\n\t\t\tUV: *${uv.length} {\n\t\t\t\ta: ${uv.map((v) => +v.toFixed(7)).join(",")}\n\t\t\t}\n\t\t\tUVIndex: *${idx.length} {\n\t\t\t\ta: ${idx.join(",")}\n\t\t\t}\n\t\t}`;
      const c = /\n[ \t]*Layer:\s*0\s*\{/.exec(s), ref = '\n\t\t\tLayerElement:  {\n\t\t\t\tType: "LayerElementUV"\n\t\t\t\tTypedIndex: 0\n\t\t\t}';
      if (c) { const j = c.index + c[0].length, resto = s.slice(j), corte = resto.search(/\n[ \t]*Layer:\s*[1-9]/), mia = corte < 0 ? resto : resto.slice(0, corte); s = s.slice(0, c.index) + blo + c[0] + (/"LayerElementUV"/.test(mia) ? "" : ref) + resto; }
      else s = s.slice(0, -1) + blo + `\n\t\tLayer: 0 {\n\t\t\tVersion: 100${ref}\n\t\t}\n\t}`;
      out += t.slice(fin, a) + s; fin = z;
    });
    return new Blob([bytesLatin(out + t.slice(fin))]);
  } };
}
