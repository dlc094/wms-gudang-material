/**
 * ============================================================================
 * APP.JS — Instant Zero-Delay SPA Controller & SWR State Store
 * ============================================================================
 * Menggabungkan seluruh modul frontend:
 * - SWR Cache Instant Boot (< 5ms tampil dari cache lokal, sync diam-diam di background)
 * - Navigasi 0ms antar semua 11 menu utama + RBAC otomatis untuk Admin/Manager/Owner
 * - Verifikasi publik QR (?verif=...) untuk dokumen resmi Doc Engine & Barcode Lot
 */
(function (global) {
  'use strict';

  const MENU_CONFIG = [
    { group: 'grp_ops', id: 'dashboard', labelKey: 'nav_dashboard', icon: 'dashboard', subKey: 'sub_dashboard' },
    { group: 'grp_ops', id: 'scan', labelKey: 'nav_scan', icon: 'qr_code_scanner', subKey: 'sub_scan' },
    { group: 'grp_ops', id: 'packinglist', labelKey: 'nav_packinglist', icon: 'inventory', subKey: 'sub_packinglist', badgeKey: 'pendingPl' },
    { group: 'grp_ops', id: 'outbound', labelKey: 'nav_outbound', icon: 'local_shipping', subKey: 'sub_outbound' },
    { group: 'grp_ops', id: 'retur', labelKey: 'nav_retur', icon: 'assignment_return', subKey: 'sub_retur' },
    { group: 'grp_ops', id: 'mutasi', labelKey: 'nav_mutasi', icon: 'swap_horiz', subKey: 'sub_mutasi' },
    { group: 'grp_ops', id: 'wip_sewing', labelKey: 'nav_wip_sewing', icon: 'content_cut', subKey: 'sub_wip_sewing', badgeKey: 'pendingWipPl' },
    { group: 'grp_inv', id: 'stok', labelKey: 'nav_stok', icon: 'layers', subKey: 'sub_stok' },
    { group: 'grp_inv', id: 'sto', labelKey: 'nav_sto', icon: 'fact_check', subKey: 'sub_sto', badgeKey: 'pendingSto' },
    { group: 'grp_inv', id: 'reports', labelKey: 'nav_reports', icon: 'description', subKey: 'sub_reports' },
    { group: 'grp_sys', id: 'master', labelKey: 'nav_master', icon: 'database', subKey: 'sub_master' },
    { group: 'grp_sys', id: 'import', labelKey: 'nav_import', icon: 'upload_file', subKey: 'sub_import' },
    { group: 'grp_sys', id: 'owner', labelKey: 'nav_owner', icon: 'admin_panel_settings', subKey: 'sub_owner', roles: ['Owner'] }
  ];

  function tr(k, fb) {
    return global.WMSI18n ? global.WMSI18n.t(k, fb) : (fb || k);
  }

  const state = {
    user: null,
    settings: {},
    dashboard: null,
    masters: { lokator: [], supplier: [], po: [], material: [], produksi: [] },
    stok: [],
    packinglist: { headers: [], details: [] },
    transaksi: { masuk: [], keluar: [], retur: [], mutasi: [] },
    sto: { headers: [], details: [] },
    wip: { stok: [], plHeaders: [], plDetails: [], masuk: [], keluar: [], retur: [] },
    struk: { templates: [], printer: {} },
    docEngine: { templates: [], pejabat: [], dokumenTerbaru: [] },
    currentRoute: 'dashboard'
  };

  function getVisibleMenus() {
    const role = (state.user && state.user.role) || 'Admin';
    return MENU_CONFIG.filter(function (m) {
      return !m.roles || m.roles.indexOf(role) > -1;
    });
  }

  const TEXT_KEYS = [
    'No_Packinglist', 'PL_Detail_ID', 'No_Kontainer', 'No_PO_Internal', 'Supplier_ID', 'Supplier_Nama',
    'Kode_Barang', 'Barcode_SKU', 'Kode_Lokator', 'Kode_Lokator_Tujuan', 'Kode_Lokator_Asal',
    'Lokator_Asal', 'Lokator_Tujuan', 'ID_Stok', 'ID_Stok_Asal', 'ID_Stok_Tujuan', 'Kode_Line',
    'No_Terima', 'No_Slip_Keluar', 'No_Retur', 'No_Mutasi', 'No_STO', 'STO_Detail_ID',
    'ID_WIP_Stok', 'Tujuan_Perakitan', 'Arah_Retur', 'Unit_Terkait', 'Nama_Pengirim', 'Nama_Penerima',
    'Brand', 'Deskripsi', 'Nama_Mandarin', 'Ukuran', 'Size', 'Warna', 'Satuan', 'Kontak', 'User_ID', 'Username'
  ];

  function normalizeRows(rows) {
    if (!Array.isArray(rows)) return [];
    return rows.map(function (r) {
      if (!r || typeof r !== 'object') return r;
      const copy = Object.assign({}, r);
      for (let i = 0; i < TEXT_KEYS.length; i++) {
        const k = TEXT_KEYS[i];
        if (copy[k] !== undefined && copy[k] !== null && typeof copy[k] !== 'string') {
          copy[k] = String(copy[k]);
        }
      }
      return copy;
    });
  }

  function applyBootData(d) {
    if (!d) return;
    if (d.user) state.user = d.user;
    if (d.settings) state.settings = d.settings;
    if (d.dashboard) state.dashboard = d.dashboard;
    if (d.masters) {
      state.masters = {
        lokator: normalizeRows(d.masters.lokator),
        supplier: normalizeRows(d.masters.supplier),
        po: normalizeRows(d.masters.po),
        material: normalizeRows(d.masters.material),
        produksi: normalizeRows(d.masters.produksi)
      };
    }
    if (d.stok) state.stok = normalizeRows(d.stok);
    if (d.packinglist) {
      state.packinglist = {
        headers: normalizeRows(d.packinglist.headers),
        details: normalizeRows(d.packinglist.details)
      };
    }
    if (d.transaksi) {
      state.transaksi = {
        masuk: normalizeRows(d.transaksi.masuk),
        keluar: normalizeRows(d.transaksi.keluar),
        retur: normalizeRows(d.transaksi.retur),
        mutasi: normalizeRows(d.transaksi.mutasi)
      };
    }
    if (d.sto) {
      state.sto = {
        headers: normalizeRows(d.sto.headers),
        details: normalizeRows(d.sto.details)
      };
    }
    if (d.wip) {
      state.wip = {
        stok: normalizeRows(d.wip.stok),
        plHeaders: normalizeRows(d.wip.plHeaders),
        plDetails: normalizeRows(d.wip.plDetails),
        masuk: normalizeRows(d.wip.masuk),
        keluar: normalizeRows(d.wip.keluar),
        retur: normalizeRows(d.wip.retur)
      };
    }
    if (d.struk) {
      state.struk = d.struk;
      global.StrukPrinter.pasang({
        templates: d.struk.templates || [],
        server: d.struk.printer || {},
        logoUrl: (d.settings && d.settings.COMPANY_LOGO_URL) || '',
        appUrl: location.origin + location.pathname
      });
    }
    if (d.docEngine) state.docEngine = d.docEngine;
    renderChrome();
  }

  function renderChrome() {
    if (!state.user) return;
    const initials = String(state.user.nama || state.user.username || 'U').slice(0, 2).toUpperCase();
    document.getElementById('sideUserAvatar').textContent = initials;
    document.getElementById('sideUserName').textContent = state.user.nama || state.user.username;
    document.getElementById('sideUserRole').textContent = state.user.role;
    document.getElementById('mobileRolePill').textContent = state.user.role;
    document.getElementById('drawerUserName').textContent = state.user.nama || state.user.username;
    document.getElementById('drawerUserRole').textContent = state.user.role;
    const isDemo = global.WMSApi.isDemoMode();
    document.getElementById('demoTopBadge').classList.toggle('hidden', !isDemo);
    const demoBanner = document.getElementById('demoTrainingBanner');
    if (demoBanner) demoBanner.classList.toggle('hidden', !isDemo);
    const btnExitLive = document.getElementById('btnExitDemoToLive');
    if (btnExitLive && global.WMSApi.hasLiveGasUrl) {
      btnExitLive.classList.toggle('hidden', !global.WMSApi.hasLiveGasUrl());
    }

    const badges = {
      pendingPl: (state.packinglist.headers || []).filter(function (h) { return h.Status_Bongkar !== 'Selesai'; }).length,
      pendingSto: (state.sto.headers || []).filter(function (h) { return h.Status_Approval === 'Menunggu Approval'; }).length,
      pendingWipPl: ((state.wip && state.wip.plHeaders) || []).filter(function (h) { return h.Status_Bongkar !== 'Selesai'; }).length
    };

    const langSel = document.getElementById('langSwitcher');
    if (langSel && global.WMSI18n) langSel.value = global.WMSI18n.getLang();
    const lblRef = document.getElementById('lblBtnRefresh');
    if (lblRef) lblRef.textContent = tr('btn_refresh', 'Refresh');
    const lblScan = document.getElementById('lblBtnQuickScan');
    if (lblScan) lblScan.textContent = tr('btn_quick_scan', 'Scan Cepat');

    const menus = getVisibleMenus();
    const groups = ['grp_ops', 'grp_inv', 'grp_sys'];
    document.getElementById('sidebarNav').innerHTML = groups.map(function (g) {
      const items = menus.filter(function (m) { return m.group === g; });
      if (!items.length) return '';
      return `
        <div>
          <div class="px-3 mb-1.5 text-[10px] font-bold tracking-widest text-slate-500">${tr(g)}</div>
          <ul class="space-y-1">
            ${items.map(function (m) {
              const act = state.currentRoute === m.id;
              const bVal = m.badgeKey ? badges[m.badgeKey] : 0;
              return `
                <li>
                  <button onclick="WMSApp.go('${m.id}')" class="w-full flex items-center justify-between px-3 py-2.5 rounded-lg font-semibold transition-all ${act ? 'bg-secondary-container/20 border-l-4 border-secondary-container text-white' : 'text-slate-300 hover:bg-inverse-surface hover:text-white'}">
                    <span class="flex items-center gap-2.5 truncate">
                      <span class="material-symbols-outlined text-[19px] ${act ? 'text-secondary-container' : ''}">${m.icon}</span>
                      <span class="truncate">${tr(m.labelKey)}</span>
                    </span>
                    ${bVal > 0 ? `<span class="px-1.5 py-0.5 rounded-full text-[10px] font-mono-data font-bold bg-secondary-container text-white">${bVal}</span>` : ''}
                  </button>
                </li>`;
            }).join('')}
          </ul>
        </div>`;
    }).join('');

    // Sinkronisasi Mobile Bottom Nav Active State & Bahasa
    const mLabels = { dashboard: tr('mnav_home'), packinglist: tr('mnav_in'), outbound: tr('mnav_out') };
    document.querySelectorAll('.mnav-btn').forEach(function (btn) {
      const key = btn.getAttribute('data-mnav');
      const act = key === state.currentRoute;
      btn.classList.toggle('text-secondary-container', act);
      btn.classList.toggle('text-on-primary-container', !act);
      const sp = btn.querySelector('span:last-child');
      if (sp && mLabels[key]) sp.textContent = mLabels[key];
    });

    // Mobile Drawer Grid
    document.getElementById('mobileDrawerGrid').innerHTML = menus.map(function (m) {
      return `
        <button onclick="WMSApp.toggleMobileDrawer(false);WMSApp.go('${m.id}')" class="p-3 rounded-xl border border-border-table bg-slate-50 active:bg-orange-50 flex flex-col items-center text-center gap-1.5">
          <span class="material-symbols-outlined text-[22px] text-primary-container">${m.icon}</span>
          <span class="text-[11px] font-bold text-on-surface leading-tight">${tr(m.labelKey)}</span>
        </button>`;
    }).join('');
  }

  function go(route, params) {
    if (state.currentRoute === 'scan' && route !== 'scan' && global.WMSScanner) {
      global.WMSScanner.stopCamera();
    }
    state.currentRoute = route;
    const meta = MENU_CONFIG.find(function (m) { return m.id === route; }) || MENU_CONFIG[0];
    document.getElementById('pageTitle').textContent = tr(meta.labelKey);
    document.getElementById('pageSubtitle').textContent = tr(meta.subKey);
    renderChrome();

    // Render 0ms langsung dari state memori!
    if (route === 'dashboard') global.WMSViewsOps.renderDashboard();
    else if (route === 'scan') global.WMSScanner.render(params && params.mode);
    else if (route === 'packinglist') global.WMSViewsOps.renderPackinglist();
    else if (route === 'outbound') global.WMSViewsOps.renderOutbound();
    else if (route === 'retur') global.WMSViewsOps.renderRetur();
    else if (route === 'mutasi') global.WMSViewsOps.renderMutasi();
    else if (route === 'wip_sewing') global.WMSViewsWip.render();
    else if (route === 'stok') global.WMSViewsInv.renderStok();
    else if (route === 'sto') global.WMSViewsInv.renderSto();
    else if (route === 'reports') global.DocEngineUI.render(params);
    else if (route === 'master') global.WMSViewsInv.renderMaster();
    else if (route === 'import') global.WMSImporter.render();
    else if (route === 'owner') global.WMSViewsInv.renderOwnerAdmin();

    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function openReport(type, docKey) {
    go('reports', { type: type, docKey: docKey });
  }

  async function refreshData(showFeedback) {
    const icon = document.getElementById('syncIcon');
    if (icon) icon.classList.add('animate-spin');
    try {
      const res = await global.WMSApi.call('boot');
      if (res.success && res.data) {
        global.WMSApi.setCachedBoot(res.data);
        applyBootData(res.data);
        // Perbarui tampilan aktif saat ini tanpa mengganggu input/form yang sedang diisi
        if (state.currentRoute === 'dashboard') {
          global.WMSViewsOps.renderDashboard();
        } else if (showFeedback) {
          const isUnloadingOpen = !!document.querySelector('[data-unld-row]');
          if (state.currentRoute === 'packinglist' && !isUnloadingOpen) global.WMSViewsOps.renderPackinglist();
          else if (state.currentRoute === 'wip_sewing' && !document.querySelector('[data-wip-unld-row]')) global.WMSViewsWip.render();
          else if (state.currentRoute === 'stok') global.WMSViewsInv.renderStok();
          else if (state.currentRoute === 'sto') global.WMSViewsInv.renderSto();
          else if (state.currentRoute === 'reports') global.DocEngineUI.render();
          else if (state.currentRoute === 'master') global.WMSViewsInv.renderMaster();
          else if (state.currentRoute === 'owner') global.WMSViewsInv.renderOwnerAdmin();
        }
        if (showFeedback) toast('Data tersinkronisasi (' + (res.ms || 0) + ' ms' + (res.cached ? ' • Cache' : '') + ')', 'success');
      }
    } catch (err) {
      if (showFeedback) toast('Gagal menyinkronkan data: ' + err.message, 'error');
    } finally {
      if (icon) icon.classList.remove('animate-spin');
    }
  }

  // --------------------------------------------------------------------------
  // LOGIN / LOGOUT & VERIFIKASI PUBLIK QR
  // --------------------------------------------------------------------------
  function showLogin() {
    global.WMSApi.stopAdaptiveSync();
    document.getElementById('appShell').classList.add('hidden');
    document.getElementById('loginScreen').classList.remove('hidden');
    document.getElementById('demoLoginHint').classList.toggle('hidden', !global.WMSApi.isDemoMode());
  }

  async function enterApp(initialUser) {
    document.getElementById('loginScreen').classList.add('hidden');
    document.getElementById('appShell').classList.remove('hidden');

    // SWR Instant Load: tampilkan cache terakhir dalam < 5ms jika tersedia
    const swr = global.WMSApi.getCachedBoot();
    if (swr && swr.data) {
      applyBootData(swr.data);
      if (initialUser) state.user = initialUser;
      go('dashboard');
      refreshData(false); // Revalidate diam-diam di latar belakang
    } else {
      document.getElementById('mainContent').innerHTML = '<div class="grid grid-cols-2 lg:grid-cols-5 gap-4">' + '<div class="skeleton h-28"></div>'.repeat(5) + '</div><div class="skeleton h-64 mt-5"></div>';
      await refreshData(false);
      go('dashboard');
    }

    global.WMSApi.startAdaptiveSync(function () { return refreshData(false); });
  }

  async function handleLoginSubmit(e) {
    e.preventDefault();
    const u = document.getElementById('loginUsername').value.trim();
    const p = document.getElementById('loginPassword').value;
    const errEl = document.getElementById('loginError');
    const btn = document.getElementById('btnLoginSubmit');
    errEl.classList.add('hidden');
    btn.disabled = true;
    btn.innerHTML = '<span>Memverifikasi...</span>';

    try {
      const res = await global.WMSApi.call('auth.login', { username: u, password: p }, { silentAuth: true });
      if (!res.success) {
        errEl.textContent = res.message || 'Login gagal.';
        errEl.classList.remove('hidden');
        return;
      }
      global.WMSApi.setToken(res.data.token);
      global.WMSApi.clearCachedBoot();
      toast(res.message || 'Selamat datang!', 'success');
      await enterApp(res.data.user);
    } catch (err) {
      errEl.textContent = 'Gagal terhubung ke server API: ' + err.message;
      errEl.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<span class="material-symbols-outlined text-[20px]">login</span><span>MASUK KE SISTEM</span>';
    }
  }

  function stripDemoUrlParam() {
    try {
      const url = new URL(location.href);
      if (url.searchParams.has('demo') || url.searchParams.has('latihan') || url.searchParams.get('mode') === 'demo') {
        url.searchParams.delete('demo');
        url.searchParams.delete('latihan');
        if (url.searchParams.get('mode') === 'demo') url.searchParams.delete('mode');
        history.replaceState(null, '', url.pathname + (url.searchParams.toString() ? '?' + url.searchParams.toString() : '') + url.hash);
      }
    } catch (e) {}
  }

  function quickDemoLogin(roleUser) {
    enterTrainingDemo(roleUser);
  }

  async function enterTrainingDemo(roleUser) {
    global.WMSApi.setDemoMode(true);
    const uname = String(roleUser || 'admin').trim().toLowerCase();
    const res = await global.WMSApi.call('auth.login', { username: uname, password: 'demo1234' }, { silentAuth: true });
    if (!res || !res.success) {
      toast((res && res.message) || 'Gagal masuk Mode Latihan.', 'error');
      return;
    }
    global.WMSApi.setToken(res.data.token);
    global.WMSApi.clearCachedBoot();
    toast('Mode Latihan aktif sebagai ' + res.data.user.role + ' (aman — data simulasi lokal).', 'success');
    await enterApp(res.data.user);
  }

  async function resetTrainingDemo() {
    if (!global.WMSApi.isDemoMode()) return;
    const db = global.WMSApi.resetDemoDb();
    await refreshData(false);
    go(state.currentRoute || 'dashboard');
    toast('Data latihan diacak ulang (' + (db.stok ? db.stok.length : 0) + ' lot stok siap dicoba)!', 'success');
  }

  function exitTrainingDemo() {
    global.WMSApi.stopAdaptiveSync();
    global.WMSApi.setDemoMode(false);
    stripDemoUrlParam();
    toggleMobileDrawer(false);
    showLogin();
    toast('Kembali ke Mode Live. Silakan login dengan akun resmi Anda.', 'info');
  }

  function copyDemoLink() {
    const link = location.origin + location.pathname + '?demo=1';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(link).then(function () {
        toast('Link Mode Latihan berhasil disalin! Bagikan ke user baru.', 'success');
      }).catch(function () {
        prompt('Salin link Mode Latihan berikut:', link);
      });
    } else {
      prompt('Salin link Mode Latihan berikut:', link);
    }
  }

  async function logout() {
    const wasDemo = global.WMSApi.isDemoMode();
    try { await global.WMSApi.call('auth.logout', {}, { silentAuth: true }); } catch (e) {}
    global.WMSApi.setToken('');
    global.WMSApi.clearCachedBoot();
    if (wasDemo && global.WMSApi.hasLiveGasUrl && global.WMSApi.hasLiveGasUrl()) {
      global.WMSApi.setDemoMode(false);
      stripDemoUrlParam();
    }
    toggleMobileDrawer(false);
    showLogin();
    toast(wasDemo ? 'Keluar dari Mode Latihan.' : 'Anda telah keluar dari sistem.', 'info');
  }

  function onSessionExpired() {
    showLogin();
    toast('Sesi Anda telah berakhir. Silakan login kembali.', 'warning');
  }

  async function checkPublicVerificationUrl() {
    const params = new URLSearchParams(location.search);
    const kode = params.get('verif');
    if (!kode) return;
    const sig = params.get('sig') || '';
    const res = await global.WMSApi.call('de.verifikasi', { kode: kode, sig: sig }, { silentAuth: true });
    const d = (res && res.data) || {};
    openModal(`
      <div class="p-6 text-center space-y-3">
        <div class="w-14 h-14 rounded-full mx-auto flex items-center justify-center ${d.valid ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}">
          <span class="material-symbols-outlined text-[34px]">${d.valid ? 'verified' : 'gpp_bad'}</span>
        </div>
        <h3 class="font-bold text-base">${d.valid ? 'DOKUMEN / LABEL TERVERIFIKASI ASLI' : 'KODE VERIFIKASI TIDAK VALID'}</h3>
        <p class="text-xs text-on-surface-variant">${res.message || ''}</p>
        ${d.nomor ? `<div class="p-3 bg-slate-50 rounded-lg border font-mono-data text-xs">No: <strong>${d.nomor}</strong><br/>Status: ${d.status} • Oleh: ${d.oleh}</div>` : ''}
        <button onclick="WMSApp.closeModal()" class="h-10 px-5 rounded-lg bg-primary-container text-white font-bold text-xs">Tutup</button>
      </div>`, 'max-w-md');
  }

  // --------------------------------------------------------------------------
  // MODAL, DRAWER & TOAST HELPERS
  // --------------------------------------------------------------------------
  function openModal(html, maxWidthClass) {
    const root = document.getElementById('modalRoot');
    const dlg = document.getElementById('modalDialog');
    dlg.className = 'relative z-10 w-full ' + (maxWidthClass || 'max-w-2xl') + ' bg-white rounded-xl border border-border-structural shadow-2xl max-h-[92vh] flex flex-col overflow-hidden';
    dlg.innerHTML = html;
    root.classList.remove('hidden');
  }

  function closeModal() {
    document.getElementById('modalRoot').classList.add('hidden');
    document.getElementById('modalDialog').innerHTML = '';
  }

  function toggleMobileDrawer(show) {
    document.getElementById('mobileDrawer').classList.toggle('hidden', !show);
  }

  function toast(message, type) {
    const colors = {
      success: 'bg-emerald-700 text-white',
      error: 'bg-red-700 text-white',
      warning: 'bg-amber-600 text-white',
      info: 'bg-primary-container text-white'
    };
    const icons = { success: 'check_circle', error: 'error', warning: 'warning', info: 'info' };
    const t = type || 'info';
    const el = document.createElement('div');
    el.className = 'pointer-events-auto px-4 py-3 rounded-xl shadow-lg flex items-center gap-2.5 text-xs font-bold ' + (colors[t] || colors.info);
    el.innerHTML = `<span class="material-symbols-outlined text-[18px]">${icons[t] || 'info'}</span><span class="flex-1">${message}</span>`;
    const box = document.getElementById('toastContainer');
    box.appendChild(el);
    setTimeout(function () { el.remove(); }, 3600);
  }

  // --------------------------------------------------------------------------
  // BOOTSTRAP ON DOM READY
  // --------------------------------------------------------------------------
  document.addEventListener('DOMContentLoaded', function () {
    document.getElementById('loginForm').addEventListener('submit', handleLoginSubmit);
    document.getElementById('btnTogglePass').addEventListener('click', function () {
      const inp = document.getElementById('loginPassword');
      inp.type = inp.type === 'password' ? 'text' : 'password';
    });

    checkPublicVerificationUrl();

    const demoParam = global.WMSApi.getUrlDemoParam ? global.WMSApi.getUrlDemoParam() : '';
    if (global.WMSApi.getToken()) {
      enterApp();
    } else if (demoParam === 'admin' || demoParam === 'manager' || demoParam === 'owner') {
      enterTrainingDemo(demoParam);
    } else {
      showLogin();
    }
  });

  function onLanguageChanged(lang) {
    renderChrome();
    if (state.user) {
      go(state.currentRoute);
      const names = { id: 'Bahasa Indonesia', en: 'English', zh: '中文 (Mandarin)' };
      toast(tr('lang_label') + ': ' + (names[lang] || lang), 'info');
    }
  }

  function saveBootCache() {
    try {
      global.WMSApi.setCachedBoot({
        user: state.user,
        settings: state.settings,
        dashboard: state.dashboard,
        masters: state.masters,
        stok: state.stok,
        packinglist: state.packinglist,
        transaksi: state.transaksi,
        sto: state.sto,
        wip: state.wip,
        struk: state.struk,
        docEngine: state.docEngine
      });
    } catch (e) {}
  }

  function applyWipData(wipData) {
    if (!wipData) return;
    state.wip = {
      stok: normalizeRows(wipData.stok),
      plHeaders: normalizeRows(wipData.plHeaders),
      plDetails: normalizeRows(wipData.plDetails),
      masuk: normalizeRows(wipData.masuk),
      keluar: normalizeRows(wipData.keluar),
      retur: normalizeRows(wipData.retur)
    };
    saveBootCache();
    renderChrome();
  }

  global.WMSApp = {
    state: state,
    go: go,
    openReport: openReport,
    refreshData: refreshData,
    saveBootCache: saveBootCache,
    applyWipData: applyWipData,
    logout: logout,
    quickDemoLogin: quickDemoLogin,
    enterTrainingDemo: enterTrainingDemo,
    resetTrainingDemo: resetTrainingDemo,
    exitTrainingDemo: exitTrainingDemo,
    copyDemoLink: copyDemoLink,
    onSessionExpired: onSessionExpired,
    onLanguageChanged: onLanguageChanged,
    openModal: openModal,
    closeModal: closeModal,
    toggleMobileDrawer: toggleMobileDrawer,
    toast: toast
  };
})(window);
