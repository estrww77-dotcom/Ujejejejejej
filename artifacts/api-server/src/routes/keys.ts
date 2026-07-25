import { Router, type IRouter } from "express";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, apiKeysTable } from "@workspace/db";
import { requireApiKey, generateApiKey } from "../middlewares/auth";

const router: IRouter = Router();

const CreateKeyBody = z.object({
  name: z.string().min(1, "Key name is required"),
});

// GET /keys — list all API keys (hashes are never returned)
router.get("/keys", requireApiKey, async (req, res): Promise<void> => {
  const keys = await db
    .select({
      id: apiKeysTable.id,
      name: apiKeysTable.name,
      isActive: apiKeysTable.isActive,
      lastUsedAt: apiKeysTable.lastUsedAt,
      createdAt: apiKeysTable.createdAt,
    })
    .from(apiKeysTable)
    .orderBy(apiKeysTable.createdAt);

  res.json({ keys });
});

// POST /keys — create a new API key
router.post("/keys", requireApiKey, async (req, res): Promise<void> => {
  const parsed = CreateKeyBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { raw, hash } = generateApiKey();

  const [created] = await db
    .insert(apiKeysTable)
    .values({ name: parsed.data.name, keyHash: hash, isActive: true })
    .returning({
      id: apiKeysTable.id,
      name: apiKeysTable.name,
      isActive: apiKeysTable.isActive,
      createdAt: apiKeysTable.createdAt,
    });

  req.log.info({ id: created.id, name: created.name }, "New API key created");

  // Return the raw key ONCE — it cannot be retrieved again
  res.status(201).json({
    ...created,
    api_key: raw,
    warning: "Save this key now — it will never be shown again.",
  });
});

// DELETE /keys/:id — revoke an API key
router.delete("/keys/:id", requireApiKey, async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);

  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid key ID" });
    return;
  }

  const [key] = await db
    .select()
    .from(apiKeysTable)
    .where(eq(apiKeysTable.id, id));

  if (!key) {
    res.status(404).json({ error: "API key not found" });
    return;
  }

  await db
    .update(apiKeysTable)
    .set({ isActive: false })
    .where(eq(apiKeysTable.id, id));

  req.log.info({ id }, "API key revoked");
  res.json({ message: `Key '${key.name}' (id: ${id}) has been revoked.` });
});

export default router;
