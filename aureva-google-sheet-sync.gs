/**
 * AUREVA Master Inventory — Unified Two-Way Real-Time Sync (Google Sheet <-> Website)
 */

const WEBSITE_URL = "https://www.aurevaskincarebd.com";
const ADMIN_KEY = "aureva-admin-2026";

function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu("🔄 Aureva Sync")
      .addItem("Push All Sheet Data to Website", "pushAllRowsToWebsite")
      .addItem("Enable Auto-Sync on Sheet Edit", "setupAutoSyncTrigger")
      .addItem("Setup & Sync ক্রয় ও বিক্রয় লগ", "setupPurchaseLogColumns")
      .addToUi();
  } catch (_) {}
}

function setupAutoSyncTrigger() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === "onSheetEditSync") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("onSheetEditSync").forSpreadsheet(ss).onEdit().create();
  try { SpreadsheetApp.getUi().alert("Auto-Sync চালু হয়েছে!"); } catch (_) {}
}

function getPurchaseSheet(ss) {
  return ss.getSheetByName("ক্রয় ও বিক্রয় লগ") || ss.getSheetByName("ক্রয় লগ");
}

function setupPurchaseLogColumns() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const buy = getPurchaseSheet(ss);
  if (!buy) return;

  if (buy.getName() === "ক্রয় লগ") buy.setName("ক্রয় ও বিক্রয় লগ");
  buy.getRange("A1").setValue("AUREVA E-COMMERCE - ক্রয় ও বিক্রয় লগ (Purchase & Sales Register)");
  buy.setFrozenColumns(2);

  // 1. Remove unwanted columns (মন্তব্য / নোট, চালান / ইনভয়েস নং)
  ["মন্তব্য", "চালান"].forEach(rem => {
    const hNow = buy.getRange(3, 1, 1, buy.getLastColumn()).getValues()[0].map(v => String(v || "").trim());
    const rIdx = hNow.findIndex(h => h.indexOf(rem) !== -1) + 1;
    if (rIdx > 0) buy.deleteColumn(rIdx);
  });

  // 2. Ensure all required columns exist
  const ensureCol = (matchFn, title, afterSub) => {
    const hNow = buy.getRange(3, 1, 1, buy.getLastColumn()).getValues()[0].map(v => String(v || "").trim());
    if (hNow.some(matchFn)) return;
    let anchor = hNow.findIndex(h => h.indexOf(afterSub) !== -1) + 1;
    if (anchor <= 0) anchor = buy.getLastColumn();
    buy.insertColumnAfter(anchor);
    buy.getRange(3, anchor).copyTo(buy.getRange(3, anchor + 1), { formatOnly: true });
    buy.getRange(4, anchor).copyTo(buy.getRange(4, anchor + 1), { formatOnly: true });
    buy.getRange(3, anchor + 1).setValue(title);
    buy.getRange(4, anchor + 1).setValue("");
  };

  ensureCol(h => h.indexOf("সাইজ") !== -1 || h.toLowerCase().indexOf("size") !== -1, "সাইজ (Size)", "প্রোডাক্ট");
  ensureCol(h => h.indexOf("একক বিক্রয়") !== -1, "একক বিক্রয়মূল্য", "মোট ক্রয়");
  ensureCol(h => h.indexOf("মোট বিক্রয়মূল্য") !== -1, "মোট বিক্রয়মূল্য", "একক বিক্রয়");
  ensureCol(h => h.indexOf("মোট বিক্রিত") !== -1, "মোট বিক্রিত পণ্য", "মোট বিক্রয়মূল্য");
  ensureCol(h => h.indexOf("বিক্রিত পণ্যের বিক্রয়মূল্য") !== -1, "বিক্রিত পণ্যের বিক্রয়মূল্য", "মোট বিক্রিত");

  // 3. Enforce canonical column order A..N:
  // A:ক্রমিক, B:তারিখ, C:লট, D:প্রোডাক্ট, E:সাইজ, F:কেনা পরিমাণ, G:একক ক্রয়, H:মোট ক্রয়,
  // I:একক বিক্রয়, J:মোট বিক্রয়মূল্য, K:মোট বিক্রিত পণ্য, L:বিক্রিত পণ্যের বিক্রয়মূল্য, M:সাপ্লায়ার, N:পেমেন্ট
  const targetMatchers = [
    h => h.indexOf("ক্রমিক") !== -1,
    h => h.indexOf("তারিখ") !== -1,
    h => h.indexOf("লট") !== -1 || h.indexOf("ব্যাচ") !== -1,
    h => h.indexOf("প্রোডাক্ট") !== -1,
    h => h.indexOf("সাইজ") !== -1 || h.toLowerCase().indexOf("size") !== -1,
    h => h.indexOf("কেনা পরিমাণ") !== -1 || h.indexOf("পরিমাণ") !== -1,
    h => h.indexOf("একক ক্রয়") !== -1,
    h => h.indexOf("মোট ক্রয়") !== -1,
    h => h.indexOf("একক বিক্রয়") !== -1,
    h => h.indexOf("মোট বিক্রয়মূল্য") !== -1,
    h => h.indexOf("মোট বিক্রিত") !== -1,
    h => h.indexOf("বিক্রিত পণ্যের বিক্রয়মূল্য") !== -1,
    h => h.indexOf("সাপ্লায়ার") !== -1,
    h => h.indexOf("পেমেন্ট") !== -1
  ];
  for (let pos = 0; pos < targetMatchers.length; pos++) {
    const hNow = buy.getRange(3, 1, 1, buy.getLastColumn()).getValues()[0].map(v => String(v || "").trim());
    const curIdx = hNow.findIndex(targetMatchers[pos]) + 1;
    const targetCol = pos + 1;
    if (curIdx > 0 && curIdx !== targetCol) {
      buy.moveColumns(buy.getRange(1, curIdx, 1, 1), targetCol > curIdx ? targetCol + 1 : targetCol);
    }
  }

  // 4. Clean widths & Row 4 SUM totals & Row formulas
  const widths = [60, 100, 100, 230, 90, 110, 115, 120, 120, 125, 120, 145, 140, 115];
  widths.forEach((w, i) => buy.setColumnWidth(i + 1, w));

  const cm = getBuyColMap(buy);
  const toLtr = c => String.fromCharCode(64 + c);
  [cm.qty, cm.totCost, cm.totSell, cm.sold, cm.soldRev].forEach(c => {
    if (c > 0) buy.getRange(4, c).setFormula(`=SUM(${toLtr(c)}5:${toLtr(c)}300)`).setNumberFormat("#,##0");
  });

  const priceSheet = ss.getSheetByName("বিক্রয়মূল্য (প্রতি ইউনিট)");
  const priceMap = {};
  const normTxt = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (priceSheet && priceSheet.getLastRow() >= 2) {
    priceSheet.getRange(2, 1, priceSheet.getLastRow() - 1, 4).getValues().forEach(r => {
      const k = normTxt(r[0] || "");
      const sp = cleanNum(r[3]);
      if (k && sp > 0) priceMap[k] = sp;
    });
  }

  const lastR = Math.max(buy.getLastRow(), 5);
  for (let r = 5; r <= lastR; r++) {
    const pName = String(buy.getRange(r, cm.name).getValue() || "").trim();
    if (!pName) continue;
    const sz = cm.size > 0 ? String(buy.getRange(r, cm.size).getValue() || "").trim() : "";
    const pKey = normTxt(sz ? (pName + " " + sz) : pName);
    if (cm.sell > 0 && !cleanNum(buy.getRange(r, cm.sell).getValue()) && priceMap[pKey]) {
      buy.getRange(r, cm.sell).setValue(priceMap[pKey]).setNumberFormat("#,##0");
    }
    if (cm.qty > 0 && cm.cost > 0 && cm.totCost > 0) {
      buy.getRange(r, cm.totCost).setFormula(`=IF(AND(${toLtr(cm.qty)}${r}>0,${toLtr(cm.cost)}${r}>0),${toLtr(cm.qty)}${r}*${toLtr(cm.cost)}${r},"")`).setNumberFormat("#,##0");
    }
    if (cm.qty > 0 && cm.sell > 0 && cm.totSell > 0) {
      buy.getRange(r, cm.totSell).setFormula(`=IF(AND(${toLtr(cm.qty)}${r}>0,${toLtr(cm.sell)}${r}>0),${toLtr(cm.qty)}${r}*${toLtr(cm.sell)}${r},"")`).setNumberFormat("#,##0");
    }
  }

  try { syncAllSheetsUnified(ss); } catch (_) {}
  try { SpreadsheetApp.getUi().alert("ক্রয় ও বিক্রয় লগ এবং সব হিসাব একসাথে সাজানো ও সিঙ্ক সম্পন্ন হয়েছে!"); } catch (_) {}
}

