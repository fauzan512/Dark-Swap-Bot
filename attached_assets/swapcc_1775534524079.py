import os
import sys
import time
import math
import random
import string
import base64
import requests
import urllib3
import hmac
import hashlib
import threading
import concurrent.futures
import nacl.signing
from mnemonic import Mnemonic
from dotenv import load_dotenv
from colorama import Fore, Style, init

# === INIT ===
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
init(autoreset=True)
load_dotenv()
urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

# === CONFIG ===
WALLET_API   = "https://wallet-backend.main.digik.cantor8.tech/api"
VECTOR_API   = "https://api.vectornine.tech"

MNEMONIC      = os.getenv("MNEMONIC")
PROXY_URL     = None  # os.getenv("PROXY_URL")
POLL_INTERVAL = int(os.getenv("POLL_INTERVAL", 15))

CC_PRICE      = 0.15   # Estimasi harga CC
MIN_SWAP_USDC = 1.7    # Minimum saldo untuk trigger swap
MIN_SWAP_CC   = 11.0   # Minimum saldo untuk trigger swap

# Jumlah FIXED yang di-swap setiap kali (bukan full balance)
SWAP_AMOUNT_CC   = 11.0  # CC per swap
SWAP_AMOUNT_USDC = 1.7   # USDCx per swap

# Telegram Config
TELEGRAM_TOKEN   = os.getenv("TELEGRAM_TOKEN", "8749858957:AAFXbo8BOMknj-d53nZP7PqKq4vJeVAFAlM")
TELEGRAM_CHAT_ID = os.getenv("TELEGRAM_CHAT_ID", "")

# Rekap per jam
RECAP_INTERVAL = 3600  # detik

# Global registry semua bot yang berjalan (untuk /saldo multi-akun)
_all_bots = []
_bot_stop_flag = False
_last_update_id = 0

# =========================================================================
# KEY DERIVATION (BIP32 secp256k1 -> Ed25519)
# =========================================================================
SECP256K1_N = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141

def derive_private_key(mnemonic_phrase):
    mnemo = Mnemonic("english")
    seed  = mnemo.to_seed(mnemonic_phrase, passphrase="")

    def bip32_master(seed_bytes):
        I = hmac.new(b"Bitcoin seed", seed_bytes, hashlib.sha512).digest()
        return int.from_bytes(I[:32], 'big'), I[32:]

    def bip32_child_hardened(key_int, chain, index):
        index    = index | 0x80000000
        key_bytes = key_int.to_bytes(32, 'big')
        data     = b'\x00' + key_bytes + index.to_bytes(4, 'big')
        I        = hmac.new(chain, data, hashlib.sha512).digest()
        IL       = int.from_bytes(I[:32], 'big')
        child_key = (IL + key_int) % SECP256K1_N
        return child_key, I[32:]

    mk, mc = bip32_master(seed)
    k, c   = mk, mc
    for p in [501, 800245900, 0, 0, 0]:
        k, c = bip32_child_hardened(k, c, p)
    return k.to_bytes(32, 'big')

# =========================================================================
# TELEGRAM
# =========================================================================
def send_telegram(msg, chat_id=None):
    global TELEGRAM_CHAT_ID
    cid = chat_id or TELEGRAM_CHAT_ID
    if not cid:
        return
    url = f"https://api.telegram.org/bot{TELEGRAM_TOKEN}/sendMessage"
    try:
        requests.post(url, json={
            "chat_id":    cid,
            "text":       msg,
            "parse_mode": "Markdown"
        }, timeout=10)
    except Exception:
        pass

