// script.js
// Versi lengkap: rule-based checks + panggil server API + gamification + grafik/diff
(() => {
  /* ======= DOM ======= */
  const input = document.getElementById('inputText');
  const analyzeBtn = document.getElementById('analyzeBtn');
  const localOnlyBtn = document.getElementById('localOnlyBtn');
  const clearBtn = document.getElementById('clearBtn');

  const localSummary = document.getElementById('localSummary');
  const localIssuesWrap = document.getElementById('localIssues');
  const localSuggestWrap = document.getElementById('localSuggestions');

  const apiCard = document.getElementById('apiResult');
  const correctedEl = document.getElementById('correctedText');
  const explList = document.getElementById('apiExplanations');
  const scoreLabel = document.getElementById('scoreLabel');
  const apiProgress = document.getElementById('apiProgress');
  const diffWrap = document.getElementById('diffWrap');

  const pointsEl = document.getElementById('points');
  const starsEl = document.getElementById('stars');
  const progressFill = document.getElementById('progressFill');
  const badgeList = document.getElementById('badgeList');
  const historyList = document.getElementById('historyList');

  const resetBtn = document.getElementById('resetBtn');
  const exportBtn = document.getElementById('exportBtn');

  /* ======= Gamification config ======= */
  const POINTS_PER_CHECK = 12;
  const STAR_THRESHOLD = 60;
  const MAX_STARS = 5;
  const BADGES = [
    { id: 'first', name: 'Analisis Pertama', req: 10 },
    { id: 'consistent', name: 'Konsisten (30+)', req: 30 },
    { id: 'improve', name: 'Pembaikan (60+)', req: 60 },
    { id: 'master', name: 'Master Proofreader', req: 140 },
  ];

  const storage = {
    get: (k, fallback) => {
      try { const raw = localStorage.getItem(k); return raw ? JSON.parse(raw) : fallback; } catch (e) { return fallback; }
    },
    set: (k, v) => localStorage.setItem(k, JSON.stringify(v))
  };

  let state = storage.get('ai_gamify_state', { points: 0, history: [], badges: [] });

  function saveState(){ storage.set('ai_gamify_state', state); renderGamification(); }
  function addHistory(entry){ state.history.unshift(entry); if(state.history.length>12) state.history.pop(); saveState(); }

  /* ======= Rule-based analyzer (BM + simple EN) ======= */
  function analyzeTextRuleBased(text) {
    const issues = [];
    const suggestions = [];
    const details = [];

    if (!text || !text.trim()) {
      issues.push('Teks kosong.');
      suggestions.push('Sila masukkan teks untuk dianalisis.');
      return { issues, suggestions, summary: 'Tiada teks.' };
    }

    const normalized = text.replace(/\r\n/g,'\n').trim();
    const sentences = normalized.split(/(?<=[.!?])\s+|\n+/).filter(s=>s.trim().length>0);
    const words = normalized.split(/\s+/).filter(w=>w.length>0);

    // Summary base
    const summary = `${sentences.length} ayat, ${words.length} kata.`;

    // 1) Ruang berganda
    if (/\s{2,}/.test(text)) {
      issues.push('Ruang berganda dikesan.');
      suggestions.push('Buang ruang berganda antara perkataan.');
    }

    // 2) Perkataan ulang
    const repeated = [];
    for (let i=0;i<words.length-1;i++){
      if (words[i].toLowerCase() === words[i+1].toLowerCase()) repeated.push(words[i]);
    }
    if (repeated.length){
      issues.push(`Perkataan diulang: ${[...new Set(repeated)].join(', ')}`);
      suggestions.push('Padamkan pengulangan yang tidak perlu.');
    }

    // 3) Ayat tanpa tanda noktah
    const lastChar = text.trim().slice(-1);
    if (!/[.!?]/.test(lastChar)) {
      issues.push('Ayat terakhir tidak berakhir dengan tanda noktah atau tanda tanya/seru.');
      suggestions.push('Tamatkan ayat dengan tanda yang sesuai (., ?, !).');
    }

    // 4) Ayat terlalu panjang (>150 aksara)
    const longSentences = sentences.filter(s => s.length > 150);
    if (longSentences.length) {
      issues.push(`${longSentences.length} ayat terlalu panjang.`);
      suggestions.push('Bahagikan ayat panjang kepada beberapa ayat ringkas.');
    }

    // 5) Ayat bermula huruf kecil
    const startLower = sentences.filter(s => {
      const t = s.trim();
      return t && /^[a-z\u00E0-\u017F]/.test(t[0]);
    });
    if (startLower.length){
      issues.push(`${startLower.length} ayat bermula dengan huruf kecil.`);
      suggestions.push('Mulakan ayat dengan huruf besar.');
    }

    // 6) Penggunaan pasif BM/EN
    if (/\boleh\b/i.test(text) || /\b(by)\b/i.test(text) && /\b(?:was|were|is|are|been|be)\b/i.test(text)) {
      issues.push('Ayat pasif dikesan.');
      suggestions.push('Pertimbangkan guna ayat aktif untuk lebih jelas.');
    }

    // 7) Kata ringkas / SMS / singkatan tidak formal
    if (/\b(x|nk|nkah|dgn|tp|blh|sy|brapa)\b/i.test(text)) {
      issues.push('Bahasa ringkas / singkatan dikesan (contoh: x, nk, dgn).');
      suggestions.push('Gunakan bentuk penuh (contoh: tidak, hendak, dengan).');
    }

    // 8) Kata ganda tak formal (buku2, rumah2)
    if (/\b\w+2\b/i.test(text)) {
      issues.push('Penggunaan kata ganda tidak lengkap (contoh: buku2).');
      suggestions.push("Tulis 'buku-buku', bukan 'buku2'.");
    }

    // 9) Kata lemah / terlalu umum
    const weakWords = ["bagus","baik","benda","sangat","ok","nice"];
    weakWords.forEach(w => {
      const re = new RegExp('\\b' + w + '\\b','i');
      if (re.test(text)) {
        issues.push(`Perkataan umum/lemah dikesan: "${w}"`);
        suggestions.push(`Ganti "${w}" dengan sinonim lebih kuat.`);
      }
    });

    // 10) Terlalu banyak tanda seru/tanya
    if (/(!!|\?\?)/.test(text)) {
      issues.push('Penggunaan tanda baca berlebihan (!! atau ??).');
      suggestions.push('Gunakan satu tanda untuk formaliti.');
    }

    // 11) Perkataan huruf besar sepenuhnya
    if (/\b[A-Z]{4,}\b/.test(text)) {
      issues.push('Perkataan penuh huruf besar dikesan.');
      suggestions.push('Elakkan CAPS LOCK untuk keseluruhan perkataan.');
    }

    // 12) Kata hubung kurang (konteks: lebih 3 ayat tanpa penghubung)
    if (sentences.length > 3 && !/(oleh itu|selain itu|namun|justeru|walau bagaimanapun|oleh sebab itu)/i.test(text)) {
      suggestions.push("Tambah kata penghubung (contoh: 'oleh itu', 'namun') untuk lebih kohesi.");
    }

    // 13) Kata asing biasa tanpa terjemahan
    if (/\b(download|upload|meeting|deadline|review)\b/i.test(text)) {
      issues.push('Kata asing digunakan tanpa padanan BM.');
      suggestions.push("Gunakan padanan BM (contoh: muat turun, muat naik, mesyuarat).");
    }

    // 14) Imbuhan / sufiks ringkas check (heuristik)
    if (/\bterbuat\b/i.test(text)) {
      issues.push("Penggunaan 'terbuat' mungkin tidak sesuai.");
      suggestions.push("Gunakan 'dibuat' atau 'membuat', ikut konteks.");
    }

    // 15) Ayat terlalu pendek (<3 perkataan)
    const shortSentences = sentences.filter(s => s.trim().split(/\s+/).length < 3);
    if (shortSentences.length) {
      issues.push(`${shortSentences.length} ayat terlalu ringkas.`);
      suggestions.push('Tambah penerangan agar ayat lebih lengkap.');
    }

    // 16) Sinonim cadangan (kamus ringkas)
    const sinonim = {
      "bagus": ["hebat","cemerlang","unggul"],
      "sangat": ["amat","terlalu"],
      "besar": ["luas","agung"],
      "kecil": ["mini","sempit"],
      "baik": ["terpuji","baik sekali"]
    };
    Object.keys(sinonim).forEach(w => {
      const re = new RegExp('\\b'+w+'\\b','i');
      if (re.test(text)) {
        suggestions.push(`Sinonim untuk "${w}": ${sinonim[w].join(', ')}`);
      }
    });

    return { issues, suggestions, summary };
  }

  /* ======= Render local results (UI) ======= */
  function renderAnalysisLocal(result) {
    localSummary.innerHTML = `<strong>Ringkasan:</strong> ${result.summary}`;
    localIssuesWrap.innerHTML = '';
    localSuggestWrap.innerHTML = '';

    const issues = result.issues || [];
    const suggestions = result.suggestions || [];

    const issuesHeader = document.createElement('div');
    issuesHeader.className = 'card';
    issuesHeader.innerHTML = `<h3>Isu dijumpai (${issues.length})</h3>`;
    localIssuesWrap.appendChild(issuesHeader);
    const ulI = document.createElement('div');
    issues.forEach(i => {
      const d = document.createElement('div'); d.className='issue'; d.textContent = i;
      issuesHeader.appendChild(d);
    });
    if (issues.length === 0) {
      const d = document.createElement('div'); d.className='good'; d.textContent = 'Tiada isu besar dikesan. Bagus!';
      issuesHeader.appendChild(d);
    }

    const sugHeader = document.createElement('div');
    sugHeader.className = 'card';
    sugHeader.innerHTML = `<h3>Cadangan</h3>`;
    localSuggestWrap.appendChild(sugHeader);
    suggestions.forEach(s => {
      const d = document.createElement('div'); d.className='suggest'; d.textContent = s;
      sugHeader.appendChild(d);
    });
  }

  /* ======= Simple word-level diff ======= */
  function simpleWordDiff(original, corrected) {
    if (!corrected) return '';
    const o = original.split(/\s+/);
    const c = corrected.split(/\s+/);
    const len = Math.max(o.length, c.length);
    const parts = [];
    for (let i=0;i<len;i++){
      const ow = o[i]||'';
      const cw = c[i]||'';
      if (ow === cw) {
        parts.push(`<span>${escapeHtml(ow)}</span>`);
      } else {
        if (ow) parts.push(`<span class="del">${escapeHtml(ow)}</span>`);
        if (cw) parts.push(`<span class="add">${escapeHtml(cw)}</span>`);
      }
    }
    return parts.join(' ');
  }
  function escapeHtml(s){ return (s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

  /* ======= Award points & render gamification ======= */
  function awardPoints(n, note) {
    state.points += n;
    addHistory({ time: new Date().toLocaleString(), points: n, note: note || 'Analisis' });
    // badges
    BADGES.forEach(b => {
      if (!state.badges.includes(b.id) && state.points >= b.req) state.badges.push(b.id);
    });
    saveState();
  }

  function renderGamification() {
    pointsEl.textContent = state.points;
    let stars = Math.min(MAX_STARS, Math.floor(state.points / STAR_THRESHOLD));
    starsEl.textContent = stars;
    const fillPercent = Math.min(100, (state.points % STAR_THRESHOLD) / STAR_THRESHOLD * 100);
    progressFill.style.width = `${fillPercent}%`;

    // badges UI
    badgeList.innerHTML = '';
    BADGES.forEach(b => {
      const div = document.createElement('div');
      div.className = 'badge' + (state.badges.includes(b.id) ? '' : ' locked');
      div.textContent = state.badges.includes(b.id) ? `🏅 ${b.name}` : `🔒 ${b.name}`;
      badgeList.appendChild(div);
    });

    // history
    historyList.innerHTML = '';
    if (!state.history.length) {
      const li = document.createElement('li'); li.textContent = 'Belum ada sejarah.'; historyList.appendChild(li);
    } else {
      state.history.slice(0,10).forEach(h => {
        const li = document.createElement('li');
        li.textContent = `${h.time} — +${h.points} — ${h.note}`;
        historyList.appendChild(li);
      });
    }
  }

  /* ======= API call to server (proxy) ======= */
  async function callServerCorrection(text) {
    // Ubah URL jika server bukan localhost
    const url = 'http://localhost:3000/api/check';
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, use: 'openai', lang: 'ms' })
    });
    if (!resp.ok) {
      const j = await resp.json().catch(()=>({ error: 'unknown' }));
      throw new Error(j.error || `HTTP ${resp.status}`);
    }
    return resp.json();
  }

  /* ======= analyzeBtn flow (local + api) ======= */
  analyzeBtn.addEventListener('click', async () => {
    const text = input.value || '';
    // 1) local
    const local = analyzeTextRuleBased(text);
    renderAnalysisLocal(local);

    // award small points for running analysis
    awardPoints(POINTS_PER_CHECK, 'Analisis tempatan');

    // 2) call server API (if server available)
    apiCard.style.display = 'block';
    correctedEl.textContent = 'Memproses...';
    explList.innerHTML = '';
    scoreLabel.textContent = '';
    apiProgress.style.width = '0%';
    diffWrap.innerHTML = '';

    try {
      const result = await callServerCorrection(text);
      const corrected = result.corrected_text || text;
      const score = Number(result.score || 75);

      correctedEl.textContent = corrected;
      apiProgress.style.width = `${score}%`;
      // color
      if (score >= 80) apiProgress.style.background = 'linear-gradient(90deg,#34d399,#10b981)';
      else if (score >= 50) apiProgress.style.background = 'linear-gradient(90deg,#f59e0b,#f97316)';
      else apiProgress.style.background = 'linear-gradient(90deg,#f87171,#ef4444)';

      scoreLabel.innerHTML = `<strong>Skor Penulisan: ${score}%</strong>`;

      (result.explanations || []).forEach(e => {
        const li = document.createElement('li');
        li.textContent = (e.issue || '') + (e.suggestion ? ' → ' + e.suggestion : '');
        explList.appendChild(li);
      });

      // diff
      diffWrap.innerHTML = simpleWordDiff(text, corrected);

      // award points based on score (example)
      const gain = Math.max(5, Math.round(score/10));
      awardPoints(gain, `API check +${gain} (score ${score})`);
    } catch (err) {
      correctedEl.textContent = 'Ralat sambungan API: ' + err.message;
      // don't fail hard - keep local points
    }
  });

  /* Local only analysis */
  localOnlyBtn.addEventListener('click', () => {
    const local = analyzeTextRuleBased(input.value || '');
    renderAnalysisLocal(local);
    awardPoints(POINTS_PER_CHECK, 'Analisis tempatan sahaja');
  });

  /* Clear */
  clearBtn.addEventListener('click', () => {
    input.value = '';
    localSummary.innerHTML = '<em>Belum dianalisis.</em>';
    localIssuesWrap.innerHTML = '';
    localSuggestWrap.innerHTML = '';
  });

  /* Reset all data */
  resetBtn.addEventListener('click', () => {
    if (confirm('Adakah anda pasti mahu reset semua data (mata, bintang, lencana, sejarah)?')) {
      state = { points: 0, history: [], badges: [] };
      saveState();
      alert('Data berjaya direset!');
    }
  });

  /* Export sejarah */
  exportBtn.addEventListener('click', () => {
    const data = JSON.stringify(state, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'gamify-history.json';
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  });

  /* Init */
  function init() {
    const last = storage.get('last_input', '');
    if (last) input.value = last;
    renderGamification();
    // auto-save input on change
    input.addEventListener('input', () => storage.set('last_input', input.value));
  }
  init();

  // Expose for debugging
  window._aiGamify = { analyzeTextRuleBased, state, saveState };
})();
