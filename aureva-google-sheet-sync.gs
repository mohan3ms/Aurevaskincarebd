/**
 * AUREVA Master Inventory — Unified Two-Way Real-Time Sync (Google Sheet <-> Website & Bot)
 * Updated for finalized sheet structure:
 * - ক্রয় ও বিক্রয় লগ: A..AA (27 cols, including Col E ক্যাটাগরি, Cols S..W Image 1..5, Cols X..Z Bot Image 1..3, Col AA Bot Video)
 * - মাস্টার প্রোডাক্ট ও স্টক: A..AC (29 cols, 100% formula-driven E..AC)
 * - কাস্টমার ও বিক্রয় লগ: A..T (20 cols, including K/L Profit & Q/R COD/Net)
 */

const WEBSITE_URL = "https://www.aurevaskincarebd.com";
const ADMIN_KEY = "aureva-admin-2026";

function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu("🔄 Aureva Sync")
      .addItem("Push All Sheet Data to Website", "pushAllRowsToWebsite")
      .addItem("Enable Auto-Sync on Sheet Edit", "setupAutoSyncTrigger")
      .addItem("Sync Sold Qty to ক্রয় ও বিক্রয় লগ", "manualSyncSoldQty")
      .addItem("Sync ক্রয় লগ → বিক্রয়মূল্য (প্রতি ইউনিট)", "syncAllPurchaseToPriceSheet")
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

function manualSyncSoldQty() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  syncSoldQtyToPurchaseLog(ss);
  pushAllRowsToWebsite(true);
  try { SpreadsheetApp.getUi().alert("বিক্রিত পণ্যের হিসাব এবং ওয়েবসাইট সিঙ্ক সম্পন্ন হয়েছে!"); } catch (_) {}
}

function getPurchaseSheet(ss) {
  return ss.getSheetByName("ক্রয় ও বিক্রয় লগ") || ss.getSheetByName("ক্রয় লগ");
}

