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
    { group: 'OPERASIONAL', id: 'dashboard', label: 'Dashboard', icon: 'dashboard', sub: 'Ringkasan stok real-time, tren masuk-keluar & 11 unit produksi' },
    { group: 'OPERASIONAL', id: 'scan', label: 'Scan Barcode / QR', icon: 'qr_code_scanner', sub: 'Cek stok instan via kamera HP atau USB/Bluetooth Barcode Scanner' },
    { group: 'OPERASIONAL', id: 'packinglist', label: 'Packinglist & Masuk', icon: 'inventory', sub: 'Input Packinglist Lokal/Import + Harga & Validasi Bongkar Lokator', badgeKey: 'pendingPl' },
    { group: 'OPERASIONAL', id: 'outbound', label: 'Barang Keluar', icon: 'local_shipping', sub: 'Pengeluaran material ke 11 unit produksi + Peminta & Penyiap' },
    { group: 'OPERASIONAL', id: 'retur', label: 'Retur Produksi', icon: 'assignment_return', sub: 'Pencatatan pengembalian material dari produksi ke gudang' },
    { group: 'OPERASIONAL', id: 'mutasi', label: 'Pindah Lokator / Rijek', icon: 'swap_horiz', sub: 'Mutasi rak reguler, Lokator Scrap, Reject & Allowance' },
    { group: 'INVENTORI & AUDIT', id: 'stok', label: 'Stok Real-Time', icon: 'layers', sub: 'Eksplorasi stok per 6 atribut pemisah + Cetak Barcode Lot' },
    { group: 'INVENTORI & AUDIT', id: 'sto', label: 'Stock Opname (STO)', icon: 'fact_check', sub: 'Hitung fisik stok & persetujuan penyesuaian Manager/Owner', badgeKey: 'pendingSto' },
    { group: 'INVENTORI & AUDIT', id: 'reports', label: 'Pusat Laporan (Doc Engine)', icon: 'description', sub: 'Cetak PDF resmi ber-QR HMAC & Ekspor Excel/CSV' },
    { group: 'MASTER & SISTEM', id: 'master', label: 'Master Data', icon: 'database', sub: 'Kelola Lokator, Supplier, PO Internal, Material & 11 Line Produksi' },
    { group: 'MASTER & SISTEM', id: 'import', label: 'Import & Migrasi Data', icon: 'upload_file', sub: 'Import Saldo Awal lokator eksisting (Excel/CSV) & Migrasi Database' },
    { group: 'MASTER & SISTEM', id: 'owner', label: 'User & Keamanan', icon: 'admin_panel_settings', sub: 'Manajemen Akun, Audit Log & Script Properties (Khusus Owner)', roles: ['Owner'] }
  ];

  const state = {
    user: null,
    settings: {},
    dashboard: null,
    masters: { lokator: [], supplier: [], po: [], material: [], produksi: [] },
    stok: [],
    packinglist: { headers: [], details: [] },
    transaksi: { masuk: [], keluar: [], retur: [], mutasi: [] },
    sto: { headers: [], details: [] },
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

  function applyBootData(d) {
    if (!d) return;
    if (d.user) state.user = d.user;
    if (d.settings) state.settings = d.settings;
    if (d.dashboard) state.dashboard = d.dashboard;
    if (d.masters) state.masters = d.masters;
    if (d.stok) state.stok = d.stok;
    if (d.packinglist) state.packinglist = d.packinglist;
    if (d.transaksi) state.transaksi = d.transaksi;
    if (d.sto) state.sto = d.sto;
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
    document.getElementById('demoTopBadge').classList.toggle('hidden', !global.WMSApi.isDemoMode());

    const badges = {
      pendingPl: (state.packinglist.headers || []).filter(function (h) { return h.Status_Bongkar !== 'Selesai'; }).length,
      pendingSto: (state.sto.headers || []).filter(function (h) { return h.Status_Approval === 'Menunggu Approval'; }).length
    };

    const menus = getVisibleMenus();
    const groups = ['OPERASIONAL', 'INVENTORI & AUDIT', 'MASTER & SISTEM'];
    document.getElementById('sidebarNav').innerHTML = groups.map(function (g) {
      const items = menus.filter(function (m) { return m.group === g; });
      if (!items.length) return '';
      return `
        <div>
          <div class="px-3 mb-1.5 text-[10px] font-bold tracking-widest text-slate-500">${g}</div>
          <ul class="space-y-1">
            ${items.map(function (m) {
              const act = state.currentRoute === m.id;
              const bVal = m.badgeKey ? badges[m.badgeKey] : 0;
              return `
                <li>
                  <button onclick="WMSApp.go('${m.id}')" class="w-full flex items-center justify-between px-3 py-2.5 rounded-lg font-semibold transition-all ${act ? 'bg-secondary-container/20 border-l-4 border-secondary-container text-white' : 'text-slate-300 hover:bg-inverse-surface hover:text-white'}">
                    <span class="flex items-center gap-2.5 truncate">
                      <span class="material-symbols-outlined text-[19px] ${act ? 'text-secondary-container' : ''}">${m.icon}</span>
                      <span class="truncate">${m.label}</span>
                    </span>
                    ${bVal > 0 ? `<span class="px-1.5 py-0.5 rounded-full text-[10px] font-mono-data font-bold bg-secondary-container text-white">${bVal}</span>` : ''}
                  </button>
                </li>`;
            }).join('')}
          </ul>
        </div>`;
    }).join('');

    // Sinkronisasi Mobile Bottom Nav Active State
    document.querySelectorAll('.mnav-btn').forEach(function (btn) {
      const act = btn.getAttribute('data-mnav') === state.currentRoute;
      btn.classList.toggle('text-secondary-container', act);
      btn.classList.toggle('text-on-primary-container', !act);
    });

    // Mobile Drawer Grid
    document.getElementById('mobileDrawerGrid').innerHTML = menus.map(function (m) {
      return `
        <button onclick="WMSApp.toggleMobileDrawer(false);WMSApp.go('${m.id}')" class="p-3 rounded-xl border border-border-table bg-slate-50 active:bg-orange-50 flex flex-col items-center text-center gap-1.5">
          <span class="material-symbols-outlined text-[22px] text-primary-container">${m.icon}</span>
          <span class="text-[11px] font-bold text-on-surface leading-tight">${m.label}</span>
        </button>`;
    }).join('');
  }

  function go(route, params) {
    if (state.currentRoute === 'scan' && route !== 'scan' && global.WMSScanner) {
      global.WMSScanner.stopCamera();
    }
    state.currentRoute = route;
    const meta = MENU_CONFIG.find(function (m) { return m.id === route; }) || MENU_CONFIG[0];
    document.getElementById('pageTitle').textContent = meta.label;
    document.getElementById('pageSubtitle').textContent = meta.sub;
    renderChrome();

    // Render 0ms langsung dari state memori!
    if (route === 'dashboard') global.WMSViewsOps.renderDashboard();
    else if (route === 'scan') global.WMSScanner.render(params && params.mode);
    else if (route === 'packinglist') global.WMSViewsOps.renderPackinglist();
    else if (route === 'outbound') global.WMSViewsOps.renderOutbound();
    else if (route === 'retur') global.WMSViewsOps.renderRetur();
    else if (route === 'mutasi') global.WMSViewsOps.renderMutasi();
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
        // Perbarui tampilan aktif saat ini tanpa berkedip
        if (state.currentRoute === 'dashboard') global.WMSViewsOps.renderDashboard();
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

  function quickDemoLogin(roleUser) {
    document.getElementById('loginUsername').value = roleUser;
    document.getElementById('loginPassword').value = 'demo1234';
    document.getElementById('loginForm').dispatchEvent(new Event('submit'));
  }

  async function logout() {
    try { await global.WMSApi.call('auth.logout', {}, { silentAuth: true }); } catch (e) {}
    global.WMSApi.setToken('');
    global.WMSApi.clearCachedBoot();
    toggleMobileDrawer(false);
    showLogin();
    toast('Anda telah keluar dari sistem.', 'info');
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

    if (global.WMSApi.getToken()) {
      enterApp();
    } else {
      showLogin();
    }
  });

  global.WMSApp = {
    state: state,
    go: go,
    openReport: openReport,
    refreshData: refreshData,
    logout: logout,
    quickDemoLogin: quickDemoLogin,
    onSessionExpired: onSessionExpired,
    openModal: openModal,
    closeModal: closeModal,
    toggleMobileDrawer: toggleMobileDrawer,
    toast: toast
  };
})(window);
