import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

import ganache from "ganache";
import {
  createPublicClient,
  createWalletClient,
  custom,
  defineChain,
  parseEther,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

const localChain = defineChain({
  id: 1337,
  name: "Ganache Local",
  nativeCurrency: {
    name: "Ether",
    symbol: "ETH",
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: ["http://127.0.0.1:8545"],
    },
  },
});

async function setup() {
  const artifactPath = path.join(process.cwd(), "artifacts", "ArcPredictionMarket.json");
  const artifact = JSON.parse(await readFile(artifactPath, "utf8"));

  const provider = ganache.provider({
    logging: { quiet: true },
    chain: { chainId: localChain.id },
    wallet: { totalAccounts: 5 },
  });

  const transport = custom(provider);
  const publicClient = createPublicClient({
    chain: localChain,
    transport,
  });

  const initialAccounts = Object.values(provider.getInitialAccounts?.() ?? {});

  const creator = createWalletClient({
    account: privateKeyToAccount(initialAccounts[0].secretKey),
    chain: localChain,
    transport,
  });
  const yesTrader = createWalletClient({
    account: privateKeyToAccount(initialAccounts[1].secretKey),
    chain: localChain,
    transport,
  });
  const noTrader = createWalletClient({
    account: privateKeyToAccount(initialAccounts[2].secretKey),
    chain: localChain,
    transport,
  });
  const refundTrader = createWalletClient({
    account: privateKeyToAccount(initialAccounts[3].secretKey),
    chain: localChain,
    transport,
  });

  const deployHash = await creator.deployContract({
    abi: artifact.abi,
    bytecode: artifact.bytecode,
    account: creator.account,
    chain: localChain,
  });

  const receipt = await publicClient.waitForTransactionReceipt({
    hash: deployHash,
  });

  return {
    artifact,
    contractAddress: receipt.contractAddress,
    creator,
    yesTrader,
    noTrader,
    refundTrader,
    provider,
    publicClient,
  };
}

async function increaseTime(provider, seconds) {
  await provider.request({
    method: "evm_increaseTime",
    params: [seconds],
  });
  await provider.request({
    method: "evm_mine",
    params: [],
  });
}

async function runTest(name, callback) {
  try {
    await callback();
    console.log(`PASS ${name}`);
  } catch (error) {
    console.error(`FAIL ${name}`);
    console.error(error);
    process.exitCode = 1;
  }
}

await runTest("creates a market and stores metadata", async () => {
  const { artifact, contractAddress, creator, publicClient } = await setup();
  const now = BigInt(Math.floor(Date.now() / 1000));
  const closesAt = now + 3600n;

  const hash = await creator.writeContract({
    address: contractAddress,
    abi: artifact.abi,
    functionName: "createMarket",
    args: ["Will Arc settle 100 markets this month?", "Volume", closesAt],
    account: creator.account,
    chain: localChain,
  });

  await publicClient.waitForTransactionReceipt({ hash });

  const market = await publicClient.readContract({
    address: contractAddress,
    abi: artifact.abi,
    functionName: "getMarket",
    args: [0n],
  });

  assert.equal(market[0], "Will Arc settle 100 markets this month?");
  assert.equal(market[1], "Volume");
  assert.equal(market[2].toLowerCase(), creator.account.address.toLowerCase());
  assert.equal(market[7], false);
  assert.equal(market[5], 0n);
  assert.equal(market[6], 0n);
});

