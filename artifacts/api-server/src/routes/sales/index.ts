import { Router, type IRouter } from "express";
import dashboardRouter from "./dashboard";
import customersRouter from "./customers";
import catalogRouter from "./catalog";

const router: IRouter = Router();

router.use(dashboardRouter);
router.use(catalogRouter);
router.use(customersRouter);

export default router;
