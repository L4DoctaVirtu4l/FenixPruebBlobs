/* Fenix Aromatic · Administrador
   Edita los archivos de /content guardándolos en Netlify Blobs (sin commits ni deploys).
   Los campos salen de schema.js. Sin dependencias externas. */
(function () {
  'use strict';

  var SCHEMA = window.FENIX_SCHEMA;
  var app = document.getElementById('app');
  var S = { user: null, entry: null, lib: null };
  var OPEN = new WeakSet();            // ítems de lista desplegados (se conservan al reordenar)
  var currentHash = '';
  var suppress = false;

  /* ============================== utilidades ============================== */
  var ICONS = {
    back: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
    arrowr: '<path d="M5 12h14M12 5l7 7-7 7"/>',
    chev: '<path d="M6 9l6 6 6-6"/>',
    up: '<path d="M6 15l6-6 6 6"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    grip: '<circle cx="9" cy="6" r="1.3"/><circle cx="15" cy="6" r="1.3"/><circle cx="9" cy="12" r="1.3"/><circle cx="15" cy="12" r="1.3"/><circle cx="9" cy="18" r="1.3"/><circle cx="15" cy="18" r="1.3"/>',
    ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5H5V6h5"/>',
    list: '<path d="M4 6h16M4 12h16M4 18h10"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
    out: '<path d="M9 21H5V3h4M16 17l5-5-5-5M21 12H9"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
    check: '<path d="M5 12l5 5 9-10"/>'
  };

  function ic(name) {
    var t = document.createElement('template');
    t.innerHTML = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[name] + '</svg>';
    return t.content.firstChild;
  }

  function h(tag, props) {
    var el = document.createElement(tag);
    props = props || {};
    Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (v == null || v === false) return;
      if (k === 'class') el.className = v;
      else if (k.indexOf('on') === 0) el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) c.forEach(function (x) { add(el, x); });
    else el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
  }

  // vacía el elemento y lo llena con hijos (acepta texto, nodos, arrays y null)
  function fill(el) {
    el.textContent = '';
    for (var i = 1; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }

  function toast(msg, kind) {
    var box = document.getElementById('toasts');
    var t = h('div', { class: 'toast' + (kind === 'error' ? ' error' : ''), role: 'status' }, msg);
    box.appendChild(t);
    setTimeout(function () { t.remove(); }, kind === 'error' ? 5500 : 3500);
  }

  function fmtSize(n) {
    if (!n) return '';
    return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  }

  function api(path, opts) {
    var o = Object.assign({ method: 'GET', credentials: 'same-origin' }, opts || {});
    o.headers = Object.assign({}, (opts && opts.headers) || {});
    if (o.method !== 'GET') o.headers['X-Fenix-Admin'] = '1';
    if (o.json !== undefined) {
      o.body = JSON.stringify(o.json);
      o.headers['Content-Type'] = 'application/json';
      delete o.json;
    }
    return fetch('/api/admin/' + path, o).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (data) {
        if (r.status === 401 && path !== 'login' && path !== 'session') {
          sessionLost();
          var e1 = new Error('Tu sesión venció. Volvé a iniciar sesión.');
          e1.handled = true;
          throw e1;
        }
        if (!r.ok) {
          var e = new Error((data && data.error) || 'Error ' + r.status);
          e.status = r.status;
          e.data = data;
          throw e;
        }
        return data;
      });
    });
  }

  /* ============================== sesión ============================== */
  function renderLogin(msg, kind) {
    var user = h('input', { class: 'inp', id: 'lg-user', type: 'text', autocomplete: 'username', required: true, autofocus: true });
    var pass = h('input', { class: 'inp', id: 'lg-pass', type: 'password', autocomplete: 'current-password', required: true });
    var box = h('div');
    if (msg) box.appendChild(h('div', { class: 'login-msg' + (kind === 'info' ? ' info' : '') }, msg));
    var btn = h('button', { class: 'btn primary lg', type: 'submit' }, 'Iniciar sesión');
    var form = h('form', { class: 'login-card', onsubmit: function (ev) {
      ev.preventDefault();
      btn.disabled = true;
      btn.textContent = 'Ingresando…';
      api('login', { method: 'POST', json: { user: user.value.trim(), password: pass.value } })
        .then(function (r) { S.user = r.user; route(); })
        .catch(function (e) {
          renderLogin(e.message || 'No se pudo iniciar sesión.');
        });
    } },
      h('div', { class: 'login-logo' }, h('b', null, 'fenix'), h('span', null, 'aromatic')),
      h('h1', null, 'Iniciar sesión en el administrador'),
      box,
      h('div', { class: 'f' }, h('label', { class: 'f-label', for: 'lg-user' }, 'Usuario'), user),
      h('div', { class: 'f' }, h('label', { class: 'f-label', for: 'lg-pass' }, 'Contraseña'), pass),
      btn);
    fill(app, h('div', { class: 'login' }, form));
    (msg ? pass : user).focus();
  }

  function sessionLost() {
    S.user = null;
    renderLogin('Tu sesión venció. Volvé a iniciar sesión (no perdés lo que estabas editando).', 'info');
  }

  function logout() {
    if (isDirty() && !confirm('Tenés cambios sin publicar. ¿Cerrar sesión igual?')) return;
    api('logout', { method: 'POST' }).catch(function () {}).then(function () {
      S.user = null; S.entry = null; S.lib = null;
      history.replaceState(null, '', location.pathname);
      renderLogin();
    });
  }

  /* ============================== estructura común ============================== */
  function navLink(label, icon, href, on) {
    return h('a', { class: 'nav' + (on ? ' on' : ''), href: href }, ic(icon), label);
  }

  function header(active) {
    var menu = null;
    var btn = h('button', { type: 'button', 'aria-label': 'Cuenta', onclick: function (ev) {
      ev.stopPropagation();
      if (menu) { menu.remove(); menu = null; return; }
      menu = h('div', { class: 'menu' },
        h('div', { class: 'who-name' }, 'Sesión: ' + S.user),
        h('button', { type: 'button', onclick: logout }, ic('out'), 'Cerrar sesión'));
      who.appendChild(menu);
      document.addEventListener('click', function close() {
        if (menu) { menu.remove(); menu = null; }
        document.removeEventListener('click', close);
      });
    } }, (S.user || '?').charAt(0));
    var who = h('div', { class: 'who' }, btn);
    return h('header', { class: 'hd' },
      h('div', { class: 'hd-l' },
        h('span', { class: 'brand' }, 'fenix', h('i', null, 'aromatic')),
        navLink('Contenido', 'list', '#/collections/' + SCHEMA.collection.name, active === 'content'),
        navLink('Medios', 'image', '#/media', active === 'media')),
      h('div', { class: 'hd-r' },
        h('a', { class: 'ext', href: '/', target: '_blank', rel: 'noopener' }, ic('ext'), h('span', null, 'Ver sitio')),
        who));
  }

  /* ============================== router ============================== */
  function parseHash() {
    var p = (location.hash || '').replace(/^#\/?/, '').split('/');
    if (p[0] === 'media') return { view: 'media' };
    if (p[0] === 'collections' && p[2] === 'entries' && p[3]) return { view: 'entry', name: p[3] };
    return { view: 'collection' };
  }

  function route() {
    currentHash = location.hash;
    if (!S.user) return renderLogin();
    var r = parseHash();
    if (r.view === 'media') { S.entry = null; return renderMediaPage(); }
    if (r.view === 'entry') {
      if (S.entry && S.entry.file.name === r.name) return renderEditor();
      return openEntry(r.name);
    }
    S.entry = null;
    renderCollection();
  }

  window.addEventListener('hashchange', function () {
    if (suppress) { suppress = false; return; }
    if (isDirty() && !confirm('Tenés cambios sin publicar. ¿Salir sin guardarlos?')) {
      suppress = true;
      location.hash = currentHash;
      return;
    }
    if (S.entry && !(parseHash().view === 'entry' && parseHash().name === S.entry.file.name)) S.entry = null;
    route();
  });

  window.addEventListener('beforeunload', function (ev) {
    if (isDirty()) { ev.preventDefault(); ev.returnValue = ''; }
  });

  document.addEventListener('keydown', function (ev) {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's' && S.entry && S.user) {
      ev.preventDefault();
      publish();
    }
  });

  /* ============================== colección ============================== */
  function renderCollection() {
    var side = h('aside', { class: 'side' },
      h('h2', null, 'Colecciones'),
      h('a', { class: 'on', href: '#/collections/' + SCHEMA.collection.name }, SCHEMA.collection.label));
    var cards = h('div', { class: 'cards' }, SCHEMA.files.map(function (f) {
      return h('a', { class: 'entry', href: '#/collections/' + SCHEMA.collection.name + '/entries/' + f.name },
        h('div', null, h('b', null, f.label)), ic('arrowr'));
    }));
    var main = h('main', { class: 'main' },
      h('h1', null, SCHEMA.collection.label),
      h('p', { class: 'lead' }, 'Elegí qué parte del sitio querés editar.'),
      cards);
    fill(app, header('content'), h('div', { class: 'page' }, h('div', { class: 'layout' }, side, main)));
  }

  /* ============================== editor ============================== */
  function isDirty() {
    return Boolean(S.entry && S.entry.original !== null && JSON.stringify(S.entry.data) !== S.entry.original);
  }

  function defaults(fields) {
    var o = {};
    fields.forEach(function (f) {
      if (Object.prototype.hasOwnProperty.call(f, 'default')) o[f.name] = f.default;
      else if (f.widget === 'boolean') o[f.name] = false;
      else if (f.widget === 'list') o[f.name] = [];
      else if (f.widget === 'select' && f.options && f.options.length) o[f.name] = f.options[0].value;
      else o[f.name] = '';
    });
    return o;
  }

  function normalize(fields, obj) {
    fields.forEach(function (f) {
      if (f.widget === 'list') {
        if (!Array.isArray(obj[f.name])) obj[f.name] = [];
        if (f.fields) obj[f.name].forEach(function (it) { normalize(f.fields, it); });
      } else if (f.widget === 'boolean') {
        if (typeof obj[f.name] !== 'boolean') obj[f.name] = Object.prototype.hasOwnProperty.call(f, 'default') ? f.default : false;
      } else if (obj[f.name] == null) {
        obj[f.name] = '';
      }
    });
  }

  function openEntry(name) {
    var file = SCHEMA.files.filter(function (f) { return f.name === name; })[0];
    if (!file) { location.hash = '#/collections/' + SCHEMA.collection.name; return; }
    fill(app, header('content'), h('div', { class: 'page' }, h('p', { class: 'boot' }, 'Cargando…')));
    api('content/' + name).then(function (r) {
      var data = r.data || {};
      normalize(file.fields, data);
      S.entry = { file: file, data: data, source: r.source, original: JSON.stringify(data), errors: {}, busy: false };
      renderEditor();
    }).catch(function (e) {
      if (e.handled) return;
      fill(app, header('content'), h('div', { class: 'page' },
        h('div', { class: 'editor' }, h('div', { class: 'errbox' }, 'No se pudo cargar: ' + e.message),
          h('a', { class: 'btn', href: '#/collections/' + SCHEMA.collection.name }, 'Volver'))));
    });
  }

  function renderEditor() {
    var E = S.entry;
    var y = window.scrollY;
    E.stateEl = h('span', { class: 'state' }, 'Publicado');
    E.pubBtn = h('button', { class: 'btn green lg', type: 'button', onclick: publish }, ic('check'), 'Publicar');

    var tb = h('div', { class: 'tb' },
      h('div', { class: 'tb-l' },
        h('a', { class: 'back', href: '#/collections/' + SCHEMA.collection.name, 'aria-label': 'Volver a la lista' },
          h('span', { class: 'arrow' }, ic('back')),
          h('span', { style: 'min-width:0' },
            h('div', { class: 'crumb' }, 'Editando en ', h('b', null, SCHEMA.collection.label)),
            h('div', { class: 'ttl' }, E.file.label)))),
      h('div', { class: 'tb-r' }, E.stateEl, E.pubBtn));

    var extra = [];
    if (E.source === 'original') {
      extra.push(h('div', { class: 'notice' }, 'Esta sección todavía no se guardó desde el administrador: se muestra el contenido original del sitio. Al publicar, tu versión pasa a ser la que se ve.'));
    }
    var n = Object.keys(E.errors).length;
    if (n) extra.push(h('div', { class: 'errbox' }, 'Hay ' + n + (n === 1 ? ' campo' : ' campos') + ' para revisar (marcados en rojo).'));

    var form = h('div', { class: 'editor' }, extra, renderFields(E.file.fields, E.data, ''));
    fill(app, header('content'), tb, form);
    updateDirty();
    requestAnimationFrame(function () {
      autosizeAll(form);
      window.scrollTo(0, y);
    });
  }

  function updateDirty() {
    var E = S.entry;
    if (!E || !E.stateEl) return;
    var d = isDirty();
    E.stateEl.textContent = d ? 'Cambios sin publicar' : 'Publicado';
    E.stateEl.className = 'state' + (d ? ' dirty' : '');
    E.pubBtn.disabled = E.busy || !d;
  }

  function publish() {
    var E = S.entry;
    if (!E || E.busy) return;
    var errs = {};
    validate(E.file.fields, E.data, '', errs);
    if (Object.keys(errs).length) {
      E.errors = errs;
      renderEditor();
      var first = document.querySelector('.f.err');
      if (first) first.scrollIntoView({ block: 'center', behavior: 'smooth' });
      toast('Revisá los campos marcados en rojo antes de publicar.', 'error');
      return;
    }
    E.errors = {};
    E.busy = true;
    E.pubBtn.disabled = true;
    E.pubBtn.lastChild.textContent = 'Publicando…';
    var snapshot = JSON.stringify(E.data);
    api('content/' + E.file.name, { method: 'PUT', json: E.data }).then(function () {
      E.original = snapshot;
      E.source = 'blob';
      toast('Cambios publicados. Ya se ven en el sitio.');
    }).catch(function (e) {
      if (!e.handled) toast(e.message, 'error');
    }).then(function () {
      E.busy = false;
      if (E.pubBtn) E.pubBtn.lastChild.textContent = 'Publicar';
      updateDirty();
    });
  }

  function validate(fields, obj, path, errs) {
    fields.forEach(function (f) {
      var p = path ? path + '.' + f.name : f.name;
      var v = obj[f.name];
      if (f.widget === 'list') {
        (Array.isArray(v) ? v : []).forEach(function (it, i) {
          if (f.fields) validate(f.fields, it, p + '.' + i, errs);
          else if (!String(it == null ? '' : it).trim() && f.required !== false) errs[p + '.' + i] = 'Este campo es obligatorio.';
        });
        return;
      }
      if (f.widget === 'boolean') return;
      var s = v == null ? '' : String(v).trim();
      if (!s) { if (f.required !== false) errs[p] = 'Este campo es obligatorio.'; return; }
      if (f.pattern && !new RegExp(f.pattern[0]).test(s)) errs[p] = f.pattern[1];
    });
  }

  /* ---------- campos ---------- */
  function autosize(t) { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 4) + 'px'; }
  function autosizeAll(root) { Array.prototype.forEach.call(root.querySelectorAll('textarea.inp'), autosize); }

  function renderFields(fields, obj, path) {
    return fields.map(function (f) {
      var p = path ? path + '.' + f.name : f.name;
      switch (f.widget) {
        case 'text': return textField(f, obj, p);
        case 'boolean': return boolField(f, obj, p);
        case 'select': return selectField(f, obj, p);
        case 'color': return colorField(f, obj, p);
        case 'image': return imageField(f, obj, p);
        case 'list': return listField(f, obj, p);
        default: return stringField(f, obj, p);
      }
    });
  }

  function wrapField(f, path, control, cls) {
    var err = S.entry && S.entry.errors[path];
    var label = h('label', { class: 'f-label' }, f.label, f.required === false && f.widget !== 'boolean' && f.widget !== 'list' ? h('span', { class: 'opt' }, '· opcional') : null);
    return h('div', { class: 'f' + (cls ? ' ' + cls : '') + (err ? ' err' : ''), 'data-path': path },
      label, control,
      f.hint ? h('div', { class: 'hint' }, f.hint) : null,
      err ? h('div', { class: 'msg' }, err) : null);
  }

  function touch(wrap, path) {
    if (S.entry && S.entry.errors[path]) {
      delete S.entry.errors[path];
      wrap.classList.remove('err');
      var m = wrap.querySelector(':scope > .msg');
      if (m) m.remove();
    }
    updateDirty();
  }

  function stringField(f, obj, path) {
    var inp = h('input', { class: 'inp', type: 'text', value: obj[f.name] == null ? '' : obj[f.name] });
    var wrap = wrapField(f, path, inp);
    var lab = wrap.querySelector('.f-label');
    var id = 'in-' + path.replace(/\W/g, '-');
    inp.id = id; lab.setAttribute('for', id);
    inp.addEventListener('input', function () { obj[f.name] = inp.value; touch(wrap, path); });
    return wrap;
  }

  function textField(f, obj, path) {
    var ta = h('textarea', { class: 'inp', rows: 3 });
    ta.value = obj[f.name] == null ? '' : obj[f.name];
    var wrap = wrapField(f, path, ta);
    var id = 'in-' + path.replace(/\W/g, '-');
    ta.id = id; wrap.querySelector('.f-label').setAttribute('for', id);
    ta.addEventListener('input', function () { obj[f.name] = ta.value; autosize(ta); touch(wrap, path); });
    return wrap;
  }

  function boolField(f, obj, path) {
    var cb = h('input', { type: 'checkbox', checked: obj[f.name] === true });
    var txt = h('span', null, obj[f.name] === true ? 'Activado' : 'Desactivado');
    var control = h('div', { class: 'tgrow' }, h('label', { class: 'tg' }, cb, h('i')), txt);
    var wrap = wrapField(f, path, control);
    cb.addEventListener('change', function () {
      obj[f.name] = cb.checked;
      txt.textContent = cb.checked ? 'Activado' : 'Desactivado';
      touch(wrap, path);
    });
    return wrap;
  }

  function selectField(f, obj, path) {
    var sel = h('select', { class: 'inp' },
      (f.options || []).map(function (o) { return h('option', { value: o.value, selected: obj[f.name] === o.value }, o.label); }));
    if (obj[f.name] == null || obj[f.name] === '') obj[f.name] = (f.options && f.options[0] && f.options[0].value) || '';
    var wrap = wrapField(f, path, sel);
    sel.addEventListener('change', function () { obj[f.name] = sel.value; touch(wrap, path); });
    return wrap;
  }

  function colorField(f, obj, path) {
    var hexOk = function (v) { return /^#[0-9a-f]{6}$/i.test(v || ''); };
    var pick = h('input', { type: 'color', value: hexOk(obj[f.name]) ? obj[f.name] : '#cccccc', 'aria-label': 'Elegir color' });
    var txt = h('input', { class: 'inp', type: 'text', value: obj[f.name] || '', placeholder: '#rrggbb', maxlength: 9 });
    var wrap = wrapField(f, path, h('div', { class: 'colorrow' }, h('span', { class: 'sw' }, pick), txt));
    pick.addEventListener('input', function () { obj[f.name] = pick.value; txt.value = pick.value; touch(wrap, path); });
    txt.addEventListener('input', function () {
      obj[f.name] = txt.value.trim();
      if (hexOk(txt.value.trim())) pick.value = txt.value.trim();
      touch(wrap, path);
    });
    return wrap;
  }

  function imgSrc(v) { return /^(https?:)?\/\//i.test(v) || v.charAt(0) === '/' ? v : '/' + v; }

  function imageField(f, obj, path) {
    var th = h('div', { class: 'th' });
    var pathEl = h('div', { class: 'path' });
    var acts = h('div', { class: 'acts' });
    var wrap;
    function draw() {
      var v = obj[f.name] || '';
      fill(th, v ? h('img', { src: imgSrc(v), alt: '' }) : ic('image'));
      pathEl.textContent = v || 'Sin imagen';
      fill(acts, 
        h('button', { class: 'btn sm primary', type: 'button', onclick: function () {
          openPicker(function (item) { obj[f.name] = item.path; draw(); touch(wrap, path); });
        } }, ic('image'), v ? 'Cambiar imagen' : 'Elegir una imagen'),
        v ? h('button', { class: 'btn sm red', type: 'button', onclick: function () { obj[f.name] = ''; draw(); touch(wrap, path); } }, 'Quitar imagen') : null);
    }
    wrap = wrapField(f, path, h('div', { class: 'imgbox' }, th, h('div', null, pathEl, acts)), 'f-block');
    wrap.classList.add('f-img');
    draw();
    return wrap;
  }

  /* ---------- listas ---------- */
  function summaryOf(f, item) {
    var tpl = f.summary || '{{fields.' + f.fields[0].name + '}}';
    return tpl.replace(/\{\{\s*fields\.(\w+)\s*\}\}/g, function (m, k) {
      return item[k] == null ? '' : String(item[k]).trim();
    }).replace(/\s+/g, ' ').trim();
  }

  function listField(f, obj, path) {
    if (!Array.isArray(obj[f.name])) obj[f.name] = [];
    var arr = obj[f.name];
    var simple = !f.fields;
    var canAdd = f.allow_add !== false;
    var singular = f.label_singular || 'elemento';
    var E = S.entry;
    var box = h('div', { class: 'list' });
    var wrap = h('div', { class: 'f f-block f-list', 'data-path': path },
      h('label', { class: 'f-label' }, f.label), box,
      f.hint ? h('div', { class: 'hint' }, f.hint) : null);

    // si venimos de un error de validación, se despliegan los ítems con problemas
    if (!simple) {
      arr.forEach(function (it, i) {
        var pre = path + '.' + i + '.';
        if (Object.keys(E.errors).some(function (k) { return k.indexOf(pre) === 0; })) OPEN.add(it);
      });
    }

    function clearErrors() {
      Object.keys(E.errors).forEach(function (k) { if (k.indexOf(path + '.') === 0) delete E.errors[k]; });
    }
    function change() { clearErrors(); updateDirty(); draw(); }
    function move(i, j) {
      if (j < 0 || j >= arr.length || i === j) return;
      var it = arr.splice(i, 1)[0];
      arr.splice(j, 0, it);
      change();
    }
    function remove(i) {
      var label = simple ? String(arr[i]) : summaryOf(f, arr[i]);
      if (!confirm('¿Eliminar ' + singular + (label ? ' «' + label + '»' : '') + '?')) return;
      arr.splice(i, 1);
      change();
    }
    function addItem() {
      var it = simple ? '' : defaults(f.fields);
      arr.push(it);
      if (!simple) OPEN.add(it);
      change();
      var last = box.querySelectorAll('.li');
      if (last.length) {
        var el = last[last.length - 1];
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        var first = el.querySelector('input.inp, textarea.inp');
        if (first) first.focus({ preventScroll: true });
      }
    }

    var dragFrom = -1;
    function dragHandlers(li, i, grip) {
      grip.addEventListener('mousedown', function () { li.draggable = true; });
      grip.addEventListener('mouseup', function () { li.draggable = false; });
      li.addEventListener('dragstart', function (ev) {
        dragFrom = i; li.classList.add('dragging');
        ev.dataTransfer.effectAllowed = 'move';
        try { ev.dataTransfer.setData('text/plain', String(i)); } catch (e) { /* Safari */ }
      });
      li.addEventListener('dragend', function () { li.draggable = false; li.classList.remove('dragging'); dragFrom = -1; });
      li.addEventListener('dragover', function (ev) { if (dragFrom < 0) return; ev.preventDefault(); li.classList.add('drag-over'); });
      li.addEventListener('dragleave', function () { li.classList.remove('drag-over'); });
      li.addEventListener('drop', function (ev) {
        ev.preventDefault();
        li.classList.remove('drag-over');
        if (dragFrom >= 0 && dragFrom !== i) move(dragFrom, i);
      });
    }

    function iconBtn(cls, icon, label, fn, disabled) {
      return h('button', { class: 'ib ' + cls, type: 'button', 'aria-label': label, title: label, disabled: disabled, onclick: fn }, ic(icon));
    }

    function rowSimple(v, i) {
      var inp = h('input', { class: 'inp', type: 'text', value: v == null ? '' : v, 'aria-label': f.label + ' ' + (i + 1) });
      var path_i = path + '.' + i;
      var grip = h('span', { class: 'grip', title: 'Arrastrar para ordenar' }, ic('grip'));
      var li = h('div', { class: 'li' }, h('div', { class: 'li-simple' }, grip, inp,
        iconBtn('', 'up', 'Subir', function () { move(i, i - 1); }, i === 0),
        iconBtn('', 'down', 'Bajar', function () { move(i, i + 1); }, i === arr.length - 1),
        iconBtn('del', 'trash', 'Eliminar', function () { remove(i); })),
        E.errors[path_i] ? h('div', { class: 'msg', style: 'padding:0 12px 8px' }, E.errors[path_i]) : null);
      inp.addEventListener('input', function () { arr[i] = inp.value; delete E.errors[path_i]; updateDirty(); });
      dragHandlers(li, i, grip);
      return li;
    }

    function rowObject(item, i) {
      var grip = h('span', { class: 'grip', title: 'Arrastrar para ordenar' }, ic('grip'));
      var sum = h('button', { class: 'sum', type: 'button' });
      var body = h('div', { class: 'li-body' }, renderFields(f.fields, item, path + '.' + i));
      var hasErr = Object.keys(E.errors).some(function (k) { return k.indexOf(path + '.' + i + '.') === 0; });
      var li = h('div', { class: 'li' + (OPEN.has(item) ? ' open' : '') + (hasErr ? ' has-err' : '') });
      function head() {
        var t = summaryOf(f, item);
        fill(sum, t || h('em', null, 'Sin título'), item.visible === false ? h('span', { class: 'tag' }, 'Oculto') : null);
      }
      function toggle() {
        if (OPEN.has(item)) OPEN.delete(item); else OPEN.add(item);
        li.classList.toggle('open', OPEN.has(item));
        if (OPEN.has(item)) autosizeAll(body);
      }
      head();
      sum.addEventListener('click', toggle);
      body.addEventListener('input', head);
      body.addEventListener('change', function (ev) {
        head();
        // «Marcado al entrar»: solo uno a la vez
        if (ev.target && ev.target.type === 'checkbox' && item.inicial === true && f.fields.some(function (x) { return x.name === 'inicial'; })) {
          var chg = false;
          arr.forEach(function (o) { if (o !== item && o.inicial === true) { o.inicial = false; chg = true; } });
          if (chg) { draw(); updateDirty(); }
        }
      });
      li.appendChild(h('div', { class: 'li-top' }, grip, sum,
        iconBtn('', 'up', 'Subir', function () { move(i, i - 1); }, i === 0),
        iconBtn('', 'down', 'Bajar', function () { move(i, i + 1); }, i === arr.length - 1),
        canAdd ? iconBtn('del', 'trash', 'Eliminar', function () { remove(i); }) : null,
        iconBtn('', 'chev', 'Desplegar o plegar', toggle)));
      li.querySelector('.ib:last-child svg').classList.add('chev');
      li.appendChild(body);
      dragHandlers(li, i, grip);
      return li;
    }

    function draw() {
      var top = h('div', { class: 'list-top' },
        h('span', { class: 'count' }, arr.length + (arr.length === 1 ? ' elemento' : ' elementos')),
        simple || !arr.length ? null : h('div', { class: 'grp' },
          h('button', { class: 'btn sm', type: 'button', onclick: function () {
            var allOpen = arr.every(function (it) { return OPEN.has(it); });
            arr.forEach(function (it) { if (allOpen) OPEN.delete(it); else OPEN.add(it); });
            draw();
            autosizeAll(box);
          } }, 'Expandir / plegar todo')));
      var rows = arr.length
        ? arr.map(function (it, i) { return simple ? rowSimple(it, i) : rowObject(it, i); })
        : [h('div', { class: 'list-empty' }, 'Todavía no hay elementos.')];
      var bottom = canAdd ? h('div', { class: 'addbar' },
        h('button', { class: 'btn primary', type: 'button', onclick: addItem }, ic('plus'), 'Agregar ' + singular)) : null;
      fill(box, top, rows, bottom);
      autosizeAll(box);
    }
    draw();
    return wrap;
  }

  /* ============================== medios ============================== */
  function loadLib(force) {
    if (S.lib && !force) return Promise.resolve(S.lib);
    return Promise.all([
      api('media'),
      fetch('/admin/media-existentes.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; })
    ]).then(function (r) { S.lib = { up: r[0].items || [], st: r[1] || [] }; return S.lib; });
  }

  function toBlob(canvas, type, q) {
    return new Promise(function (res) { canvas.toBlob(res, type, q); });
  }

  /* Achica y comprime la foto antes de subirla (máx. 1600 px). Así carga rápido y entra en el límite. */
  function prepareImage(file) {
    var LIMIT = 4.5 * 1024 * 1024;
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) return Promise.reject(new Error('Formato no permitido: usá JPG, PNG, WEBP o GIF.'));
    if (file.type === 'image/gif') return file.size <= LIMIT ? Promise.resolve(file) : Promise.reject(new Error('El GIF supera los 4,5 MB.'));
    var make = window.createImageBitmap
      ? createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return null; })
      : Promise.resolve(null);
    return make.then(function (bmp) {
      if (!bmp) return file.size <= LIMIT ? file : Promise.reject(new Error('No se pudo procesar la imagen.'));
      var scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      if (scale === 1 && file.size <= 800 * 1024) return file;
      var c = document.createElement('canvas');
      c.width = Math.round(bmp.width * scale);
      c.height = Math.round(bmp.height * scale);
      var ctx = c.getContext('2d');
      if (file.type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
      ctx.drawImage(bmp, 0, 0, c.width, c.height);
      return toBlob(c, 'image/webp', 0.86).then(function (b) {
        if (b && b.type === 'image/webp') return b;
        return toBlob(c, file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.88);
      }).then(function (b) {
        var best = b && (b.size < file.size || file.size > LIMIT) ? b : file;
        if (best.size > LIMIT) throw new Error('La imagen sigue pesando más de 4,5 MB. Probá con una más chica.');
        return best;
      });
    });
  }

  /* Biblioteca: se usa en la pestaña «Medios» y en la ventana «Elegir imagen» */
  function mediaView(opts) {
    var selected = null;
    var query = '';
    var grid = h('div', { class: 'mgrid' });
    var foot = h('div', { class: 'mfoot', hidden: true });
    var status = h('span', { class: 'hint' });
    var search = h('input', { class: 'inp search', type: 'search', placeholder: 'Buscar por nombre…', 'aria-label': 'Buscar' });
    var file = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', multiple: true, hidden: true });
    var upBtn = h('button', { class: 'btn primary', type: 'button', onclick: function () { file.click(); } }, ic('upload'), 'Subir imagen');
    var root = h('div', { class: 'media' },
      h('div', { class: 'mbar' }, h('h1', null, opts.pick ? 'Elegir imagen' : 'Medios'), status, search, upBtn, file),
      grid, foot);

    function items() {
      var L = S.lib;
      return L.up.map(function (i) { return Object.assign({ origin: 'up' }, i); })
        .concat(L.st.map(function (i) { return Object.assign({ origin: 'st' }, i); }));
    }

    function drawFoot() {
      foot.hidden = !selected;
      if (!selected) return;
      var it = selected;
      fill(foot, 
        h('span', { class: 'nm' }, it.name + (it.size ? ' · ' + fmtSize(it.size) : '')),
        opts.pick ? h('button', { class: 'btn primary', type: 'button', onclick: function () { opts.onPick(it); } }, ic('check'), 'Elegir imagen') : null,
        h('button', { class: 'btn', type: 'button', onclick: function () {
          var done = function () { toast('Ruta copiada: ' + it.path); };
          if (navigator.clipboard) navigator.clipboard.writeText(it.path).then(done, function () { prompt('Copiá la ruta:', it.path); });
          else prompt('Copiá la ruta:', it.path);
        } }, ic('copy'), 'Copiar ruta'),
        it.origin === 'up' ? h('button', { class: 'btn red', type: 'button', onclick: function () { del(it); } }, ic('trash'), 'Eliminar') : null);
    }

    function del(it) {
      if (!confirm('¿Eliminar «' + it.name + '»? Si se usa en el sitio, dejará de verse.')) return;
      api('media/' + encodeURIComponent(it.key), { method: 'DELETE' }).then(function () {
        S.lib.up = S.lib.up.filter(function (x) { return x.key !== it.key; });
        selected = null;
        draw();
        toast('Imagen eliminada.');
      }).catch(function (e) { if (!e.handled) toast(e.message, 'error'); });
    }

    function draw() {
      var q = query.trim().toLowerCase();
      var list = items().filter(function (i) { return !q || i.name.toLowerCase().indexOf(q) !== -1; });
      fill(grid, list.length ? list.map(function (it) {
        var card = h('button', { class: 'mc' + (selected && selected.path === it.path ? ' sel' : ''), type: 'button', title: it.name,
          onclick: function () {
            selected = it;
            Array.prototype.forEach.call(grid.children, function (c) { c.classList.remove('sel'); });
            card.classList.add('sel');
            drawFoot();
          },
          ondblclick: function () { if (opts.pick) opts.onPick(it); } },
          h('div', { class: 'pic' }, h('img', { src: it.path, alt: '', loading: 'lazy' })),
          h('div', { class: 'cap' }, h('b', null, it.name), h('small', null, fmtSize(it.size)), h('span', { class: 'b' }, it.origin === 'up' ? 'Subida' : 'Sitio')));
        return card;
      }) : h('div', { class: 'mempty' }, 'No hay imágenes.'));
      drawFoot();
    }

    search.addEventListener('input', function () { query = search.value; draw(); });

    file.addEventListener('change', function () {
      var files = Array.prototype.slice.call(file.files);
      file.value = '';
      if (!files.length) return;
      upBtn.disabled = true;
      var n = 0;
      files.reduce(function (p, f) {
        return p.then(function () {
          status.textContent = 'Subiendo ' + (++n) + ' de ' + files.length + '…';
          return prepareImage(f).then(function (blob) {
            return api('media', { method: 'POST', body: blob, headers: { 'Content-Type': blob.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(f.name) } });
          }).then(function (r) {
            S.lib.up.unshift(r.item);
            selected = Object.assign({ origin: 'up' }, r.item);
            draw();
          }).catch(function (e) { if (!e.handled) toast(f.name + ': ' + e.message, 'error'); });
        });
      }, Promise.resolve()).then(function () {
        upBtn.disabled = false;
        status.textContent = '';
        toast(files.length === 1 ? 'Imagen subida.' : 'Imágenes subidas.');
      });
    });

    grid.appendChild(h('div', { class: 'mempty' }, 'Cargando…'));
    loadLib(true).then(draw).catch(function (e) {
      if (!e.handled) fill(grid, h('div', { class: 'mempty' }, 'No se pudo cargar: ' + e.message));
    });
    return root;
  }

  function renderMediaPage() {
    fill(app, header('media'), h('div', { class: 'page' }, mediaView({ pick: false })));
  }

  function openPicker(onPick) {
    var ov = h('div', { class: 'ov', role: 'dialog', 'aria-modal': 'true' });
    function close() { ov.remove(); document.removeEventListener('keydown', esc); }
    function esc(ev) { if (ev.key === 'Escape') close(); }
    ov.addEventListener('click', function (ev) { if (ev.target === ov) close(); });
    document.addEventListener('keydown', esc);
    ov.appendChild(h('div', { class: 'dlg' },
      h('button', { class: 'close', type: 'button', 'aria-label': 'Cerrar', onclick: close }, '×'),
      mediaView({ pick: true, onPick: function (it) { close(); onPick(it); } })));
    document.body.appendChild(ov);
  }

  /* ============================== arranque ============================== */
  api('session').then(function (r) {
    S.user = r.user;
    route();
  }).catch(function (e) {
    if (e.data && e.data.configured === false) {
      renderLogin('El administrador todavía no está configurado: faltan las variables ADMIN_USER, ADMIN_PASSWORD y AUTH_SECRET en Netlify.');
    } else {
      renderLogin();
    }
  });
})();
