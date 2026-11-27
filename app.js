'use strict';
const $ = id => document.getElementById(id);
const audio = $('audio');
let db, tracks = [], lists = [], queue = [], currentId = null, url = null;

// ---------- Almacenamiento local (IndexedDB) ----------
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('dinobeat', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('tracks', { keyPath: 'id' });
      req.result.createObjectStore('lists', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function run(store, mode, action) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = action(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
const getAll = s => run(s, 'readonly', o => o.getAll());
const save = (s, v) => run(s, 'readwrite', o => o.put(v));
const remove = (s, id) => run(s, 'readwrite', o => o.delete(id));
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2);
const say = text => { $('status').textContent = text; };

// ---------- Pantalla ----------
function visible() {
  const view = $('view').value;
  const list = lists.find(l => l.id === view);
  const q = $('search').value.trim().toLowerCase();
  let result = list ? list.ids.map(id => tracks.find(t => t.id === id)).filter(Boolean) : tracks;
  if (view === 'fav') result = tracks.filter(t => t.fav);
  return result.filter(t => t.name.toLowerCase().includes(q));
}
function button(text, label, onClick, className) {
  const b = document.createElement('button');
  b.textContent = text;
  b.title = label;
  b.setAttribute('aria-label', label);
  if (className) b.className = className;
  b.onclick = () => Promise.resolve(onClick()).catch(() => say('No se pudo guardar el cambio.'));
  return b;
}
function renderViews(selected = $('view').value || 'all') {
  const options = [['all', '🦕 Toda mi música'], ['fav', '🦴 Fósiles favoritos'], ...lists.map(l => [l.id, '🥚 ' + l.name])];
  $('view').replaceChildren(...options.map(([value, text]) => new Option(text, value)));
  $('view').value = selected;
  render();
}
function render() {
  const view = $('view').value;
  const list = lists.find(l => l.id === view);
  const shown = visible();
  $('delList').hidden = !list;
  $('tracks').replaceChildren(...shown.map(t => {
    const li = document.createElement('li');
    if (t.id === currentId) li.className = 'current';
    li.append(
      button(t.name, 'Reproducir ' + t.name, () => { queue = visible().map(x => x.id); return load(t.id); }, 'title'),
      button(t.fav ? '★' : '☆', t.fav ? 'Quitar de favoritos' : 'Agregar a favoritos', async () => {
        await save('tracks', { ...t, fav: !t.fav }); t.fav = !t.fav; render();
      }),
      list
        ? button('−', 'Quitar de la playlist', async () => {
            list.ids = list.ids.filter(id => id !== t.id); await save('lists', list); render();
          })
        : button('＋', 'Agregar a una playlist', () => addToList(t.id)),
      button('✕', 'Borrar de la app', () => deleteTrack(t))
    );
    return li;
  }));
  if (!shown.length) {
    const li = document.createElement('li');
    li.textContent = tracks.length ? '🦖 No hay huellas por acá.' : '🥚 Tocá “Agregar música” para empezar.';
    $('tracks').append(li);
  }
}

// ---------- Playlists y canciones ----------
async function createList() {
  const name = prompt('Nombre de la playlist:')?.trim();
  if (!name) return;
  const list = { id: newId(), name, ids: [] };
  await save('lists', list);
  lists.push(list);
  renderViews(list.id);
  say('Playlist creada. Volvé a “Toda mi música” y usá ＋ para llenarla.');
}
async function addToList(id) {
  if (!lists.length) return say('Primero creá una playlist.');
  const menu = lists.map((l, i) => `${i + 1}. ${l.name}`).join('\n');
  const list = lists[Number(prompt('Escribí el número de la playlist:\n' + menu)) - 1];
  if (!list) return;
  if (!list.ids.includes(id)) { list.ids.push(id); await save('lists', list); }
  say('Agregada a ' + list.name);
}
async function deleteTrack(t) {
  if (!confirm(`¿Borrar “${t.name}” de la app? Tu archivo original no se borra.`)) return;
  await remove('tracks', t.id);
  for (const l of lists.filter(l => l.ids.includes(t.id))) {
    l.ids = l.ids.filter(id => id !== t.id); await save('lists', l);
  }
  tracks = tracks.filter(x => x.id !== t.id);
  queue = queue.filter(id => id !== t.id);
  if (currentId === t.id) {
    currentId = null; audio.pause(); audio.removeAttribute('src'); audio.load();
    $('now').textContent = 'Elegí una canción';
    $('seek').value = 0; $('time').textContent = $('duration').textContent = '0:00';
  }
  render();
}

// ---------- Reproductor ----------
async function start() {
  try { await audio.play(); }
  catch (e) { if (e.name !== 'AbortError') say('No se pudo reproducir. Probá con un archivo MP3.'); }
}
function load(id) {
  const t = tracks.find(x => x.id === id);
  if (!t) return;
  if (url) URL.revokeObjectURL(url);
  url = URL.createObjectURL(t.blob);
  currentId = id;
  audio.src = url;
  $('now').textContent = t.name;
  say('');
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: t.name, artist: 'DinoBeat' });
  render();
  return start();
}
function step(direction, auto = false) {
  if (!queue.length) queue = visible().map(t => t.id);
  if (!queue.length) return;
  const repeat = $('repeat').getAttribute('aria-pressed') === 'true';
  let i = queue.indexOf(currentId) + direction;
  if ($('shuffle').getAttribute('aria-pressed') === 'true' && queue.length > 1) {
    do i = Math.floor(Math.random() * queue.length); while (queue[i] === currentId);
  } else if (auto && !repeat && i >= queue.length) return;
  return load(queue[(i + queue.length) % queue.length]);
}
function toggle() {
  if (!currentId) {
    queue = visible().map(t => t.id);
    return queue.length ? load(queue[0]) : say('Agregá una canción primero.');
  }
  return audio.paused ? start() : audio.pause();
}
const clock = s => Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00';

