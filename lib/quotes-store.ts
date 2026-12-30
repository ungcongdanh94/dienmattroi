import fs from "fs";
import path from "path";
import type { QuoteExportData } from "./quote-export";
import type { QuoteTracking } from "./quote-status";
import { applyQuoteBackfill } from "./quote-backfills";

/** ⚠️ Cùng lưu ý như catalog-store.ts / projects-store.ts: cần Railway Volume
 * mount vào /app/data để lịch sử báo giá không bị mất khi deploy lại. */

export interface QuoteRecord {
  id: string;
  createdAt: string; // ISO date
  /** Lần sửa gần nhất trong /admin (nếu có) */
  updatedAt?: string;
  /** Trạng thái theo dõi khách (chưa có = chưa cập nhật) */
  tracking?: QuoteTracking;
  quoteCode: string;
  customerName: string;
  customerPhone: string;
  siteAddress: string;
  systemType: string;
  pvSizeKwp: number;
  panelBrand: string;
  inverterBrand: string;
  batteryBrand: string | null;
  totalPaymentVnd: number;
  exportKind: "png" | "pdf" | "xlsx";
  /** Toàn bộ nội dung báo giá lúc xuất, để mở lại / xuất lại file sau này. Bản ghi cũ không có. */
  snapshot?: QuoteExportData;
}

/** Dòng hiển thị trong lịch sử: bỏ snapshot (nặng) khỏi danh sách, chỉ báo có/không. */
export type QuoteListItem = Omit<QuoteRecord, "snapshot"> & { hasSnapshot: boolean };

const DATA_DIR = path.join(process.cwd(), "data");
const QUOTES_PATH = path.join(DATA_DIR, "quotes.json");
const MAX_RECORDS = 2000; // tránh file phình vô hạn

export function getQuotes(): QuoteRecord[] {
  try {
    if (!fs.existsSync(QUOTES_PATH)) return [];
    const raw = fs.readFileSync(QUOTES_PATH, "utf-8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(applyQuoteBackfill) : [];
  } catch {
    return [];
  }
}

export function appendQuote(record: QuoteRecord): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const list = getQuotes();
  list.unshift(record); // mới nhất lên đầu
  const trimmed = list.slice(0, MAX_RECORDS);
  fs.writeFileSync(QUOTES_PATH, JSON.stringify(trimmed, null, 2), "utf-8");
}

/** Sửa 1 báo giá theo id. Ghi qua file tạm rồi đổi tên để không hỏng dữ liệu nếu bị ngắt giữa chừng. */
export function updateQuote(id: string, change: (q: QuoteRecord) => QuoteRecord): QuoteRecord | null {
  const list = getQuotes();
  const i = list.findIndex((q) => q.id === id);
  if (i < 0) return null;
  list[i] = change(list[i]);
  const tmp = `${QUOTES_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2), "utf-8");
  fs.renameSync(tmp, QUOTES_PATH);
  return list[i];
}

export function getQuoteSnapshot(id: string): QuoteExportData | null {
  return getQuotes().find((q) => q.id === id)?.snapshot ?? null;
}
