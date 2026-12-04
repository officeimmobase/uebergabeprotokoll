'use strict';
/* Wohnungsübergabe Immobase AG
   Ablauf: Vermieterin bereitet vor -> Link an Mieterschaft -> Mieterschaft ergänzt, kommentiert, unterschreibt, sendet PDF
   -> Vermieterin liest PDF ein, kommentiert, unterschreibt -> finales PDF.
   Es werden keine Daten gespeichert: Die Vorbereitung reist im Link (#d=...), die Antworten im PDF. */

// ---------- Einstellungen (hier anpassen) ----------
const CONFIG = {
  firma: 'Immobase AG',
  kontaktName: '',      // z. B. 'Verwaltung Immobase AG'
  kontaktEmail: '',     // Adresse für die Rücksendung, z. B. 'verwaltung@immobase.ch'
  kontaktTel: '',
  ort: 'Basel'
};

// ---------- Konstanten ----------
const MARK_A = 'IMMOBASE-WUP3-BEGIN:', MARK_B = ':IMMOBASE-WUP3-END';

// ---------- Hilfsfunktionen ----------
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const today = () => { const t = new Date(); return t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate()); };
const fmt = d => d ? String(d).split('-').reverse().join('.') : '';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 3500); };
const getPath = (o, p) => p.split('.').reduce((a, k) => a == null ? a : a[k], o);
const setPath = (o, p, v) => { const ks = p.split('.'); const last = ks.pop(); ks.reduce((a, k) => a[k], o)[last] = v; };
const Ls = s => String(s ?? '').replace(/[–—]/g, '-').replace(/[„“”]/g, '"').replace(/[‘’‚]/g, "'").replace(/…/g, '...').replace(/[^\x00-\xFF]/g, '?');
const safeName = s => s.normalize('NFC').replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim();

function bytesToB64(by) { let s = ''; for (let i = 0; i < by.length; i += 8192) s += String.fromCharCode.apply(null, by.subarray(i, i + 8192)); return btoa(s); }
function b64ToBytes(b) { const s = atob(b), by = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) by[i] = s.charCodeAt(i); return by; }
const b64u = by => bytesToB64(by).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => b64ToBytes(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));

async function pack(obj) {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  if ('CompressionStream' in window) {
    const st = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return 'z' + b64u(new Uint8Array(await new Response(st).arrayBuffer()));
  }
  return 'p' + b64u(raw);
}
async function unpack(s) {
  const by = unb64u(s.slice(1));
  if (s[0] === 'z') {
    if (!('DecompressionStream' in window)) throw new Error('Dieser Browser ist zu alt. Bitte den Link mit einem aktuellen Browser öffnen.');
    const st = new Blob([by]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return JSON.parse(await new Response(st).text());
  }
  return JSON.parse(new TextDecoder().decode(by));
}

const loaded = {};
const CDN = { 'jspdf.umd.min.js': 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js', 'jspdf.plugin.autotable.min.js': 'https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.4/dist/jspdf.plugin.autotable.min.js', 'pdf-lib.min.js': 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js', 'pdf.min.js': 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js', 'pdf.worker.min.js': 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js' };
const addScript = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => { s.remove(); rej(); }; document.head.appendChild(s); });
function loadScript(file) {
  if (!loaded[file]) loaded[file] = addScript('lib/' + file).catch(() => addScript(CDN[file])).catch(() => { delete loaded[file]; throw new Error('Die PDF-Komponente konnte nicht geladen werden. Bitte Seite neu laden.'); });
  return loaded[file];
}
const needJsPdf = async () => { await loadScript('jspdf.umd.min.js'); await loadScript('jspdf.plugin.autotable.min.js'); };
const needPdfLib = () => loadScript('pdf-lib.min.js');
let pdfjsReady = null;
function needPdfJs() {
  if (!pdfjsReady) pdfjsReady = (async () => {
    await loadScript('pdf.min.js');
    let src = null;
    for (const u of ['lib/pdf.worker.min.js', CDN['pdf.worker.min.js']]) { try { const r = await fetch(u); if (r.ok) { src = URL.createObjectURL(new Blob([await r.text()], { type: 'text/javascript' })); break; } } catch (e) { /* nächste Quelle */ } }
    if (!src) throw new Error('Die Vorschau konnte nicht geladen werden. Bitte Seite neu laden.');
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = src;
  })().catch(e => { pdfjsReady = null; throw e; });
  return pdfjsReady;
}
const IS_MOBILE = (() => { try { const m = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); return m && !!navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] }); } catch (e) { return false; } })();
async function showPreview(blob, foot) {
  const ov = document.createElement('div'); ov.className = 'ov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'PDF-Vorschau');
  ov.innerHTML = `<div class="ov-bar"><b>PDF-Vorschau</b><button class="btn" data-a="ov-close">Schliessen</button></div><div class="ov-pages" id="ovp"><p class="hint" style="color:#fff">Vorschau wird geladen …</p></div><div class="ov-foot">${foot}</div>`;
  document.body.appendChild(ov); document.body.style.overflow = 'hidden';
  try {
    await needPdfJs();
    const doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
    const box = ov.querySelector('#ovp'); box.innerHTML = '';
    const dpr = Math.min(window.devicePixelRatio || 1, 2), w = Math.min(box.clientWidth - 24, 900);
    for (let n = 1; n <= doc.numPages; n++) {
      if (!ov.isConnected) return;
      const pg = await doc.getPage(n), v1 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: w * dpr / v1.width });
      const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height); c.style.width = w + 'px'; c.setAttribute('aria-label', 'Seite ' + n);
      box.appendChild(c);
      await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    }
  } catch (e) { const box = ov.querySelector('#ovp'); if (box) box.innerHTML = `<p style="color:#fff">${esc(e.message || 'Die Vorschau konnte nicht angezeigt werden.')}</p>`; }
}
const closePreview = () => { document.querySelectorAll('.ov').forEach(o => o.remove()); document.body.style.overflow = ''; };

const inClaude = () => !!(window.claude && window.claude.use);
async function download(blob, name) {
  if (inClaude()) { try { const dl = await window.claude.use('downloads'); if (dl) { await dl.save({ filename: name, data: blob }); return; } } catch (e) { if (e && e.code === 'declined') return; } }
  const u = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 5000);
}
async function shareFile(blob, name) {
  const file = new File([blob], name, { type: 'application/pdf' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return 'shared'; }
    catch (e) { if (e && e.name === 'AbortError') return 'aborted'; }
  }
  await download(blob, name); return 'downloaded';
}
function compress(file) {
  return new Promise((res, rej) => {
    const u = URL.createObjectURL(file), img = new Image();
    img.onload = () => { const s = Math.min(1, 1200 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u); res(c.toDataURL('image/jpeg', 0.7)); };
    img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('Bild')); };
    img.src = u;
  });
}

// ---------- Datenmodell ----------
const mkPunkt = () => ({ t: '', o: '', b: '' });
function newVorlage() {
  return {
    v: 3, id: uid(), erstellt: today(),
    objekt: { liegenschaft: '', objNr: '', adresse: '', plz: '', wohnung: '', stockwerk: '' },
    mieter: { name: '', email: '', tel: '' }, mietbeginn: '', uebergabe: '', frist: '',
    kontakt: { name: CONFIG.kontaktName, email: CONFIG.kontaktEmail, tel: CONFIG.kontaktTel },
    allgV: '', punkteV: [mkPunkt()],
    zaehler: [{ art: 'Strom', nr: '', stand: '' }],
    schluessel: [{ typ: 'Wohnungsschlüssel', anz: '' }, { typ: 'Briefkastenschlüssel', anz: '' }]
  };
}
function vorlageForLink(V) {
  const c = JSON.parse(JSON.stringify(V));
  c.punkteV = c.punkteV.filter(p => p.t.trim() || p.b.trim());
  return c;
}
function toMieter(V) {
  const D = JSON.parse(JSON.stringify(V));
  D.punkteV = (D.punkteV || []).map(p => Object.assign({ t: '', o: '', b: '' }, p, { kM: '' }));
  D.zaehler = (D.zaehler || []).map(z => ({ art: z.art || '', nr: z.nr || '', stand: z.stand || '', v: { art: z.art || '', nr: z.nr || '', stand: z.stand || '' } }));
  D.schluessel = (D.schluessel || []).map(k => ({ typ: [k.typ, k.nr].map(x => String(x ?? '').trim()).filter(Boolean).join(' '), anz: k.anz || '', v: { typ: [k.typ, k.nr].map(x => String(x ?? '').trim()).filter(Boolean).join(' '), anz: k.anz || '' } }));
  Object.assign(D, { allgM: '', punkteM: [Object.assign(mkPunkt(), { f: [] })], mName: (D.mieter && D.mieter.name) || '', ort: '', datum: today(), sigM: '' });
  return D;
}
function waUrl(tel, text) {
  let n = String(tel || '').replace(/[^\d+]/g, '');
  if (n.startsWith('+')) n = n.slice(1); else if (n.startsWith('00')) n = n.slice(2); else if (n.startsWith('0')) n = '41' + n.slice(1);
  return 'https://wa.me/' + (n.length >= 9 ? n : '') + '?text=' + encodeURIComponent(text);
}
const pTitel = p => p.t.trim() || (p.b.trim() ? p.b.trim().slice(0, 40) : 'Ohne Titel');

