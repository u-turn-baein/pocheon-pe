/* =========================================================
   포천 씽씽체육 — app.js
   시안 체험 모드: 브라우저 localStorage에 저장
   ========================================================= */
(function () {
  'use strict';

  var STORAGE_KEY = 'pocheon-pe-v1';
  var MAX_PHOTO_DIM = 400;
  var PHOTO_QUALITY = 0.82;
  var MAX_PERIODS = 10;
  var DAYS = [
    { key: 'mon', label: '월요일', short: '월' },
    { key: 'tue', label: '화요일', short: '화' },
    { key: 'wed', label: '수요일', short: '수' },
    { key: 'thu', label: '목요일', short: '목' },
    { key: 'fri', label: '금요일', short: '금' }
  ];

  /* ---------- 작은 도우미 ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function makeId() {
    return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function classLabel(c) { return c.grade + '학년 ' + c.classNo + '반'; }

  /* ---------- 데이터 ---------- */
  function emptyTimetable(periodCount) {
    var tt = {};
    DAYS.forEach(function (d) {
      var arr = [];
      for (var p = 0; p < periodCount; p++) arr.push('');
      tt[d.key] = arr;
    });
    return tt;
  }

  function defaultDb() {
    var classes = [];
    for (var n = 1; n <= 6; n++) classes.push({ id: '5-' + n, grade: 5, classNo: n });
    return {
      classes: classes, students: [], adminPin: '1234',
      periodCount: 6, timetable: emptyTimetable(6), supplies: emptyTimetable(6)
    };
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

      var periodCount = (Number.isInteger(parsed.periodCount) && parsed.periodCount >= 1 && parsed.periodCount <= MAX_PERIODS)
        ? parsed.periodCount : 6;
      var timetable = emptyTimetable(periodCount);
      var supplies = emptyTimetable(periodCount);
      var classIds = {};
      classes.forEach(function (c) { classIds[c.id] = true; });
      if (parsed.timetable && typeof parsed.timetable === 'object') {
        DAYS.forEach(function (d) {
          var arr = parsed.timetable[d.key];
          if (!Array.isArray(arr)) return;
          for (var p = 0; p < periodCount; p++) {
            var v = arr[p];
            timetable[d.key][p] = (typeof v === 'string' && classIds[v]) ? v : '';
          }
        });
      }
      if (parsed.supplies && typeof parsed.supplies === 'object') {
        DAYS.forEach(function (d) {
          var arr = parsed.supplies[d.key];
          if (!Array.isArray(arr)) return;
          for (var p = 0; p < periodCount; p++) {
            var sv = arr[p];
            supplies[d.key][p] = (timetable[d.key][p] && typeof sv === 'string') ? sv.trim().slice(0, 80) : '';
          }
        });
      }

      return {
        classes: classes, students: students, adminPin: adminPin,
        periodCount: periodCount, timetable: timetable, supplies: supplies
      };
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

  var ttClassId = null;
  var ttPicker = null;

  var EVENING_KEY = 'pocheon-pe-evening-v1';
  var TT_CLASS_KEY = 'pocheon-pe-tt-class';
  var eveningIsPreview = false;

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
      p.textContent = '등록된 반이 없어요. 박대인 선생님 화면의 ‘반 설정 관리’에서 반을 추가해 주세요.';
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
    if (activeTab === 'myinfo' && tab !== 'myinfo') {
      var viewed = findStudent(myStudentId);
      if (viewed && findClass(viewed.classId)) { ttClassId = viewed.classId; persistTtClass(); }
      closeMyInfo();
    }
    activeTab = tab;

    $$('.nav-btn').forEach(function (b) {
      var on = b.dataset.tab === tab;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });

    var panels = { register: '#panel-register', myinfo: '#panel-myinfo', timetable: '#panel-timetable', teacher: '#panel-teacher' };
    Object.keys(panels).forEach(function (k) {
      var el = $(panels[k]);
      if (el) el.hidden = k !== tab;
    });

    var headerTeacher = $('#header-teacher-btn');
    if (headerTeacher) headerTeacher.classList.toggle('is-active', tab === 'teacher');

    if (tab === 'teacher') renderTeacherArea();
    if (tab === 'timetable') renderStudentTimetable();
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
    ttClassId = stu.classId;
    persistTtClass();
    $('#myinfo-login-card').hidden = true;
    $('#myinfo-edit-card').hidden = true;
    $('#myinfo-view-card').hidden = false;
    renderMyInfoView();
    window.scrollTo(0, 0);
    maybeAutoEveningStudent(stu.classId);
  }

  function renderMyInfoView() {
    var stu = findStudent(myStudentId);
    if (!stu) { closeMyInfo(); return; }
    $('#myinfo-class-badge').textContent = classLabelById(stu.classId);
    $('#myinfo-view-name').textContent = stu.name;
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
    ttClassId = stu.classId;
    persistTtClass();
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
     탭 3: 박대인 선생님(관리자)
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
    $('#admin-view-timetable').hidden = adminView !== 'timetable';
    $('#admin-view-settings').hidden = adminView !== 'settings';
    renderTodayCards();

    if (adminView === 'faces') {
      renderAdminFilter();
      renderStudentGrid();
    } else if (adminView === 'timetable') {
      renderAdminTimetable();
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
    maybeAutoEveningAdmin();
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
        DAYS.forEach(function (d) {
          var arr = db.timetable[d.key] || [];
          for (var p = 0; p < arr.length; p++) if (arr[p] === id) arr[p] = '';
        });
        if (!persist()) { toast('삭제를 저장하지 못했어요. 다시 시도해 주세요.'); return; }
        if (adminFilter === id) adminFilter = 'all';
        if (ttClassId === id) { ttClassId = null; persistTtClass(); }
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

  /* =========================================================
     체육 시간표
     ========================================================= */
  function dayLabelByJsDay(jsDay) {
    var names = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
    return names[jsDay] || '';
  }

  function todayInfo() {
    var jsDay = new Date().getDay();
    if (jsDay >= 1 && jsDay <= 5) return { isSchoolDay: true, day: DAYS[jsDay - 1], jsDay: jsDay };
    return { isSchoolDay: false, day: null, jsDay: jsDay };
  }

  function shortClassLabel(c) {
    return c.grade === 5 ? (c.classNo + '반') : (c.grade + '-' + c.classNo);
  }

  function slotSupply(dayKey, p) {
    var arr = db.supplies[dayKey] || [];
    return String(arr[p] || '').trim();
  }

  function splitSupplyItems(str) {
    return String(str || '')
      .split(/[,\uFF0C\u318D\u00B7/]+/)
      .map(function (s) { return s.trim(); })
      .filter(Boolean);
  }

  function dayEntries(dayKey) {
    var arr = db.timetable[dayKey] || [];
    var out = [];
    for (var p = 0; p < db.periodCount; p++) {
      var cid = arr[p] || '';
      var cls = cid ? findClass(cid) : null;
      if (cls) out.push({ period: p + 1, classId: cid, cls: cls, supply: slotSupply(dayKey, p) });
    }
    return out;
  }

  function todayEntries() {
    var t = todayInfo();
    if (!t.isSchoolDay) return [];
    return dayEntries(t.day.key);
  }

  function todaysPeriodsForClass(classId) {
    var t = todayInfo();
    if (!t.isSchoolDay) return [];
    var arr = db.timetable[t.day.key] || [];
    var out = [];
    for (var p = 0; p < db.periodCount; p++) if (arr[p] === classId) out.push(p + 1);
    return out;
  }

  function nextPeForClass(classId) {
    var t = todayInfo();
    for (var off = (t.isSchoolDay ? 0 : 1); off <= 8; off++) {
      var jsDay = (t.jsDay + off) % 7;
      if (jsDay < 1 || jsDay > 5) continue;
      var d = DAYS[jsDay - 1];
      var arr = db.timetable[d.key] || [];
      for (var p = 0; p < db.periodCount; p++) {
        if (arr[p] === classId) {
          var isToday = t.isSchoolDay && off === 0;
          return { label: (isToday ? '오늘 ' : '') + d.label + ' ' + (p + 1) + '교시', isToday: isToday };
        }
      }
    }
    return null;
  }

  function renderTodayCards() {
    renderAdminToday();
    renderStudentToday();
  }

  function renderAdminToday() {
    var aLabel = $('#admin-today-label');
    if (!aLabel) return;
    var t = todayInfo();
    var entries = todayEntries();
    var big = $('#admin-today-big');
    var list = $('#admin-today-list');
    list.textContent = '';

    if (!t.isSchoolDay) {
      aLabel.textContent = '오늘의 체육 · ' + dayLabelByJsDay(t.jsDay);
      big.textContent = '오늘은 ' + dayLabelByJsDay(t.jsDay) + '이에요';
      var note = document.createElement('span');
      note.textContent = '주말에는 체육 수업이 없어요.';
      list.appendChild(note);
      return;
    }

    aLabel.textContent = '오늘의 체육 · ' + t.day.label;
    if (!entries.length) {
      big.textContent = '오늘은 체육 수업이 없어요';
      var hint = document.createElement('span');
      hint.textContent = '‘체육 시간표’에서 오늘 시간표를 채워 보세요.';
      list.appendChild(hint);
      return;
    }

    big.textContent = '오늘 ' + entries.map(function (e) { return e.period + '교시'; }).join(', ') + '에 체육이 있어요';
    entries.forEach(function (e) {
      var chip = document.createElement('span');
      chip.className = 'today-chip';
      var main = document.createElement('span');
      main.textContent = e.period + '교시 · ' + classLabel(e.cls);
      chip.appendChild(main);
      if (e.supply) {
        var sup = document.createElement('span');
        sup.className = 'today-chip-supply';
        sup.textContent = '🎒 ' + e.supply;
        chip.appendChild(sup);
      }
      list.appendChild(chip);
    });
  }

  function renderStudentToday() {
    var card = $('#student-today-card');
    if (!card) return;
    var cls = ttClassId ? findClass(ttClassId) : null;
    if (!cls) { card.hidden = true; return; }
    card.hidden = false;

    var t = todayInfo();
    var periods = todaysPeriodsForClass(cls.id);
    var big = $('#student-today-big');
    var sub = $('#student-today-sub');
    $('#student-today-label').textContent = classLabel(cls) + ' · 오늘 ' + dayLabelByJsDay(t.jsDay);

    if (!t.isSchoolDay) {
      big.textContent = '오늘은 ' + dayLabelByJsDay(t.jsDay) + ' — 체육 수업이 없어요';
    } else if (!periods.length) {
      big.textContent = '오늘은 체육 수업이 없어요';
    } else {
      big.textContent = '오늘 ' + periods.map(function (p) { return p + '교시'; }).join(', ') + '에 체육이 있어요! 🏃';
    }

    var next = nextPeForClass(cls.id);
    if (!next) {
      sub.textContent = '이번 주에는 체육 시간표가 없어요.';
    } else if (next.isToday && periods.length) {
      sub.textContent = '준비운동 잊지 말고 즐겁게 체육 시간을 보내요!';
    } else {
      sub.textContent = '다음 체육 시간은 ' + next.label + '이에요.';
    }

    // 오늘 체육 준비물 강조 카드
    var supplyBox = $('#student-supply-box');
    var supplyItems = $('#student-supply-items');
    if (supplyBox && supplyItems) {
      supplyItems.textContent = '';
      if (!t.isSchoolDay || !periods.length) {
        supplyBox.hidden = true;
      } else {
        supplyBox.hidden = false;
        var tokens = [];
        var dayArr = db.timetable[t.day.key] || [];
        for (var pi = 0; pi < db.periodCount; pi++) {
          if (dayArr[pi] !== cls.id) continue;
          splitSupplyItems(slotSupply(t.day.key, pi)).forEach(function (tok) {
            if (tokens.indexOf(tok) === -1) tokens.push(tok);
          });
        }
        if (tokens.length) {
          tokens.forEach(function (tok) {
            var tag = document.createElement('span');
            tag.className = 'supply-tag';
            tag.textContent = tok;
            supplyItems.appendChild(tag);
          });
        } else {
          var none = document.createElement('span');
          none.className = 'supply-empty';
          none.textContent = '따로 챙길 준비물은 없어요. 편한 옷차림으로 오세요!';
          supplyItems.appendChild(none);
        }
      }
    }
  }

  function renderStudentWeek() {
    var weekCard = $('#student-week-card');
    var hint = $('#timetable-hint');
    if (!weekCard) return;
    var cls = ttClassId ? findClass(ttClassId) : null;
    if (!cls) {
      weekCard.hidden = true;
      if (hint) hint.hidden = false;
      return;
    }
    if (hint) hint.hidden = true;
    weekCard.hidden = false;
    $('#student-week-title').textContent = classLabel(cls) + ' 주간 체육 시간표';

    var t = todayInfo();
    var table = $('#student-tt-table');
    table.textContent = '';

    var thead = document.createElement('thead');
    var headRow = document.createElement('tr');
    var corner = document.createElement('th');
    corner.className = 'tt-corner';
    corner.textContent = '요일';
    headRow.appendChild(corner);
    for (var p = 0; p < db.periodCount; p++) {
      var th = document.createElement('th');
      th.textContent = (p + 1) + '교시';
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    var summary = $('#student-tt-summary');
    summary.textContent = '';
    var anyPeriod = false;

    DAYS.forEach(function (d) {
      var arr = db.timetable[d.key] || [];
      var isToday = t.isSchoolDay && t.day.key === d.key;
      var tr = document.createElement('tr');
      if (isToday) tr.className = 'is-today';
      var dayTh = document.createElement('th');
      dayTh.className = 'tt-day';
      dayTh.textContent = d.short;
      if (isToday) {
        var mark = document.createElement('span');
        mark.className = 'today-mark';
        mark.textContent = '오늘';
        dayTh.appendChild(mark);
      }
      tr.appendChild(dayTh);

      var has = [];
      for (var p2 = 0; p2 < db.periodCount; p2++) {
        var on = arr[p2] === cls.id;
        if (on) has.push((p2 + 1) + '교시');
        var td = document.createElement('td');
        if (on) {
          td.className = 'tt-on';
          td.textContent = '🏃';
        }
        td.setAttribute('aria-label', d.label + ' ' + (p2 + 1) + '교시 ' + (on ? '체육' : '수업 없음'));
        tr.appendChild(td);
      }
      tbody.appendChild(tr);

      if (has.length) {
        anyPeriod = true;
        var sups = [];
        for (var p3 = 0; p3 < db.periodCount; p3++) {
          if (arr[p3] === cls.id) {
            var sstr = slotSupply(d.key, p3);
            if (sstr && sups.indexOf(sstr) === -1) sups.push(sstr);
          }
        }
        var li = document.createElement('li');
        li.textContent = (isToday ? '오늘 · ' : '') + d.label + ' ' + has.join(', ') + (sups.length ? '  🎒 ' + sups.join(' / ') : '');
        summary.appendChild(li);
      }
    });
    table.appendChild(tbody);

    if (!anyPeriod) {
      var emptyLi = document.createElement('li');
      emptyLi.className = 'tt-summary-empty';
      emptyLi.textContent = '이번 주에는 ' + classLabel(cls) + ' 체육 수업이 없어요.';
      summary.appendChild(emptyLi);
    }
  }

  function renderStudentTimetable() {
    paintTimetableClasses();
    renderTodayCards();
    renderStudentWeek();
  }

  function paintTimetableClasses() {
    if (ttClassId && !findClass(ttClassId)) ttClassId = null;
    renderClassChips($('#timetable-class-chips'), ttClassId, function (id) {
      ttClassId = id;
      persistTtClass();
      paintTimetableClasses();
      renderTodayCards();
      renderStudentWeek();
      maybeAutoEveningStudent(id);
    });
  }

  function renderAdminTimetable() {
    var table = $('#admin-tt-table');
    if (!table) return;
    table.textContent = '';

    var thead = document.createElement('thead');
    var hr = document.createElement('tr');
    var corner = document.createElement('th');
    corner.className = 'tt-corner';
    corner.textContent = '교시';
    hr.appendChild(corner);
    DAYS.forEach(function (d) {
      var th = document.createElement('th');
      th.textContent = d.short;
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    for (var p = 0; p < db.periodCount; p++) {
      (function (periodIdx) {
        var tr = document.createElement('tr');
        var pth = document.createElement('th');
        pth.className = 'tt-period';
        pth.textContent = (periodIdx + 1) + '교시';
        tr.appendChild(pth);
        DAYS.forEach(function (d) {
          var arr = db.timetable[d.key] || [];
          var classId = arr[periodIdx] || '';
          var c = classId ? findClass(classId) : null;
          var td = document.createElement('td');
          var btn = document.createElement('button');
          btn.type = 'button';
          var supply = slotSupply(d.key, periodIdx);
          btn.className = 'tt-cell-btn' + (c ? ' has-class' : '');
          btn.dataset.day = d.key;
          btn.dataset.period = String(periodIdx);
          var mainSpan = document.createElement('span');
          mainSpan.className = 'tt-cell-main';
          mainSpan.textContent = c ? shortClassLabel(c) : '–';
          btn.appendChild(mainSpan);
          if (c && supply) {
            var noteSpan = document.createElement('span');
            noteSpan.className = 'tt-cell-note';
            noteSpan.textContent = '🎒';
            btn.appendChild(noteSpan);
          }
          btn.setAttribute('aria-label', d.label + ' ' + (periodIdx + 1) + '교시 ' + (c ? classLabel(c) + (supply ? ' 준비물 ' + supply : '') : '수업 없음') + ' — 눌러서 바꾸기');
          btn.addEventListener('click', function () { openTtPicker(d.key, periodIdx); });
          td.appendChild(btn);
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      })(p);
    }
    table.appendChild(tbody);

    var addBtn = $('#tt-add-period');
    var rmBtn = $('#tt-remove-period');
    if (addBtn) addBtn.disabled = db.periodCount >= MAX_PERIODS;
    if (rmBtn) rmBtn.disabled = db.periodCount <= 1;
  }

  function openTtPicker(dayKey, periodIdx) {
    var day = null;
    DAYS.forEach(function (x) { if (x.key === dayKey) day = x; });
    var currentId = ((db.timetable[dayKey] || [])[periodIdx]) || '';
    ttPicker = { day: dayKey, period: periodIdx, classId: currentId };

    $('#tt-picker-title').textContent = (day ? day.label : '') + ' ' + (periodIdx + 1) + '교시 체육';
    $('#tt-supply-input').value = slotSupply(dayKey, periodIdx);

    var list = $('#tt-picker-list');
    list.textContent = '';

    var none = document.createElement('button');
    none.type = 'button';
    none.className = 'picker-item' + (currentId === '' ? ' is-selected' : '');
    none.setAttribute('aria-pressed', currentId === '' ? 'true' : 'false');
    none.textContent = '수업 없음';
    none.dataset.classId = '';
    none.addEventListener('click', function () { pickTtClass(''); });
    list.appendChild(none);

    sortedClasses().forEach(function (c) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'picker-item' + (currentId === c.id ? ' is-selected' : '');
      b.setAttribute('aria-pressed', currentId === c.id ? 'true' : 'false');
      b.textContent = classLabel(c);
      b.dataset.classId = c.id;
      b.addEventListener('click', function () { pickTtClass(c.id); });
      list.appendChild(b);
    });

    renderSupplyQuick();
    openModal('#tt-picker-modal');
  }

  function pickTtClass(classId) {
    if (!ttPicker) return;
    ttPicker.classId = classId;
    $$('#tt-picker-list .picker-item').forEach(function (b) {
      var on = (b.dataset.classId || '') === classId;
      b.classList.toggle('is-selected', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function renderSupplyQuick() {
    var box = $('#tt-supply-quick');
    if (!box) return;
    box.textContent = '';
    ['실내화', '줄넘기', '개인 물통', '운동화', '수건'].forEach(function (word) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = '+ ' + word;
      b.addEventListener('click', function () {
        var input = $('#tt-supply-input');
        var items = splitSupplyItems(input.value);
        if (items.indexOf(word) === -1) items.push(word);
        input.value = items.join(', ');
        input.focus();
      });
      box.appendChild(b);
    });
  }

  function saveTtPicker() {
    if (!ttPicker) return;
    var dayKey = ttPicker.day;
    var periodIdx = ttPicker.period;
    var classId = ttPicker.classId || '';
    var supply = classId ? $('#tt-supply-input').value.trim().slice(0, 80) : '';

    if (!db.timetable[dayKey]) db.timetable[dayKey] = [];
    if (!db.supplies[dayKey]) db.supplies[dayKey] = [];
    var beforeClass = db.timetable[dayKey][periodIdx] || '';
    var beforeSupply = db.supplies[dayKey][periodIdx] || '';
    db.timetable[dayKey][periodIdx] = classId;
    db.supplies[dayKey][periodIdx] = supply;

    if (!persist()) {
      db.timetable[dayKey][periodIdx] = beforeClass;
      db.supplies[dayKey][periodIdx] = beforeSupply;
      toast('저장하지 못했어요. 다시 시도해 주세요.');
      return;
    }

    closeModal('#tt-picker-modal');
    ttPicker = null;
    renderAdminTimetable();
    renderTodayCards();
    renderStudentWeek();
    var day = null;
    DAYS.forEach(function (x) { if (x.key === dayKey) day = x; });
    var c = classId ? findClass(classId) : null;
    toast((day ? day.label : '') + ' ' + (periodIdx + 1) + '교시: ' + (c ? classLabel(c) : '수업 없음') + (supply && c ? ' · 🎒 ' + supply : '') + ' 저장됨');
  }

  function addPeriod() {
    if (db.periodCount >= MAX_PERIODS) return;
    db.periodCount += 1;
    DAYS.forEach(function (d) {
      while (db.timetable[d.key].length < db.periodCount) db.timetable[d.key].push('');
      while (db.supplies[d.key].length < db.periodCount) db.supplies[d.key].push('');
    });
    if (!persist()) {
      db.periodCount -= 1;
      DAYS.forEach(function (d) { db.timetable[d.key].pop(); db.supplies[d.key].pop(); });
      toast('저장하지 못했어요. 다시 시도해 주세요.');
      return;
    }
    renderAdminTimetable();
    renderTodayCards();
    renderStudentWeek();
    toast(db.periodCount + '교시를 추가했어요.');
  }

  function removePeriod() {
    if (db.periodCount <= 1) return;
    var lastIdx = db.periodCount - 1;
    var hasAny = DAYS.some(function (d) { return !!(db.timetable[d.key] || [])[lastIdx]; });
    if (hasAny) {
      openConfirm({
        title: '교시 빼기',
        message: db.periodCount + '교시에 체육 수업이 있어요.\n교시를 빼면 그 수업도 지워져요.',
        okLabel: '빼기',
        onOk: doRemovePeriod
      });
    } else {
      doRemovePeriod();
    }
  }

  function doRemovePeriod() {
    if (db.periodCount <= 1) return;
    var lastIdx = db.periodCount - 1;
    var backupCells = DAYS.map(function (d) { return (db.timetable[d.key] || [])[lastIdx] || ''; });
    var backupSupplyCells = DAYS.map(function (d) { return (db.supplies[d.key] || [])[lastIdx] || ''; });
    db.periodCount -= 1;
    DAYS.forEach(function (d) {
      db.timetable[d.key].length = db.periodCount;
      db.supplies[d.key].length = db.periodCount;
    });
    if (!persist()) {
      db.periodCount += 1;
      DAYS.forEach(function (d, i) {
        db.timetable[d.key][lastIdx] = backupCells[i];
        db.supplies[d.key][lastIdx] = backupSupplyCells[i];
      });
      toast('저장하지 못했어요. 다시 시도해 주세요.');
      return;
    }
    renderAdminTimetable();
    renderTodayCards();
    renderStudentWeek();
    toast(db.periodCount + '교시까지로 줄였어요.');
  }

  /* =========================================================
     저녁 8시 내일 체육 안내 팝업
     ========================================================= */
  function dateStrLocal(d) {
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1);
    var day = String(d.getDate());
    return y + '-' + (m.length < 2 ? '0' + m : m) + '-' + (day.length < 2 ? '0' + day : day);
  }

  function isEveningNow() {
    return new Date().getHours() >= 20;
  }

  function eveningDismissedToday() {
    try { return localStorage.getItem(EVENING_KEY) === dateStrLocal(new Date()); } catch (e) { return false; }
  }

  function markEveningDismissed() {
    try { localStorage.setItem(EVENING_KEY, dateStrLocal(new Date())); } catch (e) { /* ignore */ }
  }

  function tomorrowInfo() {
    var d = new Date();
    d.setDate(d.getDate() + 1);
    var jsDay = d.getDay();
    if (jsDay >= 1 && jsDay <= 5) return { isSchoolDay: true, day: DAYS[jsDay - 1], jsDay: jsDay };
    return { isSchoolDay: false, day: null, jsDay: jsDay };
  }

  function periodsForClassOnDay(classId, dayKey) {
    var arr = db.timetable[dayKey] || [];
    var out = [];
    for (var p = 0; p < db.periodCount; p++) if (arr[p] === classId) out.push(p + 1);
    return out;
  }

  function suppliesForClassOnDay(classId, dayKey) {
    var arr = db.timetable[dayKey] || [];
    var tokens = [];
    for (var p = 0; p < db.periodCount; p++) {
      if (arr[p] !== classId) continue;
      splitSupplyItems(slotSupply(dayKey, p)).forEach(function (t) {
        if (tokens.indexOf(t) === -1) tokens.push(t);
      });
    }
    return tokens;
  }

  function persistTtClass() {
    try {
      if (ttClassId) localStorage.setItem(TT_CLASS_KEY, ttClassId);
      else localStorage.removeItem(TT_CLASS_KEY);
    } catch (e) { /* ignore */ }
  }

  function openEveningStudent(classId, preview) {
    var cls = classId ? findClass(classId) : null;
    if (!cls) return;
    var tm = tomorrowInfo();
    eveningIsPreview = !!preview;
    $('#evening-kicker').textContent = (preview ? '미리보기 · ' : '') + '내일 ' + dayLabelByJsDay(tm.jsDay) + ' 체육';
    var title = $('#evening-title');
    var body = $('#evening-body');
    body.textContent = '';

    if (!tm.isSchoolDay) {
      title.textContent = '내일은 주말이에요';
      var p = document.createElement('p');
      p.className = 'evening-line';
      p.textContent = '내일은 ' + dayLabelByJsDay(tm.jsDay) + '이에요. 체육 수업이 없으니 푹 쉬어요!';
      body.appendChild(p);
    } else {
      var periods = periodsForClassOnDay(cls.id, tm.day.key);
      if (!periods.length) {
        title.textContent = '내일은 체육 수업이 없어요';
        var p2 = document.createElement('p');
        p2.className = 'evening-line';
        p2.textContent = '내일(' + tm.day.label + ')은 ' + classLabel(cls) + ' 체육 시간이 없어요.';
        body.appendChild(p2);
      } else {
        title.textContent = '내일은 체육 시간이 있는 날이에요!';
        var head = document.createElement('p');
        head.className = 'evening-line evening-strong';
        head.textContent = classLabel(cls) + ' · 내일(' + tm.day.label + ') ' + periods.map(function (x) { return x + '교시'; }).join(', ');
        body.appendChild(head);

        var tokens = suppliesForClassOnDay(cls.id, tm.day.key);
        var supBox = document.createElement('div');
        supBox.className = 'evening-supply';
        var supTitle = document.createElement('div');
        supTitle.className = 'supply-title';
        supTitle.textContent = '🎒 준비물';
        supBox.appendChild(supTitle);
        var items = document.createElement('div');
        items.className = 'supply-items';
        if (tokens.length) {
          tokens.forEach(function (t) {
            var tag = document.createElement('span');
            tag.className = 'supply-tag';
            tag.textContent = t;
            items.appendChild(tag);
          });
        } else {
          var none = document.createElement('span');
          none.className = 'supply-empty';
          none.textContent = '따로 챙길 준비물은 없어요.';
          items.appendChild(none);
        }
        supBox.appendChild(items);
        body.appendChild(supBox);
      }
    }
    openModal('#evening-modal');
  }

  function openEveningAdmin(preview) {
    var tm = tomorrowInfo();
    eveningIsPreview = !!preview;
    $('#evening-kicker').textContent = (preview ? '미리보기 · ' : '') + '내일 ' + dayLabelByJsDay(tm.jsDay) + ' 체육';
    var title = $('#evening-title');
    var body = $('#evening-body');
    body.textContent = '';

    if (!tm.isSchoolDay) {
      title.textContent = '내일은 주말이에요';
      var p = document.createElement('p');
      p.className = 'evening-line';
      p.textContent = '내일은 ' + dayLabelByJsDay(tm.jsDay) + '이에요. 체육 수업이 없어요.';
      body.appendChild(p);
    } else {
      var entries = dayEntries(tm.day.key);
      if (!entries.length) {
        title.textContent = '내일은 체육 수업이 없어요';
        var p2 = document.createElement('p');
        p2.className = 'evening-line';
        p2.textContent = '내일(' + tm.day.label + ')에는 등록된 체육 수업이 없어요.';
        body.appendChild(p2);
      } else {
        title.textContent = '내일 체육 수업 일정';
        var head = document.createElement('p');
        head.className = 'evening-line evening-strong';
        head.textContent = '내일(' + tm.day.label + ') · 총 ' + entries.length + '개 수업';
        body.appendChild(head);
        entries.forEach(function (e) {
          var item = document.createElement('div');
          item.className = 'evening-item';
          var main = document.createElement('div');
          main.className = 'evening-item-main';
          main.textContent = e.period + '교시 · ' + classLabel(e.cls);
          item.appendChild(main);
          var sub = document.createElement('div');
          sub.className = 'evening-item-sub' + (e.supply ? '' : ' is-empty');
          sub.textContent = e.supply ? '🎒 ' + e.supply : '🎒 준비물 미입력';
          item.appendChild(sub);
          body.appendChild(item);
        });
      }
    }
    openModal('#evening-modal');
  }

  function closeEveningModal() {
    closeModal('#evening-modal');
    if (!eveningIsPreview) markEveningDismissed();
    eveningIsPreview = false;
  }

  function maybeAutoEveningStudent(classId) {
    if (!classId || !findClass(classId)) return false;
    if (!$('#evening-modal').hidden) return false;
    if (!isEveningNow() || eveningDismissedToday()) return false;
    var tm = tomorrowInfo();
    if (!tm.isSchoolDay) return false;
    if (!periodsForClassOnDay(classId, tm.day.key).length) return false;
    openEveningStudent(classId, false);
    return true;
  }

  function maybeAutoEveningAdmin() {
    if (!$('#evening-modal').hidden) return false;
    if (!isEveningNow() || eveningDismissedToday()) return false;
    var tm = tomorrowInfo();
    if (!tm.isSchoolDay) return false;
    if (!dayEntries(tm.day.key).length) return false;
    openEveningAdmin(false);
    return true;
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
    paintTimetableClasses();
    populateEditClassSelect();
    renderTodayCards();
    renderAdminTimetable();
    renderStudentWeek();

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

    // 헤더 오른쪽 위 선생님 사진 배지 → 박대인 선생님 탭
    var headerTeacherBtn = $('#header-teacher-btn');
    if (headerTeacherBtn) {
      headerTeacherBtn.addEventListener('click', function () { switchTab('teacher'); });
    }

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

    // 탭3 박대인 선생님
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

    // 체육 시간표 교시 추가/빼기
    $('#tt-add-period').addEventListener('click', addPeriod);
    $('#tt-remove-period').addEventListener('click', removePeriod);
    $('#tt-picker-save').addEventListener('click', saveTtPicker);
    $('#tt-supply-input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); saveTtPicker(); }
    });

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
        } else if (backdrop.id === 'evening-modal') {
          closeEveningModal();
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

    // 저녁 8시 내일 체육 팝업
    $('#evening-ok').addEventListener('click', closeEveningModal);
    $('#evening-mute').addEventListener('click', closeEveningModal);
    $('#evening-close').addEventListener('click', closeEveningModal);
    $('#student-evening-preview-btn').addEventListener('click', function () {
      if (!ttClassId || !findClass(ttClassId)) { toast('먼저 위에서 반을 선택해 주세요.'); return; }
      openEveningStudent(ttClassId, true);
    });
    $('#admin-evening-preview-btn').addEventListener('click', function () { openEveningAdmin(true); });

    // ESC 키로 닫기
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (!$('#evening-modal').hidden) {
        closeEveningModal();
      } else if (!$('#confirm-modal').hidden) {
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

    try {
      var savedClass = localStorage.getItem(TT_CLASS_KEY);
      if (savedClass && findClass(savedClass)) ttClassId = savedClass;
    } catch (e) { /* ignore */ }

    refreshClassUIs();
    renderTeacherArea();

    // 저녁 8시 이후: 저장된 반이 있고 내일 체육이 있으면 팝업
    if (ttClassId) maybeAutoEveningStudent(ttClassId);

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
