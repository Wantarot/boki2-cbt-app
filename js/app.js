/**
 * 日商簿記2級 CBT対策アプリ メインコントローラ
 */
(function () {
  'use strict';

  const SHOGYO = window.Boki2Data.SHOGYO_QUESTIONS || [];
  const KOGYO = window.Boki2Data.KOGYO_QUESTIONS || [];
  const ALL_PRACTICE = [...SHOGYO, ...KOGYO];
  const MOCK_EXAMS = window.Boki2Data.MOCK_EXAMS || [];
  const Storage = window.Boki2Storage;

  const state = {
    view: 'home', // 'home' | 'practice' | 'mock' | 'analytics'
    practiceFilter: 'ALL',
    practiceIndex: 0,
    practiceAnswers: {}, // { [qId]: { debit: [...], credit: [...], fields: {...}, graded: boolean, isCorrect: boolean } }
    mock: {
      active: false,
      exam: null,
      sectionIdx: 0,
      remainingSec: 5400,
      timerId: null,
      startedAt: null,
      answers: {}, // { [itemId]: ... }
      flags: {},   // { [itemId]: boolean }
      result: null
    }
  };

  /* ========================================================================
     Utility Helpers
     ======================================================================== */

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatYen(num) {
    if (num === null || num === undefined || num === '' || Number.isNaN(Number(num))) return '';
    return Number(num).toLocaleString('ja-JP');
  }

  function parseAmount(raw) {
    if (raw === null || raw === undefined) return NaN;
    const normalized = String(raw)
      .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      .replace(/[－ー―−]/g, '-')
      .replace(/[,¥￥円\s　%％]/g, '');
    if (normalized === '' || normalized === '-') return NaN;
    const n = Number(normalized);
    return Number.isFinite(n) ? n : NaN;
  }

  function formatTime(sec) {
    const s = Math.max(0, sec);
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function normalizeJournalSide(rows) {
    const map = new Map();
    for (const row of rows || []) {
      const acc = (row.account || '').trim();
      const amt = parseAmount(row.amount);
      if (!acc && (Number.isNaN(amt) || amt === 0)) continue;
      if (!acc || Number.isNaN(amt) || amt <= 0) return null; // invalid entry
      map.set(acc, (map.get(acc) || 0) + amt);
    }
    return map;
  }

  function gradeJournal(userAns, correctAns) {
    const uD = normalizeJournalSide(userAns.debit);
    const uC = normalizeJournalSide(userAns.credit);
    if (!uD || !uC || uD.size === 0 || uC.size === 0) return false;
    const cD = normalizeJournalSide(correctAns.debit);
    const cC = normalizeJournalSide(correctAns.credit);
    if (uD.size !== cD.size || uC.size !== cC.size) return false;
    for (const [k, v] of cD.entries()) {
      if (uD.get(k) !== v) return false;
    }
    for (const [k, v] of cC.entries()) {
      if (uC.get(k) !== v) return false;
    }
    return true;
  }

  function gradeFill(userAns, fields) {
    let correctCount = 0;
    let earnedPoints = 0;
    const details = {};
    for (const f of fields) {
      const val = parseAmount((userAns.fields || {})[f.id]);
      const ok = !Number.isNaN(val) && Math.abs(val - f.answer) < 1e-6;
      details[f.id] = ok;
      if (ok) {
        correctCount++;
        earnedPoints += f.points || 0;
      }
    }
    return {
      allCorrect: correctCount === fields.length,
      correctCount,
      totalFields: fields.length,
      earnedPoints,
      details
    };
  }

  function ensureAnswerObj(store, item) {
    if (!store[item.id]) {
      if (item.type === 'journal') {
        const minRows = Math.max(2, item.answer.debit.length, item.answer.credit.length);
        store[item.id] = {
          debit: Array.from({ length: minRows }, () => ({ account: '', amount: '' })),
          credit: Array.from({ length: minRows }, () => ({ account: '', amount: '' })),
          graded: false,
          isCorrect: false
        };
      } else {
        store[item.id] = {
          fields: {},
          graded: false,
          isCorrect: false,
          details: {}
        };
      }
    }
    return store[item.id];
  }

  function isItemAnswered(ans, item) {
    if (!ans) return false;
    if (item.type === 'journal') {
      const hasD = (ans.debit || []).some((r) => r.account && !Number.isNaN(parseAmount(r.amount)));
      const hasC = (ans.credit || []).some((r) => r.account && !Number.isNaN(parseAmount(r.amount)));
      return hasD && hasC;
    }
    return item.fields.every((f) => !Number.isNaN(parseAmount((ans.fields || {})[f.id])));
  }

  /* ========================================================================
     Reusable Question HTML Renderers
     ======================================================================== */

  function renderJournalInput(item, ans, prefix, disabled) {
    const optionsHtml = ['<option value="">-- 勘定科目を選択 --</option>']
      .concat(item.accounts.map((acc) => `<option value="${escapeHtml(acc)}">${escapeHtml(acc)}</option>`))
      .join('');

    const renderSide = (sideKey, sideLabel) => {
      const rows = ans[sideKey] || [];
      const rowsHtml = rows
        .map((row, idx) => {
          const opts = optionsHtml.replace(
            `value="${escapeHtml(row.account)}"`,
            `value="${escapeHtml(row.account)}" selected`
          );
          const displayAmt = row.amount === '' ? '' : formatYen(parseAmount(row.amount));
          return `
            <div class="journal-row">
              <select class="form-select" data-j-prefix="${prefix}" data-j-id="${item.id}" data-j-side="${sideKey}" data-j-idx="${idx}" data-j-field="account" ${disabled ? 'disabled' : ''}>
                ${opts}
              </select>
              <input type="text" inputmode="numeric" class="form-input amount-input" placeholder="金額" value="${escapeHtml(displayAmt)}" data-j-prefix="${prefix}" data-j-id="${item.id}" data-j-side="${sideKey}" data-j-idx="${idx}" data-j-field="amount" ${disabled ? 'disabled' : ''} />
              ${
                !disabled && rows.length > 1
                  ? `<button type="button" class="row-remove-btn" title="行を削除" data-j-remove="${prefix}:${item.id}:${sideKey}:${idx}">×</button>`
                  : '<span></span>'
              }
            </div>
          `;
        })
        .join('');

      return `
        <div class="journal-side">
          <div class="journal-side-header">
            <span>${sideLabel}</span>
            ${
              !disabled && rows.length < 6
                ? `<button type="button" class="btn btn-ghost btn-sm" data-j-add="${prefix}:${item.id}:${sideKey}">＋ 行追加</button>`
                : ''
            }
          </div>
          <div class="journal-rows">${rowsHtml}</div>
        </div>
      `;
    };

    const dSum = (ans.debit || []).reduce((s, r) => s + (parseAmount(r.amount) || 0), 0);
    const cSum = (ans.credit || []).reduce((s, r) => s + (parseAmount(r.amount) || 0), 0);
    const balClass = dSum > 0 && dSum === cSum ? 'balanced' : dSum !== cSum ? 'unbalanced' : '';
    const balText =
      dSum === 0 && cSum === 0
        ? '金額を入力してください'
        : dSum === cSum
          ? '貸借一致 ✓'
          : `貸借差額: ¥${formatYen(Math.abs(dSum - cSum))}`;

    return `
      <div class="journal-grid">
        ${renderSide('debit', '借方（左）')}
        ${renderSide('credit', '貸方（右）')}
      </div>
      <div class="journal-balance-bar ${balClass}" data-balance-for="${prefix}:${item.id}">
        <span>借方合計: <strong class="tabular">¥${formatYen(dSum)}</strong></span>
        <span>貸方合計: <strong class="tabular">¥${formatYen(cSum)}</strong></span>
        <span>${balText}</span>
      </div>
    `;
  }

  function renderFillInput(item, ans, prefix, disabled, showGrading) {
    return `
      <div class="fill-fields">
        ${item.fields
          .map((f) => {
            const rawVal = (ans.fields || {})[f.id] ?? '';
            const numVal = parseAmount(rawVal);
            const displayVal = rawVal === '' ? '' : Number.isNaN(numVal) ? rawVal : formatYen(numVal);
            let cls = '';
            let corrNote = '';
            if (showGrading) {
              const ok = ans.details && ans.details[f.id];
              cls = ok ? 'is-correct' : 'is-wrong';
              if (!ok) {
                corrNote = `<div style="font-size:0.78rem;color:var(--danger);margin-top:3px;">正解: <strong class="tabular">${formatYen(f.answer)}${escapeHtml(f.unit || '')}</strong></div>`;
              }
            }
            return `
              <div class="fill-row ${cls}">
                <div class="fill-label">
                  ${escapeHtml(f.label)}
                  ${f.points ? `<span class="tag" style="margin-left:6px;">${f.points}点</span>` : ''}
                  ${corrNote}
                </div>
                <div class="fill-input-wrap">
                  <input type="text" inputmode="text" class="form-input amount-input" placeholder="数値を入力" value="${escapeHtml(displayVal)}" data-f-prefix="${prefix}" data-f-id="${item.id}" data-f-key="${f.id}" ${disabled ? 'disabled' : ''} />
                  <span class="fill-unit">${escapeHtml(f.unit || '')}</span>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  function renderCorrectAnswerBox(item, isCorrect) {
    let ansHtml = '';
    if (item.type === 'journal') {
      const maxLen = Math.max(item.answer.debit.length, item.answer.credit.length);
      const rows = [];
      for (let i = 0; i < maxLen; i++) {
        const d = item.answer.debit[i];
        const c = item.answer.credit[i];
        rows.push(`
          <tr>
            <td>${d ? escapeHtml(d.account) : ''}</td>
            <td class="num">${d ? '¥' + formatYen(d.amount) : ''}</td>
            <td>${c ? escapeHtml(c.account) : ''}</td>
            <td class="num">${c ? '¥' + formatYen(c.amount) : ''}</td>
          </tr>
        `);
      }
      ansHtml = `
        <table class="answer-table">
          <thead>
            <tr><th>借方 勘定科目</th><th style="text-align:right">金額</th><th>貸方 勘定科目</th><th style="text-align:right">金額</th></tr>
          </thead>
          <tbody>${rows.join('')}</tbody>
        </table>
      `;
    } else {
      const rows = item.fields
        .map(
          (f) => `
          <tr>
            <td>${escapeHtml(f.label)}</td>
            <td class="num"><strong>${formatYen(f.answer)} ${escapeHtml(f.unit || '')}</strong></td>
          </tr>
        `
        )
        .join('');
      ansHtml = `
        <table class="answer-table">
          <thead><tr><th>解答項目</th><th style="text-align:right">正解</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      `;
    }

    return `
      <div class="feedback-box ${isCorrect ? 'correct' : 'wrong'}">
        <div class="feedback-header">
          <span>${isCorrect ? '✓ 正解！' : '✕ 不正解 — 正答と解説を確認しましょう'}</span>
        </div>
        ${ansHtml}
        <p class="explanation-text"><strong>【解説】</strong>\n${escapeHtml(item.explanation)}</p>
      </div>
    `;
  }

  /* ========================================================================
     View Renderers
     ======================================================================== */

  function renderHome() {
    const saved = Storage.getState();
    const practicedCount = Object.keys(saved.practiceHistory).length;
    const masteredCount = Object.values(saved.practiceHistory).filter((r) => r.lastCorrect).length;
    const weakCount = Storage.getWeakQuestionIds().length;
    const bestMock =
      saved.mockHistory.length > 0 ? Math.max(...saved.mockHistory.map((m) => m.score)) : null;

    const mockCardsHtml = MOCK_EXAMS.map((exam) => {
      const hist = saved.mockHistory.filter((h) => h.examId === exam.id);
      const latest = hist[0];
      return `
        <article class="card mock-card">
          <div>
            <h3>${escapeHtml(exam.title)}</h3>
            <p>${escapeHtml(exam.subtitle)}</p>
            <div class="mock-meta">
              <span class="tag tag-primary">制限時間 ${exam.timeLimitMinutes}分</span>
              <span class="tag">100点満点（70点合格）</span>
              <span class="tag">第1問〜第5問</span>
              ${
                latest
                  ? `<span class="tag ${latest.passed ? 'tag-success' : 'tag-danger'}">前回: ${latest.score}点（${latest.passed ? '合格' : '不合格'}）</span>`
                  : '<span class="tag">未受験</span>'
              }
            </div>
          </div>
          <div>
            <button type="button" class="btn btn-primary" data-start-mock="${exam.id}">CBT模擬試験を開始する</button>
          </div>
        </article>
      `;
    }).join('');

    return `
      <section class="hero">
        <div>
          <h1>日商簿記2級 CBT対策アプリ</h1>
          <p>
            ネット試験（CBT方式）本番と同じ「90分・第1問〜第5問・100点満点」のフル模擬試験と、商業簿記・工業簿記の頻出論点トレーニングをブラウザひとつで完結。簿記用電卓と計算メモを内蔵し、本番さながらの操作感で合格力を鍛えます。
          </p>
          <div class="hero-actions">
            <button type="button" class="btn btn-primary btn-lg" data-start-mock="mock-01">第1回 CBT模擬試験を始める</button>
            <button type="button" class="btn btn-secondary btn-lg" data-nav="practice">分野別トレーニング</button>
            ${
              weakCount > 0
                ? `<button type="button" class="btn btn-ghost btn-lg" data-practice-weak="1">苦手問題を復習（${weakCount}問）</button>`
                : ''
            }
          </div>
        </div>
        <aside class="hero-summary">
          <h2 class="hero-summary-title">CBT本試験 構成・配点</h2>
          <ul class="exam-spec-list">
            <li><span>第1問 商業簿記（仕訳5問）</span><strong class="tabular">20点</strong></li>
            <li><span>第2問 商業簿記（個別論点）</span><strong class="tabular">20点</strong></li>
            <li><span>第3問 商業簿記（財務諸表）</span><strong class="tabular">20点</strong></li>
            <li><span>第4問 工業簿記（仕訳・原価計算）</span><strong class="tabular">28点</strong></li>
            <li><span>第5問 工業簿記（差異分析・CVP）</span><strong class="tabular">12点</strong></li>
            <li><span>制限時間 / 合格基準</span><strong class="tabular">90分 / 70点以上</strong></li>
          </ul>
        </aside>
      </section>

      <section class="grid-4" aria-label="学習サマリー">
        <div class="stat-card">
          <div class="stat-label">演習済み問題</div>
          <div class="stat-value tabular">${practicedCount} / ${ALL_PRACTICE.length}</div>
          <div class="stat-sub">習得済み: ${masteredCount}問</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">要復習（直近誤答）</div>
          <div class="stat-value tabular">${weakCount}</div>
          <div class="stat-sub">苦手問題フィルターで集中対策</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">模擬試験 受験回数</div>
          <div class="stat-value tabular">${saved.mockHistory.length}</div>
          <div class="stat-sub">90分フルセット模擬試験</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">模擬試験 最高スコア</div>
          <div class="stat-value tabular">${bestMock !== null ? bestMock + '点' : '--'}</div>
          <div class="stat-sub">合格ライン: 70点</div>
        </div>
      </section>

      <section>
        <div class="section-header">
          <div>
            <h2 class="section-title">CBT模擬試験（90分・100点満点）</h2>
            <p class="section-subtitle">時間配分の練習と本番UIの操作確認に最適です。自動採点・大問別スコア・全問解説付き。</p>
          </div>
        </div>
        <div class="grid-2">${mockCardsHtml}</div>
      </section>
    `;
  }

  function getFilteredPracticeList() {
    if (state.practiceFilter === 'ALL') return ALL_PRACTICE;
    if (state.practiceFilter === 'WEAK') {
      const weakSet = new Set(Storage.getWeakQuestionIds());
      return ALL_PRACTICE.filter((q) => weakSet.has(q.id));
    }
    return ALL_PRACTICE.filter((q) => q.category === state.practiceFilter);
  }

  function renderPractice() {
    const categories = [
      { key: 'ALL', label: `すべて (${ALL_PRACTICE.length})` },
      { key: '商業簿記・仕訳', label: `商業・仕訳 (${SHOGYO.filter((q) => q.category === '商業簿記・仕訳').length})` },
      { key: '商業簿記・個別論点', label: `商業・個別 (${SHOGYO.filter((q) => q.category === '商業簿記・個別論点').length})` },
      { key: '工業簿記・仕訳', label: `工業・仕訳 (${KOGYO.filter((q) => q.category === '工業簿記・仕訳').length})` },
      { key: '工業簿記・原価計算', label: `工業・原価計算 (${KOGYO.filter((q) => q.category === '工業簿記・原価計算').length})` },
      { key: 'WEAK', label: `苦手問題のみ (${Storage.getWeakQuestionIds().length})` }
    ];

    const list = getFilteredPracticeList();
    if (state.practiceIndex >= list.length) state.practiceIndex = 0;

    const filterHtml = categories
      .map(
        (c) =>
          `<button type="button" class="filter-pill ${state.practiceFilter === c.key ? 'active' : ''}" data-filter="${c.key}">${escapeHtml(c.label)}</button>`
      )
      .join('');

    if (list.length === 0) {
      return `
        <div class="section-header">
          <div>
            <h1 class="section-title">分野別トレーニング</h1>
            <p class="section-subtitle">1問ずつ即時採点＆解説を確認しながら頻出論点を固めましょう。</p>
          </div>
        </div>
        <div class="filter-bar">${filterHtml}</div>
        <div class="card" style="text-align:center;padding:48px 24px;">
          <p style="margin:0 0 14px;color:var(--text-secondary);">現在、該当する問題はありません（苦手問題はすべて解消されています！）。</p>
          <button type="button" class="btn btn-primary" data-filter="ALL">すべての問題を表示</button>
        </div>
      `;
    }

    const hist = Storage.getState().practiceHistory;
    const currentQ = list[state.practiceIndex];
    const ans = ensureAnswerObj(state.practiceAnswers, currentQ);

    const listHtml = list
      .map((q, idx) => {
        const rec = hist[q.id];
        const dotCls = rec ? (rec.lastCorrect ? 'correct' : 'wrong') : '';
        return `
          <button type="button" class="q-list-item ${idx === state.practiceIndex ? 'active' : ''}" data-select-q="${idx}">
            <div class="q-list-top">
              <span>${escapeHtml(q.category)}</span>
              <span class="status-dot ${dotCls}" title="${rec ? (rec.lastCorrect ? '直近正解' : '直近不正解') : '未回答'}"></span>
            </div>
            <div class="q-list-topic">${idx + 1}. ${escapeHtml(q.topic)}</div>
          </button>
        `;
      })
      .join('');

    const inputHtml =
      currentQ.type === 'journal'
        ? renderJournalInput(currentQ, ans, 'practice', ans.graded)
        : renderFillInput(currentQ, ans, 'practice', ans.graded, ans.graded);

    const diffStars = '★'.repeat(currentQ.difficulty) + '☆'.repeat(3 - currentQ.difficulty);

    return `
      <div class="section-header">
        <div>
          <h1 class="section-title">分野別トレーニング</h1>
          <p class="section-subtitle">勘定科目プルダウン・金額入力でCBT本番の入力形式に慣れましょう。</p>
        </div>
      </div>
      <div class="filter-bar">${filterHtml}</div>
      <div class="practice-layout">
        <aside class="question-list" aria-label="問題一覧">${listHtml}</aside>
        <section class="question-card">
          <div class="question-meta-row">
            <div class="question-tags">
              <span class="tag tag-primary">${escapeHtml(currentQ.category)}</span>
              <span class="tag">${escapeHtml(currentQ.topic)}</span>
              <span class="tag">難易度 ${diffStars}</span>
            </div>
            <span class="tabular" style="font-size:0.84rem;color:var(--text-muted);">${state.practiceIndex + 1} / ${list.length}</span>
          </div>
          <p class="question-stem">${escapeHtml(currentQ.question)}</p>
          ${inputHtml}
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;margin-top:16px;">
            <div style="display:flex;gap:8px;">
              ${
                !ans.graded
                  ? `<button type="button" class="btn btn-primary" data-grade-practice="${currentQ.id}">解答を採点する</button>`
                  : `<button type="button" class="btn btn-secondary" data-retry-practice="${currentQ.id}">もう一度解く</button>`
              }
            </div>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn btn-secondary" data-step-q="-1" ${state.practiceIndex === 0 ? 'disabled' : ''}>← 前の問題</button>
              <button type="button" class="btn btn-primary" data-step-q="1" ${state.practiceIndex === list.length - 1 ? 'disabled' : ''}>次の問題 →</button>
            </div>
          </div>
          ${ans.graded ? renderCorrectAnswerBox(currentQ, ans.isCorrect) : ''}
        </section>
      </div>
    `;
  }

  function renderMockView() {
    if (!state.mock.active && !state.mock.result) {
      return `
        <div class="section-header">
          <div>
            <h1 class="section-title">CBT模擬試験を選択</h1>
            <p class="section-subtitle">90分タイマー・第1問〜第5問のフルセット形式で実力を測定します。</p>
          </div>
        </div>
        <div class="grid-2">
          ${MOCK_EXAMS.map(
            (exam) => `
            <article class="card mock-card">
              <div>
                <h3>${escapeHtml(exam.title)}</h3>
                <p>${escapeHtml(exam.subtitle)}</p>
                <div class="mock-meta">
                  <span class="tag tag-primary">${exam.timeLimitMinutes}分</span>
                  <span class="tag">100点満点 / 合格${exam.passingScore}点</span>
                </div>
              </div>
              <div>
                <button type="button" class="btn btn-primary" data-start-mock="${exam.id}">試験を開始する</button>
              </div>
            </article>
          `
          ).join('')}
        </div>
      `;
    }

    if (state.mock.result) {
      return renderMockResult();
    }

    const exam = state.mock.exam;
    const section = exam.sections[state.mock.sectionIdx];
    const isWarn = state.mock.remainingSec <= 600;

    const tabsHtml = exam.sections
      .map((sec, idx) => {
        const answeredCount = sec.items.filter((it) => isItemAnswered(state.mock.answers[it.id], it)).length;
        const flagCount = sec.items.filter((it) => state.mock.flags[it.id]).length;
        return `
          <button type="button" class="cbt-sec-tab ${idx === state.mock.sectionIdx ? 'active' : ''}" data-mock-sec="${idx}">
            <div class="cbt-sec-tab-top">
              <span>第${sec.sectionNo}問（${sec.points}点）</span>
              <span>${answeredCount}/${sec.items.length} ${flagCount > 0 ? `<span class="flag-badge">⚑${flagCount}</span>` : ''}</span>
            </div>
            <div class="cbt-sec-tab-name">${escapeHtml(sec.title.replace(/^第\d問\s*/, ''))}</div>
          </button>
        `;
      })
      .join('');

    const itemsHtml = section.items
      .map((item) => {
        const ans = ensureAnswerObj(state.mock.answers, item);
        const flagged = !!state.mock.flags[item.id];
        const body =
          item.type === 'journal'
            ? renderJournalInput(item, ans, 'mock', false)
            : renderFillInput(item, ans, 'mock', false, false);
        return `
          <article class="question-card">
            <div class="question-meta-row">
              <div class="question-tags">
                <strong>${escapeHtml(item.label)}</strong>
                <span class="tag tag-primary">${item.points}点</span>
              </div>
              <button type="button" class="flag-btn ${flagged ? 'flagged' : ''}" data-toggle-flag="${item.id}">
                ${flagged ? '⚑ 見直しフラグ ON' : '⚐ あとで見直す'}
              </button>
            </div>
            <p class="question-stem">${escapeHtml(item.question)}</p>
            ${body}
          </article>
        `;
      })
      .join('');

    return `
      <div class="cbt-topbar">
        <div class="cbt-title-group">
          <span class="cbt-exam-name">${escapeHtml(exam.title)}</span>
          <span class="cbt-exam-sub">合格基準: 70点以上 / 100点満点</span>
        </div>
        <div class="cbt-timer-box">
          <div id="cbt-timer-display" class="timer-pill tabular ${isWarn ? 'warning' : ''}">残り ${formatTime(state.mock.remainingSec)}</div>
          <button type="button" class="btn btn-success" data-finish-mock="1">試験終了・採点する</button>
        </div>
      </div>

      <nav class="cbt-section-tabs" aria-label="大問ナビゲーション">${tabsHtml}</nav>

      <div class="card" style="margin-bottom:18px;padding:16px 20px;background:var(--bg-accent-soft);border-color:#c7d7f5;">
        <strong style="color:var(--primary);">${escapeHtml(section.title)}（配点 ${section.points}点）</strong>
        <p style="margin:4px 0 0;font-size:0.88rem;color:var(--text-secondary);">${escapeHtml(section.description)}</p>
      </div>

      ${itemsHtml}

      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:20px;">
        <button type="button" class="btn btn-secondary" data-mock-sec="${state.mock.sectionIdx - 1}" ${state.mock.sectionIdx === 0 ? 'disabled' : ''}>← 前の大問へ</button>
        ${
          state.mock.sectionIdx < exam.sections.length - 1
            ? `<button type="button" class="btn btn-primary" data-mock-sec="${state.mock.sectionIdx + 1}">次の大問へ →</button>`
            : `<button type="button" class="btn btn-success" data-finish-mock="1">試験を終了して採点する</button>`
        }
      </div>
    `;
  }

  function renderMockResult() {
    const res = state.mock.result;
    const exam = state.mock.exam;
    const mins = Math.floor(res.durationSec / 60);
    const secs = res.durationSec % 60;

    const sectionSummaryHtml = res.sectionScores
      .map((s) => {
        const pct = Math.round((s.score / s.max) * 100);
        const barCls = pct >= 70 ? 'pass' : pct >= 50 ? 'warn' : 'fail';
        return `
          <tr>
            <td><strong>第${s.sectionNo}問</strong> ${escapeHtml(s.title.replace(/^第\d問\s*/, ''))}</td>
            <td class="tabular" style="font-weight:700;">${s.score} / ${s.max}点</td>
            <td style="width:36%;">
              <div class="progress-track"><div class="progress-fill ${barCls}" style="width:${pct}%"></div></div>
            </td>
            <td class="tabular">${pct}%</td>
          </tr>
        `;
      })
      .join('');

    const detailsHtml = exam.sections
      .map((sec) => {
        const items = sec.items
          .map((item) => {
            const graded = res.itemResults[item.id];
            const ans = ensureAnswerObj(state.mock.answers, item);
            const body =
              item.type === 'journal'
                ? renderJournalInput(item, ans, 'mock-review', true)
                : renderFillInput(item, { ...ans, details: graded.details }, 'mock-review', true, true);
            return `
              <div class="question-card">
                <div class="question-meta-row">
                  <strong>${escapeHtml(item.label)}</strong>
                  <span class="tag ${graded.earned === item.points ? 'tag-success' : 'tag-danger'} tabular">得点: ${graded.earned} / ${item.points}点</span>
                </div>
                <p class="question-stem">${escapeHtml(item.question)}</p>
                ${body}
                ${renderCorrectAnswerBox(item, graded.earned === item.points)}
              </div>
            `;
          })
          .join('');
        return `<h3 style="margin:26px 0 12px;">${escapeHtml(sec.title)}</h3>${items}`;
      })
      .join('');

    return `
      <section class="result-banner ${res.passed ? 'passed' : 'failed'}">
        <div>
          <span class="tag ${res.passed ? 'tag-success' : 'tag-danger'}" style="margin-bottom:8px;">
            ${res.passed ? '合格ライン達成（70点以上）' : '不合格（合格ラインまであと ' + (70 - res.score) + '点）'}
          </span>
          <h1 style="margin:4px 0 6px;font-size:1.45rem;">${escapeHtml(exam.title)} — 採点結果</h1>
          <p style="margin:0;font-size:0.9rem;color:var(--text-secondary);">所要時間: ${mins}分${secs}秒</p>
        </div>
        <div style="text-align:right;">
          <div class="result-score-big tabular">${res.score} <span style="font-size:1.1rem;font-weight:600;">/ 100点</span></div>
          <div style="margin-top:10px;display:flex;gap:8px;justify-content:flex-end;">
            <button type="button" class="btn btn-secondary" data-nav="home">ホームへ戻る</button>
            <button type="button" class="btn btn-primary" data-start-mock="${exam.id}">もう一度挑戦</button>
          </div>
        </div>
      </section>

      <section class="card" style="margin-bottom:24px;">
        <h2 class="section-title" style="margin-bottom:14px;">大問別スコア内訳</h2>
        <table class="analytics-table">
          <thead>
            <tr><th>大問</th><th>得点</th><th>到達度</th><th>正答率</th></tr>
          </thead>
          <tbody>${sectionSummaryHtml}</tbody>
        </table>
      </section>

      <section>
        <h2 class="section-title">全問の解答・解説レビュー</h2>
        ${detailsHtml}
      </section>
    `;
  }

  function renderAnalytics() {
    const saved = Storage.getState();
    const catStats = Storage.getCategoryStats(ALL_PRACTICE);
    const weakCount = Storage.getWeakQuestionIds().length;

    const catRows = catStats
      .map((c) => {
        const rate = c.attempts > 0 ? Math.round((c.correct / c.attempts) * 100) : 0;
        const barCls = c.attempts === 0 ? '' : rate >= 70 ? 'pass' : rate >= 50 ? 'warn' : 'fail';
        return `
          <tr>
            <td><strong>${escapeHtml(c.category)}</strong></td>
            <td class="tabular">${c.mastered} / ${c.total}問</td>
            <td style="width:32%;">
              <div class="progress-track"><div class="progress-fill ${barCls}" style="width:${rate}%"></div></div>
            </td>
            <td class="tabular">${c.attempts > 0 ? rate + '%' : '未演習'}</td>
          </tr>
        `;
      })
      .join('');

    const mockRows =
      saved.mockHistory.length === 0
        ? `<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:28px;">まだCBT模擬試験の受験記録がありません。</td></tr>`
        : saved.mockHistory
            .map((h) => {
              const dt = new Date(h.completedAt).toLocaleString('ja-JP', {
                month: 'numeric',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
              });
              const mins = Math.floor((h.durationSec || 0) / 60);
              const breakdown = (h.sectionScores || []).map((s) => `第${s.sectionNo}:${s.score}`).join(' / ');
              return `
                <tr>
                  <td class="tabular">${escapeHtml(dt)}</td>
                  <td>${escapeHtml(h.title)}</td>
                  <td class="tabular"><strong>${h.score}点</strong></td>
                  <td><span class="tag ${h.passed ? 'tag-success' : 'tag-danger'}">${h.passed ? '合格' : '不合格'}</span></td>
                  <td class="tabular" style="font-size:0.8rem;color:var(--text-secondary);">${mins}分（${escapeHtml(breakdown)}）</td>
                </tr>
              `;
            })
            .join('');

    return `
      <div class="section-header">
        <div>
          <h1 class="section-title">成績・弱点分析</h1>
          <p class="section-subtitle">ブラウザ（LocalStorage）に自動保存された学習記録から苦手分野を可視化します。</p>
        </div>
        <div style="display:flex;gap:8px;">
          ${
            weakCount > 0
              ? `<button type="button" class="btn btn-primary" data-practice-weak="1">苦手問題を復習する（${weakCount}問）</button>`
              : ''
          }
          <button type="button" class="btn btn-ghost" data-reset-all="1">学習データを初期化</button>
        </div>
      </div>

      <section class="card" style="margin-bottom:24px;">
        <h2 class="section-title" style="font-size:1.05rem;margin-bottom:14px;">分野別 習得状況・正答率</h2>
        <table class="analytics-table">
          <thead>
            <tr><th>分野</th><th>習得問題数</th><th>正答率バー</th><th>通算正答率</th></tr>
          </thead>
          <tbody>${catRows}</tbody>
        </table>
      </section>

      <section class="card">
        <h2 class="section-title" style="font-size:1.05rem;margin-bottom:14px;">CBT模擬試験 受験履歴</h2>
        <table class="analytics-table">
          <thead>
            <tr><th>受験日時</th><th>模擬試験</th><th>スコア</th><th>合否</th><th>所要時間・大問内訳</th></tr>
          </thead>
          <tbody>${mockRows}</tbody>
        </table>
      </section>
    `;
  }

  /* ========================================================================
     Core Actions
     ======================================================================== */

  function render() {
    const main = document.getElementById('app-main');
    document.querySelectorAll('.nav-btn[data-nav]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.nav === state.view);
    });

    if (state.view === 'home') main.innerHTML = renderHome();
    else if (state.view === 'practice') main.innerHTML = renderPractice();
    else if (state.view === 'mock') main.innerHTML = renderMockView();
    else if (state.view === 'analytics') main.innerHTML = renderAnalytics();
  }

  function startMockExam(examId) {
    const exam = MOCK_EXAMS.find((e) => e.id === examId);
    if (!exam) return;
    stopMockTimer();
    state.mock = {
      active: true,
      exam,
      sectionIdx: 0,
      remainingSec: exam.timeLimitMinutes * 60,
      timerId: null,
      startedAt: Date.now(),
      answers: {},
      flags: {},
      result: null
    };
    state.view = 'mock';
    state.mock.timerId = setInterval(() => {
      state.mock.remainingSec -= 1;
      const el = document.getElementById('cbt-timer-display');
      if (el) {
        el.textContent = `残り ${formatTime(state.mock.remainingSec)}`;
        el.classList.toggle('warning', state.mock.remainingSec <= 600);
      }
      if (state.mock.remainingSec <= 0) {
        finishMockExam(true);
      }
    }, 1000);
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function stopMockTimer() {
    if (state.mock.timerId) {
      clearInterval(state.mock.timerId);
      state.mock.timerId = null;
    }
  }

  let confirmCallback = null;

  function showConfirmModal(message, onConfirm) {
    const modal = document.getElementById('confirm-modal');
    const msgEl = document.getElementById('confirm-modal-msg');
    if (!modal || !msgEl) {
      onConfirm();
      return;
    }
    msgEl.textContent = message;
    confirmCallback = onConfirm;
    modal.hidden = false;
  }

  function closeConfirmModal() {
    const modal = document.getElementById('confirm-modal');
    if (modal) modal.hidden = true;
    confirmCallback = null;
  }

  function finishMockExam(autoSubmit) {
    const exam = state.mock.exam;
    if (!exam) return;
    if (!autoSubmit) {
      const allItems = exam.sections.flatMap((s) => s.items);
      const unanswered = allItems.filter((it) => !isItemAnswered(state.mock.answers[it.id], it)).length;
      const msg =
        unanswered > 0
          ? `未回答の問題が ${unanswered} 問あります。このまま試験を終了して採点しますか？`
          : '試験を終了して採点しますか？';
      showConfirmModal(msg, () => finishMockExam(true));
      return;
    }

    stopMockTimer();
    let totalScore = 0;
    const sectionScores = [];
    const itemResults = {};

    for (const sec of exam.sections) {
      let secEarned = 0;
      for (const item of sec.items) {
        const ans = ensureAnswerObj(state.mock.answers, item);
        if (item.type === 'journal') {
          const ok = gradeJournal(ans, item.answer);
          const earned = ok ? item.points : 0;
          secEarned += earned;
          itemResults[item.id] = { earned, max: item.points, ok };
        } else {
          const g = gradeFill(ans, item.fields);
          secEarned += g.earnedPoints;
          itemResults[item.id] = { earned: g.earnedPoints, max: item.points, ok: g.allCorrect, details: g.details };
        }
      }
      totalScore += secEarned;
      sectionScores.push({ sectionNo: sec.sectionNo, title: sec.title, score: secEarned, max: sec.points });
    }

    const durationSec = Math.round((Date.now() - state.mock.startedAt) / 1000);
    const result = {
      examId: exam.id,
      title: exam.title,
      score: totalScore,
      total: exam.totalPoints,
      passed: totalScore >= exam.passingScore,
      sectionScores,
      itemResults,
      durationSec
    };

    Storage.recordMockExam({
      examId: result.examId,
      title: result.title,
      score: result.score,
      total: result.total,
      passed: result.passed,
      sectionScores: result.sectionScores,
      durationSec: result.durationSec
    });

    state.mock.active = false;
    state.mock.result = result;
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function updateBalanceBar(prefix, itemId) {
    const store = prefix === 'practice' ? state.practiceAnswers : state.mock.answers;
    const ans = store[itemId];
    if (!ans) return;
    const bar = document.querySelector(`[data-balance-for="${prefix}:${itemId}"]`);
    if (!bar) return;
    const dSum = (ans.debit || []).reduce((s, r) => s + (parseAmount(r.amount) || 0), 0);
    const cSum = (ans.credit || []).reduce((s, r) => s + (parseAmount(r.amount) || 0), 0);
    bar.classList.remove('balanced', 'unbalanced');
    if (dSum > 0 && dSum === cSum) bar.classList.add('balanced');
    else if (dSum !== cSum) bar.classList.add('unbalanced');
    const balText =
      dSum === 0 && cSum === 0
        ? '金額を入力してください'
        : dSum === cSum
          ? '貸借一致 ✓'
          : `貸借差額: ¥${formatYen(Math.abs(dSum - cSum))}`;
    bar.innerHTML = `
      <span>借方合計: <strong class="tabular">¥${formatYen(dSum)}</strong></span>
      <span>貸方合計: <strong class="tabular">¥${formatYen(cSum)}</strong></span>
      <span>${balText}</span>
    `;
  }

  /* ========================================================================
     Event Delegation
     ======================================================================== */

  document.addEventListener('click', (e) => {
    const target = e.target.closest('[data-nav], [data-start-mock], [data-filter], [data-select-q], [data-step-q], [data-grade-practice], [data-retry-practice], [data-practice-weak], [data-mock-sec], [data-toggle-flag], [data-finish-mock], [data-j-add], [data-j-remove], [data-reset-all]');
    if (!target) return;

    if (target.dataset.nav) {
      const nextNav = target.dataset.nav;
      if (state.mock.active && nextNav !== 'mock') {
        showConfirmModal('CBT模擬試験の途中です。画面を移動するとタイマーが停止します。よろしいですか？', () => {
          stopMockTimer();
          state.mock.active = false;
          state.view = nextNav;
          render();
          window.scrollTo({ top: 0 });
        });
        return;
      }
      state.view = nextNav;
      render();
      window.scrollTo({ top: 0 });
      return;
    }

    if (target.dataset.startMock) {
      startMockExam(target.dataset.startMock);
      return;
    }

    if (target.dataset.practiceWeak) {
      state.practiceFilter = 'WEAK';
      state.practiceIndex = 0;
      state.view = 'practice';
      render();
      return;
    }

    if (target.dataset.filter) {
      state.practiceFilter = target.dataset.filter;
      state.practiceIndex = 0;
      render();
      return;
    }

    if (target.dataset.selectQ !== undefined) {
      state.practiceIndex = Number(target.dataset.selectQ);
      render();
      return;
    }

    if (target.dataset.stepQ !== undefined) {
      const list = getFilteredPracticeList();
      const next = state.practiceIndex + Number(target.dataset.stepQ);
      if (next >= 0 && next < list.length) {
        state.practiceIndex = next;
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    if (target.dataset.gradePractice) {
      const qId = target.dataset.gradePractice;
      const q = ALL_PRACTICE.find((x) => x.id === qId);
      if (!q) return;
      const ans = ensureAnswerObj(state.practiceAnswers, q);
      if (q.type === 'journal') {
        ans.isCorrect = gradeJournal(ans, q.answer);
      } else {
        const g = gradeFill(ans, q.fields);
        ans.isCorrect = g.allCorrect;
        ans.details = g.details;
      }
      ans.graded = true;
      Storage.recordPractice(q.id, ans.isCorrect);
      render();
      return;
    }

    if (target.dataset.retryPractice) {
      delete state.practiceAnswers[target.dataset.retryPractice];
      render();
      return;
    }

    if (target.dataset.mockSec !== undefined) {
      const idx = Number(target.dataset.mockSec);
      if (state.mock.exam && idx >= 0 && idx < state.mock.exam.sections.length) {
        state.mock.sectionIdx = idx;
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    if (target.dataset.toggleFlag) {
      const id = target.dataset.toggleFlag;
      state.mock.flags[id] = !state.mock.flags[id];
      render();
      return;
    }

    if (target.dataset.finishMock) {
      finishMockExam(false);
      return;
    }

    if (target.dataset.jAdd) {
      const [prefix, itemId, side] = target.dataset.jAdd.split(':');
      const store = prefix === 'practice' ? state.practiceAnswers : state.mock.answers;
      if (store[itemId] && store[itemId][side].length < 6) {
        store[itemId][side].push({ account: '', amount: '' });
        render();
      }
      return;
    }

    if (target.dataset.jRemove) {
      const [prefix, itemId, side, idxStr] = target.dataset.jRemove.split(':');
      const store = prefix === 'practice' ? state.practiceAnswers : state.mock.answers;
      if (store[itemId] && store[itemId][side].length > 1) {
        store[itemId][side].splice(Number(idxStr), 1);
        render();
      }
      return;
    }

    if (target.dataset.resetAll) {
      showConfirmModal('すべての学習履歴・模擬試験スコアを初期化します。よろしいですか？', () => {
        Storage.resetAll();
        state.practiceAnswers = {};
        render();
      });
    }
  });

  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.jPrefix) {
      const store = el.dataset.jPrefix === 'practice' ? state.practiceAnswers : state.mock.answers;
      const ans = store[el.dataset.jId];
      if (!ans) return;
      const row = ans[el.dataset.jSide][Number(el.dataset.jIdx)];
      if (!row) return;
      row[el.dataset.jField] = el.value;
      if (el.dataset.jField === 'amount') {
        updateBalanceBar(el.dataset.jPrefix, el.dataset.jId);
      }
    } else if (el.dataset.fPrefix) {
      const store = el.dataset.fPrefix === 'practice' ? state.practiceAnswers : state.mock.answers;
      const ans = store[el.dataset.fId];
      if (!ans) return;
      ans.fields[el.dataset.fKey] = el.value;
    }
  });

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.jPrefix && el.dataset.jField === 'account') {
      const store = el.dataset.jPrefix === 'practice' ? state.practiceAnswers : state.mock.answers;
      const ans = store[el.dataset.jId];
      if (ans && ans[el.dataset.jSide][Number(el.dataset.jIdx)]) {
        ans[el.dataset.jSide][Number(el.dataset.jIdx)].account = el.value;
      }
    }
  });

  document.addEventListener(
    'blur',
    (e) => {
      const el = e.target;
      if (el.classList && el.classList.contains('amount-input')) {
        const n = parseAmount(el.value);
        if (!Number.isNaN(n)) {
          el.value = formatYen(n);
        }
      }
    },
    true
  );

  /* ========================================================================
     Floating Tools Initialization (Calculator & Memo)
     ======================================================================== */

  function initTools() {
    const calcPanel = document.getElementById('calc-panel');
    const memoPanel = document.getElementById('memo-panel');
    const calcToggle = document.getElementById('toggle-calc-btn');
    const memoToggle = document.getElementById('toggle-memo-btn');
    const memoArea = document.getElementById('memo-textarea');

    new window.BokiCalculator(calcPanel);

    calcToggle.addEventListener('click', () => {
      calcPanel.hidden = !calcPanel.hidden;
      calcToggle.classList.toggle('active', !calcPanel.hidden);
    });

    document.getElementById('calc-close-btn').addEventListener('click', () => {
      calcPanel.hidden = true;
      calcToggle.classList.remove('active');
    });

    memoToggle.addEventListener('click', () => {
      memoPanel.hidden = !memoPanel.hidden;
      memoToggle.classList.toggle('active', !memoPanel.hidden);
    });

    document.getElementById('memo-close-btn').addEventListener('click', () => {
      memoPanel.hidden = true;
      memoToggle.classList.remove('active');
    });

    memoArea.value = Storage.getMemo('global');
    memoArea.addEventListener('input', () => {
      Storage.saveMemo('global', memoArea.value);
    });

    document.getElementById('memo-clear-btn').addEventListener('click', () => {
      if (!memoArea.value) return;
      showConfirmModal('計算メモをクリアしますか？', () => {
        memoArea.value = '';
        Storage.saveMemo('global', '');
      });
    });

    const confirmOkBtn = document.getElementById('confirm-ok-btn');
    const confirmCancelBtn = document.getElementById('confirm-cancel-btn');
    const confirmModal = document.getElementById('confirm-modal');
    if (confirmOkBtn) {
      confirmOkBtn.addEventListener('click', () => {
        const cb = confirmCallback;
        closeConfirmModal();
        if (cb) cb();
      });
    }
    if (confirmCancelBtn) {
      confirmCancelBtn.addEventListener('click', closeConfirmModal);
    }
    if (confirmModal) {
      confirmModal.addEventListener('click', (e) => {
        if (e.target === confirmModal) closeConfirmModal();
      });
    }

    // Drag for memo panel
    const memoHeader = document.getElementById('memo-header');
    let dragging = false;
    let sx = 0, sy = 0, ol = 0, ot = 0;
    memoHeader.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      dragging = true;
      const r = memoPanel.getBoundingClientRect();
      ol = r.left; ot = r.top; sx = e.clientX; sy = e.clientY;
      memoPanel.style.right = 'auto';
      memoPanel.style.bottom = 'auto';
      memoPanel.style.left = `${ol}px`;
      memoPanel.style.top = `${ot}px`;
      const move = (ev) => {
        if (!dragging) return;
        const nx = Math.max(8, Math.min(window.innerWidth - memoPanel.offsetWidth - 8, ol + ev.clientX - sx));
        const ny = Math.max(8, Math.min(window.innerHeight - memoPanel.offsetHeight - 8, ot + ev.clientY - sy));
        memoPanel.style.left = `${nx}px`;
        memoPanel.style.top = `${ny}px`;
      };
      const up = () => {
        dragging = false;
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
      };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });
  }

  function bootstrap() {
    initTools();
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})();
