/*!
 * Beszel容器卡片 — Sun-Panel 微应用
 * 每张卡片对应 Beszel 中的单个容器，显示状态点、CPU 与内存百分比及进度条。
 * 点击卡片打开可在卡片设置中修改的跳转地址。
 * 凭据仅从共享数据节点（widgetConfig.beszel_shared_bzpass）以模板替换方式注入。
 */
const MICRO_APP_ID = "vekixx-beszel-container-cards";
const WIDGET_KEY = "beszel-card-widget";
const CONFIG_PAGE = "beszel-card-config";
const API_VERSION = "1.0.19";
const VERSION = "0.1.0";
const SIZES = ["1x1", "1x2", "2x2"];
const DEFAULT_HUB = "";
const DEFAULT_ACCOUNT = "";
const PWD_NODE_KEY = "beszel_shared_bzpass";
const DATA_NODE_PATH = "widgetConfig." + PWD_NODE_KEY;

const PALETTE = [
  "#4f7cff", "#0ea5a4", "#f97316", "#a855f7",
  "#e11d48", "#0891b2", "#65a30d", "#6366f1",
  "#b45309", "#be185d", "#0f766e", "#475569"
];

/* ------------------------------------------------------------------ */
/* 基础工具                                                             */
/* ------------------------------------------------------------------ */