def set_telegram_commands():
    """Daftarkan command list supaya muncul saat ketik '/' di Telegram."""
    url = f"https://api.telegram.org/bot{TELEGRAM_TOKEN}/setMyCommands"
    commands = [
        {"command": "saldo",  "description": "Cek saldo semua akun"},
        {"command": "status", "description": "Status bot & statistik swap"},
        {"command": "info",   "description": "Info konfigurasi bot"},
        {"command": "stop",   "description": "Hentikan semua bot"},
        {"command": "start",  "description": "Mulai / cek apakah bot aktif"},
    ]
    try:
        r = requests.post(url, json={"commands": commands}, timeout=10)
        if r.status_code == 200:
            print(Fore.GREEN + "[Telegram] Command list berhasil didaftarkan!")
        else:
            print(Fore.YELLOW + f"[Telegram] Gagal daftarkan commands: {r.text}")
    except Exception as e:
        print(Fore.YELLOW + f"[Telegram] Error set commands: {e}")

def get_telegram_chat_id():
    global TELEGRAM_CHAT_ID
    if TELEGRAM_CHAT_ID:
        return TELEGRAM_CHAT_ID

    print(Fore.YELLOW + "\n[!] Chat ID Telegram belum ada.")
    print(Fore.YELLOW + ">>> SILAKAN KIRIM PESAN APA SAJA (Misal: /start) KE BOT TELEGRAM ANDA SEKARANG <<<")

    for _ in range(60):  # Tunggu maksimal 3 menit
        try:
            r    = requests.get(f"https://api.telegram.org/bot{TELEGRAM_TOKEN}/getUpdates", timeout=10)
            data = r.json()
            if data.get("ok") and data.get("result"):
                chat_id          = str(data["result"][-1]["message"]["chat"]["id"])
                TELEGRAM_CHAT_ID = chat_id
                with open(".env", "a") as f:
                    f.write(f"\nTELEGRAM_CHAT_ID={chat_id}\n")
                print(Fore.GREEN + f"Chat ID ditemukan: {chat_id}")
                send_telegram("✅ Bot SwapCC terhubung! Memulai proses swap...")
                return chat_id
        except Exception:
            pass
        time.sleep(3)
        print(Fore.CYAN + "Menunggu pesan dari Telegram...", end="\r")

    print(Fore.RED + "Gagal mendapatkan Chat ID. Bot tetap jalan tanpa notif Telegram.")
    return ""

# =========================================================================
# TELEGRAM COMMAND HANDLER
# =========================================================================
def handle_telegram_command(text, chat_id):
    """Proses command yang diterima dari Telegram."""
    global _bot_stop_flag, _all_bots

    cmd = text.strip().lower().split()[0].lstrip("/").split("@")[0]

    if cmd == "start":
        send_telegram(
            "🤖 *SwapCC Bot Aktif!*\n\n"
            "Gunakan command berikut:\n"
            "/saldo — Cek saldo semua akun\n"
            "/status — Statistik swap\n"
            "/info — Konfigurasi bot\n"
            "/stop — Hentikan semua bot",
            chat_id=chat_id
        )

    elif cmd == "saldo":
        if not _all_bots:
            send_telegram("⚠️ Belum ada bot yang berjalan.", chat_id=chat_id)
            return
        lines = ["💰 *Saldo Semua Akun:*\n"]
        for b in _all_bots:
            try:
                usdc, cc = b.get_balance()
                lines.append(
                    f"*Akun {b.bot_id}*\n"
                    f"  USDCx : `{usdc:.4f}`\n"
                    f"  CC    : `{cc:.2f}`\n"
                )
            except Exception:
                lines.append(f"*Akun {b.bot_id}*: Gagal cek saldo\n")
        send_telegram("\n".join(lines), chat_id=chat_id)

    elif cmd == "status":
        if not _all_bots:
            send_telegram("⚠️ Belum ada bot yang berjalan.", chat_id=chat_id)
            return
        lines = ["📊 *Status Bot:*\n"]
        for b in _all_bots:
            lines.append(
                f"*Akun {b.bot_id}*\n"
                f"  ✅ Sukses  : {b.swap_success_count}x\n"
                f"  ❌ Gagal   : {b.swap_fail_count}x\n"
                f"  📦 Vol 1jam: ${b.hourly_volume:.2f}\n"
                f"  📦 Total   : ${b.total_volume:.2f}\n"
            )
        send_telegram("\n".join(lines), chat_id=chat_id)

    elif cmd == "info":
        send_telegram(
            f"⚙️ *Konfigurasi Bot:*\n\n"
            f"Min Swap USDCx : `{MIN_SWAP_USDC}`\n"
            f"Min Swap CC    : `{MIN_SWAP_CC}`\n"
            f"Amount USDC    : `{SWAP_AMOUNT_USDC}`\n"
            f"Amount CC      : `{SWAP_AMOUNT_CC}`\n"
            f"Harga CC       : `${CC_PRICE}`\n"
            f"Poll Interval  : `{POLL_INTERVAL}s`\n"
            f"Jumlah Akun    : `{len(_all_bots)}`",
            chat_id=chat_id
        )

    elif cmd == "stop":
        send_telegram("🛑 *Menghentikan semua bot...*", chat_id=chat_id)
        _bot_stop_flag = True
        time.sleep(2)
        os._exit(0)

    else:
        send_telegram(
            f"❓ Command `/{cmd}` tidak dikenal.\n"
            "Ketik /start untuk melihat daftar command.",
            chat_id=chat_id
        )

