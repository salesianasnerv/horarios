// Parte pública: Hoy (avisos, sustituciones, ahora y recreos), Horarios, Sábana, Sustituciones y Recreos.
import * as D from './data.js';
import {
  DIAS, TIPOS, LECTIVAS, CATEGORIAS, indices, hoyISO, diaSemana, sumarDias, fechaLarga, tramoActual,
  estadoOcupacion, ocupacionesDe, ausenteEn, ausenciasDelDia, sustitutoLargo, avisosDelDia, ocExtra, TIPOS_EXTRA, estadoCob
} from './logic.js';
import { $, $$, esc, svg, activarImpresion, horarioSemanal, bloqueOcupacion, nombreGrupos, corto, nombre, nombreMateria, opcionesDocentes, opcionesGrupos, modal, tablaSustituciones, lugarDe, quienFaltaCob } from './ui.js';

let db, ix;
const estado = { vista: 'hoy', fecha: hoyISO(), tramo: '', tipo: 'docente', id: '', sabDia: 0, sabModo: 'docentes', susFecha: hoyISO() };
const VISTAS = ['hoy', 'sustituciones', 'profesorado', 'grupos', 'recreos', 'apoyos', 'sabana'];
const DE_HORARIOS = ['profesorado', 'grupos', 'recreos', 'apoyos'];

async function cargar() {
  db = await D.cargarCurso();
  ix = indices(db);
  $('#curso').textContent = db.curso ? `Curso ${db.curso.nombre}` : '';
}

/* ---------- Navegación ---------- */
function leerHash() {
  let [v, a, b] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  if (v === 'ahora') v = 'hoy';
  if (v === 'horarios') { v = a === 'grupo' ? 'grupos' : 'profesorado'; a = b; } // direcciones antiguas
  if (VISTAS.includes(v)) estado.vista = v;
  if (v === 'sustituciones' && /^\d{4}-\d{2}-\d{2}$/.test(a || '')) estado.susFecha = a; // enlace del mensaje de Teams
  if (v === 'profesorado' || v === 'grupos') {
    const tipo = v === 'grupos' ? 'grupo' : 'docente';
    if (estado.tipo !== tipo) estado.id = '';
    estado.tipo = tipo;
    if (a) estado.id = a;
  }
}
function irA(v, extra = '') {
  if (v === 'profesorado' || v === 'grupos') {
    const tipo = v === 'grupos' ? 'grupo' : 'docente';
    if (estado.tipo !== tipo) { estado.tipo = tipo; estado.id = ''; }
  }
  const h = '#/' + v + (extra ? '/' + extra : '');
  if (location.hash !== h) history.replaceState(null, '', h);
  estado.vista = v; pintar();
}
function pintar() {
  $$('#tabs [data-v]').forEach(b => b.classList.toggle(b.closest('.desplegable') ? 'activo' : 'activa', b.dataset.v === estado.vista));
  $('#tabs [data-menu]').classList.toggle('activa', DE_HORARIOS.includes(estado.vista));
  $$('#tabs .menu-g').forEach(m => m.classList.remove('abierto'));
  if (!db.curso || !ix.tramos.length) { $('#vista').innerHTML = '<p class="vacio">Todavía no se han publicado los horarios de este curso.</p>'; return; }
  ({ hoy: vHoy, profesorado: vHorarios, grupos: vHorarios, sabana: vSabana, sustituciones: vSustituciones, recreos: vRecreos, apoyos: vApoyos })[estado.vista]();
}

