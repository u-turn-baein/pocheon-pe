/* =========================================================
   포천 씽씽체육 — app.js
   시안 체험 모드: 브라우저 localStorage에 저장
   ========================================================= */
(function () {
  'use strict';

  var STORAGE_KEY = 'pocheon-pe-v1';
  var MAX_PHOTO_DIM = 400;
  var PHOTO_QUALITY = 0.82;

  /* ---------- 작은 도우미 ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function makeId() {
    return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function classLabel(c) { return c.grade + '학년 ' + c.classNo + '반'; }

  /* ---------- 데이터 ---------- */
  function defaultDb() {
    var classes = [];
    for (var n = 1; n <= 6; n++) classes.push({ id: '5-' + n, grade: 5, classNo: n });
    return { classes: classes, students: [], adminPin: '1234' };
  }

  function loadDb() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultDb();
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return defaultDb();

      var seen = {};
      var classes = Array.isArray(parsed.classes)
        ? parsed.classes
            .filter(function (c) {
              return c && Number.isInteger(c.grade) && Number.isInteger(c.classNo) &&
                c.grade >= 1 && c.grade <= 6 && c.classNo >= 1 && c.classNo <= 30;
            })
            .map(function (c) {
              return { id: c.grade + '-' + c.classNo, grade: c.grade, classNo: c.classNo };
            })
            .filter(function (c) {
              if (seen[c.id]) return false;
              seen[c.id] = true;
              return true;
            })
        : defaultDb().classes;

      var students = Array.isArray(parsed.students)
        ? parsed.students
            .filter(function (s) { return s && typeof s.name === 'string' && s.name; })
            .map(function (s) {
              return {
                id: String(s.id || makeId()),
                classId: String(s.classId || ''),
                name: String(s.name),
                photo: typeof s.photo === 'string' ? s.photo : '',
                phone: typeof s.phone === 'string' ? s.phone : '',
                address: typeof s.address === 'string' ? s.address : '',
                pin: /^\d{4}$/.test(String(s.pin)) ? String(s.pin) : '0000',
                createdAt: s.createdAt || Date.now(),
                updatedAt: s.updatedAt || Date.now()
              };
            })
        : [];

      var adminPin = /^\d{4,8}$/.test(String(parsed.adminPin)) ? String(parsed.adminPin) : '1234';
      return { classes: classes, students: students, adminPin: adminPin };
    } catch (e) {
      return defaultDb();
    }
  }

  var db = loadDb();

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
      return true;
    } catch (e) {
      return false;
    }
  }

  function findClass(id) {
    for (var i = 0; i < db.classes.length; i++) if (db.classes[i].id === id) return db.classes[i];
    return null;
  }

  function sortedClasses() {
    return db.classes.slice().sort(function (a, b) {
      return a.grade - b.grade || a.classNo - b.classNo;
    });
  }

  function studentsInClass(classId) {
    return db.students.filter(function (s) { return s.classId === classId; });
  }

  function classLabelById(id) {
    var c = findClass(id);
    return c ? classLabel(c) : '반 미지정';
  }

  function findStudent(id) {
    for (var i = 0; i < db.students.length; i++) if (db.students[i].id === id) return db.students[i];
    return null;
  }

  /* ---------- 상태 ---------- */
  var activeTab = 'register';

  var registerClassId = null;
  var registerPhoto = '';

  var myClassId = null;
  var myStudentId = null;      // 지금 로그인해서 보고 있는 학생 id
  var myEditClassId = null;
  var myEditPhoto = '';
  var myEditPhotoChanged = false;

  var adminLoggedIn = false;
  var adminView = 'faces';
  var adminFilter = 'all';
  var memorizeMode = false;
  var revealedIds = {};

  var detailStudentId = null;
  var editStudentId = null;
  var editPhoto = '';
  var editPhotoChanged = false;

  var confirmCallback = null;
  var toastTimer = null;

  /* ---------- 공통 UI ---------- */
  function showError(el, msg) {
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    return false;
  }

  function hideError(el) {
    if (!el) return;
    el.hidden = true;
    el.textContent = '';
  }

  function toast(msg, ms) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.hidden = true;
      el.classList.remove('show');
    }, ms || Math.min(5200, 2400 + msg.length * 28));
  }

  function openModal(sel) {
    var el = $(sel);
    if (!el) return;
    el.hidden = false;
    document.body.classList.add('modal-open');
  }

  function closeModal(sel) {
    var el = $(sel);
    if (!el) return;
    el.hidden = true;
    if (!$$('.modal-backdrop').some(function (m) { return !m.hidden; })) {
      document.body.classList.remove('modal-open');
    }
  }

  function openConfirm(opts) {
    $('#confirm-title').textContent = opts.title || '확인';
    $('#confirm-message').textContent = opts.message || '';
    $('#confirm-ok').textContent = opts.okLabel || '확인';
    confirmCallback = opts.onOk || null;
    openModal('#confirm-modal');
  }

  /* 사진 상자에 이미지 또는 빗표시 */
  function renderPhotoBox(container, dataUrl, alt, placeholder) {
    if (!container) return;
    container.textContent = '';
    if (dataUrl) {
      var img = document.createElement('img');
      img.src = dataUrl;
      img.alt = alt || '사진';
      container.appendChild(img);
      container.classList.add('has-photo');
    } else {
      var span = document.createElement('span');
      span.className = 'photo-placeholder';
      span.textContent = placeholder || '📷';
      span.setAttribute('aria-hidden', 'true');
      container.appendChild(span);
      container.classList.remove('has-photo');
    }
  }

  /* 사진 파일 → 최대 400px JPEG dataURL */
  function processImageFile(file, cb) {
    if (!file) return;
    if (!file.type || file.type.indexOf('image/') !== 0) {
      toast('사진 파일만 올릴 수 있어요.');
      return;
    }
    var reader = new FileReader();
    reader.onerror = function () { toast('사진을 읽지 못했어요. 다른 사진으로 다시 시도해 주세요.'); };
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        try {
          var w0 = img.naturalWidth || img.width;
          var h0 = img.naturalHeight || img.height;
          if (!w0 || !h0) throw new Error('empty image');
          var scale = Math.min(1, MAX_PHOTO_DIM / Math.max(w0, h0));
          var w = Math.max(1, Math.round(w0 * scale));
          var h = Math.max(1, Math.round(h0 * scale));
          var canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          cb(canvas.toDataURL('image/jpeg', PHOTO_QUALITY));
        } catch (err) {
          toast('사진을 변환하지 못했어요. 다른 사진으로 다시 시도해 주세요.');
        }
      };
      img.onerror = function () { toast('사진을 불러오지 못했어요. 다른 사진으로 다시 시도해 주세요.'); };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  function bindPhotoPicker(opts) {
    // opts: { input, button, preview, removeBtn, getPhoto, setPhoto }
    var input = $(opts.input);
    var button = $(opts.button);
    var preview = $(opts.preview);
    var removeBtn = opts.removeBtn ? $(opts.removeBtn) : null;

    if (button && input) {
      button.addEventListener('click', function () { input.click(); });
    }
    if (input) {
      input.addEventListener('change', function (e) {
        var file = e.target.files && e.target.files[0];
        if (file) {
          processImageFile(file, function (dataUrl) {
            opts.setPhoto(dataUrl);
            renderPhotoBox(preview, dataUrl, opts.alt || '사진', opts.placeholder || '📷');
            if (removeBtn) removeBtn.hidden = false;
          });
        }
        e.target.value = '';
      });
    }
    if (removeBtn) {
      removeBtn.addEventListener('click', function () {
        opts.setPhoto('');
        renderPhotoBox(preview, '', opts.alt || '사진', opts.placeholder || '📷');
        removeBtn.hidden = true;
      });
    }
  }

  /* ---------- 반 칩 렌더 ---------- */
  function renderClassChips(container, selectedId, onPick) {
    if (!container) return;
    container.textContent = '';
    var classes = sortedClasses();
    if (!classes.length) {
      var p = document.createElement('p');
      p.className = 'hint';
      p.textContent = '등록된 반이 없어요. 선생님 화면의 ‘반 설정 관리’에서 반을 추가해 주세요.';
      container.appendChild(p);
      return;
    }
    classes.forEach(function (c) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip' + (c.id === selectedId ? ' is-active' : '');
      btn.textContent = classLabel(c);
      btn.setAttribute('aria-pressed', c.id === selectedId ? 'true' : 'false');
      btn.dataset.classId = c.id;
      btn.addEventListener('click', function () { onPick(c.id); });
      container.appendChild(btn);
    });
  }

  function paintRegisterClasses() {
    renderClassChips($('#register-class-chips'), registerClassId, function (id) {
      registerClassId = id;
      hideError($('#register-error'));
      paintRegisterClasses();
    });
  }

  function paintMyinfoClasses() {
    renderClassChips($('#myinfo-class-chips'), myClassId, function (id) {
      myClassId = id;
      hideError($('#myinfo-error'));
      paintMyinfoClasses();
    });
  }

  function paintMyEditClasses() {
    renderClassChips($('#myedit-class-chips'), myEditClassId, function (id) {
      myEditClassId = id;
      hideError($('#myedit-error'));
      paintMyEditClasses();
    });
  }

  function populateEditClassSelect() {
    var sel = $('#edit-class');
    if (!sel) return;
    var current = sel.value;
    sel.textContent = '';
    sortedClasses().forEach(function (c) {
      var opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = classLabel(c);
      sel.appendChild(opt);
    });
    if (current && findClass(current)) sel.value = current;
  }

  /* ---------- 탭 ---------- */
  function switchTab(tab) {
    if (activeTab === 'myinfo' && tab !== 'myinfo') closeMyInfo();
    activeTab = tab;

    $$('.nav-btn').forEach(function (b) {
      var on = b.dataset.tab === tab;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });

    var panels = { register: '#panel-register', myinfo: '#panel-myinfo', teacher: '#panel-teacher' };
    Object.keys(panels).forEach(function (k) {
      var el = $(panels[k]);
      if (el) el.hidden = k !== tab;
    });

    if (tab === 'teacher') renderTeacherArea();
    window.scrollTo(0, 0);
  }

  /* =========================================================
     탭 1: 내 정보 등록
     ========================================================= */
  function onRegisterSubmit(e) {
    e.preventDefault();
    var errEl = $('#register-error');
    var name = $('#register-name').value.trim().replace(/\s+/g, ' ');
    var phone = $('#register-phone').value.trim();
    var address = $('#register-address').value.trim();
    var pin = $('#register-pin').value.trim();

    if (!registerClassId || !findClass(registerClassId)) {
      return showError(errEl, '반을 선택해 주세요.');
    }
    if (!name) return showError(errEl, '이름을 입력해 주세요.');
    if (!/^\d{4}$/.test(pin)) return showError(errEl, '비밀번호는 숫자 4자리로 정해 주세요.');

    var dup = db.students.some(function (s) {
      return s.classId === registerClassId && s.name === name;
    });
    if (dup) {
      return showError(errEl, '같은 반에 같은 이름이 이미 등록되어 있어요. ‘내 정보 확인’ 탭에서 비밀번호로 확인해 주세요.');
    }

    var stu = {
      id: makeId(),
      classId: registerClassId,
      name: name,
      photo: registerPhoto,
      phone: phone,
      address: address,
      pin: pin,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    db.students.push(stu);
    if (!persist()) {
      db.students.pop();
      return showError(errEl, '저장 공간이 부족해 저장하지 못했어요. 사진을 줄여서 다시 시도해 주세요.');
    }

    hideError(errEl);
    $('#register-form').reset();
    registerPhoto = '';
    renderPhotoBox($('#register-photo-preview'), '', '내 사진', '📷');
    $('#register-photo-remove').hidden = true;

    toast('등록 완료! ' + name + ' 학생의 정보가 저장됐어요 🎉');
    if (adminLoggedIn) { renderAdminFilter(); renderStudentGrid(); renderClassManageList(); }
    var nameInput = $('#register-name');
    if (nameInput) nameInput.focus();
  }

  /* =========================================================
     탭 2: 내 정보 확인·수정
     ========================================================= */
  function onMyinfoSubmit(e) {
    e.preventDefault();
    var errEl = $('#myinfo-error');
    var name = $('#myinfo-name').value.trim().replace(/\s+/g, ' ');
    var pin = $('#myinfo-pin').value.trim();

    if (!myClassId || !findClass(myClassId)) return showError(errEl, '반을 선택해 주세요.');
    if (!name) return showError(errEl, '이름을 입력해 주세요.');
    if (!/^\d{4}$/.test(pin)) return showError(errEl, '비밀번호 4자리를 입력해 주세요.');

    var stu = null;
    for (var i = 0; i < db.students.length; i++) {
      var s = db.students[i];
      if (s.classId === myClassId && s.name === name && s.pin === pin) { stu = s; break; }
    }
    if (!stu) {
      return showError(errEl, '입력한 정보와 일치하는 학생을 찾지 못했어요. 반, 이름, 비밀번호를 다시 확인해 주세요.');
    }

    hideError(errEl);
    myStudentId = stu.id;
    $('#myinfo-login-card').hidden = true;
    $('#myinfo-edit-card').hidden = true;
    $('#myinfo-view-card').hidden = false;
    renderMyInfoView();
    window.scrollTo(0, 0);
  }

  function renderMyInfoView() {
    var stu = findStudent(myStudentId);
    if (!stu) { closeMyInfo(); return; }
    $('#myinfo-class-badge').textContent = classLabelById(stu.classId);
    $('#myinfo-name').textContent = stu.name;
    $('#myinfo-phone').textContent = stu.phone || '입력하지 않았어요';
    $('#myinfo-address').textContent = stu.address || '입력하지 않았어요';
    renderPhotoBox($('#myinfo-photo-box'), stu.photo, stu.name + ' 사진', '🙂');
  }

  function openMyEdit() {
    var stu = findStudent(myStudentId);
    if (!stu) { closeMyInfo(); return; }
    myEditClassId = stu.classId;
    myEditPhoto = stu.photo || '';
    myEditPhotoChanged = false;

    renderPhotoBox($('#myedit-photo-preview'), myEditPhoto, '내 사진', '🙂');
    $('#myedit-photo-remove').hidden = !myEditPhoto;
    $('#myedit-name').value = stu.name;
    $('#myedit-phone').value = stu.phone;
    $('#myedit-address').value = stu.address;
    $('#myedit-pin').value = '';
    hideError($('#myedit-error'));
    paintMyEditClasses();

    $('#myinfo-view-card').hidden = true;
    $('#myinfo-edit-card').hidden = false;
    window.scrollTo(0, 0);
  }

  function onMyEditSubmit(e) {
    e.preventDefault();
    var stu = findStudent(myStudentId);
    if (!stu) { closeMyInfo(); return; }
    var errEl = $('#myedit-error');
    var name = $('#myedit-name').value.trim().replace(/\s+/g, ' ');
    var phone = $('#myedit-phone').value.trim();
    var address = $('#myedit-address').value.trim();
    var newPin = $('#myedit-pin').value.trim();

    if (!myEditClassId || !findClass(myEditClassId)) return showError(errEl, '반을 선택해 주세요.');
    if (!name) return showError(errEl, '이름을 입력해 주세요.');
    var dup = db.students.some(function (s) {
      return s.id !== stu.id && s.classId === myEditClassId && s.name === name;
    });
    if (dup) return showError(errEl, '그 반에 같은 이름이 이미 있어요. 반이나 이름을 다시 확인해 주세요.');
    if (newPin && !/^\d{4}$/.test(newPin)) return showError(errEl, '새 비밀번호는 숫자 4자리로 입력해 주세요.');

    var backup = { name: stu.name, classId: stu.classId, phone: stu.phone, address: stu.address, pin: stu.pin, photo: stu.photo, updatedAt: stu.updatedAt };
    stu.name = name;
    stu.classId = myEditClassId;
    stu.phone = phone;
    stu.address = address;
    if (newPin) stu.pin = newPin;
    if (myEditPhotoChanged) stu.photo = myEditPhoto;
    stu.updatedAt = Date.now();

    if (!persist()) {
      Object.assign(stu, backup);
      return showError(errEl, '저장 공간이 부족해 저장하지 못했어요. 사진을 줄여서 다시 시도해 주세요.');
    }

    myClassId = stu.classId;
    $('#myinfo-edit-card').hidden = true;
    $('#myinfo-view-card').hidden = false;
    renderMyInfoView();
    paintMyinfoClasses();
    toast('수정 완료! 내 정보가 바뀌었어요 ✨');
    if (adminLoggedIn) { renderAdminFilter(); renderStudentGrid(); renderClassManageList(); }
  }

  function closeMyInfo() {
    myStudentId = null;
    $('#myinfo-view-card').hidden = true;
    $('#myinfo-edit-card').hidden = true;
    $('#myinfo-login-card').hidden = false;
    var pin = $('#myinfo-pin');
    if (pin) pin.value = '';
    hideError($('#myinfo-error'));
  }

  /* =========================================================
     탭 3: 선생님(관리자)
     ========================================================= */
  function renderTeacherArea() {
    $('#teacher-login-card').hidden = adminLoggedIn;
    $('#teacher-app').hidden = !adminLoggedIn;
    if (!adminLoggedIn) return;

    $$('.seg-btn').forEach(function (b) {
      var on = b.dataset.adminView === adminView;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $('#admin-view-faces').hidden = adminView !== 'faces';
    $('#admin-view-settings').hidden = adminView !== 'settings';

    if (adminView === 'faces') {
      renderAdminFilter();
      renderStudentGrid();
    } else {
      renderClassManageList();
      hideError($('#add-class-error'));
      hideError($('#change-pin-error'));
    }
  }

  function onTeacherLogin(e) {
    e.preventDefault();
    var errEl = $('#teacher-login-error');
    var pin = $('#teacher-pin').value.trim();
    if (!pin) return showError(errEl, '관리자 비밀번호를 입력해 주세요.');
    if (pin !== db.adminPin) return showError(errEl, '비밀번호가 맞지 않아요. 다시 입력해 주세요.');

    hideError(errEl);
    $('#teacher-pin').value = '';
    adminLoggedIn = true;
    adminView = 'faces';
    adminFilter = 'all';
    revealedIds = {};
    setMemorizeMode(false);
    renderTeacherArea();
  }

  function teacherLogout() {
    adminLoggedIn = false;
    revealedIds = {};
    setMemorizeMode(false);
    closeModal('#detail-modal');
    closeModal('#edit-modal');
    renderTeacherArea();
  }

  function renderAdminFilter() {
    var box = $('#admin-class-filter');
    if (!box) return;
    box.textContent = '';

    if (adminFilter !== 'all' && !findClass(adminFilter)) adminFilter = 'all';

    var all = document.createElement('button');
    all.type = 'button';
    all.className = 'chip' + (adminFilter === 'all' ? ' is-active' : '');
    all.setAttribute('aria-pressed', adminFilter === 'all' ? 'true' : 'false');
    all.dataset.classId = 'all';
    all.textContent = '전체';
    var allCount = document.createElement('span');
    allCount.className = 'chip-count';
    allCount.textContent = String(db.students.length);
    all.appendChild(allCount);
    all.addEventListener('click', function () { pickAdminFilter('all'); });
    box.appendChild(all);

    sortedClasses().forEach(function (c) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip' + (adminFilter === c.id ? ' is-active' : '');
      btn.setAttribute('aria-pressed', adminFilter === c.id ? 'true' : 'false');
      btn.dataset.classId = c.id;
      btn.textContent = classLabel(c);
      var cnt = document.createElement('span');
      cnt.className = 'chip-count';
      cnt.textContent = String(studentsInClass(c.id).length);
      btn.appendChild(cnt);
      btn.addEventListener('click', function () { pickAdminFilter(c.id); });
      box.appendChild(btn);
    });
  }

  function pickAdminFilter(id) {
    adminFilter = id;
    revealedIds = {};
    renderAdminFilter();
    renderStudentGrid();
  }

  function getFilteredStudents() {
    var list = adminFilter === 'all'
      ? db.students.slice()
      : db.students.filter(function (s) { return s.classId === adminFilter; });

    var order = {};
    sortedClasses().forEach(function (c, i) { order[c.id] = i; });

    list.sort(function (a, b) {
      var ca = order.hasOwnProperty(a.classId) ? order[a.classId] : 999;
      var cb = order.hasOwnProperty(b.classId) ? order[b.classId] : 999;
      return ca - cb || a.name.localeCompare(b.name, 'ko');
    });
    return list;
  }

  function renderStudentGrid() {
    var grid = $('#student-grid');
    var empty = $('#student-empty');
    var countEl = $('#student-count');
    if (!grid) return;

    var list = getFilteredStudents();
    var filterLabel = adminFilter === 'all' ? '전체' : classLabelById(adminFilter);
    countEl.textContent = filterLabel + ' · 학생 ' + list.length + '명';

    grid.textContent = '';
    if (!list.length) {
      empty.hidden = false;
      $('.empty-text', empty).textContent = adminFilter === 'all'
        ? '아직 등록된 학생이 없어요. 학생들이 ‘내 정보 등록’ 탭에서 등록하면 여기에 사진과 이름이 나타나요.'
        : filterLabel + '에 등록된 학생이 없어요.';
      return;
    }
    empty.hidden = true;

    list.forEach(function (stu) {
      var revealed = memorizeMode && !!revealedIds[stu.id];
      var card = document.createElement('button');
      card.type = 'button';
      card.className = 'student-card' + (memorizeMode ? ' is-memorize' : '') + (revealed ? ' is-revealed' : '');
      card.dataset.id = stu.id;
      card.setAttribute('aria-label', memorizeMode
        ? (revealed ? ('이름: ' + stu.name) : '이름 가려짐 — 눌러서 이름 보기')
        : (stu.name + ' 상세 보기'));

      var photo = document.createElement('div');
      photo.className = 'student-photo';
      if (stu.photo) {
        var img = document.createElement('img');
        img.src = stu.photo;
        img.alt = (memorizeMode && !revealed) ? '학생 사진' : (stu.name + ' 사진');
        img.loading = 'lazy';
        photo.appendChild(img);
      } else {
        var ph = document.createElement('span');
        ph.className = 'student-photo-placeholder';
        ph.textContent = '🙂';
        ph.setAttribute('aria-hidden', 'true');
        photo.appendChild(ph);
      }
      if (revealed) {
        var tada = document.createElement('span');
        tada.className = 'ta-da';
        tada.textContent = '짜잔!';
        tada.setAttribute('aria-hidden', 'true');
        photo.appendChild(tada);
      }
      card.appendChild(photo);

      var nameEl = document.createElement('div');
      nameEl.className = 'student-name' + (memorizeMode && !revealed ? ' is-hidden' : '');
      nameEl.textContent = (memorizeMode && !revealed) ? '???' : stu.name;
      card.appendChild(nameEl);

      if (adminFilter === 'all') {
        var tag = document.createElement('div');
        tag.className = 'student-class-tag';
        tag.textContent = classLabelById(stu.classId);
        card.appendChild(tag);
      }

      card.addEventListener('click', function () { onStudentCardClick(stu.id); });
      grid.appendChild(card);
    });
  }

  function onStudentCardClick(id) {
    var stu = findStudent(id);
    if (!stu) return;
    if (memorizeMode) {
      if (revealedIds[id]) delete revealedIds[id];
      else revealedIds[id] = true;
      renderStudentGrid();
    } else {
      openDetail(id);
    }
  }

  function setMemorizeMode(on) {
    memorizeMode = !!on;
    revealedIds = {};
    var toggle = $('#memorize-toggle');
    if (toggle) {
      toggle.setAttribute('aria-checked', on ? 'true' : 'false');
      toggle.classList.toggle('is-on', !!on);
    }
    var desc = $('#memorize-desc');
    if (desc) {
      desc.textContent = on
        ? '이름이 가려졌어요! 사진을 누르면 이름이 짜잔 하고 나타나요.'
        : '켜면 이름이 가려져요. 사진을 누르면 이름이 짜잔!';
    }
    if (adminLoggedIn && adminView === 'faces') renderStudentGrid();
  }

  /* ---------- 학생 상세 ---------- */
  function openDetail(id) {
    var stu = findStudent(id);
    if (!stu) return;
    detailStudentId = id;
    $('#detail-class').textContent = classLabelById(stu.classId);
    $('#detail-name').textContent = stu.name;
    $('#detail-phone').textContent = stu.phone || '입력하지 않았어요';
    $('#detail-address').textContent = stu.address || '입력하지 않았어요';
    renderPhotoBox($('#detail-photo-box'), stu.photo, stu.name + ' 사진', '🙂');
    openModal('#detail-modal');
  }

  function askDeleteStudent(id) {
    var stu = findStudent(id);
    if (!stu) return;
    openConfirm({
      title: '학생 정보 삭제',
      message: '‘' + stu.name + '’ 학생의 정보를 정말 삭제할까요?\n사진과 연락처가 함께 지워지고 되돌릴 수 없어요.',
      okLabel: '삭제하기',
      onOk: function () {
        db.students = db.students.filter(function (s) { return s.id !== id; });
        if (!persist()) {
          toast('삭제를 저장하지 못했어요. 다시 시도해 주세요.');
          return;
        }
        closeModal('#detail-modal');
        delete revealedIds[id];
        if (myStudentId === id) closeMyInfo();
        renderAdminFilter();
        renderStudentGrid();
        renderClassManageList();
        toast('학생 정보를 삭제했어요.');
      }
    });
  }

  function openAdminEdit(id) {
    var stu = findStudent(id);
    if (!stu) return;
    editStudentId = id;
    editPhoto = stu.photo || '';
    editPhotoChanged = false;

    renderPhotoBox($('#edit-photo-preview'), editPhoto, stu.name + ' 사진', '🙂');
    $('#edit-photo-remove').hidden = !editPhoto;
    $('#edit-name').value = stu.name;
    populateEditClassSelect();
    $('#edit-class').value = stu.classId;
    $('#edit-phone').value = stu.phone;
    $('#edit-address').value = stu.address;
    $('#edit-pin').value = '';
    hideError($('#edit-error'));

    closeModal('#detail-modal');
    openModal('#edit-modal');
  }

  function onEditSubmit(e) {
    e.preventDefault();
    var stu = findStudent(editStudentId);
    if (!stu) { closeModal('#edit-modal'); return; }
    var errEl = $('#edit-error');
    var name = $('#edit-name').value.trim().replace(/\s+/g, ' ');
    var classId = $('#edit-class').value;
    var phone = $('#edit-phone').value.trim();
    var address = $('#edit-address').value.trim();
    var pin = $('#edit-pin').value.trim();

    if (!name) return showError(errEl, '이름을 입력해 주세요.');
    if (!findClass(classId)) return showError(errEl, '반을 선택해 주세요.');
    var dup = db.students.some(function (s) {
      return s.id !== stu.id && s.classId === classId && s.name === name;
    });
    if (dup) return showError(errEl, '그 반에 같은 이름이 이미 있어요.');
    if (pin && !/^\d{4}$/.test(pin)) return showError(errEl, '새 비밀번호는 숫자 4자리로 입력해 주세요.');

    var backup = { name: stu.name, classId: stu.classId, phone: stu.phone, address: stu.address, pin: stu.pin, photo: stu.photo, updatedAt: stu.updatedAt };
    stu.name = name;
    stu.classId = classId;
    stu.phone = phone;
    stu.address = address;
    if (pin) stu.pin = pin;
    if (editPhotoChanged) stu.photo = editPhoto;
    stu.updatedAt = Date.now();

    if (!persist()) {
      Object.assign(stu, backup);
      return showError(errEl, '저장 공간이 부족해 저장하지 못했어요. 사진을 줄여서 다시 시도해 주세요.');
    }

    closeModal('#edit-modal');
    renderAdminFilter();
    renderStudentGrid();
    renderClassManageList();
    if (myStudentId === stu.id) renderMyInfoView();
    toast('수정 완료! 학생 정보가 바뀌었어요 ✨');
  }

  /* ---------- 반 설정 관리 ---------- */
  function onAddClassSubmit(e) {
    e.preventDefault();
    var errEl = $('#add-class-error');
    var grade = parseInt($('#add-grade').value, 10);
    var classNoRaw = $('#add-class-no').value.trim();
    var classNo = parseInt(classNoRaw, 10);

    if (!Number.isInteger(grade) || grade < 1 || grade > 6) return showError(errEl, '학년을 선택해 주세요.');
    if (!/^\d+$/.test(classNoRaw) || classNo < 1 || classNo > 30) return showError(errEl, '반 번호는 1~30 사이 숫자로 입력해 주세요.');

    var id = grade + '-' + classNo;
    if (findClass(id)) return showError(errEl, grade + '학년 ' + classNo + '반은 이미 있어요.');

    db.classes.push({ id: id, grade: grade, classNo: classNo });
    if (!persist()) {
      db.classes.pop();
      return showError(errEl, '저장하지 못했어요. 다시 시도해 주세요.');
    }

    hideError(errEl);
    $('#add-class-no').value = '';
    refreshClassUIs();
    toast(grade + '학년 ' + classNo + '반을 추가했어요! 🎉');
  }

  function renderClassManageList() {
    var ul = $('#class-manage-list');
    if (!ul) return;
    ul.textContent = '';
    var classes = sortedClasses();
    if (!classes.length) {
      var emptyLi = document.createElement('li');
      emptyLi.className = 'class-empty';
      emptyLi.textContent = '등록된 반이 없어요. 위에서 반을 추가해 주세요.';
      ul.appendChild(emptyLi);
      return;
    }
    classes.forEach(function (c) {
      var count = studentsInClass(c.id).length;
      var li = document.createElement('li');
      li.className = 'class-item';
      li.dataset.classId = c.id;

      var info = document.createElement('div');
      info.className = 'class-info';
      var name = document.createElement('div');
      name.className = 'class-item-name';
      name.textContent = classLabel(c);
      var sub = document.createElement('div');
      sub.className = 'class-item-sub';
      sub.textContent = count ? ('학생 ' + count + '명') : '학생 없음';
      info.appendChild(name);
      info.appendChild(sub);

      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn btn-small btn-danger-soft';
      del.textContent = '삭제';
      del.setAttribute('aria-label', classLabel(c) + ' 반 삭제');
      del.addEventListener('click', function () { askDeleteClass(c.id); });

      li.appendChild(info);
      li.appendChild(del);
      ul.appendChild(li);
    });
  }

  function askDeleteClass(id) {
    var c = findClass(id);
    if (!c) return;
    var count = studentsInClass(id).length;
    if (count > 0) {
      toast('학생 ' + count + '명이 등록된 반은 삭제할 수 없어요.\n학생을 다른 반으로 옮기거나 삭제한 뒤 다시 시도해 주세요.');
      return;
    }
    openConfirm({
      title: '반 삭제',
      message: '‘' + classLabel(c) + '’ 반을 삭제할까요?',
      okLabel: '삭제하기',
      onOk: function () {
        db.classes = db.classes.filter(function (x) { return x.id !== id; });
        if (!persist()) { toast('삭제를 저장하지 못했어요. 다시 시도해 주세요.'); return; }
        if (adminFilter === id) adminFilter = 'all';
        refreshClassUIs();
        toast(classLabel(c) + ' 반을 삭제했어요.');
      }
    });
  }

  function onChangePinSubmit(e) {
    e.preventDefault();
    var errEl = $('#change-pin-error');
    var cur = $('#change-pin-current').value.trim();
    var next = $('#change-pin-new').value.trim();
    var next2 = $('#change-pin-confirm').value.trim();

    if (cur !== db.adminPin) return showError(errEl, '현재 비밀번호가 맞지 않아요.');
    if (!/^\d{4,8}$/.test(next)) return showError(errEl, '새 비밀번호는 숫자 4~8자리로 정해 주세요.');
    if (next !== next2) return showError(errEl, '새 비밀번호가 두 번 다르게 입력됐어요.');

    var before = db.adminPin;
    db.adminPin = next;
    if (!persist()) {
      db.adminPin = before;
      return showError(errEl, '저장하지 못했어요. 다시 시도해 주세요.');
    }

    hideError(errEl);
    $('#change-pin-form').reset();
    toast('관리자 비밀번호를 바꿨어요. 🔐');
  }

  /* ---------- 전체 갱신 ---------- */
  function refreshClassUIs() {
    if (registerClassId && !findClass(registerClassId)) registerClassId = null;
    if (myClassId && !findClass(myClassId)) myClassId = null;
    if (myEditClassId && !findClass(myEditClassId)) myEditClassId = null;
    if (adminFilter !== 'all' && !findClass(adminFilter)) adminFilter = 'all';

    paintRegisterClasses();
    paintMyinfoClasses();
    paintMyEditClasses();
    populateEditClassSelect();

    if (adminLoggedIn) {
      renderAdminFilter();
      renderStudentGrid();
      renderClassManageList();
    }
  }

  /* ---------- 이벤트 연결 ---------- */
  function bindEvents() {
    // 하단 탭
    $$('.nav-btn').forEach(function (btn) {
      btn.addEventListener('click', function () { switchTab(btn.dataset.tab); });
    });

    // 숫자 전용 입력 (비밀번호)
    $$('input[inputmode="numeric"]').forEach(function (inp) {
      inp.addEventListener('input', function () {
        var max = parseInt(inp.getAttribute('maxlength'), 10) || 8;
        inp.value = inp.value.replace(/\D/g, '').slice(0, max);
      });
    });

    // 탭1 등록
    $('#register-form').addEventListener('submit', onRegisterSubmit);
    bindPhotoPicker({
      input: '#register-photo-input',
      button: '#register-photo-btn',
      preview: '#register-photo-preview',
      removeBtn: '#register-photo-remove',
      alt: '내 사진',
      placeholder: '📷',
      setPhoto: function (v) { registerPhoto = v; }
    });

    // 탭2 내 정보
    $('#myinfo-form').addEventListener('submit', onMyinfoSubmit);
    $('#myinfo-edit-btn').addEventListener('click', openMyEdit);
    $('#myinfo-logout-btn').addEventListener('click', closeMyInfo);
    $('#myedit-form').addEventListener('submit', onMyEditSubmit);
    $('#myedit-cancel-btn').addEventListener('click', function () {
      $('#myinfo-edit-card').hidden = true;
      $('#myinfo-view-card').hidden = false;
      renderMyInfoView();
    });
    bindPhotoPicker({
      input: '#myedit-photo-input',
      button: '#myedit-photo-btn',
      preview: '#myedit-photo-preview',
      removeBtn: '#myedit-photo-remove',
      alt: '내 사진',
      placeholder: '🙂',
      setPhoto: function (v) { myEditPhoto = v; myEditPhotoChanged = true; }
    });

    // 탭3 선생님
    $('#teacher-login-form').addEventListener('submit', onTeacherLogin);
    $('#teacher-logout-btn').addEventListener('click', teacherLogout);
    $$('.seg-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        adminView = btn.dataset.adminView;
        renderTeacherArea();
      });
    });
    $('#memorize-toggle').addEventListener('click', function () {
      setMemorizeMode(!memorizeMode);
    });
    $('#detail-edit-btn').addEventListener('click', function () {
      if (detailStudentId) openAdminEdit(detailStudentId);
    });
    $('#detail-delete-btn').addEventListener('click', function () {
      if (detailStudentId) askDeleteStudent(detailStudentId);
    });
    $('#edit-form').addEventListener('submit', onEditSubmit);
    bindPhotoPicker({
      input: '#edit-photo-input',
      button: '#edit-photo-btn',
      preview: '#edit-photo-preview',
      removeBtn: '#edit-photo-remove',
      alt: '학생 사진',
      placeholder: '🙂',
      setPhoto: function (v) { editPhoto = v; editPhotoChanged = true; }
    });

    // 반 설정
    $('#add-class-form').addEventListener('submit', onAddClassSubmit);
    $('#change-pin-form').addEventListener('submit', onChangePinSubmit);

    // 모달 닫기 버튼
    $$('[data-close]').forEach(function (btn) {
      btn.addEventListener('click', function () { closeModal(btn.dataset.close); });
    });

    // 배경 클릭으로 닫기
    $$('.modal-backdrop').forEach(function (backdrop) {
      backdrop.addEventListener('click', function (e) {
        if (e.target !== backdrop) return;
        if (backdrop.id === 'confirm-modal') {
          confirmCallback = null;
          closeModal('#confirm-modal');
        } else {
          closeModal('#' + backdrop.id);
        }
      });
    });

    // 확인 대화상자
    $('#confirm-cancel').addEventListener('click', function () {
      confirmCallback = null;
      closeModal('#confirm-modal');
    });
    $('#confirm-ok').addEventListener('click', function () {
      var cb = confirmCallback;
      confirmCallback = null;
      closeModal('#confirm-modal');
      if (cb) cb();
    });

    // ESC 키로 닫기
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (!$('#confirm-modal').hidden) {
        confirmCallback = null;
        closeModal('#confirm-modal');
      } else if (!$('#edit-modal').hidden) {
        closeModal('#edit-modal');
      } else if (!$('#detail-modal').hidden) {
        closeModal('#detail-modal');
      }
    });

    // 다른 탭에서 데이터가 바뀌면 새로 읽기
    window.addEventListener('storage', function (e) {
      if (e.key !== STORAGE_KEY) return;
      db = loadDb();
      refreshClassUIs();
      if (myStudentId) renderMyInfoView();
    });
  }

  /* ---------- 시작 ---------- */
  function init() {
    renderPhotoBox($('#register-photo-preview'), '', '내 사진', '📷');
    bindEvents();
    refreshClassUIs();
    renderTeacherArea();

    // 서비스 워커 (홈 화면에 추가/PWA 설치 지원)
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js').catch(function () { /* ignore */ });
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
