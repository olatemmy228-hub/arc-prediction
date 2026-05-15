import { useEffect, useEffectEvent, useMemo, useState, useTransition } from "react";
import type { Address } from "viem";
import { isAddress } from "viem";
import {
  Activity,
  ArrowUpRight,
  BadgeDollarSign,
  Clock3,
  Flame,
  Gavel,
  Layers3,
  PlusCircle,
  Wallet2,
} from "lucide-react";
import {
  useAccount,
  useBalance,
  useConnect,
  useDisconnect,
  usePublicClient,
  useWalletClient,
} from "wagmi";

import { arcTestnet, arcNetworkParams } from "./lib/arc";
import {
  formatCountdown,
  formatTimestamp,
  formatUsdc,
  marketProbability,
  parseUsdcInput,
  truncateAddress,
} from "./lib/format";
import {
  arcPredictionMarketAbi,
  arcPredictionMarketBytecode,
} from "./lib/generated/arcPredictionMarket";
import {
  PredictionMarketAPI,
  ApiMarket as ApiMarketType,
  ApiUser as ApiUserType,
} from "./lib/predictionMarketApi";
import { MarketList, CategoryFilter, RealtimePriceTracker } from "./components/predictionMarketComponents";

type Market = {
  id: number;
  question: string;
  category: string;
  creator: Address;
  closesAt: bigint;
  resolvedAt: bigint;
  totalYesStake: bigint;
  totalNoStake: bigint;
  resolved: boolean;
  refundOnly: boolean;
  outcome: number;
};

type Position = {
  yesStake: bigint;
  noStake: bigint;
  claimed: boolean;
  totalStake: bigint;
  claimablePayout: bigint;
};

const LOCAL_STORAGE_KEY = "arc-oracle-contract-address";

function getInitialContractAddress() {
  const envAddress = import.meta.env.VITE_PREDICTION_MARKET_ADDRESS;
  if (envAddress && isAddress(envAddress)) {
    return envAddress as Address;
  }

  const cachedAddress = window.localStorage.getItem(LOCAL_STORAGE_KEY);
  if (cachedAddress && isAddress(cachedAddress)) {
    return cachedAddress as Address;
  }

  return "";
}

async function ensureArcNetwork() {
  const ethereum = (window as Window & {
    ethereum?: {
      request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
    };
  }).ethereum;

  if (!ethereum) {
    throw new Error("Install MetaMask or another EVM wallet to connect.");
  }

  try {
    await ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: arcNetworkParams.chainId }],
    });
  } catch (error) {
    const switchError = error as { code?: number };

    if (switchError.code === 4902) {
      await ethereum.request({
        method: "wallet_addEthereumChain",
        params: [arcNetworkParams],
      });
      return;
    }

    throw error;
  }
}

function normalizeWalletError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);

  if (message.toLowerCase().includes("provider not found")) {
    return "Install MetaMask or another injected EVM wallet to continue.";
  }

  if (message.toLowerCase().includes("user rejected")) {
    return "The wallet request was rejected before it could complete.";
  }

  return message;
}

function shouldLogWalletError(error: unknown) {
  const normalized = normalizeWalletError(error).toLowerCase();

  return !(
    normalized.includes("install metamask") ||
    normalized.includes("provider not found") ||
    normalized.includes("wallet request was rejected")
  );
}