const hue = m => { let h = 0; for (const ch of m || '') h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
const aulaDe = o => o.aula || ix.grp[(o.grupos || [])[0]]?.aula || '';

/* =====================================================================
   HOY
   ===================================================================== */
let reloj = null;
function vHoy() {
  const v = $('#vista');
  const fecha = estado.fecha, dia = diaSemana(fecha);
  const esHoy = fecha === hoyISO();
  const avisos = avisosDelDia(db, fecha);
  // Ausencias del listado + otras necesidades (otra etapa o evento)
  const nAus = new Set([...ausenciasDelDia(db, fecha).filter(a => !sustitutoLargo(a, fecha)).map(a => a.docente_id),
    ...(dia ? db.coberturas.filter(c => c.fecha === fecha && c.extra).map(c => 'x:' + quienFaltaCob(ix, c)) : [])]).size;
  const nLargas = ausenciasDelDia(db, fecha).filter(a => sustitutoLargo(a, fecha)).length;

  let html = `<div class="panel hoy-cab">
    <div class="reloj"><span class="hora" id="hora"></span><span class="tramo-act">${esc(fechaLarga(fecha))}</span>
      ${esHoy ? '' : '<span class="chip naranja">No es hoy</span>'}</div>
    <div class="barra" style="margin:10px 0 0">
      <button class="btn" id="h-ant" aria-label="Día anterior">‹</button>
      <input type="date" id="h-fecha" value="${fecha}" aria-label="Fecha">
      <button class="btn" id="h-sig" aria-label="Día siguiente">›</button>
      ${esHoy ? '' : '<button class="btn" id="h-hoy">Volver a hoy</button>'}
      <span class="sep"></span>
      <nav class="saltos" aria-label="Ir a">
        <a href="#s-avisos" class="chip ${avisos.length ? 'rojo' : ''}">Avisos${avisos.length ? ` (${avisos.length})` : ''}</a>
        <a href="#s-sust" class="chip ${nAus ? 'naranja' : ''}">Sustituciones${nAus ? ` (${nAus})` : ''}</a>
        <a href="#s-ahora" class="chip azul">Ahora</a>
        <a href="#s-donde" class="chip morado">¿Dónde está…?</a>
        <a href="#s-recreos" class="chip verde">Recreos</a>
      </nav>
    </div></div>`;

  if (!dia) {
    v.innerHTML = html + `<div class="panel"><p class="vacio">Ese día es fin de semana: no hay clases.</p></div>`;
    enlazarHoy(); return;
  }

  // Cada apartado es plegable y empieza cerrado; lo que se abra a mano se respeta mientras se navega.
  const cobs = db.coberturas.filter(c => c.fecha === fecha);
  const pendientes = nAus ? contarPendientes(fecha) : 0;
  const tr = tramoActual(ix.tramos);
  const enRecreo = esHoy && tr.estado === 'en_curso' && !tr.tramo.lectivo;

  html += plegable('s-avisos', 'Avisos', 'rojo',
    avisos.length ? `<span class="chip rojo">${avisos.length} ${avisos.length === 1 ? 'aviso' : 'avisos'}</span>` : '<span class="chip">Sin avisos</span>',
    avisos.length > 0,
    avisos.length
      ? `<ul class="lista avisos">${avisos.map(a => `<li class="${a.importante ? 'importante' : ''}"><span>${a.importante ? '<b>Importante · </b>' : ''}${esc(a.texto)}</span></li>`).join('')}</ul>`
      : '<p class="muted small" style="margin:0">No hay avisos para este día.</p>');

  html += plegable('s-sust', 'Sustituciones', 'naranja',
    (nAus ? `<span class="chip naranja">${nAus} ${nAus === 1 ? 'ausencia' : 'ausencias'}</span>${pendientes ? `<span class="chip rojo">${pendientes} sin cubrir</span>` : cobs.length ? '<span class="chip verde">Todo cubierto</span>' : ''}` : '<span class="chip">Nada que cubrir</span>') + (nLargas ? `<span class="chip morado">${nLargas} con sustituto/a</span>` : ''),
    nAus > 0,
    `<div class="barra no-imprimir" style="justify-content:flex-end;margin:0 0 6px"><button class="btn mini" data-imprimir data-titulo="Parte de sustituciones" data-sub="${esc(fechaLarga(fecha))}">${svg('imprimir')} Imprimir</button></div>${tablaSustituciones(db, ix, fecha)}`);

  html += plegable('s-ahora', 'Ahora', 'azul', fueraDeJornada(fecha) ? '<span class="chip">Fuera del horario lectivo</span>' : `<span class="chip azul">${esc(tr.tramo?.etiqueta || '')}</span>`, true,
    `<div id="s-ahora-cuerpo">${seccionAhora(fecha, dia)}</div>`, 'sin-panel');

  html += plegable('s-donde', '¿Dónde está…?', 'morado', '', false, seccionDonde());

  html += plegable('s-recreos', `Recreo · ${esc(DIAS[dia - 1].toLowerCase())}`, 'verde', enRecreo ? '<span class="chip verde">Ahora</span>' : '', enRecreo,
    recreosDelDia(dia, fecha));

  v.innerHTML = html;
  enlazarHoy();
}

function enlazarHoy() {
  const tic = () => { const h = $('#hora'); if (h) h.textContent = new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }); };
  tic();
  clearInterval(reloj);
  const clave = () => { const t = tramoActual(ix.tramos); return `${t.tramo?.id}|${t.estado}`; };
  let ultimo = clave();
  reloj = setInterval(() => {
    if (estado.vista !== 'hoy') return clearInterval(reloj);
    tic();
    const k = clave();
    // Al cambiar de tramo (o al empezar o acabar la jornada) se repinta «Hoy» sin mover la página.
    if (k !== ultimo && !estado.tramo) { ultimo = k; const y = scrollY; vHoy(); scrollTo(0, y); }
  }, 20000);
  const ir = f => { estado.fecha = f; estado.tramo = ''; vHoy(); };
  $('#h-fecha').onchange = e => ir(e.target.value || hoyISO());
  $('#h-ant').onclick = () => ir(sumarDias(estado.fecha, -1));
  $('#h-sig').onclick = () => ir(sumarDias(estado.fecha, 1));
  const h = $('#h-hoy'); if (h) h.onclick = () => ir(hoyISO());
  $$('.saltos a').forEach(a => a.onclick = e => {
    e.preventDefault();
    const s = document.querySelector(a.getAttribute('href'));
    if (s) { s.open = true; plegados[s.id] = true; s.scrollIntoView({ behavior: 'smooth' }); }
  });
  $$('details.plegable').forEach(d => d.addEventListener('toggle', () => { plegados[d.id] = d.open; }));
  enlazarAhora();
  enlazarDonde();
}

// Estado abierto/cerrado elegido a mano (se mantiene mientras se navega por la página).
const plegados = {};
// Todos empiezan plegados; los que tienen algo se resaltan con un borde de color.
function plegable(id, titulo, color, chips, tieneAlgo, cuerpo, extra = '') {
  const abierto = id in plegados ? plegados[id] : false;
  return `<details class="panel plegable ${extra} ${tieneAlgo && id !== 's-ahora' ? 'resaltar r-' + color : ''}" id="${id}" ${abierto ? 'open' : ''}>
    <summary><h2 class="${color}">${titulo}</h2><span class="chips">${chips}</span><span class="flechita" aria-hidden="true"></span></summary>
    <div class="plegable-cuerpo">${cuerpo}</div></details>`;
}
function contarPendientes(fecha) {
  const dia = diaSemana(fecha); let n = 0;
  const cobs = db.coberturas.filter(c => c.fecha === fecha);
  for (const o of db.ocupaciones) if (o.dia === dia && LECTIVAS.has(o.tipo) && estadoOcupacion(db, o, fecha, cobs).estado === 'sin_cubrir') n++;
  return n + cobs.filter(c => c.extra && !c.sustituto_id && !c.vigila?.docente_id).length;
}

