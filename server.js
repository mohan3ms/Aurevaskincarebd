require("dotenv").config();
const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
let couriersSvc = {
  getConfiguredCouriers: () => ({}),
  bookParcel: async () => ({ ok: false, error: "Couriers module not found" }),
  trackParcel: async () => ({ ok: false, error: "Couriers module not found" })
};
for (const cPath of ["./services/couriers", "./couriers"]) {
  try { couriersSvc = require(cPath); break; } catch (_) {}
}
const { getConfiguredCouriers, bookParcel, trackParcel } = couriersSvc;

const app = express();
const PORT = process.env.PORT || 3000;
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, "");
const ADMIN_KEY = process.env.ADMIN_KEY || "aureva-admin-2026";

const DATA_DIR = path.join(__dirname, "data");
const ORDERS_FILE = path.join(DATA_DIR, "orders.json");
const RESTOCK_ALERTS_FILE = path.join(DATA_DIR, "restock-alerts.json");
const CONSULTATIONS_FILE = path.join(DATA_DIR, "consultations.json");
const SETTINGS_FILE = path.join(DATA_DIR, "settings.json");
const PRODUCTS_FILE = path.join(DATA_DIR, "products.json");
const DEFAULT_PRODUCTS_FILE = [
  path.join(DATA_DIR, "default-products.json"),
  path.join(__dirname, "Data", "default-products.json"),
  path.join(__dirname, "default-products.json")
].find(p => fs.existsSync(p)) || path.join(DATA_DIR, "default-products.json");
const SITE_CONFIG_FILE = path.join(DATA_DIR, "site-config.json");
const COUPONS_FILE = path.join(DATA_DIR, "coupons.json");
const CUSTOMERS_FILE = path.join(DATA_DIR, "customers.json");
const VISITORS_FILE = path.join(DATA_DIR, "visitors.json");
const ABANDONED_FILE = path.join(DATA_DIR, "abandoned-carts.json");
const INVENTORY_LOGS_FILE = path.join(DATA_DIR, "inventory-logs.json");
const EXPENSES_FILE = path.join(DATA_DIR, "expenses.json");
const SHEET_SUMMARY_FILE = path.join(DATA_DIR, "sheet-summary.json");
const WA_CHATS_FILE = path.join(DATA_DIR, "wa-chats.json");
const SOCIAL_CHATS_FILE = path.join(DATA_DIR, "social-chats.json");
const SOCIAL_COMMENTS_FILE = path.join(DATA_DIR, "social-comments.json");
const REVIEWS_FILE = path.join(DATA_DIR, "reviews.json");
const GUIDES_FILE = path.join(DATA_DIR, "guides.json");
const STOCK_ALERTS_FILE = path.join(DATA_DIR, "stock-alerts.json");
const QA_FILE = path.join(DATA_DIR, "product-qa.json");
const BLOCKED_PHONES_FILE = path.join(DATA_DIR, "blocked-phones.json");
const AUTH_PROOFS_FILE = path.join(DATA_DIR, "auth-proofs.json");
const LOYALTY_FILE = path.join(DATA_DIR, "loyalty-points.json");

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const zlib = require("zlib");
const MEM_CACHE = new Map();

function readJson(filePath, fallback = []) {
  try {
    if (MEM_CACHE.has(filePath)) {
      return JSON.parse(MEM_CACHE.get(filePath));
    }
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, "utf-8");
    if (raw) MEM_CACHE.set(filePath, raw);
    return JSON.parse(raw || JSON.stringify(fallback));
  } catch {
    return fallback;
  }
}