function buildInitialsSku(prodName) {
  let clean = String(prodName || "").trim();
  const brandMap = [
    [/\bcosrx\b/i, "COSRX"], [/\b(beauty of joseon|boj)\b/i, "BOJ"],
    [/\bskin\s*1004\b/i, "SK1004"], [/\bthe face shop\b/i, "TFS"],
    [/\banua\b/i, "ANUA"], [/\baplb\b/i, "APLB"], [/\bi'?m\s*from\b/i, "IMFROM"],
    [/\bdr\.?\s*althea\b/i, "ALTHEA"], [/\bksecret\b/i, "KSEC"],
    [/\barencia\b/i, "AREN"], [/\bnella\b/i, "NELLA"], [/\bdabo\b/i, "DABO"]
  ];
  let bCode = "";
  for (const [re, code] of brandMap) {
    if (re.test(clean)) { bCode = code; clean = clean.replace(re, " "); break; }
  }
  if (!bCode) {
    const first = clean.split(/\s+/)[0] || "AUR";
    bCode = first.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5) || "AUR";
    clean = clean.slice(first.length);
  }
  let sz = "";
  const szM = clean.match(/(\d+\s*(?:ml|gm|g|pcs|pc|pack|tablets|tab))/i);
  if (szM) sz = szM[1].toUpperCase().replace(/\s+/g, "").replace("TABLETS", "TAB").replace("PATCHES", "PCS");
  clean = clean.replace(/(\d+\s*(?:ml|gm|g|pcs|pc|pack|tablets|tab|mg))/ig, " ");
  const stop = { the: 1, and: 1, with: 1, for: 1, all: 1, in: 1, one: 1, pack: 1 };
  const words = clean.toUpperCase().replace(/[^A-Z0-9\s]/g, " ").trim().split(/\s+/).filter(w => w && !stop[w.toLowerCase()]);
  const pCode = words.slice(0, 6).map(w => /^\d+$/.test(w) ? w : w[0]).join("") || "ITEM";
  return [bCode, pCode, sz].filter(Boolean).join("-");
}

function getBuyColMap(buy) {
  const headers = buy.getRange(3, 1, 1, Math.max(14, buy.getLastColumn())).getValues()[0].map(v => String(v || "").trim());
  const find = (sub, def) => { const idx = headers.findIndex(h => h.indexOf(sub) !== -1); return idx !== -1 ? idx + 1 : def; };
  const sizeIdx = headers.findIndex(h => h.indexOf("সাইজ") !== -1 || h.toLowerCase().indexOf("size") !== -1);
  const soldIdx = headers.findIndex(h => h.indexOf("মোট বিক্রিত") !== -1);
  const soldRevIdx = headers.findIndex(h => h.indexOf("বিক্রিত পণ্যের বিক্রয়মূল্য") !== -1);
  const invIdx = headers.findIndex(h => h.indexOf("চালান") !== -1);
  return {
    name: find("প্রোডাক্ট", 4),
    size: sizeIdx !== -1 ? sizeIdx + 1 : 0,
    qty: find("পরিমাণ", 6),
    cost: find("একক ক্রয়", 7),
    totCost: find("মোট ক্রয়", 8),
    sell: find("একক বিক্রয়", 9),
    totSell: find("মোট বিক্রয়মূল্য", 10),
    sold: soldIdx !== -1 ? soldIdx + 1 : 0,
    soldRev: soldRevIdx !== -1 ? soldRevIdx + 1 : 0,
    invoice: invIdx !== -1 ? invIdx + 1 : 0,
    supplier: find("সাপ্লায়ার", 13),
    payment: find("পেমেন্ট", 14)
  };
}