/* ---------- Ahora: clases, dónde está y profesorado fuera de aula ---------- */
// ¿Estamos fuera de la jornada? (solo cuenta para hoy y si no se ha elegido un tramo a mano)
function fueraDeJornada(fecha) {
  if (fecha !== hoyISO()) return false;
  const ta = tramoActual(ix.tramos);
  return ta.estado === 'terminado' || (ta.estado === 'siguiente' && ta.tramo === ix.tramos[0]);
}

function seccionAhora(fecha, dia) {
  const auto = !estado.tramo && fecha === hoyISO();
  const ta = tramoActual(ix.tramos);
  const tramo = estado.tramo ? ix.tramo[estado.tramo] : ta.tramo;
  const etiqueta = auto ? (ta.estado === 'en_curso' ? 'En curso' : 'Siguiente') : 'Seleccionado';
  const cobs = db.coberturas.filter(c => c.fecha === fecha);
  const selector = `<select id="a-tramo" aria-label="Tramo"><option value="">${fueraDeJornada(fecha) ? 'Elige un tramo…' : 'Tramo actual'}</option>${ix.tramos.map(t =>
      `<option value="${t.id}" ${t.id === estado.tramo ? 'selected' : ''}>${esc(t.etiqueta)} (${esc(t.inicio)}–${esc(t.fin)})</option>`).join('')}</select>`;
  // Fuera del horario lectivo (antes de la 1ª o después de la última) no se muestra ninguna hora.
  if (!estado.tramo && fueraDeJornada(fecha)) {
    const lista = ix.tramos;
    return `<div class="panel"><div class="barra" style="margin-bottom:10px"><span class="tramo-act">Fuera del horario lectivo</span>
      <span class="chip">${ta.estado === 'terminado' ? 'La jornada ha terminado' : `Empieza a las ${esc(lista[0]?.inicio || '')}`}</span>
      <span class="sep"></span>${selector}</div>
      <p class="muted small" style="margin:0">El horario lectivo es de ${esc(lista[0]?.inicio || '')} a ${esc(lista[lista.length - 1]?.fin || '')}. Elige un tramo para ver qué pasa a esa hora.</p></div>`;
  }

  const cab = `<div class="barra" style="margin-bottom:10px">
    <span class="tramo-act">${esc(tramo.etiqueta)} · ${esc(tramo.inicio)}–${esc(tramo.fin)}</span><span class="chip azul">${etiqueta}</span>
    <span class="sep"></span>${selector}</div>`;

  let clases;
  if (!tramo.lectivo) {
    clases = `<p class="muted">Es la hora del recreo. <a href="#s-recreos" class="ir-recreos">Ver quién vigila cada zona</a>.</p>`;
  } else {
    let alertas = 0;
    const tarjetas = ix.grupos.map(g => {
      const enGrupo = db.ocupaciones.filter(o => o.dia === dia && o.tramo_id === tramo.id && (o.grupos || []).includes(g.id));
      const ocs = enGrupo.filter(o => LECTIVAS.has(o.tipo));
      // Otras necesidades (otra etapa o evento) en este grupo y tramo
      const extras = cobs.filter(c => c.extra && c.tramo_id === tramo.id && (c.extra.grupos || []).includes(g.id));
      if (extras.length && !ocs.length) ocs.push(...extras.map(c => ({ ...ocExtra(c), materia: c.extra.materia || TIPOS_EXTRA[c.extra.tipo], cob: c })));
      const apoyos = enGrupo.filter(o => o.tipo === 'apoyo' && !ausenteEn(db, o.docente_id, fecha, tramo.id) &&
        !cobs.some(c => c.tramo_id === tramo.id && c.sustituto_id === o.docente_id));
      if (!ocs.length) return `<div class="tarjeta-g"><h4>${esc(g.nombre)}</h4><span class="muted small">Sin clase</span></div>`;
      let alerta = false;
      const filas = ocs.map(o => {
        const e = o.cob ? { estado: estadoCob(o.cob), docente_id: o.cob.sustituto_id, cobertura: o.cob }
          : estadoOcupacion(db, o, fecha, cobs);
        const falta = o.cob ? quienFaltaCob(ix, o.cob) : `falta ${corto(ix, e.ausente_id)}`;
        let extra = '', quien = corto(ix, o.docente_id);
        if (e.estado === 'sustituto_largo') { quien = corto(ix, e.docente_id); extra = `<span class="d">sustituye a ${esc(corto(ix, o.docente_id))}</span>`; }
        else if (e.estado === 'cubierta') { extra = `<span class="sus ok">Sustituye: ${esc(corto(ix, e.docente_id))}</span><span class="d">${esc(falta)}</span>`; quien = ''; }
        else if (e.estado === 'vigilada') { const v = e.cobertura.vigila; extra = `<span class="sus ok">Vigila: ${esc(corto(ix, v.docente_id))}${v.aula ? ` (aula ${esc(v.aula)})` : ''}</span><span class="d">${esc(falta)}</span>`; quien = ''; }
        else if (e.estado === 'sin_cubrir') { alerta = true; extra = `<span class="sus">Sin cubrir · ${esc(falta)}</span>`; quien = ''; }
        const aula = aulaDe(o);
        return `<div class="oc t-clase mat" style="--h:${hue(o.materia)}"><span class="m" title="${esc(nombreMateria(ix, o.materia, o.grupos))}">${esc(o.materia)}</span>
          <div class="g">${[quien, o.subgrupo, aula ? 'Aula ' + aula : ''].filter(Boolean).map(esc).join(' · ')}</div>${extra}</div>`;
      }).join('');
      if (alerta) alertas++;
      const ap = apoyos.length ? `<div class="small apoyo-en">Apoyo: ${apoyos.map(o => esc(corto(ix, o.docente_id))).join(', ')}</div>` : '';
      return `<div class="tarjeta-g ${alerta ? 'alerta' : ''}"><h4>${esc(g.nombre)}</h4>${filas}${ap}</div>`;
    }).join('');
    clases = `<h3 style="margin-top:0">Clases ${alertas ? `<span class="chip rojo">${alertas} sin cubrir</span>` : ''}</h3><div class="grupos-ahora">${tarjetas}</div>`;
  }

  let fuera = '';
  if (tramo.lectivo) {
    const grupos = {};
    for (const d of ix.docentes) {
      if (d.activo === false) continue;
      if (ausenteEn(db, d.id, fecha, tramo.id)) continue;
      const delDia = ocupacionesDe(db, d.id, fecha, dia);
      const aqui = delDia.filter(o => o.tramo_id === tramo.id);
      if (aqui.some(o => LECTIVAS.has(o.tipo))) continue;
      if (cobs.some(c => c.tramo_id === tramo.id && c.sustituto_id === d.id)) continue;
      const o = aqui[0];
      if (!o) { if (delDia.length) (grupos.libre = grupos.libre || []).push({ d, det: '' }); continue; } // hora libre: tiene clase otras horas del día
      const cat = o.tipo;
      let det = o?.detalle || '';
      if (o?.tipo === 'apoyo') det = (o.grupos || []).length ? `en ${nombreGrupos(ix, o.grupos)}${aulaDe(o) ? ' · Aula ' + aulaDe(o) : ''}${materiaApoyo(o)}` : (det || 'clase sin indicar');
      (grupos[cat] = grupos[cat] || []).push({ d, det });
    }
    const orden = ['no_lectiva', 'guardia', 'apoyo', 'coordinacion', 'otro', 'libre'];
    fuera = `<div class="panel"><h2 class="naranja">Profesorado fuera de aula</h2>${orden.filter(k => grupos[k]).map(k => `<h3>${esc(k === 'libre' ? 'Hora libre' : CATEGORIAS[k])}</h3><ul class="lista">${grupos[k].map(x =>
      `<li><span>${esc(x.d.corto || x.d.nombre)}</span><span class="d">${esc(x.det)}</span></li>`).join('')}</ul>`).join('') || '<p class="muted small">Nadie fuera de aula en este tramo.</p>'}</div>`;
  }

  return `<div class="cols">
    <div class="panel">${cab}${clases}</div>
    <div>
      <div class="panel"><h2 class="morado">¿Dónde está…?</h2>
        <select id="a-busca" style="width:100%">${opcionesDocentes(ix, '', { vacio: 'Elige a un compañero/a', soloActivos: true })}</select>
        <div id="a-res" style="margin-top:10px"></div></div>
      ${fuera}
    </div></div>`;
}
// «3º ESO B Inglés» → « · Inglés» (la materia del apoyo, si viene en el detalle)
function materiaApoyo(o) {
  const m = (o.detalle || '').replace(/^(PT\s*)?\d\s*º\s*(ESO|Bach\.?)\s*[AB](\s*\/\s*[AB])?[.\s/]*/i, '').trim();
  return m ? ` · ${m}` : '';
}

