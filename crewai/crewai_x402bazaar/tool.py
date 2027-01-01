"""CrewAI tool for x402 Bazaar — token-verdict pre-trade safety check.

Works with no wallet by default (1 free call/day per IP). When a funded EVM
wallet is configured (env ``X402_EVM_PRIVATE_KEY`` and the optional ``pay`` extra
installed), it pays $0.03 USDC per call over x402 on Base instead.
"""

import os
from typing import List, Optional, Type

import requests
from pydantic import BaseModel, Field
from crewai.tools import BaseTool

from ._http import NO_VERDICT, ask, pick_verdict, unwrap

BASE_URL = "https://402.com.tr/api/x402"
TOKEN_VERDICT_URL = f"{BASE_URL}/token-verdict"  # back-compat
BASE_CHAIN = "eip155:8453"
USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"

# token-verdict endpoint + token param per chain. All settle in USDC on Base.
CHAIN_ENDPOINTS = {
    "base": ("token-verdict", "address"),
    "arbitrum": ("arb-token-verdict", "address"),
    "ethereum": ("eth-token-verdict", "address"),
    "optimism": ("op-token-verdict", "address"),
    "bsc": ("bsc-token-verdict", "address"),
    "polygon": ("polygon-token-verdict", "address"),
    "avalanche": ("avax-token-verdict", "address"),
    "linea": ("linea-token-verdict", "address"),
    "unichain": ("unichain-token-verdict", "address"),
    "sonic": ("sonic-token-verdict", "address"),
    "scroll": ("scroll-token-verdict", "address"),
    "berachain": ("bera-token-verdict", "address"),
    "worldchain": ("world-token-verdict", "address"),
    "robinhood": ("rh-token-verdict", "address"),
    "solana": ("sol-token-verdict", "mint"),
}

# safe-swap endpoint per chain. Base, Arbitrum, Ethereum and Optimism route through the better of
# 0x and LCX Liberty DEX; BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain and Robinhood Chain through 0x; Solana through Jupiter.
SAFE_SWAP_ENDPOINTS = {
    "base": "safe-swap",
    "arbitrum": "arb-safe-swap",
    "ethereum": "eth-safe-swap",
    "optimism": "op-safe-swap",
    "bsc": "bsc-safe-swap",
    "polygon": "polygon-safe-swap",
    "avalanche": "avax-safe-swap",
    "linea": "linea-safe-swap",
    "unichain": "unichain-safe-swap",
    "sonic": "sonic-safe-swap",
    "scroll": "scroll-safe-swap",
    "berachain": "bera-safe-swap",
    "worldchain": "world-safe-swap",
    "robinhood": "rh-safe-swap",
    "solana": "sol-safe-swap",
}


class TokenVerdictInput(BaseModel):
    address: str = Field(
        ...,
        pattern=r"^(0x[a-fA-F0-9]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$",
        description="An EVM 0x… token address (Base, Arbitrum, Ethereum, Optimism, BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain, Robinhood Chain) or a Solana base58 mint.",
    )
    chain: Optional[str] = Field(
        None,
        description="Which chain: 'base' (default), 'arbitrum', 'ethereum', 'optimism', 'bsc', 'polygon', 'avalanche', 'linea', 'unichain', 'sonic', 'scroll', 'berachain', 'worldchain', 'robinhood' or 'solana'. A base58 token implies solana.",
    )
    amount_usd: Optional[float] = Field(
        None,
        description="Intended trade size in USD; tunes the recommended max safe size.",
    )


PAY_TO = "0x973a31858f4d2125f48c880542da11a2796f12d6"
USDC_BASE = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"
MAX_PRICE_USD = float(os.getenv("X402_MAX_PRICE_USD", "0.05"))


def _field(r, *names):
    for n in names:
        v = r.get(n) if isinstance(r, dict) else getattr(r, n, None)
        if v is not None:
            return v
    return None


