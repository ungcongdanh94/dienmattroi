/**
 * KHÔI PHỤC CHI TIẾT BÁO GIÁ CŨ
 * ----------------------------------------------------------------
 * Báo giá xuất trước khi có tính năng lưu snapshot thì không mở lại được trong /admin.
 * Mỗi mục dưới đây chép lại nội dung từ file PDF gốc và được ghép vào đúng bản ghi cũ khi đọc lịch sử.
 * Chỉ ghép khi trùng CẢ mã báo giá lẫn tổng tiền, và bản ghi chưa có snapshot — không tạo dòng mới, không đè dữ liệu đã có.
 */

import type { QuoteExportData } from "./quote-export";
import type { QuoteRecord } from "./quotes-store";
import { COMPANY } from "./site-data";

const BACKFILLS: QuoteExportData[] = [
  // Nguồn: bao-gia-CT261019-261.pdf, ngày 19/10/2026
  {
    quoteCode: "CT261019-261",
    dateStr: "19/10/2026",
    customerName: "",
    customerPhone: "",
    siteAddress: "",
    systemLabel: "Hybrid",
    panel: { brand: "AIKO", wattage: 655, qty: 15, warranty: "Hiệu suất 30 năm / Vật lý 15 năm" },
    inverter: { brand: "Hoymiles", kindLabel: "Hybrid", phaseLabel: "1 pha", capacityKw: 8, qty: 1, warranty: "10 năm" },
    battery: { brand: "Hoymiles", moduleKwh: 16, qty: 1, warranty: "10 năm" },
    totalKwp: 9.8,
    savingsPerMonthVnd: 4_130_018,
    savingsPerYearVnd: 49_560_216,
    paybackYears: 3.1,
    offsetPercent: 82.6,
    items: [
      { id: "panel", label: "Tấm pin 655Wp", brandModel: "AIKO", qty: 15, unit: "tấm", unitPriceVnd: 2_820_000, warranty: "Hiệu suất 30 năm / Vật lý 15 năm" },
      { id: "inverter", label: "Inverter 8kW 1 pha", brandModel: "Hoymiles", qty: 1, unit: "bộ", unitPriceVnd: 29_200_000, warranty: "10 năm" },
      { id: "battery", label: "Pin 16kWh", brandModel: "Hoymiles", qty: 1, unit: "bộ", unitPriceVnd: 49_600_000, warranty: "10 năm" },
      { id: "frame", label: "Khung/giá đỡ", brandModel: "Áp mái tôn/mái dốc có sẵn", qty: 9.8, unit: "kWp", unitPriceVnd: 800_000 },
      { id: "dc_cable", label: "Cáp DC (dự toán)", brandModel: "-", qty: 150, unit: "m", unitPriceVnd: 25_000 },
      { id: "ac_cable", label: "Cáp AC (dự toán)", brandModel: "-", qty: 30, unit: "m", unitPriceVnd: 40_000 },
      { id: "ac_dc_cabinet", label: "Tủ điện AC/DC", brandModel: "1 pha · 9.8 kWp", qty: 1, unit: "hệ", unitPriceVnd: 6_000_000 },
      { id: "labor", label: "Nhân công", brandModel: "-", qty: 9.8, unit: "kWp", unitPriceVnd: 1_000_000 },
      { id: "shipping", label: "Vận chuyển", brandModel: "-", qty: 1, unit: "chuyến", unitPriceVnd: 2_000_000 },
    ],
    subtotalVnd: 151_690_000,
    discountPercent: 0,
    totalPaymentVnd: 151_690_000,
    showPrices: true,
    company: COMPANY,
  },
];

export function applyQuoteBackfill(record: QuoteRecord): QuoteRecord {
  if (record.snapshot) return record;
  const snapshot = BACKFILLS.find(
    (b) => b.quoteCode === record.quoteCode && b.totalPaymentVnd === record.totalPaymentVnd,
  );
  return snapshot ? { ...record, pvSizeKwp: snapshot.totalKwp, snapshot } : record;
}