const UPSTASH_URL = (process.env.UPSTASH_REDIS_REST_URL || "").replace(/\/$/, "");
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || "";
const REDIS_MAP = {
  [ORDERS_FILE]: "aureva:orders",
  [CONSULTATIONS_FILE]: "aureva:consultations",
  [SETTINGS_FILE]: "aureva:settings",
  [PRODUCTS_FILE]: "aureva:products",
  [SITE_CONFIG_FILE]: "aureva:site_config",
  [COUPONS_FILE]: "aureva:coupons",
  [CUSTOMERS_FILE]: "aureva:customers",
  [VISITORS_FILE]: "aureva:visitors",
  [ABANDONED_FILE]: "aureva:abandoned",
  [INVENTORY_LOGS_FILE]: "aureva:inventory_logs",
  [EXPENSES_FILE]: "aureva:expenses",
  [SHEET_SUMMARY_FILE]: "aureva:sheet_summary",
  [WA_CHATS_FILE]: "aureva:wa_chats",
  [SOCIAL_CHATS_FILE]: "aureva:social_chats",
  [SOCIAL_COMMENTS_FILE]: "aureva:social_comments",
  [REVIEWS_FILE]: "aureva:reviews",
  [GUIDES_FILE]: "aureva:guides",
  [STOCK_ALERTS_FILE]: "aureva:stock_alerts",
  [QA_FILE]: "aureva:product_qa",
  [BLOCKED_PHONES_FILE]: "aureva:blocked_phones",
  [AUTH_PROOFS_FILE]: "aureva:auth_proofs",
  [LOYALTY_FILE]: "aureva:loyalty_points"
};

function hasUpstash() {
  return Boolean(UPSTASH_URL && UPSTASH_TOKEN);
}

async function upstashCmd(cmdArray) {
  if (!hasUpstash()) return null;
  const res = await fetch(UPSTASH_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${UPSTASH_TOKEN}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(cmdArray)
  });
  return res.json();
}

function writeJson(filePath, data) {
  const jsonStr = JSON.stringify(data);
  MEM_CACHE.set(filePath, jsonStr);
  fs.writeFileSync(filePath, jsonStr, "utf-8");
  const rKey = REDIS_MAP[filePath];
  if (rKey && hasUpstash()) {
    upstashCmd(["SET", rKey, jsonStr]).catch(err => console.error("Upstash sync error:", err));
  }
}

async function initUpstashSync() {
  if (!hasUpstash()) return;
  await Promise.all(Object.entries(REDIS_MAP).map(async ([filePath, rKey]) => {
    try {
      const data = await upstashCmd(["GET", rKey]);
      if (data && typeof data.result === "string" && data.result.length > 0) {
        MEM_CACHE.set(filePath, data.result);
        fs.writeFileSync(filePath, data.result, "utf-8");
      }
    } catch (err) {
      console.error("Upstash restore error for", rKey, err);
    }
  }));
  console.log("Upstash permanent database synced!");
}

