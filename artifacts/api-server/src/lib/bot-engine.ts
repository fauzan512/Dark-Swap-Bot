import crypto from "crypto";
import https from "https";
import { logger } from "./logger";

// =========================================================================
// TYPES
// =========================================================================
export interface Account {
  id: string;
  label: string;
  mnemonic: string;
  createdAt: string;
}

export interface BotConfig {
  minSwapCc: number;
  minSwapUsdc: number;
  swapAmountCc: number;
  swapAmountUsdc: number;
  pollInterval: number;
}

export interface BotStatus {
  accountId: string;
  label: string;
  running: boolean;
  partyId: string | null;
  swapSuccessCount: number;
  swapFailCount: number;
  totalVolume: number;
  hourlyVolume: number;
  lastBalance: { usdc: number; cc: number };
  lastActivity: string | null;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  level: "INFO" | "SUCCESS" | "ERROR" | "WARNING" | "SWAP" | "RECAP";
  message: string;
  accountId: string;
  sessionId: string;
}

export interface LogSession {
  id: string;
  accountId: string;
  cycleNumber: number;
  label: string;
  startTime: string;
  endTime: string | null;
  status: "running" | "completed" | "failed";
  logs: LogEntry[];
}

// =========================================================================
// CONSTANTS
// =========================================================================
const WALLET_API = "https://wallet-backend.main.digik.cantor8.tech/api";
const VECTOR_API = "https://api.vectornine.tech";
const CC_PRICE = 0.15;
const MAX_LOGS = 1000;

// =========================================================================
// STATE STORE (in-memory)
// =========================================================================
const accounts: Map<string, Account> = new Map();
const botStatuses: Map<string, BotStatus> = new Map();
const botStopFlags: Map<string, boolean> = new Map();
const logs: LogEntry[] = [];

let config: BotConfig = {
  minSwapCc: 11.0,
  minSwapUsdc: 1.7,
  swapAmountCc: 11.0,
  swapAmountUsdc: 1.7,
  pollInterval: 15,
};

// =========================================================================
// HELPER: fetch with no SSL verification (like Python's verify=False)
// =========================================================================
const httpsAgent = new https.Agent({ rejectUnauthorized: false });

async function apiFetch(
  url: string,
  options: RequestInit & { headers?: Record<string, string> } = {}
): Promise<Response> {
  return fetch(url, {
    ...options,
    // @ts-ignore — node-fetch compatible
    agent: httpsAgent,
    signal: AbortSignal.timeout(60000),
  });
}

// =========================================================================
// LOGGING
// =========================================================================
function addLog(
  accountId: string,
  level: LogEntry["level"],
  message: string
): void {
  const entry: LogEntry = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    level,
    message,
    accountId,
  };
  logs.push(entry);
  if (logs.length > MAX_LOGS) {
    logs.splice(0, logs.length - MAX_LOGS);
  }
  logger.info({ accountId, level, message }, "bot-log");
}

// =========================================================================
// KEY DERIVATION — BIP32 secp256k1 → Ed25519 (pure JS)
// =========================================================================
import { createHmac } from "crypto";

const SECP256K1_N = BigInt(
  "0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141"
);

function bip32Master(seedBytes: Uint8Array): {
  key: bigint;
  chain: Uint8Array;
} {
  const mac = createHmac("sha512", Buffer.from("Bitcoin seed"));
  mac.update(seedBytes);
  const I = mac.digest();
  const key = BigInt("0x" + I.subarray(0, 32).toString("hex"));
  const chain = I.subarray(32);
  return { key, chain };
}

function bip32ChildHardened(
  keyInt: bigint,
  chain: Uint8Array,
  index: number
): { key: bigint; chain: Uint8Array } {
  const idx = (index | 0x80000000) >>> 0;
  const keyBytes = Buffer.alloc(32);
  let tmp = keyInt;
  for (let i = 31; i >= 0; i--) {
    keyBytes[i] = Number(tmp & 0xffn);
    tmp >>= 8n;
  }
  const data = Buffer.concat([
    Buffer.from([0x00]),
    keyBytes,
    Buffer.from([
      (idx >> 24) & 0xff,
      (idx >> 16) & 0xff,
      (idx >> 8) & 0xff,
      idx & 0xff,
    ]),
  ]);
  const mac = createHmac("sha512", chain);
  mac.update(data);
  const I = mac.digest();
  const IL = BigInt("0x" + I.subarray(0, 32).toString("hex"));
  const childKey = (IL + keyInt) % SECP256K1_N;
  return { key: childKey, chain: I.subarray(32) };
}

