/**
 * ====================================================================
 * BACKEND V2.3.1 - KOPERASI SMAN 1 BANJAR (MULTI-YEAR & MEMBER SETTLEMENT ENGINE)
 * Target Spreadsheet ID: 1MGtwOQkaNr4Y3Sfni5qjHWVOPmJt0Z95VOu94GSu3MQ
 * Fitur Tambahan V2.3.1:
 *  - Fix ReferenceError: Mengganti semua fungsi num() dengan cleanNumber() di server side.
 *  - Multi-Year Historical Preservation (data abadi tersimpan lintas tahun).
 *  - 1-Click Member Settlement: Kalkulator Hak Simpanan, SHU, & Potongan Hutang
 *    untuk anggota Pensiun, Meninggal, atau Mengundurkan Diri.
 *  - Auto Settlement Journal & Berita Acara Kwitansi.
 * ====================================================================
 */

const SPREADSHEET_ID = '1TZRniHCASSJsjtNlCtdtFmpQnnTpNPaOOfT-iXf9Ao4';
const TIMEZONE = Session.getScriptTimeZone();
const JASA_RATE = 0.01;   // Jasa 1% per bulan
const ADMIN_RATE = 0.01;  // Administrasi pencairan 1%

const SCHEMA = {
  Anggota: [
    'ID Anggota', 'Nama Anggota', 'No HP', 'Tanggal Daftar', 
    'Simpanan Pokok Awal', 'Simpanan Wajib Awal', 'Sisa Pinjaman Awal', 'Sisa Pinjaman Awal Sekarang', 
    'Tahun Saldo Awal', 'Tenor Awal', 'Sisa Tenor Awal', 'Status Anggota', 'Tanggal Keluar'
  ],
  Simpanan: ['ID Simpanan', 'Nama Anggota', 'Bulan Buku', 'Tahun Buku', 'Simpanan Pokok', 'Simpanan Wajib', 'Total', 'Tanggal Input'],
  Pinjaman: ['ID Pinjaman', 'Nama Anggota', 'Jumlah Pinjaman', 'Tenor', 'Status', 'Tanggal Pengajuan', 'Angsuran Bulanan', 'Sisa Pinjaman', 'Sisa Tenor', 'Tahun Pinjaman'],
  ArusKas: ['ID Transaksi', 'Tanggal', 'Jenis Kas', 'Kategori', 'Keterangan', 'Nominal Masuk', 'Nominal Keluar', 'Ref', 'Saluran'],
  Pengaturan: ['Kunci', 'Nilai', 'Keterangan']
};

const NUM_KEYS = [
  'jumlahpinjaman', 'sisapinjaman', 'angsuranbulanan', 'total', 'simpananpokok', 'simpananwajib',
  'nominalmasuk', 'nominalkeluar', 'tenor', 'tahunbuku', 'simpananpokokawal', 'simpananwajibawal',
  'sisapinjamanawal', 'sisapinjamanawalsekarang', 'tahunsaldoawal', 'tenorawal', 'sisatenorawal',
  'sisatenor', 'tahunpinjaman'
];
const DATE_KEYS = { tanggal: 1, tanggalinput: 1, tanggalpengajuan: 1, tanggaldaftar: 2, tanggalkeluar: 2 };
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    const secret = PropertiesService.getScriptProperties().getProperty('KOPSEK_API_SECRET');
    if (p.action && secret && p.secret === secret) {
      const handlers = {
        getKoperasiData, getDatabaseInfo, getMemberSettlement
      };
      if (Object.prototype.hasOwnProperty.call(handlers, p.action)) {
        const args = p.args ? JSON.parse(p.args) : [];
        const result = handlers[p.action](...args);
        return ContentService.createTextOutput(JSON.stringify(result))
          .setMimeType(ContentService.MimeType.JSON);
      }
    }
    return ContentService.createTextOutput(JSON.stringify({
      success: true,
      status: 'ONLINE',
      app: 'API Koperasi SMAN 1 Banjar V2.3.1',
      message: 'Backend aktif. Gunakan POST /api/kopsek dari Web App Vercel.'
    })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({
      success: false,
      error: String((err && err.message) || err)
    })).setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const secret = PropertiesService.getScriptProperties().getProperty('KOPSEK_API_SECRET');
    if (!secret || body.secret !== secret) {
      return ContentService.createTextOutput(JSON.stringify({success:false,error:'Akses API tidak sah.'}))
        .setMimeType(ContentService.MimeType.JSON);
    }
    const handlers = {
      getKoperasiData, addAnggota, addSaldoAwal, addSimpanan, editSimpanan,
      addPinjaman, addPinjamanKompensasi, updateStatusPinjaman, addBiayaPengeluaran, deleteBiayaPengeluaran,
      getMemberSettlement, processMemberExit, getDatabaseInfo
    };
    const action = String(body.action || '');
    if (!Object.prototype.hasOwnProperty.call(handlers, action)) throw new Error('Aksi API tidak diizinkan.');
    const args = Array.isArray(body.args) ? body.args : [];
    const result = handlers[action](...args);
    return ContentService.createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({success:false,error:String(err && err.message || err)}))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

let _ss = null;
function getSpreadsheet() {
  if (_ss) return _ss;
  try {
    _ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  } catch (e) {
    console.warn('Fallback ke Active Spreadsheet: ' + e);
    _ss = SpreadsheetApp.getActiveSpreadsheet();
  }
  return _ss;
}

const key_ = h => String(h).toLowerCase().replace(/\s+/g, '');
const pad2_ = n => ('0' + n).slice(-2);
const today_ = () => Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd');
const nowStr_ = () => Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
const thisYear_ = () => Number(Utilities.formatDate(new Date(), TIMEZONE, 'yyyy'));

/* ===== PERIODE BUKU OTOMATIS =====
 * Periode awal tetap 2025. Periode minimal sampai 2030 (5 tahun + tahun berjalan).
 * Setelah 2030 lewat, tahun baru (2031, 2032, dst) otomatis ditambahkan mengikuti
 * tanggal sistem, tanpa perlu mengubah kode lagi. Data lama TIDAK pernah dihapus. */
const PERIODE_AWAL = 2025;
const PERIODE_MIN_AKHIR = 2030;
const rp_ = n => 'Rp ' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');

function cleanNumber(val) {
  if (val === undefined || val === null || val === '') return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  let str = val.toString().replace(/[^\d.,-]/g, '');
  if (str.includes('.') && str.includes(',')) {
    str = str.replace(/\./g, '').replace(/,/g, '.');
  } else if (str.includes(',')) {
    str = str.replace(/,/g, '.');
  } else if (str.includes('.')) {
    const dotCount = (str.match(/\./g) || []).length;
    if (dotCount > 1 || /\.\d{3}$/.test(str)) str = str.replace(/\./g, '');
  }
  const parsed = parseFloat(str);
  return isNaN(parsed) ? 0 : parsed;
}

const num_ = cleanNumber; // Alias agar aman jika dipanggil

function fmtDate_(v, withTime) {
  if (!v) return '';
  if (v instanceof Date) return Utilities.formatDate(v, TIMEZONE, withTime ? 'yyyy-MM-dd HH:mm:ss' : 'yyyy-MM-dd');
  const s = String(v).trim();
  const m1 = s.match(/^(\d{1,2})[\/\.-](\d{1,2})[\/\.-](\d{4})/);
  if (m1) return m1[3] + '-' + pad2_(m1[2]) + '-' + pad2_(m1[1]);
  const m2 = s.match(/^(\d{4})[\/\.-](\d{1,2})[\/\.-](\d{1,2})/);
  if (m2) return m2[1] + '-' + pad2_(m2[2]) + '-' + pad2_(m2[3]);
  return withTime ? s.slice(0, 19) : s.slice(0, 10);
}

function cacheGet_() {
  try {
    const c = CacheService.getScriptCache();
    const n = Number(c.get('kop_n'));
    if (!n) return null;
    const keys = [];
    for (let i = 0; i < n; i++) keys.push('kop_' + i);
    const parts = c.getAll(keys);
    let s = '';
    for (let i = 0; i < n; i++) {
      if (parts['kop_' + i] == null) return null;
      s += parts['kop_' + i];
    }
    return JSON.parse(s);
  } catch (e) { return null; }
}

function cachePut_(obj) {
  try {
    const s = JSON.stringify(obj), size = 30000, n = Math.ceil(s.length / size), o = { kop_n: String(n) };
    for (let i = 0; i < n; i++) o['kop_' + i] = s.substr(i * size, size);
    CacheService.getScriptCache().putAll(o, 600);
  } catch (e) {}
}

function cacheClear_() {
  try {
    const c = CacheService.getScriptCache();
    const n = Number(c.get('kop_n')) || 0;
    const keys = ['kop_n'];
    for (let i = 0; i < n; i++) keys.push('kop_' + i);
    c.removeAll(keys);
  } catch (e) {}
}

