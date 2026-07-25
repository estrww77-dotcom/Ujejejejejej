import { Router, type IRouter } from "express";
import { z } from "zod";
import { eq, desc, sql, and, type SQL } from "drizzle-orm";
import { db, paymentsTable } from "@workspace/db";
import { requireApiKey } from "../middlewares/auth";
import { deriveAddress, SUPPORTED_CURRENCIES } from "../lib/wallet";
import { fetchPrices, verifyPayment } from "../lib/blockchain";

const router: IRouter = Router();

const CreatePaymentBody = z.object({
  currency: z.enum(["BTC", "ETH", "LTC", "USDT"]),
  amount_usd: z.number().positive("amount_usd must be a positive number"),
  external_id: z.string().optional(),
  description: z.string().optional(),
  expires_in_minutes: z.number().int().min(10).max(1440).optional().default(60),
  metadata: z.record(z.unknown()).optional(),
});

const ListPaymentsQuery = z.object({
  status: z
    .enum(["pending", "confirmed", "expired", "cancelled"])
    .optional(),
  currency: z.enum(["BTC", "ETH", "LTC", "USDT"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

function formatPayment(p: typeof paymentsTable.$inferSelect) {
  return {
    id: p.id,
    external_id: p.externalId,
    currency: p.currency,
    amount_usd: parseFloat(p.amountUsd),
    amount_crypto: parseFloat(p.amountCrypto),
    address: p.address,
    status: p.status,
    confirmations: p.confirmations,
    tx_hash: p.txHash,
    description: p.description,
    expires_at: p.expiresAt,
    created_at: p.createdAt,
    updated_at: p.updatedAt,
    metadata: p.metadata,
  };
}

// POST /payments — create a new payment request
router.post("/payments", requireApiKey, async (req, res): Promise<void> => {
  const parsed = CreatePaymentBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { currency, amount_usd, external_id, description, expires_in_minutes, metadata } =
    parsed.data;

  // Fetch live prices
  let prices: Record<string, number>;
  try {
    prices = await fetchPrices();
  } catch (err) {
    req.log.error({ err }, "Failed to fetch crypto prices");
    res.status(502).json({ error: "Could not fetch current crypto prices. Try again shortly." });
    return;
  }

  const price = prices[currency];
  if (!price || price === 0) {
    res.status(502).json({ error: `No price data available for ${currency}` });
    return;
  }

  const amountCrypto = amount_usd / price;

  // Get next unique derivation index
  const [indexResult] = await db
    .select({ maxIdx: sql<number>`COALESCE(MAX(${paymentsTable.derivationIndex}), -1)` })
    .from(paymentsTable);

  const derivationIndex = (indexResult?.maxIdx ?? -1) + 1;

  // Derive wallet address
  let address: string;
  try {
    address = deriveAddress(currency, derivationIndex);
  } catch (err) {
    req.log.error({ err }, "Failed to derive wallet address");
    res.status(500).json({ error: "Failed to generate payment address. Is WALLET_MNEMONIC set?" });
    return;
  }

  const expiresAt = new Date(Date.now() + expires_in_minutes * 60 * 1000);

  const [payment] = await db
    .insert(paymentsTable)
    .values({
      externalId: external_id,
      currency,
      amountUsd: amount_usd.toString(),
      amountCrypto: amountCrypto.toFixed(18),
      address,
      derivationIndex,
      status: "pending",
      confirmations: 0,
      description,
      expiresAt,
      metadata: metadata ?? null,
    })
    .returning();

  req.log.info({ id: payment.id, currency, amount_usd }, "Payment created");
  res.status(201).json(formatPayment(payment));
});

// GET /payments — list all payments
router.get("/payments", requireApiKey, async (req, res): Promise<void> => {
  const parsed = ListPaymentsQuery.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { status, currency, limit, offset } = parsed.data;

  const conditions: SQL[] = [];
  if (status) conditions.push(eq(paymentsTable.status, status));
  if (currency) conditions.push(eq(paymentsTable.currency, currency));

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [payments, countResult] = await Promise.all([
    db
      .select()
      .from(paymentsTable)
      .where(whereClause)
      .orderBy(desc(paymentsTable.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ total: sql<string>`COUNT(*)` }).from(paymentsTable).where(whereClause),
  ]);

  res.json({
    payments: payments.map(formatPayment),
    total: parseInt(countResult[0]?.total ?? "0", 10),
    limit,
    offset,
  });
});

// GET /payments/:id — get a payment by ID
router.get("/payments/:id", requireApiKey, async (req, res): Promise<void> => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

  if (!id) {
    res.status(400).json({ error: "Missing payment ID" });
    return;
  }

  const [payment] = await db
    .select()
    .from(paymentsTable)
    .where(eq(paymentsTable.id, id));

  if (!payment) {
    res.status(404).json({ error: "Payment not found" });
    return;
  }

  res.json(formatPayment(payment));
});

// POST /payments/:id/verify — check the blockchain for incoming funds
router.post("/payments/:id/verify", requireApiKey, async (req, res): Promise<void> => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

  if (!id) {
    res.status(400).json({ error: "Missing payment ID" });
    return;
  }

  const [payment] = await db
    .select()
    .from(paymentsTable)
    .where(eq(paymentsTable.id, id));

  if (!payment) {
    res.status(404).json({ error: "Payment not found" });
    return;
  }

  if (payment.status === "cancelled") {
    res.status(400).json({ error: "Payment is cancelled and cannot be verified" });
    return;
  }

  // Auto-expire
  if (payment.status === "pending" && new Date() > payment.expiresAt) {
    const [updated] = await db
      .update(paymentsTable)
      .set({ status: "expired" })
      .where(eq(paymentsTable.id, id))
      .returning();
    res.json({ ...formatPayment(updated), blockchain: null });
    return;
  }

  let result;
  try {
    result = await verifyPayment(
      payment.currency,
      payment.address,
      parseFloat(payment.amountCrypto),
    );
  } catch (err) {
    req.log.error({ err, id }, "Blockchain verification failed");
    res.status(502).json({
      error: "Could not reach the blockchain explorer. Try again shortly.",
      details: err instanceof Error ? err.message : String(err),
    });
    return;
  }

  let newStatus = payment.status;
  if (payment.status === "pending" && result.isConfirmed) {
    newStatus = "confirmed";
  }

  const [updated] = await db
    .update(paymentsTable)
    .set({
      status: newStatus,
      confirmations: result.confirmations,
      txHash: result.txHash ?? payment.txHash,
    })
    .where(eq(paymentsTable.id, id))
    .returning();

  req.log.info({ id, status: newStatus, received: result.receivedAmount }, "Payment verified");

  res.json({
    ...formatPayment(updated),
    blockchain: {
      received_amount: result.receivedAmount,
      is_confirmed: result.isConfirmed,
      confirmations: result.confirmations,
      tx_hash: result.txHash,
    },
  });
});

// DELETE /payments/:id — cancel a pending payment
router.delete("/payments/:id", requireApiKey, async (req, res): Promise<void> => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

  if (!id) {
    res.status(400).json({ error: "Missing payment ID" });
    return;
  }

  const [payment] = await db
    .select()
    .from(paymentsTable)
    .where(eq(paymentsTable.id, id));

  if (!payment) {
    res.status(404).json({ error: "Payment not found" });
    return;
  }

  if (payment.status !== "pending") {
    res.status(400).json({
      error: `Cannot cancel a payment with status '${payment.status}'. Only pending payments can be cancelled.`,
    });
    return;
  }

  const [updated] = await db
    .update(paymentsTable)
    .set({ status: "cancelled" })
    .where(eq(paymentsTable.id, id))
    .returning();

  req.log.info({ id }, "Payment cancelled");
  res.json(formatPayment(updated));
});

export const supportedCurrencies = SUPPORTED_CURRENCIES;
export default router;