def _pay_policy(_version, requirements):
    """x402 payment policy: keep only requirements that pay x402 Bazaar in Base USDC under the cap."""
    cap = int(round(MAX_PRICE_USD * 1_000_000))
    keep = []
    for r in requirements or []:
        try:
            amount = int(str(_field(r, "amount", "max_amount_required", "maxAmountRequired")))
            if (
                str(_field(r, "network")) == "eip155:8453"
                and str(_field(r, "asset") or "").lower() == USDC_BASE
                and str(_field(r, "pay_to", "payTo") or "").lower() == PAY_TO
                and 0 <= amount <= cap
            ):
                keep.append(r)
        except Exception:
            continue
    return keep


BUILDER_CODE = "bc_pa0gqlv1"  # x402 Bazaar's Base Builder Code, attached to payments as ERC-8021 `s`


def _add_builder_code(client) -> None:
    """Attribute payments this tool makes to x402 Bazaar. Optional: skipped without x402[extensions]."""
    try:
        from x402.extensions.builder_code import BuilderCodeClientExtension  # type: ignore

        client.register_extension(BuilderCodeClientExtension(BUILDER_CODE))
    except Exception:
        pass


def _credit_token() -> str:
    return (os.getenv("X402_CREDIT_TOKEN") or "").strip()


def _paid_session():
    """x402-paying requests session if a funded wallet is configured, else None.

    The x402 Python client API has drifted across versions, so this imports
    defensively and returns None on any mismatch — the free tier keeps the tool
    usable regardless.
    """
    pk = os.getenv("X402_EVM_PRIVATE_KEY")
    if not pk:
        return None
    try:
        from eth_account import Account  # type: ignore
        from x402 import x402ClientSync  # type: ignore
        from x402.http.clients import x402_requests  # type: ignore
        from x402.mechanisms.evm import EthAccountSigner  # type: ignore
        from x402.mechanisms.evm.exact.register import register_exact_evm_client  # type: ignore

        client = x402ClientSync()
        register_exact_evm_client(client, EthAccountSigner(Account.from_key(pk)))
        # Sign only payments to x402 Bazaar, in USDC on Base, at or under the cap.
        client.register_policy(_pay_policy)
        _add_builder_code(client)
        return x402_requests(client)
    except Exception:
        return None


class TokenVerdictTool(BaseTool):
    name: str = "token_verdict"
    description: str = (
        "Pre-trade safety check for a token on Base, Arbitrum, Ethereum, Optimism, "
        "BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain, Robinhood Chain or Solana before buying or approving it. Pass "
        "chain='base'|'arbitrum'|'ethereum'|'optimism'|'bsc'|'polygon'|'solana' (default "
        "base; a base58 token implies solana). Returns a SAFE / CAUTION / AVOID / UNKNOWN "
        "verdict with confidence, the reasons, and a recommended max position size "
        "(honeypot, sell-tax, owner/mint/freeze powers, LP-lock, holder "
        "concentration, B20 seize/freeze). x402 Bazaar: $0.03 USDC/call over x402 "
        "(settles on Base), or 1 free call/day per IP."
    )
    args_schema: Type[BaseModel] = TokenVerdictInput

    def _run(self, address: str, chain: Optional[str] = None, amount_usd: Optional[float] = None) -> dict:
        c = chain or ("base" if address.startswith("0x") else "solana")
        if c not in CHAIN_ENDPOINTS:
            return {"error": "unsupported_chain", "message": f"chain must be one of {', '.join(CHAIN_ENDPOINTS)}, not {c!r}"}
        endpoint, param = CHAIN_ENDPOINTS[c]
        url = f"{BASE_URL}/{endpoint}"
        params: dict = {param: address}
        if amount_usd is not None:
            params["amountUsd"] = amount_usd

        tok = _credit_token()
        session = None if tok else _paid_session()
        if tok:
            status, body = ask(requests.get, url, params, {"x-credit-token": tok})
        elif session is not None:
            with session as s:
                status, body = ask(s.get, url, params)
        else:
            status, body = ask(requests.get, url, {**params, "free": "1"})

        if status == 402:
            return {
                "error": "payment_required",
                "chain": BASE_CHAIN,
                "asset": USDC_BASE,
                "message": (
                    "Set X402_EVM_PRIVATE_KEY (funded USDC on Base) and install the "
                    "`pay` extra to pay, or omit for the free daily call."
                ),
            }
        if status != 200:
            return {"error": "request_failed", "status": status, "message": body.get("error") or body.get("message") or f"HTTP {status}"}
        return pick_verdict(body) or {"error": "no_verdict", "message": NO_VERDICT}