function ensureSchema_(force) {
  const props = PropertiesService.getScriptProperties();
  if (!force && props.getProperty('schema_v') === 'v2.3') return;
  const ss = getSpreadsheet();
  if (!ss) throw new Error('Spreadsheet tidak dapat diakses.');
  
  Object.keys(SCHEMA).forEach(name => {
    const want = SCHEMA[name];
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const lastCol = sh.getLastColumn();
    const have = lastCol > 0 ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(key_) : [];
    if (!have.some(h => h !== '')) {
      sh.getRange(1, 1, 1, want.length).setValues([want]);
    } else {
      want.forEach(h => {
        if (have.indexOf(key_(h)) === -1) {
          sh.getRange(1, sh.getLastColumn() + 1).setValue(h);
        }
      });
    }
    sh.getRange(1, 1, 1, sh.getLastColumn()).setFontWeight('bold').setBackground('#11223F').setFontColor('#FFFFFF');
    sh.setFrozenRows(1);
  });
  const shSet = ss.getSheetByName('Pengaturan');
  if (shSet && shSet.getLastRow() < 2) {
    shSet.getRange(2, 1, 6, 3).setValues([
      ['nama_koperasi', 'KOPERASI SATYA WAHANA WIDYA DANA', 'Nama resmi koperasi'],
      ['nama_sekolah', 'SMA NEGERI 1 BANJAR', 'Unit sekolah'],
      ['tempat_surat', 'Banyuatis', 'Tempat penandatanganan dokumen/laporan'],
      ['ketua_nama', 'Putu Yasawan', 'Ketua Koperasi SWWD'],
      ['bendahara_nama', 'Ni Putu Yayuk Ari Santini', 'Bendahara Koperasi SWWD'],
      ['kas_tunai_awal', 11004000, 'Saldo Kas Tunai di tangan Bendahara']
    ]);
  }
  props.setProperty('schema_v', 'v2.4');
}

function rows_(name) {
  const sh = getSpreadsheet().getSheetByName(name);
  if (!sh) return [];
  const v = sh.getDataRange().getValues();
  if (v.length < 2) return [];
  const heads = v[0].map(key_);
  const out = [];
  for (let i = 1; i < v.length; i++) {
    const r = v[i];
    const o = { _row: i + 1 };
    let has = false;
    for (let j = 0; j < heads.length; j++) {
      let x = r[j];
      const k = heads[j];
      if (x !== '' && x !== null && x !== undefined) has = true;
      if (NUM_KEYS.indexOf(k) !== -1) {
        x = (k === 'sisatenor' && x === '') ? '' : cleanNumber(x);
      } else if (DATE_KEYS[k]) {
        x = fmtDate_(x, DATE_KEYS[k] === 2);
      } else if (k === 'nohp' && typeof x === 'number') {
        x = '0' + x;
      } else {
        x = (x === null || x === undefined) ? '' : String(x);
      }
      o[k] = x;
    }
    if (has) {
      if (name === 'Anggota' && !o.statusanggota) o.statusanggota = 'Aktif';
      out.push(o);
    }
  }
  return out;
}

function appendObjs_(name, objs) {
  if (!objs.length) return;
  const sh = getSpreadsheet().getSheetByName(name);
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(key_);
  const data = objs.map(o => head.map(k => (o[k] === undefined ? '' : o[k])));
  sh.getRange(sh.getLastRow() + 1, 1, data.length, head.length).setValues(data);
}

function updateObj_(name, row, obj) {
  const sh = getSpreadsheet().getSheetByName(name);
  const lc = sh.getLastColumn();
  const rg = sh.getRange(row, 1, 1, lc);
  const v = rg.getValues();
  const head = sh.getRange(1, 1, 1, lc).getValues()[0].map(key_);
  Object.keys(obj).forEach(k => {
    const i = head.indexOf(k);
    if (i > -1) v[0][i] = obj[k];
  });
  rg.setValues(v);
}

function idGen_(name, prefix, pad) {
  const sh = getSpreadsheet().getSheetByName(name);
  const n = sh.getLastRow();
  const re = new RegExp('^' + prefix + '-(\\d+)$');
  let max = 0;
  if (n > 1) {
    sh.getRange(2, 1, n - 1, 1).getValues().forEach(r => {
      const m = re.exec(String(r[0]).trim());
      if (m) max = Math.max(max, Number(m[1]));
    });
  }
  return () => prefix + '-' + String(++max).padStart(pad, '0');
}

function findMember_(nama) {
  const t = String(nama || '').trim().toLowerCase();
  if (!t) throw new Error('Nama anggota wajib dipilih!');
  const m = rows_('Anggota').find(a => a.namaanggota.trim().toLowerCase() === t);
  if (!m) throw new Error('Anggota "' + nama + '" tidak ditemukan!');
  return m;
}

function kasObj_(id, tgl, kategori, ket, masuk, keluar, ref, saluran) {
  const pasif = ['Jasa Pinjaman', 'Biaya Administrasi'].indexOf(kategori) !== -1 || keluar > 0 && kategori !== 'Penyaluran Pinjaman';
  return {
    idtransaksi: id, tanggal: tgl, jeniskas: pasif ? 'Pasif' : 'Aktif', kategori: kategori,
    keterangan: ket, nominalmasuk: masuk || 0, nominalkeluar: keluar || 0, ref: ref || '',
    saluran: saluran || 'Bank'
  };
}

function getPengaturan_() {
  const cfg = {
    nama_koperasi: 'KOPERASI SATYA WAHANA WIDYA DANA',
    nama_sekolah: 'SMA NEGERI 1 BANJAR',
    tempat_surat: 'Banyuatis',
    ketua_nama: 'Putu Yasawan',
    bendahara_nama: 'Ni Putu Yayuk Ari Santini',
    kas_tunai_awal: 11004000
  };
  try {
    rows_('Pengaturan').forEach(r => {
      const k = String(r.kunci || '').trim();
      if (k) cfg[k] = (k === 'kas_tunai_awal') ? cleanNumber(r.nilai) : String(r.nilai || '').trim();
    });
  } catch (e) {}
  return cfg;
}

function buildData_() {
  const anggota = rows_('Anggota');
  const simpanan = rows_('Simpanan');
  const pinjaman = rows_('Pinjaman');
  const aruskas = rows_('ArusKas').filter(k => !/^Penyaluran Saldo Awal Pinjaman/i.test(k.keterangan));

  const yearSet = new Set();
  const akhirPeriode = Math.max(PERIODE_MIN_AKHIR, thisYear_());
  for (let y = PERIODE_AWAL; y <= akhirPeriode; y++) yearSet.add(y);

  anggota.forEach(a => { if (cleanNumber(a.tahunsaldoawal) > 0) yearSet.add(Number(a.tahunsaldoawal)); });
  simpanan.forEach(s => { if (cleanNumber(s.tahunbuku) > 0) yearSet.add(Number(s.tahunbuku)); });
  pinjaman.forEach(p => {
    if (!(cleanNumber(p.tahunpinjaman) > 0)) {
      const m = /^PJN-(\d{4})-/.exec(p.idpinjaman);
      p.tahunpinjaman = m ? Number(m[1]) : (Number(String(p.tanggalpengajuan).slice(0, 4)) || thisYear_());
    }
    yearSet.add(Number(p.tahunpinjaman));
    if (cleanNumber(p.sisapinjaman) <= 0) {
      p.sisapinjaman = 0; p.sisatenor = 0; p.status = 'Lunas';
    } else if (p.sisatenor === '' || p.sisatenor === undefined) {
      if (cleanNumber(p.angsuranbulanan) > 0) p.sisatenor = Math.max(1, Math.round(cleanNumber(p.sisapinjaman) / cleanNumber(p.angsuranbulanan)));
      else p.sisatenor = p.tenor || 0;
    }
  });

  aruskas.forEach(k => {
    const yr = Number(String(k.tanggal).slice(0, 4));
    if (yr > 2000) yearSet.add(yr);
  });

  const availableYears = Array.from(yearSet).sort((a, b) => a - b);

  aruskas.forEach(k => { if (!k.saluran) k.saluran = 'Bank'; });

  return {
    success: true,
    anggota: anggota,
    simpanan: simpanan,
    pinjaman: pinjaman,
    aruskas: aruskas,
    pengaturan: getPengaturan_(),
    availableYears: availableYears,
    currentYear: thisYear_(),
    ts: Date.now()
  };
}

function getKoperasiData(force) {
  try {
    ensureSchema_();
    if (!force) {
      const c = cacheGet_();
      if (c) return c;
    }
    const d = buildData_();
    cachePut_(d);
    return d;
  } catch (e) {
    console.error('getKoperasiData: ' + e);
    return { success: false, error: String(e) };
  }
}