function syncPurchaseRowToMasterAndPrices(ss, row) {
  const buy = getPurchaseSheet(ss);
  const master = ss.getSheetByName("মাস্টার প্রোডাক্ট ও স্টক");
  const priceSheet = ss.getSheetByName("বিক্রয়মূল্য (প্রতি ইউনিট)");
  if (!buy || !master || row < 5) return;

  const cm = getBuyColMap(buy);
  const toLtr = c => String.fromCharCode(64 + c);
  const rawName = String(buy.getRange(row, cm.name).getValue() || "").trim();
  if (!rawName) return;
  const prodSize = cm.size > 0 ? String(buy.getRange(row, cm.size).getValue() || "").trim() : "";
  const prodName = (prodSize && rawName.toLowerCase().indexOf(prodSize.toLowerCase()) === -1) ? (rawName + " " + prodSize) : rawName;
  const qty = cleanNum(buy.getRange(row, cm.qty).getValue());
  const unitCost = cleanNum(buy.getRange(row, cm.cost).getValue());
  const unitSell = cleanNum(buy.getRange(row, cm.sell).getValue());
  const supplier = String(buy.getRange(row, cm.supplier).getValue() || "").trim();

  if (qty > 0 && unitCost > 0 && !buy.getRange(row, cm.totCost).getFormula()) {
    buy.getRange(row, cm.totCost).setFormula(`=IF(AND(${toLtr(cm.qty)}${row}>0,${toLtr(cm.cost)}${row}>0),${toLtr(cm.qty)}${row}*${toLtr(cm.cost)}${row},"")`);
  }
  if (qty > 0 && unitSell > 0 && !buy.getRange(row, cm.totSell).getFormula()) {
    buy.getRange(row, cm.totSell).setFormula(`=IF(AND(${toLtr(cm.qty)}${row}>0,${toLtr(cm.sell)}${row}>0),${toLtr(cm.qty)}${row}*${toLtr(cm.sell)}${row},"")`);
  }

  const normTxt = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const pNorm = normTxt(prodName);
  const mLast = Math.max(master.getLastRow(), 5);
  const existingNames = master.getRange(5, 4, mLast - 4, 1).getValues();
  let foundRow = -1;
  const pSz = extractSizeToken(prodName);
  for (let i = 0; i < existingNames.length; i++) {
    const rRaw = String(existingNames[i][0] || "").trim();
    const rNorm = normTxt(rRaw);
    const rSz = extractSizeToken(rRaw);
    if (pSz && rSz && pSz !== rSz) continue;
    if (rNorm && (rNorm === pNorm || (!pSz && !rSz && (rNorm.indexOf(pNorm) !== -1 || pNorm.indexOf(rNorm) !== -1)))) {
      foundRow = 5 + i;
      break;
    }
  }
  if (foundRow === -1) {
    const nr = findNextEmptyRow(master, 4, 5);
    const autoSku = buildInitialsSku(prodName);
    const brandMap = [
      [/\bcosrx\b/i, "COSRX"], [/\b(beauty of joseon|boj)\b/i, "Beauty of Joseon"],
      [/\bskin\s*1004\b/i, "SKIN1004"], [/\bthe face shop\b/i, "The Face Shop"],
      [/\banua\b/i, "ANUA"], [/\baplb\b/i, "APLB"], [/\bi'?m\s*from\b/i, "I'm From"],
      [/\bdr\.?\s*althea\b/i, "Dr. Althea"], [/\bksecret\b/i, "KSecret"],
      [/\barencia\b/i, "Arencia"], [/\bnella\b/i, "Nella"], [/\bdabo\b/i, "DABO"]
    ];
    let autoBrand = "";
    for (const [re, bn] of brandMap) { if (re.test(prodName)) { autoBrand = bn; break; } }
    if (!autoBrand) autoBrand = prodName.split(/\s+/)[0] || "";
    master.getRange(nr, 1, 1, 2).setValues([[nr - 4, autoSku]]);
    master.getRange(nr, 3).setValue(autoBrand);
    master.getRange(nr, 4).setValue(prodName);
    if (nr > 5) {
      [5, 6, 7, 8, 9, 10, 11, 12, 13, 23, 24, 25].forEach(col => {
        const src = master.getRange(5, col);
        if (src.getFormula()) src.copyTo(master.getRange(nr, col));
      });
    }
  }

  if (priceSheet && unitSell > 0) {
    const pLast = Math.max(priceSheet.getLastRow(), 2);
    const pRows = priceSheet.getRange(2, 1, pLast - 1, 1).getValues();
    let pFound = -1;
    for (let i = 0; i < pRows.length; i++) {
      if (normTxt(pRows[i][0] || "") === pNorm) { pFound = 2 + i; break; }
    }
    if (pFound !== -1) {
      if (qty > 0) priceSheet.getRange(pFound, 2).setValue(qty);
      if (unitCost > 0) priceSheet.getRange(pFound, 3).setValue(unitCost);
      priceSheet.getRange(pFound, 4).setValue(unitSell);
    } else {
      const pr = findNextEmptyRow(priceSheet, 1, 2);
      priceSheet.getRange(pr, 1, 1, 4).setValues([[prodName, qty || 1, unitCost || 0, unitSell]]);
    }
  }

  try { syncSoldQtyToPurchaseLog(ss); syncAllPurchaseProductsToMaster(ss); } catch (_) {}
  if (qty > 0 || unitCost > 0 || unitSell > 0 || prodSize) {
    const autoSku = buildInitialsSku(prodName);
    sendToWebsite("/api/inventory/sheet-webhook", {
      source: "google_sheet",
      products: [{ sku: autoSku, name: rawName, size: prodSize, stock: qty, costPrice: unitCost, price: unitSell, supplier }]
    });
  }
}

function onSheetEditSync(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  const name = sheet.getName();
  const watched = ["মাস্টার প্রোডাক্ট ও স্টক", "ক্রয় ও বিক্রয় লগ", "ক্রয় লগ", "কাস্টমার ও বিক্রয় লগ", "বিক্রয়মূল্য (প্রতি ইউনিট)", "প্যাকেজিং ও অন্যান্য খরচ", "মার্কেটিং ও অ্যাড ট্র্যাকার"];
  if (watched.indexOf(name) === -1) return;
  if (name === "মাস্টার প্রোডাক্ট ও স্টক" && e.range.getRow() >= 5) {
    const rowName = String(sheet.getRange(e.range.getRow(), 4).getValue() || "").trim();
    if (!rowName) return;
  }
  if ((name === "ক্রয় ও বিক্রয় লগ" || name === "ক্রয় লগ") && e.range.getRow() >= 5) {
    try { syncPurchaseRowToMasterAndPrices(sheet.getParent(), e.range.getRow()); } catch (_) {}
  }
  Utilities.sleep(600);
  if (name === "কাস্টমার ও বিক্রয় লগ") { try { syncSoldQtyToPurchaseLog(sheet.getParent()); syncAllPurchaseProductsToMaster(sheet.getParent()); syncMasterPriceTiers(sheet.getParent()); } catch (_) {} }
  pushAllRowsToWebsite(true);
}

function collectAllSheetData() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const master = ss.getSheetByName("মাস্টার প্রোডাক্ট ও স্টক");
  const priceSheet = ss.getSheetByName("বিক্রয়মূল্য (প্রতি ইউনিট)");
  const salesSheet = ss.getSheetByName("কাস্টমার ও বিক্রয় লগ");
  const pkgSheet = ss.getSheetByName("প্যাকেজিং ও অন্যান্য খরচ");
  const mktSheet = ss.getSheetByName("মার্কেটিং ও অ্যাড ট্র্যাকার");

  const priceMap = {};
  if (priceSheet && priceSheet.getLastRow() >= 2) {
    priceSheet.getRange(2, 1, priceSheet.getLastRow() - 1, 4).getValues().forEach(r => {
      const n = String(r[0] || "").trim().toLowerCase();
      const sp = cleanNum(r[3]);
      if (n && sp > 0) priceMap[n] = sp;
    });
  }

  const normProdKey = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const buySheet = getPurchaseSheet(ss);
  const buySizeMap = {};
  const buySellMap = {};
  if (buySheet && buySheet.getLastRow() >= 5) {
    const bcm = getBuyColMap(buySheet);
    const maxCol = Math.max(bcm.name, bcm.size || 0, bcm.sell || 0);
    buySheet.getRange(5, 1, buySheet.getLastRow() - 4, maxCol).getValues().forEach(r => {
      const rawBn = String(r[bcm.name - 1] || "").trim();
      if (!rawBn) return;
      const bs = bcm.size > 0 ? String(r[bcm.size - 1] || "").trim() : "";
      const fullBn = (bs && rawBn.toLowerCase().indexOf(bs.toLowerCase()) === -1) ? (rawBn + " " + bs) : rawBn;
      const kFull = normProdKey(fullBn);
      const kRaw = normProdKey(rawBn);
      if (bs) { buySizeMap[kFull] = bs; buySizeMap[kRaw] = bs; }
      const sp = bcm.sell > 0 ? cleanNum(r[bcm.sell - 1]) : 0;
      if (sp > 0) { buySellMap[kFull] = sp; if (!bs) buySellMap[kRaw] = sp; }
    });
  }

  const products = [];
  if (master && master.getLastRow() >= 5) {
    master.getRange(5, 1, master.getLastRow() - 4, 25).getValues().forEach(r => {
      const sku = String(r[1] || "").trim();
      const prodName = String(r[3] || "").trim();
      if (!prodName || !sku) return;
      if (prodName.indexOf("সর্বমোট") !== -1 || prodName.indexOf("মোট হিসাব") !== -1) return;
      const brand = String(r[2] || "").trim();
      const costPrice = cleanNum(r[5]);
      const stock = Math.max(0, cleanNum(r[8]));
      const avgSell = cleanNum(r[10]);
      const regSell = cleanNum(r[13]);
      const pk = normProdKey(prodName);
      // Prioritize 'একক বিক্রয়মূল্য' from ক্রয় ও বিক্রয় লগ for Website selling price
      const sellPrice = buySellMap[pk] || priceMap[prodName.toLowerCase()] || regSell || avgSell || 0;
      const reorder = cleanNum(r[22]) || 1;
      const szM = prodName.match(/(\d+\s*(?:ml|gm|g|pcs|pc|pack|tablets|tab))/i);
      const size = buySizeMap[pk] || (szM ? szM[1] : "");
      products.push({ sku, brand, name: prodName, size, stock, costPrice, price: sellPrice, lowStockThreshold: reorder });
    });
  }

  const sales = [];
  if (salesSheet && salesSheet.getLastRow() >= 5) {
    let lastOrd = { date: "", orderRef: "", customerName: "Customer", phone: "", address: "", deliveryCharge: 0, total: 0, paymentMethod: "COD", deliveryStatus: "", tracking: "Sheet" };
    salesSheet.getRange(5, 1, salesSheet.getLastRow() - 4, 17).getValues().forEach(r => {
      const prodName = String(r[6] || "").trim();
      if (!prodName || prodName.indexOf("সর্বমোট") !== -1) return;
      const rawRef = String(r[2] || "").trim();
      if (rawRef.indexOf("সর্বমোট") !== -1) return;
      const dt = r[1] instanceof Date ? Utilities.formatDate(r[1], "Asia/Dhaka", "yyyy-MM-dd") : String(r[1] || "").trim();
      if (rawRef) {
        lastOrd = {
          date: dt || lastOrd.date,
          orderRef: rawRef,
          customerName: String(r[3] || "Customer").trim(),
          phone: String(r[4] || "").trim(),
          address: String(r[5] || "").trim(),
          deliveryCharge: cleanNum(r[11]),
          total: cleanNum(r[13]) || cleanNum(r[12]) || cleanNum(r[10]),
          paymentMethod: String(r[14] || "COD").trim(),
          deliveryStatus: String(r[15] || "").trim(),
          tracking: String(r[16] || "Sheet").trim()
        };
      }
      if (!lastOrd.orderRef) return;
      sales.push({
        date: dt || lastOrd.date,
        orderRef: lastOrd.orderRef,
        customerName: String(r[3] || lastOrd.customerName).trim(),
        phone: String(r[4] || lastOrd.phone).trim(),
        address: String(r[5] || lastOrd.address).trim(),
        productName: prodName,
        qty: Math.max(1, cleanNum(r[8])),
        unitPrice: cleanNum(r[9]),
        itemTotal: cleanNum(r[10]),
        deliveryCharge: rawRef ? lastOrd.deliveryCharge : 0,
        total: lastOrd.total,
        paymentMethod: String(r[14] || lastOrd.paymentMethod).trim(),
        deliveryStatus: String(r[15] || lastOrd.deliveryStatus).trim(),
        tracking: String(r[16] || lastOrd.tracking).trim()
      });
    });
  }

  const expenses = [];
  if (pkgSheet && pkgSheet.getLastRow() >= 5) {
    pkgSheet.getRange(5, 1, pkgSheet.getLastRow() - 4, 10).getValues().forEach(r => {
      const title = String(r[2] || "").trim();
      const amt = cleanNum(r[7]);
      if (!title || amt <= 0 || title.indexOf("সর্বমোট") !== -1) return;
      const dt = r[1] instanceof Date ? Utilities.formatDate(r[1], "Asia/Dhaka", "yyyy-MM-dd") : String(r[1] || "").trim();
      expenses.push({ date: dt, category: String(r[3] || "Packaging & Box").trim(), title, amount: amt, note: String(r[9] || r[8] || "").trim() });
    });
  }
  if (mktSheet && mktSheet.getLastRow() >= 5) {
    mktSheet.getRange(5, 1, mktSheet.getLastRow() - 4, 15).getValues().forEach(r => {
      const title = String(r[3] || r[2] || "").trim();
      const amt = cleanNum(r[4]);
      if (!title || amt <= 0 || String(r[2] || "").indexOf("সর্বমোট") !== -1) return;
      const dt = r[1] instanceof Date ? Utilities.formatDate(r[1], "Asia/Dhaka", "yyyy-MM-dd") : String(r[1] || "").trim();
      expenses.push({ date: dt, category: "Social Media Marketing", title: (r[2] ? r[2] + " - " : "") + title, amount: amt, note: String(r[14] || "").trim() });
    });
  }

  // Also collect Lot transport expenses from 'সারাংশ ও খরচ' (Cols F..H, rows 6+)
  const sumSheet = ss.getSheetByName("সারাংশ ও খরচ");
  if (sumSheet && sumSheet.getLastRow() >= 6) {
    sumSheet.getRange(6, 6, Math.min(25, sumSheet.getLastRow() - 5), 3).getValues().forEach(r => {
      const lotName = String(r[0] || "").trim();
      const dt = r[1] instanceof Date ? Utilities.formatDate(r[1], "Asia/Dhaka", "yyyy-MM-dd") : String(r[1] || "").trim();
      const transportAmt = cleanNum(r[2]);
      if (lotName && transportAmt > 0 && lotName.indexOf("মোট") === -1) {
        expenses.push({ date: dt, category: "Transport & Delivery", title: lotName + " পরিবহন খরচ", amount: transportAmt, note: "From সারাংশ ও খরচ" });
      }
    });
  }

  const sheetSummary = {
    packagingTotal: 0,
    marketingTotal: 0,
    totalReach: 0,
    lots: [],
    syncedAt: new Date().toISOString()
  };
  if (sumSheet) {
    sheetSummary.packagingTotal = cleanNum(sumSheet.getRange("D4").getValue());
    sheetSummary.marketingTotal = cleanNum(sumSheet.getRange("D5").getValue());
    sheetSummary.totalReach = cleanNum(sumSheet.getRange("P6").getValue());
    if (sumSheet.getLastRow() >= 6) {
      sumSheet.getRange(6, 6, Math.min(25, sumSheet.getLastRow() - 5), 7).getValues().forEach(r => {
        const lotName = String(r[0] || "").trim();
        if (!lotName || lotName.indexOf("মোট") !== -1) return;
        const dt = r[1] instanceof Date ? Utilities.formatDate(r[1], "Asia/Dhaka", "dd/MM/yyyy") : String(r[1] || "").trim();
        sheetSummary.lots.push({
          lotName,
          dateInvoice: dt,
          transportCost: cleanNum(r[2]),
          productCount: cleanNum(r[3]),
          totalPcs: cleanNum(r[4]),
          purchaseCost: cleanNum(r[5]),
          totalInvestment: cleanNum(r[6])
        });
      });
    }
  }

  return { products, sales, expenses, sheetSummary };
}