const LEGACY_SKU_MAP = {"AUR-SK-001": "AUR-COS-001", "AUR-SK-002": "AUR-COS-002", "AUR-SK-003": "AUR-TFS-003", "AUR-SK-004": "AUR-TFS-004", "AUR-SK-005": "AUR-ANU-005", "AUR-SK-006": "AUR-IMF-006", "AUR-SK-007": "AUR-COS-007", "AUR-SK-008": "AUR-COS-008", "AUR-SK-009": "AUR-BOJ-009", "AUR-SK-010": "AUR-BOJ-010", "AUR-SK-011": "AUR-SKI-011", "AUR-SK-012": "AUR-SKI-012", "AUR-SK-013": "AUR-APL-013", "AUR-SK-014": "AUR-APL-014", "AUR-SK-015": "AUR-COS-015", "AUR-SK-016": "AUR-ALH-016", "AUR-SK-017": "AUR-SKI-017", "AUR-SK-018": "AUR-SKI-018", "AUR-SK-019": "AUR-SKI-019", "AUR-SK-020": "AUR-APL-020", "AUR-SK-021": "AUR-APL-021", "AUR-SK-022": "AUR-APL-022", "AUR-SK-023": "AUR-ANU-023", "AUR-SK-024": "AUR-ANU-024", "AUR-SK-025": "AUR-KSC-025", "AUR-SK-026": "AUR-ARE-026", "AUR-SK-027": "AUR-COS-027", "AUR-SK-030": "AUR-SKI-028", "AUR-SK-031": "AUR-NEL-029"};
function getProducts() {
  if (fs.existsSync(PRODUCTS_FILE)) {
    const list = readJson(PRODUCTS_FILE, []);
    let changed = false;
    const brandMap = {
      "cosrx": "COS", "skin1004": "SKI", "beauty of joseon": "BOJ", "anua": "ANU",
      "aplb": "APL", "the face shop": "TFS", "i'm from": "IMF", "dr. althea": "ALH",
      "ksecret": "KSC", "arencia": "ARE", "nella": "NEL"
    };
    list.forEach(p => {
      if (LEGACY_SKU_MAP[p.id]) {
        p.id = LEGACY_SKU_MAP[p.id];
        changed = true;
      } else if (/^AUR-SK-\d+$/.test(String(p.id || ""))) {
        const cb = String(p.brand || "").trim().toLowerCase();
        const bCode = brandMap[cb] || cb.replace(/[^a-z0-9]/g, "").slice(0, 3).toUpperCase() || "GEN";
        const num = String(p.id).split("-").pop().padStart(3, "0");
        p.id = `AUR-${bCode}-${num}`;
        changed = true;
      }
      const curSku = String(p.sku || "").trim();
      if (!curSku || /^AUR-[A-Z0-9]+-\d+$/i.test(curSku)) {
        if (typeof generateReadableSku === "function") {
          p.sku = generateReadableSku({ brand: p.brand, name: p.name, size: p.size }, list, p.id);
          changed = true;
        }
      }
    });
    if (changed) writeJson(PRODUCTS_FILE, list);
    return list;
  }
  const defaults = readJson(DEFAULT_PRODUCTS_FILE, []);
  if (defaults.length > 0) {
    writeJson(PRODUCTS_FILE, defaults);
  }
  return defaults;
}

function getNextSequentialOrderRef(prefix = "ORD") {
  const s = readJson(SETTINGS_FILE, {});
  let cur = Number(s.ORDER_SEQ_COUNTER || 0);
  if (!Number.isFinite(cur) || cur < 0) cur = 0;
  if (cur === 0) {
    const existingOrders = readJson(ORDERS_FILE, []);
    cur = Array.isArray(existingOrders) ? existingOrders.length : 0;
  }
  const next = cur + 1;
  s.ORDER_SEQ_COUNTER = next;
  writeJson(SETTINGS_FILE, s);
  const salt = Math.floor(10 + Math.random() * 90);
  return `${prefix}-${salt}${String(next).padStart(3, "0")}`;
}

