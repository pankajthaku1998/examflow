/* =========================================================================
   ExamFlow Pro v3.0 — Dedicated Candidate Script (candidate.js)
   Uses ExamAPI from api.js. ZERO hardcoded URL, ZERO status banner, ZERO admin code.
   ========================================================================= */

(function () {
  'use strict';

  const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

  const state = {
    portal: {
      branding: { orgName: 'ExamFlow Pro', tagline: 'Candidate Examination Portal', headerNote: '', footerText: '', logoUrl: '' },
      notice: { enabled: false, title: 'Important Notice', message: '', level: 'info', buttonText: 'Okay, Got It', updatedAt: '' },
      papers: [],
      resultExams: [],
      noticeDismissedStamp: null
    },
    lastResultQuery: { rollNo: '', name: '' },
    candLookup: { matches: [], selected: null },
    cand: {
      exam: null,
      student: null,
      shiftTiming: { date: '', start: '', end: '' },
      shiftCheck: { allowed: true },
      existingAttempt: null,
      attemptToken: null,
      attempt: null,
      questions: [],
      responses: {},
      marked: [],
      currentIndex: 0,
      violationCount: 0,
      maxWarnings: 2,
      timerHandle: null,
      active: false,
      submitting: false,
      saveTimer: null,
      lastViolationTs: 0,
      lastKeyTs: 0,
      proctorModalOpen: false
    }
  };

  const $ = (id) => document.getElementById(id);
  const asArray = (val) => (Array.isArray(val) ? val : []);
  const asObject = (val) => (val && typeof val === 'object' && !Array.isArray(val) ? val : {});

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

  function formatDisplayDate(val) {
    if (!val) return '—';
    const s = String(val).trim();
    let d = null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      const p = s.split('-');
      d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    } else if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
      d = new Date(s);
    }
    if (d && !isNaN(d.getTime())) {
      return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
    }
    return s;
  }

  function formatDisplayTime(val) {
    if (!val) return '—';
    const s = String(val).trim();
    let hours = null, mins = null;
    if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(s)) {
      const p = s.split(':');
      hours = Number(p[0]);
      mins = Number(p[1]);
    } else if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
      const d = new Date(s);
      if (!isNaN(d.getTime())) {
        hours = d.getHours();
        mins = d.getMinutes();
      }
    }
    if (hours !== null && mins !== null && !isNaN(hours) && !isNaN(mins)) {
      const ampm = hours >= 12 ? 'PM' : 'AM';
      const h12 = hours % 12 || 12;
      return `${String(h12).padStart(2, '0')}:${String(mins).padStart(2, '0')} ${ampm}`;
    }
    return s;
  }

  function formatDuration(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    return [h, m, s].map(v => String(v).padStart(2, '0')).join(':');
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
    }, 3400);
  }

  function showLoading(show, text) {
    $('loading-text').textContent = text || 'Please wait…';
    $('loading-overlay').classList.toggle('hidden', !show);
  }

  function openModal(opts) {
    const dlg = $('modal-dialog');
    dlg.className = 'modal-dialog ' + (opts.size || 'narrow');
    $('modal-title').textContent = opts.title || 'Confirm';
    $('modal-body').innerHTML = opts.bodyHtml || '';
    $('modal-footer').innerHTML = opts.footerHtml || '';
    $('modal-backdrop').classList.remove('hidden');
  }

  function closeModal() {
    $('modal-backdrop').classList.add('hidden');
  }

  function showView(viewId) {
    ['view-login', 'view-result', 'view-instructions', 'view-exam', 'view-receipt'].forEach(id => {
      $(id).classList.toggle('hidden', id !== viewId);
    });
    document.body.classList.toggle('exam-locked', viewId === 'view-exam');
    // NEVER show notice popup during active exam or instructions
    if (viewId === 'view-exam' || viewId === 'view-instructions') {
      if ($('notice-popup-backdrop')) $('notice-popup-backdrop').classList.add('hidden');
    }
  }

  function openLightbox(src) {
    if (!src) return;
    $('lightbox-img').src = src;
    $('image-lightbox').classList.remove('hidden');
  }

  function api(action, payload) {
    if (!window.ExamAPI) {
      return Promise.reject(new Error('Configuration file (api.js) could not be loaded.'));
    }
    return window.ExamAPI.call(action, payload);
  }

  // -----------------------------------------------------------------------
  // Public Branding, Important Notice Popup & PDF Papers Library
  // -----------------------------------------------------------------------
  function setLogoSlot(elId, logoUrl, radius) {
    const el = $(elId);
    if (!el) return;
    if (logoUrl) {
      el.style.background = '#ffffff';
      el.innerHTML = `<img src="${esc(logoUrl)}" alt="Logo" style="width:100%;height:100%;object-fit:contain;border-radius:${radius || 8}px" />`;
    }
  }

  function applyPortalBranding() {
    const b = asObject(state.portal.branding);
    const org = b.orgName || 'ExamFlow Pro';
    const tag = b.tagline || 'Candidate Examination Portal';
    const footer = b.footerText || '';

    document.title = org + ' — Examination Portal';
    if ($('portal-brand-name')) $('portal-brand-name').textContent = org;
    if ($('portal-brand-tagline')) $('portal-brand-tagline').textContent = tag;
    if ($('instr-brand-name')) $('instr-brand-name').textContent = org;
    if ($('instr-brand-tagline')) $('instr-brand-tagline').textContent = tag;
    if ($('res-brand-name')) $('res-brand-name').textContent = org;
    if ($('res-brand-tagline')) $('res-brand-tagline').textContent = b.tagline ? b.tagline + ' · Result Portal' : 'Result Portal';

    setLogoSlot('portal-brand-logo', b.logoUrl, 10);
    setLogoSlot('instr-brand-logo', b.logoUrl, 7);
    setLogoSlot('res-brand-logo', b.logoUrl, 7);

    if ($('portal-footer-text')) $('portal-footer-text').textContent = footer;
    if ($('result-footer-text')) $('result-footer-text').textContent = footer;

    const papers = asArray(state.portal.papers);
    const badge = $('papers-count-badge');
    if (badge) {
      badge.textContent = String(papers.length);
      badge.classList.toggle('hidden', papers.length === 0);
    }
  }

  function maybeShowNoticePopup() {
    if (state.cand.active) return; // NEVER interrupt an active exam!
    const loginVisible = $('view-login') && !$('view-login').classList.contains('hidden');
    if (!loginVisible) return;
    const n = asObject(state.portal.notice);
    if (!n.enabled || !n.message) return;
    const stamp = String(n.updatedAt || n.title + ':' + n.message);
    if (state.portal.noticeDismissedStamp === stamp) return;

    const lvl = n.level || 'info';
    const badgeCls = lvl === 'urgent' ? 'badge-danger' : lvl === 'warning' ? 'badge-warning' : 'badge-primary';
    $('notice-popup-title').textContent = n.title || 'Important Notice';
    $('notice-popup-badge').className = 'badge ' + badgeCls;
    $('notice-popup-badge').textContent = lvl.toUpperCase() + ' NOTICE';
    $('notice-popup-body').textContent = n.message;
    $('btn-notice-dismiss').textContent = n.buttonText || 'Okay, Got It';
    if ($('btn-notice-open-papers')) {
      $('btn-notice-open-papers').classList.toggle('hidden', asArray(state.portal.papers).length === 0);
    }
    $('notice-popup-backdrop').classList.remove('hidden');
  }

  function dismissNoticePopup() {
    const n = asObject(state.portal.notice);
    state.portal.noticeDismissedStamp = String(n.updatedAt || n.title + ':' + n.message);
    $('notice-popup-backdrop').classList.add('hidden');
  }

  async function loadPublicPortalInfo() {
    if (!window.ExamAPI || !window.ExamAPI.hasUrl()) return;
    try {
      const info = await api('getPublicPortalInfo');
      if (info && typeof info === 'object') {
        state.portal.branding = asObject(info.branding);
        state.portal.notice = asObject(info.notice);
        state.portal.papers = asArray(info.papers);
        state.portal.resultExams = asArray(info.resultExams);
        applyPortalBranding();
      }
    } catch (_) {
      // Silently stay clean on candidate landing screen — no connecting message!
    }
  }

  function openPapersModal() {
    const papers = asArray(state.portal.papers);
    const listHtml = papers.length
      ? `<div class="pdf-list">${papers.map(p => `
          <div class="pdf-card">
            <div class="pdf-card-icon">PDF</div>
            <div class="pdf-card-meta">
              <strong>${esc(p.title)}</strong>
              ${p.description ? `<p>${esc(p.description)}</p>` : ''}
              <span>Updated ${formatDateTime(p.updatedAt || p.createdAt)}</span>
            </div>
            <div class="section-actions">
              <a class="btn btn-outline btn-xs" href="${esc(p.fileUrl)}" target="_blank" rel="noopener">View</a>
              <a class="btn btn-primary btn-xs" href="${esc(p.downloadUrl || p.fileUrl)}" target="_blank" rel="noopener">Download</a>
            </div>
          </div>`).join('')}</div>`
      : `<div class="empty-state" style="padding:26px 16px"><h4>No PDF papers published yet</h4><p>Question papers and official notices posted by your administrator will appear here.</p></div>`;

    openModal({
      title: 'Notifications & PDF Papers',
      size: 'wide',
      bodyHtml: listHtml,
      footerHtml: `<button type="button" class="btn btn-outline" onclick="CandidateApp.closeModal()">Close</button>`
    });
  }

  // -----------------------------------------------------------------------
  // Result Portal & Full Response Sheet View
  // -----------------------------------------------------------------------
  function renderResultSearchForm(errorMsg, choices) {
    const openExams = asArray(state.portal.resultExams);
    const statusHtml = openExams.length
      ? `<div class="form-alert success" style="font-size:12.5px">Results currently open: <strong>${openExams.map(e => esc(e.title)).join(', ')}</strong></div>`
      : `<div class="form-alert info" style="font-size:12.5px">Enter your Roll Number and Full Name as registered. Results appear here once the Result Portal is opened by the administrator.</div>`;

    const choicesHtml = asArray(choices).length
      ? `<div class="exam-choice-list" style="margin-top:14px">${asArray(choices).map(c => `
          <button type="button" class="exam-choice-btn" onclick="CandidateApp.fetchResultForExam('${esc(c.examId)}')">
            <strong>${esc(c.examTitle)}</strong>
            <span>Exam ID: <b>${esc(c.examCode)}</b>${c.subject ? ' · ' + esc(c.subject) : ''}</span>
          </button>`).join('')}</div>`
      : '';

    $('result-portal-container').innerHTML = `
      <div class="card" style="max-width:540px;margin:0 auto">
        <div class="card-header">
          <div>
            <h2 style="margin:0;font-size:19px">Student Result Portal</h2>
            <p>View your official scorecard and full response sheet</p>
          </div>
        </div>
        <div class="card-body">
          ${statusHtml}
          <form id="form-result-lookup">
            <div class="form-group">
              <label for="res-roll-no">Roll Number *</label>
              <input type="text" id="res-roll-no" required value="${esc(state.lastResultQuery.rollNo)}" placeholder="Enter your Roll Number" style="text-transform:uppercase;font-weight:700" />
            </div>
            <div class="form-group">
              <label for="res-full-name">Full Name (as registered) *</label>
              <input type="text" id="res-full-name" required value="${esc(state.lastResultQuery.name)}" placeholder="Enter your full name" />
            </div>
            ${errorMsg ? `<div class="form-alert error">${esc(errorMsg)}</div>` : ''}
            <button type="submit" class="btn btn-primary btn-block btn-lg">View Result &amp; Response Sheet →</button>
          </form>
          ${choicesHtml}
        </div>
      </div>`;

    $('form-result-lookup').onsubmit = async (e) => {
      e.preventDefault();
      state.lastResultQuery.rollNo = $('res-roll-no').value.trim().toUpperCase();
      state.lastResultQuery.name = $('res-full-name').value.trim();
      await fetchCandidateResult('');
    };
  }

  async function fetchCandidateResult(examId) {
    showLoading(true, 'Fetching your result…');
    try {
      const res = await api('lookupCandidateResult', {
        rollNo: state.lastResultQuery.rollNo,
        name: state.lastResultQuery.name,
        examId: examId || ''
      });
      if (res.multiple && asArray(res.choices).length) {
        renderResultSearchForm('Multiple published exams matched. Select one below:', res.choices);
      } else {
        if (res.branding) state.portal.branding = asObject(res.branding);
        renderResultSheet(res);
      }
    } catch (err) {
      renderResultSearchForm(err.message);
    } finally {
      showLoading(false);
    }
  }

  function renderResultSheet(data) {
    const b = asObject(data.branding || state.portal.branding);
    const ex = asObject(data.exam);
    const st = asObject(data.student);
    const att = asObject(data.attempt);
    const sheet = asArray(data.responseSheet);
    const passed = Boolean(att.passed);

    const responseItemsHtml = sheet.map(item => {
      const stCls = item.status === 'CORRECT' ? 'badge-success' : item.status === 'WRONG' ? 'badge-danger' : 'badge-slate';
      const optsHtml = asArray(item.options).map((opt, oi) => {
        const isCorrect = oi === Number(item.correctIndex);
        const isSelected = oi === Number(item.selectedIndex);
        let cls = 'resp-opt';
        if (isCorrect) cls += ' is-correct';
        if (isSelected && !isCorrect) cls += ' is-wrong';
        return `<div class="${cls}"><strong>(${LETTERS[oi] || oi + 1})</strong> ${esc(opt)} ${isCorrect ? '<span class="opt-tag ok">Correct Answer</span>' : ''} ${isSelected ? '<span class="opt-tag sel">Your Choice</span>' : ''}</div>`;
      }).join('');
      return `
        <div class="resp-q">
          <div class="resp-q-head">
            <span class="resp-q-num">Q${item.number}. ${esc(item.text)}</span>
            <div class="section-actions">
              <span class="badge ${stCls}">${esc(item.status)}</span>
              <span class="badge badge-slate tabular">${item.marksAwarded > 0 ? '+' : ''}${item.marksAwarded} / ${item.maxMarks}</span>
            </div>
          </div>
          ${item.imageUrl ? `<img class="resp-q-img" src="${esc(item.imageUrl)}" alt="Question Figure" onclick="CandidateApp.openLightbox(this.src)" />` : ''}
          <div class="resp-opts">${optsHtml}</div>
          ${item.explanation ? `<div class="resp-exp"><strong>Explanation:</strong> ${esc(item.explanation)}</div>` : ''}
        </div>`;
    }).join('');

    $('result-portal-container').innerHTML = `
      <div class="no-print" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:14px">
        <button type="button" class="btn btn-outline btn-sm" onclick="CandidateApp.openResultPortal()">← Check Another Result</button>
        <button type="button" class="btn btn-primary btn-sm" onclick="CandidateApp.downloadResultPdf('${esc(ex.examCode)}', '${esc(st.rollNo)}')">Download Result &amp; Response Sheet PDF</button>
      </div>

      <div class="paper-sheet" id="candidate-result-sheet">
        <div class="paper-brand-bar">
          ${b.logoUrl ? `<img class="paper-brand-logo" src="${esc(b.logoUrl)}" alt="Logo" />` : ''}
          <div>
            <div class="paper-brand-org">${esc(b.orgName || 'ExamFlow Pro')}</div>
            ${b.tagline ? `<div class="paper-brand-tag">${esc(b.tagline)}</div>` : ''}
            ${b.headerNote ? `<div class="paper-brand-note">${esc(b.headerNote)}</div>` : ''}
          </div>
        </div>
        <div class="paper-header">
          <h2>${esc(ex.title)}</h2>
          <div style="margin-top:4px;font-size:13px;font-weight:700;color:var(--primary)">OFFICIAL RESULT &amp; CANDIDATE RESPONSE SHEET</div>
        </div>

        <div class="result-meta-grid">
          <div><span>Candidate Name</span><strong>${esc(st.name)}</strong></div>
          <div><span>Roll Number</span><strong>${esc(st.rollNo)}</strong></div>
          <div><span>Post / Class</span><strong>${esc(st.postOrClass || '—')}</strong></div>
          <div><span>Exam ID / Series</span><strong>${esc(ex.examCode)} · Series ${esc(st.seriesCode)}</strong></div>
          <div><span>Shift</span><strong>Shift ${Number(st.shiftNumber || 1)}</strong></div>
          <div><span>Submission</span><strong>${esc(String(att.status || '').replace(/_/g, ' '))}</strong></div>
        </div>

        <div class="result-score-banner ${passed ? 'pass' : 'fail'}">
          <div>
            <div class="rsb-label">Final Score</div>
            <div class="rsb-val tabular">${Number(att.finalScore || 0)} <span>/ ${Number(att.maxScore || 0)}</span></div>
          </div>
          <div>
            <div class="rsb-label">Percentage</div>
            <div class="rsb-val tabular">${Number(att.percentage || 0)}%</div>
          </div>
          <div>
            <div class="rsb-label">Result</div>
            <div class="rsb-status">${passed ? 'PASS' : 'FAIL'}</div>
          </div>
        </div>

        <div class="instr-meta-grid" style="margin-bottom:22px">
          <div class="instr-stat"><span>Correct</span><strong style="color:var(--success)">${Number(att.correctCount || 0)} (+${Number(att.positiveScore || 0)})</strong></div>
          <div class="instr-stat"><span>Wrong</span><strong style="color:var(--danger)">${Number(att.wrongCount || 0)} (−${Number(att.negativeScore || 0)})</strong></div>
          <div class="instr-stat"><span>Unattempted</span><strong>${Number(att.unattemptedCount || 0)}</strong></div>
          <div class="instr-stat"><span>Warnings</span><strong>${Number(att.violationCount || 0)}</strong></div>
        </div>

        <h3 style="margin:0 0 10px;font-size:15px;border-bottom:1px solid var(--border);padding-bottom:6px">Question-by-Question Response Sheet</h3>
        ${responseItemsHtml}
        ${b.footerText ? `<div class="paper-footer">${esc(b.footerText)}</div>` : ''}
      </div>`;
  }

  function openResultPortal() {
    showView('view-result');
    renderResultSearchForm('');
  }

  function downloadResultPdf(examCode, rollNo) {
    const sheet = $('candidate-result-sheet');
    if (!sheet) return;
    const win = window.open('', '_blank', 'width=920,height=720');
    if (!win) { window.print(); return; }
    win.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${esc(examCode)}_${esc(rollNo)}_Result</title>
      <style>
        body{font-family:Inter,Arial,sans-serif;color:#0f172a;margin:22px 28px;font-size:12.5px;line-height:1.45}
        .paper-brand-bar{display:flex;align-items:center;justify-content:center;gap:14px;text-align:center;margin-bottom:8px}
        .paper-brand-logo{height:52px;max-width:110px;object-fit:contain}
        .paper-brand-org{font-size:18px;font-weight:800}
        .paper-brand-tag{font-size:12px;color:#475569;font-weight:600}
        .paper-brand-note{font-size:11px;color:#64748b}
        .paper-header{text-align:center;border-bottom:2px solid #0f172a;padding-bottom:10px;margin-bottom:14px}
        .paper-header h2{margin:0;font-size:17px}
        .result-meta-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:12px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:10px 12px}
        .result-meta-grid span{display:block;font-size:10px;text-transform:uppercase;color:#64748b;font-weight:700}
        .result-score-banner{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;padding:12px;border-radius:8px;text-align:center;margin-bottom:12px;border:1.5px solid #047857;background:#ecfdf5}
        .result-score-banner.fail{border-color:#b91c1c;background:#fef2f2}
        .rsb-label{font-size:10px;text-transform:uppercase;font-weight:700;color:#475569}
        .rsb-val{font-size:20px;font-weight:800}
        .rsb-val span{font-size:13px;color:#475569}
        .rsb-status{font-size:18px;font-weight:800}
        .instr-meta-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:14px}
        .instr-stat{border:1px solid #cbd5e1;border-radius:6px;padding:8px;text-align:center}
        .instr-stat span{display:block;font-size:10px;text-transform:uppercase;color:#64748b;font-weight:700}
        .resp-q{padding:10px 0;border-bottom:1px solid #e2e8f0;page-break-inside:avoid;break-inside:avoid}
        .resp-q-head{display:flex;justify-content:space-between;gap:10px;font-weight:600;margin-bottom:6px}
        .resp-q-img{max-width:240px;max-height:140px;border:1px solid #cbd5e1;border-radius:4px;margin:5px 0;display:block}
        .resp-opts{display:grid;grid-template-columns:1fr 1fr;gap:4px 12px}
        .resp-opt{padding:4px 8px;border:1px solid #e2e8f0;border-radius:4px;font-size:11.5px}
        .resp-opt.is-correct{background:#ecfdf5;border-color:#6ee7b7;color:#065f46;font-weight:600}
        .resp-opt.is-wrong{background:#fef2f2;border-color:#fca5a5;color:#991b1b}
        .opt-tag{font-size:9.5px;font-weight:700;padding:1px 5px;border-radius:999px;margin-left:4px}
        .opt-tag.ok{background:#047857;color:#fff}
        .opt-tag.sel{background:#1e40af;color:#fff}
        .resp-exp{margin-top:5px;font-size:11px;color:#475569;font-style:italic}
        .badge{display:inline-block;padding:2px 7px;border-radius:999px;font-size:10px;font-weight:700;border:1px solid #cbd5e1;margin-left:4px}
        .badge-success{background:#ecfdf5;color:#047857;border-color:#6ee7b7}
        .badge-danger{background:#fef2f2;color:#b91c1c;border-color:#fca5a5}
        .paper-footer{margin-top:18px;padding-top:8px;border-top:1px solid #cbd5e1;text-align:center;font-size:10.5px;color:#64748b}
        .pdf-tip{background:#eff6ff;border:1px solid #bfdbfe;color:#1e40af;padding:9px 12px;border-radius:7px;margin-bottom:14px;display:flex;justify-content:space-between;align-items:center}
        @media print{.pdf-tip{display:none!important} body{margin:8mm 10mm}}
      </style></head><body>
      <div class="pdf-tip"><span>Choose <strong>"Save as PDF"</strong> to download your official scorecard &amp; response sheet.</span><button onclick="window.print()" style="padding:5px 12px;border:none;border-radius:6px;background:#1e40af;color:#fff;font-weight:700;cursor:pointer">Save as PDF</button></div>
      ${sheet.innerHTML}
      <script>window.onload=function(){setTimeout(function(){window.print();},350);};<\/script>
      </body></html>`);
    win.document.close();
  }

  // -----------------------------------------------------------------------
  // Two-Step Candidate Login: Roll No -> Verify Screen -> PIN
  // -----------------------------------------------------------------------
  function showStep(step) {
    $('form-candidate-roll').classList.toggle('hidden', step !== 'roll');
    $('cand-exam-chooser').classList.toggle('hidden', step !== 'choose');
    $('form-candidate-verify').classList.toggle('hidden', step !== 'verify');
  }

  function renderVerifyCard(match) {
    state.candLookup.selected = match;
    const timing = asObject(match.shiftTiming);

    $('cand-verify-card').innerHTML = `
      <div class="verify-row"><span>Candidate Name</span><strong>${esc(match.name)}</strong></div>
      <div class="verify-row"><span>Roll Number</span><strong>${esc(match.rollNo)}</strong></div>
      <div class="verify-row"><span>Post Applied / Class</span><strong>${esc(match.postOrClass || 'Not Specified')}</strong></div>
      <div class="verify-row"><span>Exam Name</span><strong>${esc(match.examTitle)}</strong></div>
      <div class="verify-row"><span>Exam ID</span><strong><code style="background:#e0e7ff;color:#1e3a8a;padding:2px 8px;border-radius:5px">${esc(match.examCode)}</code></strong></div>
      <div class="verify-row"><span>Shift</span><strong>Shift ${Number(match.shiftNumber || 1)}</strong></div>
      <div class="verify-row"><span>Exam Date</span><strong>${esc(formatDisplayDate(timing.date))}</strong></div>
      <div class="verify-row"><span>Exam Time</span><strong>${esc(formatDisplayTime(timing.start))} – ${esc(formatDisplayTime(timing.end))}</strong></div>
      <div class="verify-row"><span>Paper Series</span><strong><span class="badge badge-indigo">Series ${esc(match.seriesCode || 'A')}</span></strong></div>
    `;

    const pinSection = $('cand-verify-pin-section');
    if (match.alreadySubmitted) {
      pinSection.innerHTML = `
        <div class="form-alert ${match.submittedStatus === 'AUTO_SUBMITTED' ? 'error' : 'success'}" style="margin-top:14px;margin-bottom:0">
          <strong>This examination has already been completed (${esc(String(match.submittedStatus || 'SUBMITTED').replace(/_/g, ' '))}).</strong><br/>
          Please contact your invigilator if you need assistance.
        </div>`;
    } else {
      pinSection.innerHTML = `
        <div class="form-group" style="margin-top:14px">
          <label for="cand-pin">${match.pinRequired ? 'Enter Access PIN to Continue' : 'Click Below to Continue'}</label>
          <input type="password" id="cand-pin" placeholder="${match.pinRequired ? 'Enter your PIN' : 'No PIN required'}" autocomplete="off" style="font-weight:700;letter-spacing:0.15em;text-align:center;font-size:16px" ${match.pinRequired ? 'required' : ''} />
        </div>
        <div id="cand-verify-error" class="form-alert error hidden"></div>
        <button type="submit" class="btn btn-success btn-block btn-lg">Verify PIN &amp; Continue →</button>
      `;
    }

    showStep('verify');
    if ($('cand-pin') && !match.alreadySubmitted) $('cand-pin').focus();
  }

  function renderExamChooser(matches) {
    const list = asArray(matches);
    $('cand-exam-list').innerHTML = list.map((m, i) => `
      <button type="button" class="exam-choice-btn" onclick="CandidateApp.chooseMatch(${i})">
        <strong>${esc(m.examTitle)}</strong>
        <span>Exam ID: <b>${esc(m.examCode)}</b> · ${esc(m.postOrClass || 'Candidate')} · Shift ${Number(m.shiftNumber || 1)}</span>
      </button>
    `).join('');
    showStep('choose');
  }

  // -----------------------------------------------------------------------
  // Instructions Screen
  // -----------------------------------------------------------------------
  function renderInstructionsView() {
    const exam = asObject(state.cand.exam);
    const student = asObject(state.cand.student);
    const timing = asObject(state.cand.shiftTiming);
    const shiftCheck = asObject(state.cand.shiftCheck);
    const existing = state.cand.existingAttempt;
    const isSubmitted = existing && existing.status && existing.status !== 'IN_PROGRESS';

    let actionArea = '';
    if (isSubmitted) {
      actionArea = `
        <div class="form-alert ${existing.status === 'AUTO_SUBMITTED' ? 'error' : 'success'}">
          <strong>You have already completed this exam (${esc(String(existing.status).replace(/_/g, ' '))}).</strong><br/>
          Submitted: ${formatDateTime(existing.submittedAt)}
        </div>
        <button class="btn btn-outline btn-block" onclick="CandidateApp.signOut()">Return to Sign In</button>`;
    } else if (shiftCheck.allowed === false) {
      actionArea = `
        <div class="form-alert warning"><strong>Shift Not Open:</strong> ${esc(shiftCheck.message || 'Please wait for your assigned shift window.')}</div>
        <button class="btn btn-outline btn-block" onclick="CandidateApp.signOut()">Return to Sign In</button>`;
    } else if (!Number(exam.totalQuestions || 0)) {
      actionArea = `<div class="form-alert warning">The question paper is not published yet. Please wait for the invigilator.</div>`;
    } else {
      actionArea = `
        <label class="checkbox-line" style="padding:12px 14px;background:var(--danger-bg);border:1px solid var(--danger-border);border-radius:10px;margin-bottom:16px">
          <input type="checkbox" id="chk-agree-rules" />
          <span style="font-size:13px;color:var(--danger)"><strong>I have read and agree to follow all examination rules.</strong> I will use only the mouse and remain on the exam screen until submission.</span>
        </label>
        <button class="btn btn-primary btn-lg btn-block" id="btn-start-exam" disabled>Enter Fullscreen &amp; Start Exam →</button>`;
    }

    $('instructions-container').innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 style="margin:0;font-size:20px">${esc(exam.title)}</h2>
            <p>${esc(exam.subject || 'Examination')} · Exam ID: <strong>${esc(exam.examCode)}</strong></p>
          </div>
          <span class="badge badge-indigo" style="font-size:13px;padding:5px 12px">Series ${esc(student.seriesCode || 'A')}</span>
        </div>
        <div class="card-body">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:12px 16px;background:var(--primary-soft);border:1px solid var(--primary-border);border-radius:10px">
            <div>
              <strong style="color:var(--primary)">${esc(student.name)}</strong>
              <span style="color:var(--text-secondary);font-size:13px"> · Roll No: <strong>${esc(student.rollNo)}</strong> · ${esc(student.postOrClass || 'Candidate')}</span>
            </div>
            <div style="font-size:13px;color:var(--text-secondary)">
              <strong>Shift ${Number(student.shiftNumber || 1)}</strong> &nbsp;|&nbsp; <strong>Date:</strong> ${esc(formatDisplayDate(timing.date))} &nbsp;|&nbsp; <strong>Time:</strong> ${esc(formatDisplayTime(timing.start))} – ${esc(formatDisplayTime(timing.end))}
            </div>
          </div>

          <div class="instr-meta-grid">
            <div class="instr-stat"><span>Questions</span><strong>${Number(exam.totalQuestions || 0)}</strong></div>
            <div class="instr-stat"><span>Duration</span><strong>${Number(exam.durationMinutes || 0)} Minutes</strong></div>
            <div class="instr-stat"><span>Marking</span><strong>+${exam.defaultMarks || 0} / ${exam.negativeEnabled ? '-' + (exam.negativeMarks || 0) : 'No Neg'}</strong></div>
            <div class="instr-stat"><span>Warnings Allowed</span><strong style="color:var(--danger)">${Number(exam.maxWarnings || 2)} Max</strong></div>
          </div>

          ${exam.description ? `<p style="font-size:13.5px;color:var(--text-secondary)">${esc(exam.description)}</p>` : ''}

          <div class="shift-box" style="margin-bottom:18px;border-color:var(--warning-border);background:var(--warning-bg)">
            <h4 style="color:var(--warning)">Important Exam Instructions</h4>
            <ul class="rules-list">
              <li>Use <strong>only your mouse</strong> to select options, navigate questions, and submit your exam.</li>
              <li>Do <strong>not press any key on the keyboard</strong> during the exam. Pressing a key triggers a warning (${Number(exam.maxWarnings || 2)} warnings allowed — the next violation automatically submits your exam).</li>
              <li>Do <strong>not switch tabs</strong>, minimize the browser, or exit fullscreen mode.</li>
              <li>Your selected answers save automatically. The exam submits automatically when the countdown reaches <strong>00:00:00</strong>.</li>
            </ul>
          </div>

          ${actionArea}
        </div>
      </div>
    `;

    const chk = $('chk-agree-rules');
    const startBtn = $('btn-start-exam');
    if (chk && startBtn) {
      chk.onchange = () => { startBtn.disabled = !chk.checked; };
      startBtn.onclick = startExam;
    }
    showView('view-instructions');
  }

  // -----------------------------------------------------------------------
  // Active Locked Exam & Strict Proctoring Engine
  // -----------------------------------------------------------------------
  async function requestFullscreenSafe() {
    try {
      const el = document.documentElement;
      if (!document.fullscreenElement && el.requestFullscreen) await el.requestFullscreen();
    } catch (_) {}
  }

  function exitFullscreenSafe() {
    try {
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen();
    } catch (_) {}
  }

  async function startExam() {
    showLoading(true, 'Loading your question paper…');
    try {
      const res = await api('startAttempt', {
        examId: state.cand.exam.id,
        studentId: state.cand.student.id
      });
      const qs = asArray(res.questions);
      if (!qs.length) {
        throw new Error('No questions are available for this exam yet. Please contact the invigilator.');
      }

      const att = asObject(res.attempt);
      state.cand.attemptToken = res.attemptToken || '';
      state.cand.attempt = att;
      state.cand.questions = qs;
      state.cand.responses = Object.assign({}, asObject(att.responses));
      state.cand.marked = asArray(att.marked).slice();
      state.cand.violationCount = Number(att.violationCount || 0);
      state.cand.maxWarnings = Number(res.maxWarnings || (state.cand.exam && state.cand.exam.maxWarnings) || 2);
      state.cand.currentIndex = 0;
      state.cand.active = true;
      state.cand.submitting = false;
      state.cand.proctorModalOpen = false;

      await requestFullscreenSafe();

      $('exam-ui-title').textContent = state.cand.exam.title || 'Examination';
      $('exam-ui-candidate').textContent = `${state.cand.student.name} (${state.cand.student.rollNo})`;
      $('exam-ui-series').textContent = `Series ${state.cand.student.seriesCode || 'A'}`;
      $('exam-ui-shift').textContent = `Shift ${Number(state.cand.student.shiftNumber || 1)}`;
      $('exam-warning-max').textContent = String(state.cand.maxWarnings);
      updateViolationUI();

      showView('view-exam');
      renderCurrentQuestion();
      renderPalette();
      startTimer();
      attachProctoringListeners();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      showLoading(false);
    }
  }

  function updateViolationUI() {
    $('exam-warning-count').textContent = String(Math.min(state.cand.violationCount, state.cand.maxWarnings));
    $('exam-violation-pill').classList.toggle('danger', state.cand.violationCount > 0);
  }

  function renderCurrentQuestion() {
    const qs = asArray(state.cand.questions);
    const q = qs[state.cand.currentIndex];
    if (!q) return;
    const opts = asArray(q.options);
    const chosen = state.cand.responses[q.questionId];
    const isMarked = state.cand.marked.includes(q.questionId);

    $('exam-question-card').innerHTML = `
      <div class="eq-header">
        <div class="eq-number">Question ${state.cand.currentIndex + 1} of ${qs.length} ${isMarked ? '<span class="badge badge-warning" style="margin-left:6px">Marked</span>' : ''}</div>
        <div class="eq-marks">
          <span class="badge badge-success">+${q.marks} Marks</span>
          <span class="badge ${Number(q.negativeMarks) > 0 ? 'badge-danger' : 'badge-slate'}">${Number(q.negativeMarks) > 0 ? '−' + q.negativeMarks + ' Wrong' : 'No Negative'}</span>
        </div>
      </div>
      <p class="eq-text">${esc(q.text)}</p>
      ${q.imageUrl ? `<div class="eq-image-wrap"><img src="${esc(q.imageUrl)}" alt="Question Diagram" onclick="CandidateApp.openLightbox(this.src)" /><div style="font-size:11.5px;color:var(--text-muted);margin-top:4px">Click image to enlarge</div></div>` : ''}
      <div class="eq-options">
        ${opts.map((opt, idx) => `
          <button type="button" class="eq-option-card ${chosen !== undefined && Number(chosen) === Number(opt.origIdx) ? 'selected' : ''}" onclick="CandidateApp.selectOption('${esc(q.questionId)}', ${Number(opt.origIdx)})">
            <span class="eq-opt-key">${LETTERS[idx] || idx + 1}</span>
            <span>${esc(opt.text)}</span>
          </button>
        `).join('')}
      </div>
    `;

    $('btn-q-prev').disabled = state.cand.currentIndex === 0;
    $('btn-q-mark').textContent = isMarked ? 'Unmark Review' : 'Mark for Review';
    $('btn-q-next').textContent = state.cand.currentIndex === qs.length - 1 ? 'Save Answer' : 'Save & Next →';
  }

  function renderPalette() {
    const qs = asArray(state.cand.questions);
    let answered = 0, markedOnly = 0, ansMarked = 0;
    $('palette-grid').innerHTML = qs.map((q, idx) => {
      const hasAns = state.cand.responses[q.questionId] !== undefined;
      const isMark = state.cand.marked.includes(q.questionId);
      if (hasAns && isMark) { answered++; ansMarked++; }
      else if (hasAns) answered++;
      else if (isMark) markedOnly++;
      const cls = ['pal-btn'];
      if (hasAns && isMark) cls.push('ans-marked');
      else if (hasAns) cls.push('answered');
      else if (isMark) cls.push('marked');
      if (idx === state.cand.currentIndex) cls.push('current');
      return `<button type="button" class="${cls.join(' ')}" onclick="CandidateApp.jumpTo(${idx})">${idx + 1}</button>`;
    }).join('');

    $('palette-progress').textContent = `${answered} / ${qs.length} Answered`;
    $('palette-summary').innerHTML = `
      <div>Answered: <strong>${answered}</strong></div>
      <div>Remaining: <strong>${qs.length - answered}</strong></div>
      <div>Marked: <strong>${markedOnly}</strong></div>
      <div>Ans + Mark: <strong>${ansMarked}</strong></div>
    `;
  }

  function queueSave() {
    $('exam-save-status').textContent = 'Saving…';
    $('exam-save-status').style.color = 'var(--warning)';
    clearTimeout(state.cand.saveTimer);
    state.cand.saveTimer = setTimeout(async () => {
      if (!state.cand.active) return;
      try {
        await api('saveResponse', {
          attemptToken: state.cand.attemptToken,
          responses: state.cand.responses,
          marked: state.cand.marked
        });
        $('exam-save-status').textContent = 'All responses saved';
        $('exam-save-status').style.color = 'var(--success)';
      } catch (_) {
        $('exam-save-status').textContent = 'Retrying save…';
      }
    }, 350);
  }

  function startTimer() {
    clearInterval(state.cand.timerHandle);
    const endsAtMs = new Date(state.cand.attempt.endsAt).getTime();
    const tick = () => {
      if (!state.cand.active) return clearInterval(state.cand.timerHandle);
      const remaining = endsAtMs - Date.now();
      $('exam-timer').textContent = formatDuration(remaining);
      $('exam-timer-pill').classList.toggle('urgent', remaining <= 300000);
      if (remaining <= 0) {
        clearInterval(state.cand.timerHandle);
        finalizeExam('AUTO_TIME_UP', 'Examination timer expired.');
      }
    };
    tick();
    state.cand.timerHandle = setInterval(tick, 1000);
  }

  function onExamKeyDown(e) {
    if (!state.cand.active || state.cand.submitting) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    const now = Date.now();
    if (now - state.cand.lastKeyTs < 450) return;
    state.cand.lastKeyTs = now;
    const label = e.key === ' ' ? 'Space' : (e.key || e.code || 'Unknown Key');
    triggerViolation('KEY_PRESS', `Keyboard key pressed: "${label}"`);
  }

  function onExamVisibilityChange() {
    if (!state.cand.active || state.cand.submitting) return;
    if (document.hidden) triggerViolation('TAB_SWITCH', 'Tab switch detected');
  }

  function onExamWindowBlur() {
    if (!state.cand.active || state.cand.submitting) return;
    triggerViolation('WINDOW_BLUR', 'Exam window lost focus');
  }

  function onExamFullscreenChange() {
    if (!state.cand.active || state.cand.submitting) return;
    const isFs = Boolean(document.fullscreenElement);
    $('fullscreen-overlay').classList.toggle('hidden', isFs || state.cand.proctorModalOpen);
    if (!isFs) triggerViolation('FULLSCREEN_EXIT', 'Exited fullscreen mode');
  }

  function onBlockEvent(e) {
    if (!state.cand.active) return;
    e.preventDefault();
    e.stopPropagation();
  }

  function onBeforeUnload(e) {
    if (state.cand.active && !state.cand.submitting) {
      e.preventDefault();
      e.returnValue = 'Leaving this page violates examination rules.';
      return e.returnValue;
    }
  }

  function attachProctoringListeners() {
    document.addEventListener('keydown', onExamKeyDown, true);
    document.addEventListener('visibilitychange', onExamVisibilityChange);
    window.addEventListener('blur', onExamWindowBlur);
    document.addEventListener('fullscreenchange', onExamFullscreenChange);
    ['contextmenu', 'copy', 'cut', 'paste', 'dragstart'].forEach(ev => {
      document.addEventListener(ev, onBlockEvent, true);
    });
    window.addEventListener('beforeunload', onBeforeUnload);
  }

  function detachProctoringListeners() {
    document.removeEventListener('keydown', onExamKeyDown, true);
    document.removeEventListener('visibilitychange', onExamVisibilityChange);
    window.removeEventListener('blur', onExamWindowBlur);
    document.removeEventListener('fullscreenchange', onExamFullscreenChange);
    ['contextmenu', 'copy', 'cut', 'paste', 'dragstart'].forEach(ev => {
      document.removeEventListener(ev, onBlockEvent, true);
    });
    window.removeEventListener('beforeunload', onBeforeUnload);
  }

  async function triggerViolation(type, detail) {
    if (!state.cand.active || state.cand.submitting) return;
    const now = Date.now();
    if (now - state.cand.lastViolationTs < 1200) return;
    state.cand.lastViolationTs = now;

    state.cand.violationCount += 1;
    updateViolationUI();

    try {
      const res = await api('logViolation', {
        attemptToken: state.cand.attemptToken,
        type, detail,
        responses: state.cand.responses,
        marked: state.cand.marked
      });
      state.cand.violationCount = Number(res.violationCount || state.cand.violationCount);
      updateViolationUI();

      if (res.autoSubmitted) {
        state.cand.active = false;
        state.cand.submitting = true;
        clearInterval(state.cand.timerHandle);
        detachProctoringListeners();
        $('proctor-warning-modal').classList.add('hidden');
        $('fullscreen-overlay').classList.add('hidden');
        exitFullscreenSafe();
        renderReceipt(asObject(res.attempt));
        return;
      }
    } catch (_) {
      if (state.cand.violationCount > state.cand.maxWarnings) {
        finalizeExam('AUTO_SUBMITTED', `Exceeded ${state.cand.maxWarnings} warnings (${type})`);
        return;
      }
    }

    const w = state.cand.violationCount;
    const max = state.cand.maxWarnings;
    const isFinal = w >= max;
    $('proctor-modal-badge').textContent = isFinal ? `WARNING ${w} OF ${max} — FINAL WARNING` : `WARNING ${w} OF ${max}`;
    $('proctor-modal-title').textContent = type === 'KEY_PRESS'
      ? 'Keyboard Press Detected'
      : (type === 'TAB_SWITCH' || type === 'WINDOW_BLUR' ? 'Tab Switch Detected' : 'Fullscreen Exit Detected');
    $('proctor-modal-msg').textContent = isFinal
      ? 'This is your FINAL warning. One more violation will immediately auto-submit your exam.'
      : `Please use ONLY your mouse and stay on the exam screen. After ${max} warnings, your exam will submit automatically.`;
    $('proctor-modal-detail').textContent = detail;
    state.cand.proctorModalOpen = true;
    $('fullscreen-overlay').classList.add('hidden');
    $('proctor-warning-modal').classList.remove('hidden');
  }

  function confirmSubmit() {
    const total = asArray(state.cand.questions).length;
    const answered = Object.keys(asObject(state.cand.responses)).length;
    const marked = asArray(state.cand.marked).length;
    openModal({
      title: 'Confirm Final Submission',
      size: 'narrow',
      bodyHtml: `
        <p style="margin-top:0;font-size:14px;color:var(--text-secondary)">Once submitted, you cannot modify your responses.</p>
        <div class="receipt-stats" style="margin:16px 0 0">
          <div class="r-stat"><span>Answered</span><strong style="color:var(--success)">${answered}</strong></div>
          <div class="r-stat"><span>Unanswered</span><strong style="color:var(--warning)">${total - answered}</strong></div>
          <div class="r-stat"><span>Marked</span><strong>${marked}</strong></div>
        </div>`,
      footerHtml: `
        <button class="btn btn-outline" onclick="CandidateApp.closeModal()">Continue Exam</button>
        <button class="btn btn-success" id="btn-confirm-final-submit">Yes, Submit Now</button>`
    });
    $('btn-confirm-final-submit').onclick = () => {
      closeModal();
      finalizeExam('SUBMITTED', 'Submitted by candidate');
    };
  }

  async function finalizeExam(status, reason) {
    if (state.cand.submitting) return;
    state.cand.submitting = true;
    state.cand.active = false;
    clearInterval(state.cand.timerHandle);
    clearTimeout(state.cand.saveTimer);
    detachProctoringListeners();
    $('proctor-warning-modal').classList.add('hidden');
    $('fullscreen-overlay').classList.add('hidden');
    exitFullscreenSafe();

    showLoading(true, 'Submitting your examination…');
    try {
      const res = await api('submitAttempt', {
        attemptToken: state.cand.attemptToken,
        responses: state.cand.responses,
        marked: state.cand.marked,
        status,
        reason
      });
      renderReceipt(asObject(res.attempt));
    } catch (e) {
      toast('Submission error: ' + e.message, 'error');
      state.cand.submitting = false;
    } finally {
      showLoading(false);
    }
  }

  function renderReceipt(attempt) {
    const statusStr = String(attempt.status || 'SUBMITTED');
    const isAuto = statusStr === 'AUTO_SUBMITTED';
    const attempted = Number(attempt.correctCount || 0) + Number(attempt.wrongCount || 0);
    const unattempted = Number(attempt.unattemptedCount || 0);
    const warnings = Number(attempt.violationCount || 0);

    $('receipt-card').innerHTML = `
      <div class="receipt-icon ${isAuto ? 'auto' : ''}">
        ${isAuto
          ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`
          : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="20 6 9 17 4 12"/></svg>`}
      </div>
      <span class="badge ${isAuto ? 'badge-danger' : 'badge-success'}" style="margin-bottom:10px">${esc(statusStr.replace(/_/g, ' '))}</span>
      <h2 style="margin:0 0 6px;font-size:22px">${isAuto ? 'Exam Auto-Submitted' : 'Examination Submitted'}</h2>
      <p style="margin:0;font-size:13.5px;color:var(--text-secondary)">${esc(attempt.submitReason || '')}</p>
      <div class="receipt-stats">
        <div class="r-stat"><span>Attempted</span><strong>${attempted}</strong></div>
        <div class="r-stat"><span>Unattempted</span><strong>${unattempted}</strong></div>
        <div class="r-stat"><span>Warnings</span><strong style="color:${warnings ? 'var(--danger)' : 'var(--success)'}">${warnings}</strong></div>
      </div>
      <div class="shift-box" style="text-align:left;margin-bottom:20px;font-size:13px">
        <div style="display:flex;justify-content:space-between;margin-bottom:5px"><span style="color:var(--text-muted)">Reference ID</span><strong>${esc(attempt.id || '—')}</strong></div>
        <div style="display:flex;justify-content:space-between;margin-bottom:5px"><span style="color:var(--text-muted)">Candidate</span><strong>${esc(attempt.studentName || '')} (${esc(attempt.rollNo || '')})</strong></div>
        <div style="display:flex;justify-content:space-between;margin-bottom:5px"><span style="color:var(--text-muted)">Series / Shift</span><strong>Series ${esc(attempt.seriesCode || 'A')} · Shift ${Number(attempt.shiftNumber || 1)}</strong></div>
        <div style="display:flex;justify-content:space-between"><span style="color:var(--text-muted)">Submitted At</span><strong>${formatDateTime(attempt.submittedAt)}</strong></div>
      </div>
      <p style="font-size:12.5px;color:var(--text-muted);margin:0 0 18px">Your responses have been recorded safely. You may now leave the examination screen.</p>
      <button class="btn btn-primary btn-block" onclick="CandidateApp.signOut()">Finish</button>
    `;
    showView('view-receipt');
  }

  function signOut() {
    clearInterval(state.cand.timerHandle);
    detachProctoringListeners();
    exitFullscreenSafe();
    state.cand.active = false;
    state.cand.attemptToken = null;
    state.candLookup = { matches: [], selected: null };
    $('cand-roll-no').value = '';
    $('cand-roll-error').classList.add('hidden');
    showStep('roll');
    showView('view-login');
  }

  window.CandidateApp = {
    closeModal,
    openLightbox,
    signOut,
    openResultPortal,
    openPapersModal,
    fetchResultForExam: fetchCandidateResult,
    downloadResultPdf,
    chooseMatch(i) {
      const m = asArray(state.candLookup.matches)[i];
      if (m) renderVerifyCard(m);
    },
    selectOption(questionId, origIdx) {
      state.cand.responses[questionId] = origIdx;
      renderCurrentQuestion();
      renderPalette();
      queueSave();
    },
    jumpTo(idx) {
      state.cand.currentIndex = idx;
      renderCurrentQuestion();
      renderPalette();
    }
  };

  function init() {
    $('form-candidate-roll').onsubmit = async (e) => {
      e.preventDefault();
      $('cand-roll-error').classList.add('hidden');
      const rollNo = $('cand-roll-no').value.trim().toUpperCase();
      if (!rollNo) return;
      showLoading(true, 'Please wait…');
      try {
        const res = await api('lookupCandidateByRoll', { rollNo });
        const matches = asArray(res && res.matches);
        if (!matches.length) {
          throw new Error('No active examination record found for Roll Number "' + rollNo + '".');
        }
        state.candLookup.matches = matches;
        if (matches.length === 1) renderVerifyCard(matches[0]);
        else renderExamChooser(matches);
      } catch (err) {
        $('cand-roll-error').textContent = err.message;
        $('cand-roll-error').classList.remove('hidden');
      } finally {
        showLoading(false);
      }
    };

    $('btn-cand-chooser-back').onclick = () => showStep('roll');
    $('btn-cand-change-roll').onclick = () => { showStep('roll'); $('cand-roll-no').focus(); };

    $('form-candidate-verify').onsubmit = async (e) => {
      e.preventDefault();
      const match = state.candLookup.selected;
      if (!match || match.alreadySubmitted) return;
      const errBox = $('cand-verify-error');
      if (errBox) errBox.classList.add('hidden');
      const accessPin = $('cand-pin') ? $('cand-pin').value.trim() : '';
      showLoading(true, 'Verifying PIN…');
      try {
        const res = await api('verifyCandidatePin', {
          examId: match.examId,
          rollNo: match.rollNo,
          accessPin
        });
        Object.assign(state.cand, res);
        renderInstructionsView();
      } catch (err) {
        if (errBox) { errBox.textContent = err.message; errBox.classList.remove('hidden'); }
        else toast(err.message, 'error');
      } finally {
        showLoading(false);
      }
    };

    $('btn-cand-back-login').onclick = signOut;
    $('btn-q-prev').onclick = () => {
      if (state.cand.currentIndex > 0) { state.cand.currentIndex--; renderCurrentQuestion(); renderPalette(); }
    };
    $('btn-q-next').onclick = () => {
      const qs = asArray(state.cand.questions);
      if (state.cand.currentIndex < qs.length - 1) {
        state.cand.currentIndex++; renderCurrentQuestion(); renderPalette();
      } else {
        queueSave();
        toast('Answer saved. Click Submit Final Exam when finished.', 'info');
      }
    };
    $('btn-q-mark').onclick = () => {
      const q = asArray(state.cand.questions)[state.cand.currentIndex];
      if (!q) return;
      const idx = state.cand.marked.indexOf(q.questionId);
      if (idx >= 0) state.cand.marked.splice(idx, 1); else state.cand.marked.push(q.questionId);
      renderCurrentQuestion(); renderPalette(); queueSave();
    };
    $('btn-q-clear').onclick = () => {
      const q = asArray(state.cand.questions)[state.cand.currentIndex];
      if (!q) return;
      delete state.cand.responses[q.questionId];
      renderCurrentQuestion(); renderPalette(); queueSave();
    };
    $('btn-exam-submit-top').onclick = confirmSubmit;
    $('btn-exam-submit-side').onclick = confirmSubmit;

    $('btn-ack-warning').onclick = async () => {
      state.cand.proctorModalOpen = false;
      $('proctor-warning-modal').classList.add('hidden');
      await requestFullscreenSafe();
    };
    $('btn-reenter-fullscreen').onclick = async () => {
      await requestFullscreenSafe();
      $('fullscreen-overlay').classList.add('hidden');
    };

    // Only explicit Close button closes confirmation modal (never accidental drag/backdrop click)
    $('modal-close').onclick = closeModal;
    $('btn-close-lightbox').onclick = () => $('image-lightbox').classList.add('hidden');
    $('image-lightbox').onclick = (e) => { if (e.target === $('image-lightbox')) $('image-lightbox').classList.add('hidden'); };

    // Quick links: Result Portal & PDF Papers / Notifications
    if ($('btn-open-results')) $('btn-open-results').onclick = openResultPortal;
    if ($('btn-open-papers')) $('btn-open-papers').onclick = openPapersModal;
    if ($('btn-result-papers')) $('btn-result-papers').onclick = openPapersModal;
    if ($('btn-result-back')) $('btn-result-back').onclick = () => showView('view-login');

    // Popup notifications are shown on index.html ONLY (removed from candidate.html)
    // Open Result Portal immediately if navigated with #results hash
    const initHash = window.location.hash;
    if (initHash === '#results') openResultPortal();

    // Load custom branding, notice popup & PDF notices silently
    loadPublicPortalInfo().then(() => {
      if (initHash === '#papers') openPapersModal();
      else if (initHash === '#results' && !$('res-roll-no')) openResultPortal();
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