// ---------- Entwurf der Mieterschaft (nur in deren Browser) ----------
const DRAFT_DAYS = 30;
let draftTimer = null, LINKV = null;
function idb(mode, fn) {
  return new Promise((res, rej) => {
    let r; try { r = indexedDB.open('immobase-uebergabe', 1); } catch (e) { return rej(e); }
    r.onupgradeneeded = () => r.result.createObjectStore('drafts');
    r.onerror = () => rej(r.error);
    r.onsuccess = () => { const db = r.result, tx = db.transaction('drafts', mode), q = fn(tx.objectStore('drafts')); tx.oncomplete = () => { db.close(); res(q && q.result); }; tx.onerror = () => { db.close(); rej(tx.error); }; };
  });
}
const draftGet = id => idb('readonly', st => st.get(id)).catch(() => null);
const draftDel = id => idb('readwrite', st => st.delete(id)).catch(() => null);
function draftSave() {
  if (MODE !== 'mieter' || !D) return;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => { idb('readwrite', st => st.put({ saved: Date.now(), D }, D.id)).catch(() => { if (!draftSave.warned) { draftSave.warned = true; toast('Entwurf kann in diesem Browser nicht gespeichert werden. Bitte in einem Durchgang ausfüllen.'); } }); }, 500);
}
async function draftCleanup() {
  try { const limit = Date.now() - DRAFT_DAYS * 864e5; await idb('readwrite', st => { const c = st.openCursor(); c.onsuccess = () => { const cur = c.result; if (!cur) return; if (!cur.value || cur.value.saved < limit) cur.delete(); cur.continue(); }; return null; }); } catch (e) { /* ignorieren */ }
}

// ---------- Zustand ----------
let DONE = '', MODE = 'home', D = null, step = 0, dirty = false, LINK = '', REVIEW_BYTES = null, busy = false;
const STEPS = { prep: ['Objekt & Mieter', 'Mängel & Hinweise', 'Zähler & Schlüssel', 'Link senden'], mieter: ['Willkommen', 'Mängel & Hinweise', 'Zähler & Schlüssel', 'Zusammenfassung', 'Unterschreiben & senden'] };
window.addEventListener('beforeunload', e => { if (dirty && MODE !== 'mieter') { e.preventDefault(); e.returnValue = ''; } });

// ---------- Rendering ----------
function render() {
  const app = $('#app');
  if (MODE === 'home') { app.innerHTML = vHome(); bar(''); return; }
  if (MODE === 'review') { app.innerHTML = vReview(); bar('review'); initSigs(); return; }
  if (MODE === 'mieter' && DONE) { app.innerHTML = DONE === 'thanks' ? vThanks() : vDone(); bar(''); scrollTo(0, 0); return; }
  const S = STEPS[MODE];
  let h = MODE === 'prep' ? `<div class="note">Vorbereitung durch die Vermieterin. Die Angaben werden nicht gespeichert, sie stecken am Schluss im Link für die Mieterschaft.</div>` : '';
  h += `<nav class="steps" aria-label="Schritte">${S.map((s, i) => `<button data-a="step" data-n="${i}" class="${i === step ? 'on' : ''}" aria-current="${i === step ? 'step' : 'false'}"><b>${i + 1}</b>${s}</button>`).join('')}</nav>`;
  h += (MODE === 'prep' ? [p0, p1, p2, p3] : [m0, m1, m2, mSum, m3])[step]();
  app.innerHTML = h;
  bar(MODE);
  if (MODE === 'mieter' && step === 4) initSigs();
}
function bar(kind) {
  let b = document.querySelector('.bar');
  if (!kind) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement('div'); b.className = 'bar'; document.body.appendChild(b); }
  if (kind === 'review') { b.innerHTML = `<button class="btn" data-a="home">Abbrechen</button><button class="btn pri" data-a="fdl">Finales PDF herunterladen</button>`; return; }
  const last = STEPS[kind].length - 1;
  const back = step ? `<button class="btn" data-a="prev">Zurück</button>` : (kind === 'prep' ? `<button class="btn" data-a="home">Abbrechen</button>` : '<span></span>');
  const next = step < last ? `<button class="btn pri" data-a="next">Weiter: ${STEPS[kind][step + 1]}</button>` : (kind === 'prep' ? `<button class="btn pri" data-a="mklink">${LINK ? 'Link neu erstellen' : 'Link erstellen'}</button>` : (IS_MOBILE ? `<button class="btn pri" data-a="send">PDF erstellen und teilen</button>` : `<button class="btn pri" data-a="pcmail">PDF herunterladen</button>`));
  b.innerHTML = back + next;
}
const fld = (lab, k, attrs = '') => `<label class="f">${lab}<input data-k="${k}" value="${esc(getPath(D, k))}" ${attrs}></label>`;
const area = (lab, k, ph = '') => `<label class="f">${lab}<textarea data-k="${k}" placeholder="${esc(ph)}">${esc(getPath(D, k))}</textarea></label>`;
const ro = (lab, v) => v ? `<div><div class="hint">${lab}</div><div>${esc(v)}</div></div>` : '';

function vHome() {
  return `<section class="hero"><h1>Wohnungsübergabe</h1>
  <p>Für die Vermieterin: Übergabe vorbereiten und den Link der Mieterschaft senden. Die Mieterschaft ergänzt Mängel und Hinweise und sendet das Protokoll als PDF zurück. Danach das PDF hier einlesen, kommentieren und unterschreiben.</p></section>
  <div class="choice">
    <div class="card"><h2>Übergabe vorbereiten</h2><p>Objekt, Mieter, Zähler, Schlüssel sowie Ihre Mängel und Hinweise erfassen, zum Beispiel «Backofen neu» oder «Kratzer Parkett bekannt».</p><button class="btn pri" data-a="new">Neue Übergabe</button></div>
    <div class="card"><h2>Rücksendung prüfen</h2><p>PDF der Mieterschaft einlesen, die Einträge kommentieren, unterschreiben und das finale PDF senden.</p><button class="btn pri" data-a="readpdf">PDF der Mieterschaft einlesen</button></div>
  </div>
  <p class="hint" style="margin-top:18px">Diese Seite speichert keine Daten und sendet nichts an einen Server.</p>`;
}

// Punkt-Editor (eigene Punkte)
function punktEdit(arr, i, p, fotos) {
  const k = `${arr}.${i}`;
  return `<div class="card pk"><div class="it-h"><span class="grow">Eintrag ${i + 1}</span><button class="x" data-a="del-p" data-arr="${arr}" data-i="${i}" aria-label="Eintrag ${i + 1} entfernen">×</button></div>
  <div class="g2">${fld('Titel / Betreff', k + '.t', 'placeholder="z. B. Backofen neu, Kratzer im Parkett"')}${fld('Raum / Ort', k + '.o', 'list="orte" placeholder="z. B. Wohnzimmer"')}</div>
  <label class="f" style="margin-top:12px">Beschreibung<textarea data-k="${k}.b" placeholder="Was, wo genau, wie gross">${esc(p.b)}</textarea></label>
  ${fotos ? `<div class="row" style="margin-top:10px"><label class="btn">Foto hinzufügen<input type="file" accept="image/*" multiple data-foto="${i}" hidden></label><span class="hint">${p.f.length ? p.f.length + ' Foto' + (p.f.length > 1 ? 's' : '') : 'Optional'}</span></div>
  ${p.f.length ? `<div class="thumbs">${p.f.map((s, fi) => `<div><img src="${s}" alt="Foto ${fi + 1} zu Eintrag ${i + 1}"><button data-a="del-foto" data-i="${i}" data-f="${fi}" aria-label="Foto entfernen">×</button></div>`).join('')}</div>` : ''}` : ''}
  </div>`;
}
// Punkt der Gegenpartei mit Kommentarfeld
function punktKommentar(p, i, who, k) {
  return `<div class="card pk"><div class="it-h"><span class="grow">${i + 1}. ${esc(pTitel(p))}</span>${p.fc ? `<span class="hint">${p.fc} Foto${p.fc > 1 ? 's' : ''}</span>` : ''}</div>
  ${p.o ? `<div class="hint">${esc(p.o)}</div>` : ''}${p.b ? `<p style="margin:6px 0 0;white-space:pre-wrap">${esc(p.b)}</p>` : ''}
  <label class="f" style="margin-top:10px">Kommentar ${who} (optional)<input data-k="${k}" value="${esc(getPath(D, k))}" placeholder="z. B. einverstanden, oder Ergänzung"></label></div>`;
}

