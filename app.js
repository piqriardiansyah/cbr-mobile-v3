/* ============================================================
 * CBR-Mobile · PT Putra Perkasa Abadi · Geoteknik
 * Aplikasi perhitungan California Bearing Ratio dari Uji DCP
 * ============================================================ */

(function() {
  'use strict';

  /* ================== CONSTANTS ================== */
  const APP_VERSION = 'v1.6.0';
  const STORAGE_KEYS = {
    HISTORY: 'cbr_mobile_history_v1',
    SETTINGS: 'cbr_mobile_settings_v1',
    DRAFT: 'cbr_mobile_draft_v1',
    THEME: 'cbr_mobile_theme_v1',
    FILTER: 'cbr_mobile_filter_v1'
  };

  // v1.5: Metode uji — 'sepu' (SE Menteri PU, default) atau 'astm' (ASTM D6951 Road)
  const METODE_SEPU = 'sepu';
  const METODE_ASTM = 'astm';
  const METODE_LABELS = {
    sepu: 'SE Menteri PU 04/SE/M/2010',
    astm: 'ASTM D6951 (Road/Shallow Pavement)'
  };

  const DEFAULT_SETTINGS = {
    acuanAvg: 21.60,
    acuanMin: 16.40,
    qFactor: 6.9,
    projName: 'EVALUASI DAYA DUKUNG TANAH',
    projLoc: 'TIMBUNAN BANKO BARAT PIT 1',
    docCode: 'PPA-BA-F-ENG-40B'
  };

  // UTM Zone 48S (Tanjung Enim, Banko Barat): central meridian 105°E, southern hemisphere
  const UTM_ZONE = 48;
  const UTM_HEMISPHERE = 'S';

  /* ================== STATE ================== */
  let state = {
    page: 'new',
    settings: loadSettings(),
    rows: [], // [{ tumbukan, penetrasi, isInitial }] - penetrasi adalah incremental
    header: defaultHeader(),
    lastResult: null,
    lastChart: null,
    logos: { ba: null, ppa: null }, // base64 cache for PDF
    theme: loadTheme(),             // v1.4: 'dark' | 'light'
    gpsBusy: false,                 // v1.4: GPS capture lock
    filter: loadFilter()            // v1.4: compliance filter { start, end }
  };

  /* ================== LOGO LOADER ================== */
  function loadLogoAsBase64(url) {
    return new Promise((resolve) => {
      fetch(url)
        .then(r => r.blob())
        .then(blob => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result);
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        })
        .catch(() => resolve(null));
    });
  }

  async function preloadLogos() {
    const [ba, ppa] = await Promise.all([
      loadLogoAsBase64('logo-bukit-asam.png'),
      loadLogoAsBase64('logo-ppa.png')
    ]);
    state.logos.ba = ba;
    state.logos.ppa = ppa;
  }

  function defaultHeader() {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    return {
      lokasi: '',
      easting: '',
      northing: '',
      tanggal: `${yyyy}-${mm}-${dd}`,
      konus: '60',
      metode: METODE_SEPU,  // v1.5: 'sepu' | 'astm'
      hammer: '8',          // v1.5: '8' | '4.6' kg (hanya relevan untuk ASTM)
      dikerjakan: 'Geoteknik PPA',
      dihitung: 'Geoteknik PPA',
      keterangan: ''
    };
  }

  // v1.5: Get hammer factor (HF): 8kg → 1, 4.6kg → 2
  function getHammerFactor(hammer) {
    return (hammer === '4.6') ? 2 : 1;
  }

  function defaultRows(metode) {
    const defaultBlows = (metode === METODE_ASTM) ? 5 : 10;
    return [
      { tumbukan: 0, penetrasi: 0, isInitial: true, __v: 2 },
      { tumbukan: defaultBlows, penetrasi: 0, isInitial: false, __v: 2 }
    ];
  }

  /* ================== STORAGE ================== */
  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
      if (!raw) return { ...DEFAULT_SETTINGS };
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch (e) { return { ...DEFAULT_SETTINGS }; }
  }
  function saveSettings(s) {
    state.settings = s;
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(s));
  }
  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.HISTORY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) { return []; }
  }
  function saveHistory(arr) {
    localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(arr));
  }
  function saveDraft() {
    try {
      localStorage.setItem(STORAGE_KEYS.DRAFT, JSON.stringify({
        header: state.header,
        rows: state.rows
      }));
    } catch (e) {}
  }
  function loadDraft() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.DRAFT);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) { return null; }
  }

  // v1.4: theme persistence
  function loadTheme() {
    try {
      const t = localStorage.getItem(STORAGE_KEYS.THEME);
      return (t === 'light') ? 'light' : 'dark';
    } catch (e) { return 'dark'; }
  }
  function saveTheme(t) {
    try { localStorage.setItem(STORAGE_KEYS.THEME, t); } catch (e) {}
  }

  // v1.4: filter persistence
  function loadFilter() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.FILTER);
      if (!raw) return { start: '', end: '' };
      return { start: '', end: '', ...JSON.parse(raw) };
    } catch (e) { return { start: '', end: '' }; }
  }
  function saveFilter(f) {
    try { localStorage.setItem(STORAGE_KEYS.FILTER, JSON.stringify(f)); } catch (e) {}
  }

  /* ================== CALCULATIONS ================== */
  function calcDCP(kumPenetrasi, kumTumbukan) {
    if (!kumTumbukan || kumTumbukan <= 0) return null;
    if (kumPenetrasi == null) return null;
    return kumPenetrasi / kumTumbukan;
  }

  // Konus 60° (default): log CBR = 2.8135 - 1.313 * log DCP
  // Konus 30°: log CBR = 1.352 - 1.125 * log(DCP/10) [DCP dalam cm/tumbukan]
  function calcCBR(dcp, konus) {
    if (!dcp || dcp <= 0) return null;
    if (konus === '30' || konus === 30) {
      const dcpCm = dcp / 10;
      const logCBR = 1.352 - 1.125 * Math.log10(dcpCm);
      return Math.pow(10, logCBR);
    }
    // Default 60°
    const logCBR = 2.8135 - 1.313 * Math.log10(dcp);
    return Math.pow(10, logCBR);
  }

  // v1.5: ASTM D6951 formula (US Army Corps of Engineers)
  // CBR = 292 / DCP^1.12, capped at max 100%
  function calcCBR_ASTM(dcpIndex) {
    if (!dcpIndex || dcpIndex <= 0) return null;
    const raw = 292 / Math.pow(dcpIndex, 1.12);
    return Math.min(100, raw);
  }

  function computeAll(rows, headerOrKonus) {
    // v1.5: Support both old (konus string) and new (header object) signatures
    // Old call: computeAll(rows, '60') → treat as SE PU metode
    // New call: computeAll(rows, headerObject)
    let header;
    if (typeof headerOrKonus === 'object' && headerOrKonus !== null) {
      header = headerOrKonus;
    } else {
      header = { konus: headerOrKonus, metode: METODE_SEPU, hammer: '8' };
    }
    const metode = header.metode || METODE_SEPU;
    const konus = header.konus || '60';

    // Branch calculation by metode
    if (metode === METODE_ASTM) {
      return computeAll_ASTM(rows, header);
    }
    return computeAll_SEPU(rows, konus);
  }

  // v1.5: Original SE PU calculation (renamed from computeAll)
  function computeAll_SEPU(rows, konus) {
    let kumTumb = 0;
    // Initial reading dari row 0 (E13 = D13). Semua KumPen[i>0] = E13 + D[i]
    const initialPen = rows.length > 0 ? (Number(rows[0].penetrasi) || 0) : 0;

    const computed = rows.map((r, i) => {
      const tumbukan = Number(r.tumbukan) || 0;
      const penetrasi = Number(r.penetrasi) || 0;
      const out = {
        idx: i,
        tumbukan: tumbukan,
        penetrasi: penetrasi,
        isInitial: !!r.isInitial || i === 0,
        kumTumbukan: 0,
        kumPenetrasi: 0,
        dcp: null,
        logDCP: null,
        cbr: null
      };
      if (i === 0) {
        // Row 0 (initial reading): E13 = D13
        out.kumTumbukan = 0;
        out.kumPenetrasi = penetrasi;
        kumTumb = 0;
      } else {
        // Sesuai formula Excel: C[i] = B[i] + C[i-1], E[i] = $E$13 + D[i]
        kumTumb += tumbukan;
        out.kumTumbukan = kumTumb;
        out.kumPenetrasi = initialPen + penetrasi;
        out.dcp = calcDCP(out.kumPenetrasi, out.kumTumbukan);
        if (out.dcp != null && out.dcp > 0) {
          out.logDCP = Math.log10(out.dcp);
          out.cbr = calcCBR(out.dcp, konus);
        }
      }
      return out;
    });

    // Calculate avg CBR (excluding row 0)
    const validCBRs = computed.slice(1).filter(c => c.cbr != null && !isNaN(c.cbr));
    const validDCPs = computed.slice(1).filter(c => c.dcp != null && !isNaN(c.dcp));
    const avgCBR = validCBRs.length > 0 ? validCBRs.reduce((s, c) => s + c.cbr, 0) / validCBRs.length : null;
    const avgDCP = validDCPs.length > 0 ? validDCPs.reduce((s, c) => s + c.dcp, 0) / validDCPs.length : null;
    const minCBR = validCBRs.length > 0 ? Math.min(...validCBRs.map(c => c.cbr)) : null;
    const maxCBR = validCBRs.length > 0 ? Math.max(...validCBRs.map(c => c.cbr)) : null;

    return {
      computed,
      avgCBR,
      avgDCP,
      minCBR,
      maxCBR,
      validCount: validCBRs.length,
      metode: METODE_SEPU
    };
  }

  // v1.5: ASTM D6951 calculation — per-interval DCP Index
  // Input semantics identik dengan SE PU:
  //   - row 0 `penetrasi` = initial reading mistar (pembacaan awal sebelum tumbukan)
  //   - row i≥1 `penetrasi` = pembacaan mistar TOTAL dari start tumbukan (sama seperti SE PU)
  //   - row i≥1 `tumbukan` = jumlah blow di interval ini (bisa variable: 1, 5, 10, dst)
  // Formula (per interval):
  //   penBetween[i] = kumPenetrasi[i] - kumPenetrasi[i-1]
  //   penPerBlow[i] = penBetween[i] / tumbukan[i]
  //   dcpIndex[i]   = penPerBlow[i] × HammerFactor
  //   CBR[i]        = min(100, 292 / dcpIndex[i]^1.12)
  function computeAll_ASTM(rows, header) {
    const hammer = header.hammer || '8';
    const hammerFactor = getHammerFactor(hammer);
    let kumTumb = 0;
    const initialPen = rows.length > 0 ? (Number(rows[0].penetrasi) || 0) : 0;

    // Precompute kumPenetrasi untuk tiap row (sama logic dengan SE PU)
    const kumPenArr = rows.map((r, i) => {
      if (i === 0) return initialPen;
      return initialPen + (Number(r.penetrasi) || 0);
    });

    const computed = rows.map((r, i) => {
      const tumbukan = Number(r.tumbukan) || 0;
      const penetrasi = Number(r.penetrasi) || 0;
      const out = {
        idx: i,
        tumbukan: tumbukan,
        penetrasi: penetrasi,
        isInitial: !!r.isInitial || i === 0,
        kumTumbukan: 0,
        kumPenetrasi: 0,
        penBetween: null,  // ASTM: selisih penetrasi per interval
        penPerBlow: null,  // ASTM: penetrasi per 1 blow
        dcpIndex: null,    // ASTM: Pen/Blow × HF
        dcp: null,         // Alias dcpIndex untuk konsistensi dengan SE PU
        logDCP: null,
        cbr: null,
        hammerFactor: hammerFactor
      };
      if (i === 0) {
        out.kumTumbukan = 0;
        out.kumPenetrasi = initialPen;
        kumTumb = 0;
      } else {
        kumTumb += tumbukan;
        out.kumTumbukan = kumTumb;
        out.kumPenetrasi = kumPenArr[i];
        out.penBetween = kumPenArr[i] - kumPenArr[i - 1];
        if (tumbukan > 0 && out.penBetween >= 0) {
          out.penPerBlow = out.penBetween / tumbukan;
          out.dcpIndex = out.penPerBlow * hammerFactor;
          out.dcp = out.dcpIndex;
          if (out.dcpIndex > 0) {
            out.logDCP = Math.log10(out.dcpIndex);
            out.cbr = calcCBR_ASTM(out.dcpIndex);
          }
        }
      }
      return out;
    });

    const validCBRs = computed.slice(1).filter(c => c.cbr != null && !isNaN(c.cbr));
    const validDCPs = computed.slice(1).filter(c => c.dcp != null && !isNaN(c.dcp));
    const avgCBR = validCBRs.length > 0 ? validCBRs.reduce((s, c) => s + c.cbr, 0) / validCBRs.length : null;
    const avgDCP = validDCPs.length > 0 ? validDCPs.reduce((s, c) => s + c.dcp, 0) / validDCPs.length : null;
    const minCBR = validCBRs.length > 0 ? Math.min(...validCBRs.map(c => c.cbr)) : null;
    const maxCBR = validCBRs.length > 0 ? Math.max(...validCBRs.map(c => c.cbr)) : null;

    return {
      computed,
      avgCBR,
      avgDCP,
      minCBR,
      maxCBR,
      validCount: validCBRs.length,
      metode: METODE_ASTM,
      hammer: hammer,
      hammerFactor: hammerFactor
    };
  }

  // Migrate old row format (penetrasi incremental) ke format baru (penetrasi total)
  function migrateRows(rows) {
    if (!rows || !rows.length) return rows;
    // Detect old incremental format vs new total format using version marker
    if (rows[0] && rows[0].__v === 2) {
      // Already new format (v2)
      return rows.map(r => ({
        tumbukan: Number(r.tumbukan) || 0,
        penetrasi: Number(r.penetrasi) || 0,
        isInitial: !!r.isInitial,
        __v: 2
      }));
    }
    // Old format detected: penetrasi was incremental per interval. Convert to total.
    let cumulativePen = 0;
    const initial = Number(rows[0]?.penetrasi) || 0;
    return rows.map((r, i) => {
      if (i === 0) {
        return { tumbukan: 0, penetrasi: initial, isInitial: true, __v: 2 };
      }
      // In old format, sum the incrementals (excluding initial) to get total
      cumulativePen += Number(r.penetrasi) || 0;
      return {
        tumbukan: Number(r.tumbukan) || 0,
        penetrasi: cumulativePen, // TOTAL penetrasi sejak start, sesuai formula Excel
        isInitial: false,
        __v: 2
      };
    });
  }

  /* ================== v1.4: THEME TOGGLE ================== */
  function applyTheme(theme) {
    const t = (theme === 'light') ? 'light' : 'dark';
    state.theme = t;
    document.documentElement.setAttribute('data-theme', t);
    // Update meta theme-color for mobile status bar
    const meta = document.getElementById('meta-theme-color');
    if (meta) meta.setAttribute('content', t === 'light' ? '#ffffff' : '#0f1419');
    // Reflect in theme toggle UI
    document.querySelectorAll('.theme-opt').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.theme === t);
    });
    saveTheme(t);
    // Re-render UI chart if currently on result page (so chart grid colors update)
    if (state.page === 'result' && state.lastResult) {
      setTimeout(() => renderResultChart(state.lastResult.result.computed), 50);
    }
  }

  function toggleTheme() {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
  }

  /* ================== v1.4: GPS AUTO-CAPTURE ================== */
  // Convert WGS84 (lat, lng) to UTM Zone 48 Southern Hemisphere (Sumatera Selatan)
  // Reference: standard UTM transformation, WGS84 ellipsoid (a=6378137, f=1/298.257223563)
  function wgs84ToUTM(latDeg, lngDeg, zone) {
    const a = 6378137.0;
    const f = 1 / 298.257223563;
    const k0 = 0.9996;
    const e2 = f * (2 - f);
    const ePrime2 = e2 / (1 - e2);
    const lat = latDeg * Math.PI / 180;
    const lng = lngDeg * Math.PI / 180;
    const lng0 = ((zone - 1) * 6 - 180 + 3) * Math.PI / 180; // central meridian
    const N = a / Math.sqrt(1 - e2 * Math.sin(lat) * Math.sin(lat));
    const T = Math.tan(lat) * Math.tan(lat);
    const C = ePrime2 * Math.cos(lat) * Math.cos(lat);
    const A = Math.cos(lat) * (lng - lng0);
    const M = a * (
      (1 - e2/4 - 3*e2*e2/64 - 5*e2*e2*e2/256) * lat
      - (3*e2/8 + 3*e2*e2/32 + 45*e2*e2*e2/1024) * Math.sin(2*lat)
      + (15*e2*e2/256 + 45*e2*e2*e2/1024) * Math.sin(4*lat)
      - (35*e2*e2*e2/3072) * Math.sin(6*lat)
    );
    let easting = k0 * N * (A + (1 - T + C) * Math.pow(A,3)/6
      + (5 - 18*T + T*T + 72*C - 58*ePrime2) * Math.pow(A,5)/120) + 500000.0;
    let northing = k0 * (M + N * Math.tan(lat) * (A*A/2
      + (5 - T + 9*C + 4*C*C) * Math.pow(A,4)/24
      + (61 - 58*T + T*T + 600*C - 330*ePrime2) * Math.pow(A,6)/720));
    if (latDeg < 0) northing += 10000000.0; // Southern hemisphere offset
    return { easting, northing };
  }

  function captureGPS() {
    if (state.gpsBusy) return;
    if (!('geolocation' in navigator)) {
      toast('GPS tidak tersedia di perangkat ini', 'danger');
      return;
    }
    const btn = document.getElementById('btn-gps-capture');
    const label = document.getElementById('gps-btn-label');
    const accEl = document.getElementById('gps-accuracy');
    const accText = document.getElementById('gps-accuracy-text');
    state.gpsBusy = true;
    btn.classList.add('loading');
    btn.disabled = true;
    if (label) label.textContent = 'Mencari…';
    toast('Mengambil koordinat GPS…', 'info', 2000);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        try {
          const { latitude, longitude, accuracy } = pos.coords;
          const utm = wgs84ToUTM(latitude, longitude, UTM_ZONE);
          const eStr = utm.easting.toFixed(3);
          const nStr = utm.northing.toFixed(3);

          // Fill fields
          const fE = document.getElementById('f-easting');
          const fN = document.getElementById('f-northing');
          if (fE) { fE.value = eStr; state.header.easting = eStr; }
          if (fN) { fN.value = nStr; state.header.northing = nStr; }
          saveDraft();

          // Show accuracy
          const accM = Math.round(accuracy);
          accEl.classList.remove('hidden', 'warn', 'danger');
          if (accM > 20) accEl.classList.add('danger');
          else if (accM > 10) accEl.classList.add('warn');
          accText.textContent = `Akurasi: ±${accM} m · Zone ${UTM_ZONE}${UTM_HEMISPHERE} · ${new Date().toLocaleTimeString('id-ID')}`;

          toast(`Koordinat didapat (akurasi ±${accM} m)`, 'success', 2500);
        } catch (err) {
          console.error('GPS convert error', err);
          toast('Gagal konversi koordinat: ' + err.message, 'danger');
        } finally {
          state.gpsBusy = false;
          btn.classList.remove('loading');
          btn.disabled = false;
          if (label) label.textContent = 'Ambil GPS';
        }
      },
      (err) => {
        state.gpsBusy = false;
        btn.classList.remove('loading');
        btn.disabled = false;
        if (label) label.textContent = 'Ambil GPS';
        let msg = 'Gagal mengambil GPS';
        if (err.code === 1) msg = 'Izin lokasi ditolak. Mohon aktifkan di pengaturan browser.';
        else if (err.code === 2) msg = 'Lokasi tidak tersedia. Cek sinyal GPS.';
        else if (err.code === 3) msg = 'Waktu habis mengambil GPS. Coba lagi di area terbuka.';
        toast(msg, 'danger', 4000);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }

  function evalCompliance(result, settings) {
    if (!result.avgCBR) return { sesuai: false, reason: 'Data belum cukup' };
    // Sesuai formula Excel: IF(H44<H45, "Perlu Pemadatan", "Sesuai")
    // Hanya 1 kriteria: rata-rata CBR vs acuan rata-rata
    const passAvg = result.avgCBR >= settings.acuanAvg;
    const passMin = result.minCBR != null && result.minCBR >= settings.acuanMin;
    return {
      sesuai: passAvg,
      passAvg,
      passMin,
      reason: passAvg
        ? 'Sesuai dengan Acuan Rekomendasi Geoteknik'
        : 'Perlu Dilakukan Rekomendasi Pemadatan Material Lebih Lanjut Sesuai Dengan Rekomendasi Geoteknik'
    };
  }

  /* ================== TOAST ================== */
  const toastIcons = {
    success: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    danger: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>'
  };

  function toast(msg, type = 'info', duration = 2500) {
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.innerHTML = `<div class="toast-icon">${toastIcons[type] || toastIcons.info}</div><div class="toast-msg">${msg}</div>`;
    document.getElementById('toasts').appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity 0.3s, transform 0.3s';
      el.style.opacity = '0';
      el.style.transform = 'translateY(-12px)';
      setTimeout(() => el.remove(), 300);
    }, duration);
  }

  /* ================== MODAL ================== */
  function showModal(title, desc, onConfirm, opts = {}) {
    const modal = document.getElementById('modal');
    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-desc').textContent = desc;
    const confirmBtn = document.getElementById('modal-confirm');
    const cancelBtn = document.getElementById('modal-cancel');
    confirmBtn.textContent = opts.confirmText || 'Ya, Lanjutkan';
    cancelBtn.textContent = opts.cancelText || 'Batal';
    confirmBtn.className = 'btn ' + (opts.danger ? 'btn-danger' : 'btn-primary');
    modal.classList.add('show');
    const cleanup = () => {
      modal.classList.remove('show');
      confirmBtn.onclick = null;
      cancelBtn.onclick = null;
    };
    confirmBtn.onclick = () => { cleanup(); if (onConfirm) onConfirm(); };
    cancelBtn.onclick = cleanup;
  }

  /* ================== NAVIGATION ================== */
  function navigateTo(page) {
    state.page = page;
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    document.getElementById('page-' + page).classList.add('active');
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    const navBtn = document.querySelector(`.nav-item[data-page="${page}"]`);
    if (navBtn) navBtn.classList.add('active');
    document.getElementById('main').scrollTop = 0;

    if (page === 'history') renderHistory();
    if (page === 'result') renderResult();
    if (page === 'settings') populateSettings();
    if (page === 'peta') Peta.open();
  }

  /* ================== RENDERERS ================== */
  function renderRows() {
    const wrap = document.getElementById('dcp-rows');
    wrap.innerHTML = '';
    const result = computeAll(state.rows, state.header);
    state.rows.forEach((row, i) => {
      const c = result.computed[i];
      const div = document.createElement('div');
      div.className = 'dcp-row' + (c.isInitial ? ' initial' : '');
      div.innerHTML = `
        <div class="dcp-rownum">${i}</div>
        <input class="dcp-input" type="number" inputmode="decimal" data-i="${i}" data-f="tumbukan" value="${row.tumbukan || ''}" ${c.isInitial ? 'readonly' : ''}>
        <input class="dcp-input" type="number" inputmode="decimal" data-i="${i}" data-f="penetrasi" value="${row.penetrasi || ''}" placeholder="${c.isInitial ? 'awal' : ''}">
        <div class="dcp-calc">${c.kumPenetrasi || (i === 0 && !row.penetrasi ? '—' : c.kumPenetrasi)}</div>
        <div class="dcp-calc">${c.dcp ? c.dcp.toFixed(2) : '—'}</div>
        <div class="dcp-calc cbr ${cbrClass(c.cbr)}">${c.cbr ? c.cbr.toFixed(2) : '—'}</div>
        <button class="dcp-row-del" data-del="${i}" title="Hapus baris">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"/>
            <line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      `;
      wrap.appendChild(div);
    });

    // Bind input events
    wrap.querySelectorAll('.dcp-input').forEach(inp => {
      inp.addEventListener('input', e => {
        const i = parseInt(e.target.dataset.i, 10);
        const f = e.target.dataset.f;
        const v = e.target.value === '' ? 0 : Number(e.target.value);
        if (state.rows[i]) {
          state.rows[i][f] = v;
          updateSummary();
          saveDraft();
        }
      });
      inp.addEventListener('blur', () => renderRows());
    });

    // Bind delete
    wrap.querySelectorAll('[data-del]').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = parseInt(btn.dataset.del, 10);
        if (state.rows[i] && !state.rows[i].isInitial) {
          state.rows.splice(i, 1);
          renderRows();
          updateSummary();
          saveDraft();
        }
      });
    });

    updateSummary();
  }

  function cbrClass(cbr) {
    if (cbr == null) return '';
    if (cbr < state.settings.acuanMin) return 'danger';
    if (cbr < state.settings.acuanAvg) return 'warn';
    return '';
  }

  function updateSummary() {
    const result = computeAll(state.rows, state.header);
    const compliance = evalCompliance(result, state.settings);
    const elDCP = document.getElementById('sum-dcp');
    const elCBR = document.getElementById('sum-cbr');
    const elStatus = document.getElementById('sum-status');

    elDCP.innerHTML = (result.avgDCP ? result.avgDCP.toFixed(2) : '—') + '<span class="dcp-summary-unit"> mm/pen</span>';
    elCBR.innerHTML = (result.avgCBR ? result.avgCBR.toFixed(2) : '—') + '<span class="dcp-summary-unit"> %</span>';

    if (result.avgCBR == null) {
      elStatus.textContent = '—';
      elStatus.className = 'dcp-summary-val';
    } else if (compliance.sesuai) {
      elStatus.textContent = 'SESUAI';
      elStatus.className = 'dcp-summary-val success';
    } else {
      elStatus.textContent = 'TIDAK SESUAI';
      elStatus.className = 'dcp-summary-val danger';
    }
  }

  /* ============= ADD ROW ============= */
  function addRow() {
    // v1.5: Default blows beda per metode — SE PU 10, ASTM 5 (sesuai Table 1 ASTM)
    const metode = state.header.metode || METODE_SEPU;
    const defaultBlows = (metode === METODE_ASTM) ? 5 : 10;
    state.rows.push({
      tumbukan: defaultBlows,
      penetrasi: 0,
      isInitial: false,
      __v: 2
    });
    renderRows();
    saveDraft();
    // Focus the new row's penetration input
    setTimeout(() => {
      const inputs = document.querySelectorAll('.dcp-input[data-f="penetrasi"]');
      const newInput = inputs[inputs.length - 1];
      if (newInput) newInput.focus();
    }, 50);
  }

  /* ================== HEADER FORM ================== */
  function bindHeaderForm() {
    const map = {
      'f-lokasi': 'lokasi',
      'f-easting': 'easting',
      'f-northing': 'northing',
      'f-tanggal': 'tanggal',
      'f-konus': 'konus',
      'f-metode': 'metode',    // v1.5
      'f-hammer': 'hammer',    // v1.5
      'f-dikerjakan': 'dikerjakan',
      'f-dihitung': 'dihitung',
      'f-keterangan': 'keterangan'
    };
    Object.keys(map).forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', () => {
        state.header[map[id]] = el.value;
        if (map[id] === 'konus' || map[id] === 'metode' || map[id] === 'hammer') {
          applyMetodeUI();  // v1.5: Update UI jika metode/hammer berubah
          renderRows();
        }
        saveDraft();
      });
      // Select elements use 'change' event
      if (el.tagName === 'SELECT') {
        el.addEventListener('change', () => {
          state.header[map[id]] = el.value;
          if (map[id] === 'konus' || map[id] === 'metode' || map[id] === 'hammer') {
            applyMetodeUI();
            renderRows();
          }
          saveDraft();
        });
      }
    });
  }

  function populateHeader() {
    const map = {
      'f-lokasi': 'lokasi',
      'f-easting': 'easting',
      'f-northing': 'northing',
      'f-tanggal': 'tanggal',
      'f-konus': 'konus',
      'f-metode': 'metode',   // v1.5
      'f-hammer': 'hammer',   // v1.5
      'f-dikerjakan': 'dikerjakan',
      'f-dihitung': 'dihitung',
      'f-keterangan': 'keterangan'
    };
    Object.keys(map).forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = state.header[map[id]] || '';
    });
    applyMetodeUI();  // v1.5: Reflect metode state in UI after populating
  }

  // v1.5: Apply UI state based on current metode selection
  //   - Mode SE PU: Konus dropdown enabled (60°/30°), Hammer row hidden
  //   - Mode ASTM: Konus forced to 60° and disabled, Hammer row visible
  //   - Table header labels switch (Tumb./Pen./DCP → Blows/Cum.Pen/DCP Idx)
  //   - Hint text switches
  //   - Hero description switches
  function applyMetodeUI() {
    const metode = state.header.metode || METODE_SEPU;
    const hammer = state.header.hammer || '8';
    const hammerFactor = getHammerFactor(hammer);

    const konusSelect = document.getElementById('f-konus');
    const hammerRow = document.getElementById('f-hammer-row');
    const hammerFactorField = document.getElementById('f-hammer-factor');
    const thBlows = document.getElementById('th-col-blows');
    const thPen = document.getElementById('th-col-pen');
    const thKum = document.getElementById('th-col-kum');
    const thDCP = document.getElementById('th-col-dcp');
    const hintText = document.getElementById('dcp-hint-text');
    const heroDesc = document.getElementById('hero-desc');
    const sampleLabel = document.getElementById('btn-load-sample-label');

    if (metode === METODE_ASTM) {
      // ASTM: force konus to 60°, disable dropdown, show hammer row
      if (konusSelect) {
        konusSelect.value = '60';
        konusSelect.disabled = true;
        state.header.konus = '60';
      }
      if (hammerRow) hammerRow.classList.remove('hidden');
      if (hammerFactorField) hammerFactorField.value = String(hammerFactor);
      // Update table header labels
      if (thBlows) thBlows.textContent = 'Blows';
      if (thPen) thPen.textContent = 'Pen.';
      if (thKum) thKum.textContent = 'Cum.Pen';
      if (thDCP) thDCP.textContent = 'DCP Idx';
      // Update hint text
      if (hintText) {
        hintText.innerHTML = '<strong style="color: var(--accent-2);">Baris #0</strong> = pembacaan awal mistar. <strong>Blows</strong> = jumlah tumbukan per interval (bisa variable: 1, 5, 10, dst). <strong>Pen.</strong> = pembacaan mistar TOTAL dari start. <strong>DCP Index</strong> dihitung per interval: (ΔCum.Pen / Blows) × Hammer Factor. <strong>CBR</strong> pakai formula ASTM US Army: 292 / DCP^1.12 (max 100%).';
      }
      if (heroDesc) {
        heroDesc.textContent = 'Input data lapangan untuk menghitung CBR jalan (Shallow Pavement) berdasarkan ASTM D6951. Konus 60°, hammer 8kg atau 4.6kg.';
      }
      if (sampleLabel) sampleLabel.textContent = 'Muat Data Contoh ASTM (Jalan Hauling A)';
    } else {
      // SE PU: enable konus dropdown, hide hammer
      if (konusSelect) konusSelect.disabled = false;
      if (hammerRow) hammerRow.classList.add('hidden');
      // Restore default table header labels
      if (thBlows) thBlows.textContent = 'Tumb.';
      if (thPen) thPen.textContent = 'Pen.';
      if (thKum) thKum.textContent = 'Kum.Pen';
      if (thDCP) thDCP.textContent = 'DCP';
      // Restore default hint
      if (hintText) {
        hintText.innerHTML = '<strong style="color: var(--accent-2);">Baris #0</strong> = pembacaan awal mistar (sebelum tumbukan). <strong>Pen.</strong> = pembacaan mistar <strong>TOTAL</strong> dari titik start tumbukan (mm), <strong>bukan</strong> selisih per interval. <strong>Kum.Pen</strong> dihitung otomatis = Initial + Pen.';
      }
      if (heroDesc) {
        heroDesc.textContent = 'Input data lapangan untuk menghitung daya dukung tanah berdasarkan korelasi DCP dan CBR (Konus 60° atau 30°).';
      }
      if (sampleLabel) sampleLabel.textContent = 'Muat Data Contoh SE PU (RL+32 #1)';
    }
  }

  /* ================== RESULT VIEW ================== */
  function renderResult() {
    const wrap = document.getElementById('result-content');
    if (state.rows.length < 2 || !state.rows[1].penetrasi) {
      wrap.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="20" x2="18" y2="10"/>
              <line x1="12" y1="20" x2="12" y2="4"/>
              <line x1="6" y1="20" x2="6" y2="14"/>
            </svg>
          </div>
          <div class="empty-state-title">Belum Ada Hasil</div>
          <div class="empty-state-desc">Silakan input data pengujian DCP terlebih dahulu pada tab "Uji Baru" untuk melihat hasil perhitungan CBR.</div>
        </div>
      `;
      return;
    }

    const result = computeAll(state.rows, state.header);
    const compliance = evalCompliance(result, state.settings);
    state.lastResult = { result, compliance, header: { ...state.header }, rows: [...state.rows] };

    const statusType = compliance.sesuai ? 'success' : 'danger';
    const qUlt = result.avgCBR ? result.avgCBR * state.settings.qFactor : null;

    wrap.innerHTML = `
      <div class="hero">
        <div class="hero-eyebrow">Test Result · ${state.header.konus}° · ${(state.header.metode || 'sepu') === 'astm' ? 'ASTM D6951' : 'SE PU'}</div>
        <div class="hero-title">${escapeHtml(state.header.lokasi || 'Hasil Pengujian DCP')}</div>
        <div class="hero-desc">${escapeHtml(state.header.keterangan || ((state.header.metode || 'sepu') === 'astm' ? 'Hasil perhitungan CBR berdasarkan korelasi ASTM D6951 (US Army Corps of Engineers).' : 'Hasil perhitungan CBR berdasarkan korelasi DCP-CBR Webster (1992).'))}</div>
      </div>

      <div class="status-card ${statusType}">
        <div class="status-head ${statusType}">
          <div class="status-icon ${statusType}">
            ${compliance.sesuai
              ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>'
              : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/></svg>'
            }
          </div>
          <div>
            <div class="status-text-eye">Kesimpulan</div>
            <div class="status-text-main">${compliance.sesuai ? 'Sesuai Acuan Geoteknik' : 'Tidak Sesuai Acuan'}</div>
          </div>
        </div>
        <div class="metric-grid">
          <div class="metric">
            <div class="metric-label">Rata-Rata CBR</div>
            <div class="metric-val ${compliance.passAvg ? 'success' : 'danger'}">${result.avgCBR.toFixed(2)}<span class="metric-unit"> %</span></div>
          </div>
          <div class="metric">
            <div class="metric-label">Rata-Rata DCP</div>
            <div class="metric-val">${result.avgDCP.toFixed(2)}<span class="metric-unit"> mm/pen</span></div>
          </div>
          <div class="metric">
            <div class="metric-label">CBR Min Layer</div>
            <div class="metric-val ${compliance.passMin ? 'success' : 'danger'}">${result.minCBR.toFixed(2)}<span class="metric-unit"> %</span></div>
          </div>
          <div class="metric">
            <div class="metric-label">q Ultimate</div>
            <div class="metric-val">${qUlt.toFixed(2)}<span class="metric-unit"> kPa</span></div>
          </div>
        </div>
      </div>

      <div class="section">
        <div class="section-header">
          <div class="section-title">Informasi Pengujian</div>
          <div class="section-num">01</div>
        </div>
        <div class="card">
          <div class="info-list">
            <div class="info-row"><div class="info-key">Metode Uji</div><div class="info-val">${METODE_LABELS[state.header.metode || METODE_SEPU]}</div></div>
            <div class="info-row"><div class="info-key">Lokasi</div><div class="info-val">${escapeHtml(state.header.lokasi || '—')}</div></div>
            <div class="info-row"><div class="info-key">Easting</div><div class="info-val">${escapeHtml(state.header.easting || '—')}</div></div>
            <div class="info-row"><div class="info-key">Northing</div><div class="info-val">${escapeHtml(state.header.northing || '—')}</div></div>
            <div class="info-row"><div class="info-key">Tanggal</div><div class="info-val">${formatDateID(state.header.tanggal)}</div></div>
            <div class="info-row"><div class="info-key">Konus</div><div class="info-val">${state.header.konus}-derajat${(state.header.metode === 'astm') ? ' · Hammer ' + (state.header.hammer || '8') + 'kg (HF=' + getHammerFactor(state.header.hammer || '8') + ')' : ''}</div></div>
            <div class="info-row"><div class="info-key">Dikerjakan</div><div class="info-val">${escapeHtml(state.header.dikerjakan || '—')}</div></div>
            <div class="info-row"><div class="info-key">Acuan CBR</div><div class="info-val">${state.settings.acuanAvg.toFixed(2)}% (min ${state.settings.acuanMin.toFixed(2)}%)</div></div>
          </div>
        </div>
      </div>

      <div class="section">
        <div class="section-header">
          <div class="section-title">Grafik Hubungan Kumulatif</div>
          <div class="section-num">02</div>
        </div>
        <div class="chart-wrap">
          <div class="chart-title">Hubungan Kumulatif Tumbukan dan Kumulatif Penetrasi</div>
          <div class="chart-canvas-wrap">
            <canvas id="result-chart"></canvas>
          </div>
        </div>
      </div>

      <div class="section">
        <div class="section-header">
          <div class="section-title">Tabel Hasil Perhitungan</div>
          <div class="section-num">03</div>
        </div>
        <div class="result-table-wrap">
          <div class="result-table-scroll">
            <table class="result-table">
              <thead>
                <tr>
                  <th>#</th><th>Tumb</th><th>K.Tumb</th><th>Pen</th><th>K.Pen</th><th>DCP</th><th>Log DCP</th><th>CBR%</th>
                </tr>
              </thead>
              <tbody>
                ${result.computed.map(c => `
                  <tr>
                    <td class="col-num">${c.idx}</td>
                    <td>${c.tumbukan || '—'}</td>
                    <td>${c.kumTumbukan}</td>
                    <td>${c.penetrasi}</td>
                    <td>${c.kumPenetrasi}</td>
                    <td>${c.dcp != null ? c.dcp.toFixed(2) : '—'}</td>
                    <td>${c.logDCP != null ? c.logDCP.toFixed(2) : '—'}</td>
                    <td class="${c.cbr != null ? (c.cbr >= state.settings.acuanMin ? 'col-cbr-ok' : 'col-cbr-bad') : ''}">${c.cbr != null ? c.cbr.toFixed(2) : '—'}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="btn-row">
        <button class="btn btn-success" id="btn-save-history">
          <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
            <polyline points="17 21 17 13 7 13 7 21"/>
            <polyline points="7 3 7 8 15 8"/>
          </svg>
          Simpan Riwayat
        </button>
        <button class="btn btn-primary" id="btn-export-pdf">
          <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="7 10 12 15 17 10"/>
            <line x1="12" y1="15" x2="12" y2="3"/>
          </svg>
          Export PDF
        </button>
      </div>
      <div class="spacer-sm"></div>
      <button class="btn btn-ghost btn-block" id="btn-back-edit">
        <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="15 18 9 12 15 6"/>
        </svg>
        Kembali Edit Data
      </button>
    `;

    // Render chart
    setTimeout(() => renderResultChart(result.computed), 50);

    // Bind buttons
    document.getElementById('btn-save-history').onclick = () => saveCurrentToHistory();
    document.getElementById('btn-export-pdf').onclick = () => exportPDF(state.lastResult);
    document.getElementById('btn-back-edit').onclick = () => navigateTo('new');
  }

  function renderResultChart(computed) {
    const canvas = document.getElementById('result-chart');
    if (!canvas) return;
    if (state.lastChart) state.lastChart.destroy();

    const data = computed.map(c => ({ x: c.kumTumbukan, y: c.kumPenetrasi }));
    const isLight = state.theme === 'light';
    const gridCol = isLight ? 'rgba(226,229,236,0.9)' : 'rgba(42,51,73,0.5)';
    const textCol = isLight ? '#5a6478' : '#9ba3b8';
    const ttipBg  = isLight ? '#ffffff' : '#1a2033';
    const ttipTitle = isLight ? '#141828' : '#f0f2f7';
    const ttipBody  = isLight ? '#5a6478' : '#9ba3b8';
    const ttipBorder = isLight ? '#e2e5ec' : '#2a3349';

    state.lastChart = new Chart(canvas, {
      type: 'line',
      data: {
        datasets: [{
          label: 'Penetrasi',
          data: data,
          borderColor: '#3b7ddd',
          backgroundColor: '#3b7ddd',
          borderWidth: 2,
          pointRadius: 5,
          pointHoverRadius: 8,
          pointBackgroundColor: '#fef08a',
          pointBorderColor: '#3b7ddd',
          pointBorderWidth: 2,
          tension: 0,
          fill: false
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: ttipBg,
            titleColor: ttipTitle,
            bodyColor: ttipBody,
            borderColor: ttipBorder,
            borderWidth: 1,
            callbacks: {
              label: (ctx) => `Tumb: ${ctx.parsed.x}, Pen: ${ctx.parsed.y} mm`
            }
          }
        },
        scales: {
          x: {
            type: 'linear',
            position: 'top',
            title: { display: true, text: 'Kumulatif Tumbukan', color: textCol, font: { size: 11, weight: '600' } },
            grid: { color: gridCol },
            ticks: { color: textCol, font: { family: 'JetBrains Mono', size: 10 } }
          },
          y: {
            reverse: true,
            title: { display: true, text: 'Kumulatif Penetrasi (mm)', color: textCol, font: { size: 11, weight: '600' } },
            grid: { color: gridCol },
            ticks: { color: textCol, font: { family: 'JetBrains Mono', size: 10 } }
          }
        }
      }
    });
  }

  /* ================== HISTORY ================== */
  function saveCurrentToHistory() {
    if (!state.lastResult) return;
    const history = loadHistory();
    const id = 'cbr_' + Date.now();
    const entry = {
      id,
      savedAt: new Date().toISOString(),
      header: state.lastResult.header,
      rows: state.lastResult.rows,
      settings: { ...state.settings }
    };
    history.unshift(entry);
    saveHistory(history);
    toast('Hasil berhasil disimpan ke riwayat', 'success');
  }

  // v1.4: get full history enriched with compliance evaluation
  function getEnrichedHistory() {
    return loadHistory().map(h => {
      const rows = migrateRows(h.rows);
      const result = computeAll(rows, h.header);
      const compliance = evalCompliance(result, h.settings || state.settings);
      return { entry: h, rows, result, compliance };
    });
  }

  // v1.4: apply filter by date range to enriched list
  function filterEnriched(list, filter) {
    if (!filter || (!filter.start && !filter.end)) return list;
    return list.filter(x => {
      const d = x.entry.header.tanggal; // YYYY-MM-DD
      if (!d) return false;
      if (filter.start && d < filter.start) return false;
      if (filter.end && d > filter.end) return false;
      return true;
    });
  }

  function updateFilterStats() {
    const enriched = getEnrichedHistory();
    const filtered = filterEnriched(enriched, state.filter);
    const total = filtered.length;
    const pass = filtered.filter(x => x.compliance.sesuai).length;
    const rate = total > 0 ? ((pass / total) * 100).toFixed(1) : null;
    const elT = document.getElementById('fstat-total');
    const elP = document.getElementById('fstat-pass');
    const elR = document.getElementById('fstat-rate');
    if (elT) elT.textContent = String(total);
    if (elP) elP.textContent = String(pass);
    if (elR) {
      elR.textContent = rate != null ? rate + '%' : '—';
      elR.className = 'filter-stat-val' + (rate == null ? '' : (parseFloat(rate) >= 80 ? ' success' : (parseFloat(rate) < 60 ? ' danger' : '')));
    }
    // Disable report button if no items
    const btnRep = document.getElementById('btn-compliance-report');
    if (btnRep) btnRep.disabled = total === 0;
  }

  function renderHistory() {
    const wrap = document.getElementById('history-content');
    const bar = document.getElementById('filter-bar');
    const history = loadHistory();
    if (!history.length) {
      if (bar) bar.style.display = 'none';
      wrap.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"/>
              <polyline points="12 6 12 12 16 14"/>
            </svg>
          </div>
          <div class="empty-state-title">Belum Ada Riwayat</div>
          <div class="empty-state-desc">Hasil perhitungan yang Anda simpan akan muncul di sini. Silakan lakukan pengujian baru terlebih dahulu.</div>
        </div>
      `;
      return;
    }
    // Show filter bar if we have history
    if (bar) bar.style.display = 'block';
    // Populate filter inputs
    const inS = document.getElementById('filter-date-start');
    const inE = document.getElementById('filter-date-end');
    if (inS) inS.value = state.filter.start || '';
    if (inE) inE.value = state.filter.end || '';

    const enriched = getEnrichedHistory();
    const filtered = filterEnriched(enriched, state.filter);
    updateFilterStats();

    if (!filtered.length) {
      wrap.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="11" cy="11" r="8"/>
              <line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
          </div>
          <div class="empty-state-title">Tidak Ada Hasil Pada Periode Ini</div>
          <div class="empty-state-desc">Tidak ada riwayat perhitungan pada rentang tanggal yang dipilih. Coba sesuaikan filter atau reset.</div>
        </div>
      `;
      return;
    }

    const html = `<div class="history-list">${filtered.map(({ entry: h, result, compliance }) => {
      const metodeTag = (h.header.metode === METODE_ASTM) ? 'ASTM' : 'SE PU';
      const metodeColor = (h.header.metode === METODE_ASTM) ? 'background: rgba(99,102,241,0.15); color: #818cf8;' : 'background: rgba(243,146,0,0.15); color: var(--accent-2);';
      return `
        <div class="history-item" data-id="${h.id}">
          <div class="history-item-head">
            <div style="flex:1; min-width: 0;">
              <div style="display:flex;align-items:center;gap:6px;margin-bottom:2px;">
                <span style="font-size:9px;font-weight:700;padding:2px 6px;border-radius:4px;letter-spacing:0.05em;${metodeColor}">${metodeTag}</span>
              </div>
              <div class="history-item-title">${escapeHtml(h.header.lokasi || 'Tanpa Lokasi')}</div>
              <div class="history-item-date">${formatDateTimeID(h.savedAt)}</div>
            </div>
            <div class="history-status ${compliance.sesuai ? 'success' : 'danger'}">${compliance.sesuai ? 'Sesuai' : 'Tidak'}</div>
          </div>
          <div class="history-item-meta">
            <div class="history-meta-item">
              <div class="history-meta-label">DCP avg</div>
              <div class="history-meta-val">${result.avgDCP ? result.avgDCP.toFixed(2) : '—'}</div>
            </div>
            <div class="history-meta-item">
              <div class="history-meta-label">CBR avg</div>
              <div class="history-meta-val">${result.avgCBR ? result.avgCBR.toFixed(2) + '%' : '—'}</div>
            </div>
            <div class="history-meta-item">
              <div class="history-meta-label">Konus</div>
              <div class="history-meta-val">${h.header.konus}°</div>
            </div>
          </div>
        </div>
      `;
    }).join('')}</div>`;
    wrap.innerHTML = html;

    wrap.querySelectorAll('.history-item').forEach(item => {
      item.addEventListener('click', () => {
        const id = item.dataset.id;
        const entry = history.find(h => h.id === id);
        if (entry) openHistoryItem(entry);
      });
    });
  }

  function openHistoryItem(entry) {
    showModal(
      escapeHtml(entry.header.lokasi || 'Riwayat'),
      `Disimpan: ${formatDateTimeID(entry.savedAt)}\n\nApa yang ingin Anda lakukan dengan riwayat ini?`,
      null
    );
    const confirmBtn = document.getElementById('modal-confirm');
    const cancelBtn = document.getElementById('modal-cancel');
    confirmBtn.textContent = 'Buka & Lihat';
    cancelBtn.textContent = 'Tutup';
    confirmBtn.className = 'btn btn-primary';
    confirmBtn.onclick = () => {
      document.getElementById('modal').classList.remove('show');
      state.header = { ...entry.header };
      state.rows = migrateRows(entry.rows.map(r => ({ ...r })));
      populateHeader();
      renderRows();
      navigateTo('result');
    };

    // Add a delete option via long-press alternative — using a third button workaround
    // We'll re-add a delete action button below
    const modalActions = document.querySelector('.modal-actions');
    let delBtn = document.getElementById('modal-del');
    if (delBtn) delBtn.remove();
    delBtn = document.createElement('button');
    delBtn.id = 'modal-del';
    delBtn.className = 'btn btn-danger';
    delBtn.style.flex = '0 0 auto';
    delBtn.innerHTML = '<svg style="width:16px;height:16px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6"/></svg>';
    delBtn.onclick = () => {
      document.getElementById('modal').classList.remove('show');
      const history = loadHistory().filter(h => h.id !== entry.id);
      saveHistory(history);
      renderHistory();
      toast('Riwayat dihapus', 'info');
    };
    modalActions.appendChild(delBtn);

    // Cleanup the delete button when modal closes via cancel
    const origCancel = cancelBtn.onclick;
    cancelBtn.onclick = () => {
      if (origCancel) origCancel();
      delBtn.remove();
    };
  }

  /* ================== SETTINGS ================== */
  function populateSettings() {
    document.getElementById('set-acuan-avg').value = state.settings.acuanAvg;
    document.getElementById('set-acuan-min').value = state.settings.acuanMin;
    document.getElementById('set-q-factor').value = state.settings.qFactor;
    document.getElementById('set-proj-name').value = state.settings.projName;
    document.getElementById('set-proj-loc').value = state.settings.projLoc;
    document.getElementById('set-doc-code').value = state.settings.docCode;
  }

  function saveSettingsFromForm() {
    const newS = {
      acuanAvg: parseFloat(document.getElementById('set-acuan-avg').value) || DEFAULT_SETTINGS.acuanAvg,
      acuanMin: parseFloat(document.getElementById('set-acuan-min').value) || DEFAULT_SETTINGS.acuanMin,
      qFactor: parseFloat(document.getElementById('set-q-factor').value) || DEFAULT_SETTINGS.qFactor,
      projName: document.getElementById('set-proj-name').value || DEFAULT_SETTINGS.projName,
      projLoc: document.getElementById('set-proj-loc').value || DEFAULT_SETTINGS.projLoc,
      docCode: document.getElementById('set-doc-code').value || DEFAULT_SETTINGS.docCode
    };
    saveSettings(newS);
    toast('Pengaturan tersimpan', 'success');
    updateSummary();
  }

  /* ================== UTILS ================== */
  function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function formatDateID(iso) {
    if (!iso) return '—';
    try {
      const d = new Date(iso);
      const months = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
      return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
    } catch (e) { return iso; }
  }

  function formatDateTimeID(iso) {
    try {
      const d = new Date(iso);
      const dd = String(d.getDate()).padStart(2,'0');
      const mm = String(d.getMonth() + 1).padStart(2,'0');
      const yy = d.getFullYear();
      const HH = String(d.getHours()).padStart(2,'0');
      const MM = String(d.getMinutes()).padStart(2,'0');
      return `${dd}/${mm}/${yy} ${HH}:${MM}`;
    } catch (e) { return iso; }
  }

  /* ================== SAMPLE DATA ================== */
  function loadSample() {
    const metode = state.header.metode || METODE_SEPU;
    if (metode === METODE_ASTM) {
      // v1.5: Sample data untuk ASTM (adaptasi dari Table 1 ASTM D6951)
      state.header = {
        lokasi: 'STA 1+500 (Jalan Hauling A)',
        easting: '369925.032',
        northing: '9582350.754',
        tanggal: new Date().toISOString().slice(0, 10),
        konus: '60',
        metode: METODE_ASTM,
        hammer: '8',
        dikerjakan: 'Geoteknik PPA',
        dihitung: 'Geoteknik PPA',
        keterangan: 'Uji CBR Jalan — Shallow Pavement ASTM D6951'
      };
      // Sample dari Table 1 ASTM: blow variable (5, 5, 15, 10, ...), cum pen incremental
      state.rows = [
        { tumbukan: 0,  penetrasi: 0,   isInitial: true,  __v: 2 }, // initial reading = 0
        { tumbukan: 5,  penetrasi: 25,  isInitial: false, __v: 2 }, // delta 25 / 5 = 5 mm/blow → CBR ~50%
        { tumbukan: 5,  penetrasi: 55,  isInitial: false, __v: 2 }, // delta 30 / 5 = 6 → CBR ~40%
        { tumbukan: 15, penetrasi: 125, isInitial: false, __v: 2 }, // delta 70 / 15 = 4.67 → CBR ~55%
        { tumbukan: 10, penetrasi: 175, isInitial: false, __v: 2 }, // delta 50 / 10 = 5 → CBR ~50%
        { tumbukan: 5,  penetrasi: 205, isInitial: false, __v: 2 }, // delta 30 / 5 = 6 → CBR ~40%
        { tumbukan: 5,  penetrasi: 230, isInitial: false, __v: 2 }, // delta 25 / 5 = 5 → CBR ~50%
        { tumbukan: 10, penetrasi: 280, isInitial: false, __v: 2 }  // delta 50 / 10 = 5 → CBR ~50%
      ];
      toast('Data contoh ASTM dimuat (Jalan Hauling A)', 'info');
    } else {
      // SE PU sample (existing — unchanged)
      state.header = {
        lokasi: 'RL+32 #1',
        easting: '369925.032',
        northing: '9582350.754',
        tanggal: '2026-04-16',
        konus: '60',
        metode: METODE_SEPU,
        hammer: '8',
        dikerjakan: 'Geoteknik PPA',
        dihitung: 'Geoteknik PPA',
        keterangan: 'RL+32 Timbunan Inpit 1 Selatan'
      };
      state.rows = [
        { tumbukan: 0,  penetrasi: 10,  isInitial: true,  __v: 2 },
        { tumbukan: 10, penetrasi: 140, isInitial: false, __v: 2 },
        { tumbukan: 10, penetrasi: 232, isInitial: false, __v: 2 },
        { tumbukan: 10, penetrasi: 353, isInitial: false, __v: 2 },
        { tumbukan: 10, penetrasi: 489, isInitial: false, __v: 2 },
        { tumbukan: 10, penetrasi: 634, isInitial: false, __v: 2 },
        { tumbukan: 10, penetrasi: 783, isInitial: false, __v: 2 },
        { tumbukan: 10, penetrasi: 905, isInitial: false, __v: 2 }
      ];
      toast('Data contoh dimuat (RL+32 #1)', 'info');
    }
    populateHeader();
    renderRows();
    saveDraft();
  }

  function resetForm() {
    showModal('Reset Data?', 'Semua data form akan dihapus. Lanjutkan?', () => {
      state.header = defaultHeader();
      state.rows = defaultRows(state.header.metode);
      populateHeader();
      renderRows();
      saveDraft();
      toast('Form direset', 'info');
    }, { danger: true, confirmText: 'Ya, Reset' });
  }

  function clearAllHistory() {
    showModal('Hapus Semua Riwayat?', 'Tindakan ini tidak dapat dibatalkan. Semua riwayat perhitungan akan dihapus permanen.', () => {
      saveHistory([]);
      toast('Semua riwayat dihapus', 'info');
      if (state.page === 'history') renderHistory();
    }, { danger: true, confirmText: 'Ya, Hapus Semua' });
  }

  /* ================== PDF EXPORT ================== */
  async function exportPDF(payload) {
    if (!payload || !payload.result) {
      toast('Tidak ada data untuk di-export', 'danger');
      return;
    }
    toast('Membuat PDF…', 'info', 1200);
    try {
      await generatePDF(payload);
    } catch (err) {
      console.error(err);
      toast('Gagal membuat PDF: ' + err.message, 'danger');
    }
  }

  async function generatePDF({ result, compliance, header, rows }) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 15;
    const contentW = pageW - (margin * 2);

    // ============ Build chart image first via offscreen canvas ============
    const chartImg = await renderChartForPDF(result.computed);

    // ============ PAGE 1 - Header + Table ============
    drawPDFHeader(doc, margin, contentW, pageW);
    let y = 42;

    // Lokasi info block
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'normal');

    const dateID = formatDateID(header.tanggal);
    const metode = header.metode || METODE_SEPU;
    const isASTM = metode === METODE_ASTM;
    const konusLabel = isASTM
      ? `${header.konus}-derajat · Hammer ${header.hammer || '8'}kg (HF=${getHammerFactor(header.hammer || '8')})`
      : header.konus + '-derajat';
    const leftCol = [
      ['Lokasi', ': ' + (header.lokasi || '-')],
      ['Koordinat', ': ' + (header.easting && header.northing ? `${header.easting}, ${header.northing}` : '-')],
      ['Ukuran Konus', ': ' + konusLabel],
    ];
    const rightCol = [
      ['Dikerjakan', ': ' + (header.dikerjakan || '-')],
      ['Dihitung', ': ' + (header.dihitung || '-')],
      ['Tanggal', ': ' + dateID]
    ];

    leftCol.forEach((row, i) => {
      doc.setFont('helvetica', 'normal');
      doc.text(row[0], margin, y + (i * 5));
      doc.text(row[1], margin + 28, y + (i * 5));
    });
    rightCol.forEach((row, i) => {
      doc.text(row[0], pageW / 2 + 5, y + (i * 5));
      doc.text(row[1], pageW / 2 + 5 + 28, y + (i * 5));
    });

    y += 22;

    // Build table data
    const tableHead = [['Jumlah\nTumbukan', 'Kumulatif\nTumbukan', 'Penetrasi', 'Kumulatif\nPenetrasi', 'DCP', 'LOG DCP', 'CBR (%)']];
    const tableBody = result.computed.map(c => [
      c.tumbukan != null ? String(c.tumbukan) : '',
      String(c.kumTumbukan),
      String(c.penetrasi),
      String(c.kumPenetrasi),
      c.dcp != null ? c.dcp.toFixed(2) : '',
      c.logDCP != null ? c.logDCP.toFixed(2) : '',
      c.cbr != null ? c.cbr.toFixed(2) : ''
    ]);

    // Add empty rows to fill table to look consistent (like the report)
    const minRows = 18;
    while (tableBody.length < minRows) {
      tableBody.push(['','','','','','','']);
    }

    doc.autoTable({
      head: tableHead,
      body: tableBody,
      startY: y,
      theme: 'grid',
      margin: { left: margin, right: margin },
      styles: {
        fontSize: 8.5,
        cellPadding: 1.5,
        halign: 'center',
        valign: 'middle',
        lineColor: [120, 120, 120],
        lineWidth: 0.15
      },
      headStyles: {
        fillColor: [54, 96, 146],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8,
        cellPadding: 2
      },
      bodyStyles: {
        fillColor: [255, 255, 255]
      },
      alternateRowStyles: { fillColor: [255, 255, 255] },
      didParseCell: (data) => {
        // Empty rows shaded gray like the report
        if (data.section === 'body' && (!data.row.raw[0] || data.row.raw[0] === '')) {
          if (data.row.raw[1] === '' || data.row.raw[1] == null || data.row.raw[1] === '0' && data.row.index !== 0) {
            // first row (index 0) has tumb=0, keep white
            if (data.row.index !== 0) {
              data.cell.styles.fillColor = [217, 217, 217];
            }
          }
        }
      },
      columnStyles: {
        0: { cellWidth: 22 },
        1: { cellWidth: 22 },
        2: { cellWidth: 22 },
        3: { cellWidth: 22 },
        4: { cellWidth: 22 },
        5: { cellWidth: 22 },
        6: { cellWidth: 'auto' }
      }
    });

    // After table - summary rows
    let endY = doc.lastAutoTable.finalY + 1;

    const sumRows = [
      ['RATA-RATA', result.avgCBR != null ? result.avgCBR.toFixed(2) : '—'],
      ['RATA-RATA ACUAN', state.settings.acuanAvg.toFixed(2)],
      ['RANGE MIN ACUAN', state.settings.acuanMin.toFixed(2)]
    ];
    doc.autoTable({
      body: sumRows,
      startY: endY,
      theme: 'grid',
      margin: { left: margin, right: margin },
      styles: {
        fontSize: 9,
        cellPadding: 2,
        lineColor: [120, 120, 120],
        lineWidth: 0.15
      },
      columnStyles: {
        0: { cellWidth: contentW * 0.78, fontStyle: 'bold', halign: 'left' },
        1: { cellWidth: contentW * 0.22, halign: 'center', fontStyle: 'bold' }
      }
    });

    let csY = doc.lastAutoTable.finalY + 6;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('KESIMPULAN', margin, csY);
    csY += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(compliance.sesuai
      ? 'Sesuai dengan Acuan Rekomendasi Geoteknik'
      : 'Tidak Sesuai dengan Acuan Rekomendasi Geoteknik', margin, csY);
    // v1.5: Metode info footnote
    csY += 5;
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(100, 100, 100);
    doc.text('Metode: ' + METODE_LABELS[metode] + (isASTM ? ' · Formula: CBR = min(100, 292/DCP^1.12)' : ' · Formula: log CBR = 2.8135 - 1.313·log(DCP) [Webster 1992]'), margin, csY);
    doc.setTextColor(0, 0, 0);

    // ============ PAGE 2 - Chart ============
    doc.addPage();
    drawPDFHeader(doc, margin, contentW, pageW);
    let y2 = 42;

    leftCol.forEach((row, i) => {
      doc.text(row[0], margin, y2 + (i * 5));
      doc.text(row[1], margin + 28, y2 + (i * 5));
    });
    rightCol.forEach((row, i) => {
      doc.text(row[0], pageW / 2 + 5, y2 + (i * 5));
      doc.text(row[1], pageW / 2 + 5 + 28, y2 + (i * 5));
    });

    y2 += 22;

    // Chart title
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text('Hubungan Kumulatif Tumbukan dan Kumulatif Penetrasi', pageW / 2, y2, { align: 'center' });
    y2 += 5;

    // Insert chart image
    if (chartImg) {
      const imgW = contentW;
      const imgH = imgW * 0.65;
      doc.addImage(chartImg, 'PNG', margin, y2, imgW, imgH);
    }

    // Footer with file code
    addPDFFooter(doc, pageW, pageH, margin);

    // Save
    const filename = `CBR-${(header.lokasi || 'Test').replace(/[^a-zA-Z0-9_+#-]/g, '_')}-${(header.tanggal || 'date').replace(/-/g, '')}.pdf`;
    doc.save(filename);
    toast('PDF berhasil dibuat', 'success');
  }

  function drawPDFHeader(doc, margin, contentW, pageW) {
    // Top right document code
    doc.setFontSize(8);
    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'normal');
    doc.text(state.settings.docCode, pageW - margin, 10, { align: 'right' });

    // Top header table: Bukit Asam | Title | PPA
    const headerY = 13;
    const headerH = 20;
    const colBA = contentW * 0.30;
    const colTitle = contentW * 0.44;
    const colPPA = contentW * 0.26;

    // Border boxes
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.3);
    doc.rect(margin, headerY, colBA, headerH);
    doc.rect(margin + colBA, headerY, colTitle, headerH);
    doc.rect(margin + colBA + colTitle, headerY, colPPA, headerH);

    // === Bukit Asam logo (real PNG, ~5.24:1 aspect ratio landscape) ===
    let baLoaded = false;
    if (state.logos.ba) {
      const baMaxH = headerH - 4;
      const baMaxW = colBA - 4;
      const baAspect = 597 / 114;
      let baW = baMaxH * baAspect;
      let baH = baMaxH;
      if (baW > baMaxW) { baW = baMaxW; baH = baW / baAspect; }
      const baX = margin + (colBA - baW) / 2;
      const baY = headerY + (headerH - baH) / 2;
      try {
        doc.addImage(state.logos.ba, 'PNG', baX, baY, baW, baH, undefined, 'FAST');
        baLoaded = true;
      } catch (e) { console.warn('BA logo failed:', e); }
    }
    if (!baLoaded) {
      // Fallback text
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(0, 0, 0);
      doc.text('Bukit', margin + colBA / 2 - 5, headerY + headerH / 2 + 1, { align: 'center' });
      doc.setTextColor(227, 6, 19);
      doc.text('Asam', margin + colBA / 2 + 6, headerY + headerH / 2 + 1, { align: 'center' });
    }

    // === Center title ===
    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    const titleX = margin + colBA + colTitle / 2;
    doc.text('FORMULIR PENGUJIAN', titleX, headerY + 7, { align: 'center' });
    doc.text('PENETROMETER KONUS', titleX, headerY + 12, { align: 'center' });
    doc.text('DINAMIS', titleX, headerY + 17, { align: 'center' });

    // === PPA logo (real PNG, includes "PPA" text below circle) - centered, no extra text ===
    const ppaColX = margin + colBA + colTitle;
    let ppaLoaded = false;
    if (state.logos.ppa) {
      const ppaAspect = 296 / 400; // W/H of resized logo
      const ppaMaxH = headerH - 3;
      const ppaMaxW = colPPA - 4;
      let ppaH = ppaMaxH;
      let ppaW = ppaH * ppaAspect;
      // Constrain by max width if needed
      if (ppaW > ppaMaxW) { ppaW = ppaMaxW; ppaH = ppaW / ppaAspect; }
      // Center in column
      const ppaX = ppaColX + (colPPA - ppaW) / 2;
      const ppaY = headerY + (headerH - ppaH) / 2;
      try {
        doc.addImage(state.logos.ppa, 'PNG', ppaX, ppaY, ppaW, ppaH, undefined, 'FAST');
        ppaLoaded = true;
      } catch (e) { console.warn('PPA logo failed:', e); }
    }
    if (!ppaLoaded) {
      // Fallback text only if logo fails to load
      doc.setTextColor(0, 0, 0);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text('PPA', ppaColX + colPPA / 2, headerY + headerH / 2 + 2, { align: 'center' });
    }
  }

  function addPDFFooter(doc, pageW, pageH, margin) {
    const total = doc.internal.getNumberOfPages();
    for (let p = 1; p <= total; p++) {
      doc.setPage(p);
      doc.setFontSize(8);
      doc.setTextColor(120, 120, 120);
      doc.text(`CBR-Mobile · Generated ${formatDateTimeID(new Date().toISOString())}`, margin, pageH - 7);
      doc.text(`${p} / ${total}`, pageW - margin, pageH - 7, { align: 'right' });
    }
  }

  /* ================== v1.4: COMPLIANCE REPORT PDF ==================
     Separate from per-point PDF (which stays identical to Excel format).
     This is a summary report for multiple test points. */
  async function generateComplianceReport() {
    const enriched = getEnrichedHistory();
    const filtered = filterEnriched(enriched, state.filter);
    if (!filtered.length) {
      toast('Tidak ada data untuk periode ini', 'danger');
      return;
    }
    toast('Membuat Compliance Report…', 'info', 1500);
    try {
      await buildCompliancePDF(filtered);
    } catch (err) {
      console.error(err);
      toast('Gagal membuat report: ' + err.message, 'danger');
    }
  }

  async function buildCompliancePDF(filtered) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 15;
    const contentW = pageW - (margin * 2);

    // ============ COMPUTE STATISTICS ============
    const total = filtered.length;
    const pass = filtered.filter(x => x.compliance.sesuai).length;
    const fail = total - pass;
    const rate = ((pass / total) * 100).toFixed(1);
    const cbrValues = filtered.map(x => x.result.avgCBR).filter(v => v != null && !isNaN(v));
    const avgCBRall = cbrValues.length ? (cbrValues.reduce((s, v) => s + v, 0) / cbrValues.length) : null;
    const minCBRall = cbrValues.length ? Math.min(...cbrValues) : null;
    const maxCBRall = cbrValues.length ? Math.max(...cbrValues) : null;
    const konus60 = filtered.filter(x => String(x.entry.header.konus) === '60').length;
    const konus30 = filtered.filter(x => String(x.entry.header.konus) === '30').length;
    // v1.5: breakdown metode
    const metodeASTM = filtered.filter(x => x.entry.header.metode === METODE_ASTM).length;
    const metodeSEPU = total - metodeASTM;

    // Dates
    const dates = filtered.map(x => x.entry.header.tanggal).filter(Boolean).sort();
    const firstDate = dates[0] || '—';
    const lastDate  = dates[dates.length - 1] || '—';

    // ============ PAGE 1: COVER + EXECUTIVE SUMMARY ============
    drawComplianceHeader(doc, margin, contentW, pageW, 'COMPLIANCE REPORT SUMMARY');
    let y = 42;

    // Report info block
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'normal');
    const infoLeft = [
      ['Proyek', ': ' + (state.settings.projName || '-')],
      ['Lokasi', ': ' + (state.settings.projLoc || '-')],
      ['Kode Dokumen', ': ' + (state.settings.docCode || '-')]
    ];
    const periodLabel = (state.filter.start || state.filter.end)
      ? `${state.filter.start ? formatDateID(state.filter.start) : '…'} s/d ${state.filter.end ? formatDateID(state.filter.end) : '…'}`
      : 'Semua periode';
    const infoRight = [
      ['Periode', ': ' + periodLabel],
      ['Tgl. Uji Pertama', ': ' + formatDateID(firstDate)],
      ['Tgl. Uji Terakhir', ': ' + formatDateID(lastDate)]
    ];
    infoLeft.forEach((r, i) => {
      doc.setFont('helvetica', 'normal');
      doc.text(r[0], margin, y + (i * 5));
      doc.text(r[1], margin + 32, y + (i * 5));
    });
    infoRight.forEach((r, i) => {
      doc.text(r[0], pageW / 2 + 5, y + (i * 5));
      doc.text(r[1], pageW / 2 + 5 + 32, y + (i * 5));
    });
    y += 22;

    // Executive Summary header
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('RINGKASAN EKSEKUTIF', margin, y);
    y += 6;

    // Big stats box
    const boxH = 30;
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.3);
    const colW = contentW / 4;
    for (let i = 0; i < 4; i++) {
      doc.rect(margin + colW * i, y, colW, boxH);
    }
    const stats = [
      { label: 'TOTAL TITIK UJI', val: String(total), unit: '' },
      { label: 'TITIK SESUAI', val: String(pass), unit: '' },
      { label: 'TITIK TIDAK SESUAI', val: String(fail), unit: '' },
      { label: '% COMPLIANCE', val: rate, unit: '%' }
    ];
    stats.forEach((s, i) => {
      const cx = margin + colW * i + colW / 2;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(80, 80, 80);
      doc.text(s.label, cx, y + 7, { align: 'center' });
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(18);
      doc.setTextColor(0, 0, 0);
      doc.text(s.val, cx, y + 18, { align: 'center' });
      if (s.unit) {
        doc.setFontSize(10);
        doc.setFont('helvetica', 'normal');
        doc.text(s.unit, cx + 10, y + 18);
      }
      // Color coded footer bar for %compliance box
      if (i === 3) {
        const r = parseFloat(rate);
        const col = r >= 80 ? [34,197,94] : (r >= 60 ? [251,146,60] : [220,38,38]);
        doc.setFillColor(col[0], col[1], col[2]);
        doc.rect(margin + colW * i, y + boxH - 3, colW, 3, 'F');
      }
    });
    y += boxH + 6;

    // Secondary stats
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    doc.text('STATISTIK CBR AGREGAT', margin, y);
    y += 2;
    doc.autoTable({
      startY: y + 2,
      theme: 'grid',
      margin: { left: margin, right: margin },
      body: [
        ['Avg CBR (Semua Titik)',    avgCBRall != null ? avgCBRall.toFixed(2) + ' %' : '—',
         'Acuan Rata-Rata',          state.settings.acuanAvg.toFixed(2) + ' %'],
        ['CBR Terendah',             minCBRall != null ? minCBRall.toFixed(2) + ' %' : '—',
         'Acuan Minimum Layer',      state.settings.acuanMin.toFixed(2) + ' %'],
        ['CBR Tertinggi',            maxCBRall != null ? maxCBRall.toFixed(2) + ' %' : '—',
         'Faktor q Ultimate',        state.settings.qFactor.toFixed(2)],
        ['Metode SE PU',             String(metodeSEPU) + ' titik',
         'Metode ASTM D6951',        String(metodeASTM) + ' titik'],
        ['Konus 60°',                String(konus60) + ' titik',
         'Konus 30°',                String(konus30) + ' titik'],
      ],
      styles: {
        fontSize: 9, cellPadding: 2,
        lineColor: [120,120,120], lineWidth: 0.15
      },
      columnStyles: {
        0: { cellWidth: contentW * 0.28, fontStyle: 'bold', halign: 'left' },
        1: { cellWidth: contentW * 0.22, halign: 'center' },
        2: { cellWidth: contentW * 0.28, fontStyle: 'bold', halign: 'left' },
        3: { cellWidth: contentW * 0.22, halign: 'center' }
      }
    });
    y = doc.lastAutoTable.finalY + 8;

    // Verdict box
    const verdict = (parseFloat(rate) >= 80)
      ? { text: 'HASIL: Compliance baik — mayoritas titik uji sesuai acuan rekomendasi geoteknik.', col: [34,197,94] }
      : (parseFloat(rate) >= 60)
      ? { text: 'HASIL: Compliance moderat — ada beberapa titik yang perlu perhatian untuk tindak lanjut pemadatan.', col: [251,146,60] }
      : { text: 'HASIL: Compliance rendah — mayoritas titik tidak sesuai acuan. Perlu evaluasi menyeluruh dan rekomendasi pemadatan material lebih lanjut.', col: [220,38,38] };
    doc.setFillColor(verdict.col[0], verdict.col[1], verdict.col[2]);
    doc.rect(margin, y, contentW, 10, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    const vLines = doc.splitTextToSize(verdict.text, contentW - 6);
    doc.text(vLines, margin + 3, y + 6);
    y += 10 + (vLines.length > 1 ? (vLines.length - 1) * 4 : 0) + 6;

    // ============ DETAIL TABLE (continues to next pages) ============
    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('DETAIL PER TITIK UJI', margin, y);
    y += 3;

    // v1.5: Tambah kolom Metode untuk membedakan SE PU vs ASTM
    const tableHead = [['#', 'Tanggal', 'Lokasi', 'Koordinat (E, N)', 'Metode', 'Kon.', 'Avg CBR', 'Min CBR', 'q Ult', 'Status']];
    const tableBody = filtered.map((x, i) => {
      const h = x.entry.header;
      const r = x.result;
      const coord = (h.easting && h.northing)
        ? `${Number(h.easting).toFixed(0)}, ${Number(h.northing).toFixed(0)}`
        : '—';
      const qU = r.avgCBR != null ? (r.avgCBR * state.settings.qFactor).toFixed(1) : '—';
      const metodeTag = (h.metode === METODE_ASTM) ? 'ASTM' : 'SE PU';
      return [
        String(i + 1),
        formatDateShort(h.tanggal),
        h.lokasi || '—',
        coord,
        metodeTag,
        h.konus + '°',
        r.avgCBR != null ? r.avgCBR.toFixed(2) : '—',
        r.minCBR != null ? r.minCBR.toFixed(2) : '—',
        qU,
        x.compliance.sesuai ? 'SESUAI' : 'TIDAK'
      ];
    });

    doc.autoTable({
      head: tableHead,
      body: tableBody,
      startY: y + 2,
      theme: 'grid',
      margin: { left: margin, right: margin, top: 42, bottom: 15 },
      styles: {
        fontSize: 7.8, cellPadding: 1.6, halign: 'center', valign: 'middle',
        lineColor: [120,120,120], lineWidth: 0.15
      },
      headStyles: {
        fillColor: [54, 96, 146], textColor: [255,255,255],
        fontStyle: 'bold', fontSize: 7.5, cellPadding: 2
      },
      bodyStyles: { fillColor: [255,255,255] },
      didParseCell: (data) => {
        if (data.section === 'body') {
          // Metode badge color
          if (data.column.index === 4) {
            const t = data.cell.text[0];
            if (t === 'ASTM') {
              data.cell.styles.fillColor = [224, 231, 255];
              data.cell.styles.textColor = [55, 48, 163];
              data.cell.styles.fontStyle = 'bold';
            } else if (t === 'SE PU') {
              data.cell.styles.fillColor = [254, 243, 199];
              data.cell.styles.textColor = [120, 53, 15];
              data.cell.styles.fontStyle = 'bold';
            }
          }
          // Color CBR columns (shifted +1 karena Metode added)
          if (data.column.index === 6) { // Avg CBR
            const v = parseFloat(data.cell.text[0]);
            if (!isNaN(v)) {
              if (v < state.settings.acuanAvg) data.cell.styles.textColor = [220,38,38];
              else data.cell.styles.textColor = [34,197,94];
              data.cell.styles.fontStyle = 'bold';
            }
          }
          if (data.column.index === 7) { // Min CBR
            const v = parseFloat(data.cell.text[0]);
            if (!isNaN(v)) {
              if (v < state.settings.acuanMin) data.cell.styles.textColor = [220,38,38];
              else data.cell.styles.textColor = [34,197,94];
            }
          }
          if (data.column.index === 9) { // Status
            const t = data.cell.text[0];
            if (t === 'SESUAI') {
              data.cell.styles.fillColor = [220,252,231];
              data.cell.styles.textColor = [21,128,61];
              data.cell.styles.fontStyle = 'bold';
            } else if (t === 'TIDAK') {
              data.cell.styles.fillColor = [254,226,226];
              data.cell.styles.textColor = [185,28,28];
              data.cell.styles.fontStyle = 'bold';
            }
          }
        }
      },
      columnStyles: {
        0: { cellWidth: 7 },
        1: { cellWidth: 17 },
        2: { cellWidth: 'auto', halign: 'left' },
        3: { cellWidth: 29 },
        4: { cellWidth: 13 },
        5: { cellWidth: 9 },
        6: { cellWidth: 14 },
        7: { cellWidth: 14 },
        8: { cellWidth: 13 },
        9: { cellWidth: 16 }
      },
      didDrawPage: () => {
        // Redraw header on each page
        drawComplianceHeader(doc, margin, contentW, pageW, 'COMPLIANCE REPORT SUMMARY');
      }
    });

    // ============ FOOTER (page numbers + timestamp) ============
    const totalPages = doc.internal.getNumberOfPages();
    for (let p = 1; p <= totalPages; p++) {
      doc.setPage(p);
      doc.setFontSize(8);
      doc.setTextColor(120, 120, 120);
      doc.setFont('helvetica', 'normal');
      doc.text(`CBR-Mobile ${APP_VERSION} · Compliance Report · Generated ${formatDateTimeID(new Date().toISOString())}`, margin, pageH - 7);
      doc.text(`${p} / ${totalPages}`, pageW - margin, pageH - 7, { align: 'right' });
    }

    // ============ SAVE ============
    const periodTag = (state.filter.start || state.filter.end)
      ? `${(state.filter.start || '').replace(/-/g,'')}-${(state.filter.end || '').replace(/-/g,'')}`
      : 'all';
    const filename = `Compliance-Report-${periodTag}-${new Date().toISOString().slice(0,10).replace(/-/g,'')}.pdf`;
    doc.save(filename);
    toast('Compliance Report berhasil dibuat', 'success');
  }

  // Compliance header (reuses BA/PPA logos; different title from per-point PDF)
  function drawComplianceHeader(doc, margin, contentW, pageW, titleText) {
    doc.setFontSize(8);
    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'normal');
    doc.text(state.settings.docCode + ' · SUMMARY', pageW - margin, 10, { align: 'right' });

    const headerY = 13;
    const headerH = 20;
    const colBA = contentW * 0.30;
    const colTitle = contentW * 0.44;
    const colPPA = contentW * 0.26;

    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.3);
    doc.rect(margin, headerY, colBA, headerH);
    doc.rect(margin + colBA, headerY, colTitle, headerH);
    doc.rect(margin + colBA + colTitle, headerY, colPPA, headerH);

    // BA logo
    let baLoaded = false;
    if (state.logos.ba) {
      const baMaxH = headerH - 4;
      const baMaxW = colBA - 4;
      const baAspect = 597 / 114;
      let baW = baMaxH * baAspect;
      let baH = baMaxH;
      if (baW > baMaxW) { baW = baMaxW; baH = baW / baAspect; }
      const baX = margin + (colBA - baW) / 2;
      const baY = headerY + (headerH - baH) / 2;
      try { doc.addImage(state.logos.ba, 'PNG', baX, baY, baW, baH, undefined, 'FAST'); baLoaded = true; } catch(e){}
    }
    if (!baLoaded) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(11);
      doc.text('Bukit', margin + colBA/2 - 5, headerY + headerH/2 + 1, { align: 'center' });
      doc.setTextColor(227, 6, 19);
      doc.text('Asam', margin + colBA/2 + 6, headerY + headerH/2 + 1, { align: 'center' });
    }

    // Center title - COMPLIANCE REPORT
    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    const titleX = margin + colBA + colTitle / 2;
    doc.text('LAPORAN RINGKASAN', titleX, headerY + 7, { align: 'center' });
    doc.text(titleText, titleX, headerY + 12, { align: 'center' });
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.text('Pengujian DCP-CBR', titleX, headerY + 17, { align: 'center' });

    // PPA logo
    const ppaColX = margin + colBA + colTitle;
    let ppaLoaded = false;
    if (state.logos.ppa) {
      const ppaAspect = 296 / 400;
      const ppaMaxH = headerH - 3;
      const ppaMaxW = colPPA - 4;
      let ppaH = ppaMaxH;
      let ppaW = ppaH * ppaAspect;
      if (ppaW > ppaMaxW) { ppaW = ppaMaxW; ppaH = ppaW / ppaAspect; }
      const ppaX = ppaColX + (colPPA - ppaW) / 2;
      const ppaY = headerY + (headerH - ppaH) / 2;
      try { doc.addImage(state.logos.ppa, 'PNG', ppaX, ppaY, ppaW, ppaH, undefined, 'FAST'); ppaLoaded = true; } catch(e){}
    }
    if (!ppaLoaded) {
      doc.setTextColor(0, 0, 0); doc.setFont('helvetica', 'bold'); doc.setFontSize(11);
      doc.text('PPA', ppaColX + colPPA/2, headerY + headerH/2 + 2, { align: 'center' });
    }
  }

  // Short date format for compliance table (DD/MM/YY)
  function formatDateShort(iso) {
    if (!iso) return '—';
    try {
      const d = new Date(iso);
      const dd = String(d.getDate()).padStart(2,'0');
      const mm = String(d.getMonth() + 1).padStart(2,'0');
      const yy = String(d.getFullYear()).slice(-2);
      return `${dd}/${mm}/${yy}`;
    } catch (e) { return iso; }
  }

  /* ============ Render chart for PDF (offscreen) ============ */
  function renderChartForPDF(computed) {
    return new Promise((resolve) => {
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 520;
      canvas.style.position = 'absolute';
      canvas.style.left = '-9999px';
      canvas.style.top = '-9999px';
      document.body.appendChild(canvas);

      const data = computed.map(c => ({ x: c.kumTumbukan, y: c.kumPenetrasi }));

      const chart = new Chart(canvas, {
        type: 'line',
        data: {
          datasets: [{
            label: 'Penetrasi',
            data: data,
            borderColor: '#2563eb',
            backgroundColor: '#2563eb',
            borderWidth: 2,
            pointRadius: 5,
            pointBackgroundColor: '#2563eb',
            tension: 0,
            fill: false,
            datalabels: true
          }]
        },
        options: {
          responsive: false,
          animation: false,
          devicePixelRatio: 2,
          layout: { padding: 30 },
          plugins: {
            legend: { display: false }
          },
          scales: {
            x: {
              type: 'linear',
              position: 'top',
              title: { display: true, text: 'Kumulatif Tumbukan', color: '#000', font: { size: 14, weight: 'bold' } },
              grid: { color: '#cccccc' },
              ticks: { color: '#000', font: { size: 11 } }
            },
            y: {
              reverse: true,
              title: { display: true, text: 'Kumulatif Penetrasi (mm)', color: '#000', font: { size: 13, weight: 'bold' } },
              grid: { color: '#cccccc' },
              ticks: { color: '#000', font: { size: 11 } }
            }
          }
        },
        plugins: [{
          id: 'datalabels-custom',
          afterDatasetsDraw(c) {
            const ctx = c.ctx;
            ctx.save();
            ctx.font = 'bold 11px Arial';
            ctx.fillStyle = '#000';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const meta = c.getDatasetMeta(0);
            meta.data.forEach((point, i) => {
              const v = data[i].y;
              const label = String(v);
              const tw = ctx.measureText(label).width + 8;
              const th = 16;
              const x = point.x;
              const y = point.y - 14;
              ctx.fillStyle = '#fef08a';
              ctx.strokeStyle = '#000';
              ctx.lineWidth = 0.5;
              ctx.fillRect(x - tw/2, y - th/2, tw, th);
              ctx.strokeRect(x - tw/2, y - th/2, tw, th);
              ctx.fillStyle = '#000';
              ctx.fillText(label, x, y);
            });
            ctx.restore();
          }
        }]
      });

      // Wait one frame then capture
      requestAnimationFrame(() => {
        setTimeout(() => {
          const dataURL = canvas.toDataURL('image/png', 1.0);
          chart.destroy();
          canvas.remove();
          resolve(dataURL);
        }, 200);
      });
    });
  }

  /* ================== PWA INSTALL ================== */
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    document.getElementById('btn-install').style.display = 'flex';
  });
  document.getElementById('btn-install').addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      toast('Aplikasi terinstall', 'success');
    }
    deferredPrompt = null;
    document.getElementById('btn-install').style.display = 'none';
  });

  /* ================== SERVICE WORKER ================== */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    });
  }

  /* ================== INIT ================== */
  function init() {
    // v1.4: apply theme early (before anything renders)
    applyTheme(state.theme);

    // Bind nav
    document.querySelectorAll('.nav-item').forEach(btn => {
      btn.addEventListener('click', () => navigateTo(btn.dataset.page));
    });

    // Bind buttons
    document.getElementById('btn-add-row').addEventListener('click', addRow);
    document.getElementById('btn-reset').addEventListener('click', resetForm);
    document.getElementById('btn-load-sample').addEventListener('click', loadSample);
    document.getElementById('btn-view-result').addEventListener('click', () => navigateTo('result'));
    document.getElementById('btn-save-settings').addEventListener('click', saveSettingsFromForm);
    document.getElementById('btn-clear-history').addEventListener('click', clearAllHistory);

    // v1.4: GPS button
    const btnGPS = document.getElementById('btn-gps-capture');
    if (btnGPS) btnGPS.addEventListener('click', captureGPS);

    // v1.4: Theme toggle buttons
    document.querySelectorAll('.theme-opt').forEach(btn => {
      btn.addEventListener('click', () => applyTheme(btn.dataset.theme));
    });

    // v1.4: Filter inputs (date range)
    const filterStart = document.getElementById('filter-date-start');
    const filterEnd = document.getElementById('filter-date-end');
    if (filterStart) filterStart.addEventListener('change', (e) => {
      state.filter.start = e.target.value || '';
      saveFilter(state.filter);
      renderHistory();
    });
    if (filterEnd) filterEnd.addEventListener('change', (e) => {
      state.filter.end = e.target.value || '';
      saveFilter(state.filter);
      renderHistory();
    });

    // v1.4: Filter reset
    const btnFilterReset = document.getElementById('btn-filter-reset');
    if (btnFilterReset) btnFilterReset.addEventListener('click', () => {
      state.filter = { start: '', end: '' };
      saveFilter(state.filter);
      renderHistory();
      toast('Filter direset', 'info');
    });

    // v1.4: Compliance report button
    const btnRep = document.getElementById('btn-compliance-report');
    if (btnRep) btnRep.addEventListener('click', generateComplianceReport);

    // Bind header form
    bindHeaderForm();

    // Modal close on backdrop click
    document.getElementById('modal').addEventListener('click', (e) => {
      if (e.target.id === 'modal') {
        document.getElementById('modal').classList.remove('show');
      }
    });

    // Try to load draft
    const draft = loadDraft();
    if (draft && draft.rows && draft.rows.length) {
      state.header = { ...defaultHeader(), ...draft.header };
      state.rows = migrateRows(draft.rows);
    } else {
      state.rows = defaultRows(state.header.metode);
    }

    populateHeader();
    renderRows();
    populateSettings();

    // Preload logos for PDF (cached after first load)
    preloadLogos();
  }

  /* ============================================================================
   * PETA MODULE (v1.6) - Map + DXF overlay support
   * ========================================================================= */
  const Peta = (() => {
    const LEAFLET_CSS = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css';
    const LEAFLET_JS = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js';
    const MAX_OVERLAYS = 5;
    const MAX_DXF_BYTES = 10 * 1024 * 1024; // 10 MB
    const DEFAULT_CENTER = [-3.754, 103.767]; // Tanjung Enim
    const DEFAULT_ZOOM = 14;
    const COLOR_PALETTE = ['#fde047', '#f97316', '#22c55e', '#60a5fa', '#a855f7', '#f43f5e', '#06b6d4'];

    let map = null;
    let baseLayerSat = null;
    let baseLayerOsm = null;
    let currentBase = 'sat';
    let markersLayer = null;
    let overlays = []; // {id, name, color, opacity, visible, leafletLayer, bounds, data, stats}
    let isLoaded = false;
    let isLoading = false;
    let filterState = { metode: 'all', status: 'all', period: 'all' };
    let onboardDismissed = false;

    /* ---------- Lazy loader ---------- */
    function loadScript(src) {
      return new Promise((resolve, reject) => {
        if (document.querySelector('script[src="' + src + '"]')) return resolve();
        const s = document.createElement('script');
        s.src = src; s.async = true;
        s.onload = resolve; s.onerror = () => reject(new Error('Failed: ' + src));
        document.head.appendChild(s);
      });
    }
    function loadCSS(href) {
      return new Promise((resolve) => {
        if (document.querySelector('link[href="' + href + '"]')) return resolve();
        const l = document.createElement('link');
        l.rel = 'stylesheet'; l.href = href;
        l.onload = resolve; l.onerror = resolve; // don't fail on CSS
        document.head.appendChild(l);
      });
    }

    async function ensureLeaflet() {
      if (window.L) return;
      await loadCSS(LEAFLET_CSS);
      await loadScript(LEAFLET_JS);
    }

    /* ---------- UTM Zone 48S → WGS84 ----------
     * Inverse Transverse Mercator (minimal, enough for Zone 48S Sumatera Selatan).
     * Based on Snyder (1987) "Map Projections — A Working Manual" formulas.
     */
    function utmToLatLng(easting, northing, zone = 48, isSouth = true) {
      const a = 6378137.0;           // WGS84 semi-major axis
      const f = 1 / 298.257223563;   // flattening
      const k0 = 0.9996;
      const e2 = f * (2 - f);
      const ep2 = e2 / (1 - e2);
      const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));

      const x = easting - 500000.0;
      let y = northing;
      if (isSouth) y -= 10000000.0;

      const lon0 = ((zone - 1) * 6 - 180 + 3) * Math.PI / 180;

      const M = y / k0;
      const mu = M / (a * (1 - e2/4 - 3*e2*e2/64 - 5*e2*e2*e2/256));

      const phi1 = mu
        + (3*e1/2 - 27*e1*e1*e1/32) * Math.sin(2*mu)
        + (21*e1*e1/16 - 55*e1*e1*e1*e1/32) * Math.sin(4*mu)
        + (151*e1*e1*e1/96) * Math.sin(6*mu);

      const sinP = Math.sin(phi1);
      const cosP = Math.cos(phi1);
      const tanP = Math.tan(phi1);
      const N1 = a / Math.sqrt(1 - e2 * sinP * sinP);
      const T1 = tanP * tanP;
      const C1 = ep2 * cosP * cosP;
      const R1 = a * (1 - e2) / Math.pow(1 - e2 * sinP * sinP, 1.5);
      const D = x / (N1 * k0);

      const lat = phi1 - (N1 * tanP / R1) * (
        D*D/2
        - (5 + 3*T1 + 10*C1 - 4*C1*C1 - 9*ep2) * D*D*D*D / 24
        + (61 + 90*T1 + 298*C1 + 45*T1*T1 - 252*ep2 - 3*C1*C1) * D*D*D*D*D*D / 720
      );
      const lon = lon0 + (
        D
        - (1 + 2*T1 + C1) * D*D*D / 6
        + (5 - 2*C1 + 28*T1 - 3*C1*C1 + 8*ep2 + 24*T1*T1) * D*D*D*D*D / 120
      ) / cosP;

      return [lat * 180 / Math.PI, lon * 180 / Math.PI];
    }

    /* ---------- Minimal DXF parser ----------
     * Supports LWPOLYLINE, POLYLINE+VERTEX, LINE, TEXT, MTEXT.
     * Returns { polylines: [[{x,y,z},...],...], lines: [...], texts: [...], layers: Set, bounds }
     */
    function parseDXF(text) {
      // Normalize line endings
      const lines = text.split(/\r?\n/).map(s => s.trim());
      // Group codes come in pairs: group code line, then value line
      const pairs = [];
      for (let i = 0; i < lines.length - 1; i += 2) {
        const code = parseInt(lines[i], 10);
        if (isNaN(code)) continue;
        pairs.push([code, lines[i + 1] || '']);
      }

      // Find ENTITIES section
      const result = { polylines: [], lines: [], texts: [], layers: new Set() };
      let inEntities = false;
      let i = 0;
      while (i < pairs.length) {
        const [code, val] = pairs[i];
        if (code === 0 && val === 'SECTION') {
          const next = pairs[i + 1];
          if (next && next[0] === 2 && next[1] === 'ENTITIES') { inEntities = true; i += 2; continue; }
        }
        if (inEntities && code === 0 && val === 'ENDSEC') break;
        if (!inEntities) { i++; continue; }

        if (code === 0) {
          const type = val;
          // Collect entity properties until next entity marker (code 0)
          const props = {};
          let j = i + 1;
          while (j < pairs.length && pairs[j][0] !== 0) {
            const [c, v] = pairs[j];
            if (!(c in props)) props[c] = [];
            props[c].push(v);
            j++;
          }

          const layer = props[8] ? props[8][0] : '0';
          result.layers.add(layer);

          if (type === 'LWPOLYLINE') {
            const xs = (props[10] || []).map(parseFloat);
            const ys = (props[20] || []).map(parseFloat);
            const z = props[38] ? parseFloat(props[38][0]) : 0;
            const closed = props[70] ? (parseInt(props[70][0]) & 1) === 1 : false;
            const pts = [];
            for (let k = 0; k < Math.min(xs.length, ys.length); k++) {
              if (!isNaN(xs[k]) && !isNaN(ys[k])) pts.push({ x: xs[k], y: ys[k], z });
            }
            if (pts.length >= 2) {
              if (closed) pts.push({ ...pts[0] });
              result.polylines.push({ pts, layer, z });
            }
            i = j; continue;
          }

          if (type === 'LINE') {
            const x1 = parseFloat(props[10] && props[10][0]);
            const y1 = parseFloat(props[20] && props[20][0]);
            const x2 = parseFloat(props[11] && props[11][0]);
            const y2 = parseFloat(props[21] && props[21][0]);
            if (!isNaN(x1) && !isNaN(y1) && !isNaN(x2) && !isNaN(y2)) {
              result.lines.push({ x1, y1, x2, y2, layer });
            }
            i = j; continue;
          }

          if (type === 'TEXT' || type === 'MTEXT') {
            const x = parseFloat(props[10] && props[10][0]);
            const y = parseFloat(props[20] && props[20][0]);
            let txt = props[1] ? props[1][0] : '';
            if (type === 'MTEXT') txt = txt.replace(/\\[A-Za-z]+;?/g, '').replace(/[{}]/g, '');
            if (!isNaN(x) && !isNaN(y) && txt) {
              result.texts.push({ x, y, text: txt, layer });
            }
            i = j; continue;
          }

          if (type === 'POLYLINE') {
            // Collect following VERTEX entities until SEQEND
            const pts = [];
            let k = j;
            while (k < pairs.length) {
              if (pairs[k][0] === 0 && pairs[k][1] === 'SEQEND') { k++; break; }
              if (pairs[k][0] === 0 && pairs[k][1] === 'VERTEX') {
                const vp = {};
                let m = k + 1;
                while (m < pairs.length && pairs[m][0] !== 0) {
                  const [c, v] = pairs[m];
                  if (!(c in vp)) vp[c] = v;
                  m++;
                }
                const vx = parseFloat(vp[10]), vy = parseFloat(vp[20]), vz = parseFloat(vp[30]) || 0;
                if (!isNaN(vx) && !isNaN(vy)) pts.push({ x: vx, y: vy, z: vz });
                k = m; continue;
              }
              k++;
            }
            if (pts.length >= 2) {
              result.polylines.push({ pts, layer, z: pts[0].z || 0 });
            }
            i = k; continue;
          }

          i = j; continue;
        }
        i++;
      }

      // Compute bounds
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      const upd = (x, y) => {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      };
      result.polylines.forEach(p => p.pts.forEach(pt => upd(pt.x, pt.y)));
      result.lines.forEach(l => { upd(l.x1, l.y1); upd(l.x2, l.y2); });
      result.texts.forEach(t => upd(t.x, t.y));

      result.bounds = isFinite(minX) ? { minX, minY, maxX, maxY } : null;
      result.stats = {
        polylines: result.polylines.length,
        lines: result.lines.length,
        texts: result.texts.length,
        layerCount: result.layers.size
      };
      return result;
    }

    /* ---------- IndexedDB storage ---------- */
    const DB_NAME = 'cbr-mobile-peta';
    const DB_VERSION = 1;
    function openDB() {
      return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('overlays')) {
            db.createObjectStore('overlays', { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    async function dbSave(obj) {
      const db = await openDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('overlays', 'readwrite');
        tx.objectStore('overlays').put(obj);
        tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
      });
    }
    async function dbLoadAll() {
      const db = await openDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('overlays', 'readonly');
        const req = tx.objectStore('overlays').getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    }
    async function dbDelete(id) {
      const db = await openDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('overlays', 'readwrite');
        tx.objectStore('overlays').delete(id);
        tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
      });
    }

    /* ---------- Map init ---------- */
    function initMap() {
      if (map) return;
      map = L.map('peta-map', { zoomControl: false, attributionControl: true }).setView(DEFAULT_CENTER, DEFAULT_ZOOM);
      L.control.zoom({ position: 'bottomright' }).addTo(map);

      baseLayerSat = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        { maxZoom: 19, attribution: '© Esri' }
      );
      baseLayerOsm = L.tileLayer(
        'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
        { maxZoom: 19, attribution: '© OpenStreetMap' }
      );
      baseLayerSat.addTo(map);

      markersLayer = L.layerGroup().addTo(map);
    }

    function switchBase(type) {
      if (!map) return;
      currentBase = type;
      map.removeLayer(baseLayerSat);
      map.removeLayer(baseLayerOsm);
      (type === 'sat' ? baseLayerSat : baseLayerOsm).addTo(map);
      document.querySelectorAll('#peta-layer-sw button').forEach(b => {
        b.classList.toggle('active', b.dataset.base === type);
      });
    }

    /* ---------- Markers from history ---------- */
    function getLatLngFromHeader(h) {
      if (!h || !h.header) return null;
      if (h.header.coords && h.header.coords.lat && h.header.coords.lng) {
        return [h.header.coords.lat, h.header.coords.lng];
      }
      // Fallback: derive from UTM easting/northing
      const e = parseFloat(h.header.easting);
      const n = parseFloat(h.header.northing);
      if (!isNaN(e) && !isNaN(n) && e > 0 && n > 0) {
        const isSouth = n > 1000000; // UTM southern hemisphere Y is large
        try { return utmToLatLng(e, n, 48, isSouth); } catch (_) { return null; }
      }
      return null;
    }

    function renderMarkers() {
      if (!map || !markersLayer) return;
      markersLayer.clearLayers();
      const history = loadHistory();
      const filtered = history.filter(h => {
        if (!matchesFilter(h)) return false;
        return getLatLngFromHeader(h) !== null;
      });
      let ok = 0, no = 0;
      filtered.forEach((h, idx) => {
        const latLng = getLatLngFromHeader(h);
        if (!latLng) return;
        const isAstm = h.header.metode === 'astm';
        const compliant = h.summary && h.summary.compliant === true;
        const shapeCls = isAstm ? 'square' : 'circle';
        const okCls = compliant ? 'ok' : 'no';
        if (compliant) ok++; else no++;
        const label = (h.header.lokasi || h.header.titik || 'Titik ' + (idx + 1)).substring(0, 14);
        const html = `<div class="cbr-marker">
          <div class="cbr-marker-pin ${shapeCls} ${okCls}">${idx + 1}</div>
          <div class="cbr-marker-lbl">${escapeHtml(label)}</div>
        </div>`;
        const icon = L.divIcon({ html, className: '', iconSize: [60, 50], iconAnchor: [30, 25] });
        const m = L.marker(latLng, { icon });
        const popup = buildPopup(h, idx + 1);
        m.bindPopup(popup, { className: 'cbr-popup-wrap', maxWidth: 260 });
        markersLayer.addLayer(m);
      });
      updateStats(filtered.length, ok, no);
    }

    function buildPopup(h, num) {
      const sum = h.summary || {};
      const metodeLbl = h.header.metode === 'astm' ? 'ASTM D6951' : 'SE Menteri PU';
      const compliant = sum.compliant === true;
      const cbrAvg = sum.cbrAvg != null ? sum.cbrAvg.toFixed(2) : '—';
      const target = h.header.targetCBR || '—';
      return `<div class="cbr-popup">
        <div class="cbr-popup-title">#${num} · ${escapeHtml(h.header.lokasi || 'Titik Uji')}</div>
        <div class="cbr-popup-row"><span>Metode</span><strong>${metodeLbl}</strong></div>
        <div class="cbr-popup-row"><span>CBR Avg</span><strong>${cbrAvg}%</strong></div>
        <div class="cbr-popup-row"><span>Target</span><strong>${target}%</strong></div>
        <div class="cbr-popup-row"><span>Tanggal</span><strong>${(h.header.tanggal || '').substring(0, 10)}</strong></div>
        <span class="cbr-popup-badge ${compliant ? 'ok' : 'no'}">${compliant ? '✓ SESUAI' : '✗ TIDAK SESUAI'}</span>
        <button class="cbr-popup-btn" onclick="window.__openHistoryDetail && window.__openHistoryDetail('${h.id}')">Buka Detail →</button>
      </div>`;
    }

    function matchesFilter(h) {
      if (filterState.metode !== 'all' && h.header.metode !== filterState.metode) return false;
      if (filterState.status === 'sesuai' && !(h.summary && h.summary.compliant)) return false;
      if (filterState.status === 'tidak' && (h.summary && h.summary.compliant)) return false;
      if (filterState.period !== 'all') {
        const days = parseInt(filterState.period);
        const d = new Date(h.header.tanggal);
        const cutoff = new Date(Date.now() - days * 86400000);
        if (d < cutoff) return false;
      }
      return true;
    }

    function updateStats(total, ok, no) {
      document.getElementById('peta-stat-total').textContent = total;
      document.getElementById('peta-stat-ok').textContent = ok;
      document.getElementById('peta-stat-no').textContent = no;
    }

    function escapeHtml(s) {
      return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    /* ---------- Overlay (DXF) handling ---------- */
    async function handleFileUpload(file) {
      if (!file) return;
      if (overlays.length >= MAX_OVERLAYS) {
        toast(`Maksimum ${MAX_OVERLAYS} overlay. Hapus salah satu dulu.`, 'danger');
        return;
      }
      if (file.size > MAX_DXF_BYTES) {
        toast('File terlalu besar (max 10 MB)', 'danger');
        return;
      }
      if (!/\.dxf$/i.test(file.name)) {
        toast('Hanya file .dxf yang didukung', 'danger');
        return;
      }
      toast('Memproses DXF...', 'info', 1500);
      try {
        const text = await file.text();
        const parsed = parseDXF(text);
        if (!parsed.bounds) throw new Error('Tidak ada geometri yang bisa dibaca');
        const inferredSouth = parsed.bounds.minY > 1000000; // UTM southern hemisphere Y
        // Project to LatLng
        const latlngBounds = projectBounds(parsed);
        const id = 'ov_' + Date.now();
        const color = COLOR_PALETTE[overlays.length % COLOR_PALETTE.length];
        const overlayObj = {
          id, name: file.name, size: file.size, color, opacity: 0.8, visible: true,
          data: parsed, bounds: latlngBounds, zone: 48, isSouth: inferredSouth,
          createdAt: Date.now()
        };
        overlays.push(overlayObj);
        await dbSave(sanitizeForDB(overlayObj));
        drawOverlay(overlayObj);
        renderLayersList();
        updateFabBadge();
        updateOverlayChip();
        hideOnboarding();
        // Auto-zoom to extent
        map.fitBounds(latlngBounds, { padding: [40, 40] });
        toast(`${file.name} berhasil ditambahkan`, 'success');
      } catch (err) {
        console.error('DXF parse error:', err);
        toast('Gagal memproses DXF: ' + err.message, 'danger');
      }
    }

    function sanitizeForDB(obj) {
      // Clone without Leaflet instances / Set
      const o = { ...obj };
      delete o.leafletLayer;
      const d = obj.data;
      o.data = {
        polylines: d.polylines,
        lines: d.lines,
        texts: d.texts,
        layers: Array.from(d.layers),
        bounds: d.bounds,
        stats: d.stats
      };
      return o;
    }

    function projectBounds(parsed) {
      const bb = parsed.bounds;
      const isSouth = bb.minY > 1000000;
      const sw = utmToLatLng(bb.minX, bb.minY, 48, isSouth);
      const ne = utmToLatLng(bb.maxX, bb.maxY, 48, isSouth);
      return [sw, ne];
    }

    function drawOverlay(ov) {
      if (ov.leafletLayer) map.removeLayer(ov.leafletLayer);
      const group = L.layerGroup();
      const isSouth = ov.isSouth;
      const zone = ov.zone || 48;
      const style = { color: ov.color, weight: 1.6, opacity: ov.opacity, fill: false };

      // Polylines
      (ov.data.polylines || []).forEach(p => {
        const latlngs = p.pts.map(pt => utmToLatLng(pt.x, pt.y, zone, isSouth));
        L.polyline(latlngs, style).addTo(group);
      });
      // Lines
      (ov.data.lines || []).forEach(ln => {
        const latlngs = [utmToLatLng(ln.x1, ln.y1, zone, isSouth), utmToLatLng(ln.x2, ln.y2, zone, isSouth)];
        L.polyline(latlngs, style).addTo(group);
      });
      // Texts (editable on double click)
      (ov.data.texts || []).forEach((t, idx) => {
        const pos = utmToLatLng(t.x, t.y, zone, isSouth);
        const labelHtml = `<div class="contour-lbl" data-ov="${ov.id}" data-idx="${idx}">${escapeHtml(t.text)}</div>`;
        const icon = L.divIcon({ html: labelHtml, className: '', iconSize: null, iconAnchor: [0, 0] });
        const marker = L.marker(pos, { icon, draggable: true });
        marker.on('dblclick', () => editLabel(ov.id, idx, marker));
        marker.on('dragend', (e) => {
          const newLatLng = e.target.getLatLng();
          // Note: dragging only moves marker visually; original UTM not changed
          // Could add storage of edited position if needed
          const i = overlays.findIndex(o => o.id === ov.id);
          if (i >= 0) {
            if (!overlays[i].data.textEdits) overlays[i].data.textEdits = {};
            overlays[i].data.textEdits[idx] = { lat: newLatLng.lat, lng: newLatLng.lng };
            dbSave(sanitizeForDB(overlays[i])).catch(() => {});
          }
        });
        // Apply stored edit position if present
        if (ov.data.textEdits && ov.data.textEdits[idx]) {
          const e = ov.data.textEdits[idx];
          marker.setLatLng([e.lat, e.lng]);
        }
        marker.addTo(group);
      });

      if (ov.visible) group.addTo(map);
      ov.leafletLayer = group;
    }

    function editLabel(ovId, textIdx, marker) {
      const i = overlays.findIndex(o => o.id === ovId);
      if (i < 0) return;
      const current = overlays[i].data.texts[textIdx].text;
      const newText = prompt('Edit label kontur:', current);
      if (newText === null || newText === current) return;
      overlays[i].data.texts[textIdx].text = newText;
      // Re-render just this marker: easiest is redraw whole overlay
      drawOverlay(overlays[i]);
      dbSave(sanitizeForDB(overlays[i])).catch(() => {});
      toast('Label diperbarui', 'success', 1500);
    }

    function setOpacity(ovId, val) {
      const ov = overlays.find(o => o.id === ovId);
      if (!ov) return;
      ov.opacity = val;
      if (ov.leafletLayer) {
        ov.leafletLayer.eachLayer(l => {
          if (l.setStyle) l.setStyle({ opacity: val });
          if (l.getElement && l.getElement()) {
            const el = l.getElement().querySelector('.contour-lbl');
            if (el) el.style.opacity = val;
          }
        });
      }
      dbSave(sanitizeForDB(ov)).catch(() => {});
    }

    function setColor(ovId, color) {
      const ov = overlays.find(o => o.id === ovId);
      if (!ov) return;
      ov.color = color;
      drawOverlay(ov);
      renderLayersList();
      updateOverlayChip();
      dbSave(sanitizeForDB(ov)).catch(() => {});
    }

    function toggleVisible(ovId) {
      const ov = overlays.find(o => o.id === ovId);
      if (!ov) return;
      ov.visible = !ov.visible;
      if (ov.leafletLayer) {
        if (ov.visible) ov.leafletLayer.addTo(map);
        else map.removeLayer(ov.leafletLayer);
      }
      renderLayersList();
      dbSave(sanitizeForDB(ov)).catch(() => {});
    }

    async function removeOverlay(ovId) {
      if (!confirm('Hapus overlay ini?')) return;
      const i = overlays.findIndex(o => o.id === ovId);
      if (i < 0) return;
      if (overlays[i].leafletLayer) map.removeLayer(overlays[i].leafletLayer);
      await dbDelete(ovId).catch(() => {});
      overlays.splice(i, 1);
      renderLayersList();
      updateFabBadge();
      updateOverlayChip();
      toast('Overlay dihapus', 'info');
    }

    function zoomToOverlay(ovId) {
      const ov = overlays.find(o => o.id === ovId);
      if (!ov || !ov.bounds) return;
      map.fitBounds(ov.bounds, { padding: [40, 40] });
      closeSheet('layers');
    }

    /* ---------- Layer panel UI ---------- */
    function renderLayersList() {
      const list = document.getElementById('layers-list');
      const count = document.getElementById('layers-count');
      count.textContent = `(${overlays.length} / ${MAX_OVERLAYS})`;
      if (overlays.length === 0) {
        list.innerHTML = '<div class="overlay-empty">Belum ada overlay. Upload file DXF untuk mulai.</div>';
        return;
      }
      list.innerHTML = overlays.map(ov => {
        const s = ov.data.stats || { polylines: 0, lines: 0, texts: 0, layerCount: 0 };
        const sizeKB = (ov.size / 1024).toFixed(0);
        const colors = COLOR_PALETTE.map(c => `<div class="overlay-color-dot ${c === ov.color ? 'active' : ''}" style="background:${c}" data-color="${c}" data-ov="${ov.id}"></div>`).join('');
        return `<div class="overlay-card" data-ov="${ov.id}">
          <div class="overlay-card-head">
            <div class="overlay-swatch" style="background:${ov.color}"></div>
            <div class="overlay-name">
              <div class="overlay-name-main">${escapeHtml(ov.name)}</div>
              <div class="overlay-name-sub">${sizeKB} KB · ${s.layerCount} layer</div>
            </div>
            <button class="overlay-toggle ${ov.visible ? 'on' : ''}" data-act="toggle" data-ov="${ov.id}"></button>
          </div>
          <div class="overlay-row">
            <label>Opacity</label>
            <input type="range" class="overlay-opacity" min="0.1" max="1" step="0.05" value="${ov.opacity}" data-ov="${ov.id}">
            <span class="overlay-pct">${Math.round(ov.opacity * 100)}%</span>
          </div>
          <div class="overlay-row">
            <label>Warna</label>
            <div class="overlay-color-picker">${colors}</div>
          </div>
          <div class="overlay-stats">
            <div class="overlay-stat"><span class="overlay-stat-n">${s.polylines}</span><div class="overlay-stat-l">Polyline</div></div>
            <div class="overlay-stat"><span class="overlay-stat-n">${s.lines}</span><div class="overlay-stat-l">Line</div></div>
            <div class="overlay-stat"><span class="overlay-stat-n">${s.texts}</span><div class="overlay-stat-l">Label</div></div>
            <div class="overlay-stat"><span class="overlay-stat-n">${s.layerCount}</span><div class="overlay-stat-l">Layer</div></div>
          </div>
          <div class="overlay-actions">
            <button class="overlay-act-btn" data-act="zoom" data-ov="${ov.id}">⤢ Zoom ke Layer</button>
            <button class="overlay-act-btn danger" data-act="remove" data-ov="${ov.id}">⌫ Hapus</button>
          </div>
        </div>`;
      }).join('');

      // Wire up events
      list.querySelectorAll('.overlay-toggle').forEach(el => el.addEventListener('click', () => toggleVisible(el.dataset.ov)));
      list.querySelectorAll('.overlay-opacity').forEach(el => {
        el.addEventListener('input', (e) => {
          const val = parseFloat(e.target.value);
          setOpacity(el.dataset.ov, val);
          e.target.nextElementSibling.textContent = Math.round(val * 100) + '%';
        });
      });
      list.querySelectorAll('.overlay-color-dot').forEach(el => {
        el.addEventListener('click', () => setColor(el.dataset.ov, el.dataset.color));
      });
      list.querySelectorAll('[data-act="zoom"]').forEach(el => el.addEventListener('click', () => zoomToOverlay(el.dataset.ov)));
      list.querySelectorAll('[data-act="remove"]').forEach(el => el.addEventListener('click', () => removeOverlay(el.dataset.ov)));
    }

    function updateFabBadge() {
      const badge = document.getElementById('peta-fab-layers-badge');
      if (overlays.length > 0) {
        badge.style.display = 'block';
        badge.textContent = overlays.length;
      } else {
        badge.style.display = 'none';
      }
    }

    function updateOverlayChip() {
      const chip = document.getElementById('overlay-chip');
      const txt = document.getElementById('overlay-chip-txt');
      if (overlays.length === 0) { chip.style.display = 'none'; return; }
      const latest = overlays[overlays.length - 1];
      chip.style.display = 'flex';
      txt.innerHTML = `<strong>${escapeHtml(latest.name.substring(0, 22))}</strong> · ${Math.round(latest.opacity * 100)}%`;
    }

    /* ---------- Sheets ---------- */
    function openSheet(kind) {
      document.getElementById(`peta-sheet-${kind}-bg`).classList.add('open');
      document.getElementById(`peta-sheet-${kind}`).classList.add('open');
    }
    function closeSheet(kind) {
      document.getElementById(`peta-sheet-${kind}-bg`).classList.remove('open');
      document.getElementById(`peta-sheet-${kind}`).classList.remove('open');
    }

    /* ---------- Filter ---------- */
    function bindFilter() {
      ['metode', 'status', 'period'].forEach(key => {
        document.querySelectorAll(`#filter-${key} .filter-chip`).forEach(chip => {
          chip.addEventListener('click', () => {
            document.querySelectorAll(`#filter-${key} .filter-chip`).forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            filterState[key] = chip.dataset.val;
            renderMarkers();
          });
        });
      });
    }

    function resetFilter() {
      filterState = { metode: 'all', status: 'all', period: 'all' };
      document.querySelectorAll('.peta-sheet .filter-chip').forEach(c => {
        c.classList.toggle('active', c.dataset.val === 'all');
      });
      renderMarkers();
    }

    /* ---------- GPS ---------- */
    function locateMe() {
      if (!navigator.geolocation) { toast('Geolocation tidak didukung', 'danger'); return; }
      toast('Mencari lokasi...', 'info', 1500);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const { latitude, longitude } = pos.coords;
          map.setView([latitude, longitude], 17);
          L.circleMarker([latitude, longitude], { radius: 8, color: '#60a5fa', fillColor: '#60a5fa', fillOpacity: 0.6, weight: 3 })
            .addTo(map).bindPopup('Lokasi saat ini').openPopup();
        },
        (err) => toast('GPS error: ' + err.message, 'danger'),
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 }
      );
    }

    function fitAll() {
      const history = loadHistory();
      const points = [];
      history.forEach(h => {
        const p = getLatLngFromHeader(h);
        if (p) points.push(p);
      });
      overlays.forEach(o => {
        if (o.bounds) { points.push(o.bounds[0]); points.push(o.bounds[1]); }
      });
      if (points.length === 0) { map.setView(DEFAULT_CENTER, DEFAULT_ZOOM); return; }
      if (points.length === 1) { map.setView(points[0], 17); return; }
      map.fitBounds(L.latLngBounds(points), { padding: [40, 40] });
    }

    /* ---------- Onboarding ---------- */
    function showOnboardingIfNeeded() {
      if (onboardDismissed) return;
      if (overlays.length > 0) return;
      const dismissed = localStorage.getItem('peta-onboard-dismissed');
      if (dismissed === '1') { onboardDismissed = true; return; }
      document.getElementById('peta-onboard').style.display = 'block';
    }
    function hideOnboarding() {
      onboardDismissed = true;
      localStorage.setItem('peta-onboard-dismissed', '1');
      document.getElementById('peta-onboard').style.display = 'none';
    }

    /* ---------- Wire up ---------- */
    function bindEvents() {
      document.getElementById('peta-fab-gps').addEventListener('click', locateMe);
      document.getElementById('peta-fab-filter').addEventListener('click', () => openSheet('filter'));
      document.getElementById('peta-fab-layers').addEventListener('click', () => openSheet('layers'));
      document.getElementById('peta-fab-fit').addEventListener('click', fitAll);

      document.querySelectorAll('#peta-layer-sw button').forEach(b => {
        b.addEventListener('click', () => switchBase(b.dataset.base));
      });

      document.getElementById('peta-sheet-layers-bg').addEventListener('click', () => closeSheet('layers'));
      document.getElementById('peta-sheet-filter-bg').addEventListener('click', () => closeSheet('filter'));
      document.getElementById('peta-filter-reset').addEventListener('click', resetFilter);
      document.getElementById('peta-sheet-upload-btn').addEventListener('click', triggerUpload);

      document.getElementById('peta-onboard-btn').addEventListener('click', triggerUpload);
      document.getElementById('peta-onboard-close').addEventListener('click', hideOnboarding);

      document.getElementById('peta-file-input').addEventListener('change', (e) => {
        const f = e.target.files && e.target.files[0];
        if (f) handleFileUpload(f);
        e.target.value = '';
      });

      document.getElementById('overlay-chip').addEventListener('click', () => openSheet('layers'));

      bindFilter();

      // Expose helper for popup button
      window.__openHistoryDetail = (id) => {
        state.pendingHistoryOpen = id;
        navigateTo('history');
      };
    }

    function triggerUpload() {
      document.getElementById('peta-file-input').click();
    }

    function showControls() {
      ['peta-stats', 'peta-layer-sw', 'peta-fab-gps', 'peta-fab-filter', 'peta-fab-layers', 'peta-fab-fit']
        .forEach(id => { const el = document.getElementById(id); if (el) el.style.display = ''; });
    }

    /* ---------- Open entry point ---------- */
    async function open() {
      if (isLoaded) {
        // Just refresh markers in case new history added
        setTimeout(() => { if (map) { map.invalidateSize(); renderMarkers(); } }, 50);
        return;
      }
      if (isLoading) return;
      isLoading = true;
      try {
        await ensureLeaflet();
        initMap();
        bindEvents();
        showControls();

        // Load stored overlays
        const stored = await dbLoadAll().catch(() => []);
        stored.forEach(o => {
          // Rehydrate: data.layers from Array to Set (not needed since parser uses Set initially; overlays stored as Array OK)
          overlays.push(o);
          drawOverlay(o);
        });
        updateFabBadge();
        updateOverlayChip();
        renderMarkers();
        showOnboardingIfNeeded();

        // Hide loader
        document.getElementById('peta-loader').style.display = 'none';
        isLoaded = true;

        // Invalidate size (Leaflet needs it when container became visible)
        setTimeout(() => map && map.invalidateSize(), 100);
      } catch (err) {
        console.error('Peta load error:', err);
        document.getElementById('peta-loader').innerHTML = `<div style="color:var(--danger);text-align:center;padding:20px">Gagal memuat Leaflet.<br><br>Perlu koneksi internet untuk pertama kali.</div>`;
        toast('Gagal memuat peta: ' + err.message, 'danger');
      } finally {
        isLoading = false;
      }
    }

    return { open };
  })();

  document.addEventListener('DOMContentLoaded', init);
})();