function esc(v) {
  return String(v == null ? "" : v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normHub(url) {
  let t = String(url == null ? "" : url).trim();
  if (!t) return "";
  if (!/^https?:\/\//i.test(t)) t = "http://" + t;
  return t.replace(/\/+$/, "");
}

function normLink(url) {
  const t = String(url == null ? "" : url).trim();
  if (!t) return "";
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return t;
  if (t.charAt(0) === "/") return t;
  return "http://" + t;
}

function hashOf(str) {
  let h = 0;
  const s = String(str || "");
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

function colorOf(name) {
  return PALETTE[hashOf(String(name || "").toLowerCase()) % PALETTE.length];
}

function hexToRgba(hex, alpha) {
  const m = /^#([0-9a-fA-F]{6})$/.exec(String(hex || "").trim());
  if (!m) return "";
  const n = parseInt(m[1], 16);
  return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + alpha + ")";
}

function initialOf(name) {
  const s = String(name || "").trim();
  if (!s) return "?";
  const ch = s[0];
  return /[a-z0-9]/i.test(ch) ? ch.toUpperCase() : ch;
}

function isRunning(status) {
  return /^up\b/i.test(String(status || "").trim());
}

function statusClass(status) {
  const s = String(status || "").toLowerCase();
  if (s.indexOf("unhealthy") >= 0 || s.indexOf("dead") >= 0 || s.indexOf("restarting") >= 0) return "err";
  if (isRunning(status)) return "run";
  if (s.indexOf("paused") >= 0 || s.indexOf("created") >= 0) return "warn";
  return "down";
}

function statusText(status) {
  const s = String(status || "").trim();
  if (!s) return "未知";
  if (isRunning(s)) return s.indexOf("unhealthy") >= 0 ? "异常" : "运行中";
  if (/^exited/i.test(s)) return "已停止";
  if (/^created/i.test(s)) return "未启动";
  if (/^paused/i.test(s)) return "已暂停";
  if (/^restarting/i.test(s)) return "重启中";
  return s.length > 16 ? s.slice(0, 16) + "…" : s;
}

function fmtCpu(v) {
  const n = Number(v);
  if (!isFinite(n) || n < 0) return "--";
  if (n >= 10) return Math.round(n) + "%";
  if (n >= 0.1) return (Math.round(n * 10) / 10).toFixed(1) + "%";
  if (n > 0) return "<0.1%";
  return "0%";
}

function fmtRam(mb) {
  const n = Number(mb);
  if (!isFinite(n) || n < 0) return "--";
  const gb = n / 1024;
  if (gb >= 0.1) return gb.toFixed(1) + " GB";
  return Math.round(n) + " MB";
}

function fmtPct(v) {
  const n = Number(v);
  if (!isFinite(n) || n < 0) return "--";
  if (n >= 10) return Math.round(n) + "%";
  if (n >= 0.1) return (Math.round(n * 10) / 10).toFixed(1) + "%";
  if (n > 0) return "<0.1%";
  return "0%";
}

function barPct(v) {
  const n = Number(v);
  if (!isFinite(n) || n <= 0) return 0;
  return Math.max(2, Math.min(100, n));
}

/* 平台 network.request 包装：返回响应 JSON（兼容字符串与双层包装） */
function platformRequest(api, targetUrl, opt) {
  const o = opt || {};
  const network = api && api.network;
  if (!network || typeof network.request !== "function") return Promise.resolve(null);
  const req = { targetUrl: targetUrl, method: o.method || "GET" };
  if (o.headers) req.headers = o.headers;
  if (o.body != null) req.body = o.body;
  const payload = { request: req };
  if (o.tmpl) payload.templateReplacements = o.tmpl;
  return network.request(payload).then(function (res) {
    if (res == null) return null;
    let d = res.data !== undefined ? res.data : res;
    if (typeof d === "string") {
      try { d = JSON.parse(d); } catch (e) { /* keep string */ }
    }
    if (d && typeof d === "object" && d.data !== undefined && d.items === undefined && d.token === undefined) {
      const inner = d.data;
      if (inner && typeof inner === "object" && (inner.items !== undefined || inner.token !== undefined)) d = inner;
    }
    return d;
  }).catch(function () { return null; });
}

/* 模块级 token 缓存：同一页面内所有卡片共享；sessionStorage 让同标签页刷新后复用令牌，减少登录触发限流 */
const authCache = { key: "", token: "", at: 0 };
const AUTH_STORE_KEY = "beszel_containers_auth_v1";

function jwtExpMs(token) {
  try {
    const parts = String(token || "").split(".");
    if (parts.length < 2) return 0;
    let b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    const o = JSON.parse(atob(b64));
    const exp = Number(o && o.exp);
    return isFinite(exp) && exp > 0 ? exp * 1000 : 0;
  } catch (e) { return 0; }
}

function loadAuthStore(key) {
  try {
    const raw = window.sessionStorage.getItem(AUTH_STORE_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw);
    if (!o || o.key !== key || !o.token) return null;
    const exp = Number(o.exp) || 0;
    if (exp && exp - Date.now() < 60000) return null;
    return o;
  } catch (e) { return null; }
}

function saveAuthStore(key, token) {
  try {
    window.sessionStorage.setItem(AUTH_STORE_KEY, JSON.stringify({ key: key, token: token, exp: jwtExpMs(token) }));
  } catch (e) { /* ignore */ }
}

function clearAuthStore() {
  try { window.sessionStorage.removeItem(AUTH_STORE_KEY); } catch (e) { /* ignore */ }
}

let authPending = { key: "", promise: null };

async function beszelLogin(api, cfg, pwdOverride, force) {
  const key = cfg.hubUrl + "|" + cfg.bzAccount;
  if (!force && authCache.key === key && authCache.token && (Date.now() - authCache.at) < 6 * 3600 * 1000) {
    return authCache.token;
  }
  if (pwdOverride == null && !force) {
    const st = loadAuthStore(key);
    if (st) {
      authCache.key = key;
      authCache.token = st.token;
      authCache.at = Date.now();
      return st.token;
    }
  }
  if (!cfg.bzAccount) throw new Error("未填写 Beszel 账号");
  if (pwdOverride == null && !cfg.bzPwdSet) throw new Error("未设置 Beszel 密码");
  /* 同一时刻多张卡片共用一次登录请求，避免并发登录触发 Beszel 限流 */
  if (pwdOverride == null && authPending.promise && authPending.key === key) {
    return authPending.promise;
  }
  const promise = (async function () {
    let body;
    let tmpl = null;
    if (pwdOverride != null) {
      body = JSON.stringify({ identity: cfg.bzAccount, password: pwdOverride });
    } else {
      body = JSON.stringify({ identity: cfg.bzAccount, password: "{{bzpass}}" });
      tmpl = [{ placeholder: "{{bzpass}}", fields: ["body"], dataNodeKey: DATA_NODE_PATH }];
    }
    const d = await platformRequest(api, cfg.hubUrl + "/api/collections/users/auth-with-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body,
      tmpl: tmpl
    });
    const tok = d && d.token ? String(d.token) : "";
    if (!tok) {
      if (d && d.message) throw new Error("Beszel 登录失败：" + String(d.message).slice(0, 80));
      throw new Error("Beszel 登录失败（检查 Hub 地址 / 账号 / 密码）");
    }
    authCache.key = key;
    authCache.token = tok;
    authCache.at = Date.now();
    saveAuthStore(key, tok);
    return tok;
  })();
  if (pwdOverride == null) {
    authPending = { key: key, promise: promise };
    const clear = function () { if (authPending.promise === promise) authPending = { key: "", promise: null }; };
    promise.then(clear, clear);
  }
  return promise;
}

async function beszelGet(api, cfg, path) {
  let token = await beszelLogin(api, cfg, null, false);
  let r = await platformRequest(api, cfg.hubUrl + path, { headers: { Authorization: token } });
  if (r && (r.status === 401 || r.status === 403 || r.code === 401 || r.code === 403)) {
    token = await beszelLogin(api, cfg, null, true);
    r = await platformRequest(api, cfg.hubUrl + path, { headers: { Authorization: token } });
  }
  return r;
}

/* 模块级主机数据缓存：同一主机的多张卡片共享同一份容器列表与内存总量 */
const sysCache = {};
const SYS_TTL = 10000;

async function loadSystemData(api, cfg, sid) {
  const key = cfg.hubUrl + "|" + sid;
  const now = Date.now();
  const ent = sysCache[key];
  if (ent && ent.data && (now - ent.at) < SYS_TTL) return ent.data;
  if (ent && ent.promise) return ent.promise;
  const promise = (async function () {
    const filter = encodeURIComponent('system="' + sid + '"');
    const results = await Promise.all([
      beszelGet(api, cfg, "/api/collections/containers/records?page=1&perPage=200&skipTotal=1&sort=name&filter=" + filter),
      beszelGet(api, cfg, "/api/collections/system_stats/records?page=1&perPage=1&sort=-created&filter=" + filter)
    ]);
    const cr = results[0];
    const sr = results[1];
    if (!cr || !Array.isArray(cr.items)) throw new Error("无法读取容器数据（登录可能已失效）");
    let totalMemGB = 0;
    try {
      const st = sr && sr.items && sr.items[0] ? sr.items[0].stats : null;
      if (st && Number(st.m) > 0) totalMemGB = Number(st.m);
    } catch (e) { /* ignore */ }
    const data = { containers: cr.items, totalMemGB: totalMemGB, at: Date.now() };
    sysCache[key] = { data: data, at: Date.now(), promise: null };
    return data;
  })();
  sysCache[key] = { data: ent ? ent.data : null, at: ent ? ent.at : 0, promise: promise };
  try {
    return await promise;
  } catch (e) {
    if (ent && ent.data) sysCache[key] = { data: ent.data, at: ent.at, promise: null };
    else delete sysCache[key];
    throw e;
  }
}

function readConfig(raw) {
  const c = raw && typeof raw === "object" ? raw : {};
  let interval = Number(c.interval);
  if (!isFinite(interval) || interval < 10) interval = 30;
  if (interval > 3600) interval = 3600;
  let iconType = 2, iconSrc = "", iconText = "";
  if (c.icon && typeof c.icon === "object") {
    iconType = Number(c.icon.type) || 2;
    iconSrc = String(c.icon.src == null ? "" : c.icon.src).trim();
    iconText = String(c.icon.text == null ? "" : c.icon.text).trim();
  } else if (typeof c.icon === "string") {
    iconSrc = c.icon.trim();
  }
  let openMethod = Number(c.openMethod);
  if (!isFinite(openMethod) || openMethod < 1) openMethod = 2;
  const customs = [];
  if (Array.isArray(c.customUrls)) {
    c.customUrls.forEach(function (x) {
      if (x && typeof x === "object" && x.url) {
        customs.push({ name: String(x.name || ""), url: normLink(x.url) });
      }
    });
  }
  return {
    hubUrl: normHub(c.hubUrl || DEFAULT_HUB),
    bzAccount: String(c.bzAccount == null ? "" : c.bzAccount).trim(),
    bzPwdSet: !!c.bzPwdSet,
    systemId: String(c.systemId == null ? "" : c.systemId).trim(),
    systemName: String(c.systemName == null ? "" : c.systemName),
    host: String(c.host == null ? "" : c.host),
    container: String(c.container == null ? "" : c.container).trim(),
    url: normLink(c.url),
    lanUrl: normLink(c.lanUrl),
    customUrls: customs,
    openMethod: openMethod,
    textColor: String(c.textColor == null ? "" : c.textColor).trim(),
    innerTextColor: String(c.innerTextColor == null ? "" : c.innerTextColor).trim(),
    iconType: iconType,
    iconSrc: iconSrc,
    iconText: iconText,
    showName: c.showName !== false,
    interval: interval
  };
}

/* ------------------------------------------------------------------ */
/* Widget 组件：单容器卡片                                               */
/* ------------------------------------------------------------------ */

const WIDGET_CSS = `
:host{display:block;width:100%;height:100%;box-sizing:border-box;font-family:system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;-webkit-font-smoothing:antialiased;}
*{box-sizing:border-box}
.wrap{width:100%;height:100%;padding:8px 12px;overflow:hidden;}
.wrap.light{color:#111827}
.wrap.dark{color:#f3f4f6}
.card{position:relative;width:100%;height:100%;display:flex;align-items:center;gap:12px;outline:none;border-radius:12px;cursor:pointer;user-select:none;}
.card[data-clickable="0"]{cursor:default}
.card:focus-visible{box-shadow:0 0 0 2px rgba(59,130,246,.65) inset;}
.ico{flex:none;width:56px;height:56px;border-radius:14px;display:flex;align-items:center;justify-content:center;overflow:hidden;font-size:23px;font-weight:700;color:#fff;line-height:1;user-select:none;}
.ico img{width:92%;height:92%;object-fit:contain;display:block;}
.dot{position:absolute;top:2px;right:2px;width:10px;height:10px;border-radius:50%;background:#22c55e;box-shadow:0 0 0 3px rgba(34,197,94,.16);}
.dot[hidden]{display:none}
.dot.run{background:#22c55e;box-shadow:0 0 0 3px rgba(34,197,94,.16);}
.dot.warn{background:#f59e0b;box-shadow:0 0 0 3px rgba(245,158,11,.16);}
.dot.err{background:#ef4444;box-shadow:0 0 0 3px rgba(239,68,68,.16);}
.dot.down{background:#9ca3af;box-shadow:0 0 0 3px rgba(156,163,175,.16);}
.body{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center;gap:7px;}
.metrics{display:flex;flex-direction:column;gap:6px;}
.metrics[hidden]{display:none}
.metric .lab{font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:0;line-height:1.15;}
.metric .lab b{font-weight:700;}
.bar{height:4px;border-radius:99px;background:var(--track,rgba(17,24,39,.28));margin-top:3px;overflow:hidden;}
.bar i{display:block;height:100%;width:0;border-radius:99px;transition:width .35s ease;}
#cpuBar{background:#22c55e}
#ramBar{background:#3b82f6}
.wrap.dark .bar{background:var(--track,rgba(243,244,246,.42))}
.nm{display:none;font-size:11px;opacity:.55;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.2;}
.nm[hidden]{display:none}
.msg{display:flex;flex-direction:column;gap:4px;min-width:0;}
.msg[hidden]{display:none}
.msg .m1{font-size:12px;font-weight:600;line-height:1.35;word-break:break-word;}
.msg .m2{font-size:10.5px;opacity:.55;line-height:1.4;}
.wrap.sz-1x1{padding:0;display:flex;align-items:center;justify-content:center;}
.wrap.sz-1x1 .card{justify-content:center;gap:0;}
.wrap.sz-1x1 .ico{width:56px;height:56px;border-radius:15px;font-size:23px;}
.wrap.sz-1x1 .body{display:none;}
.wrap.sz-2x2{padding:16px;}
.wrap.sz-2x2 .card{gap:16px;}
.wrap.sz-2x2 .ico{width:84px;height:84px;border-radius:20px;font-size:32px;}
.wrap.sz-2x2 .metrics{gap:12px;}
.wrap.sz-2x2 .metric .lab{font-size:15px;}
.wrap.sz-2x2 .bar{height:6px;margin-top:5px;}
`;

class BeszelContainerWidget extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML =
      "<style>" + WIDGET_CSS + "</style>" +
      '<div class="wrap light" id="wrap">' +
      '<div class="card" id="card" role="button" tabindex="0">' +
      '<span class="dot" id="dot" hidden></span>' +
      '<div class="ico" id="ico"></div>' +
      '<div class="body">' +
      '<div class="metrics" id="metrics">' +
      '<div class="metric"><div class="lab">CPU: <b id="cpuVal">--</b></div><div class="bar"><i id="cpuBar"></i></div></div>' +
      '<div class="metric"><div class="lab">RAM: <b id="ramVal">--</b></div><div class="bar"><i id="ramBar"></i></div></div>' +
      "</div>" +
      '<div class="nm" id="nm" hidden></div>' +
      '<div class="msg" id="msg" hidden></div>' +
      "</div>" +
      "</div>" +
      "</div>";
    this._wrap = root.getElementById("wrap");
    this._card = root.getElementById("card");
    this._ico = root.getElementById("ico");
    this._dot = root.getElementById("dot");
    this._metrics = root.getElementById("metrics");
    this._cpuVal = root.getElementById("cpuVal");
    this._ramVal = root.getElementById("ramVal");
    this._cpuBar = root.getElementById("cpuBar");
    this._ramBar = root.getElementById("ramBar");
    this._nm = root.getElementById("nm");
    this._msg = root.getElementById("msg");
    this._ctx = null;
    this._timer = null;
    this._timerIsApi = false;
    this._busy = false;
    this._started = false;
    this._loading = false;
    this._data = null;
    this._err = "";
    this._iconKey = "";
    const self = this;
    this._card.addEventListener("click", function () { self._open(); });
    this._card.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        self._open();
      }
    });
  }

  set spCtx(v) {
    this._ctx = v || {};
    if (this.isConnected) this._onCtx(false);
  }

  get spCtx() {
    return this._ctx;
  }

  connectedCallback() {
    this._applyTheme();
    this._onCtx(false);
  }

  disconnectedCallback() {
    this._clearTimer();
  }

  updateContext(patch) {
    if (!patch || typeof patch !== "object") return;
    const hasWidget = Object.prototype.hasOwnProperty.call(patch, "widgetInfo");
    this._ctx = Object.assign({}, this._ctx || {}, patch);
    if (!this.isConnected) return;
    if (hasWidget) {
      this._data = null;
      this._err = "";
      this._loading = false;
      this._started = false;
      this._restartTimer();
      this._started = true;
      this._load();
      this._applyTheme();
      this._paint();
    } else {
      this._applyTheme();
      this._paint();
    }
  }

  _wid() {
    const info = this._ctx && this._ctx.widgetInfo;
    const id = info && (info.widgetId != null ? info.widgetId : info.id);
    return id != null ? String(id) : "";
  }

  _cfg() {
    const info = this._ctx && this._ctx.widgetInfo;
    return readConfig(info && info.config);
  }

  _applyTheme() {
    if (!this._wrap) return;
    const ctx = this._ctx || {};
    const info = ctx.widgetInfo || {};
    const size = String(info.gridSize || ctx.gridSize || "1x2");
    this._wrap.className = "wrap " + (ctx.darkMode ? "dark" : "light") + " sz-" + size;
    const cfg = readConfig(info.config);
    const tc = String(cfg.innerTextColor || "").trim();
    this._wrap.style.color = tc;
    const tr = hexToRgba(tc, 0.42);
    if (tr) this._wrap.style.setProperty("--track", tr);
    else this._wrap.style.removeProperty("--track");
  }

  _onCtx(forceReload) {
    this._applyTheme();
    if (!this._started || forceReload) {
      this._started = true;
      this._restartTimer();
      this._load();
    } else if (this._data || this._err) {
      this._paint();
    }
  }

  _clearTimer() {
    if (this._timer == null) return;
    try {
      if (this._timerIsApi) {
        const api = this._ctx && this._ctx.api;
        if (api && api.timer && api.timer.clearInterval) api.timer.clearInterval(this._timer);
        else clearInterval(this._timer);
      } else {
        clearInterval(this._timer);
      }
    } catch (e) { /* ignore */ }
    this._timer = null;
  }

  _restartTimer() {
    this._clearTimer();
    const sec = this._cfg().interval || 30;
    const api = this._ctx && this._ctx.api;
    const self = this;
    try {
      if (api && api.timer && api.timer.setInterval) {
        this._timer = api.timer.setInterval(function () { self._load(); }, sec * 1000);
        this._timerIsApi = true;
      } else {
        this._timer = setInterval(function () { self._load(); }, sec * 1000);
        this._timerIsApi = false;
      }
    } catch (e) {
      this._timer = null;
    }
  }

  _pickUrl(cfg) {
    const mode = String((this._ctx && this._ctx.networkMode) || "").toUpperCase();
    if (mode === "LAN" && cfg.lanUrl) return cfg.lanUrl;
    if (cfg.url) return cfg.url;
    if (cfg.lanUrl) return cfg.lanUrl;
    return (cfg.customUrls && cfg.customUrls[0] && cfg.customUrls[0].url) || "";
  }

  _open() {
    const cfg = this._cfg();
    const url = this._pickUrl(cfg);
    if (!url) return;
    if (cfg.openMethod === 1) {
      try {
        if (window.top !== window.self) { window.top.location.href = url; return; }
      } catch (e) { /* cross-origin, fallback */ }
      window.location.href = url;
      return;
    }
    window.open(url, "_blank", "noopener");
  }

  _ensureIcon(cfg, name) {
    const key = cfg.iconType + "|" + cfg.iconSrc + "|" + cfg.iconText + "|" + name;
    if (this._iconKey === key) return;
    this._iconKey = key;
    const host = this._ico;
    host.innerHTML = "";
    host.className = "ico";
    host.style.background = "";
    host.style.fontSize = "";
    const fallback = function () {
      host.innerHTML = "";
      host.style.background = colorOf(name);
      let t = initialOf(name);
      if (cfg.iconType === 1 && cfg.iconText) t = cfg.iconText.slice(0, 2);
      host.textContent = t;
      host.style.fontSize = t.length > 1 ? "15px" : "";
    };
    let src = "";
    if (cfg.iconType === 2) src = cfg.iconSrc || "";
    else if (cfg.iconType === 3 && /^[a-zA-Z0-9-]+:[a-zA-Z0-9-]+$/.test(cfg.iconText || "")) {
      src = "https://api.iconify.design/" + cfg.iconText.replace(":", "/") + ".svg";
    }
    if (src && (/^(https?:)?\/\//i.test(src) || src.charAt(0) === "/" || src.slice(0, 5) === "data:")) {
      const img = document.createElement("img");
      img.alt = "";
      img.src = src;
      img.addEventListener("error", fallback);
      host.appendChild(img);
    } else {
      fallback();
    }
  }

  async _load() {
    if (this._busy) return;
    const cfg = this._cfg();
    if (!cfg.hubUrl || !cfg.bzAccount || !cfg.bzPwdSet || !cfg.systemId || !cfg.container) {
      this._data = null;
      this._err = "";
      this._paint();
      return;
    }
    this._busy = true;
    if (!this._data) {
      this._loading = true;
      this._paint();
    }
    try {
      const api = this._ctx && this._ctx.api;
      const d = await loadSystemData(api, cfg, cfg.systemId);
      const found = d.containers.find(function (c) { return String(c.name) === cfg.container; });
      if (!found) throw new Error("未找到容器 " + cfg.container);
      this._data = { c: found, totalMemGB: d.totalMemGB, at: d.at };
      this._err = "";
    } catch (e) {
      const msg = e && e.message ? e.message : "读取 Beszel 数据失败";
      if (!this._data) this._err = msg;
      else console.warn("[beszel-container]", msg);
    } finally {
      this._busy = false;
      this._loading = false;
      this._paint();
    }
  }

  _stateMsg(m1, m2) {
    this._metrics.hidden = true;
    this._nm.hidden = true;
    this._msg.hidden = false;
    this._dot.hidden = true;
    this._msg.innerHTML = '<div class="m1">' + esc(m1) + "</div>" +
      '<div class="m2">' + esc(m2 || "") + "</div>";
    this._card.setAttribute("data-clickable", "0");
    this._card.title = m1 + (m2 ? "\n" + m2 : "");
  }

  _showLoading(cfg, name) {
    this._metrics.hidden = false;
    this._msg.hidden = true;
    this._dot.hidden = true;
    this._cpuVal.textContent = "--";
    this._ramVal.textContent = "--";
    this._cpuBar.style.width = "0%";
    this._ramBar.style.width = "0%";
    this._nm.hidden = !cfg.showName;
    this._nm.textContent = "读取中…";
    this._card.setAttribute("data-clickable", this._pickUrl(cfg) ? "1" : "0");
    this._card.title = name + "\n读取中…";
  }

  _showMetrics(cfg, c) {
    const name = String(c.name || cfg.container || "");
    const cpu = Number(c.cpu);
    const mem = Number(c.memory);
    this._metrics.hidden = false;
    this._msg.hidden = true;
    this._cpuVal.textContent = fmtPct(cpu);
    const total = this._data ? this._data.totalMemGB : 0;
    const ramPct = total > 0 ? (mem / (total * 1024)) * 100 : 0;
    this._ramVal.textContent = total > 0 ? fmtPct(ramPct) : fmtRam(mem);
    this._cpuBar.style.width = barPct(cpu) + "%";
    this._ramBar.style.width = barPct(ramPct) + "%";
    this._nm.hidden = !cfg.showName;
    this._nm.textContent = name;
    const sc = statusClass(c.status);
    this._dot.hidden = false;
    this._dot.className = "dot " + sc;
    const target = this._pickUrl(cfg);
    this._card.setAttribute("data-clickable", target ? "1" : "0");
    const info = (this._ctx && this._ctx.itemInfo) || {};
    const wInfo = (this._ctx && this._ctx.widgetInfo) || {};
    const title = String(info.title || wInfo.title || name);
    const desc = String(info.description || "");
    const hostLine = cfg.systemName || cfg.host
      ? "主机：" + (cfg.systemName || cfg.host) + (cfg.host && cfg.systemName ? " (" + cfg.host + ")" : "")
      : "";
    const lines = [
      title + (desc ? "（" + desc + "）" : ""),
      "容器：" + name,
      "状态：" + statusText(c.status) + (c.status && statusText(c.status) !== c.status ? "（" + c.status + "）" : ""),
      c.image ? "镜像：" + c.image : "",
      c.ports ? "端口：" + c.ports : "",
      total > 0 ? "内存：" + fmtRam(mem) + "（占主机 " + fmtPct(ramPct) + "）" : "",
      hostLine,
      target ? "点击打开：" + target : "点击打开：未设置（右键卡片 → 小部件配置）"
    ];
    this._card.title = lines.filter(Boolean).join("\n");
  }

  _paint() {
    if (!this._wrap || !this._card) return;
    const cfg = this._cfg();
    this._applyTheme();
    const name = cfg.container || "容器";
    this._ensureIcon(cfg, name);
    if (!cfg.systemId || !cfg.container) {
      this._stateMsg("未选择容器", "右键卡片 → 小部件配置（Widget configuration）");
      return;
    }
    if (!cfg.bzPwdSet) {
      this._stateMsg("尚未设置 Beszel 密码", "右键卡片 → 小部件配置，填写密码");
      return;
    }
    if (this._data) {
      this._showMetrics(cfg, this._data.c);
      return;
    }
    if (this._err) {
      this._stateMsg(this._err, "右键卡片 → 小部件配置检查配置");
      return;
    }
    this._showLoading(cfg, name);
  }
}