function tx_(fn) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    ensureSchema_();
    const message = fn();
    SpreadsheetApp.flush();
    cacheClear_();
    const data = buildData_();
    cachePut_(data);
    return { success: true, message: message, data: data };
  } catch (e) {
    return { success: false, error: (e && e.message) ? e.message : String(e) };
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

function addAnggota(nama, noHp) {
  return tx_(() => {
    nama = String(nama || '').trim();
    if (!nama) throw new Error('Nama Anggota tidak boleh kosong!');
    if (rows_('Anggota').some(a => a.namaanggota.trim().toLowerCase() === nama.toLowerCase())) {
      throw new Error('Anggota "' + nama + '" sudah terdaftar.');
    }
    const id = idGen_('Anggota', 'ANG', 3)();
    appendObjs_('Anggota', [{
      idanggota: id, namaanggota: nama, nohp: '', tanggaldaftar: nowStr_(),
      simpananpokokawal: 0, simpananwajibawal: 0, sisapinjamanawal: 0, sisapinjamanawalsekarang: 0,
      tahunsaldoawal: thisYear_(), tenorawal: 12, sisatenorawal: 0,
      statusanggota: 'Aktif', tanggalkeluar: ''
    }]);
    const sh = getSpreadsheet().getSheetByName('Anggota');
    const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(key_);
    const c = head.indexOf('nohp') + 1;
    if (c > 0) sh.getRange(sh.getLastRow(), c).setNumberFormat('@').setValue(String(noHp || '-').trim() || '-');
    return 'Anggota ' + nama + ' berhasil didaftarkan dengan ID ' + id + '!';
  });
}

function addSaldoAwal(nama, tahunAwal, pokokAwal, wajibAwal, pinjamanAwal, tenorAwal) {
  return tx_(() => {
    const ang = findMember_(nama);
    const sp = Math.max(0, Math.round(cleanNumber(pokokAwal)));
    const sw = Math.max(0, Math.round(cleanNumber(wajibAwal)));
    const pj = Math.max(0, Math.round(cleanNumber(pinjamanAwal)));
    const thn = Math.round(cleanNumber(tahunAwal)) || thisYear_();
    const tnr = Math.round(cleanNumber(tenorAwal)) || 12;
    if (pj > 0 && tnr < 1) throw new Error('Sisa tenor minimal 1 bulan!');
    const angsuran = pj > 0 ? Math.round(pj / tnr) : 0;

    updateObj_('Anggota', ang._row, {
      simpananpokokawal: sp, simpananwajibawal: sw, sisapinjamanawal: pj, sisapinjamanawalsekarang: pj,
      tahunsaldoawal: thn, tenorawal: tnr, sisatenorawal: pj > 0 ? tnr : 0
    });

    const targetId = 'PJN-' + thn + '-' + ang.idanggota;
    const loan = rows_('Pinjaman').find(p => p.idpinjaman === targetId || (p.namaanggota.trim().toLowerCase() === ang.namaanggota.trim().toLowerCase() && cleanNumber(p.tahunpinjaman) === thn));
    
    if (pj > 0) {
      const data = {
        namaanggota: ang.namaanggota, jumlahpinjaman: pj, tenor: tnr, status: 'Disetujui',
        angsuranbulanan: angsuran, sisapinjaman: pj, sisatenor: tnr, tahunpinjaman: thn
      };
      if (loan) updateObj_('Pinjaman', loan._row, data);
      else {
        data.idpinjaman = targetId; data.tanggalpengajuan = thn + '-01-01';
        appendObjs_('Pinjaman', [data]);
      }
    } else if (loan) {
      updateObj_('Pinjaman', loan._row, { sisapinjaman: 0, sisatenor: 0, status: 'Lunas' });
    }
    return 'Saldo awal tahun ' + thn + ' atas nama ' + ang.namaanggota + ' berhasil disinkronkan!';
  });
}

function addSimpanan(nama, bulan, tahun, pokok, wajib) {
  return tx_(() => {
    const ang = findMember_(nama);
    const p = Math.round(cleanNumber(pokok));
    const w = Math.round(cleanNumber(wajib));
    if (p < 0 || w < 0) throw new Error('Nominal tidak boleh negatif!');
    if (p + w <= 0) throw new Error('Nominal setoran harus lebih dari 0!');
    if (BULAN.indexOf(bulan) === -1) throw new Error('Bulan buku tidak valid!');
    const thn = Math.round(cleanNumber(tahun)) || thisYear_();
    const tgl = today_();
    const idS = idGen_('Simpanan', 'SMP', 3)();
    const nextTrx = idGen_('ArusKas', 'TRX', 4);
    const ket = ang.namaanggota + ' (' + bulan + ' ' + thn + ')';
    const kas = [];
    const notes = [];

    if (w > 0) kas.push(kasObj_(nextTrx(), tgl, 'Simpanan Wajib', 'Simpanan Wajib ' + ket, w, 0, idS));

    let sisaBayar = p;
    if (p > 0) {
      const loans = rows_('Pinjaman')
        .filter(l => l.namaanggota.trim().toLowerCase() === ang.namaanggota.trim().toLowerCase() && l.status === 'Disetujui' && cleanNumber(l.sisapinjaman) > 0)
        .sort((a, b) => (cleanNumber(a.tahunpinjaman) - cleanNumber(b.tahunpinjaman)) || (a._row - b._row));

      loans.forEach(l => {
        if (sisaBayar <= 0) return;
        const dasarJasa = cleanNumber(l.jumlahpinjaman) > 0 ? cleanNumber(l.jumlahpinjaman) : cleanNumber(l.sisapinjaman);
        const jasa = Math.min(sisaBayar, Math.round(dasarJasa * JASA_RATE));
        const pokokBersih = Math.min(sisaBayar - jasa, cleanNumber(l.sisapinjaman));
        const sisaBaru = cleanNumber(l.sisapinjaman) - pokokBersih;
        const angs = cleanNumber(l.angsuranbulanan) > 0 ? cleanNumber(l.angsuranbulanan) : Math.round(cleanNumber(l.jumlahpinjaman) / (cleanNumber(l.tenor) || 1));
        const sisaTenor = sisaBaru <= 0 ? 0 : (angs > 0 ? Math.max(1, Math.round(sisaBaru / angs)) : cleanNumber(l.sisatenor));

        updateObj_('Pinjaman', l._row, {
          sisapinjaman: sisaBaru, sisatenor: sisaTenor, status: sisaBaru <= 0 ? 'Lunas' : 'Disetujui'
        });

        if (pokokBersih > 0) kas.push(kasObj_(nextTrx(), tgl, 'Pengembalian Pokok', 'Pengembalian Pokok Pinjaman ' + ang.namaanggota + ' (' + l.idpinjaman + ')', pokokBersih, 0, idS));
        if (jasa > 0) kas.push(kasObj_(nextTrx(), tgl, 'Jasa Pinjaman', 'Pendapatan Jasa Bunga 1% ' + ang.namaanggota + ' (' + l.idpinjaman + ')', jasa, 0, idS));
        sisaBayar -= (jasa + pokokBersih);

        if (new RegExp('^PJN-\\d{4}-' + ang.idanggota + '$').test(l.idpinjaman)) {
          updateObj_('Anggota', ang._row, { sisapinjamanawalsekarang: sisaBaru, sisatenorawal: sisaTenor });
        }
        notes.push(l.idpinjaman + ': sisa ' + rp_(sisaBaru) + (sisaBaru > 0 ? ' (' + sisaTenor + 'x lagi)' : ' (LUNAS)'));
      });

      if (sisaBayar > 0) kas.push(kasObj_(nextTrx(), tgl, 'Simpanan Pokok', 'Simpanan Pokok ' + ket, sisaBayar, 0, idS));
    }

    appendObjs_('Simpanan', [{
      idsimpanan: idS, namaanggota: ang.namaanggota, bulanbuku: bulan, tahunbuku: thn,
      simpananpokok: p, simpananwajib: w, total: p + w, tanggalinput: tgl
    }]);
    appendObjs_('ArusKas', kas);

    return 'Setoran ' + ang.namaanggota + ' sebesar ' + rp_(p + w) + ' berhasil disimpan.' + (notes.length ? ' Mutasi Pinjaman: ' + notes.join(', ') : '');
  });
}

function editSimpanan(idSimpanan, nama, bulan, tahun, pokok, wajib) {
  return tx_(() => {
    const id = String(idSimpanan || '').trim().toLowerCase();
    const s = rows_('Simpanan').find(r => r.idsimpanan.trim().toLowerCase() === id);
    if (!s) throw new Error('ID Simpanan tidak ditemukan!');
    const p = Math.round(cleanNumber(pokok));
    const w = Math.round(cleanNumber(wajib));
    if (p < 0 || w < 0) throw new Error('Nominal tidak boleh negatif!');
    if (BULAN.indexOf(bulan) === -1) throw new Error('Bulan buku tidak valid!');
    const thn = Math.round(cleanNumber(tahun)) || s.tahunbuku;

    const kas = rows_('ArusKas');
    const oldKet = s.namaanggota + ' (' + s.bulanbuku + ' ' + s.tahunbuku + ')';
    const newKet = s.namaanggota + ' (' + bulan + ' ' + thn + ')';
    const findKas = kat => kas.find(k => k.kategori === kat && (k.ref === s.idsimpanan || (!k.ref && k.keterangan === kat + ' ' + oldKet)));
    const usedForLoan = kas.some(k => k.ref === s.idsimpanan && (k.kategori === 'Pengembalian Pokok' || k.kategori === 'Jasa Pinjaman'));
    const kasPokok = findKas('Simpanan Pokok');

    if (p !== s.simpananpokok && (usedForLoan || (!kasPokok && s.simpananpokok > 0))) {
      throw new Error('Cicilan pokok transaksi ini sudah dialokasikan untuk pemotongan pinjaman. Koreksi harus dilakukan berhati-hati.');
    }

    const deletes = [];
    const nextTrx = idGen_('ArusKas', 'TRX', 4);
    const adds = [];
    const apply = (kat, nominal) => {
      const row = findKas(kat);
      if (row) {
        if (nominal > 0) updateObj_('ArusKas', row._row, { nominalmasuk: nominal, keterangan: kat + ' ' + newKet, ref: s.idsimpanan });
        else deletes.push(row._row);
      } else if (nominal > 0) {
        adds.push(kasObj_(nextTrx(), today_(), kat, kat + ' ' + newKet, nominal, 0, s.idsimpanan));
      }
    };
    apply('Simpanan Wajib', w);
    if (!usedForLoan) apply('Simpanan Pokok', p);
    deletes.sort((a, b) => b - a).forEach(r => getSpreadsheet().getSheetByName('ArusKas').deleteRow(r));
    appendObjs_('ArusKas', adds);

    updateObj_('Simpanan', s._row, { bulanbuku: bulan, tahunbuku: thn, simpananpokok: p, simpananwajib: w, total: p + w });
    return 'Koreksi setoran simpanan ' + s.idsimpanan + ' tersimpan!';
  });
}

function addPinjaman(nama, jumlah, tenor) {
  return tx_(() => {
    const ang = findMember_(nama);
    const jlh = Math.round(cleanNumber(jumlah));
    const tnr = Math.round(cleanNumber(tenor)) || 12;
    if (jlh <= 0) throw new Error('Nominal pinjaman harus lebih dari 0!');
    if (tnr < 1) throw new Error('Tenor minimal 1 bulan!');
    const id = idGen_('Pinjaman', 'PJN', 3)();
    appendObjs_('Pinjaman', [{
      idpinjaman: id, namaanggota: ang.namaanggota, jumlahpinjaman: jlh, tenor: tnr, status: 'Pending',
      tanggalpengajuan: today_(), angsuranbulanan: Math.round(jlh / tnr), sisapinjaman: jlh, sisatenor: tnr, tahunpinjaman: thisYear_()
    }]);
    return 'Pengajuan pinjaman baru ' + id + ' (' + ang.namaanggota + ') berhasil dicatat.';
  });
}

function addPinjamanKompensasi(nama, plafonBaru, tenor, angsuranBulanan, keterangan) {
  return tx_(() => {
    const ang = findMember_(nama);
    const plaf = Math.round(cleanNumber(plafonBaru));
    const tnr = Math.round(cleanNumber(tenor)) || 12;
    if (plaf <= 0) throw new Error('Plafon pinjaman baru harus lebih dari 0!');
    if (tnr < 1) throw new Error('Tenor minimal 1 bulan!');

    const aktifLoans = rows_('Pinjaman').filter(
      p => p.namaanggota.trim().toLowerCase() === ang.namaanggota.trim().toLowerCase() &&
           p.status === 'Disetujui' && cleanNumber(p.sisapinjaman) > 0
    );
    const sisaLama = aktifLoans.reduce((a, b) => a + cleanNumber(b.sisapinjaman), 0);
    if (plaf <= sisaLama) {
      throw new Error('Plafon pinjaman baru (' + rp_(plaf) + ') harus lebih besar dari sisa pokok pinjaman lama (' + rp_(sisaLama) + ').');
    }

    const tambahanBaru = plaf - sisaLama;
    const admin = Math.round(tambahanBaru * ADMIN_RATE);
    const danaBersih = tambahanBaru - admin;
    const angs = Math.round(cleanNumber(angsuranBulanan)) > 0 ? Math.round(cleanNumber(angsuranBulanan)) : Math.round(plaf / tnr);
    const tgl = today_();

    // 1. Lunasi pinjaman lama
    aktifLoans.forEach(l => {
      updateObj_('Pinjaman', l._row, { status: 'Lunas', sisapinjaman: 0, sisatenor: 0 });
    });
    if (cleanNumber(ang.sisapinjamanawalsekarang) > 0) {
      updateObj_('Anggota', ang._row, { sisapinjamanawalsekarang: 0, sisatenorawal: 0 });
    }

    // 2. Buat pinjaman baru dengan plafon penuh setelah kompensasi
    const idBaru = idGen_('Pinjaman', 'PJN', 3)();
    appendObjs_('Pinjaman', [{
      idpinjaman: idBaru,
      namaanggota: ang.namaanggota,
      jumlahpinjaman: plaf,
      tenor: tnr,
      status: 'Disetujui',
      tanggalpengajuan: tgl,
      angsuranbulanan: angs,
      sisapinjaman: plaf,
      sisatenor: tnr,
      tahunpinjaman: thisYear_()
    }]);

    // 3. Catat mutasi kas bank: pencairan tambahan pinjaman baru & pendapatan admin 1%
    const nextTrx = idGen_('ArusKas', 'TRX', 4);
    const ketNote = String(keterangan || '').trim();
    const rowsKas = [
      kasObj_(
        nextTrx(), tgl, 'Penyaluran Pinjaman',
        'Pencairan Kompensasi ' + idBaru + ' - ' + ang.namaanggota + ' (Plafon ' + rp_(plaf) + ', Kompensasi Sisa ' + rp_(sisaLama) + ')' + (ketNote ? ' - ' + ketNote : ''),
        0, tambahanBaru, idBaru, 'Bank'
      )
    ];
    if (admin > 0) {
      rowsKas.push(
        kasObj_(
          nextTrx(), tgl, 'Biaya Administrasi',
          'Pendapatan Admin 1% Kompensasi ' + idBaru + ' - ' + ang.namaanggota,
          admin, 0, idBaru, 'Bank'
        )
      );
    }
    appendObjs_('ArusKas', rowsKas);

    return 'Pinjaman kompensasi ' + idBaru + ' (' + ang.namaanggota + ') berhasil diproses! Dana bersih diterima anggota: ' + rp_(danaBersih) + '.';
  });
}

function updateStatusPinjaman(idPinjaman, status) {
  return tx_(() => {
    if (['Disetujui', 'Ditolak', 'Lunas'].indexOf(status) === -1) throw new Error('Status tidak valid!');
    const l = rows_('Pinjaman').find(r => r.idpinjaman === idPinjaman);
    if (!l) throw new Error('ID Pinjaman tidak ditemukan!');
    
    if (status === 'Lunas') {
      updateObj_('Pinjaman', l._row, { status: 'Lunas', sisapinjaman: 0, sisatenor: 0 });
      return 'Pinjaman ' + idPinjaman + ' telah ditandai Lunas!';
    }

    if (l.status !== 'Pending') throw new Error('Pinjaman ini sudah berstatus ' + l.status + ' dan tidak dapat diproses lagi.');
    updateObj_('Pinjaman', l._row, { status: status });
    if (status === 'Disetujui') {
      const tgl = today_();
      const nextTrx = idGen_('ArusKas', 'TRX', 4);
      const admin = Math.round(cleanNumber(l.jumlahpinjaman) * ADMIN_RATE);
      const rowsKas = [kasObj_(nextTrx(), tgl, 'Penyaluran Pinjaman', 'Pencairan Dana ' + idPinjaman + ' - ' + l.namaanggota, 0, cleanNumber(l.jumlahpinjaman), idPinjaman)];
      if (admin > 0) rowsKas.push(kasObj_(nextTrx(), tgl, 'Biaya Administrasi', 'Pendapatan Admin 1% ' + idPinjaman + ' - ' + l.namaanggota, admin, 0, idPinjaman));
      appendObjs_('ArusKas', rowsKas);
    }
    return 'Pinjaman ' + idPinjaman + ' berhasil diubah menjadi ' + status + '.';
  });
}

function addBiayaPengeluaran(kategori, nominal, keterangan, tanggal, saluran) {
  return tx_(() => {
    const n = Math.round(cleanNumber(nominal));
    if (!kategori) throw new Error('Kategori pengeluaran wajib diisi!');
    if (n <= 0) throw new Error('Nominal pengeluaran harus lebih dari 0!');
    const tgl = fmtDate_(tanggal) || today_();
    const id = idGen_('ArusKas', 'TRX', 4)();
    const sal = (saluran === 'Tunai') ? 'Tunai' : 'Bank';
    appendObjs_('ArusKas', [kasObj_(id, tgl, kategori, String(keterangan || '').trim() || ('Biaya ' + kategori), 0, n, '', sal)]);
    return 'Pengeluaran kas (' + sal + ') ' + rp_(n) + ' berhasil dibukukan.';
  });
}

function deleteBiayaPengeluaran(idTransaksi) {
  return tx_(() => {
    const id = String(idTransaksi || '').trim();
    if (!id) throw new Error('ID Transaksi tidak valid!');
    const allKas = rows_('ArusKas');
    const target = allKas.find(k => String(k.idtransaksi).trim() === id);
    if (!target) throw new Error('Transaksi ' + id + ' tidak ditemukan di ArusKas.');

    const protectedKat = [
      'Simpanan Pokok', 'Simpanan Wajib', 'Pengembalian Pokok',
      'Jasa Pinjaman', 'Biaya Administrasi', 'Penyaluran Pinjaman', 'Pengembalian Simpanan'
    ];
    if (protectedKat.indexOf(target.kategori) !== -1 || cleanNumber(target.nominalmasuk) > 0) {
      throw new Error('Transaksi sistem (' + target.kategori + ') tidak dapat dihapus dari jurnal kas agar saldo simpanan & pinjaman tetap konsisten.');
    }

    const trxYear = String(target.tanggal || '').slice(0, 4);
    const nomHapus = cleanNumber(target.nominalkeluar);
    const katHapus = target.kategori;

    // Hitung PHU sebelum penghapusan untuk tahun transaksi terkait
    let phuSebelum = 0;
    allKas.forEach(k => {
      if (String(k.tanggal || '').slice(0, 4) === trxYear) {
        const m = cleanNumber(k.nominalmasuk), o = cleanNumber(k.nominalkeluar);
        if (k.kategori === 'Jasa Pinjaman' || k.kategori === 'Biaya Administrasi') phuSebelum += m;
        if (o > 0 && ['Penyaluran Pinjaman', 'Pengembalian Simpanan', 'Pembagian SHU'].indexOf(k.kategori) === -1) phuSebelum -= o;
      }
    });

    // Hapus baris target di sheet ArusKas
    const sh = getSpreadsheet().getSheetByName('ArusKas');
    sh.deleteRow(target._row);

    let extraMsg = '';
    // Jika yang dihapus adalah biaya operasional (bukan Pembagian SHU), cek apakah Pembagian SHU penuh tahun tsb sudah tercatat
    if (katHapus !== 'Pembagian SHU' && trxYear) {
      const sisaKas = rows_('ArusKas').filter(k => String(k.tanggal || '').slice(0, 4) === trxYear && k.kategori === 'Pembagian SHU');
      if (sisaKas.length === 1 && Math.round(cleanNumber(sisaKas[0].nominalkeluar)) === Math.round(phuSebelum)) {
        const phuBaru = phuSebelum + nomHapus;
        updateObj_('ArusKas', sisaKas[0]._row, { nominalkeluar: phuBaru });
        extraMsg = ' Nominal Pembagian SHU (' + sisaKas[0].idtransaksi + ') otomatis disesuaikan menjadi ' + rp_(phuBaru) + ' agar Neraca tetap seimbang.';
      } else if (sisaKas.length > 0) {
        extraMsg = ' Catatan: Terdapat catatan Pembagian SHU di tahun ' + trxYear + ', pastikan nominalnya sesuai dengan SHU terbaru.';
      }
    }

    return 'Transaksi ' + id + ' (' + katHapus + ' ' + rp_(nomHapus) + ') berhasil dihapus.' + extraMsg;
  });
}

/**
 * Menghitung rincian hak kekayaan dan kewajiban anggota yang hendak keluar/pensiun
 * Menggunakan cleanNumber() agar tidak memicu ReferenceError: num is not defined
 */
function getMemberSettlement(nama) {
  try {
    const ang = findMember_(nama);
    const sim = rows_('Simpanan').filter(s => s.namaanggota.trim().toLowerCase() === ang.namaanggota.trim().toLowerCase());
    const pin = rows_('Pinjaman').filter(p => p.namaanggota.trim().toLowerCase() === ang.namaanggota.trim().toLowerCase() && p.status === 'Disetujui' && cleanNumber(p.sisapinjaman) > 0);
    const kas = rows_('ArusKas');

    // 1. Simpanan Pokok & Wajib Total
    const totalSimpPokok = cleanNumber(ang.simpananpokokawal) + sim.reduce((acc, s) => acc + cleanNumber(s.simpananpokok), 0);
    const totalSimpWajib = cleanNumber(ang.simpananwajibawal) + sim.reduce((acc, s) => acc + cleanNumber(s.simpananwajib), 0);
    const totalSimpanan = totalSimpPokok + totalSimpWajib;

    // 2. Total Piutang/Hutang Berjalan
    const totalSisaPinjaman = pin.reduce((acc, p) => acc + cleanNumber(p.sisapinjaman), 0);

    // 3. Estimasi SHU Berjalan
    let totalJasaKoperasi = 0, jasaAnggota = 0;
    let totalWajibKoperasi = 0;
    const allMembers = rows_('Anggota');
    allMembers.forEach(a => {
      if (!a.statusanggota || a.statusanggota === 'Aktif') {
        totalWajibKoperasi += cleanNumber(a.simpananwajibawal);
      }
    });
    rows_('Simpanan').forEach(s => {
      const m = allMembers.find(a => a.namaanggota.trim().toLowerCase() === s.namaanggota.trim().toLowerCase());
      if (!m || !m.statusanggota || m.statusanggota === 'Aktif') {
        totalWajibKoperasi += cleanNumber(s.simpananwajib);
      }
    });

    let labaBersihKoperasi = 0;
    kas.forEach(k => {
      const m = cleanNumber(k.nominalmasuk), o = cleanNumber(k.nominalkeluar);
      if (k.kategori === 'Jasa Pinjaman' || k.kategori === 'Biaya Administrasi') labaBersihKoperasi += m;
      if (o > 0 && k.kategori !== 'Penyaluran Pinjaman' && k.kategori !== 'Pengembalian Simpanan' && k.kategori !== 'Pembagian SHU') labaBersihKoperasi -= o;
      if (k.kategori === 'Jasa Pinjaman') {
        totalJasaKoperasi += m;
        if (String(k.keterangan || '').toLowerCase().includes(ang.namaanggota.toLowerCase())) jasaAnggota += m;
      }
    });

    const poolSHU = Math.max(0, labaBersihKoperasi);
    const porsiJasa = totalJasaKoperasi > 0 ? (jasaAnggota / totalJasaKoperasi) * (poolSHU * 0.6) : 0;
    const porsiWajib = totalWajibKoperasi > 0 ? (totalSimpWajib / totalWajibKoperasi) * (poolSHU * 0.4) : 0;
    const estimasiSHU = Math.round(porsiJasa + porsiWajib);

    // 4. Hak Bersih (Kekayaan Bersih Diterima)
    const hakBersih = (totalSimpanan + estimasiSHU) - totalSisaPinjaman;

    return {
      success: true,
      anggota: ang,
      totalSimpPokok: totalSimpPokok,
      totalSimpWajib: totalSimpWajib,
      totalSimpanan: totalSimpanan,
      totalSisaPinjaman: totalSisaPinjaman,
      estimasiSHU: estimasiSHU,
      hakBersih: hakBersih,
      pinjamanAktif: pin
    };
  } catch (e) {
    return { success: false, error: String(e) };
  }
}

/**
 * Eksekusi 1-Klik: Tutup akun anggota, catat kas keluar pengembalian simpanan, dan tandai lunas seluruh pinjaman
 */
function processMemberExit(nama, alasanKeluar, keteranganPenerima) {
  return tx_(() => {
    const s = getMemberSettlement(nama);
    if (!s.success) throw new Error(s.error);
    const ang = s.anggota;
    const tgl = today_();
    const tglTime = nowStr_();

    // 1. Update status anggota
    updateObj_('Anggota', ang._row, {
      statusanggota: alasanKeluar || 'Pensiun',
      tanggalkeluar: tglTime,
      sisapinjamanawalsekarang: 0,
      sisatenorawal: 0
    });

    // 2. Tandai seluruh pinjaman berjalan menjadi Lunas (Diselesaikan)
    s.pinjamanAktif.forEach(p => {
      updateObj_('Pinjaman', p._row, {
        status: 'Lunas',
        sisapinjaman: 0,
        sisatenor: 0
      });
    });

    // 3. Catat di Arus Kas jika hak bersih positif (koperasi membayarkan dana keluar)
    const nextTrx = idGen_('ArusKas', 'TRX', 4);
    if (s.hakBersih > 0) {
      appendObjs_('ArusKas', [kasObj_(
        nextTrx(), tgl, 'Pengembalian Simpanan',
        'Penyelesaian Hak ' + (alasanKeluar || 'Keluar') + ' - ' + ang.namaanggota + ' (Penerima: ' + (keteranganPenerima || 'Ybs / Ahli Waris') + ')',
        0, s.hakBersih, ang.idanggota
      )]);
    } else if (s.hakBersih < 0) {
      // Jika anggota memiliki hutang lebih besar dari simpanannya dan menyetorkan kekurangannya
      appendObjs_('ArusKas', [kasObj_(
        nextTrx(), tgl, 'Pengembalian Pokok',
        'Pelunasan Sisa Kewajiban Hutang ' + ang.namaanggota + ' (' + alasanKeluar + ')',
        Math.abs(s.hakBersih), 0, ang.idanggota
      )]);
    }

    return 'Proses penyelesaian hak ' + alasanKeluar + ' atas nama ' + ang.namaanggota + ' sebesar ' + rp_(s.hakBersih) + ' berhasil dibukukan.';
  });
}

function getDatabaseInfo() {
  try {
    ensureSchema_();
    const ss = getSpreadsheet();
    const sheets = ss.getSheets().map(sh => ({
      name: sh.getName(),
      gid: sh.getSheetId(),
      rows: Math.max(0, sh.getLastRow() - 1)
    }));
    return { success: true, name: ss.getName(), url: ss.getUrl(), sheets: sheets };
  } catch (e) {
    return { success: false, error: String(e) };
  }
}
/**
 * ====================================================================
 * BACKEND V2.4 - KOPERASI SMAN 1 BANJAR (MULTI-YEAR, AUDIT & KOMPENSASI)
 * ====================================================================
 */

const SPREADSHEET_ID = '1TZRniHCASSJsjtNlCtdtFmpQnnTpNPaOOfT-iXf9Ao4';
const TIMEZONE = Session.getScriptTimeZone();
const JASA_RATE = 0.01;   // Jasa 1% per bulan
const ADMIN_RATE = 0.01;  // Administrasi pencairan 1%

const SCHEMA = {
  Anggota: [
    'ID Anggota', 'Nama Anggota', 'No HP', 'Tanggal Daftar', 
    'Simpanan Pokok Awal', 'Simpanan Wajib Awal', 'Sisa Pinjaman Awal', 'Sisa Pinjaman Awal Sekarang', 
    'Tahun Saldo Awal', 'Tenor Awal', 'Sisa Tenor Awal', 'Status Anggota', 'Tanggal Keluar'
  ],
  Simpanan: ['ID Simpanan', 'Nama Anggota', 'Bulan Buku', 'Tahun Buku', 'Simpanan Pokok', 'Simpanan Wajib', 'Total', 'Tanggal Input'],
  Pinjaman: ['ID Pinjaman', 'Nama Anggota', 'Jumlah Pinjaman', 'Tenor', 'Status', 'Tanggal Pengajuan', 'Angsuran Bulanan', 'Sisa Pinjaman', 'Sisa Tenor', 'Tahun Pinjaman'],
  ArusKas: ['ID Transaksi', 'Tanggal', 'Jenis Kas', 'Kategori', 'Keterangan', 'Nominal Masuk', 'Nominal Keluar', 'Ref', 'Saluran'],
  Pengaturan: ['Kunci', 'Nilai', 'Keterangan']
};

const NUM_KEYS = [
  'jumlahpinjaman', 'sisapinjaman', 'angsuranbulanan', 'total', 'simpananpokok', 'simpananwajib',
  'nominalmasuk', 'nominalkeluar', 'tenor', 'tahunbuku', 'simpananpokokawal', 'simpananwajibawal',
  'sisapinjamanawal', 'sisapinjamanawalsekarang', 'tahunsaldoawal', 'tenorawal', 'sisatenorawal',
  'sisatenor', 'tahunpinjaman'
];
const DATE_KEYS = { tanggal: 1, tanggalinput: 1, tanggalpengajuan: 1, tanggaldaftar: 2, tanggalkeluar: 2 };
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    const secret = PropertiesService.getScriptProperties().getProperty('KOPSEK_API_SECRET');
    if (p.action && secret && p.secret === secret) {
      const handlers = {
        getKoperasiData, getDatabaseInfo, getMemberSettlement
      };
      if (Object.prototype.hasOwnProperty.call(handlers, p.action)) {
        const args = p.args ? JSON.parse(p.args) : [];
        const result = handlers[p.action](...args);
        return ContentService.createTextOutput(JSON.stringify(result))
          .setMimeType(ContentService.MimeType.JSON);
      }
    }
    return ContentService.createTextOutput(JSON.stringify({
      success: true,
      status: 'ONLINE',
      app: 'API Koperasi SMAN 1 Banjar V2.4',
      message: 'Backend aktif. Gunakan POST /api/kopsek dari Web App Vercel.'
    })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({
      success: false,
      error: String((err && err.message) || err)
    })).setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const secret = PropertiesService.getScriptProperties().getProperty('KOPSEK_API_SECRET');
    if (!secret || body.secret !== secret) {
      return ContentService.createTextOutput(JSON.stringify({success:false,error:'Akses API tidak sah.'}))
        .setMimeType(ContentService.MimeType.JSON);
    }
    const handlers = {
      getKoperasiData, addAnggota, addSaldoAwal, addSimpanan, editSimpanan,
      addPinjaman, addPinjamanKompensasi, updateStatusPinjaman, addBiayaPengeluaran, deleteBiayaPengeluaran,
      getMemberSettlement, processMemberExit, getDatabaseInfo
    };
    const action = String(body.action || '');
    if (!Object.prototype.hasOwnProperty.call(handlers, action)) throw new Error('Aksi API tidak diizinkan.');
    const args = Array.isArray(body.args) ? body.args : [];
    const result = handlers[action](...args);
    return ContentService.createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({success:false,error:String(err && err.message || err)}))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