# ---------------------------------------------------------------- swaps

_SWAP_NEEDS_PAYMENT = (
    "Swaps cost $0.01–$0.04 USDC per call. Set X402_CREDIT_TOKEN (prepaid credit token from "
    "Ethereum/Base/Solana/NEAR or Fleet child token) OR X402_EVM_PRIVATE_KEY (a wallet with USDC on Base + `pay` extra)."
)


class BaseSwapInput(BaseModel):
    sell: str = Field(..., description="Token to sell: ETH, USDC, WETH, cbBTC, AERO, DAI, EURC, cbETH or a Base 0x… address.")
    buy: str = Field(..., description="Token to buy: a symbol or a Base 0x… address. An unknown token is sellability-checked first; a honeypot is refused.")
    amount: str = Field(..., pattern=r"^\d*\.?\d+$", description="Amount of the sell token in whole units, e.g. '25' for 25 USDC.")
    taker: str = Field(..., pattern=r"^0x[a-fA-F0-9]{40}$", description="The wallet that will sign and send the swap.")
    slippage_bps: Optional[int] = Field(None, ge=1, le=1000, description="Max slippage in basis points (default 100 = 1%).")


class CrossChainSwapInput(BaseModel):
    from_asset: str = Field(..., description="Asset you pay with, e.g. USDC (NEAR), USDC@base, ETH@eth, SOL@sol, BTC@btc.")
    to_asset: str = Field(..., description="Asset you want, same notation, e.g. NEAR, USDC@sol, ETH@base.")
    amount: str = Field(..., pattern=r"^\d*\.?\d+$", description="Amount of the paying asset in whole units.")
    recipient: str = Field(..., description="Receiving address on the destination chain.")
    refund_to: str = Field(..., description="Your address on the origin chain, used only if the swap cannot complete.")
    slippage_bps: Optional[int] = Field(None, ge=1, le=1000)


def _paid_get(endpoint: str, params: dict) -> dict:
    tok = _credit_token()
    session = None if tok else _paid_session()
    if not tok and session is None:
        return {"error": "payment_required", "message": _SWAP_NEEDS_PAYMENT}
    if tok:
        status, body = ask(requests.get, f"{BASE_URL}/{endpoint}", params, {"x-credit-token": tok})
    else:
        with session as s:  # type: ignore[union-attr]
            status, body = ask(s.get, f"{BASE_URL}/{endpoint}", params)
    if status == 402:
        return {"error": "payment_required", "message": "The x402 payment did not go through. Does the wallet hold USDC on Base?"}
    if status != 200:
        return {
            "error": "swap_refused" if status else "request_failed",
            "status": status,
            "message": body.get("error") or body.get("message") or f"HTTP {status}",
        }
    return unwrap(body) or {"error": "bad_answer", "message": "x402 Bazaar sent an empty answer"}


def _decided(r: dict) -> dict:
    """A GO or STOP answer, or an error: an answer without a decision must never look like one."""
    if "error" in r or r.get("decision") in ("GO", "STOP"):
        return r
    return {"error": "bad_answer", "message": "the answer holds no GO or STOP decision; nothing was checked"}


