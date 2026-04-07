import { Router, type IRouter } from "express";
import healthRouter from "./health";
import accountsRouter from "./accounts";
import configRouter from "./config";
import botsRouter from "./bots";
import logsRouter from "./logs";

const router: IRouter = Router();

router.use(healthRouter);
router.use(accountsRouter);
router.use(configRouter);
router.use(botsRouter);
router.use(logsRouter);

export default router;
