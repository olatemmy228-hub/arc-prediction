/**
 * React Components for Prediction Market Trading Platform
 * Includes: MarketList, MarketDetail, TradingPanel, RealTimeUpdates
 */

import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';

// ============================================================
// MARKET LIST COMPONENT
// ============================================================

interface Market {
  id: string;
  source: string;
  title: string;
  description: string;
  category: string;
  status: string;
  yes_price: number;
  no_price: number;
  volume: number;
  liquidity: number;
  endDate: string;
}

interface MarketListProps {
  category?: string;
  searchQuery?: string;
}

export const MarketList: React.FC<MarketListProps> = ({ category = 'all', searchQuery = '' }) => {
  const [markets, setMarkets] = useState<Market[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedMarket, setSelectedMarket] = useState<Market | null>(null);

  const fetchMarkets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = {
        category: category !== 'all' ? category : undefined,
        query: searchQuery,
        limit: 50,
      };

      const response = await axios.get(`${import.meta.env.VITE_PREDICTION_MARKET_API_URL}/api/markets`, {
        params: Object.fromEntries(Object.entries(params).filter(([_, v]) => v !== undefined)),
      });

      const marketData = response.data?.markets;
      if (Array.isArray(marketData)) {
        setMarkets(marketData);
      } else {
        setError('Failed to fetch markets');
      }
    } catch (err) {
      setError((err as Error).message);
      console.error('Error fetching markets:', err);
    } finally {
      setLoading(false);
    }
  }, [category, searchQuery]);

  useEffect(() => {
    fetchMarkets();
    const interval = setInterval(fetchMarkets, 30000); // Refresh every 30 seconds
    return () => clearInterval(interval);
  }, [fetchMarkets]);

  if (loading) {
    return (
      <div style={styles.container}>
        <div style={styles.loader}>Loading markets...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div style={styles.container}>
        <div style={styles.error}>Error: {error}</div>
        <button style={styles.button} onClick={fetchMarkets}>
          Retry
        </button>
      </div>
    );
  }

  return (
    <div style={styles.container}>
      <h1 style={styles.title}>🎯 Prediction Markets</h1>
      <div style={styles.statsBar}>
        <span>Total Markets: {markets.length}</span>
        <span>Categories: {[...new Set(markets.map(m => m.category))].length}</span>
      </div>

      <div style={styles.marketGrid}>
        {markets.map((market) => (
          <MarketCard
            key={`${market.source}_${market.id}`}
            market={market}
            onSelect={setSelectedMarket}
            isSelected={selectedMarket?.id === market.id && selectedMarket?.source === market.source}
          />
        ))}
      </div>

      {selectedMarket && (
        <MarketDetail market={selectedMarket} onClose={() => setSelectedMarket(null)} />
      )}
    </div>
  );
};

// ============================================================
// MARKET CARD COMPONENT
// ============================================================

interface MarketCardProps {
  market: Market;
  onSelect: (market: Market) => void;
  isSelected: boolean;
}

const MarketCard: React.FC<MarketCardProps> = ({ market, onSelect, isSelected }) => {
  const getSourceColor = (source: string) => {
    const colors: Record<string, string> = {
      polymarket: '#00d4ff',
      kalshi: '#ff6b6b',
      opinion: '#ffd700',
      limitless: '#51cf66',
      prediction_hunt: '#9775fa',
    };
    return colors[source] || '#666';
  };

  const categoryEmoji: Record<string, string> = {
    sports: '🏆',
    crypto: '₿',
    politics: '🗳️',
    macro: '📊',
    entertainment: '🎬',
    weather: '⛅',
    other: '📌',
  };

  return (
    <div
      style={{
        ...styles.card,
        ...(isSelected ? styles.cardSelected : {}),
        borderLeft: `4px solid ${getSourceColor(market.source)}`,
      }}
      onClick={() => onSelect(market)}
    >
      <div style={styles.cardHeader}>
        <span style={styles.categoryEmoji}>{categoryEmoji[market.category] || '📌'}</span>
        <span style={styles.source}>{market.source.toUpperCase()}</span>
      </div>

      <h3 style={styles.cardTitle}>{market.title}</h3>

      <div style={styles.odds}>
        <div style={styles.oddItem}>
          <span style={styles.oddLabel}>YES</span>
          <span style={{ ...styles.oddPrice, color: '#51cf66' }}>
            {(market.yes_price * 100).toFixed(0)}¢
          </span>
        </div>
        <div style={styles.oddItem}>
          <span style={styles.oddLabel}>NO</span>
          <span style={{ ...styles.oddPrice, color: '#ff6b6b' }}>
            {(market.no_price * 100).toFixed(0)}¢
          </span>
        </div>
      </div>

      <div style={styles.stats}>
        <div>
          <span style={styles.statLabel}>24h Volume</span>
          <span style={styles.statValue}>${(market.volume / 1000000).toFixed(2)}M</span>
        </div>
        <div>
          <span style={styles.statLabel}>Liquidity</span>
          <span style={styles.statValue}>${(market.liquidity / 1000000).toFixed(2)}M</span>
        </div>
      </div>

      <span style={styles.status}>{market.status}</span>
    </div>
  );
};

