/**
 * ============================================================================
 * API.JS — Client REST API + GAS Scale Turbo + Seamless Demo Fallback
 * ============================================================================
 * Menerapkan:
 * - GAS-PRO-API: POST wajib Content-Type: text/plain;charset=utf-8 (anti CORS)
 * - GAS Scale Turbo: Deduplikasi in-flight, _writeEpoch, SWR localStorage cache,
 *   auto drain queue async di background, & adaptive polling berbasis visibility
 * - Seamless Local Demo Sandbox bila GAS_URL belum diisi (zero friction preview)
 */
(function (global) {
  'use strict';

  const STORAGE_TOKEN = 'wms_mat_token_v2';
  const STORAGE_BOOT = 'wms_mat_boot_swr_v2';
  const STORAGE_DEMO = 'wms_mat_demo_db_v4';
  const STORAGE_DEMO_FLAG = 'wms_mat_demo_mode_v1';
  const STORAGE_TOKEN_DEMO = 'wms_mat_demo_token_v1';
  const STORAGE_BOOT_DEMO = 'wms_mat_demo_boot_v1';

  const _inflight = {};
  let _writeEpoch = 0;

  function getGasUrl() {
    const u = (global.WMS_CONFIG && global.WMS_CONFIG.GAS_URL) ? String(global.WMS_CONFIG.GAS_URL).trim() : '';
    return u;
  }

  function hasLiveGasUrl() {
    const u = getGasUrl();
    return !!(u && u.indexOf('PASTE_URL') === -1 && u.indexOf('https://script.google.com') === 0);
  }

  function getUrlDemoParam() {
    try {
      const p = new URLSearchParams(location.search);
      return (p.get('demo') || p.get('latihan') || (p.get('mode') === 'demo' ? '1' : '') || '').trim().toLowerCase();
    } catch (e) { return ''; }
  }

  // Aktifkan flag demo otomatis untuk tab ini bila dibuka lewat ?demo=1 / ?latihan=1
  if (getUrlDemoParam()) {
    try { sessionStorage.setItem(STORAGE_DEMO_FLAG, '1'); } catch (e) {}
  }

  function isDemoMode() {
    if (!hasLiveGasUrl()) return true;
    try {
      return sessionStorage.getItem(STORAGE_DEMO_FLAG) === '1';
    } catch (e) {
      return false;
    }
  }

  function setDemoMode(enabled) {
    try {
      if (enabled) {
        sessionStorage.setItem(STORAGE_DEMO_FLAG, '1');
      } else {
        sessionStorage.removeItem(STORAGE_DEMO_FLAG);
        sessionStorage.removeItem(STORAGE_TOKEN_DEMO);
        sessionStorage.removeItem(STORAGE_BOOT_DEMO);
      }
    } catch (e) {}
  }

  function getToken() {
    if (isDemoMode()) {
      try { return sessionStorage.getItem(STORAGE_TOKEN_DEMO) || ''; } catch (e) { return ''; }
    }
    return localStorage.getItem(STORAGE_TOKEN) || '';
  }

  function setToken(t) {
    if (isDemoMode()) {
      try {
        if (t) sessionStorage.setItem(STORAGE_TOKEN_DEMO, t);
        else sessionStorage.removeItem(STORAGE_TOKEN_DEMO);
      } catch (e) {}
      return;
    }
    if (t) localStorage.setItem(STORAGE_TOKEN, t);
    else localStorage.removeItem(STORAGE_TOKEN);
  }

  function getCachedBoot() {
    try {
      const raw = isDemoMode() ? sessionStorage.getItem(STORAGE_BOOT_DEMO) : localStorage.getItem(STORAGE_BOOT);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function setCachedBoot(data) {
    try {
      const payload = JSON.stringify({ ts: Date.now(), data: data });
      if (isDemoMode()) sessionStorage.setItem(STORAGE_BOOT_DEMO, payload);
      else localStorage.setItem(STORAGE_BOOT, payload);
    } catch (e) {}
  }

  function clearCachedBoot() {
    if (isDemoMode()) {
      try { sessionStorage.removeItem(STORAGE_BOOT_DEMO); } catch (e) {}
      return;
    }
    localStorage.removeItem(STORAGE_BOOT);
  }

  // --------------------------------------------------------------------------
  // POST KE GAS (ANTI CORS: text/plain;charset=utf-8) + IN-FLIGHT DEDUP
  // --------------------------------------------------------------------------
  async function callApi(action, data, opts) {
    opts = opts || {};
    if (isDemoMode()) {
      return demoDispatch(action, data || {});
    }

    const isRead = /^(health|boot|verifikasi|de\.verifikasi|dashboard\.|stok\.|master\.list|packinglist\.list|outbound\.list|retur\.list|mutasi\.list|sto\.list|wip\.list|users\.list|audit\.list|rahasia\.status|de\.list|struk\.list|struk\.semua|struk\.detail|printer\.get|auth\.me)/i.test(action);
    if (!isRead) {
      _writeEpoch++;
      return executeFetch(action, data, opts);
    }

    const dedupKey = _writeEpoch + '|' + action + '|' + JSON.stringify(data || {});
    if (_inflight[dedupKey] && !opts.noDedup) {
      return _inflight[dedupKey];
    }

    const p = executeFetch(action, data, opts);
    _inflight[dedupKey] = p;
    p.finally(function () { delete _inflight[dedupKey]; });
    return p;
  }

  async function executeFetch(action, data, opts) {
    const url = getGasUrl();
    const body = { action: action, data: data || {}, token: getToken() };
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // WAJIB anti-CORS GAS
        body: JSON.stringify(body)
      });
    } catch (netErr) {
      return { success: false, data: null, message: 'Gagal terhubung ke server GAS. Periksa koneksi internet Anda.' };
    }
    let json;
    try {
      const txt = await res.text();
      json = JSON.parse(txt);
    } catch (parseErr) {
      return { success: false, data: null, message: 'Respon server GAS tidak valid (HTTP ' + res.status + '). Pastikan Web App GAS sudah di-deploy dengan akses Anyone.' };
    }

    // Auto drain antrean async GAS di latar belakang tanpa memblokir UI
    if (json && json.nq > 0 && action !== 'queue.drain') {
      setTimeout(function () {
        fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'queue.drain', data: {}, token: getToken() })
        }).catch(function () {});
      }, 300);
    }

    if (!json.success && json.code === 'AUTH_REQUIRED' && !opts.silentAuth) {
      setToken('');
      clearCachedBoot();
      if (global.WMSApp && global.WMSApp.onSessionExpired) {
        global.WMSApp.onSessionExpired();
      }
    }
    return json;
  }

  // --------------------------------------------------------------------------
  // ADAPTIVE BACKGROUND SYNC (gas-scale-turbo: berhenti saat tab tersembunyi)
  // --------------------------------------------------------------------------
  let _pollTimer = null;
  let _lastActivity = Date.now();
  function markActivity() { _lastActivity = Date.now(); }
  ['click', 'keydown', 'touchstart'].forEach(function (ev) {
    window.addEventListener(ev, markActivity, { passive: true });
  });

  function startAdaptiveSync(callback) {
    stopAdaptiveSync();
    function scheduleNext() {
      const idleMs = Date.now() - _lastActivity;
      const interval = idleMs > 120000 ? 60000 : 25000;
      _pollTimer = setTimeout(async function () {
        if (document.visibilityState === 'visible' && getToken() && !isDemoMode()) {
          try { await callback(); } catch (e) {}
        }
        scheduleNext();
      }, interval);
    }
    scheduleNext();
  }

  function stopAdaptiveSync() {
    if (_pollTimer) { clearTimeout(_pollTimer); _pollTimer = null; }
  }

  // ==========================================================================
  // SEAMLESS LOCAL DEMO & TRAINING ENGINE (Aman, Data Acak Realistis 65+ Lot)
  // Dapat dibuka kapan saja lewat tombol "Mode Latihan / Demo" atau ?demo=1
  // tanpa pernah menyentuh Google Sheets live!
  // ==========================================================================
  function seedDemoDb() {
    const nowMs = Date.now();
    const today = new Date(nowMs).toISOString().slice(0, 10);
    function daysAgoIso(d) { return new Date(nowMs - d * 86400000).toISOString(); }
    function randInt(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }
    function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

    const lines = [
      { Kode_Line: 'SEW-1', Nama_Line: 'Sewing 1', Kategori_Unit: 'Sewing', Status: 'Aktif' },
      { Kode_Line: 'SEW-2', Nama_Line: 'Sewing 2', Kategori_Unit: 'Sewing', Status: 'Aktif' },
      { Kode_Line: 'PRK-1', Nama_Line: 'Perakitan 1', Kategori_Unit: 'Perakitan', Status: 'Aktif' },
      { Kode_Line: 'PRK-2', Nama_Line: 'Perakitan 2', Kategori_Unit: 'Perakitan', Status: 'Aktif' },
      { Kode_Line: 'PRK-3', Nama_Line: 'Perakitan 3', Kategori_Unit: 'Perakitan', Status: 'Aktif' },
      { Kode_Line: 'PRK-5', Nama_Line: 'Perakitan 5', Kategori_Unit: 'Perakitan', Status: 'Aktif' },
      { Kode_Line: 'PRK-6', Nama_Line: 'Perakitan 6', Kategori_Unit: 'Perakitan', Status: 'Aktif' },
      { Kode_Line: 'MIX-1', Nama_Line: 'Mixing 1', Kategori_Unit: 'Mixing', Status: 'Aktif' },
      { Kode_Line: 'MIX-2', Nama_Line: 'Mixing 2', Kategori_Unit: 'Mixing', Status: 'Aktif' },
      { Kode_Line: 'MIX-3', Nama_Line: 'Mixing 3', Kategori_Unit: 'Mixing', Status: 'Aktif' },
      { Kode_Line: 'SEW-SOLO', Nama_Line: 'Sewing Solo', Kategori_Unit: 'Sewing', Status: 'Aktif' }
    ];

    const lokator = [
      { Kode_Lokator: 'L-1', Nama_Zona: 'Zona L (Karton & Box)', Rak_Baris: 'Rak L / Baris 01', Tipe_Lokator: 'Reguler', Kapasitas_Catatan: 'Karton Warna & Ukuran', Status: 'Aktif' },
      { Kode_Lokator: 'L-2', Nama_Zona: 'Zona L (Karton & Box)', Rak_Baris: 'Rak L / Baris 02', Tipe_Lokator: 'Reguler', Kapasitas_Catatan: 'Karton Ekspor', Status: 'Aktif' },
      { Kode_Lokator: 'G2-KARTON', Nama_Zona: 'Gudang 2 (Packaging)', Rak_Baris: 'Rak Karton G2', Tipe_Lokator: 'Reguler', Kapasitas_Catatan: 'Inner Box & Outer Box', Status: 'Aktif' },
      { Kode_Lokator: 'R-A01-01', Nama_Zona: 'Zona A (Kulit & Sintetis)', Rak_Baris: 'Rak A / Baris 01', Tipe_Lokator: 'Reguler', Kapasitas_Catatan: 'Roll Material Utama', Status: 'Aktif' },
      { Kode_Lokator: 'R-A01-02', Nama_Zona: 'Zona A (Kulit & Sintetis)', Rak_Baris: 'Rak A / Baris 02', Tipe_Lokator: 'Reguler', Kapasitas_Catatan: 'Roll Sintetis & PU', Status: 'Aktif' },
      { Kode_Lokator: 'R-A02-01', Nama_Zona: 'Zona A (Kulit & Sintetis)', Rak_Baris: 'Rak A / Baris 03', Tipe_Lokator: 'Reguler', Kapasitas_Catatan: 'Suede & Microfiber', Status: 'Aktif' },
      { Kode_Lokator: 'R-B01-01', Nama_Zona: 'Zona B (Mesh & Lining)', Rak_Baris: 'Rak B / Baris 01', Tipe_Lokator: 'Reguler', Kapasitas_Catatan: 'Sandwich Mesh & Canvas', Status: 'Aktif' },
      { Kode_Lokator: 'R-B02-01', Nama_Zona: 'Zona B (Mesh & Lining)', Rak_Baris: 'Rak B / Baris 02', Tipe_Lokator: 'Reguler', Kapasitas_Catatan: 'Lining & Tricot', Status: 'Aktif' },
      { Kode_Lokator: 'R-C01-01', Nama_Zona: 'Zona C (Outsole & Aksesoris)', Rak_Baris: 'Rak C / Baris 01', Tipe_Lokator: 'Reguler', Kapasitas_Catatan: 'Benang, Zipper, Tali', Status: 'Aktif' },
      { Kode_Lokator: 'R-C01-03', Nama_Zona: 'Zona C (Outsole & Aksesoris)', Rak_Baris: 'Rak C / Baris 03', Tipe_Lokator: 'Reguler', Kapasitas_Catatan: 'Palet Rubber & EVA', Status: 'Aktif' },
      { Kode_Lokator: 'G5-LT2', Nama_Zona: 'Gudang 5 (Foam & Busa)', Rak_Baris: 'Lantai 2 / Area Foam', Tipe_Lokator: 'Reguler', Kapasitas_Catatan: 'Foam Sheet & Sponge', Status: 'Aktif' },
      { Kode_Lokator: 'LOC-SCRAP', Nama_Zona: 'Zona Non-Standar', Rak_Baris: 'Area Scrap', Tipe_Lokator: 'Scrap', Kapasitas_Catatan: 'Khusus Limbah / Scrap', Status: 'Aktif' },
      { Kode_Lokator: 'LOC-REJECT', Nama_Zona: 'Zona Non-Standar', Rak_Baris: 'Area Reject', Tipe_Lokator: 'Reject', Kapasitas_Catatan: 'Khusus Cacat / Klaim QC', Status: 'Aktif' },
      { Kode_Lokator: 'LOC-ALLOWANCE', Nama_Zona: 'Zona Non-Standar', Rak_Baris: 'Area Allowance', Tipe_Lokator: 'Allowance', Kapasitas_Catatan: 'Khusus Cadangan Allowance', Status: 'Aktif' },
      { Kode_Lokator: 'WIP-SEW', Nama_Zona: 'Gudang WIP Sewing', Rak_Baris: 'Area WIP Sewing (Baik)', Tipe_Lokator: 'WIP_Sewing', Kapasitas_Catatan: 'Lokator utama penyimpanan komponen WIP Sewing', Status: 'Aktif' },
      { Kode_Lokator: 'WIP-SEW-RJ', Nama_Zona: 'Gudang WIP Sewing', Rak_Baris: 'Area WIP Sewing (Rijek)', Tipe_Lokator: 'WIP_Sewing_Reject', Kapasitas_Catatan: 'Lokator khusus retur rijek WIP Sewing', Status: 'Aktif' }
    ];

    const supplier = [
      { Supplier_ID: 'SUP-001', Nama_Supplier: 'PT Global Textile Import', Kategori: 'Import', Mata_Uang: 'USD', PIC: 'Mr. Chen', Kontak: '081299001122', Alamat: 'Guangzhou / Port Tanjung Priok', Status: 'Aktif' },
      { Supplier_ID: 'SUP-002', Nama_Supplier: 'CV Jaya Abadi Material', Kategori: 'Lokal', Mata_Uang: 'IDR', PIC: 'Hendra', Kontak: '081344556677', Alamat: 'Tangerang, Banten', Status: 'Aktif' },
      { Supplier_ID: 'SUP-003', Nama_Supplier: 'PT Sumber Karet Nusantara', Kategori: 'Lokal', Mata_Uang: 'IDR', PIC: 'Siti Rahma', Kontak: '081577889900', Alamat: 'Sidoarjo, Jawa Timur', Status: 'Aktif' },
      { Supplier_ID: 'SUP-004', Nama_Supplier: 'Jinjiang Packaging Co., Ltd', Kategori: 'Import', Mata_Uang: 'RMB', PIC: 'Ms. Lin', Kontak: '+86-595-8512009', Alamat: 'Fujian, China', Status: 'Aktif' },
      { Supplier_ID: 'SUP-005', Nama_Supplier: 'PT Prima Karton Sejahtera', Kategori: 'Lokal', Mata_Uang: 'IDR', PIC: 'Bambang', Kontak: '081722334455', Alamat: 'Bekasi, Jawa Barat', Status: 'Aktif' },
      { Supplier_ID: 'SUP-006', Nama_Supplier: 'Dongguan Foam & EVA Tech', Kategori: 'Import', Mata_Uang: 'USD', PIC: 'Kevin Wu', Kontak: '+86-769-8821900', Alamat: 'Dongguan, China', Status: 'Aktif' }
    ];

    const po = [
      { No_PO_Internal: 'QH-2610118', Tanggal_PO: daysAgoIso(12).slice(0, 10), Brand: 'AEROSTRIDE', Customer_Style: 'CLOUD-RUN 26', Keterangan: 'Batch Export Q4', Status: 'Open' },
      { No_PO_Internal: 'QH-2609112', Tanggal_PO: daysAgoIso(15).slice(0, 10), Brand: 'AEROSTRIDE', Customer_Style: 'PASTEL-WALK', Keterangan: 'Seri Warna Pastel', Status: 'Open' },
      { No_PO_Internal: 'QH-2609103-184', Tanggal_PO: daysAgoIso(10).slice(0, 10), Brand: 'VELOCITA', Customer_Style: 'COURT-PRO', Keterangan: 'Order EU & Jepang', Status: 'Open' },
      { No_PO_Internal: 'QH-2610115', Tanggal_PO: daysAgoIso(9).slice(0, 10), Brand: 'VELOCITA', Customer_Style: 'LUNA-SLIP', Keterangan: 'Women Collection', Status: 'Open' },
      { No_PO_Internal: 'PO-INT-2026-088', Tanggal_PO: daysAgoIso(8).slice(0, 10), Brand: 'AEROSTRIDE', Customer_Style: 'RUNNER-X1', Keterangan: 'Batch Produksi Utama', Status: 'Open' },
      { No_PO_Internal: 'PO-INT-2026-091', Tanggal_PO: daysAgoIso(6).slice(0, 10), Brand: 'VELOCITA', Customer_Style: 'STRIDE-LITE', Keterangan: 'Repeat Order', Status: 'Open' },
      { No_PO_Internal: 'PO-INT-2026-095', Tanggal_PO: daysAgoIso(5).slice(0, 10), Brand: 'KINETIX', Customer_Style: 'TRAIL-V2', Keterangan: 'Domestik Series', Status: 'Open' },
      { No_PO_Internal: 'PO-INT-2026-102', Tanggal_PO: daysAgoIso(3).slice(0, 10), Brand: 'KINETIX', Customer_Style: 'URBAN-FLEX', Keterangan: 'Batch Promo Akhir Tahun', Status: 'Open' }
    ];

    const catalog = [
      { kode: 'CTN000769', brand: 'AEROSTRIDE', desk: 'Inner Box Karton Duplex', zh: '彩盒内箱', uk: '490×280×770', warna: 'MINT GREEN', sat: 'PCS', harga: 4800, loks: ['L-1', 'G2-KARTON'] },
      { kode: 'CTN000758', brand: 'AEROSTRIDE', desk: 'Inner Box Karton Duplex', zh: '彩盒内箱', uk: '490×280×770', warna: 'ROSE PINK', sat: 'PCS', harga: 4800, loks: ['L-1', 'G2-KARTON', 'R-A01-02'] },
      { kode: 'CTN000764', brand: 'AEROSTRIDE', desk: 'Inner Box Karton Duplex', zh: '彩盒内箱', uk: '490×280×770', warna: 'LAVENDER', sat: 'PCE', harga: 4950, loks: ['L-1', 'L-2'] },
      { kode: 'CTN001438', brand: 'VELOCITA', desk: 'Inner Box Karton Export', zh: '出口内箱', uk: '490×280×770', warna: 'ICE PINK', sat: 'PCE', harga: 5100, loks: ['G2-KARTON', 'L-2'] },
      { kode: 'CTN001430', brand: 'VELOCITA', desk: 'Master Carton Double Wall', zh: '双瓦楞外箱', uk: '525×330×775', warna: 'KHAKI', sat: 'PCE', harga: 14500, loks: ['L-1', 'L-2'] },
      { kode: 'CTN001431', brand: 'VELOCITA', desk: 'Master Carton Heavy Duty', zh: '加厚外箱', uk: '525×330×775', warna: 'MINT GREEN', sat: 'PCE', harga: 15200, loks: ['L-1', 'G2-KARTON'] },
      { kode: 'FOA000004', brand: 'KINETIX', desk: 'Foam Sheet High Density', zh: '高密度泡棉', uk: '2MM x 1,2M', warna: 'PUTIH', sat: 'MTR', harga: 18500, loks: ['G5-LT2'] },
      { kode: 'FOA000012', brand: 'AEROSTRIDE', desk: 'EVA Cushion Foam Sheet', zh: 'EVA发泡片材', uk: '4MM x 1,2M', warna: 'MINT GREEN', sat: 'MTR', harga: 24000, loks: ['G5-LT2', 'R-A02-01'] },
      { kode: 'MAT-SYN-0042', brand: 'AEROSTRIDE', desk: 'Synthetic Leather Matte 1.2mm', zh: '哑光合成革 1.2mm', uk: '137 CM', warna: 'JET BLACK', sat: 'YARD', harga: 42500, loks: ['R-A01-01', 'R-A01-02'] },
      { kode: 'MAT-SYN-0045', brand: 'AEROSTRIDE', desk: 'PU Leather Soft Touch 1.0mm', zh: '超纤PU革 1.0mm', uk: '137 CM', warna: 'MINT GREEN', sat: 'YARD', harga: 46000, loks: ['R-A01-01', 'R-A01-02'] },
      { kode: 'MAT-SYN-0049', brand: 'VELOCITA', desk: 'Microfiber Suede Premium', zh: '超纤绒面革', uk: '140 CM', warna: 'CREAM', sat: 'YARD', harga: 54000, loks: ['R-A02-01', 'R-A01-02'] },
      { kode: 'MAT-SYN-0053', brand: 'KINETIX', desk: 'Synthetic Nubuck Water-Repel', zh: '防水磨砂革', uk: '137 CM', warna: 'NAVY BLUE', sat: 'YARD', harga: 49500, loks: ['R-A01-01', 'R-A02-01'] },
      { kode: 'MAT-MSH-0108', brand: 'VELOCITA', desk: 'Sandwich Air Mesh Breathable', zh: '透气三明治网布', uk: '150 CM', warna: 'CLOUD WHITE', sat: 'YARD', harga: 29000, loks: ['R-B01-01', 'R-B02-01'] },
      { kode: 'MAT-MSH-0115', brand: 'AEROSTRIDE', desk: 'Engineered Jacquard Mesh', zh: '提花工程网布', uk: '150 CM', warna: 'MINT GREEN', sat: 'YARD', harga: 38500, loks: ['R-B01-01', 'R-B02-01'] },
      { kode: 'MAT-MSH-0122', brand: 'KINETIX', desk: 'Tricot Collar Lining', zh: '鞋口里布', uk: '145 CM', warna: 'CHARCOAL', sat: 'YARD', harga: 21500, loks: ['R-B02-01'] },
      { kode: 'MAT-MSH-0129', brand: 'VELOCITA', desk: 'Canvas Twill Upper 12oz', zh: '12安斜纹帆布', uk: '150 CM', warna: 'SAGE GREEN', sat: 'YARD', harga: 33000, loks: ['R-B01-01'] },
      { kode: 'MAT-RUB-0311', brand: 'KINETIX', desk: 'Rubber Compound Grade-A', zh: 'A级橡胶混炼胶', uk: '25 KG', warna: 'NATURAL GUM', sat: 'KG', harga: 31500, loks: ['R-C01-03'] },
      { kode: 'MAT-RUB-0318', brand: 'AEROSTRIDE', desk: 'Phylon Outsole Molding', zh: '二次MD大底', uk: '38-44', warna: 'CLOUD WHITE', sat: 'PCS', harga: 27500, loks: ['R-C01-03'] },
      { kode: 'MAT-THR-0550', brand: 'AEROSTRIDE', desk: 'Benang Nylon Bonded 210D/3', zh: '尼龙邦迪线 210D/3', uk: '3000M', warna: 'SAFETY ORANGE', sat: 'CONE', harga: 33500, loks: ['R-C01-01'] },
      { kode: 'MAT-THR-0558', brand: 'VELOCITA', desk: 'Benang Polyester Jahit Upper', zh: '鞋面涤纶缝纫线', uk: '3000M', warna: 'MINT GREEN', sat: 'CONE', harga: 29500, loks: ['R-C01-01'] },
      { kode: 'ACC-LAC-0701', brand: 'AEROSTRIDE', desk: 'Shoelace Flat Cotton Waxed', zh: '扁平打蜡棉鞋带', uk: '120 CM', warna: 'ROSE PINK', sat: 'PCS', harga: 2400, loks: ['R-C01-01'] },
      { kode: 'ACC-WOV-0810', brand: 'VELOCITA', desk: 'Woven Tongue Label HD', zh: '高密织唛鞋舌标', uk: '35x25 MM', warna: 'MAROON', sat: 'PCS', harga: 950, loks: ['R-C01-01'] }
    ];

    const material = catalog.map(function (c) {
      return {
        Kode_Barang: c.kode, Brand: c.brand, Deskripsi: c.desk, Ukuran: c.uk,
        Warna: c.warna, Satuan: c.sat, Barcode_SKU: c.kode, Status: 'Aktif'
      };
    });

    const stok = [];
    const usedCombo = {};
    let lotSeq = 1;

    function pushLot(cfg) {
      const key = [cfg.lok, cfg.po, cfg.kode, cfg.warna].join('|').toUpperCase();
      if (usedCombo[key]) return;
      usedCombo[key] = true;
      const lokObj = lokator.find(function (l) { return l.Kode_Lokator === cfg.lok; }) || { Tipe_Lokator: 'Reguler' };
      const idNum = String(lotSeq++).padStart(3, '0');
      const rndTag = Math.random().toString(36).slice(2, 5).toUpperCase();
      stok.push({
        ID_Stok: 'LOT-DEMO-' + idNum + rndTag,
        Kode_Lokator: cfg.lok,
        Tipe_Lokator: lokObj.Tipe_Lokator,
        No_PO_Internal: cfg.po,
        No_Packinglist: cfg.pl || ('PL-' + (lotSeq % 2 === 0 ? 'IMP' : 'LOK') + '-2026-' + String(100 + (lotSeq % 35))),
        Brand: cfg.brand,
        Deskripsi: cfg.desk,
        Nama_Mandarin: cfg.zh || '',
        Kode_Barang: cfg.kode,
        Ukuran: cfg.uk,
        Warna: cfg.warna,
        Kemasan: cfg.kemasan !== undefined ? cfg.kemasan : randInt(2, 28),
        Remark: cfg.remark || (lokObj.Tipe_Lokator === 'Allowance' ? 'Allowance' : 'Bulk'),
        Satuan: cfg.sat,
        Qty_Saldo: cfg.qty,
        Harga_Satuan: cfg.harga,
        Mata_Uang: 'IDR',
        Sumber_Masuk: cfg.sumber || (lokObj.Tipe_Lokator === 'Reguler' ? 'Packinglist' : 'Mutasi_Ke_' + lokObj.Tipe_Lokator),
        Updated_At: daysAgoIso(randInt(0, 7))
      });
    }

    // 1. Seed beberapa lot latihan terstruktur (termasuk L-1 + QH-2610118 + MINT GREEN/ROSE PINK/LAVENDER)
    const guaranteed = [
      { lok: 'L-1', po: 'QH-2610118', cat: catalog[0], qty: randInt(480, 920) },
      { lok: 'L-1', po: 'QH-2610118', cat: catalog[1], qty: randInt(350, 750) },
      { lok: 'L-1', po: 'QH-2610118', cat: catalog[2], qty: randInt(600, 1400) },
      { lok: 'L-1', po: 'QH-2609103-184', cat: catalog[4], qty: randInt(320, 650) },
      { lok: 'L-1', po: 'QH-2609103-184', cat: catalog[5], qty: randInt(240, 580) },
      { lok: 'G2-KARTON', po: 'QH-2609112', cat: catalog[1], qty: randInt(80, 320) },
      { lok: 'G2-KARTON', po: 'QH-2610115', cat: catalog[3], qty: randInt(260, 520) },
      { lok: 'G2-KARTON', po: 'QH-2610118', cat: catalog[0], qty: randInt(180, 450) },
      { lok: 'R-A01-01', po: 'PO-INT-2026-088', cat: catalog[8], qty: randInt(300, 680) },
      { lok: 'R-A01-01', po: 'QH-2610118', cat: catalog[9], qty: randInt(220, 540) },
      { lok: 'R-A01-02', po: 'QH-2610118', cat: catalog[1], qty: randInt(420, 840) },
      { lok: 'R-B02-01', po: 'PO-INT-2026-091', cat: catalog[12], qty: randInt(520, 960) },
      { lok: 'R-B01-01', po: 'QH-2610118', cat: catalog[13], qty: randInt(290, 620) },
      { lok: 'G5-LT2', po: 'QH-2609112', cat: catalog[6], qty: randInt(3500, 12000) },
      { lok: 'G5-LT2', po: 'QH-2610118', cat: catalog[7], qty: randInt(900, 2400) },
      { lok: 'R-C01-03', po: 'PO-INT-2026-095', cat: catalog[16], qty: randInt(600, 1400) },
      { lok: 'LOC-REJECT', po: 'PO-INT-2026-088', cat: catalog[8], qty: randInt(12, 45) },
      { lok: 'LOC-SCRAP', po: 'QH-2609112', cat: catalog[6], qty: randInt(25, 90) },
      { lok: 'LOC-ALLOWANCE', po: 'PO-INT-2026-091', cat: catalog[12], qty: randInt(30, 85), remark: 'Allowance' },
      { lok: 'LOC-ALLOWANCE', po: 'QH-2610118', cat: catalog[0], qty: randInt(25, 70), remark: 'Allowance' }
    ];
    guaranteed.forEach(function (g) {
      pushLot({
        lok: g.lok, po: g.po, kode: g.cat.kode, brand: g.cat.brand, desk: g.cat.desk,
        zh: g.cat.zh, uk: g.cat.uk, warna: g.cat.warna, sat: g.cat.sat, harga: g.cat.harga,
        qty: g.qty, remark: g.remark
      });
    });

    // 2. Tambahkan ~48 lot acak tambahan agar total ~68 lot aktif untuk simulasi pencarian ratusan barang
    const extraColors = ['MINT GREEN', 'ROSE PINK', 'ICE PINK', 'LAVENDER', 'KHAKI', 'JET BLACK', 'CLOUD WHITE', 'NAVY BLUE', 'SAGE GREEN', 'CREAM', 'PUTIH', 'CHARCOAL', 'SAFETY ORANGE', 'MAROON', 'SKY BLUE', 'OLIVE'];
    const regLoks = lokator.filter(function (l) { return l.Tipe_Lokator === 'Reguler'; }).map(function (l) { return l.Kode_Lokator; });
    const poCodes = po.map(function (p) { return p.No_PO_Internal; });
    let guard = 0;
    while (stok.length < 68 && guard < 300) {
      guard++;
      const cat = pick(catalog);
      const useColor = Math.random() < 0.45 ? cat.warna : pick(extraColors);
      const useLok = Math.random() < 0.7 ? pick(cat.loks) : pick(regLoks);
      const usePo = pick(poCodes);
      const qtyBase = cat.sat === 'MTR' ? randInt(400, 4500) : (cat.sat === 'KG' ? randInt(150, 950) : randInt(45, 1250));
      pushLot({
        lok: useLok,
        po: usePo,
        kode: cat.kode,
        brand: cat.brand,
        desk: cat.desk,
        zh: cat.zh,
        uk: cat.uk,
        warna: useColor,
        sat: cat.sat,
        harga: cat.harga,
        qty: qtyBase,
        remark: Math.random() < 0.14 ? 'Allowance' : 'Bulk'
      });
    }

    // 3. Packinglist latihan (3 Menunggu Bongkar, 1 Parsial, 2 Selesai)
    const plHeaders = [
      { No_Packinglist: 'PL-IMP-2026-201', No_Kontainer: 'MSCU-482910-7', Sumber: 'Import', Supplier_ID: 'SUP-001', Supplier_Nama: 'PT Global Textile Import', No_PO_Internal: 'QH-2610118', Tgl_Packinglist: today, Tgl_Estimasi: today, Mata_Uang: 'IDR', Kurs_IDR: 1, Total_Item: 3, Total_Qty: 1150, Total_Nilai: 31800000, Status_Bongkar: 'Menunggu Bongkar', Link_Dokumen_Drive: '', Created_By: 'Rudi Hartono (Admin Gudang)', Created_At: daysAgoIso(0) },
      { No_Packinglist: 'PL-LOK-2026-202', No_Kontainer: 'B-9124-KXT', Sumber: 'Lokal', Supplier_ID: 'SUP-005', Supplier_Nama: 'PT Prima Karton Sejahtera', No_PO_Internal: 'QH-2610118', Tgl_Packinglist: today, Tgl_Estimasi: today, Mata_Uang: 'IDR', Kurs_IDR: 1, Total_Item: 2, Total_Qty: 1400, Total_Nilai: 6720000, Status_Bongkar: 'Menunggu Bongkar', Link_Dokumen_Drive: '', Created_By: 'Rudi Hartono (Admin Gudang)', Created_At: daysAgoIso(0) },
      { No_Packinglist: 'PL-IMP-2026-203', No_Kontainer: 'CMAU-778214-2', Sumber: 'Import', Supplier_ID: 'SUP-006', Supplier_Nama: 'Dongguan Foam & EVA Tech', No_PO_Internal: 'PO-INT-2026-095', Tgl_Packinglist: daysAgoIso(1).slice(0, 10), Tgl_Estimasi: today, Mata_Uang: 'IDR', Kurs_IDR: 1, Total_Item: 2, Total_Qty: 2200, Total_Nilai: 46200000, Status_Bongkar: 'Menunggu Bongkar', Link_Dokumen_Drive: '', Created_By: 'Rudi Hartono (Admin Gudang)', Created_At: daysAgoIso(1) },
      { No_Packinglist: 'PL-LOK-2026-198', No_Kontainer: 'L-8831-UV', Sumber: 'Lokal', Supplier_ID: 'SUP-003', Supplier_Nama: 'PT Sumber Karet Nusantara', No_PO_Internal: 'PO-INT-2026-095', Tgl_Packinglist: daysAgoIso(2).slice(0, 10), Tgl_Estimasi: daysAgoIso(1).slice(0, 10), Mata_Uang: 'IDR', Kurs_IDR: 1, Total_Item: 1, Total_Qty: 600, Total_Nilai: 18900000, Status_Bongkar: 'Parsial', Link_Dokumen_Drive: '', Created_By: 'Rudi Hartono (Admin Gudang)', Created_At: daysAgoIso(2) },
      { No_Packinglist: 'PL-IMP-2026-088', No_Kontainer: 'COSU-771204-3', Sumber: 'Import', Supplier_ID: 'SUP-001', Supplier_Nama: 'PT Global Textile Import', No_PO_Internal: 'PO-INT-2026-088', Tgl_Packinglist: daysAgoIso(4).slice(0, 10), Tgl_Estimasi: daysAgoIso(3).slice(0, 10), Mata_Uang: 'IDR', Kurs_IDR: 1, Total_Item: 1, Total_Qty: 470, Total_Nilai: 19975000, Status_Bongkar: 'Selesai', Link_Dokumen_Drive: '', Created_By: 'Rudi Hartono (Admin Gudang)', Created_At: daysAgoIso(4) }
    ];

    const plDetails = [
      { PL_Detail_ID: 'PL-201-D01', No_Packinglist: 'PL-IMP-2026-201', No_PO_Internal: 'QH-2610118', Brand: 'AEROSTRIDE', Deskripsi: 'PU Leather Soft Touch 1.0mm', Nama_Mandarin: '超纤PU革 1.0mm', Kode_Barang: 'MAT-SYN-0045', Ukuran: '137 CM', Warna: 'MINT GREEN', Kemasan: 20, Satuan: 'YARD', Qty_Packinglist: 400, Harga_Satuan: 46000, Subtotal_Harga: 18400000, Remark: 'Bulk', Qty_Aktual_Bongkar: 0, Selisih: -400, Status_Item: 'Menunggu Bongkar' },
      { PL_Detail_ID: 'PL-201-D02', No_Packinglist: 'PL-IMP-2026-201', No_PO_Internal: 'QH-2610118', Brand: 'AEROSTRIDE', Deskripsi: 'Engineered Jacquard Mesh', Nama_Mandarin: '提花工程网布', Kode_Barang: 'MAT-MSH-0115', Ukuran: '150 CM', Warna: 'MINT GREEN', Kemasan: 15, Satuan: 'YARD', Qty_Packinglist: 250, Harga_Satuan: 38500, Subtotal_Harga: 9625000, Remark: 'Bulk', Qty_Aktual_Bongkar: 0, Selisih: -250, Status_Item: 'Menunggu Bongkar' },
      { PL_Detail_ID: 'PL-201-D03', No_Packinglist: 'PL-IMP-2026-201', No_PO_Internal: 'QH-2610118', Brand: 'AEROSTRIDE', Deskripsi: 'Shoelace Flat Cotton Waxed', Nama_Mandarin: '扁平打蜡棉鞋带', Kode_Barang: 'ACC-LAC-0701', Ukuran: '120 CM', Warna: 'ROSE PINK', Kemasan: 10, Satuan: 'PCS', Qty_Packinglist: 500, Harga_Satuan: 2400, Subtotal_Harga: 1200000, Remark: 'Allowance', Qty_Aktual_Bongkar: 0, Selisih: -500, Status_Item: 'Menunggu Bongkar' },
      { PL_Detail_ID: 'PL-202-D01', No_Packinglist: 'PL-LOK-2026-202', No_PO_Internal: 'QH-2610118', Brand: 'AEROSTRIDE', Deskripsi: 'Inner Box Karton Duplex', Nama_Mandarin: '彩盒内箱', Kode_Barang: 'CTN000769', Ukuran: '490×280×770', Warna: 'MINT GREEN', Kemasan: 16, Satuan: 'PCS', Qty_Packinglist: 800, Harga_Satuan: 4800, Subtotal_Harga: 3840000, Remark: 'Bulk', Qty_Aktual_Bongkar: 0, Selisih: -800, Status_Item: 'Menunggu Bongkar' },
      { PL_Detail_ID: 'PL-202-D02', No_Packinglist: 'PL-LOK-2026-202', No_PO_Internal: 'QH-2610118', Brand: 'AEROSTRIDE', Deskripsi: 'Inner Box Karton Duplex', Nama_Mandarin: '彩盒内箱', Kode_Barang: 'CTN000758', Ukuran: '490×280×770', Warna: 'ROSE PINK', Kemasan: 12, Satuan: 'PCS', Qty_Packinglist: 600, Harga_Satuan: 4800, Subtotal_Harga: 2880000, Remark: 'Bulk', Qty_Aktual_Bongkar: 0, Selisih: -600, Status_Item: 'Menunggu Bongkar' },
      { PL_Detail_ID: 'PL-203-D01', No_Packinglist: 'PL-IMP-2026-203', No_PO_Internal: 'PO-INT-2026-095', Brand: 'KINETIX', Deskripsi: 'Foam Sheet High Density', Nama_Mandarin: '高密度泡棉', Kode_Barang: 'FOA000004', Ukuran: '2MM x 1,2M', Warna: 'PUTIH', Kemasan: 25, Satuan: 'MTR', Qty_Packinglist: 1200, Harga_Satuan: 18500, Subtotal_Harga: 22200000, Remark: 'Bulk', Qty_Aktual_Bongkar: 0, Selisih: -1200, Status_Item: 'Menunggu Bongkar' },
      { PL_Detail_ID: 'PL-203-D02', No_Packinglist: 'PL-IMP-2026-203', No_PO_Internal: 'PO-INT-2026-095', Brand: 'AEROSTRIDE', Deskripsi: 'EVA Cushion Foam Sheet', Nama_Mandarin: 'EVA发泡片材', Kode_Barang: 'FOA000012', Ukuran: '4MM x 1,2M', Warna: 'MINT GREEN', Kemasan: 20, Satuan: 'MTR', Qty_Packinglist: 1000, Harga_Satuan: 24000, Subtotal_Harga: 24000000, Remark: 'Bulk', Qty_Aktual_Bongkar: 0, Selisih: -1000, Status_Item: 'Menunggu Bongkar' },
      { PL_Detail_ID: 'PL-198-D01', No_Packinglist: 'PL-LOK-2026-198', No_PO_Internal: 'PO-INT-2026-095', Brand: 'KINETIX', Deskripsi: 'Rubber Compound Grade-A', Nama_Mandarin: 'A级橡胶混炼胶', Kode_Barang: 'MAT-RUB-0311', Ukuran: '25 KG', Warna: 'NATURAL GUM', Kemasan: 24, Satuan: 'KG', Qty_Packinglist: 600, Harga_Satuan: 31500, Subtotal_Harga: 18900000, Remark: 'Bulk', Qty_Aktual_Bongkar: 350, Selisih: -250, Status_Item: 'Parsial' },
      { PL_Detail_ID: 'PL-088-D01', No_Packinglist: 'PL-IMP-2026-088', No_PO_Internal: 'PO-INT-2026-088', Brand: 'AEROSTRIDE', Deskripsi: 'Synthetic Leather Matte 1.2mm', Nama_Mandarin: '哑光合成革 1.2mm', Kode_Barang: 'MAT-SYN-0042', Ukuran: '137 CM', Warna: 'JET BLACK', Kemasan: 24, Satuan: 'YARD', Qty_Packinglist: 470, Harga_Satuan: 42500, Subtotal_Harga: 19975000, Remark: 'Bulk', Qty_Aktual_Bongkar: 468, Selisih: -2, Status_Item: 'Selesai' }
    ];

    // 4. Riwayat Masuk, Keluar, Retur, Mutasi acak agar Dashboard & Riwayat langsung hidup
    const txMasuk = [];
    for (let i = 0; i < 6; i++) {
      const lot = stok[i % stok.length];
      txMasuk.push({
        No_Terima: 'RCV-DEMO-' + String(101 + i),
        Tanggal_Bongkar: daysAgoIso(randInt(0, 9)),
        No_Packinglist: lot.No_Packinglist,
        PL_Detail_ID: 'PL-D0' + (i + 1),
        ID_Stok: lot.ID_Stok,
        Kode_Lokator_Tujuan: lot.Kode_Lokator,
        Qty_Aktual: randInt(150, 620),
        Harga_Satuan: lot.Harga_Satuan,
        Petugas_Validasi: 'Rudi Hartono (Admin Gudang)',
        Catatan: 'Simulasi bongkar latihan'
      });
    }

    const pemintaNames = ['Ibraim (Leader Prk 1)', 'Andi (Leader Sew 1)', 'Sari (Leader Sew 2)', 'Bambang (Prk 3)', 'Dedi (Mixing 2)', 'Yuli (Sewing Solo)', 'Hadi (Prk 5)', 'Rina (Mixing 1)'];
    const txKeluar = [];
    for (let i = 0; i < 16; i++) {
      const lot = stok[i % 16];
      const ln = lines[i % lines.length];
      txKeluar.push({
        No_Slip_Keluar: 'OUT-DEMO-' + String(201 + i),
        Tanggal_Keluar: daysAgoIso(randInt(0, 9)),
        Tujuan_Produksi: ln.Nama_Line,
        Nama_Peminta: pemintaNames[i % pemintaNames.length],
        Nama_Penyiap: 'Rudi Hartono (Admin Gudang)',
        ID_Stok: lot.ID_Stok,
        Kode_Lokator_Asal: lot.Kode_Lokator,
        No_PO_Internal: lot.No_PO_Internal,
        Kode_Barang: lot.Kode_Barang,
        Brand: lot.Brand,
        Deskripsi: lot.Deskripsi,
        Ukuran: lot.Ukuran,
        Warna: lot.Warna,
        Qty_Keluar: randInt(25, 220),
        Satuan: lot.Satuan,
        Catatan: 'Shift ' + ((i % 2) + 1) + ' • SPK-DEMO-' + (10 + i)
      });
    }

    const txRetur = [
      { No_Retur: 'RET-DEMO-01', Tanggal_Retur: daysAgoIso(1), Asal_Produksi: 'Perakitan 1', Nama_Pengembali: 'Ibraim', Nama_Penerima: 'Rudi Hartono (Admin Gudang)', ID_Stok: stok[0].ID_Stok, Kode_Lokator_Tujuan: 'L-1', No_PO_Internal: stok[0].No_PO_Internal, Kode_Barang: stok[0].Kode_Barang, Brand: stok[0].Brand, Deskripsi: stok[0].Deskripsi, Ukuran: stok[0].Ukuran, Warna: stok[0].Warna, Qty_Retur: 25, Satuan: stok[0].Satuan, Kondisi_Barang: 'Baik', Alasan_Retur: 'Sisa produksi shift 1' },
      { No_Retur: 'RET-DEMO-02', Tanggal_Retur: daysAgoIso(3), Asal_Produksi: 'Sewing 2', Nama_Pengembali: 'Sari', Nama_Penerima: 'Rudi Hartono (Admin Gudang)', ID_Stok: stok[8].ID_Stok, Kode_Lokator_Tujuan: 'LOC-REJECT', No_PO_Internal: stok[8].No_PO_Internal, Kode_Barang: stok[8].Kode_Barang, Brand: stok[8].Brand, Deskripsi: stok[8].Deskripsi, Ukuran: stok[8].Ukuran, Warna: stok[8].Warna, Qty_Retur: 8, Satuan: stok[8].Satuan, Kondisi_Barang: 'Rijek', Alasan_Retur: 'Permukaan tergores' }
    ];

    const txMutasi = [
      { No_Mutasi: 'MOV-DEMO-01', Tanggal_Mutasi: daysAgoIso(1), Jenis_Mutasi: 'Pindah_Lokator', ID_Stok_Asal: stok[0].ID_Stok, Lokator_Asal: 'G2-KARTON', ID_Stok_Tujuan: stok[0].ID_Stok, Lokator_Tujuan: 'L-1', No_PO_Internal: stok[0].No_PO_Internal, Kode_Barang: stok[0].Kode_Barang, Brand: stok[0].Brand, Ukuran: stok[0].Ukuran, Warna: stok[0].Warna, Qty_Mutasi: 120, Alasan: 'Konsolidasi rak karton', Petugas: 'Rudi Hartono (Admin Gudang)' },
      { No_Mutasi: 'MOV-DEMO-02', Tanggal_Mutasi: daysAgoIso(2), Jenis_Mutasi: 'Ke_Reject', ID_Stok_Asal: stok[8].ID_Stok, Lokator_Asal: 'R-A01-01', ID_Stok_Tujuan: stok[16].ID_Stok, Lokator_Tujuan: 'LOC-REJECT', No_PO_Internal: stok[8].No_PO_Internal, Kode_Barang: stok[8].Kode_Barang, Brand: stok[8].Brand, Ukuran: stok[8].Ukuran, Warna: stok[8].Warna, Qty_Mutasi: 15, Alasan: 'Warna belang saat QC', Petugas: 'Rudi Hartono (Admin Gudang)' }
    ];

    const stoHeaders = [
      { No_STO: 'STO-DEMO-001', Tanggal_STO: daysAgoIso(0), Cakupan_Zona_Lokator: 'Zona L & Zona A', Petugas_Hitung: 'Rudi Hartono (Admin Gudang)', Total_Item_Diperiksa: 3, Total_Item_Selisih: 1, Status_Approval: 'Menunggu Approval', Approved_By: '', Approved_At: '', Catatan: 'Simulasi opname rutin untuk latihan approval Manager/Owner' }
    ];
    const stoDetails = [
      { STO_Detail_ID: 'STO-DEMO-001-I0001', No_STO: 'STO-DEMO-001', ID_Stok: stok[0].ID_Stok, Kode_Lokator: stok[0].Kode_Lokator, No_PO_Internal: stok[0].No_PO_Internal, Kode_Barang: stok[0].Kode_Barang, Brand: stok[0].Brand, Deskripsi: stok[0].Deskripsi, Ukuran: stok[0].Ukuran, Warna: stok[0].Warna, Qty_Sistem: stok[0].Qty_Saldo, Qty_Fisik: Math.max(0, stok[0].Qty_Saldo - 5), Selisih: -5, Keterangan: 'Selisih 5 pcs rusak sudut' },
      { STO_Detail_ID: 'STO-DEMO-001-I0002', No_STO: 'STO-DEMO-001', ID_Stok: stok[8].ID_Stok, Kode_Lokator: stok[8].Kode_Lokator, No_PO_Internal: stok[8].No_PO_Internal, Kode_Barang: stok[8].Kode_Barang, Brand: stok[8].Brand, Deskripsi: stok[8].Deskripsi, Ukuran: stok[8].Ukuran, Warna: stok[8].Warna, Qty_Sistem: stok[8].Qty_Saldo, Qty_Fisik: stok[8].Qty_Saldo, Selisih: 0, Keterangan: 'Sesuai fisik' },
      { STO_Detail_ID: 'STO-DEMO-001-I0003', No_STO: 'STO-DEMO-001', ID_Stok: stok[11].ID_Stok, Kode_Lokator: stok[11].Kode_Lokator, No_PO_Internal: stok[11].No_PO_Internal, Kode_Barang: stok[11].Kode_Barang, Brand: stok[11].Brand, Deskripsi: stok[11].Deskripsi, Ukuran: stok[11].Ukuran, Warna: stok[11].Warna, Qty_Sistem: stok[11].Qty_Saldo, Qty_Fisik: stok[11].Qty_Saldo, Selisih: 0, Keterangan: 'Sesuai fisik' }
    ];

    const demoUsers = [
      { User_ID: 'USR-OWN', Username: 'owner', Nama_Lengkap: 'Owner Latihan (Demo)', Role: 'Owner', Status: 'Aktif', Last_Login: new Date().toISOString() },
      { User_ID: 'USR-MGR', Username: 'manager', Nama_Lengkap: 'Budi Santoso (Manager Demo)', Role: 'Manager', Status: 'Aktif', Last_Login: new Date().toISOString() },
      { User_ID: 'USR-ADM', Username: 'admin', Nama_Lengkap: 'Rudi Hartono (Admin Demo)', Role: 'Admin', Status: 'Aktif', Last_Login: new Date().toISOString() }
    ];

    const strukTemplates = [
      {
        id: 'ST-BARCODE-LOT', kode: 'LABEL_BARCODE_LOT', nama: 'Label Barcode & QR Lot Material (58/80mm)', jenis: 'LABEL_BARCODE', lebar: 58, aktif: 'Aktif', riwayat: '[]',
        isi: '[C][B]{{TOKO_NAMA}}\n[C]LABEL IDENTITAS LOT MATERIAL\n[=]\n[C][BOX]LOKATOR: {{KODE_LOKATOR}} ({{TIPE_LOKATOR}})\n[-]\n[LR]PO Internal||{{NO_PO_INTERNAL}}\n[LR]Packinglist||{{NO_PACKINGLIST}}\n[LR]Brand||{{BRAND}}\n[LR]Kode Brg||{{KODE_BARANG}}\n[L][B]{{DESKRIPSI}}\n[LR]Ukuran / Warna||{{UKURAN}} / {{WARNA}}\n[=]\n[C][2][B]QTY: {{QTY_SALDO|angka}} {{SATUAN}}\n[-]\n[BAR]{{ID_STOK}}\n[C]{{ID_STOK}}\n[QR]{{ID_STOK}}\n[C]Tgl: {{TANGGAL}}\n[FEED]\n[CUT]'
      },
      {
        id: 'ST-BARCODE-LOKATOR', kode: 'LABEL_LOKATOR', nama: 'Label Rak / Kode Lokator (58/80mm)', jenis: 'LABEL_LOKATOR', lebar: 58, aktif: 'Aktif', riwayat: '[]',
        isi: '[C][B]WMS GUDANG MATERIAL\n[=]\n[C][2][B]{{KODE_LOKATOR}}\n[C][BOX]{{TIPE_LOKATOR|kapital}}\n[C]{{NAMA_ZONA}} - {{RAK_BARIS}}\n[-]\n[BAR]{{KODE_LOKATOR}}\n[QR]{{KODE_LOKATOR}}\n[FEED]\n[CUT]'
      },
      {
        id: 'ST-SLIP-KELUAR', kode: 'SLIP_KELUAR_THERMAL', nama: 'Slip Cepat Keluar Produksi (58/80mm)', jenis: 'SLIP_KELUAR', lebar: 58, aktif: 'Aktif', riwayat: '[]',
        isi: '[C][B]{{TOKO_NAMA}}\n[C]SLIP PENGELUARAN MATERIAL\n[=]\n[LR]No. Slip||{{NO_SLIP}}\n[LR]Tanggal||{{TANGGAL}}\n[C][BOX]TUJUAN: {{TUJUAN_PRODUKSI|kapital}}\n[LR]Peminta||{{NAMA_PEMINTA}}\n[LR]Penyiap||{{NAMA_PENYIAP}}\n[-]\n{{#ITEM}}\n[L][B]{{KODE_BARANG}} ({{LOKATOR}})\n[LR]{{UKURAN}}/{{WARNA}}||{{QTY|angka}} {{SATUAN}}\n{{/ITEM}}\n[=]\n[BAR]{{NO_SLIP}}\n[QR]{{URL_VERIFIKASI}}\n[FEED]\n[CUT]'
      }
    ];

    const deTemplates = [
      { id: 'TPL-RCV-PL', kode: 'RCV', nama: 'Report Penerimaan Material per Packinglist', modul: 'INBOUND', engine: 'builtin_a4', versi: 1, aktif: 'Aktif' },
      { id: 'TPL-OUT-PROD', kode: 'OUT', nama: 'Slip Pengeluaran Material ke Produksi', modul: 'OUTBOUND', engine: 'builtin_a4', versi: 1, aktif: 'Aktif' },
      { id: 'TPL-RET-PROD', kode: 'RET', nama: 'Report Retur Material dari Produksi', modul: 'RETUR', engine: 'builtin_a4', versi: 1, aktif: 'Aktif' },
      { id: 'TPL-STO-BA', kode: 'STO', nama: 'Berita Acara Stock Opname (STO)', modul: 'STO', engine: 'builtin_a4', versi: 1, aktif: 'Aktif' },
      { id: 'TPL-MUT-LOK', kode: 'MOV', nama: 'Laporan Mutasi Lokator (Scrap/Reject/Allowance)', modul: 'MUTASI', engine: 'builtin_a4', versi: 1, aktif: 'Aktif' },
      { id: 'TPL-STK-VAL', kode: 'STK', nama: 'Rekapitulasi Stok & Valuasi Gudang Material', modul: 'STOK', engine: 'builtin_a4', versi: 1, aktif: 'Aktif' }
    ];

    return {
      settings: { COMPANY_NAME: 'WMS GUDANG MATERIAL (MODE LATIHAN)', COMPANY_ADDRESS: 'Area Simulasi Training Operator Gudang', COMPANY_PHONE: '(021) 555-0199' },
      masters: { lokator: lokator, supplier: supplier, po: po, material: material, produksi: lines },
      stok: stok,
      packinglist: { headers: plHeaders, details: plDetails },
      transaksi: { masuk: txMasuk, keluar: txKeluar, retur: txRetur, mutasi: txMutasi },
      sto: { headers: stoHeaders, details: stoDetails },
      wip: seedWipDemoData(today, daysAgoIso),
      users: demoUsers,
      audit: [{ Log_ID: 'LOG-DEMO-01', Timestamp: new Date().toISOString(), User: 'SYSTEM', Aksi: 'INIT_TRAINING_DEMO', Target_Sheet: 'SIMULASI', Jumlah_Baris: stok.length, Ringkasan: 'Mode Latihan aktif dengan ' + stok.length + ' lot stok acak. Aman — tidak mengubah Google Sheets live.' }],
      struk: { templates: strukTemplates, printer: { lebar: 58, metode: 'dialog', rangkap: 1, potong: true, beep: false, hemat: false } },
      docEngine: { templates: deTemplates, pejabat: [{ id: 'PJB-01', nama: 'Budi Santoso', jabatan: 'Manager Gudang', nip: 'MGR-001', aktif: 'Aktif' }], dokumenTerbaru: [] }
    };
  }

  function seedWipDemoData(today, daysAgoIso) {
    const tdy = today || new Date().toISOString().slice(0, 10);
    const ago = daysAgoIso || function (d) { return new Date(Date.now() - d * 86400000).toISOString(); };
    const wipStok = [
      { ID_WIP_Stok: 'WIP-LOT-DEMO-001', Kode_Lokator: 'WIP-SEW', Kondisi: 'Baik', Kode_Barang: 'WIP-BA-001', Deskripsi: 'Body Atas', No_PO_Internal: 'QH-2610118', Brand: 'AEROSTRIDE', Size: '20"', Qty_Saldo: 640, Satuan: 'PCE', Kemasan: 'BE', Jumlah_Kemasan: 12, Warna: 'JET BLACK', Nama_Mandarin: '上箱体', Remark: 'Bulk', Harga_Satuan: 18500, Mata_Uang: 'IDR', No_Packinglist: 'PL-SOLO-2026-008', Sumber_Terakhir: 'Pabrik Solo', Updated_At: ago(0) },
      { ID_WIP_Stok: 'WIP-LOT-DEMO-002', Kode_Lokator: 'WIP-SEW', Kondisi: 'Baik', Kode_Barang: 'WIP-BB-002', Deskripsi: 'Body Bawah', No_PO_Internal: 'QH-2610118', Brand: 'AEROSTRIDE', Size: '20"', Qty_Saldo: 520, Satuan: 'PCE', Kemasan: 'BE', Jumlah_Kemasan: 10, Warna: 'JET BLACK', Nama_Mandarin: '下箱体', Remark: 'Bulk', Harga_Satuan: 0, Mata_Uang: 'IDR', No_Packinglist: 'WIP-IN-DEMO-01', Sumber_Terakhir: 'Sewing Line 1', Updated_At: ago(1) },
      { ID_WIP_Stok: 'WIP-LOT-DEMO-003', Kode_Lokator: 'WIP-SEW', Kondisi: 'Baik', Kode_Barang: 'WIP-SSW-003', Deskripsi: 'Sensowei', No_PO_Internal: 'QH-2609103-184', Brand: 'VELOCITA', Size: '24"', Qty_Saldo: 410, Satuan: 'PCE', Kemasan: 'PK', Jumlah_Kemasan: 8, Warna: 'MINT GREEN', Nama_Mandarin: '伸缩围', Remark: 'Bulk', Harga_Satuan: 12000, Mata_Uang: 'IDR', No_Packinglist: 'PL-SOLO-2026-008', Sumber_Terakhir: 'Pabrik Solo', Updated_At: ago(1) },
      { ID_WIP_Stok: 'WIP-LOT-DEMO-004', Kode_Lokator: 'WIP-SEW', Kondisi: 'Baik', Kode_Barang: 'WIP-BA-004', Deskripsi: 'Body Atas', No_PO_Internal: 'PO-INT-2026-091', Brand: 'VELOCITA', Size: '28"', Qty_Saldo: 85, Satuan: 'PCE', Kemasan: 'PK', Jumlah_Kemasan: 2, Warna: 'ROSE PINK', Nama_Mandarin: '上箱体', Remark: 'Allowance', Harga_Satuan: 0, Mata_Uang: 'IDR', No_Packinglist: 'WIP-IN-DEMO-02', Sumber_Terakhir: 'Sewing Line 2', Updated_At: ago(2) },
      { ID_WIP_Stok: 'WIP-LOT-DEMO-005', Kode_Lokator: 'WIP-SEW-RJ', Kondisi: 'Rijek', Kode_Barang: 'WIP-BA-001', Deskripsi: 'Body Atas', No_PO_Internal: 'QH-2610118', Brand: 'AEROSTRIDE', Size: '20"', Qty_Saldo: 14, Satuan: 'PCE', Kemasan: 'BE', Jumlah_Kemasan: 1, Warna: 'JET BLACK', Nama_Mandarin: '上箱体', Remark: 'Bulk', Harga_Satuan: 18500, Mata_Uang: 'IDR', No_Packinglist: 'WIP-RET-DEMO-01', Sumber_Terakhir: 'Retur Perakitan 1 (Rijek)', Updated_At: ago(1) }
    ];

    const plHeaders = [
      { No_Packinglist: 'PL-SOLO-2026-011', Tgl_Packinglist: tdy, Tgl_Estimasi: tdy, Asal_Pabrik: 'Pabrik Solo', No_PO_Internal: 'QH-2610118', Mata_Uang: 'IDR', Kurs_IDR: 1, Total_Item: 2, Total_Qty: 750, Total_Nilai: 12075000, Status_Bongkar: 'Menunggu Bongkar', Catatan: 'Pengiriman truk Solo batch pagi', Created_By: 'Rudi Hartono (Admin Demo)', Created_At: ago(0) },
      { No_Packinglist: 'PL-SOLO-2026-008', Tgl_Packinglist: ago(2).slice(0, 10), Tgl_Estimasi: ago(1).slice(0, 10), Asal_Pabrik: 'Pabrik Solo', No_PO_Internal: 'QH-2610118', Mata_Uang: 'IDR', Kurs_IDR: 1, Total_Item: 2, Total_Qty: 810, Total_Nilai: 12320000, Status_Bongkar: 'Selesai', Catatan: 'Sudah masuk & bersatu di WIP-SEW', Created_By: 'Rudi Hartono (Admin Demo)', Created_At: ago(2) }
    ];

    const plDetails = [
      { PL_Detail_ID: 'PL-SOLO-011-WD001', No_Packinglist: 'PL-SOLO-2026-011', Kode_Barang: 'WIP-BA-001', Deskripsi: 'Body Atas', No_PO_Internal: 'QH-2610118', Brand: 'AEROSTRIDE', Size: '20"', Qty_Packinglist: 450, Satuan: 'PCE', Kemasan: 'BE', Warna: 'JET BLACK', Nama_Mandarin: '上箱体', Remark: 'Bulk', Harga_Satuan: 18500, Subtotal_Harga: 8325000, Qty_Aktual_Bongkar: 0, Selisih: -450, Status_Item: 'Menunggu Bongkar' },
      { PL_Detail_ID: 'PL-SOLO-011-WD002', No_Packinglist: 'PL-SOLO-2026-011', Kode_Barang: 'WIP-SSW-003', Deskripsi: 'Sensowei', No_PO_Internal: 'QH-2610118', Brand: 'AEROSTRIDE', Size: '24"', Qty_Packinglist: 300, Satuan: 'PCE', Kemasan: 'PK', Warna: 'MINT GREEN', Nama_Mandarin: '伸缩围', Remark: 'Allowance', Harga_Satuan: 12500, Subtotal_Harga: 3750000, Qty_Aktual_Bongkar: 0, Selisih: -300, Status_Item: 'Menunggu Bongkar' },
      { PL_Detail_ID: 'PL-SOLO-008-WD001', No_Packinglist: 'PL-SOLO-2026-008', Kode_Barang: 'WIP-BA-001', Deskripsi: 'Body Atas', No_PO_Internal: 'QH-2610118', Brand: 'AEROSTRIDE', Size: '20"', Qty_Packinglist: 400, Satuan: 'PCE', Kemasan: 'BE', Warna: 'JET BLACK', Nama_Mandarin: '上箱体', Remark: 'Bulk', Harga_Satuan: 18500, Subtotal_Harga: 7400000, Qty_Aktual_Bongkar: 400, Selisih: 0, Status_Item: 'Selesai' },
      { PL_Detail_ID: 'PL-SOLO-008-WD002', No_Packinglist: 'PL-SOLO-2026-008', Kode_Barang: 'WIP-SSW-003', Deskripsi: 'Sensowei', No_PO_Internal: 'QH-2609103-184', Brand: 'VELOCITA', Size: '24"', Qty_Packinglist: 410, Satuan: 'PCE', Kemasan: 'PK', Warna: 'MINT GREEN', Nama_Mandarin: '伸缩围', Remark: 'Bulk', Harga_Satuan: 12000, Subtotal_Harga: 4920000, Qty_Aktual_Bongkar: 410, Selisih: 0, Status_Item: 'Selesai' }
    ];

    const masuk = [
      { No_Terima: 'WIP-IN-DEMO-01', Tanggal_Masuk: ago(1), Sumber_Masuk: 'Sewing Line 1', No_Packinglist: '-', PL_Detail_ID: '', Nama_Pengirim: 'Andi (Leader Sew 1)', Nama_Penerima: 'Rudi Hartono (Admin Demo)', ID_WIP_Stok: 'WIP-LOT-DEMO-002', Kode_Lokator_Tujuan: 'WIP-SEW', Kode_Barang: 'WIP-BB-002', Deskripsi: 'Body Bawah', No_PO_Internal: 'QH-2610118', Brand: 'AEROSTRIDE', Size: '20"', Qty_Masuk: 520, Satuan: 'PCE', Kemasan: 'BE', Warna: 'JET BLACK', Nama_Mandarin: '下箱体', Remark: 'Bulk', Harga_Satuan: 0, Catatan: 'Setoran hasil jahit shift 1' },
      { No_Terima: 'WIP-IN-DEMO-02', Tanggal_Masuk: ago(2), Sumber_Masuk: 'Sewing Line 2', No_Packinglist: '-', PL_Detail_ID: '', Nama_Pengirim: 'Sari (Leader Sew 2)', Nama_Penerima: 'Rudi Hartono (Admin Demo)', ID_WIP_Stok: 'WIP-LOT-DEMO-004', Kode_Lokator_Tujuan: 'WIP-SEW', Kode_Barang: 'WIP-BA-004', Deskripsi: 'Body Atas', No_PO_Internal: 'PO-INT-2026-091', Brand: 'VELOCITA', Size: '28"', Qty_Masuk: 85, Satuan: 'PCE', Kemasan: 'PK', Warna: 'ROSE PINK', Nama_Mandarin: '上箱体', Remark: 'Allowance', Harga_Satuan: 0, Catatan: 'Allowance cadangan warna pink' },
      { No_Terima: 'WIP-SOLO-DEMO-01', Tanggal_Masuk: ago(1), Sumber_Masuk: 'Pabrik Solo', No_Packinglist: 'PL-SOLO-2026-008', PL_Detail_ID: 'PL-SOLO-008-WD001', Nama_Pengirim: 'Yuli (Pabrik Solo)', Nama_Penerima: 'Rudi Hartono (Admin Demo)', ID_WIP_Stok: 'WIP-LOT-DEMO-001', Kode_Lokator_Tujuan: 'WIP-SEW', Kode_Barang: 'WIP-BA-001', Deskripsi: 'Body Atas', No_PO_Internal: 'QH-2610118', Brand: 'AEROSTRIDE', Size: '20"', Qty_Masuk: 400, Satuan: 'PCE', Kemasan: 'BE', Warna: 'JET BLACK', Nama_Mandarin: '上箱体', Remark: 'Bulk', Harga_Satuan: 18500, Catatan: 'Validasi bongkar PL Solo' }
    ];

    const keluar = [
      { No_Slip_Keluar: 'WIP-OUT-DEMO-01', Tanggal_Keluar: ago(1), Tujuan_Perakitan: 'Perakitan 1', Nama_Peminta: 'Ibraim (Perakitan 1)', Nama_Penyiap: 'Rudi Hartono (Admin Demo)', ID_WIP_Stok: 'WIP-LOT-DEMO-001', Kode_Lokator_Asal: 'WIP-SEW', Kode_Barang: 'WIP-BA-001', Deskripsi: 'Body Atas', No_PO_Internal: 'QH-2610118', Brand: 'AEROSTRIDE', Size: '20"', Qty_Keluar: 150, Satuan: 'PCE', Kemasan: 'BE', Warna: 'JET BLACK', Nama_Mandarin: '上箱体', Remark: 'Bulk', Catatan: 'Supply Perakitan 1 shift pagi' },
      { No_Slip_Keluar: 'WIP-OUT-DEMO-02', Tanggal_Keluar: ago(0), Tujuan_Perakitan: 'Perakitan 3', Nama_Peminta: 'Bambang (Perakitan 3)', Nama_Penyiap: 'Rudi Hartono (Admin Demo)', ID_WIP_Stok: 'WIP-LOT-DEMO-003', Kode_Lokator_Asal: 'WIP-SEW', Kode_Barang: 'WIP-SSW-003', Deskripsi: 'Sensowei', No_PO_Internal: 'QH-2609103-184', Brand: 'VELOCITA', Size: '24"', Qty_Keluar: 90, Satuan: 'PCE', Kemasan: 'PK', Warna: 'MINT GREEN', Nama_Mandarin: '伸缩围', Remark: 'Bulk', Catatan: 'Batch siang' }
    ];

    const retur = [
      { No_Retur: 'WIP-RET-DEMO-01', Tanggal_Retur: ago(1), Arah_Retur: 'Perakitan_Ke_WIP', Unit_Terkait: 'Perakitan 1', Nama_Pengirim: 'Ibraim (Perakitan 1)', Nama_Penerima: 'Rudi Hartono (Admin Demo)', Kondisi_Barang: 'Rijek', ID_WIP_Stok: 'WIP-LOT-DEMO-005', Kode_Lokator: 'WIP-SEW-RJ', Kode_Barang: 'WIP-BA-001', Deskripsi: 'Body Atas', No_PO_Internal: 'QH-2610118', Brand: 'AEROSTRIDE', Size: '20"', Qty_Retur: 14, Satuan: 'PCE', Kemasan: 'BE', Warna: 'JET BLACK', Nama_Mandarin: '上箱体', Remark: 'Bulk', Alasan_Retur: 'Jahitan sudut lepas perlu repair' }
    ];

    return { stok: wipStok, plHeaders: plHeaders, plDetails: plDetails, masuk: masuk, keluar: keluar, retur: retur };
  }

  function resetDemoDb() {
    const db = seedDemoDb();
    saveDemoDb(db);
    clearCachedBoot();
    return db;
  }

  function loadDemoDb() {
    try {
      const raw = localStorage.getItem(STORAGE_DEMO);
      if (raw) {
        const parsed = JSON.parse(raw);
        let dirty = false;
        if (!parsed.wip) {
          parsed.wip = seedWipDemoData();
          dirty = true;
        }
        if (parsed.masters && Array.isArray(parsed.masters.lokator)) {
          if (!parsed.masters.lokator.some(function (l) { return l.Kode_Lokator === 'WIP-SEW'; })) {
            parsed.masters.lokator.push({ Kode_Lokator: 'WIP-SEW', Nama_Zona: 'Gudang WIP Sewing', Rak_Baris: 'Area WIP Sewing (Baik)', Tipe_Lokator: 'WIP_Sewing', Kapasitas_Catatan: 'Lokator utama penyimpanan komponen WIP Sewing', Status: 'Aktif' });
            dirty = true;
          }
          if (!parsed.masters.lokator.some(function (l) { return l.Kode_Lokator === 'WIP-SEW-RJ'; })) {
            parsed.masters.lokator.push({ Kode_Lokator: 'WIP-SEW-RJ', Nama_Zona: 'Gudang WIP Sewing', Rak_Baris: 'Area WIP Sewing (Rijek)', Tipe_Lokator: 'WIP_Sewing_Reject', Kapasitas_Catatan: 'Lokator khusus retur rijek WIP Sewing', Status: 'Aktif' });
            dirty = true;
          }
        }
        if (dirty) saveDemoDb(parsed);
        return parsed;
      }
    } catch (e) {}
    const db = seedDemoDb();
    saveDemoDb(db);
    return db;
  }

  function saveDemoDb(db) {
    try { localStorage.setItem(STORAGE_DEMO, JSON.stringify(db)); } catch (e) {}
  }

  function computeDemoDashboard(db, user) {
    let totalStokQty = 0, totalLotAktif = 0, totalNilaiStok = 0;
    const byTipe = { Reguler: 0, Scrap: 0, Reject: 0, Allowance: 0 };
    db.stok.forEach(function (r) {
      const q = Number(r.Qty_Saldo || 0);
      if (q <= 0) return;
      totalStokQty += q;
      totalLotAktif++;
      totalNilaiStok += q * Number(r.Harga_Satuan || 0);
      byTipe[r.Tipe_Lokator] = (byTipe[r.Tipe_Lokator] || 0) + q;
    });
    let pendingPl = 0, pendingLokal = 0, pendingImport = 0, totalPlLokal = 0, totalPlImport = 0;
    db.packinglist.headers.forEach(function (h) {
      if (h.Sumber === 'Import') totalPlImport++; else totalPlLokal++;
      if (h.Status_Bongkar !== 'Selesai') {
        pendingPl++;
        if (h.Sumber === 'Import') pendingImport++; else pendingLokal++;
      }
    });
    const lineMap = {};
    db.masters.produksi.forEach(function (p) { lineMap[p.Nama_Line] = 0; });
    const now = new Date();
    const trendMap = {};
    for (let i = 13; i >= 0; i--) {
      const k = new Date(now.getTime() - i * 86400000).toISOString().slice(0, 10);
      trendMap[k] = { tanggal: k, masuk: 0, keluar: 0 };
    }
    db.transaksi.masuk.forEach(function (t) {
      const dk = String(t.Tanggal_Bongkar || '').slice(0, 10);
      if (trendMap[dk]) trendMap[dk].masuk += Number(t.Qty_Aktual || 0);
    });
    let keluarBulanIni = 0;
    db.transaksi.keluar.forEach(function (t) {
      const q = Number(t.Qty_Keluar || 0);
      keluarBulanIni += q;
      const dk = String(t.Tanggal_Keluar || '').slice(0, 10);
      if (trendMap[dk]) trendMap[dk].keluar += q;
      lineMap[t.Tujuan_Produksi] = (lineMap[t.Tujuan_Produksi] || 0) + q;
    });
    const canPrice = user && (user.role === 'Owner' || user.role === 'Manager');
    return {
      kpi: {
        totalStokQty: totalStokQty,
        totalLotAktif: totalLotAktif,
        pendingPl: pendingPl,
        pendingLokal: pendingLokal,
        pendingImport: pendingImport,
        keluarBulanIni: keluarBulanIni,
        nonRegulerQty: byTipe.Scrap + byTipe.Reject + byTipe.Allowance,
        totalNilaiStok: canPrice ? totalNilaiStok : null
      },
      charts: {
        trend: Object.keys(trendMap).map(function (k) { return trendMap[k]; }),
        byTipeLokator: byTipe,
        byLineProduksi: Object.keys(lineMap).map(function (k) { return { line: k, qty: lineMap[k] }; }),
        sumberPl: { Lokal: totalPlLokal, Import: totalPlImport }
      }
    };
  }

  function getDemoUser() {
    try {
      const t = getToken();
      if (!t || t.indexOf('DEMO:') !== 0) return null;
      return JSON.parse(atob(t.slice(5)));
    } catch (e) { return null; }
  }

  function rndId(prefix) {
    return prefix + '-' + new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
  }

  async function demoDispatch(action, data) {
    const db = loadDemoDb();
    const user = getDemoUser();

    if (action === 'auth.login') {
      const u = String(data.username || '').trim().toLowerCase();
      const found = db.users.find(function (x) { return x.Username.toLowerCase() === u; }) || db.users[0];
      if (!u) return { success: false, message: 'Masukkan username: owner, manager, atau admin.' };
      const sessionUser = { userId: found.User_ID, username: found.Username, role: found.Role, nama: found.Nama_Lengkap };
      const tok = 'DEMO:' + btoa(JSON.stringify(sessionUser));
      return { success: true, data: { token: tok, user: sessionUser, settings: db.settings }, message: 'Login Mode Demo Lokal berhasil sebagai ' + found.Role };
    }
    if (action === 'auth.logout') return { success: true, message: 'Logout berhasil.' };
    if (!user && action !== 'verifikasi' && action !== 'de.verifikasi') {
      return { success: false, code: 'AUTH_REQUIRED', message: 'Silakan login terlebih dahulu.' };
    }

    if (action === 'boot') {
      return {
        success: true,
        cached: true,
        ms: 4,
        data: {
          user: user,
          settings: db.settings,
          dashboard: computeDemoDashboard(db, user),
          masters: db.masters,
          stok: db.stok,
          packinglist: db.packinglist,
          transaksi: db.transaksi,
          sto: db.sto,
          wip: db.wip,
          struk: db.struk,
          docEngine: db.docEngine
        }
      };
    }

    if (action === 'master.save') {
      const list = db.masters[data.entity] || [];
      const keys = { lokator: 'Kode_Lokator', supplier: 'Supplier_ID', po: 'No_PO_Internal', material: 'Kode_Barang', produksi: 'Kode_Line' };
      const k = keys[data.entity];
      const item = Object.assign({ Status: 'Aktif' }, data.item);
      if (data.entity === 'supplier' && !item.Supplier_ID) item.Supplier_ID = rndId('SUP');
      const lookupKey = String(data.originalKey || item[k] || '').trim().toUpperCase();
      const idx = list.findIndex(function (x) { return String(x[k]).trim().toUpperCase() === lookupKey; });
      if (idx > -1) list[idx] = Object.assign({}, list[idx], item);
      else list.unshift(item);
      db.masters[data.entity] = list;
      saveDemoDb(db);
      return { success: true, data: item, message: 'Master data tersimpan.' };
    }

    if (action === 'master.delete') {
      if (user.role !== 'Owner') return { success: false, message: 'Hanya Owner yang dapat menghapus Master Data.' };
      const list = db.masters[data.entity] || [];
      const keys = { lokator: 'Kode_Lokator', supplier: 'Supplier_ID', po: 'No_PO_Internal', material: 'Kode_Barang', produksi: 'Kode_Line' };
      const k = keys[data.entity];
      const kv = String(data.keyValue || '').trim().toUpperCase();
      const before = list.length;
      db.masters[data.entity] = list.filter(function (x) { return String(x[k]).trim().toUpperCase() !== kv; });
      if (db.masters[data.entity].length === before) return { success: false, message: 'Data master tidak ditemukan.' };
      saveDemoDb(db);
      return { success: true, data: { key: data.keyValue }, message: 'Data master berhasil dihapus.' };
    }

    if (action === 'packinglist.save') {
      const h = data.header;
      const items = data.items || [];
      let totalQty = 0, totalNilai = 0;
      const dets = items.map(function (it, i) {
        const q = Number(it.Qty_Packinglist || 0), p = Number(it.Harga_Satuan || 0);
        totalQty += q; totalNilai += q * p;
        return Object.assign({}, it, {
          PL_Detail_ID: h.No_Packinglist + '-D' + String(i + 1).padStart(3, '0'),
          No_Packinglist: h.No_Packinglist,
          No_PO_Internal: it.No_PO_Internal || h.No_PO_Internal,
          Subtotal_Harga: q * p,
          Qty_Aktual_Bongkar: 0,
          Selisih: -q,
          Status_Item: 'Menunggu Bongkar'
        });
      });
      const hdr = Object.assign({}, h, {
        Total_Item: dets.length, Total_Qty: totalQty, Total_Nilai: totalNilai,
        Status_Bongkar: 'Menunggu Bongkar', Created_By: user.nama, Created_At: new Date().toISOString()
      });
      db.packinglist.headers.unshift(hdr);
      db.packinglist.details = db.packinglist.details.concat(dets);
      saveDemoDb(db);
      return { success: true, data: { header: hdr, details: dets }, message: 'Packinglist tersimpan!' };
    }

    if (action === 'packinglist.update') {
      if (user.role !== 'Owner') return { success: false, message: 'Hanya Owner yang dapat mengedit Packinglist.' };
      const h = data.header || {};
      const hdr = db.packinglist.headers.find(function (x) { return x.No_Packinglist === h.No_Packinglist; });
      if (!hdr) return { success: false, message: 'Packinglist tidak ditemukan.' };
      let totalQty = 0, totalNilai = 0;
      const items = data.items || [];
      const keptIds = {};
      items.forEach(function (it, idx) {
        const q = Number(it.Qty_Packinglist || 0), p = Number(it.Harga_Satuan || 0);
        totalQty += q; totalNilai += q * p;
        const remarkVal = String(it.Remark || 'Bulk').toLowerCase() === 'allowance' ? 'Allowance' : 'Bulk';
        const ex = it.PL_Detail_ID ? db.packinglist.details.find(function (d) { return d.PL_Detail_ID === it.PL_Detail_ID; }) : null;
        if (ex) {
          keptIds[ex.PL_Detail_ID] = true;
          Object.assign(ex, it, { Subtotal_Harga: q * p, Remark: remarkVal, Selisih: Number(ex.Qty_Aktual_Bongkar || 0) - q });
        } else {
          const nid = h.No_Packinglist + '-D' + String(Date.now()).slice(-4) + idx;
          keptIds[nid] = true;
          db.packinglist.details.push(Object.assign({}, it, {
            PL_Detail_ID: nid, No_Packinglist: h.No_Packinglist, No_PO_Internal: it.No_PO_Internal || h.No_PO_Internal,
            Subtotal_Harga: q * p, Remark: remarkVal, Qty_Aktual_Bongkar: 0, Selisih: -q, Status_Item: 'Menunggu Bongkar'
          }));
        }
      });
      db.packinglist.details = db.packinglist.details.filter(function (d) { return d.No_Packinglist !== h.No_Packinglist || keptIds[d.PL_Detail_ID]; });
      Object.assign(hdr, h, { Total_Item: items.length, Total_Qty: totalQty, Total_Nilai: totalNilai });
      saveDemoDb(db);
      return { success: true, data: hdr, message: 'Packinglist ' + h.No_Packinglist + ' berhasil diperbarui (Owner).' };
    }

    if (action === 'outbound.update') {
      if (user.role !== 'Owner') return { success: false, message: 'Hanya Owner yang dapat mengedit transaksi keluar.' };
      const row = db.transaksi.keluar.find(function (x) { return x.No_Slip_Keluar === data.No_Slip_Keluar && x.ID_Stok === data.ID_Stok; });
      if (!row) return { success: false, message: 'Transaksi keluar tidak ditemukan.' };
      const delta = Number(data.Qty_Keluar) - Number(row.Qty_Keluar || 0);
      const lot = db.stok.find(function (s) { return s.ID_Stok === data.ID_Stok; });
      if (lot && Number(lot.Qty_Saldo) - delta < 0) return { success: false, message: 'Saldo stok tidak cukup untuk perubahan qty keluar.' };
      if (lot) lot.Qty_Saldo = Number(lot.Qty_Saldo) - delta;
      Object.assign(row, {
        Tujuan_Produksi: data.Tujuan_Produksi || row.Tujuan_Produksi,
        Nama_Peminta: data.Nama_Peminta || row.Nama_Peminta,
        Nama_Penyiap: data.Nama_Penyiap || row.Nama_Penyiap,
        Qty_Keluar: Number(data.Qty_Keluar),
        Catatan: data.Catatan !== undefined ? data.Catatan : row.Catatan
      });
      saveDemoDb(db);
      return { success: true, data: row, message: 'Transaksi keluar ' + row.No_Slip_Keluar + ' diperbarui.' };
    }

    if (action === 'retur.update') {
      if (user.role !== 'Owner') return { success: false, message: 'Hanya Owner yang dapat mengedit retur produksi.' };
      const row = db.transaksi.retur.find(function (x) { return x.No_Retur === data.No_Retur; });
      if (!row) return { success: false, message: 'Data retur tidak ditemukan.' };
      const delta = Number(data.Qty_Retur) - Number(row.Qty_Retur || 0);
      const lot = db.stok.find(function (s) { return s.ID_Stok === row.ID_Stok; });
      if (lot && Number(lot.Qty_Saldo) + delta < 0) return { success: false, message: 'Saldo stok tidak mencukupi untuk pengurangan qty retur.' };
      if (lot) lot.Qty_Saldo = Number(lot.Qty_Saldo) + delta;
      Object.assign(row, {
        Asal_Produksi: data.Asal_Produksi || row.Asal_Produksi,
        Nama_Pengembali: data.Nama_Pengembali || row.Nama_Pengembali,
        Nama_Penerima: data.Nama_Penerima || row.Nama_Penerima,
        Qty_Retur: Number(data.Qty_Retur),
        Kondisi_Barang: data.Kondisi_Barang || row.Kondisi_Barang,
        Alasan_Retur: data.Alasan_Retur !== undefined ? data.Alasan_Retur : row.Alasan_Retur
      });
      saveDemoDb(db);
      return { success: true, data: row, message: 'Data retur ' + row.No_Retur + ' diperbarui.' };
    }

    if (action === 'mutasi.update') {
      if (user.role !== 'Owner') return { success: false, message: 'Hanya Owner yang dapat mengedit mutasi lokator.' };
      const row = db.transaksi.mutasi.find(function (x) { return x.No_Mutasi === data.No_Mutasi; });
      if (!row) return { success: false, message: 'Data mutasi tidak ditemukan.' };
      const delta = Number(data.Qty_Mutasi) - Number(row.Qty_Mutasi || 0);
      const lotAsal = db.stok.find(function (s) { return s.ID_Stok === row.ID_Stok_Asal; });
      const lotTujuan = db.stok.find(function (s) { return s.ID_Stok === row.ID_Stok_Tujuan; });
      if (lotAsal && Number(lotAsal.Qty_Saldo) - delta < 0) return { success: false, message: 'Saldo lokator asal tidak cukup.' };
      if (lotTujuan && Number(lotTujuan.Qty_Saldo) + delta < 0) return { success: false, message: 'Saldo lokator tujuan tidak cukup.' };
      if (lotAsal) lotAsal.Qty_Saldo = Number(lotAsal.Qty_Saldo) - delta;
      if (lotTujuan) lotTujuan.Qty_Saldo = Number(lotTujuan.Qty_Saldo) + delta;
      Object.assign(row, {
        Jenis_Mutasi: data.Jenis_Mutasi || row.Jenis_Mutasi,
        Qty_Mutasi: Number(data.Qty_Mutasi),
        Alasan: data.Alasan !== undefined ? data.Alasan : row.Alasan
      });
      saveDemoDb(db);
      return { success: true, data: row, message: 'Mutasi lokator ' + row.No_Mutasi + ' diperbarui.' };
    }

    if (action === 'packinglist.validate') {
      const noPl = data.No_Packinglist;
      const hdr = db.packinglist.headers.find(function (x) { return x.No_Packinglist === noPl; });
      if (!hdr) return { success: false, message: 'Packinglist tidak ditemukan.' };
      const noTerima = rndId('RCV');
      const lots = [];
      (data.lines || []).forEach(function (ln) {
        const d = db.packinglist.details.find(function (x) { return x.PL_Detail_ID === ln.PL_Detail_ID; });
        const qAdd = Number(ln.Qty_Aktual_Input || 0);
        if (!d || qAdd <= 0) return;
        const kAdd = (ln.Kemasan !== undefined && ln.Kemasan !== '' && ln.Kemasan !== null)
          ? Number(ln.Kemasan || 0)
          : Number(d.Kemasan || 0);
        d.Qty_Aktual_Bongkar = Number(d.Qty_Aktual_Bongkar || 0) + qAdd;
        d.Selisih = d.Qty_Aktual_Bongkar - Number(d.Qty_Packinglist || 0);
        d.Status_Item = d.Qty_Aktual_Bongkar >= Number(d.Qty_Packinglist || 0) ? 'Selesai' : 'Parsial';

        const lokObj = db.masters.lokator.find(function (l) { return l.Kode_Lokator === ln.Kode_Lokator_Tujuan; }) || { Tipe_Lokator: 'Reguler' };
        let lot = db.stok.find(function (s) {
          return s.Kode_Lokator === ln.Kode_Lokator_Tujuan && s.No_PO_Internal === d.No_PO_Internal && s.Kode_Barang === d.Kode_Barang && s.Ukuran === d.Ukuran && s.Warna === d.Warna && s.Brand === d.Brand;
        });
        if (lot) {
          lot.Qty_Saldo = Number(lot.Qty_Saldo) + qAdd;
          lot.Kemasan = Number(lot.Kemasan || 0) + kAdd;
          lot.No_Packinglist = noPl;
          lot.Harga_Satuan = Number(d.Harga_Satuan || 0);
          lot.Updated_At = new Date().toISOString();
        } else {
          lot = {
            ID_Stok: rndId('LOT'), Kode_Lokator: ln.Kode_Lokator_Tujuan, Tipe_Lokator: lokObj.Tipe_Lokator,
            No_PO_Internal: d.No_PO_Internal, No_Packinglist: noPl, Brand: d.Brand, Deskripsi: d.Deskripsi,
            Nama_Mandarin: d.Nama_Mandarin || '', Kode_Barang: d.Kode_Barang, Ukuran: d.Ukuran, Warna: d.Warna,
            Kemasan: kAdd, Remark: d.Remark || 'Bulk', Satuan: d.Satuan || 'PCS',
            Qty_Saldo: qAdd, Harga_Satuan: Number(d.Harga_Satuan || 0), Mata_Uang: hdr.Mata_Uang || 'IDR',
            Sumber_Masuk: 'Packinglist', Updated_At: new Date().toISOString()
          };
          db.stok.unshift(lot);
        }
        lots.push(lot);
        db.transaksi.masuk.unshift({
          No_Terima: noTerima, Tanggal_Bongkar: new Date().toISOString(), No_Packinglist: noPl,
          PL_Detail_ID: d.PL_Detail_ID, ID_Stok: lot.ID_Stok, Kode_Lokator_Tujuan: ln.Kode_Lokator_Tujuan,
          Qty_Aktual: qAdd, Harga_Satuan: Number(d.Harga_Satuan || 0), Petugas_Validasi: user.nama, Catatan: ln.Catatan || ''
        });
      });
      const detsPl = db.packinglist.details.filter(function (x) { return x.No_Packinglist === noPl; });
      hdr.Status_Bongkar = data.forceComplete || detsPl.every(function (x) { return x.Qty_Aktual_Bongkar >= x.Qty_Packinglist; }) ? 'Selesai' : 'Parsial';
      saveDemoDb(db);
      return { success: true, data: { No_Terima: noTerima, No_Packinglist: noPl, Status_Bongkar: hdr.Status_Bongkar, lots: lots }, message: 'Validasi bongkar berhasil & diakui sebagai stok gudang!' };
    }

    if (action === 'outbound.create') {
      const noSlip = rndId('OUT');
      const nowIso = new Date().toISOString();
      const outItems = [];
      for (let i = 0; i < (data.items || []).length; i++) {
        const it = data.items[i];
        const lot = db.stok.find(function (s) { return s.ID_Stok === it.ID_Stok; });
        if (!lot) return { success: false, message: 'Lot tidak ditemukan.' };
        if (Number(it.Qty_Keluar) > Number(lot.Qty_Saldo)) return { success: false, message: 'Qty melebihi saldo ' + lot.Kode_Barang };
        lot.Qty_Saldo = Number(lot.Qty_Saldo) - Number(it.Qty_Keluar);
        lot.Updated_At = nowIso;
        const row = {
          No_Slip_Keluar: noSlip, Tanggal_Keluar: nowIso, Tujuan_Produksi: data.Tujuan_Produksi,
          Nama_Peminta: data.Nama_Peminta, Nama_Penyiap: data.Nama_Penyiap, ID_Stok: lot.ID_Stok,
          Kode_Lokator_Asal: lot.Kode_Lokator, No_PO_Internal: lot.No_PO_Internal, Kode_Barang: lot.Kode_Barang,
          Brand: lot.Brand, Deskripsi: lot.Deskripsi, Ukuran: lot.Ukuran, Warna: lot.Warna,
          Qty_Keluar: Number(it.Qty_Keluar), Satuan: lot.Satuan, Catatan: data.Catatan || ''
        };
        db.transaksi.keluar.unshift(row);
        outItems.push(row);
      }
      saveDemoDb(db);
      return { success: true, data: { No_Slip_Keluar: noSlip, Tanggal_Keluar: nowIso, Tujuan_Produksi: data.Tujuan_Produksi, Nama_Peminta: data.Nama_Peminta, Nama_Penyiap: data.Nama_Penyiap, items: outItems }, message: 'Pengeluaran tersimpan (' + noSlip + ')' };
    }

    if (action === 'outbound.update') {
      if (user.role !== 'Owner') return { success: false, message: 'Hanya Owner yang dapat mengedit transaksi keluar.' };
      const idx = db.transaksi.keluar.findIndex(function (r) { return r.No_Slip_Keluar === data.No_Slip_Keluar && r.ID_Stok === data.ID_Stok; });
      if (idx === -1) return { success: false, message: 'Baris transaksi keluar tidak ditemukan.' };
      const row = db.transaksi.keluar[idx];
      const delta = Number(data.Qty_Keluar || 0) - Number(row.Qty_Keluar || 0);
      if (delta !== 0) {
        const lot = db.stok.find(function (s) { return s.ID_Stok === row.ID_Stok; });
        if (lot) {
          if (Number(lot.Qty_Saldo) - delta < 0) return { success: false, message: 'Saldo stok tidak mencukupi untuk penambahan qty keluar.' };
          lot.Qty_Saldo = Number(lot.Qty_Saldo) - delta;
          lot.Updated_At = new Date().toISOString();
        }
      }
      row.Tujuan_Produksi = data.Tujuan_Produksi || row.Tujuan_Produksi;
      row.Nama_Peminta = data.Nama_Peminta || row.Nama_Peminta;
      row.Nama_Penyiap = data.Nama_Penyiap || row.Nama_Penyiap;
      row.Qty_Keluar = Number(data.Qty_Keluar || row.Qty_Keluar);
      row.Catatan = data.Catatan !== undefined ? data.Catatan : row.Catatan;
      saveDemoDb(db);
      return { success: true, data: row, message: 'Transaksi keluar ' + row.No_Slip_Keluar + ' berhasil diperbarui.' };
    }

    if (action === 'outbound.cancel') {
      if (user.role !== 'Owner') return { success: false, message: 'Hanya Owner yang dapat membatalkan transaksi pengeluaran.' };
      const noSlip = String(data.No_Slip_Keluar || '').trim();
      const idStok = String(data.ID_Stok || '').trim();
      const cancelAll = !!data.cancelAllSlip;
      const alasan = String(data.Alasan || '').trim();
      if (!noSlip || (!cancelAll && !idStok) || !alasan) return { success: false, message: 'Data pembatalan & alasan wajib diisi.' };

      const matched = [];
      const kept = [];
      let pickedOne = false;
      db.transaksi.keluar.forEach(function (r) {
        const slipHit = String(r.No_Slip_Keluar || '').trim().toUpperCase() === noSlip.toUpperCase();
        const lotHit = String(r.ID_Stok || '').trim().toUpperCase() === idStok.toUpperCase();
        if (slipHit && (cancelAll || (!pickedOne && lotHit))) {
          matched.push(r);
          pickedOne = true;
        } else {
          kept.push(r);
        }
      });
      if (!matched.length) return { success: false, message: 'Transaksi keluar "' + noSlip + '" tidak ditemukan.' };

      for (let i = 0; i < matched.length; i++) {
        const m = matched[i];
        const hasRet = (db.transaksi.retur || []).some(function (r) {
          return String(r.Alasan_Retur || '').toUpperCase().indexOf('[REF: ' + noSlip.toUpperCase() + ']') > -1
            && String(r.Kode_Barang || '').toUpperCase() === String(m.Kode_Barang || '').toUpperCase()
            && String(r.Warna || '').toUpperCase() === String(m.Warna || '').toUpperCase();
        });
        if (hasRet) return { success: false, message: 'Transaksi ' + noSlip + ' (' + m.Kode_Barang + ') sudah memiliki Retur Produksi terkait. Tidak dapat di-cancel agar saldo tidak ganda.' };
      }

      const nowIso = new Date().toISOString();
      let totalRestored = 0;
      matched.forEach(function (m) {
        const q = Number(m.Qty_Keluar || 0);
        totalRestored += q;
        const lot = db.stok.find(function (s) { return s.ID_Stok === m.ID_Stok; });
        if (lot) {
          lot.Qty_Saldo = Number(lot.Qty_Saldo || 0) + q;
          lot.Updated_At = nowIso;
        } else {
          db.stok.unshift({
            ID_Stok: m.ID_Stok || rndId('LOT'), Kode_Lokator: m.Kode_Lokator_Asal || 'R-A01-01', Tipe_Lokator: 'Reguler',
            No_PO_Internal: m.No_PO_Internal || '-', No_Packinglist: 'CANCEL-' + noSlip, Brand: m.Brand || '-',
            Deskripsi: m.Deskripsi || m.Kode_Barang, Nama_Mandarin: '', Kode_Barang: m.Kode_Barang || '-',
            Ukuran: m.Ukuran || '-', Warna: m.Warna || '-', Kemasan: 0, Remark: 'Bulk', Satuan: m.Satuan || 'PCS',
            Qty_Saldo: q, Harga_Satuan: 0, Mata_Uang: 'IDR', Sumber_Masuk: 'Cancel_Outbound', Updated_At: nowIso
          });
        }
      });

      db.transaksi.keluar = kept;
      db.audit.unshift({
        Log_ID: rndId('LOG'), Timestamp: nowIso, User: user.username + ' (Owner)', Aksi: 'OWNER_CANCEL_OUTBOUND',
        Target_Sheet: 'Transaksi_Keluar', Jumlah_Baris: matched.length,
        Ringkasan: noSlip + ' (' + matched.length + ' item, +' + totalRestored + ') — Alasan: ' + alasan
      });
      saveDemoDb(db);
      return {
        success: true,
        data: { No_Slip_Keluar: noSlip, cancelledCount: matched.length, restoredQty: totalRestored },
        message: 'Transaksi keluar ' + noSlip + ' (' + matched.length + ' item) dibatalkan & saldo stok +' + totalRestored + ' dikembalikan ke lokator asal.'
      };
    }

    if (action === 'retur.create') {
      const noRet = rndId('RET');
      const nowIso = new Date().toISOString();
      const lokObj = db.masters.lokator.find(function (l) { return l.Kode_Lokator === data.Kode_Lokator_Tujuan; }) || { Tipe_Lokator: 'Reguler' };
      const lotId = rndId('LOT');
      db.stok.unshift({
        ID_Stok: lotId, Kode_Lokator: data.Kode_Lokator_Tujuan, Tipe_Lokator: lokObj.Tipe_Lokator,
        No_PO_Internal: data.No_PO_Internal || 'RETUR', No_Packinglist: 'RETUR-PROD', Brand: data.Brand || '-',
        Deskripsi: data.Deskripsi || data.Kode_Barang, Kode_Barang: data.Kode_Barang, Ukuran: data.Ukuran || '-',
        Warna: data.Warna || '-', Satuan: data.Satuan || 'PCS', Qty_Saldo: Number(data.Qty_Retur),
        Harga_Satuan: Number(data.Harga_Satuan || 0), Mata_Uang: 'IDR', Sumber_Masuk: 'Retur_Produksi', Updated_At: nowIso
      });
      const row = Object.assign({ No_Retur: noRet, Tanggal_Retur: nowIso, ID_Stok: lotId }, data);
      db.transaksi.retur.unshift(row);
      saveDemoDb(db);
      return { success: true, data: row, message: 'Retur produksi tersimpan (' + noRet + ')' };
    }

    if (action === 'mutasi.create') {
      const asal = db.stok.find(function (s) { return s.ID_Stok === data.ID_Stok_Asal; });
      if (!asal) return { success: false, message: 'Lot asal tidak ditemukan.' };
      const q = Number(data.Qty_Mutasi || 0);
      if (q <= 0 || q > Number(asal.Qty_Saldo)) return { success: false, message: 'Qty mutasi melebihi saldo.' };
      asal.Qty_Saldo = Number(asal.Qty_Saldo) - q;
      const lokObj = db.masters.lokator.find(function (l) { return l.Kode_Lokator === data.Lokator_Tujuan; }) || { Tipe_Lokator: 'Reguler' };
      const targetLot = Object.assign({}, asal, {
        ID_Stok: rndId('LOT'), Kode_Lokator: data.Lokator_Tujuan, Tipe_Lokator: lokObj.Tipe_Lokator,
        Qty_Saldo: q, Sumber_Masuk: 'Mutasi_' + data.Jenis_Mutasi, Updated_At: new Date().toISOString()
      });
      db.stok.unshift(targetLot);
      const mov = {
        No_Mutasi: rndId('MOV'), Tanggal_Mutasi: new Date().toISOString(), Jenis_Mutasi: data.Jenis_Mutasi,
        ID_Stok_Asal: asal.ID_Stok, Lokator_Asal: asal.Kode_Lokator, ID_Stok_Tujuan: targetLot.ID_Stok,
        Lokator_Tujuan: data.Lokator_Tujuan, No_PO_Internal: asal.No_PO_Internal, Kode_Barang: asal.Kode_Barang,
        Brand: asal.Brand, Ukuran: asal.Ukuran, Warna: asal.Warna, Qty_Mutasi: q, Alasan: data.Alasan || '', Petugas: user.nama
      };
      db.transaksi.mutasi.unshift(mov);
      saveDemoDb(db);
      return { success: true, data: mov, message: 'Pindah lokator berhasil (' + mov.No_Mutasi + ')' };
    }

    if (action === 'sto.create') {
      const noSto = rndId('STO');
      const lots = db.stok.filter(function (s) {
        if (Number(s.Qty_Saldo) <= 0) return false;
        if (data.Tipe_Lokator && data.Tipe_Lokator !== 'Semua' && s.Tipe_Lokator !== data.Tipe_Lokator) return false;
        return true;
      });
      const dets = lots.map(function (s, idx) {
        return {
          STO_Detail_ID: noSto + '-I' + String(idx + 1).padStart(4, '0'), No_STO: noSto, ID_Stok: s.ID_Stok,
          Kode_Lokator: s.Kode_Lokator, No_PO_Internal: s.No_PO_Internal, Kode_Barang: s.Kode_Barang,
          Brand: s.Brand, Deskripsi: s.Deskripsi, Ukuran: s.Ukuran, Warna: s.Warna,
          Qty_Sistem: Number(s.Qty_Saldo), Qty_Fisik: Number(s.Qty_Saldo), Selisih: 0, Keterangan: ''
        };
      });
      const hdr = {
        No_STO: noSto, Tanggal_STO: new Date().toISOString(), Cakupan_Zona_Lokator: data.Cakupan_Zona_Lokator || 'Seluruh Gudang',
        Petugas_Hitung: user.nama, Total_Item_Diperiksa: dets.length, Total_Item_Selisih: 0, Status_Approval: 'Draft', Approved_By: '', Approved_At: '', Catatan: data.Catatan || ''
      };
      db.sto.headers.unshift(hdr);
      db.sto.details = db.sto.details.concat(dets);
      saveDemoDb(db);
      return { success: true, data: { header: hdr, details: dets }, message: 'Sesi STO dibuat (' + noSto + ')' };
    }

    if (action === 'sto.saveCount') {
      const hdr = db.sto.headers.find(function (h) { return h.No_STO === data.No_STO; });
      if (!hdr) return { success: false, message: 'STO tidak ditemukan.' };
      let selCount = 0;
      (data.counts || []).forEach(function (c) {
        const d = db.sto.details.find(function (x) { return x.STO_Detail_ID === c.STO_Detail_ID; });
        if (d) {
          d.Qty_Fisik = Number(c.Qty_Fisik);
          d.Selisih = d.Qty_Fisik - Number(d.Qty_Sistem);
          d.Keterangan = c.Keterangan || '';
        }
      });
      db.sto.details.filter(function (x) { return x.No_STO === data.No_STO; }).forEach(function (d) { if (d.Selisih !== 0) selCount++; });
      hdr.Total_Item_Selisih = selCount;
      hdr.Status_Approval = data.submitApproval ? 'Menunggu Approval' : 'Draft';
      saveDemoDb(db);
      return { success: true, data: hdr, message: data.submitApproval ? 'STO diajukan untuk approval Manager/Owner.' : 'Hitung fisik disimpan.' };
    }

    if (action === 'sto.decide') {
      if (user.role !== 'Manager' && user.role !== 'Owner') return { success: false, message: 'Hanya Manager atau Owner yang dapat menyetujui STO.' };
      const hdr = db.sto.headers.find(function (h) { return h.No_STO === data.No_STO; });
      if (!hdr) return { success: false, message: 'STO tidak ditemukan.' };
      hdr.Approved_By = user.nama;
      hdr.Approved_At = new Date().toISOString();
      hdr.Catatan = data.Catatan || hdr.Catatan;
      if (data.decision === 'APPROVE') {
        hdr.Status_Approval = 'Disetujui';
        db.sto.details.filter(function (x) { return x.No_STO === data.No_STO && x.Selisih !== 0; }).forEach(function (d) {
          const lot = db.stok.find(function (s) { return s.ID_Stok === d.ID_Stok; });
          if (lot) lot.Qty_Saldo = Number(d.Qty_Fisik);
        });
      } else {
        hdr.Status_Approval = 'Ditolak';
      }
      saveDemoDb(db);
      return { success: true, data: hdr, message: data.decision === 'APPROVE' ? 'STO disetujui & stok otomatis disesuaikan!' : 'STO ditolak untuk dihitung ulang.' };
    }

    if (action === 'import.batch') {
      let ins = 0;
      if (data.target === 'saldo_awal') {
        (data.rows || []).forEach(function (r) {
          if (!r.Kode_Lokator || !r.Kode_Barang) return;
          db.stok.unshift({
            ID_Stok: rndId('LOT-IMP'), Kode_Lokator: r.Kode_Lokator, Tipe_Lokator: /SCRAP/i.test(r.Kode_Lokator) ? 'Scrap' : /REJECT/i.test(r.Kode_Lokator) ? 'Reject' : /ALLOW/i.test(r.Kode_Lokator) ? 'Allowance' : 'Reguler',
            No_PO_Internal: r.No_PO_Internal || 'SALDO-AWAL', No_Packinglist: r.No_Packinglist || 'SALDO-AWAL',
            Brand: r.Brand || '-', Deskripsi: r.Deskripsi || r.Kode_Barang, Kode_Barang: r.Kode_Barang,
            Ukuran: r.Ukuran || '-', Warna: r.Warna || '-', Kemasan: Number(r.Jumlah_Kemasan !== undefined && r.Jumlah_Kemasan !== '' ? r.Jumlah_Kemasan : (r.Kemasan || 0)), Satuan: r.Satuan || 'PCS',
            Qty_Saldo: Number(r.Qty_Saldo || 0), Harga_Satuan: Number(r.Harga_Satuan || 0),
            Mata_Uang: r.Mata_Uang || 'IDR', Sumber_Masuk: 'Import_Saldo_Awal', Updated_At: new Date().toISOString()
          });
          ins++;
        });
      } else if (db.masters[data.target]) {
        (data.rows || []).forEach(function (r) {
          db.masters[data.target].unshift(Object.assign({ Status: 'Aktif' }, r));
          ins++;
        });
      }
      saveDemoDb(db);
      return { success: true, data: { inserted: ins, updated: 0, skipped: 0 }, message: ins + ' baris berhasil diimpor.' };
    }

    if (action === 'de.terbitkan') {
      const tpl = db.docEngine.templates.find(function (t) { return t.id === data.templateId; }) || { kode: 'DOC', versi: 1 };
      const nomor = String(db.docEngine.dokumenTerbaru.length + 1).padStart(4, '0') + '/' + tpl.kode + '-WMS/XII/' + new Date().getFullYear();
      const kodeVerif = Math.random().toString(36).slice(2, 12).toUpperCase() + Math.random().toString(36).slice(2, 12).toUpperCase();
      const sig = 'HMACDEMO' + kodeVerif.slice(0, 8);
      const doc = {
        id: rndId('DOC'), templateId: data.templateId, versi: tpl.versi, nomor: nomor,
        status: data.butuhTtd ? 'MENUNGGU_TTD' : 'TERBIT', dataIsian: JSON.stringify(data.dataIsian || {}),
        kodeVerifikasi: kodeVerif, hashPdf: 'SHA256-' + kodeVerif.toLowerCase(), dibuat: new Date().toISOString(),
        terbit: data.butuhTtd ? '' : new Date().toISOString(), oleh: user.nama
      };
      db.docEngine.dokumenTerbaru.unshift(doc);
      saveDemoDb(db);
      return { success: true, data: { dokumen: doc, nomor: nomor, kodeVerifikasi: kodeVerif, signature: sig, urlVerifikasi: location.origin + location.pathname + '?verif=' + kodeVerif + '&sig=' + sig, hashPdf: doc.hashPdf }, message: 'Dokumen ' + nomor + ' diterbitkan!' };
    }

    if (action === 'struk.simpan') {
      const t = db.struk.templates.find(function (x) { return x.id === data.id; });
      if (t) { t.isi = data.isi; t.lebar = data.lebar || t.lebar; t.diperbarui = new Date().toISOString(); }
      saveDemoDb(db);
      return { success: true, data: t, message: 'Template label barcode disimpan.' };
    }

    if (action === 'printer.simpan') {
      db.struk.printer = Object.assign({}, db.struk.printer, data);
      saveDemoDb(db);
      return { success: true, data: db.struk.printer, message: 'Pengaturan printer disimpan.' };
    }

    if (action === 'users.list') return { success: true, data: db.users };
    if (action === 'users.save') {
      const nu = Object.assign({ User_ID: rndId('USR'), Status: 'Aktif', Last_Login: '' }, data);
      db.users.unshift(nu);
      saveDemoDb(db);
      return { success: true, data: nu, message: 'User berhasil disimpan.' };
    }
    if (action === 'audit.list') return { success: true, data: db.audit };
    if (action === 'rahasia.status') return { success: true, data: { COMPANY_NAME: { ada: true, nilai: db.settings.COMPANY_NAME, sensitif: false }, COMPANY_ADDRESS: { ada: true, nilai: db.settings.COMPANY_ADDRESS, sensitif: false }, FONNTE_TOKEN: { ada: false, nilai: '', sensitif: true } } };
    if (action === 'rahasia.simpan') {
      if (data.COMPANY_NAME) db.settings.COMPANY_NAME = data.COMPANY_NAME;
      if (data.COMPANY_ADDRESS) db.settings.COMPANY_ADDRESS = data.COMPANY_ADDRESS;
      saveDemoDb(db);
      return { success: true, message: 'Pengaturan disimpan.' };
    }
    if (action === 'migrasi.pindai' || action === 'migrasi.eksekusi') {
      return {
        success: true,
        data: {
          dryRun: action === 'migrasi.pindai',
          sourceName: 'Demo_Old_WMS_Spreadsheet',
          summary: [
            { sheet: 'Master_Lokator', sourceCount: 12, inserted: 5, updated: 2, skipped: 5 },
            { sheet: 'Stok_Gudang', sourceCount: 145, inserted: 140, updated: 5, skipped: 0 }
          ],
          totals: { inserted: 145, updated: 7 }
        },
        message: 'Simulasi migrasi selesai (hubungkan GAS_URL untuk membaca Spreadsheet lama nyata).'
      };
    }

    // ---- DEMO HANDLERS MODUL WIP SEWING ----
    if (/^wip\./.test(action)) {
      db.wip = db.wip || seedWipDemoData();
      const wKey = function (lok, kond, po, br, kd, dk, sz, wrn, km, rm) {
        return [lok, kond || 'Baik', po, br, kd, dk, sz, wrn, (String(km || 'BE').toUpperCase() === 'PK' ? 'PK' : 'BE'), (String(rm || 'Bulk').toLowerCase() === 'allowance' ? 'Allowance' : 'Bulk')]
          .map(function (x) { return String(x || '').trim().toUpperCase(); }).join('|');
      };

      if (action === 'wip.list') return { success: true, data: db.wip };

      if (action === 'wip.plSolo.save') {
        const h = data.header || {};
        const items = data.items || [];
        const noPl = String(h.No_Packinglist || '').trim();
        if (!noPl) return { success: false, message: 'Nomor Packinglist Solo wajib diisi.' };
        if (!items.length) return { success: false, message: 'Minimal 1 item komponen.' };
        if (db.wip.plHeaders.some(function (x) { return String(x.No_Packinglist).toUpperCase() === noPl.toUpperCase(); })) {
          return { success: false, message: 'Nomor Packinglist Solo "' + noPl + '" sudah terdaftar.' };
        }
        let totalQty = 0, totalNilai = 0;
        const dets = [];
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          const q = Number(it.Qty_Packinglist || 0), p = Number(it.Harga_Satuan || 0);
          if (q <= 0) return { success: false, message: 'Baris #' + (i + 1) + ': QTY (PCE) harus > 0.' };
          if (p <= 0) return { success: false, message: 'Baris #' + (i + 1) + ': Harga Satuan wajib > 0 khusus Packinglist Solo.' };
          totalQty += q; totalNilai += q * p;
          dets.push({
            PL_Detail_ID: noPl + '-WD' + String(i + 1).padStart(3, '0'),
            No_Packinglist: noPl,
            Kode_Barang: String(it.Kode_Barang || '').trim(),
            Deskripsi: String(it.Deskripsi || '').trim(),
            No_PO_Internal: String(it.No_PO_Internal || h.No_PO_Internal || '').trim(),
            Brand: String(it.Brand || '').trim(),
            Size: String(it.Size || '').trim(),
            Qty_Packinglist: q,
            Satuan: 'PCE',
            Kemasan: String(it.Kemasan || 'BE').toUpperCase() === 'PK' ? 'PK' : 'BE',
            Jumlah_Kemasan: Number(it.Jumlah_Kemasan || 0),
            Warna: String(it.Warna || '').trim(),
            Nama_Mandarin: String(it.Nama_Mandarin || '').trim(),
            Remark: String(it.Remark || 'Bulk').toLowerCase() === 'allowance' ? 'Allowance' : 'Bulk',
            Harga_Satuan: p,
            Subtotal_Harga: q * p,
            Qty_Aktual_Bongkar: 0,
            Selisih: -q,
            Status_Item: 'Menunggu Bongkar'
          });
        }
        const hdr = {
          No_Packinglist: noPl,
          Tgl_Packinglist: h.Tgl_Packinglist || new Date().toISOString().slice(0, 10),
          Tgl_Estimasi: h.Tgl_Estimasi || '',
          Asal_Pabrik: 'Pabrik Solo',
          No_PO_Internal: String(h.No_PO_Internal || '').trim(),
          Mata_Uang: String(h.Mata_Uang || 'IDR').toUpperCase(),
          Kurs_IDR: Number(h.Kurs_IDR || 1),
          Total_Item: dets.length,
          Total_Qty: totalQty,
          Total_Nilai: totalNilai,
          Status_Bongkar: 'Menunggu Bongkar',
          Catatan: String(h.Catatan || '').trim(),
          Created_By: user.nama,
          Created_At: new Date().toISOString()
        };
        db.wip.plHeaders.unshift(hdr);
        db.wip.plDetails = db.wip.plDetails.concat(dets);
        saveDemoDb(db);
        return { success: true, data: { header: hdr, details: dets }, message: 'Packinglist Solo ' + noPl + ' tersimpan!' };
      }

      if (action === 'wip.plSolo.update') {
        if (user.role !== 'Owner') return { success: false, message: 'Hanya Owner yang dapat mengedit Packinglist Solo.' };
        const h = data.header || {};
        const hdr = db.wip.plHeaders.find(function (x) { return x.No_Packinglist === h.No_Packinglist; });
        if (!hdr) return { success: false, message: 'Packinglist Solo tidak ditemukan.' };
        const items = data.items || [];
        let totalQty = 0, totalNilai = 0;
        const kept = {};
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          const q = Number(it.Qty_Packinglist || 0), p = Number(it.Harga_Satuan || 0);
          if (q <= 0 || p <= 0) return { success: false, message: 'QTY dan Harga Satuan wajib > 0.' };
          totalQty += q; totalNilai += q * p;
          const ex = it.PL_Detail_ID ? db.wip.plDetails.find(function (d) { return d.PL_Detail_ID === it.PL_Detail_ID; }) : null;
          if (ex) {
            kept[ex.PL_Detail_ID] = true;
            Object.assign(ex, it, { Satuan: 'PCE', Subtotal_Harga: q * p, Selisih: Number(ex.Qty_Aktual_Bongkar || 0) - q });
          } else {
            const nid = h.No_Packinglist + '-WD' + String(Date.now()).slice(-4) + i;
            kept[nid] = true;
            db.wip.plDetails.push(Object.assign({}, it, {
              PL_Detail_ID: nid, No_Packinglist: h.No_Packinglist, Satuan: 'PCE', Subtotal_Harga: q * p,
              Qty_Aktual_Bongkar: 0, Selisih: -q, Status_Item: 'Menunggu Bongkar'
            }));
          }
        }
        db.wip.plDetails = db.wip.plDetails.filter(function (d) { return d.No_Packinglist !== h.No_Packinglist || kept[d.PL_Detail_ID]; });
        Object.assign(hdr, h, { Total_Item: items.length, Total_Qty: totalQty, Total_Nilai: totalNilai });
        saveDemoDb(db);
        return { success: true, data: hdr, message: 'Packinglist Solo ' + h.No_Packinglist + ' diperbarui.' };
      }

      if (action === 'wip.plSolo.validate') {
        const noPl = data.No_Packinglist;
        const hdr = db.wip.plHeaders.find(function (x) { return x.No_Packinglist === noPl; });
        if (!hdr) return { success: false, message: 'Packinglist Solo tidak ditemukan.' };
        const noTerima = rndId('WIP-SOLO');
        const nowIso = new Date().toISOString();
        const pengirim = data.Nama_Pengirim || 'Pabrik Solo';
        const penerima = data.Nama_Penerima || user.nama;
        const lots = [];
        (data.lines || []).forEach(function (ln) {
          const d = db.wip.plDetails.find(function (x) { return x.PL_Detail_ID === ln.PL_Detail_ID; });
          const qAdd = Number(ln.Qty_Aktual_Input || 0);
          if (!d || qAdd <= 0) return;
          const lok = ln.Kode_Lokator_Tujuan || 'WIP-SEW';
          d.Qty_Aktual_Bongkar = Number(d.Qty_Aktual_Bongkar || 0) + qAdd;
          d.Selisih = d.Qty_Aktual_Bongkar - Number(d.Qty_Packinglist || 0);
          d.Status_Item = d.Qty_Aktual_Bongkar >= Number(d.Qty_Packinglist || 0) ? 'Selesai' : 'Parsial';

          const ck = wKey(lok, 'Baik', d.No_PO_Internal, d.Brand, d.Kode_Barang, d.Deskripsi, d.Size, d.Warna, d.Kemasan, d.Remark);
          let lot = db.wip.stok.find(function (s) {
            return wKey(s.Kode_Lokator, s.Kondisi, s.No_PO_Internal, s.Brand, s.Kode_Barang, s.Deskripsi, s.Size, s.Warna, s.Kemasan, s.Remark) === ck;
          });
          const kAdd = (ln.Jumlah_Kemasan !== undefined && ln.Jumlah_Kemasan !== '') ? Number(ln.Jumlah_Kemasan || 0) : Number(d.Jumlah_Kemasan || 0);
          if (lot) {
            lot.Qty_Saldo = Number(lot.Qty_Saldo || 0) + qAdd;
            lot.Jumlah_Kemasan = Number(lot.Jumlah_Kemasan || 0) + kAdd;
            lot.No_Packinglist = noPl;
            if (Number(d.Harga_Satuan || 0) > 0) lot.Harga_Satuan = Number(d.Harga_Satuan);
            lot.Sumber_Terakhir = 'Pabrik Solo';
            lot.Updated_At = nowIso;
          } else {
            lot = {
              ID_WIP_Stok: rndId('WIP-LOT'), Kode_Lokator: lok, Kondisi: 'Baik', Kode_Barang: d.Kode_Barang,
              Deskripsi: d.Deskripsi, No_PO_Internal: d.No_PO_Internal, Brand: d.Brand, Size: d.Size || '', Qty_Saldo: qAdd,
              Satuan: 'PCE', Kemasan: d.Kemasan || 'BE', Jumlah_Kemasan: kAdd, Warna: d.Warna, Nama_Mandarin: d.Nama_Mandarin || '',
              Remark: d.Remark || 'Bulk', Harga_Satuan: Number(d.Harga_Satuan || 0), Mata_Uang: hdr.Mata_Uang || 'IDR',
              No_Packinglist: noPl, Sumber_Terakhir: 'Pabrik Solo', Updated_At: nowIso
            };
            db.wip.stok.unshift(lot);
          }
          lots.push(lot);
          db.wip.masuk.unshift({
            No_Terima: noTerima, Tanggal_Masuk: nowIso, Sumber_Masuk: 'Pabrik Solo', No_Packinglist: noPl,
            PL_Detail_ID: d.PL_Detail_ID, Nama_Pengirim: pengirim, Nama_Penerima: penerima, ID_WIP_Stok: lot.ID_WIP_Stok,
            Kode_Lokator_Tujuan: lok, Kode_Barang: d.Kode_Barang, Deskripsi: d.Deskripsi, No_PO_Internal: d.No_PO_Internal,
            Brand: d.Brand, Size: d.Size || '', Qty_Masuk: qAdd, Satuan: 'PCE', Kemasan: d.Kemasan || 'BE', Jumlah_Kemasan: kAdd, Warna: d.Warna,
            Nama_Mandarin: d.Nama_Mandarin || '', Remark: d.Remark || 'Bulk', Harga_Satuan: Number(d.Harga_Satuan || 0), Catatan: ln.Catatan || ''
          });
        });
        const detsPl = db.wip.plDetails.filter(function (x) { return x.No_Packinglist === noPl; });
        hdr.Status_Bongkar = data.forceComplete || detsPl.every(function (x) { return Number(x.Qty_Aktual_Bongkar) >= Number(x.Qty_Packinglist); }) ? 'Selesai' : 'Parsial';
        saveDemoDb(db);
        return { success: true, data: { No_Terima: noTerima, No_Packinglist: noPl, Status_Bongkar: hdr.Status_Bongkar, lots: lots }, message: 'Packinglist Solo divalidasi & stok telah bersatu di Gudang WIP Sewing!' };
      }

      const demoIso = function (d) {
        const now = new Date().toISOString();
        const s = String(d || '').trim();
        return /^\d{4}-\d{2}-\d{2}$/.test(s) ? (s + 'T' + now.slice(11)) : now;
      };

      if (action === 'wip.masuk.create') {
        const sumber = String(data.Sumber_Masuk || '').trim();
        const pengirim = String(data.Nama_Pengirim || '').trim();
        const penerima = String(data.Nama_Penerima || user.nama || '').trim();
        const lok = String(data.Kode_Lokator_Tujuan || 'WIP-SEW').trim();
        const items = data.items || [];
        if (!pengirim || !penerima || !items.length) return { success: false, message: 'Pengirim, penerima, dan minimal 1 item wajib diisi.' };
        const noTerima = rndId('WIP-IN');
        const nowIso = demoIso(data.Tanggal_Masuk);
        const created = [];
        const lots = [];
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          const q = Number(it.Qty_Masuk || 0);
          if (!it.Kode_Barang || !it.Deskripsi || q <= 0) return { success: false, message: 'Baris #' + (i + 1) + ': Kode, Deskripsi & Qty (>0) wajib diisi.' };
          const itemLok = it.Kode_Lokator_Tujuan || lok;
          const ck = wKey(itemLok, 'Baik', it.No_PO_Internal, it.Brand, it.Kode_Barang, it.Deskripsi, it.Size, it.Warna, it.Kemasan, it.Remark);
          let lot = db.wip.stok.find(function (s) {
            return wKey(s.Kode_Lokator, s.Kondisi, s.No_PO_Internal, s.Brand, s.Kode_Barang, s.Deskripsi, s.Size, s.Warna, s.Kemasan, s.Remark) === ck;
          });
          const kAdd = Number(it.Jumlah_Kemasan || 0);
          if (lot) {
            lot.Qty_Saldo = Number(lot.Qty_Saldo || 0) + q;
            lot.Jumlah_Kemasan = Number(lot.Jumlah_Kemasan || 0) + kAdd;
            lot.Sumber_Terakhir = sumber;
            lot.Updated_At = nowIso;
          } else {
            lot = {
              ID_WIP_Stok: rndId('WIP-LOT'), Kode_Lokator: itemLok, Kondisi: 'Baik', Kode_Barang: it.Kode_Barang,
              Deskripsi: it.Deskripsi, No_PO_Internal: it.No_PO_Internal || '', Brand: it.Brand || '', Size: it.Size || '', Qty_Saldo: q,
              Satuan: 'PCE', Kemasan: it.Kemasan === 'PK' ? 'PK' : 'BE', Jumlah_Kemasan: kAdd, Warna: it.Warna || '', Nama_Mandarin: it.Nama_Mandarin || '',
              Remark: String(it.Remark || 'Bulk').toLowerCase() === 'allowance' ? 'Allowance' : 'Bulk',
              Harga_Satuan: 0, Mata_Uang: 'IDR', No_Packinglist: noTerima, Sumber_Terakhir: sumber, Updated_At: nowIso
            };
            db.wip.stok.unshift(lot);
          }
          const row = {
            No_Terima: noTerima, Tanggal_Masuk: nowIso, Sumber_Masuk: sumber, No_Packinglist: '-', PL_Detail_ID: '',
            Nama_Pengirim: pengirim, Nama_Penerima: penerima, ID_WIP_Stok: lot.ID_WIP_Stok, Kode_Lokator_Tujuan: itemLok,
            Kode_Barang: it.Kode_Barang, Deskripsi: it.Deskripsi, No_PO_Internal: it.No_PO_Internal || '', Brand: it.Brand || '', Size: it.Size || '',
            Qty_Masuk: q, Satuan: 'PCE', Kemasan: lot.Kemasan, Jumlah_Kemasan: kAdd, Warna: it.Warna || '', Nama_Mandarin: it.Nama_Mandarin || '',
            Remark: lot.Remark, Harga_Satuan: 0, Catatan: it.Catatan || data.Catatan || ''
          };
          db.wip.masuk.unshift(row);
          created.push(row);
          lots.push(Object.assign({}, lot));
        }
        saveDemoDb(db);
        return { success: true, data: { No_Terima: noTerima, Tanggal_Masuk: nowIso, Sumber_Masuk: sumber, Nama_Pengirim: pengirim, Nama_Penerima: penerima, Kode_Lokator_Tujuan: lok, lots: lots, items: created }, message: 'Tanda Terima ' + noTerima + ' berhasil disimpan!' };
      }

      if (action === 'wip.keluar.create') {
        const noSlip = rndId('WIP-OUT');
        const nowIso = demoIso(data.Tanggal_Keluar);
        const outItems = [];
        const updatedLots = [];
        for (let i = 0; i < (data.items || []).length; i++) {
          const it = data.items[i];
          const lot = db.wip.stok.find(function (s) { return s.ID_WIP_Stok === it.ID_WIP_Stok; });
          if (!lot) return { success: false, message: 'Lot WIP tidak ditemukan.' };
          const q = Number(it.Qty_Keluar || 0);
          if (q <= 0 || q > Number(lot.Qty_Saldo)) return { success: false, message: 'Qty keluar melebihi saldo ' + lot.Kode_Barang };
          const kOut = Number(it.Jumlah_Kemasan || 0);
          lot.Qty_Saldo = Number(lot.Qty_Saldo) - q;
          lot.Jumlah_Kemasan = Math.max(0, Number(lot.Jumlah_Kemasan || 0) - kOut);
          lot.Updated_At = new Date().toISOString();
          updatedLots.push({ ID_WIP_Stok: lot.ID_WIP_Stok, Qty_Saldo: lot.Qty_Saldo, Jumlah_Kemasan: lot.Jumlah_Kemasan, Updated_At: lot.Updated_At });
          const row = {
            No_Slip_Keluar: noSlip, Tanggal_Keluar: nowIso, Tujuan_Perakitan: data.Tujuan_Perakitan,
            Nama_Peminta: data.Nama_Peminta, Nama_Penyiap: data.Nama_Penyiap, ID_WIP_Stok: lot.ID_WIP_Stok,
            Kode_Lokator_Asal: lot.Kode_Lokator, Kode_Barang: lot.Kode_Barang, Deskripsi: lot.Deskripsi,
            No_PO_Internal: lot.No_PO_Internal, Brand: lot.Brand, Size: lot.Size || '', Qty_Keluar: q, Satuan: 'PCE',
            Kemasan: lot.Kemasan || 'BE', Jumlah_Kemasan: kOut, Warna: lot.Warna, Nama_Mandarin: lot.Nama_Mandarin || '',
            Remark: lot.Remark || 'Bulk', Catatan: it.Catatan || data.Catatan || ''
          };
          db.wip.keluar.unshift(row);
          outItems.push(row);
        }
        saveDemoDb(db);
        return { success: true, data: { No_Slip_Keluar: noSlip, Tanggal_Keluar: nowIso, Tujuan_Perakitan: data.Tujuan_Perakitan, Nama_Peminta: data.Nama_Peminta, Nama_Penyiap: data.Nama_Penyiap, updatedLots: updatedLots, items: outItems }, message: 'Pengeluaran WIP ke ' + data.Tujuan_Perakitan + ' tersimpan (' + noSlip + ')' };
      }

      if (action === 'wip.keluar.cancel') {
        if (user.role !== 'Owner') return { success: false, message: 'Hanya Owner yang dapat membatalkan transaksi keluar WIP.' };
        const idx = db.wip.keluar.findIndex(function (r) { return r.No_Slip_Keluar === data.No_Slip_Keluar && r.ID_WIP_Stok === data.ID_WIP_Stok; });
        if (idx === -1) return { success: false, message: 'Transaksi keluar WIP tidak ditemukan.' };
        const row = db.wip.keluar[idx];
        const lot = db.wip.stok.find(function (s) { return s.ID_WIP_Stok === row.ID_WIP_Stok; });
        if (lot) {
          lot.Qty_Saldo = Number(lot.Qty_Saldo || 0) + Number(row.Qty_Keluar || 0);
          lot.Jumlah_Kemasan = Number(lot.Jumlah_Kemasan || 0) + Number(row.Jumlah_Kemasan || 0);
        }
        db.wip.keluar.splice(idx, 1);
        saveDemoDb(db);
        return { success: true, data: { No_Slip_Keluar: data.No_Slip_Keluar, restoredQty: row.Qty_Keluar }, message: 'Transaksi keluar WIP dibatalkan & saldo dikembalikan.' };
      }

      if (action === 'wip.keluar.update') {
        if (user.role !== 'Owner') return { success: false, message: 'Hanya Owner yang dapat mengedit pengeluaran WIP.' };
        const row = db.wip.keluar.find(function (r) { return r.No_Slip_Keluar === data.No_Slip_Keluar && r.ID_WIP_Stok === data.ID_WIP_Stok; });
        if (!row) return { success: false, message: 'Transaksi keluar WIP tidak ditemukan.' };
        const dQty = Number(data.Qty_Keluar) - Number(row.Qty_Keluar || 0);
        const dKem = Number(data.Jumlah_Kemasan || 0) - Number(row.Jumlah_Kemasan || 0);
        const lot = db.wip.stok.find(function (s) { return s.ID_WIP_Stok === data.ID_WIP_Stok; });
        if (lot && Number(lot.Qty_Saldo || 0) - dQty < 0) return { success: false, message: 'Saldo stok WIP tidak cukup.' };
        if (lot) {
          lot.Qty_Saldo = Number(lot.Qty_Saldo || 0) - dQty;
          lot.Jumlah_Kemasan = Math.max(0, Number(lot.Jumlah_Kemasan || 0) - dKem);
        }
        const patch = {
          Tanggal_Keluar: demoIso(data.Tanggal_Keluar),
          Tujuan_Perakitan: data.Tujuan_Perakitan || row.Tujuan_Perakitan,
          Nama_Peminta: data.Nama_Peminta || row.Nama_Peminta,
          Nama_Penyiap: data.Nama_Penyiap || row.Nama_Penyiap,
          Qty_Keluar: Number(data.Qty_Keluar),
          Jumlah_Kemasan: Number(data.Jumlah_Kemasan || 0),
          Catatan: data.Catatan !== undefined ? data.Catatan : row.Catatan
        };
        db.wip.keluar.forEach(function (k) {
          if (k.No_Slip_Keluar !== data.No_Slip_Keluar) return;
          if (k.ID_WIP_Stok === data.ID_WIP_Stok) Object.assign(k, patch);
          else if (data.applyToAllSlip) {
            k.Tanggal_Keluar = patch.Tanggal_Keluar;
            k.Tujuan_Perakitan = patch.Tujuan_Perakitan;
            k.Nama_Peminta = patch.Nama_Peminta;
            k.Nama_Penyiap = patch.Nama_Penyiap;
          }
        });
        saveDemoDb(db);
        return { success: true, data: { No_Slip_Keluar: data.No_Slip_Keluar, ID_WIP_Stok: data.ID_WIP_Stok, patch: patch, updatedLot: lot || null }, message: 'Transaksi keluar WIP diperbarui.' };
      }

      if (action === 'wip.masuk.update') {
        if (user.role !== 'Owner') return { success: false, message: 'Hanya Owner yang dapat mengedit pemasukan WIP.' };
        const row = db.wip.masuk.find(function (r) { return r.No_Terima === data.No_Terima && r.ID_WIP_Stok === data.ID_WIP_Stok; });
        if (!row) return { success: false, message: 'Transaksi masuk WIP tidak ditemukan.' };
        const dQty = Number(data.Qty_Masuk) - Number(row.Qty_Masuk || 0);
        const dKem = Number(data.Jumlah_Kemasan || 0) - Number(row.Jumlah_Kemasan || 0);
        const lot = db.wip.stok.find(function (s) { return s.ID_WIP_Stok === data.ID_WIP_Stok; });
        if (lot && Number(lot.Qty_Saldo || 0) + dQty < 0) return { success: false, message: 'Saldo stok WIP tidak cukup.' };
        if (lot) {
          lot.Qty_Saldo = Number(lot.Qty_Saldo || 0) + dQty;
          lot.Jumlah_Kemasan = Math.max(0, Number(lot.Jumlah_Kemasan || 0) + dKem);
        }
        const patch = {
          Tanggal_Masuk: demoIso(data.Tanggal_Masuk),
          Sumber_Masuk: data.Sumber_Masuk || row.Sumber_Masuk,
          Nama_Pengirim: data.Nama_Pengirim || row.Nama_Pengirim,
          Nama_Penerima: data.Nama_Penerima || row.Nama_Penerima,
          Qty_Masuk: Number(data.Qty_Masuk),
          Jumlah_Kemasan: Number(data.Jumlah_Kemasan || 0),
          Catatan: data.Catatan !== undefined ? data.Catatan : row.Catatan
        };
        Object.assign(row, patch);
        saveDemoDb(db);
        return { success: true, data: { No_Terima: data.No_Terima, ID_WIP_Stok: data.ID_WIP_Stok, patch: patch, updatedLot: lot || null }, message: 'Transaksi masuk WIP diperbarui.' };
      }

      if (action === 'wip.retur.update') {
        if (user.role !== 'Owner') return { success: false, message: 'Hanya Owner yang dapat mengedit retur WIP.' };
        const row = db.wip.retur.find(function (r) { return r.No_Retur === data.No_Retur; });
        if (!row) return { success: false, message: 'Data retur WIP tidak ditemukan.' };
        const isIn = row.Arah_Retur === 'Perakitan_Ke_WIP';
        const dQty = Number(data.Qty_Retur) - Number(row.Qty_Retur || 0);
        const dKem = Number(data.Jumlah_Kemasan || 0) - Number(row.Jumlah_Kemasan || 0);
        const lot = db.wip.stok.find(function (s) { return s.ID_WIP_Stok === row.ID_WIP_Stok; });
        if (lot && Number(lot.Qty_Saldo || 0) + (isIn ? dQty : -dQty) < 0) return { success: false, message: 'Saldo stok WIP tidak cukup.' };
        if (lot) {
          lot.Qty_Saldo = Number(lot.Qty_Saldo || 0) + (isIn ? dQty : -dQty);
          lot.Jumlah_Kemasan = Math.max(0, Number(lot.Jumlah_Kemasan || 0) + (isIn ? dKem : -dKem));
        }
        const patch = {
          Tanggal_Retur: demoIso(data.Tanggal_Retur),
          Unit_Terkait: data.Unit_Terkait || row.Unit_Terkait,
          Nama_Pengirim: data.Nama_Pengirim || row.Nama_Pengirim,
          Nama_Penerima: data.Nama_Penerima || row.Nama_Penerima,
          Qty_Retur: Number(data.Qty_Retur),
          Jumlah_Kemasan: Number(data.Jumlah_Kemasan || 0),
          Alasan_Retur: data.Alasan_Retur !== undefined ? data.Alasan_Retur : row.Alasan_Retur
        };
        Object.assign(row, patch);
        saveDemoDb(db);
        return { success: true, data: { No_Retur: data.No_Retur, patch: patch, updatedLot: lot || null }, message: 'Data retur WIP diperbarui.' };
      }

      if (action === 'wip.stok.update') {
        if (user.role !== 'Owner') return { success: false, message: 'Hanya Owner yang dapat mengedit lot stok WIP.' };
        const lot = db.wip.stok.find(function (s) { return s.ID_WIP_Stok === data.ID_WIP_Stok; });
        if (!lot) return { success: false, message: 'Lot stok WIP tidak ditemukan.' };
        Object.assign(lot, data, { Updated_At: new Date().toISOString() });
        saveDemoDb(db);
        return { success: true, data: lot, message: 'Lot stok WIP diperbarui.' };
      }

      if (action === 'wip.retur.create') {
        const noRet = rndId('WIP-RET');
        const nowIso = new Date().toISOString();
        const q = Number(data.Qty_Retur || 0);
        if (q <= 0) return { success: false, message: 'Qty retur harus > 0.' };
        if (data.Arah_Retur === 'Perakitan_Ke_WIP') {
          const kondisi = String(data.Kondisi_Barang || 'Baik').toLowerCase() === 'rijek' ? 'Rijek' : 'Baik';
          const lok = data.Kode_Lokator || (kondisi === 'Rijek' ? 'WIP-SEW-RJ' : 'WIP-SEW');
          const ck = wKey(lok, kondisi, data.No_PO_Internal, data.Brand, data.Kode_Barang, data.Deskripsi, data.Size, data.Warna, data.Kemasan, data.Remark);
          let lot = db.wip.stok.find(function (s) {
            return wKey(s.Kode_Lokator, s.Kondisi, s.No_PO_Internal, s.Brand, s.Kode_Barang, s.Deskripsi, s.Size, s.Warna, s.Kemasan, s.Remark) === ck;
          });
          const kRet = Number(data.Jumlah_Kemasan || 0);
          if (lot) {
            lot.Qty_Saldo = Number(lot.Qty_Saldo || 0) + q;
            lot.Jumlah_Kemasan = Number(lot.Jumlah_Kemasan || 0) + kRet;
            lot.Sumber_Terakhir = 'Retur ' + data.Unit_Terkait + ' (' + kondisi + ')';
            lot.Updated_At = nowIso;
          } else {
            lot = {
              ID_WIP_Stok: rndId('WIP-LOT'), Kode_Lokator: lok, Kondisi: kondisi, Kode_Barang: data.Kode_Barang,
              Deskripsi: data.Deskripsi, No_PO_Internal: data.No_PO_Internal || '', Brand: data.Brand || '', Size: data.Size || '',
              Qty_Saldo: q, Satuan: 'PCE', Kemasan: data.Kemasan === 'PK' ? 'PK' : 'BE', Jumlah_Kemasan: kRet, Warna: data.Warna || '',
              Nama_Mandarin: data.Nama_Mandarin || '', Remark: data.Remark === 'Allowance' ? 'Allowance' : 'Bulk',
              Harga_Satuan: Number(data.Harga_Satuan || 0), Mata_Uang: 'IDR', No_Packinglist: noRet,
              Sumber_Terakhir: 'Retur ' + data.Unit_Terkait + ' (' + kondisi + ')', Updated_At: nowIso
            };
            db.wip.stok.unshift(lot);
          }
          const row = Object.assign({ No_Retur: noRet, Tanggal_Retur: nowIso, ID_WIP_Stok: lot.ID_WIP_Stok, Kode_Lokator: lok, Kondisi_Barang: kondisi, Satuan: 'PCE' }, data);
          db.wip.retur.unshift(row);
          saveDemoDb(db);
          return { success: true, data: row, message: 'Retur dari ' + data.Unit_Terkait + ' (' + kondisi + ') berhasil dicatat (' + noRet + ')' };
        } else {
          const lot = db.wip.stok.find(function (s) { return s.ID_WIP_Stok === data.ID_WIP_Stok; });
          if (!lot) return { success: false, message: 'Lot Gudang WIP tidak ditemukan.' };
          if (q > Number(lot.Qty_Saldo)) return { success: false, message: 'Qty retur melebihi saldo lot WIP.' };
          const kRetOut = Number(data.Jumlah_Kemasan || 0);
          lot.Qty_Saldo = Number(lot.Qty_Saldo) - q;
          lot.Jumlah_Kemasan = Math.max(0, Number(lot.Jumlah_Kemasan || 0) - kRetOut);
          lot.Updated_At = nowIso;
          const row = {
            No_Retur: noRet, Tanggal_Retur: nowIso, Arah_Retur: 'WIP_Ke_Sewing', Unit_Terkait: data.Unit_Terkait,
            Nama_Pengirim: data.Nama_Pengirim, Nama_Penerima: data.Nama_Penerima, Kondisi_Barang: data.Kondisi_Barang || lot.Kondisi,
            ID_WIP_Stok: lot.ID_WIP_Stok, Kode_Lokator: lot.Kode_Lokator, Kode_Barang: lot.Kode_Barang,
            Deskripsi: lot.Deskripsi, No_PO_Internal: lot.No_PO_Internal, Brand: lot.Brand, Size: lot.Size || '', Qty_Retur: q,
            Satuan: 'PCE', Kemasan: lot.Kemasan || 'BE', Jumlah_Kemasan: kRetOut, Warna: lot.Warna, Nama_Mandarin: lot.Nama_Mandarin || '',
            Remark: lot.Remark || 'Bulk', Alasan_Retur: data.Alasan_Retur || ''
          };
          db.wip.retur.unshift(row);
          saveDemoDb(db);
          return { success: true, data: row, message: 'Retur ke ' + data.Unit_Terkait + ' berhasil dicatat (' + noRet + ')' };
        }
      }
    }

    return { success: true, data: null, message: 'OK (Demo)' };
  }

  global.WMSApi = {
    call: callApi,
    isDemoMode: isDemoMode,
    hasLiveGasUrl: hasLiveGasUrl,
    getUrlDemoParam: getUrlDemoParam,
    setDemoMode: setDemoMode,
    resetDemoDb: resetDemoDb,
    getToken: getToken,
    setToken: setToken,
    getCachedBoot: getCachedBoot,
    setCachedBoot: setCachedBoot,
    clearCachedBoot: clearCachedBoot,
    startAdaptiveSync: startAdaptiveSync,
    stopAdaptiveSync: stopAdaptiveSync
  };
})(window);
