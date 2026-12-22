/**
 * ============================================================================
 * SCANNER.JS — Pemindai Barcode / QR Kamera HP & USB/Bluetooth Scanner
 * ============================================================================
 * Mendukung 4 mode cepat: Cek Stok Instan, Scan Masuk, Scan Keluar, Scan STO.
 * Pencarian terjadi 0ms langsung dari indeks stok lokal yang tersinkronisasi!
 */
(function (global) {
  'use strict';

  let _qrInstance = null;
  let _camRunning = false;
  let _facingMode = 'environment';
  let _scanMode = 'cek_stok'; // cek_stok | masuk | keluar | sto
  let _onPickCallback = null;

  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  async function stopCamera() {
    if (_qrInstance && _camRunning) {
      try { await _qrInstance.stop(); } catch (e) {}
      try { await _qrInstance.clear(); } catch (e) {}
    }
    _camRunning = false;
    _qrInstance = null;
  }

  function renderScanView(mode) {
    if (mode) _scanMode = mode;
    _onPickCallback = null;
    stopCamera();

    const tabs = [
      { id: 'cek_stok', label: 'Cek Stok' },
      { id: 'masuk', label: 'Scan Masuk' },
      { id: 'keluar', label: 'Scan Keluar' },
      { id: 'sto', label: 'Scan STO' }
    ];

    const html = `
      <div class="wms-view-enter space-y-4">
        <!-- Segmented Mode Switcher -->
        <div class="bg-slate-200 p-1 rounded-xl grid grid-cols-4 gap-1 max-w-2xl">
          ${tabs.map(function (t) {
            const act = _scanMode === t.id;
            return `<button onclick="WMSScanner.setMode('${t.id}')" class="h-10 rounded-lg text-xs font-bold transition-all ${act ? 'bg-primary-container text-white shadow' : 'text-on-surface-variant hover:text-on-surface'}">${t.label}</button>`;
          }).join('')}
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <!-- Panel Kamera & Input USB/Bluetooth Scanner -->
          <div class="lg:col-span-5 space-y-3">
            <div class="wms-card overflow-hidden bg-primary-container border-inverse-surface">
              <div class="relative bg-slate-950 min-h-[250px] flex items-center justify-center">
                <div id="qrReaderBox" class="w-full"></div>
                <div id="qrPlaceholder" class="p-6 text-center text-slate-300">
                  <span class="material-symbols-outlined text-[48px] text-secondary-container mb-2">qr_code_scanner</span>
                  <div class="text-sm font-bold text-white">Kamera Siap Memindai</div>
                  <p class="text-xs text-slate-400 mt-1">Klik tombol di bawah untuk mengaktifkan kamera belakang HP, atau langsung tembak dengan USB/Bluetooth Scanner.</p>
                </div>
                <div id="scanLaserBar" class="hidden scan-laser pointer-events-none"></div>
              </div>
              <div class="p-3 bg-primary-container flex items-center gap-2">
                <button id="btnStartStopCam" onclick="WMSScanner.toggleCamera()" class="flex-1 h-11 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs flex items-center justify-center gap-1.5">
                  <span class="material-symbols-outlined text-[18px]">photo_camera</span>
                  <span>Aktifkan Kamera HP</span>
                </button>
                <button onclick="WMSScanner.switchCamera()" title="Ganti Kamera Depan/Belakang" class="h-11 px-3 rounded-lg bg-inverse-surface text-white hover:bg-slate-700 flex items-center justify-center">
                  <span class="material-symbols-outlined text-[20px]">cameraswitch</span>
                </button>
              </div>
            </div>

            <!-- Input USB / Bluetooth Scanner (Autofocus) -->
            <form onsubmit="WMSScanner.handleManualSubmit(event)" class="wms-card p-3.5">
              <label class="block text-[11px] font-bold uppercase text-on-surface-variant mb-1.5">USB / Bluetooth Barcode Scanner atau Ketik Manual</label>
              <div class="flex gap-2">
                <input id="scanManualInput" type="text" autofocus placeholder="Scan ID Lot / Kode Barang / Lokator / No. PL..." class="flex-1 h-11 rounded-lg border-2 border-primary-container font-mono-data text-sm px-3" />
                <button type="submit" class="h-11 px-5 rounded-lg bg-primary-container hover:bg-inverse-surface text-white font-bold text-xs">CARI</button>
              </div>
              <div class="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                <span class="text-slate-500">Contoh cepat:</span>
                ${(global.WMSApp.state.stok || []).slice(0, 3).map(function (s) {
                  return `<button type="button" onclick="WMSScanner.lookup('${esc(s.ID_Stok)}')" class="font-mono-data px-2 py-0.5 rounded bg-slate-100 hover:bg-orange-100 text-on-surface">${esc(s.ID_Stok)}</button>`;
                }).join('')}
              </div>
            </form>
          </div>

          <!-- Panel Hasil Cek Stok Instan (0ms) -->
          <div class="lg:col-span-7">
            <div id="scanResultPanel" class="wms-card p-6 text-center text-on-surface-variant">
              <span class="material-symbols-outlined text-[48px] text-slate-300 mb-2">barcode_reader</span>
              <h3 class="text-sm font-bold text-on-surface">Menunggu Hasil Pemindaian</h3>
              <p class="text-xs mt-1 max-w-md mx-auto">Scan Barcode Code128 atau QR Code pada label material/rak untuk menampilkan detail 6 atribut (PO Internal, Brand, Deskripsi, Kode Barang, Ukuran, Warna), posisi lokator, dan sisa saldo secara instan.</p>
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById('mainContent').innerHTML = html;
    setTimeout(function () {
      const inp = document.getElementById('scanManualInput');
      if (inp) inp.focus();
    }, 60);
  }

  function setMode(m) {
    _scanMode = m;
    renderScanView(m);
  }

  async function toggleCamera() {
    if (_camRunning) {
      await stopCamera();
      updateCamBtn(false);
      return;
    }
    if (typeof global.Html5Qrcode === 'undefined') {
      global.WMSApp.toast('Library scanner kamera belum siap.', 'error');
      return;
    }
    const ph = document.getElementById('qrPlaceholder');
    if (ph) ph.classList.add('hidden');
    _qrInstance = new global.Html5Qrcode('qrReaderBox');
    try {
      await _qrInstance.start(
        { facingMode: _facingMode },
        { fps: 12, qrbox: { width: 220, height: 180 } },
        function onSuccess(decodedText) {
          if (navigator.vibrate) navigator.vibrate(60);
          handleDecoded(decodedText);
        }
      );
      _camRunning = true;
      updateCamBtn(true);
    } catch (err) {
      if (ph) ph.classList.remove('hidden');
      global.WMSApp.toast('Izin kamera ditolak atau tidak tersedia (pastikan akses via HTTPS). ' + err, 'error');
    }
  }

  async function switchCamera() {
    _facingMode = _facingMode === 'environment' ? 'user' : 'environment';
    if (_camRunning) {
      await stopCamera();
      await toggleCamera();
    }
  }

  function updateCamBtn(running) {
    const btn = document.getElementById('btnStartStopCam');
    const laser = document.getElementById('scanLaserBar');
    const ph = document.getElementById('qrPlaceholder');
    if (laser) laser.classList.toggle('hidden', !running);
    if (ph) ph.classList.toggle('hidden', running);
    if (btn) {
      btn.innerHTML = running
        ? '<span class="material-symbols-outlined text-[18px]">stop_circle</span><span>Matikan Kamera</span>'
        : '<span class="material-symbols-outlined text-[18px]">photo_camera</span><span>Aktifkan Kamera HP</span>';
    }
  }

  function handleManualSubmit(e) {
    e.preventDefault();
    const inp = document.getElementById('scanManualInput');
    const val = (inp && inp.value || '').trim();
    if (!val) return;
    handleDecoded(val);
    inp.select();
  }

  function handleDecoded(code) {
    if (_onPickCallback) {
      const cb = _onPickCallback;
      _onPickCallback = null;
      stopCamera();
      global.WMSApp.closeModal();
      cb(code);
      return;
    }
    lookup(code);
  }

  // Pencarian 0ms di indeks lokal + tampilkan kartu hasil lengkap
  function lookup(rawCode) {
    const q = String(rawCode || '').trim().toUpperCase();
    const st = global.WMSApp.state;
    const panel = document.getElementById('scanResultPanel');
    if (!panel) return;

    // Cek apakah ini nomor Packinglist di mode Scan Masuk
    if (_scanMode === 'masuk') {
      const pl = (st.packinglist.headers || []).find(function (h) { return String(h.No_Packinglist).toUpperCase() === q; });
      if (pl) {
        global.WMSApp.toast('Packinglist ' + pl.No_Packinglist + ' ditemukan! Membuka Validasi Bongkar...', 'success');
        global.WMSViewsOps.openUnloading(pl.No_Packinglist);
        return;
      }
    }

    const matches = (st.stok || []).filter(function (s) {
      return Number(s.Qty_Saldo || 0) > 0 && (
        String(s.ID_Stok || '').toUpperCase().indexOf(q) > -1 ||
        String(s.Kode_Barang || '').toUpperCase().indexOf(q) > -1 ||
        String(s.Kode_Lokator || '').toUpperCase().indexOf(q) > -1 ||
        String(s.No_PO_Internal || '').toUpperCase().indexOf(q) > -1 ||
        String(s.No_Packinglist || '').toUpperCase().indexOf(q) > -1
      );
    });

    if (!matches.length) {
      panel.innerHTML = `
        <div class="py-6 text-center">
          <span class="material-symbols-outlined text-[44px] text-semantic-crimson mb-2">search_off</span>
          <div class="font-bold text-sm text-on-surface">Kode "${esc(rawCode)}" tidak ditemukan di stok aktif</div>
          <p class="text-xs text-on-surface-variant mt-1">Pastikan material sudah divalidasi bongkar atau stok di lokator belum habis (0).</p>
        </div>`;
      return;
    }

    const canPrice = st.user && (st.user.role === 'Owner' || st.user.role === 'Manager');
    panel.innerHTML = `
      <div class="space-y-3 text-left">
        <div class="flex items-center justify-between">
          <span class="text-xs font-bold uppercase text-on-surface-variant">Hasil Scan: ${matches.length} Lot Aktif</span>
          <span class="font-mono-data text-xs px-2 py-0.5 rounded bg-slate-100">${esc(rawCode)}</span>
        </div>
        ${matches.slice(0, 10).map(function (lot) {
          const tipeColor = lot.Tipe_Lokator === 'Reject' || lot.Tipe_Lokator === 'Scrap'
            ? 'bg-red-600 text-white'
            : lot.Tipe_Lokator === 'Allowance' ? 'bg-amber-500 text-white' : 'bg-secondary-container text-white';
          return `
            <div class="rounded-xl border-2 border-primary-container overflow-hidden bg-white">
              <div class="px-4 py-3 bg-primary-container text-white flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="font-mono-data text-xs font-bold">${esc(lot.ID_Stok)}</span>
                  <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold font-mono-data ${tipeColor}">${esc(lot.Kode_Lokator)} • ${esc(lot.Tipe_Lokator)}</span>
                </div>
                <span class="px-3 py-1 rounded-full bg-emerald-100 text-emerald-900 font-mono-data font-extrabold text-sm">SALDO: ${Number(lot.Qty_Saldo).toLocaleString('id-ID')} ${esc(lot.Satuan)}</span>
              </div>
              <div class="p-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs bg-slate-50 border-b border-border-table">
                <div><div class="text-[10px] text-slate-500 font-semibold">PO INTERNAL</div><div class="font-mono-data font-bold">${esc(lot.No_PO_Internal)}</div></div>
                <div><div class="text-[10px] text-slate-500 font-semibold">NO. PACKINGLIST</div><div class="font-mono-data font-bold">${esc(lot.No_Packinglist)}</div></div>
                <div><div class="text-[10px] text-slate-500 font-semibold">BRAND</div><div class="font-bold">${esc(lot.Brand)}</div></div>
                <div><div class="text-[10px] text-slate-500 font-semibold">KODE BARANG</div><div class="font-mono-data font-bold">${esc(lot.Kode_Barang)}</div></div>
                <div class="col-span-2"><div class="text-[10px] text-slate-500 font-semibold">DESKRIPSI</div><div class="font-semibold">${esc(lot.Deskripsi)}</div></div>
                <div><div class="text-[10px] text-slate-500 font-semibold">UKURAN / WARNA</div><div class="font-bold">${esc(lot.Ukuran)} / ${esc(lot.Warna)}</div></div>
                ${canPrice ? `<div><div class="text-[10px] text-slate-500 font-semibold">HARGA SATUAN</div><div class="font-mono-data font-bold text-emerald-700">Rp ${Number(lot.Harga_Satuan || 0).toLocaleString('id-ID')}</div></div>` : ''}
              </div>
              <div class="p-3 bg-white flex flex-wrap gap-2">
                <button onclick="WMSViewsOps.quickOutboundLot('${esc(lot.ID_Stok)}')" class="h-10 px-3.5 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs flex items-center gap-1.5">
                  <span class="material-symbols-outlined text-[17px]">local_shipping</span>Keluarkan ke Produksi
                </button>
                <button onclick="WMSViewsOps.quickMutasiLot('${esc(lot.ID_Stok)}')" class="h-10 px-3.5 rounded-lg border border-primary-container text-primary-container hover:bg-slate-50 font-bold text-xs flex items-center gap-1.5">
                  <span class="material-symbols-outlined text-[17px]">swap_horiz</span>Pindah / Rijek
                </button>
                <button onclick='StrukUI.cetakLabelLot(${JSON.stringify(lot).replace(/'/g, "&#39;")})' class="h-10 px-3.5 rounded-lg border border-border-structural text-on-surface hover:bg-slate-50 font-bold text-xs flex items-center gap-1.5">
                  <span class="material-symbols-outlined text-[17px]">barcode</span>Cetak Barcode
                </button>
              </div>
            </div>`;
        }).join('')}
      </div>
    `;
  }

  // Modal scan inline untuk dipanggil dari form Outbound / Validasi Bongkar / STO
  function openScanModal(title, onScanned) {
    _onPickCallback = onScanned;
    stopCamera();
    const html = `
      <div class="px-5 py-3.5 bg-primary-container text-white flex items-center justify-between">
        <div class="font-bold text-sm flex items-center gap-2"><span class="material-symbols-outlined text-secondary-container">qr_code_scanner</span>${esc(title || 'Scan Barcode / QR')}</div>
        <button onclick="WMSScanner.closeScanModal()" class="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center"><span class="material-symbols-outlined">close</span></button>
      </div>
      <div class="p-4 space-y-3 bg-slate-950">
        <div id="qrReaderBox" class="w-full min-h-[240px]"></div>
        <div class="flex gap-2">
          <input id="modalScanInp" type="text" placeholder="Atau scan via USB scanner / ketik kode..." class="flex-1 h-11 rounded-lg bg-white font-mono-data text-sm px-3" />
          <button onclick="WMSScanner.submitModalScan()" class="h-11 px-4 rounded-lg bg-secondary-container text-white font-bold text-xs">PILIH</button>
        </div>
      </div>
    `;
    global.WMSApp.openModal(html, 'max-w-lg');
    setTimeout(function () {
      const inp = document.getElementById('modalScanInp');
      if (inp) inp.focus();
      toggleCamera();
    }, 150);
  }

  function submitModalScan() {
    const v = (document.getElementById('modalScanInp').value || '').trim();
    if (v) handleDecoded(v);
  }

  function closeScanModal() {
    _onPickCallback = null;
    stopCamera();
    global.WMSApp.closeModal();
  }

  global.WMSScanner = {
    render: renderScanView,
    setMode: setMode,
    toggleCamera: toggleCamera,
    switchCamera: switchCamera,
    stopCamera: stopCamera,
    handleManualSubmit: handleManualSubmit,
    lookup: lookup,
    openScanModal: openScanModal,
    submitModalScan: submitModalScan,
    closeScanModal: closeScanModal
  };
})(window);