function getSettings() {
  const saved = readJson(SETTINGS_FILE, {});
  return {
    ...saved,
    GEMINI_API_KEY: saved.GEMINI_API_KEY || process.env.GEMINI_API_KEY || "",
    FB_PIXEL_ID: saved.FB_PIXEL_ID || process.env.FB_PIXEL_ID || "",
    FB_CAPI_TOKEN: saved.FB_CAPI_TOKEN || process.env.FB_CAPI_TOKEN || "",
    SSLCOMMERZ_STORE_ID: saved.SSLCOMMERZ_STORE_ID || process.env.SSLCOMMERZ_STORE_ID || "",
    SSLCOMMERZ_STORE_PASSWD: saved.SSLCOMMERZ_STORE_PASSWD || process.env.SSLCOMMERZ_STORE_PASSWD || "",
    SSLCOMMERZ_IS_LIVE: saved.SSLCOMMERZ_IS_LIVE ?? process.env.SSLCOMMERZ_IS_LIVE ?? "false",
    COURIER_PROVIDER: saved.COURIER_PROVIDER || process.env.COURIER_PROVIDER || "auto",
    COURIER_AUTO_BOOK: saved.COURIER_AUTO_BOOK ?? process.env.COURIER_AUTO_BOOK ?? "true",
    STEADFAST_API_KEY: saved.STEADFAST_API_KEY || process.env.STEADFAST_API_KEY || "",
    STEADFAST_SECRET_KEY: saved.STEADFAST_SECRET_KEY || process.env.STEADFAST_SECRET_KEY || "",
    PATHAO_IS_LIVE: saved.PATHAO_IS_LIVE ?? process.env.PATHAO_IS_LIVE ?? "true",
    PATHAO_CLIENT_ID: saved.PATHAO_CLIENT_ID || process.env.PATHAO_CLIENT_ID || "",
    PATHAO_CLIENT_SECRET: saved.PATHAO_CLIENT_SECRET || process.env.PATHAO_CLIENT_SECRET || "",
    PATHAO_USERNAME: saved.PATHAO_USERNAME || process.env.PATHAO_USERNAME || "",
    PATHAO_PASSWORD: saved.PATHAO_PASSWORD || process.env.PATHAO_PASSWORD || "",
    PATHAO_STORE_ID: saved.PATHAO_STORE_ID || process.env.PATHAO_STORE_ID || "",
    REDX_IS_LIVE: saved.REDX_IS_LIVE ?? process.env.REDX_IS_LIVE ?? "true",
    REDX_API_TOKEN: saved.REDX_API_TOKEN || process.env.REDX_API_TOKEN || "",
    REDX_DEFAULT_AREA: saved.REDX_DEFAULT_AREA || process.env.REDX_DEFAULT_AREA || "Dhaka",
    REDX_DEFAULT_AREA_ID: saved.REDX_DEFAULT_AREA_ID || process.env.REDX_DEFAULT_AREA_ID || "1",
    ECOURIER_IS_LIVE: saved.ECOURIER_IS_LIVE ?? process.env.ECOURIER_IS_LIVE ?? "true",
    ECOURIER_API_KEY: saved.ECOURIER_API_KEY || process.env.ECOURIER_API_KEY || "",
    ECOURIER_API_SECRET: saved.ECOURIER_API_SECRET || process.env.ECOURIER_API_SECRET || "",
    ECOURIER_USER_ID: saved.ECOURIER_USER_ID || process.env.ECOURIER_USER_ID || "",
    ECOURIER_PACKAGE_CODE: saved.ECOURIER_PACKAGE_CODE || process.env.ECOURIER_PACKAGE_CODE || ""
  };
}

function getSslUrls(settings) {
  const isLive = String(settings.SSLCOMMERZ_IS_LIVE).toLowerCase() === "true";
  return {
    isLive,
    initUrl: isLive
      ? "https://securepay.sslcommerz.com/gwprocess/v4/api.php"
      : "https://sandbox.sslcommerz.com/gwprocess/v4/api.php",
    validateUrl: isLive
      ? "https://securepay.sslcommerz.com/validator/api/validationserverAPI.php"
      : "https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php"
  };
}

function buildOrderItemsWithoutDeduct(rawItems) {
  const products = getProducts();
  return (Array.isArray(rawItems) ? rawItems : []).map(it => {
    const prod = products.find(p => p.id === it.id);
    const qty = Math.max(1, Number(it.qty) || 1);
    const unitCost = prod ? (Number(prod.costPrice) || 0) : 0;
    const fullProdName = prod
      ? (prod.size && !String(prod.name || "").toLowerCase().includes(String(prod.size).toLowerCase()) ? `${prod.name} ${prod.size}` : prod.name)
      : (it.name || "");
    return { ...it, name: fullProdName || it.name, sku: prod?.sku || it.sku || "", qty, costPrice: unitCost, lineCost: unitCost * qty };
  });
}

function deductOrderStockAndSyncSheet(order) {
  if (!order || order.stockDeducted !== false || !Array.isArray(order.items) || !order.items.length) return false;
  order.items = enrichOrderItems(order.items, order.orderRef);
  order.stockDeducted = true;
  order.stockRestored = false;
  const trackingLabel = order.courier?.trackingCode
    ? `${order.courier.provider || "Courier"}: ${order.courier.trackingCode}`
    : (order.sourceLabel || "Website");
  pushToGoogleSheet("ORDER_SALE", {
    orderRef: order.orderRef,
    customerName: order.name,
    phone: order.phone,
    address: order.address,
    deliveryCharge: order.deliveryCharge || 0,
    total: order.total || 0,
    paymentMethod: order.paymentMethod || "COD",
    deliveryStatus: "পেন্ডিং",
    tracking: trackingLabel,
    channel: order.sourceLabel || "Website",
    items: order.items,
    products: getProducts()
  });
  return true;
}

