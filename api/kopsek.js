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
  'getMemberSettlement',
  'processMemberExit',
  'getDatabaseInfo'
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
    const gasUrl = process.env.GAS_WEBAPP_URL;
    const secret = process.env.KOPSEK_API_SECRET;
    if (!gasUrl || !secret) {
      return res.status(500).json({ success: false, error: 'Konfigurasi server Vercel belum lengkap.' });
    }
    const response = await fetch(gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, args: args || [], secret })
    });
    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch (_) {
      return res.status(502).json({ success: false, error: 'Respons tidak valid dari Google Apps Script.' });
    }
    return res.status(200).json(data);
  } catch (err) {
    return res.status(500).json({ success: false, error: String((err && err.message) || err) });
  }
}