// ============================================================
// MARKET DETAIL & TRADING PANEL
// ============================================================

interface MarketDetailProps {
  market: Market;
  onClose: () => void;
}

const MarketDetail: React.FC<MarketDetailProps> = ({ market, onClose }) => {
  const [amount, setAmount] = useState('10');
  const [side, setSide] = useState('YES');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ type: string; message: string } | null>(null);

  const handlePlaceOrder = async () => {
    setLoading(true);
    setResult(null);

    try {
      const response = await axios.post(`${import.meta.env.VITE_PREDICTION_MARKET_API_URL}/api/orders`, {
        marketId: market.id,
        side: side,
        amount: parseFloat(amount),
        source: market.source,
        walletAddress: 'user_wallet_address', // Replace with actual wallet
      });

      if (response.data.success) {
        setResult({
          type: 'success',
          message: `Order placed! Order ID: ${response.data.order.orderId}`,
        });
        setAmount('10');
      } else {
        setResult({
          type: 'error',
          message: response.data.error,
        });
      }
    } catch (err) {
      setResult({
        type: 'error',
        message: (err as Error).message,
      });
    } finally {
      setLoading(false);
    }
  };

  const estimatedPayout = side === 'YES' 
    ? (parseFloat(amount) / market.yes_price).toFixed(2)
    : (parseFloat(amount) / market.no_price).toFixed(2);

  return (
    <div style={styles.modal}>
      <div style={styles.modalOverlay} onClick={onClose} />
      <div style={styles.modalContent}>
        <button style={styles.closeButton} onClick={onClose}>✕</button>

        <h2 style={styles.detailTitle}>{market.title}</h2>
        <p style={styles.detailDescription}>{market.description}</p>

        <div style={styles.detailStats}>
          <StatItem label="Source" value={market.source.toUpperCase()} />
          <StatItem label="Category" value={market.category} />
          <StatItem label="Status" value={market.status} />
          <StatItem label="Ends" value={new Date(market.endDate).toLocaleDateString()} />
        </div>

        <div style={styles.tradingSection}>
          <h3>Place Trade</h3>

          <div style={styles.sideButtons}>
            <button
              style={{
                ...styles.sideButton,
                ...(side === 'YES' ? styles.sideButtonActive : {}),
                backgroundColor: side === 'YES' ? '#51cf66' : '#f0f0f0',
                color: side === 'YES' ? 'white' : 'black',
              }}
              onClick={() => setSide('YES')}
            >
              YES @ {(market.yes_price * 100).toFixed(0)}¢
            </button>
            <button
              style={{
                ...styles.sideButton,
                ...(side === 'NO' ? styles.sideButtonActive : {}),
                backgroundColor: side === 'NO' ? '#ff6b6b' : '#f0f0f0',
                color: side === 'NO' ? 'white' : 'black',
              }}
              onClick={() => setSide('NO')}
            >
              NO @ {(market.no_price * 100).toFixed(0)}¢
            </button>
          </div>

          <div style={styles.inputGroup}>
            <label>Investment Amount ($)</label>
            <input
              type="number"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              min="1"
              step="0.01"
              style={styles.input}
              disabled={loading}
            />
          </div>

          <div style={styles.estimate}>
            <span>Estimated Payout:</span>
            <span style={styles.estimateValue}>
              ${estimatedPayout} shares
            </span>
          </div>

          <button
            style={{
              ...styles.tradeButton,
              opacity: loading ? 0.6 : 1,
            }}
            onClick={handlePlaceOrder}
            disabled={loading}
          >
            {loading ? 'Processing...' : 'Place Order'}
          </button>

          {result && (
            <div
              style={{
                ...styles.result,
                backgroundColor: result.type === 'success' ? '#d4edda' : '#f8d7da',
                color: result.type === 'success' ? '#155724' : '#721c24',
              }}
            >
              {result.message}
            </div>
          )}
        </div>

        <div style={styles.disclaimer}>
          ⚠️ Prediction markets involve substantial risk. Only trade what you can afford to lose.
        </div>
      </div>
    </div>
  );
};

// ============================================================
// REAL-TIME PRICE UPDATES WITH WEBSOCKET
// ============================================================

interface RealtimePriceTrackerProps {
  marketId: string;
}

