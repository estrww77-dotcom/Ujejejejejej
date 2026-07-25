import { HDNodeWallet, Mnemonic } from "ethers";
import { HDKey } from "@scure/bip32";
import { mnemonicToSeedSync } from "@scure/bip39";
import { sha256 } from "@noble/hashes/sha2";
import { ripemd160 } from "@noble/hashes/ripemd160";
import bs58 from "bs58";

// Bitcoin mainnet P2PKH version byte
const BTC_VERSION = 0x00;
// Litecoin mainnet P2PKH version byte
const LTC_VERSION = 0x30;

function hash160(pubkey: Uint8Array): Uint8Array {
  return ripemd160(sha256(pubkey));
}

function doubleSha256(data: Uint8Array): Uint8Array {
  return sha256(sha256(data));
}

function p2pkhAddress(pubkey: Uint8Array, version: number): string {
  const pubkeyHash = hash160(pubkey);
  const versionedHash = new Uint8Array([version, ...pubkeyHash]);
  const check = doubleSha256(versionedHash).slice(0, 4);
  const full = new Uint8Array([...versionedHash, ...check]);
  return bs58.encode(full);
}

function getMnemonic(): string {
  const mnemonic = process.env["WALLET_MNEMONIC"];
  if (!mnemonic) {
    throw new Error("WALLET_MNEMONIC environment variable is not set");
  }
  return mnemonic;
}

/**
 * Derive a unique deposit address for the given currency and derivation index.
 * Uses BIP44 HD wallet paths:
 *   BTC:  m/44'/0'/0'/0/{index}
 *   ETH:  m/44'/60'/0'/0/{index}
 *   LTC:  m/44'/2'/0'/0/{index}
 *   USDT: m/44'/60'/0'/0/{index}  (ERC-20, same as ETH)
 */
export function deriveAddress(currency: string, index: number): string {
  const mnemonic = getMnemonic();

  if (currency === "ETH" || currency === "USDT") {
    const wallet = HDNodeWallet.fromMnemonic(
      Mnemonic.fromPhrase(mnemonic),
      `m/44'/60'/0'/0/${index}`,
    );
    return wallet.address;
  }

  const seed = mnemonicToSeedSync(mnemonic);
  const root = HDKey.fromMasterSeed(seed);

  if (currency === "BTC") {
    const child = root.derive(`m/44'/0'/0'/0/${index}`);
    if (!child.publicKey) throw new Error("Failed to derive BTC public key");
    return p2pkhAddress(child.publicKey, BTC_VERSION);
  }

  if (currency === "LTC") {
    const child = root.derive(`m/44'/2'/0'/0/${index}`);
    if (!child.publicKey) throw new Error("Failed to derive LTC public key");
    return p2pkhAddress(child.publicKey, LTC_VERSION);
  }

  throw new Error(`Unsupported currency: ${currency}`);
}

export const SUPPORTED_CURRENCIES = ["BTC", "ETH", "LTC", "USDT"] as const;
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];
