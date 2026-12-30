"use client";

import { useEffect, useState } from "react";
import { PHASE_LABEL, type EquipmentCatalog } from "@/lib/catalog-types";
import { applyBattery, applyInverter, applyPanel, estimatePayback, KIND_LABEL, recalcQuote } from "@/lib/quote-edit";
import type { QuoteExportData } from "@/lib/quote-export";
import { itemTotal, type QuoteItem } from "@/lib/quote-financials";
import type { QuoteListItem } from "@/lib/quotes-store";

const vnd = (n: number) => `${Math.round(n).toLocaleString("vi-VN")} đ`;
const FIELD = "w-full rounded-lg border border-line bg-white px-3 py-2 text-sm focus:border-navy focus:outline-none focus:ring-2 focus:ring-navy/10";
/** Dòng thiết bị chính: tên lấy theo thiết bị đã chọn, không xoá trực tiếp trong bảng kê */
const EQUIPMENT_IDS = ["panel", "inverter", "battery"];

interface Props {
  quote: QuoteListItem;
  catalog: EquipmentCatalog;
  onClose: () => void;
  onSaved: (q: QuoteListItem) => void;
}

export default function QuoteEditor({ quote, catalog, onClose, onSaved }: Props) {
  const [base, setBase] = useState<QuoteExportData | null>(null);
  const [data, setData] = useState<QuoteExportData | null>(null);
  const [customer, setCustomer] = useState({ customerName: quote.customerName, customerPhone: quote.customerPhone, siteAddress: quote.siteAddress });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!quote.hasSnapshot) return;
    fetch(`/api/quotes?id=${encodeURIComponent(quote.id)}`)
      .then(async (r) => {
        if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || "Không tải được báo giá");
        return r.json();
      })
      .then((d: QuoteExportData) => {
        setBase(d);
        setData(d);
      })
      .catch((e: Error) => setError(e.message));
  }, [quote.id, quote.hasSnapshot]);

  // Khoá cuộn trang nền khi đang mở
  useEffect(() => {
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = old;
    };
  }, []);

  function change(fn: (d: QuoteExportData) => QuoteExportData) {
    if (!base) return;
    setDirty(true);
    setData((d) => {
      if (!d) return d;
      const next = recalcQuote(fn(d), d);
      const moneyChanged = next.totalPaymentVnd !== d.totalPaymentVnd || next.savingsPerYearVnd !== d.savingsPerYearVnd;
      return moneyChanged ? { ...next, paybackYears: estimatePayback(next, base) } : next;
    });
  }
  const setItem = (id: string, patch: Partial<QuoteItem>) =>
    change((d) => ({ ...d, items: d.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) }));

  function close() {
    if (!dirty || window.confirm("Bỏ các thay đổi chưa lưu?")) onClose();
  }

  async function save() {
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/quotes", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: quote.id, data: { ...(data ?? {}), ...customer } }),
      });
      const out = await res.json().catch(() => null);
      if (!res.ok) throw new Error(out?.error || "Không lưu được, vui lòng thử lại");
      onSaved(out);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không lưu được, vui lòng thử lại");
      setSaving(false);
    }
  }

  const setCust = (patch: Partial<typeof customer>) => {
    setDirty(true);
    setCustomer((c) => ({ ...c, ...patch }));
  };

  const equipmentChanged =
    !!data &&
    !!base &&
    (data.totalKwp !== base.totalKwp ||
      data.inverter.capacityKw * data.inverter.qty !== base.inverter.capacityKw * base.inverter.qty ||
      (data.battery ? data.battery.qty * data.battery.moduleKwh : 0) !== (base.battery ? base.battery.qty * base.battery.moduleKwh : 0));
  const loading = quote.hasSnapshot && !data;

  return (
    <div className="fixed inset-0 z-50 flex justify-center bg-ink/50 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="quote-editor-title">
      <div className="flex w-full max-w-4xl flex-col overflow-hidden bg-surface sm:rounded-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-line bg-white px-5 py-3">
          <div>
            <h2 id="quote-editor-title" className="font-display text-lg font-semibold text-navy">Sửa báo giá</h2>
            <p className="font-mono text-xs text-ink/50">{quote.quoteCode}</p>
          </div>
          <button type="button" onClick={close} className="rounded-lg px-3 py-2 text-sm font-medium text-ink/60 hover:bg-surface">
            Đóng
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          <Section title="Khách hàng">
            <div className="grid gap-3 sm:grid-cols-2">
              <Labeled label="Tên khách hàng">
                <input className={FIELD} value={customer.customerName} onChange={(e) => setCust({ customerName: e.target.value })} />
              </Labeled>
              <Labeled label="Điện thoại">
                <input className={FIELD} inputMode="tel" value={customer.customerPhone} onChange={(e) => setCust({ customerPhone: e.target.value })} />
              </Labeled>
              <Labeled label="Địa chỉ công trình">
                <input className={FIELD} value={customer.siteAddress} onChange={(e) => setCust({ siteAddress: e.target.value })} />
              </Labeled>
              {data && (
                <Labeled label="Ngày báo giá (dd/mm/yyyy)">
                  <input className={FIELD} value={data.dateStr} onChange={(e) => change((d) => ({ ...d, dateStr: e.target.value }))} />
                </Labeled>
              )}
            </div>
          </Section>

          {!quote.hasSnapshot && (
            <p className="rounded-xl border border-gold/60 bg-gold/10 px-4 py-3 text-sm text-ink/70">
              Báo giá này xuất trước khi có tính năng lưu chi tiết, nên chỉ sửa được thông tin khách hàng.
            </p>
          )}
          {loading && !error && <p className="text-sm text-ink/50">Đang tải chi tiết báo giá…</p>}

          {data && (
            <>
              <Section title="Thiết bị" hint="Chọn thiết bị khác sẽ lấy theo giá và bảo hành trong bảng giá hiện tại.">
                <div className="grid gap-3 sm:grid-cols-3">
                  {data.panel && (
                    <Labeled label="Tấm pin">
                      <select
                        className={FIELD}
                        value=""
                        onChange={(e) => {
                          const p = catalog.panels.find((x) => x.id === e.target.value);
                          if (p) change((d) => applyPanel(d, p));
                        }}
                      >
                        <option value="">{`${data.panel.brand} ${data.panel.wattage}Wp`}</option>
                        {catalog.panels.map((p) => (
                          <option key={p.id} value={p.id}>{`${p.brand} ${p.wattage}Wp · ${vnd(p.priceVnd)}`}</option>
                        ))}
                      </select>
                    </Labeled>
                  )}
                  <Labeled label="Inverter">
                    <select
                      className={FIELD}
                      value=""
                      onChange={(e) => {
                        const i = catalog.inverters.find((x) => x.id === e.target.value);
                        if (i) change((d) => applyInverter(d, i));
                      }}
                    >
                      <option value="">{`${data.inverter.brand} ${data.inverter.capacityKw}kW ${data.inverter.phaseLabel} · ${data.inverter.kindLabel}`}</option>
                      {[...new Set(catalog.inverters.map((i) => i.brand))].map((brand) => (
                        <optgroup key={brand} label={brand}>
                          {catalog.inverters
                            .filter((i) => i.brand === brand)
                            .map((i) => (
                              <option key={i.id} value={i.id}>{`${i.brand} ${i.capacityKw}kW ${PHASE_LABEL[i.phase]} · ${KIND_LABEL[i.kind]} · ${vnd(i.priceVnd)}`}</option>
                            ))}
                        </optgroup>
                      ))}
                    </select>
                  </Labeled>
                  <Labeled label="Pin lưu trữ">
                    <select
                      className={FIELD}
                      value=""
                      onChange={(e) => {
                        if (e.target.value === "none") change((d) => applyBattery(d, null));
                        const b = catalog.batteries.find((x) => x.id === e.target.value);
                        if (b) change((d) => applyBattery(d, b));
                      }}
                    >
                      <option value="">{data.battery ? `${data.battery.brand} ${data.battery.moduleKwh}kWh` : "Không có pin"}</option>
                      {data.battery && data.panel && <option value="none">Bỏ pin lưu trữ</option>}
                      {catalog.batteries.map((b) => (
                        <option key={b.id} value={b.id}>{`${b.brand} ${b.moduleKwh}kWh · ${vnd(b.priceVnd)}`}</option>
                      ))}
                    </select>
                  </Labeled>
                </div>
              </Section>

              <Section title="Bảng kê vật tư" hint={data.panel ? `Công suất: ${data.totalKwp.toLocaleString("vi-VN")} kWp. Đổi số tấm pin thì khung, nhân công tự đổi theo.` : undefined}>
                <div className="space-y-2">
                  {data.items.map((it) => {
                    const fixed = EQUIPMENT_IDS.includes(it.id);
                    return (
                      <div key={it.id} className="rounded-xl border border-line p-3">
                        <div className="flex items-start gap-2">
                          {fixed ? (
                            <p className="flex-1 py-1 text-sm font-semibold text-navy">
                              {it.label} <span className="font-normal text-ink/50">{it.brandModel}</span>
                            </p>
                          ) : (
                            <div className="grid flex-1 gap-2 sm:grid-cols-2">
                              <input aria-label="Tên hạng mục" placeholder="Tên hạng mục" className={FIELD} value={it.label} onChange={(e) => setItem(it.id, { label: e.target.value })} />
                              <input aria-label={`Ghi chú ${it.label}`} placeholder="Hãng / ghi chú" className={FIELD} value={it.brandModel === "-" ? "" : it.brandModel} onChange={(e) => setItem(it.id, { brandModel: e.target.value })} />
                            </div>
                          )}
                          {!fixed && (
                            <button
                              type="button"
                              onClick={() => change((d) => ({ ...d, items: d.items.filter((x) => x.id !== it.id) }))}
                              className="px-2 py-2 text-xs font-medium text-red-600 hover:underline"
                            >
                              Xoá
                            </button>
                          )}
                        </div>
                        <div className="mt-2 grid grid-cols-[1fr_auto_1.4fr] items-end gap-2 sm:grid-cols-[120px_80px_180px_1fr]">
                          <Labeled label="Số lượng">
                            <NumberField label={`Số lượng ${it.label}`} value={it.qty} onChange={(qty) => setItem(it.id, { qty })} />
                          </Labeled>
                          {fixed ? (
                            <span className="pb-2.5 text-sm text-ink/60">{it.unit}</span>
                          ) : (
                            <input aria-label={`Đơn vị ${it.label}`} className={`${FIELD} w-16`} value={it.unit} onChange={(e) => setItem(it.id, { unit: e.target.value })} />
                          )}
                          <Labeled label="Đơn giá (đ)">
                            <NumberField label={`Đơn giá ${it.label}`} money value={it.unitPriceVnd} onChange={(unitPriceVnd) => setItem(it.id, { unitPriceVnd })} />
                          </Labeled>
                          <p className="col-span-3 text-right font-mono text-sm text-navy sm:col-span-1 sm:pb-2">{vnd(itemTotal(it))}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    change((d) => ({ ...d, items: [...d.items, { id: `extra-${Date.now()}`, label: "", brandModel: "-", qty: 1, unit: "bộ", unitPriceVnd: 0 }] }))
                  }
                  className="mt-3 text-sm font-semibold text-solarblue hover:underline"
                >
                  + Thêm hạng mục
                </button>
              </Section>

              <Section title="Hiệu quả kinh tế">
                {equipmentChanged && (
                  <p className="mb-3 rounded-lg border border-gold/60 bg-gold/10 px-3 py-2 text-xs text-ink/70">
                    Công suất thiết bị đã đổi. Tiền tiết kiệm, mức bù hoá đơn và ghi chú bên dưới không tự tính lại, bạn kiểm tra và sửa cho đúng trước khi gửi khách.
                  </p>
                )}
                <div className="grid gap-3 sm:grid-cols-3">
                  <Labeled label="Tiết kiệm / tháng (đ)">
                    <NumberField label="Tiết kiệm mỗi tháng" money value={data.savingsPerMonthVnd} onChange={(savingsPerMonthVnd) => change((d) => ({ ...d, savingsPerMonthVnd }))} />
                  </Labeled>
                  {data.offsetPercent !== null && (
                    <Labeled label="Bù hoá đơn (%)">
                      <NumberField label="Bù hoá đơn" value={data.offsetPercent} onChange={(offsetPercent) => change((d) => ({ ...d, offsetPercent }))} />
                    </Labeled>
                  )}
                  <Labeled label="Hoàn vốn (năm, ước tính)">
                    <NumberField label="Hoàn vốn" value={data.paybackYears ?? 0} onChange={(y) => change((d) => ({ ...d, paybackYears: y || null }))} />
                  </Labeled>
                </div>
                {data.ecoNote !== undefined && (
                  <div className="mt-3">
                    <Labeled label="Ghi chú hiệu quả (in dưới phần này trong PDF)">
                      <textarea className={FIELD} rows={3} value={data.ecoNote} onChange={(e) => change((d) => ({ ...d, ecoNote: e.target.value }))} />
                    </Labeled>
                  </div>
                )}
              </Section>
            </>
          )}
        </div>

        <div className="border-t border-line bg-white px-5 py-3">
          {error && <p role="alert" className="mb-2 text-sm text-red-600">{error}</p>}
          <div className="flex flex-wrap items-end justify-between gap-3">
            {data ? (
              <div className="flex items-end gap-4">
                <div className="w-24">
                  <Labeled label="Chiết khấu (%)">
                    <NumberField label="Chiết khấu" value={data.discountPercent} onChange={(v) => change((d) => ({ ...d, discountPercent: Math.min(v, 100) }))} />
                  </Labeled>
                </div>
                <div>
                  <p className="text-xs text-ink/55">Tổng thanh toán</p>
                  <p className="font-mono text-lg font-semibold text-navy">{vnd(data.totalPaymentVnd)}</p>
                </div>
              </div>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={save}
              disabled={saving || loading || !dirty}
              className="rounded-lg bg-navy px-6 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              {saving ? "Đang lưu…" : "Lưu thay đổi"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-white p-4">
      <h3 className="font-display text-sm font-semibold text-navy">{title}</h3>
      {hint && <p className="mt-0.5 text-xs text-ink/50">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-xs text-ink/55">{label}</span>
      {children}
    </label>
  );
}

/** Ô số kiểu Việt Nam: tiền hiện dấu chấm ngăn nghìn, số lẻ nhận cả dấu phẩy lẫn dấu chấm. */
function NumberField({ value, onChange, label, money = false }: { value: number; onChange: (v: number) => void; label: string; money?: boolean }) {
  const show = (n: number) => (money ? n.toLocaleString("vi-VN") : String(n).replace(".", ","));
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      aria-label={label}
      inputMode={money ? "numeric" : "decimal"}
      className={`${FIELD} text-right font-mono`}
      value={draft ?? show(value)}
      onFocus={(e) => e.target.select()}
      onBlur={() => setDraft(null)}
      onChange={(e) => {
        if (money) {
          onChange(Number(e.target.value.replace(/\D/g, "")) || 0);
          return;
        }
        const raw = e.target.value.replace(/[^\d.,]/g, "");
        setDraft(raw);
        onChange(Number(raw.replace(",", ".")) || 0);
      }}
    />
  );
}