export default function App() {
  const publicClient = usePublicClient({ chainId: arcTestnet.id });
  const { data: walletClient } = useWalletClient({ chainId: arcTestnet.id });
  const { connectors, connectAsync, isPending: isConnecting } = useConnect();
  const { disconnect } = useDisconnect();
  const { address, chainId, isConnected } = useAccount();
  const { data: nativeBalance, refetch: refetchBalance } = useBalance({
    address,
    chainId: arcTestnet.id,
    query: { enabled: Boolean(address) },
  });

  const [contractAddress, setContractAddress] = useState<string>(() => getInitialContractAddress());
  const [contractInput, setContractInput] = useState<string>(() => getInitialContractAddress());
  const [markets, setMarkets] = useState<Market[]>([]);
  const [positions, setPositions] = useState<Record<number, Position>>({});
  const [statusMessage, setStatusMessage] = useState("Ready for Arc testnet activity.");
  const [isLoadingMarkets, setIsLoadingMarkets] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [creating, setCreating] = useState(false);
  const [activeMarketAction, setActiveMarketAction] = useState<string | null>(null);
  const [stakeInputs, setStakeInputs] = useState<Record<number, string>>({});
  const [createForm, setCreateForm] = useState({
    question: "",
    category: "Macro",
    closesAt: "",
  });
  const [apiUrl, setApiUrl] = useState<string>(
    import.meta.env.VITE_PREDICTION_MARKET_API_URL ?? "http://localhost:3000",
  );
  const [apiToken, setApiToken] = useState<string>("");
  const [apiEmail, setApiEmail] = useState("");
  const [apiPassword, setApiPassword] = useState("");
  const [apiUsername, setApiUsername] = useState("");
  const [apiIsRegister, setApiIsRegister] = useState(false);
  const [apiUser, setApiUser] = useState<ApiUserType | null>(null);
  const [apiMarkets, setApiMarkets] = useState<ApiMarketType[]>([]);
  const [sportsData, setSportsData] = useState<Array<Record<string, unknown>>>([]);
  const [cryptoData, setCryptoData] = useState<Array<Record<string, unknown>>>([]);
  const [entertainmentData, setEntertainmentData] = useState<Array<Record<string, unknown>>>([]);
  const [apiDataStatus, setApiDataStatus] = useState("API preview data is ready to load.");
  const [apiStatusMessage, setApiStatusMessage] = useState("Backend API integration ready.");
  const [apiLoading, setApiLoading] = useState(false);
  const [apiDataLoading, setApiDataLoading] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [, startTransition] = useTransition();

  const validContractAddress = useMemo(
    () => (isAddress(contractAddress) ? (contractAddress as Address) : undefined),
    [contractAddress],
  );

  const predictedVolume = useMemo(
    () =>
      markets.reduce((total, market) => total + market.totalYesStake + market.totalNoStake, 0n),
    [markets],
  );

  const openMarkets = useMemo(
    () => markets.filter((market) => !market.resolved).length,
    [markets],
  );

  const apiClient = useMemo(() => {
    const client = new PredictionMarketAPI(apiUrl);
    if (apiToken) {
      client.setToken(apiToken);
    }
    return client;
  }, [apiUrl, apiToken]);

  useEffect(() => {
    const savedToken = window.localStorage.getItem("PREDICTION_MARKET_API_TOKEN");
    if (savedToken) {
      setApiToken(savedToken);
    }
  }, []);

  const formatApiError = (error: unknown) =>
    error instanceof Error ? error.message : String(error);

  const saveApiToken = (token: string | null) => {
    if (token) {
      window.localStorage.setItem("PREDICTION_MARKET_API_TOKEN", token);
      setApiToken(token);
    } else {
      window.localStorage.removeItem("PREDICTION_MARKET_API_TOKEN");
      setApiToken("");
    }
  };

  const handleApiAuth = async () => {
    setApiLoading(true);
    try {
      const result = apiIsRegister
        ? await apiClient.register(apiEmail, apiPassword, apiUsername)
        : await apiClient.login(apiEmail, apiPassword);

      saveApiToken(result.token);
      setApiUser(result.user);
      setApiStatusMessage(
        `${apiIsRegister ? "Registered" : "Logged in"} to backend API as ${result.user.username}.`,
      );
    } catch (error) {
      console.error(error);
      setApiStatusMessage(`API authentication failed: ${formatApiError(error)}`);
    } finally {
      setApiLoading(false);
    }
  };

  const logoutApi = () => {
    saveApiToken(null);
    setApiUser(null);
    setApiMarkets([]);
    setApiStatusMessage("Logged out of backend API.");
  };

  const loadApiMarkets = async () => {
    setApiLoading(true);
    try {
      const data = await apiClient.getMarkets();
      setApiMarkets(data.markets || []);
      setApiStatusMessage(`Loaded ${data.markets?.length ?? 0} backend markets.`);
    } catch (error) {
      console.error(error);
      setApiStatusMessage(`Failed to load API markets: ${formatApiError(error)}`);
    } finally {
      setApiLoading(false);
    }
  };

  const loadApiPreviewData = async () => {
    setApiDataLoading(true);
    try {
      const [sports, crypto, entertainment] = await Promise.all([
        apiClient.getSportsData(),
        apiClient.getCryptoData("bitcoin,ethereum,cardano"),
        apiClient.getEntertainmentData("upcoming movie"),
      ]);

      setSportsData((sports as any).data || []);
      setCryptoData((crypto as any).data || []);
      setEntertainmentData((entertainment as any).data || []);
      setApiDataStatus("Loaded live sports, crypto, and entertainment preview data.");
    } catch (error) {
      console.error(error);
      setApiDataStatus(`Failed to load preview data: ${formatApiError(error)}`);
    } finally {
      setApiDataLoading(false);
    }
  };

  useEffect(() => {
    void loadApiPreviewData();
  }, [apiUrl]);

  const connectWallet = async () => {
    const connector = connectors[0];

    if (!connector) {
      setStatusMessage("No injected wallet was detected in this browser.");
      return;
    }

    try {
      const provider = await connector.getProvider();
      if (!provider) {
        setStatusMessage("Install MetaMask or another injected EVM wallet to continue.");
        return;
      }

      await connectAsync({ connector });
      await ensureArcNetwork();
      setStatusMessage("Wallet connected and Arc network request sent.");
    } catch (error) {
      if (shouldLogWalletError(error)) {
        console.error(error);
      }
      setStatusMessage(normalizeWalletError(error));
    }
  };

  const requestArcNetwork = async () => {
    try {
      await ensureArcNetwork();
      setStatusMessage("Arc testnet network request sent to your wallet.");
    } catch (error) {
      if (shouldLogWalletError(error)) {
        console.error(error);
      }
      setStatusMessage(normalizeWalletError(error));
    }
  };

  const refreshMarketData = useEffectEvent(async () => {
    if (!publicClient || !validContractAddress) {
      setMarkets([]);
      setPositions({});
      return;
    }

    setIsLoadingMarkets(true);

    try {
      const marketCount = await publicClient.readContract({
        address: validContractAddress,
        abi: arcPredictionMarketAbi,
        functionName: "marketCount",
      });

      const totalMarkets = Number(marketCount);
      if (totalMarkets === 0) {
        setMarkets([]);
        setPositions({});
        setStatusMessage("Contract is live. Create the first Arc prediction market.");
        return;
      }

      const marketResults = await publicClient.multicall({
        allowFailure: false,
        contracts: Array.from({ length: totalMarkets }, (_, index) => ({
          address: validContractAddress,
          abi: arcPredictionMarketAbi,
          functionName: "getMarket",
          args: [BigInt(index)] as const,
        })),
      });

      const parsedMarkets = marketResults.map((market, index) => ({
        id: index,
        question: market[0],
        category: market[1],
        creator: market[2],
        closesAt: market[3],
        resolvedAt: market[4],
        totalYesStake: market[5],
        totalNoStake: market[6],
        resolved: market[7],
        refundOnly: market[8],
        outcome: Number(market[9]),
      }));

      parsedMarkets.sort((left, right) => Number(right.closesAt - left.closesAt));
      setMarkets(parsedMarkets);

      if (address) {
        const [positionResults, payoutResults] = await Promise.all([
          publicClient.multicall({
            allowFailure: false,
            contracts: parsedMarkets.map((market) => ({
              address: validContractAddress,
              abi: arcPredictionMarketAbi,
              functionName: "getPosition",
              args: [BigInt(market.id), address] as const,
            })),
          }),
          publicClient.multicall({
            allowFailure: false,
            contracts: parsedMarkets.map((market) => ({
              address: validContractAddress,
              abi: arcPredictionMarketAbi,
              functionName: "previewClaimPayout",
              args: [BigInt(market.id), address] as const,
            })),
          }),
        ]);

        const nextPositions = parsedMarkets.reduce<Record<number, Position>>((accumulator, market, index) => {
          const position = positionResults[index];
          accumulator[market.id] = {
            yesStake: position[0],
            noStake: position[1],
            claimed: position[2],
            totalStake: position[3],
            claimablePayout: payoutResults[index],
          };
          return accumulator;
        }, {});

        setPositions(nextPositions);
      } else {
        setPositions({});
      }

      setStatusMessage("Live Arc market data refreshed.");
    } catch (error) {
      console.error(error);
      setStatusMessage("Unable to load contract data. Check the address or redeploy.");
    } finally {
      setIsLoadingMarkets(false);
    }
  });

  useEffect(() => {
    void refreshMarketData();
    const intervalId = window.setInterval(() => {
      void refreshMarketData();
    }, 12000);

    return () => window.clearInterval(intervalId);
  }, [address, validContractAddress, refreshMarketData]);

  const persistContractAddress = (nextAddress: Address) => {
    setContractAddress(nextAddress);
    setContractInput(nextAddress);
    window.localStorage.setItem(LOCAL_STORAGE_KEY, nextAddress);
  };

  const saveContractAddress = () => {
    if (!isAddress(contractInput)) {
      setStatusMessage("Enter a valid deployed contract address before saving.");
      return;
    }

    persistContractAddress(contractInput as Address);
    setStatusMessage("Tracking the saved Arc prediction contract.");
  };

  const deployFromWallet = async () => {
    if (!walletClient || !publicClient) {
      setStatusMessage("Connect your wallet before deploying the contract.");
      return;
    }

    try {
      setDeploying(true);
      await ensureArcNetwork();
      setStatusMessage("Broadcasting contract deployment to Arc testnet...");

      const hash = await walletClient.deployContract({
        abi: arcPredictionMarketAbi,
        bytecode: arcPredictionMarketBytecode,
        account: walletClient.account!,
        chain: arcTestnet,
      });

      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (!receipt.contractAddress) {
        throw new Error("Deployment completed without a contract address.");
      }

      persistContractAddress(receipt.contractAddress);
      setStatusMessage(`Contract deployed on Arc: ${receipt.contractAddress}`);
      await refetchBalance();
      startTransition(() => {
        void refreshMarketData();
      });
    } catch (error) {
      if (shouldLogWalletError(error)) {
        console.error(error);
      }
      setStatusMessage(normalizeWalletError(error));
    } finally {
      setDeploying(false);
    }
  };

  const createMarket = async () => {
    if (!walletClient || !validContractAddress) {
      setStatusMessage("Connect your wallet and load a contract before creating a market.");
      return;
    }

    if (!createForm.question.trim() || !createForm.closesAt) {
      setStatusMessage("Add a question and close time first.");
      return;
    }

    try {
      setCreating(true);
      await ensureArcNetwork();

      const closesAtUnix = BigInt(Math.floor(new Date(createForm.closesAt).getTime() / 1000));
      const hash = await walletClient.writeContract({
        address: validContractAddress,
        abi: arcPredictionMarketAbi,
        functionName: "createMarket",
        args: [createForm.question.trim(), createForm.category.trim(), closesAtUnix],
        account: walletClient.account!,
        chain: arcTestnet,
      });

      setStatusMessage("Creating your market on Arc...");
      await publicClient?.waitForTransactionReceipt({ hash });
      setCreateForm({
        question: "",
        category: "Macro",
        closesAt: "",
      });
      await refetchBalance();
      startTransition(() => {
        void refreshMarketData();
      });
    } catch (error) {
      if (shouldLogWalletError(error)) {
        console.error(error);
      }
      setStatusMessage(normalizeWalletError(error));
    } finally {
      setCreating(false);
    }
  };

  const placePrediction = async (marketId: number, supportYes: boolean) => {
    if (!walletClient || !validContractAddress || !publicClient) {
      setStatusMessage("Connect your wallet and load a contract before placing a prediction.");
      return;
    }

    const rawAmount = stakeInputs[marketId]?.trim();
    if (!rawAmount) {
      setStatusMessage("Enter a stake amount in USDC.");
      return;
    }

    try {
      setActiveMarketAction(`stake-${marketId}`);
      await ensureArcNetwork();
      const value = parseUsdcInput(rawAmount);

      const hash = await walletClient.writeContract({
        address: validContractAddress,
        abi: arcPredictionMarketAbi,
        functionName: "placePrediction",
        args: [BigInt(marketId), supportYes],
        value,
        account: walletClient.account!,
        chain: arcTestnet,
      });

      setStatusMessage(`Submitting your ${supportYes ? "YES" : "NO"} position...`);
      await publicClient.waitForTransactionReceipt({ hash });
      setStakeInputs((current) => ({ ...current, [marketId]: "" }));
      await refetchBalance();
      startTransition(() => {
        void refreshMarketData();
      });
    } catch (error) {
      if (shouldLogWalletError(error)) {
        console.error(error);
      }
      setStatusMessage(normalizeWalletError(error));
    } finally {
      setActiveMarketAction(null);
    }
  };

  const resolveMarket = async (marketId: number, yesWon: boolean) => {
    if (!walletClient || !validContractAddress || !publicClient) {
      setStatusMessage("Connect your wallet and load a contract before resolving.");
      return;
    }

    try {
      setActiveMarketAction(`resolve-${marketId}`);
      await ensureArcNetwork();

      const hash = await walletClient.writeContract({
        address: validContractAddress,
        abi: arcPredictionMarketAbi,
        functionName: "resolveMarket",
        args: [BigInt(marketId), yesWon],
        account: walletClient.account!,
        chain: arcTestnet,
      });

      setStatusMessage(`Resolving market ${marketId}...`);
      await publicClient.waitForTransactionReceipt({ hash });
      startTransition(() => {
        void refreshMarketData();
      });
    } catch (error) {
      if (shouldLogWalletError(error)) {
        console.error(error);
      }
      setStatusMessage(normalizeWalletError(error));
    } finally {
      setActiveMarketAction(null);
    }
  };

  const claimRewards = async (marketId: number) => {
    if (!walletClient || !validContractAddress || !publicClient) {
      setStatusMessage("Connect your wallet and load a contract before claiming.");
      return;
    }

    try {
      setActiveMarketAction(`claim-${marketId}`);
      await ensureArcNetwork();

      const hash = await walletClient.writeContract({
        address: validContractAddress,
        abi: arcPredictionMarketAbi,
        functionName: "claim",
        args: [BigInt(marketId)],
        account: walletClient.account!,
        chain: arcTestnet,
      });

      setStatusMessage(`Claiming payout from market ${marketId}...`);
      await publicClient.waitForTransactionReceipt({ hash });
      await refetchBalance();
      startTransition(() => {
        void refreshMarketData();
      });
    } catch (error) {
      if (shouldLogWalletError(error)) {
        console.error(error);
      }
      setStatusMessage(normalizeWalletError(error));
    } finally {
      setActiveMarketAction(null);
    }
  };

  const chainReady = chainId === arcTestnet.id;

  return (
    <main className="app-shell">
      <div className="ambient ambient-left" />
      <div className="ambient ambient-right" />

      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">Arc Testnet Prediction Engine</span>
          <h1>Trade conviction in a native-USDC prediction arena.</h1>
          <p>
            Arc Oracle lets you deploy a live prediction market contract, spin up questions,
            stake native USDC on YES or NO, resolve outcomes, and claim payouts from a polished
            dashboard tuned specifically for Arc testnet.
          </p>

          <div className="hero-actions">
            <button className="primary-button" onClick={deployFromWallet} disabled={deploying || !isConnected}>
              <Flame size={18} />
              {deploying ? "Deploying..." : "Deploy Contract"}
            </button>
            <a
              className="ghost-button"
              href="https://faucet.circle.com"
              target="_blank"
              rel="noreferrer"
            >
              <BadgeDollarSign size={18} />
              Fund Arc Wallet
            </a>
          </div>
        </div>

        <div className="control-panel card">
          <div className="panel-header">
            <h2>Wallet and Network</h2>
            <span className={`status-chip ${chainReady ? "ready" : "pending"}`}>
              {chainReady ? "Arc Ready" : "Switch Needed"}
            </span>
          </div>

          <div className="wallet-row">
            <div>
              <p className="label">Connected wallet</p>
              <strong>{truncateAddress(address)}</strong>
            </div>
            {isConnected ? (
              <button className="secondary-button" onClick={() => disconnect()}>
                Disconnect
              </button>
            ) : (
              <button className="secondary-button" onClick={() => void connectWallet()} disabled={isConnecting}>
                <Wallet2 size={18} />
                {isConnecting ? "Connecting..." : "Connect Wallet"}
              </button>
            )}
          </div>

          <div className="wallet-row compact">
            <div>
              <p className="label">Wallet balance</p>
              <strong>{nativeBalance ? `${formatUsdc(nativeBalance.value)} USDC` : "--"}</strong>
            </div>
            <button className="ghost-inline" onClick={() => void requestArcNetwork()}>
              Add / Switch Arc
            </button>
          </div>

          <div className="contract-box">
            <label htmlFor="contract-address">Prediction contract address</label>
            <input
              id="contract-address"
              value={contractInput}
              onChange={(event) => setContractInput(event.target.value)}
              placeholder="0x..."
            />
            <button className="secondary-button full-width" onClick={saveContractAddress}>
              Track Contract
            </button>
            {validContractAddress ? (
              <a
                className="contract-link"
                href={`${arcTestnet.blockExplorers.default.url}/address/${validContractAddress}`}
                target="_blank"
                rel="noreferrer"
              >
                View contract on ArcScan
                <ArrowUpRight size={16} />
              </a>
            ) : null}
          </div>
        </div>
      </section>

      <section className="stats-grid">
        <article className="card stat-card">
          <Layers3 size={18} />
          <div>
            <p>Total markets</p>
            <strong>{markets.length}</strong>
          </div>
        </article>
        <article className="card stat-card">
          <Activity size={18} />
          <div>
            <p>Open markets</p>
            <strong>{openMarkets}</strong>
          </div>
        </article>
        <article className="card stat-card">
          <BadgeDollarSign size={18} />
          <div>
            <p>Total volume</p>
            <strong>{formatUsdc(predictedVolume)} USDC</strong>
          </div>
        </article>
        <article className="card stat-card">
          <Clock3 size={18} />
          <div>
            <p>Status</p>
            <strong>{isLoadingMarkets ? "Refreshing..." : "Live"}</strong>
          </div>
        </article>
      </section>

      <section className="workspace-grid">
        <article className="card form-card">
          <div className="panel-header">
            <h2>Create a New Market</h2>
            <PlusCircle size={18} />
          </div>

          <div className="field-group">
            <label htmlFor="question">Question</label>
            <textarea
              id="question"
              rows={4}
              value={createForm.question}
              onChange={(event) =>
                setCreateForm((current) => ({ ...current, question: event.target.value }))
              }
              placeholder="Will Arc process more than 1M USDC in market volume before Friday?"
            />
          </div>

          <div className="dual-fields">
            <div className="field-group">
              <label htmlFor="category">Category</label>
              <input
                id="category"
                value={createForm.category}
                onChange={(event) =>
                  setCreateForm((current) => ({ ...current, category: event.target.value }))
                }
                placeholder="Macro, Fees, Growth..."
              />
            </div>
            <div className="field-group">
              <label htmlFor="closesAt">Close time</label>
              <input
                id="closesAt"
                type="datetime-local"
                value={createForm.closesAt}
                onChange={(event) =>
                  setCreateForm((current) => ({ ...current, closesAt: event.target.value }))
                }
              />
            </div>
          </div>

          <button
            className="primary-button full-width"
            onClick={createMarket}
            disabled={creating || !validContractAddress || !chainReady || !isConnected}
          >
            {creating ? "Creating..." : "Launch Market on Arc"}
          </button>
        </article>

        <article className="card api-card">
          <div className="panel-header">
            <h2>Prediction Market API</h2>
          </div>

          <p>Optional backend integration for markets, user login, and bet management.</p>

          <div className="field-group">
            <label htmlFor="api-base-url">Backend API URL</label>
            <input
              id="api-base-url"
              value={apiUrl}
              onChange={(event) => setApiUrl(event.target.value)}
              placeholder="http://localhost:3000"
            />
          </div>

          <div className="field-group">
            <label htmlFor="api-email">Email</label>
            <input
              id="api-email"
              type="email"
              value={apiEmail}
              onChange={(event) => setApiEmail(event.target.value)}
              placeholder="you@example.com"
            />
          </div>

          {apiIsRegister && (
            <div className="field-group">
              <label htmlFor="api-username">Username</label>
              <input
                id="api-username"
                value={apiUsername}
                onChange={(event) => setApiUsername(event.target.value)}
                placeholder="Choose a username"
              />
            </div>
          )}

          <div className="field-group">
            <label htmlFor="api-password">Password</label>
            <input
              id="api-password"
              type="password"
              value={apiPassword}
              onChange={(event) => setApiPassword(event.target.value)}
              placeholder="Password"
            />
          </div>

          <div className="vote-actions">
            <button
              className="primary-button"
              onClick={handleApiAuth}
              disabled={apiLoading || !apiEmail || !apiPassword || (apiIsRegister && !apiUsername)}
            >
              {apiLoading ? "Working..." : apiIsRegister ? "Register / Login" : "Login"}
            </button>
            <button
              className="secondary-button"
              type="button"
              onClick={() => setApiIsRegister((current) => !current)}
            >
              {apiIsRegister ? "Switch to Login" : "Switch to Register"}
            </button>
          </div>

          {apiUser ? (
            <div className="status-banner">
              Connected as <strong>{apiUser.username}</strong> • <button className="ghost-inline" onClick={logoutApi}>Logout</button>
            </div>
          ) : null}

          <div className="vote-actions" style={{ marginTop: "1rem" }}>
            <button className="secondary-button" onClick={loadApiMarkets} disabled={apiLoading}>
              Load API Markets
            </button>
          </div>

          <div className="status-banner">{apiStatusMessage}</div>

          <div className="api-summary">
            <p>Backend market count: {apiMarkets.length}</p>
            {apiMarkets.length > 0 ? (
              <ul>
                {apiMarkets.slice(0, 3).map((market) => (
                  <li key={market.id}>{market.title} ({market.status})</li>
                ))}
              </ul>
            ) : null}
          </div>
        </article>

        <article className="card api-data-card">
          <div className="panel-header">
            <h2>Live API Preview Data</h2>
          </div>

          <p>Live preview data from the API backend. This includes crypto prices, sports fixtures and entertainment data.</p>

          <div className="vote-actions" style={{ marginTop: "1rem" }}>
            <button className="secondary-button" onClick={loadApiPreviewData} disabled={apiDataLoading}>
              {apiDataLoading ? "Refreshing..." : "Refresh Live Data"}
            </button>
          </div>

          <div className="status-banner">{apiDataStatus}</div>

          <div className="api-preview-grid">
            <section className="preview-panel">
              <h3>Crypto</h3>
              {cryptoData.length === 0 ? (
                <p>No crypto data available.</p>
              ) : (
                <ul>
                  {cryptoData.slice(0, 3).map((item, index) => (
                    <li key={index}>
                      <strong>{(item as any).crypto}</strong>: ${((item as any).priceUsd ?? 0).toLocaleString()} / 24h {((item as any).priceChange24h ?? 0).toFixed(2)}%
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="preview-panel">
              <h3>Sports</h3>
              {sportsData.length === 0 ? (
                <p>No sports data available.</p>
              ) : (
                <ul>
                  {sportsData.slice(0, 3).map((item, index) => (
                    <li key={index}>
                      <strong>{(item as any).home}</strong> vs <strong>{(item as any).away}</strong> — {(item as any).status}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="preview-panel">
              <h3>Entertainment</h3>
              {entertainmentData.length === 0 ? (
                <p>No entertainment data available.</p>
              ) : (
                <ul>
                  {entertainmentData.slice(0, 3).map((item, index) => (
                    <li key={index}>
                      <strong>{(item as any).title}</strong> — {((item as any).releaseDate || "TBA")}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </article>

        <article className="card notes-card">
          <div className="panel-header">
            <h2>Arc Notes</h2>
            <Gavel size={18} />
          </div>
          <ul>
            <li>Arc testnet chain ID: <code>5042002</code></li>
            <li>RPC: <code>https://rpc.testnet.arc.network</code></li>
            <li>Gas is paid in native USDC with 18 decimals.</li>
            <li>The market creator resolves the outcome after the deadline.</li>
            <li>If the winning side had no liquidity, the market flips to refund mode automatically.</li>
          </ul>
          <div className="status-banner">{statusMessage}</div>
        </article>
      </section>

      <section className="api-live-section">
        <div className="section-header">
          <h2>Live API Market Feed</h2>
          <p>Real-time crypto, sports, and entertainment updates from the backend API.</p>
        </div>

        <div className="card api-preview-grid">
          <div className="preview-panel">
            <h3>Crypto</h3>
            {cryptoData.length === 0 ? (
              <p>No crypto feed loaded yet.</p>
            ) : (
              <ul>
                {cryptoData.slice(0, 3).map((item, index) => (
                  <li key={index}>
                    <strong>{(item as any).crypto}</strong>: ${((item as any).priceUsd ?? 0).toLocaleString()} • {((item as any).priceChange24h ?? 0).toFixed(2)}%
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="preview-panel">
            <h3>Sports</h3>
            {sportsData.length === 0 ? (
              <p>No sports feed loaded yet.</p>
            ) : (
              <ul>
                {sportsData.slice(0, 3).map((item, index) => (
                  <li key={index}>
                    <strong>{(item as any).home}</strong> vs <strong>{(item as any).away}</strong> — {(item as any).status}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="preview-panel">
            <h3>Entertainment</h3>
            {entertainmentData.length === 0 ? (
              <p>No entertainment feed loaded yet.</p>
            ) : (
              <ul>
                {entertainmentData.slice(0, 3).map((item, index) => (
                  <li key={index}>
                    <strong>{(item as any).title}</strong> — {(item as any).releaseDate || "TBA"}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      <section className="markets-section">
        <div className="section-header">
          <h2>Live Markets</h2>
          <p>Stake directly from your Arc wallet and track your claimable payout in real time.</p>
        </div>

        <div className="markets-grid">
          {markets.map((market) => {
            const position = positions[market.id];
            const yesProbability = marketProbability(market.totalYesStake, market.totalNoStake);
            const totalPool = market.totalYesStake + market.totalNoStake;
            const canResolve =
              address?.toLowerCase() === market.creator.toLowerCase() &&
              !market.resolved &&
              market.closesAt * 1000n <= BigInt(Date.now());

            return (
              <article className="card market-card" key={market.id}>
                <div className="market-topline">
                  <span className="market-category">{market.category || "General"}</span>
                  <span className={`status-chip ${market.resolved ? "resolved" : "open"}`}>
                    {market.resolved ? "Resolved" : formatCountdown(market.closesAt)}
                  </span>
                </div>

                <h3>{market.question}</h3>
                <p className="market-meta">
                  Creator {truncateAddress(market.creator)} • Closes {formatTimestamp(market.closesAt)}
                </p>

                <div className="probability-bar">
                  <div className="probability-yes" style={{ width: `${yesProbability}%` }} />
                </div>

                <div className="probability-grid">
                  <div>
                    <span>YES</span>
                    <strong>{yesProbability.toFixed(2)}%</strong>
                    <small>{formatUsdc(market.totalYesStake)} USDC</small>
                  </div>
                  <div>
                    <span>NO</span>
                    <strong>{(100 - yesProbability).toFixed(2)}%</strong>
                    <small>{formatUsdc(market.totalNoStake)} USDC</small>
                  </div>
                  <div>
                    <span>Total pool</span>
                    <strong>{formatUsdc(totalPool)} USDC</strong>
                    <small>{market.resolved ? `Resolved ${formatTimestamp(market.resolvedAt)}` : "Awaiting outcome"}</small>
                  </div>
                </div>

                <div className="stake-box">
                  <label htmlFor={`stake-${market.id}`}>Stake amount (native USDC)</label>
                  <input
                    id={`stake-${market.id}`}
                    inputMode="decimal"
                    placeholder="1.25"
                    value={stakeInputs[market.id] ?? ""}
                    onChange={(event) =>
                      setStakeInputs((current) => ({ ...current, [market.id]: event.target.value }))
                    }
                  />

                  <div className="vote-actions">
                    <button
                      className="success-button"
                      disabled={
                        market.resolved ||
                        !chainReady ||
                        !isConnected ||
                        activeMarketAction === `stake-${market.id}`
                      }
                      onClick={() => void placePrediction(market.id, true)}
                    >
                      Back YES
                    </button>
                    <button
                      className="danger-button"
                      disabled={
                        market.resolved ||
                        !chainReady ||
                        !isConnected ||
                        activeMarketAction === `stake-${market.id}`
                      }
                      onClick={() => void placePrediction(market.id, false)}
                    >
                      Back NO
                    </button>
                  </div>
                </div>

                <div className="position-panel">
                  <p>Your position</p>
                  <div className="position-grid">
                    <div>
                      <span>YES stake</span>
                      <strong>{formatUsdc(position?.yesStake)} USDC</strong>
                    </div>
                    <div>
                      <span>NO stake</span>
                      <strong>{formatUsdc(position?.noStake)} USDC</strong>
                    </div>
                    <div>
                      <span>Claimable</span>
                      <strong>{formatUsdc(position?.claimablePayout)} USDC</strong>
                    </div>
                  </div>
                </div>

                {canResolve ? (
                  <div className="vote-actions">
                    <button
                      className="secondary-button"
                      disabled={activeMarketAction === `resolve-${market.id}`}
                      onClick={() => void resolveMarket(market.id, true)}
                    >
                      Resolve YES
                    </button>
                    <button
                      className="secondary-button"
                      disabled={activeMarketAction === `resolve-${market.id}`}
                      onClick={() => void resolveMarket(market.id, false)}
                    >
                      Resolve NO
                    </button>
                  </div>
                ) : null}

                {market.resolved && (position?.claimablePayout ?? 0n) > 0n ? (
                  <button
                    className="primary-button full-width"
                    disabled={activeMarketAction === `claim-${market.id}`}
                    onClick={() => void claimRewards(market.id)}
                  >
                    Claim {formatUsdc(position?.claimablePayout)} USDC
                  </button>
                ) : null}

                {market.refundOnly ? (
                  <p className="market-footnote">Refund mode: the winning side had zero liquidity, so stakers can withdraw their original stake.</p>
                ) : null}
              </article>
            );
          })}

          {markets.length === 0 ? (
            <article className="card empty-state">
              <h3>No markets loaded yet</h3>
              <p>
                Deploy the contract from your wallet or paste an existing Arc testnet contract
                address to start trading predictions.
              </p>
            </article>
          ) : null}
        </div>
      </section>

      <section className="prediction-market-section">
        <div className="section-header">
          <h2>External Prediction Markets</h2>
          <p>Trade on external prediction markets with real-time data and live pricing.</p>
        </div>

        <div className="category-filter-container">
          <CategoryFilter selected={selectedCategory} onChange={setSelectedCategory} />
        </div>

        <MarketList category={selectedCategory} />
      </section>
    </main>
  );
}