export const RealtimePriceTracker: React.FC<RealtimePriceTrackerProps> = ({ marketId }) => {
  const [prices, setPrices] = useState({ yes_price: 0, no_price: 0 });
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const ws = new WebSocket(`${import.meta.env.VITE_PREDICTION_MARKET_API_URL?.replace('http', 'ws')}`);

    ws.onopen = () => {
      setConnected(true);
      ws.send(JSON.stringify({
        type: 'subscribe',
        marketId: marketId,
      }));
    };

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.type === 'market_update') {
        setPrices(data.update);
      }
    };

    ws.onclose = () => {
      setConnected(false);
    };

    return () => {
      ws.send(JSON.stringify({
        type: 'unsubscribe',
        marketId: marketId,
      }));
      ws.close();
    };
  }, [marketId]);

  return (
    <div style={styles.tracker}>
      <div style={{...styles.indicator, backgroundColor: connected ? '#51cf66' : '#ff6b6b'}} />
      <span>{connected ? 'Connected' : 'Disconnected'}</span>
      <div style={styles.prices}>
        <span>YES: {(prices.yes_price * 100).toFixed(0)}¢</span>
        <span>NO: {(prices.no_price * 100).toFixed(0)}¢</span>
      </div>
    </div>
  );
};

// ============================================================
// CATEGORY FILTER
// ============================================================

interface CategoryFilterProps {
  selected: string;
  onChange: (category: string) => void;
}

export const CategoryFilter: React.FC<CategoryFilterProps> = ({ selected, onChange }) => {
  const categories = [
    { id: 'all', label: '📊 All Markets' },
    { id: 'sports', label: '🏆 Sports' },
    { id: 'crypto', label: '₿ Crypto' },
    { id: 'politics', label: '🗳️ Politics' },
    { id: 'macro', label: '📈 Macro' },
    { id: 'entertainment', label: '🎬 Entertainment' },
  ];

  return (
    <div style={styles.filterContainer}>
      {categories.map((cat) => (
        <button
          key={cat.id}
          style={{
            ...styles.filterButton,
            ...(selected === cat.id ? styles.filterButtonActive : {}),
          }}
          onClick={() => onChange(cat.id)}
        >
          {cat.label}
        </button>
      ))}
    </div>
  );
};

// ============================================================
// HELPER COMPONENTS
// ============================================================

interface StatItemProps {
  label: string;
  value: string;
}

const StatItem: React.FC<StatItemProps> = ({ label, value }) => (
  <div style={styles.statItem}>
    <span style={styles.statLabel}>{label}</span>
    <span style={styles.statValueLarge}>{value}</span>
  </div>
);

// ============================================================
// STYLES
// ============================================================

