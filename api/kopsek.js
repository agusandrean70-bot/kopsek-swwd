const ALLOWED_ACTIONS = [
 const ALLOWED_ACTIONS = [
  'getKoperasiData',
  'addAnggota',
  'addSaldoAwal',
  'addSimpanan',
  'editSimpanan',
  'addPinjaman',
  'addPinjamanKompensasi',
  'updateStatusPinjaman',
  'addBiayaPengeluaran',
  'deleteBiayaPengeluaran',
  'savePengaturan',
  'getMemberSettlement',
  'processMemberExit',
  'getDatabaseInfo'
];
];

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method Not Allowed' });
  }
  try {
    const { action, args } = req.body || {};
    if (!ALLOWED_ACTIONS.includes(action)) {
      return res.status(403).json({ success: false, error: 'Aksi API tidak diizinkan.' });
    }

    // Otomatis deteksi nama variabel URL GAS & Secret yang terpasang di Vercel
    const gasUrl =
      process.env.GAS_WEBAPP_URL ||
      process.env.KOPSEK_GAS_URL ||
      process.env.GAS_URL ||
      process.env.SCRIPT_URL ||
      process.env.WEBAPP_URL;

    const secret =
      process.env.KOPSEK_API_SECRET ||
      process.env.API_SECRET ||
      process.env.GAS_SECRET;

    if (!gasUrl || !secret) {
      return res.status(500).json({
        success: false,
        error:
          'Konfigurasi server Vercel belum lengkap. Pastikan URL GAS (' +
          (gasUrl ? 'OK' : 'KOSONG') +
          ') dan KOPSEK_API_SECRET (' +
          (secret ? 'OK' : 'KOSONG') +
          ') sudah diisi di Vercel Environment Variables.'
      });
    }

    const response = await fetch(gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'follow',
      body: JSON.stringify({ action, args: args || [], secret })
    });

    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch (_) {
      return res.status(502).json({
        success: false,
        error: 'Respons tidak valid dari Google Apps Script (cek akses Web App = Anyone).'
      });
    }

    return res.status(200).json(data);
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: String((err && err.message) || err)
    });
  }
}
