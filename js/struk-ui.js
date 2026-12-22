/**
 * ============================================================================
 * STRUK-UI.JS — Dialog Pratinjau Cetak Barcode/Label & Editor Template Owner
 * ============================================================================
 */
(function (global) {
  'use strict';

  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function dataLabelLot(lot) {
    const company = (global.WMSApp && global.WMSApp.state.settings.COMPANY_NAME) || 'WMS GUDANG MATERIAL';
    return {
      TOKO_NAMA: company,
      ID_STOK: lot.ID_Stok,
      KODE_LOKATOR: lot.Kode_Lokator,
      TIPE_LOKATOR: lot.Tipe_Lokator || 'Reguler',
      NO_PO_INTERNAL: lot.No_PO_Internal || '-',
      NO_PACKINGLIST: lot.No_Packinglist || '-',
      BRAND: lot.Brand || '-',
      KODE_BARANG: lot.Kode_Barang || '-',
      DESKRIPSI: lot.Deskripsi || '-',
      UKURAN: lot.Ukuran || '-',
      WARNA: lot.Warna || '-',
      QTY_SALDO: Number(lot.Qty_Saldo || 0),
      SATUAN: lot.Satuan || 'PCS',
      TANGGAL: new Date().toISOString().slice(0, 10)
    };
  }

  function dataLabelLokator(lok) {
    return {
      KODE_LOKATOR: lok.Kode_Lokator,
      TIPE_LOKATOR: lok.Tipe_Lokator || 'Reguler',
      NAMA_ZONA: lok.Nama_Zona || '-',
      RAK_BARIS: lok.Rak_Baris || '-'
    };
  }

  function pratinjau(opts) {
    const tplObj = global.StrukPrinter.getTemplateByKode(opts.kode || 'LABEL_BARCODE_LOT');
    if (!tplObj) {
      global.WMSApp.toast('Template label barcode belum tersedia.', 'error');
      return;
    }
    const cfg = global.StrukPrinter.getConfig();
    let currentLebar = opts.lebar || cfg.lebar || 58;
    let currentMetode = cfg.metode || 'dialog';
    let currentRangkap = cfg.rangkap || 1;
    let currentIsi = tplObj.isi;
    const isOwner = global.WMSApp && global.WMSApp.state.user && global.WMSApp.state.user.role === 'Owner';

    const html = `
      <div class="px-5 py-4 bg-primary-container text-white flex items-center justify-between">
        <div class="flex items-center gap-2.5">
          <span class="material-symbols-outlined text-secondary-container">barcode</span>
          <div>
            <h3 class="font-bold text-sm">${esc(opts.judul || tplObj.nama)}</h3>
            <p class="text-[11px] text-slate-300">Thermal 58/80mm • Code128 Barcode + QR Code</p>
          </div>
        </div>
        <button onclick="WMSApp.closeModal()" class="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center">
          <span class="material-symbols-outlined">close</span>
        </button>
      </div>

      <div class="p-4 sm:p-5 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-5 bg-warehouse-bg">
        <!-- Pratinjau 1:1 -->
        <div class="flex flex-col items-center">
          <div class="text-xs font-bold text-on-surface-variant mb-2 uppercase tracking-wider">Pratinjau Skala 1:1</div>
          <div id="thermalPreviewBox" class="w-full overflow-x-auto py-2"></div>
        </div>

        <!-- Kontrol Printer & Editor Owner -->
        <div class="space-y-4">
          <div class="wms-card p-4 space-y-3">
            <div class="text-xs font-bold text-on-surface uppercase tracking-wider">Pengaturan Cetak</div>
            <div class="grid grid-cols-2 gap-2.5">
              <div>
                <label class="block text-[11px] font-semibold text-on-surface-variant mb-1">Lebar Kertas</label>
                <select id="stOptLebar" class="w-full h-10 rounded-lg border-border-structural text-xs font-mono-data">
                  <option value="58" ${currentLebar == 58 ? 'selected' : ''}>58 mm (32 kol)</option>
                  <option value="80" ${currentLebar == 80 ? 'selected' : ''}>80 mm (48 kol)</option>
                </select>
              </div>
              <div>
                <label class="block text-[11px] font-semibold text-on-surface-variant mb-1">Rangkap</label>
                <select id="stOptRangkap" class="w-full h-10 rounded-lg border-border-structural text-xs font-mono-data">
                  <option value="1" ${currentRangkap == 1 ? 'selected' : ''}>1 Lembar</option>
                  <option value="2" ${currentRangkap == 2 ? 'selected' : ''}>2 Lembar</option>
                  <option value="3" ${currentRangkap == 3 ? 'selected' : ''}>3 Lembar</option>
                </select>
              </div>
            </div>
            <div>
              <label class="block text-[11px] font-semibold text-on-surface-variant mb-1">Metode Printer</label>
              <select id="stOptMetode" class="w-full h-10 rounded-lg border-border-structural text-xs">
                <option value="dialog" ${currentMetode === 'dialog' ? 'selected' : ''}>Dialog Cetak Browser (USB / LAN / PDF)</option>
                <option value="bluetooth" ${currentMetode === 'bluetooth' ? 'selected' : ''}>Web Bluetooth ESC/POS Langsung</option>
                <option value="rawbt" ${currentMetode === 'rawbt' ? 'selected' : ''}>RawBT Android (Bluetooth SPP)</option>
              </select>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <button id="btnExecThermalPrint" class="h-11 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs flex items-center justify-center gap-1.5">
                <span class="material-symbols-outlined text-[18px]">print</span>
                <span>Cetak Barcode</span>
              </button>
              <button id="btnShareWaThermal" class="h-11 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5">
                <span class="material-symbols-outlined text-[18px]">share</span>
                <span>Salin / Kirim WA</span>
              </button>
            </div>
          </div>

          ${isOwner ? `
          <div class="wms-card p-4 space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-xs font-bold text-on-surface uppercase">Editor Direktif Template (Owner)</span>
              <span class="text-[10px] font-mono-data px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">${esc(tplObj.kode)}</span>
            </div>
            <textarea id="stOwnerEditor" rows="7" class="w-full rounded-lg border-border-structural font-mono-data text-[11px] leading-snug">${esc(currentIsi)}</textarea>
            <div class="flex justify-end gap-2">
              <button id="btnSaveTplOwner" class="h-9 px-3 rounded-lg bg-primary-container text-white text-xs font-bold flex items-center gap-1">
                <span class="material-symbols-outlined text-[16px]">save</span>
                <span>Simpan Template</span>
              </button>
            </div>
          </div>` : ''}
        </div>
      </div>
    `;

    global.WMSApp.openModal(html, 'max-w-4xl');

    function redraw() {
      const box = document.getElementById('thermalPreviewBox');
      if (!box) return;
      box.innerHTML = global.StrukEngine.renderHtml(currentIsi, opts.data, currentLebar);
      global.StrukEngine.hydrateBarcodes(box);
    }
    redraw();

    document.getElementById('stOptLebar').onchange = function (e) {
      currentLebar = Number(e.target.value);
      global.StrukPrinter.saveLocalConfig({ lebar: currentLebar });
      redraw();
    };
    document.getElementById('stOptRangkap').onchange = function (e) {
      currentRangkap = Number(e.target.value);
      global.StrukPrinter.saveLocalConfig({ rangkap: currentRangkap });
    };
    document.getElementById('stOptMetode').onchange = function (e) {
      currentMetode = e.target.value;
      global.StrukPrinter.saveLocalConfig({ metode: currentMetode });
    };

    document.getElementById('btnExecThermalPrint').onclick = async function () {
      const res = await global.StrukPrinter.cetak(currentIsi, opts.data, {
        lebar: currentLebar, metode: currentMetode, rangkap: currentRangkap
      });
      global.WMSApp.toast('Cetak via ' + res.method + (res.note ? ' (' + res.note + ')' : ''), 'success');
    };

    document.getElementById('btnShareWaThermal').onclick = function () {
      const txt = global.StrukEngine.renderPlainText(currentIsi, opts.data, currentLebar);
      if (navigator.clipboard) navigator.clipboard.writeText(txt).catch(function () {});
      window.open('https://wa.me/?text=' + encodeURIComponent(txt), '_blank');
      global.WMSApp.toast('Teks label disalin & membuka WhatsApp.', 'info');
    };

    const ed = document.getElementById('stOwnerEditor');
    if (ed) {
      ed.oninput = function () { currentIsi = ed.value; redraw(); };
      document.getElementById('btnSaveTplOwner').onclick = async function () {
        const res = await global.WMSApi.call('struk.simpan', { id: tplObj.id, isi: currentIsi, lebar: currentLebar });
        if (res.success) {
          tplObj.isi = currentIsi;
          global.WMSApp.toast(res.message || 'Template barcode tersimpan!', 'success');
        } else {
          global.WMSApp.toast(res.message, 'error');
        }
      };
    }
  }

  function cetakLabelLot(lot) {
    pratinjau({ kode: 'LABEL_BARCODE_LOT', judul: 'Cetak Label Barcode Lot — ' + lot.ID_Stok, data: dataLabelLot(lot) });
  }

  function cetakLabelLokator(lok) {
    pratinjau({ kode: 'LABEL_LOKATOR', judul: 'Cetak Label Barcode Lokator — ' + lok.Kode_Lokator, data: dataLabelLokator(lok) });
  }

  function cetakSlipKeluar(slipObj) {
    const company = (global.WMSApp && global.WMSApp.state.settings.COMPANY_NAME) || 'WMS GUDANG MATERIAL';
    pratinjau({
      kode: 'SLIP_KELUAR_THERMAL',
      judul: 'Slip Thermal Pengeluaran — ' + slipObj.No_Slip_Keluar,
      data: {
        TOKO_NAMA: company,
        NO_SLIP: slipObj.No_Slip_Keluar,
        TANGGAL: String(slipObj.Tanggal_Keluar || '').slice(0, 10),
        TUJUAN_PRODUKSI: slipObj.Tujuan_Produksi,
        NAMA_PEMINTA: slipObj.Nama_Peminta,
        NAMA_PENYIAP: slipObj.Nama_Penyiap,
        JUMLAH_ITEM: (slipObj.items || []).length,
        URL_VERIFIKASI: location.origin + location.pathname + '?verif=' + encodeURIComponent(slipObj.No_Slip_Keluar),
        ITEM: (slipObj.items || []).map(function (i) {
          return { KODE_BARANG: i.Kode_Barang, LOKATOR: i.Kode_Lokator_Asal, UKURAN: i.Ukuran, WARNA: i.Warna, QTY: i.Qty_Keluar, SATUAN: i.Satuan };
        })
      }
    });
  }

  global.StrukUI = {
    pratinjau: pratinjau,
    cetakLabelLot: cetakLabelLot,
    cetakLabelLokator: cetakLabelLokator,
    cetakSlipKeluar: cetakSlipKeluar
  };
})(window);
