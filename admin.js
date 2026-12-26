/* =========================================================================
   ExamFlow Pro v3.0 — Dedicated Admin / Invigilator Script (admin.js)
   Uses ExamAPI from api.js (URL kept out of HTML).
   Fixes:
   - Null-safe normalization everywhere (zero "undefined reading 'length'")
   - Edit modals NEVER close on backdrop click / mouse drag while editing marks
   - step="any" + wheel-lock on all numeric marks & negative-marks inputs
   ========================================================================= */

(function () {
  'use strict';

  const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

  const state = {
    adminToken: null,
    adminUser: null,
    activeTab: 'overview',
    activeExamId: null,
    selectedSeries: 'A',
    showAnswerKey: true,
    studentSearch: '',
    studentShiftFilter: 'all',
    data: {
      exams: [],
      questions: [],
      seriesPapers: [],
      students: [],
      attempts: [],
      violations: [],
      branding: { orgName: 'ExamFlow Pro', tagline: 'Online Examination Portal', headerNote: '', footerText: '', logoUrl: '' },
      notice: { enabled: false, title: 'Important Notice', message: '', level: 'info', buttonText: 'Okay, Got It', updatedAt: '' },
      paperPdfs: [],
      homeSlides: [],
      homeCards: []
    }
  };

  const $ = (id) => document.getElementById(id);
  const asArray = (val) => (Array.isArray(val) ? val : []);
  const asSeries = (val) => {
    const arr = asArray(val).map(s => String(s || '').trim().toUpperCase()).filter(Boolean);
    return arr.length ? arr : ['A', 'B', 'C', 'D'];
  };

  function esc(str) {
    return String(str === undefined || str === null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDateTime(iso) {
    if (!iso) return '—';
    try { return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); }
    catch (_) { return String(iso); }
  }

  function todayIso() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function cleanIsoDate(val) {
    if (!val) return '';
    const s = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
      const d = new Date(s);
      if (!isNaN(d.getTime())) {
        const pad = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      }
    }
    return s;
  }

  function cleanIsoTime(val, fallback) {
    if (!val) return fallback || '';
    const s = String(val).trim();
    if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(s)) {
      const p = s.split(':');
      return String(p[0]).padStart(2, '0') + ':' + String(p[1]).padStart(2, '0');
    }
    if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
      const d = new Date(s);
      if (!isNaN(d.getTime())) {
        const pad = (n) => String(n).padStart(2, '0');
        return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
      }
    }
    return s;
  }

  function toast(message, type) {
    const el = document.createElement('div');
    el.className = 'toast ' + (type || 'info');
    el.textContent = message;
    $('toast-container').appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s';
      setTimeout(() => el.remove(), 260);
    }, 3600);
  }

  function showLoading(show, text) {
    $('loading-text').textContent = text || 'Syncing with Google Sheets…';
    $('loading-overlay').classList.toggle('hidden', !show);
  }

  function openModal(opts) {
    const dlg = $('modal-dialog');
    dlg.className = 'modal-dialog' + (opts.size ? ' ' + opts.size : '');
    $('modal-title').textContent = opts.title || 'Modal';
    $('modal-body').innerHTML = opts.bodyHtml || '';
    $('modal-footer').innerHTML = opts.footerHtml || '';
    // Prevent mouse-wheel scroll from accidentally changing marks/negative marks inside modals
    $('modal-body').querySelectorAll('input[type="number"]').forEach(inp => {
      inp.addEventListener('wheel', function () { this.blur(); }, { passive: true });
    });
    $('modal-backdrop').classList.remove('hidden');
  }

  function closeModal() {
    $('modal-backdrop').classList.add('hidden');
  }

  function showView(viewId) {
    ['view-login', 'view-admin'].forEach(id => {
      $(id).classList.toggle('hidden', id !== viewId);
    });
  }

  function openLightbox(src) {
    if (!src) return;
    $('lightbox-img').src = src;
    $('image-lightbox').classList.remove('hidden');
  }

  function downloadCsv(filename, headers, rows) {
    const csvCell = (v) => `"${String(v === undefined || v === null ? '' : v).replace(/"/g, '""')}"`;
    const lines = [headers.map(csvCell).join(',')];
    asArray(rows).forEach(r => lines.push(asArray(r).map(csvCell).join(',')));
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  }

  function fileToCompressedDataUrl(file, maxW, quality) {
    maxW = maxW || 1000; quality = quality || 0.82;
    return new Promise((resolve, reject) => {
      if (!file.type.startsWith('image/')) return reject(new Error('Please select a valid image file.'));
      if (file.size > 5 * 1024 * 1024) return reject(new Error('Image must be smaller than 5 MB.'));
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => resolve(reader.result);
        img.onload = () => {
          let w = img.width, h = img.height;
          if (w > maxW) { h = Math.round((h * maxW) / w); w = maxW; }
          const canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function parseDelimitedText(raw) {
    const text = String(raw || '').replace(/^\uFEFF/, '').trim();
    if (!text) return [];
    const firstLine = text.split(/\r?\n/)[0] || '';
    const delimiter = (firstLine.match(/\t/g) || []).length > (firstLine.match(/,/g) || []).length ? '\t' : ',';
    const rows = [];
    let row = [], field = '', inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i], next = text[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') { field += '"'; i++; }
        else if (ch === '"') inQuotes = false;
        else field += ch;
      } else {
        if (ch === '"') inQuotes = true;
        else if (ch === delimiter) { row.push(field.trim()); field = ''; }
        else if (ch === '\r' && next === '\n') { row.push(field.trim()); if (row.some(Boolean)) rows.push(row); row = []; field = ''; i++; }
        else if (ch === '\n' || ch === '\r') { row.push(field.trim()); if (row.some(Boolean)) rows.push(row); row = []; field = ''; }
        else field += ch;
      }
    }
    row.push(field.trim());
    if (row.some(Boolean)) rows.push(row);
    return rows;
  }

  function parseCorrectIndex(rawVal) {
    const v = String(rawVal || '').trim().toUpperCase();
    const map = { A: 0, B: 1, C: 2, D: 3, '1': 0, '2': 1, '3': 2, '4': 3 };
    if (v in map) return map[v];
    if (v.startsWith('OPT')) {
      const tail = v.replace(/[^ABCD1234]/g, '');
      if (tail in map) return map[tail];
    }
    return -1;
  }

  function api(action, payload) {
    if (!window.ExamAPI) {
      return Promise.reject(new Error('api.js could not be loaded.'));
    }
    return window.ExamAPI.call(action, Object.assign({ token: state.adminToken }, payload || {}));
  }

  // Strictly normalize dashboard payload so NO array is ever undefined
  function normalizeDashboard(raw) {
    const d = raw && typeof raw === 'object' ? raw : {};
    const defBrand = { orgName: 'ExamFlow Pro', tagline: 'Online Examination Portal', headerNote: '', footerText: '', logoUrl: '' };
    const defNotice = { enabled: false, title: 'Important Notice', message: '', level: 'info', buttonText: 'Okay, Got It', updatedAt: '' };
    return {
      exams: asArray(d.exams).map(e => Object.assign({}, e, { seriesLabels: asSeries(e && e.seriesLabels), resultsPublished: Boolean(e && e.resultsPublished) })),
      questions: asArray(d.questions).map(q => Object.assign({}, q, { options: asArray(q && q.options) })),
      seriesPapers: asArray(d.seriesPapers).map(s => Object.assign({}, s, { questionOrder: asArray(s && s.questionOrder) })),
      students: asArray(d.students),
      attempts: asArray(d.attempts),
      violations: asArray(d.violations),
      branding: Object.assign({}, defBrand, d.branding && typeof d.branding === 'object' ? d.branding : {}),
      notice: Object.assign({}, defNotice, d.notice && typeof d.notice === 'object' ? d.notice : {}),
      paperPdfs: asArray(d.paperPdfs),
      homeSlides: asArray(d.homeSlides).sort((a, b) => Number(a.orderIndex || 0) - Number(b.orderIndex || 0)),
      homeCards: asArray(d.homeCards).sort((a, b) => Number(a.orderIndex || 0) - Number(b.orderIndex || 0))
    };
  }

  function applyAdminBranding() {
    const b = state.data.branding || {};
    const name = b.orgName || 'ExamFlow Pro';
    const sub = b.tagline || 'Admin Console';
    if ($('sidebar-brand-name')) $('sidebar-brand-name').textContent = name;
    if ($('sidebar-brand-sub')) $('sidebar-brand-sub').textContent = sub;
    if ($('sidebar-brand-logo')) {
      if (b.logoUrl) {
        $('sidebar-brand-logo').style.background = '#ffffff';
        $('sidebar-brand-logo').innerHTML = `<img src="${esc(b.logoUrl)}" alt="Logo" style="width:100%;height:100%;object-fit:contain;border-radius:7px" />`;
      } else {
        $('sidebar-brand-logo').style.background = '';
        $('sidebar-brand-logo').innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>`;
      }
    }
    const loginName = document.querySelector('#view-login .brand-name');
    const loginSub = document.querySelector('#view-login .brand-sub');
    const loginIcon = document.querySelector('#view-login .brand-icon');
    if (loginName) loginName.textContent = name;
    if (loginSub) loginSub.textContent = b.tagline ? b.tagline + ' — Admin' : 'Admin & Invigilator Console';
    if (loginIcon && b.logoUrl) {
      loginIcon.style.background = '#ffffff';
      loginIcon.innerHTML = `<img src="${esc(b.logoUrl)}" alt="Logo" style="width:100%;height:100%;object-fit:contain;border-radius:10px" />`;
    }
  }

  function getActiveExam() {
    const exams = asArray(state.data.exams);
    if (!state.activeExamId && exams.length) state.activeExamId = exams[0].id;
    return exams.find(e => e.id === state.activeExamId) || null;
  }
  function getExamQuestions(examId) {
    return asArray(state.data.questions).filter(q => q.examId === examId).sort((a, b) => Number(a.orderIndex || 0) - Number(b.orderIndex || 0));
  }
  function getExamStudents(examId) {
    return asArray(state.data.students).filter(s => s.examId === examId)
      .sort((a, b) => String(a.rollNo || '').localeCompare(String(b.rollNo || ''), undefined, { numeric: true }));
  }
  function getExamAttempts(examId) { return asArray(state.data.attempts).filter(a => a.examId === examId); }
  function getExamViolations(examId) {
    return asArray(state.data.violations).filter(v => v.examId === examId)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }
  function computeExamTotalMarks(exam) {
    return getExamQuestions(exam.id).reduce((sum, q) => {
      const m = q.marksOverride !== null && q.marksOverride !== undefined && q.marksOverride !== '' ? Number(q.marksOverride) : Number(exam.defaultMarks || 0);
      return sum + (isNaN(m) ? 0 : m);
    }, 0);
  }

  async function loadAdminData(quiet) {
    if (!quiet) showLoading(true, 'Loading data from Google Sheets…');
    try {
      const raw = await api('getAdminDashboard');
      state.data = normalizeDashboard(raw);
      const exams = state.data.exams;
      if (!state.activeExamId || !exams.some(e => e.id === state.activeExamId)) {
        state.activeExamId = exams.length ? exams[0].id : null;
      }
      const ex = getActiveExam();
      if (ex && !asSeries(ex.seriesLabels).includes(state.selectedSeries)) {
        state.selectedSeries = asSeries(ex.seriesLabels)[0];
      }
      applyAdminBranding();
      renderExamPicker();
      renderActiveTab();
    } catch (e) {
      toast(e.message, 'error');
      if (/unauthorized|session expired/i.test(e.message)) logout();
    } finally {
      if (!quiet) showLoading(false);
    }
  }

  function renderExamPicker() {
    const sel = $('global-exam-select');
    const exams = asArray(state.data.exams);
    if (!exams.length) { sel.innerHTML = '<option value="">No exams created yet</option>'; return; }
    sel.innerHTML = exams.map(e => `<option value="${esc(e.id)}" ${e.id === state.activeExamId ? 'selected' : ''}>${esc(e.examCode)} — ${esc(e.title)}</option>`).join('');
  }

  const TAB_META = {
    overview: ['Overview', 'Examination control center'],
    exams: ['Exams & Settings', 'Configure papers, marks, negative marking, and series sets'],
    questions: ['Question Builder', 'Add, edit, bulk import CSV/Excel questions & attach images'],
    series: ['Series Papers', 'Auto-shuffled question paper sets ready for print & delivery'],
    students: ['Students & Shifts', 'Enroll candidates with post/class & auto 2-shift split when > 13'],
    monitoring: ['Results & Monitor', 'Live status, open Result Portal for students & scoreboards'],
    portal: ['Portal & Notices', 'Edit header/footer, logo, tagline, PDF papers & notification popup'],
    homepage: ['Home Page Builder', 'Manage hero photo slider and custom auto-adjusting cards for index.html'],
    settings: ['Security & Setup', 'Administrator credentials & system info']
  };

  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll('#admin-nav .nav-item').forEach(btn => btn.classList.toggle('active', btn.dataset.tab === tab));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('hidden', p.id !== 'tab-' + tab));
    const meta = TAB_META[tab] || ['Admin', ''];
    $('admin-page-title').textContent = meta[0];
    $('admin-page-subtitle').textContent = meta[1];
    document.querySelector('.sidebar').classList.remove('open');
    renderActiveTab();
  }

  function renderActiveTab() {
    switch (state.activeTab) {
      case 'overview': renderOverviewTab(); break;
      case 'exams': renderExamsTab(); break;
      case 'questions': renderQuestionsTab(); break;
      case 'series': renderSeriesTab(); break;
      case 'students': renderStudentsTab(); break;
      case 'monitoring': renderMonitoringTab(); break;
      case 'portal': renderPortalTab(); break;
      case 'homepage': renderHomePageTab(); break;
      case 'settings': renderSettingsTab(); break;
    }
  }

  // -----------------------------------------------------------------------
  // TAB 1: OVERVIEW
  // -----------------------------------------------------------------------
  function renderOverviewTab() {
    const el = $('tab-overview');
    const exam = getActiveExam();
    const exams = asArray(state.data.exams);
    const students = asArray(state.data.students);
    const attempts = asArray(state.data.attempts);
    const violations = asArray(state.data.violations);

    let activeCardHtml = '';
    if (exam) {
      const qs = getExamQuestions(exam.id);
      const sts = getExamStudents(exam.id);
      const s1 = sts.filter(s => Number(s.shiftNumber) === 1).length;
      const s2 = sts.filter(s => Number(s.shiftNumber) === 2).length;
      const atts = getExamAttempts(exam.id).filter(a => a.status !== 'IN_PROGRESS');
      const avg = atts.length ? (atts.reduce((a, b) => a + Number(b.percentage || 0), 0) / atts.length).toFixed(1) : '—';
      const pct1 = sts.length ? Math.round((s1 / sts.length) * 100) : 100;
      const series = asSeries(exam.seriesLabels);

      activeCardHtml = `
        <div class="card">
          <div class="card-header">
            <div>
              <h3>${esc(exam.title)}</h3>
              <p>Exam ID: <strong>${esc(exam.examCode)}</strong> · ${esc(exam.subject || 'General')} · ${Number(exam.durationMinutes || 0)} min · ${qs.length} questions · ${computeExamTotalMarks(exam)} total marks</p>
            </div>
            <span class="badge ${exam.status === 'PUBLISHED' || exam.status === 'ACTIVE' ? 'badge-success' : 'badge-slate'}">${esc(exam.status || 'DRAFT')}</span>
          </div>
          <div class="card-body">
            <div class="form-grid-3" style="margin-bottom:16px">
              <div class="shift-box">
                <div class="kpi-label">Marking Scheme</div>
                <div style="font-size:16px;font-weight:800;margin-top:4px">+${Number(exam.defaultMarks || 0)} / ${exam.negativeEnabled ? '-' + Number(exam.negativeMarks || 0) : 'No Neg'}</div>
                <span class="form-help">Passing: ${Number(exam.passingPercent || 40)}%</span>
              </div>
              <div class="shift-box">
                <div class="kpi-label">Series Sets</div>
                <div style="font-size:16px;font-weight:800;margin-top:4px">${series.map(s => 'Set ' + esc(s)).join(', ')}</div>
                <span class="form-help">Options shuffle: ${exam.shuffleOptions ? 'Enabled' : 'Disabled'}</span>
              </div>
              <div class="shift-box">
                <div class="kpi-label">Avg Score</div>
                <div style="font-size:16px;font-weight:800;margin-top:4px">${avg}${avg !== '—' ? '%' : ''}</div>
                <span class="form-help">${atts.length} submitted attempt(s)</span>
              </div>
            </div>
            <div class="shift-box">
              <h4>
                <span>Shift Distribution (${sts.length} enrolled)</span>
                ${sts.length > 13 ? '<span class="badge badge-indigo">Auto 2-Shift Active (&gt;13)</span>' : '<span class="badge badge-slate">Single Shift (&le;13)</span>'}
              </h4>
              <div class="shift-bar">
                <div class="shift-bar-1" style="width:${pct1}%"></div>
                <div class="shift-bar-2" style="width:${100 - pct1}%"></div>
              </div>
              <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-top:8px;color:var(--text-secondary)">
                <span><strong>Shift 1:</strong> ${s1} (Date: ${esc(cleanIsoDate(exam.shift1Date) || '—')} · Time: ${esc(cleanIsoTime(exam.shift1Start, '09:00'))}–${esc(cleanIsoTime(exam.shift1End, '11:00'))})</span>
                ${s2 > 0 ? `<span><strong>Shift 2:</strong> ${s2} (Date: ${esc(cleanIsoDate(exam.shift2Date) || '—')} · Time: ${esc(cleanIsoTime(exam.shift2Start, '13:00'))}–${esc(cleanIsoTime(exam.shift2End, '15:00'))})</span>` : '<span>Shift 2 activates at 14+ students</span>'}
              </div>
            </div>
            <div class="section-actions" style="margin-top:16px">
              <button class="btn btn-primary btn-sm" onclick="AdminApp.switchTab('questions')">Edit Questions</button>
              <button class="btn btn-outline btn-sm" onclick="AdminApp.openBulkQuestionModal()">Bulk Import Questions</button>
              <button class="btn btn-outline btn-sm" onclick="AdminApp.switchTab('series')">Preview Series</button>
              <button class="btn btn-outline btn-sm" onclick="AdminApp.switchTab('students')">Manage Students &amp; Shifts</button>
            </div>
          </div>
        </div>`;
    } else {
      activeCardHtml = `<div class="card"><div class="empty-state"><h4>Create your first examination</h4><p>Start by creating an exam with duration, series sets, marks, and negative marking.</p><button class="btn btn-primary" onclick="AdminApp.openExamModal()">+ Create New Exam</button></div></div>`;
    }

    const recentViolations = violations.slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))).slice(0, 5);
    const alertsHtml = recentViolations.length
      ? recentViolations.map(v => `
          <div style="padding:10px 0;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;gap:10px;align-items:flex-start">
            <div>
              <strong style="font-size:13px">${esc(v.studentName)} (${esc(v.rollNo)})</strong>
              <div style="font-size:12px;color:var(--text-secondary)">${esc(v.type)} — ${esc(v.detail)}</div>
              <div style="font-size:11px;color:var(--text-muted)">${formatDateTime(v.createdAt)}</div>
            </div>
            <span class="badge ${Number(v.warningNumber) > 2 ? 'badge-danger' : 'badge-warning'}">W#${Number(v.warningNumber || 0)}</span>
          </div>`).join('')
      : '<p style="color:var(--text-muted);font-size:13px;margin:0">No proctoring violations recorded yet.</p>';

    el.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card"><div class="kpi-label">Total Exams</div><div class="kpi-value">${exams.length}</div><div class="kpi-sub">${exams.filter(e => e.status === 'PUBLISHED' || e.status === 'ACTIVE').length} active / published</div></div>
        <div class="kpi-card"><div class="kpi-label">Enrolled Candidates</div><div class="kpi-value">${students.length}</div><div class="kpi-sub">Synced from Google Sheets</div></div>
        <div class="kpi-card"><div class="kpi-label">Completed Submissions</div><div class="kpi-value">${attempts.filter(a => a.status !== 'IN_PROGRESS').length}</div><div class="kpi-sub">${attempts.filter(a => a.status === 'IN_PROGRESS').length} currently live</div></div>
        <div class="kpi-card"><div class="kpi-label">Proctoring Flags</div><div class="kpi-value" style="color:${violations.length ? 'var(--danger)' : 'var(--success)'}">${violations.length}</div><div class="kpi-sub">Key presses &amp; tab switches</div></div>
      </div>
      <div class="grid-2">${activeCardHtml}<div class="card"><div class="card-header"><div><h3>Recent Proctoring Alerts</h3><p>Latest security events</p></div></div><div class="card-body">${alertsHtml}</div></div></div>`;
  }

  // -----------------------------------------------------------------------
  // TAB 2: EXAMS & SETTINGS
  // -----------------------------------------------------------------------
  function renderExamsTab() {
    const el = $('tab-exams');
    const exams = asArray(state.data.exams);
    if (!exams.length) {
      el.innerHTML = `<div class="card"><div class="empty-state"><h4>No examinations created yet</h4><button class="btn btn-primary" onclick="AdminApp.openExamModal()">+ New Exam</button></div></div>`;
      return;
    }
    const rows = exams.map(e => {
      const qCount = getExamQuestions(e.id).length;
      const sCount = getExamStudents(e.id).length;
      return `
        <tr>
          <td><strong>${esc(e.examCode)}</strong></td>
          <td><div style="font-weight:700">${esc(e.title)}</div><div style="font-size:12px;color:var(--text-muted)">${esc(e.subject || 'General')} · ${Number(e.durationMinutes || 0)} min · Max ${Number(e.maxWarnings || 2)} warnings</div></td>
          <td><span class="badge ${e.status === 'PUBLISHED' || e.status === 'ACTIVE' ? 'badge-success' : e.status === 'CLOSED' ? 'badge-danger' : 'badge-slate'}">${esc(e.status)}</span></td>
          <td class="tabular">+${Number(e.defaultMarks || 0)} / ${e.negativeEnabled ? '-' + Number(e.negativeMarks || 0) : '0'}</td>
          <td>${asSeries(e.seriesLabels).map(s => `<span class="badge badge-indigo">${esc(s)}</span>`).join(' ')}</td>
          <td class="tabular">${qCount} Qs</td>
          <td class="tabular">${sCount} ${sCount > 13 ? '<span class="badge badge-indigo">2 Shifts</span>' : ''}</td>
          <td><div class="section-actions">
            <button class="btn btn-outline btn-xs" onclick="AdminApp.selectAndOpenQuestions('${esc(e.id)}')">Questions</button>
            <button class="btn btn-outline btn-xs" onclick="AdminApp.openExamModal('${esc(e.id)}')">Edit</button>
            <button class="btn btn-danger-outline btn-xs" onclick="AdminApp.deleteExam('${esc(e.id)}')">Delete</button>
          </div></td>
        </tr>`;
    }).join('');
    el.innerHTML = `<div class="card"><div class="card-header"><div><h3>All Examinations</h3><p>Manage exam metadata, series sets, marks, negative marking &amp; proctoring policy.</p></div><button class="btn btn-primary btn-sm" onclick="AdminApp.openExamModal()">+ Create New Exam</button></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Exam ID</th><th>Examination</th><th>Status</th><th>Marking</th><th>Series</th><th>Paper</th><th>Students</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
  }

  function openExamModal(examId) {
    const ex = examId ? asArray(state.data.exams).find(e => e.id === examId) : null;
    const today = todayIso();
    const seriesVal = ex ? asSeries(ex.seriesLabels).join(', ') : 'A, B, C, D';
    openModal({
      title: ex ? `Edit Exam — ${ex.examCode}` : 'Create New Examination',
      size: 'wide',
      bodyHtml: `
        <form id="exam-form">
          <div class="form-grid-2">
            <div class="form-group"><label>Exam Title *</label><input type="text" name="title" required value="${esc(ex ? ex.title : '')}" placeholder="e.g. Semester Final Examination" /></div>
            <div class="form-group"><label>Exam ID / Code *</label><input type="text" name="examCode" required value="${esc(ex ? ex.examCode : 'EXM-' + Math.floor(1000 + Math.random() * 9000))}" style="text-transform:uppercase" /></div>
          </div>
          <div class="form-grid-3">
            <div class="form-group"><label>Subject / Department</label><input type="text" name="subject" value="${esc(ex ? ex.subject : '')}" /></div>
            <div class="form-group"><label>Duration (Minutes)</label><input type="number" name="durationMinutes" min="1" step="1" value="${ex ? Number(ex.durationMinutes || 60) : 60}" required /></div>
            <div class="form-group"><label>Status</label><select name="status">${['DRAFT', 'PUBLISHED', 'ACTIVE', 'CLOSED'].map(st => `<option value="${st}" ${(ex ? ex.status : 'PUBLISHED') === st ? 'selected' : ''}>${st}</option>`).join('')}</select></div>
          </div>
          <div class="form-group"><label>Instructions / Description</label><textarea name="description" rows="2">${esc(ex ? ex.description : '')}</textarea></div>
          <div class="shift-box" style="margin-bottom:14px">
            <h4>Marks &amp; Negative Marking</h4>
            <div class="form-grid-3">
              <div class="form-group" style="margin-bottom:8px"><label>Marks per Question (+)</label><input type="number" name="defaultMarks" step="any" min="0.01" inputmode="decimal" value="${ex ? Number(ex.defaultMarks !== undefined ? ex.defaultMarks : 4) : 4}" required /></div>
              <div class="form-group" style="margin-bottom:8px"><label>Negative Deduction (-)</label><input type="number" name="negativeMarks" step="any" min="0" inputmode="decimal" value="${ex ? Number(ex.negativeMarks !== undefined ? ex.negativeMarks : 1) : 1}" /></div>
              <div class="form-group" style="margin-bottom:8px"><label>Passing Percentage (%)</label><input type="number" name="passingPercent" step="any" min="0" max="100" inputmode="decimal" value="${ex ? Number(ex.passingPercent !== undefined ? ex.passingPercent : 40) : 40}" /></div>
            </div>
            <div style="display:flex;gap:20px;flex-wrap:wrap">
              <label class="checkbox-line"><input type="checkbox" name="negativeEnabled" ${!ex || ex.negativeEnabled ? 'checked' : ''} /> Enable Negative Marking</label>
              <label class="checkbox-line"><input type="checkbox" name="floorZero" ${ex && ex.floorZero ? 'checked' : ''} /> Floor final score at 0</label>
            </div>
          </div>
          <div class="shift-box">
            <h4>Series Shuffling &amp; Proctoring Policy</h4>
            <div class="form-grid-3">
              <div class="form-group" style="margin-bottom:8px"><label>Series Labels</label><input type="text" name="seriesLabels" value="${esc(seriesVal)}" /></div>
              <div class="form-group" style="margin-bottom:8px"><label>Warnings Before Auto-Submit</label><input type="number" name="maxWarnings" min="1" max="10" step="1" value="${ex ? Number(ex.maxWarnings || 2) : 2}" /></div>
              <div class="form-group" style="margin-bottom:8px"><label>&gt;13 Students Split Mode</label><select name="splitMode"><option value="balanced" ${!ex || ex.splitMode === 'balanced' ? 'selected' : ''}>Balanced Split (50/50)</option><option value="fill13" ${ex && ex.splitMode === 'fill13' ? 'selected' : ''}>First 13 in Shift 1, Rest Shift 2</option></select></div>
            </div>
            <div style="display:flex;gap:20px;flex-wrap:wrap">
              <label class="checkbox-line"><input type="checkbox" name="shuffleOptions" ${!ex || ex.shuffleOptions ? 'checked' : ''} /> Shuffle options (A/B/C/D) across series</label>
              <label class="checkbox-line"><input type="checkbox" name="allowShiftBypass" ${ex && ex.allowShiftBypass ? 'checked' : ''} /> Allow shift-window bypass (testing)</label>
              <label class="checkbox-line"><input type="checkbox" name="resultsPublished" ${ex && ex.resultsPublished ? 'checked' : ''} /> Open Result Portal for students</label>
            </div>
          </div>
          <input type="hidden" name="shift1Date" value="${esc(ex ? cleanIsoDate(ex.shift1Date) : today)}" />
          <input type="hidden" name="shift1Start" value="${esc(ex ? cleanIsoTime(ex.shift1Start, '09:00') : '09:00')}" />
          <input type="hidden" name="shift1End" value="${esc(ex ? cleanIsoTime(ex.shift1End, '11:00') : '11:00')}" />
          <input type="hidden" name="shift2Date" value="${esc(ex ? cleanIsoDate(ex.shift2Date) : today)}" />
          <input type="hidden" name="shift2Start" value="${esc(ex ? cleanIsoTime(ex.shift2Start, '13:00') : '13:00')}" />
          <input type="hidden" name="shift2End" value="${esc(ex ? cleanIsoTime(ex.shift2End, '15:00') : '15:00')}" />
        </form>`,
      footerHtml: `<button type="button" class="btn btn-outline" onclick="AdminApp.closeModal()">Cancel</button><button type="button" class="btn btn-primary" id="btn-save-exam">${ex ? 'Update Exam' : 'Create Exam'}</button>`
    });

    $('btn-save-exam').onclick = async () => {
      const f = $('exam-form');
      if (!f.reportValidity()) return;
      const fd = new FormData(f);
      const dm = parseFloat(fd.get('defaultMarks'));
      const nm = parseFloat(fd.get('negativeMarks'));
      const pp = parseFloat(fd.get('passingPercent'));
      showLoading(true, 'Saving examination…');
      try {
        const saved = await api('saveExam', {
          id: ex ? ex.id : undefined,
          title: fd.get('title'),
          examCode: fd.get('examCode'),
          subject: fd.get('subject'),
          description: fd.get('description'),
          status: fd.get('status'),
          durationMinutes: Number(fd.get('durationMinutes') || 60),
          defaultMarks: isNaN(dm) || dm <= 0 ? 1 : dm,
          negativeEnabled: f.elements.negativeEnabled.checked,
          negativeMarks: isNaN(nm) || nm < 0 ? 0 : nm,
          passingPercent: isNaN(pp) ? 40 : pp,
          floorZero: f.elements.floorZero.checked,
          seriesLabels: String(fd.get('seriesLabels') || 'A,B,C,D').split(',').map(s => s.trim()).filter(Boolean),
          shuffleOptions: f.elements.shuffleOptions.checked,
          maxWarnings: Number(fd.get('maxWarnings') || 2),
          splitMode: fd.get('splitMode'),
          allowShiftBypass: f.elements.allowShiftBypass.checked,
          resultsPublished: f.elements.resultsPublished.checked,
          shift1Date: fd.get('shift1Date'), shift1Start: fd.get('shift1Start'), shift1End: fd.get('shift1End'),
          shift2Date: fd.get('shift2Date'), shift2Start: fd.get('shift2Start'), shift2End: fd.get('shift2End')
        });
        if (saved && saved.id) state.activeExamId = saved.id;
        closeModal();
        toast(ex ? 'Exam updated successfully.' : 'Exam created!', 'success');
        await loadAdminData(true);
      } catch (e) { toast(e.message, 'error'); } finally { showLoading(false); }
    };
  }

  // -----------------------------------------------------------------------
  // TAB 3: QUESTION BUILDER (with Bulk Import + Images)
  // -----------------------------------------------------------------------
  function renderQuestionsTab() {
    const el = $('tab-questions');
    const exam = getActiveExam();
    if (!exam) { el.innerHTML = `<div class="card"><div class="empty-state"><h4>Select or create an exam first</h4><button class="btn btn-primary" onclick="AdminApp.openExamModal()">+ New Exam</button></div></div>`; return; }

    const qs = getExamQuestions(exam.id);
    const series = asSeries(exam.seriesLabels);
    const listHtml = qs.length
      ? `<div class="q-list">${qs.map((q, idx) => {
          const marks = q.marksOverride !== null && q.marksOverride !== undefined && q.marksOverride !== '' ? Number(q.marksOverride) : Number(exam.defaultMarks || 0);
          const neg = exam.negativeEnabled ? (q.negativeOverride !== null && q.negativeOverride !== undefined && q.negativeOverride !== '' ? Number(q.negativeOverride) : Number(exam.negativeMarks || 0)) : 0;
          const opts = asArray(q.options);
          return `
            <div class="q-item">
              <div class="q-item-head">
                <div class="section-actions">
                  <span class="q-num-badge">Q${idx + 1}</span>
                  <span class="badge badge-success">+${marks} marks</span>
                  <span class="badge ${neg > 0 ? 'badge-danger' : 'badge-slate'}">${neg > 0 ? '-' + neg + ' neg' : 'No neg'}</span>
                  ${q.imageUrl ? '<span class="badge badge-primary">Has Image</span>' : ''}
                </div>
                <div class="section-actions">
                  <button class="btn btn-ghost btn-xs" ${idx === 0 ? 'disabled' : ''} onclick="AdminApp.moveQuestion('${esc(q.id)}', -1)">↑</button>
                  <button class="btn btn-ghost btn-xs" ${idx === qs.length - 1 ? 'disabled' : ''} onclick="AdminApp.moveQuestion('${esc(q.id)}', 1)">↓</button>
                  <button class="btn btn-outline btn-xs" onclick="AdminApp.openQuestionModal('${esc(q.id)}')">Edit</button>
                  <button class="btn btn-outline btn-xs" onclick="AdminApp.duplicateQuestion('${esc(q.id)}')">Duplicate</button>
                  <button class="btn btn-danger-outline btn-xs" onclick="AdminApp.deleteQuestion('${esc(q.id)}')">Delete</button>
                </div>
              </div>
              <p class="q-text-preview">${esc(q.text)}</p>
              ${q.imageUrl ? `<img class="q-thumb" src="${esc(q.imageUrl)}" alt="Figure" onclick="AdminApp.openLightbox(this.src)" />` : ''}
              <div class="q-options-grid">${opts.map((opt, oi) => `<div class="q-opt ${oi === Number(q.correctIndex) ? 'correct' : ''}"><span class="opt-letter">${LETTERS[oi] || oi + 1}</span><span>${esc(opt)}</span></div>`).join('')}</div>
              ${q.explanation ? `<div style="margin-top:9px;font-size:12px;color:var(--text-muted)"><strong>Note:</strong> ${esc(q.explanation)}</div>` : ''}
            </div>`;
        }).join('')}</div>`
      : `<div class="empty-state"><h4>No questions added yet</h4><p>Add individually with optional images, or use <strong>Bulk Import Questions</strong> for CSV / Excel upload.</p><div class="section-actions" style="justify-content:center"><button class="btn btn-outline" onclick="AdminApp.openBulkQuestionModal()">Bulk Import CSV / Excel</button><button class="btn btn-primary" onclick="AdminApp.openQuestionModal()">+ Add Question</button></div></div>`;

    el.innerHTML = `<div class="card"><div class="card-header"><div><h3>Master Question Paper — ${esc(exam.examCode)}</h3><p>${qs.length} questions · ${computeExamTotalMarks(exam)} total marks · Updates Series ${series.join(', ')} automatically</p></div><div class="section-actions"><button class="btn btn-outline btn-sm" onclick="AdminApp.switchTab('series')">Preview Series</button><button class="btn btn-outline btn-sm" onclick="AdminApp.openBulkQuestionModal()">Bulk Import Questions</button><button class="btn btn-primary btn-sm" onclick="AdminApp.openQuestionModal()">+ Add Question</button></div></div><div class="card-body">${listHtml}</div></div>`;
  }

  function openQuestionModal(questionId) {
    const exam = getActiveExam(); if (!exam) return;
    const q = questionId ? asArray(state.data.questions).find(x => x.id === questionId) : null;
    const opts = q ? asArray(q.options) : ['', '', '', ''];
    let pendingImageUrl = q ? (q.imageUrl || '') : '';

    openModal({
      title: q ? 'Edit Question' : 'Add New Question',
      size: 'wide',
      bodyHtml: `
        <form id="q-form">
          <div class="form-group"><label>Question Text *</label><textarea name="text" required rows="3">${esc(q ? q.text : '')}</textarea></div>
          <div class="form-group">
            <label>Optional Image / Diagram</label>
            <div class="img-upload-box">
              <div class="form-grid-2">
                <div><label style="font-size:11.5px">Upload Image File (PNG/JPG)</label><input type="file" id="q-image-file" accept="image/*" /></div>
                <div><label style="font-size:11.5px">Or Paste Image URL</label><input type="url" id="q-image-url" value="${esc(pendingImageUrl.startsWith('data:') ? '' : pendingImageUrl)}" placeholder="https://..." /></div>
              </div>
              <div id="q-image-preview" class="img-preview-wrap ${pendingImageUrl ? '' : 'hidden'}">
                <img id="q-image-preview-el" src="${esc(pendingImageUrl)}" alt="Preview" />
                <div><div style="font-size:12px;color:var(--text-secondary);margin-bottom:6px">Image preview</div><button type="button" class="btn btn-danger-outline btn-xs" id="btn-remove-q-img">Remove</button></div>
              </div>
            </div>
          </div>
          <div class="form-group">
            <label>Answer Options (Select correct answer) *</label>
            <div style="display:grid;gap:9px">
              ${[0, 1, 2, 3].map(i => `<div style="display:flex;align-items:center;gap:10px"><label style="display:flex;align-items:center;gap:6px;margin:0;cursor:pointer;font-weight:700;min-width:56px"><input type="radio" name="correctIndex" value="${i}" ${(q ? Number(q.correctIndex) : 0) === i ? 'checked' : ''} style="width:16px;height:16px;accent-color:var(--success)" /> ${LETTERS[i]}</label><input type="text" name="opt_${i}" required value="${esc(opts[i] || '')}" placeholder="Option ${LETTERS[i]}" /></div>`).join('')}
            </div>
          </div>
          <div class="form-grid-2">
            <div class="form-group"><label>Marks Override (blank = +${Number(exam.defaultMarks || 0)})</label><input type="number" name="marksOverride" step="any" min="0" inputmode="decimal" value="${q && q.marksOverride !== null && q.marksOverride !== undefined ? q.marksOverride : ''}" /></div>
            <div class="form-group"><label>Negative Override (blank = -${exam.negativeEnabled ? Number(exam.negativeMarks || 0) : 0})</label><input type="number" name="negativeOverride" step="any" min="0" inputmode="decimal" value="${q && q.negativeOverride !== null && q.negativeOverride !== undefined ? q.negativeOverride : ''}" /></div>
          </div>
          <div class="form-group" style="margin-bottom:0"><label>Explanation (Admin only)</label><input type="text" name="explanation" value="${esc(q ? q.explanation : '')}" /></div>
        </form>`,
      footerHtml: `<button type="button" class="btn btn-outline" onclick="AdminApp.closeModal()">Cancel</button><button type="button" class="btn btn-primary" id="btn-save-q">${q ? 'Save Changes' : 'Add Question'}</button>`
    });

    const updateImgPreview = (src) => {
      pendingImageUrl = src || '';
      $('q-image-preview').classList.toggle('hidden', !pendingImageUrl);
      if (pendingImageUrl) $('q-image-preview-el').src = pendingImageUrl;
    };
    $('q-image-file').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { updateImgPreview(await fileToCompressedDataUrl(f)); $('q-image-url').value = ''; toast('Image compressed & ready.', 'success'); }
      catch (err) { toast(err.message, 'error'); }
    };
    $('q-image-url').oninput = (e) => { if (e.target.value.trim()) updateImgPreview(e.target.value.trim()); };
    $('btn-remove-q-img').onclick = () => { $('q-image-file').value = ''; $('q-image-url').value = ''; updateImgPreview(''); };

    $('btn-save-q').onclick = async () => {
      const f = $('q-form'); if (!f.reportValidity()) return;
      const fd = new FormData(f);
      const moRaw = String(fd.get('marksOverride') || '').trim();
      const noRaw = String(fd.get('negativeOverride') || '').trim();
      showLoading(true, 'Saving question…');
      try {
        await api('saveQuestion', {
          id: q ? q.id : undefined, examId: exam.id, text: fd.get('text'), imageUrl: pendingImageUrl,
          options: [0, 1, 2, 3].map(i => fd.get('opt_' + i)), correctIndex: Number(fd.get('correctIndex')),
          marksOverride: moRaw === '' ? null : parseFloat(moRaw),
          negativeOverride: noRaw === '' ? null : parseFloat(noRaw),
          explanation: fd.get('explanation')
        });
        closeModal(); toast('Question saved & series refreshed.', 'success'); await loadAdminData(true);
      } catch (err) { toast(err.message, 'error'); } finally { showLoading(false); }
    };
  }

  function openBulkQuestionModal() {
    const exam = getActiveExam();
    if (!exam) return toast('Select or create an exam first.', 'warning');
    let parsedValid = [];
    const series = asSeries(exam.seriesLabels);
    openModal({
      title: `Bulk Import Questions — ${exam.examCode}`,
      size: 'wide',
      bodyHtml: `
        <p style="margin-top:0;font-size:13px;color:var(--text-secondary)">Upload a <strong>CSV/TSV file</strong> or paste directly from <strong>Excel / Google Sheets</strong>. Valid rows save in one batch and auto-shuffle into Series ${series.join(', ')}.</p>
        <div class="form-alert info" style="font-size:12px;margin-bottom:12px"><strong>Columns:</strong> <code>Question, Option A, Option B, Option C, Option D, Correct (A/B/C/D or 1-4), Marks (opt), Negative (opt), Image URL (opt), Explanation (opt)</code></div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px">
          <div style="display:flex;gap:10px">
            <label class="btn btn-outline btn-sm" style="margin:0;cursor:pointer">Upload CSV / TSV File<input type="file" id="bulk-q-file" accept=".csv,.tsv,.txt" style="display:none" /></label>
            <button type="button" class="btn btn-ghost btn-sm" id="btn-dl-q-template">Download Sample CSV</button>
          </div>
          <span id="bulk-q-summary" class="badge badge-slate">0 rows ready</span>
        </div>
        <div class="form-group" style="margin-bottom:8px"><textarea id="bulk-q-text" rows="6" placeholder="Paste CSV or Excel rows here…"></textarea></div>
        <div id="bulk-q-preview" class="bulk-preview-wrap hidden"></div>`,
      footerHtml: `<button type="button" class="btn btn-outline" onclick="AdminApp.closeModal()">Cancel</button><button type="button" class="btn btn-primary" id="btn-import-bulk-q" disabled>Import Questions</button>`
    });

    function refreshPreview() {
      const rows = parseDelimitedText($('bulk-q-text').value);
      parsedValid = [];
      if (!rows.length) {
        $('bulk-q-preview').classList.add('hidden');
        $('bulk-q-summary').className = 'badge badge-slate'; $('bulk-q-summary').textContent = '0 rows ready';
        $('btn-import-bulk-q').disabled = true; $('btn-import-bulk-q').textContent = 'Import Questions';
        return;
      }
      let startIdx = 0;
      if (String(rows[0][0] || '').toLowerCase().includes('question') && String(rows[0][1] || '').toLowerCase().includes('opt')) startIdx = 1;
      const previewRows = []; let errCount = 0;
      for (let i = startIdx; i < rows.length; i++) {
        const r = asArray(rows[i]);
        const text = String(r[0] || '').trim();
        const options = [r[1] || '', r[2] || '', r[3] || '', r[4] || ''].map(x => String(x).trim());
        const correctIdx = parseCorrectIndex(r[5]);
        const marksOverride = r[6] !== undefined && String(r[6]).trim() !== '' ? parseFloat(r[6]) : null;
        const negativeOverride = r[7] !== undefined && String(r[7]).trim() !== '' ? parseFloat(r[7]) : null;
        const imageUrl = String(r[8] || '').trim();
        const explanation = String(r[9] || '').trim();
        let err = '';
        if (!text) err = 'Missing question text';
        else if (options.filter(Boolean).length < 2) err = 'Need at least 2 options';
        else if (correctIdx < 0 || !options[correctIdx]) err = `Invalid correct key "${r[5] || ''}"`;
        if (err) {
          errCount++;
          previewRows.push(`<tr class="bulk-row-err"><td>${i + 1}</td><td>${esc(text || '(blank)')}</td><td colspan="3"><strong>Error:</strong> ${esc(err)}</td></tr>`);
        } else {
          parsedValid.push({ text, options, correctIndex: correctIdx, marksOverride: marksOverride !== null && !isNaN(marksOverride) ? marksOverride : null, negativeOverride: negativeOverride !== null && !isNaN(negativeOverride) ? negativeOverride : null, imageUrl, explanation });
          previewRows.push(`<tr><td>${i + 1}</td><td style="max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(text)}</td><td><span class="badge badge-success">${LETTERS[correctIdx]}</span></td><td class="tabular">${marksOverride !== null && !isNaN(marksOverride) ? '+' + marksOverride : 'def'} / ${negativeOverride !== null && !isNaN(negativeOverride) ? '-' + negativeOverride : 'def'}</td><td>${imageUrl ? '<span class="badge badge-primary">Img</span>' : '—'}</td></tr>`);
        }
      }
      $('bulk-q-summary').className = errCount ? 'badge badge-warning' : 'badge badge-success';
      $('bulk-q-summary').textContent = `${parsedValid.length} valid${errCount ? ` · ${errCount} error(s)` : ''}`;
      $('btn-import-bulk-q').disabled = parsedValid.length === 0;
      $('btn-import-bulk-q').textContent = `Import ${parsedValid.length} Question${parsedValid.length === 1 ? '' : 's'}`;
      $('bulk-q-preview').classList.remove('hidden');
      $('bulk-q-preview').innerHTML = `<table class="data-table"><thead><tr><th>#</th><th>Question Preview</th><th>Ans</th><th>Marks</th><th>Media</th></tr></thead><tbody>${previewRows.join('')}</tbody></table>`;
    }

    $('bulk-q-text').oninput = refreshPreview;
    $('bulk-q-file').onchange = (e) => { const f = e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => { $('bulk-q-text').value = String(r.result || ''); refreshPreview(); }; r.readAsText(f); };
    $('btn-dl-q-template').onclick = () => downloadCsv('questions_template.csv', ['Question', 'Option A', 'Option B', 'Option C', 'Option D', 'Correct', 'Marks', 'Negative', 'Image URL', 'Explanation'], [['What is the time complexity of Binary Search?', 'O(1)', 'O(n)', 'O(log n)', 'O(n log n)', 'C', '4', '1', '', 'Halves search space'], ['Which protocol is connection-oriented?', 'UDP', 'TCP', 'ICMP', 'ARP', 'B', '', '', '', '3-way handshake']]);
    $('btn-import-bulk-q').onclick = async () => {
      if (!parsedValid.length) return;
      showLoading(true, `Importing ${parsedValid.length} questions…`);
      try {
        const res = await api('bulkAddQuestions', { examId: exam.id, questions: parsedValid });
        closeModal(); toast(`Imported ${res.added || parsedValid.length} questions & refreshed all series!`, 'success'); await loadAdminData(true);
      } catch (err) { toast(err.message, 'error'); } finally { showLoading(false); }
    };
  }

  // -----------------------------------------------------------------------
  // TAB 4: SERIES PAPERS
  // -----------------------------------------------------------------------
  function renderSeriesTab() {
    const el = $('tab-series'); const exam = getActiveExam();
    if (!exam) { el.innerHTML = `<div class="card"><div class="empty-state"><h4>No active exam selected</h4></div></div>`; return; }
    const qs = getExamQuestions(exam.id);
    if (!qs.length) { el.innerHTML = `<div class="card"><div class="empty-state"><h4>No questions to shuffle yet</h4><button class="btn btn-primary" onclick="AdminApp.switchTab('questions')">Go to Question Builder</button></div></div>`; return; }
    const series = asSeries(exam.seriesLabels);
    if (!series.includes(state.selectedSeries)) state.selectedSeries = series[0];
    const qMap = {}; qs.forEach(q => qMap[q.id] = q);
    const seriesObj = asArray(state.data.seriesPapers).find(s => s.examId === exam.id && s.seriesCode === state.selectedSeries);
    const order = seriesObj && asArray(seriesObj.questionOrder).length ? asArray(seriesObj.questionOrder) : qs.map(q => ({ questionId: q.id, optionOrder: asArray(q.options).map((_, i) => i) }));
    const paperItemsHtml = order.map((entry, idx) => {
      const q = qMap[entry.questionId]; if (!q) return '';
      const qOpts = asArray(q.options);
      const optOrder = asArray(entry.optionOrder).length ? asArray(entry.optionOrder) : qOpts.map((_, i) => i);
      const marks = q.marksOverride !== null && q.marksOverride !== undefined && q.marksOverride !== '' ? Number(q.marksOverride) : Number(exam.defaultMarks || 0);
      const neg = exam.negativeEnabled ? (q.negativeOverride !== null && q.negativeOverride !== undefined && q.negativeOverride !== '' ? Number(q.negativeOverride) : Number(exam.negativeMarks || 0)) : 0;
      const mappedOpts = optOrder.map(origIdx => ({ origIdx, text: qOpts[origIdx] }));
      const correctDisplayIdx = mappedOpts.findIndex(o => Number(o.origIdx) === Number(q.correctIndex));
      return `<div class="paper-q"><div class="paper-q-title"><span>Q${idx + 1}. ${esc(q.text)}</span><span style="white-space:nowrap;font-size:12px;color:var(--text-muted)">[+${marks}${neg > 0 ? ' / -' + neg : ''}]</span></div>${q.imageUrl ? `<img src="${esc(q.imageUrl)}" alt="Figure" />` : ''}<div class="paper-opts">${mappedOpts.map((o, oi) => `<div class="${state.showAnswerKey && oi === correctDisplayIdx ? 'paper-opt-key' : ''}"><strong>(${LETTERS[oi] || oi + 1})</strong> ${esc(o.text)} ${state.showAnswerKey && oi === correctDisplayIdx ? '✓' : ''}</div>`).join('')}</div></div>`;
    }).join('');
    const b = state.data.branding || {};
    const brandHeaderHtml = `
      <div class="paper-brand-bar">
        ${b.logoUrl ? `<img class="paper-brand-logo" src="${esc(b.logoUrl)}" alt="Logo" />` : ''}
        <div>
          <div class="paper-brand-org">${esc(b.orgName || 'ExamFlow Pro')}</div>
          ${b.tagline ? `<div class="paper-brand-tag">${esc(b.tagline)}</div>` : ''}
          ${b.headerNote ? `<div class="paper-brand-note">${esc(b.headerNote)}</div>` : ''}
        </div>
      </div>`;
    el.innerHTML = `
      <div class="card no-print" style="margin-bottom:18px"><div class="card-body" style="display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap">
        <div class="series-switcher"><span style="font-size:12.5px;font-weight:700;color:var(--text-muted);margin-right:4px">SERIES:</span>${series.map(code => `<button type="button" class="series-pill ${state.selectedSeries === code ? 'active' : ''}" onclick="AdminApp.selectSeries('${esc(code)}')">Series ${esc(code)}</button>`).join('')}</div>
        <div class="section-actions"><label class="checkbox-line" style="font-size:12.5px;margin-right:6px"><input type="checkbox" ${state.showAnswerKey ? 'checked' : ''} onchange="AdminApp.toggleAnswerKey(this.checked)" /> Show Answer Key</label><button class="btn btn-outline btn-sm" onclick="AdminApp.reshuffleSeries()">↻ Re-Shuffle All</button><button class="btn btn-primary btn-sm" onclick="AdminApp.downloadSeriesPdf()">Download PDF (Series ${esc(state.selectedSeries)})</button></div>
      </div></div>
      <div class="paper-sheet" id="active-series-paper">${brandHeaderHtml}<div class="paper-header"><h2>${esc(exam.title)}</h2><div style="margin-top:6px;font-size:14px;font-weight:700;color:var(--primary)">QUESTION BOOKLET — SERIES ${esc(state.selectedSeries)} ${state.showAnswerKey ? '(WITH ANSWER KEY)' : '(CANDIDATE COPY)'}</div><div class="paper-meta"><span>Exam ID: ${esc(exam.examCode)}</span><span>Duration: ${Number(exam.durationMinutes || 0)} min</span><span>Total Marks: ${computeExamTotalMarks(exam)}</span><span>Negative: ${exam.negativeEnabled ? '-' + Number(exam.negativeMarks || 0) : 'None'}</span></div></div>${paperItemsHtml}${b.footerText ? `<div class="paper-footer">${esc(b.footerText)}</div>` : ''}</div>`;
  }

  function downloadSeriesPdf() {
    const exam = getActiveExam();
    const sheet = $('active-series-paper');
    if (!exam || !sheet) return toast('No question paper available to download.', 'warning');
    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) { window.print(); return; }
    const docTitle = `${exam.examCode}_Series_${state.selectedSeries}${state.showAnswerKey ? '_AnswerKey' : ''}`;
    win.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${esc(docTitle)}</title>
      <style>
        body{font-family:Inter,Arial,sans-serif;color:#0f172a;margin:28px 36px;font-size:13px;line-height:1.5}
        .paper-brand-bar{display:flex;align-items:center;justify-content:center;gap:14px;text-align:center;margin-bottom:10px}
        .paper-brand-logo{height:54px;max-width:120px;object-fit:contain}
        .paper-brand-org{font-size:19px;font-weight:800;color:#0f172a}
        .paper-brand-tag{font-size:12px;color:#475569;font-weight:600}
        .paper-brand-note{font-size:11px;color:#64748b;margin-top:2px}
        .paper-header{text-align:center;border-bottom:2px solid #0f172a;padding-bottom:12px;margin-bottom:18px}
        .paper-header h2{margin:0;font-size:18px}
        .paper-meta{display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-top:10px;font-size:12px;font-weight:600;color:#334155}
        .paper-q{padding:10px 0;border-bottom:1px solid #e2e8f0;page-break-inside:avoid;break-inside:avoid}
        .paper-q-title{display:flex;justify-content:space-between;gap:10px;font-weight:600;margin-bottom:6px}
        .paper-q img{max-width:280px;max-height:180px;border:1px solid #cbd5e1;border-radius:6px;margin:6px 0;display:block}
        .paper-opts{display:grid;grid-template-columns:1fr 1fr;gap:5px 18px;padding-left:14px;font-size:12.5px}
        .paper-opt-key{color:#047857;font-weight:700}
        .paper-footer{margin-top:22px;padding-top:10px;border-top:1px solid #cbd5e1;text-align:center;font-size:11px;color:#64748b}
        .pdf-tip{background:#eff6ff;border:1px solid #bfdbfe;color:#1e40af;padding:10px 14px;border-radius:8px;margin-bottom:16px;font-size:12.5px;display:flex;justify-content:space-between;align-items:center}
        @media print{.pdf-tip{display:none!important} body{margin:10mm 12mm}}
      </style></head><body>
      <div class="pdf-tip"><span>Choose <strong>"Save as PDF"</strong> in the print dialog to download this booklet.</span><button onclick="window.print()" style="padding:6px 14px;border:none;border-radius:6px;background:#1e40af;color:#fff;font-weight:700;cursor:pointer">Save as PDF</button></div>
      ${sheet.innerHTML}
      <script>window.onload=function(){setTimeout(function(){window.print();},350);};<\/script>
      </body></html>`);
    win.document.close();
  }

  // -----------------------------------------------------------------------
  // TAB 5: STUDENTS & SHIFTS
  // -----------------------------------------------------------------------
  function renderStudentsTab() {
    const el = $('tab-students'); const exam = getActiveExam();
    if (!exam) { el.innerHTML = `<div class="card"><div class="empty-state"><h4>No active exam selected</h4></div></div>`; return; }
    const allStudents = getExamStudents(exam.id);
    const s1Count = allStudents.filter(s => Number(s.shiftNumber) === 1).length;
    const s2Count = allStudents.filter(s => Number(s.shiftNumber) === 2).length;
    const splitActive = allStudents.length > 13;
    const series = asSeries(exam.seriesLabels);
    const search = state.studentSearch.trim().toLowerCase();
    const filtered = allStudents.filter(s => (state.studentShiftFilter === 'all' || String(s.shiftNumber) === state.studentShiftFilter) && (!search || `${s.rollNo} ${s.name} ${s.postOrClass} ${s.email}`.toLowerCase().includes(search)));
    const rowsHtml = filtered.length ? filtered.map(s => {
      const att = asArray(state.data.attempts).find(a => a.examId === exam.id && a.studentId === s.id);
      const statusBadge = !att ? '<span class="badge badge-slate">Not Started</span>' : att.status === 'IN_PROGRESS' ? '<span class="badge badge-primary">Live Now</span>' : att.status === 'AUTO_SUBMITTED' ? '<span class="badge badge-danger">Auto-Submitted</span>' : '<span class="badge badge-success">Submitted</span>';
      return `<tr><td><strong>${esc(s.rollNo)}</strong></td><td><div style="font-weight:600">${esc(s.name)}</div><div style="font-size:11.5px;color:var(--text-muted)">${esc(s.email || '—')}</div></td><td>${esc(s.postOrClass || '—')}</td><td><code style="background:#f1f5f9;padding:2px 7px;border-radius:5px;font-weight:700">${esc(s.accessPin)}</code></td><td><select class="inline-select" onchange="AdminApp.updateStudentAssignment('${esc(s.id)}', 'shift', this.value)"><option value="1" ${Number(s.shiftNumber) === 1 ? 'selected' : ''}>Shift 1</option><option value="2" ${Number(s.shiftNumber) === 2 ? 'selected' : ''}>Shift 2</option></select>${s.shiftManual ? '<span class="badge badge-warning" style="margin-left:4px">Manual</span>' : ''}</td><td><select class="inline-select" onchange="AdminApp.updateStudentAssignment('${esc(s.id)}', 'series', this.value)">${series.map(code => `<option value="${esc(code)}" ${s.seriesCode === code ? 'selected' : ''}>Set ${esc(code)}</option>`).join('')}</select></td><td>${statusBadge}</td><td class="no-print"><button class="btn btn-danger-outline btn-xs" onclick="AdminApp.deleteStudent('${esc(s.id)}')">Remove</button></td></tr>`;
    }).join('') : `<tr><td colspan="8" style="text-align:center;padding:28px;color:var(--text-muted)">No students enrolled yet.</td></tr>`;

    el.innerHTML = `
      <div class="shift-banner ${splitActive ? 'split-active' : ''}">
        <div><strong style="font-size:14.5px;color:${splitActive ? 'var(--indigo)' : 'var(--primary)'}">${splitActive ? `Auto 2-Shift Division Active — ${allStudents.length} Students (&gt; 13)` : `Single Shift Mode — ${allStudents.length} Students (Splits at 14+)`}</strong><div style="font-size:12.5px;color:var(--text-secondary);margin-top:2px">Shift 1: <strong>${s1Count}</strong> · Shift 2: <strong>${s2Count}</strong> · Mode: <strong>${exam.splitMode === 'fill13' ? 'First 13 / Rest' : 'Balanced 50/50'}</strong></div></div>
        <div class="section-actions no-print"><button class="btn btn-outline btn-sm" onclick="AdminApp.recalculateShifts()">Auto-Rebalance</button><button class="btn btn-outline btn-sm" onclick="AdminApp.exportStudentsCsv()">Export Roster CSV</button></div>
      </div>
      <div class="card no-print" style="margin-bottom:18px"><div class="card-header"><div><h3>Shift Timings &amp; Division Rules</h3><p>Edit Shift 1 and Shift 2 date &amp; time windows</p></div><button type="button" class="btn btn-primary btn-sm" id="btn-save-shifts">Save Shift Timings</button></div><div class="card-body"><form id="shift-form"><div class="grid-even-2" style="margin-bottom:14px"><div class="shift-box"><h4><span>Shift 1 Timing</span><span class="badge badge-primary">${s1Count} Students</span></h4><div class="form-grid-3"><div class="form-group" style="margin:0"><label>Date</label><input type="date" name="shift1Date" value="${esc(cleanIsoDate(exam.shift1Date))}" /></div><div class="form-group" style="margin:0"><label>Start</label><input type="time" name="shift1Start" value="${esc(cleanIsoTime(exam.shift1Start, '09:00'))}" /></div><div class="form-group" style="margin:0"><label>End</label><input type="time" name="shift1End" value="${esc(cleanIsoTime(exam.shift1End, '11:00'))}" /></div></div></div><div class="shift-box" style="${splitActive ? 'border-color:var(--indigo);background:#f5f7ff' : ''}"><h4><span>Shift 2 Timing ${splitActive ? '' : '(Standby)'}</span><span class="badge ${splitActive ? 'badge-indigo' : 'badge-slate'}">${s2Count} Students</span></h4><div class="form-grid-3"><div class="form-group" style="margin:0"><label>Date</label><input type="date" name="shift2Date" value="${esc(cleanIsoDate(exam.shift2Date))}" /></div><div class="form-group" style="margin:0"><label>Start</label><input type="time" name="shift2Start" value="${esc(cleanIsoTime(exam.shift2Start, '13:00'))}" /></div><div class="form-group" style="margin:0"><label>End</label><input type="time" name="shift2End" value="${esc(cleanIsoTime(exam.shift2End, '15:00'))}" /></div></div></div></div><div style="display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap"><div style="display:flex;align-items:center;gap:12px"><label style="font-size:12.5px;font-weight:700;color:var(--text-secondary)">When &gt; 13 students:</label><select name="splitMode" style="width:auto"><option value="balanced" ${exam.splitMode === 'balanced' ? 'selected' : ''}>Balanced Split (50/50)</option><option value="fill13" ${exam.splitMode === 'fill13' ? 'selected' : ''}>First 13 in Shift 1</option></select></div><label class="checkbox-line"><input type="checkbox" name="allowShiftBypass" ${exam.allowShiftBypass ? 'checked' : ''} /> Bypass shift time-window lock (testing)</label></div></form></div></div>
      <div class="card"><div class="card-header"><div><h3>Enrolled Candidates (${allStudents.length})</h3><p>Candidates enter <strong>Roll Number</strong> only — Exam ID <strong>${esc(exam.examCode)}</strong> loads automatically</p></div><div class="section-actions no-print"><input type="text" placeholder="Search roll, name, class…" value="${esc(state.studentSearch)}" oninput="AdminApp.setStudentSearch(this.value)" style="width:190px;padding:6px 10px" /><select style="width:auto;padding:6px 10px" onchange="AdminApp.setShiftFilter(this.value)"><option value="all" ${state.studentShiftFilter === 'all' ? 'selected' : ''}>All Shifts</option><option value="1" ${state.studentShiftFilter === '1' ? 'selected' : ''}>Shift 1</option><option value="2" ${state.studentShiftFilter === '2' ? 'selected' : ''}>Shift 2</option></select><button class="btn btn-outline btn-sm" onclick="AdminApp.openBulkStudentModal()">Bulk Import</button><button class="btn btn-primary btn-sm" onclick="AdminApp.openAddStudentModal()">+ Add Student</button></div></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Roll No</th><th>Candidate Name</th><th>Post / Class</th><th>Access PIN</th><th>Shift</th><th>Series</th><th>Status</th><th class="no-print">Action</th></tr></thead><tbody>${rowsHtml}</tbody></table></div></div>`;

    $('btn-save-shifts').onclick = async () => {
      const f = $('shift-form'); const fd = new FormData(f);
      showLoading(true, 'Saving shift schedule…');
      try {
        await api('updateShiftSettings', { examId: exam.id, shift1Date: fd.get('shift1Date'), shift1Start: fd.get('shift1Start'), shift1End: fd.get('shift1End'), shift2Date: fd.get('shift2Date'), shift2Start: fd.get('shift2Start'), shift2End: fd.get('shift2End'), splitMode: fd.get('splitMode'), allowShiftBypass: f.elements.allowShiftBypass.checked });
        toast('Shift timings saved.', 'success'); await loadAdminData(true);
      } catch (e) { toast(e.message, 'error'); } finally { showLoading(false); }
    };
  }

  function openAddStudentModal() {
    const exam = getActiveExam(); if (!exam) return;
    openModal({
      title: `Add Candidate — ${exam.examCode}`, size: 'narrow',
      bodyHtml: `<form id="stu-form"><div class="form-group"><label>Roll Number *</label><input type="text" name="rollNo" required style="text-transform:uppercase" placeholder="STU001" /></div><div class="form-group"><label>Full Name *</label><input type="text" name="name" required /></div><div class="form-group"><label>Post Applied / Class *</label><input type="text" name="postOrClass" required placeholder="e.g. Clerk Grade II or Class 12" /></div><div class="form-group"><label>Email (Optional)</label><input type="email" name="email" /></div><div class="form-group" style="margin-bottom:0"><label>Access PIN (blank = auto-generate)</label><input type="text" name="accessPin" maxlength="10" /></div></form>`,
      footerHtml: `<button type="button" class="btn btn-outline" onclick="AdminApp.closeModal()">Cancel</button><button type="button" class="btn btn-primary" id="btn-save-stu">Add Candidate</button>`
    });
    $('btn-save-stu').onclick = async () => {
      const f = $('stu-form'); if (!f.reportValidity()) return;
      const fd = new FormData(f); showLoading(true, 'Adding candidate…');
      try {
        const res = await api('saveStudent', { examId: exam.id, rollNo: fd.get('rollNo'), name: fd.get('name'), postOrClass: fd.get('postOrClass'), email: fd.get('email'), accessPin: fd.get('accessPin') });
        closeModal();
        const is14 = res && res.shiftInfo && res.shiftInfo.total === 14;
        toast(is14 ? '14 students reached (>13) — auto-divided into 2 shifts!' : 'Candidate added.', is14 ? 'warning' : 'success');
        await loadAdminData(true);
      } catch (e) { toast(e.message, 'error'); } finally { showLoading(false); }
    };
  }

  function openBulkStudentModal() {
    const exam = getActiveExam(); if (!exam) return;
    openModal({
      title: 'Bulk Import Students',
      bodyHtml: `<p style="font-size:13px;color:var(--text-secondary);margin-top:0">Paste CSV/Excel rows: <code>RollNo, Full Name, Post Applied / Class, Email, PIN</code></p><div class="form-group" style="margin-bottom:0"><textarea id="bulk-stu-text" rows="8" placeholder="STU001, Aarav Verma, B.Sc Semester 4, aarav@example.com, 1234"></textarea></div><div class="form-alert info" style="margin-top:12px;margin-bottom:0">Enrollment over <strong>13</strong> students splits automatically into 2 shifts.</div>`,
      footerHtml: `<button type="button" class="btn btn-outline" onclick="AdminApp.closeModal()">Cancel</button><button type="button" class="btn btn-primary" id="btn-bulk-import">Import Students</button>`
    });
    $('btn-bulk-import').onclick = async () => {
      const rows = parseDelimitedText($('bulk-stu-text').value);
      const start = rows.length && String(rows[0][0] || '').toLowerCase().includes('roll') ? 1 : 0;
      const students = rows.slice(start).map(p => ({ rollNo: p[0], name: p[1], postOrClass: p[2] || '', email: p[3] || '', accessPin: p[4] || '' })).filter(s => s.rollNo && s.name);
      if (!students.length) return toast('No valid student rows found.', 'error');
      showLoading(true, `Importing ${students.length} students…`);
      try {
        const res = await api('bulkAddStudents', { examId: exam.id, students });
        closeModal(); toast(`Imported ${res.added || 0} students.${res.shiftInfo && res.shiftInfo.divided ? ' 2-shift split active!' : ''}`, 'success'); await loadAdminData(true);
      } catch (e) { toast(e.message, 'error'); } finally { showLoading(false); }
    };
  }

  // -----------------------------------------------------------------------
  // TAB 6: RESULTS & MONITOR
  // -----------------------------------------------------------------------
  function renderMonitoringTab() {
    const el = $('tab-monitoring'); const exam = getActiveExam();
    if (!exam) { el.innerHTML = `<div class="card"><div class="empty-state"><h4>No active exam selected</h4></div></div>`; return; }
    const attempts = getExamAttempts(exam.id); const violations = getExamViolations(exam.id);
    const completed = attempts.filter(a => a.status !== 'IN_PROGRESS');
    const passed = completed.filter(a => a.passed).length;
    const autoSub = completed.filter(a => a.status === 'AUTO_SUBMITTED').length;
    const avgScore = completed.length ? (completed.reduce((s, a) => s + Number(a.percentage || 0), 0) / completed.length).toFixed(1) : '—';
    const resultRows = attempts.length ? attempts.map(a => `<tr><td><strong>${esc(a.rollNo)}</strong><div style="font-size:11.5px;color:var(--text-muted)">${esc(a.studentName)}</div></td><td><span class="badge badge-indigo">Set ${esc(a.seriesCode)}</span> <span class="badge badge-slate">S${Number(a.shiftNumber || 1)}</span></td><td><span class="badge ${a.status === 'IN_PROGRESS' ? 'badge-primary' : a.status === 'AUTO_SUBMITTED' ? 'badge-danger' : a.status === 'AUTO_TIME_UP' ? 'badge-warning' : 'badge-success'}">${esc(String(a.status || '').replace(/_/g, ' '))}</span></td><td class="tabular">${a.status === 'IN_PROGRESS' ? '—' : `${Number(a.correctCount || 0)} / ${Number(a.wrongCount || 0)} / ${Number(a.unattemptedCount || 0)}`}</td><td class="tabular">${a.status === 'IN_PROGRESS' ? '—' : `<span style="color:var(--success)">+${Number(a.positiveScore || 0)}</span> / <span style="color:var(--danger)">-${Number(a.negativeScore || 0)}</span>`}</td><td class="tabular"><strong>${a.status === 'IN_PROGRESS' ? '—' : `${Number(a.finalScore || 0)} / ${Number(a.maxScore || 0)}`}</strong></td><td class="tabular">${a.status === 'IN_PROGRESS' ? '—' : `<span class="badge ${a.passed ? 'badge-success' : 'badge-danger'}">${Number(a.percentage || 0)}% ${a.passed ? 'PASS' : 'FAIL'}</span>`}</td><td class="tabular"><span class="badge ${Number(a.violationCount) > Number(exam.maxWarnings || 2) ? 'badge-danger' : Number(a.violationCount) > 0 ? 'badge-warning' : 'badge-slate'}">${Number(a.violationCount || 0)}</span></td><td><button class="btn btn-outline btn-xs" onclick="AdminApp.resetAttempt('${esc(a.id)}', '${esc(a.studentName)}')">Reset</button></td></tr>`).join('') : `<tr><td colspan="9" style="text-align:center;padding:28px;color:var(--text-muted)">No exam attempts yet.</td></tr>`;
    const vioRows = violations.length ? violations.map(v => `<tr><td class="tabular">${formatDateTime(v.createdAt)}</td><td><strong>${esc(v.rollNo)}</strong> — ${esc(v.studentName)}</td><td><span class="badge badge-danger">${esc(v.type)}</span></td><td>${esc(v.detail)}</td><td><span class="badge ${Number(v.warningNumber) > Number(exam.maxWarnings || 2) ? 'badge-danger' : 'badge-warning'}">W#${Number(v.warningNumber || 0)}</span></td></tr>`).join('') : `<tr><td colspan="5" style="text-align:center;padding:22px;color:var(--text-muted)">Zero violations logged.</td></tr>`;
    const isOpen = Boolean(exam.resultsPublished);
    const resultPortalBanner = `
      <div class="shift-banner ${isOpen ? 'split-active' : ''}" style="margin-bottom:18px">
        <div>
          <strong style="font-size:14.5px;color:${isOpen ? 'var(--success)' : 'var(--text)'}">
            Result Portal for ${esc(exam.examCode)}: ${isOpen ? 'OPEN (Students can view results & response sheets)' : 'CLOSED (Hidden from students)'}
          </strong>
          <div style="font-size:12.5px;color:var(--text-secondary);margin-top:2px">
            When open, candidates can look up their scorecard &amp; full response sheet from <strong>candidate.html → Check Result</strong> using Roll Number and Name.
          </div>
        </div>
        <button type="button" class="btn ${isOpen ? 'btn-danger-outline' : 'btn-success'} btn-sm" onclick="AdminApp.toggleResultsPortal('${esc(exam.id)}', ${!isOpen})">
          ${isOpen ? 'Close Result Portal' : 'Open Result Portal for Students'}
        </button>
      </div>`;
    el.innerHTML = `${resultPortalBanner}<div class="kpi-grid"><div class="kpi-card"><div class="kpi-label">Attempts Started</div><div class="kpi-value">${attempts.length}</div><div class="kpi-sub">${attempts.filter(a => a.status === 'IN_PROGRESS').length} live</div></div><div class="kpi-card"><div class="kpi-label">Pass Rate</div><div class="kpi-value">${completed.length ? Math.round((passed / completed.length) * 100) + '%' : '—'}</div><div class="kpi-sub">${passed} of ${completed.length}</div></div><div class="kpi-card"><div class="kpi-label">Average Score</div><div class="kpi-value">${avgScore}${avgScore !== '—' ? '%' : ''}</div><div class="kpi-sub">After negative marking</div></div><div class="kpi-card"><div class="kpi-label">Auto-Submitted</div><div class="kpi-value" style="color:${autoSub ? 'var(--danger)' : 'var(--text)'}">${autoSub}</div><div class="kpi-sub">${violations.length} violation logs</div></div></div><div class="stack-gap"><div class="card"><div class="card-header"><div><h3>Results &amp; Scoreboard — ${esc(exam.examCode)}</h3><p>C/W/U counts and +Positive / -Negative breakdown</p></div><div class="section-actions"><button class="btn btn-outline btn-sm" onclick="AdminApp.exportResultsCsv()">Export CSV</button><button class="btn btn-outline btn-sm" onclick="AdminApp.loadAdminData()">↻ Refresh</button></div></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Candidate</th><th>Set/Shift</th><th>Status</th><th>C / W / U</th><th>+ / − Marks</th><th>Score</th><th>Result</th><th>Warns</th><th>Action</th></tr></thead><tbody>${resultRows}</tbody></table></div></div><div class="card"><div class="card-header"><div><h3>Proctoring Violation Audit Log</h3></div></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Timestamp</th><th>Candidate</th><th>Type</th><th>Details</th><th>Strike</th></tr></thead><tbody>${vioRows}</tbody></table></div></div></div>`;
  }

  // -----------------------------------------------------------------------
  // TAB 7: PORTAL BRANDING, IMPORTANT NOTICE POPUP & PDF PAPERS LIBRARY
  // -----------------------------------------------------------------------
  function renderPortalTab() {
    const el = $('tab-portal');
    const b = state.data.branding || {};
    const n = state.data.notice || {};
    const pdfs = asArray(state.data.paperPdfs);
    let pendingLogoUrl = b.logoUrl || '';

    const pdfRows = pdfs.length
      ? pdfs.map(p => `
          <tr>
            <td>
              <strong>${esc(p.title)}</strong>
              <div style="font-size:11.5px;color:var(--text-muted)">${esc(p.description || p.fileName || '')}</div>
            </td>
            <td><span class="badge ${p.published ? 'badge-success' : 'badge-slate'}">${p.published ? 'Visible on Portal' : 'Hidden'}</span></td>
            <td class="tabular" style="font-size:12px">${formatDateTime(p.updatedAt || p.createdAt)}</td>
            <td>
              <div class="section-actions">
                <a class="btn btn-outline btn-xs" href="${esc(p.fileUrl)}" target="_blank" rel="noopener">View</a>
                <a class="btn btn-outline btn-xs" href="${esc(p.downloadUrl || p.fileUrl)}" target="_blank" rel="noopener">Download</a>
                <button class="btn btn-outline btn-xs" onclick="AdminApp.openPaperPdfModal('${esc(p.id)}')">Edit</button>
                <button class="btn btn-danger-outline btn-xs" onclick="AdminApp.deletePaperPdf('${esc(p.id)}')">Delete</button>
              </div>
            </td>
          </tr>`).join('')
      : `<tr><td colspan="4" style="text-align:center;padding:24px;color:var(--text-muted)">No PDF papers added yet. Click <strong>+ Add PDF Paper</strong> to publish question papers or notices for students.</td></tr>`;

    el.innerHTML = `
      <div class="stack-gap">
        <div class="grid-even-2">
          <!-- Branding Editor -->
          <div class="card">
            <div class="card-header">
              <div><h3>Header, Footer &amp; Logo Branding</h3><p>Applied live across Candidate Portal, Admin Console &amp; PDF exports</p></div>
            </div>
            <div class="card-body">
              <form id="branding-form">
                <div class="form-group">
                  <label>Organization / Portal Name *</label>
                  <input type="text" name="orgName" required value="${esc(b.orgName || 'ExamFlow Pro')}" placeholder="e.g. ABC Public University" />
                </div>
                <div class="form-group">
                  <label>Tagline</label>
                  <input type="text" name="tagline" value="${esc(b.tagline || '')}" placeholder="e.g. Department of Examinations" />
                </div>
                <div class="form-group">
                  <label>Header Extra Line / Address (shown on printed papers &amp; results)</label>
                  <input type="text" name="headerNote" value="${esc(b.headerNote || '')}" placeholder="e.g. Sector 14, New Delhi • Official Assessment" />
                </div>
                <div class="form-group">
                  <label>Footer Text</label>
                  <input type="text" name="footerText" value="${esc(b.footerText || '')}" placeholder="© 2026 Your Organization. All rights reserved." />
                </div>
                <div class="form-group">
                  <label>Header Logo (Upload PNG/JPG or Paste URL)</label>
                  <div class="img-upload-box">
                    <div class="form-grid-2">
                      <div><label style="font-size:11.5px">Upload Logo File</label><input type="file" id="brand-logo-file" accept="image/*" /></div>
                      <div><label style="font-size:11.5px">Or Logo Image URL</label><input type="url" id="brand-logo-url" value="${esc(pendingLogoUrl.startsWith('data:') ? '' : pendingLogoUrl)}" placeholder="https://..." /></div>
                    </div>
                    <div id="brand-logo-preview" class="img-preview-wrap ${pendingLogoUrl ? '' : 'hidden'}">
                      <img id="brand-logo-img" src="${esc(pendingLogoUrl)}" alt="Logo Preview" style="max-height:70px" />
                      <button type="button" class="btn btn-danger-outline btn-xs" id="btn-remove-logo">Remove Logo</button>
                    </div>
                  </div>
                </div>
                <button type="submit" class="btn btn-primary">Save Header &amp; Footer Branding</button>
              </form>
            </div>
          </div>

          <!-- Important Notification Popup Editor -->
          <div class="card">
            <div class="card-header">
              <div><h3>Home Page Notification Popup</h3><p>Shown on <strong>index.html only</strong> — never on the candidate exam page</p></div>
              <span class="badge ${n.enabled ? 'badge-success' : 'badge-slate'}">${n.enabled ? 'ACTIVE' : 'OFF'}</span>
            </div>
            <div class="card-body">
              <form id="notice-form">
                <label class="checkbox-line" style="margin-bottom:14px;padding:10px 12px;background:var(--surface-alt);border:1px solid var(--border);border-radius:8px">
                  <input type="checkbox" name="enabled" ${n.enabled ? 'checked' : ''} />
                  <strong>Show popup notification when students open the portal</strong>
                </label>
                <div class="form-grid-2">
                  <div class="form-group">
                    <label>Popup Title *</label>
                    <input type="text" name="title" required value="${esc(n.title || 'Important Notice')}" placeholder="e.g. Exam Schedule Update" />
                  </div>
                  <div class="form-group">
                    <label>Priority Style</label>
                    <select name="level">
                      <option value="info" ${(n.level || 'info') === 'info' ? 'selected' : ''}>Info (Blue)</option>
                      <option value="warning" ${n.level === 'warning' ? 'selected' : ''}>Warning (Amber)</option>
                      <option value="urgent" ${n.level === 'urgent' ? 'selected' : ''}>Urgent (Red)</option>
                    </select>
                  </div>
                </div>
                <div class="form-group">
                  <label>Notification Message</label>
                  <textarea name="message" rows="5" placeholder="Write important instructions, admit card updates, result date announcements, etc.">${esc(n.message || '')}</textarea>
                </div>
                <div class="form-group">
                  <label>Dismiss Button Label</label>
                  <input type="text" name="buttonText" value="${esc(n.buttonText || 'Okay, Got It')}" />
                </div>
                <div class="section-actions">
                  <button type="submit" class="btn btn-primary">Save Notification Popup</button>
                  <button type="button" class="btn btn-outline" id="btn-preview-notice">Preview Popup</button>
                </div>
              </form>
            </div>
          </div>
        </div>

        <!-- PDF Papers & Notifications Library -->
        <div class="card">
          <div class="card-header">
            <div>
              <h3>PDF Papers &amp; Notices Library (${pdfs.length})</h3>
              <p>Add as many PDF question papers or notices as you need. Students can view &amp; download them from the portal Notifications link.</p>
            </div>
            <button type="button" class="btn btn-primary btn-sm" onclick="AdminApp.openPaperPdfModal()">+ Add PDF Paper</button>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>PDF Name &amp; Description</th><th>Visibility</th><th>Updated</th><th>Actions</th></tr></thead>
              <tbody>${pdfRows}</tbody>
            </table>
          </div>
        </div>
      </div>`;

    const setLogo = (src) => {
      pendingLogoUrl = src || '';
      $('brand-logo-preview').classList.toggle('hidden', !pendingLogoUrl);
      if (pendingLogoUrl) $('brand-logo-img').src = pendingLogoUrl;
    };
    $('brand-logo-file').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { setLogo(await fileToCompressedDataUrl(f, 480, 0.9)); $('brand-logo-url').value = ''; toast('Logo ready — click Save Branding.', 'success'); }
      catch (err) { toast(err.message, 'error'); }
    };
    $('brand-logo-url').oninput = (e) => { if (e.target.value.trim()) setLogo(e.target.value.trim()); };
    $('btn-remove-logo').onclick = () => { $('brand-logo-file').value = ''; $('brand-logo-url').value = ''; setLogo(''); };

    $('branding-form').onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      showLoading(true, 'Saving portal branding…');
      try {
        const saved = await api('saveBranding', {
          orgName: fd.get('orgName'),
          tagline: fd.get('tagline'),
          headerNote: fd.get('headerNote'),
          footerText: fd.get('footerText'),
          logoUrl: pendingLogoUrl
        });
        state.data.branding = saved;
        applyAdminBranding();
        toast('Header, footer & logo updated!', 'success');
      } catch (err) { toast(err.message, 'error'); } finally { showLoading(false); }
    };

    $('notice-form').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const fd = new FormData(f);
      showLoading(true, 'Saving notification popup…');
      try {
        const saved = await api('saveNotice', {
          enabled: f.elements.enabled.checked,
          title: fd.get('title'),
          level: fd.get('level'),
          message: fd.get('message'),
          buttonText: fd.get('buttonText')
        });
        state.data.notice = saved;
        toast('Notification popup saved!', 'success');
        renderPortalTab();
      } catch (err) { toast(err.message, 'error'); } finally { showLoading(false); }
    };

    $('btn-preview-notice').onclick = () => {
      const f = $('notice-form');
      const fd = new FormData(f);
      const lvl = fd.get('level') || 'info';
      const color = lvl === 'urgent' ? 'badge-danger' : lvl === 'warning' ? 'badge-warning' : 'badge-primary';
      openModal({
        title: String(fd.get('title') || 'Important Notice'),
        size: 'narrow',
        bodyHtml: `<span class="badge ${color}" style="margin-bottom:10px">${esc(lvl.toUpperCase())} NOTICE</span><div style="font-size:14px;color:var(--text-secondary);white-space:pre-line;line-height:1.6">${esc(fd.get('message') || '(Empty message)')}</div>`,
        footerHtml: `<button type="button" class="btn btn-primary" onclick="AdminApp.closeModal()">${esc(fd.get('buttonText') || 'Okay, Got It')}</button>`
      });
    };
  }

  function openPaperPdfModal(pdfId) {
    const existing = pdfId ? asArray(state.data.paperPdfs).find(p => p.id === pdfId) : null;
    let pendingPdfData = '';
    let pendingPdfName = existing ? existing.fileName : '';

    openModal({
      title: existing ? 'Edit PDF Paper / Notice' : 'Add New PDF Paper / Notice',
      bodyHtml: `
        <form id="pdf-form">
          <div class="form-group">
            <label>PDF Name / Title *</label>
            <input type="text" name="title" required value="${esc(existing ? existing.title : '')}" placeholder="e.g. Set A Question Paper 2026" />
          </div>
          <div class="form-group">
            <label>Short Description / Note (Optional)</label>
            <textarea name="description" rows="2" placeholder="Optional details shown to students">${esc(existing ? existing.description : '')}</textarea>
          </div>
          <div class="form-group">
            <label>PDF File ${existing ? '(Leave blank to keep existing PDF)' : '*'}</label>
            <div class="img-upload-box">
              <div class="form-group" style="margin-bottom:10px">
                <label style="font-size:11.5px">Upload PDF from Computer (max ~8 MB, saved to Google Drive)</label>
                <input type="file" id="paper-pdf-file" accept="application/pdf,.pdf" />
                <span class="form-help" id="paper-pdf-status">${existing ? 'Current file: ' + esc(existing.fileName || existing.fileUrl) : 'No file selected'}</span>
              </div>
              <div class="form-group" style="margin-bottom:0">
                <label style="font-size:11.5px">Or Paste Google Drive / Direct PDF Link</label>
                <input type="url" id="paper-pdf-url" value="${esc(existing ? existing.fileUrl : '')}" placeholder="https://drive.google.com/file/d/.../view" />
              </div>
            </div>
          </div>
          <label class="checkbox-line">
            <input type="checkbox" name="published" ${!existing || existing.published ? 'checked' : ''} />
            Show on Student Portal (Notifications &amp; Papers link)
          </label>
        </form>`,
      footerHtml: `<button type="button" class="btn btn-outline" onclick="AdminApp.closeModal()">Cancel</button><button type="button" class="btn btn-primary" id="btn-save-pdf">${existing ? 'Save Changes' : 'Upload &amp; Publish PDF'}</button>`
    });

    $('paper-pdf-file').onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
        toast('Please select a PDF (.pdf) file.', 'error');
        e.target.value = '';
        return;
      }
      if (file.size > 8 * 1024 * 1024) {
        toast('PDF file must be smaller than 8 MB (or paste a Google Drive link instead).', 'error');
        e.target.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        pendingPdfData = String(reader.result || '');
        pendingPdfName = file.name;
        $('paper-pdf-status').textContent = 'Ready to upload: ' + file.name + ' (' + Math.round(file.size / 1024) + ' KB)';
      };
      reader.readAsDataURL(file);
    };

    $('btn-save-pdf').onclick = async () => {
      const f = $('pdf-form');
      if (!f.reportValidity()) return;
      const fd = new FormData(f);
      const urlVal = $('paper-pdf-url').value.trim();
      if (!existing && !pendingPdfData && !urlVal) {
        toast('Please upload a PDF file or paste a PDF link.', 'warning');
        return;
      }
      showLoading(true, pendingPdfData ? 'Uploading PDF to Google Drive…' : 'Saving PDF record…');
      try {
        await api('savePaperPdf', {
          id: existing ? existing.id : undefined,
          title: fd.get('title'),
          description: fd.get('description'),
          fileDataUrl: pendingPdfData || undefined,
          fileName: pendingPdfName || undefined,
          fileUrl: pendingPdfData ? undefined : urlVal,
          published: f.elements.published.checked
        });
        closeModal();
        toast(existing ? 'PDF updated!' : 'PDF added to Student Portal!', 'success');
        await loadAdminData(true);
      } catch (err) { toast(err.message, 'error'); } finally { showLoading(false); }
    };
  }

  // -----------------------------------------------------------------------
  // TAB 8: HOME PAGE BUILDER (Unlimited Slider Photos + Custom Dynamic Cards)
  // -----------------------------------------------------------------------
  function renderHomePageTab() {
    const el = $('tab-homepage');
    const slides = asArray(state.data.homeSlides);
    const cards = asArray(state.data.homeCards);

    const slidesHtml = slides.length
      ? `<div class="builder-grid">${slides.map((s, idx) => `
          <div class="builder-slide-card">
            <img src="${esc(s.imageUrl)}" alt="${esc(s.title || 'Slide')}" onclick="AdminApp.openLightbox(this.src)" />
            <div class="builder-slide-body">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
                <span class="badge badge-indigo">Slide #${idx + 1}</span>
                <span class="badge ${s.published ? 'badge-success' : 'badge-slate'}">${s.published ? 'Live' : 'Hidden'}</span>
              </div>
              <strong style="display:block;margin-top:6px;font-size:13.5px">${esc(s.title || '(No title)')}</strong>
              <div style="font-size:12px;color:var(--text-muted);margin-bottom:8px">${esc(s.subtitle || '—')}</div>
              <div class="section-actions">
                <button type="button" class="btn btn-ghost btn-xs" ${idx === 0 ? 'disabled' : ''} onclick="AdminApp.moveHomeSlide('${esc(s.id)}', -1)">↑</button>
                <button type="button" class="btn btn-ghost btn-xs" ${idx === slides.length - 1 ? 'disabled' : ''} onclick="AdminApp.moveHomeSlide('${esc(s.id)}', 1)">↓</button>
                <button type="button" class="btn btn-outline btn-xs" onclick="AdminApp.openHomeSlideModal('${esc(s.id)}')">Edit</button>
                <button type="button" class="btn btn-danger-outline btn-xs" onclick="AdminApp.deleteHomeSlide('${esc(s.id)}')">Delete</button>
              </div>
            </div>
          </div>`).join('')}</div>`
      : `<div class="empty-state" style="padding:26px"><h4>No slider photos added yet</h4><p>Upload as many banners or campus/exam photos as you want — they automatically rotate cleanly on <strong>index.html</strong>.</p><button type="button" class="btn btn-primary btn-sm" onclick="AdminApp.openHomeSlideModal()">+ Add First Slide Photo</button></div>`;

    const cardsHtml = cards.length
      ? `<div class="home-cards-grid">${cards.map((c, idx) => `
          <div class="home-custom-card theme-${esc(c.theme || 'blue')} ${c.span === 'wide' ? 'span-wide' : c.span === 'full' ? 'span-full' : ''}">
            ${c.imageUrl ? `<img class="hcc-img" src="${esc(c.imageUrl)}" alt="${esc(c.title)}" />` : ''}
            <div class="hcc-body">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px">
                <div style="display:flex;gap:5px;align-items:center">
                  ${c.badge ? `<span class="hcc-badge">${esc(c.badge)}</span>` : ''}
                  <span class="badge badge-slate">${esc(c.span || 'auto')}</span>
                </div>
                <span class="badge ${c.published ? 'badge-success' : 'badge-slate'}">${c.published ? 'Live' : 'Hidden'}</span>
              </div>
              <h4 class="hcc-title">${esc(c.title)}</h4>
              ${c.body ? `<p class="hcc-text">${esc(c.body)}</p>` : ''}
              ${c.buttonText ? `<div style="font-size:12px;font-weight:600;color:var(--primary);margin-bottom:10px">Button: "${esc(c.buttonText)}" → ${esc(c.buttonUrl || '#')}</div>` : ''}
              <div class="section-actions" style="margin-top:auto;padding-top:8px;border-top:1px solid var(--border)">
                <button type="button" class="btn btn-ghost btn-xs" ${idx === 0 ? 'disabled' : ''} onclick="AdminApp.moveHomeCard('${esc(c.id)}', -1)">↑</button>
                <button type="button" class="btn btn-ghost btn-xs" ${idx === cards.length - 1 ? 'disabled' : ''} onclick="AdminApp.moveHomeCard('${esc(c.id)}', 1)">↓</button>
                <button type="button" class="btn btn-outline btn-xs" onclick="AdminApp.openHomeCardModal('${esc(c.id)}')">Edit</button>
                <button type="button" class="btn btn-danger-outline btn-xs" onclick="AdminApp.deleteHomeCard('${esc(c.id)}')">Delete</button>
              </div>
            </div>
          </div>`).join('')}</div>`
      : `<div class="empty-state" style="padding:26px"><h4>No custom cards created yet</h4><p>Create any card you want (About Us, Exam Dates, Syllabus, Helpdesk, Toppers, Rules, etc.). CSS automatically adjusts cards cleanly on every screen!</p><button type="button" class="btn btn-primary btn-sm" onclick="AdminApp.openHomeCardModal()">+ Create First Home Card</button></div>`;

    el.innerHTML = `
      <div class="stack-gap">
        <div class="card">
          <div class="card-header">
            <div>
              <h3>Hero Photo Slider (${slides.length} Photos)</h3>
              <p>Add unlimited photos — auto-adjusting responsive carousel on <strong>index.html</strong></p>
            </div>
            <div class="section-actions">
              <a class="btn btn-outline btn-sm" href="index.html" target="_blank" rel="noopener">Open index.html ↗</a>
              <button type="button" class="btn btn-primary btn-sm" onclick="AdminApp.openHomeSlideModal()">+ Add Slider Photo</button>
            </div>
          </div>
          <div class="card-body">${slidesHtml}</div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h3>Custom Home Page Cards (${cards.length}) — Live Auto-Adjust Preview</h3>
              <p>Every card automatically balances width and height smoothly across desktop, tablet &amp; mobile screens</p>
            </div>
            <button type="button" class="btn btn-primary btn-sm" onclick="AdminApp.openHomeCardModal()">+ Create Home Card</button>
          </div>
          <div class="card-body">${cardsHtml}</div>
        </div>
      </div>`;
  }

  function openHomeSlideModal(slideId) {
    const s = slideId ? asArray(state.data.homeSlides).find(x => x.id === slideId) : null;
    let pendingImg = s ? (s.imageUrl || '') : '';
    openModal({
      title: s ? 'Edit Slider Photo' : 'Add Hero Slider Photo',
      size: 'wide',
      bodyHtml: `
        <form id="slide-form">
          <div class="form-group">
            <label>Slider Photo * (Recommended landscape e.g. 1600×600)</label>
            <div class="img-upload-box">
              <div class="form-grid-2">
                <div><label style="font-size:11.5px">Upload Image (PNG/JPG, auto-compressed)</label><input type="file" id="slide-img-file" accept="image/*" /></div>
                <div><label style="font-size:11.5px">Or Paste Image URL</label><input type="url" id="slide-img-url" value="${esc(pendingImg.startsWith('data:') ? '' : pendingImg)}" placeholder="https://..." /></div>
              </div>
              <div id="slide-img-preview" class="img-preview-wrap ${pendingImg ? '' : 'hidden'}">
                <img id="slide-img-el" src="${esc(pendingImg)}" alt="Preview" style="max-width:340px;max-height:150px" />
                <button type="button" class="btn btn-danger-outline btn-xs" id="btn-remove-slide-img">Remove</button>
              </div>
            </div>
          </div>
          <div class="form-grid-2">
            <div class="form-group"><label>Overlay Heading (Optional)</label><input type="text" name="title" value="${esc(s ? s.title : '')}" placeholder="e.g. Admissions Open 2026" /></div>
            <div class="form-group"><label>Overlay Subtitle (Optional)</label><input type="text" name="subtitle" value="${esc(s ? s.subtitle : '')}" placeholder="e.g. Annual entrance examination portal" /></div>
          </div>
          <div class="form-grid-2">
            <div class="form-group"><label>Button Text (Optional)</label><input type="text" name="buttonText" value="${esc(s ? s.buttonText : '')}" placeholder="e.g. Login for Exam" /></div>
            <div class="form-group"><label>Button Link URL (Optional)</label><input type="text" name="buttonUrl" value="${esc(s ? s.buttonUrl : '')}" placeholder="candidate.html or https://..." /></div>
          </div>
          <label class="checkbox-line"><input type="checkbox" name="published" ${!s || s.published ? 'checked' : ''} /> Show this slide on index.html</label>
        </form>`,
      footerHtml: `<button type="button" class="btn btn-outline" onclick="AdminApp.closeModal()">Cancel</button><button type="button" class="btn btn-primary" id="btn-save-slide">${s ? 'Update Slide' : 'Add Slide'}</button>`
    });

    const setImg = (src) => {
      pendingImg = src || '';
      $('slide-img-preview').classList.toggle('hidden', !pendingImg);
      if (pendingImg) $('slide-img-el').src = pendingImg;
    };
    $('slide-img-file').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { setImg(await fileToCompressedDataUrl(f, 1600, 0.85)); $('slide-img-url').value = ''; toast('Photo ready!', 'success'); }
      catch (err) { toast(err.message, 'error'); }
    };
    $('slide-img-url').oninput = (e) => { if (e.target.value.trim()) setImg(e.target.value.trim()); };
    $('btn-remove-slide-img').onclick = () => { $('slide-img-file').value = ''; $('slide-img-url').value = ''; setImg(''); };

    $('btn-save-slide').onclick = async () => {
      if (!pendingImg) return toast('Please upload a photo or paste an image URL.', 'warning');
      const f = $('slide-form'); const fd = new FormData(f);
      showLoading(true, 'Saving slider photo…');
      try {
        await api('saveHomeSlide', {
          id: s ? s.id : undefined, imageUrl: pendingImg,
          title: fd.get('title'), subtitle: fd.get('subtitle'),
          buttonText: fd.get('buttonText'), buttonUrl: fd.get('buttonUrl'),
          published: f.elements.published.checked
        });
        closeModal(); toast(s ? 'Slide updated!' : 'Slide added to index.html!', 'success'); await loadAdminData(true);
      } catch (err) { toast(err.message, 'error'); } finally { showLoading(false); }
    };
  }

  function openHomeCardModal(cardId) {
    const c = cardId ? asArray(state.data.homeCards).find(x => x.id === cardId) : null;
    let pendingImg = c ? (c.imageUrl || '') : '';
    openModal({
      title: c ? 'Edit Home Page Card' : 'Create Custom Home Page Card',
      size: 'wide',
      bodyHtml: `
        <form id="hcard-form">
          <div class="form-grid-2">
            <div class="form-group"><label>Card Title *</label><input type="text" name="title" required value="${esc(c ? c.title : '')}" placeholder="e.g. Exam Schedule 2026" /></div>
            <div class="form-group"><label>Small Badge / Tag (Optional)</label><input type="text" name="badge" value="${esc(c ? c.badge : '')}" placeholder="e.g. NEW, NOTICE, INFO" /></div>
          </div>
          <div class="form-group"><label>Card Content / Description</label><textarea name="body" rows="4" placeholder="Write clear details for students & visitors…">${esc(c ? c.body : '')}</textarea></div>
          <div class="form-grid-2">
            <div class="form-group">
              <label>Accent Color Theme</label>
              <select name="theme">
                ${['blue', 'indigo', 'emerald', 'amber', 'rose', 'slate'].map(t => `<option value="${t}" ${(c ? c.theme : 'blue') === t ? 'selected' : ''}>${t.charAt(0).toUpperCase() + t.slice(1)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label>Card Width (Auto-Adjust Grid)</label>
              <select name="span">
                <option value="auto" ${!c || c.span === 'auto' ? 'selected' : ''}>Auto (Balances automatically)</option>
                <option value="wide" ${c && c.span === 'wide' ? 'selected' : ''}>Wide (2 columns on desktop)</option>
                <option value="full" ${c && c.span === 'full' ? 'selected' : ''}>Full Width (Banner card)</option>
              </select>
            </div>
          </div>
          <div class="form-group">
            <label>Optional Card Image</label>
            <div class="img-upload-box">
              <div class="form-grid-2">
                <div><label style="font-size:11.5px">Upload Image (PNG/JPG)</label><input type="file" id="hcard-img-file" accept="image/*" /></div>
                <div><label style="font-size:11.5px">Or Paste Image URL</label><input type="url" id="hcard-img-url" value="${esc(pendingImg.startsWith('data:') ? '' : pendingImg)}" placeholder="https://..." /></div>
              </div>
              <div id="hcard-img-preview" class="img-preview-wrap ${pendingImg ? '' : 'hidden'}">
                <img id="hcard-img-el" src="${esc(pendingImg)}" alt="Preview" style="max-height:110px" />
                <button type="button" class="btn btn-danger-outline btn-xs" id="btn-remove-hcard-img">Remove</button>
              </div>
            </div>
          </div>
          <div class="form-grid-2">
            <div class="form-group"><label>Button Label (Optional)</label><input type="text" name="buttonText" value="${esc(c ? c.buttonText : '')}" placeholder="e.g. Open Link / Check Now" /></div>
            <div class="form-group"><label>Button Link URL (Optional)</label><input type="text" name="buttonUrl" value="${esc(c ? c.buttonUrl : '')}" placeholder="candidate.html, candidate.html#results, or https://..." /></div>
          </div>
          <label class="checkbox-line"><input type="checkbox" name="published" ${!c || c.published ? 'checked' : ''} /> Publish this card on index.html</label>
        </form>`,
      footerHtml: `<button type="button" class="btn btn-outline" onclick="AdminApp.closeModal()">Cancel</button><button type="button" class="btn btn-primary" id="btn-save-hcard">${c ? 'Update Card' : 'Create Card'}</button>`
    });

    const setImg = (src) => {
      pendingImg = src || '';
      $('hcard-img-preview').classList.toggle('hidden', !pendingImg);
      if (pendingImg) $('hcard-img-el').src = pendingImg;
    };
    $('hcard-img-file').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { setImg(await fileToCompressedDataUrl(f, 1000, 0.85)); $('hcard-img-url').value = ''; toast('Image ready!', 'success'); }
      catch (err) { toast(err.message, 'error'); }
    };
    $('hcard-img-url').oninput = (e) => { if (e.target.value.trim()) setImg(e.target.value.trim()); };
    $('btn-remove-hcard-img').onclick = () => { $('hcard-img-file').value = ''; $('hcard-img-url').value = ''; setImg(''); };

    $('btn-save-hcard').onclick = async () => {
      const f = $('hcard-form'); if (!f.reportValidity()) return;
      const fd = new FormData(f);
      showLoading(true, 'Saving home card…');
      try {
        await api('saveHomeCard', {
          id: c ? c.id : undefined, title: fd.get('title'), badge: fd.get('badge'),
          body: fd.get('body'), theme: fd.get('theme'), span: fd.get('span'),
          imageUrl: pendingImg, buttonText: fd.get('buttonText'), buttonUrl: fd.get('buttonUrl'),
          published: f.elements.published.checked
        });
        closeModal(); toast(c ? 'Card updated!' : 'Card published to index.html!', 'success'); await loadAdminData(true);
      } catch (err) { toast(err.message, 'error'); } finally { showLoading(false); }
    };
  }

  // -----------------------------------------------------------------------
  // TAB 9: SECURITY & SETUP
  // -----------------------------------------------------------------------
  function renderSettingsTab() {
    $('tab-settings').innerHTML = `
      <div class="grid-even-2">
        <div class="card"><div class="card-header"><div><h3>Administrator Credentials</h3><p>Stored as salted SHA-256 hash in Apps Script Properties</p></div></div><div class="card-body"><form id="admin-pass-form"><div class="form-group"><label>Admin Email</label><input type="email" name="newEmail" value="${esc(state.adminUser ? state.adminUser.email : '')}" required /></div><div class="form-group"><label>Current Password</label><input type="password" name="currentPassword" required /></div><div class="form-group"><label>New Password (min 6 chars)</label><input type="password" name="newPassword" required minlength="6" /></div><button type="submit" class="btn btn-primary">Update Credentials</button></form></div></div>
        <div class="card"><div class="card-header"><div><h3>API Configuration</h3><p>Endpoint URL is stored cleanly in api.js</p></div></div><div class="card-body"><div class="form-alert ${window.ExamAPI && window.ExamAPI.hasUrl() ? 'success' : 'warning'}"><strong>api.js Status:</strong> ${esc(window.ExamAPI ? window.ExamAPI.getUrlMasked() : 'Missing api.js')}</div><ul class="rules-list"><li>Update your Apps Script <code>/exec</code> URL inside <strong>api.js</strong> (not inside HTML files).</li><li>Distribute <code>candidate.html</code> + <code>candidate.js</code> + <code>styles.css</code> + <code>api.js</code> to exam computers.</li><li>Keep <code>admin.html</code> + <code>admin.js</code> private for administrators and invigilators.</li></ul></div></div>
      </div>`;
    $('admin-pass-form').onsubmit = async (e) => {
      e.preventDefault(); const fd = new FormData(e.target);
      try { await api('updateAdminPassword', { newEmail: fd.get('newEmail'), currentPassword: fd.get('currentPassword'), newPassword: fd.get('newPassword') }); toast('Credentials updated.', 'success'); e.target.reset(); }
      catch (err) { toast(err.message, 'error'); }
    };
  }

  function logout() {
    if (state.adminToken) api('adminLogout').catch(() => {});
    state.adminToken = null; state.adminUser = null;
    state.data = { exams: [], questions: [], seriesPapers: [], students: [], attempts: [], violations: [] };
    showView('view-login');
  }

  window.AdminApp = {
    switchTab, openExamModal, closeModal, openLightbox, openQuestionModal, openBulkQuestionModal,
    openAddStudentModal, openBulkStudentModal, openPaperPdfModal, openHomeSlideModal, openHomeCardModal, downloadSeriesPdf, loadAdminData,
    async deleteHomeSlide(slideId) {
      if (!confirm('Remove this slider photo from index.html?')) return;
      showLoading(true, 'Deleting slide…');
      try { await api('deleteHomeSlide', { slideId }); toast('Slide removed.', 'success'); await loadAdminData(true); }
      catch (e) { toast(e.message, 'error'); } finally { showLoading(false); }
    },
    async moveHomeSlide(id, dir) {
      const list = asArray(state.data.homeSlides).slice();
      const i = list.findIndex(s => s.id === id), n = i + dir;
      if (i < 0 || n < 0 || n >= list.length) return;
      [list[i], list[n]] = [list[n], list[i]];
      showLoading(true, 'Reordering slides…');
      try { await api('reorderHomeSlides', { orderedIds: list.map(x => x.id) }); await loadAdminData(true); }
      catch (e) { toast(e.message, 'error'); } finally { showLoading(false); }
    },
    async deleteHomeCard(cardId) {
      if (!confirm('Delete this card from index.html?')) return;
      showLoading(true, 'Deleting card…');
      try { await api('deleteHomeCard', { cardId }); toast('Card deleted.', 'success'); await loadAdminData(true); }
      catch (e) { toast(e.message, 'error'); } finally { showLoading(false); }
    },
    async moveHomeCard(id, dir) {
      const list = asArray(state.data.homeCards).slice();
      const i = list.findIndex(c => c.id === id), n = i + dir;
      if (i < 0 || n < 0 || n >= list.length) return;
      [list[i], list[n]] = [list[n], list[i]];
      showLoading(true, 'Reordering cards…');
      try { await api('reorderHomeCards', { orderedIds: list.map(x => x.id) }); await loadAdminData(true); }
      catch (e) { toast(e.message, 'error'); } finally { showLoading(false); }
    },
    async toggleResultsPortal(examId, open) {
      showLoading(true, open ? 'Opening Result Portal…' : 'Closing Result Portal…');
      try {
        await api('toggleExamResults', { examId, resultsPublished: open });
        toast(open ? 'Result Portal is now OPEN for students!' : 'Result Portal closed.', 'success');
        await loadAdminData(true);
      } catch (e) { toast(e.message, 'error'); } finally { showLoading(false); }
    },
    async deletePaperPdf(pdfId) {
      if (!confirm('Delete this PDF from the library and student portal?')) return;
      showLoading(true, 'Deleting PDF…');
      try {
        await api('deletePaperPdf', { pdfId });
        toast('PDF deleted.', 'success');
        await loadAdminData(true);
      } catch (e) { toast(e.message, 'error'); } finally { showLoading(false); }
    },
    selectAndOpenQuestions(id) { state.activeExamId = id; renderExamPicker(); switchTab('questions'); },
    async deleteExam(id) { const ex = asArray(state.data.exams).find(e => e.id === id); if (!ex || !confirm(`Delete "${ex.title}" and all related data?`)) return; showLoading(true, 'Deleting…'); try { await api('deleteExam', { examId: id }); if (state.activeExamId === id) state.activeExamId = null; toast('Exam deleted.', 'success'); await loadAdminData(true); } catch (e) { toast(e.message, 'error'); } finally { showLoading(false); } },
    async deleteQuestion(id) { if (!confirm('Delete this question?')) return; showLoading(true, 'Deleting…'); try { await api('deleteQuestion', { questionId: id }); toast('Deleted & series refreshed.', 'success'); await loadAdminData(true); } catch (e) { toast(e.message, 'error'); } finally { showLoading(false); } },
    async duplicateQuestion(id) { const q = asArray(state.data.questions).find(x => x.id === id); if (!q) return; showLoading(true, 'Duplicating…'); try { await api('saveQuestion', Object.assign({}, q, { id: undefined, text: q.text + ' (Copy)' })); toast('Duplicated.', 'success'); await loadAdminData(true); } catch (e) { toast(e.message, 'error'); } finally { showLoading(false); } },
    async moveQuestion(id, dir) { const ex = getActiveExam(); if (!ex) return; const qs = getExamQuestions(ex.id); const i = qs.findIndex(q => q.id === id), n = i + dir; if (i < 0 || n < 0 || n >= qs.length) return; [qs[i], qs[n]] = [qs[n], qs[i]]; showLoading(true, 'Reordering…'); try { await api('reorderQuestions', { examId: ex.id, orderedIds: qs.map(q => q.id) }); await loadAdminData(true); } catch (e) { toast(e.message, 'error'); } finally { showLoading(false); } },
    selectSeries(c) { state.selectedSeries = c; renderSeriesTab(); },
    toggleAnswerKey(s) { state.showAnswerKey = s; renderSeriesTab(); },
    async reshuffleSeries() { const ex = getActiveExam(); if (!ex || !confirm('Re-shuffle all series sets?')) return; showLoading(true, 'Shuffling…'); try { await api('generateSeries', { examId: ex.id, reshuffle: true }); toast('Series re-shuffled!', 'success'); await loadAdminData(true); } catch (e) { toast(e.message, 'error'); } finally { showLoading(false); } },
    setStudentSearch(v) { state.studentSearch = v; renderStudentsTab(); },
    setShiftFilter(v) { state.studentShiftFilter = v; renderStudentsTab(); },
    async updateStudentAssignment(id, field, val) { const stu = asArray(state.data.students).find(s => s.id === id); if (!stu) return; const p = Object.assign({}, stu); if (field === 'shift') { p.shiftNumber = Number(val); p.shiftManual = true; } else { p.seriesCode = String(val); p.seriesManual = true; } try { await api('saveStudent', p); toast('Updated.', 'success'); await loadAdminData(true); } catch (e) { toast(e.message, 'error'); } },
    async deleteStudent(id) { if (!confirm('Remove candidate?')) return; try { await api('deleteStudent', { studentId: id }); toast('Removed.', 'success'); await loadAdminData(true); } catch (e) { toast(e.message, 'error'); } },
    async recalculateShifts() { const ex = getActiveExam(); if (!ex) return; showLoading(true, 'Rebalancing…'); try { const res = await api('recalculateShifts', { examId: ex.id }); toast(res && res.shiftInfo && res.shiftInfo.divided ? 'Rebalanced across 2 shifts.' : 'Assigned to Shift 1.', 'success'); await loadAdminData(true); } catch (e) { toast(e.message, 'error'); } finally { showLoading(false); } },
    async resetAttempt(id, name) { if (!confirm(`Reset attempt for ${name}?`)) return; try { await api('resetCandidateAttempt', { attemptId: id }); toast('Attempt reset.', 'success'); await loadAdminData(true); } catch (e) { toast(e.message, 'error'); } },
    exportStudentsCsv() { const ex = getActiveExam(); if (!ex) return; downloadCsv(`${ex.examCode}_roster.csv`, ['Roll No', 'Name', 'Post Applied / Class', 'Email', 'Access PIN', 'Shift', 'Series'], getExamStudents(ex.id).map(s => [s.rollNo, s.name, s.postOrClass || '', s.email, s.accessPin, 'Shift ' + s.shiftNumber, 'Series ' + s.seriesCode])); },
    exportResultsCsv() { const ex = getActiveExam(); if (!ex) return; downloadCsv(`${ex.examCode}_results.csv`, ['Roll No', 'Name', 'Series', 'Shift', 'Status', 'Correct', 'Wrong', 'Unattempted', 'Positive', 'Negative', 'Final Score', 'Max Score', 'Percentage', 'Result', 'Violations'], getExamAttempts(ex.id).map(a => [a.rollNo, a.studentName, a.seriesCode, a.shiftNumber, a.status, a.correctCount, a.wrongCount, a.unattemptedCount, a.positiveScore, a.negativeScore, a.finalScore, a.maxScore, a.percentage, a.passed ? 'PASS' : 'FAIL', a.violationCount])); }
  };

  function init() {
    $('form-admin-login').onsubmit = async (e) => {
      e.preventDefault(); $('adm-login-error').classList.add('hidden');
      showLoading(true, 'Signing in…');
      try {
        const res = await api('adminLogin', { email: $('adm-email').value.trim(), password: $('adm-password').value });
        state.adminToken = res.token; state.adminUser = res;
        $('admin-profile-email').textContent = res.email || ''; $('admin-profile-name').textContent = res.name || 'Exam Controller';
        showView('view-admin'); await loadAdminData();
      } catch (err) { $('adm-login-error').textContent = err.message; $('adm-login-error').classList.remove('hidden'); }
      finally { showLoading(false); }
    };
    document.querySelectorAll('#admin-nav .nav-item').forEach(btn => btn.onclick = () => switchTab(btn.dataset.tab));
    $('btn-mobile-menu').onclick = () => document.querySelector('.sidebar').classList.toggle('open');
    $('global-exam-select').onchange = (e) => { state.activeExamId = e.target.value; const ex = getActiveExam(); if (ex) state.selectedSeries = asSeries(ex.seriesLabels)[0]; renderActiveTab(); };
    $('btn-refresh-admin').onclick = () => loadAdminData();
    $('btn-new-exam-top').onclick = () => openExamModal();
    $('btn-admin-logout').onclick = logout;
    // IMPORTANT: Modal NEVER closes on backdrop click/drag — only explicit ×, Cancel, or Save!
    $('modal-close').onclick = closeModal;
    $('btn-close-lightbox').onclick = () => $('image-lightbox').classList.add('hidden');
    $('image-lightbox').onclick = (e) => { if (e.target === $('image-lightbox')) $('image-lightbox').classList.add('hidden'); };
    // Apply custom logo/name/tagline on Admin Sign-In card silently
    if (window.ExamAPI && window.ExamAPI.hasUrl()) {
      window.ExamAPI.call('getPublicPortalInfo').then(info => {
        if (info && info.branding) { state.data.branding = info.branding; applyAdminBranding(); }
      }).catch(() => {});
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