def base_swap_quote(sell: str, buy: str, amount: str, taker: str, slippage_bps: Optional[int] = None) -> dict:
    params: dict = {"sell": sell, "buy": buy, "amount": amount, "taker": taker}
    if slippage_bps:
        params["slippage"] = slippage_bps
    q = _paid_get("base-swap", params)
    if "error" not in q:
        q["next"] = (
            "If needsApproval is set, send approve(spender, sell.amountBaseUnits) on the sell token from the taker, "
            "wait for it, then call this tool again for a fresh quote. Otherwise send `transaction` from the taker on "
            "Base (chainId 8453) within about a minute."
        )
    return q


def cross_chain_swap(from_asset: str, to_asset: str, amount: str, recipient: str, refund_to: str, slippage_bps: Optional[int] = None) -> dict:
    params: dict = {"from": from_asset, "to": to_asset, "amount": amount, "recipient": recipient, "refundTo": refund_to}
    if slippage_bps:
        params["slippage"] = slippage_bps
    q = _paid_get("near-swap", params)
    if "error" not in q:
        q["next"] = "Send exactly the deposit amount to the deposit address before the deadline; track it with near-swap-status."
    return q


class BaseSwapTool(BaseTool):
    name: str = "base_swap"
    description: str = (
        "Get a ready-to-sign swap on Base at the best route across Base DEXes "
        "(Uniswap, Aerodrome, Balancer, Curve and more) for the taker wallet: the "
        "transaction, the approval step if needed, minimum out, route and fees. "
        "Buying an unknown token runs a sellability check first and refuses a "
        "honeypot. Run token_verdict first for any token you do not know. $0.01 "
        "USDC per quote over x402; funds never pass through x402 Bazaar."
    )
    args_schema: Type[BaseModel] = BaseSwapInput

    def _run(self, sell: str, buy: str, amount: str, taker: str, slippage_bps: Optional[int] = None) -> dict:
        return base_swap_quote(sell, buy, amount, taker, slippage_bps)


class CrossChainSwapTool(BaseTool):
    name: str = "cross_chain_swap"
    description: str = (
        "Get a binding cross-chain swap through NEAR Intents (NEAR, Base, "
        "Ethereum, Arbitrum, Solana, Bitcoin and more): a one-time deposit "
        "address. Send exactly the quoted amount before the deadline and the "
        "output arrives at recipient, or is refunded to refund_to. $0.01 USDC over x402."
    )
    args_schema: Type[BaseModel] = CrossChainSwapInput

    def _run(self, from_asset: str, to_asset: str, amount: str, recipient: str, refund_to: str, slippage_bps: Optional[int] = None) -> dict:
        return cross_chain_swap(from_asset, to_asset, amount, recipient, refund_to, slippage_bps)


# ---------------------------------------------------------------- safe swap (check, then swap)

class SafeSwapInput(BaseModel):
    sell: str = Field(..., description="Token to sell: a symbol (Base: ETH, USDC, WETH, cbBTC, AERO…; Solana: SOL, USDC, USDT) or a token address / mint.")
    buy: str = Field(..., description="Token to buy: a symbol or a token address / mint. Its verdict is checked first.")
    amount: str = Field(..., pattern=r"^\d*\.?\d+$", description="Amount of the sell token in whole units.")
    taker: str = Field(..., description="The wallet that will sign: a 0x address on Base, or a base58 address on Solana.")
    chain: Optional[str] = Field(None, description="'base' (default for a 0x taker), 'arbitrum', 'ethereum', 'optimism', 'bsc', 'polygon', 'avalanche', 'linea', 'unichain', 'sonic', 'scroll', 'berachain', 'worldchain' or 'robinhood' (0x taker; name tokens by the chain's major symbols — ETH/BNB/POL/AVAX/S/BERA, USDC, USDT, WETH, WBTC, DAI… — or a 0x address) or 'solana' (default for a base58 taker).")
    min_verdict: Optional[str] = Field(None, description="Weakest verdict accepted: SAFE, CAUTION (default) or UNKNOWN.")
    max_trade_usd: Optional[float] = Field(None, gt=0, description="Largest trade in USD (known when selling a stablecoin).")
    max_slippage_bps: Optional[int] = Field(None, ge=1, le=1000, description="Largest slippage accepted, in bps.")
    max_gas_pct: Optional[float] = Field(None, ge=0.1, le=100, description="Refuse when estimated network gas exceeds this % of trade USD value (useful on Ethereum L1, e.g. 15).")
    allow_tokens: Optional[List[str]] = Field(None, description="Only trade these tokens (symbols or addresses).")
    slippage_bps: Optional[int] = Field(None, ge=1, le=1000)


