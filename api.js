/* =========================================================================
   ExamFlow Pro — Central API Configuration (api.js)
   -------------------------------------------------------------------------
   Paste your deployed Google Apps Script Web App URL (/exec) below.
   This keeps the script link OUT of candidate.html and admin.html!
   ========================================================================= */

(function (global) {
  'use strict';

  // PASTE YOUR DEPLOYED GOOGLE APPS SCRIPT /exec URL BETWEEN THE QUOTES:
  let SCRIPT_URL = 'https://script.google.com/macros/s/AKfycby3NY_roUCAio7WROCF9f67LyX25NZuYNwyJH-M_ewXGxqD3FxmvCOtsPFJcehhl4Sm/exec';

  function isValidUrl(url) {
    return /^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec(\?.*)?$/i.test(String(url || '').trim());
  }

  function hasUrl() {
    return isValidUrl(SCRIPT_URL);
  }

  function setUrl(url) {
    const clean = String(url || '').trim();
    if (!isValidUrl(clean)) {
      throw new Error('URL must be a valid Google Apps Script Web App link ending in /exec');
    }
    SCRIPT_URL = clean;
  }

  function getUrlMasked() {
    if (!SCRIPT_URL) return 'Not configured in api.js';
    return SCRIPT_URL.slice(0, 42) + '…/exec';
  }

  async function call(action, payload) {
    if (!hasUrl()) {
      throw new Error('Backend service is not configured. Please add your Web App /exec URL inside api.js.');
    }

    let response;
    try {
      // Using text/plain prevents CORS OPTIONS preflight (which Apps Script does not handle)
      response = await fetch(SCRIPT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: String(action || ''), payload: payload || {} }),
        redirect: 'follow'
      });
    } catch (_) {
      throw new Error('Unable to reach server right now. Check your internet connection or api.js URL.');
    }

    if (!response.ok) {
      throw new Error('Server returned HTTP ' + response.status + '. Confirm Web App access is set to "Anyone".');
    }

    let json;
    try {
      json = await response.json();
    } catch (_) {
      throw new Error('Invalid server response. Please re-deploy the latest gas/Code.gs Web App.');
    }

    if (!json || typeof json !== 'object') {
      throw new Error('Unexpected empty response from server.');
    }

    if (!json.ok) {
      throw new Error(json.error || 'Request could not be completed.');
    }

    return json.data !== undefined && json.data !== null ? json.data : {};
  }

  global.ExamAPI = {
    call: call,
    hasUrl: hasUrl,
    setUrl: setUrl,
    getUrlMasked: getUrlMasked,
    isValidUrl: isValidUrl
  };
})(window);
