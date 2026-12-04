export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const gasUrl = process.env.GAS_WEB_APP_URL;
  const secret = process.env.KOPSEK_API_SECRET;
  if (!gasUrl || !secret) {
    return res.status(500).json({ success: false, error: 'Konfigurasi GAS_WEB_APP_URL atau KOPSEK_API_SECRET belum diatur di Vercel.' });
  }

  try {
    const { action, args = [] } = req.body || {};
    const response = await fetch(gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, args, secret })
    });
    const raw = await response.text();
    let data;
    try { data = JSON.parse(raw); }
    catch { throw new Error('Respons Google Apps Script bukan JSON. Periksa URL deployment dan izin akses Web App.'); }
    return res.status(200).json(data);
  } catch (error) {
    return res.status(502).json({ success: false, error: error.message || 'Gagal menghubungi backend Google Apps Script.' });
  }
}
