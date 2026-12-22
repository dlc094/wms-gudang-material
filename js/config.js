/**
 * ============================================================================
 * CONFIG.JS — Konfigurasi Frontend (gas-rahasia-script-properties Aturan R11)
 * ============================================================================
 * ATURAN KEAMANAN: File ini HANYA boleh berisi URL endpoint Web App GAS.
 * Dilarang menaruh token, API key, password, atau secret apa pun di sini.
 *
 * CARA MENGHUBUNGKAN KE BACKEND GOOGLE APPS SCRIPT:
 * 1. Deploy folder backend-gas/ di Google Apps Script sebagai Web App
 *    (Execute as: Me, Who has access: Anyone).
 * 2. Salin URL .../exec yang dihasilkan dan tempel ke GAS_URL di bawah ini.
 * 3. Selama GAS_URL masih kosong/placeholder, aplikasi otomatis berjalan dalam
 *    "Mode Demo Lokal" agar Anda tetap bisa mencoba seluruh fitur UI seketika.
 */
window.WMS_CONFIG = {
  GAS_URL: 'https://script.google.com/macros/s/AKfycbxtTk5XMzyi2bz0lJEpaXRgVnd1SXrun0CDMOXaBpOHPtSHIWk94v-ZnRx2hrW5JGWsEA/exec'
};
