/* Reglas bici / cuidado / colectivo. Sin dependencias: anda en el navegador y en Node. */
(function (root) {
  const pad = n => String(n).padStart(2, '0');
  const sumarDias = (f, n) => { const [a, m, d] = f.split('-').map(Number); return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10); };
  const diaSemana = f => new Date(f + 'T12:00:00Z').getUTCDay();
  const masHoras = (k, n) => { const [a, m, d, h] = k.split(/[-T:]/).map(Number); return new Date(Date.UTC(a, m - 1, d, h + n)).toISOString().slice(0, 13) + ':00'; };

  function ahoraBA(date) {
    const s = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date || new Date());
    return { fecha: s.slice(0, 10), hora: +s.slice(11, 13), min: +s.slice(14, 16) };
  }

  const turno = (f, hs) => { const d = diaSemana(f), t = (d === 5 || d === 6) ? hs.finde : hs.semana;
    return { ida: `${f}T${pad(t.ida)}:00`, vuelta: `${t.vuelta <= t.ida ? sumarDias(f, 1) : f}T${pad(t.vuelta)}:00` }; };

  /* Qué viajes quedan por hacer. Un viaje cuenta hasta el final de su hora. */
  function viajes(ahora, hs) {
    const k = `${ahora.fecha}T${pad(ahora.hora)}:00`;
    const ayer = turno(sumarDias(ahora.fecha, -1), hs);
    if (k <= ayer.vuelta && ayer.vuelta.slice(0, 10) === ahora.fecha) return [{ tipo: 'vuelta', hora: ayer.vuelta }];
    let t = turno(ahora.fecha, hs);
    if (k <= t.ida) return [{ tipo: 'ida', hora: t.ida }, { tipo: 'vuelta', hora: t.vuelta }];
    if (k <= t.vuelta) return [{ tipo: 'vuelta', hora: t.vuelta }];
    t = turno(sumarDias(ahora.fecha, 1), hs);
    return [{ tipo: 'ida', hora: t.ida }, { tipo: 'vuelta', hora: t.vuelta }];
  }

  /* Índice de calor del NWS (Rothfusz con sus ajustes), en °C. */
  function indiceCalor(c, rh) {
    const T = c * 9 / 5 + 32;
    let hi = 0.5 * (T + 61 + (T - 68) * 1.2 + rh * 0.094);
    if ((hi + T) / 2 >= 80) {
      hi = -42.379 + 2.04901523 * T + 10.14333127 * rh - 0.22475541 * T * rh - 0.00683783 * T * T - 0.05481717 * rh * rh + 0.00122874 * T * T * rh + 0.00085282 * T * rh * rh - 0.00000199 * T * T * rh * rh;
      if (rh < 13 && T >= 80 && T <= 112) hi -= ((13 - rh) / 4) * Math.sqrt((17 - Math.abs(T - 95)) / 17);
      else if (rh > 85 && T >= 80 && T <= 87) hi += ((rh - 85) / 10) * ((87 - T) / 5);
    }
    return (hi - 32) * 5 / 9;
  }

  const ok = v => typeof v === 'number' && isFinite(v);
  const CRITICOS = ['temperature_2m', 'relative_humidity_2m', 'apparent_temperature', 'precipitation_probability', 'precipitation', 'weather_code', 'wind_gusts_10m'];

  function medir(hora, clima, aire) {
    const H = clima.hourly, val = (c, k) => { const i = H.time.indexOf(k); return i < 0 || !H[c] ? null : H[c][i]; };
    const hs = [hora, masHoras(hora, 1)];
    for (const c of CRITICOS) for (const k of hs) if (!ok(val(c, k))) return null;
    const todos = c => hs.map(k => val(c, k)).filter(ok);
    const max = c => { const a = todos(c); return a.length ? Math.max(...a) : null; };
    const min = c => { const a = todos(c); return a.length ? Math.min(...a) : null; };
    const calor = Math.max(...hs.map(k => Math.max(val('temperature_2m', k), val('apparent_temperature', k), indiceCalor(val('temperature_2m', k), val('relative_humidity_2m', k)))));
    const aq = aire && aire.hourly ? hs.map(k => aire.hourly.us_aqi[aire.hourly.time.indexOf(k)]).filter(ok) : [];
    const mojado = [-1, -2].map(n => val('precipitation', masHoras(hora, n))).filter(ok).reduce((a, b) => a + b, 0);
    return { calor, frio: min('apparent_temperature'), prob: max('precipitation_probability'), mm: max('precipitation'), codigos: todos('weather_code'), rafaga: max('wind_gusts_10m'), viento: max('wind_speed_10m'), uv: max('uv_index'), visib: min('visibility'), aqi: aq.length ? Math.max(...aq) : null, mojado };
  }

  /* nivel: 0 bien, 1 cuidado, 2 colectivo */
  function evaluar(m) {
    const r = [], f = {}, r0 = Math.round;
    const p = (id, n, t) => { f[id] = Math.max(f[id] || 0, n); if (n) r.push({ id, nivel: n, texto: t }); };
    const st = r0(m.calor), fr = r0(m.frio), pr = r0(m.prob), g = r0(m.rafaga);
    if (st >= 36) p('temp', 2, `Calor peligroso para pedalear: ${st}°`);
    else if (st >= 32) p('temp', 1, `Mucho calor, ${st}°: llevá agua y bajá el ritmo`);
    else if (fr <= 3) p('temp', 2, `Frío fuerte: sensación de ${fr}°`);
    else if (fr <= 7) p('temp', 1, `Frío, ${fr}°: abrigo y guantes`);
    else p('temp', 0);
    if (m.codigos.some(c => c >= 95)) p('lluvia', 2, 'Tormenta eléctrica');
    else if (m.codigos.some(c => [56, 57, 66, 67, 71, 73, 75, 77, 85, 86].includes(c))) p('lluvia', 2, 'Hielo o nieve en la calle');
    else if (pr >= 50 || m.mm >= 0.5) p('lluvia', 2, `Lluvia: ${pr}% de probabilidad`);
    else if (pr >= 30) p('lluvia', 1, `Puede llover, ${pr}%: llevá campera`);
    else p('lluvia', 0);
    if (m.mojado >= 0.5 && !f.lluvia) p('piso', 1, 'Piso mojado: frená con tiempo');
    if (g >= 50) p('viento', 2, `Ráfagas de ${g} km/h`);
    else if (g >= 40) p('viento', 1, `Ráfagas de ${g} km/h: agarrá firme el manubrio`);
    else p('viento', 0);
    if (ok(m.aqi)) { if (m.aqi > 150) p('aire', 2, `Aire dañino para hacer esfuerzo (índice ${r0(m.aqi)})`); else if (m.aqi > 100) p('aire', 1, `Aire regular (índice ${r0(m.aqi)}): andá tranquilo`); else p('aire', 0); }
    if (ok(m.visib)) { if (m.visib < 300) p('visib', 2, 'Niebla cerrada: no te ven'); else if (m.visib < 1000) p('visib', 1, 'Poca visibilidad: luces prendidas'); else p('visib', 0); }
    if (ok(m.uv)) { if (m.uv >= 11) p('uv', 1, `Sol extremo (UV ${r0(m.uv)}): protector y lentes`); else p('uv', 0); }
    const c = r.filter(x => x.nivel === 1).length;
    let nivel = r.reduce((a, x) => Math.max(a, x.nivel), 0);
    if (nivel === 1 && c >= 3) { nivel = 2; r.unshift({ id: 'suma', nivel: 2, texto: 'Se juntan varios riesgos a la vez' }); }
    const consejos = ok(m.uv) && m.uv >= 6 && m.uv < 11 ? [`Sol fuerte (UV ${r0(m.uv)}): ponete protector`] : [];
    return { nivel, razones: r.sort((a, b) => b.nivel - a.nivel), factores: f, consejos };
  }

  const CUERPO = {
    enfermo: { t: 'Fiebre, mareo o enfermo', nivel: 2, razon: 'No te sentís bien: hoy no pedalees' },
    alcohol: { t: 'Tomé alcohol', nivel: 2, razon: 'Tomaste alcohol: no manejes la bici' },
    sueno: { t: 'Dormí muy poco', nivel: 1, razon: 'Dormiste poco: vas a reaccionar más lento' },
    piernas: { t: 'Piernas muy cargadas', nivel: 1, razon: 'Piernas cargadas: andá suave' }
  };

  const api = { ahoraBA, viajes, medir, evaluar, indiceCalor, masHoras, CUERPO };
  if (typeof module !== 'undefined') module.exports = api; else root.Logica = api;
})(this);