$('play').onclick = toggle;
$('next').onclick = () => step(1);
$('prev').onclick = () => audio.currentTime > 3 ? (audio.currentTime = 0) : step(-1);
for (const id of ['shuffle', 'repeat']) {
  $(id).onclick = () => $(id).setAttribute('aria-pressed', $(id).getAttribute('aria-pressed') !== 'true');
}
$('seek').oninput = () => { if (Number.isFinite(audio.duration)) audio.currentTime = $('seek').value / 1000 * audio.duration; };
$('volume').oninput = () => { audio.volume = $('volume').value; };
audio.ontimeupdate = () => {
  $('time').textContent = clock(audio.currentTime);
  $('seek').value = audio.duration ? audio.currentTime / audio.duration * 1000 : 0;
};
audio.onloadedmetadata = () => { $('duration').textContent = clock(audio.duration); };
audio.onplay = audio.onpause = () => {
  document.body.classList.toggle('playing', !audio.paused);
  $('play').textContent = audio.paused ? '▶' : '⏸';
  $('play').setAttribute('aria-label', audio.paused ? 'Reproducir' : 'Pausar');
};
audio.onended = () => step(1, true);
audio.onerror = () => { if (currentId) say('Este formato no se puede reproducir en tu navegador.'); };
if ('mediaSession' in navigator) {
  navigator.mediaSession.setActionHandler('play', start);
  navigator.mediaSession.setActionHandler('pause', () => audio.pause());
  navigator.mediaSession.setActionHandler('previoustrack', () => step(-1));
  navigator.mediaSession.setActionHandler('nexttrack', () => step(1));
}

$('files').onchange = async event => {
  let added = 0;
  try {
    for (const file of event.target.files) {
      const t = { id: newId(), name: file.name.replace(/\.[^.]+$/, ''), blob: file, fav: false };
      await save('tracks', t);
      tracks.push(t); added++;
    }
    say(`🦖 Canciones agregadas: ${added}`);
  } catch {
    say(`Se guardaron ${added}. Puede que falte espacio en el dispositivo.`);
  }
  event.target.value = '';
  render();
};
$('search').oninput = render;
$('view').onchange = render;
$('newList').onclick = () => createList().catch(() => say('No se pudo crear la playlist.'));
$('delList').onclick = async () => {
  const id = $('view').value;
  if (!confirm('¿Borrar esta playlist? Las canciones se conservan.')) return;
  await remove('lists', id);
  lists = lists.filter(l => l.id !== id);
  renderViews('all');
};

(async () => {
  try {
    db = await openDB();
    [tracks, lists] = await Promise.all([getAll('tracks'), getAll('lists')]);
    renderViews();
  } catch {
    say('El navegador no permite guardar datos. Probá fuera del modo privado.');
  }
})();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
