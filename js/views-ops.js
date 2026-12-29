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
  let _outboundForm = { tujuan: '', peminta: '', penyiap: '', catatan: '' };
  let _returTab = 'form';
  let _returMode = 'outbound'; // 'outbound' (standar wajib) | 'owner_master' (darurat khusus Owner)
  const _returPicker = { line: '', lineInput: '', poSlip: '', poSlipInput: '', q: '', limit: 50, openDrop: '', selectedKey: '' };
  const _returMasterPicker = { q: '', selectedKode: '' };
  let _returForm = { pengembali: '', penerima: '', lokTujuan: '', qty: '', kondisi: 'Baik', alasan: '', asalMaster: '', poMaster: '' };
  let _mutasiJenis = 'Pindah_Lokator';
  let _mutasiForm = { qty: '', lokTujuan: '', alasan: '' };
  let _plFilter = { q: '', sumber: '', status: '' };
  let _plDoneCollapsed = false;
  let _plFormItems = [];
  let _plEditingNo = null; // null = mode tambah baru, string = mode edit Owner
  let _lastValidatedLots = [];

  // State Pemilih Lot Stok Aktif (0ms Cascading Searchable Picker) untuk Outbound & Mutasi
  const _lotPickers = {
    out: { lok: '', lokInput: '', po: '', poInput: '', q: '', limit: 50, openDrop: '' },
    mut: { lok: '', lokInput: '', po: '', poInput: '', q: '', limit: 50, openDrop: '' }
  };

  function normText(s) {
    return String(s === undefined || s === null ? '' : s).trim().toUpperCase();
  }
  function tokenizeSearch(q) {
    return String(q || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  }
  function matchesAllTokens(hayLower, tokens) {
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.length === 1) {
        const re = new RegExp('(?:^|[\\s\\-_/.(])' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:$|[\\s\\-_/.),])', 'i');
        if (!re.test(hayLower)) return false;
      } else {
        if (hayLower.indexOf(t) === -1) return false;
      }
    }
    return true;
  }
  function highlightEsc(text, tokens) {
    const str = String(text === undefined || text === null ? '' : text);
    if (!str || !tokens || !tokens.length) return esc(str);
    const uniq = Array.from(new Set(tokens.filter(Boolean))).sort(function (a, b) { return b.length - a.length; });
    if (!uniq.length) return esc(str);
    const pattern = uniq.map(function (t) { return t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|');
    const re = new RegExp(pattern, 'gi');
    let out = '';
    let last = 0;
    let m;
    while ((m = re.exec(str)) !== null) {
      if (m.index > last) out += esc(str.slice(last, m.index));
      out += '<mark class="wms-hl">' + esc(m[0]) + '</mark>';
      last = m.index + m[0].length;
      if (m[0].length === 0) break;
    }
    if (last < str.length) out += esc(str.slice(last));
    return out;
  }
  function getActiveLots() {
    return (global.WMSApp.state.stok || []).filter(function (s) { return Number(s.Qty_Saldo) > 0; });
  }
  function buildLokatorLookup() {
    const map = {};
    ((global.WMSApp.state.masters && global.WMSApp.state.masters.lokator) || []).forEach(function (l) {
      const k = normText(l.Kode_Lokator);
      if (k) map[k] = l;
    });
    return map;
  }
  function getLotLokMeta(lot, lokMap) {
    const m = (lokMap && lokMap[normText(lot.Kode_Lokator)]) || {};
    const zona = String(m.Nama_Zona || '').trim();
    const rak = String(m.Rak_Baris || '').trim();
    const parts = [zona, rak].filter(Boolean);
    return {
      kode: String(lot.Kode_Lokator || '').trim(),
      zona: zona,
      rak: rak,
      rakLabel: parts.join(' • '),
      tipe: String(lot.Tipe_Lokator || m.Tipe_Lokator || 'Reguler').trim()
    };
  }
  function tipeBadgeCls(tipe) {
    if (tipe === 'Reject' || tipe === 'Scrap') return 'bg-red-100 text-red-800 border-red-200';
    if (tipe === 'Allowance') return 'bg-amber-100 text-amber-800 border-amber-200';
    return 'bg-slate-100 text-slate-700 border-slate-200';
  }

  function resetLotPickerState(scope) {
    const p = _lotPickers[scope];
    if (!p) return;
    p.lok = '';
    p.lokInput = '';
    p.po = '';
    p.poInput = '';
    p.q = '';
    p.limit = 50;
    p.openDrop = '';
  }

  function computeLotPickerData(scope) {
    const p = _lotPickers[scope];
    const activeLots = getActiveLots();
    const lokMap = buildLokatorLookup();

    // 1. Kumpulkan seluruh lokator/rak yang sedang punya stok aktif
    const lokAgg = {};
    activeLots.forEach(function (lot) {
      const meta = getLotLokMeta(lot, lokMap);
      const k = normText(meta.kode);
      if (!lokAgg[k]) {
        lokAgg[k] = {
          kode: meta.kode,
          zona: meta.zona,
          rak: meta.rak,
          rakLabel: meta.rakLabel,
          tipe: meta.tipe,
          count: 0,
          totalQty: 0,
          searchLower: [meta.kode, meta.zona, meta.rak, meta.tipe].join(' ').toLowerCase()
        };
      }
      lokAgg[k].count++;
      lokAgg[k].totalQty += Number(lot.Qty_Saldo || 0);
    });
    const allLocators = Object.keys(lokAgg).map(function (k) { return lokAgg[k]; }).sort(function (a, b) {
      return a.kode.localeCompare(b.kode, 'id', { numeric: true, sensitivity: 'base' });
    });

    // Auto-clear lokator terkunci jika stok di lokator tersebut sudah habis
    if (p.lok && !lokAgg[normText(p.lok)]) {
      p.lok = '';
      p.lokInput = '';
      const lokEl = document.getElementById(scope + 'LokInput');
      if (lokEl) lokEl.value = '';
    }

    // Filter Langkah 1: Lokator / Rak
    let lotsAfterLok = activeLots;
    const lokTokens = (!p.lok && p.lokInput.trim()) ? tokenizeSearch(p.lokInput) : [];
    if (p.lok) {
      const targetLok = normText(p.lok);
      lotsAfterLok = activeLots.filter(function (lot) { return normText(lot.Kode_Lokator) === targetLok; });
    } else if (lokTokens.length) {
      lotsAfterLok = activeLots.filter(function (lot) {
        const meta = getLotLokMeta(lot, lokMap);
        return matchesAllTokens([meta.kode, meta.zona, meta.rak, meta.tipe].join(' ').toLowerCase(), lokTokens);
      });
    }

    // 2. Kumpulkan PO Internal yang tersedia pada hasil Langkah 1 (Cascading)
    const poAgg = {};
    lotsAfterLok.forEach(function (lot) {
      const poVal = String(lot.No_PO_Internal || '').trim();
      const k = normText(poVal);
      if (!poAgg[k]) {
        poAgg[k] = { po: poVal, count: 0, brands: {}, searchLower: '' };
      }
      poAgg[k].count++;
      if (lot.Brand) poAgg[k].brands[String(lot.Brand).trim()] = true;
    });
    const availablePos = Object.keys(poAgg).map(function (k) {
      const o = poAgg[k];
      const brandList = Object.keys(o.brands).slice(0, 3).join(', ');
      return {
        po: o.po,
        count: o.count,
        brands: brandList,
        searchLower: [o.po, brandList].join(' ').toLowerCase()
      };
    }).sort(function (a, b) {
      return a.po.localeCompare(b.po, 'id', { numeric: true, sensitivity: 'base' });
    });

    // Auto-clear PO terkunci bila PO tersebut tidak ada di lokator yang baru dipilih
    if (p.po && !poAgg[normText(p.po)]) {
      p.po = '';
      p.poInput = '';
      const poEl = document.getElementById(scope + 'PoInput');
      if (poEl) poEl.value = '';
    }

    // Filter Langkah 2: PO Internal
    let lotsAfterPo = lotsAfterLok;
    const poTokens = (!p.po && p.poInput.trim()) ? tokenizeSearch(p.poInput) : [];
    if (p.po) {
      const targetPo = normText(p.po);
      lotsAfterPo = lotsAfterLok.filter(function (lot) { return normText(lot.No_PO_Internal) === targetPo; });
    } else if (poTokens.length) {
      lotsAfterPo = lotsAfterLok.filter(function (lot) {
        return matchesAllTokens([lot.No_PO_Internal, lot.Brand].join(' ').toLowerCase(), poTokens);
      });
    }

    // Filter Langkah 3: Pencarian Bebas Material / Warna / Ukuran / Kode / Mandarin
    const qTokens = tokenizeSearch(p.q);
    let matchedLots = lotsAfterPo;
    if (qTokens.length) {
      matchedLots = lotsAfterPo.filter(function (lot) {
        const meta = getLotLokMeta(lot, lokMap);
        const hay = [
          lot.Kode_Barang, lot.Deskripsi, lot.Nama_Mandarin, lot.Warna, lot.Ukuran,
          lot.Brand, lot.No_PO_Internal, lot.No_Packinglist, lot.Kode_Lokator,
          meta.zona, meta.rak, lot.Remark, lot.Satuan, lot.ID_Stok
        ].join(' ').toLowerCase();
        return matchesAllTokens(hay, qTokens);
      });
    }

    matchedLots = matchedLots.slice().sort(function (a, b) {
      const c1 = String(a.Kode_Lokator || '').localeCompare(String(b.Kode_Lokator || ''), 'id', { numeric: true, sensitivity: 'base' });
      if (c1 !== 0) return c1;
      const c2 = String(a.No_PO_Internal || '').localeCompare(String(b.No_PO_Internal || ''), 'id', { numeric: true, sensitivity: 'base' });
      if (c2 !== 0) return c2;
      const c3 = String(a.Kode_Barang || '').localeCompare(String(b.Kode_Barang || ''), 'id', { numeric: true, sensitivity: 'base' });
      if (c3 !== 0) return c3;
      return String(a.Warna || '').localeCompare(String(b.Warna || ''), 'id', { numeric: true, sensitivity: 'base' });
    });

    // Daftar saran dropdown combobox
    const lokSuggestions = (!p.lok && lokTokens.length)
      ? allLocators.filter(function (x) { return matchesAllTokens(x.searchLower, lokTokens); })
      : allLocators;
    const poSuggestions = (!p.po && poTokens.length)
      ? availablePos.filter(function (x) { return matchesAllTokens(x.searchLower, poTokens); })
      : availablePos;

    return {
      activeLots: activeLots,
      lokMap: lokMap,
      allLocators: allLocators,
      availablePos: availablePos,
      lokSuggestions: lokSuggestions,
      poSuggestions: poSuggestions,
      matchedLots: matchedLots,
      qTokens: qTokens,
      lokTokens: lokTokens,
      poTokens: poTokens
    };
  }

  function buildLotPickerHtml(scope, opts) {
    const p = _lotPickers[scope];
    return `
      <div class="rounded-xl border border-border-structural bg-slate-50/70 p-3.5 space-y-3" data-lot-picker="${scope}">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0">
            <span class="w-7 h-7 rounded-lg bg-primary-container text-white flex items-center justify-center shrink-0">
              <span class="material-symbols-outlined text-[16px]">manage_search</span>
            </span>
            <div class="min-w-0">
              <div class="text-xs font-bold text-on-surface flex items-center gap-2 flex-wrap">
                <span>${esc(opts.title || 'Pilih Lot Stok Aktif')}</span>
                <span id="${scope}PickerCount" class="px-2 py-0.5 rounded-full bg-white border border-border-structural font-mono-data text-[10px] font-bold text-primary-container"></span>
              </div>
              <div class="text-[10px] text-on-surface-variant">Pilih berurutan (Lokator/Rak → PO → Cari Warna/Material) atau langsung ketik di kotak pencarian.</div>
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button id="${scope}PickerResetBtn" type="button" onclick="WMSViewsOps.lotPickerReset('${scope}')" class="hidden h-9 px-2.5 rounded-lg bg-white border border-border-structural hover:bg-slate-100 text-on-surface text-[11px] font-bold items-center gap-1">
              <span class="material-symbols-outlined text-[15px]">filter_alt_off</span><span>Reset Filter</span>
            </button>
            <button type="button" onclick="${opts.scanFn}" class="h-9 px-3.5 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-[11px] flex items-center gap-1.5 shrink-0">
              <span class="material-symbols-outlined text-[16px]">qr_code_scanner</span><span>${esc(opts.scanLabel || 'Scan Barcode/QR Lot')}</span>
            </button>
          </div>
        </div>

        <!-- 3 Filter Bertingkat yang Semuanya Bisa Diketik -->
        <div class="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <!-- 1. Lokator / Rak -->
          <div class="md:col-span-4 relative" data-lot-combo="${scope}-lok">
            <label for="${scope}LokInput" class="block text-[11px] font-bold text-on-surface mb-1 flex items-center justify-between">
              <span>1. Lokator &amp; Rak</span>
              <span id="${scope}LokAvailBadge" class="text-[10px] font-mono-data font-semibold text-on-surface-variant"></span>
            </label>
            <div class="relative">
              <span class="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-[17px] pointer-events-none">location_on</span>
              <input id="${scope}LokInput" type="text" autocomplete="off" value="${esc(p.lokInput)}"
                onfocus="WMSViewsOps.lotPickerOpenDrop('${scope}','lok')"
                oninput="WMSViewsOps.lotPickerInput('${scope}','lok',this.value)"
                onkeydown="WMSViewsOps.lotPickerKeydown(event,'${scope}','lok')"
                placeholder="Pilih / ketik lokator atau rak..."
                class="w-full h-10 pl-8 pr-14 rounded-lg bg-white border border-border-structural font-mono-data text-xs font-semibold" />
              <button id="${scope}LokClear" type="button" onclick="WMSViewsOps.lotPickerClearField('${scope}','lok')" title="Hapus filter lokator"
                class="hidden absolute right-7 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md hover:bg-slate-100 text-slate-400 hover:text-on-surface flex items-center justify-center">
                <span class="material-symbols-outlined text-[15px]">close</span>
              </button>
              <button type="button" onclick="WMSViewsOps.lotPickerToggleDrop('${scope}','lok')" title="Buka daftar lokator"
                class="absolute right-1 top-1/2 -translate-y-1/2 w-6 h-8 rounded-md hover:bg-slate-100 text-slate-500 flex items-center justify-center">
                <span class="material-symbols-outlined text-[18px]">expand_more</span>
              </button>
            </div>
            <div id="${scope}LokDrop" class="hidden absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-border-structural rounded-xl shadow-xl max-h-64 overflow-y-auto wms-picker-scroll"></div>
          </div>

          <!-- 2. PO Internal (Cascading sesuai Lokator) -->
          <div class="md:col-span-3 relative" data-lot-combo="${scope}-po">
            <label for="${scope}PoInput" class="block text-[11px] font-bold text-on-surface mb-1 flex items-center justify-between">
              <span>2. PO Internal</span>
              <span id="${scope}PoAvailBadge" class="text-[10px] font-mono-data font-semibold text-sky-700"></span>
            </label>
            <div class="relative">
              <span class="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-[17px] pointer-events-none">receipt_long</span>
              <input id="${scope}PoInput" type="text" autocomplete="off" value="${esc(p.poInput)}"
                onfocus="WMSViewsOps.lotPickerOpenDrop('${scope}','po')"
                oninput="WMSViewsOps.lotPickerInput('${scope}','po',this.value)"
                onkeydown="WMSViewsOps.lotPickerKeydown(event,'${scope}','po')"
                placeholder="Ketik / pilih PO..."
                class="w-full h-10 pl-8 pr-14 rounded-lg bg-white border border-border-structural font-mono-data text-xs font-semibold" />
              <button id="${scope}PoClear" type="button" onclick="WMSViewsOps.lotPickerClearField('${scope}','po')" title="Hapus filter PO"
                class="hidden absolute right-7 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md hover:bg-slate-100 text-slate-400 hover:text-on-surface flex items-center justify-center">
                <span class="material-symbols-outlined text-[15px]">close</span>
              </button>
              <button type="button" onclick="WMSViewsOps.lotPickerToggleDrop('${scope}','po')" title="Buka daftar PO"
                class="absolute right-1 top-1/2 -translate-y-1/2 w-6 h-8 rounded-md hover:bg-slate-100 text-slate-500 flex items-center justify-center">
                <span class="material-symbols-outlined text-[18px]">expand_more</span>
              </button>
            </div>
            <div id="${scope}PoDrop" class="hidden absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-border-structural rounded-xl shadow-xl max-h-64 overflow-y-auto wms-picker-scroll"></div>
          </div>

          <!-- 3. Cari Material / Warna / Ukuran / Kode -->
          <div class="md:col-span-5">
            <label for="${scope}QInput" class="block text-[11px] font-bold text-on-surface mb-1">3. Cari Material / Warna / Ukuran / Kode</label>
            <div class="relative">
              <span class="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-secondary-container text-[18px] pointer-events-none">search</span>
              <input id="${scope}QInput" type="text" autocomplete="off" value="${esc(p.q)}"
                oninput="WMSViewsOps.lotPickerInput('${scope}','q',this.value)"
                onkeydown="WMSViewsOps.lotPickerKeydown(event,'${scope}','q')"
                placeholder="Ketik warna (mis. mint green), kode, ukuran, brand..."
                class="w-full h-10 pl-9 pr-8 rounded-lg bg-white border border-border-structural text-xs" />
              <button id="${scope}QClear" type="button" onclick="WMSViewsOps.lotPickerClearField('${scope}','q')" title="Bersihkan pencarian"
                class="hidden absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md hover:bg-slate-100 text-slate-400 hover:text-on-surface flex items-center justify-center">
                <span class="material-symbols-outlined text-[15px]">close</span>
              </button>
            </div>
          </div>
        </div>

        <!-- Active Filter Chips -->
        <div id="${scope}PickerChips" class="hidden flex-wrap items-center gap-1.5"></div>

        <!-- Daftar Hasil Lot Instan -->
        <div id="${scope}PickerResults" class="rounded-xl border border-border-table bg-white overflow-hidden"></div>
      </div>`;
  }

  function updateLotPickerUI(scope) {
    const p = _lotPickers[scope];
    if (!p) return;
    const resEl = document.getElementById(scope + 'PickerResults');
    if (!resEl) return;

    const data = computeLotPickerData(scope);
    const hasFilter = !!(p.lok || p.lokInput.trim() || p.po || p.poInput.trim() || p.q.trim());

    // Counter & badges
    const cntEl = document.getElementById(scope + 'PickerCount');
    if (cntEl) {
      cntEl.textContent = data.matchedLots.length + ' / ' + data.activeLots.length + ' lot';
    }
    const lokAvail = document.getElementById(scope + 'LokAvailBadge');
    if (lokAvail) lokAvail.textContent = data.allLocators.length + ' lokator';
    const poAvail = document.getElementById(scope + 'PoAvailBadge');
    if (poAvail) poAvail.textContent = data.availablePos.length + ' PO' + (p.lok ? ' di lokator ini' : '');

    // Reset button & clear X buttons & locked visual borders
    const resetBtn = document.getElementById(scope + 'PickerResetBtn');
    if (resetBtn) {
      resetBtn.classList.toggle('hidden', !hasFilter);
      resetBtn.classList.toggle('inline-flex', hasFilter);
    }
    const lokClear = document.getElementById(scope + 'LokClear');
    if (lokClear) lokClear.classList.toggle('hidden', !(p.lok || p.lokInput));
    const poClear = document.getElementById(scope + 'PoClear');
    if (poClear) poClear.classList.toggle('hidden', !(p.po || p.poInput));
    const qClear = document.getElementById(scope + 'QClear');
    if (qClear) qClear.classList.toggle('hidden', !p.q);

    const lokInp = document.getElementById(scope + 'LokInput');
    if (lokInp) {
      lokInp.classList.toggle('border-secondary-container', !!p.lok);
      lokInp.classList.toggle('bg-orange-50/40', !!p.lok);
    }
    const poInp = document.getElementById(scope + 'PoInput');
    if (poInp) {
      poInp.classList.toggle('border-sky-600', !!p.po);
      poInp.classList.toggle('bg-sky-50/40', !!p.po);
    }

    // Active Filter Chips
    const chipsEl = document.getElementById(scope + 'PickerChips');
    if (chipsEl) {
      const chips = [];
      if (p.lok) {
        chips.push(`<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-orange-100 text-orange-900 border border-orange-300 text-[11px] font-bold font-mono-data">Lokator: ${esc(p.lok)} <button type="button" onclick="WMSViewsOps.lotPickerClearField('${scope}','lok')" class="hover:text-red-700 leading-none">×</button></span>`);
      } else if (p.lokInput.trim()) {
        chips.push(`<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-orange-50 text-orange-900 border border-orange-200 text-[11px] font-semibold">Lokator/Rak: "${esc(p.lokInput.trim())}" <button type="button" onclick="WMSViewsOps.lotPickerClearField('${scope}','lok')" class="hover:text-red-700 leading-none">×</button></span>`);
      }
      if (p.po) {
        chips.push(`<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-100 text-sky-900 border border-sky-300 text-[11px] font-bold font-mono-data">PO: ${esc(p.po)} <button type="button" onclick="WMSViewsOps.lotPickerClearField('${scope}','po')" class="hover:text-red-700 leading-none">×</button></span>`);
      } else if (p.poInput.trim()) {
        chips.push(`<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-50 text-sky-900 border border-sky-200 text-[11px] font-semibold">PO: "${esc(p.poInput.trim())}" <button type="button" onclick="WMSViewsOps.lotPickerClearField('${scope}','po')" class="hover:text-red-700 leading-none">×</button></span>`);
      }
      if (p.q.trim()) {
        chips.push(`<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 text-amber-950 border border-amber-300 text-[11px] font-semibold">Cari: "${esc(p.q.trim())}" <button type="button" onclick="WMSViewsOps.lotPickerClearField('${scope}','q')" class="hover:text-red-700 leading-none">×</button></span>`);
      }
      chipsEl.innerHTML = chips.join('');
      chipsEl.classList.toggle('hidden', !chips.length);
      chipsEl.classList.toggle('flex', !!chips.length);
    }

    // Dropdown Lokator
    const lokDrop = document.getElementById(scope + 'LokDrop');
    if (lokDrop) {
      if (p.openDrop === 'lok') {
        lokDrop.classList.remove('hidden');
        const allItem = `<button type="button" data-val="" onclick="WMSViewsOps.lotPickerSelectLok('${scope}',this)" class="w-full px-3 py-2 text-left text-xs hover:bg-slate-50 border-b border-border-table flex items-center justify-between ${!p.lok ? 'bg-orange-50/70 font-bold text-primary-container' : 'text-on-surface-variant'}">
          <span>Semua Lokator / Rak</span>
          <span class="font-mono-data text-[10px] px-1.5 py-0.5 rounded bg-slate-100">${data.activeLots.length} lot</span>
        </button>`;
        const itemsHtml = data.lokSuggestions.length ? data.lokSuggestions.map(function (x) {
          const sel = p.lok && normText(p.lok) === normText(x.kode);
          return `<button type="button" data-val="${esc(x.kode)}" onclick="WMSViewsOps.lotPickerSelectLok('${scope}',this)" class="w-full px-3 py-2 text-left hover:bg-orange-50/70 border-b border-border-table/60 last:border-b-0 flex items-center justify-between gap-2 ${sel ? 'bg-orange-50' : ''}">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="font-mono-data font-bold text-xs text-on-surface">${highlightEsc(x.kode, data.lokTokens)}</span>
                <span class="px-1.5 py-0.5 rounded-full border text-[9px] font-bold ${tipeBadgeCls(x.tipe)}">${esc(x.tipe)}</span>
                ${sel ? '<span class="text-[10px] font-bold text-secondary-container">✓ Dipilih</span>' : ''}
              </div>
              ${x.rakLabel ? `<div class="text-[10px] text-on-surface-variant truncate mt-0.5">${highlightEsc(x.rakLabel, data.lokTokens)}</div>` : ''}
            </div>
            <span class="font-mono-data text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-on-surface shrink-0">${x.count} lot</span>
          </button>`;
        }).join('') : '<div class="px-3 py-4 text-center text-xs text-slate-400">Lokator / rak tidak ditemukan.</div>';
        lokDrop.innerHTML = allItem + itemsHtml;
      } else {
        lokDrop.classList.add('hidden');
      }
    }

    // Dropdown PO Internal (Cascading)
    const poDrop = document.getElementById(scope + 'PoDrop');
    if (poDrop) {
      if (p.openDrop === 'po') {
        poDrop.classList.remove('hidden');
        const allPoItem = `<button type="button" data-val="" onclick="WMSViewsOps.lotPickerSelectPo('${scope}',this)" class="w-full px-3 py-2 text-left text-xs hover:bg-slate-50 border-b border-border-table flex items-center justify-between ${!p.po ? 'bg-sky-50/70 font-bold text-primary-container' : 'text-on-surface-variant'}">
          <span>Semua PO Internal${p.lok ? ' di ' + esc(p.lok) : ''}</span>
          <span class="font-mono-data text-[10px] px-1.5 py-0.5 rounded bg-slate-100">${data.availablePos.length} PO</span>
        </button>`;
        const poItemsHtml = data.poSuggestions.length ? data.poSuggestions.map(function (x) {
          const sel = p.po && normText(p.po) === normText(x.po);
          return `<button type="button" data-val="${esc(x.po)}" onclick="WMSViewsOps.lotPickerSelectPo('${scope}',this)" class="w-full px-3 py-2 text-left hover:bg-sky-50/70 border-b border-border-table/60 last:border-b-0 flex items-center justify-between gap-2 ${sel ? 'bg-sky-50' : ''}">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5">
                <span class="font-mono-data font-bold text-xs text-on-surface">${highlightEsc(x.po || '(Tanpa PO)', data.poTokens)}</span>
                ${sel ? '<span class="text-[10px] font-bold text-sky-700">✓ Dipilih</span>' : ''}
              </div>
              ${x.brands ? `<div class="text-[10px] text-on-surface-variant truncate">${highlightEsc(x.brands, data.poTokens)}</div>` : ''}
            </div>
            <span class="font-mono-data text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-on-surface shrink-0">${x.count} lot</span>
          </button>`;
        }).join('') : '<div class="px-3 py-4 text-center text-xs text-slate-400">Tidak ada PO sesuai filter ini.</div>';
        poDrop.innerHTML = allPoItem + poItemsHtml;
      } else {
        poDrop.classList.add('hidden');
      }
    }

    // Daftar Hasil Lot
    const visible = data.matchedLots.slice(0, p.limit);
    const hlTokens = data.qTokens;
    if (!visible.length) {
      resEl.innerHTML = `
        <div class="px-4 py-7 text-center space-y-2">
          <span class="material-symbols-outlined text-[28px] text-slate-300">inventory_2</span>
          <div class="text-xs font-bold text-on-surface">${data.activeLots.length ? 'Tidak ada lot stok yang cocok dengan filter Anda' : 'Belum ada stok aktif di gudang'}</div>
          ${hasFilter ? `<button type="button" onclick="WMSViewsOps.lotPickerReset('${scope}')" class="h-8 px-3 rounded-lg bg-primary-container text-white text-[11px] font-bold">Reset Semua Filter</button>` : ''}
        </div>`;
      return;
    }

    const rowsHtml = visible.map(function (lot) {
      const meta = getLotLokMeta(lot, data.lokMap);
      const isOut = scope === 'out';
      const inCart = isOut && _outboundCart.some(function (c) { return sameKey(c.ID_Stok, lot.ID_Stok); });
      const isMutSel = !isOut && sameKey(_mutasiPresetLot, lot.ID_Stok);
      const rowBg = isMutSel ? 'bg-orange-50/80 ring-1 ring-inset ring-secondary-container' : (inCart ? 'bg-emerald-50/50' : 'hover:bg-slate-50');
      const actionBtn = isOut
        ? (inCart
            ? `<button type="button" data-id="${esc(lot.ID_Stok)}" onclick="WMSViewsOps.focusOutboundCartLot(this)" class="h-9 px-3 rounded-lg bg-emerald-100 border border-emerald-300 text-emerald-800 font-bold text-[11px] flex items-center gap-1 shrink-0" title="Klik untuk ubah Qty di keranjang"><span class="material-symbols-outlined text-[15px]">check_circle</span><span>Di Keranjang</span></button>`
            : `<button type="button" data-id="${esc(lot.ID_Stok)}" onclick="WMSViewsOps.lotPickerPick('${scope}',this)" class="h-9 px-3.5 rounded-lg bg-primary-container hover:bg-secondary-container text-white font-bold text-[11px] flex items-center gap-1 shrink-0 transition-colors"><span class="material-symbols-outlined text-[15px]">add</span><span>Tambah</span></button>`)
        : (isMutSel
            ? `<button type="button" data-id="${esc(lot.ID_Stok)}" onclick="event.stopPropagation();WMSViewsOps.lotPickerPick('${scope}',this)" class="h-9 px-3 rounded-lg bg-secondary-container text-white font-bold text-[11px] flex items-center gap-1 shrink-0"><span class="material-symbols-outlined text-[15px]">check_circle</span><span>Terpilih</span></button>`
            : `<button type="button" data-id="${esc(lot.ID_Stok)}" onclick="event.stopPropagation();WMSViewsOps.lotPickerPick('${scope}',this)" class="h-9 px-3.5 rounded-lg bg-primary-container hover:bg-secondary-container text-white font-bold text-[11px] flex items-center gap-1 shrink-0 transition-colors"><span>Pilih Lot</span></button>`);

      const rowClickAttr = !isOut ? `data-id="${esc(lot.ID_Stok)}" onclick="WMSViewsOps.lotPickerPick('${scope}',this)"` : '';
      return `
        <div ${rowClickAttr} class="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors ${!isOut ? 'cursor-pointer' : ''} ${rowBg}">
          <div class="min-w-0 flex-1 space-y-1">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="px-2 py-0.5 rounded bg-primary-container text-white font-mono-data font-bold text-[11px]">${highlightEsc(meta.kode, hlTokens)}</span>
              ${meta.rakLabel ? `<span class="text-[10px] text-on-surface-variant font-medium">${highlightEsc(meta.rakLabel, hlTokens)}</span>` : ''}
              ${meta.tipe && meta.tipe !== 'Reguler' ? `<span class="px-1.5 py-0.5 rounded-full border text-[9px] font-bold ${tipeBadgeCls(meta.tipe)}">${esc(meta.tipe)}</span>` : ''}
              <span class="font-mono-data font-bold text-xs text-on-surface">${highlightEsc(lot.Kode_Barang, hlTokens)}</span>
              <span class="px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-900 font-mono-data text-[10px] font-bold">${highlightEsc(lot.No_PO_Internal || '-', hlTokens)}</span>
              ${lot.Brand ? `<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">${highlightEsc(lot.Brand, hlTokens)}</span>` : ''}
              ${lot.Remark === 'Allowance' ? `<span class="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[9px] font-bold">Allowance</span>` : ''}
            </div>
            <div class="text-xs text-on-surface flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span class="text-on-surface-variant">${highlightEsc(lot.Deskripsi || '-', hlTokens)}${lot.Nama_Mandarin ? ' <span class="text-sky-700">(' + highlightEsc(lot.Nama_Mandarin, hlTokens) + ')</span>' : ''}</span>
              <span class="text-slate-300">•</span>
              <span class="font-mono-data text-[11px] font-semibold text-on-surface">${highlightEsc(lot.Ukuran || '-', hlTokens)}</span>
              <span class="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-on-surface font-bold text-[11px]">${highlightEsc(lot.Warna || '-', hlTokens)}</span>
            </div>
          </div>
          <div class="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0 border-border-table/60">
            <div class="text-left sm:text-right">
              <div class="text-[9px] uppercase font-bold text-on-surface-variant">Saldo Aktif</div>
              <div class="font-mono-data text-xs font-extrabold text-emerald-700">${num(lot.Qty_Saldo)} ${esc(lot.Satuan)}</div>
            </div>
            ${actionBtn}
          </div>
        </div>`;
    }).join('');

    const remaining = data.matchedLots.length - visible.length;
    const moreBar = remaining > 0
      ? `<div class="px-3.5 py-2 bg-slate-50 border-t border-border-table flex flex-wrap items-center justify-between gap-2 text-[11px] text-on-surface-variant">
          <span>Menampilkan <strong>${visible.length}</strong> dari <strong>${data.matchedLots.length}</strong> lot — gunakan filter Lokator, PO, atau ketik warna untuk mempersempit hasil.</span>
          <button type="button" onclick="WMSViewsOps.lotPickerShowMore('${scope}')" class="h-7 px-3 rounded-lg bg-white border border-border-structural hover:bg-slate-100 font-bold text-primary-container">+ Tampilkan 50 lagi (${remaining} sisa)</button>
        </div>`
      : '';

    resEl.innerHTML = `<div class="max-h-72 overflow-y-auto divide-y divide-border-table wms-picker-scroll">${rowsHtml}</div>${moreBar}`;
  }

  function lotPickerOpenDrop(scope, field) {
    const p = _lotPickers[scope];
    if (!p) return;
    p.openDrop = field;
    updateLotPickerUI(scope);
  }
  function lotPickerToggleDrop(scope, field) {
    const p = _lotPickers[scope];
    if (!p) return;
    p.openDrop = (p.openDrop === field) ? '' : field;
    updateLotPickerUI(scope);
    if (p.openDrop) {
      const inp = document.getElementById(scope + (field === 'lok' ? 'LokInput' : 'PoInput'));
      if (inp) inp.focus();
    }
  }
  function lotPickerInput(scope, field, val) {
    const p = _lotPickers[scope];
    if (!p) return;
    p.limit = 50;
    if (field === 'lok') {
      p.lok = '';
      p.lokInput = val;
      p.openDrop = 'lok';
    } else if (field === 'po') {
      p.po = '';
      p.poInput = val;
      p.openDrop = 'po';
    } else if (field === 'q') {
      p.q = val;
      p.openDrop = '';
    }
    updateLotPickerUI(scope);
  }
  function lotPickerSelectLok(scope, btn) {
    const p = _lotPickers[scope];
    if (!p) return;
    const val = btn.getAttribute('data-val') || '';
    p.lok = val;
    p.lokInput = val;
    p.limit = 50;
    p.openDrop = '';
    const inp = document.getElementById(scope + 'LokInput');
    if (inp) inp.value = val;
    updateLotPickerUI(scope);
  }
  function lotPickerSelectPo(scope, btn) {
    const p = _lotPickers[scope];
    if (!p) return;
    const val = btn.getAttribute('data-val') || '';
    p.po = val;
    p.poInput = val;
    p.limit = 50;
    p.openDrop = '';
    const inp = document.getElementById(scope + 'PoInput');
    if (inp) inp.value = val;
    updateLotPickerUI(scope);
  }
  function lotPickerClearField(scope, field) {
    const p = _lotPickers[scope];
    if (!p) return;
    p.limit = 50;
    if (field === 'lok') {
      p.lok = '';
      p.lokInput = '';
      const inp = document.getElementById(scope + 'LokInput');
      if (inp) { inp.value = ''; inp.focus(); }
    } else if (field === 'po') {
      p.po = '';
      p.poInput = '';
      const inp = document.getElementById(scope + 'PoInput');
      if (inp) { inp.value = ''; inp.focus(); }
    } else if (field === 'q') {
      p.q = '';
      const inp = document.getElementById(scope + 'QInput');
      if (inp) { inp.value = ''; inp.focus(); }
    }
    p.openDrop = '';
    updateLotPickerUI(scope);
  }
  function lotPickerReset(scope) {
    resetLotPickerState(scope);
    ['LokInput', 'PoInput', 'QInput'].forEach(function (suf) {
      const inp = document.getElementById(scope + suf);
      if (inp) inp.value = '';
    });
    updateLotPickerUI(scope);
  }
  function lotPickerShowMore(scope) {
    const p = _lotPickers[scope];
    if (!p) return;
    p.limit += 50;
    updateLotPickerUI(scope);
  }
  function lotPickerKeydown(e, scope, field) {
    const p = _lotPickers[scope];
    if (!p) return;
    if (e.key === 'Escape') {
      p.openDrop = '';
      updateLotPickerUI(scope);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault(); // Cegah form utama tersubmit saat mengetik filter
      const data = computeLotPickerData(scope);
      if (field === 'lok') {
        if (data.lokSuggestions.length) {
          p.lok = data.lokSuggestions[0].kode;
          p.lokInput = p.lok;
          p.openDrop = '';
          const inp = document.getElementById(scope + 'LokInput');
          if (inp) inp.value = p.lok;
          updateLotPickerUI(scope);
        }
      } else if (field === 'po') {
        if (data.poSuggestions.length) {
          p.po = data.poSuggestions[0].po;
          p.poInput = p.po;
          p.openDrop = '';
          const inp = document.getElementById(scope + 'PoInput');
          if (inp) inp.value = p.po;
          updateLotPickerUI(scope);
        }
      } else if (field === 'q') {
        if (data.matchedLots.length === 1) {
          const single = data.matchedLots[0];
          if (scope === 'out') addLotToOutbound(single.ID_Stok);
          else if (scope === 'mut') selectMutasiLot(single.ID_Stok);
        }
      }
    }
  }
  function lotPickerPick(scope, btn) {
    const id = btn && btn.getAttribute('data-id');
    if (!id) return;
    if (scope === 'out') addLotToOutbound(id);
    else if (scope === 'mut') selectMutasiLot(id);
  }

  // Tutup dropdown combobox saat klik di luar
  document.addEventListener('click', function (e) {
    const inCombo = e.target && e.target.closest ? e.target.closest('[data-lot-combo]') : null;
    const activeComboId = inCombo ? inCombo.getAttribute('data-lot-combo') : '';
    ['out', 'mut'].forEach(function (scope) {
      const p = _lotPickers[scope];
      if (!p || !p.openDrop) return;
      if (activeComboId !== (scope + '-' + p.openDrop)) {
        p.openDrop = '';
        const drop1 = document.getElementById(scope + 'LokDrop');
        const drop2 = document.getElementById(scope + 'PoDrop');
        if (drop1) drop1.classList.add('hidden');
        if (drop2) drop2.classList.add('hidden');
      }
    });
    if (_returPicker.openDrop && activeComboId !== ('ret-' + _returPicker.openDrop)) {
      _returPicker.openDrop = '';
      const rd1 = document.getElementById('retLineDrop');
      const rd2 = document.getElementById('retPoDrop');
      if (rd1) rd1.classList.add('hidden');
      if (rd2) rd2.classList.add('hidden');
    }
  });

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
    const baseList = (st.packinglist.headers || []).filter(function (h) {
      if (_plFilter.sumber && h.Sumber !== _plFilter.sumber) return false;
      if (_plFilter.q) {
        const hay = (h.No_Packinglist + ' ' + (h.No_Kontainer || '') + ' ' + h.No_PO_Internal + ' ' + h.Supplier_Nama).toLowerCase();
        if (hay.indexOf(_plFilter.q.toLowerCase()) === -1) return false;
      }
      return true;
    });
    const list = baseList.filter(function (h) {
      if (_plFilter.status && h.Status_Bongkar !== _plFilter.status) return false;
      return true;
    });

    const isDoneStatus = function (h) {
      return String(h.Status_Bongkar || '').trim() === 'Selesai';
    };
    const countMenunggu = baseList.filter(function (h) { return String(h.Status_Bongkar || '').trim() === 'Menunggu Bongkar'; }).length;
    const countParsial = baseList.filter(function (h) { return String(h.Status_Bongkar || '').trim() === 'Parsial'; }).length;
    const totalDoneAll = baseList.filter(function (h) { return isDoneStatus(h); }).length;

    const pendingList = list.filter(function (h) { return !isDoneStatus(h); });
    const doneList = list.filter(function (h) { return isDoneStatus(h); });

    const showPending = !_plFilter.status || _plFilter.status !== 'Selesai';
    const showDone = !_plFilter.status || _plFilter.status === 'Selesai';
    const isDoneBodyVisible = !_plDoneCollapsed || _plFilter.status === 'Selesai';

    const pendingQtySum = pendingList.reduce(function (s, h) { return s + Number(h.Total_Qty || 0); }, 0);
    const doneQtySum = doneList.reduce(function (s, h) { return s + Number(h.Total_Qty || 0); }, 0);

    function statusBadgeClass(status) {
      const s = String(status || '').trim();
      if (s === 'Selesai') return 'bg-emerald-100 text-emerald-800';
      if (s === 'Parsial') return 'bg-sky-100 text-sky-800';
      return 'bg-amber-100 text-amber-800';
    }

    function renderMobileCards(items, isDone, emptyText) {
      if (!items.length) {
        return `<div class="p-6 text-center text-xs text-slate-400">${esc(emptyText)}</div>`;
      }
      return `<div class="p-3 grid grid-cols-1 gap-3">${items.map(function (h) {
        const primaryBtn = isDone
          ? `<button onclick="WMSViewsOps.openUnloading('${esc(h.No_Packinglist)}')" class="flex-1 h-10 rounded-lg border border-border-structural bg-slate-50 hover:bg-slate-100 text-on-surface font-bold text-xs inline-flex items-center justify-center gap-1"><span class="material-symbols-outlined text-[16px]">visibility</span><span>${tr('btn_view_detail')}</span></button>`
          : `<button onclick="WMSViewsOps.openUnloading('${esc(h.No_Packinglist)}')" class="flex-1 h-10 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs">${tr('btn_validate_unload')}</button>`;
        return `
          <div class="rounded-xl border ${isDone ? 'border-border-table bg-white' : 'border-amber-200/90 bg-amber-50/20'} p-3.5 space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <div>
                <span class="font-mono-data font-bold text-sm text-on-surface">${esc(h.No_Packinglist)}</span>
                <span class="ml-1.5 font-mono-data text-[10px] text-slate-500">${esc(String(h.Tgl_Packinglist || '').slice(0, 10))}</span>
                ${h.No_Kontainer ? `<div class="font-mono-data text-[11px] text-slate-500">Kontainer: ${esc(h.No_Kontainer)}</div>` : ''}
              </div>
              <div class="flex gap-1 shrink-0">
                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${h.Sumber === 'Import' ? 'bg-sky-100 text-sky-800' : 'bg-emerald-100 text-emerald-800'}">${esc(h.Sumber)}</span>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${statusBadgeClass(h.Status_Bongkar)}">${esc(h.Status_Bongkar)}</span>
              </div>
            </div>
            <div class="text-xs text-on-surface-variant">
              <div>PO: <strong class="font-mono-data text-on-surface">${esc(h.No_PO_Internal)}</strong> • ${esc(h.Supplier_Nama || h.Supplier_ID)}</div>
              <div class="mt-0.5">Item: <strong>${num(h.Total_Item)}</strong> • Qty: <strong class="font-mono-data">${num(h.Total_Qty)}</strong> • Nilai: <strong class="font-mono-data text-emerald-700">${rp(h.Total_Nilai)}</strong></div>
            </div>
            <div class="flex gap-2 pt-1">
              ${primaryBtn}
              ${owner ? `<button onclick="WMSViewsOps.openAddPackinglistModal('${esc(h.No_Packinglist)}')" class="h-10 px-3 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 font-bold text-xs">Edit</button>` : ''}
              <button onclick="WMSApp.openReport('packinglist','${esc(h.No_Packinglist)}')" class="h-10 px-3 rounded-lg border border-primary-container text-primary-container font-bold text-xs">PDF</button>
            </div>
          </div>`;
      }).join('')}</div>`;
    }

    function renderDesktopTable(items, isDone, emptyText) {
      return `
        <div class="hidden md:block overflow-x-auto">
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
              ${items.map(function (h) {
                const actionBtn = isDone
                  ? `<button onclick="WMSViewsOps.openUnloading('${esc(h.No_Packinglist)}')" class="h-8 px-2.5 rounded-lg border border-border-structural bg-slate-50 hover:bg-slate-100 text-on-surface font-bold text-[11px] inline-flex items-center gap-1"><span class="material-symbols-outlined text-[14px]">visibility</span>${tr('btn_view_detail')}</button>`
                  : `<button onclick="WMSViewsOps.openUnloading('${esc(h.No_Packinglist)}')" class="h-8 px-3 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-[11px]">${tr('btn_validate_unload')}</button>`;
                return `<tr class="${isDone ? '' : 'bg-amber-50/20'}">
                  <td class="px-4 py-3"><div class="font-mono-data font-bold text-on-surface">${esc(h.No_Packinglist)}</div><div class="text-[10px] font-mono-data text-slate-500">${esc(String(h.Tgl_Packinglist || '').slice(0, 10))}</div></td>
                  <td class="px-4 py-3 font-mono-data font-semibold text-slate-700">${esc(h.No_Kontainer || '-')}</td>
                  <td class="px-4 py-3"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${h.Sumber === 'Import' ? 'bg-sky-100 text-sky-800' : 'bg-emerald-100 text-emerald-800'}">${esc(h.Sumber)}</span></td>
                  <td class="px-4 py-3">${esc(h.Supplier_Nama || h.Supplier_ID)}</td>
                  <td class="px-4 py-3 font-mono-data">${esc(h.No_PO_Internal)}</td>
                  <td class="px-4 py-3 font-mono-data text-right">${num(h.Total_Item)} / <strong>${num(h.Total_Qty)}</strong></td>
                  <td class="px-4 py-3 font-mono-data text-right font-bold text-emerald-700">${rp(h.Total_Nilai)}</td>
                  <td class="px-4 py-3"><span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold ${statusBadgeClass(h.Status_Bongkar)}">${esc(h.Status_Bongkar)}</span></td>
                  <td class="px-4 py-3 text-right whitespace-nowrap space-x-1">
                    ${owner ? `<button onclick="WMSViewsOps.openAddPackinglistModal('${esc(h.No_Packinglist)}')" class="h-8 px-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 hover:bg-amber-100 font-bold text-[11px] inline-flex items-center gap-1"><span class="material-symbols-outlined text-[14px]">edit</span>Edit</button>` : ''}
                    ${actionBtn}
                    <button onclick="WMSApp.openReport('packinglist','${esc(h.No_Packinglist)}')" class="h-8 px-2.5 rounded-lg border border-border-structural hover:bg-slate-50 font-bold text-[11px]">PDF</button>
                  </td>
                </tr>`;
              }).join('') || `<tr><td colspan="9" class="px-4 py-7 text-center text-slate-400">${esc(emptyText)}</td></tr>`}
            </tbody>
          </table>
        </div>`;
    }

    const html = `
      <div class="wms-view-enter space-y-5">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-base font-bold text-on-surface">${tr('nav_packinglist')}</h2>
            <p class="text-xs text-on-surface-variant">${tr('sub_packinglist')}</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" onclick="DocEngineUI.exportQuickRekap('masuk','xlsx')" class="h-11 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[18px]">table_view</span>
              <span>Rekap Masuk (Excel)</span>
            </button>
            <button type="button" onclick="WMSApp.openReport('rekap_masuk','')" class="h-11 px-3 rounded-lg border border-border-structural bg-white hover:bg-slate-50 text-on-surface font-bold text-xs flex items-center gap-1">
              <span class="material-symbols-outlined text-[17px]">filter_alt</span>
              <span>Filter Rekap</span>
            </button>
            <button onclick="WMSViewsOps.openAddPackinglistModal()" class="h-11 px-4 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-xs flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[18px]">add_box</span>
              <span>${tr('btn_add_pl')}</span>
            </button>
          </div>
        </div>

        <!-- Filter Bar + Quick Status Pills -->
        <div class="wms-card p-3.5 space-y-3">
          <div class="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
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
          <div class="flex flex-wrap items-center gap-2 pt-1 border-t border-border-table text-[11px]">
            <button type="button" onclick="WMSViewsOps.setPlFilter('status','')" class="h-8 px-3 rounded-full font-bold inline-flex items-center gap-1.5 transition-colors ${!_plFilter.status ? 'bg-primary-container text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'}">
              <span>Semua</span>
              <span class="px-1.5 py-0.5 rounded-full text-[10px] font-mono-data ${!_plFilter.status ? 'bg-white/20 text-white' : 'bg-white text-slate-700'}">${baseList.length}</span>
            </button>
            <button type="button" onclick="WMSViewsOps.setPlFilter('status','Menunggu Bongkar')" class="h-8 px-3 rounded-full font-bold inline-flex items-center gap-1.5 transition-colors ${_plFilter.status === 'Menunggu Bongkar' ? 'bg-amber-600 text-white' : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200'}">
              <span class="material-symbols-outlined text-[15px]">pending_actions</span>
              <span>Menunggu Bongkar</span>
              <span class="px-1.5 py-0.5 rounded-full text-[10px] font-mono-data ${_plFilter.status === 'Menunggu Bongkar' ? 'bg-white/20 text-white' : 'bg-amber-200/80 text-amber-950'}">${countMenunggu}</span>
            </button>
            ${countParsial > 0 ? `
            <button type="button" onclick="WMSViewsOps.setPlFilter('status','Parsial')" class="h-8 px-3 rounded-full font-bold inline-flex items-center gap-1.5 transition-colors ${_plFilter.status === 'Parsial' ? 'bg-sky-600 text-white' : 'bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200'}">
              <span class="material-symbols-outlined text-[15px]">hourglass_top</span>
              <span>Parsial</span>
              <span class="px-1.5 py-0.5 rounded-full text-[10px] font-mono-data ${_plFilter.status === 'Parsial' ? 'bg-white/20 text-white' : 'bg-sky-200/80 text-sky-950'}">${countParsial}</span>
            </button>` : ''}
            <button type="button" onclick="WMSViewsOps.setPlFilter('status','Selesai')" class="h-8 px-3 rounded-full font-bold inline-flex items-center gap-1.5 transition-colors ${_plFilter.status === 'Selesai' ? 'bg-emerald-600 text-white' : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200'}">
              <span class="material-symbols-outlined text-[15px]">check_circle</span>
              <span>Selesai</span>
              <span class="px-1.5 py-0.5 rounded-full text-[10px] font-mono-data ${_plFilter.status === 'Selesai' ? 'bg-white/20 text-white' : 'bg-emerald-200/80 text-emerald-950'}">${totalDoneAll}</span>
            </button>
          </div>
        </div>

        <!-- SEKSI 1: ANTREAN MENUNGGU BONGKAR / PARSIAL -->
        ${showPending ? `
        <section class="wms-card overflow-hidden border-t-[3px] border-t-semantic-amber shadow-sm">
          <div class="px-4 py-3 bg-amber-50/85 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2.5">
              <div class="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <span class="material-symbols-outlined text-[20px]">pending_actions</span>
              </div>
              <div>
                <div class="flex items-center gap-2 flex-wrap">
                  <h3 class="text-sm font-extrabold text-amber-950">${tr('pl_sec_pending')}</h3>
                  <span class="px-2 py-0.5 rounded-full text-[11px] font-mono-data font-bold ${pendingList.length ? 'bg-amber-600 text-white' : 'bg-slate-200 text-slate-700'}">${pendingList.length} PL</span>
                </div>
                <p class="text-[11px] text-amber-900/80">${tr('pl_sec_pending_sub')}</p>
              </div>
            </div>
            ${pendingList.length ? `<div class="text-[11px] font-mono-data font-bold text-amber-900 bg-white/80 border border-amber-200 px-2.5 py-1 rounded-lg">Total Qty: ${num(pendingQtySum)}</div>` : ''}
          </div>

          <div class="md:hidden">${renderMobileCards(pendingList, false, tr('pl_empty_pending'))}</div>
          ${renderDesktopTable(pendingList, false, tr('pl_empty_pending'))}
        </section>` : ''}

        <!-- PEMISAH VISUAL ANTARA ANTREAN BONGKAR & SELESAI -->
        ${showPending && showDone ? `
        <div class="flex items-center gap-3 py-1 select-none" aria-hidden="true">
          <div class="h-px flex-1 bg-slate-300"></div>
          <span class="px-3 py-1 rounded-full bg-slate-200/80 text-[10px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1">
            <span class="material-symbols-outlined text-[14px] text-emerald-700">task_alt</span>
            <span>Riwayat Selesai Dibongkar</span>
          </span>
          <div class="h-px flex-1 bg-slate-300"></div>
        </div>` : ''}

        <!-- SEKSI 2: SUDAH SELESAI DIBONGKAR -->
        ${showDone ? `
        <section class="wms-card overflow-hidden border-t-[3px] border-t-semantic-emerald">
          <div class="px-4 py-3 bg-emerald-50/75 border-b border-emerald-200 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2.5">
              <div class="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <span class="material-symbols-outlined text-[20px]">check_circle</span>
              </div>
              <div>
                <div class="flex items-center gap-2 flex-wrap">
                  <h3 class="text-sm font-extrabold text-emerald-950">${tr('pl_sec_done')}</h3>
                  <span class="px-2 py-0.5 rounded-full text-[11px] font-mono-data font-bold bg-emerald-600 text-white">${doneList.length} PL</span>
                </div>
                <p class="text-[11px] text-emerald-900/80">${tr('pl_sec_done_sub')}</p>
              </div>
            </div>
            <div class="flex items-center gap-2">
              ${doneList.length ? `<div class="hidden sm:block text-[11px] font-mono-data font-bold text-emerald-900 bg-white/80 border border-emerald-200 px-2.5 py-1 rounded-lg">Total Qty: ${num(doneQtySum)}</div>` : ''}
              ${_plFilter.status !== 'Selesai' ? `
                <button type="button" onclick="WMSViewsOps.togglePlDoneSection()" class="h-8 px-2.5 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-900 font-bold text-[11px] inline-flex items-center gap-1">
                  <span class="material-symbols-outlined text-[16px]">${isDoneBodyVisible ? 'expand_less' : 'expand_more'}</span>
                  <span>${isDoneBodyVisible ? tr('btn_hide_section') : tr('btn_show_section')}</span>
                </button>` : ''}
            </div>
          </div>

          ${isDoneBodyVisible ? `
            <div class="md:hidden">${renderMobileCards(doneList, true, tr('pl_empty_done'))}</div>
            ${renderDesktopTable(doneList, true, tr('pl_empty_done'))}
          ` : `
            <div class="px-4 py-3 text-xs text-slate-500 flex items-center justify-between bg-slate-50/70">
              <span>${doneList.length} Packinglist selesai disembunyikan agar fokus pada antrean bongkar.</span>
              <button type="button" onclick="WMSViewsOps.togglePlDoneSection()" class="font-bold text-emerald-700 hover:underline">${tr('btn_show_section')}</button>
            </div>
          `}
        </section>` : ''}
      </div>
    `;
    document.getElementById('mainContent').innerHTML = html;
  }

  function togglePlDoneSection() {
    _plDoneCollapsed = !_plDoneCollapsed;
    renderPackinglist();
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

  function syncOutboundForm() {
    const t = document.getElementById('outTujuan');
    const pm = document.getElementById('outPeminta');
    const pn = document.getElementById('outPenyiap');
    const ct = document.getElementById('outCatatan');
    if (t) _outboundForm.tujuan = t.value;
    if (pm) _outboundForm.peminta = pm.value;
    if (pn) _outboundForm.penyiap = pn.value;
    if (ct) _outboundForm.catatan = ct.value;
  }

  function buildOutboundCartRowsHtml() {
    if (!_outboundCart.length) {
      return '<tr><td colspan="6" class="px-4 py-8 text-center text-slate-400">Belum ada item di keranjang pengeluaran. Filter Lokator/PO/Warna di atas lalu klik <strong>+ Tambah</strong>, atau Scan QR Lot.</td></tr>';
    }
    const lokMap = buildLokatorLookup();
    return _outboundCart.map(function (c, idx) {
      const over = Number(c.Qty_Keluar) > Number(c.lot.Qty_Saldo);
      const meta = getLotLokMeta(c.lot, lokMap);
      return `<tr data-cart-id="${esc(c.ID_Stok)}">
        <td class="px-3 py-2.5">
          <div class="font-mono-data font-bold text-on-surface">${esc(c.lot.Kode_Lokator)}</div>
          ${meta.rakLabel ? `<div class="text-[10px] text-slate-500">${esc(meta.rakLabel)}</div>` : ''}
        </td>
        <td class="px-3 py-2.5 font-mono-data"><strong>${esc(c.lot.Kode_Barang)}</strong><div class="text-[10px] text-slate-500">${esc(c.lot.No_PO_Internal)}</div></td>
        <td class="px-3 py-2.5">
          <div class="font-medium text-on-surface">${esc(c.lot.Brand)}${c.lot.Deskripsi ? ' — ' + esc(c.lot.Deskripsi) : ''}</div>
          <div class="text-[11px] text-on-surface-variant">${esc(c.lot.Ukuran)} / <strong class="text-on-surface">${esc(c.lot.Warna)}</strong></div>
        </td>
        <td class="px-3 py-2.5 font-mono-data text-right font-bold text-emerald-700">${num(c.lot.Qty_Saldo)} ${esc(c.lot.Satuan)}</td>
        <td class="px-3 py-2.5">
          <input data-cart-qty="${esc(c.ID_Stok)}" type="number" min="0.01" max="${c.lot.Qty_Saldo}" step="any" value="${c.Qty_Keluar}" oninput="WMSViewsOps.updOutboundQty(${idx},this.value,this)" class="w-full h-10 rounded-lg font-mono-data font-bold text-xs ${over ? 'border-2 border-red-600 bg-red-50' : 'border-border-structural'}" required />
        </td>
        <td class="px-3 py-2.5 text-right"><button type="button" onclick="WMSViewsOps.delOutboundItem(${idx})" class="text-red-600 hover:bg-red-50 rounded-lg p-1.5" title="Hapus dari keranjang"><span class="material-symbols-outlined text-[18px]">delete</span></button></td>
      </tr>`;
    }).join('');
  }

  function renderOutboundCartOnly() {
    const tbody = document.getElementById('outCartTbody');
    if (tbody) tbody.innerHTML = buildOutboundCartRowsHtml();
    const badge = document.getElementById('outCartCount');
    if (badge) badge.textContent = _outboundCart.length + ' item';
    updateLotPickerUI('out');
  }

  function focusOutboundCartLot(btn) {
    const id = btn && btn.getAttribute('data-id');
    if (!id) return;
    const all = document.querySelectorAll('[data-cart-qty]');
    for (let i = 0; i < all.length; i++) {
      if (all[i].getAttribute('data-cart-qty') === id) {
        all[i].scrollIntoView({ behavior: 'smooth', block: 'center' });
        all[i].focus();
        try { all[i].select(); } catch (e) {}
        break;
      }
    }
  }

  function renderOutbound() {
    const st = global.WMSApp.state;
    const owner = isOwnerUser();
    const lines = st.masters.produksi || [];
    const curTujuan = _outboundForm.tujuan || (lines[0] ? lines[0].Nama_Line : '');
    const curPenyiap = _outboundForm.penyiap !== '' ? _outboundForm.penyiap : ((st.user && st.user.nama) || '');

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
              <select id="outTujuan" required onchange="WMSViewsOps.syncOutboundForm()" class="w-full h-11 rounded-lg border-border-structural text-xs font-bold">
                ${lines.map(function (l) { return `<option value="${esc(l.Nama_Line)}" ${sameKey(curTujuan, l.Nama_Line) ? 'selected' : ''}>${esc(l.Nama_Line)} (${esc(l.Kategori_Unit)})</option>`; }).join('')}
              </select>
            </div>
            <div>
              <label class="block text-xs font-bold mb-1">Nama Peminta Material (Produksi) *</label>
              <input id="outPeminta" required type="text" value="${esc(_outboundForm.peminta)}" oninput="WMSViewsOps.syncOutboundForm()" placeholder="Nama leader / operator produksi..." class="w-full h-11 rounded-lg border-border-structural text-xs" />
            </div>
            <div>
              <label class="block text-xs font-bold mb-1">Nama Penyiap (Staff Gudang) *</label>
              <input id="outPenyiap" required type="text" value="${esc(curPenyiap)}" oninput="WMSViewsOps.syncOutboundForm()" class="w-full h-11 rounded-lg border-border-structural text-xs" />
            </div>
            <div>
              <label class="block text-xs font-bold mb-1">Catatan / No. SPK</label>
              <input id="outCatatan" type="text" value="${esc(_outboundForm.catatan)}" oninput="WMSViewsOps.syncOutboundForm()" placeholder="Shift 1 / SPK..." class="w-full h-11 rounded-lg border-border-structural text-xs" />
            </div>
          </div>

          <div class="wms-card p-4 space-y-4">
            ${buildLotPickerHtml('out', {
              title: 'Pilih Lot Stok Aktif untuk Dikeluarkan',
              scanFn: 'WMSViewsOps.scanAddOutbound()',
              scanLabel: 'Scan Barcode/QR Lot'
            })}

            <div class="space-y-2">
              <div class="flex items-center justify-between">
                <span class="text-xs font-bold uppercase tracking-wider text-on-surface flex items-center gap-1.5">
                  <span class="material-symbols-outlined text-[17px] text-secondary-container">shopping_cart_checkout</span>
                  <span>Keranjang Pengeluaran</span>
                  <span id="outCartCount" class="px-2 py-0.5 rounded-full bg-orange-100 text-secondary-container font-mono-data text-[10px] font-extrabold">${_outboundCart.length} item</span>
                </span>
              </div>
              <div class="overflow-x-auto rounded-xl border border-border-table">
                <table class="wms-table w-full text-left text-xs">
                  <thead>
                    <tr>
                      <th class="px-3 py-2">Lokator Asal</th><th class="px-3 py-2">PO Internal &amp; Kode</th>
                      <th class="px-3 py-2">Material / Uk / Warna</th><th class="px-3 py-2 text-right">Saldo</th>
                      <th class="px-3 py-2 w-36">Qty Keluar *</th><th class="px-3 py-2"></th>
                    </tr>
                  </thead>
                  <tbody id="outCartTbody">
                    ${buildOutboundCartRowsHtml()}
                  </tbody>
                </table>
              </div>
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
        <div class="wms-card overflow-hidden">
          <div class="px-4 py-3 border-b border-border-table bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div class="text-xs font-bold uppercase tracking-wider text-on-surface">Riwayat Pengeluaran ke Produksi (${(st.transaksi.keluar || []).length} baris)</div>
              <div class="text-[11px] text-on-surface-variant">Unduh langsung seluruh rekap barang keluar ke Excel (.xlsx) atau buka filter tanggal &amp; line di Pusat Laporan.</div>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" onclick="DocEngineUI.exportQuickRekap('keluar','xlsx')" class="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5">
                <span class="material-symbols-outlined text-[17px]">table_view</span>
                <span>Unduh Rekap Keluar (Excel)</span>
              </button>
              <button type="button" onclick="WMSApp.openReport('rekap_keluar','')" class="h-9 px-3 rounded-lg border border-border-structural bg-white hover:bg-slate-50 text-on-surface font-bold text-xs flex items-center gap-1">
                <span class="material-symbols-outlined text-[16px]">filter_alt</span>
                <span>Filter Tanggal &amp; Preview</span>
              </button>
            </div>
          </div>
          <div class="overflow-x-auto">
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
                    ${owner ? `<button onclick='WMSViewsOps.openEditOutboundModal(${JSON.stringify(r).replace(/'/g, "&#39;")})' class="h-8 px-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 hover:bg-amber-100 font-bold text-[11px] inline-flex items-center gap-1"><span class="material-symbols-outlined text-[14px]">edit</span>Edit</button><button onclick='WMSViewsOps.openCancelOutboundModal(${JSON.stringify(r).replace(/'/g, "&#39;")})' class="h-8 px-2.5 rounded-lg bg-red-50 border border-red-300 text-red-700 hover:bg-red-100 font-bold text-[11px] inline-flex items-center gap-1"><span class="material-symbols-outlined text-[14px]">cancel</span>Cancel</button>` : ''}
                    <button onclick="WMSApp.openReport('outbound','${esc(r.No_Slip_Keluar)}')" class="h-8 px-2.5 rounded-lg border border-primary-container text-primary-container font-bold text-[11px]">PDF A4</button>
                  </td>
                </tr>`;
              }).join('') || '<tr><td colspan="7" class="px-4 py-8 text-center text-slate-400">Belum ada transaksi pengeluaran.</td></tr>'}
            </tbody>
          </table>
          </div>
        </div>`}
      </div>
    `;
    document.getElementById('mainContent').innerHTML = html;
    if (_outboundTab === 'form') updateLotPickerUI('out');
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

  function openCancelOutboundModal(row) {
    if (!isOwnerUser()) {
      global.WMSApp.toast('Hanya Owner yang dapat membatalkan transaksi pengeluaran.', 'error');
      return;
    }
    const allSlipRows = (global.WMSApp.state.transaksi.keluar || []).filter(function (x) {
      return sameKey(x.No_Slip_Keluar, row.No_Slip_Keluar);
    });
    const multiCount = allSlipRows.length;
    const totalSlipQty = allSlipRows.reduce(function (a, b) { return a + Number(b.Qty_Keluar || 0); }, 0);

    global.WMSApp.openModal(`
      <div class="px-5 py-4 bg-semantic-crimson text-white flex items-center justify-between">
        <div class="flex items-center gap-2">
          <span class="material-symbols-outlined text-[20px]">cancel</span>
          <div>
            <h3 class="font-bold text-sm">Cancel Transaksi Pengeluaran (Owner)</h3>
            <p class="text-[11px] text-red-100 font-mono-data">${esc(row.No_Slip_Keluar)} • ${esc(row.Tujuan_Produksi)}</p>
          </div>
        </div>
        <button onclick="WMSApp.closeModal()" class="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center"><span class="material-symbols-outlined">close</span></button>
      </div>
      <form onsubmit="WMSViewsOps.submitCancelOutbound(event,'${esc(row.No_Slip_Keluar)}','${esc(row.ID_Stok)}')" class="p-5 space-y-4">
        <div class="p-3.5 rounded-xl bg-red-50 border border-red-200 space-y-1.5 text-xs">
          <div class="font-bold text-red-900 flex items-center gap-1.5">
            <span class="material-symbols-outlined text-[16px]">restore</span>
            <span>Saldo stok akan otomatis dikembalikan ke lokator asal</span>
          </div>
          <div class="text-on-surface font-mono-data">
            Material: <strong>${esc(row.Kode_Barang)}</strong> (${esc(row.No_PO_Internal || '-')})
          </div>
          <div class="text-on-surface-variant">
            ${esc(row.Brand || '')}${row.Deskripsi ? ' — ' + esc(row.Deskripsi) : ''} • ${esc(row.Ukuran || '-')} / <strong>${esc(row.Warna || '-')}</strong>
          </div>
          <div class="text-on-surface-variant">
            Lokator Asal: <strong class="font-mono-data text-on-surface">${esc(row.Kode_Lokator_Asal)}</strong> • Qty Dikembalikan: <strong class="font-mono-data text-emerald-700">+${num(row.Qty_Keluar)} ${esc(row.Satuan)}</strong>
          </div>
        </div>

        ${multiCount > 1 ? `
        <div class="space-y-2">
          <label class="block text-xs font-bold text-on-surface">Cakupan Pembatalan (Slip ini memiliki ${multiCount} item)</label>
          <label class="flex items-start gap-2 p-2.5 rounded-lg border border-border-structural bg-white cursor-pointer text-xs">
            <input type="radio" name="cancelScope" value="item" checked class="mt-0.5 text-semantic-crimson" />
            <span><strong>Hanya item ini saja</strong> (1 baris — kembalikan +${num(row.Qty_Keluar)} ${esc(row.Satuan)})</span>
          </label>
          <label class="flex items-start gap-2 p-2.5 rounded-lg border border-red-200 bg-red-50/40 cursor-pointer text-xs">
            <input type="radio" name="cancelScope" value="slip" class="mt-0.5 text-semantic-crimson" />
            <span><strong>Seluruh Slip ${esc(row.No_Slip_Keluar)}</strong> (${multiCount} item sekaligus — total +${num(totalSlipQty)})</span>
          </label>
        </div>` : ''}

        <div>
          <label class="block text-xs font-bold mb-1">Alasan Pembatalan * <span class="font-normal text-on-surface-variant">(tercatat di Audit Log)</span></label>
          <input name="Alasan" required type="text" placeholder="Contoh: Salah pilih line produksi / salah input qty / batal produksi..." class="w-full h-10 rounded-lg border-border-structural text-xs" />
        </div>

        <div class="flex justify-end gap-2 pt-2 border-t border-border-table">
          <button type="button" onclick="WMSApp.closeModal()" class="h-10 px-4 rounded-lg border border-border-structural text-xs font-bold">Tutup</button>
          <button type="submit" class="h-10 px-5 rounded-lg bg-semantic-crimson hover:bg-red-700 text-white font-bold text-xs flex items-center gap-1.5">
            <span class="material-symbols-outlined text-[16px]">delete_sweep</span>Ya, Batalkan &amp; Kembalikan Stok
          </button>
        </div>
      </form>`, 'max-w-md');
  }

  async function submitCancelOutbound(e, noSlip, idStok) {
    e.preventDefault();
    const form = e.target;
    const fd = new FormData(form);
    const alasan = String(fd.get('Alasan') || '').trim();
    const cancelAllSlip = fd.get('cancelScope') === 'slip';
    if (!alasan) { global.WMSApp.toast('Alasan pembatalan wajib diisi.', 'warning'); return; }

    setSubmitBusy(form, true, 'Membatalkan & Mengembalikan Stok...');
    try {
      const res = await global.WMSApi.call('outbound.cancel', {
        No_Slip_Keluar: noSlip,
        ID_Stok: idStok,
        cancelAllSlip: cancelAllSlip,
        Alasan: alasan
      });
      if (!res.success) { global.WMSApp.toast(res.message, 'error'); return; }
      global.WMSApp.closeModal();
      global.WMSApp.toast(res.message, 'success');
      await global.WMSApp.refreshData(true);
      renderOutbound();
    } catch (err) {
      global.WMSApp.toast('Gagal membatalkan transaksi: ' + err.message, 'error');
    } finally {
      setSubmitBusy(form, false);
    }
  }

  function setOutboundTab(t) { syncOutboundForm(); _outboundTab = t; renderOutbound(); }
  function addLotToOutbound(code) {
    const q = normText(code);
    const active = getActiveLots();
    const lot = active.find(function (s) { return normText(s.ID_Stok) === q; })
      || active.find(function (s) { return normText(s.Kode_Barang) === q; });
    if (!lot) { global.WMSApp.toast('Lot/Kode "' + code + '" tidak ditemukan atau saldo 0.', 'error'); return; }
    if (_outboundCart.some(function (c) { return sameKey(c.ID_Stok, lot.ID_Stok); })) { global.WMSApp.toast('Lot sudah ada di keranjang.', 'info'); return; }
    _outboundCart.push({ lot: lot, ID_Stok: lot.ID_Stok, Qty_Keluar: 1 });
    if (document.getElementById('outCartTbody')) renderOutboundCartOnly();
    else renderOutbound();
    const label = lot.Kode_Barang || lot.Deskripsi || lot.ID_Stok;
    global.WMSApp.toast('Ditambahkan: ' + label + ' (' + lot.Kode_Lokator + ' • ' + (lot.Warna || '-') + ')', 'success');
  }
  function addSelectedOutbound() {
    const el = document.getElementById('outPickLot');
    if (el && el.value) addLotToOutbound(el.value);
  }
  function scanAddOutbound() { global.WMSScanner.openScanModal('Scan Barcode/QR Lot untuk Pengeluaran', addLotToOutbound); }
  function updOutboundQty(idx, val, inpEl) {
    if (!_outboundCart[idx]) return;
    const qVal = Number(val || 0);
    _outboundCart[idx].Qty_Keluar = qVal;
    if (inpEl) {
      const over = qVal > Number(_outboundCart[idx].lot.Qty_Saldo);
      inpEl.classList.toggle('border-2', over);
      inpEl.classList.toggle('border-red-600', over);
      inpEl.classList.toggle('bg-red-50', over);
      inpEl.classList.toggle('border-border-structural', !over);
    }
  }
  function delOutboundItem(idx) {
    _outboundCart.splice(idx, 1);
    if (document.getElementById('outCartTbody')) renderOutboundCartOnly();
    else renderOutbound();
  }
  function clearOutbound() {
    _outboundCart = [];
    _outboundForm = { tujuan: '', peminta: '', penyiap: '', catatan: '' };
    resetLotPickerState('out');
    renderOutbound();
  }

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
      _outboundForm = { tujuan: '', peminta: '', penyiap: '', catatan: '' };
      resetLotPickerState('out');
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
  // 4. RETUR BARANG DARI PRODUKSI (PILIH DARI RIWAYAT BARANG KELUAR + CAP QTY
  //    + AUTO-LOKATOR + MODE DARURAT OWNER DARI MASTER MATERIAL)
  // ==========================================================================
  function makeOutboundReturnKey(tx) {
    return [
      normText(tx.No_Slip_Keluar),
      normText(tx.ID_Stok || ''),
      normText(tx.Kode_Barang),
      normText(tx.No_PO_Internal),
      normText(tx.Ukuran),
      normText(tx.Warna)
    ].join('|');
  }

  function getOutboundReturnItems() {
    const st = global.WMSApp.state;
    const keluar = (st.transaksi && st.transaksi.keluar) || [];
    const retur = (st.transaksi && st.transaksi.retur) || [];

    // Hitung total qty yang sudah diretur per referensi slip + material
    const returnedByRef = {};
    retur.forEach(function (r) {
      const alasan = String(r.Alasan_Retur || '');
      const m = alasan.match(/\[Ref:\s*([^\]]+)\]/i);
      if (!m) return;
      const slipRef = normText(m[1]);
      const matchKey = [
        slipRef,
        normText(r.Kode_Barang),
        normText(r.No_PO_Internal),
        normText(r.Ukuran),
        normText(r.Warna)
      ].join('|');
      returnedByRef[matchKey] = (returnedByRef[matchKey] || 0) + Number(r.Qty_Retur || 0);
    });

    const seenKeyCount = {};
    const items = keluar.map(function (tx) {
      const baseKey = makeOutboundReturnKey(tx);
      seenKeyCount[baseKey] = (seenKeyCount[baseKey] || 0) + 1;
      const uniqueKey = seenKeyCount[baseKey] > 1 ? (baseKey + '#' + seenKeyCount[baseKey]) : baseKey;
      const refMatchKey = [
        normText(tx.No_Slip_Keluar),
        normText(tx.Kode_Barang),
        normText(tx.No_PO_Internal),
        normText(tx.Ukuran),
        normText(tx.Warna)
      ].join('|');
      const qtyDikirim = Number(tx.Qty_Keluar || 0);
      const qtySudahRetur = Number(returnedByRef[refMatchKey] || 0);
      const sisaRetur = Math.max(0, Math.round((qtyDikirim - qtySudahRetur) * 10000) / 10000);
      return {
        key: uniqueKey,
        tx: tx,
        qtyDikirim: qtyDikirim,
        qtySudahRetur: qtySudahRetur,
        sisaRetur: sisaRetur
      };
    });

    // Item yang masih memiliki sisa retur tampil di atas; item yang sudah retur penuh di bawah
    const avail = items.filter(function (x) { return x.sisaRetur > 0; });
    const done = items.filter(function (x) { return x.sisaRetur <= 0; });
    return avail.concat(done);
  }

  function resetReturPickerState() {
    _returPicker.line = '';
    _returPicker.lineInput = '';
    _returPicker.poSlip = '';
    _returPicker.poSlipInput = '';
    _returPicker.q = '';
    _returPicker.limit = 50;
    _returPicker.openDrop = '';
  }

  function syncReturForm() {
    const pg = document.getElementById('retPengembali');
    const pn = document.getElementById('retPenerima');
    const lk = document.getElementById('retLok');
    const qt = document.getElementById('retQty');
    const kd = document.getElementById('retKondisi');
    const al = document.getElementById('retAlasan');
    const am = document.getElementById('retMasterAsal');
    const pm = document.getElementById('retMasterPo');
    if (pg) _returForm.pengembali = pg.value;
    if (pn) _returForm.penerima = pn.value;
    if (lk) _returForm.lokTujuan = lk.value;
    if (qt) _returForm.qty = qt.value;
    if (kd) _returForm.kondisi = kd.value;
    if (al) _returForm.alasan = al.value;
    if (am) _returForm.asalMaster = am.value;
    if (pm) _returForm.poMaster = pm.value;
  }

  function computeReturPickerData() {
    const allItems = getOutboundReturnItems();
    const p = _returPicker;

    // 1. Kumpulkan Unit Produksi yang pernah menerima barang
    const lineAgg = {};
    allItems.forEach(function (it) {
      const ln = String(it.tx.Tujuan_Produksi || '').trim();
      const k = normText(ln);
      if (!k) return;
      if (!lineAgg[k]) lineAgg[k] = { line: ln, count: 0, availCount: 0, searchLower: ln.toLowerCase() };
      lineAgg[k].count++;
      if (it.sisaRetur > 0) lineAgg[k].availCount++;
    });
    const allLines = Object.keys(lineAgg).map(function (k) { return lineAgg[k]; }).sort(function (a, b) {
      return a.line.localeCompare(b.line, 'id', { numeric: true, sensitivity: 'base' });
    });

    if (p.line && !lineAgg[normText(p.line)]) {
      p.line = '';
      p.lineInput = '';
      const el = document.getElementById('retLineInput');
      if (el) el.value = '';
    }

    // Filter Langkah 1: Unit Produksi
    let afterLine = allItems;
    const lineTokens = (!p.line && p.lineInput.trim()) ? tokenizeSearch(p.lineInput) : [];
    if (p.line) {
      const tLine = normText(p.line);
      afterLine = allItems.filter(function (it) { return normText(it.tx.Tujuan_Produksi) === tLine; });
    } else if (lineTokens.length) {
      afterLine = allItems.filter(function (it) {
        return matchesAllTokens(String(it.tx.Tujuan_Produksi || '').toLowerCase(), lineTokens);
      });
    }

    // 2. Kumpulkan PO Internal yang tersedia pada Unit Produksi terpilih (Cascading)
    const poAgg = {};
    afterLine.forEach(function (it) {
      const poVal = String(it.tx.No_PO_Internal || '').trim();
      const k = normText(poVal);
      if (!poAgg[k]) poAgg[k] = { po: poVal, count: 0, availCount: 0, brands: {}, slips: {}, searchLower: '' };
      poAgg[k].count++;
      if (it.sisaRetur > 0) poAgg[k].availCount++;
      if (it.tx.Brand) poAgg[k].brands[String(it.tx.Brand).trim()] = true;
      if (it.tx.No_Slip_Keluar) poAgg[k].slips[String(it.tx.No_Slip_Keluar).trim()] = true;
    });
    const availablePos = Object.keys(poAgg).map(function (k) {
      const o = poAgg[k];
      const brandStr = Object.keys(o.brands).slice(0, 3).join(', ');
      const slipStr = Object.keys(o.slips).join(' ');
      return {
        po: o.po,
        count: o.count,
        availCount: o.availCount,
        brands: brandStr,
        searchLower: [o.po, brandStr, slipStr].join(' ').toLowerCase()
      };
    }).sort(function (a, b) {
      return a.po.localeCompare(b.po, 'id', { numeric: true, sensitivity: 'base' });
    });

    if (p.poSlip && !poAgg[normText(p.poSlip)]) {
      p.poSlip = '';
      p.poSlipInput = '';
      const el = document.getElementById('retPoInput');
      if (el) el.value = '';
    }

    // Filter Langkah 2: PO Internal / No. Slip
    let afterPo = afterLine;
    const poTokens = (!p.poSlip && p.poSlipInput.trim()) ? tokenizeSearch(p.poSlipInput) : [];
    if (p.poSlip) {
      const tPo = normText(p.poSlip);
      afterPo = afterLine.filter(function (it) { return normText(it.tx.No_PO_Internal) === tPo; });
    } else if (poTokens.length) {
      afterPo = afterLine.filter(function (it) {
        return matchesAllTokens([it.tx.No_PO_Internal, it.tx.No_Slip_Keluar, it.tx.Brand].join(' ').toLowerCase(), poTokens);
      });
    }

    // Filter Langkah 3: Cari Bebas Material / Warna / Ukuran / No. Slip / Peminta
    const qTokens = tokenizeSearch(p.q);
    let matched = afterPo;
    if (qTokens.length) {
      matched = afterPo.filter(function (it) {
        const tx = it.tx;
        const hay = [
          tx.No_Slip_Keluar, tx.Tanggal_Keluar, tx.Tujuan_Produksi, tx.Nama_Peminta,
          tx.Kode_Lokator_Asal, tx.No_PO_Internal, tx.Kode_Barang, tx.Brand,
          tx.Deskripsi, tx.Ukuran, tx.Warna, tx.Satuan, tx.Catatan, tx.ID_Stok
        ].join(' ').toLowerCase();
        return matchesAllTokens(hay, qTokens);
      });
    }

    const lineSuggestions = (!p.line && lineTokens.length)
      ? allLines.filter(function (x) { return matchesAllTokens(x.searchLower, lineTokens); })
      : allLines;
    const poSuggestions = (!p.poSlip && poTokens.length)
      ? availablePos.filter(function (x) { return matchesAllTokens(x.searchLower, poTokens); })
      : availablePos;

    return {
      allItems: allItems,
      allLines: allLines,
      availablePos: availablePos,
      lineSuggestions: lineSuggestions,
      poSuggestions: poSuggestions,
      matched: matched,
      lineTokens: lineTokens,
      poTokens: poTokens,
      qTokens: qTokens
    };
  }

  function findSelectedReturOutboundItem() {
    if (!_returPicker.selectedKey) return null;
    return getOutboundReturnItems().find(function (it) { return it.key === _returPicker.selectedKey; }) || null;
  }

  function buildReturSelectedCardHtml() {
    const item = findSelectedReturOutboundItem();
    if (!item) {
      return `
        <div class="p-3.5 rounded-xl border border-dashed border-sky-300 bg-sky-50/50 text-xs text-sky-900 flex items-center gap-2">
          <span class="material-symbols-outlined text-[18px] text-semantic-steel-blue shrink-0">touch_app</span>
          <span>Pilih salah satu <strong>material yang sudah dikirim ke produksi</strong> pada daftar di atas agar data material otomatis terisi &amp; terkunci.</span>
        </div>`;
    }
    const tx = item.tx;
    const lokMap = buildLokatorLookup();
    const lokMeta = getLotLokMeta({ Kode_Lokator: tx.Kode_Lokator_Asal }, lokMap);
    return `
      <div class="p-3.5 rounded-xl border-2 border-semantic-steel-blue bg-sky-50/70 space-y-2.5">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div class="min-w-0 space-y-1">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="text-[10px] font-extrabold uppercase tracking-wider text-semantic-steel-blue flex items-center gap-1">
                <span class="material-symbols-outlined text-[14px]">verified</span>Material Retur Terkunci (Dari Pengeluaran)
              </span>
              <span class="px-2 py-0.5 rounded bg-primary-container text-white font-mono-data text-[10px] font-bold">${esc(tx.No_Slip_Keluar)}</span>
              <span class="px-2 py-0.5 rounded-full bg-sky-200/80 text-sky-950 text-[10px] font-bold">${esc(tx.Tujuan_Produksi)}</span>
              <span class="text-[10px] font-mono-data text-on-surface-variant">${esc(String(tx.Tanggal_Keluar || '').slice(0, 10))}</span>
            </div>
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="font-mono-data font-extrabold text-xs text-on-surface">${esc(tx.Kode_Barang)}</span>
              <span class="px-1.5 py-0.5 rounded bg-white border border-sky-200 text-sky-900 font-mono-data text-[10px] font-bold">${esc(tx.No_PO_Internal || '-')}</span>
              ${tx.Brand ? `<span class="px-1.5 py-0.5 rounded bg-white border border-border-table text-[10px] font-bold">${esc(tx.Brand)}</span>` : ''}
              <span class="text-xs text-on-surface">${esc(tx.Deskripsi || '-')}</span>
            </div>
            <div class="text-[11px] text-on-surface-variant flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>Ukuran: <strong class="font-mono-data text-on-surface">${esc(tx.Ukuran || '-')}</strong></span>
              <span>•</span>
              <span>Warna: <span class="px-1.5 py-0.5 rounded bg-amber-100 text-on-surface font-bold">${esc(tx.Warna || '-')}</span></span>
              <span>•</span>
              <span>Lokator Asal: <strong class="font-mono-data text-on-surface">${esc(tx.Kode_Lokator_Asal || '-')}</strong>${lokMeta.rakLabel ? ' (' + esc(lokMeta.rakLabel) + ')' : ''}</span>
              ${tx.Nama_Peminta ? `<span>•</span><span>Peminta Awal: <strong>${esc(tx.Nama_Peminta)}</strong></span>` : ''}
            </div>
          </div>
          <div class="flex items-center justify-between sm:justify-end gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-sky-200">
            <div class="text-left sm:text-right mr-1">
              <div class="text-[9px] uppercase font-bold text-on-surface-variant">Maks. Bisa Diretur</div>
              <div class="font-mono-data text-sm font-extrabold text-emerald-700">${num(item.sisaRetur)} ${esc(tx.Satuan)}</div>
              <div class="text-[10px] font-mono-data text-slate-500">Dikirim: ${num(item.qtyDikirim)}${item.qtySudahRetur > 0 ? ' • Retur: ' + num(item.qtySudahRetur) : ''}</div>
            </div>
            <button type="button" onclick="WMSViewsOps.fillReturMaxQty()" class="h-9 px-3 rounded-lg bg-white border border-emerald-600 text-emerald-700 hover:bg-emerald-50 font-bold text-[11px] shrink-0">Isi Sisa</button>
            <button type="button" onclick="WMSViewsOps.clearReturSelection()" class="h-9 px-2.5 rounded-lg bg-white border border-border-structural hover:bg-slate-100 text-on-surface-variant font-bold text-[11px] shrink-0">Ganti</button>
          </div>
        </div>
      </div>`;
  }

  function updateReturPickerUI() {
    const resEl = document.getElementById('retPickerResults');
    if (!resEl) return;
    const p = _returPicker;
    const data = computeReturPickerData();
    const hasFilter = !!(p.line || p.lineInput.trim() || p.poSlip || p.poSlipInput.trim() || p.q.trim());

    const cntEl = document.getElementById('retPickerCount');
    if (cntEl) cntEl.textContent = data.matched.length + ' / ' + data.allItems.length + ' kiriman';
    const lineAvail = document.getElementById('retLineAvailBadge');
    if (lineAvail) lineAvail.textContent = data.allLines.length + ' unit';
    const poAvail = document.getElementById('retPoAvailBadge');
    if (poAvail) poAvail.textContent = data.availablePos.length + ' PO' + (p.line ? ' di unit ini' : '');

    const resetBtn = document.getElementById('retPickerResetBtn');
    if (resetBtn) {
      resetBtn.classList.toggle('hidden', !hasFilter);
      resetBtn.classList.toggle('inline-flex', hasFilter);
    }
    const lineClear = document.getElementById('retLineClear');
    if (lineClear) lineClear.classList.toggle('hidden', !(p.line || p.lineInput));
    const poClear = document.getElementById('retPoClear');
    if (poClear) poClear.classList.toggle('hidden', !(p.poSlip || p.poSlipInput));
    const qClear = document.getElementById('retQClear');
    if (qClear) qClear.classList.toggle('hidden', !p.q);

    const lineInp = document.getElementById('retLineInput');
    if (lineInp) {
      lineInp.classList.toggle('border-semantic-steel-blue', !!p.line);
      lineInp.classList.toggle('bg-sky-50/40', !!p.line);
    }
    const poInp = document.getElementById('retPoInput');
    if (poInp) {
      poInp.classList.toggle('border-secondary-container', !!p.poSlip);
      poInp.classList.toggle('bg-orange-50/40', !!p.poSlip);
    }

    // Active Filter Chips
    const chipsEl = document.getElementById('retPickerChips');
    if (chipsEl) {
      const chips = [];
      if (p.line) chips.push(`<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-100 text-sky-900 border border-sky-300 text-[11px] font-bold">Unit: ${esc(p.line)} <button type="button" onclick="WMSViewsOps.retPickerClearField('line')" class="hover:text-red-700 leading-none">×</button></span>`);
      else if (p.lineInput.trim()) chips.push(`<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-50 text-sky-900 border border-sky-200 text-[11px] font-semibold">Unit: "${esc(p.lineInput.trim())}" <button type="button" onclick="WMSViewsOps.retPickerClearField('line')" class="hover:text-red-700 leading-none">×</button></span>`);
      if (p.poSlip) chips.push(`<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-orange-100 text-orange-900 border border-orange-300 text-[11px] font-bold font-mono-data">PO: ${esc(p.poSlip)} <button type="button" onclick="WMSViewsOps.retPickerClearField('po')" class="hover:text-red-700 leading-none">×</button></span>`);
      else if (p.poSlipInput.trim()) chips.push(`<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-orange-50 text-orange-900 border border-orange-200 text-[11px] font-semibold">PO/Slip: "${esc(p.poSlipInput.trim())}" <button type="button" onclick="WMSViewsOps.retPickerClearField('po')" class="hover:text-red-700 leading-none">×</button></span>`);
      if (p.q.trim()) chips.push(`<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 text-amber-950 border border-amber-300 text-[11px] font-semibold">Cari: "${esc(p.q.trim())}" <button type="button" onclick="WMSViewsOps.retPickerClearField('q')" class="hover:text-red-700 leading-none">×</button></span>`);
      chipsEl.innerHTML = chips.join('');
      chipsEl.classList.toggle('hidden', !chips.length);
      chipsEl.classList.toggle('flex', !!chips.length);
    }

    // Dropdown 1: Unit Produksi
    const lineDrop = document.getElementById('retLineDrop');
    if (lineDrop) {
      if (p.openDrop === 'line') {
        lineDrop.classList.remove('hidden');
        const allItem = `<button type="button" data-val="" onclick="WMSViewsOps.retPickerSelectLine(this)" class="w-full px-3 py-2 text-left text-xs hover:bg-slate-50 border-b border-border-table flex items-center justify-between ${!p.line ? 'bg-sky-50/70 font-bold text-primary-container' : 'text-on-surface-variant'}">
          <span>Semua Unit Produksi</span>
          <span class="font-mono-data text-[10px] px-1.5 py-0.5 rounded bg-slate-100">${data.allItems.length} kiriman</span>
        </button>`;
        const rows = data.lineSuggestions.length ? data.lineSuggestions.map(function (x) {
          const sel = p.line && normText(p.line) === normText(x.line);
          return `<button type="button" data-val="${esc(x.line)}" onclick="WMSViewsOps.retPickerSelectLine(this)" class="w-full px-3 py-2 text-left hover:bg-sky-50/70 border-b border-border-table/60 last:border-b-0 flex items-center justify-between gap-2 ${sel ? 'bg-sky-50' : ''}">
            <div class="flex items-center gap-1.5 min-w-0">
              <span class="font-bold text-xs text-on-surface">${highlightEsc(x.line, data.lineTokens)}</span>
              ${sel ? '<span class="text-[10px] font-bold text-semantic-steel-blue">✓ Dipilih</span>' : ''}
            </div>
            <span class="font-mono-data text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-on-surface shrink-0">${x.availCount} aktif</span>
          </button>`;
        }).join('') : '<div class="px-3 py-4 text-center text-xs text-slate-400">Unit produksi tidak ditemukan.</div>';
        lineDrop.innerHTML = allItem + rows;
      } else {
        lineDrop.classList.add('hidden');
      }
    }

    // Dropdown 2: PO Internal (Cascading)
    const poDrop = document.getElementById('retPoDrop');
    if (poDrop) {
      if (p.openDrop === 'po') {
        poDrop.classList.remove('hidden');
        const allItem = `<button type="button" data-val="" onclick="WMSViewsOps.retPickerSelectPo(this)" class="w-full px-3 py-2 text-left text-xs hover:bg-slate-50 border-b border-border-table flex items-center justify-between ${!p.poSlip ? 'bg-orange-50/70 font-bold text-primary-container' : 'text-on-surface-variant'}">
          <span>Semua PO Internal${p.line ? ' di ' + esc(p.line) : ''}</span>
          <span class="font-mono-data text-[10px] px-1.5 py-0.5 rounded bg-slate-100">${data.availablePos.length} PO</span>
        </button>`;
        const rows = data.poSuggestions.length ? data.poSuggestions.map(function (x) {
          const sel = p.poSlip && normText(p.poSlip) === normText(x.po);
          return `<button type="button" data-val="${esc(x.po)}" onclick="WMSViewsOps.retPickerSelectPo(this)" class="w-full px-3 py-2 text-left hover:bg-orange-50/70 border-b border-border-table/60 last:border-b-0 flex items-center justify-between gap-2 ${sel ? 'bg-orange-50' : ''}">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5">
                <span class="font-mono-data font-bold text-xs text-on-surface">${highlightEsc(x.po || '(Tanpa PO)', data.poTokens)}</span>
                ${sel ? '<span class="text-[10px] font-bold text-secondary-container">✓ Dipilih</span>' : ''}
              </div>
              ${x.brands ? `<div class="text-[10px] text-on-surface-variant truncate">${highlightEsc(x.brands, data.poTokens)}</div>` : ''}
            </div>
            <span class="font-mono-data text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-on-surface shrink-0">${x.availCount} aktif</span>
          </button>`;
        }).join('') : '<div class="px-3 py-4 text-center text-xs text-slate-400">Tidak ada PO sesuai filter ini.</div>';
        poDrop.innerHTML = allItem + rows;
      } else {
        poDrop.classList.add('hidden');
      }
    }

    // Daftar Hasil Kiriman ke Produksi
    const visible = data.matched.slice(0, p.limit);
    const hl = data.qTokens;
    if (!visible.length) {
      resEl.innerHTML = `
        <div class="px-4 py-7 text-center space-y-2">
          <span class="material-symbols-outlined text-[28px] text-slate-300">local_shipping</span>
          <div class="text-xs font-bold text-on-surface">${data.allItems.length ? 'Tidak ada kiriman produksi yang cocok dengan filter ini' : 'Belum ada riwayat Barang Keluar ke produksi'}</div>
          <div class="text-[11px] text-on-surface-variant">${data.allItems.length ? 'Ubah filter Unit Produksi, PO, atau kata kunci pencarian.' : 'Retur produksi hanya dapat memilih material yang sudah pernah dikirim melalui menu Barang Keluar.'}</div>
          ${hasFilter ? '<button type="button" onclick="WMSViewsOps.retPickerReset()" class="h-8 px-3 rounded-lg bg-primary-container text-white text-[11px] font-bold">Reset Semua Filter</button>' : ''}
        </div>`;
      return;
    }

    const rowsHtml = visible.map(function (it) {
      const tx = it.tx;
      const isSel = p.selectedKey === it.key;
      const exhausted = it.sisaRetur <= 0;
      const rowCls = exhausted
        ? 'bg-slate-50/80 opacity-65'
        : (isSel ? 'bg-sky-50 ring-1 ring-inset ring-semantic-steel-blue cursor-pointer' : 'hover:bg-slate-50 cursor-pointer');
      const btnHtml = exhausted
        ? '<span class="h-8 px-2.5 rounded-lg bg-slate-200 text-slate-600 font-bold text-[10px] inline-flex items-center gap-1 shrink-0"><span class="material-symbols-outlined text-[14px]">task_alt</span>Retur Penuh</span>'
        : (isSel
            ? `<button type="button" data-key="${esc(it.key)}" onclick="event.stopPropagation();WMSViewsOps.selectReturOutboundItem(this)" class="h-9 px-3 rounded-lg bg-semantic-steel-blue text-white font-bold text-[11px] flex items-center gap-1 shrink-0"><span class="material-symbols-outlined text-[15px]">check_circle</span><span>Terpilih</span></button>`
            : `<button type="button" data-key="${esc(it.key)}" onclick="event.stopPropagation();WMSViewsOps.selectReturOutboundItem(this)" class="h-9 px-3.5 rounded-lg bg-primary-container hover:bg-semantic-steel-blue text-white font-bold text-[11px] flex items-center gap-1 shrink-0 transition-colors"><span>Pilih</span></button>`);
      const rowClick = exhausted ? '' : `data-key="${esc(it.key)}" onclick="WMSViewsOps.selectReturOutboundItem(this)"`;
      return `
        <div ${rowClick} class="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors ${rowCls}">
          <div class="min-w-0 flex-1 space-y-1">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="px-2 py-0.5 rounded bg-sky-100 text-sky-900 font-bold text-[10px]">${highlightEsc(tx.Tujuan_Produksi || '-', hl)}</span>
              <span class="px-2 py-0.5 rounded bg-primary-container text-white font-mono-data font-bold text-[10px]">${highlightEsc(tx.No_Slip_Keluar || '-', hl)}</span>
              <span class="text-[10px] font-mono-data text-slate-500">${esc(String(tx.Tanggal_Keluar || '').slice(0, 10))}</span>
              <span class="font-mono-data font-bold text-xs text-on-surface">${highlightEsc(tx.Kode_Barang || '-', hl)}</span>
              <span class="px-1.5 py-0.5 rounded bg-orange-50 border border-orange-200 text-orange-900 font-mono-data text-[10px] font-bold">${highlightEsc(tx.No_PO_Internal || '-', hl)}</span>
              <span class="px-1.5 py-0.5 rounded bg-slate-100 font-mono-data text-[10px] text-slate-700">Asal: ${highlightEsc(tx.Kode_Lokator_Asal || '-', hl)}</span>
            </div>
            <div class="text-xs text-on-surface flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span class="text-on-surface-variant">${highlightEsc(tx.Brand || '', hl)}${tx.Deskripsi ? ' — ' + highlightEsc(tx.Deskripsi, hl) : ''}</span>
              <span class="text-slate-300">•</span>
              <span class="font-mono-data text-[11px] font-semibold">${highlightEsc(tx.Ukuran || '-', hl)}</span>
              <span class="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-on-surface font-bold text-[11px]">${highlightEsc(tx.Warna || '-', hl)}</span>
              ${tx.Nama_Peminta ? `<span class="text-[10px] text-slate-500">• Peminta: ${highlightEsc(tx.Nama_Peminta, hl)}</span>` : ''}
            </div>
          </div>
          <div class="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0 border-border-table/60">
            <div class="text-left sm:text-right">
              <div class="text-[9px] uppercase font-bold text-on-surface-variant">${it.qtySudahRetur > 0 ? 'Sisa / Dikirim' : 'Qty Dikirim'}</div>
              <div class="font-mono-data text-xs font-extrabold ${exhausted ? 'text-slate-400' : 'text-emerald-700'}">${num(it.sisaRetur)}${it.qtySudahRetur > 0 ? ' / ' + num(it.qtyDikirim) : ''} ${esc(tx.Satuan)}</div>
            </div>
            ${btnHtml}
          </div>
        </div>`;
    }).join('');

    const rem = data.matched.length - visible.length;
    const moreBar = rem > 0
      ? `<div class="px-3.5 py-2 bg-slate-50 border-t border-border-table flex flex-wrap items-center justify-between gap-2 text-[11px] text-on-surface-variant">
          <span>Menampilkan <strong>${visible.length}</strong> dari <strong>${data.matched.length}</strong> kiriman produksi.</span>
          <button type="button" onclick="WMSViewsOps.retPickerShowMore()" class="h-7 px-3 rounded-lg bg-white border border-border-structural hover:bg-slate-100 font-bold text-primary-container">+ Tampilkan 50 lagi (${rem} sisa)</button>
        </div>`
      : '';
    resEl.innerHTML = `<div class="max-h-72 overflow-y-auto divide-y divide-border-table wms-picker-scroll">${rowsHtml}</div>${moreBar}`;
  }

  function applyAutoReturLokator(kondisi, asalLokator) {
    const lokSel = document.getElementById('retLok');
    if (!lokSel) return;
    const loks = (global.WMSApp.state.masters && global.WMSApp.state.masters.lokator) || [];
    let target = '';
    if (kondisi === 'Rijek') {
      const rej = loks.find(function (l) { return String(l.Tipe_Lokator || '').toLowerCase() === 'reject'; });
      if (rej) target = rej.Kode_Lokator;
    } else if (asalLokator) {
      const matchAsal = loks.find(function (l) { return normText(l.Kode_Lokator) === normText(asalLokator); });
      if (matchAsal) target = matchAsal.Kode_Lokator;
    }
    if (target) {
      lokSel.value = target;
      _returForm.lokTujuan = target;
    }
  }

  function selectReturOutboundItem(elOrKey) {
    const key = typeof elOrKey === 'string' ? elOrKey : (elOrKey && elOrKey.getAttribute('data-key'));
    if (!key) return;
    const item = getOutboundReturnItems().find(function (it) { return it.key === key; });
    if (!item) return;
    if (item.sisaRetur <= 0) {
      global.WMSApp.toast('Material pada slip ini sudah diretur penuh.', 'warning');
      return;
    }
    _returPicker.selectedKey = item.key;
    const card = document.getElementById('retSelectedCard');
    if (card) card.innerHTML = buildReturSelectedCardHtml();

    const qtyEl = document.getElementById('retQty');
    if (qtyEl) {
      qtyEl.max = item.sisaRetur;
      qtyEl.placeholder = 'Maks. ' + num(item.sisaRetur) + ' ' + (item.tx.Satuan || '');
      if (qtyEl.value && Number(qtyEl.value) > item.sisaRetur) {
        qtyEl.value = '';
        _returForm.qty = '';
      }
    }
    const satLbl = document.getElementById('retQtySatuan');
    if (satLbl) satLbl.textContent = item.tx.Satuan || 'PCS';

    const pgEl = document.getElementById('retPengembali');
    if (pgEl && !pgEl.value.trim() && item.tx.Nama_Peminta) {
      pgEl.value = item.tx.Nama_Peminta;
      _returForm.pengembali = item.tx.Nama_Peminta;
    }

    const kdEl = document.getElementById('retKondisi');
    applyAutoReturLokator(kdEl ? kdEl.value : 'Baik', item.tx.Kode_Lokator_Asal);
    updateReturPickerUI();
    global.WMSApp.toast('Dipilih: ' + (item.tx.Kode_Barang || item.tx.Deskripsi) + ' dari ' + item.tx.No_Slip_Keluar + ' (Maks. ' + num(item.sisaRetur) + ' ' + item.tx.Satuan + ')', 'success');
  }

  function clearReturSelection() {
    _returPicker.selectedKey = '';
    const card = document.getElementById('retSelectedCard');
    if (card) card.innerHTML = buildReturSelectedCardHtml();
    const qtyEl = document.getElementById('retQty');
    if (qtyEl) { qtyEl.removeAttribute('max'); qtyEl.placeholder = 'Masukkan jumlah retur...'; }
    const satLbl = document.getElementById('retQtySatuan');
    if (satLbl) satLbl.textContent = '-';
    updateReturPickerUI();
  }

  function fillReturMaxQty() {
    const item = findSelectedReturOutboundItem();
    if (!item) return;
    const qtyEl = document.getElementById('retQty');
    if (qtyEl) {
      qtyEl.value = item.sisaRetur;
      _returForm.qty = String(item.sisaRetur);
      qtyEl.focus();
    }
  }

  function onReturKondisiChange(val) {
    _returForm.kondisi = val;
    const item = _returMode === 'outbound' ? findSelectedReturOutboundItem() : null;
    const asalLok = item ? item.tx.Kode_Lokator_Asal : '';
    const lokSel = document.getElementById('retLok');
    const prev = lokSel ? lokSel.value : '';
    applyAutoReturLokator(val, asalLok);
    if (lokSel && lokSel.value !== prev) {
      global.WMSApp.toast('Lokator tujuan diarahkan ke ' + lokSel.value + ' sesuai kondisi "' + val + '".', 'info');
    }
  }

  function retPickerOpenDrop(field) { _returPicker.openDrop = field; updateReturPickerUI(); }
  function retPickerToggleDrop(field) {
    _returPicker.openDrop = (_returPicker.openDrop === field) ? '' : field;
    updateReturPickerUI();
    if (_returPicker.openDrop) {
      const inp = document.getElementById(field === 'line' ? 'retLineInput' : 'retPoInput');
      if (inp) inp.focus();
    }
  }
  function retPickerInput(field, val) {
    _returPicker.limit = 50;
    if (field === 'line') { _returPicker.line = ''; _returPicker.lineInput = val; _returPicker.openDrop = 'line'; }
    else if (field === 'po') { _returPicker.poSlip = ''; _returPicker.poSlipInput = val; _returPicker.openDrop = 'po'; }
    else if (field === 'q') { _returPicker.q = val; _returPicker.openDrop = ''; }
    updateReturPickerUI();
  }
  function retPickerSelectLine(btn) {
    const val = btn.getAttribute('data-val') || '';
    _returPicker.line = val;
    _returPicker.lineInput = val;
    _returPicker.limit = 50;
    _returPicker.openDrop = '';
    const inp = document.getElementById('retLineInput');
    if (inp) inp.value = val;
    updateReturPickerUI();
  }
  function retPickerSelectPo(btn) {
    const val = btn.getAttribute('data-val') || '';
    _returPicker.poSlip = val;
    _returPicker.poSlipInput = val;
    _returPicker.limit = 50;
    _returPicker.openDrop = '';
    const inp = document.getElementById('retPoInput');
    if (inp) inp.value = val;
    updateReturPickerUI();
  }
  function retPickerClearField(field) {
    _returPicker.limit = 50;
    if (field === 'line') {
      _returPicker.line = ''; _returPicker.lineInput = '';
      const inp = document.getElementById('retLineInput');
      if (inp) { inp.value = ''; inp.focus(); }
    } else if (field === 'po') {
      _returPicker.poSlip = ''; _returPicker.poSlipInput = '';
      const inp = document.getElementById('retPoInput');
      if (inp) { inp.value = ''; inp.focus(); }
    } else if (field === 'q') {
      _returPicker.q = '';
      const inp = document.getElementById('retQInput');
      if (inp) { inp.value = ''; inp.focus(); }
    }
    _returPicker.openDrop = '';
    updateReturPickerUI();
  }
  function retPickerReset() {
    resetReturPickerState();
    ['retLineInput', 'retPoInput', 'retQInput'].forEach(function (id) {
      const inp = document.getElementById(id);
      if (inp) inp.value = '';
    });
    updateReturPickerUI();
  }
  function retPickerShowMore() { _returPicker.limit += 50; updateReturPickerUI(); }
  function retPickerKeydown(e, field) {
    if (e.key === 'Escape') { _returPicker.openDrop = ''; updateReturPickerUI(); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      const data = computeReturPickerData();
      if (field === 'line' && data.lineSuggestions.length) {
        _returPicker.line = data.lineSuggestions[0].line;
        _returPicker.lineInput = _returPicker.line;
        _returPicker.openDrop = '';
        const inp = document.getElementById('retLineInput');
        if (inp) inp.value = _returPicker.line;
        updateReturPickerUI();
      } else if (field === 'po' && data.poSuggestions.length) {
        _returPicker.poSlip = data.poSuggestions[0].po;
        _returPicker.poSlipInput = _returPicker.poSlip;
        _returPicker.openDrop = '';
        const inp = document.getElementById('retPoInput');
        if (inp) inp.value = _returPicker.poSlip;
        updateReturPickerUI();
      } else if (field === 'q') {
        const avail = data.matched.filter(function (x) { return x.sisaRetur > 0; });
        if (avail.length === 1) selectReturOutboundItem(avail[0].key);
      }
    }
  }
  function scanReturOutbound() {
    global.WMSScanner.openScanModal('Scan Barcode/QR Slip Keluar atau Lot Material', function (code) {
      const q = normText(code);
      const items = getOutboundReturnItems().filter(function (x) { return x.sisaRetur > 0; });
      const exact = items.filter(function (it) {
        return normText(it.tx.No_Slip_Keluar) === q || normText(it.tx.ID_Stok) === q || normText(it.tx.Kode_Barang) === q;
      });
      if (exact.length === 1) {
        selectReturOutboundItem(exact[0].key);
      } else if (exact.length > 1) {
        _returPicker.q = String(code).trim();
        const inp = document.getElementById('retQInput');
        if (inp) inp.value = _returPicker.q;
        updateReturPickerUI();
        global.WMSApp.toast('Ditemukan ' + exact.length + ' item pada kode "' + code + '". Silakan klik Pilih.', 'info');
      } else {
        global.WMSApp.toast('Kode "' + code + '" tidak ditemukan di riwayat Barang Keluar aktif.', 'warning');
      }
    });
  }

  // Mode Darurat khusus Owner (pilih dari Master Material, searchable)
  function setReturMode(mode) {
    if (mode === 'owner_master' && !isOwnerUser()) return;
    syncReturForm();
    _returMode = mode;
    renderRetur();
  }
  function updateReturMasterPickerUI() {
    const resEl = document.getElementById('retMasterResults');
    if (!resEl) return;
    const mats = (global.WMSApp.state.masters && global.WMSApp.state.masters.material) || [];
    const tokens = tokenizeSearch(_returMasterPicker.q);
    const filtered = tokens.length ? mats.filter(function (m) {
      const hay = [m.Kode_Barang, m.Brand, m.Deskripsi, m.Ukuran, m.Warna, m.Satuan].join(' ').toLowerCase();
      return matchesAllTokens(hay, tokens);
    }) : mats;
    const cnt = document.getElementById('retMasterCount');
    if (cnt) cnt.textContent = filtered.length + ' / ' + mats.length + ' material';
    const qClr = document.getElementById('retMasterQClear');
    if (qClr) qClr.classList.toggle('hidden', !_returMasterPicker.q);

    if (!filtered.length) {
      resEl.innerHTML = '<div class="px-4 py-6 text-center text-xs text-slate-400">Material tidak ditemukan di Master Material.</div>';
      return;
    }
    resEl.innerHTML = '<div class="max-h-56 overflow-y-auto divide-y divide-border-table wms-picker-scroll">' + filtered.slice(0, 50).map(function (m) {
      const sel = sameKey(_returMasterPicker.selectedKode, m.Kode_Barang);
      return `<div data-kode="${esc(m.Kode_Barang)}" onclick="WMSViewsOps.selectReturMasterMat(this)" class="px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer transition-colors ${sel ? 'bg-amber-50 ring-1 ring-inset ring-amber-400' : 'hover:bg-slate-50'}">
        <div class="min-w-0">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="font-mono-data font-bold text-xs text-on-surface">${highlightEsc(m.Kode_Barang, tokens)}</span>
            <span class="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-bold">${highlightEsc(m.Brand || '-', tokens)}</span>
            <span class="text-xs text-on-surface-variant">${highlightEsc(m.Deskripsi || '-', tokens)}</span>
          </div>
          <div class="text-[11px] text-on-surface-variant mt-0.5">
            ${highlightEsc(m.Ukuran || '-', tokens)} / <strong class="text-on-surface">${highlightEsc(m.Warna || '-', tokens)}</strong> • Satuan: <span class="font-mono-data font-bold">${esc(m.Satuan || 'PCS')}</span>
          </div>
        </div>
        <button type="button" data-kode="${esc(m.Kode_Barang)}" onclick="event.stopPropagation();WMSViewsOps.selectReturMasterMat(this)" class="h-8 px-3 rounded-lg ${sel ? 'bg-semantic-amber text-white' : 'bg-primary-container text-white'} font-bold text-[11px] shrink-0">${sel ? '✓ Terpilih' : 'Pilih'}</button>
      </div>`;
    }).join('') + '</div>';
  }
  function retMasterSearch(val) { _returMasterPicker.q = val; updateReturMasterPickerUI(); }
  function retMasterClearQ() {
    _returMasterPicker.q = '';
    const inp = document.getElementById('retMasterQ');
    if (inp) { inp.value = ''; inp.focus(); }
    updateReturMasterPickerUI();
  }
  function buildReturMasterSelectedCardHtml() {
    const mats = (global.WMSApp.state.masters && global.WMSApp.state.masters.material) || [];
    const m = _returMasterPicker.selectedKode ? mats.find(function (x) { return sameKey(x.Kode_Barang, _returMasterPicker.selectedKode); }) : null;
    if (!m) {
      return '<div class="p-3 rounded-xl border border-dashed border-amber-300 bg-amber-50/50 text-xs text-amber-900">Belum ada Master Material dipilih. Pilih salah satu dari daftar di atas.</div>';
    }
    return `
      <div class="p-3 rounded-xl border-2 border-amber-400 bg-amber-50 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div>
          <div class="text-[10px] font-bold uppercase text-amber-800">Master Material Terpilih (Darurat Owner)</div>
          <div class="font-mono-data font-bold text-on-surface mt-0.5">${esc(m.Kode_Barang)} — ${esc(m.Brand)} • ${esc(m.Deskripsi)}</div>
          <div class="text-[11px] text-on-surface-variant">${esc(m.Ukuran || '-')} / <strong>${esc(m.Warna || '-')}</strong> • Satuan: <strong class="font-mono-data">${esc(m.Satuan || 'PCS')}</strong></div>
        </div>
        <button type="button" onclick="WMSViewsOps.clearReturMasterMat()" class="h-8 px-2.5 rounded-lg bg-white border border-amber-300 text-amber-900 font-bold text-[11px]">Ganti</button>
      </div>`;
  }
  function selectReturMasterMat(btn) {
    const kode = btn && btn.getAttribute('data-kode');
    if (!kode) return;
    _returMasterPicker.selectedKode = kode;
    const card = document.getElementById('retMasterSelectedCard');
    if (card) card.innerHTML = buildReturMasterSelectedCardHtml();
    const m = (global.WMSApp.state.masters.material || []).find(function (x) { return sameKey(x.Kode_Barang, kode); });
    const satLbl = document.getElementById('retQtySatuan');
    if (satLbl && m) satLbl.textContent = m.Satuan || 'PCS';
    updateReturMasterPickerUI();
  }
  function clearReturMasterMat() {
    _returMasterPicker.selectedKode = '';
    const card = document.getElementById('retMasterSelectedCard');
    if (card) card.innerHTML = buildReturMasterSelectedCardHtml();
    updateReturMasterPickerUI();
  }

  function renderRetur() {
    const st = global.WMSApp.state;
    const owner = isOwnerUser();
    if (!owner && _returMode !== 'outbound') _returMode = 'outbound';
    const lines = st.masters.produksi || [];
    const loks = (st.masters.lokator || []).filter(function (l) { return String(l.Status || 'Aktif').trim().toLowerCase() === 'aktif'; });
    const lokList = loks.length ? loks : (st.masters.lokator || []);
    const pos = st.masters.po || [];
    const curPenerima = _returForm.penerima !== '' ? _returForm.penerima : ((st.user && st.user.nama) || '');
    const selOut = _returMode === 'outbound' ? findSelectedReturOutboundItem() : null;
    const selMat = _returMode === 'owner_master'
      ? (st.masters.material || []).find(function (x) { return sameKey(x.Kode_Barang, _returMasterPicker.selectedKode); })
      : null;
    const curSatuan = selOut ? (selOut.tx.Satuan || 'PCS') : (selMat ? (selMat.Satuan || 'PCS') : '-');

    const html = `
      <div class="wms-view-enter space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex gap-2 bg-slate-200 p-1 rounded-xl w-fit">
            <button onclick="WMSViewsOps.setReturTab('form')" class="h-10 px-4 rounded-lg text-xs font-bold ${_returTab === 'form' ? 'bg-primary-container text-white' : 'text-on-surface-variant'}">Input Retur Produksi</button>
            <button onclick="WMSViewsOps.setReturTab('history')" class="h-10 px-4 rounded-lg text-xs font-bold ${_returTab === 'history' ? 'bg-primary-container text-white' : 'text-on-surface-variant'}">Riwayat Retur (${(st.transaksi.retur || []).length})</button>
          </div>
          ${_returTab === 'form' && owner ? `
            <div class="flex gap-1.5 bg-slate-100 p-1 rounded-xl border border-border-table text-[11px]">
              <button type="button" onclick="WMSViewsOps.setReturMode('outbound')" class="h-8 px-3 rounded-lg font-bold transition-colors ${_returMode === 'outbound' ? 'bg-semantic-steel-blue text-white' : 'text-on-surface-variant hover:text-on-surface'}">Dari Riwayat Pengeluaran</button>
              <button type="button" onclick="WMSViewsOps.setReturMode('owner_master')" class="h-8 px-3 rounded-lg font-bold transition-colors flex items-center gap-1 ${_returMode === 'owner_master' ? 'bg-semantic-amber text-white' : 'text-amber-800 hover:bg-amber-50'}"><span class="material-symbols-outlined text-[14px]">admin_panel_settings</span>Mode Darurat Owner</button>
            </div>` : ''}
        </div>

        ${_returTab === 'form' ? `
        <form onsubmit="WMSViewsOps.submitRetur(event)" class="wms-card p-5 border-t-4 ${_returMode === 'owner_master' ? 'border-t-semantic-amber' : 'border-t-semantic-steel-blue'} space-y-4">
          ${_returMode === 'outbound' ? `
          <!-- PANEL PILIH BARANG DARI RIWAYAT BARANG KELUAR (SEARCHABLE CASCADING) -->
          <div class="rounded-xl border border-border-structural bg-slate-50/70 p-3.5 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <span class="w-7 h-7 rounded-lg bg-semantic-steel-blue text-white flex items-center justify-center shrink-0">
                  <span class="material-symbols-outlined text-[16px]">assignment_return</span>
                </span>
                <div class="min-w-0">
                  <div class="text-xs font-bold text-on-surface flex items-center gap-2 flex-wrap">
                    <span>1. Pilih Material dari Riwayat Barang Keluar Produksi *</span>
                    <span id="retPickerCount" class="px-2 py-0.5 rounded-full bg-white border border-border-structural font-mono-data text-[10px] font-bold text-semantic-steel-blue"></span>
                  </div>
                  <div class="text-[10px] text-on-surface-variant">Hanya material yang pernah dikirim ke produksi yang dapat diretur (mencegah input barang belum terdaftar).</div>
                </div>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <button id="retPickerResetBtn" type="button" onclick="WMSViewsOps.retPickerReset()" class="hidden h-9 px-2.5 rounded-lg bg-white border border-border-structural hover:bg-slate-100 text-on-surface text-[11px] font-bold items-center gap-1">
                  <span class="material-symbols-outlined text-[15px]">filter_alt_off</span><span>Reset Filter</span>
                </button>
                <button type="button" onclick="WMSViewsOps.scanReturOutbound()" class="h-9 px-3.5 rounded-lg bg-secondary-container hover:bg-safety-orange-hover text-white font-bold text-[11px] flex items-center gap-1.5 shrink-0">
                  <span class="material-symbols-outlined text-[16px]">qr_code_scanner</span><span>Scan Slip / Lot</span>
                </button>
              </div>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-12 gap-2.5">
              <!-- Filter 1: Unit Produksi -->
              <div class="md:col-span-4 relative" data-lot-combo="ret-line">
                <label for="retLineInput" class="block text-[11px] font-bold text-on-surface mb-1 flex items-center justify-between">
                  <span>Unit Produksi Asal</span>
                  <span id="retLineAvailBadge" class="text-[10px] font-mono-data font-semibold text-on-surface-variant"></span>
                </label>
                <div class="relative">
                  <span class="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-[17px] pointer-events-none">precision_manufacturing</span>
                  <input id="retLineInput" type="text" autocomplete="off" value="${esc(_returPicker.lineInput)}"
                    onfocus="WMSViewsOps.retPickerOpenDrop('line')"
                    oninput="WMSViewsOps.retPickerInput('line',this.value)"
                    onkeydown="WMSViewsOps.retPickerKeydown(event,'line')"
                    placeholder="Pilih / ketik unit produksi..."
                    class="w-full h-10 pl-8 pr-14 rounded-lg bg-white border border-border-structural text-xs font-semibold" />
                  <button id="retLineClear" type="button" onclick="WMSViewsOps.retPickerClearField('line')" class="hidden absolute right-7 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md hover:bg-slate-100 text-slate-400 hover:text-on-surface flex items-center justify-center"><span class="material-symbols-outlined text-[15px]">close</span></button>
                  <button type="button" onclick="WMSViewsOps.retPickerToggleDrop('line')" class="absolute right-1 top-1/2 -translate-y-1/2 w-6 h-8 rounded-md hover:bg-slate-100 text-slate-500 flex items-center justify-center"><span class="material-symbols-outlined text-[18px]">expand_more</span></button>
                </div>
                <div id="retLineDrop" class="hidden absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-border-structural rounded-xl shadow-xl max-h-60 overflow-y-auto wms-picker-scroll"></div>
              </div>

              <!-- Filter 2: PO Internal / No. Slip -->
              <div class="md:col-span-3 relative" data-lot-combo="ret-po">
                <label for="retPoInput" class="block text-[11px] font-bold text-on-surface mb-1 flex items-center justify-between">
                  <span>PO Internal / Slip</span>
                  <span id="retPoAvailBadge" class="text-[10px] font-mono-data font-semibold text-secondary-container"></span>
                </label>
                <div class="relative">
                  <span class="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-[17px] pointer-events-none">receipt_long</span>
                  <input id="retPoInput" type="text" autocomplete="off" value="${esc(_returPicker.poSlipInput)}"
                    onfocus="WMSViewsOps.retPickerOpenDrop('po')"
                    oninput="WMSViewsOps.retPickerInput('po',this.value)"
                    onkeydown="WMSViewsOps.retPickerKeydown(event,'po')"
                    placeholder="Ketik / pilih PO..."
                    class="w-full h-10 pl-8 pr-14 rounded-lg bg-white border border-border-structural font-mono-data text-xs font-semibold" />
                  <button id="retPoClear" type="button" onclick="WMSViewsOps.retPickerClearField('po')" class="hidden absolute right-7 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md hover:bg-slate-100 text-slate-400 hover:text-on-surface flex items-center justify-center"><span class="material-symbols-outlined text-[15px]">close</span></button>
                  <button type="button" onclick="WMSViewsOps.retPickerToggleDrop('po')" class="absolute right-1 top-1/2 -translate-y-1/2 w-6 h-8 rounded-md hover:bg-slate-100 text-slate-500 flex items-center justify-center"><span class="material-symbols-outlined text-[18px]">expand_more</span></button>
                </div>
                <div id="retPoDrop" class="hidden absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-border-structural rounded-xl shadow-xl max-h-60 overflow-y-auto wms-picker-scroll"></div>
              </div>

              <!-- Filter 3: Pencarian Bebas -->
              <div class="md:col-span-5">
                <label for="retQInput" class="block text-[11px] font-bold text-on-surface mb-1">Cari Material / Warna / No. Slip / Peminta</label>
                <div class="relative">
                  <span class="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-semantic-steel-blue text-[18px] pointer-events-none">search</span>
                  <input id="retQInput" type="text" autocomplete="off" value="${esc(_returPicker.q)}"
                    oninput="WMSViewsOps.retPickerInput('q',this.value)"
                    onkeydown="WMSViewsOps.retPickerKeydown(event,'q')"
                    placeholder="Ketik warna (mis. mint green), kode, no. slip, nama peminta..."
                    class="w-full h-10 pl-9 pr-8 rounded-lg bg-white border border-border-structural text-xs" />
                  <button id="retQClear" type="button" onclick="WMSViewsOps.retPickerClearField('q')" class="hidden absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md hover:bg-slate-100 text-slate-400 hover:text-on-surface flex items-center justify-center"><span class="material-symbols-outlined text-[15px]">close</span></button>
                </div>
              </div>
            </div>

            <div id="retPickerChips" class="hidden flex-wrap items-center gap-1.5"></div>
            <div id="retPickerResults" class="rounded-xl border border-border-table bg-white overflow-hidden"></div>
          </div>

          <!-- Kartu Material Terpilih (Terkunci / Read-Only) -->
          <div id="retSelectedCard">${buildReturSelectedCardHtml()}</div>
          ` : `
          <!-- MODE DARURAT OWNER (PILIH DARI MASTER MATERIAL — SEARCHABLE) -->
          <div class="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2">
            <span class="material-symbols-outlined text-[18px] text-semantic-amber mt-0.5 shrink-0">warning</span>
            <div>
              <strong>Mode Darurat Owner Aktif:</strong> Gunakan hanya jika material belum tercatat di Riwayat Barang Keluar. Material tetap wajib dipilih dari <strong>Master Material</strong> agar kode &amp; atribut akurat.
            </div>
          </div>

          <div class="rounded-xl border border-amber-300 bg-amber-50/30 p-3.5 space-y-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-xs font-bold text-on-surface">1. Cari &amp; Pilih dari Master Material * <span id="retMasterCount" class="ml-1 px-2 py-0.5 rounded-full bg-white border border-border-structural font-mono-data text-[10px]"></span></span>
              <div class="relative w-full sm:w-80">
                <span class="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-amber-700 text-[18px] pointer-events-none">search</span>
                <input id="retMasterQ" type="text" autocomplete="off" value="${esc(_returMasterPicker.q)}" oninput="WMSViewsOps.retMasterSearch(this.value)" onkeydown="if(event.key==='Enter')event.preventDefault();" placeholder="Ketik kode, deskripsi, warna, brand..." class="w-full h-9 pl-9 pr-8 rounded-lg bg-white border border-border-structural text-xs" />
                <button id="retMasterQClear" type="button" onclick="WMSViewsOps.retMasterClearQ()" class="hidden absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md hover:bg-slate-100 text-slate-400 flex items-center justify-center"><span class="material-symbols-outlined text-[15px]">close</span></button>
              </div>
            </div>
            <div id="retMasterResults" class="rounded-xl border border-border-table bg-white overflow-hidden"></div>
          </div>

          <div id="retMasterSelectedCard">${buildReturMasterSelectedCardHtml()}</div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label class="block text-xs font-bold mb-1">Asal Unit Produksi *</label>
              <select id="retMasterAsal" required onchange="WMSViewsOps.syncReturForm()" class="w-full h-11 rounded-lg border-border-structural text-xs font-bold">
                ${lines.map(function (l) { return `<option value="${esc(l.Nama_Line)}" ${sameKey(_returForm.asalMaster, l.Nama_Line) ? 'selected' : ''}>${esc(l.Nama_Line)} (${esc(l.Kategori_Unit)})</option>`; }).join('')}
              </select>
            </div>
            <div>
              <label class="block text-xs font-bold mb-1">PO Internal (Master PO) *</label>
              <select id="retMasterPo" required onchange="WMSViewsOps.syncReturForm()" class="w-full h-11 rounded-lg border-border-structural font-mono-data text-xs font-bold">
                <option value="">-- Pilih PO Internal --</option>
                ${pos.map(function (p) { return `<option value="${esc(p.No_PO_Internal)}" ${sameKey(_returForm.poMaster, p.No_PO_Internal) ? 'selected' : ''}>${esc(p.No_PO_Internal)} — ${esc(p.Brand || '')}</option>`; }).join('')}
              </select>
            </div>
          </div>
          `}

          <!-- Detail Retur yang Diisi Operator -->
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 pt-3 border-t border-border-table">
            <div>
              <label class="block text-xs font-bold mb-1">Nama Pengembali (Produksi) *</label>
              <input id="retPengembali" required type="text" value="${esc(_returForm.pengembali)}" oninput="WMSViewsOps.syncReturForm()" placeholder="Nama operator / leader produksi..." class="w-full h-11 rounded-lg border-border-structural text-xs" />
            </div>
            <div>
              <label class="block text-xs font-bold mb-1">Nama Penerima (Gudang) *</label>
              <input id="retPenerima" required type="text" value="${esc(curPenerima)}" oninput="WMSViewsOps.syncReturForm()" class="w-full h-11 rounded-lg border-border-structural text-xs" />
            </div>
            <div>
              <label class="block text-xs font-bold mb-1">Kondisi Barang *</label>
              <select id="retKondisi" onchange="WMSViewsOps.onReturKondisiChange(this.value)" class="w-full h-11 rounded-lg border-border-structural text-xs font-semibold">
                <option value="Baik" ${_returForm.kondisi === 'Baik' ? 'selected' : ''}>Baik (Layak Pakai — Kembali ke Rak Asal)</option>
                <option value="Perlu Cek" ${_returForm.kondisi === 'Perlu Cek' ? 'selected' : ''}>Perlu Pengecekan QC</option>
                <option value="Rijek" ${_returForm.kondisi === 'Rijek' ? 'selected' : ''}>Rijek / Cacat (Arahkan ke Lokator Reject)</option>
              </select>
            </div>
            <div>
              <label class="block text-xs font-bold mb-1">Lokator Tujuan Simpan *</label>
              <select id="retLok" required onchange="WMSViewsOps.syncReturForm()" class="w-full h-11 rounded-lg border-border-structural font-mono-data text-xs font-bold">
                ${lokList.map(function (l) {
                  const sub = [l.Nama_Zona, l.Rak_Baris].filter(Boolean).join(' • ');
                  return `<option value="${esc(l.Kode_Lokator)}" ${sameKey(_returForm.lokTujuan, l.Kode_Lokator) ? 'selected' : ''}>${esc(l.Kode_Lokator)}${sub ? ' — ' + esc(sub) : ''} (${esc(l.Tipe_Lokator)})</option>`;
                }).join('')}
              </select>
            </div>
            <div>
              <label class="block text-xs font-bold mb-1 flex items-center justify-between">
                <span>Qty Retur *</span>
                <span class="font-mono-data text-[10px] text-on-surface-variant">Satuan: <strong id="retQtySatuan">${esc(curSatuan)}</strong></span>
              </label>
              <input id="retQty" required type="number" min="0.01" ${selOut ? 'max="' + selOut.sisaRetur + '"' : ''} step="any" value="${esc(_returForm.qty)}" oninput="WMSViewsOps.syncReturForm()" placeholder="${selOut ? 'Maks. ' + num(selOut.sisaRetur) + ' ' + esc(selOut.tx.Satuan || '') : 'Masukkan jumlah retur...'}" class="w-full h-11 rounded-lg border-border-structural font-mono-data font-bold text-sm" />
            </div>
            <div>
              <label class="block text-xs font-bold mb-1">Alasan Retur</label>
              <input id="retAlasan" type="text" value="${esc(_returForm.alasan)}" oninput="WMSViewsOps.syncReturForm()" placeholder="Sisa produksi / salah ambil / cacat..." class="w-full h-11 rounded-lg border-border-structural text-xs" />
            </div>
          </div>

          <div class="flex justify-end pt-2 border-t border-border-table">
            <button type="submit" class="h-11 px-6 rounded-lg ${_returMode === 'owner_master' ? 'bg-semantic-amber hover:bg-amber-700' : 'bg-semantic-steel-blue hover:bg-sky-700'} text-white font-bold text-xs flex items-center gap-1.5">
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
                <th class="px-4 py-3">Pengembali / Penerima</th><th class="px-4 py-3">Material &amp; Lokator</th><th class="px-4 py-3">Alasan / Ref Slip</th><th class="px-4 py-3 text-right">Qty</th><th class="px-4 py-3 text-right">Aksi / Report</th>
              </tr>
            </thead>
            <tbody>
              ${(st.transaksi.retur || []).map(function (r) {
                return `<tr>
                  <td class="px-4 py-2.5 font-mono-data font-bold">${esc(r.No_Retur)}</td>
                  <td class="px-4 py-2.5 font-mono-data">${esc(String(r.Tanggal_Retur || '').slice(0, 10))}</td>
                  <td class="px-4 py-2.5"><span class="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 font-bold text-[10px]">${esc(r.Asal_Produksi)}</span></td>
                  <td class="px-4 py-2.5">${esc(r.Nama_Pengembali)}<div class="text-[10px] text-slate-500">Penerima: ${esc(r.Nama_Penerima)}</div></td>
                  <td class="px-4 py-2.5"><div class="font-mono-data font-bold">${esc(r.Kode_Barang)} → ${esc(r.Kode_Lokator_Tujuan)}</div><div class="text-[10px] text-slate-500">${esc(r.No_PO_Internal)} • ${esc(r.Ukuran)}/${esc(r.Warna)}</div></td>
                  <td class="px-4 py-2.5 text-[11px] text-on-surface-variant">${esc(r.Alasan_Retur || '-')}</td>
                  <td class="px-4 py-2.5 font-mono-data text-right font-bold text-emerald-700">+${num(r.Qty_Retur)} ${esc(r.Satuan)}</td>
                  <td class="px-4 py-2.5 text-right whitespace-nowrap space-x-1">
                    ${owner ? `<button onclick='WMSViewsOps.openEditReturModal(${JSON.stringify(r).replace(/'/g, "&#39;")})' class="h-8 px-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 font-bold text-[11px] inline-flex items-center gap-1"><span class="material-symbols-outlined text-[14px]">edit</span>Edit</button>` : ''}
                    <button onclick="WMSApp.openReport('retur','${esc(r.No_Retur)}')" class="h-8 px-2.5 rounded-lg border border-primary-container text-primary-container font-bold text-[11px]">PDF</button>
                  </td>
                </tr>`;
              }).join('') || '<tr><td colspan="8" class="px-4 py-8 text-center text-slate-400">Belum ada transaksi retur produksi.</td></tr>'}
            </tbody>
          </table>
        </div>`}
      </div>
    `;
    document.getElementById('mainContent').innerHTML = html;
    if (_returTab === 'form') {
      if (_returMode === 'outbound') updateReturPickerUI();
      else updateReturMasterPickerUI();
    }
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

  function setReturTab(t) { syncReturForm(); _returTab = t; renderRetur(); }
  function fillRetMat() {}
  async function submitRetur(e) {
    e.preventDefault();
    const form = e.target;
    const pengembali = document.getElementById('retPengembali').value.trim();
    const penerima = document.getElementById('retPenerima').value.trim();
    const lokTujuan = document.getElementById('retLok').value;
    const qty = Number(document.getElementById('retQty').value || 0);
    const kondisi = document.getElementById('retKondisi').value;
    const alasanUser = document.getElementById('retAlasan').value.trim();

    let payload = null;
    if (_returMode === 'owner_master' && isOwnerUser()) {
      const mat = (global.WMSApp.state.masters.material || []).find(function (x) { return sameKey(x.Kode_Barang, _returMasterPicker.selectedKode); });
      const asalMaster = document.getElementById('retMasterAsal') ? document.getElementById('retMasterAsal').value : '';
      const poMaster = document.getElementById('retMasterPo') ? document.getElementById('retMasterPo').value.trim() : '';
      if (!mat) { global.WMSApp.toast('Pilih material dari Master Material terlebih dahulu.', 'warning'); return; }
      if (!poMaster) { global.WMSApp.toast('Pilih PO Internal terlebih dahulu.', 'warning'); return; }
      if (qty <= 0) { global.WMSApp.toast('Qty Retur harus lebih dari 0.', 'error'); return; }
      payload = {
        Asal_Produksi: asalMaster,
        Nama_Pengembali: pengembali,
        Nama_Penerima: penerima,
        Kode_Barang: mat.Kode_Barang,
        No_PO_Internal: poMaster,
        Brand: mat.Brand || '',
        Deskripsi: mat.Deskripsi || '',
        Ukuran: mat.Ukuran || '-',
        Warna: mat.Warna || '-',
        Kode_Lokator_Tujuan: lokTujuan,
        Qty_Retur: qty,
        Satuan: mat.Satuan || 'PCS',
        Kondisi_Barang: kondisi,
        Alasan_Retur: '[Darurat Owner]' + (alasanUser ? ' ' + alasanUser : ' Retur dari ' + asalMaster)
      };
    } else {
      const item = findSelectedReturOutboundItem();
      if (!item) {
        global.WMSApp.toast('Pilih material dari Riwayat Barang Keluar terlebih dahulu.', 'warning');
        return;
      }
      if (qty <= 0 || qty > item.sisaRetur) {
        global.WMSApp.toast('Qty Retur (' + num(qty) + ') melebihi batas sisa retur (' + num(item.sisaRetur) + ' ' + (item.tx.Satuan || '') + ') pada slip ' + item.tx.No_Slip_Keluar + '.', 'error');
        return;
      }
      const tx = item.tx;
      payload = {
        Asal_Produksi: tx.Tujuan_Produksi,
        Nama_Pengembali: pengembali,
        Nama_Penerima: penerima,
        Kode_Barang: tx.Kode_Barang,
        No_PO_Internal: tx.No_PO_Internal || '',
        Brand: tx.Brand || '',
        Deskripsi: tx.Deskripsi || '',
        Ukuran: tx.Ukuran || '-',
        Warna: tx.Warna || '-',
        Kode_Lokator_Tujuan: lokTujuan,
        Qty_Retur: qty,
        Satuan: tx.Satuan || 'PCS',
        Kondisi_Barang: kondisi,
        Alasan_Retur: '[Ref: ' + tx.No_Slip_Keluar + ']' + (alasanUser ? ' ' + alasanUser : ' Retur dari ' + tx.Tujuan_Produksi)
      };
    }

    setSubmitBusy(form, true, 'Menyimpan Retur...');
    try {
      const res = await global.WMSApi.call('retur.create', payload);
      if (!res.success) { global.WMSApp.toast(res.message, 'error'); return; }
      _returPicker.selectedKey = '';
      _returMasterPicker.selectedKode = '';
      _returMasterPicker.q = '';
      _returForm = { pengembali: '', penerima: '', lokTujuan: '', qty: '', kondisi: 'Baik', alasan: '', asalMaster: '', poMaster: '' };
      resetReturPickerState();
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

  function syncMutasiForm() {
    const q = document.getElementById('mutQty');
    const l = document.getElementById('mutLokTujuan');
    const a = document.getElementById('mutAlasan');
    if (q) _mutasiForm.qty = q.value;
    if (l) _mutasiForm.lokTujuan = l.value;
    if (a) _mutasiForm.alasan = a.value;
  }

  function buildMutasiSelectedLotHtml() {
    const activeLots = getActiveLots();
    const selLot = _mutasiPresetLot ? activeLots.find(function (s) { return sameKey(s.ID_Stok, _mutasiPresetLot); }) : null;
    if (!selLot) {
      return `
        <div class="p-3 rounded-xl border border-dashed border-border-structural bg-slate-50 text-xs text-on-surface-variant flex items-center gap-2">
          <span class="material-symbols-outlined text-[18px] text-slate-400">touch_app</span>
          <span>Belum ada Lot Asal terpilih. Pilih salah satu lot pada daftar di atas atau klik <strong>Scan Barcode/QR Lot</strong>.</span>
        </div>`;
    }
    const meta = getLotLokMeta(selLot, buildLokatorLookup());
    return `
      <div class="p-3.5 rounded-xl border-2 border-secondary-container bg-orange-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="min-w-0 space-y-1">
          <div class="text-[10px] font-bold uppercase tracking-wider text-secondary-container flex items-center gap-1">
            <span class="material-symbols-outlined text-[14px]">check_circle</span>Lot Asal Terpilih
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="px-2 py-0.5 rounded bg-primary-container text-white font-mono-data font-bold text-xs">${esc(selLot.Kode_Lokator)}</span>
            ${meta.rakLabel ? `<span class="text-[11px] text-on-surface-variant font-medium">${esc(meta.rakLabel)}</span>` : ''}
            <span class="font-mono-data font-bold text-xs text-on-surface">${esc(selLot.Kode_Barang)}</span>
            <span class="px-1.5 py-0.5 rounded bg-white border border-sky-200 text-sky-900 font-mono-data text-[10px] font-bold">${esc(selLot.No_PO_Internal || '-')}</span>
          </div>
          <div class="text-xs text-on-surface">${esc(selLot.Brand)}${selLot.Deskripsi ? ' — ' + esc(selLot.Deskripsi) : ''} • <span class="font-mono-data">${esc(selLot.Ukuran || '-')}</span> / <strong>${esc(selLot.Warna || '-')}</strong></div>
        </div>
        <div class="flex items-center justify-between sm:justify-end gap-2 shrink-0">
          <div class="text-left sm:text-right mr-1">
            <div class="text-[9px] uppercase font-bold text-on-surface-variant">Saldo Tersedia</div>
            <div class="font-mono-data text-sm font-extrabold text-emerald-700">${num(selLot.Qty_Saldo)} ${esc(selLot.Satuan)}</div>
          </div>
          <button type="button" onclick="WMSViewsOps.fillMutasiMaxQty()" class="h-9 px-3 rounded-lg bg-white border border-emerald-600 text-emerald-700 hover:bg-emerald-50 font-bold text-[11px] shrink-0">Isi Semua</button>
          <button type="button" onclick="WMSViewsOps.clearMutasiLot()" class="h-9 px-2.5 rounded-lg bg-white border border-border-structural hover:bg-slate-100 text-on-surface-variant font-bold text-[11px] shrink-0" title="Batal pilih lot">Batal</button>
        </div>
      </div>`;
  }

  function selectMutasiLot(idStok) {
    const active = getActiveLots();
    const q = normText(idStok);
    const lot = active.find(function (s) { return normText(s.ID_Stok) === q; })
      || active.find(function (s) { return normText(s.Kode_Barang) === q; });
    if (!lot) {
      global.WMSApp.toast('Lot tidak ditemukan di stok aktif.', 'warning');
      return;
    }
    _mutasiPresetLot = lot.ID_Stok;
    const hid = document.getElementById('mutLotAsal');
    if (hid) hid.value = lot.ID_Stok;
    const card = document.getElementById('mutSelectedLotCard');
    if (card) card.innerHTML = buildMutasiSelectedLotHtml();
    const qtyEl = document.getElementById('mutQty');
    if (qtyEl) {
      qtyEl.max = lot.Qty_Saldo;
      if (!qtyEl.value || Number(qtyEl.value) > Number(lot.Qty_Saldo)) {
        qtyEl.placeholder = 'Maksimal ' + num(lot.Qty_Saldo) + ' ' + (lot.Satuan || '');
      }
    }
    updateLotPickerUI('mut');
    const label = lot.Kode_Barang || lot.Deskripsi || lot.ID_Stok;
    global.WMSApp.toast('Lot asal dipilih: ' + label + ' (' + lot.Kode_Lokator + ' • ' + (lot.Warna || '-') + ')', 'success');
  }

  function clearMutasiLot() {
    _mutasiPresetLot = '';
    const hid = document.getElementById('mutLotAsal');
    if (hid) hid.value = '';
    const card = document.getElementById('mutSelectedLotCard');
    if (card) card.innerHTML = buildMutasiSelectedLotHtml();
    const qtyEl = document.getElementById('mutQty');
    if (qtyEl) { qtyEl.removeAttribute('max'); qtyEl.placeholder = 'Masukkan jumlah...'; }
    updateLotPickerUI('mut');
  }

  function fillMutasiMaxQty() {
    const lot = getActiveLots().find(function (s) { return sameKey(s.ID_Stok, _mutasiPresetLot); });
    if (!lot) return;
    const qtyEl = document.getElementById('mutQty');
    if (qtyEl) {
      qtyEl.value = lot.Qty_Saldo;
      _mutasiForm.qty = String(lot.Qty_Saldo);
      qtyEl.focus();
    }
  }

  function renderMutasi() {
    const st = global.WMSApp.state;
    const owner = isOwnerUser();
    const activeLots = getActiveLots();
    const tipeMap = { Pindah_Lokator: 'Reguler', Ke_Scrap: 'Scrap', Ke_Reject: 'Reject', Ke_Allowance: 'Allowance' };
    const targetTipe = tipeMap[_mutasiJenis];
    const filteredLoks = (st.masters.lokator || []).filter(function (l) { return l.Tipe_Lokator === targetTipe; });
    const lokOptions = filteredLoks.length ? filteredLoks : (st.masters.lokator || []);
    const selLot = _mutasiPresetLot ? activeLots.find(function (s) { return sameKey(s.ID_Stok, _mutasiPresetLot); }) : null;
    if (_mutasiPresetLot && !selLot) _mutasiPresetLot = '';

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
          <input type="hidden" id="mutLotAsal" value="${esc(_mutasiPresetLot)}" />

          ${buildLotPickerHtml('mut', {
            title: '1. Cari & Pilih Lot / Lokator Asal *',
            scanFn: 'WMSViewsOps.scanMutasiAsal()',
            scanLabel: 'Scan Lot Asal'
          })}

          <div id="mutSelectedLotCard">${buildMutasiSelectedLotHtml()}</div>

          <div class="grid grid-cols-1 lg:grid-cols-3 gap-3.5 pt-2 border-t border-border-table">
            <div>
              <label class="block text-xs font-bold mb-1">2. Qty Dipindahkan *</label>
              <input id="mutQty" required type="number" min="0.01" ${selLot ? 'max="' + selLot.Qty_Saldo + '"' : ''} step="any" value="${esc(_mutasiForm.qty)}" oninput="WMSViewsOps.syncMutasiForm()" placeholder="${selLot ? 'Maksimal ' + num(selLot.Qty_Saldo) + ' ' + esc(selLot.Satuan || '') : 'Masukkan jumlah...'}" class="w-full h-11 rounded-lg border-border-structural font-mono-data font-bold text-sm" />
            </div>
            <div>
              <label class="block text-xs font-bold mb-1">3. Lokator Tujuan (${targetTipe}) *</label>
              <select id="mutLokTujuan" required onchange="WMSViewsOps.syncMutasiForm()" class="w-full h-11 rounded-lg border-border-structural font-mono-data text-xs font-bold">
                ${lokOptions.map(function (l) {
                  const sub = [l.Nama_Zona, l.Rak_Baris].filter(Boolean).join(' • ');
                  return `<option value="${esc(l.Kode_Lokator)}" ${sameKey(_mutasiForm.lokTujuan, l.Kode_Lokator) ? 'selected' : ''}>${esc(l.Kode_Lokator)}${sub ? ' — ' + esc(sub) : ''} (${esc(l.Tipe_Lokator)})</option>`;
                }).join('')}
              </select>
            </div>
            <div>
              <label class="block text-xs font-bold mb-1">4. Alasan Pemindahan / Keterangan Rijek *</label>
              <input id="mutAlasan" required type="text" value="${esc(_mutasiForm.alasan)}" oninput="WMSViewsOps.syncMutasiForm()" placeholder="Contoh: Sobek saat bongkar / warna belang / pindah rak..." class="w-full h-11 rounded-lg border-border-structural text-xs" />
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
    updateLotPickerUI('mut');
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

  function setMutasiJenis(j) { syncMutasiForm(); _mutasiForm.lokTujuan = ''; _mutasiJenis = j; renderMutasi(); }
  function scanMutasiAsal() {
    global.WMSScanner.openScanModal('Scan Lot Asal untuk Mutasi', selectMutasiLot);
  }
  async function submitMutasi(e) {
    e.preventDefault();
    const form = e.target;
    const lotId = (document.getElementById('mutLotAsal') && document.getElementById('mutLotAsal').value) || _mutasiPresetLot;
    if (!lotId) {
      global.WMSApp.toast('Pilih Lot & Lokator Asal terlebih dahulu.', 'warning');
      return;
    }
    const selLot = getActiveLots().find(function (s) { return sameKey(s.ID_Stok, lotId); });
    const qtyVal = Number(document.getElementById('mutQty').value || 0);
    if (selLot && (qtyVal <= 0 || qtyVal > Number(selLot.Qty_Saldo))) {
      global.WMSApp.toast('Qty mutasi tidak valid atau melebihi saldo (' + num(selLot.Qty_Saldo) + ').', 'error');
      return;
    }
    setSubmitBusy(form, true, 'Memproses Mutasi...');
    try {
      const res = await global.WMSApi.call('mutasi.create', {
        Jenis_Mutasi: _mutasiJenis,
        ID_Stok_Asal: lotId,
        Lokator_Tujuan: document.getElementById('mutLokTujuan').value,
        Qty_Mutasi: qtyVal,
        Alasan: document.getElementById('mutAlasan').value.trim()
      });
      if (!res.success) { global.WMSApp.toast(res.message, 'error'); return; }
      _mutasiPresetLot = '';
      _mutasiForm = { qty: '', lokTujuan: '', alasan: '' };
      resetLotPickerState('mut');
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
    togglePlDoneSection: togglePlDoneSection,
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
    lotPickerOpenDrop: lotPickerOpenDrop,
    lotPickerToggleDrop: lotPickerToggleDrop,
    lotPickerInput: lotPickerInput,
    lotPickerSelectLok: lotPickerSelectLok,
    lotPickerSelectPo: lotPickerSelectPo,
    lotPickerClearField: lotPickerClearField,
    lotPickerReset: lotPickerReset,
    lotPickerShowMore: lotPickerShowMore,
    lotPickerKeydown: lotPickerKeydown,
    lotPickerPick: lotPickerPick,
    renderOutbound: renderOutbound,
    syncOutboundForm: syncOutboundForm,
    focusOutboundCartLot: focusOutboundCartLot,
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
    openCancelOutboundModal: openCancelOutboundModal,
    submitCancelOutbound: submitCancelOutbound,
    renderRetur: renderRetur,
    setReturTab: setReturTab,
    setReturMode: setReturMode,
    syncReturForm: syncReturForm,
    retPickerOpenDrop: retPickerOpenDrop,
    retPickerToggleDrop: retPickerToggleDrop,
    retPickerInput: retPickerInput,
    retPickerSelectLine: retPickerSelectLine,
    retPickerSelectPo: retPickerSelectPo,
    retPickerClearField: retPickerClearField,
    retPickerReset: retPickerReset,
    retPickerShowMore: retPickerShowMore,
    retPickerKeydown: retPickerKeydown,
    scanReturOutbound: scanReturOutbound,
    selectReturOutboundItem: selectReturOutboundItem,
    clearReturSelection: clearReturSelection,
    fillReturMaxQty: fillReturMaxQty,
    onReturKondisiChange: onReturKondisiChange,
    retMasterSearch: retMasterSearch,
    retMasterClearQ: retMasterClearQ,
    selectReturMasterMat: selectReturMasterMat,
    clearReturMasterMat: clearReturMasterMat,
    fillRetMat: fillRetMat,
    submitRetur: submitRetur,
    openEditReturModal: openEditReturModal,
    submitEditRetur: submitEditRetur,
    renderMutasi: renderMutasi,
    syncMutasiForm: syncMutasiForm,
    selectMutasiLot: selectMutasiLot,
    clearMutasiLot: clearMutasiLot,
    fillMutasiMaxQty: fillMutasiMaxQty,
    setMutasiJenis: setMutasiJenis,
    quickMutasiLot: quickMutasiLot,
    scanMutasiAsal: scanMutasiAsal,
    submitMutasi: submitMutasi,
    openEditMutasiModal: openEditMutasiModal,
    submitEditMutasi: submitEditMutasi
  };
})(window);
