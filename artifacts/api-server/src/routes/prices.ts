import { Router, type IRouter } from "express";
import { requireApiKey } from "../middlewares/auth";
import { fetchPrices } from "../lib/blockchain";

const router: IRouter = Router();

// GET /prices — get current USD prices for all supported cryptocurrencies
router.get("/prices", requireApiKey, async (req, res): Promise<void> => {
  try {
    const prices = await fetchPrices();
    res.json({
      prices,
      currency: "USD",
      source: "CoinGecko",
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    req.log.error({ err }, "Failed to fetch prices");
    res.status(502).json({
      error: "Could not fetch crypto prices. Try again shortly.",
      details: err instanceof Error ? err.message : String(err),
    });
  }
});

export default router;