const styles = {
  container: {
    maxWidth: '1400px',
    margin: '0 auto',
    padding: '20px',
    fontFamily: '"Segoe UI", Tahoma, Geneva, Verdana, sans-serif',
    backgroundColor: '#f5f5f5',
    minHeight: '100vh',
  },
  title: {
    fontSize: '2.5rem',
    fontWeight: 'bold',
    marginBottom: '20px',
    color: '#1a1a1a',
  },
  statsBar: {
    display: 'flex',
    gap: '30px',
    padding: '15px 20px',
    backgroundColor: 'white',
    borderRadius: '8px',
    marginBottom: '20px',
    boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
    fontSize: '0.95rem',
    color: '#555',
  },
  marketGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
    gap: '16px',
    marginBottom: '20px',
  },
  card: {
    backgroundColor: 'white',
    borderRadius: '8px',
    padding: '16px',
    cursor: 'pointer',
    transition: 'all 0.3s ease',
    boxShadow: '0 2px 8px rgba(0,0,0,0.1)',
    '&:hover': {
      transform: 'translateY(-4px)',
      boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
    },
  },
  cardSelected: {
    boxShadow: '0 4px 16px rgba(0,0,0,0.2)',
    backgroundColor: '#f9f9ff',
  },
  cardHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '10px',
  },
  categoryEmoji: {
    fontSize: '1.5rem',
  },
  source: {
    fontSize: '0.75rem',
    fontWeight: 'bold',
    padding: '4px 8px',
    backgroundColor: '#f0f0f0',
    borderRadius: '4px',
  },
  cardTitle: {
    fontSize: '1rem',
    fontWeight: '600',
    marginBottom: '12px',
    color: '#1a1a1a',
    lineHeight: '1.3',
  },
  odds: {
    display: 'flex',
    gap: '12px',
    marginBottom: '12px',
  },
  oddItem: {
    flex: 1,
    padding: '8px',
    backgroundColor: '#f5f5f5',
    borderRadius: '6px',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
  },
  oddLabel: {
    fontSize: '0.75rem',
    color: '#666',
    textTransform: 'uppercase',
  },
  oddPrice: {
    fontSize: '1.2rem',
    fontWeight: 'bold',
    marginTop: '4px',
  },
  stats: {
    display: 'flex',
    gap: '12px',
    marginBottom: '8px',
    paddingBottom: '8px',
    borderBottom: '1px solid #eee',
  },
  statLabel: {
    display: 'block',
    fontSize: '0.75rem',
    color: '#999',
    textTransform: 'uppercase',
    marginBottom: '2px',
  },
  statValue: {
    display: 'block',
    fontSize: '0.95rem',
    fontWeight: '600',
    color: '#1a1a1a',
  },
  status: {
    display: 'inline-block',
    fontSize: '0.75rem',
    padding: '4px 8px',
    backgroundColor: '#e6f7ff',
    color: '#0066cc',
    borderRadius: '4px',
    textTransform: 'capitalize',
  },
  modal: {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1000,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  modalContent: {
    position: 'relative',
    backgroundColor: 'white',
    borderRadius: '12px',
    padding: '30px',
    maxWidth: '500px',
    width: '90%',
    maxHeight: '90vh',
    overflowY: 'auto',
    boxShadow: '0 10px 40px rgba(0,0,0,0.3)',
  },
  closeButton: {
    position: 'absolute',
    top: '10px',
    right: '10px',
    border: 'none',
    background: 'none',
    fontSize: '24px',
    cursor: 'pointer',
    color: '#999',
  },
  detailTitle: {
    fontSize: '1.5rem',
    fontWeight: 'bold',
    marginBottom: '10px',
    color: '#1a1a1a',
  },
  detailDescription: {
    color: '#666',
    marginBottom: '20px',
    lineHeight: '1.5',
  },
  detailStats: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '12px',
    marginBottom: '20px',
    padding: '12px',
    backgroundColor: '#f5f5f5',
    borderRadius: '6px',
  },
  statItem: {
    display: 'flex',
    flexDirection: 'column',
  },
  statValueLarge: {
    fontSize: '1.1rem',
    fontWeight: 'bold',
    color: '#1a1a1a',
  },
  tradingSection: {
    marginTop: '20px',
  },
  sideButtons: {
    display: 'flex',
    gap: '10px',
    marginBottom: '20px',
  },
  sideButton: {
    flex: 1,
    padding: '12px',
    border: 'none',
    borderRadius: '6px',
    fontSize: '1rem',
    fontWeight: 'bold',
    cursor: 'pointer',
    transition: 'all 0.3s ease',
  },
  sideButtonActive: {
    transform: 'scale(1.05)',
  },
  inputGroup: {
    marginBottom: '15px',
  },
  input: {
    width: '100%',
    padding: '10px',
    border: '1px solid #ddd',
    borderRadius: '4px',
    fontSize: '1rem',
  },
  estimate: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '15px',
    padding: '10px',
    backgroundColor: '#f9f9f9',
    borderRadius: '4px',
  },
  estimateValue: {
    fontWeight: 'bold',
    color: '#51cf66',
  },
  tradeButton: {
    width: '100%',
    padding: '12px',
    backgroundColor: '#007bff',
    color: 'white',
    border: 'none',
    borderRadius: '6px',
    fontSize: '1rem',
    fontWeight: 'bold',
    cursor: 'pointer',
    transition: 'background-color 0.3s ease',
  },
  result: {
    marginTop: '15px',
    padding: '10px',
    borderRadius: '4px',
    fontWeight: 'bold',
  },
  disclaimer: {
    marginTop: '20px',
    padding: '10px',
    backgroundColor: '#fff3cd',
    color: '#856404',
    borderRadius: '4px',
    fontSize: '0.9rem',
  },
  loader: {
    textAlign: 'center' as const,
    padding: '50px',
    fontSize: '1.2rem',
    color: '#666',
  },
  error: {
    textAlign: 'center' as const,
    padding: '20px',
    color: '#dc3545',
    backgroundColor: '#f8d7da',
    borderRadius: '4px',
    marginBottom: '20px',
  },
  button: {
    padding: '10px 20px',
    backgroundColor: '#007bff',
    color: 'white',
    border: 'none',
    borderRadius: '4px',
    cursor: 'pointer',
    fontSize: '1rem',
  },
  tracker: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '10px',
    backgroundColor: 'white',
    borderRadius: '8px',
    boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
  },
  indicator: {
    width: '10px',
    height: '10px',
    borderRadius: '50%',
  },
  prices: {
    display: 'flex',
    gap: '15px',
    fontWeight: 'bold',
  },
  filterContainer: {
    display: 'flex',
    gap: '10px',
    marginBottom: '20px',
    flexWrap: 'wrap' as const,
  },
  filterButton: {
    padding: '8px 16px',
    border: '1px solid #ddd',
    backgroundColor: 'white',
    borderRadius: '20px',
    cursor: 'pointer',
    fontSize: '0.9rem',
    transition: 'all 0.3s ease',
  },
  filterButtonActive: {
    backgroundColor: '#007bff',
    color: 'white',
    borderColor: '#007bff',
  },
};