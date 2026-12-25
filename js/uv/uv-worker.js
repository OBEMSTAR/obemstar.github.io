/* OBEMSTAR · Trabajo pesado en segundo plano, para que la web no se congele. */
import { leer } from "./uv-formatos.js?v=20261225c";
import { construirMalla, hacerUVs } from "./uv-motor.js?v=20261225c";

const MAX_TRI = 500000;
let modelo = null, malla = null, nombre = "", res = null;

self.onmessage = async ({ data: d }) => {
  try {
    if (d.tipo === "leer") {
      nombre = d.nombre; res = null;
      modelo = leer(nombre, d.buffer);
      malla = construirMalla(modelo.piezas);
      const tri = malla.tri.length / 3;
      if (!tri) throw new Error("El modelo no tiene caras con superficie.");
      if (tri > MAX_TRI) throw new Error(`El modelo tiene ${tri.toLocaleString("es-ES")} triángulos y el máximo es ${MAX_TRI.toLocaleString("es-ES")}. Para videojuegos conviene reducirlo antes (Decimate o retopología).`);
      const piezas = modelo.piezas.map((p, i) => { // triángulos sueltos para la vista previa
        const t = malla.triPorPieza[i], pos = new Float32Array(3 * t.length), e = p.escala || 1;
        for (let k = 0; k < t.length; k++) { const v = 3 * p.vert[t[k]]; for (let j = 0; j < 3; j++) pos[3 * k + j] = p.pos[v + j] / e; }
        return { nombre: p.nombre, pos, matriz: p.matriz || null };
      });
      self.postMessage({ tipo: "leido", piezas, zArriba: !!modelo.zArriba, convertir: !!modelo.convertir, extension: modelo.extension, poligonos: malla.nCaras, triangulos: tri }, piezas.map((p) => p.pos.buffer));
    } else if (d.tipo === "hacer") {
      modelo.piezas.forEach((p, i) => { p.grupo = d.op.porObjeto ? i : 0; });
      const z = modelo.zArriba, fila = (m, f, s) => { const v = m ? [m[f] * s, m[4 + f] * s, m[8 + f] * s] : [0, 1, 2].map((k) => (k === f ? s : 0)), l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
      for (const p of modelo.piezas) { p.arriba = fila(p.matriz, z ? 2 : 1, 1); p.frente = z ? fila(p.matriz, 1, -1) : fila(p.matriz, 2, 1); }
      let ult = 0;
      res = hacerUVs(modelo.piezas, { ...d.op, malla }, (texto, f) => { const t = Date.now(); if (t - ult > 80 || f === 1) { ult = t; self.postMessage({ tipo: "avance", texto, f }); } });
      const piezas = res.piezas.map((r, i) => {
        const t = res.tri[i], uv = new Float32Array(2 * t.length), isla = new Uint32Array(t.length);
        for (let k = 0; k < t.length; k++) { uv[2 * k] = r.uv[2 * t[k]]; uv[2 * k + 1] = r.uv[2 * t[k] + 1]; isla[k] = r.isla[t[k]]; }
        return { uv, isla, contorno: Float32Array.from(r.uv), inicio: modelo.piezas[i].inicio, grupo: modelo.piezas[i].grupo };
      });
      self.postMessage({ tipo: "hecho", piezas, atlas: res.atlas, islas: res.islas, estiron: res.estiron, derecho: res.derecho, textura: res.textura });
    } else if (d.tipo === "archivo") {
      const ext = d.formato || modelo.extension;
      self.postMessage({ tipo: "archivo", nombre: nombre.replace(/\.[^.]+$/, "") + "_UV." + ext, blob: modelo.escribir(res.piezas, ext) });
    }
  } catch (e) {
    const memoria = e instanceof RangeError || /memory|allocation/i.test(e.message || "");
    self.postMessage({ tipo: "error", fase: d.tipo, texto: memoria ? "El navegador se ha quedado sin memoria con este modelo. Prueba en un ordenador o reduce la malla." : e.message || String(e) });
  }
};