// ----- Vorbereitung (Vermieterin) -----
function p0() {
  return `<div class="card"><h2>Mietobjekt</h2><div class="g2">
  ${fld('Liegenschaft', 'objekt.liegenschaft')}${fld('Objekt-Nr.', 'objekt.objNr')}
  ${fld('Strasse, Nr.', 'objekt.adresse')}${fld('PLZ, Ort', 'objekt.plz')}
  ${fld('Wohnung (z. B. 3.5-Zimmer)', 'objekt.wohnung')}${fld('Stockwerk / Lage', 'objekt.stockwerk')}
  </div></div>
  <div class="card"><h2>Mieter/in und Termine</h2><div class="g2">
  ${fld('Name, Vorname', 'mieter.name')}${fld('E-Mail', 'mieter.email', 'type="email" inputmode="email"')}
  ${fld('Handy (für WhatsApp)', 'mieter.tel', 'type="tel" inputmode="tel" placeholder="079 123 45 67"')}
  ${fld('Mietbeginn', 'mietbeginn', 'type="date"')}${fld('Schlüsselübergabe am', 'uebergabe', 'type="date"')}
  ${fld('Protokoll zurück bis', 'frist', 'type="date"')}
  </div></div>
  <div class="card"><h2>Rücksendung an</h2><div class="g2">
  ${fld('Name (z. B. Verwaltung Immobase AG)', 'kontakt.name')}${fld('E-Mail für die Rücksendung', 'kontakt.email', 'type="email" inputmode="email"')}${fld('WhatsApp / Telefon', 'kontakt.tel', 'type="tel" inputmode="tel"')}
  </div></div>`;
}
function p1() {
  return `<div class="card">${area('Allgemeine Bemerkungen der Vermieterin', 'allgV', 'z. B. Wohnung frisch gereinigt, Küche 2025 renoviert')}</div>
  <p class="hint">Erfassen Sie nur, was nicht in Ordnung, neu oder sonst erwähnenswert ist. Alles andere gilt als in Ordnung.</p>
  ${D.punkteV.map((p, i) => punktEdit('punkteV', i, p, false)).join('')}
  <button class="btn pri" data-a="add-p" data-arr="punkteV">Weiteren Eintrag hinzufügen</button>`;
}
function komm(key) {
  const me = MODE === 'prep' ? 'V' : 'M', other = me === 'V' ? 'M' : 'V';
  const o = D[key + other];
  return `${o ? `<div class="vg" style="margin-top:12px">Kommentar Vermieterin: ${esc(o)}</div>` : ''}<label class="f" style="margin-top:12px">Kommentar ${me === 'V' ? 'Vermieterin' : 'Mieter/in'} (optional)<input data-k="${key}${me}" value="${esc(D[key + me] || '')}"></label>`;
}
function einheit(art) {
  const a = String(art || '').toLowerCase();
  if (/heizkosten|hkv/.test(a)) return 'Einheiten';
  if (/strom|elektr|wärme|waerme/.test(a)) return 'kWh';
  if (/wasser|gas/.test(a)) return 'm³';
  return '';
}
const mitEinheit = z => z.stand ? z.stand + (einheit(z.art) ? ' ' + einheit(z.art) : '') : '';
function listen(intro) {
  return `<div class="card"><h2>Zähler</h2>${intro ? `<p class="hint" style="margin-top:0">${intro}</p>` : ''}
  ${D.zaehler.map((z, i) => `<div class="lrow z3">
  <label class="f sm">Zählerart<input class="in" list="zart" data-k="zaehler.${i}.art" value="${esc(z.art)}" placeholder="z. B. Strom"></label>
  <label class="f sm">Zählernummer<input class="in" data-k="zaehler.${i}.nr" value="${esc(z.nr)}" placeholder="auf dem Zähler"></label>
  <label class="f sm">Zählerstand<span class="unit"><input class="in" data-k="zaehler.${i}.stand" value="${esc(z.stand)}" inputmode="decimal" placeholder="ablesen"><span id="u-${i}">${esc(einheit(z.art))}</span></span></label>
  <button class="x" data-a="del-z" data-i="${i}" aria-label="Zähler ${i + 1} entfernen">×</button></div>`).join('')}
  <button class="btn" data-a="add-z">Zähler hinzufügen</button>${komm('zK')}</div>
  <div class="card"><h2>Schlüssel</h2>
  ${D.schluessel.map((k, i) => `<div class="lrow k2"><label class="f sm">Bezeichnung<input class="in" data-k="schluessel.${i}.typ" value="${esc(k.typ)}" placeholder="z. B. Wohnungsschlüssel"></label>
  <label class="f sm">Anzahl<input class="in" data-k="schluessel.${i}.anz" value="${esc(k.anz)}" inputmode="numeric"></label>
  <button class="x" data-a="del-s" data-i="${i}" aria-label="Schlüssel ${i + 1} entfernen">×</button></div>`).join('')}
  <button class="btn" data-a="add-s">Schlüssel hinzufügen</button>${komm('sK')}</div>`;
}
function p2() { return listen('Zählerstand leer lassen, wenn Sie ihn nicht kennen. Die Mieterschaft trägt ihn ein.'); }
function p3() {
  const miss = [!D.objekt.adresse && 'Adresse', !D.mieter.name && 'Mieter/in', !D.kontakt.email && !D.kontakt.tel && 'Rücksendung an (E-Mail oder WhatsApp)'].filter(Boolean);
  let h = `<div class="card"><h2>Link für die Mieterschaft</h2>
  ${miss.length ? `<div class="note warn">Noch leer: ${miss.join(', ')}.</div>` : ''}
  <p class="hint">Der Link enthält alle Angaben dieser Vorbereitung. Wer den Link hat, sieht sie. Senden Sie ihn deshalb nur an die Mieterschaft.</p>`;
  if (!LINK) h += `<button class="btn pri" data-a="mklink">Link erstellen</button>`;
  else {
    const subj = 'Wohnungsübergabe ' + (D.objekt.adresse || '') + ': Übergabeprotokoll';
    const body = `Guten Tag ${D.mieter.name || ''}\n\nBitte prüfen Sie Ihre Wohnung (${[D.objekt.adresse, D.objekt.wohnung].map(x => String(x ?? '').trim()).filter(Boolean).join(', ')}) und halten Sie im Übergabeprotokoll fest, was nicht in Ordnung ist. Das Protokoll öffnen Sie über diesen Link, am besten auf dem Handy:\n\n${LINK}\n\nAm Schluss unterschreiben Sie und senden das Protokoll als PDF an ${D.kontakt.email || 'uns'} zurück${D.frist ? ', bitte bis ' + fmt(D.frist) : ''}.\n\nFreundliche Grüsse\n${D.kontakt.name || CONFIG.firma}`;
    const waText = `Guten Tag ${D.mieter.name || ''}, hier der Link zum Übergabeprotokoll für ${[D.objekt.adresse, D.objekt.wohnung].map(x => String(x ?? '').trim()).filter(Boolean).join(', ')}. Bitte ausfüllen, unterschreiben und als PDF an ${D.kontakt.email || 'uns'} zurücksenden${D.frist ? ' (bis ' + fmt(D.frist) + ')' : ''}:\n${LINK}\n\nFreundliche Grüsse, ${D.kontakt.name || CONFIG.firma}`;
    h += `<div class="linkbox" id="linkbox">${esc(LINK)}</div><p class="hint">Länge: ${LINK.length} Zeichen</p>
    <div class="row"><button class="btn pri" data-a="copy">Link kopieren</button>
    <a class="btn" href="mailto:${encodeURIComponent(D.mieter.email || '')}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(body)}">E-Mail an Mieterschaft öffnen</a>
    <a class="btn" href="${waUrl(D.mieter.tel, waText)}" target="_blank" rel="noopener">Per WhatsApp senden</a>
    ${navigator.share && !inClaude() ? `<button class="btn" data-a="sharelink">Teilen</button>` : ''}
    ${inClaude() ? `<button class="btn" data-a="testm">Als Mieterschaft testen</button>` : `<a class="btn" href="${esc(LINK)}" target="_blank" rel="noopener">Als Mieterschaft testen</a>`}</div>
    <p class="hint" style="margin-top:12px">Ändern Sie danach noch etwas, erstellen Sie den Link neu.</p>`;
  }
  return h + `</div>`;
}

