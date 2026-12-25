/* ==========================================================================
   OBEMSTAR · GENERADOR DE UVs (interfaz)
   Recuadro de modelado.html. Todo ocurre en el navegador del visitante:
   el modelo no se sube a ningún servidor.
   ========================================================================== */
const caja = document.getElementById("uv");
const $ = (s) => caja.querySelector(s);
const ver = new URL(import.meta.url).search;
const num = (n) => n.toLocaleString("es-ES");
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const MAX_MB = 200;

let estiloHecho = "estandar";
let obrero = null, visor = null, archivo = null, info = null, hecho = null, vez = 0;

$(".uv-sin").remove();
$(".uv-app").hidden = false;

function estado(texto, clase = "") { const e = $(".uv-estado"); e.className = "uv-estado sistema " + clase; e.textContent = texto; }
function fase(f) { caja.dataset.fase = f; $(".uv-hacer").textContent = f === "hecho" ? "Rehacer UVs" : "Hacer UVs"; }
function barra(f) { $(".uv-barra i").style.width = Math.round(f * 100) + "%"; }

function nuevoObrero() {
  if (obrero) obrero.terminate();
  obrero = new Worker(new URL("./uv-worker.js" + ver, import.meta.url), { type: "module" });
  obrero.onmessage = ({ data }) => recibir(data);
  obrero.onerror = (e) => { e.preventDefault(); fallo("No se ha podido arrancar el motor de UVs. Recarga la página o usa un navegador actualizado."); };
}

async function cargar(f) {
  if (!f) return;
  const ext = (f.name.split(".").pop() || "").toLowerCase();
  if (!["stl", "fbx", "obj"].includes(ext)) return fallo("Formato no admitido. Usa STL, FBX u OBJ.");
  if (f.size > MAX_MB * 1048576) return fallo(`El archivo pesa demasiado (máximo ${MAX_MB} MB).`);
  const mia = ++vez;
  archivo = f; info = hecho = null; fase("leyendo"); estado("LEYENDO " + f.name.toUpperCase() + "..."); barra(0);
  nuevoObrero();
  try { const buffer = await f.arrayBuffer(); if (mia === vez) obrero.postMessage({ tipo: "leer", nombre: f.name, buffer }, [buffer]); }
  catch (e) { if (mia === vez) fallo("No se ha podido leer el archivo."); }
}

function fallo(texto) { estado("ERROR: " + texto, "uv-error"); fase(info ? "listo" : "vacio"); }

async function recibir(d) {
  if (d.tipo === "error") return fallo(d.texto);
  if (d.tipo === "avance") { barra(d.f); return estado(d.texto + "... " + Math.round(d.f * 100) + "%"); }
  if (d.tipo === "leido") {
    info = d; const mia = vez;
    $(".uv-datos").innerHTML = [["ARCHIVO", esc(archivo.name)], ["OBJETOS", num(d.piezas.length)], ["POLÍGONOS", num(d.poligonos)], ["TRIÁNGULOS", num(d.triangulos)]].map(([a, b]) => `<li><span>${a}</span><span>${b}</span></li>`).join("");
    $(".uv-atlas").hidden = d.piezas.length < 2;
    fase("listo");
    estado(d.triangulos > 100000 ? "MODELO CARGADO. ES MUY DENSO: PUEDE TARDAR UN MINUTO O MÁS." : "MODELO CARGADO.");
    try { visor ||= (await import("./uv-visor.js" + ver)).crearVisor($(".uv-visor")); if (mia === vez) visor.modelo(d); }
    catch (e) { $(".uv-visor").classList.add("uv-sin-3d"); }
  }
  if (d.tipo === "hecho") {
    hecho = d; fase("hecho"); estado("UVs LISTAS.");
    const oc = d.atlas.map((a) => a.ocupacion), med = oc.reduce((a, b) => a + b, 0) / oc.length;
    $(".uv-datos").insertAdjacentHTML("beforeend", [["ISLAS", num(d.islas)], [d.atlas.length > 1 ? `TEXTURA USADA (MEDIA DE ${d.atlas.length})` : "TEXTURA USADA", Math.round(med * 100) + " %"], ["ESTIRÓN MEDIO", (d.estiron * 100).toLocaleString("es-ES", { maximumFractionDigits: 1 }) + " %"], ...(d.derecho === null ? [] : [["SUPERFICIE DEL DERECHO", Math.round(d.derecho * 100) + " %"]])].map(([a, b]) => `<li class="uv-res"><span>${a}</span><span>${b}</span></li>`).join(""));
    const s = $("#uv-mapa"); s.innerHTML = d.atlas.map((a) => `<option value="${a.grupo}">${esc(info.piezas[a.grupo]?.nombre || "")}</option>`).join("");
    s.hidden = d.atlas.length < 2;
    pintarMapa($(".uv-mapa canvas"), 1024, d.atlas[0].grupo, true);
    $(".uv-bajar").textContent = `Descargar ${info.extension.toUpperCase()} ›`;
    $(".uv-bajar-obj").hidden = !info.convertir; $(".uv-nota-stl").hidden = !info.convertir;
    if (visor) { visor.uvs(d); modo(estiloHecho === "pintado" ? "trazos" : "cuadros"); }
  }
  if (d.tipo === "archivo") { bajar(d.blob, d.nombre); estado("ARCHIVO GENERADO: " + d.nombre); }
}