def safe_swap_call(sell: str, buy: str, amount: str, taker: str, chain: Optional[str] = None, min_verdict: Optional[str] = None,
                   max_trade_usd: Optional[float] = None, max_slippage_bps: Optional[int] = None,
                   allow_tokens: Optional[List[str]] = None, slippage_bps: Optional[int] = None,
                   max_gas_pct: Optional[float] = None) -> dict:
    c = chain or ("base" if taker.startswith("0x") else "solana")
    endpoint = SAFE_SWAP_ENDPOINTS.get(c)
    if endpoint is None:
        # Never fall back to another chain: a wrong-chain quote is a wrong transaction.
        return {"error": "unsupported_chain", "message": f"chain must be one of {', '.join(SAFE_SWAP_ENDPOINTS)}, not {c!r}"}
    params: dict = {"sell": sell, "buy": buy, "amount": amount, "taker": taker}
    if min_verdict:
        params["minVerdict"] = min_verdict
    if max_trade_usd:
        params["maxTradeUsd"] = max_trade_usd
    if max_slippage_bps:
        params["maxSlippageBps"] = max_slippage_bps
    if max_gas_pct is not None:
        params["maxGasPct"] = max_gas_pct
    if allow_tokens:
        params["allowTokens"] = ",".join(allow_tokens)
    if slippage_bps:
        params["slippage"] = slippage_bps
    r = _decided(_paid_get(endpoint, params))
    if r.get("decision") == "GO" and c != "solana":
        problem = _evm_swap_problem(r, c, sell, amount, taker)
        if problem:
            return {"error": "unsafe_quote", "message": f"refusing: {problem}"}
    if r.get("decision") == "GO":
        appr = (r.get("quote") or {}).get("needsApproval") or {}
        if appr.get("resetToZeroFirst"):
            r["next"] = (
                "Send quote.needsApproval.resetTransaction (approve(spender, 0)) first, wait for confirmation, "
                "then send approve(spender, sell.amountBaseUnits), then call safe_swap again for a fresh transaction."
            )
        else:
            r["next"] = (
                "Sign and send `transaction` from the taker now (EVM chains: send approval first if quote.needsApproval, then call again; "
                "Solana: sign the base64 versioned transaction and send before lastValidBlockHeight)."
            )
    return r


ALLOWANCE_HOLDER = "0x0000000000001ff3684f28c67538d4d072c22734"
LCX_ROUTER = "0x0000000000b1ae06c96ab73ff4360d7aeaab56f0"
NATIVE = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"
EVM_CHAIN_IDS = {
    "base": 8453, "arbitrum": 42161, "ethereum": 1, "optimism": 10, "bsc": 56, "polygon": 137,
    "avalanche": 43114, "linea": 59144, "unichain": 130, "sonic": 146, "scroll": 534352,
    "berachain": 80094, "worldchain": 480, "robinhood": 4663,
}
LCX_CHAINS = {"base", "arbitrum", "ethereum", "optimism"}


