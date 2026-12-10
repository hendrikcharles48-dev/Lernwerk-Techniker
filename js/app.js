// Lernwerk Techniker: App-Hülle mit Heute, Fächer, Einfügen, Fehlerbuch und Mehr.
import { tabelleHTML } from './aufgabenarten.js';
import { esc, dayStr, dayLong, daysBetween, plural, fmtNum, markdown, plainText, uid, shuffle, addDays, norm } from './util.js';
import { parseBlocks, summary, TEMPLATE } from './parser.js';
import * as st from './store.js';
import { $, $$, icon, row, list, seg, sw, empty, on, push, initTabs, showTab, tab, openSheet, toast, copyText, readClipboard, progress, ring, fachIcon, confirmBox, refreshAll, refreshTop, initEdgeSwipe, initTabSwipe, hinweisTabellenbuch } from './ui.js';
import { topicPage, runSession, sortForPractice, fachProgress, topicProgress, openTrainer, askClaude, shrinkImage, noteReader, firstLine, itemTitle, lernwegOffen, lernwegStand, nachAlter } from './engine.js';
import { mehrPage, unterrichtPage, termineDetail, termEditor, datensicherung, applyTheme, applyNebel, hoerPage, probePage, notenEditor } from './extra.js';
import { prefs } from './db.js';
import { saeulen, stapel, standVon, balken } from './diagramm.js';
import { lernplan } from './srs.js';
import { bereinigen } from './svg.js';
import * as sicherung from './sicherung.js';
import { laden as skizzenLaden } from './skizzen.js';
import { canSpeak, readAloud } from './speech.js';
import * as rueckfall from './rueckfall.js';
import * as lernseiten from './lernseiten.js';
import * as eingang from './eingang.js';
import { arbeitsZettel, zettelStand as arbeitsZettelStand, istGelernt } from './arbeitszettel.js';
import { beiSchreibfehler } from './db.js';

export const VERSION = '1.55.0';

