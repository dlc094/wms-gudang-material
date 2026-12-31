/**
 * ============================================================================
 * I18N.JS — Modul Multi-Bahasa 0ms (Bahasa Indonesia / English / 中文 Mandarin)
 * ============================================================================
 */
(function (global) {
  'use strict';

  const LS_LANG = 'wms_lang_v1';

  const DICT = {
    id: {
      // Grup & Menu Navigasi
      grp_ops: 'OPERASIONAL',
      grp_inv: 'INVENTORI & AUDIT',
      grp_sys: 'MASTER & SISTEM',
      nav_dashboard: 'Dashboard',
      sub_dashboard: 'Ringkasan stok real-time, tren masuk-keluar & 11 unit produksi',
      nav_scan: 'Scan Barcode / QR',
      sub_scan: 'Cek stok instan via kamera HP atau USB/Bluetooth Barcode Scanner',
      nav_packinglist: 'Packinglist & Masuk',
      sub_packinglist: 'Input Packinglist Lokal/Import + Harga & Validasi Bongkar Lokator',
      nav_outbound: 'Barang Keluar',
      sub_outbound: 'Pengeluaran material ke 11 unit produksi + Peminta & Penyiap',
      nav_retur: 'Retur Produksi',
      sub_retur: 'Pencatatan pengembalian material dari produksi ke gudang',
      nav_mutasi: 'Pindah Lokator / Rijek',
      sub_mutasi: 'Mutasi rak reguler, Lokator Scrap, Reject & Allowance',
      nav_wip_sewing: 'WIP Sewing',
      sub_wip_sewing: 'Gudang WIP Sewing: Packinglist Solo, Tanda Terima Line 1/2, Keluar Perakitan & Retur',
      nav_stok: 'Stok Real-Time',
      sub_stok: 'Eksplorasi stok per 6 atribut pemisah + Cetak Barcode Lot',
      nav_sto: 'Stock Opname (STO)',
      sub_sto: 'Hitung fisik stok & persetujuan penyesuaian Manager/Owner',
      nav_reports: 'Pusat Laporan (Doc Engine)',
      sub_reports: 'Cetak PDF resmi ber-QR HMAC & Ekspor Excel/CSV',
      nav_master: 'Master Data',
      sub_master: 'Kelola Lokator, Supplier, PO Internal, Material & 11 Line Produksi',
      nav_import: 'Import & Migrasi Data',
      sub_import: 'Import Saldo Awal lokator eksisting (Excel/CSV) & Migrasi Database',
      nav_owner: 'User & Keamanan',
      sub_owner: 'Manajemen Akun, Audit Log & Script Properties (Khusus Owner)',

      // Mobile Bottom Nav & Header
      mnav_home: 'Home',
      mnav_in: 'Masuk',
      mnav_scan: 'SCAN',
      mnav_out: 'Keluar',
      mnav_more: 'Lainnya',
      btn_refresh: 'Refresh',
      btn_quick_scan: 'Scan Cepat',
      btn_logout: 'Keluar Akun',
      lang_label: 'Bahasa',

      // Dashboard KPI & Grafik
      kpi_total_stok: 'Total Stok Aktif',
      kpi_lot_aktif: 'Lot Aktif',
      kpi_pending_pl: 'Menunggu Bongkar',
      kpi_out_month: 'Keluar Bulan Ini',
      kpi_11_lines: 'Ke 11 Unit Produksi',
      kpi_non_reg: 'Stok Non-Reguler',
      kpi_valuation: 'Nilai Persediaan',
      kpi_val_locked: 'Terkunci (Mgr/Own)',
      kpi_val_sub: 'Valuasi Harga Packinglist',
      chart_trend: 'Tren Barang Masuk vs Keluar (14 Hari)',
      chart_locator: 'Komposisi Stok per Tipe Lokator',
      chart_lines: 'Pengeluaran Material per 11 Unit Produksi',
      tbl_pending_pl: 'Packinglist Menunggu Validasi Bongkar',
      btn_view_all: 'Lihat Semua →',
      btn_validate_unload: 'Validasi Bongkar',

      // Common Actions & Packinglist New Fields
      btn_edit: 'Edit',
      btn_save: 'Simpan',
      btn_cancel: 'Batal',
      btn_add_pl: 'Input Packinglist Baru',
      pl_sec_pending: 'Antrean Menunggu Bongkar',
      pl_sec_pending_sub: 'Packinglist yang belum selesai dibongkar & butuh validasi masuk lokator',
      pl_sec_done: 'Sudah Selesai Dibongkar',
      pl_sec_done_sub: 'Riwayat pemasukan barang yang seluruh itemnya sudah masuk lokator',
      pl_empty_pending: 'Semua Packinglist sudah selesai dibongkar.',
      pl_empty_done: 'Belum ada Packinglist yang selesai dibongkar.',
      btn_view_detail: 'Cek Detail',
      btn_hide_section: 'Sembunyikan',
      btn_show_section: 'Tampilkan',
      btn_dl_tpl_xlsx: 'Unduh Template (.xlsx)',
      btn_dl_tpl_csv: 'Unduh Template (.csv)',
      btn_upload_items: 'Upload Excel/CSV Item',
      lbl_container: 'No. Kontainer',
      lbl_mandarin: 'Nama Mandarin',
      lbl_packaging: 'Jumlah Kemasan',
      lbl_remark: 'Remark',
      login_title: 'Autentikasi Operator',
      login_sub: 'Masuk sesuai peran Anda (Admin / Manager / Owner).',
      login_btn: 'MASUK KE SISTEM'
    },

    en: {
      grp_ops: 'OPERATIONS',
      grp_inv: 'INVENTORY & AUDIT',
      grp_sys: 'MASTER & SYSTEM',
      nav_dashboard: 'Dashboard',
      sub_dashboard: 'Real-time stock summary, inbound/outbound trends & 11 production lines',
      nav_scan: 'Barcode / QR Scan',
      sub_scan: 'Instant stock lookup via phone camera or USB/Bluetooth scanner',
      nav_packinglist: 'Packinglist & Inbound',
      sub_packinglist: 'Local/Import Packinglist entry with unit price & unloading put-away',
      nav_outbound: 'Material Outbound',
      sub_outbound: 'Issue material to 11 production lines with Requester & Picker',
      nav_retur: 'Production Return',
      sub_retur: 'Record material returns from production back to warehouse',
      nav_mutasi: 'Locator Transfer / Reject',
      sub_mutasi: 'Regular rack move, Scrap, Reject & Allowance locator transfers',
      nav_wip_sewing: 'WIP Sewing',
      sub_wip_sewing: 'WIP Sewing Warehouse: Solo Packinglist, Line 1/2 Receipt, Assembly Outbound & Returns',
      nav_stok: 'Real-Time Stock',
      sub_stok: 'Explore stock by 6 attributes + Print Lot Barcode Labels',
      nav_sto: 'Stock Opname (STO)',
      sub_sto: 'Physical count verification & Manager/Owner adjustment approval',
      nav_reports: 'Reports Center (Doc Engine)',
      sub_reports: 'Official HMAC-QR PDF reports & Excel/CSV exports',
      nav_master: 'Master Data',
      sub_master: 'Manage Locators, Suppliers, Internal PO, Materials & 11 Production Lines',
      nav_import: 'Data Import & Migration',
      sub_import: 'Initial locator stock import (Excel/CSV) & Database Migration',
      nav_owner: 'Users & Security',
      sub_owner: 'Account Management, Audit Log & Script Properties (Owner Only)',

      mnav_home: 'Home',
      mnav_in: 'Inbound',
      mnav_scan: 'SCAN',
      mnav_out: 'Outbound',
      mnav_more: 'More',
      btn_refresh: 'Refresh',
      btn_quick_scan: 'Quick Scan',
      btn_logout: 'Sign Out',
      lang_label: 'Language',

      kpi_total_stok: 'Total Active Stock',
      kpi_lot_aktif: 'Active Lots',
      kpi_pending_pl: 'Pending Unloading',
      kpi_out_month: 'Issued This Month',
      kpi_11_lines: 'To 11 Production Lines',
      kpi_non_reg: 'Non-Regular Stock',
      kpi_valuation: 'Inventory Value',
      kpi_val_locked: 'Locked (Mgr/Own)',
      kpi_val_sub: 'Based on Packinglist Price',
      chart_trend: 'Inbound vs Outbound Trend (14 Days)',
      chart_locator: 'Stock Composition by Locator Type',
      chart_lines: 'Material Issuance Across 11 Production Lines',
      tbl_pending_pl: 'Packinglists Pending Unloading Validation',
      btn_view_all: 'View All →',
      btn_validate_unload: 'Validate Unload',

      btn_edit: 'Edit',
      btn_save: 'Save',
      btn_cancel: 'Cancel',
      btn_add_pl: 'New Packinglist',
      pl_sec_pending: 'Pending Unloading Queue',
      pl_sec_pending_sub: 'Packinglists awaiting unloading & locator put-away validation',
      pl_sec_done: 'Completed Unloading',
      pl_sec_done_sub: 'Inbound history with all items already put away into locators',
      pl_empty_pending: 'All packinglists have finished unloading.',
      pl_empty_done: 'No completed packinglists yet.',
      btn_view_detail: 'View Detail',
      btn_hide_section: 'Hide',
      btn_show_section: 'Show',
      btn_dl_tpl_xlsx: 'Download Template (.xlsx)',
      btn_dl_tpl_csv: 'Download Template (.csv)',
      btn_upload_items: 'Upload Excel/CSV Items',
      lbl_container: 'Container No.',
      lbl_mandarin: 'Mandarin Name',
      lbl_packaging: 'Package Count',
      lbl_remark: 'Remark',
      login_title: 'Operator Authentication',
      login_sub: 'Sign in with your assigned role (Admin / Manager / Owner).',
      login_btn: 'SIGN IN'
    },

    zh: {
      grp_ops: '仓库作业',
      grp_inv: '库存与盘点',
      grp_sys: '基础资料与系统',
      nav_dashboard: '运营仪表盘',
      sub_dashboard: '实时库存汇总、出入库趋势及11条生产线领料统计',
      nav_scan: '条码 / 二维码扫描',
      sub_scan: '手机摄像头或USB/蓝牙扫码枪即时查库存',
      nav_packinglist: '装箱单与入库',
      sub_packinglist: '本地/进口装箱单录入（含单价）与卸货上架验收',
      nav_outbound: '生产领料出库',
      sub_outbound: '发料至11条生产线（记录领料人与备料人）',
      nav_retur: '生产退料',
      sub_retur: '记录生产线退回仓库的物料与库位',
      nav_mutasi: '移库 / 不良品处理',
      sub_mutasi: '常规移库、报废(Scrap)、不良品(Reject)及备品(Allowance)',
      nav_wip_sewing: 'WIP 车缝半成品仓',
      sub_wip_sewing: 'WIP车缝仓：梭罗装箱单、车缝1/2线入库签收、发往成型装配及双向退料',
      nav_stok: '实时库存查询',
      sub_stok: '按6大属性分类查库存 + 打印批次条码标签',
      nav_sto: '库存盘点 (STO)',
      sub_sto: '实盘录入与经理/老板差异审批',
      nav_reports: '报表中心 (Doc Engine)',
      sub_reports: '官方防伪二维码PDF单据与Excel/CSV导出',
      nav_master: '基础资料管理',
      sub_master: '管理库位、供应商、内部PO、物料编码及11条产线',
      nav_import: '数据导入与迁移',
      sub_import: '期初库位库存Excel/CSV导入及数据库迁移',
      nav_owner: '用户与安全设置',
      sub_owner: '账号权限、操作审计日志及脚本属性（仅老板）',

      mnav_home: '首页',
      mnav_in: '入库',
      mnav_scan: '扫码',
      mnav_out: '出库',
      mnav_more: '更多',
      btn_refresh: '刷新',
      btn_quick_scan: '快速扫码',
      btn_logout: '退出登录',
      lang_label: '语言',

      kpi_total_stok: '当前有效总库存',
      kpi_lot_aktif: '有效批次',
      kpi_pending_pl: '待卸货验收',
      kpi_out_month: '本月出库总量',
      kpi_11_lines: '发往11条生产线',
      kpi_non_reg: '非标准区库存',
      kpi_valuation: '库存总金额',
      kpi_val_locked: '仅限经理/老板',
      kpi_val_sub: '按装箱单单价核算',
      chart_trend: '近14天入库与出库趋势',
      chart_locator: '各类型库位库存占比',
      chart_lines: '11条生产线领料分布',
      tbl_pending_pl: '待卸货验收装箱单',
      btn_view_all: '查看全部 →',
      btn_validate_unload: '卸货验收',

      btn_edit: '编辑',
      btn_save: '保存',
      btn_cancel: '取消',
      btn_add_pl: '新建装箱单',
      pl_sec_pending: '待卸货验收队列',
      pl_sec_pending_sub: '尚未完成卸货及上架验收的装箱单',
      pl_sec_done: '已完成卸货入库',
      pl_sec_done_sub: '全部物料已入库上架的历史装箱单',
      pl_empty_pending: '所有装箱单均已完成卸货。',
      pl_empty_done: '暂无已完成入库的装箱单。',
      btn_view_detail: '查看详情',
      btn_hide_section: '收起',
      btn_show_section: '展开',
      btn_dl_tpl_xlsx: '下载模板 (.xlsx)',
      btn_dl_tpl_csv: '下载模板 (.csv)',
      btn_upload_items: '上传 Excel/CSV 明细',
      lbl_container: '集装箱号 / 柜号',
      lbl_mandarin: '中文名称',
      lbl_packaging: '包装件数',
      lbl_remark: '备注 (Bulk/Allowance)',
      login_title: '操作员登录认证',
      login_sub: '请使用您的账号角色登录（Admin / Manager / Owner）。',
      login_btn: '登录系统'
    }
  };

  let _lang = localStorage.getItem(LS_LANG) || 'id';
  if (!DICT[_lang]) _lang = 'id';

  function getLang() { return _lang; }

  function setLang(lang) {
    if (!DICT[lang]) return;
    _lang = lang;
    try { localStorage.setItem(LS_LANG, lang); } catch (e) {}
    document.documentElement.lang = lang;
    if (global.WMSApp && global.WMSApp.onLanguageChanged) {
      global.WMSApp.onLanguageChanged(lang);
    }
  }

  function t(key, fallback) {
    return (DICT[_lang] && DICT[_lang][key]) || (DICT.id && DICT.id[key]) || fallback || key;
  }

  global.WMSI18n = {
    getLang: getLang,
    setLang: setLang,
    t: t
  };
})(window);
