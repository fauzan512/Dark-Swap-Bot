import { Router } from "express";
import { z } from "zod";
import {
  getAccounts,
  addAccount,
  deleteAccount,
} from "../lib/bot-engine";

const router = Router();

router.get("/accounts", (_req, res) => {
  res.json({ accounts: getAccounts().map(({ id, label, createdAt }) => ({ id, label, createdAt })) });
});

router.post("/accounts", (req, res) => {
  const schema = z.object({
    mnemonic: z.string().min(1),
    label: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input: mnemonic is required" });
    return;
  }
  const { mnemonic, label } = parsed.data;
  const account = addAccount(mnemonic, label);
  res.status(201).json({ id: account.id, label: account.label, createdAt: account.createdAt });
});

router.delete("/accounts/:id", (req, res) => {
  const { id } = req.params;
  const success = deleteAccount(id);
  if (!success) {
    res.status(404).json({ error: "Account not found" });
    return;
  }
  res.json({ success: true, message: "Account deleted" });
});

export default router;
