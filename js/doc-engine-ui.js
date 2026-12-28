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
  let _rekapFilter = { from: '', to: '', sumber: '', line: '', po: '', q: '' };

  function isoDate(d) {
    const dt = d instanceof Date ? d : new Date();
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const day = String(dt.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function getEnrichedMasukRows() {
    const st = global.WMSApp.state;
    const masuk = (st.transaksi && st.transaksi.masuk) || [];
    const plHeaders = (st.packinglist && st.packinglist.headers) || [];
    const plDetails = (st.packinglist && st.packinglist.details) || [];
    const stok = st.stok || [];

    const hdrMap = {};
    plHeaders.forEach(function (h) { hdrMap[String(h.No_Packinglist || '').trim().toUpperCase()] = h; });
    const detMap = {};
    plDetails.forEach(function (d) { detMap[String(d.PL_Detail_ID || '').trim().toUpperCase()] = d; });
    const stokMap = {};
    stok.forEach(function (s) { stokMap[String(s.ID_Stok || '').trim().toUpperCase()] = s; });

    return masuk.map(function (m) {
      const h = hdrMap[String(m.No_Packinglist || '').trim().toUpperCase()] || {};
      const d = detMap[String(m.PL_Detail_ID || '').trim().toUpperCase()] || {};
      const s = stokMap[String(m.ID_Stok || '').trim().toUpperCase()] || {};
      const qty = Number(m.Qty_Aktual || 0);
      const harga = Number(m.Harga_Satuan !== undefined && m.Harga_Satuan !== '' ? m.Harga_Satuan : (d.Harga_Satuan || s.Harga_Satuan || 0));
      return {
        Tanggal_Bongkar: String(m.Tanggal_Bongkar || '').slice(0, 10),
        Waktu_Bongkar: String(m.Tanggal_Bongkar || '').slice(0, 19).replace('T', ' '),
        No_Terima: String(m.No_Terima || ''),
        No_Packinglist: String(m.No_Packinglist || s.No_Packinglist || ''),
        No_Kontainer: String(h.No_Kontainer || ''),
        Sumber: String(h.Sumber || (String(m.No_Packinglist || '').indexOf('IMP') > -1 ? 'Import' : 'Lokal')),
        Supplier: String(h.Supplier_Nama || h.Supplier_ID || ''),
        No_PO_Internal: String(d.No_PO_Internal || h.No_PO_Internal || s.No_PO_Internal || ''),
        Kode_Lokator_Tujuan: String(m.Kode_Lokator_Tujuan || s.Kode_Lokator || ''),
        Kode_Barang: String(d.Kode_Barang || s.Kode_Barang || ''),
        Brand: String(d.Brand || s.Brand || ''),
        Deskripsi: String(d.Deskripsi || s.Deskripsi || ''),
        Nama_Mandarin: String(d.Nama_Mandarin || s.Nama_Mandarin || ''),
        Ukuran: String(d.Ukuran || s.Ukuran || '-'),
        Warna: String(d.Warna || s.Warna || '-'),
        Remark: String(d.Remark || s.Remark || 'Bulk'),
        Qty_Aktual: qty,
        Satuan: String(d.Satuan || s.Satuan || ''),
        Harga_Satuan: harga,
        Total_Nilai: qty * harga,
        Petugas_Validasi: String(m.Petugas_Validasi || ''),
        Catatan: String(m.Catatan || ''),
        ID_Stok: String(m.ID_Stok || '')
      };
    });
  }

  function filterRekapMasukRows(rows, f) {
    f = f || _rekapFilter;
    const qTokens = String(f.q || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    return rows.filter(function (r) {
      if (f.from && r.Tanggal_Bongkar && r.Tanggal_Bongkar < f.from) return false;
      if (f.to && r.Tanggal_Bongkar && r.Tanggal_Bongkar > f.to) return false;
      if (f.sumber && !sameKey(r.Sumber, f.sumber)) return false;
      if (f.po && !sameKey(r.No_PO_Internal, f.po)) return false;
      if (qTokens.length) {
        const hay = [
          r.No_Terima, r.No_Packinglist, r.No_Kontainer, r.Supplier, r.No_PO_Internal,
          r.Kode_Lokator_Tujuan, r.Kode_Barang, r.Brand, r.Deskripsi, r.Nama_Mandarin,
          r.Ukuran, r.Warna, r.Petugas_Validasi, r.Catatan
        ].join(' ').toLowerCase();
        for (let i = 0; i < qTokens.length; i++) {
          if (hay.indexOf(qTokens[i]) === -1) return false;
        }
      }
      return true;
    });
  }

  function filterRekapKeluarRows(rows, f) {
    f = f || _rekapFilter;
    const qTokens = String(f.q || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    return rows.filter(function (r) {
      const tgl = String(r.Tanggal_Keluar || '').slice(0, 10);
      if (f.from && tgl && tgl < f.from) return false;
      if (f.to && tgl && tgl > f.to) return false;
      if (f.line && !sameKey(r.Tujuan_Produksi, f.line)) return false;
      if (f.po && !sameKey(r.No_PO_Internal, f.po)) return false;
      if (qTokens.length) {
        const hay = [
          r.No_Slip_Keluar, tgl, r.Tujuan_Produksi, r.Nama_Peminta, r.Nama_Penyiap,
          r.Kode_Lokator_Asal, r.No_PO_Internal, r.Kode_Barang, r.Brand, r.Deskripsi,
          r.Ukuran, r.Warna, r.Catatan
        ].join(' ').toLowerCase();
        for (let i = 0; i < qTokens.length; i++) {
          if (hay.indexOf(qTokens[i]) === -1) return false;
        }
      }
      return true;
    });
  }

  function buildRekapMasukSheets(rows, canPrice) {
    const detail = rows.map(function (r, idx) {
      const obj = {
        No: idx + 1,
        Tanggal_Masuk: r.Tanggal_Bongkar,
        No_Terima: r.No_Terima,
        No_Packinglist: r.No_Packinglist,
        No_Kontainer: r.No_Kontainer || '-',
        Sumber: r.Sumber,
        Supplier: r.Supplier || '-',
        PO_Internal: r.No_PO_Internal || '-',
        Lokator_Tujuan: r.Kode_Lokator_Tujuan,
        Kode_Barang: r.Kode_Barang,
        Brand: r.Brand,
        Deskripsi: r.Deskripsi,
        Nama_Mandarin: r.Nama_Mandarin || '',
        Ukuran: r.Ukuran,
        Warna: r.Warna,
        Remark: r.Remark,
        Qty_Masuk: Number(r.Qty_Aktual || 0),
        Satuan: r.Satuan
      };
      if (canPrice) {
        obj.Harga_Satuan = Number(r.Harga_Satuan || 0);
        obj.Total_Nilai = Number(r.Total_Nilai || 0);
      }
      obj.Petugas_Validasi = r.Petugas_Validasi;
      obj.Catatan = r.Catatan;
      return obj;
    });

    const byPo = {};
    rows.forEach(function (r) {
      const k = (r.No_PO_Internal || '(Tanpa PO)') + '|' + (r.Satuan || '');
      if (!byPo[k]) byPo[k] = { PO_Internal: r.No_PO_Internal || '(Tanpa PO)', Sumber: r.Sumber, Jumlah_Transaksi: 0, Total_Qty_Masuk: 0, Satuan: r.Satuan || '-', Total_Nilai: 0 };
      byPo[k].Jumlah_Transaksi++;
      byPo[k].Total_Qty_Masuk += Number(r.Qty_Aktual || 0);
      byPo[k].Total_Nilai += Number(r.Total_Nilai || 0);
    });
    const summary = Object.keys(byPo).map(function (k, idx) {
      const o = byPo[k];
      const row = { No: idx + 1, PO_Internal: o.PO_Internal, Sumber: o.Sumber, Jumlah_Transaksi: o.Jumlah_Transaksi, Total_Qty_Masuk: o.Total_Qty_Masuk, Satuan: o.Satuan };
      if (canPrice) row.Total_Nilai = o.Total_Nilai;
      return row;
    });

    return [
      { name: 'Rekap_Barang_Masuk', rows: detail },
      { name: 'Ringkasan_Per_PO', rows: summary.length ? summary : [{ Info: 'Tidak ada data ringkasan' }] }
    ];
  }

  function buildRekapKeluarSheets(rows) {
    const detail = rows.map(function (r, idx) {
      return {
        No: idx + 1,
        Tanggal_Keluar: String(r.Tanggal_Keluar || '').slice(0, 10),
        No_Slip_Keluar: r.No_Slip_Keluar || '-',
        Tujuan_Produksi: r.Tujuan_Produksi || '-',
        Nama_Peminta: r.Nama_Peminta || '-',
        Nama_Penyiap: r.Nama_Penyiap || '-',
        Lokator_Asal: r.Kode_Lokator_Asal || '-',
        PO_Internal: r.No_PO_Internal || '-',
        Kode_Barang: r.Kode_Barang || '-',
        Brand: r.Brand || '-',
        Deskripsi: r.Deskripsi || '-',
        Ukuran: r.Ukuran || '-',
        Warna: r.Warna || '-',
        Qty_Keluar: Number(r.Qty_Keluar || 0),
        Satuan: r.Satuan || '-',
        Catatan: r.Catatan || ''
      };
    });

    const byLine = {};
    rows.forEach(function (r) {
      const ln = r.Tujuan_Produksi || 'Lainnya';
      const sat = r.Satuan || '-';
      const k = ln + '|' + sat;
      if (!byLine[k]) byLine[k] = { Tujuan_Produksi: ln, Jumlah_Item_Keluar: 0, Total_Qty_Keluar: 0, Satuan: sat };
      byLine[k].Jumlah_Item_Keluar++;
      byLine[k].Total_Qty_Keluar += Number(r.Qty_Keluar || 0);
    });
    const summary = Object.keys(byLine).map(function (k, idx) {
      const o = byLine[k];
      return { No: idx + 1, Tujuan_Produksi: o.Tujuan_Produksi, Jumlah_Item_Keluar: o.Jumlah_Item_Keluar, Total_Qty_Keluar: o.Total_Qty_Keluar, Satuan: o.Satuan };
    });

    return [
      { name: 'Rekap_Barang_Keluar', rows: detail },
      { name: 'Ringkasan_Per_Line', rows: summary.length ? summary : [{ Info: 'Tidak ada data ringkasan' }] }
    ];
  }

  function renderReportsView(preset) {
    if (preset && preset.type) _selectedType = preset.type;
    if (preset && preset.docKey !== undefined) _selectedDocKey = String(preset.docKey);
    _lastIssuedMeta = null;

    const st = global.WMSApp.state;
    const isExec = st.user && (st.user.role === 'Owner' || st.user.role === 'Manager');
    const types = [
      { id: 'rekap_masuk', tplId: 'TPL-RCV-PL', icon: 'move_to_inbox', label: 'Rekap Barang Masuk (Excel / PDF)' },
      { id: 'rekap_keluar', tplId: 'TPL-OUT-PROD', icon: 'outbox', label: 'Rekap Barang Keluar (Excel / PDF)' },
      { id: 'packinglist', tplId: 'TPL-RCV-PL', icon: 'inventory', label: 'Report Penerimaan per Packinglist' },
      { id: 'outbound', tplId: 'TPL-OUT-PROD', icon: 'local_shipping', label: 'Report Pengeluaran per Slip' },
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

  function setRekapFilter(k, val) {
    _rekapFilter[k] = val;
    _lastIssuedMeta = null;
    renderA4Sheet();
  }

  function setRekapRange(preset) {
    const now = new Date();
    if (preset === 'today') {
      const t = isoDate(now);
      _rekapFilter.from = t;
      _rekapFilter.to = t;
    } else if (preset === '7d') {
      const d7 = new Date(now.getTime() - 6 * 86400000);
      _rekapFilter.from = isoDate(d7);
      _rekapFilter.to = isoDate(now);
    } else if (preset === 'month') {
      const m1 = new Date(now.getFullYear(), now.getMonth(), 1);
      _rekapFilter.from = isoDate(m1);
      _rekapFilter.to = isoDate(now);
    } else {
      _rekapFilter.from = '';
      _rekapFilter.to = '';
    }
    _lastIssuedMeta = null;
    renderFilterControl();
    renderA4Sheet();
  }

  function resetRekapFilter() {
    _rekapFilter = { from: '', to: '', sumber: '', line: '', po: '', q: '' };
    _lastIssuedMeta = null;
    renderFilterControl();
    renderA4Sheet();
  }

  function renderFilterControl() {
    const st = global.WMSApp.state;
    const box = document.getElementById('deFilterBox');
    if (!box) return;

    if (_selectedType === 'rekap_masuk') {
      const all = getEnrichedMasukRows();
      const pos = Array.from(new Set(all.map(function (r) { return r.No_PO_Internal; }))).filter(Boolean).sort();
      box.innerHTML = `
        <div class="space-y-2.5">
          <div class="flex flex-wrap gap-1">
            <button type="button" onclick="DocEngineUI.setRekapRange('today')" class="px-2 py-1 rounded-md border border-border-structural bg-slate-50 hover:bg-orange-50 text-[10px] font-bold">Hari Ini</button>
            <button type="button" onclick="DocEngineUI.setRekapRange('7d')" class="px-2 py-1 rounded-md border border-border-structural bg-slate-50 hover:bg-orange-50 text-[10px] font-bold">7 Hari</button>
            <button type="button" onclick="DocEngineUI.setRekapRange('month')" class="px-2 py-1 rounded-md border border-border-structural bg-slate-50 hover:bg-orange-50 text-[10px] font-bold">Bulan Ini</button>
            <button type="button" onclick="DocEngineUI.setRekapRange('all')" class="px-2 py-1 rounded-md border border-border-structural bg-slate-50 hover:bg-orange-50 text-[10px] font-bold">Semua</button>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="block text-[10px] font-bold text-on-surface-variant mb-0.5">Dari Tanggal</label>
              <input type="date" value="${esc(_rekapFilter.from)}" onchange="DocEngineUI.setRekapFilter('from',this.value)" class="w-full h-9 rounded-lg border-border-structural font-mono-data text-[11px]" />
            </div>
            <div>
              <label class="block text-[10px] font-bold text-on-surface-variant mb-0.5">Sampai Tanggal</label>
              <input type="date" value="${esc(_rekapFilter.to)}" onchange="DocEngineUI.setRekapFilter('to',this.value)" class="w-full h-9 rounded-lg border-border-structural font-mono-data text-[11px]" />
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="block text-[10px] font-bold text-on-surface-variant mb-0.5">Sumber</label>
              <select onchange="DocEngineUI.setRekapFilter('sumber',this.value)" class="w-full h-9 rounded-lg border-border-structural text-xs">
                <option value="" ${!_rekapFilter.sumber ? 'selected' : ''}>Semua Sumber</option>
                <option value="Lokal" ${_rekapFilter.sumber === 'Lokal' ? 'selected' : ''}>Lokal</option>
                <option value="Import" ${_rekapFilter.sumber === 'Import' ? 'selected' : ''}>Import</option>
              </select>
            </div>
            <div>
              <label class="block text-[10px] font-bold text-on-surface-variant mb-0.5">PO Internal</label>
              <select onchange="DocEngineUI.setRekapFilter('po',this.value)" class="w-full h-9 rounded-lg border-border-structural font-mono-data text-[11px]">
                <option value="">Semua PO</option>
                ${pos.map(function (p) { return `<option value="${esc(p)}" ${sameKey(_rekapFilter.po, p) ? 'selected' : ''}>${esc(p)}</option>`; }).join('')}
              </select>
            </div>
          </div>
          <div>
            <label class="block text-[10px] font-bold text-on-surface-variant mb-0.5">Cari Material / Warna / Lokator / PL</label>
            <input type="text" value="${esc(_rekapFilter.q)}" oninput="DocEngineUI.setRekapFilter('q',this.value)" placeholder="Ketik warna, kode, lokator, supplier..." class="w-full h-9 rounded-lg border-border-structural text-xs" />
          </div>
          <button type="button" onclick="DocEngineUI.resetRekapFilter()" class="text-[11px] font-bold text-secondary-container hover:underline">Reset Filter Rekap</button>
        </div>`;
      return;
    }

    if (_selectedType === 'rekap_keluar') {
      const all = (st.transaksi && st.transaksi.keluar) || [];
      const lines = (st.masters && st.masters.produksi) || [];
      const pos = Array.from(new Set(all.map(function (r) { return String(r.No_PO_Internal || ''); }))).filter(Boolean).sort();
      box.innerHTML = `
        <div class="space-y-2.5">
          <div class="flex flex-wrap gap-1">
            <button type="button" onclick="DocEngineUI.setRekapRange('today')" class="px-2 py-1 rounded-md border border-border-structural bg-slate-50 hover:bg-orange-50 text-[10px] font-bold">Hari Ini</button>
            <button type="button" onclick="DocEngineUI.setRekapRange('7d')" class="px-2 py-1 rounded-md border border-border-structural bg-slate-50 hover:bg-orange-50 text-[10px] font-bold">7 Hari</button>
            <button type="button" onclick="DocEngineUI.setRekapRange('month')" class="px-2 py-1 rounded-md border border-border-structural bg-slate-50 hover:bg-orange-50 text-[10px] font-bold">Bulan Ini</button>
            <button type="button" onclick="DocEngineUI.setRekapRange('all')" class="px-2 py-1 rounded-md border border-border-structural bg-slate-50 hover:bg-orange-50 text-[10px] font-bold">Semua</button>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="block text-[10px] font-bold text-on-surface-variant mb-0.5">Dari Tanggal</label>
              <input type="date" value="${esc(_rekapFilter.from)}" onchange="DocEngineUI.setRekapFilter('from',this.value)" class="w-full h-9 rounded-lg border-border-structural font-mono-data text-[11px]" />
            </div>
            <div>
              <label class="block text-[10px] font-bold text-on-surface-variant mb-0.5">Sampai Tanggal</label>
              <input type="date" value="${esc(_rekapFilter.to)}" onchange="DocEngineUI.setRekapFilter('to',this.value)" class="w-full h-9 rounded-lg border-border-structural font-mono-data text-[11px]" />
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="block text-[10px] font-bold text-on-surface-variant mb-0.5">Unit Produksi</label>
              <select onchange="DocEngineUI.setRekapFilter('line',this.value)" class="w-full h-9 rounded-lg border-border-structural text-xs">
                <option value="">Semua 11 Line</option>
                ${lines.map(function (l) { return `<option value="${esc(l.Nama_Line)}" ${sameKey(_rekapFilter.line, l.Nama_Line) ? 'selected' : ''}>${esc(l.Nama_Line)}</option>`; }).join('')}
              </select>
            </div>
            <div>
              <label class="block text-[10px] font-bold text-on-surface-variant mb-0.5">PO Internal</label>
              <select onchange="DocEngineUI.setRekapFilter('po',this.value)" class="w-full h-9 rounded-lg border-border-structural font-mono-data text-[11px]">
                <option value="">Semua PO</option>
                ${pos.map(function (p) { return `<option value="${esc(p)}" ${sameKey(_rekapFilter.po, p) ? 'selected' : ''}>${esc(p)}</option>`; }).join('')}
              </select>
            </div>
          </div>
          <div>
            <label class="block text-[10px] font-bold text-on-surface-variant mb-0.5">Cari Material / Warna / Peminta / Slip</label>
            <input type="text" value="${esc(_rekapFilter.q)}" oninput="DocEngineUI.setRekapFilter('q',this.value)" placeholder="Ketik warna, kode, lokator, peminta..." class="w-full h-9 rounded-lg border-border-structural text-xs" />
          </div>
          <button type="button" onclick="DocEngineUI.resetRekapFilter()" class="text-[11px] font-bold text-secondary-container hover:underline">Reset Filter Rekap</button>
        </div>`;
      return;
    }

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

    if (_selectedType === 'rekap_masuk') {
      const all = getEnrichedMasukRows();
      const rows = filterRekapMasukRows(all, _rekapFilter);
      const totQty = rows.reduce(function (a, b) { return a + Number(b.Qty_Aktual || 0); }, 0);
      const totVal = rows.reduce(function (a, b) { return a + Number(b.Total_Nilai || 0); }, 0);
      const periode = (_rekapFilter.from || _rekapFilter.to) ? ((_rekapFilter.from || 'Awal') + ' s/d ' + (_rekapFilter.to || 'Sekarang')) : 'Semua Tanggal';
      const sheets = buildRekapMasukSheets(rows, canPrice);
      return {
        tplId: 'TPL-RCV-PL',
        title: 'REKAPITULASI BARANG MASUK GUDANG MATERIAL',
        company: company, address: address,
        meta: [
          ['Periode Masuk', periode],
          ['Filter Sumber / PO', (_rekapFilter.sumber || 'Semua') + ' / ' + (_rekapFilter.po || 'Semua PO')],
          ['Total Transaksi / Qty', rows.length + ' baris / ' + num(totQty)],
          ['Total Nilai Masuk', canPrice ? rp(totVal) : '(Khusus Manager/Owner)']
        ],
        columns: canPrice
          ? ['No', 'Tanggal', 'No. Terima / PL', 'Sumber & Supplier', 'PO & Lokator', 'Kode / Deskripsi / Uk / Warna', 'Qty Masuk', 'Nilai']
          : ['No', 'Tanggal', 'No. Terima / PL', 'Sumber & Supplier', 'PO & Lokator', 'Kode / Deskripsi / Uk / Warna', 'Qty Masuk'],
        rows: rows.slice(0, 200).map(function (r, i) {
          const base = [
            i + 1,
            r.Tanggal_Bongkar,
            r.No_Terima + ' / ' + r.No_Packinglist,
            r.Sumber + (r.Supplier ? ' — ' + r.Supplier : ''),
            (r.No_PO_Internal || '-') + ' → ' + r.Kode_Lokator_Tujuan,
            r.Kode_Barang + ' • ' + r.Brand + ' ' + r.Deskripsi + ' (' + r.Ukuran + '/' + r.Warna + ')',
            num(r.Qty_Aktual) + ' ' + r.Satuan
          ];
          if (canPrice) base.push(rp(r.Total_Nilai));
          return base;
        }),
        exportSheets: sheets,
        exportRows: sheets[0].rows,
        exportName: 'Rekap_Barang_Masuk_' + ((_rekapFilter.from && _rekapFilter.to) ? (_rekapFilter.from + '_sd_' + _rekapFilter.to) : isoDate()),
        footerNote: 'Total Baris: ' + rows.length + ' | Total Qty Masuk: ' + num(totQty) + (canPrice ? ' | Total Nilai: ' + rp(totVal) : '') + (rows.length > 200 ? ' (Pratinjau 200 baris pertama; file Excel memuat seluruh ' + rows.length + ' baris)' : ''),
        signers: ['Admin Gudang', 'Manager Gudang', 'Owner']
      };
    }

    if (_selectedType === 'rekap_keluar') {
      const all = (st.transaksi && st.transaksi.keluar) || [];
      const rows = filterRekapKeluarRows(all, _rekapFilter);
      const totQty = rows.reduce(function (a, b) { return a + Number(b.Qty_Keluar || 0); }, 0);
      const periode = (_rekapFilter.from || _rekapFilter.to) ? ((_rekapFilter.from || 'Awal') + ' s/d ' + (_rekapFilter.to || 'Sekarang')) : 'Semua Tanggal';
      const sheets = buildRekapKeluarSheets(rows);
      return {
        tplId: 'TPL-OUT-PROD',
        title: 'REKAPITULASI BARANG KELUAR KE PRODUKSI',
        company: company, address: address,
        meta: [
          ['Periode Keluar', periode],
          ['Unit Produksi / PO', (_rekapFilter.line || 'Semua 11 Line') + ' / ' + (_rekapFilter.po || 'Semua PO')],
          ['Total Baris / Qty Keluar', rows.length + ' baris / ' + num(totQty)],
          ['Dicetak Oleh', (st.user && st.user.nama) || '-']
        ],
        columns: ['No', 'Tanggal', 'No. Slip Keluar', 'Tujuan Produksi', 'Peminta / Penyiap', 'Lokator & PO', 'Kode / Material / Uk / Warna', 'Qty Keluar'],
        rows: rows.slice(0, 200).map(function (r, i) {
          return [
            i + 1,
            String(r.Tanggal_Keluar || '').slice(0, 10),
            r.No_Slip_Keluar,
            r.Tujuan_Produksi,
            (r.Nama_Peminta || '-') + ' / ' + (r.Nama_Penyiap || '-'),
            (r.Kode_Lokator_Asal || '-') + ' • ' + (r.No_PO_Internal || '-'),
            (r.Kode_Barang || '-') + ' — ' + (r.Brand || '') + ' ' + (r.Deskripsi || '') + ' (' + (r.Ukuran || '-') + '/' + (r.Warna || '-') + ')',
            num(r.Qty_Keluar) + ' ' + (r.Satuan || '')
          ];
        }),
        exportSheets: sheets,
        exportRows: sheets[0].rows,
        exportName: 'Rekap_Barang_Keluar_' + ((_rekapFilter.from && _rekapFilter.to) ? (_rekapFilter.from + '_sd_' + _rekapFilter.to) : isoDate()),
        footerNote: 'Total Baris: ' + rows.length + ' | Total Qty Keluar: ' + num(totQty) + (rows.length > 200 ? ' (Pratinjau 200 baris pertama; file Excel memuat seluruh ' + rows.length + ' baris)' : ''),
        signers: ['Staff Gudang', 'Manager Gudang', 'Owner']
      };
    }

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
    if (model.exportSheets && model.exportSheets.length && model.exportSheets[0].rows.length) {
      exportWorkbook(model.exportSheets, model.exportName, fmt);
      return;
    }
    if (!model.exportRows || !model.exportRows.length) {
      global.WMSApp.toast('Tidak ada data untuk diekspor.', 'warning');
      return;
    }
    exportRowsToFile(model.exportRows, model.exportName, fmt);
  }

  function autoFitWorksheetCols(ws, rows) {
    if (!rows || !rows.length) return;
    const keys = Object.keys(rows[0]);
    ws['!cols'] = keys.map(function (k) {
      let maxLen = String(k).length + 2;
      for (let i = 0; i < Math.min(rows.length, 300); i++) {
        const val = rows[i][k];
        const len = String(val === undefined || val === null ? '' : val).length + 2;
        if (len > maxLen) maxLen = len;
      }
      return { wch: Math.min(Math.max(maxLen, 8), 44) };
    });
  }

  function exportWorkbook(sheets, filename, fmt) {
    if (typeof global.XLSX === 'undefined') {
      global.WMSApp.toast('Library SheetJS sedang dimuat, coba sebentar lagi.', 'warning');
      return;
    }
    const wb = global.XLSX.utils.book_new();
    const list = fmt === 'csv' ? sheets.slice(0, 1) : sheets;
    list.forEach(function (sh, idx) {
      const ws = global.XLSX.utils.json_to_sheet(sh.rows || []);
      autoFitWorksheetCols(ws, sh.rows || []);
      const safeName = String(sh.name || ('Sheet' + (idx + 1))).replace(/[\\/?*[\]:]/g, '_').slice(0, 31);
      global.XLSX.utils.book_append_sheet(wb, ws, safeName);
    });
    global.XLSX.writeFile(wb, filename + (fmt === 'csv' ? '.csv' : '.xlsx'));
    global.WMSApp.toast('Berhasil mengunduh ' + filename + '.' + (fmt === 'csv' ? 'csv' : 'xlsx'), 'success');
  }

  function exportRowsToFile(rows, filename, fmt) {
    exportWorkbook([{ name: 'Data', rows: rows }], filename, fmt);
  }

  function exportQuickRekap(kind, fmt, customFilter) {
    const st = global.WMSApp.state;
    const canPrice = st.user && (st.user.role === 'Owner' || st.user.role === 'Manager');
    const f = customFilter || { from: '', to: '', sumber: '', line: '', po: '', q: '' };
    if (kind === 'masuk') {
      const rows = filterRekapMasukRows(getEnrichedMasukRows(), f);
      if (!rows.length) {
        global.WMSApp.toast('Belum ada data barang masuk sesuai filter untuk diunduh.', 'warning');
        return;
      }
      const sheets = buildRekapMasukSheets(rows, canPrice);
      const name = 'Rekap_Barang_Masuk_' + ((f.from && f.to) ? (f.from + '_sd_' + f.to) : isoDate());
      exportWorkbook(sheets, name, fmt || 'xlsx');
    } else if (kind === 'keluar') {
      const rows = filterRekapKeluarRows((st.transaksi && st.transaksi.keluar) || [], f);
      if (!rows.length) {
        global.WMSApp.toast('Belum ada data barang keluar sesuai filter untuk diunduh.', 'warning');
        return;
      }
      const sheets = buildRekapKeluarSheets(rows);
      const name = 'Rekap_Barang_Keluar_' + ((f.from && f.to) ? (f.from + '_sd_' + f.to) : isoDate());
      exportWorkbook(sheets, name, fmt || 'xlsx');
    }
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
    setRekapFilter: setRekapFilter,
    setRekapRange: setRekapRange,
    resetRekapFilter: resetRekapFilter,
    issueAndPrint: issueAndPrint,
    printPreviewOnly: printPreviewOnly,
    exportCurrent: exportCurrent,
    exportWorkbook: exportWorkbook,
    exportRowsToFile: exportRowsToFile,
    exportQuickRekap: exportQuickRekap,
    openTemplateModal: openTemplateModal,
    scanDocsTemplate: scanDocsTemplate,
    saveDocsTemplate: saveDocsTemplate
  };
})(window);
