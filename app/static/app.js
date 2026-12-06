/* Calculadora científica: lógica de la interfaz.
 *
 * La interfaz arma una expresión de texto (por ejemplo "sin(30)+2^3") y la
 * envía a la API /api/evaluate, que la evalúa de forma segura en Python.
 */
(function () {
  "use strict";

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  const els = {
    app: $("#app"),
    exprLine: $("#exprLine"),
    resultLine: $("#resultLine"),
    angleBtn: $("#angleBtn"),
    feBtn: $("#feBtn"),
    themeBtn: $("#themeBtn"),
    historyBtn: $("#historyBtn"),
    side: $("#side"),
    scrim: $("#scrim"),
    closeSide: $("#closeSide"),
    tabHistory: $("#tabHistory"),
    tabMemory: $("#tabMemory"),
    historyPanel: $("#historyPanel"),
    memoryPanel: $("#memoryPanel"),
    historyList: $("#historyList"),
    memoryList: $("#memoryList"),
    historyEmpty: $("#historyEmpty"),
    memoryEmpty: $("#memoryEmpty"),
    clearSide: $("#clearSide"),
  };

  const store = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem("calc." + key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch (_) {
        return fallback;
      }
    },
    set(key, value) {
      try { localStorage.setItem("calc." + key, JSON.stringify(value)); } catch (_) { /* sin espacio */ }
    },
  };

  const ANGLES = ["deg", "rad", "grad"];
  const MAX_HISTORY = 50;

  const state = {
    expr: "",            // expresión en edición (sintaxis de la API)
    top: "",             // línea superior (expresión ya evaluada)
    evaluated: false,    // se acaba de pulsar "="
    lastDisplay: "0",    // último resultado formateado por la API
    lastValue: 0,
    error: "",
    busy: false,
    second: false,
    trig2nd: false,
    hyp: false,
    angle: store.get("angle", "deg"),
    fe: store.get("fe", false),
    history: store.get("history", []),
    memory: store.get("memory", []),
    tab: "history",
  };

  /* ---------------------------------------------------------------------
   * Utilidades de la expresión
   * ------------------------------------------------------------------- */

  const OPERATOR_END = /( mod |\*10\^|[+\-*/^])$/;
  const NUMBER_END = /(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/;
  const CONST_END = /(?:^|[^a-z])(pi|e)$/;

  function endsWithOperand(s) {
    return /[\d.)!%]$/.test(s) || CONST_END.test(s);
  }

  function openParens(s) {
    let n = 0;
    for (const ch of s) {
      if (ch === "(") n++;
      else if (ch === ")") n--;
    }
    return n;
  }

  /** Índice donde empieza el último operando de `s`, o -1 si no hay. */
  function lastOperandStart(s) {
    const postfix = s.match(/[!%]+$/);
    if (postfix) {
      return lastOperandStart(s.slice(0, -postfix[0].length));
    }
    if (s.endsWith(")")) {
      let depth = 0;
      for (let i = s.length - 1; i >= 0; i--) {
        if (s[i] === ")") depth++;
        else if (s[i] === "(") {
          depth--;
          if (depth === 0) {
            let j = i;
            // Incluye el nombre de la función (letras, p. ej. "sqrt", "log").
            while (j > 0 && /[a-z]/.test(s[j - 1])) j--;
            return j;
          }
        }
      }
      return -1;
    }
    const num = s.match(NUMBER_END);
    if (num) return s.length - num[0].length;
    const c = s.match(/(pi|e)$/);
    if (c && CONST_END.test(s)) return s.length - c[1].length;
    return -1;
  }

  function resultAsOperand() {
    const d = state.lastDisplay;
    return d.startsWith("-") ? "(" + d + ")" : d;
  }

  /** Convierte la sintaxis interna en texto legible para la pantalla. */
  function pretty(s) {
    return s
      .replace(/sqrt\(/g, "√(")
      .replace(/cbrt\(/g, "∛(")
      .replace(/ncr\(/g, "nCr(")
      .replace(/npr\(/g, "nPr(")
      .replace(/\bpi\b/g, "π")
      .replace(/\*/g, "×")
      .replace(/\//g, "÷")
      .replace(/-/g, "−")
      .replace(/,/g, ", ");
  }

  /** Agrega separadores de miles a un número formateado por la API. */
  function groupDigits(text) {
    const m = text.match(/^(-?)(\d+)(\.\d+)?(e.*)?$/);
    if (!m) return text;
    const int = m[2].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return m[1] + int + (m[3] || "") + (m[4] || "");
  }

  function formatValue(value, display) {
    if (state.fe) {
      let [mant, exp] = Number(value).toExponential(14).split("e");
      mant = mant.replace(/\.?0+$/, "");
      return mant + "e" + (exp.startsWith("-") ? exp : exp.replace(/^\+?/, "+"));
    }
    return groupDigits(display);
  }

  function cleanNumber(x) {
    const n = Number(x.toPrecision(15));
    return Object.is(n, -0) ? 0 : n;
  }

  function numberToDisplay(x) {
    const s = String(cleanNumber(x));
    return s.replace(/e\+?/, (m) => (m === "e" ? "e" : "e+")).replace("e+-", "e-");
  }

  /* ---------------------------------------------------------------------
   * API
   * ------------------------------------------------------------------- */

  async function apiEvaluate(expression) {
    let res;
    try {
      res = await fetch("/api/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expression, angle_mode: state.angle }),
      });
    } catch (_) {
      throw new Error("No se pudo conectar con el servidor");
    }
    let data = {};
    try { data = await res.json(); } catch (_) { /* respuesta vacía */ }
    if (!res.ok) {
      let msg = data.error;
      if (!msg && Array.isArray(data.detail)) msg = "Expresión no válida";
      throw new Error(msg || "Error del servidor (" + res.status + ")");
    }
    return data;
  }

  /* ---------------------------------------------------------------------
   * Acciones de edición
   * ------------------------------------------------------------------- */

  function resetIfError() {
    if (state.error) {
      state.error = "";
      state.expr = "";
      state.top = "";
      state.evaluated = false;
    }
  }

  /** Prepara la expresión para empezar un operando nuevo. */
  function beginOperand() {
    resetIfError();
    if (state.evaluated) {
      state.expr = "";
      state.top = "";
      state.evaluated = false;
    }
  }

  /** Prepara la expresión para continuar desde el último resultado. */
  function continueFromResult() {
    resetIfError();
    if (state.evaluated) {
      state.expr = resultAsOperand();
      state.evaluated = false;
    }
  }

  function insertDigit(d) {
    beginOperand();
    let s = state.expr;
    if (/[)!%]$/.test(s) || CONST_END.test(s)) s += "*";
    const current = (s.match(/(\d*\.?\d*)$/) || [""])[0];
    if (d === ".") {
      if (current.includes(".")) return;
      if (current === "") s += "0";
    } else if (current === "0") {
      s = s.slice(0, -1);
    }
    state.expr = s + d;
  }

  /** Inserta un operando completo (constante, memoria, aleatorio, "func("). */
  function insertOperand(text) {
    beginOperand();
    if (endsWithOperand(state.expr)) state.expr += "*";
    state.expr += text;
  }

  function insertOperator(op) {
    continueFromResult();
    let s = state.expr;
    if (s === "") {
      s = op === "-" ? "" : "0";
    } else if (/[(,]$/.test(s)) {
      if (op !== "-") return;
    } else if (OPERATOR_END.test(s)) {
      s = s.replace(OPERATOR_END, "");
      if (/[(,]$/.test(s) && op !== "-") { state.expr = s; return; }
    }
    state.expr = s + op;
  }

  /** Aplica una función al último operando, o inserta su forma prefija. */
  function applyFunction(def) {
    continueFromResult();
    const idx = lastOperandStart(state.expr);
    if (idx < 0) {
      if (def.prefix) insertOperand(def.prefix);
      return;
    }
    const operand = state.expr.slice(idx);
    state.expr = state.expr.slice(0, idx) + def.wrap(operand);
  }

  const wrapCall = (name) => ({ wrap: (o) => name + "(" + o + ")", prefix: name + "(" });
  const wrapOpen = (name) => ({ wrap: (o) => name + "(" + o + ",", prefix: name + "(" });

  const FUNCTIONS = {
    sqr: { wrap: (o) => o + "^2" },
    cube: { wrap: (o) => o + "^3" },
    inv: { wrap: (o) => "(1/" + o + ")", prefix: "1/(" },
    abs: wrapCall("abs"),
    sqrt: wrapCall("sqrt"),
    cbrt: wrapCall("cbrt"),
    fact: { wrap: (o) => o + "!" },
    percent: { wrap: (o) => o + "%" },
    yroot: wrapOpen("root"),
    tenx: { wrap: (o) => "10^" + o, prefix: "10^" },
    twox: { wrap: (o) => "2^" + o, prefix: "2^" },
    log: wrapCall("log"),
    logy: wrapOpen("log"),
    ln: wrapCall("ln"),
    ex: wrapCall("exp"),
    floor: wrapCall("floor"),
    ceil: wrapCall("ceil"),
    round: wrapCall("round"),
    ncr: wrapOpen("ncr"),
    npr: wrapOpen("npr"),
  };

  function runFunction(name) {
    if (name === "pow") return insertOperator("^");
    if (name === "rand") return insertOperand(String(cleanNumber(Math.random())));
    const def = FUNCTIONS[name];
    if (def) applyFunction(def);
  }

  function trigName(base) {
    const recip = ["sec", "csc", "cot"].includes(base);
    if (recip && state.hyp && state.trig2nd) return null;
    let name = base;
    if (state.hyp) name += "h";
    if (state.trig2nd) name = "a" + name;
    return name;
  }

  function negate() {
    continueFromResult();
    const s = state.expr;
    const idx = lastOperandStart(s);
    if (idx < 0) {
      if (s === "" || /[(,]$/.test(s)) state.expr = s + "-";
      else if (!s.endsWith("-")) state.expr = s + "(-";
      return;
    }
    const operand = s.slice(idx);
    const m = operand.match(/^\(-(.*)\)$/);
    if (m && openParens(m[1]) === 0 && lastOperandStart(m[1]) === 0) {
      state.expr = s.slice(0, idx) + m[1];
    } else {
      state.expr = s.slice(0, idx) + "(-" + operand + ")";
    }
  }

  function leftParen() {
    insertOperand("(");
  }

  function rightParen() {
    resetIfError();
    if (state.evaluated) return;
    const s = state.expr;
    if (openParens(s) > 0 && !OPERATOR_END.test(s) && !/[(,]$/.test(s)) state.expr = s + ")";
  }

  function backspace() {
    if (state.error) {
      state.error = "";
      return;
    }
    if (state.evaluated) {
      state.top = "";
      return;
    }
    state.expr = state.expr.replace(/( mod |\*10\^|[a-z0-9]*[a-z]\(|pi|.)$/, "");
  }

  function clearAll() {
    state.expr = "";
    state.top = "";
    state.evaluated = false;
    state.error = "";
    state.lastDisplay = "0";
    state.lastValue = 0;
  }

  async function equals() {
    if (state.busy || state.evaluated || state.error) return;
    // Un operador colgante al final se ignora: "2+3×" se evalúa como "2+3".
    let expr = state.expr.replace(OPERATOR_END, "");
    if (!expr) return;
    expr += ")".repeat(Math.max(0, openParens(expr)));
    state.busy = true;
    try {
      const data = await apiEvaluate(expr);
      state.top = pretty(expr) + " =";
      state.lastDisplay = data.display;
      state.lastValue = data.result;
      state.evaluated = true;
      state.expr = expr;
      addHistory({ expr, display: data.display, value: data.result });
      render(true);
    } catch (err) {
      state.top = pretty(expr);
      state.error = err.message;
      render();
    } finally {
      state.busy = false;
    }
  }

  /** Valor numérico de lo que se ve en pantalla (para la memoria). */
  async function currentValue() {
    if (state.error) return null;
    if (state.evaluated) return state.lastValue;
    if (!state.expr) return 0;
    try {
      const expr = state.expr + ")".repeat(Math.max(0, openParens(state.expr)));
      const data = await apiEvaluate(expr);
      return data.result;
    } catch (err) {
      state.top = pretty(state.expr);
      state.error = err.message;
      render();
      return null;
    }
  }

  /* ---------------------------------------------------------------------
   * Historial y memoria
   * ------------------------------------------------------------------- */

  function addHistory(entry) {
    state.history.unshift(entry);
    state.history = state.history.slice(0, MAX_HISTORY);
    store.set("history", state.history);
    renderSide();
  }

  function saveMemory() {
    store.set("memory", state.memory);
    renderSide();
    render();
  }

  async function memoryAction(action, index = 0) {
    if (action === "clear") {
      if (index === -1) state.memory = [];
      else state.memory.splice(index, 1);
      return saveMemory();
    }
    if (action === "recall") {
      if (!state.memory.length) return;
      const v = state.memory[index];
      insertOperand(v < 0 ? "(" + numberToDisplay(v) + ")" : numberToDisplay(v));
      return render();
    }
    const value = await currentValue();
    if (value === null) return;
    if (action === "store" || (!state.memory.length && action !== "store")) {
      state.memory.unshift(cleanNumber(action === "sub" ? -value : value));
    } else if (action === "add") {
      state.memory[index] = cleanNumber(state.memory[index] + value);
    } else if (action === "sub") {
      state.memory[index] = cleanNumber(state.memory[index] - value);
    }
    if (!state.evaluated && state.expr) {
      // Igual que en las calculadoras de escritorio, el valor queda "cerrado".
      state.lastValue = value;
      state.lastDisplay = numberToDisplay(value);
    }
    saveMemory();
  }

  function restoreHistory(entry) {
    state.error = "";
    state.expr = entry.expr;
    state.top = pretty(entry.expr) + " =";
    state.lastDisplay = entry.display;
    state.lastValue = entry.value;
    state.evaluated = true;
    closeSide();
    render(true);
  }

  /* ---------------------------------------------------------------------
   * Renderizado
   * ------------------------------------------------------------------- */

  function fitResult() {
    const el = els.resultLine;
    let size = 48;
    el.style.fontSize = size + "px";
    while (el.scrollWidth > el.clientWidth && size > 20) {
      size -= 2;
      el.style.fontSize = size + "px";
    }
  }

  function render(animate) {
    const r = els.resultLine;
    r.classList.toggle("error", Boolean(state.error));
    if (state.error) {
      r.textContent = state.error;
    } else if (state.evaluated) {
      r.textContent = formatValue(state.lastValue, state.lastDisplay);
    } else {
      r.textContent = pretty(state.expr) || "0";
    }
    els.exprLine.textContent = state.top;
    fitResult();
    if (state.error) r.style.fontSize = Math.min(parseInt(r.style.fontSize, 10), 26) + "px";
    if (animate) {
      r.classList.remove("pop");
      void r.offsetWidth;
      r.classList.add("pop");
    }

    els.angleBtn.textContent = state.angle.toUpperCase();
    els.angleBtn.setAttribute("aria-label", "Unidad de ángulo: " + { deg: "grados", rad: "radianes", grad: "gradianes" }[state.angle]);
    els.feBtn.setAttribute("aria-pressed", String(state.fe));

    const hasMem = state.memory.length > 0;
    $$('[data-mem="clear"], [data-mem="recall"]').forEach((b) => (b.disabled = !hasMem));
  }

  function renderToggles() {
    $$("[data-toggle]").forEach((b) => b.setAttribute("aria-pressed", String(state[b.dataset.toggle])));
    $$("[data-fn2]").forEach((b) => {
      b.textContent = state.second ? b.dataset.l2 : b.dataset.l1;
    });
    $$("[data-trig]").forEach((b) => {
      const name = trigName(b.dataset.trig);
      b.disabled = name === null;
      b.innerHTML = name === null ? b.dataset.trig : formatTrigLabel(b.dataset.trig);
    });
  }

  function formatTrigLabel(base) {
    let label = base + (state.hyp ? "h" : "");
    if (state.trig2nd) label += "<sup>−1</sup>";
    return "<span>" + label + "</span>";
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function renderSide() {
    els.historyList.replaceChildren(
      ...state.history.map((entry) => {
        const li = el("li");
        const btn = el("button", "item");
        btn.type = "button";
        btn.append(el("span", "item-expr", pretty(entry.expr) + " ="), el("span", "item-result", groupDigits(entry.display)));
        btn.addEventListener("click", () => restoreHistory(entry));
        li.append(btn);
        return li;
      })
    );
    els.historyEmpty.hidden = state.history.length > 0;

    els.memoryList.replaceChildren(
      ...state.memory.map((value, i) => {
        const li = el("li", "item");
        const val = el("button", "item-result", groupDigits(numberToDisplay(value)));
        val.type = "button";
        val.style.width = "100%";
        val.style.textAlign = "right";
        val.title = "Recuperar este valor";
        val.addEventListener("click", () => memoryAction("recall", i));
        const actions = el("div", "mem-actions");
        [["MC", "clear"], ["M+", "add"], ["M−", "sub"]].forEach(([label, action]) => {
          const b = el("button", "", label);
          b.type = "button";
          b.addEventListener("click", () => memoryAction(action, i));
          actions.append(b);
        });
        li.append(val, actions);
        return li;
      })
    );
    els.memoryEmpty.hidden = state.memory.length > 0;

    const isHistory = state.tab === "history";
    els.tabHistory.setAttribute("aria-selected", String(isHistory));
    els.tabMemory.setAttribute("aria-selected", String(!isHistory));
    els.historyPanel.hidden = !isHistory;
    els.memoryPanel.hidden = isHistory;
    els.clearSide.setAttribute("aria-label", isHistory ? "Borrar historial" : "Borrar memoria");
    els.clearSide.title = els.clearSide.getAttribute("aria-label");
  }

  /* ---------------------------------------------------------------------
   * Eventos de los botones
   * ------------------------------------------------------------------- */

  function closeMenus() {
    $$(".popover").forEach((p) => (p.hidden = true));
    $$("[data-menu]").forEach((b) => b.setAttribute("aria-expanded", "false"));
  }

  function handleKey(btn) {
    const d = btn.dataset;
    if (d.insert !== undefined) {
      if (d.insert === ",") {
        const s = state.expr;
        if (!state.evaluated && openParens(s) > 0 && endsWithOperand(s)) state.expr += ",";
      } else {
        insertDigit(d.insert);
      }
    } else if (d.op !== undefined) {
      insertOperator(d.op);
    } else if (d.const) {
      insertOperand(d.const);
    } else if (d.fn) {
      runFunction(state.second && d.fn2 ? d.fn2 : d.fn);
    } else if (d.trig) {
      const name = trigName(d.trig);
      if (name) applyFunction(wrapCall(name));
    } else if (d.toggle) {
      state[d.toggle] = !state[d.toggle];
      renderToggles();
      return;
    } else if (d.action) {
      ({
        clear: clearAll,
        back: backspace,
        negate,
        lpar: leftParen,
        rpar: rightParen,
        equals,
      })[d.action]();
      if (d.action === "equals") return;
    }
    if (btn.closest(".popover")) closeMenus();
    render();
  }

  document.addEventListener("click", (e) => {
    const menuBtn = e.target.closest("[data-menu]");
    if (menuBtn) {
      const pop = document.getElementById(menuBtn.dataset.menu);
      const willOpen = pop.hidden;
      closeMenus();
      pop.hidden = !willOpen;
      menuBtn.setAttribute("aria-expanded", String(willOpen));
      return;
    }
    if (!e.target.closest(".popover")) closeMenus();

    const key = e.target.closest(".key");
    if (key && !key.disabled) return handleKey(key);

    const mem = e.target.closest("[data-mem]");
    if (mem && !mem.disabled) memoryAction(mem.dataset.mem, mem.dataset.mem === "clear" ? -1 : 0);
  });

  els.angleBtn.addEventListener("click", () => {
    state.angle = ANGLES[(ANGLES.indexOf(state.angle) + 1) % ANGLES.length];
    store.set("angle", state.angle);
    render();
  });

  els.feBtn.addEventListener("click", () => {
    state.fe = !state.fe;
    store.set("fe", state.fe);
    render();
  });

  els.themeBtn.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("calc.theme", next);
  });

  function openSide() {
    els.app.classList.add("side-open");
    els.scrim.hidden = false;
    els.historyBtn.setAttribute("aria-expanded", "true");
  }

  function closeSide() {
    els.app.classList.remove("side-open");
    els.scrim.hidden = true;
    els.historyBtn.setAttribute("aria-expanded", "false");
  }

  els.historyBtn.addEventListener("click", openSide);
  els.closeSide.addEventListener("click", closeSide);
  els.scrim.addEventListener("click", closeSide);

  els.tabHistory.addEventListener("click", () => { state.tab = "history"; renderSide(); });
  els.tabMemory.addEventListener("click", () => { state.tab = "memory"; renderSide(); });

  els.clearSide.addEventListener("click", () => {
    if (state.tab === "history") {
      state.history = [];
      store.set("history", []);
      renderSide();
    } else {
      memoryAction("clear", -1);
    }
  });

  /* ---------------------------------------------------------------------
   * Teclado físico
   * ------------------------------------------------------------------- */

  const KEYMAP = {
    Enter: '[data-action="equals"]',
    "=": '[data-action="equals"]',
    Backspace: '[data-action="back"]',
    Escape: '[data-action="clear"]',
    Delete: '[data-action="clear"]',
    F9: '[data-action="negate"]',
    "(": '[data-action="lpar"]',
    ")": '[data-action="rpar"]',
    "+": '#keypad [data-op="+"]',
    "-": '#keypad [data-op="-"]',
    "*": '#keypad [data-op="*"]',
    "/": '#keypad [data-op="/"]',
    "!": '[data-fn="fact"]',
    p: '[data-const="pi"]',
    e: '[data-const="e"]',
    r: '[data-fn="inv"]',
    q: '[data-fn="sqr"]',
    "@": '[data-fn="sqrt"]',
    l: '[data-fn="log"]',
    n: '[data-fn="ln"]',
  };

  const TRIG_KEYS = { s: "sin", o: "cos", t: "tan" };
  const MEM_KEYS = { m: "store", r: "recall", p: "add", q: "sub", l: "clear" };

  function flash(btn) {
    if (!btn) return;
    btn.classList.add("flash");
    setTimeout(() => btn.classList.remove("flash"), 120);
  }

  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey) {
      const k = e.key.toLowerCase();
      if (e.shiftKey && k === "d") {
        e.preventDefault();
        state.history = [];
        store.set("history", []);
        renderSide();
        return;
      }
      if (MEM_KEYS[k] && !e.shiftKey) {
        e.preventDefault();
        memoryAction(MEM_KEYS[k], k === "l" ? -1 : 0);
      }
      return;
    }
    if (e.altKey) return;

    if (e.key === "Escape" && $$(".popover").some((p) => !p.hidden)) {
      closeMenus();
      return;
    }
    if (e.key === "Escape" && els.app.classList.contains("side-open")) {
      closeSide();
      return;
    }
    // No interferir con la navegación por teclado sobre botones.
    if ((e.key === "Enter" || e.key === " ") && document.activeElement && document.activeElement.tagName === "BUTTON" && document.activeElement !== document.body) {
      if (e.key === " ") return;
      e.preventDefault();
      document.activeElement.blur();
    }

    const key = e.key;
    let handled = true;
    if (/^[0-9]$/.test(key)) {
      const btn = $('#keypad [data-insert="' + key + '"]');
      flash(btn);
      handleKey(btn);
    } else if (key === "." || key === ",") {
      const btn = $('#keypad [data-insert="."]');
      flash(btn);
      handleKey(btn);
    } else if (key === "^") {
      flash($('[data-fn="pow"]'));
      insertOperator("^");
      render();
    } else if (key === "%") {
      runFunction("percent");
      render();
    } else if (TRIG_KEYS[key]) {
      const name = trigName(TRIG_KEYS[key]);
      if (name) applyFunction(wrapCall(name));
      render();
    } else if (KEYMAP[key] && !(key.length === 1 && /[a-z]/.test(key) && e.shiftKey)) {
      const btn = $(KEYMAP[key]);
      flash(btn);
      if (key === "q" || key === "@" || key === "l" || key === "n") {
        // Los atajos siempre usan la función principal, aunque 2nd esté activo.
        runFunction(btn.dataset.fn);
        render();
      } else {
        handleKey(btn);
      }
    } else {
      handled = false;
    }
    if (handled) e.preventDefault();
  });

  /* ---------------------------------------------------------------------
   * Inicio
   * ------------------------------------------------------------------- */

  renderToggles();
  renderSide();
  render();
})();