// ----- Mieterschaft -----
function m0() {
  const o = D.objekt;
  return `<section class="hero"><h1>Übergabeprotokoll Ihrer Wohnung</h1>
  <p>Bitte prüfen Sie die Wohnung und halten Sie fest, was nicht in Ordnung ist, wenn möglich mit Foto. Zu den Einträgen der Vermieterin können Sie einen Kommentar schreiben. Am Schluss unterschreiben Sie und senden das Protokoll als PDF an ${esc(CONFIG.firma)}.</p></section>
  <div class="card"><h2>In drei Schritten</h2><ol class="three"><li><b>Mängel erfassen</b>, wenn möglich mit Foto. Zu den Einträgen der Vermieterin können Sie etwas anmerken.</li><li><b>Unterschreiben</b> mit dem Finger.</li><li><b>PDF senden</b> per Mail oder WhatsApp an ${esc([kEmail(), kTel()].map(x => String(x ?? '').trim()).filter(Boolean).join(' bzw. ') || CONFIG.firma)}${D.frist ? ', bitte bis ' + esc(fmt(D.frist)) : ''}.</li></ol></div>
  <div class="card legal"><h2 style="color:var(--ink);font-size:18px">Umgang mit Ihren Daten</h2>
  <p>Ihre Eingaben und Fotos werden nur auf Ihrem Gerät verarbeitet und nicht an einen Server übermittelt.</p>
  <p>Bis zum Senden speichert Ihr Browser einen Entwurf, damit Sie später weitermachen können. Er wird gelöscht, sobald Sie das Senden bestätigen, spätestens nach ${DRAFT_DAYS} Tagen.</p>
  <p>Die Immobase AG erhält Ihre Angaben erst, wenn Sie das PDF selbst senden. Sie verwendet sie nur zur Dokumentation des Mietverhältnisses.</p>
  <p>Die Seite wird über GitHub Pages bereitgestellt. Dabei fallen technische Zugriffsdaten wie die IP-Adresse an.</p></div>
  <div class="card"><h2>Angaben</h2><div class="g2">
  ${ro('Adresse', [o.adresse, o.plz].map(x => String(x ?? '').trim()).filter(Boolean).join(', '))}${ro('Wohnung', [o.wohnung, o.stockwerk].map(x => String(x ?? '').trim()).filter(Boolean).join(', '))}
  ${ro('Liegenschaft', [o.liegenschaft, o.objNr && 'Obj.-Nr. ' + o.objNr].map(x => String(x ?? '').trim()).filter(Boolean).join(', '))}${ro('Mieter/in', D.mieter.name)}
  ${ro('Mietbeginn', fmt(D.mietbeginn))}${ro('Schlüsselübergabe', fmt(D.uebergabe))}
  ${ro('Bitte zurücksenden bis', fmt(D.frist))}${ro('Kontakt Vermieterin', [D.kontakt.name, D.kontakt.email, D.kontakt.tel].map(x => String(x ?? '').trim()).filter(Boolean).join(' · '))}
  </div></div>`;
}
function m1() {
  let h = '';
  if (D.allgV || D.punkteV.length) {
    h += `<h2 style="margin-top:8px">Von der Vermieterin festgehalten</h2>`;
    if (D.allgV) h += `<div class="card"><div class="hint">Allgemeine Bemerkungen der Vermieterin</div><p style="margin:4px 0 0;white-space:pre-wrap">${esc(D.allgV)}</p></div>`;
    h += D.punkteV.map((p, i) => punktKommentar(p, i, 'Mieter/in', `punkteV.${i}.kM`)).join('');
  }
  h += `<h2 style="margin-top:20px">Ihre Mängel und Hinweise</h2>
  <div class="card">${area('Allgemeine Bemerkungen der Mieterschaft', 'allgM', 'z. B. Wohnung insgesamt sauber übernommen')}</div>
  <p class="hint">Erfassen Sie jeden Mangel als eigenen Eintrag. Was Sie nicht erfassen, gilt als in Ordnung.</p>
  ${D.punkteM.map((p, i) => punktEdit('punkteM', i, p, true)).join('')}
  <button class="btn pri" data-a="add-p" data-arr="punkteM">Weiteren Eintrag hinzufügen</button>`;
  return h;
}
function m2() { return listen('Bitte die Zählerstände ablesen und eintragen. Prüfen Sie auch die Anzahl der erhaltenen Schlüssel und korrigieren Sie sie bei Bedarf.'); }
const hinweise = () => [
  'Dieses Protokoll hält den Zustand der Wohnung bei Mietbeginn fest. Was nicht als Eintrag erfasst ist, gilt als in Ordnung. Erfasste Mängel gehen bei Mietende nicht zu Lasten der Mieterschaft.',
  'Mängel, die erst später erkennbar werden, meldet die Mieterschaft umgehend schriftlich.',
  'Die Vermieterin prüft die Angaben und kann die Einträge der Mieterschaft auf einer separaten Seite kommentieren.'
];
const sumSec = (title, n, body) => `<div class="card"><div class="it-h" style="margin-bottom:8px"><h2 style="margin:0" class="grow">${title}</h2><button class="btn" data-a="step" data-n="${n}">Bearbeiten</button></div>${body}</div>`;
const line = (lab, v) => v ? `<p style="margin:0 0 6px"><span class="hint">${lab}:</span> ${esc(v)}</p>` : '';
function mSum() {
  const pv = D.punkteV.filter(p => p.t || p.b), pm = D.punkteM.filter(p => p.t.trim() || p.b.trim() || p.f.length);
  const ent = (p, pre, i, kom) => `<div class="it"><b>${pre}${i + 1}. ${esc(pTitel(p))}</b>${p.o ? ` <span class="hint">(${esc(p.o)})</span>` : ''}${p.b ? `<div style="white-space:pre-wrap">${esc(p.b)}</div>` : ''}${kom ? `<div class="vg">Ihr Kommentar: ${esc(kom)}</div>` : ''}${p.f && p.f.length ? `<div class="thumbs">${p.f.map(f => `<div><img src="${f}" alt=""></div>`).join('')}</div>` : ''}</div>`;
  return `<p class="hint">Bitte prüfen Sie alles. Mit «Bearbeiten» springen Sie zum jeweiligen Schritt zurück.</p>
  ${sumSec('Einträge der Vermieterin', 1, (D.allgV ? line('Allgemein', D.allgV) : '') + (pv.length ? pv.map((p, i) => ent(p, 'V', i, p.kM)).join('') : '<p class="hint" style="margin:0">Keine Einträge.</p>'))}
  ${sumSec('Ihre Mängel und Hinweise', 1, (D.allgM ? line('Allgemein', D.allgM) : '') + (pm.length ? pm.map((p, i) => ent(p, 'M', i, '')).join('') : '<p class="hint" style="margin:0">Keine Einträge. Die Wohnung gilt damit als in Ordnung.</p>'))}
  ${sumSec('Zähler', 2, (D.zaehler.length ? `<table class="t"><thead><tr><th>Zählerart</th><th>Nummer</th><th>Stand</th></tr></thead><tbody>${D.zaehler.map(z => `<tr><td>${esc(z.art)}</td><td>${esc(z.nr)}</td><td>${z.stand ? esc(mitEinheit(z)) : '<span class="diff">fehlt</span>'}</td></tr>`).join('')}</tbody></table>` : '<p class="hint" style="margin:0">Keine Zähler.</p>') + line('Kommentar Vermieterin', D.zKV) + line('Ihr Kommentar', D.zKM))}
  ${sumSec('Schlüssel', 2, (D.schluessel.length ? `<table class="t"><thead><tr><th>Bezeichnung</th><th>Anzahl</th></tr></thead><tbody>${D.schluessel.map(k => `<tr><td>${esc(k.typ)}</td><td>${esc(k.anz)}</td></tr>`).join('')}</tbody></table>` : '<p class="hint" style="margin:0">Keine Schlüssel.</p>') + line('Kommentar Vermieterin', D.sKV) + line('Ihr Kommentar', D.sKM))}`;
}
const kEmail = () => D.kontakt.email || CONFIG.kontaktEmail;
const kTel = () => D.kontakt.tel || CONFIG.kontaktTel;
const mailHref = () => 'mailto:' + encodeURIComponent(kEmail()) + '?subject=' + encodeURIComponent('Übergabeprotokoll ' + (D.objekt.adresse || '')) + '&body=' + encodeURIComponent('Guten Tag\n\nIm Anhang das ausgefüllte Übergabeprotokoll.\n\nFreundliche Grüsse\n' + (D.mName || ''));
const empfaenger = () => `<div class="emp">${kEmail() ? `<div class="row"><span><span class="hint">E-Mail</span><br><b>${esc(kEmail())}</b></span><button class="btn" data-a="copytxt" data-t="${esc(kEmail())}">Kopieren</button></div>` : ''}
  ${kTel() ? `<div class="row"><span><span class="hint">WhatsApp</span><br><b>${esc(kTel())}</b></span><button class="btn" data-a="copytxt" data-t="${esc(kTel())}">Kopieren</button></div>` : ''}</div>`;
