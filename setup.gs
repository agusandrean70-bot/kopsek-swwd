/**
 * ZettBOT Database Initializer & Setup Script
 * File: setup.gs
 * 
 * Jalankan fungsi setupDatabase() ini sekali melalui Script Editor 
 * untuk menginisialisasi sheet, susunan header, dan format dasar secara otomatis.
 */

function setupDatabase() {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    
    const sheets = {
      'Anggota': [['ID Anggota', 'Nama Anggota', 'No HP', 'Tanggal Daftar', 'Simpanan Pokok Awal', 'Simpanan Wajib Awal', 'Sisa Pinjaman Awal', 'Sisa Pinjaman Awal Sekarang', 'Tahun Saldo Awal', 'Tenor Awal', 'Sisa Tenor Awal']],
      'Simpanan': [['ID Simpanan', 'Nama Anggota', 'Bulan Buku', 'Tahun Buku', 'Simpanan Pokok', 'Simpanan Wajib', 'Total', 'Tanggal Input']],
      'Pinjaman': [['ID Pinjaman', 'Nama Anggota', 'Jumlah Pinjaman', 'Tenor', 'Status', 'Tanggal Pengajuan', 'Angsuran Bulanan', 'Sisa Pinjaman']],
      'ArusKas': [['ID Transaksi', 'Tanggal', 'Jenis Kas', 'Kategori', 'Keterangan', 'Nominal Masuk', 'Nominal Keluar']]
    };

    for (let sheetName in sheets) {
      let sheet = ss.getSheetByName(sheetName);
      if (!sheet) {
        sheet = ss.insertSheet(sheetName);
      }
      
      const headerRange = sheet.getRange(1, 1, 1, sheets[sheetName][0].length);
      headerRange.setValues(sheets[sheetName]);
      headerRange.setFontWeight('bold');
      headerRange.setBackground('#11223F');
      headerRange.setFontColor('#FFFFFF');
      sheet.setFrozenRows(1);
    }

    SpreadsheetApp.flush();
    Logger.log('Inisialisasi Database Koperasi SMAN 1 Banjar Berhasil!');
    return 'Setup Database Berhasil!';
  } catch (error) {
    Logger.log('Error pada setupDatabase: ' + error.toString());
    throw new Error('Gagal melakukan setup database: ' + error.message);
  }
}