function restoreOrderStock(order, reason = "CANCELLED") {
  if (!order || order.stockRestored === true || order.stockDeducted === false || !Array.isArray(order.items) || !order.items.length) return false;
  const prods = getProducts();
  let changed = false;
  order.items.forEach(it => {
    const prod = prods.find(p => p.id === it.id);
    const qty = Math.max(1, Number(it.qty) || 1);
    if (prod) {
      const prevStock = Number(prod.stock) || 0;
      prod.stock = prevStock + qty;
      changed = true;
      appendInventoryLog({
        productId: prod.id,
        sku: prod.sku || "",
        productName: `${prod.brand ? prod.brand + " " : ""}${prod.name || ""}${prod.size ? " (" + prod.size + ")" : ""}`.trim(),
        type: "RETURN",
        delta: qty,
        previousStock: prevStock,
        newStock: prod.stock,
        note: `Restored (${reason}) - Order ${order.orderRef}`
      });
    }
  });
  if (changed) writeJson(PRODUCTS_FILE, prods);
  order.stockRestored = true;
  order.stockDeducted = false;
  return changed;
}

async function autoBookOrder(orderRef, preferredProvider) {
  const orders = readJson(ORDERS_FILE, []);
  const idx = orders.findIndex(o => o.orderRef === orderRef);
  if (idx === -1) return { booked: false, reason: "Order not found" };

  const settings = getSettings();
  const result = await bookParcel(orders[idx], preferredProvider, settings);
  if (result.booked && result.courier) {
    orders[idx].courier = result.courier;
    deductOrderStockAndSyncSheet(orders[idx]);
    writeJson(ORDERS_FILE, orders);
  }
  return result;
}

