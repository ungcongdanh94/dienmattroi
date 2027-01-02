/**
 * SỬA BÁO GIÁ ĐÃ LƯU
 * ----------------------------------------------------------------
 * Hàm thuần, dùng chung cho màn hình sửa (/admin) và API — server luôn tính lại tổng tiền, không tin số gửi lên.
 * Bảng kê (items) là nguồn số lượng; phần "cấu hình thiết bị" và kWp được đồng bộ theo.
 */

import {
  findCabinetTier,
  MOUNTING_FACTOR,
  PHASE_LABEL,
  type BatterySpec,
  type InverterKind,
  type InverterSpec,
  type MountingType,
  type OtherPricing,
  type PanelSpec,
  type Phase,
} from "./catalog-types";
import type { QuoteExportData } from "./quote-export";
import { subtotal, totalAfterDiscount, type QuoteItem } from "./quote-financials";

export const KIND_LABEL: Record<InverterKind, string> = { on_grid: "Hoà lưới", hybrid: "Hybrid", off_grid: "Off-grid" };

const round1 = (n: number) => Math.round(n * 10) / 10;
const num1 = (n: number) => round1(n).toLocaleString("vi-VN");

const findItem = (d: QuoteExportData, id: string) => d.items.find((it) => it.id === id);

/** Tính lại mọi số phụ thuộc sau khi sửa. `prev` là bản ngay trước lần sửa này. */
export function recalcQuote(next: QuoteExportData, prev: QuoteExportData): QuoteExportData {
  const d: QuoteExportData = { ...next, items: next.items.map((it) => ({ ...it })) };

  // Số lượng thiết bị theo bảng kê
  const inv = findItem(d, "inverter");
  if (inv) d.inverter = { ...d.inverter, qty: inv.qty };
  const bat = findItem(d, "battery");
  d.battery = bat && d.battery ? { ...d.battery, qty: bat.qty } : null;
  const pan = findItem(d, "panel");
  if (d.panel && pan) {
    d.panel = { ...d.panel, qty: pan.qty };
    d.totalKwp = prev.panel && prev.panel.qty === d.panel.qty && prev.panel.wattage === d.panel.wattage
      ? prev.totalKwp
      : round1((d.panel.qty * d.panel.wattage) / 1000);
  }

  // Báo giá chỉ lưu trữ: 2 ô đầu ghi kWh / kW
  if (!d.panel && d.kpiTiles) {
    const kwh = d.battery ? d.battery.qty * d.battery.moduleKwh : 0;
    const oldKwh = prev.battery ? prev.battery.qty * prev.battery.moduleKwh : 0;
    const kw = d.inverter.qty * d.inverter.capacityKw;
    d.kpiTiles = [{ ...d.kpiTiles[0], value: num1(kwh) }, { ...d.kpiTiles[1], value: num1(kw) }];
    if (kwh !== oldKwh) d.subtitle = d.subtitle?.replace(`${num1(oldKwh)} kWh`, `${num1(kwh)} kWh`);
  }

  d.subtotalVnd = Math.round(subtotal(d.items));
  d.totalPaymentVnd = totalAfterDiscount(d.subtotalVnd, d.discountPercent);
  d.savingsPerYearVnd = d.savingsPerMonthVnd === prev.savingsPerMonthVnd ? prev.savingsPerYearVnd : d.savingsPerMonthVnd * 12;
  return d;
}

/** Hoàn vốn ước tính khi tổng tiền / tiết kiệm đổi: giữ nguyên tỉ lệ suy giảm thiết bị của báo giá gốc. */
export function estimatePayback(d: QuoteExportData, base: QuoteExportData): number | null {
  if (d.totalPaymentVnd === base.totalPaymentVnd && d.savingsPerYearVnd === base.savingsPerYearVnd) return base.paybackYears;
  if (d.savingsPerYearVnd <= 0 || d.totalPaymentVnd <= 0) return null;
  const simple = d.totalPaymentVnd / d.savingsPerYearVnd;
  const baseSimple = base.savingsPerYearVnd > 0 ? base.totalPaymentVnd / base.savingsPerYearVnd : 0;
  const ratio = base.paybackYears && baseSimple > 0 ? base.paybackYears / baseSimple : 1;
  return round1(simple * ratio);
}

const patchItem = (d: QuoteExportData, id: string, patch: Partial<QuoteItem>) =>
  d.items.map((it) => (it.id === id ? { ...it, ...patch } : it));

