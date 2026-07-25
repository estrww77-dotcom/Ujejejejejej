export interface VerificationResult {
  isConfirmed: boolean;
  receivedAmount: number; // in crypto units (BTC, ETH, LTC, USDT)
  confirmations: number;
  txHash: string | null;
}

const BLOCKCHAIR_BASE = "https://api.blockchair.com";

// Blockchair USDT contract (ERC-20 on Ethereum)
const USDT_CONTRACT = "0xdac17f958d2ee523a2206206994597c13d831ec7";

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: { "User-Agent": "CryptoPayGateway/1.0" },
  });
  if (!res.ok) {
    throw new Error(`Blockchair API error ${res.status}: ${url}`);
  }
  return res.json();
}

async function checkBitcoin(
  address: string,
  requiredAmount: number,
): Promise<VerificationResult> {
  const data = (await fetchJson(
    `${BLOCKCHAIR_BASE}/bitcoin/dashboards/address/${address}`,
  )) as {
    data: Record<
      string,
      {
        address: { received: number; balance: number; output_count: number };
        transactions: string[];
      }
    >;
    context: { state: number };
  };

  const addrData = data.data[address];
  if (!addrData) return { isConfirmed: false, receivedAmount: 0, confirmations: 0, txHash: null };

  // Blockchair returns satoshis
  const receivedBtc = addrData.address.received / 1e8;
  const txHash = addrData.transactions?.[0] ?? null;

  return {
    isConfirmed: receivedBtc >= requiredAmount,
    receivedAmount: receivedBtc,
    confirmations: addrData.address.output_count > 0 ? 1 : 0,
    txHash,
  };
}

async function checkEthereum(
  address: string,
  requiredAmount: number,
): Promise<VerificationResult> {
  const lc = address.toLowerCase();
  const data = (await fetchJson(
    `${BLOCKCHAIR_BASE}/ethereum/dashboards/address/${lc}`,
  )) as {
    data: Record<
      string,
      {
        address: { received: string; balance: string; transaction_count: number };
        calls: { transaction_hash: string }[];
      }
    >;
  };

  const addrData = data.data[lc];
  if (!addrData) return { isConfirmed: false, receivedAmount: 0, confirmations: 0, txHash: null };

  // Blockchair returns wei as a string
  const receivedEth = parseFloat(addrData.address.received) / 1e18;
  const txHash = addrData.calls?.[0]?.transaction_hash ?? null;

  return {
    isConfirmed: receivedEth >= requiredAmount,
    receivedAmount: receivedEth,
    confirmations: addrData.address.transaction_count > 0 ? 1 : 0,
    txHash,
  };
}

async function checkLitecoin(
  address: string,
  requiredAmount: number,
): Promise<VerificationResult> {
  const data = (await fetchJson(
    `${BLOCKCHAIR_BASE}/litecoin/dashboards/address/${address}`,
  )) as {
    data: Record<
      string,
      {
        address: { received: number; balance: number; output_count: number };
        transactions: string[];
      }
    >;
  };

  const addrData = data.data[address];
  if (!addrData) return { isConfirmed: false, receivedAmount: 0, confirmations: 0, txHash: null };

  // Litecoin returns litoshis (like satoshis)
  const receivedLtc = addrData.address.received / 1e8;
  const txHash = addrData.transactions?.[0] ?? null;

  return {
    isConfirmed: receivedLtc >= requiredAmount,
    receivedAmount: receivedLtc,
    confirmations: addrData.address.output_count > 0 ? 1 : 0,
    txHash,
  };
}

async function checkUsdt(
  address: string,
  requiredAmount: number,
): Promise<VerificationResult> {
  const lc = address.toLowerCase();
  const data = (await fetchJson(
    `${BLOCKCHAIR_BASE}/ethereum/erc-20/${USDT_CONTRACT}/dashboards/address/${lc}`,
  )) as {
    data: Record<
      string,
      {
        address: { received: string; balance: string; transfer_count: number };
        transactions: string[];
      }
    >;
  };

  const addrData = data.data[lc];
  if (!addrData) return { isConfirmed: false, receivedAmount: 0, confirmations: 0, txHash: null };

  // USDT has 6 decimals
  const receivedUsdt = parseFloat(addrData.address.received ?? "0") / 1e6;
  const txHash = addrData.transactions?.[0] ?? null;

  return {
    isConfirmed: receivedUsdt >= requiredAmount,
    receivedAmount: receivedUsdt,
    confirmations: addrData.address.transfer_count > 0 ? 1 : 0,
    txHash,
  };
}

/**
 * Verify a payment on the blockchain.
 * Returns the amount received, confirmation count, and whether
 * the received amount meets or exceeds the required amount.
 */
export async function verifyPayment(
  currency: string,
  address: string,
  requiredAmount: number,
): Promise<VerificationResult> {
  switch (currency) {
    case "BTC":
      return checkBitcoin(address, requiredAmount);
    case "ETH":
      return checkEthereum(address, requiredAmount);
    case "LTC":
      return checkLitecoin(address, requiredAmount);
    case "USDT":
      return checkUsdt(address, requiredAmount);
    default:
      throw new Error(`Unsupported currency for verification: ${currency}`);
  }
}

/**
 * Fetch current USD prices for all supported currencies.
 * Uses CoinGecko free public API.
 */
export async function fetchPrices(): Promise<Record<string, number>> {
  const res = await fetch(
    "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,litecoin,tether&vs_currencies=usd",
    { headers: { "User-Agent": "CryptoPayGateway/1.0" } },
  );

  if (!res.ok) {
    throw new Error(`CoinGecko API error: ${res.status}`);
  }

  const data = (await res.json()) as {
    bitcoin?: { usd: number };
    ethereum?: { usd: number };
    litecoin?: { usd: number };
    tether?: { usd: number };
  };

  return {
    BTC: data.bitcoin?.usd ?? 0,
    ETH: data.ethereum?.usd ?? 0,
    LTC: data.litecoin?.usd ?? 0,
    USDT: data.tether?.usd ?? 1.0,
  };
}