function refrescarAhora() {
  const s = $('#s-ahora-cuerpo'); if (!s) return;
  s.innerHTML = seccionAhora(estado.fecha, diaSemana(estado.fecha));
  enlazarAhora();
}
function enlazarAhora() {
  const sel = $('#a-tramo'); if (sel) sel.onchange = e => { estado.tramo = e.target.value; refrescarAhora(); };
  const ir = $('.ir-recreos'); if (ir) ir.onclick = e => { e.preventDefault(); const r = $('#s-recreos'); r.open = true; plegados['s-recreos'] = true; r.scrollIntoView({ behavior: 'smooth' }); };
  const b = $('#a-busca');
  if (b) b.onchange = e => { const id = e.target.value; $('#a-res').innerHTML = id ? dondeEsta(id) : ''; };
}

/* ---------- ¿Dónde está…? como apartado propio, con su propio tramo ---------- */
// Lo elegido se mantiene al repintar «Hoy» (cambio de tramo, de día…).
const donde = { id: '', fecha: '', tramo: '' };
function seccionDonde() {
  return `<div class="barra" style="margin-bottom:10px">
      <input type="date" id="d-fecha" value="${donde.fecha || estado.fecha}" aria-label="Día">
      <select id="d-busca" style="flex:1;min-width:200px">${opcionesDocentes(ix, donde.id, { vacio: 'Elige a un compañero/a', soloActivos: true })}</select>
      <select id="d-tramo" aria-label="Tramo"><option value="">Tramo actual</option>${ix.tramos.map(t =>
        `<option value="${t.id}" ${t.id === donde.tramo ? 'selected' : ''}>${esc(t.etiqueta)} (${esc(t.inicio)}–${esc(t.fin)})</option>`).join('')}</select></div>
    <div id="d-res">${resultadoDonde()}</div>`;
}
function resultadoDonde() {
  if (!donde.id) return '';
  const fecha = donde.fecha || estado.fecha;
  if (!diaSemana(fecha)) return '<p class="muted small">Ese día es fin de semana: no hay clases.</p>';
  return dondeEsta(donde.id, donde.tramo, fecha);
}
function enlazarDonde() {
  const pinta = () => { $('#d-res').innerHTML = resultadoDonde(); };
  const f = $('#d-fecha'); if (f) f.onchange = e => { donde.fecha = e.target.value; pinta(); };
  const b = $('#d-busca'); if (b) b.onchange = e => { donde.id = e.target.value; pinta(); };
  const t = $('#d-tramo'); if (t) t.onchange = e => { donde.tramo = e.target.value; pinta(); };
}