/** Đổi thiết bị theo bảng giá hiện tại (giữ số lượng). */
export function applyPanel(d: QuoteExportData, p: PanelSpec): QuoteExportData {
  if (!d.panel) return d;
  return recalcQuote(
    {
      ...d,
      panel: { ...d.panel, brand: p.brand, wattage: p.wattage, warranty: p.warranty },
      items: patchItem(d, "panel", { label: `Tấm pin ${p.wattage}Wp`, brandModel: p.brand, unitPriceVnd: p.priceVnd, warranty: p.warranty }),
    },
    d,
  );
}

export function applyInverter(d: QuoteExportData, i: InverterSpec): QuoteExportData {
  const phaseLabel = PHASE_LABEL[i.phase];
  const items = patchItem(d, "inverter", {
    label: `Inverter ${i.capacityKw}kW ${phaseLabel}`,
    brandModel: i.brand,
    unitPriceVnd: i.priceVnd,
    warranty: i.warranty,
  });
  return recalcQuote(
    { ...d, inverter: { ...d.inverter, brand: i.brand, kindLabel: KIND_LABEL[i.kind], phaseLabel, capacityKw: i.capacityKw, warranty: i.warranty }, items },
    d,
  );
}

/** null = bỏ pin lưu trữ khỏi báo giá */
export function applyBattery(d: QuoteExportData, b: BatterySpec | null): QuoteExportData {
  if (!b) return recalcQuote({ ...d, battery: null, items: d.items.filter((it) => it.id !== "battery") }, d);
  const old = findItem(d, "battery");
  const row: QuoteItem = {
    id: "battery",
    label: `${d.panel ? "Pin" : "Pin lưu trữ"} ${b.moduleKwh}kWh`,
    brandModel: b.brand,
    qty: old?.qty ?? 1,
    unit: "bộ",
    unitPriceVnd: b.priceVnd,
    warranty: b.warranty,
  };
  const items = [...d.items];
  if (old) items[items.indexOf(old)] = row;
  else items.splice(items.findIndex((it) => it.id === "inverter") + 1, 0, row);
  return recalcQuote({ ...d, battery: { brand: b.brand, moduleKwh: b.moduleKwh, qty: row.qty, warranty: b.warranty }, items }, d);
}

// ---------- tự tính theo bảng giá ----------

export const MOUNTINGS = Object.keys(MOUNTING_FACTOR) as MountingType[];
export const framePrice = (m: MountingType, op: OtherPricing) => (m === "ap_mai" ? op.framePerKwpApMai : op.framePerKwpGiaDoNghieng);
export const quotePhase = (d: QuoteExportData): Phase =>
  (Object.keys(PHASE_LABEL) as Phase[]).find((p) => PHASE_LABEL[p] === d.inverter.phaseLabel) ?? "1_pha";

type AutoValues = Partial<Pick<QuoteItem, "qty" | "unitPriceVnd" | "brandModel">>;

/** Giá trị "tự động" của 1 dòng — cùng công thức với trang tính toán. Trường nào không có nghĩa là không tự tính được. */
export function autoValues(d: QuoteExportData, it: QuoteItem, op: OtherPricing): AutoValues {
  if (!d.panel) return {};
  const exactKwp = (d.panel.qty * d.panel.wattage) / 1000;
  switch (it.id) {
    case "frame": {
      const m = MOUNTINGS.find((k) => MOUNTING_FACTOR[k].label === it.brandModel);
      return { qty: d.totalKwp, ...(m ? { unitPriceVnd: framePrice(m, op) } : {}) };
    }
    case "dc_cable":
      return { qty: Math.max(1, Math.round(exactKwp * op.dcCableMetersPerKwp)), unitPriceVnd: op.dcCablePerMeter };
    case "ac_cable":
      return { qty: Math.max(1, Math.round(exactKwp * op.acCableMetersPerKwp)), unitPriceVnd: op.acCablePerMeter };
    case "ac_dc_cabinet": {
      const tier = findCabinetTier(op.cabinetTiers, quotePhase(d), exactKwp);
      return { ...(tier ? { unitPriceVnd: tier.priceVnd } : {}), brandModel: `${d.inverter.phaseLabel} · ${d.totalKwp} kWp` };
    }
    case "labor":
      return { qty: d.totalKwp, unitPriceVnd: op.laborPerKwp };
    case "shipping":
      return { unitPriceVnd: op.shippingPerTrip };
    default:
      return {};
  }
}

/** Trường nào của dòng đang để tự động */
export interface RowAuto {
  qty: boolean;
  unitPriceVnd: boolean;
  brandModel: boolean;
  /** Mức tủ điện chọn tay */
  tierId?: string;
}
export type AutoMap = Record<string, RowAuto>;