let _ss = null;
function getSpreadsheet() {
  if (_ss) return _ss;
  try {
    _ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  } catch (e) {
    console.warn('Fallback ke Active Spreadsheet: ' + e);
    _ss = SpreadsheetApp.getActiveSpreadsheet();
  }
  return _ss;
}

const key_ = h => String(h).toLowerCase().replace(/\s+/g, '');
const pad2_ = n => ('0' + n).slice(-2);
const today_ = () => Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd');
const nowStr_ = () => Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
const thisYear_ = () => Number(Utilities.formatDate(new Date(), TIMEZONE, 'yyyy'));

const PERIODE_AWAL = 2025;
const PERIODE_MIN_AKHIR = 2030;
const rp_ = n => 'Rp ' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');

function cleanNumber(val) {
  if (val === undefined || val === null || val === '') return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  let str = val.toString().replace(/[^\d.,-]/g, '');
  if (str.includes('.') && str.includes(',')) {
    str = str.replace(/\./g, '').replace(/,/g, '.');
  } else if (str.includes(',')) {
    str = str.replace(/,/g, '.');
  } else if (str.includes('.')) {
    const dotCount = (str.match(/\./g) || []).length;
    if (dotCount > 1 || /\.\d{3}$/.test(str)) str = str.replace(/\./g, '');
  }
  const parsed = parseFloat(str);
  return isNaN(parsed) ? 0 : parsed;
}