def telegram_polling_thread():
    """Thread background: polling update Telegram dan handle command."""
    global _last_update_id, TELEGRAM_CHAT_ID

    print(Fore.CYAN + "[Telegram] Polling thread dimulai...")
    while True:
        try:
            params = {"timeout": 20, "offset": _last_update_id + 1}
            r = requests.get(
                f"https://api.telegram.org/bot{TELEGRAM_TOKEN}/getUpdates",
                params=params, timeout=30
            )
            if r.status_code != 200:
                time.sleep(5)
                continue

            data = r.json()
            if not data.get("ok"):
                time.sleep(5)
                continue

            for update in data.get("result", []):
                _last_update_id = update["update_id"]
                msg = update.get("message") or update.get("edited_message")
                if not msg:
                    continue

                text    = msg.get("text", "")
                chat_id = str(msg["chat"]["id"])

                # Auto-set chat ID kalau belum ada
                if not TELEGRAM_CHAT_ID:
                    TELEGRAM_CHAT_ID = chat_id

                # Hanya proses command (mulai dengan /)
                if text.startswith("/"):
                    print(Fore.YELLOW + f"[Telegram] Command dari {chat_id}: {text}")
                    handle_telegram_command(text, chat_id)

        except Exception as e:
            print(Fore.RED + f"[Telegram] Polling error: {e}")
            time.sleep(10)

# =========================================================================
# LOGGER & HELPER
# =========================================================================
thread_local = threading.local()

def log(msg, level="INFO"):
    colors = {
        "SUCCESS": Fore.GREEN, "ERROR": Fore.RED,   "WARNING": Fore.YELLOW,
        "INFO":    Fore.CYAN,  "SWAP":  Fore.MAGENTA, "RECAP": Fore.BLUE
    }
    c      = colors.get(level, Fore.WHITE)
    bot_id = getattr(thread_local, 'bot_id', '')
    prefix = f"[Akun {bot_id}] " if bot_id else ""
    print(f"{c}[{time.strftime('%H:%M:%S')}] {prefix}{msg}{Style.RESET_ALL}")

def gen_order_id():
    return f"ord_{''.join(random.choices(string.ascii_lowercase + string.digits, k=16))}"

