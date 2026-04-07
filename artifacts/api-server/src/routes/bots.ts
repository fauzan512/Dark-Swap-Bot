import { Router } from "express";
import { getBotStatuses, getBotStatus, startBot, stopBot } from "../lib/bot-engine";

const router = Router();

router.get("/bots", (_req, res) => {
  res.json({ bots: getBotStatuses() });
});

router.get("/bots/:accountId/status", (req, res) => {
  const status = getBotStatus(req.params.accountId);
  if (!status) {
    res.status(404).json({ error: "Account not found" });
    return;
  }
  res.json(status);
});

router.post("/bots/:accountId/start", (req, res) => {
  const success = startBot(req.params.accountId);
  if (!success) {
    res.status(404).json({ error: "Account not found" });
    return;
  }
  res.json({ success: true, message: "Bot started" });
});

router.post("/bots/:accountId/stop", (req, res) => {
  const success = stopBot(req.params.accountId);
  if (!success) {
    res.status(404).json({ error: "Account not found" });
    return;
  }
  res.json({ success: true, message: "Bot stopped" });
});

export default router;
