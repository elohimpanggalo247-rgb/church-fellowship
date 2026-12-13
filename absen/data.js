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
      var att = {}, ex = { baru: {}, tempat: [], docs: {} };
      q.forEach(function (d) { var x = d.data(); ex.tempat.push(x.tempat);
        var bid = {}; (x.baru || []).forEach(function (n) { bid[n.id] = 1; ex.baru[n.id] = { jk: n.jk, tempat: n.tempat }; });
        (x.hadir || []).forEach(function (id) { att[id] = x.tempat; });
        ex.docs[x.tempat] = { hadir: (x.hadir || []).filter(function (id) { return !bid[id]; }), baru: x.baru || [], pic: x.pic || '' }; });
      cb(att, ex);
    }, function () {});
  }
  function watchDoc(path, cb) {
    if (!init()) return function () {};
    var first = true;
    return db.doc(path).onSnapshot(function () { if (first) { first = false; return; } cb(); }, function () {});
  }
  function newId(tanggal) { return 'B' + tanggal.replace(/-/g, '').slice(2) + Math.random().toString(36).slice(2, 7); }
  /* Simpan absen. Beberapa PIC di tempat yang sama digabung: centangan baru (pend) ditambahkan,
     yang dihapus (rm) dikeluarkan, sisanya mengikuti yang sudah ada di server. replace:true menimpa. */
  async function saveSesi(cfg, S, opt) {
    opt = opt || {};
    var lok = cfg.tempat === 'Gabungan' ? 'Palembang' : cfg.tempat;
    var norm = function (n) { if (!n.id) n.id = newId(cfg.tanggal);
      return { id: n.id, tmp: n.tmp || '', nama: n.nama, jk: n.jk, jenis: n.jenis, ket: n.ket || '', tempat: n.tempat || lok }; };
    var ref = db.doc('sesi/' + cfg.tanggal + '_' + cfg.tempat);
    var hitungL = S.hitung === '' || S.hitung == null ? '' : Number(S.hitung);
    try {
      if (opt.replace) {
        var baru0 = S.baru.map(norm);
        await ref.set({ tanggal: cfg.tanggal, tempat: cfg.tempat, pic: cfg.pic, hadir: S.hadir.concat(baru0.map(function (n) { return n.id; })),
          baru: baru0, hitung: hitungL, diubah: firebase.firestore.FieldValue.serverTimestamp() });
        return { hadir: S.hadir.slice(), baru: baru0 };
      }
      return await db.runTransaction(async function (t) {
        var g = await t.get(ref), r = g.exists ? g.data() : {};
        var rb = r.baru || [], bid = {}; rb.forEach(function (n) { bid[n.id] = 1; });
        var rh = (r.hadir || []).filter(function (id) { return !bid[id]; });
        var rm = {}; (S.rm || []).forEach(function (id) { rm[id] = 1; });
        var set = {}, hadir = [];
        rh.concat(S.pend || []).forEach(function (id) { if (!rm[id] && !set[id]) { set[id] = 1; hadir.push(id); } });
        var rmB = {}; (S.rmB || []).forEach(function (id) { rmB[id] = 1; });
        var bm = {}, baru = [];
        rb.concat(S.baru.map(norm)).forEach(function (n) { if (!rmB[n.id]) bm[n.id] = n; });
        Object.keys(bm).forEach(function (k) { baru.push(bm[k]); });
        var pics = (r.pic ? String(r.pic).split(', ') : []); if (pics.indexOf(cfg.pic) < 0) pics.push(cfg.pic);
        t.set(ref, { tanggal: cfg.tanggal, tempat: cfg.tempat, pic: pics.join(', '), hadir: hadir.concat(baru.map(function (n) { return n.id; })),
          baru: baru, hitung: hitungL !== '' ? hitungL : (r.hitung == null ? '' : r.hitung), diubah: firebase.firestore.FieldValue.serverTimestamp() });
        return { hadir: hadir, baru: baru };
      });
    } catch (e) { throw err(e); }
  }
  window.SidangDB = { EMAIL: EMAIL, init: init, login: login, waitUser: waitUser, load: load, watchDay: watchDay, watchDoc: watchDoc, newId: newId, saveSesi: saveSesi,
    raw: function () { init(); return { db: db, auth: auth }; } };
})();