await runTest("distributes the pool pro-rata to the winning side", async () => {
  const {
    artifact,
    contractAddress,
    creator,
    yesTrader,
    noTrader,
    refundTrader,
    provider,
    publicClient,
  } = await setup();
  const now = BigInt(Math.floor(Date.now() / 1000));
  const closesAt = now + 600n;

  const createHash = await creator.writeContract({
    address: contractAddress,
    abi: artifact.abi,
    functionName: "createMarket",
    args: ["Will USDC gas be under $0.02 all week?", "Fees", closesAt],
    account: creator.account,
    chain: localChain,
  });

  await publicClient.waitForTransactionReceipt({ hash: createHash });

  const yesHash = await yesTrader.writeContract({
    address: contractAddress,
    abi: artifact.abi,
    functionName: "placePrediction",
    args: [0n, true],
    value: parseEther("3"),
    account: yesTrader.account,
    chain: localChain,
  });
  await publicClient.waitForTransactionReceipt({ hash: yesHash });

  const noHash = await noTrader.writeContract({
    address: contractAddress,
    abi: artifact.abi,
    functionName: "placePrediction",
    args: [0n, false],
    value: parseEther("2"),
    account: noTrader.account,
    chain: localChain,
  });
  await publicClient.waitForTransactionReceipt({ hash: noHash });

  const secondYesHash = await refundTrader.writeContract({
    address: contractAddress,
    abi: artifact.abi,
    functionName: "placePrediction",
    args: [0n, true],
    value: parseEther("1"),
    account: refundTrader.account,
    chain: localChain,
  });
  await publicClient.waitForTransactionReceipt({ hash: secondYesHash });

  await increaseTime(provider, 1200);

  const resolveHash = await creator.writeContract({
    address: contractAddress,
    abi: artifact.abi,
    functionName: "resolveMarket",
    args: [0n, true],
    account: creator.account,
    chain: localChain,
  });

  await publicClient.waitForTransactionReceipt({ hash: resolveHash });

  const largeWinnerPreview = await publicClient.readContract({
    address: contractAddress,
    abi: artifact.abi,
    functionName: "previewClaimPayout",
    args: [0n, yesTrader.account.address],
  });

  const smallWinnerPreview = await publicClient.readContract({
    address: contractAddress,
    abi: artifact.abi,
    functionName: "previewClaimPayout",
    args: [0n, refundTrader.account.address],
  });

  assert.equal(largeWinnerPreview, parseEther("4.5"));
  assert.equal(smallWinnerPreview, parseEther("1.5"));

  const claimHash = await yesTrader.writeContract({
    address: contractAddress,
    abi: artifact.abi,
    functionName: "claim",
    args: [0n],
    account: yesTrader.account,
    chain: localChain,
  });

  await publicClient.waitForTransactionReceipt({ hash: claimHash });

  const position = await publicClient.readContract({
    address: contractAddress,
    abi: artifact.abi,
    functionName: "getPosition",
    args: [0n, yesTrader.account.address],
  });

  assert.equal(position[2], true);
});

await runTest("falls back to refunds if the resolved side has no stake", async () => {
  const {
    artifact,
    contractAddress,
    creator,
    noTrader,
    provider,
    publicClient,
  } = await setup();
  const now = BigInt(Math.floor(Date.now() / 1000));
  const closesAt = now + 600n;

  const createHash = await creator.writeContract({
    address: contractAddress,
    abi: artifact.abi,
    functionName: "createMarket",
    args: ["Will this empty yes side still win?", "Edge Cases", closesAt],
    account: creator.account,
    chain: localChain,
  });

  await publicClient.waitForTransactionReceipt({ hash: createHash });

  const stakeHash = await noTrader.writeContract({
    address: contractAddress,
    abi: artifact.abi,
    functionName: "placePrediction",
    args: [0n, false],
    value: parseEther("2"),
    account: noTrader.account,
    chain: localChain,
  });

  await publicClient.waitForTransactionReceipt({ hash: stakeHash });
  await increaseTime(provider, 1200);

  const resolveHash = await creator.writeContract({
    address: contractAddress,
    abi: artifact.abi,
    functionName: "resolveMarket",
    args: [0n, true],
    account: creator.account,
    chain: localChain,
  });

  await publicClient.waitForTransactionReceipt({ hash: resolveHash });

  const market = await publicClient.readContract({
    address: contractAddress,
    abi: artifact.abi,
    functionName: "getMarket",
    args: [0n],
  });

  const refundPreview = await publicClient.readContract({
    address: contractAddress,
    abi: artifact.abi,
    functionName: "previewClaimPayout",
    args: [0n, noTrader.account.address],
  });

  assert.equal(market[8], true);
  assert.equal(refundPreview, parseEther("2"));
});

if (process.exitCode && process.exitCode !== 0) {
  process.exit(process.exitCode);
}