const nEintr = () => D.punkteM.filter(p => p.t.trim() || p.b.trim()).length;
function m3() {
  return `<div class="card legal"><h2 style="color:var(--ink)">Hinweise</h2>${hinweise().map(t => `<p>${esc(t)}</p>`).join('')}</div>
  <div class="card"><h2><span class="num">1</span>Unterschreiben</h2><div class="g2">${fld('Name, Vorname', 'mName')}${fld('Ort', 'ort')}${fld('Datum', 'datum', 'type="date"')}</div>
  <div class="sig"><canvas id="sig" aria-label="Unterschriftsfeld"></canvas><div class="row" style="margin-top:6px"><button class="btn" data-a="sig-clear">Unterschrift löschen</button><span class="hint">Mit dem Finger oder der Maus unterschreiben.</span></div></div></div>
  <div class="card"><h2><span class="num">2</span>${IS_MOBILE ? 'PDF erstellen und teilen' : 'PDF herunterladen'}</h2>
  <p style="margin-top:0">Wenn Sie möchten, schauen Sie das PDF zuerst an. ${IS_MOBILE ? 'Danach auf «PDF erstellen und teilen» tippen: Es öffnet sich das Teilen-Menü Ihres Handys.' : 'Danach auf «PDF herunterladen» klicken. Das PDF landet im Download-Ordner, und eine E-Mail an uns wird geöffnet.'}</p>
  <button class="btn" data-a="preview" style="margin-bottom:10px">PDF-Vorschau ansehen</button><br>
  ${IS_MOBILE ? `<button class="btn pri big" data-a="send">PDF erstellen und teilen</button><p class="hint"><button class="lnk" data-a="pcmail">Stattdessen PDF herunterladen</button></p>` : `<button class="btn pri big" data-a="pcmail">PDF herunterladen</button>`}</div>
  <div class="card"><h2><span class="num">3</span>An ${esc(CONFIG.firma)} senden</h2>
  <p style="margin-top:0">${IS_MOBILE ? 'Wählen Sie im Teilen-Menü <b>Mail</b> oder <b>WhatsApp</b>, tragen Sie diesen Empfänger ein und senden Sie die Nachricht ab.' : 'Hängen Sie das PDF aus dem Download-Ordner an die E-Mail an und senden Sie sie ab.'} Erst dann ist das Protokoll bei uns.</p>
  ${empfaenger()}</div>
  <p class="hint">Ihr Entwurf bleibt auf diesem Gerät gespeichert, bis Sie das Senden bestätigen. <button class="lnk" data-a="deldraft">Entwurf löschen</button></p>`;
}
function vDone() {
  return `<button class="btn" data-a="back3" style="margin-bottom:14px">← Zurück zum Senden</button>
  <section class="hero"><h1>Haben Sie das PDF gesendet?</h1>
  <p>Das Protokoll ist erst bei ${esc(CONFIG.firma)}, wenn Sie die E-Mail oder WhatsApp-Nachricht mit dem PDF abgeschickt haben.</p></section>
  <div class="card">${empfaenger()}</div>
  <div class="row"><button class="btn pri big" data-a="sent">Ja, gesendet</button>${IS_MOBILE ? '<button class="btn" data-a="send">Nochmals teilen</button>' : ''}<button class="btn" data-a="pcmail">PDF nochmals herunterladen</button></div>`;
}
function vThanks() {
  return `<section class="hero"><h1>Vielen Dank!</h1><p>Wir prüfen Ihre Angaben und senden Ihnen das von beiden Seiten unterschriebene Protokoll zurück. Ihr Entwurf auf diesem Gerät ist gelöscht.</p></section>
  <p class="hint">Fragen? ${esc([kEmail(), kTel()].map(x => String(x ?? '').trim()).filter(Boolean).join(' · '))}</p>`;
}

// ----- Prüfung (Vermieterin) -----
function vReview() {
  const o = D.objekt;
  const kd = D.schluessel.filter(k => k.v && k.v.anz && String(k.v.anz).trim() !== String(k.anz).trim());
  const zs = D.zaehler.filter(z => z.stand && (!z.v || z.v.stand !== z.stand));
  const kmV = D.punkteV.filter(p => p.kM);
  let h = `<div class="note">Rücksendung von <b>${esc(D.mName || D.mieter.name)}</b>, unterschrieben am ${esc(fmt(D.datum))}${D.ort ? ' in ' + esc(D.ort) : ''}. Fotos sehen Sie im PDF der Mieterschaft.</div>
  <div class="card"><h2>${esc([o.adresse, o.wohnung].map(x => String(x ?? '').trim()).filter(Boolean).join(', ') || 'Übergabeprotokoll')}</h2>
  ${kd.length ? `<p class="diff">Schlüssel abweichend: ${kd.map(k => esc(k.typ) + ': von Ihnen ' + esc(k.v.anz) + ', Mieterschaft ' + esc(k.anz || '0')).join('; ')}</p>` : ''}
  ${zs.length ? `<p class="hint">Zählerstände der Mieterschaft: ${zs.map(z => esc(z.art) + (z.nr ? ' (' + esc(z.nr) + ')' : '') + ' ' + esc(mitEinheit(z))).join(', ')}</p>` : ''}
  ${D.zKM ? `<p><b>Kommentar Mieterschaft zu den Zählern:</b> ${esc(D.zKM)}</p>` : ''}${D.sKM ? `<p><b>Kommentar Mieterschaft zu den Schlüsseln:</b> ${esc(D.sKM)}</p>` : ''}
  ${D.allgM ? `<div class="hint">Allgemeine Bemerkungen der Mieterschaft</div><p style="margin:4px 0 0;white-space:pre-wrap">${esc(D.allgM)}</p>` : '<p class="hint" style="margin:0">Keine allgemeinen Bemerkungen der Mieterschaft.</p>'}</div>
  ${kmV.length ? `<div class="card"><h2>Kommentare zu Ihren Einträgen</h2>${kmV.map(p => `<p style="margin:0 0 8px"><b>${esc(pTitel(p))}:</b> ${esc(p.kM)}</p>`).join('')}</div>` : ''}
  <h2 style="margin-top:20px">Mängel und Hinweise der Mieterschaft</h2>`;
  if (!D.punkteM.length) h += `<p class="hint">Die Mieterschaft hat keine Einträge erfasst.</p>`;
  h += D.punkteM.map((p, i) => punktKommentar(p, i, 'Vermieterin', `punkteM.${i}.kV`)).join('');
  h += `<div class="card">${area('Allgemeiner Kommentar der Vermieterin (optional)', 'sAllg')}</div>
  <div class="card"><h2>Unterschrift Vermieterin</h2><div class="g2">${fld('Name', 'vName')}${fld('Ort', 'vOrt')}${fld('Datum', 'vDatum', 'type="date"')}</div>
  <div class="sig"><canvas id="sig" aria-label="Unterschriftsfeld Vermieterin"></canvas><div class="row" style="margin-top:6px"><button class="btn" data-a="sig-clear">Unterschrift löschen</button></div></div></div>
  <div class="card"><h2>Finales PDF</h2><div class="row"><button class="btn" data-a="fprev">Vorschau</button><button class="btn pri" data-a="fdl">Finales PDF herunterladen</button>${IS_MOBILE ? '<button class="btn" data-a="fshare">Teilen</button>' : ''}</div>
  <p class="hint">Das finale PDF besteht aus dem unveränderten Protokoll der Mieterschaft, Ihrer Unterschrift im Feld der Vermieterin und einer Seite mit Ihren Kommentaren. Senden Sie es an ${esc(D.mieter.email || 'die Mieterschaft')} und setzen Sie sich in CC.</p></div>`;
  return h;
}

// ---------- Unterschrift ----------
function sigOut(c) {
  const w = 600, h = Math.round(w * c.height / c.width), o = document.createElement('canvas'); o.width = w; o.height = h;
  const x = o.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(c, 0, 0, w, h);
  return o.toDataURL('image/jpeg', 0.85);
}
const imgFmt = d => String(d).startsWith('data:image/png') ? 'PNG' : 'JPEG';
function initSigs() {
  const c = document.getElementById('sig'); if (!c) return;
  const key = MODE === 'review' ? 'sigV' : 'sigM';
  const r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
  const x = c.getContext('2d'); x.scale(dpr, dpr); x.lineWidth = 2.2; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = x.fillStyle = '#0b1630';
  if (D[key]) { const im = new Image(); im.onload = () => x.drawImage(im, 0, 0, r.width, r.height); im.src = D[key]; }
  let d = false, lx = 0, ly = 0;
  const pos = e => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  c.onpointerdown = e => { d = true; c.setPointerCapture(e.pointerId); [lx, ly] = pos(e); x.beginPath(); x.arc(lx, ly, 1.1, 0, 7); x.fill(); };
  c.onpointermove = e => { if (!d) return; const [nx, ny] = pos(e); x.beginPath(); x.moveTo(lx, ly); x.lineTo(nx, ny); x.stroke(); lx = nx; ly = ny; };
  c.onpointerup = c.onpointercancel = () => { if (!d) return; d = false; D[key] = sigOut(c); dirty = true; draftSave(); };
}

