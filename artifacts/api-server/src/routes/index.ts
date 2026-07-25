import { Router, type IRouter } from "express";
import healthRouter from "./health";
import paymentsRouter from "./payments";
import pricesRouter from "./prices";
import keysRouter from "./keys";

const router: IRouter = Router();

router.use(healthRouter);
router.use(paymentsRouter);
router.use(pricesRouter);
router.use(keysRouter);

export default router;
