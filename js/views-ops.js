/**
 * ============================================================================
 * VIEWS-OPS.JS — Modul Tampilan Operasional Gudang (0ms Instant Switch)
 * ============================================================================
 * 1. Dashboard (KPI + 3 Grafik Chart.js + Antrean Bongkar + Ubah Bahasa ID/EN/ZH)
 * 2. Packinglist Kedatangan (Lokal/Import + No. Kontainer + Nama Mandarin +
 *    Kemasan + Remark Bulk/Allowance + Harga + Unduh Template & Upload Excel/CSV)
 *    & Validasi Bongkar Put-Away + Owner Edit
 * 3. Barang Keluar ke 11 Line Produksi (Outbound + Peminta & Penyiap + Owner Edit)
 * 4. Retur Barang dari Produksi (+ Owner Edit)
 * 5. Pindah Lokator & Penanganan Barang Rijek (Scrap/Reject/Allowance + Owner Edit)
 */
(function (global) {
  'use strict';

  let _charts = [];
  let _outboundCart = [];
  let _outboundTab = 'form';
  let _returTab = 'form';
  let _mutasiJenis = 'Pindah_Lokator';
  let _plFilter = { q: '', sumber: '', status: '' };
  let _plFormItems = [];
  let _plEditingNo = null; // null = mode tambah baru, string = mode edit Owner
  let _lastValidatedLots = [];

  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function sameKey(a, b) {
    return String(a === undefined || a === null ? '' : a).trim() === String(b === undefined || b === null ? '' : b).trim();
  }
  function setSubmitBusy(form, busy, busyLabel) {
    if (!form) return;
    const btn = form.querySelector('button[type="submit"]');
    if (!btn) return;
    if (busy) {
      if (!btn.dataset.origHtml) btn.dataset.origHtml = btn.innerHTML;
      btn.disabled = true;
      btn.classList.add('opacity-60', 'cursor-wait');
      btn.innerHTML = '<span class="material-symbols-outlined text-[18px] animate-spin">sync</span><span>' + esc(busyLabel || 'Menyimpan...') + '</span>';
    } else {
      btn.disabled = false;
      btn.classList.remove('opacity-60', 'cursor-wait');
      if (btn.dataset.origHtml) btn.innerHTML = btn.dataset.origHtml;
    }
  }
  function num(n) { return Number(n || 0).toLocaleString('id-ID'); }
  function rp(n) { return 'Rp ' + Number(n || 0).toLocaleString('id-ID'); }
  function tr(k, fb) { return global.WMSI18n ? global.WMSI18n.t(k, fb) : (fb || k); }
  function isOwnerUser() { return !!(global.WMSApp.state.user && global.WMSApp.state.user.role === 'Owner'); }

  function destroyCharts() {
    _charts.forEach(function (c) { try { c.destroy(); } catch (e) {} });
    _charts = [];
  }

  // ==========================================================================
  // 1. DASHBOARD OPERASIONAL (DESKTOP & MOBILE-FIRST + PEMILIH BAHASA)
  // ==========================================================================
  function renderDashboard() {
    destroyCharts();
    const st = global.WMSApp.state;
    const d = st.dashboard || { kpi: {}, charts: { trend: [], byTipeLokator: {}, byLineProduksi: [] } };
    const kpi = d.kpi || {};
    const canPrice = st.user && (st.user.role === 'Owner' || st.user.role === 'Manager');
    const pendingList = (st.packinglist.headers || []).filter(function (h) { return h.Status_Bongkar !== 'Selesai'; });
    const curLang = global.WMSI18n ? global.WMSI18n.getLang() : 'id';

    const html = `
      <div class="wms-view-enter space-y-5">
        <!-- Bar Ubah Bahasa Cepat di Dashboard -->
        <div class="wms-card px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-white">
          <div class="flex items-center gap-2 text-xs text-on-surface-variant">
            <span class="material-symbols-outlined text-[18px] text-secondary-container">translate</span>
            <span class="font-bold text-on-surface">${tr('lang_label', 'Bahasa')}:</span>
            <div class="inline-flex rounded-lg bg-slate-100 p-0.5 border border-border-table">
              <button onclick="WMSI18n.setLang('id')" class="px-2.5 py-1 rounded-md text-[11px] font-bold transition-all ${curLang === 'id' ? 'bg-primary-container text-white' : 'text-on-surface-variant hover:text-on-surface'}">Indonesia</button>
              <button onclick="WMSI18n.setLang('en')" class="px-2.5 py-1 rounded-md text-[11px] font-bold transition-all ${curLang === 'en' ? 'bg-primary-container text-white' : 'text-on-surface-variant hover:text-on-surface'}">English</button>
              <button onclick="WMSI18n.setLang('zh')" class="px-2.5 py-1 rounded-md text-[11px] font-bold transition-all ${curLang === 'zh' ? 'bg-primary-container text-white' : 'text-on-surface-variant hover:text-on-surface'}">中文 (Mandarin)</button>
            </div>
          </div>
          <div class="text-[11px] font-mono-data text-on-surface-variant">
            ${esc((st.user && st.user.nama) || '')} • <strong class="text-secondary-container uppercase">${esc((st.user && st.user.role) || '')}</strong>
          </div>
        </div>

        <!-- Mobile Quick Action 2x2 -->
        <section class="grid grid-cols-2 gap-2.5 lg:hidden">
          <button onclick="WMSApp.go('packinglist')" class="wms-card p-3 flex items-center gap-2.5 text-left active:scale-95">
            <span class="w-10 h-10 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0"><span class="material-symbols-outlined">inventory</span></span>
            <div><div class="text-xs font-bold">${tr('btn_validate_unload')}</div><div class="text-[10px] text-amber-700 font-semibold">${num(kpi.pendingPl)} PL</div></div>
          </button>
          <button onclick="WMSApp.go('outbound')" class="wms-card p-3 flex items-center gap-2.5 text-left active:scale-95">
            <span class="w-10 h-10 rounded-lg bg-orange-100 text-secondary-container flex items-center justify-center shrink-0"><span class="material-symbols-outlined">local_shipping</span></span>
            <div><div class="text-xs font-bold">${tr('nav_outbound')}</div><div class="text-[10px] text-slate-500">${tr('kpi_11_lines')}</div></div>
          </button>
          <button onclick="WMSApp.go('mutasi')" class="wms-card p-3 flex items-center gap-2.5 text-left active:scale-95">
            <span class="w-10 h-10 rounded-lg bg-red-100 text-semantic-crimson flex items-center justify-center shrink-0"><span class="material-symbols-outlined">swap_horiz</span></span>
            <div><div class="text-xs font-bold">${tr('nav_mutasi')}</div><div class="text-[10px] text-slate-500">Scrap/Rej/Allw</div></div>
          </button>
          <button onclick="WMSApp.go('sto')" class="wms-card p-3 flex items-center gap-2.5 text-left active:scale-95">
            <span class="w-10 h-10 rounded-lg bg-sky-100 text-semantic-steel-blue flex items-center justify-center shrink-0"><span class="material-symbols-outlined">fact_check</span></span>
            <div><div class="text-xs font-bold">${tr('nav_sto')}</div><div class="text-[10px] text-slate-500">Stock Opname</div></div>
          </button>
        </section>

        <!-- 5 KPI Summary Cards -->
        <section class="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
          <div class="wms-card wms-card-interactive p-4 border-t-[3px] border-t-primary-container">
            <div class="flex items-center justify-between text-[11px] font-bold uppercase text-on-surface-variant">
              <span>${tr('kpi_total_stok')}</span>
              <span class="material-symbols-outlined text-[18px] text-primary-container">inventory_2</span>
            </div>
            <div class="font-mono-data text-xl lg:text-2xl font-bold text-on-surface mt-2">${num(kpi.totalStokQty)}</div>
            <div class="text-[11px] text-semantic-emerald font-semibold mt-1">${num(kpi.totalLotAktif)} ${tr('kpi_lot_aktif')}</div>
          </div>

          <div class="wms-card wms-card-interactive p-4 border-t-[3px] border-t-semantic-amber cursor-pointer" onclick="WMSApp.go('packinglist')">
            <div class="flex items-center justify-between text-[11px] font-bold uppercase text-on-surface-variant">
              <span>${tr('kpi_pending_pl')}</span>
              <span class="material-symbols-outlined text-[18px] text-semantic-amber">hourglass_top</span>
            </div>
            <div class="font-mono-data text-xl lg:text-2xl font-bold text-on-surface mt-2">${num(kpi.pendingPl)} PL</div>
            <div class="text-[11px] text-amber-700 font-semibold mt-1">${num(kpi.pendingLokal)} Lokal • ${num(kpi.pendingImport)} Import</div>
          </div>

          <div class="wms-card wms-card-interactive p-4 border-t-[3px] border-t-semantic-steel-blue">
            <div class="flex items-center justify-between text-[11px] font-bold uppercase text-on-surface-variant">
              <span>${tr('kpi_out_month')}</span>
              <span class="material-symbols-outlined text-[18px] text-semantic-steel-blue">local_shipping</span>
            </div>
            <div class="font-mono-data text-xl lg:text-2xl font-bold text-on-surface mt-2">${num(kpi.keluarBulanIni)}</div>
            <div class="text-[11px] text-sky-700 font-semibold mt-1">${tr('kpi_11_lines')}</div>
          </div>

          <div class="wms-card wms-card-interactive p-4 border-t-[3px] border-t-semantic-crimson cursor-pointer" onclick="WMSApp.go('mutasi')">
            <div class="flex items-center justify-between text-[11px] font-bold uppercase text-on-surface-variant">
              <span>${tr('kpi_non_reg')}</span>
              <span class="material-symbols-outlined text-[18px] text-semantic-crimson">warning</span>
            </div>
            <div class="font-mono-data text-xl lg:text-2xl font-bold text-on-surface mt-2">${num(kpi.nonRegulerQty)}</div>
            <div class="text-[11px] text-red-700 font-semibold mt-1">Scrap / Reject / Allowance</div>
          </div>

          <div class="col-span-2 lg:col-span-1 wms-card wms-card-interactive p-4 border-t-[3px] border-t-semantic-emerald">
            <div class="flex items-center justify-between text-[11px] font-bold uppercase text-on-surface-variant">
              <span>${tr('kpi_valuation')}</span>
              <span class="material-symbols-outlined text-[18px] text-semantic-emerald">payments</span>
            </div>
            <div class="font-mono-data text-lg lg:text-xl font-bold text-emerald-700 mt-2 truncate">${canPrice ? rp(kpi.totalNilaiStok) : tr('kpi_val_locked')}</div>
            <div class="text-[11px] text-on-surface-variant mt-1">${tr('kpi_val_sub')}</div>
          </div>
        </section>

        <!-- Charts Grid -->
        <section class="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div class="lg:col-span-7 wms-card p-4">
            <div class="flex items-center justify-between mb-3">
              <h2 class="text-xs font-bold uppercase tracking-wider text-on-surface">${tr('chart_trend')}</h2>
              <span class="text-[11px] font-mono-data text-on-surface-variant">Realtime</span>
            </div>
            <div class="h-56"><canvas id="chartTrend"></canvas></div>
          </div>

          <div class="lg:col-span-5 wms-card p-4">
            <div class="flex items-center justify-between mb-3">
              <h2 class="text-xs font-bold uppercase tracking-wider text-on-surface">${tr('chart_locator')}</h2>
              <span class="text-[11px] text-on-surface-variant">Reguler vs Rijek</span>
            </div>
            <div class="h-56"><canvas id="chartLokator"></canvas></div>
          </div>

          <div class="lg:col-span-12 wms-card p-4">
            <div class="flex items-center justify-between mb-3">
              <h2 class="text-xs font-bold uppercase tracking-wider text-on-surface">${tr('chart_lines')}</h2>
              <span class="text-[11px] text-on-surface-variant">Sewing • Perakitan • Mixing • Sewing Solo</span>
            </div>
            <div class="h-64"><canvas id="chartProduksi"></canvas></div>
          </div>
        </section>

        <!-- Antrean Packinglist Menunggu Bongkar -->
        <section class="wms-card overflow-hidden">
          <div class="px-4 py-3.5 border-b border-border-table flex items-center justify-between">
            <h2 class="text-xs font-bold uppercase tracking-wider text-on-surface">${tr('tbl_pending_pl')} (${pendingList.length})</h2>
            <button onclick="WMSApp.go('packinglist')" class="text-xs font-bold text-secondary-container hover:underline">${tr('btn_view_all')}</button>
          </div>
          <div class="overflow-x-auto">
            <table class="wms-table w-full text-left text-xs">
              <thead>
                <tr>
                  <th class="px-4 py-2.5">No. Packinglist</th>
                  <th class="px-4 py-2.5">${tr('lbl_container')}</th>
                  <th class="px-4 py-2.5">Sumber</th>
                  <th class="px-4 py-2.5">Supplier</th>
                  <th class="px-4 py-2.5">PO Internal</th>
                  <th class="px-4 py-2.5 text-right">Total Nilai</th>
                  <th class="px-4 py-2.5">Status</th>
                  <th class="px-4 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                ${pendingList.length ? pendingList.slice(0, 6).map(function (h) {
                  return `<tr>
                    <td class="px-4 py-3 font-mono-data font-bold text-on-surface">${esc(h.No_Packinglist)}</td>
                    <td class="px-4 py-3 font-mono-data text-slate-600">${esc(h.No_Kontainer || '-')}</td>
                    <td class="px-4 py-3"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${h.Sumber === 'Import' ? 'bg-sky-100 text-sky-800' : 'bg-emerald-100 text-emerald-800'}">${esc(h.Sumber)}</span></td>
                    <td class="px-4 py-3">${esc(h.Supplier_Nama || h.Supplier_ID)}</td>
                    <td class="px-4 py-3 font-mono-data">${esc(h.No_PO_Internal)}</td>
                    <td class="px-4 py-3 font-mono-data text-right font-semibold">${rp(h.Total_Nilai)}</td>
                    <td class="px-4 py-3"><span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">${esc(h.Status_Bongkar)}</span></td>
                    <td class="px-4 py-3 text-right">
                      <button onclick="WMSViewsOps.openUnloading('${esc(h.No_Packinglist)}')" class="h-8 px-3 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-[11px]">${tr('btn_validate_unload')}</button>
                    </td>
                  </tr>`;
                }).join('') : '<tr><td colspan="8" class="px-4 py-8 text-center text-slate-400">Semua Packinglist telah selesai dibongkar &amp; divalidasi.</td></tr>'}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    `;

    document.getElementById('mainContent').innerHTML = html;
    initDashboardCharts(d.charts);
  }

  function initDashboardCharts(charts) {
    if (typeof global.Chart === 'undefined' || !charts) return;
    const trend = charts.trend || [];
    const ctx1 = document.getElementById('chartTrend');
    if (ctx1) {
      _charts.push(new global.Chart(ctx1, {
        type: 'bar',
        data: {
          labels: trend.map(function (t) { return t.tanggal.slice(5); }),
          datasets: [
            { label: 'Masuk / In', data: trend.map(function (t) { return t.masuk; }), backgroundColor: '#059669', borderRadius: 4 },
            { label: 'Keluar / Out', data: trend.map(function (t) { return t.keluar; }), backgroundColor: '#fd651e', borderRadius: 4 }
          ]
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } }
      }));
    }

    const byTipe = charts.byTipeLokator || {};
    const ctx2 = document.getElementById('chartLokator');
    if (ctx2) {
      _charts.push(new global.Chart(ctx2, {
        type: 'doughnut',
        data: {
          labels: ['Reguler', 'Scrap', 'Reject', 'Allowance'],
          datasets: [{
            data: [byTipe.Reguler || 0, byTipe.Scrap || 0, byTipe.Reject || 0, byTipe.Allowance || 0],
            backgroundColor: ['#131b2e', '#7f1d1d', '#dc2626', '#d97706']
          }]
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } }
      }));
    }

    const byLine = charts.byLineProduksi || [];
    const ctx3 = document.getElementById('chartProduksi');
    if (ctx3) {
      _charts.push(new global.Chart(ctx3, {
        type: 'bar',
        data: {
          labels: byLine.map(function (x) { return x.line; }),
          datasets: [{ label: 'Qty Keluar', data: byLine.map(function (x) { return x.qty; }), backgroundColor: '#0284c7', borderRadius: 4 }]
        },
        options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
      }));
    }
  }

  // ==========================================================================
  // 2. PACKINGLIST (NO KONTAINER, NAMA MANDARIN, KEMASAN, REMARK, UPLOAD EXCEL)
  //    + OWNER EDIT + VALIDASI BONGKAR PUT-AWAY
  // ==========================================================================
  function renderPackinglist() {
    const st = global.WMSApp.state;
    const owner = isOwnerUser();
    const list = (st.packinglist.headers || []).filter(function (h) {
      if (_plFilter.sumber && h.Sumber !== _plFilter.sumber) return false;
      if (_plFilter.status && h.Status_Bongkar !== _plFilter.status) return false;
      if (_plFilter.q) {
        const hay = (h.No_Packinglist + ' ' + (h.No_Kontainer || '') + ' ' + h.No_PO_Internal + ' ' + h.Supplier_Nama).toLowerCase();
        if (hay.indexOf(_plFilter.q.toLowerCase()) === -1) return false;
      }
      return true;
    });

    const html = `
      <div class="wms-view-enter space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-base font-bold text-on-surface">${tr('nav_packinglist')}</h2>
            <p class="text-xs text-on-surface-variant">${tr('sub_packinglist')}</p>
          </div>
          <button onclick="WMSViewsOps.openAddPackinglistModal()" class="h-11 px-4 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs flex items-center gap-1.5">
            <span class="material-symbols-outlined text-[18px]">add_box</span>
            <span>${tr('btn_add_pl')}</span>
          </button>
        </div>

        <!-- Filter Bar -->
        <div class="wms-card p-3.5 grid grid-cols-1 sm:grid-cols-4 gap-2.5">
          <input id="plSearchInput" type="text" value="${esc(_plFilter.q)}" oninput="WMSViewsOps.setPlFilter('q',this.value)" placeholder="Cari No. Packinglist / Kontainer / PO / Supplier..." class="sm:col-span-2 h-10 rounded-lg border-border-structural text-xs" />
          <select onchange="WMSViewsOps.setPlFilter('sumber',this.value)" class="h-10 rounded-lg border-border-structural text-xs">
            <option value="">Semua Sumber (Lokal &amp; Import)</option>
            <option value="Lokal" ${_plFilter.sumber === 'Lokal' ? 'selected' : ''}>Lokal</option>
            <option value="Import" ${_plFilter.sumber === 'Import' ? 'selected' : ''}>Import</option>
          </select>
          <select onchange="WMSViewsOps.setPlFilter('status',this.value)" class="h-10 rounded-lg border-border-structural text-xs">
            <option value="">Semua Status</option>
            <option value="Menunggu Bongkar" ${_plFilter.status === 'Menunggu Bongkar' ? 'selected' : ''}>Menunggu Bongkar</option>
            <option value="Parsial" ${_plFilter.status === 'Parsial' ? 'selected' : ''}>Parsial</option>
            <option value="Selesai" ${_plFilter.status === 'Selesai' ? 'selected' : ''}>Selesai</option>
          </select>
        </div>

        <!-- Mobile Card List (< md) -->
        <div class="grid grid-cols-1 gap-3 md:hidden">
          ${list.map(function (h) {
            return `
              <div class="wms-card p-4 space-y-2.5">
                <div class="flex items-center justify-between gap-2">
                  <div>
                    <span class="font-mono-data font-bold text-sm text-on-surface">${esc(h.No_Packinglist)}</span>
                    ${h.No_Kontainer ? `<div class="font-mono-data text-[11px] text-slate-500">Kontainer: ${esc(h.No_Kontainer)}</div>` : ''}
                  </div>
                  <div class="flex gap-1">
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${h.Sumber === 'Import' ? 'bg-sky-100 text-sky-800' : 'bg-emerald-100 text-emerald-800'}">${esc(h.Sumber)}</span>
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${h.Status_Bongkar === 'Selesai' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">${esc(h.Status_Bongkar)}</span>
                  </div>
                </div>
                <div class="text-xs text-on-surface-variant">
                  <div>PO: <strong class="font-mono-data text-on-surface">${esc(h.No_PO_Internal)}</strong> • ${esc(h.Supplier_Nama || h.Supplier_ID)}</div>
                  <div class="mt-0.5">Item: <strong>${num(h.Total_Item)}</strong> • Qty: <strong class="font-mono-data">${num(h.Total_Qty)}</strong> • Nilai: <strong class="font-mono-data text-emerald-700">${rp(h.Total_Nilai)}</strong></div>
                </div>
                <div class="flex gap-2 pt-1">
                  <button onclick="WMSViewsOps.openUnloading('${esc(h.No_Packinglist)}')" class="flex-1 h-10 rounded-lg bg-secondary-container text-white font-bold text-xs">${tr('btn_validate_unload')}</button>
                  ${owner ? `<button onclick="WMSViewsOps.openAddPackinglistModal('${esc(h.No_Packinglist)}')" class="h-10 px-3 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 font-bold text-xs">Edit</button>` : ''}
                  <button onclick="WMSApp.openReport('packinglist','${esc(h.No_Packinglist)}')" class="h-10 px-3 rounded-lg border border-primary-container text-primary-container font-bold text-xs">PDF</button>
                </div>
              </div>`;
          }).join('') || '<div class="wms-card p-8 text-center text-xs text-slate-400">Belum ada data Packinglist.</div>'}
        </div>

        <!-- Desktop Table (>= md) -->
        <div class="hidden md:block wms-card overflow-x-auto">
          <table class="wms-table w-full text-left text-xs">
            <thead>
              <tr>
                <th class="px-4 py-3">No. Packinglist</th>
                <th class="px-4 py-3">${tr('lbl_container')}</th>
                <th class="px-4 py-3">Sumber</th>
                <th class="px-4 py-3">Supplier</th>
                <th class="px-4 py-3">PO Internal</th>
                <th class="px-4 py-3 text-right">Item / Qty</th>
                <th class="px-4 py-3 text-right">Total Nilai (Harga)</th>
                <th class="px-4 py-3">Status</th>
                <th class="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              ${list.map(function (h) {
                return `<tr>
                  <td class="px-4 py-3"><div class="font-mono-data font-bold text-on-surface">${esc(h.No_Packinglist)}</div><div class="text-[10px] font-mono-data text-slate-500">${esc(String(h.Tgl_Packinglist || '').slice(0, 10))}</div></td>
                  <td class="px-4 py-3 font-mono-data font-semibold text-slate-700">${esc(h.No_Kontainer || '-')}</td>
                  <td class="px-4 py-3"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${h.Sumber === 'Import' ? 'bg-sky-100 text-sky-800' : 'bg-emerald-100 text-emerald-800'}">${esc(h.Sumber)}</span></td>
                  <td class="px-4 py-3">${esc(h.Supplier_Nama || h.Supplier_ID)}</td>
                  <td class="px-4 py-3 font-mono-data">${esc(h.No_PO_Internal)}</td>
                  <td class="px-4 py-3 font-mono-data text-right">${num(h.Total_Item)} / <strong>${num(h.Total_Qty)}</strong></td>
                  <td class="px-4 py-3 font-mono-data text-right font-bold text-emerald-700">${rp(h.Total_Nilai)}</td>
                  <td class="px-4 py-3"><span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold ${h.Status_Bongkar === 'Selesai' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">${esc(h.Status_Bongkar)}</span></td>
                  <td class="px-4 py-3 text-right whitespace-nowrap space-x-1">
                    ${owner ? `<button onclick="WMSViewsOps.openAddPackinglistModal('${esc(h.No_Packinglist)}')" class="h-8 px-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 hover:bg-amber-100 font-bold text-[11px] inline-flex items-center gap-1"><span class="material-symbols-outlined text-[14px]">edit</span>Edit</button>` : ''}
                    <button onclick="WMSViewsOps.openUnloading('${esc(h.No_Packinglist)}')" class="h-8 px-3 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-[11px]">${tr('btn_validate_unload')}</button>
                    <button onclick="WMSApp.openReport('packinglist','${esc(h.No_Packinglist)}')" class="h-8 px-2.5 rounded-lg border border-border-structural hover:bg-slate-50 font-bold text-[11px]">PDF</button>
                  </td>
                </tr>`;
              }).join('') || '<tr><td colspan="9" class="px-4 py-8 text-center text-slate-400">Tidak ada Packinglist sesuai filter.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
    document.getElementById('mainContent').innerHTML = html;
  }

  function setPlFilter(k, v) {
    _plFilter[k] = v;
    renderPackinglist();
    if (k === 'q') {
      const inp = document.getElementById('plSearchInput');
      if (inp) {
        inp.focus();
        try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {}
      }
    }
  }

  function openAddPackinglistModal(editNoPl) {
    const st = global.WMSApp.state;
    _plEditingNo = editNoPl !== undefined && editNoPl !== null && String(editNoPl) !== '' ? String(editNoPl) : null;
    let editHdr = null;

    if (_plEditingNo) {
      editHdr = (st.packinglist.headers || []).find(function (h) { return sameKey(h.No_Packinglist, _plEditingNo); });
      const dets = (st.packinglist.details || []).filter(function (d) { return sameKey(d.No_Packinglist, _plEditingNo); });
      if (!editHdr) {
        global.WMSApp.toast('Data Packinglist "' + _plEditingNo + '" tidak ditemukan. Coba klik Refresh.', 'error');
        _plEditingNo = null;
        return;
      }
      _plFormItems = dets.map(function (d) {
        return {
          PL_Detail_ID: d.PL_Detail_ID,
          Kode_Barang: d.Kode_Barang || '',
          Brand: d.Brand || '',
          Deskripsi: d.Deskripsi || '',
          Nama_Mandarin: d.Nama_Mandarin || '',
          Ukuran: d.Ukuran || '-',
          Warna: d.Warna || '-',
          Kemasan: d.Kemasan !== undefined && d.Kemasan !== '' ? Number(d.Kemasan) : 0,
          Satuan: d.Satuan || 'YARD',
          Qty_Packinglist: Number(d.Qty_Packinglist || 0),
          Harga_Satuan: Number(d.Harga_Satuan || 0),
          Remark: d.Remark === 'Allowance' ? 'Allowance' : 'Bulk'
        };
      });
    } else {
      const m0 = st.masters.material[0] || {};
      _plFormItems = [{
        Kode_Barang: m0.Kode_Barang || '',
        Brand: m0.Brand || '',
        Deskripsi: m0.Deskripsi || '',
        Nama_Mandarin: '',
        Ukuran: m0.Ukuran || '-',
        Warna: m0.Warna || '-',
        Kemasan: 1,
        Satuan: m0.Satuan || 'YARD',
        Qty_Packinglist: 100,
        Harga_Satuan: 25000,
        Remark: 'Bulk'
      }];
    }

    const html = `
      <div class="px-5 py-4 bg-primary-container text-white flex items-center justify-between">
        <div>
          <h3 class="font-bold text-sm">${_plEditingNo ? 'Edit Packinglist (Owner) — ' + esc(_plEditingNo) : 'Input Packinglist Baru (Lokal / Import + Harga)'}</h3>
          <p class="text-[11px] text-slate-300">Dilengkapi No. Kontainer, Nama Mandarin, Kemasan, Remark (Bulk/Allowance), serta Upload Excel/CSV massal.</p>
        </div>
        <button onclick="WMSApp.closeModal()" class="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center"><span class="material-symbols-outlined">close</span></button>
      </div>
      <form id="plCreateForm" onsubmit="WMSViewsOps.submitPackinglist(event)" class="p-5 space-y-4 overflow-y-auto">
        <!-- Header Packinglist -->
        <div class="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div>
            <label class="block text-xs font-bold mb-1">No. Packinglist *</label>
            <input id="plNo" required type="text" ${_plEditingNo ? 'readonly' : ''} value="${esc(editHdr ? editHdr.No_Packinglist : '')}" placeholder="PL-IMP-2026-..." class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs ${_plEditingNo ? 'bg-slate-100 font-bold text-slate-600' : ''}" />
          </div>
          <div>
            <label class="block text-xs font-bold mb-1">${tr('lbl_container')} *</label>
            <input id="plKontainer" type="text" value="${esc(editHdr ? (editHdr.No_Kontainer || '') : '')}" placeholder="MSCU-482910-7 / No. Pol Truk" class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs" />
          </div>
          <div>
            <label class="block text-xs font-bold mb-1">Sumber *</label>
            <select id="plSumber" class="w-full h-10 rounded-lg border-border-structural text-xs font-semibold">
              <option value="Lokal" ${editHdr && editHdr.Sumber === 'Lokal' ? 'selected' : ''}>Lokal</option>
              <option value="Import" ${!editHdr || editHdr.Sumber === 'Import' ? 'selected' : ''}>Import</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-bold mb-1">Tanggal Packinglist</label>
            <input id="plTgl" type="date" value="${esc(editHdr ? String(editHdr.Tgl_Packinglist || '').slice(0, 10) : new Date().toISOString().slice(0, 10))}" class="w-full h-10 rounded-lg border-border-structural text-xs font-mono-data" />
          </div>
          <div class="sm:col-span-2">
            <label class="block text-xs font-bold mb-1">Supplier *</label>
            <select id="plSupplier" class="w-full h-10 rounded-lg border-border-structural text-xs">
              ${(st.masters.supplier || []).map(function (s) {
                const sel = editHdr && sameKey(editHdr.Supplier_ID, s.Supplier_ID) ? 'selected' : '';
                return `<option value="${esc(s.Supplier_ID)}" data-nama="${esc(s.Nama_Supplier)}" ${sel}>${esc(s.Nama_Supplier)} (${esc(s.Kategori)})</option>`;
              }).join('')}
            </select>
          </div>
          <div>
            <label class="block text-xs font-bold mb-1">PO Internal *</label>
            <input id="plPo" list="poDatalist" required type="text" value="${esc(editHdr ? editHdr.No_PO_Internal : '')}" placeholder="PO-INT-..." class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs" />
            <datalist id="poDatalist">${(st.masters.po || []).map(function (p) { return `<option value="${esc(p.No_PO_Internal)}">${esc(p.Brand)}</option>`; }).join('')}</datalist>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="block text-xs font-bold mb-1">Mata Uang</label>
              <select id="plCurr" class="w-full h-10 rounded-lg border-border-structural text-xs font-mono-data">
                <option value="IDR" ${!editHdr || editHdr.Mata_Uang === 'IDR' ? 'selected' : ''}>IDR</option>
                <option value="USD" ${editHdr && editHdr.Mata_Uang === 'USD' ? 'selected' : ''}>USD</option>
                <option value="RMB" ${editHdr && editHdr.Mata_Uang === 'RMB' ? 'selected' : ''}>RMB</option>
              </select>
            </div>
            <div>
              <label class="block text-xs font-bold mb-1">Kurs IDR</label>
              <input id="plKurs" type="number" value="${editHdr ? (editHdr.Kurs_IDR || 1) : 1}" min="1" class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs" />
            </div>
          </div>
        </div>

        <!-- Toolbar Unduh Template & Upload Massal Item Packinglist -->
        <div class="p-3 rounded-xl bg-sky-50 border border-sky-200 flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2 text-xs text-sky-900">
            <span class="material-symbols-outlined text-[18px] text-semantic-steel-blue">upload_file</span>
            <div>
              <div class="font-bold">Input Massal Item Packinglist (Excel / CSV)</div>
              <div class="text-[11px] text-sky-800">Unduh template, isi puluhan/ratusan item, lalu unggah langsung ke tabel di bawah.</div>
            </div>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <button type="button" onclick="WMSViewsOps.downloadPlTemplate('xlsx')" class="h-9 px-3 rounded-lg bg-white border border-emerald-600 text-emerald-700 hover:bg-emerald-50 font-bold text-[11px] flex items-center gap-1">
              <span class="material-symbols-outlined text-[15px]">download</span>${tr('btn_dl_tpl_xlsx')}
            </button>
            <button type="button" onclick="WMSViewsOps.downloadPlTemplate('csv')" class="h-9 px-3 rounded-lg bg-white border border-border-structural text-on-surface hover:bg-slate-50 font-bold text-[11px] flex items-center gap-1">
              <span class="material-symbols-outlined text-[15px]">download</span>CSV
            </button>
            <label class="h-9 px-3.5 rounded-lg bg-primary-container hover:bg-inverse-surface text-white font-bold text-[11px] flex items-center gap-1.5 cursor-pointer">
              <span class="material-symbols-outlined text-[16px]">cloud_upload</span>
              <span>${tr('btn_upload_items')}</span>
              <input type="file" accept=".xlsx,.xls,.csv" onchange="WMSViewsOps.handlePlUpload(this)" class="hidden" />
            </label>
          </div>
        </div>

        <!-- Daftar Material & Harga -->
        <div class="border-t border-border-table pt-3">
          <div class="flex items-center justify-between mb-2">
            <span class="text-xs font-bold uppercase text-on-surface">Daftar Item Material (<span id="plItemCountBadge">${_plFormItems.length}</span> baris)</span>
            <button type="button" onclick="WMSViewsOps.addPlRow()" class="h-8 px-3 rounded-lg border border-primary-container text-primary-container text-xs font-bold">+ Tambah Baris</button>
          </div>
          <div id="plItemsWrap" class="space-y-2.5 max-h-72 overflow-y-auto pr-1"></div>
          <div id="plTotalBar" class="mt-3 p-3 rounded-lg bg-slate-900 text-white flex flex-wrap justify-between items-center gap-2 font-mono-data text-xs font-bold"></div>
        </div>

        <div class="flex justify-end gap-2 pt-2 border-t border-border-table">
          <button type="button" onclick="WMSApp.closeModal()" class="h-10 px-4 rounded-lg border border-border-structural text-xs font-bold">${tr('btn_cancel')}</button>
          <button type="submit" class="h-10 px-5 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs">${_plEditingNo ? 'Simpan Perubahan Packinglist' : 'Simpan Packinglist'}</button>
        </div>
      </form>
    `;
    global.WMSApp.openModal(html, 'max-w-6xl');
    renderPlFormRows();
  }

  function downloadPlTemplate(fmt) {
    const sample = [
      {
        Kode_Barang: 'MAT-SYN-0042',
        Brand: 'AEROSTRIDE',
        Deskripsi: 'Synthetic Leather Matte 1.2mm',
        Nama_Mandarin: '哑光合成革 1.2mm',
        Ukuran: '137 CM',
        Warna: 'Jet Black',
        Jumlah_Kemasan: 20,
        Satuan: 'YARD',
        Qty_Packinglist: 400,
        Harga_Satuan: 42500,
        Remark: 'Bulk'
      },
      {
        Kode_Barang: 'MAT-THR-0550',
        Brand: 'AEROSTRIDE',
        Deskripsi: 'Benang Nylon Bonded 210D/3',
        Nama_Mandarin: '尼龙邦迪线 210D/3',
        Ukuran: '3000M',
        Warna: 'Safety Orange',
        Jumlah_Kemasan: 10,
        Satuan: 'CONE',
        Qty_Packinglist: 50,
        Harga_Satuan: 33500,
        Remark: 'Allowance'
      }
    ];
    global.DocEngineUI.exportRowsToFile(sample, 'Template_Item_Packinglist_WMS', fmt);
  }

  function handlePlUpload(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    if (typeof global.XLSX === 'undefined') {
      global.WMSApp.toast('Library SheetJS sedang dimuat, coba sebentar lagi.', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = function (e) {
      try {
        const wb = global.XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rawRows = global.XLSX.utils.sheet_to_json(ws, { defval: '' });
        if (!rawRows.length) {
          global.WMSApp.toast('File kosong — tidak ada baris item ditemukan.', 'warning');
          return;
        }
        const parsed = rawRows.map(function (r) {
          const remRaw = String(r.Remark || r.remark || 'Bulk').trim().toLowerCase();
          return {
            Kode_Barang: String(r.Kode_Barang || r['Kode Barang'] || '').trim(),
            Brand: String(r.Brand || '').trim(),
            Deskripsi: String(r.Deskripsi || '').trim(),
            Nama_Mandarin: String(r.Nama_Mandarin || r['Nama Mandarin'] || '').trim(),
            Ukuran: String(r.Ukuran || '-').trim(),
            Warna: String(r.Warna || '-').trim(),
            Kemasan: Number(r.Jumlah_Kemasan !== undefined && r.Jumlah_Kemasan !== '' ? r.Jumlah_Kemasan : (r['Jumlah Kemasan'] !== undefined && r['Jumlah Kemasan'] !== '' ? r['Jumlah Kemasan'] : (r.Kemasan || 0))),
            Satuan: String(r.Satuan || 'PCS').trim(),
            Qty_Packinglist: Number(r.Qty_Packinglist || r.Qty || 0),
            Harga_Satuan: Number(r.Harga_Satuan || r.Harga || 0),
            Remark: remRaw === 'allowance' ? 'Allowance' : 'Bulk'
          };
        }).filter(function (x) { return x.Kode_Barang || x.Deskripsi; });

        if (!parsed.length) {
          global.WMSApp.toast('Kolom Kode_Barang / Deskripsi tidak ditemukan. Gunakan Template resmi.', 'error');
          return;
        }
        _plFormItems = parsed;
        renderPlFormRows();
        global.WMSApp.toast('Berhasil memuat ' + parsed.length + ' item Packinglist dari file!', 'success');
      } catch (err) {
        global.WMSApp.toast('Gagal membaca file: ' + err.message, 'error');
      } finally {
        input.value = '';
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function renderPlFormRows() {
    const mats = global.WMSApp.state.masters.material || [];
    const wrap = document.getElementById('plItemsWrap');
    if (!wrap) return;
    const cntBadge = document.getElementById('plItemCountBadge');
    if (cntBadge) cntBadge.textContent = _plFormItems.length;

    let totQty = 0, totVal = 0;
    wrap.innerHTML = _plFormItems.map(function (it, idx) {
      const sub = Number(it.Qty_Packinglist || 0) * Number(it.Harga_Satuan || 0);
      totQty += Number(it.Qty_Packinglist || 0);
      totVal += sub;
      return `
        <div class="p-3 rounded-lg bg-slate-50 border border-border-table space-y-2 text-xs">
          <div class="grid grid-cols-2 sm:grid-cols-12 gap-2 items-end">
            <div class="sm:col-span-2">
              <label class="text-[10px] font-bold text-slate-500">Kode Barang *</label>
              <input list="matDatalist" value="${esc(it.Kode_Barang)}" onchange="WMSViewsOps.pickPlMat(${idx},this.value)" class="w-full h-9 rounded border-border-structural font-mono-data text-xs" required />
            </div>
            <div class="sm:col-span-2">
              <label class="text-[10px] font-bold text-slate-500">Brand *</label>
              <input value="${esc(it.Brand)}" oninput="WMSViewsOps.updPlRow(${idx},'Brand',this.value)" class="w-full h-9 rounded border-border-structural text-xs" required />
            </div>
            <div class="col-span-2 sm:col-span-3">
              <label class="text-[10px] font-bold text-slate-500">Deskripsi *</label>
              <input value="${esc(it.Deskripsi)}" oninput="WMSViewsOps.updPlRow(${idx},'Deskripsi',this.value)" class="w-full h-9 rounded border-border-structural text-xs" required />
            </div>
            <div class="col-span-2 sm:col-span-3">
              <label class="text-[10px] font-bold text-sky-700">${tr('lbl_mandarin')}</label>
              <input value="${esc(it.Nama_Mandarin || '')}" oninput="WMSViewsOps.updPlRow(${idx},'Nama_Mandarin',this.value)" placeholder="中文名称..." class="w-full h-9 rounded border-sky-300 text-xs" />
            </div>
            <div class="sm:col-span-2">
              <label class="text-[10px] font-bold text-amber-800">${tr('lbl_remark')} *</label>
              <select onchange="WMSViewsOps.updPlRow(${idx},'Remark',this.value)" class="w-full h-9 rounded border-amber-300 text-xs font-bold">
                <option value="Bulk" ${it.Remark !== 'Allowance' ? 'selected' : ''}>Bulk</option>
                <option value="Allowance" ${it.Remark === 'Allowance' ? 'selected' : ''}>Allowance</option>
              </select>
            </div>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-12 gap-2 items-end">
            <div class="sm:col-span-2">
              <label class="text-[10px] font-bold text-slate-500">Ukuran</label>
              <input value="${esc(it.Ukuran)}" oninput="WMSViewsOps.updPlRow(${idx},'Ukuran',this.value)" class="w-full h-9 rounded border-border-structural text-xs" />
            </div>
            <div class="sm:col-span-2">
              <label class="text-[10px] font-bold text-slate-500">Warna</label>
              <input value="${esc(it.Warna)}" oninput="WMSViewsOps.updPlRow(${idx},'Warna',this.value)" class="w-full h-9 rounded border-border-structural text-xs" />
            </div>
            <div class="sm:col-span-2">
              <label class="text-[10px] font-bold text-slate-500">${tr('lbl_packaging')}</label>
              <input type="number" min="0" step="any" value="${it.Kemasan !== undefined && it.Kemasan !== '' ? esc(it.Kemasan) : 0}" oninput="WMSViewsOps.updPlRow(${idx},'Kemasan',this.value)" placeholder="0" class="w-full h-9 rounded border-border-structural font-mono-data text-xs font-bold" />
            </div>
            <div class="sm:col-span-1">
              <label class="text-[10px] font-bold text-slate-500">Satuan</label>
              <input value="${esc(it.Satuan || 'PCS')}" oninput="WMSViewsOps.updPlRow(${idx},'Satuan',this.value)" class="w-full h-9 rounded border-border-structural font-mono-data text-xs" />
            </div>
            <div class="sm:col-span-2">
              <label class="text-[10px] font-bold text-slate-500">Qty PL *</label>
              <input type="number" min="0.01" step="any" value="${it.Qty_Packinglist}" oninput="WMSViewsOps.updPlRow(${idx},'Qty_Packinglist',this.value)" class="w-full h-9 rounded border-border-structural font-mono-data text-xs font-bold" required />
            </div>
            <div class="sm:col-span-2">
              <label class="text-[10px] font-bold text-emerald-700">Harga Satuan *</label>
              <input type="number" min="0" step="any" value="${it.Harga_Satuan}" oninput="WMSViewsOps.updPlRow(${idx},'Harga_Satuan',this.value)" class="w-full h-9 rounded border-emerald-400 font-mono-data text-xs font-bold" required />
            </div>
            <div class="sm:col-span-1 flex items-center justify-between gap-1">
              <span class="font-mono-data text-[10px] font-bold text-slate-600 truncate" title="${rp(sub)}">#${idx + 1}</span>
              <button type="button" onclick="WMSViewsOps.delPlRow(${idx})" class="text-red-600 hover:bg-red-50 p-1 rounded"><span class="material-symbols-outlined text-[18px]">delete</span></button>
            </div>
          </div>
        </div>`;
    }).join('') +
      `<datalist id="matDatalist">${mats.map(function (m) { return `<option value="${esc(m.Kode_Barang)}">${esc(m.Brand)} — ${esc(m.Deskripsi)}</option>`; }).join('')}</datalist>`;

    document.getElementById('plTotalBar').innerHTML = `<span>Total Item: ${_plFormItems.length} • Total Qty: ${num(totQty)}</span><span class="text-orange-300">Total Nilai: ${rp(totVal)}</span>`;
  }

  function pickPlMat(idx, kode) {
    const m = (global.WMSApp.state.masters.material || []).find(function (x) { return sameKey(x.Kode_Barang, kode); });
    _plFormItems[idx].Kode_Barang = kode;
    if (m) {
      _plFormItems[idx].Brand = m.Brand;
      _plFormItems[idx].Deskripsi = m.Deskripsi;
      _plFormItems[idx].Ukuran = m.Ukuran;
      _plFormItems[idx].Warna = m.Warna;
      _plFormItems[idx].Satuan = m.Satuan || 'PCS';
    }
    renderPlFormRows();
  }
  function updPlRow(idx, field, val) {
    _plFormItems[idx][field] = (field === 'Qty_Packinglist' || field === 'Harga_Satuan' || field === 'Kemasan') ? Number(val || 0) : val;
    const bar = document.getElementById('plTotalBar');
    if (bar) {
      let q = 0, v = 0;
      _plFormItems.forEach(function (i) { q += Number(i.Qty_Packinglist || 0); v += Number(i.Qty_Packinglist || 0) * Number(i.Harga_Satuan || 0); });
      bar.innerHTML = `<span>Total Item: ${_plFormItems.length} • Total Qty: ${num(q)}</span><span class="text-orange-300">Total Nilai: ${rp(v)}</span>`;
    }
  }
  function addPlRow() {
    _plFormItems.push({ Kode_Barang: '', Brand: '', Deskripsi: '', Nama_Mandarin: '', Ukuran: '-', Warna: '-', Kemasan: 1, Satuan: 'PCS', Qty_Packinglist: 1, Harga_Satuan: 0, Remark: 'Bulk' });
    renderPlFormRows();
  }
  function delPlRow(idx) {
    if (_plFormItems.length <= 1) return;
    _plFormItems.splice(idx, 1);
    renderPlFormRows();
  }

  async function submitPackinglist(e) {
    e.preventDefault();
    const form = e.target;
    const supEl = document.getElementById('plSupplier');
    const supOpt = supEl.options[supEl.selectedIndex];
    const header = {
      No_Packinglist: document.getElementById('plNo').value.trim(),
      No_Kontainer: document.getElementById('plKontainer').value.trim(),
      Sumber: document.getElementById('plSumber').value,
      Tgl_Packinglist: document.getElementById('plTgl').value,
      Supplier_ID: supEl.value,
      Supplier_Nama: supOpt ? supOpt.getAttribute('data-nama') : '',
      No_PO_Internal: document.getElementById('plPo').value.trim(),
      Mata_Uang: document.getElementById('plCurr').value,
      Kurs_IDR: Number(document.getElementById('plKurs').value || 1)
    };
    const action = _plEditingNo ? 'packinglist.update' : 'packinglist.save';
    setSubmitBusy(form, true, 'Menyimpan Packinglist...');
    try {
      const res = await global.WMSApi.call(action, { header: header, items: _plFormItems });
      if (!res.success) { global.WMSApp.toast(res.message, 'error'); return; }
      _plEditingNo = null;
      global.WMSApp.toast(res.message, 'success');
      global.WMSApp.closeModal();
      await global.WMSApp.refreshData(true);
      renderPackinglist();
    } catch (err) {
      global.WMSApp.toast('Gagal menyimpan Packinglist: ' + err.message, 'error');
    } finally {
      setSubmitBusy(form, false);
    }
  }

  function buildUnldAllocRowHtml(detailId, loks, defaultLok, qtyVal, kemasanVal, noteVal, rowIdx, canDelete) {
    const lokOptsHtml = loks.length
      ? loks.map(function (l) {
          const sel = sameKey(l.Kode_Lokator, defaultLok) ? 'selected' : '';
          return `<option value="${esc(l.Kode_Lokator)}" ${sel}>${esc(l.Kode_Lokator)} — ${esc(l.Nama_Zona || '')} (${esc(l.Tipe_Lokator)})</option>`;
        }).join('')
      : '<option value="">-- Belum ada lokator aktif --</option>';

    return `
      <div class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end p-2.5 rounded-lg bg-slate-50 border border-border-table" data-unld-alloc="${esc(detailId)}">
        <div class="sm:col-span-2">
          <label class="unld-qty-lbl block text-[10px] font-bold uppercase text-on-surface-variant mb-1">Lokator #${rowIdx} — Qty</label>
          <input type="number" min="0" step="any" value="${qtyVal}" oninput="WMSViewsOps.recalcUnldItem(this)" class="unld-qty w-full h-10 rounded-lg border-2 border-primary-container font-mono-data font-bold text-sm" />
        </div>
        <div class="sm:col-span-2">
          <label class="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">Jml Kemasan</label>
          <input type="number" min="0" step="any" value="${kemasanVal}" oninput="WMSViewsOps.recalcUnldItem(this)" class="unld-kemasan w-full h-10 rounded-lg border-border-structural font-mono-data font-bold text-sm" />
        </div>
        <div class="sm:col-span-4">
          <label class="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">Lokator Penempatan *</label>
          <div class="flex gap-1.5">
            <select class="unld-lok flex-1 h-10 rounded-lg border-border-structural font-mono-data text-xs font-bold" required>
              ${lokOptsHtml}
            </select>
            <button type="button" onclick="WMSViewsOps.scanLocatorForRow(this)" class="h-10 w-10 rounded-lg bg-white border border-border-structural hover:bg-orange-100 flex items-center justify-center shrink-0" title="Scan QR Lokator">
              <span class="material-symbols-outlined text-[18px]">qr_code_scanner</span>
            </button>
          </div>
        </div>
        <div class="sm:col-span-3">
          <label class="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">Catatan</label>
          <input type="text" value="${esc(noteVal || '')}" placeholder="Opsional (mis. palet 1)..." class="unld-note w-full h-10 rounded-lg border-border-structural text-xs" />
        </div>
        <div class="sm:col-span-1 flex justify-end">
          <button type="button" onclick="WMSViewsOps.delUnldSplit(this)" class="unld-del-btn h-10 w-10 rounded-lg border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 flex items-center justify-center ${canDelete ? '' : 'opacity-30 pointer-events-none'}" title="Hapus baris pecahan lokator">
            <span class="material-symbols-outlined text-[18px]">delete</span>
          </button>
        </div>
      </div>`;
  }

  function updateUnldItemSummary(itemCard) {
    if (!itemCard) return;
    const sisa = Number(itemCard.getAttribute('data-sisa') || 0);
    const targetKem = Number(itemCard.getAttribute('data-kemasan') || 0);
    const satuan = itemCard.getAttribute('data-satuan') || '';
    const allocRows = itemCard.querySelectorAll('[data-unld-alloc]');
    let sum = 0;
    let sumKem = 0;
    allocRows.forEach(function (row, idx) {
      sum += Number(row.querySelector('.unld-qty').value || 0);
      const kemInp = row.querySelector('.unld-kemasan');
      if (kemInp) sumKem += Number(kemInp.value || 0);
      const lbl = row.querySelector('.unld-qty-lbl');
      if (lbl) lbl.textContent = 'Lokator #' + (idx + 1) + ' — Qty';
      const delBtn = row.querySelector('.unld-del-btn');
      if (delBtn) {
        delBtn.classList.toggle('opacity-30', allocRows.length <= 1);
        delBtn.classList.toggle('pointer-events-none', allocRows.length <= 1);
      }
    });
    const badge = itemCard.querySelector('.unld-sum-badge');
    if (badge) {
      const diff = sum - sisa;
      const cls = sum === 0
        ? 'bg-slate-100 text-slate-600'
        : (Math.abs(diff) < 1e-9 ? 'bg-emerald-100 text-emerald-800' : (diff < 0 ? 'bg-amber-100 text-amber-800' : 'bg-sky-100 text-sky-800'));
      badge.className = 'unld-sum-badge px-2.5 py-1 rounded-full font-mono-data text-[11px] font-bold ' + cls;
      const kemText = targetKem > 0 || sumKem > 0 ? ' • Kemasan: ' + num(sumKem) + (targetKem > 0 ? '/' + num(targetKem) : '') : '';
      badge.textContent = 'Qty: ' + num(sum) + '/' + num(sisa) + (satuan ? ' ' + satuan : '') + kemText + (allocRows.length > 1 ? ' (' + allocRows.length + ' lokator)' : '');
    }
  }

  function recalcUnldItem(el) {
    const card = el && el.closest('[data-unld-row]');
    if (card) updateUnldItemSummary(card);
  }

  function addUnldSplit(btn) {
    const card = btn && btn.closest('[data-unld-row]');
    if (!card) return;
    const detailId = card.getAttribute('data-unld-row');
    const sisa = Number(card.getAttribute('data-sisa') || 0);
    const targetKem = Number(card.getAttribute('data-kemasan') || 0);
    const listWrap = card.querySelector('.unld-alloc-list');
    const st = global.WMSApp.state;
    const loks = (st.masters.lokator || []).filter(function (l) { return String(l.Status || 'Aktif').trim().toLowerCase() === 'aktif'; });

    let allocated = 0;
    let allocatedKem = 0;
    const usedLoks = {};
    listWrap.querySelectorAll('[data-unld-alloc]').forEach(function (r) {
      allocated += Number(r.querySelector('.unld-qty').value || 0);
      const kemInp = r.querySelector('.unld-kemasan');
      if (kemInp) allocatedKem += Number(kemInp.value || 0);
      const lk = r.querySelector('.unld-lok').value;
      if (lk) usedLoks[lk] = true;
    });
    const rem = Math.max(0, Math.round((sisa - allocated) * 10000) / 10000);
    const remKem = Math.max(0, Math.round((targetKem - allocatedKem) * 10000) / 10000);
    const nextLokObj = loks.find(function (l) { return !usedLoks[l.Kode_Lokator]; }) || loks[0];
    const nextLok = nextLokObj ? nextLokObj.Kode_Lokator : '';
    const nextIdx = listWrap.querySelectorAll('[data-unld-alloc]').length + 1;

    listWrap.insertAdjacentHTML('beforeend', buildUnldAllocRowHtml(detailId, loks, nextLok, rem, remKem, '', nextIdx, true));
    updateUnldItemSummary(card);
  }

  function delUnldSplit(btn) {
    const row = btn && btn.closest('[data-unld-alloc]');
    const card = btn && btn.closest('[data-unld-row]');
    if (!row || !card) return;
    const all = card.querySelectorAll('[data-unld-alloc]');
    if (all.length <= 1) return;
    row.remove();
    updateUnldItemSummary(card);
  }

  // Validasi Bongkar & Put-Away Lokator (Mendukung Multi-Lokator / Pecah Qty)
  function openUnloading(noPl) {
    const st = global.WMSApp.state;
    const targetPl = String(noPl === undefined || noPl === null ? '' : noPl).trim();
    const hdr = (st.packinglist.headers || []).find(function (h) { return sameKey(h.No_Packinglist, targetPl); });
    const dets = (st.packinglist.details || []).filter(function (d) { return sameKey(d.No_Packinglist, targetPl); });
    const loks = (st.masters.lokator || []).filter(function (l) { return String(l.Status || 'Aktif').trim().toLowerCase() === 'aktif'; });
    if (!hdr) {
      global.WMSApp.toast('Packinglist "' + targetPl + '" tidak ditemukan di memori. Silakan klik tombol Refresh.', 'error');
      return;
    }

    const html = `
      <div class="wms-view-enter space-y-4">
        <button onclick="WMSApp.go('packinglist')" class="text-xs font-bold text-on-surface-variant hover:text-on-surface flex items-center gap-1">
          <span class="material-symbols-outlined text-[16px]">arrow_back</span>Kembali ke Daftar Packinglist
        </button>

        <div class="rounded-xl bg-primary-container text-white p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div class="flex items-center gap-2 flex-wrap">
              <span class="font-mono-data text-lg font-extrabold">${esc(hdr.No_Packinglist)}</span>
              ${hdr.No_Kontainer ? `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-mono-data font-bold bg-slate-700 text-orange-200">Kontainer: ${esc(hdr.No_Kontainer)}</span>` : ''}
              <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-500 text-white">${esc(hdr.Sumber)}</span>
              <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500 text-white">${esc(hdr.Status_Bongkar)}</span>
            </div>
            <div class="text-xs text-slate-300 mt-1">Supplier: <strong>${esc(hdr.Supplier_Nama)}</strong> • PO Internal: <strong class="font-mono-data text-orange-300">${esc(hdr.No_PO_Internal)}</strong></div>
            <div class="text-[11px] text-orange-200 mt-1">💡 Tip: Klik <strong>+ Pecah Lokator</strong> pada item bila 1 jenis barang perlu dibagi ke beberapa lokator rak berbeda.</div>
          </div>
          <div class="flex gap-2">
            <button onclick="WMSViewsOps.fillAllAktual()" class="h-10 px-3.5 rounded-lg bg-inverse-surface hover:bg-slate-700 text-white text-xs font-bold">Auto-Isi Aktual = Sisa PL</button>
            <button onclick="WMSApp.openReport('packinglist','${esc(hdr.No_Packinglist)}')" class="h-10 px-3.5 rounded-lg border border-slate-500 text-white text-xs font-bold flex items-center gap-1"><span class="material-symbols-outlined text-[16px]">picture_as_pdf</span>Report PDF</button>
          </div>
        </div>

        ${!loks.length ? `
          <div class="p-4 rounded-xl bg-red-50 border border-red-300 text-xs text-red-900 flex items-center justify-between gap-3">
            <div><strong>Master Lokator aktif masih kosong!</strong> Tambahkan minimal 1 lokator aktif di menu Master Data sebelum validasi bongkar.</div>
            <button type="button" onclick="WMSApp.go('master')" class="h-9 px-3 rounded-lg bg-semantic-crimson text-white font-bold shrink-0">Buka Master Lokator</button>
          </div>` : ''}

        ${!dets.length ? `
          <div class="wms-card p-8 text-center space-y-2">
            <span class="material-symbols-outlined text-[40px] text-amber-500">inventory_2</span>
            <div class="text-sm font-bold text-on-surface">Detail Item Packinglist Tidak Ditemukan</div>
            <p class="text-xs text-on-surface-variant">Pastikan sheet <code>Packinglist_Detail</code> memiliki baris dengan No_Packinglist <strong>${esc(hdr.No_Packinglist)}</strong>, lalu klik Refresh.</p>
          </div>` : `
        <form onsubmit="WMSViewsOps.submitUnloading(event,'${esc(hdr.No_Packinglist)}')" class="space-y-3">
          ${dets.map(function (d) {
            const sisa = Math.max(0, Number(d.Qty_Packinglist) - Number(d.Qty_Aktual_Bongkar || 0));
            const totalKem = Number(d.Kemasan || 0);
            const sisaKem = Number(d.Qty_Aktual_Bongkar || 0) <= 0
              ? totalKem
              : (Number(d.Qty_Packinglist || 0) > 0 ? Math.round((sisa / Number(d.Qty_Packinglist)) * totalKem) : 0);
            const defLokObj = (d.Remark === 'Allowance' ? loks.find(function (l) { return l.Tipe_Lokator === 'Allowance'; }) : null) || loks[0];
            const defLok = defLokObj ? defLokObj.Kode_Lokator : '';
            const kemBadge = totalKem > 0 ? ' • Kemasan: ' + num(sisaKem) + '/' + num(sisaKem) : '';
            return `
              <div class="wms-card p-4 space-y-3" data-unld-row="${esc(d.PL_Detail_ID)}" data-sisa="${sisa}" data-kemasan="${sisaKem}" data-satuan="${esc(d.Satuan || '')}">
                <div class="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-border-table">
                  <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <span class="font-mono-data font-bold text-sm text-on-surface">${esc(d.Kode_Barang)}</span>
                      <span class="px-2 py-0.5 rounded bg-slate-100 text-[10px] font-bold">${esc(d.Brand)}</span>
                      <span class="px-2 py-0.5 rounded bg-slate-100 font-mono-data text-[10px]">${esc(d.No_PO_Internal)}</span>
                      <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${d.Remark === 'Allowance' ? 'bg-amber-100 text-amber-800' : 'bg-sky-100 text-sky-800'}">${esc(d.Remark || 'Bulk')}</span>
                    </div>
                    <div class="text-xs text-on-surface mt-1 font-medium">${esc(d.Deskripsi)}${d.Nama_Mandarin ? ' <span class="text-sky-700 font-semibold">(' + esc(d.Nama_Mandarin) + ')</span>' : ''} — <strong>${esc(d.Ukuran)} / ${esc(d.Warna)}</strong>${d.Kemasan !== undefined && d.Kemasan !== '' ? ' • Jml Kemasan: <strong class="font-mono-data">' + num(d.Kemasan) + '</strong>' : ''}</div>
                    <div class="text-[11px] font-mono-data text-on-surface-variant mt-0.5">Qty PL: <strong>${num(d.Qty_Packinglist)} ${esc(d.Satuan)}</strong> • Sudah Bongkar: <strong>${num(d.Qty_Aktual_Bongkar)}</strong> • Harga: <strong class="text-emerald-700">${rp(d.Harga_Satuan)}</strong></div>
                  </div>
                  <div class="flex items-center gap-2 shrink-0 flex-wrap">
                    <span class="unld-sum-badge px-2.5 py-1 rounded-full font-mono-data text-[11px] font-bold ${sisa > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}">Qty: ${num(sisa)}/${num(sisa)} ${esc(d.Satuan || '')}${kemBadge}</span>
                    <button type="button" onclick="WMSViewsOps.addUnldSplit(this)" class="h-8 px-3 rounded-lg bg-orange-50 border border-secondary-container text-secondary-container hover:bg-secondary-container hover:text-white font-bold text-[11px] flex items-center gap-1 transition-colors">
                      <span class="material-symbols-outlined text-[15px]">call_split</span>
                      <span>+ Pecah Lokator</span>
                    </button>
                  </div>
                </div>
                <div class="unld-alloc-list space-y-2">
                  ${buildUnldAllocRowHtml(d.PL_Detail_ID, loks, defLok, sisa, sisaKem, '', 1, false)}
                </div>
              </div>`;
          }).join('')}

          <div class="wms-card p-4 flex flex-wrap items-center justify-between gap-3 sticky bottom-20 lg:bottom-4 shadow-lg border-2 border-primary-container">
            <label class="flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input id="unldForceDone" type="checkbox" class="rounded text-secondary-container" />
              <span>Tandai Packinglist Selesai (meski ada selisih kurang)</span>
            </label>
            <button type="submit" class="h-12 px-6 rounded-lg bg-semantic-emerald hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-2">
              <span class="material-symbols-outlined text-[20px]">check_circle</span>
              <span>Konfirmasi Bongkar &amp; Akui sebagai Stok Gudang</span>
            </button>
          </div>
        </form>`}
      </div>
    `;
    document.getElementById('mainContent').innerHTML = html;
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function fillAllAktual() {
    document.querySelectorAll('[data-unld-row]').forEach(function (card) {
      const sisa = Number(card.getAttribute('data-sisa') || 0);
      const targetKem = Number(card.getAttribute('data-kemasan') || 0);
      const inputs = card.querySelectorAll('.unld-qty');
      const kemInputs = card.querySelectorAll('.unld-kemasan');
      if (!inputs.length) return;
      if (inputs.length === 1) {
        inputs[0].value = sisa;
        if (kemInputs[0]) kemInputs[0].value = targetKem;
      } else {
        let sum = 0;
        inputs.forEach(function (inp) { sum += Number(inp.value || 0); });
        if (sum === 0) {
          inputs[0].value = sisa;
        } else if (sum < sisa) {
          const last = inputs[inputs.length - 1];
          last.value = Math.round((Number(last.value || 0) + (sisa - sum)) * 10000) / 10000;
        }
        let sumKem = 0;
        kemInputs.forEach(function (inp) { sumKem += Number(inp.value || 0); });
        if (kemInputs.length && sumKem === 0) {
          kemInputs[0].value = targetKem;
        } else if (kemInputs.length && sumKem < targetKem) {
          const lastK = kemInputs[kemInputs.length - 1];
          lastK.value = Math.round((Number(lastK.value || 0) + (targetKem - sumKem)) * 10000) / 10000;
        }
      }
      updateUnldItemSummary(card);
    });
  }

  function scanLocatorForRow(btn) {
    const sel = btn.parentElement.querySelector('.unld-lok');
    global.WMSScanner.openScanModal('Scan Barcode / QR Lokator Tujuan', function (code) {
      const q = String(code).trim().toUpperCase();
      for (let i = 0; i < sel.options.length; i++) {
        if (sel.options[i].value.toUpperCase() === q) { sel.selectedIndex = i; global.WMSApp.toast('Lokator dipilih: ' + q, 'success'); return; }
      }
      global.WMSApp.toast('Lokator "' + q + '" tidak ada di daftar master.', 'warning');
    });
  }

  function printValidatedLotByIdx(idx) {
    const lot = _lastValidatedLots[idx];
    if (!lot || !global.StrukUI) return;
    global.WMSApp.closeModal();
    global.StrukUI.cetakLabelLot(lot);
  }

  async function submitUnloading(e, noPl) {
    e.preventDefault();
    const form = e.target;
    const lines = [];
    let missingLok = false;
    document.querySelectorAll('[data-unld-alloc]').forEach(function (row) {
      const qty = Number(row.querySelector('.unld-qty').value || 0);
      if (qty > 0) {
        const lok = row.querySelector('.unld-lok').value;
        const kemEl = row.querySelector('.unld-kemasan');
        const kem = kemEl ? Number(kemEl.value || 0) : 0;
        if (!lok) missingLok = true;
        lines.push({
          PL_Detail_ID: row.getAttribute('data-unld-alloc'),
          Qty_Aktual_Input: qty,
          Kemasan: kem,
          Kode_Lokator_Tujuan: lok,
          Catatan: row.querySelector('.unld-note').value
        });
      }
    });
    if (!lines.length) { global.WMSApp.toast('Isi minimal satu Qty Aktual > 0.', 'warning'); return; }
    if (missingLok) { global.WMSApp.toast('Pilih Lokator Penempatan terlebih dahulu.', 'warning'); return; }
    const forceComplete = document.getElementById('unldForceDone').checked;
    setSubmitBusy(form, true, 'Memvalidasi Bongkar...');
    try {
      const res = await global.WMSApi.call('packinglist.validate', { No_Packinglist: String(noPl), lines: lines, forceComplete: forceComplete });
      if (!res.success) { global.WMSApp.toast(res.message, 'error'); return; }

      global.WMSApp.toast(res.message, 'success');
      await global.WMSApp.refreshData(true);

      const lots = (res.data && res.data.lots) || [];
      _lastValidatedLots = lots;
      global.WMSApp.openModal(`
        <div class="p-6 text-center space-y-4 overflow-y-auto">
          <div class="w-14 h-14 rounded-full bg-emerald-100 text-emerald-700 mx-auto flex items-center justify-center"><span class="material-symbols-outlined text-[34px]">verified</span></div>
          <div>
            <h3 class="font-bold text-base text-on-surface">Stok Resmi Diakui (${esc(res.data.No_Terima)})</h3>
            <p class="text-xs text-on-surface-variant mt-1">${lots.length} alokasi lot material telah ditempatkan ke lokator. Anda dapat mencetak Label Barcode masing-masing lokator atau Report Penerimaan Packinglist.</p>
          </div>
          ${lots.length ? `
          <div class="text-left max-h-48 overflow-y-auto space-y-1.5 bg-slate-50 p-3 rounded-lg border border-border-table">
            ${lots.map(function (lt, i) {
              return `<div class="flex items-center justify-between gap-2 bg-white px-2.5 py-2 rounded border border-border-table text-xs">
                <div class="min-w-0">
                  <div class="font-mono-data font-bold text-on-surface truncate">${esc(lt.Kode_Lokator)} • ${esc(lt.Kode_Barang)}</div>
                  <div class="text-[10px] text-on-surface-variant truncate">${esc(lt.Deskripsi || '')} — Saldo: <strong class="font-mono-data text-emerald-700">${num(lt.Qty_Saldo)} ${esc(lt.Satuan || '')}</strong>${Number(lt.Kemasan || 0) > 0 ? ' • Kemasan: <strong class="font-mono-data">' + num(lt.Kemasan) + '</strong>' : ''}</div>
                </div>
                <button type="button" onclick="WMSViewsOps.printValidatedLotByIdx(${i})" class="h-8 px-2.5 rounded-lg bg-secondary-container text-white font-bold text-[11px] shrink-0 flex items-center gap-1"><span class="material-symbols-outlined text-[14px]">barcode</span>Label</button>
              </div>`;
            }).join('')}
          </div>` : ''}
          <div class="flex flex-col sm:flex-row gap-2 justify-center">
            <button onclick="WMSApp.closeModal();WMSApp.openReport('packinglist','${esc(noPl)}')" class="h-11 px-4 rounded-lg bg-primary-container text-white font-bold text-xs flex items-center justify-center gap-1.5"><span class="material-symbols-outlined text-[18px]">picture_as_pdf</span>Report Penerimaan PDF</button>
            <button onclick="WMSApp.closeModal();WMSApp.go('packinglist')" class="h-11 px-4 rounded-lg border border-border-structural text-xs font-bold">Selesai</button>
          </div>
        </div>`, 'max-w-lg');
    } catch (err) {
      global.WMSApp.toast('Gagal memproses validasi bongkar: ' + err.message, 'error');
    } finally {
      setSubmitBusy(form, false);
    }
  }

  // ==========================================================================
  // 3. BARANG KELUAR KE 11 LINE PRODUKSI (OUTBOUND + OWNER EDIT)
  // ==========================================================================
  function quickOutboundLot(idStok) {
    const lot = (global.WMSApp.state.stok || []).find(function (s) { return sameKey(s.ID_Stok, idStok); });
    if (lot && !_outboundCart.some(function (c) { return sameKey(c.ID_Stok, idStok); })) {
      _outboundCart.push({ lot: lot, ID_Stok: lot.ID_Stok, Qty_Keluar: Math.min(10, Number(lot.Qty_Saldo)) });
    }
    _outboundTab = 'form';
    global.WMSApp.go('outbound');
  }

  function renderOutbound() {
    const st = global.WMSApp.state;
    const owner = isOwnerUser();
    const lines = st.masters.produksi || [];
    const activeLots = (st.stok || []).filter(function (s) { return Number(s.Qty_Saldo) > 0; });

    const html = `
      <div class="wms-view-enter space-y-4">
        <div class="flex gap-2 bg-slate-200 p-1 rounded-xl w-fit">
          <button onclick="WMSViewsOps.setOutboundTab('form')" class="h-10 px-4 rounded-lg text-xs font-bold ${_outboundTab === 'form' ? 'bg-primary-container text-white' : 'text-on-surface-variant'}">Form Pengeluaran Baru</button>
          <button onclick="WMSViewsOps.setOutboundTab('history')" class="h-10 px-4 rounded-lg text-xs font-bold ${_outboundTab === 'history' ? 'bg-primary-container text-white' : 'text-on-surface-variant'}">Riwayat &amp; Slip PDF (${(st.transaksi.keluar || []).length})</button>
        </div>

        ${_outboundTab === 'form' ? `
        <form onsubmit="WMSViewsOps.submitOutbound(event)" class="space-y-4">
          <div class="wms-card p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label class="block text-xs font-bold mb-1">Tujuan Unit Produksi (11 Line) *</label>
              <select id="outTujuan" required class="w-full h-11 rounded-lg border-border-structural text-xs font-bold">
                ${lines.map(function (l) { return `<option value="${esc(l.Nama_Line)}">${esc(l.Nama_Line)} (${esc(l.Kategori_Unit)})</option>`; }).join('')}
              </select>
            </div>
            <div>
              <label class="block text-xs font-bold mb-1">Nama Peminta Material (Produksi) *</label>
              <input id="outPeminta" required type="text" placeholder="Nama leader / operator produksi..." class="w-full h-11 rounded-lg border-border-structural text-xs" />
            </div>
            <div>
              <label class="block text-xs font-bold mb-1">Nama Penyiap (Staff Gudang) *</label>
              <input id="outPenyiap" required type="text" value="${esc((st.user && st.user.nama) || '')}" class="w-full h-11 rounded-lg border-border-structural text-xs" />
            </div>
            <div>
              <label class="block text-xs font-bold mb-1">Catatan / No. SPK</label>
              <input id="outCatatan" type="text" placeholder="Shift 1 / SPK..." class="w-full h-11 rounded-lg border-border-structural text-xs" />
            </div>
          </div>

          <div class="wms-card p-4 space-y-3">
            <div class="flex flex-col sm:flex-row gap-2">
              <button type="button" onclick="WMSViewsOps.scanAddOutbound()" class="h-11 px-4 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs flex items-center justify-center gap-1.5 shrink-0">
                <span class="material-symbols-outlined text-[18px]">qr_code_scanner</span>Scan Barcode/QR Lot
              </button>
              <select id="outPickLot" class="flex-1 h-11 rounded-lg border-border-structural font-mono-data text-xs">
                <option value="">-- Pilih Lot Stok Aktif (Lokator | PO | Kode | Warna | Saldo) --</option>
                ${activeLots.map(function (l) {
                  return `<option value="${esc(l.ID_Stok)}">[${esc(l.Kode_Lokator)}] ${esc(l.Kode_Barang)} | ${esc(l.No_PO_Internal)} | ${esc(l.Ukuran)}/${esc(l.Warna)} | Saldo: ${num(l.Qty_Saldo)} ${esc(l.Satuan)}</option>`;
                }).join('')}
              </select>
              <button type="button" onclick="WMSViewsOps.addSelectedOutbound()" class="h-11 px-4 rounded-lg bg-primary-container text-white font-bold text-xs shrink-0">+ Tambah</button>
            </div>

            <div class="overflow-x-auto">
              <table class="wms-table w-full text-left text-xs">
                <thead>
                  <tr>
                    <th class="px-3 py-2">Lokator Asal</th><th class="px-3 py-2">PO Internal &amp; Kode</th>
                    <th class="px-3 py-2">Brand / Uk / Warna</th><th class="px-3 py-2 text-right">Saldo</th>
                    <th class="px-3 py-2 w-36">Qty Keluar *</th><th class="px-3 py-2"></th>
                  </tr>
                </thead>
                <tbody>
                  ${_outboundCart.length ? _outboundCart.map(function (c, idx) {
                    const over = Number(c.Qty_Keluar) > Number(c.lot.Qty_Saldo);
                    return `<tr>
                      <td class="px-3 py-2.5 font-mono-data font-bold">${esc(c.lot.Kode_Lokator)}</td>
                      <td class="px-3 py-2.5 font-mono-data"><strong>${esc(c.lot.Kode_Barang)}</strong><div class="text-[10px] text-slate-500">${esc(c.lot.No_PO_Internal)}</div></td>
                      <td class="px-3 py-2.5">${esc(c.lot.Brand)} — ${esc(c.lot.Ukuran)} / ${esc(c.lot.Warna)}</td>
                      <td class="px-3 py-2.5 font-mono-data text-right font-bold text-emerald-700">${num(c.lot.Qty_Saldo)} ${esc(c.lot.Satuan)}</td>
                      <td class="px-3 py-2.5">
                        <input type="number" min="0.01" max="${c.lot.Qty_Saldo}" step="any" value="${c.Qty_Keluar}" oninput="WMSViewsOps.updOutboundQty(${idx},this.value)" class="w-full h-10 rounded-lg font-mono-data font-bold text-xs ${over ? 'border-2 border-red-600 bg-red-50' : 'border-border-structural'}" required />
                      </td>
                      <td class="px-3 py-2.5 text-right"><button type="button" onclick="WMSViewsOps.delOutboundItem(${idx})" class="text-red-600 p-1"><span class="material-symbols-outlined text-[18px]">delete</span></button></td>
                    </tr>`;
                  }).join('') : '<tr><td colspan="6" class="px-4 py-8 text-center text-slate-400">Belum ada item di keranjang pengeluaran. Scan QR Lot atau pilih material di atas.</td></tr>'}
                </tbody>
              </table>
            </div>

            <div class="flex justify-end gap-2 pt-2 border-t border-border-table">
              <button type="button" onclick="WMSViewsOps.clearOutbound()" class="h-11 px-4 rounded-lg border border-border-structural text-xs font-bold">Reset</button>
              <button type="submit" class="h-11 px-6 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs flex items-center gap-1.5">
                <span class="material-symbols-outlined text-[18px]">send</span>Simpan Pengeluaran &amp; Cetak Slip
              </button>
            </div>
          </div>
        </form>
        ` : `
        <div class="wms-card overflow-x-auto">
          <table class="wms-table w-full text-left text-xs">
            <thead>
              <tr>
                <th class="px-4 py-3">No. Slip Keluar</th><th class="px-4 py-3">Tanggal</th><th class="px-4 py-3">Tujuan Produksi</th>
                <th class="px-4 py-3">Peminta / Penyiap</th><th class="px-4 py-3">Material &amp; Lokator</th><th class="px-4 py-3 text-right">Qty Keluar</th><th class="px-4 py-3 text-right">Aksi / Report</th>
              </tr>
            </thead>
            <tbody>
              ${(st.transaksi.keluar || []).map(function (r) {
                return `<tr>
                  <td class="px-4 py-2.5 font-mono-data font-bold">${esc(r.No_Slip_Keluar)}</td>
                  <td class="px-4 py-2.5 font-mono-data">${esc(String(r.Tanggal_Keluar || '').slice(0, 10))}</td>
                  <td class="px-4 py-2.5"><span class="px-2.5 py-0.5 rounded-full bg-sky-100 text-sky-800 font-bold text-[10px]">${esc(r.Tujuan_Produksi)}</span></td>
                  <td class="px-4 py-2.5"><strong>${esc(r.Nama_Peminta)}</strong><div class="text-[10px] text-slate-500">Penyiap: ${esc(r.Nama_Penyiap)}</div></td>
                  <td class="px-4 py-2.5"><span class="font-mono-data font-bold">${esc(r.Kode_Barang)}</span> (${esc(r.Kode_Lokator_Asal)})<div class="text-[10px] text-slate-500">${esc(r.No_PO_Internal)} • ${esc(r.Ukuran)}/${esc(r.Warna)}</div></td>
                  <td class="px-4 py-2.5 font-mono-data text-right font-bold text-secondary-container">${num(r.Qty_Keluar)} ${esc(r.Satuan)}</td>
                  <td class="px-4 py-2.5 text-right whitespace-nowrap space-x-1">
                    ${owner ? `<button onclick='WMSViewsOps.openEditOutboundModal(${JSON.stringify(r).replace(/'/g, "&#39;")})' class="h-8 px-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 font-bold text-[11px] inline-flex items-center gap-1"><span class="material-symbols-outlined text-[14px]">edit</span>Edit</button>` : ''}
                    <button onclick="WMSApp.openReport('outbound','${esc(r.No_Slip_Keluar)}')" class="h-8 px-2.5 rounded-lg border border-primary-container text-primary-container font-bold text-[11px]">PDF A4</button>
                  </td>
                </tr>`;
              }).join('') || '<tr><td colspan="7" class="px-4 py-8 text-center text-slate-400">Belum ada transaksi pengeluaran.</td></tr>'}
            </tbody>
          </table>
        </div>`}
      </div>
    `;
    document.getElementById('mainContent').innerHTML = html;
  }

  function openEditOutboundModal(row) {
    const lines = global.WMSApp.state.masters.produksi || [];
    global.WMSApp.openModal(`
      <div class="px-5 py-4 bg-primary-container text-white flex items-center justify-between">
        <h3 class="font-bold text-sm">Edit Barang Keluar (Owner) — ${esc(row.No_Slip_Keluar)}</h3>
        <button onclick="WMSApp.closeModal()" class="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center"><span class="material-symbols-outlined">close</span></button>
      </div>
      <form onsubmit="WMSViewsOps.submitEditOutbound(event,'${esc(row.No_Slip_Keluar)}','${esc(row.ID_Stok)}')" class="p-5 space-y-3">
        <div class="p-2.5 rounded-lg bg-slate-50 border text-xs font-mono-data">Material: <strong>${esc(row.Kode_Barang)}</strong> • Lokator: <strong>${esc(row.Kode_Lokator_Asal)}</strong></div>
        <div>
          <label class="block text-xs font-bold mb-1">Tujuan Produksi</label>
          <select name="Tujuan_Produksi" class="w-full h-10 rounded-lg border-border-structural text-xs font-bold">
            ${lines.map(function (l) { return `<option value="${esc(l.Nama_Line)}" ${l.Nama_Line === row.Tujuan_Produksi ? 'selected' : ''}>${esc(l.Nama_Line)}</option>`; }).join('')}
          </select>
        </div>
        <div class="grid grid-cols-2 gap-2.5">
          <div><label class="block text-xs font-bold mb-1">Nama Peminta</label><input name="Nama_Peminta" required value="${esc(row.Nama_Peminta)}" class="w-full h-10 rounded-lg border-border-structural text-xs" /></div>
          <div><label class="block text-xs font-bold mb-1">Nama Penyiap</label><input name="Nama_Penyiap" required value="${esc(row.Nama_Penyiap)}" class="w-full h-10 rounded-lg border-border-structural text-xs" /></div>
        </div>
        <div><label class="block text-xs font-bold mb-1">Qty Keluar (Saldo stok otomatis terkoreksi)</label><input name="Qty_Keluar" type="number" min="0.01" step="any" required value="${row.Qty_Keluar}" class="w-full h-10 rounded-lg border-border-structural font-mono-data font-bold text-xs" /></div>
        <div><label class="block text-xs font-bold mb-1">Catatan</label><input name="Catatan" value="${esc(row.Catatan || '')}" class="w-full h-10 rounded-lg border-border-structural text-xs" /></div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" onclick="WMSApp.closeModal()" class="h-10 px-4 rounded-lg border border-border-structural text-xs font-bold">Batal</button>
          <button type="submit" class="h-10 px-5 rounded-lg bg-secondary-container text-white font-bold text-xs">Simpan Perubahan</button>
        </div>
      </form>`, 'max-w-md');
  }

  async function submitEditOutbound(e, noSlip, idStok) {
    e.preventDefault();
    const d = { No_Slip_Keluar: noSlip, ID_Stok: idStok };
    new FormData(e.target).forEach(function (v, k) { d[k] = k === 'Qty_Keluar' ? Number(v) : String(v).trim(); });
    const res = await global.WMSApi.call('outbound.update', d);
    if (!res.success) { global.WMSApp.toast(res.message, 'error'); return; }
    global.WMSApp.closeModal();
    global.WMSApp.toast(res.message, 'success');
    await global.WMSApp.refreshData(true);
    renderOutbound();
  }

  function setOutboundTab(t) { _outboundTab = t; renderOutbound(); }
  function addLotToOutbound(code) {
    const q = String(code || '').trim().toUpperCase();
    const lot = (global.WMSApp.state.stok || []).find(function (s) {
      return Number(s.Qty_Saldo) > 0 && (String(s.ID_Stok).toUpperCase() === q || String(s.Kode_Barang).toUpperCase() === q);
    });
    if (!lot) { global.WMSApp.toast('Lot/Kode "' + code + '" tidak ditemukan atau saldo 0.', 'error'); return; }
    if (_outboundCart.some(function (c) { return sameKey(c.ID_Stok, lot.ID_Stok); })) { global.WMSApp.toast('Lot sudah ada di keranjang.', 'info'); return; }
    _outboundCart.push({ lot: lot, ID_Stok: lot.ID_Stok, Qty_Keluar: 1 });
    renderOutbound();
    global.WMSApp.toast('Ditambahkan: ' + lot.Kode_Barang + ' (' + lot.Kode_Lokator + ')', 'success');
  }
  function addSelectedOutbound() { const v = document.getElementById('outPickLot').value; if (v) addLotToOutbound(v); }
  function scanAddOutbound() { global.WMSScanner.openScanModal('Scan Barcode/QR Lot untuk Pengeluaran', addLotToOutbound); }
  function updOutboundQty(idx, val) { _outboundCart[idx].Qty_Keluar = Number(val || 0); }
  function delOutboundItem(idx) { _outboundCart.splice(idx, 1); renderOutbound(); }
  function clearOutbound() { _outboundCart = []; renderOutbound(); }

  async function submitOutbound(e) {
    e.preventDefault();
    const form = e.target;
    if (!_outboundCart.length) { global.WMSApp.toast('Tambahkan minimal 1 material ke keranjang keluar.', 'warning'); return; }
    for (let i = 0; i < _outboundCart.length; i++) {
      if (_outboundCart[i].Qty_Keluar <= 0 || _outboundCart[i].Qty_Keluar > Number(_outboundCart[i].lot.Qty_Saldo)) {
        global.WMSApp.toast('Qty keluar tidak valid atau melebihi saldo!', 'error'); return;
      }
    }
    const payload = {
      Tujuan_Produksi: document.getElementById('outTujuan').value,
      Nama_Peminta: document.getElementById('outPeminta').value.trim(),
      Nama_Penyiap: document.getElementById('outPenyiap').value.trim(),
      Catatan: document.getElementById('outCatatan').value.trim(),
      items: _outboundCart.map(function (c) { return { ID_Stok: c.ID_Stok, Qty_Keluar: c.Qty_Keluar }; })
    };
    setSubmitBusy(form, true, 'Menyimpan Pengeluaran...');
    try {
      const res = await global.WMSApi.call('outbound.create', payload);
      if (!res.success) { global.WMSApp.toast(res.message, 'error'); return; }
      _outboundCart = [];
      global.WMSApp.toast(res.message, 'success');
      await global.WMSApp.refreshData(true);

      const slip = res.data;
      global.WMSApp.openModal(`
        <div class="p-6 text-center space-y-4">
          <div class="w-14 h-14 rounded-full bg-orange-100 text-secondary-container mx-auto flex items-center justify-center"><span class="material-symbols-outlined text-[32px]">local_shipping</span></div>
          <div>
            <h3 class="font-bold text-base">Pengeluaran Berhasil (${esc(slip.No_Slip_Keluar)})</h3>
            <p class="text-xs text-on-surface-variant mt-1">Tujuan: <strong>${esc(slip.Tujuan_Produksi)}</strong> • Peminta: <strong>${esc(slip.Nama_Peminta)}</strong></p>
          </div>
          <div class="flex flex-col sm:flex-row gap-2 justify-center">
            <button onclick="WMSApp.closeModal();WMSApp.openReport('outbound','${esc(slip.No_Slip_Keluar)}')" class="h-11 px-4 rounded-lg bg-primary-container text-white font-bold text-xs">Cetak Slip A4 PDF</button>
            <button onclick='WMSApp.closeModal();StrukUI.cetakSlipKeluar(${JSON.stringify(slip).replace(/'/g, "&#39;")})' class="h-11 px-4 rounded-lg bg-secondary-container text-white font-bold text-xs">Cetak Slip Thermal 58/80mm</button>
            <button onclick="WMSApp.closeModal();WMSViewsOps.renderOutbound()" class="h-11 px-4 rounded-lg border border-border-structural text-xs font-bold">Tutup</button>
          </div>
        </div>`, 'max-w-lg');
    } catch (err) {
      global.WMSApp.toast('Gagal menyimpan pengeluaran: ' + err.message, 'error');
    } finally {
      setSubmitBusy(form, false);
    }
  }

  // ==========================================================================
  // 4. RETUR BARANG DARI PRODUKSI (+ OWNER EDIT)
  // ==========================================================================
  function renderRetur() {
    const st = global.WMSApp.state;
    const owner = isOwnerUser();
    const lines = st.masters.produksi || [];
    const loks = st.masters.lokator || [];
    const mats = st.masters.material || [];

    const html = `
      <div class="wms-view-enter space-y-4">
        <div class="flex gap-2 bg-slate-200 p-1 rounded-xl w-fit">
          <button onclick="WMSViewsOps.setReturTab('form')" class="h-10 px-4 rounded-lg text-xs font-bold ${_returTab === 'form' ? 'bg-primary-container text-white' : 'text-on-surface-variant'}">Input Retur Produksi</button>
          <button onclick="WMSViewsOps.setReturTab('history')" class="h-10 px-4 rounded-lg text-xs font-bold ${_returTab === 'history' ? 'bg-primary-container text-white' : 'text-on-surface-variant'}">Riwayat Retur (${(st.transaksi.retur || []).length})</button>
        </div>

        ${_returTab === 'form' ? `
        <form onsubmit="WMSViewsOps.submitRetur(event)" class="wms-card p-5 border-t-4 border-t-semantic-steel-blue space-y-4 max-w-4xl">
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label class="block text-xs font-bold mb-1">Asal Unit Produksi *</label>
              <select id="retAsal" required class="w-full h-11 rounded-lg border-border-structural text-xs font-bold">
                ${lines.map(function (l) { return `<option value="${esc(l.Nama_Line)}">${esc(l.Nama_Line)}</option>`; }).join('')}
              </select>
            </div>
            <div><label class="block text-xs font-bold mb-1">Nama Pengembali (Produksi) *</label><input id="retPengembali" required type="text" placeholder="Nama operator produksi..." class="w-full h-11 rounded-lg border-border-structural text-xs" /></div>
            <div><label class="block text-xs font-bold mb-1">Nama Penerima (Gudang) *</label><input id="retPenerima" required type="text" value="${esc((st.user && st.user.nama) || '')}" class="w-full h-11 rounded-lg border-border-structural text-xs" /></div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-2 border-t border-border-table">
            <div>
              <label class="block text-xs font-bold mb-1">Kode Barang *</label>
              <input id="retKode" list="retMatList" required onchange="WMSViewsOps.fillRetMat(this.value)" placeholder="Ketik / pilih kode barang..." class="w-full h-11 rounded-lg border-border-structural font-mono-data text-xs" />
              <datalist id="retMatList">${mats.map(function (m) { return `<option value="${esc(m.Kode_Barang)}">${esc(m.Brand)} — ${esc(m.Deskripsi)}</option>`; }).join('')}</datalist>
            </div>
            <div>
              <label class="block text-xs font-bold mb-1">PO Internal *</label>
              <input id="retPo" list="retPoList" required placeholder="PO-INT-..." class="w-full h-11 rounded-lg border-border-structural font-mono-data text-xs" />
              <datalist id="retPoList">${(st.masters.po || []).map(function (p) { return `<option value="${esc(p.No_PO_Internal)}"></option>`; }).join('')}</datalist>
            </div>
            <div><label class="block text-xs font-bold mb-1">Brand</label><input id="retBrand" type="text" class="w-full h-11 rounded-lg border-border-structural text-xs" /></div>
            <div><label class="block text-xs font-bold mb-1">Deskripsi</label><input id="retDesk" type="text" class="w-full h-11 rounded-lg border-border-structural text-xs" /></div>
            <div class="grid grid-cols-2 gap-2">
              <div><label class="block text-xs font-bold mb-1">Ukuran</label><input id="retUkuran" type="text" value="-" class="w-full h-11 rounded-lg border-border-structural text-xs" /></div>
              <div><label class="block text-xs font-bold mb-1">Warna</label><input id="retWarna" type="text" value="-" class="w-full h-11 rounded-lg border-border-structural text-xs" /></div>
            </div>
            <div>
              <label class="block text-xs font-bold mb-1">Lokator Tujuan Simpan *</label>
              <select id="retLok" required class="w-full h-11 rounded-lg border-border-structural font-mono-data text-xs font-bold">
                ${loks.map(function (l) { return `<option value="${esc(l.Kode_Lokator)}">${esc(l.Kode_Lokator)} (${esc(l.Tipe_Lokator)})</option>`; }).join('')}
              </select>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div><label class="block text-xs font-bold mb-1">Qty Retur *</label><input id="retQty" required type="number" min="0.01" step="any" class="w-full h-11 rounded-lg border-border-structural font-mono-data font-bold text-xs" /></div>
              <div><label class="block text-xs font-bold mb-1">Satuan</label><input id="retSatuan" value="PCS" class="w-full h-11 rounded-lg border-border-structural text-xs" /></div>
            </div>
            <div>
              <label class="block text-xs font-bold mb-1">Kondisi Barang</label>
              <select id="retKondisi" class="w-full h-11 rounded-lg border-border-structural text-xs font-semibold">
                <option value="Baik">Baik (Layak Pakai)</option><option value="Perlu Cek">Perlu Pengecekan QC</option><option value="Rijek">Rijek / Cacat</option>
              </select>
            </div>
            <div><label class="block text-xs font-bold mb-1">Alasan Retur</label><input id="retAlasan" type="text" placeholder="Sisa produksi / salah ambil..." class="w-full h-11 rounded-lg border-border-structural text-xs" /></div>
          </div>

          <div class="flex justify-end pt-2">
            <button type="submit" class="h-11 px-6 rounded-lg bg-semantic-steel-blue hover:bg-sky-700 text-white font-bold text-xs flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[18px]">assignment_return</span>Simpan Retur &amp; Tambah Stok
            </button>
          </div>
        </form>
        ` : `
        <div class="wms-card overflow-x-auto">
          <table class="wms-table w-full text-left text-xs">
            <thead>
              <tr>
                <th class="px-4 py-3">No. Retur</th><th class="px-4 py-3">Tanggal</th><th class="px-4 py-3">Asal Produksi</th>
                <th class="px-4 py-3">Pengembali / Penerima</th><th class="px-4 py-3">Material &amp; Lokator</th><th class="px-4 py-3 text-right">Qty</th><th class="px-4 py-3 text-right">Aksi / Report</th>
              </tr>
            </thead>
            <tbody>
              ${(st.transaksi.retur || []).map(function (r) {
                return `<tr>
                  <td class="px-4 py-2.5 font-mono-data font-bold">${esc(r.No_Retur)}</td>
                  <td class="px-4 py-2.5 font-mono-data">${esc(String(r.Tanggal_Retur || '').slice(0, 10))}</td>
                  <td class="px-4 py-2.5"><span class="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 font-bold text-[10px]">${esc(r.Asal_Produksi)}</span></td>
                  <td class="px-4 py-2.5">${esc(r.Nama_Pengembali)} / ${esc(r.Nama_Penerima)}</td>
                  <td class="px-4 py-2.5 font-mono-data">${esc(r.Kode_Barang)} → <strong>${esc(r.Kode_Lokator_Tujuan)}</strong></td>
                  <td class="px-4 py-2.5 font-mono-data text-right font-bold text-emerald-700">+${num(r.Qty_Retur)} ${esc(r.Satuan)}</td>
                  <td class="px-4 py-2.5 text-right whitespace-nowrap space-x-1">
                    ${owner ? `<button onclick='WMSViewsOps.openEditReturModal(${JSON.stringify(r).replace(/'/g, "&#39;")})' class="h-8 px-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 font-bold text-[11px] inline-flex items-center gap-1"><span class="material-symbols-outlined text-[14px]">edit</span>Edit</button>` : ''}
                    <button onclick="WMSApp.openReport('retur','${esc(r.No_Retur)}')" class="h-8 px-2.5 rounded-lg border border-primary-container text-primary-container font-bold text-[11px]">PDF</button>
                  </td>
                </tr>`;
              }).join('') || '<tr><td colspan="7" class="px-4 py-8 text-center text-slate-400">Belum ada transaksi retur produksi.</td></tr>'}
            </tbody>
          </table>
        </div>`}
      </div>
    `;
    document.getElementById('mainContent').innerHTML = html;
  }

  function openEditReturModal(row) {
    const lines = global.WMSApp.state.masters.produksi || [];
    global.WMSApp.openModal(`
      <div class="px-5 py-4 bg-primary-container text-white flex items-center justify-between">
        <h3 class="font-bold text-sm">Edit Retur Produksi (Owner) — ${esc(row.No_Retur)}</h3>
        <button onclick="WMSApp.closeModal()" class="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center"><span class="material-symbols-outlined">close</span></button>
      </div>
      <form onsubmit="WMSViewsOps.submitEditRetur(event,'${esc(row.No_Retur)}')" class="p-5 space-y-3">
        <div>
          <label class="block text-xs font-bold mb-1">Asal Produksi</label>
          <select name="Asal_Produksi" class="w-full h-10 rounded-lg border-border-structural text-xs font-bold">
            ${lines.map(function (l) { return `<option value="${esc(l.Nama_Line)}" ${l.Nama_Line === row.Asal_Produksi ? 'selected' : ''}>${esc(l.Nama_Line)}</option>`; }).join('')}
          </select>
        </div>
        <div class="grid grid-cols-2 gap-2.5">
          <div><label class="block text-xs font-bold mb-1">Pengembali</label><input name="Nama_Pengembali" required value="${esc(row.Nama_Pengembali)}" class="w-full h-10 rounded-lg border-border-structural text-xs" /></div>
          <div><label class="block text-xs font-bold mb-1">Penerima</label><input name="Nama_Penerima" required value="${esc(row.Nama_Penerima)}" class="w-full h-10 rounded-lg border-border-structural text-xs" /></div>
        </div>
        <div class="grid grid-cols-2 gap-2.5">
          <div><label class="block text-xs font-bold mb-1">Qty Retur</label><input name="Qty_Retur" type="number" min="0.01" step="any" required value="${row.Qty_Retur}" class="w-full h-10 rounded-lg border-border-structural font-mono-data font-bold text-xs" /></div>
          <div>
            <label class="block text-xs font-bold mb-1">Kondisi</label>
            <select name="Kondisi_Barang" class="w-full h-10 rounded-lg border-border-structural text-xs">
              <option value="Baik" ${row.Kondisi_Barang === 'Baik' ? 'selected' : ''}>Baik</option>
              <option value="Perlu Cek" ${row.Kondisi_Barang === 'Perlu Cek' ? 'selected' : ''}>Perlu Cek</option>
              <option value="Rijek" ${row.Kondisi_Barang === 'Rijek' ? 'selected' : ''}>Rijek</option>
            </select>
          </div>
        </div>
        <div><label class="block text-xs font-bold mb-1">Alasan Retur</label><input name="Alasan_Retur" value="${esc(row.Alasan_Retur || '')}" class="w-full h-10 rounded-lg border-border-structural text-xs" /></div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" onclick="WMSApp.closeModal()" class="h-10 px-4 rounded-lg border border-border-structural text-xs font-bold">Batal</button>
          <button type="submit" class="h-10 px-5 rounded-lg bg-secondary-container text-white font-bold text-xs">Simpan Perubahan</button>
        </div>
      </form>`, 'max-w-md');
  }

  async function submitEditRetur(e, noRetur) {
    e.preventDefault();
    const d = { No_Retur: noRetur };
    new FormData(e.target).forEach(function (v, k) { d[k] = k === 'Qty_Retur' ? Number(v) : String(v).trim(); });
    const res = await global.WMSApi.call('retur.update', d);
    if (!res.success) { global.WMSApp.toast(res.message, 'error'); return; }
    global.WMSApp.closeModal();
    global.WMSApp.toast(res.message, 'success');
    await global.WMSApp.refreshData(true);
    renderRetur();
  }

  function setReturTab(t) { _returTab = t; renderRetur(); }
  function fillRetMat(kode) {
    const m = (global.WMSApp.state.masters.material || []).find(function (x) { return sameKey(x.Kode_Barang, kode); });
    if (!m) return;
    document.getElementById('retBrand').value = m.Brand || '';
    document.getElementById('retDesk').value = m.Deskripsi || '';
    document.getElementById('retUkuran').value = m.Ukuran || '-';
    document.getElementById('retWarna').value = m.Warna || '-';
    document.getElementById('retSatuan').value = m.Satuan || 'PCS';
  }
  async function submitRetur(e) {
    e.preventDefault();
    const form = e.target;
    setSubmitBusy(form, true, 'Menyimpan Retur...');
    try {
      const res = await global.WMSApi.call('retur.create', {
        Asal_Produksi: document.getElementById('retAsal').value,
        Nama_Pengembali: document.getElementById('retPengembali').value.trim(),
        Nama_Penerima: document.getElementById('retPenerima').value.trim(),
        Kode_Barang: document.getElementById('retKode').value.trim(),
        No_PO_Internal: document.getElementById('retPo').value.trim(),
        Brand: document.getElementById('retBrand').value.trim(),
        Deskripsi: document.getElementById('retDesk').value.trim(),
        Ukuran: document.getElementById('retUkuran').value.trim(),
        Warna: document.getElementById('retWarna').value.trim(),
        Kode_Lokator_Tujuan: document.getElementById('retLok').value,
        Qty_Retur: Number(document.getElementById('retQty').value || 0),
        Satuan: document.getElementById('retSatuan').value.trim(),
        Kondisi_Barang: document.getElementById('retKondisi').value,
        Alasan_Retur: document.getElementById('retAlasan').value.trim()
      });
      if (!res.success) { global.WMSApp.toast(res.message, 'error'); return; }
      global.WMSApp.toast(res.message, 'success');
      await global.WMSApp.refreshData(true);
      _returTab = 'history';
      renderRetur();
    } catch (err) {
      global.WMSApp.toast('Gagal menyimpan retur: ' + err.message, 'error');
    } finally {
      setSubmitBusy(form, false);
    }
  }

  // ==========================================================================
  // 5. PINDAH LOKATOR & PENANGANAN BARANG RIJEK (+ OWNER EDIT)
  // ==========================================================================
  let _mutasiPresetLot = '';
  function quickMutasiLot(idStok) { _mutasiPresetLot = idStok; global.WMSApp.go('mutasi'); }

  function renderMutasi() {
    const st = global.WMSApp.state;
    const owner = isOwnerUser();
    const activeLots = (st.stok || []).filter(function (s) { return Number(s.Qty_Saldo) > 0; });
    const tipeMap = { Pindah_Lokator: 'Reguler', Ke_Scrap: 'Scrap', Ke_Reject: 'Reject', Ke_Allowance: 'Allowance' };
    const targetTipe = tipeMap[_mutasiJenis];
    const filteredLoks = (st.masters.lokator || []).filter(function (l) { return l.Tipe_Lokator === targetTipe; });
    const lokOptions = filteredLoks.length ? filteredLoks : (st.masters.lokator || []);

    const cards = [
      { id: 'Pindah_Lokator', title: 'Pindah Rak Reguler', sub: 'Reorganisasi antar rak', icon: 'swap_horiz', cls: 'border-primary-container bg-slate-50 text-primary-container' },
      { id: 'Ke_Scrap', title: 'Ke Lokator SCRAP', sub: 'Material limbah / rusak total', icon: 'delete_forever', cls: 'border-red-900 bg-red-50 text-red-900' },
      { id: 'Ke_Reject', title: 'Ke Lokator REJECT', sub: 'Material cacat / klaim QC', icon: 'report_problem', cls: 'border-semantic-crimson bg-red-50 text-semantic-crimson' },
      { id: 'Ke_Allowance', title: 'Ke Lokator ALLOWANCE', sub: 'Stok cadangan allowance', icon: 'shield', cls: 'border-semantic-amber bg-amber-50 text-amber-800' }
    ];
    const isDanger = _mutasiJenis === 'Ke_Scrap' || _mutasiJenis === 'Ke_Reject';

    const html = `
      <div class="wms-view-enter space-y-5">
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
          ${cards.map(function (c) {
            const act = _mutasiJenis === c.id;
            return `
              <button onclick="WMSViewsOps.setMutasiJenis('${c.id}')" class="p-3.5 rounded-xl border-2 text-left transition-all ${act ? c.cls + ' shadow-md' : 'bg-white border-border-structural hover:bg-slate-50'}">
                <div class="flex items-center gap-2 font-bold text-xs"><span class="material-symbols-outlined text-[20px]">${c.icon}</span><span>${c.title}</span></div>
                <div class="text-[11px] opacity-80 mt-1">${c.sub}</div>
              </button>`;
          }).join('')}
        </div>

        <form onsubmit="WMSViewsOps.submitMutasi(event)" class="wms-card p-5 space-y-4">
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div class="space-y-3">
              <label class="block text-xs font-bold uppercase text-on-surface-variant">1. Lot &amp; Lokator Asal *</label>
              <div class="flex gap-2">
                <select id="mutLotAsal" required class="flex-1 h-11 rounded-lg border-border-structural font-mono-data text-xs">
                  <option value="">-- Pilih Lot Stok Asal --</option>
                  ${activeLots.map(function (l) {
                    return `<option value="${esc(l.ID_Stok)}" ${sameKey(_mutasiPresetLot, l.ID_Stok) ? 'selected' : ''}>[${esc(l.Kode_Lokator)}] ${esc(l.Kode_Barang)} | ${esc(l.No_PO_Internal)} | Saldo: ${num(l.Qty_Saldo)} ${esc(l.Satuan)}</option>`;
                  }).join('')}
                </select>
                <button type="button" onclick="WMSViewsOps.scanMutasiAsal()" class="h-11 px-3 rounded-lg bg-primary-container text-white"><span class="material-symbols-outlined">qr_code_scanner</span></button>
              </div>
              <div><label class="block text-xs font-bold mb-1">Qty Dipindahkan *</label><input id="mutQty" required type="number" min="0.01" step="any" placeholder="Masukkan jumlah..." class="w-full h-11 rounded-lg border-border-structural font-mono-data font-bold text-sm" /></div>
            </div>

            <div class="space-y-3">
              <label class="block text-xs font-bold uppercase text-on-surface-variant">2. Lokator Tujuan (${targetTipe}) *</label>
              <select id="mutLokTujuan" required class="w-full h-11 rounded-lg border-border-structural font-mono-data text-xs font-bold">
                ${lokOptions.map(function (l) { return `<option value="${esc(l.Kode_Lokator)}">${esc(l.Kode_Lokator)} — ${esc(l.Nama_Zona)} (${esc(l.Tipe_Lokator)})</option>`; }).join('')}
              </select>
              <div><label class="block text-xs font-bold mb-1">Alasan Pemindahan / Keterangan Rijek *</label><input id="mutAlasan" required type="text" placeholder="Contoh: Sobek saat bongkar / warna belang / pindah rak..." class="w-full h-11 rounded-lg border-border-structural text-xs" /></div>
            </div>
          </div>

          <div class="flex justify-end pt-2 border-t border-border-table">
            <button type="submit" class="h-11 px-6 rounded-lg ${isDanger ? 'bg-semantic-crimson hover:bg-red-700' : 'bg-secondary-container hover:bg-safety-orange-hover'} text-white font-bold text-xs flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[18px]">swap_horiz</span>Eksekusi ${_mutasiJenis.replace('_', ' ')}
            </button>
          </div>
        </form>

        <div class="wms-card overflow-x-auto">
          <div class="px-4 py-3 border-b border-border-table flex items-center justify-between">
            <span class="text-xs font-bold uppercase text-on-surface">Riwayat Mutasi Lokator &amp; Rijek</span>
            <button onclick="WMSApp.openReport('mutasi','')" class="text-xs font-bold text-secondary-container hover:underline">Cetak Laporan PDF →</button>
          </div>
          <table class="wms-table w-full text-left text-xs">
            <thead><tr><th class="px-4 py-2.5">No. Mutasi</th><th class="px-4 py-2.5">Jenis</th><th class="px-4 py-2.5">Material</th><th class="px-4 py-2.5">Asal → Tujuan</th><th class="px-4 py-2.5 text-right">Qty</th><th class="px-4 py-2.5">Alasan</th>${owner ? '<th class="px-4 py-2.5 text-right">Aksi</th>' : ''}</tr></thead>
            <tbody>
              ${(st.transaksi.mutasi || []).map(function (m) {
                const badge = m.Jenis_Mutasi === 'Ke_Reject' || m.Jenis_Mutasi === 'Ke_Scrap' ? 'bg-red-100 text-red-800' : (m.Jenis_Mutasi === 'Ke_Allowance' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-800');
                return `<tr>
                  <td class="px-4 py-2.5 font-mono-data font-bold">${esc(m.No_Mutasi)}</td>
                  <td class="px-4 py-2.5"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${badge}">${esc(m.Jenis_Mutasi)}</span></td>
                  <td class="px-4 py-2.5 font-mono-data">${esc(m.Kode_Barang)} (${esc(m.No_PO_Internal)})</td>
                  <td class="px-4 py-2.5 font-mono-data font-bold">${esc(m.Lokator_Asal)} → ${esc(m.Lokator_Tujuan)}</td>
                  <td class="px-4 py-2.5 font-mono-data text-right font-bold">${num(m.Qty_Mutasi)}</td>
                  <td class="px-4 py-2.5">${esc(m.Alasan)}</td>
                  ${owner ? `<td class="px-4 py-2.5 text-right"><button onclick='WMSViewsOps.openEditMutasiModal(${JSON.stringify(m).replace(/'/g, "&#39;")})' class="h-8 px-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 font-bold text-[11px] inline-flex items-center gap-1"><span class="material-symbols-outlined text-[14px]">edit</span>Edit</button></td>` : ''}
                </tr>`;
              }).join('') || '<tr><td colspan="7" class="px-4 py-6 text-center text-slate-400">Belum ada riwayat mutasi lokator.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
    document.getElementById('mainContent').innerHTML = html;
  }

  function openEditMutasiModal(row) {
    global.WMSApp.openModal(`
      <div class="px-5 py-4 bg-primary-container text-white flex items-center justify-between">
        <h3 class="font-bold text-sm">Edit Mutasi Lokator (Owner) — ${esc(row.No_Mutasi)}</h3>
        <button onclick="WMSApp.closeModal()" class="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center"><span class="material-symbols-outlined">close</span></button>
      </div>
      <form onsubmit="WMSViewsOps.submitEditMutasi(event,'${esc(row.No_Mutasi)}')" class="p-5 space-y-3">
        <div class="p-2.5 rounded-lg bg-slate-50 border text-xs font-mono-data">${esc(row.Kode_Barang)} • ${esc(row.Lokator_Asal)} → ${esc(row.Lokator_Tujuan)}</div>
        <div>
          <label class="block text-xs font-bold mb-1">Jenis Mutasi</label>
          <select name="Jenis_Mutasi" class="w-full h-10 rounded-lg border-border-structural text-xs font-bold">
            <option value="Pindah_Lokator" ${row.Jenis_Mutasi === 'Pindah_Lokator' ? 'selected' : ''}>Pindah Rak Reguler</option>
            <option value="Ke_Scrap" ${row.Jenis_Mutasi === 'Ke_Scrap' ? 'selected' : ''}>Ke Lokator Scrap</option>
            <option value="Ke_Reject" ${row.Jenis_Mutasi === 'Ke_Reject' ? 'selected' : ''}>Ke Lokator Reject</option>
            <option value="Ke_Allowance" ${row.Jenis_Mutasi === 'Ke_Allowance' ? 'selected' : ''}>Ke Lokator Allowance</option>
          </select>
        </div>
        <div><label class="block text-xs font-bold mb-1">Qty Mutasi (Saldo asal &amp; tujuan otomatis terkoreksi)</label><input name="Qty_Mutasi" type="number" min="0.01" step="any" required value="${row.Qty_Mutasi}" class="w-full h-10 rounded-lg border-border-structural font-mono-data font-bold text-xs" /></div>
        <div><label class="block text-xs font-bold mb-1">Alasan / Keterangan</label><input name="Alasan" required value="${esc(row.Alasan || '')}" class="w-full h-10 rounded-lg border-border-structural text-xs" /></div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" onclick="WMSApp.closeModal()" class="h-10 px-4 rounded-lg border border-border-structural text-xs font-bold">Batal</button>
          <button type="submit" class="h-10 px-5 rounded-lg bg-secondary-container text-white font-bold text-xs">Simpan Perubahan</button>
        </div>
      </form>`, 'max-w-md');
  }

  async function submitEditMutasi(e, noMut) {
    e.preventDefault();
    const d = { No_Mutasi: noMut };
    new FormData(e.target).forEach(function (v, k) { d[k] = k === 'Qty_Mutasi' ? Number(v) : String(v).trim(); });
    const res = await global.WMSApi.call('mutasi.update', d);
    if (!res.success) { global.WMSApp.toast(res.message, 'error'); return; }
    global.WMSApp.closeModal();
    global.WMSApp.toast(res.message, 'success');
    await global.WMSApp.refreshData(true);
    renderMutasi();
  }

  function setMutasiJenis(j) { _mutasiJenis = j; renderMutasi(); }
  function scanMutasiAsal() {
    global.WMSScanner.openScanModal('Scan Lot Asal untuk Mutasi', function (code) {
      const sel = document.getElementById('mutLotAsal');
      const q = String(code).trim().toUpperCase();
      for (let i = 0; i < sel.options.length; i++) {
        if (sel.options[i].value.toUpperCase() === q) { sel.selectedIndex = i; global.WMSApp.toast('Lot asal dipilih.', 'success'); return; }
      }
      global.WMSApp.toast('Lot tidak ditemukan di stok aktif.', 'warning');
    });
  }
  async function submitMutasi(e) {
    e.preventDefault();
    const form = e.target;
    setSubmitBusy(form, true, 'Memproses Mutasi...');
    try {
      const res = await global.WMSApi.call('mutasi.create', {
        Jenis_Mutasi: _mutasiJenis,
        ID_Stok_Asal: document.getElementById('mutLotAsal').value,
        Lokator_Tujuan: document.getElementById('mutLokTujuan').value,
        Qty_Mutasi: Number(document.getElementById('mutQty').value || 0),
        Alasan: document.getElementById('mutAlasan').value.trim()
      });
      if (!res.success) { global.WMSApp.toast(res.message, 'error'); return; }
      _mutasiPresetLot = '';
      global.WMSApp.toast(res.message, 'success');
      await global.WMSApp.refreshData(true);
      renderMutasi();
    } catch (err) {
      global.WMSApp.toast('Gagal memproses mutasi: ' + err.message, 'error');
    } finally {
      setSubmitBusy(form, false);
    }
  }

  global.WMSViewsOps = {
    renderDashboard: renderDashboard,
    renderPackinglist: renderPackinglist,
    setPlFilter: setPlFilter,
    openAddPackinglistModal: openAddPackinglistModal,
    downloadPlTemplate: downloadPlTemplate,
    handlePlUpload: handlePlUpload,
    pickPlMat: pickPlMat,
    updPlRow: updPlRow,
    addPlRow: addPlRow,
    delPlRow: delPlRow,
    submitPackinglist: submitPackinglist,
    openUnloading: openUnloading,
    addUnldSplit: addUnldSplit,
    delUnldSplit: delUnldSplit,
    recalcUnldItem: recalcUnldItem,
    fillAllAktual: fillAllAktual,
    scanLocatorForRow: scanLocatorForRow,
    printValidatedLotByIdx: printValidatedLotByIdx,
    submitUnloading: submitUnloading,
    renderOutbound: renderOutbound,
    setOutboundTab: setOutboundTab,
    quickOutboundLot: quickOutboundLot,
    addSelectedOutbound: addSelectedOutbound,
    scanAddOutbound: scanAddOutbound,
    updOutboundQty: updOutboundQty,
    delOutboundItem: delOutboundItem,
    clearOutbound: clearOutbound,
    submitOutbound: submitOutbound,
    openEditOutboundModal: openEditOutboundModal,
    submitEditOutbound: submitEditOutbound,
    renderRetur: renderRetur,
    setReturTab: setReturTab,
    fillRetMat: fillRetMat,
    submitRetur: submitRetur,
    openEditReturModal: openEditReturModal,
    submitEditRetur: submitEditRetur,
    renderMutasi: renderMutasi,
    setMutasiJenis: setMutasiJenis,
    quickMutasiLot: quickMutasiLot,
    scanMutasiAsal: scanMutasiAsal,
    submitMutasi: submitMutasi,
    openEditMutasiModal: openEditMutasiModal,
    submitEditMutasi: submitEditMutasi
  };
})(window);