function pushAllRowsToWebsite(silent) {
  const data = collectAllSheetData();
  const res = sendToWebsite("/api/inventory/sheet-webhook", { source: "google_sheet", ...data });
  if (!silent) {
    try { SpreadsheetApp.getUi().alert("ওয়েবসাইট সিঙ্ক সম্পন্ন!\nResponse: " + res); } catch (_) {}
  }
}

function cleanNum(v) {
  return Number(String(v || 0).replace(/[^0-9.-]/g, "")) || 0;
}

function sendToWebsite(path, body) {
  const url = WEBSITE_URL.replace(/\/$/, "") + path + "?key=" + encodeURIComponent(ADMIN_KEY);
  const resp = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify(body),
    muteHttpExceptions: true
  });
  return resp.getContentText();
}

function findNextEmptyRow(sheet, checkCol, startRow) {
  const maxR = Math.max(sheet.getLastRow(), startRow);
  const vals = sheet.getRange(startRow, checkCol, maxR - startRow + 1, 1).getValues();
  for (let i = 0; i < vals.length; i++) {
    if (!String(vals[i][0] || "").trim()) return startRow + i;
  }
  return maxR + 1;
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents || "{}");
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    if (body.action === "PING") {
      return ContentService.createTextOutput(JSON.stringify({ ok: true, message: "Connected to AUREVA Master Inventory!" })).setMimeType(ContentService.MimeType.JSON);
    }

    if (body.action === "PULL_ALL") {
      const data = collectAllSheetData();
      return ContentService.createTextOutput(JSON.stringify({ ok: true, ...data })).setMimeType(ContentService.MimeType.JSON);
    }

    if (body.action === "ORDER_SALE" && Array.isArray(body.items) && body.items.length > 0) {
      const salesSheet = ss.getSheetByName("কাস্টমার ও বিক্রয় লগ");
      if (salesSheet) {
        const dt = Utilities.formatDate(new Date(), "Asia/Dhaka", "dd/MM/yyyy");
        const startR = findNextEmptyRow(salesSheet, 7, 5);
        const count = body.items.length;
        const itemsSubtotal = body.items.reduce((s, it) => s + (Math.max(1, Number(it.qty || 1)) * Number(it.price || 0)), 0);
        const deliv = Number(body.deliveryCharge || 0);
        const grandTotal = Number(body.total || (itemsSubtotal + deliv));

        body.items.forEach((it, idx) => {
          const r = startR + idx;
          const qty = Math.max(1, Number(it.qty || 1));
          const unitSell = Number(it.price || 0);
          const itemTotal = qty * unitSell;
          salesSheet.getRange(r, 1, 1, 17).setValues([[
            idx === 0 ? (startR - 4) : "",
            idx === 0 ? dt : "",
            idx === 0 ? (body.orderRef || "") : "",
            idx === 0 ? (body.customerName || body.customer || "") : "",
            idx === 0 ? (body.phone || "") : "",
            idx === 0 ? (body.address || "") : "",
            it.name || "",
            it.batchNo || "Lot-1",
            qty,
            unitSell,
            itemTotal,
            idx === 0 ? deliv : "",
            idx === 0 ? grandTotal : "",
            idx === 0 ? grandTotal : "",
            idx === 0 ? (body.paymentMethod || "COD") : "",
            idx === 0 ? (body.deliveryStatus || "পেন্ডিং") : "",
            idx === 0 ? (body.tracking || body.channel || "Website") : ""
          ]]);
        });

        // Merge customer & order summary columns into ONE unified block when multiple items exist
        if (count > 1) {
          [1, 2, 3, 4, 5, 6, 12, 13, 14, 15, 16, 17].forEach(col => {
            salesSheet.getRange(startR, col, count, 1).mergeVertically().setVerticalAlignment("middle");
          });
        }
      }
      syncSoldQtyToPurchaseLog(ss);
      syncAllPurchaseProductsToMaster(ss);
      syncMasterPriceTiers(ss);
    }

    if (body.action === "INWARD_RESTOCK" && body.log) {
      const l = body.log;
      const buySheet = getPurchaseSheet(ss);
      if (buySheet) {
        const cm = getBuyColMap(buySheet);
        const r = findNextEmptyRow(buySheet, cm.name, 5);
        const dt = Utilities.formatDate(new Date(), "Asia/Dhaka", "dd/MM/yyyy");
        const qty = Math.abs(Number(l.delta || 0));
        const unitCost = Number(l.unitCost || 0);
        buySheet.getRange(r, 1).setValue(r - 4);
        buySheet.getRange(r, 2).setValue(dt);
        buySheet.getRange(r, 3).setValue(l.batchNo || "New-Lot");
        buySheet.getRange(r, cm.name).setValue(l.productName || "");
        if (cm.size > 0 && l.size) buySheet.getRange(r, cm.size).setValue(l.size);
        buySheet.getRange(r, cm.qty).setValue(qty);
        buySheet.getRange(r, cm.cost).setValue(unitCost);
        buySheet.getRange(r, cm.totCost).setValue(qty * unitCost);
        const unitSell = Number(l.sellPrice || 0);
        if (unitSell > 0 && cm.sell > 0) {
          buySheet.getRange(r, cm.sell).setValue(unitSell);
          if (cm.totSell > 0) buySheet.getRange(r, cm.totSell).setValue(qty * unitSell);
        }
        if (cm.invoice > 0) buySheet.getRange(r, cm.invoice).setValue(l.invoiceRef || "Website-Admin");
        buySheet.getRange(r, cm.supplier).setValue(l.supplier || "");
        buySheet.getRange(r, cm.payment).setValue("পরিশোধিত");
      }
    }

    if (Array.isArray(body.products)) {
      const master = ss.getSheetByName("মাস্টার প্রোডাক্ট ও স্টক");
      const priceSheet = ss.getSheetByName("বিক্রয়মূল্য (প্রতি ইউনিট)");
      if (master) {
        const lastR = Math.max(master.getLastRow(), 5);
        const existing = master.getRange(5, 2, lastR - 4, 3).getValues();
        const normTxt = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
        body.products.forEach(p => {
          const pSku = String(p.sku || "").trim().toLowerCase();
          const pId = String(p.id || "").trim().toLowerCase();
          const pName = String(p.name || "").trim();
          const pSize = String(p.size || "").trim();
          const pBrand = String(p.brand || "").trim();
          const displayName = (pBrand && pName.toLowerCase().indexOf(pBrand.toLowerCase()) === -1 ? pBrand + " " : "") + pName + (pSize && pName.toLowerCase().indexOf(pSize.toLowerCase()) === -1 ? " " + pSize : "");
          const pFull = normTxt(displayName);
          const pBase = normTxt(pName);
          const pSz = extractSizeToken(pSize || pName);
          if (!pName) return;
          const found = existing.some(row => {
            const rSku = String(row[0] || "").trim().toLowerCase();
            const rRaw = String(row[2] || "").trim();
            const rNameNorm = normTxt(rRaw);
            const rSz = extractSizeToken(rRaw);
            if (pSz && rSz && pSz !== rSz) return false;
            if (pSku && rSku === pSku) return true;
            if (pId && rSku === pId) return true;
            if (rNameNorm && pFull && (rNameNorm === pFull || (!pSz && !rSz && (rNameNorm === pBase || rNameNorm.indexOf(pBase) !== -1 || pBase.indexOf(rNameNorm) !== -1)))) return true;
            return false;
          });
          if (!found) {
            const nr = findNextEmptyRow(master, 4, 5);
            master.getRange(nr, 1, 1, 2).setValues([[nr - 4, p.sku || p.id || ""]]);
            if (pBrand) master.getRange(nr, 3).setValue(pBrand);
            master.getRange(nr, 4).setValue(displayName);
            if (nr > 5) {
              [5, 6, 7, 8, 9, 10, 11, 12, 13, 23, 24, 25].forEach(col => {
                const src = master.getRange(5, col);
                if (src.getFormula()) src.copyTo(master.getRange(nr, col));
              });
            }
            existing.push([p.sku || p.id || "", pBrand, displayName]);
            if (priceSheet && Number(p.price) > 0) {
              const pr = findNextEmptyRow(priceSheet, 1, 2);
              const sell = (Number(p.offerPrice) > 0 && Number(p.offerPrice) < Number(p.price)) ? Number(p.offerPrice) : Number(p.price);
              priceSheet.getRange(pr, 1, 1, 4).setValues([[displayName, Number(p.stock || 1), Number(p.costPrice || 0), sell]]);
            }
          }
        });
      }
    }

    if (body.action === "EXPENSE_ADD" && body.expense) {
      const ex = body.expense;
      const cat = String(ex.category || "").toLowerCase();
      if (cat.includes("marketing") || cat.includes("ads") || cat.includes("মার্কেটিং")) {
        const mSheet = ss.getSheetByName("মার্কেটিং ও অ্যাড ট্র্যাকার");
        if (mSheet) {
          const r = findNextEmptyRow(mSheet, 3, 5);
          mSheet.getRange(r, 1, 1, 5).setValues([[r - 4, ex.date || "", "Social Media", ex.title || "", Number(ex.amount || 0)]]);
          if (ex.note) mSheet.getRange(r, 15).setValue(ex.note);
        }
      } else {
        const pSheet = ss.getSheetByName("প্যাকেজিং ও অন্যান্য খরচ");
        if (pSheet) {
          const r = findNextEmptyRow(pSheet, 3, 5);
          pSheet.getRange(r, 1, 1, 4).setValues([[r - 4, ex.date || "", ex.title || "", ex.category || "অন্যান্য"]]);
          pSheet.getRange(r, 8).setValue(Number(ex.amount || 0));
          if (ex.note) pSheet.getRange(r, 10).setValue(ex.note);
        }
      }
    }

    if (body.action === "ORDER_DELETE" && body.orderRef) {
      const salesSheet = ss.getSheetByName("কাস্টমার ও বিক্রয় লগ");
      if (salesSheet && salesSheet.getLastRow() >= 5) {
        const refU = String(body.orderRef).trim().toUpperCase();
        const refs = salesSheet.getRange(5, 3, salesSheet.getLastRow() - 4, 1).getValues();
        for (let i = refs.length - 1; i >= 0; i--) {
          if (String(refs[i][0] || "").trim().toUpperCase() === refU) {
            salesSheet.deleteRow(5 + i);
          }
        }
      }
      try { syncAllSheetsUnified(ss); } catch (_) {}
    }

    if (body.action === "PRODUCT_PRICE_UPDATE" && Array.isArray(body.products)) {
      const normTxt = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      const priceSheet = ss.getSheetByName("বিক্রয়মূল্য (প্রতি ইউনিট)");
      if (priceSheet && priceSheet.getLastRow() >= 2) {
        const rows = priceSheet.getRange(2, 1, priceSheet.getLastRow() - 1, 4).getValues();
        body.products.forEach(p => {
          const pNorm = normTxt(p.name || "");
          const pSz = extractSizeToken(p.size || p.name || "");
          const sell = (Number(p.offerPrice) > 0 && Number(p.offerPrice) < Number(p.price)) ? Number(p.offerPrice) : Number(p.price || 0);
          for (let i = 0; i < rows.length; i++) {
            const rRaw = String(rows[i][0] || "");
            const rNorm = normTxt(rRaw);
            const rSz = extractSizeToken(rRaw);
            if (pSz && rSz && pSz !== rSz) continue;
            if (rNorm && pNorm && (rNorm === pNorm || rNorm.indexOf(pNorm) !== -1 || pNorm.indexOf(rNorm) !== -1)) {
              if (Number(p.costPrice) > 0) priceSheet.getRange(2 + i, 3).setValue(Number(p.costPrice));
              if (sell > 0) priceSheet.getRange(2 + i, 4).setValue(sell);
              break;
            }
          }
        });
      }
      // Also update the latest matching row in 'ক্রয় ও বিক্রয় লগ' so two-way sync stays consistent
      const buySheet = getPurchaseSheet(ss);
      if (buySheet && buySheet.getLastRow() >= 5) {
        const bcm = getBuyColMap(buySheet);
        const bRows = buySheet.getRange(5, 1, buySheet.getLastRow() - 4, Math.max(bcm.name, bcm.size || 0)).getValues();
        body.products.forEach(p => {
          const pNorm = normTxt(p.name || "");
          const pSz = extractSizeToken(p.size || p.name || "");
          const sell = (Number(p.offerPrice) > 0 && Number(p.offerPrice) < Number(p.price)) ? Number(p.offerPrice) : Number(p.price || 0);
          for (let i = bRows.length - 1; i >= 0; i--) {
            const rName = String(bRows[i][bcm.name - 1] || "").trim();
            const rSize = bcm.size > 0 ? String(bRows[i][bcm.size - 1] || "").trim() : "";
            const rNorm = normTxt(rName);
            const rSz = extractSizeToken(rSize || rName);
            if (pSz && rSz && pSz !== rSz) continue;
            if (rNorm && pNorm && (rNorm === pNorm || rNorm.indexOf(pNorm) !== -1 || pNorm.indexOf(rNorm) !== -1)) {
              const rowNum = 5 + i;
              if (sell > 0 && bcm.sell > 0) buySheet.getRange(rowNum, bcm.sell).setValue(sell);
              if (Number(p.costPrice) > 0 && bcm.cost > 0) buySheet.getRange(rowNum, bcm.cost).setValue(Number(p.costPrice));
              break;
            }
          }
        });
      }
    }

    if (body.action === "UPDATE_SKUS" && Array.isArray(body.products)) {
      const master = ss.getSheetByName("মাস্টার প্রোডাক্ট ও স্টক");
      if (master && master.getLastRow() >= 5) {
        const rows = master.getRange(5, 4, master.getLastRow() - 4, 1).getValues();
        const normTxt = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
        body.products.forEach(p => {
          const pFull = normTxt((p.name || "") + " " + (p.size || ""));
          const pBase = normTxt(p.name || "");
          for (let i = 0; i < rows.length; i++) {
            const rNorm = normTxt(rows[i][0] || "");
            if (rNorm && pBase && (rNorm === pFull || rNorm === pBase || rNorm.indexOf(pBase) !== -1 || pBase.indexOf(rNorm) !== -1)) {
              master.getRange(5 + i, 2).setValue(p.sku || "");
              break;
            }
          }
        });
      }
    }

    if (body.action === "ORDER_STATUS_UPDATE" && body.orderRef) {
      const salesSheet = ss.getSheetByName("কাস্টমার ও বিক্রয় লগ");
      if (salesSheet && salesSheet.getLastRow() >= 5) {
        const refU = String(body.orderRef).trim().toUpperCase();
        const refs = salesSheet.getRange(5, 3, salesSheet.getLastRow() - 4, 1).getValues();
        for (let i = 0; i < refs.length; i++) {
          if (String(refs[i][0] || "").trim().toUpperCase() === refU) {
            if (body.deliveryStatus) salesSheet.getRange(5 + i, 16).setValue(body.deliveryStatus);
            if (body.tracking) salesSheet.getRange(5 + i, 17).setValue(body.tracking);
            break;
          }
        }
      }
      try { syncAllSheetsUnified(ss); } catch (_) {}
    }

    return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) })).setMimeType(ContentService.MimeType.JSON);
  }
}


