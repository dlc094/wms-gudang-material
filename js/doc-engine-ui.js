/**
 * ============================================================================
 * DOC-ENGINE-UI.JS — Pusat Laporan & Doc Engine Ber-QR HMAC (gas-doc-engine)
 * ============================================================================
 * Menangani:
 * 1. Report Penerimaan Material per Packinglist (Qty PL vs Aktual, Selisih, Harga)
 * 2. Report / Slip Pengeluaran Barang per Transaksi (11 Line, Peminta, Penyiap)
 * 3. Report Retur Produksi per Transaksi
 * 4. Laporan Mutasi Lokator (Reguler / Scrap / Reject / Allowance)
 * 5. Berita Acara Stock Opname (STO)
 * 6. Rekap Stok & Valuasi Gudang
 * Dilengkapi Terbit Dokumen Resmi Ber-QR HMAC, Cetak A4 PDF, Ekspor Excel/CSV,
 * serta Manajemen Template Google Docs/Sheets untuk Manager/Owner.
 */
(function (global) {
  'use strict';

  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function sameKey(a, b) {
    return String(a === undefined || a === null ? '' : a).trim() === String(b === undefined || b === null ? '' : b).trim();
  }

  function rp(n) {
    return 'Rp ' + Number(n || 0).toLocaleString('id-ID');
  }

  function num(n) {
    return Number(n || 0).toLocaleString('id-ID');
  }

  function makeQrSvg(text) {
    if (typeof global.qrcode !== 'function') return '';
    try {
      const qr = global.qrcode(0, 'M');
      qr.addData(String(text));
      qr.make();
      return qr.createSvgTag(2, 1);
    } catch (e) { return ''; }
  }

  let _selectedType = 'packinglist';
  let _selectedDocKey = '';
  let _lastIssuedMeta = null;

  function renderReportsView(preset) {
    if (preset && preset.type) _selectedType = preset.type;
    if (preset && preset.docKey !== undefined) _selectedDocKey = String(preset.docKey);
    _lastIssuedMeta = null;

    const st = global.WMSApp.state;
    const isExec = st.user && (st.user.role === 'Owner' || st.user.role === 'Manager');
    const types = [
      { id: 'packinglist', tplId: 'TPL-RCV-PL', icon: 'inventory', label: 'Report Penerimaan per Packinglist' },
      { id: 'outbound', tplId: 'TPL-OUT-PROD', icon: 'local_shipping', label: 'Report Pengeluaran per Transaksi' },
      { id: 'retur', tplId: 'TPL-RET-PROD', icon: 'assignment_return', label: 'Report Retur Produksi per Transaksi' },
      { id: 'sto', tplId: 'TPL-STO-BA', icon: 'fact_check', label: 'Berita Acara Stock Opname (STO)' },
      { id: 'mutasi', tplId: 'TPL-MUT-LOK', icon: 'swap_horiz', label: 'Laporan Mutasi Lokator & Rijek' },
      { id: 'stok', tplId: 'TPL-STK-VAL', icon: 'layers', label: 'Rekap Stok & Valuasi Gudang' }
    ];

    const html = `
      <div class="wms-view-enter grid grid-cols-1 lg:grid-cols-12 gap-5">
        <!-- Panel Kiri: Pemilih Laporan & Aksi Doc Engine -->
        <div class="lg:col-span-4 space-y-4">
          <div class="wms-card p-4">
            <div class="flex items-center justify-between mb-3">
              <h2 class="text-xs font-bold uppercase tracking-wider text-on-surface-variant">Jenis Laporan (Doc Engine)</h2>
              ${isExec ? `<button onclick="DocEngineUI.openTemplateModal()" class="text-[11px] font-bold text-secondary-container hover:underline flex items-center gap-1"><span class="material-symbols-outlined text-[15px]">description</span>Template Docs</button>` : ''}
            </div>
            <div class="space-y-1.5">
              ${types.map(function (t) {
                const active = _selectedType === t.id;
                return `
                  <button onclick="DocEngineUI.selectType('${t.id}')" class="w-full text-left px-3 py-2.5 rounded-lg border text-xs font-semibold flex items-center gap-2.5 transition-all ${active ? 'bg-orange-50 border-secondary-container text-on-surface border-l-4' : 'bg-white border-border-table text-on-surface-variant hover:bg-slate-50'}">
                    <span class="material-symbols-outlined text-[18px] ${active ? 'text-secondary-container' : 'text-slate-400'}">${t.icon}</span>
                    <span>${t.label}</span>
                  </button>`;
              }).join('')}
            </div>
          </div>

          <div class="wms-card p-4 space-y-3">
            <div class="text-xs font-bold uppercase tracking-wider text-on-surface-variant">Filter Dokumen</div>
            <div id="deFilterBox"></div>

            <div class="pt-2 space-y-2 border-t border-border-table">
              <button onclick="DocEngineUI.issueAndPrint()" class="w-full h-11 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs flex items-center justify-center gap-2">
                <span class="material-symbols-outlined text-[18px]">verified</span>
                <span>Terbitkan Resmi Ber-QR &amp; Cetak PDF</span>
              </button>
              <button onclick="DocEngineUI.printPreviewOnly()" class="w-full h-10 rounded-lg border border-primary-container text-primary-container hover:bg-slate-50 font-bold text-xs flex items-center justify-center gap-2">
                <span class="material-symbols-outlined text-[18px]">print</span>
                <span>Cetak Pratinjau A4 Cepat</span>
              </button>
              <div class="grid grid-cols-2 gap-2">
                <button onclick="DocEngineUI.exportCurrent('xlsx')" class="h-10 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5">
                  <span class="material-symbols-outlined text-[17px]">table_view</span>
                  <span>Excel (.xlsx)</span>
                </button>
                <button onclick="DocEngineUI.exportCurrent('csv')" class="h-10 rounded-lg border border-border-structural bg-white hover:bg-slate-50 text-on-surface font-bold text-xs flex items-center justify-center gap-1.5">
                  <span class="material-symbols-outlined text-[17px]">download</span>
                  <span>CSV</span>
                </button>
              </div>
            </div>
          </div>

          <!-- Riwayat Dokumen Terbit -->
          <div class="wms-card p-4">
            <div class="text-xs font-bold uppercase tracking-wider text-on-surface-variant mb-2.5">Arsip Dokumen Terbit Ber-QR</div>
            <div class="space-y-2 max-h-56 overflow-y-auto">
              ${(st.docEngine.dokumenTerbaru || []).slice(0, 8).map(function (d) {
                return `
                  <div class="p-2.5 rounded-lg bg-slate-50 border border-border-table text-[11px] flex items-center justify-between gap-2">
                    <div class="min-w-0">
                      <div class="font-mono-data font-bold text-on-surface truncate">${esc(d.nomor)}</div>
                      <div class="text-on-surface-variant truncate">${esc(d.oleh)} • ${String(d.dibuat || '').slice(0, 10)}</div>
                    </div>
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${d.status === 'TERBIT' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">${esc(d.status)}</span>
                  </div>`;
              }).join('') || '<div class="text-xs text-slate-400 italic">Belum ada dokumen resmi diterbitkan.</div>'}
            </div>
          </div>
        </div>

        <!-- Panel Kanan: Live A4 Print Preview -->
        <div class="lg:col-span-8">
          <div class="bg-slate-300/70 rounded-xl p-3 sm:p-5 border border-border-structural overflow-x-auto">
            <div id="a4PreviewContainer"></div>
          </div>
        </div>
      </div>
    `;

    document.getElementById('mainContent').innerHTML = html;
    renderFilterControl();
    renderA4Sheet();
  }

  function selectType(t) {
    _selectedType = t;
    _selectedDocKey = '';
    _lastIssuedMeta = null;
    renderReportsView();
  }

  function renderFilterControl() {
    const st = global.WMSApp.state;
    const box = document.getElementById('deFilterBox');
    if (!box) return;

    if (_selectedType === 'packinglist') {
      const list = st.packinglist.headers || [];
      if (!_selectedDocKey && list.length) _selectedDocKey = String(list[0].No_Packinglist);
      box.innerHTML = `
        <label class="block text-[11px] font-semibold text-on-surface-variant mb-1">Pilih No. Packinglist</label>
        <select onchange="DocEngineUI.setDocKey(this.value)" class="w-full h-10 rounded-lg border-border-structural text-xs font-mono-data">
          ${list.map(function (h) {
            return `<option value="${esc(h.No_Packinglist)}" ${sameKey(_selectedDocKey, h.No_Packinglist) ? 'selected' : ''}>${esc(h.No_Packinglist)} (${esc(h.Sumber)} — ${esc(h.Status_Bongkar)})</option>`;
          }).join('') || '<option value="">Belum ada Packinglist</option>'}
        </select>`;
    } else if (_selectedType === 'outbound') {
      const slips = Array.from(new Set((st.transaksi.keluar || []).map(function (x) { return String(x.No_Slip_Keluar); })));
      if (!_selectedDocKey && slips.length) _selectedDocKey = slips[0];
      box.innerHTML = `
        <label class="block text-[11px] font-semibold text-on-surface-variant mb-1">Pilih No. Slip Pengeluaran</label>
        <select onchange="DocEngineUI.setDocKey(this.value)" class="w-full h-10 rounded-lg border-border-structural text-xs font-mono-data">
          ${slips.map(function (no) {
            const first = st.transaksi.keluar.find(function (x) { return sameKey(x.No_Slip_Keluar, no); }) || {};
            return `<option value="${esc(no)}" ${sameKey(_selectedDocKey, no) ? 'selected' : ''}>${esc(no)} → ${esc(first.Tujuan_Produksi)}</option>`;
          }).join('') || '<option value="">Belum ada pengeluaran</option>'}
        </select>`;
    } else if (_selectedType === 'retur') {
      const rets = Array.from(new Set((st.transaksi.retur || []).map(function (x) { return String(x.No_Retur); })));
      if (!_selectedDocKey && rets.length) _selectedDocKey = rets[0];
      box.innerHTML = `
        <label class="block text-[11px] font-semibold text-on-surface-variant mb-1">Pilih No. Retur Produksi</label>
        <select onchange="DocEngineUI.setDocKey(this.value)" class="w-full h-10 rounded-lg border-border-structural text-xs font-mono-data">
          ${rets.map(function (no) {
            const first = st.transaksi.retur.find(function (x) { return sameKey(x.No_Retur, no); }) || {};
            return `<option value="${esc(no)}" ${sameKey(_selectedDocKey, no) ? 'selected' : ''}>${esc(no)} ← ${esc(first.Asal_Produksi)}</option>`;
          }).join('') || '<option value="">Belum ada transaksi retur</option>'}
        </select>`;
    } else if (_selectedType === 'sto') {
      const list = st.sto.headers || [];
      if (!_selectedDocKey && list.length) _selectedDocKey = String(list[0].No_STO);
      box.innerHTML = `
        <label class="block text-[11px] font-semibold text-on-surface-variant mb-1">Pilih Sesi Stock Opname (STO)</label>
        <select onchange="DocEngineUI.setDocKey(this.value)" class="w-full h-10 rounded-lg border-border-structural text-xs font-mono-data">
          ${list.map(function (h) {
            return `<option value="${esc(h.No_STO)}" ${sameKey(_selectedDocKey, h.No_STO) ? 'selected' : ''}>${esc(h.No_STO)} (${esc(h.Status_Approval)})</option>`;
          }).join('') || '<option value="">Belum ada sesi STO</option>'}
        </select>`;
    } else if (_selectedType === 'mutasi') {
      box.innerHTML = `
        <label class="block text-[11px] font-semibold text-on-surface-variant mb-1">Filter Jenis Mutasi</label>
        <select onchange="DocEngineUI.setDocKey(this.value)" class="w-full h-10 rounded-lg border-border-structural text-xs">
          <option value="" ${!_selectedDocKey ? 'selected' : ''}>Semua Mutasi Lokator</option>
          <option value="Pindah_Lokator" ${_selectedDocKey === 'Pindah_Lokator' ? 'selected' : ''}>Pindah Rak Reguler</option>
          <option value="Ke_Scrap" ${_selectedDocKey === 'Ke_Scrap' ? 'selected' : ''}>Ke Lokator Scrap</option>
          <option value="Ke_Reject" ${_selectedDocKey === 'Ke_Reject' ? 'selected' : ''}>Ke Lokator Reject</option>
          <option value="Ke_Allowance" ${_selectedDocKey === 'Ke_Allowance' ? 'selected' : ''}>Ke Lokator Allowance</option>
        </select>`;
    } else {
      box.innerHTML = `
        <label class="block text-[11px] font-semibold text-on-surface-variant mb-1">Filter Tipe Lokator</label>
        <select onchange="DocEngineUI.setDocKey(this.value)" class="w-full h-10 rounded-lg border-border-structural text-xs">
          <option value="" ${!_selectedDocKey ? 'selected' : ''}>Semua Tipe Lokator</option>
          <option value="Reguler" ${_selectedDocKey === 'Reguler' ? 'selected' : ''}>Reguler</option>
          <option value="Scrap" ${_selectedDocKey === 'Scrap' ? 'selected' : ''}>Scrap</option>
          <option value="Reject" ${_selectedDocKey === 'Reject' ? 'selected' : ''}>Reject</option>
          <option value="Allowance" ${_selectedDocKey === 'Allowance' ? 'selected' : ''}>Allowance</option>
        </select>`;
    }
  }

  function setDocKey(val) {
    _selectedDocKey = val;
    _lastIssuedMeta = null;
    renderA4Sheet();
  }

  function buildReportModel() {
    const st = global.WMSApp.state;
    const company = st.settings.COMPANY_NAME || 'WMS GUDANG MATERIAL';
    const address = st.settings.COMPANY_ADDRESS || 'Kawasan Industri Manufaktur — Gudang Material';
    const canPrice = st.user && (st.user.role === 'Owner' || st.user.role === 'Manager');

    if (_selectedType === 'packinglist') {
      const hdr = (st.packinglist.headers || []).find(function (h) { return sameKey(h.No_Packinglist, _selectedDocKey); }) || {};
      const dets = (st.packinglist.details || []).filter(function (d) { return sameKey(d.No_Packinglist, _selectedDocKey); });
      const masukMap = {};
      (st.transaksi.masuk || []).filter(function (m) { return sameKey(m.No_Packinglist, _selectedDocKey); }).forEach(function (m) {
        const key = String(m.PL_Detail_ID);
        if (!masukMap[key]) masukMap[key] = {};
        const lok = String(m.Kode_Lokator_Tujuan || '-');
        masukMap[key][lok] = (masukMap[key][lok] || 0) + Number(m.Qty_Aktual || 0);
      });
      function formatMasukLokators(detailId) {
        const byLok = masukMap[String(detailId)];
        if (!byLok) return '-';
        const keys = Object.keys(byLok);
        if (keys.length === 1) return keys[0];
        return keys.map(function (k) { return k + ' (' + num(byLok[k]) + ')'; }).join(', ');
      }
      return {
        tplId: 'TPL-RCV-PL',
        title: 'LAPORAN PENERIMAAN MATERIAL PER PACKINGLIST',
        company: company, address: address,
        meta: [
          ['No. Packinglist', hdr.No_Packinglist || '-'],
          ['No. Kontainer', hdr.No_Kontainer || '-'],
          ['Sumber / Supplier', (hdr.Sumber || '-') + ' — ' + (hdr.Supplier_Nama || hdr.Supplier_ID || '-')],
          ['No. PO Internal', hdr.No_PO_Internal || '-'],
          ['Tanggal / Status', (hdr.Tgl_Packinglist || '-') + ' / ' + (hdr.Status_Bongkar || '-')]
        ],
        columns: ['No', 'Kode Barang', 'Brand / Deskripsi / Mandarin / Uk / Warna', 'Jml Kemasan / Remark', 'Lokator', 'Qty PL', 'Qty Aktual', 'Selisih', 'Harga Satuan', 'Subtotal'],
        rows: dets.map(function (d, i) {
          return [
            i + 1,
            d.Kode_Barang,
            d.Brand + ' — ' + d.Deskripsi + (d.Nama_Mandarin ? ' [' + d.Nama_Mandarin + ']' : '') + ' (' + d.Ukuran + ' / ' + d.Warna + ')',
            (d.Kemasan || '-') + ' / ' + (d.Remark || 'Bulk'),
            formatMasukLokators(d.PL_Detail_ID),
            num(d.Qty_Packinglist) + ' ' + (d.Satuan || ''),
            num(d.Qty_Aktual_Bongkar),
            (Number(d.Selisih) > 0 ? '+' : '') + num(d.Selisih),
            rp(d.Harga_Satuan),
            rp(d.Subtotal_Harga)
          ];
        }),
        exportRows: dets,
        exportName: 'Report_Packinglist_' + (_selectedDocKey || 'all'),
        footerNote: 'Total Qty PL: ' + num(hdr.Total_Qty) + ' | Total Nilai Packinglist: ' + rp(hdr.Total_Nilai),
        signers: ['Admin Gudang (Validasi)', 'Manager Gudang', 'Owner / Mengetahui']
      };
    }

    if (_selectedType === 'outbound') {
      const rows = (st.transaksi.keluar || []).filter(function (x) { return sameKey(x.No_Slip_Keluar, _selectedDocKey); });
      const first = rows[0] || {};
      const sumQty = rows.reduce(function (a, b) { return a + Number(b.Qty_Keluar || 0); }, 0);
      return {
        tplId: 'TPL-OUT-PROD',
        title: 'SLIP PENGELUARAN MATERIAL KE PRODUKSI',
        company: company, address: address,
        meta: [
          ['No. Slip Keluar', first.No_Slip_Keluar || '-'],
          ['Tujuan Unit Produksi', first.Tujuan_Produksi || '-'],
          ['Nama Peminta (Produksi)', first.Nama_Peminta || '-'],
          ['Nama Penyiap (Gudang)', first.Nama_Penyiap || '-']
        ],
        columns: ['No', 'Lokator Asal', 'PO Internal', 'Kode Barang', 'Brand / Deskripsi / Uk / Warna', 'Qty Keluar', 'Catatan'],
        rows: rows.map(function (r, i) {
          return [i + 1, r.Kode_Lokator_Asal, r.No_PO_Internal, r.Kode_Barang, r.Brand + ' — ' + r.Deskripsi + ' (' + r.Ukuran + '/' + r.Warna + ')', num(r.Qty_Keluar) + ' ' + r.Satuan, r.Catatan || '-'];
        }),
        exportRows: rows,
        exportName: 'Slip_Keluar_' + (_selectedDocKey || 'all'),
        footerNote: 'Tanggal Transaksi: ' + String(first.Tanggal_Keluar || '').slice(0, 16).replace('T', ' ') + ' | Total Qty Keluar: ' + num(sumQty),
        signers: ['Penyiap (' + (first.Nama_Penyiap || 'Gudang') + ')', 'Peminta (' + (first.Nama_Peminta || 'Produksi') + ')', 'Manager Gudang']
      };
    }

    if (_selectedType === 'retur') {
      const rows = (st.transaksi.retur || []).filter(function (x) { return sameKey(x.No_Retur, _selectedDocKey); });
      const first = rows[0] || {};
      return {
        tplId: 'TPL-RET-PROD',
        title: 'REPORT RETUR MATERIAL DARI PRODUKSI',
        company: company, address: address,
        meta: [
          ['No. Retur', first.No_Retur || '-'],
          ['Asal Unit Produksi', first.Asal_Produksi || '-'],
          ['Pengembali / Penerima', (first.Nama_Pengembali || '-') + ' / ' + (first.Nama_Penerima || '-')],
          ['Kondisi / Tanggal', (first.Kondisi_Barang || '-') + ' — ' + String(first.Tanggal_Retur || '').slice(0, 10)]
        ],
        columns: ['No', 'Lokator Tujuan', 'PO Internal', 'Kode Barang', 'Brand / Uk / Warna', 'Qty Retur', 'Alasan Retur'],
        rows: rows.map(function (r, i) {
          return [i + 1, r.Kode_Lokator_Tujuan, r.No_PO_Internal, r.Kode_Barang, r.Brand + ' (' + r.Ukuran + '/' + r.Warna + ')', num(r.Qty_Retur) + ' ' + r.Satuan, r.Alasan_Retur || '-'];
        }),
        exportRows: rows,
        exportName: 'Report_Retur_' + (_selectedDocKey || 'all'),
        footerNote: 'Barang retur telah diverifikasi dan dikembalikan ke saldo lokator tujuan.',
        signers: ['Pengembali (Produksi)', 'Penerima (Gudang)', 'Manager']
      };
    }

    if (_selectedType === 'sto') {
      const hdr = (st.sto.headers || []).find(function (h) { return sameKey(h.No_STO, _selectedDocKey); }) || {};
      const dets = (st.sto.details || []).filter(function (d) { return sameKey(d.No_STO, _selectedDocKey); });
      return {
        tplId: 'TPL-STO-BA',
        title: 'BERITA ACARA STOCK OPNAME (STO)',
        company: company, address: address,
        meta: [
          ['No. STO', hdr.No_STO || '-'],
          ['Cakupan Zona/Lokator', hdr.Cakupan_Zona_Lokator || '-'],
          ['Petugas Hitung', hdr.Petugas_Hitung || '-'],
          ['Status / Disetujui Oleh', (hdr.Status_Approval || '-') + (hdr.Approved_By ? ' (' + hdr.Approved_By + ')' : '')]
        ],
        columns: ['No', 'Lokator', 'PO Internal', 'Kode Barang', 'Brand / Uk / Warna', 'Qty Sistem', 'Qty Fisik', 'Selisih', 'Keterangan'],
        rows: dets.map(function (d, i) {
          return [i + 1, d.Kode_Lokator, d.No_PO_Internal, d.Kode_Barang, d.Brand + ' (' + d.Ukuran + '/' + d.Warna + ')', num(d.Qty_Sistem), num(d.Qty_Fisik), (Number(d.Selisih) > 0 ? '+' : '') + num(d.Selisih), d.Keterangan || '-'];
        }),
        exportRows: dets,
        exportName: 'Berita_Acara_STO_' + (_selectedDocKey || 'all'),
        footerNote: 'Total Lot Diperiksa: ' + num(hdr.Total_Item_Diperiksa) + ' | Lot Berselisih: ' + num(hdr.Total_Item_Selisih),
        signers: ['Petugas Hitung', 'Manager Gudang', 'Owner']
      };
    }

    if (_selectedType === 'mutasi') {
      const rows = (st.transaksi.mutasi || []).filter(function (m) { return !_selectedDocKey || m.Jenis_Mutasi === _selectedDocKey; });
      return {
        tplId: 'TPL-MUT-LOK',
        title: 'LAPORAN MUTASI LOKATOR & PENANGANAN RIJEK',
        company: company, address: address,
        meta: [
          ['Filter Jenis Mutasi', _selectedDocKey || 'Semua Mutasi (Reguler/Scrap/Reject/Allowance)'],
          ['Tanggal Cetak', new Date().toISOString().slice(0, 10)],
          ['Total Transaksi', rows.length + ' mutasi'],
          ['Dicetak Oleh', (st.user && st.user.nama) || '-']
        ],
        columns: ['No', 'No. Mutasi', 'Jenis', 'PO & Kode Barang', 'Asal → Tujuan', 'Qty', 'Alasan', 'Petugas'],
        rows: rows.map(function (m, i) {
          return [i + 1, m.No_Mutasi, m.Jenis_Mutasi, m.No_PO_Internal + ' / ' + m.Kode_Barang, m.Lokator_Asal + ' → ' + m.Lokator_Tujuan, num(m.Qty_Mutasi), m.Alasan || '-', m.Petugas];
        }),
        exportRows: rows,
        exportName: 'Laporan_Mutasi_Lokator',
        footerNote: 'Rekapitulasi perpindahan stok antar lokator reguler, scrap, reject, dan allowance.',
        signers: ['Admin Gudang', 'Manager Gudang', 'Owner']
      };
    }

    // Default: Rekap Stok & Valuasi
    const rows = (st.stok || []).filter(function (s) {
      return Number(s.Qty_Saldo) > 0 && (!_selectedDocKey || s.Tipe_Lokator === _selectedDocKey);
    });
    const totQty = rows.reduce(function (a, b) { return a + Number(b.Qty_Saldo || 0); }, 0);
    const totVal = rows.reduce(function (a, b) { return a + (Number(b.Qty_Saldo || 0) * Number(b.Harga_Satuan || 0)); }, 0);
    return {
      tplId: 'TPL-STK-VAL',
      title: 'REKAPITULASI STOK GUDANG MATERIAL',
      company: company, address: address,
      meta: [
        ['Filter Tipe Lokator', _selectedDocKey || 'Semua Tipe'],
        ['Tanggal Posisi Stok', new Date().toISOString().slice(0, 10)],
        ['Total Lot Aktif / Qty', rows.length + ' lot / ' + num(totQty)],
        ['Total Valuasi Persediaan', canPrice ? rp(totVal) : '(Khusus Manager/Owner)']
      ],
      columns: canPrice
        ? ['No', 'Lokator', 'Tipe', 'PO Internal', 'No. PL', 'Kode Barang', 'Brand / Uk / Warna', 'Saldo', 'Harga', 'Valuasi']
        : ['No', 'Lokator', 'Tipe', 'PO Internal', 'No. PL', 'Kode Barang', 'Brand / Uk / Warna', 'Saldo'],
      rows: rows.map(function (s, i) {
        const base = [i + 1, s.Kode_Lokator, s.Tipe_Lokator, s.No_PO_Internal, s.No_Packinglist, s.Kode_Barang, s.Brand + ' (' + s.Ukuran + '/' + s.Warna + ')', num(s.Qty_Saldo) + ' ' + s.Satuan];
        if (canPrice) {
          base.push(rp(s.Harga_Satuan));
          base.push(rp(Number(s.Qty_Saldo) * Number(s.Harga_Satuan || 0)));
        }
        return base;
      }),
      exportRows: rows,
      exportName: 'Rekap_Stok_Gudang_' + new Date().toISOString().slice(0, 10),
      footerNote: 'Total Qty Aktif: ' + num(totQty) + (canPrice ? ' | Total Nilai Persediaan: ' + rp(totVal) : ''),
      signers: ['Admin Gudang', 'Manager Gudang', 'Owner']
    };
  }

  function renderA4Html(model, issued) {
    const nomorResmi = issued ? issued.nomor : 'PRATINJAU (BELUM DITERBITKAN)';
    const qrPayload = issued ? issued.urlVerifikasi : (location.origin + '?preview=' + encodeURIComponent(_selectedDocKey || _selectedType));
    return `
      <div class="a4-paper">
        <div class="flex items-start justify-between gap-4 border-b-2 border-slate-900 pb-3 mb-4">
          <div>
            <div class="text-base font-extrabold tracking-tight text-slate-900">${esc(model.company)}</div>
            <div class="text-[11px] text-slate-600">${esc(model.address)}</div>
            <div class="mt-2 inline-block px-2 py-0.5 bg-slate-900 text-white text-[10px] font-bold tracking-wider">${esc(model.title)}</div>
          </div>
          <div class="text-right shrink-0 flex items-center gap-2.5">
            <div>
              <div class="text-[10px] uppercase text-slate-500 font-bold">Nomor Dokumen</div>
              <div class="font-mono-data text-xs font-bold text-slate-900">${esc(nomorResmi)}</div>
              ${issued ? `<div class="text-[9px] font-mono-data text-emerald-700 mt-0.5">HMAC: ${esc(issued.kodeVerifikasi)}</div>` : ''}
            </div>
            <div class="border border-slate-300 p-1 bg-white">${makeQrSvg(qrPayload)}</div>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs mb-4 bg-slate-50 p-3 rounded border border-slate-200">
          ${model.meta.map(function (kv) {
            return `<div class="flex justify-between gap-2"><span class="text-slate-500 font-semibold">${esc(kv[0])}:</span><span class="font-mono-data font-bold text-slate-900 text-right">${esc(kv[1])}</span></div>`;
          }).join('')}
        </div>

        <table class="a4-table mb-4">
          <thead>
            <tr>${model.columns.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('')}</tr>
          </thead>
          <tbody>
            ${model.rows.length ? model.rows.map(function (r) {
              return '<tr>' + r.map(function (cell, idx) {
                return '<td class="' + (idx === 0 ? 'text-center' : '') + '">' + esc(cell) + '</td>';
              }).join('') + '</tr>';
            }).join('') : '<tr><td colspan="' + model.columns.length + '" class="text-center py-6 text-slate-400">Tidak ada baris data untuk filter ini.</td></tr>'}
          </tbody>
        </table>

        <div class="text-xs font-bold font-mono-data bg-slate-100 border border-slate-300 px-3 py-2 mb-6">${esc(model.footerNote)}</div>

        <div class="grid grid-cols-3 gap-4 text-center text-xs pt-2">
          ${model.signers.map(function (s) {
            return `
              <div class="border border-slate-300 rounded p-2">
                <div class="text-[10px] font-bold uppercase text-slate-600 mb-12">${esc(s)}</div>
                <div class="border-t border-slate-400 pt-1 text-[10px] text-slate-500">( Tanda Tangan &amp; Nama Terang )</div>
              </div>`;
          }).join('')}
        </div>
        ${issued ? `<div class="mt-4 text-[9px] font-mono-data text-slate-500 border-t border-dashed border-slate-300 pt-2">Dokumen resmi diterbitkan oleh GAS Doc Engine • Hash Integritas SHA-256: ${esc(issued.hashPdf)}</div>` : ''}
      </div>
    `;
  }

  function renderA4Sheet() {
    const box = document.getElementById('a4PreviewContainer');
    if (!box) return;
    const model = buildReportModel();
    box.innerHTML = renderA4Html(model, _lastIssuedMeta);
  }

  async function issueAndPrint() {
    const model = buildReportModel();
    global.WMSApp.toast('Menerbitkan dokumen resmi ber-QR HMAC...', 'info');
    const res = await global.WMSApi.call('de.terbitkan', {
      templateId: model.tplId,
      dataIsian: {
        JUDUL: model.title,
        DOC_KEY: _selectedDocKey,
        RINGKASAN: model.footerNote,
        JUMLAH_BARIS: model.rows.length
      }
    });
    if (!res.success) {
      global.WMSApp.toast(res.message || 'Gagal menerbitkan dokumen.', 'error');
      return;
    }
    _lastIssuedMeta = res.data;
    if (res.data && res.data.dokumen) {
      global.WMSApp.state.docEngine.dokumenTerbaru.unshift(res.data.dokumen);
    }
    renderA4Sheet();
    global.WMSApp.toast('Dokumen ' + res.data.nomor + ' resmi terbit!', 'success');
    if (res.data.berkas && res.data.berkas.pdfUrl) {
      window.open(res.data.berkas.pdfUrl, '_blank');
    } else {
      printPreviewOnly();
    }
  }

  function printPreviewOnly() {
    const model = buildReportModel();
    const area = document.getElementById('printArea');
    area.innerHTML = renderA4Html(model, _lastIssuedMeta);
    area.classList.remove('hidden');
    document.body.classList.remove('print-thermal-58', 'print-thermal-80');
    setTimeout(function () {
      window.print();
      setTimeout(function () { area.classList.add('hidden'); }, 400);
    }, 150);
  }

  function exportCurrent(fmt) {
    const model = buildReportModel();
    if (!model.exportRows || !model.exportRows.length) {
      global.WMSApp.toast('Tidak ada data untuk diekspor.', 'warning');
      return;
    }
    exportRowsToFile(model.exportRows, model.exportName, fmt);
  }

  function exportRowsToFile(rows, filename, fmt) {
    if (typeof global.XLSX === 'undefined') {
      global.WMSApp.toast('Library SheetJS sedang dimuat, coba sebentar lagi.', 'warning');
      return;
    }
    const ws = global.XLSX.utils.json_to_sheet(rows);
    const wb = global.XLSX.utils.book_new();
    global.XLSX.utils.book_append_sheet(wb, ws, 'Data');
    global.XLSX.writeFile(wb, filename + (fmt === 'csv' ? '.csv' : '.xlsx'));
    global.WMSApp.toast('Berhasil mengunduh ' + filename + '.' + fmt, 'success');
  }

  function openTemplateModal() {
    const html = `
      <div class="px-5 py-4 bg-primary-container text-white flex items-center justify-between">
        <h3 class="font-bold text-sm">Doc Engine — Pindai Template Google Docs / Sheets</h3>
        <button onclick="WMSApp.closeModal()" class="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center"><span class="material-symbols-outlined">close</span></button>
      </div>
      <div class="p-5 space-y-4 overflow-y-auto">
        <p class="text-xs text-on-surface-variant">Hubungkan template kustom Google Docs/Sheets Anda yang berisi placeholder <code class="font-mono-data bg-slate-100 px-1 rounded">{{NOMOR}}</code>, <code class="font-mono-data bg-slate-100 px-1 rounded">{{NO_PACKINGLIST}}</code>, <code class="font-mono-data bg-slate-100 px-1 rounded">{{TOTAL_NILAI|rupiah}}</code>. Master template tidak pernah disentuh (selalu <code class="font-mono-data">makeCopy</code>).</p>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-semibold mb-1">Nama Template</label>
            <input id="deTplNama" type="text" placeholder="Form Resmi Penerimaan PT ..." class="w-full h-10 rounded-lg border-border-structural text-xs" />
          </div>
          <div>
            <label class="block text-xs font-semibold mb-1">Kode Penomoran</label>
            <input id="deTplKode" type="text" value="RCV" class="w-full h-10 rounded-lg border-border-structural text-xs font-mono-data" />
          </div>
          <div>
            <label class="block text-xs font-semibold mb-1">Engine</label>
            <select id="deTplEngine" class="w-full h-10 rounded-lg border-border-structural text-xs">
              <option value="docs">Google Docs → PDF</option>
              <option value="sheets">Google Sheets → PDF</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-semibold mb-1">Google Drive File ID Template</label>
            <input id="deTplFileId" type="text" placeholder="1AbCDefGhIjKlMnOpQrStUv..." class="w-full h-10 rounded-lg border-border-structural text-xs font-mono-data" />
          </div>
        </div>
        <div id="deScanResultBox" class="hidden p-3 rounded-lg bg-slate-50 border border-border-table text-xs"></div>
        <div class="flex justify-end gap-2 pt-2">
          <button onclick="DocEngineUI.scanDocsTemplate()" class="h-10 px-4 rounded-lg border border-primary-container text-primary-container font-bold text-xs">Pindai Placeholder</button>
          <button onclick="DocEngineUI.saveDocsTemplate()" class="h-10 px-4 rounded-lg bg-secondary-container text-white font-bold text-xs">Simpan Template</button>
        </div>
      </div>
    `;
    global.WMSApp.openModal(html);
  }

  let _scannedSchema = null;
  async function scanDocsTemplate() {
    const fileId = document.getElementById('deTplFileId').value.trim();
    const engine = document.getElementById('deTplEngine').value;
    const res = await global.WMSApi.call('de.pindaiTemplate', { fileId: fileId, engine: engine });
    const box = document.getElementById('deScanResultBox');
    if (res.success && res.data) {
      _scannedSchema = res.data;
      box.classList.remove('hidden');
      box.innerHTML = '<div class="font-bold text-emerald-700 mb-1">Placeholder Terdeteksi (' + res.data.bidang.length + '):</div><div class="flex flex-wrap gap-1">' +
        res.data.bidang.map(function (b) { return '<span class="px-2 py-0.5 bg-white border rounded font-mono-data text-[10px]">{{' + esc(b.kunci) + '}}</span>'; }).join('') + '</div>';
    } else {
      global.WMSApp.toast(res.message || 'Gagal memindai template.', 'error');
    }
  }

  async function saveDocsTemplate() {
    const nama = document.getElementById('deTplNama').value.trim();
    const kode = document.getElementById('deTplKode').value.trim();
    const engine = document.getElementById('deTplEngine').value;
    const fileId = document.getElementById('deTplFileId').value.trim();
    const res = await global.WMSApi.call('de.simpanTemplate', {
      nama: nama, kode: kode, engine: engine, fileId: fileId,
      bidang: _scannedSchema ? _scannedSchema.bidang : [],
      slotTtd: _scannedSchema ? _scannedSchema.slotTtd : []
    });
    if (res.success) {
      global.WMSApp.toast(res.message, 'success');
      global.WMSApp.closeModal();
    } else {
      global.WMSApp.toast(res.message, 'error');
    }
  }

  global.DocEngineUI = {
    render: renderReportsView,
    selectType: selectType,
    setDocKey: setDocKey,
    issueAndPrint: issueAndPrint,
    printPreviewOnly: printPreviewOnly,
    exportCurrent: exportCurrent,
    exportRowsToFile: exportRowsToFile,
    openTemplateModal: openTemplateModal,
    scanDocsTemplate: scanDocsTemplate,
    saveDocsTemplate: saveDocsTemplate
  };
})(window);
