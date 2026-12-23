/**
 * ============================================================================
 * IMPORTER.JS — Import Saldo Awal Lokator (Excel/CSV) & Migrasi Database GAS
 * ============================================================================
 * 1. Import Data (Excel .xlsx / .csv) untuk lokator eksisting yang sudah terisi
 *    barang + Master Data, dengan Dry-Run Preview & Chunked Batch Upload (250/req).
 * 2. Utilitas Migrasi Database Antar-Spreadsheet (gas-migrasi-database) untuk Owner.
 */
(function (global) {
  'use strict';

  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  const TEMPLATES = {
    saldo_awal: {
      label: 'Saldo Awal Stok per Lokator (Barang Eksisting)',
      cols: ['Kode_Lokator', 'No_PO_Internal', 'No_Packinglist', 'Brand', 'Deskripsi', 'Kode_Barang', 'Ukuran', 'Warna', 'Jumlah_Kemasan', 'Satuan', 'Qty_Saldo', 'Harga_Satuan', 'Mata_Uang'],
      sample: [
        { Kode_Lokator: 'R-A01-01', No_PO_Internal: 'PO-INT-2026-088', No_Packinglist: 'SALDO-AWAL', Brand: 'AEROSTRIDE', Deskripsi: 'Synthetic Leather Matte 1.2mm', Kode_Barang: 'MAT-SYN-0042', Ukuran: '137 CM', Warna: 'Jet Black', Jumlah_Kemasan: 12, Satuan: 'YARD', Qty_Saldo: 250, Harga_Satuan: 42500, Mata_Uang: 'IDR' },
        { Kode_Lokator: 'LOC-REJECT', No_PO_Internal: 'PO-INT-2026-088', No_Packinglist: 'SALDO-AWAL', Brand: 'AEROSTRIDE', Deskripsi: 'Synthetic Leather Matte 1.2mm', Kode_Barang: 'MAT-SYN-0042', Ukuran: '137 CM', Warna: 'Jet Black', Jumlah_Kemasan: 1, Satuan: 'YARD', Qty_Saldo: 12, Harga_Satuan: 42500, Mata_Uang: 'IDR' }
      ],
      required: ['Kode_Lokator', 'Kode_Barang', 'Qty_Saldo']
    },
    lokator: {
      label: 'Master Lokator (Reguler / Scrap / Reject / Allowance)',
      cols: ['Kode_Lokator', 'Nama_Zona', 'Rak_Baris', 'Tipe_Lokator', 'Kapasitas_Catatan'],
      sample: [{ Kode_Lokator: 'R-D01-01', Nama_Zona: 'Zona D', Rak_Baris: 'Rak D Baris 1', Tipe_Lokator: 'Reguler', Kapasitas_Catatan: 'Karton Aksesoris' }],
      required: ['Kode_Lokator', 'Tipe_Lokator']
    },
    material: {
      label: 'Master Material / Kode Barang',
      cols: ['Kode_Barang', 'Brand', 'Deskripsi', 'Ukuran', 'Warna', 'Satuan', 'Barcode_SKU'],
      sample: [{ Kode_Barang: 'MAT-NEW-001', Brand: 'AEROSTRIDE', Deskripsi: 'EVA Phylon Midsole Sheet', Ukuran: '100x200 CM', Warna: 'White', Satuan: 'SHEET', Barcode_SKU: 'MAT-NEW-001' }],
      required: ['Kode_Barang', 'Deskripsi']
    },
    supplier: {
      label: 'Master Supplier (Lokal / Import)',
      cols: ['Supplier_ID', 'Nama_Supplier', 'Kategori', 'Mata_Uang', 'PIC', 'Kontak', 'Alamat'],
      sample: [{ Supplier_ID: 'SUP-010', Nama_Supplier: 'PT Bahan Utama Mandiri', Kategori: 'Lokal', Mata_Uang: 'IDR', PIC: 'Bapak Agus', Kontak: '081234567890', Alamat: 'Bandung' }],
      required: ['Nama_Supplier', 'Kategori']
    },
    po: {
      label: 'Master PO Internal',
      cols: ['No_PO_Internal', 'Tanggal_PO', 'Brand', 'Customer_Style', 'Keterangan'],
      sample: [{ No_PO_Internal: 'PO-INT-2026-105', Tanggal_PO: new Date().toISOString().slice(0, 10), Brand: 'VELOCITA', Customer_Style: 'COURT-V3', Keterangan: 'Order Q1' }],
      required: ['No_PO_Internal', 'Brand']
    }
  };

  let _target = 'saldo_awal';
  let _parsedRows = [];
  let _validRows = [];
  let _activeTab = 'excel'; // excel | migrasi

  function renderImportView() {
    const isOwner = global.WMSApp.state.user && global.WMSApp.state.user.role === 'Owner';
    const html = `
      <div class="wms-view-enter space-y-5">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex gap-2 bg-slate-200 p-1 rounded-xl">
            <button onclick="WMSImporter.setTab('excel')" class="h-10 px-4 rounded-lg text-xs font-bold ${_activeTab === 'excel' ? 'bg-primary-container text-white' : 'text-on-surface-variant'}">Import Excel / CSV (Saldo Awal &amp; Master)</button>
            ${isOwner ? `<button onclick="WMSImporter.setTab('migrasi')" class="h-10 px-4 rounded-lg text-xs font-bold ${_activeTab === 'migrasi' ? 'bg-primary-container text-white' : 'text-on-surface-variant'}">Migrasi Antar-Spreadsheet (Owner)</button>` : ''}
          </div>
        </div>

        <div id="importerBody"></div>
      </div>
    `;
    document.getElementById('mainContent').innerHTML = html;
    if (_activeTab === 'migrasi' && isOwner) renderMigrasiPanel();
    else renderExcelWizard();
  }

  function setTab(t) {
    _activeTab = t;
    renderImportView();
  }

  function renderExcelWizard() {
    const tpl = TEMPLATES[_target];
    const box = document.getElementById('importerBody');
    box.innerHTML = `
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <!-- Langkah 1 & 2 -->
        <div class="lg:col-span-5 space-y-4">
          <div class="wms-card p-5 space-y-3">
            <div class="flex items-center gap-2">
              <span class="w-6 h-6 rounded-full bg-secondary-container text-white font-bold text-xs flex items-center justify-center">1</span>
              <h2 class="text-sm font-bold text-on-surface">Pilih Target &amp; Unduh Template</h2>
            </div>
            <select id="impTargetSel" onchange="WMSImporter.changeTarget(this.value)" class="w-full h-11 rounded-lg border-border-structural text-xs font-semibold">
              ${Object.keys(TEMPLATES).map(function (k) {
                return `<option value="${k}" ${k === _target ? 'selected' : ''}>${TEMPLATES[k].label}</option>`;
              }).join('')}
            </select>
            <div class="grid grid-cols-2 gap-2">
              <button onclick="WMSImporter.downloadTemplate('xlsx')" class="h-10 rounded-lg border border-emerald-600 text-emerald-700 hover:bg-emerald-50 font-bold text-xs flex items-center justify-center gap-1.5">
                <span class="material-symbols-outlined text-[17px]">download</span>Template .xlsx
              </button>
              <button onclick="WMSImporter.downloadTemplate('csv')" class="h-10 rounded-lg border border-border-structural text-on-surface hover:bg-slate-50 font-bold text-xs flex items-center justify-center gap-1.5">
                <span class="material-symbols-outlined text-[17px]">download</span>Template .csv
              </button>
            </div>
            <div class="p-3 rounded-lg bg-slate-50 border border-border-table text-[11px]">
              <div class="font-bold text-on-surface mb-1">Kolom Wajib (${tpl.required.join(', ')}):</div>
              <div class="font-mono-data text-on-surface-variant break-all">${tpl.cols.join(', ')}</div>
            </div>
          </div>

          <div class="wms-card p-5 space-y-3">
            <div class="flex items-center gap-2">
              <span class="w-6 h-6 rounded-full bg-secondary-container text-white font-bold text-xs flex items-center justify-center">2</span>
              <h2 class="text-sm font-bold text-on-surface">Unggah File Excel / CSV</h2>
            </div>
            <label class="block border-2 border-dashed border-border-structural hover:border-secondary-container hover:bg-orange-50/40 rounded-xl p-6 text-center cursor-pointer transition-colors">
              <span class="material-symbols-outlined text-[36px] text-secondary-container">upload_file</span>
              <div class="text-xs font-bold text-on-surface mt-1">Klik untuk memilih file .xlsx atau .csv</div>
              <div class="text-[11px] text-on-surface-variant mt-0.5">Diproses cepat di browser (Dry-Run validasi sebelum masuk database)</div>
              <input id="impFileInput" type="file" accept=".xlsx,.xls,.csv" onchange="WMSImporter.handleFile(this)" class="hidden" />
            </label>
          </div>
        </div>

        <!-- Langkah 3: Dry-Run Preview & Batch Progress -->
        <div class="lg:col-span-7">
          <div class="wms-card p-5 space-y-4">
            <div class="flex items-center justify-between flex-wrap gap-2">
              <div class="flex items-center gap-2">
                <span class="w-6 h-6 rounded-full bg-primary-container text-white font-bold text-xs flex items-center justify-center">3</span>
                <h2 class="text-sm font-bold text-on-surface">Pratinjau Validasi Dry-Run &amp; Eksekusi Batch</h2>
              </div>
              <div id="impSummaryPills" class="flex flex-wrap gap-1.5 text-[11px]"></div>
            </div>

            <div id="impProgressWrap" class="hidden space-y-1">
              <div class="flex justify-between text-xs font-mono-data font-bold">
                <span id="impProgressText">Mengimpor batch...</span>
                <span id="impProgressPct">0%</span>
              </div>
              <div class="w-full h-3 bg-slate-200 rounded-full overflow-hidden">
                <div id="impProgressBar" class="h-full bg-semantic-emerald transition-all duration-200" style="width:0%"></div>
              </div>
            </div>

            <div id="impPreviewTableWrap" class="overflow-x-auto max-h-[380px] border border-border-table rounded-lg">
              <div class="p-8 text-center text-xs text-slate-400">Belum ada file diunggah. Unggah file Excel/CSV untuk melihat pratinjau validasi.</div>
            </div>

            <div class="flex justify-end gap-2">
              <button onclick="WMSImporter.reset()" class="h-10 px-4 rounded-lg border border-border-structural text-xs font-bold">Reset</button>
              <button id="btnExecImport" disabled onclick="WMSImporter.executeBatch()" class="h-10 px-5 rounded-lg bg-secondary-container disabled:opacity-40 hover:bg-safety-orange-hover text-white font-bold text-xs flex items-center gap-1.5">
                <span class="material-symbols-outlined text-[18px]">cloud_upload</span>
                <span>Eksekusi Import Data Valid</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function changeTarget(t) {
    _target = t;
    _parsedRows = [];
    _validRows = [];
    renderExcelWizard();
  }

  function downloadTemplate(fmt) {
    const tpl = TEMPLATES[_target];
    global.DocEngineUI.exportRowsToFile(tpl.sample, 'Template_WMS_' + _target, fmt);
  }

  function handleFile(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    if (typeof global.XLSX === 'undefined') {
      global.WMSApp.toast('Library SheetJS belum siap.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = function (e) {
      try {
        const wb = global.XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = global.XLSX.utils.sheet_to_json(ws, { defval: '' });
        validateDryRun(rows);
      } catch (err) {
        global.WMSApp.toast('Gagal membaca file Excel/CSV: ' + err.message, 'error');
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function validateDryRun(rows) {
    const tpl = TEMPLATES[_target];
    const lokSet = new Set((global.WMSApp.state.masters.lokator || []).map(function (l) { return String(l.Kode_Lokator).toUpperCase(); }));
    _parsedRows = [];
    _validRows = [];
    let warnCount = 0, errCount = 0;

    rows.forEach(function (r, idx) {
      const missing = tpl.required.filter(function (k) { return String(r[k] === undefined ? '' : r[k]).trim() === ''; });
      let status = 'VALID';
      let msg = 'Siap impor';
      if (missing.length) {
        status = 'ERROR';
        msg = 'Kolom wajib kosong: ' + missing.join(', ');
        errCount++;
      } else if (_target === 'saldo_awal' && Number(r.Qty_Saldo) < 0) {
        status = 'ERROR';
        msg = 'Qty_Saldo tidak boleh negatif';
        errCount++;
      } else if (_target === 'saldo_awal' && r.Jumlah_Kemasan !== '' && Number(r.Jumlah_Kemasan) < 0) {
        status = 'ERROR';
        msg = 'Jumlah_Kemasan tidak boleh negatif';
        errCount++;
      } else if (_target === 'saldo_awal' && !lokSet.has(String(r.Kode_Lokator).trim().toUpperCase())) {
        status = 'WARNING';
        msg = 'Lokator baru akan otomatis dibuat di Master_Lokator';
        warnCount++;
        _validRows.push(r);
      } else {
        _validRows.push(r);
      }
      _parsedRows.push({ rowNum: idx + 2, status: status, msg: msg, data: r });
    });

    document.getElementById('impSummaryPills').innerHTML = `
      <span class="px-2.5 py-1 rounded-full bg-primary-container text-white font-bold">Total: ${_parsedRows.length}</span>
      <span class="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-bold">Valid: ${_validRows.length - warnCount}</span>
      <span class="px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 font-bold">Auto-Master: ${warnCount}</span>
      <span class="px-2.5 py-1 rounded-full bg-red-100 text-red-800 font-bold">Error: ${errCount}</span>
    `;

    const showCols = _target === 'saldo_awal'
      ? ['Kode_Lokator', 'No_PO_Internal', 'Kode_Barang', 'Brand', 'Jumlah_Kemasan', 'Qty_Saldo']
      : tpl.cols.slice(0, 6);
    document.getElementById('impPreviewTableWrap').innerHTML = `
      <table class="wms-table w-full text-left text-xs">
        <thead>
          <tr>
            <th class="px-2.5 py-2">Baris</th>
            <th class="px-2.5 py-2">Status</th>
            ${showCols.map(function (c) { return '<th class="px-2.5 py-2">' + esc(c) + '</th>'; }).join('')}
            <th class="px-2.5 py-2">Catatan Validasi</th>
          </tr>
        </thead>
        <tbody>
          ${_parsedRows.slice(0, 100).map(function (item) {
            const pill = item.status === 'ERROR' ? 'bg-red-100 text-red-800' : (item.status === 'WARNING' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800');
            return `<tr class="${item.status === 'ERROR' ? 'bg-red-50/70' : ''}">
              <td class="px-2.5 py-2 font-mono-data">${item.rowNum}</td>
              <td class="px-2.5 py-2"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${pill}">${item.status}</span></td>
              ${showCols.map(function (c) { return '<td class="px-2.5 py-2 font-mono-data text-[11px]">' + esc(item.data[c]) + '</td>'; }).join('')}
              <td class="px-2.5 py-2 text-[11px]">${esc(item.msg)}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    `;

    const btn = document.getElementById('btnExecImport');
    btn.disabled = _validRows.length === 0;
    btn.querySelector('span:last-child').textContent = 'Eksekusi Import (' + _validRows.length + ' Baris Valid)';
  }

  async function executeBatch() {
    if (!_validRows.length) return;
    const CHUNK = 250;
    const wrap = document.getElementById('impProgressWrap');
    const bar = document.getElementById('impProgressBar');
    const txt = document.getElementById('impProgressText');
    const pct = document.getElementById('impProgressPct');
    const btn = document.getElementById('btnExecImport');
    wrap.classList.remove('hidden');
    btn.disabled = true;

    let done = 0, insTotal = 0, updTotal = 0;
    for (let i = 0; i < _validRows.length; i += CHUNK) {
      const slice = _validRows.slice(i, i + CHUNK);
      txt.textContent = 'Mengimpor baris ' + (i + 1) + '–' + Math.min(i + CHUNK, _validRows.length) + ' dari ' + _validRows.length + '...';
      const res = await global.WMSApi.call('import.batch', { target: _target, rows: slice });
      if (!res.success) {
        global.WMSApp.toast('Gagal pada batch: ' + res.message, 'error');
        btn.disabled = false;
        return;
      }
      insTotal += (res.data && res.data.inserted) || 0;
      updTotal += (res.data && res.data.updated) || 0;
      done += slice.length;
      const p = Math.round((done / _validRows.length) * 100);
      bar.style.width = p + '%';
      pct.textContent = p + '%';
    }

    global.WMSApp.toast('Import selesai! Baru: ' + insTotal + ', Diperbarui: ' + updTotal, 'success');
    await global.WMSApp.refreshData(true);
    reset();
  }

  function reset() {
    _parsedRows = [];
    _validRows = [];
    renderExcelWizard();
  }

  // --------------------------------------------------------------------------
  // PANEL MIGRASI DATABASE ANTAR-SPREADSHEET (gas-migrasi-database — OWNER)
  // --------------------------------------------------------------------------
  function renderMigrasiPanel() {
    const box = document.getElementById('importerBody');
    box.innerHTML = `
      <div class="wms-card p-5 space-y-4 max-w-4xl">
        <div class="flex items-start gap-3 p-3.5 rounded-lg bg-sky-50 border border-sky-200 text-xs text-sky-900">
          <span class="material-symbols-outlined text-semantic-steel-blue">sync_alt</span>
          <div>
            <div class="font-bold">Migrasi &amp; Delta-Sync Antar-Spreadsheet GAS (Aman &amp; Idempoten)</div>
            <p class="mt-0.5">Spreadsheet lama <strong>hanya dibaca (read-only)</strong> dan tidak pernah disentuh. Gunakan <strong>Pindai Dry-Run</strong> terlebih dahulu untuk melihat simulasi jumlah baris baru/diperbarui sebelum eksekusi cutover.</p>
          </div>
        </div>
        <div>
          <label class="block text-xs font-bold mb-1.5">URL atau ID Spreadsheet Database LAMA</label>
          <input id="migSourceInput" type="text" placeholder="https://docs.google.com/spreadsheets/d/1AbCdEf.../edit atau ID saja" class="w-full h-11 rounded-lg border-border-structural font-mono-data text-xs" />
        </div>
        <div class="flex flex-wrap gap-2">
          <button onclick="WMSImporter.runMigration(true)" class="h-11 px-5 rounded-lg border-2 border-primary-container text-primary-container font-bold text-xs flex items-center gap-1.5">
            <span class="material-symbols-outlined text-[18px]">troubleshoot</span>Pindai Dry-Run (Simulasi Aman)
          </button>
          <button onclick="WMSImporter.runMigration(false)" class="h-11 px-5 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs flex items-center gap-1.5">
            <span class="material-symbols-outlined text-[18px]">published_with_changes</span>Eksekusi Delta-Sync / Cutover
          </button>
        </div>
        <div id="migResultBox"></div>
      </div>
    `;
  }

  async function runMigration(dryRun) {
    const src = (document.getElementById('migSourceInput').value || '').trim();
    if (!src) { global.WMSApp.toast('Masukkan ID atau URL Spreadsheet lama.', 'warning'); return; }
    if (!dryRun && !confirm('Jalankan eksekusi Delta-Sync nyata dari Spreadsheet lama ke database baru?')) return;
    const res = await global.WMSApi.call(dryRun ? 'migrasi.pindai' : 'migrasi.eksekusi', { sourceIdOrUrl: src });
    const box = document.getElementById('migResultBox');
    if (!res.success) {
      global.WMSApp.toast(res.message, 'error');
      return;
    }
    const d = res.data;
    box.innerHTML = `
      <div class="mt-3 p-4 rounded-xl border border-border-structural bg-slate-50 space-y-3">
        <div class="flex items-center justify-between">
          <div class="text-xs font-bold">${d.dryRun ? 'HASIL PINDAI DRY-RUN' : 'HASIL EKSEKUSI DELTA-SYNC'} — ${esc(d.sourceName)}</div>
          <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold ${d.dryRun ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}">+${d.totals.inserted} Baru • ${d.totals.updated} Update</span>
        </div>
        <table class="wms-table w-full text-left text-xs bg-white rounded-lg overflow-hidden">
          <thead><tr><th class="px-3 py-2">Sheet</th><th class="px-3 py-2">Baris Sumber</th><th class="px-3 py-2">Baru</th><th class="px-3 py-2">Update</th><th class="px-3 py-2">Lewati</th></tr></thead>
          <tbody>
            ${(d.summary || []).map(function (s) {
              return `<tr><td class="px-3 py-2 font-mono-data font-bold">${esc(s.sheet)}</td><td class="px-3 py-2 font-mono-data">${s.sourceCount}</td><td class="px-3 py-2 font-mono-data text-emerald-700 font-bold">+${s.inserted}</td><td class="px-3 py-2 font-mono-data text-sky-700">${s.updated}</td><td class="px-3 py-2 font-mono-data text-slate-400">${s.skipped}</td></tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
    global.WMSApp.toast(res.message, 'success');
    if (!dryRun) await global.WMSApp.refreshData(true);
  }

  global.WMSImporter = {
    render: renderImportView,
    setTab: setTab,
    changeTarget: changeTarget,
    downloadTemplate: downloadTemplate,
    handleFile: handleFile,
    executeBatch: executeBatch,
    reset: reset,
    runMigration: runMigration
  };
})(window);