// Updates বিক্রয়মূল্য ১/২/৩ (1st, 2nd, 3rd distinct selling prices & quantities) in 'মাস্টার প্রোডাক্ট ও স্টক'
function extractSizeToken(txt) {
  const m = String(txt || "").toLowerCase().match(/(\d+\s*(?:ml|gm|g|pcs|pc|pack|tablets|tab))/);
  return m ? m[1].replace(/\s+/g, "").replace(/gm$/, "g").replace(/pcs$/, "pc") : "";
}

// Updates বিক্রয়মূল্য ১/২/৩ (1st, 2nd, 3rd distinct selling prices & quantities) matching EXACT product + size
function syncMasterPriceTiers(ss) {
  const master = ss.getSheetByName("মাস্টার প্রোডাক্ট ও স্টক");
  const salesSheet = ss.getSheetByName("কাস্টমার ও বিক্রয় লগ");
  if (!master || !salesSheet || master.getLastRow() < 5 || salesSheet.getLastRow() < 5) return;

  const normTxt = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const salesRows = salesSheet.getRange(5, 1, salesSheet.getLastRow() - 4, 16).getValues();
  const tiersByProd = {};
  let curStatus = "";

  salesRows.forEach(r => {
    const pName = String(r[6] || "").trim();
    if (!pName || pName.indexOf("সর্বমোট") !== -1) return;
    if (String(r[15] || "").trim()) curStatus = String(r[15] || "").trim().toLowerCase();
    if (curStatus.indexOf("cancel") !== -1 || curStatus.indexOf("ক্যানসেল") !== -1 || curStatus.indexOf("return") !== -1) return;
    const qty = Math.max(1, cleanNum(r[8]));
    const price = cleanNum(r[9]);
    if (price <= 0) return;
    const key = normTxt(pName);
    const sz = extractSizeToken(pName);
    if (!tiersByProd[key]) tiersByProd[key] = { sz, tiers: [] };
    const existingTier = tiersByProd[key].tiers.find(t => t.price === price);
    if (existingTier) existingTier.qty += qty;
    else tiersByProd[key].tiers.push({ price, qty });
  });

  const mLast = master.getLastRow();
  const mRows = master.getRange(5, 4, mLast - 4, 3).getValues();
  mRows.forEach((mr, i) => {
    const rowNum = 5 + i;
    const mName = String(mr[0] || "").trim();
    if (!mName || mName.indexOf("সর্বমোট") !== -1) return;
    const cost = cleanNum(mr[2]);
    const mKey = normTxt(mName);
    const mSz = extractSizeToken(mName);
    let entry = tiersByProd[mKey];
    if (!entry) {
      const matchKey = Object.keys(tiersByProd).find(k => {
        if (!k || !mKey) return false;
        const kSz = tiersByProd[k].sz;
        if (mSz && kSz && mSz !== kSz) return false;
        return k.indexOf(mKey) !== -1 || mKey.indexOf(k) !== -1;
      });
      if (matchKey) entry = tiersByProd[matchKey];
    }
    if (!entry || !entry.tiers.length) return;
    const t1 = entry.tiers[0] || null;
    const t2 = entry.tiers[1] || null;
    const t3 = entry.tiers[2] || null;
    const calcMargin = (t) => (t && cost > 0) ? (t.price - cost) / cost : "";
    master.getRange(rowNum, 14, 1, 9).setValues([[
      t1 ? t1.price : "", t1 ? t1.qty : "", t1 ? calcMargin(t1) : "",
      t2 ? t2.price : "", t2 ? t2.qty : "", t2 ? calcMargin(t2) : "",
      t3 ? t3.price : "", t3 ? t3.qty : "", t3 ? calcMargin(t3) : ""
    ]]);
  });
}