function dondeEsta(id, tramoId = estado.tramo, fecha = estado.fecha) {
  const dia = diaSemana(fecha);
  const tramo = tramoId ? ix.tramo[tramoId] : tramoActual(ix.tramos).tramo;
  const aus = ausenteEn(db, id, fecha, tramo.id);
  if (aus) {
    const sl = sustitutoLargo(aus, fecha);
    return `<div class="aviso error">Ausente${sl ? ` · le sustituye ${esc(nombre(ix, sl))}` : ''}.</div>`;
  }
  const cob = db.coberturas.find(c => c.fecha === fecha && c.tramo_id === tramo.id && c.sustituto_id === id);
  if (cob) {
    const o = cob.extra ? ocExtra(cob) : ix.oc[cob.ocupacion_id];
    const aula = o ? aulaDe(o) : '', lugar = lugarDe(ix, o);
    const mat = o?.materia ? ' · ' + esc(nombreMateria(ix, o.materia, o.grupos)) : '';
    const quien = cob.extra?.tipo === 'evento' ? ` (${esc(quienFaltaCob(ix, cob))})` : `, a ${esc(quienFaltaCob(ix, cob))}`;
    return `<div class="aviso info">Sustituyendo${lugar ? ` en <b>${esc(lugar)}</b>` : ''}${aula ? ` (aula ${esc(aula)})` : ''}${mat}${quien}.</div>`;
  }
  const aqui = ocupacionesDe(db, id, fecha, dia).filter(o => o.tramo_id === tramo.id);
  // Además de su clase, vigila otra cercana que no tiene sustituto
  const vig = db.coberturas.filter(c => c.fecha === fecha && c.tramo_id === tramo.id && c.vigila?.docente_id === id).map(c => {
    const o = c.extra ? ocExtra(c) : ix.oc[c.ocupacion_id];
    return `<div class="aviso info" style="margin-top:8px">Vigila también${lugarDe(ix, o) ? ` <b>${esc(lugarDe(ix, o))}</b>` : ' otra clase'} (falta ${esc(quienFaltaCob(ix, c))})${c.vigila.aula ? ` desde el aula ${esc(c.vigila.aula)}` : ''}.</div>`;
  }).join('');
  if (aqui.length) return vig + aqui.map(o => bloqueOcupacion(ix, o, { vista: 'docente', extra: aulaDe(o) ? `<div class="g">Aula ${esc(aulaDe(o))}</div>` : '' })).join('') +
    `<p class="small" style="margin:8px 0 0"><a href="#/profesorado/${id}">Ver su horario completo</a></p>`;
  if (!tramo.lectivo) {
    const r = db.turnos_recreo.filter(t => t.dia === dia && t.docente_id === id);
    if (r.length) return r.map(t => `<div class="oc t-otro"><span class="m">Recreo</span><div class="g">${esc(ix.zona[t.zona_id]?.patio)} · ${esc(ix.zona[t.zona_id]?.nombre)}</div></div>`).join('');
  }
  return `<p class="muted small">Sin ocupación en este tramo. <a href="#/profesorado/${id}">Ver horario</a></p>`;
}

/* ---------- Recreos: ESO y Bachillerato por separado ---------- */
const esBach = patio => /bach/i.test(patio || '');
function patios() {
  const zonas = [...db.zonas_recreo].sort((a, b) => a.orden - b.orden);
  const lista = [];
  for (const z of zonas) {
    let p = lista.find(x => x.nombre === z.patio);
    if (!p) lista.push(p = { nombre: z.patio, zonas: [] });
    p.zonas.push(z);
  }
  return lista;
}
function recreosDelDia(dia, fecha) {
  const recreo = ix.tramos.find(x => !x.lectivo)?.id;
  return `<div class="patios">${patios().map(p => `<div class="patio ${esBach(p.nombre) ? 'bach' : 'eso'}">
    <h3 class="patio-t">${esc(p.nombre)}</h3><ul class="lista">${p.zonas.map(z => {
      const ts = db.turnos_recreo.filter(t => t.zona_id === z.id && t.dia === dia);
      const nombres = ts.map(t => {
        const aus = ausenteEn(db, t.docente_id, fecha, recreo);
        const sl = aus && sustitutoLargo(aus, fecha);
        if (sl) return `<span class="chip ${esBach(p.nombre) ? 'verde' : 'azul'}" title="Sustituye a ${esc(nombre(ix, t.docente_id))}">${esc(corto(ix, sl))} (por ${esc(corto(ix, t.docente_id))})</span>`;
        return `<span class="chip ${aus ? 'rojo' : esBach(p.nombre) ? 'verde' : 'azul'}" title="${esc(t.nota || '')}">${esc(corto(ix, t.docente_id))}${aus ? ' · ausente' : ''}${t.nota ? ' *' : ''}</span>`;
      }).join(' ');
      return `<li style="align-items:flex-start"><span><b>${esc(z.nombre)}</b>${botonInfo(z)}</span><span class="chips" style="justify-content:flex-end">${nombres || '<span class="d">—</span>'}</span></li>`;
    }).join('')}</ul></div>`).join('')}</div>`;
}