/* ------------------------------------------------------------------ */
/* 配置页组件：卡片完整编辑器 + Beszel 数据源                            */
/* ------------------------------------------------------------------ */

const SIZE_CODE = { "1x1": 1, "1x2": 2, "2x2": 4 };
const CODE_SIZE = { 1: "1x1", 2: "1x2", 4: "2x2" };

function getPanelToken() {
  try {
    const raw = window.localStorage.getItem("AUTH_TOKEN");
    if (!raw) return "";
    const obj = JSON.parse(raw);
    const d = obj && obj.data ? obj.data : obj;
    return String((d && (d.token || d.Token)) || "");
  } catch (e) { return ""; }
}

async function panelApi(path, body) {
  const token = getPanelToken();
  const headers = { "Content-Type": "application/json" };
  if (token) headers["Token"] = token;
  const res = await fetch("/api" + path, {
    method: "POST",
    headers: headers,
    body: JSON.stringify(body || {})
  });
  const text = await res.text();
  try { return JSON.parse(text); } catch (e) {
    return { code: res.status, msg: text.slice(0, 120) };
  }
}

const CONFIG_CSS = `
:host{display:block;width:100%;height:100%;overflow:auto;font-family:system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;-webkit-font-smoothing:antialiased;}
*{box-sizing:border-box}
.page{min-height:100%;padding:20px 18px 30px;}
.page.light{background:linear-gradient(180deg,#eef3fa 0%,#e8eef7 100%);color:#0f172a;}
.page.dark{background:linear-gradient(180deg,#131823 0%,#0d1117 100%);color:#e5e7eb;}
.shell{max-width:640px;margin:0 auto;display:flex;flex-direction:column;gap:12px;}
.hero{display:flex;align-items:center;gap:12px;}
.badge{width:42px;height:42px;border-radius:12px;background:#2563eb;color:#fff;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;letter-spacing:.04em;flex:none;box-shadow:0 6px 14px rgba(37,99,235,.28);}
.h1{font-size:17px;font-weight:650;margin:0;line-height:1.3;}
.sub{font-size:12px;opacity:.62;margin:2px 0 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.panel{border-radius:16px;padding:2px 18px 14px;box-shadow:0 10px 28px rgba(15,23,42,.08);}
.light .panel{background:#fff;}
.dark .panel{background:#171c26;box-shadow:none;border:1px solid rgba(255,255,255,.08);}
section{padding:13px 0;border-bottom:1px solid rgba(127,127,127,.16);display:flex;flex-direction:column;gap:11px;}
section.last{border-bottom:0;}
h2{font-size:12px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;opacity:.55;margin:0;}
label.f,.f{display:flex;flex-direction:column;gap:5px;font-size:12px;font-weight:500;flex:1;min-width:0;}
.lab{font-size:12px;font-weight:500;}
.grouplab{font-size:12px;font-weight:500;display:flex;flex-direction:column;gap:5px;flex:1;min-width:0;}
input[type=text],input[type=password],select,textarea{width:100%;border-radius:9px;border:1px solid rgba(127,127,127,.32);background:transparent;color:inherit;padding:0 10px;font-size:13px;outline:none;font-family:inherit;}
input[type=text],input[type=password],select{height:36px;}
textarea{padding:8px 10px;resize:vertical;line-height:1.5;}
input:focus,select:focus,textarea:focus{border-color:#3b82f6;box-shadow:0 0 0 3px rgba(59,130,246,.16);}
select option{color:#111;background:#fff;}
.row{display:flex;gap:10px;align-items:flex-end;}
.row.center{align-items:center;}
.hint{font-size:11px;opacity:.55;margin-top:2px;line-height:1.5;}
.btn{font:inherit;font-size:13px;font-weight:600;border-radius:9px;height:36px;padding:0 18px;cursor:pointer;border:1px solid transparent;transition:filter .15s,opacity .15s;flex:none;}
.btn.primary{background:#2563eb;color:#fff;}
.btn.primary:hover{filter:brightness(1.06);}
.btn.ghost{background:transparent;border-color:rgba(127,127,127,.36);color:inherit;height:32px;padding:0 12px;font-size:12px;}
.btn.x{width:30px;height:30px;padding:0;border-radius:8px;background:transparent;border:1px solid rgba(127,127,127,.3);color:inherit;font-size:15px;line-height:1;cursor:pointer;flex:none;font-family:inherit;font-weight:600;}
.btn:disabled{opacity:.55;cursor:default;}
.check{display:flex;align-items:center;gap:9px;padding:2px 0;font-size:13px;cursor:pointer;user-select:none;}
.check input{width:16px;height:16px;accent-color:#2563eb;margin:0;flex:none;}
.status{font-size:12px;line-height:1.5;min-height:18px;}
.status.ok{color:#047857;}
.status.bad{color:#dc2626;}
.dark .status.ok{color:#34d399;}
.dark .status.bad{color:#f87171;}
.ico-row{display:flex;gap:12px;align-items:flex-start;}
.ico-prev{width:46px;height:46px;border-radius:12px;flex:none;display:flex;align-items:center;justify-content:center;overflow:hidden;color:#fff;font-weight:700;font-size:17px;line-height:1;background:#64748b;}
.ico-prev img{width:84%;height:84%;object-fit:contain;display:block;}
.ico-fields{flex:1;min-width:0;display:flex;flex-direction:column;gap:8px;}
.seg{display:flex;border:1px solid rgba(127,127,127,.32);border-radius:9px;overflow:hidden;width:fit-content;}
.seg button{background:transparent;border:0;color:inherit;font:inherit;font-size:12px;font-weight:600;padding:7px 18px;cursor:pointer;}
.seg button.on{background:#2563eb;color:#fff;}
.custom-row{display:flex;gap:8px;align-items:center;margin-bottom:7px;}
.custom-row input.name{max-width:130px;flex:none;width:130px;}
.custom-row input.url{flex:1;min-width:0;}
input[type=color]{width:38px;height:36px;padding:2px;border:1px solid rgba(127,127,127,.32);border-radius:9px;background:transparent;cursor:pointer;flex:none;}
.foot{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-top:12px;}
.cprev{margin-top:6px;width:196px;max-width:100%;border-radius:12px;padding:9px 12px;background:rgba(120,124,132,.82);display:flex;flex-direction:column;gap:5px;}
.cprev .cl{font-size:12px;font-weight:700;line-height:1.1;white-space:nowrap;}
.cprev .cb{height:3px;border-radius:99px;background:var(--track,rgba(255,255,255,.42));overflow:hidden;}
.cprev .cb i{display:block;height:100%;border-radius:99px;}
.cprev .cb i.g{background:#22c55e;width:38%;}
.cprev .cb i.b{background:#3b82f6;width:62%;}
[hidden]{display:none !important;}
`;