const num_ = cleanNumber;

function fmtDate_(v, withTime) {
  if (!v) return '';
  if (v instanceof Date) return Utilities.formatDate(v, TIMEZONE, withTime ? 'yyyy-MM-dd HH:mm:ss' : 'yyyy-MM-dd');
  const s = String(v).trim();
  const m1 = s.match(/^(\d{1,2})[\/\.-](\d{1,2})[\/\.-](\d{4})/);
  if (m1) return m1[3] + '-' + pad2_(m1[2]) + '-' + pad2_(m1[1]);
  const m2 = s.match(/^(\d{4})[\/\.-](\d{1,2})[\/\.-](\d{1,2})/);
  if (m2) return m2[1] + '-' + pad2_(m2[2]) + '-' + pad2_(m2[3]);
  return withTime ? s.slice(0, 19) : s.slice(0, 10);
}

function cacheGet_() {
  try {
    const c = CacheService.getScriptCache();
    const n = Number(c.get('kop_n'));
    if (!n) return null;
    const keys = [];
    for (let i = 0; i < n; i++) keys.push('kop_' + i);
    const parts = c.getAll(keys);
    let s = '';
    for (let i = 0; i < n; i++) {
      if (parts['kop_' + i] == null) return null;
      s += parts['kop_' + i];
    }
    return JSON.parse(s);
  } catch (e) { return null; }
}