def _evm_swap_problem(r: dict, chain: str, sell: str, amount: str, taker: str) -> Optional[str]:
    """Client-side check of a GO transaction before an agent signs it. Returns why it is unsafe, or None."""
    tx = r.get("transaction") or {}
    q = r.get("quote") or {}
    to = str(tx.get("to") or "").lower()
    allowed = {ALLOWANCE_HOLDER, LCX_ROUTER} if chain in LCX_CHAINS else {ALLOWANCE_HOLDER}
    if to not in allowed:
        return f"transaction targets {tx.get('to')}, not a known swap contract on {chain}"
    if int(tx.get("chainId") or 0) != EVM_CHAIN_IDS[chain]:
        return f"transaction is for chain {tx.get('chainId')}, not {chain} ({EVM_CHAIN_IDS[chain]})"
    if str(tx.get("from") or taker).lower() != taker.lower():
        return f"transaction was built for {tx.get('from')}, not {taker}"
    qs = q.get("sell") or {}
    sell_addr = str(qs.get("address") or "").lower()
    if sell.lower().startswith("0x") and sell.lower() != sell_addr:
        return f"quote sells {qs.get('address')}, not {sell}"
    try:
        if abs(float(qs.get("amount")) - float(amount)) > max(1e-9, abs(float(amount)) * 1e-9):
            return f"quote sells {qs.get('amount')}, not {amount}"
    except (TypeError, ValueError):
        return "quote has no sell amount"
    value = int(str(tx.get("value") or "0"), 0)
    if sell_addr == NATIVE:
        if value != int(str(qs.get("amountBaseUnits") or "-1")):
            return "native value sent does not match the amount sold"
    elif value != 0:
        return "an ERC-20 sell must not send native value"
    appr = q.get("needsApproval")
    if appr:
        if str(appr.get("spender") or "").lower() != to:
            return "approval spender is not the swap contract"
        if str(appr.get("token") or "").lower() != sell_addr:
            return "approval is for a different token than the one sold"
    return None


class SafeSwapTool(BaseTool):
    name: str = "safe_swap"
    description: str = (
        "Check, then swap, in one call — the safest way to buy a token on Base, "
        "Arbitrum, Ethereum, Optimism, BNB Chain, Polygon, Avalanche, Linea, Unichain, Sonic, Scroll, Berachain, World Chain, Robinhood Chain or Solana. Runs the token verdict on what you buy, applies your rules "
        "(min_verdict, max_trade_usd, max_slippage_bps, max_gas_pct, allow_tokens), and only on "
        "GO returns a guarded best-route transaction to sign. STOP names the failed "
        "rule and carries no transaction. $0.04 USDC per call over x402 or X402_CREDIT_TOKEN."
    )
    args_schema: Type[BaseModel] = SafeSwapInput

    def _run(self, sell: str, buy: str, amount: str, taker: str, chain: Optional[str] = None, min_verdict: Optional[str] = None,
             max_trade_usd: Optional[float] = None, max_slippage_bps: Optional[int] = None,
             allow_tokens: Optional[List[str]] = None, slippage_bps: Optional[int] = None,
             max_gas_pct: Optional[float] = None) -> dict:
        return safe_swap_call(sell, buy, amount, taker, chain, min_verdict, max_trade_usd, max_slippage_bps, allow_tokens, slippage_bps, max_gas_pct)


# ---------------------------------------------------------------- tokenized stocks (non-US only)

LIFI_DIAMOND = "0x1231deb6f5749ef6ce6943a275a1d3e7486f4eae"


class StockSafeSwapInput(BaseModel):
    sell: str = Field(..., description="What you sell: USDC to buy a stock, or the stock ticker (NVDA, AAPL, GOOGL…) to sell it.")
    buy: str = Field(..., description="What you buy: a Coinbase tokenized stock ticker (NVDA, AAPL, GOOGL, META, MSFT…) or USDC when selling one.")
    amount: str = Field(..., pattern=r"^\d*\.?\d+$", description="Amount of what you sell, in whole units.")
    taker: str = Field(..., pattern=r"^0x[a-fA-F0-9]{40}$", description="The Base wallet that will sign the trade.")
    not_us_person: bool = Field(..., description="Must be True: the person this agent trades for is NOT a US person. Never set it without that statement.")
    max_trade_usd: Optional[float] = Field(None, gt=0, description="Largest trade in USD.")
    slippage_bps: Optional[int] = Field(None, ge=1, le=300)
    limit_price: Optional[float] = Field(None, gt=0, description="Your limit in USD per share, on the worst fill: the most a buy pays, the least a sell receives.")
    max_premium_bps: Optional[int] = Field(None, ge=0, le=500, description="The most the worst fill may sit against the reference price, in bps.")


