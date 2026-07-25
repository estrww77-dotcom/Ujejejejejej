import {
  pgTable,
  text,
  numeric,
  integer,
  timestamp,
  jsonb,
  uuid,
} from "drizzle-orm/pg-core";

export const paymentsTable = pgTable("payments", {
  id: uuid("id").primaryKey().defaultRandom(),
  externalId: text("external_id"),
  currency: text("currency").notNull(), // BTC | ETH | LTC | USDT
  amountUsd: numeric("amount_usd", { precision: 20, scale: 8 }).notNull(),
  amountCrypto: numeric("amount_crypto", { precision: 30, scale: 18 }).notNull(),
  address: text("address").notNull(),
  derivationIndex: integer("derivation_index").notNull(),
  status: text("status").notNull().default("pending"), // pending | confirmed | expired | cancelled
  confirmations: integer("confirmations").notNull().default(0),
  txHash: text("tx_hash"),
  description: text("description"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
  metadata: jsonb("metadata"),
});

export type Payment = typeof paymentsTable.$inferSelect;