// ---------- PDF ----------
const BLUE = [11, 31, 75], SOFT = [238, 241, 247];
function pdfBase(sub) {
  const { jsPDF } = window.jspdf, doc = new jsPDF({ unit: 'mm', format: 'a4' }), M = 15, W = 210;
  doc.setFillColor(...BLUE); doc.rect(0, 0, W, 24, 'F'); doc.setTextColor(255);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.text(Ls(CONFIG.firma), M, 11);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.text('Vermieterin', M, 17);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.text(Ls('Wohnungsübergabeprotokoll'), W - M, 11, { align: 'right' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.text(Ls(sub), W - M, 17, { align: 'right' });
  doc.setTextColor(20);
  const S = { doc, M, W, y: 31 };
  const base = { margin: { left: M, right: M, bottom: 18 }, styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 1.6, textColor: 20, lineColor: [205, 210, 222], lineWidth: 0.1, overflow: 'linebreak' }, headStyles: { fillColor: BLUE, textColor: 255, fontStyle: 'bold' }, theme: 'grid' };
  S.tbl = o => { doc.autoTable(Object.assign({}, base, { startY: S.y }, o)); S.y = doc.lastAutoTable.finalY + 6; };
  S.h = (t, need = 30) => { if (S.y > 297 - 18 - need) { doc.addPage(); S.y = M + 4; } doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...BLUE); doc.text(Ls(t), M, S.y); doc.setTextColor(20); S.y += 2.5; };
  S.kv = rows => S.tbl({ body: rows.map(r => r.map(Ls)), columnStyles: { 0: { fontStyle: 'bold', fillColor: SOFT, cellWidth: 34 }, 2: { fontStyle: 'bold', fillColor: SOFT, cellWidth: 34 } } });
  S.para = (txt, size = 8.5) => { doc.setFont('helvetica', 'normal'); doc.setFontSize(size); const ln = doc.splitTextToSize(Ls(txt), W - 2 * M), lh = size * 0.42; if (S.y + ln.length * lh > 297 - 18) { doc.addPage(); S.y = M + 4; } doc.text(ln, M, S.y + 3); S.y += ln.length * lh + 2; };
  S.footer = label => { const n = doc.getNumberOfPages(); for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFontSize(7.5); doc.setTextColor(120); doc.text(Ls(label), M, 290); doc.text('Seite ' + i + ' von ' + n, W - M, 290, { align: 'right' }); } };
  return S;
}
function angabenRows() {
  const o = D.objekt, m = D.mieter;
  return [
    ['Liegenschaft', [o.liegenschaft, o.objNr && 'Obj.-Nr. ' + o.objNr].map(x => String(x ?? '').trim()).filter(Boolean).join(', '), 'Mieter/in', m.name],
    ['Adresse', [o.adresse, o.plz].map(x => String(x ?? '').trim()).filter(Boolean).join(', '), 'E-Mail', m.email],
    ['Wohnung / Lage', [o.wohnung, o.stockwerk].map(x => String(x ?? '').trim()).filter(Boolean).join(', '), 'Mietbeginn', fmt(D.mietbeginn)],
    ['Schlüsselübergabe', fmt(D.uebergabe), 'Protokoll erfasst', fmt(D.datum) + (D.ort ? ', ' + D.ort : '')]
  ];
}
const fotoTxt = n => n ? n + ' Foto' + (n > 1 ? 's' : '') + ' im Anhang' : '';
function kommPdf(S, v, m) {
  const rows = [v && ['Kommentar Vermieterin', v], m && ['Kommentar Mieter/in', m]].filter(Boolean);
  if (!rows.length) return;
  S.y -= 4; S.tbl({ body: rows.map(r => r.map(Ls)), columnStyles: { 0: { fontStyle: 'bold', fillColor: SOFT, cellWidth: 42 } } });
}
async function buildMieterPdf() {
  await needJsPdf();
  const S = pdfBase('Einzug'), { doc, M, W } = S;
  doc.setProperties({ title: 'Wohnungsübergabeprotokoll ' + Ls(D.objekt.adresse), author: Ls(D.mName), creator: 'Immobase Wohnungsübergabe' });
  S.h('Angaben'); S.kv(angabenRows());
  S.h('Zählerstände');
  const chg = (now, was) => was && String(was).trim() !== String(now).trim() ? now + ' (Vermieterin: ' + was + ')' : now;
  S.tbl({ head: [['Zählerart', 'Zählernummer', 'Zählerstand']].map(r => r.map(Ls)), body: (D.zaehler.length ? D.zaehler : [{ art: '-' }]).map(z => [z.art, z.nr, chg(mitEinheit(z), z.v && z.v.stand && mitEinheit({ art: z.art, stand: z.v.stand }))].map(Ls)) });
  kommPdf(S, D.zKV, D.zKM);
  S.h('Schlüssel');
  S.tbl({ head: [['Bezeichnung', 'Anzahl']].map(r => r.map(Ls)), body: (D.schluessel.length ? D.schluessel : [{ typ: '-' }]).map(k => [k.typ, chg(k.anz || '', k.v && k.v.anz)].map(Ls)), columnStyles: { 1: { cellWidth: 60 } } });
  kommPdf(S, D.sKV, D.sKM);
  S.h('Allgemeine Bemerkungen');
  S.tbl({ body: [['Vermieterin', D.allgV || '-'], ['Mieter/in', D.allgM || '-']].map(r => r.map(Ls)), columnStyles: { 0: { fontStyle: 'bold', fillColor: SOFT, cellWidth: 34 } } });
  const cs = { 0: { cellWidth: 9 }, 1: { cellWidth: 38 }, 2: { cellWidth: 30 }, 3: { cellWidth: 58 } };
  S.h('Mängel und Hinweise der Vermieterin');
  if (!D.punkteV.length) S.para('Keine Einträge.', 9);
  else S.tbl({ head: [['Nr.', 'Titel', 'Raum / Ort', 'Beschreibung', 'Kommentar Mieter/in']], body: D.punkteV.map((p, i) => ['V' + (i + 1), pTitel(p), p.o, p.b, p.kM].map(Ls)), columnStyles: cs });
  S.h('Mängel und Hinweise der Mieterschaft');
  if (!D.punkteM.length) S.para('Keine Einträge. Die Wohnung gilt aus Sicht der Mieterschaft als in Ordnung.', 9);
  else S.tbl({ head: [['Nr.', 'Titel', 'Raum / Ort', 'Beschreibung', 'Fotos']], body: D.punkteM.map((p, i) => ['M' + (i + 1), pTitel(p), p.o, p.b, fotoTxt(p.f.length)].map(Ls)), columnStyles: cs });
  S.h('Hinweise', 40); hinweise().forEach(t => S.para(t, 8));
  S.y += 4; if (S.y > 297 - 18 - 55) { doc.addPage(); S.y = M + 4; }
  S.h('Unterschriften', 50); S.y += 3;
  const cw = (W - 2 * M - 10) / 2, y0 = S.y;
  const sigBox = { page: doc.getCurrentPageInfo().pageNumber, x: M, y: y0, w: cw, h: 28 };
  doc.setDrawColor(120); doc.setFont('helvetica', 'normal');
  doc.setFontSize(8); doc.setTextColor(150); doc.text(Ls('Wird nach Prüfung durch die Vermieterin ergänzt.'), M, y0 + 16); doc.setTextColor(20);
  doc.line(M, y0 + 30, M + cw, y0 + 30); doc.setFontSize(8.5); doc.text(Ls('Für die Vermieterin ' + CONFIG.firma), M, y0 + 34);
  const x2 = M + cw + 10;
  if (D.sigM) { try { const pr = doc.getImageProperties(D.sigM); const ih = Math.min(28, cw * pr.height / pr.width), iw = ih * pr.width / pr.height; doc.addImage(D.sigM, imgFmt(D.sigM), x2, y0 + 1, iw, ih); } catch (e) { /* ohne Bild */ } }
  doc.line(x2, y0 + 30, x2 + cw, y0 + 30); doc.setFontSize(8.5);
  doc.text(Ls('Mieter/in: ' + (D.mName || '')), x2, y0 + 34); doc.setFontSize(7.5); doc.text(Ls([D.ort, fmt(D.datum)].map(x => String(x ?? '').trim()).filter(Boolean).join(', ')), x2, y0 + 38);
  S.y = y0 + 46;
  const mitFoto = D.punkteM.map((p, i) => ({ p, i })).filter(x => x.p.f.length);
  if (mitFoto.length) {
    doc.addPage(); S.y = M + 4; S.h('Fotos der Mieterschaft', 0); S.y += 4;
    const maxW = W - 2 * M, maxH = 110, bottom = 297 - 18;
    mitFoto.forEach(({ p, i }) => {
      if (S.y + 30 > bottom) { doc.addPage(); S.y = M + 4; }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(20);
      doc.text(Ls('M' + (i + 1) + '  ' + pTitel(p) + (p.o.trim() ? ' · ' + p.o.trim() : '')), M, S.y + 3); S.y += 6;
      if (p.b.trim()) { doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); const ln = doc.splitTextToSize(Ls(p.b.trim()), maxW).slice(0, 4); doc.text(ln, M, S.y + 2); S.y += ln.length * 3.8 + 2; }
      p.f.forEach((f, fi) => {
        let iw = maxW, ih = maxH;
        try { const pr = doc.getImageProperties(f), sc = Math.min(maxW / pr.width, maxH / pr.height); iw = pr.width * sc; ih = pr.height * sc; } catch (e) { return; }
        if (S.y + ih + 8 > bottom) { doc.addPage(); S.y = M + 4; }
        try { doc.addImage(f, 'JPEG', M, S.y, iw, ih); doc.setDrawColor(205, 210, 222); doc.rect(M, S.y, iw, ih); } catch (e) { /* Bild übersprungen */ }
        S.y += ih + 2;
        if (p.f.length > 1) { doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(110); doc.text('Foto ' + (fi + 1) + ' von ' + p.f.length, M, S.y + 2.5); doc.setTextColor(20); S.y += 4; }
        S.y += 4;
      });
      S.y += 4;
    });
  }
  S.footer(CONFIG.firma + ' · Übergabeprotokoll · ' + [D.objekt.adresse, D.objekt.wohnung].map(x => String(x ?? '').trim()).filter(Boolean).join(', '));
  const data = JSON.parse(JSON.stringify(D)); data.sigM = ''; data.sigBox = sigBox;
  data.punkteM.forEach(p => { p.fc = p.f.length; delete p.f; });
  doc.addMetadata('<immobase:wup>' + MARK_A + bytesToB64(new TextEncoder().encode(JSON.stringify(data))) + MARK_B + '</immobase:wup>', 'https://immobase.ch/ns/wup/3.0/');
  return doc.output('blob');
}
async function buildFinalPdf() {
  await needJsPdf(); await needPdfLib();
  const S = pdfBase('Kommentar der Vermieterin'), { doc, M, W } = S;
  S.h('Kommentar der Vermieterin');
  S.para('Zum Übergabeprotokoll der Mieterschaft (' + [D.mName || D.mieter.name, fmt(D.datum)].map(x => String(x ?? '').trim()).filter(Boolean).join(', ') + '), ' + [D.objekt.adresse, D.objekt.plz, D.objekt.wohnung].map(x => String(x ?? '').trim()).filter(Boolean).join(', ') + '.', 9);
  S.y += 5;
  S.h('Mängel und Hinweise der Mieterschaft');
  if (!D.punkteM.length) S.para('Die Mieterschaft hat keine Einträge erfasst.', 9);
  else S.tbl({ head: [['Nr.', 'Titel', 'Raum / Ort', 'Beschreibung', 'Kommentar Vermieterin']], body: D.punkteM.map((p, i) => ['M' + (i + 1), pTitel(p), p.o, p.b, p.kV || ''].map(Ls)), columnStyles: { 0: { cellWidth: 9 }, 1: { cellWidth: 38 }, 2: { cellWidth: 30 }, 3: { cellWidth: 58 } } });
  if (D.sAllg) { S.h('Allgemeiner Kommentar'); S.para(D.sAllg, 9); S.y += 2; }
  S.y += 6; if (S.y > 297 - 18 - 50) { doc.addPage(); S.y = M + 4; }
  const cw = (W - 2 * M - 10) / 2, y0 = S.y;
  if (D.sigV) { try { const pr = doc.getImageProperties(D.sigV); const ih = Math.min(28, cw * pr.height / pr.width); doc.addImage(D.sigV, imgFmt(D.sigV), M, y0 + 1, ih * pr.width / pr.height, ih); } catch (e) { /* ohne Bild */ } }
  doc.setDrawColor(120); doc.setFont('helvetica', 'normal'); doc.line(M, y0 + 30, M + cw, y0 + 30); doc.setFontSize(8.5);
  doc.text(Ls('Für die Vermieterin ' + CONFIG.firma + (D.vName ? ': ' + D.vName : '')), M, y0 + 34);
  doc.setFontSize(7.5); doc.text(Ls([D.vOrt, fmt(D.vDatum)].map(x => String(x ?? '').trim()).filter(Boolean).join(', ')), M, y0 + 38);
  S.footer(CONFIG.firma + ' · Anhang: Kommentar der Vermieterin');
  const stBytes = doc.output('arraybuffer');

  const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
  const pdf = await PDFDocument.load(REVIEW_BYTES, { updateMetadata: false });
  const b = D.sigBox;
  if (b && D.sigV && b.page >= 1 && b.page <= pdf.getPageCount()) {
    const pg = pdf.getPage(b.page - 1), H = pg.getHeight(), k = 72 / 25.4;
    pg.drawRectangle({ x: b.x * k, y: H - (b.y + 29) * k, width: b.w * k, height: 29 * k, color: rgb(1, 1, 1) });
    const png = imgFmt(D.sigV) === 'PNG' ? await pdf.embedPng(D.sigV) : await pdf.embedJpg(D.sigV), sc = png.scale(1);
    const ih = Math.min(b.h, b.w * sc.height / sc.width), iw = ih * sc.width / sc.height;
    pg.drawImage(png, { x: b.x * k, y: H - (b.y + 1 + ih) * k, width: iw * k, height: ih * k });
    const f = await pdf.embedFont(StandardFonts.Helvetica);
    pg.drawText(Ls([D.vName, D.vOrt, fmt(D.vDatum)].map(x => String(x ?? '').trim()).filter(Boolean).join(', ') + ' - Kommentar im Anhang'), { x: b.x * k, y: H - (b.y + 38) * k, size: 7.5, font: f, color: rgb(0.1, 0.1, 0.1) });
  }
  const sp = await PDFDocument.load(stBytes);
  (await pdf.copyPages(sp, sp.getPageIndices())).forEach(p => pdf.addPage(p));
  pdf.setTitle('Wohnungsübergabeprotokoll ' + Ls(D.objekt.adresse) + ' (final)');
  pdf.setProducer('Immobase Wohnungsübergabe');
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}
async function readReturn(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  let s = ''; for (let i = 0; i < buf.length; i += 8192) s += String.fromCharCode.apply(null, buf.subarray(i, i + 8192));
  const i = s.lastIndexOf(MARK_A), j = s.indexOf(MARK_B, i);
  if (i < 0 || j < 0) throw new Error('In diesem PDF sind keine Protokolldaten enthalten. Bitte das PDF einlesen, das die Mieterschaft mit dieser App erstellt hat.');
  const data = JSON.parse(new TextDecoder().decode(b64ToBytes(s.slice(i + MARK_A.length, j).replace(/\s+/g, ''))));
  if (!data || !Array.isArray(data.punkteM)) throw new Error('Die Protokolldaten im PDF sind unvollständig.');
  if (s.includes('Kommentar der Vermieterin')) toast('Hinweis: Dieses PDF enthält bereits einen Kommentar der Vermieterin.');
  data.punkteM.forEach(p => { p.kV = p.kV || ''; });
  return { data, bytes: buf };
}
const fbase = () => [D.objekt.adresse || 'Wohnung', D.mName || D.mieter.name || ''].map(x => String(x ?? '').trim()).filter(Boolean).join(' ');