function syncAllSheetsUnified(ss) {
  syncSoldQtyToPurchaseLog(ss);
  syncAllPurchaseProductsToMaster(ss);
  syncMasterPriceTiers(ss);
}

function syncSoldQtyToPurchaseLog(ss) {
  const buy = getPurchaseSheet(ss);
  const salesSheet = ss.getSheetByName("কাস্টমার ও বিক্রয় লগ");
  if (!buy || !salesSheet || buy.getLastRow() < 5) return;
  const cm = getBuyColMap(buy);
  if (cm.sold <= 0 && cm.soldRev <= 0) return;

  const normTxt = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const soldMap = {};
  if (salesSheet.getLastRow() >= 5) {
    const sRows = salesSheet.getRange(5, 1, salesSheet.getLastRow() - 4, 16).getValues();
    let curStatus = "";
    sRows.forEach(r => {
      const pName = String(r[6] || "").trim();
      if (!pName || pName.indexOf("সর্বমোট") !== -1) return;
      if (String(r[15] || "").trim()) curStatus = String(r[15] || "").trim().toLowerCase();
      if (curStatus.indexOf("cancel") !== -1 || curStatus.indexOf("ক্যানসেল") !== -1 || curStatus.indexOf("return") !== -1) return;
      const qty = Math.max(1, cleanNum(r[8]));
      const unitP = cleanNum(r[9]);
      const itemTot = cleanNum(r[10]) || (qty * unitP);
      const k = normTxt(pName);
      const sz = extractSizeToken(pName);
      if (!soldMap[k]) soldMap[k] = { qty: 0, rev: 0, sz };
      soldMap[k].qty += qty;
      soldMap[k].rev += itemTot;
    });
  }

  const bLast = buy.getLastRow();
  const bRows = buy.getRange(5, 1, bLast - 4, Math.max(cm.name, cm.size || 0)).getValues();
  bRows.forEach((r, idx) => {
    const rawName = String(r[cm.name - 1] || "").trim();
    if (!rawName) return;
    const szStr = cm.size > 0 ? String(r[cm.size - 1] || "").trim() : "";
    const fullName = (szStr && rawName.toLowerCase().indexOf(szStr.toLowerCase()) === -1) ? (rawName + " " + szStr) : rawName;
    const pKey = normTxt(fullName);
    const pSz = extractSizeToken(fullName);
    let entry = soldMap[pKey];
    if (!entry) {
      const mKey = Object.keys(soldMap).find(k => {
        if (!k || !pKey) return false;
        const kSz = soldMap[k].sz;
        if (pSz && kSz && pSz !== kSz) return false;
        return k.indexOf(pKey) !== -1 || pKey.indexOf(k) !== -1;
      });
      if (mKey) entry = soldMap[mKey];
    }
    const totalSold = entry ? entry.qty : 0;
    const totalRev = entry ? entry.rev : 0;
    if (cm.sold > 0) buy.getRange(5 + idx, cm.sold).setValue(totalSold).setNumberFormat("#,##0");
    if (cm.soldRev > 0) buy.getRange(5 + idx, cm.soldRev).setValue(totalRev).setNumberFormat("#,##0");
  });
}