function toColLetter(colNum) {
  let s = "";
  let n = colNum;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function getBuyColMap(buy) {
  const lastCol = Math.max(27, buy.getLastColumn());
  const headers = buy.getRange(3, 1, 1, lastCol).getValues()[0].map(v => String(v || "").trim());
  const find = (sub, def) => {
    const idx = headers.findIndex(h => h.indexOf(sub) !== -1);
    return idx !== -1 ? idx + 1 : def;
  };
  const findExactOrLower = (sub, def) => {
    const s = sub.toLowerCase();
    const idx = headers.findIndex(h => h.toLowerCase().indexOf(s) !== -1);
    return idx !== -1 ? idx + 1 : def;
  };
  return {
    name: find("প্রোডাক্ট", 4),
    category: find("ক্যাটাগরি", 5),
    size: find("সাইজ", 6),
    qty: find("কেনা পরিমাণ", 7),
    cost: find("একক ক্রয়", 8),
    sell: find("একক বিক্রয়", 9),
    discountPct: find("ডিসকাউন্ট (%)", 10),
    discountPrice: find("ডিসকাউন্ট বিক্রয়মূল্য", 11),
    totCost: find("মোট ক্রয়", 12),
    totSell: find("মোট বিক্রয়মূল্য", 13),
    sold: find("মোট বিক্রিত", 14),
    remaining: find("স্টকে বাকি", 15),
    soldRev: find("বিক্রিত পণ্যের বিক্রয়মূল্য", 16),
    unitProfit: find("ইউনিট প্রফিট", 17),
    margin: find("প্রফিট মার্জিন", 18),
    supplier: find("সাপ্লায়ার", 19),
    payment: find("পেমেন্ট", 20),
    img1: findExactOrLower("image 1", 21),
    img2: findExactOrLower("image 2", 22),
    img3: findExactOrLower("image 3", 23),
    img4: findExactOrLower("image 4", 24),
    img5: findExactOrLower("image 5", 25),
    botImg1: findExactOrLower("bot image 1", 26),
    botImg2: findExactOrLower("bot image 2", 27),
    botImg3: findExactOrLower("bot image 3", 28),
    botVideo: findExactOrLower("bot video", 29)
  };
}

function extractSizeToken(txt) {
  const m = String(txt || "").toLowerCase().match(/(\d+\s*(?:ml|gm|g|pcs|pc|pack|tablets|tab))/);
  return m ? m[1].replace(/\s+/g, "").replace(/gm$/, "g").replace(/pcs$/, "pc") : "";
}

function cleanNum(v) {
  return Number(String(v || 0).replace(/[^0-9.-]/g, "")) || 0;
}

function findNextEmptyRow(sheet, checkCol, startRow) {
  const maxR = Math.max(sheet.getLastRow(), startRow);
  const vals = sheet.getRange(startRow, checkCol, maxR - startRow + 1, 1).getValues();
  for (let i = 0; i < vals.length; i++) {
    if (!String(vals[i][0] || "").trim()) return startRow + i;
  }
  return maxR + 1;
}

function handlePurchaseDiscountEdit_(sheet, range) {
  if (!sheet || !range) return;
  const row = range.getRow();
  const col = range.getColumn();
  if (row < 5) return;

  const cm = getBuyColMap(sheet);
  if (cm.sell <= 0 || cm.discountPct <= 0 || cm.discountPrice <= 0) return;
  if (col !== cm.sell && col !== cm.discountPct && col !== cm.discountPrice) return;

  const sellCell = sheet.getRange(row, cm.sell);
  const pctCell = sheet.getRange(row, cm.discountPct);
  const dpCell = sheet.getRange(row, cm.discountPrice);

  const sellRaw = sellCell.getValue();
  const pctRaw = pctCell.getValue();
  const dpRaw = dpCell.getValue();

  const sellVal = cleanNum(sellRaw);
  const pctNum = cleanNum(pctRaw);
  const dpVal = cleanNum(dpRaw);
  const pctFrac = pctNum >= 1 ? (pctNum / 100) : pctNum;

  const sellColL = toColLetter(cm.sell);
  const pctColL = toColLetter(cm.discountPct);
  const dpFormula = '=IFERROR(IF(' + sellColL + row + '="","",IF(OR(' + pctColL + row + '="",' + pctColL + row + '=0),' + sellColL + row + ',ROUND(' + sellColL + row + '*(1-IF(' + pctColL + row + '>=1,' + pctColL + row + '/100,' + pctColL + row + ')),0))),"")';

  if (col === cm.sell) {
    if (!dpCell.getFormula()) dpCell.setFormula(dpFormula);
    return;
  }

  if (col === cm.discountPct) {
    if ((String(sellRaw).trim() === "" || sellVal <= 0) && dpVal > 0 && pctFrac > 0 && pctFrac < 1) {
      sellCell.setValue(Math.round(dpVal / (1 - pctFrac)));
    } else if (sellVal > 0 && !dpCell.getFormula()) {
      dpCell.setFormula(dpFormula);
    }
    return;
  }

  if (col === cm.discountPrice) {
    if ((String(sellRaw).trim() === "" || sellVal <= 0) && dpVal > 0 && pctFrac > 0 && pctFrac < 1) {
      sellCell.setValue(Math.round(dpVal / (1 - pctFrac)));
    } else if (sellVal > 0 && dpVal > 0 && dpVal < sellVal && String(pctRaw).trim() === "") {
      pctCell.setValue(Math.round(((sellVal - dpVal) / sellVal) * 100));
    }
  }
}

function onSheetEditSync(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  const name = sheet.getName();
  const watched = [
    "মাস্টার প্রোডাক্ট ও স্টক",
    "ক্রয় ও বিক্রয় লগ",
    "ক্রয় লগ",
    "কাস্টমার ও বিক্রয় লগ",
    "বিক্রয়মূল্য (প্রতি ইউনিট)",
    "প্যাকেজিং ও অন্যান্য খরচ",
    "মার্কেটিং ও অ্যাড ট্র্যাকার"
  ];
  if (watched.indexOf(name) === -1) return;

  if (name === "মাস্টার প্রোডাক্ট ও স্টক" && e.range.getRow() >= 5) {
    const rowName = String(sheet.getRange(e.range.getRow(), 4).getValue() || "").trim();
    if (!rowName) return;
  }

  if ((name === "ক্রয় ও বিক্রয় লগ" || name === "ক্রয় লগ") && e.range.getRow() >= 5) {
    try { handlePurchaseDiscountEdit_(sheet, e.range); } catch (_) {}
    try { syncPurchaseRowToPriceSheet(sheet.getParent(), e.range.getRow()); } catch (_) {}
  }

  if (name === "কাস্টমার ও বিক্রয় লগ" && e.range.getRow() >= 5) {
    try { syncSoldQtyToPurchaseLog(sheet.getParent()); } catch (_) {}
  }

  Utilities.sleep(500);
  pushAllRowsToWebsite(true);
}

function findPriceSheetRow_(pRows, rawName, size) {
  const stripSz = s => String(s || "").toLowerCase().replace(/\b\d+\s*(?:ml|gm|g|pcs|pc|pack|tablets|tab)\b/gi, "").replace(/[^a-z0-9]/g, "");
  const pBase = stripSz(rawName);
  const pSz = extractSizeToken(size || rawName);
  let bestIdx = -1;
  let bestScore = 0;
  for (let i = 0; i < pRows.length; i++) {
    const rRaw = String(pRows[i][0] || "").trim();
    if (!rRaw) continue;
    const rSz = extractSizeToken(rRaw);
    if (pSz && rSz && pSz !== rSz) continue;
    const rBase = stripSz(rRaw);
    if (!rBase || !pBase) continue;
    if (rBase === pBase) return 2 + i;
    if (rBase.indexOf(pBase) !== -1 || pBase.indexOf(rBase) !== -1) {
      const sc = Math.min(rBase.length, pBase.length);
      if (sc > bestScore) { bestScore = sc; bestIdx = 2 + i; }
    } else {
      const pWords = String(rawName || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(w => w.length > 2);
      const rLower = rRaw.toLowerCase();
      const hits = pWords.filter(w => rLower.indexOf(w) !== -1).length;
      if (pWords.length >= 3 && hits >= Math.min(pWords.length - 1, 4) && hits > bestScore) {
        bestScore = hits;
        bestIdx = 2 + i;
      }
    }
  }
  return bestIdx;
}

function syncAllPurchaseToPriceSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const buy = getPurchaseSheet(ss);
  if (!buy || buy.getLastRow() < 5) return;
  for (let r = 5; r <= buy.getLastRow(); r++) {
    try { syncPurchaseRowToPriceSheet(ss, r); } catch (_) {}
  }
  try { SpreadsheetApp.getUi().alert("ক্রয় ও বিক্রয় লগ অনুযায়ী 'বিক্রয়মূল্য (প্রতি ইউনিট)' ট্যাব আপডেট হয়েছে!"); } catch (_) {}
}

function syncPurchaseRowToPriceSheet(ss, row) {
  const buy = getPurchaseSheet(ss);
  const priceSheet = ss.getSheetByName("বিক্রয়মূল্য (প্রতি ইউনিট)");
  if (!buy || !priceSheet || row < 5) return;

  const cm = getBuyColMap(buy);
  const rawName = String(buy.getRange(row, cm.name).getValue() || "").trim();
  if (!rawName || rawName.indexOf("সর্বমোট") !== -1) return;

  const size = cm.size > 0 ? String(buy.getRange(row, cm.size).getValue() || "").trim() : "";
  const qty = cleanNum(buy.getRange(row, cm.qty).getValue());
  const unitCost = cleanNum(buy.getRange(row, cm.cost).getValue());
  const unitSell = cleanNum(buy.getRange(row, cm.sell).getValue());
  const discPctRaw = cm.discountPct > 0 ? buy.getRange(row, cm.discountPct).getValue() : "";
  const discPctNum = cleanNum(discPctRaw);
  const discPrice = cm.discountPrice > 0 ? cleanNum(buy.getRange(row, cm.discountPrice).getValue()) : 0;
  if (unitCost <= 0 && unitSell <= 0 && discPrice <= 0) return;

  const pctToWrite = (String(discPctRaw).trim() !== "" && discPctNum > 0)
    ? (discPctNum < 1 ? Math.round(discPctNum * 100) : discPctNum)
    : ((unitSell > 0 && discPrice > 0 && discPrice < unitSell) ? Math.round(((unitSell - discPrice) / unitSell) * 100) : "");

  const pLast = Math.max(priceSheet.getLastRow(), 2);
  const pRows = priceSheet.getRange(2, 1, pLast - 1, 1).getValues();
  const pFound = findPriceSheetRow_(pRows, rawName, size);
  const pr = pFound !== -1 ? pFound : findNextEmptyRow(priceSheet, 1, 2);

  if (pFound === -1) priceSheet.getRange(pr, 1).setValue(size ? (rawName + " " + size) : rawName);
  if (qty > 0) priceSheet.getRange(pr, 2).setValue(qty);
  if (unitCost > 0) priceSheet.getRange(pr, 3).setValue(unitCost);
  if (unitSell > 0) priceSheet.getRange(pr, 4).setValue(unitSell);
  priceSheet.getRange(pr, 5).setValue(pctToWrite);
  if (!priceSheet.getRange(pr, 6).getFormula()) {
    priceSheet.getRange(pr, 6).setFormula('=IFERROR(IF(D' + pr + '="","",IF(OR(E' + pr + '="",E' + pr + '=0),D' + pr + ',ROUND(D' + pr + '*(1-IF(E' + pr + '>=1,E' + pr + '/100,E' + pr + ')),0))),"")');
  }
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
    const sRows = salesSheet.getRange(5, 1, salesSheet.getLastRow() - 4, 20).getValues();
    let curStatus = "";
    sRows.forEach(r => {
      const pName = String(r[6] || "").trim(); // Col G (7)
      if (!pName || pName.indexOf("সর্বমোট") !== -1) return;
      if (String(r[18] || "").trim()) curStatus = String(r[18] || "").trim().toLowerCase(); // Col S (19)
      if (curStatus.indexOf("cancel") !== -1 || curStatus.indexOf("ক্যানসেল") !== -1 || curStatus.indexOf("return") !== -1) return;
      const qty = Math.max(1, cleanNum(r[7])); // Col H (8)
      const unitP = cleanNum(r[8]);            // Col I (9)
      const itemTot = cleanNum(r[9]) || (qty * unitP); // Col J (10)
      const k = normTxt(pName);
      const sz = extractSizeToken(pName);
      if (!soldMap[k]) soldMap[k] = { qty: 0, rev: 0, sz };
      soldMap[k].qty += qty;
      soldMap[k].rev += itemTot;
    });
  }

  const bLast = buy.getLastRow();
  const bRows = buy.getRange(5, 1, bLast - 4, Math.max(cm.name, cm.size || 0)).getValues();
  // Distribute sold qty across lots FIFO (oldest lot first) without exceeding bought qty
  const remainingToAssign = {};
  Object.keys(soldMap).forEach(k => {
    remainingToAssign[k] = { qty: soldMap[k].qty, rev: soldMap[k].rev, sz: soldMap[k].sz };
  });

  bRows.forEach((r, idx) => {
    const rawName = String(r[cm.name - 1] || "").trim();
    if (!rawName || rawName.indexOf("সর্বমোট") !== -1) return;
    const boughtQty = cleanNum(buy.getRange(5 + idx, cm.qty).getValue());
    const pKey = normTxt(rawName);
    const pSz = extractSizeToken(rawName);
    let matchKey = remainingToAssign[pKey] ? pKey : Object.keys(remainingToAssign).find(k => {
      if (!k || !pKey) return false;
      const kSz = remainingToAssign[k].sz;
      if (pSz && kSz && pSz !== kSz) return false;
      return k.indexOf(pKey) !== -1 || pKey.indexOf(k) !== -1;
    });

    let assignQty = 0;
    let assignRev = 0;
    if (matchKey && remainingToAssign[matchKey].qty > 0) {
      const avail = remainingToAssign[matchKey];
      assignQty = boughtQty > 0 ? Math.min(boughtQty, avail.qty) : avail.qty;
      const avgRev = avail.qty > 0 ? (avail.rev / avail.qty) : 0;
      assignRev = Math.round(assignQty * avgRev);
      avail.qty -= assignQty;
      avail.rev -= assignRev;
    }
    if (cm.sold > 0) buy.getRange(5 + idx, cm.sold).setValue(assignQty).setNumberFormat("#,##0");
    if (cm.soldRev > 0) buy.getRange(5 + idx, cm.soldRev).setValue(assignRev).setNumberFormat("#,##0");
  });
}

