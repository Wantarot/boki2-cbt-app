/**
 * LocalStorage 学習データ・模擬試験成績・弱点問題管理モジュール
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'boki2_cbt_app_v1';

  const defaultState = () => ({
    practiceHistory: {}, // { [questionId]: { attempts: number, correct: number, lastCorrect: boolean, lastAt: string } }
    mockHistory: [],     // [{ examId, title, score, total, passed, sectionScores, durationSec, completedAt }]
    memos: {},           // { [contextId]: string }
    settings: {
      showHints: true
    }
  });

  let memoryFallback = defaultState();

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return Object.assign(defaultState(), memoryFallback);
      const parsed = JSON.parse(raw);
      memoryFallback = Object.assign(defaultState(), parsed);
      return memoryFallback;
    } catch (_) {
      return Object.assign(defaultState(), memoryFallback);
    }
  }

  function save(state) {
    memoryFallback = state;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      // Fallback to in-memory storage when localStorage is unavailable
    }
  }

  const Storage = {
    getState() {
      return load();
    },

    recordPractice(questionId, isCorrect) {
      const state = load();
      const prev = state.practiceHistory[questionId] || {
        attempts: 0,
        correct: 0,
        lastCorrect: false,
        lastAt: null
      };
      state.practiceHistory[questionId] = {
        attempts: prev.attempts + 1,
        correct: prev.correct + (isCorrect ? 1 : 0),
        lastCorrect: isCorrect,
        lastAt: new Date().toISOString()
      };
      save(state);
      return state;
    },

    recordMockExam(result) {
      const state = load();
      state.mockHistory.unshift({
        ...result,
        completedAt: new Date().toISOString()
      });
      if (state.mockHistory.length > 30) {
        state.mockHistory = state.mockHistory.slice(0, 30);
      }
      save(state);
      return state;
    },

    getMemo(key) {
      const state = load();
      return state.memos[key] || '';
    },

    saveMemo(key, text) {
      const state = load();
      state.memos[key] = text;
      save(state);
    },

    getWeakQuestionIds() {
      const state = load();
      return Object.entries(state.practiceHistory)
        .filter(([, rec]) => rec.attempts > 0 && !rec.lastCorrect)
        .map(([id]) => id);
    },

    getCategoryStats(allQuestions) {
      const state = load();
      const map = new Map();
      for (const q of allQuestions) {
        if (!map.has(q.category)) {
          map.set(q.category, { category: q.category, total: 0, attempted: 0, mastered: 0, attempts: 0, correct: 0 });
        }
        const entry = map.get(q.category);
        entry.total += 1;
        const rec = state.practiceHistory[q.id];
        if (rec && rec.attempts > 0) {
          entry.attempted += 1;
          entry.attempts += rec.attempts;
          entry.correct += rec.correct;
          if (rec.lastCorrect) entry.mastered += 1;
        }
      }
      return Array.from(map.values());
    },

    resetAll() {
      save(defaultState());
    }
  };

  global.Boki2Storage = Storage;
})(window);
