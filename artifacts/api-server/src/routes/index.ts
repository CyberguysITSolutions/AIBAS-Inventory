import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import platformRouter from "./platform";
import setupRouter from "./setup";
import stockRouter from "./stock";
import adminRouter from "./admin";
import purchasingRouter from "./purchasing";
import transfersCountsRouter from "./transfers-counts";
import importDashboardRouter from "./import-dashboard";
import aiRouter from "./ai";

const router: IRouter = Router();

router.use(healthRouter);
router.use(platformRouter);
router.use(authRouter);
router.use(setupRouter);
router.use(stockRouter);
router.use(adminRouter);
router.use(purchasingRouter);
router.use(transfersCountsRouter);
router.use(importDashboardRouter);
router.use(aiRouter);

export default router;