async function mnemonicToSeed(mnemonic: string): Promise<Uint8Array> {
  const { mnemonicToSeedSync } = await import("bip39");
  return mnemonicToSeedSync(mnemonic, "");
}

async function derivePrivateKey(mnemonic: string): Promise<Uint8Array> {
  const seed = await mnemonicToSeed(mnemonic);
  let { key, chain } = bip32Master(seed);
  for (const p of [501, 800245900, 0, 0, 0]) {
    ({ key, chain } = bip32ChildHardened(key, chain, p));
  }
  const keyBytes = Buffer.alloc(32);
  let tmp = key;
  for (let i = 31; i >= 0; i--) {
    keyBytes[i] = Number(tmp & 0xffn);
    tmp >>= 8n;
  }
  return keyBytes;
}

// =========================================================================
// ED25519 SIGNING (using Node.js crypto)
// =========================================================================
function ed25519Sign(
  privateKeyBytes: Uint8Array,
  message: Uint8Array | string
): { signature: Uint8Array; publicKey: Uint8Array } {
  const { createPrivateKey, sign } = crypto;
  const msg =
    typeof message === "string" ? Buffer.from(message) : Buffer.from(message);

  // Node's Ed25519 private key format (PKCS#8 DER for Ed25519 seed)
  const prefix = Buffer.from(
    "302e020100300506032b657004220420",
    "hex"
  );
  const keyDer = Buffer.concat([prefix, Buffer.from(privateKeyBytes)]);
  const privateKey = createPrivateKey({ key: keyDer, format: "der", type: "pkcs8" });

  const sigBuffer = sign(null, msg, privateKey);
  // Get public key from private key
  const { createPublicKey } = crypto;
  const publicKey = createPublicKey(privateKey);
  const pubDer = publicKey.export({ type: "spki", format: "der" }) as Buffer;
  // The last 32 bytes of SPKI DER for Ed25519 is the public key
  const pubKeyBytes = pubDer.subarray(pubDer.length - 32);
  return {
    signature: new Uint8Array(sigBuffer),
    publicKey: new Uint8Array(pubKeyBytes),
  };
}

function bytesToHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

// =========================================================================
// ORDER ID GENERATOR
// =========================================================================
function genOrderId(): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let result = "ord_";
  for (let i = 0; i < 16; i++) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
  return result;
}

// =========================================================================
// SLEEP
// =========================================================================
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// =========================================================================
// BOT RUNNER CLASS
// =========================================================================
class SwapBot {
  private accountId: string;
  private label: string;
  private mnemonic: string;
  private privateKeyBytes: Uint8Array | null = null;
  private publicKeyHex: string = "";
  private partyId: string | null = null;
  private walletToken: string | null = null;
  private vectorToken: string | null = null;

  constructor(account: Account) {
    this.accountId = account.id;
    this.label = account.label;
    this.mnemonic = account.mnemonic;
  }

  private log(level: LogEntry["level"], message: string): void {
    addLog(this.accountId, level, `[${this.label}] ${message}`);
  }

  private updateStatus(partial: Partial<BotStatus>): void {
    const current = botStatuses.get(this.accountId);
    if (current) {
      botStatuses.set(this.accountId, { ...current, ...partial });
    }
  }

  private walletHeaders(): Record<string, string> {
    const h: Record<string, string> = {
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    };
    if (this.walletToken) {
      h["Authorization"] = `Bearer ${this.walletToken}`;
    }
    return h;
  }

  private vectorHeaders(): Record<string, string> {
    const h: Record<string, string> = {
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    };
    if (this.vectorToken) {
      h["Authorization"] = `Bearer ${this.vectorToken}`;
    }
    return h;
  }

