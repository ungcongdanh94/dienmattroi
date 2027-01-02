"use client";

import { useEffect, useState } from "react";
import { MOUNTING_FACTOR, PHASE_LABEL, phaseGroup, type EquipmentCatalog } from "@/lib/catalog-types";
import {
  applyBattery,
  applyInverter,
  applyPanel,
  autoValues,
  detectAuto,
  estimatePayback,
  fillAuto,
  framePrice,
  KIND_LABEL,
  MOUNTINGS,
  quotePhase,
  recalcQuote,
  type AutoMap,
  type RowAuto,
} from "@/lib/quote-edit";
import type { QuoteExportData } from "@/lib/quote-export";
import { itemTotal, type QuoteItem } from "@/lib/quote-financials";
import type { QuoteListItem } from "@/lib/quotes-store";

const vnd = (n: number) => `${Math.round(n).toLocaleString("vi-VN")} đ`;
const FIELD = "w-full rounded-lg border border-line bg-white px-3 py-2 text-sm focus:border-navy focus:outline-none focus:ring-2 focus:ring-navy/10";
/** Dòng thiết bị chính: tên lấy theo thiết bị đã chọn, không xoá trực tiếp trong bảng kê */
const EQUIPMENT_IDS = ["panel", "inverter", "battery"];
/** Dòng có cách tính theo bảng giá "Chi phí khác" */
const PRICED_IDS = ["frame", "dc_cable", "ac_cable", "ac_dc_cabinet", "labor", "shipping"];
const MANUAL: RowAuto = { qty: false, unitPriceVnd: false, brandModel: false };
const AUTO: RowAuto = { qty: true, unitPriceVnd: true, brandModel: true };

interface Props {
  quote: QuoteListItem;
  catalog: EquipmentCatalog;
  onClose: () => void;
  onSaved: (q: QuoteListItem) => void;
}

