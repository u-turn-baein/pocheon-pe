/* =========================================================
   포천 씽씽체육 — app.js (v19: 전 화면 뒤로가기·폰 뒤로가기 버튼 연동 · 서브탭 민트 활성 · 총괄 '← 반 선택 (담임)')
   - Google Firebase Cloud Firestore(무료 Spark)에 저장해 기기끼리 실시간 동기화
   - 브라우저 localStorage는 빠른 화면·오프라인 캐시로 함께 사용
   ========================================================= */
(function () {
  'use strict';

  var STORAGE_KEY = 'pocheon-pe-v1';

  /* Firebase 웹 앱 설정 (pocheon-pe 프로젝트 · 무료 Spark 플랜) */
  var FIREBASE_CONFIG = {
    apiKey: 'AIzaSyBlpkRnzkk2-Qya_M0zHkvE1yRSmgNurUg',
    authDomain: 'pocheon-pe.firebaseapp.com',
    projectId: 'pocheon-pe',
    storageBucket: 'pocheon-pe.firebasestorage.app',
    messagingSenderId: '961368401371',
    appId: '1:961368401371:web:90562450c76663f121b3fe'
  };
  /* 관리자 기본 비밀번호 '1234'의 SHA-256 해시 — sha256('admin:1234') */
  var ADMIN_DEFAULT_PIN_HASH = 'f8e68e8d44bfb5314974a97f787d017ff6ac9d0046083f28665fcf96f0cef80c';
  var STUDENT_KEY = 'pocheon_pe_current_student';
  var HOMEROOM_REMEMBER_KEY = 'pocheon_pe_homeroom_remember';
  var MAX_PHOTO_DIM = 400;
  var PHOTO_QUALITY = 0.82;
  var MAX_PERIODS = 10;
  var BASE_YEARS = ['2026', '2027'];
  var MIN_YEAR = 2020;
  var MAX_YEAR = 2100;
  var SUGGEST_CATEGORIES = ['체육 종목', '준비물', '불편한 점', '기타'];
  var SUGGEST_MAX = 500;
  var UPDATE_CAPTION_MAX = 120;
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

  function currentCalendarYear() { return String(new Date().getFullYear()); }

  function defaultYearData() {
    var classes = [];
    for (var n = 1; n <= 6; n++) classes.push({ id: '5-' + n, grade: 5, classNo: n });
    return {
      classes: classes, students: [], suggestions: [], updates: [],
      periodCount: 6, timetable: emptyTimetable(6), supplies: emptyTimetable(6),
      homeroomPins: {}
    };
  }

  function ensureYearIn(years, year) {
    var y = String(year);
    if (!years[y]) years[y] = defaultYearData();
    return years[y];
  }

  function defaultDb() {
    var years = {};
    BASE_YEARS.concat([currentCalendarYear()]).forEach(function (y) { ensureYearIn(years, y); });
    return { adminPinHash: ADMIN_DEFAULT_PIN_HASH, adminPin: '', activeYear: currentCalendarYear(), defaultYearExplicit: false, years: years };
  }

  /* 연도 하나의 데이터를 정리한다.
     v5 이하에서 넘어온 최상위 데이터(연도 없음)는 2026학년도로 이전된다. */
  function normalizeYearData(parsed, year) {
    var src = (parsed && typeof parsed === 'object') ? parsed : {};

    var seen = {};
    var classes = Array.isArray(src.classes)
      ? src.classes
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
      : defaultYearData().classes;
    if (!classes.length) classes = defaultYearData().classes;

    var students = Array.isArray(src.students)
      ? src.students
          .filter(function (s) { return s && typeof s.name === 'string' && s.name; })
          .map(function (s) {
            return {
              id: String(s.id || makeId()),
              year: year,
              classId: String(s.classId || ''),
              name: String(s.name),
              photo: typeof s.photo === 'string' ? s.photo : '',
              phone: typeof s.phone === 'string' ? s.phone : '',
              address: typeof s.address === 'string' ? s.address : '',
              sns: typeof s.sns === 'string' ? s.sns.slice(0, 100) : '',
              pin: /^\d{4}$/.test(String(s.pin)) ? String(s.pin) : '',
              pinHash: typeof s.pinHash === 'string' ? s.pinHash.slice(0, 128) : '',
              pinSalt: typeof s.pinSalt === 'string' ? s.pinSalt.slice(0, 64) : '',
              createdAt: s.createdAt || Date.now(),
              updatedAt: s.updatedAt || Date.now()
            };
          })
      : [];

    var suggestions = Array.isArray(src.suggestions)
      ? src.suggestions
          .filter(function (g) { return g && typeof g.message === 'string' && g.message.trim(); })
          .map(function (g) {
            var cat = (typeof g.category === 'string' && SUGGEST_CATEGORIES.indexOf(g.category) !== -1) ? g.category : '';
            return {
              id: String(g.id || makeId()),
              year: year,
              studentId: String(g.studentId || ''),
              classId: typeof g.classId === 'string' ? g.classId : '',
              className: typeof g.className === 'string' ? g.className : '',
              name: typeof g.name === 'string' ? g.name.slice(0, 20) : '',
              category: cat,
              message: g.message.trim().slice(0, SUGGEST_MAX),
              createdAt: g.createdAt || Date.now(),
              read: !!g.read,
              reply: typeof g.reply === 'string' ? g.reply.slice(0, 1000) : '',
              replyBy: typeof g.replyBy === 'string' ? g.replyBy.slice(0, 60) : '',
              replyRole: (g.replyRole === 'homeroom' || g.replyRole === 'admin') ? g.replyRole : '',
              repliedAt: g.repliedAt || 0
            };
          })
      : [];

    var updates = Array.isArray(src.updates)
      ? src.updates
          .filter(function (u) { return u && (typeof u.photo === 'string' && u.photo); })
          .map(function (u) {
            return {
              id: String(u.id || makeId()),
              year: year,
              studentId: String(u.studentId || ''),
              classId: typeof u.classId === 'string' ? u.classId : '',
              className: typeof u.className === 'string' ? u.className : '',
              name: typeof u.name === 'string' ? u.name.slice(0, 20) : '',
              photo: u.photo,
              caption: typeof u.caption === 'string' ? u.caption.trim().slice(0, UPDATE_CAPTION_MAX) : '',
              createdAt: u.createdAt || Date.now(),
              reply: typeof u.reply === 'string' ? u.reply.slice(0, 1000) : '',
              replyBy: typeof u.replyBy === 'string' ? u.replyBy.slice(0, 60) : '',
              replyRole: (u.replyRole === 'homeroom' || u.replyRole === 'admin') ? u.replyRole : '',
              repliedAt: u.repliedAt || 0
            };
          })
      : [];

    var periodCount = (Number.isInteger(src.periodCount) && src.periodCount >= 1 && src.periodCount <= MAX_PERIODS)
      ? src.periodCount : 6;
    var timetable = emptyTimetable(periodCount);
    var supplies = emptyTimetable(periodCount);
    var classIds = {};
    classes.forEach(function (c) { classIds[c.id] = true; });
    if (src.timetable && typeof src.timetable === 'object') {
      DAYS.forEach(function (d) {
        var arr = src.timetable[d.key];
        if (!Array.isArray(arr)) return;
        for (var p = 0; p < periodCount; p++) {
          var v = arr[p];
          timetable[d.key][p] = (typeof v === 'string' && classIds[v]) ? v : '';
        }
      });
    }
    if (src.supplies && typeof src.supplies === 'object') {
      DAYS.forEach(function (d) {
        var arr = src.supplies[d.key];
        if (!Array.isArray(arr)) return;
        for (var p = 0; p < periodCount; p++) {
          var sv = arr[p];
          supplies[d.key][p] = (timetable[d.key][p] && typeof sv === 'string') ? sv.trim().slice(0, 80) : '';
        }
      });
    }

    // v15: 반별 담임 선생님 계정(선택) — { [classId]: { name, pinHash, updatedAt } }
    var homeroomPins = {};
    if (src.homeroomPins && typeof src.homeroomPins === 'object' && !Array.isArray(src.homeroomPins)) {
      Object.keys(src.homeroomPins).forEach(function (cid) {
        if (!classIds[cid]) return;
        var rec = src.homeroomPins[cid];
        if (!rec || typeof rec !== 'object') return;
        var ph = typeof rec.pinHash === 'string' ? rec.pinHash.slice(0, 128) : '';
        if (!ph) return;
        var nm = typeof rec.name === 'string' ? rec.name.replace(/\s*선생님\s*$/, '').trim().slice(0, 20) : '';
        homeroomPins[cid] = { name: nm, pinHash: ph, updatedAt: rec.updatedAt || 0 };
      });
    }

    return {
      classes: classes, students: students, suggestions: suggestions, updates: updates,
      periodCount: periodCount, timetable: timetable, supplies: supplies,
      homeroomPins: homeroomPins
    };
  }

  function loadDb() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultDb();
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return defaultDb();

      var adminPin = /^\d{4,8}$/.test(String(parsed.adminPin)) ? String(parsed.adminPin) : '';
      var adminPinHash = (typeof parsed.adminPinHash === 'string' && parsed.adminPinHash) ? parsed.adminPinHash : '';
      if (!adminPinHash && !adminPin) adminPinHash = ADMIN_DEFAULT_PIN_HASH;
      var years = {};

      if (parsed.years && typeof parsed.years === 'object' && !Array.isArray(parsed.years)) {
        Object.keys(parsed.years).forEach(function (y) {
          if (!/^\d{4}$/.test(String(y))) return;
          years[String(y)] = normalizeYearData(parsed.years[y], String(y));
        });
      } else {
        // v5 이하 데이터: 연도 정보가 없으므로 기존 기록 전부를 2026학년도로 이전
        years['2026'] = normalizeYearData(parsed, '2026');
      }

      BASE_YEARS.concat([currentCalendarYear()]).forEach(function (y) { ensureYearIn(years, y); });

      var activeYear = /^\d{4}$/.test(String(parsed.activeYear)) ? String(parsed.activeYear) : currentCalendarYear();
      ensureYearIn(years, activeYear);

      // v6 이하 데이터에는 ‘관리자가 기본 연도를 직접 지정했는지’가 없다.
      // 저장된 기본 연도가 지금 연도와 다르면 관리자가 직접 고른 것으로 본다.
      var defaultYearExplicit = (typeof parsed.defaultYearExplicit === 'boolean')
        ? parsed.defaultYearExplicit
        : (activeYear !== currentCalendarYear());

      return { adminPinHash: adminPinHash, adminPin: adminPin, activeYear: activeYear, defaultYearExplicit: defaultYearExplicit, years: years };
    } catch (e) {
      return defaultDb();
    }
  }

  var db = loadDb();

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    } catch (e) {
      return false;
    }
    schedulePush(250);
    return true;
  }

  /* 서버 스냅숏을 그대로 캐시에만 저장할 때 (다시 서버로 밀어 올리지 않는다) */
  function saveLocalCache() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(db)); } catch (e) { /* ignore */ }
  }

  /* ---------- PIN 해시 (SHA-256, 학생·관리자 비밀번호를 평문으로 저장하지 않는다) ---------- */
  function sha256Hex(text) {
    try {
      if (window.crypto && window.crypto.subtle && window.TextEncoder) {
        return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text))).then(function (buf) {
          var arr = new Uint8Array(buf), hex = '';
          for (var i = 0; i < arr.length; i++) hex += ('0' + arr[i].toString(16)).slice(-2);
          return hex;
        }).catch(function () { return ''; });
      }
    } catch (e) { /* ignore */ }
    return Promise.resolve('');
  }

  function newSalt() { return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }
  function hashPin(pin, salt) { return sha256Hex(String(salt || '') + ':' + String(pin)); }

  function verifyStudentPin(stu, pin) {
    if (!stu) return Promise.resolve(false);
    if (stu.pinHash && stu.pinSalt) {
      return hashPin(pin, stu.pinSalt).then(function (h) { return !!h && h === stu.pinHash; });
    }
    return Promise.resolve(!!stu.pin && stu.pin === String(pin));
  }

  function verifyAdminPin(pin) {
    var target = db.adminPinHash || '';
    if (!target && db.adminPin) return Promise.resolve(String(db.adminPin) === String(pin));
    if (!target) target = ADMIN_DEFAULT_PIN_HASH;
    return hashPin(pin, 'admin').then(function (h) { return !!h && h === target; });
  }

  /* 박대인 선생님 로그인 유지(이 기기에서만) — 비밀번호 평문이 아니라 해시 값만 저장한다.
     비밀번호가 바뀌면 해시가 달라져 자동으로 다시 로그인하게 된다. 다른 기기·학생 폰에는 영향 없음. */
  function adminRememberHash() {
    try { return localStorage.getItem(ADMIN_REMEMBER_KEY) || ''; } catch (e) { return ''; }
  }
  function saveAdminRemember(hash) {
    try {
      if (hash) localStorage.setItem(ADMIN_REMEMBER_KEY, String(hash));
      else localStorage.removeItem(ADMIN_REMEMBER_KEY);
    } catch (e) { /* ignore */ }
  }
  function adminRememberMatches() {
    var saved = adminRememberHash();
    return !!(saved && db.adminPinHash && saved === db.adminPinHash);
  }
  /* 저장된 해시와 현재 비밀번호 해시를 비교해 로그인 상태를 맞춘다. */
  function syncAdminRemember() {
    var before = adminLoggedIn;
    if (adminLoggedIn && !adminRememberMatches()) {
      adminLoggedIn = false;
      revealedIds = {};
      setMemorizeMode(false);
      closeModal('#detail-modal');
      closeModal('#edit-modal');
    } else if (!adminLoggedIn && adminRememberMatches()) {
      adminLoggedIn = true;
      homeroomSession = null;
      writeHomeroomRemember(null);
    }
    if (adminRememberHash() && !adminRememberMatches()) saveAdminRemember('');
    if (before !== adminLoggedIn) renderTeacherArea();
    return before !== adminLoggedIn;
  }

  /* ---------- v15: 담임 선생님 (우리 반 전용 관리자) ---------- */
  function isHomeroom() { return !adminLoggedIn && !!homeroomSession; }
  function teacherActive() { return adminLoggedIn || !!homeroomSession; }
  function hrClassId() { return homeroomSession ? homeroomSession.classId : null; }
  function hrYear() { return homeroomSession ? homeroomSession.year : null; }
  function hrLabel() { return homeroomSession ? classLabelById(homeroomSession.year, homeroomSession.classId) : ''; }

  function homeroomRecord(year, classId) {
    var y = db.years[year];
    if (!y || !y.homeroomPins) return null;
    var rec = y.homeroomPins[classId];
    return (rec && rec.pinHash) ? rec : null;
  }
  /* 담임 비밀번호는 sha256('homeroom:' + year + ':' + classId + ':' + pin) 해시로만 저장한다. */
  function homeroomPinSalt(year, classId) { return 'homeroom:' + String(year) + ':' + String(classId); }
  function verifyHomeroomPin(year, classId, pin) {
    var rec = homeroomRecord(year, classId);
    if (!rec) return Promise.resolve({ ok: false, reason: 'unset', hash: '' });
    return hashPin(pin, homeroomPinSalt(year, classId)).then(function (h) {
      return (!!h && h === rec.pinHash) ? { ok: true, reason: '', hash: h } : { ok: false, reason: 'wrong', hash: '' };
    });
  }
  function homeroomTeacherName(year, classId) {
    var rec = homeroomRecord(year, classId);
    return rec && rec.name ? rec.name : '';
  }
  function homeroomReplyLabel(year, classId) {
    var nm = homeroomTeacherName(year, classId);
    var lbl = classLabelById(year, classId);
    return nm ? (lbl + ' 담임 ' + nm + ' 선생님') : (lbl + ' 담임 선생님');
  }

  /* 담임 선생님 로그인 유지(이 기기에서만) — { year, classId, pinHash } 해시만 저장 */
  function readHomeroomRemember() {
    try {
      var raw = localStorage.getItem(HOMEROOM_REMEMBER_KEY);
      if (!raw) return null;
      var p = JSON.parse(raw);
      if (!p || typeof p !== 'object') return null;
      if (!/^\d{4}$/.test(String(p.year)) || typeof p.classId !== 'string' || !p.classId || typeof p.pinHash !== 'string' || !p.pinHash) return null;
      return { year: String(p.year), classId: p.classId, pinHash: p.pinHash };
    } catch (e) { return null; }
  }
  function writeHomeroomRemember(sess) {
    try {
      if (sess) localStorage.setItem(HOMEROOM_REMEMBER_KEY, JSON.stringify({ year: sess.year, classId: sess.classId, pinHash: sess.pinHash }));
      else localStorage.removeItem(HOMEROOM_REMEMBER_KEY);
    } catch (e) { /* ignore */ }
  }
  function homeroomRememberValid(sess) {
    if (!sess) return false;
    var rec = homeroomRecord(sess.year, sess.classId);
    return !!(rec && rec.pinHash === sess.pinHash);
  }
  /* 담임 비밀번호가 바뀌거나 해제되면 이 기기의 담임 로그인도 자동으로 풀린다. */
  function syncHomeroomRemember() {
    if (!homeroomSession) {
      if (readHomeroomRemember()) writeHomeroomRemember(null);
      return false;
    }
    if (!homeroomRememberValid(homeroomSession)) {
      homeroomSession = null;
      writeHomeroomRemember(null);
      revealedIds = {};
      setMemorizeMode(false);
      closeModal('#detail-modal');
      closeModal('#edit-modal');
      closeModal('#tt-picker-modal');
      ttPicker = null;
      renderTeacherArea();
      return true;
    }
    return false;
  }

  /* v10 이하에서 localStorage에 평문으로 있던 비밀번호를 해시로 바꾼다. */
  function preparePinHashes() {
    var jobs = [];
    if (db.adminPin && !db.adminPinHash) {
      (function (plain) {
        jobs.push(hashPin(plain, 'admin').then(function (h) { if (h) { db.adminPinHash = h; db.adminPin = ''; } }));
      })(db.adminPin);
    }
    yearList().forEach(function (y) {
      yd(y).students.forEach(function (stu) {
        if (!stu.pinHash && stu.pin && /^\d{4}$/.test(stu.pin)) {
          (function (s) {
            var salt = newSalt();
            jobs.push(hashPin(s.pin, salt).then(function (h) {
              if (h) { s.pinSalt = salt; s.pinHash = h; s.pin = ''; }
            }));
          })(stu);
        }
      });
    });
    return Promise.all(jobs).then(function () { saveLocalCache(); });
  }

  /* =========================================================
     Cloud Firestore 동기화 (pocheon-pe · 무료 Spark)
       config/app                    { years, defaultYear, defaultYearExplicit, adminPinHash, updatedAt }
       years/{year}                  { classes, periodCount, timetable, supplies, updatedAt }
       years/{year}/students/{id}
       years/{year}/suggestions/{id}
       years/{year}/updates/{id}
     ========================================================= */
  var cloud = {
    ready: false, fs: null, bootstrapped: false, configFirst: false,
    pendingFirst: 0, subscribedYears: {}, yearSubs: {},
    applied: { config: null, years: {} },
    pushTimer: null, pushing: false, pushAgain: false, retryTimer: null,
    applyTimer: null
  };

  function cloudEmptyYearState() { return { meta: null, students: {}, suggestions: {}, updates: {} }; }

  function configCore() {
    return {
      years: yearList(),
      defaultYear: activeStudentYear(),
      defaultYearExplicit: !!db.defaultYearExplicit,
      adminPinHash: String(db.adminPinHash || '')
    };
  }

  function yearMetaPayload(y) {
    var hp = {};
    var src = y.homeroomPins || {};
    Object.keys(src).sort().forEach(function (cid) {
      var rec = src[cid];
      if (rec && rec.pinHash) hp[cid] = { name: rec.name || '', pinHash: rec.pinHash, updatedAt: rec.updatedAt || 0 };
    });
    return {
      classes: (y.classes || []).map(function (c) { return { id: c.id, grade: c.grade, classNo: c.classNo }; }),
      periodCount: y.periodCount,
      timetable: y.timetable,
      supplies: y.supplies,
      homeroomPins: hp
    };
  }

  function studentPayload(stu) {
    return {
      id: String(stu.id),
      year: String(stu.year),
      classId: String(stu.classId || ''),
      name: String(stu.name || ''),
      photo: typeof stu.photo === 'string' ? stu.photo : '',
      phone: typeof stu.phone === 'string' ? stu.phone : '',
      address: typeof stu.address === 'string' ? stu.address : '',
      sns: typeof stu.sns === 'string' ? stu.sns : '',
      pinHash: String(stu.pinHash || ''),
      pinSalt: String(stu.pinSalt || ''),
      pin: String(stu.pin || ''),
      createdAt: stu.createdAt || 0,
      updatedAt: stu.updatedAt || 0
    };
  }

  function suggestionPayload(g) {
    return {
      id: String(g.id),
      year: String(g.year),
      studentId: String(g.studentId || ''),
      classId: String(g.classId || ''),
      className: String(g.className || ''),
      name: String(g.name || ''),
      category: String(g.category || ''),
      message: String(g.message || ''),
      read: !!g.read,
      reply: String(g.reply || ''),
      replyBy: String(g.replyBy || ''),
      replyRole: String(g.replyRole || ''),
      repliedAt: g.repliedAt || 0,
      createdAt: g.createdAt || 0
    };
  }

  function updatePayload(u) {
    return {
      id: String(u.id),
      year: String(u.year),
      studentId: String(u.studentId || ''),
      classId: String(u.classId || ''),
      className: String(u.className || ''),
      name: String(u.name || ''),
      photo: String(u.photo || ''),
      caption: String(u.caption || ''),
      reply: String(u.reply || ''),
      replyBy: String(u.replyBy || ''),
      replyRole: String(u.replyRole || ''),
      repliedAt: u.repliedAt || 0,
      createdAt: u.createdAt || 0
    };
  }

  function itemPayload(kind, item) {
    if (kind === 'students') return studentPayload(item);
    if (kind === 'suggestions') return suggestionPayload(item);
    return updatePayload(item);
  }

  function schedulePush(delay) {
    if (!cloud.ready) return;
    if (cloud.pushTimer) clearTimeout(cloud.pushTimer);
    cloud.pushTimer = setTimeout(function () {
      cloud.pushTimer = null;
      pushToFirestore();
    }, typeof delay === 'number' ? delay : 250);
  }

  function pushToFirestore() {
    if (!cloud.ready || !cloud.bootstrapped) return;
    if (cloud.pushing) { cloud.pushAgain = true; return; }
    var fs = cloud.fs;
    if (!fs) return;

    var writes = [];

    var cfg = configCore();
    var cfgJson = JSON.stringify(cfg);
    if (cfgJson !== cloud.applied.config) {
      writes.push({
        kind: 'set', path: 'config/app',
        data: { years: cfg.years, defaultYear: cfg.defaultYear, defaultYearExplicit: cfg.defaultYearExplicit, adminPinHash: cfg.adminPinHash, updatedAt: Date.now() },
        done: function () { cloud.applied.config = cfgJson; }
      });
    }

    yearList().forEach(function (year) {
      var y = yd(year);
      if (!cloud.applied.years[year]) cloud.applied.years[year] = cloudEmptyYearState();
      var ay = cloud.applied.years[year];

      var meta = yearMetaPayload(y);
      var metaJson = JSON.stringify(meta);
      if (metaJson !== ay.meta) {
        writes.push({
          kind: 'set', path: 'years/' + year,
          data: { classes: meta.classes, periodCount: meta.periodCount, timetable: meta.timetable, supplies: meta.supplies, homeroomPins: meta.homeroomPins, updatedAt: Date.now() },
          done: function () { ay.meta = metaJson; }
        });
      }

      ['students', 'suggestions', 'updates'].forEach(function (kind) {
        var list = y[kind] || [];
        var byId = {};
        var current = {};
        list.forEach(function (item) {
          byId[item.id] = item;
          current[item.id] = JSON.stringify(itemPayload(kind, item));
        });

        Object.keys(current).forEach(function (id) {
          if (current[id] !== ay[kind][id]) {
            var data = itemPayload(kind, byId[id]);
            writes.push({
              kind: 'set', path: 'years/' + year + '/' + kind + '/' + id, data: data,
              done: (function (iid, savedJson) { return function () { ay[kind][iid] = savedJson; }; })(id, current[id])
            });
          }
        });
        Object.keys(ay[kind]).forEach(function (id) {
          if (!byId.hasOwnProperty(id)) {
            writes.push({
              kind: 'delete', path: 'years/' + year + '/' + kind + '/' + id,
              done: (function (iid) { return function () { delete ay[kind][iid]; }; })(id)
            });
          }
        });
      });
    });

    if (!writes.length) return;

    cloud.pushing = true;
    var CHUNK = 400;
    var idx = 0;
    function nextChunk() {
      if (idx >= writes.length) return Promise.resolve();
      var part = writes.slice(idx, idx + CHUNK);
      idx += CHUNK;
      var batch = fs.batch();
      part.forEach(function (w) {
        var ref = fs.doc(w.path);
        if (w.kind === 'set') batch.set(ref, w.data); else batch.delete(ref);
      });
      return batch.commit().then(function () {
        part.forEach(function (w) { w.done(); });
        return nextChunk();
      });
    }
    nextChunk().then(function () {
      cloud.pushing = false;
      yearList().forEach(cloudSubscribeYear);
      if (cloud.pushAgain) { cloud.pushAgain = false; schedulePush(30); }
    }).catch(function (err) {
      cloud.pushing = false;
      console.warn('Firestore 저장 실패', err);
      toast('서버에 저장하지 못했어요. 인터넷 연결을 확인해 주세요. (이 기기에는 저장됨)');
      if (!cloud.retryTimer) {
        cloud.retryTimer = setTimeout(function () { cloud.retryTimer = null; schedulePush(0); }, 8000);
      }
    });
  }

  function runSyncRender() {
    try {
      refreshClassUIs();
      if (myStudentId) {
        if (!findStudent(myStudentYear, myStudentId)) closeMyInfo();
        else if (activeTab === 'myinfo') renderMyInfoView();
      }
      if (teacherActive()) renderTeacherArea();
    } catch (e) { console.warn('동기화 후 화면 갱신 실패', e); }
  }

  function scheduleRender() {
    if (cloud.applyTimer) return;
    cloud.applyTimer = setTimeout(function () {
      cloud.applyTimer = null;
      // v19: 답변·답글·담임 계정 입력칸에 타이핑 중이면 DOM을 갈아엎지 않고 미뤄 둔다 (blur/저장 후 반영)
      if (isEditingAdminInput()) { pendingSyncRender = true; return; }
      runSyncRender();
    }, 120);
  }

  function cloudHandleConfig(snap) {
    var data = snap.exists ? snap.data() : null;
    if (!data) {
      cloud.applied.config = null;
      cloudTryBootstrap();
      return;
    }
    var core = {
      years: Array.isArray(data.years) ? data.years.filter(function (y) { return /^\d{4}$/.test(String(y)); }).map(String).sort() : [],
      defaultYear: /^\d{4}$/.test(String(data.defaultYear)) ? String(data.defaultYear) : currentCalendarYear(),
      defaultYearExplicit: !!data.defaultYearExplicit,
      adminPinHash: typeof data.adminPinHash === 'string' ? data.adminPinHash : ''
    };
    var json = JSON.stringify(core);
    if (json !== cloud.applied.config) {
      core.years.forEach(function (y) { ensureYear(y); });
      if (core.adminPinHash) db.adminPinHash = core.adminPinHash;
      syncAdminRemember();
      syncHomeroomRemember();
      if (core.defaultYearExplicit) { db.activeYear = core.defaultYear; db.defaultYearExplicit = true; }
      else { db.defaultYearExplicit = false; }
      cloud.applied.config = json;
      saveLocalCache();
      scheduleRender();
    }
    core.years.forEach(cloudSubscribeYear);
    cloudTryBootstrap();
  }

  function cloudHandleYearMeta(year, snap) {
    if (!snap.exists) return;
    if (!db.years[year]) db.years[year] = defaultYearData();
    var norm = normalizeYearData(snap.data(), year);
    var payload = yearMetaPayload(norm);
    var json = JSON.stringify(payload);
    if (!cloud.applied.years[year]) cloud.applied.years[year] = cloudEmptyYearState();
    var ay = cloud.applied.years[year];
    if (ay.meta === json) return;
    var y = db.years[year];
    y.classes = payload.classes;
    y.periodCount = payload.periodCount;
    y.timetable = payload.timetable;
    y.supplies = payload.supplies;
    y.homeroomPins = payload.homeroomPins;
    ay.meta = json;
    saveLocalCache();
    syncHomeroomRemember();
    scheduleRender();
  }

  function cloudHandleCollection(year, kind, snap) {
    if (!db.years[year]) db.years[year] = defaultYearData();
    var docs = [];
    snap.forEach(function (d) {
      var raw = d.data() || {};
      raw.id = d.id;
      docs.push(raw);
    });
    var tmp = {};
    tmp[kind] = docs;
    var normalized = normalizeYearData(tmp, year)[kind] || [];
    var jsonMap = {};
    normalized.forEach(function (item) { jsonMap[item.id] = JSON.stringify(itemPayload(kind, item)); });
    if (!cloud.applied.years[year]) cloud.applied.years[year] = cloudEmptyYearState();
    var ay = cloud.applied.years[year];
    var appliedMap = ay[kind] || {};
    var same = Object.keys(jsonMap).length === Object.keys(appliedMap).length;
    if (same) {
      for (var id in jsonMap) {
        if (appliedMap[id] !== jsonMap[id]) { same = false; break; }
      }
    }
    if (same) return;
    yd(year)[kind] = normalized;
    ay[kind] = jsonMap;
    saveLocalCache();
    scheduleRender();
  }

  function cloudSubscribeYear(year) {
    if (!cloud.ready || cloud.subscribedYears[year] || !db.years[year]) return;
    cloud.subscribedYears[year] = true;
    var fs = cloud.fs;
    function watch(makeRef, handler) {
      cloud.pendingFirst += 1;
      var first = true;
      var unsub = makeRef().onSnapshot(function (snap) {
        try { handler(snap); } catch (e) { console.warn('Firestore 반영 오류', e); }
        if (first) { first = false; cloud.pendingFirst -= 1; cloudTryBootstrap(); }
      }, function (err) {
        console.warn('Firestore 듣기 오류', err);
        if (first) { first = false; cloud.pendingFirst -= 1; cloudTryBootstrap(); }
      });
      cloud.yearSubs[year] = cloud.yearSubs[year] || [];
      cloud.yearSubs[year].push(unsub);
    }
    watch(function () { return fs.doc('years/' + year); }, function (snap) { cloudHandleYearMeta(year, snap); });
    ['students', 'suggestions', 'updates'].forEach(function (kind) {
      watch(function () { return fs.collection('years/' + year + '/' + kind); }, function (snap) { cloudHandleCollection(year, kind, snap); });
    });
  }

  function cloudTryBootstrap() {
    if (cloud.bootstrapped || !cloud.ready) return;
    if (!cloud.configFirst || cloud.pendingFirst > 0) return;
    cloud.bootstrapped = true;
    schedulePush(0);
  }

  function cloudInit() {
    try {
      if (typeof firebase === 'undefined' || !firebase.firestore) return;
      if (!firebase.apps || !firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);
      cloud.fs = firebase.firestore();
      cloud.ready = true;
    } catch (e) {
      console.warn('Firebase 초기화 실패 — 이 기기 저장만 사용', e);
      cloud.ready = false;
      return;
    }

    yearList().forEach(cloudSubscribeYear);

    var first = true;
    cloud.fs.doc('config/app').onSnapshot(function (snap) {
      try { cloudHandleConfig(snap); } catch (e) { console.warn('설정 반영 오류', e); }
      if (first) { first = false; cloud.configFirst = true; cloudTryBootstrap(); }
    }, function (err) {
      console.warn('Firestore 설정 듣기 오류', err);
      if (first) { first = false; cloud.configFirst = true; cloudTryBootstrap(); }
    });

    window.addEventListener('online', function () { schedulePush(0); });
  }

  /* ---------- 학년도별 데이터 접근 ---------- */
  function ensureYear(year) {
    var y = String(year);
    if (!db.years[y]) db.years[y] = defaultYearData();
    return db.years[y];
  }

  function yd(year) {
    return ensureYear(year || studentYear);
  }

  function yearList() {
    return Object.keys(db.years).filter(function (y) { return /^\d{4}$/.test(y); }).sort();
  }

  /* 학생 화면의 기준 학년도: 선생님이 직접 정한 기본 연도가 있으면 그 연도, 없으면 올해 연도.
     학생 화면에는 학년도 선택이 없고 항상 이 연도를 쓴다. */
  function activeStudentYear() {
    if (db.defaultYearExplicit && /^\d{4}$/.test(String(db.activeYear))) return String(db.activeYear);
    return currentCalendarYear();
  }

  function suggestionsOfYear(year) {
    var list = yd(year).suggestions || [];
    return list.slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
  }

  function unreadSuggestionCount(year) {
    return (yd(year).suggestions || []).filter(function (g) { return !g.read; }).length;
  }

  function suggestionsOfStudent(year, studentId) {
    if (!studentId) return [];
    return suggestionsOfYear(year).filter(function (g) { return g.studentId === studentId; });
  }

  function updatesOfYear(year) {
    var list = yd(year).updates || [];
    return list.slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
  }

  function updatesOfStudent(year, studentId) {
    if (!studentId) return [];
    return updatesOfYear(year).filter(function (u) { return u.studentId === studentId; });
  }

  function findClass(year, id) {
    var list = yd(year).classes;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function sortedClasses(year) {
    return yd(year).classes.slice().sort(function (a, b) {
      return a.grade - b.grade || a.classNo - b.classNo;
    });
  }

  function studentsInClass(year, classId) {
    return yd(year).students.filter(function (s) { return s.classId === classId; });
  }

  function classLabelById(year, id) {
    var c = findClass(year, id);
    return c ? classLabel(c) : '반 미지정';
  }

  function findStudent(year, id) {
    var list = yd(year).students;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  /* ---------- 상태 ---------- */
  var activeTab = 'register';

  var studentYear = String(db.activeYear);   // 학생 화면(등록·시간표)의 기준 학년도 — 항상 activeStudentYear()로 맞춘다
  var adminYear = String(db.activeYear);     // 박대인 선생님 화면에서 보고 있는 학년도

  var registerClassId = null;
  var registerPhoto = '';
  var suggestCategory = '';
  var myUpdatePhoto = '';
  var deferredInstallPrompt = null;

  var myClassId = null;
  var myStudentId = null;      // 지금 로그인해서 보고 있는 학생 id
  var myStudentYear = null;    // 그 학생 기록이 들어 있는 학년도 (졸업생은 지난 학년도일 수 있음)
  var myEditClassId = null;
  var myEditPhoto = '';
  var myEditPhotoChanged = false;

  var adminLoggedIn = false;
  var homeroomSession = null;        // v15: 담임 선생님 로그인 { year, classId, pinHash }
  var hrLoginClassId = null;         // v16: 담임 로그인 모달에서 고른 반 id
  var hrLoginYearVal = null;         // v16: 담임 로그인 모달을 연 학년도
  var adminView = 'faces';
  var adminFilter = 'all';
  var memorizeMode = false;
  var revealedIds = {};

  var ttClassId = null;
  var ttPicker = null;

  var EVENING_KEY = 'pocheon-pe-evening-v1';
  var TT_CLASS_KEY = 'pocheon-pe-tt-class';
  var ADMIN_REMEMBER_KEY = 'pocheon_pe_admin_remember';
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

  function openModal(sel, fromHistory) {
    var el = $(sel);
    if (!el) return;
    el.hidden = false;
    document.body.classList.add('modal-open');
    if (modalStack.indexOf(sel) === -1) modalStack.push(sel);
    if (!fromHistory && !navPopping) pushHistoryState(captureNavState());
  }

  function closeModal(sel, fromHistory) {
    var el = $(sel);
    if (!el) return;
    el.hidden = true;
    modalStack = modalStack.filter(function (x) { return x !== sel; });
    if (!$$('.modal-backdrop').some(function (m) { return !m.hidden; })) {
      document.body.classList.remove('modal-open');
    }
    if (!fromHistory && !navPopping) scheduleHistorySync();
  }

  /* ---------- v19: 입력 중 보호 (실시간 동기화·재렌더가 타이핑 중인 입력칸을 덮어쓰지 않게) ---------- */
  var EDIT_BOX_SEL = '#admin-suggest-list, #admin-updates-list, #homeroom-manage-list';
  var EDIT_FIELD_SEL = '#admin-suggest-list textarea, #admin-updates-list textarea, #homeroom-manage-list input';
  var replyDrafts = {};
  var pendingSyncRender = false;

  function isEditingAdminInput() {
    var ae = document.activeElement;
    if (!ae || !ae.matches || !ae.matches(EDIT_FIELD_SEL)) return false;
    return true;
  }

  function adminEditBoxOf(el) {
    if (!el || !el.closest) return null;
    return el.closest(EDIT_BOX_SEL);
  }

  function captureEditFocus(box) {
    if (!box) return null;
    var ae = document.activeElement;
    if (!ae || !ae.id || !box.contains(ae)) return null;
    if (ae.tagName !== 'TEXTAREA' && ae.tagName !== 'INPUT') return null;
    var info = { id: ae.id, start: null, end: null };
    try { info.start = ae.selectionStart; info.end = ae.selectionEnd; } catch (e) { /* ignore */ }
    return info;
  }

  function restoreEditFocus(info) {
    if (!info) return;
    var el = document.getElementById(info.id);
    if (!el) return;
    try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) { /* ignore */ } }
    if (info.start !== null && info.start !== undefined && info.start >= 0) {
      try { el.setSelectionRange(info.start, info.end); } catch (e3) { /* ignore */ }
    }
  }

  function draftValueFor(id, fallback) {
    if (Object.prototype.hasOwnProperty.call(replyDrafts, id)) return replyDrafts[id];
    return fallback;
  }

  function clearDraft(id) {
    if (Object.prototype.hasOwnProperty.call(replyDrafts, id)) delete replyDrafts[id];
  }

  function finishEditRestore(focusInfo, scrollX, scrollY) {
    restoreEditFocus(focusInfo);
    try { window.scrollTo(scrollX, scrollY); } catch (e) { /* ignore */ }
  }

  function flushPendingSyncRender() {
    if (!pendingSyncRender || isEditingAdminInput()) return;
    pendingSyncRender = false;
    runSyncRender();
  }

  /* ---------- v19: 뒤로가기·히스토리 연동 (탭 · 관리자 서브탭 · 반 필터 · 모달) ---------- */
  var MODAL_IDS = [
    '#detail-modal', '#edit-modal', '#photo-modal', '#year-add-modal',
    '#hr-login-modal', '#install-guide-modal', '#tt-picker-modal', '#evening-modal', '#confirm-modal'
  ];
  var ADMIN_VIEW_IDS = ['faces', 'timetable', 'suggest', 'updates', 'settings'];
  var TAB_IDS = ['register', 'myinfo', 'timetable', 'teacher'];
  var modalStack = [];
  var navStack = [];
  var navIndex = 0;
  var navSeq = 0;
  var navPopping = false;
  var navGoPending = false;
  var navSyncTimer = null;
  var adminSubPrev = 'faces';

  function topModalSel() {
    return modalStack.length ? modalStack[modalStack.length - 1] : null;
  }

  function captureNavState() {
    return {
      peNav: 1,
      tab: TAB_IDS.indexOf(activeTab) >= 0 ? activeTab : 'register',
      adminView: ADMIN_VIEW_IDS.indexOf(adminView) >= 0 ? adminView : 'faces',
      adminFilter: adminFilter || 'all',
      modal: topModalSel()
    };
  }

  function normalizeNavState(raw) {
    var st = { peNav: 1, tab: 'register', adminView: 'faces', adminFilter: 'all', modal: null, id: 0 };
    if (!raw || typeof raw !== 'object' || raw.peNav !== 1) return st;
    if (TAB_IDS.indexOf(raw.tab) >= 0) st.tab = raw.tab;
    if (ADMIN_VIEW_IDS.indexOf(raw.adminView) >= 0) st.adminView = raw.adminView;
    if (typeof raw.adminFilter === 'string' && raw.adminFilter) st.adminFilter = raw.adminFilter;
    if (MODAL_IDS.indexOf(raw.modal) >= 0) st.modal = raw.modal;
    if (typeof raw.id === 'number') st.id = raw.id;
    return st;
  }

  function navCore(st) {
    if (!st) return '';
    return [st.tab || 'register', st.adminView || 'faces', st.adminFilter || 'all', st.modal || ''].join('|');
  }

  function historyStateCore() {
    var cur = history.state;
    if (!cur || cur.peNav !== 1) return '';
    return navCore(normalizeNavState(cur));
  }

  function findAncestorIndex(state) {
    var key = navCore(state);
    for (var i = navIndex - 1; i >= 0; i--) {
      if (navStack[i] && navCore(navStack[i]) === key) return i;
    }
    return -1;
  }

  function syncNavMirror(raw) {
    if (raw && raw.peNav === 1 && raw.id) {
      for (var i = 0; i < navStack.length; i++) {
        if (navStack[i] && navStack[i].id === raw.id) { navIndex = i; return; }
      }
    }
    var st = normalizeNavState(raw);
    st.id = (raw && raw.id) ? raw.id : ++navSeq;
    navStack = [st];
    navIndex = 0;
  }

  function pushHistoryState(state) {
    if (navPopping) return;
    var src = state || captureNavState();
    var st = { peNav: 1, tab: src.tab, adminView: src.adminView, adminFilter: src.adminFilter, modal: src.modal || null };
    if (historyStateCore() === navCore(st)) return;
    st.id = ++navSeq;
    navStack = navStack.slice(0, navIndex + 1);
    navStack.push(st);
    navIndex = navStack.length - 1;
    try { history.pushState(st, ''); } catch (e) { /* ignore */ }
  }

  function replaceHistoryState() {
    if (navPopping) return;
    var st = captureNavState();
    st.id = ++navSeq;
    if (navIndex >= 0 && navIndex < navStack.length) navStack[navIndex] = st;
    else { navStack = [st]; navIndex = 0; }
    try { history.replaceState(st, ''); } catch (e) { /* ignore */ }
  }

  function goHistory(delta) {
    if (!delta || navGoPending) return;
    navGoPending = true;
    try { history.go(delta); } catch (e) { navGoPending = false; return; }
    setTimeout(function () { navGoPending = false; }, 500);
  }

  /* 같은 화면의 이전 히스토리 엔트리가 있으면 그리로 되돌아가고, 없으면 새로 쌓는다 */
  function navigateHistoryTo(state) {
    if (navPopping) return;
    var st = state || captureNavState();
    if (historyStateCore() === navCore(st)) return;
    var j = findAncestorIndex(st);
    if (j >= 0) { goHistory(j - navIndex); return; }
    pushHistoryState(st);
  }

  /* 모달이 닫힌 뒤 현재 화면과 히스토리를 맞춘다 (여러 번 닫혀도 한 번만 실행) */
  function scheduleHistorySync() {
    if (navPopping) return;
    if (navSyncTimer) clearTimeout(navSyncTimer);
    navSyncTimer = setTimeout(function () {
      navSyncTimer = null;
      if (navPopping || navGoPending) return;
      var base = captureNavState();
      if (historyStateCore() === navCore(base)) return;
      var j = findAncestorIndex(base);
      if (j >= 0) { goHistory(j - navIndex); return; }
      replaceHistoryState();
    }, 30);
  }

  function initHistory() {
    var raw = history.state;
    var own = raw && raw.peNav === 1;
    var st = normalizeNavState(raw);
    st.modal = null;
    st.id = ++navSeq;
    navStack = [st];
    navIndex = 0;
    try { history.replaceState(st, ''); } catch (e) { /* ignore */ }
    return own ? st : null;
  }

  function applyModalState(target) {
    var keep = (target && MODAL_IDS.indexOf(target) >= 0) ? target : null;
    MODAL_IDS.forEach(function (id) {
      var el = $(id);
      if (id !== keep && el && !el.hidden) {
        if (id === '#evening-modal') {
          if (!eveningIsPreview) markEveningDismissed();
          eveningIsPreview = false;
        }
        if (id === '#confirm-modal') confirmCallback = null;
        closeModal(id, true);
      }
    });
    modalStack = keep ? [keep] : [];
    if (keep) {
      var keepEl = $(keep);
      if (keepEl && keepEl.hidden) {
        if (keep === '#detail-modal' && detailStudentId && findStudent(adminYear, detailStudentId)) fillDetailDom(detailStudentId);
        openModal(keep, true);
      }
    }
  }

  function onPopState(e) {
    navPopping = true;
    navGoPending = false;
    try {
      var raw = e.state;
      var st = normalizeNavState(raw);
      syncNavMirror(raw);
      var prevSt = navIndex > 0 ? navStack[navIndex - 1] : null;
      if (st.tab === 'teacher' && teacherActive()) {
        adminSubPrev = (prevSt && prevSt.tab === 'teacher' && prevSt.adminView !== st.adminView) ? prevSt.adminView : 'faces';
      }
      if (navCore(st) === navCore(captureNavState())) return;

      if (st.tab === 'teacher' && teacherActive()) {
        var tv = st.adminView;
        if (isHomeroom() && tv === 'settings') tv = 'faces';
        adminView = tv;
        if (isHomeroom()) adminFilter = homeroomSession.classId;
        else adminFilter = (st.adminFilter === 'all' || findClass(adminYear, st.adminFilter)) ? st.adminFilter : 'all';
      }
      applyModalState(st.modal);
      if (st.tab !== activeTab) {
        switchTab(st.tab, true);
      } else if (st.tab === 'teacher' && teacherActive()) {
        renderTeacherArea();
      }
    } finally {
      navPopping = false;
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

  /* ---------- 학년도 칩 렌더 ---------- */
  function renderYearChips(container, selectedYear, onPick, opts) {
    if (!container) return;
    container.textContent = '';
    yearList().forEach(function (y) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip year-pill' + (y === selectedYear ? ' is-active' : '');
      btn.dataset.year = y;
      btn.setAttribute('aria-pressed', y === selectedYear ? 'true' : 'false');
      var label = document.createElement('span');
      label.textContent = y + '년';
      btn.appendChild(label);
      if (opts && opts.counts) {
        var cnt = document.createElement('span');
        cnt.className = 'chip-count';
        cnt.textContent = yd(y).students.length + '명';
        btn.appendChild(cnt);
      }
      if (opts && opts.showDefault && y === activeStudentYear()) {
        var star = document.createElement('span');
        star.className = 'year-default-tag';
        star.textContent = '기본';
        btn.appendChild(star);
      }
      btn.addEventListener('click', function () { onPick(y); });
      container.appendChild(btn);
    });
    if (opts && opts.addButton) {
      var add = document.createElement('button');
      add.type = 'button';
      add.className = 'chip year-add-pill';
      add.textContent = '＋ 연도 추가';
      add.addEventListener('click', opts.addButton);
      container.appendChild(add);
    }
  }

  /* ---------- 반 칩 렌더 ---------- */
  function renderClassOptions(container, classes, selectedId, onPick) {
    if (!container) return;
    container.textContent = '';
    if (!classes.length) {
      var p = document.createElement('p');
      p.className = 'hint';
      p.textContent = '이 학년도에 등록된 반이 없어요. 박대인 선생님 화면의 ‘반 설정’에서 반을 추가해 주세요.';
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

  function renderClassChips(container, year, selectedId, onPick) {
    renderClassOptions(container, sortedClasses(year), selectedId, onPick);
  }

  /* 내 정보 로그인은 학년도를 고르지 않으므로, 모든 학년도의 반을 합쳐서 보여 준다. */
  function allClassOptions() {
    var seen = {};
    var list = [];
    yearList().forEach(function (y) {
      yd(y).classes.forEach(function (c) {
        if (seen[c.id]) return;
        seen[c.id] = true;
        list.push(c);
      });
    });
    list.sort(function (a, b) { return a.grade - b.grade || a.classNo - b.classNo; });
    return list;
  }

  function paintRegisterClasses() {
    renderClassChips($('#register-class-chips'), studentYear, registerClassId, function (id) {
      registerClassId = id;
      hideError($('#register-error'));
      paintRegisterClasses();
    });
  }

  function paintMyinfoClasses() {
    renderClassOptions($('#myinfo-class-chips'), allClassOptions(), myClassId, function (id) {
      myClassId = id;
      hideError($('#myinfo-error'));
      paintMyinfoClasses();
    });
  }

  function paintMyEditClasses() {
    renderClassChips($('#myedit-class-chips'), myStudentYear || studentYear, myEditClassId, function (id) {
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
    var list = isHomeroom()
      ? sortedClasses(adminYear).filter(function (c) { return c.id === homeroomSession.classId; })
      : sortedClasses(adminYear);
    list.forEach(function (c) {
      var opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = classLabel(c);
      sel.appendChild(opt);
    });
    if (current && list.some(function (c) { return c.id === current; })) sel.value = current;
    sel.disabled = isHomeroom();
  }

  /* ---------- 이 기기에 기억된 학생 (내 정보 자동 열기) ---------- */
  function rememberStudent(year, id) {
    try {
      localStorage.setItem(STUDENT_KEY, JSON.stringify({ year: String(year), studentId: String(id) }));
    } catch (e) { /* ignore */ }
  }

  function clearRememberedStudent() {
    try { localStorage.removeItem(STUDENT_KEY); } catch (e) { /* ignore */ }
    myStudentId = null;
    myStudentYear = null;
  }

  function restoreRememberedStudent() {
    var raw = null;
    try { raw = localStorage.getItem(STUDENT_KEY); } catch (e) { return false; }
    if (!raw) return false;
    var saved = null;
    try { saved = JSON.parse(raw); } catch (e2) { saved = null; }
    if (!saved || typeof saved !== 'object') {
      try { localStorage.removeItem(STUDENT_KEY); } catch (e3) { /* ignore */ }
      return false;
    }
    var y = String(saved.year || '');
    var id = String(saved.studentId || '');
    var stu = (id && db.years[y]) ? findStudent(y, id) : null;
    if (!stu) {
      // 선생님이 지운 학생이거나 잘못된 기록이면 조용히 지운다.
      try { localStorage.removeItem(STUDENT_KEY); } catch (e4) { /* ignore */ }
      return false;
    }
    myStudentYear = y;
    myStudentId = id;
    return true;
  }

  /* ---------- 탭 ---------- */
  function switchTab(tab, fromHistory) {
    if (activeTab === 'myinfo' && tab !== 'myinfo') {
      if (myStudentId) {
        var viewed = findStudent(myStudentYear, myStudentId);
        if (viewed && findClass(studentYear, viewed.classId)) { ttClassId = viewed.classId; persistTtClass(); }
      }
      // 기억된 학생은 그대로 둔다 — 다시 ‘내 정보’ 탭을 열면 바로 자기 정보가 보이도록
      $('#myinfo-edit-card').hidden = true;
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

    if (tab === 'myinfo') enterMyInfoTab();
    if (tab === 'teacher') renderTeacherArea();
    if (tab === 'timetable') renderStudentTimetable();
    window.scrollTo(0, 0);
    if (!fromHistory && !navPopping) pushHistoryState();
  }

  /* ‘내 정보’ 탭에 들어오면: 기억된 학생이 있으면 로그인 없이 바로 그 학생의 정보를 연다. */
  function enterMyInfoTab() {
    if (myStudentId && findStudent(myStudentYear, myStudentId)) {
      $('#myinfo-login-card').hidden = true;
      $('#myinfo-edit-card').hidden = true;
      $('#myinfo-view-card').hidden = false;
      renderMyInfoView();
    } else {
      if (myStudentId) clearRememberedStudent();
      $('#myinfo-view-card').hidden = true;
      $('#myinfo-edit-card').hidden = true;
      $('#myinfo-login-card').hidden = false;
      paintMyinfoClasses();
    }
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
    var sns = $('#register-sns').value.trim().slice(0, 100);
    var pin = $('#register-pin').value.trim();
    var data = yd(studentYear);

    if (!registerClassId || !findClass(studentYear, registerClassId)) {
      return showError(errEl, '반을 선택해 주세요.');
    }
    if (!name) return showError(errEl, '이름을 입력해 주세요.');
    if (!/^\d{4}$/.test(pin)) return showError(errEl, '비밀번호는 숫자 4자리로 정해 주세요.');

    var dup = data.students.some(function (s) {
      return s.classId === registerClassId && s.name === name;
    });
    if (dup) {
      return showError(errEl, '같은 반에 같은 이름이 이미 등록되어 있어요. ‘내 정보 확인’ 탭에서 비밀번호로 확인해 주세요.');
    }

    var salt = newSalt();
    hashPin(pin, salt).then(function (hashed) {
      var yearNow = studentYear;
      var dataNow = yd(yearNow);
      if (!registerClassId || !findClass(yearNow, registerClassId)) {
        return showError(errEl, '반을 선택해 주세요.');
      }
      var dupNow = dataNow.students.some(function (s) {
        return s.classId === registerClassId && s.name === name;
      });
      if (dupNow) {
        return showError(errEl, '같은 반에 같은 이름이 이미 등록되어 있어요. ‘내 정보 확인’ 탭에서 비밀번호로 확인해 주세요.');
      }
      var stu = {
        id: makeId(),
        year: yearNow,
        classId: registerClassId,
        name: name,
        photo: registerPhoto,
        phone: phone,
        address: address,
        sns: sns,
        pin: hashed ? '' : pin,
        pinHash: hashed || '',
        pinSalt: hashed ? salt : '',
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      dataNow.students.push(stu);
      if (!persist()) {
        dataNow.students.pop();
        return showError(errEl, '저장 공간이 부족해 저장하지 못했어요. 사진을 줄여서 다시 시도해 주세요.');
      }

      hideError(errEl);
      $('#register-form').reset();
      registerPhoto = '';
      renderPhotoBox($('#register-photo-preview'), '', '내 사진', '📷');
      $('#register-photo-remove').hidden = true;

      // 이 기기에 방금 등록한 학생을 기억해 둔다 → ‘내 정보’ 탭에서 바로 자기 정보가 열린다.
      rememberStudent(yearNow, stu.id);
      myStudentYear = yearNow;
      myStudentId = stu.id;

      toast('등록 완료! ' + name + ' 학생의 정보가 저장됐어요 🎉');
      if (teacherActive()) renderTeacherArea();
      var nameInput = $('#register-name');
      if (nameInput) nameInput.focus();
    });
  }

  /* =========================================================
     탭 2: 내 정보 확인·수정
     ========================================================= */
  /* 내 정보 로그인: 학년도를 따로 고르지 않아도 되도록 모든 학년도에서 찾는다.
     같은 반·이름·비밀번호가 여러 학년도에 있으면 올해(기본) 학년도를 먼저, 그다음 최근 연도부터 본다. */
  function studentLookupYears() {
    var active = activeStudentYear();
    var rest = yearList().filter(function (y) { return y !== active; }).sort().reverse();
    return [active].concat(rest);
  }

  function onMyinfoSubmit(e) {
    e.preventDefault();
    var errEl = $('#myinfo-error');
    var name = $('#myinfo-name').value.trim().replace(/\s+/g, ' ');
    var pin = $('#myinfo-pin').value.trim();

    if (!myClassId) return showError(errEl, '반을 선택해 주세요.');
    if (!name) return showError(errEl, '이름을 입력해 주세요.');
    if (!/^\d{4}$/.test(pin)) return showError(errEl, '비밀번호 4자리를 입력해 주세요.');

    var candidates = [];
    var years = studentLookupYears();
    for (var yi = 0; yi < years.length; yi++) {
      var list = yd(years[yi]).students;
      for (var i = 0; i < list.length; i++) {
        var s = list[i];
        if (s.classId === myClassId && s.name === name) candidates.push({ stu: s, year: years[yi] });
      }
    }

    var idx = 0;
    function tryNext() {
      if (idx >= candidates.length) return Promise.resolve(null);
      var c = candidates[idx++];
      return verifyStudentPin(c.stu, pin).then(function (ok) {
        return ok ? c : tryNext();
      });
    }

    tryNext().then(function (match) {
      if (!match) {
        return showError(errEl, '입력한 반, 이름, 비밀번호와 일치하는 학생을 찾지 못했어요. 다시 확인해 주세요.');
      }
      var foundYear = match.year;
      var stu = findStudent(foundYear, match.stu.id) || match.stu;

      hideError(errEl);
      myStudentId = stu.id;
      myStudentYear = foundYear;
      rememberStudent(foundYear, stu.id);
      ttClassId = stu.classId;
      persistTtClass();
      $('#myinfo-login-card').hidden = true;
      $('#myinfo-edit-card').hidden = true;
      $('#myinfo-view-card').hidden = false;
      suggestCategory = '';
      var msg = $('#suggest-message');
      if (msg) msg.value = '';
      updateSuggestCounter();
      hideError($('#suggest-error'));
      myUpdatePhoto = '';
      var cap = $('#myupdate-caption');
      if (cap) cap.value = '';
      renderPhotoBox($('#myupdate-photo-preview'), '', '근황 사진', '📸');
      var rm = $('#myupdate-photo-remove');
      if (rm) rm.hidden = true;
      hideError($('#myupdate-error'));
      renderMyInfoView();
      window.scrollTo(0, 0);
      maybeAutoEveningStudent(stu.classId, foundYear);
    });
  }

  function renderMyInfoView() {
    var yr = myStudentYear || studentYear;
    var stu = findStudent(yr, myStudentId);
    if (!stu) { closeMyInfo(); return; }
    $('#myinfo-class-badge').textContent = yr + '년 · ' + classLabelById(yr, stu.classId);
    $('#myinfo-view-name').textContent = stu.name;
    $('#myinfo-phone').textContent = stu.phone || '입력하지 않았어요';
    $('#myinfo-address').textContent = stu.address || '입력하지 않았어요';
    $('#myinfo-sns').textContent = stu.sns || '입력하지 않았어요';
    renderPhotoBox($('#myinfo-photo-box'), stu.photo, stu.name + ' 사진', '🙂');
    paintSuggestCategoryChips();
    renderStudentSuggestions();
    renderStudentUpdates();
  }

  function openMyEdit() {
    var stu = findStudent(myStudentYear || studentYear, myStudentId);
    if (!stu) { closeMyInfo(); return; }
    myEditClassId = stu.classId;
    myEditPhoto = stu.photo || '';
    myEditPhotoChanged = false;

    renderPhotoBox($('#myedit-photo-preview'), myEditPhoto, '내 사진', '🙂');
    $('#myedit-photo-remove').hidden = !myEditPhoto;
    $('#myedit-name').value = stu.name;
    $('#myedit-phone').value = stu.phone;
    $('#myedit-address').value = stu.address;
    $('#myedit-sns').value = stu.sns || '';
    $('#myedit-pin').value = '';
    hideError($('#myedit-error'));
    paintMyEditClasses();

    $('#myinfo-view-card').hidden = true;
    $('#myinfo-edit-card').hidden = false;
    window.scrollTo(0, 0);
  }

  function onMyEditSubmit(e) {
    e.preventDefault();
    var yr = myStudentYear || studentYear;
    var stu = findStudent(yr, myStudentId);
    if (!stu) { closeMyInfo(); return; }
    var errEl = $('#myedit-error');
    var name = $('#myedit-name').value.trim().replace(/\s+/g, ' ');
    var phone = $('#myedit-phone').value.trim();
    var address = $('#myedit-address').value.trim();
    var sns = $('#myedit-sns').value.trim().slice(0, 100);
    var newPin = $('#myedit-pin').value.trim();
    var data = yd(yr);

    if (!myEditClassId || !findClass(yr, myEditClassId)) return showError(errEl, '반을 선택해 주세요.');
    if (!name) return showError(errEl, '이름을 입력해 주세요.');
    var dup = data.students.some(function (s) {
      return s.id !== stu.id && s.classId === myEditClassId && s.name === name;
    });
    if (dup) return showError(errEl, '그 반에 같은 이름이 이미 있어요. 반이나 이름을 다시 확인해 주세요.');
    if (newPin && !/^\d{4}$/.test(newPin)) return showError(errEl, '새 비밀번호는 숫자 4자리로 입력해 주세요.');

    var pinSaltNew = newPin ? newSalt() : '';
    (newPin ? hashPin(newPin, pinSaltNew) : Promise.resolve('')).then(function (pinHashed) {
      var backup = { name: stu.name, classId: stu.classId, phone: stu.phone, address: stu.address, sns: stu.sns, pin: stu.pin, pinHash: stu.pinHash, pinSalt: stu.pinSalt, photo: stu.photo, updatedAt: stu.updatedAt };
      stu.name = name;
      stu.classId = myEditClassId;
      stu.phone = phone;
      stu.address = address;
      stu.sns = sns;
      if (newPin) {
        if (pinHashed) { stu.pin = ''; stu.pinHash = pinHashed; stu.pinSalt = pinSaltNew; }
        else { stu.pin = newPin; stu.pinHash = ''; stu.pinSalt = ''; }
      }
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
      if (teacherActive()) renderTeacherArea();
    });
  }

  function closeMyInfo() {
    clearRememberedStudent();
    myClassId = null;
    $('#myinfo-view-card').hidden = true;
    $('#myinfo-edit-card').hidden = true;
    $('#myinfo-login-card').hidden = false;
    var pin = $('#myinfo-pin');
    if (pin) pin.value = '';
    hideError($('#myinfo-error'));
  }

  /* 프로필 화면의 ‘다른 학생으로 / 로그아웃’ 버튼 */
  function logoutMyInfo() {
    closeMyInfo();
    paintMyinfoClasses();
    toast('로그아웃했어요. 다른 학생으로 다시 로그인할 수 있어요.');
  }

  /* =========================================================
     내 정보 확인 화면 — 선생님께 건의·요구사항
     (본인 확인을 마친 학생만, 자기 기록에만 남긴다. 다른 학생 건의는 보이지 않음)
     ========================================================= */
  function paintSuggestCategoryChips() {
    var box = $('#suggest-category-chips');
    if (!box) return;
    box.textContent = '';
    SUGGEST_CATEGORIES.forEach(function (cat) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip' + (suggestCategory === cat ? ' is-active' : '');
      btn.textContent = cat;
      btn.dataset.category = cat;
      btn.setAttribute('aria-pressed', suggestCategory === cat ? 'true' : 'false');
      btn.addEventListener('click', function () {
        suggestCategory = (suggestCategory === cat) ? '' : cat;
        paintSuggestCategoryChips();
      });
      box.appendChild(btn);
    });
  }

  function updateSuggestCounter() {
    var msg = $('#suggest-message');
    var counter = $('#suggest-counter');
    if (!msg || !counter) return;
    counter.textContent = msg.value.length + ' / ' + SUGGEST_MAX + '자';
  }

  function onSuggestSubmit(e) {
    e.preventDefault();
    var errEl = $('#suggest-error');
    var yr = myStudentYear || studentYear;
    var stu = findStudent(yr, myStudentId);
    if (!stu) { closeMyInfo(); return; }
    var msgEl = $('#suggest-message');
    var text = msgEl.value.trim();
    if (!text) return showError(errEl, '선생님께 하고 싶은 말을 적어 주세요.');
    if (text.length > SUGGEST_MAX) return showError(errEl, SUGGEST_MAX + '자까지 적을 수 있어요.');

    var data = yd(yr);
    var item = {
      id: makeId(),
      year: yr,
      studentId: stu.id,
      classId: stu.classId,
      className: classLabelById(yr, stu.classId),
      name: stu.name,
      category: suggestCategory || '',
      message: text.slice(0, SUGGEST_MAX),
      createdAt: Date.now(),
      read: false,
      reply: '',
      repliedAt: 0
    };
    data.suggestions.push(item);
    if (!persist()) {
      data.suggestions.pop();
      return showError(errEl, '저장 공간이 부족해 보내지 못했어요. 내용을 조금 줄여서 다시 시도해 주세요.');
    }

    hideError(errEl);
    msgEl.value = '';
    suggestCategory = '';
    updateSuggestCounter();
    paintSuggestCategoryChips();
    renderStudentSuggestions();
    toast('선생님께 잘 전했어요! 소중한 말 고마워요 💌');
    if (teacherActive()) renderTeacherArea();
  }

  function formatDateTime(ts) {
    var d = new Date(ts || Date.now());
    var mm = String(d.getMonth() + 1);
    var dd = String(d.getDate());
    var hh = String(d.getHours());
    var mi = String(d.getMinutes());
    function pad(x) { return x.length < 2 ? '0' + x : x; }
    return d.getFullYear() + '.' + pad(mm) + '.' + pad(dd) + ' ' + pad(hh) + ':' + pad(mi);
  }

  function suggestionStatus(g) {
    if (g.reply) return { key: 'replied', label: '답변 완료' };
    if (g.read) return { key: 'read', label: '선생님 확인 완료' };
    return { key: 'wait', label: '선생님 확인 대기' };
  }

  /* v15: 답변·답글 머리글 — 총괄(박대인 선생님) / 담임 선생님 이름·역할 표시 */
  function buildReplyHead(replyBy, replyRole, kindLabel, whenTs) {
    var head = document.createElement('div');
    head.className = 'suggest-reply-head';
    if (replyRole === 'homeroom') {
      var av = document.createElement('span');
      av.className = 'suggest-reply-avatar suggest-reply-avatar-hr';
      av.textContent = '담임';
      av.setAttribute('aria-hidden', 'true');
      head.appendChild(av);
    } else {
      var img = document.createElement('img');
      img.src = 'teacher.jpg?v=19';
      img.alt = '박대인 선생님';
      img.className = 'suggest-reply-avatar';
      head.appendChild(img);
    }
    var who = document.createElement('div');
    who.className = 'suggest-reply-who';
    var nameEl = document.createElement('div');
    nameEl.className = 'suggest-reply-name';
    nameEl.textContent = (replyBy || '박대인 선생님') + ' ' + kindLabel;
    var when = document.createElement('div');
    when.className = 'suggest-reply-date';
    when.textContent = formatDateTime(whenTs || Date.now());
    who.appendChild(nameEl);
    who.appendChild(when);
    head.appendChild(who);
    return head;
  }

  function renderStudentSuggestions() {
    var listEl = $('#my-suggest-list');
    var emptyEl = $('#my-suggest-empty');
    var countEl = $('#my-suggest-count');
    if (!listEl) return;
    var yr = myStudentYear || studentYear;
    var stu = findStudent(yr, myStudentId);
    var mine = stu ? suggestionsOfStudent(yr, stu.id) : [];
    listEl.textContent = '';
    if (countEl) countEl.textContent = mine.length + '건';
    if (emptyEl) emptyEl.hidden = mine.length > 0;
    if (!mine.length) return;

    mine.forEach(function (g) {
      var card = document.createElement('article');
      card.className = 'suggest-card my-suggest-card';
      card.dataset.suggestId = g.id;

      var top = document.createElement('div');
      top.className = 'suggest-card-top';
      var status = suggestionStatus(g);
      var badge = document.createElement('span');
      badge.className = 'suggest-status is-' + status.key;
      badge.textContent = status.label;
      top.appendChild(badge);
      if (g.category) {
        var cat = document.createElement('span');
        cat.className = 'suggest-cat-tag';
        cat.textContent = g.category;
        top.appendChild(cat);
      }
      var date = document.createElement('span');
      date.className = 'suggest-date';
      date.textContent = formatDateTime(g.createdAt);
      top.appendChild(date);
      card.appendChild(top);

      var body = document.createElement('p');
      body.className = 'suggest-body';
      body.textContent = g.message;
      card.appendChild(body);

      if (g.reply) {
        var reply = document.createElement('div');
        reply.className = 'suggest-reply';
        reply.appendChild(buildReplyHead(g.replyBy, g.replyRole, '답변', g.repliedAt || g.createdAt));
        var rtext = document.createElement('p');
        rtext.className = 'suggest-reply-text';
        rtext.textContent = g.reply;
        reply.appendChild(rtext);
        card.appendChild(reply);
      }

      listEl.appendChild(card);
    });
  }

  /* =========================================================
     내 정보 확인 화면 — 📸 요즘 근황 사진 올리기
     (졸업 후에도 자기 기록에 근황을 남긴다. 자기 근황만 보임)
     ========================================================= */
  function onUpdateSubmit(e) {
    e.preventDefault();
    var errEl = $('#myupdate-error');
    var yr = myStudentYear || studentYear;
    var stu = findStudent(yr, myStudentId);
    if (!stu) { closeMyInfo(); return; }
    if (!myUpdatePhoto) return showError(errEl, '근황 사진을 먼저 골라 주세요.');
    var capEl = $('#myupdate-caption');
    var caption = capEl ? capEl.value.trim().slice(0, UPDATE_CAPTION_MAX) : '';

    var data = yd(yr);
    var item = {
      id: makeId(),
      year: yr,
      studentId: stu.id,
      classId: stu.classId,
      className: classLabelById(yr, stu.classId),
      name: stu.name,
      photo: myUpdatePhoto,
      caption: caption,
      createdAt: Date.now(),
      reply: '',
      repliedAt: 0
    };
    data.updates.push(item);
    if (!persist()) {
      data.updates.pop();
      return showError(errEl, '저장 공간이 부족해 올리지 못했어요. 사진을 작게 다시 골라 주세요.');
    }

    hideError(errEl);
    myUpdatePhoto = '';
    if (capEl) capEl.value = '';
    renderPhotoBox($('#myupdate-photo-preview'), '', '근황 사진', '📸');
    $('#myupdate-photo-remove').hidden = true;
    renderStudentUpdates();
    toast('근황 사진을 올렸어요! 선생님이 볼 수 있어요 📸');
    if (teacherActive()) renderTeacherArea();
  }

  function renderStudentUpdates() {
    var listEl = $('#my-updates-list');
    var emptyEl = $('#my-updates-empty');
    var countEl = $('#my-updates-count');
    if (!listEl) return;
    var yr = myStudentYear || studentYear;
    var stu = findStudent(yr, myStudentId);
    var mine = stu ? updatesOfStudent(yr, stu.id) : [];
    listEl.textContent = '';
    if (countEl) countEl.textContent = mine.length + '장';
    if (emptyEl) emptyEl.hidden = mine.length > 0;
    if (!mine.length) return;

    mine.forEach(function (u) {
      var card = document.createElement('article');
      card.className = 'update-card my-update-card';
      card.dataset.updateId = u.id;

      var top = document.createElement('div');
      top.className = 'update-card-top';
      var date = document.createElement('span');
      date.className = 'update-date';
      date.textContent = formatDateTime(u.createdAt);
      top.appendChild(date);
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn btn-small btn-ghost update-delete';
      del.textContent = '삭제';
      del.addEventListener('click', function () { askDeleteOwnUpdate(u.id); });
      top.appendChild(del);
      card.appendChild(top);

      var photoBtn = document.createElement('button');
      photoBtn.type = 'button';
      photoBtn.className = 'update-photo-box';
      photoBtn.setAttribute('aria-label', '근황 사진 크게 보기');
      var img = document.createElement('img');
      img.src = u.photo;
      img.alt = u.name + ' 근황 사진';
      img.loading = 'lazy';
      photoBtn.appendChild(img);
      photoBtn.addEventListener('click', function () { openPhotoModal(u.photo, u.name + ' 근황 사진', u.caption || ''); });
      card.appendChild(photoBtn);

      if (u.caption) {
        var cap = document.createElement('p');
        cap.className = 'update-caption';
        cap.textContent = u.caption;
        card.appendChild(cap);
      }

      if (u.reply) {
        var reply = document.createElement('div');
        reply.className = 'suggest-reply update-reply';
        reply.appendChild(buildReplyHead(u.replyBy, u.replyRole, '답글', u.repliedAt || u.createdAt));
        var rtext = document.createElement('p');
        rtext.className = 'suggest-reply-text';
        rtext.textContent = u.reply;
        reply.appendChild(rtext);
        card.appendChild(reply);
      }

      listEl.appendChild(card);
    });
  }

  function askDeleteOwnUpdate(id) {
    var yr = myStudentYear || studentYear;
    var stu = findStudent(yr, myStudentId);
    var list = yd(yr).updates;
    var target = null;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) target = list[i];
    if (!stu || !target || target.studentId !== stu.id) return;
    openConfirm({
      title: '근황 사진 삭제',
      message: '내가 올린 근황 사진을 정말 삭제할까요?\n선생님 답글도 함께 지워지고 되돌릴 수 없어요.',
      okLabel: '삭제하기',
      onOk: function () {
        var data = yd(yr);
        var before = data.updates;
        data.updates = data.updates.filter(function (x) { return x.id !== id; });
        if (!persist()) {
          data.updates = before;
          toast('삭제를 저장하지 못했어요. 다시 시도해 주세요.');
          return;
        }
        renderStudentUpdates();
        if (teacherActive()) renderTeacherArea();
        toast('근황 사진을 삭제했어요.');
      }
    });
  }

  function openPhotoModal(src, alt, caption) {
    $('#photo-modal-img').src = src;
    $('#photo-modal-img').alt = alt || '사진 크게 보기';
    $('#photo-modal-caption').textContent = caption || '';
    $('#photo-modal-caption').hidden = !caption;
    openModal('#photo-modal');
  }

  /* =========================================================
     탭 3: 박대인 선생님(관리자)
     ========================================================= */
  /* ---------- v15: 역할별로 보이는 건의·근황 거르기 ---------- */
  function itemClassId(item, year) {
    if (item.classId) return item.classId;
    var stu = item.studentId ? findStudent(year, item.studentId) : null;
    return stu ? stu.classId : '';
  }
  function adminVisibleSuggestions() {
    var all = suggestionsOfYear(adminYear);
    if (isHomeroom()) {
      all = all.filter(function (g) { return itemClassId(g, adminYear) === homeroomSession.classId; });
    }
    return all;
  }
  function adminVisibleUpdates() {
    var all = updatesOfYear(adminYear);
    if (isHomeroom()) {
      all = all.filter(function (u) { return itemClassId(u, adminYear) === homeroomSession.classId; });
    }
    return all;
  }

  /* ---------- 관리자 학년도 바 (맨 위) ---------- */
  function renderAdminYearBar() {
    var hr = isHomeroom();
    var pills = $('#admin-year-pills');
    if (!pills) return;
    if (!db.years[adminYear]) adminYear = hr ? homeroomSession.year : activeStudentYear();
    if (hr) {
      pills.textContent = '';
    } else {
      renderYearChips(pills, adminYear, pickAdminYear, { counts: true, showDefault: true, addButton: openYearAddModal });
    }

    var defNow = activeStudentYear();
    var note = $('#admin-year-default-note');
    if (note) {
      note.textContent = db.defaultYearExplicit
        ? ('학생 기본 연도: ' + defNow + '년 (선생님이 직접 지정)')
        : ('학생 기본 연도: ' + defNow + '년 (올해 자동)');
    }

    var heading = $('#admin-year-heading');
    if (heading) heading.textContent = adminYear + '년 ' + (hr ? hrLabel() + ' ' : '') + '학생 목록';

    var defBtn = $('#admin-year-default-btn');
    if (defBtn) {
      if (adminYear === defNow) {
        defBtn.textContent = '⭐ ' + adminYear + '년이 학생 기본 연도예요' + (db.defaultYearExplicit ? '' : ' (올해 자동)');
        defBtn.disabled = true;
      } else {
        defBtn.textContent = '⭐ ' + adminYear + '년을 학생 기본 연도로 지정';
        defBtn.disabled = false;
      }
    }

    var ttTitle = $('#admin-tt-title');
    if (ttTitle) ttTitle.textContent = '🗓️ ' + adminYear + '년' + (hr ? ' ' + hrLabel() : '') + ' 주간 체육 시간표 편집';
    var ttHint = $('#admin-tt-hint');
    if (ttHint) {
      ttHint.textContent = hr
        ? '우리 반 칸과 빈 칸만 바꿀 수 있어요. 다른 반이 배정된 칸은 ‘타 반’으로 잠겨 있어요.'
        : '칸을 누르고 체육 수업이 있는 반을 고르면 바로 저장돼요. 빈칸은 ‘수업 없음’이에요.';
    }
    var classTitle = $('#admin-class-list-title');
    if (classTitle) classTitle.textContent = '📋 ' + adminYear + '년 반 목록';
    var addClassYear = $('#add-class-year-note');
    if (addClassYear) addClassYear.textContent = adminYear + '년에 반을 추가해요';

    var suggestTitle = $('#admin-suggest-title');
    if (suggestTitle) suggestTitle.textContent = '💬 ' + adminYear + '년' + (hr ? ' ' + hrLabel() : '') + ' 건의사항';

    var updatesTitle = $('#admin-updates-title');
    if (updatesTitle) updatesTitle.textContent = '📸 ' + adminYear + '년' + (hr ? ' ' + hrLabel() : '') + ' 근황 소식';

    var unread = adminVisibleSuggestions().filter(function (g) { return !g.read; }).length;
    var badge = $('#admin-suggest-count');
    if (badge) {
      badge.textContent = String(unread);
      badge.hidden = unread === 0;
    }
    var suggestBtn = $('[data-admin-view="suggest"]');
    if (suggestBtn) suggestBtn.setAttribute('aria-label', adminYear + '년 건의사항, 미확인 ' + unread + '건');

    var updateCount = adminVisibleUpdates().length;
    var updateBadge = $('#admin-update-count');
    if (updateBadge) {
      updateBadge.textContent = String(updateCount);
      updateBadge.hidden = updateCount === 0;
    }
    var updatesBtn = $('[data-admin-view="updates"]');
    if (updatesBtn) updatesBtn.setAttribute('aria-label', adminYear + '년 근황 소식, ' + updateCount + '건');
  }

  function pickAdminYear(y) {
    if (isHomeroom()) return;
    if (!db.years[y]) ensureYear(y);
    if (adminYear === y) return;
    adminYear = y;
    adminFilter = 'all';
    revealedIds = {};
    closeModal('#detail-modal');
    closeModal('#edit-modal');
    closeModal('#tt-picker-modal');
    ttPicker = null;
    renderTeacherArea();
    toast(y + '년 학년도로 보는 중');
  }

  function setAdminDefaultYear() {
    if (isHomeroom()) return;
    if (adminYear === activeStudentYear()) return;
    var beforeActive = String(db.activeYear);
    var beforeExplicit = db.defaultYearExplicit;
    db.activeYear = adminYear;
    db.defaultYearExplicit = true;
    if (!persist()) {
      db.activeYear = beforeActive;
      db.defaultYearExplicit = beforeExplicit;
      toast('저장하지 못했어요. 다시 시도해 주세요.');
      return;
    }
    // 학생 화면의 기준 학년도도 새 기본 연도로 맞춘다
    refreshClassUIs();
    renderAdminYearBar();
    toast(adminYear + '년을 학생 기본 연도로 정했어요. ⭐');
  }

  function openYearAddModal() {
    if (isHomeroom()) return;
    $('#year-add-input').value = '';
    hideError($('#year-add-error'));
    openModal('#year-add-modal');
    setTimeout(function () {
      var inp = $('#year-add-input');
      if (inp) inp.focus();
    }, 60);
  }

  function onYearAddSubmit(e) {
    e.preventDefault();
    if (isHomeroom()) return;
    var errEl = $('#year-add-error');
    var raw = $('#year-add-input').value.replace(/\D/g, '');
    if (!/^\d{4}$/.test(raw)) return showError(errEl, '연도는 숫자 4자리로 입력해 주세요. 예) 2028');
    var yNum = parseInt(raw, 10);
    if (yNum < MIN_YEAR || yNum > MAX_YEAR) return showError(errEl, MIN_YEAR + '~' + MAX_YEAR + ' 사이 연도를 입력해 주세요.');
    var y = String(yNum);
    var existed = !!db.years[y];
    ensureYear(y);
    if (!persist()) {
      if (!existed) delete db.years[y];
      return showError(errEl, '저장하지 못했어요. 다시 시도해 주세요.');
    }
    hideError(errEl);
    closeModal('#year-add-modal');
    adminYear = y;
    adminFilter = 'all';
    revealedIds = {};
    renderTeacherArea();
    toast(existed ? y + '년 학년도로 이동했어요.' : y + '년 학년도를 추가했어요! 🎉');
  }

  /* ---------- v16 로그인 카드: 반 버튼 → 암호 입력 → 우리 반 입장 ---------- */
  /* 담임 선생님은 기본 학년도(올해)의 반 버튼을 누르고 그 반 비밀번호를 입력해 입장한다. */
  function paintHomeroomClassButtons() {
    var grid = $('#hr-class-grid');
    if (!grid) return;
    var unsetNote = $('#hr-unset-note');
    if (unsetNote) { unsetNote.hidden = true; unsetNote.textContent = ''; }
    var year = activeStudentYear();
    var note = $('#hr-login-year-note');
    if (note) note.textContent = year + '년 학년도';
    grid.textContent = '';
    var classes = sortedClasses(year);
    if (!classes.length) {
      var empty = document.createElement('p');
      empty.className = 'hint hr-class-empty';
      empty.textContent = '등록된 반이 없어요.';
      grid.appendChild(empty);
      return;
    }
    classes.forEach(function (c) {
      var rec = homeroomRecord(year, c.id);
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'picker-item hr-class-btn ' + (rec ? 'is-set' : 'is-unset');
      btn.dataset.classId = c.id;
      btn.setAttribute('aria-label', classLabel(c) + ' 담임 로그인 — ' + (rec ? '비밀번호 설정됨' : '비밀번호 미설정'));

      var label = document.createElement('span');
      label.className = 'hr-class-btn-label';
      label.textContent = classLabel(c);
      btn.appendChild(label);

      var status = document.createElement('span');
      status.className = 'hr-class-btn-status ' + (rec ? 'is-set' : 'is-unset');
      status.textContent = rec ? '🔒 비밀번호 설정됨' : '비밀번호 미설정';
      btn.appendChild(status);

      btn.addEventListener('click', function () { onHomeroomClassButton(c.id); });
      grid.appendChild(btn);
    });
  }

  /* 반 버튼을 눌렀을 때: 미설정 반은 친절 안내, 설정된 반은 암호 입력 모달 */
  function onHomeroomClassButton(classId) {
    var year = activeStudentYear();
    var c = findClass(year, classId);
    if (!c) return;
    var rec = homeroomRecord(year, classId);
    var unsetNote = $('#hr-unset-note');
    if (!rec) {
      if (unsetNote) {
        unsetNote.textContent = classLabel(c) + '은 아직 담임 선생님 비밀번호가 설정되지 않았어요. 박대인 선생님(총괄)께 요청해 주세요.';
        unsetNote.hidden = false;
      }
      return;
    }
    if (unsetNote) unsetNote.hidden = true;
    openHomeroomLoginModal(year, classId);
  }

  function openHomeroomLoginModal(year, classId) {
    hrLoginYearVal = year;
    hrLoginClassId = classId;
    var nm = homeroomTeacherName(year, classId);
    $('#hr-login-title').textContent = classLabelById(year, classId) + ' 담임 로그인';
    var sub = $('#hr-login-sub');
    if (sub) sub.textContent = nm
      ? (nm + ' 선생님 · 우리 반 학생만 보고 관리할 수 있어요.')
      : '우리 반 학생만 보고 관리할 수 있어요.';
    $('#hr-login-pin').value = '';
    hideError($('#hr-login-error'));
    openModal('#hr-login-modal');
    setTimeout(function () {
      var pin = $('#hr-login-pin');
      if (pin) { try { pin.focus(); } catch (e) { /* ignore */ } }
    }, 40);
  }

  function renderTeacherRoleBanner() {
    var banner = $('#teacher-role-banner');
    if (!banner) return;
    if (!teacherActive()) { banner.hidden = true; return; }
    banner.hidden = false;
    var backHrBtn = $('#admin-back-homeroom-btn');
    if (backHrBtn) backHrBtn.hidden = isHomeroom();
    var badge = $('#teacher-role-badge');
    var sub = $('#teacher-role-sub');
    if (isHomeroom()) {
      var yr = homeroomSession.year;
      var cid = homeroomSession.classId;
      var nm = homeroomTeacherName(yr, cid);
      banner.classList.add('is-homeroom');
      if (badge) badge.textContent = classLabelById(yr, cid) + ' 담임';
      if (sub) sub.textContent = nm ? (nm + ' 선생님 · 우리 반만 보고 관리해요') : '우리 반만 보고 관리할 수 있어요';
    } else {
      banner.classList.remove('is-homeroom');
      if (badge) badge.textContent = '총괄 관리자';
      if (sub) sub.textContent = '박대인 선생님 · 전체 학년도와 모든 반을 관리해요';
    }
  }

  function renderTeacherArea() {
    var active = teacherActive();
    $('#teacher-login-card').hidden = active;
    $('#teacher-app').hidden = !active;
    if (!active) {
      paintHomeroomClassButtons();
      return;
    }

    var hr = isHomeroom();
    if (hr) {
      if (!db.years[homeroomSession.year]) { teacherLogout(); return; }
      adminYear = homeroomSession.year;
      adminFilter = homeroomSession.classId;
      if (adminView === 'settings') adminView = 'faces';
    }

    renderTeacherRoleBanner();
    // v17: 담임 화면은 로그아웃 버튼을 '← 반 선택'으로 바꿔 반 버튼 화면으로 돌아가는 느낌을 준다. (총괄은 '로그아웃' 유지)
    var logoutBtn = $('#teacher-logout-btn');
    if (logoutBtn) {
      logoutBtn.textContent = hr ? '← 반 선택' : '로그아웃';
      logoutBtn.setAttribute('aria-label', hr ? '반 선택 화면으로 돌아가기 (로그아웃)' : '선생님 로그아웃');
      logoutBtn.classList.toggle('is-back', hr);
    }
    var settingsBtn = $('.seg-btn[data-admin-view="settings"]');
    if (settingsBtn) settingsBtn.hidden = hr;
    var yearCard = $('#admin-year-card');
    if (yearCard) yearCard.hidden = hr;

    $$('.seg-btn[data-admin-view]').forEach(function (b) {
      var on = b.dataset.adminView === adminView;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $('#admin-view-faces').hidden = adminView !== 'faces';
    $('#admin-view-timetable').hidden = adminView !== 'timetable';
    $('#admin-view-suggest').hidden = adminView !== 'suggest';
    $('#admin-view-updates').hidden = adminView !== 'updates';
    $('#admin-view-settings').hidden = adminView !== 'settings';
    // v19: 얼굴·이름 외 서브탭이면 상단에 '← 이전 화면' 버튼을 보여 준다
    var subBackBtn = $('#admin-sub-back-btn');
    if (subBackBtn) subBackBtn.hidden = adminView === 'faces';
    renderAdminYearBar();
    renderTodayCards();

    if (adminView === 'faces') {
      renderAdminFilter();
      renderStudentGrid();
    } else if (adminView === 'timetable') {
      renderAdminTimetable();
    } else if (adminView === 'suggest') {
      renderAdminSuggestions();
    } else if (adminView === 'updates') {
      renderAdminUpdates();
    } else {
      renderClassManageList();
      renderHomeroomManageList();
      hideError($('#add-class-error'));
      hideError($('#change-pin-error'));
    }
  }

  function onTeacherLogin(e) {
    e.preventDefault();
    var errEl = $('#teacher-login-error');
    var pin = $('#teacher-pin').value.trim();
    if (!pin) return showError(errEl, '관리자 비밀번호를 입력해 주세요.');
    verifyAdminPin(pin).then(function (ok) {
      if (!ok) return showError(errEl, '비밀번호가 맞지 않아요. 다시 입력해 주세요.');

      hideError(errEl);
      $('#teacher-pin').value = '';
      adminLoggedIn = true;
      saveAdminRemember(db.adminPinHash);
      // 총괄로 로그인하면 이 기기의 담임 로그인은 해제한다.
      homeroomSession = null;
      writeHomeroomRemember(null);
      adminView = 'faces';
      adminYear = activeStudentYear();
      adminFilter = 'all';
      revealedIds = {};
      setMemorizeMode(false);
      renderTeacherArea();
      replaceHistoryState();
      maybeAutoEveningAdmin();
    });
  }

  function onHomeroomLogin(e) {
    e.preventDefault();
    var errEl = $('#hr-login-error');
    var year = hrLoginYearVal || activeStudentYear();
    var classId = hrLoginClassId || '';
    var pin = $('#hr-login-pin').value.trim();

    if (!classId || !findClass(year, classId)) return showError(errEl, '우리 반을 다시 선택해 주세요.');
    if (!pin) return showError(errEl, '담임 비밀번호를 입력해 주세요.');
    var rec = homeroomRecord(year, classId);
    if (!rec) {
      return showError(errEl, '아직 담임 선생님 비밀번호가 설정되지 않았어요. 박대인 선생님(총괄)께 요청해 주세요.');
    }
    verifyHomeroomPin(year, classId, pin).then(function (res) {
      if (!res.ok) {
        if (res.reason === 'unset') return showError(errEl, '아직 담임 선생님 비밀번호가 설정되지 않았어요. 박대인 선생님(총괄)께 요청해 주세요.');
        return showError(errEl, '담임 비밀번호가 맞지 않아요. 다시 입력해 주세요.');
      }
      var recNow = homeroomRecord(year, classId);
      if (!recNow || recNow.pinHash !== res.hash) {
        return showError(errEl, '담임 비밀번호가 바뀌었어요. 다시 입력해 주세요.');
      }
      hideError(errEl);
      $('#hr-login-pin').value = '';
      closeModal('#hr-login-modal');
      hrLoginClassId = null;
      hrLoginYearVal = null;
      adminLoggedIn = false;
      saveAdminRemember('');
      homeroomSession = { year: year, classId: classId, pinHash: res.hash };
      writeHomeroomRemember(homeroomSession);
      adminView = 'faces';
      adminYear = year;
      adminFilter = classId;
      revealedIds = {};
      setMemorizeMode(false);
      renderTeacherArea();
      replaceHistoryState();
      maybeAutoEveningAdmin();
    });
  }

  function teacherLogout() {
    adminLoggedIn = false;
    saveAdminRemember('');
    homeroomSession = null;
    writeHomeroomRemember(null);
    revealedIds = {};
    setMemorizeMode(false);
    closeModal('#detail-modal');
    closeModal('#edit-modal');
    closeModal('#tt-picker-modal');
    ttPicker = null;
    renderTeacherArea();
    replaceHistoryState();
  }

  /* v17: 총괄이 특정 반을 보고 있을 때만 학생 목록 위에 큰 '← 전체 보기 (뒤로가기)' 버튼을 보여 준다. */
  function renderAdminBackAllButton() {
    var btn = $('#admin-back-all-btn');
    if (!btn) return;
    var show = !isHomeroom() && adminFilter !== 'all' && !!findClass(adminYear, adminFilter);
    btn.hidden = !show;
    if (show) {
      btn.setAttribute('aria-label', classLabelById(adminYear, adminFilter) + '에서 전체 학생 목록으로 돌아가기');
    } else {
      btn.removeAttribute('aria-label');
    }
  }

  function renderAdminFilter() {
    var box = $('#admin-class-filter');
    if (!box) return;
    box.textContent = '';
    renderAdminBackAllButton();

    if (isHomeroom()) {
      // 담임 선생님은 자기 반만 볼 수 있어 다른 반 칩은 그리지 않는다.
      adminFilter = homeroomSession.classId;
      var myBtn = document.createElement('button');
      myBtn.type = 'button';
      myBtn.className = 'chip is-active';
      myBtn.setAttribute('aria-pressed', 'true');
      myBtn.dataset.classId = homeroomSession.classId;
      myBtn.textContent = hrLabel();
      var myCnt = document.createElement('span');
      myCnt.className = 'chip-count';
      myCnt.textContent = String(studentsInClass(adminYear, homeroomSession.classId).length);
      myBtn.appendChild(myCnt);
      box.appendChild(myBtn);
      var only = document.createElement('span');
      only.className = 'homeroom-only-note';
      only.textContent = '우리 반만 보여요';
      box.appendChild(only);
      return;
    }

    if (adminFilter !== 'all' && !findClass(adminYear, adminFilter)) adminFilter = 'all';

    var all = document.createElement('button');
    all.type = 'button';
    all.className = 'chip' + (adminFilter === 'all' ? ' is-active' : '');
    all.setAttribute('aria-pressed', adminFilter === 'all' ? 'true' : 'false');
    all.dataset.classId = 'all';
    all.textContent = '전체';
    var allCount = document.createElement('span');
    allCount.className = 'chip-count';
    allCount.textContent = String(yd(adminYear).students.length);
    all.appendChild(allCount);
    all.addEventListener('click', function () { pickAdminFilter('all'); });
    box.appendChild(all);

    sortedClasses(adminYear).forEach(function (c) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip' + (adminFilter === c.id ? ' is-active' : '');
      btn.setAttribute('aria-pressed', adminFilter === c.id ? 'true' : 'false');
      btn.dataset.classId = c.id;
      btn.textContent = classLabel(c);
      var cnt = document.createElement('span');
      cnt.className = 'chip-count';
      cnt.textContent = String(studentsInClass(adminYear, c.id).length);
      btn.appendChild(cnt);
      btn.addEventListener('click', function () { pickAdminFilter(c.id); });
      box.appendChild(btn);
    });
  }

  /* v19: 관리자 서브탭 상단 '← 이전 화면' — 직전에 보던 서브탭(없으면 얼굴·이름)으로 돌아간다 */
  function onAdminSubBackClick() {
    if (adminView === 'faces') return;
    var target = (adminSubPrev && adminSubPrev !== adminView && ADMIN_VIEW_IDS.indexOf(adminSubPrev) >= 0) ? adminSubPrev : 'faces';
    if (isHomeroom() && target === 'settings') target = 'faces';
    if (target === adminView) target = 'faces';
    adminSubPrev = adminView;
    adminView = target;
    renderTeacherArea();
    navigateHistoryTo(captureNavState());
  }

  function pickAdminFilter(id) {
    if (isHomeroom()) return;
    if (adminFilter === id) return;
    adminFilter = id;
    revealedIds = {};
    renderAdminFilter();
    renderStudentGrid();
    if (navPopping) return;
    if (id === 'all') navigateHistoryTo(captureNavState());
    else pushHistoryState(captureNavState());
  }

  function getFilteredStudents() {
    var allStudents = yd(adminYear).students;
    var list;
    if (isHomeroom()) {
      list = allStudents.filter(function (s) { return s.classId === homeroomSession.classId; });
    } else {
      list = adminFilter === 'all'
        ? allStudents.slice()
        : allStudents.filter(function (s) { return s.classId === adminFilter; });
    }

    var order = {};
    sortedClasses(adminYear).forEach(function (c, i) { order[c.id] = i; });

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
    var filterLabel = isHomeroom()
      ? hrLabel() + ' · '
      : (adminFilter === 'all' ? '' : classLabelById(adminYear, adminFilter) + ' · ');
    if (countEl) countEl.textContent = adminYear + '년 · ' + filterLabel + '학생 ' + list.length + '명';

    grid.textContent = '';
    if (!list.length) {
      empty.hidden = false;
      if (isHomeroom()) {
        $('.empty-text', empty).textContent = adminYear + '년 ' + hrLabel() + '에 등록된 학생이 없어요.';
      } else {
        $('.empty-text', empty).textContent = adminFilter === 'all'
          ? adminYear + '년에는 아직 등록된 학생이 없어요. 학생들이 ‘내 정보 등록’ 탭에서 등록하면 여기에 사진과 이름이 나타나요. (학생 등록은 학생 기본 연도에 자동 저장돼요)'
          : adminYear + '년 ' + filterLabel + '에 등록된 학생이 없어요.';
      }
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
        tag.textContent = classLabelById(adminYear, stu.classId);
        card.appendChild(tag);
      }

      // SNS · 카톡 ID 는 적어 둔 학생만 조용히 보여 주고, 이름 외우기 모드에서는 힌트가 되지 않게 숨긴다.
      if (stu.sns && !memorizeMode) {
        var snsTag = document.createElement('div');
        snsTag.className = 'student-sns-tag';
        snsTag.textContent = '💬 ' + stu.sns;
        card.appendChild(snsTag);
      }

      card.addEventListener('click', function () { onStudentCardClick(stu.id); });
      grid.appendChild(card);
    });
  }

  function onStudentCardClick(id) {
    var stu = findStudent(adminYear, id);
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
    if (teacherActive() && adminView === 'faces') renderStudentGrid();
  }

  /* ---------- 학생 상세 ---------- */
  function canManageStudent(stu) {
    if (!stu) return false;
    if (isHomeroom()) return stu.classId === homeroomSession.classId;
    return true;
  }

  function fillDetailDom(id) {
    var stu = findStudent(adminYear, id);
    if (!stu) return null;
    detailStudentId = id;
    $('#detail-class').textContent = adminYear + '년 · ' + classLabelById(adminYear, stu.classId);
    $('#detail-name').textContent = stu.name;
    $('#detail-phone').textContent = stu.phone || '입력하지 않았어요';
    $('#detail-address').textContent = stu.address || '입력하지 않았어요';
    $('#detail-sns').textContent = stu.sns || '입력하지 않았어요';
    renderPhotoBox($('#detail-photo-box'), stu.photo, stu.name + ' 사진', '🙂');
    return stu;
  }

  function openDetail(id) {
    var stu = findStudent(adminYear, id);
    if (!stu) return;
    if (isHomeroom() && !canManageStudent(stu)) { toast('담임 선생님은 우리 반 학생만 볼 수 있어요.'); return; }
    fillDetailDom(id);
    openModal('#detail-modal');
  }

  function askDeleteStudent(id) {
    var stu = findStudent(adminYear, id);
    if (!stu) return;
    if (isHomeroom() && !canManageStudent(stu)) { toast('담임 선생님은 우리 반 학생만 삭제할 수 있어요.'); return; }
    openConfirm({
      title: '학생 정보 삭제',
      message: '‘' + adminYear + '년 ' + stu.name + '’ 학생의 정보를 정말 삭제할까요?\n사진과 연락처가 함께 지워지고 되돌릴 수 없어요.',
      okLabel: '삭제하기',
      onOk: function () {
        var data = yd(adminYear);
        var before = data.students;
        data.students = data.students.filter(function (s) { return s.id !== id; });
        if (!persist()) {
          data.students = before;
          toast('삭제를 저장하지 못했어요. 다시 시도해 주세요.');
          return;
        }
        closeModal('#detail-modal');
        delete revealedIds[id];
        if (myStudentId === id) closeMyInfo();
        renderAdminYearBar();
        renderAdminFilter();
        renderStudentGrid();
        renderClassManageList();
        renderAdminSuggestions();
        toast('학생 정보를 삭제했어요.');
      }
    });
  }

  function openAdminEdit(id) {
    var stu = findStudent(adminYear, id);
    if (!stu) return;
    if (isHomeroom() && !canManageStudent(stu)) { toast('담임 선생님은 우리 반 학생만 수정할 수 있어요.'); return; }
    editStudentId = id;
    editPhoto = stu.photo || '';
    editPhotoChanged = false;

    renderPhotoBox($('#edit-photo-preview'), editPhoto, stu.name + ' 사진', '🙂');
    $('#edit-photo-remove').hidden = !editPhoto;
    $('#edit-name').value = stu.name;
    populateEditClassSelect();
    $('#edit-class').value = isHomeroom() ? homeroomSession.classId : stu.classId;
    var lockNote = $('#edit-class-lock-note');
    if (lockNote) lockNote.hidden = !isHomeroom();
    $('#edit-phone').value = stu.phone;
    $('#edit-address').value = stu.address;
    $('#edit-sns').value = stu.sns || '';
    $('#edit-pin').value = '';
    hideError($('#edit-error'));

    closeModal('#detail-modal');
    openModal('#edit-modal');
  }

  function onEditSubmit(e) {
    e.preventDefault();
    var stu = findStudent(adminYear, editStudentId);
    if (!stu) { closeModal('#edit-modal'); return; }
    var errEl = $('#edit-error');
    var name = $('#edit-name').value.trim().replace(/\s+/g, ' ');
    var classId = isHomeroom() ? homeroomSession.classId : $('#edit-class').value;
    var phone = $('#edit-phone').value.trim();
    var address = $('#edit-address').value.trim();
    var sns = $('#edit-sns').value.trim().slice(0, 100);
    var pin = $('#edit-pin').value.trim();
    var data = yd(adminYear);

    if (isHomeroom() && !canManageStudent(stu)) return showError(errEl, '담임 선생님은 우리 반 학생만 수정할 수 있어요.');
    if (!name) return showError(errEl, '이름을 입력해 주세요.');
    if (!findClass(adminYear, classId)) return showError(errEl, '반을 선택해 주세요.');
    var dup = data.students.some(function (s) {
      return s.id !== stu.id && s.classId === classId && s.name === name;
    });
    if (dup) return showError(errEl, '그 반에 같은 이름이 이미 있어요.');
    if (pin && !/^\d{4}$/.test(pin)) return showError(errEl, '새 비밀번호는 숫자 4자리로 입력해 주세요.');

    var adminPinSalt = pin ? newSalt() : '';
    (pin ? hashPin(pin, adminPinSalt) : Promise.resolve('')).then(function (pinHashed) {
      var backup = { name: stu.name, classId: stu.classId, phone: stu.phone, address: stu.address, sns: stu.sns, pin: stu.pin, pinHash: stu.pinHash, pinSalt: stu.pinSalt, photo: stu.photo, updatedAt: stu.updatedAt };
      stu.name = name;
      stu.classId = classId;
      stu.phone = phone;
      stu.address = address;
      stu.sns = sns;
      if (pin) {
        if (pinHashed) { stu.pin = ''; stu.pinHash = pinHashed; stu.pinSalt = adminPinSalt; }
        else { stu.pin = pin; stu.pinHash = ''; stu.pinSalt = ''; }
      }
      if (editPhotoChanged) stu.photo = editPhoto;
      stu.updatedAt = Date.now();

      if (!persist()) {
        Object.assign(stu, backup);
        return showError(errEl, '저장 공간이 부족해 저장하지 못했어요. 사진을 줄여서 다시 시도해 주세요.');
      }

      closeModal('#edit-modal');
      renderAdminYearBar();
      renderAdminFilter();
      renderStudentGrid();
      renderClassManageList();
      renderAdminSuggestions();
      if (myStudentId === stu.id) renderMyInfoView();
      toast('수정 완료! 학생 정보가 바뀌었어요 ✨');
    });
  }

  /* ---------- 반 설정 관리 ---------- */
  function onAddClassSubmit(e) {
    e.preventDefault();
    if (isHomeroom()) return;
    var errEl = $('#add-class-error');
    var grade = parseInt($('#add-grade').value, 10);
    var classNoRaw = $('#add-class-no').value.trim();
    var classNo = parseInt(classNoRaw, 10);
    var data = yd(adminYear);

    if (!Number.isInteger(grade) || grade < 1 || grade > 6) return showError(errEl, '학년을 선택해 주세요.');
    if (!/^\d+$/.test(classNoRaw) || classNo < 1 || classNo > 30) return showError(errEl, '반 번호는 1~30 사이 숫자로 입력해 주세요.');

    var id = grade + '-' + classNo;
    if (findClass(adminYear, id)) return showError(errEl, adminYear + '년에는 ' + grade + '학년 ' + classNo + '반이 이미 있어요.');

    data.classes.push({ id: id, grade: grade, classNo: classNo });
    if (!persist()) {
      data.classes.pop();
      return showError(errEl, '저장하지 못했어요. 다시 시도해 주세요.');
    }

    hideError(errEl);
    $('#add-class-no').value = '';
    refreshClassUIs();
    toast(adminYear + '년에 ' + grade + '학년 ' + classNo + '반을 추가했어요! 🎉');
  }

  function renderClassManageList() {
    var ul = $('#class-manage-list');
    if (!ul) return;
    ul.textContent = '';
    var classes = sortedClasses(adminYear);
    if (!classes.length) {
      var emptyLi = document.createElement('li');
      emptyLi.className = 'class-empty';
      emptyLi.textContent = '등록된 반이 없어요. 위에서 반을 추가해 주세요.';
      ul.appendChild(emptyLi);
      return;
    }
    classes.forEach(function (c) {
      var count = studentsInClass(adminYear, c.id).length;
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
    if (isHomeroom()) return;
    var c = findClass(adminYear, id);
    if (!c) return;
    var count = studentsInClass(adminYear, id).length;
    if (count > 0) {
      toast('학생 ' + count + '명이 등록된 반은 삭제할 수 없어요.\n학생을 다른 반으로 옮기거나 삭제한 뒤 다시 시도해 주세요.');
      return;
    }
    openConfirm({
      title: '반 삭제',
      message: '‘' + adminYear + '년 ' + classLabel(c) + '’ 반을 삭제할까요?\n이 반 담임 선생님 계정도 함께 해제돼요.',
      okLabel: '삭제하기',
      onOk: function () {
        var data = yd(adminYear);
        var beforeClasses = data.classes;
        var beforeHp = data.homeroomPins ? JSON.parse(JSON.stringify(data.homeroomPins)) : null;
        data.classes = data.classes.filter(function (x) { return x.id !== id; });
        if (data.homeroomPins) delete data.homeroomPins[id];
        DAYS.forEach(function (d) {
          var arr = data.timetable[d.key] || [];
          for (var p = 0; p < arr.length; p++) if (arr[p] === id) arr[p] = '';
        });
        if (!persist()) {
          data.classes = beforeClasses;
          if (beforeHp) data.homeroomPins = beforeHp;
          toast('삭제를 저장하지 못했어요. 다시 시도해 주세요.');
          return;
        }
        if (adminFilter === id) adminFilter = 'all';
        if (ttClassId === id) { ttClassId = null; persistTtClass(); }
        refreshClassUIs();
        toast(classLabel(c) + ' 반을 삭제했어요.');
      }
    });
  }

  /* ---------- v15: 총괄 — 담임 선생님 계정 관리 ---------- */
  function renderHomeroomManageList() {
    var ul = $('#homeroom-manage-list');
    if (!ul) return;
    // v19: 재렌더 중 성함·비번 입력칸의 포커스·커서·스크롤 위치 보존
    var editFocus = captureEditFocus(ul);
    var editScrollX = window.scrollX, editScrollY = window.scrollY;
    ul.textContent = '';
    var note = $('#homeroom-admin-year-note');
    if (note) note.textContent = adminYear + '년';
    var classes = sortedClasses(adminYear);
    if (!classes.length) {
      var emptyLi = document.createElement('li');
      emptyLi.className = 'class-empty';
      emptyLi.textContent = '등록된 반이 없어요. 위에서 반을 추가해 주세요.';
      ul.appendChild(emptyLi);
      finishEditRestore(editFocus, editScrollX, editScrollY);
      return;
    }
    classes.forEach(function (c) {
      var rec = homeroomRecord(adminYear, c.id);
      var li = document.createElement('li');
      li.className = 'homeroom-item' + (rec ? ' is-set' : '');
      li.dataset.classId = c.id;

      var head = document.createElement('div');
      head.className = 'homeroom-item-head';
      var nm = document.createElement('div');
      nm.className = 'class-item-name';
      nm.textContent = classLabel(c);
      var status = document.createElement('span');
      status.className = 'homeroom-status ' + (rec ? 'is-set' : 'is-unset');
      status.textContent = rec ? '설정됨' : '미설정';
      head.appendChild(nm);
      head.appendChild(status);
      li.appendChild(head);

      var nameField = document.createElement('div');
      nameField.className = 'field homeroom-field';
      var nlab = document.createElement('label');
      nlab.className = 'label';
      nlab.setAttribute('for', 'hr-name-' + c.id);
      nlab.textContent = '담임 성함 (선택)';
      var ninp = document.createElement('input');
      ninp.id = 'hr-name-' + c.id;
      ninp.className = 'input';
      ninp.type = 'text';
      ninp.maxLength = 20;
      ninp.placeholder = '예) 김민수';
      ninp.autocomplete = 'off';
      ninp.value = draftValueFor('hr-name-' + c.id, rec && rec.name ? rec.name : '');
      nameField.appendChild(nlab);
      nameField.appendChild(ninp);
      li.appendChild(nameField);

      var pinField = document.createElement('div');
      pinField.className = 'field homeroom-field';
      var plab = document.createElement('label');
      plab.className = 'label';
      plab.setAttribute('for', 'hr-pin-' + c.id);
      plab.textContent = rec ? '새 담임 비밀번호 (바꿀 때만 입력 · 숫자 4~8자리)' : '담임 비밀번호 (숫자 4~8자리)';
      var pinp = document.createElement('input');
      pinp.id = 'hr-pin-' + c.id;
      pinp.className = 'input input-pin';
      pinp.type = 'password';
      pinp.inputMode = 'numeric';
      pinp.maxLength = 8;
      pinp.placeholder = '••••';
      pinp.autocomplete = 'new-password';
      pinp.value = draftValueFor('hr-pin-' + c.id, '');
      pinp.addEventListener('input', function () {
        pinp.value = pinp.value.replace(/\D/g, '').slice(0, 8);
      });
      pinField.appendChild(plab);
      pinField.appendChild(pinp);
      li.appendChild(pinField);

      var err = document.createElement('p');
      err.className = 'form-error';
      err.id = 'hr-err-' + c.id;
      err.setAttribute('role', 'alert');
      err.hidden = true;
      li.appendChild(err);

      var actions = document.createElement('div');
      actions.className = 'row-actions homeroom-item-actions';
      var save = document.createElement('button');
      save.type = 'button';
      save.className = 'btn btn-primary btn-small';
      save.textContent = rec ? '저장 변경' : '저장';
      save.setAttribute('aria-label', classLabel(c) + ' 담임 계정 저장');
      save.addEventListener('click', function () { saveHomeroomAccount(c.id); });
      actions.appendChild(save);
      if (rec) {
        var clear = document.createElement('button');
        clear.type = 'button';
        clear.className = 'btn btn-small btn-danger-soft';
        clear.textContent = '해제';
        clear.setAttribute('aria-label', classLabel(c) + ' 담임 비밀번호 해제');
        clear.addEventListener('click', function () { askClearHomeroomAccount(c.id); });
        actions.appendChild(clear);
      }
      li.appendChild(actions);
      ul.appendChild(li);
    });
    finishEditRestore(editFocus, editScrollX, editScrollY);
  }

  function saveHomeroomAccount(classId) {
    if (isHomeroom()) return;
    var c = findClass(adminYear, classId);
    if (!c) return;
    var errEl = document.getElementById('hr-err-' + classId);
    var nameInput = document.getElementById('hr-name-' + classId);
    var pinInput = document.getElementById('hr-pin-' + classId);
    var name = (nameInput ? nameInput.value : '').replace(/\s*선생님\s*$/, '').trim().replace(/\s+/g, ' ').slice(0, 20);
    var pin = (pinInput ? pinInput.value : '').trim();
    var rec = homeroomRecord(adminYear, classId);
    if (!pin && !rec) return showError(errEl, '담임 비밀번호를 숫자 4~8자리로 입력해 주세요.');
    if (pin && !/^\d{4,8}$/.test(pin)) return showError(errEl, '담임 비밀번호는 숫자 4~8자리로 정해 주세요.');

    function apply(pinHash) {
      var data = yd(adminYear);
      var before = data.homeroomPins ? JSON.parse(JSON.stringify(data.homeroomPins)) : null;
      if (!data.homeroomPins) data.homeroomPins = {};
      data.homeroomPins[classId] = { name: name, pinHash: pinHash, updatedAt: Date.now() };
      if (!persist()) {
        if (before) data.homeroomPins = before; else delete data.homeroomPins[classId];
        return showError(errEl, '저장하지 못했어요. 다시 시도해 주세요.');
      }
      hideError(errEl);
      clearDraft('hr-name-' + classId);
      clearDraft('hr-pin-' + classId);
      renderHomeroomManageList();
      toast(classLabel(c) + ' 담임 계정을 저장했어요. 🔐');
      syncHomeroomRemember();
    }

    if (pin) {
      hashPin(pin, homeroomPinSalt(adminYear, classId)).then(function (h) {
        if (!h) return showError(errEl, '비밀번호를 처리하지 못했어요. 다시 시도해 주세요.');
        apply(h);
      });
    } else {
      apply(rec.pinHash);
    }
  }

  function askClearHomeroomAccount(classId) {
    if (isHomeroom()) return;
    var c = findClass(adminYear, classId);
    if (!c) return;
    if (!homeroomRecord(adminYear, classId)) return;
    openConfirm({
      title: '담임 선생님 비밀번호 해제',
      message: '‘' + adminYear + '년 ' + classLabel(c) + '’ 담임 선생님 비밀번호를 해제할까요?\n이 반 담임 선생님은 더 이상 로그인할 수 없어요.',
      okLabel: '해제하기',
      onOk: function () {
        var data = yd(adminYear);
        var before = data.homeroomPins ? JSON.parse(JSON.stringify(data.homeroomPins)) : null;
        if (data.homeroomPins) delete data.homeroomPins[classId];
        if (!persist()) {
          if (before) data.homeroomPins = before;
          toast('해제를 저장하지 못했어요. 다시 시도해 주세요.');
          return;
        }
        clearDraft('hr-name-' + classId);
        clearDraft('hr-pin-' + classId);
        renderHomeroomManageList();
        syncHomeroomRemember();
        toast(classLabel(c) + ' 담임 비밀번호를 해제했어요.');
      }
    });
  }

  /* ---------- 관리자: 건의사항 확인·답변 ---------- */
  function renderAdminSuggestions() {
    var listEl = $('#admin-suggest-list');
    var emptyEl = $('#admin-suggest-empty');
    if (!listEl) return;
    var hr = isHomeroom();
    var all = adminVisibleSuggestions();
    var unread = all.filter(function (g) { return !g.read; }).length;
    var replied = all.filter(function (g) { return !!g.reply; }).length;

    var summary = $('#admin-suggest-summary');
    if (summary) {
      summary.textContent = adminYear + '년 · ' + (hr ? hrLabel() + ' · ' : '') + '전체 ' + all.length + '건 · 미확인 ' + unread + '건 · 답변 완료 ' + replied + '건';
    }
    var title = $('#admin-suggest-title');
    if (title) title.textContent = '💬 ' + adminYear + '년' + (hr ? ' ' + hrLabel() : '') + ' 건의사항';

    // v19: 재렌더 전에 포커스·커서·스크롤 위치를 기억하고, 작성 중인 draft 값을 살린다
    var editFocus = captureEditFocus(listEl);
    var editScrollX = window.scrollX, editScrollY = window.scrollY;

    listEl.textContent = '';
    if (emptyEl) emptyEl.hidden = all.length > 0;
    if (emptyEl) {
      $('.empty-text', emptyEl).textContent = hr
        ? adminYear + '년 ' + hrLabel() + '에는 아직 건의사항이 없어요. 학생들이 ‘내 정보 확인’에서 선생님께 하고 싶은 말을 남길 수 있어요.'
        : adminYear + '년에는 아직 건의사항이 없어요. 학생들이 ‘내 정보 확인’에서 선생님께 하고 싶은 말을 남길 수 있어요.';
    }
    if (!all.length) { finishEditRestore(editFocus, editScrollX, editScrollY); return; }

    all.forEach(function (g) {
      var stu = g.studentId ? findStudent(adminYear, g.studentId) : null;
      var photo = stu ? stu.photo : '';
      var name = stu ? stu.name : (g.name || '이름 없음');
      var className = stu ? classLabelById(adminYear, stu.classId) : (g.className || '반 미지정');

      var card = document.createElement('article');
      card.className = 'suggest-card admin-suggest-card' + (g.read ? ' is-read' : '');
      card.dataset.suggestId = g.id;

      var head = document.createElement('div');
      head.className = 'suggest-admin-head';
      var thumb = document.createElement('div');
      thumb.className = 'suggest-student-photo';
      if (photo) {
        var img = document.createElement('img');
        img.src = photo;
        img.alt = name + ' 사진';
        thumb.appendChild(img);
      } else {
        var ph = document.createElement('span');
        ph.className = 'photo-placeholder';
        ph.textContent = '🙂';
        ph.setAttribute('aria-hidden', 'true');
        thumb.appendChild(ph);
      }
      head.appendChild(thumb);

      var info = document.createElement('div');
      info.className = 'suggest-admin-info';
      var nameRow = document.createElement('div');
      nameRow.className = 'suggest-admin-name-row';
      var nameEl = document.createElement('span');
      nameEl.className = 'suggest-admin-name';
      nameEl.textContent = name;
      nameRow.appendChild(nameEl);
      var status = document.createElement('span');
      var statusKey = g.reply ? 'replied' : (g.read ? 'read' : 'wait');
      status.className = 'suggest-status is-' + statusKey;
      status.textContent = g.reply ? '답변 완료' : (g.read ? '확인 완료' : '미확인');
      nameRow.appendChild(status);
      info.appendChild(nameRow);

      var sub = document.createElement('div');
      sub.className = 'suggest-admin-sub';
      sub.textContent = adminYear + '년 · ' + className + ' · ' + formatDateTime(g.createdAt);
      info.appendChild(sub);
      head.appendChild(info);
      card.appendChild(head);

      var meta = document.createElement('div');
      meta.className = 'suggest-card-top';
      if (g.category) {
        var cat = document.createElement('span');
        cat.className = 'suggest-cat-tag';
        cat.textContent = g.category;
        meta.appendChild(cat);
      }
      card.appendChild(meta);

      var body = document.createElement('p');
      body.className = 'suggest-body';
      body.textContent = g.message;
      card.appendChild(body);

      // 선생님 답변 작성/수정
      var replyBox = document.createElement('div');
      replyBox.className = 'suggest-admin-reply';
      var replyLabel = document.createElement('label');
      replyLabel.className = 'label suggest-reply-label';
      replyLabel.setAttribute('for', 'reply-' + g.id);
      replyLabel.textContent = '💬 선생님 답변';
      replyBox.appendChild(replyLabel);
      var replyInput = document.createElement('textarea');
      replyInput.id = 'reply-' + g.id;
      replyInput.className = 'input suggest-reply-input';
      replyInput.rows = 2;
      replyInput.maxLength = 1000;
      replyInput.placeholder = '답변 적기...';
      replyInput.value = draftValueFor('reply-' + g.id, g.reply || '');
      replyBox.appendChild(replyInput);
      var replyActions = document.createElement('div');
      replyActions.className = 'suggest-reply-actions';
      var saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn btn-primary btn-small';
      saveBtn.textContent = g.reply ? '답변 수정 저장' : '답변 저장';
      saveBtn.addEventListener('click', function () { saveAdminReply(g.id, replyInput.value); });
      replyActions.appendChild(saveBtn);
      if (g.reply) {
        var replyWhen = document.createElement('span');
        replyWhen.className = 'suggest-reply-date';
        replyWhen.textContent = '저장: ' + formatDateTime(g.repliedAt || g.createdAt);
        replyActions.appendChild(replyWhen);
      }
      replyBox.appendChild(replyActions);
      card.appendChild(replyBox);

      var actions = document.createElement('div');
      actions.className = 'suggest-admin-actions';
      var toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'btn btn-small ' + (g.read ? 'btn-soft' : 'btn-primary');
      toggleBtn.textContent = g.read ? '미확인' : '확인 완료';
      toggleBtn.addEventListener('click', function () { toggleSuggestionRead(g.id); });
      actions.appendChild(toggleBtn);
      if (!hr) {
        var delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn-small btn-danger-soft';
        delBtn.textContent = '삭제';
        delBtn.addEventListener('click', function () { askDeleteSuggestion(g.id); });
        actions.appendChild(delBtn);
      }
      card.appendChild(actions);

      listEl.appendChild(card);
    });
    finishEditRestore(editFocus, editScrollX, editScrollY);
  }

  function findSuggestionInAdminYear(id) {
    var list = adminVisibleSuggestions();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function saveAdminReply(id, text) {
    var g = findSuggestionInAdminYear(id);
    if (!g) return;
    var reply = String(text || '').trim();
    if (!reply) {
      toast('답변 내용을 적어 주세요.');
      var inp = document.getElementById('reply-' + id);
      if (inp) inp.focus();
      return;
    }
    var backup = { reply: g.reply, repliedAt: g.repliedAt, read: g.read, replyBy: g.replyBy, replyRole: g.replyRole };
    g.reply = reply.slice(0, 1000);
    g.repliedAt = Date.now();
    g.read = true;
    if (isHomeroom()) {
      g.replyBy = homeroomReplyLabel(adminYear, homeroomSession.classId);
      g.replyRole = 'homeroom';
    } else {
      g.replyBy = '박대인 선생님';
      g.replyRole = 'admin';
    }
    if (!persist()) {
      g.reply = backup.reply; g.repliedAt = backup.repliedAt; g.read = backup.read;
      g.replyBy = backup.replyBy; g.replyRole = backup.replyRole;
      toast('저장하지 못했어요. 다시 시도해 주세요.');
      return;
    }
    clearDraft('reply-' + id);
    renderTeacherArea();
    toast('답변을 저장했어요. 학생이 ‘내 정보 확인’에서 볼 수 있어요 💬');
  }

  function toggleSuggestionRead(id) {
    var g = findSuggestionInAdminYear(id);
    if (!g) return;
    var before = g.read;
    g.read = !g.read;
    if (!persist()) {
      g.read = before;
      toast('저장하지 못했어요. 다시 시도해 주세요.');
      return;
    }
    renderTeacherArea();
    toast(g.read ? '확인 완료로 표시했어요.' : '미확인으로 되돌렸어요.');
  }

  function askDeleteSuggestion(id) {
    if (isHomeroom()) return;
    var g = findSuggestionInAdminYear(id);
    if (!g) return;
    var stu = g.studentId ? findStudent(adminYear, g.studentId) : null;
    var who = stu ? stu.name : (g.name || '학생');
    openConfirm({
      title: '건의사항 삭제',
      message: '‘' + who + '’ 학생의 ' + adminYear + '년 건의사항을 삭제할까요?\n선생님 답변도 함께 지워지고 되돌릴 수 없어요.',
      okLabel: '삭제하기',
      onOk: function () {
        var data = yd(adminYear);
        var before = data.suggestions;
        data.suggestions = data.suggestions.filter(function (x) { return x.id !== id; });
        if (!persist()) {
          data.suggestions = before;
          toast('삭제를 저장하지 못했어요. 다시 시도해 주세요.');
          return;
        }
        renderAdminYearBar();
        clearDraft('reply-' + id);
        renderAdminSuggestions();
        if (myStudentId) renderStudentSuggestions();
        toast('건의사항을 삭제했어요.');
      }
    });
  }

  /* ---------- 관리자: 근황 소식 확인·답글 ---------- */
  function renderAdminUpdates() {
    var listEl = $('#admin-updates-list');
    var emptyEl = $('#admin-updates-empty');
    if (!listEl) return;
    var hr = isHomeroom();
    var all = adminVisibleUpdates();

    var summary = $('#admin-updates-summary');
    if (summary) summary.textContent = adminYear + '년 · ' + (hr ? hrLabel() + ' · ' : '') + '전체 ' + all.length + '장';
    var title = $('#admin-updates-title');
    if (title) title.textContent = '📸 ' + adminYear + '년' + (hr ? ' ' + hrLabel() : '') + ' 근황 소식';

    // v19: 재렌더 중 포커스·커서·스크롤 위치 보존
    var editFocus = captureEditFocus(listEl);
    var editScrollX = window.scrollX, editScrollY = window.scrollY;

    listEl.textContent = '';
    if (emptyEl) {
      emptyEl.hidden = all.length > 0;
      $('.empty-text', emptyEl).textContent = hr
        ? adminYear + '년 ' + hrLabel() + '에는 아직 근황 소식이 없어요. 학생들이 ‘내 정보 확인’에서 요즘 근황 사진을 올리면 여기에 보여요.'
        : adminYear + '년에는 아직 근황 소식이 없어요. 학생들이 ‘내 정보 확인’에서 요즘 근황 사진을 올리면 여기에 보여요.';
    }
    if (!all.length) { finishEditRestore(editFocus, editScrollX, editScrollY); return; }

    all.forEach(function (u) {
      var stu = u.studentId ? findStudent(adminYear, u.studentId) : null;
      var profilePhoto = stu ? stu.photo : '';
      var name = stu ? stu.name : (u.name || '이름 없음');
      var className = stu ? classLabelById(adminYear, stu.classId) : (u.className || '반 미지정');

      var card = document.createElement('article');
      card.className = 'update-card admin-update-card';
      card.dataset.updateId = u.id;

      var head = document.createElement('div');
      head.className = 'suggest-admin-head';
      var thumb = document.createElement('div');
      thumb.className = 'suggest-student-photo';
      if (profilePhoto) {
        var pimg = document.createElement('img');
        pimg.src = profilePhoto;
        pimg.alt = name + ' 프로필 사진';
        thumb.appendChild(pimg);
      } else {
        var ph = document.createElement('span');
        ph.className = 'photo-placeholder';
        ph.textContent = '🙂';
        ph.setAttribute('aria-hidden', 'true');
        thumb.appendChild(ph);
      }
      head.appendChild(thumb);

      var info = document.createElement('div');
      info.className = 'suggest-admin-info';
      var nameEl = document.createElement('div');
      nameEl.className = 'suggest-admin-name';
      nameEl.textContent = name;
      info.appendChild(nameEl);
      var sub = document.createElement('div');
      sub.className = 'suggest-admin-sub';
      sub.textContent = adminYear + '년 · ' + className + ' · ' + formatDateTime(u.createdAt);
      info.appendChild(sub);
      head.appendChild(info);
      card.appendChild(head);

      var photoBtn = document.createElement('button');
      photoBtn.type = 'button';
      photoBtn.className = 'update-photo-box admin-update-photo';
      photoBtn.setAttribute('aria-label', name + ' 근황 사진 크게 보기');
      var img = document.createElement('img');
      img.src = u.photo;
      img.alt = name + ' 근황 사진';
      img.loading = 'lazy';
      photoBtn.appendChild(img);
      photoBtn.addEventListener('click', function () { openPhotoModal(u.photo, name + ' 근황 사진', u.caption || ''); });
      card.appendChild(photoBtn);

      if (u.caption) {
        var cap = document.createElement('p');
        cap.className = 'update-caption';
        cap.textContent = u.caption;
        card.appendChild(cap);
      }

      var replyBox = document.createElement('div');
      replyBox.className = 'suggest-admin-reply';
      var replyLabel = document.createElement('label');
      replyLabel.className = 'label suggest-reply-label';
      replyLabel.setAttribute('for', 'update-reply-' + u.id);
      replyLabel.textContent = '💬 선생님 답글';
      replyBox.appendChild(replyLabel);
      var replyInput = document.createElement('textarea');
      replyInput.id = 'update-reply-' + u.id;
      replyInput.className = 'input suggest-reply-input';
      replyInput.rows = 2;
      replyInput.maxLength = 1000;
      replyInput.placeholder = '답글 적기...';
      replyInput.value = draftValueFor('update-reply-' + u.id, u.reply || '');
      replyBox.appendChild(replyInput);
      var replyActions = document.createElement('div');
      replyActions.className = 'suggest-reply-actions';
      var saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn btn-primary btn-small';
      saveBtn.textContent = u.reply ? '답글 수정 저장' : '답글 저장';
      saveBtn.addEventListener('click', function () { saveAdminUpdateReply(u.id, replyInput.value); });
      replyActions.appendChild(saveBtn);
      if (u.reply) {
        var replyWhen = document.createElement('span');
        replyWhen.className = 'suggest-reply-date';
        replyWhen.textContent = '저장: ' + formatDateTime(u.repliedAt || u.createdAt);
        replyActions.appendChild(replyWhen);
      }
      replyBox.appendChild(replyActions);
      card.appendChild(replyBox);

      var actions = document.createElement('div');
      actions.className = 'suggest-admin-actions';
      if (!hr) {
        var delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn-small btn-danger-soft';
        delBtn.textContent = '삭제';
        delBtn.addEventListener('click', function () { askDeleteAdminUpdate(u.id); });
        actions.appendChild(delBtn);
      }
      if (actions.childNodes.length) card.appendChild(actions);

      listEl.appendChild(card);
    });
    finishEditRestore(editFocus, editScrollX, editScrollY);
  }

  function findUpdateInAdminYear(id) {
    var list = adminVisibleUpdates();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function saveAdminUpdateReply(id, text) {
    var u = findUpdateInAdminYear(id);
    if (!u) return;
    var reply = String(text || '').trim();
    if (!reply) {
      toast('답글 내용을 적어 주세요.');
      var inp = document.getElementById('update-reply-' + id);
      if (inp) inp.focus();
      return;
    }
    var backup = { reply: u.reply, repliedAt: u.repliedAt, replyBy: u.replyBy, replyRole: u.replyRole };
    u.reply = reply.slice(0, 1000);
    u.repliedAt = Date.now();
    if (isHomeroom()) {
      u.replyBy = homeroomReplyLabel(adminYear, homeroomSession.classId);
      u.replyRole = 'homeroom';
    } else {
      u.replyBy = '박대인 선생님';
      u.replyRole = 'admin';
    }
    if (!persist()) {
      u.reply = backup.reply; u.repliedAt = backup.repliedAt;
      u.replyBy = backup.replyBy; u.replyRole = backup.replyRole;
      toast('저장하지 못했어요. 다시 시도해 주세요.');
      return;
    }
    clearDraft('update-reply-' + id);
    renderTeacherArea();
    toast('답글을 저장했어요. 학생이 ‘내 정보 확인’에서 볼 수 있어요 💬');
  }

  function askDeleteAdminUpdate(id) {
    if (isHomeroom()) return;
    var u = findUpdateInAdminYear(id);
    if (!u) return;
    var stu = u.studentId ? findStudent(adminYear, u.studentId) : null;
    var who = stu ? stu.name : (u.name || '학생');
    openConfirm({
      title: '근황 사진 삭제',
      message: '‘' + who + '’ 학생의 ' + adminYear + '년 근황 사진을 삭제할까요?\n선생님 답글도 함께 지워지고 되돌릴 수 없어요.',
      okLabel: '삭제하기',
      onOk: function () {
        var data = yd(adminYear);
        var before = data.updates;
        data.updates = data.updates.filter(function (x) { return x.id !== id; });
        if (!persist()) {
          data.updates = before;
          toast('삭제를 저장하지 못했어요. 다시 시도해 주세요.');
          return;
        }
        renderAdminYearBar();
        clearDraft('update-reply-' + id);
        renderAdminUpdates();
        if (myStudentId) renderStudentUpdates();
        toast('근황 사진을 삭제했어요.');
      }
    });
  }

  function onChangePinSubmit(e) {
    e.preventDefault();
    if (isHomeroom()) return;
    var errEl = $('#change-pin-error');
    var cur = $('#change-pin-current').value.trim();
    var next = $('#change-pin-new').value.trim();
    var next2 = $('#change-pin-confirm').value.trim();

    verifyAdminPin(cur).then(function (ok) {
      if (!ok) return showError(errEl, '현재 비밀번호가 맞지 않아요.');
      if (!/^\d{4,8}$/.test(next)) return showError(errEl, '새 비밀번호는 숫자 4~8자리로 정해 주세요.');
      if (next !== next2) return showError(errEl, '새 비밀번호가 두 번 다르게 입력됐어요.');

      hashPin(next, 'admin').then(function (hashed) {
        var beforeHash = db.adminPinHash;
        var beforePlain = db.adminPin;
        if (hashed) { db.adminPinHash = hashed; db.adminPin = ''; }
        else { db.adminPin = next; db.adminPinHash = ''; }
        if (!persist()) {
          db.adminPinHash = beforeHash;
          db.adminPin = beforePlain;
          return showError(errEl, '저장하지 못했어요. 다시 시도해 주세요.');
        }

        saveAdminRemember(db.adminPinHash || '');
        hideError(errEl);
        $('#change-pin-form').reset();
        toast('관리자 비밀번호를 바꿨어요. 🔐');
      });
    });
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

  function slotSupply(dayKey, p, year) {
    var arr = yd(year).supplies[dayKey] || [];
    return String(arr[p] || '').trim();
  }

  function splitSupplyItems(str) {
    return String(str || '')
      .split(/[,\uFF0C\u318D\u00B7/]+/)
      .map(function (s) { return s.trim(); })
      .filter(Boolean);
  }

  function dayEntries(dayKey, year) {
    var data = yd(year);
    var arr = data.timetable[dayKey] || [];
    var out = [];
    for (var p = 0; p < data.periodCount; p++) {
      var cid = arr[p] || '';
      var cls = cid ? findClass(year, cid) : null;
      if (cls) out.push({ period: p + 1, classId: cid, cls: cls, supply: slotSupply(dayKey, p, year) });
    }
    return out;
  }

  function todayEntries(year) {
    var t = todayInfo();
    if (!t.isSchoolDay) return [];
    return dayEntries(t.day.key, year);
  }

  function todaysPeriodsForClass(classId, year) {
    var t = todayInfo();
    if (!t.isSchoolDay) return [];
    var data = yd(year);
    var arr = data.timetable[t.day.key] || [];
    var out = [];
    for (var p = 0; p < data.periodCount; p++) if (arr[p] === classId) out.push(p + 1);
    return out;
  }

  function nextPeForClass(classId, year) {
    var t = todayInfo();
    var data = yd(year);
    for (var off = (t.isSchoolDay ? 0 : 1); off <= 8; off++) {
      var jsDay = (t.jsDay + off) % 7;
      if (jsDay < 1 || jsDay > 5) continue;
      var d = DAYS[jsDay - 1];
      var arr = data.timetable[d.key] || [];
      for (var p = 0; p < data.periodCount; p++) {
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
    var hr = isHomeroom();
    var entries = todayEntries(adminYear);
    if (hr) entries = entries.filter(function (e) { return e.classId === homeroomSession.classId; });
    var big = $('#admin-today-big');
    var list = $('#admin-today-list');
    list.textContent = '';
    var whoNote = hr ? ' · ' + hrLabel() : '';

    if (!t.isSchoolDay) {
      aLabel.textContent = '오늘의 체육 · ' + adminYear + '년' + whoNote + ' · ' + dayLabelByJsDay(t.jsDay);
      big.textContent = '오늘은 ' + dayLabelByJsDay(t.jsDay) + '이에요';
      var note = document.createElement('span');
      note.textContent = '주말에는 체육 수업이 없어요.';
      list.appendChild(note);
      return;
    }

    aLabel.textContent = '오늘의 체육 · ' + adminYear + '년' + whoNote + ' · ' + t.day.label;
    if (!entries.length) {
      big.textContent = '오늘은 체육 수업이 없어요';
      var hint = document.createElement('span');
      hint.textContent = hr
        ? '‘체육 시간표’ 탭에서 우리 반 오늘 시간을 채워 보세요.'
        : '‘' + adminYear + '년 체육 시간표’에서 오늘 시간표를 채워 보세요.';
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
    var cls = ttClassId ? findClass(studentYear, ttClassId) : null;
    if (!cls) { card.hidden = true; return; }
    card.hidden = false;

    var t = todayInfo();
    var periods = todaysPeriodsForClass(cls.id, studentYear);
    var big = $('#student-today-big');
    var sub = $('#student-today-sub');
    $('#student-today-label').textContent = studentYear + '년 · ' + classLabel(cls) + ' · 오늘 ' + dayLabelByJsDay(t.jsDay);

    if (!t.isSchoolDay) {
      big.textContent = '오늘은 ' + dayLabelByJsDay(t.jsDay) + ' — 체육 수업이 없어요';
    } else if (!periods.length) {
      big.textContent = '오늘은 체육 수업이 없어요';
    } else {
      big.textContent = '오늘 ' + periods.map(function (p) { return p + '교시'; }).join(', ') + '에 체육이 있어요! 🏃';
    }

    var next = nextPeForClass(cls.id, studentYear);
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
        var data = yd(studentYear);
        var dayArr = data.timetable[t.day.key] || [];
        for (var pi = 0; pi < data.periodCount; pi++) {
          if (dayArr[pi] !== cls.id) continue;
          splitSupplyItems(slotSupply(t.day.key, pi, studentYear)).forEach(function (tok) {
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
    var cls = ttClassId ? findClass(studentYear, ttClassId) : null;
    if (!cls) {
      weekCard.hidden = true;
      if (hint) hint.hidden = false;
      return;
    }
    if (hint) hint.hidden = true;
    weekCard.hidden = false;
    $('#student-week-title').textContent = studentYear + '년 · ' + classLabel(cls) + ' 주간 체육 시간표';

    var t = todayInfo();
    var data = yd(studentYear);
    var table = $('#student-tt-table');
    table.textContent = '';

    // v14: 가로 = 교시 | 월 | 화 | 수 | 목 | 금, 세로 = 1교시 ~ N교시
    var thead = document.createElement('thead');
    var headRow = document.createElement('tr');
    var corner = document.createElement('th');
    corner.className = 'tt-corner';
    corner.textContent = '교시';
    headRow.appendChild(corner);
    DAYS.forEach(function (d) {
      var isToday = t.isSchoolDay && t.day.key === d.key;
      var th = document.createElement('th');
      th.className = 'tt-day' + (isToday ? ' is-today' : '');
      th.textContent = d.short;
      if (isToday) {
        var mark = document.createElement('span');
        mark.className = 'today-mark';
        mark.textContent = '오늘';
        th.appendChild(mark);
      }
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    var summary = $('#student-tt-summary');
    summary.textContent = '';
    var anyPeriod = false;

    for (var p = 0; p < data.periodCount; p++) {
      var tr = document.createElement('tr');
      var periodTh = document.createElement('th');
      periodTh.className = 'tt-period';
      periodTh.textContent = (p + 1) + '교시';
      tr.appendChild(periodTh);

      DAYS.forEach(function (d) {
        var arr = data.timetable[d.key] || [];
        var isToday = t.isSchoolDay && t.day.key === d.key;
        var on = arr[p] === cls.id;
        var td = document.createElement('td');
        var tdClass = [];
        if (on) {
          tdClass.push('tt-on');
          td.textContent = '🏃';
        }
        if (isToday) tdClass.push('is-today');
        if (tdClass.length) td.className = tdClass.join(' ');
        td.setAttribute('aria-label', d.label + ' ' + (p + 1) + '교시 ' + (on ? '체육' : '수업 없음'));
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);

    DAYS.forEach(function (d) {
      var arr = data.timetable[d.key] || [];
      var isToday = t.isSchoolDay && t.day.key === d.key;
      var has = [];
      for (var p2 = 0; p2 < data.periodCount; p2++) {
        if (arr[p2] === cls.id) has.push((p2 + 1) + '교시');
      }
      if (has.length) {
        anyPeriod = true;
        var sups = [];
        for (var p3 = 0; p3 < data.periodCount; p3++) {
          if (arr[p3] === cls.id) {
            var sstr = slotSupply(d.key, p3, studentYear);
            if (sstr && sups.indexOf(sstr) === -1) sups.push(sstr);
          }
        }
        var li = document.createElement('li');
        li.textContent = (isToday ? '오늘 · ' : '') + d.label + ' ' + has.join(', ') + (sups.length ? '  🎒 ' + sups.join(' / ') : '');
        summary.appendChild(li);
      }
    });

    if (!anyPeriod) {
      var emptyLi = document.createElement('li');
      emptyLi.className = 'tt-summary-empty';
      emptyLi.textContent = '이번 주에는 ' + studentYear + '년 ' + classLabel(cls) + ' 체육 수업이 없어요.';
      summary.appendChild(emptyLi);
    }
  }

  function renderStudentTimetable() {
    paintTimetableClasses();
    renderTodayCards();
    renderStudentWeek();
  }

  function paintTimetableClasses() {
    if (ttClassId && !findClass(studentYear, ttClassId)) ttClassId = null;
    renderClassChips($('#timetable-class-chips'), studentYear, ttClassId, function (id) {
      ttClassId = id;
      persistTtClass();
      paintTimetableClasses();
      renderTodayCards();
      renderStudentWeek();
      maybeAutoEveningStudent(id, studentYear);
    });
  }

  function renderAdminTimetable() {
    var table = $('#admin-tt-table');
    if (!table) return;
    table.textContent = '';
    var data = yd(adminYear);
    var t = todayInfo();
    var hrRole = isHomeroom();

    // v14: 가로 = 교시 | 월 | 화 | 수 | 목 | 금, 세로 = 1교시 ~ N교시
    var thead = document.createElement('thead');
    var hr = document.createElement('tr');
    var corner = document.createElement('th');
    corner.className = 'tt-corner';
    corner.textContent = '교시';
    hr.appendChild(corner);
    DAYS.forEach(function (d) {
      var isToday = t.isSchoolDay && t.day.key === d.key;
      var hth = document.createElement('th');
      hth.className = 'tt-day' + (isToday ? ' is-today' : '');
      hth.textContent = d.short;
      if (isToday) {
        var mark = document.createElement('span');
        mark.className = 'today-mark';
        mark.textContent = '오늘';
        hth.appendChild(mark);
      }
      hr.appendChild(hth);
    });
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    for (var periodIdx = 0; periodIdx < data.periodCount; periodIdx++) {
      var tr = document.createElement('tr');
      var periodTh = document.createElement('th');
      periodTh.className = 'tt-period';
      periodTh.textContent = (periodIdx + 1) + '교시';
      tr.appendChild(periodTh);

      DAYS.forEach(function (d) {
        var dayKey = d.key;
        var dayInfo = d;
        var pIdx = periodIdx;
        var arr = data.timetable[dayKey] || [];
        var isToday = t.isSchoolDay && t.day.key === dayKey;
        var classId = arr[pIdx] || '';
        var c = classId ? findClass(adminYear, classId) : null;
        var myId = hrRole ? homeroomSession.classId : null;
        var locked = hrRole && !!c && c.id !== myId;
        var mine = hrRole && !!c && c.id === myId;
        var td = document.createElement('td');
        if (isToday) td.className = 'is-today';
        var btn = document.createElement('button');
        btn.type = 'button';
        var supply = slotSupply(dayKey, pIdx, adminYear);
        btn.className = 'tt-cell-btn' + (c ? ' has-class' : '') + (isToday ? ' is-today' : '') +
          (locked ? ' is-locked' : '') + (mine ? ' is-mine' : '');
        btn.dataset.day = dayKey;
        btn.dataset.period = String(pIdx);
        var mainSpan = document.createElement('span');
        mainSpan.className = 'tt-cell-main';
        mainSpan.textContent = locked ? '타 반' : (c ? shortClassLabel(c) : '–');
        btn.appendChild(mainSpan);
        if (c && supply && !locked) {
          var noteSpan = document.createElement('span');
          noteSpan.className = 'tt-cell-note';
          noteSpan.textContent = '🎒';
          btn.appendChild(noteSpan);
        }
        if (locked) {
          btn.disabled = true;
          btn.setAttribute('aria-disabled', 'true');
          btn.setAttribute('aria-label', adminYear + '년 ' + dayInfo.label + ' ' + (pIdx + 1) + '교시 타 반 수업 — 잠김 (바꿀 수 없어요)');
        } else {
          btn.setAttribute('aria-label', adminYear + '년 ' + dayInfo.label + ' ' + (pIdx + 1) + '교시 ' + (c ? classLabel(c) + (supply ? ' 준비물 ' + supply : '') : '수업 없음') + ' — 눌러서 바꾸기');
          btn.addEventListener('click', function () { openTtPicker(dayKey, pIdx); });
        }
        td.appendChild(btn);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);

    var addBtn = $('#tt-add-period');
    var rmBtn = $('#tt-remove-period');
    if (addBtn) addBtn.disabled = hrRole || data.periodCount >= MAX_PERIODS;
    if (rmBtn) rmBtn.disabled = hrRole || data.periodCount <= 1;
    var periodActions = $('.tt-period-actions');
    if (periodActions) {
      Array.prototype.forEach.call(periodActions.querySelectorAll('#tt-add-period, #tt-remove-period'), function (b) { b.hidden = hrRole; });
    }
  }

  function openTtPicker(dayKey, periodIdx) {
    var day = null;
    DAYS.forEach(function (x) { if (x.key === dayKey) day = x; });
    var data = yd(adminYear);
    var currentId = ((data.timetable[dayKey] || [])[periodIdx]) || '';
    var hr = isHomeroom();
    if (hr && currentId && currentId !== homeroomSession.classId) {
      toast('다른 반이 배정된 시간은 바꿀 수 없어요.');
      return;
    }
    ttPicker = { day: dayKey, period: periodIdx, classId: currentId, year: adminYear };

    $('#tt-picker-title').textContent = adminYear + '년 · ' + (day ? day.label : '') + ' ' + (periodIdx + 1) + '교시 체육';
    $('#tt-supply-input').value = slotSupply(dayKey, periodIdx, adminYear);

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

    var choices = sortedClasses(adminYear);
    if (hr) choices = choices.filter(function (c) { return c.id === homeroomSession.classId; });
    choices.forEach(function (c) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'picker-item' + (currentId === c.id ? ' is-selected' : '');
      b.setAttribute('aria-pressed', currentId === c.id ? 'true' : 'false');
      b.textContent = hr ? (classLabel(c) + ' (우리 반)') : classLabel(c);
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
    var year = ttPicker.year || adminYear;
    var data = yd(year);
    var dayKey = ttPicker.day;
    var periodIdx = ttPicker.period;
    var classId = ttPicker.classId || '';
    var supply = classId ? $('#tt-supply-input').value.trim().slice(0, 80) : '';
    var hr = isHomeroom();
    var beforeClass = (data.timetable[dayKey] || [])[periodIdx] || '';
    if (hr) {
      if (year !== homeroomSession.year) return;
      if (beforeClass && beforeClass !== homeroomSession.classId) {
        closeModal('#tt-picker-modal');
        ttPicker = null;
        toast('다른 반이 배정된 시간은 바꿀 수 없어요.');
        renderAdminTimetable();
        return;
      }
      if (classId && classId !== homeroomSession.classId) {
        toast('담임 선생님은 우리 반만 배정할 수 있어요.');
        return;
      }
    }

    if (!data.timetable[dayKey]) data.timetable[dayKey] = [];
    if (!data.supplies[dayKey]) data.supplies[dayKey] = [];
    var beforeSupply = data.supplies[dayKey][periodIdx] || '';
    data.timetable[dayKey][periodIdx] = classId;
    data.supplies[dayKey][periodIdx] = supply;

    if (!persist()) {
      data.timetable[dayKey][periodIdx] = beforeClass;
      data.supplies[dayKey][periodIdx] = beforeSupply;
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
    var c = classId ? findClass(year, classId) : null;
    toast(year + '년 ' + (day ? day.label : '') + ' ' + (periodIdx + 1) + '교시: ' + (c ? classLabel(c) : '수업 없음') + (supply && c ? ' · 🎒 ' + supply : '') + ' 저장됨');
  }

  function addPeriod() {
    if (isHomeroom()) return;
    var data = yd(adminYear);
    if (data.periodCount >= MAX_PERIODS) return;
    data.periodCount += 1;
    DAYS.forEach(function (d) {
      while (data.timetable[d.key].length < data.periodCount) data.timetable[d.key].push('');
      while (data.supplies[d.key].length < data.periodCount) data.supplies[d.key].push('');
    });
    if (!persist()) {
      data.periodCount -= 1;
      DAYS.forEach(function (d) { data.timetable[d.key].pop(); data.supplies[d.key].pop(); });
      toast('저장하지 못했어요. 다시 시도해 주세요.');
      return;
    }
    renderAdminTimetable();
    renderTodayCards();
    renderStudentWeek();
    toast(adminYear + '년 ' + data.periodCount + '교시를 추가했어요.');
  }

  function removePeriod() {
    if (isHomeroom()) return;
    var data = yd(adminYear);
    if (data.periodCount <= 1) return;
    var lastIdx = data.periodCount - 1;
    var hasAny = DAYS.some(function (d) { return !!(data.timetable[d.key] || [])[lastIdx]; });
    if (hasAny) {
      openConfirm({
        title: '교시 빼기',
        message: adminYear + '년 ' + data.periodCount + '교시에 체육 수업이 있어요.\n교시를 빼면 그 수업도 지워져요.',
        okLabel: '빼기',
        onOk: doRemovePeriod
      });
    } else {
      doRemovePeriod();
    }
  }

  function doRemovePeriod() {
    var data = yd(adminYear);
    if (data.periodCount <= 1) return;
    var lastIdx = data.periodCount - 1;
    var backupCells = DAYS.map(function (d) { return (data.timetable[d.key] || [])[lastIdx] || ''; });
    var backupSupplyCells = DAYS.map(function (d) { return (data.supplies[d.key] || [])[lastIdx] || ''; });
    data.periodCount -= 1;
    DAYS.forEach(function (d) {
      data.timetable[d.key].length = data.periodCount;
      data.supplies[d.key].length = data.periodCount;
    });
    if (!persist()) {
      data.periodCount += 1;
      DAYS.forEach(function (d, i) {
        data.timetable[d.key][lastIdx] = backupCells[i];
        data.supplies[d.key][lastIdx] = backupSupplyCells[i];
      });
      toast('저장하지 못했어요. 다시 시도해 주세요.');
      return;
    }
    renderAdminTimetable();
    renderTodayCards();
    renderStudentWeek();
    toast(adminYear + '년 ' + data.periodCount + '교시까지로 줄였어요.');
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

  function periodsForClassOnDay(classId, dayKey, year) {
    var data = yd(year);
    var arr = data.timetable[dayKey] || [];
    var out = [];
    for (var p = 0; p < data.periodCount; p++) if (arr[p] === classId) out.push(p + 1);
    return out;
  }

  function suppliesForClassOnDay(classId, dayKey, year) {
    var data = yd(year);
    var arr = data.timetable[dayKey] || [];
    var tokens = [];
    for (var p = 0; p < data.periodCount; p++) {
      if (arr[p] !== classId) continue;
      splitSupplyItems(slotSupply(dayKey, p, year)).forEach(function (t) {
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

  function openEveningStudent(classId, preview, year) {
    var yr = year || studentYear;
    var cls = classId ? findClass(yr, classId) : null;
    if (!cls) return;
    var tm = tomorrowInfo();
    eveningIsPreview = !!preview;
    $('#evening-kicker').textContent = (preview ? '미리보기 · ' : '') + yr + '년 · 내일 ' + dayLabelByJsDay(tm.jsDay) + ' 체육';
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
      var periods = periodsForClassOnDay(cls.id, tm.day.key, yr);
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

        var tokens = suppliesForClassOnDay(cls.id, tm.day.key, yr);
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

  function openEveningAdmin(preview, year) {
    var yr = year || adminYear;
    var tm = tomorrowInfo();
    eveningIsPreview = !!preview;
    $('#evening-kicker').textContent = (preview ? '미리보기 · ' : '') + yr + '년 · 내일 ' + dayLabelByJsDay(tm.jsDay) + ' 체육';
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
      var entries = dayEntries(tm.day.key, yr);
      if (isHomeroom()) entries = entries.filter(function (e) { return e.classId === homeroomSession.classId; });
      if (!entries.length) {
        title.textContent = '내일은 체육 수업이 없어요';
        var p2 = document.createElement('p');
        p2.className = 'evening-line';
        p2.textContent = '내일(' + tm.day.label + ')에는 등록된 체육 수업이 없어요.';
        body.appendChild(p2);
      } else {
        title.textContent = isHomeroom() ? (hrLabel() + ' 내일 체육 시간') : '내일 체육 수업 일정';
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

  function maybeAutoEveningStudent(classId, year) {
    var yr = year || studentYear;
    if (!classId || !findClass(yr, classId)) return false;
    if (!$('#evening-modal').hidden) return false;
    if (!isEveningNow() || eveningDismissedToday()) return false;
    var tm = tomorrowInfo();
    if (!tm.isSchoolDay) return false;
    if (!periodsForClassOnDay(classId, tm.day.key, yr).length) return false;
    openEveningStudent(classId, false, yr);
    return true;
  }

  function maybeAutoEveningAdmin() {
    if (!$('#evening-modal').hidden) return false;
    if (!isEveningNow() || eveningDismissedToday()) return false;
    var tm = tomorrowInfo();
    if (!tm.isSchoolDay) return false;
    var entries = dayEntries(tm.day.key, adminYear);
    if (isHomeroom()) entries = entries.filter(function (e) { return e.classId === homeroomSession.classId; });
    if (!entries.length) return false;
    openEveningAdmin(false, adminYear);
    return true;
  }

  /* ---------- PWA 앱 설치 ---------- */
  function isStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true;
  }

  function updateInstallButton() {
    var bar = $('#install-bar');
    if (!bar) return;
    bar.hidden = isStandalone();
  }

  function onInstallClick() {
    if (deferredInstallPrompt) {
      var p = deferredInstallPrompt;
      deferredInstallPrompt = null;
      try { p.prompt(); } catch (e) { /* ignore */ }
      if (p.userChoice && typeof p.userChoice.then === 'function') {
        p.userChoice.then(function () { updateInstallButton(); }).catch(function () { updateInstallButton(); });
      }
      return;
    }
    openModal('#install-guide-modal');
  }

  /* ---------- 전체 갱신 ---------- */
  function syncStudentYear() {
    studentYear = activeStudentYear();
    if (!db.years[studentYear]) db.years[studentYear] = defaultYearData();
  }

  function updateRegisterYearNote() {
    var el = $('#register-year-note');
    if (el) el.textContent = '올해(' + studentYear + '년) 학년도에 자동으로 저장돼요.';
  }

  function refreshClassUIs() {
    syncStudentYear();
    if (!db.years[adminYear]) adminYear = activeStudentYear();
    if (registerClassId && !findClass(studentYear, registerClassId)) registerClassId = null;
    var classOpts = allClassOptions();
    if (myClassId && !classOpts.some(function (c) { return c.id === myClassId; })) myClassId = null;
    if (myEditClassId && myStudentYear && !findClass(myStudentYear, myEditClassId)) myEditClassId = null;
    if (adminFilter !== 'all' && !findClass(adminYear, adminFilter)) adminFilter = 'all';

    // 기억된 학생이 선생님에 의해 삭제되었으면 조용히 잊고 확인 화면으로 돌아간다.
    if (myStudentId && !findStudent(myStudentYear, myStudentId)) closeMyInfo();

    updateRegisterYearNote();
    paintRegisterClasses();
    paintMyinfoClasses();
    paintMyEditClasses();
    paintTimetableClasses();
    populateEditClassSelect();
    renderTodayCards();
    renderAdminTimetable();
    renderStudentWeek();
    if (activeTab === 'myinfo' && $('#myinfo-edit-card').hidden) {
      if (myStudentId) {
        $('#myinfo-login-card').hidden = true;
        $('#myinfo-view-card').hidden = false;
        renderMyInfoView();
      } else {
        $('#myinfo-view-card').hidden = true;
        $('#myinfo-edit-card').hidden = true;
        $('#myinfo-login-card').hidden = false;
      }
    }
    if (teacherActive()) {
      if (isHomeroom()) {
        adminYear = homeroomSession.year;
        adminFilter = homeroomSession.classId;
      }
      renderTeacherRoleBanner();
      renderAdminYearBar();
      renderAdminFilter();
      renderStudentGrid();
      renderClassManageList();
      renderHomeroomManageList();
      renderAdminSuggestions();
      renderAdminUpdates();
      if (adminView === 'timetable') renderAdminTimetable();
    } else {
      paintHomeroomClassButtons();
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
    $('#myinfo-logout-btn').addEventListener('click', logoutMyInfo);
    // 내 정보 확인 화면의 건의·요구사항
    $('#suggest-form').addEventListener('submit', onSuggestSubmit);
    $('#suggest-message').addEventListener('input', updateSuggestCounter);
    // 내 정보 확인 화면의 요즘 근황 사진
    $('#myupdate-form').addEventListener('submit', onUpdateSubmit);
    bindPhotoPicker({
      input: '#myupdate-photo-input',
      button: '#myupdate-photo-btn',
      preview: '#myupdate-photo-preview',
      removeBtn: '#myupdate-photo-remove',
      alt: '근황 사진',
      placeholder: '📸',
      setPhoto: function (v) { myUpdatePhoto = v; }
    });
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

    // 탭3 선생님 (v16: 반 버튼 → 담임 비밀번호 모달 / 총괄 로그인)
    $('#teacher-login-form').addEventListener('submit', onTeacherLogin);
    var hrLoginForm = $('#hr-login-form');
    if (hrLoginForm) hrLoginForm.addEventListener('submit', onHomeroomLogin);
    var hrLoginPin = $('#hr-login-pin');
    if (hrLoginPin) hrLoginPin.addEventListener('input', function () { hideError($('#hr-login-error')); });
    $('#teacher-pin').addEventListener('input', function () { hideError($('#teacher-login-error')); });
    $('#teacher-logout-btn').addEventListener('click', teacherLogout);
    var backAllBtn = $('#admin-back-all-btn');
    if (backAllBtn) backAllBtn.addEventListener('click', function () {
      // v17: 큰 뒤로가기 버튼 → 전체 보기로 즉시 복귀
      pickAdminFilter('all');
    });
    $$('.seg-btn[data-admin-view]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (isHomeroom() && btn.dataset.adminView === 'settings') return;
        var nextView = btn.dataset.adminView;
        if (nextView === adminView) return;
        adminSubPrev = adminView;
        adminView = nextView;
        renderTeacherArea();
        pushHistoryState();
      });
    });
    // v19: 서브탭 상단 '← 이전 화면' · 총괄 '← 반 선택 (담임)' · 확인 대화상자 X
    $$('[data-admin-back]').forEach(function (btn) {
      btn.addEventListener('click', onAdminSubBackClick);
    });
    var backHomeroomBtn = $('#admin-back-homeroom-btn');
    if (backHomeroomBtn) backHomeroomBtn.addEventListener('click', function () { teacherLogout(); });
    var confirmClose = $('#confirm-close');
    if (confirmClose) confirmClose.addEventListener('click', function () {
      confirmCallback = null;
      closeModal('#confirm-modal');
    });
    // v19: 폰 뒤로가기 버튼(안드로이드·삼성 인터넷) → popstate
    window.addEventListener('popstate', onPopState);

    // v19: 관리자 동적 입력칸(건의 답변·근황 답글·담임 계정)에 입력 중인 값은 draft에 보관
    document.addEventListener('input', function (e) {
      var t = e.target;
      if (!t || !t.id || !t.matches) return;
      if (!t.matches('textarea, input')) return;
      if (!adminEditBoxOf(t)) return;
      replyDrafts[t.id] = t.value;
    }, true);
    // 입력칸을 빠져나오면(deferred) 미뤄 둔 실시간 동기화 반영을 실행
    document.addEventListener('focusout', function (e) {
      if (!adminEditBoxOf(e.target)) return;
      setTimeout(function () {
        if (!isEditingAdminInput()) flushPendingSyncRender();
      }, 60);
    }, true);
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

    // 학년도 추가·기본 선택 연도 지정
    $('#year-add-form').addEventListener('submit', onYearAddSubmit);
    $('#admin-year-default-btn').addEventListener('click', setAdminDefaultYear);

    // PWA 앱 설치 버튼
    var installBtn = $('#install-app-btn');
    if (installBtn) installBtn.addEventListener('click', onInstallClick);
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredInstallPrompt = e;
      updateInstallButton();
    });
    window.addEventListener('appinstalled', function () {
      deferredInstallPrompt = null;
      var bar = $('#install-bar');
      if (bar) bar.hidden = true;
      toast('앱 설치가 완료됐어요! 홈 화면에서 만나요 📲');
    });
    if (window.matchMedia) {
      var mq = window.matchMedia('(display-mode: standalone)');
      if (mq && mq.addEventListener) mq.addEventListener('change', updateInstallButton);
    }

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
      if (!ttClassId || !findClass(studentYear, ttClassId)) { toast('먼저 위에서 반을 선택해 주세요.'); return; }
      openEveningStudent(ttClassId, true, studentYear);
    });
    $('#admin-evening-preview-btn').addEventListener('click', function () { openEveningAdmin(true, adminYear); });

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
      } else if (!$('#photo-modal').hidden) {
        closeModal('#photo-modal');
      } else if (!$('#year-add-modal').hidden) {
        closeModal('#year-add-modal');
      } else if (!$('#install-guide-modal').hidden) {
        closeModal('#install-guide-modal');
      } else if (!$('#hr-login-modal').hidden) {
        closeModal('#hr-login-modal');
      }
    });

    // 다른 탭에서 데이터가 바뀌면 새로 읽기
    window.addEventListener('storage', function (e) {
      if (e.key === ADMIN_REMEMBER_KEY) { syncAdminRemember(); return; }
      if (e.key === HOMEROOM_REMEMBER_KEY) { syncHomeroomRemember(); return; }
      if (e.key !== STORAGE_KEY) return;
      db = loadDb();
      if (isEditingAdminInput()) { pendingSyncRender = true; return; }
      refreshClassUIs();
      if (myStudentId) renderMyInfoView();
      syncAdminRemember();
      syncHomeroomRemember();
      if (teacherActive()) renderTeacherArea();
    });
  }

  /* v19: 화면 갱신 함수 읽기 전용 노출 (타이핑 보호 검증용) */
  window.pocheonPeDebug = {
    renderAdminSuggestions: renderAdminSuggestions,
    renderAdminUpdates: renderAdminUpdates,
    renderHomeroomManageList: renderHomeroomManageList,
    renderTeacherArea: renderTeacherArea,
    scheduleRender: scheduleRender,
    flushPendingSyncRender: flushPendingSyncRender
  };

  /* ---------- 시작 ---------- */
  function init() {
    syncStudentYear();
    adminYear = activeStudentYear();
    renderPhotoBox($('#register-photo-preview'), '', '내 사진', '📷');
    bindEvents();
    updateInstallButton();
    var restoredNav = initHistory();

    // 이 기기에 기억된 학생이 있으면 ‘내 정보’ 탭에서 로그인 없이 바로 자기 정보가 열린다.
    restoreRememberedStudent();

    try {
      var savedClass = localStorage.getItem(TT_CLASS_KEY);
      if (savedClass && findClass(studentYear, savedClass)) ttClassId = savedClass;
    } catch (e) { /* ignore */ }

    // 이 기기에서 박대인 선생님으로 로그인한 적이 있고 비밀번호 해시가 그대로면 다시 묻지 않는다.
    adminLoggedIn = adminRememberMatches();
    if (adminRememberHash() && !adminLoggedIn) saveAdminRemember('');

    // v15: 이 기기에서 담임 선생님으로 로그인한 적이 있고 그 반의 비밀번호 해시가 그대로면 유지한다.
    var hrSaved = readHomeroomRemember();
    if (hrSaved && !adminLoggedIn && homeroomRememberValid(hrSaved)) {
      homeroomSession = hrSaved;
      adminYear = homeroomSession.year;
      adminFilter = homeroomSession.classId;
    } else if (hrSaved) {
      writeHomeroomRemember(null);
    }

    refreshClassUIs();
    renderTeacherArea();

    // v19: 새로고침해도 보던 탭·관리자 서브탭·반 필터를 이어서 보여 준다 (모달은 닫힌 상태로 시작).
    if (restoredNav) {
      if (restoredNav.tab === 'teacher' && teacherActive()) {
        var rv = restoredNav.adminView;
        if (isHomeroom() && rv === 'settings') rv = 'faces';
        adminView = rv;
        adminFilter = isHomeroom()
          ? homeroomSession.classId
          : ((restoredNav.adminFilter === 'all' || findClass(adminYear, restoredNav.adminFilter)) ? restoredNav.adminFilter : 'all');
        renderTeacherArea();
      }
      if (restoredNav.tab !== 'register') switchTab(restoredNav.tab, true);
    }

    // 저녁 8시 이후: 저장된 반이 있고 내일 체육이 있으면 팝업
    if (ttClassId) maybeAutoEveningStudent(ttClassId, studentYear);

    // 예전 평문 비밀번호를 해시로 바꾼 뒤 Cloud Firestore(무료)와 동기화를 시작한다.
    preparePinHashes().then(function () { cloudInit(); });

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