  private async vectorRequest(
    method: string,
    url: string,
    body?: unknown,
    maxRetries = 5
  ): Promise<Response | null> {
    for (let i = 0; i < maxRetries; i++) {
      if (botStopFlags.get(this.accountId)) return null;
      try {
        const r = await apiFetch(url, {
          method,
          headers: this.vectorHeaders(),
          body: body ? JSON.stringify(body) : undefined,
        });
        if ([500, 502, 503, 504].includes(r.status)) {
          const wait = 5000 + i * 3000;
          this.log(
            "WARNING",
            `Vector API Error ${r.status} retry ${i + 1}/${maxRetries} (${wait / 1000}s)...`
          );
          await sleep(wait);
          continue;
        }
        return r;
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        if (msg.includes("timeout") || msg.includes("abort")) {
          const wait = 5000 + i * 3000;
          this.log(
            "WARNING",
            `Vector timeout retry ${i + 1}/${maxRetries} (${wait / 1000}s)...`
          );
          await sleep(wait);
        } else {
          this.log("ERROR", `Vector request error: ${msg}`);
          await sleep(5000);
        }
      }
    }
    return null;
  }

  async loginWallet(): Promise<boolean> {
    this.log("INFO", "Login wallet via signature...");
    try {
      const r = await apiFetch(`${WALLET_API}/accounts/recovery_v3`, {
        method: "POST",
        headers: this.walletHeaders(),
        body: JSON.stringify({ public_keys: [this.publicKeyHex] }),
      });
      const data = await r.json();
      const res = data?.results || [];
      if (!res.length || !res[0]) {
        this.log("ERROR", "Gagal menemukan party_id dari public key.");
        return false;
      }
      this.partyId = res[0].party_id;
      this.updateStatus({ partyId: this.partyId });
      this.log("SUCCESS", `Party ID: ${this.partyId}`);

      const cr = await apiFetch(`${WALLET_API}/auth/challenge`, {
        method: "POST",
        headers: this.walletHeaders(),
        body: JSON.stringify({ party_id: this.partyId, scopes: [] }),
      });
      const crData = await cr.json();
      const challenge = crData.challenge;
      if (!challenge || !this.privateKeyBytes) return false;

      const { signature } = ed25519Sign(
        this.privateKeyBytes,
        Buffer.from(challenge)
      );
      const sigHex = bytesToHex(signature);

      const lr = await apiFetch(`${WALLET_API}/auth/login`, {
        method: "POST",
        headers: this.walletHeaders(),
        body: JSON.stringify({
          party_id: this.partyId,
          signature: sigHex,
          challenge,
        }),
      });

      if (lr.status === 200) {
        const lrData = await lr.json();
        this.walletToken = lrData.access_token;
        this.log("SUCCESS", "Login Wallet Sukses!");
        return true;
      } else {
        const errText = await lr.text();
        this.log("ERROR", `Login gagal: ${errText}`);
        return false;
      }
    } catch (e: unknown) {
      this.log("ERROR", `Error login wallet: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }

  async loginVector(maxRetries = 10): Promise<boolean> {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      if (botStopFlags.get(this.accountId)) return false;
      this.log("INFO", `Login VectorNine API... (percobaan ${attempt}/${maxRetries})`);
      try {
        const r = await this.vectorRequest("GET", `${VECTOR_API}/auth/nonce`);
        if (!r || r.status !== 200) {
          this.log("ERROR", `Nonce gagal [HTTP ${r?.status ?? "null"}]`);
          continue;
        }

        const nonceData = await r.json();
        const nonce = nonceData?.nonce;
        if (!nonce) {
          this.log("ERROR", "Nonce kosong");
          continue;
        }

        const sr = await this.vectorRequest(
          "POST",
          `${VECTOR_API}/auth/signature`,
          { cantonAddress: this.partyId, nonce }
        );

        if (sr && sr.status === 200) {
          const srData = await sr.json();
          this.vectorToken = srData.accessToken;
          this.log("SUCCESS", "Login Vector Sukses!");
          return true;
        } else {
          this.log("ERROR", `Signature gagal [HTTP ${sr?.status ?? "null"}]`);
        }
      } catch (e: unknown) {
        this.log("ERROR", `Error login vector: ${e instanceof Error ? e.message : String(e)}`);
      }

      if (attempt < maxRetries) {
        const wait = Math.min(10000 * attempt, 60000);
        this.log("WARNING", `Tunggu ${wait / 1000}s sebelum retry...`);
        await sleep(wait);
      }
    }
    this.log("ERROR", "Gagal login Vector setelah semua percobaan.");
    return false;
  }

  async getBalance(): Promise<{ usdc: number; cc: number }> {
    try {
      const r = await apiFetch(`${WALLET_API}/balance`, {
        headers: this.walletHeaders(),
      });
      if (r.status === 200) {
        const data = await r.json();
        const h = data?.holdings || {};
        const usdc = parseFloat(h?.USDCx?.balance ?? "0") || 0;
        const cc = parseFloat(h?.Amulet?.balance ?? "0") || 0;
        return { usdc, cc };
      } else if (r.status === 401) {
        this.log("WARNING", "Token wallet expire, re-login...");
        if (await this.loginWallet()) return this.getBalance();
      }
    } catch (e: unknown) {
      this.log("ERROR", `Error get balance: ${e instanceof Error ? e.message : String(e)}`);
    }
    return { usdc: 0, cc: 0 };
  }

  async executeApiTransfer(
    targetAddress: string,
    amount: number,
    memo: string,
    assetSymbol: string
  ): Promise<boolean> {
    this.log("INFO", `Transfer via API: ${amount} ${assetSymbol}...`);
    try {
      const pr = await apiFetch(`${WALLET_API}/transfer/prepare`, {
        method: "POST",
        headers: this.walletHeaders(),
        body: JSON.stringify({
          instrument_id: assetSymbol,
          receiver_party_id: targetAddress,
          amount: String(amount),
          reason: memo,
          app_name: "swap-v1",
        }),
      });

      if (pr.status === 401) {
        this.log("WARNING", "Token wallet expire saat transfer, re-login...");
        if (await this.loginWallet()) {
          return this.executeApiTransfer(targetAddress, amount, memo, assetSymbol);
        }
        return false;
      }

      if (pr.status !== 200) {
        const errText = await pr.text();
        this.log("ERROR", `Prepare gagal: ${errText}`);
        return false;
      }

      const pData = await pr.json();
      const commandId = pData.command_id;
      const preparedTxB64 = pData.prepared_tx_b64;
      const hashB64 = pData.hash_b64;
      const hashingScheme = pData.hashing_scheme_version;

      if (!hashB64 || !this.privateKeyBytes) return false;

      const txBytes = Buffer.from(hashB64, "base64");
      const { signature } = ed25519Sign(this.privateKeyBytes, txBytes);
      const signatureB64 = Buffer.from(signature).toString("base64");

      const er = await apiFetch(`${WALLET_API}/transaction/execute`, {
        method: "POST",
        headers: this.walletHeaders(),
        body: JSON.stringify({
          command_id: commandId,
          prepared_tx_b64: preparedTxB64,
          hashing_scheme_version: hashingScheme,
          signature_b64: signatureB64,
        }),
      });

      if (er.status === 200) {
        this.log("SUCCESS", `Transfer API SUKSES! (Cmd: ${commandId?.substring(0, 8)})`);
        return true;
      } else {
        const errText = await er.text();
        this.log("ERROR", `Execute gagal: ${errText}`);
        return false;
      }
    } catch (e: unknown) {
      this.log("ERROR", `Error api transfer: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }

  async doSwap(
    fromAsset: string,
    toAsset: string,
    amount: number,
    cfg: BotConfig
  ): Promise<boolean> {
    const assetLabel: Record<string, string> = {
      "0x0": "CC/Amulet",
      USDCX: "USDCx",
    };
    const dirName = `${assetLabel[fromAsset] ?? fromAsset} -> ${assetLabel[toAsset] ?? toAsset}`;
    const flooredAmount = Math.floor(amount * 10000) / 10000;
    this.log("SWAP", `=== SWAP: ${flooredAmount.toFixed(4)} ${dirName} ===`);

    const qr = await this.vectorRequest("POST", `${VECTOR_API}/quotes`, {
      fromAsset,
      fromChain: "CC",
      sendAmount: String(flooredAmount),
      toAsset,
      toChain: "CC",
    });

    if (!qr || qr.status !== 200) {
      const errMsg = qr ? await qr.text() : "Request returned null";
      this.log("ERROR", `Quote gagal: ${errMsg}`);
      return false;
    }

    const quoteData = await qr.json();
    const quoteId = quoteData?.quoteId;
    const orderId = genOrderId();

    const orReq = await this.vectorRequest("POST", `${VECTOR_API}/orders`, {
      orderId,
      quoteId,
      toAddress: this.partyId,
    });

    if (!orReq || ![200, 201].includes(orReq.status)) {
      if (orReq?.status === 401) {
        this.log("WARNING", "Token vector expire, re-login...");
        await this.loginVector();
        return false;
      }
      const errMsg = orReq ? await orReq.text() : "null";
      this.log("ERROR", `Order gagal: ${errMsg}`);
      return false;
    }

    const orderData = await orReq.json();
    const deposit = orderData?.deposit || {};
    const depositAddr = deposit.address || "";
    const depositMemo = deposit.memo || "";
    const depositAsset = deposit.asset || "";
    const depositAmount = parseFloat(deposit.amount ?? flooredAmount);

    this.log("INFO", `Order ${orderId} dibuat! Deposit: ${depositAmount} ${depositAsset}`);

    const uiAsset = depositAsset === "USDCX" ? "USDCx" : "Amulet";
    const success = await this.executeApiTransfer(
      depositAddr,
      depositAmount,
      depositMemo,
      uiAsset
    );

    if (!success) {
      this.log("ERROR", "Transfer HTTP gagal!");
      return false;
    }

    this.log("INFO", `Menunggu order ${orderId.substring(0, 12)}... diproses`);
    let lastStatus = "";
    let pollFail = 0;
    const MAX_POLL_FAIL = 60;
    const pollStart = Date.now();
    let lastLogTime = Date.now();

    while (true) {
      if (botStopFlags.get(this.accountId)) return false;
      try {
        const psr = await this.vectorRequest("GET", `${VECTOR_API}/orders/${orderId}`);
        if (psr && psr.status === 200) {
          pollFail = 0;
          const statusData = await psr.json();
          const status = statusData?.status || "";
          const now = Date.now();

          if (status !== lastStatus) {
            const elapsed = Math.floor((now - pollStart) / 1000);
            const m = Math.floor(elapsed / 60);
            const s = elapsed % 60;
            this.log(
              "INFO",
              `[${orderId.substring(0, 12)}...] ${lastStatus || "START"} -> ${status} (${m}m${s}s)`
            );
            lastStatus = status;
            lastLogTime = now;
          } else if (now - lastLogTime >= 60000) {
            const elapsed = Math.floor((now - pollStart) / 1000);
            const m = Math.floor(elapsed / 60);
            const s = elapsed % 60;
            this.log(
              "INFO",
              `[${orderId.substring(0, 12)}...] masih ${status}... (${m}m${s}s)`
            );
            lastLogTime = now;
          }

          if (status === "COMPLETED") {
            const usdVol =
              depositAsset === "USDCX"
                ? depositAmount
                : depositAmount * CC_PRICE;

            const current = botStatuses.get(this.accountId);
            if (current) {
              const updated: BotStatus = {
                ...current,
                totalVolume: current.totalVolume + usdVol,
                swapSuccessCount: current.swapSuccessCount + 1,
                hourlyVolume: current.hourlyVolume + usdVol,
                lastActivity: new Date().toISOString(),
              };
              botStatuses.set(this.accountId, updated);
            }

            const totalVol = botStatuses.get(this.accountId)?.totalVolume ?? 0;
            const elapsed = Math.floor((Date.now() - pollStart) / 1000);
            const m = Math.floor(elapsed / 60);
            const s = elapsed % 60;
            this.log(
              "SUCCESS",
              `SWAP SELESAI! +$${usdVol.toFixed(4)} | Total: $${totalVol.toFixed(2)} | Durasi: ${m}m${s}s`
            );
            return true;
          } else if (["EXPIRED", "CANCELLED", "FAILED"].includes(status)) {
            this.log("ERROR", `Order gagal, status: ${status}`);
            return false;
          }
        } else {
          pollFail++;
          if (pollFail >= MAX_POLL_FAIL) {
            this.log("ERROR", `Poll gagal ${MAX_POLL_FAIL}x berturut-turut, lewati order ini.`);
            return false;
          }
        }
      } catch (_e) {
        // silent
      }
      await sleep(10000);
    }
  }

  async waitAndClearActiveOrders(): Promise<void> {
    const orderTracker: Map<string, { lastStatus: string; firstSeen: number; lastLog: number }> =
      new Map();

    while (true) {
      if (botStopFlags.get(this.accountId)) return;
      try {
        const r = await this.vectorRequest("GET", `${VECTOR_API}/orders/active`);
        if (r && r.status === 200) {
          let active = await r.json();
          if (active && typeof active === "object" && "orderId" in active) {
            active = [active];
          }
          if (!active || !Array.isArray(active) || active.length === 0) return;

          const now = Date.now();
          for (const o of active) {
            const oid = o?.orderId;
            const status = o?.status || "";
            const short = oid ? oid.substring(0, 12) : "?";

            if (status === "AWAITING_DEPOSIT") {
              this.log("WARNING", `Membatalkan order nyangkut: ${short}...`);
              await this.vectorRequest("POST", `${VECTOR_API}/orders/${oid}/cancel`);
              orderTracker.delete(oid);
            } else {
              const tracked = orderTracker.get(oid) || {
                lastStatus: "",
                firstSeen: now,
                lastLog: 0,
              };
              if (status !== tracked.lastStatus) {
                this.log("INFO", `Order ${short}... [${status}]`);
                orderTracker.set(oid, {
                  lastStatus: status,
                  firstSeen: tracked.firstSeen,
                  lastLog: now,
                });
              } else if (now - tracked.lastLog >= 60000) {
                const elapsed = Math.floor((now - tracked.firstSeen) / 1000);
                const m = Math.floor(elapsed / 60);
                const s = elapsed % 60;
                this.log("INFO", `Masih menunggu ${short}... [${status}] ${m}m${s}s`);
                orderTracker.set(oid, { ...tracked, lastLog: now });
              }
            }
          }
          await sleep(10000);
        } else {
          this.log("WARNING", "Gagal cek active orders, lanjut swap...");
          return;
        }
      } catch (e: unknown) {
        this.log("WARNING", `Gagal cek active orders: ${e instanceof Error ? e.message : String(e)}, lanjut swap...`);
        return;
      }
    }
  }

  async run(): Promise<void> {
    this.log("INFO", "=".repeat(50));
    this.log("SUCCESS", "CANTOR8 SWAP BOT - SwapCC");
    this.log("INFO", "Bot dimulai...");
    this.log("INFO", "=".repeat(50));

    try {
      this.privateKeyBytes = await derivePrivateKey(this.mnemonic);
      const { publicKey } = ed25519Sign(
        this.privateKeyBytes,
        Buffer.from("init")
      );
      this.publicKeyHex = bytesToHex(publicKey);
    } catch (e: unknown) {
      this.log("ERROR", `Gagal derive private key: ${e instanceof Error ? e.message : String(e)}`);
      this.updateStatus({ running: false });
      return;
    }

    if (!(await this.loginWallet())) {
      this.updateStatus({ running: false });
      return;
    }
    if (botStopFlags.get(this.accountId)) {
      this.updateStatus({ running: false });
      return;
    }
    if (!(await this.loginVector())) {
      this.updateStatus({ running: false });
      return;
    }

    let lastHourlyReset = Date.now();

    while (!botStopFlags.get(this.accountId)) {
      try {
        // Hourly recap reset
        if (Date.now() - lastHourlyReset >= 3600000) {
          const current = botStatuses.get(this.accountId);
          if (current) {
            this.log(
              "RECAP",
              `REKAP JAM: ${current.swapSuccessCount} swap total, +$${current.hourlyVolume.toFixed(2)} vol jam ini`
            );
            botStatuses.set(this.accountId, {
              ...current,
              hourlyVolume: 0,
            });
          }
          lastHourlyReset = Date.now();
        }

        await this.waitAndClearActiveOrders();
        if (botStopFlags.get(this.accountId)) break;

        const cfg = config;
        const balance = await this.getBalance();
        this.updateStatus({ lastBalance: balance, lastActivity: new Date().toISOString() });
        this.log("INFO", `Saldo: ${balance.usdc.toFixed(4)} USDCx | ${balance.cc.toFixed(2)} CC`);

        const usdcVal = balance.usdc;
        const ccVal = balance.cc * CC_PRICE;
        let swapDone = false;

        if (usdcVal >= ccVal && balance.usdc > cfg.minSwapUsdc) {
          swapDone = await this.doSwap("USDCX", "0x0", cfg.swapAmountUsdc, cfg);
        } else if (ccVal > usdcVal && balance.cc > cfg.minSwapCc) {
          swapDone = await this.doSwap("0x0", "USDCX", cfg.swapAmountCc, cfg);
        } else if (balance.usdc > cfg.minSwapUsdc) {
          swapDone = await this.doSwap("USDCX", "0x0", cfg.swapAmountUsdc, cfg);
        } else if (balance.cc > cfg.minSwapCc) {
          swapDone = await this.doSwap("0x0", "USDCX", cfg.swapAmountCc, cfg);
        } else {
          this.log(
            "WARNING",
            `Saldo belum cukup. Min CC: ${cfg.minSwapCc} | Min USDCx: ${cfg.minSwapUsdc}. Tunggu ${cfg.pollInterval}s...`
          );
          await sleep(cfg.pollInterval * 1000);
          continue;
        }

        if (!swapDone) {
          const current = botStatuses.get(this.accountId);
          if (current) {
            botStatuses.set(this.accountId, {
              ...current,
              swapFailCount: current.swapFailCount + 1,
            });
          }
        }

        // Wait for the configured poll interval before next swap
        const intervalMs = cfg.pollInterval * 1000;
        const intervalLabel =
          cfg.pollInterval >= 3600
            ? `${(cfg.pollInterval / 3600).toFixed(1)} jam`
            : cfg.pollInterval >= 60
            ? `${Math.floor(cfg.pollInterval / 60)} menit ${cfg.pollInterval % 60}s`
            : `${cfg.pollInterval} detik`;
        this.log("INFO", `Menunggu ${intervalLabel} sebelum swap berikutnya...`);
        await sleep(intervalMs);
      } catch (e: unknown) {
        this.log("ERROR", `Error loop: ${e instanceof Error ? e.message : String(e)}`);
        await sleep(10000);
      }
    }

    const current = botStatuses.get(this.accountId);
    this.log(
      "SUCCESS",
      `BOT BERHENTI. Total Volume: $${current?.totalVolume?.toFixed(2) ?? "0.00"}`
    );
    this.updateStatus({ running: false, partyId: this.partyId });
  }
}

// =========================================================================
// PUBLIC API
// =========================================================================
export function getAccounts(): Account[] {
  return Array.from(accounts.values());
}

export function addAccount(
  mnemonic: string,
  label?: string
): Account {
  const id = crypto.randomUUID();
  const account: Account = {
    id,
    label: label || `Account ${accounts.size + 1}`,
    mnemonic,
    createdAt: new Date().toISOString(),
  };
  accounts.set(id, account);

  const status: BotStatus = {
    accountId: id,
    label: account.label,
    running: false,
    partyId: null,
    swapSuccessCount: 0,
    swapFailCount: 0,
    totalVolume: 0,
    hourlyVolume: 0,
    lastBalance: { usdc: 0, cc: 0 },
    lastActivity: null,
  };
  botStatuses.set(id, status);

  return account;
}

export function deleteAccount(id: string): boolean {
  if (!accounts.has(id)) return false;
  // Stop bot if running
  botStopFlags.set(id, true);
  accounts.delete(id);
  botStatuses.delete(id);
  return true;
}

export function getBotStatuses(): BotStatus[] {
  return Array.from(botStatuses.values());
}

export function getBotStatus(accountId: string): BotStatus | null {
  return botStatuses.get(accountId) || null;
}

export function startBot(accountId: string): boolean {
  const account = accounts.get(accountId);
  if (!account) return false;

  const status = botStatuses.get(accountId);
  if (status?.running) return true; // already running

  botStopFlags.set(accountId, false);
  botStatuses.set(accountId, {
    ...(status || {
      accountId,
      label: account.label,
      swapSuccessCount: 0,
      swapFailCount: 0,
      totalVolume: 0,
      hourlyVolume: 0,
      lastBalance: { usdc: 0, cc: 0 },
      lastActivity: null,
      partyId: null,
    }),
    running: true,
  });

  const bot = new SwapBot(account);
  // Run asynchronously
  bot.run().catch((e) => {
    addLog(accountId, "ERROR", `[${account.label}] Bot crashed: ${e instanceof Error ? e.message : String(e)}`);
    const s = botStatuses.get(accountId);
    if (s) botStatuses.set(accountId, { ...s, running: false });
  });

  return true;
}

export function stopBot(accountId: string): boolean {
  if (!accounts.has(accountId)) return false;
  botStopFlags.set(accountId, true);
  const s = botStatuses.get(accountId);
  if (s) botStatuses.set(accountId, { ...s, running: false });
  addLog(accountId, "WARNING", `[${accounts.get(accountId)?.label}] Bot dihentikan oleh user.`);
  return true;
}

export function getConfig(): BotConfig {
  return { ...config };
}

export function updateConfig(newConfig: BotConfig): BotConfig {
  config = { ...newConfig };
  return { ...config };
}

export function getLogs(accountId?: string, limit = 100): LogEntry[] {
  let filtered = accountId
    ? logs.filter((l) => l.accountId === accountId)
    : [...logs];
  return filtered.slice(-limit);
}