# =========================================================================
# BOT CLASS
# =========================================================================
class SwapBot:
    def __init__(self, mnemonic, bot_id=1):
        self.bot_id   = bot_id
        self.mnemonic = mnemonic

        # Statistik
        self.total_volume       = 0.0
        self.swap_success_count = 0
        self.swap_fail_count    = 0

        # Rekap per jam
        self.last_recap_time  = time.time()
        self.hourly_swap_count = 0
        self.hourly_volume     = 0.0

        # 1. Setup Keys
        self.priv_key_bytes = derive_private_key(mnemonic)
        self.sk             = nacl.signing.SigningKey(self.priv_key_bytes)
        self.pk_hex         = self.sk.verify_key.encode().hex()

        # 2. Setup Sessions
        self.wallet        = requests.Session()
        self.wallet.verify = False
        self.vector        = requests.Session()
        self.vector.verify = False

        headers = {
            "Accept":       "application/json",
            "Content-Type": "application/json",
            "User-Agent":   "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
        }
        self.wallet.headers.update(headers)
        self.vector.headers.update(headers)

        if PROXY_URL:
            proxies = {"http": PROXY_URL, "https": PROXY_URL}
            self.wallet.proxies = proxies
            self.vector.proxies = proxies

        self.party_id = None

    # --- Vector Request (flat retry seperti headless) ---
    def vector_request(self, method, url, max_retries=5, **kwargs):
        for i in range(max_retries):
            try:
                kwargs.setdefault('timeout', 60)
                r = self.vector.request(method, url, **kwargs)

                if r.status_code in [500, 502, 503, 504]:
                    wait = 5 + i * 3
                    log(f"Vector API Error {r.status_code} di {url.split('/')[-1]}, retry {i+1}/{max_retries} (tunggu {wait}s)...", "WARNING")
                    time.sleep(wait)
                    continue

                return r

            except requests.exceptions.ReadTimeout:
                wait = 5 + i * 3
                log(f"Vector timeout di {url.split('/')[-1]}, retry {i+1}/{max_retries} (tunggu {wait}s)...", "WARNING")
                time.sleep(wait)
            except Exception as e:
                log(f"Vector request error: {e}", "ERROR")
                time.sleep(5)

        return None

    # --- Wallet Auth ---
    def login_wallet(self):
        log("Login wallet via signature...", "INFO")
        try:
            r   = self.wallet.post(f"{WALLET_API}/accounts/recovery_v3", json={"public_keys": [self.pk_hex]}, timeout=30)
            res = r.json().get("results", [])
            if not res or res[0] is None:
                log("Gagal menemukan party_id dari public key.", "ERROR")
                return False

            self.party_id = res[0].get("party_id")
            log(f"Party ID: {self.party_id}", "SUCCESS")

            cr        = self.wallet.post(f"{WALLET_API}/auth/challenge", json={"party_id": self.party_id, "scopes": []}, timeout=30)
            challenge = cr.json().get("challenge")
            sig       = self.sk.sign(challenge.encode()).signature.hex()

            lr = self.wallet.post(f"{WALLET_API}/auth/login", json={
                "party_id":  self.party_id,
                "signature": sig,
                "challenge": challenge
            }, timeout=30)

            if lr.status_code == 200:
                token = lr.json().get("access_token")
                self.wallet.headers.update({"Authorization": f"Bearer {token}"})
                log("Login Wallet Sukses!", "SUCCESS")
                return True
            else:
                log(f"Login gagal: {lr.text}", "ERROR")
                return False
        except Exception as e:
            log(f"Error login wallet: {e}", "ERROR")
            return False

    # --- Vector Auth ---
    def login_vector(self, max_retries=10):
        for attempt in range(1, max_retries + 1):
            log(f"Login VectorNine API... (percobaan {attempt}/{max_retries})", "INFO")
            try:
                r = self.vector_request("GET", f"{VECTOR_API}/auth/nonce")
                if not r:
                    continue

                if r.status_code != 200 or not r.text.strip():
                    log(f"Nonce gagal [HTTP {r.status_code}]", "ERROR")
                    continue

                nonce = r.json().get("nonce")
                if not nonce:
                    log("Nonce kosong", "ERROR")
                    continue

                sr = self.vector_request("POST", f"{VECTOR_API}/auth/signature", json={
                    "cantonAddress": self.party_id,
                    "nonce":         nonce
                })

                if sr and sr.status_code == 200:
                    token = sr.json().get("accessToken")
                    self.vector.headers.update({"Authorization": f"Bearer {token}"})
                    log("Login Vector Sukses!", "SUCCESS")
                    return True
                elif sr:
                    log(f"Signature gagal [HTTP {sr.status_code}]", "ERROR")
            except Exception as e:
                log(f"Error login vector: {e}", "ERROR")

            if attempt < max_retries:
                wait = min(10 * attempt, 60)
                log(f"Tunggu {wait}s sebelum retry...", "WARNING")
                time.sleep(wait)

        log("Gagal login Vector setelah semua percobaan. Bot berhenti.", "ERROR")
        send_telegram(f"Akun {self.bot_id}: Gagal login Vector setelah {max_retries} percobaan!")
        return False

    # --- Balance ---
    def get_balance(self):
        try:
            r = self.wallet.get(f"{WALLET_API}/balance", timeout=30)
            if r.status_code == 200:
                h    = r.json().get("holdings", {})
                usdc = float(h.get("USDCx",  {}).get("balance", 0))
                cc   = float(h.get("Amulet", {}).get("balance", 0))
                return usdc, cc
            elif r.status_code == 401:
                log("Token wallet expire, re-login...", "WARNING")
                if self.login_wallet():
                    return self.get_balance()
        except Exception as e:
            log(f"Error get balance: {e}", "ERROR")
        return 0, 0

    # --- Transfer HTTP ---
    def execute_api_transfer(self, target_address, amount, memo, asset_symbol):
        log(f"Transfer via API: {amount} {asset_symbol}...", "INFO")
        try:
            pr = self.wallet.post(f"{WALLET_API}/transfer/prepare", json={
                "instrument_id":    asset_symbol,
                "receiver_party_id": target_address,
                "amount":           str(amount),
                "reason":           memo,
                "app_name":         "swap-v1"
            }, timeout=30)

            if pr.status_code == 401:
                log("Token wallet expire saat transfer, re-login...", "WARNING")
                if self.login_wallet():
                    return self.execute_api_transfer(target_address, amount, memo, asset_symbol)
                return False

            if pr.status_code != 200:
                log(f"Prepare gagal: {pr.text}", "ERROR")
                return False

            p_data          = pr.json()
            command_id      = p_data.get("command_id")
            prepared_tx_b64 = p_data.get("prepared_tx_b64")
            hash_b64        = p_data.get("hash_b64")
            hashing_scheme  = p_data.get("hashing_scheme_version")

            tx_bytes      = base64.b64decode(hash_b64)
            signed        = self.sk.sign(tx_bytes)
            signature_b64 = base64.b64encode(signed.signature).decode('utf-8')

            er = self.wallet.post(f"{WALLET_API}/transaction/execute", json={
                "command_id":             command_id,
                "prepared_tx_b64":        prepared_tx_b64,
                "hashing_scheme_version": hashing_scheme,
                "signature_b64":          signature_b64
            }, timeout=30)

            if er.status_code == 200:
                log(f"Transfer API SUKSES! (Cmd: {command_id[:8]})", "SUCCESS")
                return True
            else:
                log(f"Execute gagal: {er.text}", "ERROR")
                return False

        except Exception as e:
            log(f"Error api transfer: {e}", "ERROR")
            return False

    # --- Swap Flow ---
    def do_swap(self, from_asset, to_asset, amount):
        asset_label = {"0x0": "CC/Amulet", "USDCX": "USDCx"}
        dir_name    = f"{asset_label.get(from_asset, from_asset)} -> {asset_label.get(to_asset, to_asset)}"
        log(f"=== SWAP: {amount:.4f} {dir_name} ===", "SWAP")

        amount = math.floor(amount * 10000) / 10000.0

        # 1. Quote
        qr = self.vector_request("POST", f"{VECTOR_API}/quotes", json={
            "fromAsset": from_asset, "fromChain": "CC",
            "sendAmount": str(amount),
            "toAsset":   to_asset,  "toChain":  "CC"
        })

        if not qr or qr.status_code != 200:
            err_msg = qr.text if qr else "Request mengembalikan None"
            log(f"Quote gagal: {err_msg}", "ERROR")
            return False

        quote_id = qr.json().get("quoteId")

        # 2. Order
        order_id = gen_order_id()
        or_req   = self.vector_request("POST", f"{VECTOR_API}/orders", json={
            "orderId":   order_id,
            "quoteId":   quote_id,
            "toAddress": self.party_id
        })

        if not or_req or or_req.status_code not in [200, 201]:
            if or_req and or_req.status_code == 401:
                log("Token vector expire, re-login...", "WARNING")
                self.login_vector()
                return False
            err_msg = or_req.text if or_req else "None"
            log(f"Order gagal: {err_msg}", "ERROR")
            return False

        data          = or_req.json()
        deposit       = data.get("deposit", {})
        deposit_addr  = deposit.get("address", "")
        deposit_memo  = deposit.get("memo", "")
        deposit_asset = deposit.get("asset", "")
        deposit_amount = float(deposit.get("amount", amount))

        log(f"Order {order_id} dibuat! Deposit: {deposit_amount} {deposit_asset}", "INFO")

        # 3. Transfer HTTP
        ui_asset = "USDCx" if deposit_asset == "USDCX" else "Amulet"
        success  = self.execute_api_transfer(deposit_addr, deposit_amount, deposit_memo, ui_asset)
        if not success:
            log("Transfer HTTP gagal!", "ERROR")
            return False

        # 4. Poll Order — batas 60 kali cek (10 menit) jika API terus gagal
        log(f"Menunggu order {order_id[:12]}... diproses", "INFO")
        last_status   = ""
        poll_fail     = 0
        MAX_POLL_FAIL = 60
        poll_start    = time.time()
        last_log_time = time.time()
        while True:
            try:
                psr = self.vector_request("GET", f"{VECTOR_API}/orders/{order_id}")
                if psr and psr.status_code == 200:
                    poll_fail = 0
                    status    = psr.json().get("status", "")
                    now       = time.time()

                    if status != last_status:
                        # Log hanya saat status BERUBAH
                        elapsed = int(now - poll_start)
                        m, s    = divmod(elapsed, 60)
                        log(f"[{order_id[:12]}...] {last_status or 'START'} → {status} ({m}m{s}s)", "INFO")
                        last_status   = status
                        last_log_time = now
                    elif now - last_log_time >= 60:
                        # Reminder tiap 60 detik kalau masih stuck
                        elapsed = int(now - poll_start)
                        m, s    = divmod(elapsed, 60)
                        log(f"[{order_id[:12]}...] masih {status}... ({m}m{s}s)", "INFO")
                        last_log_time = now

                    if status == "COMPLETED":
                        usd_vol = deposit_amount if deposit_asset == "USDCX" else deposit_amount * CC_PRICE
                        self.total_volume       += usd_vol
                        self.swap_success_count += 1
                        self.hourly_swap_count  += 1
                        self.hourly_volume      += usd_vol

                        elapsed = int(time.time() - poll_start)
                        m, s    = divmod(elapsed, 60)
                        log(f"SWAP SELESAI! +${usd_vol:.4f} | Total: ${self.total_volume:.2f} | Durasi: {m}m{s}s", "SUCCESS")

                        send_telegram(
                            f"*Swap Sukses (Akun {self.bot_id})*\n\n"
                            f"Arah: {dir_name}\n"
                            f"Amount: {deposit_amount:.4f} {deposit_asset}\n"
                            f"Volume: +${usd_vol:.2f}\n"
                            f"Total Vol: ${self.total_volume:.2f}\n"
                            f"Durasi: {m}m {s}s"
                        )
                        return True

                    elif status in ["EXPIRED", "CANCELLED", "FAILED"]:
                        log(f"Order gagal, status: {status}", "ERROR")
                        return False
                else:
                    poll_fail += 1
                    if poll_fail >= MAX_POLL_FAIL:
                        log(f"Poll gagal {MAX_POLL_FAIL}x berturut-turut, lewati order ini.", "ERROR")
                        return False

            except Exception:
                pass
            time.sleep(10)

    # --- Clear Active Orders ---
    def wait_and_clear_active_orders(self):
        # Track: {order_id: (last_status, first_seen_time, last_log_time)}
        order_tracker = {}
        while True:
            try:
                r = self.vector_request("GET", f"{VECTOR_API}/orders/active")
                if r and r.status_code == 200:
                    active = r.json()
                    if isinstance(active, dict) and "orderId" in active:
                        active = [active]

                    # Tidak ada order aktif → aman lanjut swap
                    if not active or not isinstance(active, list):
                        return True

                    now = time.time()
                    for o in active:
                        oid    = o.get("orderId")
                        status = o.get("status", "")
                        short  = oid[:12] if oid else "?"

                        if status == "AWAITING_DEPOSIT":
                            log(f"Membatalkan order nyangkut: {short}...", "WARNING")
                            self.vector_request("POST", f"{VECTOR_API}/orders/{oid}/cancel")
                            order_tracker.pop(oid, None)
                        else:
                            prev_status, t_start, t_last_log = order_tracker.get(oid, (None, now, 0))

                            if status != prev_status:
                                # Status baru → log langsung
                                elapsed = int(now - t_start)
                                log(f"Order {short}... [{status}] (0s)", "INFO")
                                order_tracker[oid] = (status, t_start, now)
                            elif now - t_last_log >= 60:
                                # Sudah 60 detik dengan status sama → reminder singkat
                                elapsed = int(now - t_start)
                                m, s = divmod(elapsed, 60)
                                log(f"Masih menunggu {short}... [{status}] {m}m{s}s", "INFO")
                                order_tracker[oid] = (status, t_start, now)
                            # else: diam saja, tidak spam

                    time.sleep(10)
                else:
                    log("Gagal cek active orders, lanjut swap...", "WARNING")
                    return True
            except Exception as e:
                log(f"Gagal cek active orders: {e}, lanjut swap...", "WARNING")
                return True

    # --- Rekap Per Jam ---
    def check_hourly_recap(self):
        now = time.time()
        if now - self.last_recap_time >= RECAP_INTERVAL:
            usdc, cc = self.get_balance()
            msg = (
                f"*Rekap Per Jam (Akun {self.bot_id})*\n\n"
                f"Swap berhasil: {self.hourly_swap_count}x\n"
                f"Volume 1 jam: ${self.hourly_volume:.2f}\n"
                f"Total Volume: ${self.total_volume:.2f}\n"
                f"Saldo: {usdc:.4f} USDCx | {cc:.2f} CC\n"
                f"Total Sukses: {self.swap_success_count} | Gagal: {self.swap_fail_count}"
            )
            log(f"REKAP JAM: {self.hourly_swap_count} swap, +${self.hourly_volume:.2f} vol", "RECAP")
            send_telegram(msg)

            # Reset counter
            self.hourly_swap_count = 0
            self.hourly_volume     = 0.0
            self.last_recap_time   = now

    # --- Run Loop (tanpa TARGET_VOLUME, jalan terus) ---
    def run(self):
        log("=" * 50, "INFO")
        log("CANTOR8 SWAP BOT - SwapCC", "SUCCESS")
        log(f"Min CC: {MIN_SWAP_CC} | Min USDCx: {MIN_SWAP_USDC}", "INFO")
        log("Bot berjalan tanpa batas (Ctrl+C untuk berhenti)", "INFO")
        log("=" * 50, "INFO")

        if not self.login_wallet():
            return
        if not self.login_vector():
            return

        send_telegram(
            f"*SwapCC Bot Dimulai (Akun {self.bot_id})*\n\n"
            f"Min CC: {MIN_SWAP_CC} | Min USDCx: {MIN_SWAP_USDC}\n"
            f"Party ID: `{self.party_id[:15]}...`\n"
            f"Bot berjalan tanpa batas target."
        )

        while True:
            try:
                # 0. Rekap per jam
                self.check_hourly_recap()

                # 1. Clear active orders
                self.wait_and_clear_active_orders()

                # 2. Cek Saldo
                usdc, cc = self.get_balance()
                log(f"Saldo: {usdc:.4f} USDCx | {cc:.2f} CC", "INFO")

                # 3. Tentukan arah swap
                usdc_val  = usdc
                cc_val    = cc * CC_PRICE
                swap_done = False

                if usdc_val >= cc_val and usdc > MIN_SWAP_USDC:
                    swap_done = self.do_swap("USDCX", "0x0", SWAP_AMOUNT_USDC)
                elif cc_val > usdc_val and cc > MIN_SWAP_CC:
                    swap_done = self.do_swap("0x0", "USDCX", SWAP_AMOUNT_CC)
                elif usdc > MIN_SWAP_USDC:
                    swap_done = self.do_swap("USDCX", "0x0", SWAP_AMOUNT_USDC)
                elif cc > MIN_SWAP_CC:
                    swap_done = self.do_swap("0x0", "USDCX", SWAP_AMOUNT_CC)
                else:
                    log(f"Saldo belum cukup. Tunggu {POLL_INTERVAL}s...", "WARNING")
                    time.sleep(POLL_INTERVAL)
                    continue

                if not swap_done:
                    self.swap_fail_count += 1

                # 4. Jeda acak antar swap
                swap_delay = random.uniform(5, 15)
                log(f"Jeda {swap_delay:.1f}s sebelum swap berikutnya...", "INFO")
                time.sleep(swap_delay)

            except Exception as e:
                log(f"Error loop: {e}", "ERROR")
                time.sleep(10)

        log(f"BOT BERHENTI. Total Volume: ${self.total_volume:.2f}", "SUCCESS")


