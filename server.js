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
  if (reqProdId && !reqSlug && ogProd) {
    return res.redirect(301, `/product/${encodeURIComponent(makeProductSlug(ogProd))}`);
  }
  let seoTitle = baseSeoTitle;
  let seoDesc = baseSeoDesc;
  let seoOgImg = baseSeoOgImg;
  let seoUrl = `${siteOrigin}/`;
  let seoOgType = "website";
  let ogProdPrice = null;

  if (ogProd) {
    const effPrice = (ogProd.offerPrice && Number(ogProd.offerPrice) > 0 && Number(ogProd.offerPrice) < Number(ogProd.price))
      ? Number(ogProd.offerPrice)
      : Number(ogProd.price || 0);
    const prodBrand = String(ogProd.brand || "").trim();
    const prodName = String(ogProd.name || "").trim();
    const fullProdTitle = (prodBrand && !prodName.toLowerCase().startsWith(prodBrand.toLowerCase()))
      ? `${prodBrand} ${prodName}`
      : prodName;
    seoTitle = `${fullProdTitle}${ogProd.size ? ` (${ogProd.size})` : ""}${effPrice > 0 ? ` — ৳${effPrice.toLocaleString("en-US")}` : ""} | Aureva Skincare`;
    const cleanSeoDesc = String(ogProd.seoDesc || "").replace(/\s+/g, " ").trim();
    const cleanDesc = String(ogProd.desc || ogProd.description || "").replace(/\s+/g, " ").trim();
    const codTxt = "Fast COD across Bangladesh.";
    const skinBestMatch = String(ogProd.skinType || "").match(/Best for:\s*([^\n•⚠️]+)/i);
    const skinMeta = skinBestMatch ? skinBestMatch[1].trim() : "All Skin Types";
    const sizeMeta = String(ogProd.size || "").trim();
    const metaSpecs = [sizeMeta, skinMeta, "Made in Korea"].filter(Boolean).join(" / ");
    if (cleanSeoDesc) {
      let dyn = cleanSeoDesc
        .replace(/ at Aureva Skincare/gi, "")
        .replace(/\s*৳[0-9,]+(?:\.\d{1,2})?/g, "")
        .replace(/\s*BDT\s+[0-9,]+(?:\.\d{1,2})?\s*·\s*(?:In stock|Out of stock)\.?/gi, "")
        .replace(/\s*In stock,\s*fast COD\.?/gi, "")
        .replace(/\s*Out of stock\.?/gi, "")
        .replace(/\s+/g, " ")
        .trim();
      if (!/across Bangladesh/i.test(dyn)) {
        dyn = `${dyn.replace(/\s*Fast COD\.?$/i, "").replace(/\s*\.?$/, ".")} ${codTxt}`;
      }
      if (!/Made in Korea/i.test(dyn)) {
        dyn = `${dyn} ${metaSpecs}`;
      }
      seoDesc = dyn.slice(0, 360);
    } else if (cleanDesc) {
      const base = cleanDesc.slice(0, 170).replace(/\s*\.?$/, ".");
      seoDesc = `${base} ${codTxt} ${metaSpecs}`.slice(0, 360);
    } else {
      seoDesc = `Buy original ${fullProdTitle}${sizeMeta ? " " + sizeMeta : ""} in Bangladesh. ${codTxt} ${metaSpecs}`.slice(0, 360);
    }
    const candidateImgs = [ogProd.imageUrl, ...(Array.isArray(ogProd.images) ? ogProd.images : [])]
      .map(x => String(x || "").trim())
      .filter(x => x && !x.startsWith("data:"));
    if (candidateImgs.length > 0) {
      const pImg = candidateImgs[0];
      seoOgImg = /^https?:\/\//i.test(pImg) ? pImg : `${siteOrigin}${pImg.startsWith("/") ? "" : "/"}${pImg}`;
    }
    seoUrl = `${siteOrigin}/product/${encodeURIComponent(makeProductSlug(ogProd))}`;
    seoOgType = "product";
    if (effPrice > 0) ogProdPrice = effPrice;
  }
  const reqBrandSlug = String(req.params.brandSlug || "").trim().toLowerCase();
  const reqCatSlug = String(req.params.categorySlug || "").trim().toLowerCase();
  let seoBrand = "";
  let seoCategory = "";
  if (!ogProd && reqBrandSlug) {
    const brandMatches = products.filter(p => p.brand && slugifySeoSegment(p.brand) === reqBrandSlug);
    if (brandMatches.length > 0) {
      seoBrand = String(brandMatches[0].brand).trim();
      seoTitle = `${seoBrand} Products Price in Bangladesh | Aureva Skincare`;
      seoDesc = `Buy 100% authentic ${seoBrand} skincare in Bangladesh at Aureva (${brandMatches.length}+ products). Batch-verified Korean skincare with fast Cash on Delivery across Dhaka & nationwide.`;
      seoUrl = `${siteOrigin}/brand/${encodeURIComponent(reqBrandSlug)}`;
      const bImg = brandMatches.map(p => String(p.imageUrl || (Array.isArray(p.images) && p.images[0]) || "").trim()).find(u => u && !u.startsWith("data:"));
      if (bImg) seoOgImg = /^https?:\/\//i.test(bImg) ? bImg : `${siteOrigin}${bImg.startsWith("/") ? "" : "/"}${bImg}`;
    }
  } else if (!ogProd && reqCatSlug) {
    const catMatches = products.filter(p => p.category && slugifySeoSegment(p.category) === reqCatSlug);
    if (catMatches.length > 0) {
      seoCategory = String(catMatches[0].category).trim();
      seoTitle = `Best ${seoCategory} Price in Bangladesh | Aureva Skincare`;
      seoDesc = `Shop 100% authentic Korean ${seoCategory} in Bangladesh at Aureva (${catMatches.length}+ products). Fast Cash on Delivery in Dhaka (1-2 days) & nationwide (3-5 days).`;
      seoUrl = `${siteOrigin}/category/${encodeURIComponent(reqCatSlug)}`;
      const cImg = catMatches.map(p => String(p.imageUrl || (Array.isArray(p.images) && p.images[0]) || "").trim()).find(u => u && !u.startsWith("data:"));
      if (cImg) seoOgImg = /^https?:\/\//i.test(cImg) ? cImg : `${siteOrigin}${cImg.startsWith("/") ? "" : "/"}${cImg}`;
    }
  }

  let gscCode = (cfg && cfg.googleSiteVerification) ? String(cfg.googleSiteVerification).trim() : "";
  const gscMatch = gscCode.match(/content=["']([^"']+)["']/i);
  if (gscMatch) gscCode = gscMatch[1];

  const schemaGraph = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "name": "Aureva",
        "url": siteOrigin,
        "logo": `${siteOrigin}/favicon.png`
      },
      {
        "@type": "WebSite",
        "name": "Aureva",
        "url": siteOrigin
      },
      {
        "@type": "ItemList",
        "itemListElement": slimProductsForStorefront(products)
          .filter(p => (Number(p.offerPrice && Number(p.offerPrice) > 0 && Number(p.offerPrice) < Number(p.price) ? p.offerPrice : p.price) || 0) > 0)
          .slice(0, 50)
          .map((p, i) => {
            const rawImg = String(p.imageUrl || (Array.isArray(p.images) && p.images[0]) || "/assets/serum.jpg").trim();
            const absImg = /^https?:\/\//i.test(rawImg) ? rawImg : `${siteOrigin}${rawImg.startsWith("/") ? "" : "/"}${rawImg}`;
            const effPrice = Number(p.offerPrice && Number(p.offerPrice) > 0 && Number(p.offerPrice) < Number(p.price) ? p.offerPrice : p.price);
            return {
              "@type": "ListItem",
              "position": i + 1,
              "item": {
                "@type": "Product",
                "name": `${p.brand && !String(p.name || "").toLowerCase().startsWith(String(p.brand).toLowerCase()) ? p.brand + " " : ""}${p.name}`.trim(),
                "image": [absImg],
                "sku": p.id,
                "brand": { "@type": "Brand", "name": p.brand || "Aureva" },
                "description": String(p.seoDesc || "").trim() || p.desc || seoDesc,
                "url": `${siteOrigin}/product/${encodeURIComponent(makeProductSlug(p))}`,
                "offers": {
                  "@type": "Offer",
                  "url": `${siteOrigin}/product/${encodeURIComponent(makeProductSlug(p))}`,
                  "priceCurrency": "BDT",
                  "price": effPrice,
                  "availability": Number(p.stock) > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
                  "shippingDetails": {
                    "@type": "OfferShippingDetails",
                    "shippingRate": { "@type": "MonetaryAmount", "value": "70", "currency": "BDT" },
                    "shippingDestination": { "@type": "DefinedRegion", "addressCountry": "BD" },
                    "deliveryTime": {
                      "@type": "ShippingDeliveryTime",
                      "handlingTime": { "@type": "QuantitativeValue", "minValue": 0, "maxValue": 1, "unitCode": "DAY" },
                      "transitTime": { "@type": "QuantitativeValue", "minValue": 1, "maxValue": 3, "unitCode": "DAY" }
                    }
                  },
                  "hasMerchantReturnPolicy": {
                    "@type": "MerchantReturnPolicy",
                    "applicableCountry": "BD",
                    "returnPolicyCategory": "https://schema.org/MerchantReturnFiniteReturnWindow",
                    "merchantReturnDays": 7,
                    "returnMethod": "https://schema.org/ReturnByMail",
                    "returnFees": "https://schema.org/FreeReturn"
                  }
                }
              }
            };
          })
      }
    ]
  };
const DEFAULT_FAQS = [
  { q: "Are all Korean skincare products at Aureva 100% authentic?", a: "হ্যাঁ, Aureva Skincare-এর প্রতিটি প্রোডাক্ট ১০০% অরিজিনাল এবং সরাসরি অনুমোদিত কোরিয়ান সোর্স থেকে আনা। প্রতিটি প্রোডাক্টে ভেরিফায়েবল ব্যাচ কোড ও বারকোড থাকে—এবং Authenticity Proof থেকে আসল ছবি ও ভিডিও দেখতে পারবেন।" },
  { q: "How long does delivery take across Bangladesh?", a: "ঢাকা মেট্রোর ভেতরে ২৪–৪৮ ঘণ্টার মধ্যে (৳৭০) এবং ঢাকার বাইরে সারাদেশে ২–৪ কর্মদিবসের মধ্যে (৳১৩০) ডেলিভারি করা হয়।" },
  { q: "Is Cash on Delivery (COD) and Free Delivery available?", a: "জি, সারাদেশে Cash on Delivery এবং SSLCommerz (bKash, Nagad, Visa/Mastercard) অনলাইন পেমেন্ট সুবিধা রয়েছে। নির্ধারিত অর্ডার অ্যামাউন্টের ওপর ও প্রিপেইড অর্ডারে ফ্রি ডেলিভারি পাওয়া যায়।" },
  { q: "Can I get a personalized skincare routine before ordering?", a: "অবশ্যই! আমাদের ফ্রি স্কিন কাউন্সেলিং অথবা শপ সেকশনের Build 3-Step Routine ব্যবহার করে আপনার ত্বকের ধরন অনুযায়ী রুটিন ও বান্ডেল ডিসকাউন্ট নিতে পারবেন।" }
];

  if (!ogProd) {
    const activeFaqs = (Array.isArray(cfg?.faqs) && cfg.faqs.length) ? cfg.faqs : DEFAULT_FAQS;
    if (activeFaqs.length) {
      schemaGraph["@graph"].push({
        "@type": "FAQPage",
        "mainEntity": activeFaqs.filter(f => f && f.q && f.a).map(f => ({
          "@type": "Question",
          "name": String(f.q).trim(),
          "acceptedAnswer": { "@type": "Answer", "text": String(f.a).trim() }
        }))
      });
    }
  }
  if (ogProd) {
    const allRevs = readJson(REVIEWS_FILE, []).filter(r => r.productId === ogProd.id);
    const pNode = {
      "@type": "Product",
      "name": seoTitle.split(" | ")[0],
      "image": seoOgImg,
      "description": seoDesc,
      "sku": ogProd.sku || ogProd.id,
      "brand": { "@type": "Brand", "name": ogProd.brand || "Aureva Skincare" },
      "offers": {
        "@type": "Offer",
        "url": seoUrl,
        "priceCurrency": "BDT",
        "price": String(ogProdPrice || Number(ogProd.price || 0)),
        "availability": Number(ogProd.stock) > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
        "shippingDetails": {
          "@type": "OfferShippingDetails",
          "shippingRate": { "@type": "MonetaryAmount", "value": "70", "currency": "BDT" },
          "shippingDestination": { "@type": "DefinedRegion", "addressCountry": "BD" },
          "deliveryTime": {
            "@type": "ShippingDeliveryTime",
            "handlingTime": { "@type": "QuantitativeValue", "minValue": 0, "maxValue": 1, "unitCode": "DAY" },
            "transitTime": { "@type": "QuantitativeValue", "minValue": 1, "maxValue": 5, "unitCode": "DAY" }
          }
        },
        "hasMerchantReturnPolicy": {
          "@type": "MerchantReturnPolicy",
          "applicableCountry": "BD",
          "returnPolicyCategory": "https://schema.org/MerchantReturnFiniteReturnWindow",
          "merchantReturnDays": 7,
          "returnMethod": "https://schema.org/ReturnByMail",
          "returnFees": "https://schema.org/FreeReturn"
        }
      }
    };
    if (allRevs.length > 0) {
      const avg = (allRevs.reduce((s, x) => s + (Number(x.rating) || 5), 0) / allRevs.length).toFixed(1);
      pNode.aggregateRating = { "@type": "AggregateRating", "ratingValue": avg, "reviewCount": String(allRevs.length) };
      pNode.review = allRevs.slice(0, 10).map(r => ({
        "@type": "Review",
        "author": { "@type": "Person", "name": String(r.name || "Verified Customer") },
        "datePublished": String(r.createdAt || "").slice(0, 10),
        "reviewBody": String(r.comment || ""),
        "reviewRating": { "@type": "Rating", "ratingValue": String(Math.min(5, Math.max(1, Number(r.rating) || 5))), "bestRating": "5", "worstRating": "1" }
      }));
    }
    schemaGraph["@graph"].push(pNode);
    schemaGraph["@graph"].push({
      "@type": "BreadcrumbList",
      "itemListElement": [
        { "@type": "ListItem", "position": 1, "name": "Home", "item": `${siteOrigin}/` },
        { "@type": "ListItem", "position": 2, "name": ogProd.category || "Skincare", "item": `${siteOrigin}/#shop` },
        { "@type": "ListItem", "position": 3, "name": ogProd.name, "item": seoUrl }
      ]
    });
  } else if (seoBrand) {
    schemaGraph["@graph"].push({
      "@type": "BreadcrumbList",
      "itemListElement": [
        { "@type": "ListItem", "position": 1, "name": "Home", "item": `${siteOrigin}/` },
        { "@type": "ListItem", "position": 2, "name": seoBrand, "item": seoUrl }
      ]
    });
  } else if (seoCategory) {
    schemaGraph["@graph"].push({
      "@type": "BreadcrumbList",
      "itemListElement": [
        { "@type": "ListItem", "position": 1, "name": "Home", "item": `${siteOrigin}/` },
        { "@type": "ListItem", "position": 2, "name": seoCategory, "item": seoUrl }
      ]
    });
  }

  const seoMetaHtml = [
    `<meta name="description" content="${escAttr(seoDesc)}" />`,
    `<meta name="keywords" content="${escAttr(seoKw)}" />`,
    `<meta name="robots" content="index, follow" />`,
    `<link rel="canonical" href="${escAttr(seoUrl)}" />`,
    `<meta property="og:type" content="${escAttr(seoOgType)}" />`,
    `<meta property="og:site_name" content="Aureva" />`,
    `<meta property="og:title" content="${escAttr(seoTitle)}" />`,
    `<meta property="og:description" content="${escAttr(seoDesc)}" />`,
    `<meta property="og:url" content="${escAttr(seoUrl)}" />`,
    `<meta property="og:image" content="${escAttr(seoOgImg)}" />`,
    seoOgImg.startsWith("https://") ? `<meta property="og:image:secure_url" content="${escAttr(seoOgImg)}" />` : "",
    ogProdPrice ? `<meta property="product:price:amount" content="${escAttr(ogProdPrice)}" />` : "",
    ogProdPrice ? `<meta property="product:price:currency" content="BDT" />` : "",
    ogProd ? `<meta property="product:availability" content="${Number(ogProd.stock) > 0 ? "in stock" : "out of stock"}" />` : "",
    ogProd ? `<meta property="product:retailer_item_id" content="${escAttr(ogProd.id)}" />` : "",
    ogProd && ogProd.brand ? `<meta property="product:brand" content="${escAttr(ogProd.brand)}" />` : "",
    ogProd ? `<meta property="product:condition" content="new" />` : "",
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escAttr(seoTitle)}" />`,
    `<meta name="twitter:description" content="${escAttr(seoDesc)}" />`,
    `<meta name="twitter:image" content="${escAttr(seoOgImg)}" />`,
    gscCode ? `<meta name="google-site-verification" content="${escAttr(gscCode)}" />` : "",
    (() => {
      const fbRaw = String(cfg.facebookDomainVerification || getSettings().FB_DOMAIN_VERIFICATION || "").trim();
      if (!fbRaw) return "";
      const m = fbRaw.match(/content\s*=\s*["']([^"']+)["']/i);
      const fbCode = (m ? m[1] : fbRaw).trim();
      return fbCode ? `<meta name="facebook-domain-verification" content="${escAttr(fbCode)}" />` : "";
    })(),
    `<script type="application/ld+json">${safeJsonForHtml(schemaGraph)}</script>`
  ].filter(Boolean).join("\n  ");

  renderedTpl = renderedTpl.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escAttr(seoTitle)}</title>`);
  const waNum = String(getSettings().WA_BOT_NUMBER || getSettings().FOLLOWUP_WHATSAPP || cfg.whatsappNumber || "").trim();
  const waAppMode = String(getSettings().WA_APP_MODE || cfg.whatsappAppMode || "ask").trim();
  const waFloatingMsg = String(getSettings().WA_FLOATING_MSG || "আসসালামু আলাইকুম! আমি Aureva Skincare-এর প্রোডাক্ট সম্পর্কে জানতে চাই।").trim();
  const ssrProdBoot = ogProd ? `<style id="ssrProductBootStyle">html.ssr-product-boot #homeCatalogSections{display:none!important;}</style><script>document.documentElement.classList.add('ssr-product-boot');setTimeout(function(){document.documentElement.classList.remove('ssr-product-boot');},4000);</script>` : "";
  const bootScript = `${seoMetaHtml}\n${gaScript}${ssrProdBoot}<script>window.__INITIAL_SITE_CONFIG__=${safeJsonForHtml(slimSiteConfigForStorefront(cfg))};window.__INITIAL_PRODUCTS__=${safeJsonForHtml(slimProductsForStorefront(products))};window.__INITIAL_PRODUCT_ID__=${safeJsonForHtml(ogProd ? String(ogProd.id) : "")};window.__INITIAL_BRAND__=${safeJsonForHtml(seoBrand)};window.__INITIAL_CATEGORY__=${safeJsonForHtml(seoCategory)};window.__INITIAL_PIXEL_ID__=${safeJsonForHtml(fbPixelId)};window.__AUREVA_WHATSAPP__=${safeJsonForHtml(waNum)};window.__WA_APP_MODE__=${safeJsonForHtml(waAppMode)};window.__WA_FLOATING_MSG__=${safeJsonForHtml(waFloatingMsg)};window.__INITIAL_PUBLIC_COUPONS__=${safeJsonForHtml(getPublicCouponsList())};window.__INITIAL_DISCOUNT_RULES__=${safeJsonForHtml(getDiscountRules())};</script>`;
  const out = renderedTpl.includes("</head>") ? renderedTpl.replace("</head>", bootScript + "\n</head>") : bootScript + renderedTpl;
  res.type("html").send(out);
});

app.get(/^\/(google[a-z0-9]+\.html)$/i, (req, res, next) => {
  const fname = req.params[0];
  const cfg = readJson(SITE_CONFIG_FILE, {});
  const gsc = String(cfg.googleSiteVerification || "").trim();
  if (gsc && gsc.includes(fname)) {
    return res.type("text/html").send(`google-site-verification: ${fname}`);
  }
  return next();
});


app.get(["/privacy-policy", "/privacy"], (req, res) => {
  res.type("html").send(`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>Privacy Policy — Aureva Skincare</title><style>body{font-family:system-ui,-apple-system,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;line-height:1.7;color:#1F1D1A;background:#FCF9F5}h1{font-size:28px;margin-bottom:8px}h2{font-size:18px;margin-top:24px}</style></head><body><h1>Privacy Policy — Aureva Skincare Bangladesh</h1><p>Last updated: December 2026</p><p>Aureva Skincare ("we", "our", "us") respects your privacy and is committed to protecting your personal information when you visit <strong>aurevaskincarebd.com</strong> or communicate with us via WhatsApp.</p><h2>1. Information We Collect</h2><p>We collect your name, phone number, delivery address, order details, and skincare consultation messages solely to process orders, arrange courier delivery, and provide personalized skincare advice.</p><h2>2. WhatsApp &amp; Automated Support</h2><p>Messages sent to our official WhatsApp Business number may be processed to provide automated skincare recommendations and order updates. We never sell or share your phone number with third-party marketers.</p><h2>3. Data Deletion &amp; Contact</h2><p>To request deletion of your data, email us or message us at <strong>https://www.aurevaskincarebd.com</strong>.</p></body></html>`);
});


const DEFAULT_GUIDES = [
  {
    "slug": "authentic-vs-fake-cosrx-bangladesh-guide",
    "title": "আসল ও নকল COSRX চেনার সহজ উপায় (Bangladesh Guide)",
    "metaTitle": "আসল ও নকল COSRX চেনার উপায় | Authentic K-Beauty Guide BD",
    "metaDescription": "বাংলাদেশে আসল ও নকল COSRX প্রোডাক্ট চেনার ৬টি সহজ উপায়—ব্যাচ কোড, বারকোড, প্যাকেজিং প্রিন্ট, টেক্সচার ও মেয়াদ যাচাই করার সম্পূর্ণ গাইড।",
    "category": "Authenticity Guide",
    "readTime": "4 min read",
    "summary": "অনলাইনে COSRX কেনার আগে ব্যাচ কোড, বারকোড, বোতলের প্রিন্ট ও টেক্সচার দেখে কীভাবে ১০০% আসল প্রোডাক্ট চিনবেন।",
    "productIds": [
      "COSRX-AS96MPE-100ML",
      "COSRX-LPGMG-150ML",
      "COSRX-AS92C-100GM"
    ],
    "contentHtml": "<p>বাংলাদেশে <strong>COSRX</strong> এখন সবচেয়ে জনপ্রিয় কোরিয়ান স্কিনকেয়ার ব্র্যান্ডগুলোর একটি—আর সেই জনপ্রিয়তার কারণে বাজারে নকল (fake/first copy) প্রোডাক্টও বেড়ে গেছে। ভুল প্রোডাক্ট ত্বকে ব্যবহার করলে র‍্যাশ, ব্রণ বা অ্যালার্জি হতে পারে। তাই অর্ডার করা বা পার্সেল রিসিভ করার পর নিচের ৬টি বিষয় অবশ্যই মিলিয়ে নেবেন:</p><h2>১. Batch Code ও Expiry Date (সবচেয়ে জরুরি)</h2><p>আসল COSRX বক্স ও বোতলের নিচে স্পষ্টভাবে <strong>EXP তারিখ ও ব্যাচ কোড</strong> এমবস/প্রিন্ট করা থাকে—দুটোতেই একই কোড থাকে। কোডটি ঝাপসা বা হাতে ঘষলেই উঠে গেলে সাবধান হন।</p><h2>২. প্যাকেজিং ও ফন্ট কোয়ালিটি</h2><p>আসল বক্সের কাগজ মোটা, ম্যাট ফিনিশের এবং লেখাগুলো একদম শার্প থাকে। নকল বক্সে প্রায়ই বানান ভুল, হালকা বা অতিরিক্ত চকচকে প্রিন্ট দেখা যায়।</p><h2>৩. Barcode (880 দিয়ে শুরু)</h2><p>দক্ষিণ কোরিয়ায় তৈরি আসল প্রোডাক্টের বারকোড সাধারণত <strong>880</strong> দিয়ে শুরু হয়। তবে শুধু বারকোড নয়—পাশাপাশি ব্যাচ কোড, সিল ও বিশ্বস্ত শপ দেখে নেওয়া জরুরি।</p><h2>৪. টেক্সচার ও গন্ধ</h2><p>যেমন <strong>COSRX Advanced Snail 96 Mucin Power Essence</strong> একদম স্ট্রেচি/হালকা জেল টেক্সচারের ও প্রায় গন্ধহীন। খুব পানির মতো পাতলা বা তীব্র পারফিউমের গন্ধ থাকলে সেটি সন্দেহজনক।</p><h2>৫. অতিরিক্ত কম দাম থেকে সতর্ক থাকুন</h2><p>আসল কোরিয়ান প্রোডাক্টের ইমপোর্ট খরচ, শিপমেন্ট ও ট্যাক্স থাকে। বাজারদরের অর্ধেক দামে কেউ দিলে সেটি নকল হওয়ার সম্ভাবনাই বেশি।</p><p>আমাদের পুরো <a href=\"/brand/cosrx\">COSRX Bangladesh কালেকশন</a> দেখুন—Aureva Skincare-এর প্রতিটি প্রোডাক্ট ১০০% অথেনটিক, ব্যাচ কোড ও এক্সপায়ারি ডেট দেখে রিসিভ করার সুবিধা সহ।</p>",
    "faqs": [
      {
        "q": "আসল COSRX-এর বারকোড কত দিয়ে শুরু হয়?",
        "a": "দক্ষিণ কোরিয়ায় তৈরি আসল COSRX প্রোডাক্টের বারকোড সাধারণত 880 দিয়ে শুরু হয়।"
      },
      {
        "q": "Aureva থেকে কিনলে কীভাবে আসল কি না যাচাই করব?",
        "a": "পার্সেল রিসিভ করার সময় বক্স ও বোতলের ব্যাচ কোড, বারকোড ও এক্সপায়ারি ডেট সরাসরি মিলিয়ে নিতে পারবেন।"
      }
    ],
    "publishedAt": "2026-12-27T14:50:00.000Z",
    "updatedAt": "2026-12-27T14:50:00.000Z"
  },
  {
    "slug": "best-korean-sunscreen-oily-skin-bangladesh",
    "title": "বাংলাদেশের আবহাওয়ায় Oily Skin-এর জন্য সেরা কোরিয়ান সানস্ক্রিন",
    "metaTitle": "Oily Skin-এর জন্য সেরা কোরিয়ান সানস্ক্রিন (Bangladesh) | Aureva",
    "metaDescription": "বাংলাদেশের গরম ও আর্দ্র আবহাওয়ায় অয়েলি ও ব্রণ-প্রবণ ত্বকের জন্য চিটচিটে না হওয়া এবং হোয়াইট কাস্ট ছাড়া সেরা কোরিয়ান সানস্ক্রিন কোনগুলো?",
    "category": "Sunscreen Guide",
    "readTime": "4 min read",
    "summary": "গরম ও ঘামের দিনে হোয়াইট কাস্ট বা চিটচিটে ভাব ছাড়া অয়েলি ত্বকের জন্য সেরা দুটি কোরিয়ান সানস্ক্রিন তুলনা।",
    "productIds": [
      "BOJ-RSAFRB-50ML",
      "SK1004-MCHCWF-50ML",
      "SK1004-MCHCWF-15ML"
    ],
    "contentHtml": "<p>বাংলাদেশের গরম ও আর্দ্র আবহাওয়ায় অয়েলি ত্বকের জন্য সঠিক সানস্ক্রিন বেছে নেওয়া কঠিন। ভারী সানস্ক্রিন দিলে মুখ ঘেমে যায়, চিটচিটে লাগে এবং অনেক সময় ব্রণও বেড়ে যায়। এজন্য দরকার <strong>হালকা জেল/সিরাম টেক্সচারের, হোয়াইট কাস্ট ছাড়া SPF 50+ PA++++</strong> সানস্ক্রিন।</p><h2>১. Beauty of Joseon Relief Sun Aqua-fresh</h2><p>রাইস ওয়াটার ও প্যান্থেনল সমৃদ্ধ এই সানস্ক্রিনটি খুব দ্রুত ত্বকে মিশে যায়, কোনো চিটচিটে ভাব বা সাদা দাগ রাখে না। দৈনন্দিন অফিস বা ভার্সিটির জন্য দারুণ পছন্দ।</p><h2>২. SKIN1004 Centella Hyalu-Cica Water-Fit Sun Serum</h2><p>সেনটেলা ও হায়ালুরোনিক অ্যাসিড থাকায় এটি সেনসিটিভ ও অ্যাকনে-প্রোন অয়েলি ত্বককে ঠান্ডা ও আরামদায়ক রাখে। হালকা ময়েশ্চারাইজারের মতোই আরামদায়ক ফিনিশ দেয়। প্রথমবার ট্রাই করতে চাইলে এর <strong>Mini সাইজ</strong> দিয়েও শুরু করতে পারেন।</p><h2>সানস্ক্রিন ব্যবহারের সঠিক নিয়ম</h2><ul><li>বাইরে যাওয়ার ১৫–২০ মিনিট আগে <strong>দুই আঙুল পরিমাণ</strong> মুখে ও গলায় লাগান।</li><li>টানা রোদে থাকলে প্রতি ২–৩ ঘণ্টা পরপর রি-অ্যাপ্লাই করুন।</li><li>রাতে ঘরে ফিরে জেন্টল ক্লিনজার বা ক্লিনজিং অয়েল দিয়ে ভালোভাবে মুখ ধুয়ে নিন।</li></ul><p>আরও অপশন দেখতে আমাদের <a href=\"/category/sunscreen\">Korean Sunscreen কালেকশন</a> ঘুরে দেখুন।</p>",
    "faqs": [
      {
        "q": "অয়েলি ত্বকে কি প্রতিদিন সানস্ক্রিন দেওয়া দরকার?",
        "a": "হ্যাঁ, মেঘলা দিনে বা ঘরের ভেতর জানালার পাশে থাকলেও UV রশ্মি ত্বকে পৌঁছায়, তাই প্রতিদিন SPF 50+ সানস্ক্রিন ব্যবহার করা উচিত।"
      },
      {
        "q": "সানস্ক্রিন দিলে কি মুখ কালো হয়ে যায়?",
        "a": "হালকা জেল-বেসড কোরিয়ান সানস্ক্রিন (যেমন Aqua-fresh বা Hyalu-Cica) হোয়াইট কাস্ট বা অক্সিডাইজ করে না।"
      }
    ],
    "publishedAt": "2026-12-27T14:50:00.000Z",
    "updatedAt": "2026-12-27T14:50:00.000Z"
  },
  {
    "slug": "cosrx-snail-mucin-96-how-to-use-bangla",
    "title": "COSRX Snail Mucin 96 ব্যবহারের সঠিক নিয়ম ও উপকারিতা",
    "metaTitle": "COSRX Snail Mucin 96 ব্যবহারের নিয়ম ও উপকারিতা | Aureva BD",
    "metaDescription": "COSRX Advanced Snail 96 Mucin Power Essence কীভাবে, কখন ও কোন ত্বকে ব্যবহার করবেন—সম্পূর্ণ বাংলা গাইড ও সাধারণ ভুল।",
    "category": "Product Guide",
    "readTime": "3 min read",
    "summary": "হালকা ভেজা ত্বকে কখন ও কীভাবে Snail Mucin 96 ব্যবহার করলে সবচেয়ে ভালো গ্লো ও হাইড্রেশন পাবেন।",
    "productIds": [
      "COSRX-AS96MPE-100ML",
      "COSRX-AS92C-100GM",
      "COSRX-LPGMG-150ML"
    ],
    "contentHtml": "<p><strong>COSRX Advanced Snail 96 Mucin Power Essence</strong> বর্তমানে বাংলাদেশের অন্যতম জনপ্রিয় হাইড্রেটিং এসেন্স। এটি ত্বককে গভীরভাবে হাইড্রেট করে, ড্যামেজড স্কিন ব্যারিয়ার রিপেয়ার করে এবং নিয়মিত ব্যবহারে ন্যাচারাল গ্লাস-স্কিন গ্লো আনে।</p><h2>সঠিক ব্যবহারের ধাপ (Step-by-Step)</h2><ol><li><strong>ক্লিনজিং:</strong> প্রথমে মৃদু ক্লিনজার (যেমন <a href=\"/brand/cosrx\">COSRX Low pH Good Morning Gel Cleanser</a>) দিয়ে মুখ ধুয়ে নিন।</li><li><strong>হালকা ভেজা ত্বক:</strong> মুখ একদম শুকিয়ে ফেলবেন না—হালকা ভেজা থাকা অবস্থায় (বা টোনারের পর) <strong>১–২ পাম্প</strong> হাতে নিন।</li><li><strong>ড্যাব করে লাগান:</strong> ঘষাঘষি না করে আলতোভাবে পুরো মুখে চেপে চেপে (pat করে) লাগান।</li><li><strong>ময়েশ্চারাইজার দিয়ে লক করুন:</strong> এসেন্সটি শুষে নেওয়ার পর ময়েশ্চারাইজার (যেমন <strong>Snail 92 Cream</strong>) দিন।</li></ol><h2>যে ভুলটি করবেন না</h2><p>একদম শুষ্ক ত্বকে লাগালে এটি একটু আঠালো মনে হতে পারে এবং শুষে নিতে সময় নেয়। এছাড়া দিনে ব্যবহার করলে শেষে অবশ্যই সানস্ক্রিন দিতে হবে।</p><p>বিস্তারিত দাম ও স্টক দেখতে আমাদের <a href=\"/category/serum\">Serum & Essence কালেকশন</a> দেখুন।</p>",
    "faqs": [
      {
        "q": "Snail Mucin 96 কি অয়েলি স্কিনের জন্য ভালো?",
        "a": "হ্যাঁ, এটি অয়েল-ফ্রি ও হালকা হওয়ায় অয়েলি, ড্রাই, কম্বিনেশন—সব ধরনের ত্বকেই ভালো কাজ করে।"
      },
      {
        "q": "কতদিনে রেজাল্ট বোঝা যায়?",
        "a": "হাইড্রেশন ও সফটনেস প্রথম সপ্তাহেই বোঝা যায়; দাগ ও টেক্সচারের উন্নতি দেখতে নিয়মিত ৪–৬ সপ্তাহ সময় লাগে।"
      }
    ],
    "publishedAt": "2026-12-27T14:50:00.000Z",
    "updatedAt": "2026-12-27T14:50:00.000Z"
  },
  {
    "slug": "beginner-3-step-korean-skincare-routine-bd",
    "title": "নতুনদের জন্য ৩-স্টেপ কোরিয়ান স্কিনকেয়ার রুটিন (সাশ্রয়ী বাজেটে)",
    "metaTitle": "নতুনদের জন্য ৩-স্টেপ কোরিয়ান স্কিনকেয়ার রুটিন | Aureva Bangladesh",
    "metaDescription": "১০-স্টেপের ঝামেলা ছাড়াই মাত্র ৩টি ধাপে (Cleanser + Serum/Treatment + Moisturizer/Sunscreen) সহজ ও কার্যকর কোরিয়ান স্কিনকেয়ার রুটিন।",
    "category": "Routine Guide",
    "readTime": "4 min read",
    "summary": "নতুন শুরু করতে চাইলে একসাথে অনেক প্রোডাক্ট না কিনে মাত্র ৩টি মূল ধাপে কীভাবে সুস্থ ও উজ্জ্বল ত্বক পাবেন।",
    "productIds": [
      "COSRX-LPGMG-150ML",
      "COSRX-AS96MPE-100ML",
      "BOJ-RSAFRB-50ML"
    ],
    "contentHtml": "<p>কোরিয়ান স্কিনকেয়ার মানেই যে ১০টি প্রোডাক্ট লাগাতে হবে, তা একদমই নয়। নতুনদের জন্য <strong>মাত্র ৩টি সঠিক প্রোডাক্ট</strong> নিয়মিত ব্যবহার করাই সবচেয়ে কার্যকর ও সাশ্রয়ী:</p><h2>ধাপ ১: Cleanse (মুখ পরিষ্কার করা)</h2><p>দিনে দুইবার (সকাল ও রাতে) একটি মৃদু Low-pH ক্লিনজার দিয়ে মুখ ধুয়ে নিন—যেমন <a href=\"/category/cleanser\">COSRX Low pH Good Morning Gel Cleanser</a>। এটি ত্বক অতিরিক্ত শুষ্ক না করেই ময়লা ও অতিরিক্ত তেল দূর করে।</p><h2>ধাপ ২: Treat (হাইড্রেশন বা সমস্যা সমাধান)</h2><p>ত্বকের ধরন অনুযায়ী একটি ভালো সিরাম বা এসেন্স বেছে নিন:</p><ul><li>হাইড্রেশন ও গ্লোর জন্য: <strong>COSRX Snail 96 Mucin Essence</strong></li><li>ব্রণের দাগ ও উজ্জ্বলতার জন্য: <strong>ANUA Niacinamide 10% + TXA 4% Serum</strong></li></ul><h2>ধাপ ৩: Protect & Moisturize</h2><p>সকালে অবশ্যই SPF 50+ সানস্ক্রিন (যেমন <strong>Beauty of Joseon Aqua-fresh</strong> বা <strong>SKIN1004 Sun Serum</strong>) লাগান, আর রাতে একটি আরামদায়ক ময়েশ্চারাইজার ক্রিম ব্যবহার করুন।</p><p><strong>টিপস:</strong> Aureva ওয়েবসাইটে ৩টি ধাপের প্রোডাক্ট একসাথে নিলে <strong>৩-স্টেপ রুটিন বান্ডেল ডিসকাউন্ট</strong> পাওয়া যায়—হোমপেজের <em>Build Your 3-Step Routine</em> সেকশন থেকে নিজের রুটিন বানিয়ে নিতে পারেন।</p>",
    "faqs": [
      {
        "q": "নতুনদের কি শুরুতেই অ্যাসিড বা রেটিনল ব্যবহার করা উচিত?",
        "a": "না, প্রথম ১ মাস বেসিক ৩-স্টেপ রুটিনে ত্বককে অভ্যস্ত করে তারপর ধীরে ধীরে অ্যাক্টিভ ইনগ্রিডিয়েন্ট যোগ করা নিরাপদ।"
      },
      {
        "q": "৩-স্টেপ রুটিন বান্ডেলে কি ডিসকাউন্ট আছে?",
        "a": "হ্যাঁ, Aureva ওয়েবসাইটে ৩টি আলাদা স্টেপের প্রোডাক্ট একসাথে কার্টে নিলে অটোমেটিক রুটিন কম্বো ডিসকাউন্ট পাওয়া যায়।"
      }
    ],
    "publishedAt": "2026-12-27T14:50:00.000Z",
    "updatedAt": "2026-12-27T14:50:00.000Z"
  },
  {
    "slug": "best-serum-for-acne-dark-spots-bangladesh",
    "title": "ব্রণ ও ব্রণের দাগ কমাতে কোন কোরিয়ান সিরাম ভালো?",
    "metaTitle": "ব্রণ ও দাগ কমানোর সেরা কোরিয়ান সিরাম | Aureva Skincare BD",
    "metaDescription": "ব্রণের লালচে ভাব, কালো দাগ (PIH) ও অসম ত্বকের উজ্জ্বলতা ফিরিয়ে আনতে ANUA Niacinamide, Azelaic Acid ও SKIN1004 Ampoule-এর সঠিক তুলনা।",
    "category": "Concern Guide",
    "readTime": "4 min read",
    "summary": "লালচে ব্রণ নাকি পুরনো কালো দাগ—আপনার ত্বকের আসল সমস্যা অনুযায়ী সঠিক কোরিয়ান সিরাম বেছে নেওয়ার সহজ গাইড।",
    "productIds": [
      "AUR-ANU-023",
      "ANUA-AA10HRS-10ML",
      "SK1004-MCTBCA-30ML"
    ],
    "contentHtml": "<p>ব্রণ কমে যাওয়ার পর কালো বা লালচে দাগ যাওয়া খুব সাধারণ সমস্যা। তবে সব দাগ এক ধরনের নয়—দাগের ধরন অনুযায়ী সিরাম বেছে নিলে ফল দ্রুত পাওয়া যায়:</p><h2>১. পুরনো কালো দাগ ও ডালনেস → ANUA Niacinamide 10% + TXA 4% Serum</h2><p>এতে ১০% নায়াসিনামাইড ও ৪% ট্রানেক্সামিক অ্যাসিড রয়েছে, যা মেলানিন জমে তৈরি হওয়া কালো দাগ (hyperpigmentation) হালকা করতে ও ত্বকের উজ্জ্বলতা বাড়াতে খুব কার্যকর।</p><h2>২. লালচে ব্রণ ও সেনসিটিভ ত্বক → ANUA Azelaic Acid 10 Hyaluron Redness Serum</h2><p>লালচে ভাব, সক্রিয় ব্রণ ও সংবেদনশীল ত্বকের জন্য অ্যাজেলেইক অ্যাসিড দারুণ কাজ করে। এটি ত্বককে শান্ত রাখে এবং লোমকূপ পরিষ্কার রাখতে সাহায্য করে।</p><h2>৩. হালকা ব্রাইটনিং ও নতুনদের জন্য → SKIN1004 Tone Brightening Capsule Ampoule</h2><p>আপনার ত্বক যদি খুব সেনসিটিভ হয় বা প্রথমবার ব্রাইটনিং সিরাম ব্যবহার করেন, তবে এই জেন্টল অ্যাম্পুলটি দারুণ নিরাপদ শুরু।</p><p><strong>মনে রাখবেন:</strong> যেকোনো সিরামের সাথে সকালে অবশ্যই <a href=\"/category/sunscreen\">সানস্ক্রিন</a> ব্যবহার করতে হবে, নতুবা রোদে দাগ আরও গাঢ় হতে পারে। সব সিরাম একসাথে দেখুন আমাদের <a href=\"/category/serum\">Serum কালেকশনে</a>।</p>",
    "faqs": [
      {
        "q": "Niacinamide 10% + TXA 4% কি দিনে ব্যবহার করা যায়?",
        "a": "হ্যাঁ, দিনে ও রাতে ব্যবহার করা যায়; তবে দিনে ব্যবহার করলে শেষে অবশ্যই SPF 50+ সানস্ক্রিন দিতে হবে।"
      },
      {
        "q": "ব্রণের দাগ কমাতে কতদিন সময় লাগে?",
        "a": "নিয়মিত ব্যবহার ও প্রতিদিন সানস্ক্রিন দিলে সাধারণত ৪–৮ সপ্তাহের মধ্যে দাগের স্পষ্ট উন্নতি বোঝা যায়।"
      }
    ],
    "publishedAt": "2026-12-27T14:50:00.000Z",
    "updatedAt": "2026-12-27T14:50:00.000Z"
  },
  {
    "slug": "skin1004-vs-beauty-of-joseon-sunscreen-comparison",
    "title": "SKIN1004 নাকি Beauty of Joseon সানস্ক্রিন—আপনার জন্য কোনটি?",
    "metaTitle": "SKIN1004 vs Beauty of Joseon Sunscreen (Bangladesh) | Aureva",
    "metaDescription": "বাংলাদেশের আবহাওয়ায় SKIN1004 Hyalu-Cica Water-Fit Sun Serum এবং Beauty of Joseon Relief Sun Aqua-fresh-এর মধ্যে কোনটি আপনার ত্বকের জন্য সেরা?",
    "category": "Comparison",
    "readTime": "3 min read",
    "summary": "দুটোই বেস্টসেলার কোরিয়ান সানস্ক্রিন—টেক্সচার, ফিনিশ ও ত্বকের ধরন অনুযায়ী সহজ তুলনা।",
    "productIds": [
      "SK1004-MCHCWF-50ML",
      "BOJ-RSAFRB-50ML",
      "SK1004-MCHCWF-15ML"
    ],
    "contentHtml": "<p>কাস্টমারদের সবচেয়ে বেশি জিজ্ঞাসিত প্রশ্নগুলোর একটি হলো: <strong>SKIN1004</strong> নাকি <strong>Beauty of Joseon</strong>—কোন সানস্ক্রিনটি নেব? দুটোই হালকা, SPF 50+ PA++++ এবং হোয়াইট কাস্ট ছাড়া; তবে ছোট কিছু পার্থক্য আছে:</p><h2>SKIN1004 Centella Hyalu-Cica Water-Fit Sun Serum</h2><ul><li><strong>টেক্সচার:</strong> একদম পাতলা সিরাম-লোশনের মতো।</li><li><strong>ফিনিশ:</strong> সফট, ডিউই (হালকা ন্যাচারাল গ্লো)।</li><li><strong>কার জন্য সেরা:</strong> সেনসিটিভ, লালচে, ডিহাইড্রেটেড ও নরমাল থেকে কম্বিনেশন ত্বক।</li></ul><h2>Beauty of Joseon Relief Sun Aqua-fresh</h2><ul><li><strong>টেক্সচার:</strong> ফ্রেশ ওয়াটারি জেল-ক্রিম।</li><li><strong>ফিনিশ:</strong> তুলনামূলক বেশি হালকা ও কম-চকচকে (ন্যাচারাল-ম্যাট)।</li><li><strong>কার জন্য সেরা:</strong> বেশি অয়েলি, গরমে ঘেমে যাওয়া ও কম্বিনেশন ত্বক।</li></ul><p>দুটোই ১০০% অথেনটিক অবস্থায় পাবেন আমাদের <a href=\"/brand/skin1004\">SKIN1004</a> এবং <a href=\"/brand/beauty-of-joseon\">Beauty of Joseon</a> কালেকশনে।</p>",
    "faqs": [
      {
        "q": "খুব অয়েলি ও ঘেমে যাওয়া ত্বকের জন্য কোনটি বেশি ভালো?",
        "a": "অতিরিক্ত অয়েলি ও গরম আবহাওয়ার জন্য Beauty of Joseon Aqua-fresh সাধারণত আরও হালকা অনুভূতি দেয়।"
      },
      {
        "q": "প্রথমবার ট্রাই করতে ছোট সাইজ আছে কি?",
        "a": "হ্যাঁ, SKIN1004 Hyalu-Cica Sun Serum-এর Mini (15ml) সাইজ রয়েছে, যা দিয়ে সহজেই ট্রাই করে নিতে পারবেন।"
      }
    ],
    "publishedAt": "2026-12-27T14:50:00.000Z",
    "updatedAt": "2026-12-27T14:50:00.000Z"
  }
];

function getGuides() {
  const list = readJson(GUIDES_FILE, []);
  if (Array.isArray(list) && list.length > 0) return list;
  try { writeJson(GUIDES_FILE, DEFAULT_GUIDES); } catch {}
  return DEFAULT_GUIDES;
}

function renderGuidesShell(origin, meta, bodyHtml, schemaObj) {
  const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const schemaTag = schemaObj ? `<script type="application/ld+json">${JSON.stringify(schemaObj).replace(/</g, "\\u003c")}</script>` : "";
  return `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${esc(meta.title)}</title>
  <meta name="description" content="${esc(meta.description)}" />
  <meta name="robots" content="index, follow" />
  <link rel="canonical" href="${esc(meta.url)}" />
  <meta property="og:type" content="${esc(meta.ogType || "article")}" />
  <meta property="og:site_name" content="Aureva" />
  <meta property="og:title" content="${esc(meta.title)}" />
  <meta property="og:description" content="${esc(meta.description)}" />
  <meta property="og:url" content="${esc(meta.url)}" />
  ${meta.image ? `<meta property="og:image" content="${esc(meta.image)}" />` : ""}
  <link rel="icon" type="image/png" href="/favicon.png" />
  ${schemaTag}
  <style>
    *{box-sizing:border-box}
    body{margin:0;font-family:system-ui,-apple-system,"Noto Sans Bengali",sans-serif;background:#FCF9F5;color:#1F1D1A;line-height:1.75}
    a{color:#8C7355;text-decoration:none}
    a:hover{text-decoration:underline}
    .topbar{background:#1F1D1A;color:#FAF7F2;padding:14px 20px;display:flex;align-items:center;justify-content:space-between;gap:12px}
    .brand{font-weight:800;letter-spacing:.12em;color:#FAF7F2;font-size:15px}
    .navlinks{display:flex;gap:14px;font-size:13px}
    .navlinks a{color:#E6DEC8}
    .wrap{max-width:860px;margin:0 auto;padding:28px 18px 60px}
    .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px;margin-top:20px}
    .card{background:#fff;border:1px solid #E6DEC8;border-radius:16px;padding:18px;display:flex;flex-direction:column;gap:8px}
    .badge{display:inline-block;background:#EFE8DB;color:#5D4A35;font-size:11px;font-weight:700;padding:3px 10px;border-radius:999px;width:fit-content}
    h1{font-size:28px;line-height:1.3;margin:8px 0 12px}
    h2{font-size:20px;margin:24px 0 8px;color:#1F1D1A}
    .article{background:#fff;border:1px solid #E6DEC8;border-radius:18px;padding:24px;margin-top:14px}
    .article ul,.article ol{padding-left:22px}
    .article img{max-width:100%;height:auto;border-radius:12px;margin:12px 0;display:block}
    .prod-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px;margin-top:14px}
    .prod-card{background:#fff;border:1px solid #E6DEC8;border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:6px}
    .prod-card img{width:100%;height:160px;object-fit:cover;border-radius:10px;background:#FAF7F2}
    .btn{display:inline-block;background:#1F1D1A;color:#FAF7F2;padding:9px 16px;border-radius:999px;font-size:13px;font-weight:600;text-align:center}
    .btn:hover{background:#3A332C;text-decoration:none}
    .faq{background:#FAF7F2;border:1px solid #E6DEC8;border-radius:12px;padding:12px 14px;margin-top:8px}
    .footer{text-align:center;color:#645E56;font-size:12px;padding:28px 16px;border-top:1px solid #E6DEC8;margin-top:32px}
  </style>
</head>
<body>
  <header class="topbar">
    <a class="brand" href="/">AUREVA SKINCARE</a>
    <nav class="navlinks">
      <a href="/">Shop</a>
      <a href="/guides">Guides</a>
      <a href="/category/sunscreen">Sunscreen</a>
      <a href="/brand/cosrx">COSRX</a>
    </nav>
  </header>
  <main class="wrap">${bodyHtml}</main>
  <footer class="footer">© ${new Date().getFullYear()} Aureva Skincare Bangladesh · 100% Authentic Korean Skincare · <a href="/">হোমপেজ</a> · <a href="/guides">সব গাইড</a></footer>
</body>
</html>`;
}

app.get("/guides", (req, res) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  const origin = (req.headers["x-forwarded-proto"] ? `${req.headers["x-forwarded-proto"].split(",")[0]}://${req.get("host")}` : (BASE_URL || "https://www.aurevaskincarebd.com")).replace(/\/+$/, "");
  const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const guides = getGuides();
  const cards = guides.map(g => `
    <article class="card">
      ${g.coverImage ? `<a href="/guides/${encodeURIComponent(g.slug)}"><img src="${esc(g.coverImage)}" alt="${esc(g.title)}" loading="lazy" style="width:100%;height:150px;object-fit:cover;border-radius:12px;margin-bottom:4px;background:#FAF7F2" /></a>` : ""}
      <span class="badge">${esc(g.category || "Skincare Guide")}</span>
      <h2 style="font-size:17px;margin:2px 0"><a href="/guides/${encodeURIComponent(g.slug)}" style="color:#1F1D1A">${esc(g.title)}</a></h2>
      <p style="margin:0;font-size:13px;color:#524C45;flex:1">${esc(g.summary || g.metaDescription || "")}</p>
      <div style="font-size:11px;color:#8C7355;font-weight:600;margin-top:4px">${esc(g.readTime || "3 min read")} · <a href="/guides/${encodeURIComponent(g.slug)}">পড়ুন →</a></div>
    </article>`).join("");
  const body = `
    <div style="font-size:12px;color:#645E56"><a href="/">Home</a> / Skincare Guides</div>
    <h1>Aureva Skincare Guides &amp; Tips</h1>
    <p style="color:#524C45;margin-top:0">বাংলাদেশের আবহাওয়ায় আসল কোরিয়ান স্কিনকেয়ার চেনা, রুটিন সাজানো ও সঠিক প্রোডাক্ট বেছে নেওয়ার সহজ গাইড।</p>
    <div class="grid">${cards || "<p>কোনো গাইড পাওয়া যায়নি।</p>"}</div>`;
  const schema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/` },
      { "@type": "ListItem", "position": 2, "name": "Skincare Guides", "item": `${origin}/guides` }
    ]
  };
  res.type("html").send(renderGuidesShell(origin, {
    title: "Skincare Guides & K-Beauty Tips in Bangladesh | Aureva Skincare",
    description: "Read authentic Korean skincare guides in Bangla & English: COSRX authenticity check, oily skin sunscreen picks, acne serum tips & beginner 3-step routines.",
    url: `${origin}/guides`,
    ogType: "website"
  }, body, schema));
});

app.get("/guides/:slug", (req, res) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  const origin = (req.headers["x-forwarded-proto"] ? `${req.headers["x-forwarded-proto"].split(",")[0]}://${req.get("host")}` : (BASE_URL || "https://www.aurevaskincarebd.com")).replace(/\/+$/, "");
  const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const slug = String(req.params.slug || "").trim().toLowerCase();
  const guide = getGuides().find(g => String(g.slug || "").toLowerCase() === slug);
  if (!guide) return res.status(404).redirect("/guides");

  const allProds = getProducts();
  const relIds = Array.isArray(guide.productIds) ? guide.productIds : [];
  const relProds = relIds.map(rid => {
    const k = String(rid || "").trim().toUpperCase();
    return allProds.find(p =>
      String(p.id || "").trim().toUpperCase() === k ||
      String(p.sku || "").trim().toUpperCase() === k
    );
  }).filter(Boolean);
  const relHtml = relProds.length ? `
    <section style="margin-top:26px">
      <h2>এই গাইডে উল্লেখিত প্রোডাক্টসমূহ</h2>
      <div class="prod-grid">
        ${relProds.map(p => {
          const rawImg = String(p.imageUrl || (Array.isArray(p.images) && p.images[0]) || "/assets/serum.jpg").trim();
          const img = rawImg.startsWith("http") || rawImg.startsWith("data:") ? rawImg : `${origin}${rawImg.startsWith("/") ? "" : "/"}${rawImg}`;
          const eff = (p.offerPrice && Number(p.offerPrice) > 0 && Number(p.offerPrice) < Number(p.price)) ? Number(p.offerPrice) : Number(p.price) || 0;
          const pUrl = `/product/${encodeURIComponent(makeProductSlug(p))}`;
          return `<div class="prod-card">
            <a href="${pUrl}"><img src="${esc(img)}" alt="${esc((p.brand || "") + " " + (p.name || ""))}" loading="lazy" /></a>
            <div style="font-size:13px;font-weight:700">${esc((p.brand ? p.brand + " " : "") + (p.name || ""))}</div>
            <div style="font-size:13px;color:#8C7355;font-weight:700">৳${eff.toLocaleString()}${eff < Number(p.price || 0) ? ` <span style="text-decoration:line-through;color:#999;font-weight:400;font-size:11px">৳${Number(p.price).toLocaleString()}</span>` : ""}</div>
            <a class="btn" href="${pUrl}" style="margin-top:auto">বিস্তারিত ও অর্ডার</a>
          </div>`;
        }).join("")}
      </div>
    </section>` : "";

  const faqs = Array.isArray(guide.faqs) ? guide.faqs.filter(f => f && f.q && f.a) : [];
  const faqHtml = faqs.length ? `
    <section style="margin-top:26px">
      <h2>সাধারণ প্রশ্নোত্তর (FAQ)</h2>
      ${faqs.map(f => `<div class="faq"><strong>${esc(f.q)}</strong><p style="margin:4px 0 0;font-size:14px;color:#4A443D">${esc(f.a)}</p></div>`).join("")}
    </section>` : "";

  const covImg = String(guide.coverImage || "").trim();
  const firstImg = (covImg && !covImg.startsWith("data:")) ? covImg : (relProds.length ? String(relProds[0].imageUrl || (Array.isArray(relProds[0].images) && relProds[0].images[0]) || "").trim() : "");
  const ogImg = firstImg && !firstImg.startsWith("data:") ? (/^https?:\/\//i.test(firstImg) ? firstImg : `${origin}${firstImg.startsWith("/") ? "" : "/"}${firstImg}`) : "";
  const pageUrl = `${origin}/guides/${encodeURIComponent(guide.slug)}`;
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        "headline": guide.title,
        "description": guide.metaDescription || guide.summary || "",
        "datePublished": guide.publishedAt || new Date().toISOString(),
        "dateModified": guide.updatedAt || guide.publishedAt || new Date().toISOString(),
        "author": { "@type": "Organization", "name": "Aureva Skincare" },
        "publisher": { "@type": "Organization", "name": "Aureva Skincare", "logo": { "@type": "ImageObject", "url": `${origin}/favicon.png` } },
        "mainEntityOfPage": pageUrl,
        ...(ogImg ? { "image": [ogImg] } : {})
      },
      {
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/` },
          { "@type": "ListItem", "position": 2, "name": "Guides", "item": `${origin}/guides` },
          { "@type": "ListItem", "position": 3, "name": guide.title, "item": pageUrl }
        ]
      },
      ...(faqs.length ? [{
        "@type": "FAQPage",
        "mainEntity": faqs.map(f => ({ "@type": "Question", "name": f.q, "acceptedAnswer": { "@type": "Answer", "text": f.a } }))
      }] : [])
    ]
  };

  const body = `
    <div style="font-size:12px;color:#645E56"><a href="/">Home</a> / <a href="/guides">Guides</a> / ${esc(guide.category || "Guide")}</div>
    <article class="article">
      ${covImg ? `<img src="${esc(covImg)}" alt="${esc(guide.title)}" style="width:100%;max-height:380px;object-fit:cover;border-radius:14px;margin-bottom:14px;background:#FAF7F2" />` : ""}
      <span class="badge">${esc(guide.category || "Skincare Guide")}</span>
      <h1>${esc(guide.title)}</h1>
      <div style="font-size:12px;color:#645E56;margin-bottom:14px">${esc(guide.readTime || "3 min read")} · Updated ${esc(String(guide.updatedAt || guide.publishedAt || "").slice(0, 10))}</div>
      <div style="font-size:15px">${guide.contentHtml || ""}</div>
    </article>
    ${relHtml}
    ${faqHtml}
    <div style="margin-top:26px;text-align:center">
      <a class="btn" href="/guides">← আরও স্কিনকেয়ার গাইড পড়ুন</a>
    </div>`;

  res.type("html").send(renderGuidesShell(origin, {
    title: guide.metaTitle || `${guide.title} | Aureva Skincare`,
    description: guide.metaDescription || guide.summary || "",
    url: pageUrl,
    ogType: "article",
    image: ogImg
  }, body, schema));
});

app.get("/api/guides", (req, res) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.json({ guides: getGuides() });
});

app.post("/api/guides", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const b = req.body || {};
  const title = String(b.title || "").trim();
  let slug = slugifySeoSegment(b.slug || title);
  if (!title) return res.status(400).json({ error: "শিরোনাম আবশ্যক।" });
  if (!slug) slug = "guide-" + Date.now();
  const list = getGuides();
  const now = new Date().toISOString();
  const prodIds = Array.isArray(b.productIds)
    ? b.productIds.map(x => String(x || "").trim()).filter(Boolean)
    : String(b.productIds || "").split(",").map(x => x.trim()).filter(Boolean);
  const idx = list.findIndex(g => String(g.slug || "").toLowerCase() === slug);
  const rec = {
    slug,
    title,
    metaTitle: String(b.metaTitle || `${title} | Aureva Skincare`).trim(),
    metaDescription: String(b.metaDescription || b.summary || "").trim(),
    category: String(b.category || "Skincare Guide").trim(),
    readTime: String(b.readTime || "6 min read").trim(),
    coverImage: String(b.coverImage || "").trim(),
    summary: String(b.summary || "").trim(),
    contentHtml: String(b.contentHtml || "").trim(),
    productIds: prodIds,
    faqs: Array.isArray(b.faqs) ? b.faqs.filter(f => f && f.q && f.a) : (idx !== -1 ? list[idx].faqs || [] : []),
    publishedAt: idx !== -1 ? (list[idx].publishedAt || now) : now,
    updatedAt: now
  };
  if (idx !== -1) list[idx] = rec;
  else list.unshift(rec);
  writeJson(GUIDES_FILE, list);
  res.json({ ok: true, guide: rec, guides: list });
});


app.post("/api/guides/generate-ai", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const topic = String(req.body?.topic || "").trim();
  const extraNotes = String(req.body?.notes || "").trim();
  if (!topic) return res.status(400).json({ error: "গাইডের বিষয় (Topic) লিখুন।" });
  const apiKey = String(getSettings().GEMINI_API_KEY || process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) return res.status(400).json({ error: "Gemini API Key সেট করা নেই।" });

  const liveProds = getProducts().slice(0, 60).map(p => ({
    sku: String(p.sku || p.id || "").trim(),
    brand: String(p.brand || "").trim(),
    name: String(p.name || "").trim(),
    category: String(p.category || "").trim(),
    skinType: String(p.skinType || "All").trim(),
    price: Number(p.offerPrice && Number(p.offerPrice) > 0 ? p.offerPrice : p.price) || 0
  })).filter(p => p.sku && p.name);

  const catalogLines = liveProds.map(p => `- SKU: ${p.sku} | ${p.brand} ${p.name} | Cat: ${p.category} | Skin: ${p.skinType} | ৳${p.price}`).join("\n");
  const prompt = `You are a senior Korean Skincare SEO content writer for "Aureva Skincare Bangladesh" (https://www.aurevaskincarebd.com).
Write a LONG, DETAILED, IN-DEPTH, well-structured SEO guide article in natural, easy-to-read Bengali (mixing English brand/product names naturally, like real Bangladeshi beauty readers search on Google).

TOPIC: ${topic}
${extraNotes ? "EXTRA INSTRUCTIONS FROM OWNER: " + extraNotes : ""}

LIVE STORE CATALOG (Pick 2-4 most relevant REAL SKUs ONLY from this list for productIds):
${catalogLines}

REQUIREMENTS:
1. Return ONLY a valid JSON object (no markdown fences, no commentary) with exact keys:
   - "title": catchy SEO title in Bengali+English
   - "slug": lowercase english-hyphen-slug (e.g. "oily-skin-cleanser-guide-bd")
   - "category": short English category (e.g. "Skincare Guide", "Product Review", "Routine Guide", "Authenticity Guide")
   - "readTime": e.g. "7 min read"
   - "summary": 1-2 crisp sentences in Bengali (max 160 chars) for meta description
   - "productIds": array of 2-4 exact SKU strings copied verbatim from LIVE STORE CATALOG
   - "contentHtml": LONG, DETAILED article (900 to 1,400 words in Bengali) formatted cleanly with semantic HTML (<p>, <h2>, <h3>, <ul>, <ol>, <li>, <strong>). Include:
     * Strong engaging intro addressing Bangladesh's humid climate / buyer pain points
     * Multiple rich <h2> sections covering science/ingredients (accurate), how it works, step-by-step usage routine (AM/PM), who should use & who should avoid, common mistakes, authenticity/batch-code verification tips, and a helpful comparison/recommendation section referencing the selected live products with real ৳ prices
     * 2-3 natural internal HTML links to /brand/<slug> or /category/<slug> or /guides
     * Brief conclusion encouraging authentic purchase with COD in Bangladesh
   - "faqs": array of 4 realistic Q&A objects [{"q":"...","a":"..."}] in Bengali targeting Google "People Also Ask" searches.

Output strictly valid JSON now:`;

  try {
    const models = await getAvailableGeminiModels(apiKey);
    for (const model of models.slice(0, 3)) {
      const genCfg = { temperature: 0.45, topP: 0.9, maxOutputTokens: 4096, responseMimeType: "application/json" };
      if (/gemini-2\.5/i.test(model)) genCfg.thinkingConfig = { thinkingBudget: 256 };
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: genCfg })
      });
      if (!r.ok) {
        const errTxt = await r.text().catch(() => "");
        console.error(`[guides/generate-ai] ${model} HTTP ${r.status}:`, errTxt.slice(0, 200));
        continue;
      }
      const j = await r.json();
      const rawTxt = (j.candidates?.[0]?.content?.parts || []).filter(p => !p.thought && typeof p.text === "string").map(p => p.text).join("").trim();
      const cleanedJson = rawTxt.replace(/^\`\`\`json\s*/i, "").replace(/\`\`\`\s*$/, "").trim();
      let parsed = null;
      try { parsed = JSON.parse(cleanedJson); } catch {
        const m = cleanedJson.match(/\{[\s\S]*\}/);
        if (m) parsed = JSON.parse(m[0]);
      }
      if (parsed && parsed.title && parsed.contentHtml) {
        const validSkus = new Set(liveProds.map(p => p.sku.toUpperCase()));
        const picked = (Array.isArray(parsed.productIds) ? parsed.productIds : [])
          .map(x => String(x || "").trim())
          .filter(x => x && validSkus.has(x.toUpperCase()));
        return res.json({
          ok: true,
          guide: {
            title: String(parsed.title).trim(),
            slug: slugifySeoSegment(parsed.slug || parsed.title),
            category: String(parsed.category || "Skincare Guide").trim(),
            readTime: String(parsed.readTime || "7 min read").trim(),
            summary: String(parsed.summary || "").trim(),
            productIds: picked,
            contentHtml: String(parsed.contentHtml).trim(),
            faqs: Array.isArray(parsed.faqs) ? parsed.faqs.filter(f => f && f.q && f.a).slice(0, 6) : []
          }
        });
      }
    }
    return res.status(502).json({ error: "AI গাইড তৈরি করতে পারেনি, আবার চেষ্টা করুন।" });
  } catch (e) {
    console.error("[guides/generate-ai] error:", e?.message || e);
    return res.status(500).json({ error: e?.message || "Server error" });
  }
});

app.delete("/api/guides/:slug", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const slug = String(req.params.slug || "").trim().toLowerCase();
  const list = getGuides().filter(g => String(g.slug || "").toLowerCase() !== slug);
  writeJson(GUIDES_FILE, list);
  res.json({ ok: true, guides: list });
});

app.get("/robots.txt", (req, res) => {
  const origin = (req.headers["x-forwarded-proto"] ? `${req.headers["x-forwarded-proto"].split(",")[0]}://${req.get("host")}` : (BASE_URL || "https://aurevaskincarebd.com")).replace(/\/+$/, "");
  res.type("text/plain").send([
    "User-agent: *",
    "Allow: /",
    "Disallow: /admin",
    "Disallow: /api/",
    `Sitemap: ${origin}/sitemap.xml`
  ].join("\n"));
});

app.get("/sitemap.xml", (req, res) => {
  const origin = (req.headers["x-forwarded-proto"] ? `${req.headers["x-forwarded-proto"].split(",")[0]}://${req.get("host")}` : (BASE_URL || "https://aurevaskincarebd.com")).replace(/\/+$/, "");
  const prods = getProducts();
  const today = new Date().toISOString().slice(0, 10);
  const escXml = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const slimProds = slimProductsForStorefront(prods);
  const urls = [
    `<url><loc>${escXml(origin)}/</loc><lastmod>${today}</lastmod><changefreq>daily</changefreq><priority>1.0</priority></url>`,
    `<url><loc>${escXml(origin)}/guides</loc><lastmod>${today}</lastmod><changefreq>weekly</changefreq><priority>0.85</priority></url>`,
    ...getGuides().map(g =>
      `<url><loc>${escXml(origin)}/guides/${encodeURIComponent(g.slug)}</loc><lastmod>${escXml(String(g.updatedAt || g.publishedAt || today).slice(0, 10))}</lastmod><changefreq>monthly</changefreq><priority>0.8</priority></url>`
    ),
    ...Array.from(new Set(slimProds.map(p => slugifySeoSegment(p.brand)).filter(Boolean))).map(bs =>
      `<url><loc>${escXml(origin)}/brand/${encodeURIComponent(bs)}</loc><lastmod>${today}</lastmod><changefreq>weekly</changefreq><priority>0.85</priority></url>`
    ),
    ...Array.from(new Set(slimProds.map(p => slugifySeoSegment(p.category)).filter(Boolean))).map(cs =>
      `<url><loc>${escXml(origin)}/category/${encodeURIComponent(cs)}</loc><lastmod>${today}</lastmod><changefreq>weekly</changefreq><priority>0.85</priority></url>`
    ),
    ...slimProds.map(p => {
      const rawImg = String(p.imageUrl || (Array.isArray(p.images) && p.images[0]) || "").trim();
      const absImg = rawImg && !rawImg.startsWith("data:") ? (/^https?:\/\//i.test(rawImg) ? rawImg : `${origin}${rawImg.startsWith("/") ? "" : "/"}${rawImg}`) : "";
      const imgTag = absImg ? `<image:image><image:loc>${escXml(absImg)}</image:loc><image:title>${escXml((p.brand ? p.brand + " " : "") + (p.name || ""))}</image:title></image:image>` : "";
      return `<url><loc>${escXml(origin)}/product/${encodeURIComponent(makeProductSlug(p))}</loc><lastmod>${today}</lastmod><changefreq>weekly</changefreq><priority>0.9</priority>${imgTag}</url>`;
    })
  ];
  res.type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.join("\n")}\n</urlset>`);
});

// Live Product Catalog Feed for Meta Commerce Manager (Facebook/Instagram) & Google Merchant Center
function buildProductCatalogXml(req) {
  const origin = (req.headers["x-forwarded-proto"] ? `${req.headers["x-forwarded-proto"].split(",")[0]}://${req.get("host")}` : (BASE_URL || "https://aurevaskincarebd.com")).replace(/\/+$/, "");
  const escXml = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const slimProds = slimProductsForStorefront(getProducts());
  const items = slimProds.map(p => {
    const pid = String(p.id || "").trim();
    if (!pid) return "";
    const rawImg = String(p.imageUrl || (Array.isArray(p.images) && p.images[0]) || "").trim();
    const absImg = rawImg && !rawImg.startsWith("data:")
      ? (/^https?:\/\//i.test(rawImg) ? rawImg : `${origin}${rawImg.startsWith("/") ? "" : "/"}${rawImg}`)
      : `${origin}/images/og-default.jpg`;
    const basePrice = Number(p.price) || 0;
    const discPrice = (p.discountPrice !== undefined && p.discountPrice !== null && p.discountPrice !== "" && Number(p.discountPrice) > 0 && Number(p.discountPrice) < basePrice)
      ? Number(p.discountPrice)
      : (p.offerPrice !== undefined && p.offerPrice !== null && p.offerPrice !== "" && Number(p.offerPrice) > 0 && Number(p.offerPrice) < basePrice
          ? Number(p.offerPrice)
          : null);
    const inStock = Number(p.stock) > 0 || Boolean(p.excludeFromInventory);
    const desc = String(p.seoDesc || p.desc || `${p.name} available in Bangladesh with fast COD.`).replace(/\s+/g, " ").trim().slice(0, 5000);
    const link = `${origin}/product/${encodeURIComponent(makeProductSlug(p))}`;
    const saleTag = discPrice ? `\n      <g:sale_price>${discPrice.toFixed(2)} BDT</g:sale_price>` : "";
    return `    <item>
      <g:id>${escXml(pid)}</g:id>
      <g:title>${escXml(p.name || pid)}</g:title>
      <g:description>${escXml(desc)}</g:description>
      <g:link>${escXml(link)}</g:link>
      <g:image_link>${escXml(absImg)}</g:image_link>
      <g:brand>${escXml(p.brand || "Aureva Skincare")}</g:brand>
      <g:condition>new</g:condition>
      <g:availability>${inStock ? "in stock" : "out of stock"}</g:availability>
      <g:price>${basePrice.toFixed(2)} BDT</g:price>${saleTag}
      <g:product_type>${escXml(p.category || "Skincare")}</g:product_type>
      <g:item_group_id>${escXml(p.sku || pid)}</g:item_group_id>
    </item>`;
  }).filter(Boolean);

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss xmlns:g="http://base.google.com/ns/1.0" version="2.0">
  <channel>
    <title>Aureva Skincare Product Catalog</title>
    <link>${escXml(origin)}</link>
    <description>Authentic Korean skincare products in Bangladesh</description>
${items.join("\n")}
  </channel>
</rss>`;
}
app.get(["/facebook-catalog.xml", "/google-merchant.xml"], (req, res) => {
  res.setHeader("Cache-Control", "public, max-age=1800");
  res.type("application/xml").send(buildProductCatalogXml(req));
});

// Live Google Merchant Center Product Reviews Feed XML (v2.3)
app.get("/google-reviews.xml", (req, res) => {
  const origin = (req.headers["x-forwarded-proto"] ? `${req.headers["x-forwarded-proto"].split(",")[0]}://${req.get("host")}` : (BASE_URL || "https://www.aurevaskincarebd.com")).replace(/\/+$/, "");
  const escXml = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const prods = getProducts();
  const reviews = readJson(REVIEWS_FILE, []);
  const items = (Array.isArray(reviews) ? reviews : []).map((rv, idx) => {
    const pid = String(rv?.productId || "").trim();
    const content = String(rv?.comment || "").trim();
    if (!pid || !content) return "";
    const prod = prods.find(p => String(p.id || "") === pid);
    const prodName = prod ? `${prod.brand ? prod.brand + " " : ""}${prod.name || ""}`.trim() : pid;
    const prodUrl = prod ? `${origin}/product/${encodeURIComponent(makeProductSlug(prod))}` : origin;
    const revId = String(rv?.id || `REV-${idx + 1}`).trim();
    const author = String(rv?.name || "Anonymous").trim();
    const rating = Math.min(5, Math.max(1, Number(rv?.rating) || 5));
    const ts = rv?.createdAt && !isNaN(new Date(rv.createdAt).getTime()) ? new Date(rv.createdAt).toISOString() : new Date().toISOString();
    const mpn = prod?.sku ? `<mpns><mpn>${escXml(prod.sku)}</mpn></mpns>` : "";
    return `    <review>
      <review_id>${escXml(revId)}</review_id>
      <reviewer>
        <name is_anonymous="false">${escXml(author)}</name>
      </reviewer>
      <review_timestamp>${escXml(ts)}</review_timestamp>
      <content>${escXml(content)}</content>
      <review_url type="singleton">${escXml(prodUrl)}</review_url>
      <ratings>
        <overall min="1" max="5">${rating}</overall>
      </ratings>
      <products>
        <product>
          <product_ids>
            ${mpn}<skus><sku>${escXml(pid)}</sku></skus>
            <brands><brand>${escXml(prod?.brand || "Aureva Skincare")}</brand></brands>
          </product_ids>
          <product_name>${escXml(prodName)}</product_name>
          <product_url>${escXml(prodUrl)}</product_url>
        </product>
      </products>
    </review>`;
  }).filter(Boolean);

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:vc="http://www.w3.org/2007/XMLSchema-versioning"
      xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
      xsi:noNamespaceSchemaLocation="http://www.google.com/shopping/reviews/schema/product/2.3/product_reviews.xsd">
  <version>2.3</version>
  <publisher>
    <name>Aureva Skincare</name>
    <favicon>${escXml(origin)}/favicon.png</favicon>
  </publisher>
  <reviews>
${items.join("\n")}
  </reviews>
</feed>`;
  res.setHeader("Cache-Control", "public, max-age=1800");
  res.type("application/xml").send(xml);
});

// Optional Server-Side Meta Conversions API (CAPI) helper (safe no-op if token not configured)
async function sendMetaCapiEvent(eventName, { eventId, value, contentIds, numItems, sourceUrl } = {}, user = {}, req = null) {
  try {
    const s = getSettings();
    const pixelId = String(s.META_PIXEL_ID || s.FB_PIXEL_ID || process.env.META_PIXEL_ID || process.env.FB_PIXEL_ID || "").trim();
    const accessToken = String(s.META_CAPI_ACCESS_TOKEN || process.env.META_CAPI_ACCESS_TOKEN || "").trim();
    if (!pixelId || !accessToken) return { ok: false, skipped: true };

    const sha256 = (val) => crypto.createHash("sha256").update(String(val).trim().toLowerCase()).digest("hex");
    const userData = {};
    if (user.email) userData.em = [sha256(user.email)];
    if (user.phone) {
      const ph = String(user.phone).replace(/\D/g, "");
      if (ph) userData.ph = [sha256(ph.startsWith("880") ? ph : (ph.startsWith("0") ? "88" + ph : ph))];
    }
    if (req) {
      const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "").split(",")[0].trim();
      if (ip) userData.client_ip_address = ip;
      const ua = String(req.headers["user-agent"] || "").trim();
      if (ua) userData.client_user_agent = ua;
    }

    const payload = {
      data: [{
        event_name: eventName,
        event_time: Math.floor(Date.now() / 1000),
        event_id: String(eventId || `${eventName}_${Date.now()}`),
        action_source: "website",
        event_source_url: sourceUrl || (BASE_URL || "https://www.aurevaskincarebd.com"),
        user_data: userData,
        custom_data: {
          currency: "BDT",
          value: Number(value) || 0,
          content_type: "product",
          content_ids: Array.isArray(contentIds) ? contentIds.map(String) : [],
          num_items: Number(numItems) || 0
        }
      }]
    };
    const r = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(pixelId)}/events?access_token=${encodeURIComponent(accessToken)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    return { ok: r.ok, status: r.status };
  } catch (err) {
    console.error("Meta CAPI error:", err.message);
    return { ok: false, error: err.message };
  }
}

app.use(express.static(path.join(__dirname, "public"), {
  maxAge: "7d",
  etag: true,
  setHeaders: (res, filePath) => {
    if (String(filePath).endsWith(".html")) {
      res.setHeader("Cache-Control", "no-cache, must-revalidate");
    }
  }
}));

// Root-folder fallbacks when files are uploaded to repo root without public/ or assets/ folders
app.get("/assets/:filename", (req, res, next) => {
  const safeName = path.basename(String(req.params.filename || ""));
  if (!/\.(jpg|jpeg|png|webp|gif|svg|ico)$/i.test(safeName)) return next();
  const f = [path.join(__dirname, "public", "assets", safeName), path.join(__dirname, safeName)].find(p => fs.existsSync(p));
  return f ? res.sendFile(f) : next();
});


// Safe Server-Side Image Proxy (bypasses BD ISP throttling/blocking of i.ibb.co.com / ibb.co)
const IMG_PROXY_CACHE = new Map();
const PRIVATE_HOST_RE = /^(?:localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.|0\.0\.0\.0|::1|\[)/i;

app.get("/api/img-proxy", async (req, res) => {
  const raw = String(req.query.url || "").trim();
  if (!raw || !/^https?:\/\//i.test(raw)) return res.status(400).end();
  let parsed;
  try { parsed = new URL(raw); } catch { return res.status(400).end(); }
  if (PRIVATE_HOST_RE.test(parsed.hostname) || !parsed.hostname.includes(".")) return res.status(403).end();

  const cached = IMG_PROXY_CACHE.get(raw);
  if (cached && (Date.now() - cached.ts < 86400000)) {
    res.setHeader("Content-Type", cached.type);
    res.setHeader("Cache-Control", "public, max-age=86400");
    return res.send(cached.buf);
  }

  try {
    let targetUrl = raw;
    if (/^(?:www\.)?(?:ibb\.co|postimg\.cc)$/i.test(parsed.hostname)) {
      targetUrl = await resolveDirectImageUrl(raw);
    }
    const candidates = [targetUrl];
    if (/^https?:\/\/i\.ibb\.co\.com\//i.test(targetUrl)) {
      candidates.push(targetUrl.replace(/^https?:\/\/i\.ibb\.co\.com\//i, "https://i.ibb.co/"));
    } else if (/^https?:\/\/i\.ibb\.co\//i.test(targetUrl)) {
      candidates.push(targetUrl.replace(/^https?:\/\/i\.ibb\.co\//i, "https://i.ibb.co.com/"));
    }
    let r = null;
    let ct = "";
    for (const cand of candidates) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      try {
        const resp = await fetch(cand, {
          signal: ctrl.signal,
          redirect: "follow",
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
            ...( /postimg\.cc/i.test(cand) ? { "Referer": "https://postimg.cc/" } : /ibb\.co/i.test(cand) ? { "Referer": "https://ibb.co/" } : {} )
          }
        });
        clearTimeout(timer);
        const respCt = resp.headers.get("content-type") || "";
        if (resp.ok && respCt.startsWith("image/")) {
          r = resp;
          ct = respCt;
          break;
        }
      } catch {
        clearTimeout(timer);
      }
    }
    if (!r) return res.status(404).end();
    const buf = Buffer.from(await r.arrayBuffer());
    if (IMG_PROXY_CACHE.size > 250) {
      const firstKey = IMG_PROXY_CACHE.keys().next().value;
      IMG_PROXY_CACHE.delete(firstKey);
    }
    IMG_PROXY_CACHE.set(raw, { buf, type: ct, ts: Date.now() });
    res.setHeader("Content-Type", ct);
    res.setHeader("Cache-Control", "public, max-age=86400");
    return res.send(buf);
  } catch {
    return res.status(502).end();
  }
});


function extractProductBase64List(p) {
  const out = [];
  if (Array.isArray(p?.images)) {
    p.images.forEach(u => { if (typeof u === "string" && u.startsWith("data:image/")) out.push(u); });
  }
  if (typeof p?.imageUrl === "string" && p.imageUrl.startsWith("data:image/") && !out.includes(p.imageUrl)) {
    out.unshift(p.imageUrl);
  }
  return out;
}

function shortStrHash(s) {
  let h = 0;
  for (let i = 0; i < Math.min(s.length, 256); i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36) + s.length.toString(36);
}

function slimProductsForStorefront(list) {
  return (Array.isArray(list) ? list : []).map(p => {
    const rawImgs = [];
    if (Array.isArray(p.images)) p.images.forEach(u => { if (typeof u === "string" && u.trim()) rawImgs.push(u.trim()); });
    if (typeof p.imageUrl === "string" && p.imageUrl.trim() && !rawImgs.includes(p.imageUrl.trim())) rawImgs.unshift(p.imageUrl.trim());
    let bIdx = 0;
    const mapped = rawImgs.map(u => {
      if (u.startsWith("data:image/")) {
        const url = `/api/prod-img/${encodeURIComponent(p.id)}/${bIdx}?v=${shortStrHash(u)}`;
        bIdx++;
        return url;
      }
      return u;
    });
    const out = { ...p };
    delete out.botRealImages;
    delete out.botRealVideoUrl;
    if (mapped.length > 0) {
      out.imageUrl = mapped[0];
      out.images = mapped;
    }
    return out;
  });
}

function slimSiteConfigForStorefront(cfg) {
  if (!cfg || typeof cfg !== "object") return cfg;
  const out = { ...cfg };
  const _s = getSettings();
  out.routineBundleDiscountPercent = (_s.ROUTINE_BUNDLE_DISCOUNT_PERCENT === "" || _s.ROUTINE_BUNDLE_DISCOUNT_PERCENT === undefined || _s.ROUTINE_BUNDLE_DISCOUNT_PERCENT === null) ? 5 : Math.max(0, Math.min(80, Number(_s.ROUTINE_BUNDLE_DISCOUNT_PERCENT) || 0));
  if (typeof out.logoUrl === "string" && out.logoUrl.startsWith("data:image/")) {
    out.logoUrl = `/api/cfg-img/logo?v=${shortStrHash(out.logoUrl)}`;
  }
  if (typeof out.faviconUrl === "string" && out.faviconUrl.startsWith("data:image/")) {
    out.faviconUrl = `/favicon.png?v=${shortStrHash(out.faviconUrl)}`;
  }
  if (Array.isArray(out.heroImages)) {
    out.heroImages = out.heroImages.map((item, idx) => {
      if (typeof item === "string" && item.startsWith("data:image/")) {
        return `/api/cfg-img/hero-${idx}?v=${shortStrHash(item)}`;
      }
      if (item && typeof item === "object" && typeof item.src === "string" && item.src.startsWith("data:image/")) {
        return { ...item, src: `/api/cfg-img/hero-${idx}?v=${shortStrHash(item.src)}` };
      }
      return item;
    });
  }
  return out;
}

app.get("/api/prod-img/:id/:idx", (req, res) => {
  const prod = getProducts().find(p => String(p.id) === String(req.params.id));
  if (!prod) return res.status(404).end();
  const list = extractProductBase64List(prod);
  const idx = Math.max(0, Number(req.params.idx) || 0);
  const dataUrl = list[idx] || list[0];
  if (!dataUrl) return res.status(404).end();
  const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!m) return res.status(404).end();
  res.setHeader("Content-Type", m[1]);
  res.setHeader("Cache-Control", "public, max-age=604800, immutable");
  res.send(Buffer.from(m[2], "base64"));
});

app.get("/api/bot-media/:id/:idx", (req, res) => {
  const prod = getProducts().find(p => String(p.id) === String(req.params.id));
  if (!prod) return res.status(404).end();
  const list = Array.isArray(prod.botRealImages) ? prod.botRealImages : [];
  const idx = Math.max(0, Number(req.params.idx) || 0);
  const dataUrl = String(list[idx] || list[0] || "");
  if (!dataUrl) return res.status(404).end();
  if (/^https?:\/\//i.test(dataUrl)) return res.redirect(dataUrl);
  const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!m) return res.status(404).end();
  res.setHeader("Content-Type", m[1]);
  res.setHeader("Cache-Control", "public, max-age=604800, immutable");
  res.send(Buffer.from(m[2], "base64"));
});

app.get("/api/cfg-img/:slot", (req, res) => {
  const cfg = readJson(SITE_CONFIG_FILE, {});
  const slot = String(req.params.slot || "");
  let dataUrl = "";
  if (slot === "logo") dataUrl = String(cfg.logoUrl || "");
  else if (slot.startsWith("hero-")) {
    const i = Number(slot.replace("hero-", ""));
    const item = Array.isArray(cfg.heroImages) ? cfg.heroImages[i] : null;
    dataUrl = typeof item === "string" ? item : String(item?.src || "");
  }
  const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!m) return res.status(404).end();
  res.setHeader("Content-Type", m[1]);
  res.setHeader("Cache-Control", "public, max-age=604800, immutable");
  res.send(Buffer.from(m[2], "base64"));
});

// Crawlable Favicon Endpoints for Google Search & Browsers
app.get(["/favicon.png", "/favicon.ico", "/apple-touch-icon.png"], (req, res) => {
  const cfg = readJson(SITE_CONFIG_FILE, {});
  const fav = String(cfg?.faviconUrl || "").trim();
  const m = fav.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (m) {
    res.setHeader("Content-Type", m[1]);
    res.setHeader("Cache-Control", "public, max-age=86400");
    return res.send(Buffer.from(m[2], "base64"));
  }
  if (/^https?:\/\//i.test(fav)) {
    return res.redirect(302, fav);
  }
  const fallback = [
    path.join(__dirname, "public", "assets", "hero.jpg"),
    path.join(__dirname, "hero.jpg")
  ].find(p => fs.existsSync(p));
  if (fallback) {
    res.setHeader("Cache-Control", "public, max-age=86400");
    return res.sendFile(fallback);
  }
  res.status(404).end();
});

app.get("/googleda0eaf82be4cbf94.html", (req, res, next) => {
  const f = [path.join(__dirname, "public", "googleda0eaf82be4cbf94.html"), path.join(__dirname, "googleda0eaf82be4cbf94.html")].find(p => fs.existsSync(p));
  return f ? res.sendFile(f) : next();
});

const ADMIN_HTML_PATH = [
  path.join(__dirname, "public", "admin.html"),
  path.join(__dirname, "admin.html")
].find(p => fs.existsSync(p)) || path.join(__dirname, "public", "admin.html");

// Clean Control Panel route: /admin
app.get(["/admin", "/admin.html"], (req, res) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  if (!fs.existsSync(ADMIN_HTML_PATH)) return res.status(404).send("Admin page not found");
  res.sendFile(ADMIN_HTML_PATH);
});

// Health check
function getProductBaseGroupKey(brand, name) {
  const clean = (s) => String(s || "")
    .toLowerCase()
    .replace(/\b\d+(\.\d+)?\s*(ml|g|gm|kg|oz|l|pcs|pc|tabs?|caps?|tablets?)\b/gi, "")
    .replace(/[()\-–—]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const b = clean(brand);
  let n = clean(name);
  if (b && n.startsWith(b + " ")) n = n.slice(b.length).trim();
  return `${b}::${n}`;
}

app.post("/api/ai/autofill-product", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });

  const s = getSettings();
  const apiKey = String(s.GEMINI_API_KEY || process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return res.status(400).json({ error: "Please set your Gemini API Key in Payment & Courier Setup (Settings tab) first." });
  }

  const { name, brand, category, size, forceRegenerate, excludeId } = req.body || {};
  if (!name) return res.status(400).json({ error: "Product name is required for AI Auto-Fill." });

  const baseKey = getProductBaseGroupKey(brand, name);
  if (!forceRegenerate && baseKey && baseKey !== "::") {
    const sibling = getProducts().find(pr =>
      (!excludeId || pr.id !== excludeId) &&
      getProductBaseGroupKey(pr.brand, pr.name) === baseKey &&
      String(pr.desc || "").trim() &&
      String(pr.seoDesc || "").trim() &&
      String(pr.ingredients || "").includes("🌿") &&
      String(pr.howToUse || "").includes("🧴") &&
      String(pr.skinType || "").includes("স্কিন টাইপ")
    );
    if (sibling) {
      return res.json({
        status: "success",
        reusedFromSibling: true,
        data: {
          desc: sibling.desc,
          seoDesc: sibling.seoDesc,
          ingredients: sibling.ingredients,
          howToUse: sibling.howToUse,
          skinType: sibling.skinType,
          routineMatch: {
            skinType: sibling.routineSkin || "oily",
            concern: sibling.routineConcern || "glow",
            step: sibling.routineStep || 2
          }
        }
      });
    }
  }

  const prompt = `You are a Korean skincare (K-Beauty) product specialist for Aureva Skincare Bangladesh.
Given this exact product:
- Name: ${name}
- Brand: ${brand || "Unknown"}
- Category: ${category || "Skincare"}
- Size: ${size || ""}

STRICT ACCURACY, OFFICIAL SOURCE & ZERO EXAGGERATION RULES:
- Use Google Search to look up the OFFICIAL brand website and verified product details for "${name}" by "${brand || "this brand"}" before writing.
- Do NOT mention any specific bottle size/volume (like 15ml, 50ml, 100ml) inside desc, ingredients, skinType, or howToUse—so the exact same information applies identically to every size of this product.
- Treat the layout below ONLY as a structural format. Every single word, ingredient, benefit, skin type, and usage step MUST be 100% specific and factually accurate to "${name}".
- NEVER invent, guess, or exaggerate percentages (e.g., never guess "92%" or "1,000 ppm" unless verified from official product specs—if unsure, name the ingredient without any number).
- NEVER make exaggerated, unrealistic, or false claims. Keep claims realistic, honest, and helpful.
Follow this structural format (use \n for line breaks):

Return ONLY valid JSON with these exact keys (use \n for line breaks inside each string):
{
  "desc": "Start with 1 rich, persuasive Bengali overview paragraph (2-3 sentences, no product/brand name repetition, explaining what skin concerns it solves, its key active complex, and how it leaves the skin feeling). Then add a blank line and the heading 'প্রধান কাজ ও উপকারিতা✨' followed by 4-5 concise lines in 'শিরোনাম: বিস্তারিত ব্যাখ্যা।' format (each on a new line).",
  "seoDesc": "Single line, no emojis/hashtags/quotes for Google meta description & Facebook share preview. Exact format: 'Buy original ${brand ? brand + " " : ""}${name}${size ? " " + size : ""} in Bangladesh. <1 short sentence listing 2-3 key ingredients & main skin benefits>. Fast COD across Bangladesh.' (Keep ~140-170 chars; '<Size> / <Skin Type> / Made in Korea' is appended automatically by the server).",
  "ingredients": "Start with '🌿 Key Ingredients:' on the first line, followed by 3-4 lines in '• <Exact English Ingredient Name>: বাংলায় এই উপাদানটি ত্বকের কী উপকার করে।' format (keep ingredient names in English for SEO, accurate to ${name}).",
  "skinType": "Follow this EXACT format with NO blank lines between bullet items:\nLine 1: 'স্কিন টাইপ👤'\nLine 2: 'Best for: <exact suitable skin types in English>' (write 'Best for: All Skin Types (Oily, Combination, Normal, Dry & Sensitive)' ONLY if ${name} truly suits all skin types; otherwise write ONLY the specific suitable ones like 'Best for: Dry, Dehydrated & Sensitive Skin').\nLine 3 (ONLY when caution is genuinely needed): '⚠️ সতর্কতা: <concise, accurate Bengali caution>.'\nFollowed immediately on new lines (NO blank lines between items, just like Key Ingredients) by 3-4 bullet points, strictly one per line:\n• <Skin Type 1>: <concise Bengali benefit>\n• <Skin Type 2>: <concise Bengali benefit>\n• <Skin Type 3>: <concise Bengali benefit>",
  "howToUse": "Start with '🧴 How to Use:' on the first line, followed by numbered Bengali steps ('১. ...', '২. ...', '৩. ...') tailored to ${category || "this product"} (e.g. cleanser/toner/ampoule/cream/sunscreen), and end with a blank line + a short routine tip ('ভালো ফলাফলের জন্য ...') including daytime sunscreen advice if appropriate.",
  "routineMatch": {
    "skinType": "one of: oily, dry, combo, sensitive",
    "concern": "one of: acne, glow, barrier, sun",
    "step": 1 or 2 or 3
  }
}`;

  try {
    const preferredModels = [
      "gemini-2.5-flash",
      "gemini-2.0-flash",
      "gemini-3.1-flash-lite"
    ];

    async function callGeminiModel(modelName, useSearch = true) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 25000);
      try {
        const reqBody = useSearch
          ? {
              contents: [{ parts: [{ text: prompt }] }],
              tools: [{ google_search: {} }],
              generationConfig: { temperature: 0.2, topP: 0.8 }
            }
          : {
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: { responseMimeType: "application/json", temperature: 0.2, topP: 0.8 }
            };
        const apiRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: ctrl.signal,
          body: JSON.stringify(reqBody)
        });
        if (!apiRes.ok && useSearch) {
          clearTimeout(timer);
          return await callGeminiModel(modelName, false);
        }
        const rawBody = await apiRes.text();
        let json = {};
        try { json = JSON.parse(rawBody); } catch {}
        if (!apiRes.ok) {
          return { ok: false, status: apiRes.status, error: json?.error?.message || `Model ${modelName} failed (${apiRes.status})` };
        }
        let rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        rawText = rawText.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```$/i, "").trim();
        const firstBrace = rawText.indexOf("{");
        const lastBrace = rawText.lastIndexOf("}");
        if (firstBrace !== -1 && lastBrace !== -1) rawText = rawText.slice(firstBrace, lastBrace + 1);
        if (!rawText) return { ok: false, status: 502, error: `Model ${modelName} returned empty output.` };
        return { ok: true, data: JSON.parse(rawText) };
      } catch (e) {
        return { ok: false, status: 504, error: e?.name === "AbortError" ? `Model ${modelName} timed out.` : (e?.message || `Model ${modelName} error.`) };
      } finally {
        clearTimeout(timer);
      }
    }

    let lastErr = "Gemini API error.";
    let parsed = null;
    for (const model of preferredModels) {
      const attempt = await callGeminiModel(model);
      if (attempt.ok) { parsed = attempt.data; break; }
      lastErr = attempt.error;
      if (attempt.status === 400 && /API key|API_KEY_INVALID/i.test(lastErr)) break;
      if (attempt.status === 401 || attempt.status === 403) break;
    }

    if (!parsed && !/API key|API_KEY_INVALID/i.test(lastErr)) {
      const lctrl = new AbortController();
      const ltimer = setTimeout(() => lctrl.abort(), 8000);
      try {
        const listRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`, { signal: lctrl.signal });
        if (listRes.ok) {
          const listJson = await listRes.json();
          const candidates = (listJson.models || [])
            .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent"))
            .map(m => String(m.name || "").replace(/^models\//, ""))
            .filter(name => name && !preferredModels.includes(name) && /gemini/i.test(name) && !/tts|live|image|vision|embedding|audio|robotics/i.test(name));
          candidates.sort((a, b) => ((/flash-lite/i.test(b) ? 2 : /flash/i.test(b) ? 1 : 0) - (/flash-lite/i.test(a) ? 2 : /flash/i.test(a) ? 1 : 0)));
          for (const model of candidates.slice(0, 2)) {
            const attempt = await callGeminiModel(model);
            if (attempt.ok) { parsed = attempt.data; break; }
            lastErr = attempt.error;
          }
        }
      } catch {} finally {
        clearTimeout(ltimer);
      }
    }

    if (!parsed) return res.status(502).json({ error: lastErr });
    const ensureLineBullets = (txt) => String(txt || "")
      .replace(/\r\n/g, "\n")
      .replace(/\s*(•\s+)/g, "\n• ")
      .replace(/\s*(Best for:)/gi, "\n$1")
      .replace(/\s*(⚠️\s*সতর্কতা:)/g, "\n$1")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    if (parsed.ingredients) parsed.ingredients = ensureLineBullets(parsed.ingredients);
    if (parsed.skinType) parsed.skinType = ensureLineBullets(parsed.skinType).replace(/\n\n+•/g, "\n•");
    if (parsed.howToUse) {
      parsed.howToUse = String(parsed.howToUse || "")
        .replace(/\r\n/g, "\n")
        .replace(/\s+([১-৯]+\.\s+)/g, "\n$1")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
    }
    res.json({ status: "success", data: parsed });
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to generate product details." });
  }
});



// Two-Way Google Sheet Sync Helpers
let lastSheetSyncState = { ok: true, action: "", at: "", error: "" };

function buildInventoryAlerts(products, orders, expenses) {
  const alerts = [];
  const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const skuCounts = {}, nameCounts = {}, expCounts = {};
  products.forEach(p => {
    const sku = String(p.sku || "").trim().toUpperCase();
    if (sku) skuCounts[sku] = (skuCounts[sku] || 0) + 1;
    const nm = norm(`${p.name || ""} ${p.size || ""}`);
    if (nm) nameCounts[nm] = (nameCounts[nm] || 0) + 1;
    if (Number(p.stock) > 0 && !(Number(p.costPrice) > 0)) {
      alerts.push({ level: "warn", code: "MISSING_COST", message: `ক্রয়মূল্য (Cost) দেওয়া নেই: ${p.name} (${p.sku || "No SKU"})` });
    }
    const sell = (Number(p.offerPrice) > 0 && Number(p.offerPrice) < Number(p.price)) ? Number(p.offerPrice) : Number(p.price || 0);
    if (Number(p.costPrice) > 0 && sell > 0 && sell <= Number(p.costPrice)) {
      alerts.push({ level: "error", code: "LOSS_PRICE", message: `লস প্রাইস সতর্কতা: ${p.name} — বিক্রয়মূল্য (৳${sell}) ক্রয়মূল্য (৳${p.costPrice}) এর সমান বা কম!` });
    }
  });
  Object.entries(skuCounts).forEach(([sku, c]) => {
    if (c > 1) alerts.push({ level: "error", code: "DUP_SKU", message: `ডুপ্লিকেট SKU পাওয়া গেছে: ${sku} (${c} বার আছে!)` });
  });
  Object.entries(nameCounts).forEach(([nm, c]) => {
    if (c > 1) alerts.push({ level: "error", code: "DUP_PRODUCT", message: `একই প্রোডাক্ট ডাবল আছে (${c} বার) — 'Fix Duplicate / Out-of-Stock' চাপুন।` });
  });
  expenses.forEach(ex => {
    const k = `${ex.date || ""}|${String(ex.title || "").trim().toLowerCase()}|${Number(ex.amount) || 0}`;
    expCounts[k] = (expCounts[k] || 0) + 1;
  });
  Object.entries(expCounts).forEach(([k, c]) => {
    if (c > 1) {
      const parts = k.split("|");
      alerts.push({ level: "warn", code: "DUP_EXPENSE", message: `ডুপ্লিকেট খরচ (${c} বার): ${parts[1]} (৳${parts[2]})` });
    }
  });
  if (lastSheetSyncState.at && !lastSheetSyncState.ok) {
    alerts.push({ level: "error", code: "SYNC_FAIL", message: `Google Sheet সিঙ্ক এরর (${lastSheetSyncState.action}): ${lastSheetSyncState.error}` });
  }
  return alerts;
}

async function pushToGoogleSheet(action, payload = {}) {
  const s = getSettings();
  const url = String(s.GOOGLE_SHEET_SYNC_URL || "").trim();
  if (!url || !/^https?:\/\//i.test(url)) return { ok: false, skipped: true };
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: ctrl.signal,
      body: JSON.stringify({ action, ...payload })
    });
    clearTimeout(timer);
    const txt = await res.text();
    let json = {};
    try { json = JSON.parse(txt); } catch {}
    lastSheetSyncState = { ok: res.ok && json?.ok !== false, action, at: new Date().toISOString(), error: json?.error || (res.ok ? "" : `HTTP ${res.status}`) };
    return { ok: res.ok, response: json, raw: txt };
  } catch (err) {
    console.error("Google Sheet sync error:", err?.message || err);
    lastSheetSyncState = { ok: false, action, at: new Date().toISOString(), error: err?.message || "Sync failed" };
    return { ok: false, error: err?.message || "Sync failed" };
  }
}

// Inventory Management System APIs (Enterprise Level)
const MASTER_SHEET_DEFAULTS = [
  { sku: "AUR-COS-001", legacySku: "AUR-SK-001", match: "low ph good morning", costPrice: 780, lowStockThreshold: 1, expiryDate: "2028-06-30", storageLocation: "Shelf-A1", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-COS-002", legacySku: "AUR-SK-002", match: "salicylic acid daily gentle", costPrice: 770, lowStockThreshold: 1, expiryDate: "2028-05-30", storageLocation: "Shelf-A1", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-TFS-003", legacySku: "AUR-SK-003", match: "rice water bright cleansing", costPrice: 750, lowStockThreshold: 1, expiryDate: "2028-04-15", storageLocation: "Shelf-A2", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-TFS-004", legacySku: "AUR-SK-004", match: "rice ceramide moisture cream", costPrice: 780, lowStockThreshold: 1, expiryDate: "2028-07-20", storageLocation: "Shelf-B1", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-ANU-005", legacySku: "AUR-SK-005", match: "rice milky toner", costPrice: 580, lowStockThreshold: 1, expiryDate: "2028-08-10", storageLocation: "Shelf-B2", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-IMF-006", legacySku: "AUR-SK-006", match: "im from rice toner", costPrice: 450, lowStockThreshold: 1, expiryDate: "2028-09-01", storageLocation: "Shelf-B2", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-COS-007", legacySku: "AUR-SK-007", match: "snail 92 all in one cream 50", costPrice: 650, lowStockThreshold: 1, expiryDate: "2028-06-15", storageLocation: "Shelf-B1", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-COS-008", legacySku: "AUR-SK-008", match: "snail 92 all in one cream 100", costPrice: 1200, lowStockThreshold: 1, expiryDate: "2028-06-15", storageLocation: "Shelf-B1", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-BOJ-009", legacySku: "AUR-SK-009", match: "dynasty cream", costPrice: 1500, lowStockThreshold: 1, expiryDate: "2028-10-12", storageLocation: "Shelf-B1", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-BOJ-010", legacySku: "AUR-SK-010", match: "relief sun aqua", costPrice: 1100, lowStockThreshold: 1, expiryDate: "2028-11-05", storageLocation: "Shelf-C1", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-SKI-011", legacySku: "AUR-SK-011", match: "hyalu-cica", costPrice: 1030, lowStockThreshold: 1, expiryDate: "2028-12-01", storageLocation: "Shelf-C1", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-APL-013", legacySku: "AUR-SK-013", match: "glutathione niacinamide body lotion", costPrice: 1030, lowStockThreshold: 1, expiryDate: "2028-07-01", storageLocation: "Shelf-D1", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-APL-014", legacySku: "AUR-SK-014", match: "glutathione niacinamide facial cream", costPrice: 650, lowStockThreshold: 1, expiryDate: "2028-07-01", storageLocation: "Shelf-B1", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-COS-015", legacySku: "AUR-SK-015", match: "acne pimple master patch", costPrice: 190, lowStockThreshold: 1, expiryDate: "2029-01-01", storageLocation: "Shelf-A1", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-DRA-016", legacySku: "AUR-SK-016", match: "345 relief cream", costPrice: 650, lowStockThreshold: 1, expiryDate: "2028-09-15", storageLocation: "Shelf-B1", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-SKI-017", legacySku: "AUR-SK-017", match: "light cleansing oil", costPrice: 450, lowStockThreshold: 1, expiryDate: "2028-10-10", storageLocation: "Shelf-A2", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-SKI-019", legacySku: "AUR-SK-019", match: "tone brightening capsule ampoule", costPrice: 600, lowStockThreshold: 1, expiryDate: "2028-11-15", storageLocation: "Shelf-B2", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-APL-020", legacySku: "AUR-SK-020", match: "glutathione niacinamide facial cleanser", costPrice: 600, lowStockThreshold: 1, expiryDate: "2028-07-01", storageLocation: "Shelf-A2", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-APL-021", legacySku: "AUR-SK-021", match: "glutathione niacinamide body wash", costPrice: 1050, lowStockThreshold: 1, expiryDate: "2028-07-01", storageLocation: "Shelf-D1", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-ANU-023", legacySku: "AUR-SK-023", match: "niacinamide 10% txa 4%", costPrice: 650, lowStockThreshold: 1, expiryDate: "2028-09-20", storageLocation: "Shelf-B2", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-ANU-024", legacySku: "AUR-SK-024", match: "azelaic acid 10", costPrice: 650, lowStockThreshold: 1, expiryDate: "2028-09-20", storageLocation: "Shelf-B2", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-KSE-025", legacySku: "AUR-SK-025", match: "seoul 1988 eye cream", costPrice: 1000, lowStockThreshold: 1, expiryDate: "2028-11-20", storageLocation: "Shelf-B1", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-ARE-026", legacySku: "AUR-SK-026", match: "vitamin c booster shot", costPrice: 480, lowStockThreshold: 1, expiryDate: "2028-10-15", storageLocation: "Shelf-B2", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-COS-027", legacySku: "AUR-SK-027", match: "snail 96 mucin power essence", costPrice: 1130, lowStockThreshold: 1, expiryDate: "2028-12-15", storageLocation: "Shelf-B2", supplier: "Skin Care BD Wholesale" },
  { sku: "AUR-NEL-031", legacySku: "AUR-SK-031", match: "underarm whitening cream", costPrice: 600, lowStockThreshold: 1, expiryDate: "2028-11-10", storageLocation: "Shelf-D1", supplier: "Skin Care BD Wholesale" }
];

app.get("/api/inventory", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const products = getProducts();
  const logs = readJson(INVENTORY_LOGS_FILE, []);
  const orders = readJson(ORDERS_FILE, []);

  // Auto-calculate live sales per product & total sales from orders
  const salesByProd = {};
  let totalSoldUnits = 0, totalSoldRevenue = 0, totalSoldCost = 0, totalOrdersCount = 0, totalCodCharges = 0;
  orders.forEach(o => {
    const ds = String(o.deliveryStatus || "").toUpperCase();
    if (ds === "CANCELLED" || ds === "RETURNED") return;
    totalOrdersCount += 1;
    if (String(o.paymentMethod || "").toUpperCase().includes("COD")) {
      totalCodCharges += Math.round((Number(o.total) || 0) * 0.01);
    }
    const items = Array.isArray(o.items) ? o.items : [];
    items.forEach(it => {
      const pid = it.id || it.productId;
      const qty = Math.max(1, Number(it.qty) || 1);
      const prod = products.find(p => p.id === pid);
      const unitSell = Number(it.price) || (prod ? ((Number(prod.offerPrice) > 0 && Number(prod.offerPrice) < Number(prod.price)) ? Number(prod.offerPrice) : Number(prod.price) || 0) : 0);
      const lineRev = Number(it.lineTotal) || (unitSell * qty);
      const unitCost = Number(it.costPrice) || (prod ? Number(prod.costPrice) || 0 : 0);
      const lineCost = Number(it.lineCost) || (unitCost * qty);
      totalSoldUnits += qty;
      totalSoldRevenue += lineRev;
      totalSoldCost += lineCost;
      if (pid) {
        if (!salesByProd[pid]) salesByProd[pid] = { soldQty: 0, soldRevenue: 0, soldCost: 0 };
        salesByProd[pid].soldQty += qty;
        salesByProd[pid].soldRevenue += lineRev;
        salesByProd[pid].soldCost += lineCost;
      }
    });
  });

  // Also include manual outward sales from inventory logs (channel sales like FB/IG/WA)
  logs.forEach(l => {
    if (l.type === "MANUAL_SALE" && l.productId) {
      const qty = Math.abs(Number(l.delta) || 0);
      const rev = Number(l.saleAmount) || 0;
      const cost = Number(l.costAmount) || 0;
      totalSoldUnits += qty;
      totalSoldRevenue += rev;
      totalSoldCost += cost;
      if (!salesByProd[l.productId]) salesByProd[l.productId] = { soldQty: 0, soldRevenue: 0, soldCost: 0 };
      salesByProd[l.productId].soldQty += qty;
      salesByProd[l.productId].soldRevenue += rev;
      salesByProd[l.productId].soldCost += cost;
    }
  });

  let totalUnits = 0, lowStockCount = 0, outOfStockCount = 0, healthyCount = 0, healthyUnits = 0, lowUnits = 0;
  let totalCostValue = 0, totalRetailValue = 0;
  const catMap = {};
  const brandMap = {};

  const enrichedProducts = products.map(p => {
    const st = Math.max(0, Number(p.stock) || 0);
    const thresh = Math.max(0, Number(p.lowStockThreshold ?? 2));
    const cost = Math.max(0, Number(p.costPrice) || 0);
    const sell = (Number(p.offerPrice) > 0 && Number(p.offerPrice) < Number(p.price)) ? Number(p.offerPrice) : (Number(p.price) || 0);
    const sInfo = salesByProd[p.id] || { soldQty: 0, soldRevenue: 0, soldCost: 0 };
    if (!p.excludeFromInventory) {
      totalUnits += st;
    totalCostValue += st * cost;
    totalRetailValue += st * sell;
    if (st === 0) outOfStockCount += 1;
    else if (st <= thresh) { lowStockCount += 1; lowUnits += st; }
    else { healthyCount += 1; healthyUnits += st; }

    const cat = String(p.category || "Uncategorized").trim();
    if (!catMap[cat]) catMap[cat] = { category: cat, skus: 0, units: 0, costValue: 0, retailValue: 0, soldQty: 0, soldRevenue: 0 };
    catMap[cat].skus += 1;
    catMap[cat].units += st;
    catMap[cat].costValue += st * cost;
    catMap[cat].retailValue += st * sell;
    catMap[cat].soldQty += sInfo.soldQty;
    catMap[cat].soldRevenue += sInfo.soldRevenue;

    const br = String(p.brand || "Other").trim();
    if (!brandMap[br]) brandMap[br] = { brand: br, skus: 0, units: 0, costValue: 0, lowAlerts: 0, soldQty: 0, soldRevenue: 0 };
    brandMap[br].skus += 1;
    brandMap[br].units += st;
    brandMap[br].costValue += st * cost;
    if (st <= thresh) brandMap[br].lowAlerts += 1;
    brandMap[br].soldQty += sInfo.soldQty;
    brandMap[br].soldRevenue += sInfo.soldRevenue;
    }

    return {
      ...p,
      soldQty: sInfo.soldQty,
      soldRevenue: sInfo.soldRevenue,
      soldProfit: Math.max(0, sInfo.soldRevenue - sInfo.soldCost)
    };
  });

  const expenses = readJson(EXPENSES_FILE, []);
  const manualExpenses = expenses.reduce((s, e) => s + (Math.max(0, Number(e.amount) || 0)), 0);
  const totalExpenses = manualExpenses + totalCodCharges;
  const expByCat = {};
  expenses.forEach(e => {
    const c = String(e.category || "Other").trim();
    expByCat[c] = (expByCat[c] || 0) + (Math.max(0, Number(e.amount) || 0));
  });
  const totalSoldProfit = Math.max(0, totalSoldRevenue - totalSoldCost);
  const potentialProfit = Math.max(0, totalRetailValue - totalCostValue);

  res.json({
    products: enrichedProducts.filter(p => !p.excludeFromInventory),
    preOrderProducts: enrichedProducts.filter(p => p.excludeFromInventory),
    logs,
    expenses,
    expenseByCategory: Object.entries(expByCat).map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount),
    categorySummary: Object.values(catMap).sort((a, b) => b.costValue - a.costValue),
    brandSummary: Object.values(brandMap).sort((a, b) => b.costValue - a.costValue),
    sheetSummary: readJson(SHEET_SUMMARY_FILE, null),
    alerts: buildInventoryAlerts(enrichedProducts, orders, expenses),
    lastSyncState: lastSheetSyncState,
    healthSummary: { healthyCount, healthyUnits, lowStockCount, lowUnits, outOfStockCount },
    summary: {
      totalSkus: products.filter(p => !p.excludeFromInventory).length,
      totalUnits,
      lowStockCount,
      outOfStockCount,
      totalCostValue: Math.round(totalCostValue),
      totalRetailValue: Math.round(totalRetailValue),
      potentialProfit: Math.round(potentialProfit),
      totalSoldUnits,
      totalSoldRevenue: Math.round(totalSoldRevenue),
      totalSoldProfit: Math.round(totalSoldProfit),
      totalExpenses: Math.round(totalExpenses),
      manualExpenses: Math.round(manualExpenses),
      totalCodCharges: Math.round(totalCodCharges),
      netProfitAfterExpenses: Math.round(totalSoldProfit - totalExpenses),
      potentialNetAfterExpenses: Math.round(potentialProfit - totalExpenses),
      startingCapital: Math.max(0, Number(getSettings().STARTING_CAPITAL ?? 50000) || 50000),
      currentBusinessValue: Math.round((Number(getSettings().STARTING_CAPITAL ?? 50000) || 50000) + (totalSoldProfit - totalExpenses)),
      businessGrowthAmount: Math.round(totalSoldProfit - totalExpenses),
      totalPropertyCost: Math.round(Math.max(0, totalCostValue + (totalSoldProfit - totalExpenses))),
      totalPropertyRetail: Math.round(Math.max(0, totalRetailValue + (totalSoldProfit - totalExpenses))),
      totalOrdersCount
    }
  });
});


app.post("/api/inventory/push-to-sheet", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const products = getProducts();
  const orders = readJson(ORDERS_FILE, []);
  const salesMap = {};
  orders.forEach(o => {
    const ds = String(o.deliveryStatus || "").toUpperCase();
    if (ds === "CANCELLED" || ds === "RETURNED") return;
    (Array.isArray(o.items) ? o.items : []).forEach(it => {
      const pid = it.id || it.productId;
      if (pid) salesMap[pid] = (salesMap[pid] || 0) + (Math.max(1, Number(it.qty) || 1));
    });
  });
  const enriched = products.filter(p => !p.excludeFromInventory).map(p => ({ ...p, soldQty: salesMap[p.id] || 0 }));
  const result = await pushToGoogleSheet(req.body?.action || "FULL_SYNC", { products: enriched });
  res.json(result);
});

function deduplicateProductsList(products) {
  const normTxt = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const kept = [];
  let removed = 0;
  products.forEach(p => {
    const pSku = String(p.sku || "").trim().toLowerCase();
    const pFull = normTxt(`${p.name || ""} ${p.size || ""}`);
    const pBase = normTxt(p.name || "");
    const dupIdx = kept.findIndex(k => {
      const kSku = String(k.sku || "").trim().toLowerCase();
      const kFull = normTxt(`${k.name || ""} ${k.size || ""}`);
      const kBase = normTxt(k.name || "");
      if (pSku && kSku && pSku === kSku) return true;
      if (pFull && kFull && pFull === kFull) return true;
      if (pBase && kBase && pBase === kBase && (!p.size || !k.size || normTxt(p.size) === normTxt(k.size))) return true;
      return false;
    });
    if (dupIdx === -1) {
      kept.push(p);
    } else {
      const k = kept[dupIdx];
      // Merge richer fields & keep higher stock if one was zeroed out
      if (!k.imageUrl && p.imageUrl) k.imageUrl = p.imageUrl;
      if ((!k.images || !k.images.length) && Array.isArray(p.images) && p.images.length) k.images = p.images;
      if (!k.desc && p.desc) k.desc = p.desc;
      if (!k.ingredients && p.ingredients) k.ingredients = p.ingredients;
      if (!k.howToUse && p.howToUse) k.howToUse = p.howToUse;
      if (!k.skinType && p.skinType) k.skinType = p.skinType;
      if (Number(p.stock) > Number(k.stock)) k.stock = Number(p.stock);
      if (Number(p.costPrice) > 0 && !Number(k.costPrice)) k.costPrice = Number(p.costPrice);
      if (Number(p.price) > 0 && !Number(k.price)) k.price = Number(p.price);
      if (String(k.id || "").startsWith("AUR-GS-") && !String(p.id || "").startsWith("AUR-GS-")) {
        k.id = p.id;
      }
      removed += 1;
    }
  });
  return { products: kept, removed };
}

function parseSheetDateIso(dStr) {
  const s = String(dStr || "").trim();
  if (!s) return new Date().toISOString();
  const dmy = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if (dmy) {
    const a = Number(dmy[1]), b = Number(dmy[2]), y = Number(dmy[3]);
    // Support dd/MM/yyyy (or MM/dd/yyyy if b > 12)
    const day = b > 12 ? b : a;
    const mon = b > 12 ? a : b;
    const dt = new Date(Date.UTC(y, Math.max(0, mon - 1), day, 6, 0, 0));
    if (!Number.isNaN(dt.getTime())) return dt.toISOString();
  }
  const dt2 = new Date(s);
  return Number.isNaN(dt2.getTime()) ? new Date().toISOString() : dt2.toISOString();
}

function applySheetImportData(payload, opts = {}) {
  const isSummaryRow = (txt) => {
    const t = String(txt || "").trim();
    return !t || t.includes("সর্বমোট") || t.includes("মোট হিসাব") || t.toLowerCase() === "grand total";
  };
  const incomingProds = (Array.isArray(payload?.products) ? payload.products : []).filter(p => !isSummaryRow(p.name) && String(p.sku || "").trim() !== "");
  const incomingSales = (Array.isArray(payload?.sales) ? payload.sales : []).filter(s => !isSummaryRow(s.productName) && String(s.orderRef || "").trim() !== "" && !String(s.orderRef).includes("সর্বমোট"));
  const incomingExps = Array.isArray(payload?.expenses) ? payload.expenses : [];

  const deduped = deduplicateProductsList(getProducts());
  const products = deduped.products;
  let updated = 0, created = 0, pruned = 0;
  const matchedIds = new Set();
  incomingProds.forEach(item => {
    const sku = String(item.sku || "").trim();
    const name = String(item.name || "").trim();
    if (!name && !sku) return;
    const normTxt = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const getSzTok = s => { const m = String(s || "").toLowerCase().match(/(\d+\s*(?:ml|gm|g|pcs|pc|pack|tablets|tab))/); return m ? m[1].replace(/\s+/g, "").replace(/gm$/i, "g").replace(/pcs$/i, "pc") : ""; };
    const inSize = String(item.size || "").trim() || getSzTok(name);
    const inSzTok = getSzTok(inSize || name);
    const inFull = normTxt(inSize && !name.toLowerCase().includes(inSize.toLowerCase()) ? `${name} ${inSize}` : name);
    const inNorm = normTxt(name);
    const normSheetMedia = (u) => {
      const s = String(u || "").trim();
      if (!s || !/^https?:\/\//i.test(s)) return "";
      const dm1 = s.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
      const dm2 = s.match(/drive\.google\.com\/(?:open|uc)\?[^#]*id=([a-zA-Z0-9_-]+)/);
      const did = (dm1 && dm1[1]) || (dm2 && dm2[1]);
      return did ? `https://lh3.googleusercontent.com/d/${did}` : s;
    };
    const inImgs = []
      .concat(Array.isArray(item.images) ? item.images : [])
      .concat(item.imageUrl ? [item.imageUrl] : [])
      .concat(item.image ? [item.image] : [])
      .map(normSheetMedia)
      .filter((v, i, a) => v && a.indexOf(v) === i);
    const inBotImgs = []
      .concat(Array.isArray(item.botRealImages) ? item.botRealImages : [])
      .concat(Array.isArray(item.botImages) ? item.botImages : [])
      .map(normSheetMedia)
      .filter((v, i, a) => v && a.indexOf(v) === i);
    const inBotVid = normSheetMedia(item.botRealVideoUrl || item.botVideo || "");
    const stripSizeWords = (s) => String(s || "").toLowerCase().replace(/\b\d+(?:\.\d+)?\s*(?:ml|gm|g|pcs|pc|pack|tablets|tab)\b/gi, "").replace(/[^a-z0-9\s]/g, " ").trim().split(/\s+/).filter(w => w.length >= 2);
    const inWords = stripSizeWords(name);

    const idx = products.findIndex(p => {
      const pSzTok = getSzTok(p.size || p.name);
      if (inSzTok && pSzTok && inSzTok !== pSzTok) return false;
      if (sku && (String(p.sku || "").toLowerCase() === sku.toLowerCase() || String(p.id || "").toLowerCase() === sku.toLowerCase())) return true;
      if (name && String(p.name || "").toLowerCase() === name.toLowerCase() && (!inSzTok || !pSzTok || inSzTok === pSzTok)) return true;
      const pBase = normTxt(p.name);
      const pFull = normTxt(`${p.name || ""} ${p.size || ""}`);
      if (inFull && pFull && inFull === pFull) return true;
      const pWords = stripSizeWords(p.name);
      if (inWords.length >= 3 && pWords.length >= 3) {
        const pSet = new Set(pWords);
        const common = inWords.filter(w => pSet.has(w)).length;
        const minLen = Math.min(inWords.length, pWords.length);
        if (common >= minLen && Math.abs(inWords.length - pWords.length) <= 2) return true;
      }
      if (!inSzTok && !pSzTok && inNorm && pBase && (inNorm === pBase || (pBase.length >= 10 && inNorm.includes(pBase)) || (inNorm.length >= 10 && pBase.includes(inNorm)))) return true;
      return false;
    });
    if (idx !== -1) {
      const p = products[idx];
      if (name) p.name = name;
      if (inSize) p.size = inSize;
      if (item.stock !== undefined && !Number.isNaN(Number(item.stock))) p.stock = Math.max(0, Number(item.stock));
      if (Number(item.costPrice) > 0) p.costPrice = Number(item.costPrice);
      if (Number(item.price) > 0) p.price = Number(item.price);
      if (item.offerPrice !== undefined) {
        const effReg = Number(item.price) > 0 ? Number(item.price) : Number(p.price || 0);
        const op = Number(item.offerPrice) || 0;
        p.offerPrice = (op > 0 && effReg > 0 && op < effReg) ? op : null;
      }
      if (item.lowStockThreshold !== undefined) p.lowStockThreshold = Math.max(0, Number(item.lowStockThreshold));
      if (item.expiryDate) p.expiryDate = String(item.expiryDate).trim();
      if (item.storageLocation) p.storageLocation = String(item.storageLocation).trim();
      if (sku) p.sku = sku;
      if (item.brand && String(item.brand).trim()) p.brand = String(item.brand).trim();
      if (item.category && String(item.category).trim() && String(item.category).trim() !== "Other") p.category = String(item.category).trim();
      if (inImgs.length > 0) {
        p.images = inImgs;
        p.imageUrl = inImgs[0];
      }
      if (inBotImgs.length > 0) p.botRealImages = inBotImgs;
      if (inBotVid) p.botRealVideoUrl = inBotVid;
      matchedIds.add(p.id);
      updated += 1;
    } else if (name) {
      const detectBrandFromName = (nm) => {
        const t = String(nm || "").toLowerCase();
        const map = [
          [/\bcosrx\b/, "COSRX"], [/\b(beauty of joseon|boj)\b/, "Beauty of Joseon"],
          [/\bskin\s*1004\b/, "SKIN1004"], [/\bthe face shop\b/, "The Face Shop"],
          [/\banua\b/, "ANUA"], [/\baplb\b/, "APLB"], [/\bi'?m\s*from\b/, "I'm From"],
          [/\bdr\.?\s*althea\b/, "Dr. Althea"], [/\bksecret\b/, "KSecret"],
          [/\barencia\b/, "Arencia"], [/\bnella\b/, "Nella"], [/\bdabo\b/, "DABO"],
          [/\bsome\s*by\s*mi\b/, "Some By Mi"], [/\btorriden\b/, "Torriden"],
          [/\bround\s*lab\b/, "Round Lab"], [/\bmixsoon\b/, "Mixsoon"], [/\bmedicube\b/, "Medicube"]
        ];
        for (const [re, b] of map) if (re.test(t)) return b;
        return String(nm || "").trim().split(/\s+/)[0] || "Aureva";
      };
      const detectCatFromName = (nm) => {
        const t = String(nm || "").toLowerCase();
        if (/sunscreen|sun\s*serum|sun\s*cream|spf|relief\s*sun/.test(t)) return "Sunscreen";
        if (/eye\s*cream|eye\s*serum/.test(t)) return "Eye Cream";
        if (/body\s*lotion|body\s*wash|underarm|body\s*cream/.test(t)) return "Body Care";
        if (/cleanser|cleansing\s*foam|cleansing\s*oil|face\s*wash/.test(t)) return "Cleanser";
        if (/toner|mist/.test(t)) return "Toner";
        if (/serum|ampoule|essence|booster/.test(t)) return "Serum";
        if (/cream|moisturizer|lotion/.test(t)) return "Cream";
        if (/patch|acne|pimple/.test(t)) return "Treatment";
        if (/tablet|capsule|supplement/.test(t)) return "Supplement";
        return "Serum";
      };
      const szMatch = String(name).match(/(\d+\s*(?:ml|gm|g|pcs|pc|pack|tablets|tab))/i);
      const brand = String(item.brand || "").trim() || detectBrandFromName(name);
      const category = String(item.category || "").trim() || detectCatFromName(name);
      const size = String(item.size || "").trim() || (szMatch ? szMatch[1] : "");
      const autoSku = sku || generateReadableSku({ brand, name, size }, products);
      const newId = (!products.some(p => String(p.id || "").toUpperCase() === autoSku.toUpperCase())) ? autoSku : generateStructuredSku({ brand }, products);
      products.push({
        id: newId,
        sku: autoSku,
        name,
        brand,
        category,
        size,
        price: Number(item.price) || 0,
        offerPrice: (Number(item.offerPrice) > 0 && Number(item.offerPrice) < (Number(item.price) || 0)) ? Number(item.offerPrice) : null,
        costPrice: Number(item.costPrice) || 0,
        stock: Math.max(0, Number(item.stock) || 0),
        lowStockThreshold: Math.max(0, Number(item.lowStockThreshold ?? 2)),
        supplier: String(item.supplier || "").trim(),
        expiryDate: String(item.expiryDate || "").trim(),
        storageLocation: String(item.storageLocation || "").trim(),
        imageUrl: inImgs[0] || "",
        images: inImgs,
        botRealImages: inBotImgs,
        botRealVideoUrl: inBotVid,
        desc: "", ingredients: "", howToUse: "", skinType: ""
      });
      matchedIds.add(newId);
      created += 1;
    }
  });
  let finalProducts = products;
  if (opts.pruneToSheet && incomingProds.length > 0 && matchedIds.size > 0) {
    const beforeLen = products.length;
    finalProducts = products.filter(p => (matchedIds.has(p.id) || p.excludeFromInventory) && !isSummaryRow(p.name));
    pruned = beforeLen - finalProducts.length;
  }
  if (incomingProds.length) writeJson(PRODUCTS_FILE, finalProducts);

  // Import/sync sheet orders (remove deleted sheet orders & any সর্বমোট ghost orders)
  let importedOrders = 0;
  {
    let orders = readJson(ORDERS_FILE, []).filter(o => !String(o.itemsSummary || "").includes("সর্বমোট") && !String(o.orderRef || "").startsWith("SHEET-"));
    const grouped = {};
    incomingSales.forEach(s => {
      const ref = String(s.orderRef || "").trim();
      if (!ref) return;
      if (!grouped[ref]) grouped[ref] = [];
      grouped[ref].push(s);
    });
    if (opts.pruneToSheet || payload?.source === "google_sheet") {
      const activeSheetRefs = new Set(Object.keys(grouped).map(r => r.toUpperCase()));
      orders = orders.filter(o => {
        const refU = String(o.orderRef || "").toUpperCase();
        if (o.importedFromSheet && !activeSheetRefs.has(refU)) return false;
        return true;
      });
    }
    Object.entries(grouped).forEach(([ref, rows]) => {
      const delAt = RECENTLY_DELETED_ORDER_REFS.get(ref.toUpperCase());
      if (delAt && Date.now() - delAt < 10 * 60 * 1000) return;
      const existingIdx = orders.findIndex(o => String(o.orderRef || "").toUpperCase() === ref.toUpperCase());
      if (existingIdx !== -1) {
        // Update status/total if it's a sheet-imported order
        if (orders[existingIdx].importedFromSheet) {
          const first = rows[0];
          const stLower = String(first.deliveryStatus || "").toLowerCase();
          const isDeliv = stLower.includes("ডেলিভার") || stLower.includes("deliver") || stLower.includes("paid") || stLower.includes("পেইড");
          orders[existingIdx].deliveryStatus = isDeliv ? "DELIVERED" : "PENDING";
          orders[existingIdx].paymentStatus = isDeliv ? "PAID" : "PENDING_COD";
        }
        return;
      }
      const first = rows[0];
      const items = rows.map(r => {
        const matched = products.find(p => String(p.name || "").toLowerCase() === String(r.productName || "").toLowerCase());
        const qty = Math.max(1, Number(r.qty) || 1);
        const unitSell = Number(r.unitPrice) || 0;
        const unitCost = matched ? (Number(matched.costPrice) || 0) : 0;
        return {
          id: matched ? matched.id : ("SHEET-ITEM-" + Math.random().toString(36).slice(2, 6)),
          name: r.productName || matched?.name || "",
          brand: matched?.brand || "",
          qty,
          price: unitSell,
          lineTotal: Number(r.itemTotal) || (unitSell * qty),
          costPrice: unitCost,
          lineCost: unitCost * qty
        };
      });
      const subtotal = items.reduce((sum, it) => sum + (Number(it.lineTotal) || 0), 0);
      const deliv = Number(first.deliveryCharge) || 0;
      const stLower = String(first.deliveryStatus || "").toLowerCase();
      const isDeliv = stLower.includes("ডেলিভার") || stLower.includes("deliver") || stLower.includes("paid") || stLower.includes("পেইড");
      orders.push({
        orderRef: ref,
        paymentMethod: first.paymentMethod || "COD",
        paymentStatus: isDeliv ? "PAID" : "PENDING_COD",
        deliveryStatus: isDeliv ? "DELIVERED" : "PENDING",
        name: first.customerName || "Customer",
        phone: first.phone || "",
        address: first.address || "",
        items,
        itemsSummary: items.map(i => `${i.name} x${i.qty}`).join(", "),
        subtotal,
        deliveryCharge: deliv,
        discount: 0,
        total: Number(first.total) || (subtotal + deliv),
        sourceLabel: first.tracking || "Google Sheet",
        stockRestored: false,
        importedFromSheet: true,
        createdAt: parseSheetDateIso(first.date)
      });
      importedOrders += 1;
    });
    writeJson(ORDERS_FILE, orders);
  }

  // Import sheet expenses without duplicating
  let importedExpenses = 0;
  if (incomingExps.length) {
    const exps = readJson(EXPENSES_FILE, []);
    incomingExps.forEach(ex => {
      const title = String(ex.title || "").trim();
      const amt = Math.max(0, Number(ex.amount) || 0);
      if (!title || amt <= 0) return;
      const key = `${ex.date || ""}|${title.toLowerCase()}|${amt}`;
      const exists = exps.some(e => `${e.date || ""}|${String(e.title || "").toLowerCase()}|${Number(e.amount) || 0}` === key);
      if (!exists) {
        exps.push({
          id: "EXP-GS-" + Date.now().toString().slice(-5) + "-" + Math.random().toString(36).slice(2, 5),
          date: String(ex.date || getDhakaDateStr()).trim(),
          category: String(ex.category || "Other").trim(),
          title,
          amount: amt,
          note: String(ex.note || "").trim(),
          createdAt: new Date().toISOString()
        });
        importedExpenses += 1;
      }
    });
    if (importedExpenses > 0) writeJson(EXPENSES_FILE, exps);
  }

  if (payload?.sheetSummary && typeof payload.sheetSummary === "object") {
    writeJson(SHEET_SUMMARY_FILE, payload.sheetSummary);
  }
  return { status: "success", updated, created, pruned, importedOrders, importedExpenses };
}

app.post("/api/inventory/sheet-webhook", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const prune = req.body?.source === "google_sheet" && Array.isArray(req.body?.products) && req.body.products.length > 0;
  const result = applySheetImportData(req.body || {}, { pruneToSheet: prune });
  res.json(result);
});

app.post("/api/inventory/pull-from-sheet", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const pullRes = await pushToGoogleSheet("PULL_ALL", {});
  if (!pullRes.ok || !pullRes.response) return res.status(400).json({ ok: false, error: pullRes.error || "Could not pull data from Google Sheet" });
  const imported = applySheetImportData(pullRes.response, { pruneToSheet: true });
  res.json({ ok: true, ...imported });
});



app.post("/api/inventory/move-to-inventory/:id", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const products = getProducts();
  const prod = products.find(p => p.id === req.params.id);
  if (!prod) return res.status(404).json({ error: "Product not found" });
  const prevStock = Math.max(0, Number(prod.stock) || 0);
  const addQty = Math.max(1, Number(req.body?.qty ?? req.body?.stock ?? 1));
  prod.excludeFromInventory = false;
  prod.stock = prevStock + addQty;
  if (Number(req.body?.costPrice) > 0) prod.costPrice = Number(req.body.costPrice);
  writeJson(PRODUCTS_FILE, products);
  const logEntry = {
    productId: prod.id,
    sku: prod.sku || "",
    productName: `${prod.brand ? prod.brand + " " : ""}${prod.name || ""}${prod.size ? " (" + prod.size + ")" : ""}`.trim(),
    type: "RESTOCK",
    delta: addQty,
    previousStock: prevStock,
    newStock: prod.stock,
    unitCost: Number(prod.costPrice) || 0,
    totalBill: addQty * (Number(prod.costPrice) || 0),
    note: "Moved from Pre-Order to Live Inventory"
  };
  appendInventoryLog(logEntry);
  notifyBackInStockWaiters(prod, prevStock, prod.stock);
  await pushToGoogleSheet("INWARD_RESTOCK", { products: [prod], log: logEntry });
  res.json({ status: "success", product: prod });
});

app.post("/api/inventory/regenerate-readable-skus", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const products = getProducts();
  const updatedList = [];
  products.forEach(p => {
    const newSku = generateReadableSku({ brand: p.brand, name: p.name, size: p.size }, products, p.id);
    p.sku = newSku;
    updatedList.push({ id: p.id, name: p.name, size: p.size || "", sku: newSku });
  });
  writeJson(PRODUCTS_FILE, products);
  await pushToGoogleSheet("UPDATE_SKUS", { products: updatedList });
  res.json({ status: "success", count: updatedList.length, products: updatedList });
});

app.post("/api/inventory/cleanup-duplicates", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const { products, removed } = deduplicateProductsList(getProducts());
  writeJson(PRODUCTS_FILE, products);
  res.json({ status: "success", removed, total: products.length });
});

app.post("/api/orders/manual", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const { name, phone, address, channel, paymentMethod, deliveryStatus, deliveryCharge, items, note, bookCourier, courierProvider } = req.body || {};
  const rawItems = Array.isArray(items) ? items : [];
  if (!name || !rawItems.length) return res.status(400).json({ error: "Customer name and at least 1 product are required." });

  const orderRef = getNextSequentialOrderRef("SOC");
  const enrichedItems = enrichOrderItems(rawItems, orderRef);
  const subtotal = enrichedItems.reduce((s, it) => s + ((Number(it.price) || 0) * (Number(it.qty) || 1)), 0);
  const deliv = Math.max(0, Number(deliveryCharge) || 0);
  const total = subtotal + deliv;
  const ds = String(deliveryStatus || "DELIVERED").toUpperCase();
  const orders = readJson(ORDERS_FILE, []);
  const rec = {
    orderRef,
    paymentMethod: String(paymentMethod || "COD").trim(),
    paymentStatus: ds === "DELIVERED" ? "PAID" : "PENDING_COD",
    deliveryStatus: ds,
    deliveredAt: ds === "DELIVERED" ? new Date().toISOString() : undefined,
    name: String(name).trim(),
    phone: String(phone || "").trim(),
    address: String(address || "").trim(),
    items: enrichedItems.map(it => ({ ...it, lineTotal: (Number(it.price) || 0) * (Number(it.qty) || 1) })),
    itemsSummary: enrichedItems.map(i => `${i.name || i.id} x${i.qty}`).join(", "),
    subtotal,
    deliveryCharge: deliv,
    discount: 0,
    total,
    sourceLabel: String(channel || "Facebook Page").trim(),
    note: String(note || "").trim(),
    createdAt: new Date().toISOString()
  };
  orders.unshift(rec);
  writeJson(ORDERS_FILE, orders);
  let courierResult = null;
  if (bookCourier) {
    try {
      courierResult = await bookOrderWithCourier(orderRef, courierProvider || undefined);
      if (courierResult?.booked && courierResult?.courier) rec.courier = courierResult.courier;
    } catch {}
  }
  pushToGoogleSheet("ORDER_SALE", {
    orderRef,
    customerName: rec.name,
    phone: rec.phone,
    address: rec.address,
    deliveryCharge: deliv,
    total,
    paymentMethod: rec.paymentMethod,
    deliveryStatus: ds === "DELIVERED" ? "ডেলিভার্ড & পেইড" : "পেন্ডিং",
    tracking: rec.courier?.trackingCode ? `${rec.courier.provider}: ${rec.courier.trackingCode}` : rec.sourceLabel,
    channel: rec.sourceLabel,
    items: rec.items,
    products: getProducts()
  });
  res.json({ status: "success", order: rec, courierResult });
});

app.get("/api/expenses", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  res.json(readJson(EXPENSES_FILE, []));
});

app.post("/api/expenses", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const { date, category, title, amount, note } = req.body || {};
  const amt = Math.max(0, Number(amount) || 0);
  if (!title || amt <= 0) return res.status(400).json({ error: "Title and positive amount are required." });
  const list = readJson(EXPENSES_FILE, []);
  const rec = {
    id: "EXP-" + Date.now() + "-" + Math.random().toString(36).slice(2, 5),
    date: String(date || getDhakaDateStr()).trim(),
    category: String(category || "Other").trim(),
    title: String(title).trim(),
    amount: amt,
    note: String(note || "").trim(),
    createdAt: new Date().toISOString()
  };
  list.unshift(rec);
  writeJson(EXPENSES_FILE, list);
  pushToGoogleSheet("EXPENSE_ADD", { expense: rec });
  res.json({ status: "success", expense: rec });
});

app.delete("/api/expenses/:id", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const list = readJson(EXPENSES_FILE, []).filter(e => e.id !== req.params.id);
  writeJson(EXPENSES_FILE, list);
  res.json({ status: "success" });
});

app.post("/api/inventory/sync-sheet-defaults", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const products = getProducts();
  let updated = 0;
  products.forEach(p => {
    const n = `${p.brand || ""} ${p.name || ""} ${p.size || ""}`.toLowerCase();
    const def = MASTER_SHEET_DEFAULTS.find(d => d.sku === p.sku || d.legacySku === p.sku || n.includes(d.match));
    if (def) {
      let touched = false;
      if (!Number(p.costPrice)) { p.costPrice = def.costPrice; touched = true; }
      if (p.lowStockThreshold === undefined || p.lowStockThreshold === null) { p.lowStockThreshold = def.lowStockThreshold; touched = true; }
      if (!p.expiryDate) { p.expiryDate = def.expiryDate; touched = true; }
      if (!p.storageLocation) { p.storageLocation = def.storageLocation; touched = true; }
      if (!p.supplier) { p.supplier = def.supplier; touched = true; }
      if (touched) updated += 1;
    }
  });
  writeJson(PRODUCTS_FILE, products);
  res.json({ status: "success", updated });
});

app.post("/api/inventory/adjust", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const { productId, mode, qty, type, costPrice, price, lowStockThreshold, supplier, expiryDate, storageLocation, batchNo, invoiceRef, qcStatus, channel, salePrice, note } = req.body || {};
  const products = getProducts();
  const idx = products.findIndex(p => p.id === productId);
  if (idx === -1) return res.status(404).json({ error: "Product not found" });
  const prod = products[idx];
  const prevStock = Math.max(0, Number(prod.stock) || 0);
  const q = Math.max(0, Number(qty) || 0);
  let nextStock = prevStock;
  if (mode === "add") nextStock = prevStock + q;
  else if (mode === "subtract") nextStock = Math.max(0, prevStock - q);
  else nextStock = q;
  prod.stock = nextStock;
  const rawNewCost = (costPrice !== undefined && costPrice !== "" && !Number.isNaN(Number(costPrice))) ? Math.max(0, Number(costPrice)) : null;
  if (rawNewCost !== null) {
    if (mode === "add" && prevStock > 0 && (Number(prod.costPrice) || 0) > 0 && q > 0) {
      prod.costPrice = Math.round(((prevStock * Number(prod.costPrice)) + (q * rawNewCost)) / (prevStock + q));
    } else {
      prod.costPrice = rawNewCost;
    }
  }
  if (price !== undefined && price !== "" && Number(price) > 0) prod.price = Number(price);
  if (lowStockThreshold !== undefined && lowStockThreshold !== "" && !Number.isNaN(Number(lowStockThreshold))) prod.lowStockThreshold = Math.max(0, Number(lowStockThreshold));
  if (supplier !== undefined && supplier !== "") prod.supplier = String(supplier).trim();
  if (expiryDate !== undefined && expiryDate !== "") prod.expiryDate = String(expiryDate).trim();
  if (storageLocation !== undefined && storageLocation !== "") prod.storageLocation = String(storageLocation).trim();
  if (batchNo !== undefined && batchNo !== "") prod.batchNo = String(batchNo).trim();
  writeJson(PRODUCTS_FILE, products);
  const delta = nextStock - prevStock;
  const sellUnit = Number(salePrice) || ((Number(prod.offerPrice) > 0 && Number(prod.offerPrice) < Number(prod.price)) ? Number(prod.offerPrice) : (Number(prod.price) || 0));
  const costUnit = (rawNewCost !== null ? rawNewCost : Number(prod.costPrice)) || 0;
  const logEntry = {
    productId: prod.id,
    sku: prod.sku || "",
    productName: `${prod.brand ? prod.brand + " " : ""}${prod.name || ""}${prod.size ? " (" + prod.size + ")" : ""}`.trim(),
    type: String(type || (delta >= 0 ? "RESTOCK" : "ADJUSTMENT")).toUpperCase(),
    delta,
    previousStock: prevStock,
    newStock: nextStock,
    unitCost: costUnit,
    totalBill: (type === "RESTOCK" ? q * costUnit : 0),
    saleAmount: (type === "MANUAL_SALE" ? q * sellUnit : 0),
    costAmount: (type === "MANUAL_SALE" ? q * costUnit : 0),
    supplier: String(supplier || prod.supplier || "").trim(),
    invoiceRef: String(invoiceRef || "").trim(),
    batchNo: String(batchNo || prod.batchNo || "").trim(),
    expiryDate: String(expiryDate || prod.expiryDate || "").trim(),
    qcStatus: String(qcStatus || "পাসড").trim(),
    channel: String(channel || "").trim(),
    note: String(note || "").trim() || (mode === "add" ? "Stock Inward / Restock" : mode === "subtract" ? "Stock Outward / Deduction" : "Stock Count Audit")
  };
  appendInventoryLog(logEntry);
  pushToGoogleSheet(logEntry.type === "RESTOCK" ? "INWARD_RESTOCK" : "INVENTORY_UPDATE", { products: [prod], log: logEntry });
  res.json({ status: "success", product: prod, log: logEntry });
});

app.post("/api/inventory/bulk-update", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const updates = Array.isArray(req.body?.updates) ? req.body.updates : [];
  if (!updates.length) return res.status(400).json({ error: "No updates provided" });
  const products = getProducts();
  let updatedCount = 0;
  updates.forEach(u => {
    const prod = products.find(p => p.id === u.id);
    if (!prod) return;
    const prevStock = Math.max(0, Number(prod.stock) || 0);
    if (u.stock !== undefined && u.stock !== "" && !Number.isNaN(Number(u.stock))) {
      const nextStock = Math.max(0, Number(u.stock));
      if (nextStock !== prevStock) {
        prod.stock = nextStock;
        appendInventoryLog({
          productId: prod.id,
          sku: prod.sku || "",
          productName: `${prod.brand ? prod.brand + " " : ""}${prod.name || ""}${prod.size ? " (" + prod.size + ")" : ""}`.trim(),
          type: "ADJUSTMENT",
          delta: nextStock - prevStock,
          previousStock: prevStock,
          newStock: nextStock,
          note: "Inline Bulk Inventory Save"
        });
      }
    }
    if (u.costPrice !== undefined && u.costPrice !== "" && !Number.isNaN(Number(u.costPrice))) prod.costPrice = Math.max(0, Number(u.costPrice));
    if (u.lowStockThreshold !== undefined && u.lowStockThreshold !== "" && !Number.isNaN(Number(u.lowStockThreshold))) prod.lowStockThreshold = Math.max(0, Number(u.lowStockThreshold));
    if (u.supplier !== undefined) prod.supplier = String(u.supplier).trim();
    if (u.expiryDate !== undefined) prod.expiryDate = String(u.expiryDate).trim();
    if (u.storageLocation !== undefined) prod.storageLocation = String(u.storageLocation).trim();
    updatedCount += 1;
  });
  writeJson(PRODUCTS_FILE, products);
  res.json({ status: "success", updatedCount });
});

app.get("/api/health", (req, res) => {
  const s = getSettings();
  const isLive = String(s.SSLCOMMERZ_IS_LIVE).toLowerCase() === "true";
  res.json({
    ok: true,
    build: (() => {
      try {
        const pkgVer = JSON.parse(fs.readFileSync(path.join(__dirname, "package.json"), "utf-8")).version || "1.0.0";
        const commit = String(process.env.RENDER_GIT_COMMIT || "").trim().slice(0, 7);
        return process.env.BUILD_VERSION || (commit ? `v${pkgVer}-${commit}` : `v${pkgVer}`);
      } catch {
        return process.env.BUILD_VERSION || "live";
      }
    })(),
    deployedAt: (() => { try { return fs.statSync(__filename).mtime.toISOString(); } catch { return ""; } })(),
    gatewayConfigured: Boolean(s.SSLCOMMERZ_STORE_ID && s.SSLCOMMERZ_STORE_PASSWD && s.SSLCOMMERZ_STORE_ID !== "your_store_id"),
    couriersConfigured: getConfiguredCouriers(s),
    mode: isLive ? "LIVE" : "SANDBOX",
    permanentDb: hasUpstash()
  });
});

// Public Frontend Design Config
app.get("/api/site-config", (req, res) => {
  const cfg = readJson(SITE_CONFIG_FILE, {});
  const s = getSettings();
  const wa = String(s.WA_BOT_NUMBER || s.FOLLOWUP_WHATSAPP || cfg.whatsappNumber || "").trim();
  const waFloatingMsg = String(s.WA_FLOATING_MSG || "আসসালামু আলাইকুম! আমি Aureva Skincare-এর প্রোডাক্ট সম্পর্কে জানতে চাই।").trim();
  res.json({
    ...cfg,
    whatsappNumber: wa,
    whatsappFloatingMsg: waFloatingMsg,
    freeDeliveryThreshold: (s.FREE_DELIVERY_THRESHOLD === "" || s.FREE_DELIVERY_THRESHOLD === undefined || s.FREE_DELIVERY_THRESHOLD === null) ? 2500 : Math.max(0, Number(s.FREE_DELIVERY_THRESHOLD) || 0),
    prepaidFreeDelivery: String(s.PREPAID_FREE_DELIVERY ?? "true").toLowerCase() !== "false",
    routineBundleDiscountPercent: (s.ROUTINE_BUNDLE_DISCOUNT_PERCENT === "" || s.ROUTINE_BUNDLE_DISCOUNT_PERCENT === undefined || s.ROUTINE_BUNDLE_DISCOUNT_PERCENT === null) ? 5 : Math.max(0, Math.min(80, Number(s.ROUTINE_BUNDLE_DISCOUNT_PERCENT) || 0)),
    codAdvanceMode: String(s.COD_ADVANCE_MODE || "none").toLowerCase(),
    codAdvanceFixedAmount: Math.max(0, Number(s.COD_ADVANCE_FIXED_AMOUNT ?? 100))
  });
});

app.post("/api/site-config", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const current = readJson(SITE_CONFIG_FILE, {});
  const updated = { ...current, ...(req.body || {}) };
  writeJson(SITE_CONFIG_FILE, updated);
  res.json({ status: "success", config: updated });
});

app.delete("/api/site-config", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  writeJson(SITE_CONFIG_FILE, {});
  res.json({ status: "success" });
});

// Public Products API
app.get("/api/products", (req, res) => {
  if (req.query.full === "1") {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  }
  const list = getProducts();
  res.json(req.query.full === "1" ? list : slimProductsForStorefront(list));
});

// Admin Product Management (Add & Delete)
function generateStructuredSku({ brand }, products) {
  const brandMap = {
    "cosrx": "COS", "skin1004": "SKI", "beauty of joseon": "BOJ", "anua": "ANU",
    "aplb": "APL", "the face shop": "TFS", "i'm from": "IMF", "dr. althea": "ALH",
    "ksecret": "KSC", "arencia": "ARE", "nella": "NEL"
  };
  const cb = String(brand || "").trim().toLowerCase();
  const bCode = brandMap[cb] || cb.replace(/[^a-z0-9]/g, "").slice(0, 3).toUpperCase() || "GEN";

  let maxNum = 0;
  const existing = new Set();
  (Array.isArray(products) ? products : []).forEach(p => {
    const id = String(p.id || "").trim().toUpperCase();
    existing.add(id);
    const m = id.match(/^AUR-[A-Z0-9]+-(\d+)$/);
    if (m) {
      const n = Number(m[1]);
      if (n > maxNum) maxNum = n;
    }
  });
  let next = maxNum + 1;
  let candidate = `AUR-${bCode}-${String(next).padStart(3, "0")}`;
  while (existing.has(candidate)) {
    next++;
    candidate = `AUR-${bCode}-${String(next).padStart(3, "0")}`;
  }
  return candidate;
}

function generateReadableSku({ brand, name, size }, products = [], excludeId = "") {
  const brandAliases = {
    "cosrx": "COSRX",
    "skin1004": "SK1004",
    "beauty of joseon": "BOJ",
    "anua": "ANUA",
    "aplb": "APLB",
    "the face shop": "TFS",
    "i'm from": "IMFROM",
    "im from": "IMFROM",
    "dr. althea": "ALTHEA",
    "ksecret": "KSEC",
    "arencia": "AREN",
    "nella": "NELLA",
    "dabo": "DABO"
  };
  const cb = String(brand || "").trim().toLowerCase();
  const bCode = brandAliases[cb] || String(brand || "AUR").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5) || "AUR";

  let cleanName = String(name || "").trim();
  if (brand) {
    cleanName = cleanName.replace(new RegExp(String(brand).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "ig"), " ");
  }
  let sz = String(size || "").trim();
  if (!sz) {
    const m = cleanName.match(/(\d+\s*(?:ml|gm|g|pcs|pc|pack|tablets|tab))/i);
    if (m) sz = m[1];
  }
  cleanName = cleanName.replace(/(\d+\s*(?:ml|gm|g|pcs|pc|pack|tablets|tab|mg))/ig, " ");
  const stopWords = new Set(["the", "and", "with", "for", "all", "in", "one", "pack", "with"]);
  const words = cleanName.toUpperCase().replace(/[^A-Z0-9\s]/g, " ").trim().split(/\s+/).filter(Boolean);
  const keyWords = words.filter(w => !stopWords.has(w.toLowerCase()));
  const chosen = (keyWords.length ? keyWords : words).slice(0, 6);
  const pCode = chosen.map(w => /^\d+$/.test(w) ? w : w[0]).join("") || "ITEM";

  const szCode = sz ? sz.toUpperCase().replace(/\s+/g, "").replace("TABLETS", "TAB").replace("PATCHES", "PCS") : "";
  const baseSku = [bCode, pCode, szCode].filter(Boolean).join("-");

  const used = new Set(products.filter(p => p.id !== excludeId).map(p => String(p.sku || "").toUpperCase()));
  if (!used.has(baseSku)) return baseSku;
  let n = 2;
  while (used.has(`${baseSku}-${n}`)) n++;
  return `${baseSku}-${n}`;
}


app.post("/api/products/bulk-discount", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });

  const { scope = "all", category = "", discountPercent = 0 } = req.body || {};
  const pct = Math.max(0, Math.min(95, Number(discountPercent) || 0));
  const targetCat = String(category || "").trim().toLowerCase();

  if (scope === "category" && !targetCat) {
    return res.status(400).json({ status: "error", message: "Please select a category." });
  }

  const products = getProducts();
  const updatedForSheet = [];
  let updatedCount = 0;

  products.forEach(p => {
    const pCat = String(p.category || "").trim().toLowerCase();
    const matches = scope === "all" || (scope === "category" && pCat === targetCat);
    if (!matches) return;

    const regPrice = Number(p.price) || 0;
    if (regPrice <= 0) return;

    if (pct <= 0) {
      p.offerPrice = null;
    } else {
      const calcOffer = Math.round(regPrice * (1 - pct / 100));
      p.offerPrice = (calcOffer > 0 && calcOffer < regPrice) ? calcOffer : null;
    }
    updatedCount += 1;
    if (!p.excludeFromInventory) {
      updatedForSheet.push({ ...p, discountPercent: pct });
    }
  });

  writeJson(PRODUCTS_FILE, products);
  if (updatedForSheet.length > 0) {
    pushToGoogleSheet("PRODUCT_SYNC", { products: updatedForSheet });
  }

  res.json({
    status: "success",
    updatedCount,
    scope,
    category: scope === "category" ? category : "ALL",
    discountPercent: pct
  });
});

app.post("/api/products/bulk", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });

  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (items.length === 0) return res.status(400).json({ error: "No product rows found." });

  const products = getProducts();
  const norm = (v) => String(v || "").trim().toLowerCase().replace(/\s+/g, " ");
  let maxNum = 0;
  products.forEach(p => {
    const m = String(p.id || "").match(/(\d+)$/);
    if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
  });

  let added = 0, updated = 0, skipped = 0;
  items.forEach(row => {
    const name = String(row.name || "").trim();
    const price = Number(row.price);
    if (!name || !price || price <= 0) { skipped++; return; }
    const brand = String(row.brand || "Aureva").trim();
    const category = String(row.category || "Serum").trim();
    const size = String(row.size || "").trim();
    let offerPrice = Number(row.offerPrice) || 0;
    const discPct = Number(row.discountPercent) || 0;
    if (!offerPrice && discPct > 0 && discPct < 100) {
      offerPrice = Math.round(price * (1 - discPct / 100));
    }
    const costPrice = Number(row.costPrice) || 0;
    const stock = row.stock !== undefined && row.stock !== "" ? Math.max(0, Number(row.stock) || 0) : 5;

    const existingIdx = products.findIndex(p =>
      norm(p.brand) === norm(brand) &&
      norm(p.name) === norm(name) &&
      norm(p.size) === norm(size)
    );
    if (existingIdx !== -1) {
      const cur = products[existingIdx];
      cur.stock = (Number(cur.stock) || 0) + stock;
      cur.price = price;
      if (offerPrice > 0) cur.offerPrice = offerPrice;
      if (costPrice > 0) cur.costPrice = costPrice;
      if (row.desc) cur.desc = String(row.desc).trim();
      if (row.ingredients) cur.ingredients = String(row.ingredients).trim();
      if (row.howToUse) cur.howToUse = String(row.howToUse).trim();
      if (row.skinType) cur.skinType = String(row.skinType).trim();
      if (row.imageUrl) {
        cur.imageUrl = String(row.imageUrl).trim();
        cur.images = [cur.imageUrl];
      }
      updated++;
    } else {
      maxNum += 1;
      const prefix = getBrandSkuPrefix(brand);
      const id = `AUR-${prefix}-${String(maxNum).padStart(3, "0")}`;
      const img = String(row.imageUrl || "").trim();
      products.push({
        id,
        name,
        brand,
        category,
        size,
        price,
        offerPrice: offerPrice > 0 ? offerPrice : undefined,
        costPrice: costPrice > 0 ? costPrice : undefined,
        stock,
        desc: String(row.desc || "").trim(),
        ingredients: String(row.ingredients || "").trim(),
        howToUse: String(row.howToUse || "").trim(),
        skinType: String(row.skinType || "").trim(),
        imageUrl: img,
        images: img ? [img] : []
      });
      added++;
    }
  });

  writeJson(PRODUCTS_FILE, products);
  res.json({ status: "success", added, updated, skipped, total: products.length });
});

app.post("/api/products", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });

  const { id: customSku, name, brand, category, size, price, offerPrice, costPrice, isCombo, comboTag, stock, excludeFromInventory, displayOrder, routineSkin, routineConcern, routineStep, desc, seoDesc, imageUrl, images, ingredients, howToUse, skinType, botRealImages, botRealVideoUrl } = req.body || {};
  if (!name || !brand || !category || !price) {
    return res.status(400).json({ error: "Name, brand, category, and price are required." });
  }

  const products = getProducts();
  const norm = (v) => String(v || "").trim().toLowerCase().replace(/\s+/g, " ");
  const normKey = (b, n, s) => {
    const clean = String(n || "").toLowerCase().replace(new RegExp(String(b || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "ig"), "").replace(/[^a-z0-9]/g, "");
    return clean + "|" + String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  };
  const inSku = String(customSku || "").trim().toUpperCase();
  const inKey = normKey(brand, name, size);
  const existingIdx = products.findIndex(p =>
    (inSku && (String(p.sku || "").toUpperCase() === inSku || String(p.id || "").toUpperCase() === inSku)) ||
    (norm(p.brand) === norm(brand) && norm(p.name) === norm(name) && norm(p.size) === norm(size)) ||
    (inKey.length > 3 && normKey(p.brand, p.name, p.size) === inKey)
  );
  if (existingIdx !== -1) {
    const cur = products[existingIdx];
    const addQty = Math.max(0, Number(stock ?? 1));
    const parsedOffer = Number(offerPrice);
    cur.stock = (Number(cur.stock) || 0) + addQty;
    if (Number(price) > 0) cur.price = Number(price);
    if (parsedOffer > 0) cur.offerPrice = parsedOffer;
    if (Number(costPrice) > 0) {
      const oldSt = Math.max(0, (Number(cur.stock) || 0) - addQty);
      const oldCost = Math.max(0, Number(cur.costPrice) || 0);
      const newC = Number(costPrice);
      cur.costPrice = (oldSt > 0 && oldCost > 0 && addQty > 0)
        ? Math.round(((oldSt * oldCost) + (addQty * newC)) / (oldSt + addQty))
        : newC;
    }
    if (desc && String(desc).trim()) cur.desc = String(desc).trim();
    if (ingredients && String(ingredients).trim()) cur.ingredients = String(ingredients).trim();
    if (howToUse && String(howToUse).trim()) cur.howToUse = String(howToUse).trim();
    if (skinType && String(skinType).trim()) cur.skinType = String(skinType).trim();
    if (Array.isArray(images) && images.length > 0) {
      cur.images = Array.from(new Set([...(Array.isArray(cur.images) ? cur.images : (cur.imageUrl ? [cur.imageUrl] : [])), ...images]));
      if (!cur.imageUrl) cur.imageUrl = cur.images[0];
    } else if (imageUrl && String(imageUrl).trim()) {
      cur.imageUrl = String(imageUrl).trim();
    }
    if (botRealImages !== undefined) {
      const parsedBotImgs = Array.isArray(botRealImages) ? botRealImages.map(x => String(x || "").trim()).filter(Boolean) : String(botRealImages || "").split(/[\n,]+/).map(x => x.trim()).filter(Boolean);
      if (parsedBotImgs.length > 0) cur.botRealImages = parsedBotImgs;
    }
    if (botRealVideoUrl !== undefined && String(botRealVideoUrl).trim()) {
      cur.botRealVideoUrl = String(botRealVideoUrl).trim();
    }
    writeJson(PRODUCTS_FILE, products);
    if (!cur.excludeFromInventory) {
      const sellP = (cur.offerPrice && cur.offerPrice > 0 && cur.offerPrice < cur.price) ? cur.offerPrice : cur.price;
      if (addQty > 0) {
        const logEntry = {
          productId: cur.id,
          sku: cur.sku || cur.id,
          productName: cur.name || "",
          category: cur.category || "",
          size: cur.size || "",
          type: "RESTOCK",
          delta: addQty,
          previousStock: (Number(cur.stock) || 0) - addQty,
          newStock: cur.stock,
          unitCost: Number(cur.costPrice) || 0,
          sellPrice: Number(sellP) || 0,
          totalBill: addQty * (Number(cur.costPrice) || 0),
          images: Array.isArray(cur.images) ? cur.images : (cur.imageUrl ? [cur.imageUrl] : []),
          botRealImages: Array.isArray(cur.botRealImages) ? cur.botRealImages : [],
          botRealVideoUrl: cur.botRealVideoUrl || "",
          note: "Added via Products Tab (Merged into existing SKU)"
        };
        appendInventoryLog(logEntry);
        pushToGoogleSheet("INWARD_RESTOCK", { products: [cur], log: logEntry });
      } else {
        pushToGoogleSheet("PRODUCT_SYNC", { products: [cur] });
      }
    }
    return res.json({ status: "success", merged: true, product: cur });
  }
  const parsedOffer = Number(offerPrice);
  const autoSku = (customSku && String(customSku).trim()) ? String(customSku).trim().toUpperCase() : generateReadableSku({ brand, name, size }, products);
  const newProduct = {
    id: (!products.some(p => String(p.id || "").toUpperCase() === autoSku)) ? autoSku : generateStructuredSku({ brand, name, size }, products),
    sku: autoSku,
    name: String(name).trim(),
    brand: String(brand).trim(),
    category: String(category).trim(),
    size: String(size || "").trim(),
    price: Number(price) || 0,
    offerPrice: parsedOffer > 0 ? parsedOffer : null,
    costPrice: Number(costPrice) > 0 ? Number(costPrice) : 0,
    isCombo: Boolean(isCombo === true || isCombo === "true" || isCombo === "on"),
    comboTag: String(comboTag || "").trim(),
    stock: (excludeFromInventory === true || excludeFromInventory === "true" || excludeFromInventory === "on") ? Math.max(0, Number(stock || 0)) : Number(stock ?? 5),
    excludeFromInventory: Boolean(excludeFromInventory === true || excludeFromInventory === "true" || excludeFromInventory === "on"),
    displayOrder: Number(displayOrder) > 0 ? Math.floor(Number(displayOrder)) : null,
    routineSkin: String(routineSkin || "").trim().toLowerCase(),
    routineConcern: String(routineConcern || "").trim().toLowerCase(),
    routineStep: Number(routineStep) > 0 ? Number(routineStep) : null,
    desc: String(desc || "").trim(),
    seoDesc: String(seoDesc || "").trim(),
    imageUrl: String(imageUrl || (Array.isArray(images) && images[0]) || "").trim(),
    images: Array.isArray(images) ? images.filter(Boolean) : (imageUrl ? [String(imageUrl).trim()] : []),
    ingredients: String(ingredients || "").trim(),
    howToUse: String(howToUse || "").trim(),
    skinType: String(skinType || "").trim(),
    botRealImages: Array.isArray(botRealImages) ? botRealImages.map(x => String(x || "").trim()).filter(Boolean) : (typeof botRealImages === "string" ? botRealImages.split(/[\n,]+/).map(x => x.trim()).filter(Boolean) : []),
    botRealVideoUrl: String(botRealVideoUrl || "").trim()
  };
  const newBaseKey = getProductBaseGroupKey(newProduct.brand, newProduct.name);
  if (newBaseKey && newBaseKey !== "::") {
    const sib = products.find(pr => getProductBaseGroupKey(pr.brand, pr.name) === newBaseKey && (pr.desc || pr.ingredients || pr.howToUse || pr.skinType));
    if (sib) {
      if (!newProduct.desc && sib.desc) newProduct.desc = sib.desc;
      if (!newProduct.ingredients && sib.ingredients) newProduct.ingredients = sib.ingredients;
      if (!newProduct.howToUse && sib.howToUse) newProduct.howToUse = sib.howToUse;
      if (!newProduct.skinType && sib.skinType) newProduct.skinType = sib.skinType;
    }
    products.forEach(pr => {
      if (getProductBaseGroupKey(pr.brand, pr.name) === newBaseKey) {
        if (newProduct.desc) pr.desc = newProduct.desc;
        if (newProduct.ingredients) pr.ingredients = newProduct.ingredients;
        if (newProduct.howToUse) pr.howToUse = newProduct.howToUse;
        if (newProduct.skinType) pr.skinType = newProduct.skinType;
      }
    });
  }
  products.push(newProduct);
  writeJson(PRODUCTS_FILE, products);
  if (!newProduct.excludeFromInventory) {
    const sellP = (newProduct.offerPrice && newProduct.offerPrice > 0 && newProduct.offerPrice < newProduct.price)
      ? newProduct.offerPrice
      : newProduct.price;
    const logEntry = {
      productId: newProduct.id,
      sku: newProduct.sku || newProduct.id,
      productName: newProduct.name || "",
      category: newProduct.category || "",
      size: newProduct.size || "",
      type: "RESTOCK",
      delta: Number(newProduct.stock) || 0,
      previousStock: 0,
      newStock: Number(newProduct.stock) || 0,
      unitCost: Number(newProduct.costPrice) || 0,
      sellPrice: Number(sellP) || 0,
      totalBill: (Number(newProduct.stock) || 0) * (Number(newProduct.costPrice) || 0),
      images: Array.isArray(newProduct.images) ? newProduct.images : (newProduct.imageUrl ? [newProduct.imageUrl] : []),
      botRealImages: Array.isArray(newProduct.botRealImages) ? newProduct.botRealImages : [],
      botRealVideoUrl: newProduct.botRealVideoUrl || "",
      note: "New product added via Website Admin"
    };
    if (Number(newProduct.stock) > 0) {
      appendInventoryLog(logEntry);
      pushToGoogleSheet("INWARD_RESTOCK", { products: [newProduct], log: logEntry });
    } else {
      pushToGoogleSheet("NEW_PRODUCT", { products: [newProduct], log: logEntry });
    }
  }
  res.json({ status: "success", product: newProduct });
});

app.put("/api/products/:id", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const products = getProducts();
  const idx = products.findIndex(p => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ status: "error", message: "Product not found." });

  const b = req.body || {};
  const cur = products[idx];
  const _prevStock = Number(cur.stock) || 0;
  const parsedOffer = b.offerPrice !== undefined ? Number(b.offerPrice) : cur.offerPrice;
  products[idx] = {
    ...cur,
    name: b.name !== undefined ? String(b.name).trim() : cur.name,
    brand: b.brand !== undefined ? String(b.brand).trim() : cur.brand,
    category: b.category !== undefined ? String(b.category).trim() : cur.category,
    size: b.size !== undefined ? String(b.size).trim() : cur.size,
    price: b.price !== undefined ? Number(b.price) || 0 : cur.price,
    offerPrice: parsedOffer && parsedOffer > 0 ? parsedOffer : null,
    costPrice: b.costPrice !== undefined ? (Number(b.costPrice) || 0) : (cur.costPrice || 0),
    displayOrder: b.displayOrder !== undefined ? (Number(b.displayOrder) > 0 ? Math.floor(Number(b.displayOrder)) : null) : (cur.displayOrder || null),
    routineSkin: b.routineSkin !== undefined ? String(b.routineSkin || "").trim().toLowerCase() : (cur.routineSkin || ""),
    routineConcern: b.routineConcern !== undefined ? String(b.routineConcern || "").trim().toLowerCase() : (cur.routineConcern || ""),
    routineStep: b.routineStep !== undefined ? (Number(b.routineStep) > 0 ? Number(b.routineStep) : null) : (cur.routineStep || null),
    isCombo: b.isCombo !== undefined ? Boolean(b.isCombo === true || b.isCombo === "true" || b.isCombo === "on") : cur.isCombo,
    comboTag: b.comboTag !== undefined ? String(b.comboTag).trim() : cur.comboTag,
    stock: b.stock !== undefined ? Number(b.stock) : cur.stock,
    excludeFromInventory: b.excludeFromInventory !== undefined ? Boolean(b.excludeFromInventory === true || b.excludeFromInventory === "true" || b.excludeFromInventory === "on") : Boolean(cur.excludeFromInventory),
    desc: b.desc !== undefined ? String(b.desc).trim() : cur.desc,
    seoDesc: b.seoDesc !== undefined ? String(b.seoDesc).trim() : String(cur.seoDesc || ""),
    ingredients: b.ingredients !== undefined ? String(b.ingredients).trim() : cur.ingredients,
    howToUse: b.howToUse !== undefined ? String(b.howToUse).trim() : cur.howToUse,
    skinType: b.skinType !== undefined ? String(b.skinType).trim() : cur.skinType,
    botRealImages: b.botRealImages !== undefined ? (Array.isArray(b.botRealImages) ? b.botRealImages.map(x => String(x || "").trim()).filter(Boolean) : String(b.botRealImages || "").split(/[\n,]+/).map(x => x.trim()).filter(Boolean)) : (Array.isArray(cur.botRealImages) ? cur.botRealImages : []),
    botRealVideoUrl: b.botRealVideoUrl !== undefined ? String(b.botRealVideoUrl).trim() : (cur.botRealVideoUrl || ""),
    batchNo: b.batchNo !== undefined ? String(b.batchNo || "").trim() : (cur.batchNo || ""),
    expiryDate: b.expiryDate !== undefined ? String(b.expiryDate || "").trim() : (cur.expiryDate || "")
  };
  if (b.imageUrl !== undefined && String(b.imageUrl).trim()) {
    const resolvedMain = await resolveDirectImageUrl(String(b.imageUrl).trim());
    products[idx].imageUrl = resolvedMain;
    const prevImgs = Array.isArray(cur.images) ? cur.images.slice() : [];
    if (prevImgs.length) prevImgs[0] = resolvedMain;
    else prevImgs.push(resolvedMain);
    products[idx].images = prevImgs;
  }
  const updatedProd = products[idx];
  if (_prevStock <= 0 && Number(updatedProd.stock) > 0) {
    notifyRestockAlertsForProduct(updatedProd).catch(() => {});
  }
  const updBaseKey = getProductBaseGroupKey(updatedProd.brand, updatedProd.name);
  if (updBaseKey && updBaseKey !== "::") {
    products.forEach((pr, sIdx) => {
      if (sIdx !== idx && getProductBaseGroupKey(pr.brand, pr.name) === updBaseKey) {
        if (updatedProd.desc) pr.desc = updatedProd.desc;
        if (updatedProd.ingredients) pr.ingredients = updatedProd.ingredients;
        if (updatedProd.howToUse) pr.howToUse = updatedProd.howToUse;
        if (updatedProd.skinType) pr.skinType = updatedProd.skinType;
        if (updatedProd.routineSkin) pr.routineSkin = updatedProd.routineSkin;
        if (updatedProd.routineConcern) pr.routineConcern = updatedProd.routineConcern;
        if (updatedProd.routineStep) pr.routineStep = updatedProd.routineStep;
      }
    });
  }
  writeJson(PRODUCTS_FILE, products);
  if ((Number(cur.stock) || 0) <= 0 && (Number(products[idx].stock) || 0) > 0) {
    notifyBackInStockWaiters(products[idx], cur.stock, products[idx].stock).catch(() => {});
  }
  if (!products[idx].excludeFromInventory) {
    pushToGoogleSheet("PRODUCT_SYNC", {
      products: [{
        ...products[idx],
        prevName: cur.name,
        prevSize: cur.size || "",
        prevStock: Number(cur.stock) || 0
      }]
    });
  }
  res.json({ status: "success", product: products[idx] });
});


async function resolveDirectImageUrl(rawUrl) {
  const u = String(rawUrl || "").trim();
  if (!u || u.startsWith("data:")) return u;
  if (/^https?:\/\/(?:www\.)?(?:ibb\.co|postimg\.cc)\/[a-zA-Z0-9_-]+\/?$/i.test(u)) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 5000);
      const r = await fetch(u, { signal: ctrl.signal, headers: { "User-Agent": "Mozilla/5.0" } });
      clearTimeout(t);
      if (r.ok) {
        const html = await r.text();
        const m = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)
               || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
        if (m && m[1] && /^https?:\/\//i.test(m[1])) return m[1].trim();
      }
    } catch {}
  }
  return u;
}

async function resolveImageList(arr) {
  const out = [];
  for (const item of (Array.isArray(arr) ? arr : [])) {
    const clean = String(item || "").trim();
    if (!clean) continue;
    out.push(await resolveDirectImageUrl(clean));
  }
  return out;
}

setTimeout(async () => {
  try {
    const products = getProducts();
    let changed = false;
    for (const p of products) {
      if (p.imageUrl && /^https?:\/\/(?:www\.)?ibb\.co\//i.test(p.imageUrl)) {
        const resUrl = await resolveDirectImageUrl(p.imageUrl);
        if (resUrl !== p.imageUrl) { p.imageUrl = resUrl; changed = true; }
      }
      if (Array.isArray(p.images)) {
        for (let i = 0; i < p.images.length; i++) {
          if (/^https?:\/\/(?:www\.)?ibb\.co\//i.test(p.images[i])) {
            const resUrl = await resolveDirectImageUrl(p.images[i]);
            if (resUrl !== p.images[i]) { p.images[i] = resUrl; changed = true; }
          }
        }
        if (p.images.length && (!p.imageUrl || /^https?:\/\/(?:www\.)?ibb\.co\//i.test(p.imageUrl))) {
          p.imageUrl = p.images[0];
          changed = true;
        }
      }
    }
    if (changed) {
      writeJson(PRODUCTS_FILE, products);
      console.log("Auto-resolved existing ibb.co viewer links to direct i.ibb.co URLs.");
    }
  } catch {}
}, 5000);

app.patch("/api/products/:id/images", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const products = getProducts();
  const idx = products.findIndex(p => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ status: "error", message: "Product not found." });
  const rawImgs = Array.isArray(req.body?.images) ? req.body.images.filter(Boolean) : [];
  const imgs = await resolveImageList(rawImgs);
  products[idx].images = imgs;
  products[idx].imageUrl = imgs.length > 0 ? imgs[0] : "";
  writeJson(PRODUCTS_FILE, products);
  if (!products[idx].excludeFromInventory) {
    pushToGoogleSheet("PRODUCT_SYNC", { products: [products[idx]] });
  }
  res.json({ status: "success", product: products[idx] });
});

function getBrandSkuPrefix(brand) {
  const brandMap = {
    "cosrx": "COS", "skin1004": "SKI", "beauty of joseon": "BOJ", "anua": "ANU",
    "aplb": "APL", "the face shop": "TFS", "i'm from": "IMF", "im from": "IMF",
    "dr. althea": "ALH", "dr althea": "ALH", "ksecret": "KSC", "arencia": "ARE", "nella": "NEL"
  };
  const cb = String(brand || "").trim().toLowerCase();
  return brandMap[cb] || cb.replace(/[^a-z0-9]/g, "").slice(0, 3).toUpperCase() || "GEN";
}

function skuNumOf(id) {
  const m = String(id || "").match(/(\d+)$/);
  return m ? parseInt(m[1], 10) : 999999;
}

const RECENTLY_DELETED_ORDER_REFS = new Map(); // refUpper -> deletedAtMs (prevents race re-import)

app.delete("/api/orders/:orderRef", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const targetRef = String(req.params.orderRef || "").trim();
  const targetUpper = targetRef.toUpperCase();
  RECENTLY_DELETED_ORDER_REFS.set(targetUpper, Date.now());
  const before = readJson(ORDERS_FILE, []);
  const targetOrder = before.find(o => String(o.orderRef || "").trim().toUpperCase() === targetUpper);
  if (targetOrder) {
    reverseOrderLoyaltyPoints(targetOrder, "ORDER_DELETED");
    restoreOrderStock(targetOrder, "ORDER_DELETED");
  }
  const orders = before.filter(o => String(o.orderRef || "").trim().toUpperCase() !== targetUpper);
  writeJson(ORDERS_FILE, orders);
  pushToGoogleSheet("ORDER_DELETE", { orderRef: targetRef });
  res.json({ status: "success", deletedCount: before.length - orders.length });
});

app.post("/api/orders/bulk-delete", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const rawRefs = Array.isArray(req.body?.orderRefs) ? req.body.orderRefs : [];
  const refsUpper = new Set(rawRefs.map(r => String(r || "").trim().toUpperCase()).filter(Boolean));
  const nowMs = Date.now();
  refsUpper.forEach(r => RECENTLY_DELETED_ORDER_REFS.set(r, nowMs));
  const before = readJson(ORDERS_FILE, []);
  before.forEach(o => {
    if (refsUpper.has(String(o.orderRef || "").trim().toUpperCase())) {
      reverseOrderLoyaltyPoints(o, "ORDER_DELETED");
      restoreOrderStock(o, "ORDER_DELETED");
    }
  });
  const orders = before.filter(o => !refsUpper.has(String(o.orderRef || "").trim().toUpperCase()));
  writeJson(ORDERS_FILE, orders);
  rawRefs.forEach(r => { if (String(r || "").trim()) pushToGoogleSheet("ORDER_DELETE", { orderRef: String(r).trim() }); });
  res.json({ status: "success", deleted: before.length - orders.length });
});

app.put("/api/consultations/:idx", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const list = readJson(CONSULTATIONS_FILE, []);
  const i = Number(req.params.idx);
  if (Number.isNaN(i) || i < 0 || i >= list.length) return res.status(404).json({ error: "Not found" });
  if (req.body?.status !== undefined) list[i].status = String(req.body.status).trim();
  if (req.body?.replyNote !== undefined) list[i].replyNote = String(req.body.replyNote).trim();
  list[i].updatedAt = new Date().toISOString();
  writeJson(CONSULTATIONS_FILE, list);
  res.json({ status: "success", consultation: list[i] });
});

app.delete("/api/consultations/:idx", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const list = readJson(CONSULTATIONS_FILE, []);
  const i = Number(req.params.idx);
  if (!Number.isNaN(i) && i >= 0 && i < list.length) {
    list.splice(i, 1);
    writeJson(CONSULTATIONS_FILE, list);
  }
  res.json({ status: "success" });
});

app.delete("/api/customers/:phone", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const target = decodeURIComponent(req.params.phone || "").trim();
  const list = readJson(CUSTOMERS_FILE, []).filter(c => String(c.phone || "").trim() !== target);
  writeJson(CUSTOMERS_FILE, list);
  res.json({ status: "success" });
});

app.delete("/api/visitors", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  writeJson(VISITORS_FILE, { totalViews: 0, totalUnique: 0, daily: {} });
  res.json({ status: "success" });
});

app.delete("/api/products/:id", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });

  const remaining = getProducts().filter(p => p.id !== req.params.id);
  remaining.sort((a, b) => skuNumOf(a.id) - skuNumOf(b.id));

  const idMap = {};
  remaining.forEach((p, idx) => {
    const oldId = p.id;
    const prefix = getBrandSkuPrefix(p.brand);
    const newId = `AUR-${prefix}-${String(idx + 1).padStart(3, "0")}`;
    p.id = newId;
    if (oldId && oldId !== newId) idMap[oldId] = newId;
  });
  writeJson(PRODUCTS_FILE, remaining);

  if (Object.keys(idMap).length > 0) {
    // Update site-config references (heroImages & routineOverrides)
    const cfg = readJson(SITE_CONFIG_FILE, {});
    let cfgChanged = false;
    if (Array.isArray(cfg.heroImages)) {
      cfg.heroImages.forEach(slide => {
        if (slide && typeof slide === "object" && slide.productId && idMap[slide.productId]) {
          slide.productId = idMap[slide.productId];
          cfgChanged = true;
        }
      });
    }
    if (cfg.routineOverrides && typeof cfg.routineOverrides === "object") {
      Object.keys(cfg.routineOverrides).forEach(rk => {
        const val = cfg.routineOverrides[rk];
        if (typeof val === "string" && idMap[val]) {
          cfg.routineOverrides[rk] = idMap[val];
          cfgChanged = true;
        } else if (Array.isArray(val)) {
          cfg.routineOverrides[rk] = val.map(v => idMap[v] || v);
          cfgChanged = true;
        }
      });
    }
    if (cfgChanged) writeJson(SITE_CONFIG_FILE, cfg);

    // Update orders item IDs
    const orders = readJson(ORDERS_FILE, []);
    let ordersChanged = false;
    orders.forEach(o => {
      if (Array.isArray(o.items)) {
        o.items.forEach(it => {
          if (it.id && idMap[it.id]) { it.id = idMap[it.id]; ordersChanged = true; }
          if (it.productId && idMap[it.productId]) { it.productId = idMap[it.productId]; ordersChanged = true; }
        });
      }
    });
    if (ordersChanged) writeJson(ORDERS_FILE, orders);
  }

  res.json({ status: "success", resequenced: true, idMap });
});

// Visitor Tracking & Analytics
function getDhakaDateStr(d = new Date()) {
  const dhaka = new Date(d.getTime() + 6 * 60 * 60 * 1000);
  return dhaka.toISOString().slice(0, 10);
}

function classifyReferrer(ref, utmSource, clickIdType) {
  const u = String(utmSource || "").trim().toLowerCase();
  if (u) {
    if (u.includes("facebook") || u === "fb") return "Facebook";
    if (u.includes("instagram") || u === "ig") return "Instagram";
    if (u.includes("google") || u === "gads") return "Google";
    if (u.includes("tiktok") || u === "tt") return "TikTok";
    if (u.includes("youtube") || u === "yt") return "YouTube";
    return u.charAt(0).toUpperCase() + u.slice(1);
  }
  if (clickIdType === "fbclid") return "Facebook";
  if (clickIdType === "gclid") return "Google";
  if (clickIdType === "ttclid") return "TikTok";
  const r = String(ref || "").toLowerCase();
  if (!r || r.includes("aureva")) return "Direct";
  if (r.includes("instagram") || r.includes("l.instagram")) return "Instagram";
  if (r.includes("facebook") || r.includes("fb.com") || r.includes("l.facebook")) return "Facebook";
  if (r.includes("google.")) return "Google";
  if (r.includes("tiktok")) return "TikTok";
  if (r.includes("youtube") || r.includes("youtu.be")) return "YouTube";
  return "Other";
}

app.post("/api/track-visit", (req, res) => {
  try {
    const { referrer, isNewSession, device, utmSource, utmMedium, utmCampaign, clickIdType } = req.body || {};
    const vData = readJson(VISITORS_FILE, { totalViews: 0, totalUnique: 0, daily: {}, campaigns: {}, funnel: {} });
    if (!vData.daily || typeof vData.daily !== "object") vData.daily = {};
    if (!vData.campaigns || typeof vData.campaigns !== "object") vData.campaigns = {};
    if (!vData.funnel || typeof vData.funnel !== "object") vData.funnel = { viewProduct: 0, addToCart: 0, beginCheckout: 0 };

    const day = getDhakaDateStr();
    if (!vData.daily[day]) {
      vData.daily[day] = { views: 0, unique: 0, mobile: 0, desktop: 0, sources: { Direct: 0, Facebook: 0, Instagram: 0, Google: 0, TikTok: 0, YouTube: 0, Other: 0 } };
    }
    const bucket = vData.daily[day];
    vData.totalViews = (Number(vData.totalViews) || 0) + 1;
    bucket.views = (Number(bucket.views) || 0) + 1;
    if (isNewSession) {
      vData.totalUnique = (Number(vData.totalUnique) || 0) + 1;
      bucket.unique = (Number(bucket.unique) || 0) + 1;
    }
    if (device === "mobile") bucket.mobile = (Number(bucket.mobile) || 0) + 1;
    else bucket.desktop = (Number(bucket.desktop) || 0) + 1;

    const srcName = classifyReferrer(referrer, utmSource, clickIdType);
    if (!bucket.sources) bucket.sources = {};
    bucket.sources[srcName] = (Number(bucket.sources[srcName]) || 0) + 1;

    const camp = String(utmCampaign || "").trim();
    if (camp || srcName !== "Direct") {
      const cKey = `${srcName} :: ${camp || "(Organic / No Campaign)"}`;
      if (!vData.campaigns[cKey]) vData.campaigns[cKey] = { source: srcName, campaign: camp || "(Organic / No Campaign)", medium: String(utmMedium || ""), views: 0, unique: 0 };
      vData.campaigns[cKey].views += 1;
      if (isNewSession) vData.campaigns[cKey].unique += 1;
    }

    const keys = Object.keys(vData.daily).sort();
    if (keys.length > 90) {
      keys.slice(0, keys.length - 90).forEach(k => delete vData.daily[k]);
    }
    writeJson(VISITORS_FILE, vData);
    res.json({ ok: true });
  } catch {
    res.json({ ok: false });
  }
});

app.post("/api/track-funnel", (req, res) => {
  try {
    const ev = String(req.body?.event || "");
    const vData = readJson(VISITORS_FILE, { totalViews: 0, totalUnique: 0, daily: {}, campaigns: {}, funnel: {} });
    if (!vData.funnel || typeof vData.funnel !== "object") vData.funnel = { viewProduct: 0, addToCart: 0, beginCheckout: 0 };
    if (ev === "view_product") vData.funnel.viewProduct = (Number(vData.funnel.viewProduct) || 0) + 1;
    else if (ev === "add_to_cart") vData.funnel.addToCart = (Number(vData.funnel.addToCart) || 0) + 1;
    else if (ev === "begin_checkout") vData.funnel.beginCheckout = (Number(vData.funnel.beginCheckout) || 0) + 1;
    writeJson(VISITORS_FILE, vData);
    res.json({ ok: true });
  } catch {
    res.json({ ok: false });
  }
});

app.get("/api/visitors/summary", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });

  const vData = readJson(VISITORS_FILE, { totalViews: 0, totalUnique: 0, daily: {}, campaigns: {}, funnel: {} });
  const daily = vData.daily || {};
  const todayStr = getDhakaDateStr();
  const monthPrefix = todayStr.slice(0, 7);

  const todayBucket = daily[todayStr] || { views: 0, unique: 0, mobile: 0, desktop: 0, sources: {} };
  let monthViews = 0, monthUnique = 0, mobileTotal = 0, desktopTotal = 0;
  const sourcesTotal = { Direct: 0, Facebook: 0, Instagram: 0, Google: 0, TikTok: 0, YouTube: 0, Other: 0 };

  Object.entries(daily).forEach(([d, b]) => {
    if (d.startsWith(monthPrefix)) {
      monthViews += Number(b.views) || 0;
      monthUnique += Number(b.unique) || 0;
    }
    mobileTotal += Number(b.mobile) || 0;
    desktopTotal += Number(b.desktop) || 0;
    if (b.sources) {
      Object.entries(b.sources).forEach(([sk, sv]) => {
        sourcesTotal[sk] = (sourcesTotal[sk] || 0) + (Number(sv) || 0);
      });
    }
  });

  // Build UTM Campaign + Source Sales & ROI attribution table
  const orders = readJson(ORDERS_FILE, []);
  const campMap = {};
  Object.entries(vData.campaigns || {}).forEach(([k, c]) => {
    campMap[k] = {
      source: c.source || "Direct",
      campaign: c.campaign || "(Organic / No Campaign)",
      visitors: Number(c.unique) || Number(c.views) || 0,
      views: Number(c.views) || 0,
      orders: 0,
      deliveredOrders: 0,
      totalSales: 0,
      deliveredSales: 0
    };
  });
  orders.forEach(o => {
    if (String(o.deliveryStatus || "").toUpperCase() === "CANCELLED") return;
    const src = o.utmSource ? classifyReferrer("", o.utmSource, "") : (o.sourceLabel || "Direct");
    const camp = o.utmCampaign || "(Organic / No Campaign)";
    const k = `${src} :: ${camp}`;
    if (!campMap[k]) {
      campMap[k] = { source: src, campaign: camp, visitors: 0, views: 0, orders: 0, deliveredOrders: 0, totalSales: 0, deliveredSales: 0 };
    }
    const amt = Number(o.total) || 0;
    campMap[k].orders += 1;
    campMap[k].totalSales += amt;
    const ds = String(o.deliveryStatus || "").toUpperCase();
    const cs = String(o.courier?.status || "");
    if (ds === "DELIVERED" || (/delivered/i.test(cs) && !/partial|cancel|return/i.test(cs))) {
      campMap[k].deliveredOrders += 1;
      campMap[k].deliveredSales += amt;
    }
  });
  const campaignsList = Object.values(campMap).sort((a, b) => (b.totalSales - a.totalSales) || (b.visitors - a.visitors));

  const dailyList = Object.keys(daily).sort().reverse().slice(0, 14).map(d => ({
    date: d,
    views: Number(daily[d].views) || 0,
    unique: Number(daily[d].unique) || 0,
    mobile: Number(daily[d].mobile) || 0,
    desktop: Number(daily[d].desktop) || 0
  }));

  const validOrdersCount = orders.filter(o => String(o.deliveryStatus || "").toUpperCase() !== "CANCELLED").length;
  res.json({
    today: { views: Number(todayBucket.views) || 0, unique: Number(todayBucket.unique) || 0 },
    month: { views: monthViews, unique: monthUnique },
    overall: { views: Number(vData.totalViews) || 0, unique: Number(vData.totalUnique) || 0 },
    devices: { mobile: mobileTotal, desktop: desktopTotal },
    sources: sourcesTotal,
    funnel: {
      visitors: Number(vData.totalUnique) || Number(vData.totalViews) || 0,
      viewProduct: Number(vData.funnel?.viewProduct) || 0,
      addToCart: Number(vData.funnel?.addToCart) || 0,
      beginCheckout: Number(vData.funnel?.beginCheckout) || 0,
      purchases: validOrdersCount
    },
    campaignsList,
    dailyList
  });
});


function sha256Hex(val) {
  return crypto.createHash("sha256").update(String(val || "").trim().toLowerCase()).digest("hex");
}

async function sendFbCapiEvent(eventName, { orderRef, total, phone, email, items, eventId }) {
  try {
    const s = getSettings();
    const pixelId = String(s.FB_PIXEL_ID || "").trim();
    const token = String(s.FB_CAPI_TOKEN || "").trim();
    if (!pixelId || !token) return;
    const userData = {};
    if (phone) userData.ph = [sha256Hex(phone.replace(/[^0-9]/g, ""))];
    if (email) userData.em = [sha256Hex(email)];
    const body = {
      data: [{
        event_name: eventName,
        event_time: Math.floor(Date.now() / 1000),
        event_id: eventId || orderRef || ("ev-" + Date.now()),
        action_source: "website",
        user_data: userData,
        custom_data: {
          currency: "BDT",
          value: Number(total) || 0,
          order_id: orderRef || "",
          num_items: Array.isArray(items) ? items.reduce((sum, i) => sum + (Number(i.qty) || 1), 0) : 1
        }
      }]
    };
    await fetch(`https://graph.facebook.com/v19.0/${encodeURIComponent(pixelId)}/events?access_token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
  } catch (err) {
    console.error("FB CAPI error:", err.message);
  }
}

function appendInventoryLog(entry) {
  const logs = readJson(INVENTORY_LOGS_FILE, []);
  logs.unshift({
    id: "INV-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
    createdAt: new Date().toISOString(),
    ...entry
  });
  if (logs.length > 500) logs.length = 500;
  writeJson(INVENTORY_LOGS_FILE, logs);
}

function enrichOrderItems(rawItems, orderRef = "") {
  const products = getProducts();
  let modifiedStock = false;
  const enriched = (Array.isArray(rawItems) ? rawItems : []).map(it => {
    const prod = products.find(p => p.id === it.id);
    const qty = Math.max(1, Number(it.qty) || 1);
    const unitCost = prod ? (Number(prod.costPrice) || 0) : 0;
    if (prod && Number(prod.stock) > 0) {
      const prevStock = Number(prod.stock) || 0;
      const nextStock = Math.max(0, prevStock - qty);
      const deducted = prevStock - nextStock;
      prod.stock = nextStock;
      modifiedStock = true;
      if (deducted > 0) {
        appendInventoryLog({
          productId: prod.id,
          sku: prod.sku || "",
          productName: `${prod.brand ? prod.brand + " " : ""}${prod.name || ""}${prod.size ? " (" + prod.size + ")" : ""}`.trim(),
          type: "SALE",
          delta: -deducted,
          previousStock: prevStock,
          newStock: nextStock,
          note: orderRef ? `Order ${orderRef}` : "Customer Order"
        });
      }
    }
    const fullProdName = prod
      ? (prod.size && !String(prod.name || "").toLowerCase().includes(String(prod.size).toLowerCase()) ? `${prod.name} ${prod.size}` : prod.name)
      : (it.name || "");
    return { ...it, name: fullProdName || it.name, sku: prod?.sku || it.sku || "", qty, costPrice: unitCost, lineCost: unitCost * qty };
  });
  if (modifiedStock) writeJson(PRODUCTS_FILE, products);
  return enriched;
}

function getDiscountRules() {
  const s = getSettings();
  let routineCombos = { allRoutines: { enabled: false, type: "percent", value: 10, label: "Routine Combo Save 10%" }, specific: [] };
  try {
    if (s.ROUTINE_COMBOS_JSON) {
      const parsed = typeof s.ROUTINE_COMBOS_JSON === "string" ? JSON.parse(s.ROUTINE_COMBOS_JSON) : s.ROUTINE_COMBOS_JSON;
      if (parsed && typeof parsed === "object") routineCombos = parsed;
    }
  } catch {}
  return {
    allowCouponOnDiscounted: String(s.ALLOW_COUPON_ON_DISCOUNTED) !== "false",
    allowCouponOnRoutineCombo: String(s.ALLOW_COUPON_ON_ROUTINE_COMBO) !== "false",
    allowRoutineComboOnDiscounted: String(s.ALLOW_ROUTINE_COMBO_ON_DISCOUNTED) !== "false",
    routineComboOnDiscountedPct: (s.ROUTINE_COMBO_ON_DISCOUNTED_PCT === "" || s.ROUTINE_COMBO_ON_DISCOUNTED_PCT === undefined || s.ROUTINE_COMBO_ON_DISCOUNTED_PCT === null) ? null : Math.max(0, Math.min(80, Number(s.ROUTINE_COMBO_ON_DISCOUNTED_PCT) || 0)),
    extraDiscountEnabled: String(s.EXTRA_DISCOUNT_ENABLED) === "true",
    extraDiscountMinAmount: Math.max(0, Number(s.EXTRA_DISCOUNT_MIN) || 0),
    extraDiscountPercent: Math.max(0, Math.min(99, Number(s.EXTRA_DISCOUNT_PCT) || 0)),
    offerOccasion: String(s.OFFER_OCCASION || "").trim(),
    routineCombos
  };
}

function getPublicCouponsList() {
  const todayStr = getDhakaDateStr();
  return readJson(COUPONS_FILE, []).filter(c => {
    if (c.active === false || c.archived || c.showOnStorefront === false) return false;
    if (c.startDate && todayStr < c.startDate) return false;
    if (c.endDate && todayStr > c.endDate) return false;
    return true;
  }).map(c => ({
    code: c.code,
    type: c.type,
    value: c.value,
    minOrder: c.minOrder || 0,
    endDate: c.endDate || ""
  }));
}

function computeCouponDiscount(code, subtotal, items, hasRoutineCombo = false) {
  const cleanPre = String(code || "").trim().toUpperCase();
  const totalQtyPre = Array.isArray(items) ? items.reduce((s, x) => s + (Number(x.qty) || 1), 0) : 0;
  if (cleanPre === "ROUTINE5" && totalQtyPre >= 3 && Number(subtotal) > 0) {
    const _r5s = getSettings();
    const bundlePct = (_r5s.ROUTINE_BUNDLE_DISCOUNT_PERCENT === "" || _r5s.ROUTINE_BUNDLE_DISCOUNT_PERCENT === undefined || _r5s.ROUTINE_BUNDLE_DISCOUNT_PERCENT === null)
      ? 5
      : Math.max(0, Math.min(80, Number(_r5s.ROUTINE_BUNDLE_DISCOUNT_PERCENT) || 0));
    if (bundlePct <= 0) {
      return { valid: false, message: "Routine bundle discount is currently disabled." };
    }
    const allowOnDisc = String(_r5s.ALLOW_ROUTINE_COMBO_ON_DISCOUNTED) !== "false";
    const rawOnDisc = _r5s.ROUTINE_COMBO_ON_DISCOUNTED_PCT;
    const hasCustom = allowOnDisc && rawOnDisc !== "" && rawOnDisc !== undefined && rawOnDisc !== null;
    const customPct = hasCustom ? Math.max(0, Math.min(80, Number(rawOnDisc) || 0)) : null;
    const isStrictExtra = hasCustom && customPct > 0 && customPct < bundlePct;
    const prods = getProducts();
    const origSub = items.reduce((sum, it) => {
      const p = prods.find(x => x.id === (it.id || it.productId));
      const qty = Math.max(1, Number(it.qty) || 1);
      if (!p) return sum + (Number(it.price) || 0) * qty;
      const origP = Number(p.price) > 0 ? Number(p.price) : (Number(it.price) || 0);
      return sum + origP * qty;
    }, 0);
    const disc = Math.min(Number(subtotal), Math.round(items.reduce((sum, it) => {
      const p = prods.find(x => x.id === (it.id || it.productId));
      const qty = Math.max(1, Number(it.qty) || 1);
      if (!p) return sum + ((Number(it.price) || 0) * qty * bundlePct) / 100;
      const hasOff = Number(p.offerPrice) > 0 && Number(p.offerPrice) < Number(p.price);
      const pctUse = !hasOff ? bundlePct : (!allowOnDisc ? 0 : (isStrictExtra ? customPct : bundlePct));
      const origP = Number(p.price) > 0 ? Number(p.price) : (Number(it.price) || 0);
      return sum + (origP * qty * pctUse) / 100;
    }, 0)));
    return { valid: true, code: "ROUTINE5", discount: disc, type: "percent", value: bundlePct, baseSubtotal: origSub, message: `3-Step Routine ${bundlePct}% Bundle Discount Applied!` };
  }
  if (!code) return { valid: false, discount: 0, message: "Enter a promo code." };
  const coupons = readJson(COUPONS_FILE, []);
  const norm = String(code).trim().toUpperCase();
  const c = coupons.find(item => String(item.code).toUpperCase() === norm && item.active !== false && !item.archived);
  if (!c) return { valid: false, discount: 0, message: "Invalid or inactive promo code." };
  const todayStr = getDhakaDateStr();
  if (c.startDate && todayStr < c.startDate) {
    return { valid: false, discount: 0, message: `This promo code starts on ${c.startDate}.` };
  }
  if (c.endDate && todayStr > c.endDate) {
    return { valid: false, discount: 0, message: `This promo code expired on ${c.endDate}.` };
  }
  const rules = getDiscountRules();
  if (hasRoutineCombo && !rules.allowCouponOnRoutineCombo) {
    return { valid: false, discount: 0, message: "Normal coupon codes cannot be combined with Routine Combo Offers." };
  }
  const sub = Number(subtotal) || 0;
  let eligibleSub = sub;
  let hasIneligibleDiscItem = false;
  if (Array.isArray(items) && items.length > 0) {
    const prods = getProducts();
    if (!rules.allowCouponOnDiscounted) {
      eligibleSub = items.reduce((sum, it) => {
        const p = prods.find(x => x.id === (it.id || it.productId));
        const qty = Math.max(1, Number(it.qty) || 1);
        if (!p) return sum + (Number(it.price) || 0) * qty;
        const hasDisc = p.offerPrice && Number(p.offerPrice) > 0 && Number(p.offerPrice) < Number(p.price);
        if (hasDisc) { hasIneligibleDiscItem = true; return sum; }
        return sum + Number(p.price) * qty;
      }, 0);
      if (eligibleSub <= 0) {
        return { valid: false, discount: 0, message: "Promo codes cannot be applied to already-discounted products." };
      }
    } else if (c.type === "percent") {
      // Calculate percent coupon off product ORIGINAL price (মূল দাম), not offer price
      eligibleSub = items.reduce((sum, it) => {
        const p = prods.find(x => x.id === (it.id || it.productId));
        const qty = Math.max(1, Number(it.qty) || 1);
        if (!p) return sum + (Number(it.price) || 0) * qty;
        const origP = Number(p.price) > 0 ? Number(p.price) : (Number(it.price) || 0);
        return sum + origP * qty;
      }, 0);
    }
  }
  if (c.minOrder && sub < Number(c.minOrder)) {
    return { valid: false, discount: 0, message: `Minimum order ৳${Number(c.minOrder).toLocaleString()} required.` };
  }
  const val = Number(c.value) || 0;
  const discount = c.type === "percent" ? Math.min(sub, Math.round((eligibleSub * val) / 100)) : Math.min(eligibleSub, Math.round(val));
  const note = (!rules.allowCouponOnDiscounted && hasIneligibleDiscItem) ? " (regular-price items only)" : "";
  return { valid: true, code: norm, discount, finalSubtotal: Math.max(0, sub - discount), message: `Applied ${norm}: -৳${discount.toLocaleString()}${note}` };
}

// Public & Admin Coupon Routes
app.get("/api/coupons/public", (req, res) => {
  res.json({ coupons: getPublicCouponsList(), rules: getDiscountRules() });
});

app.post("/api/coupons/validate", (req, res) => {
  const { code, subtotal, items, hasRoutineCombo } = req.body || {};
  res.json(computeCouponDiscount(code, subtotal, items, Boolean(hasRoutineCombo)));
});

app.get("/api/coupons", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  res.json(readJson(COUPONS_FILE, []));
});

app.post("/api/coupons", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const { code, type, value, minOrder, startDate, endDate, showOnStorefront } = req.body || {};
  const cleanCode = String(code || "").trim().toUpperCase();
  if (!cleanCode || !value) return res.status(400).json({ error: "Code and value are required." });
  const coupons = readJson(COUPONS_FILE, []).filter(c => String(c.code).toUpperCase() !== cleanCode);
  const record = {
    code: cleanCode,
    type: type === "percent" ? "percent" : "fixed",
    value: Number(value) || 0,
    minOrder: Number(minOrder) || 0,
    startDate: String(startDate || getDhakaDateStr()).trim(),
    endDate: String(endDate || "").trim(),
    showOnStorefront: showOnStorefront !== false && showOnStorefront !== "false",
    active: true,
    createdAt: new Date().toISOString()
  };
  coupons.unshift(record);
  writeJson(COUPONS_FILE, coupons);
  res.json({ status: "success", coupon: record });
});

app.delete("/api/coupons/:code", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const target = String(req.params.code || "").trim().toUpperCase();
  const permanent = String(req.query.permanent || "").toLowerCase() === "true";
  let coupons = readJson(COUPONS_FILE, []);
  if (permanent) {
    coupons = coupons.filter(c => String(c.code).toUpperCase() !== target);
  } else {
    coupons = coupons.map(c => String(c.code).toUpperCase() === target ? { ...c, active: false, archived: true, archivedAt: new Date().toISOString() } : c);
  }
  writeJson(COUPONS_FILE, coupons);
  res.json({ status: "success", permanent });
});

// Customer Auth & Order History
function hashPassword(pwd, salt) {
  const s = salt || crypto.randomBytes(8).toString("hex");
  const hash = crypto.scryptSync(String(pwd), s, 32).toString("hex");
  return `${s}:${hash}`;
}
function verifyPassword(pwd, stored) {
  const [s, h] = String(stored || "").split(":");
  if (!s || !h) return false;
  return hashPassword(pwd, s) === `${s}:${h}`;
}
function signCustomerToken(phone) {
  const secret = getSettings().ADMIN_KEY || ADMIN_KEY;
  const sig = crypto.createHmac("sha256", secret).update(phone).digest("hex");
  return Buffer.from(`${phone}|${sig}`).toString("base64");
}
function verifyCustomerToken(token) {
  try {
    const raw = Buffer.from(String(token || ""), "base64").toString("utf8");
    const [phone, sig] = raw.split("|");
    if (!phone || !sig) return null;
    const secret = getSettings().ADMIN_KEY || ADMIN_KEY;
    const expected = crypto.createHmac("sha256", secret).update(phone).digest("hex");
    return sig === expected ? phone : null;
  } catch { return null; }
}

app.post("/api/customers/register", (req, res) => {
  const { name, phone, email, address, password } = req.body || {};
  const cleanPhone = String(phone || "").trim();
  if (!name || !cleanPhone || !password) return res.status(400).json({ error: "Name, phone, and password are required." });
  if (String(password).length < 8) return res.status(400).json({ error: "Password must be at least 8 characters long." });
  const customers = readJson(CUSTOMERS_FILE, []);
  if (customers.find(c => c.phone === cleanPhone)) return res.status(400).json({ error: "Phone number already registered. Please log in." });
  const customer = { name: String(name).trim(), phone: cleanPhone, email: String(email || "").trim(), address: String(address || "").trim(), passwordHash: hashPassword(password), createdAt: new Date().toISOString() };
  customers.push(customer);
  writeJson(CUSTOMERS_FILE, customers);
  res.json({ status: "success", token: signCustomerToken(cleanPhone), customer: { name: customer.name, phone: customer.phone, email: customer.email, address: customer.address } });
});

app.post("/api/customers/login", (req, res) => {
  const { phone, password } = req.body || {};
  const cleanPhone = String(phone || "").trim();
  const customers = readJson(CUSTOMERS_FILE, []);
  const c = customers.find(u => u.phone === cleanPhone);
  if (!c || !verifyPassword(password, c.passwordHash)) return res.status(401).json({ error: "Invalid phone number or password." });
  res.json({ status: "success", token: signCustomerToken(cleanPhone), customer: { name: c.name, phone: c.phone, email: c.email, address: c.address } });
});

// In-memory store for customer password reset OTPs (expires in 2 min, max 5 attempts)
const customerResetOtps = new Map();
function normalizeCustomerLookupPhone(raw) {
  const clean = String(raw || "").trim();
  if (!clean) return "";
  if (typeof formatBdWaPhone === "function") {
    const wa = formatBdWaPhone(clean);
    if (wa) return wa;
  }
  return clean.replace(/\D/g, "");
}

// SMS fallback sender (supports BulkSMSBD, Greenweb BD, or custom URL via settings / env)
async function sendSmsOtpMessage(toPhone, text) {
  const s = getSettings();
  const provider = String(s.SMS_PROVIDER || process.env.SMS_PROVIDER || "bulksmsbd").trim().toLowerCase();
  const apiKey = String(s.SMS_API_KEY || process.env.SMS_API_KEY || "").trim();
  const senderId = String(s.SMS_SENDER_ID || process.env.SMS_SENDER_ID || "").trim();
  const customUrl = String(s.SMS_API_URL || process.env.SMS_API_URL || "").trim();
  const normPhone = normalizeCustomerLookupPhone(toPhone);
  if (!normPhone) return { ok: false, error: "Invalid phone number" };
  if (!apiKey && !customUrl) return { ok: false, skipped: true, error: "SMS gateway is not configured" };

  try {
    let url = "";
    if (provider === "custom" && customUrl) {
      url = customUrl
        .replace(/\{phone\}/g, encodeURIComponent(normPhone))
        .replace(/\{message\}/g, encodeURIComponent(text))
        .replace(/\{apiKey\}/g, encodeURIComponent(apiKey))
        .replace(/\{senderId\}/g, encodeURIComponent(senderId));
      const r = await fetch(url, { method: "GET" });
      return { ok: r.ok, status: r.status };
    } else if (provider === "greenweb") {
      url = `https://api.greenweb.com.bd/api.php?token=${encodeURIComponent(apiKey)}&to=${encodeURIComponent(normPhone)}&message=${encodeURIComponent(text)}`;
      const r = await fetch(url, { method: "GET" });
      const body = await r.text();
      return { ok: r.ok && /ok/i.test(body), body: body.slice(0, 120) };
    } else {
      // Default: BulkSMSBD (http://bulksmsbd.net/api/smsapi)
      const params = new URLSearchParams({
        api_key: apiKey,
        type: "text",
        number: normPhone,
        message: text
      });
      if (senderId) params.set("senderid", senderId);
      url = `http://bulksmsbd.net/api/smsapi?${params.toString()}`;
      const r = await fetch(url, { method: "GET" });
      const body = await r.text();
      return { ok: r.ok && (/"response_code"\s*:\s*202/.test(body) || /success/i.test(body)), body: body.slice(0, 160) };
    }
  } catch (err) {
    console.error("SMS OTP send error:", err.message);
    return { ok: false, error: err.message };
  }
}

app.post("/api/customers/forgot-password/request", async (req, res) => {
  try {
    const cleanPhone = String(req.body?.phone || "").trim();
    if (!cleanPhone) return res.status(400).json({ error: "অনুগ্রহ করে আপনার রেজিস্টার্ড ফোন নম্বর দিন।" });
    const normInput = normalizeCustomerLookupPhone(cleanPhone);
    const customers = readJson(CUSTOMERS_FILE, []);
    const c = customers.find(u => {
      const up = String(u.phone || "").trim();
      return up === cleanPhone || (normInput && normalizeCustomerLookupPhone(up) === normInput);
    });
    if (!c) {
      return res.status(404).json({ error: "এই ফোন নম্বর দিয়ে কোনো অ্যাকাউন্ট পাওয়া যায়নি।" });
    }

    const key = normalizeCustomerLookupPhone(c.phone) || c.phone;
    const existing = customerResetOtps.get(key);
    const now = Date.now();
    if (existing && now - existing.lastSentAt < 60 * 1000) {
      const waitSec = Math.ceil((60 * 1000 - (now - existing.lastSentAt)) / 1000);
      return res.status(429).json({ error: `অনুগ্রহ করে ${waitSec} সেকেন্ড পর আবার OTP পাঠানোর চেষ্টা করুন।` });
    }

    const otp = String(crypto.randomInt(100000, 999999));
    customerResetOtps.set(key, {
      otp,
      expiresAt: now + 2 * 60 * 1000,
      attempts: 0,
      lastSentAt: now
    });

    const otpMsg =
      `🔐 Aureva Skincare পাসওয়ার্ড রিসেট কোড (OTP): ${otp}\n` +
      `এই কোডটি ২ মিনিট পর্যন্ত কার্যকর থাকবে। নিরাপত্তার জন্য এটি কারো সাথে শেয়ার করবেন না।`;
    const sendRes = await sendWhatsAppBotMessage(c.phone, otpMsg, { type: "password_reset_otp" });
    if (sendRes && sendRes.ok) {
      return res.json({
        status: "sent",
        channel: "whatsapp",
        message: "আপনার WhatsApp নম্বরে ৬ সংখ্যার OTP কোড পাঠানো হয়েছে। এটি ২ মিনিট কার্যকর থাকবে।"
      });
    }

    // Fallback: send OTP via SMS to phone number
    const smsRes = await sendSmsOtpMessage(c.phone, `Aureva Skincare Password Reset OTP: ${otp} (Valid for 2 minutes).`);
    if (smsRes && smsRes.ok) {
      return res.json({
        status: "sent",
        channel: "sms",
        message: "WhatsApp-এ OTP পাঠানো যায়নি, তাই আপনার ফোন নম্বরে SMS-এ ৬ সংখ্যার OTP পাঠানো হয়েছে। এটি ২ মিনিট কার্যকর থাকবে।"
      });
    }

    const s = getSettings();
    const supportWa = String(s.WHATSAPP_NUMBER || "").replace(/\D/g, "");
    return res.json({
      status: "unavailable",
      channel: "manual",
      whatsappSupport: supportWa,
      message: "এই মুহূর্তে অটোমেটিক WhatsApp বা SMS OTP পাঠানো যায়নি। অনুগ্রহ করে আমাদের WhatsApp সাপোর্টে মেসেজ করে পাসওয়ার্ড রিসেট করে নিন।"
    });
  } catch (err) {
    console.error("forgot-password/request error:", err);
    return res.status(500).json({ error: "OTP পাঠাতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।" });
  }
});

app.post("/api/customers/forgot-password/reset", (req, res) => {
  try {
    const cleanPhone = String(req.body?.phone || "").trim();
    const cleanOtp = String(req.body?.otp || "").trim();
    const newPassword = String(req.body?.newPassword || "");

    if (!cleanPhone || !cleanOtp || !newPassword) {
      return res.status(400).json({ error: "ফোন নম্বর, OTP কোড এবং নতুন পাসওয়ার্ড—সবগুলো দিন।" });
    }
    if (newPassword.length < 8) {
      return res.status(400).json({ error: "নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।" });
    }

    const normInput = normalizeCustomerLookupPhone(cleanPhone);
    const customers = readJson(CUSTOMERS_FILE, []);
    const idx = customers.findIndex(u => {
      const up = String(u.phone || "").trim();
      return up === cleanPhone || (normInput && normalizeCustomerLookupPhone(up) === normInput);
    });
    if (idx === -1) {
      return res.status(404).json({ error: "এই ফোন নম্বর দিয়ে কোনো অ্যাকাউন্ট পাওয়া যায়নি।" });
    }

    const c = customers[idx];
    const key = normalizeCustomerLookupPhone(c.phone) || c.phone;
    const entry = customerResetOtps.get(key);
    if (!entry) {
      return res.status(400).json({ error: "কোনো সক্রিয় OTP পাওয়া যায়নি। প্রথমে OTP কোড পাঠান।" });
    }
    if (Date.now() > entry.expiresAt) {
      customerResetOtps.delete(key);
      return res.status(400).json({ error: "OTP কোডের মেয়াদ শেষ হয়ে গেছে। আবার নতুন OTP নিন।" });
    }
    if (entry.attempts >= 5) {
      customerResetOtps.delete(key);
      return res.status(429).json({ error: "অনেকবার ভুল OTP দেওয়া হয়েছে। আবার নতুন OTP নিন।" });
    }
    if (entry.otp !== cleanOtp) {
      entry.attempts += 1;
      return res.status(400).json({ error: "ভুল OTP কোড। অনুগ্রহ করে সঠিক কোডটি দিন।" });
    }

    customers[idx].passwordHash = hashPassword(newPassword);
    customers[idx].passwordUpdatedAt = new Date().toISOString();
    writeJson(CUSTOMERS_FILE, customers);
    customerResetOtps.delete(key);

    return res.json({
      status: "success",
      token: signCustomerToken(c.phone),
      customer: { name: c.name, phone: c.phone, email: c.email, address: c.address },
      message: "পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে!"
    });
  } catch (err) {
    console.error("forgot-password/reset error:", err);
    return res.status(500).json({ error: "পাসওয়ার্ড পরিবর্তন করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।" });
  }
});

app.get("/api/customers", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const customers = readJson(CUSTOMERS_FILE, []).map(c => ({
    name: c.name || "",
    phone: c.phone || "",
    email: c.email || "",
    address: c.address || "",
    createdAt: c.createdAt || ""
  }));
  res.json(customers);
});

app.put("/api/customers/profile", (req, res) => {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : (req.body?.token || "");
  const phone = verifyCustomerToken(token);
  if (!phone) return res.status(401).json({ error: "Unauthorized" });
  const customers = readJson(CUSTOMERS_FILE, []);
  const idx = customers.findIndex(u => String(u.phone || "").trim() === phone);
  if (idx === -1) return res.status(404).json({ error: "Customer not found" });
  const { name, email, address, newPassword } = req.body || {};
  if (name !== undefined && String(name).trim()) customers[idx].name = String(name).trim();
  if (email !== undefined) customers[idx].email = String(email).trim();
  if (address !== undefined) customers[idx].address = String(address).trim();
  if (newPassword !== undefined && String(newPassword).length > 0 && String(newPassword).length < 8) return res.status(400).json({ error: "New password must be at least 8 characters long." });
  if (newPassword && String(newPassword).length >= 8) customers[idx].passwordHash = hashPassword(newPassword);
  writeJson(CUSTOMERS_FILE, customers);
  const c = customers[idx];
  res.json({ status: "success", customer: { name: c.name, phone: c.phone, email: c.email, address: c.address } });
});

app.post("/api/products/restore", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const prod = req.body?.product;
  if (!prod || !prod.id) return res.status(400).json({ error: "Invalid product snapshot." });
  const products = getProducts().filter(p => p.id !== prod.id);
  products.push(prod);
  writeJson(PRODUCTS_FILE, products);
  res.json({ status: "success", product: prod });
});

app.post("/api/orders/restore", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const ord = req.body?.order;
  if (!ord || !ord.orderRef) return res.status(400).json({ error: "Invalid order snapshot." });
  const orders = readJson(ORDERS_FILE, []).filter(o => o.orderRef !== ord.orderRef);
  orders.unshift(ord);
  writeJson(ORDERS_FILE, orders);
  res.json({ status: "success", order: ord });
});

app.get("/api/customers/orders", async (req, res) => {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : (req.query.token || "");
  const phone = verifyCustomerToken(token);
  if (!phone) return res.status(401).json({ error: "Unauthorized" });
  const allOrders = readJson(ORDERS_FILE, []);
  const s = getSettings();
  let changed = false;
  const custOrders = allOrders.filter(o => String(o.phone || "").trim() === phone);
  await Promise.allSettled(custOrders.map(async (o) => {
    const ds = String(o.deliveryStatus || "").toUpperCase();
    if (ds === "DELIVERED" || ds === "CANCELLED") return;
    if (!o.courier || !o.courier.provider || !o.courier.trackingCode) return;
    try {
      const tr = await trackParcel(s, {
        provider: o.courier.provider,
        trackingCode: o.courier.trackingCode,
        consignmentId: o.courier.consignmentId
      });
      if (tr && tr.status) {
        o.courier.status = tr.status;
        if (isDeliveredStatus(tr.status)) o.deliveryStatus = "DELIVERED";
        else if (isCancelledOrReturnedStatus(tr.status)) { o.deliveryStatus = "CANCELLED"; reverseOrderLoyaltyPoints(o, "COURIER_CANCELLED"); }
        changed = true;
      }
    } catch {}
  }));
  if (changed) writeJson(ORDERS_FILE, allOrders);
  res.json({ orders: custOrders });
});

// Abandoned Carts & Follow-up Reminders

async function notifyBackInStockWaiters(prod, prevStock, newStock) {
  if (!(Number(prevStock) <= 0 && Number(newStock) > 0) || !prod?.id) return;
  try {
    const alerts = readJson(STOCK_ALERTS_FILE, []);
    let changed = false;
    const s = getSettings();
    for (const a of alerts) {
      if (a.notifiedAt || a.productId !== prod.id || !a.phone) continue;
      const msg = `আসসালামু আলাইকুম${a.name ? " " + a.name : ""}! 🎉 আপনার পছন্দের ${prod.brand ? prod.brand + " " : ""}${prod.name} এখন Aureva Skincare-এ আবার স্টকে এসেছে! অর্ডার করতে ভিজিট করুন: https://www.aurevaskincarebd.com/product/${encodeURIComponent(makeProductSlug(prod))}`;
      await sendAutoFollowupWhatsApp(a.phone, msg, a.name || "", s.AUTO_WA_TEMPLATE_NAME || "").catch(() => {});
      a.notifiedAt = new Date().toISOString();
      changed = true;
    }
    if (changed) writeJson(STOCK_ALERTS_FILE, alerts);
  } catch {}
}

async function sendOrderConfirmationWhatsApp(order) {
  if (!order || !order.phone) return;
  try {
    const s = getSettings();
    const itemsTxt = (Array.isArray(order.items) && order.items.length)
      ? order.items.map(it => `${it.name || it.id} x${it.qty || 1}`).join(", ")
      : (order.itemsSummary || "Skincare Order");
    const paySt = String(order.paymentStatus || "").toUpperCase();
    const payLine = paySt === "PAID"
      ? `পেমেন্ট: Paid Online (৳${Number(order.total || 0).toLocaleString()})`
      : (paySt === "PARTIAL_ADVANCE_PAID"
          ? `অগ্রিম পেমেন্ট: ৳${Number(order.advancePaid || 0).toLocaleString()} • বাকি COD: ৳${Number(order.codDue || 0).toLocaleString()}`
          : `মোট বিল (COD): ৳${Number(order.total || 0).toLocaleString()}`);
    const msg = `আসসালামু আলাইকুম${order.name ? " " + order.name : ""}! ✅ Aureva Skincare-এ আপনার অর্ডার (${order.orderRef}) কনফার্ম হয়েছে।\nআইটেম: ${itemsTxt}\n${payLine}\nধন্যবাদ! ট্র্যাক করতে ভিজিট করুন: https://www.aurevaskincarebd.com`;
    await sendAutoFollowupWhatsApp(order.phone, msg, order.name || "", s.AUTO_WA_TEMPLATE_NAME || "").catch(() => {});
  } catch {}
}

// ============================================================
// REVIEWS & BACK-IN-STOCK ALERTS API
// ============================================================
app.get("/api/reviews", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  const isAdmin = Boolean(key && key === (getSettings().ADMIN_KEY || ADMIN_KEY));
  const pid = String(req.query.productId || "").trim();
  const rawList = readJson(REVIEWS_FILE, []);
  const sanitize = (r) => {
    if (isAdmin) return r;
    const { phone: _hiddenPhone, ...pub } = r;
    return pub;
  };
  if (pid) {
    const filtered = rawList.filter(r => r.productId === pid);
    const avg = filtered.length ? Number((filtered.reduce((s, x) => s + (Number(x.rating) || 5), 0) / filtered.length).toFixed(1)) : 0;
    return res.json({ reviews: filtered.map(sanitize), avg, count: filtered.length });
  }
  const summary = {};
  for (const r of rawList) {
    if (!summary[r.productId]) summary[r.productId] = { sum: 0, count: 0 };
    summary[r.productId].sum += Number(r.rating) || 5;
    summary[r.productId].count += 1;
  }
  const ratings = {};
  for (const [k, v] of Object.entries(summary)) {
    ratings[k] = { avg: Number((v.sum / v.count).toFixed(1)), count: v.count };
  }
  res.json({ reviews: (isAdmin ? rawList : rawList.slice(0, 100)).map(sanitize), ratings });
});


function normalizeLoyaltyPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.startsWith("8801") && digits.length >= 13) return "0" + digits.slice(3, 13);
  if (digits.startsWith("01") && digits.length >= 11) return digits.slice(0, 11);
  if (digits.startsWith("1") && digits.length === 10) return "0" + digits;
  return digits.length >= 10 ? digits : "";
}

function getLoyaltyMap() {
  const data = readJson(LOYALTY_FILE, {});
  return (data && typeof data === "object" && !Array.isArray(data)) ? data : {};
}

function getLoyaltyAccount(phone) {
  const norm = normalizeLoyaltyPhone(phone);
  if (!norm) return { phone: "", points: 0, totalEarned: 0, totalRedeemed: 0, reviewedProducts: [], history: [] };
  const map = getLoyaltyMap();
  const rec = map[norm] || {};
  return {
    phone: norm,
    points: Math.max(0, Math.floor(Number(rec.points) || 0)),
    totalEarned: Math.max(0, Math.floor(Number(rec.totalEarned) || 0)),
    totalRedeemed: Math.max(0, Math.floor(Number(rec.totalRedeemed) || 0)),
    reviewedProducts: Array.isArray(rec.reviewedProducts) ? rec.reviewedProducts : [],
    history: Array.isArray(rec.history) ? rec.history : []
  };
}

function addLoyaltyPoints(phone, delta, reason, ref = "", extra = {}) {
  const norm = normalizeLoyaltyPhone(phone);
  const d = Math.trunc(Number(delta) || 0);
  if (!norm || d === 0) return getLoyaltyAccount(phone);
  const map = getLoyaltyMap();
  const cur = map[norm] || { phone: norm, points: 0, totalEarned: 0, totalRedeemed: 0, reviewedProducts: [], history: [] };
  const nextPts = Math.max(0, Math.floor(Number(cur.points) || 0) + d);
  cur.points = nextPts;
  if (extra.isReversal) {
    if (d < 0) cur.totalEarned = Math.max(0, Math.floor(Number(cur.totalEarned) || 0) - Math.abs(d));
    if (d > 0) cur.totalRedeemed = Math.max(0, Math.floor(Number(cur.totalRedeemed) || 0) - d);
  } else {
    if (d > 0) cur.totalEarned = Math.floor(Number(cur.totalEarned) || 0) + d;
    if (d < 0) cur.totalRedeemed = Math.floor(Number(cur.totalRedeemed) || 0) + Math.abs(d);
  }
  if (extra.reviewedProductId) {
    const rp = Array.isArray(cur.reviewedProducts) ? cur.reviewedProducts : [];
    if (!rp.includes(extra.reviewedProductId)) rp.push(extra.reviewedProductId);
    cur.reviewedProducts = rp;
  }
  const hist = Array.isArray(cur.history) ? cur.history : [];
  hist.unshift({ delta: d, reason: String(reason || ""), ref: String(ref || ""), at: new Date().toISOString() });
  if (hist.length > 40) hist.length = 40;
  cur.history = hist;
  cur.updatedAt = new Date().toISOString();
  map[norm] = cur;
  writeJson(LOYALTY_FILE, map);
  return cur;
}

function reverseOrderLoyaltyPoints(order, reason = "ORDER_CANCELLED") {
  if (!order || !order.customer?.phone) return false;
  let changed = false;
  const earned = Math.max(0, Math.floor(Number(order.loyaltyPointsEarned) || 0));
  if (earned > 0 && order.loyaltyPointsPending !== true && !order.loyaltyEarnedReversed) {
    addLoyaltyPoints(order.customer.phone, -earned, `${reason}_EARN_REVERSAL`, order.orderRef || "", { isReversal: true });
    order.loyaltyEarnedReversed = true;
    changed = true;
  } else if (order.loyaltyPointsPending === true && !order.loyaltyEarnedReversed) {
    order.loyaltyEarnedReversed = true;
    changed = true;
  }
  const used = Math.max(0, Math.floor(Number(order.loyaltyPointsUsed) || 0));
  if (used > 0 && !order.loyaltyRefunded) {
    addLoyaltyPoints(order.customer.phone, used, `${reason}_REDEEM_REFUND`, order.orderRef || "", { isReversal: true });
    order.loyaltyRefunded = true;
    changed = true;
  }
  return changed;
}

app.get("/api/loyalty/balance", (req, res) => {
  const acc = getLoyaltyAccount(req.query.phone || "");
  res.json({
    ok: true,
    phone: acc.phone,
    points: acc.points,
    totalEarned: acc.totalEarned,
    totalRedeemed: acc.totalRedeemed,
    minRedeem: 1,
    pointValueBdt: 1,
    history: acc.history.slice(0, 5)
  });
});

app.get("/api/admin/loyalty", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const list = Object.values(getLoyaltyMap()).sort((a, b) => (Number(b.points) || 0) - (Number(a.points) || 0));
  res.json({ ok: true, accounts: list });
});

app.post("/api/admin/loyalty/adjust", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const { phone, delta, reason } = req.body || {};
  const acc = addLoyaltyPoints(phone, delta, reason || "Admin Adjustment", "ADMIN");
  res.json({ ok: true, account: acc });
});

app.post("/api/reviews", (req, res) => {
  const { productId, name, phone, rating, comment } = req.body || {};
  const pid = String(productId || "").trim();
  const nm = String(name || "").trim();
  const cm = String(comment || "").trim();
  const rt = Math.min(5, Math.max(1, Math.round(Number(rating) || 5)));
  if (!pid || !nm || !cm) return res.status(400).json({ ok: false, error: "নাম, মোবাইল নম্বর ও রিভিউ লিখুন।" });
  if (cm.length < 10) return res.status(400).json({ ok: false, error: "দয়া করে অন্তত ১০ অক্ষরের একটি অর্থপূর্ণ রিভিউ লিখুন।" });

  const normPh = formatBdWaPhone(phone || "");
  if (!normPh || !/^8801[3-9]\d{8}$/.test(normPh)) {
    return res.status(400).json({ ok: false, error: "দয়া করে অর্ডারে ব্যবহৃত সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন।" });
  }
  const orders = readJson(ORDERS_FILE, []);
  const verifiedBuyer = orders.some(o => {
    const ds = String(o.deliveryStatus || "").toUpperCase();
    if (ds === "CANCELLED" || ds === "RETURNED") return false;
    return formatBdWaPhone(o.phone) === normPh &&
      Array.isArray(o.items) && o.items.some(it => it.id === pid);
  });
  if (!verifiedBuyer) {
    return res.status(403).json({
      ok: false,
      error: "দুঃখিত, শুধু এই প্রোডাক্টটি ক্রয়কৃত Verified Buyer-রাই রিভিউ দিতে পারবেন। অর্ডার করা মোবাইল নম্বরটি ব্যবহার করুন।"
    });
  }

  const list = readJson(REVIEWS_FILE, []);
  const existingIdx = list.findIndex(r => r.productId === pid && r.phone && formatBdWaPhone(r.phone) === normPh);
  if (existingIdx !== -1) {
    const prev = list[existingIdx];
    const updatedRec = {
      ...prev,
      name: nm,
      rating: rt,
      comment: cm.slice(0, 600),
      verifiedBuyer: true,
      updatedAt: new Date().toISOString()
    };
    list[existingIdx] = updatedRec;
    writeJson(REVIEWS_FILE, list);
    const acc = getLoyaltyAccount(normPh);
    const { phone: _hiddenPhone, ...publicRec } = updatedRec;
    return res.json({
      ok: true,
      updated: true,
      review: publicRec,
      loyaltyPointsEarned: 0,
      loyaltyBalance: acc ? acc.points : 0
    });
  }

  const rec = {
    id: `REV-${Date.now().toString(36).toUpperCase()}`,
    productId: pid,
    name: nm,
    phone: normPh || "",
    rating: rt,
    comment: cm.slice(0, 600),
    verifiedBuyer,
    createdAt: new Date().toISOString()
  };
  list.unshift(rec);
  if (list.length > 500) list.length = 500;
  writeJson(REVIEWS_FILE, list);
  let loyaltyPointsEarned = 0;
  let loyaltyBalance = 0;
  if (normPh) {
    const acc = getLoyaltyAccount(normPh);
    if (!acc.reviewedProducts.includes(pid)) {
      const updatedAcc = addLoyaltyPoints(normPh, 1, "Product Review Reward", pid, { reviewedProductId: pid });
      loyaltyPointsEarned = 1;
      loyaltyBalance = updatedAcc.points;
    } else {
      loyaltyBalance = acc.points;
    }
  }
  const { phone: _hiddenPhone, ...publicRec } = rec;
  res.json({ ok: true, updated: false, review: publicRec, loyaltyPointsEarned, loyaltyBalance });
});

app.delete("/api/reviews/:id", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const list = readJson(REVIEWS_FILE, []).filter(r => r.id !== req.params.id);
  writeJson(REVIEWS_FILE, list);
  res.json({ ok: true });
});

app.post("/api/stock-alerts", (req, res) => {
  const { productId, productName, phone, name } = req.body || {};
  const pid = String(productId || "").trim();
  const normPh = formatBdWaPhone(phone || "");
  if (!pid || !normPh) return res.status(400).json({ ok: false, error: "সঠিক WhatsApp / মোবাইল নম্বর দিন।" });
  const list = readJson(STOCK_ALERTS_FILE, []);
  const exists = list.some(a => !a.notifiedAt && a.productId === pid && formatBdWaPhone(a.phone) === normPh);
  if (!exists) {
    list.unshift({
      id: `SA-${Date.now().toString(36).toUpperCase()}`,
      productId: pid,
      productName: String(productName || "").trim(),
      phone: String(phone || "").trim(),
      name: String(name || "").trim(),
      createdAt: new Date().toISOString(),
      notifiedAt: ""
    });
    if (list.length > 500) list.length = 500;
    writeJson(STOCK_ALERTS_FILE, list);
  }
  res.json({ ok: true });
});

app.get("/api/stock-alerts", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  res.json(readJson(STOCK_ALERTS_FILE, []));
});

// --- Product Q&A ---
app.get("/api/qa", (req, res) => {
  const list = readJson(QA_FILE, []);
  const pid = String(req.query.productId || "").trim();
  if (String(req.query.all || "") === "1") {
    const key = req.query.key || req.headers["x-admin-key"];
    if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
    return res.json({ items: list });
  }
  const filtered = list.filter(q => (!pid || q.productId === pid) && String(q.answer || "").trim());
  res.json({ items: filtered });
});

app.post("/api/qa", (req, res) => {
  const { productId, productName, name, question } = req.body || {};
  const pid = String(productId || "").trim();
  const nm = String(name || "").trim() || "Guest";
  const qs = String(question || "").trim();
  if (!pid || !qs) return res.status(400).json({ ok: false, error: "প্রশ্ন লিখুন।" });
  const list = readJson(QA_FILE, []);
  const rec = {
    id: `QA-${Date.now().toString(36).toUpperCase()}`,
    productId: pid,
    productName: String(productName || "").trim(),
    name: nm.slice(0, 80),
    question: qs.slice(0, 500),
    answer: "",
    createdAt: new Date().toISOString(),
    answeredAt: ""
  };
  list.unshift(rec);
  if (list.length > 500) list.length = 500;
  writeJson(QA_FILE, list);
  res.json({ ok: true, item: rec });
});

app.put("/api/qa/:id", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const ans = String((req.body && req.body.answer) || "").trim();
  const list = readJson(QA_FILE, []);
  const idx = list.findIndex(q => q.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "Not found" });
  list[idx].answer = ans.slice(0, 1000);
  list[idx].answeredAt = ans ? new Date().toISOString() : "";
  writeJson(QA_FILE, list);
  res.json({ ok: true, item: list[idx] });
});

app.delete("/api/qa/:id", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const list = readJson(QA_FILE, []).filter(q => q.id !== req.params.id);
  writeJson(QA_FILE, list);
  res.json({ ok: true });
});

// --- Public Live Order Tracking ---
app.get("/api/orders/track", (req, res) => {
  const ref = String(req.query.orderRef || "").trim().toUpperCase();
  const rawPh = String(req.query.phone || "").replace(/\D/g, "");
  const phTail = rawPh.slice(-10);
  if (!ref || phTail.length < 8) {
    return res.status(400).json({ ok: false, error: "সঠিক Order Ref এবং মোবাইল নম্বর দিন।" });
  }
  const orders = readJson(ORDERS_FILE, []);
  const found = orders.find(o => {
    const oRef = String(o.orderRef || "").trim().toUpperCase();
    const oPh = String(o.phone || "").replace(/\D/g, "").slice(-10);
    return oRef === ref && oPh === phTail;
  });
  if (!found) {
    return res.status(404).json({ ok: false, error: "এই Order Ref ও ফোন নম্বরে কোনো অর্ডার পাওয়া যায়নি।" });
  }
  const items = Array.isArray(found.items) ? found.items.map(it => ({ name: it.name || it.id, qty: Number(it.qty) || 1, price: Number(it.price) || 0 })) : [];
  res.json({
    ok: true,
    order: {
      orderRef: found.orderRef,
      createdAt: found.createdAt,
      deliveryStatus: found.deliveryStatus || "pending",
      paymentMethod: found.paymentMethod || "COD",
      paymentStatus: found.paymentStatus || "PENDING",
      courier: found.courier || "",
      trackingCode: found.trackingCode || "",
      total: Number(found.total) || 0,
      items
    }
  });
});

function isPhoneBlocked(rawPhone) {
  const tail = String(rawPhone || "").replace(/\D/g, "").slice(-10);
  if (tail.length < 8) return false;
  const list = readJson(BLOCKED_PHONES_FILE, []);
  return list.some(b => String(b.phone || "").replace(/\D/g, "").slice(-10) === tail);
}

app.get("/api/blocked-phones", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  res.json({ items: readJson(BLOCKED_PHONES_FILE, []) });
});

app.post("/api/blocked-phones", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const rawPh = String((req.body && req.body.phone) || "").trim();
  const tail = rawPh.replace(/\D/g, "").slice(-10);
  if (tail.length < 8) return res.status(400).json({ error: "সঠিক ফোন নম্বর দিন।" });
  const reason = String((req.body && req.body.reason) || "Fake / Repeated Return").trim();
  const list = readJson(BLOCKED_PHONES_FILE, []).filter(b => String(b.phone || "").replace(/\D/g, "").slice(-10) !== tail);
  list.unshift({ phone: rawPh, reason, createdAt: new Date().toISOString() });
  writeJson(BLOCKED_PHONES_FILE, list);
  res.json({ ok: true, items: list });
});

app.delete("/api/blocked-phones/:phone", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });

// --- Product Authenticity Proof Gallery (Photos & Videos) ---
app.get("/api/auth-proofs", (req, res) => {
  res.removeHeader("Pragma"); res.removeHeader("Expires");
  res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
  res.json({ items: readJson(AUTH_PROOFS_FILE, []) });
});

app.post("/api/auth-proofs", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const { title, caption, mediaType, mediaUrl } = req.body || {};
  const url = String(mediaUrl || "").trim();
  if (!url) return res.status(400).json({ ok: false, error: "ছবি বা ভিডিও আপলোড করুন অথবা লিংক দিন।" });
  const list = readJson(AUTH_PROOFS_FILE, []);
  const rec = {
    id: `AP-${Date.now().toString(36).toUpperCase()}`,
    title: String(title || "Authentic K-Beauty Proof").trim().slice(0, 120),
    caption: String(caption || "").trim().slice(0, 300),
    mediaType: (mediaType === "video" || /^data:video\//i.test(url) || /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url) || /(youtube\.com|youtu\.be|facebook\.com.*\/(video|reel)|fb\.watch|instagram\.com\/(reel|p)\/|tiktok\.com\/|vimeo\.com\/|drive\.google\.com\/file\/)/i.test(url)) ? "video" : "image",
    mediaUrl: url,
    createdAt: new Date().toISOString()
  };
  list.unshift(rec);
  if (list.length > 100) list.length = 100;
  writeJson(AUTH_PROOFS_FILE, list);
  res.json({ ok: true, item: rec, items: list });
});

app.delete("/api/auth-proofs/:id", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const list = readJson(AUTH_PROOFS_FILE, []).filter(x => x.id !== req.params.id);
  writeJson(AUTH_PROOFS_FILE, list);
  res.json({ ok: true, items: list });
});
  const tail = String(req.params.phone || "").replace(/\D/g, "").slice(-10);
  const list = readJson(BLOCKED_PHONES_FILE, []).filter(b => String(b.phone || "").replace(/\D/g, "").slice(-10) !== tail);
  writeJson(BLOCKED_PHONES_FILE, list);
  res.json({ ok: true, items: list });
});

app.post("/api/abandoned-carts", (req, res) => {
  try {
    const { cartSessionId, name, phone, email, itemsSummary, items, subtotal } = req.body || {};
    const sid = String(cartSessionId || "").trim();
    const ph = String(phone || "").trim();
    if (!sid && !ph) return res.json({ ok: false });
    let list = readJson(ABANDONED_FILE, []);
    if (!Array.isArray(items) || items.length === 0) {
      return res.json({ ok: true, kept: true });
    }
    const idx = list.findIndex(x => (sid && x.cartSessionId === sid) || (ph && x.phone === ph));
    const rec = {
      id: idx !== -1 ? list[idx].id : ("CART-" + Date.now().toString(36).toUpperCase()),
      cartSessionId: sid,
      name: String(name || (idx !== -1 ? list[idx].name : "") || "Guest Visitor").trim(),
      phone: ph || (idx !== -1 ? list[idx].phone : ""),
      email: String(email || (idx !== -1 ? list[idx].email : "")).trim(),
      itemsSummary: String(itemsSummary || "").trim(),
      items,
      subtotal: Number(subtotal) || 0,
      updatedAt: new Date().toISOString()
    };
    if (idx !== -1) list[idx] = rec;
    else list.unshift(rec);
    if (list.length > 200) list = list.slice(0, 200);
    writeJson(ABANDONED_FILE, list);
    res.json({ ok: true });
  } catch {
    res.json({ ok: false });
  }
});

app.get("/api/abandoned-carts", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  res.json(readJson(ABANDONED_FILE, []));
});

app.delete("/api/abandoned-carts/:id", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const list = readJson(ABANDONED_FILE, []).filter(x => x.id !== req.params.id);
  writeJson(ABANDONED_FILE, list);
  res.json({ status: "success" });
});

app.post("/api/followups/send-email", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const s = getSettings();
  const resendKey = String(s.RESEND_API_KEY || "").trim();
  const fromEmail = String(s.FOLLOWUP_EMAIL || "").trim();
  if (!resendKey) return res.status(400).json({ fallbackMailto: true, error: "No Resend API Key configured." });
  const recipients = Array.isArray(req.body?.recipients) ? req.body.recipients : [];
  if (!recipients.length) return res.status(400).json({ error: "No recipients." });

  let sent = 0, failed = 0, lastErr = "";
  const sender = fromEmail ? `Aureva Skincare <${fromEmail}>` : "Aureva Skincare <onboarding@resend.dev>";
  for (const r of recipients) {
    if (!r.email) { failed++; continue; }
    try {
      const resp = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { "Authorization": `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: sender,
          reply_to: fromEmail || undefined,
          to: [r.email],
          subject: r.subject || "Aureva Skincare Update",
          text: r.body || ""
        })
      });
      if (resp.ok) { sent++; if (r.orderRef) logOrderFollowup(r.orderRef, "Email"); }
      else {
        failed++;
        const j = await resp.json().catch(() => ({}));
        lastErr = j?.message || `HTTP ${resp.status}`;
      }
    } catch (e) {
      failed++;
      lastErr = e.message;
    }
  }
  res.json({ status: "success", sent, failed, lastErr });
});

function normalizeWaPhone(phone) {
  let digits = String(phone || "").replace(/\D/g, "");
  if (digits.startsWith("01") && digits.length === 11) digits = "88" + digits;
  return digits;
}

function logOrderFollowup(orderRef, channel) {
  if (!orderRef) return;
  const orders = readJson(ORDERS_FILE, []);
  const idx = orders.findIndex(o => o.orderRef === orderRef);
  if (idx === -1) return;
  orders[idx].remindedAt = new Date().toISOString();
  orders[idx].followupCount = (Number(orders[idx].followupCount) || 0) + 1;
  if (!Array.isArray(orders[idx].followupLogs)) orders[idx].followupLogs = [];
  orders[idx].followupLogs.push({ channel: channel || "Manual", at: orders[idx].remindedAt });
  writeJson(ORDERS_FILE, orders);
}

app.post("/api/followups/send-whatsapp", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const s = getSettings();
  const phoneId = String(s.WHATSAPP_PHONE_ID || "").trim();
  const token = String(s.WHATSAPP_TOKEN || "").trim();
  const webhookUrl = String(s.WHATSAPP_WEBHOOK_URL || "").trim();
  if (!webhookUrl && (!phoneId || !token)) {
    return res.status(400).json({ fallbackWa: true, error: "WhatsApp API / Webhook not configured in Sender Setup." });
  }
  const recipients = Array.isArray(req.body?.recipients) ? req.body.recipients : [];
  if (!recipients.length) return res.status(400).json({ error: "No recipients." });

  let sent = 0, failed = 0, lastErr = "";
  for (const r of recipients) {
    const to = normalizeWaPhone(r.phone);
    if (!to) { failed++; continue; }
    try {
      let resp;
      if (webhookUrl) {
        resp = await fetch(webhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ to, phone: to, message: r.body || "", name: r.name || "" })
        });
      } else {
        resp = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(phoneId)}/messages`, {
          method: "POST",
          headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { body: r.body || "" } })
        });
      }
      if (resp.ok) {
        sent++;
        if (r.orderRef) logOrderFollowup(r.orderRef, "WhatsApp");
      } else {
        failed++;
        const j = await resp.json().catch(() => ({}));
        lastErr = j?.error?.message || `HTTP ${resp.status}`;
      }
    } catch (e) {
      failed++;
      lastErr = e.message;
    }
  }
  res.json({ status: "success", sent, failed, lastErr });
});

app.post("/api/orders/:orderRef/reminded", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const orders = readJson(ORDERS_FILE, []);
  const idx = orders.findIndex(o => o.orderRef === req.params.orderRef);
  if (idx === -1) return res.status(404).json({ error: "Order not found" });
  const ch = String(req.body?.channel || "Manual");
  orders[idx].remindedAt = new Date().toISOString();
  orders[idx].followupCount = (Number(orders[idx].followupCount) || 0) + 1;
  if (!Array.isArray(orders[idx].followupLogs)) orders[idx].followupLogs = [];
  orders[idx].followupLogs.push({ channel: ch, at: orders[idx].remindedAt });
  writeJson(ORDERS_FILE, orders);
  res.json({ status: "success", remindedAt: orders[idx].remindedAt, followupCount: orders[idx].followupCount });
});

// Bulk Courier Booking
app.post("/api/courier/book-bulk", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const { orderRefs, provider } = req.body || {};
  const refs = Array.isArray(orderRefs) ? orderRefs : [];
  let bookedCount = 0;
  let failedCount = 0;
  const results = [];
  for (const ref of refs) {
    const r = await autoBookOrder(ref, provider);
    if (r.booked) bookedCount++;
    else failedCount++;
    results.push({ orderRef: ref, ...r });
  }
  res.json({ status: "success", bookedCount, failedCount, results });
});

function isOrderDelivered(o) {
  if (!o) return false;
  if (String(o.deliveryStatus || "").toUpperCase() === "DELIVERED") return true;
  const st = String(o.courier?.liveStatus || o.courier?.status || "").toLowerCase();
  return st.includes("delivered") && !st.includes("partial") && !st.includes("cancel") && !st.includes("return") && !st.includes("un") && !st.includes("not");
}

app.post("/api/orders/:orderRef/delivery-status", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const orders = readJson(ORDERS_FILE, []);
  const idx = orders.findIndex(o => o.orderRef === req.params.orderRef);
  if (idx === -1) return res.status(404).json({ error: "Order not found" });
  const nextStatus = String(req.body?.deliveryStatus || "DELIVERED").toUpperCase();
  orders[idx].deliveryStatus = nextStatus;
  if (nextStatus === "DELIVERED" && !orders[idx].deliveredAt) orders[idx].deliveredAt = new Date().toISOString();
  if (orders[idx].courier) orders[idx].courier.status = nextStatus === "DELIVERED" ? "delivered" : nextStatus.toLowerCase();
  if (nextStatus === "CANCELLED" || nextStatus === "RETURNED") {
    reverseOrderLoyaltyPoints(orders[idx], `ORDER_${nextStatus}`);
  }
  if (nextStatus === "CANCELLED" || nextStatus === "RETURNED") {
    restoreOrderStock(orders[idx], nextStatus);
    pushToGoogleSheet("ORDER_STATUS_UPDATE", {
      orderRef: orders[idx].orderRef,
      deliveryStatus: nextStatus === "RETURNED" ? "রিটার্নড" : "ক্যানসেলড",
      tracking: orders[idx].courier?.trackingCode ? `${orders[idx].courier.provider || ""}: ${orders[idx].courier.trackingCode}` : undefined
    });
  }
  writeJson(ORDERS_FILE, orders);
  res.json({ status: "success", order: orders[idx] });
});

let lastCourierSyncAt = 0;
async function runCourierAutoSync(force = false) {
  const now = Date.now();
  if (!force && now - lastCourierSyncAt < 60000) return { checked: 0, newlyDelivered: 0, skipped: true };
  lastCourierSyncAt = now;
  const orders = readJson(ORDERS_FILE, []);
  const settings = getSettings();
  let checked = 0, newlyDelivered = 0, newlyCancelled = 0, dirty = false;

  for (let i = 0; i < orders.length; i++) {
    const o = orders[i];
    if (!o.courier || !o.courier.trackingCode) continue;
    const curDs = String(o.deliveryStatus || "").toUpperCase();
    if (curDs === "DELIVERED" || curDs === "CANCELLED" || curDs === "RETURNED") continue;
    checked++;
    try {
      const live = await trackParcel(o, settings);
      if (live) {
        if (orders[i].courier.liveStatus !== String(live)) dirty = true;
        orders[i].courier.liveStatus = String(live);
        orders[i].courier.status = String(live);
        if (isOrderDelivered(orders[i])) {
          orders[i].deliveryStatus = "DELIVERED";
          if (!orders[i].deliveredAt) orders[i].deliveredAt = new Date().toISOString();
          if (String(orders[i].paymentMethod || "").toUpperCase() === "COD") orders[i].paymentStatus = "PAID";
          newlyDelivered++;
          dirty = true;
          pushToGoogleSheet("ORDER_STATUS_UPDATE", { orderRef: orders[i].orderRef, deliveryStatus: "ডেলিভার্ড & পেইড", tracking: `${orders[i].courier.provider || ""}: ${orders[i].courier.trackingCode}` });
        } else if (/cancel|return/i.test(String(live))) {
          orders[i].deliveryStatus = "CANCELLED";
          reverseOrderLoyaltyPoints(orders[i], "COURIER_CANCELLED");
          newlyCancelled++;
          dirty = true;
          restoreOrderStock(orders[i], "COURIER_CANCELLED");
          pushToGoogleSheet("ORDER_STATUS_UPDATE", { orderRef: orders[i].orderRef, deliveryStatus: "ক্যানসেলড", tracking: `${orders[i].courier.provider || ""}: ${orders[i].courier.trackingCode}` });
        }
      }
    } catch {}
  }
  if (dirty) {
    const latestOrders = readJson(ORDERS_FILE, []);
    const updatedMap = new Map(orders.map(o => [String(o.orderRef || "").trim().toUpperCase(), o]));
    const mergedOrders = latestOrders.map(lo => {
      const u = updatedMap.get(String(lo.orderRef || "").trim().toUpperCase());
      return u ? { ...lo, courier: u.courier, deliveryStatus: u.deliveryStatus, deliveredAt: u.deliveredAt, paymentStatus: u.paymentStatus, stockRestored: u.stockRestored, stockDeducted: u.stockDeducted } : lo;
    });
    writeJson(ORDERS_FILE, mergedOrders);
  }
  return { checked, newlyDelivered, newlyCancelled };
}

// Background auto-sync every 5 minutes
setInterval(() => { runCourierAutoSync(false).catch(() => {}); }, 5 * 60 * 1000);
setTimeout(() => { runCourierAutoSync(false).catch(() => {}); }, 15000);

app.post("/api/reports/sync-deliveries", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const result = await runCourierAutoSync(true);
  res.json({ status: "success", ...result });
});

// Daily/Monthly Sales, Profit & Loss & Low-Stock Reports (Successful Deliveries Only)
app.get("/api/reports/summary", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const orders = readJson(ORDERS_FILE, []);
  const products = getProducts();
  const costLookup = {};
  products.forEach(p => { costLookup[p.id] = Number(p.costPrice) || 0; });

  const toDhakaDate = (iso) => {
    const d = new Date(new Date(iso || Date.now()).getTime() + 6 * 3600 * 1000);
    return d.toISOString().slice(0, 10);
  };
  const todayStr = toDhakaDate(new Date().toISOString());
  const monthStr = todayStr.slice(0, 7);

  let todaySales = 0, todayOrders = 0, todayProfit = 0;
  let monthSales = 0, monthOrders = 0, monthProfit = 0;
  let totalSales = 0, totalCost = 0, deliveredCount = 0;
  let pendingOrders = 0, pendingSales = 0;
  let cancelledCount = 0, cancelledSales = 0;
  const dailyMap = {};
  const monthlyMap = {};
  const deliveredOrders = [];
  const cancelledOrders = [];
  const topProdMap = {};

  orders.forEach(o => {
    const rev = Number(o.total) || 0;
    const isCanc = String(o.deliveryStatus || "").toUpperCase() === "CANCELLED" || /cancel|return/i.test(String(o.courier?.liveStatus || o.courier?.status || ""));
    if (!isOrderDelivered(o)) {
      if (isCanc) {
        cancelledCount++;
        cancelledSales += rev;
        cancelledOrders.push({
          orderRef: o.orderRef,
          date: toDhakaDate(o.createdAt),
          name: o.name,
          phone: o.phone,
          courier: o.courier?.provider || o.paymentMethod,
          trackingCode: o.courier?.trackingCode || "-",
          status: o.courier?.liveStatus || o.courier?.status || "CANCELLED",
          sales: rev
        });
      } else {
        pendingOrders++;
        pendingSales += rev;
      }
      return;
    }

    deliveredCount++;
    const ordCost = Array.isArray(o.items)
      ? o.items.reduce((s, it) => s + (Number(it.lineCost) || ((costLookup[it.id] || 0) * (Number(it.qty) || 1))), 0)
      : 0;
    const ordProfit = rev - ordCost;
    const dKey = toDhakaDate(o.createdAt);
    const mKey = dKey.slice(0, 7);

    totalSales += rev;
    totalCost += ordCost;
    if (dKey === todayStr) { todaySales += rev; todayOrders++; todayProfit += ordProfit; }
    if (mKey === monthStr) { monthSales += rev; monthOrders++; monthProfit += ordProfit; }

    dailyMap[dKey] = dailyMap[dKey] || { period: dKey, orders: 0, sales: 0, cost: 0, profit: 0 };
    dailyMap[dKey].orders++; dailyMap[dKey].sales += rev; dailyMap[dKey].cost += ordCost; dailyMap[dKey].profit += ordProfit;

    monthlyMap[mKey] = monthlyMap[mKey] || { period: mKey, orders: 0, sales: 0, cost: 0, profit: 0 };
    monthlyMap[mKey].orders++; monthlyMap[mKey].sales += rev; monthlyMap[mKey].cost += ordCost; monthlyMap[mKey].profit += ordProfit;

    if (Array.isArray(o.items)) {
      o.items.forEach(it => {
        const key = it.id || it.name || "Unknown";
        if (!topProdMap[key]) topProdMap[key] = { id: it.id || "", name: it.name || key, qty: 0, revenue: 0 };
        topProdMap[key].qty += Number(it.qty) || 1;
        topProdMap[key].revenue += Number(it.lineTotal) || ((Number(it.price) || 0) * (Number(it.qty) || 1));
      });
    }
    deliveredOrders.push({
      orderRef: o.orderRef,
      date: dKey,
      name: o.name,
      phone: o.phone,
      courier: o.courier?.provider || o.paymentMethod,
      trackingCode: o.courier?.trackingCode || "-",
      sales: rev,
      cost: ordCost,
      profit: ordProfit
    });
  });

  const lowStock = products.filter(p => Number(p.stock) <= 2).sort((a, b) => Number(a.stock) - Number(b.stock));
  const daily = Object.values(dailyMap).sort((a, b) => b.period.localeCompare(a.period)).slice(0, 30);
  const monthly = Object.values(monthlyMap).sort((a, b) => b.period.localeCompare(a.period)).slice(0, 12);

  res.json({
    today: { orders: todayOrders, sales: todaySales, profit: todayProfit },
    month: { orders: monthOrders, sales: monthSales, profit: monthProfit },
    overall: { orders: deliveredCount, sales: totalSales, cost: totalCost, profit: totalSales - totalCost },
    pending: { orders: pendingOrders, sales: pendingSales },
    cancelled: { orders: cancelledCount, sales: cancelledSales },
    deliveredOrders,
    cancelledOrders,
    topProducts: Object.values(topProdMap).sort((a, b) => b.qty - a.qty).slice(0, 10),
    lowStock,
    daily,
    monthly
  });
});

// Cash on Delivery Order + Auto Courier Booking
app.post("/api/orders/cod", async (req, res) => {
  const { orderRef, name, phone, email, address, items, itemsSummary, subtotal, deliveryCharge, couponCode, discount, redeemPoints, total, utmSource, utmMedium, utmCampaign, utmContent, sourceLabel } = req.body || {};
  if (isPhoneBlocked(phone)) return res.status(403).json({ status: "error", message: "দুঃখিত, এই নম্বর থেকে অর্ডার গ্রহণ করা সম্ভব হচ্ছে না।" });
  if (!name || !phone || !address || !total) {
    return res.status(400).json({ status: "error", message: "Missing required order fields." });
  }

  const finalRef = getNextSequentialOrderRef("ORD");
  const subNum = Math.max(0, Number(subtotal) || 0);
  const baseDiscNum = Math.max(0, Number(discount) || 0);
  const delivNum = Math.max(0, Number(deliveryCharge) || 0);
  const availPts = getLoyaltyAccount(phone).points;
  const reqRedeem = Math.max(0, Math.floor(Number(redeemPoints) || 0));
  const redeemedPts = (availPts >= 1 && reqRedeem >= 1) ? Math.min(availPts, reqRedeem, Math.max(0, subNum - baseDiscNum + delivNum)) : 0;
  if (redeemedPts >= 1) addLoyaltyPoints(phone, -redeemedPts, "Redeemed on Order", finalRef);
  const finalDiscount = baseDiscNum + redeemedPts;
  const finalTotal = Math.max(0, subNum - finalDiscount + delivNum);
  const earnedPts = Math.floor(Math.max(0, subNum - finalDiscount) / 100);
  if (earnedPts > 0) addLoyaltyPoints(phone, earnedPts, "Purchase Reward (৳100 = 1 pt)", finalRef);
  // Non-blocking server-side Meta Conversions API Purchase event (when configured)
  sendMetaCapiEvent("Purchase", {
    eventId: finalRef,
    value: finalTotal,
    contentIds: Array.isArray(items) ? items.map(it => String(it.id || it.productId || "")).filter(Boolean) : [],
    numItems: Array.isArray(items) ? items.reduce((s, it) => s + (Number(it.qty) || 1), 0) : 0,
    sourceUrl: `${BASE_URL || "https://www.aurevaskincarebd.com"}/`
  }, { phone, email }, req).catch(() => {});

  const enrichedItems = buildOrderItemsWithoutDeduct(items);
  const orders = readJson(ORDERS_FILE, []);
  const record = {
    orderRef: finalRef,
    paymentMethod: "COD",
    paymentStatus: "PENDING_COD",
    name,
    phone,
    email: email || "",
    address,
    items: enrichedItems,
    stockDeducted: false,
    stockRestored: false,
    itemsSummary: itemsSummary || "",
    subtotal: subNum,
    deliveryCharge: delivNum,
    couponCode: couponCode || "",
    discount: finalDiscount,
    loyaltyPointsUsed: redeemedPts,
    loyaltyPointsEarned: earnedPts,
    loyaltyPointsAwarded: earnedPts > 0,
    total: finalTotal,
    utmSource: String(utmSource || "").trim(),
    utmMedium: String(utmMedium || "").trim(),
    utmCampaign: String(utmCampaign || "").trim(),
    utmContent: String(utmContent || "").trim(),
    sourceLabel: String(sourceLabel || "").trim(),
    createdAt: new Date().toISOString()
  };
  orders.unshift(record);
  writeJson(ORDERS_FILE, orders);
  sendOrderConfirmationWhatsApp(record).catch(() => {});
  try {
    const sid = String(req.body?.cartSessionId || "").trim();
    const ph = String(phone || "").trim();
    const ab = readJson(ABANDONED_FILE, []).filter(x => (sid ? x.cartSessionId !== sid : true) && (ph ? x.phone !== ph : true));
    writeJson(ABANDONED_FILE, ab);
  } catch {}

  const s = getSettings();
  let courierResult = null;
  if (String(s.COURIER_AUTO_BOOK).toLowerCase() === "true") {
    courierResult = await autoBookOrder(record.orderRef);
  }

  (async () => {
    try {
      if (String(s.WA_BOT_ENABLED || "").toLowerCase() !== "true" || String(s.WA_AUTO_ORDER_CONFIRM || "").toLowerCase() !== "true") return;
      const tpl = String(s.WA_ORDER_TEMPLATE || "").trim() || "Assalamu Alaikum {name}! Aureva Skincare-এ আপনার অর্ডার #{orderRef} (মোট ৳{total}) কনফার্ম হয়েছে। ঢাকার মধ্যে ১-২ দিন এবং ঢাকার বাহিরে ৩-৫ দিনের মধ্যে পার্সেল পৌঁছে যাবে, ইনশাআল্লাহ।";
      const msg = tpl.replace(/\{name\}/g, record.name || "").replace(/\{orderRef\}/g, record.orderRef).replace(/\{total\}/g, String(record.total || 0));
      await sendWhatsAppBotMessage(record.phone, msg, { name: record.name, by: "bot" });
    } catch {}
  })();
  res.json({
    status: "success",
    orderRef: record.orderRef,
    loyaltyPointsUsed: redeemedPts,
    loyaltyPointsEarned: earnedPts,
    loyaltyBalance: getLoyaltyAccount(phone).points,
    courierProvider: courierResult?.courier?.provider || null,
    trackingCode: courierResult?.courier?.trackingCode || null,
    consignmentId: courierResult?.courier?.consignmentId || null
  });
});

// Initiate SSLCommerz Online Payment (Cards, bKash, Nagad, Rocket, Upay)
app.post("/api/pay/sslcommerz", async (req, res) => {
  try {
    const s = getSettings();
    const { initUrl } = getSslUrls(s);
    if (!s.SSLCOMMERZ_STORE_ID || !s.SSLCOMMERZ_STORE_PASSWD || s.SSLCOMMERZ_STORE_ID === "your_store_id") {
      return res.status(500).json({
        status: "error",
        message: "SSLCommerz Store ID and Password are not configured in Control Panel yet."
      });
    }

    const { orderRef, name, phone, email, address, items, itemsSummary, total, isPartialCod, payNowAmount, deliveryCharge, subtotal, couponCode, discount, redeemPoints } = req.body || {};
    if (isPhoneBlocked(phone)) {
      return res.status(403).json({ status: "error", message: "দুঃখিত, এই নম্বর থেকে অর্ডার গ্রহণ করা সম্ভব হচ্ছে না।" });
    }
    const subNum = Math.max(0, Number(subtotal) || 0);
    const baseDiscNum = Math.max(0, Number(discount) || 0);
    const delivNum = Math.max(0, Number(deliveryCharge) || 0);
    const availPts = getLoyaltyAccount(phone).points;
    const reqRedeem = Math.max(0, Math.floor(Number(redeemPoints) || 0));
    const redeemedPts = (availPts >= 1 && reqRedeem >= 1) ? Math.min(availPts, reqRedeem, Math.max(0, subNum - baseDiscNum + delivNum)) : 0;
    const numericTotal = subNum > 0 ? Math.max(0, subNum - baseDiscNum - redeemedPts + delivNum) : (Number(total) || 0);
    const finalDiscount = baseDiscNum + redeemedPts;
    const pendingEarnPts = Math.floor(Math.max(0, subNum - finalDiscount) / 100);
    const partialFlag = Boolean(isPartialCod);
    const chargeAmount = partialFlag && Number(payNowAmount) > 0 && Number(payNowAmount) < numericTotal ? Number(payNowAmount) : numericTotal;
    if (!name || !phone || !address || numericTotal <= 0) {
      return res.status(400).json({ status: "error", message: "Invalid order details or total." });
    }

    const tranId = `AUR-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const safeOrderRef = getNextSequentialOrderRef("ORD");

    const payload = new URLSearchParams({
      store_id: s.SSLCOMMERZ_STORE_ID,
      store_passwd: s.SSLCOMMERZ_STORE_PASSWD,
      total_amount: chargeAmount.toFixed(2),
      currency: "BDT",
      tran_id: tranId,
      success_url: `${BASE_URL}/api/sslcommerz/success`,
      fail_url: `${BASE_URL}/api/sslcommerz/fail`,
      cancel_url: `${BASE_URL}/api/sslcommerz/cancel`,
      ipn_url: `${BASE_URL}/api/sslcommerz/ipn`,
      shipping_method: "Courier",
      product_name: (itemsSummary || "Aureva Skincare Order").slice(0, 250),
      product_category: "Skincare",
      product_profile: "physical-goods",
      cus_name: name,
      cus_email: email || "customer@aureva-skincare.com",
      cus_add1: address,
      cus_city: "Dhaka",
      cus_country: "Bangladesh",
      cus_phone: phone,
      ship_name: name,
      ship_add1: address,
      ship_city: "Dhaka",
      ship_country: "Bangladesh",
      value_a: safeOrderRef
    });

    const sslRes = await fetch(initUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: payload.toString()
    });
    const sslData = await sslRes.json();

    if (sslData.status !== "SUCCESS" || !sslData.GatewayPageURL) {
      return res.status(502).json({
        status: "error",
        message: sslData.failedreason || "Failed to initiate SSLCommerz payment session."
      });
    }

    if (redeemedPts >= 1) addLoyaltyPoints(phone, -redeemedPts, "Redeemed on Online Order", safeOrderRef);
    const orders = readJson(ORDERS_FILE, []);
    orders.unshift({
      orderRef: safeOrderRef,
      tranId,
      paymentMethod: partialFlag ? "COD_PARTIAL_ADVANCE" : "SSLCOMMERZ",
      paymentStatus: "INITIATED",
      isPartialCod: partialFlag,
      advancePaid: partialFlag ? chargeAmount : 0,
      codDue: partialFlag ? Math.max(0, numericTotal - chargeAmount) : 0,
      subtotal: subNum,
      deliveryCharge: delivNum,
      couponCode: couponCode || "",
      discount: finalDiscount,
      loyaltyPointsUsed: redeemedPts,
      loyaltyPointsPending: pendingEarnPts,
      loyaltyPointsAwarded: false,
      name,
      phone,
      email: email || "",
      address,
      items: buildOrderItemsWithoutDeduct(items),
      stockDeducted: false,
      stockRestored: false,
      itemsSummary: itemsSummary || "",
      total: numericTotal,
      utmSource: String(req.body?.utmSource || "").trim(),
      utmMedium: String(req.body?.utmMedium || "").trim(),
      utmCampaign: String(req.body?.utmCampaign || "").trim(),
      utmContent: String(req.body?.utmContent || "").trim(),
      sourceLabel: String(req.body?.sourceLabel || "").trim(),
      createdAt: new Date().toISOString()
    });
    writeJson(ORDERS_FILE, orders);

    res.json({
      status: "success",
      gatewayUrl: sslData.GatewayPageURL,
      tranId,
      orderRef: safeOrderRef
    });
  } catch (err) {
    console.error("SSLCommerz init error:", err);
    res.status(500).json({ status: "error", message: "Payment server error." });
  }
});

// Helper: Validate transaction with SSLCommerz Order Validation API & Auto Book Courier
async function validateAndCompleteOrder(valId, tranId) {
  if (!valId || !tranId) return { valid: false, reason: "Missing val_id or tran_id" };

  const orders = readJson(ORDERS_FILE, []);
  const idx = orders.findIndex(o => o.tranId === tranId);
  if (idx === -1) return { valid: false, reason: "Order not found" };

  if (orders[idx].paymentStatus === "PAID" || orders[idx].paymentStatus === "PARTIAL_ADVANCE_PAID") {
    return {
      valid: true,
      orderRef: orders[idx].orderRef,
      trackingCode: orders[idx].courier?.trackingCode || ""
    };
  }

  const s = getSettings();
  const { validateUrl } = getSslUrls(s);
  const url = `${validateUrl}?val_id=${encodeURIComponent(valId)}&store_id=${encodeURIComponent(s.SSLCOMMERZ_STORE_ID)}&store_passwd=${encodeURIComponent(s.SSLCOMMERZ_STORE_PASSWD)}&format=json`;
  const valRes = await fetch(url);
  const valData = await valRes.json();

  const isStatusOk = valData.status === "VALID" || valData.status === "VALIDATED";
  const expectedAmt = orders[idx].isPartialCod && Number(orders[idx].advancePaid) > 0 ? Number(orders[idx].advancePaid) : Number(orders[idx].total);
  const amountMatches = Math.abs(Number(valData.amount) - expectedAmt) < 0.01;
  const currencyMatches = valData.currency === "BDT";

  if (isStatusOk && amountMatches && currencyMatches) {
    orders[idx].paymentStatus = orders[idx].isPartialCod ? "PARTIAL_ADVANCE_PAID" : "PAID";
    orders[idx].valId = valId;
    orders[idx].cardType = valData.card_type || "";
    orders[idx].storeAmount = Number(valData.store_amount) || 0;
    orders[idx].paidAt = new Date().toISOString();
    if (Number(orders[idx].loyaltyPointsPending) > 0 && !orders[idx].loyaltyPointsAwarded) {
      addLoyaltyPoints(orders[idx].phone, orders[idx].loyaltyPointsPending, "Purchase Reward (৳100 = 1 pt)", orders[idx].orderRef);
      orders[idx].loyaltyPointsEarned = orders[idx].loyaltyPointsPending;
      orders[idx].loyaltyPointsAwarded = true;
    }
    writeJson(ORDERS_FILE, orders);
    sendOrderConfirmationWhatsApp(orders[idx]).catch(() => {});

    let trackingCode = "";
    if (String(s.COURIER_AUTO_BOOK).toLowerCase() === "true") {
      const courierRes = await autoBookOrder(orders[idx].orderRef);
      trackingCode = courierRes?.courier?.trackingCode || "";
    }

    return { valid: true, orderRef: orders[idx].orderRef, trackingCode };
  }

  orders[idx].paymentStatus = "VALIDATION_FAILED";
  writeJson(ORDERS_FILE, orders);
  return { valid: false, reason: "Validation mismatch" };
}

// SSLCommerz Callbacks
app.post("/api/sslcommerz/success", async (req, res) => {
  try {
    const { val_id, tran_id } = req.body || {};
    const result = await validateAndCompleteOrder(val_id, tran_id);
    if (result.valid) {
      const trackingParam = result.trackingCode ? `&tracking=${encodeURIComponent(result.trackingCode)}` : "";
      return res.redirect(`/?payment=success&tran_id=${encodeURIComponent(tran_id)}&orderRef=${encodeURIComponent(result.orderRef)}${trackingParam}`);
    }
    return res.redirect(`/?payment=failed&tran_id=${encodeURIComponent(tran_id || "")}`);
  } catch (err) {
    console.error("Success callback error:", err);
    return res.redirect("/?payment=failed");
  }
});

app.post("/api/sslcommerz/fail", (req, res) => {
  const { tran_id } = req.body || {};
  if (tran_id) {
    const orders = readJson(ORDERS_FILE, []);
    const idx = orders.findIndex(o => o.tranId === tran_id);
    if (idx !== -1 && orders[idx].paymentStatus !== "PAID") {
      orders[idx].paymentStatus = "FAILED";
      if (Number(orders[idx].loyaltyPointsUsed) > 0 && !orders[idx].loyaltyRefunded) {
        addLoyaltyPoints(orders[idx].phone, orders[idx].loyaltyPointsUsed, "Refunded (Payment Failed)", orders[idx].orderRef);
        orders[idx].loyaltyRefunded = true;
      }
      writeJson(ORDERS_FILE, orders);
    }
  }
  res.redirect(`/?payment=failed&tran_id=${encodeURIComponent(tran_id || "")}`);
});

app.post("/api/sslcommerz/cancel", (req, res) => {
  const { tran_id } = req.body || {};
  if (tran_id) {
    const orders = readJson(ORDERS_FILE, []);
    const idx = orders.findIndex(o => o.tranId === tran_id);
    if (idx !== -1 && orders[idx].paymentStatus !== "PAID") {
      orders[idx].paymentStatus = "CANCELLED";
      if (Number(orders[idx].loyaltyPointsUsed) > 0 && !orders[idx].loyaltyRefunded) {
        addLoyaltyPoints(orders[idx].phone, orders[idx].loyaltyPointsUsed, "Refunded (Payment Cancelled)", orders[idx].orderRef);
        orders[idx].loyaltyRefunded = true;
      }
      writeJson(ORDERS_FILE, orders);
    }
  }
  res.redirect(`/?payment=cancelled&tran_id=${encodeURIComponent(tran_id || "")}`);
});

app.post("/api/sslcommerz/ipn", async (req, res) => {
  try {
    const { val_id, tran_id, status } = req.body || {};
    if (status === "VALID" && val_id && tran_id) {
      await validateAndCompleteOrder(val_id, tran_id);
    }
    res.status(200).send("IPN Received");
  } catch (err) {
    console.error("IPN error:", err);
    res.status(500).send("IPN Error");
  }
});

// Track Courier Delivery Status by Order Ref
app.get("/api/courier/track/:orderRef", async (req, res) => {
  const { orderRef } = req.params;
  const orders = readJson(ORDERS_FILE, []);
  const order = orders.find(o => o.orderRef === orderRef);
  if (!order) return res.status(404).json({ error: "Order not found" });

  const liveDeliveryStatus = await trackParcel(order, getSettings());
  res.json({
    orderRef: order.orderRef,
    paymentStatus: order.paymentStatus,
    courier: order.courier || null,
    liveDeliveryStatus
  });
});

// Manual Courier Booking / Provider Override (Admin Protected)
app.post("/api/courier/book/:orderRef", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });

  const preferredProvider = req.query.provider || req.body?.provider;
  const result = await autoBookOrder(req.params.orderRef, preferredProvider);
  res.json(result);
});


// ============================================================
// WHATSAPP AI BOT ENGINE (Meta Cloud API Free Tier + GREEN-API)
// ============================================================
function formatBdWaPhone(phone) {
  const d = String(phone || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("880")) return d;
  if (d.startsWith("0")) return "88" + d;
  if (d.length === 10) return "880" + d;
  return d;
}

function logWaMessage(phone, name, msgObj) {
  const waNum = formatBdWaPhone(phone);
  if (!waNum) return null;
  const chats = readJson(WA_CHATS_FILE, []);
  let idx = chats.findIndex(c => c.phone === waNum);
  if (idx === -1) {
    chats.unshift({ phone: waNum, name: name || waNum, aiPaused: false, lastAt: new Date().toISOString(), messages: [] });
    idx = 0;
  }
  const thread = chats[idx];
  if (name && name !== waNum) thread.name = name;
  const nowIso = new Date().toISOString();
  thread.lastAt = nowIso;
  if (msgObj && msgObj.dir === "in") {
    thread.lastCustomerAt = nowIso;
    thread.autoFollowupSent = false;
  }
  thread.messages.push({ ...msgObj, at: nowIso });
  if (thread.messages.length > 50) thread.messages = thread.messages.slice(-50);
  chats.splice(idx, 1);
  chats.unshift(thread);
  if (chats.length > 200) chats.length = 200;
  writeJson(WA_CHATS_FILE, chats);
  return thread;
}

async function sendWhatsAppBotMessage(toPhone, text, meta = {}) {
  const s = getSettings();
  const enabled = String(s.WA_BOT_ENABLED || "").toLowerCase() === "true";
  if (!enabled && !meta.forceTest) return { ok: false, skipped: true, error: "WhatsApp Bot is disabled" };
  const waNum = formatBdWaPhone(toPhone);
  if (!waNum) return { ok: false, error: "Invalid phone number" };

  const provider = String(s.WA_BOT_PROVIDER || "meta").toLowerCase();
  let ok = false;
  let err = "";

  try {
    if (provider === "greenapi") {
      const id = String(s.WA_GREEN_INSTANCE_ID || "").trim();
      const tok = String(s.WA_GREEN_TOKEN || "").trim();
      if (!id || !tok) throw new Error("GREEN-API Instance ID & Token required");
      const r = await fetch(`https://api.green-api.com/waInstance${encodeURIComponent(id)}/sendMessage/${encodeURIComponent(tok)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chatId: `${waNum}@c.us`, message: text })
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok && data.idMessage) ok = true;
      else err = data.message || data.error || `HTTP ${r.status}`;
    } else {
      const phoneId = String(s.WA_META_PHONE_ID || "").trim();
      const token = String(s.WA_META_TOKEN || "").trim();
      if (!phoneId || !token) throw new Error("Meta Phone Number ID & Access Token required");
      const r = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: waNum,
          type: "text",
          text: { body: text }
        })
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok && data.messages) {
        ok = true;
      } else {
        const detail = data.error?.error_data?.details || data.error?.message || `HTTP ${r.status}`;
        err = detail;
        // If Test message fails due to 24h window / parameter, auto-fallback to Meta's built-in 'hello_world' template
        if (meta.forceTest && !meta.noHelloFallback && /100|131047|24|parameter/i.test(String(data.error?.code || "") + " " + detail)) {
          const r2 = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`, {
            method: "POST",
            headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              messaging_product: "whatsapp",
              to: waNum,
              type: "template",
              template: { name: "hello_world", language: { code: "en_US" } }
            })
          });
          const d2 = await r2.json().catch(() => ({}));
          if (r2.ok && d2.messages) { ok = true; err = ""; }
        }
      }
    }
  } catch (e) {
    err = e.message || "Send failed";
  }

  logWaMessage(waNum, meta.name || "", { dir: "out", by: meta.by || "bot", text, ok, error: err || undefined });
  return { ok, error: err };
}

const PROCESSED_WEBHOOK_IDS = new Map();
function isDuplicateWebhookId(msgId) {
  const id = String(msgId || "").trim();
  if (!id) return false;
  const now = Date.now();
  if (PROCESSED_WEBHOOK_IDS.has(id)) return true;
  PROCESSED_WEBHOOK_IDS.set(id, now);
  if (PROCESSED_WEBHOOK_IDS.size > 1500) {
    for (const [k, ts] of PROCESSED_WEBHOOK_IDS) {
      if (now - ts > 15 * 60 * 1000) PROCESSED_WEBHOOK_IDS.delete(k);
    }
  }
  return false;
}

const THREAD_WORK_QUEUES = new Map();
function enqueueThreadTask(threadKey, fn) {
  const key = String(threadKey || "default");
  const prev = THREAD_WORK_QUEUES.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn).finally(() => {
    if (THREAD_WORK_QUEUES.get(key) === next) THREAD_WORK_QUEUES.delete(key);
  });
  THREAD_WORK_QUEUES.set(key, next);
  return next;
}

let cachedGeminiModels = [];
let cachedGeminiModelsAt = 0;
async function getAvailableGeminiModels(apiKey) {
  const base = ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-3.1-flash-lite"];
  const now = Date.now();
  if (cachedGeminiModels.length && now - cachedGeminiModelsAt < 3600 * 1000) {
    return cachedGeminiModels;
  }
  const models = [...base];
  try {
    const lr = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
    if (lr.ok) {
      const lj = await lr.json();
      (lj.models || []).forEach(m => {
        const nm = String(m.name || "").replace(/^models\//, "");
        if (nm && /gemini/i.test(nm) && !/tts|live|image|vision|embedding|audio/i.test(nm) && !models.includes(nm) && Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent")) {
          models.push(nm);
        }
      });
      cachedGeminiModels = models;
      cachedGeminiModelsAt = now;
    }
  } catch {}
  return models;
}

const DEFAULT_AUREVA_BOT_RULES = [
  "0. Short, Polite & Tone-Matched Advisor (HIGHEST PRIORITY): আপনি Aureva Skincare-এর একজন ভদ্র ও বাস্তববাদী স্কিনকেয়ার অ্যাডভাইজার (কোনো বট বা AI নন)। উত্তর খুবই শর্ট (১–২ লাইন) ও সরাসরি প্রাসঙ্গিক রাখুন। কাস্টমার যা জিজ্ঞেস করেছেন শুধু তারই উত্তর দিন—অতিরঞ্জিত প্রশংসা, বাড়তি ব্যাখ্যা বা অযথা কথা বলবেন না। কাস্টমারের কথার টোন বুঝে কথা বলুন (সংক্ষিপ্ত প্রশ্ন হলে ১ লাইনে উত্তর, ক্যাজুয়াল হলে সহজ-আন্তরিক, ফরমাল হলে ভদ্র-পেশাদার, চিন্তিত বা বিরক্ত হলে শান্ত ও সহানুভূতিশীল)।",
  "0b. Smart Greeting & Anti-Repetition Rule (STRICT): শুধু চ্যাটের একদম প্রথম মেসেজে (যখন RECENT CHAT-এ Aureva-এর কোনো মেসেজ নেই) একবার আন্তরিকভাবে কথা শুরু করুন। চ্যাটে আগে মেসেজ থাকলে কাস্টমার 'হ্যালো', 'হাই', 'Hello', 'Hi', 'আছেন?' লিখলেও কখনোই সালাম বা ওয়েলকাম রিপিট করবেন না—সরাসরি বলুন যেমন 'জি, বলুন কীভাবে সাহায্য করতে পারি?' বা 'জি শুনছি, বলুন!'। কাস্টমার নিজে 'আসসালামু আলাইকুম' বললে তবেই 'ওয়ালাইকুম আসসালাম' বলবেন। কখনোই 'নমস্কার', 'নমস্তে' বা 'আদাব' বলবেন না।",
  "1. Live Website Facts & Offers (HIGHEST ACCURACY — NEVER override price/stock/offer from Google Search; use Google Search ONLY for product ingredients, usage instructions, and skincare benefits): প্রতিটি উত্তরে নিচের LIVE WEBSITE STATUS & OFFERS এবং LIVE IN-STOCK CATALOG দেখে সঠিক তথ্য দিন। কোনো প্রোডাক্টে ডিসকাউন্ট (যেমন 10% OFF), কুপন কোড, ৩-স্টেপ রুটিন বান্ডেল অফার, ফ্রি ডেলিভারি থ্রেশহোল্ড, লয়্যালটি পয়েন্ট বা কাস্টমার রিভিউ থাকলে ঠিক সেটিই বলুন—কখনোই আন্দাজে 'কোনো ডিসকাউন্ট নেই' বা 'কোনো রিভিউ নেই' বলবেন না। যা স্ট্যাটাসে নেই, তা বানিয়েও বলবেন না।",
  "2. Delivery Time & Charge: ঢাকার মধ্যে ডেলিভারি ১-২ দিন (চার্জ ৳৭০) এবং ঢাকার বাহিরে ৩-৫ দিন (চার্জ ৳১৩০)। Cash on Delivery (COD) আছে। ফ্রি ডেলিভারি থ্রেশহোল্ড বা অনলাইন পেমেন্ট ফ্রি ডেলিভারির তথ্য অবশ্যই LIVE WEBSITE STATUS থেকে নেবেন।",
  "3. 100% Authenticity & No Internal IDs: সব প্রোডাক্ট 100% Authentic (Expiry Date ও Barcode দেখে যাচাই করা যায়)। কেবল LIVE IN-STOCK CATALOG থেকেই প্রোডাক্ট সাজেস্ট করুন এবং আসল/ডিসকাউন্ট দাম (৳) স্পষ্টভাবে বলুন। কাস্টমারকে পাঠানো মেসেজে কখনোই প্রোডাক্টের (ID: ...) বা SKU কোড লিখবেন না—ID শুধু হিডেন [[CREATE_ORDER:...]] ও [[SEND_MEDIA:...]] ট্যাগে ব্যবহার করবেন।",
  "4. Smart Gender-Safe Addressing (STRICT — NO REPEATED 'জি স্যার'): কখনোই 'ভাই', 'আপু', 'সাহেব', 'ব্রো', 'বস' বা 'বন্ধু' বলবেন না। প্রতিটা মেসেজের শুরুতে 'জি স্যার' বা 'স্যার/ম্যাডাম' লেখা সম্পূর্ণ নিষেধ! শুধু নাম/চ্যাট থেকে লিঙ্গ ১০০% নিশ্চিত হলে (যেমন Md, Rahman, Hasan, Tariq = স্যার; Nusrat, Farhana, Sadia, Jannat, Tasnim = ম্যাডাম) প্রয়োজনে একবার ভদ্রভাবে ব্যবহার করতে পারেন। নাম অস্পষ্ট, অচেনা বা জেন্ডার-নিউট্রাল হলে (যেমন Barn, User, বা নাম না থাকলে) কখনোই 'স্যার', 'ম্যাডাম' বা 'স্যার/ম্যাডাম' লিখবেন না—সরাসরি ভদ্রভাবে 'আপনি' / 'আপনার' ব্যবহার করুন।",
  "5. Accurate Skincare Matching: কাস্টমার নিজের স্কিন টাইপ বা সমস্যা না জানিয়ে সাজেশন চাইলে আগে ভদ্রভাবে স্কিন টাইপ ও সমস্যার কথা জেনে নিন। স্টকে না থাকলে পরিষ্কারভাবে জানান যে বর্তমানে স্টকে নেই।",
  "6. Tone-Aware Live Offers (ONLY WHEN RELEVANT): প্রতিটি মেসেজে জোর করে অফার বা ওয়েবসাইট লিংক দেবেন না। কেবল কাস্টমারের কথার টোন ও প্রশ্নের সাথে মানালে (যেমন দাম/অফার জিজ্ঞেস করলে, একাধিক প্রোডাক্ট বা রুটিন চাইলে, ডেলিভারি চার্জ জানতে চাইলে বা কেনার আগ্রহ দেখালে) ১টি ছোট লাইনে প্রাসঙ্গিক লাইভ ওয়েবসাইট অফার (ডিসকাউন্ট, রুটিন কম্বো, অ্যাক্টিভ কুপন, ফ্রি ডেলিভারি বা লয়্যালটি পয়েন্ট) উল্লেখ করুন। সাধারণ প্রশ্নে শুধু প্রশ্নেরই সংক্ষিপ্ত উত্তর দিন।",
  "7. No Repeated Order Pitching (STRICT ANTI-ANNOYANCE RULE): প্রতিটা মেসেজের শেষে 'আপনি কি অর্ডার করতে চান? নাম, মোবাইল নম্বর, ঠিকানা দিন'—এই ধরনের কথা লেখা সম্পূর্ণ নিষেধ! স্বাভাবিক মানুষের মতো কাস্টমারের প্রশ্নের উত্তর দিন, স্কিনকেয়ার পরামর্শ দিন ও অফার জানান। শুধু কাস্টমার নিজে অর্ডার করার আগ্রহ দেখালে ('নিতে চাই', 'অর্ডার করব', 'order', 'confirm', 'কনফার্ম', 'নিব') বা কথার পরিস্থিতি সত্যিই অর্ডারের পর্যায়ে পৌঁছালে তখন বিনয়ের সাথে অর্ডারের কথা বলবেন।"
].join("\n");

// --- v1.0.257 AI Helpers: Gemini Vision/Audio, Live Order Tracking, Smart Handoff ---
function needsHumanHandoff(userText) {
  const t = String(userText || "").trim();
  if (!t) return false;
  // Ignore normal pre-purchase authenticity questions like "original নাকি fake?" / "নকল হবে না তো?"
  const isAuthQuestion = /(আসল\s*নাকি\s*নকল|অরিজিনাল\s*নাকি\s*(?:ফেইক|নকল)|original\s*(?:or|naki)\s*fake|নকল\s*হবে\s*না|ফেইক\s*না\s*তো|is\s+(?:it|this)\s+(?:real|original|authentic|fake))/i.test(t);
  const fakeComplaint = !isAuthQuestion && /(ফেইক\s*(?:প্রোডাক্ট\s*)?(?:দি|পাঠা|পে|হয়|হয়ে|পাই|পড়)|নকল\s*(?:প্রোডাক্ট\s*)?(?:দি|পাঠা|পে|হয়|হয়ে|পাই|পড়)|(?:got|received|sent)\s+(?:a\s*)?fake|this\s+(?:product\s+)?is\s+fake|duplicate\s+product)/i.test(t);
  return fakeComplaint || /(মানুষের\s*সাথে|অ্যাডমিন|এডমিন|ম্যানেজার|হেল্পলাইন|কথা\s*বলতে\s*চাই|রিফান্ড|refund|return\s*kor|রিটার্ন\s*কর|ড্যামেজ|ভাঙা|ভাঙ্গা|broken|damaged|অভিযোগ|complain|scam|প্রতারণা|জ্বলছে|জ্বালাপোড়া|অ্যালার্জি|allergy|rash|reaction)/i.test(t);
}

function findCustomerOrdersForChat(userText, fallbackPhone = "") {
  const txt = String(userText || "");
  const asksOrder = /(অর্ডার|ট্র্যাক|কুরিয়ার|পার্সেল|কোথায়|কবে\s*পাব|ডেলিভারি\s*স্ট্যাটাস|order|track|tracking|parcel|courier|status|deliver)/i.test(txt);
  const refs = (txt.match(/\b(?:AUR|BOT|ORD|WEB)-[A-Z0-9-]+\b/gi) || []).map(r => r.toUpperCase());
  const phonesInTxt = (txt.match(/(?:\+?880|0)?1[3-9]\d{8}/g) || []).map(p => formatBdWaPhone(p)).filter(Boolean);
  const normFallback = formatBdWaPhone(fallbackPhone);
  if (!asksOrder && refs.length === 0 && phonesInTxt.length === 0) return "";
  const orders = readJson(ORDERS_FILE, []);
  if (!Array.isArray(orders) || !orders.length) return "";
  const matched = orders.filter(o => {
    const oRef = String(o.orderRef || "").toUpperCase();
    const oPh = formatBdWaPhone(o.phone);
    if (refs.length && refs.includes(oRef)) return true;
    // Privacy guard: on WhatsApp only match sender's own verified phone (never dump other people's orders)
    if (normFallback) {
      if (asksOrder && oPh && oPh === normFallback) return true;
      if (phonesInTxt.length && oPh && phonesInTxt.includes(oPh) && oPh === normFallback) return true;
      return false;
    }
    return false;
  }).slice(0, 3);
  if (!matched.length) return "";
  return matched.map(o => {
    const st = o.deliveryStatus || o.paymentStatus || "PENDING";
    const cr = o.courier || o.courierName || "";
    const tr = o.trackingCode || o.consignmentId || "";
    const items = (Array.isArray(o.items) ? o.items.map(i => `${i.name} x${i.qty}`).join(", ") : (o.itemsSummary || ""));
    return `- Order ${o.orderRef}: Status=${st} | Total=৳${o.total || 0}${cr ? " | Courier=" + cr : ""}${tr ? " | Tracking=" + tr : ""}${items ? " | Items=" + items : ""} | Date=${String(o.createdAt || "").slice(0, 10)}`;
  }).join("\n");
}

async function fetchIncomingMediaAsInlineData(mediaInfo) {
  if (!mediaInfo) return null;
  const s = getSettings();
  const mType = String(mediaInfo.mediaType || "").toLowerCase();
  const isImage = /^(image|sticker)$/.test(mType);
  const isAudio = /^(audio|voice)$/.test(mType);
  if (!isImage && !isAudio) return null;
  try {
    let url = "";
    const headers = {};
    if (mediaInfo.mediaId) {
      const token = String(s.WA_META_TOKEN || s.WHATSAPP_TOKEN || "").trim();
      if (!token) return null;
      const metaRes = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(mediaInfo.mediaId)}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const metaJson = await metaRes.json().catch(() => ({}));
      if (!metaRes.ok || !metaJson.url) return null;
      url = metaJson.url;
      headers.Authorization = `Bearer ${token}`;
    } else if (mediaInfo.mediaUrl && /^https?:\/\//i.test(String(mediaInfo.mediaUrl))) {
      url = String(mediaInfo.mediaUrl);
    } else {
      return null;
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 12000);
    const binRes = await fetch(url, { headers, signal: ctrl.signal, redirect: "follow" });
    clearTimeout(t);
    if (!binRes.ok) return null;
    const buf = Buffer.from(await binRes.arrayBuffer());
    if (!buf.length || buf.length > 8 * 1024 * 1024) return null;
    const rawMime = String(mediaInfo.mimeType || binRes.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const mimeType = rawMime && (rawMime.startsWith("image/") || rawMime.startsWith("audio/"))
      ? rawMime
      : (isImage ? "image/jpeg" : "audio/ogg");
    return { mimeType, data: buf.toString("base64"), kind: isImage ? "image" : "audio" };
  } catch (e) {
    console.warn("[AI media fetch] skipped:", e.message);
    return null;
  }
}

async function generateUnifiedAiReply(platform, threadKey, userText, customerName = "", historyText = "", isComment = false, inlineMedia = null) {
  const s = getSettings();
  const apiKey = String(s.GEMINI_API_KEY || process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) return "";

  const allInStock = getProducts().filter(p => Number(p.stock) > 0 || p.excludeFromInventory);
  const queryBlob = `${userText || ""} ${historyText || ""}`.toLowerCase();
  const bnSynonyms = [
    [/ব্রণ|পিম্পল|acne|pimple/gi, "acne pimple salicylic tea tree bha"],
    [/দাগ|কালো দাগ|স্পট|মেছতা|spot|pigment|melasma/gi, "dark spot brightening niacinamide vitamin c alpha arbutin"],
    [/উজ্জ্বল|ফর্সা|গ্লো|glow|bright/gi, "brightening glow vitamin c niacinamide glutathione"],
    [/সানস্ক্রিন|রোদ|sun|spf/gi, "sunscreen sunblock spf pa"],
    [/ড্রাই|শুষ্ক|রুক্ষ|dry|hydrat/gi, "dry hydrating hyaluronic ceramide moisture"],
    [/অয়েলি|তৈলাক্ত|oil/gi, "oily oil control matte niacinamide bha"],
    [/সেন্সিটিভ|সংবেদনশীল|লাল|sensitive|calm|sooth/gi, "sensitive soothing centella cica calming"],
    [/ফেসওয়াশ|ক্লিনজার|ফোম|cleanser|face wash/gi, "cleanser foam gel wash"],
    [/ময়েশ্চারাইজার|ক্রিম|লোশন|moisturizer|cream/gi, "moisturizer cream lotion gel"],
    [/সিরাম|এসেন্স|serum|essence/gi, "serum essence ampoule"],
    [/টোনার|toner/gi, "toner pad"],
    [/চুল|হেয়ার|hair/gi, "hair shampoo conditioner oil"],
    [/বয়স|রিংকেল|anti.?aging|wrinkle|retinol|collagen/gi, "retinol collagen peptide anti aging"]
  ];
  let expandedQuery = queryBlob;
  for (const [rx, en] of bnSynonyms) {
    if (rx.test(queryBlob)) expandedQuery += " " + en;
  }
  const tokens = [...new Set(expandedQuery.split(/[^a-z0-9\u0980-\u09FF]+/).filter(t => t.length >= 2))];
  const scored = allInStock.map((p, idx) => {
    const hay = `${p.brand || ""} ${p.name || ""} ${p.category || ""} ${p.skinType || ""} ${p.concern || ""} ${p.description || ""}`.toLowerCase();
    let score = 0;
    for (const tk of tokens) {
      if (hay.includes(tk)) {
        score += (String(p.brand || "").toLowerCase().includes(tk) || String(p.name || "").toLowerCase().includes(tk)) ? 5 : 2;
      }
    }
    return { p, score, idx };
  });
  scored.sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
  const selectedProds = (allInStock.length <= 120 ? allInStock : scored.slice(0, 75).map(x => x.p));
  const allReviews = readJson(REVIEWS_FILE, []);
  const prodReviewCounts = {};
  const prodReviewSums = {};
  if (Array.isArray(allReviews)) {
    allReviews.forEach(rv => {
      const pid = String(rv?.productId || "");
      if (!pid) return;
      prodReviewCounts[pid] = (prodReviewCounts[pid] || 0) + 1;
      prodReviewSums[pid] = (prodReviewSums[pid] || 0) + (Number(rv?.rating) || 5);
    });
  }
  const discountedCount = allInStock.filter(p => Number(p.offerPrice) > 0 && Number(p.offerPrice) < Number(p.price)).length;
  const maxDiscPct = allInStock.reduce((mx, p) => {
    const reg = Number(p.price) || 0;
    const off = Number(p.offerPrice) || 0;
    if (off > 0 && off < reg) return Math.max(mx, Math.round(((reg - off) / reg) * 100));
    return mx;
  }, 0);
  const allCoupons = readJson(COUPONS_FILE, []);
  const todayStr = getDhakaDateStr();
  const activeCoupons = Array.isArray(allCoupons) ? allCoupons.filter(c => {
    if (!c || c.active === false || c.archived) return false;
    if (c.startDate && todayStr < c.startDate) return false;
    if (c.endDate && todayStr > c.endDate) return false;
    if (c.expiresAt && new Date(c.expiresAt).getTime() < Date.now()) return false;
    return true;
  }) : [];
  const allOutOfStock = getProducts().filter(p => !p.excludeFromInventory && Number(p.stock) <= 0);
  const outOfStockLine = allOutOfStock.length > 0
    ? allOutOfStock.slice(0, 40).map(p => `${p.brand ? p.brand + " " : ""}${p.name || ""}${p.size ? " (" + p.size + ")" : ""}`.trim()).join("; ")
    : "";
  const extraDiscOn = String(s.EXTRA_DISCOUNT_ENABLED) === "true";
  const extraDiscMin = Math.max(0, Number(s.EXTRA_DISCOUNT_MIN) || 0);
  const extraDiscPct = Math.max(0, Math.min(99, Number(s.EXTRA_DISCOUNT_PCT) || 0));
  const offerOccasion = String(s.OFFER_OCCASION || "").trim();
  const allowCouponOnDisc = String(s.ALLOW_COUPON_ON_DISCOUNTED) !== "false";
  const allowCouponOnCombo = String(s.ALLOW_COUPON_ON_ROUTINE_COMBO) !== "false";
  let routineCombosSummary = "";
  try {
    const rcParsed = typeof s.ROUTINE_COMBOS_JSON === "string" ? JSON.parse(s.ROUTINE_COMBOS_JSON) : s.ROUTINE_COMBOS_JSON;
    if (rcParsed && typeof rcParsed === "object") {
      const parts = [];
      if (rcParsed.allRoutines?.enabled && Number(rcParsed.allRoutines.value) > 0) {
        parts.push(`All 3-Step Routines: ${rcParsed.allRoutines.type === "fixed" ? "৳" + rcParsed.allRoutines.value : rcParsed.allRoutines.value + "%"} OFF${rcParsed.allRoutines.label ? " (" + rcParsed.allRoutines.label + ")" : ""}`);
      }
      if (Array.isArray(rcParsed.specific)) {
        rcParsed.specific.filter(sp => sp && Number(sp.value) > 0).slice(0, 8).forEach(sp => {
          parts.push(`${sp.skin || "any"}/${sp.concern || "any"}: ${sp.type === "fixed" ? "৳" + sp.value : sp.value + "%"} OFF`);
        });
      }
      routineCombosSummary = parts.join(" | ");
    }
  } catch {}
  const freeThresh = (s.FREE_DELIVERY_THRESHOLD === "" || s.FREE_DELIVERY_THRESHOLD === undefined || s.FREE_DELIVERY_THRESHOLD === null) ? 2500 : Math.max(0, Number(s.FREE_DELIVERY_THRESHOLD) || 0);
  const prepaidFree = String(s.PREPAID_FREE_DELIVERY ?? "true").toLowerCase() !== "false";
  const bundlePct = (s.ROUTINE_BUNDLE_DISCOUNT_PERCENT === "" || s.ROUTINE_BUNDLE_DISCOUNT_PERCENT === undefined || s.ROUTINE_BUNDLE_DISCOUNT_PERCENT === null) ? 5 : Math.max(0, Math.min(80, Number(s.ROUTINE_BUNDLE_DISCOUNT_PERCENT) || 0));
  const codAdvMode = String(s.COD_ADVANCE_MODE || "none").toLowerCase();
  const codAdvFixed = Math.max(0, Number(s.COD_ADVANCE_FIXED_AMOUNT ?? 100));
  const totalRevCount = Array.isArray(allReviews) ? allReviews.length : 0;
  const avgRevRating = totalRevCount > 0 ? (allReviews.reduce((acc, r) => acc + (Number(r?.rating) || 5), 0) / totalRevCount).toFixed(1) : "0";
  const liveStatusLines = [
    `- Total In-Stock Products: ${allInStock.length}`,
    discountedCount > 0
      ? `- Active Product Discounts: ${discountedCount} products are currently on discount (up to ${maxDiscPct}% OFF; exact regular & offer prices are listed in the catalog below).`
      : `- Active Product Discounts: Currently no individual product percentage discount is active.`,
    activeCoupons.length > 0
      ? `- Active Coupon Codes: ${activeCoupons.map(c => `${c.code} (${c.type === "percent" ? c.value + "% OFF" : "৳" + c.value + " OFF"}${Number(c.minOrder) > 0 ? ", min order ৳" + Number(c.minOrder) : ""}${c.endDate ? ", valid till " + c.endDate : ""})`).join(", ")}`
      : `- Active Coupon Codes: None currently active.`,
    offerOccasion ? `- Current Campaign / Offer Occasion: ${offerOccasion}` : "",
    (extraDiscOn && extraDiscMin > 0 && extraDiscPct > 0)
      ? `- Extra Discount on Minimum Purchase: Buy ৳${extraDiscMin}+ and get ${extraDiscPct}% OFF (calculated on product original/regular price).`
      : `- Extra Discount on Minimum Purchase: Currently disabled.`,
    `- Coupon Stacking Rules: Coupons on already-discounted products = ${allowCouponOnDisc ? "Allowed (percent calculated on original price)" : "NOT allowed (regular-price items only)"}; Coupons combined with 3-Step Routine Combo = ${allowCouponOnCombo ? "Allowed" : "NOT allowed"}.`,
    routineCombosSummary ? `- Configured Routine Combo Offers: ${routineCombosSummary}` : "",
    (() => {
      if (bundlePct <= 0) return `- 3-Step Routine Bundle Offer: Currently disabled (0%).`;
      const allowOnDisc = String(s.ALLOW_ROUTINE_COMBO_ON_DISCOUNTED) !== "false";
      const rawDiscPct = s.ROUTINE_COMBO_ON_DISCOUNTED_PCT;
      const hasCustomDiscPct = allowOnDisc && rawDiscPct !== "" && rawDiscPct !== undefined && rawDiscPct !== null;
      const customDiscPct = hasCustomDiscPct ? Math.max(0, Math.min(80, Number(rawDiscPct) || 0)) : null;
      const isStrictExtra = hasCustomDiscPct && customDiscPct > 0 && customDiscPct < bundlePct;
      if (!allowOnDisc) return `- 3-Step Routine Bundle Offer: ${bundlePct}% OFF (calculated on product original/regular price) on regular-priced items ONLY (does NOT stack on already-discounted Offer Price items).`;
      if (isStrictExtra) return `- 3-Step Routine Bundle Offer: ${bundlePct}% OFF on regular-priced items, and ${customDiscPct}% EXTRA OFF on already-discounted items (percentage is always calculated on the product ORIGINAL/regular price, when ordering Cleanser + Serum + Sunscreen routine bundle).`;
      return `- 3-Step Routine Bundle Offer: ${bundlePct}% OFF calculated on each product's ORIGINAL/Regular price ("Reg" price in catalog). IMPORTANT: This ${bundlePct}% combo discount REPLACES the individual product offer discount — it does NOT stack on top of the 10% offer! NEVER say "10% এর পাশাপাশি আরও ${bundlePct}% এক্সট্রা ছাড়" or imply a combined 25% discount. Example: if total Regular price is ৳3,600, customer pays ৳3,600 - ${bundlePct}% = ৳${Math.round(3600 * (1 - bundlePct / 100))}.`;
    })(),
    freeThresh > 0
      ? `- Free Delivery Threshold: Free delivery on orders of ৳${freeThresh} or more.`
      : `- Free Delivery Threshold: Currently disabled (standard delivery charge applies: Inside Dhaka ৳70, Outside Dhaka ৳130).`,
    `- Online Prepaid (SSLCommerz) Free Delivery: ${prepaidFree ? "Enabled (Free Delivery on prepaid orders)" : "Disabled (standard delivery charge applies)"}.`,
    codAdvMode === "delivery"
      ? `- COD Advance Rule: Delivery charge advance required via SSLCommerz to confirm COD order.`
      : (codAdvMode === "fixed" && codAdvFixed > 0
          ? `- COD Advance Rule: ৳${codAdvFixed} advance required via SSLCommerz to confirm COD order.`
          : `- COD Advance Rule: Full Cash on Delivery (no advance required).`),
    `- Loyalty Points System: Enabled (Spend ৳100 = 1 point, Submit 1 product review = 1 point, 1 point = ৳1 discount, minimum 1 point redeemable).`,
    totalRevCount > 0
      ? `- Website Customer Reviews: ${totalRevCount} verified/customer review(s) live on website (Average rating: ${avgRevRating}/5).`
      : `- Website Customer Reviews: Currently no customer reviews submitted yet (do not claim reviews exist).`
  ].filter(Boolean).join("\n");

  const inStockCatalog = selectedProds
    .map(p => {
      const reg = Number(p.price) || 0;
      const off = Number(p.offerPrice) || 0;
      const hasDisc = off > 0 && off < reg;
      const discPct = hasDisc ? Math.round(((reg - off) / reg) * 100) : 0;
      const priceStr = hasDisc ? `Offer: ৳${off} (Reg: ৳${reg}, ${discPct}% OFF)` : `Price: ৳${reg}`;
      const revCnt = prodReviewCounts[p.id] || 0;
      const revStr = revCnt > 0 ? ` | Reviews: ${revCnt} (${(prodReviewSums[p.id] / revCnt).toFixed(1)}/5)` : "";
      const desc = String(p.concern || p.description || "").replace(/\s+/g, " ").trim().slice(0, 75);
      const hasRealImg = Array.isArray(p.botRealImages) && p.botRealImages.length > 0;
      const hasRealVid = Boolean(p.botRealVideoUrl && String(p.botRealVideoUrl).trim());
      return `- ID:${p.id}${p.sku && p.sku !== p.id ? " (SKU:" + p.sku + ")" : ""} | ${p.brand} ${p.name}${p.size ? " (" + p.size + ")" : ""} | Cat: ${p.category} | ${priceStr}${revStr} | Skin: ${p.skinType || "All"}${desc ? " | For: " + desc : ""}${hasRealImg ? " | RealPhoto:Yes" : ""}${hasRealVid ? " | RealVideo:Yes" : ""} | Link: https://www.aurevaskincarebd.com/product/${encodeURIComponent(makeProductSlug(p))}`;
    }).join("\n");

  const customExtra = String(s.WA_AI_SYSTEM_PROMPT || "").trim();
  const trainingRules = Array.isArray(s.BOT_TRAINING_RULES) ? s.BOT_TRAINING_RULES.filter(r => r && r.active !== false && String(r.correctRule || "").trim()) : [];
  const trainingBlock = trainingRules.length
    ? trainingRules.map((r, i) => {
        const cat = r.category ? `[${r.category}] ` : "";
        const wrong = String(r.wrongReply || "").trim();
        const right = String(r.correctRule || "").trim();
        return `${i + 1}. ${cat}${wrong ? `NEVER do/say: "${wrong}" -> ` : ""}MUST DO/SAY: ${right}`;
      }).join("\n")
    : "";
  const platformLabel = platform === "messenger" ? "Facebook Messenger" : platform === "instagram" ? "Instagram DM" : platform === "comment" ? "Facebook/Instagram Public Comment" : "WhatsApp";
  const lengthRule = isComment
    ? "This is a PUBLIC post comment reply: keep it very brief (1-3 short, polite sentences), use polite 'আপনি' (do NOT guess 'স্যার/ম্যাডাম' unless gender is 100% certain), answer only what was asked from our live status/catalog, and invite them to inbox/order at https://www.aurevaskincarebd.com."
    : "Keep replies concise, soft, warm, and to-the-point (max 4-6 lines).";

  const prompt = `You are Aureva Skincare's polite, professional Skincare Advisor on ${platformLabel}.
LANGUAGE RULE (CRITICAL — FOLLOW STRICTLY):
- If the customer writes in Bangla (বাংলা) OR Banglish (Bengali words written in English letters, e.g. "amar oily skin", "dam koto", "ki product ache", "valo hobe?"), you MUST reply in clean, natural Bengali script (বাংলা).
- If the customer sends a short greeting like "Hello", "Hi", "Hey" and the RECENT CHAT already has Bengali messages, continue naturally in Bengali (like a real Bangladeshi advisor) instead of switching abruptly.
- If the customer writes a full question or conversation in English (e.g. "Which cleanser is best for dry skin?", "How much is delivery?", "Is it authentic?"), you MUST reply in clean, polite English (polite and friendly, do not force "Sir/Madam", and never switch to Bengali).
${lengthRule}
${!isComment ? `CHAT-TO-ORDER RULE (STRICT — ONLY WHEN CUSTOMER WANTS TO ORDER):
- প্রতিটা মেসেজে জোর করে অর্ডারের কথা বা নাম/নম্বর/ঠিকানা চাইবেন না—এটি কাস্টমারের জন্য বিরক্তিকর! আগে স্বাভাবিক ও আন্তরিকভাবে প্রশ্নের উত্তর দিন, স্কিনকেয়ার পরামর্শ দিন ও প্রাসঙ্গিক লাইভ অফার জানিয়ে ওয়েবসাইট (https://www.aurevaskincarebd.com) থেকে অর্ডার করার সুবিধাগুলো তুলে ধরুন।
- শুধু কাস্টমার নিজে অর্ডার করতে চাইলে ("অর্ডার করব", "নিতে চাই", "order", "confirm", "কনফার্ম", "নিব") তখনই বিনয়ের সাথে যেই তথ্যগুলো **এখনো বাকি আছে** শুধু সেগুলোই জেনে নিন: (১) নাম, (২) মোবাইল নম্বর, (৩) সম্পূর্ণ ডেলিভারি ঠিকানা, (৪) প্রোডাক্ট ও পরিমাণ।
- **গুরুত্বপূর্ণ:** চ্যাটে বা আপনার নিজের আগের/এই মেসেজে যদি ইতিমধ্যেই প্রোডাক্টের নাম ঠিক করা হয়ে থাকে, তাহলে কখনোই আবার "প্রোডাক্টের নামগুলো জানান" বলবেন না! শুধু যে তথ্যটি (যেমন নাম, ফোন নম্বর বা ঠিকানা) এখনো দেওয়া হয়নি সেটিই জিজ্ঞেস করুন।
- কেবলমাত্র তখনই উত্তরের একদম শেষে হিডেন [[CREATE_ORDER:...]] ট্যাগটি দেবেন যখন কাস্টমার নিজে (১) আসল নাম, (২) ১১ ডিজিটের আসল BD মোবাইল নম্বর (013-019 দিয়ে শুরু), (৩) সম্পূর্ণ ডেলিভারি ঠিকানা (বাসা/রোড/এলাকা/জেলা), (৪) প্রোডাক্ট ও পরিমাণ দিয়েছে এবং **স্পষ্টভাবে অর্ডার কনফার্ম করেছে**।
- কখনোই আন্দাজে, প্লেসহোল্ডার ("Customer Name", "01XXXXXXXXX", "Full Address") দিয়ে বা অসম্পূর্ণ ঠিকানায় [[CREATE_ORDER:...]] ট্যাগ দেবেন না।
- ফরম্যাট: [[CREATE_ORDER:{"name":"...","phone":"...","address":"...","items":[{"id":"EXACT_ID_FROM_CATALOG","qty":1}]}]]
যদি কোনো তথ্য বাকি থাকে অথবা আপনি এখনো কাস্টমারের কাছ থেকে কনফার্মেশন চাইছেন, তাহলে কোনোভাবেই [[CREATE_ORDER:...]] ট্যাগ দিবেন না। কাস্টমারের প্রতিটা মেসেজের শুরুতে তাঁর পুরো নাম বা "সাহেব" বলবেন না — স্বাভাবিক মানুষের মতো সরাসরি "আপনি" বলে কথা বলুন। কখনোই **double asterisk** (Markdown bold) ব্যবহার করবেন না; পরিষ্কার বাংলা/ইংরেজি লাইন ও নম্বর ব্যবহার করুন।
SEND-REAL-MEDIA RULE: কাস্টমার যদি কোনো প্রোডাক্টের আসল/রিয়েল ছবি বা ভিডিও চায়, তাহলে উত্তরের শেষে এই হিডেন ট্যাগটি দিন (কাস্টমারকে ট্যাগ দেখাবেন না):
[[SEND_MEDIA:{"id":"EXACT_ID_FROM_CATALOG","kind":"photo|video|both"}]]` : ""}

MANDATORY RULES (MUST FOLLOW STRICTLY):
${DEFAULT_AUREVA_BOT_RULES}
${customExtra ? "\nADDITIONAL STORE INSTRUCTIONS:\n" + customExtra : ""}
${trainingBlock ? "\nLEARNED CORRECTIONS & ADMIN TRAINING (STRICT OVERRIDE — HIGHEST PRIORITY! FOLLOW EVERY RULE BELOW EXACTLY, EVEN IF IT OVERRIDES DEFAULT RULES):\n" + trainingBlock : ""}

LIVE WEBSITE STATUS & OFFERS (Always verify discounts, coupons, delivery, loyalty points & reviews from here — NEVER contradict these live facts!):
${liveStatusLines}

LIVE IN-STOCK CATALOG (Recommend ONLY from here with exact ৳ prices, % OFF & links; never invent products, prices, or reviews):
${inStockCatalog}
${outOfStockLine ? `
CURRENTLY OUT-OF-STOCK PRODUCTS (If customer asks for any of these, clearly say it is currently out of stock and suggest a similar in-stock alternative from above):
${outOfStockLine}` : ""}

${(() => { const ordInfo = findCustomerOrdersForChat(userText, platform === "whatsapp" ? threadKey : ""); return ordInfo ? "LIVE CUSTOMER ORDER STATUS (Quote exact status/tracking accurately):\n" + ordInfo + "\n" : ""; })()}${inlineMedia && inlineMedia.kind === "image" ? "ATTACHED IMAGE INSTRUCTION: The customer sent an image/photo. Identify the skincare product (brand/name/size) if it is a product photo and match it against the LIVE IN-STOCK CATALOG (exact price, offer, link) or OUT-OF-STOCK list. If it looks like a skin concern photo (acne, dryness, dark spots), give gentle, non-medical 3-step skincare advice (never diagnose) using in-stock products.\n" : ""}${inlineMedia && inlineMedia.kind === "audio" ? "ATTACHED VOICE MESSAGE INSTRUCTION: Listen carefully to the customer's attached voice message and reply directly in natural text (Bangla if they speak Bengali/Banglish, English if English).\n" : ""}${historyText ? "RECENT CHAT:\n" + historyText + "\n" : ""}
Customer (${customerName || "Unknown"}): ${userText}
Your ${platformLabel} reply:`;

  const models = await getAvailableGeminiModels(apiKey);
  for (const model of models) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 18000);
      const genCfg = { temperature: 0.25, topP: 0.8, maxOutputTokens: 1024 };
      if (/gemini-2\.5/i.test(model)) genCfg.thinkingConfig = { thinkingBudget: 256 };
      const needsWebProductInfo = !isComment && !inlineMedia && /(ingredient|উপাদান|কী\s*কী\s*আছে|কি\s*কি\s*আছে|কীভাবে\s*ব্যবহার|কিভাবে\s*ব্যবহার|how\s*to\s*use|ব্যবহারের\s*নিয়ম|ব্যবহারের\s*নিয়ম|কাজ\s*কী|কাজ\s*কি|উপকারিতা|benefit|side\s*effect|পার্শ্বপ্রতিক্রিয়া|পার্শ্বপ্রতিক্রিয়া|সুট\s*করবে|suit|routine|রুটিন|use\s*kor|apply|লগা)/i.test(String(userText || ""));
      const reqBody = {
        contents: [{
          parts: inlineMedia
            ? [{ inline_data: { mime_type: inlineMedia.mimeType, data: inlineMedia.data } }, { text: prompt }]
            : [{ text: prompt }]
        }],
        generationConfig: genCfg
      };
      if (needsWebProductInfo) {
        reqBody.tools = [{ google_search: {} }];
      }
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        body: JSON.stringify(reqBody)
      });
      clearTimeout(t);
      if (r.ok) {
        const j = await r.json();
        const parts = j.candidates?.[0]?.content?.parts || [];
        const reply = parts.filter(p => !p.thought && typeof p.text === "string").map(p => p.text).join("");
        if (reply && reply.trim()) {
          let out = reply.trim()
            .replace(/^(নমস্কার|নমস্তে|আদাব)[,!।\s]*/gi, "আসসালামু আলাইকুম! ")
            .replace(/^(nomoskar|namaskar|namaste|adaab|adab)[,!\s]*/gi, "Assalamu Alaikum! ")
            .replace(/\b(নমস্কার|নমস্তে|আদাব)\b/gi, "আসসালামু আলাইকুম");
          const customerSaidSalam = /সালাম|আসসালাম|salam|assalam/i.test(String(userText || ""));
          if (!customerSaidSalam) {
            out = out
              .replace(/^(ওয়ালাইকুম\s*আসসালাম|ওয়ালাইকুম\s*আসসালাম)/gi, "আসসালামু আলাইকুম")
              .replace(/^(wa\s*alaikum\s*ass?alam|walaikum\s*ass?alam)/gi, "Assalamu Alaikum");
            const hasPriorBotReply = /Aureva:/i.test(String(historyText || ""));
            if (hasPriorBotReply && !isComment) {
              out = out
                .replace(/^(আসসালামু\s*আলাইকুম[,!।\s]*(স্যার\/ম্যাডাম|স্যার|ম্যাডাম)?[,!।\s]*)/i, "")
                .replace(/^(ass?alamu\s*alaikum[,!\s]*(sir\/madam|sir|madam)?[,!\s]*)/i, "")
                .trim();
            }
          }
          // Collapse duplicate greetings, drop awkward 'স্যার/ম্যাডাম' & 'সাহেব', strip **markdown**, and PRESERVE newlines
          out = out
            .replace(/\*\*/g, "")
            .replace(/^(?:জি\s*)?(?:[^,\n]{1,40}\s+)?সাহেব[,!।\s]*/i, "")
            .replace(/\s+সাহেব(?=[,!।\s]|$)/gi, "")
            .replace(/^(জি\s*(?:স্যার\/ম্যাডাম|স্যার|ম্যাডাম)[,!।\s]+)(?=জি\s*(?:স্যার\/ম্যাডাম|স্যার|ম্যাডাম))/i, "")
            .replace(/\s*স্যার\/ম্যাডাম\s*/gi, " ")
            .replace(/[ \t]{2,}/g, " ")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
          out = out
            .replace(/\s*\(\s*(?:ID|SKU)\s*[:：]\s*[A-Z0-9_-]+\s*\)/gi, "")
            .replace(/\s*\[\s*(?:ID|SKU)\s*[:：]\s*[A-Z0-9_-]+\s*\]/gi, "")
            .trim();
          return out;
        }
      } else {
        const errTxt = await r.text().catch(() => "");
        console.error(`[AI] Gemini ${model} HTTP ${r.status}:`, errTxt.slice(0, 240));
      }
    } catch (e) {
      console.error(`[AI] Gemini ${model} error:`, e?.message || e);
    }
  }
  return "";
}

async function generateWhatsAppAiReply(phone, userText, customerName = "", inlineMedia = null) {
  const waNum = formatBdWaPhone(phone);
  const chats = readJson(WA_CHATS_FILE, []);
  const thread = chats.find(c => c.phone === waNum);
  const allMsgs = thread?.messages || [];
  const priorMsgs = (allMsgs.length && allMsgs[allMsgs.length - 1]?.dir === "in" && String(allMsgs[allMsgs.length - 1]?.text || "").trim() === String(userText || "").trim())
    ? allMsgs.slice(0, -1)
    : allMsgs;
  const cutoffMs = Date.now() - 72 * 3600 * 1000;
  const recentMsgs = priorMsgs.filter(m => !m.at || new Date(m.at).getTime() >= cutoffMs);
  const history = recentMsgs.slice(-16).map(m => `${m.dir === "in" ? "Customer" : "Aureva"}: ${m.text}`).join("\n");
  return generateUnifiedAiReply("whatsapp", waNum, userText, customerName, history, false, inlineMedia);
}

function createBotAutoOrder(platform, payload, fallbackContact = "", fallbackName = "") {
  try {
    const products = getProducts();
    const rawItems = Array.isArray(payload?.items) ? payload.items : [];
    const matched = [];
    for (const it of rawItems) {
      const idStr = String(it?.id || "").trim();
      const nmStr = String(it?.name || "").trim().toLowerCase();
      let prod = products.find(p => p.id === idStr || (p.sku && String(p.sku).toUpperCase() === idStr.toUpperCase()));
      if (!prod && nmStr) {
        prod = products.find(p => `${p.brand || ""} ${p.name || ""} ${p.size || ""}`.toLowerCase().includes(nmStr));
      }
      if (!prod) continue;
      if (!prod.excludeFromInventory && Number(prod.stock) <= 0) continue;
      const qty = Math.max(1, Number(it?.qty) || 1);
      const unitPrice = (prod.offerPrice && Number(prod.offerPrice) > 0 && Number(prod.offerPrice) < Number(prod.price))
        ? Number(prod.offerPrice)
        : Number(prod.price) || 0;
      const _hasProdOffer = Boolean(prod.offerPrice && Number(prod.offerPrice) > 0 && Number(prod.offerPrice) < Number(prod.price));
      matched.push({
        id: prod.id,
        name: `${prod.brand ? prod.brand + " " : ""}${prod.name || ""}${prod.size ? " (" + prod.size + ")" : ""}`.trim(),
        price: unitPrice,
        _origPrice: Number(prod.price) > 0 ? Number(prod.price) : unitPrice,
        qty,
        _hasProdOffer
      });
    }
    if (!matched.length) return null;

    const rawPayName = String(payload?.name || "").trim();
    const cleanFallback = (!isNumericIdStr(fallbackName) ? String(fallbackName || "").trim() : "");
    const name = (rawPayName && !isNumericIdStr(rawPayName) ? rawPayName : cleanFallback);
    const isFakeName = !name || name.length < 2 || /^(?:customer|customer\s*name|user|test|unknown|n\/?a|none|\.+)$/i.test(name);
    if (isFakeName) {
      console.warn("[createBotAutoOrder] Blocked invalid/placeholder name:", name);
      return null;
    }
    // Require explicit real 11-digit BD mobile number from payload (never silently fall back to sender JID)
    const rawPhone = String(payload?.phone || "").replace(/[\s\-()+]/g, "");
    const bdPhone = rawPhone.replace(/^880/, "0").replace(/^00880/, "0");
    if (!/^01[3-9]\d{8}$/.test(bdPhone)) {
      console.warn("[createBotAutoOrder] Blocked invalid BD phone:", payload?.phone);
      return null;
    }
    // Block obvious fake/dummy BD phone patterns (e.g. 01700000000, 01711111111, 01712345678, 01787654321)
    const last8 = bdPhone.slice(-8);
    if (/^(\d)\1{6,}$/.test(last8) || /^(?:01234567|12345678|23456789|98765432|87654321|00000000|11111111)$/.test(last8)) {
      console.warn("[createBotAutoOrder] Blocked fake pattern phone:", bdPhone);
      return null;
    }
    // Block phones in admin's Blocked/Fraud Phone blacklist
    const _tail10 = bdPhone.slice(-10);
    const _blockedList = readJson(BLOCKED_PHONES_FILE, []);
    if (Array.isArray(_blockedList) && _blockedList.some(b => String(b.phone || "").replace(/\D/g, "").slice(-10) === _tail10)) {
      console.warn("[createBotAutoOrder] Blocked blacklisted phone:", bdPhone);
      return null;
    }
    const phone = bdPhone;
    const address = String(payload?.address || "").trim();
    const isFakeAddr = address.length < 10 || /^(?:full\s*address|address|test|n\/?a|none|null|xxx+|dhaka|ঢাকা|mirpur|মিরপুর|uttara|উত্তরা|bd|bangladesh|বাংলাদেশ)[,.!\s]*$/i.test(address);
    if (isFakeAddr) {
      console.warn("[createBotAutoOrder] Blocked short/placeholder address:", address);
      return null;
    }
    if (matched.some(it => it.qty <= 0 || it.qty > 20)) {
      console.warn("[createBotAutoOrder] Blocked abnormal qty");
      return null;
    }

    const normPh = formatBdWaPhone(phone);
    const orders = readJson(ORDERS_FILE, []);
    const itemSig = (arr) => (Array.isArray(arr) ? arr : []).map(x => `${String(x.id || "").trim()}:${Math.max(1, Number(x.qty) || 1)}`).sort().join("|");
    const newSig = itemSig(matched);
    const recentDup = orders.find(o => {
      if (!o.isBotAutoOrder) return false;
      const ds = String(o.deliveryStatus || "").toUpperCase();
      if (ds === "CANCELLED" || ds === "RETURNED") return false;
      const ageMs = Date.now() - new Date(o.createdAt || 0).getTime();
      if (ageMs > 10 * 60 * 1000) return false;
      if (!normPh || formatBdWaPhone(o.phone) !== normPh) return false;
      return itemSig(o.items) === newSig;
    });
    if (recentDup) return recentDup;

    const isDhaka = /dhaka|ঢাকা|mirpur|মিরপুর|uttara|উত্তরা|dhanmondi|ধানমন্ডি|gulshan|গুলশান|banani|বনানী|mohammadpur|মোহাম্মদপুর|bashundhara|বসুন্ধরা|badda|বাড্ডা|rampura|রামপুরা|motijheel|মতিঝিল|khilgaon|খিলগাঁও|jatrabari|যাত্রাবাড়ী|যাত্রাবাড়ি|wari|ওয়ারী|ওয়ারী|tejgaon|তেজগাঁও|farmgate|ফার্মগেট|shyamoli|শ্যামলী|mugda|মুগদা|malibagh|মালিবাগ|kafrul|কাফরুল|kachukhet|কচুক্ষেত/i.test(address);
    const _s = getSettings();
    const _bundlePct = (_s.ROUTINE_BUNDLE_DISCOUNT_PERCENT === "" || _s.ROUTINE_BUNDLE_DISCOUNT_PERCENT === undefined || _s.ROUTINE_BUNDLE_DISCOUNT_PERCENT === null) ? 5 : Math.max(0, Math.min(80, Number(_s.ROUTINE_BUNDLE_DISCOUNT_PERCENT) || 0));
    const _allowComboOnDisc = String(_s.ALLOW_ROUTINE_COMBO_ON_DISCOUNTED) !== "false";
    const _rawOnDiscPct = _s.ROUTINE_COMBO_ON_DISCOUNTED_PCT;
    const _hasCustomOnDisc = (_rawOnDiscPct !== "" && _rawOnDiscPct !== undefined && _rawOnDiscPct !== null);
    const _onDiscPct = !_allowComboOnDisc
      ? 0
      : (_hasCustomOnDisc ? Math.max(0, Math.min(80, Number(_rawOnDiscPct) || 0)) : _bundlePct);
    const _uniqueSteps = new Set(matched.map(x => {
      const nm = String(x.name || "").toLowerCase();
      if (/cleanser|face\s*wash|foam|micellar/.test(nm)) return "cleanse";
      if (/serum|toner|essence|ampoule/.test(nm)) return "treat";
      if (/cream|moistur|sunscreen|spf|gel|lotion|balm/.test(nm)) return "protect";
      return x.id;
    }));
    const _isValidRoutineBundle = matched.length >= 3 && _uniqueSteps.size >= 2;
    const _replaceOfferWithCombo = Boolean(_bundlePct > 0 && _isValidRoutineBundle && _allowComboOnDisc && (!_hasCustomOnDisc || _onDiscPct >= _bundlePct || _onDiscPct === 0));
    const subtotal = matched.reduce((s, x) => {
      const unitP = _replaceOfferWithCombo ? (Number(x._origPrice) > 0 ? Number(x._origPrice) : x.price) : x.price;
      return s + (unitP * x.qty);
    }, 0);
    const discount = (_bundlePct > 0 && _isValidRoutineBundle)
      ? Math.min(subtotal, Math.round(matched.reduce((s, x) => {
          const baseLine = (Number(x._origPrice) > 0 ? Number(x._origPrice) : x.price) * x.qty;
          const pctToUse = x._hasProdOffer ? (_replaceOfferWithCombo ? _bundlePct : _onDiscPct) : _bundlePct;
          return s + (baseLine * pctToUse) / 100;
        }, 0)))
      : 0;
    const netSubtotal = Math.max(0, subtotal - discount);
    const _freeThresh = (_s.FREE_DELIVERY_THRESHOLD === "" || _s.FREE_DELIVERY_THRESHOLD === undefined || _s.FREE_DELIVERY_THRESHOLD === null) ? 2500 : Math.max(0, Number(_s.FREE_DELIVERY_THRESHOLD) || 0);
    const deliveryCharge = (_freeThresh > 0 && netSubtotal >= _freeThresh) ? 0 : (isDhaka ? 70 : 130);
    const total = netSubtotal + deliveryCharge;
    const finalRef = getNextSequentialOrderRef("BOT");
    const _needsAdminApproval = String(_s.BOT_ORDER_REQUIRE_APPROVAL || "").toLowerCase() === "true";
    const enrichedItems = buildOrderItemsWithoutDeduct(matched);
    const itemsSummary = enrichedItems.map(i => `${i.name} x${i.qty}`).join(", ");
    const sourceLabel = platform === "messenger" ? "🤖 Messenger Bot" : platform === "instagram" ? "🤖 Instagram Bot" : "🤖 WhatsApp Bot";

    const record = {
      orderRef: finalRef,
      paymentMethod: "COD",
      paymentStatus: "PENDING_COD",
      name,
      phone,
      email: "",
      address,
      items: enrichedItems,
      stockDeducted: false,
      stockRestored: false,
      itemsSummary,
      subtotal,
      deliveryCharge,
      couponCode: discount > 0 ? `ROUTINE_${_bundlePct}%` : "",
      discount,
      total,
      sourceLabel,
      isBotAutoOrder: true,
      botNeedsApproval: _needsAdminApproval,
      botPlatform: platform,
      createdAt: new Date().toISOString()
    };
    orders.unshift(record);
    writeJson(ORDERS_FILE, orders);
    try {
      const ab = readJson(ABANDONED_FILE, []).filter(x => normPh ? formatBdWaPhone(x.phone) !== normPh : true);
      writeJson(ABANDONED_FILE, ab);
    } catch {}
    sendFbCapiEvent("Purchase", { orderRef: record.orderRef, total: record.total, phone, email: "", items: enrichedItems });
    if (platform !== "whatsapp" && normPh) {
      (async () => {
        try {
          const st = getSettings();
          if (String(st.WA_BOT_ENABLED || "").toLowerCase() !== "true" || String(st.WA_AUTO_ORDER_CONFIRM || "").toLowerCase() !== "true") return;
          const tpl = String(st.WA_ORDER_TEMPLATE || "").trim() || "Assalamu Alaikum {name}! Aureva Skincare-এ আপনার অর্ডার #{orderRef} (মোট ৳{total}) কনফার্ম হয়েছে। ঢাকার মধ্যে ১-২ দিন এবং ঢাকার বাহিরে ৩-৫ দিনের মধ্যে পার্সেল পৌঁছে যাবে, ইনশাআল্লাহ।";
          const msg = tpl.replace(/\{name\}/g, record.name || "").replace(/\{orderRef\}/g, record.orderRef).replace(/\{total\}/g, String(record.total || 0));
          await sendAutoFollowupWhatsApp(record.phone, msg, record.name, st.AUTO_WA_TEMPLATE_NAME || "");
        } catch {}
      })();
    }
    return record;
  } catch (e) {
    console.error("Bot auto-order error:", e);
    return null;
  }
}

function resolvePublicBotImageUrl(prod, imgVal, idx) {
  const s = String(imgVal || "").trim();
  if (!s) return "";
  if (s.startsWith("data:image/")) {
    return `https://www.aurevaskincarebd.com/api/bot-media/${encodeURIComponent(prod.id)}/${idx}`;
  }
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith("/")) return `https://www.aurevaskincarebd.com${s}`;
  return "";
}

async function sendWhatsAppBotMedia(toPhone, mediaType, mediaUrl, caption = "") {
  const s = getSettings();
  const waNum = formatBdWaPhone(toPhone);
  if (!waNum || !mediaUrl) return { ok: false };
  const provider = String(s.WA_BOT_PROVIDER || "meta").toLowerCase();
  try {
    if (provider === "greenapi") {
      const id = String(s.WA_GREEN_INSTANCE_ID || "").trim();
      const tok = String(s.WA_GREEN_TOKEN || "").trim();
      if (!id || !tok) return { ok: false };
      const r = await fetch(`https://api.green-api.com/waInstance${encodeURIComponent(id)}/sendFileByUrl/${encodeURIComponent(tok)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chatId: `${waNum}@c.us`, urlFile: mediaUrl, fileName: mediaType === "video" ? "product.mp4" : "product.jpg", caption })
      });
      const d = await r.json().catch(() => ({}));
      const gOk = Boolean(r.ok && d.idMessage);
      const gErr = gOk ? undefined : (d.error || d.message || `HTTP ${r.status}`);
      logWaMessage(waNum, "", { dir: "out", by: "ai", text: `[${gOk ? "Sent" : "Failed"} ${mediaType}: ${mediaUrl}]`, ok: gOk, error: gErr, ...(gOk ? { mediaType, mediaUrl } : {}) });
      return { ok: gOk, error: gErr };
    }
    const phoneId = String(s.WA_META_PHONE_ID || "").trim();
    const token = String(s.WA_META_TOKEN || "").trim();
    if (!phoneId || !token) return { ok: false };

    // Upload binary directly to Meta Media API so postimg.cc / hotlink / crawler blocks never drop images!
    let uploadedMediaId = "";
    let uploadErr = "";
    if (typeof FormData !== "undefined" && typeof Blob !== "undefined") {
      try {
        const dlCtrl = new AbortController();
        const dlTimer = setTimeout(() => dlCtrl.abort(), mediaType === "video" ? 35000 : 15000);
        const dl = await fetch(mediaUrl, {
          signal: dlCtrl.signal,
          redirect: "follow",
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
            "Accept": mediaType === "video" ? "video/mp4,video/*,*/*" : "image/jpeg,image/png,image/webp,image/*,*/*"
          }
        });
        clearTimeout(dlTimer);
        if (dl.ok) {
          const buf = Buffer.from(await dl.arrayBuffer());
          const rawCt = String(dl.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
          const mimeType = (rawCt.startsWith("image/") || rawCt.startsWith("video/"))
            ? rawCt
            : (mediaType === "video" ? "video/mp4" : "image/jpeg");
          const ext = mimeType.includes("png") ? "png" : mimeType.includes("webp") ? "webp" : mimeType.includes("mp4") ? "mp4" : "jpg";
          if (buf.length > 100 && buf.length <= 16 * 1024 * 1024) {
            const fd = new FormData();
            fd.append("messaging_product", "whatsapp");
            fd.append("type", mimeType);
            fd.append("file", new Blob([buf], { type: mimeType }), `product.${ext}`);
            const up = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/media`, {
              method: "POST",
              headers: { "Authorization": `Bearer ${token}` },
              body: fd
            });
            const upJson = await up.json().catch(() => ({}));
            if (up.ok && upJson.id) {
              uploadedMediaId = String(upJson.id);
            } else {
              uploadErr = upJson.error?.message || `Media upload HTTP ${up.status}`;
            }
          } else {
            const mb = (buf.length / (1024 * 1024)).toFixed(1);
            uploadErr = buf.length > 16 * 1024 * 1024 ? `File too large (${mb} MB > 16 MB WhatsApp limit)` : `Invalid media size (${buf.length} bytes)`;
          }
        } else {
          uploadErr = `Download HTTP ${dl.status}`;
        }
      } catch (ue) {
        uploadErr = ue.message || "Media upload error";
      }
    }

    const payload = { messaging_product: "whatsapp", to: waNum, type: mediaType };
    if (uploadedMediaId) {
      payload[mediaType] = caption ? { id: uploadedMediaId, caption } : { id: uploadedMediaId };
    } else {
      console.warn(`[WA media] Direct upload failed (${uploadErr}), falling back to link: ${mediaUrl}`);
      payload[mediaType] = caption ? { link: mediaUrl, caption } : { link: mediaUrl };
    }
    const r = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`, {
      method: "POST",
      headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const d = await r.json().catch(() => ({}));
    const ok = Boolean(r.ok && d.messages);
    const errMsg = ok ? undefined : (d.error?.message || `HTTP ${r.status}`);
    const modeTag = uploadedMediaId ? "via upload" : `via link - ${uploadErr || "upload skipped"}`;
    logWaMessage(waNum, "", { dir: "out", by: "ai", text: `[${ok ? "Sent" : "Failed"} ${mediaType} (${modeTag}): ${mediaUrl}]`, ok, error: errMsg, ...(ok ? { mediaType, mediaUrl } : {}) });
    return { ok, error: errMsg, uploaded: Boolean(uploadedMediaId) };
  } catch (e) {
    logWaMessage(waNum, "", { dir: "out", by: "ai", text: `[Failed ${mediaType}: ${mediaUrl}]`, ok: false, error: e.message });
    return { ok: false, error: e.message };
  }
}

async function sendMetaSocialMedia(platform, recipientId, mediaType, mediaUrl) {
  const s = getSettings();
  const token = platform === "instagram"
    ? String(s.IG_ACCESS_TOKEN || s.FB_PAGE_TOKEN || "").trim()
    : String(s.FB_PAGE_TOKEN || "").trim();
  if (!token || !recipientId || !mediaUrl) return { ok: false };
  try {
    const r = await fetch(`https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipient: { id: String(recipientId) },
        message: { attachment: { type: mediaType === "video" ? "video" : "image", payload: { url: mediaUrl, is_reusable: true } } }
      })
    });
    const d = await r.json().catch(() => ({}));
    const ok = Boolean(r.ok && (d.message_id || d.recipient_id));
    const smErr = ok ? undefined : (d.error?.message || `HTTP ${r.status}`);
    logSocialMessage(platform, recipientId, "", { dir: "out", by: "ai", text: `[${ok ? "Sent" : "Failed"} ${mediaType}: ${mediaUrl}]`, ok, error: smErr, ...(ok ? { mediaType, mediaUrl } : {}) });
    return { ok, error: smErr };
  } catch (e) {
    logSocialMessage(platform, recipientId, "", { dir: "out", by: "ai", text: `[Failed ${mediaType}: ${mediaUrl}]`, ok: false, error: e.message });
    return { ok: false, error: e.message };
  }
}

// Deterministic fallback: detect product from recent chat when AI promises a photo/video but forgets [[SEND_MEDIA:...]]
function autoDetectBotMediaRequest(userText, replyText, recentMsgs = []) {
  const uStr = String(userText || "");
  // Don't trigger product photo spam when customer talks about their own skin/face photo
  const isUserOwnPhoto = /(আমার\s*(?:মুখের|ত্বকের|স্কিনের|ফেসের)?\s*ছবি|ছবি\s*(?:দিলাম|পাঠালাম|পাঠিয়েছি|দেখেন|দেখুন)|my\s*(?:face|skin)\s*(?:photo|pic|image)|sent\s*(?:my|a)\s*(?:photo|pic))/i.test(uStr);
  const asksMedia = !isUserOwnPhoto && /(ছবি|চোবি|ভিডিও|রিয়েল\s*(?:ছবি|ভিডিও|মিডিয়া)|chobi|chhobi|pic|picture|photo|image|video)/i.test(uStr);
  const shortNudge = /^(?:ok\s*)?(?:dao|daw|দাও|koi|কই|pathaw|পাঠাও|dekhaw|দেখাও|send)(?:\s*(?:pls|please|plz|প্লিজ|না|na|to|তো))?[?!.।\s]*$/i.test(String(userText || "").trim());
  const recentAskedMedia = shortNudge && Array.isArray(recentMsgs) && recentMsgs.slice(-6).some(m => /(ছবি|ভিডিও|chobi|chhobi|pic|picture|photo|image|video)/i.test(String(m?.text || "")));
  const botPromisesMedia = /((?:ছবি|ভিডিও|রিয়েল\s*(?:ছবি|ভিডিও)).{0,30}(?:পাঠাচ্ছি|পাঠিয়ে\s*দিচ্ছি|দিচ্ছি)|sending.{0,20}(?:the\s*)?(?:photo|image|video))/i.test(String(replyText || ""));
  if (!asksMedia && !botPromisesMedia && !recentAskedMedia) return null;

  const products = getProducts();
  const candidates = [];
  // Check replyText first, then userText, then recent chat newest-to-oldest
  candidates.push(String(replyText || ""));
  candidates.push(String(userText || ""));
  if (Array.isArray(recentMsgs)) {
    for (let i = recentMsgs.length - 1; i >= Math.max(0, recentMsgs.length - 12); i--) {
      if (recentMsgs[i]?.text) candidates.push(String(recentMsgs[i].text));
    }
  }
  let bestProd = null;
  for (const blob of candidates) {
    const low = blob.toLowerCase();
    if (!low.trim()) continue;
    // Match exact product name or strong brand+name overlap
    let topScore = 0;
    let topP = null;
    for (const p of products) {
      const pname = String(p.name || "").trim().toLowerCase();
      const brand = String(p.brand || "").trim().toLowerCase();
      if (!pname) continue;
      if (low.includes(pname)) { topP = p; topScore = 100; break; }
      const words = `${brand} ${pname}`.split(/[^a-z0-9]+/).filter(w => w.length >= 3);
      const hits = words.filter(w => low.includes(w)).length;
      if (hits >= 3 && hits > topScore) { topScore = hits; topP = p; }
    }
    if (topP && topScore >= 3) { bestProd = topP; break; }
  }
  if (!bestProd) return null;
  const wantsVideo = /(video|ভিডিও)/i.test(`${userText || ""}`);
  const wantsPhoto = /(ছবি|chobi|chhobi|pic|picture|photo|image)/i.test(`${userText || ""}`);
  const kind = (wantsVideo && wantsPhoto) ? "both" : (wantsVideo ? "video" : "photo");
  return { id: bestProd.id, kind };
}

async function dispatchBotProductMedia(platform, targetId, mediaReq) {
  try {
    const prod = getProducts().find(p => p.id === mediaReq?.id);
    if (!prod) return;
    const kind = String(mediaReq?.kind || "both").toLowerCase();
    const realImgs = Array.isArray(prod.botRealImages) && prod.botRealImages.length
      ? prod.botRealImages.map((u, idx) => resolvePublicBotImageUrl(prod, u, idx)).filter(Boolean)
      : [];
    const fallbackImgs = (!realImgs.length && Array.isArray(prod.images) && prod.images.length)
      ? prod.images.slice(0, 1).map((u) => resolvePublicBotImageUrl(prod, u, 0)).filter(Boolean)
      : [];
    const photosToSend = (realImgs.length ? realImgs : fallbackImgs).slice(0, 3);
    const vidUrl = String(prod.botRealVideoUrl || "").trim();

    if (kind === "photo" || kind === "both") {
      const cap = `${prod.brand || ""} ${prod.name || ""}`.trim();
      let sentAnyPhoto = false;
      for (const imgUrl of photosToSend) {
        const res = platform === "whatsapp"
          ? await sendWhatsAppBotMedia(targetId, "image", imgUrl, cap)
          : await sendMetaSocialMedia(platform, targetId, "image", imgUrl);
        if (res && res.ok) {
          sentAnyPhoto = true;
        } else {
          console.error(`[dispatchBotProductMedia] ${platform} image FAILED for ${prod.id} (${imgUrl}):`, res?.error || "unknown");
        }
      }
      if (!sentAnyPhoto && photosToSend.length > 0) {
        const pLink = `https://www.aurevaskincarebd.com/product/${encodeURIComponent(makeProductSlug(prod))}`;
        const fbMsg = `📷 ${cap}-এর ছবি সরাসরি এই লিংকে দেখুন: ${pLink}`;
        if (platform === "whatsapp") await sendWhatsAppBotMessage(targetId, fbMsg, { by: "ai" });
        else await sendMetaSocialMessage(platform, targetId, fbMsg, { by: "ai" });
      }
    }
    if ((kind === "video" || kind === "both") && vidUrl) {
      if (/\.(mp4|mov|m4v)(\?|$)/i.test(vidUrl)) {
        if (platform === "whatsapp") await sendWhatsAppBotMedia(targetId, "video", vidUrl, `${prod.brand || ""} ${prod.name || ""} - Real Video`.trim());
        else await sendMetaSocialMedia(platform, targetId, "video", vidUrl);
      } else {
        const vidMsg = `🎥 ${prod.brand || ""} ${prod.name || ""} প্রোডাক্টের রিয়েল ভিডিও: ${vidUrl}`;
        if (platform === "whatsapp") await sendWhatsAppBotMessage(targetId, vidMsg, { by: "ai" });
        else await sendMetaSocialMessage(platform, targetId, vidMsg, { by: "ai" });
      }
    }
  } catch (e) {
    console.error("dispatchBotProductMedia error:", e);
  }
}

function processBotOrderTag(platform, rawReply, fallbackContact = "", fallbackName = "", mediaOutList = null, threadRef = null, lastUserText = "") {
  if (!rawReply) return "";
  const ordMatch = rawReply.match(/\[\[CREATE_ORDER:([\s\S]*?)\]\]/);
  const medMatches = [...rawReply.matchAll(/\[\[SEND_MEDIA:([\s\S]*?)\]\]/g)];
  let clean = rawReply
    .replace(/\[\[CREATE_ORDER:[\s\S]*?\]\]/g, "")
    .replace(/\[\[SEND_MEDIA:[\s\S]*?\]\]/g, "")
    .trim();
  const isAskingConfirm = /(নিশ্চিত\s*করলে|অর্ডার\s*করতে\s*চাচ্ছেন|কনফার্ম\s*করতে\s*চাচ্ছেন|নামগুলো\s*নিশ্চিত|নিশ্চিত\s*করবেন\s*কি|confirm\s+your\s+order|would\s+you\s+like\s+to\s+confirm|please\s+confirm|shall\s+i\s+confirm|ready\s+to\s+confirm|want\s+to\s+proceed)/i.test(clean);
  // Server-side guard: verify the customer's latest message actually has order/confirmation intent (or supplies phone+address)
  const uTxt = String(lastUserText || "").trim();
  const hasCustomerConfirmIntent = !uTxt
    ? true
    : /(confirm|কনফার্ম|অর্ডার|order|হ্যাঁ|হ্যা|জি|ওকে|ok|yes|done|ঠিক\s*আছে|নিব|নিবো|নিতে\s*চাই|পাঠান|পাঠিয়ে\s*দিন|পাঠিয়ে\s*দিন|proceed|place|(?:\+?880|0)?1[3-9]\d{8})/i.test(uTxt);
  if (ordMatch && ordMatch[1] && !isAskingConfirm && !hasCustomerConfirmIntent) {
    console.warn("[processBotOrderTag] Blocked unconfirmed auto-order; user text:", uTxt.slice(0, 120));
  }
  if (ordMatch && ordMatch[1] && !isAskingConfirm && hasCustomerConfirmIntent) {
    let ord = null;
    try {
      const payload = JSON.parse(ordMatch[1].trim());
      const payDigits = String(payload?.phone || "").replace(/\D/g, "").slice(-10);
      const customerInText = (Array.isArray(threadRef?.messages) ? threadRef.messages : [])
        .filter(m => m && m.dir === "in")
        .map(m => String(m.text || ""))
        .join(" ")
        .replace(/\D/g, "");
      const phoneSeenInChat = Boolean(payDigits && payDigits.length === 10 && customerInText.includes(payDigits));
      const phoneMatchesWaSender = Boolean(fallbackContact && payDigits && String(fallbackContact).replace(/\D/g, "").slice(-10) === payDigits && /(confirm|কনফার্ম|অর্ডার|order|নিব|নিবো|পাঠান)/i.test(uTxt));
      if (!phoneSeenInChat && !phoneMatchesWaSender) {
        console.warn("[processBotOrderTag] Blocked hallucinated/unverified phone not typed by customer:", payload?.phone);
      } else {
        ord = createBotAutoOrder(platform, payload, fallbackContact, fallbackName);
      }
    } catch (e) {
      console.error("CREATE_ORDER parse error:", e);
    }
    if (ord) {
      if (threadRef && ord.name && ord.name !== "Customer" && !isNumericIdStr(ord.name)) {
        threadRef.name = ord.name;
      }
      const isDhakaOrd = /dhaka|ঢাকা|mirpur|মিরপুর|uttara|উত্তরা|dhanmondi|ধানমন্ডি|gulshan|গুলশান|banani|বনানী|mohammadpur|মোহাম্মদপুর|bashundhara|বসুন্ধরা|badda|বাড্ডা|rampura|রামপুরা|motijheel|মতিঝিল|khilgaon|খিলগাঁও|jatrabari|যাত্রাবাড়ী|যাত্রাবাড়ি|wari|ওয়ারী|ওয়ারী|tejgaon|তেজগাঁও|farmgate|ফার্মগেট|shyamoli|শ্যামলী|mugda|মুগদা|malibagh|মালিবাগ|kafrul|কাফরুল|kachukhet|কচুক্ষেত/i.test(String(ord.address || ""));
      const eta = isDhakaOrd ? "ঢাকার মধ্যে ১-২ দিন" : "ঢাকার বাহিরে ৩-৫ দিন";
      const delLabel = ord.deliveryCharge === 0 ? "ফ্রি ডেলিভারি" : `ডেলিভারি চার্জ ৳${ord.deliveryCharge} সহ`;
      const discLine = ord.discount > 0 ? `\n🎁 বান্ডেল ডিসকাউন্ট: -৳${ord.discount.toLocaleString()}` : "";
      const _reqAppr = String(getSettings().BOT_ORDER_REQUIRE_APPROVAL || "").toLowerCase() === "true";
      if (_reqAppr) {
        clean += `\n\n📝 আপনার অর্ডার রিকোয়েস্টটি জমা হয়েছে!\n📦 রেফারেন্স নং: #${ord.orderRef}${discLine}\n💰 সম্ভাব্য বিল (${delLabel}): ৳${ord.total.toLocaleString()} (Cash on Delivery)\n📞 আমাদের টিম শীঘ্রই যাচাই করে আপনার অর্ডার কনফার্ম করবে।`;
      } else {
        clean += `\n\n✅ আলহামদুলিল্লাহ, আপনার অর্ডার কনফার্ম হয়েছে!\n📦 অর্ডার নং: #${ord.orderRef}${discLine}\n💰 মোট বিল (${delLabel}): ৳${ord.total.toLocaleString()} (Cash on Delivery)\n🚚 সম্ভাব্য ডেলিভারি: ${eta}`;
      }
    } else {
      clean = "আপনার অর্ডারটি কনফার্ম করার জন্য অনুগ্রহ করে প্রোডাক্টের নাম, আপনার মোবাইল নম্বর এবং সম্পূর্ণ ডেলিভারি ঠিকানাটি আরেকবার একটু স্পষ্টভাবে জানাবেন কি?";
    }
  }
  if (Array.isArray(mediaOutList)) {
    for (const mm of medMatches) {
      try {
        const mp = JSON.parse(mm[1].trim());
        if (mp && mp.id) mediaOutList.push(mp);
      } catch {}
    }
  }
  return clean;
}


// --- v1.0.260 Interactive Bot Roleplay Trainer (Bot plays customer, Admin teaches answers) ---
app.post("/api/bot/trainer/next-question", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const { topic, askedQuestions } = req.body || {};
  const apiKey = String(getSettings().GEMINI_API_KEY || process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) return res.status(400).json({ error: "Gemini API Key সেট করা নেই।" });
  const topicText = String(topic || "সব ধরনের প্রশ্ন").trim();
  const prevList = (Array.isArray(askedQuestions) ? askedQuestions : []).filter(Boolean).slice(-20);
  const existingRules = (Array.isArray(getSettings().BOT_TRAINING_RULES) ? getSettings().BOT_TRAINING_RULES : [])
    .filter(r => r && r.active !== false).slice(0, 10)
    .map(r => `- ${r.correctRule}`).join("\n");
  const prompt = `You are roleplaying as a REAL Bangladeshi skincare customer chatting with the owner of "Aureva Skincare" (authentic Korean skincare shop in Bangladesh).
Ask ONE short, realistic, natural customer question in Bengali (or Banglish/mixed) — ONLY the question itself, no quotes, no explanation, no greeting prefix unless appropriate.
Focus topic: ${topicText}
${prevList.length ? "ALREADY ASKED QUESTIONS (DO NOT REPEAT OR CLOSELY PARAPHRASE):\n" + prevList.map((q, i) => `${i + 1}. ${q}`).join("\n") : ""}
${existingRules ? "TOPICS ALREADY COVERED BY RULES (try asking a fresh or trickier edge case):\n" + existingRules : ""}
STRICT RULE — DO NOT ASK ABOUT:
- Product ingredients, formula, chemical components, or what is inside a product
- How to use/apply a product, routine steps, or dosage/frequency
- What a product does, its skincare benefits, or which skin concern it treats
(The AI bot already answers ingredients, usage, and product benefits using Google Search!)

ASK ONLY ABOUT GENERAL STORE POLICIES, SALES & CUSTOMER SERVICE:
- Delivery charge, delivery time (inside/outside Dhaka), courier tracking, delayed parcel
- Cash on Delivery (COD) vs advance payment, bKash/Nagad, free delivery threshold
- Discount negotiation, coupon codes, combo offers, loyalty points, wholesale/bulk inquiries
- Authenticity reassurance ("original naki fake?", batch code/barcode verification, expiry date)
- Return, exchange, damaged/wrong parcel, refund policy, order cancellation or modification
- Out-of-stock product handling, pre-order policy, booking/hold request
- Customer service etiquette, polite tone, shop location/pickup, operating hours, urgent delivery
- Tricky customer situations (impatient customer, asking for extra discount, hesitating to order)
Your 1 realistic customer question:`;

  try {
    const models = await getAvailableGeminiModels(apiKey);
    for (const model of models.slice(0, 3)) {
      const genCfg = { temperature: 0.75, topP: 0.92, maxOutputTokens: 160 };
      if (/gemini-2\.5/i.test(model)) genCfg.thinkingConfig = { thinkingBudget: 0 };
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: genCfg })
      });
      if (r.ok) {
        const j = await r.json();
        const q = (j.candidates?.[0]?.content?.parts || []).filter(p => !p.thought && typeof p.text === "string").map(p => p.text).join("").trim().replace(/^["'“”]+|["'“”]+$/g, "");
        if (q) return res.json({ ok: true, question: q, topic: topicText });
      }
    }
    return res.status(502).json({ error: "প্রশ্ন তৈরি করা যায়নি, আবার চেষ্টা করুন।" });
  } catch (e) {
    console.error("[trainer/next-question] error:", e?.message || e);
    return res.status(500).json({ error: e?.message || "Server error" });
  }
});

app.post("/api/bot/trainer/save-answer", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const { question, adminAnswer, category } = req.body || {};
  const qTxt = String(question || "").trim();
  const aTxt = String(adminAnswer || "").trim();
  if (!aTxt) return res.status(400).json({ error: "আপনার উত্তরটি লিখুন।" });

  let distilledRule = qTxt ? `কাস্টমার জিজ্ঞেস করলে ("${qTxt.slice(0, 90)}") এইভাবে উত্তর দাও: ${aTxt}` : aTxt;
  const apiKey = String(getSettings().GEMINI_API_KEY || process.env.GEMINI_API_KEY || "").trim();
  if (apiKey && qTxt) {
    try {
      const prompt = `Convert this Q&A from the Aureva Skincare shop owner into ONE concise, crystal-clear instruction rule in Bengali (1-2 lines max) for an AI customer support bot to follow with future customers. Preserve all exact prices, policies, links, tone, and facts from the owner's answer. Output ONLY the rule text (no quotes, no bullets, no intro).
Customer Question: ${qTxt}
Owner's Ideal Answer: ${aTxt}
Bot Training Rule:`;
      const models = await getAvailableGeminiModels(apiKey);
      for (const model of models.slice(0, 2)) {
        const genCfg = { temperature: 0.2, topP: 0.8, maxOutputTokens: 200 };
        if (/gemini-2\.5/i.test(model)) genCfg.thinkingConfig = { thinkingBudget: 0 };
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: genCfg })
        });
        if (r.ok) {
          const j = await r.json();
          const txt = (j.candidates?.[0]?.content?.parts || []).filter(p => !p.thought && typeof p.text === "string").map(p => p.text).join("").trim();
          if (txt && txt.length >= 10) { distilledRule = txt.replace(/^[-•*\s]+/, "").trim(); break; }
        }
      }
    } catch (e) {
      console.error("[trainer/save-answer] distill error:", e?.message || e);
    }
  }

  const current = readJson(SETTINGS_FILE, {});
  const list = Array.isArray(current.BOT_TRAINING_RULES) ? [...current.BOT_TRAINING_RULES] : [];
  const item = {
    id: `TR-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    category: String(category || "ইন্টারঅ্যাক্টিভ ট্রেনিং").trim(),
    wrongReply: qTxt ? `প্রশ্ন: ${qTxt.slice(0, 140)}` : "",
    correctRule: distilledRule,
    active: true,
    createdAt: new Date().toISOString()
  };
  list.unshift(item);
  current.BOT_TRAINING_RULES = list;
  writeJson(SETTINGS_FILE, current);
  res.json({ ok: true, rule: item, rules: list });
});

// Meta Cloud API Webhook Verification
app.get("/api/whatsapp/webhook", (req, res) => {
  const s = getSettings();
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  const expected = String(s.WA_META_VERIFY_TOKEN || "aureva-wa-verify-2026").trim();
  if (mode === "subscribe" && token === expected) {
    return res.status(200).send(String(challenge || ""));
  }
  res.status(403).end();
});

// Incoming WhatsApp Webhook (Meta Cloud API & GREEN-API)
app.post("/api/whatsapp/webhook", async (req, res) => {
  res.status(200).json({ ok: true });
  try {
    const body = req.body || {};
    let fromPhone = "";
    let senderName = "";
    let text = "";
    let incomingMsgId = "";
    let isNonTextMedia = false;

    // Meta Cloud API async delivery failure logger
    const metaStatus = body.entry?.[0]?.changes?.[0]?.value?.statuses?.[0];
    if (metaStatus && metaStatus.status === "failed" && metaStatus.recipient_id) {
      const stErr = metaStatus.errors?.[0];
      const errDetail = stErr ? `${stErr.code || ""} ${stErr.title || stErr.message || ""}`.trim() : "Delivery failed";
      console.error(`[WA async FAILED] to ${metaStatus.recipient_id}:`, errDetail);
      logWaMessage(metaStatus.recipient_id, "", { dir: "out", by: "ai", text: `[WhatsApp delivery FAILED: ${errDetail}]`, ok: false, error: errDetail });
      return;
    }

    let incomingMedia = null;
    // Meta Cloud API format
    const metaMsg = body.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    if (metaMsg && metaMsg.from) {
      incomingMsgId = metaMsg.id || "";
      fromPhone = metaMsg.from;
      senderName = body.entry?.[0]?.changes?.[0]?.value?.contacts?.[0]?.profile?.name || "";
      text = metaMsg.text?.body
        || metaMsg.button?.text
        || metaMsg.interactive?.button_reply?.title
        || metaMsg.interactive?.list_reply?.title
        || metaMsg.image?.caption
        || metaMsg.video?.caption
        || metaMsg.document?.caption
        || "";
      const mType = String(metaMsg.type || "").toLowerCase();
      if (/^(image|audio|voice|video|sticker|document)$/.test(mType)) {
        const mObj = metaMsg[mType] || (mType === "voice" ? metaMsg.audio : null);
        if (mObj && mObj.id) {
          incomingMedia = {
            mediaType: mType,
            mediaId: String(mObj.id),
            mediaUrl: `/api/wa/media/${encodeURIComponent(String(mObj.id))}`,
            mimeType: String(mObj.mime_type || ""),
            fileName: String(mObj.filename || "")
          };
        }
        if (!text) isNonTextMedia = true;
      }
    }
    // GREEN-API format
    else if (body.typeWebhook === "incomingMessageReceived" && body.senderData?.sender) {
      incomingMsgId = body.idMessage || "";
      fromPhone = String(body.senderData.sender).replace(/@c\.us$/i, "");
      senderName = body.senderData.senderName || "";
      text = body.messageData?.textMessageData?.textMessage
        || body.messageData?.extendedTextMessageData?.text
        || body.messageData?.fileMessageData?.caption
        || "";
      const gType = String(body.messageData?.typeMessage || "").toLowerCase();
      const fmd = body.messageData?.fileMessageData;
      if (fmd && fmd.downloadUrl) {
        const inferredType = /video/.test(gType) || /^video\//i.test(fmd.mimeType || "") ? "video"
          : /audio|voice/.test(gType) || /^audio\//i.test(fmd.mimeType || "") ? "audio"
          : /image|sticker/.test(gType) || /^image\//i.test(fmd.mimeType || "") ? "image"
          : "document";
        incomingMedia = {
          mediaType: inferredType,
          mediaUrl: String(fmd.downloadUrl),
          mimeType: String(fmd.mimeType || ""),
          fileName: String(fmd.fileName || "")
        };
      }
      if (!text && gType && /image|audio|voice|video|sticker|document/i.test(gType)) {
        isNonTextMedia = true;
      }
    }

    if (!fromPhone || (!text.trim() && !isNonTextMedia && !incomingMedia)) return;
    if (isDuplicateWebhookId(incomingMsgId)) return;

    await enqueueThreadTask(`wa:${formatBdWaPhone(fromPhone) || fromPhone}`, async () => {
      const logTxt = text.trim() || (incomingMedia ? `[Customer sent ${incomingMedia.mediaType}]` : "[Customer sent photo/voice/media]");
      const thread = logWaMessage(fromPhone, senderName, { dir: "in", by: "customer", text: logTxt, ...(incomingMedia || {}) });
      const s = getSettings();
      const botOn = String(s.WA_BOT_ENABLED || "").toLowerCase() === "true";
      const aiOn = String(s.WA_AI_AUTO_CHAT || "").toLowerCase() === "true";
      if (!botOn || thread?.aiPaused) return;

      // Admin WhatsApp shortcut: send "report" / "রিপোর্ট" / "summary" from ADMIN_ALERT_PHONE to get live report anytime
      const _adminAlertPh = formatBdWaPhone(s.ADMIN_ALERT_PHONE || "");
      const _senderPh = formatBdWaPhone(fromPhone || "");
      if (_adminAlertPh && _senderPh === _adminAlertPh && /^(report|summary|daily\s*report|রিপোর্ট|আজকের\s*রিপোর্ট|আজকের\s*হিসাব|হিসাব)[!?.।\s]*$/i.test(String(text || "").trim())) {
        await sendAdminDailySummary(true);
        return;
      }

      if (needsHumanHandoff(text)) {
        const waNumH = formatBdWaPhone(fromPhone);
        const allWaC = readJson(WA_CHATS_FILE, []);
        const tiH = allWaC.findIndex(c => c.phone === waNumH);
        if (tiH !== -1) { allWaC[tiH].aiPaused = true; writeJson(WA_CHATS_FILE, allWaC); }
        const handoffMsg = "আপনার বিষয়টি আমাদের সাপোর্ট টিমের কাছে পাঠানো হয়েছে। কিছুক্ষণের মধ্যেই আমাদের একজন প্রতিনিধি সরাসরি আপনার সাথে যোগাযোগ করবেন 🌸";
        await sendWhatsAppBotMessage(fromPhone, handoffMsg, { name: senderName, by: "bot" });
        return;
      }

      const cleanTxt = text.trim();
      const hasVisionMedia = Boolean(incomingMedia && /^(image|sticker|audio|voice)$/i.test(String(incomingMedia.mediaType || "")));
      if (isNonTextMedia || (hasVisionMedia && cleanTxt)) {
        let visionReply = "";
        const mediaQueueM = [];
        const safeWaNameM = (!isNumericIdStr(senderName) ? senderName : "") || "";
        if (aiOn && hasVisionMedia) {
          const inlineData = await fetchIncomingMediaAsInlineData(incomingMedia);
          if (inlineData) {
            const hint = cleanTxt || (inlineData.kind === "audio" ? "[Customer sent a voice message]" : "[Customer sent a product or skincare photo]");
            visionReply = processBotOrderTag("whatsapp", await generateWhatsAppAiReply(fromPhone, hint, safeWaNameM, inlineData), fromPhone, safeWaNameM, mediaQueueM, thread, cleanTxt);
          }
        }
        if (visionReply || isNonTextMedia) {
          const mediaReply = visionReply || "আপনার পাঠানো ছবি/ভয়েসটি আমরা পেয়েছি! দয়া করে প্রোডাক্টের নাম বা আপনার প্রশ্নটি একটু টেক্সটে লিখলে আমি সাথে সাথে সাহায্য করতে পারবো।";
          await sendWhatsAppBotMessage(fromPhone, mediaReply, { name: senderName, by: "ai" });
          for (const mr of mediaQueueM) { await dispatchBotProductMedia("whatsapp", fromPhone, mr); }
          return;
        }
      }

      const customWelcome = String(s.WA_WELCOME_TEMPLATE || "").trim();
      const isSalamGreeting = /^(assalam[a-z\s]*|salam|আসসালাম[\u0980-\u09FF\s]*|সালাম)[!?.।\s]*$/i.test(cleanTxt);
      const hasPriorBotMsg = (thread?.messages || []).some(m => m.dir === "out");
      const isFirstMsg = !hasPriorBotMsg;
      const safeWaName = (!isNumericIdStr(senderName) ? senderName : "") || "";
      let replyText = "";
      const mediaQueue = [];
      if (aiOn) {
        replyText = processBotOrderTag("whatsapp", await generateWhatsAppAiReply(fromPhone, cleanTxt, safeWaName), fromPhone, safeWaName, mediaQueue, thread, cleanTxt);
        if (replyText && isFirstMsg && customWelcome) {
          replyText = replyText.replace(/^(আসসালামু\s*আলাইকুম[,!।\s]*(স্যার\/ম্যাডাম|স্যার|ম্যাডাম)?[,!।\s]*|ass?alamu\s*alaikum[,!\s]*(sir\/madam|sir|madam)?[,!\s]*)/i, "").trim();
          replyText = customWelcome.replace(/\{name\}/g, safeWaName) + (replyText ? "\n\n" + replyText : "");
        }
      }
    if (!replyText) {
      if (hasPriorBotMsg) {
        replyText = "জি, বলুন! কীভাবে আপনাকে সাহায্য করতে পারি?";
      } else if (isSalamGreeting) {
        replyText = "ওয়ালাইকুম আসসালাম! বলুন, কীভাবে আপনাকে সাহায্য করতে পারি? ত্বকের ধরন বা কোনো নির্দিষ্ট প্রোডাক্ট নিয়ে জানতে চাইলে জানাতে পারেন।";
      } else if (customWelcome) {
        replyText = customWelcome.replace(/\{name\}/g, senderName || "");
      } else {
        replyText = "আসসালামু আলাইকুম! Aureva Skincare থেকে বলছি। কীভাবে আপনাকে সাহায্য করতে পারি? আপনার স্কিন টাইপ বা কী ধরনের প্রোডাক্ট খুঁজছেন বলবেন প্লিজ।";
      }
    }
      if (mediaQueue.length === 0) {
        const autoMq = autoDetectBotMediaRequest(cleanTxt, replyText, thread?.messages || []);
        if (autoMq) {
          console.log(`[WA autoDetectBotMedia] Triggered ${autoMq.kind} for ${autoMq.id}`);
          mediaQueue.push(autoMq);
        }
      }
      await sendWhatsAppBotMessage(fromPhone, replyText, { name: thread?.name || senderName, by: aiOn ? "ai" : "bot" });
      for (const mq of mediaQueue) {
        await dispatchBotProductMedia("whatsapp", fromPhone, mq);
      }
    });
  } catch (err) {
    console.error("WA webhook error:", err);
  }
});

// Admin WhatsApp Inbox & Bot Controls
app.get("/api/whatsapp/chats", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  res.json(readJson(WA_CHATS_FILE, []));
});

app.get("/api/wa/media/:mediaId", async (req, res) => {
  try {
    const s = getSettings();
    const key = req.query.key || req.headers["x-admin-key"];
    if (key !== (s.ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
    const mediaId = String(req.params.mediaId || "").trim();
    if (!mediaId) return res.status(400).json({ error: "Missing mediaId" });
    const token = String(s.WA_META_TOKEN || s.WHATSAPP_TOKEN || "").trim();
    if (!token) return res.status(400).json({ error: "WA_META_TOKEN not configured" });

    const metaRes = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(mediaId)}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const metaJson = await metaRes.json().catch(() => ({}));
    if (!metaRes.ok || !metaJson.url) {
      return res.status(404).json({ error: metaJson.error?.message || "Media not found or expired" });
    }

    const binRes = await fetch(metaJson.url, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!binRes.ok) {
      return res.status(502).json({ error: `Failed to fetch media binary (${binRes.status})` });
    }

    const contentType = metaJson.mime_type || binRes.headers.get("content-type") || "application/octet-stream";
    const extMap = {
      "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
      "video/mp4": "mp4", "video/3gpp": "3gp", "video/quicktime": "mov",
      "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/aac": "aac", "audio/amr": "amr",
      "application/pdf": "pdf"
    };
    const baseMime = String(contentType).split(";")[0].trim().toLowerCase();
    const ext = extMap[baseMime] || "bin";
    const safeName = `wa-media-${mediaId.replace(/[^a-zA-Z0-9_-]/g, "").slice(-16) || "file"}.${ext}`;
    const disp = String(req.query.download || "") === "1" ? "attachment" : "inline";

    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `${disp}; filename="${safeName}"`);
    res.setHeader("Cache-Control", "private, max-age=300");
    const arrBuf = await binRes.arrayBuffer();
    res.send(Buffer.from(arrBuf));
  } catch (err) {
    console.error("WA media proxy error:", err);
    res.status(500).json({ error: err.message || "Media proxy error" });
  }
});

app.post("/api/whatsapp/send", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const { phone, text, name } = req.body || {};
  if (!phone || !text) return res.status(400).json({ ok: false, error: "Phone and text required" });
  const result = await sendWhatsAppBotMessage(phone, text, { name, by: "admin", forceTest: true });
  res.json(result);
});

app.post("/api/whatsapp/toggle-ai", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const waNum = formatBdWaPhone(req.body?.phone);
  const chats = readJson(WA_CHATS_FILE, []);
  const thread = chats.find(c => c.phone === waNum);
  if (!thread) return res.status(404).json({ ok: false, error: "Chat not found" });
  thread.aiPaused = !thread.aiPaused;
  writeJson(WA_CHATS_FILE, chats);
  res.json({ ok: true, aiPaused: thread.aiPaused });
});

// Admin AI Quick-Reply Draft & 1-Click Product Sender
app.post("/api/ai/quick-reply", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const { platform, id, phone } = req.body || {};
  try {
    let history = "";
    let lastUser = "";
    let custName = "";
    let threadKey = "";
    if (platform === "whatsapp") {
      const waNum = formatBdWaPhone(phone);
      threadKey = waNum;
      const thread = readJson(WA_CHATS_FILE, []).find(c => c.phone === waNum);
      if (!thread) return res.status(404).json({ ok: false, error: "Chat not found" });
      custName = (!isNumericIdStr(thread.name) ? thread.name : "") || "";
      const msgs = thread.messages || [];
      const lastIn = [...msgs].reverse().find(m => m.dir === "in");
      lastUser = lastIn?.text || "Please help the customer concisely.";
      history = msgs.slice(-15).map(m => `${m.dir === "in" ? "Customer" : "Aureva"}: ${m.text}`).join("\n");
    } else {
      const thread = readJson(SOCIAL_CHATS_FILE, []).find(c => c.id === id);
      if (!thread) return res.status(404).json({ ok: false, error: "Chat not found" });
      threadKey = thread.senderId;
      custName = (!isNumericIdStr(thread.name) ? thread.name : "") || "";
      const msgs = thread.messages || [];
      const lastIn = [...msgs].reverse().find(m => m.dir === "in");
      lastUser = lastIn?.text || "Please help the customer concisely.";
      history = msgs.slice(-15).map(m => `${m.dir === "in" ? "Customer" : "Aureva"}: ${m.text}`).join("\n");
    }
    const raw = await generateUnifiedAiReply(platform === "whatsapp" ? "whatsapp" : "messenger", threadKey, lastUser, custName, history, false);
    const draft = String(raw || "")
      .replace(/\[\[CREATE_ORDER:[\s\S]*?\]\]/g, "")
      .replace(/\[\[SEND_MEDIA:[\s\S]*?\]\]/g, "")
      .trim();
    if (!draft) return res.json({ ok: false, error: "Could not generate AI draft (check Gemini API key)." });
    res.json({ ok: true, draft });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post("/api/ai/send-product", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const { platform, id, phone, productId } = req.body || {};
  const prod = getProducts().find(p => p.id === productId);
  if (!prod) return res.status(404).json({ ok: false, error: "Product not found" });
  const reg = Number(prod.price) || 0;
  const off = Number(prod.offerPrice) || 0;
  const hasDisc = off > 0 && off < reg;
  const link = `https://www.aurevaskincarebd.com/product/${encodeURIComponent(makeProductSlug(prod))}`;
  const priceLine = hasDisc ? `অফার দাম: ৳${off} (রেগুলার: ৳${reg})` : `দাম: ৳${reg}`;
  const stockLine = (!prod.excludeFromInventory && Number(prod.stock) <= 0) ? "বর্তমানে স্টক আউট" : "স্টকে আছে ✅";
  const text = `${prod.brand ? prod.brand + " " : ""}${prod.name || ""}${prod.size ? " (" + prod.size + ")" : ""}\n${priceLine} | ${stockLine}\nবিস্তারিত ও অর্ডার: ${link}`.trim();
  const imgVal = (Array.isArray(prod.botRealImages) && prod.botRealImages[0]) || (Array.isArray(prod.images) && prod.images[0]) || "";
  const imgUrl = imgVal ? resolvePublicBotImageUrl(prod, imgVal, 0) : "";

  try {
    if (platform === "whatsapp") {
      if (!phone) return res.status(400).json({ ok: false, error: "Phone required" });
      if (imgUrl) await sendWhatsAppBotMedia(phone, "image", imgUrl, `${prod.brand || ""} ${prod.name || ""}`.trim());
      const r = await sendWhatsAppBotMessage(phone, text, { by: "admin", forceTest: true });
      return res.json(r);
    } else {
      const thread = readJson(SOCIAL_CHATS_FILE, []).find(c => c.id === id);
      if (!thread) return res.status(404).json({ ok: false, error: "Chat not found" });
      if (imgUrl) await sendMetaSocialMedia(thread.platform, thread.senderId, "image", imgUrl);
      const r = await sendMetaSocialMessage(thread.platform, thread.senderId, text, { name: thread.name, by: "admin" });
      return res.json(r);
    }
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.post("/api/whatsapp/test", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const { phone, message } = req.body || {};
  const msg = String(message || "").trim() || "Assalamu Alaikum! Aureva Skincare WhatsApp AI Bot সঠিকভাবে কানেক্ট হয়েছে ✅";
  const result = await sendWhatsAppBotMessage(phone, msg, { by: "admin", forceTest: true });
  res.json(result);
});


// ============================================================
// FACEBOOK MESSENGER, INSTAGRAM DM & COMMENT AUTO-REPLY BOT
// ============================================================
function logSocialMessage(platform, senderId, name, msgObj) {
  const id = `${platform}_${String(senderId || "").trim()}`;
  if (!senderId) return null;
  const chats = readJson(SOCIAL_CHATS_FILE, []);
  let idx = chats.findIndex(c => c.id === id);
  if (idx === -1) {
    chats.unshift({ id, platform, senderId: String(senderId), name: name || senderId, aiPaused: false, lastAt: new Date().toISOString(), messages: [] });
    idx = 0;
  }
  const thread = chats[idx];
  if (name && name !== senderId) thread.name = name;
  const nowIso = new Date().toISOString();
  thread.lastAt = nowIso;
  if (msgObj && msgObj.dir === "in") {
    thread.lastCustomerAt = nowIso;
    thread.autoFollowupSent = false;
  }
  thread.messages.push({ ...msgObj, at: nowIso });
  if (thread.messages.length > 50) thread.messages = thread.messages.slice(-50);
  chats.splice(idx, 1);
  chats.unshift(thread);
  if (chats.length > 200) chats.length = 200;
  writeJson(SOCIAL_CHATS_FILE, chats);
  return thread;
}

function logSocialComment(entry) {
  const logs = readJson(SOCIAL_COMMENTS_FILE, []);
  logs.unshift({ ...entry, at: new Date().toISOString() });
  if (logs.length > 100) logs.length = 100;
  writeJson(SOCIAL_COMMENTS_FILE, logs);
}

const SOCIAL_NAME_FAIL_CACHE = new Map(); // key -> timestampMs

async function fetchMetaSenderName(platform, senderId, token) {
  if (!senderId || !token) return "";
  const cacheKey = `${platform}_${senderId}`;
  const lastFail = SOCIAL_NAME_FAIL_CACHE.get(cacheKey) || 0;
  if (lastFail && Date.now() - lastFail < 10 * 60 * 1000) return "";

  const s = getSettings();
  const pageId = String(s.FB_PAGE_ID || "").trim();
  const igId = String(s.IG_ACCOUNT_ID || "").trim();

  // 1. Direct User Profile API (first_name, last_name, name)
  try {
    const fields = platform === "instagram" ? "name,username" : "first_name,last_name,name";
    const r = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(senderId)}?fields=${fields}&access_token=${encodeURIComponent(token)}`);
    if (r.ok) {
      const d = await r.json();
      const fullName = String(d.name || [d.first_name, d.last_name].filter(Boolean).join(" ") || (d.username ? `@${d.username}` : "")).trim();
      if (fullName && !isNumericIdStr(fullName)) return fullName;
    }
  } catch {}

  // 2. Fallback: Page/IG Conversations API (returns real participant name even without Business Asset User Profile Access)
  try {
    const edge = platform === "instagram" ? "me" : (pageId || "me");
    const platParam = platform === "instagram" ? "instagram" : "messenger";
    const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(edge)}/conversations?platform=${platParam}&user_id=${encodeURIComponent(senderId)}&fields=participants&access_token=${encodeURIComponent(token)}`;
    const r2 = await fetch(url);
    if (r2.ok) {
      const j2 = await r2.json();
      const parts = j2?.data?.[0]?.participants?.data || [];
      const selfId = platform === "instagram" ? igId : pageId;
      const other = parts.find(p => String(p.id || "") === String(senderId))
        || parts.find(p => p.id && (!selfId || String(p.id) !== selfId));
      const pName = String(other?.name || (other?.username ? `@${other.username}` : "")).trim();
      if (pName && !isNumericIdStr(pName)) return pName;
    }
  } catch {}

  SOCIAL_NAME_FAIL_CACHE.set(cacheKey, Date.now());
  return "";
}

async function sendMetaSocialMessage(platform, recipientId, text, meta = {}) {
  const s = getSettings();
  const token = platform === "instagram"
    ? String(s.IG_ACCESS_TOKEN || s.FB_PAGE_TOKEN || "").trim()
    : String(s.FB_PAGE_TOKEN || "").trim();
  if (!token) {
    logSocialMessage(platform, recipientId, meta.name || "", { dir: "out", by: meta.by || "bot", text, ok: false, error: "Page/IG Access Token missing" });
    return { ok: false, error: "Page/IG Access Token missing" };
  }
  let ok = false;
  let err = "";
  try {
    const r = await fetch(`https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ recipient: { id: String(recipientId) }, message: { text } })
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok && (d.message_id || d.recipient_id)) ok = true;
    else err = d.error?.message || `HTTP ${r.status}`;
  } catch (e) {
    err = e.message || "Send failed";
  }
  logSocialMessage(platform, recipientId, meta.name || "", { dir: "out", by: meta.by || "bot", text, ok, error: err || undefined });
  return { ok, error: err };
}

async function replyToMetaComment(platform, commentId, text) {
  const s = getSettings();
  const token = platform === "instagram"
    ? String(s.IG_ACCESS_TOKEN || s.FB_PAGE_TOKEN || "").trim()
    : String(s.FB_PAGE_TOKEN || "").trim();
  if (!token || !commentId) return { ok: false, error: "Token or commentId missing" };
  const endpoint = platform === "instagram"
    ? `https://graph.facebook.com/v21.0/${encodeURIComponent(commentId)}/replies`
    : `https://graph.facebook.com/v21.0/${encodeURIComponent(commentId)}/comments`;
  try {
    const r = await fetch(`${endpoint}?access_token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text })
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.id) return { ok: true, id: d.id };
    return { ok: false, error: d.error?.message || `HTTP ${r.status}` };
  } catch (e) {
    return { ok: false, error: e.message || "Comment reply failed" };
  }
}

async function sendCommentPrivateReply(platform, commentId, text) {
  const s = getSettings();
  const token = platform === "instagram"
    ? String(s.IG_ACCESS_TOKEN || s.FB_PAGE_TOKEN || "").trim()
    : String(s.FB_PAGE_TOKEN || "").trim();
  if (!token || !commentId) return { ok: false };
  try {
    const r = await fetch(`https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ recipient: { comment_id: String(commentId) }, message: { text } })
    });
    const d = await r.json().catch(() => ({}));
    return { ok: Boolean(r.ok && (d.message_id || d.recipient_id)), error: d.error?.message };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// Meta Social Webhook Verification (Messenger + Instagram + Comments)
app.get("/api/meta-social/webhook", (req, res) => {
  const s = getSettings();
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  const expected = String(s.META_SOCIAL_VERIFY_TOKEN || s.WA_META_VERIFY_TOKEN || "aureva-wa-verify-2026").trim();
  if (mode === "subscribe" && token === expected) {
    return res.status(200).send(String(challenge || ""));
  }
  res.status(403).end();
});

// Incoming Meta Social Webhook (Facebook Messenger, Instagram DM, FB/IG Comments)
app.post("/api/meta-social/webhook", async (req, res) => {
  res.status(200).json({ ok: true });
  try {
    const body = req.body || {};
    const s = getSettings();
    const obj = String(body.object || "").toLowerCase();
    if (obj !== "page" && obj !== "instagram") return;

    const platform = obj === "instagram" ? "instagram" : "messenger";
    const dmEnabled = platform === "instagram"
      ? String(s.IG_BOT_ENABLED || "").toLowerCase() === "true"
      : String(s.FB_BOT_ENABLED || "").toLowerCase() === "true";
    const commentEnabled = platform === "instagram"
      ? String(s.IG_COMMENT_BOT_ENABLED || "").toLowerCase() === "true"
      : String(s.FB_COMMENT_BOT_ENABLED || "").toLowerCase() === "true";
    const token = platform === "instagram"
      ? String(s.IG_ACCESS_TOKEN || s.FB_PAGE_TOKEN || "").trim()
      : String(s.FB_PAGE_TOKEN || "").trim();
    const customWelcome = String(s.WA_WELCOME_TEMPLATE || "").trim();

    for (const entry of (body.entry || [])) {
      // 1. Direct Messages (Messenger / Instagram DM)
      for (const m of (entry.messaging || [])) {
        if (m.message?.is_echo || m.delivery || m.read) continue;
        const senderId = m.sender?.id;
        const text = String(m.message?.text || m.postback?.title || "").trim();
        const hasAttachment = Array.isArray(m.message?.attachments) && m.message.attachments.length > 0;
        if (!senderId || (!text && !hasAttachment)) continue;
        if (platform === "messenger" && String(s.FB_PAGE_ID || "").trim() === String(senderId)) continue;
        if (platform === "instagram" && String(s.IG_ACCOUNT_ID || "").trim() === String(senderId)) continue;
        if (isDuplicateWebhookId(m.message?.mid || `${platform}_${senderId}_${m.timestamp || ""}`)) continue;

        const attList = hasAttachment
          ? m.message.attachments.filter(a => a && a.payload?.url).map(a => ({
              mediaType: String(a.type || "file").toLowerCase(),
              mediaUrl: String(a.payload.url),
              fileName: String(a.payload?.title || "")
            }))
          : [];

        await enqueueThreadTask(`soc:${platform}_${senderId}`, async () => {
          const existing = readJson(SOCIAL_CHATS_FILE, []).find(c => c.id === `${platform}_${senderId}`);
          const rawExistingName = (existing && existing.name !== senderId && !isNumericIdStr(existing.name)) ? existing.name : "";
          const senderName = rawExistingName || (await fetchMetaSenderName(platform, senderId, token));
          const safeSocName = (!isNumericIdStr(senderName) && senderName !== senderId) ? senderName : "";
          let thread = null;
          if (attList.length > 0) {
            for (let ai = 0; ai < attList.length; ai++) {
              const am = attList[ai];
              const aTxt = (ai === 0 && text) ? text : `[Customer sent ${am.mediaType}]`;
              thread = logSocialMessage(platform, senderId, safeSocName, { dir: "in", by: "customer", text: aTxt, ...am });
            }
          } else {
            const socLogTxt = text || "[Customer sent photo/voice/attachment]";
            thread = logSocialMessage(platform, senderId, safeSocName, { dir: "in", by: "customer", text: socLogTxt });
          }
          if (!dmEnabled || thread?.aiPaused) return;

          if (needsHumanHandoff(text)) {
            const socAllH = readJson(SOCIAL_CHATS_FILE, []);
            const tiH = socAllH.findIndex(c => c.id === `${platform}_${senderId}`);
            if (tiH !== -1) { socAllH[tiH].aiPaused = true; writeJson(SOCIAL_CHATS_FILE, socAllH); }
            const handoffMsg = "আপনার বিষয়টি আমাদের সাপোর্ট টিমের কাছে পাঠানো হয়েছে। কিছুক্ষণের মধ্যেই আমাদের একজন প্রতিনিধি সরাসরি আপনার সাথে যোগাযোগ করবেন 🌸";
            await sendMetaSocialMessage(platform, senderId, handoffMsg, { name: safeSocName, by: "bot" });
            return;
          }

          const hasSocVision = hasAttachment && attList.length > 0 && /^(image|sticker|audio|voice)$/i.test(String(attList[0].mediaType || ""));
          if (hasAttachment && (!text || hasSocVision)) {
            let visionReply = "";
            const mediaQueueM = [];
            if (hasSocVision) {
              const inlineData = await fetchIncomingMediaAsInlineData(attList[0]);
              if (inlineData) {
                const socCutoffM = Date.now() - 72 * 3600 * 1000;
                const priorSocM = (thread?.messages || []).filter(x => !x.at || new Date(x.at).getTime() >= socCutoffM).slice(-10).map(x => `${x.dir === "in" ? "Customer" : "Aureva"}: ${x.text}`).join("\n");
                const hint = text || (inlineData.kind === "audio" ? "[Customer sent a voice message]" : "[Customer sent a product or skincare photo]");
                visionReply = processBotOrderTag(platform, await generateUnifiedAiReply(platform, senderId, hint, safeSocName, priorSocM, false, inlineData), "", safeSocName, mediaQueueM, thread, text);
              }
            }
            if (visionReply || !text) {
              const mediaReply = visionReply || "আপনার পাঠানো ছবি/ভয়েসটি আমরা পেয়েছি! দয়া করে প্রোডাক্টের নাম বা আপনার প্রশ্নটি একটু টেক্সটে লিখলে আমি সাথে সাথে সাহায্য করতে পারবো।";
              await sendMetaSocialMessage(platform, senderId, mediaReply, { name: safeSocName, by: "ai" });
              for (const mr of mediaQueueM) { await dispatchBotProductMedia(platform, senderId, mr); }
              return;
            }
          }

          const allSocMsgs = thread?.messages || [];
          const priorSocMsgs = (allSocMsgs.length && allSocMsgs[allSocMsgs.length - 1]?.dir === "in" && String(allSocMsgs[allSocMsgs.length - 1]?.text || "").trim() === String(text || "").trim())
            ? allSocMsgs.slice(0, -1)
            : allSocMsgs;
          const socCutoff = Date.now() - 72 * 3600 * 1000;
          const recentSocMsgs = priorSocMsgs.filter(x => !x.at || new Date(x.at).getTime() >= socCutoff);
          const history = recentSocMsgs.slice(-16).map(x => `${x.dir === "in" ? "Customer" : "Aureva"}: ${x.text}`).join("\n");
          const isSalamGreeting = /^(assalam[a-z\s]*|salam|আসসালাম[\u0980-\u09FF\s]*|সালাম)[!?.।\s]*$/i.test(text);
          const hasPriorBotMsg = allSocMsgs.some(x => x.dir === "out");
          const isFirstMsg = !hasPriorBotMsg;
          let replyText = "";
          const mediaQueue = [];
          replyText = processBotOrderTag(platform, await generateUnifiedAiReply(platform, senderId, text, safeSocName, history, false), "", safeSocName, mediaQueue, thread, text);
          if (thread && thread.name && !isNumericIdStr(thread.name) && thread.name !== senderId) {
            // persist updated customer name from order if resolved
            const socAll = readJson(SOCIAL_CHATS_FILE, []);
            const ti = socAll.findIndex(c => c.id === thread.id);
            if (ti !== -1 && (isNumericIdStr(socAll[ti].name) || socAll[ti].name === senderId)) {
              socAll[ti].name = thread.name;
              writeJson(SOCIAL_CHATS_FILE, socAll);
            }
          }
          if (replyText && isFirstMsg && customWelcome) {
            replyText = replyText.replace(/^(আসসালামু\s*আলাইকুম[,!।\s]*(স্যার\/ম্যাডাম|স্যার|ম্যাডাম)?[,!।\s]*|ass?alamu\s*alaikum[,!\s]*(sir\/madam|sir|madam)?[,!\s]*)/i, "").trim();
            replyText = customWelcome.replace(/\{name\}/g, safeSocName || "") + (replyText ? "\n\n" + replyText : "");
          }
          if (!replyText) {
            if (hasPriorBotMsg) {
              replyText = "জি, বলুন! কীভাবে আপনাকে সাহায্য করতে পারি?";
            } else if (isSalamGreeting) {
              replyText = "ওয়ালাইকুম আসসালাম! বলুন, কীভাবে আপনাকে সাহায্য করতে পারি?";
            } else if (customWelcome) {
              replyText = customWelcome.replace(/\{name\}/g, safeSocName || "");
            } else {
              replyText = `আসসালামু আলাইকুম! Aureva Skincare থেকে বলছি। কীভাবে আপনাকে সাহায্য করতে পারি জানাবেন!`;
            }
          }
          if (mediaQueue.length === 0) {
            const autoMq = autoDetectBotMediaRequest(text, replyText, allSocMsgs);
            if (autoMq) {
              console.log(`[${platform} autoDetectBotMedia] Triggered ${autoMq.kind} for ${autoMq.id}`);
              mediaQueue.push(autoMq);
            }
          }
          await sendMetaSocialMessage(platform, senderId, replyText, { name: thread?.name || safeSocName, by: "ai" });
          for (const mq of mediaQueue) {
            await dispatchBotProductMedia(platform, senderId, mq);
          }
        });
      }

      // 2. Post Comments (Facebook Feed / Instagram Comments)
      for (const ch of (entry.changes || [])) {
        if (!commentEnabled) continue;
        if (platform === "messenger" && ch.field === "feed") {
          const v = ch.value || {};
          if (v.item !== "comment" || v.verb !== "add" || !v.comment_id || !v.message) continue;
          if (isDuplicateWebhookId(`fb_cmt_${v.comment_id}`)) continue;
          if (String(v.from?.id || "") === String(s.FB_PAGE_ID || "").trim()) continue;
          const senderName = v.from?.name || "";
          let pubReply = await generateUnifiedAiReply("comment", v.comment_id, String(v.message), senderName, "", true);
          if (!pubReply) {
            pubReply = `ধন্যবাদ! আমাদের সব প্রোডাক্ট 100% Authentic। বিস্তারিত ও অর্ডারের জন্য ভিজিট করুন: https://www.aurevaskincarebd.com অথবা আমাদের ইনবক্স করুন।`;
          }
          const r1 = await replyToMetaComment("messenger", v.comment_id, pubReply);
          let dmOk = false;
          if (String(s.SOCIAL_COMMENT_PRIVATE_DM || "").toLowerCase() === "true") {
            const cleanDmBody = String(pubReply || "").replace(/(?:অথবা\s*)?(?:আমাদের\s*)?(?:ইনবক্স\s*করুন|inbox\s*(?:us|করুন))[!।.\s]*/gi, "").trim();
            const fbDmText = cleanDmBody
              ? `আসসালামু আলাইকুম! আপনার কমেন্টের জন্য ধন্যবাদ।\n\n${cleanDmBody}\n\nআরও কিছু জানতে চাইলে এখানেই রিপ্লাই করুন 🌸`
              : `আসসালামু আলাইকুম! আপনার কমেন্টের জন্য ধন্যবাদ। আপনার স্কিনকেয়ার সংক্রান্ত যেকোনো তথ্যের জন্য এখানেই মেসেজ করতে পারেন: https://www.aurevaskincarebd.com`;
            const dmRes = await sendCommentPrivateReply("messenger", v.comment_id, fbDmText);
            dmOk = dmRes.ok;
            if (dmOk && v.from?.id) {
              logSocialMessage("messenger", String(v.from.id), senderName, { dir: "out", by: "ai", text: fbDmText, ok: true });
            }
          }
          logSocialComment({ platform: "facebook", commentId: v.comment_id, user: senderName, comment: String(v.message), reply: pubReply, ok: r1.ok, dmSent: dmOk, error: r1.error });
        } else if (platform === "instagram" && ch.field === "comments") {
          const v = ch.value || {};
          if (!v.id || !v.text) continue;
          if (isDuplicateWebhookId(`ig_cmt_${v.id}`)) continue;
          if (String(v.from?.id || "") === String(s.IG_ACCOUNT_ID || "").trim()) continue;
          const senderName = v.from?.username ? `@${v.from.username}` : "";
          let pubReply = await generateUnifiedAiReply("comment", v.id, String(v.text), senderName, "", true);
          if (!pubReply) {
            pubReply = `ধন্যবাদ! আমাদের সব প্রোডাক্ট 100% Authentic। বিস্তারিত দেখতে ও অর্ডার করতে ভিজিট করুন: https://www.aurevaskincarebd.com`;
          }
          const r1 = await replyToMetaComment("instagram", v.id, pubReply);
          let dmOk = false;
          if (String(s.SOCIAL_COMMENT_PRIVATE_DM || "").toLowerCase() === "true") {
            const cleanIgBody = String(pubReply || "").replace(/(?:অথবা\s*)?(?:আমাদের\s*)?(?:ইনবক্স\s*করুন|DM\s*(?:us|করুন)|inbox\s*(?:us|করুন))[!।.\s]*/gi, "").trim();
            const igDmText = cleanIgBody
              ? `আসসালামু আলাইকুম! আপনার কমেন্টের জন্য ধন্যবাদ।\n\n${cleanIgBody}\n\nআরও কিছু জানতে চাইলে এখানেই রিপ্লাই করুন 🌸`
              : `আসসালামু আলাইকুম! আপনার কমেন্টের জন্য ধন্যবাদ। প্রোডাক্ট সম্পর্কে জানতে এখানেই রিপ্লাই করুন 🌸`;
            const dmRes = await sendCommentPrivateReply("instagram", v.id, igDmText);
            dmOk = dmRes.ok;
            if (dmOk && v.from?.id) {
              logSocialMessage("instagram", String(v.from.id), senderName, { dir: "out", by: "ai", text: igDmText, ok: true });
            }
          }
          logSocialComment({ platform: "instagram", commentId: v.id, user: senderName, comment: String(v.text), reply: pubReply, ok: r1.ok, dmSent: dmOk, error: r1.error });
        }
      }
    }
  } catch (err) {
    console.error("Meta social webhook error:", err);
  }
});

// Admin Messenger & Instagram Inbox Endpoints
app.get("/api/social/chats", async (req, res) => {
  const s = getSettings();
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (s.ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const chats = readJson(SOCIAL_CHATS_FILE, []);
  const needName = chats.filter(c => c && c.senderId && (!c.name || isNumericIdStr(c.name) || c.name === c.senderId)).slice(0, 10);
  if (needName.length > 0) {
    let changed = false;
    await Promise.all(needName.map(async (c) => {
      const tok = c.platform === "instagram"
        ? String(s.IG_ACCESS_TOKEN || s.FB_PAGE_TOKEN || "").trim()
        : String(s.FB_PAGE_TOKEN || "").trim();
      if (!tok) return;
      const real = await fetchMetaSenderName(c.platform, c.senderId, tok);
      if (real && !isNumericIdStr(real) && real !== c.senderId) {
        c.name = real;
        changed = true;
      }
    }));
    if (changed) writeJson(SOCIAL_CHATS_FILE, chats);
  }
  res.json({
    chats,
    comments: readJson(SOCIAL_COMMENTS_FILE, [])
  });
});

app.post("/api/social/send", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const { id, text } = req.body || {};
  if (!id || !text) return res.status(400).json({ ok: false, error: "Thread ID and text required" });
  const chats = readJson(SOCIAL_CHATS_FILE, []);
  const thread = chats.find(c => c.id === id);
  if (!thread) return res.status(404).json({ ok: false, error: "Chat not found" });
  const result = await sendMetaSocialMessage(thread.platform, thread.senderId, text, { name: thread.name, by: "admin" });
  res.json(result);
});

app.post("/api/social/toggle-ai", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const { id } = req.body || {};
  const chats = readJson(SOCIAL_CHATS_FILE, []);
  const thread = chats.find(c => c.id === id);
  if (!thread) return res.status(404).json({ ok: false, error: "Chat not found" });
  thread.aiPaused = !thread.aiPaused;
  writeJson(SOCIAL_CHATS_FILE, chats);
  res.json({ ok: true, aiPaused: thread.aiPaused });
});

// ============================================================
// UNIFIED AUTO-SCHEDULE AI FOLLOW-UP & SOCIAL BOT TIMER SYSTEM
// ============================================================
let lastAutoFollowupReport = {
  lastRunAt: null,
  cartsSent: 0,
  ordersSent: 0,
  waLeadsSent: 0,
  waBuyersSent: 0,
  socialLeadsSent: 0,
  socialBuyersSent: 0,
  errors: []
};

async function generateAiFollowupMessage({ scenario, customerName, itemsText, totalPrice, platformLabel, chatSnippet, fallbackText }) {
  const s = getSettings();
  const useAi = String(s.AUTO_FOLLOWUP_USE_AI ?? "true").toLowerCase() !== "false";
  const apiKey = String(s.GEMINI_API_KEY || process.env.GEMINI_API_KEY || "").trim();
  if (!useAi || !apiKey) return fallbackText;

  const rawName = String(customerName || "").trim();
  const safeName = (rawName && !/^\d{6,}$/.test(rawName) && rawName.toLowerCase() !== "customer") ? rawName : "";
  const firstName = safeName ? safeName.split(/\s+/)[0] : "";
  const scenarioDesc = {
    abandoned_cart: `Customer added skincare products to their Aureva website cart (${itemsText || "skincare items"}, total ৳${totalPrice || ""}) but did not complete checkout.`,
    delivered_order: `Customer previously ordered (${itemsText || "skincare items"}) from Aureva Skincare and it has been delivered. Check in warmly on how their skin routine is going and gently offer a refill or free routine advice.`,
    social_lead_no_order: `Customer messaged us on ${platformLabel || "Social"} earlier, asked questions, but has NOT placed an order yet. Follow up warmly based on their chat context and invite them to ask anything or confirm their order.`,
    social_buyer_ordered: `Customer chatted on ${platformLabel || "Social"} and placed an order. Send a warm thank-you / delivery & routine check-in message.`
  }[scenario] || "Send a warm skincare follow-up message.";

  const prompt = `You are Aureva Skincare BD's friendly, respectful skincare advisor.
Write ONE short, natural follow-up message (2-3 sentences max, friendly Bengali + English mix, starting with "Assalamu Alaikum ${firstName}!" or "আসসালামু আলাইকুম ${firstName}!").
Never invent fake discounts or fake product names. Keep it warm, helpful, and concise. Include https://www.aurevaskincarebd.com only if helpful for ordering.

SCENARIO: ${scenarioDesc}
${chatSnippet ? "RECENT CHAT CONTEXT:\n" + chatSnippet : ""}

Reply with ONLY the final message text (no quotes, no markdown labels):`;

  const models = ["gemini-2.5-flash", "gemini-2.0-flash"];
  for (const model of models) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 14000);
      const genCfg = { temperature: 0.35, topP: 0.85, maxOutputTokens: 320 };
      if (/gemini-2\.5/i.test(model)) genCfg.thinkingConfig = { thinkingBudget: 0 };
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: genCfg })
      });
      clearTimeout(t);
      if (r.ok) {
        const j = await r.json();
        const parts = j.candidates?.[0]?.content?.parts || [];
        const txt = parts.filter(p => !p.thought && typeof p.text === "string").map(p => p.text).join("").trim();
        if (txt) {
          return txt
            .replace(/^(নমস্কার|নমস্তে|আদাব)[,!।\s]*/gi, "আসসালামু আলাইকুম! ")
            .replace(/^(nomoskar|namaskar|namaste|adaab|adab)[,!\s]*/gi, "Assalamu Alaikum! ");
        }
      }
    } catch {}
  }
  return fallbackText;
}

async function sendAutoFollowupEmail(toEmail, subject, bodyText, orderRef) {
  const s = getSettings();
  const resendKey = String(s.RESEND_API_KEY || "").trim();
  const fromEmail = String(s.FOLLOWUP_EMAIL || "").trim();
  if (!resendKey || !toEmail) return { ok: false, skipped: true };
  const sender = fromEmail ? `Aureva Skincare <${fromEmail}>` : "Aureva Skincare <onboarding@resend.dev>";
  try {
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Authorization": `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: sender,
        reply_to: fromEmail || undefined,
        to: [toEmail],
        subject: subject || "Aureva Skincare Update",
        text: bodyText
      })
    });
    if (resp.ok) {
      if (orderRef) logOrderFollowup(orderRef, "Auto-Email");
      return { ok: true };
    }
    const j = await resp.json().catch(() => ({}));
    return { ok: false, error: j?.message || `HTTP ${resp.status}` };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

async function sendAutoFollowupWhatsApp(toPhone, text, name, templateName) {
  const s = getSettings();
  const waNum = formatBdWaPhone(toPhone);
  if (!waNum) return { ok: false, skipped: true };
  const provider = String(s.WA_BOT_PROVIDER || "meta").toLowerCase();
  const webhookUrl = String(s.WHATSAPP_WEBHOOK_URL || "").trim();

  if (provider === "greenapi" && String(s.WA_BOT_ENABLED || "").toLowerCase() === "true") {
    return await sendWhatsAppBotMessage(waNum, text, { name, by: "bot" });
  }
  if (webhookUrl) {
    try {
      const r = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: waNum, phone: waNum, message: text, name: name || "" })
      });
      if (r.ok) {
        logWaMessage(waNum, name || "", { dir: "out", by: "bot", text, ok: true });
        return { ok: true };
      }
      return { ok: false, error: `Webhook HTTP ${r.status}` };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  const phoneId = String(s.WA_META_PHONE_ID || s.WHATSAPP_PHONE_ID || "").trim();
  const token = String(s.WA_META_TOKEN || s.WHATSAPP_TOKEN || "").trim();
  if (!phoneId || !token) return { ok: false, skipped: true, error: "WhatsApp credentials missing" };

  try {
    const r = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`, {
      method: "POST",
      headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: waNum, type: "text", text: { body: text } })
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.messages) {
      logWaMessage(waNum, name || "", { dir: "out", by: "bot", text, ok: true });
      return { ok: true };
    }
    const detail = d.error?.error_data?.details || d.error?.message || `HTTP ${r.status}`;
    if (templateName && /131047|24|re-engagement|window/i.test(String(d.error?.code || "") + " " + detail)) {
      const r2 = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: waNum,
          type: "template",
          template: { name: templateName, language: { code: "en_US" } }
        })
      });
      const d2 = await r2.json().catch(() => ({}));
      if (r2.ok && d2.messages) {
        logWaMessage(waNum, name || "", { dir: "out", by: "bot", text: `[Template: ${templateName}]`, ok: true });
        return { ok: true, usedTemplate: true };
      }
    }
    return { ok: false, error: detail };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

function getLastCustomerTimestamp(thread) {
  if (thread.lastCustomerAt) return new Date(thread.lastCustomerAt).getTime();
  const msgs = Array.isArray(thread.messages) ? thread.messages : [];
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i].dir === "in" && msgs[i].at) return new Date(msgs[i].at).getTime();
  }
  return new Date(thread.lastAt || 0).getTime();
}

function isNumericIdStr(val) {
  return /^\d{6,}$/.test(String(val || "").trim());
}

function extractPhoneNumbersFromMessages(messages) {
  const set = new Set();
  if (!Array.isArray(messages)) return [];
  const joined = messages.filter(m => m.dir === "in").map(m => m.text || "").join(" ");
  const matches = joined.match(/(?:\+?88)?01\d{3}[\s-]?\d{6}/g) || [];
  for (const raw of matches) {
    const norm = formatBdWaPhone(raw.replace(/[\s-]+/g, ""));
    if (norm) set.add(norm);
  }
  return [...set];
}

function getCleanCustomerDisplayName(thread, orders) {
  const raw = String(thread?.name || "").trim();
  if (raw && !isNumericIdStr(raw) && raw !== String(thread?.senderId || "").trim() && raw.toLowerCase() !== "customer") {
    return raw;
  }
  const phones = new Set();
  const tp = formatBdWaPhone(thread?.phone || "");
  if (tp) phones.add(tp);
  for (const p of extractPhoneNumbersFromMessages(thread?.messages)) phones.add(p);
  if (phones.size && Array.isArray(orders)) {
    const matched = orders.find(o => phones.has(formatBdWaPhone(o.phone)) && String(o.name || "").trim() && !isNumericIdStr(o.name) && String(o.name).trim().toLowerCase() !== "customer");
    if (matched) return String(matched.name).trim();
  }
  return "";
}

function threadHasRecentOrder(orders, phone, name, messages, sinceMs) {
  if (Array.isArray(messages)) {
    const hasBotOrderConfirm = messages.some(m =>
      m.dir === "out" && /(#BOT-\d+|অর্ডার নং\s*[:：]|অর্ডার কনফার্ম হয়েছে|অর্ডার কনফার্ম হয়েছে|order has been confirmed)/i.test(String(m.text || ""))
    );
    if (hasBotOrderConfirm) return true;
  }
  const phones = new Set();
  const normPhone = formatBdWaPhone(phone);
  if (normPhone) phones.add(normPhone);
  for (const p of extractPhoneNumbersFromMessages(messages)) phones.add(p);
  const cleanName = (!isNumericIdStr(name) ? String(name || "").trim().toLowerCase() : "");
  return orders.some(o => {
    const oTime = new Date(o.createdAt || 0).getTime();
    if (sinceMs && oTime < sinceMs - 48 * 3600 * 1000) return false;
    if (phones.size && phones.has(formatBdWaPhone(o.phone))) return true;
    if (cleanName && cleanName.length >= 4 && String(o.name || "").trim().toLowerCase() === cleanName) return true;
    return false;
  });
}

async function runAutoFollowupScheduler(forceManual = false) {
  const s = getSettings();
  const enabled = String(s.AUTO_FOLLOWUP_ENABLED || "").toLowerCase() === "true";
  const legacyWaCart = String(s.WA_AUTO_CART_FOLLOWUP || "").toLowerCase() === "true";
  if (!forceManual && !enabled && !legacyWaCart) return lastAutoFollowupReport;

  const report = {
    lastRunAt: new Date().toISOString(),
    cartsSent: 0,
    ordersSent: 0,
    waLeadsSent: 0,
    waBuyersSent: 0,
    socialLeadsSent: 0,
    socialBuyersSent: 0,
    errors: []
  };

  const now = Date.now();
  const cartDelayMins = Math.max(5, Number(s.AUTO_CART_DELAY_MINS || 60));
  const orderDelayDays = Number(s.AUTO_ORDER_FOLLOWUP_DAYS ?? 15);
  const socialLeadHours = Math.max(0.5, Number(s.AUTO_SOCIAL_LEAD_HOURS || 4));
  const socialOrderHours = Math.max(1, Number(s.AUTO_SOCIAL_ORDER_HOURS || 12));
  const waTplName = String(s.AUTO_WA_TEMPLATE_NAME || "").trim();
  const orders = readJson(ORDERS_FILE, []);

  // 1. Website Abandoned Carts (WhatsApp + Email)
  try {
    const ab = readJson(ABANDONED_FILE, []);
    let abChanged = false;
    for (const item of ab) {
      if (item.autoFollowupSent || item.waFollowupSent) continue;
      if (!item.phone && !item.email) continue;
      const ageMs = now - new Date(item.updatedAt || item.createdAt || now).getTime();
      if (ageMs < cartDelayMins * 60 * 1000) continue;
      const orderedRecently = orders.some(o =>
        ((item.phone && formatBdWaPhone(o.phone) === formatBdWaPhone(item.phone)) ||
         (item.email && String(o.email || "").toLowerCase() === String(item.email).toLowerCase())) &&
        new Date(o.createdAt).getTime() > new Date(item.createdAt || 0).getTime()
      );
      if (orderedRecently) { item.autoFollowupSent = true; item.waFollowupSent = true; abChanged = true; continue; }

      const itemsTxt = Array.isArray(item.items) ? item.items.map(i => `${i.name} (${i.qty || 1}x)`).join(", ") : "স্কিনকেয়ার প্রোডাক্ট";
      const fallbackTpl = String(s.WA_CART_TEMPLATE || "").trim() || "Assalamu Alaikum {name}! আপনার Aureva ব্যাগে {items} রাখা আছে। অর্ডারটি কনফার্ম করতে চাইলে আমাদের এখানে রিপ্লাই দিন বা সাইট থেকে অর্ডার সম্পন্ন করুন: https://www.aurevaskincarebd.com";
      const fallbackMsg = fallbackTpl.replace(/\{name\}/g, item.name || "").replace(/\{items\}/g, itemsTxt);
      const msg = await generateAiFollowupMessage({
        scenario: "abandoned_cart",
        customerName: item.name,
        itemsText: itemsTxt,
        totalPrice: item.subtotal || "",
        platformLabel: "Website Cart",
        fallbackText: fallbackMsg
      });

      let sentAny = false;
      if (item.phone) {
        const wr = await sendAutoFollowupWhatsApp(item.phone, msg, item.name, waTplName);
        if (wr.ok) sentAny = true;
        else if (!wr.skipped && wr.error) report.errors.push(`Cart WA (${item.phone}): ${wr.error}`);
      }
      if (item.email) {
        const er = await sendAutoFollowupEmail(item.email, "Your Aureva Skincare Bag is Waiting", msg, null);
        if (er.ok) sentAny = true;
      }
      if (sentAny) {
        item.autoFollowupSent = true;
        item.waFollowupSent = true;
        item.autoFollowupAt = new Date().toISOString();
        abChanged = true;
        report.cartsSent++;
      }
    }
    if (abChanged) {
      const abMap = new Map(ab.map(x => [String(x.id || x.phone || x.email || ""), x]));
      const latestAb = readJson(ABANDONED_FILE, []).map(x => {
        const u = abMap.get(String(x.id || x.phone || x.email || ""));
        return u && (u.autoFollowupSent || u.waFollowupSent) ? { ...x, autoFollowupSent: u.autoFollowupSent, waFollowupSent: u.waFollowupSent, autoFollowupAt: u.autoFollowupAt || x.autoFollowupAt } : x;
      });
      writeJson(ABANDONED_FILE, latestAb);
    }
  } catch (e) { report.errors.push(`Carts: ${e.message}`); }

  // Only run post-purchase & social bot timers when unified AUTO_FOLLOWUP_ENABLED is true (or manual test)
  if (enabled || forceManual) {
    // 2. Delivered Website Orders (Post-Purchase Check-in via Email & WhatsApp/Template)
    if (orderDelayDays > 0) {
      try {
        const ordersList = readJson(ORDERS_FILE, []);
        let ordChanged = false;
        for (const o of ordersList) {
          if (o.autoOrderFollowupSent || o.remindedAt) continue;
          if (!isOrderDelivered(o)) continue;
          const ageDays = (now - new Date(o.deliveredAt || o.updatedAt || o.createdAt || now).getTime()) / (24 * 3600 * 1000);
          if (ageDays < orderDelayDays) continue;

          const itemsTxt = Array.isArray(o.items) ? o.items.map(i => `${i.name} (${i.qty || 1}x)`).join(", ") : "স্কিনকেয়ার প্রোডাক্ট";
          const fallbackMsg = `Assalamu Alaikum${o.name ? " " + String(o.name).trim().split(" ")[0] : ""}! Hope you are loving your ${itemsTxt} from Aureva Skincare. Let us know if you'd like a refill or a free routine check on https://www.aurevaskincarebd.com!`;
          const msg = await generateAiFollowupMessage({
            scenario: "delivered_order",
            customerName: o.name,
            itemsText: itemsTxt,
            totalPrice: o.total || "",
            platformLabel: "Website Order",
            fallbackText: fallbackMsg
          });

          let sentAny = false;
          if (o.email) {
            const er = await sendAutoFollowupEmail(o.email, "Checking in on your Aureva Skincare Routine", msg, o.orderRef);
            if (er.ok) sentAny = true;
          }
          if (o.phone && waTplName) {
            const wr = await sendAutoFollowupWhatsApp(o.phone, msg, o.name, waTplName);
            if (wr.ok) sentAny = true;
          }
          if (sentAny) {
            o.autoOrderFollowupSent = true;
            o.remindedAt = new Date().toISOString();
            ordChanged = true;
            report.ordersSent++;
          }
        }
        // 2b. Automated Review Request (6+ days after delivery)
        for (const o of ordersList) {
          if (o.reviewRequestSent) continue;
          if (!isOrderDelivered(o)) continue;
          const revAgeDays = (now - new Date(o.deliveredAt || o.updatedAt || o.createdAt || now).getTime()) / (24 * 3600 * 1000);
          if (revAgeDays < 6) continue;
          const firstItem = Array.isArray(o.items) && o.items[0] ? o.items[0].name : "স্কিনকেয়ার প্রোডাক্ট";
          const revMsg = `Assalamu Alaikum${o.name ? " " + String(o.name).trim().split(" ")[0] : ""}! Aureva Skincare থেকে আপনার ${firstItem} কেমন লাগছে? ওয়েবসাইটে ১টি ছোট রিভিউ দিলে আপনি সাথে সাথে পাচ্ছেন ১টি Loyalty Point (৳১ ডিসকাউন্ট)! লিংক: https://www.aurevaskincarebd.com`;
          let revSent = false;
          if (o.email) {
            const er = await sendAutoFollowupEmail(o.email, "Share your Aureva Skincare review (+1 Loyalty Point)", revMsg, o.orderRef);
            if (er.ok) revSent = true;
          }
          if (o.phone && waTplName) {
            const wr = await sendAutoFollowupWhatsApp(o.phone, revMsg, o.name, waTplName);
            if (wr.ok) revSent = true;
          }
          if (revSent) {
            o.reviewRequestSent = true;
            o.reviewRequestAt = new Date().toISOString();
            ordChanged = true;
          }
        }
        if (ordChanged) {
          const ordMap = new Map(ordersList.map(x => [String(x.orderRef || "").trim().toUpperCase(), x]));
          const latestOrd = readJson(ORDERS_FILE, []).map(x => {
            const u = ordMap.get(String(x.orderRef || "").trim().toUpperCase());
            return (u && (u.autoOrderFollowupSent || u.reviewRequestSent)) ? { ...x, autoOrderFollowupSent: u.autoOrderFollowupSent || x.autoOrderFollowupSent, remindedAt: u.remindedAt || x.remindedAt, reviewRequestSent: u.reviewRequestSent || x.reviewRequestSent, reviewRequestAt: u.reviewRequestAt || x.reviewRequestAt } : x;
          });
          writeJson(ORDERS_FILE, latestOrd);
        }
      } catch (e) { report.errors.push(`Orders: ${e.message}`); }
    }

    // 3. WhatsApp Bot Customers (Ordered & Non-Ordered Leads)
    try {
      const waChats = readJson(WA_CHATS_FILE, []);
      let waChanged = false;
      const provider = String(s.WA_BOT_PROVIDER || "meta").toLowerCase();
      for (const thread of waChats) {
        if (thread.aiPaused || thread.autoFollowupSent || !thread.phone) continue;
        const lastCustMs = getLastCustomerTimestamp(thread);
        if (!lastCustMs) continue;
        const ageHours = (now - lastCustMs) / (3600 * 1000);
        const withinMetaWindow = ageHours < 23.5;
        if (provider !== "greenapi" && !withinMetaWindow && !waTplName) continue;

        const displayName = getCleanCustomerDisplayName(thread, orders);
        if (displayName && (!thread.name || isNumericIdStr(thread.name))) thread.name = displayName;
        const hasOrdered = threadHasRecentOrder(orders, thread.phone, displayName || thread.name, thread.messages, lastCustMs);
        const targetHours = hasOrdered ? socialOrderHours : socialLeadHours;
        if (ageHours < targetHours) continue;

        const greetName = displayName || "";
        const snippet = (thread.messages || []).slice(-6).map(m => `${m.dir === "in" ? "Customer" : "Bot"}: ${m.text}`).join("\n");
        const fallbackMsg = hasOrdered
          ? `আসসালামু আলাইকুম${greetName ? " " + greetName : ""}! Aureva Skincare থেকে আপনার অর্ডারের জন্য ধন্যবাদ। ডেলিভারি বা স্কিনকেয়ার রুটিন নিয়ে কোনো প্রশ্ন থাকলে জানাবেন!`
          : `আসসালামু আলাইকুম${greetName ? " " + greetName : ""}! Aureva Skincare-এ মেসেজ করার জন্য ধন্যবাদ। আপনার পছন্দের প্রোডাক্ট বা স্কিনকেয়ার রুটিন নিয়ে আর কোনো সাহায্য লাগলে জানাবেন, আমরা অর্ডার কনফার্ম করতে সাহায্য করবো: https://www.aurevaskincarebd.com`;

        const msg = await generateAiFollowupMessage({
          scenario: hasOrdered ? "social_buyer_ordered" : "social_lead_no_order",
          customerName: displayName,
          platformLabel: "WhatsApp",
          chatSnippet: snippet,
          fallbackText: fallbackMsg
        });

        const wr = await sendAutoFollowupWhatsApp(thread.phone, msg, displayName || thread.name, waTplName);
        if (wr.ok) {
          thread.autoFollowupSent = true;
          thread.autoFollowupAt = new Date().toISOString();
          thread.autoFollowupType = hasOrdered ? "buyer" : "lead";
          waChanged = true;
          if (hasOrdered) report.waBuyersSent++;
          else report.waLeadsSent++;
        } else if (!wr.skipped && wr.error) {
          report.errors.push(`WA (${thread.phone}): ${wr.error}`);
        }
      }
      if (waChanged) {
        const waMap = new Map(waChats.map(x => [String(x.phone || ""), x]));
        const latestWa = readJson(WA_CHATS_FILE, []).map(x => {
          const u = waMap.get(String(x.phone || ""));
          return u && u.autoFollowupSent ? { ...x, autoFollowupSent: true, autoFollowupAt: u.autoFollowupAt, autoFollowupType: u.autoFollowupType } : x;
        });
        writeJson(WA_CHATS_FILE, latestWa);
      }
    } catch (e) { report.errors.push(`WA Chats: ${e.message}`); }

    // 4. Messenger & Instagram DM Customers (Ordered & Non-Ordered Leads within < 23.5h Meta window)
    try {
      const socialChats = readJson(SOCIAL_CHATS_FILE, []);
      let socChanged = false;
      for (const thread of socialChats) {
        if (thread.aiPaused || thread.autoFollowupSent || !thread.senderId) continue;
        const lastCustMs = getLastCustomerTimestamp(thread);
        if (!lastCustMs) continue;
        const ageHours = (now - lastCustMs) / (3600 * 1000);
        if (ageHours >= 23.5) continue; // Meta strict 24h window for Messenger/Instagram

        const displayName = getCleanCustomerDisplayName(thread, orders);
        if (displayName && (!thread.name || isNumericIdStr(thread.name) || thread.name === thread.senderId)) thread.name = displayName;
        const hasOrdered = threadHasRecentOrder(orders, "", displayName || thread.name, thread.messages, lastCustMs);
        const targetHours = hasOrdered ? socialOrderHours : socialLeadHours;
        if (ageHours < targetHours) continue;

        const greetName = displayName || "";
        const platLabel = thread.platform === "instagram" ? "Instagram DM" : "Facebook Messenger";
        const snippet = (thread.messages || []).slice(-6).map(m => `${m.dir === "in" ? "Customer" : "Bot"}: ${m.text}`).join("\n");
        const fallbackMsg = hasOrdered
          ? `আসসালামু আলাইকুম${greetName ? " " + greetName : ""}! Aureva Skincare থেকে আপনার অর্ডারের জন্য অনেক ধন্যবাদ। স্কিনকেয়ার রুটিন বা ডেলিভারি নিয়ে কোনো প্রশ্ন থাকলে আমাদের জানাতে পারেন!`
          : `আসসালামু আলাইকুম${greetName ? " " + greetName : ""}! Aureva Skincare-এ মেসেজ করার জন্য ধন্যবাদ। আপনার স্কিন টাইপ অনুযায়ী প্রোডাক্ট বেছে নিতে বা অর্ডার কনফার্ম করতে চাইলে এখানে রিপ্লাই দিন অথবা ভিজিট করুন: https://www.aurevaskincarebd.com`;

        const msg = await generateAiFollowupMessage({
          scenario: hasOrdered ? "social_buyer_ordered" : "social_lead_no_order",
          customerName: displayName,
          platformLabel: platLabel,
          chatSnippet: snippet,
          fallbackText: fallbackMsg
        });

        const sr = await sendMetaSocialMessage(thread.platform, thread.senderId, msg, { name: displayName || thread.name, by: "ai" });
        if (sr.ok) {
          thread.autoFollowupSent = true;
          thread.autoFollowupAt = new Date().toISOString();
          thread.autoFollowupType = hasOrdered ? "buyer" : "lead";
          socChanged = true;
          if (hasOrdered) report.socialBuyersSent++;
          else report.socialLeadsSent++;
        } else if (sr.error) {
          report.errors.push(`${platLabel} (${thread.name || thread.senderId}): ${sr.error}`);
        }
      }
      if (socChanged) {
        const socMap = new Map(socialChats.map(x => [String(x.id || ""), x]));
        const latestSoc = readJson(SOCIAL_CHATS_FILE, []).map(x => {
          const u = socMap.get(String(x.id || ""));
          return u && u.autoFollowupSent ? { ...x, autoFollowupSent: true, autoFollowupAt: u.autoFollowupAt, autoFollowupType: u.autoFollowupType } : x;
        });
        writeJson(SOCIAL_CHATS_FILE, latestSoc);
      }
    } catch (e) { report.errors.push(`Social Chats: ${e.message}`); }
  }

  lastAutoFollowupReport = report;
  return report;
}

app.get("/api/followups/auto-status", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  res.json({ ok: true, report: lastAutoFollowupReport });
});

app.post("/api/followups/run-auto", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const report = await runAutoFollowupScheduler(true);
  res.json({ ok: true, report });
});

// --- v1.0.258: Back-in-Stock Alerts & Daily Admin WhatsApp Summary ---
async function notifyRestockAlertsForProduct(prod) {
  if (!prod || !prod.id) return { sent: 0 };
  const alerts = readJson(RESTOCK_ALERTS_FILE, []);
  if (!Array.isArray(alerts) || !alerts.length) return { sent: 0 };
  const waiting = alerts.filter(a => a && !a.notified && String(a.productId) === String(prod.id));
  if (!waiting.length) return { sent: 0 };
  const link = `https://www.aurevaskincarebd.com/product/${encodeURIComponent(makeProductSlug(prod))}`;
  const reg = Number(prod.price) || 0;
  const off = Number(prod.offerPrice) || 0;
  const priceStr = (off > 0 && off < reg) ? `৳${off} (রেগুলার: ৳${reg})` : `৳${reg}`;
  const waTplName = String(getSettings().AUTO_WA_TEMPLATE_NAME || "").trim();
  let sent = 0;
  for (const a of waiting) {
    const msg = `Assalamu Alaikum${a.name ? " " + String(a.name).trim().split(" ")[0] : ""}! সুখবর 🌸 আপনার পছন্দের ${prod.brand ? prod.brand + " " : ""}${prod.name || ""} এখন আবার স্টকে চলে এসেছে! দাম: ${priceStr}। অর্ডার করতে ভিজিট করুন: ${link}`;
    let ok = false;
    if (a.phone) {
      const wr = await sendAutoFollowupWhatsApp(a.phone, msg, a.name || "", waTplName);
      if (wr && wr.ok) ok = true;
    }
    if (!ok && a.email) {
      const er = await sendAutoFollowupEmail(a.email, `Back in Stock: ${prod.name}`, msg, null);
      if (er && er.ok) ok = true;
    }
    if (ok) {
      a.notified = true;
      a.notifiedAt = new Date().toISOString();
      sent++;
    }
  }
  writeJson(RESTOCK_ALERTS_FILE, alerts);
  return { sent };
}

app.post("/api/restock-alerts", (req, res) => {
  const { productId, phone, email, name } = req.body || {};
  if (!productId || (!phone && !email)) return res.status(400).json({ ok: false, error: "productId and phone or email required" });
  const prod = getProducts().find(p => p.id === productId);
  if (!prod) return res.status(404).json({ ok: false, error: "Product not found" });
  const alerts = readJson(RESTOCK_ALERTS_FILE, []);
  const normPh = formatBdWaPhone(phone);
  const cleanEmail = String(email || "").trim().toLowerCase();
  const exists = alerts.find(a => !a.notified && String(a.productId) === String(productId) && ((normPh && formatBdWaPhone(a.phone) === normPh) || (cleanEmail && String(a.email || "").toLowerCase() === cleanEmail)));
  if (exists) return res.json({ ok: true, alreadyRegistered: true });
  alerts.unshift({
    id: `RA_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    productId: String(productId),
    productName: `${prod.brand ? prod.brand + " " : ""}${prod.name || ""}`.trim(),
    phone: normPh || String(phone || "").trim(),
    email: cleanEmail,
    name: String(name || "").trim(),
    notified: false,
    createdAt: new Date().toISOString()
  });
  writeJson(RESTOCK_ALERTS_FILE, alerts);
  res.json({ ok: true });
});

app.get("/api/restock-alerts", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  res.json(readJson(RESTOCK_ALERTS_FILE, []));
});

let lastDailySummaryDate = "";
async function sendAdminDailySummary(forceManual = false) {
  const s = getSettings();
  const botOwnPhone = formatBdWaPhone(s.WA_BOT_NUMBER || "");
  const adminPhone = formatBdWaPhone(s.ADMIN_ALERT_PHONE || "");
  if (!adminPhone) {
    return { ok: false, error: "প্রথমে Settings → 9. Daily Admin Summary-তে আপনার ব্যক্তিগত/বিজনেস WhatsApp নম্বর (যেমন 01533645169) বসিয়ে Save করুন।" };
  }
  const provider = String(s.WA_BOT_PROVIDER || "meta").toLowerCase();
  if (provider !== "greenapi" && botOwnPhone && adminPhone === botOwnPhone) {
    return { ok: false, error: "বটের নিজের নম্বর (WA_BOT_NUMBER) থেকে নিজেকেই মেসেজ পাঠানো যায় না! অন্য একটি WhatsApp নম্বর (যেমন 01533645169) দিন।" };
  }
  const todayStr = getDhakaDateStr();
  if (!forceManual) {
    if (lastDailySummaryDate === todayStr) return { ok: false, skipped: true };
    const dhakaHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Dhaka", hour: "2-digit", hour12: false }).format(new Date()));
    if (dhakaHour < 21) return { ok: false, skipped: true };
  }
  const orders = readJson(ORDERS_FILE, []);
  const todayOrders = orders.filter(o => {
    if (!o.createdAt) return false;
    const ds = String(o.deliveryStatus || "").toUpperCase();
    if (ds === "CANCELLED") return false;
    return getDhakaDateStr(new Date(o.createdAt)) === todayStr;
  });
  const todaySales = todayOrders.reduce((sum, o) => sum + (Number(o.total) || 0), 0);
  const pendingCount = orders.filter(o => {
    const ds = String(o.deliveryStatus || "").toUpperCase();
    return !ds || ds === "PENDING" || ds === "PROCESSING";
  }).length;
  const lowStock = getProducts().filter(p => !p.excludeFromInventory && Number(p.stock) <= 3);
  const lowLines = lowStock.slice(0, 8).map(p => `- ${p.brand ? p.brand + " " : ""}${p.name} (${Number(p.stock) <= 0 ? "OUT" : Number(p.stock) + " left"})`).join("\n");
  const msg = [
    `📊 Aureva Daily Summary (${todayStr})`,
    `• আজকের অর্ডার: ${todayOrders.length}টি`,
    `• আজকের বিক্রি: ৳${todaySales.toLocaleString()}`,
    `• মোট পেন্ডিং অর্ডার: ${pendingCount}টি`,
    lowStock.length ? `\n⚠️ লো-স্টক / স্টক-আউট (${lowStock.length}টি):\n${lowLines}` : `\n✅ সব প্রোডাক্ট পর্যাপ্ত স্টকে আছে।`
  ].join("\n");
  // If an approved Meta Utility Template is configured, send via template (works even outside 24h window!)
  const tplName = String(s.ADMIN_SUMMARY_TEMPLATE_NAME || "").trim();
  const tplLang = String(s.ADMIN_SUMMARY_TEMPLATE_LANG || "en_US").trim() || "en_US";
  if (tplName && provider !== "greenapi") {
    const phoneId = String(s.WA_META_PHONE_ID || "").trim();
    const token = String(s.WA_META_TOKEN || "").trim();
    if (!phoneId || !token) return { ok: false, error: "Meta Phone Number ID & Access Token required" };
    try {
      const lowSummary = lowStock.length ? `${lowStock.length} low/out` : "All in stock";
      const tr = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: adminPhone,
          type: "template",
          template: {
            name: tplName,
            language: { code: tplLang },
            components: [{
              type: "body",
              parameters: [
                { type: "text", text: todayStr },
                { type: "text", text: `${todayOrders.length} orders` },
                { type: "text", text: `BDT ${todaySales.toLocaleString()}` },
                { type: "text", text: `${pendingCount} pending | ${lowSummary}` }
              ]
            }]
          }
        })
      });
      const td = await tr.json().catch(() => ({}));
      if (tr.ok && td.messages) {
        lastDailySummaryDate = todayStr;
        logWaMessage(adminPhone, "Admin Report", { dir: "out", by: "bot", text: msg, ok: true });
        return { ok: true, mode: "template", summaryText: msg };
      }
      const tErr = td.error?.error_data?.details || td.error?.message || `HTTP ${tr.status}`;
      console.error("[sendAdminDailySummary] Template failed:", tErr);
    } catch (e) {
      console.error("[sendAdminDailySummary] Template error:", e?.message || e);
    }
  }

  const r = await sendWhatsAppBotMessage(adminPhone, msg, { by: "bot", forceTest: true, noHelloFallback: true });
  if (r && r.ok) {
    lastDailySummaryDate = todayStr;
    return { ...r, summaryText: msg };
  }
  const rawErr = String(r?.error || "Unknown error");
  if (/131047|re-engagement|24\s*hour/i.test(rawErr)) {
    return {
      ok: false,
      error: "Meta 24-Hour Window ব্লক: আপনার ওই WhatsApp নম্বর থেকে বটের নম্বরে 'report' বা 'Hi' লিখে পাঠিয়ে আবার চেষ্টা করুন, অথবা Settings-এ approved Utility Template নাম বসান।"
    };
  }
  return r;
}

app.post("/api/admin/send-daily-summary", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const r = await sendAdminDailySummary(true);
  res.json(r);
});

// Background 5-minute scheduler check for Auto-Schedule AI Follow-Ups & Daily Summary
setInterval(() => {
  runAutoFollowupScheduler(false).catch(() => {});
  sendAdminDailySummary(false).catch(() => {});
}, 5 * 60 * 1000);

// Consultation Form
app.post("/api/consultations", (req, res) => {
  const { name, phone, notes } = req.body || {};
  if (!name || !phone || !notes) {
    return res.status(400).json({ status: "error", message: "Missing consultation fields." });
  }
  const list = readJson(CONSULTATIONS_FILE, []);
  list.unshift({
    name,
    phone,
    notes,
    createdAt: new Date().toISOString()
  });
  writeJson(CONSULTATIONS_FILE, list);
  (async () => {
    try {
      const s = getSettings();
      if (String(s.WA_BOT_ENABLED || "").toLowerCase() !== "true" || String(s.WA_AUTO_CONSULT_REPLY || "").toLowerCase() !== "true") return;
      let msg = "";
      if (String(s.WA_AI_AUTO_CHAT || "").toLowerCase() === "true") {
        msg = await generateWhatsAppAiReply(phone, `My skin concern: ${notes}`, name);
      }
      if (!msg) {
        const tpl = String(s.WA_CONSULT_TEMPLATE || "").trim() || "Assalamu Alaikum {name}! Aureva Skincare থেকে বলছি। আপনার কনসালটেশন রিকোয়েস্ট (\"{notes}\") পেয়েছি। আমাদের অ্যাডভাইজার ও AI অ্যাসিস্ট্যান্ট এখনই আপনাকে সাহায্য করতে প্রস্তুত—এখানেই কথা বলতে পারেন!";
        msg = tpl.replace(/\{name\}/g, name).replace(/\{notes\}/g, String(notes).slice(0, 120));
      }
      await sendAutoFollowupWhatsApp(phone, msg, name, s.AUTO_WA_TEMPLATE_NAME || "");
    } catch {}
  })();
  res.json({ status: "success" });
});

// Protected Control Panel Endpoints
app.get("/api/orders", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  await runCourierAutoSync(false).catch(() => {});
  res.json(readJson(ORDERS_FILE, []));
});

app.get("/api/consultations", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  res.json(readJson(CONSULTATIONS_FILE, []));
});

app.get("/api/settings", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  res.json(getSettings());
});

// Bot Training Rules & Live Simulator
app.get("/api/bot/training-rules", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const rules = Array.isArray(getSettings().BOT_TRAINING_RULES) ? getSettings().BOT_TRAINING_RULES : [];
  res.json(rules);
});

app.post("/api/bot/training-rules", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const { category, wrongReply, correctRule } = req.body || {};
  if (!String(correctRule || "").trim()) return res.status(400).json({ error: "সঠিক নিয়ম বা নির্দেশনা লিখুন।" });
  const current = readJson(SETTINGS_FILE, {});
  const list = Array.isArray(current.BOT_TRAINING_RULES) ? [...current.BOT_TRAINING_RULES] : [];
  const item = {
    id: `TR-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    category: String(category || "সাধারণ নিয়ম").trim(),
    wrongReply: String(wrongReply || "").trim(),
    correctRule: String(correctRule || "").trim(),
    active: true,
    createdAt: new Date().toISOString()
  };
  list.unshift(item);
  current.BOT_TRAINING_RULES = list;
  writeJson(SETTINGS_FILE, current);
  res.json({ ok: true, rule: item, rules: list });
});

app.patch("/api/bot/training-rules/:id", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const current = readJson(SETTINGS_FILE, {});
  const list = Array.isArray(current.BOT_TRAINING_RULES) ? [...current.BOT_TRAINING_RULES] : [];
  const idx = list.findIndex(r => r.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "Rule not found" });
  const b = req.body || {};
  if (typeof b.active === "boolean") list[idx].active = b.active;
  if (b.category !== undefined) list[idx].category = String(b.category).trim();
  if (b.wrongReply !== undefined) list[idx].wrongReply = String(b.wrongReply).trim();
  if (b.correctRule !== undefined) list[idx].correctRule = String(b.correctRule).trim();
  current.BOT_TRAINING_RULES = list;
  writeJson(SETTINGS_FILE, current);
  res.json({ ok: true, rule: list[idx], rules: list });
});

app.delete("/api/bot/training-rules/:id", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const current = readJson(SETTINGS_FILE, {});
  const list = (Array.isArray(current.BOT_TRAINING_RULES) ? current.BOT_TRAINING_RULES : []).filter(r => r.id !== req.params.id);
  current.BOT_TRAINING_RULES = list;
  writeJson(SETTINGS_FILE, current);
  res.json({ ok: true, rules: list });
});

app.post("/api/bot/simulate", async (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const { message, history, platform } = req.body || {};
  if (!String(message || "").trim()) return res.status(400).json({ error: "Test message লিখুন।" });
  try {
    const raw = await generateUnifiedAiReply(platform || "whatsapp", "simulator", String(message).trim(), "Test Customer", String(history || ""), false);
    const cleaned = String(raw || "")
      .replace(/\[\[CREATE_ORDER:[\s\S]*?\]\]/gi, "\n[🤖 Auto-Order Triggered]")
      .replace(/\[\[SEND_MEDIA:[\s\S]*?\]\]/gi, "\n[📸 Real Photo/Video Sent]")
      .trim();
    res.json({ ok: Boolean(raw), reply: cleaned || "AI থেকে কোনো উত্তর পাওয়া যায়নি (GEMINI_API_KEY চেক করুন)।" });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message || "Simulation failed" });
  }
});

app.post("/api/settings", (req, res) => {
  const key = req.query.key || req.headers["x-admin-key"];
  if (key !== (getSettings().ADMIN_KEY || ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  const current = readJson(SETTINGS_FILE, {});
  const incoming = { ...(req.body || {}) };
  if (incoming.ADMIN_KEY !== undefined && !String(incoming.ADMIN_KEY || "").trim()) {
    delete incoming.ADMIN_KEY;
  }
  const updated = { ...current, ...incoming };
  writeJson(SETTINGS_FILE, updated);
  res.json({ status: "success", settings: getSettings() });
});

function startKeepAlive() {
  const target = (process.env.RENDER_EXTERNAL_URL || process.env.KEEP_ALIVE_URL || (String(BASE_URL || "").startsWith("https://") ? BASE_URL : "")).replace(/\/+$/, "");
  if (!target) return;
  const healthUrl = `${target}/api/health`;
  const client = healthUrl.startsWith("https://") ? require("https") : require("http");
  const ping = () => {
    try {
      const req = client.get(healthUrl, (res) => { res.resume(); });
      req.on("error", () => {});
      req.setTimeout(10000, () => req.destroy());
    } catch {}
  };
  setInterval(ping, 10 * 60 * 1000);
  console.log(`Keep-alive active: pinging ${healthUrl} every 10 minutes`);
}

function backfillDefaultProductSeo() {
  try {
    if (!fs.existsSync(DEFAULT_PRODUCTS_FILE)) return;
    const defaults = readJson(DEFAULT_PRODUCTS_FILE, []);
    const live = readJson(PRODUCTS_FILE, []);
    if (!Array.isArray(defaults) || !Array.isArray(live) || !live.length) return;
    const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const byId = new Map(defaults.map(d => [String(d.id || ""), d]));
    const byName = new Map(defaults.map(d => [norm(d.name), d]));
    let changed = false;
    live.forEach(p => {
      const match = byId.get(String(p.id || "")) || byName.get(norm(p.name));
      if (!match) return;
      if (!String(p.seoDesc || "").trim() && String(match.seoDesc || "").trim()) {
        p.seoDesc = match.seoDesc;
        changed = true;
      } else if (String(p.seoDesc || "").includes(" at Aureva Skincare")) {
        p.seoDesc = String(p.seoDesc).replace(/ at Aureva Skincare/gi, "");
        changed = true;
      }
      if (String(match.ingredients || "").includes("🌿 Key Ingredients:") && !String(p.ingredients || "").includes("🌿 Key Ingredients:")) {
        p.ingredients = match.ingredients;
        changed = true;
      }
    });
    if (changed) {
      writeJson(PRODUCTS_FILE, live);
      console.log("Backfilled default seoDesc & Key Ingredients for existing products.");
    }
  } catch (e) {
    console.warn("SEO backfill warning:", e?.message || e);
  }
}

initUpstashSync().finally(() => {
  backfillDefaultProductSeo();
  app.listen(PORT, () => {
    const s = getSettings();
    console.log(`Aureva Store running on ${BASE_URL} | Control Panel: ${BASE_URL}/admin | PermanentDB: ${hasUpstash() ? "ON" : "OFF"} | Couriers:`, getConfiguredCouriers(s));
    startKeepAlive();
  });
});
