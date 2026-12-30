/** THEO DÕI BÁO GIÁ — trạng thái chăm sóc khách sau khi gửi báo giá (chỉ dùng nội bộ, không in ra PDF/Excel). */

export type QuoteStatus = "cho_kq" | "da_dieu_chinh" | "da_chot" | "khong_chot";

export const QUOTE_STATUSES: { id: QuoteStatus; label: string }[] = [
  { id: "cho_kq", label: "Đã báo giá, chờ KQ" },
  { id: "da_dieu_chinh", label: "Đã điều chỉnh theo KH" },
  { id: "da_chot", label: "Đã chốt" },
  { id: "khong_chot", label: "Không chốt" },
];

/** Báo giá chưa ai đánh dấu — không tự coi là đã gửi khách */
export const NO_STATUS_LABEL = "Chưa cập nhật";

export interface QuoteTracking {
  status: QuoteStatus | null;
  note: string;
  /** Nhật ký đổi trạng thái, mới nhất trước */
  log: { at: string; status: QuoteStatus | null }[];
}

export const isQuoteStatus = (v: unknown): v is QuoteStatus => QUOTE_STATUSES.some((s) => s.id === v);
export const statusLabel = (s: QuoteStatus | null) => QUOTE_STATUSES.find((x) => x.id === s)?.label ?? NO_STATUS_LABEL;

const MAX_LOG = 50;

/** Quá số ngày này mà chưa chốt thì tự coi là không chốt */
export const EXPIRE_DAYS = 30;

/**
 * Trạng thái đang áp dụng. Tính lúc xem chứ không ghi vào dữ liệu, nên luôn đúng ngày và chọn lại được.
 * 30 ngày tính từ lúc xuất báo giá, hoặc từ lần chọn trạng thái gần nhất nếu có.
 */
export function currentStatus(q: { createdAt: string; tracking?: QuoteTracking }, now = Date.now()): { status: QuoteStatus | null; expiredAt: string | null } {
  const status = q.tracking?.status ?? null;
  if (status === "da_chot" || status === "khong_chot") return { status, expiredAt: null };
  const end = new Date(q.tracking?.log[0]?.at ?? q.createdAt).getTime() + EXPIRE_DAYS * 86_400_000;
  return now >= end ? { status: "khong_chot", expiredAt: new Date(end).toISOString() } : { status, expiredAt: null };
}

export function applyTracking(cur: QuoteTracking | undefined, patch: { status?: QuoteStatus | null; note?: string }, at: string): QuoteTracking {
  const base = cur ?? { status: null, note: "", log: [] };
  const status = patch.status === undefined ? base.status : patch.status;
  return {
    status,
    note: patch.note === undefined ? base.note : patch.note.trim().slice(0, 1000),
    // Chọn lại cùng trạng thái vẫn ghi nhật ký: đó là cách tính lại 30 ngày cho báo giá đã quá hạn
    log: patch.status === undefined ? base.log : [{ at, status }, ...base.log].slice(0, MAX_LOG),
  };
}
