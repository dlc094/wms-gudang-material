/**
 * ============================================================================
 * VIEWS-OPS.JS — Modul Tampilan Operasional Gudang (0ms Instant Switch)
 * ============================================================================
 * 1. Dashboard (KPI + 3 Grafik Chart.js + Antrean Bongkar)
 * 2. Packinglist Kedatangan (Lokal/Import + Harga) & Validasi Bongkar Put-Away
 * 3. Barang Keluar ke 11 Line Produksi (Outbound + Peminta & Penyiap)
 * 4. Retur Barang dari Produksi
 * 5. Pindah Lokator & Penanganan Barang Rijek (Scrap / Reject / Allowance)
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

  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function num(n) { return Number(n || 0).toLocaleString('id-ID'); }
  function rp(n) { return 'Rp ' + Number(n || 0).toLocaleString('id-ID'); }

  function destroyCharts() {
    _charts.forEach(function (c) { try { c.destroy(); } catch (e) {} });
    _charts = [];
  }

  // ==========================================================================
  // 1. DASHBOARD OPERASIONAL (DESKTOP & MOBILE-FIRST)
  // ==========================================================================
  function renderDashboard() {
    destroyCharts();
    const st = global.WMSApp.state;
    const d = st.dashboard || { kpi: {}, charts: { trend: [], byTipeLokator: {}, byLineProduksi: [] } };
    const kpi = d.kpi || {};
    const canPrice = st.user && (st.user.role === 'Owner' || st.user.role === 'Manager');
    const pendingList = (st.packinglist.headers || []).filter(function (h) { return h.Status_Bongkar !== 'Selesai'; });

    const html = `
      <div class="wms-view-enter space-y-5">
        <!-- Mobile Quick Action 2x2 (Khusus HP untuk akses 1 ibu jari) -->
        <section class="grid grid-cols-2 gap-2.5 lg:hidden">
          <button onclick="WMSApp.go('packinglist')" class="wms-card p-3 flex items-center gap-2.5 text-left active:scale-95">
            <span class="w-10 h-10 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0"><span class="material-symbols-outlined">inventory</span></span>
            <div><div class="text-xs font-bold">Bongkar PL</div><div class="text-[10px] text-amber-700 font-semibold">${num(kpi.pendingPl)} Menunggu</div></div>
          </button>
          <button onclick="WMSApp.go('outbound')" class="wms-card p-3 flex items-center gap-2.5 text-left active:scale-95">
            <span class="w-10 h-10 rounded-lg bg-orange-100 text-secondary-container flex items-center justify-center shrink-0"><span class="material-symbols-outlined">local_shipping</span></span>
            <div><div class="text-xs font-bold">Keluar Prod</div><div class="text-[10px] text-slate-500">11 Line Aktif</div></div>
          </button>
          <button onclick="WMSApp.go('mutasi')" class="wms-card p-3 flex items-center gap-2.5 text-left active:scale-95">
            <span class="w-10 h-10 rounded-lg bg-red-100 text-semantic-crimson flex items-center justify-center shrink-0"><span class="material-symbols-outlined">swap_horiz</span></span>
            <div><div class="text-xs font-bold">Pindah / Rijek</div><div class="text-[10px] text-slate-500">Scrap/Rej/Allw</div></div>
          </button>
          <button onclick="WMSApp.go('sto')" class="wms-card p-3 flex items-center gap-2.5 text-left active:scale-95">
            <span class="w-10 h-10 rounded-lg bg-sky-100 text-semantic-steel-blue flex items-center justify-center shrink-0"><span class="material-symbols-outlined">fact_check</span></span>
            <div><div class="text-xs font-bold">Input STO</div><div class="text-[10px] text-slate-500">Stock Opname</div></div>
          </button>
        </section>

        <!-- 5 KPI Summary Cards -->
        <section class="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
          <div class="wms-card wms-card-interactive p-4 border-t-[3px] border-t-primary-container">
            <div class="flex items-center justify-between text-[11px] font-bold uppercase text-on-surface-variant">
              <span>Total Stok Aktif</span>
              <span class="material-symbols-outlined text-[18px] text-primary-container">inventory_2</span>
            </div>
            <div class="font-mono-data text-xl lg:text-2xl font-bold text-on-surface mt-2">${num(kpi.totalStokQty)}</div>
            <div class="text-[11px] text-semantic-emerald font-semibold mt-1">${num(kpi.totalLotAktif)} Lot Aktif</div>
          </div>

          <div class="wms-card wms-card-interactive p-4 border-t-[3px] border-t-semantic-amber cursor-pointer" onclick="WMSApp.go('packinglist')">
            <div class="flex items-center justify-between text-[11px] font-bold uppercase text-on-surface-variant">
              <span>Menunggu Bongkar</span>
              <span class="material-symbols-outlined text-[18px] text-semantic-amber">hourglass_top</span>
            </div>
            <div class="font-mono-data text-xl lg:text-2xl font-bold text-on-surface mt-2">${num(kpi.pendingPl)} PL</div>
            <div class="text-[11px] text-amber-700 font-semibold mt-1">${num(kpi.pendingLokal)} Lokal • ${num(kpi.pendingImport)} Import</div>
          </div>

          <div class="wms-card wms-card-interactive p-4 border-t-[3px] border-t-semantic-steel-blue">
            <div class="flex items-center justify-between text-[11px] font-bold uppercase text-on-surface-variant">
              <span>Keluar Bulan Ini</span>
              <span class="material-symbols-outlined text-[18px] text-semantic-steel-blue">local_shipping</span>
            </div>
            <div class="font-mono-data text-xl lg:text-2xl font-bold text-on-surface mt-2">${num(kpi.keluarBulanIni)}</div>
            <div class="text-[11px] text-sky-700 font-semibold mt-1">Ke 11 Unit Produksi</div>
          </div>

          <div class="wms-card wms-card-interactive p-4 border-t-[3px] border-t-semantic-crimson cursor-pointer" onclick="WMSApp.go('mutasi')">
            <div class="flex items-center justify-between text-[11px] font-bold uppercase text-on-surface-variant">
              <span>Stok Non-Reguler</span>
              <span class="material-symbols-outlined text-[18px] text-semantic-crimson">warning</span>
            </div>
            <div class="font-mono-data text-xl lg:text-2xl font-bold text-on-surface mt-2">${num(kpi.nonRegulerQty)}</div>
            <div class="text-[11px] text-red-700 font-semibold mt-1">Scrap / Reject / Allowance</div>
          </div>

          <div class="col-span-2 lg:col-span-1 wms-card wms-card-interactive p-4 border-t-[3px] border-t-semantic-emerald">
            <div class="flex items-center justify-between text-[11px] font-bold uppercase text-on-surface-variant">
              <span>Nilai Persediaan</span>
              <span class="material-symbols-outlined text-[18px] text-semantic-emerald">payments</span>
            </div>
            <div class="font-mono-data text-lg lg:text-xl font-bold text-emerald-700 mt-2 truncate">${canPrice ? rp(kpi.totalNilaiStok) : 'Terkunci (Mgr/Own)'}</div>
            <div class="text-[11px] text-on-surface-variant mt-1">Valuasi Harga Packinglist</div>
          </div>
        </section>

        <!-- Charts Grid -->
        <section class="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div class="lg:col-span-7 wms-card p-4">
            <div class="flex items-center justify-between mb-3">
              <h2 class="text-xs font-bold uppercase tracking-wider text-on-surface">Tren Barang Masuk vs Keluar (14 Hari)</h2>
              <span class="text-[11px] font-mono-data text-on-surface-variant">Realtime</span>
            </div>
            <div class="h-56"><canvas id="chartTrend"></canvas></div>
          </div>

          <div class="lg:col-span-5 wms-card p-4">
            <div class="flex items-center justify-between mb-3">
              <h2 class="text-xs font-bold uppercase tracking-wider text-on-surface">Komposisi Stok per Tipe Lokator</h2>
              <span class="text-[11px] text-on-surface-variant">Reguler vs Rijek</span>
            </div>
            <div class="h-56"><canvas id="chartLokator"></canvas></div>
          </div>

          <div class="lg:col-span-12 wms-card p-4">
            <div class="flex items-center justify-between mb-3">
              <h2 class="text-xs font-bold uppercase tracking-wider text-on-surface">Pengeluaran Material per 11 Unit Produksi</h2>
              <span class="text-[11px] text-on-surface-variant">Sewing • Perakitan • Mixing • Sewing Solo</span>
            </div>
            <div class="h-64"><canvas id="chartProduksi"></canvas></div>
          </div>
        </section>

        <!-- Antrean Packinglist Menunggu Bongkar -->
        <section class="wms-card overflow-hidden">
          <div class="px-4 py-3.5 border-b border-border-table flex items-center justify-between">
            <h2 class="text-xs font-bold uppercase tracking-wider text-on-surface">Packinglist Menunggu Validasi Bongkar (${pendingList.length})</h2>
            <button onclick="WMSApp.go('packinglist')" class="text-xs font-bold text-secondary-container hover:underline">Lihat Semua →</button>
          </div>
          <div class="overflow-x-auto">
            <table class="wms-table w-full text-left text-xs">
              <thead>
                <tr>
                  <th class="px-4 py-2.5">No. Packinglist</th>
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
                    <td class="px-4 py-3"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${h.Sumber === 'Import' ? 'bg-sky-100 text-sky-800' : 'bg-emerald-100 text-emerald-800'}">${esc(h.Sumber)}</span></td>
                    <td class="px-4 py-3">${esc(h.Supplier_Nama || h.Supplier_ID)}</td>
                    <td class="px-4 py-3 font-mono-data">${esc(h.No_PO_Internal)}</td>
                    <td class="px-4 py-3 font-mono-data text-right font-semibold">${rp(h.Total_Nilai)}</td>
                    <td class="px-4 py-3"><span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">${esc(h.Status_Bongkar)}</span></td>
                    <td class="px-4 py-3 text-right">
                      <button onclick="WMSViewsOps.openUnloading('${esc(h.No_Packinglist)}')" class="h-8 px-3 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-[11px]">Validasi Bongkar</button>
                    </td>
                  </tr>`;
                }).join('') : '<tr><td colspan="7" class="px-4 py-8 text-center text-slate-400">Semua Packinglist telah selesai dibongkar &amp; divalidasi.</td></tr>'}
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
            { label: 'Barang Masuk', data: trend.map(function (t) { return t.masuk; }), backgroundColor: '#059669', borderRadius: 4 },
            { label: 'Barang Keluar', data: trend.map(function (t) { return t.keluar; }), backgroundColor: '#fd651e', borderRadius: 4 }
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
          datasets: [{ label: 'Qty Material Keluar', data: byLine.map(function (x) { return x.qty; }), backgroundColor: '#0284c7', borderRadius: 4 }]
        },
        options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
      }));
    }
  }

  // ==========================================================================
  // 2. PACKINGLIST (PRE-ARRIVAL + HARGA) & VALIDASI BONGKAR PUT-AWAY
  // ==========================================================================
  function renderPackinglist() {
    const st = global.WMSApp.state;
    const list = (st.packinglist.headers || []).filter(function (h) {
      if (_plFilter.sumber && h.Sumber !== _plFilter.sumber) return false;
      if (_plFilter.status && h.Status_Bongkar !== _plFilter.status) return false;
      if (_plFilter.q) {
        const hay = (h.No_Packinglist + ' ' + h.No_PO_Internal + ' ' + h.Supplier_Nama).toLowerCase();
        if (hay.indexOf(_plFilter.q.toLowerCase()) === -1) return false;
      }
      return true;
    });

    const html = `
      <div class="wms-view-enter space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-base font-bold text-on-surface">Packinglist Kedatangan (Lokal &amp; Import)</h2>
            <p class="text-xs text-on-surface-variant">Input pre-arrival Packinglist lengkap dengan Harga Satuan, lalu validasi aktual saat bongkar &amp; penempatan lokator.</p>
          </div>
          <button onclick="WMSViewsOps.openAddPackinglistModal()" class="h-11 px-4 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs flex items-center gap-1.5">
            <span class="material-symbols-outlined text-[18px]">add_box</span>
            <span>Input Packinglist Baru</span>
          </button>
        </div>

        <!-- Filter Bar -->
        <div class="wms-card p-3.5 grid grid-cols-1 sm:grid-cols-4 gap-2.5">
          <input type="text" value="${esc(_plFilter.q)}" oninput="WMSViewsOps.setPlFilter('q',this.value)" placeholder="Cari No. Packinglist / PO / Supplier..." class="sm:col-span-2 h-10 rounded-lg border-border-structural text-xs" />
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
                  <span class="font-mono-data font-bold text-sm text-on-surface">${esc(h.No_Packinglist)}</span>
                  <div class="flex gap-1">
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${h.Sumber === 'Import' ? 'bg-sky-100 text-sky-800' : 'bg-emerald-100 text-emerald-800'}">${esc(h.Sumber)}</span>
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${h.Status_Bongkar === 'Selesai' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">${esc(h.Status_Bongkar)}</span>
                  </div>
                </div>
                <div class="text-xs text-on-surface-variant">
                  <div>PO: <strong class="font-mono-data text-on-surface">${esc(h.No_PO_Internal)}</strong> • ${esc(h.Supplier_Nama || h.Supplier_ID)}</div>
                  <div class="mt-0.5">Item: <strong>${num(h.Total_Item)}</strong> • Qty: <strong class="font-mono-data">${num(h.Total_Qty)}</strong> • Nilai: <strong class="font-mono-data text-emerald-700">${rp(h.Total_Nilai)}</strong></div>
                </div>
                <div class="grid grid-cols-2 gap-2 pt-1">
                  <button onclick="WMSViewsOps.openUnloading('${esc(h.No_Packinglist)}')" class="h-10 rounded-lg bg-secondary-container text-white font-bold text-xs">Validasi Bongkar</button>
                  <button onclick="WMSApp.openReport('packinglist','${esc(h.No_Packinglist)}')" class="h-10 rounded-lg border border-primary-container text-primary-container font-bold text-xs">Report PDF</button>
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
                <th class="px-4 py-3">Tanggal</th>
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
                  <td class="px-4 py-3 font-mono-data font-bold text-on-surface">${esc(h.No_Packinglist)}</td>
                  <td class="px-4 py-3 font-mono-data">${esc(String(h.Tgl_Packinglist || '').slice(0, 10))}</td>
                  <td class="px-4 py-3"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${h.Sumber === 'Import' ? 'bg-sky-100 text-sky-800' : 'bg-emerald-100 text-emerald-800'}">${esc(h.Sumber)}</span></td>
                  <td class="px-4 py-3">${esc(h.Supplier_Nama || h.Supplier_ID)}</td>
                  <td class="px-4 py-3 font-mono-data">${esc(h.No_PO_Internal)}</td>
                  <td class="px-4 py-3 font-mono-data text-right">${num(h.Total_Item)} / <strong>${num(h.Total_Qty)}</strong></td>
                  <td class="px-4 py-3 font-mono-data text-right font-bold text-emerald-700">${rp(h.Total_Nilai)}</td>
                  <td class="px-4 py-3"><span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold ${h.Status_Bongkar === 'Selesai' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">${esc(h.Status_Bongkar)}</span></td>
                  <td class="px-4 py-3 text-right whitespace-nowrap space-x-1">
                    <button onclick="WMSViewsOps.openUnloading('${esc(h.No_Packinglist)}')" class="h-8 px-3 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-[11px]">Validasi Bongkar</button>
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
  }

  function openAddPackinglistModal() {
    const st = global.WMSApp.state;
    _plFormItems = [{
      Kode_Barang: (st.masters.material[0] && st.masters.material[0].Kode_Barang) || '',
      Brand: (st.masters.material[0] && st.masters.material[0].Brand) || '',
      Deskripsi: (st.masters.material[0] && st.masters.material[0].Deskripsi) || '',
      Ukuran: (st.masters.material[0] && st.masters.material[0].Ukuran) || '',
      Warna: (st.masters.material[0] && st.masters.material[0].Warna) || '',
      Satuan: (st.masters.material[0] && st.masters.material[0].Satuan) || 'YARD',
      Qty_Packinglist: 100,
      Harga_Satuan: 25000
    }];

    const html = `
      <div class="px-5 py-4 bg-primary-container text-white flex items-center justify-between">
        <div>
          <h3 class="font-bold text-sm">Input Packinglist Baru (Lokal / Import + Harga)</h3>
          <p class="text-[11px] text-slate-300">Data masuk sebagai "Menunggu Bongkar" hingga divalidasi oleh gudang.</p>
        </div>
        <button onclick="WMSApp.closeModal()" class="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center"><span class="material-symbols-outlined">close</span></button>
      </div>
      <form id="plCreateForm" onsubmit="WMSViewsOps.submitPackinglist(event)" class="p-5 space-y-4 overflow-y-auto">
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label class="block text-xs font-bold mb-1">No. Packinglist *</label>
            <input id="plNo" required type="text" placeholder="PL-IMP-2026-..." class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs" />
          </div>
          <div>
            <label class="block text-xs font-bold mb-1">Sumber *</label>
            <select id="plSumber" class="w-full h-10 rounded-lg border-border-structural text-xs font-semibold">
              <option value="Lokal">Lokal</option>
              <option value="Import">Import</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-bold mb-1">Tanggal Packinglist</label>
            <input id="plTgl" type="date" value="${new Date().toISOString().slice(0, 10)}" class="w-full h-10 rounded-lg border-border-structural text-xs font-mono-data" />
          </div>
          <div>
            <label class="block text-xs font-bold mb-1">Supplier *</label>
            <select id="plSupplier" class="w-full h-10 rounded-lg border-border-structural text-xs">
              ${(st.masters.supplier || []).map(function (s) {
                return `<option value="${esc(s.Supplier_ID)}" data-nama="${esc(s.Nama_Supplier)}">${esc(s.Nama_Supplier)} (${esc(s.Kategori)})</option>`;
              }).join('')}
            </select>
          </div>
          <div>
            <label class="block text-xs font-bold mb-1">PO Internal *</label>
            <input id="plPo" list="poDatalist" required type="text" placeholder="PO-INT-..." class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs" />
            <datalist id="poDatalist">${(st.masters.po || []).map(function (p) { return `<option value="${esc(p.No_PO_Internal)}">${esc(p.Brand)}</option>`; }).join('')}</datalist>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="block text-xs font-bold mb-1">Mata Uang</label>
              <select id="plCurr" class="w-full h-10 rounded-lg border-border-structural text-xs font-mono-data">
                <option value="IDR">IDR</option><option value="USD">USD</option><option value="RMB">RMB</option>
              </select>
            </div>
            <div>
              <label class="block text-xs font-bold mb-1">Kurs IDR</label>
              <input id="plKurs" type="number" value="1" min="1" class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs" />
            </div>
          </div>
        </div>

        <div class="border-t border-border-table pt-3">
          <div class="flex items-center justify-between mb-2">
            <span class="text-xs font-bold uppercase text-on-surface">Daftar Material &amp; Harga Satuan</span>
            <button type="button" onclick="WMSViewsOps.addPlRow()" class="h-8 px-3 rounded-lg border border-primary-container text-primary-container text-xs font-bold">+ Tambah Baris</button>
          </div>
          <div id="plItemsWrap" class="space-y-2.5 max-h-64 overflow-y-auto pr-1"></div>
          <div id="plTotalBar" class="mt-3 p-3 rounded-lg bg-slate-900 text-white flex justify-between items-center font-mono-data text-xs font-bold"></div>
        </div>

        <div class="flex justify-end gap-2 pt-2 border-t border-border-table">
          <button type="button" onclick="WMSApp.closeModal()" class="h-10 px-4 rounded-lg border border-border-structural text-xs font-bold">Batal</button>
          <button type="submit" class="h-10 px-5 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs">Simpan Packinglist</button>
        </div>
      </form>
    `;
    global.WMSApp.openModal(html, 'max-w-5xl');
    renderPlFormRows();
  }

  function renderPlFormRows() {
    const mats = global.WMSApp.state.masters.material || [];
    const wrap = document.getElementById('plItemsWrap');
    if (!wrap) return;
    let totQty = 0, totVal = 0;

    wrap.innerHTML = _plFormItems.map(function (it, idx) {
      const sub = Number(it.Qty_Packinglist || 0) * Number(it.Harga_Satuan || 0);
      totQty += Number(it.Qty_Packinglist || 0);
      totVal += sub;
      return `
        <div class="p-3 rounded-lg bg-slate-50 border border-border-table grid grid-cols-2 sm:grid-cols-12 gap-2 items-end text-xs">
          <div class="sm:col-span-2">
            <label class="text-[10px] font-bold text-slate-500">Kode Barang</label>
            <input list="matDatalist" value="${esc(it.Kode_Barang)}" onchange="WMSViewsOps.pickPlMat(${idx},this.value)" class="w-full h-9 rounded border-border-structural font-mono-data text-xs" required />
          </div>
          <div class="sm:col-span-2">
            <label class="text-[10px] font-bold text-slate-500">Brand</label>
            <input value="${esc(it.Brand)}" oninput="WMSViewsOps.updPlRow(${idx},'Brand',this.value)" class="w-full h-9 rounded border-border-structural text-xs" required />
          </div>
          <div class="col-span-2 sm:col-span-2">
            <label class="text-[10px] font-bold text-slate-500">Deskripsi</label>
            <input value="${esc(it.Deskripsi)}" oninput="WMSViewsOps.updPlRow(${idx},'Deskripsi',this.value)" class="w-full h-9 rounded border-border-structural text-xs" required />
          </div>
          <div class="sm:col-span-1">
            <label class="text-[10px] font-bold text-slate-500">Ukuran</label>
            <input value="${esc(it.Ukuran)}" oninput="WMSViewsOps.updPlRow(${idx},'Ukuran',this.value)" class="w-full h-9 rounded border-border-structural text-xs" />
          </div>
          <div class="sm:col-span-1">
            <label class="text-[10px] font-bold text-slate-500">Warna</label>
            <input value="${esc(it.Warna)}" oninput="WMSViewsOps.updPlRow(${idx},'Warna',this.value)" class="w-full h-9 rounded border-border-structural text-xs" />
          </div>
          <div class="sm:col-span-1">
            <label class="text-[10px] font-bold text-slate-500">Qty PL</label>
            <input type="number" min="1" value="${it.Qty_Packinglist}" oninput="WMSViewsOps.updPlRow(${idx},'Qty_Packinglist',this.value)" class="w-full h-9 rounded border-border-structural font-mono-data text-xs font-bold" required />
          </div>
          <div class="sm:col-span-2">
            <label class="text-[10px] font-bold text-emerald-700">Harga Satuan *</label>
            <input type="number" min="0" value="${it.Harga_Satuan}" oninput="WMSViewsOps.updPlRow(${idx},'Harga_Satuan',this.value)" class="w-full h-9 rounded border-emerald-400 font-mono-data text-xs font-bold" required />
          </div>
          <div class="sm:col-span-1 flex items-center justify-between gap-1">
            <span class="font-mono-data text-[10px] font-bold text-slate-600 truncate" title="${rp(sub)}">${rp(sub)}</span>
            <button type="button" onclick="WMSViewsOps.delPlRow(${idx})" class="text-red-600 hover:bg-red-50 p-1 rounded"><span class="material-symbols-outlined text-[18px]">delete</span></button>
          </div>
        </div>`;
    }).join('') + `<datalist id="matDatalist">${mats.map(function (m) { return `<option value="${esc(m.Kode_Barang)}">${esc(m.Brand)} — ${esc(m.Deskripsi)}</option>`; }).join('')}</datalist>`;

    document.getElementById('plTotalBar').innerHTML = `<span>Total Item: ${_plFormItems.length} • Total Qty: ${num(totQty)}</span><span class="text-orange-300">Total Nilai: ${rp(totVal)}</span>`;
  }

  function pickPlMat(idx, kode) {
    const m = (global.WMSApp.state.masters.material || []).find(function (x) { return x.Kode_Barang === kode; });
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
    _plFormItems[idx][field] = (field === 'Qty_Packinglist' || field === 'Harga_Satuan') ? Number(val || 0) : val;
    const bar = document.getElementById('plTotalBar');
    if (bar) {
      let q = 0, v = 0;
      _plFormItems.forEach(function (i) { q += Number(i.Qty_Packinglist || 0); v += Number(i.Qty_Packinglist || 0) * Number(i.Harga_Satuan || 0); });
      bar.innerHTML = `<span>Total Item: ${_plFormItems.length} • Total Qty: ${num(q)}</span><span class="text-orange-300">Total Nilai: ${rp(v)}</span>`;
    }
  }
  function addPlRow() {
    _plFormItems.push({ Kode_Barang: '', Brand: '', Deskripsi: '', Ukuran: '-', Warna: '-', Satuan: 'PCS', Qty_Packinglist: 1, Harga_Satuan: 0 });
    renderPlFormRows();
  }
  function delPlRow(idx) {
    if (_plFormItems.length <= 1) return;
    _plFormItems.splice(idx, 1);
    renderPlFormRows();
  }

  async function submitPackinglist(e) {
    e.preventDefault();
    const supEl = document.getElementById('plSupplier');
    const supOpt = supEl.options[supEl.selectedIndex];
    const header = {
      No_Packinglist: document.getElementById('plNo').value.trim(),
      Sumber: document.getElementById('plSumber').value,
      Tgl_Packinglist: document.getElementById('plTgl').value,
      Supplier_ID: supEl.value,
      Supplier_Nama: supOpt ? supOpt.getAttribute('data-nama') : '',
      No_PO_Internal: document.getElementById('plPo').value.trim(),
      Mata_Uang: document.getElementById('plCurr').value,
      Kurs_IDR: Number(document.getElementById('plKurs').value || 1)
    };
    const res = await global.WMSApi.call('packinglist.save', { header: header, items: _plFormItems });
    if (!res.success) { global.WMSApp.toast(res.message, 'error'); return; }
    global.WMSApp.toast(res.message, 'success');
    global.WMSApp.closeModal();
    await global.WMSApp.refreshData(true);
    renderPackinglist();
  }

  // Validasi Bongkar & Put-Away Lokator
  function openUnloading(noPl) {
    const st = global.WMSApp.state;
    const hdr = (st.packinglist.headers || []).find(function (h) { return h.No_Packinglist === noPl; });
    const dets = (st.packinglist.details || []).filter(function (d) { return d.No_Packinglist === noPl; });
    const loks = (st.masters.lokator || []).filter(function (l) { return l.Status === 'Aktif'; });
    if (!hdr) return;

    const html = `
      <div class="wms-view-enter space-y-4">
        <button onclick="WMSApp.go('packinglist')" class="text-xs font-bold text-on-surface-variant hover:text-on-surface flex items-center gap-1">
          <span class="material-symbols-outlined text-[16px]">arrow_back</span>Kembali ke Daftar Packinglist
        </button>

        <div class="rounded-xl bg-primary-container text-white p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div class="flex items-center gap-2 flex-wrap">
              <span class="font-mono-data text-lg font-extrabold">${esc(hdr.No_Packinglist)}</span>
              <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-500 text-white">${esc(hdr.Sumber)}</span>
              <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500 text-white">${esc(hdr.Status_Bongkar)}</span>
            </div>
            <div class="text-xs text-slate-300 mt-1">Supplier: <strong>${esc(hdr.Supplier_Nama)}</strong> • PO Internal: <strong class="font-mono-data text-orange-300">${esc(hdr.No_PO_Internal)}</strong></div>
          </div>
          <div class="flex gap-2">
            <button onclick="WMSViewsOps.fillAllAktual()" class="h-10 px-3.5 rounded-lg bg-inverse-surface hover:bg-slate-700 text-white text-xs font-bold">Auto-Isi Aktual = Sisa PL</button>
            <button onclick="WMSApp.openReport('packinglist','${esc(hdr.No_Packinglist)}')" class="h-10 px-3.5 rounded-lg border border-slate-500 text-white text-xs font-bold flex items-center gap-1"><span class="material-symbols-outlined text-[16px]">picture_as_pdf</span>Report PDF</button>
          </div>
        </div>

        <form onsubmit="WMSViewsOps.submitUnloading(event,'${esc(hdr.No_Packinglist)}')" class="space-y-3">
          ${dets.map(function (d) {
            const sisa = Math.max(0, Number(d.Qty_Packinglist) - Number(d.Qty_Aktual_Bongkar || 0));
            return `
              <div class="wms-card p-4 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center" data-unld-row="${esc(d.PL_Detail_ID)}">
                <div class="lg:col-span-5">
                  <div class="flex items-center gap-2 flex-wrap">
                    <span class="font-mono-data font-bold text-sm text-on-surface">${esc(d.Kode_Barang)}</span>
                    <span class="px-2 py-0.5 rounded bg-slate-100 text-[10px] font-bold">${esc(d.Brand)}</span>
                    <span class="px-2 py-0.5 rounded bg-slate-100 font-mono-data text-[10px]">${esc(d.No_PO_Internal)}</span>
                  </div>
                  <div class="text-xs text-on-surface mt-1 font-medium">${esc(d.Deskripsi)} — <strong>${esc(d.Ukuran)} / ${esc(d.Warna)}</strong></div>
                  <div class="text-[11px] font-mono-data text-on-surface-variant mt-0.5">Qty PL: <strong>${num(d.Qty_Packinglist)} ${esc(d.Satuan)}</strong> • Sudah Bongkar: <strong>${num(d.Qty_Aktual_Bongkar)}</strong> • Harga: <strong class="text-emerald-700">${rp(d.Harga_Satuan)}</strong></div>
                </div>
                <div class="lg:col-span-2">
                  <label class="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">Qty Aktual Bongkar</label>
                  <input type="number" min="0" step="any" value="${sisa}" data-sisa="${sisa}" data-plqty="${d.Qty_Packinglist}" data-prev="${d.Qty_Aktual_Bongkar || 0}" class="unld-qty w-full h-11 rounded-lg border-2 border-primary-container font-mono-data font-bold text-sm" />
                </div>
                <div class="lg:col-span-3">
                  <label class="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">Lokator Penempatan *</label>
                  <div class="flex gap-1.5">
                    <select class="unld-lok flex-1 h-11 rounded-lg border-border-structural font-mono-data text-xs font-bold">
                      ${loks.map(function (l) { return `<option value="${esc(l.Kode_Lokator)}">${esc(l.Kode_Lokator)} (${esc(l.Tipe_Lokator)})</option>`; }).join('')}
                    </select>
                    <button type="button" onclick="WMSViewsOps.scanLocatorForRow(this)" class="h-11 w-11 rounded-lg bg-slate-100 hover:bg-orange-100 flex items-center justify-center shrink-0" title="Scan QR Lokator">
                      <span class="material-symbols-outlined text-[20px]">qr_code_scanner</span>
                    </button>
                  </div>
                </div>
                <div class="lg:col-span-2">
                  <label class="block text-[10px] font-bold uppercase text-on-surface-variant mb-1">Catatan Selisih</label>
                  <input type="text" placeholder="Opsional..." class="unld-note w-full h-11 rounded-lg border-border-structural text-xs" />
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
        </form>
      </div>
    `;
    document.getElementById('mainContent').innerHTML = html;
  }

  function fillAllAktual() {
    document.querySelectorAll('.unld-qty').forEach(function (inp) { inp.value = inp.getAttribute('data-sisa'); });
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

  async function submitUnloading(e, noPl) {
    e.preventDefault();
    const lines = [];
    document.querySelectorAll('[data-unld-row]').forEach(function (row) {
      const qty = Number(row.querySelector('.unld-qty').value || 0);
      if (qty > 0) {
        lines.push({
          PL_Detail_ID: row.getAttribute('data-unld-row'),
          Qty_Aktual_Input: qty,
          Kode_Lokator_Tujuan: row.querySelector('.unld-lok').value,
          Catatan: row.querySelector('.unld-note').value
        });
      }
    });
    if (!lines.length) { global.WMSApp.toast('Isi minimal satu Qty Aktual > 0.', 'warning'); return; }
    const forceComplete = document.getElementById('unldForceDone').checked;
    const res = await global.WMSApi.call('packinglist.validate', { No_Packinglist: noPl, lines: lines, forceComplete: forceComplete });
    if (!res.success) { global.WMSApp.toast(res.message, 'error'); return; }

    global.WMSApp.toast(res.message, 'success');
    await global.WMSApp.refreshData(true);

    // Tawarkan cetak Barcode Lot & Report Penerimaan per Packinglist
    const lots = (res.data && res.data.lots) || [];
    const modalHtml = `
      <div class="p-6 text-center space-y-4">
        <div class="w-14 h-14 rounded-full bg-emerald-100 text-emerald-700 mx-auto flex items-center justify-center">
          <span class="material-symbols-outlined text-[34px]">verified</span>
        </div>
        <div>
          <h3 class="font-bold text-base text-on-surface">Stok Resmi Diakui (${esc(res.data.No_Terima)})</h3>
          <p class="text-xs text-on-surface-variant mt-1">${lots.length} lot material telah ditempatkan ke lokator. Anda dapat langsung mencetak Label Barcode Lot atau Report Penerimaan Packinglist.</p>
        </div>
        <div class="flex flex-col sm:flex-row gap-2 justify-center">
          ${lots[0] ? `<button onclick='WMSApp.closeModal();StrukUI.cetakLabelLot(${JSON.stringify(lots[0]).replace(/'/g, "&#39;")})' class="h-11 px-4 rounded-lg bg-secondary-container text-white font-bold text-xs flex items-center justify-center gap-1.5"><span class="material-symbols-outlined text-[18px]">barcode</span>Cetak Barcode Lot Pertama</button>` : ''}
          <button onclick="WMSApp.closeModal();WMSApp.openReport('packinglist','${esc(noPl)}')" class="h-11 px-4 rounded-lg bg-primary-container text-white font-bold text-xs flex items-center justify-center gap-1.5"><span class="material-symbols-outlined text-[18px]">picture_as_pdf</span>Report Penerimaan PDF</button>
          <button onclick="WMSApp.closeModal();WMSApp.go('packinglist')" class="h-11 px-4 rounded-lg border border-border-structural text-xs font-bold">Selesai</button>
        </div>
      </div>`;
    global.WMSApp.openModal(modalHtml, 'max-w-lg');
  }

  // ==========================================================================
  // 3. BARANG KELUAR KE 11 LINE PRODUKSI (OUTBOUND)
  // ==========================================================================
  function quickOutboundLot(idStok) {
    const lot = (global.WMSApp.state.stok || []).find(function (s) { return s.ID_Stok === idStok; });
    if (lot && !_outboundCart.some(function (c) { return c.ID_Stok === idStok; })) {
      _outboundCart.push({ lot: lot, ID_Stok: lot.ID_Stok, Qty_Keluar: Math.min(10, Number(lot.Qty_Saldo)) });
    }
    _outboundTab = 'form';
    global.WMSApp.go('outbound');
  }

  function renderOutbound() {
    const st = global.WMSApp.state;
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

          <!-- Scan & Tambah Material ke Keranjang Keluar -->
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
                    <th class="px-3 py-2">Lokator Asal</th>
                    <th class="px-3 py-2">PO Internal &amp; Kode</th>
                    <th class="px-3 py-2">Brand / Uk / Warna</th>
                    <th class="px-3 py-2 text-right">Saldo</th>
                    <th class="px-3 py-2 w-36">Qty Keluar *</th>
                    <th class="px-3 py-2"></th>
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
                        ${over ? '<div class="text-[10px] text-red-600 font-bold mt-0.5">Melebihi saldo!</div>' : ''}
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
                <th class="px-4 py-3">No. Slip Keluar</th>
                <th class="px-4 py-3">Tanggal</th>
                <th class="px-4 py-3">Tujuan Produksi</th>
                <th class="px-4 py-3">Peminta / Penyiap</th>
                <th class="px-4 py-3">Material &amp; Lokator</th>
                <th class="px-4 py-3 text-right">Qty Keluar</th>
                <th class="px-4 py-3 text-right">Report</th>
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
                  <td class="px-4 py-2.5 text-right whitespace-nowrap">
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

  function setOutboundTab(t) { _outboundTab = t; renderOutbound(); }
  function addLotToOutbound(code) {
    const q = String(code || '').trim().toUpperCase();
    const lot = (global.WMSApp.state.stok || []).find(function (s) {
      return Number(s.Qty_Saldo) > 0 && (String(s.ID_Stok).toUpperCase() === q || String(s.Kode_Barang).toUpperCase() === q);
    });
    if (!lot) { global.WMSApp.toast('Lot/Kode "' + code + '" tidak ditemukan atau saldo 0.', 'error'); return; }
    if (_outboundCart.some(function (c) { return c.ID_Stok === lot.ID_Stok; })) {
      global.WMSApp.toast('Lot sudah ada di keranjang.', 'info'); return;
    }
    _outboundCart.push({ lot: lot, ID_Stok: lot.ID_Stok, Qty_Keluar: 1 });
    renderOutbound();
    global.WMSApp.toast('Ditambahkan: ' + lot.Kode_Barang + ' (' + lot.Kode_Lokator + ')', 'success');
  }
  function addSelectedOutbound() {
    const v = document.getElementById('outPickLot').value;
    if (v) addLotToOutbound(v);
  }
  function scanAddOutbound() {
    global.WMSScanner.openScanModal('Scan Barcode/QR Lot untuk Pengeluaran', addLotToOutbound);
  }
  function updOutboundQty(idx, val) { _outboundCart[idx].Qty_Keluar = Number(val || 0); }
  function delOutboundItem(idx) { _outboundCart.splice(idx, 1); renderOutbound(); }
  function clearOutbound() { _outboundCart = []; renderOutbound(); }

  async function submitOutbound(e) {
    e.preventDefault();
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
  }

  // ==========================================================================
  // 4. RETUR BARANG DARI PRODUKSI
  // ==========================================================================
  function renderRetur() {
    const st = global.WMSApp.state;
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
            <div>
              <label class="block text-xs font-bold mb-1">Nama Pengembali (Produksi) *</label>
              <input id="retPengembali" required type="text" placeholder="Nama operator produksi..." class="w-full h-11 rounded-lg border-border-structural text-xs" />
            </div>
            <div>
              <label class="block text-xs font-bold mb-1">Nama Penerima (Gudang) *</label>
              <input id="retPenerima" required type="text" value="${esc((st.user && st.user.nama) || '')}" class="w-full h-11 rounded-lg border-border-structural text-xs" />
            </div>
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
            <div>
              <label class="block text-xs font-bold mb-1">Brand</label>
              <input id="retBrand" type="text" class="w-full h-11 rounded-lg border-border-structural text-xs" />
            </div>
            <div>
              <label class="block text-xs font-bold mb-1">Deskripsi</label>
              <input id="retDesk" type="text" class="w-full h-11 rounded-lg border-border-structural text-xs" />
            </div>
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
                <option value="Baik">Baik (Layak Pakai)</option>
                <option value="Perlu Cek">Perlu Pengecekan QC</option>
                <option value="Rijek">Rijek / Cacat</option>
              </select>
            </div>
            <div>
              <label class="block text-xs font-bold mb-1">Alasan Retur</label>
              <input id="retAlasan" type="text" placeholder="Sisa produksi / salah ambil..." class="w-full h-11 rounded-lg border-border-structural text-xs" />
            </div>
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
                <th class="px-4 py-3">Pengembali / Penerima</th><th class="px-4 py-3">Material &amp; Lokator</th><th class="px-4 py-3 text-right">Qty</th><th class="px-4 py-3 text-right">Report</th>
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
                  <td class="px-4 py-2.5 text-right"><button onclick="WMSApp.openReport('retur','${esc(r.No_Retur)}')" class="h-8 px-2.5 rounded-lg border border-primary-container text-primary-container font-bold text-[11px]">PDF</button></td>
                </tr>`;
              }).join('') || '<tr><td colspan="7" class="px-4 py-8 text-center text-slate-400">Belum ada transaksi retur produksi.</td></tr>'}
            </tbody>
          </table>
        </div>`}
      </div>
    `;
    document.getElementById('mainContent').innerHTML = html;
  }

  function setReturTab(t) { _returTab = t; renderRetur(); }
  function fillRetMat(kode) {
    const m = (global.WMSApp.state.masters.material || []).find(function (x) { return x.Kode_Barang === kode; });
    if (!m) return;
    document.getElementById('retBrand').value = m.Brand || '';
    document.getElementById('retDesk').value = m.Deskripsi || '';
    document.getElementById('retUkuran').value = m.Ukuran || '-';
    document.getElementById('retWarna').value = m.Warna || '-';
    document.getElementById('retSatuan').value = m.Satuan || 'PCS';
  }
  async function submitRetur(e) {
    e.preventDefault();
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
  }

  // ==========================================================================
  // 5. PINDAH LOKATOR & PENANGANAN BARANG RIJEK (SCRAP / REJECT / ALLOWANCE)
  // ==========================================================================
  let _mutasiPresetLot = '';
  function quickMutasiLot(idStok) {
    _mutasiPresetLot = idStok;
    global.WMSApp.go('mutasi');
  }

  function renderMutasi() {
    const st = global.WMSApp.state;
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
        <!-- 4 Kartu Pilihan Jenis Mutasi -->
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
          ${cards.map(function (c) {
            const act = _mutasiJenis === c.id;
            return `
              <button onclick="WMSViewsOps.setMutasiJenis('${c.id}')" class="p-3.5 rounded-xl border-2 text-left transition-all ${act ? c.cls + ' shadow-md' : 'bg-white border-border-structural hover:bg-slate-50'}">
                <div class="flex items-center gap-2 font-bold text-xs">
                  <span class="material-symbols-outlined text-[20px]">${c.icon}</span>
                  <span>${c.title}</span>
                </div>
                <div class="text-[11px] opacity-80 mt-1">${c.sub}</div>
              </button>`;
          }).join('')}
        </div>

        <!-- Form Mutasi -->
        <form onsubmit="WMSViewsOps.submitMutasi(event)" class="wms-card p-5 space-y-4">
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div class="space-y-3">
              <label class="block text-xs font-bold uppercase text-on-surface-variant">1. Lot &amp; Lokator Asal *</label>
              <div class="flex gap-2">
                <select id="mutLotAsal" required class="flex-1 h-11 rounded-lg border-border-structural font-mono-data text-xs">
                  <option value="">-- Pilih Lot Stok Asal --</option>
                  ${activeLots.map(function (l) {
                    return `<option value="${esc(l.ID_Stok)}" ${_mutasiPresetLot === l.ID_Stok ? 'selected' : ''}>[${esc(l.Kode_Lokator)}] ${esc(l.Kode_Barang)} | ${esc(l.No_PO_Internal)} | Saldo: ${num(l.Qty_Saldo)} ${esc(l.Satuan)}</option>`;
                  }).join('')}
                </select>
                <button type="button" onclick="WMSViewsOps.scanMutasiAsal()" class="h-11 px-3 rounded-lg bg-primary-container text-white"><span class="material-symbols-outlined">qr_code_scanner</span></button>
              </div>
              <div>
                <label class="block text-xs font-bold mb-1">Qty Dipindahkan *</label>
                <input id="mutQty" required type="number" min="0.01" step="any" placeholder="Masukkan jumlah..." class="w-full h-11 rounded-lg border-border-structural font-mono-data font-bold text-sm" />
              </div>
            </div>

            <div class="space-y-3">
              <label class="block text-xs font-bold uppercase text-on-surface-variant">2. Lokator Tujuan (${targetTipe}) *</label>
              <select id="mutLokTujuan" required class="w-full h-11 rounded-lg border-border-structural font-mono-data text-xs font-bold">
                ${lokOptions.map(function (l) { return `<option value="${esc(l.Kode_Lokator)}">${esc(l.Kode_Lokator)} — ${esc(l.Nama_Zona)} (${esc(l.Tipe_Lokator)})</option>`; }).join('')}
              </select>
              <div>
                <label class="block text-xs font-bold mb-1">Alasan Pemindahan / Keterangan Rijek *</label>
                <input id="mutAlasan" required type="text" placeholder="Contoh: Sobek saat bongkar / warna belang / pindah rak..." class="w-full h-11 rounded-lg border-border-structural text-xs" />
              </div>
            </div>
          </div>

          <div class="flex justify-end pt-2 border-t border-border-table">
            <button type="submit" class="h-11 px-6 rounded-lg ${isDanger ? 'bg-semantic-crimson hover:bg-red-700' : 'bg-secondary-container hover:bg-safety-orange-hover'} text-white font-bold text-xs flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[18px]">swap_horiz</span>Eksekusi ${_mutasiJenis.replace('_', ' ')}
            </button>
          </div>
        </form>

        <!-- Riwayat Mutasi -->
        <div class="wms-card overflow-x-auto">
          <div class="px-4 py-3 border-b border-border-table flex items-center justify-between">
            <span class="text-xs font-bold uppercase text-on-surface">Riwayat Mutasi Lokator &amp; Rijek</span>
            <button onclick="WMSApp.openReport('mutasi','')" class="text-xs font-bold text-secondary-container hover:underline">Cetak Laporan PDF →</button>
          </div>
          <table class="wms-table w-full text-left text-xs">
            <thead><tr><th class="px-4 py-2.5">No. Mutasi</th><th class="px-4 py-2.5">Jenis</th><th class="px-4 py-2.5">Material</th><th class="px-4 py-2.5">Asal → Tujuan</th><th class="px-4 py-2.5 text-right">Qty</th><th class="px-4 py-2.5">Alasan</th></tr></thead>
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
                </tr>`;
              }).join('') || '<tr><td colspan="6" class="px-4 py-6 text-center text-slate-400">Belum ada riwayat mutasi lokator.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
    document.getElementById('mainContent').innerHTML = html;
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
  }

  global.WMSViewsOps = {
    renderDashboard: renderDashboard,
    renderPackinglist: renderPackinglist,
    setPlFilter: setPlFilter,
    openAddPackinglistModal: openAddPackinglistModal,
    pickPlMat: pickPlMat,
    updPlRow: updPlRow,
    addPlRow: addPlRow,
    delPlRow: delPlRow,
    submitPackinglist: submitPackinglist,
    openUnloading: openUnloading,
    fillAllAktual: fillAllAktual,
    scanLocatorForRow: scanLocatorForRow,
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
    renderRetur: renderRetur,
    setReturTab: setReturTab,
    fillRetMat: fillRetMat,
    submitRetur: submitRetur,
    renderMutasi: renderMutasi,
    setMutasiJenis: setMutasiJenis,
    quickMutasiLot: quickMutasiLot,
    scanMutasiAsal: scanMutasiAsal,
    submitMutasi: submitMutasi
  };
})(window);