function botonInfo(z) {
  return z.descripcion ? `<button class="info-btn" data-info="${z.id}" title="${esc(z.descripcion)}" aria-label="Qué implica esta zona">i</button>` : '';
}
// Al pulsar la «i» de una zona se muestran sus indicaciones.
document.addEventListener('click', e => {
  const b = e.target.closest('[data-info]');
  if (!b) return;
  const z = ix.zona[b.dataset.info];
  modal({ titulo: z.nombre, contenido: `<p class="muted small" style="margin:0">${esc(z.patio)}</p><p style="margin:0">${esc(z.descripcion)}</p>`, botones: [], cancelar: 'Cerrar' });
});

/* ---------- HORARIOS ---------- */
function vHorarios() {
  const v = $('#vista');
  if (!estado.id) estado.id = estado.tipo === 'docente' ? (ix.alfabetico.find(d => d.activo !== false)?.id || '') : (ix.grupos[0]?.id || '');
  const opciones = estado.tipo === 'docente'
    ? ix.alfabetico.filter(d => d.activo !== false).map(d => `<option value="${d.id}" ${d.id === estado.id ? 'selected' : ''}>${esc(d.nombre)}</option>`).join('')
    : opcionesGrupos(ix, estado.id);
  const hoy = hoyISO();
  let nota = '';
  if (estado.tipo === 'docente') {
    const a = db.ausencias.find(x => x.docente_id === estado.id && sustitutoLargo(x, hoy));
    if (a) nota = `<div class="aviso">Actualmente le sustituye <b>${esc(nombre(ix, a.sustituto_id))}</b>.</div>`;
    const b = db.ausencias.find(x => x.sustituto_id === estado.id && sustitutoLargo(x, hoy));
    if (b) nota = `<div class="aviso info">Sustituye a <b>${esc(nombre(ix, b.docente_id))}</b>: se muestra su horario.</div>`;
  } else {
    const g = ix.grp[estado.id];
    if (g?.tutor_id) nota = `<p class="sub">Tutoría: ${esc(nombre(ix, g.tutor_id))}</p>`;
  }
  const titulo = estado.tipo === 'docente' ? nombre(ix, estado.id) : ix.grp[estado.id]?.nombre;
  v.innerHTML = `<div class="panel">
    <div class="barra">
      <select id="h-sel" aria-label="Elegir">${opciones}</select>
      <span class="sep"></span>
      <button class="btn" data-imprimir data-sub="${estado.tipo === 'docente' ? 'Horario del profesor/a' : 'Horario del grupo'}">${svg('imprimir')} Imprimir</button>
    </div>
    <h2>${esc(titulo || '')}</h2>${nota}
    ${horarioSemanal(db, ix, { tipo: estado.tipo, id: estado.id, fecha: hoy })}
  </div>`;
  $('#h-sel').onchange = e => { estado.id = e.target.value; irA(estado.vista, estado.id); };
}