/* ===== Heute ===== */
// Kurze, wechselnde Sätze für den Start. Ohne Druck.
const MUT = [
  'Erst planen, dann fräsen.',
  'Wiederholen ist Schlichten.',
  'Fehler sind Messwerte.',
  'Ein bisschen besser als gestern reicht.',
  'Kurz und oft schlägt lang und selten.',
  'Fünf Minuten sind ein Anfang.',
  'Sauber gespannt ist halb gefräst.'
];
function gruss() {
  const h = new Date().getHours();
  return h < 5 ? 'Noch wach?' : h < 11 ? 'Moin!' : h < 18 ? 'Hallo!' : 'Guten Abend!';
}
// Bausteine der Startseite. Reihenfolge und Sichtbarkeit stellst du unten unter „Startseite anpassen“ ein.
const START_TEILE = [
  ['arbeit', 'Klassenarbeiten'], ['heute', 'Heute lernen'],
  ['spruch', 'Spruch des Tages'], ['tag', 'Fortschritt heute'], ['unterricht', 'Fächer-Stapel Unterricht'], ['alles', 'Alles, Mini und Arbeit'],
  ['wahl', 'Lernzeit, Fragen und Mini'], ['imunterricht', 'Im Unterricht'], ['weiter', 'Weiter, wo du warst'], ['seiten', 'Lernseiten wiederholen'], ['kacheln', 'Trainer und Hörmodus'], ['woche', 'Diese Woche']
];
// Auf der Startseite stehen zuerst nur die Klassenarbeiten und Heute lernen. Alles andere lässt sich unter Startseite anpassen einschalten.
const START_AN = ['arbeit', 'heute'];
export function startLayout() {
  const l = (prefs.get('startLayout', null) || []).filter(x => START_TEILE.some(t => t[0] === x.id));
  // Neue Bausteine kommen hinter ihren Vorgänger aus der Grundreihenfolge
  START_TEILE.forEach(([id], k) => {
    if (l.some(x => x.id === id)) return;
    const vor = k ? l.findIndex(x => x.id === START_TEILE[k - 1][0]) : -1;
    l.splice(vor + 1, 0, { id, an: START_AN.includes(id) });
  });
  return l;
}
function startAnpassen() {
  openSheet({
    title: 'Startseite anpassen',
    render(body) {
      const l = startLayout();
      const name = id => START_TEILE.find(t => t[0] === id)[1];
      body.innerHTML = `<p class="src">Schalte aus, was du nicht brauchst. Mit den Pfeilen änderst du die Reihenfolge.</p>
        <div class="list">${l.map((x, k) => `<div class="row sa-row"><span class="row-main"><span class="row-t">${esc(name(x.id))}</span></span>
          <button class="sa-b" data-a="hoch" data-d="${k}" ${k ? '' : 'disabled'} aria-label="nach oben">${icon('chev', 'sa-hoch')}</button><button class="sa-b" data-a="runter" data-d="${k}" ${k < l.length - 1 ? '' : 'disabled'} aria-label="nach unten">${icon('chev', 'sa-runter')}</button>
          <label class="switch"><input type="checkbox" data-sw="an" data-k="${k}" ${x.an ? 'checked' : ''}><span></span></label></div>`).join('')}</div>
        <button class="btn wide" data-a="zurueck">Wie am Anfang</button>`;
      const speichern = neu => { prefs.set('startLayout', neu); this.render(body); refreshAll(); };
      on(body, {
        hoch: k => { const n = startLayout(); k = +k; [n[k - 1], n[k]] = [n[k], n[k - 1]]; speichern(n); },
        runter: k => { const n = startLayout(); k = +k; [n[k + 1], n[k]] = [n[k], n[k + 1]]; speichern(n); },
        'sw:an': (v, el) => { const n = startLayout(); n[+el.dataset.k].an = v; prefs.set('startLayout', n); refreshAll(); },
        zurueck: () => { prefs.set('startLayout', null); this.render(body); refreshAll(); }
      });
    }
  });
}
let wahlOffen = null;
// Welches Fach vorne im Stapel liegt
let stapelVorne = null;
// Welche Klassenarbeit vorne im Stapel liegt
let kaVorne = null;
// Aufklappen ohne Neuzeichnen: der Inhalt liegt schon da und schiebt sich weich auf. So springt die Seite nicht.
const fold = (k, offen, inner) => `<div class="fold ${offen ? 'offen' : ''}" data-fold="${esc(k)}"><div class="fold-in">${inner}</div></div>`;
function falten(b, k, offen) { const z = b.querySelectorAll(`[data-fold="${CSS.escape(k)}"]`); z.forEach(x => x.classList.toggle('offen', offen)); return z.length > 0; }
// Stapel wie im Wallet: die angetippte Karte geht an ihrer Stelle auf, die Karten darunter rutschen nach unten, die anderen schieben sich zusammen
function stapelOeffnen(el) {
  const k = el.closest('.sk'), s = k && k.parentElement;
  if (!k) return null;
  if (!k.classList.contains('offen')) {
    for (const x of s.children) { if (!x.classList.contains('sk')) continue; const o = x === k; x.classList.toggle('offen', o); const kn = x.querySelector('.st-kopf'); if (kn) kn.setAttribute('aria-expanded', o); }
    setTimeout(() => k.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 420);
  }
  return k.dataset.k;
}
// Weiter, wo du warst: Lernseite, Trainer oder Thema wieder öffnen
function weiterOeffnen() { const pl = st.place(); if (pl.art === 'seite' && pl.noteId) return lernseiten.oeffnen(pl.noteId); if (pl.art === 'trainer' && pl.datei) openTrainer(pl.tid, 'trainer/' + pl.datei); else push(topicPage(pl.tid, pl.tab)); }
// Aktive Fächer als Kartenstapel: vorne das Fach, das dran ist, dahinter die anderen zum Antippen
function aktivStapel(gruppen) {
  if (!gruppen) {
    gruppen = [];
    for (const x of st.kvGet('aktuell', []).map(id => st.thema(id)).filter(Boolean)) { let g = gruppen.find(y => y.f.id === x.fach.id); if (!g) gruppen.push(g = { f: x.fach, t: [] }); g.t.push(x.thema); }
    for (const g of gruppen) { const q2 = st.buildQueue(900, { tids: g.t.map(t => t.id), mitFehlern: true }); g.n = q2.items.length; g.min = Math.max(1, Math.round(q2.sekunden / 60)); }
    gruppen.sort((a, c) => c.n - a.n);
    const vi = gruppen.findIndex(g => g.f.id === stapelVorne);
    if (vi > 0) gruppen.unshift(gruppen.splice(vi, 1)[0]);
    return { gruppen };
  }
  const namen = g => esc(g.t.map(t => t.name).join(', '));
  if (!gruppen.length) return { gruppen, html: `<div class="stapel"><button class="st-k vorne leer" data-a="unterricht"><small>Im Unterricht</small><b>Was ist gerade dran?</b><span class="st-th">Tippe hier und wähle deine Themen. Dann liegen deine Fächer hier als Stapel.</span><span class="st-unten"><span></span><span class="pill">Themen wählen</span></span></button></div>` };
  const offenId = gruppen.some(g => g.f.id === stapelVorne) ? stapelVorne : gruppen[0].f.id;
  return { gruppen, html: `<div class="stapel">${gruppen.map(g => { const o = g.f.id === offenId; return `<div class="st-k sk ${o ? 'offen' : ''}" data-k="${esc(g.f.id)}" style="--fc:${g.f.farbe}">
    <button class="st-kopf" data-a="stapel" data-d="${esc(g.f.id)}" aria-expanded="${o}"><small>${namen(g)}</small><b>${esc(g.f.name)}</b><span class="st-rechts"><span class="st-tage"><b>${g.n}</b><small>offen</small></span></span></button>
    <div class="fold"><div class="fold-in"><div class="sk-in"><span class="st-unten"><span class="st-n"><b>${g.n}</b><small>${g.n ? 'offen · ' + g.min + ' Min' : 'nichts fällig'}</small></span><span class="st-knoepfe">${gruppen.length > 1 ? `<button class="pill leise" data-a="lernU">Alle</button>` : ''}<button class="pill" data-a="lernF" data-d="${esc(g.f.id)}">${icon('play')}Start</button></span></span></div></div></div></div>`; }).join('')}</div>` };
}
// Hintergrund „Fachfarben“: Farben der aktiven Fächer, sonst feste Farben
function nebelFarben(l) {
  const f = [...new Set(l)].concat(['#FF9F0A', '#0A84FF', '#00C7BE', '#BF5AF2']).slice(0, 4);
  f.forEach((c, i) => document.documentElement.style.setProperty('--n' + (i + 1), c));
}
// Arbeit aus der Kennung am Knopf, sonst die nächste
const arbeitAus = id => (id && st.S.exams.find(e => e.id === id)) || st.nextExam(dayStr());
const heute = {
  title: 'Heute',
  large: false,
  render(b) {
    const today = dayStr();
    const d0 = new Date(); d0.setHours(0, 0, 0, 0);
    const doy = Math.floor((d0 - new Date(d0.getFullYear(), 0, 0)) / 86400000);
    const T = {};
    // Aufgeklappt oder zu, je Baustein. Die Wahl bleibt auf dem Gerät.
    const aufS = prefs.get('startAuf', {}) || {};
    const istAuf = (k, vorgabe) => (aufS[k] == null ? vorgabe : !!aufS[k]);
    const aufK = (k, vorgabe) => `data-a="auf" data-d="${esc(k)}|${vorgabe ? 1 : 0}" aria-expanded="${istAuf(k, vorgabe)}"`;
    // Kopf: Gruß und Datum in einer Zeile
    let h = `<div class="kopf"><span>${esc(new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }))}</span><b>${esc(gruss())}</b></div>`;
    T.spruch = `<p class="spruch">${icon('sparkle')}<span>${esc(MUT[doy % MUT.length])}</span></p>`;
    // Nach der Arbeit: Note und schwache Themen eintragen, die kommen dann öfter dran
    const spaeter = prefs.get('auswertungSpaeter', {}) || {};
    const ausw = st.S.exams.filter(e => e.datum < today && daysBetween(e.datum, today) <= 30 && e.note == null && e.prozent == null && !(st.kvGet('auswertungAus', []) || []).includes(e.id) && !((spaeter[e.id] || '') > today)).sort((a, c) => (a.datum < c.datum ? 1 : -1))[0];
    if (ausw) h += `<div class="banner ausw"><span>${icon('exam')}</span><span><b>Wie lief ${esc(ausw.fach)} am ${esc(dayLong(ausw.datum))}?</b> Trag die Note ein${(ausw.themaIds || []).length ? ' und tipp an, welche Themen schlecht liefen. Die kommen dann öfter dran' : ''}.<span class="ausw-k"><button class="btn small filled" data-a="auswerten" data-d="${ausw.id}">Auswerten</button><button class="btn small" data-a="auswSpaeter" data-d="${ausw.id}">Später</button><button class="btn small" data-a="auswNein" data-d="${ausw.id}">Keine Note</button></span></span></div>`;
    // Neu im Eingang: Blöcke, die Claude in dein privates Repository gelegt hat, warten auf deine Vorschau
    const eo = eingang.offen();
    if (eo.length) h += `<button class="banner" data-a="eingang">${icon('paste')}<span><b>Neu in deinem Eingang:</b> ${esc(eo.map(o => o.titel).join(', '))}. Tippe hier für die Vorschau.</span></button>`;
    // Speichern fehlgeschlagen, zum Beispiel weil der Speicher voll ist: deutlich warnen, bis es angetippt wurde
    if (prefs.get('speicherFehler', null)) h += `<button class="banner warn" data-a="speicherfehler">${icon('save')}<span><b>Speichern hat nicht geklappt.</b> Wahrscheinlich ist der Speicher des iPhones voll. Mach Platz und tippe hier für eine Sicherung.</span></button>`;
    if (sicherung.pausiert()) h += `<button class="banner warn" data-a="backup">${icon('cloud')}<span><b>Der Abgleich ist pausiert.</b> Du hast eine Rückfall-Kopie geladen. Tippe hier und entscheide, wie es weitergeht.</span></button>`;
    else if (sicherung.aktiv() && sicherung.fehler()) h += `<button class="banner warn" data-a="backup">${icon('cloud')}<span><b>Sicherung klappt nicht.</b> ${esc(sicherung.fehler())}</span></button>`;
    else if (st.backupDue()) h += `<button class="banner warn" data-a="backup">${icon('save')}<span><b>Zeit für eine Sicherung.</b> Deine letzte Sicherung ist älter als 14 Tage. Tippe hier.</span></button>`;
    const qu = unterrichtQueue(), qa = allesQueue();
    // Heute: ein schmaler Fortschritt für den ganzen Tag. Was offen ist, steht direkt an den Lernknöpfen.
    const q = st.buildQueue(900);
    const erledigt = st.S.events.filter(e => e.zeit >= d0.getTime() && e.ok != null && e.art !== 'ansatz').length;
    const offen = q.items.length;
    const anteil = erledigt + offen ? erledigt / (erledigt + offen) : 1;
    // Fortschritt heute als kleine Pillen: Serie und geschafft
    const serie0 = st.lernSerie();
    T.tag = `<div class="tag-pillen">${serie0 >= 1 ? `<span>${icon('flame')}${plural(serie0, 'Tag', 'Tage')}</span>` : ''}<span>${offen ? `${erledigt} von ${erledigt + offen} geschafft` : erledigt ? `${icon('check')}Alles geschafft` : 'Gerade nichts fällig'}</span></div>`;
    const minuten = x => Math.max(1, Math.round(x.sekunden / 60));
    // Aus welchen Themen die offenen Übungen kommen, als kleine Schilder im Knopf
    const themenTags = items => {
      const by = new Map();
      for (const it of items) { const k = it.art === 'fehler' ? 'Fehlerbuch' : (st.thema(it.tid) || { thema: { name: '' } }).thema.name; if (k) by.set(k, (by.get(k) || 0) + 1); }
      const l = [...by].sort((a, c) => c[1] - a[1]);
      return l.length ? `<span class="lern-tags">${l.slice(0, 3).map(([k, n]) => `<span>${esc(k)} ${n}</span>`).join('')}${l.length > 3 ? `<span>und ${l.length - 3} weitere</span>` : ''}</span>` : '';
    };
    // Zwei kompakte Lernknöpfe nebeneinander. Aus welchen Themen es kommt, steht aufklappbar darunter.
    const gruppen = aktivStapel().gruppen;
    T.unterricht = aktivStapel(gruppen).html;
    // Alles wiederholen, Mini und die nächste Arbeit als drei kleine Kacheln
    const exN = st.nextExam(today), dN = exN ? daysBetween(today, exN.datum) : null;
    T.alles = `<div class="kach3"><button data-a="lernA"><small>Alles</small><b>${qa.faellig ? qa.faellig + ' fällig' : 'nichts fällig'}</b></button><button data-a="mini"><small>Mini</small><b>2 Min</b></button>${exN ? `<button class="k-arbeit" data-a="exam" data-d="${exN.id}"><small>${esc(exN.fach)}</small><b>${dN === 0 ? 'heute' : dN === 1 ? 'morgen' : dN + ' Tage'}</b></button>` : `<button data-a="trainerAlle"><small>Trainer</small><b>öffnen</b></button>`}</div>`;
    const tagsU = aktTids().length ? themenTags(qu.items) : '', tagsA = qa.faellig ? themenTags(qa.items) : '';
    // Lernzeit und Fragen vor dem Start wählen. Die letzte Wahl bleibt.
    // Zwei Knöpfe nebeneinander. Antippen klappt die Optionen auf, eine Wahl klappt sie wieder zu.
    const zeitWert = prefs.get('lernzeit', '10'), zeitText = (ZEITEN.find(z => z[0] === zeitWert) || ZEITEN[2])[1];
    const modusText = (st.MODI.find(m => m[0] === st.modus()) || st.MODI[0])[1];
    // Jeder Knopf klappt seine Optionen als Spalte darunter auf
    const wk = (k, l, v, opts, cur) => `<div class="lw-col"><button class="lw-k ${wahlOffen === k ? 'on' : ''}" data-a="wahl" data-d="${k}" aria-expanded="${wahlOffen === k}"><small>${l}</small><b>${esc(v)}</b>${icon('chev', 'lw-chev')}</button>
      ${wahlOffen === k ? `<div class="lw-liste">${opts.map(([v2, l2]) => `<button class="${v2 === cur ? 'on' : ''}" data-a="waehle" data-d="${k}|${esc(v2)}">${esc(l2)}${v2 === cur ? icon('check') : ''}</button>`).join('')}</div>` : ''}</div>`;
    const dranAuf = istAuf('dran', false);
    const dran = tagsU || tagsA ? `<button class="auf-zeile ${dranAuf ? 'on' : ''}" ${aufK('dran', false)}>Was drankommt ${icon('chev', 'lw-chev')}</button>${dranAuf ? `<div class="dran">${tagsU ? `<div><small>Unterricht</small>${tagsU}</div>` : ''}${tagsA ? `<div><small>Alles wiederholen</small>${tagsA}</div>` : ''}</div>` : ''}` : '';
    T.wahl = `<div class="lernwahl"><div class="lw-knoepfe">${wk('zeit', 'Lernzeit', zeitText, ZEITEN, zeitWert)}${wk('modus', 'Fragen', modusText, st.MODI, st.modus())}<button class="mini" data-a="mini" aria-label="Mini: 2 Minuten, eine Trainer-Aufgabe und Karten">${icon('bolt')}<span><b>Mini</b><small>2 Min</small></span></button></div>${dran}</div>`;
    // Heute lernen: eine Karte mit Zahl und Start. Start nimmt den Unterricht, sonst alles Fällige, sonst eine Mini-Runde.
    const hZiel = aktTids().length && qu.items.length ? 'lernU' : qa.faellig ? 'lernA' : 'mini';
    const hWahl = istAuf('hwahl', false), hMin = Math.max(1, Math.round(q.sekunden / 60));
    T.heute = `<div class="st-k vorne heute-k"><small>${serie0 >= 2 ? serie0 + ' Tage am Stück · ' : ''}${erledigt ? erledigt + ' geschafft' : 'Dein Plan für heute'}</small><b>Heute lernen</b>
      <span class="st-th">${hZiel === 'lernU' ? 'Zuerst dein Unterricht, dann was fällig ist.' : hZiel === 'lernA' ? 'Wiederholen, was fällig ist.' : erledigt ? 'Alles geschafft. Eine Mini-Runde geht immer.' : 'Gerade ist nichts fällig. Eine Mini-Runde geht immer.'}</span>
      <button class="hk-wahl ${hWahl ? 'on' : ''}" ${aufK('hwahl', false)}>${esc(zeitText)} · ${esc(modusText)}${icon('chev', 'lw-chev')}</button>${fold('hwahl', hWahl, T.wahl)}
      <span class="st-unten"><span class="st-n"><b>${offen}</b><small>${offen ? 'offen · ' + hMin + ' Min' : 'nichts offen'}</small></span><span class="st-knoepfe">${hZiel === 'lernU' && qa.faellig ? `<button class="pill leise" data-a="lernA">Alles</button>` : hZiel !== 'mini' ? `<button class="pill leise" data-a="mini">Mini</button>` : ''}<button class="pill" data-a="${hZiel}">${icon('play')}${hZiel === 'mini' ? 'Mini' : 'Start'}</button></span></span></div>`;
    const aktT = st.kvGet('aktuell', []).map(id => st.thema(id)).filter(Boolean);
    T.imunterricht = `<button class="unt-zeile" data-a="unterricht">${icon('check')}<b>Im Unterricht</b><span class="unt-tags">${aktT.length ? aktT.map(({ fach: f, thema: t }) => `<span class="tag" style="--fc:${f.farbe}">${esc(t.name)}</span>`).join('') : '<span class="muted">nichts angewählt, tippe hier</span>'}</span>${aktT.length ? `<span class="muted">${aktT.length}</span>` : ''}${icon('chev', 'chev')}</button>`;
    // Neue Themen im Unterricht mit offenem Lernweg: erst verstehen und im Trainer üben
    const wege = aktT.filter(x => lernwegOffen(x.thema.id));
    // Lernwege sind eingeklappt: eine Zeile mit der Zahl, aufgeklappt alle Wege
    if (wege.length) {
      const wAuf = istAuf('wege', false);
      T.imunterricht += `<button class="unt-zeile auf-z ${wAuf ? 'on' : ''}" ${aufK('wege', false)}>${icon('target')}<b>Lernwege</b><span class="unt-tags"><span class="muted">${wege.length} offen</span></span>${icon('chev', 'lw-chev')}</button>`;
      if (wAuf) T.imunterricht += `<div class="lweg-start">${wege.slice(0, 4).map(({ fach: f, thema: t }) => `<button data-a="topic" data-d="${t.id}" style="--fc:${f.farbe}">${icon('target')}<span><b>${esc(t.name)}</b><small>Schritt ${lernwegStand(t.id) + 1} von 3</small></span>${icon('chev', 'chev')}</button>`).join('')}${wege.length > 4 ? `<button class="lweg-alle" data-a="unterricht">Alle ${wege.length} unter Im Unterricht</button>` : ''}</div>`;
    }
    // Weiter, wo du warst: das zuletzt geöffnete Thema oder der zuletzt genutzte Trainer
    const pl = st.place();
    if (pl && pl.art === 'seite' && st.S.notes.some(n => n.id === pl.noteId)) T.weiter = `<button class="unt-zeile" data-a="weiter">${icon('repeat')}<b>Weiter</b><span class="unt-tags"><span class="tag" style="--fc:#FF9F0A">${esc(pl.titel || 'Lernseite')}</span><span class="muted">Lernseite</span></span>${icon('chev', 'chev')}</button>`;
    else if (pl && pl.tid && st.thema(pl.tid)) { const w = st.thema(pl.tid); T.weiter = `<button class="unt-zeile" data-a="weiter">${icon('repeat')}<b>Weiter</b><span class="unt-tags"><span class="tag" style="--fc:${w.fach.farbe}">${esc(w.thema.name)}</span><span class="muted">${pl.art === 'trainer' ? 'Trainer' : 'Thema'}</span></span>${icon('chev', 'chev')}</button>`; }
    // Lernseiten wiederholen: in wachsenden Abständen, Seiten zur nächsten Arbeit zuerst
    const fs = lernseiten.faellig();
    const sAuf = istAuf('seiten', fs.length === 1);
    if (fs.length) T.seiten = `<button class="unt-zeile auf-z ${sAuf ? 'on' : ''}" ${aufK('seiten', fs.length === 1)}>${icon('book')}<b>Lernseiten</b><span class="unt-tags"><span class="muted">${fs.length} zum Wiederholen</span></span>${icon('chev', 'lw-chev')}</button>`
      + (sAuf ? `<div class="seiten-wdh">${fs.slice(0, 5).map(({ n, tage }) => `<button class="count-plan" data-a="seite" data-d="${n.id}">${icon('repeat')}<span><b>${esc(n.titel || 'Lernseite')}</b><small>${tage == null ? 'Noch nicht geübt. Durchgehen und die Mini-Prüfungen machen.' : 'Wiederholen: zuletzt vor ' + plural(tage, 'Tag', 'Tagen') + (n.quote != null ? ', ' + n.quote + ' % richtig' : '')}</small></span>${icon('chev', 'chev')}</button>`).join('')}</div>` : '');
    // Alle kommenden Klassenarbeiten. Jede ist eine Zeile zum Aufklappen, die nächste ist offen.
    const arbeitKarte = (ex, erste, stapel) => {
      const d = daysBetween(today, ex.datum);
      const bereit = st.bereitschaft(ex);
      const f = st.fach(ex.fachId);
      const tops = (ex.themaIds || []).map(id => st.thema(id)).filter(Boolean);
      const kAuf = istAuf('ka:' + ex.id, erste);
      const kopfHTML = `<button class="count-main" ${aufK('ka:' + ex.id, erste)}>
        <div class="count-head"><span class="count-badge"><b>${d === 0 ? '!' : d}</b><small>${d === 0 ? 'heute' : d === 1 ? 'Tag' : 'Tage'}</small></span><span class="count-name"><div class="count-t">${esc(ex.fach)}</div><div class="muted">${esc(dayLong(ex.datum))}</div></span>${bereit != null ? `<span class="bereit">${ring(bereit / 100, 40, bereit >= 75 ? 'var(--green)' : bereit >= 45 ? 'var(--orange)' : 'var(--red)', `<b>${bereit}</b>`)}</span>` : ''}${icon('chev', 'lw-chev')}</div></button>`;
      if (!kAuf && !stapel) return `<div class="card count ka" style="--fc:${f ? f.farbe : 'var(--accent)'}">${kopfHTML}</div>`;
      // Aufgeklappt: der heutige Tag aus dem Lernplan, Lernzettel, Lernseiten und Probeklausur
      const tag = planHeute(ex, today);
      const themenOffen = istAuf('kt:' + ex.id, false);
      const themenListe = tops.length ? `<div class="count-tops">${tops.map(t => { const p = topicProgress(t.thema.id); return `<div class="ct"><span>${esc(t.thema.name)}</span>${progress(p || 0, f ? f.farbe : null)}</div>`; }).join('')}</div>` : ex.themen ? `<div class="muted count-tops">${esc(ex.themen)}</div>` : '';
      const mehr = `<div class="count-fuss">${themenListe ? `<button class="count-auf ${themenOffen ? 'on' : ''}" ${aufK('kt:' + ex.id, false)}>${tops.length ? plural(tops.length, 'Thema', 'Themen') : 'Themen'} ${icon('chev', 'lw-chev')}</button>` : '<span></span>'}<button class="count-more" data-a="exam" data-d="${ex.id}">Lernplan ${icon('chev', 'chev')}</button></div>${themenListe ? fold('kt:' + ex.id, themenOffen, themenListe) : ''}`;
      const fuss = !tag || !tag.aufgabe && !tag.fertig ? mehr
        : tag.fertig
          ? `<div class="count-plan fertig">${icon('check')}<span><b>Tagesziel erreicht.</b></span></div>
            <div class="count-weiter">${tag.danach ? `<button data-a="plantag" data-d="${ex.id}"><b>Nächsten Tag vorziehen</b></button>` : ''}<button data-a="planschwach" data-d="${ex.id}"><b>Schwächen üben</b></button></div>${mehr}`
          : (zuLesen(ex, tag.aufgabe) ? `<button class="count-plan" data-a="planlesen" data-d="${ex.id}">${icon('book')}<span><b>Heute: erst lesen, dann üben</b><small>${esc(st.thema(zuLesen(ex, tag.aufgabe)).thema.name)} im Lernzettel lesen und abhaken.</small></span>${icon('chev', 'chev')}</button>` : '')
            + `<button class="count-plan" data-a="plantag" data-d="${ex.id}">${icon('bolt')}<span><b>${tag.aufgabe.art === 'schwach' ? 'Heute: Schwächen üben' : tag.aufgabe.vor ? 'Heute lernen, du bist vorne' : 'Heute lernen'}</b><small>${esc(tag.aufgabe.text)}</small></span>${icon('chev', 'chev')}</button>${mehr}`;
      const abd = st.abdeckung(ex);
      const abdHTML = abd.gesamt ? `<div class="count-abd">${progress(abd.gesehen / abd.gesamt, 'var(--accent)')}<small>${abd.gesehen} von ${abd.gesamt} Fragen geübt, ${abd.sitzt} sitzen.</small></div>` : '';
      const fehlen = st.fehlendeThemen(ex);
      // Kurz vor der Arbeit: eine Probeklausur wie im Ernstfall zeigt am besten, was noch fehlt
      const lp = st.letzteProbe(ex.id);
      const probeHTML = d >= 1 && d <= 3 && tops.length && !(lp && daysBetween(lp.datum, today) <= 3)
        ? `<button class="count-plan" data-a="probeJetzt" data-d="${ex.id}">${icon('exam')}<span><b>Probeklausur machen</b><small>Wie im Ernstfall, ohne Tipps.</small></span>${icon('chev', 'chev')}</button>`
        : lp && d >= 0 ? `<div class="count-probe muted small">${icon('exam')} Letzte Probeklausur: ${lp.proz} %${st.noteAusProzent(lp.proz) ? ', Note ' + st.noteAusProzent(lp.proz) : ''}</div>` : '';
      // Lernzettel zur Arbeit und Lernseiten aus dem Chat nebeneinander als kleine Knöpfe
      const zs = tops.length ? arbeitsZettelStand(ex) : null;
      const kl = [];
      if (zs) kl.push(`<button data-a="zettel" data-d="${ex.id}">${icon('book')}<span><b>Lernzettel</b><small>${zs.ok} von ${zs.n} gelernt</small></span></button>`);
      lernseiten.seitenFuerArbeit(ex).slice(0, 3).forEach(n => kl.push(`<button data-a="seite" data-d="${n.id}">${icon('book')}<span><b>${esc(n.titel)}</b><small>Lernseite</small></span></button>`));
      const zettelHTML = kl.length ? `<div class="count-klein">${kl.join('')}</div>` : '';
      const fehlenHTML = fehlen.length ? `<button class="count-fehlt" data-a="exam" data-d="${ex.id}">${icon('plus')}<span>${fehlen.length === 1 ? '1 neues Thema fehlt' : fehlen.length + ' neue Themen fehlen'} noch in der Arbeit: ${esc(fehlen.map(t => t.name).join(', '))}</span>${icon('chev', 'chev')}</button>` : '';
      const geschrHTML = d === 0 ? `<div class="count-geschr"><small>Geschrieben?</small><div class="count-weiter"><button data-a="auswerten" data-d="${ex.id}"><b>Note eintragen</b></button><button data-a="geschrieben" data-d="${ex.id}"><b>Note kommt später</b></button></div></div>` : '';
      const inhalt = `${abdHTML}${geschrHTML}${zettelHTML}${fehlenHTML}${probeHTML}${fuss}`;
      if (stapel) return inhalt;
      return `<div class="card count ka auf" style="--fc:${f ? f.farbe : 'var(--accent)'}">${kopfHTML}${inhalt}</div>`;
    };
    const arbeiten = st.offeneArbeiten(today);
    const kaKopf = `<div class="sec-h sec-h-btn"><span>Klassenarbeiten</span><button class="link" data-a="newexam">Neu</button></div>`;
    if (arbeiten.length) {
      const kaOffen = arbeiten.some(e => e.id === kaVorne) ? kaVorne : arbeiten[0].id;
      T.arbeit = kaKopf + `<div class="stapel ka-stapel">${arbeiten.map(e => { const d = daysBetween(today, e.datum), f = st.fach(e.fachId), o = e.id === kaOffen, br = st.bereitschaft(e);
        return `<div class="st-k sk ${o ? 'offen' : ''}" data-k="${e.id}" style="--fc:${f ? f.farbe : '#FF8A3D'}"><button class="st-kopf" data-a="kaAuf" data-d="${e.id}" aria-expanded="${o}"><small>${esc(dayLong(e.datum))}</small><b>${esc(e.fach)}</b><span class="st-rechts">${br != null ? `<span class="bereit">${ring(br / 100, 36, '#fff', `<b>${br}</b>`)}</span>` : ''}<span class="st-tage"><b>${d === 0 ? '!' : d}</b><small>${d === 0 ? 'heute' : d === 1 ? 'Tag' : 'Tage'}</small></span></span></button>
          <div class="fold"><div class="fold-in"><div class="ka ka-in">${arbeitKarte(e, true, true)}</div></div></div></div>`; }).join('')}</div>`;
    } else T.arbeit = kaKopf + `<button class="ka-leer" data-a="newexam">${icon('plus')}<span><b>Keine Arbeit eingetragen</b><small>Tippe hier und trag die nächste ein. Dann plant die App dein Lernen bis dahin.</small></span></button>`;
    // Trainer und Hörmodus: je eine Kachel. Die Trainer liegen dahinter in Ordnern nach Fach.
    const tr = trainerOrdnerListe(today);
    const fae = tr.reduce((n, o) => n + o.due, 0);
    T.kacheln = `<div class="tr-grid">`;
    if (tr.length) T.kacheln += `<button class="tr-tile" data-a="trainerAlle" style="--fc:#5E5CE6"><span class="tr-ic">${icon('tools')}</span><b>Trainer</b><small>${plural(tr.reduce((n, o) => n + o.n, 0), 'Trainer', 'Trainer')} in ${tr.length} Ordnern${fae ? ' · ' + fae + ' fällig' : ''}</small></button>`;
    T.kacheln += `<button class="tr-tile" data-a="hoer" style="--fc:#30D158"><span class="tr-ic">${icon('ear')}</span><b>Hörmodus</b><small>Folgen und Abfragen</small></button></div>`;
    const w = st.weekStats();
    const mon = new Date(); mon.setHours(0, 0, 0, 0); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
    const aq = st.ansatzQuote(mon.getTime());
    const tage = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
    const heuteIdx = (new Date().getDay() + 6) % 7;
    const serie = st.lernSerie();
    const wAuf2 = istAuf('woche', true);
    const wKurz = w.n ? plural(w.aktiv, 'Tag', 'Tagen') + ', ' + plural(w.n, 'Übung', 'Übungen') + (serie >= 2 ? ', ' + serie + ' Tage am Stück' : '') : 'noch nichts geübt';
    T.woche = `<button class="sec-auf ${wAuf2 ? 'on' : ''}" ${aufK('woche', true)}><span>Diese Woche</span><small>${esc(wKurz)}</small>${icon('chev', 'lw-chev')}</button>`;
    if (wAuf2) T.woche += `<div class="card week">${serie >= 2 ? `<div class="serie">${icon('flame')}<span><b>${serie} Tage</b> am Stück gelernt. Ein freier Tag pro Woche bricht die Serie nicht.</span></div>` : ''}${w.n ? saeulen(w.uebTage.map((n, i) => ({ label: tage[i], n, ok: w.okTage[i], aktiv: i === heuteIdx })), { titel: 'Übungen pro Tag', legende: [['dg-voll', 'beim ersten Mal gewusst'], ['dg-hell', 'mit Hilfe oder falsch']] }) : `<div class="week-days">${w.tage.map((n, i) => `<div class="wd ${n ? 'on' : ''} ${i === heuteIdx ? 'now' : ''}"><span>${n ? icon('check') : ''}</span><small>${tage[i]}</small></div>`).join('')}</div>`}
      <div class="muted">${w.n ? 'An ' + plural(w.aktiv, 'Tag', 'Tagen') + ' gelernt, ' + plural(w.n, 'Übung', 'Übungen') + ', davon ' + w.ok + ' beim ersten Mal gewusst.' : 'Noch nichts geübt diese Woche. Fünf Minuten reichen für den Anfang.'}</div>${aq.n ? `<div class="week-ansatz">${icon('target')}<span>Ansatz sofort erkannt: <b>${aq.ok} von ${aq.n}</b>. Das ist dein wichtigster Wert.</span></div>` : ''}</div>`;
    // Lernknöpfe nebeneinander, Zeilen wie Im Unterricht und Weiter als eine Gruppe
    const lay = startLayout().filter(x => x.an && T[x.id]);
    const PAAR = [], GRUPPE = ['imunterricht', 'weiter', 'seiten'];
    for (let i = 0; i < lay.length; i++) {
      const id = lay[i].id;
      if (PAAR.includes(id) && lay[i + 1] && PAAR.includes(lay[i + 1].id)) { h += `<div class="lern-paar">${T[id]}${T[lay[i + 1].id]}</div>`; i++; continue; }
      if (GRUPPE.includes(id)) { let g = ''; while (i < lay.length && GRUPPE.includes(lay[i].id)) g += T[lay[i++].id]; i--; h += `<div class="sgrp">${g}</div>`; continue; }
      h += T[id];
    }
    h += `<button class="sa-link" data-a="anpassen">${icon('list')} Startseite anpassen</button>`;
    b.innerHTML = h;
    nebelFarben(gruppen.map(g => g.f.farbe));
    on(b, {
      anpassen: () => startAnpassen(),
      waehle: d => { const [k, v] = d.split('|'); wahlOffen = null; if (k === 'zeit') prefs.set('lernzeit', v); else st.setModus(v); this.render(b); },
      backup: () => push(datensicherung()),
      eingang: () => { const o = eingang.offen()[0]; if (!o) return; insText = o.text; insMode = 'block'; insEingang = o.id; insResult = null; showTab('plus'); },
      speicherfehler: () => { prefs.set('speicherFehler', null); push(datensicherung()); },
      plantag: id => planTagLernen(arbeitAus(id), 'plan'),
      planlesen: id => { const e = arbeitAus(id); const t = planHeute(e, dayStr()); const tid = t && zuLesen(e, t.aufgabe); if (tid) push(arbeitsZettel(e.id, tid)); },
      planschwach: id => planTagLernen(arbeitAus(id), 'schwach'),
      exam: id => push(termineDetail(id)),
      zettel: id => push(arbeitsZettel(id)),
      auswerten: id => { const e = st.S.exams.find(x => x.id === id); if (e) notenEditor(e); },
      geschrieben: async id => { await st.arbeitGeschrieben(id); toast('Gut gemacht! Nach der Note frage ich später.', 6000, { label: 'Rückgängig', onClick: async () => { await st.arbeitNichtGeschrieben(id); refreshTop(); } }); this.render(b); },
      auswSpaeter: id => { const sp = Object.assign({}, prefs.get('auswertungSpaeter', {}) || {}); sp[id] = addDays(dayStr(), 3); prefs.set('auswertungSpaeter', sp); toast('Ich frage in drei Tagen wieder.'); this.render(b); },
      auswNein: async id => { await st.kvSet('auswertungAus', [...(st.kvGet('auswertungAus', []) || []), id]); toast('Alles klar, ich frage nicht mehr.'); this.render(b); },
      seite: id => lernseiten.oeffnen(id),
      probeJetzt: id => { const e = arbeitAus(id); if (e) push(probePage(e)); },
      newexam: () => termEditor({}),
      lernU: () => lernenUnterricht(),
      lernF: id => lernenUnterricht(lernzeit(), aktTids().filter(t => ((st.thema(t) || {}).fach || {}).id === id)),
      stapel: (id, el) => { stapelVorne = stapelOeffnen(el); },
      kaAuf: (id, el) => { kaVorne = stapelOeffnen(el); },
      mini: () => (aktTids().length ? lernenUnterricht(MINI) : lernenAlles(MINI)),
      arbeitThemen: () => { prefs.set('arbeitThemenOffen', !prefs.get('arbeitThemenOffen', false)); this.render(b); },
      auf: (d, el) => { const [k, v] = d.split('|'); const a = Object.assign({}, prefs.get('startAuf', {}) || {}); a[k] = !(a[k] == null ? v === '1' : a[k]); prefs.set('startAuf', a);
        if (falten(b, k, a[k])) { el.classList.toggle('on', a[k]); el.setAttribute('aria-expanded', a[k]); } else this.render(b); },
      wahl: k => { wahlOffen = wahlOffen === k ? null : k; this.render(b); },
      'seg:zeit': v => { prefs.set('lernzeit', v); wahlOffen = null; this.render(b); },
      'seg:modus': v => { wahlOffen = null; st.setModus(v); this.render(b); },
      trmix: () => trainerGemischt(),
      trainer: d => { const i = d.indexOf('|'); openTrainer(d.slice(0, i), d.slice(i + 1)); },
      trainerAlle: () => push(trainerSeite()),
      hoer: () => push(hoerPage()),
      lernA: () => lernenAlles(),
      unterricht: () => push(unterrichtPage()),
      topic: tid => push(topicPage(tid)),
      weiter: () => weiterOeffnen()
    });
  }
};
// Trainer nach Fach gruppiert, mit Anzahl und fälligen
function trainerOrdnerListe(today) {
  const ordner = new Map(), seen = new Set();
  for (const f of st.faecher()) for (const t of f.themen) for (const x of t.trainer || []) {
    if (seen.has(x.datei)) continue;
    seen.add(x.datei);
    const c = st.card('t:' + t.id);
    if (!ordner.has(f.id)) ordner.set(f.id, { f, n: 0, due: 0 });
    const o = ordner.get(f.id); o.n++; if (c && c.faellig <= today) o.due++;
  }
  return [...ordner.values()];
}
// Alle Trainer: gemischt oder in Ordnern nach Fach
function trainerSeite() {
  return {
    title: 'Trainer',
    render(b) {
      const today = dayStr();
      const tr = trainerOrdnerListe(today);
      let h = `<div class="tr-grid"><button class="tr-tile tr-all" data-a="trmix"><span class="tr-ic">${icon('mix')}</span><b>Alle Trainer gemischt</b><small>Aufgaben aus allen Trainern durcheinander, ohne Themenhinweis</small></button>`;
      h += `<button class="tr-tile" data-a="umst" style="--fc:#FF9F0A"><span class="tr-ic">${icon('formula')}</span><b>Umstellen, schwer</b><small>Zeile für Zeile selbst, die gesuchte Größe steht mehrfach oder im Nenner</small></button>`;
      h += tr.map(({ f, n, due }) => `<button class="tr-tile" data-a="ordner" data-d="${esc(f.id)}" style="--fc:${f.farbe}"><span class="tr-ic">${icon(fachIcon(f))}</span><b>${esc(f.kurz && f.kurz.length > 3 ? f.kurz : f.name)}</b><small>${plural(n, 'Trainer', 'Trainer')}${due ? ' · ' + due + ' fällig' : ''}</small></button>`).join('') + '</div>';
      b.innerHTML = h;
      on(b, { trmix: () => trainerGemischt(), umst: () => umstellenSchwer(), ordner: fid => push(trainerOrdner(fid)) });
    }
  };
}
// Formeln umstellen auf schwerem Niveau: die schweren Aufgaben aus „Gleichungen und Formeln umstellen“,
// dazu Umstellungen aus Formeln der Themen, die schon dran waren. Unabhängig von den freigeschalteten Stufen.
function umstellenSchwer() {
  const tid = 'ma-umstellen';
  const alle = st.thema(tid) ? st.topicItems(tid).filter(i => i.art === 'umstellen') : [];
  const schwer = nachAlter(alle.filter(i => i.stufe === 3));
  const rest = nachAlter(gelernteTids().filter(t => t !== tid).flatMap(t => st.topicItems(t).filter(i => i.art === 'umstellen')));
  let items = [...schwer.slice(0, 4), ...rest.slice(0, 2)];
  if (items.length < 6) items = items.concat(schwer.slice(4), nachAlter(alle.filter(i => i.stufe !== 3))).slice(0, 6);
  if (!items.length) { toast('Für das Umstellen gibt es noch keine Aufgaben.'); return; }
  runSession(shuffle(items), 'Umstellen, schwer', { onClose: () => refreshTop() });
}
const kurzListe = n => n.length > 3 ? n.slice(0, 3).join(', ') + ' und ' + (n.length - 3) + ' weitere' : n.join(', ');
// Ordner eines Fachs: alle Trainer dieses Fachs, fällige zuerst
function trainerOrdner(fid) {
  return {
    title: (st.fach(fid) || { name: 'Trainer' }).name,
    render(b) {
      const f = st.fach(fid), today = dayStr();
      const by = new Map();
      for (const t of (f ? f.themen : [])) for (const x of t.trainer || []) {
        if (!by.has(x.datei)) by.set(x.datei, { x, t, namen: [], due: false });
        const o = by.get(x.datei), c = st.card('t:' + t.id);
        o.namen.push(t.name); if (c && c.faellig <= today) o.due = true;
      }
      const rows = [...by.values()].map(o => ({ due: o.due, html: row({ a: 'trainer', d: o.t.id + '|' + o.x.datei, icon: fachIcon(f), color: f.farbe, title: o.x.titel, sub: (o.due ? 'fällig · ' : '') + kurzListe(o.namen.map(n => n.replace(/^[^:]{3,30}:\s*/, ''))) }) }));
      rows.sort((a, c) => c.due - a.due);
      b.innerHTML = rows.length ? list(rows.map(r => r.html)) : empty('In diesem Fach gibt es keine Trainer.');
      on(b, { trainer: d => { const i = d.indexOf('|'); openTrainer(d.slice(0, i), d.slice(i + 1)); } });
    }
  };
}
// Zwei Wege zum Lernen auf der Startseite:
// Unterricht: nur die Themen, die gerade im Unterricht dran sind.
// Alles: alles, was schon einmal dran war, gemischt und ohne Themenhinweis.
const aktTids = () => st.kvGet('aktuell', []).filter(id => st.thema(id));
// Themen, die schon dran waren: angewählt oder schon einmal geübt
function gelernteTids() {
  const akt = new Set(aktTids());
  const nach = st.nacharbeitThemen();
  const fertig = new Set(st.abgeschlosseneTids());
  return st.allTids().filter(t => akt.has(t) || fertig.has(t) || nach.has(t) || st.card('t:' + t) || st.topicItems(t).some(i => st.card(i.id)));
}
// Lernzeit: n Fragen, min Minuten (dann endet die Runde sauber), rechnen Anzahl Rechenaufgaben
const ZEITEN = [['2', '2 Min'], ['5', '5 Min'], ['10', '10 Min'], ['20', '20 Min'], ['f10', '10 Fragen'], ['f20', '20 Fragen']];
const MINI = { n: 4, min: 2, rechnen: 1 };
export function lernzeit() {
  const v = prefs.get('lernzeit', '10');
  // Vor allem gemischte Trainer-Aufgaben: Eine Rechenaufgabe braucht etwa 2 bis 3 Minuten, dazwischen ein paar Karten
  const z = { 2: MINI, 5: { n: 5, min: 5, rechnen: 2 }, 10: { n: 8, min: 10, rechnen: 4 }, 20: { n: 14, min: 20, rechnen: 8 }, f10: { n: 10, rechnen: 7 }, f20: { n: 20, rechnen: 14 } }[v];
  return z || { n: 8, min: 10, rechnen: 4 };
}
// Mindestens die Hälfte zum Mitrechnen: Rechen- und Umstellaufgaben, die du Schritt für Schritt löst
const zumRechnen = it => it.art === 'aufgabe' || it.art === 'umstellen' || it.art === 'rechenweg';
// Eine Runde hat etwa 12 Übungen: 6 zum Mitrechnen, 6 andere. Fällige Übungen gehen vor.
export function mitRechnen(items, tids, n = 12, halb = n / 2) {
  const rechnen = items.filter(zumRechnen).slice(0, halb);
  const ids = new Set(items.map(i => i.id));
  if (rechnen.length < halb) rechnen.push(...mixAufgaben(tids, halb).filter(i => !ids.has(i.id)).slice(0, halb - rechnen.length));
  const rest = items.filter(i => !zumRechnen(i)).slice(0, n - rechnen.length);
  return shuffle([...rechnen, ...rest]);
}
// Rechenaufgaben verschiedener Themen im Wechsel, zuerst die mit Ansatz-Frage
function mixAufgaben(tids, n) {
  const pick = (lists, out) => { for (let r = 0; out.length < n && lists.some(l => l.length); r++) for (const l of lists) if (l.length && out.length < n) out.push(l.shift()); };
  // Je Thema zuerst die Aufgaben, die noch nie oder am längsten nicht dran waren.
  // Themen, deren Aufgaben am längsten her sind, kommen zuerst an die Reihe.
  const alter = l => (l.length ? Math.min(...l.map(i => { const c = st.card(i.id); return c ? (c.zeit || 1) : 0; })) : Infinity);
  const ordnen = lists => lists.filter(l => l.length).sort((a, b) => Math.floor(alter(a) / 864e5) - Math.floor(alter(b) / 864e5));
  const ts = shuffle([...tids]);
  const mitAnsatz = ordnen(ts.map(t => nachAlter(st.uebItems(t).filter(i => i.art === 'aufgabe' && i.aufgabe.ansatz))));
  const rest = ordnen(ts.map(t => nachAlter(st.uebItems(t).filter(i => (i.art === 'aufgabe' && !i.aufgabe.ansatz) || i.art === 'umstellen'))));
  const out = [];
  pick(mitAnsatz, out);
  pick(rest, out);
  return out;
}
/* ===== Lernplan: der heutige Tag =====
 * Der Lernplan rechnet rückwärts bis zur Arbeit und beginnt an einem festen Tag (planStart).
 * Erledigt wird immer der nächste offene Plantag. Wer mehr lernen will, zieht den nächsten Tag vor,
 * dann läuft der Plan schneller durch und am Ende bleiben freie Tage für Schwächen.
 * Der Wiederholtag direkt vor der Arbeit bleibt an seinem Platz.
 * Liegt ein Thema in einer Runde unter 60 % richtig, kommt es am nächsten Plantag zusätzlich dran.
 */
