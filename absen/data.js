/* Lapisan data Firebase untuk Absensi Sidang, dipakai aplikasi absen, halaman impor, dan Portal Sidang. */
(function () {
  var EMAIL = { pic: 'pic@sidang-palembang.app', portal: 'portal@sidang-palembang.app' };
  var app = null, db = null, auth = null;
  function init() {
    if (app) return true;
    if (!window.firebase || !window.FB_CONFIG || !window.FB_CONFIG.apiKey) return false;
    app = firebase.initializeApp(window.FB_CONFIG, 'sidang');
    auth = app.auth(); db = app.firestore();
    try { db.enablePersistence({ synchronizeTabs: true }).catch(function () {}); } catch (e) {}
    return true;
  }
  function err(e) {
    var c = (e && e.code) || '';
    if (/wrong-password|invalid-credential|invalid-login|user-not-found|invalid-email/.test(c)) return new Error('pin');
    if (/permission/.test(c)) return new Error('izin');
    if (/network|unavailable/.test(c)) return new Error('jaringan');
    return new Error(c || (e && e.message) || 'gagal');
  }
  async function login(email, pw) {
    if (!init()) throw new Error('noconfig');
    var u = auth.currentUser;
    if (u && u.email === email && !pw) return u;
    try { return (await auth.signInWithEmailAndPassword(email, pw)).user; } catch (e) { throw err(e); }
  }
  function waitUser() {
    if (!init()) return Promise.resolve(null);
    return new Promise(function (res) { var off = auth.onAuthStateChanged(function (u) { off(); res(u); }); });
  }
  async function load(sinceDays) {
    try {
      var g = await Promise.all([db.doc('jemaat/daftar').get(), db.doc('riwayat/efata').get(), db.doc('pengaturan/umum').get()]);
      var cutoff = new Date(Date.now() - (sinceDays || 400) * 864e5).toISOString().slice(0, 10);
      var ss = await db.collection('sesi').where('tanggal', '>=', cutoff).get();
      var people = (g[0].exists && g[0].data().people) || [];
      var att = {}, sesi = [];
      if (g[1].exists) {
        var r = g[1].data();
        Object.keys(r.att || {}).forEach(function (id) {
          var s = r.att[id];
          for (var i = 0; i < s.length; i++) if (s[i] === '1') (att[r.dates[i]] = att[r.dates[i]] || {})[id] = 'Riwayat Efata';
        });
      }
      ss.forEach(function (d) {
        var x = d.data(); sesi.push({ tanggal: x.tanggal, tempat: x.tempat, pic: x.pic, hitung: x.hitung === '' ? null : x.hitung });
        var a = (att[x.tanggal] = att[x.tanggal] || {});
        (x.hadir || []).forEach(function (id) { a[id] = x.tempat; });
      });
      var known = {}; people.forEach(function (p) { known[p.id] = 1; });
      ((g[0].exists && g[0].data().hapus) || []).forEach(function (id) { known[id] = 1; });
      ss.forEach(function (d) {
        (d.data().baru || []).forEach(function (n) {
          if (n.id && !known[n.id]) { known[n.id] = 1; people.push({ id: n.id, nama: n.nama, panggilan: '', jk: n.jk, kategori: n.jenis === 'Tamu' ? 'Tamu' : 'KS', status: n.jenis === 'Tamu' ? 'Tamu' : 'Aktif', tempat: n.tempat || 'Palembang', kecamatan: '' }); }
        });
      });
      var gabung = (g[0].exists && g[0].data().gabung) || {};
      Object.keys(att).forEach(function (d) { var a = att[d]; Object.keys(gabung).forEach(function (from) { if (a[from] !== undefined) { if (a[gabung[from]] === undefined) a[gabung[from]] = a[from]; delete a[from]; } }); });
      return { ok: true, people: people, att: att, sesi: sesi, pic: (g[2].exists && g[2].data().pic) || [], waktu: new Date().toISOString() };
    } catch (e) { throw err(e); }
  }
  function watchDay(tanggal, cb) {
    if (!init()) return function () {};
    return db.collection('sesi').where('tanggal', '==', tanggal).onSnapshot(function (q) {
      var att = {}, ex = { baru: {}, tempat: [] };
      q.forEach(function (d) { var x = d.data(); ex.tempat.push(x.tempat);
        (x.hadir || []).forEach(function (id) { att[id] = x.tempat; });
        (x.baru || []).forEach(function (n) { ex.baru[n.id] = { jk: n.jk, tempat: n.tempat }; }); });
      cb(att, ex);
    }, function () {});
  }
  async function saveSesi(cfg, S) {
    var baru = S.baru.map(function (n) {
      if (!n.id) n.id = 'B' + cfg.tanggal.replace(/-/g, '').slice(2) + Math.random().toString(36).slice(2, 7);
      return { id: n.id, tmp: n.tmp, nama: n.nama, jk: n.jk, jenis: n.jenis, ket: n.ket || '', tempat: cfg.tempat === 'Gabungan' ? 'Palembang' : cfg.tempat };
    });
    var doc = { tanggal: cfg.tanggal, tempat: cfg.tempat, pic: cfg.pic, hadir: S.hadir.concat(baru.map(function (n) { return n.id; })),
      baru: baru, hitung: S.hitung === '' || S.hitung == null ? '' : Number(S.hitung), diubah: firebase.firestore.FieldValue.serverTimestamp() };
    try { await db.doc('sesi/' + cfg.tanggal + '_' + cfg.tempat).set(doc); } catch (e) { throw err(e); }
    return baru;
  }
  window.SidangDB = { EMAIL: EMAIL, init: init, login: login, waitUser: waitUser, load: load, watchDay: watchDay, saveSesi: saveSesi,
    raw: function () { init(); return { db: db, auth: auth }; } };
})();
