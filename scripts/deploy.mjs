import "dotenv/config";

import { readFile } from "node:fs/promises";
import path from "node:path";

import {
  createPublicClient,
  createWalletClient,
  defineChain,
  formatEther,
  http,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

const arcTestnet = defineChain({
  id: 5042002,
  name: "Arc Testnet",
  nativeCurrency: {
    name: "USDC",
    symbol: "USDC",
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: ["https://rpc.testnet.arc.network"],
      webSocket: ["wss://rpc.testnet.arc.network"],
    },
  },
  blockExplorers: {
    default: {
      name: "ArcScan",
      url: "https://testnet.arcscan.app",
    },
  },
  testnet: true,
});

const rpcUrl = process.env.ARC_RPC_URL ?? arcTestnet.rpcUrls.default.http[0];
const privateKey = process.env.ARC_PRIVATE_KEY;

async function main() {
  if (!privateKey) {
    throw new Error("Missing ARC_PRIVATE_KEY in your environment.");
  }

  const artifactPath = path.join(process.cwd(), "artifacts", "ArcPredictionMarket.json");
  const artifact = JSON.parse(await readFile(artifactPath, "utf8"));
  const account = privateKeyToAccount(privateKey);
  const transport = http(rpcUrl);
  const publicClient = createPublicClient({
    chain: arcTestnet,
    transport,
  });
  const walletClient = createWalletClient({
    account,
    chain: arcTestnet,
    transport,
  });

  const balance = await publicClient.getBalance({ address: account.address });
  console.log(`Deploying from ${account.address}`);
  console.log(`Native USDC balance: ${formatEther(balance)} USDC`);

  const hash = await walletClient.deployContract({
    abi: artifact.abi,
    bytecode: artifact.bytecode,
    account,
    chain: arcTestnet,
  });

  console.log(`Broadcasted transaction: ${hash}`);

  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  console.log(`Deployed contract at: ${receipt.contractAddress}`);
  console.log(`Explorer: ${arcTestnet.blockExplorers.default.url}/tx/${receipt.transactionHash}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