// Kurz oder lang richtet sich nach dem Tag, an dem wirklich gelernt wird (Dienstag und Donnerstag sind volle Tage)
const leichtAm = d => [2, 4].includes(new Date(d + 'T12:00').getDay());
const planText = (p, leicht = p.leicht) => (p.art === 'wiederholen' ? 'Alles wiederholen und Fehlerbuch' : p.themen.map(x => x.thema.name + (x.neu ? '' : ' wiederholen')).join(', ')) + (leicht ? ' · kurz, voller Tag' : '');
function planTage(ex, today) {
  const tops = (ex.themaIds || []).map(t => st.thema(t)).filter(Boolean).map(t => t.thema);
  return tops.length ? lernplan(ex.datum, tops, st.planStart(ex, today)) : [];
}
// Erst lesen, dann üben: das erste neue Thema des Plantags, das im Lernzettel noch nicht abgehakt ist
function zuLesen(ex, auf) {
  if (!auf || auf.art !== 'plan' || !auf.p || auf.p.art !== 'lernen') return null;
  const x = auf.p.themen.find(y => y.neu && st.thema(y.thema.id) && !istGelernt(ex.id, y.thema.id));
  return x ? x.thema.id : null;
}
function planHeute(ex, today) {
  const tage = planTage(ex, today);
  if (!tage.length || !tage.some(x => x.datum >= today)) return null;
  const erl = st.planErledigt(ex);
  const fertig = Object.values(erl).includes(today);
  const offen = tage.filter(x => x.datum >= today && !erl[x.datum]);
  // Der Wiederholtag kommt erst an seinem eigenen Tag dran
  const naechster = offen.find(x => x.art !== 'wiederholen' || x.datum === today) || null;
  const nach = st.planNachholen(ex).map(t => st.thema(t).thema.name);
  const mitNach = t => t + (nach.length ? ' · nochmal: ' + nach.join(', ') : '');
  const aufgabe = naechster ? { art: 'plan', p: naechster, text: mitNach(planText(naechster, leichtAm(today))), vor: naechster.datum > today }
    : offen.length ? { art: 'schwach', text: 'Du bist vorgearbeitet. Heute deine Schwächen üben.' } : null;
  // Nach dem Tagesziel: Was käme als Nächstes, und darf es vorgezogen werden?
  const danach = naechster && naechster.art === 'lernen' ? naechster : null;
  return { aufgabe, fertig, danach, danachText: danach ? mitNach(planText(danach, leichtAm(today))) : '', erl, tage };
}