export default function QuoteEditor({ quote, catalog, onClose, onSaved }: Props) {
  const [base, setBase] = useState<QuoteExportData | null>(null);
  const [doc, setDoc] = useState<{ data: QuoteExportData; auto: AutoMap } | null>(null);
  const data = doc?.data ?? null;
  const op = catalog.otherPricing;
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
        setDoc({ data: d, auto: detectAuto(d, catalog.otherPricing) });
      })
      .catch((e: Error) => setError(e.message));
    // Chỉ tải 1 lần khi mở; bảng giá đã có sẵn từ trang quản trị
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote.id, quote.hasSnapshot]);

  // Khoá cuộn trang nền khi đang mở
  useEffect(() => {
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = old;
    };
  }, []);

  /** Áp 1 thay đổi, rồi điền lại các số đang để tự động. `rowAuto` đổi chế độ tự động của các dòng liên quan. */
  function change(fn: (d: QuoteExportData) => QuoteExportData, rowAuto: Record<string, Partial<RowAuto>> = {}) {
    if (!base) return;
    setDirty(true);
    setDoc((cur) => {
      if (!cur) return cur;
      const d = cur.data;
      const auto = { ...cur.auto };
      for (const [id, patch] of Object.entries(rowAuto)) auto[id] = { ...(auto[id] ?? MANUAL), ...patch };
      const next = fillAuto(recalcQuote(fn(d), d), auto, op);
      const moneyChanged = next.totalPaymentVnd !== d.totalPaymentVnd || next.savingsPerYearVnd !== d.savingsPerYearVnd;
      return { auto, data: moneyChanged ? { ...next, paybackYears: estimatePayback(next, base) } : next };
    });
  }
  /** Gõ tay vào ô nào thì ô đó thôi tự động */
  const setItem = (id: string, patch: Partial<QuoteItem>) => {
    const off: Partial<RowAuto> = {};
    if ("qty" in patch) off.qty = false;
    if ("unitPriceVnd" in patch) Object.assign(off, { unitPriceVnd: false, tierId: undefined });
    if ("brandModel" in patch) off.brandModel = false;
    change((d) => ({ ...d, items: d.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) }), { [id]: off });
  };
  const resetField = (id: string, field: "qty" | "unitPriceVnd") => change((d) => d, { [id]: field === "qty" ? { qty: true } : { unitPriceVnd: true, tierId: undefined } });

  /** Chọn cách tính ở danh sách của dòng chi phí */
  function pickMode(it: QuoteItem, value: string) {
    if (value === "manual") return change((d) => d, { [it.id]: { ...MANUAL, tierId: undefined } });
    const mounting = MOUNTINGS.find((m) => m === value);
    if (mounting) {
      return change((d) => ({ ...d, items: d.items.map((x) => (x.id === it.id ? { ...x, brandModel: MOUNTING_FACTOR[mounting].label } : x)) }), { [it.id]: AUTO });
    }
    const tier = op.cabinetTiers.find((t) => t.id === value);
    if (tier) {
      return change((d) => ({ ...d, items: d.items.map((x) => (x.id === it.id ? { ...x, unitPriceVnd: tier.priceVnd } : x)) }), { [it.id]: { unitPriceVnd: false, tierId: tier.id } });
    }
    change((d) => d, { [it.id]: { ...AUTO, tierId: undefined } });
  }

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
              <Section
                title="Bảng kê vật tư"
                hint={`${data.panel ? `Công suất: ${data.totalKwp.toLocaleString("vi-VN")} kWp. ` : ""}Chọn trong danh sách thì số tự nhảy theo bảng giá hiện tại. Muốn số khác, gõ thẳng vào ô.`}
              >
                <div className="space-y-2">
                  {data.items.map((it) => (
                    <ItemRow
                      key={it.id}
                      it={it}
                      data={data}
                      catalog={catalog}
                      auto={doc?.auto[it.id] ?? MANUAL}
                      change={change}
                      setItem={setItem}
                      resetField={resetField}
                      pickMode={pickMode}
                    />
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() =>
                      change((d) => ({ ...d, items: [...d.items, { id: `extra-${Date.now()}`, label: "", brandModel: "-", qty: 1, unit: "bộ", unitPriceVnd: 0 }] }))
                    }
                    className="text-sm font-semibold text-solarblue hover:underline"
                  >
                    + Thêm hạng mục
                  </button>
                  {!data.battery && (
                    <div className="w-60">
                      <BatterySelect data={data} catalog={catalog} change={change} placeholder="+ Thêm pin lưu trữ" />
                    </div>
                  )}
                </div>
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

type Change = (fn: (d: QuoteExportData) => QuoteExportData) => void;

function BatterySelect({ data, catalog, change, placeholder }: { data: QuoteExportData; catalog: EquipmentCatalog; change: Change; placeholder?: string }) {
  const b = data.battery;
  const current = b && catalog.batteries.find((x) => x.brand === b.brand && x.moduleKwh === b.moduleKwh);
  return (
    <select
      aria-label="Chọn pin lưu trữ"
      className={FIELD}
      value={current ? current.id : ""}
      onChange={(e) => {
        if (e.target.value === "none") return change((d) => applyBattery(d, null));
        const next = catalog.batteries.find((x) => x.id === e.target.value);
        if (next) change((d) => applyBattery(d, next));
      }}
    >
      {!current && <option value="">{b ? `${b.brand} ${b.moduleKwh}kWh (không có trong bảng giá)` : placeholder}</option>}
      {catalog.batteries.map((x) => (
        <option key={x.id} value={x.id}>{`${x.brand} ${x.moduleKwh}kWh · ${vnd(x.priceVnd)}`}</option>
      ))}
      {b && data.panel && <option value="none">Bỏ pin lưu trữ</option>}
    </select>
  );
}

/** Danh sách chọn của từng dòng: thiết bị hoặc cách tính chi phí */
function RowSelect({ it, data, catalog, auto, change, pickMode }: { it: QuoteItem; data: QuoteExportData; catalog: EquipmentCatalog; auto: RowAuto; change: Change; pickMode: (it: QuoteItem, v: string) => void }) {
  const op = catalog.otherPricing;
  if (it.id === "battery") return <BatterySelect data={data} catalog={catalog} change={change} />;
  if (it.id === "panel" && data.panel) {
    const p = data.panel;
    const current = catalog.panels.find((x) => x.brand === p.brand && x.wattage === p.wattage);
    return (
      <select
        aria-label="Chọn tấm pin"
        className={FIELD}
        value={current ? current.id : ""}
        onChange={(e) => {
          const next = catalog.panels.find((x) => x.id === e.target.value);
          if (next) change((d) => applyPanel(d, next));
        }}
      >
        {!current && <option value="">{`${p.brand} ${p.wattage}Wp (không có trong bảng giá)`}</option>}
        {catalog.panels.map((x) => (
          <option key={x.id} value={x.id}>{`${x.brand} ${x.wattage}Wp · ${vnd(x.priceVnd)}`}</option>
        ))}
      </select>
    );
  }
  if (it.id === "inverter") {
    const current = findInverter(data, catalog);
    const v = data.inverter;
    return (
      <select
        aria-label="Chọn inverter"
        className={FIELD}
        value={current ? current.id : ""}
        onChange={(e) => {
          const next = catalog.inverters.find((x) => x.id === e.target.value);
          if (next) change((d) => applyInverter(d, next));
        }}
      >
        {!current && <option value="">{`${v.brand} ${v.capacityKw}kW ${v.phaseLabel} · ${v.kindLabel} (không có trong bảng giá)`}</option>}
        {[...new Set(catalog.inverters.map((x) => x.brand))].map((brand) => (
          <optgroup key={brand} label={brand}>
            {catalog.inverters
              .filter((x) => x.brand === brand)
              .map((x) => (
                <option key={x.id} value={x.id}>{`${x.brand} ${x.capacityKw}kW ${PHASE_LABEL[x.phase]} · ${KIND_LABEL[x.kind]} · ${vnd(x.priceVnd)}`}</option>
              ))}
          </optgroup>
        ))}
      </select>
    );
  }

  const v = autoValues(data, it, op);
  const isAuto = (v.qty === undefined || auto.qty) && v.unitPriceVnd !== undefined && auto.unitPriceVnd;
  const mounting = MOUNTINGS.find((m) => MOUNTING_FACTOR[m].label === it.brandModel);
  const value = it.id === "frame" ? (isAuto && mounting ? mounting : "manual") : isAuto ? "auto" : (auto.tierId ?? "manual");
  const group = phaseGroup(quotePhase(data));
  return (
    <select aria-label={`Cách tính ${it.label}`} className={FIELD} value={value} onChange={(e) => pickMode(it, e.target.value)}>
      {it.id === "frame" && MOUNTINGS.map((m) => <option key={m} value={m}>{`${MOUNTING_FACTOR[m].label} · ${vnd(framePrice(m, op))}/kWp`}</option>)}
      {it.id === "dc_cable" && <option value="auto">{`Tự động: ${op.dcCableMetersPerKwp} m/kWp · ${vnd(op.dcCablePerMeter)}/m`}</option>}
      {it.id === "ac_cable" && <option value="auto">{`Tự động: ${op.acCableMetersPerKwp} m/kWp · ${vnd(op.acCablePerMeter)}/m`}</option>}
      {it.id === "labor" && <option value="auto">{`Tự động: ${vnd(op.laborPerKwp)}/kWp`}</option>}
      {it.id === "shipping" && <option value="auto">{`Tự động: ${vnd(op.shippingPerTrip)}/chuyến`}</option>}
      {it.id === "ac_dc_cabinet" && (
        <>
          <option value="auto">Tự động theo pha và công suất</option>
          {op.cabinetTiers.filter((t) => t.phase === group || t.id === auto.tierId).map((t) => (
            <option key={t.id} value={t.id}>{`${t.phase === "1_pha" ? "1 pha" : "3 pha"} ${t.minKwp}-${t.maxKwp} kWp · ${vnd(t.priceVnd)}`}</option>
          ))}
        </>
      )}
      <option value="manual">Tự nhập</option>
    </select>
  );
}

const findInverter = (d: QuoteExportData, catalog: EquipmentCatalog) =>
  catalog.inverters.find(
    (x) =>
      x.brand === d.inverter.brand &&
      x.capacityKw === d.inverter.capacityKw &&
      PHASE_LABEL[x.phase] === d.inverter.phaseLabel &&
      KIND_LABEL[x.kind] === d.inverter.kindLabel,
  );

/** Giá thiết bị trong bảng giá hiện tại (nếu còn bán) */
function catalogPrice(it: QuoteItem, d: QuoteExportData, catalog: EquipmentCatalog): number | undefined {
  if (it.id === "panel") return catalog.panels.find((x) => x.brand === d.panel?.brand && x.wattage === d.panel?.wattage)?.priceVnd;
  if (it.id === "inverter") return findInverter(d, catalog)?.priceVnd;
  if (it.id === "battery") return catalog.batteries.find((x) => x.brand === d.battery?.brand && x.moduleKwh === d.battery?.moduleKwh)?.priceVnd;
  return undefined;
}

interface RowProps {
  it: QuoteItem;
  data: QuoteExportData;
  catalog: EquipmentCatalog;
  auto: RowAuto;
  change: Change;
  setItem: (id: string, patch: Partial<QuoteItem>) => void;
  resetField: (id: string, field: "qty" | "unitPriceVnd") => void;
  pickMode: (it: QuoteItem, v: string) => void;
}

function ItemRow({ it, data, catalog, auto, change, setItem, resetField, pickMode }: RowProps) {
  const equipment = EQUIPMENT_IDS.includes(it.id);
  const priced = PRICED_IDS.includes(it.id) && !!data.panel;
  const v = autoValues(data, it, catalog.otherPricing);
  const listPrice = equipment ? catalogPrice(it, data, catalog) : v.unitPriceVnd;
  const show = (n: number) => n.toLocaleString("vi-VN");
  return (
    <div className="rounded-xl border border-line p-3">
      <div className="flex items-start gap-2">
        <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
          {equipment ? (
            <p className="py-2 text-sm font-semibold text-navy">{it.label}</p>
          ) : (
            <input aria-label="Tên hạng mục" placeholder="Tên hạng mục" className={`${FIELD} font-semibold text-navy`} value={it.label} onChange={(e) => setItem(it.id, { label: e.target.value })} />
          )}
          {(equipment || priced) && <RowSelect it={it} data={data} catalog={catalog} auto={auto} change={change} pickMode={pickMode} />}
          {!equipment && (
            <input
              aria-label={`Ghi chú ${it.label}`}
              placeholder="Hãng / ghi chú in trên báo giá"
              className={`${FIELD} ${priced ? "sm:col-span-2" : ""}`}
              value={it.brandModel === "-" ? "" : it.brandModel}
              onChange={(e) => setItem(it.id, { brandModel: e.target.value })}
            />
          )}
        </div>
        {!equipment && (
          <button type="button" onClick={() => change((d) => ({ ...d, items: d.items.filter((x) => x.id !== it.id) }))} className="px-2 py-2 text-xs font-medium text-red-600 hover:underline">
            Xoá
          </button>
        )}
      </div>
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)_4rem_minmax(0,1.5fr)] items-start gap-2 sm:grid-cols-[120px_80px_180px_1fr]">
        <div>
          <Labeled label="Số lượng">
            <NumberField label={`Số lượng ${it.label}`} value={it.qty} onChange={(qty) => setItem(it.id, { qty })} />
          </Labeled>
          {v.qty !== undefined && (auto.qty ? <AutoTag /> : <ResetLink onClick={() => resetField(it.id, "qty")}>{`Tự tính: ${show(v.qty)}`}</ResetLink>)}
        </div>
        {equipment ? (
          <span className="pt-7 text-sm text-ink/60">{it.unit}</span>
        ) : (
          <input aria-label={`Đơn vị ${it.label}`} className={`${FIELD} mt-5`} value={it.unit} onChange={(e) => setItem(it.id, { unit: e.target.value })} />
        )}
        <div>
          <Labeled label="Đơn giá (đ)">
            <NumberField label={`Đơn giá ${it.label}`} money value={it.unitPriceVnd} onChange={(unitPriceVnd) => setItem(it.id, { unitPriceVnd })} />
          </Labeled>
          {/* Giá 0 = chưa nhập trong bảng giá, không gợi ý */}
          {!!listPrice &&
            (equipment ? (
              listPrice !== it.unitPriceVnd && <ResetLink onClick={() => setItem(it.id, { unitPriceVnd: listPrice })}>{`Bảng giá: ${show(listPrice)}`}</ResetLink>
            ) : auto.unitPriceVnd ? (
              <AutoTag />
            ) : (
              <ResetLink onClick={() => resetField(it.id, "unitPriceVnd")}>{`Bảng giá: ${show(listPrice)}`}</ResetLink>
            ))}
        </div>
        <p className="col-span-3 text-right font-mono text-sm text-navy sm:col-span-1 sm:pt-7">{vnd(itemTotal(it))}</p>
      </div>
    </div>
  );
}

function AutoTag() {
  return <p className="mt-1 text-right text-[11px] text-[#17714A]">Tự động</p>;
}

function ResetLink({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <button type="button" onClick={onClick} title="Bấm để dùng số này" className="mt-1 block w-full py-0.5 text-right text-[11px] font-medium text-solarblue underline">
      {`↻ ${children}`}
    </button>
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
