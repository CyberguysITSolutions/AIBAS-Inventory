import { Router, type IRouter } from "express";
import accountRouter from "./account";
import catalogRouter from "./catalog";
import ordersRouter from "./orders";
import ticketsRouter from "./tickets";

const router: IRouter = Router();

router.use(accountRouter);
router.use(catalogRouter);
router.use(ordersRouter);
router.use(ticketsRouter);

export default router;