// Die schwächsten Fragen der Arbeit: offene Fehler, falsch beantwortete und wackelnde Fragen,
// dazu schwache Themen und Themen zum Nachholen. Gibt es nichts Schwaches, die unsichersten Fragen.
function schwachItems(ex, n) {
  const tids = ex.themaIds || [];
  const out = [], ids = new Set();
  const rein = it => { if (it && !ids.has(it.id)) { ids.add(it.id); out.push(it); } };
  shuffle(st.S.errors.filter(e => !e.erledigt && tids.includes(e.tid))).slice(0, Math.ceil(n / 3)).forEach(e => rein(st.errorItem(e)));
  const nach = new Set(st.planNachholen(ex));
  const alle = tids.flatMap(t => st.uebItems(t));
  const wert = it => {
    const c = st.S.cards.get(it.id);
    let w = 0;
    if (c) { if (c.falsch) w += 2 + Math.min(3, c.falsch); if (c.stufe <= 1) w += 2; else if (c.stufe <= 2) w += 1; }
    if (nach.has(it.tid)) w += 2;
    if (st.staerke(it.tid).stufe === 'schwach') w += 1;
    return w;
  };
  const schwach = shuffle(alle).map(it => [it, wert(it)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).map(x => x[0]);
  schwach.forEach(rein);
  const echt = out.length;
  if (out.length < n) sortForPractice(alle.filter(it => { const c = st.S.cards.get(it.id); return !c || c.stufe < 4; })).forEach(rein);
  return { items: out, echt };
}

// Eine Runde auswerten: Themen unter 60 % kommen zum Nachholen, Themen ab 80 % sind wieder raus
async function planAuswerten(ex, res) {
  const proThema = new Map();
  for (const r of res) { if (!r.it.tid) continue; const x = proThema.get(r.it.tid) || { n: 0, ok: 0 }; x.n++; if (r.erg === 'richtig') x.ok++; proThema.set(r.it.tid, x); }
  const nach = new Set(st.planNachholen(ex));
  const schlecht = [];
  for (const [tid, x] of proThema) {
    if (x.n < 3) continue;
    const q = x.ok / x.n;
    if (q < 0.6) { nach.add(tid); schlecht.push(tid); } else if (q >= 0.8) nach.delete(tid);
  }
  await st.planNachholenSetzen(ex, [...nach]);
  return schlecht.map(t => st.thema(t)).filter(Boolean).map(t => t.thema.name);
}

// art: 'plan' lernt den nächsten offenen Plantag (auch vorgezogen), 'schwach' übt die Schwächen
export function planTagLernen(ex, art) {
  if (!ex) return;
  const today = dayStr();
  const tag = planHeute(ex, today);
  if (!tag) return;
  const z = lernzeit();
  let items, titel, minuten = z.min, planTag;
  const auf = tag.fertig ? (art === 'schwach' || !tag.danach ? { art: 'schwach' } : { art: 'plan', p: tag.danach, vor: true }) : (art === 'schwach' ? { art: 'schwach' } : tag.aufgabe);
  if (!auf) return;
  if (auf.art === 'schwach') {
    const w = schwachItems(ex, z.n);
    items = shuffle(w.items.slice(0, z.n));
    if (!w.echt && items.length) toast('Keine echten Schwächen gefunden. Ich nehme die unsichersten Fragen.');
    titel = 'Schwächen üben';
    // Freier Tag nach dem Vorarbeiten: die Schwächen-Runde zählt als Tagesziel
    if (!tag.fertig) planTag = 'frei:' + today;
  } else {
    const p = Object.assign({}, auf.p, { leicht: leichtAm(today) });
    planTag = p.datum;
    const nach = st.planNachholen(ex);
    const tids = p.art === 'wiederholen' || !p.themen.length ? (ex.themaIds || []) : [...new Set([...p.themen.map(x => x.thema.id), ...nach])];
    // Alle Themen des Tages gleichmäßig, dazu etwas aus den anderen Themen der Arbeit, Rechnen nur in passendem Anteil
    items = st.arbeitsRunde(ex, p.art === 'wiederholen' ? [] : tids, p.leicht ? Math.ceil(z.n / 2) : z.n);
    if (!items.length) items = sortForPractice(tids.flatMap(t => st.uebItems(t))).slice(0, z.n);
    titel = auf.vor ? 'Lernplan vorgezogen' : 'Lernplan heute';
    if (p.leicht) minuten = Math.ceil((z.min || 10) / 2);
  }
  if (!items.length) { toast('Für diese Themen gibt es noch keine Übungen.'); return; }
  runSession(items, titel, { minutes: minuten, onClose: async res => {
    const schlecht = await planAuswerten(ex, res);
    // Geschafft, wenn mindestens die Hälfte der Runde bearbeitet ist
    const genug = res.length >= Math.min(items.length, Math.max(3, Math.ceil(items.length / 2)));
    if (genug && planTag) await st.planAbhaken(ex, planTag, today);
    if (schlecht.length) toast(schlecht.join(', ') + ' kommt beim nächsten Plantag nochmal dran.');
    else if (genug && planTag) toast(auf.vor ? 'Tag vorgezogen. Der Plan läuft jetzt schneller.' : 'Lernplan für heute geschafft!');
    refreshTop();
  } });
}

/* ===== Trainer-Aufgaben gehören immer dazu =====
 * Jede Runde von der Startseite enthält Rechenaufgaben aus Themen mit Trainer: mindestens eine,
 * sonst mindestens die Hälfte der Rechenplätze. Erst aus den gewählten Themen, dann aus allen
 * Trainer-Themen, die schon dran waren, und wenn es die noch nicht gibt, aus allen Trainer-Themen.
 */
function trainerGruppen(vorne = []) {
  const alle = st.allTids().filter(t => st.hatTrainer(t));
  const gelernt = new Set(gelernteTids());
  const a = alle.filter(t => vorne.includes(t)), b = alle.filter(t => !vorne.includes(t) && gelernt.has(t));
  return [a, b, alle.filter(t => !a.includes(t) && !b.includes(t))];
}
function mitTrainer(items, z, vorne) {
  // Alle Rechenplätze gehen an Trainer-Aufgaben, gemischt aus mehreren Themen
  const need = Math.max(1, z.rechnen);
  const istTr = i => zumRechnen(i) && st.hatTrainer(i.tid);
  const ist = items.filter(istTr).length;
  if (ist >= need) return items;
  const ids = new Set(items.map(i => i.id));
  // Der Reihe nach: gewählte Themen, schon gelernte Trainer-Themen, alle anderen Trainer-Themen
  const neu = [];
  for (const g of trainerGruppen(vorne)) {
    if (ist + neu.length >= need) break;
    for (const it of mixAufgaben(g, need)) if (!ids.has(it.id) && ist + neu.length < need) { ids.add(it.id); neu.push(it); }
  }
  const out = items.slice();
  for (const it of neu) {
    // Die Runde bleibt gleich lang: Für jede Trainer-Aufgabe fliegt eine andere Übung raus, zuerst keine Rechenaufgabe
    if (out.length >= z.n) { let k = -1; for (let j = out.length - 1; j >= 0; j--) if (!istTr(out[j]) && !zumRechnen(out[j])) { k = j; break; } if (k < 0) for (let j = out.length - 1; j >= 0; j--) if (!istTr(out[j])) { k = j; break; } if (k >= 0) out.splice(k, 1); }
    out.push(it);
  }
  return shuffle(out);
}
export function unterrichtQueue() { const t = aktTids(); return t.length ? st.buildQueue(900, { tids: t, mitFehlern: true }) : { items: [], sekunden: 0 }; }
// Neue Karten nur aus Themen, die in einer Arbeit nicht gut liefen
export function allesQueue() { return st.buildQueue(900, { maxNeu: st.nacharbeitThemen().size ? 6 : 0 }); }
// Nächste Arbeit mit Themen in den nächsten 14 Tagen, oder null
function baldArbeit() { const e = st.nextExam(dayStr()); return e && (e.themaIds || []).some(t => st.thema(t)) && daysBetween(dayStr(), e.datum) <= 14 ? e : null; }
export function lernenUnterricht(z = lernzeit(), nur = null) {
  const tids = nur && nur.length ? nur : aktTids();
  if (!tids.length) { toast('Wähl zuerst aus, was gerade im Unterricht dran ist.'); push(unterrichtPage()); return; }
  let items = nur && nur.length ? st.buildQueue(900, { tids, mitFehlern: true }).items : unterrichtQueue().items;
  // Arbeit in den nächsten 14 Tagen: Themen der Arbeit gleichmäßig, ohne zusätzliche Trainer-Rechnungen aus anderen Fächern
  const exB = baldArbeit();
  if (exB) items = st.arbeitsRunde(exB, tids.filter(t => (exB.themaIds || []).includes(t)), z.n);
  else items = mitTrainer(mitRechnen(items, tids, z.n, z.rechnen), z, tids);
  if (!items.length) {
    items = sortForPractice(tids.flatMap(t => st.uebItems(t))).slice(0, z.n);
    if (items.length) toast('Gerade ist nichts fällig. Ich nehme Übungen aus deinen Unterrichtsthemen.');
  }
  if (!items.length) { toast('Für deine Unterrichtsthemen gibt es noch keine Übungen. Füge Inhalte über Einfügen hinzu.'); return; }
  runSession(items, 'Unterricht', { minutes: z.min, onClose: () => refreshTop() });
}
// Aufgaben aus allen Themen, zu denen es einen Trainer gibt, gemischt und ohne Themenhinweis
export function trainerGemischt() {
  const tids = st.allTids().filter(t => ((st.thema(t) || { thema: {} }).thema.trainer || []).length);
  // Länge nach der gewählten Lernzeit: fast nur Rechenaufgaben, dazu ein paar Auswahlfragen
  const z = lernzeit();
  const auf = mixAufgaben(tids, z.rechnen + 1);
  const mc = shuffle(tids.flatMap(t => st.topicItems(t).filter(i => i.art === 'auswahl'))).slice(0, Math.min(3, Math.max(1, z.n - auf.length)));
  const items = shuffle([...auf, ...mc]);
  if (!items.length) { toast('Für die Trainer gibt es noch keine Aufgaben.'); return; }
  runSession(items, 'Alle Trainer gemischt', { blind: true, minutes: z.min, onClose: () => refreshTop() });
}
// Alles wiederholen: etwa die Hälfte aus schwachen Themen, ein Drittel aus mittleren, der Rest aus sicheren.
// Fehlt eine Gruppe, bekommt die nächste ihren Anteil. Schwache Themen bekommen danach eine kurze Auffrischung.
export function lernenAlles(z = lernzeit()) {
  const tids = gelernteTids();
  if (!tids.length) { toast('Es war noch nichts dran. Fang mit Unterricht an.'); return; }
  const grp = { schwach: [], mittel: [], sicher: [] };
  for (const t of tids) grp[st.staerke(t).stufe].push(t);
  const N = z.n, ziel = { schwach: Math.round(N / 2), mittel: Math.round(N / 3), sicher: N - Math.round(N / 2) - Math.round(N / 3) };
  const anteil = z.rechnen / z.n;
  const due = allesQueue().items;
  const used = new Set();
  const take = (it, out) => { if (used.has(it.id)) return; used.add(it.id); out.push(it); };
  const pickFor = (ts, n, mitLosen) => {
    const set = new Set(ts), out = [];
    // Erst die Hälfte zum Mitrechnen: fällige Rechenaufgaben, dann neue
    const halb = Math.ceil(n * anteil), rechnen = () => out.filter(zumRechnen).length;
    for (const it of due) if (rechnen() < halb && zumRechnen(it) && set.has(it.tid)) take(it, out);
    for (const it of mixAufgaben(ts, halb)) if (rechnen() < halb) take(it, out);
    for (const it of due) if (out.length < n && (set.has(it.tid) || (mitLosen && it.art === 'fehler' && !st.thema(it.tid)))) take(it, out);
    if (anteil) for (const it of mixAufgaben(ts, n)) if (out.length < n) take(it, out);
    for (const it of sortForPractice(ts.flatMap(t => st.uebItems(t)))) { if (out.length >= n) break; take(it, out); }
    return out;
  };
  let items = [], rest = 0;
  for (const g of ['schwach', 'mittel', 'sicher']) {
    const n = ziel[g] + rest;
    const got = grp[g].length ? pickFor(grp[g], n, g === 'schwach') : [];
    items = items.concat(got);
    rest = n - got.length;
  }
  if (items.length < N) items = items.concat(pickFor(tids, N - items.length, true));
  items = shuffle(items);
  // Nach der ersten Übung eines schwachen Themas: kurz Merksätze und Schnellweg
  const schwach = new Set(grp.schwach), done = new Set(), out = [];
  for (const it of items) {
    out.push(it);
    if (schwach.has(it.tid) && !done.has(it.tid)) { done.add(it.tid); const T = st.topic(it.tid); if (T.merksaetze.length || T.schnellwege.length) out.push({ id: 'auffrischen:' + it.tid, art: 'auffrischen', tid: it.tid }); }
  }
  if (!out.length) { toast('Gerade gibt es nichts zu wiederholen.'); return; }
  const runde = mitTrainer(out.filter(i => i.art !== 'auffrischen').slice(0, N), z, tids);
  const auff = out.filter(i => i.art === 'auffrischen');
  // Auffrischungen bleiben direkt hinter der ersten Übung ihres Themas
  const fertig = [];
  for (const it of runde) { fertig.push(it); const a = auff.find(x => x.tid === it.tid); if (a) { fertig.push(a); auff.splice(auff.indexOf(a), 1); } }
  // Arbeit in den nächsten 14 Tagen: gut die Hälfte der Runde aus allen Themen der Arbeit, gleichmäßig verteilt
  const exB = baldArbeit();
  if (exB) {
    const exT = new Set(exB.themaIds || []);
    const sonst = fertig.filter(i => !exT.has(i.tid) && i.art !== 'auffrischen').slice(0, z.n - Math.ceil(z.n * 0.6));
    const arbeit = st.arbeitsRunde(exB, [], z.n - sonst.length);
    fertig.length = 0; fertig.push(...shuffle([...arbeit, ...sonst]));
  }
  runSession(fertig, 'Alles wiederholen', { blind: true, minutes: z.min, onClose: () => refreshTop() });
}

/* ===== Fächer ===== */
const modLabel = ms => (ms || []).map(m => (m === 'Ü' ? 'übergreifend' : m)).join(', ');
let faecherView = 'faecher';
const faecherRoot = {
  title: 'Fächer',
  render(b) {
    let h = seg('view', [['faecher', 'Fächer'], ['module', 'Nach Modulen']], faecherView);
    const fachRow = f => {
      const n = f.themen.length, v = f.themen.filter(t => st.status(t.id) !== 'geplant').length;
      return row({ a: 'fach', d: f.id, icon: fachIcon(f), color: f.farbe, title: f.name, sub: [modLabel(f.module), n ? v + ' von ' + n + ' Themen vorhanden' : 'Noch leer, kommt über Einfügen'].filter(Boolean).join(' · '), html: progress(fachProgress(f), f.farbe) });
    };
    const tile = f => {
      const n = f.themen.length, v = f.themen.filter(t => st.status(t.id) !== 'geplant').length, a = f.themen.filter(t => st.status(t.id) === 'aktuell').length;
      return `<button class="ftile" data-a="fach" data-d="${esc(f.id)}" style="--fc:${f.farbe}"><span class="ftile-top"><span class="ftile-ic">${icon(fachIcon(f))}</span><span class="ftile-n">${Math.round(fachProgress(f) * 100)}<small>%</small></span></span><span class="ftile-t">${esc(f.name)}</span>
        <span class="ftile-s">${a ? a + ' aktuell · ' : ''}${n ? v + ' von ' + n + ' Themen' : 'Kommt über Einfügen'}</span>${progress(fachProgress(f), f.farbe)}</button>`;
    };
    const nAkt = st.kvGet('aktuell', []).filter(id => st.thema(id)).length;
    // Oben alles, was gerade aktiv ist: Fächer im Unterricht als Stapel, Weiter und Lernseiten zum Wiederholen
    const gr = aktivStapel().gruppen;
    nebelFarben(gr.map(g => g.f.farbe));
    let akt = `<div class="sec-h">Aktiv</div>` + aktivStapel(gr).html;
    const zeilen = [row({ a: 'unterricht', icon: 'check', color: '#0A84FF', title: 'Im Unterricht', sub: nAkt ? plural(nAkt, 'Thema', 'Themen') + ' angewählt, tippe zum Ändern' : 'Themen für den Unterricht anwählen' })];
    const pl = st.place();
    if (pl && pl.art === 'seite' && st.S.notes.some(n => n.id === pl.noteId)) zeilen.push(row({ a: 'weiter', icon: 'repeat', color: '#FF9F0A', title: 'Weiter, wo du warst', sub: (pl.titel || 'Lernseite') + ' · Lernseite' }));
    else if (pl && pl.tid && st.thema(pl.tid)) { const w = st.thema(pl.tid); zeilen.push(row({ a: 'weiter', icon: 'repeat', color: w.fach.farbe, title: 'Weiter, wo du warst', sub: w.thema.name + ' · ' + (pl.art === 'trainer' ? 'Trainer' : 'Thema') })); }
    for (const { n } of lernseiten.faellig().slice(0, 3)) zeilen.push(row({ a: 'seite', d: n.id, icon: 'book', color: '#BF5AF2', title: n.titel || 'Lernseite', sub: 'Lernseite wiederholen' }));
    h = akt + list(zeilen) + `<div class="sec-h">Alle Fächer</div>` + h;
    if (faecherView === 'faecher') h += `<div class="fach-grid">${st.faecher().map(tile).join('')}</div>`;
    else {
      for (const m of st.S.plan.module) {
        const fs = st.faecher().filter(f => (f.module || []).includes(m.id));
        if (!fs.length) continue;
        h += `<div class="sec-h">${esc(m.id === 'Ü' ? '' : m.id + ' ')}${esc(m.name)}</div>` + list(fs.map(fachRow), 'fach-list');
        if (m.klasse) h += `<div class="sec-f">Klasse ${esc(m.klasse)}${m.stunden ? ', ' + m.stunden + ' Stunden' : ''}</div>`;
      }
      const ohne = st.faecher().filter(f => !(f.module || []).length);
      if (ohne.length) h += `<div class="sec-h">Ohne Modul</div>` + list(ohne.map(fachRow), 'fach-list');
      h += `<p class="src">Module und Zuordnung änderst du unter Mehr, Lehrplan bearbeiten.</p>`;
    }
    b.innerHTML = h;
    on(b, { 'seg:view': v => { faecherView = v; this.render(b); }, fach: id => push(fachPage(id)), unterricht: () => push(unterrichtPage()),
      lernU: () => lernenUnterricht(), lernF: id => lernenUnterricht(lernzeit(), aktTids().filter(t => ((st.thema(t) || {}).fach || {}).id === id)),
      stapel: (id, el) => { stapelVorne = stapelOeffnen(el); }, seite: id => lernseiten.oeffnen(id), weiter: () => weiterOeffnen() });
  }
};
export function fachPage(fid) {
  return {
    title: (st.fach(fid) || { name: 'Fach' }).name,
    render(b) {
      const f = st.fach(fid);
      if (!f) { b.innerHTML = empty('Dieses Fach gibt es nicht mehr.'); return; }
      const g = { aktuell: [], abgeschlossen: [], vorhanden: [], geplant: [] };
      for (const t of f.themen) g[st.status(t.id)].push(t);
      const tRow = t => {
        const items = st.topicItems(t.id);
        const due = items.filter(i => { const c = st.card(i.id); return c && c.faellig <= dayStr(); }).length;
        const bits = [];
        if (t.trainer && t.trainer.length) bits.push('Trainer');
        const k = items.filter(i => i.art === 'karte' || i.art === 'begriff').length, a = items.length - k;
        if (k) bits.push(plural(k, 'Karte', 'Karten'));
        if (a) bits.push(plural(a, 'Übung', 'Übungen'));
        if (due) bits.push(due + ' fällig');
        const p = topicProgress(t.id);
        const nurIntro = st.status(t.id) === 'geplant' && st.isIntroOnly(t.id);
        if (nurIntro) bits.unshift('Einführung lesen');
        // Kleines Schild: Kommt noch (blau), Im Unterricht (grün), Abgeschlossen (rot), wie im Thema
        const z = st.zustand(t.id);
        const schild = `<span class="zst-pill z-${z}">${{ kommt: 'Kommt noch', aktuell: 'Im Unterricht', fertig: 'Abgeschlossen' }[z]}</span>`;
        return row({ a: 'topic', d: t.id, titleHTML: `${esc(t.name)} ${schild}`, sub: bits.join(' · ') || 'noch leer', html: items.length && !nurIntro ? stapel(standVon(items, st.card), { hoch: 7 }) : p != null && !nurIntro ? progress(p, f.farbe) : '' });
      };
      // Stand des ganzen Fachs: neu, wackelt, sitzt
      const fachItems = f.themen.filter(t => !(st.status(t.id) === 'geplant' && st.isIntroOnly(t.id))).flatMap(t => st.topicItems(t.id));
      let h = `<div class="chips"><span class="chip chip-ic" style="background:${f.farbe}">${icon(fachIcon(f))}${esc(f.kurz || f.name)}</span>${(f.module || []).map(m => `<span class="chip ghost">${esc(m === 'Ü' ? 'übergreifend' : m)}</span>`).join('')}${f.hinweis ? `<span class="chip ghost">${esc(f.hinweis)}</span>` : ''}</div>`;
      const intro = st.fachIntro(f.id);
      if (intro) {
        const parts = intro.split(/\n\s*\n/);
        h += `<div class="card intro" style="--fc:${f.farbe}"><div class="card-k">Worum es in diesem Fach geht</div><div class="prose">${markdown(parts[0])}</div>${parts.length > 1 ? `<details class="more"><summary>Weiterlesen</summary><div class="prose">${markdown(parts.slice(1).join('\n\n'))}</div></details>` : ''}${canSpeak() ? `<button class="btn small" data-a="introvor">${icon('ear')} Vorlesen</button>` : ''}</div>`;
      }
      // Falsch angelegtes Fach: Vorschlag zum Zusammenlegen
      const gleich = st.aehnlichesFach(f);
      if (gleich) h += `<div class="fb info"><b>Ist das dasselbe wie ${esc(gleich.name)}?</b> Dann leg die beiden zusammen. Alle Themen, Karten und Fortschritte wandern mit.<div class="btn-row"><button class="btn small filled" data-a="zusammen" data-d="${esc(gleich.id)}">Mit ${esc(gleich.name)} zusammenlegen</button></div></div>`;
      if (fachItems.some(i => st.card(i.id))) h += `<div class="sec-h">Stand im Fach</div><div class="card">${stapel(standVon(fachItems, st.card), { hoch: 12, legende: true })}<p class="muted small">Sitzt heißt: kommt erst in 4 oder mehr Tagen wieder.</p></div>`;
      const sf = lernseiten.seitenFuerFach(f.id);
      if (sf.length) h += `<div class="sec-h">Lernseiten</div>` + list(sf.map(n => row({ a: 'seite', d: n.id, icon: 'book', color: '#FF9F0A', title: n.titel || 'Lernseite', sub: n.tid && st.thema(n.tid) ? st.thema(n.tid).thema.name : 'ganzes Fach' })));
      if (g.aktuell.length) h += `<div class="sec-h">Aktuell im Unterricht</div>` + list(g.aktuell.map(tRow));
      if (g.abgeschlossen.length) h += `<div class="sec-h">Abgeschlossen</div>` + list(g.abgeschlossen.map(tRow));
      if (g.vorhanden.length) h += `<div class="sec-h">Vorhanden</div>` + list(g.vorhanden.map(tRow));
      if (g.geplant.length) h += `<div class="sec-h">Kommt noch</div>` + list(g.geplant.map(tRow));
      if (!f.themen.length) h += empty('Noch keine Themen.', 'Füge einen Lernwerk-Block oder einen Lernzettel über Einfügen hinzu.');
      h += `<div class="sec-f">Unter Im Unterricht legst du fest, was gerade dran ist und was abgeschlossen ist.</div>`;
      b.innerHTML = h;
      on(b, {
        seite: id => lernseiten.oeffnen(id),
        topic: tid => push(topicPage(tid)), introvor: () => readAloud(plainText(st.fachIntro(f.id)), f.name),
        zusammen: async zid => {
          const z = st.fach(zid);
          if (!(await confirmBox('„' + f.name + '“ mit „' + z.name + '“ zusammenlegen? Danach gibt es „' + f.name + '“ nicht mehr, auch nicht auf deinen anderen Geräten. Alles Gelernte bleibt erhalten.', 'Zusammenlegen'))) return;
          await rueckfall.sichern('Vor dem Zusammenlegen von Fächern', await st.exportBackup(false), VERSION);
          const n = await st.fachZusammenlegen(f.id, z.id);
          toast(plural(n, 'Thema', 'Themen') + ' nach ' + z.name + ' übernommen.');
          sicherung.anstossen();
          showTab('faecher'); showTab('faecher');
        }
      });
    }
  };
}

/* ===== Einfügen ===== */
let insMode = 'block';
let insText = '';
let insResult = null;
let insErsetzen = false, insArbeit = true, insEingang = null, insVersch = {}, insStand = {};
let insNote = { text: '', titel: '', fid: '', tid: '', neu: '' };
const einfuegen = {
  title: 'Einfügen',
  render(b) {
    let h = seg('mode', [['block', 'Block'], ['seite', 'Lernseite'], ['zettel', 'Zettel'], ['foto', 'Foto']], insMode) + '<div class="ins-body"></div>';
    b.innerHTML = h;
    const body = $('.ins-body', b);
    const draw = () => (insMode === 'block' ? drawBlock(body) : insMode === 'seite' ? drawSeite(body) : insMode === 'zettel' ? drawZettel(body) : drawFoto(body));
    on(b, { 'seg:mode': v => { insMode = v; draw(); } });
    einfuegen._seite = html => { insMode = 'seite'; insSeite.html = html; this.render(b); };
    draw();
  }
};
function drawBlock(el) {
  el.innerHTML = `
    <button class="paste-big" data-a="paste">${icon('paste')}<span><b>Aus Zwischenablage einfügen</b><small>Block im Chat kopieren, hier tippen, fertig.</small></span></button>
    <div class="preview"></div>
    <div class="card how"><p><b>So geht es:</b> Vorlage kopieren, im Claude-Chat zusammen mit deinem Material einfügen, den Block aus der Antwort kopieren und oben einfügen.</p>
      <button class="btn" data-a="tpl">${icon('copy')} Vorlage für Claude kopieren</button></div>
    <div class="sec-h">Block von Hand einfügen</div>
    <textarea class="big-ta" rows="7" placeholder="=== LERNWERK ===&#10;Fach: …&#10;Thema: …" data-k="block">${esc(insText)}</textarea>
    <div class="btn-row"><button class="btn" data-a="clear">Leeren</button></div>`;
  const ta = $('[data-k="block"]', el);
  const pv = $('.preview', el);
  let parsed = null, zu = [];
  const update = () => {
    insText = ta.value;
    if (!ta.value.trim()) { pv.innerHTML = ''; parsed = null; return; }
    // Eine ganze HTML-Seite aus dem Chat ist kein Block, sondern eine Lernseite
    if (lernseiten.istHtml(ta.value)) { parsed = null; pv.innerHTML = `<div class="fb info"><b>Das ist eine Lernseite.</b> Ein fertiger Lernzettel oder Trainer aus dem Chat. Lernwerk zeigt ihn so, wie er im Chat aussieht, und merkt sich deine Häkchen.<div class="btn-row"><button class="btn small filled" data-a="alsSeite">Als Lernseite speichern</button></div></div>`; return; }
    parsed = parseBlocks(ta.value);
    zu = parsed.themen.map(t => {
      const f = st.findFach(t.fach);
      const th = f ? st.suggestThema(f, t.thema) : null;
      return { topic: t, fachId: f ? f.id : '', themaId: th ? th.id : '' };
    });
    drawPreview();
  };
  const fachOpts = (sel, name) => `<option value="">Neues Fach: ${esc(name)}</option>` + st.faecher().map(f => `<option value="${f.id}" ${f.id === sel ? 'selected' : ''}>${esc(f.name)}</option>`).join('');
  const themaOpts = (fid, sel, name) => { const f = st.fach(fid); return `<option value="">Neues Thema: ${esc(name)}</option>` + (f ? f.themen.map(t => `<option value="${t.id}" ${t.id === sel ? 'selected' : ''}>${esc(t.name)}</option>`).join('') : ''); };
  function drawPreview() {
    const r = parsed;
    let h = '';
    if (!r.themen.length && !r.termine.length && !r.stand.length) h += `<div class="fb bad">Ich finde keinen Lernwerk-Block. Er beginnt mit „=== LERNWERK ===“ oder mit den Zeilen „Fach:“ und „Thema:“.</div>`;
    // Prüfzeile und Ende: Ist alles angekommen?
    if (r.abgeschnitten || r.luecken.length) h += `<div class="fb bad pv-check"><b>Da fehlt etwas.</b>${r.abgeschnitten ? '<div>Die Zeile „=== ENDE ===“ fehlt. Der Block wirkt abgeschnitten. Kopier ihn im Chat noch einmal ganz.</div>' : ''}${r.luecken.map(x => `<div>${esc(x.thema)}: ${x.ist} von ${x.soll} ${esc(x.name)} angekommen.</div>`).join('')}<div class="muted small">Du kannst trotzdem speichern. Den Rest fügst du später einfach dazu, doppelte Einträge lasse ich weg.</div></div>`;
    else if (r.themen.length && /^\s*inhalt\s*:/im.test(ta.value)) h += `<div class="fb good">Alles angekommen, wie in der Zeile „Inhalt“ angegeben.</div>`;
    r.themen.forEach((t, i) => {
      const z = zu[i];
      const ziel = z.themaId ? 'ergänzt ein vorhandenes Thema' : 'legt ein neues Thema an';
      h += `<div class="card pv"><div class="pv-t">${esc(t.fach)}, ${esc(t.thema)}: ${esc(summary(t))}.</div><div class="muted small">Das ${ziel}. Doppelte Einträge lasse ich weg.</div>
        ${(t.zeichnungen || []).length ? `<div class="pv-zg">${t.zeichnungen.map(zg => `<figure class="sk-fig sk"><div class="sk-box">${bereinigen(zg.svg)}</div><figcaption>${esc(zg.titel)}</figcaption></figure>`).join('')}</div>` : ''}
        ${(t.tabellen || []).map(tabelleHTML).join('')}
        <label class="fld"><span>Fach</span><select data-i="${i}" data-k="fach">${fachOpts(z.fachId, t.fach)}</select></label>
        <label class="fld"><span>Thema</span><select data-i="${i}" data-k="thema">${themaOpts(z.fachId, z.themaId, t.thema)}</select></label></div>`;
    });
    if (r.termine.length) h += `<div class="card pv"><div class="pv-t">${plural(r.termine.length, 'Termin', 'Termine')}</div>${r.termine.map(x => `<div>${esc(x.fach)}: ${esc(dayLong(x.datum))}${x.themen ? ', ' + esc(x.themen) : ''}</div>`).join('')}</div>`;
    // Stand im Unterricht: jedes Thema mit Schalter. Neue Themen aus diesem Block gibt es erst nach dem Speichern.
    if (r.stand.length) {
      const ziel = x => { const f = st.findFach(x.fach); const t = f ? st.suggestThema(f, x.thema) : null; return t ? t.name : r.themen.some(y => norm(y.thema) === norm(x.thema)) ? x.thema + ' (neu)' : null; };
      const gruppe = (z, titel) => { const l = r.stand.map((x, i) => [x, i]).filter(([x]) => x.zustand === z); return l.length ? `<div class="sec-h">${titel}</div>` + list(l.map(([x, i]) => { const n = ziel(x); return row({ title: n || x.thema, sub: n ? x.fach : 'Dieses Thema finde ich nicht in ' + x.fach + '.', right: n ? `<label class="switch"><input type="checkbox" data-sw="stand" data-i="${i}" ${insStand[i] !== false ? 'checked' : ''}><span></span></label>` : '' }); })) : ''; };
      h += gruppe('aktuell', 'Im Unterricht anwählen') + gruppe('fertig', 'Als abgeschlossen abhaken');
    }
    // Neuer Termin im selben Fach nah an einer offenen Arbeit: verschoben? Dann nur das Datum ändern.
    const vs = r.termine.map(x => st.verschobenVon(x));
    if (vs.some(Boolean)) h += list(vs.map((alt, i) => alt ? row({ title: 'Ist ' + r.termine[i].fach + ' verschoben?', sub: 'Ja: Die Arbeit vom ' + dayLong(alt.datum) + ' bekommt den ' + dayLong(r.termine[i].datum) + '. Themen und Lernplan bleiben. Nein: Es ist eine zweite Arbeit.', right: `<label class="switch"><input type="checkbox" data-sw="versch" data-i="${i}" ${insVersch[i] !== false ? 'checked' : ''}><span></span></label>` }) : null).filter(Boolean));
    if (r.fehler.length) h += `<div class="fb bad"><b>${plural(r.fehler.length, 'Problem', 'Probleme')} beim Lesen:</b>${r.fehler.map(e => `<div class="pv-err">Zeile ${e.zeile}: ${esc(e.meldung)}${e.text ? `<code>${esc(e.text.slice(0, 80))}</code>` : ''}</div>`).join('')}</div>`;
    if (r.hinweise.length) h += `<details class="disc"><summary>${plural(r.hinweise.length, 'Hinweis', 'Hinweise')}</summary>${r.hinweise.map(e => `<div class="pv-err">Zeile ${e.zeile}: ${esc(e.meldung)}</div>`).join('')}</details>`;
    // Ersetzen: wenn vorher etwas Falsches eingefügt wurde und der neue Text es ablösen soll
    // Gibt es im Fach eine kommende Arbeit, kommen neue Themen gleich mit in ihren Lernplan
    const arbeiten = [...new Map(r.themen.map((t, i) => { const ex = zu[i].fachId ? st.naechsteArbeitIn(zu[i].fachId) : null; return ex && !(zu[i].themaId && [...(ex.themaIds || []), ...(ex.ausgeschlossen || [])].includes(zu[i].themaId)) ? [ex.id, ex] : null; }).filter(Boolean)).values()];
    if (arbeiten.length) h += list([row({ title: 'Zur Klassenarbeit dazunehmen', sub: arbeiten.map(ex => ex.fach + ' am ' + dayLong(ex.datum)).join(', ') + '. Die Themen kommen dann mit in den Lernplan.', right: sw('arbeit', insArbeit) })]);
    if (r.themen.some((t, i) => zu[i].themaId && st.S.content.get(zu[i].themaId))) h += list([row({ title: 'Bisherige Inhalte ersetzen', sub: 'Was du früher in diese Themen eingefügt hast, wird durch diesen Text ersetzt, auch auf deinen anderen Geräten. Lernzettel, Fotos und Fortschritt bleiben. Zeichnungen bleiben auch, wenn dieser Text keine eigenen enthält.', right: sw('ersetzen', insErsetzen) })]);
    if (r.themen.length || r.termine.length || r.stand.length) h += `<button class="btn filled wide" data-a="save">Speichern?</button>`;
    pv.innerHTML = h;
    $$('select', pv).forEach(s => s.addEventListener('change', () => {
      const z = zu[+s.dataset.i];
      if (s.dataset.k === 'fach') { z.fachId = s.value; const f = st.fach(s.value); const th = f ? st.suggestThema(f, z.topic.thema) : null; z.themaId = th ? th.id : ''; }
      else z.themaId = s.value;
      drawPreview();
    }));
  }
  let tmr = null;
  ta.addEventListener('input', () => { insVersch = {}; insStand = {}; clearTimeout(tmr); tmr = setTimeout(update, 250); });
  on(el, {
    tpl: async () => { const ok = await copyText(TEMPLATE); toast(ok ? 'Vorlage kopiert. Im Chat einfügen und dein Material darunter.' : 'Kopieren hat nicht geklappt.'); },
    paste: async () => {
      const t = await readClipboard();
      if (t == null) { toast('Tippe ins Feld und wähle Einsetzen.'); ta.focus(); return; }
      if (!t.trim()) { toast('Die Zwischenablage ist leer. Kopier den Block im Chat.'); return; }
      ta.value = t; update();
    },
    clear: () => { ta.value = ''; update(); },
    alsSeite: () => { const t = ta.value; ta.value = ''; insText = ''; einfuegen._seite(t); },
    'sw:ersetzen': v => { insErsetzen = v; },
    'sw:arbeit': v => { insArbeit = v; },
    'sw:versch': (v, el) => { insVersch[+el.dataset.i] = v; },
    'sw:stand': (v, el) => { insStand[+el.dataset.i] = v; },
    save: async () => {
      if (!parsed) return;
      const p = parsed;
      ta.value = ''; insText = ''; parsed = null;
      const verschieben = {};
      p.termine.forEach((x, i) => { const alt = st.verschobenVon(x); if (alt && insVersch[i] !== false) verschieben[i] = alt.id; });
      insVersch = {};
      const res = await st.saveBlocks(zu, p.termine, { ersetzen: insErsetzen, verschieben });
      // Stand im Unterricht setzen, nach dem Speichern, damit neue Themen schon da sind
      let standN = 0;
      for (const [i, x] of p.stand.entries()) { if (insStand[i] === false) continue; const f = st.findFach(x.fach); const t = f ? st.suggestThema(f, x.thema) : null; if (t) { await st.setZustand(t.id, x.zustand); standN++; } }
      insStand = {};
      insErsetzen = false;
      // Neue Themen zur kommenden Arbeit im Fach
      if (insArbeit) for (const x of res) { const ex = st.naechsteArbeitIn(x.fach.id); if (ex && ![...(ex.themaIds || []), ...(ex.ausgeschlossen || [])].includes(x.thema.id)) await st.themenZurArbeit(ex.id, [x.thema.id]); }
      insArbeit = true;
      if (insEingang) { await eingang.erledigen(insEingang); insEingang = null; }
      const n = res.reduce((s, x) => s + x.added, 0);
      toast(res.length ? 'Gespeichert: ' + res.map(x => x.thema.name).join(', ') + (n ? ' (' + plural(n, 'neuer Eintrag', 'neue Einträge') + ')' : ' (nichts Neues)') : standN && !p.termine.length ? 'Gespeichert: ' + plural(standN, 'Thema', 'Themen') + ' im Unterricht oder abgeschlossen.' : Object.keys(verschieben).length ? 'Termine gespeichert, ' + plural(Object.keys(verschieben).length, 'Arbeit', 'Arbeiten') + ' verschoben.' : 'Termine gespeichert.');
      insResult = res.map(x => ({ tid: x.thema.id, name: x.thema.name, fach: x.fach.name, farbe: x.fach.farbe }));
      import('./sicherung.js').then(m => m.anstossen()).catch(() => {});
      refreshTop();
    },
    open: tid => { showTab('faecher'); push(topicPage(tid)); }
  });
  if (insText) update();
  else if (insResult && insResult.length) pv.innerHTML = `<div class="sec-h">Gerade gespeichert</div>` + list(insResult.map(x => row({ a: 'open', d: x.tid, dot: x.farbe, title: x.name, sub: x.fach + ' · öffnen' })));
  ta.addEventListener('input', () => { insResult = null; }, { once: true });
}
function pickerHTML(fid, tid, neu) {
  const f = st.fach(fid);
  return `<label class="fld"><span>Fach</span><select data-k="pf"><option value="">Fach wählen</option>${st.faecher().map(x => `<option value="${x.id}" ${x.id === fid ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
    <label class="fld"><span>Thema</span><select data-k="pt" ${f ? '' : 'disabled'}><option value="">${f ? 'Neues Thema anlegen' : 'Erst ein Fach wählen'}</option>${f ? f.themen.map(t => `<option value="${t.id}" ${t.id === tid ? 'selected' : ''}>${esc(t.name)}</option>`).join('') : ''}</select></label>
    ${f && !tid ? `<label class="fld"><span>Name des neuen Themas</span><input type="text" data-k="pn" value="${esc(neu || '')}" placeholder="Zum Beispiel: Kondensator"></label>` : ''}`;
}
async function resolvePick(o) {
  const f = st.fach(o.fid);
  if (!f) { toast('Bitte zuerst ein Fach wählen.'); return null; }
  if (o.tid) return o.tid;
  if (!o.neu || !o.neu.trim()) { toast('Bitte ein Thema wählen oder einen Namen eingeben.'); return null; }
  const ex = f.themen.find(t => t.name.toLowerCase() === o.neu.trim().toLowerCase());
  return ex ? ex.id : (await st.addThema(f, o.neu.trim())).id;
}
function bindPicker(el, o, redraw) {
  const pf = $('[data-k="pf"]', el), pt = $('[data-k="pt"]', el), pn = $('[data-k="pn"]', el);
  pf.onchange = () => { o.fid = pf.value; o.tid = ''; redraw(); };
  pt.onchange = () => { o.tid = pt.value; redraw(); };
  if (pn) pn.oninput = () => { o.neu = pn.value; };
}
function drawZettel(el) {
  const o = insNote;
  el.innerHTML = `<div class="card how"><p>Eine Erklärung aus dem Chat einfach einfügen, Fach und Thema wählen, speichern. Fettschrift und Listen werden sauber dargestellt.</p></div>
    <textarea class="big-ta" rows="10" data-k="text" placeholder="Erklärung hier einfügen">${esc(o.text)}</textarea>
    <div class="btn-row"><button class="btn" data-a="paste">${icon('paste')} Aus Zwischenablage einfügen</button><button class="btn" data-a="prev">Vorschau</button></div>
    <div class="zprev"></div>
    <label class="fld"><span>Titel (optional)</span><input type="text" data-k="titel" value="${esc(o.titel)}"></label>
    ${pickerHTML(o.fid, o.tid, o.neu)}
    <button class="btn filled wide" data-a="save">Lernzettel speichern</button>`;
  const ta = $('[data-k="text"]', el);
  ta.oninput = () => { o.text = ta.value; };
  $('[data-k="titel"]', el).oninput = e => { o.titel = e.target.value; };
  bindPicker(el, o, () => drawZettel(el));
  on(el, {
    paste: async () => { const t = await readClipboard(); if (t == null) { toast('Tippe ins Feld und wähle Einsetzen.'); ta.focus(); return; } ta.value = t; o.text = t; },
    prev: () => { $('.zprev', el).innerHTML = o.text.trim() ? `<div class="card prose">${markdown(o.text)}</div>` : ''; },
    save: async () => {
      if (!o.text.trim()) { toast('Der Text ist noch leer.'); return; }
      const tid = await resolvePick(o);
      if (!tid) return;
      const n = await st.saveNote({ tid, titel: o.titel.trim() || firstLine(o.text), text: o.text });
      import('./sicherung.js').then(m => m.anstossen()).catch(() => {});
      insNote = { text: '', titel: '', fid: o.fid, tid: '', neu: '' };
      toast('Lernzettel gespeichert.');
      drawZettel(el);
      noteReader(n.id);
    }
  });
}
/* Lernseite: fertiger Lernzettel oder Trainer aus dem Chat (HTML), einfügen oder als Datei wählen */
const insSeite = { html: '', titel: '', fid: '', tid: '', exId: '' };
function drawSeite(el) {
  const o = insSeite;
  if (o.html && !o.titel) o.titel = lernseiten.titelAus(o.html);
  if (o.html && !o.fid) { const z = lernseiten.zuordnungAus(o.html); const f = z.fach ? st.findFach(z.fach) : null; if (f) { o.fid = f.id; const t = z.thema ? st.suggestThema(f, z.thema) : null; if (t) o.tid = t.id; } }
  const f = st.fach(o.fid);
  const arbeiten = f ? st.offeneArbeiten().filter(e => e.fachId === f.id) : [];
  // Arbeit aus der Angabe in der Seite (Datum), sonst die nächste im Fach
  const zA = o.html ? lernseiten.zuordnungAus(o.html).arbeit : '';
  const exA = zA ? st.S.exams.find(e => e.datum === zA) : null;
  if (exA && !arbeiten.includes(exA)) arbeiten.unshift(exA);
  if (f && !o.exId && arbeiten.length && o._exAuto !== false) o.exId = (exA || arbeiten[0]).id;
  el.innerHTML = `<div class="card how"><p><b>Lernseiten</b> sind fertige Lernzettel und Trainer aus dem Claude-Chat, zum Beispiel ein Lernzettel zur Klausur. In Lernwerk laufen sie offline, und deine Häkchen und Ergebnisse bleiben gespeichert, auch auf dem iPad.</p>
      <p class="small muted">So kommst du an die Seite: Im Chat beim Artefakt auf Teilen oder Herunterladen tippen und die Datei sichern, dann hier „Datei wählen“. Oder Claude bitten, die Seite in deinen Lernwerk-Eingang zu legen.</p></div>
    <div class="btn-row"><label class="btn filled">${icon('open')} Datei wählen<input type="file" accept=".html,.htm,text/html" data-k="datei" hidden></label><button class="btn" data-a="paste">${icon('paste')} Aus Zwischenablage</button></div>
    ${o.html ? `<div class="fb good"><b>Seite erkannt:</b> ${esc(o.titel || 'ohne Titel')}, ${Math.max(1, Math.round(o.html.length / 1024))} kB</div>
      <label class="fld"><span>Titel</span><input type="text" data-k="titel" value="${esc(o.titel)}"></label>
      <label class="fld"><span>Fach</span><select data-k="fid"><option value="">Fach wählen</option>${st.faecher().map(x => `<option value="${x.id}" ${x.id === o.fid ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      ${f ? `<label class="fld"><span>Thema (optional)</span><select data-k="tid"><option value="">Ganzes Fach</option>${f.themen.map(t => `<option value="${t.id}" ${t.id === o.tid ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>` : ''}
      ${arbeiten.length ? `<label class="fld"><span>Zur Klassenarbeit</span><select data-k="exId"><option value="">Keine</option>${arbeiten.map(e => `<option value="${e.id}" ${e.id === o.exId ? 'selected' : ''}>${esc(e.fach)}, ${esc(dayLong(e.datum))}</option>`).join('')}</select></label>` : ''}
      <button class="btn filled wide" data-a="speichern">Lernseite speichern</button><button class="btn wide" data-a="verwerfen">Verwerfen</button>` : ''}`;
  const grab = () => { for (const k of ['titel', 'tid', 'exId']) { const x = $(`[data-k="${k}"]`, el); if (x) o[k] = x.value; } if ($('[data-k="exId"]', el)) o._exAuto = false; };
  const fs = $('[data-k="fid"]', el); if (fs) fs.onchange = () => { grab(); o.fid = fs.value; o.tid = ''; o.exId = ''; o._exAuto = true; drawSeite(el); };
  const setze = html => { if (!lernseiten.istHtml(html)) { toast('Das ist keine HTML-Seite. Für Lernwerk-Blöcke nimm den Reiter Block.'); return; } Object.assign(o, { html, titel: '', fid: '', tid: '', exId: '', _exAuto: true }); drawSeite(el); };
  $('[data-k="datei"]', el).addEventListener('change', async e => { const file = e.target.files[0]; if (file) setze(await file.text()); });
  on(el, {
    paste: async () => { const t = await readClipboard(); if (t == null) { toast('Einfügen ist hier gesperrt. Nimm „Datei wählen“.'); return; } setze(t); },
    verwerfen: () => { Object.assign(insSeite, { html: '', titel: '', fid: '', tid: '', exId: '' }); drawSeite(el); },
    speichern: async () => {
      grab();
      if (!o.fid) { toast('Bitte ein Fach wählen.'); return; }
      try {
        const n = await lernseiten.speichern({ html: o.html, titel: o.titel, fid: o.fid, tid: o.tid, exId: o.exId });
        Object.assign(insSeite, { html: '', titel: '', fid: o.fid, tid: '', exId: '' });
        toast('Lernseite gespeichert.');
        import('./sicherung.js').then(m => m.anstossen()).catch(() => {});
        drawSeite(el);
        lernseiten.oeffnen(n.id);
      } catch (err) { toast(err.message, 4000); }
    }
  });
}
let insFoto = { fid: '', tid: '', neu: '', titel: '' };
function drawFoto(el) {
  const o = insFoto;
  el.innerHTML = `<div class="card how"><p>Foto einer Mitschrift oder eines Arbeitsblatts einem Thema zuordnen. Es bleibt nur auf diesem Gerät.</p></div>
    ${pickerHTML(o.fid, o.tid, o.neu)}
    <label class="fld"><span>Titel (optional)</span><input type="text" data-k="titel" value="${esc(o.titel)}" placeholder="Zum Beispiel: Arbeitsblatt 3"></label>
    <label class="btn filled wide">${icon('photo')} Foto aufnehmen oder auswählen<input type="file" accept="image/*" data-k="file" hidden></label>`;
  bindPicker(el, o, () => drawFoto(el));
  $('[data-k="titel"]', el).oninput = e => { o.titel = e.target.value; };
  $('[data-k="file"]', el).addEventListener('change', async e => {
    const files = [...e.target.files];
    if (!files.length) return;
    const tid = await resolvePick(o);
    if (!tid) return;
    for (const file of files) await st.savePhoto(tid, await shrinkImage(file), o.titel || file.name || '');
    toast(plural(files.length, 'Foto', 'Fotos') + ' gespeichert.');
    insFoto = { fid: o.fid, tid, neu: '', titel: '' };
    drawFoto(el);
  });
}

/* ===== Fehlerbuch ===== */
let fbFach = '';
export const FEHLERARTEN = ['Einheit (Faktor 1000)', 'Vorzeichen', 'Quadrant beim Arcustangens', 'Taschenrechner auf RAD', 'Komma verrutscht', 'Kehrwert', 'Wurzel oder Quadrat', 'Mal und geteilt verwechselt', 'Nur eine Seite umgeformt', 'Zu früh gerundet', 'Falsche Regel gewählt', 'Aufgabe falsch verstanden', 'Fachbegriff verwechselt', 'Rechenweg', 'Flüchtigkeitsfehler', 'Sonstiges'];
const fehlerbuch = {
  title: 'Fehlerbuch',
  render(b) {
    const errs = st.S.errors.filter(e => !fbFach || (st.thema(e.tid) || {}).fach && st.thema(e.tid).fach.id === fbFach || (!st.thema(e.tid) && e.fach === (st.fach(fbFach) || {}).name));
    const offen = errs.filter(e => !e.erledigt);
    const due = st.S.errors.filter(e => !e.erledigt && (st.card('f:' + e.id) || {}).faellig <= dayStr()).length;
    let h = `<div class="btn-row"><button class="btn filled" data-a="ueben">${icon('cards')} Fehlerkarten üben${due ? ' (' + due + ' fällig)' : ''}</button><button class="btn" data-a="neu">${icon('edit')} Fehler eintragen</button></div>`;
    const fs = st.faecher().filter(f => st.S.errors.some(e => (st.thema(e.tid) || {}).fach === f || e.fach === f.name));
    if (fs.length > 1) h += `<label class="fld inline"><span>Fach</span><select data-k="ff"><option value="">Alle Fächer</option>${fs.map(f => `<option value="${f.id}" ${f.id === fbFach ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select></label>`;
    if (!errs.length) h += empty('Noch keine Fehler eingetragen.', 'Fehler aus den Übungen und Trainern landen automatisch hier. Fehler aus einer zurückgegebenen Klassenarbeit trägst du oben selbst ein.');
    else {
      const groups = new Map();
      for (const e of offen) { if (!groups.has(e.fehlerart)) groups.set(e.fehlerart, []); groups.get(e.fehlerart).push(e); }
      const sorted = [...groups].sort((a, b) => b[1].length - a[1].length);
      if (sorted.length) h += `<div class="card pattern"><div class="card-k">Dein Muster</div><p>Häufigster Fehler: <b>${esc(sorted[0][0])}</b>, ${plural(sorted[0][1].length, 'Mal', 'Mal')}.${tipFor(sorted[0][0])}</p>${sorted[1] ? `<p class="muted small">Danach: ${sorted.slice(1, 3).map(([k, es]) => esc(k) + ' (' + es.length + ')').join(', ')}</p>` : ''}</div>`;
      // Diagramme: wo die Fehler liegen und ob sie weniger werden
      if (sorted.length > 1) h += `<div class="sec-h">Offene Fehler nach Art</div><div class="card">${balken(sorted.slice(0, 6).map(([k, es]) => ({ name: k, n: es.length, text: String(es.length) })))}</div>`;
      const woche = 7 * 86400000, mo = new Date(); mo.setHours(0, 0, 0, 0); mo.setDate(mo.getDate() - ((mo.getDay() + 6) % 7));
      const wochen = Array.from({ length: 8 }, (_, k) => { const von = mo.getTime() - (7 - k) * woche; return { von, bis: von + woche }; });
      const proWoche = wochen.map((w, k) => ({ label: k === 7 ? 'jetzt' : 'KW ' + kw(new Date(w.von)), n: errs.filter(e => e.zeit >= w.von && e.zeit < w.bis).length, aktiv: k === 7 }));
      if (errs.length >= 3 && proWoche.filter(x => x.n).length >= 2) h += `<div class="sec-h">Neue Fehler pro Woche</div><div class="card">${saeulen(proWoche, { titel: 'Neue Fehler pro Woche', hoch: 80 })}<p class="muted small">Werden die Säulen kleiner, wirkt das Üben.</p></div>`;
      for (const [art, es] of sorted) {
        h += `<div class="sec-h">${esc(art)} · ${es.length}</div>` + list(es.sort((a, b) => b.zeit - a.zeit).map(e => row({ a: 'err', d: e.id, title: e.aufgabe || '(ohne Aufgabentext)', sub: [e.thema || e.fach, new Date(e.zeit).toLocaleDateString('de-DE'), e.quelle === 'trainer' ? 'Trainer' : e.quelle === 'manuell' ? 'selbst eingetragen' : ''].filter(Boolean).join(' · ') })));
      }
      const erl = errs.filter(e => e.erledigt);
      if (erl.length) h += `<details class="disc"><summary>Verstanden (${erl.length})</summary>${list(erl.map(e => row({ a: 'err', d: e.id, title: e.aufgabe || e.fehlerart, sub: e.fehlerart })))}</details>`;
    }
    b.innerHTML = h;
    const ff = $('[data-k="ff"]', b);
    if (ff) ff.onchange = () => { fbFach = ff.value; this.render(b); };
    on(b, {
      ueben: () => { const items = st.S.errors.filter(e => !e.erledigt).map(st.errorItem); runSession(sortForPractice(items).slice(0, 20), 'Fehlerkarten', { onClose: () => refreshTop() }); },
      neu: () => errorEditor({}),
      err: id => errorDetail(id)
    });
  }
};
// Kalenderwoche nach ISO 8601
function kw(d) { const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); const n = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - n); const j = new Date(Date.UTC(t.getUTCFullYear(), 0, 1)); return Math.ceil(((t - j) / 86400000 + 1) / 7); }
function tipFor(art) {
  const t = {
    'Einheit (Faktor 1000)': ' Schreib vor dem Rechnen jede Größe in der Grundeinheit auf: A statt mA, N statt kN, m statt mm.',
    Vorzeichen: ' Zeichne vorher die Richtung ein und leg fest, was positiv ist.',
    'Quadrant beim Arcustangens': ' Prüf nach jedem Arcustangens, ob x und y positiv oder negativ sind.',
    'Taschenrechner auf RAD': ' Schau vor jeder Arbeit, ob oben im Display D oder DEG steht.',
    'Mal und geteilt verwechselt': ' Was auf der einen Seite mal steht, kommt auf der anderen Seite geteilt an.',
    'Zu früh gerundet': ' Rechne mit allen Stellen weiter und runde erst am Ende.'
  }[art];
  return t || '';
}
function errorDetail(id) {
  openSheet({
    title: 'Fehler',
    render(b, api) {
      const e = st.S.errors.find(x => x.id === id);
      if (!e) { api.close(); return; }
      b.innerHTML = list([
        row({ title: 'Fach und Thema', sub: [e.fach, e.thema].filter(Boolean).join(', ') || 'nicht zugeordnet' }),
        row({ title: 'Aufgabe', sub: e.aufgabe || '–' }),
        row({ title: 'Meine Eingabe', sub: e.eingabe || '–' }),
        row({ title: 'Richtig wäre', sub: e.richtig || '–' }),
        row({ title: 'Fehlerart', sub: e.fehlerart }),
        ...(e.notiz ? [row({ title: 'Hinweis', sub: e.notiz })] : [])
      ]) + `<div class="btn-col"><button class="btn filled" data-a="claude">${icon('claude')} Frag Claude</button>
        <button class="btn" data-a="done">${e.erledigt ? 'Wieder als offen markieren' : icon('check') + ' Verstanden, nicht mehr abfragen'}</button>
        <button class="btn" data-a="edit">${icon('edit')} Bearbeiten</button><button class="btn danger" data-a="del">${icon('trash')} Löschen</button></div>`;
      on(b, {
        claude: () => askClaude(`Ich übe in Lernwerk: ${e.fach}, ${e.thema}. Aufgabe: ${e.aufgabe}. Meine Eingabe: ${e.eingabe || 'keine'}. Die App meldet einen Fehler (${e.fehlerart})${e.notiz ? ': ' + e.notiz : ''}.${e.richtig ? ' Richtig wäre laut App: ' + e.richtig + '.' : ''} Erklär mir nach meinem Schulskill, wo mein Denkfehler liegt, ohne vorzurechnen.`),
        done: async () => { e.erledigt = !e.erledigt; await st.updateError(e); api.close(); toast(e.erledigt ? 'Als verstanden markiert.' : 'Wieder offen.'); refreshTop(); },
        edit: () => { api.close(); errorEditor(e); },
        del: async () => { if (await confirmBox('Fehler wirklich löschen?', 'Löschen', true)) { await st.deleteError(id); api.close(); refreshTop(); } }
      });
    }
  });
}
function errorEditor(e0) {
  const e = Object.assign({ fid: '', tid: e0.tid || '', neu: '' }, e0);
  if (e.tid && st.thema(e.tid)) e.fid = st.thema(e.tid).fach.id;
  openSheet({
    title: e0.id ? 'Fehler bearbeiten' : 'Fehler eintragen', full: true,
    render(b, api) {
      const draw = () => {
        b.innerHTML = `<div class="form">${pickerHTML(e.fid, e.tid, e.neu)}
          <label class="fld"><span>Aufgabe</span><textarea data-k="aufgabe" rows="3" placeholder="Was war die Aufgabe?">${esc(e.aufgabe || '')}</textarea></label>
          <label class="fld"><span>Meine Eingabe</span><input type="text" data-k="eingabe" value="${esc(e.eingabe || '')}"></label>
          <label class="fld"><span>Richtig wäre</span><input type="text" data-k="richtig" value="${esc(e.richtig || '')}"></label>
          <label class="fld"><span>Fehlerart</span><select data-k="fehlerart">${FEHLERARTEN.map(a => `<option ${a === e.fehlerart ? 'selected' : ''}>${esc(a)}</option>`).join('')}${e.fehlerart && !FEHLERARTEN.includes(e.fehlerart) ? `<option selected>${esc(e.fehlerart)}</option>` : ''}</select></label>
          <label class="fld"><span>Worauf ich achten muss</span><textarea data-k="notiz" rows="2">${esc(e.notiz || '')}</textarea></label>
          <button class="btn filled" data-a="save">Speichern</button></div>`;
        bindPicker(b, e, () => { grab(); draw(); });
      };
      const grab = () => ['aufgabe', 'eingabe', 'richtig', 'fehlerart', 'notiz'].forEach(k => { const x = $(`[data-k="${k}"]`, b); if (x) e[k] = x.value; });
      draw();
      on(b, {
        save: async () => {
          grab();
          let tid = e.tid;
          if (e.fid && !tid && e.neu) tid = await resolvePick(e);
          const th = tid ? st.thema(tid) : null;
          const f = st.fach(e.fid);
          const data = { tid: tid || '', fach: th ? th.fach.name : f ? f.name : '', thema: th ? th.thema.name : '', aufgabe: e.aufgabe, eingabe: e.eingabe, richtig: e.richtig, fehlerart: e.fehlerart || 'Sonstiges', notiz: e.notiz };
          if (e0.id) { Object.assign(e0, data); await st.updateError(e0); }
          else await st.addError(Object.assign(data, { quelle: 'manuell' }));
          api.close(); toast('Gespeichert. Wird zur Fehlerkarte.'); refreshTop();
        }
      });
    }
  });
}

/* ===== Start ===== */
async function boot() {
  applyTheme(prefs.get('theme', 'auto'));
  applyNebel(prefs.get('nebel', 'fach'));
  // Einmalig: neue Startseite mit Klassenarbeiten und Heute lernen. Die alte Reihenfolge bleibt als Kopie liegen.
  if (!prefs.get('startStapel', null)) { prefs.set('startLayoutAlt', prefs.get('startLayout', null)); prefs.set('startLayout', null); prefs.set('startStapel', 1); }
  document.body.addEventListener('touchstart', () => {}, { passive: true });
  let gewarnt = 0;
  beiSchreibfehler(() => { prefs.set('speicherFehler', Date.now()); if (Date.now() - gewarnt > 30000) { gewarnt = Date.now(); toast('Speichern hat nicht geklappt. Ist der Speicher voll?', 5000); } });
  try { await st.init(); } catch (e) { console.error(e); document.getElementById('boot').textContent = 'Lernwerk konnte nicht starten: ' + e.message; return; }
  await skizzenLaden();
  document.getElementById('boot').remove();
  window.__lw = { showTab, VERSION };
  initTabs({ heute, faecher: faecherRoot, plus: einfuegen, fehler: fehlerbuch, mehr: mehrPage() });
  $$('.tabbar [data-tab]').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
  showTab('heute');
  // Direkter Weg zum Einfügen, zum Beispiel aus einem Kurzbefehl: Adresse der App mit #einfuegen am Ende
  const zumEinfuegen = () => { if (location.hash === '#einfuegen') { showTab('plus'); try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* egal */ } } };
  zumEinfuegen();
  window.addEventListener('hashchange', zumEinfuegen);
  initEdgeSwipe();
  initTabSwipe();
  st.onChange(() => refreshAll());
  // Zurück aus einem alten Trainer: Thema wieder öffnen
  const ret = prefs.get('return', null);
  if (ret && Date.now() - ret.zeit < 3 * 3600 * 1000 && st.thema(ret.tid)) { showTab('faecher'); push(topicPage(ret.tid)); }
  prefs.set('return', null);
  const recheck = async () => { if (document.visibilityState === 'visible') { const n = await st.ingestInbox(); if (n) { refreshAll(); sicherung.anstossen(); } } };
  document.addEventListener('visibilitychange', recheck);
  window.addEventListener('pageshow', recheck);
  registerSW();
  // Erster Start mit einer neuen Version: vorher eine Rückfall-Kopie, falls ein Update etwas durcheinanderbringt
  if (prefs.get('rueckfallVersion', '') !== VERSION && (st.S.events.length || st.S.content.size || st.S.cards.size)) {
    rueckfall.sichern('Nach dem Update', await st.exportBackup(false), VERSION).then(ok => { if (ok) prefs.set('rueckfallVersion', VERSION); });
  }
  sicherung.start();
  sicherung.beobachten(() => { if (tab() === 'heute') refreshTop(); });
  const neu = prefs.get('aktualisiert', null);
  if (neu) { prefs.set('aktualisiert', null); setTimeout(() => toast('Lernwerk wurde aktualisiert.'), 600); }
}

// Automatische Updates: Beim Öffnen und beim Zurückkehren in die App wird nach einer neuen Version
// gesucht. Sie wird im Hintergrund geladen und sofort aktiv. Neu geladen wird nur, wenn gerade
// nichts offen ist (keine Übung, keine Eingabe). Sonst wartet die App auf den nächsten ruhigen Moment.
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  let pending = false, reloaded = false;
  const ruhig = () => !document.body.classList.contains('sheet-open') && !(document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName));
  const reload = () => { if (reloaded) return; reloaded = true; prefs.set('aktualisiert', VERSION); location.reload(); };
  const tryReload = () => { if (pending && ruhig()) reload(); };
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    if (!reg) return;
    const check = () => reg.update().catch(() => {});
    setInterval(check, 30 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { check(); tryReload(); } });
    if (reg.waiting) reg.waiting.postMessage('skipWaiting');
  }).catch(e => console.warn('Service Worker', e));
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return; // allererster Start: nichts neu laden
    pending = true;
    if (ruhig()) return reload();
    const bar = document.getElementById('update');
    bar.textContent = 'Neue Version bereit. Sie lädt, wenn du fertig bist, oder tippe hier.';
    bar.classList.add('on');
    bar.onclick = reload;
  });
  // Nach einer Übung oder beim Verlassen eines Feldes nachholen
  document.addEventListener('focusout', () => setTimeout(tryReload, 300));
  new MutationObserver(tryReload).observe(document.body, { attributes: true, attributeFilter: ['class'] });
}

boot();
