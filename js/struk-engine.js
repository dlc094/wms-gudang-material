/**
 * ============================================================================
 * STRUK-ENGINE.JS — Parser Direktif Barcode & Thermal 58/80mm (gas-struk-resi-printer)
 * ============================================================================
 * Satu render untuk semua output: Pratinjau HTML 1:1, Byte ESC/POS, & Teks WA.
 * Direktif didukung: [C],[L],[R],[B],[2],[H],[LR],[-],[=],[BOX],[QR],[BAR],[LOGO],[FEED],[CUT]
 * Variabel & Modifier: {{KUNCI|rp|angka|kapital|kecil|tgl|terbilang:rupiah|kosong0}}
 */
(function (global) {
  'use strict';

  function escHtml(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function formatTglId(v) {
    if (!v) return '-';
    const d = new Date(v);
    if (isNaN(d.getTime())) return String(v);
    const bln = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return String(d.getDate()).padStart(2, '0') + ' ' + bln[d.getMonth()] + ' ' + d.getFullYear();
  }

  function applyMods(val, modStr) {
    let out = val === undefined || val === null ? '' : val;
    const mods = String(modStr || '').split('|').map(function (x) { return x.trim(); }).filter(Boolean);
    for (let i = 0; i < mods.length; i++) {
      const m = mods[i];
      if (m === 'kosong0' && Number(out || 0) === 0) return '';
      if (m === 'rp') out = 'Rp ' + Number(out || 0).toLocaleString('id-ID');
      else if (m === 'angka') out = Number(out || 0).toLocaleString('id-ID');
      else if (m === 'kapital') out = String(out).toUpperCase();
      else if (m === 'kecil') out = String(out).toLowerCase();
      else if (m === 'tgl') out = formatTglId(out);
    }
    return String(out);
  }

  function interpolate(text, ctx) {
    return String(text || '').replace(/\{\{\s*([A-Z0-9_]+)(?:\s*\|\s*([^}]+))?\s*\}\}/gi, function (_, key, mod) {
      const val = ctx[key] !== undefined ? ctx[key] : (ctx[key.toUpperCase()] !== undefined ? ctx[key.toUpperCase()] : '');
      return applyMods(val, mod);
    });
  }

  // Ekspansi blok {{#ITEM}}...{{/ITEM}} dan kondisional {{?KUNCI}}...{{/KUNCI}}
  function expandTemplate(rawTpl, data) {
    let tpl = String(rawTpl || '').replace(/\r\n/g, '\n');

    // Kondisional {{?KEY}}...{{/KEY}}
    tpl = tpl.replace(/\{\{\?([A-Z0-9_]+)\}\}([\s\S]*?)\{\{\/\1\}\}/gi, function (_, key, inner) {
      const v = data[key] !== undefined ? data[key] : data[key.toUpperCase()];
      return v ? inner : '';
    });

    // Perulangan {{#LIST}}...{{/LIST}}
    tpl = tpl.replace(/\{\{#([A-Z0-9_]+)\}\}([\s\S]*?)\{\{\/\1\}\}/gi, function (_, key, inner) {
      const arr = data[key] || data[key.toUpperCase()] || [];
      if (!Array.isArray(arr) || !arr.length) return '';
      return arr.map(function (row) {
        const merged = Object.assign({}, data, row);
        return interpolate(inner.trim(), merged);
      }).join('\n');
    });

    return interpolate(tpl, data);
  }

  function parseLines(rawTpl, data, lebarMm) {
    const cols = Number(lebarMm) === 80 ? 48 : 32;
    const expanded = expandTemplate(rawTpl, data);
    const lines = expanded.split('\n');
    const tokens = [];

    lines.forEach(function (rawLine) {
      let line = rawLine.trim();
      if (!line || line.indexOf('//') === 0) return;

      if (line === '[-]') { tokens.push({ type: 'hr', char: '-', cols: cols }); return; }
      if (line === '[=]') { tokens.push({ type: 'hr', char: '=', cols: cols }); return; }
      if (line === '[FEED]') { tokens.push({ type: 'feed' }); return; }
      if (line === '[CUT]') { tokens.push({ type: 'cut' }); return; }
      if (line === '[LOGO]') { tokens.push({ type: 'logo', url: data.LOGO_URL || '' }); return; }

      if (line.indexOf('[QR]') === 0) {
        const val = line.slice(4).trim() || data.URL_VERIFIKASI || data.ID_STOK || '';
        if (val) tokens.push({ type: 'qr', value: val });
        return;
      }
      if (line.indexOf('[BAR]') === 0) {
        const val = line.slice(5).trim() || data.ID_STOK || data.NO_SLIP || '';
        if (val) tokens.push({ type: 'bar', value: val });
        return;
      }

      let align = 'L', bold = false, dbl = false, tall = false, box = false, isLR = false;
      const tagRe = /^\[(C|L|R|B|2|H|BOX|LR)\]/;
      let m;
      while ((m = tagRe.exec(line)) !== null) {
        const t = m[1];
        if (t === 'C' || t === 'L' || t === 'R') align = t;
        else if (t === 'B') bold = true;
        else if (t === '2') dbl = true;
        else if (t === 'H') tall = true;
        else if (t === 'BOX') box = true;
        else if (t === 'LR') isLR = true;
        line = line.slice(m[0].length);
      }

      if (isLR) {
        const parts = line.split('||');
        tokens.push({ type: 'lr', left: (parts[0] || '').trim(), right: (parts[1] || '').trim(), bold: bold, cols: cols });
      } else {
        tokens.push({ type: 'text', text: line.trim(), align: align, bold: bold, dbl: dbl, tall: tall, box: box, cols: cols });
      }
    });

    return tokens;
  }

  function makeQrSvg(value) {
    if (typeof global.qrcode !== 'function') {
      return '<div style="border:1px solid #000;padding:4px;font-size:10px;display:inline-block;">QR: ' + escHtml(value) + '</div>';
    }
    try {
      const qr = global.qrcode(0, 'M');
      qr.addData(String(value));
      qr.make();
      return qr.createSvgTag(3, 2);
    } catch (e) {
      return '<div style="font-size:10px;">' + escHtml(value) + '</div>';
    }
  }

  // Render HTML 1:1 (Barcode Code128 di-hydrate via JsBarcode setelah DOM terpasang)
  function renderHtml(rawTpl, data, lebarMm) {
    const tokens = parseLines(rawTpl, data, lebarMm);
    const cls = Number(lebarMm) === 80 ? 'w-80' : 'w-58';
    const htmlParts = ['<div class="thermal-paper ' + cls + '">'];

    tokens.forEach(function (tk, idx) {
      if (tk.type === 'hr') {
        const borderStyle = tk.char === '=' ? '2px solid #000' : '1px dashed #000';
        htmlParts.push('<div style="border-top:' + borderStyle + ';margin:5px 0;"></div>');
      } else if (tk.type === 'feed') {
        htmlParts.push('<div style="height:12px;"></div>');
      } else if (tk.type === 'logo' && tk.url) {
        htmlParts.push('<div style="text-align:center;margin-bottom:4px;"><img src="' + escHtml(tk.url) + '" style="max-height:36px;margin:0 auto;" alt="logo" /></div>');
      } else if (tk.type === 'lr') {
        htmlParts.push('<div class="t-lr" style="' + (tk.bold ? 'font-weight:700;' : '') + '"><span>' + escHtml(tk.left) + '</span><span style="text-align:right;">' + escHtml(tk.right) + '</span></div>');
      } else if (tk.type === 'qr') {
        htmlParts.push('<div style="text-align:center;margin:6px 0;">' + makeQrSvg(tk.value) + '</div>');
      } else if (tk.type === 'bar') {
        htmlParts.push('<div style="text-align:center;margin:6px 0;"><svg class="jsbarcode-target" data-bar-value="' + escHtml(tk.value) + '" id="bar_' + idx + '_' + Date.now() + '"></svg></div>');
      } else if (tk.type === 'text') {
        const ta = tk.align === 'C' ? 'center' : (tk.align === 'R' ? 'right' : 'left');
        let style = 'text-align:' + ta + ';margin:2px 0;';
        if (tk.bold) style += 'font-weight:700;';
        if (tk.tall) style += 'font-size:15px;';
        const inner = tk.box ? '<span class="t-box">' + escHtml(tk.text) + '</span>' : escHtml(tk.text);
        htmlParts.push('<div class="' + (tk.dbl ? 't-2x' : '') + '" style="' + style + '">' + inner + '</div>');
      }
    });

    htmlParts.push('</div>');
    return htmlParts.join('');
  }

  function hydrateBarcodes(container) {
    if (!container || typeof global.JsBarcode !== 'function') return;
    const svgs = container.querySelectorAll('svg.jsbarcode-target');
    svgs.forEach(function (svg) {
      const val = svg.getAttribute('data-bar-value');
      if (!val) return;
      try {
        global.JsBarcode(svg, val, {
          format: 'CODE128',
          width: 1.5,
          height: 44,
          displayValue: false,
          margin: 2,
          background: '#ffffff',
          lineColor: '#000000'
        });
      } catch (e) {}
    });
  }

  // Kompilasi ESC/POS raw Uint8Array (mendukung Web Bluetooth & RawBT Android)
  function compileEscPos(rawTpl, data, opts) {
    opts = opts || {};
    const lebar = Number(opts.lebar) === 80 ? 80 : 58;
    const cols = lebar === 80 ? 48 : 32;
    const tokens = parseLines(rawTpl, data, lebar);
    const bytes = [];

    function push() {
      for (let i = 0; i < arguments.length; i++) bytes.push(arguments[i] & 0xff);
    }
    function pushText(str) {
      const s = String(str || '').replace(/[^\x20-\x7E\n]/g, ' ');
      for (let i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i) & 0xff);
    }

    push(0x1B, 0x40); // ESC @ Init printer
    if (opts.beep) push(0x1B, 0x42, 0x02, 0x02);

    tokens.forEach(function (tk) {
      if (tk.type === 'hr') {
        push(0x1B, 0x61, 0x00, 0x1B, 0x45, 0x00, 0x1D, 0x21, 0x00);
        pushText(tk.char.repeat(cols) + '\n');
      } else if (tk.type === 'feed') {
        push(0x0A, 0x0A);
      } else if (tk.type === 'cut' && opts.potong !== false) {
        push(0x0A, 0x0A, 0x1D, 0x56, 0x41, 0x03); // GS V A 3 partial cut
      } else if (tk.type === 'lr') {
        push(0x1B, 0x61, 0x00, 0x1D, 0x21, 0x00, 0x1B, 0x45, tk.bold ? 1 : 0);
        const gap = Math.max(1, cols - tk.left.length - tk.right.length);
        pushText(tk.left + ' '.repeat(gap) + tk.right + '\n');
        push(0x1B, 0x45, 0x00);
      } else if (tk.type === 'bar') {
        // ESC/POS Native CODE128 (GS k 73 n {B data)
        const payload = '{B' + String(tk.value).slice(0, 32);
        push(0x1B, 0x61, 0x01); // Center
        push(0x1D, 0x68, 60);   // Height 60
        push(0x1D, 0x77, 2);    // Width 2
        push(0x1D, 0x48, 0);    // No HRI (teks sudah di baris bawah)
        push(0x1D, 0x6B, 73, payload.length);
        pushText(payload);
        push(0x0A);
      } else if (tk.type === 'qr') {
        // ESC/POS Native QR Code Model 2
        const v = String(tk.value);
        const len = v.length + 3;
        push(0x1B, 0x61, 0x01);
        push(0x1D, 0x28, 0x6B, 4, 0, 49, 65, 50, 0);
        push(0x1D, 0x28, 0x6B, 3, 0, 49, 67, 5);
        push(0x1D, 0x28, 0x6B, 3, 0, 49, 69, 48);
        push(0x1D, 0x28, 0x6B, len & 0xff, (len >> 8) & 0xff, 49, 80, 48);
        pushText(v);
        push(0x1D, 0x28, 0x6B, 3, 0, 49, 81, 48, 0x0A);
      } else if (tk.type === 'text') {
        const alignByte = tk.align === 'C' ? 1 : (tk.align === 'R' ? 2 : 0);
        push(0x1B, 0x61, alignByte);
        push(0x1B, 0x45, tk.bold ? 1 : 0);
        push(0x1D, 0x42, tk.box ? 1 : 0);
        push(0x1D, 0x21, tk.dbl ? 0x11 : (tk.tall ? 0x01 : 0x00));
        pushText((tk.box ? ' ' + tk.text + ' ' : tk.text) + '\n');
        push(0x1D, 0x42, 0x00, 0x1D, 0x21, 0x00, 0x1B, 0x45, 0x00);
      }
    });

    return new Uint8Array(bytes);
  }

  function renderPlainText(rawTpl, data, lebarMm) {
    const tokens = parseLines(rawTpl, data, lebarMm);
    return tokens.map(function (tk) {
      if (tk.type === 'hr') return tk.char.repeat(24);
      if (tk.type === 'lr') return tk.left + ': ' + tk.right;
      if (tk.type === 'text') return tk.text;
      if (tk.type === 'bar') return 'Barcode: ' + tk.value;
      if (tk.type === 'qr') return 'QR: ' + tk.value;
      return '';
    }).filter(Boolean).join('\n');
  }

  global.StrukEngine = {
    renderHtml: renderHtml,
    hydrateBarcodes: hydrateBarcodes,
    compileEscPos: compileEscPos,
    renderPlainText: renderPlainText
  };
})(window);
