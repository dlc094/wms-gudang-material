/**
 * ============================================================================
 * STRUK-PRINTER.JS — Multi-Metode Printer Thermal & Barcode (gas-struk-resi-printer)
 * ============================================================================
 * 1. Web Bluetooth ESC/POS langsung dari Chrome/Edge Android & Desktop
 * 2. RawBT Android intent untuk printer Bluetooth klasik (SPP)
 * 3. Dialog Cetak Browser (@page 58/80mm) — otomatis menjadi fallback aman
 */
(function (global) {
  'use strict';

  const LS_KEY = 'wms_printer_local_cfg_v1';
  let _state = {
    templates: [],
    serverCfg: { lebar: 58, metode: 'dialog', rangkap: 1, potong: true, beep: false, hemat: false },
    logoUrl: '',
    appUrl: ''
  };
  let _btChar = null;

  function pasang(cfg) {
    if (cfg.templates) _state.templates = cfg.templates;
    if (cfg.server) _state.serverCfg = Object.assign({}, _state.serverCfg, cfg.server);
    if (cfg.logoUrl) _state.logoUrl = cfg.logoUrl;
    if (cfg.appUrl) _state.appUrl = cfg.appUrl;
  }

  function getTemplates() {
    return _state.templates || [];
  }

  function getTemplateByKode(kode) {
    return _state.templates.find(function (t) { return t.kode === kode || t.jenis === kode || t.id === kode; }) || _state.templates[0];
  }

  function getConfig() {
    let local = {};
    try { local = JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch (e) {}
    return Object.assign({}, _state.serverCfg, local);
  }

  function saveLocalConfig(patch) {
    const next = Object.assign({}, getConfig(), patch);
    try { localStorage.setItem(LS_KEY, JSON.stringify(next)); } catch (e) {}
    return next;
  }

  // Metode 1: Web Bluetooth ESC/POS
  async function printWebBluetooth(bytes) {
    if (!navigator.bluetooth) {
      throw new Error('Browser ini tidak mendukung Web Bluetooth. Beralih ke Dialog Cetak.');
    }
    if (!_btChar) {
      const device = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: ['000018f0-0000-1000-8000-00805f9b34fb', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2']
      });
      const server = await device.gatt.connect();
      const services = await server.getPrimaryServices();
      for (let i = 0; i < services.length; i++) {
        const chars = await services[i].getCharacteristics();
        const writable = chars.find(function (c) { return c.properties.write || c.properties.writeWithoutResponse; });
        if (writable) { _btChar = writable; break; }
      }
      if (!_btChar) throw new Error('Karakteristik tulis printer thermal tidak ditemukan.');
    }
    const chunk = 180;
    for (let offset = 0; offset < bytes.length; offset += chunk) {
      const slice = bytes.slice(offset, offset + chunk);
      if (_btChar.properties.writeWithoutResponse) await _btChar.writeValueWithoutResponse(slice);
      else await _btChar.writeValue(slice);
    }
  }

  // Metode 2: RawBT Android Intent
  function printRawBT(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    const b64 = btoa(bin);
    window.location.href = 'rawbt:base64,' + b64;
  }

  // Metode 3: Dialog Cetak Browser (Fallback universal USB/LAN/PDF)
  function printBrowserDialog(htmlStr, lebarMm, rangkap) {
    const area = document.getElementById('printArea');
    if (!area) return;
    let combined = '';
    const copies = Math.max(1, Math.min(3, Number(rangkap || 1)));
    for (let i = 0; i < copies; i++) {
      combined += '<div style="' + (i > 0 ? 'page-break-before:always;' : '') + '">' + htmlStr + '</div>';
    }
    area.innerHTML = combined;
    area.classList.remove('hidden');
    global.StrukEngine.hydrateBarcodes(area);

    document.body.classList.remove('print-thermal-58', 'print-thermal-80');
    document.body.classList.add(Number(lebarMm) === 80 ? 'print-thermal-80' : 'print-thermal-58');

    setTimeout(function () {
      window.print();
      setTimeout(function () {
        area.classList.add('hidden');
        document.body.classList.remove('print-thermal-58', 'print-thermal-80');
      }, 400);
    }, 150);
  }

  async function cetak(tplIsi, data, opts) {
    const cfg = Object.assign({}, getConfig(), opts || {});
    const rangkap = Math.max(1, Math.min(3, Number(cfg.rangkap || 1)));
    const htmlStr = global.StrukEngine.renderHtml(tplIsi, data, cfg.lebar);

    if (cfg.metode === 'bluetooth') {
      try {
        const bytes = global.StrukEngine.compileEscPos(tplIsi, data, cfg);
        for (let i = 0; i < rangkap; i++) await printWebBluetooth(bytes);
        return { ok: true, method: 'Web Bluetooth ESC/POS' };
      } catch (err) {
        printBrowserDialog(htmlStr, cfg.lebar, rangkap);
        return { ok: true, method: 'Dialog Browser (Fallback)', note: err.message };
      }
    }

    if (cfg.metode === 'rawbt') {
      try {
        const bytes = global.StrukEngine.compileEscPos(tplIsi, data, cfg);
        printRawBT(bytes);
        return { ok: true, method: 'RawBT Android' };
      } catch (err) {
        printBrowserDialog(htmlStr, cfg.lebar, rangkap);
        return { ok: true, method: 'Dialog Browser (Fallback)' };
      }
    }

    printBrowserDialog(htmlStr, cfg.lebar, rangkap);
    return { ok: true, method: 'Dialog Cetak Browser' };
  }

  global.StrukPrinter = {
    pasang: pasang,
    getTemplates: getTemplates,
    getTemplateByKode: getTemplateByKode,
    getConfig: getConfig,
    saveLocalConfig: saveLocalConfig,
    cetak: cetak
  };
})(window);
