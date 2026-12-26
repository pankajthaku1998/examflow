/* =========================================================================
   ExamFlow Pro — Dynamic Public Home Page Script (home.js)
   - Notice Popup displays on index.html ONLY
   - Notifications & PDF Papers open right inside index.html
   - Result Portal & Full Response Sheet (+ Download PDF) open right inside index.html
   - Unlimited Hero Slider photos & Auto-Adjusting Admin Custom Cards
   ========================================================================= */

(function () {
  'use strict';

  const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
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

  function formatDate(iso) {
    if (!iso) return '';
    try { return new Date(iso).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }); }
    catch (_) { return ''; }
  }

  function formatDateTime(iso) {
    if (!iso) return '—';
    try { return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); }
    catch (_) { return String(iso); }
  }

  function showLoading(show, text) {
    if (!$('loading-overlay')) return;
    $('loading-text').textContent = text || 'Loading…';
    $('loading-overlay').classList.toggle('hidden', !show);
  }

  function openModal(opts) {
    const dlg = $('modal-dialog');
    dlg.className = 'modal-dialog ' + (opts.size || 'wide');
    dlg.style.maxWidth = opts.maxWidth || (opts.size === 'narrow' ? '520px' : '920px');
    $('modal-title').textContent = opts.title || '';
    $('modal-body').innerHTML = opts.bodyHtml || '';
    $('modal-footer').innerHTML = opts.footerHtml || '';
    $('modal-backdrop').classList.remove('hidden');
  }

  function closeModal() {
    $('modal-backdrop').classList.add('hidden');
  }

  function openLightbox(src) {
    if (!src) return;
    $('lightbox-img').src = src;
    $('image-lightbox').classList.remove('hidden');
  }

  const state = {
    branding: { orgName: 'ExamFlow Pro', tagline: 'Online Examination Portal', headerNote: '', footerText: '', logoUrl: '' },
    notice: null,
    papers: [],
    resultExams: [],
    noticeDismissedKey: null,
    lastResultQuery: { rollNo: '', name: '' }
  };

  const slider = { slides: [], index: 0, timer: null, paused: false };

  function applyBranding(raw) {
    const b = asObject(raw);
    state.branding = Object.assign({}, state.branding, b);
    const org = state.branding.orgName || 'ExamFlow Pro';
    const tag = state.branding.tagline || 'Online Examination Portal';
    document.title = org + (tag ? ' — ' + tag : '');

    $('home-brand-name').textContent = org;
    $('home-brand-tagline').textContent = tag;
    $('hero-fallback-title').textContent = org;
    $('hero-fallback-sub').textContent = tag + ' — Access exam schedules, official notifications, downloadable PDF papers, and published results.';
    $('footer-org-name').textContent = org;
    $('footer-header-note').textContent = state.branding.headerNote || '';
    $('home-footer-copy').textContent = state.branding.footerText || ('© ' + new Date().getFullYear() + ' ' + org);

    if (state.branding.logoUrl) {
      const slot = $('home-brand-logo');
      slot.style.background = '#ffffff';
      slot.innerHTML = `<img src="${esc(state.branding.logoUrl)}" alt="${esc(org)} Logo" />`;
    }
  }

  // -----------------------------------------------------------------------
  // Hero Photo Slider
  // -----------------------------------------------------------------------
  function renderSlider(rawSlides) {
    const slides = asArray(rawSlides).filter(s => s && s.imageUrl);
    slider.slides = slides;
    const track = $('hero-slides-track');
    const dots = $('slider-dots');
    const prevBtn = $('slider-prev');
    const nextBtn = $('slider-next');
    const fallback = $('hero-fallback');

    if (!slides.length) {
      fallback.classList.remove('hidden');
      track.innerHTML = '';
      dots.classList.add('hidden');
      prevBtn.classList.add('hidden');
      nextBtn.classList.add('hidden');
      clearInterval(slider.timer);
      return;
    }

    fallback.classList.add('hidden');
    track.innerHTML = slides.map((s, i) => `
      <div class="hero-slide ${i === 0 ? 'active' : ''}" data-idx="${i}">
        <img src="${esc(s.imageUrl)}" alt="${esc(s.title || 'Banner Slide ' + (i + 1))}" />
        ${(s.title || s.subtitle || s.buttonText) ? `
          <div class="hero-slide-overlay">
            <div class="home-container">
              <div class="hero-slide-caption">
                ${s.title ? `<h2>${esc(s.title)}</h2>` : ''}
                ${s.subtitle ? `<p>${esc(s.subtitle)}</p>` : ''}
                ${s.buttonText ? `<a href="${esc(s.buttonUrl || 'candidate.html')}" class="btn btn-primary btn-lg" ${/^https?:\/\//i.test(s.buttonUrl || '') ? 'target="_blank" rel="noopener"' : ''}>${esc(s.buttonText)} →</a>` : ''}
              </div>
            </div>
          </div>` : ''}
      </div>
    `).join('');

    const showControls = slides.length > 1;
    prevBtn.classList.toggle('hidden', !showControls);
    nextBtn.classList.toggle('hidden', !showControls);
    dots.classList.toggle('hidden', !showControls);
    if (showControls) {
      dots.innerHTML = slides.map((_, i) => `<button type="button" class="slider-dot ${i === 0 ? 'active' : ''}" aria-label="Slide ${i + 1}" data-idx="${i}"></button>`).join('');
      dots.querySelectorAll('.slider-dot').forEach(btn => { btn.onclick = () => goToSlide(Number(btn.dataset.idx)); });
    }
    slider.index = 0;
    startSliderAutoplay();
  }

  function goToSlide(nextIdx) {
    if (!slider.slides.length) return;
    slider.index = (nextIdx + slider.slides.length) % slider.slides.length;
    document.querySelectorAll('#hero-slides-track .hero-slide').forEach((el, i) => el.classList.toggle('active', i === slider.index));
    document.querySelectorAll('#slider-dots .slider-dot').forEach((el, i) => el.classList.toggle('active', i === slider.index));
  }

  function startSliderAutoplay() {
    clearInterval(slider.timer);
    if (slider.slides.length < 2) return;
    slider.timer = setInterval(() => { if (!slider.paused) goToSlide(slider.index + 1); }, 5000);
  }

  // -----------------------------------------------------------------------
  // Notifications & PDF Papers (Panel + In-Page Modal on index.html!)
  // -----------------------------------------------------------------------
  function buildPapersHtml(papers) {
    if (!papers.length) return `<div class="home-empty-soft">No notifications or PDF papers published yet.</div>`;
    return `<div class="pdf-list">${papers.map(p => `
      <div class="pdf-card">
        <div class="pdf-card-icon">PDF</div>
        <div class="pdf-card-meta">
          <strong>${esc(p.title)}</strong>
          ${p.description ? `<p>${esc(p.description)}</p>` : ''}
          <span>${p.updatedAt ? 'Posted ' + formatDateTime(p.updatedAt) : ''}</span>
        </div>
        <div class="section-actions">
          <a class="btn btn-outline btn-xs" href="${esc(p.fileUrl)}" target="_blank" rel="noopener">View PDF</a>
          <a class="btn btn-primary btn-xs" href="${esc(p.downloadUrl || p.fileUrl)}" target="_blank" rel="noopener">Download</a>
        </div>
      </div>`).join('')}</div>`;
  }

  function renderPapers(rawPapers) {
    state.papers = asArray(rawPapers);
    $('home-papers-badge').textContent = String(state.papers.length);
    $('home-papers-list').innerHTML = buildPapersHtml(state.papers);
  }

  function openPapersModal() {
    openModal({
      title: 'Notifications & PDF Papers',
      size: 'wide',
      maxWidth: '760px',
      bodyHtml: buildPapersHtml(state.papers),
      footerHtml: `<button type="button" class="btn btn-outline" onclick="HomeApp.closeModal()">Close</button>`
    });
  }

  // -----------------------------------------------------------------------
  // Results Panel + FULL Result Portal & Response Sheet RIGHT ON index.html!
  // -----------------------------------------------------------------------
  function renderResults(rawExams) {
    state.resultExams = asArray(rawExams);
    const badge = $('home-results-badge');
    const el = $('home-results-list');
    if (!state.resultExams.length) {
      badge.className = 'badge badge-slate';
      badge.textContent = 'Upcoming';
      el.innerHTML = `<div class="home-empty-soft">Published exam results will appear here once declared by the administration.</div>`;
      return;
    }
    badge.className = 'badge badge-success';
    badge.textContent = state.resultExams.length + ' Published';
    el.innerHTML = `<div class="home-result-items">${state.resultExams.map(e => `
      <button type="button" class="home-result-item" style="width:100%;text-align:left;cursor:pointer;font-family:inherit" onclick="HomeApp.openResultModal('${esc(e.id)}')">
        <div>
          <strong>${esc(e.title)}</strong>
          <span>Exam ID: <b>${esc(e.examCode)}</b>${e.subject ? ' · ' + esc(e.subject) : ''}</span>
        </div>
        <span class="badge badge-success">Check Result →</span>
      </button>`).join('')}</div>`;
  }

  function openResultModal(preselectedExamId, errorMsg, choices) {
    const openExams = asArray(state.resultExams);
    const examBanner = openExams.length
      ? `<div class="form-alert success" style="font-size:12.5px">Results open for: <strong>${openExams.map(e => esc(e.title)).join(', ')}</strong></div>`
      : `<div class="form-alert info" style="font-size:12.5px">Enter your Roll Number and Full Name as registered. Results appear once opened by the administrator.</div>`;

    const choicesHtml = asArray(choices).length
      ? `<div class="exam-choice-list" style="margin-top:14px">${asArray(choices).map(c => `
          <button type="button" class="exam-choice-btn" onclick="HomeApp.lookupResult('${esc(c.examId)}')">
            <strong>${esc(c.examTitle)}</strong>
            <span>Exam ID: <b>${esc(c.examCode)}</b>${c.subject ? ' · ' + esc(c.subject) : ''}</span>
          </button>`).join('')}</div>`
      : '';

    openModal({
      title: 'Student Result Portal',
      size: 'narrow',
      maxWidth: '540px',
      bodyHtml: `
        ${examBanner}
        <form id="home-result-form">
          <input type="hidden" id="home-res-exam-id" value="${esc(preselectedExamId || '')}" />
          <div class="form-group">
            <label for="home-res-roll">Roll Number *</label>
            <input type="text" id="home-res-roll" required value="${esc(state.lastResultQuery.rollNo)}" placeholder="Enter your Roll Number" style="text-transform:uppercase;font-weight:700" />
          </div>
          <div class="form-group">
            <label for="home-res-name">Full Name (as registered) *</label>
            <input type="text" id="home-res-name" required value="${esc(state.lastResultQuery.name)}" placeholder="Enter your full name" />
          </div>
          ${errorMsg ? `<div class="form-alert error">${esc(errorMsg)}</div>` : ''}
          <button type="submit" class="btn btn-success btn-block btn-lg">View Result &amp; Response Sheet →</button>
        </form>
        ${choicesHtml}`,
      footerHtml: `<button type="button" class="btn btn-outline" onclick="HomeApp.closeModal()">Close</button>`
    });

    $('home-result-form').onsubmit = async (e) => {
      e.preventDefault();
      state.lastResultQuery.rollNo = $('home-res-roll').value.trim().toUpperCase();
      state.lastResultQuery.name = $('home-res-name').value.trim();
      await lookupResult($('home-res-exam-id').value.trim());
    };
  }

  async function lookupResult(examId) {
    if (!window.ExamAPI || !window.ExamAPI.hasUrl()) {
      openResultModal(examId, 'Result service is currently unavailable. Please try again shortly.');
      return;
    }
    showLoading(true, 'Fetching your result & response sheet…');
    try {
      const res = await window.ExamAPI.call('lookupCandidateResult', {
        rollNo: state.lastResultQuery.rollNo,
        name: state.lastResultQuery.name,
        examId: examId || ''
      });
      if (res.multiple && asArray(res.choices).length) {
        openResultModal('', 'Multiple published exams matched. Select one below:', res.choices);
      } else {
        if (res.branding) state.branding = Object.assign({}, state.branding, res.branding);
        renderResultSheetModal(res);
      }
    } catch (err) {
      openResultModal(examId, err.message);
    } finally {
      showLoading(false);
    }
  }

  function renderResultSheetModal(data) {
    const b = asObject(data.branding || state.branding);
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
          ${item.imageUrl ? `<img class="resp-q-img" src="${esc(item.imageUrl)}" alt="Figure" onclick="HomeApp.openLightbox(this.src)" />` : ''}
          <div class="resp-opts">${optsHtml}</div>
          ${item.explanation ? `<div class="resp-exp"><strong>Explanation:</strong> ${esc(item.explanation)}</div>` : ''}
        </div>`;
    }).join('');

    openModal({
      title: `Result & Response Sheet — ${st.rollNo}`,
      size: 'wide',
      maxWidth: '940px',
      bodyHtml: `
        <div id="home-result-sheet">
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
            <div><div class="rsb-label">Final Score</div><div class="rsb-val tabular">${Number(att.finalScore || 0)} <span>/ ${Number(att.maxScore || 0)}</span></div></div>
            <div><div class="rsb-label">Percentage</div><div class="rsb-val tabular">${Number(att.percentage || 0)}%</div></div>
            <div><div class="rsb-label">Result</div><div class="rsb-status">${passed ? 'PASS' : 'FAIL'}</div></div>
          </div>
          <div class="instr-meta-grid" style="margin-bottom:20px">
            <div class="instr-stat"><span>Correct</span><strong style="color:var(--success)">${Number(att.correctCount || 0)} (+${Number(att.positiveScore || 0)})</strong></div>
            <div class="instr-stat"><span>Wrong</span><strong style="color:var(--danger)">${Number(att.wrongCount || 0)} (−${Number(att.negativeScore || 0)})</strong></div>
            <div class="instr-stat"><span>Unattempted</span><strong>${Number(att.unattemptedCount || 0)}</strong></div>
            <div class="instr-stat"><span>Warnings</span><strong>${Number(att.violationCount || 0)}</strong></div>
          </div>
          <h3 style="margin:0 0 10px;font-size:15px;border-bottom:1px solid var(--border);padding-bottom:6px">Question-by-Question Response Sheet</h3>
          ${responseItemsHtml}
          ${b.footerText ? `<div class="paper-footer">${esc(b.footerText)}</div>` : ''}
        </div>`,
      footerHtml: `
        <button type="button" class="btn btn-outline" onclick="HomeApp.openResultModal('')">← Check Another Result</button>
        <button type="button" class="btn btn-primary" onclick="HomeApp.downloadResultPdf('${esc(ex.examCode)}', '${esc(st.rollNo)}')">Download PDF</button>`
    });
  }

  function downloadResultPdf(examCode, rollNo) {
    const sheet = $('home-result-sheet');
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
  // Dynamic Admin-Built Custom Cards
  // -----------------------------------------------------------------------
  function renderCustomCards(rawCards) {
    const cards = asArray(rawCards);
    const section = $('cards-section');
    const grid = $('home-custom-cards-grid');
    const navMore = $('nav-more-link');

    if (!cards.length) {
      section.classList.add('hidden');
      if (navMore) navMore.classList.add('hidden');
      return;
    }

    section.classList.remove('hidden');
    if (navMore) navMore.classList.remove('hidden');

    grid.innerHTML = cards.map(c => {
      const spanCls = c.span === 'wide' ? 'span-wide' : c.span === 'full' ? 'span-full' : '';
      const isExt = /^https?:\/\//i.test(c.buttonUrl || '');
      return `
        <article class="home-custom-card theme-${esc(c.theme || 'blue')} ${spanCls}">
          ${c.imageUrl ? `<img class="hcc-img" src="${esc(c.imageUrl)}" alt="${esc(c.title)}" loading="lazy" />` : ''}
          <div class="hcc-body">
            ${c.badge ? `<span class="hcc-badge">${esc(c.badge)}</span>` : ''}
            <h3 class="hcc-title">${esc(c.title)}</h3>
            ${c.body ? `<p class="hcc-text">${esc(c.body)}</p>` : ''}
            ${c.buttonText ? `<div class="hcc-foot"><a href="${esc(c.buttonUrl || '#')}" class="btn btn-sm hcc-btn" ${isExt ? 'target="_blank" rel="noopener"' : ''}>${esc(c.buttonText)} →</a></div>` : ''}
          </div>
        </article>`;
    }).join('');
  }

  // -----------------------------------------------------------------------
  // Notice Bar & Popup (index.html ONLY!)
  // -----------------------------------------------------------------------
  function applyNotice(rawNotice) {
    const n = asObject(rawNotice);
    state.notice = n;
    const bar = $('home-notice-bar');
    if (!n.enabled || !n.message) { bar.classList.add('hidden'); return; }
    const lvl = n.level || 'info';
    bar.className = 'home-notice-bar level-' + lvl;
    $('home-notice-badge').className = 'badge ' + (lvl === 'urgent' ? 'badge-danger' : lvl === 'warning' ? 'badge-warning' : 'badge-primary');
    $('home-notice-badge').textContent = lvl.toUpperCase();
    $('home-notice-text').textContent = (n.title ? n.title + ': ' : '') + n.message.replace(/\s+/g, ' ').slice(0, 140) + (n.message.length > 140 ? '…' : '');
    showNoticeModal();
  }

  function showNoticeModal(force) {
    const n = state.notice;
    if (!n || !n.enabled || !n.message) return;
    const key = String(n.updatedAt || n.title + ':' + n.message);
    if (!force && state.noticeDismissedKey === key) return;
    const lvl = n.level || 'info';
    $('notice-popup-title').textContent = n.title || 'Important Notice';
    $('notice-popup-badge').className = 'badge ' + (lvl === 'urgent' ? 'badge-danger' : lvl === 'warning' ? 'badge-warning' : 'badge-primary');
    $('notice-popup-badge').textContent = lvl.toUpperCase() + ' NOTICE';
    $('notice-popup-body').textContent = n.message;
    $('btn-notice-dismiss').textContent = n.buttonText || 'Okay, Got It';
    $('notice-popup-backdrop').classList.remove('hidden');
  }

  function closeNoticeModal() {
    if (state.notice) state.noticeDismissedKey = String(state.notice.updatedAt || state.notice.title + ':' + state.notice.message);
    $('notice-popup-backdrop').classList.add('hidden');
  }

  window.HomeApp = {
    closeModal,
    openLightbox,
    openPapersModal,
    openResultModal,
    lookupResult,
    downloadResultPdf
  };

  async function init() {
    $('slider-prev').onclick = () => goToSlide(slider.index - 1);
    $('slider-next').onclick = () => goToSlide(slider.index + 1);
    const wrap = $('hero-slider');
    wrap.addEventListener('mouseenter', () => { slider.paused = true; });
    wrap.addEventListener('mouseleave', () => { slider.paused = false; });

    let touchStartX = 0;
    wrap.addEventListener('touchstart', e => { touchStartX = e.changedTouches[0].screenX; }, { passive: true });
    wrap.addEventListener('touchend', e => {
      const dx = e.changedTouches[0].screenX - touchStartX;
      if (Math.abs(dx) > 45) goToSlide(slider.index + (dx < 0 ? 1 : -1));
    }, { passive: true });

    $('btn-home-menu').onclick = () => $('home-nav-links').classList.toggle('open');
    document.querySelectorAll('#home-nav-links a').forEach(a => {
      a.addEventListener('click', () => $('home-nav-links').classList.remove('open'));
    });

    // In-page Result Portal & Notifications/Papers openers (stay right on index.html!)
    $('btn-home-open-results').onclick = () => openResultModal('');
    if ($('btn-hero-check-results')) $('btn-hero-check-results').onclick = () => openResultModal('');
    $('nav-results-link').onclick = (e) => { e.preventDefault(); openResultModal(''); };
    $('footer-results-link').onclick = (e) => { e.preventDefault(); openResultModal(''); };
    $('nav-papers-link').onclick = (e) => { e.preventDefault(); openPapersModal(); };
    $('footer-papers-link').onclick = (e) => { e.preventDefault(); openPapersModal(); };

    // Notice popup (index.html ONLY)
    $('btn-open-notice-modal').onclick = () => showNoticeModal(true);
    $('notice-popup-close').onclick = closeNoticeModal;
    $('btn-notice-dismiss').onclick = closeNoticeModal;
    $('btn-notice-papers').onclick = () => { closeNoticeModal(); openPapersModal(); };

    // Modal & lightbox
    $('modal-close').onclick = closeModal;
    $('btn-close-lightbox').onclick = () => $('image-lightbox').classList.add('hidden');
    $('image-lightbox').onclick = (e) => { if (e.target === $('image-lightbox')) $('image-lightbox').classList.add('hidden'); };

    if (!window.ExamAPI || !window.ExamAPI.hasUrl()) return;
    try {
      const info = await window.ExamAPI.call('getPublicPortalInfo');
      if (info && typeof info === 'object') {
        applyBranding(info.branding);
        renderSlider(info.homeSlides);
        renderPapers(info.papers);
        renderResults(info.resultExams);
        renderCustomCards(info.homeCards);
        applyNotice(info.notice);
      }
    } catch (_) {
      // Keep clean public homepage
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