function syncAllPurchaseProductsToMaster(ss) {
  const buy = getPurchaseSheet(ss);
  const master = ss.getSheetByName("মাস্টার প্রোডাক্ট ও স্টক");
  const salesSheet = ss.getSheetByName("কাস্টমার ও বিক্রয় লগ");
  if (!buy || !master || buy.getLastRow() < 5) return;

  const cm = getBuyColMap(buy);
  const normTxt = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const brandMap = [
    [/\bcosrx\b/i, "COSRX"], [/\b(beauty of joseon|boj)\b/i, "Beauty of Joseon"],
    [/\bskin\s*1004\b/i, "SKIN1004"], [/\bthe face shop\b/i, "The Face Shop"],
    [/\banua\b/i, "ANUA"], [/\baplb\b/i, "APLB"], [/\bi'?m\s*from\b/i, "I'm From"],
    [/\bdr\.?\s*althea\b/i, "Dr. Althea"], [/\bksecret\b/i, "KSecret"],
    [/\barencia\b/i, "Arencia"], [/\bnella\b/i, "Nella"], [/\bdabo\b/i, "DABO"]
  ];

  // 1. Aggregate purchases by (name + size)
  const aggBuy = {};
  const bRows = buy.getRange(5, 1, buy.getLastRow() - 4, Math.max(cm.name, cm.size || 0, cm.qty, cm.cost, cm.sell || 0)).getValues();
  bRows.forEach(r => {
    const rawName = String(r[cm.name - 1] || "").trim();
    if (!rawName || rawName.indexOf("সর্বমোট") !== -1) return;
    const szStr = cm.size > 0 ? String(r[cm.size - 1] || "").trim() : "";
    const fullName = (szStr && rawName.toLowerCase().indexOf(szStr.toLowerCase()) === -1) ? (rawName + " " + szStr) : rawName;
    const k = normTxt(fullName);
    const sz = extractSizeToken(fullName);
    const q = cleanNum(r[cm.qty - 1]);
    const c = cleanNum(r[cm.cost - 1]);
    if (!aggBuy[k]) aggBuy[k] = { displayName: fullName, sz, boughtQty: 0, totalBuyCost: 0 };
    aggBuy[k].boughtQty += q;
    aggBuy[k].totalBuyCost += (q * c);
  });

  // 2. Aggregate sales by (name + size)
  const aggSell = {};
  if (salesSheet && salesSheet.getLastRow() >= 5) {
    let curStatus = "";
    salesSheet.getRange(5, 1, salesSheet.getLastRow() - 4, 16).getValues().forEach(r => {
      const pName = String(r[6] || "").trim();
      if (!pName || pName.indexOf("সর্বমোট") !== -1) return;
      if (String(r[15] || "").trim()) curStatus = String(r[15] || "").trim().toLowerCase();
      if (curStatus.indexOf("cancel") !== -1 || curStatus.indexOf("ক্যানসেল") !== -1 || curStatus.indexOf("return") !== -1) return;
      const q = Math.max(1, cleanNum(r[8]));
      const up = cleanNum(r[9]);
      const k = normTxt(pName);
      const sz = extractSizeToken(pName);
      if (!aggSell[k]) aggSell[k] = { sz, soldQty: 0, totalSellRev: 0 };
      aggSell[k].soldQty += q;
      aggSell[k].totalSellRev += (q * up);
    });
  }

  // 3. Ensure every product from ক্রয় ও বিক্রয় লগ exists in মাস্টার প্রোডাক্ট ও স্টক
  let mLast = Math.max(master.getLastRow(), 5);
  let mNames = master.getRange(5, 4, mLast - 4, 1).getValues().map(x => String(x[0] || "").trim());
  Object.keys(aggBuy).forEach(k => {
    const entry = aggBuy[k];
    const found = mNames.some(mn => {
      const mnNorm = normTxt(mn);
      const mnSz = extractSizeToken(mn);
      if (entry.sz && mnSz && entry.sz !== mnSz) return false;
      return mnNorm === k || (!entry.sz && !mnSz && (mnNorm.indexOf(k) !== -1 || k.indexOf(mnNorm) !== -1));
    });
    if (!found) {
      const nr = findNextEmptyRow(master, 4, 5);
      const autoSku = buildInitialsSku(entry.displayName);
      let autoBrand = "";
      for (const [re, bn] of brandMap) { if (re.test(entry.displayName)) { autoBrand = bn; break; } }
      if (!autoBrand) autoBrand = entry.displayName.split(/\s+/)[0] || "";
      master.getRange(nr, 1, 1, 4).setValues([[nr - 4, autoSku, autoBrand, entry.displayName]]);
      mNames.push(entry.displayName);
    }
  });

  // 4. Update E..M calculations on every Master product row
  mLast = Math.max(master.getLastRow(), 5);
  const fullMasterNames = master.getRange(5, 4, mLast - 4, 1).getValues();
  fullMasterNames.forEach((rowArr, idx) => {
    const mName = String(rowArr[0] || "").trim();
    if (!mName || mName.indexOf("সর্বমোট") !== -1 || mName.indexOf("মোট হিসাব") !== -1) return;
    const mk = normTxt(mName);
    const mSz = extractSizeToken(mName);
    let bData = aggBuy[mk];
    if (!bData) {
      const bk = Object.keys(aggBuy).find(k => {
        if (mSz && aggBuy[k].sz && mSz !== aggBuy[k].sz) return false;
        return k.indexOf(mk) !== -1 || mk.indexOf(k) !== -1;
      });
      if (bk) bData = aggBuy[bk];
    }
    let sData = aggSell[mk];
    if (!sData) {
      const sk = Object.keys(aggSell).find(k => {
        if (mSz && aggSell[k].sz && mSz !== aggSell[k].sz) return false;
        return k.indexOf(mk) !== -1 || mk.indexOf(k) !== -1;
      });
      if (sk) sData = aggSell[sk];
    }
    if (!bData && !sData) return;
    const boughtQty = bData ? bData.boughtQty : 0;
    const totalBuyCost = bData ? bData.totalBuyCost : 0;
    const avgCost = boughtQty > 0 ? Math.round(totalBuyCost / boughtQty) : 0;
    const soldQty = sData ? sData.soldQty : 0;
    const curStock = Math.max(0, boughtQty - soldQty);
    const stockVal = curStock * avgCost;
    const totalSellRev = sData ? sData.totalSellRev : 0;
    const avgSell = soldQty > 0 ? Math.round(totalSellRev / soldQty) : 0;
    const profit = totalSellRev - (soldQty * avgCost);
    master.getRange(5 + idx, 5, 1, 9).setValues([[boughtQty, avgCost, totalBuyCost, soldQty, curStock, stockVal, avgSell, totalSellRev, profit]]);
  });
}