/* ---------- SÁBANA ---------- */
function vSabana() {
  const v = $('#vista');
  const hoy = hoyISO();
  const dia = estado.sabDia || diaSemana(hoy) || 1;
  const ta = diaSemana(hoy) === dia ? tramoActual(ix.tramos) : null;
  const actual = ta && ta.estado === 'en_curso' ? ta.tramo.id : '';
  const cab = ix.tramos.map(t => `<th class="${t.id === actual ? 'actual' : ''}">${esc(t.etiqueta)}<br><span style="font-weight:400">${esc(t.inicio)}</span></th>`).join('');
  let filas = '';
  const recreo = ix.tramos.find(t => !t.lectivo);
  if (estado.sabModo === 'docentes') {
    for (const d of ix.docentes) {
      if (d.activo === false) continue;
      const ocs = ocupacionesDe(db, d.id, hoy, dia);
      const turnos = db.turnos_recreo.filter(t => t.docente_id === d.id && t.dia === dia);
      const largo = db.ausencias.find(x => x.docente_id === d.id && sustitutoLargo(x, hoy));
      if (largo) continue; // se muestra en la fila de quien le sustituye
      if (!ocs.length && !turnos.length) continue;
      const her = db.ausencias.find(x => x.sustituto_id === d.id && sustitutoLargo(x, hoy));
      filas += `<tr><th>${esc(d.corto || d.nombre)}${her ? `<br><span class="muted small">(por ${esc(corto(ix, her.docente_id))})</span>` : ''}</th>` + ix.tramos.map(t => {
        let c = ocs.filter(o => o.tramo_id === t.id).map(o => bloqueOcupacion(ix, o, { vista: 'docente' })).join('');
        if (!t.lectivo) c += turnos.map(x => `<div class="oc t-otro"><span class="m">${esc(ix.zona[x.zona_id]?.nombre || 'Recreo')}</span></div>`).join('');
        return `<td class="${t.id === actual ? 'actual' : ''}">${c}</td>`;
      }).join('') + '</tr>';
    }
  } else {
    for (const g of ix.grupos) {
      filas += `<tr><th>${esc(g.nombre)}</th>` + ix.tramos.map(t => {
        const c = db.ocupaciones.filter(o => o.dia === dia && o.tramo_id === t.id && (o.grupos || []).includes(g.id)).map(o => {
          const a = db.ausencias.find(x => x.docente_id === o.docente_id && sustitutoLargo(x, hoy));
          return bloqueOcupacion(ix, { ...o, efectivo_id: a ? a.sustituto_id : o.docente_id }, { vista: 'grupo' });
        }).join('');
        return `<td class="${t.id === actual ? 'actual' : ''}">${c}</td>`;
      }).join('') + '</tr>';
    }
  }
  v.innerHTML = `<div class="panel">
    <div class="barra">
      <div class="seg" id="s-dia">${DIAS.map((d, i) => `<button data-d="${i + 1}" class="${i + 1 === dia ? 'activa' : ''}">${d.slice(0, 3)}</button>`).join('')}</div>
      <div class="seg" id="s-modo"><button data-m="docentes" class="${estado.sabModo === 'docentes' ? 'activa' : ''}">Por profesorado</button><button data-m="grupos" class="${estado.sabModo === 'grupos' ? 'activa' : ''}">Por grupos</button></div>
      <span class="sep"></span><button class="btn" data-imprimir data-sub="Sábana del día">${svg('imprimir')} Imprimir</button>
    </div>
    <h2>Sábana del ${esc(DIAS[dia - 1].toLowerCase())}</h2>
    <p class="sub">Qué hace cada ${estado.sabModo === 'docentes' ? 'compañero/a' : 'grupo'} en cada tramo. ${actual ? 'La columna resaltada es el tramo en curso.' : ''}</p>
    <div class="sabana-wrap"><table class="sabana"><thead><tr><th></th>${cab}</tr></thead><tbody>${filas}</tbody></table></div>
    <div class="leyenda">${['clase', 'tutoria', 'apoyo', 'coordinacion', 'no_lectiva'].map(k => `<span class="t-${k}"><i></i>${TIPOS[k]}</span>`).join('')}</div>
  </div>`;
  $$('#s-dia button').forEach(b => b.onclick = () => { estado.sabDia = +b.dataset.d; vSabana(); });
  $$('#s-modo button').forEach(b => b.onclick = () => { estado.sabModo = b.dataset.m; vSabana(); });
}

/* ---------- APOYOS, COORDINACIONES Y NO LECTIVAS (consulta) ---------- */
const OTRAS = ['apoyo', 'coordinacion', 'no_lectiva', 'guardia', 'otro'];
function vApoyos() {
  const v = $('#vista');
  estado.filtroOtras = estado.filtroOtras || 'todas';
  const vale = o => OTRAS.includes(o.tipo) && (estado.filtroOtras === 'todas' || o.tipo === estado.filtroOtras);
  const cuenta = k => db.ocupaciones.filter(o => k === 'todas' ? OTRAS.includes(o.tipo) : o.tipo === k).length;
  const dHoy = diaSemana(hoyISO());
  const filas = ix.lectivos.map(t => `<tr><th class="tramo"><b>${esc(t.etiqueta)}</b>${esc(t.inicio)}–${esc(t.fin)}</th>${[1, 2, 3, 4, 5].map(d => {
    const ocs = db.ocupaciones.filter(o => o.dia === d && o.tramo_id === t.id && vale(o))
      .sort((a, b) => OTRAS.indexOf(a.tipo) - OTRAS.indexOf(b.tipo) || corto(ix, a.docente_id).localeCompare(corto(ix, b.docente_id)));
    return `<td><div class="celda" style="min-height:40px">${ocs.map(o => `<div class="oc t-${o.tipo}"><span class="m">${esc(corto(ix, o.docente_id))}</span>
      <div class="g">${esc(TIPOS[o.tipo])}${(o.grupos || []).length ? ' · ' + esc(nombreGrupos(ix, o.grupos)) : ''}${o.detalle && o.detalle !== TIPOS[o.tipo] && !(o.grupos || []).length ? ' · ' + esc(o.detalle) : ''}</div></div>`).join('')}</div></td>`;
  }).join('')}</tr>`).join('');
  v.innerHTML = `<div class="panel">
    <div class="barra">
      <div class="seg" id="o-f">${[['todas', 'Todas'], ['apoyo', 'Apoyos'], ['coordinacion', 'Coordinación'], ['no_lectiva', 'No lectivas']].map(([k, tx]) =>
        `<button data-f="${k}" class="${estado.filtroOtras === k ? 'activa' : ''}">${tx} (${cuenta(k)})</button>`).join('')}</div>
      <span class="sep"></span><button class="btn" data-imprimir data-titulo="Apoyos, coordinaciones y horas no lectivas">${svg('imprimir')} Imprimir</button>
    </div>
    <h2>Apoyos, coordinaciones y horas no lectivas</h2>
    <div class="scroll"><table class="horario"><thead><tr><th class="tramo"></th>${DIAS.map((d, i) => `<th class="${i + 1 === dHoy ? 'hoy' : ''}">${d}</th>`).join('')}</tr></thead><tbody>${filas}</tbody></table></div>
    <div class="leyenda">${['apoyo', 'coordinacion', 'no_lectiva'].map(k => `<span class="t-${k}"><i></i>${TIPOS[k]}</span>`).join('')}</div>
  </div>`;
  $$('#o-f button').forEach(b => b.onclick = () => { estado.filtroOtras = b.dataset.f; vApoyos(); });
}

