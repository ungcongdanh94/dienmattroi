"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { PHASE_LABEL, type EquipmentCatalog, type PanelSpec, type InverterSpec, type BatterySpec } from "@/lib/catalog-types";
import type { ProjectEntry } from "@/lib/projects-store";
import type { QuoteListItem } from "@/lib/quotes-store";
import type { QuoteExportData } from "@/lib/quote-export";
import QuoteEditor from "@/components/QuoteEditor";
import { StatusCell, TrackingDetails } from "@/components/QuoteTrackingRow";
import { currentStatus, EXPIRE_DAYS, NO_STATUS_LABEL, QUOTE_STATUSES, type QuoteStatus } from "@/lib/quote-status";
import { readExcelRows, parsePanelRows, parseInverterRows, parseBatteryRows, downloadTemplate } from "@/lib/excel-import";

type ImportKind = "panels" | "inverters" | "batteries";

export default function AdminPage() {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [catalog, setCatalog] = useState<EquipmentCatalog | null>(null);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [projects, setProjects] = useState<ProjectEntry[] | null>(null);
  const [projectSaveStatus, setProjectSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [quotes, setQuotes] = useState<QuoteListItem[] | null>(null);
  const [reopening, setReopening] = useState<string | null>(null);
  const [editing, setEditing] = useState<QuoteListItem | null>(null);
  const [statusFilter, setStatusFilter] = useState<QuoteStatus | "none" | "all">("all");
  const [openNote, setOpenNote] = useState<string | null>(null);
  const replaceQuote = (saved: QuoteListItem) => setQuotes((list) => (list ? list.map((q) => (q.id === saved.id ? saved : q)) : list));
  const statusOf = (q: QuoteListItem) => currentStatus(q).status ?? "none";
  const shownQuotes = (quotes ?? []).filter((q) => statusFilter === "all" || statusOf(q) === statusFilter);
  const [reopenWithPrices, setReopenWithPrices] = useState(true);
  const [importErrors, setImportErrors] = useState<Record<ImportKind, string[]>>({ panels: [], inverters: [], batteries: [] });
  const [importNotice, setImportNotice] = useState<Record<ImportKind, string>>({ panels: "", inverters: "", batteries: "" });
  const panelFileRef = useRef<HTMLInputElement>(null);
  const inverterFileRef = useRef<HTMLInputElement>(null);
  const batteryFileRef = useRef<HTMLInputElement>(null);

  // Mở lại báo giá đã xuất: dựng lại PDF/Excel từ snapshot đã lưu lúc xuất
  async function reopenQuote(q: QuoteListItem, kind: "pdf" | "xlsx") {
    const key = `${q.id}:${kind}`;
    setReopening(key);
    // mở tab trống ngay trong thao tác bấm để trình duyệt không chặn popup
    const tab = kind === "pdf" ? window.open("", "_blank") : null;
    try {
      const res = await fetch(`/api/quotes?id=${encodeURIComponent(q.id)}`);
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "Không tải được dữ liệu báo giá");
      const data: QuoteExportData = { ...(await res.json()), showPrices: reopenWithPrices };
      const { buildQuotePdf, buildQuoteXlsx, loadQuoteFonts } = await import("@/lib/quote-export");
      let blob: Blob;
      if (kind === "pdf") {
        blob = (await buildQuotePdf(data, await loadQuoteFonts())).output("blob");
      } else {
        blob = new Blob([await buildQuoteXlsx(data)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      }
      const url = URL.createObjectURL(blob);
      if (kind === "pdf" && tab) {
        tab.location.href = url;
      } else {
        const a = document.createElement("a");
        a.href = url;
        a.download = `bao-gia-${q.quoteCode}.${kind}`;
        a.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      tab?.close();
      alert(err instanceof Error ? err.message : "Không mở lại được báo giá");
    } finally {
      setReopening(null);
    }
  }

  useEffect(() => {
    fetch("/api/admin/session")
      .then((r) => r.json())
      .then((d) => setAuthenticated(d.authenticated));
  }, []);

  useEffect(() => {
    if (authenticated) {
      fetch("/api/catalog")
        .then((r) => r.json())
        .then(setCatalog);
      fetch("/api/projects")
        .then((r) => r.json())
        .then(setProjects);
      fetch("/api/quotes")
        .then((r) => r.json())
        .then(setQuotes);
    }
  }, [authenticated]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginError("");
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (res.ok) {
      setAuthenticated(true);
    } else {
      setLoginError("Sai mật khẩu.");
    }
  }

  async function handleLogout() {
    await fetch("/api/admin/logout", { method: "POST" });
    setAuthenticated(false);
    setCatalog(null);
  }

  async function handleSave() {
    if (!catalog) return;
    setSaveStatus("saving");
    const res = await fetch("/api/catalog", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(catalog),
    });
    setSaveStatus(res.ok ? "saved" : "error");
    setTimeout(() => setSaveStatus("idle"), 2000);
  }

  function updateProject(id: string, patch: Partial<ProjectEntry>) {
    setProjects((list) => (list ? list.map((p) => (p.id === id ? { ...p, ...patch } : p)) : list));
  }
  function addProject() {
    setProjects((list) =>
      list
        ? [...list, { id: `proj-${Date.now()}`, capacity: "", type: "", location: "", imageUrl: "" }]
        : list,
    );
  }
  function removeProject(id: string) {
    setProjects((list) => (list ? list.filter((p) => p.id !== id) : list));
  }

  async function handleUploadImage(id: string, file: File) {
    setUploadingId(id);
    const formData = new FormData();
    formData.append("file", file);
    const res = await fetch("/api/admin/upload", { method: "POST", body: formData });
    const data = await res.json();
    if (res.ok && data.url) {
      updateProject(id, { imageUrl: data.url });
    } else {
      alert(data.error || "Tải ảnh thất bại");
    }
    setUploadingId(null);
  }

  async function handleSaveProjects() {
    if (!projects) return;
    setProjectSaveStatus("saving");
    const res = await fetch("/api/projects", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(projects),
    });
    setProjectSaveStatus(res.ok ? "saved" : "error");
    setTimeout(() => setProjectSaveStatus("idle"), 2000);
  }

  if (authenticated === null) {
    return <div className="flex min-h-screen items-center justify-center bg-surface text-ink/50">Đang kiểm tra…</div>;
  }

  if (!authenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface px-4">
        <form onSubmit={handleLogin} className="w-full max-w-sm rounded-2xl border border-line bg-white p-6">
          <h1 className="font-display text-lg font-semibold text-navy">Đăng nhập quản trị</h1>
          <p className="mt-1 text-[13px] text-ink/55">Chỉ dùng nội bộ Công Thảnh để quản lý bảng giá thiết bị.</p>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Mật khẩu"
            className="mt-4 w-full rounded-lg border border-line px-3.5 py-2.5 text-sm focus:border-navy focus:outline-none focus:ring-2 focus:ring-navy/10"
          />
          {loginError && <p className="mt-2 text-xs text-red-600">{loginError}</p>}
          <button type="submit" className="mt-4 w-full rounded-lg bg-navy py-2.5 text-sm font-semibold text-white">
            Đăng nhập
          </button>
        </form>
      </div>
    );
  }

  if (!catalog) {
    return <div className="flex min-h-screen items-center justify-center bg-surface text-ink/50">Đang tải bảng giá…</div>;
  }

  function updatePanel(id: string, patch: Partial<PanelSpec>) {
    setCatalog((c) => (c ? { ...c, panels: c.panels.map((p) => (p.id === id ? { ...p, ...patch } : p)) } : c));
  }
  function updateInverter(id: string, patch: Partial<InverterSpec>) {
    setCatalog((c) => (c ? { ...c, inverters: c.inverters.map((i) => (i.id === id ? { ...i, ...patch } : i)) } : c));
  }
  function updateBattery(id: string, patch: Partial<BatterySpec>) {
    setCatalog((c) => (c ? { ...c, batteries: c.batteries.map((b) => (b.id === id ? { ...b, ...patch } : b)) } : c));
  }
  function updateOtherPricing<K extends keyof EquipmentCatalog["otherPricing"]>(key: K, value: EquipmentCatalog["otherPricing"][K]) {
    setCatalog((c) => (c ? { ...c, otherPricing: { ...c.otherPricing, [key]: value } } : c));
  }
  function removeRow(kind: "panels" | "inverters" | "batteries", id: string) {
    setCatalog((c) => (c ? { ...c, [kind]: (c[kind] as { id: string }[]).filter((x) => x.id !== id) } : c));
  }
  function addPanel() {
    setCatalog((c) =>
      c
        ? { ...c, panels: [...c.panels, { id: `panel-${Date.now()}`, brand: "", wattage: 0, lengthMm: 0, widthMm: 0, priceVnd: 0, warranty: "" }] }
        : c,
    );
  }
  function addInverterToBrand(brand: string) {
    setCatalog((c) =>
      c
        ? { ...c, inverters: [...c.inverters, { id: `inv-${Date.now()}`, brand, phase: "1_pha", kind: "hybrid", capacityKw: 0, priceVnd: 0, warranty: "" }] }
        : c,
    );
  }
  function renameInverterBrand(oldBrand: string, newBrand: string) {
    setCatalog((c) => (c ? { ...c, inverters: c.inverters.map((i) => (i.brand === oldBrand ? { ...i, brand: newBrand } : i)) } : c));
  }
  function removeInverterBrand(brand: string) {
    setCatalog((c) => (c ? { ...c, inverters: c.inverters.filter((i) => i.brand !== brand) } : c));
  }
  function addNewInverterBrand() {
    const name = window.prompt("Tên thương hiệu inverter mới:");
    if (name && name.trim()) addInverterToBrand(name.trim());
  }
  function addBattery() {
    setCatalog((c) =>
      c ? { ...c, batteries: [...c.batteries, { id: `bat-${Date.now()}`, brand: "", moduleKwh: 0, priceVnd: 0, warranty: "" }] } : c,
    );
  }

  async function handleImportFile(kind: ImportKind, file: File) {
    if (!catalog) return;
    setImportErrors((s) => ({ ...s, [kind]: [] }));
    setImportNotice((s) => ({ ...s, [kind]: "" }));
    try {
      const rawRows = await readExcelRows(file);
      if (rawRows.length === 0) {
        setImportErrors((s) => ({ ...s, [kind]: ["File không có dữ liệu."] }));
        return;
      }

      if (kind === "panels") {
        const result = parsePanelRows(rawRows, catalog.panels);
        if (!result.ok) {
          setImportErrors((s) => ({ ...s, panels: result.errors }));
          return;
        }
        const newRows: PanelSpec[] = result.rows.map((r, i) => ({ ...r, id: `panel-${Date.now()}-${i}` }));
        setCatalog((c) => (c ? { ...c, panels: [...c.panels, ...newRows] } : c));
        setImportNotice((s) => ({ ...s, panels: `Đã nhập ${newRows.length} dòng — nhớ bấm "Lưu bảng giá" để lưu lại.` }));
      } else if (kind === "inverters") {
        const result = parseInverterRows(rawRows, catalog.inverters);
        if (!result.ok) {
          setImportErrors((s) => ({ ...s, inverters: result.errors }));
          return;
        }
        const newRows: InverterSpec[] = result.rows.map((r, i) => ({ ...r, id: `inv-${Date.now()}-${i}` }));
        setCatalog((c) => (c ? { ...c, inverters: [...c.inverters, ...newRows] } : c));
        setImportNotice((s) => ({ ...s, inverters: `Đã nhập ${newRows.length} dòng — nhớ bấm "Lưu bảng giá" để lưu lại.` }));
      } else {
        const result = parseBatteryRows(rawRows, catalog.batteries);
        if (!result.ok) {
          setImportErrors((s) => ({ ...s, batteries: result.errors }));
          return;
        }
        const newRows: BatterySpec[] = result.rows.map((r, i) => ({ ...r, id: `bat-${Date.now()}-${i}` }));
        setCatalog((c) => (c ? { ...c, batteries: [...c.batteries, ...newRows] } : c));
        setImportNotice((s) => ({ ...s, batteries: `Đã nhập ${newRows.length} dòng — nhớ bấm "Lưu bảng giá" để lưu lại.` }));
      }
    } catch {
      setImportErrors((s) => ({ ...s, [kind]: ["Không đọc được file. Hãy chắc chắn đây là file Excel (.xlsx) hợp lệ."] }));
    }
  }

  const inverterBrandOrder: string[] = [];
  for (const inv of catalog.inverters) {
    if (!inverterBrandOrder.includes(inv.brand)) inverterBrandOrder.push(inv.brand);
  }
  const inverterGroups = inverterBrandOrder.map((brand) => ({
    brand,
    items: catalog.inverters.filter((i) => i.brand === brand),
  }));

  return (
    <div className="min-h-screen bg-surface px-4 py-10 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-5xl">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-2xl font-semibold text-navy">Quản lý bảng giá thiết bị</h1>
            <p className="mt-1 text-[13px] text-ink/55">Chỉ dùng nội bộ. Thay đổi ở đây sẽ áp dụng ngay cho trang tính toán.</p>
          </div>
          <button type="button" onClick={handleLogout} className="text-sm font-medium text-ink/60 hover:text-navy">
            Đăng xuất
          </button>
        </div>

        {/* Panels */}
        <CatalogSection title="Tấm pin" onAdd={addPanel}>
          <ImportBar kind="panels" fileRef={panelFileRef} onFile={(f) => handleImportFile("panels", f)} errors={importErrors.panels} notice={importNotice.panels} />
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[13px] text-ink/50">
                <th className="px-3 py-2 font-medium">Thương hiệu</th>
                <th className="px-3 py-2 font-medium">Công suất (Wp)</th>
                <th className="px-3 py-2 font-medium">Dài (mm)</th>
                <th className="px-3 py-2 font-medium">Rộng (mm)</th>
                <th className="px-3 py-2 text-right font-medium">Giá / tấm</th>
                <th className="px-3 py-2 font-medium">Bảo hành</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {catalog.panels.map((p) => (
                <tr key={p.id} className="border-t border-line/70">
                  <td className="px-3 py-2">
                    <input value={p.brand} onChange={(e) => updatePanel(p.id, { brand: e.target.value })} className="w-28 rounded-md border border-line px-2 py-1" />
                  </td>
                  <td className="px-3 py-2">
                    <input type="number" value={p.wattage} onChange={(e) => updatePanel(p.id, { wattage: Number(e.target.value) || 0 })} className="w-24 rounded-md border border-line px-2 py-1 font-mono" />
                  </td>
                  <td className="px-3 py-2">
                    <input type="number" value={p.lengthMm} onChange={(e) => updatePanel(p.id, { lengthMm: Number(e.target.value) || 0 })} className="w-24 rounded-md border border-line px-2 py-1 font-mono" />
                  </td>
                  <td className="px-3 py-2">
                    <input type="number" value={p.widthMm} onChange={(e) => updatePanel(p.id, { widthMm: Number(e.target.value) || 0 })} className="w-24 rounded-md border border-line px-2 py-1 font-mono" />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <input type="number" value={p.priceVnd} onChange={(e) => updatePanel(p.id, { priceVnd: Number(e.target.value) || 0 })} className="w-28 rounded-md border border-line px-2 py-1 text-right font-mono" />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      value={p.warranty}
                      onChange={(e) => updatePanel(p.id, { warranty: e.target.value })}
                      placeholder="vd. 12 năm sp / 25 năm hiệu suất"
                      className="w-40 rounded-md border border-line px-2 py-1"
                    />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button type="button" onClick={() => removeRow("panels", p.id)} className="text-xs text-red-500 hover:underline">
                      Xoá
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 px-1 text-[12px] text-ink/45">Bảo hành theo chính sách của nhà sản xuất.</p>
        </CatalogSection>

        {/* Inverters */}
        <div className="mt-6 rounded-2xl border border-line bg-white">
          <div className="flex items-center justify-between border-b border-line px-5 py-3">
            <h2 className="font-display font-semibold text-navy">Inverter</h2>
            <button type="button" onClick={addNewInverterBrand} className="text-sm font-medium text-solarblue hover:underline">
              + Thêm thương hiệu
            </button>
          </div>

          <div className="px-5 pt-4">
            <ImportBar
              kind="inverters"
              fileRef={inverterFileRef}
              onFile={(f) => handleImportFile("inverters", f)}
              errors={importErrors.inverters}
              notice={importNotice.inverters}
            />
          </div>

          <div className="divide-y divide-line">
            {inverterGroups.map((group) => (
              <div key={group.brand} className="p-5">
                <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <input
                    value={group.brand}
                    onChange={(e) => renameInverterBrand(group.brand, e.target.value)}
                    className="w-full rounded-md border border-line px-2.5 py-1.5 font-display font-semibold text-navy sm:w-48"
                  />
                  <div className="flex items-center gap-3">
                    <button type="button" onClick={() => addInverterToBrand(group.brand)} className="text-xs font-medium text-solarblue hover:underline">
                      + Thêm công suất
                    </button>
                    <button type="button" onClick={() => removeInverterBrand(group.brand)} className="text-xs text-red-500 hover:underline">
                      Xoá cả thương hiệu
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-sm min-w-[560px]">
                    <thead>
                      <tr className="text-left text-[13px] text-ink/50">
                        <th className="py-1.5 font-medium">Loại</th>
                        <th className="py-1.5 font-medium">Số pha</th>
                        <th className="py-1.5 font-medium">Công suất (kW)</th>
                      <th className="py-1.5 text-right font-medium">Giá / bộ</th>
                      <th className="py-1.5 font-medium">Bảo hành</th>
                      <th className="py-1.5" />
                    </tr>
                  </thead>
                  <tbody>
                    {group.items.map((inv) => (
                      <tr key={inv.id} className="border-t border-line/70">
                        <td className="py-2 pr-2">
                          <select
                            value={inv.kind}
                            onChange={(e) => updateInverter(inv.id, { kind: e.target.value as InverterSpec["kind"] })}
                            className="w-28 rounded-md border border-line px-2 py-1"
                          >
                            <option value="on_grid">Hoà lưới</option>
                            <option value="hybrid">Hybrid</option>
                            <option value="off_grid">Off-grid</option>
                          </select>
                        </td>
                        <td className="py-2 pr-2">
                          <select
                            value={inv.phase}
                            onChange={(e) => updateInverter(inv.id, { phase: e.target.value as InverterSpec["phase"] })}
                            className="w-28 rounded-md border border-line px-2 py-1"
                          >
                            <option value="1_pha">{PHASE_LABEL["1_pha"]}</option>
                            <option value="3_pha">{PHASE_LABEL["3_pha"]}</option>
                            <option value="3_pha_lv">{PHASE_LABEL["3_pha_lv"]}</option>
                            <option value="3_pha_hv">{PHASE_LABEL["3_pha_hv"]}</option>
                          </select>
                        </td>
                        <td className="py-2 pr-2">
                          <input type="number" value={inv.capacityKw} onChange={(e) => updateInverter(inv.id, { capacityKw: Number(e.target.value) || 0 })} className="w-24 rounded-md border border-line px-2 py-1 font-mono" />
                        </td>
                        <td className="py-2 pr-2 text-right">
                          <input type="number" value={inv.priceVnd} onChange={(e) => updateInverter(inv.id, { priceVnd: Number(e.target.value) || 0 })} className="w-28 rounded-md border border-line px-2 py-1 text-right font-mono" />
                        </td>
                        <td className="py-2 pr-2">
                          <input
                            value={inv.warranty}
                            onChange={(e) => updateInverter(inv.id, { warranty: e.target.value })}
                            placeholder="vd. 10 năm"
                            className="w-32 rounded-md border border-line px-2 py-1"
                          />
                        </td>
                        <td className="py-2 text-right">
                          <button type="button" onClick={() => removeRow("inverters", inv.id)} className="text-xs text-red-500 hover:underline">
                            Xoá
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
          <p className="px-5 pb-4 text-[12px] text-ink/45">Bảo hành theo chính sách của nhà sản xuất.</p>
        </div>

        {/* Batteries */}
        <CatalogSection title="Pin lưu trữ" onAdd={addBattery}>
          <ImportBar kind="batteries" fileRef={batteryFileRef} onFile={(f) => handleImportFile("batteries", f)} errors={importErrors.batteries} notice={importNotice.batteries} />
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[13px] text-ink/50">
                <th className="px-3 py-2 font-medium">Thương hiệu</th>
                <th className="px-3 py-2 font-medium">Dung lượng (kWh)</th>
                <th className="px-3 py-2 text-right font-medium">Giá / module</th>
                <th className="px-3 py-2 font-medium">Bảo hành</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {catalog.batteries.map((b) => (
                <tr key={b.id} className="border-t border-line/70">
                  <td className="px-3 py-2">
                    <input value={b.brand} onChange={(e) => updateBattery(b.id, { brand: e.target.value })} className="w-28 rounded-md border border-line px-2 py-1" />
                  </td>
                  <td className="px-3 py-2">
                    <input type="number" value={b.moduleKwh} onChange={(e) => updateBattery(b.id, { moduleKwh: Number(e.target.value) || 0 })} className="w-24 rounded-md border border-line px-2 py-1 font-mono" />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <input type="number" value={b.priceVnd} onChange={(e) => updateBattery(b.id, { priceVnd: Number(e.target.value) || 0 })} className="w-28 rounded-md border border-line px-2 py-1 text-right font-mono" />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      value={b.warranty}
                      onChange={(e) => updateBattery(b.id, { warranty: e.target.value })}
                      placeholder="vd. 10 năm"
                      className="w-32 rounded-md border border-line px-2 py-1"
                    />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button type="button" onClick={() => removeRow("batteries", b.id)} className="text-xs text-red-500 hover:underline">
                      Xoá
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 px-1 text-[12px] text-ink/45">Bảo hành theo chính sách của nhà sản xuất.</p>
        </CatalogSection>

        {/* Other pricing */}
        <div className="mt-6 rounded-2xl border border-line bg-white">
          <div className="border-b border-line px-5 py-3">
            <h2 className="font-display font-semibold text-navy">Chi phí khác</h2>
          </div>
          <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
            <PriceField label="Khung/giá đỡ — Áp mái tôn (đ/kWp)" value={catalog.otherPricing.framePerKwpApMai} onChange={(v) => updateOtherPricing("framePerKwpApMai", v)} />
            <PriceField label="Khung/giá đỡ — Giá đỡ nghiêng (đ/kWp)" value={catalog.otherPricing.framePerKwpGiaDoNghieng} onChange={(v) => updateOtherPricing("framePerKwpGiaDoNghieng", v)} />
            <PriceField label="Cáp DC (đ/mét)" value={catalog.otherPricing.dcCablePerMeter} onChange={(v) => updateOtherPricing("dcCablePerMeter", v)} />
            <PriceField label="Cáp AC (đ/mét)" value={catalog.otherPricing.acCablePerMeter} onChange={(v) => updateOtherPricing("acCablePerMeter", v)} />
            <RateField label="Mét cáp DC / kWp (mức phổ biến, để tự tính số mét)" value={catalog.otherPricing.dcCableMetersPerKwp} onChange={(v) => updateOtherPricing("dcCableMetersPerKwp", v)} />
            <RateField label="Mét cáp AC / kWp (mức phổ biến, để tự tính số mét)" value={catalog.otherPricing.acCableMetersPerKwp} onChange={(v) => updateOtherPricing("acCableMetersPerKwp", v)} />
            <PriceField label="Nhân công (đ/kWp)" value={catalog.otherPricing.laborPerKwp} onChange={(v) => updateOtherPricing("laborPerKwp", v)} />
            <PriceField label="Vận chuyển (đ/chuyến)" value={catalog.otherPricing.shippingPerTrip} onChange={(v) => updateOtherPricing("shippingPerTrip", v)} />
          </div>
        </div>

        {/* Cabinet pricing tiers */}
        <div className="mt-6 rounded-2xl border border-line bg-white">
          <div className="border-b border-line px-5 py-3">
            <h2 className="font-display font-semibold text-navy">Tủ điện AC/DC — theo pha &amp; công suất</h2>
            <p className="mt-1 text-xs text-ink/50">Hệ thống tự chọn đúng mức giá theo pha inverter đã chọn và công suất hệ thống tính được.</p>
          </div>
          <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-3">
            {catalog.otherPricing.cabinetTiers.map((tier) => (
              <div key={tier.id} className="rounded-xl bg-surface p-3">
                <div className="text-xs font-medium text-navy">
                  {tier.phase === "1_pha" ? "1 pha" : "3 pha"} · {tier.minKwp}-{tier.maxKwp} kWp
                </div>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={tier.priceVnd}
                  onChange={(e) =>
                    updateOtherPricing(
                      "cabinetTiers",
                      catalog.otherPricing.cabinetTiers.map((t) =>
                        t.id === tier.id ? { ...t, priceVnd: Number(e.target.value) || 0 } : t,
                      ),
                    )
                  }
                  className="mt-2 w-full rounded-lg border border-line bg-white px-3 py-2 text-right font-mono text-sm"
                />
              </div>
            ))}
          </div>
        </div>

        <div className="sticky bottom-4 mt-8 flex justify-end">
          <button
            type="button"
            onClick={handleSave}
            disabled={saveStatus === "saving"}
            className="rounded-full bg-navy px-6 py-3 text-sm font-semibold text-white shadow-lg disabled:opacity-50"
          >
            {saveStatus === "saving" ? "Đang lưu…" : saveStatus === "saved" ? "Đã lưu ✓" : saveStatus === "error" ? "Lỗi, thử lại" : "Lưu bảng giá"}
          </button>
        </div>

        {/* Projects management */}
        <div className="mt-10 rounded-2xl border border-line bg-white">
          <div className="flex items-center justify-between border-b border-line px-5 py-3">
            <h2 className="font-display text-lg font-semibold text-navy">Dự án đã thực hiện (trang chủ)</h2>
            {projects && (
              <button type="button" onClick={addProject} className="text-sm font-medium text-solarblue hover:underline">
                + Thêm dự án
              </button>
            )}
          </div>

          {!projects ? (
            <div className="p-5 text-sm text-ink/50">Đang tải…</div>
          ) : (
            <div className="grid grid-cols-1 gap-5 p-5 sm:grid-cols-3">
              {projects.map((p) => (
                <div key={p.id} className="rounded-xl border border-line p-4">
                  <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-surface">
                    {p.imageUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.imageUrl} alt="" className="h-full w-full object-cover" />
                    )}
                  </div>
                  <label className="mt-3 block">
                    <span className="inline-block cursor-pointer rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-navy hover:bg-surface">
                      {uploadingId === p.id ? "Đang tải…" : "Chọn ảnh"}
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleUploadImage(p.id, file);
                      }}
                    />
                  </label>

                  <div className="mt-3 space-y-2">
                    <input
                      value={p.capacity}
                      onChange={(e) => updateProject(p.id, { capacity: e.target.value })}
                      placeholder="Công suất (vd: ~8 kWp)"
                      className="w-full rounded-md border border-line px-2.5 py-1.5 text-sm"
                    />
                    <input
                      value={p.type}
                      onChange={(e) => updateProject(p.id, { type: e.target.value })}
                      placeholder="Loại công trình (vd: Hộ gia đình)"
                      className="w-full rounded-md border border-line px-2.5 py-1.5 text-sm"
                    />
                    <input
                      value={p.location}
                      onChange={(e) => updateProject(p.id, { location: e.target.value })}
                      placeholder="Địa điểm"
                      className="w-full rounded-md border border-line px-2.5 py-1.5 text-sm"
                    />
                  </div>

                  <button type="button" onClick={() => removeProject(p.id)} className="mt-3 text-xs text-red-500 hover:underline">
                    Xoá dự án
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="sticky bottom-4 mt-6 flex justify-end">
          <button
            type="button"
            onClick={handleSaveProjects}
            disabled={projectSaveStatus === "saving" || !projects}
            className="rounded-full bg-energy px-6 py-3 text-sm font-semibold text-white shadow-lg disabled:opacity-50"
          >
            {projectSaveStatus === "saving"
              ? "Đang lưu…"
              : projectSaveStatus === "saved"
                ? "Đã lưu ✓"
                : projectSaveStatus === "error"
                  ? "Lỗi, thử lại"
                  : "Lưu dự án"}
          </button>
        </div>

        {/* Quote history */}
        <div className="mt-10 rounded-2xl border border-line bg-white">
          <div className="border-b border-line px-5 py-3">
            <h2 className="font-display text-lg font-semibold text-navy">Lịch sử báo giá đã xuất</h2>
            <p className="mt-1 text-xs text-ink/50">Tự động lưu mỗi khi khách/sale bấm xuất file ở trang tính toán. Bấm PDF / Excel ở cột "Xem lại" để mở lại báo giá, bấm <b>Sửa</b> để đổi thông tin khách, thiết bị, số lượng, đơn giá hoặc chiết khấu. Báo giá quá {EXPIRE_DAYS} ngày chưa chốt sẽ tự chuyển sang "Không chốt"; chọn lại trạng thái để theo dõi tiếp.</p>
            <label className="mt-2 flex items-center gap-2 text-xs text-ink/60">
              <input type="checkbox" checked={reopenWithPrices} onChange={(e) => setReopenWithPrices(e.target.checked)} />
              Kèm đơn giá chi tiết từng hạng mục khi xem lại
            </label>
          </div>
          {!quotes ? (
            <div className="p-5 text-sm text-ink/50">Đang tải…</div>
          ) : quotes.length === 0 ? (
            <div className="p-5 text-sm text-ink/50">Chưa có báo giá nào được xuất.</div>
          ) : (
            <div>
              <div className="flex flex-wrap gap-2 px-5 py-3" role="group" aria-label="Lọc theo trạng thái">
                {([...QUOTE_STATUSES, { id: "none", label: NO_STATUS_LABEL }, { id: "all", label: "Tất cả" }] as { id: QuoteStatus | "none" | "all"; label: string }[]).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={statusFilter === s.id}
                    onClick={() => setStatusFilter(s.id)}
                    className={`rounded-full border px-3 py-1.5 text-xs font-medium ${statusFilter === s.id ? "border-navy bg-navy text-white" : "border-line bg-white text-ink/70 hover:border-navy/40"}`}
                  >
                    {s.label} ({s.id === "all" ? quotes.length : quotes.filter((q) => statusOf(q) === s.id).length})
                  </button>
                ))}
              </div>
              {shownQuotes.length === 0 && <p className="px-5 pb-5 text-sm text-ink/50">Không có báo giá nào ở trạng thái này.</p>}
              <div className={shownQuotes.length === 0 ? "hidden" : "overflow-x-auto"}>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[13px] text-ink/50">
                    <th className="px-4 py-2.5 font-medium">Thời gian</th>
                    <th className="px-4 py-2.5 font-medium">Mã báo giá</th>
                    <th className="px-4 py-2.5 font-medium">Trạng thái</th>
                    <th className="px-4 py-2.5 font-medium">Khách hàng</th>
                    <th className="px-4 py-2.5 font-medium">Hệ thống</th>
                    <th className="px-4 py-2.5 text-right font-medium">Tổng tiền</th>
                    <th className="px-4 py-2.5 font-medium">Xem lại</th>
                    <th className="px-4 py-2.5 font-medium"><span className="sr-only">Sửa</span></th>
                  </tr>
                </thead>
                <tbody>
                  {shownQuotes.map((q) => (
                    <Fragment key={q.id}>
                    <tr className="border-t border-line/70">
                      <td className="px-4 py-2.5 text-ink/60">
                        {new Date(q.createdAt).toLocaleString("vi-VN")}
                        {q.updatedAt && <span className="block text-[11px] text-energy">Đã sửa {new Date(q.updatedAt).toLocaleString("vi-VN")}</span>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs">{q.quoteCode}</td>
                      <td className="px-4 py-2.5">
                        <StatusCell quote={q} open={openNote === q.id} onToggle={() => setOpenNote((id) => (id === q.id ? null : q.id))} onSaved={replaceQuote} />
                      </td>
                      <td className="px-4 py-2.5">
                        {q.customerName || "—"}
                        {q.customerPhone && <span className="block text-xs text-ink/55">{q.customerPhone}</span>}
                      </td>
                      <td className="px-4 py-2.5">
                        {q.systemType}
                        <span className="block whitespace-nowrap font-mono text-xs text-ink/55">{q.pvSizeKwp} kWp</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono">{q.totalPaymentVnd.toLocaleString("vi-VN")} đ</td>
                      <td className="px-4 py-2.5">
                        {q.hasSnapshot ? (
                          <div className="flex gap-1.5">
                            {(["pdf", "xlsx"] as const).map((k) => (
                              <button
                                key={k}
                                type="button"
                                onClick={() => reopenQuote(q, k)}
                                disabled={reopening !== null}
                                className="rounded-md border border-line px-2.5 py-1 text-xs font-medium text-navy hover:bg-surface disabled:opacity-50"
                              >
                                {reopening === `${q.id}:${k}` ? "…" : k === "pdf" ? "PDF" : "Excel"}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-ink/35" title="Báo giá xuất trước khi có tính năng lưu chi tiết">Không có dữ liệu</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() => setEditing(q)}
                          className="rounded-md bg-navy px-3 py-1 text-xs font-semibold text-white hover:bg-navy/90"
                        >
                          Sửa
                        </button>
                      </td>
                    </tr>
                    {openNote === q.id && (
                      <tr className="bg-surface">
                        <td colSpan={8} className="px-5 py-4">
                          <TrackingDetails quote={q} onSaved={replaceQuote} onClose={() => setOpenNote(null)} />
                        </td>
                      </tr>
                    )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {editing && (
        <QuoteEditor
          quote={editing}
          catalog={catalog}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            replaceQuote(saved);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

function RateField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div>
      <label className="block text-xs text-ink/55">{label}</label>
      <input
        type="number"
        min={0}
        step={0.1}
        value={value}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        className="mt-1.5 w-full rounded-lg border border-line px-3 py-2 text-right font-mono text-sm"
      />
    </div>
  );
}

function PriceField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div>
      <label className="block text-xs text-ink/55">{label}</label>
      <input
        type="number"
        min={0}
        step={1000}
        value={value}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        className="mt-1.5 w-full rounded-lg border border-line px-3 py-2 text-right font-mono text-sm"
      />
    </div>
  );
}

function ImportBar({
  kind,
  fileRef,
  onFile,
  errors,
  notice,
}: {
  kind: ImportKind;
  fileRef: React.RefObject<HTMLInputElement>;
  onFile: (file: File) => void;
  errors: string[];
  notice: string;
}) {
  return (
    <div className="mb-3">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => downloadTemplate(kind)} className="text-xs font-medium text-ink/50 hover:text-navy hover:underline">
          Tải file mẫu Excel
        </button>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="rounded-full border border-line bg-white px-3 py-1 text-xs font-semibold text-navy hover:border-navy/40"
        >
          Nhập từ Excel
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onFile(file);
            e.target.value = "";
          }}
        />
      </div>
      {notice && <p className="mt-2 text-xs font-medium text-energy">{notice}</p>}
      {errors.length > 0 && (
        <div className="mt-2 rounded-lg border border-red-200 bg-red-50 p-3">
          <p className="text-xs font-semibold text-red-700">Không nhập được — vui lòng sửa file và thử lại:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-red-600">
            {errors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function CatalogSection({ title, onAdd, children }: { title: string; onAdd: () => void; children: React.ReactNode }) {
  return (
    <div className="mt-6 rounded-2xl border border-line bg-white">
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <h2 className="font-display font-semibold text-navy">{title}</h2>
        <button type="button" onClick={onAdd} className="text-sm font-medium text-solarblue hover:underline">
          + Thêm dòng
        </button>
      </div>
      <div className="overflow-x-auto p-3">{children}</div>
    </div>
  );
}
