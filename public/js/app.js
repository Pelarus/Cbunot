// CBÜ Not — progressive enhancements. Every feature also works without JS.
(function () {
  'use strict';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function toast(msg) {
    var el = document.createElement('div');
    el.className = 'toast';
    el.setAttribute('role', 'status');
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { el.remove(); }, 2200);
  }

  // ---- Mobile nav
  var navToggle = $('.nav-toggle');
  var nav = $('#site-nav');
  if (navToggle && nav) {
    navToggle.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      navToggle.setAttribute('aria-expanded', String(open));
    });
  }

  // ---- Close user menu on outside click
  document.addEventListener('click', function (e) {
    $$('details.user-menu[open]').forEach(function (d) {
      if (!d.contains(e.target)) d.removeAttribute('open');
    });
  });

  // ---- Theme toggle
  var themeBtn = $('.theme-toggle');
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      var root = document.documentElement;
      var current = root.getAttribute('data-theme');
      if (!current) current = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      var next = current === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('theme', next); } catch (e) { /* ignore */ }
    });
  }

  // ---- Flash close
  $$('.flash-close').forEach(function (b) {
    b.addEventListener('click', function () { b.closest('.flash').remove(); });
  });

  // ---- Confirm dialogs
  $$('form[data-confirm]').forEach(function (f) {
    f.addEventListener('submit', function (e) {
      if (!window.confirm(f.getAttribute('data-confirm'))) e.preventDefault();
    });
  });

  // ---- Copy link
  $$('[data-copy]').forEach(function (b) {
    b.addEventListener('click', function () {
      var url = new URL(b.getAttribute('data-copy'), location.origin).href;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(function () { toast('Bağlantı kopyalandı'); }, function () { window.prompt('Bağlantıyı kopyala:', url); });
      } else {
        window.prompt('Bağlantıyı kopyala:', url);
      }
    });
  });

  // ---- Auto-submit selects
  $$('form[data-autosubmit] select').forEach(function (s) {
    s.addEventListener('change', function () { s.form.submit(); });
  });

  // ---- Client-side list filter (department page)
  function foldTr(s) {
    return String(s || '')
      .replace(/[İI]/g, 'i').replace(/ı/g, 'i')
      .toLowerCase()
      .replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u');
  }
  $$('[data-filter-target]').forEach(function (input) {
    var target = $(input.getAttribute('data-filter-target'));
    if (!target) return;
    input.addEventListener('input', function () {
      var q = foldTr(input.value.trim());
      $$('[data-filter-item]', target).forEach(function (li) {
        li.hidden = q && foldTr(li.getAttribute('data-filter-item')).indexOf(q) === -1;
      });
      $$('[data-filter-group]', target).forEach(function (g) {
        g.hidden = !$$('[data-filter-item]', g).some(function (li) { return !li.hidden; });
      });
    });
  });

  // ---- Vote & favorite via fetch (falls back to normal POST)
  function postForm(form) {
    return fetch(form.action, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(new FormData(form)).toString(),
      credentials: 'same-origin',
    }).then(function (r) {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    });
  }

  var vote = $('[data-vote]');
  if (vote) {
    $$('form', vote).forEach(function (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        postForm(form).then(function (data) {
          $('[data-score]', vote).textContent = data.score;
          $$('form', vote).forEach(function (f) {
            var btn = $('button', f);
            var dir = Number(btn.getAttribute('data-dir'));
            var active = data.myVote === dir;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', String(active));
            $('input[name="value"]', f).value = active ? 0 : dir;
          });
        }).catch(function () { form.submit(); });
      });
    });
  }

  var fav = $('form[data-fav]');
  if (fav) {
    fav.addEventListener('submit', function (e) {
      e.preventDefault();
      postForm(fav).then(function (data) {
        var btn = $('button', fav);
        btn.classList.toggle('active', data.favorite);
        btn.setAttribute('aria-pressed', String(data.favorite));
        $('[data-fav-icon]', fav).textContent = data.favorite ? '★' : '☆';
        $('[data-fav-count]', fav).textContent = data.favCount;
        toast(data.favorite ? 'Favorilere eklendi' : 'Favorilerden çıkarıldı');
      }).catch(function () { fav.submit(); });
    });
  }

  // ---- Upload form: course list + new course toggle + dropzone
  var uploadForm = $('#upload-form');
  if (uploadForm) {
    var dept = $('#department');
    var course = $('#course');
    var newCourse = $('#new-course');

    var syncNewCourse = function () {
      var show = !!dept.value && !course.value;
      newCourse.classList.toggle('is-hidden', !show);
      $$('input, select', newCourse).forEach(function (el) { el.disabled = !show; });
    };

    var loadCourses = function (selected) {
      course.innerHTML = '';
      var opt0 = document.createElement('option');
      opt0.value = '';
      if (!dept.value) {
        opt0.textContent = 'Önce bölüm seç';
        course.appendChild(opt0);
        syncNewCourse();
        return;
      }
      opt0.textContent = 'Yükleniyor…';
      course.appendChild(opt0);
      fetch('/api/dersler?bolum=' + encodeURIComponent(dept.value), { headers: { Accept: 'application/json' } })
        .then(function (r) { return r.json(); })
        .then(function (list) {
          opt0.textContent = '— Listede yok, yeni ders ekleyeceğim —';
          list.forEach(function (c) {
            var o = document.createElement('option');
            o.value = c.id;
            o.textContent = (c.code ? c.code + ' · ' : '') + c.name + (c.note_count ? ' (' + c.note_count + ' not)' : '');
            if (String(c.id) === String(selected)) o.selected = true;
            course.appendChild(o);
          });
          syncNewCourse();
        })
        .catch(function () { opt0.textContent = '— Listede yok, yeni ders ekleyeceğim —'; syncNewCourse(); });
    };

    dept.addEventListener('change', function () { loadCourses(''); });
    course.addEventListener('change', syncNewCourse);
    syncNewCourse();

    var dz = $('#dropzone');
    var fileInput = $('#file-input');
    var fileName = $('#file-name');
    var showName = function () {
      var f = fileInput.files && fileInput.files[0];
      fileName.textContent = f ? f.name + ' (' + (f.size / 1048576).toFixed(1) + ' MB)' : '';
    };
    fileInput.addEventListener('change', showName);
    ['dragenter', 'dragover'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('dragover'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      dz.addEventListener(ev, function () { dz.classList.remove('dragover'); });
    });
    dz.addEventListener('drop', function (e) {
      e.preventDefault();
      if (e.dataTransfer && e.dataTransfer.files.length) {
        fileInput.files = e.dataTransfer.files;
        showName();
      }
    });

    uploadForm.addEventListener('submit', function () {
      var btn = $('button[type="submit"]', uploadForm);
      btn.disabled = true;
      btn.textContent = btn.getAttribute('data-loading-text') || '…';
    });
  }
})();
