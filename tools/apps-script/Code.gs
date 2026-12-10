/**
 * Absensi Sidang — penghubung Google Sheet untuk aplikasi absen dan Portal Sidang.
 * Pasang: Extensions → Apps Script di Google Sheet "Absensi Sidang", tempel seluruh isi file ini,
 * lalu Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone).
 * Keamanan: setiap permintaan wajib membawa PIN yang tercantum di sheet Pengaturan!B1.
 */
var TZ = 'Asia/Jakarta';

function sh_(n) { return SpreadsheetApp.getActive().getSheetByName(n); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function day_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  var s = String(v || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}
function pins_() {
  return String(sh_('Pengaturan').getRange('B1').getValue()).split(',')
    .map(function (s) { return s.trim(); }).filter(String);
}
function okPin_(p) { var l = pins_(); return l.length > 0 && l.indexOf(String(p || '').trim()) >= 0; }

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (!okPin_(p.pin)) return out_({ ok: false, error: 'pin' });
  if (p.hari) return out_(hari_(day_(p.hari)));
  return out_(data_());
}

function data_() {
  var J = sh_('Jemaat').getDataRange().getValues(); J.shift();
  var people = J.filter(function (r) { return String(r[0]) !== ''; }).map(function (r) {
    return { id: String(r[0]), nama: String(r[1]), panggilan: String(r[2] || ''), jk: String(r[3] || ''),
      kategori: String(r[4] || ''), status: String(r[5] || ''), tempat: String(r[6] || ''), kecamatan: String(r[7] || '') };
  });
  var A = sh_('Absen').getDataRange().getValues(); A.shift();
  var att = {};
  A.forEach(function (r) {
    var d = day_(r[0]); if (!d || r[2] === '') return;
    (att[d] = att[d] || {})[String(r[2])] = String(r[1] || '');
  });
  var S = sh_('Sesi').getDataRange().getValues(); S.shift();
  var sesi = S.filter(function (r) { return day_(r[0]); }).map(function (r) {
    return { tanggal: day_(r[0]), tempat: String(r[1]), pic: String(r[2]), hitung: r[3] === '' ? null : Number(r[3]) };
  });
  var G = sh_('Pengaturan').getRange('A4:A60').getValues();
  var pic = G.map(function (r) { return String(r[0]).trim(); }).filter(String);
  return { ok: true, people: people, att: att, sesi: sesi, pic: pic, waktu: new Date().toISOString() };
}

// Ringan: siapa saja yang sudah dicentang pada satu tanggal (untuk sinkron antar-PIC).
function hari_(tanggal) {
  var A = sh_('Absen'), n = A.getLastRow(), att = {};
  if (n > 1) {
    var from = Math.max(2, n - 1500), v = A.getRange(from, 1, n - from + 1, 3).getValues();
    v.forEach(function (r) { if (day_(r[0]) === tanggal) att[String(r[2])] = String(r[1] || ''); });
  }
  return { ok: true, hari: tanggal, att: att, waktu: new Date().toISOString() };
}

function doPost(e) {
  var b;
  try { b = JSON.parse(e.postData.contents); } catch (x) { return out_({ ok: false, error: 'format' }); }
  if (!okPin_(b.pin)) return out_({ ok: false, error: 'pin' });
  var tanggal = day_(b.tanggal), tempat = String(b.tempat || '').trim(), pic = String(b.pic || '').trim();
  if (!tanggal || !tempat || !pic) return out_({ ok: false, error: 'lengkapi tanggal, tempat, dan PIC' });
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var now = new Date(), J = sh_('Jemaat'), baru = {};
    (b.baru || []).forEach(function (n) {
      var nama = String(n.nama || '').trim(); if (!nama) return;
      var id = 'B' + Utilities.formatDate(now, TZ, 'yyMMdd') + Math.floor(Math.random() * 90000 + 10000);
      var tamu = n.jenis === 'Tamu';
      J.appendRow([id, nama, '', n.jk === 'L' ? 'L' : 'P', tamu ? 'Tamu' : 'KS', tamu ? 'Tamu' : 'Aktif',
        tempat === 'Gabungan' ? 'Palembang' : tempat, String(n.kecamatan || ''), '',
        'ditambah ' + pic + ' ' + tanggal + (n.ket ? '; ' + n.ket : '')]);
      baru[String(n.tmp || nama)] = id;
    });
    var A = sh_('Absen'), v = A.getDataRange().getValues(), del = [];
    for (var i = 1; i < v.length; i++) if (day_(v[i][0]) === tanggal && String(v[i][1]) === tempat) del.push(i + 1);
    for (var j = del.length - 1; j >= 0;) {   // hapus per blok berurutan, dari bawah
      var end = del[j], start = end;
      while (j > 0 && del[j - 1] === start - 1) { start--; j--; }
      A.deleteRows(start, end - start + 1); j--;
    }
    var ids = (b.hadir || []).map(String).concat(Object.keys(baru).map(function (k) { return baru[k]; }));
    var seen = {}, rows = [];
    ids.forEach(function (id) { if (!seen[id]) { seen[id] = 1; rows.push([tanggal, tempat, id, pic, now]); } });
    if (rows.length) {
      var r0 = A.getLastRow() + 1;
      A.getRange(r0, 1, rows.length, 1).setNumberFormat('@');
      A.getRange(r0, 1, rows.length, 5).setValues(rows);
    }
    var S = sh_('Sesi'), sv = S.getDataRange().getValues();
    for (var k = sv.length - 1; k >= 1; k--) if (day_(sv[k][0]) === tanggal && String(sv[k][1]) === tempat) S.deleteRow(k + 1);
    var sr = S.getLastRow() + 1;
    S.getRange(sr, 1).setNumberFormat('@');
    S.getRange(sr, 1, 1, 7).setValues([[tanggal, tempat, pic, b.hitung === '' || b.hitung == null ? '' : Number(b.hitung), rows.length, Object.keys(baru).length, now]]);
    return out_({ ok: true, tersimpan: rows.length, baru: baru });
  } finally { lock.releaseLock(); }
}