function cachePut_(obj) {
  try {
    const s = JSON.stringify(obj), size = 30000, n = Math.ceil(s.length / size), o = { kop_n: String(n) };
    for (let i = 0; i < n; i++) o['kop_' + i] = s.substr(i * size, size);
    CacheService.getScriptCache().putAll(o, 600);
  } catch (e) {}
}

function cacheClear_() {
  try {
    const c = CacheService.getScriptCache();
    const n = Number(c.get('kop_n')) || 0;
    const keys = ['kop_n'];
    for (let i = 0; i < n; i++) keys.push('kop_' + i);
    c.removeAll(keys);
  } catch (e) {}
}

function ensureSchema_(force) {
  const props = PropertiesService.getScriptProperties();
  if (!force && props.getProperty('schema_v') === 'v2.4') return;
  const ss = getSpreadsheet();
  if (!ss) throw new Error('Spreadsheet tidak dapat diakses.');
  
  Object.keys(SCHEMA).forEach(name => {
    const want = SCHEMA[name];
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const lastCol = sh.getLastColumn();
    const have = lastCol > 0 ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(key_) : [];
    if (!have.some(h => h !== '')) {
      sh.getRange(1, 1, 1, want.length).setValues([want]);
    } else {
      want.forEach(h => {
        if (have.indexOf(key_(h)) === -1) {
          sh.getRange(1, sh.getLastColumn() + 1).setValue(h);
        }
      });
    }
    sh.getRange(1, 1, 1, sh.getLastColumn()).setFontWeight('bold').setBackground('#11223F').setFontColor('#FFFFFF');
    sh.setFrozenRows(1);
  });
  const shSet = ss.getSheetByName('Pengaturan');
  if (shSet && shSet.getLastRow() < 2) {
    shSet.getRange(2, 1, 6, 3).setValues([
      ['nama_koperasi', 'KOPERASI SATYA WAHANA WIDYA DANA', 'Nama resmi koperasi'],
      ['nama_sekolah', 'SMA NEGERI 1 BANJAR', 'Unit sekolah'],
      ['tempat_surat', 'Banyuatis', 'Tempat penandatanganan dokumen/laporan'],
      ['ketua_nama', 'Putu Yasawan', 'Ketua Koperasi SWWD'],
      ['bendahara_nama', 'Ni Putu Yayuk Ari Santini', 'Bendahara Koperasi SWWD'],
      ['kas_tunai_awal', 11004000, 'Saldo Kas Tunai di tangan Bendahara']
    ]);
  }
  props.setProperty('schema_v', 'v2.4');
}

function rows_(name) {
  const sh = getSpreadsheet().getSheetByName(name);
  if (!sh) return [];
  const v = sh.getDataRange().getValues();
  if (v.length < 2) return [];
  const heads = v[0].map(key_);
  const out = [];
  for (let i = 1; i < v.length; i++) {
    const r = v[i];
    const o = { _row: i + 1 };
    let has = false;
    for (let j = 0; j < heads.length; j++) {
      let x = r[j];
      const k = heads[j];
      if (x !== '' && x !== null && x !== undefined) has = true;
      if (NUM_KEYS.indexOf(k) !== -1) {
        x = (k === 'sisatenor' && x === '') ? '' : cleanNumber(x);
      } else if (DATE_KEYS[k]) {
        x = fmtDate_(x, DATE_KEYS[k] === 2);
      } else if (k === 'nohp' && typeof x === 'number') {
        x = '0' + x;
      } else {
        x = (x === null || x === undefined) ? '' : String(x);
      }
      o[k] = x;
    }
    if (has) {
      if (name === 'Anggota' && !o.statusanggota) o.statusanggota = 'Aktif';
      out.push(o);
    }
  }
  return out;
}

function appendObjs_(name, objs) {
  if (!objs.length) return;
  const sh = getSpreadsheet().getSheetByName(name);
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(key_);
  const data = objs.map(o => head.map(k => (o[k] === undefined ? '' : o[k])));
  sh.getRange(sh.getLastRow() + 1, 1, data.length, head.length).setValues(data);
}

function updateObj_(name, row, obj) {
  const sh = getSpreadsheet().getSheetByName(name);
  const lc = sh.getLastColumn();
  const rg = sh.getRange(row, 1, 1, lc);
  const v = rg.getValues();
  const head = sh.getRange(1, 1, 1, lc).getValues()[0].map(key_);
  Object.keys(obj).forEach(k => {
    const i = head.indexOf(k);
    if (i > -1) v[0][i] = obj[k];
  });
  rg.setValues(v);
}

function idGen_(name, prefix, pad) {
  const sh = getSpreadsheet().getSheetByName(name);
  const n = sh.getLastRow();
  const re = new RegExp('^' + prefix + '-(\\d+)$');
  let max = 0;
  if (n > 1) {
    sh.getRange(2, 1, n - 1, 1).getValues().forEach(r => {
      const m = re.exec(String(r[0]).trim());
      if (m) max = Math.max(max, Number(m[1]));
    });
  }
  return () => prefix + '-' + String(++max).padStart(pad, '0');
}

function findMember_(nama) {
  const t = String(nama || '').trim().toLowerCase();
  if (!t) throw new Error('Nama anggota wajib dipilih!');
  const m = rows_('Anggota').find(a => a.namaanggota.trim().toLowerCase() === t);
  if (!m) throw new Error('Anggota "' + nama + '" tidak ditemukan!');
  return m;
}

