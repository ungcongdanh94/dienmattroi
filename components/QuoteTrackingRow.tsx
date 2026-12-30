"use client";

import { useState } from "react";
import { currentStatus, EXPIRE_DAYS, isQuoteStatus, NO_STATUS_LABEL, QUOTE_STATUSES, statusLabel, type QuoteStatus } from "@/lib/quote-status";
import type { QuoteListItem } from "@/lib/quotes-store";

/** Màu để trong components/ vì Tailwind không quét thư mục lib/ */
const STATUS_CLASS: Record<QuoteStatus, string> = {
  cho_kq: "border-solarblue/40 bg-solarblue/10 text-solarblue",
  da_dieu_chinh: "border-gold bg-gold/20 text-[#7A5200]",
  da_chot: "border-energy/50 bg-energy/10 text-[#17714A]",
  khong_chot: "border-red-200 bg-red-50 text-red-700",
};

export async function saveTracking(id: string, patch: { status?: QuoteStatus | null; note?: string }): Promise<QuoteListItem> {
  const res = await fetch("/api/quotes", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, ...patch }),
  });
  const out = await res.json().catch(() => null);
  if (!res.ok) throw new Error(out?.error || "Không lưu được, vui lòng thử lại");
  return out;
}

/** Ô trạng thái trong bảng: chọn là lưu ngay */
export function StatusCell({ quote, open, onToggle, onSaved }: { quote: QuoteListItem; open: boolean; onToggle: () => void; onSaved: (q: QuoteListItem) => void }) {
  const [pending, setPending] = useState<QuoteStatus | null | undefined>(undefined);
  const [error, setError] = useState("");
  const current = currentStatus(quote);
  const status = pending === undefined ? current.status : pending;
  const note = quote.tracking?.note;

  async function pick(value: string) {
    const next = isQuoteStatus(value) ? value : null;
    setPending(next);
    setError("");
    try {
      onSaved(await saveTracking(quote.id, { status: next }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không lưu được");
    } finally {
      setPending(undefined);
    }
  }

  return (
    <div className="w-48">
      <select
        aria-label={`Trạng thái ${quote.quoteCode}`}
        value={status ?? ""}
        disabled={pending !== undefined}
        onChange={(e) => pick(e.target.value)}
        className={`w-full rounded-lg border px-2 py-1.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-navy/20 ${status ? STATUS_CLASS[status] : "border-line bg-white text-ink/60"}`}
      >
        <option value="">{NO_STATUS_LABEL}</option>
        {QUOTE_STATUSES.map((s) => (
          <option key={s.id} value={s.id}>{s.label}</option>
        ))}
      </select>
      {current.expiredAt && pending === undefined && <p className="mt-1 text-[11px] text-red-700">Tự động: quá {EXPIRE_DAYS} ngày chưa chốt</p>}
      <button type="button" onClick={onToggle} aria-expanded={open} className="mt-1 block w-full truncate text-left text-xs text-ink/55 hover:text-navy hover:underline">
        {note || "+ Ghi chú"}
      </button>
      {error && <p role="alert" className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}

/** Phần mở rộng dưới dòng báo giá: ghi chú + nhật ký */
export function TrackingDetails({ quote, onSaved, onClose }: { quote: QuoteListItem; onSaved: (q: QuoteListItem) => void; onClose: () => void }) {
  const [note, setNote] = useState(quote.tracking?.note ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const log = quote.tracking?.log ?? [];
  const { expiredAt } = currentStatus(quote);

  async function save() {
    setSaving(true);
    setError("");
    try {
      onSaved(await saveTracking(quote.id, { note }));
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không lưu được");
      setSaving(false);
    }
  }

  return (
    <div className="grid max-w-3xl gap-5 sm:grid-cols-2">
      <div>
        <label className="block text-xs text-ink/55">
          Ghi chú theo dõi (nội bộ, không in ra báo giá)
          <textarea
            rows={3}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="vd. Khách xin giảm 3%, hẹn gọi lại thứ Sáu"
            className="mt-1 w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink focus:border-navy focus:outline-none"
          />
        </label>
        {error && <p role="alert" className="mt-1 text-xs text-red-600">{error}</p>}
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={save} disabled={saving} className="rounded-md bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
            {saving ? "Đang lưu…" : "Lưu ghi chú"}
          </button>
          <button type="button" onClick={onClose} className="px-3 py-1.5 text-xs font-medium text-ink/60">Đóng</button>
        </div>
      </div>
      <div>
        <p className="text-xs text-ink/55">Nhật ký trạng thái</p>
        {log.length === 0 && !expiredAt ? (
          <p className="mt-1 text-sm text-ink/45">Chưa đổi trạng thái lần nào.</p>
        ) : (
          <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto text-sm">
            {expiredAt && (
              <li>
                <span className="text-ink/50">{new Date(expiredAt).toLocaleString("vi-VN")}</span> · Không chốt (tự động sau {EXPIRE_DAYS} ngày)
              </li>
            )}
            {log.map((l) => (
              <li key={l.at}>
                <span className="text-ink/50">{new Date(l.at).toLocaleString("vi-VN")}</span> · {statusLabel(l.status)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