function collectAllSheetData() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const master = ss.getSheetByName("মাস্টার প্রোডাক্ট ও স্টক");
  const priceSheet = ss.getSheetByName("বিক্রয়মূল্য (প্রতি ইউনিট)");
  const salesSheet = ss.getSheetByName("কাস্টমার ও বিক্রয় লগ");
  const pkgSheet = ss.getSheetByName("প্যাকেজিং ও অন্যান্য খরচ");
  const mktSheet = ss.getSheetByName("মার্কেটিং ও অ্যাড ট্র্যাকার");
  const buySheet = getPurchaseSheet(ss);

  const priceMap = {};
  if (priceSheet && priceSheet.getLastRow() >= 2) {
    priceSheet.getRange(2, 1, priceSheet.getLastRow() - 1, 4).getValues().forEach(r => {
      const n = String(r[0] || "").trim().toLowerCase();
      const sp = cleanNum(r[3]);
      if (n && sp > 0) priceMap[n] = sp;
    });
  }

  const normProdKey = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const buyInfoMap = {};
  if (buySheet && buySheet.getLastRow() >= 5) {
    const bcm = getBuyColMap(buySheet);
    const maxCol = Math.max(27, buySheet.getLastColumn());
    buySheet.getRange(5, 1, buySheet.getLastRow() - 4, maxCol).getValues().forEach(r => {
      const rawBn = String(r[bcm.name - 1] || "").trim();
      if (!rawBn || rawBn.indexOf("সর্বমোট") !== -1) return;
      const kRaw = normProdKey(rawBn);
      const bs = bcm.size > 0 ? String(r[bcm.size - 1] || "").trim() : "";
      const cat = bcm.category > 0 ? String(r[bcm.category - 1] || "").trim() : "";
      const sp = bcm.sell > 0 ? cleanNum(r[bcm.sell - 1]) : 0;
      const dp = bcm.discountPrice > 0 ? cleanNum(r[bcm.discountPrice - 1]) : 0;

      const images = [bcm.img1, bcm.img2, bcm.img3, bcm.img4, bcm.img5]
        .map(c => (c > 0 ? String(r[c - 1] || "").trim() : ""))
        .filter(u => u && /^https?:\/\//i.test(u));

      const botImages = [bcm.botImg1, bcm.botImg2, bcm.botImg3]
        .map(c => (c > 0 ? String(r[c - 1] || "").trim() : ""))
        .filter(u => u && /^https?:\/\//i.test(u));

      const botVideoRaw = bcm.botVideo > 0 ? String(r[bcm.botVideo - 1] || "").trim() : "";
      const botVideo = /^https?:\/\//i.test(botVideoRaw) ? botVideoRaw : "";

      const prev = buyInfoMap[kRaw] || { size: "", category: "", sellPrice: 0, discountPrice: 0, images: [], botImages: [], botVideo: "" };
      buyInfoMap[kRaw] = {
        size: bs || prev.size,
        category: cat || prev.category,
        sellPrice: sp > 0 ? sp : prev.sellPrice,
        discountPrice: (dp > 0 && sp > 0 && dp < sp) ? dp : prev.discountPrice,
        images: images.length ? images : prev.images,
        botImages: botImages.length ? botImages : prev.botImages,
        botVideo: botVideo || prev.botVideo
      };
    });
  }

  const products = [];
  if (master && master.getLastRow() >= 5) {
    const mLastCol = Math.max(31, master.getLastColumn());
    const mHeaders = master.getRange(3, 1, 1, mLastCol).getValues()[0].map(v => String(v || "").trim());
    const mCol = (sub, defIdx) => {
      const idx = mHeaders.findIndex(h => h.indexOf(sub) !== -1);
      return idx !== -1 ? idx : defIdx;
    };
    const mSkuIdx = mCol("SKU", 1);
    const mBrandIdx = mCol("ব্র্যান্ড", 2);
    const mNameIdx = mCol("প্রোডাক্টের নাম", 3);
    const mCostIdx = mCol("গড় ক্রয়মূল্য", 7);
    const mTargetIdx = mCol("গড় বিক্রয়মূল্য (টার্গেট)", 9);
    const mStockIdx = mCol("স্টকে বাকি", 14);
    const mAvgSellIdx = (() => { const idx = mHeaders.findIndex(h => h.indexOf("গড় বিক্রয়মূল্য") !== -1 && h.indexOf("টার্গেট") === -1); return idx !== -1 ? idx : 16; })();
    const mRegSellIdx = mCol("বিক্রয়মূল্য ১", 19);
    const mReorderIdx = mCol("রি-অর্ডার লেভেল", 28);

    master.getRange(5, 1, master.getLastRow() - 4, mLastCol).getValues().forEach(r => {
      const sku = String(r[mSkuIdx] || "").trim();
      const prodName = String(r[mNameIdx] || "").trim();
      if (!prodName || !sku) return;
      if (prodName.indexOf("সর্বমোট") !== -1 || prodName.indexOf("মোট হিসাব") !== -1) return;

      const brand = String(r[mBrandIdx] || "").trim();
      const costPrice = cleanNum(r[mCostIdx]);
      const targetSell = cleanNum(r[mTargetIdx]);
      const stock = Math.max(0, Math.round(cleanNum(r[mStockIdx])));
      const avgRealizedSell = cleanNum(r[mAvgSellIdx]);
      const regSell = cleanNum(r[mRegSellIdx]);
      const reorder = cleanNum(r[mReorderIdx]) || 1;

      const pk = normProdKey(prodName);
      const info = buyInfoMap[pk] || { size: "", category: "", sellPrice: 0, discountPrice: 0, images: [], botImages: [], botVideo: "" };
      const sellPrice = info.sellPrice || targetSell || priceMap[prodName.toLowerCase()] || regSell || avgRealizedSell || 0;
      const offerPrice = (info.discountPrice > 0 && sellPrice > 0 && info.discountPrice < sellPrice) ? info.discountPrice : null;
      const szM = prodName.match(/(\d+\s*(?:ml|gm|g|pcs|pc|pack|tablets|tab))/i);
      const size = info.size || (szM ? szM[1] : "");

      products.push({
        sku,
        brand,
        category: info.category || "Other",
        name: prodName,
        size,
        stock,
        costPrice,
        price: sellPrice,
        offerPrice,
        lowStockThreshold: reorder,
        image: info.images[0] || "",
        images: info.images,
        botImages: info.botImages,
        botVideo: info.botVideo
      });
    });
  }

  const sales = [];
  if (salesSheet && salesSheet.getLastRow() >= 5) {
    let lastOrd = { date: "", orderRef: "", customerName: "Customer", phone: "", address: "", deliveryCharge: 0, total: 0, paymentMethod: "COD", deliveryStatus: "", tracking: "Sheet" };
    salesSheet.getRange(5, 1, salesSheet.getLastRow() - 4, 20).getValues().forEach(r => {
      const prodName = String(r[6] || "").trim(); // Col G (7)
      if (!prodName || prodName.indexOf("সর্বমোট") !== -1) return;
      const rawRef = String(r[2] || "").trim();   // Col C (3)
      if (rawRef.indexOf("সর্বমোট") !== -1) return;
      const dt = r[1] instanceof Date ? Utilities.formatDate(r[1], "Asia/Dhaka", "yyyy-MM-dd") : String(r[1] || "").trim();
      if (rawRef) {
        lastOrd = {
          date: dt || lastOrd.date,
          orderRef: rawRef,
          customerName: String(r[3] || "Customer").trim(),
          phone: String(r[4] || "").trim(),
          address: String(r[5] || "").trim(),
          deliveryCharge: cleanNum(r[12]),                                // Col M (13)
          total: cleanNum(r[14]) || cleanNum(r[13]) || cleanNum(r[9]),    // Col O / N / J
          paymentMethod: String(r[15] || "COD").trim(),                   // Col P (16)
          deliveryStatus: String(r[18] || "").trim(),                     // Col S (19)
          tracking: String(r[19] || "Sheet").trim()                       // Col T (20)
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
        qty: Math.max(1, cleanNum(r[7])),          // Col H (8)
        unitPrice: cleanNum(r[8]),                 // Col I (9)
        itemTotal: cleanNum(r[9]),                 // Col J (10)
        deliveryCharge: rawRef ? lastOrd.deliveryCharge : 0,
        total: lastOrd.total,
        paymentMethod: String(r[15] || lastOrd.paymentMethod).trim(),
        deliveryStatus: String(r[18] || lastOrd.deliveryStatus).trim(),
        tracking: String(r[19] || lastOrd.tracking).trim()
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
          // Write A..J (1..10), M..P (13..16), S..T (19..20), preserving formula columns K, L, Q, R
          salesSheet.getRange(r, 1, 1, 10).setValues([[
            idx === 0 ? (startR - 4) : "",
            idx === 0 ? dt : "",
            idx === 0 ? (body.orderRef || "") : "",
            idx === 0 ? (body.customerName || body.customer || "") : "",
            idx === 0 ? (body.phone || "") : "",
            idx === 0 ? (body.address || "") : "",
            it.name || "",
            qty,
            unitSell,
            itemTotal
          ]]);
          salesSheet.getRange(r, 13, 1, 4).setValues([[
            idx === 0 ? deliv : "",
            idx === 0 ? grandTotal : "",
            idx === 0 ? grandTotal : "",
            idx === 0 ? (body.paymentMethod || "COD") : ""
          ]]);
          salesSheet.getRange(r, 19, 1, 2).setValues([[
            idx === 0 ? (body.deliveryStatus || "পেন্ডিং") : "",
            idx === 0 ? (body.tracking || body.channel || "Website") : ""
          ]]);
          // Ensure row-level formulas exist in K, L, Q, R if copied from row 5
          if (r > 5) {
            [11, 12, 17, 18].forEach(col => {
              const src = salesSheet.getRange(5, col);
              if (src.getFormula() && !salesSheet.getRange(r, col).getFormula()) {
                src.copyTo(salesSheet.getRange(r, col));
              }
            });
          }
        });

        if (count > 1) {
          [1, 2, 3, 4, 5, 6, 13, 14, 15, 16, 17, 18, 19, 20].forEach(col => {
            salesSheet.getRange(startR, col, count, 1).mergeVertically().setVerticalAlignment("middle");
          });
        }
      }
      syncSoldQtyToPurchaseLog(ss);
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
        const unitSell = Number(l.sellPrice || 0);

        buySheet.getRange(r, 1).setValue(r - 4);
        buySheet.getRange(r, 2).setValue(dt);
        buySheet.getRange(r, 3).setValue(l.batchNo || "New-Lot");
        buySheet.getRange(r, cm.name).setValue(l.productName || "");
        if (cm.size > 0 && l.size) buySheet.getRange(r, cm.size).setValue(l.size);
        buySheet.getRange(r, cm.qty).setValue(qty);
        buySheet.getRange(r, cm.cost).setValue(unitCost);
        if (unitSell > 0 && cm.sell > 0) buySheet.getRange(r, cm.sell).setValue(unitSell);
        if (cm.sold > 0) buySheet.getRange(r, cm.sold).setValue(0);
        if (cm.soldRev > 0) buySheet.getRange(r, cm.soldRev).setValue(0);
        buySheet.getRange(r, cm.supplier).setValue(l.supplier || "");
        buySheet.getRange(r, cm.payment).setValue("পরিশোধিত");

        // Ensure formula columns (E, J, K, M, O, P) are copied from Row 5 if empty
        if (r > 5) {
          [cm.category, cm.discountPrice, cm.totCost, cm.totSell, cm.remaining, cm.unitProfit, cm.margin].forEach(col => {
            if (col > 0 && !buySheet.getRange(r, col).getFormula()) {
              const src = buySheet.getRange(5, col);
              if (src.getFormula()) src.copyTo(buySheet.getRange(r, col));
            }
          });
        }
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
      syncSoldQtyToPurchaseLog(ss);
    }

    if ((body.action === "PRODUCT_PRICE_UPDATE" || body.action === "PRODUCT_SYNC") && Array.isArray(body.products)) {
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
              const pRow = 2 + i;
              const regP = Number(p.price) || sell;
              if (Number(p.costPrice) > 0) priceSheet.getRange(pRow, 3).setValue(Number(p.costPrice));
              if (regP > 0) priceSheet.getRange(pRow, 4).setValue(regP);
              if (Number(p.offerPrice) > 0 && regP > 0 && Number(p.offerPrice) < regP) {
                const pctVal = Number(p.discountPercent) > 0 ? Number(p.discountPercent) : Math.round(((regP - Number(p.offerPrice)) / regP) * 100);
                priceSheet.getRange(pRow, 5).setValue(pctVal);
              } else {
                priceSheet.getRange(pRow, 5).setValue("");
              }
              if (!priceSheet.getRange(pRow, 6).getFormula()) {
                priceSheet.getRange(pRow, 6).setFormula('=IFERROR(IF(D' + pRow + '="","",IF(OR(E' + pRow + '="",E' + pRow + '=0),D' + pRow + ',ROUND(D' + pRow + '*(1-IF(E' + pRow + '>=1,E' + pRow + '/100,E' + pRow + ')),0))),"")');
              }
              break;
            }
          }
        });
      }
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
              const regP = Number(p.price) || sell;
              if (regP > 0 && bcm.sell > 0) buySheet.getRange(rowNum, bcm.sell).setValue(regP);
              if (bcm.discountPct > 0) {
                if (Number(p.offerPrice) > 0 && regP > 0 && Number(p.offerPrice) < regP) {
                  const pctVal = Number(p.discountPercent) > 0 ? Number(p.discountPercent) : Math.round(((regP - Number(p.offerPrice)) / regP) * 100);
                  buySheet.getRange(rowNum, bcm.discountPct).setValue(pctVal);
                } else {
                  buySheet.getRange(rowNum, bcm.discountPct).setValue("");
                }
              }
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
            if (body.deliveryStatus) salesSheet.getRange(5 + i, 19).setValue(body.deliveryStatus); // Col S (19)
            if (body.tracking) salesSheet.getRange(5 + i, 20).setValue(body.tracking);            // Col T (20)
            break;
          }
        }
      }
    }

    return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) })).setMimeType(ContentService.MimeType.JSON);
  }
}