app.use((req, res, next) => {
  const ae = String(req.headers["accept-encoding"] || "");
  if (!ae.includes("gzip") || req.path.startsWith("/api/img-proxy")) return next();
  const origSend = res.send.bind(res);
  res.send = (body) => {
    if (res.headersSent || !body) return origSend(body);
    const ct = String(res.getHeader("Content-Type") || "");
    const isText = ct.includes("json") || ct.includes("html") || ct.includes("text") || ct.includes("javascript") || typeof body === "string";
    if (!isText) return origSend(body);
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === "string" ? body : JSON.stringify(body));
    if (buf.length < 1024) return origSend(body);
    zlib.gzip(buf, (err, gz) => {
      if (err) return origSend(body);
      res.setHeader("Content-Encoding", "gzip");
      res.setHeader("Vary", "Accept-Encoding");
      res.removeHeader("Content-Length");
      origSend(gz);
    });
  };
  next();
});
app.use(express.json({ limit: "15mb" }));
app.use(express.urlencoded({ extended: true, limit: "15mb" }));
app.use("/api", (req, res, next) => {
  if (/^\/(prod-img|cfg-img|bot-media)\//.test(req.path)) {
    return next();
  }
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.set("Pragma", "no-cache");
  res.set("Expires", "0");
  next();
});
app.use((req, res, next) => {
  if (req.path === "/" || req.path === "/index.html" || req.path === "/admin") {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  }
  next();
});
const INDEX_HTML_PATH = [
  path.join(__dirname, "public", "index.html"),
  path.join(__dirname, "index.html")
].find(p => fs.existsSync(p)) || path.join(__dirname, "public", "index.html");
let cachedIndexHtml = null;
function getIndexHtmlTemplate() {
  if (!cachedIndexHtml && fs.existsSync(INDEX_HTML_PATH)) {
    cachedIndexHtml = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  }
  return cachedIndexHtml || "";
}
function safeJsonForHtml(data) {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

function makeProductSlug(p) {
  const base = `${p?.brand || ""} ${p?.name || ""} ${p?.size || ""}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70);
  const pid = String(p?.id || "").trim();
  return base ? `${base}-${pid}` : pid;
}

function slugifySeoSegment(s) {
  return String(s || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

app.get(["/", "/index.html", "/product/:slug", "/brand/:brandSlug", "/category/:categorySlug"], (req, res) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  const tpl = getIndexHtmlTemplate();
  if (!tpl) return res.status(404).send("Not found");
  const cfg = readJson(SITE_CONFIG_FILE, {});
  const products = getProducts();
  const fbPixelId = String(getSettings().FB_PIXEL_ID || "").trim();
  let renderedTpl = tpl;
  {
    const favHref = (cfg && cfg.faviconUrl && !String(cfg.faviconUrl).startsWith("data:"))
      ? String(cfg.faviconUrl).replace(/"/g, "&quot;")
      : "/favicon.png";
    renderedTpl = renderedTpl
      .replace('<link id="siteFavicon" rel="icon" href="/assets/hero.jpg" />', `<link id="siteFavicon" rel="icon" type="image/png" href="${favHref}" />`)
      .replace('<link id="siteAppleIcon" rel="apple-touch-icon" href="/assets/hero.jpg" />', `<link id="siteAppleIcon" rel="apple-touch-icon" href="${favHref}" />`);
  }
  const gaId = String(getSettings().GA_MEASUREMENT_ID || "").trim();
  const gaScript = /^G-[A-Z0-9]+$/i.test(gaId)
    ? `<script>if(localStorage.getItem('aureva_admin_key')||localStorage.getItem('aureva_ignore_visits')==='1'){window['ga-disable-${gaId}']=true;}</script><script async src="https://www.googletagmanager.com/gtag/js?id=${gaId}"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${gaId}');</script>`
    : "";
  const siteOrigin = (req.headers["x-forwarded-proto"] ? `${req.headers["x-forwarded-proto"].split(",")[0]}://${req.get("host")}` : (BASE_URL || "https://aurevaskincarebd.com")).replace(/\/+$/, "");
  const escAttr = (s) => String(s || "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const baseSeoTitle = (cfg && cfg.seoTitle) ? String(cfg.seoTitle).trim() : "Aureva — Authentic Korean Skincare & Personalized Routine in Bangladesh";
  const baseSeoDesc = (cfg && cfg.seoDescription) ? String(cfg.seoDescription).trim() : "Shop 100% authentic Korean skincare in Bangladesh. COSRX, SKIN1004, Beauty of Joseon, ANUA & more with batch verification, 3-step routine finder & fast COD delivery.";
  const seoKw = (cfg && cfg.seoKeywords) ? String(cfg.seoKeywords).trim() : "Korean skincare Bangladesh, K-Beauty Dhaka, COSRX Bangladesh, SKIN1004 Bangladesh, Beauty of Joseon, ANUA, Aureva Skincare";
  const rawOg = (cfg && cfg.seoOgImage) ? String(cfg.seoOgImage).trim() : "/assets/hero.jpg";
  const baseSeoOgImg = rawOg.startsWith("http") || rawOg.startsWith("data:") ? rawOg : `${siteOrigin}${rawOg.startsWith("/") ? "" : "/"}${rawOg}`;

  const reqProdId = String(req.query.product || "").trim();
  const reqSlug = String(req.params.slug || "").trim();
  const ogProd = reqProdId
    ? products.find(p => String(p.id || "") === reqProdId || String(p.sku || "") === reqProdId)
    : (reqSlug
        ? products.find(p => makeProductSlug(p).toLowerCase() === reqSlug.toLowerCase() || reqSlug.toLowerCase().endsWith("-" + String(p.id || "").toLowerCase()) || String(p.id || "").toLowerCase() === reqSlug.toLowerCase())
        : null);
  // Permanently redirect legacy /?product=... URLs to clean /product/<slug> URLs for Google SEO
  if (reqProdI