const CONFIG_HTML = `
<div class="page light" id="page">
  <div class="shell">
    <div class="hero">
      <div class="badge">BZ</div>
      <div style="flex:1;min-width:0">
        <div class="h1" id="heroTitle">编辑卡片</div>
        <div class="sub" id="heroSub">修改卡片全部设置，保存后自动刷新页面</div>
      </div>
    </div>
    <div class="panel">
      <section>
        <h2>基础设置</h2>
        <label class="f">图标风格
          <select id="iconType">
            <option value="1">文本</option>
            <option value="2">图片</option>
            <option value="3">在线图标</option>
          </select>
        </label>
        <div class="ico-row">
          <div class="ico-prev" id="iconPreview"></div>
          <div class="ico-fields">
            <div id="iconFieldText" hidden>
              <div class="grouplab">图标文本（最多 10 字）
                <input type="text" id="iconText" maxlength="10" spellcheck="false" autocomplete="off">
              </div>
            </div>
            <div id="iconFieldImage" hidden>
              <div class="grouplab">图片地址
                <div class="row center">
                  <input type="text" id="iconSrc" spellcheck="false" autocomplete="off" placeholder="/uploads/... 或 https://...">
                  <button type="button" class="btn ghost" id="btnIconUpload">上传</button>
                  <input type="file" id="iconFile" accept="image/*" hidden>
                </div>
              </div>
            </div>
            <div id="iconFieldOnline" hidden>
              <div class="grouplab">在线图标名称（Iconify，如 mdi:home）
                <input type="text" id="iconName" spellcheck="false" autocomplete="off" placeholder="mdi:home">
              </div>
            </div>
            <label class="check" id="iconScaleRow" hidden><input type="checkbox" id="iconScale"> 缩放 SVG 图标（0.7）</label>
          </div>
        </div>
        <label class="f">标题
          <input type="text" id="title" maxlength="100" autocomplete="off">
        </label>
        <label class="f">描述
          <input type="text" id="description" maxlength="100" autocomplete="off">
        </label>
        <label class="f">默认地址
          <input type="text" id="url" spellcheck="false" autocomplete="off" placeholder="http(s)://">
        </label>
        <label class="f">内网地址
          <input type="text" id="lanUrl" spellcheck="false" autocomplete="off" placeholder="http(s)://">
        </label>
        <div class="f">
          <div class="lab">自定义地址</div>
          <div id="customList"></div>
          <div><button type="button" class="btn ghost" id="btnAddCustom">+ 添加自定义地址</button></div>
        </div>
        <label class="f">备注
          <textarea id="remarks" maxlength="100" rows="2" placeholder="备注信息"></textarea>
        </label>
        <div class="row">
          <label class="f">打开方式
            <select id="openMethod">
              <option value="1">当前页打开</option>
              <option value="2">新窗口打开</option>
              <option value="3">当前页弹层打开</option>
            </select>
          </label>
        </div>
        <div class="f" id="textColorRow">
          <div class="lab">文字颜色（卡片标题，留空自动）</div>
          <div class="row center">
            <input type="text" id="textColor" spellcheck="false" autocomplete="off" placeholder="留空 = 自动" style="max-width:220px">
            <input type="color" id="textColorPick" value="#ffffff" title="选择颜色">
            <button type="button" class="btn ghost" id="btnTextColorAuto">自动</button>
          </div>
        </div>
        <div class="f" id="innerColorRow">
          <div class="lab">卡片内文字颜色（CPU / RAM 文字，留空自动）</div>
          <div class="row center">
            <input type="text" id="innerTextColor" spellcheck="false" autocomplete="off" placeholder="留空 = 自动" style="max-width:220px">
            <input type="color" id="innerColorPick" value="#ffffff" title="选择颜色">
            <button type="button" class="btn ghost" id="btnInnerColorAuto">自动</button>
          </div>
          <div class="cprev" id="innerColorPrev">
            <div class="cl">CPU: 12.3%</div><div class="cb"><i class="g"></i></div>
            <div class="cl">RAM: 4.5%</div><div class="cb"><i class="b"></i></div>
          </div>
        </div>
      </section>

      <section>
        <h2>卡片设置</h2>
        <div class="f">
          <div class="lab">卡片尺寸</div>
          <div class="seg" id="sizeSeg">
            <button type="button" data-size="1x1">1×1</button>
            <button type="button" data-size="1x2">1×2</button>
            <button type="button" data-size="2x2">2×2</button>
          </div>
        </div>
        <label class="f">所属分组
          <select id="groupSel"></select>
        </label>
        <label class="f">唯一标识
          <input type="text" id="onlyName" spellcheck="false" autocomplete="off" placeholder="仅使用字母、数字、下划线、短横线">
        </label>
        <div class="f">
          <div class="lab">背景色（留空为默认玻璃背景）</div>
          <div class="row center">
            <input type="text" id="bgText" spellcheck="false" autocomplete="off" placeholder="留空 = 默认" style="max-width:220px">
            <input type="color" id="bgPick" value="#ffffff" title="选择颜色">
            <button type="button" class="btn ghost" id="btnBgClear">默认</button>
          </div>
        </div>
        <label class="check"><input type="checkbox" id="showTitle"> 显示卡片标题</label>
      </section>

      <section class="last">
        <h2>Beszel 数据源</h2>
        <label class="f">Hub 地址
          <input type="text" id="hubUrl" spellcheck="false" autocomplete="off" placeholder="http://192.168.1.10:8096">
        </label>
        <div class="row">
          <label class="f">账号
            <input type="text" id="acct" spellcheck="false" autocomplete="off" placeholder="you@example.com">
          </label>
          <label class="f">密码
            <input type="password" id="pwd" autocomplete="new-password" placeholder="请输入密码">
          </label>
        </div>
        <div class="row center">
          <button type="button" class="btn ghost" id="btnProbe">读取主机与容器</button>
          <span class="status" id="probeMsg"></span>
        </div>
        <div class="row">
          <label class="f">主机
            <select id="systemSel"><option value="">请先读取主机</option></select>
          </label>
          <label class="f">容器
            <select id="containerSel"><option value="">请先读取容器</option></select>
          </label>
        </div>
        <div class="row">
          <label class="f" style="max-width:220px">刷新间隔
            <select id="interval">
              <option value="10">10 秒</option>
              <option value="15">15 秒</option>
              <option value="30">30 秒</option>
              <option value="60">1 分钟</option>
              <option value="120">2 分钟</option>
              <option value="300">5 分钟</option>
            </select>
          </label>
        </div>
        <div class="hint" id="dsHint">密码保存在面板的共享数据节点中，所有 Beszel 容器卡片共用。这一栏的数据同样在点击底部「保存」后写入卡片。</div>
      </section>

      <div class="foot">
        <span class="status" id="saveMsg"></span>
        <button type="button" class="btn primary" id="btnSave">保存</button>
      </div>
    </div>
  </div>
</div>
`;

