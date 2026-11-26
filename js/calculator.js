/**
 * 簿記試験対応 フローティング電卓モジュール
 * M+, M-, MR, MC, GT, 00, +/-, キーボード入力, ドラッグ移動, 結果コピー対応
 */
(function (global) {
  'use strict';

  class BokiCalculator {
    constructor(panelEl) {
      this.panel = panelEl;
      this.displayEl = panelEl.querySelector('#calc-display');
      this.exprEl = panelEl.querySelector('#calc-expr');
      this.memBadge = panelEl.querySelector('#calc-mem-badge');
      this.gtBadge = panelEl.querySelector('#calc-gt-badge');
      this.headerEl = panelEl.querySelector('#calc-header');

      this.current = '0';
      this.previous = null;
      this.operator = null;
      this.waitingForOperand = false;
      this.memory = 0;
      this.gt = 0;

      this.bindEvents();
      this.initDrag();
      this.render();
    }

    formatNumber(valStr) {
      if (valStr === 'Error') return 'Error';
      const num = Number(valStr);
      if (!Number.isFinite(num)) return 'Error';
      const parts = valStr.split('.');
      const intPart = parts[0];
      const sign = intPart.startsWith('-') ? '-' : '';
      const absInt = sign ? intPart.slice(1) : intPart;
      const formattedInt = absInt.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      return parts.length > 1 ? `${sign}${formattedInt}.${parts[1]}` : `${sign}${formattedInt}`;
    }

    roundResult(n) {
      if (!Number.isFinite(n)) return 'Error';
      const rounded = Math.round(n * 1e8) / 1e8;
      return String(rounded);
    }

    inputDigit(d) {
      if (this.current === 'Error') this.current = '0';
      if (this.waitingForOperand) {
        this.current = d === '00' ? '0' : d;
        this.waitingForOperand = false;
      } else {
        if (this.current === '0') {
          this.current = d === '00' ? '0' : d;
        } else if (this.current.replace(/[^0-9]/g, '').length < 12) {
          this.current += d;
        }
      }
      this.render();
    }

    inputDot() {
      if (this.current === 'Error') this.current = '0';
      if (this.waitingForOperand) {
        this.current = '0.';
        this.waitingForOperand = false;
      } else if (!this.current.includes('.')) {
        this.current += '.';
      }
      this.render();
    }

    toggleSign() {
      if (this.current === '0' || this.current === 'Error') return;
      this.current = this.current.startsWith('-') ? this.current.slice(1) : '-' + this.current;
      this.render();
    }

    backspace() {
      if (this.waitingForOperand || this.current === 'Error') return;
      if (this.current.length <= 1 || (this.current.length === 2 && this.current.startsWith('-'))) {
        this.current = '0';
      } else {
        this.current = this.current.slice(0, -1);
      }
      this.render();
    }

    clearEntry() {
      this.current = '0';
      this.render();
    }

    allClear() {
      this.current = '0';
      this.previous = null;
      this.operator = null;
      this.waitingForOperand = false;
      this.gt = 0;
      this.render();
    }

    compute(a, b, op) {
      switch (op) {
        case '+': return a + b;
        case '-': return a - b;
        case '*': return a * b;
        case '/': return b === 0 ? NaN : a / b;
        default: return b;
      }
    }

    setOperator(nextOp) {
      const inputVal = Number(this.current);
      if (!Number.isFinite(inputVal)) return;

      if (this.operator && !this.waitingForOperand) {
        const res = this.compute(this.previous, inputVal, this.operator);
        const resStr = this.roundResult(res);
        this.current = resStr;
        this.previous = resStr === 'Error' ? null : Number(resStr);
      } else {
        this.previous = inputVal;
      }
      this.operator = nextOp;
      this.waitingForOperand = true;
      this.render();
    }

    percent() {
      const val = Number(this.current);
      if (!Number.isFinite(val)) return;
      if (this.previous !== null && (this.operator === '+' || this.operator === '-')) {
        this.current = this.roundResult(this.previous * (val / 100));
      } else {
        this.current = this.roundResult(val / 100);
      }
      this.render();
    }

    equals() {
      if (this.operator === null || this.previous === null) return;
      const inputVal = Number(this.current);
      const res = this.compute(this.previous, inputVal, this.operator);
      const resStr = this.roundResult(res);
      if (resStr !== 'Error') {
        this.gt = Math.round((this.gt + Number(resStr)) * 1e8) / 1e8;
      }
      this.current = resStr;
      this.previous = null;
      this.operator = null;
      this.waitingForOperand = true;
      this.render();
    }

    memoryAction(act) {
      const val = Number(this.current);
      if (act === 'MC') this.memory = 0;
      else if (act === 'MR') {
        this.current = this.roundResult(this.memory);
        this.waitingForOperand = true;
      } else if (act === 'M+' && Number.isFinite(val)) {
        this.memory = Math.round((this.memory + val) * 1e8) / 1e8;
        this.waitingForOperand = true;
      } else if (act === 'M-' && Number.isFinite(val)) {
        this.memory = Math.round((this.memory - val) * 1e8) / 1e8;
        this.waitingForOperand = true;
      } else if (act === 'GT') {
        this.current = this.roundResult(this.gt);
        this.waitingForOperand = true;
      }
      this.render();
    }

    copyResult() {
      if (this.current === 'Error') return;
      const val = String(Math.round(Number(this.current)));
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(val).catch(() => {});
      }
      const btn = this.panel.querySelector('#calc-copy-btn');
      if (btn) {
        const orig = btn.textContent;
        btn.textContent = 'コピー済';
        setTimeout(() => { btn.textContent = orig; }, 1200);
      }
    }

    render() {
      this.displayEl.textContent = this.formatNumber(this.current);
      const opSymbol = { '+': '+', '-': '−', '*': '×', '/': '÷' }[this.operator] || '';
      this.exprEl.textContent =
        this.previous !== null && opSymbol ? `${this.formatNumber(String(this.previous))} ${opSymbol}` : '\u00A0';
      this.memBadge.classList.toggle('active', this.memory !== 0);
      this.gtBadge.classList.toggle('active', this.gt !== 0);
    }

    bindEvents() {
      this.panel.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-calc]');
        if (!btn) return;
        const action = btn.dataset.calc;
        if (/^[0-9]+$/.test(action)) this.inputDigit(action);
        else if (action === '.') this.inputDot();
        else if (['+', '-', '*', '/'].includes(action)) this.setOperator(action);
        else if (action === '=') this.equals();
        else if (action === 'AC') this.allClear();
        else if (action === 'C') this.clearEntry();
        else if (action === 'BS') this.backspace();
        else if (action === 'SIGN') this.toggleSign();
        else if (action === '%') this.percent();
        else if (['MC', 'MR', 'M+', 'M-', 'GT'].includes(action)) this.memoryAction(action);
        else if (action === 'COPY') this.copyResult();
      });

      document.addEventListener('keydown', (e) => {
        if (this.panel.hidden) return;
        const activeTag = document.activeElement ? document.activeElement.tagName : '';
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(activeTag)) return;

        if (e.key >= '0' && e.key <= '9') {
          e.preventDefault();
          this.inputDigit(e.key);
        } else if (e.key === '.') {
          e.preventDefault();
          this.inputDot();
        } else if (['+', '-', '*', '/'].includes(e.key)) {
          e.preventDefault();
          this.setOperator(e.key);
        } else if (e.key === 'Enter' || e.key === '=') {
          e.preventDefault();
          this.equals();
        } else if (e.key === 'Backspace') {
          e.preventDefault();
          this.backspace();
        } else if (e.key === 'Escape') {
          this.allClear();
        }
      });
    }

    initDrag() {
      let dragging = false;
      let startX = 0;
      let startY = 0;
      let origLeft = 0;
      let origTop = 0;

      const onDown = (e) => {
        if (e.target.closest('button')) return;
        dragging = true;
        const rect = this.panel.getBoundingClientRect();
        origLeft = rect.left;
        origTop = rect.top;
        startX = e.clientX;
        startY = e.clientY;
        this.panel.style.right = 'auto';
        this.panel.style.bottom = 'auto';
        this.panel.style.left = `${origLeft}px`;
        this.panel.style.top = `${origTop}px`;
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
      };

      const onMove = (e) => {
        if (!dragging) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        const maxX = window.innerWidth - this.panel.offsetWidth - 8;
        const maxY = window.innerHeight - this.panel.offsetHeight - 8;
        const nextX = Math.max(8, Math.min(maxX, origLeft + dx));
        const nextY = Math.max(8, Math.min(maxY, origTop + dy));
        this.panel.style.left = `${nextX}px`;
        this.panel.style.top = `${nextY}px`;
      };

      const onUp = () => {
        dragging = false;
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
      };

      this.headerEl.addEventListener('pointerdown', onDown);
    }
  }

  global.BokiCalculator = BokiCalculator;
})(window);