# =========================================================================
# MULTI-AKUN RUNNER
# =========================================================================
def run_bot(mn_phrase, idx):
    global _all_bots
    thread_local.bot_id = idx
    delay = (idx - 1) * 7
    if delay > 0:
        log(f"Menunggu {delay}s sebelum memulai...", "INFO")
        time.sleep(delay)

    log("MEMULAI PROSES...", "INFO")
    bot = SwapBot(mn_phrase, bot_id=idx)
    _all_bots.append(bot)
    try:
        bot.run()
    except KeyboardInterrupt:
        log("Dihentikan oleh user (Ctrl+C)", "WARNING")
        send_telegram(
            f"*Akun {bot.bot_id}*: Bot dihentikan oleh user.\n"
            f"Total Vol: ${bot.total_volume:.2f} | Sukses: {bot.swap_success_count}"
        )
    except Exception as e:
        log(f"Berhenti karena error: {e}", "ERROR")


if __name__ == "__main__":
    mnemonics = []

    if os.path.exists("accounts.txt"):
        with open("accounts.txt", "r") as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith("#"):
                    mnemonics.append(line)

    if not mnemonics and MNEMONIC:
        mnemonics.append(MNEMONIC)

    if not mnemonics:
        print("ERROR: Tidak ada mnemonic ditemukan!")
        print("Tambahkan mnemonic di file accounts.txt (satu per baris) atau di .env")
        sys.exit(1)

    # Dapatkan Telegram Chat ID
    get_telegram_chat_id()

    # Daftarkan command list ke Telegram (supaya '/' muncul menu)
    set_telegram_commands()

    # Mulai thread polling Telegram command di background
    poll_thread = threading.Thread(target=telegram_polling_thread, daemon=True)
    poll_thread.start()

    print(f"\nDitemukan {len(mnemonics)} akun.")
    print("#" * 60)
    print(f"MENJALANKAN {len(mnemonics)} AKUN SECARA BERSAMAAN")
    print("#" * 60 + "\n")

    max_workers = len(mnemonics)

    with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as executor:
        futures = [
            executor.submit(run_bot, mn_phrase, idx + 1)
            for idx, mn_phrase in enumerate(mnemonics)
        ]
        try:
            for f in concurrent.futures.as_completed(futures):
                try:
                    f.result()
                except Exception:
                    pass
        except KeyboardInterrupt:
            print("\nBerhenti secara paksa oleh pengguna.")
            send_telegram("Semua bot dihentikan oleh user.")
            os._exit(0)

    print("\nSemua akun telah selesai diproses!")
