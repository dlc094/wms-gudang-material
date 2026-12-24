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
  const STORAGE_DEMO = 'wms_mat_demo_db_v3';

  const _inflight = {};
  let _writeEpoch = 0;

  function getGasUrl() {
    const u = (global.WMS_CONFIG && global.WMS_CONFIG.GAS_URL) ? String(global.WMS_CONFIG.GAS_URL).trim() : '';
    return u;
  }

  function isDemoMode() {
    const u = getGasUrl();
    return !u || u.indexOf('PASTE_URL') > -1 || u.indexOf('https://script.google.com') !== 0;
  }

  function getToken() {
    return localStorage.getItem(STORAGE_TOKEN) || '';
  }

  function setToken(t) {
    if (t) localStorage.setItem(STORAGE_TOKEN, t);
    else localStorage.removeItem(STORAGE_TOKEN);
  }

  function getCachedBoot() {
    try {
      const raw = localStorage.getItem(STORAGE_BOOT);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function setCachedBoot(data) {
    try {
      localStorage.setItem(STORAGE_BOOT, JSON.stringify({ ts: Date.now(), data: data }));
    } catch (e) {}
  }

  function clearCachedBoot() {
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

    const isRead = /^(health|boot|verifikasi|de\.verifikasi|dashboard\.|stok\.|master\.list|packinglist\.list|outbound\.list|retur\.list|mutasi\.list|sto\.list|users\.list|audit\.list|rahasia\.status|de\.list|struk\.list|struk\.semua|struk\.detail|printer\.get|auth\.me)/i.test(action);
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
  // SEAMLESS LOCAL DEMO ENGINE (Aktif otomatis sebelum GAS_URL diisi)
  // Memungkinkan uji coba instan seluruh fitur 11 line, harga PL, STO, Barcode,
  // Doc Engine, Import Excel/CSV, dan Migrasi dengan respon 0ms!
  // ==========================================================================
  function seedDemoDb() {
    const today = new Date().toISOString().slice(0, 10);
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
      { Kode_Lokator: 'R-A01-01', Nama_Zona: 'Zona A (Kulit & Sintetis)', Rak_Baris: 'Rak A / Baris 01', Tipe_Lokator: 'Reguler', Kapasitas_Catatan: 'Roll Material', Status: 'Aktif' },
      { Kode_Lokator: 'R-A01-02', Nama_Zona: 'Zona A (Kulit & Sintetis)', Rak_Baris: 'Rak A / Baris 02', Tipe_Lokator: 'Reguler', Kapasitas_Catatan: 'Roll Material', Status: 'Aktif' },
      { Kode_Lokator: 'R-B02-01', Nama_Zona: 'Zona B (Mesh & Lining)', Rak_Baris: 'Rak B / Baris 01', Tipe_Lokator: 'Reguler', Kapasitas_Catatan: 'Karton / Roll', Status: 'Aktif' },
      { Kode_Lokator: 'R-C01-03', Nama_Zona: 'Zona C (Outsole & Chemical)', Rak_Baris: 'Rak C / Baris 03', Tipe_Lokator: 'Reguler', Kapasitas_Catatan: 'Palet Berat', Status: 'Aktif' },
      { Kode_Lokator: 'LOC-SCRAP', Nama_Zona: 'Zona Non-Standar', Rak_Baris: 'Area Scrap', Tipe_Lokator: 'Scrap', Kapasitas_Catatan: 'Khusus Limbah / Scrap', Status: 'Aktif' },
      { Kode_Lokator: 'LOC-REJECT', Nama_Zona: 'Zona Non-Standar', Rak_Baris: 'Area Reject', Tipe_Lokator: 'Reject', Kapasitas_Catatan: 'Khusus Cacat / Klaim', Status: 'Aktif' },
      { Kode_Lokator: 'LOC-ALLOWANCE', Nama_Zona: 'Zona Non-Standar', Rak_Baris: 'Area Allowance', Tipe_Lokator: 'Allowance', Kapasitas_Catatan: 'Khusus Cadangan Allowance', Status: 'Aktif' }
    ];
    const supplier = [
      { Supplier_ID: 'SUP-001', Nama_Supplier: 'PT Global Textile Import', Kategori: 'Import', Mata_Uang: 'USD', PIC: 'Mr. Chen', Kontak: '081299001122', Alamat: 'Guangzhou / Port Tanjung Priok', Status: 'Aktif' },
      { Supplier_ID: 'SUP-002', Nama_Supplier: 'CV Jaya Abadi Material', Kategori: 'Lokal', Mata_Uang: 'IDR', PIC: 'Hendra', Kontak: '081344556677', Alamat: 'Tangerang, Banten', Status: 'Aktif' },
      { Supplier_ID: 'SUP-003', Nama_Supplier: 'PT Sumber Karet Nusantara', Kategori: 'Lokal', Mata_Uang: 'IDR', PIC: 'Siti Rahma', Kontak: '081577889900', Alamat: 'Sidoarjo, Jawa Timur', Status: 'Aktif' }
    ];
    const po = [
      { No_PO_Internal: 'PO-INT-2026-088', Tanggal_PO: today, Brand: 'AEROSTRIDE', Customer_Style: 'RUNNER-X1', Keterangan: 'Batch Produksi Q4', Status: 'Open' },
      { No_PO_Internal: 'PO-INT-2026-091', Tanggal_PO: today, Brand: 'VELOCITA', Customer_Style: 'COURT-PRO', Keterangan: 'Export EU Order', Status: 'Open' },
      { No_PO_Internal: 'PO-INT-2026-095', Tanggal_PO: today, Brand: 'KINETIX', Customer_Style: 'TRAIL-V2', Keterangan: 'Domestik Series', Status: 'Open' }
    ];
    const material = [
      { Kode_Barang: 'MAT-SYN-0042', Brand: 'AEROSTRIDE', Deskripsi: 'Synthetic Leather Matte 1.2mm', Ukuran: '137 CM', Warna: 'Jet Black', Satuan: 'YARD', Barcode_SKU: 'MAT-SYN-0042', Status: 'Aktif' },
      { Kode_Barang: 'MAT-MSH-0108', Brand: 'VELOCITA', Deskripsi: 'Sandwich Air Mesh Breathable', Ukuran: '150 CM', Warna: 'Cloud White', Satuan: 'YARD', Barcode_SKU: 'MAT-MSH-0108', Status: 'Aktif' },
      { Kode_Barang: 'MAT-RUB-0311', Brand: 'KINETIX', Deskripsi: 'Rubber Compound Grade-A', Ukuran: '25 KG', Warna: 'Natural Gum', Satuan: 'KG', Barcode_SKU: 'MAT-RUB-0311', Status: 'Aktif' },
      { Kode_Barang: 'MAT-THR-0550', Brand: 'AEROSTRIDE', Deskripsi: 'Benang Nylon Bonded 210D/3', Ukuran: '3000M', Warna: 'Safety Orange', Satuan: 'CONE', Barcode_SKU: 'MAT-THR-0550', Status: 'Aktif' }
    ];
    const stok = [
      { ID_Stok: 'LOT-261222-A01F2', Kode_Lokator: 'R-A01-01', Tipe_Lokator: 'Reguler', No_PO_Internal: 'PO-INT-2026-088', No_Packinglist: 'PL-IMP-2026-088', Brand: 'AEROSTRIDE', Deskripsi: 'Synthetic Leather Matte 1.2mm', Kode_Barang: 'MAT-SYN-0042', Ukuran: '137 CM', Warna: 'Jet Black', Satuan: 'YARD', Qty_Saldo: 450, Harga_Satuan: 42500, Mata_Uang: 'IDR', Sumber_Masuk: 'Packinglist', Updated_At: new Date().toISOString() },
      { ID_Stok: 'LOT-261222-B09C4', Kode_Lokator: 'R-B02-01', Tipe_Lokator: 'Reguler', No_PO_Internal: 'PO-INT-2026-091', No_Packinglist: 'PL-IMP-2026-091', Brand: 'VELOCITA', Deskripsi: 'Sandwich Air Mesh Breathable', Ukuran: '150 CM', Warna: 'Cloud White', Satuan: 'YARD', Qty_Saldo: 820, Harga_Satuan: 29000, Mata_Uang: 'IDR', Sumber_Masuk: 'Packinglist', Updated_At: new Date().toISOString() },
      { ID_Stok: 'LOT-261222-C12D8', Kode_Lokator: 'R-C01-03', Tipe_Lokator: 'Reguler', No_PO_Internal: 'PO-INT-2026-095', No_Packinglist: 'PL-LOK-2026-104', Brand: 'KINETIX', Deskripsi: 'Rubber Compound Grade-A', Ukuran: '25 KG', Warna: 'Natural Gum', Satuan: 'KG', Qty_Saldo: 1250, Harga_Satuan: 31500, Mata_Uang: 'IDR', Sumber_Masuk: 'Import_Saldo_Awal', Updated_At: new Date().toISOString() },
      { ID_Stok: 'LOT-261222-R99E1', Kode_Lokator: 'LOC-REJECT', Tipe_Lokator: 'Reject', No_PO_Internal: 'PO-INT-2026-088', No_Packinglist: 'PL-IMP-2026-088', Brand: 'AEROSTRIDE', Deskripsi: 'Synthetic Leather Matte 1.2mm', Ukuran: '137 CM', Warna: 'Jet Black', Satuan: 'YARD', Qty_Saldo: 18, Harga_Satuan: 42500, Mata_Uang: 'IDR', Sumber_Masuk: 'Mutasi_Ke_Reject', Updated_At: new Date().toISOString() },
      { ID_Stok: 'LOT-261222-AL04A', Kode_Lokator: 'LOC-ALLOWANCE', Tipe_Lokator: 'Allowance', No_PO_Internal: 'PO-INT-2026-091', No_Packinglist: 'PL-IMP-2026-091', Brand: 'VELOCITA', Deskripsi: 'Sandwich Air Mesh Breathable', Ukuran: '150 CM', Warna: 'Cloud White', Satuan: 'YARD', Qty_Saldo: 35, Harga_Satuan: 29000, Mata_Uang: 'IDR', Sumber_Masuk: 'Mutasi_Ke_Allowance', Updated_At: new Date().toISOString() }
    ];
    const plHeaders = [
      { No_Packinglist: 'PL-IMP-2026-119', No_Kontainer: 'MSCU-482910-7', Sumber: 'Import', Supplier_ID: 'SUP-001', Supplier_Nama: 'PT Global Textile Import', No_PO_Internal: 'PO-INT-2026-088', Tgl_Packinglist: today, Tgl_Estimasi: today, Mata_Uang: 'IDR', Kurs_IDR: 1, Total_Item: 2, Total_Qty: 600, Total_Nilai: 23700000, Status_Bongkar: 'Menunggu Bongkar', Link_Dokumen_Drive: '', Created_By: 'Admin Gudang', Created_At: new Date().toISOString() },
      { No_Packinglist: 'PL-LOK-2026-120', No_Kontainer: 'B-9124-KXT', Sumber: 'Lokal', Supplier_ID: 'SUP-002', Supplier_Nama: 'CV Jaya Abadi Material', No_PO_Internal: 'PO-INT-2026-095', Tgl_Packinglist: today, Tgl_Estimasi: today, Mata_Uang: 'IDR', Kurs_IDR: 1, Total_Item: 1, Total_Qty: 300, Total_Nilai: 9450000, Status_Bongkar: 'Menunggu Bongkar', Link_Dokumen_Drive: '', Created_By: 'Admin Gudang', Created_At: new Date().toISOString() },
      { No_Packinglist: 'PL-IMP-2026-088', No_Kontainer: 'COSU-771204-3', Sumber: 'Import', Supplier_ID: 'SUP-001', Supplier_Nama: 'PT Global Textile Import', No_PO_Internal: 'PO-INT-2026-088', Tgl_Packinglist: today, Tgl_Estimasi: today, Mata_Uang: 'IDR', Kurs_IDR: 1, Total_Item: 1, Total_Qty: 470, Total_Nilai: 19975000, Status_Bongkar: 'Selesai', Link_Dokumen_Drive: '', Created_By: 'Admin Gudang', Created_At: new Date().toISOString() }
    ];
    const plDetails = [
      { PL_Detail_ID: 'PL-IMP-2026-119-D001', No_Packinglist: 'PL-IMP-2026-119', No_PO_Internal: 'PO-INT-2026-088', Brand: 'AEROSTRIDE', Deskripsi: 'Synthetic Leather Matte 1.2mm', Nama_Mandarin: '哑光合成革 1.2mm', Kode_Barang: 'MAT-SYN-0042', Ukuran: '137 CM', Warna: 'Jet Black', Kemasan: 20, Satuan: 'YARD', Qty_Packinglist: 400, Harga_Satuan: 42500, Subtotal_Harga: 17000000, Remark: 'Bulk', Qty_Aktual_Bongkar: 0, Selisih: -400, Status_Item: 'Menunggu Bongkar' },
      { PL_Detail_ID: 'PL-IMP-2026-119-D002', No_Packinglist: 'PL-IMP-2026-119', No_PO_Internal: 'PO-INT-2026-088', Brand: 'AEROSTRIDE', Deskripsi: 'Benang Nylon Bonded 210D/3', Nama_Mandarin: '尼龙邦迪线 210D/3', Kode_Barang: 'MAT-THR-0550', Ukuran: '3000M', Warna: 'Safety Orange', Kemasan: 10, Satuan: 'CONE', Qty_Packinglist: 200, Harga_Satuan: 33500, Subtotal_Harga: 6700000, Remark: 'Allowance', Qty_Aktual_Bongkar: 0, Selisih: -200, Status_Item: 'Menunggu Bongkar' },
      { PL_Detail_ID: 'PL-LOK-2026-120-D001', No_Packinglist: 'PL-LOK-2026-120', No_PO_Internal: 'PO-INT-2026-095', Brand: 'KINETIX', Deskripsi: 'Rubber Compound Grade-A', Nama_Mandarin: 'A级橡胶混炼胶', Kode_Barang: 'MAT-RUB-0311', Ukuran: '25 KG', Warna: 'Natural Gum', Kemasan: 12, Satuan: 'KG', Qty_Packinglist: 300, Harga_Satuan: 31500, Subtotal_Harga: 9450000, Remark: 'Bulk', Qty_Aktual_Bongkar: 0, Selisih: -300, Status_Item: 'Menunggu Bongkar' },
      { PL_Detail_ID: 'PL-IMP-2026-088-D001', No_Packinglist: 'PL-IMP-2026-088', No_PO_Internal: 'PO-INT-2026-088', Brand: 'AEROSTRIDE', Deskripsi: 'Synthetic Leather Matte 1.2mm', Nama_Mandarin: '哑光合成革 1.2mm', Kode_Barang: 'MAT-SYN-0042', Ukuran: '137 CM', Warna: 'Jet Black', Kemasan: 24, Satuan: 'YARD', Qty_Packinglist: 470, Harga_Satuan: 42500, Subtotal_Harga: 19975000, Remark: 'Bulk', Qty_Aktual_Bongkar: 468, Selisih: -2, Status_Item: 'Selesai' }
    ];
    const txMasuk = [
      { No_Terima: 'RCV-20261221-9A12', Tanggal_Bongkar: new Date(Date.now() - 86400000).toISOString(), No_Packinglist: 'PL-IMP-2026-088', PL_Detail_ID: 'PL-IMP-2026-088-D001', ID_Stok: 'LOT-261222-A01F2', Kode_Lokator_Tujuan: 'R-A01-01', Qty_Aktual: 468, Harga_Satuan: 42500, Petugas_Validasi: 'Admin Gudang', Catatan: 'Kurang 2 yard dari PL' }
    ];
    const txKeluar = [
      { No_Slip_Keluar: 'OUT-20261222-104A', Tanggal_Keluar: new Date().toISOString(), Tujuan_Produksi: 'Sewing 1', Nama_Peminta: 'Andi (Leader Sew 1)', Nama_Penyiap: 'Rudi (Gudang)', ID_Stok: 'LOT-261222-A01F2', Kode_Lokator_Asal: 'R-A01-01', No_PO_Internal: 'PO-INT-2026-088', Kode_Barang: 'MAT-SYN-0042', Brand: 'AEROSTRIDE', Deskripsi: 'Synthetic Leather Matte 1.2mm', Ukuran: '137 CM', Warna: 'Jet Black', Qty_Keluar: 120, Satuan: 'YARD', Catatan: 'SPK Shift 1' },
      { No_Slip_Keluar: 'OUT-20261222-105B', Tanggal_Keluar: new Date().toISOString(), Tujuan_Produksi: 'Perakitan 3', Nama_Peminta: 'Bambang', Nama_Penyiap: 'Rudi (Gudang)', ID_Stok: 'LOT-261222-B09C4', Kode_Lokator_Asal: 'R-B02-01', No_PO_Internal: 'PO-INT-2026-091', Kode_Barang: 'MAT-MSH-0108', Brand: 'VELOCITA', Deskripsi: 'Sandwich Air Mesh Breathable', Ukuran: '150 CM', Warna: 'Cloud White', Qty_Keluar: 210, Satuan: 'YARD', Catatan: 'Target Harian' },
      { No_Slip_Keluar: 'OUT-20261222-106C', Tanggal_Keluar: new Date().toISOString(), Tujuan_Produksi: 'Mixing 2', Nama_Peminta: 'Dedi', Nama_Penyiap: 'Rudi (Gudang)', ID_Stok: 'LOT-261222-C12D8', Kode_Lokator_Asal: 'R-C01-03', No_PO_Internal: 'PO-INT-2026-095', Kode_Barang: 'MAT-RUB-0311', Brand: 'KINETIX', Deskripsi: 'Rubber Compound Grade-A', Ukuran: '25 KG', Warna: 'Natural Gum', Qty_Keluar: 175, Satuan: 'KG', Catatan: 'Batch Mixing Pagi' },
      { No_Slip_Keluar: 'OUT-20261221-098D', Tanggal_Keluar: new Date(Date.now() - 86400000).toISOString(), Tujuan_Produksi: 'Sewing Solo', Nama_Peminta: 'Yuli', Nama_Penyiap: 'Rudi (Gudang)', ID_Stok: 'LOT-261222-A01F2', Kode_Lokator_Asal: 'R-A01-01', No_PO_Internal: 'PO-INT-2026-088', Kode_Barang: 'MAT-SYN-0042', Brand: 'AEROSTRIDE', Deskripsi: 'Synthetic Leather Matte 1.2mm', Ukuran: '137 CM', Warna: 'Jet Black', Qty_Keluar: 95, Satuan: 'YARD', Catatan: 'Kirim Cabang Solo' }
    ];
    const stoHeaders = [
      { No_STO: 'STO-20261222-001', Tanggal_STO: new Date().toISOString(), Cakupan_Zona_Lokator: 'Zona A (Kulit & Sintetis)', Petugas_Hitung: 'Admin Gudang', Total_Item_Diperiksa: 2, Total_Item_Selisih: 1, Status_Approval: 'Menunggu Approval', Approved_By: '', Approved_At: '', Catatan: 'Opname rutin akhir bulan' }
    ];
    const stoDetails = [
      { STO_Detail_ID: 'STO-20261222-001-I0001', No_STO: 'STO-20261222-001', ID_Stok: 'LOT-261222-A01F2', Kode_Lokator: 'R-A01-01', No_PO_Internal: 'PO-INT-2026-088', Kode_Barang: 'MAT-SYN-0042', Brand: 'AEROSTRIDE', Deskripsi: 'Synthetic Leather Matte 1.2mm', Ukuran: '137 CM', Warna: 'Jet Black', Qty_Sistem: 450, Qty_Fisik: 447, Selisih: -3, Keterangan: 'Sisa potong ujung roll' },
      { STO_Detail_ID: 'STO-20261222-001-I0002', No_STO: 'STO-20261222-001', ID_Stok: 'LOT-261222-B09C4', Kode_Lokator: 'R-B02-01', No_PO_Internal: 'PO-INT-2026-091', Kode_Barang: 'MAT-MSH-0108', Brand: 'VELOCITA', Deskripsi: 'Sandwich Air Mesh Breathable', Ukuran: '150 CM', Warna: 'Cloud White', Qty_Sistem: 820, Qty_Fisik: 820, Selisih: 0, Keterangan: 'Sesuai fisik' }
    ];

    const demoUsers = [
      { User_ID: 'USR-OWN', Username: 'owner', Nama_Lengkap: 'Bapak Owner (Eksekutif)', Role: 'Owner', Status: 'Aktif', Last_Login: new Date().toISOString() },
      { User_ID: 'USR-MGR', Username: 'manager', Nama_Lengkap: 'Budi Santoso (Manager)', Role: 'Manager', Status: 'Aktif', Last_Login: new Date().toISOString() },
      { User_ID: 'USR-ADM', Username: 'admin', Nama_Lengkap: 'Rudi Hartono (Admin Gudang)', Role: 'Admin', Status: 'Aktif', Last_Login: new Date().toISOString() }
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
      settings: { COMPANY_NAME: 'WMS GUDANG MATERIAL', COMPANY_ADDRESS: 'Kawasan Industri Manufaktur — Gudang Material Utama', COMPANY_PHONE: '(021) 555-0199' },
      masters: { lokator: lokator, supplier: supplier, po: po, material: material, produksi: lines },
      stok: stok,
      packinglist: { headers: plHeaders, details: plDetails },
      transaksi: { masuk: txMasuk, keluar: txKeluar, retur: [], mutasi: [] },
      sto: { headers: stoHeaders, details: stoDetails },
      users: demoUsers,
      audit: [{ Log_ID: 'LOG-DEMO-01', Timestamp: new Date().toISOString(), User: 'owner (Owner)', Aksi: 'INIT_DEMO', Target_Sheet: 'SYSTEM', Jumlah_Baris: 1, Ringkasan: 'Mode Preview Lokal aktif (isi GAS_URL di js/config.js untuk koneksi Google Sheets live)' }],
      struk: { templates: strukTemplates, printer: { lebar: 58, metode: 'dialog', rangkap: 1, potong: true, beep: false, hemat: false } },
      docEngine: { templates: deTemplates, pejabat: [{ id: 'PJB-01', nama: 'Budi Santoso', jabatan: 'Manager Gudang', nip: 'MGR-001', aktif: 'Aktif' }], dokumenTerbaru: [] }
    };
  }

  function loadDemoDb() {
    try {
      const raw = localStorage.getItem(STORAGE_DEMO);
      if (raw) return JSON.parse(raw);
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

    return { success: true, data: null, message: 'OK (Demo)' };
  }

  global.WMSApi = {
    call: callApi,
    isDemoMode: isDemoMode,
    getToken: getToken,
    setToken: setToken,
    getCachedBoot: getCachedBoot,
    setCachedBoot: setCachedBoot,
    clearCachedBoot: clearCachedBoot,
    startAdaptiveSync: startAdaptiveSync,
    stopAdaptiveSync: stopAdaptiveSync
  };
})(window);