class BeszelContainerConfig extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = "<style>" + CONFIG_CSS + "</style>" + CONFIG_HTML;
    this._root = root;
    this._ctx = null;
    this._systems = null;
    this._containers = null;
    this._initDone = false;
    this._savedPwdSet = false;
    this._saving = false;
    this._savedCfg = null;
    this._cfgRaw = {};
    this._iInfo = {};
    this._wInfo = {};
    this._record = null;
    this._groups = [];
    this._cardSize = "1x2";
    this._pwdDirty = false;
    const self = this;
    const $ = function (id) { return root.getElementById(id); };

    /* 数据源 */
    $("btnProbe").addEventListener("click", function () { self._probe(false); });
    $("btnSave").addEventListener("click", function () { self._save(); });
    $("systemSel").addEventListener("change", function () {
      self._loadContainers($("systemSel").value, "");
    });
    $("pwd").addEventListener("input", function () {
      self._pwdDirty = true;
    });

    /* 图标 */
    $("iconType").addEventListener("change", function () {
      $("iconScale").checked = false;
      self._syncIconFields();
    });
    $("iconText").addEventListener("input", function () { self._renderIconPreview(); });
    $("iconSrc").addEventListener("input", function () { self._syncIconFields(); });
    $("iconName").addEventListener("input", function () { self._renderIconPreview(); });
    $("iconScale").addEventListener("change", function () { self._renderIconPreview(); });
    $("btnIconUpload").addEventListener("click", function () { $("iconFile").click(); });
    $("iconFile").addEventListener("change", function () {
      const f = $("iconFile").files && $("iconFile").files[0];
      if (f) self._uploadIcon(f);
      $("iconFile").value = "";
    });
    $("title").addEventListener("input", function () { self._renderIconPreview(); });

    /* 自定义地址 */
    $("btnAddCustom").addEventListener("click", function () { self._addCustomRow("", ""); });

    /* 文字颜色（标题） / 卡片内文字颜色 / 背景色 */
    const COLOR_SENTINEL = "#000001";
    const bindPick = function (pickId, textId, after) {
      const p = $(pickId);
      const syncBeforeOpen = function () {
        const t = String(($(textId) || {}).value || "").trim();
        if (/^#[0-9a-fA-F]{6}$/.test(t)) {
          p.value = t.toLowerCase();
        } else {
          /* 取色器初始值若与所选颜色相同不会派发 input/change；先置为哨兵色，保证首次选白色等任意颜色都能拿到色值 */
          p.value = COLOR_SENTINEL;
          p.removeAttribute("data-touched");
        }
      };
      p.addEventListener("focus", syncBeforeOpen);
      p.addEventListener("click", syncBeforeOpen);
      const apply = function () {
        if (String(p.value || "").toLowerCase() === COLOR_SENTINEL) return;
        p.setAttribute("data-touched", "1");
        $(textId).value = p.value;
        if (after) after();
      };
      p.addEventListener("input", apply);
      p.addEventListener("change", apply);
    };
    bindPick("textColorPick", "textColor", null);
    bindPick("innerColorPick", "innerTextColor", function () { self._updateInnerPrev(); });
    $("btnTextColorAuto").addEventListener("click", function () {
      $("textColor").value = "";
      $("textColorPick").removeAttribute("data-touched");
    });
    $("btnInnerColorAuto").addEventListener("click", function () {
      $("innerTextColor").value = "";
      $("innerColorPick").removeAttribute("data-touched");
      self._updateInnerPrev();
    });
    $("textColor").addEventListener("input", function () {
      const v = ($("textColor").value || "").trim();
      if (/^#[0-9a-fA-F]{6}$/.test(v)) $("textColorPick").value = v;
    });
    $("innerTextColor").addEventListener("input", function () {
      const v = ($("innerTextColor").value || "").trim();
      if (/^#[0-9a-fA-F]{6}$/.test(v)) $("innerColorPick").value = v;
      self._updateInnerPrev();
    });
    $("bgPick").addEventListener("focus", function () {
      const t = String($("bgText").value || "").trim();
      $("bgPick").value = /^#[0-9a-fA-F]{6}$/.test(t) ? t.toLowerCase() : "#000001";
    });
    $("bgPick").addEventListener("click", function () {
      const t = String($("bgText").value || "").trim();
      $("bgPick").value = /^#[0-9a-fA-F]{6}$/.test(t) ? t.toLowerCase() : "#000001";
    });
    $("bgPick").addEventListener("input", function () {
      $("bgText").value = $("bgPick").value;
    });
    $("btnBgClear").addEventListener("click", function () { $("bgText").value = ""; });
    $("bgText").addEventListener("input", function () {
      const v = ($("bgText").value || "").trim();
      if (/^#[0-9a-fA-F]{6}$/.test(v)) $("bgPick").value = v;
    });

    /* 卡片尺寸 */
    const seg = $("sizeSeg");
    seg.addEventListener("click", function (ev) {
      const t = ev.target;
      const btn = t && t.closest ? t.closest("button[data-size]") : null;
      if (btn) self._setSize(btn.getAttribute("data-size"));
    });
  }

  set spCtx(v) {
    this._ctx = v || {};
    if (this.isConnected) this._init();
  }

  get spCtx() {
    return this._ctx;
  }

  connectedCallback() {
    this._applyTheme();
    this._init();
  }

  updateContext(patch) {
    if (!patch || typeof patch !== "object") return;
    this._ctx = Object.assign({}, this._ctx || {}, patch);
    this._applyTheme();
  }

  _$(id) {
    return this._root.getElementById(id);
  }

  _applyTheme() {
    const page = this._$("page");
    if (!page) return;
    const dark = !!(this._ctx && this._ctx.darkMode);
    page.className = "page " + (dark ? "dark" : "light");
  }

  _wid() {
    const info = this._ctx && this._ctx.itemInfo;
    if (info && info.id != null) return String(info.id);
    const wInfo = this._ctx && this._ctx.widgetInfo;
    const id = wInfo && (wInfo.widgetId != null ? wInfo.widgetId : wInfo.id);
    return id != null ? String(id) : "";
  }

  _sizeFromCtx() {
    const wInfo = this._wInfo || {};
    const gs = String(wInfo.gridSize || (this._ctx && this._ctx.gridSize) || "");
    if (SIZE_CODE[gs]) return gs;
    const code = Number(this._iInfo && this._iInfo.cardSize);
    if (CODE_SIZE[code]) return CODE_SIZE[code];
    return "1x2";
  }

  _init() {
    if (this._initDone) return;
    this._initDone = true;
    const ctx = this._ctx || {};
    const iInfo = ctx.itemInfo || {};
    const wInfo = ctx.widgetInfo || {};
    this._iInfo = iInfo;
    this._wInfo = wInfo;
    const raw = (wInfo.config && typeof wInfo.config === "object")
      ? wInfo.config
      : ((iInfo.cardData && typeof iInfo.cardData === "object") ? iInfo.cardData : {});
    this._cfgRaw = raw;
    const cfg = readConfig(raw);
    this._savedCfg = {
      hubUrl: normHub(raw.hubUrl || DEFAULT_HUB),
      bzAccount: String(raw.bzAccount == null ? "" : raw.bzAccount).trim(),
      systemId: String(raw.systemId == null ? "" : raw.systemId),
      systemName: String(raw.systemName == null ? "" : raw.systemName),
      host: String(raw.host == null ? "" : raw.host),
      container: String(raw.container == null ? "" : raw.container),
      interval: String(cfg.interval)
    };
    this._savedPwdSet = !!raw.bzPwdSet;

    /* 数据源输入 */
    this._$("hubUrl").value = raw.hubUrl ? cfg.hubUrl : DEFAULT_HUB;
    this._$("acct").value = raw.bzAccount || DEFAULT_ACCOUNT;
    this._$("pwd").value = "";
    this._$("pwd").placeholder = this._savedPwdSet ? "已保存，留空保持不变" : "请输入密码";
    this._$("interval").value = String(cfg.interval);
    if (cfg.systemId) {
      this._setSelect("systemSel", cfg.systemId, cfg.systemName ? cfg.systemName + (cfg.host ? " (" + cfg.host + ")" : "") : cfg.systemId);
    }
    if (cfg.container) this._setSelect("containerSel", cfg.container, cfg.container);

    /* 卡片编辑字段 */
    this._fillCardFields({
      title: iInfo.title != null ? iInfo.title : (wInfo.title || ""),
      description: iInfo.description || "",
      onlyName: iInfo.onlyName || "",
      cardSize: this._sizeFromCtx(),
      background: iInfo.background != null ? iInfo.background : (wInfo.background || ""),
      showTitle: !!iInfo.showTitle,
      icon: raw.icon,
      url: cfg.url,
      lanUrl: cfg.lanUrl,
      customUrls: cfg.customUrls,
      openMethod: cfg.openMethod,
      textColor: cfg.textColor,
      innerTextColor: cfg.innerTextColor,
      remarks: (iInfo.cardDataPrivate && iInfo.cardDataPrivate.remarks) || ""
    });
    this._fillGroupSelect(null);

    const self = this;
    this._loadPanelCardData().catch(function () { /* 忽略：保留 ctx 数据 */ });
    if (this._savedPwdSet && raw.bzAccount && raw.hubUrl) this._probe(true);
  }

  _fillCardFields(d) {
    const $ = (id) => this._$(id);
    $("title").value = String(d.title == null ? "" : d.title);
    $("description").value = String(d.description == null ? "" : d.description);
    $("onlyName").value = String(d.onlyName == null ? "" : d.onlyName);

    /* 图标 */
    let iconType = 2, iconSrc = "", iconText = "", svgScale = 1;
    if (d.icon && typeof d.icon === "object") {
      iconType = Number(d.icon.type) || 2;
      if (iconType !== 1 && iconType !== 2 && iconType !== 3) iconType = 2;
      iconSrc = String(d.icon.src == null ? "" : d.icon.src).trim();
      iconText = String(d.icon.text == null ? "" : d.icon.text).trim();
      const sc = Number(d.icon.svgScale);
      if (isFinite(sc) && sc > 0) svgScale = sc;
    } else if (typeof d.icon === "string" && d.icon) {
      iconType = 2;
      iconSrc = d.icon.trim();
    }
    $("iconType").value = String(iconType);
    $("iconText").value = iconType === 1 ? iconText : "";
    $("iconName").value = iconType === 3 ? iconText : "";
    $("iconSrc").value = iconSrc;
    $("iconScale").checked = svgScale !== 1;

    $("url").value = String(d.url == null ? "" : d.url);
    $("lanUrl").value = String(d.lanUrl == null ? "" : d.lanUrl);
    this._renderCustomUrls(d.customUrls || []);
    $("remarks").value = String(d.remarks == null ? "" : d.remarks);
    const om = Number(d.openMethod);
    $("openMethod").value = String(om === 1 || om === 3 ? om : 2);

    $("textColor").value = String(d.textColor == null ? "" : d.textColor);
    if (/^#[0-9a-fA-F]{6}$/.test($("textColor").value)) $("textColorPick").value = $("textColor").value;
    $("textColorPick").removeAttribute("data-touched");
    $("innerTextColor").value = String(d.innerTextColor == null ? "" : d.innerTextColor);
    if (/^#[0-9a-fA-F]{6}$/.test($("innerTextColor").value)) $("innerColorPick").value = $("innerTextColor").value;
    $("innerColorPick").removeAttribute("data-touched");
    this._updateInnerPrev();

    const bgv = String(d.background == null ? "" : d.background);
    $("bgText").value = bgv;
    if (/^#[0-9a-fA-F]{6}$/.test(bgv)) $("bgPick").value = bgv;
    $("showTitle").checked = !!d.showTitle;

    this._setSize(d.cardSize || "1x2");
    this._syncIconFields();
  }

  _setSize(size) {
    if (!SIZE_CODE[size]) size = "1x2";
    this._cardSize = size;
    const seg = this._$("sizeSeg");
    if (seg) {
      const btns = seg.querySelectorAll("button[data-size]");
      for (let i = 0; i < btns.length; i++) {
        btns[i].classList.toggle("on", btns[i].getAttribute("data-size") === size);
      }
    }
  }

  _syncIconFields() {
    const t = Number(this._$("iconType").value) || 2;
    this._$("iconFieldText").hidden = t !== 1;
    this._$("iconFieldImage").hidden = t !== 2;
    this._$("iconFieldOnline").hidden = t !== 3;
    const isSvg = /\.svg(\?|#|$)/i.test(this._$("iconSrc").value || "");
    this._$("iconScaleRow").hidden = !(t === 3 || (t === 2 && isSvg));
    this._renderIconPreview();
  }

  _renderIconPreview() {
    const host = this._$("iconPreview");
    if (!host) return;
    const t = Number(this._$("iconType").value) || 2;
    const title = this._$("title").value || (this._iInfo && this._iInfo.title) || "?";
    const self = this;
    host.innerHTML = "";
    host.style.background = "";
    host.style.fontSize = "";
    const fallback = function () {
      host.innerHTML = "";
      host.style.background = colorOf(title);
      let tx = initialOf(title);
      if (t === 1) tx = String(self._$("iconText").value || tx).slice(0, 2);
      host.textContent = tx;
      host.style.fontSize = tx.length > 1 ? "15px" : "";
    };
    let src = "";
    if (t === 2) src = String(this._$("iconSrc").value || "").trim();
    else if (t === 3) {
      const nm = String(this._$("iconName").value || "").trim();
      if (/^[a-zA-Z0-9-]+:[a-zA-Z0-9-]+$/.test(nm)) src = "https://api.iconify.design/" + nm.replace(":", "/") + ".svg";
    }
    if (src && (/^(https?:)?\/\//i.test(src) || src.charAt(0) === "/" || src.slice(0, 5) === "data:")) {
      const img = document.createElement("img");
      img.alt = "";
      img.src = src;
      img.addEventListener("error", fallback);
      host.appendChild(img);
    } else {
      fallback();
    }
  }

  _readColor(textId, pickId) {
    const hex = String((this._$(textId) || {}).value || "").trim();
    if (hex) return hex;
    const pick = this._$(pickId);
    if (pick && pick.getAttribute("data-touched") === "1") return String(pick.value || "").trim();
    return "";
  }

  _updateInnerPrev() {
    const box = this._$("innerColorPrev");
    if (!box) return;
    const c = this._readColor("innerTextColor", "innerColorPick");
    const dark = !!(this._ctx && this._ctx.darkMode);
    box.style.color = c || (dark ? "#f3f4f6" : "#111827");
    const tr = hexToRgba(c, 0.42);
    if (tr) box.style.setProperty("--track", tr);
    else box.style.removeProperty("--track");
  }

  _renderCustomUrls(list) {
    const box = this._$("customList");
    if (!box) return;
    box.innerHTML = "";
    const arr = Array.isArray(list) ? list : [];
    for (let i = 0; i < arr.length; i++) {
      const x = arr[i] || {};
      this._addCustomRow(x.name || "", x.url || "");
    }
  }

  _addCustomRow(name, url) {
    const box = this._$("customList");
    if (!box) return;
    const row = document.createElement("div");
    row.className = "custom-row";
    const i1 = document.createElement("input");
    i1.type = "text";
    i1.className = "name";
    i1.placeholder = "名称";
    i1.value = name || "";
    const i2 = document.createElement("input");
    i2.type = "text";
    i2.className = "url";
    i2.placeholder = "http(s)://";
    i2.value = url || "";
    const bx = document.createElement("button");
    bx.type = "button";
    bx.className = "btn x";
    bx.title = "删除";
    bx.textContent = "×";
    bx.addEventListener("click", function () { row.remove(); });
    row.appendChild(i1);
    row.appendChild(i2);
    row.appendChild(bx);
    box.appendChild(row);
  }

  async _uploadIcon(file) {
    const token = getPanelToken();
    if (!token) {
      this._setSaveMsg("未登录，无法上传图标", "bad");
      return;
    }
    this._setSaveMsg("正在上传图标…", "");
    try {
      const fd = new FormData();
      fd.append("imgfile", file);
      fd.append("type", "2");
      const res = await fetch("/api/file/uploadImg", {
        method: "POST",
        headers: { Token: token },
        body: fd
      });
      const txt = await res.text();
      let j = null;
      try { j = JSON.parse(txt); } catch (e) { j = null; }
      if (j && j.code === 0 && j.data && j.data.imageUrl) {
        this._$("iconType").value = "2";
        this._$("iconSrc").value = j.data.imageUrl;
        this._syncIconFields();
        this._setSaveMsg("图标已上传，记得点击保存", "ok");
      } else {
        this._setSaveMsg("上传失败：" + ((j && j.msg) ? j.msg : "未知错误"), "bad");
      }
    } catch (e) {
      this._setSaveMsg("上传失败：" + (e && e.message ? String(e.message).slice(0, 80) : "网络错误"), "bad");
    }
  }

  _fillGroupSelect(groups) {
    const sel = this._$("groupSel");
    if (!sel) return;
    if (Array.isArray(groups)) this._groups = groups;
    const wiGroup = (this._wInfo && this._wInfo.itemCardGroupId != null) ? this._wInfo.itemCardGroupId : null;
    const want = (this._record && this._record.itemCardGroupId != null)
      ? this._record.itemCardGroupId
      : ((this._iInfo && this._iInfo.itemCardGroupId != null) ? this._iInfo.itemCardGroupId : wiGroup);
    sel.innerHTML = "";
    const added = {};
    const list = this._groups || [];
    for (let i = 0; i < list.length; i++) {
      const g = list[i];
      const opt = document.createElement("option");
      opt.value = String(g.id);
      opt.textContent = g.name || ("分组 " + g.id);
      sel.appendChild(opt);
      added[String(g.id)] = 1;
    }
    if (want != null && !added[String(want)]) {
      const opt = document.createElement("option");
      opt.value = String(want);
      opt.textContent = "分组 " + want;
      sel.appendChild(opt);
    }
    if (want != null) sel.value = String(want);
  }

  async _loadPanelCardData() {
    if (!getPanelToken()) return;
    const r = await panelApi("/panel/itemCard/getListAllGroup", {});
    if (!r || r.code !== 0 || !r.data || !Array.isArray(r.data.list)) return;
    const groups = r.data.list;
    const opts = [];
    let rec = null;
    const myId = this._wid();
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i] || {};
      opts.push({
        id: g.id,
        name: String(g.title == null ? "" : g.title).trim() || String(g.onlyName || "") || ("分组 " + g.id)
      });
      const items = Array.isArray(g.items) ? g.items : [];
      for (let j = 0; j < items.length; j++) {
        if (String(items[j].id) === myId) rec = items[j];
      }
    }
    this._groups = opts;
    if (rec) {
      this._record = rec;
      this._applyRecord(rec);
    }
    this._fillGroupSelect(opts);
  }

  _applyRecord(rec) {
    const cd = (rec.cardData && typeof rec.cardData === "object") ? rec.cardData : this._cfgRaw;
    const cfg = readConfig(cd);
    this._cfgRaw = cd;
    let size = CODE_SIZE[Number(rec.cardSize)] || this._cardSize || "1x2";
    this._fillCardFields({
      title: rec.title || "",
      description: rec.description || "",
      onlyName: rec.onlyName || "",
      cardSize: size,
      background: rec.background != null ? rec.background : "",
      showTitle: !!rec.showTitle,
      icon: cd.icon,
      url: cfg.url,
      lanUrl: cfg.lanUrl,
      customUrls: cfg.customUrls,
      openMethod: cfg.openMethod,
      textColor: cfg.textColor,
      innerTextColor: cfg.innerTextColor,
      remarks: (rec.cardDataPrivate && rec.cardDataPrivate.remarks) || ""
    });
  }

  _setSelect(id, value, label) {
    const sel = this._$(id);
    if (!sel) return;
    sel.innerHTML = "";
    const opt = document.createElement("option");
    opt.value = value;
    opt.textContent = label || value;
    sel.appendChild(opt);
    sel.value = value;
  }

  _setProbeMsg(text, cls) {
    const el = this._$("probeMsg");
    if (!el) return;
    el.textContent = text || "";
    el.className = "status" + (cls ? " " + cls : "");
  }

  _setSaveMsg(text, cls) {
    const el = this._$("saveMsg");
    if (!el) return;
    el.textContent = text || "";
    el.className = "status" + (cls ? " " + cls : "");
  }

  _currentCfg() {
    const hub = normHub(this._$("hubUrl").value);
    const acct = this._$("acct").value.trim();
    return {
      hubUrl: hub,
      bzAccount: acct,
      bzPwdSet: !!this._$("pwd").value || this._savedPwdSet
    };
  }

  async _probe(silent) {
    const api = this._ctx && this._ctx.api;
    const cfg = this._currentCfg();
    const pwd = this._$("pwd").value;
    if (!cfg.hubUrl || !cfg.bzAccount) {
      if (!silent) this._setProbeMsg("请先填写 Hub 地址和账号", "bad");
      return;
    }
    if (!pwd && !this._savedPwdSet) {
      if (!silent) this._setProbeMsg("请填写 Beszel 密码", "bad");
      return;
    }
    if (!silent) this._setProbeMsg("正在连接…", "");
    this._$("btnProbe").disabled = true;
    try {
      await beszelLogin(api, cfg, pwd ? pwd : null, true);
      const s = await beszelGet(api, cfg, "/api/collections/systems/records?page=1&perPage=200&skipTotal=1&sort=-updated");
      const items = s && Array.isArray(s.items) ? s.items : null;
      if (!items) {
        this._setProbeMsg("已登录，但读取主机列表失败", "bad");
        return;
      }
      this._systems = items;
      this._renderSystems();
      const saved = this._savedCfg || {};
      const wantSys = saved.systemId && items.some(function (x) { return x.id === saved.systemId; })
        ? saved.systemId
        : (items.length ? items[0].id : "");
      this._$("systemSel").value = wantSys;
      if (wantSys) {
        await this._loadContainers(wantSys, saved.systemId === wantSys ? saved.container : "");
      } else {
        this._setSelect("containerSel", "", "该账号下没有主机");
      }
      this._setProbeMsg("已连接，共 " + items.length + " 台主机", "ok");
    } catch (e) {
      this._setProbeMsg(e && e.message ? e.message : "连接失败", "bad");
    } finally {
      this._$("btnProbe").disabled = false;
    }
  }

  _renderSystems() {
    const sel = this._$("systemSel");
    if (!sel || !this._systems) return;
    sel.innerHTML = "";
    this._systems.forEach(function (s) {
      const opt = document.createElement("option");
      opt.value = String(s.id);
      opt.textContent = (s.name || s.host || s.id) + (s.host ? " (" + s.host + ")" : "");
      sel.appendChild(opt);
    });
  }

  async _loadContainers(sid, wantContainer) {
    const csel = this._$("containerSel");
    if (!csel) return;
    if (!sid) {
      this._setSelect("containerSel", "", "请选择主机");
      return;
    }
    this._setSelect("containerSel", "", "读取中…");
    try {
      const api = this._ctx && this._ctx.api;
      const cfg = this._currentCfg();
      const filter = encodeURIComponent('system="' + sid + '"');
      const r = await beszelGet(api, cfg, "/api/collections/containers/records?page=1&perPage=200&skipTotal=1&sort=name&filter=" + filter);
      const items = r && Array.isArray(r.items) ? r.items : null;
      if (!items) throw new Error("读取容器列表失败");
      this._containers = items;
      csel.innerHTML = "";
      if (!items.length) {
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = "该主机上暂无容器";
        csel.appendChild(opt);
        return;
      }
      items.forEach(function (c) {
        const opt = document.createElement("option");
        opt.value = String(c.name);
        opt.textContent = String(c.name) + (c.status ? " · " + statusText(c.status) : "");
        csel.appendChild(opt);
      });
      if (wantContainer && items.some(function (c) { return String(c.name) === wantContainer; })) {
        csel.value = wantContainer;
      } else {
        csel.value = String(items[0].name);
      }
    } catch (e) {
      this._setSelect("containerSel", "", "读取失败");
      this._setProbeMsg(e && e.message ? e.message : "读取容器列表失败", "bad");
    }
  }

  async _save() {
    if (this._saving) return;
    const api = this._ctx && this._ctx.api;
    const iInfo = (this._ctx && this._ctx.itemInfo) || {};
    const wid = this._wid();
    const hub = normHub(this._$("hubUrl").value);
    const acct = this._$("acct").value.trim();
    const pwd = this._$("pwd").value;
    const systemId = this._$("systemSel").value;
    const container = this._$("containerSel").value;
    const interval = Number(this._$("interval").value) || 30;
    if (!wid) {
      this._setSaveMsg("无法获取卡片编号，请关闭窗口后重试", "bad");
      return;
    }
    if (!hub) {
      this._setSaveMsg("请填写 Beszel Hub 地址", "bad");
      return;
    }
    if (!acct) {
      this._setSaveMsg("请填写 Beszel 账号", "bad");
      return;
    }
    if (!pwd && !this._savedPwdSet) {
      this._setSaveMsg("请填写 Beszel 密码", "bad");
      return;
    }
    if (!systemId || !container) {
      this._setSaveMsg("请先选择主机与容器", "bad");
      return;
    }
    if (!getPanelToken()) {
      this._setSaveMsg("未登录或登录已过期，请刷新页面重新登录", "bad");
      return;
    }
    if (!this._record) {
      try { await this._loadPanelCardData(); } catch (e) { /* ignore */ }
    }
    if (!this._record) {
      this._setSaveMsg("无法读取卡片原始数据，请刷新页面后重试", "bad");
      return;
    }

    /* 图标 */
    const iconType = Number(this._$("iconType").value) || 2;
    let iconText = "";
    if (iconType === 1) iconText = this._$("iconText").value.trim();
    else if (iconType === 3) iconText = this._$("iconName").value.trim();
    const iconObj = {
      type: iconType === 1 ? 1 : (iconType === 3 ? 3 : 2),
      src: iconType === 2 ? this._$("iconSrc").value.trim() : "",
      text: iconText,
      svgScale: this._$("iconScale").checked ? 0.7 : 1
    };

    /* 自定义地址 */
    const customs = [];
    const rows = this._root.querySelectorAll("#customList .custom-row");
    for (let i = 0; i < rows.length; i++) {
      const nm = String((rows[i].querySelector(".name") || {}).value || "").trim();
      const u = normLink((rows[i].querySelector(".url") || {}).value || "");
      if (u) customs.push({ name: nm, url: u });
    }

    /* 组装卡片数据 */
    const rec = this._record || {};
    const baseCard = (rec.cardData && typeof rec.cardData === "object") ? rec.cardData : (this._cfgRaw || {});
    const sysList = this._systems || [];
    let sys = null;
    for (let i = 0; i < sysList.length; i++) {
      if (String(sysList[i].id) === systemId) { sys = sysList[i]; break; }
    }
    const saved = this._savedCfg || {};
    const oldCd = baseCard;
    const systemName = sys ? String(sys.name || "")
      : (saved.systemId === systemId ? (saved.systemName || "") : String(oldCd.systemName || ""));
    const host = sys ? String(sys.host || "")
      : (saved.systemId === systemId ? (saved.host || "") : String(oldCd.host || ""));
    const cardData = Object.assign({}, baseCard, {
      hubUrl: hub,
      bzAccount: acct,
      bzPwdSet: !!pwd || this._savedPwdSet,
      systemId: systemId,
      systemName: systemName,
      host: host,
      container: container,
      interval: interval,
      icon: iconObj,
      url: normLink(this._$("url").value),
      lanUrl: normLink(this._$("lanUrl").value),
      customUrls: customs,
      openMethod: Number(this._$("openMethod").value) === 1 ? 1 : (Number(this._$("openMethod").value) === 3 ? 3 : 2),
      textColor: String(this._$("textColor").value || "").trim(),
      innerTextColor: this._readColor("innerTextColor", "innerColorPick")
    });
    const titleVal = this._$("title").value.trim();
    const wInfo = (this._ctx && this._ctx.widgetInfo) || {};
    const numericId = Number(wid);
    const payload = Object.assign({
      id: numericId,
      sort: iInfo.sort || 0,
      blur: iInfo.blur || 0,
      microAppId: iInfo.microAppId || MICRO_APP_ID,
      microAppCardSrc: iInfo.microAppCardSrc || WIDGET_KEY,
      microAppSrc: iInfo.microAppSrc || ""
    }, rec, {
      id: numericId,
      title: titleVal || String(iInfo.title || wInfo.title || ""),
      description: this._$("description").value.trim(),
      onlyName: this._$("onlyName").value.trim(),
      cardSize: SIZE_CODE[this._cardSize] || 2,
      background: this._$("bgText").value.trim(),
      showTitle: this._$("showTitle").checked,
      itemCardGroupId: Number(this._$("groupSel").value) || Number(rec.itemCardGroupId) || Number(iInfo.itemCardGroupId) || 0,
      cardData: cardData,
      cardDataPrivate: Object.assign({}, (rec && rec.cardDataPrivate) || {}, {
        remarks: this._$("remarks").value.trim()
      })
    });

    this._saving = true;
    this._$("btnSave").disabled = true;
    this._setSaveMsg("正在保存…", "");
    try {
      if (pwd) {
        await api.dataNode.user.setByKey("widgetConfig", PWD_NODE_KEY, pwd);
        this._savedPwdSet = true;
        this._$("pwd").value = "";
        this._$("pwd").placeholder = "已保存，留空保持不变";
        authCache.key = "";
        authCache.token = "";
        clearAuthStore();
      }
      const r = await panelApi("/panel/itemCard/edit", payload);
      if (!r || typeof r.code !== "number") throw new Error("面板接口返回异常");
      if (r.code !== 0) {
        if (r.code === -2) throw new Error("唯一标识（onlyName）已存在");
        throw new Error(r.msg || ("错误码 " + r.code));
      }
      this._record = Object.assign({}, payload);
      this._savedCfg = {
        hubUrl: hub, bzAccount: acct, systemId: systemId, systemName: systemName,
        host: host, container: container, interval: String(interval)
      };
      this._setSaveMsg("已保存，即将刷新页面…", "ok");
      setTimeout(function () {
        try { location.reload(); } catch (e) { /* ignore */ }
      }, 900);
    } catch (e) {
      this._setSaveMsg("保存失败：" + (e && e.message ? String(e.message).slice(0, 120) : "未知错误"), "bad");
    } finally {
      this._saving = false;
      this._$("btnSave").disabled = false;
    }
  }
}

/* ------------------------------------------------------------------ */
/* 导出                                                                 */
/* ------------------------------------------------------------------ */

const appConfig = {
  appJsonVersion: "1.1",
  author: "vekixx",
  microAppId: MICRO_APP_ID,
  version: VERSION,
  entry: "main.js",
  icon: "icon.png",
  debug: false,
  appInfo: {
    appName: "Beszel容器卡片",
    description: "单个 Beszel 容器卡片：显示 CPU 与内存百分比；自带完整卡片编辑器（图标、文字颜色、尺寸、分组等）",
    networkDescription: "访问你的 Beszel Hub（PocketBase API）读取容器清单与指标"
  },
  locales: { "zh-CN": "zh-CN.json", "en-US": "en-US.json" },
  defaultLocale: "zh-CN",
  permissions: ["network", "dataNode"],
  networkDomains: ["*"],
  dataNodes: { widgetConfig: { scope: "user", isPublic: false } },
  apiVersion: API_VERSION
};

const components = {
  pages: {
    "beszel-card-config": { component: BeszelContainerConfig }
  },
  widgets: {
    "beszel-card-widget": {
      component: BeszelContainerWidget,
      configComponentName: "beszel-card-config",
      size: SIZES,
      background: "",
      widgetName: "Beszel容器卡片",
      widgetDescription: "每张卡片显示一个容器的状态、CPU 与内存，点击打开自定义地址",
      sort: 10
    }
  }
};

export default { appConfig: appConfig, components: components };
