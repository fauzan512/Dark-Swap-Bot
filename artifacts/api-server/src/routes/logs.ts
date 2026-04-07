import { Router } from "express";
import { getLogs } from "../lib/bot-engine";

const router = Router();

router.get("/logs", (req, res) => {
  const accountId = req.query.accountId as string | undefined;
  const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 100;
  res.json({ logs: getLogs(accountId, limit) });
});

export default router;