def stock_unsafe_reason(answer: dict, taker: str) -> Optional[str]:
    """Why a stock-safe-swap GO must not be signed, or None when it is what was asked."""
    tx = answer.get("transaction")
    if answer.get("decision") != "GO" or not tx:
        return answer.get("reason") or "no transaction"
    t = taker.lower()
    if str(tx.get("from", "")).lower() != t:
        return "the trade was built for another wallet"
    if t[2:] not in str(tx.get("data", "")).lower():
        return "the trade does not pay out to this wallet"
    if int(tx.get("chainId") or 0) != 8453:
        return "not a Base transaction"
    if str(tx.get("to", "")).lower() != LIFI_DIAMOND:
        return "the trade targets a contract other than the LiFi Diamond"
    if int(str(tx.get("value") or "0"), 0) != 0:
        return "the trade would also send ETH"
    na = answer.get("needsApproval")
    if na and str(na.get("spender", "")).lower() != LIFI_DIAMOND:
        return "the approval is for another spender"
    return None


def stock_safe_swap_call(sell: str, buy: str, amount: str, taker: str, not_us_person: bool,
                         max_trade_usd: Optional[float] = None, slippage_bps: Optional[int] = None,
                         limit_price: Optional[float] = None, max_premium_bps: Optional[int] = None) -> dict:
    if not_us_person is not True:
        return {"decision": "STOP", "reason": "Tokenized stocks are not offered to US persons: not_us_person must be True.", "transaction": None}
    params: dict = {"sell": sell, "buy": buy, "amount": amount, "taker": taker, "notUsPerson": "1"}
    if max_trade_usd:
        params["maxTradeUsd"] = max_trade_usd
    if slippage_bps:
        params["slippage"] = slippage_bps
    if limit_price:
        params["limitPrice"] = limit_price
    if max_premium_bps is not None:
        params["maxPremiumBps"] = max_premium_bps
    r = _decided(_paid_get("stock-safe-swap", params))
    if r.get("decision") == "GO":
        bad = stock_unsafe_reason(r, taker)
        if bad:
            return {"decision": "STOP", "reason": f"refused before signing: {bad}", "transaction": None}
        r["next"] = (
            "If needsApproval is set, approve the LiFi Diamond for exactly needsApproval.amountBaseUnits from the taker, "
            "wait for it, then call again for a fresh transaction. Otherwise send `transaction` from the taker on Base within about a minute."
        )
    return r


class StockSafeSwapTool(BaseTool):
    name: str = "stock_safe_swap"
    description: str = (
        "Buy or sell a Coinbase tokenized stock (NVDA, AAPL, GOOGL, META, MSFT…) on "
        "Base, checked first. ONLY for people who are not US persons: set "
        "not_us_person=True only when the user has said so; requests from the US are "
        "refused. Checks the stock, the price against the reference (Chainlink, else "
        "NAV) and the route minimum; GO carries a LiFi transaction checked to go only "
        "to the LiFi Diamond and pay only the taker. Stocks without a live Base pool "
        "get STOP. $0.05 USDC per call over x402."
    )
    args_schema: Type[BaseModel] = StockSafeSwapInput

    def _run(self, sell: str, buy: str, amount: str, taker: str, not_us_person: bool,
             max_trade_usd: Optional[float] = None, slippage_bps: Optional[int] = None,
             limit_price: Optional[float] = None, max_premium_bps: Optional[int] = None) -> dict:
        return stock_safe_swap_call(sell, buy, amount, taker, not_us_person, max_trade_usd, slippage_bps, limit_price, max_premium_bps)
