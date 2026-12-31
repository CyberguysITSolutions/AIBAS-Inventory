import { Router, type IRouter } from "express";
import healthRouter from "./health";
import customerRouter from "./customer";
import salesRouter from "./sales";

const router: IRouter = Router();

router.use(healthRouter);
router.use(customerRouter);
router.use(salesRouter);

export default router;