// ---------- Ereignisse ----------
async function withBusy(btn, label, fn) {
  if (busy) return; busy = true; const old = btn.textContent; btn.disabled = true; btn.textContent = label;
  try { await fn(); } catch (e) { toast(e.message || 'Es ist ein Fehler aufgetreten.'); console.error(e); }
  finally { busy = false; if (btn.isConnected) { btn.disabled = false; btn.textContent = old; } }
}
function rerender() { const y = scrollY; render(); scrollTo(0, y); }
function goStep(n) { step = n; render(); scrollTo(0, 0); }
async function makeLink() { LINK = location.origin + location.pathname + '#d=' + await pack(vorlageForLink(D)); }
function validateSend() {
  const probs = [];
  if (!String(D.mName || '').trim()) probs.push('Name fehlt');
  if (!D.sigM) probs.push('Unterschrift fehlt');
  
  return probs;
}

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-a]'); if (!b || b.tagName === 'INPUT') return;
  const A = b.dataset.a, i = +b.dataset.i;
  if (A === 'new') { D = newVorlage(); MODE = 'prep'; step = 0; LINK = ''; dirty = true; render(); return scrollTo(0, 0); }
  if (A === 'readpdf') return $('#pdfin').click();
  if (A === 'home') {
    if (dirty && b.dataset.ok !== '1') { b.dataset.ok = '1'; b.textContent = 'Wirklich abbrechen?'; setTimeout(() => { if (b.isConnected) { b.dataset.ok = ''; b.textContent = 'Abbrechen'; } }, 4000); return; }
    MODE = 'home'; D = null; dirty = false; REVIEW_BYTES = null; history.replaceState(null, '', location.pathname); render(); return scrollTo(0, 0);
  }
  if (A === 'step') return goStep(+b.dataset.n);
  if (A === 'next') return goStep(step + 1);
  if (A === 'prev') return goStep(step - 1);
  if (A === 'mklink') return withBusy(b, 'Wird erstellt …', async () => { await makeLink(); step = 3; render(); toast('Link erstellt.'); });
  if (A === 'copy') { try { await navigator.clipboard.writeText(LINK); toast('Link kopiert.'); } catch (err) { const s = getSelection(), rg = document.createRange(); rg.selectNodeContents($('#linkbox')); s.removeAllRanges(); s.addRange(rg); toast('Link markiert: jetzt kopieren.'); } return; }
  if (A === 'testm') { LINKV = await unpack(LINK.split('#d=')[1]); D = toMieter(LINKV); const dr = await draftGet(LINKV.id); if (dr && dr.D) D = dr.D; MODE = 'mieter'; step = 0; render(); toast('Ansicht der Mieterschaft (Vorschau).'); return scrollTo(0, 0); }
  if (A === 'sharelink') { try { await navigator.share({ title: 'Wohnungsübergabe ' + (D.objekt.adresse || ''), url: LINK }); } catch (err) { /* abgebrochen */ } return; }
  if (A === 'deldraft') {
    if (b.dataset.ok !== '1') { b.dataset.ok = '1'; b.textContent = 'Wirklich alle Eingaben löschen?'; return; }
    clearTimeout(draftTimer); await draftDel(D.id); D = toMieter(LINKV); dirty = false; step = 0; DONE = ''; render(); scrollTo(0, 0); toast('Entwurf gelöscht.'); return;
  }
  if (A === 'copytxt') { try { await navigator.clipboard.writeText(b.dataset.t); toast('Kopiert: ' + b.dataset.t); } catch (err) { toast(b.dataset.t); } return; }
  if (A === 'back3') { DONE = ''; step = 4; render(); return scrollTo(0, 0); }
  if (A === 'sent') { clearTimeout(draftTimer); await draftDel(D.id); dirty = false; DONE = 'thanks'; return render(); }
  if (A === 'ov-close') return closePreview();
  if (A === 'ov-send') { closePreview(); const sb = document.querySelector('.card [data-a=send]'); if (sb) sb.click(); return; }
  if (A === 'ov-dl') { closePreview(); const sb = document.querySelector('.card [data-a=pcmail]'); if (sb) sb.click(); return; }
  if (A === 'ov-fdl' || A === 'ov-fshare') { closePreview(); const sb = document.querySelector('.card [data-a=' + (A === 'ov-fdl' ? 'fdl' : 'fshare') + ']'); if (sb) sb.click(); return; }
  if (A === 'preview') {
    return withBusy(b, 'Vorschau wird erstellt …', async () => {
      const keep = D.punkteM; D.punkteM = keep.filter(p => p.t.trim() || p.b.trim() || p.f.length);
      let blob; try { blob = await buildMieterPdf(); } finally { D.punkteM = keep; }
      await showPreview(blob, `<button class="btn" data-a="ov-close">Zurück</button>${IS_MOBILE ? '<button class="btn pri" data-a="ov-send">PDF erstellen und teilen</button>' : '<button class="btn pri" data-a="ov-dl">PDF herunterladen</button>'}`);
    });
  }
  if (A === 'send' || A === 'pcmail') {
    const probs = validateSend();
    if (probs.length) { toast(probs.join(' · ')); if (DONE) { DONE = ''; step = 4; render(); } else if (step !== 4) goStep(4); return; }
    return withBusy(b, 'PDF wird erstellt …', async () => {
      const keep = D.punkteM; D.punkteM = keep.filter(p => p.t.trim() || p.b.trim() || p.f.length);
      let blob; try { blob = await buildMieterPdf(); } finally { D.punkteM = keep; }
      const name = safeName('Uebergabeprotokoll ' + fbase() + ' ' + D.datum) + '.pdf';
      if (A === 'pcmail') { await download(blob, name); if (kEmail() && !IS_MOBILE) { const a = document.createElement('a'); a.href = mailHref(); a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); } toast('PDF ist im Download-Ordner. Bitte an die E-Mail anhängen.'); DONE = 'ask'; return render(); }
      const res = await shareFile(blob, name, 'Übergabeprotokoll ' + (D.objekt.adresse || ''));
      if (res === 'downloaded') toast('PDF ist im Download-Ordner. Bitte an ' + (kEmail() || CONFIG.firma) + ' senden.');
      if (res !== 'aborted') { DONE = 'ask'; render(); }
    });
  }
  if (A === 'fprev' || A === 'fdl' || A === 'fshare') {
    if (!D.sigV) return toast('Bitte zuerst unterschreiben.');
    return withBusy(b, A === 'fprev' ? 'Vorschau wird erstellt …' : 'PDF wird erstellt …', async () => {
      const blob = await buildFinalPdf(), name = safeName('Uebergabeprotokoll ' + fbase() + ' final') + '.pdf';
      if (A === 'fprev') return showPreview(blob, `<button class="btn" data-a="ov-close">Zurück</button><button class="btn pri" data-a="ov-fdl">Herunterladen</button>${IS_MOBILE ? '<button class="btn" data-a="ov-fshare">Teilen</button>' : ''}`);
      if (A === 'fdl') { await download(blob, name); dirty = false; return toast('Finales PDF heruntergeladen. An die Mieterschaft senden, sich selbst in CC.'); }
      const res = await shareFile(blob, name);
      if (res !== 'aborted') { dirty = false; toast(res === 'shared' ? 'Finales PDF geteilt.' : 'Finales PDF heruntergeladen.'); }
    });
  }
  dirty = true;
  if (A === 'add-p') { const arr = b.dataset.arr; D[arr].push(arr === 'punkteM' ? Object.assign(mkPunkt(), { f: [] }) : mkPunkt()); if (MODE === 'prep') LINK = ''; render(); const c = document.querySelectorAll('.pk'); const last = c[c.length - 1]; if (last) { last.scrollIntoView({ block: 'center' }); last.querySelector('input')?.focus(); } return; }
  else if (A === 'del-p') { if (b.dataset.ok !== '1') { b.dataset.ok = '1'; toast('Nochmals × tippen, um Eintrag ' + (i + 1) + ' zu entfernen.'); return; } D[b.dataset.arr].splice(i, 1); }
  else if (A === 'del-foto') D.punkteM[i].f.splice(+b.dataset.f, 1);
  else if (A === 'add-z') D.zaehler.push({ art: '', nr: '', stand: '' });
  else if (A === 'del-z') D.zaehler.splice(i, 1);
  else if (A === 'add-s') D.schluessel.push({ typ: '', anz: '' });
  else if (A === 'del-s') D.schluessel.splice(i, 1);
  else if (A === 'sig-clear') { D[MODE === 'review' ? 'sigV' : 'sigM'] = ''; }
  else return;
  if (MODE === 'prep') LINK = '';
  draftSave();
  rerender();
});
document.addEventListener('input', e => {
  const k = e.target.dataset && e.target.dataset.k; if (!k || !D) return;
  setPath(D, k, e.target.value); dirty = true; draftSave();
  const mz = k.match(/^zaehler\.(\d+)\.art$/); if (mz) { const u = document.getElementById('u-' + mz[1]); if (u) u.textContent = einheit(e.target.value); }
  if (MODE === 'prep' && LINK) { LINK = ''; const lb = $('#linkbox'); if (lb) lb.textContent = 'Geändert: bitte Link neu erstellen.'; bar('prep'); }
});
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'pdfin') {
    const f = t.files[0]; t.value = ''; if (!f) return;
    try { const { data, bytes } = await readReturn(f); D = data; REVIEW_BYTES = bytes; D.vName = D.vName || CONFIG.kontaktName || ''; D.vOrt = D.vOrt || CONFIG.ort; D.vDatum = today(); D.sigV = ''; D.sAllg = ''; MODE = 'review'; dirty = true; render(); scrollTo(0, 0); }
    catch (err) { toast(err.message || 'PDF konnte nicht gelesen werden.'); }
    return;
  }
  if (t.dataset.foto) {
    const p = D.punkteM[+t.dataset.foto], fs = [...t.files]; t.value = '';
    for (const f of fs) { try { p.f.push(await compress(f)); } catch (err) { toast('Ein Bild konnte nicht gelesen werden.'); } }
    dirty = true; draftSave(); return rerender();
  }
  if (t.tagName === 'SELECT' && t.dataset.k && D) { setPath(D, t.dataset.k, t.value); dirty = true; if (MODE === 'prep') LINK = ''; }
});

async function boot() {
  const h = location.hash;
  if (h.startsWith('#d=')) {
    try {
      const V = await unpack(h.slice(3)); if (!V || !V.objekt) throw new Error(); LINKV = V; D = toMieter(V); MODE = 'mieter'; step = 0;
      await draftCleanup();
      const dr = V.id ? await draftGet(V.id) : null;
      if (dr && dr.D) { D = dr.D; const t = new Date(dr.saved); setTimeout(() => toast('Ihre Eingaben vom ' + pad(t.getDate()) + '.' + pad(t.getMonth() + 1) + '. ' + pad(t.getHours()) + ':' + pad(t.getMinutes()) + ' wurden wiederhergestellt.'), 300); }
    }
    catch (e) { $('#app').innerHTML = `<div class="card"><h2>Link unvollständig</h2><p>Der Link konnte nicht gelesen werden. Bitte öffnen Sie ihn direkt aus der E-Mail oder kopieren Sie ihn vollständig. Bei Problemen wenden Sie sich an ${esc(CONFIG.kontaktEmail || CONFIG.firma)}.</p></div>`; return; }
  } else MODE = 'home';
  render();
}
window.addEventListener('hashchange', () => { if (!dirty) boot(); });
boot();