function bajar(blob, nombre) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nombre;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

function pintarMapa(cv, T, grupo, relleno) {
  cv.width = cv.height = T; const c = cv.getContext("2d");
  c.clearRect(0, 0, T, T);
  if (relleno) {
    c.strokeStyle = "rgba(79,209,255,.14)"; c.beginPath(); for (let i = 1; i < 8; i++) { const p = i * T / 8; c.moveTo(p, 0); c.lineTo(p, T); c.moveTo(0, p); c.lineTo(T, p); } c.stroke();
    for (const p of hecho.piezas) { if (p.grupo !== grupo) continue;
      for (let k = 0; k < p.isla.length;) { const I = p.isla[k]; c.fillStyle = `hsl(${(I * 137.5) % 360} 65% 42%)`; c.beginPath();
        for (; k < p.isla.length && p.isla[k] === I; k += 3) { for (let j = 0; j < 3; j++) c[j ? "lineTo" : "moveTo"](p.uv[2 * (k + j)] * T, (1 - p.uv[2 * (k + j) + 1]) * T); c.closePath(); }
        c.fill(); } }
  }
  c.strokeStyle = relleno ? "rgba(2,6,4,.75)" : "#ffffff"; c.lineWidth = relleno ? 1 : T / 2048;
  for (const p of hecho.piezas) { if (p.grupo !== grupo) continue; const u = p.contorno;
    for (let f = 0; f < p.inicio.length - 1;) { c.beginPath();
      for (const fin = Math.min(f + 2000, p.inicio.length - 1); f < fin; f++) { for (let e = p.inicio[f]; e < p.inicio[f + 1]; e++) c[e > p.inicio[f] ? "lineTo" : "moveTo"](u[2 * e] * T, (1 - u[2 * e + 1]) * T); c.closePath(); }
      c.stroke(); } }
}

function modo(m) { if (visor) visor.modo(m); caja.querySelectorAll("[data-modo]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.modo === m)); }

/* ---------- eventos ---------- */
const entrada = $("#uv-archivo"), zona = $(".uv-zona");
entrada.addEventListener("change", () => { cargar(entrada.files[0]); entrada.value = ""; });
["dragenter", "dragover"].forEach((t) => caja.addEventListener(t, (e) => { e.preventDefault(); zona.classList.add("encima"); }));
["dragleave", "drop"].forEach((t) => caja.addEventListener(t, (e) => { e.preventDefault(); if (t === "drop" || !caja.contains(e.relatedTarget)) zona.classList.remove("encima"); }));
caja.addEventListener("drop", (e) => cargar(e.dataTransfer.files[0]));
$(".uv-hacer").addEventListener("click", () => {
  if (!info) return;
  caja.querySelectorAll(".uv-res").forEach((x) => x.remove());
  const T = Number($("#uv-textura").value);
  estiloHecho = $("#uv-estilo").value; const mano = estiloHecho === "pintado";
  fase("trabajando"); barra(0); estado("INICIANDO...");
  obrero.postMessage({ tipo: "hacer", op: { textura: T, estilo: estiloHecho, margen: Math.max(2, T / (mano ? 128 : 256)), calidad: $("#uv-cortes").value, porObjeto: info.piezas.length > 1 && $("#uv-reparto").value === "objeto" } });
});
$(".uv-cancelar").addEventListener("click", () => { const f = archivo; vez++; obrero.terminate(); obrero = null; if (f) cargar(f); });
$(".uv-bajar").addEventListener("click", () => obrero.postMessage({ tipo: "archivo" }));
$(".uv-bajar-obj").addEventListener("click", () => obrero.postMessage({ tipo: "archivo", formato: "obj" }));
$(".uv-plantilla").addEventListener("click", () => { const cv = document.createElement("canvas"); pintarMapa(cv, hecho.textura, grupoVisto(), false); cv.toBlob((b) => bajar(b, archivo.name.replace(/\.[^.]+$/, "") + "_UV_plantilla.png")); });
const verEstilo = () => { const m = $("#uv-estilo").value === "pintado"; $(".uv-nota-mano").hidden = !m; $(".uv-cortes").hidden = m; };
$("#uv-estilo").addEventListener("change", verEstilo); verEstilo();
const grupoVisto = () => Number($("#uv-mapa").value || hecho.atlas[0].grupo);
$("#uv-mapa").addEventListener("change", () => pintarMapa($(".uv-mapa canvas"), 1024, grupoVisto(), true));
caja.querySelectorAll("[data-modo]").forEach((b) => b.addEventListener("click", () => modo(b.dataset.modo)));