/** Lúc mở báo giá: số nào trùng kết quả tự tính thì coi là tự động, còn lại giữ nguyên như đã báo khách. */
export function detectAuto(d: QuoteExportData, op: OtherPricing): AutoMap {
  return Object.fromEntries(
    d.items.map((it) => {
      const v = autoValues(d, it, op);
      return [it.id, { qty: v.qty === it.qty, unitPriceVnd: v.unitPriceVnd === it.unitPriceVnd, brandModel: v.brandModel === it.brandModel }];
    }),
  );
}

/** Điền lại các trường đang để tự động rồi tính tổng. */
export function fillAuto(d: QuoteExportData, auto: AutoMap, op: OtherPricing): QuoteExportData {
  const items = d.items.map((it) => {
    const a = auto[it.id];
    if (!a) return it;
    const v = autoValues(d, it, op);
    return {
      ...it,
      qty: a.qty && v.qty !== undefined ? v.qty : it.qty,
      unitPriceVnd: a.unitPriceVnd && v.unitPriceVnd !== undefined ? v.unitPriceVnd : it.unitPriceVnd,
      brandModel: a.brandModel && v.brandModel !== undefined ? v.brandModel : it.brandModel,
    };
  });
  return recalcQuote({ ...d, items }, d);
}

// ---------- kiểm tra dữ liệu ở server ----------

const text = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown, max = 1e12) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), max) : 0;
};

/** Ghép phần được phép sửa vào snapshot đang lưu. Trả về chuỗi nếu dữ liệu sai. */
export function mergeQuoteEdit(saved: QuoteExportData, input: Partial<QuoteExportData>): QuoteExportData | string {
  if (!Array.isArray(input.items) || input.items.length === 0 || input.items.length > 60) return "Bảng kê vật tư không hợp lệ";
  const items: QuoteItem[] = input.items.map((it, i) => ({
    id: text(it?.id, 60) || `row-${i}`,
    label: text(it?.label),
    brandModel: text(it?.brandModel) || "-",
    qty: num(it?.qty, 1e6),
    unit: text(it?.unit, 20),
    unitPriceVnd: Math.round(num(it?.unitPriceVnd)),
    ...(it?.warranty ? { warranty: text(it.warranty) } : {}),
  }));
  if (items.some((it) => !it.label)) return "Có hạng mục chưa ghi tên";
  if (new Set(items.map((it) => it.id)).size !== items.length) return "Bảng kê vật tư bị trùng dòng";
  if (!items.some((it) => it.id === "inverter") || (saved.panel && !items.some((it) => it.id === "panel"))) return "Báo giá phải có tấm pin và inverter";
  const dateStr = text(input.dateStr, 10);
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(dateStr)) return "Ngày báo giá phải có dạng dd/mm/yyyy";

  const p = input.panel;
  const v = input.inverter;
  const b = input.battery;
  const merged: QuoteExportData = {
    ...saved,
    dateStr,
    customerName: text(input.customerName),
    customerPhone: text(input.customerPhone, 40),
    siteAddress: text(input.siteAddress, 300),
    panel: saved.panel && p ? { brand: text(p.brand), wattage: num(p.wattage, 5000), qty: num(p.qty, 1e6), warranty: text(p.warranty) } : saved.panel,
    inverter: v
      ? { brand: text(v.brand), kindLabel: text(v.kindLabel, 40), phaseLabel: text(v.phaseLabel, 40), capacityKw: num(v.capacityKw, 1e5), qty: num(v.qty, 1e6), warranty: text(v.warranty) }
      : saved.inverter,
    battery: b ? { brand: text(b.brand), moduleKwh: num(b.moduleKwh, 1e5), qty: num(b.qty, 1e6), warranty: text(b.warranty) } : null,
    items,
    discountPercent: num(input.discountPercent, 100),
    savingsPerMonthVnd: Math.round(num(input.savingsPerMonthVnd)),
    paybackYears: input.paybackYears === null || input.paybackYears === undefined ? null : round1(num(input.paybackYears, 1000)),
    offsetPercent: input.offsetPercent === null || input.offsetPercent === undefined ? null : round1(num(input.offsetPercent, 1000)),
    ecoNote: text(input.ecoNote, 2000) || undefined,
  };
  // Màn hình sửa đã điền số ở từng dòng; đây chỉ tính lại tổng và đồng bộ cấu hình.
  const done = recalcQuote(merged, saved);
  const subtotalVnd = Math.round(subtotal(items));
  return { ...done, items, subtotalVnd, totalPaymentVnd: totalAfterDiscount(subtotalVnd, done.discountPercent) };
}