function kasObj_(id, tgl, kategori, ket, masuk, keluar, ref, saluran) {
  const pasif = ['Jasa Pinjaman', 'Biaya Administrasi'].indexOf(kategori) !== -1 || keluar > 0 && kategori !== 'Penyaluran Pinjaman';
  return {
    idtransaksi: id, tanggal: tgl, jeniskas: pasif ? 'Pasif' : 'Aktif', kategori: kategori,
    keterangan: ket, nominalmasuk: masuk || 0, nominalkeluar: keluar || 0, ref: ref || '',
    saluran: saluran || 'Bank'
  };
}

function getPengaturan_() {
  const cfg = {
    nama_koperasi: 'KOPERASI SATYA WAHANA WIDYA DANA',
    nama_sekolah: 'SMA NEGERI 1 BANJAR',
    tempat_surat: 'Banyuatis',
    ketua_nama: 'Putu Yasawan',
    bendahara_nama: 'Ni Putu Yayuk Ari Santini',
    kas_tunai_awal: 11004000
  };
  try {
    rows_('Pengaturan').forEach(r => {
      const k = String(r.kunci || '').trim();
      if (k) cfg[k] = (k === 'kas_tunai_awal') ? cleanNumber(r.nilai) : String(r.nilai || '').trim();
    });
  } catch (e) {}
  return cfg;
}

function buildData_() {
  const anggota = rows_('Anggota');
  const simpanan = rows_('Simpanan');
  const pinjaman = rows_('Pinjaman');
  const aruskas = rows_('ArusKas').filter(k => !/^Penyaluran Saldo Awal Pinjaman/i.test(k.keterangan));

  const yearSet = new Set();
  const akhirPeriode = Math.max(PERIODE_MIN_AKHIR, thisYear_());
  for (let y = PERIODE_AWAL; y <= akhirPeriode; y++) yearSet.add(y);

  anggota.forEach(a => { if (cleanNumber(a.tahunsaldoawal) > 0) yearSet.add(Number(a.tahunsaldoawal)); });
  simpanan.forEach(s => { if (cleanNumber(s.tahunbuku) > 0) yearSet.add(Number(s.tahunbuku)); });
  pinjaman.forEach(p => {
    if (!(cleanNumber(p.tahunpinjaman) > 0)) {
      const m = /^PJN-(\d{4})-/.exec(p.idpinjaman);
      p.tahunpinjaman = m ? Number(m[1]) : (Number(String(p.tanggalpengajuan).slice(0, 4)) || thisYear_());
    }
    yearSet.add(Number(p.tahunpinjaman));
    if (cleanNumber(p.sisapinjaman) <= 0) {
      p.sisapinjaman = 0; p.sisatenor = 0; p.status = 'Lunas';
    } else if (p.sisatenor === '' || p.sisatenor === undefined) {
      if (cleanNumber(p.angsuranbulanan) > 0) p.sisatenor = Math.max(1, Math.round(cleanNumber(p.sisapinjaman) / cleanNumber(p.angsuranbulanan)));
      else p.sisatenor = p.tenor || 0;
    }
  });

  aruskas.forEach(k => {
    const yr = Number(String(k.tanggal).slice(0, 4));
    if (yr > 2000) yearSet.add(yr);
    if (!k.saluran) k.saluran = 'Bank';
  });

  const availableYears = Array.from(yearSet).sort((a, b) => a - b);

  return {
    success: true,
    anggota: anggota,
    simpanan: simpanan,
    pinjaman: pinjaman,
    aruskas: aruskas,
    pengaturan: getPengaturan_(),
    availableYears: availableYears,
    currentYear: thisYear_(),
    ts: Date.now()
  };
}

function getKoperasiData(force) {
  try {
    ensureSchema_();
    if (!force) {
      const c = cacheGet_();
      if (c) return c;
    }
    const d = buildData_();
    cachePut_(d);
    return d;
  } catch (e) {
    console.error('getKoperasiData: ' + e);
    return { success: false, error: String(e) };
  }
}

