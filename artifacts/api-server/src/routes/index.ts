import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import platformRouter from "./platform";
import setupRouter from "./setup";
import stockRouter from "./stock";
import adminRouter from "./admin";

const router: IRouter = Router();

router.use(healthRouter);
router.use(platformRouter);
router.use(authRouter);
router.use(setupRouter);
router.use(stockRouter);
router.use(adminRouter);

export default router;
