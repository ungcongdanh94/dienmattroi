import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getQuotes, appendQuote, getQuoteSnapshot, updateQuote, type QuoteRecord, type QuoteListItem } from "@/lib/quotes-store";
import { applyTracking, isQuoteStatus } from "@/lib/quote-status";
import { mergeQuoteEdit } from "@/lib/quote-edit";
import { verifySessionToken, ADMIN_COOKIE_NAME } from "@/lib/admin-auth";

export async function GET(req: Request) {
  const store = await cookies();
  const token = store.get(ADMIN_COOKIE_NAME)?.value;
  if (!verifySessionToken(token)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const id = new URL(req.url).searchParams.get("id");
  if (id) {
    const snapshot = getQuoteSnapshot(id);
    if (!snapshot) return NextResponse.json({ error: "Báo giá này không có dữ liệu lưu để mở lại" }, { status: 404 });
    return NextResponse.json(snapshot);
  }
  const list: QuoteListItem[] = getQuotes().map(({ snapshot, ...rest }) => ({ ...rest, hasSnapshot: !!snapshot }));
  return NextResponse.json(list);
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body.quoteCode !== "string") {
    return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
  }

  // Chỉ nhận snapshot nếu đúng dạng và không quá lớn (tránh phình file lưu trữ)
  const snap = body.snapshot;
  const snapshot =
    snap && typeof snap === "object" && Array.isArray(snap.items) && JSON.stringify(snap).length < 100_000 ? snap : undefined;

  const record: QuoteRecord = {
    id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
    quoteCode: body.quoteCode,
    customerName: body.customerName || "",
    customerPhone: body.customerPhone || "",
    siteAddress: body.siteAddress || "",
    systemType: body.systemType || "",
    pvSizeKwp: Number(body.pvSizeKwp) || 0,
    panelBrand: body.panelBrand || "",
    inverterBrand: body.inverterBrand || "",
    batteryBrand: body.batteryBrand || null,
    totalPaymentVnd: Number(body.totalPaymentVnd) || 0,
    exportKind: body.exportKind === "pdf" ? "pdf" : body.exportKind === "xlsx" ? "xlsx" : "png",
    ...(snapshot ? { snapshot } : {}),
  };

  appendQuote(record);
  return NextResponse.json({ ok: true });
}

/** Sửa báo giá đã lưu (chỉ quản trị). Tổng tiền luôn được tính lại ở đây. */
export async function PUT(req: Request) {
  const store = await cookies();
  if (!verifySessionToken(store.get(ADMIN_COOKIE_NAME)?.value)) {
    return NextResponse.json({ error: "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại" }, { status: 401 });
  }
  const body = await req.json().catch(() => null);
  const data = body?.data;
  if (typeof body?.id !== "string" || !data || typeof data !== "object") {
    return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
  }
  const current = getQuotes().find((q) => q.id === body.id);
  if (!current) return NextResponse.json({ error: "Không tìm thấy báo giá này" }, { status: 404 });

  const snapshot = current.snapshot ? mergeQuoteEdit(current.snapshot, data) : undefined;
  if (typeof snapshot === "string") return NextResponse.json({ error: snapshot }, { status: 400 });

  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const updated = updateQuote(body.id, (q) => ({
    ...q,
    updatedAt: new Date().toISOString(),
    customerName: str(data.customerName, 200),
    customerPhone: str(data.customerPhone, 40),
    siteAddress: str(data.siteAddress, 300),
    ...(snapshot
      ? {
          snapshot,
          pvSizeKwp: snapshot.panel ? snapshot.totalKwp : q.pvSizeKwp,
          panelBrand: snapshot.panel?.brand ?? q.panelBrand,
          inverterBrand: snapshot.inverter.brand,
          batteryBrand: snapshot.battery?.brand ?? null,
          totalPaymentVnd: snapshot.totalPaymentVnd,
        }
      : {}),
  }));
  if (!updated) return NextResponse.json({ error: "Không tìm thấy báo giá này" }, { status: 404 });
  const { snapshot: _snapshot, ...rest } = updated;
  return NextResponse.json({ ...rest, hasSnapshot: !!_snapshot } satisfies QuoteListItem);
}

/** Cập nhật trạng thái / ghi chú theo dõi (chỉ quản trị) */
export async function PATCH(req: Request) {
  const store = await cookies();
  if (!verifySessionToken(store.get(ADMIN_COOKIE_NAME)?.value)) {
    return NextResponse.json({ error: "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại" }, { status: 401 });
  }
  const body = await req.json().catch(() => null);
  const okStatus = body?.status === undefined || body.status === null || isQuoteStatus(body.status);
  const okNote = body?.note === undefined || typeof body.note === "string";
  if (typeof body?.id !== "string" || !okStatus || !okNote) {
    return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
  }
  const at = new Date().toISOString();
  const updated = updateQuote(body.id, (q) => ({ ...q, tracking: applyTracking(q.tracking, { status: body.status, note: body.note }, at) }));
  if (!updated) return NextResponse.json({ error: "Không tìm thấy báo giá này" }, { status: 404 });
  const { snapshot, ...rest } = updated;
  return NextResponse.json({ ...rest, hasSnapshot: !!snapshot } satisfies QuoteListItem);
}