function tx_(fn) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    ensureSchema_();
    const message = fn();
    SpreadsheetApp.flush();
    cacheClear_();
    const data = buildData_();
    cachePut_(data);
    return { success: true, message: message, data: data };
  } catch (e) {
    return { success: false, error: (e && e.message) ? e.message : String(e) };
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

function addAnggota(nama, noHp) {
  return tx_(() => {
    nama = String(nama || '').trim();
    if (!nama) throw new Error('Nama Anggota tidak boleh kosong!');
    if (rows_('Anggota').some(a => a.namaanggota.trim().toLowerCase() === nama.toLowerCase())) {
      throw new Error('Anggota "' + nama + '" sudah terdaftar.');
    }
    const id = idGen_('Anggota', 'ANG', 3)();
    appendObjs_('Anggota', [{
      idanggota: id, namaanggota: nama, nohp: '', tanggaldaftar: nowStr_(),
      simpananpokokawal: 0, simpananwajibawal: 0, sisapinjamanawal: 0, sisapinjamanawalsekarang: 0,
      tahunsaldoawal: thisYear_(), tenorawal: 12, sisatenorawal: 0,
      statusanggota: 'Aktif', tanggalkeluar: ''
    }]);
    const sh = getSpreadsheet().getSheetByName('Anggota');
    const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(key_);
    const c = head.indexOf('nohp') + 1;
    if (c > 0) sh.getRange(sh.getLastRow(), c).setNumberFormat('@').setValue(String(noHp || '-').trim() || '-');
    return 'Anggota ' + nama + ' berhasil didaftarkan dengan ID ' + id + '!';
  });
}

function addSaldoAwal(nama, tahunAwal, pokokAwal, wajibAwal, pinjamanAwal, tenorAwal) {
  return tx_(() => {
    const ang = findMember_(nama);
    const sp = Math.max(0, Math.round(cleanNumber(pokokAwal)));
    const sw = Math.max(0, Math.round(cleanNumber(wajibAwal)));
    const pj = Math.max(0, Math.round(cleanNumber(pinjamanAwal)));
    const thn = Math.round(cleanNumber(tahunAwal)) || thisYear_();
    const tnr = Math.round(cleanNumber(tenorAwal)) || 12;
    if (pj > 0 && tnr < 1) throw new Error('Sisa tenor minimal 1 bulan!');
    const angsuran = pj > 0 ? Math.round(pj / tnr) : 0;

    updateObj_('Anggota', ang._row, {
      simpananpokokawal: sp, simpananwajibawal: sw, sisapinjamanawal: pj, sisapinjamanawalsekarang: pj,
      tahunsaldoawal: thn, tenorawal: tnr, sisatenorawal: pj > 0 ? tnr : 0
    });

    const targetId = 'PJN-' + thn + '-' + ang.idanggota;
    const loan = rows_('Pinjaman').find(p => p.idpinjaman === targetId || (p.namaanggota.trim().toLowerCase() === ang.namaanggota.trim().toLowerCase() && cleanNumber(p.tahunpinjaman) === thn));
    
    if (pj > 0) {
      const data = {
        namaanggota: ang.namaanggota, jumlahpinjaman: pj, tenor: tnr, status: 'Disetujui',
        angsuranbulanan: angsuran, sisapinjaman: pj, sisatenor: tnr, tahunpinjaman: thn
      };
      if (loan) updateObj_('Pinjaman', loan._row, data);
      else {
        data.idpinjaman = targetId; data.tanggalpengajuan = thn + '-01-01';
        appendObjs_('Pinjaman', [data]);
      }
    } else if (loan) {
      updateObj_('Pinjaman', loan._row, { sisapinjaman: 0, sisatenor: 0, status: 'Lunas' });
    }
    return 'Saldo awal tahun ' + thn + ' atas nama ' + ang.namaanggota + ' berhasil disinkronkan!';
  });
}

function addSimpanan(nama, bulan, tahun, pokok, wajib) {
  return tx_(() => {
    const ang = findMember_(nama);
    const p = Math.round(cleanNumber(pokok));
    const w = Math.round(cleanNumber(wajib));
    if (p < 0 || w < 0) throw new Error('Nominal tidak boleh negatif!');
    if (p + w <= 0) throw new Error('Nominal setoran harus lebih dari 0!');
    if (BULAN.indexOf(bulan) === -1) throw new Error('Bulan buku tidak valid!');
    const thn = Math.round(cleanNumber(tahun)) || thisYear_();
    const tgl = today_();
    const idS = idGen_('Simpanan', 'SMP', 3)();
    const nextTrx = idGen_('ArusKas', 'TRX', 4);
    const ket = ang.namaanggota + ' (' + bulan + ' ' + thn + ')';
    const kas = [];
    const notes = [];

    if (w > 0) kas.push(kasObj_(nextTrx(), tgl, 'Simpanan Wajib', 'Simpanan Wajib ' + ket, w, 0, idS));

    let sisaBayar = p;
    if (p > 0) {
      const loans = rows_('Pinjaman')
        .filter(l => l.namaanggota.trim().toLowerCase() === ang.namaanggota.trim().toLowerCase() && l.status === 'Disetujui' && cleanNumber(l.sisapinjaman) > 0)
        .sort((a, b) => (cleanNumber(a.tahunpinjaman) - cleanNumber(b.tahunpinjaman)) || (a._row - b._row));

      loans.forEach(l => {
        if (sisaBayar <= 0) return;
        const dasarJasa = cleanNumber(l.jumlahpinjaman) > 0 ? cleanNumber(l.jumlahpinjaman) : cleanNumber(l.sisapinjaman);
        const jasa = Math.min(sisaBayar, Math.round(dasarJasa * JASA_RATE));
        const pokokBersih = Math.min(sisaBayar - jasa, cleanNumber(l.sisapinjaman));
        const sisaBaru = cleanNumber(l.sisapinjaman) - pokokBersih;
        const angs = cleanNumber(l.angsuranbulanan) > 0 ? cleanNumber(l.angsuranbulanan) : Math.round(cleanNumber(l.jumlahpinjaman) / (cleanNumber(l.tenor) || 1));
        const sisaTenor = sisaBaru <= 0 ? 0 : (angs > 0 ? Math.max(1, Math.round(sisaBaru / angs)) : cleanNumber(l.sisatenor));

        updateObj_('Pinjaman', l._row, {
          sisapinjaman: sisaBaru, sisatenor: sisaTenor, status: sisaBaru <= 0 ? 'Lunas' : 'Disetujui'
        });

        if (pokokBersih > 0) kas.push(kasObj_(nextTrx(), tgl, 'Pengembalian Pokok', 'Pengembalian Pokok Pinjaman ' + ang.namaanggota + ' (' + l.idpinjaman + ')', pokokBersih, 0, idS));
        if (jasa > 0) kas.push(kasObj_(nextTrx(), tgl, 'Jasa Pinjaman', 'Pendapatan Jasa Bunga 1% ' + ang.namaanggota + ' (' + l.idpinjaman + ')', jasa, 0, idS));
        sisaBayar -= (jasa + pokokBersih);

        if (new RegExp('^PJN-\\d{4}-' + ang.idanggota + '$').test(l.idpinjaman)) {
          updateObj_('Anggota', ang._row, { sisapinjamanawalsekarang: sisaBaru, sisatenorawal: sisaTenor });
        }
        notes.push(l.idpinjaman + ': sisa ' + rp_(sisaBaru) + (sisaBaru > 0 ? ' (' + sisaTenor + 'x lagi)' : ' (LUNAS)'));
      });

      if (sisaBayar > 0) kas.push(kasObj_(nextTrx(), tgl, 'Simpanan Pokok', 'Simpanan Pokok ' + ket, sisaBayar, 0, idS));
    }

    appendObjs_('Simpanan', [{
      idsimpanan: idS, namaanggota: ang.namaanggota, bulanbuku: bulan, tahunbuku: thn,
      simpananpokok: p, simpananwajib: w, total: p + w, tanggalinput: tgl
    }]);
    appendObjs_('ArusKas', kas);

    return 'Setoran ' + ang.namaanggota + ' sebesar ' + rp_(p + w) + ' berhasil disimpan.' + (notes.length ? ' Mutasi Pinjaman: ' + notes.join(', ') : '');
  });
}

function editSimpanan(idSimpanan, nama, bulan, tahun, pokok, wajib) {
  return tx_(() => {
    const id = String(idSimpanan || '').trim().toLowerCase();
    const s = rows_('Simpanan').find(r => r.idsimpanan.trim().toLowerCase() === id);
    if (!s) throw new Error('ID Simpanan tidak ditemukan!');
    const p = Math.round(cleanNumber(pokok));
    const w = Math.round(cleanNumber(wajib));
    if (p < 0 || w < 0) throw new Error('Nominal tidak boleh negatif!');
    if (BULAN.indexOf(bulan) === -1) throw new Error('Bulan buku tidak valid!');
    const thn = Math.round(cleanNumber(tahun)) || s.tahunbuku;

    const kas = rows_('ArusKas');
    const oldKet = s.namaanggota + ' (' + s.bulanbuku + ' ' + s.tahunbuku + ')';
    const newKet = s.namaanggota + ' (' + bulan + ' ' + thn + ')';
    const findKas = kat => kas.find(k => k.kategori === kat && (k.ref === s.idsimpanan || (!k.ref && k.keterangan === kat + ' ' + oldKet)));
    const usedForLoan = kas.some(k => k.ref === s.idsimpanan && (k.kategori === 'Pengembalian Pokok' || k.kategori === 'Jasa Pinjaman'));
    const kasPokok = findKas('Simpanan Pokok');

    if (p !== s.simpananpokok && (usedForLoan || (!kasPokok && s.simpananpokok > 0))) {
      throw new Error('Cicilan pokok transaksi ini sudah dialokasikan untuk pemotongan pinjaman. Koreksi harus dilakukan berhati-hati.');
    }

    const deletes = [];
    const nextTrx = idGen_('ArusKas', 'TRX', 4);
    const adds = [];
    const apply = (kat, nominal) => {
      const row = findKas(kat);
      if (row) {
        if (nominal > 0) updateObj_('ArusKas', row._row, { nominalmasuk: nominal, keterangan: kat + ' ' + newKet, ref: s.idsimpanan });
        else deletes.push(row._row);
      } else if (nominal > 0) {
        adds.push(kasObj_(nextTrx(), today_(), kat, kat + ' ' + newKet, nominal, 0, s.idsimpanan));
      }
    };
    apply('Simpanan Wajib', w);
    if (!usedForLoan) apply('Simpanan Pokok', p);
    deletes.sort((a, b) => b - a).forEach(r => getSpreadsheet().getSheetByName('ArusKas').deleteRow(r));
    appendObjs_('ArusKas', adds);

    updateObj_('Simpanan', s._row, { bulanbuku: bulan, tahunbuku: thn, simpananpokok: p, simpananwajib: w, total: p + w });
    return 'Koreksi setoran simpanan ' + s.idsimpanan + ' tersimpan!';
  });
}

function addPinjaman(nama, jumlah, tenor) {
  return tx_(() => {
    const ang = findMember_(nama);
    const jlh = Math.round(cleanNumber(jumlah));
    const tnr = Math.round(cleanNumber(tenor)) || 12;
    if (jlh <= 0) throw new Error('Nominal pinjaman harus lebih dari 0!');
    if (tnr < 1) throw new Error('Tenor minimal 1 bulan!');
    const id = idGen_('Pinjaman', 'PJN', 3)();
    appendObjs_('Pinjaman', [{
      idpinjaman: id, namaanggota: ang.namaanggota, jumlahpinjaman: jlh, tenor: tnr, status: 'Pending',
      tanggalpengajuan: today_(), angsuranbulanan: Math.round(jlh / tnr), sisapinjaman: jlh, sisatenor: tnr, tahunpinjaman: thisYear_()
    }]);
    return 'Pengajuan pinjaman baru ' + id + ' (' + ang.namaanggota + ') berhasil dicatat.';
  });
}

function addPinjamanKompensasi(nama, plafonBaru, tenor, angsuranBulanan, keterangan) {
  return tx_(() => {
    const ang = findMember_(nama);
    const plaf = Math.round(cleanNumber(plafonBaru));
    const tnr = Math.round(cleanNumber(tenor)) || 12;
    if (plaf <= 0) throw new Error('Plafon pinjaman baru harus lebih dari 0!');
    if (tnr < 1) throw new Error('Tenor minimal 1 bulan!');

    const aktifLoans = rows_('Pinjaman').filter(
      p => p.namaanggota.trim().toLowerCase() === ang.namaanggota.trim().toLowerCase() &&
           p.status === 'Disetujui' && cleanNumber(p.sisapinjaman) > 0
    );
    const sisaLama = aktifLoans.reduce((a, b) => a + cleanNumber(b.sisapinjaman), 0);
    if (plaf <= sisaLama) {
      throw new Error('Plafon pinjaman baru (' + rp_(plaf) + ') harus lebih besar dari sisa pokok pinjaman lama (' + rp_(sisaLama) + ').');
    }

    const tambahanBaru = plaf - sisaLama;
    const admin = Math.round(tambahanBaru * ADMIN_RATE);
    const danaBersih = tambahanBaru - admin;
    const angs = Math.round(cleanNumber(angsuranBulanan)) > 0 ? Math.round(cleanNumber(angsuranBulanan)) : Math.round(plaf / tnr);
    const tgl = today_();

    aktifLoans.forEach(l => {
      updateObj_('Pinjaman', l._row, { status: 'Lunas', sisapinjaman: 0, sisatenor: 0 });
    });
    if (cleanNumber(ang.sisapinjamanawalsekarang) > 0) {
      updateObj_('Anggota', ang._row, { sisapinjamanawalsekarang: 0, sisatenorawal: 0 });
    }

    const idBaru = idGen_('Pinjaman', 'PJN', 3)();
    appendObjs_('Pinjaman', [{
      idpinjaman: idBaru,
      namaanggota: ang.namaanggota,
      jumlahpinjaman: plaf,
      tenor: tnr,
      status: 'Disetujui',
      tanggalpengajuan: tgl,
      angsuranbulanan: angs,
      sisapinjaman: plaf,
      sisatenor: tnr,
      tahunpinjaman: thisYear_()
    }]);

    const nextTrx = idGen_('ArusKas', 'TRX', 4);
    const ketNote = String(keterangan || '').trim();
    const rowsKas = [
      kasObj_(
        nextTrx(), tgl, 'Penyaluran Pinjaman',
        'Pencairan Kompensasi ' + idBaru + ' - ' + ang.namaanggota + ' (Plafon ' + rp_(plaf) + ', Kompensasi Sisa ' + rp_(sisaLama) + ')' + (ketNote ? ' - ' + ketNote : ''),
        0, tambahanBaru, idBaru, 'Bank'
      )
    ];
    if (admin > 0) {
      rowsKas.push(
        kasObj_(
          nextTrx(), tgl, 'Biaya Administrasi',
          'Pendapatan Admin 1% Kompensasi ' + idBaru + ' - ' + ang.namaanggota,
          admin, 0, idBaru, 'Bank'
        )
      );
    }
    appendObjs_('ArusKas', rowsKas);

    return 'Pinjaman kompensasi ' + idBaru + ' (' + ang.namaanggota + ') berhasil diproses! Dana bersih diterima anggota: ' + rp_(danaBersih) + '.';
  });
}

function updateStatusPinjaman(idPinjaman, status) {
  return tx_(() => {
    if (['Disetujui', 'Ditolak', 'Lunas'].indexOf(status) === -1) throw new Error('Status tidak valid!');
    const l = rows_('Pinjaman').find(r => r.idpinjaman === idPinjaman);
    if (!l) throw new Error('ID Pinjaman tidak ditemukan!');
