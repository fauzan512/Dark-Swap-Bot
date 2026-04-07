import { Router } from "express";
import { z } from "zod";
import { getConfig, updateConfig } from "../lib/bot-engine";

const router = Router();

router.get("/config", (_req, res) => {
  res.json(getConfig());
});

router.put("/config", (req, res) => {
  const schema = z.object({
    minSwapCc: z.number().positive(),
    minSwapUsdc: z.number().positive(),
    swapAmountCc: z.number().positive(),
    swapAmountUsdc: z.number().positive(),
    pollInterval: z.number().int().positive(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid config" });
    return;
  }
  const updated = updateConfig(parsed.data);
  res.json(updated);
});

export default router;
