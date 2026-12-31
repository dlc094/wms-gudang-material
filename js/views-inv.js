/**
 * ============================================================================
 * VIEWS-INV.JS — Modul Stok Real-Time, STO Approval, Master Data & Owner Admin
 * ============================================================================
 * Seluruh filter tabel bekerja 0ms di memori klien untuk pengalaman tanpa delay.
 */
(function (global) {
  'use strict';

  let _stokFilter = { q: '', tipe: '', lokator: '', po: '', brand: '' };
  let _stoActiveNo = '';
  let _masterTab = 'lokator';
  let _ownerTab = 'users';

  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function sameKey(a, b) {
    return String(a === undefined || a === null ? '' : a).trim() === String(b === undefined || b === null ? '' : b).trim();
  }
  function num(n) { return Number(n || 0).toLocaleString('id-ID'); }
  function rp(n) { return 'Rp ' + Number(n || 0).toLocaleString('id-ID'); }

  // ==========================================================================
  // 1. STOK GUDANG REAL-TIME (6 ATRIBUT PEMISAH + CETAK BARCODE LOT)
  // ==========================================================================
  function getFilteredStok() {
    return (global.WMSApp.state.stok || []).filter(function (s) {
      if (Number(s.Qty_Saldo || 0) <= 0) return false;
      if (_stokFilter.tipe && !sameKey(s.Tipe_Lokator, _stokFilter.tipe)) return false;
      if (_stokFilter.lokator && !sameKey(s.Kode_Lokator, _stokFilter.lokator)) return false;
      if (_stokFilter.po && String(s.No_PO_Internal || '').toLowerCase().indexOf(_stokFilter.po.trim().toLowerCase()) === -1) return false;
      if (_stokFilter.brand && !sameKey(s.Brand, _stokFilter.brand)) return false;
      if (_stokFilter.q) {
        const hay = [s.ID_Stok, s.Kode_Lokator, s.No_PO_Internal, s.No_Packinglist, s.Brand, s.Deskripsi, s.Nama_Mandarin, s.Kode_Barang, s.Ukuran, s.Warna].join(' ').toLowerCase();
        if (hay.indexOf(_stokFilter.q.toLowerCase()) === -1) return false;
      }
      return true;
    });
  }

  function renderStok() {
    const st = global.WMSApp.state;
    const canPrice = st.user && (st.user.role === 'Owner' || st.user.role === 'Manager');
    const allActive = (st.stok || []).filter(function (s) { return Number(s.Qty_Saldo) > 0; });
    const pos = Array.from(new Set(allActive.map(function (s) { return String(s.No_PO_Internal || ''); }))).filter(Boolean);
    const brands = Array.from(new Set(allActive.map(function (s) { return String(s.Brand || ''); }))).filter(Boolean);
    const rows = getFilteredStok();
    const totalQty = rows.reduce(function (a, b) { return a + Number(b.Qty_Saldo || 0); }, 0);

    const html = `
      <div class="wms-view-enter space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-base font-bold text-on-surface">Stok Gudang Material Real-Time</h2>
            <p class="text-xs text-on-surface-variant">Dipisah per Lokator + PO Internal + Brand + Deskripsi + Kode Barang + Ukuran + Warna (${rows.length} lot • Total Qty: <strong class="font-mono-data text-on-surface">${num(totalQty)}</strong>)</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button onclick="WMSViewsInv.exportStok('xlsx')" class="h-10 px-3.5 rounded-lg border border-emerald-600 text-emerald-700 hover:bg-emerald-50 font-bold text-xs flex items-center gap-1.5"><span class="material-symbols-outlined text-[17px]">table_view</span>Excel</button>
            <button onclick="WMSViewsInv.exportStok('csv')" class="h-10 px-3.5 rounded-lg border border-border-structural bg-white text-xs font-bold flex items-center gap-1.5"><span class="material-symbols-outlined text-[17px]">download</span>CSV</button>
            <button onclick="WMSApp.go('scan')" class="h-10 px-4 rounded-lg bg-secondary-container text-white font-bold text-xs flex items-center gap-1.5"><span class="material-symbols-outlined text-[17px]">qr_code_scanner</span>Scan Cek Stok</button>
          </div>
        </div>

        <!-- Multi-Criteria Filter Bar (0ms instant filter) -->
        <div class="wms-card p-3.5 grid grid-cols-2 lg:grid-cols-6 gap-2.5">
          <input id="stokSearchInput" type="text" value="${esc(_stokFilter.q)}" oninput="WMSViewsInv.setStokFilter('q',this.value)" placeholder="Cari Kode / Deskripsi / Warna / PL..." class="col-span-2 h-10 rounded-lg border-border-structural text-xs" />
          <select onchange="WMSViewsInv.setStokFilter('tipe',this.value)" class="h-10 rounded-lg border-border-structural text-xs">
            <option value="">Semua Tipe Lokator</option>
            <option value="Reguler" ${_stokFilter.tipe === 'Reguler' ? 'selected' : ''}>Reguler</option>
            <option value="Scrap" ${_stokFilter.tipe === 'Scrap' ? 'selected' : ''}>Scrap</option>
            <option value="Reject" ${_stokFilter.tipe === 'Reject' ? 'selected' : ''}>Reject</option>
            <option value="Allowance" ${_stokFilter.tipe === 'Allowance' ? 'selected' : ''}>Allowance</option>
          </select>
          <div class="relative">
            <input id="stokPoFilterInput" type="text" list="stokPoFilterList" value="${esc(_stokFilter.po)}" oninput="WMSViewsInv.setStokFilter('po',this.value)" placeholder="Ketik / Pilih PO..." class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs pr-7" />
            <datalist id="stokPoFilterList">${pos.map(function (p) { return `<option value="${esc(p)}"></option>`; }).join('')}</datalist>
            ${_stokFilter.po ? `<button type="button" onclick="WMSViewsInv.setStokFilter('po','')" class="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"><span class="material-symbols-outlined text-[15px]">close</span></button>` : ''}
          </div>
          <select onchange="WMSViewsInv.setStokFilter('brand',this.value)" class="h-10 rounded-lg border-border-structural text-xs">
            <option value="">Semua Brand</option>
            ${brands.map(function (b) { return `<option value="${esc(b)}" ${_stokFilter.brand === b ? 'selected' : ''}>${esc(b)}</option>`; }).join('')}
          </select>
          <button onclick="WMSViewsInv.resetStokFilter()" class="h-10 rounded-lg border border-border-structural hover:bg-slate-50 text-xs font-bold">Reset Filter</button>
        </div>

        <!-- Mobile Card View (< md) -->
        <div class="grid grid-cols-1 gap-3 md:hidden">
          ${rows.slice(0, 60).map(function (s) {
            const tipePill = s.Tipe_Lokator === 'Reject' || s.Tipe_Lokator === 'Scrap' ? 'bg-red-100 text-red-800' : (s.Tipe_Lokator === 'Allowance' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-800');
            return `
              <div class="wms-card p-4 space-y-2">
                <div class="flex items-center justify-between gap-2">
                  <span class="font-mono-data font-bold text-sm text-on-surface">${esc(s.Kode_Lokator)} <span class="px-2 py-0.5 rounded-full text-[10px] ${tipePill}">${esc(s.Tipe_Lokator)}</span></span>
                  <span class="font-mono-data font-extrabold text-sm text-emerald-700">${num(s.Qty_Saldo)} ${esc(s.Satuan)}</span>
                </div>
                <div class="text-xs">
                  <div class="font-mono-data font-bold">${esc(s.Kode_Barang)} • <span class="text-on-surface-variant">${esc(s.No_PO_Internal)}</span></div>
                  <div class="font-medium mt-0.5">${esc(s.Brand)} — ${esc(s.Deskripsi)} (${esc(s.Ukuran)} / ${esc(s.Warna)})</div>
                  <div class="text-[11px] font-mono-data text-slate-500 mt-0.5">PL: ${esc(s.No_Packinglist)} ${canPrice ? '• ' + rp(s.Harga_Satuan) : ''}</div>
                </div>
                <div class="grid grid-cols-3 gap-1.5 pt-1">
                  <button onclick='StrukUI.cetakLabelLot(${JSON.stringify(s).replace(/'/g, "&#39;")})' class="h-9 rounded-lg border border-border-structural text-[11px] font-bold flex items-center justify-center gap-1"><span class="material-symbols-outlined text-[15px]">barcode</span>Barcode</button>
                  <button onclick="WMSViewsOps.quickOutboundLot('${esc(s.ID_Stok)}')" class="h-9 rounded-lg bg-secondary-container text-white text-[11px] font-bold">Keluar</button>
                  <button onclick="WMSViewsOps.quickMutasiLot('${esc(s.ID_Stok)}')" class="h-9 rounded-lg bg-primary-container text-white text-[11px] font-bold">Pindah</button>
                </div>
              </div>`;
          }).join('') || '<div class="wms-card p-8 text-center text-xs text-slate-400">Tidak ada stok sesuai filter.</div>'}
        </div>

        <!-- Desktop Dense Table (>= md) -->
        <div class="hidden md:block wms-card overflow-x-auto">
          <table class="wms-table w-full text-left text-xs">
            <thead>
              <tr>
                <th class="px-3 py-3">Lokator</th>
                <th class="px-3 py-3">PO Internal</th>
                <th class="px-3 py-3">No. Packinglist</th>
                <th class="px-3 py-3">Brand</th>
                <th class="px-3 py-3">Kode Barang &amp; Deskripsi</th>
                <th class="px-3 py-3">Uk / Warna</th>
                <th class="px-3 py-3 text-right">Saldo</th>
                ${canPrice ? '<th class="px-3 py-3 text-right">Harga</th>' : ''}
                <th class="px-3 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              ${rows.slice(0, 150).map(function (s) {
                const tipePill = s.Tipe_Lokator === 'Reject' || s.Tipe_Lokator === 'Scrap' ? 'bg-red-100 text-red-800' : (s.Tipe_Lokator === 'Allowance' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-800');
                return `<tr>
                  <td class="px-3 py-2.5 whitespace-nowrap"><span class="font-mono-data font-bold">${esc(s.Kode_Lokator)}</span><div><span class="px-1.5 py-0.5 rounded-full text-[9px] font-bold ${tipePill}">${esc(s.Tipe_Lokator)}</span></div></td>
                  <td class="px-3 py-2.5 font-mono-data">${esc(s.No_PO_Internal)}</td>
                  <td class="px-3 py-2.5 font-mono-data text-[11px]">${esc(s.No_Packinglist)}</td>
                  <td class="px-3 py-2.5 font-bold">${esc(s.Brand)}</td>
                  <td class="px-3 py-2.5"><div class="font-mono-data font-bold">${esc(s.Kode_Barang)} ${s.Remark ? `<span class="ml-1 px-1.5 py-0.5 rounded text-[9px] font-bold ${s.Remark === 'Allowance' ? 'bg-amber-100 text-amber-800' : 'bg-sky-100 text-sky-800'}">${esc(s.Remark)}</span>` : ''}</div><div class="text-[11px] text-on-surface-variant">${esc(s.Deskripsi)}${s.Nama_Mandarin ? ' • ' + esc(s.Nama_Mandarin) : ''}</div></td>
                  <td class="px-3 py-2.5 whitespace-nowrap">${esc(s.Ukuran)} / <strong>${esc(s.Warna)}</strong>${s.Kemasan !== undefined && s.Kemasan !== '' ? '<div class="text-[10px] font-mono-data text-slate-500">Jml Kemasan: ' + num(s.Kemasan) + '</div>' : ''}</td>
                  <td class="px-3 py-2.5 font-mono-data text-right font-extrabold text-emerald-700">${num(s.Qty_Saldo)} ${esc(s.Satuan)}</td>
                  ${canPrice ? `<td class="px-3 py-2.5 font-mono-data text-right">${rp(s.Harga_Satuan)}</td>` : ''}
                  <td class="px-3 py-2.5 text-right whitespace-nowrap space-x-1">
                    <button onclick='StrukUI.cetakLabelLot(${JSON.stringify(s).replace(/'/g, "&#39;")})' title="Cetak Barcode Lot" class="h-8 px-2 rounded-lg border border-border-structural hover:bg-orange-50 text-[11px] font-bold"><span class="material-symbols-outlined text-[16px]">barcode</span></button>
                    <button onclick="WMSViewsOps.quickOutboundLot('${esc(s.ID_Stok)}')" title="Keluar ke Produksi" class="h-8 px-2 rounded-lg bg-secondary-container text-white text-[11px] font-bold">Keluar</button>
                    <button onclick="WMSViewsOps.quickMutasiLot('${esc(s.ID_Stok)}')" title="Pindah Lokator / Rijek" class="h-8 px-2 rounded-lg bg-primary-container text-white text-[11px] font-bold">Pindah</button>
                  </td>
                </tr>`;
              }).join('') || '<tr><td colspan="9" class="px-4 py-8 text-center text-slate-400">Tidak ada stok sesuai filter.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
    document.getElementById('mainContent').innerHTML = html;
  }

  function setStokFilter(k, v) {
    _stokFilter[k] = v;
    renderStok();
    if (k === 'q' || k === 'po') {
      const inp = document.getElementById(k === 'q' ? 'stokSearchInput' : 'stokPoFilterInput');
      if (inp) {
        inp.focus();
        try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {}
      }
    }
  }
  function resetStokFilter() { _stokFilter = { q: '', tipe: '', lokator: '', po: '', brand: '' }; renderStok(); }
  function exportStok(fmt) { global.DocEngineUI.exportRowsToFile(getFilteredStok(), 'Stok_Gudang_Material_' + new Date().toISOString().slice(0, 10), fmt); }

  // ==========================================================================
  // 2. STOCK OPNAME (STO) & MANAGER/OWNER SPLIT APPROVAL
  // ==========================================================================
  function renderSto() {
    const st = global.WMSApp.state;
    const headers = st.sto.headers || [];
    const canApprove = st.user && (st.user.role === 'Manager' || st.user.role === 'Owner');
    if (!_stoActiveNo && headers.length) _stoActiveNo = String(headers[0].No_STO);
    const curHdr = headers.find(function (h) { return sameKey(h.No_STO, _stoActiveNo); });
    const curDets = curHdr ? (st.sto.details || []).filter(function (d) { return sameKey(d.No_STO, curHdr.No_STO); }) : [];

    const html = `
      <div class="wms-view-enter space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-base font-bold text-on-surface">Stock Opname (STO) &amp; Persetujuan Penyesuaian</h2>
            <p class="text-xs text-on-surface-variant">Bandingkan stok fisik vs sistem per lokator. Hanya Manager &amp; Owner yang dapat menyetujui penyesuaian saldo.</p>
          </div>
          <button onclick="WMSViewsInv.openCreateStoModal()" class="h-11 px-4 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs flex items-center gap-1.5">
            <span class="material-symbols-outlined text-[18px]">add_task</span>Buat Sesi STO Baru
          </button>
        </div>

        <!-- Selector Sesi STO -->
        <div class="flex gap-2 overflow-x-auto no-scrollbar pb-1">
          ${headers.map(function (h) {
            const act = curHdr && h.No_STO === curHdr.No_STO;
            const stPill = h.Status_Approval === 'Disetujui' ? 'bg-emerald-100 text-emerald-800' : (h.Status_Approval === 'Ditolak' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800');
            return `
              <button onclick="WMSViewsInv.selectSto('${esc(h.No_STO)}')" class="shrink-0 px-3.5 py-2.5 rounded-xl border text-left transition-all ${act ? 'bg-primary-container text-white border-primary-container' : 'bg-white border-border-structural hover:bg-slate-50'}">
                <div class="font-mono-data text-xs font-bold">${esc(h.No_STO)}</div>
                <div class="flex items-center gap-1.5 mt-1">
                  <span class="px-2 py-0.5 rounded-full text-[9px] font-bold ${stPill}">${esc(h.Status_Approval)}</span>
                  <span class="text-[10px] opacity-80">${num(h.Total_Item_Diperiksa)} lot</span>
                </div>
              </button>`;
          }).join('') || '<div class="wms-card p-6 w-full text-center text-xs text-slate-400">Belum ada sesi STO. Klik "Buat Sesi STO Baru" untuk memulai.</div>'}
        </div>

        ${curHdr ? `
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <!-- Panel Kiri (60% / 8 cols): Tabel Hitung Fisik & Selisih -->
          <div class="lg:col-span-8 wms-card overflow-hidden">
            <div class="px-4 py-3 bg-primary-container text-white flex flex-wrap items-center justify-between gap-2">
              <div>
                <div class="font-mono-data font-bold text-sm">${esc(curHdr.No_STO)} — ${esc(curHdr.Cakupan_Zona_Lokator)}</div>
                <div class="text-[11px] text-slate-300">Petugas: ${esc(curHdr.Petugas_Hitung)} • Status: <strong>${esc(curHdr.Status_Approval)}</strong></div>
              </div>
              <button onclick="WMSApp.openReport('sto','${esc(curHdr.No_STO)}')" class="h-8 px-3 rounded-lg bg-inverse-surface text-white text-xs font-bold flex items-center gap-1"><span class="material-symbols-outlined text-[16px]">picture_as_pdf</span>Berita Acara PDF</button>
            </div>
            <div class="overflow-x-auto">
              <table class="wms-table w-full text-left text-xs">
                <thead>
                  <tr>
                    <th class="px-3 py-2.5">Lokator</th><th class="px-3 py-2.5">Material &amp; PO</th>
                    <th class="px-3 py-2.5 text-right">Qty Sistem</th><th class="px-3 py-2.5 w-28">Qty Fisik</th>
                    <th class="px-3 py-2.5 text-right">Selisih</th><th class="px-3 py-2.5">Keterangan</th>
                  </tr>
                </thead>
                <tbody>
                  ${curDets.map(function (d) {
                    const locked = curHdr.Status_Approval === 'Disetujui';
                    const sel = Number(d.Selisih || 0);
                    const selPill = sel === 0 ? 'bg-emerald-100 text-emerald-800' : (sel < 0 ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800');
                    return `<tr data-sto-id="${esc(d.STO_Detail_ID)}">
                      <td class="px-3 py-2.5 font-mono-data font-bold">${esc(d.Kode_Lokator)}</td>
                      <td class="px-3 py-2.5"><div class="font-mono-data font-bold">${esc(d.Kode_Barang)}</div><div class="text-[10px] text-slate-500">${esc(d.No_PO_Internal)} • ${esc(d.Ukuran)}/${esc(d.Warna)}</div></td>
                      <td class="px-3 py-2.5 font-mono-data text-right font-bold">${num(d.Qty_Sistem)}</td>
                      <td class="px-3 py-2.5">
                        <input type="number" step="any" ${locked ? 'disabled' : ''} value="${d.Qty_Fisik}" class="sto-fisik w-full h-9 rounded-lg border-border-structural font-mono-data font-bold text-xs" />
                      </td>
                      <td class="px-3 py-2.5 text-right"><span class="px-2 py-0.5 rounded-full font-mono-data text-[11px] font-bold ${selPill}">${sel > 0 ? '+' : ''}${num(sel)}</span></td>
                      <td class="px-3 py-2.5"><input type="text" ${locked ? 'disabled' : ''} value="${esc(d.Keterangan)}" class="sto-ket w-full h-9 rounded-lg border-border-structural text-xs" placeholder="Catatan..." /></td>
                    </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>
            ${curHdr.Status_Approval !== 'Disetujui' ? `
            <div class="p-3.5 bg-slate-50 border-t border-border-table flex flex-wrap justify-end gap-2">
              <button onclick="WMSViewsInv.saveStoCounts('${esc(curHdr.No_STO)}',false)" class="h-10 px-4 rounded-lg border border-primary-container text-primary-container font-bold text-xs">Simpan Draft Fisik</button>
              <button onclick="WMSViewsInv.saveStoCounts('${esc(curHdr.No_STO)}',true)" class="h-10 px-4 rounded-lg bg-secondary-container text-white font-bold text-xs">Ajukan Approval Manager/Owner</button>
            </div>` : ''}
          </div>

          <!-- Panel Kanan (40% / 4 cols): Keputusan Approval Manager / Owner -->
          <div class="lg:col-span-4 space-y-4">
            <div class="wms-card p-5 border-t-4 border-t-primary-container space-y-4">
              <h3 class="text-xs font-bold uppercase tracking-wider text-on-surface">Panel Keputusan STO</h3>
              <div class="grid grid-cols-2 gap-2.5 text-center">
                <div class="p-3 rounded-lg bg-slate-50 border border-border-table">
                  <div class="text-[10px] font-bold text-slate-500">LOT DIPERIKSA</div>
                  <div class="font-mono-data text-xl font-bold mt-1">${num(curHdr.Total_Item_Diperiksa)}</div>
                </div>
                <div class="p-3 rounded-lg bg-amber-50 border border-amber-200">
                  <div class="text-[10px] font-bold text-amber-800">ADA SELISIH</div>
                  <div class="font-mono-data text-xl font-bold text-amber-900 mt-1">${num(curHdr.Total_Item_Selisih)}</div>
                </div>
              </div>

              ${curHdr.Status_Approval === 'Disetujui' ? `
                <div class="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                  <div class="font-bold">✅ Disetujui oleh ${esc(curHdr.Approved_By)}</div>
                  <div class="text-[11px] mt-0.5">Saldo Stok_Gudang telah disesuaikan otomatis pada ${esc(String(curHdr.Approved_At || '').slice(0, 16).replace('T', ' '))}.</div>
                </div>
              ` : canApprove ? `
                <div>
                  <label class="block text-xs font-bold mb-1">Catatan Manager / Owner</label>
                  <textarea id="stoApproveNote" rows="3" placeholder="Catatan hasil pemeriksaan selisih..." class="w-full rounded-lg border-border-structural text-xs">${esc(curHdr.Catatan)}</textarea>
                </div>
                <div class="space-y-2">
                  <button onclick="WMSViewsInv.decideSto('${esc(curHdr.No_STO)}','APPROVE')" class="w-full h-11 rounded-lg bg-semantic-emerald hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5">
                    <span class="material-symbols-outlined text-[18px]">verified</span>APPROVE &amp; SESUAIKAN SALDO STOK
                  </button>
                  <button onclick="WMSViewsInv.decideSto('${esc(curHdr.No_STO)}','REJECT')" class="w-full h-10 rounded-lg border border-semantic-crimson text-semantic-crimson hover:bg-red-50 font-bold text-xs">
                    TOLAK / MINTA HITUNG ULANG
                  </button>
                </div>
              ` : `
                <div class="p-3.5 rounded-lg bg-slate-50 border border-border-table text-xs text-on-surface-variant">
                  Menunggu persetujuan <strong>Manager</strong> atau <strong>Owner</strong> untuk menyesuaikan saldo stok sistem.
                </div>
              `}
            </div>
          </div>
        </div>` : ''}
      </div>
    `;
    document.getElementById('mainContent').innerHTML = html;
  }

  function selectSto(no) { _stoActiveNo = no; renderSto(); }
  function openCreateStoModal() {
    global.WMSApp.openModal(`
      <div class="px-5 py-4 bg-primary-container text-white flex items-center justify-between">
        <h3 class="font-bold text-sm">Buat Sesi Stock Opname (STO) Baru</h3>
        <button onclick="WMSApp.closeModal()" class="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center"><span class="material-symbols-outlined">close</span></button>
      </div>
      <form onsubmit="WMSViewsInv.submitCreateSto(event)" class="p-5 space-y-4">
        <div>
          <label class="block text-xs font-bold mb-1">Nama / Cakupan Zona Opname *</label>
          <input id="stoNewCakupan" required value="Seluruh Gudang Material" class="w-full h-11 rounded-lg border-border-structural text-xs" />
        </div>
        <div>
          <label class="block text-xs font-bold mb-1">Filter Tipe Lokator</label>
          <select id="stoNewTipe" class="w-full h-11 rounded-lg border-border-structural text-xs">
            <option value="Semua">Semua Tipe (Reguler + Scrap + Reject + Allowance)</option>
            <option value="Reguler">Khusus Reguler</option>
            <option value="Reject">Khusus Reject</option>
            <option value="Scrap">Khusus Scrap</option>
            <option value="Allowance">Khusus Allowance</option>
          </select>
        </div>
        <div class="flex justify-end gap-2">
          <button type="button" onclick="WMSApp.closeModal()" class="h-10 px-4 rounded-lg border border-border-structural text-xs font-bold">Batal</button>
          <button type="submit" class="h-10 px-5 rounded-lg bg-secondary-container text-white font-bold text-xs">Buat Snapshot STO</button>
        </div>
      </form>`, 'max-w-md');
  }
  async function submitCreateSto(e) {
    e.preventDefault();
    const res = await global.WMSApi.call('sto.create', {
      Cakupan_Zona_Lokator: document.getElementById('stoNewCakupan').value.trim(),
      Tipe_Lokator: document.getElementById('stoNewTipe').value
    });
    if (!res.success) { global.WMSApp.toast(res.message, 'error'); return; }
    _stoActiveNo = res.data.header.No_STO;
    global.WMSApp.closeModal();
    global.WMSApp.toast(res.message, 'success');
    await global.WMSApp.refreshData(true);
    renderSto();
  }
  async function saveStoCounts(noSto, submitApproval) {
    const counts = [];
    document.querySelectorAll('[data-sto-id]').forEach(function (tr) {
      counts.push({
        STO_Detail_ID: tr.getAttribute('data-sto-id'),
        Qty_Fisik: Number(tr.querySelector('.sto-fisik').value || 0),
        Keterangan: tr.querySelector('.sto-ket').value.trim()
      });
    });
    const res = await global.WMSApi.call('sto.saveCount', { No_STO: noSto, counts: counts, submitApproval: submitApproval });
    if (!res.success) { global.WMSApp.toast(res.message, 'error'); return; }
    global.WMSApp.toast(res.message, 'success');
    await global.WMSApp.refreshData(true);
    renderSto();
  }
  async function decideSto(noSto, decision) {
    if (decision === 'APPROVE' && !confirm('Setujui STO ' + noSto + '? Saldo Stok_Gudang akan langsung disesuaikan mengikuti Qty Fisik.')) return;
    const note = (document.getElementById('stoApproveNote') && document.getElementById('stoApproveNote').value) || '';
    const res = await global.WMSApi.call('sto.decide', { No_STO: noSto, decision: decision, Catatan: note });
    if (!res.success) { global.WMSApp.toast(res.message, 'error'); return; }
    global.WMSApp.toast(res.message, 'success');
    await global.WMSApp.refreshData(true);
    renderSto();
  }

  // ==========================================================================
  // 3. MASTER DATA TABBED HUB (LOKATOR, SUPPLIER, PO, MATERIAL, 11 PRODUKSI)
  // ==========================================================================
  function renderMaster() {
    const st = global.WMSApp.state;
    const tabs = [
      { id: 'lokator', label: 'Lokator', count: (st.masters.lokator || []).length },
      { id: 'supplier', label: 'Supplier', count: (st.masters.supplier || []).length },
      { id: 'po', label: 'PO Internal', count: (st.masters.po || []).length },
      { id: 'material', label: 'Material', count: (st.masters.material || []).length },
      { id: 'produksi', label: 'Line Produksi', count: (st.masters.produksi || []).length }
    ];
    const rows = st.masters[_masterTab] || [];

    const html = `
      <div class="wms-view-enter space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex gap-1.5 overflow-x-auto no-scrollbar bg-slate-200 p-1 rounded-xl">
            ${tabs.map(function (t) {
              const act = _masterTab === t.id;
              return `<button onclick="WMSViewsInv.setMasterTab('${t.id}')" class="h-9 px-3.5 rounded-lg text-xs font-bold whitespace-nowrap ${act ? 'bg-primary-container text-white' : 'text-on-surface-variant'}">${t.label} (${t.count})</button>`;
            }).join('')}
          </div>
          <div class="flex gap-2">
            <button onclick="WMSApp.go('import')" class="h-10 px-3.5 rounded-lg border border-primary-container text-primary-container font-bold text-xs">Import Excel</button>
            <button onclick="WMSViewsInv.openMasterFormModal('${_masterTab}')" class="h-10 px-4 rounded-lg bg-secondary-container text-white font-bold text-xs">+ Tambah ${tabs.find(function (x) { return x.id === _masterTab; }).label}</button>
          </div>
        </div>

        <div class="wms-card overflow-x-auto">
          ${renderMasterTable(_masterTab, rows)}
        </div>
      </div>
    `;
    document.getElementById('mainContent').innerHTML = html;
  }

  function renderMasterTable(entity, rows) {
    const isOwner = global.WMSApp.state.user && global.WMSApp.state.user.role === 'Owner';
    function ownerActionBtns(idx) {
      if (!isOwner) return '';
      return `<button onclick="WMSViewsInv.openMasterEditByIdx('${entity}',${idx})" class="h-8 px-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 hover:bg-amber-100 text-[11px] font-bold inline-flex items-center gap-1"><span class="material-symbols-outlined text-[14px]">edit</span>Edit</button>` +
        `<button onclick="WMSViewsInv.deleteMasterByIdx('${entity}',${idx})" class="h-8 px-2.5 rounded-lg bg-red-50 border border-red-300 text-red-700 hover:bg-red-100 text-[11px] font-bold inline-flex items-center gap-1"><span class="material-symbols-outlined text-[14px]">delete</span>Hapus</button>`;
    }
    if (entity === 'lokator') {
      return `<table class="wms-table w-full text-left text-xs">
        <thead><tr><th class="px-4 py-3">Kode Lokator</th><th class="px-4 py-3">Zona</th><th class="px-4 py-3">Rak/Baris</th><th class="px-4 py-3">Tipe</th><th class="px-4 py-3">Status</th><th class="px-4 py-3 text-right">Aksi / Barcode</th></tr></thead>
        <tbody>${rows.map(function (r, idx) {
          const pill = (r.Tipe_Lokator === 'Reject' || r.Tipe_Lokator === 'Scrap' || r.Tipe_Lokator === 'WIP_Sewing_Reject') ? 'bg-red-100 text-red-800' : (r.Tipe_Lokator === 'Allowance' ? 'bg-amber-100 text-amber-800' : (r.Tipe_Lokator === 'WIP_Sewing' ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-100 text-slate-800'));
          return `<tr>
            <td class="px-4 py-2.5 font-mono-data font-bold">${esc(r.Kode_Lokator)}</td>
            <td class="px-4 py-2.5">${esc(r.Nama_Zona)}</td><td class="px-4 py-2.5">${esc(r.Rak_Baris)}</td>
            <td class="px-4 py-2.5"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${pill}">${esc(r.Tipe_Lokator)}</span></td>
            <td class="px-4 py-2.5"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${r.Status === 'Aktif' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}">${esc(r.Status)}</span></td>
            <td class="px-4 py-2.5 text-right whitespace-nowrap space-x-1">${ownerActionBtns(idx)}<button onclick="WMSViewsInv.printLokatorByIdx(${idx})" class="h-8 px-2.5 rounded-lg border border-border-structural hover:bg-orange-50 text-[11px] font-bold"><span class="material-symbols-outlined text-[15px]">barcode</span> Cetak Rak</button></td>
          </tr>`;
        }).join('') || '<tr><td colspan="6" class="px-4 py-8 text-center text-slate-400">Belum ada data lokator.</td></tr>'}</tbody></table>`;
    }
    if (entity === 'supplier') {
      return `<table class="wms-table w-full text-left text-xs">
        <thead><tr><th class="px-4 py-3">ID</th><th class="px-4 py-3">Nama Supplier</th><th class="px-4 py-3">Kategori</th><th class="px-4 py-3">Mata Uang</th><th class="px-4 py-3">PIC &amp; Kontak</th><th class="px-4 py-3">Alamat</th>${isOwner ? '<th class="px-4 py-3 text-right">Aksi</th>' : ''}</tr></thead>
        <tbody>${rows.map(function (r, idx) {
          return `<tr><td class="px-4 py-2.5 font-mono-data font-bold">${esc(r.Supplier_ID)}</td><td class="px-4 py-2.5 font-bold">${esc(r.Nama_Supplier)}</td><td class="px-4 py-2.5"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${r.Kategori === 'Import' ? 'bg-sky-100 text-sky-800' : 'bg-emerald-100 text-emerald-800'}">${esc(r.Kategori)}</span></td><td class="px-4 py-2.5 font-mono-data">${esc(r.Mata_Uang)}</td><td class="px-4 py-2.5">${esc(r.PIC)} • ${esc(r.Kontak)}</td><td class="px-4 py-2.5">${esc(r.Alamat)}</td>${isOwner ? '<td class="px-4 py-2.5 text-right whitespace-nowrap space-x-1">' + ownerActionBtns(idx) + '</td>' : ''}</tr>`;
        }).join('') || '<tr><td colspan="7" class="px-4 py-8 text-center text-slate-400">Belum ada data supplier.</td></tr>'}</tbody></table>`;
    }
    if (entity === 'po') {
      return `<table class="wms-table w-full text-left text-xs">
        <thead><tr><th class="px-4 py-3">No. PO Internal</th><th class="px-4 py-3">Tanggal</th><th class="px-4 py-3">Brand</th><th class="px-4 py-3">Style / Keterangan</th><th class="px-4 py-3">Status</th>${isOwner ? '<th class="px-4 py-3 text-right">Aksi</th>' : ''}</tr></thead>
        <tbody>${rows.map(function (r, idx) {
          return `<tr><td class="px-4 py-2.5 font-mono-data font-bold">${esc(r.No_PO_Internal)}</td><td class="px-4 py-2.5 font-mono-data">${esc(String(r.Tanggal_PO || '').slice(0, 10))}</td><td class="px-4 py-2.5 font-bold">${esc(r.Brand)}</td><td class="px-4 py-2.5">${esc(r.Customer_Style)} — ${esc(r.Keterangan)}</td><td class="px-4 py-2.5"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">${esc(r.Status)}</span></td>${isOwner ? '<td class="px-4 py-2.5 text-right whitespace-nowrap space-x-1">' + ownerActionBtns(idx) + '</td>' : ''}</tr>`;
        }).join('') || '<tr><td colspan="6" class="px-4 py-8 text-center text-slate-400">Belum ada data PO Internal.</td></tr>'}</tbody></table>`;
    }
    if (entity === 'material') {
      return `<table class="wms-table w-full text-left text-xs">
        <thead><tr><th class="px-4 py-3">Kode Barang</th><th class="px-4 py-3">Brand</th><th class="px-4 py-3">Deskripsi</th><th class="px-4 py-3">Ukuran</th><th class="px-4 py-3">Warna</th><th class="px-4 py-3">Satuan</th>${isOwner ? '<th class="px-4 py-3 text-right">Aksi</th>' : ''}</tr></thead>
        <tbody>${rows.map(function (r, idx) {
          return `<tr><td class="px-4 py-2.5 font-mono-data font-bold">${esc(r.Kode_Barang)}</td><td class="px-4 py-2.5 font-bold">${esc(r.Brand)}</td><td class="px-4 py-2.5">${esc(r.Deskripsi)}</td><td class="px-4 py-2.5">${esc(r.Ukuran)}</td><td class="px-4 py-2.5">${esc(r.Warna)}</td><td class="px-4 py-2.5 font-mono-data">${esc(r.Satuan)}</td>${isOwner ? '<td class="px-4 py-2.5 text-right whitespace-nowrap space-x-1">' + ownerActionBtns(idx) + '</td>' : ''}</tr>`;
        }).join('') || '<tr><td colspan="7" class="px-4 py-8 text-center text-slate-400">Belum ada data material.</td></tr>'}</tbody></table>`;
    }
    return `<table class="wms-table w-full text-left text-xs">
      <thead><tr><th class="px-4 py-3">Kode Line</th><th class="px-4 py-3">Nama Unit Produksi</th><th class="px-4 py-3">Kategori</th><th class="px-4 py-3">Status</th>${isOwner ? '<th class="px-4 py-3 text-right">Aksi</th>' : ''}</tr></thead>
      <tbody>${rows.map(function (r, idx) {
        return `<tr><td class="px-4 py-2.5 font-mono-data font-bold">${esc(r.Kode_Line)}</td><td class="px-4 py-2.5 font-bold">${esc(r.Nama_Line)}</td><td class="px-4 py-2.5"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-800">${esc(r.Kategori_Unit)}</span></td><td class="px-4 py-2.5"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${r.Status === 'Aktif' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}">${esc(r.Status)}</span></td>${isOwner ? '<td class="px-4 py-2.5 text-right whitespace-nowrap space-x-1">' + ownerActionBtns(idx) + '</td>' : ''}</tr>`;
      }).join('') || '<tr><td colspan="5" class="px-4 py-8 text-center text-slate-400">Belum ada data line produksi.</td></tr>'}</tbody></table>`;
  }

  function setMasterTab(t) { _masterTab = t; renderMaster(); }

  function openMasterEditByIdx(entity, idx) {
    const rows = (global.WMSApp.state.masters && global.WMSApp.state.masters[entity]) || [];
    const row = rows[idx];
    if (!row) { global.WMSApp.toast('Data master tidak ditemukan. Coba klik Refresh.', 'error'); return; }
    openMasterFormModal(entity, row);
  }

  function printLokatorByIdx(idx) {
    const rows = (global.WMSApp.state.masters && global.WMSApp.state.masters.lokator) || [];
    const row = rows[idx];
    if (row && global.StrukUI) global.StrukUI.cetakLabelLokator(row);
  }

  async function deleteMasterByIdx(entity, idx) {
    const rows = (global.WMSApp.state.masters && global.WMSApp.state.masters[entity]) || [];
    const row = rows[idx];
    if (!row) { global.WMSApp.toast('Data master tidak ditemukan.', 'error'); return; }
    const keyMap = { lokator: 'Kode_Lokator', supplier: 'Supplier_ID', po: 'No_PO_Internal', material: 'Kode_Barang', produksi: 'Kode_Line' };
    const labelMap = { lokator: 'Kode_Lokator', supplier: 'Nama_Supplier', po: 'No_PO_Internal', material: 'Deskripsi', produksi: 'Nama_Line' };
    const pk = keyMap[entity];
    const keyVal = String(row[pk] || '').trim();
    const label = String(row[labelMap[entity]] || keyVal);
    if (!keyVal) { global.WMSApp.toast('Kunci data kosong, tidak dapat dihapus.', 'error'); return; }
    if (!confirm('Hapus permanen data Master ' + entity.toUpperCase() + ':\n"' + keyVal + (label !== keyVal ? ' — ' + label : '') + '"?')) return;

    const res = await global.WMSApi.call('master.delete', { entity: entity, keyValue: keyVal });
    if (!res.success) { global.WMSApp.toast(res.message || 'Gagal menghapus data master.', 'error'); return; }
    global.WMSApp.toast(res.message || 'Data master berhasil dihapus.', 'success');
    await global.WMSApp.refreshData(true);
    renderMaster();
  }

  function openMasterFormModal(entity, existing) {
    const isEdit = !!existing;
    const keyMap = { lokator: 'Kode_Lokator', supplier: 'Supplier_ID', po: 'No_PO_Internal', material: 'Kode_Barang', produksi: 'Kode_Line' };
    const pk = keyMap[entity];
    const originalKey = isEdit && existing[pk] !== undefined ? String(existing[pk]).trim() : '';
    const fieldsMap = {
      lokator: [
        { k: 'Kode_Lokator', l: 'Kode Lokator *', req: true, ph: 'R-A01-03 / LOC-SCRAP-2' },
        { k: 'Nama_Zona', l: 'Nama Zona', ph: 'Zona A' },
        { k: 'Rak_Baris', l: 'Rak / Baris', ph: 'Rak A Baris 03' },
        { k: 'Tipe_Lokator', l: 'Tipe Lokator', opts: ['Reguler', 'WIP_Sewing', 'WIP_Sewing_Reject', 'Scrap', 'Reject', 'Allowance'] },
        { k: 'Kapasitas_Catatan', l: 'Catatan', ph: 'Keterangan lokator' },
        { k: 'Status', l: 'Status', opts: ['Aktif', 'Nonaktif'] }
      ],
      supplier: [
        ...(isEdit ? [{ k: 'Supplier_ID', l: 'Supplier ID *', req: true }] : []),
        { k: 'Nama_Supplier', l: 'Nama Supplier *', req: true },
        { k: 'Kategori', l: 'Kategori', opts: ['Lokal', 'Import'] },
        { k: 'Mata_Uang', l: 'Mata Uang Default', opts: ['IDR', 'USD', 'RMB'] },
        { k: 'PIC', l: 'Nama PIC' },
        { k: 'Kontak', l: 'No. HP / WA' },
        { k: 'Alamat', l: 'Alamat' },
        { k: 'Status', l: 'Status', opts: ['Aktif', 'Nonaktif'] }
      ],
      po: [
        { k: 'No_PO_Internal', l: 'No. PO Internal *', req: true, ph: 'PO-INT-2026-...' },
        { k: 'Tanggal_PO', l: 'Tanggal PO', type: 'date', def: new Date().toISOString().slice(0, 10) },
        { k: 'Brand', l: 'Brand *', req: true },
        { k: 'Customer_Style', l: 'Style / Artikel' },
        { k: 'Keterangan', l: 'Keterangan' },
        { k: 'Status', l: 'Status', opts: ['Open', 'Closed'] }
      ],
      material: [
        { k: 'Kode_Barang', l: 'Kode Barang *', req: true, ph: 'MAT-...' },
        { k: 'Brand', l: 'Brand *', req: true },
        { k: 'Deskripsi', l: 'Deskripsi Material *', req: true },
        { k: 'Ukuran', l: 'Ukuran', ph: '137 CM / 25 KG' },
        { k: 'Warna', l: 'Warna', ph: 'Jet Black' },
        { k: 'Satuan', l: 'Satuan', def: 'PCS' },
        { k: 'Status', l: 'Status', opts: ['Aktif', 'Nonaktif'] }
      ],
      produksi: [
        { k: 'Kode_Line', l: 'Kode Line *', req: true },
        { k: 'Nama_Line', l: 'Nama Unit Produksi *', req: true },
        { k: 'Kategori_Unit', l: 'Kategori', opts: ['Sewing', 'Perakitan', 'Mixing', 'Packing'] },
        { k: 'Status', l: 'Status', opts: ['Aktif', 'Nonaktif'] }
      ]
    };
    const fields = fieldsMap[entity] || [];
    global.WMSApp.openModal(`
      <div class="px-5 py-4 bg-primary-container text-white flex items-center justify-between">
        <h3 class="font-bold text-sm">${isEdit ? 'Edit Master (Owner)' : 'Tambah Master'} ${esc(entity.toUpperCase())}</h3>
        <button onclick="WMSApp.closeModal()" class="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center"><span class="material-symbols-outlined">close</span></button>
      </div>
      <form onsubmit="WMSViewsInv.submitMaster(event,'${entity}','${esc(originalKey)}')" class="p-5 space-y-3 overflow-y-auto">
        ${fields.map(function (f) {
          const curVal = existing && existing[f.k] !== undefined ? String(existing[f.k]) : (f.def || '');
          const cleanVal = f.type === 'date' ? curVal.slice(0, 10) : curVal;
          if (f.opts) {
            const opts = f.opts.slice();
            if (cleanVal && opts.indexOf(cleanVal) === -1) opts.push(cleanVal);
            return `<div><label class="block text-xs font-bold mb-1">${f.l}</label><select name="${f.k}" class="w-full h-10 rounded-lg border-border-structural text-xs">${opts.map(function (o) { return '<option value="' + esc(o) + '" ' + (cleanVal === o ? 'selected' : '') + '>' + esc(o) + '</option>'; }).join('')}</select></div>`;
          }
          return `<div><label class="block text-xs font-bold mb-1">${f.l}</label><input name="${f.k}" type="${f.type || 'text'}" ${f.req ? 'required' : ''} value="${esc(cleanVal)}" placeholder="${f.ph || ''}" class="w-full h-10 rounded-lg border-border-structural text-xs ${f.k === pk ? 'font-mono-data font-bold' : ''}" /></div>`;
        }).join('')}
        <div class="flex justify-end gap-2 pt-3">
          <button type="button" onclick="WMSApp.closeModal()" class="h-10 px-4 rounded-lg border border-border-structural text-xs font-bold">Batal</button>
          <button type="submit" class="h-10 px-5 rounded-lg bg-secondary-container text-white font-bold text-xs">${isEdit ? 'Simpan Perubahan' : 'Simpan Master'}</button>
        </div>
      </form>`, 'max-w-lg');
  }

  async function submitMaster(e, entity, originalKey) {
    e.preventDefault();
    const btn = e.target.querySelector('button[type="submit"]');
    const origHtml = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }
    try {
      const item = {};
      new FormData(e.target).forEach(function (v, k) { item[k] = String(v).trim(); });
      const payload = { entity: entity, item: item };
      if (originalKey) payload.originalKey = originalKey;
      const res = await global.WMSApi.call('master.save', payload);
      if (!res.success) { global.WMSApp.toast(res.message, 'error'); return; }
      global.WMSApp.closeModal();
      global.WMSApp.toast(res.message, 'success');
      await global.WMSApp.refreshData(true);
      renderMaster();
    } catch (err) {
      global.WMSApp.toast('Gagal menyimpan master: ' + err.message, 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = origHtml; }
    }
  }

  // ==========================================================================
  // 4. OWNER PANEL: USER MANAGEMENT, AUDIT LOG & SCRIPT PROPERTIES RAHASIA
  // ==========================================================================
  async function renderOwnerAdmin() {
    const st = global.WMSApp.state;
    if (!st.user || st.user.role !== 'Owner') {
      document.getElementById('mainContent').innerHTML = '<div class="wms-card p-8 text-center text-sm font-bold text-red-700">Akses ditolak. Halaman ini khusus untuk Owner.</div>';
      return;
    }

    const html = `
      <div class="wms-view-enter space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex gap-1.5 bg-slate-200 p-1 rounded-xl">
            <button onclick="WMSViewsInv.setOwnerTab('users')" class="h-9 px-4 rounded-lg text-xs font-bold ${_ownerTab === 'users' ? 'bg-primary-container text-white' : 'text-on-surface-variant'}">Manajemen Pengguna</button>
            <button onclick="WMSViewsInv.setOwnerTab('audit')" class="h-9 px-4 rounded-lg text-xs font-bold ${_ownerTab === 'audit' ? 'bg-primary-container text-white' : 'text-on-surface-variant'}">Log Audit Sistem</button>
            <button onclick="WMSViewsInv.setOwnerTab('rahasia')" class="h-9 px-4 rounded-lg text-xs font-bold ${_ownerTab === 'rahasia' ? 'bg-primary-container text-white' : 'text-on-surface-variant'}">Keamanan &amp; Script Properties</button>
          </div>
          ${_ownerTab === 'users' ? `<button onclick="WMSViewsInv.openAddUserModal()" class="h-10 px-4 rounded-lg bg-secondary-container text-white font-bold text-xs">+ Tambah Pengguna</button>` : ''}
        </div>
        <div id="ownerPanelBody" class="wms-card p-5"><div class="skeleton h-32 w-full"></div></div>
      </div>
    `;
    document.getElementById('mainContent').innerHTML = html;

    const body = document.getElementById('ownerPanelBody');
    if (_ownerTab === 'users') {
      const res = await global.WMSApi.call('users.list');
      const users = (res.success && res.data) || [];
      body.innerHTML = `<div class="overflow-x-auto"><table class="wms-table w-full text-left text-xs">
        <thead><tr><th class="px-3 py-2.5">Username</th><th class="px-3 py-2.5">Nama Lengkap</th><th class="px-3 py-2.5">Role</th><th class="px-3 py-2.5">Status</th><th class="px-3 py-2.5">Login Terakhir</th></tr></thead>
        <tbody>${users.map(function (u) {
          const rPill = u.Role === 'Owner' ? 'bg-primary-container text-white' : (u.Role === 'Manager' ? 'bg-amber-100 text-amber-800' : 'bg-sky-100 text-sky-800');
          return `<tr><td class="px-3 py-2.5 font-mono-data font-bold">${esc(u.Username)}</td><td class="px-3 py-2.5 font-semibold">${esc(u.Nama_Lengkap)}</td><td class="px-3 py-2.5"><span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold ${rPill}">${esc(u.Role)}</span></td><td class="px-3 py-2.5"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">${esc(u.Status)}</span></td><td class="px-3 py-2.5 font-mono-data text-[11px]">${esc(String(u.Last_Login || '-').slice(0, 16).replace('T', ' '))}</td></tr>`;
        }).join('')}</tbody></table></div>`;
    } else if (_ownerTab === 'audit') {
      const res = await global.WMSApi.call('audit.list');
      const logs = (res.success && res.data) || [];
      body.innerHTML = `<div class="overflow-x-auto"><table class="wms-table w-full text-left text-xs">
        <thead><tr><th class="px-3 py-2.5">Waktu</th><th class="px-3 py-2.5">User</th><th class="px-3 py-2.5">Aksi</th><th class="px-3 py-2.5">Target</th><th class="px-3 py-2.5">Ringkasan (Teredaksi Aman)</th></tr></thead>
        <tbody>${logs.map(function (l) {
          return `<tr><td class="px-3 py-2 font-mono-data text-[11px]">${esc(String(l.Timestamp || '').slice(0, 19).replace('T', ' '))}</td><td class="px-3 py-2 font-semibold">${esc(l.User)}</td><td class="px-3 py-2 font-mono-data font-bold">${esc(l.Aksi)}</td><td class="px-3 py-2 font-mono-data">${esc(l.Target_Sheet)}</td><td class="px-3 py-2">${esc(l.Ringkasan)}</td></tr>`;
        }).join('')}</tbody></table></div>`;
    } else {
      const res = await global.WMSApi.call('rahasia.status');
      const stProps = (res.success && res.data) || {};
      body.innerHTML = `
        <form onsubmit="WMSViewsInv.saveSecrets(event)" class="space-y-4 max-w-2xl">
          <div class="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
            <strong>Perlindungan Script Properties Aktif (R1–R13):</strong> Kunci sensitif tidak pernah dikirim utuh ke browser (hanya tampil tersamar). Kosongkan kolom bila tidak ingin mengubah; isi <code class="font-mono-data">__HAPUS__</code> untuk menghapus.
          </div>
          ${Object.keys(stProps).map(function (k) {
            const info = stProps[k];
            return `<div>
              <label class="block text-xs font-bold mb-1 font-mono-data">${esc(k)} ${info.ada ? '<span class="text-emerald-700 font-sans">(Terisi: ' + esc(info.nilai) + ')</span>' : '<span class="text-slate-400 font-sans">(Kosong)</span>'}</label>
              <input name="${esc(k)}" type="${info.sensitif ? 'password' : 'text'}" placeholder="${info.sensitif ? 'Isi nilai baru untuk mengganti...' : esc(info.nilai)}" class="w-full h-10 rounded-lg border-border-structural text-xs" />
            </div>`;
          }).join('')}
          <button type="submit" class="h-11 px-5 rounded-lg bg-secondary-container text-white font-bold text-xs">Simpan ke Script Properties</button>
        </form>`;
    }
  }

  function setOwnerTab(t) { _ownerTab = t; renderOwnerAdmin(); }
  function openAddUserModal() {
    global.WMSApp.openModal(`
      <div class="px-5 py-4 bg-primary-container text-white flex items-center justify-between">
        <h3 class="font-bold text-sm">Tambah Pengguna Baru (Hash + Salt Aman)</h3>
        <button onclick="WMSApp.closeModal()" class="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center"><span class="material-symbols-outlined">close</span></button>
      </div>
      <form onsubmit="WMSViewsInv.submitAddUser(event)" class="p-5 space-y-3">
        <div><label class="block text-xs font-bold mb-1">Username *</label><input name="Username" required class="w-full h-10 rounded-lg border-border-structural text-xs" /></div>
        <div><label class="block text-xs font-bold mb-1">Nama Lengkap *</label><input name="Nama_Lengkap" required class="w-full h-10 rounded-lg border-border-structural text-xs" /></div>
        <div><label class="block text-xs font-bold mb-1">Peran (RBAC) *</label><select name="Role" class="w-full h-10 rounded-lg border-border-structural text-xs"><option value="Admin">Admin</option><option value="Manager">Manager</option><option value="Owner">Owner</option></select></div>
        <div><label class="block text-xs font-bold mb-1">PIN / Password Awal (min 4 karakter) *</label><input name="Password" type="password" required minlength="4" class="w-full h-10 rounded-lg border-border-structural font-mono-data text-xs" /></div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" onclick="WMSApp.closeModal()" class="h-10 px-4 rounded-lg border border-border-structural text-xs font-bold">Batal</button>
          <button type="submit" class="h-10 px-5 rounded-lg bg-secondary-container text-white font-bold text-xs">Buat Akun</button>
        </div>
      </form>`, 'max-w-md');
  }
  async function submitAddUser(e) {
    e.preventDefault();
    const d = {};
    new FormData(e.target).forEach(function (v, k) { d[k] = String(v).trim(); });
    const res = await global.WMSApi.call('users.save', d);
    if (!res.success) { global.WMSApp.toast(res.message, 'error'); return; }
    global.WMSApp.closeModal();
    global.WMSApp.toast(res.message, 'success');
    renderOwnerAdmin();
  }
  async function saveSecrets(e) {
    e.preventDefault();
    const d = {};
    new FormData(e.target).forEach(function (v, k) { if (String(v).trim() !== '') d[k] = String(v).trim(); });
    const res = await global.WMSApi.call('rahasia.simpan', d);
    if (!res.success) { global.WMSApp.toast(res.message, 'error'); return; }
    global.WMSApp.toast(res.message, 'success');
    await global.WMSApp.refreshData(true);
    renderOwnerAdmin();
  }

  global.WMSViewsInv = {
    renderStok: renderStok,
    setStokFilter: setStokFilter,
    resetStokFilter: resetStokFilter,
    exportStok: exportStok,
    renderSto: renderSto,
    selectSto: selectSto,
    openCreateStoModal: openCreateStoModal,
    submitCreateSto: submitCreateSto,
    saveStoCounts: saveStoCounts,
    decideSto: decideSto,
    renderMaster: renderMaster,
    setMasterTab: setMasterTab,
    openMasterFormModal: openMasterFormModal,
    openMasterEditByIdx: openMasterEditByIdx,
    deleteMasterByIdx: deleteMasterByIdx,
    printLokatorByIdx: printLokatorByIdx,
    submitMaster: submitMaster,
    renderOwnerAdmin: renderOwnerAdmin,
    setOwnerTab: setOwnerTab,
    openAddUserModal: openAddUserModal,
    submitAddUser: submitAddUser,
    saveSecrets: saveSecrets
  };
})(window);
