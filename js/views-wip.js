/**
 * ============================================================================
 * VIEWS-WIP.JS — Modul UI Gudang WIP Sewing (0ms Instant SPA)
 * ============================================================================
 * Sub-Menu Lengkap:
 * 1. Stok Gudang WIP Sewing (bersatu dari Sewing Line 1, Line 2 & Pabrik Solo)
 * 2. Packinglist Solo (khusus kedatangan Pabrik Solo: wajib No. PL & Harga,
 *    upload Excel/CSV, validasi bongkar otomatis bersatu ke Gudang WIP Sewing)
 * 3. Masuk (Sewing Line 1 & 2) — Tanda Terima (Pengirim & Penerima) + Cetak A4
 * 4. Keluar (Ke Perakitan 1, 2, 3, 5, 6) — Picker Lot + Keranjang + Slip A4
 * 5. Retur WIP Sewing 2 Arah:
 *    - Perakitan (1/2/3/5/6) -> Gudang WIP Sewing (Baik atau Rijek)
 *    - Gudang WIP Sewing -> Sewing Line 1, Sewing Line 2, atau Pabrik Solo
 */
(function (global) {
  'use strict';

  const SUMBER_DIRECT = ['Sewing Line 1', 'Sewing Line 2'];
  const PERAKITAN_LIST = ['Perakitan 1', 'Perakitan 2', 'Perakitan 3', 'Perakitan 5', 'Perakitan 6'];
  const RETUR_SEWING_LIST = ['Sewing Line 1', 'Sewing Line 2', 'Pabrik Solo'];
  const KOMPONEN_SUGGESTIONS = [
    'Body Atas', 'Body Bawah', 'Sensowei', 'Tutup Atas', 'Tutup Bawah',
    'Lining Dalam', 'Kantong Depan', 'Kantong Samping', 'Tali Handle', 'Panel Samping'
  ];
  const SIZE_SUGGESTIONS = ['18"', '20"', '22"', '24"', '26"', '28"', '30"', '32"', 'S', 'M', 'L', 'XL'];

  function todayLocalYmd() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  // State UI Lokal (0ms switching tanpa hilang input)
  let _activeTab = 'stok'; // 'stok' | 'pl_solo' | 'masuk' | 'keluar' | 'retur'
  let _stokFilter = { q: '', po: '', kondisi: '', kemasan: '', remark: '', lokator: '' };
  let _plFilter = { q: '', status: '' };
  let _plDoneCollapsed = false;
  let _plFormItems = [];
  let _plEditingNo = null;
  let _plUploadState = null; // { fileName, groups: [{ header, items, errors }], hasPlCol, fallbackHeader }

  let _masukSub = 'form'; // 'form' | 'history'
  let _masukFilter = { q: '', sumber: '' };
  let _masukForm = { tanggal: todayLocalYmd(), sumber: 'Sewing Line 1', pengirim: '', penerima: '', lokTujuan: 'WIP-SEW', catatan: '' };
  let _masukItems = [];
  let _lastMasukReceipt = null;

  let _keluarSub = 'form'; // 'form' | 'history'
  let _keluarFilter = { q: '', tujuan: '' };
  let _keluarPicker = { q: '', po: '' };
  let _keluarForm = { tanggal: todayLocalYmd(), tujuan: 'Perakitan 1', peminta: '', penyiap: '', catatan: '' };
  let _keluarCart = [];
  let _lastKeluarSlip = null;
  let _wipBgSyncTimer = null;

  let _returSub = 'form'; // 'form' | 'history'
  let _returArah = 'Perakitan_Ke_WIP'; // 'Perakitan_Ke_WIP' | 'WIP_Ke_Sewing'
  let _returFilter = { q: '', arah: '', kondisi: '' };
  let _returLotFilter = { q: '', kondisi: '' };
  let _returFormIn = {
    unit: 'Perakitan 1', kondisi: 'Baik', lokTujuan: 'WIP-SEW',
    pengirim: '', penerima: '', kode: '', deskripsi: '', po: '', brand: '', size: '',
    qty: '', kemasan: 'BE', jumlahKemasan: '', warna: '', mandarin: '', remark: 'Bulk', alasan: ''
  };
  let _returFormOut = {
    unit: 'Sewing Line 1', idStok: '', pengirim: '', penerima: '', qty: '', jumlahKemasan: '', alasan: ''
  };

  // --------------------------------------------------------------------------
  // HELPERS
  // --------------------------------------------------------------------------
  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function num(n) { return Number(n || 0).toLocaleString('id-ID'); }
  function rp(n, curr) {
    const c = String(curr || 'IDR').toUpperCase();
    const prefix = c === 'USD' ? '$ ' : (c === 'RMB' || c === 'CNY' ? '¥ ' : 'Rp ');
    return prefix + Number(n || 0).toLocaleString('id-ID');
  }
  function sameKey(a, b) {
    return String(a === undefined || a === null ? '' : a).trim().toUpperCase() === String(b === undefined || b === null ? '' : b).trim().toUpperCase();
  }
  function getWipState() {
    const st = global.WMSApp.state;
    if (!st.wip) st.wip = { stok: [], plHeaders: [], plDetails: [], masuk: [], keluar: [], retur: [] };
    return st.wip;
  }
  function upsertLocalWipLots(lots) {
    if (!Array.isArray(lots) || !lots.length) return;
    const wip = getWipState();
    lots.forEach(function (lot) {
      if (!lot || !lot.ID_WIP_Stok) return;
      const idx = wip.stok.findIndex(function (s) { return sameKey(s.ID_WIP_Stok, lot.ID_WIP_Stok); });
      if (idx > -1) wip.stok[idx] = Object.assign({}, wip.stok[idx], lot);
      else wip.stok.unshift(Object.assign({}, lot));
    });
  }
  function syncWipSilent() {
    if (global.WMSApp.saveBootCache) global.WMSApp.saveBootCache();
    if (_wipBgSyncTimer) clearTimeout(_wipBgSyncTimer);
    _wipBgSyncTimer = setTimeout(async function () {
      try {
        const res = await global.WMSApi.call('wip.list');
        if (res && res.success && res.data && global.WMSApp.applyWipData) {
          global.WMSApp.applyWipData(res.data);
          const isModalOpen = !document.getElementById('modalRoot').classList.contains('hidden');
          const activeEl = document.activeElement;
          const isTyping = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT');
          if (global.WMSApp.state.currentRoute === 'wip_sewing' && !isModalOpen && !isTyping) {
            render();
          }
        }
      } catch (e) {}
    }, 350);
  }
  function canSeePrice() {
    const u = global.WMSApp.state.user;
    return !!(u && (u.role === 'Owner' || u.role === 'Manager'));
  }
  function isOwner() {
    const u = global.WMSApp.state.user;
    return !!(u && u.role === 'Owner');
  }
  function getCurrentUserName() {
    const u = global.WMSApp.state.user;
    return (u && (u.nama || u.username)) || '';
  }
  function getWipLocators(preferKondisi) {
    const all = ((global.WMSApp.state.masters && global.WMSApp.state.masters.lokator) || []).filter(function (l) {
      return String(l.Status || 'Aktif') === 'Aktif' && (
        String(l.Tipe_Lokator || '').indexOf('WIP_Sewing') === 0 ||
        /^WIP/i.test(String(l.Kode_Lokator || '')) ||
        /WIP\s*SEW/i.test(String(l.Nama_Zona || ''))
      );
    });
    const list = all.slice();
    if (!list.some(function (l) { return sameKey(l.Kode_Lokator, 'WIP-SEW'); })) {
      list.unshift({ Kode_Lokator: 'WIP-SEW', Nama_Zona: 'Gudang WIP Sewing', Rak_Baris: 'Area WIP Sewing (Baik)', Tipe_Lokator: 'WIP_Sewing' });
    }
    if (!list.some(function (l) { return sameKey(l.Kode_Lokator, 'WIP-SEW-RJ'); })) {
      list.push({ Kode_Lokator: 'WIP-SEW-RJ', Nama_Zona: 'Gudang WIP Sewing', Rak_Baris: 'Area WIP Sewing (Rijek)', Tipe_Lokator: 'WIP_Sewing_Reject' });
    }
    if (preferKondisi === 'Rijek') {
      return list.sort(function (a, b) {
        const aRj = String(a.Tipe_Lokator) === 'WIP_Sewing_Reject' || /RJ/i.test(a.Kode_Lokator) ? 0 : 1;
        const bRj = String(b.Tipe_Lokator) === 'WIP_Sewing_Reject' || /RJ/i.test(b.Kode_Lokator) ? 0 : 1;
        return aRj - bRj;
      });
    }
    return list;
  }
  function getPoMasterList() {
    return (global.WMSApp.state.masters && global.WMSApp.state.masters.po) || [];
  }
  function findBrandByPo(poNo) {
    const found = getPoMasterList().find(function (p) { return sameKey(p.No_PO_Internal, poNo); });
    return found ? String(found.Brand || '') : '';
  }
  function makeEmptyItem(defaultPo, defaultBrand) {
    return {
      Kode_Barang: '',
      Deskripsi: '',
      No_PO_Internal: defaultPo || '',
      Brand: defaultBrand || '',
      Size: '',
      Qty_Masuk: '',
      Qty_Packinglist: '',
      Kemasan: 'BE',
      Jumlah_Kemasan: '',
      Warna: '',
      Nama_Mandarin: '',
      Remark: 'Bulk',
      Harga_Satuan: ''
    };
  }
  function renderDatalists() {
    const pos = getPoMasterList();
    return `
      <datalist id="wipKomponenList">
        ${KOMPONEN_SUGGESTIONS.map(function (k) { return `<option value="${esc(k)}"></option>`; }).join('')}
      </datalist>
      <datalist id="wipSizeList">
        ${SIZE_SUGGESTIONS.map(function (sz) { return `<option value="${esc(sz)}"></option>`; }).join('')}
      </datalist>
      <datalist id="wipPoList">
        ${pos.map(function (p) { return `<option value="${esc(p.No_PO_Internal)}">${esc(p.Brand)} — ${esc(p.Customer_Style || '')}</option>`; }).join('')}
      </datalist>`;
  }
  function kondisiPill(k) {
    return String(k || 'Baik') === 'Rijek'
      ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-800 border border-red-200">Rijek</span>'
      : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">Baik</span>';
  }
  function kemasanPill(k, jml) {
    const jenis = String(k || 'BE').toUpperCase() === 'PK' ? 'PK' : 'BE';
    const cls = jenis === 'PK' ? 'bg-purple-100 text-purple-800' : 'bg-indigo-100 text-indigo-800';
    const n = Number(jml || 0);
    const label = n > 0 ? (num(n) + ' ' + jenis) : jenis;
    return `<span class="px-1.5 py-0.5 rounded text-[10px] font-mono-data font-bold ${cls}">${label}</span>`;
  }
  function remarkPill(r) {
    return String(r || 'Bulk') === 'Allowance'
      ? '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">Allowance</span>'
      : '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-100 text-sky-800">Bulk</span>';
  }

  // --------------------------------------------------------------------------
  // ENTRY RENDER UTAMA (KPI + SUB-MENU TABS)
  // --------------------------------------------------------------------------
  function render() {
    const wip = getWipState();
    const activeStok = (wip.stok || []).filter(function (s) { return Number(s.Qty_Saldo || 0) > 0; });
    const stokBaik = activeStok.filter(function (s) { return String(s.Kondisi || 'Baik') !== 'Rijek'; });
    const stokRijek = activeStok.filter(function (s) { return String(s.Kondisi || '') === 'Rijek'; });
    const totalBaikQty = stokBaik.reduce(function (a, b) { return a + Number(b.Qty_Saldo || 0); }, 0);
    const totalRijekQty = stokRijek.reduce(function (a, b) { return a + Number(b.Qty_Saldo || 0); }, 0);
    const pendingPlSolo = (wip.plHeaders || []).filter(function (h) { return h.Status_Bongkar !== 'Selesai'; });
    const pendingPlQty = pendingPlSolo.reduce(function (a, b) { return a + Number(b.Total_Qty || 0); }, 0);
    const ymNow = new Date().toISOString().slice(0, 7);
    const keluarBulanIni = (wip.keluar || []).filter(function (k) { return String(k.Tanggal_Keluar || '').slice(0, 7) === ymNow; })
      .reduce(function (a, b) { return a + Number(b.Qty_Keluar || 0); }, 0);
    const totalNilaiSolo = activeStok.reduce(function (a, b) { return a + (Number(b.Qty_Saldo || 0) * Number(b.Harga_Satuan || 0)); }, 0);
    const showPrice = canSeePrice();

    if (!_masukItems.length) _masukItems = [makeEmptyItem()];
    if (!_masukForm.penerima) _masukForm.penerima = getCurrentUserName();
    if (!_keluarForm.penyiap) _keluarForm.penyiap = getCurrentUserName();
    if (!_returFormIn.penerima) _returFormIn.penerima = getCurrentUserName();
    if (!_returFormOut.pengirim) _returFormOut.pengirim = getCurrentUserName();

    const tabs = [
      { id: 'stok', label: 'Stok Gudang WIP', icon: 'warehouse', badge: activeStok.length, badgeCls: 'bg-slate-200 text-slate-800' },
      { id: 'pl_solo', label: 'Packinglist Solo', icon: 'inventory', badge: pendingPlSolo.length, badgeCls: pendingPlSolo.length ? 'bg-secondary-container text-white' : 'bg-slate-200 text-slate-700' },
      { id: 'masuk', label: 'Masuk (Line 1 & 2)', icon: 'receipt_long', badge: (wip.masuk || []).length, badgeCls: 'bg-emerald-100 text-emerald-800' },
      { id: 'keluar', label: 'Keluar (Perakitan)', icon: 'local_shipping', badge: (wip.keluar || []).length, badgeCls: 'bg-sky-100 text-sky-800' },
      { id: 'retur', label: 'Retur WIP', icon: 'assignment_return', badge: (wip.retur || []).length, badgeCls: 'bg-amber-100 text-amber-800' }
    ];

    let bodyHtml = '';
    if (_activeTab === 'stok') bodyHtml = renderTabStok(activeStok);
    else if (_activeTab === 'pl_solo') bodyHtml = renderTabPlSolo();
    else if (_activeTab === 'masuk') bodyHtml = renderTabMasuk();
    else if (_activeTab === 'keluar') bodyHtml = renderTabKeluar(stokBaik);
    else if (_activeTab === 'retur') bodyHtml = renderTabRetur(activeStok);

    const html = `
      <div class="wms-view-enter space-y-4">
        ${renderDatalists()}

        <!-- KPI Ringkasan Gudang WIP Sewing -->
        <div class="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div class="wms-card p-3.5 border-t-4 border-t-primary-container">
            <div class="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-on-surface-variant">
              <span>Stok WIP (Baik)</span>
              <span class="material-symbols-outlined text-[18px] text-primary-container">warehouse</span>
            </div>
            <div class="font-mono-data text-xl lg:text-2xl font-extrabold text-on-surface mt-1">${num(totalBaikQty)} <span class="text-xs font-bold text-slate-500">PCE</span></div>
            <div class="text-[11px] text-emerald-700 font-semibold mt-0.5">${stokBaik.length} Lot di Lokator WIP Sewing</div>
          </div>

          <div class="wms-card p-3.5 border-t-4 border-t-secondary-container">
            <div class="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-on-surface-variant">
              <span>PL Solo Pending</span>
              <span class="material-symbols-outlined text-[18px] text-secondary-container">hourglass_top</span>
            </div>
            <div class="font-mono-data text-xl lg:text-2xl font-extrabold text-on-surface mt-1">${pendingPlSolo.length} <span class="text-xs font-bold text-slate-500">PL</span></div>
            <div class="text-[11px] text-amber-700 font-semibold mt-0.5">${num(pendingPlQty)} PCE menunggu bongkar</div>
          </div>

          <div class="wms-card p-3.5 border-t-4 border-t-semantic-steel-blue">
            <div class="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-on-surface-variant">
              <span>Keluar Bulan Ini</span>
              <span class="material-symbols-outlined text-[18px] text-semantic-steel-blue">local_shipping</span>
            </div>
            <div class="font-mono-data text-xl lg:text-2xl font-extrabold text-on-surface mt-1">${num(keluarBulanIni)} <span class="text-xs font-bold text-slate-500">PCE</span></div>
            <div class="text-[11px] text-sky-700 font-semibold mt-0.5">Ke Perakitan 1, 2, 3, 5, 6</div>
          </div>

          <div class="wms-card p-3.5 border-t-4 border-t-semantic-crimson">
            <div class="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-on-surface-variant">
              <span>Stok WIP Rijek</span>
              <span class="material-symbols-outlined text-[18px] text-semantic-crimson">report_problem</span>
            </div>
            <div class="font-mono-data text-xl lg:text-2xl font-extrabold text-semantic-crimson mt-1">${num(totalRijekQty)} <span class="text-xs font-bold text-red-400">PCE</span></div>
            <div class="text-[11px] text-red-700 font-semibold mt-0.5">${stokRijek.length} Lot siap retur ke Sewing/Solo</div>
          </div>

          <div class="wms-card p-3.5 border-t-4 border-t-semantic-emerald col-span-2 lg:col-span-1">
            <div class="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-on-surface-variant">
              <span>Valuasi WIP Solo</span>
              <span class="material-symbols-outlined text-[18px] text-semantic-emerald">payments</span>
            </div>
            <div class="font-mono-data text-lg lg:text-xl font-extrabold text-emerald-700 mt-1 truncate">
              ${showPrice ? rp(totalNilaiSolo, 'IDR') : '<span class="text-xs text-slate-400 font-sans">Terkunci (Mgr/Own)</span>'}
            </div>
            <div class="text-[11px] text-on-surface-variant mt-0.5">Berdasarkan Harga PL Solo</div>
          </div>
        </div>

        <!-- Sub-Menu Navigasi WIP Sewing -->
        <div class="flex gap-1.5 overflow-x-auto no-scrollbar bg-slate-200/90 p-1.5 rounded-xl border border-border-table">
          ${tabs.map(function (t) {
            const act = _activeTab === t.id;
            return `
              <button onclick="WMSViewsWip.setTab('${t.id}')" class="h-10 px-3.5 rounded-lg text-xs font-bold whitespace-nowrap flex items-center gap-2 transition-all ${act ? 'bg-primary-container text-white shadow-sm' : 'text-on-surface-variant hover:bg-white/70 hover:text-on-surface'}">
                <span class="material-symbols-outlined text-[18px] ${act ? 'text-secondary-container' : ''}">${t.icon}</span>
                <span>${t.label}</span>
                <span class="px-1.5 py-0.5 rounded-full text-[10px] font-mono-data font-bold ${act ? 'bg-secondary-container text-white' : t.badgeCls}">${t.badge}</span>
              </button>`;
          }).join('')}
        </div>

        <!-- Konten Sub-Menu Aktif -->
        ${bodyHtml}
      </div>
    `;
    document.getElementById('mainContent').innerHTML = html;
  }

  function setTab(t) {
    _activeTab = t;
    render();
  }

  // ==========================================================================
  // TAB 1: STOK GUDANG WIP SEWING (BERSATU DARI LINE 1, LINE 2 & PABRIK SOLO)
  // ==========================================================================
  function getFilteredWipStok(allActive) {
    return (allActive || []).filter(function (s) {
      if (_stokFilter.po && String(s.No_PO_Internal || '').toLowerCase().indexOf(_stokFilter.po.trim().toLowerCase()) === -1) return false;
      if (_stokFilter.kondisi && !sameKey(s.Kondisi || 'Baik', _stokFilter.kondisi)) return false;
      if (_stokFilter.kemasan && !sameKey(s.Kemasan, _stokFilter.kemasan)) return false;
      if (_stokFilter.remark && !sameKey(s.Remark, _stokFilter.remark)) return false;
      if (_stokFilter.lokator && !sameKey(s.Kode_Lokator, _stokFilter.lokator)) return false;
      if (_stokFilter.q) {
        const hay = [
          s.ID_WIP_Stok, s.Kode_Lokator, s.Kode_Barang, s.Deskripsi, s.Nama_Mandarin,
          s.No_PO_Internal, s.Brand, s.Size, s.Warna, s.Kemasan, s.Remark, s.No_Packinglist, s.Sumber_Terakhir
        ].join(' ').toLowerCase();
        if (hay.indexOf(_stokFilter.q.toLowerCase()) === -1) return false;
      }
      return true;
    });
  }

  function renderTabStok(allActive) {
    const rows = getFilteredWipStok(allActive);
    const totalPce = rows.reduce(function (a, b) { return a + Number(b.Qty_Saldo || 0); }, 0);
    const loks = Array.from(new Set(allActive.map(function (s) { return s.Kode_Lokator; }))).filter(Boolean);
    const activePos = Array.from(new Set(allActive.map(function (s) { return s.No_PO_Internal; }))).filter(Boolean).sort();
    const showPrice = canSeePrice();

    return `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-sm lg:text-base font-bold text-on-surface">Stok Lokator Gudang WIP Sewing</h2>
            <p class="text-xs text-on-surface-variant">Gabungan stok dari Sewing Line 1, Sewing Line 2, dan Packinglist Pabrik Solo (${rows.length} lot • Total: <strong class="font-mono-data text-on-surface">${num(totalPce)} PCE</strong>)</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button onclick="WMSViewsWip.exportData('stok','xlsx')" class="h-9 px-3 rounded-lg border border-emerald-600 text-emerald-700 hover:bg-emerald-50 font-bold text-xs flex items-center gap-1"><span class="material-symbols-outlined text-[16px]">table_view</span>Excel</button>
            <button onclick="WMSViewsWip.exportData('stok','csv')" class="h-9 px-3 rounded-lg border border-border-structural bg-white hover:bg-slate-50 font-bold text-xs flex items-center gap-1"><span class="material-symbols-outlined text-[16px]">download</span>CSV</button>
            <button onclick="WMSViewsWip.setTab('masuk')" class="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1"><span class="material-symbols-outlined text-[16px]">add_box</span>Terima Line 1/2</button>
            <button onclick="WMSViewsWip.setTab('pl_solo')" class="h-9 px-3.5 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs flex items-center gap-1"><span class="material-symbols-outlined text-[16px]">inventory</span>PL Solo</button>
          </div>
        </div>

        <!-- Filter Bar 0ms -->
        <div class="wms-card p-3 grid grid-cols-2 lg:grid-cols-7 gap-2">
          <input id="wipStokSearch" type="text" value="${esc(_stokFilter.q)}" oninput="WMSViewsWip.setStokFilter('q',this.value)" placeholder="Cari Kode / Komponen / Warna / Mandarin..." class="col-span-2 h-10 rounded-lg border-border-structural text-xs" />
          <div class="relative">
            <input id="wipStokPoSearch" type="text" list="wipStokActivePoList" value="${esc(_stokFilter.po)}" oninput="WMSViewsWip.setStokFilter('po',this.value)" placeholder="Ketik / Pilih PO..." class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs pr-7" />
            <datalist id="wipStokActivePoList">${activePos.map(function (p) { return `<option value="${esc(p)}"></option>`; }).join('')}</datalist>
            ${_stokFilter.po ? `<button type="button" onclick="WMSViewsWip.setStokFilter('po','')" class="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"><span class="material-symbols-outlined text-[15px]">close</span></button>` : ''}
          </div>
          <select onchange="WMSViewsWip.setStokFilter('kondisi',this.value)" class="h-10 rounded-lg border-border-structural text-xs">
            <option value="">Semua Kondisi</option>
            <option value="Baik" ${_stokFilter.kondisi === 'Baik' ? 'selected' : ''}>Baik (Siap Perakitan)</option>
            <option value="Rijek" ${_stokFilter.kondisi === 'Rijek' ? 'selected' : ''}>Rijek (Retur)</option>
          </select>
          <select onchange="WMSViewsWip.setStokFilter('kemasan',this.value)" class="h-10 rounded-lg border-border-structural text-xs">
            <option value="">Semua Kemasan</option>
            <option value="BE" ${_stokFilter.kemasan === 'BE' ? 'selected' : ''}>Kemasan BE</option>
            <option value="PK" ${_stokFilter.kemasan === 'PK' ? 'selected' : ''}>Kemasan PK</option>
          </select>
          <select onchange="WMSViewsWip.setStokFilter('remark',this.value)" class="h-10 rounded-lg border-border-structural text-xs">
            <option value="">Semua Remark</option>
            <option value="Bulk" ${_stokFilter.remark === 'Bulk' ? 'selected' : ''}>Bulk</option>
            <option value="Allowance" ${_stokFilter.remark === 'Allowance' ? 'selected' : ''}>Allowance</option>
          </select>
          <select onchange="WMSViewsWip.setStokFilter('lokator',this.value)" class="h-10 rounded-lg border-border-structural font-mono-data text-xs">
            <option value="">Semua Lokator WIP</option>
            ${loks.map(function (l) { return `<option value="${esc(l)}" ${_stokFilter.lokator === l ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}
          </select>
        </div>

        <!-- Mobile Cards -->
        <div class="grid grid-cols-1 gap-3 md:hidden">
          ${rows.map(function (s) {
            return `
              <div class="wms-card p-4 space-y-2">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-1.5">
                    <span class="font-mono-data font-bold text-xs">${esc(s.Kode_Lokator)}</span>
                    ${kondisiPill(s.Kondisi)}
                    ${kemasanPill(s.Kemasan, s.Jumlah_Kemasan)}
                    ${remarkPill(s.Remark)}
                  </div>
                  <span class="font-mono-data font-extrabold text-sm text-emerald-700">${num(s.Qty_Saldo)} PCE</span>
                </div>
                <div class="text-xs">
                  <div class="font-mono-data font-bold">${esc(s.Kode_Barang)} — <span class="font-sans text-on-surface">${esc(s.Deskripsi)}</span></div>
                  <div class="text-[11px] text-on-surface-variant mt-0.5">PO: <strong class="font-mono-data">${esc(s.No_PO_Internal || '-')}</strong> • ${esc(s.Brand || '-')} • Size: <strong class="font-mono-data">${esc(s.Size || '-')}</strong> • Warna: <strong>${esc(s.Warna || '-')}</strong></div>
                  ${s.Nama_Mandarin ? `<div class="text-[11px] text-slate-500">中文: ${esc(s.Nama_Mandarin)}</div>` : ''}
                  <div class="text-[11px] text-slate-500 mt-0.5">Sumber terakhir: ${esc(s.Sumber_Terakhir || '-')} ${s.No_Packinglist && s.No_Packinglist !== '-' ? '• Ref: ' + esc(s.No_Packinglist) : ''} ${showPrice && Number(s.Harga_Satuan || 0) > 0 ? '• ' + rp(s.Harga_Satuan, s.Mata_Uang) : ''}</div>
                </div>
                <div class="grid ${isOwner() ? 'grid-cols-4' : 'grid-cols-3'} gap-1.5 pt-1">
                  <button onclick="WMSViewsWip.printLotBarcode('${esc(s.ID_WIP_Stok)}')" class="h-9 rounded-lg border border-border-structural text-[11px] font-bold flex items-center justify-center gap-1"><span class="material-symbols-outlined text-[15px]">barcode</span>Label</button>
                  <button onclick="WMSViewsWip.quickKeluarLot('${esc(s.ID_WIP_Stok)}')" class="h-9 rounded-lg bg-secondary-container text-white text-[11px] font-bold" ${s.Kondisi === 'Rijek' ? 'disabled style="opacity:.45"' : ''}>Keluar</button>
                  <button onclick="WMSViewsWip.quickReturOutLot('${esc(s.ID_WIP_Stok)}')" class="h-9 rounded-lg bg-primary-container text-white text-[11px] font-bold">Retur</button>
                  ${isOwner() ? `<button onclick="WMSViewsWip.openEditStokModal('${esc(s.ID_WIP_Stok)}')" class="h-9 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-bold">Edit</button>` : ''}
                </div>
              </div>`;
          }).join('') || '<div class="wms-card p-8 text-center text-xs text-slate-400">Belum ada stok di Gudang WIP Sewing sesuai filter.</div>'}
        </div>

        <!-- Desktop Dense Table -->
        <div class="hidden md:block wms-card overflow-x-auto">
          <table class="wms-table w-full text-left text-xs">
            <thead>
              <tr>
                <th class="px-3 py-3">Lokator &amp; Kondisi</th>
                <th class="px-3 py-3">Kode Barang &amp; Komponen</th>
                <th class="px-3 py-3">PO Internal / Brand</th>
                <th class="px-3 py-3">Size / Warna &amp; Mandarin</th>
                <th class="px-3 py-3">Kemasan / Remark</th>
                <th class="px-3 py-3">Sumber / Ref PL</th>
                <th class="px-3 py-3 text-right">Saldo (PCE)</th>
                ${showPrice ? '<th class="px-3 py-3 text-right">Harga Solo</th>' : ''}
                <th class="px-3 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map(function (s) {
                return `
                  <tr>
                    <td class="px-3 py-2.5 whitespace-nowrap">
                      <div class="font-mono-data font-bold">${esc(s.Kode_Lokator)}</div>
                      <div class="mt-0.5">${kondisiPill(s.Kondisi)}</div>
                    </td>
                    <td class="px-3 py-2.5">
                      <div class="font-mono-data font-bold text-on-surface">${esc(s.Kode_Barang)}</div>
                      <div class="font-semibold text-on-surface-variant">${esc(s.Deskripsi)}</div>
                    </td>
                    <td class="px-3 py-2.5 whitespace-nowrap">
                      <div class="font-mono-data font-bold">${esc(s.No_PO_Internal || '-')}</div>
                      <div class="text-[11px] text-on-surface-variant">${esc(s.Brand || '-')}</div>
                    </td>
                    <td class="px-3 py-2.5">
                      <div class="font-bold"><span class="px-1.5 py-0.5 rounded bg-slate-100 font-mono-data text-[10px] mr-1">${esc(s.Size || '-')}</span>${esc(s.Warna || '-')}</div>
                      <div class="text-[11px] text-slate-500">${esc(s.Nama_Mandarin || '-')}</div>
                    </td>
                    <td class="px-3 py-2.5 whitespace-nowrap space-x-1">
                      ${kemasanPill(s.Kemasan, s.Jumlah_Kemasan)}
                      ${remarkPill(s.Remark)}
                    </td>
                    <td class="px-3 py-2.5">
                      <div class="text-[11px] font-semibold">${esc(s.Sumber_Terakhir || '-')}</div>
                      <div class="font-mono-data text-[10px] text-slate-500">${esc(s.No_Packinglist || '-')}</div>
                    </td>
                    <td class="px-3 py-2.5 font-mono-data text-right font-extrabold text-emerald-700 whitespace-nowrap">${num(s.Qty_Saldo)} PCE</td>
                    ${showPrice ? `<td class="px-3 py-2.5 font-mono-data text-right whitespace-nowrap">${Number(s.Harga_Satuan || 0) > 0 ? rp(s.Harga_Satuan, s.Mata_Uang) : '<span class="text-slate-400">-</span>'}</td>` : ''}
                    <td class="px-3 py-2.5 text-right whitespace-nowrap space-x-1">
                      <button onclick="WMSViewsWip.printLotBarcode('${esc(s.ID_WIP_Stok)}')" title="Cetak Barcode Lot" class="h-8 px-2 rounded-lg border border-border-structural hover:bg-orange-50 text-[11px] font-bold"><span class="material-symbols-outlined text-[16px]">barcode</span></button>
                      ${s.Kondisi !== 'Rijek' ? `<button onclick="WMSViewsWip.quickKeluarLot('${esc(s.ID_WIP_Stok)}')" class="h-8 px-2.5 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white text-[11px] font-bold">Keluar</button>` : ''}
                      <button onclick="WMSViewsWip.quickReturOutLot('${esc(s.ID_WIP_Stok)}')" class="h-8 px-2.5 rounded-lg bg-primary-container hover:bg-inverse-surface text-white text-[11px] font-bold">Retur</button>
                      ${isOwner() ? `<button onclick="WMSViewsWip.openEditStokModal('${esc(s.ID_WIP_Stok)}')" class="h-8 px-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 hover:bg-amber-100 text-[11px] font-bold">Edit</button>` : ''}
                    </td>
                  </tr>`;
              }).join('') || `<tr><td colspan="${showPrice ? 9 : 8}" class="px-4 py-8 text-center text-slate-400">Belum ada stok di Gudang WIP Sewing sesuai filter.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function setStokFilter(k, v) {
    _stokFilter[k] = v;
    render();
    if (k === 'q' || k === 'po') {
      const el = document.getElementById(k === 'q' ? 'wipStokSearch' : 'wipStokPoSearch');
      if (el) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} }
    }
  }

  function printLotBarcode(lotId) {
    const lot = (getWipState().stok || []).find(function (s) { return sameKey(s.ID_WIP_Stok, lotId); });
    if (!lot || !global.StrukUI) return;
    global.StrukUI.cetakLabelLot({
      ID_Stok: lot.ID_WIP_Stok,
      Kode_Lokator: lot.Kode_Lokator,
      Tipe_Lokator: lot.Kondisi === 'Rijek' ? 'WIP Rijek' : 'WIP Sewing',
      No_PO_Internal: lot.No_PO_Internal,
      No_Packinglist: lot.No_Packinglist || '-',
      Brand: lot.Brand,
      Kode_Barang: lot.Kode_Barang,
      Deskripsi: lot.Deskripsi + (lot.Nama_Mandarin ? ' / ' + lot.Nama_Mandarin : ''),
      Ukuran: 'Size ' + (lot.Size || '-') + ' • ' + (Number(lot.Jumlah_Kemasan || 0) > 0 ? num(lot.Jumlah_Kemasan) + ' ' : '') + (lot.Kemasan || 'BE') + ' (' + (lot.Remark || 'Bulk') + ')',
      Warna: lot.Warna,
      Qty_Saldo: lot.Qty_Saldo,
      Satuan: 'PCE'
    });
  }

  function quickKeluarLot(lotId) {
    const lot = (getWipState().stok || []).find(function (s) { return sameKey(s.ID_WIP_Stok, lotId); });
    if (!lot) return;
    addLotToKeluarCart(lot.ID_WIP_Stok);
    _activeTab = 'keluar';
    _keluarSub = 'form';
    render();
  }

  function quickReturOutLot(lotId) {
    _activeTab = 'retur';
    _returSub = 'form';
    _returArah = 'WIP_Ke_Sewing';
    _returFormOut.idStok = lotId;
    render();
  }

  // ==========================================================================
  // TAB 2: PACKINGLIST SOLO (KEDATANGAN PABRIK SOLO -> BERSATU DI GUDANG WIP)
  // ==========================================================================
  function renderTabPlSolo() {
    const wip = getWipState();
    const showPrice = canSeePrice();
    const owner = isOwner();

    const filtered = (wip.plHeaders || []).filter(function (h) {
      if (_plFilter.status && h.Status_Bongkar !== _plFilter.status) return false;
      if (_plFilter.q) {
        const hay = [h.No_Packinglist, h.No_PO_Internal, h.Catatan, h.Created_By].join(' ').toLowerCase();
        if (hay.indexOf(_plFilter.q.toLowerCase()) === -1) return false;
      }
      return true;
    });

    const pending = filtered.filter(function (h) { return h.Status_Bongkar !== 'Selesai'; });
    const done = filtered.filter(function (h) { return h.Status_Bongkar === 'Selesai'; });

    function renderPlRows(items, isDone) {
      if (!items.length) {
        return `<tr><td colspan="${showPrice ? 8 : 7}" class="px-4 py-7 text-center text-slate-400 text-xs">${isDone ? 'Belum ada Packinglist Solo yang selesai diterima.' : 'Semua Packinglist Solo sudah selesai dibongkar & bersatu di Gudang WIP Sewing.'}</td></tr>`;
      }
      return items.map(function (h) {
        const stPill = h.Status_Bongkar === 'Selesai'
          ? 'bg-emerald-100 text-emerald-800'
          : (h.Status_Bongkar === 'Parsial' ? 'bg-amber-100 text-amber-800' : 'bg-orange-100 text-orange-800');
        return `
          <tr>
            <td class="px-3 py-2.5">
              <div class="font-mono-data font-bold text-on-surface">${esc(h.No_Packinglist)}</div>
              <div class="text-[10px] text-indigo-700 font-bold">Pabrik Solo</div>
            </td>
            <td class="px-3 py-2.5 font-mono-data">${esc(String(h.Tgl_Packinglist || '').slice(0, 10))}</td>
            <td class="px-3 py-2.5 font-mono-data font-bold">${esc(h.No_PO_Internal || '-')}</td>
            <td class="px-3 py-2.5 font-mono-data text-right">${num(h.Total_Item)} item</td>
            <td class="px-3 py-2.5 font-mono-data text-right font-bold">${num(h.Total_Qty)} PCE</td>
            ${showPrice ? `<td class="px-3 py-2.5 font-mono-data text-right font-bold text-emerald-700">${rp(h.Total_Nilai, h.Mata_Uang)}</td>` : ''}
            <td class="px-3 py-2.5"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${stPill}">${esc(h.Status_Bongkar)}</span></td>
            <td class="px-3 py-2.5 text-right whitespace-nowrap space-x-1">
              ${!isDone ? `<button onclick="WMSViewsWip.openValidatePlSolo('${esc(h.No_Packinglist)}')" class="h-8 px-3 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white text-[11px] font-bold">Validasi Masuk WIP</button>` : ''}
              <button onclick="WMSViewsWip.openPlSoloDetail('${esc(h.No_Packinglist)}')" class="h-8 px-2.5 rounded-lg border border-border-structural hover:bg-slate-50 text-[11px] font-bold">Detail</button>
              ${owner ? `<button onclick="WMSViewsWip.openPlSoloFormModal('${esc(h.No_Packinglist)}')" class="h-8 px-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 hover:bg-amber-100 text-[11px] font-bold">Edit</button>` : ''}
            </td>
          </tr>`;
      }).join('');
    }

    return `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-sm lg:text-base font-bold text-on-surface">Packinglist Khusus Pabrik Solo</h2>
            <p class="text-xs text-on-surface-variant">Wajib Nomor Packinglist &amp; Harga Satuan. Setelah divalidasi bongkar, stok otomatis <strong>bersatu di Lokator Gudang WIP Sewing</strong>.</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button onclick="WMSViewsWip.downloadPlSoloTemplate('xlsx')" class="h-10 px-3 rounded-lg border border-emerald-600 text-emerald-700 hover:bg-emerald-50 font-bold text-xs flex items-center gap-1"><span class="material-symbols-outlined text-[16px]">description</span>Template Excel</button>
            <button onclick="WMSViewsWip.openPlSoloUploadModal()" class="h-10 px-4 rounded-lg bg-primary-container hover:bg-inverse-surface text-white font-bold text-xs flex items-center gap-1.5 shadow-sm"><span class="material-symbols-outlined text-[18px]">upload_file</span>Upload Excel PL Solo</button>
            <button onclick="WMSViewsWip.openPlSoloFormModal(null)" class="h-10 px-4 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs flex items-center gap-1.5 shadow-sm"><span class="material-symbols-outlined text-[18px]">add_circle</span>Input Packinglist Solo Baru</button>
          </div>
        </div>

        <div class="wms-card p-3 flex flex-wrap gap-2">
          <input id="wipPlSearch" type="text" value="${esc(_plFilter.q)}" oninput="WMSViewsWip.setPlFilter('q',this.value)" placeholder="Cari No. Packinglist Solo / PO Internal / Catatan..." class="flex-1 min-w-[200px] h-10 rounded-lg border-border-structural text-xs" />
          <select onchange="WMSViewsWip.setPlFilter('status',this.value)" class="h-10 rounded-lg border-border-structural text-xs">
            <option value="">Semua Status</option>
            <option value="Menunggu Bongkar" ${_plFilter.status === 'Menunggu Bongkar' ? 'selected' : ''}>Menunggu Bongkar</option>
            <option value="Parsial" ${_plFilter.status === 'Parsial' ? 'selected' : ''}>Parsial</option>
            <option value="Selesai" ${_plFilter.status === 'Selesai' ? 'selected' : ''}>Selesai</option>
          </select>
        </div>

        <!-- Antrean Menunggu Bongkar -->
        <div class="wms-card overflow-hidden">
          <div class="px-4 py-3 bg-primary-container text-white flex items-center justify-between">
            <div>
              <div class="text-xs font-bold uppercase tracking-wider">Antrean Packinglist Solo — Menunggu Validasi Masuk WIP (${pending.length})</div>
              <div class="text-[11px] text-slate-300">Klik "Validasi Masuk WIP" saat barang dari Pabrik Solo tiba untuk menyatukan stok ke Lokator WIP Sewing</div>
            </div>
          </div>
          <div class="overflow-x-auto">
            <table class="wms-table w-full text-left text-xs">
              <thead>
                <tr>
                  <th class="px-3 py-2.5">No. Packinglist</th>
                  <th class="px-3 py-2.5">Tanggal</th>
                  <th class="px-3 py-2.5">PO Internal</th>
                  <th class="px-3 py-2.5 text-right">Item</th>
                  <th class="px-3 py-2.5 text-right">Total Qty</th>
                  ${showPrice ? '<th class="px-3 py-2.5 text-right">Total Nilai</th>' : ''}
                  <th class="px-3 py-2.5">Status</th>
                  <th class="px-3 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>${renderPlRows(pending, false)}</tbody>
            </table>
          </div>
        </div>

        <!-- Sudah Selesai Diterima -->
        <div class="wms-card overflow-hidden">
          <div class="px-4 py-3 bg-slate-100 border-b border-border-table flex items-center justify-between">
            <div class="text-xs font-bold text-on-surface">Riwayat Packinglist Solo Selesai Diterima (${done.length})</div>
            <button onclick="WMSViewsWip.togglePlDone()" class="text-xs font-bold text-primary-container hover:underline">${_plDoneCollapsed ? 'Tampilkan' : 'Sembunyikan'}</button>
          </div>
          ${!_plDoneCollapsed ? `
          <div class="overflow-x-auto">
            <table class="wms-table w-full text-left text-xs">
              <thead>
                <tr>
                  <th class="px-3 py-2.5">No. Packinglist</th>
                  <th class="px-3 py-2.5">Tanggal</th>
                  <th class="px-3 py-2.5">PO Internal</th>
                  <th class="px-3 py-2.5 text-right">Item</th>
                  <th class="px-3 py-2.5 text-right">Total Qty</th>
                  ${showPrice ? '<th class="px-3 py-2.5 text-right">Total Nilai</th>' : ''}
                  <th class="px-3 py-2.5">Status</th>
                  <th class="px-3 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>${renderPlRows(done, true)}</tbody>
            </table>
          </div>` : ''}
        </div>
      </div>`;
  }

  function setPlFilter(k, v) {
    _plFilter[k] = v;
    render();
    if (k === 'q') {
      const el = document.getElementById('wipPlSearch');
      if (el) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} }
    }
  }
  function togglePlDone() { _plDoneCollapsed = !_plDoneCollapsed; render(); }

  function openPlSoloFormModal(editNoPl) {
    const wip = getWipState();
    _plEditingNo = editNoPl || null;
    let hdr = {
      No_Packinglist: '',
      Tgl_Packinglist: new Date().toISOString().slice(0, 10),
      Tgl_Estimasi: new Date().toISOString().slice(0, 10),
      No_PO_Internal: '',
      Mata_Uang: 'IDR',
      Catatan: ''
    };
    if (editNoPl) {
      const foundHdr = (wip.plHeaders || []).find(function (h) { return sameKey(h.No_Packinglist, editNoPl); });
      if (foundHdr) hdr = Object.assign({}, foundHdr);
      _plFormItems = (wip.plDetails || []).filter(function (d) { return sameKey(d.No_Packinglist, editNoPl); }).map(function (d) {
        return Object.assign({}, d);
      });
    } else {
      _plFormItems = [makeEmptyItem()];
    }

    global.WMSApp.openModal(`
      <div class="px-5 py-4 bg-primary-container text-white flex items-center justify-between shrink-0">
        <div>
          <h3 class="font-bold text-sm">${editNoPl ? 'Edit Packinglist Solo (Owner): ' + esc(editNoPl) : 'Input Packinglist WIP Sewing — Pabrik Solo'}</h3>
          <p class="text-[11px] text-slate-300">Wajib Nomor Packinglist &amp; Harga Satuan per komponen. Satuan: PCE, Kemasan: BE/PK.</p>
        </div>
        <button onclick="WMSApp.closeModal()" class="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center"><span class="material-symbols-outlined">close</span></button>
      </div>
      <form onsubmit="WMSViewsWip.submitPlSoloForm(event)" class="p-5 overflow-y-auto space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div>
            <label class="block text-[11px] font-bold mb-1">Nomor Packinglist Solo *</label>
            <input id="wipPlNo" required ${editNoPl ? 'readonly' : ''} value="${esc(hdr.No_Packinglist)}" placeholder="PL-SOLO-2026-012" class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs ${editNoPl ? 'bg-slate-100' : ''}" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Tanggal Packinglist</label>
            <input id="wipPlTgl" type="date" value="${esc(String(hdr.Tgl_Packinglist || '').slice(0, 10))}" class="w-full h-10 rounded-lg border-border-structural text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">PO Internal (Default)</label>
            <input id="wipPlPo" list="wipPoList" value="${esc(hdr.No_PO_Internal)}" onchange="WMSViewsWip.onPlHeaderPoChange(this.value)" placeholder="QH-2610118" class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Mata Uang</label>
            <select id="wipPlCurr" class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs">
              <option value="IDR" ${hdr.Mata_Uang === 'IDR' ? 'selected' : ''}>IDR (Rp)</option>
              <option value="USD" ${hdr.Mata_Uang === 'USD' ? 'selected' : ''}>USD ($)</option>
              <option value="RMB" ${hdr.Mata_Uang === 'RMB' ? 'selected' : ''}>RMB (¥)</option>
            </select>
          </div>
        </div>
        <div>
          <label class="block text-[11px] font-bold mb-1">Catatan Pengiriman Pabrik Solo</label>
          <input id="wipPlNote" value="${esc(hdr.Catatan)}" placeholder="Misal: Truk Solo batch sore / Surat jalan..." class="w-full h-9 rounded-lg border-border-structural text-xs" />
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border-table">
          <div class="text-xs font-bold text-on-surface">Daftar Komponen WIP Sewing (Wajib Harga Satuan)</div>
          <div class="flex flex-wrap gap-1.5">
            <label class="h-8 px-3 rounded-lg border border-sky-600 text-sky-700 hover:bg-sky-50 font-bold text-[11px] flex items-center gap-1 cursor-pointer">
              <span class="material-symbols-outlined text-[15px]">upload_file</span>Upload Excel/CSV
              <input type="file" accept=".xlsx,.xls,.csv" onchange="WMSViewsWip.handlePlSoloUpload(event)" class="hidden" />
            </label>
            <button type="button" onclick="WMSViewsWip.downloadPlSoloTemplate('xlsx')" class="h-8 px-2.5 rounded-lg border border-border-structural hover:bg-slate-50 font-bold text-[11px]">Template .xlsx</button>
            <button type="button" onclick="WMSViewsWip.addPlFormRow()" class="h-8 px-3 rounded-lg bg-primary-container text-white font-bold text-[11px]">+ Tambah Item</button>
          </div>
        </div>

        <div id="wipPlRowsBox" class="overflow-x-auto border border-border-table rounded-xl"></div>

        <div class="flex items-center justify-between pt-3 border-t border-border-table">
          <div id="wipPlGrandTotal" class="text-xs font-mono-data font-bold text-emerald-700"></div>
          <div class="flex gap-2">
            <button type="button" onclick="WMSApp.closeModal()" class="h-10 px-4 rounded-lg border border-border-structural text-xs font-bold">Batal</button>
            <button id="btnSavePlSolo" type="submit" class="h-10 px-5 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs">${editNoPl ? 'Simpan Perubahan PL Solo' : 'Simpan Packinglist Solo'}</button>
          </div>
        </div>
      </form>
    `, 'max-w-6xl');

    renderPlFormRows();
  }

  function onPlHeaderPoChange(poVal) {
    const br = findBrandByPo(poVal);
    _plFormItems.forEach(function (it) {
      if (!it.No_PO_Internal) it.No_PO_Internal = poVal;
      if (!it.Brand && br) it.Brand = br;
    });
    renderPlFormRows();
  }

  function addPlFormRow() {
    const poEl = document.getElementById('wipPlPo');
    const last = _plFormItems[_plFormItems.length - 1] || {};
    const po = last.No_PO_Internal || (poEl ? poEl.value.trim() : '');
    const br = last.Brand || findBrandByPo(po);
    _plFormItems.push(makeEmptyItem(po, br));
    renderPlFormRows();
  }

  function removePlFormRow(idx) {
    if (_plFormItems.length <= 1) return;
    _plFormItems.splice(idx, 1);
    renderPlFormRows();
  }

  function updatePlFormCell(idx, key, val) {
    if (!_plFormItems[idx]) return;
    _plFormItems[idx][key] = val;
    if (key === 'No_PO_Internal') {
      const br = findBrandByPo(val);
      if (br && !_plFormItems[idx].Brand) {
        _plFormItems[idx].Brand = br;
        renderPlFormRows();
        return;
      }
    }
    if (key === 'Qty_Packinglist' || key === 'Harga_Satuan') {
      updatePlFormTotals();
    }
  }

  function updatePlFormTotals() {
    let tQty = 0, tVal = 0;
    _plFormItems.forEach(function (it, idx) {
      const q = Number(it.Qty_Packinglist || 0);
      const p = Number(it.Harga_Satuan || 0);
      tQty += q;
      tVal += q * p;
      const subEl = document.getElementById('wipPlSub_' + idx);
      if (subEl) subEl.textContent = num(q * p);
    });
    const totEl = document.getElementById('wipPlGrandTotal');
    const curr = (document.getElementById('wipPlCurr') && document.getElementById('wipPlCurr').value) || 'IDR';
    if (totEl) totEl.textContent = 'Total: ' + num(tQty) + ' PCE • Nilai: ' + rp(tVal, curr);
  }

  function renderPlFormRows() {
    const box = document.getElementById('wipPlRowsBox');
    if (!box) return;
    box.innerHTML = `
      <table class="wms-table w-full text-left text-[11px]">
        <thead>
          <tr>
            <th class="px-2 py-2">Kode Barang *</th>
            <th class="px-2 py-2">Deskripsi Komponen *</th>
            <th class="px-2 py-2">PO Internal</th>
            <th class="px-2 py-2">Brand</th>
            <th class="px-2 py-2 w-20">Size *</th>
            <th class="px-2 py-2">Warna</th>
            <th class="px-2 py-2">Nama Mandarin</th>
            <th class="px-2 py-2 w-24">Jns Kemasan</th>
            <th class="px-2 py-2 w-24">Jml Kemasan</th>
            <th class="px-2 py-2 w-28">Remark</th>
            <th class="px-2 py-2 w-24">QTY (PCE) *</th>
            <th class="px-2 py-2 w-28">Harga Satuan *</th>
            <th class="px-2 py-2 text-right">Subtotal</th>
            <th class="px-2 py-2 w-8"></th>
          </tr>
        </thead>
        <tbody>
          ${_plFormItems.map(function (it, idx) {
            const sub = Number(it.Qty_Packinglist || 0) * Number(it.Harga_Satuan || 0);
            return `
              <tr>
                <td class="p-1.5"><input required value="${esc(it.Kode_Barang)}" oninput="WMSViewsWip.updatePlFormCell(${idx},'Kode_Barang',this.value)" placeholder="WIP-BA-001" class="w-28 h-8 rounded border-border-structural font-mono-data text-[11px]" /></td>
                <td class="p-1.5"><input required list="wipKomponenList" value="${esc(it.Deskripsi)}" oninput="WMSViewsWip.updatePlFormCell(${idx},'Deskripsi',this.value)" placeholder="Body Atas / Sensowei" class="w-36 h-8 rounded border-border-structural text-[11px]" /></td>
                <td class="p-1.5"><input list="wipPoList" value="${esc(it.No_PO_Internal)}" onchange="WMSViewsWip.updatePlFormCell(${idx},'No_PO_Internal',this.value)" placeholder="PO Internal" class="w-28 h-8 rounded border-border-structural font-mono-data text-[11px]" /></td>
                <td class="p-1.5"><input value="${esc(it.Brand)}" oninput="WMSViewsWip.updatePlFormCell(${idx},'Brand',this.value)" placeholder="Brand" class="w-24 h-8 rounded border-border-structural text-[11px]" /></td>
                <td class="p-1.5"><input required list="wipSizeList" value="${esc(it.Size)}" oninput="WMSViewsWip.updatePlFormCell(${idx},'Size',this.value)" placeholder='20" / 24"' class="w-20 h-8 rounded border-border-structural font-mono-data font-bold text-[11px]" /></td>
                <td class="p-1.5"><input value="${esc(it.Warna)}" oninput="WMSViewsWip.updatePlFormCell(${idx},'Warna',this.value)" placeholder="Warna" class="w-24 h-8 rounded border-border-structural text-[11px]" /></td>
                <td class="p-1.5"><input value="${esc(it.Nama_Mandarin)}" oninput="WMSViewsWip.updatePlFormCell(${idx},'Nama_Mandarin',this.value)" placeholder="中文名" class="w-24 h-8 rounded border-border-structural text-[11px]" /></td>
                <td class="p-1.5">
                  <select onchange="WMSViewsWip.updatePlFormCell(${idx},'Kemasan',this.value)" class="w-20 h-8 py-0 pl-2 pr-6 rounded border-border-structural font-mono-data font-bold text-[11px]">
                    <option value="BE" ${it.Kemasan !== 'PK' ? 'selected' : ''}>BE</option>
                    <option value="PK" ${it.Kemasan === 'PK' ? 'selected' : ''}>PK</option>
                  </select>
                </td>
                <td class="p-1.5"><input type="number" min="0" step="any" value="${esc(it.Jumlah_Kemasan)}" oninput="WMSViewsWip.updatePlFormCell(${idx},'Jumlah_Kemasan',this.value)" placeholder="0" class="w-20 h-8 rounded border-border-structural font-mono-data text-[11px]" /></td>
                <td class="p-1.5">
                  <select onchange="WMSViewsWip.updatePlFormCell(${idx},'Remark',this.value)" class="w-28 h-8 py-0 pl-2 pr-6 rounded border-border-structural text-[11px]">
                    <option value="Bulk" ${it.Remark !== 'Allowance' ? 'selected' : ''}>Bulk</option>
                    <option value="Allowance" ${it.Remark === 'Allowance' ? 'selected' : ''}>Allowance</option>
                  </select>
                </td>
                <td class="p-1.5"><input required type="number" min="1" step="any" value="${esc(it.Qty_Packinglist)}" oninput="WMSViewsWip.updatePlFormCell(${idx},'Qty_Packinglist',this.value)" placeholder="0" class="w-20 h-8 rounded border-border-structural font-mono-data font-bold text-[11px]" /></td>
                <td class="p-1.5"><input required type="number" min="1" step="any" value="${esc(it.Harga_Satuan)}" oninput="WMSViewsWip.updatePlFormCell(${idx},'Harga_Satuan',this.value)" placeholder="Harga *" class="w-24 h-8 rounded border-amber-400 bg-amber-50/40 font-mono-data font-bold text-[11px]" /></td>
                <td id="wipPlSub_${idx}" class="px-2 py-1.5 font-mono-data text-right font-bold text-slate-700">${num(sub)}</td>
                <td class="p-1 text-center"><button type="button" onclick="WMSViewsWip.removePlFormRow(${idx})" class="text-slate-400 hover:text-red-600"><span class="material-symbols-outlined text-[16px]">delete</span></button></td>
              </tr>`;
          }).join('')}
        </tbody>
      </table>`;
    updatePlFormTotals();
  }

  async function submitPlSoloForm(e) {
    e.preventDefault();
    const noPl = document.getElementById('wipPlNo').value.trim();
    if (!noPl) { global.WMSApp.toast('Nomor Packinglist Solo wajib diisi.', 'warning'); return; }
    for (let i = 0; i < _plFormItems.length; i++) {
      const it = _plFormItems[i];
      if (!String(it.Kode_Barang || '').trim() || !String(it.Deskripsi || '').trim()) {
        global.WMSApp.toast('Baris #' + (i + 1) + ': Kode Barang & Deskripsi komponen wajib diisi.', 'warning');
        return;
      }
      if (!String(it.Size || '').trim()) {
        global.WMSApp.toast('Baris #' + (i + 1) + ': Size wajib diisi.', 'warning');
        return;
      }
      if (Number(it.Qty_Packinglist || 0) <= 0) {
        global.WMSApp.toast('Baris #' + (i + 1) + ': QTY (PCE) harus lebih dari 0.', 'warning');
        return;
      }
      if (Number(it.Harga_Satuan || 0) <= 0) {
        global.WMSApp.toast('Baris #' + (i + 1) + ': Harga Satuan wajib diisi (> 0) untuk Packinglist Solo.', 'warning');
        return;
      }
    }

    const btn = document.getElementById('btnSavePlSolo');
    if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }
    const payload = {
      header: {
        No_Packinglist: noPl,
        Tgl_Packinglist: document.getElementById('wipPlTgl').value,
        No_PO_Internal: document.getElementById('wipPlPo').value.trim(),
        Mata_Uang: document.getElementById('wipPlCurr').value,
        Catatan: document.getElementById('wipPlNote').value.trim()
      },
      items: _plFormItems
    };
    const action = _plEditingNo ? 'wip.plSolo.update' : 'wip.plSolo.save';
    const res = await global.WMSApi.call(action, payload);
    if (!res.success) {
      global.WMSApp.toast(res.message || 'Gagal menyimpan Packinglist Solo.', 'error');
      if (btn) { btn.disabled = false; btn.textContent = 'Simpan Packinglist Solo'; }
      return;
    }
    global.WMSApp.closeModal();
    const wip = getWipState();
    if (!_plEditingNo && res.data && res.data.header) {
      wip.plHeaders.unshift(res.data.header);
      if (Array.isArray(res.data.details)) wip.plDetails = wip.plDetails.concat(res.data.details);
    }
    global.WMSApp.toast(res.message, 'success');
    render();
    syncWipSilent();
  }

  function parseExcelNum(v) {
    if (typeof v === 'number') return isNaN(v) ? 0 : v;
    let s = String(v === undefined || v === null ? '' : v).trim();
    if (!s) return 0;
    s = s.replace(/Rp|IDR|USD|RMB|CNY|\$|¥|\s/gi, '');
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) {
      s = s.replace(/,/g, '');
    } else {
      s = s.replace(',', '.');
    }
    const n = Number(s);
    return isNaN(n) ? 0 : n;
  }

  function parseExcelDate(v) {
    if (!v && v !== 0) return '';
    if (typeof v === 'number' && v > 25000 && v < 80000) {
      const dt = new Date(Math.round((v - 25569) * 86400 * 1000));
      if (!isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
    }
    const s = String(v).trim();
    const mIso = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/);
    if (mIso) return mIso[1] + '-' + mIso[2].padStart(2, '0') + '-' + mIso[3].padStart(2, '0');
    const mDmy = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})/);
    if (mDmy) return mDmy[3] + '-' + mDmy[2].padStart(2, '0') + '-' + mDmy[1].padStart(2, '0');
    return '';
  }

  function parsePlSoloWorkbookRows(rows) {
    const pick = function (obj, keys) {
      const objKeys = Object.keys(obj);
      for (let i = 0; i < keys.length; i++) {
        const target = keys[i].toLowerCase().replace(/[^a-z0-9]/g, '');
        const found = objKeys.find(function (k) { return k.toLowerCase().replace(/[^a-z0-9]/g, '') === target; });
        if (found !== undefined && obj[found] !== '' && obj[found] !== null && obj[found] !== undefined) return obj[found];
      }
      return '';
    };
    return rows.map(function (r) {
      const noPl = String(pick(r, ['No_Packinglist', 'No Packinglist', 'Nomor Packinglist', 'Packinglist', 'No PL', 'No_PL'])).trim();
      const tglPl = parseExcelDate(pick(r, ['Tanggal_PL', 'Tgl_Packinglist', 'Tanggal Packinglist', 'Tanggal', 'Date']));
      const curr = String(pick(r, ['Mata_Uang', 'Mata Uang', 'Currency']) || 'IDR').trim().toUpperCase();
      const catatan = String(pick(r, ['Catatan', 'Note', 'Notes'])).trim();
      const kode = String(pick(r, ['Kode_Barang', 'Kode Barang', 'Kode', 'SKU', 'Item Code'])).trim();
      const desk = String(pick(r, ['Deskripsi', 'Deskripsi Komponen', 'Komponen', 'Nama Komponen', 'Nama Barang', 'Description'])).trim();
      const po = String(pick(r, ['No_PO_Internal', 'PO Internal', 'No PO Internal', 'PO'])).trim();
      const brand = String(pick(r, ['Brand', 'Merek'])).trim();
      const size = String(pick(r, ['Size', 'Ukuran'])).trim();
      const qty = parseExcelNum(pick(r, ['Qty_PCE', 'Qty_Packinglist', 'QTY (PCE)', 'QTY PCE', 'QTY', 'Qty', 'Jumlah']));
      const kemRaw = String(pick(r, ['Jenis_Kemasan', 'Jenis Kemasan', 'Jns Kemasan', 'Kemasan', 'Pack Type', 'Pack']) || 'BE').trim().toUpperCase();
      const jmlKem = parseExcelNum(pick(r, ['Jumlah_Kemasan', 'Jumlah Kemasan', 'Jml_Kemasan', 'Jml Kemasan', 'Total Kemasan', 'Pack Qty']));
      const warna = String(pick(r, ['Warna', 'Color'])).trim();
      const mandarin = String(pick(r, ['Nama_Mandarin', 'Nama Mandarin', 'Mandarin', 'Chinese Name'])).trim();
      const remRaw = String(pick(r, ['Remark', 'Keterangan']) || 'Bulk').trim().toLowerCase();
      const harga = parseExcelNum(pick(r, ['Harga_Satuan', 'Harga Satuan', 'Harga', 'Unit Price', 'Price']));
      return {
        _noPl: noPl,
        _tglPl: tglPl,
        _curr: (curr === 'USD' || curr === 'RMB') ? curr : 'IDR',
        _catatan: catatan,
        Kode_Barang: kode,
        Deskripsi: desk,
        No_PO_Internal: po,
        Brand: brand || findBrandByPo(po),
        Size: size,
        Qty_Packinglist: qty,
        Kemasan: kemRaw === 'PK' ? 'PK' : 'BE',
        Jumlah_Kemasan: jmlKem,
        Warna: warna,
        Nama_Mandarin: mandarin,
        Remark: remRaw === 'allowance' ? 'Allowance' : 'Bulk',
        Harga_Satuan: harga
      };
    }).filter(function (x) { return x.Kode_Barang || x.Deskripsi; });
  }

  function downloadPlSoloTemplate(fmt) {
    const tdy = new Date().toISOString().slice(0, 10);
    const sample = [
      { No_Packinglist: 'PL-SOLO-2026-012', Tanggal_PL: tdy, Mata_Uang: 'IDR', Catatan: 'Pengiriman Pabrik Solo', Kode_Barang: 'WIP-BA-001', Deskripsi: 'Body Atas', No_PO_Internal: 'QH-2610118', Brand: 'AEROSTRIDE', Size: '20"', Qty_PCE: 450, Jenis_Kemasan: 'BE', Jumlah_Kemasan: 9, Warna: 'JET BLACK', Nama_Mandarin: '上箱体', Remark: 'Bulk', Harga_Satuan: 18500 },
      { No_Packinglist: 'PL-SOLO-2026-012', Tanggal_PL: tdy, Mata_Uang: 'IDR', Catatan: 'Pengiriman Pabrik Solo', Kode_Barang: 'WIP-SSW-003', Deskripsi: 'Sensowei', No_PO_Internal: 'QH-2610118', Brand: 'AEROSTRIDE', Size: '24"', Qty_PCE: 120, Jenis_Kemasan: 'PK', Jumlah_Kemasan: 4, Warna: 'MINT GREEN', Nama_Mandarin: '伸缩围', Remark: 'Allowance', Harga_Satuan: 12500 }
    ];
    if (global.DocEngineUI && global.DocEngineUI.exportRowsToFile) {
      global.DocEngineUI.exportRowsToFile(sample, 'Template_Packinglist_Solo_WIP_Sewing', fmt || 'xlsx');
    }
  }

  function handlePlSoloUpload(ev) {
    const file = ev.target.files && ev.target.files[0];
    if (!file || typeof global.XLSX === 'undefined') {
      global.WMSApp.toast('Library Excel belum siap atau file kosong.', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = function (e) {
      try {
        const wb = global.XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = global.XLSX.utils.sheet_to_json(ws, { defval: '' });
        if (!rows.length) { global.WMSApp.toast('File Excel/CSV kosong.', 'warning'); return; }
        const mapped = parsePlSoloWorkbookRows(rows);
        if (!mapped.length) { global.WMSApp.toast('Tidak ada baris valid terbaca dari file.', 'warning'); return; }
        // Auto-isi header jika masih kosong di form modal
        const first = mapped[0];
        const noEl = document.getElementById('wipPlNo');
        const tglEl = document.getElementById('wipPlTgl');
        const poEl = document.getElementById('wipPlPo');
        const currEl = document.getElementById('wipPlCurr');
        const noteEl = document.getElementById('wipPlNote');
        if (noEl && !noEl.readOnly && !noEl.value.trim() && first._noPl) noEl.value = first._noPl;
        if (tglEl && first._tglPl) tglEl.value = first._tglPl;
        if (poEl && !poEl.value.trim() && first.No_PO_Internal) poEl.value = first.No_PO_Internal;
        if (currEl && first._curr) currEl.value = first._curr;
        if (noteEl && !noteEl.value.trim() && first._catatan) noteEl.value = first._catatan;
        _plFormItems = mapped;
        renderPlFormRows();
        global.WMSApp.toast(mapped.length + ' item komponen berhasil dimuat dari Excel.', 'success');
      } catch (err) {
        global.WMSApp.toast('Gagal membaca file: ' + err.message, 'error');
      }
    };
    reader.readAsArrayBuffer(file);
    ev.target.value = '';
  }

  // --------------------------------------------------------------------------
  // DEDICATED MENU: UPLOAD EXCEL PACKINGLIST SOLO (1 ATAU BANYAK PL SEKALIGUS)
  // --------------------------------------------------------------------------
  function openPlSoloUploadModal() {
    _plUploadState = {
      fileName: '',
      rows: [],
      hasPlCol: false,
      fallbackHeader: {
        No_Packinglist: '',
        Tgl_Packinglist: new Date().toISOString().slice(0, 10),
        No_PO_Internal: '',
        Mata_Uang: 'IDR',
        Catatan: ''
      }
    };
    renderPlSoloUploadModal();
  }

  function buildPlUploadGroups() {
    const st = _plUploadState;
    if (!st || !st.rows.length) return [];
    const existingPlSet = {};
    (getWipState().plHeaders || []).forEach(function (h) {
      existingPlSet[String(h.No_Packinglist || '').trim().toUpperCase()] = true;
    });

    const map = {};
    const order = [];
    const fb = st.fallbackHeader;
    st.rows.forEach(function (r, idx) {
      const noPl = (r._noPl || fb.No_Packinglist || '').trim();
      const key = noPl ? noPl.toUpperCase() : '__NO_PL__';
      if (!map[key]) {
        map[key] = {
          header: {
            No_Packinglist: noPl,
            Tgl_Packinglist: r._tglPl || fb.Tgl_Packinglist || new Date().toISOString().slice(0, 10),
            No_PO_Internal: r.No_PO_Internal || fb.No_PO_Internal || '',
            Mata_Uang: r._curr || fb.Mata_Uang || 'IDR',
            Catatan: r._catatan || fb.Catatan || ''
          },
          items: [],
          errors: [],
          totalQty: 0,
          totalKemasan: 0,
          totalNilai: 0
        };
        order.push(key);
      }
      const g = map[key];
      const itemPo = r.No_PO_Internal || fb.No_PO_Internal || '';
      const itemBrand = r.Brand || findBrandByPo(itemPo);
      const item = Object.assign({}, r, { No_PO_Internal: itemPo, Brand: itemBrand });
      const rowErrs = [];
      if (!item.Kode_Barang) rowErrs.push('Kode Barang kosong');
      if (!item.Deskripsi) rowErrs.push('Deskripsi kosong');
      if (!item.Size) rowErrs.push('Size kosong');
      if (Number(item.Qty_Packinglist || 0) <= 0) rowErrs.push('QTY <= 0');
      if (Number(item.Harga_Satuan || 0) <= 0) rowErrs.push('Harga <= 0');
      item._rowNum = idx + 2;
      item._errs = rowErrs;
      if (rowErrs.length) g.errors.push('Baris ' + item._rowNum + ': ' + rowErrs.join(', '));
      g.items.push(item);
      g.totalQty += Number(item.Qty_Packinglist || 0);
      g.totalKemasan += Number(item.Jumlah_Kemasan || 0);
      g.totalNilai += Number(item.Qty_Packinglist || 0) * Number(item.Harga_Satuan || 0);
    });

    return order.map(function (k) {
      const g = map[k];
      if (!g.header.No_Packinglist) g.errors.unshift('Nomor Packinglist belum diisi.');
      else if (existingPlSet[g.header.No_Packinglist.toUpperCase()]) g.errors.unshift('No. Packinglist "' + g.header.No_Packinglist + '" sudah terdaftar di sistem.');
      return g;
    });
  }

  function renderPlSoloUploadModal() {
    const st = _plUploadState;
    if (!st) return;
    const groups = buildPlUploadGroups();
    const totalItems = st.rows.length;
    const totalQty = groups.reduce(function (a, g) { return a + g.totalQty; }, 0);
    const totalKem = groups.reduce(function (a, g) { return a + g.totalKemasan; }, 0);
    const totalNilai = groups.reduce(function (a, g) { return a + g.totalNilai; }, 0);
    const validGroups = groups.filter(function (g) { return g.errors.length === 0; });
    const invalidGroups = groups.filter(function (g) { return g.errors.length > 0; });

    global.WMSApp.openModal(`
      <div class="px-5 py-4 bg-primary-container text-white flex items-center justify-between shrink-0">
        <div>
          <h3 class="font-bold text-sm flex items-center gap-2"><span class="material-symbols-outlined text-secondary-container text-[20px]">upload_file</span>Upload Excel Packinglist Solo (Input Cepat Massal)</h3>
          <p class="text-[11px] text-slate-300">Mendukung 1 Packinglist atau banyak Packinglist sekaligus dalam 1 file Excel (.xlsx / .xls / .csv)</p>
        </div>
        <button onclick="WMSApp.closeModal()" class="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center"><span class="material-symbols-outlined">close</span></button>
      </div>
      <div class="p-5 overflow-y-auto space-y-4">
        <!-- Langkah 1 & 2: Unduh Template + Pilih File -->
        <div class="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div class="md:col-span-5 p-4 rounded-xl bg-slate-50 border border-border-table space-y-2.5">
            <div class="text-xs font-extrabold text-on-surface flex items-center gap-1.5">
              <span class="w-5 h-5 rounded-full bg-primary-container text-white text-[10px] flex items-center justify-center">1</span>
              Unduh Template Excel PL Solo
            </div>
            <p class="text-[11px] text-on-surface-variant leading-relaxed">Sudah lengkap berisi kolom: <strong>No_Packinglist</strong>, Tanggal, Kode Barang, Deskripsi, PO Internal, Brand, <strong>Size</strong>, QTY (PCE), Jenis Kemasan (BE/PK), <strong>Jumlah Kemasan</strong>, Warna, Mandarin, Remark &amp; <strong>Harga Satuan</strong>.</p>
            <div class="flex gap-2">
              <button type="button" onclick="WMSViewsWip.downloadPlSoloTemplate('xlsx')" class="flex-1 h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1"><span class="material-symbols-outlined text-[16px]">table_view</span>Template .xlsx</button>
              <button type="button" onclick="WMSViewsWip.downloadPlSoloTemplate('csv')" class="h-9 px-3 rounded-lg border border-border-structural bg-white hover:bg-slate-100 font-bold text-xs">Template .csv</button>
            </div>
          </div>

          <label class="md:col-span-7 p-4 rounded-xl border-2 border-dashed border-sky-400 bg-sky-50/50 hover:bg-sky-50 cursor-pointer flex flex-col items-center justify-center text-center gap-1.5 transition-colors">
            <span class="material-symbols-outlined text-[32px] text-sky-700">cloud_upload</span>
            <div class="text-xs font-extrabold text-on-surface">${st.fileName ? 'File terpilih: ' + esc(st.fileName) : '2. Klik untuk Pilih File Excel / CSV Packinglist Solo'}</div>
            <div class="text-[11px] text-on-surface-variant">Format didukung: <strong>.xlsx</strong>, <strong>.xls</strong>, <strong>.csv</strong> • Klik lagi untuk ganti file</div>
            <input type="file" accept=".xlsx,.xls,.csv" onchange="WMSViewsWip.handlePlSoloBulkFile(event)" class="hidden" />
          </label>
        </div>

        ${totalItems > 0 ? `
          ${!st.hasPlCol ? `
            <div class="p-4 rounded-xl bg-amber-50 border border-amber-300 space-y-2.5">
              <div class="text-xs font-extrabold text-amber-950">Kolom "No_Packinglist" tidak ada di Excel — Lengkapi Header Packinglist Solo di bawah:</div>
              <div class="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <div>
                  <label class="block text-[10px] font-bold mb-1">Nomor Packinglist Solo *</label>
                  <input id="wipUpNoPl" value="${esc(st.fallbackHeader.No_Packinglist)}" oninput="WMSViewsWip.setPlUploadFallback('No_Packinglist',this.value)" placeholder="242/SUBCONT/EXIM/XII/2026" class="w-full h-9 rounded-lg border-amber-400 bg-white font-mono-data text-xs" />
                </div>
                <div>
                  <label class="block text-[10px] font-bold mb-1">Tanggal Packinglist</label>
                  <input type="date" value="${esc(st.fallbackHeader.Tgl_Packinglist)}" onchange="WMSViewsWip.setPlUploadFallback('Tgl_Packinglist',this.value)" class="w-full h-9 rounded-lg border-border-structural bg-white text-xs" />
                </div>
                <div>
                  <label class="block text-[10px] font-bold mb-1">PO Internal (Opsional)</label>
                  <input list="wipPoList" value="${esc(st.fallbackHeader.No_PO_Internal)}" onchange="WMSViewsWip.setPlUploadFallback('No_PO_Internal',this.value)" placeholder="QH-2610118" class="w-full h-9 rounded-lg border-border-structural bg-white font-mono-data text-xs" />
                </div>
                <div>
                  <label class="block text-[10px] font-bold mb-1">Mata Uang</label>
                  <select onchange="WMSViewsWip.setPlUploadFallback('Mata_Uang',this.value)" class="w-full h-9 py-0 pl-2 pr-6 rounded-lg border-border-structural bg-white font-mono-data text-xs">
                    <option value="IDR" ${st.fallbackHeader.Mata_Uang === 'IDR' ? 'selected' : ''}>IDR (Rp)</option>
                    <option value="USD" ${st.fallbackHeader.Mata_Uang === 'USD' ? 'selected' : ''}>USD ($)</option>
                    <option value="RMB" ${st.fallbackHeader.Mata_Uang === 'RMB' ? 'selected' : ''}>RMB (¥)</option>
                  </select>
                </div>
              </div>
            </div>
          ` : ''}

          <!-- Ringkasan Dry-Run Preview -->
          <div class="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
            <div class="p-2.5 rounded-lg bg-slate-50 border border-border-table"><div class="text-[10px] font-bold text-slate-500">JUMLAH PL</div><div class="font-mono-data text-base font-extrabold">${groups.length} PL</div></div>
            <div class="p-2.5 rounded-lg bg-slate-50 border border-border-table"><div class="text-[10px] font-bold text-slate-500">TOTAL ITEM</div><div class="font-mono-data text-base font-extrabold">${num(totalItems)}</div></div>
            <div class="p-2.5 rounded-lg bg-slate-50 border border-border-table"><div class="text-[10px] font-bold text-slate-500">TOTAL QTY</div><div class="font-mono-data text-base font-extrabold text-primary-container">${num(totalQty)} PCE</div></div>
            <div class="p-2.5 rounded-lg bg-slate-50 border border-border-table"><div class="text-[10px] font-bold text-slate-500">TOTAL KEMASAN</div><div class="font-mono-data text-base font-extrabold text-indigo-700">${num(totalKem)}</div></div>
            <div class="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 col-span-2 sm:col-span-1"><div class="text-[10px] font-bold text-emerald-800">TOTAL NILAI</div><div class="font-mono-data text-sm font-extrabold text-emerald-700">${rp(totalNilai, (groups[0] && groups[0].header.Mata_Uang) || 'IDR')}</div></div>
          </div>

          ${invalidGroups.length ? `
            <div class="p-3 rounded-xl bg-red-50 border border-red-300 text-xs text-red-900 space-y-1">
              <div class="font-extrabold">⚠️ Ditemukan ${invalidGroups.length} Packinglist yang perlu diperbaiki sebelum disimpan:</div>
              ${invalidGroups.map(function (g) {
                return `<div class="text-[11px]">• <strong>${esc(g.header.No_Packinglist || '(Tanpa No. PL)')}</strong>: ${esc(g.errors.slice(0, 3).join(' | '))}${g.errors.length > 3 ? ' (+' + (g.errors.length - 3) + ' lainnya)' : ''}</div>`;
              }).join('')}
            </div>
          ` : `
            <div class="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-xs text-emerald-900 font-bold">
              ✅ Seluruh ${validGroups.length} Packinglist (${num(totalItems)} item) lolos validasi dan siap langsung disimpan!
            </div>
          `}

          <!-- Preview Tabel per Packinglist -->
          <div class="space-y-3 max-h-[300px] overflow-y-auto">
            ${groups.map(function (g) {
              return `
                <div class="border rounded-xl overflow-hidden ${g.errors.length ? 'border-red-300' : 'border-border-table'}">
                  <div class="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ${g.errors.length ? 'bg-red-50 text-red-900' : 'bg-slate-100 text-on-surface'}">
                    <div class="font-mono-data font-bold">PL: ${esc(g.header.No_Packinglist || '(Belum diisi)')} • Tgl: ${esc(g.header.Tgl_Packinglist)} • ${g.items.length} item</div>
                    <div class="font-mono-data font-bold">${num(g.totalQty)} PCE • ${rp(g.totalNilai, g.header.Mata_Uang)}</div>
                  </div>
                  <div class="overflow-x-auto">
                    <table class="wms-table w-full text-left text-[11px]">
                      <thead>
                        <tr>
                          <th class="px-2 py-1.5">Baris</th>
                          <th class="px-2 py-1.5">Kode</th>
                          <th class="px-2 py-1.5">Deskripsi</th>
                          <th class="px-2 py-1.5">PO / Brand</th>
                          <th class="px-2 py-1.5">Size</th>
                          <th class="px-2 py-1.5">Warna / Mandarin</th>
                          <th class="px-2 py-1.5">Kemasan</th>
                          <th class="px-2 py-1.5">Remark</th>
                          <th class="px-2 py-1.5 text-right">QTY</th>
                          <th class="px-2 py-1.5 text-right">Harga</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${g.items.map(function (it) {
                          const bad = it._errs && it._errs.length;
                          return `<tr class="${bad ? 'bg-red-50/80' : ''}">
                            <td class="px-2 py-1.5 font-mono-data">${it._rowNum}${bad ? ' ⚠️' : ''}</td>
                            <td class="px-2 py-1.5 font-mono-data font-bold">${esc(it.Kode_Barang || '-')}</td>
                            <td class="px-2 py-1.5">${esc(it.Deskripsi || '-')}</td>
                            <td class="px-2 py-1.5 font-mono-data">${esc(it.No_PO_Internal || '-')} / ${esc(it.Brand || '-')}</td>
                            <td class="px-2 py-1.5 font-mono-data font-bold">${esc(it.Size || '⚠️')}</td>
                            <td class="px-2 py-1.5">${esc(it.Warna || '-')}${it.Nama_Mandarin ? ' • ' + esc(it.Nama_Mandarin) : ''}</td>
                            <td class="px-2 py-1.5">${kemasanPill(it.Kemasan, it.Jumlah_Kemasan)}</td>
                            <td class="px-2 py-1.5">${remarkPill(it.Remark)}</td>
                            <td class="px-2 py-1.5 font-mono-data text-right font-bold">${num(it.Qty_Packinglist)}</td>
                            <td class="px-2 py-1.5 font-mono-data text-right font-bold ${Number(it.Harga_Satuan) <= 0 ? 'text-red-700' : 'text-emerald-700'}">${rp(it.Harga_Satuan, g.header.Mata_Uang)}</td>
                          </tr>`;
                        }).join('')}
                      </tbody>
                    </table>
                  </div>
                </div>`;
            }).join('')}
          </div>
        ` : `
          <div class="p-6 rounded-xl bg-slate-50 border border-border-table text-center text-xs text-slate-500">
            Pilih file Excel/CSV terlebih dahulu untuk melihat pratinjau &amp; validasi otomatis sebelum disimpan.
          </div>
        `}

        <div id="wipUpProgress" class="hidden p-3 rounded-lg bg-sky-50 border border-sky-200 text-xs font-bold text-sky-900"></div>

        <div class="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border-table">
          <div>
            ${groups.length === 1 ? `<button type="button" onclick="WMSViewsWip.moveUploadedToEditor()" class="h-10 px-3.5 rounded-lg border border-primary-container text-primary-container hover:bg-slate-50 font-bold text-xs">Buka di Form Edit Manual</button>` : ''}
          </div>
          <div class="flex gap-2">
            <button type="button" onclick="WMSApp.closeModal()" class="h-10 px-4 rounded-lg border border-border-structural text-xs font-bold">Tutup</button>
            <button id="btnExecBulkPlSolo" type="button" onclick="WMSViewsWip.submitBulkPlSoloUpload()" ${validGroups.length && invalidGroups.length === 0 ? '' : 'disabled style="opacity:.45"'} class="h-10 px-5 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[18px]">cloud_done</span>Simpan ${validGroups.length || ''} Packinglist ke Sistem
            </button>
          </div>
        </div>
      </div>
    `, 'max-w-6xl');
  }

  function handlePlSoloBulkFile(ev) {
    const file = ev.target.files && ev.target.files[0];
    if (!file || typeof global.XLSX === 'undefined') {
      global.WMSApp.toast('Library Excel belum siap atau file kosong.', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = function (e) {
      try {
        const wb = global.XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = global.XLSX.utils.sheet_to_json(ws, { defval: '' });
        if (!rows.length) { global.WMSApp.toast('File Excel/CSV kosong.', 'warning'); return; }
        const mapped = parsePlSoloWorkbookRows(rows);
        if (!mapped.length) { global.WMSApp.toast('Tidak ada baris komponen valid ditemukan. Gunakan Template Excel agar nama kolom sesuai.', 'warning'); return; }
        const hasPlCol = mapped.some(function (r) { return !!r._noPl; });
        _plUploadState.fileName = file.name;
        _plUploadState.rows = mapped;
        _plUploadState.hasPlCol = hasPlCol;
        if (mapped[0] && mapped[0].No_PO_Internal && !_plUploadState.fallbackHeader.No_PO_Internal) {
          _plUploadState.fallbackHeader.No_PO_Internal = mapped[0].No_PO_Internal;
        }
        if (mapped[0] && mapped[0]._tglPl) _plUploadState.fallbackHeader.Tgl_Packinglist = mapped[0]._tglPl;
        renderPlSoloUploadModal();
        global.WMSApp.toast(mapped.length + ' baris berhasil dibaca dari ' + file.name, 'success');
      } catch (err) {
        global.WMSApp.toast('Gagal membaca file Excel: ' + err.message, 'error');
      }
    };
    reader.readAsArrayBuffer(file);
    ev.target.value = '';
  }

  function setPlUploadFallback(k, v) {
    if (!_plUploadState) return;
    _plUploadState.fallbackHeader[k] = v;
    renderPlSoloUploadModal();
    if (k === 'No_Packinglist') {
      const el = document.getElementById('wipUpNoPl');
      if (el) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} }
    }
  }

  function moveUploadedToEditor() {
    const groups = buildPlUploadGroups();
    if (!groups.length) return;
    const g = groups[0];
    openPlSoloFormModal(null);
    const noEl = document.getElementById('wipPlNo');
    const tglEl = document.getElementById('wipPlTgl');
    const poEl = document.getElementById('wipPlPo');
    const currEl = document.getElementById('wipPlCurr');
    const noteEl = document.getElementById('wipPlNote');
    if (noEl) noEl.value = g.header.No_Packinglist || '';
    if (tglEl && g.header.Tgl_Packinglist) tglEl.value = g.header.Tgl_Packinglist;
    if (poEl) poEl.value = g.header.No_PO_Internal || '';
    if (currEl) currEl.value = g.header.Mata_Uang || 'IDR';
    if (noteEl) noteEl.value = g.header.Catatan || '';
    _plFormItems = g.items.map(function (it) {
      return {
        Kode_Barang: it.Kode_Barang, Deskripsi: it.Deskripsi, No_PO_Internal: it.No_PO_Internal,
        Brand: it.Brand, Size: it.Size, Qty_Packinglist: it.Qty_Packinglist, Kemasan: it.Kemasan,
        Jumlah_Kemasan: it.Jumlah_Kemasan, Warna: it.Warna, Nama_Mandarin: it.Nama_Mandarin,
        Remark: it.Remark, Harga_Satuan: it.Harga_Satuan
      };
    });
    renderPlFormRows();
  }

  async function submitBulkPlSoloUpload() {
    const groups = buildPlUploadGroups();
    if (!groups.length) return;
    const invalid = groups.filter(function (g) { return g.errors.length > 0; });
    if (invalid.length) {
      global.WMSApp.toast('Masih ada data yang belum lengkap. Perbaiki dulu atau klik "Buka di Form Edit Manual".', 'warning');
      return;
    }
    const btn = document.getElementById('btnExecBulkPlSolo');
    const prog = document.getElementById('wipUpProgress');
    if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }
    if (prog) prog.classList.remove('hidden');

    let okCount = 0;
    const failed = [];
    const wip = getWipState();
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      if (prog) prog.textContent = 'Menyimpan Packinglist ' + (i + 1) + '/' + groups.length + ': ' + g.header.No_Packinglist + ' (' + g.items.length + ' item)...';
      const res = await global.WMSApi.call('wip.plSolo.save', { header: g.header, items: g.items });
      if (res && res.success) {
        okCount++;
        if (res.data && res.data.header) wip.plHeaders.unshift(res.data.header);
        if (res.data && Array.isArray(res.data.details)) wip.plDetails = wip.plDetails.concat(res.data.details);
      } else {
        failed.push(g.header.No_Packinglist + ' (' + ((res && res.message) || 'Gagal') + ')');
      }
    }

    if (failed.length) {
      global.WMSApp.toast('Berhasil ' + okCount + ' PL, gagal ' + failed.length + ': ' + failed[0], 'error');
      if (btn) { btn.disabled = false; btn.textContent = 'Simpan Packinglist ke Sistem'; }
    } else {
      global.WMSApp.closeModal();
      global.WMSApp.toast('Berhasil mengunggah & menyimpan ' + okCount + ' Packinglist Solo!', 'success');
    }
    render();
    syncWipSilent();
  }

  function openValidatePlSolo(noPl) {
    const wip = getWipState();
    const hdr = (wip.plHeaders || []).find(function (h) { return sameKey(h.No_Packinglist, noPl); });
    const dets = (wip.plDetails || []).filter(function (d) { return sameKey(d.No_Packinglist, noPl); });
    if (!hdr) return;
    const wipLoks = getWipLocators('Baik');

    global.WMSApp.openModal(`
      <div class="px-5 py-4 bg-primary-container text-white flex items-center justify-between shrink-0">
        <div>
          <h3 class="font-bold text-sm">Validasi Bongkar Packinglist Solo → Gudang WIP Sewing</h3>
          <p class="text-[11px] text-slate-300 font-mono-data">${esc(hdr.No_Packinglist)} • PO: ${esc(hdr.No_PO_Internal || '-')} • Stok otomatis bersatu di lokator WIP Sewing</p>
        </div>
        <button onclick="WMSApp.closeModal()" class="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center"><span class="material-symbols-outlined">close</span></button>
      </div>
      <form onsubmit="WMSViewsWip.submitValidatePlSolo(event,'${esc(hdr.No_Packinglist)}')" class="p-5 overflow-y-auto space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-[11px] font-bold mb-1">Pengirim (Pabrik Solo / Sopir)</label>
            <input id="wipValPengirim" value="Pabrik Solo" required class="w-full h-10 rounded-lg border-border-structural text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Penerima (Admin Gudang WIP) *</label>
            <input id="wipValPenerima" value="${esc(getCurrentUserName())}" required class="w-full h-10 rounded-lg border-border-structural text-xs" />
          </div>
        </div>

        <div class="overflow-x-auto border border-border-table rounded-xl">
          <table class="wms-table w-full text-left text-xs">
            <thead>
              <tr>
                <th class="px-3 py-2.5">Kode &amp; Komponen</th>
                <th class="px-3 py-2.5">PO / Size / Warna</th>
                <th class="px-3 py-2.5 text-right">Qty PL</th>
                <th class="px-3 py-2.5 text-right">Sudah Masuk</th>
                <th class="px-3 py-2.5 w-24">Jml Kemasan</th>
                <th class="px-3 py-2.5 w-28">Qty Terima (PCE)</th>
                <th class="px-3 py-2.5 w-44">Lokator Gudang WIP</th>
              </tr>
            </thead>
            <tbody>
              ${dets.map(function (d) {
                const sisa = Math.max(0, Number(d.Qty_Packinglist || 0) - Number(d.Qty_Aktual_Bongkar || 0));
                return `
                  <tr data-wip-unld-row="${esc(d.PL_Detail_ID)}">
                    <td class="px-3 py-2">
                      <div class="font-mono-data font-bold">${esc(d.Kode_Barang)}</div>
                      <div class="text-[11px] text-on-surface-variant">${esc(d.Deskripsi)}${d.Nama_Mandarin ? ' • ' + esc(d.Nama_Mandarin) : ''}</div>
                    </td>
                    <td class="px-3 py-2">
                      <div class="font-mono-data text-[11px]">${esc(d.No_PO_Internal || '-')} • <strong>${esc(d.Size || '-')}</strong> • ${esc(d.Warna || '-')}</div>
                      <div class="mt-0.5 space-x-1">${kemasanPill(d.Kemasan, d.Jumlah_Kemasan)} ${remarkPill(d.Remark)}</div>
                    </td>
                    <td class="px-3 py-2 font-mono-data text-right font-bold">${num(d.Qty_Packinglist)}</td>
                    <td class="px-3 py-2 font-mono-data text-right text-emerald-700 font-bold">${num(d.Qty_Aktual_Bongkar)}</td>
                    <td class="px-3 py-2">
                      <input type="number" min="0" step="any" value="${Number(d.Jumlah_Kemasan || 0)}" class="wip-unld-kem w-full h-9 rounded-lg border-border-structural font-mono-data text-xs" />
                    </td>
                    <td class="px-3 py-2">
                      <input type="number" min="0" step="any" value="${sisa}" class="wip-unld-qty w-full h-9 rounded-lg border-border-structural font-mono-data font-bold text-xs" />
                    </td>
                    <td class="px-3 py-2">
                      <select class="wip-unld-lok w-full h-9 rounded-lg border-border-structural font-mono-data text-xs">
                        ${wipLoks.map(function (l) { return `<option value="${esc(l.Kode_Lokator)}" ${sameKey(l.Kode_Lokator, 'WIP-SEW') ? 'selected' : ''}>${esc(l.Kode_Lokator)} — ${esc(l.Rak_Baris || l.Nama_Zona)}</option>`; }).join('')}
                      </select>
                    </td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>

        <label class="flex items-center gap-2 text-xs text-on-surface-variant cursor-pointer">
          <input id="wipValForceDone" type="checkbox" class="rounded border-border-structural text-secondary-container" />
          <span>Tandai Packinglist Solo <strong>Selesai</strong> meskipun ada selisih qty.</span>
        </label>

        <div class="flex justify-end gap-2 pt-2 border-t border-border-table">
          <button type="button" onclick="WMSApp.closeModal()" class="h-10 px-4 rounded-lg border border-border-structural text-xs font-bold">Batal</button>
          <button id="btnConfirmPlSolo" type="submit" class="h-10 px-5 rounded-lg bg-semantic-emerald hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5">
            <span class="material-symbols-outlined text-[18px]">check_circle</span>Validasi &amp; Gabung ke Stok WIP Sewing
          </button>
        </div>
      </form>
    `, 'max-w-5xl');
  }

  async function submitValidatePlSolo(e, noPl) {
    e.preventDefault();
    const lines = [];
    document.querySelectorAll('[data-wip-unld-row]').forEach(function (tr) {
      const q = Number(tr.querySelector('.wip-unld-qty').value || 0);
      if (q > 0) {
        lines.push({
          PL_Detail_ID: tr.getAttribute('data-wip-unld-row'),
          Qty_Aktual_Input: q,
          Jumlah_Kemasan: Number((tr.querySelector('.wip-unld-kem') && tr.querySelector('.wip-unld-kem').value) || 0),
          Kode_Lokator_Tujuan: tr.querySelector('.wip-unld-lok').value
        });
      }
    });
    if (!lines.length) { global.WMSApp.toast('Isi minimal 1 Qty Terima (> 0).', 'warning'); return; }
    const btn = document.getElementById('btnConfirmPlSolo');
    if (btn) { btn.disabled = true; btn.textContent = 'Memproses...'; }
    const res = await global.WMSApi.call('wip.plSolo.validate', {
      No_Packinglist: noPl,
      Nama_Pengirim: document.getElementById('wipValPengirim').value.trim(),
      Nama_Penerima: document.getElementById('wipValPenerima').value.trim(),
      forceComplete: document.getElementById('wipValForceDone').checked,
      lines: lines
    });
    if (!res.success) {
      global.WMSApp.toast(res.message || 'Gagal validasi Packinglist Solo.', 'error');
      if (btn) { btn.disabled = false; btn.textContent = 'Validasi & Gabung ke Stok WIP Sewing'; }
      return;
    }
    global.WMSApp.closeModal();
    const wip = getWipState();
    const hdr = (wip.plHeaders || []).find(function (h) { return sameKey(h.No_Packinglist, noPl); });
    if (hdr && res.data && res.data.Status_Bongkar) hdr.Status_Bongkar = res.data.Status_Bongkar;
    if (res.data && Array.isArray(res.data.lots)) upsertLocalWipLots(res.data.lots);
    if (res.data && Array.isArray(res.data.transaksi)) {
      res.data.transaksi.slice().reverse().forEach(function (t) { wip.masuk.unshift(t); });
    }
    global.WMSApp.toast(res.message, 'success');
    render();
    syncWipSilent();
  }

  function openPlSoloDetail(noPl) {
    const wip = getWipState();
    const hdr = (wip.plHeaders || []).find(function (h) { return sameKey(h.No_Packinglist, noPl); });
    const dets = (wip.plDetails || []).filter(function (d) { return sameKey(d.No_Packinglist, noPl); });
    if (!hdr) return;
    const showPrice = canSeePrice();

    global.WMSApp.openModal(`
      <div class="px-5 py-4 bg-primary-container text-white flex items-center justify-between shrink-0">
        <div>
          <h3 class="font-bold text-sm font-mono-data">Detail Packinglist Solo: ${esc(hdr.No_Packinglist)}</h3>
          <p class="text-[11px] text-slate-300">Tanggal: ${esc(String(hdr.Tgl_Packinglist || '').slice(0, 10))} • PO: ${esc(hdr.No_PO_Internal || '-')} • Status: ${esc(hdr.Status_Bongkar)}</p>
        </div>
        <button onclick="WMSApp.closeModal()" class="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center"><span class="material-symbols-outlined">close</span></button>
      </div>
      <div class="p-5 overflow-y-auto space-y-4">
        <div class="overflow-x-auto border border-border-table rounded-xl">
          <table class="wms-table w-full text-left text-xs">
            <thead>
              <tr>
                <th class="px-3 py-2">Kode &amp; Komponen</th>
                <th class="px-3 py-2">PO / Brand</th>
                <th class="px-3 py-2">Size / Warna / Mandarin</th>
                <th class="px-3 py-2">Kemasan / Remark</th>
                <th class="px-3 py-2 text-right">Qty PL</th>
                <th class="px-3 py-2 text-right">Aktual</th>
                ${showPrice ? '<th class="px-3 py-2 text-right">Harga</th><th class="px-3 py-2 text-right">Subtotal</th>' : ''}
              </tr>
            </thead>
            <tbody>
              ${dets.map(function (d) {
                return `<tr>
                  <td class="px-3 py-2"><div class="font-mono-data font-bold">${esc(d.Kode_Barang)}</div><div class="text-[11px] text-slate-500">${esc(d.Deskripsi)}</div></td>
                  <td class="px-3 py-2"><div class="font-mono-data">${esc(d.No_PO_Internal || '-')}</div><div class="text-[11px] text-slate-500">${esc(d.Brand || '-')}</div></td>
                  <td class="px-3 py-2"><div><span class="px-1.5 py-0.5 rounded bg-slate-100 font-mono-data text-[10px] font-bold mr-1">${esc(d.Size || '-')}</span>${esc(d.Warna || '-')}</div><div class="text-[11px] text-slate-500">${esc(d.Nama_Mandarin || '-')}</div></td>
                  <td class="px-3 py-2 space-x-1">${kemasanPill(d.Kemasan, d.Jumlah_Kemasan)} ${remarkPill(d.Remark)}</td>
                  <td class="px-3 py-2 font-mono-data text-right font-bold">${num(d.Qty_Packinglist)} PCE</td>
                  <td class="px-3 py-2 font-mono-data text-right font-bold text-emerald-700">${num(d.Qty_Aktual_Bongkar)} PCE</td>
                  ${showPrice ? `<td class="px-3 py-2 font-mono-data text-right">${rp(d.Harga_Satuan, hdr.Mata_Uang)}</td><td class="px-3 py-2 font-mono-data text-right font-bold">${rp(d.Subtotal_Harga, hdr.Mata_Uang)}</td>` : ''}
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
        <div class="flex justify-end gap-2">
          <button onclick="WMSViewsWip.printDocPlSolo('${esc(hdr.No_Packinglist)}')" class="h-9 px-4 rounded-lg bg-primary-container text-white font-bold text-xs flex items-center gap-1"><span class="material-symbols-outlined text-[16px]">print</span>Cetak Packinglist Solo</button>
          <button onclick="WMSApp.closeModal()" class="h-9 px-4 rounded-lg border border-border-structural text-xs font-bold">Tutup</button>
        </div>
      </div>
    `, 'max-w-5xl');
  }

  // ==========================================================================
  // TAB 3: MASUK SEWING LINE 1 & LINE 2 (TANDA TERIMA PENGIRIM & PENERIMA)
  // ==========================================================================
  function renderTabMasuk() {
    const wip = getWipState();
    const wipLoks = getWipLocators('Baik');
    const historyRows = (wip.masuk || []).filter(function (m) {
      if (_masukFilter.sumber && !sameKey(m.Sumber_Masuk, _masukFilter.sumber)) return false;
      if (_masukFilter.q) {
        const hay = [m.No_Terima, m.Sumber_Masuk, m.No_Packinglist, m.Nama_Pengirim, m.Nama_Penerima, m.Kode_Barang, m.Deskripsi, m.No_PO_Internal, m.Brand, m.Size, m.Warna, m.Nama_Mandarin].join(' ').toLowerCase();
        if (hay.indexOf(_masukFilter.q.toLowerCase()) === -1) return false;
      }
      return true;
    });

    return `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex gap-1.5 bg-slate-200 p-1 rounded-xl">
            <button onclick="WMSViewsWip.setMasukSub('form')" class="h-9 px-4 rounded-lg text-xs font-bold ${_masukSub === 'form' ? 'bg-primary-container text-white' : 'text-on-surface-variant'}">Tanda Terima Baru (Line 1 &amp; 2)</button>
            <button onclick="WMSViewsWip.setMasukSub('history')" class="h-9 px-4 rounded-lg text-xs font-bold ${_masukSub === 'history' ? 'bg-primary-container text-white' : 'text-on-surface-variant'}">Riwayat Semua Pemasukan WIP (${(wip.masuk || []).length})</button>
          </div>
          <div class="text-xs text-on-surface-variant">Pemasukan dari <strong>Pabrik Solo</strong> silakan gunakan tab <button onclick="WMSViewsWip.setTab('pl_solo')" class="text-secondary-container font-bold underline">Packinglist Solo</button>.</div>
        </div>

        ${_lastMasukReceipt && _masukSub === 'form' ? `
          <div class="p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 flex flex-wrap items-center justify-between gap-3">
            <div class="text-xs text-emerald-950">
              <div class="font-bold">✅ Tanda Terima ${esc(_lastMasukReceipt.No_Terima)} berhasil masuk ke Gudang WIP Sewing!</div>
              <div class="text-[11px]">Dari <strong>${esc(_lastMasukReceipt.Sumber_Masuk)}</strong> • Pengirim: ${esc(_lastMasukReceipt.Nama_Pengirim)} → Penerima: ${esc(_lastMasukReceipt.Nama_Penerima)}</div>
            </div>
            <button onclick="WMSViewsWip.printTandaTerima('${esc(_lastMasukReceipt.No_Terima)}')" class="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[16px]">print</span>Cetak Tanda Terima (A4)
            </button>
          </div>` : ''}

        ${_masukSub === 'form' ? `
          <form onsubmit="WMSViewsWip.submitMasukDirect(event)" class="wms-card p-5 space-y-4 border-t-4 border-t-semantic-emerald">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 class="text-sm font-bold text-on-surface">Form Tanda Terima Masuk WIP Sewing (Tanpa Packinglist / Harga)</h3>
                <p class="text-xs text-on-surface-variant">Cukup catat asal line, siapa yang mengirim, dan siapa yang menerima. Stok langsung masuk &amp; bersatu di Lokator Gudang WIP Sewing.</p>
              </div>
            </div>

            <!-- Pilihan Sumber Sewing Line 1 / Line 2 -->
            <div class="grid grid-cols-2 gap-3">
              ${SUMBER_DIRECT.map(function (src) {
                const act = _masukForm.sumber === src;
                return `
                  <button type="button" onclick="WMSViewsWip.setMasukField('sumber','${src}')" class="p-3.5 rounded-xl border-2 text-left transition-all flex items-center gap-3 ${act ? 'border-emerald-600 bg-emerald-50/70 shadow-sm' : 'border-border-table bg-white hover:bg-slate-50'}">
                    <span class="w-10 h-10 rounded-lg flex items-center justify-center ${act ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'}"><span class="material-symbols-outlined">content_cut</span></span>
                    <div>
                      <div class="text-xs font-extrabold text-on-surface">${src}</div>
                      <div class="text-[11px] text-on-surface-variant">Tanda terima langsung ke Gudang WIP</div>
                    </div>
                  </button>`;
              }).join('')}
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-5 gap-3">
              <div>
                <label class="block text-[11px] font-bold mb-1">Tanggal Masuk *</label>
                <input type="date" required value="${esc(_masukForm.tanggal || todayLocalYmd())}" onchange="WMSViewsWip.setMasukField('tanggal',this.value,true)" class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs" />
              </div>
              <div>
                <label class="block text-[11px] font-bold mb-1">Yang Mengirim (Sewing) *</label>
                <input required value="${esc(_masukForm.pengirim)}" oninput="WMSViewsWip.setMasukField('pengirim',this.value,true)" placeholder="Nama pengirim dari Sewing..." class="w-full h-10 rounded-lg border-border-structural text-xs" />
              </div>
              <div>
                <label class="block text-[11px] font-bold mb-1">Yang Menerima (Gudang WIP) *</label>
                <input required value="${esc(_masukForm.penerima)}" oninput="WMSViewsWip.setMasukField('penerima',this.value,true)" placeholder="Nama penerima Gudang WIP..." class="w-full h-10 rounded-lg border-border-structural text-xs" />
              </div>
              <div>
                <label class="block text-[11px] font-bold mb-1">Lokator Gudang WIP Sewing *</label>
                <select onchange="WMSViewsWip.setMasukField('lokTujuan',this.value,true)" class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs">
                  ${wipLoks.map(function (l) { return `<option value="${esc(l.Kode_Lokator)}" ${sameKey(_masukForm.lokTujuan, l.Kode_Lokator) ? 'selected' : ''}>${esc(l.Kode_Lokator)} — ${esc(l.Rak_Baris || l.Nama_Zona)}</option>`; }).join('')}
                </select>
              </div>
              <div>
                <label class="block text-[11px] font-bold mb-1">Catatan (Opsional)</label>
                <input value="${esc(_masukForm.catatan)}" oninput="WMSViewsWip.setMasukField('catatan',this.value,true)" placeholder="Shift 1 / Keterangan..." class="w-full h-10 rounded-lg border-border-structural text-xs" />
              </div>
            </div>

            <div class="flex items-center justify-between pt-2 border-t border-border-table">
              <div class="text-xs font-bold text-on-surface">Daftar Komponen WIP Sewing yang Diserahkan</div>
              <button type="button" onclick="WMSViewsWip.addMasukRow()" class="h-8 px-3 rounded-lg bg-primary-container text-white font-bold text-[11px]">+ Tambah Baris Komponen</button>
            </div>

            <div class="overflow-x-auto border border-border-table rounded-xl">
              <table class="wms-table w-full text-left text-[11px]">
                <thead>
                  <tr>
                    <th class="px-2 py-2">Kode Barang *</th>
                    <th class="px-2 py-2">Deskripsi Komponen *</th>
                    <th class="px-2 py-2">PO Internal</th>
                    <th class="px-2 py-2">Brand</th>
                    <th class="px-2 py-2 w-20">Size *</th>
                    <th class="px-2 py-2">Warna</th>
                    <th class="px-2 py-2">Nama Mandarin</th>
                    <th class="px-2 py-2 w-24">Jns Kemasan</th>
                    <th class="px-2 py-2 w-24">Jml Kemasan</th>
                    <th class="px-2 py-2 w-28">Remark</th>
                    <th class="px-2 py-2 w-24">QTY (PCE) *</th>
                    <th class="px-2 py-2 w-8"></th>
                  </tr>
                </thead>
                <tbody>
                  ${_masukItems.map(function (it, idx) {
                    return `
                      <tr>
                        <td class="p-1.5"><input required value="${esc(it.Kode_Barang)}" oninput="WMSViewsWip.updateMasukCell(${idx},'Kode_Barang',this.value)" placeholder="WIP-BB-002" class="w-28 h-8 rounded border-border-structural font-mono-data text-[11px]" /></td>
                        <td class="p-1.5"><input required list="wipKomponenList" value="${esc(it.Deskripsi)}" oninput="WMSViewsWip.updateMasukCell(${idx},'Deskripsi',this.value)" placeholder="Body Atas / Body Bawah / Sensowei" class="w-40 h-8 rounded border-border-structural text-[11px]" /></td>
                        <td class="p-1.5"><input list="wipPoList" value="${esc(it.No_PO_Internal)}" onchange="WMSViewsWip.updateMasukCell(${idx},'No_PO_Internal',this.value)" placeholder="PO Internal" class="w-28 h-8 rounded border-border-structural font-mono-data text-[11px]" /></td>
                        <td class="p-1.5"><input value="${esc(it.Brand)}" oninput="WMSViewsWip.updateMasukCell(${idx},'Brand',this.value)" placeholder="Brand" class="w-24 h-8 rounded border-border-structural text-[11px]" /></td>
                        <td class="p-1.5"><input required list="wipSizeList" value="${esc(it.Size)}" oninput="WMSViewsWip.updateMasukCell(${idx},'Size',this.value)" placeholder='20" / 24"' class="w-20 h-8 rounded border-border-structural font-mono-data font-bold text-[11px]" /></td>
                        <td class="p-1.5"><input value="${esc(it.Warna)}" oninput="WMSViewsWip.updateMasukCell(${idx},'Warna',this.value)" placeholder="Warna" class="w-24 h-8 rounded border-border-structural text-[11px]" /></td>
                        <td class="p-1.5"><input value="${esc(it.Nama_Mandarin)}" oninput="WMSViewsWip.updateMasukCell(${idx},'Nama_Mandarin',this.value)" placeholder="中文名" class="w-24 h-8 rounded border-border-structural text-[11px]" /></td>
                        <td class="p-1.5">
                          <select onchange="WMSViewsWip.updateMasukCell(${idx},'Kemasan',this.value)" class="w-20 h-8 py-0 pl-2 pr-6 rounded border-border-structural font-mono-data font-bold text-[11px]">
                            <option value="BE" ${it.Kemasan !== 'PK' ? 'selected' : ''}>BE</option>
                            <option value="PK" ${it.Kemasan === 'PK' ? 'selected' : ''}>PK</option>
                          </select>
                        </td>
                        <td class="p-1.5"><input type="number" min="0" step="any" value="${esc(it.Jumlah_Kemasan)}" oninput="WMSViewsWip.updateMasukCell(${idx},'Jumlah_Kemasan',this.value)" placeholder="0" class="w-20 h-8 rounded border-border-structural font-mono-data text-[11px]" /></td>
                        <td class="p-1.5">
                          <select onchange="WMSViewsWip.updateMasukCell(${idx},'Remark',this.value)" class="w-28 h-8 py-0 pl-2 pr-6 rounded border-border-structural text-[11px]">
                            <option value="Bulk" ${it.Remark !== 'Allowance' ? 'selected' : ''}>Bulk</option>
                            <option value="Allowance" ${it.Remark === 'Allowance' ? 'selected' : ''}>Allowance</option>
                          </select>
                        </td>
                        <td class="p-1.5"><input required type="number" min="1" step="any" value="${esc(it.Qty_Masuk)}" oninput="WMSViewsWip.updateMasukCell(${idx},'Qty_Masuk',this.value)" placeholder="0" class="w-24 h-8 rounded border-border-structural font-mono-data font-bold text-[11px]" /></td>
                        <td class="p-1 text-center"><button type="button" onclick="WMSViewsWip.removeMasukRow(${idx})" class="text-slate-400 hover:text-red-600"><span class="material-symbols-outlined text-[16px]">delete</span></button></td>
                      </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>

            <div class="flex justify-end gap-2 pt-2">
              <button id="btnSubmitWipMasuk" type="submit" class="h-11 px-6 rounded-lg bg-semantic-emerald hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm">
                <span class="material-symbols-outlined text-[18px]">check_circle</span>Simpan Tanda Terima &amp; Masukkan ke Stok WIP
              </button>
            </div>
          </form>
        ` : `
          <div class="space-y-3">
            <div class="wms-card p-3 flex flex-wrap gap-2 items-center">
              <input id="wipMasukSearch" type="text" value="${esc(_masukFilter.q)}" oninput="WMSViewsWip.setMasukFilter('q',this.value)" placeholder="Cari No. Terima / Pengirim / Penerima / Kode / Komponen / PO..." class="flex-1 min-w-[200px] h-10 rounded-lg border-border-structural text-xs" />
              <select onchange="WMSViewsWip.setMasukFilter('sumber',this.value)" class="h-10 rounded-lg border-border-structural text-xs">
                <option value="">Semua Sumber Masuk</option>
                <option value="Sewing Line 1" ${_masukFilter.sumber === 'Sewing Line 1' ? 'selected' : ''}>Sewing Line 1</option>
                <option value="Sewing Line 2" ${_masukFilter.sumber === 'Sewing Line 2' ? 'selected' : ''}>Sewing Line 2</option>
                <option value="Pabrik Solo" ${_masukFilter.sumber === 'Pabrik Solo' ? 'selected' : ''}>Pabrik Solo (PL Solo)</option>
              </select>
              <button onclick="WMSViewsWip.exportData('masuk','xlsx')" class="h-10 px-3.5 rounded-lg border border-emerald-600 text-emerald-700 font-bold text-xs flex items-center gap-1"><span class="material-symbols-outlined text-[16px]">table_view</span>Excel</button>
            </div>

            <div class="wms-card overflow-x-auto">
              <table class="wms-table w-full text-left text-xs">
                <thead>
                  <tr>
                    <th class="px-3 py-2.5">No. Terima &amp; Tgl</th>
                    <th class="px-3 py-2.5">Sumber Masuk</th>
                    <th class="px-3 py-2.5">Pengirim → Penerima</th>
                    <th class="px-3 py-2.5">Kode &amp; Komponen</th>
                    <th class="px-3 py-2.5">PO / Size / Warna</th>
                    <th class="px-3 py-2.5">Kemasan / Remark</th>
                    <th class="px-3 py-2.5 text-right">Qty (PCE)</th>
                    <th class="px-3 py-2.5 text-right">Tanda Terima</th>
                  </tr>
                </thead>
                <tbody>
                  ${historyRows.map(function (m) {
                    const srcCls = m.Sumber_Masuk === 'Pabrik Solo' ? 'bg-indigo-100 text-indigo-800' : 'bg-emerald-100 text-emerald-800';
                    return `<tr>
                      <td class="px-3 py-2.5 whitespace-nowrap"><div class="font-mono-data font-bold">${esc(m.No_Terima)}</div><div class="text-[10px] text-slate-500">${esc(String(m.Tanggal_Masuk || '').slice(0, 16).replace('T', ' '))}</div></td>
                      <td class="px-3 py-2.5"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${srcCls}">${esc(m.Sumber_Masuk)}</span>${m.No_Packinglist && m.No_Packinglist !== '-' ? `<div class="font-mono-data text-[10px] text-slate-500 mt-0.5">${esc(m.No_Packinglist)}</div>` : ''}</td>
                      <td class="px-3 py-2.5 text-[11px]"><div><strong>Kirim:</strong> ${esc(m.Nama_Pengirim || '-')}</div><div><strong>Terima:</strong> ${esc(m.Nama_Penerima || '-')}</div></td>
                      <td class="px-3 py-2.5"><div class="font-mono-data font-bold">${esc(m.Kode_Barang)}</div><div class="text-[11px] text-on-surface-variant">${esc(m.Deskripsi)}${m.Nama_Mandarin ? ' • ' + esc(m.Nama_Mandarin) : ''}</div></td>
                      <td class="px-3 py-2.5 text-[11px]"><div class="font-mono-data font-bold">${esc(m.No_PO_Internal || '-')} • ${esc(m.Size || '-')}</div><div>${esc(m.Brand || '-')} • ${esc(m.Warna || '-')}</div></td>
                      <td class="px-3 py-2.5 space-x-1">${kemasanPill(m.Kemasan, m.Jumlah_Kemasan)} ${remarkPill(m.Remark)}</td>
                      <td class="px-3 py-2.5 font-mono-data text-right font-extrabold text-emerald-700">+${num(m.Qty_Masuk)} PCE</td>
                      <td class="px-3 py-2.5 text-right whitespace-nowrap space-x-1">
                        <button onclick="WMSViewsWip.printTandaTerima('${esc(m.No_Terima)}')" class="h-8 px-2.5 rounded-lg border border-border-structural hover:bg-slate-50 text-[11px] font-bold inline-flex items-center gap-1"><span class="material-symbols-outlined text-[15px]">print</span>Cetak</button>
                        ${isOwner() ? `<button onclick="WMSViewsWip.openEditMasukModal('${esc(m.No_Terima)}','${esc(m.ID_WIP_Stok)}')" class="h-8 px-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 hover:bg-amber-100 text-[11px] font-bold">Edit</button>` : ''}
                      </td>
                    </tr>`;
                  }).join('') || '<tr><td colspan="8" class="px-4 py-8 text-center text-slate-400">Belum ada riwayat pemasukan WIP Sewing.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        `}
      </div>`;
  }

  function setMasukSub(s) { _masukSub = s; render(); }
  function setMasukField(k, v, noRender) { _masukForm[k] = v; if (!noRender) render(); }
  function setMasukFilter(k, v) {
    _masukFilter[k] = v;
    render();
    if (k === 'q') {
      const el = document.getElementById('wipMasukSearch');
      if (el) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} }
    }
  }
  function addMasukRow() {
    const last = _masukItems[_masukItems.length - 1] || {};
    _masukItems.push(makeEmptyItem(last.No_PO_Internal, last.Brand));
    render();
  }
  function removeMasukRow(idx) {
    if (_masukItems.length <= 1) return;
    _masukItems.splice(idx, 1);
    render();
  }
  function updateMasukCell(idx, k, v) {
    if (!_masukItems[idx]) return;
    _masukItems[idx][k] = v;
    if (k === 'No_PO_Internal') {
      const br = findBrandByPo(v);
      if (br && !_masukItems[idx].Brand) {
        _masukItems[idx].Brand = br;
        render();
      }
    }
  }
  async function submitMasukDirect(e) {
    e.preventDefault();
    if (!_masukForm.pengirim.trim() || !_masukForm.penerima.trim()) {
      global.WMSApp.toast('Nama pengirim dan nama penerima wajib diisi.', 'warning');
      return;
    }
    const btn = document.getElementById('btnSubmitWipMasuk');
    if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }
    const res = await global.WMSApi.call('wip.masuk.create', {
      Tanggal_Masuk: _masukForm.tanggal || todayLocalYmd(),
      Sumber_Masuk: _masukForm.sumber,
      Nama_Pengirim: _masukForm.pengirim.trim(),
      Nama_Penerima: _masukForm.penerima.trim(),
      Kode_Lokator_Tujuan: _masukForm.lokTujuan || 'WIP-SEW',
      Catatan: _masukForm.catatan.trim(),
      items: _masukItems
    });
    if (!res.success) {
      global.WMSApp.toast(res.message || 'Gagal menyimpan tanda terima.', 'error');
      if (btn) { btn.disabled = false; btn.textContent = 'Simpan Tanda Terima & Masukkan ke Stok WIP'; }
      return;
    }
    const wip = getWipState();
    if (res.data && Array.isArray(res.data.lots)) upsertLocalWipLots(res.data.lots);
    if (res.data && Array.isArray(res.data.items)) {
      res.data.items.slice().reverse().forEach(function (it) { wip.masuk.unshift(it); });
    }
    _lastMasukReceipt = res.data;
    _masukItems = [makeEmptyItem()];
    _masukForm.catatan = '';
    global.WMSApp.toast(res.message, 'success');
    render();
    syncWipSilent();
  }

  // ==========================================================================
  // TAB 4: KELUAR WIP SEWING KE PERAKITAN 1, 2, 3, 5, 6
  // ==========================================================================
  function getKeluarPickerLots(stokBaik) {
    const poQuery = String(_keluarPicker.po || '').trim().toLowerCase();
    const qQuery = String(_keluarPicker.q || '').trim().toLowerCase();
    return (stokBaik || []).filter(function (s) {
      if (poQuery && String(s.No_PO_Internal || '').toLowerCase().indexOf(poQuery) === -1) return false;
      if (qQuery) {
        const hay = [s.Kode_Lokator, s.Kode_Barang, s.Deskripsi, s.Nama_Mandarin, s.No_PO_Internal, s.Brand, s.Size, s.Warna, s.Kemasan, s.Remark].join(' ').toLowerCase();
        if (hay.indexOf(qQuery) === -1) return false;
      }
      return true;
    });
  }

  function renderKeluarPickerItemsHtml(pickerLots) {
    return pickerLots.map(function (lot) {
      const inCart = _keluarCart.some(function (c) { return sameKey(c.ID_WIP_Stok, lot.ID_WIP_Stok); });
      return `
        <div class="p-3 flex items-center justify-between gap-2 hover:bg-slate-50">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="font-mono-data font-bold text-xs text-on-surface">${esc(lot.Kode_Barang)}</span>
              <span class="text-xs font-semibold text-on-surface">${esc(lot.Deskripsi)}</span>
              ${kemasanPill(lot.Kemasan, lot.Jumlah_Kemasan)}
              ${remarkPill(lot.Remark)}
            </div>
            <div class="text-[11px] text-on-surface-variant mt-0.5">
              <span class="font-mono-data font-bold">${esc(lot.Kode_Lokator)}</span> • PO: <span class="font-mono-data">${esc(lot.No_PO_Internal || '-')}</span> • Size: <strong class="font-mono-data">${esc(lot.Size || '-')}</strong> • ${esc(lot.Brand || '-')} • <strong>${esc(lot.Warna || '-')}</strong>${lot.Nama_Mandarin ? ' (' + esc(lot.Nama_Mandarin) + ')' : ''}
            </div>
          </div>
          <div class="text-right shrink-0 flex items-center gap-2">
            <div class="font-mono-data font-extrabold text-xs text-emerald-700">${num(lot.Qty_Saldo)} PCE</div>
            <button type="button" onclick="WMSViewsWip.addLotToKeluarCart('${esc(lot.ID_WIP_Stok)}')" class="h-8 px-2.5 rounded-lg text-[11px] font-bold ${inCart ? 'bg-emerald-100 text-emerald-800' : 'bg-secondary-container hover:bg-safety-orange-hover text-white'}">${inCart ? '✓ Dipilih' : '+ Pilih'}</button>
          </div>
        </div>`;
    }).join('') || '<div class="p-6 text-center text-xs text-slate-400">Tidak ada stok WIP kondisi Baik yang cocok.</div>';
  }

  function renderKeluarPickerListOnly() {
    const wip = getWipState();
    const stokBaik = (wip.stok || []).filter(function (s) { return Number(s.Qty_Saldo || 0) > 0 && String(s.Kondisi || 'Baik') !== 'Rijek'; });
    const pickerLots = getKeluarPickerLots(stokBaik);
    const listEl = document.getElementById('wipKeluarLotList');
    const cntEl = document.getElementById('wipKeluarLotCount');
    const clrPoBtn = document.getElementById('btnClearKeluarPo');
    if (listEl) listEl.innerHTML = renderKeluarPickerItemsHtml(pickerLots);
    if (cntEl) cntEl.textContent = pickerLots.length + ' lot tersedia';
    if (clrPoBtn) clrPoBtn.classList.toggle('hidden', !_keluarPicker.po);
  }

  function renderTabKeluar(stokBaik) {
    const wip = getWipState();
    const owner = isOwner();
    const pos = Array.from(new Set(stokBaik.map(function (s) { return s.No_PO_Internal; }))).filter(Boolean).sort();
    const pickerLots = getKeluarPickerLots(stokBaik);

    const histRows = (wip.keluar || []).filter(function (k) {
      if (_keluarFilter.tujuan && !sameKey(k.Tujuan_Perakitan, _keluarFilter.tujuan)) return false;
      if (_keluarFilter.q) {
        const hay = [k.No_Slip_Keluar, k.Tujuan_Perakitan, k.Nama_Peminta, k.Nama_Penyiap, k.Kode_Barang, k.Deskripsi, k.No_PO_Internal, k.Brand, k.Size, k.Warna, k.Nama_Mandarin].join(' ').toLowerCase();
        if (hay.indexOf(_keluarFilter.q.toLowerCase()) === -1) return false;
      }
      return true;
    });

    return `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex gap-1.5 bg-slate-200 p-1 rounded-xl">
            <button onclick="WMSViewsWip.setKeluarSub('form')" class="h-9 px-4 rounded-lg text-xs font-bold ${_keluarSub === 'form' ? 'bg-primary-container text-white' : 'text-on-surface-variant'}">Form Keluar ke Perakitan</button>
            <button onclick="WMSViewsWip.setKeluarSub('history')" class="h-9 px-4 rounded-lg text-xs font-bold ${_keluarSub === 'history' ? 'bg-primary-container text-white' : 'text-on-surface-variant'}">Riwayat Keluar WIP (${(wip.keluar || []).length})</button>
          </div>
        </div>

        ${_lastKeluarSlip && _keluarSub === 'form' ? `
          <div class="p-3.5 rounded-xl bg-sky-50 border border-sky-300 flex flex-wrap items-center justify-between gap-3">
            <div class="text-xs text-sky-950">
              <div class="font-bold">✅ Slip Pengeluaran WIP ${esc(_lastKeluarSlip.No_Slip_Keluar)} berhasil dikirim ke ${esc(_lastKeluarSlip.Tujuan_Perakitan)}!</div>
              <div class="text-[11px]">Peminta: ${esc(_lastKeluarSlip.Nama_Peminta)} • Penyiap: ${esc(_lastKeluarSlip.Nama_Penyiap)}</div>
            </div>
            <button onclick="WMSViewsWip.printSlipKeluar('${esc(_lastKeluarSlip.No_Slip_Keluar)}')" class="h-9 px-4 rounded-lg bg-primary-container text-white font-bold text-xs flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[16px]">print</span>Cetak Slip Keluar WIP (A4)
            </button>
          </div>` : ''}

        ${_keluarSub === 'form' ? `
          <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <!-- Panel Kiri: Pilih Stok dari Lokator Gudang WIP Sewing -->
            <div class="lg:col-span-7 wms-card p-4 space-y-3">
              <div class="flex items-center justify-between">
                <h3 class="text-xs font-bold uppercase tracking-wider text-on-surface">1. Pilih Komponen dari Gudang WIP Sewing (Kondisi Baik)</h3>
                <span id="wipKeluarLotCount" class="text-[11px] font-mono-data text-slate-500">${pickerLots.length} lot tersedia</span>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input id="wipKeluarPickQ" type="text" value="${esc(_keluarPicker.q)}" oninput="WMSViewsWip.setKeluarPicker('q',this.value)" placeholder="Cari Kode / Body Atas / Sensowei / Warna..." class="sm:col-span-2 h-9 rounded-lg border-border-structural text-xs" />
                <div class="relative">
                  <input id="wipKeluarPickPo" type="text" list="wipKeluarActivePoList" value="${esc(_keluarPicker.po)}" oninput="WMSViewsWip.setKeluarPicker('po',this.value)" placeholder="Ketik / Pilih PO..." class="w-full h-9 rounded-lg border-border-structural font-mono-data text-xs pr-7" />
                  <datalist id="wipKeluarActivePoList">${pos.map(function (p) { return `<option value="${esc(p)}"></option>`; }).join('')}</datalist>
                  <button id="btnClearKeluarPo" type="button" onclick="WMSViewsWip.clearKeluarPo()" title="Reset PO" class="${_keluarPicker.po ? '' : 'hidden'} absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"><span class="material-symbols-outlined text-[15px]">close</span></button>
                </div>
              </div>
              <div id="wipKeluarLotList" class="max-h-[430px] overflow-y-auto divide-y divide-border-table border border-border-table rounded-xl">
                ${renderKeluarPickerItemsHtml(pickerLots)}
              </div>
            </div>

            <!-- Panel Kanan: Tujuan Perakitan & Keranjang Pengeluaran -->
            <form onsubmit="WMSViewsWip.submitKeluar(event)" class="lg:col-span-5 wms-card p-4 space-y-3 border-t-4 border-t-secondary-container">
              <h3 class="text-xs font-bold uppercase tracking-wider text-on-surface">2. Tujuan Perakitan &amp; Daftar Keluar</h3>

              <div>
                <label class="block text-[11px] font-bold mb-1.5">Tujuan Unit Perakitan *</label>
                <div class="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                  ${PERAKITAN_LIST.map(function (p) {
                    const act = _keluarForm.tujuan === p;
                    return `<button type="button" onclick="WMSViewsWip.setKeluarField('tujuan','${p}')" class="h-9 px-2 rounded-lg text-[11px] font-bold border transition-all ${act ? 'bg-primary-container text-white border-primary-container' : 'bg-white border-border-structural text-on-surface hover:bg-slate-50'}">${p.replace('Perakitan ', 'Prk ')}</button>`;
                  }).join('')}
                </div>
                <div class="text-[11px] text-sky-800 font-bold mt-1">Tujuan terpilih: ${esc(_keluarForm.tujuan)}</div>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label class="block text-[11px] font-bold mb-1">Tanggal Pengeluaran *</label>
                  <input type="date" required value="${esc(_keluarForm.tanggal || todayLocalYmd())}" onchange="WMSViewsWip.setKeluarField('tanggal',this.value,true)" class="w-full h-9 rounded-lg border-border-structural font-mono-data text-xs" />
                </div>
                <div>
                  <label class="block text-[11px] font-bold mb-1">Nama Peminta (Perakitan) *</label>
                  <input required value="${esc(_keluarForm.peminta)}" oninput="WMSViewsWip.setKeluarField('peminta',this.value,true)" placeholder="Leader / Operator Perakitan" class="w-full h-9 rounded-lg border-border-structural text-xs" />
                </div>
                <div>
                  <label class="block text-[11px] font-bold mb-1">Nama Penyiap (Gudang WIP) *</label>
                  <input required value="${esc(_keluarForm.penyiap)}" oninput="WMSViewsWip.setKeluarField('penyiap',this.value,true)" placeholder="Admin Gudang WIP" class="w-full h-9 rounded-lg border-border-structural text-xs" />
                </div>
              </div>

              <div>
                <label class="block text-[11px] font-bold mb-1">Catatan</label>
                <input value="${esc(_keluarForm.catatan)}" oninput="WMSViewsWip.setKeluarField('catatan',this.value,true)" placeholder="Shift / Keterangan..." class="w-full h-9 rounded-lg border-border-structural text-xs" />
              </div>

              <div class="border-t border-border-table pt-2.5 space-y-2">
                <div class="flex items-center justify-between text-xs font-bold">
                  <span>Keranjang Keluar (${_keluarCart.length} item)</span>
                  ${_keluarCart.length ? `<button type="button" onclick="WMSViewsWip.clearKeluarCart()" class="text-[11px] text-red-600 hover:underline">Kosongkan</button>` : ''}
                </div>
                <div class="max-h-60 overflow-y-auto space-y-2">
                  ${_keluarCart.map(function (c, idx) {
                    return `
                      <div class="p-2.5 rounded-lg bg-slate-50 border border-border-table flex items-center justify-between gap-2">
                        <div class="min-w-0">
                          <div class="font-mono-data font-bold text-xs truncate">${esc(c.Kode_Barang)} — ${esc(c.Deskripsi)}</div>
                          <div class="text-[10px] text-slate-500">${esc(c.No_PO_Internal || '-')} • Size ${esc(c.Size || '-')} • ${esc(c.Warna || '-')} • ${Number(c.Max_Kemasan || 0) > 0 ? num(c.Max_Kemasan) + ' ' : ''}${esc(c.Kemasan)} • Saldo: ${num(c.Max_Saldo)} PCE</div>
                        </div>
                        <div class="flex items-center gap-1.5 shrink-0">
                          <input type="number" min="0" step="any" value="${esc(c.Jumlah_Kemasan)}" oninput="WMSViewsWip.updateKeluarCartKemasan(${idx},this.value)" title="Jumlah Kemasan (${esc(c.Kemasan)})" placeholder="0" class="w-14 h-8 rounded border-border-structural font-mono-data text-xs" />
                          <span class="text-[10px] font-bold text-indigo-700">${esc(c.Kemasan)}</span>
                          <input type="number" required min="1" max="${c.Max_Saldo}" step="any" value="${esc(c.Qty_Keluar)}" oninput="WMSViewsWip.updateKeluarCartQty(${idx},this.value)" class="w-20 h-8 rounded border-border-structural font-mono-data font-bold text-xs" />
                          <span class="text-[10px] font-bold text-slate-500">PCE</span>
                          <button type="button" onclick="WMSViewsWip.removeKeluarCart(${idx})" class="text-slate-400 hover:text-red-600"><span class="material-symbols-outlined text-[16px]">close</span></button>
                        </div>
                      </div>`;
                  }).join('') || '<div class="p-4 rounded-lg border border-dashed border-border-structural text-center text-xs text-slate-400">Klik "+ Pilih" pada komponen di panel kiri.</div>'}
                </div>
              </div>

              <button id="btnSubmitWipKeluar" type="submit" ${_keluarCart.length ? '' : 'disabled style="opacity:.5"'} class="w-full h-11 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs flex items-center justify-center gap-1.5">
                <span class="material-symbols-outlined text-[18px]">local_shipping</span>Kirim ke ${esc(_keluarForm.tujuan)}
              </button>
            </form>
          </div>
        ` : `
          <div class="space-y-3">
            <div class="wms-card p-3 flex flex-wrap gap-2 items-center">
              <input id="wipKeluarSearch" type="text" value="${esc(_keluarFilter.q)}" oninput="WMSViewsWip.setKeluarFilter('q',this.value)" placeholder="Cari No. Slip / Peminta / Kode / Komponen / PO / Warna..." class="flex-1 min-w-[200px] h-10 rounded-lg border-border-structural text-xs" />
              <select onchange="WMSViewsWip.setKeluarFilter('tujuan',this.value)" class="h-10 rounded-lg border-border-structural text-xs">
                <option value="">Semua Perakitan</option>
                ${PERAKITAN_LIST.map(function (p) { return `<option value="${p}" ${_keluarFilter.tujuan === p ? 'selected' : ''}>${p}</option>`; }).join('')}
              </select>
              <button onclick="WMSViewsWip.exportData('keluar','xlsx')" class="h-10 px-3.5 rounded-lg border border-emerald-600 text-emerald-700 font-bold text-xs flex items-center gap-1"><span class="material-symbols-outlined text-[16px]">table_view</span>Excel</button>
            </div>

            <div class="wms-card overflow-x-auto">
              <table class="wms-table w-full text-left text-xs">
                <thead>
                  <tr>
                    <th class="px-3 py-2.5">No. Slip &amp; Tanggal</th>
                    <th class="px-3 py-2.5">Tujuan Perakitan</th>
                    <th class="px-3 py-2.5">Peminta / Penyiap</th>
                    <th class="px-3 py-2.5">Kode &amp; Komponen</th>
                    <th class="px-3 py-2.5">PO / Size / Warna</th>
                    <th class="px-3 py-2.5 text-right">Qty Keluar</th>
                    <th class="px-3 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  ${histRows.map(function (k) {
                    return `<tr>
                      <td class="px-3 py-2.5 whitespace-nowrap"><div class="font-mono-data font-bold">${esc(k.No_Slip_Keluar)}</div><div class="text-[10px] text-slate-500">${esc(String(k.Tanggal_Keluar || '').slice(0, 16).replace('T', ' '))}</div></td>
                      <td class="px-3 py-2.5"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-800">${esc(k.Tujuan_Perakitan)}</span></td>
                      <td class="px-3 py-2.5 text-[11px]"><div><strong>Minta:</strong> ${esc(k.Nama_Peminta)}</div><div><strong>Siap:</strong> ${esc(k.Nama_Penyiap)}</div></td>
                      <td class="px-3 py-2.5"><div class="font-mono-data font-bold">${esc(k.Kode_Barang)}</div><div class="text-[11px] text-on-surface-variant">${esc(k.Deskripsi)}${k.Nama_Mandarin ? ' • ' + esc(k.Nama_Mandarin) : ''}</div></td>
                      <td class="px-3 py-2.5 text-[11px]"><div class="font-mono-data">${esc(k.No_PO_Internal || '-')} • <strong>${esc(k.Size || '-')}</strong> • ${esc(k.Warna || '-')}</div><div class="mt-0.5 space-x-1">${kemasanPill(k.Kemasan, k.Jumlah_Kemasan)} ${remarkPill(k.Remark)}</div></td>
                      <td class="px-3 py-2.5 font-mono-data text-right font-extrabold text-secondary-container">-${num(k.Qty_Keluar)} PCE</td>
                      <td class="px-3 py-2.5 text-right whitespace-nowrap space-x-1">
                        <button onclick="WMSViewsWip.printSlipKeluar('${esc(k.No_Slip_Keluar)}')" class="h-8 px-2.5 rounded-lg border border-border-structural hover:bg-slate-50 text-[11px] font-bold">Slip</button>
                        ${owner ? `<button onclick="WMSViewsWip.openEditKeluarModal('${esc(k.No_Slip_Keluar)}','${esc(k.ID_WIP_Stok)}')" class="h-8 px-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 hover:bg-amber-100 text-[11px] font-bold">Edit</button>` : ''}
                        ${owner ? `<button onclick="WMSViewsWip.cancelKeluar('${esc(k.No_Slip_Keluar)}','${esc(k.ID_WIP_Stok)}')" class="h-8 px-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 hover:bg-red-100 text-[11px] font-bold">Cancel</button>` : ''}
                      </td>
                    </tr>`;
                  }).join('') || '<tr><td colspan="7" class="px-4 py-8 text-center text-slate-400">Belum ada riwayat pengeluaran WIP Sewing.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        `}
      </div>`;
  }

  function setKeluarSub(s) { _keluarSub = s; render(); }
  function setKeluarField(k, v, noRender) { _keluarForm[k] = v; if (!noRender) render(); }
  function setKeluarPicker(k, v) {
    _keluarPicker[k] = v;
    if (document.getElementById('wipKeluarLotList')) {
      renderKeluarPickerListOnly();
    } else {
      render();
    }
  }
  function clearKeluarPo() {
    _keluarPicker.po = '';
    const el = document.getElementById('wipKeluarPickPo');
    if (el) { el.value = ''; el.focus(); }
    renderKeluarPickerListOnly();
  }
  function setKeluarFilter(k, v) {
    _keluarFilter[k] = v;
    render();
    if (k === 'q') {
      const el = document.getElementById('wipKeluarSearch');
      if (el) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} }
    }
  }
  function addLotToKeluarCart(lotId) {
    const lot = (getWipState().stok || []).find(function (s) { return sameKey(s.ID_WIP_Stok, lotId); });
    if (!lot || Number(lot.Qty_Saldo || 0) <= 0) return;
    if (_keluarCart.some(function (c) { return sameKey(c.ID_WIP_Stok, lot.ID_WIP_Stok); })) {
      global.WMSApp.toast('Lot ini sudah ada di keranjang keluar.', 'info');
      return;
    }
    _keluarCart.push({
      ID_WIP_Stok: lot.ID_WIP_Stok,
      Kode_Barang: lot.Kode_Barang,
      Deskripsi: lot.Deskripsi,
      No_PO_Internal: lot.No_PO_Internal,
      Size: lot.Size || '',
      Warna: lot.Warna,
      Kemasan: lot.Kemasan || 'BE',
      Max_Kemasan: Number(lot.Jumlah_Kemasan || 0),
      Jumlah_Kemasan: Number(lot.Jumlah_Kemasan || 0),
      Max_Saldo: Number(lot.Qty_Saldo || 0),
      Qty_Keluar: Number(lot.Qty_Saldo || 0)
    });
    render();
  }
  function updateKeluarCartQty(idx, val) {
    if (_keluarCart[idx]) _keluarCart[idx].Qty_Keluar = val;
  }
  function updateKeluarCartKemasan(idx, val) {
    if (_keluarCart[idx]) _keluarCart[idx].Jumlah_Kemasan = val;
  }
  function removeKeluarCart(idx) { _keluarCart.splice(idx, 1); render(); }
  function clearKeluarCart() { _keluarCart = []; render(); }

  async function submitKeluar(e) {
    e.preventDefault();
    if (!_keluarCart.length) { global.WMSApp.toast('Pilih minimal 1 lot WIP terlebih dahulu.', 'warning'); return; }
    for (let i = 0; i < _keluarCart.length; i++) {
      const c = _keluarCart[i];
      const q = Number(c.Qty_Keluar || 0);
      if (q <= 0 || q > c.Max_Saldo) {
        global.WMSApp.toast('Qty keluar untuk ' + c.Kode_Barang + ' harus antara 1 s/d ' + c.Max_Saldo + ' PCE.', 'warning');
        return;
      }
    }
    const btn = document.getElementById('btnSubmitWipKeluar');
    if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }
    const res = await global.WMSApi.call('wip.keluar.create', {
      Tanggal_Keluar: _keluarForm.tanggal || todayLocalYmd(),
      Tujuan_Perakitan: _keluarForm.tujuan,
      Nama_Peminta: _keluarForm.peminta.trim(),
      Nama_Penyiap: _keluarForm.penyiap.trim(),
      Catatan: _keluarForm.catatan.trim(),
      items: _keluarCart.map(function (c) { return { ID_WIP_Stok: c.ID_WIP_Stok, Qty_Keluar: Number(c.Qty_Keluar), Jumlah_Kemasan: Number(c.Jumlah_Kemasan || 0) }; })
    });
    if (!res.success) {
      global.WMSApp.toast(res.message || 'Gagal menyimpan pengeluaran WIP.', 'error');
      if (btn) { btn.disabled = false; btn.textContent = 'Kirim ke ' + _keluarForm.tujuan; }
      return;
    }
    const wip = getWipState();
    if (res.data && Array.isArray(res.data.updatedLots)) {
      upsertLocalWipLots(res.data.updatedLots);
    } else {
      _keluarCart.forEach(function (c) {
        const lot = wip.stok.find(function (s) { return sameKey(s.ID_WIP_Stok, c.ID_WIP_Stok); });
        if (lot) {
          lot.Qty_Saldo = Math.max(0, Number(lot.Qty_Saldo || 0) - Number(c.Qty_Keluar || 0));
          lot.Jumlah_Kemasan = Math.max(0, Number(lot.Jumlah_Kemasan || 0) - Number(c.Jumlah_Kemasan || 0));
        }
      });
    }
    if (res.data && Array.isArray(res.data.items)) {
      res.data.items.slice().reverse().forEach(function (it) { wip.keluar.unshift(it); });
    }
    _lastKeluarSlip = res.data;
    _keluarCart = [];
    _keluarForm.catatan = '';
    global.WMSApp.toast(res.message, 'success');
    render();
    syncWipSilent();
  }

  async function cancelKeluar(noSlip, idStok) {
    const alasan = prompt('Masukkan alasan pembatalan slip keluar WIP ' + noSlip + ':');
    if (!alasan || !alasan.trim()) return;
    const res = await global.WMSApi.call('wip.keluar.cancel', { No_Slip_Keluar: noSlip, ID_WIP_Stok: idStok, Alasan: alasan.trim() });
    if (!res.success) { global.WMSApp.toast(res.message, 'error'); return; }
    const wip = getWipState();
    const idx = wip.keluar.findIndex(function (k) { return sameKey(k.No_Slip_Keluar, noSlip) && sameKey(k.ID_WIP_Stok, idStok); });
    if (idx > -1) {
      const removed = wip.keluar.splice(idx, 1)[0];
      const lot = wip.stok.find(function (s) { return sameKey(s.ID_WIP_Stok, idStok); });
      if (lot) {
        lot.Qty_Saldo = Number(lot.Qty_Saldo || 0) + Number(removed.Qty_Keluar || 0);
        lot.Jumlah_Kemasan = Number(lot.Jumlah_Kemasan || 0) + Number(removed.Jumlah_Kemasan || 0);
      }
    }
    global.WMSApp.toast(res.message, 'success');
    render();
    syncWipSilent();
  }

  // ==========================================================================
  // TAB 5: RETUR WIP SEWING (2 ARAH: PERAKITAN->WIP & WIP->SEWING/SOLO)
  // ==========================================================================
  function renderTabRetur(activeStok) {
    const wip = getWipState();
    const wipLoks = getWipLocators(_returFormIn.kondisi);
    const recentOutForUnit = (wip.keluar || []).filter(function (k) {
      return sameKey(k.Tujuan_Perakitan, _returFormIn.unit);
    }).slice(0, 15);

    const lotCandidatesOut = activeStok.filter(function (s) {
      if (_returLotFilter.kondisi && !sameKey(s.Kondisi || 'Baik', _returLotFilter.kondisi)) return false;
      if (_returLotFilter.q) {
        const hay = [s.Kode_Lokator, s.Kode_Barang, s.Deskripsi, s.No_PO_Internal, s.Brand, s.Size, s.Warna, s.Nama_Mandarin].join(' ').toLowerCase();
        if (hay.indexOf(_returLotFilter.q.toLowerCase()) === -1) return false;
      }
      return true;
    });
    const selectedLotOut = activeStok.find(function (s) { return sameKey(s.ID_WIP_Stok, _returFormOut.idStok); }) || null;

    const histRows = (wip.retur || []).filter(function (r) {
      if (_returFilter.arah && r.Arah_Retur !== _returFilter.arah) return false;
      if (_returFilter.kondisi && !sameKey(r.Kondisi_Barang, _returFilter.kondisi)) return false;
      if (_returFilter.q) {
        const hay = [r.No_Retur, r.Unit_Terkait, r.Nama_Pengirim, r.Nama_Penerima, r.Kode_Barang, r.Deskripsi, r.No_PO_Internal, r.Size, r.Warna, r.Alasan_Retur].join(' ').toLowerCase();
        if (hay.indexOf(_returFilter.q.toLowerCase()) === -1) return false;
      }
      return true;
    });

    return `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex gap-1.5 bg-slate-200 p-1 rounded-xl">
            <button onclick="WMSViewsWip.setReturSub('form')" class="h-9 px-4 rounded-lg text-xs font-bold ${_returSub === 'form' ? 'bg-primary-container text-white' : 'text-on-surface-variant'}">Input Retur WIP Sewing</button>
            <button onclick="WMSViewsWip.setReturSub('history')" class="h-9 px-4 rounded-lg text-xs font-bold ${_returSub === 'history' ? 'bg-primary-container text-white' : 'text-on-surface-variant'}">Riwayat Retur (${(wip.retur || []).length})</button>
          </div>
        </div>

        ${_returSub === 'form' ? `
          <!-- Pilih Arah Retur -->
          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            <button type="button" onclick="WMSViewsWip.setReturArah('Perakitan_Ke_WIP')" class="p-4 rounded-xl border-2 text-left transition-all flex items-center gap-3 ${_returArah === 'Perakitan_Ke_WIP' ? 'border-secondary-container bg-orange-50/70 shadow-sm' : 'border-border-table bg-white hover:bg-slate-50'}">
              <span class="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${_returArah === 'Perakitan_Ke_WIP' ? 'bg-secondary-container text-white' : 'bg-slate-100 text-slate-600'}"><span class="material-symbols-outlined">keyboard_return</span></span>
              <div>
                <div class="text-xs font-extrabold text-on-surface">Retur dari Perakitan → Gudang WIP Sewing</div>
                <div class="text-[11px] text-on-surface-variant mt-0.5">Dari Perakitan 1, 2, 3, 5, 6 kembali ke Gudang WIP (Kondisi <strong>Baik</strong> atau <strong>Rijek</strong>) — Menambah stok WIP</div>
              </div>
            </button>

            <button type="button" onclick="WMSViewsWip.setReturArah('WIP_Ke_Sewing')" class="p-4 rounded-xl border-2 text-left transition-all flex items-center gap-3 ${_returArah === 'WIP_Ke_Sewing' ? 'border-primary-container bg-slate-100/90 shadow-sm' : 'border-border-table bg-white hover:bg-slate-50'}">
              <span class="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${_returArah === 'WIP_Ke_Sewing' ? 'bg-primary-container text-white' : 'bg-slate-100 text-slate-600'}"><span class="material-symbols-outlined">redo</span></span>
              <div>
                <div class="text-xs font-extrabold text-on-surface">Retur dari Gudang WIP → Sewing Line 1 / Line 2 / Pabrik Solo</div>
                <div class="text-[11px] text-on-surface-variant mt-0.5">Kembalikan komponen dari Gudang WIP Sewing untuk repair/retur — Mengurangi saldo WIP</div>
              </div>
            </button>
          </div>

          ${_returArah === 'Perakitan_Ke_WIP' ? `
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <!-- Panel Referensi Keluar Perakitan (1 klik autofill) -->
              <div class="lg:col-span-5 wms-card p-4 space-y-3">
                <div class="text-xs font-bold uppercase tracking-wider text-on-surface">Isi Cepat dari Riwayat Keluar ${esc(_returFormIn.unit)}</div>
                <p class="text-[11px] text-on-surface-variant">Klik salah satu riwayat di bawah untuk otomatis mengisi atribut komponen, atau ketik langsung di form kanan.</p>
                <div class="max-h-80 overflow-y-auto divide-y divide-border-table border border-border-table rounded-xl">
                  ${recentOutForUnit.map(function (k, idx) {
                    return `
                      <button type="button" onclick="WMSViewsWip.fillReturInFromKeluar('${esc(k.No_Slip_Keluar)}','${esc(k.ID_WIP_Stok)}')" class="w-full p-2.5 text-left hover:bg-orange-50 transition-colors">
                        <div class="flex items-center justify-between gap-2">
                          <span class="font-mono-data font-bold text-xs">${esc(k.Kode_Barang)} — ${esc(k.Deskripsi)}</span>
                          <span class="font-mono-data text-[11px] font-bold text-sky-700">${num(k.Qty_Keluar)} PCE</span>
                        </div>
                        <div class="text-[10px] text-slate-500 mt-0.5">${esc(k.No_Slip_Keluar)} • PO: ${esc(k.No_PO_Internal || '-')} • Size: ${esc(k.Size || '-')} • ${esc(k.Warna || '-')} • ${esc(k.Kemasan)}/${esc(k.Remark)}</div>
                      </button>`;
                  }).join('') || '<div class="p-5 text-center text-xs text-slate-400">Belum ada riwayat pengeluaran ke ' + esc(_returFormIn.unit) + '. Silakan isi form di samping secara manual.</div>'}
                </div>
              </div>

              <!-- Form Retur Perakitan -> Gudang WIP Sewing -->
              <form onsubmit="WMSViewsWip.submitReturIn(event)" class="lg:col-span-7 wms-card p-5 space-y-3.5 border-t-4 border-t-secondary-container">
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label class="block text-[11px] font-bold mb-1">Asal Unit Perakitan *</label>
                    <select onchange="WMSViewsWip.setReturInField('unit',this.value)" class="w-full h-10 rounded-lg border-border-structural text-xs font-bold">
                      ${PERAKITAN_LIST.map(function (p) { return `<option value="${p}" ${_returFormIn.unit === p ? 'selected' : ''}>${p}</option>`; }).join('')}
                    </select>
                  </div>
                  <div>
                    <label class="block text-[11px] font-bold mb-1">Kondisi Barang Retur *</label>
                    <div class="grid grid-cols-2 gap-2">
                      <button type="button" onclick="WMSViewsWip.setReturInKondisi('Baik')" class="h-10 rounded-lg border-2 font-bold text-xs ${_returFormIn.kondisi === 'Baik' ? 'border-emerald-600 bg-emerald-50 text-emerald-800' : 'border-border-structural bg-white text-slate-600'}">✓ Baik</button>
                      <button type="button" onclick="WMSViewsWip.setReturInKondisi('Rijek')" class="h-10 rounded-lg border-2 font-bold text-xs ${_returFormIn.kondisi === 'Rijek' ? 'border-red-600 bg-red-50 text-red-800' : 'border-border-structural bg-white text-slate-600'}">✕ Rijek</button>
                    </div>
                  </div>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label class="block text-[11px] font-bold mb-1">Lokator Tujuan WIP *</label>
                    <select onchange="WMSViewsWip.setReturInField('lokTujuan',this.value,true)" class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs">
                      ${wipLoks.map(function (l) { return `<option value="${esc(l.Kode_Lokator)}" ${sameKey(_returFormIn.lokTujuan, l.Kode_Lokator) ? 'selected' : ''}>${esc(l.Kode_Lokator)} — ${esc(l.Rak_Baris || l.Nama_Zona)}</option>`; }).join('')}
                    </select>
                  </div>
                  <div>
                    <label class="block text-[11px] font-bold mb-1">Yang Mengembalikan (Perakitan) *</label>
                    <input required value="${esc(_returFormIn.pengirim)}" oninput="WMSViewsWip.setReturInField('pengirim',this.value,true)" placeholder="Nama pengembali..." class="w-full h-10 rounded-lg border-border-structural text-xs" />
                  </div>
                  <div>
                    <label class="block text-[11px] font-bold mb-1">Yang Menerima (Gudang WIP) *</label>
                    <input required value="${esc(_returFormIn.penerima)}" oninput="WMSViewsWip.setReturInField('penerima',this.value,true)" placeholder="Admin Gudang WIP..." class="w-full h-10 rounded-lg border-border-structural text-xs" />
                  </div>
                </div>

                <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-border-table">
                  <div>
                    <label class="block text-[11px] font-bold mb-1">Kode Barang *</label>
                    <input required value="${esc(_returFormIn.kode)}" oninput="WMSViewsWip.setReturInField('kode',this.value,true)" placeholder="WIP-BA-001" class="w-full h-9 rounded-lg border-border-structural font-mono-data text-xs" />
                  </div>
                  <div class="sm:col-span-2">
                    <label class="block text-[11px] font-bold mb-1">Deskripsi Komponen *</label>
                    <input required list="wipKomponenList" value="${esc(_returFormIn.deskripsi)}" oninput="WMSViewsWip.setReturInField('deskripsi',this.value,true)" placeholder="Body Atas / Body Bawah / Sensowei" class="w-full h-9 rounded-lg border-border-structural text-xs" />
                  </div>
                  <div>
                    <label class="block text-[11px] font-bold mb-1">QTY Retur (PCE) *</label>
                    <input required type="number" min="1" step="any" value="${esc(_returFormIn.qty)}" oninput="WMSViewsWip.setReturInField('qty',this.value,true)" placeholder="0" class="w-full h-9 rounded-lg border-border-structural font-mono-data font-bold text-xs" />
                  </div>
                  <div>
                    <label class="block text-[11px] font-bold mb-1">PO Internal</label>
                    <input list="wipPoList" value="${esc(_returFormIn.po)}" onchange="WMSViewsWip.setReturInPo(this.value)" class="w-full h-9 rounded-lg border-border-structural font-mono-data text-xs" />
                  </div>
                  <div>
                    <label class="block text-[11px] font-bold mb-1">Brand</label>
                    <input value="${esc(_returFormIn.brand)}" oninput="WMSViewsWip.setReturInField('brand',this.value,true)" class="w-full h-9 rounded-lg border-border-structural text-xs" />
                  </div>
                  <div>
                    <label class="block text-[11px] font-bold mb-1">Size *</label>
                    <input required list="wipSizeList" value="${esc(_returFormIn.size)}" oninput="WMSViewsWip.setReturInField('size',this.value,true)" placeholder='20" / 24"' class="w-full h-9 rounded-lg border-border-structural font-mono-data font-bold text-xs" />
                  </div>
                  <div>
                    <label class="block text-[11px] font-bold mb-1">Warna</label>
                    <input value="${esc(_returFormIn.warna)}" oninput="WMSViewsWip.setReturInField('warna',this.value,true)" class="w-full h-9 rounded-lg border-border-structural text-xs" />
                  </div>
                  <div>
                    <label class="block text-[11px] font-bold mb-1">Nama Mandarin</label>
                    <input value="${esc(_returFormIn.mandarin)}" oninput="WMSViewsWip.setReturInField('mandarin',this.value,true)" class="w-full h-9 rounded-lg border-border-structural text-xs" />
                  </div>
                  <div>
                    <label class="block text-[11px] font-bold mb-1">Jenis Kemasan</label>
                    <select onchange="WMSViewsWip.setReturInField('kemasan',this.value,true)" class="w-full h-9 py-0 pl-2 pr-6 rounded-lg border-border-structural font-mono-data text-xs">
                      <option value="BE" ${_returFormIn.kemasan !== 'PK' ? 'selected' : ''}>BE</option>
                      <option value="PK" ${_returFormIn.kemasan === 'PK' ? 'selected' : ''}>PK</option>
                    </select>
                  </div>
                  <div>
                    <label class="block text-[11px] font-bold mb-1">Jumlah Kemasan</label>
                    <input type="number" min="0" step="any" value="${esc(_returFormIn.jumlahKemasan)}" oninput="WMSViewsWip.setReturInField('jumlahKemasan',this.value,true)" placeholder="0" class="w-full h-9 rounded-lg border-border-structural font-mono-data text-xs" />
                  </div>
                  <div>
                    <label class="block text-[11px] font-bold mb-1">Remark</label>
                    <select onchange="WMSViewsWip.setReturInField('remark',this.value,true)" class="w-full h-9 py-0 pl-2 pr-6 rounded-lg border-border-structural text-xs">
                      <option value="Bulk" ${_returFormIn.remark !== 'Allowance' ? 'selected' : ''}>Bulk</option>
                      <option value="Allowance" ${_returFormIn.remark === 'Allowance' ? 'selected' : ''}>Allowance</option>
                    </select>
                  </div>
                  <div class="col-span-2 sm:col-span-4">
                    <label class="block text-[11px] font-bold mb-1">Alasan Retur *</label>
                    <input required value="${esc(_returFormIn.alasan)}" oninput="WMSViewsWip.setReturInField('alasan',this.value,true)" placeholder="Sisa produksi / Jahitan lepas..." class="w-full h-9 rounded-lg border-border-structural text-xs" />
                  </div>
                </div>

                <div class="flex justify-end pt-2">
                  <button id="btnSubmitReturIn" type="submit" class="h-11 px-6 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs flex items-center gap-1.5">
                    <span class="material-symbols-outlined text-[18px]">assignment_return</span>Simpan Retur dari ${esc(_returFormIn.unit)} (${esc(_returFormIn.kondisi)})
                  </button>
                </div>
              </form>
            </div>
          ` : `
            <!-- ARAH 2: GUDANG WIP SEWING -> SEWING LINE 1 / LINE 2 / PABRIK SOLO -->
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div class="lg:col-span-7 wms-card p-4 space-y-3">
                <div class="text-xs font-bold uppercase tracking-wider text-on-surface">1. Pilih Lot dari Gudang WIP Sewing yang Akan Diretur</div>
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input id="wipReturOutQ" type="text" value="${esc(_returLotFilter.q)}" oninput="WMSViewsWip.setReturLotFilter('q',this.value)" placeholder="Cari Kode / Komponen / PO / Warna..." class="sm:col-span-2 h-9 rounded-lg border-border-structural text-xs" />
                  <select onchange="WMSViewsWip.setReturLotFilter('kondisi',this.value)" class="h-9 rounded-lg border-border-structural text-xs">
                    <option value="">Semua Kondisi</option>
                    <option value="Rijek" ${_returLotFilter.kondisi === 'Rijek' ? 'selected' : ''}>Khusus Rijek</option>
                    <option value="Baik" ${_returLotFilter.kondisi === 'Baik' ? 'selected' : ''}>Khusus Baik</option>
                  </select>
                </div>
                <div class="max-h-96 overflow-y-auto divide-y divide-border-table border border-border-table rounded-xl">
                  ${lotCandidatesOut.map(function (lot) {
                    const sel = sameKey(_returFormOut.idStok, lot.ID_WIP_Stok);
                    return `
                      <button type="button" onclick="WMSViewsWip.selectReturOutLot('${esc(lot.ID_WIP_Stok)}')" class="w-full p-3 text-left flex items-center justify-between gap-2 transition-colors ${sel ? 'bg-orange-50 border-l-4 border-l-secondary-container' : 'hover:bg-slate-50'}">
                        <div class="min-w-0">
                          <div class="flex flex-wrap items-center gap-1.5">
                            <span class="font-mono-data font-bold text-xs">${esc(lot.Kode_Barang)}</span>
                            <span class="text-xs font-semibold">${esc(lot.Deskripsi)}</span>
                            ${kondisiPill(lot.Kondisi)}
                            ${kemasanPill(lot.Kemasan, lot.Jumlah_Kemasan)}
                          </div>
                          <div class="text-[11px] text-slate-500 mt-0.5">${esc(lot.Kode_Lokator)} • PO: ${esc(lot.No_PO_Internal || '-')} • Size: <strong>${esc(lot.Size || '-')}</strong> • ${esc(lot.Warna || '-')} • Sumber: ${esc(lot.Sumber_Terakhir || '-')}</div>
                        </div>
                        <div class="font-mono-data font-extrabold text-xs text-on-surface shrink-0">${num(lot.Qty_Saldo)} PCE</div>
                      </button>`;
                  }).join('') || '<div class="p-6 text-center text-xs text-slate-400">Tidak ada stok WIP tersedia.</div>'}
                </div>
              </div>

              <form onsubmit="WMSViewsWip.submitReturOut(event)" class="lg:col-span-5 wms-card p-5 space-y-3.5 border-t-4 border-t-primary-container">
                <h3 class="text-xs font-bold uppercase tracking-wider text-on-surface">2. Tujuan Retur (Sewing Line / Pabrik Solo)</h3>

                <div>
                  <label class="block text-[11px] font-bold mb-1.5">Tujuan Pengembalian *</label>
                  <div class="grid grid-cols-3 gap-1.5">
                    ${RETUR_SEWING_LIST.map(function (u) {
                      const act = _returFormOut.unit === u;
                      return `<button type="button" onclick="WMSViewsWip.setReturOutField('unit','${u}')" class="h-10 px-2 rounded-lg text-[11px] font-bold border ${act ? 'bg-primary-container text-white border-primary-container' : 'bg-white border-border-structural text-on-surface hover:bg-slate-50'}">${u}</button>`;
                    }).join('')}
                  </div>
                </div>

                ${selectedLotOut ? `
                  <div class="p-3 rounded-xl bg-slate-50 border border-border-table text-xs space-y-1">
                    <div class="flex items-center justify-between">
                      <span class="font-mono-data font-bold">${esc(selectedLotOut.Kode_Barang)} — ${esc(selectedLotOut.Deskripsi)}</span>
                      ${kondisiPill(selectedLotOut.Kondisi)}
                    </div>
                    <div class="text-[11px] text-slate-600">Lokator: <strong>${esc(selectedLotOut.Kode_Lokator)}</strong> • PO: ${esc(selectedLotOut.No_PO_Internal || '-')} • Size: <strong>${esc(selectedLotOut.Size || '-')}</strong> • Warna: ${esc(selectedLotOut.Warna || '-')}</div>
                    <div class="font-mono-data font-extrabold text-emerald-700">Saldo Tersedia: ${num(selectedLotOut.Qty_Saldo)} PCE</div>
                  </div>
                ` : '<div class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">Pilih lot stok di panel kiri terlebih dahulu.</div>'}

                <div class="grid grid-cols-2 gap-2.5">
                  <div>
                    <label class="block text-[11px] font-bold mb-1">QTY Retur (PCE) *</label>
                    <input required type="number" min="1" max="${selectedLotOut ? selectedLotOut.Qty_Saldo : ''}" step="any" value="${esc(_returFormOut.qty)}" oninput="WMSViewsWip.setReturOutField('qty',this.value,true)" placeholder="Jumlah PCE" class="w-full h-10 rounded-lg border-border-structural font-mono-data font-bold text-xs" />
                  </div>
                  <div>
                    <label class="block text-[11px] font-bold mb-1">Jumlah Kemasan (${selectedLotOut ? esc(selectedLotOut.Kemasan || 'BE') : 'BE/PK'})</label>
                    <input type="number" min="0" step="any" value="${esc(_returFormOut.jumlahKemasan)}" oninput="WMSViewsWip.setReturOutField('jumlahKemasan',this.value,true)" placeholder="0" class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs" />
                  </div>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label class="block text-[11px] font-bold mb-1">Pengirim (Gudang WIP) *</label>
                    <input required value="${esc(_returFormOut.pengirim)}" oninput="WMSViewsWip.setReturOutField('pengirim',this.value,true)" class="w-full h-9 rounded-lg border-border-structural text-xs" />
                  </div>
                  <div>
                    <label class="block text-[11px] font-bold mb-1">Penerima (${esc(_returFormOut.unit)}) *</label>
                    <input required value="${esc(_returFormOut.penerima)}" oninput="WMSViewsWip.setReturOutField('penerima',this.value,true)" placeholder="Nama penerima..." class="w-full h-9 rounded-lg border-border-structural text-xs" />
                  </div>
                </div>

                <div>
                  <label class="block text-[11px] font-bold mb-1">Alasan Retur *</label>
                  <input required value="${esc(_returFormOut.alasan)}" oninput="WMSViewsWip.setReturOutField('alasan',this.value,true)" placeholder="Misal: Repair jahitan / Klaim rijek ke Solo..." class="w-full h-9 rounded-lg border-border-structural text-xs" />
                </div>

                <button id="btnSubmitReturOut" type="submit" ${selectedLotOut ? '' : 'disabled style="opacity:.5"'} class="w-full h-11 rounded-lg bg-primary-container hover:bg-inverse-surface text-white font-bold text-xs flex items-center justify-center gap-1.5">
                  <span class="material-symbols-outlined text-[18px]">redo</span>Kirim Retur ke ${esc(_returFormOut.unit)}
                </button>
              </form>
            </div>
          `}
        ` : `
          <!-- Riwayat Retur WIP Sewing -->
          <div class="space-y-3">
            <div class="wms-card p-3 flex flex-wrap gap-2 items-center">
              <input id="wipReturSearch" type="text" value="${esc(_returFilter.q)}" oninput="WMSViewsWip.setReturFilter('q',this.value)" placeholder="Cari No. Retur / Unit / Pengirim / Kode / Komponen / Alasan..." class="flex-1 min-w-[200px] h-10 rounded-lg border-border-structural text-xs" />
              <select onchange="WMSViewsWip.setReturFilter('arah',this.value)" class="h-10 rounded-lg border-border-structural text-xs">
                <option value="">Semua Arah Retur</option>
                <option value="Perakitan_Ke_WIP" ${_returFilter.arah === 'Perakitan_Ke_WIP' ? 'selected' : ''}>Perakitan → Gudang WIP</option>
                <option value="WIP_Ke_Sewing" ${_returFilter.arah === 'WIP_Ke_Sewing' ? 'selected' : ''}>Gudang WIP → Sewing / Solo</option>
              </select>
              <select onchange="WMSViewsWip.setReturFilter('kondisi',this.value)" class="h-10 rounded-lg border-border-structural text-xs">
                <option value="">Semua Kondisi</option>
                <option value="Baik" ${_returFilter.kondisi === 'Baik' ? 'selected' : ''}>Baik</option>
                <option value="Rijek" ${_returFilter.kondisi === 'Rijek' ? 'selected' : ''}>Rijek</option>
              </select>
              <button onclick="WMSViewsWip.exportData('retur','xlsx')" class="h-10 px-3.5 rounded-lg border border-emerald-600 text-emerald-700 font-bold text-xs flex items-center gap-1"><span class="material-symbols-outlined text-[16px]">table_view</span>Excel</button>
            </div>

            <div class="wms-card overflow-x-auto">
              <table class="wms-table w-full text-left text-xs">
                <thead>
                  <tr>
                    <th class="px-3 py-2.5">No. Retur &amp; Tgl</th>
                    <th class="px-3 py-2.5">Arah &amp; Unit</th>
                    <th class="px-3 py-2.5">Kondisi</th>
                    <th class="px-3 py-2.5">Pengirim → Penerima</th>
                    <th class="px-3 py-2.5">Kode &amp; Komponen</th>
                    <th class="px-3 py-2.5">PO / Size / Warna</th>
                    <th class="px-3 py-2.5 text-right">Qty Retur</th>
                    <th class="px-3 py-2.5">Alasan</th>
                    <th class="px-3 py-2.5 text-right">Cetak</th>
                  </tr>
                </thead>
                <tbody>
                  ${histRows.map(function (r) {
                    const isIn = r.Arah_Retur === 'Perakitan_Ke_WIP';
                    return `<tr>
                      <td class="px-3 py-2.5 whitespace-nowrap"><div class="font-mono-data font-bold">${esc(r.No_Retur)}</div><div class="text-[10px] text-slate-500">${esc(String(r.Tanggal_Retur || '').slice(0, 16).replace('T', ' '))}</div></td>
                      <td class="px-3 py-2.5">
                        <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${isIn ? 'bg-emerald-100 text-emerald-800' : 'bg-indigo-100 text-indigo-800'}">${isIn ? 'Perakitan → WIP' : 'WIP → Sewing/Solo'}</span>
                        <div class="text-[11px] font-bold mt-0.5">${esc(r.Unit_Terkait)} <span class="font-mono-data font-normal text-slate-500">(${esc(r.Kode_Lokator)})</span></div>
                      </td>
                      <td class="px-3 py-2.5">${kondisiPill(r.Kondisi_Barang)}</td>
                      <td class="px-3 py-2.5 text-[11px]"><div><strong>Kirim:</strong> ${esc(r.Nama_Pengirim)}</div><div><strong>Terima:</strong> ${esc(r.Nama_Penerima)}</div></td>
                      <td class="px-3 py-2.5"><div class="font-mono-data font-bold">${esc(r.Kode_Barang)}</div><div class="text-[11px] text-slate-500">${esc(r.Deskripsi)}</div></td>
                      <td class="px-3 py-2.5 text-[11px]"><div class="font-mono-data">${esc(r.No_PO_Internal || '-')} • <strong>${esc(r.Size || '-')}</strong> • ${esc(r.Warna || '-')}</div><div class="mt-0.5 space-x-1">${kemasanPill(r.Kemasan, r.Jumlah_Kemasan)} ${remarkPill(r.Remark)}</div></td>
                      <td class="px-3 py-2.5 font-mono-data text-right font-extrabold ${isIn ? 'text-emerald-700' : 'text-red-700'}">${isIn ? '+' : '-'}${num(r.Qty_Retur)} PCE</td>
                      <td class="px-3 py-2.5 text-[11px] max-w-[180px]">${esc(r.Alasan_Retur || '-')}</td>
                      <td class="px-3 py-2.5 text-right whitespace-nowrap space-x-1">
                        <button onclick="WMSViewsWip.printBuktiRetur('${esc(r.No_Retur)}')" class="h-8 px-2.5 rounded-lg border border-border-structural hover:bg-slate-50 text-[11px] font-bold">Bukti</button>
                        ${isOwner() ? `<button onclick="WMSViewsWip.openEditReturModal('${esc(r.No_Retur)}')" class="h-8 px-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 hover:bg-amber-100 text-[11px] font-bold">Edit</button>` : ''}
                      </td>
                    </tr>`;
                  }).join('') || '<tr><td colspan="9" class="px-4 py-8 text-center text-slate-400">Belum ada riwayat retur WIP Sewing.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        `}
      </div>`;
  }

  function setReturSub(s) { _returSub = s; render(); }
  function setReturArah(a) { _returArah = a; render(); }
  function setReturInField(k, v, noRender) { _returFormIn[k] = v; if (!noRender) render(); }
  function setReturInKondisi(kond) {
    _returFormIn.kondisi = kond;
    _returFormIn.lokTujuan = kond === 'Rijek' ? 'WIP-SEW-RJ' : 'WIP-SEW';
    render();
  }
  function setReturInPo(poVal) {
    _returFormIn.po = poVal;
    const br = findBrandByPo(poVal);
    if (br && !_returFormIn.brand) _returFormIn.brand = br;
    render();
  }
  function fillReturInFromKeluar(noSlip, idStok) {
    const k = (getWipState().keluar || []).find(function (x) { return sameKey(x.No_Slip_Keluar, noSlip) && sameKey(x.ID_WIP_Stok, idStok); });
    if (!k) return;
    _returFormIn.kode = k.Kode_Barang || '';
    _returFormIn.deskripsi = k.Deskripsi || '';
    _returFormIn.po = k.No_PO_Internal || '';
    _returFormIn.brand = k.Brand || '';
    _returFormIn.size = k.Size || '';
    _returFormIn.warna = k.Warna || '';
    _returFormIn.mandarin = k.Nama_Mandarin || '';
    _returFormIn.kemasan = k.Kemasan || 'BE';
    _returFormIn.remark = k.Remark || 'Bulk';
    _returFormIn.pengirim = _returFormIn.pengirim || k.Nama_Peminta || '';
    render();
    global.WMSApp.toast('Data komponen diisi dari slip ' + noSlip, 'info');
  }
  function setReturOutField(k, v, noRender) { _returFormOut[k] = v; if (!noRender) render(); }
  function selectReturOutLot(lotId) {
    _returFormOut.idStok = lotId;
    const lot = (getWipState().stok || []).find(function (s) { return sameKey(s.ID_WIP_Stok, lotId); });
    if (lot) {
      _returFormOut.qty = String(lot.Qty_Saldo || '');
      _returFormOut.jumlahKemasan = String(lot.Jumlah_Kemasan || '');
    }
    render();
  }
  function setReturLotFilter(k, v) {
    _returLotFilter[k] = v;
    render();
    if (k === 'q') {
      const el = document.getElementById('wipReturOutQ');
      if (el) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} }
    }
  }
  function setReturFilter(k, v) {
    _returFilter[k] = v;
    render();
    if (k === 'q') {
      const el = document.getElementById('wipReturSearch');
      if (el) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} }
    }
  }

  async function submitReturIn(e) {
    e.preventDefault();
    const btn = document.getElementById('btnSubmitReturIn');
    if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }
    const res = await global.WMSApi.call('wip.retur.create', {
      Arah_Retur: 'Perakitan_Ke_WIP',
      Unit_Terkait: _returFormIn.unit,
      Kondisi_Barang: _returFormIn.kondisi,
      Kode_Lokator: _returFormIn.lokTujuan,
      Nama_Pengirim: _returFormIn.pengirim.trim(),
      Nama_Penerima: _returFormIn.penerima.trim(),
      Kode_Barang: _returFormIn.kode.trim(),
      Deskripsi: _returFormIn.deskripsi.trim(),
      No_PO_Internal: _returFormIn.po.trim(),
      Brand: _returFormIn.brand.trim(),
      Size: _returFormIn.size.trim(),
      Qty_Retur: Number(_returFormIn.qty || 0),
      Kemasan: _returFormIn.kemasan,
      Jumlah_Kemasan: Number(_returFormIn.jumlahKemasan || 0),
      Warna: _returFormIn.warna.trim(),
      Nama_Mandarin: _returFormIn.mandarin.trim(),
      Remark: _returFormIn.remark,
      Alasan_Retur: _returFormIn.alasan.trim()
    });
    if (!res.success) {
      global.WMSApp.toast(res.message || 'Gagal mencatat retur dari Perakitan.', 'error');
      if (btn) { btn.disabled = false; btn.textContent = 'Simpan Retur'; }
      return;
    }
    const wip = getWipState();
    if (res.data) wip.retur.unshift(res.data);
    _returFormIn.qty = '';
    _returFormIn.jumlahKemasan = '';
    _returFormIn.alasan = '';
    global.WMSApp.toast(res.message, 'success');
    render();
    syncWipSilent();
  }

  async function submitReturOut(e) {
    e.preventDefault();
    if (!_returFormOut.idStok) { global.WMSApp.toast('Pilih lot WIP yang akan diretur terlebih dahulu.', 'warning'); return; }
    const btn = document.getElementById('btnSubmitReturOut');
    if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }
    const res = await global.WMSApi.call('wip.retur.create', {
      Arah_Retur: 'WIP_Ke_Sewing',
      Unit_Terkait: _returFormOut.unit,
      ID_WIP_Stok: _returFormOut.idStok,
      Nama_Pengirim: _returFormOut.pengirim.trim(),
      Nama_Penerima: _returFormOut.penerima.trim(),
      Qty_Retur: Number(_returFormOut.qty || 0),
      Jumlah_Kemasan: Number(_returFormOut.jumlahKemasan || 0),
      Alasan_Retur: _returFormOut.alasan.trim()
    });
    if (!res.success) {
      global.WMSApp.toast(res.message || 'Gagal mencatat retur ke Sewing/Solo.', 'error');
      if (btn) { btn.disabled = false; btn.textContent = 'Kirim Retur'; }
      return;
    }
    const wip = getWipState();
    if (res.data) {
      wip.retur.unshift(res.data);
      const lot = wip.stok.find(function (s) { return sameKey(s.ID_WIP_Stok, _returFormOut.idStok); });
      if (lot) {
        lot.Qty_Saldo = Math.max(0, Number(lot.Qty_Saldo || 0) - Number(_returFormOut.qty || 0));
        lot.Jumlah_Kemasan = Math.max(0, Number(lot.Jumlah_Kemasan || 0) - Number(_returFormOut.jumlahKemasan || 0));
      }
    }
    _returFormOut.idStok = '';
    _returFormOut.qty = '';
    _returFormOut.jumlahKemasan = '';
    _returFormOut.alasan = '';
    global.WMSApp.toast(res.message, 'success');
    render();
    syncWipSilent();
  }

  // ==========================================================================
  // MENU EDIT KHUSUS OWNER (KELUAR, MASUK, RETUR, & LOT STOK WIP)
  // ==========================================================================
  function openEditKeluarModal(noSlip, idStok) {
    if (!isOwner()) return;
    const wip = getWipState();
    const row = (wip.keluar || []).find(function (k) { return sameKey(k.No_Slip_Keluar, noSlip) && sameKey(k.ID_WIP_Stok, idStok); });
    if (!row) { global.WMSApp.toast('Baris transaksi keluar WIP tidak ditemukan.', 'error'); return; }
    const slipCount = (wip.keluar || []).filter(function (k) { return sameKey(k.No_Slip_Keluar, noSlip); }).length;

    global.WMSApp.openModal(`
      <div class="px-5 py-4 bg-primary-container text-white flex items-center justify-between shrink-0">
        <div>
          <h3 class="font-bold text-sm">Edit Pengeluaran WIP (Khusus Owner)</h3>
          <p class="text-[11px] text-slate-300 font-mono-data">${esc(row.No_Slip_Keluar)} • ${esc(row.Kode_Barang)} — ${esc(row.Deskripsi)} (Size ${esc(row.Size || '-')})</p>
        </div>
        <button onclick="WMSApp.closeModal()" class="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center"><span class="material-symbols-outlined">close</span></button>
      </div>
      <form onsubmit="WMSViewsWip.submitEditKeluar(event,'${esc(row.No_Slip_Keluar)}','${esc(row.ID_WIP_Stok)}')" class="p-5 overflow-y-auto space-y-3.5">
        <div class="p-3 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-950">
          Perubahan <strong>Qty Keluar (PCE)</strong> &amp; <strong>Jumlah Kemasan</strong> otomatis menyesuaikan saldo lot stok Gudang WIP terkait dan tercatat di Audit Log.
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-[11px] font-bold mb-1">Tanggal Pengeluaran *</label>
            <input id="wipEdKelTgl" type="date" required value="${esc(String(row.Tanggal_Keluar || '').slice(0, 10))}" class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Tujuan Perakitan *</label>
            <select id="wipEdKelTuj" class="w-full h-10 rounded-lg border-border-structural text-xs font-bold">
              ${PERAKITAN_LIST.map(function (p) { return `<option value="${p}" ${sameKey(row.Tujuan_Perakitan, p) ? 'selected' : ''}>${p}</option>`; }).join('')}
            </select>
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Nama Peminta *</label>
            <input id="wipEdKelPem" required value="${esc(row.Nama_Peminta)}" class="w-full h-10 rounded-lg border-border-structural text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Nama Penyiap *</label>
            <input id="wipEdKelPen" required value="${esc(row.Nama_Penyiap)}" class="w-full h-10 rounded-lg border-border-structural text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Qty Keluar (PCE) *</label>
            <input id="wipEdKelQty" type="number" min="1" step="any" required value="${Number(row.Qty_Keluar || 0)}" class="w-full h-10 rounded-lg border-border-structural font-mono-data font-bold text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Jumlah Kemasan (${esc(row.Kemasan || 'BE')})</label>
            <input id="wipEdKelKem" type="number" min="0" step="any" value="${Number(row.Jumlah_Kemasan || 0)}" class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs" />
          </div>
        </div>
        <div>
          <label class="block text-[11px] font-bold mb-1">Catatan</label>
          <input id="wipEdKelCat" value="${esc(row.Catatan || '')}" class="w-full h-10 rounded-lg border-border-structural text-xs" />
        </div>
        ${slipCount > 1 ? `
          <label class="flex items-center gap-2 p-2.5 rounded-lg bg-slate-50 border border-border-table text-xs cursor-pointer">
            <input id="wipEdKelAllSlip" type="checkbox" class="rounded border-border-structural text-secondary-container" />
            <span>Terapkan perubahan <strong>Tanggal, Tujuan, Peminta &amp; Penyiap</strong> ke seluruh <strong>${slipCount} baris</strong> dalam slip ${esc(row.No_Slip_Keluar)}.</span>
          </label>
        ` : ''}
        <div class="flex justify-end gap-2 pt-2 border-t border-border-table">
          <button type="button" onclick="WMSApp.closeModal()" class="h-10 px-4 rounded-lg border border-border-structural text-xs font-bold">Batal</button>
          <button id="btnSaveEdKel" type="submit" class="h-10 px-5 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs">Simpan Perubahan</button>
        </div>
      </form>
    `, 'max-w-xl');
  }

  async function submitEditKeluar(e, noSlip, idStok) {
    e.preventDefault();
    const btn = document.getElementById('btnSaveEdKel');
    if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }
    const applyAll = !!(document.getElementById('wipEdKelAllSlip') && document.getElementById('wipEdKelAllSlip').checked);
    const payload = {
      No_Slip_Keluar: noSlip,
      ID_WIP_Stok: idStok,
      Tanggal_Keluar: document.getElementById('wipEdKelTgl').value,
      Tujuan_Perakitan: document.getElementById('wipEdKelTuj').value,
      Nama_Peminta: document.getElementById('wipEdKelPem').value.trim(),
      Nama_Penyiap: document.getElementById('wipEdKelPen').value.trim(),
      Qty_Keluar: Number(document.getElementById('wipEdKelQty').value || 0),
      Jumlah_Kemasan: Number(document.getElementById('wipEdKelKem').value || 0),
      Catatan: document.getElementById('wipEdKelCat').value.trim(),
      applyToAllSlip: applyAll
    };
    const res = await global.WMSApi.call('wip.keluar.update', payload);
    if (!res.success) {
      global.WMSApp.toast(res.message || 'Gagal memperbarui pengeluaran WIP.', 'error');
      if (btn) { btn.disabled = false; btn.textContent = 'Simpan Perubahan'; }
      return;
    }
    const wip = getWipState();
    const p = (res.data && res.data.patch) || payload;
    (wip.keluar || []).forEach(function (k) {
      if (!sameKey(k.No_Slip_Keluar, noSlip)) return;
      if (sameKey(k.ID_WIP_Stok, idStok)) {
        Object.assign(k, p);
      } else if (applyAll) {
        k.Tanggal_Keluar = p.Tanggal_Keluar;
        k.Tujuan_Perakitan = p.Tujuan_Perakitan;
        k.Nama_Peminta = p.Nama_Peminta;
        k.Nama_Penyiap = p.Nama_Penyiap;
      }
    });
    if (res.data && res.data.updatedLot) upsertLocalWipLots([res.data.updatedLot]);
    global.WMSApp.closeModal();
    global.WMSApp.toast(res.message, 'success');
    render();
    syncWipSilent();
  }

  function openEditMasukModal(noTerima, idStok) {
    if (!isOwner()) return;
    const row = (getWipState().masuk || []).find(function (m) { return sameKey(m.No_Terima, noTerima) && sameKey(m.ID_WIP_Stok, idStok); });
    if (!row) { global.WMSApp.toast('Baris transaksi masuk WIP tidak ditemukan.', 'error'); return; }

    global.WMSApp.openModal(`
      <div class="px-5 py-4 bg-primary-container text-white flex items-center justify-between shrink-0">
        <div>
          <h3 class="font-bold text-sm">Edit Pemasukan WIP (Khusus Owner)</h3>
          <p class="text-[11px] text-slate-300 font-mono-data">${esc(row.No_Terima)} • ${esc(row.Kode_Barang)} — ${esc(row.Deskripsi)} (Size ${esc(row.Size || '-')})</p>
        </div>
        <button onclick="WMSApp.closeModal()" class="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center"><span class="material-symbols-outlined">close</span></button>
      </div>
      <form onsubmit="WMSViewsWip.submitEditMasuk(event,'${esc(row.No_Terima)}','${esc(row.ID_WIP_Stok)}')" class="p-5 overflow-y-auto space-y-3.5">
        <div class="p-3 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-950">
          Perubahan <strong>Qty Masuk (PCE)</strong> &amp; <strong>Jumlah Kemasan</strong> otomatis menyinkronkan saldo stok Gudang WIP terkait.
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-[11px] font-bold mb-1">Tanggal Masuk *</label>
            <input id="wipEdMasTgl" type="date" required value="${esc(String(row.Tanggal_Masuk || '').slice(0, 10))}" class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Sumber Masuk *</label>
            <select id="wipEdMasSrc" class="w-full h-10 rounded-lg border-border-structural text-xs font-bold">
              ${['Sewing Line 1', 'Sewing Line 2', 'Pabrik Solo'].map(function (s) { return `<option value="${s}" ${sameKey(row.Sumber_Masuk, s) ? 'selected' : ''}>${s}</option>`; }).join('')}
            </select>
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Nama Pengirim *</label>
            <input id="wipEdMasKrm" required value="${esc(row.Nama_Pengirim || '')}" class="w-full h-10 rounded-lg border-border-structural text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Nama Penerima *</label>
            <input id="wipEdMasTrm" required value="${esc(row.Nama_Penerima || '')}" class="w-full h-10 rounded-lg border-border-structural text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Qty Masuk (PCE) *</label>
            <input id="wipEdMasQty" type="number" min="1" step="any" required value="${Number(row.Qty_Masuk || 0)}" class="w-full h-10 rounded-lg border-border-structural font-mono-data font-bold text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Jumlah Kemasan (${esc(row.Kemasan || 'BE')})</label>
            <input id="wipEdMasKem" type="number" min="0" step="any" value="${Number(row.Jumlah_Kemasan || 0)}" class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs" />
          </div>
        </div>
        <div>
          <label class="block text-[11px] font-bold mb-1">Catatan</label>
          <input id="wipEdMasCat" value="${esc(row.Catatan || '')}" class="w-full h-10 rounded-lg border-border-structural text-xs" />
        </div>
        <div class="flex justify-end gap-2 pt-2 border-t border-border-table">
          <button type="button" onclick="WMSApp.closeModal()" class="h-10 px-4 rounded-lg border border-border-structural text-xs font-bold">Batal</button>
          <button id="btnSaveEdMas" type="submit" class="h-10 px-5 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs">Simpan Perubahan</button>
        </div>
      </form>
    `, 'max-w-xl');
  }

  async function submitEditMasuk(e, noTerima, idStok) {
    e.preventDefault();
    const btn = document.getElementById('btnSaveEdMas');
    if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }
    const payload = {
      No_Terima: noTerima,
      ID_WIP_Stok: idStok,
      Tanggal_Masuk: document.getElementById('wipEdMasTgl').value,
      Sumber_Masuk: document.getElementById('wipEdMasSrc').value,
      Nama_Pengirim: document.getElementById('wipEdMasKrm').value.trim(),
      Nama_Penerima: document.getElementById('wipEdMasTrm').value.trim(),
      Qty_Masuk: Number(document.getElementById('wipEdMasQty').value || 0),
      Jumlah_Kemasan: Number(document.getElementById('wipEdMasKem').value || 0),
      Catatan: document.getElementById('wipEdMasCat').value.trim()
    };
    const res = await global.WMSApi.call('wip.masuk.update', payload);
    if (!res.success) {
      global.WMSApp.toast(res.message || 'Gagal memperbarui pemasukan WIP.', 'error');
      if (btn) { btn.disabled = false; btn.textContent = 'Simpan Perubahan'; }
      return;
    }
    const row = (getWipState().masuk || []).find(function (m) { return sameKey(m.No_Terima, noTerima) && sameKey(m.ID_WIP_Stok, idStok); });
    if (row) Object.assign(row, (res.data && res.data.patch) || payload);
    if (res.data && res.data.updatedLot) upsertLocalWipLots([res.data.updatedLot]);
    global.WMSApp.closeModal();
    global.WMSApp.toast(res.message, 'success');
    render();
    syncWipSilent();
  }

  function openEditReturModal(noRetur) {
    if (!isOwner()) return;
    const row = (getWipState().retur || []).find(function (r) { return sameKey(r.No_Retur, noRetur); });
    if (!row) { global.WMSApp.toast('Data retur WIP tidak ditemukan.', 'error'); return; }
    const unitOpts = row.Arah_Retur === 'Perakitan_Ke_WIP' ? PERAKITAN_LIST : RETUR_SEWING_LIST;

    global.WMSApp.openModal(`
      <div class="px-5 py-4 bg-primary-container text-white flex items-center justify-between shrink-0">
        <div>
          <h3 class="font-bold text-sm">Edit Retur WIP (Khusus Owner)</h3>
          <p class="text-[11px] text-slate-300 font-mono-data">${esc(row.No_Retur)} • ${esc(row.Kode_Barang)} — ${esc(row.Deskripsi)}</p>
        </div>
        <button onclick="WMSApp.closeModal()" class="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center"><span class="material-symbols-outlined">close</span></button>
      </div>
      <form onsubmit="WMSViewsWip.submitEditRetur(event,'${esc(row.No_Retur)}')" class="p-5 overflow-y-auto space-y-3.5">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-[11px] font-bold mb-1">Tanggal Retur *</label>
            <input id="wipEdRetTgl" type="date" required value="${esc(String(row.Tanggal_Retur || '').slice(0, 10))}" class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Unit Terkait *</label>
            <select id="wipEdRetUnit" class="w-full h-10 rounded-lg border-border-structural text-xs font-bold">
              ${unitOpts.map(function (u) { return `<option value="${u}" ${sameKey(row.Unit_Terkait, u) ? 'selected' : ''}>${u}</option>`; }).join('')}
            </select>
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Nama Pengirim *</label>
            <input id="wipEdRetKrm" required value="${esc(row.Nama_Pengirim || '')}" class="w-full h-10 rounded-lg border-border-structural text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Nama Penerima *</label>
            <input id="wipEdRetTrm" required value="${esc(row.Nama_Penerima || '')}" class="w-full h-10 rounded-lg border-border-structural text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Qty Retur (PCE) *</label>
            <input id="wipEdRetQty" type="number" min="1" step="any" required value="${Number(row.Qty_Retur || 0)}" class="w-full h-10 rounded-lg border-border-structural font-mono-data font-bold text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Jumlah Kemasan (${esc(row.Kemasan || 'BE')})</label>
            <input id="wipEdRetKem" type="number" min="0" step="any" value="${Number(row.Jumlah_Kemasan || 0)}" class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs" />
          </div>
        </div>
        <div>
          <label class="block text-[11px] font-bold mb-1">Alasan Retur</label>
          <input id="wipEdRetAlsn" value="${esc(row.Alasan_Retur || '')}" class="w-full h-10 rounded-lg border-border-structural text-xs" />
        </div>
        <div class="flex justify-end gap-2 pt-2 border-t border-border-table">
          <button type="button" onclick="WMSApp.closeModal()" class="h-10 px-4 rounded-lg border border-border-structural text-xs font-bold">Batal</button>
          <button id="btnSaveEdRet" type="submit" class="h-10 px-5 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs">Simpan Perubahan</button>
        </div>
      </form>
    `, 'max-w-xl');
  }

  async function submitEditRetur(e, noRetur) {
    e.preventDefault();
    const btn = document.getElementById('btnSaveEdRet');
    if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }
    const payload = {
      No_Retur: noRetur,
      Tanggal_Retur: document.getElementById('wipEdRetTgl').value,
      Unit_Terkait: document.getElementById('wipEdRetUnit').value,
      Nama_Pengirim: document.getElementById('wipEdRetKrm').value.trim(),
      Nama_Penerima: document.getElementById('wipEdRetTrm').value.trim(),
      Qty_Retur: Number(document.getElementById('wipEdRetQty').value || 0),
      Jumlah_Kemasan: Number(document.getElementById('wipEdRetKem').value || 0),
      Alasan_Retur: document.getElementById('wipEdRetAlsn').value.trim()
    };
    const res = await global.WMSApi.call('wip.retur.update', payload);
    if (!res.success) {
      global.WMSApp.toast(res.message || 'Gagal memperbarui retur WIP.', 'error');
      if (btn) { btn.disabled = false; btn.textContent = 'Simpan Perubahan'; }
      return;
    }
    const row = (getWipState().retur || []).find(function (r) { return sameKey(r.No_Retur, noRetur); });
    if (row) Object.assign(row, (res.data && res.data.patch) || payload);
    if (res.data && res.data.updatedLot) upsertLocalWipLots([res.data.updatedLot]);
    global.WMSApp.closeModal();
    global.WMSApp.toast(res.message, 'success');
    render();
    syncWipSilent();
  }

  function openEditStokModal(idStok) {
    if (!isOwner()) return;
    const lot = (getWipState().stok || []).find(function (s) { return sameKey(s.ID_WIP_Stok, idStok); });
    if (!lot) { global.WMSApp.toast('Lot stok WIP tidak ditemukan.', 'error'); return; }
    const wipLoks = getWipLocators(lot.Kondisi);

    global.WMSApp.openModal(`
      <div class="px-5 py-4 bg-primary-container text-white flex items-center justify-between shrink-0">
        <div>
          <h3 class="font-bold text-sm">Edit Data Lot Stok WIP (Khusus Owner)</h3>
          <p class="text-[11px] text-slate-300 font-mono-data">${esc(lot.ID_WIP_Stok)}</p>
        </div>
        <button onclick="WMSApp.closeModal()" class="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center"><span class="material-symbols-outlined">close</span></button>
      </div>
      <form onsubmit="WMSViewsWip.submitEditStok(event,'${esc(lot.ID_WIP_Stok)}')" class="p-5 overflow-y-auto space-y-3">
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          <div>
            <label class="block text-[11px] font-bold mb-1">Lokator WIP *</label>
            <select id="wipEdStLok" class="w-full h-9 rounded-lg border-border-structural font-mono-data text-xs">
              ${wipLoks.map(function (l) { return `<option value="${esc(l.Kode_Lokator)}" ${sameKey(lot.Kode_Lokator, l.Kode_Lokator) ? 'selected' : ''}>${esc(l.Kode_Lokator)}</option>`; }).join('')}
            </select>
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Kondisi *</label>
            <select id="wipEdStKond" class="w-full h-9 rounded-lg border-border-structural text-xs font-bold">
              <option value="Baik" ${lot.Kondisi !== 'Rijek' ? 'selected' : ''}>Baik</option>
              <option value="Rijek" ${lot.Kondisi === 'Rijek' ? 'selected' : ''}>Rijek</option>
            </select>
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Kode Barang *</label>
            <input id="wipEdStKode" required value="${esc(lot.Kode_Barang)}" class="w-full h-9 rounded-lg border-border-structural font-mono-data text-xs" />
          </div>
          <div class="col-span-2">
            <label class="block text-[11px] font-bold mb-1">Deskripsi Komponen *</label>
            <input id="wipEdStDesk" required list="wipKomponenList" value="${esc(lot.Deskripsi)}" class="w-full h-9 rounded-lg border-border-structural text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Size *</label>
            <input id="wipEdStSize" required list="wipSizeList" value="${esc(lot.Size || '')}" class="w-full h-9 rounded-lg border-border-structural font-mono-data font-bold text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">PO Internal</label>
            <input id="wipEdStPo" list="wipPoList" value="${esc(lot.No_PO_Internal || '')}" class="w-full h-9 rounded-lg border-border-structural font-mono-data text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Brand</label>
            <input id="wipEdStBrand" value="${esc(lot.Brand || '')}" class="w-full h-9 rounded-lg border-border-structural text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Warna</label>
            <input id="wipEdStWarna" value="${esc(lot.Warna || '')}" class="w-full h-9 rounded-lg border-border-structural text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Nama Mandarin</label>
            <input id="wipEdStZh" value="${esc(lot.Nama_Mandarin || '')}" class="w-full h-9 rounded-lg border-border-structural text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Jenis Kemasan</label>
            <select id="wipEdStKem" class="w-full h-9 py-0 pl-2 pr-6 rounded-lg border-border-structural font-mono-data text-xs">
              <option value="BE" ${lot.Kemasan !== 'PK' ? 'selected' : ''}>BE</option>
              <option value="PK" ${lot.Kemasan === 'PK' ? 'selected' : ''}>PK</option>
            </select>
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Jumlah Kemasan</label>
            <input id="wipEdStJmlKem" type="number" min="0" step="any" value="${Number(lot.Jumlah_Kemasan || 0)}" class="w-full h-9 rounded-lg border-border-structural font-mono-data text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Remark</label>
            <select id="wipEdStRem" class="w-full h-9 py-0 pl-2 pr-6 rounded-lg border-border-structural text-xs">
              <option value="Bulk" ${lot.Remark !== 'Allowance' ? 'selected' : ''}>Bulk</option>
              <option value="Allowance" ${lot.Remark === 'Allowance' ? 'selected' : ''}>Allowance</option>
            </select>
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Qty Saldo (PCE) *</label>
            <input id="wipEdStQty" type="number" min="0" step="any" required value="${Number(lot.Qty_Saldo || 0)}" class="w-full h-9 rounded-lg border-border-structural font-mono-data font-bold text-xs" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">Harga Satuan</label>
            <input id="wipEdStHrg" type="number" min="0" step="any" value="${Number(lot.Harga_Satuan || 0)}" class="w-full h-9 rounded-lg border-border-structural font-mono-data text-xs" />
          </div>
        </div>
        <div class="flex justify-end gap-2 pt-2 border-t border-border-table">
          <button type="button" onclick="WMSApp.closeModal()" class="h-10 px-4 rounded-lg border border-border-structural text-xs font-bold">Batal</button>
          <button id="btnSaveEdSt" type="submit" class="h-10 px-5 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs">Simpan Lot WIP</button>
        </div>
      </form>
    `, 'max-w-2xl');
  }

  async function submitEditStok(e, idStok) {
    e.preventDefault();
    const btn = document.getElementById('btnSaveEdSt');
    if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }
    const payload = {
      ID_WIP_Stok: idStok,
      Kode_Lokator: document.getElementById('wipEdStLok').value,
      Kondisi: document.getElementById('wipEdStKond').value,
      Kode_Barang: document.getElementById('wipEdStKode').value.trim(),
      Deskripsi: document.getElementById('wipEdStDesk').value.trim(),
      Size: document.getElementById('wipEdStSize').value.trim(),
      No_PO_Internal: document.getElementById('wipEdStPo').value.trim(),
      Brand: document.getElementById('wipEdStBrand').value.trim(),
      Warna: document.getElementById('wipEdStWarna').value.trim(),
      Nama_Mandarin: document.getElementById('wipEdStZh').value.trim(),
      Kemasan: document.getElementById('wipEdStKem').value,
      Jumlah_Kemasan: Number(document.getElementById('wipEdStJmlKem').value || 0),
      Remark: document.getElementById('wipEdStRem').value,
      Qty_Saldo: Number(document.getElementById('wipEdStQty').value || 0),
      Harga_Satuan: Number(document.getElementById('wipEdStHrg').value || 0)
    };
    const res = await global.WMSApi.call('wip.stok.update', payload);
    if (!res.success) {
      global.WMSApp.toast(res.message || 'Gagal memperbarui lot WIP.', 'error');
      if (btn) { btn.disabled = false; btn.textContent = 'Simpan Lot WIP'; }
      return;
    }
    upsertLocalWipLots([res.data || payload]);
    global.WMSApp.closeModal();
    global.WMSApp.toast(res.message, 'success');
    render();
    syncWipSilent();
  }

  // ==========================================================================
  // CETAK DOKUMEN A4 (TANDA TERIMA LINE 1/2, SLIP KELUAR, BUKTI RETUR, PL SOLO)
  // ==========================================================================
  function openPrintWindow(title, innerHtml) {
    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) { global.WMSApp.toast('Popup diblokir browser. Izinkan popup untuk mencetak.', 'warning'); return; }
    win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
      <style>
        body{font-family:Arial,Helvetica,sans-serif;color:#0f172a;margin:24px;font-size:12px}
        h1{font-size:17px;margin:0 0 4px} .sub{color:#475569;font-size:11px;margin-bottom:14px}
        .meta{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:14px;padding:10px;border:1px solid #cbd5e1;border-radius:6px;background:#f8fafc}
        table{width:100%;border-collapse:collapse;margin-top:8px}
        th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left;font-size:11px}
        th{background:#0f172a;color:#fff} .r{text-align:right} .mono{font-family:Consolas,monospace}
        .sigs{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:36px;text-align:center}
        .sig-line{margin-top:52px;border-top:1px solid #334155;padding-top:4px;font-weight:bold}
        @media print{.noprint{display:none}}
      </style></head><body>
      <div class="noprint" style="text-align:right;margin-bottom:12px"><button onclick="window.print()" style="padding:8px 16px;background:#131b2e;color:#fff;border:0;border-radius:6px;font-weight:bold;cursor:pointer">🖨️ Cetak / Simpan PDF</button></div>
      ${innerHtml}
      </body></html>`);
    win.document.close();
  }

  function printTandaTerima(noTerima) {
    const rows = (getWipState().masuk || []).filter(function (m) { return sameKey(m.No_Terima, noTerima); });
    if (!rows.length) return;
    const first = rows[0];
    const totQty = rows.reduce(function (a, b) { return a + Number(b.Qty_Masuk || 0); }, 0);
    const html = `
      <h1>TANDA TERIMA MASUK GUDANG WIP SEWING</h1>
      <div class="sub">WMS GUDANG — DIHAO MATERIAL CONTROL</div>
      <div class="meta">
        <div><strong>No. Tanda Terima:</strong> <span class="mono">${esc(first.No_Terima)}</span></div>
        <div><strong>Tanggal:</strong> ${esc(String(first.Tanggal_Masuk || '').slice(0, 16).replace('T', ' '))}</div>
        <div><strong>Sumber Masuk:</strong> ${esc(first.Sumber_Masuk)} ${first.No_Packinglist && first.No_Packinglist !== '-' ? '(PL: ' + esc(first.No_Packinglist) + ')' : ''}</div>
        <div><strong>Lokator Tujuan:</strong> <span class="mono">${esc(first.Kode_Lokator_Tujuan)}</span></div>
      </div>
      <table>
        <thead><tr><th>No</th><th>Kode Barang</th><th>Deskripsi Komponen</th><th>Nama Mandarin</th><th>PO Internal</th><th>Brand</th><th>Size</th><th>Warna</th><th>Kemasan</th><th>Remark</th><th class="r">QTY (PCE)</th></tr></thead>
        <tbody>
          ${rows.map(function (r, i) {
            return `<tr><td>${i + 1}</td><td class="mono">${esc(r.Kode_Barang)}</td><td>${esc(r.Deskripsi)}</td><td>${esc(r.Nama_Mandarin || '-')}</td><td class="mono">${esc(r.No_PO_Internal || '-')}</td><td>${esc(r.Brand || '-')}</td><td class="mono"><strong>${esc(r.Size || '-')}</strong></td><td>${esc(r.Warna || '-')}</td><td class="mono">${Number(r.Jumlah_Kemasan || 0) > 0 ? num(r.Jumlah_Kemasan) + ' ' : ''}${esc(r.Kemasan)}</td><td>${esc(r.Remark)}</td><td class="r mono"><strong>${num(r.Qty_Masuk)}</strong></td></tr>`;
          }).join('')}
          <tr><td colspan="10" class="r"><strong>TOTAL DITERIMA</strong></td><td class="r mono"><strong>${num(totQty)} PCE</strong></td></tr>
        </tbody>
      </table>
      <div class="sigs">
        <div><div>Yang Mengirim (${esc(first.Sumber_Masuk)})</div><div class="sig-line">${esc(first.Nama_Pengirim || '....................')}</div></div>
        <div><div>Yang Menerima (Gudang WIP Sewing)</div><div class="sig-line">${esc(first.Nama_Penerima || '....................')}</div></div>
      </div>`;
    openPrintWindow('Tanda Terima ' + noTerima, html);
  }

  function printSlipKeluar(noSlip) {
    const rows = (getWipState().keluar || []).filter(function (k) { return sameKey(k.No_Slip_Keluar, noSlip); });
    if (!rows.length) return;
    const first = rows[0];
    const totQty = rows.reduce(function (a, b) { return a + Number(b.Qty_Keluar || 0); }, 0);
    const html = `
      <h1>SLIP PENGELUARAN GUDANG WIP SEWING</h1>
      <div class="sub">WMS GUDANG — DIHAO MATERIAL CONTROL</div>
      <div class="meta">
        <div><strong>No. Slip Keluar:</strong> <span class="mono">${esc(first.No_Slip_Keluar)}</span></div>
        <div><strong>Tanggal:</strong> ${esc(String(first.Tanggal_Keluar || '').slice(0, 16).replace('T', ' '))}</div>
        <div><strong>Tujuan Unit:</strong> <strong>${esc(first.Tujuan_Perakitan)}</strong></div>
        <div><strong>Catatan:</strong> ${esc(first.Catatan || '-')}</div>
      </div>
      <table>
        <thead><tr><th>No</th><th>Lokator</th><th>Kode Barang</th><th>Deskripsi Komponen</th><th>PO Internal</th><th>Brand</th><th>Size</th><th>Warna</th><th>Kemasan</th><th>Remark</th><th class="r">QTY (PCE)</th></tr></thead>
        <tbody>
          ${rows.map(function (r, i) {
            return `<tr><td>${i + 1}</td><td class="mono">${esc(r.Kode_Lokator_Asal)}</td><td class="mono">${esc(r.Kode_Barang)}</td><td>${esc(r.Deskripsi)}${r.Nama_Mandarin ? ' (' + esc(r.Nama_Mandarin) + ')' : ''}</td><td class="mono">${esc(r.No_PO_Internal || '-')}</td><td>${esc(r.Brand || '-')}</td><td class="mono"><strong>${esc(r.Size || '-')}</strong></td><td>${esc(r.Warna || '-')}</td><td class="mono">${Number(r.Jumlah_Kemasan || 0) > 0 ? num(r.Jumlah_Kemasan) + ' ' : ''}${esc(r.Kemasan)}</td><td>${esc(r.Remark)}</td><td class="r mono"><strong>${num(r.Qty_Keluar)}</strong></td></tr>`;
          }).join('')}
          <tr><td colspan="10" class="r"><strong>TOTAL KELUAR</strong></td><td class="r mono"><strong>${num(totQty)} PCE</strong></td></tr>
        </tbody>
      </table>
      <div class="sigs">
        <div><div>Disiapkan Oleh (Gudang WIP Sewing)</div><div class="sig-line">${esc(first.Nama_Penyiap || '....................')}</div></div>
        <div><div>Diterima Oleh (${esc(first.Tujuan_Perakitan)})</div><div class="sig-line">${esc(first.Nama_Peminta || '....................')}</div></div>
      </div>`;
    openPrintWindow('Slip Keluar WIP ' + noSlip, html);
  }

  function printBuktiRetur(noRetur) {
    const r = (getWipState().retur || []).find(function (x) { return sameKey(x.No_Retur, noRetur); });
    if (!r) return;
    const isIn = r.Arah_Retur === 'Perakitan_Ke_WIP';
    const html = `
      <h1>BUKTI RETUR WIP SEWING</h1>
      <div class="sub">${isIn ? 'RETUR DARI PERAKITAN KE GUDANG WIP SEWING' : 'RETUR DARI GUDANG WIP SEWING KE SEWING / PABRIK SOLO'}</div>
      <div class="meta">
        <div><strong>No. Retur:</strong> <span class="mono">${esc(r.No_Retur)}</span></div>
        <div><strong>Tanggal:</strong> ${esc(String(r.Tanggal_Retur || '').slice(0, 16).replace('T', ' '))}</div>
        <div><strong>${isIn ? 'Asal Perakitan' : 'Tujuan Retur'}:</strong> <strong>${esc(r.Unit_Terkait)}</strong></div>
        <div><strong>Kondisi &amp; Lokator:</strong> ${esc(r.Kondisi_Barang)} (${esc(r.Kode_Lokator)})</div>
      </div>
      <table>
        <thead><tr><th>Kode Barang</th><th>Deskripsi</th><th>PO Internal</th><th>Brand</th><th>Size</th><th>Warna</th><th>Kemasan</th><th>Remark</th><th class="r">QTY (PCE)</th><th>Alasan Retur</th></tr></thead>
        <tbody>
          <tr><td class="mono">${esc(r.Kode_Barang)}</td><td>${esc(r.Deskripsi)}${r.Nama_Mandarin ? ' (' + esc(r.Nama_Mandarin) + ')' : ''}</td><td class="mono">${esc(r.No_PO_Internal || '-')}</td><td>${esc(r.Brand || '-')}</td><td class="mono"><strong>${esc(r.Size || '-')}</strong></td><td>${esc(r.Warna || '-')}</td><td class="mono">${Number(r.Jumlah_Kemasan || 0) > 0 ? num(r.Jumlah_Kemasan) + ' ' : ''}${esc(r.Kemasan)}</td><td>${esc(r.Remark)}</td><td class="r mono"><strong>${num(r.Qty_Retur)}</strong></td><td>${esc(r.Alasan_Retur || '-')}</td></tr>
        </tbody>
      </table>
      <div class="sigs">
        <div><div>Yang Mengirim / Mengembalikan</div><div class="sig-line">${esc(r.Nama_Pengirim || '....................')}</div></div>
        <div><div>Yang Menerima</div><div class="sig-line">${esc(r.Nama_Penerima || '....................')}</div></div>
      </div>`;
    openPrintWindow('Bukti Retur WIP ' + noRetur, html);
  }

  function printDocPlSolo(noPl) {
    const wip = getWipState();
    const hdr = (wip.plHeaders || []).find(function (h) { return sameKey(h.No_Packinglist, noPl); });
    const dets = (wip.plDetails || []).filter(function (d) { return sameKey(d.No_Packinglist, noPl); });
    if (!hdr) return;
    const showPrice = canSeePrice();
    const html = `
      <h1>PACKINGLIST WIP SEWING — PABRIK SOLO</h1>
      <div class="sub">WMS GUDANG — DIHAO MATERIAL CONTROL</div>
      <div class="meta">
        <div><strong>No. Packinglist:</strong> <span class="mono">${esc(hdr.No_Packinglist)}</span></div>
        <div><strong>Tanggal PL:</strong> ${esc(String(hdr.Tgl_Packinglist || '').slice(0, 10))}</div>
        <div><strong>PO Internal:</strong> <span class="mono">${esc(hdr.No_PO_Internal || '-')}</span></div>
        <div><strong>Status Bongkar:</strong> ${esc(hdr.Status_Bongkar)}</div>
      </div>
      <table>
        <thead><tr><th>No</th><th>Kode Barang</th><th>Deskripsi</th><th>Mandarin</th><th>PO</th><th>Brand</th><th>Size</th><th>Warna</th><th>Kemasan</th><th>Remark</th><th class="r">Qty PL</th><th class="r">Aktual</th>${showPrice ? '<th class="r">Harga</th><th class="r">Subtotal</th>' : ''}</tr></thead>
        <tbody>
          ${dets.map(function (d, i) {
            return `<tr><td>${i + 1}</td><td class="mono">${esc(d.Kode_Barang)}</td><td>${esc(d.Deskripsi)}</td><td>${esc(d.Nama_Mandarin || '-')}</td><td class="mono">${esc(d.No_PO_Internal || '-')}</td><td>${esc(d.Brand || '-')}</td><td class="mono"><strong>${esc(d.Size || '-')}</strong></td><td>${esc(d.Warna || '-')}</td><td class="mono">${Number(d.Jumlah_Kemasan || 0) > 0 ? num(d.Jumlah_Kemasan) + ' ' : ''}${esc(d.Kemasan)}</td><td>${esc(d.Remark)}</td><td class="r mono">${num(d.Qty_Packinglist)}</td><td class="r mono">${num(d.Qty_Aktual_Bongkar)}</td>${showPrice ? `<td class="r mono">${rp(d.Harga_Satuan, hdr.Mata_Uang)}</td><td class="r mono">${rp(d.Subtotal_Harga, hdr.Mata_Uang)}</td>` : ''}</tr>`;
          }).join('')}
        </tbody>
      </table>`;
    openPrintWindow('Packinglist Solo ' + noPl, html);
  }

  function exportData(kind, fmt) {
    const wip = getWipState();
    const tdy = new Date().toISOString().slice(0, 10);
    let rows = [];
    let name = 'WIP_Sewing_' + kind + '_' + tdy;
    if (kind === 'stok') rows = getFilteredWipStok((wip.stok || []).filter(function (s) { return Number(s.Qty_Saldo || 0) > 0; }));
    else if (kind === 'masuk') rows = wip.masuk || [];
    else if (kind === 'keluar') rows = wip.keluar || [];
    else if (kind === 'retur') rows = wip.retur || [];
    if (global.DocEngineUI && global.DocEngineUI.exportRowsToFile) {
      global.DocEngineUI.exportRowsToFile(rows, name, fmt || 'xlsx');
    }
  }

  global.WMSViewsWip = {
    render: render,
    setTab: setTab,
    setStokFilter: setStokFilter,
    printLotBarcode: printLotBarcode,
    quickKeluarLot: quickKeluarLot,
    quickReturOutLot: quickReturOutLot,
    setPlFilter: setPlFilter,
    togglePlDone: togglePlDone,
    openPlSoloFormModal: openPlSoloFormModal,
    onPlHeaderPoChange: onPlHeaderPoChange,
    addPlFormRow: addPlFormRow,
    removePlFormRow: removePlFormRow,
    updatePlFormCell: updatePlFormCell,
    submitPlSoloForm: submitPlSoloForm,
    downloadPlSoloTemplate: downloadPlSoloTemplate,
    handlePlSoloUpload: handlePlSoloUpload,
    openPlSoloUploadModal: openPlSoloUploadModal,
    handlePlSoloBulkFile: handlePlSoloBulkFile,
    setPlUploadFallback: setPlUploadFallback,
    moveUploadedToEditor: moveUploadedToEditor,
    submitBulkPlSoloUpload: submitBulkPlSoloUpload,
    openValidatePlSolo: openValidatePlSolo,
    submitValidatePlSolo: submitValidatePlSolo,
    openPlSoloDetail: openPlSoloDetail,
    setMasukSub: setMasukSub,
    setMasukField: setMasukField,
    setMasukFilter: setMasukFilter,
    addMasukRow: addMasukRow,
    removeMasukRow: removeMasukRow,
    updateMasukCell: updateMasukCell,
    submitMasukDirect: submitMasukDirect,
    setKeluarSub: setKeluarSub,
    setKeluarField: setKeluarField,
    setKeluarPicker: setKeluarPicker,
    clearKeluarPo: clearKeluarPo,
    setKeluarFilter: setKeluarFilter,
    addLotToKeluarCart: addLotToKeluarCart,
    updateKeluarCartQty: updateKeluarCartQty,
    updateKeluarCartKemasan: updateKeluarCartKemasan,
    removeKeluarCart: removeKeluarCart,
    clearKeluarCart: clearKeluarCart,
    submitKeluar: submitKeluar,
    cancelKeluar: cancelKeluar,
    setReturSub: setReturSub,
    setReturArah: setReturArah,
    setReturInField: setReturInField,
    setReturInKondisi: setReturInKondisi,
    setReturInPo: setReturInPo,
    fillReturInFromKeluar: fillReturInFromKeluar,
    setReturOutField: setReturOutField,
    selectReturOutLot: selectReturOutLot,
    setReturLotFilter: setReturLotFilter,
    setReturFilter: setReturFilter,
    submitReturIn: submitReturIn,
    submitReturOut: submitReturOut,
    printTandaTerima: printTandaTerima,
    printSlipKeluar: printSlipKeluar,
    printBuktiRetur: printBuktiRetur,
    printDocPlSolo: printDocPlSolo,
    openEditKeluarModal: openEditKeluarModal,
    submitEditKeluar: submitEditKeluar,
    openEditMasukModal: openEditMasukModal,
    submitEditMasuk: submitEditMasuk,
    openEditReturModal: openEditReturModal,
    submitEditRetur: submitEditRetur,
    openEditStokModal: openEditStokModal,
    submitEditStok: submitEditStok,
    exportData: exportData
  };
})(window);