/* ---------- SUSTITUCIONES (cualquier día) ---------- */
function vSustituciones() {
  const v = $('#vista');
  const fecha = estado.susFecha;
  const dia = diaSemana(fecha);
  v.innerHTML = `<div class="panel">
    <div class="barra">
      <button class="btn" id="s-ant" aria-label="Día anterior">‹</button>
      <input type="date" id="s-fecha" value="${fecha}">
      <button class="btn" id="s-sig" aria-label="Día siguiente">›</button>
      <button class="btn" id="s-hoy">Hoy</button>
      <span class="sep"></span><button class="btn" data-imprimir data-titulo="Parte de sustituciones" data-sub="${esc(fechaLarga(fecha))}">${svg('imprimir')} Imprimir parte</button>
    </div>
    <h2>Parte de sustituciones</h2>
    <p class="sub">${esc(fechaLarga(fecha))}</p>
    ${dia ? tablaSustituciones(db, ix, fecha) : '<p class="vacio">Fin de semana.</p>'}
  </div>`;
  const ir = f => { estado.susFecha = f; vSustituciones(); };
  $('#s-fecha').onchange = e => ir(e.target.value || hoyISO());
  $('#s-ant').onclick = () => ir(sumarDias(fecha, -1));
  $('#s-sig').onclick = () => ir(sumarDias(fecha, 1));
  $('#s-hoy').onclick = () => ir(hoyISO());
}

/* ---------- RECREOS (semana) ---------- */
function vRecreos() {
  const v = $('#vista');
  const dHoy = diaSemana(hoyISO());
  const tabla = p => `<div class="patio ${esBach(p.nombre) ? 'bach' : 'eso'}" style="margin-bottom:16px">
    <h3 class="patio-t">${esc(p.nombre)}</h3>
    <div class="tabla-wrap"><table class="datos recreos"><thead><tr><th>Zona</th>${DIAS.map((d, i) => `<th class="${i + 1 === dHoy ? 'hoy' : ''}">${d}</th>`).join('')}</tr></thead><tbody>
    ${p.zonas.map(z => `<tr><td><b>${esc(z.nombre)}</b>${botonInfo(z)}</td>` + [1, 2, 3, 4, 5].map(d => `<td class="${d === dHoy ? 'hoy' : ''}">${db.turnos_recreo.filter(t => t.zona_id === z.id && t.dia === d)
      .map(t => `<div>${esc(corto(ix, t.docente_id))}${t.nota ? `<div class="muted small">${esc(t.nota)}</div>` : ''}</div>`).join('')}</td>`).join('') + '</tr>').join('')}
    </tbody></table></div></div>`;
  v.innerHTML = `<div class="panel">
    <div class="barra"><h2 style="margin:0">Vigilancia de recreos</h2><span class="sep"></span><button class="btn" data-imprimir data-titulo="Vigilancia de recreos" data-sub="Turnos semanales">${svg('imprimir')} Imprimir</button></div>
    ${patios().map(tabla).join('')}
  </div>`;
}

/* ---------- Arranque ---------- */
(async function () {
  $$('#tabs [data-v]').forEach(b => b.onclick = () => irA(b.dataset.v));
  const g = $('#tabs .menu-g');
  $('[data-menu]', g).onclick = e => { e.stopPropagation(); g.classList.toggle('abierto'); };
  document.addEventListener('click', e => { if (!e.target.closest('#tabs .menu-g')) g.classList.remove('abierto'); });
  activarImpresion(() => db?.curso ? `Curso ${db.curso.nombre}` : '');
  try {
    await D.conectar();
    $('#demo').hidden = !D.esDemo();
    // Solo para el personal: hay que entrar con Microsoft 365 (desde Teams entra sola)
    const s = await D.sesion();
    const login = msg => {
      document.body.classList.add('sin-sesion');
      $('#vista').hidden = true; $('#login').hidden = false;
      if (msg) { $('#entrar').hidden = true; $('#login-msg').innerHTML = msg; }
    };
    if (!s) {
      login();
      $('#entrar').onclick = () => D.entrar().catch(e => { $('#login-msg').textContent = e.message; });
      return;
    }
    if (!(await D.esPersonal())) {
      login(`Los horarios son del personal de ESO y Bachillerato, y la cuenta <b>${esc(s.email)}</b> no está en esas etapas. Si debería estarlo, pide a Dirección que te añadan al grupo de la etapa.<br><button class="btn" id="otra" style="margin-top:10px">Usar otra cuenta</button>`);
      $('#otra').onclick = async () => { await D.salir(); location.reload(); };
      return;
    }
    if (!D.esDemo()) {
      $('#usuario').textContent = s.nombre || s.email; $('#sesion').hidden = false;
      $('#salir').onclick = async () => { await D.salir(); location.reload(); };
    }
    await cargar();
  } catch (e) {
    console.error(e);
    $('#vista').innerHTML = `<div class="aviso error">No se han podido cargar los datos: ${esc(e.message || e)}</div>`;
    return;
  }
  leerHash();
  window.addEventListener('hashchange', () => { leerHash(); pintar(); });
  pintar();
  // Recarga de datos cada 5 minutos (para ver sustituciones y avisos nuevos)
  setInterval(async () => {
    try {
      await cargar();
      if (estado.vista === 'hoy') { const y = scrollY; vHoy(); scrollTo(0, y); }
      if (estado.vista === 'sustituciones') pintar();
    } catch {}
  }, 5 * 60 * 1000);
})();
