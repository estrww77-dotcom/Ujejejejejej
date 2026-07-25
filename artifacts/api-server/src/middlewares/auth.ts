import { createHash, randomBytes } from "node:crypto";
import { type Request, type Response, type NextFunction } from "express";
import { db, apiKeysTable } from "@workspace/db";
import { eq } from "drizzle-orm";

function hashKey(rawKey: string): string {
  return createHash("sha256").update(rawKey).digest("hex");
}

/**
 * Middleware that validates the X-API-Key header.
 *
 * Checks:
 *   1. The master key stored in API_KEY_HASH env var.
 *   2. Any active keys stored in the api_keys table.
 *
 * Updates `last_used_at` asynchronously for DB keys.
 */
export async function requireApiKey(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const rawKey = req.headers["x-api-key"];

  if (!rawKey || typeof rawKey !== "string") {
    res.status(401).json({
      error: "Missing API key. Provide it in the X-API-Key header.",
    });
    return;
  }

  const keyHash = hashKey(rawKey);

  // Check against master key in env var
  const masterHash = process.env["API_KEY_HASH"];
  if (masterHash && keyHash === masterHash) {
    next();
    return;
  }

  // Check against database keys
  try {
    const [dbKey] = await db
      .select()
      .from(apiKeysTable)
      .where(eq(apiKeysTable.keyHash, keyHash));

    if (dbKey && dbKey.isActive) {
      // Fire-and-forget: update last_used_at without blocking the request
      db.update(apiKeysTable)
        .set({ lastUsedAt: new Date() })
        .where(eq(apiKeysTable.id, dbKey.id))
        .catch(() => {
          // non-critical, ignore
        });

      next();
      return;
    }
  } catch (err) {
    req.log.error({ err }, "Database error during API key validation");
    res.status(500).json({ error: "Internal server error" });
    return;
  }

  res.status(401).json({ error: "Invalid or inactive API key." });
}

export function generateApiKey(): { raw: string; hash: string } {
  const raw = "pgw_live_" + randomBytes(24).toString("hex");
  const hash = hashKey(raw);
  return { raw, hash };
}
