const express = require("express");
const cors = require("cors");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const axios = require("axios");
const WebSocket = require("ws");
const app = express();

// Create HTTP server for WebSocket support
const http = require("http");
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// Middleware
app.use(cors());
app.use(express.json());

// Configuration
const JWT_SECRET = process.env.JWT_SECRET || "your-secret-key-change-in-production";
const PORT = process.env.PORT || 3011;

// =====================
// IN-MEMORY DATA STORE (Use Database in Production)
// =====================
let users = new Map();
let markets = new Map();
let bets = new Map();
let userBalances = new Map();
let marketId = 1;
let betId = 1;

// =====================
// TYPES & CONSTANTS
// =====================
const MARKET_CATEGORIES = {
  SPORTS: "sports",
  WEATHER: "weather",
  ENTERTAINMENT: "entertainment",
  CRYPTO: "crypto",
  LIVE_UPDATES: "live_updates",
};

const MARKET_STATUS = {
  ACTIVE: "active",
  CLOSED: "closed",
  RESOLVED: "resolved",
  CANCELLED: "cancelled",
};

const BET_STATUS = {
  PENDING: "pending",
  WON: "won",
  LOST: "lost",
  CANCELLED: "cancelled",
};

function seedSampleMarkets() {
  const sampleMarkets = [
    {
      title: "Will the Lakers beat the Celtics in the next game?",
      description: "A sports market on the next Lakers vs Celtics matchup.",
      category: MARKET_CATEGORIES.SPORTS,
      options: ["Lakers win", "Celtics win"],
      resolutionDate: new Date(Date.now() + 48 * 60 * 60 * 1000),
    },
    {
      title: "Will Bitcoin exceed $75K by the end of the week?",
      description: "A crypto market based on Bitcoin price action.",
      category: MARKET_CATEGORIES.CRYPTO,
      options: ["Yes", "No"],
      resolutionDate: new Date(Date.now() + 72 * 60 * 60 * 1000),
    },
    {
      title: "Will the next blockbuster movie open above $100M?",
      description: "An entertainment market on the next major movie release.",
      category: MARKET_CATEGORIES.ENTERTAINMENT,
      options: ["Above $100M", "Below $100M"],
      resolutionDate: new Date(Date.now() + 96 * 60 * 60 * 1000),
    },
  ];

  sampleMarkets.forEach((payload) => {
    const market = {
      id: `market_${marketId++}`,
      title: payload.title,
      description: payload.description,
      category: payload.category,
      status: MARKET_STATUS.ACTIVE,
      options: payload.options.map((opt) => ({
        id: `opt_${Date.now()}_${Math.random()}`,
        name: opt,
        odds: 1.0,
        totalBets: 0,
        totalStaked: 0,
      })),
      resolutionDate: payload.resolutionDate,
      externalDataSource: null,
      resolvedOption: null,
      createdAt: new Date(),
      createdBy: "system",
      totalVolume: 0,
    };

    markets.set(market.id, market);
  });
}

seedSampleMarkets();

// =====================
// AUTHENTICATION ROUTES
// =====================

// Register
app.post("/api/auth/register", async (req, res) => {
  try {
    const { email, password, username } = req.body;

    if (!email || !password || !username) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    if (Array.from(users.values()).some((u) => u.email === email)) {
      return res.status(400).json({ error: "Email already registered" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const userId = `user_${Date.now()}`;

    const user = {
      id: userId,
      email,
      username,
      password: hashedPassword,
      createdAt: new Date(),
      verified: false,
    };

    users.set(userId, user);
    userBalances.set(userId, { balance: 1000, reservedBets: 0 });

    const token = jwt.sign({ id: userId, email }, JWT_SECRET, { expiresIn: "7d" });

    res.json({
      message: "User registered successfully",
      token,
      user: { id: user.id, email: user.email, username: user.username },
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Login
app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    const user = Array.from(users.values()).find((u) => u.email === email);
    if (!user) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: "7d" });

    res.json({
      message: "Logged in successfully",
      token,
      user: { id: user.id, email: user.email, username: user.username },
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// =====================
// MIDDLEWARE: VERIFY TOKEN
// =====================
function verifyToken(req, res, next) {
  const token = req.headers.authorization?.split(" ")[1];

  if (!token) {
    return res.status(401).json({ error: "No token provided" });
  }

  jwt.verify(token, JWT_SECRET, (err, decoded) => {
    if (err) {
      return res.status(401).json({ error: "Invalid token" });
    }
    req.user = decoded;
    next();
  });
}

// =====================
// MARKET ROUTES
// =====================

// Get all markets (with filters)
app.get("/api/markets", (req, res) => {
  try {
    const { category, status } = req.query;
    let marketList = Array.from(markets.values());

    if (category) {
      marketList = marketList.filter((m) => m.category === category);
    }

    if (status) {
      marketList = marketList.filter((m) => m.status === status);
    }

    const sortedMarkets = marketList.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    res.json({
      total: sortedMarkets.length,
      markets: sortedMarkets,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get single market
app.get("/api/markets/:id", (req, res) => {
  try {
    const market = markets.get(req.params.id);

    if (!market) {
      return res.status(404).json({ error: "Market not found" });
    }

    res.json(market);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create market (admin)
app.post("/api/markets", verifyToken, async (req, res) => {
  try {
    const { title, description, category, options, resolutionDate, externalDataSource } = req.body;

    if (!title || !category || !options || options.length < 2) {
      return res.status(400).json({ error: "Invalid market data" });
    }

    const newMarket = {
      id: `market_${marketId++}`,
      title,
      description,
      category,
      status: MARKET_STATUS.ACTIVE,
      options: options.map((opt) => ({
        id: `opt_${Date.now()}_${Math.random()}`,
        name: opt,
        odds: 1.0,
        totalBets: 0,
        totalStaked: 0,
      })),
      resolutionDate: new Date(resolutionDate),
      externalDataSource,
      resolvedOption: null,
      createdAt: new Date(),
      createdBy: req.user.id,
      totalVolume: 0,
    };

    markets.set(newMarket.id, newMarket);

    res.status(201).json({
      message: "Market created",
      market: newMarket,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update market odds (real-time)
app.patch("/api/markets/:id/odds", verifyToken, async (req, res) => {
  try {
    const market = markets.get(req.params.id);

    if (!market) {
      return res.status(404).json({ error: "Market not found" });
    }

    const totalStaked = market.options.reduce((sum, opt) => sum + opt.totalStaked, 0);

    if (totalStaked > 0) {
      market.options.forEach((opt) => {
        opt.odds = totalStaked / (opt.totalStaked || 1);
      });
    }

    markets.set(market.id, market);

    res.json({
      message: "Odds updated",
      market: market,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Resolve market
app.post("/api/markets/:id/resolve", verifyToken, (req, res) => {
  try {
    const { winningOptionId } = req.body;
    const market = markets.get(req.params.id);

    if (!market) {
      return res.status(404).json({ error: "Market not found" });
    }

    const winningOption = market.options.find((opt) => opt.id === winningOptionId);
    if (!winningOption) {
      return res.status(400).json({ error: "Invalid winning option" });
    }

    market.status = MARKET_STATUS.RESOLVED;
    market.resolvedOption = winningOptionId;

    const marketBets = Array.from(bets.values()).filter((b) => b.marketId === market.id);

    marketBets.forEach((bet) => {
      if (bet.optionId === winningOptionId && bet.status === BET_STATUS.PENDING) {
        bet.status = BET_STATUS.WON;
        const winnings = bet.amount * market.options.find((o) => o.id === winningOptionId).odds;
        userBalances.get(bet.userId).balance += winnings;
      } else if (bet.status === BET_STATUS.PENDING) {
        bet.status = BET_STATUS.LOST;
      }
    });

    markets.set(market.id, market);

    res.json({
      message: "Market resolved",
      market: market,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// =====================
// BETTING ROUTES
// =====================

// Place a bet
app.post("/api/bets", verifyToken, (req, res) => {
  try {
    const { marketId, optionId, amount } = req.body;

    if (!marketId || !optionId || !amount || amount <= 0) {
      return res.status(400).json({ error: "Invalid bet data" });
    }

    const market = markets.get(marketId);
    if (!market) {
      return res.status(404).json({ error: "Market not found" });
    }

    if (market.status !== MARKET_STATUS.ACTIVE) {
      return res.status(400).json({ error: "Market is not active" });
    }

    const userBalance = userBalances.get(req.user.id);
    if (!userBalance || userBalance.balance < amount) {
      return res.status(400).json({ error: "Insufficient balance" });
    }

    const option = market.options.find((opt) => opt.id === optionId);
    if (!option) {
      return res.status(400).json({ error: "Invalid option" });
    }

    const newBet = {
      id: `bet_${betId++}`,
      userId: req.user.id,
      marketId,
      optionId,
      amount,
      odds: option.odds,
      potentialWinnings: amount * option.odds,
      status: BET_STATUS.PENDING,
      createdAt: new Date(),
    };

    userBalance.balance -= amount;
    userBalance.reservedBets += amount;

    option.totalBets += 1;
    option.totalStaked += amount;
    market.totalVolume += amount;

    bets.set(newBet.id, newBet);
    markets.set(market.id, market);

    res.status(201).json({
      message: "Bet placed successfully",
      bet: newBet,
      userBalance: userBalance.balance,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get user's bets
app.get("/api/users/me/bets", verifyToken, (req, res) => {
  try {
    const { status } = req.query;
    let userBets = Array.from(bets.values()).filter((b) => b.userId === req.user.id);

    if (status) {
      userBets = userBets.filter((b) => b.status === status);
    }

    const enrichedBets = userBets.map((bet) => {
      const market = markets.get(bet.marketId);
      const option = market?.options.find((o) => o.id === bet.optionId);
      return {
        ...bet,
        marketTitle: market?.title,
        optionName: option?.name,
        marketStatus: market?.status,
      };
    });

    res.json({
      total: enrichedBets.length,
      bets: enrichedBets,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Cancel a bet (if market still active)
app.post("/api/bets/:id/cancel", verifyToken, (req, res) => {
  try {
    const bet = bets.get(req.params.id);

    if (!bet) {
      return res.status(404).json({ error: "Bet not found" });
    }

    if (bet.userId !== req.user.id) {
      return res.status(403).json({ error: "Unauthorized" });
    }

    const market = markets.get(bet.marketId);
    if (market.status !== MARKET_STATUS.ACTIVE) {
      return res.status(400).json({ error: "Cannot cancel bet on inactive market" });
    }

    if (bet.status !== BET_STATUS.PENDING) {
      return res.status(400).json({ error: "Bet cannot be cancelled" });
    }

    const userBalance = userBalances.get(bet.userId);
    userBalance.balance += bet.amount;
    userBalance.reservedBets -= bet.amount;

    const option = market.options.find((o) => o.id === bet.optionId);
    option.totalBets -= 1;
    option.totalStaked -= bet.amount;
    market.totalVolume -= bet.amount;

    bet.status = BET_STATUS.CANCELLED;

    bets.set(bet.id, bet);
    markets.set(market.id, market);

    res.json({
      message: "Bet cancelled and refunded",
      userBalance: userBalance.balance,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// =====================
// USER ROUTES
// =====================

// Get user profile
app.get("/api/users/me", verifyToken, (req, res) => {
  try {
    const user = users.get(req.user.id);
    const balance = userBalances.get(req.user.id);

    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    res.json({
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        createdAt: user.createdAt,
      },
      balance: balance.balance,
      reservedInBets: balance.reservedBets,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get user balance
app.get("/api/users/me/balance", verifyToken, (req, res) => {
  try {
    const balance = userBalances.get(req.user.id);

    res.json({
      availableBalance: balance.balance,
      reservedInBets: balance.reservedBets,
      totalBalance: balance.balance + balance.reservedBets,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Deposit funds
app.post("/api/users/me/deposit", verifyToken, (req, res) => {
  try {
    const { amount } = req.body;

    if (!amount || amount <= 0) {
      return res.status(400).json({ error: "Invalid amount" });
    }

    const balance = userBalances.get(req.user.id);
    balance.balance += amount;

    userBalances.set(req.user.id, balance);

    res.json({
      message: "Deposit successful",
      newBalance: balance.balance,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Withdraw funds
app.post("/api/users/me/withdraw", verifyToken, (req, res) => {
  try {
    const { amount } = req.body;

    if (!amount || amount <= 0) {
      return res.status(400).json({ error: "Invalid amount" });
    }

    const balance = userBalances.get(req.user.id);

    if (balance.balance < amount) {
      return res.status(400).json({ error: "Insufficient available balance" });
    }

    balance.balance -= amount;
    userBalances.set(req.user.id, balance);

    res.json({
      message: "Withdrawal successful",
      newBalance: balance.balance,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// =====================
// DATA SOURCE ROUTES (External APIs)
// =====================

app.get("/api/data/sports", async (req, res) => {
  try {
    const response = await axios.get("https://api.api-football.com/v3/fixtures", {
      headers: { "x-apisports-key": process.env.SPORTS_API_KEY || "demo" },
      params: { live: "all", limit: 10 },
    });

    res.json({
      source: "api-football.com",
      data: response.data.response.map((fixture) => ({
        id: fixture.fixture.id,
        home: fixture.teams.home.name,
        away: fixture.teams.away.name,
        status: fixture.fixture.status.short,
        homeGoals: fixture.goals.home,
        awayGoals: fixture.goals.away,
        league: fixture.league.name,
        date: fixture.fixture.date,
      })),
    });
  } catch (error) {
    res.status(500).json({ error: "Failed to fetch sports data", details: error.message });
  }
});

app.get("/api/data/weather", async (req, res) => {
  try {
    const { city } = req.query;
    if (!city) {
      return res.status(400).json({ error: "City parameter required" });
    }

    const response = await axios.get(`https://api.weatherapi.com/v1/current.json`, {
      params: {
        key: process.env.WEATHER_API_KEY || "demo",
        q: city,
        aqi: "yes",
      },
    });

    res.json({
      source: "weatherapi.com",
      data: {
        city: response.data.location.name,
        temperature: response.data.current.temp_c,
        condition: response.data.current.condition.text,
        humidity: response.data.current.humidity,
        windKph: response.data.current.wind_kph,
        pressure: response.data.current.pressure_mb,
        uvIndex: response.data.current.uv,
        lastUpdate: response.data.current.last_updated,
      },
    });
  } catch (error) {
    res.status(500).json({ error: "Failed to fetch weather data", details: error.message });
  }
});

app.get("/api/data/entertainment", async (req, res) => {
  try {
    const { query } = req.query;
    if (!query) {
      return res.status(400).json({ error: "Query parameter required" });
    }

    const response = await axios.get(`https://api.themoviedb.org/3/search/movie`, {
      params: {
        api_key: process.env.TMDB_API_KEY || "demo",
        query: query,
        include_adult: false,
      },
    });

    res.json({
      source: "themoviedb.org",
      data: response.data.results.slice(0, 10).map((movie) => ({
        id: movie.id,
        title: movie.title,
        releaseDate: movie.release_date,
        rating: movie.vote_average,
        popularity: movie.popularity,
        overview: movie.overview,
      })),
    });
  } catch (error) {
    res.status(500).json({ error: "Failed to fetch entertainment data", details: error.message });
  }
});

app.get("/api/data/crypto", async (req, res) => {
  try {
    const { ids } = req.query;
    const cryptoIds = ids ? ids.split(",") : ["bitcoin", "ethereum", "cardano"];

    const response = await axios.get(`https://api.coingecko.com/api/v3/simple/price`, {
      params: {
        ids: cryptoIds.join(","),
        vs_currencies: "usd",
        include_market_cap: true,
        include_24hr_vol: true,
        include_price_change_percentage: true,
      },
    });

    res.json({
      source: "coingecko.com",
      data: Object.entries(response.data).map(([crypto, data]) => ({
        crypto,
        priceUsd: data.usd,
        marketCapUsd: data.usd_market_cap,
        volume24hUsd: data.usd_24h_vol,
        priceChange24h: data.usd_24h_change,
        lastUpdate: new Date(),
      })),
    });
  } catch (error) {
    res.status(500).json({ error: "Failed to fetch crypto data", details: error.message });
  }
});

app.get("/api/data/news", async (req, res) => {
  try {
    const { category, page } = req.query;
    const newsCategory = category || "general";

    const response = await axios.get(`https://newsapi.org/v2/top-headlines`, {
      params: {
        country: "us",
        category: newsCategory,
        apiKey: process.env.NEWS_API_KEY || "demo",
        page: page || 1,
        pageSize: 15,
      },
    });

    res.json({
      source: "newsapi.org",
      category: newsCategory,
      totalResults: response.data.totalResults,
      data: response.data.articles.map((article) => ({
        id: article.url,
        title: article.title,
        description: article.description,
        source: article.source.name,
        url: article.url,
        imageUrl: article.urlToImage,
        publishedAt: article.publishedAt,
        content: article.content,
      })),
    });
  } catch (error) {
    res.status(500).json({ error: "Failed to fetch news data", details: error.message });
  }
});

// =====================
// ORDER ROUTES (for external market integration)
// =====================

// Place an order (for external prediction markets)
app.post("/api/orders", verifyToken, (req, res) => {
  try {
    const { marketId, side, amount, source, walletAddress } = req.body;

    if (!marketId || !side || !amount || amount <= 0) {
      return res.status(400).json({ error: "Invalid order data" });
    }

    if (!['YES', 'NO'].includes(side.toUpperCase())) {
      return res.status(400).json({ error: "Invalid side. Must be YES or NO" });
    }

    const userBalance = userBalances.get(req.user.id);
    if (!userBalance || userBalance.balance < amount) {
      return res.status(400).json({ error: "Insufficient balance" });
    }

    // Create order record
    const orderId = `order_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const order = {
      orderId,
      userId: req.user.id,
      marketId,
      side: side.toUpperCase(),
      amount: parseFloat(amount),
      source: source || 'internal',
      walletAddress: walletAddress || req.user.id,
      status: 'pending',
      createdAt: new Date(),
      filledAt: null,
      transactionHash: null,
    };

    // Deduct from balance
    userBalance.balance -= amount;
    userBalances.set(req.user.id, userBalance);

    // Store order (in production, use database)
    if (!global.orders) global.orders = new Map();
    global.orders.set(orderId, order);

    // Simulate order processing (in production, integrate with actual market)
    setTimeout(() => {
      order.status = 'filled';
      order.filledAt = new Date();
      order.transactionHash = `0x${Math.random().toString(16).substr(2, 64)}`;
      global.orders.set(orderId, order);

      // Broadcast update via WebSocket
      broadcastMarketUpdate(marketId, {
        type: 'order_filled',
        orderId,
        side: order.side,
        amount: order.amount,
        timestamp: order.filledAt,
      });
    }, 2000); // Simulate 2 second processing time

    res.status(201).json({
      success: true,
      message: "Order placed successfully",
      order: {
        orderId: order.orderId,
        marketId: order.marketId,
        side: order.side,
        amount: order.amount,
        status: order.status,
        createdAt: order.createdAt,
      },
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get user's orders
app.get("/api/orders", verifyToken, (req, res) => {
  try {
    if (!global.orders) global.orders = new Map();

    const userOrders = Array.from(global.orders.values())
      .filter(order => order.userId === req.user.id)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    res.json({
      success: true,
      orders: userOrders,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// =====================
// WEBSOCKET HANDLING
// =====================

const clients = new Map();

function broadcastMarketUpdate(marketId, update) {
  const message = JSON.stringify({
    type: 'market_update',
    marketId,
    update,
    timestamp: new Date(),
  });

  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  });
}

wss.on('connection', (ws) => {
  const clientId = `client_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  clients.set(clientId, ws);

  console.log(`WebSocket client connected: ${clientId}`);

  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message.toString());

      if (data.type === 'subscribe' && data.marketId) {
        // Send initial market data
        const market = markets.get(data.marketId);
        if (market) {
          ws.send(JSON.stringify({
            type: 'market_data',
            marketId: data.marketId,
            data: {
              yes_price: market.options[0]?.odds ? 1 / market.options[0].odds : 0.5,
              no_price: market.options[1]?.odds ? 1 / market.options[1].odds : 0.5,
            },
          }));
        }
      } else if (data.type === 'unsubscribe') {
        // Handle unsubscribe if needed
        console.log(`Client ${clientId} unsubscribed from market ${data.marketId}`);
      }
    } catch (error) {
      console.error('WebSocket message error:', error);
    }
  });

  ws.on('close', () => {
    clients.delete(clientId);
    console.log(`WebSocket client disconnected: ${clientId}`);
  });

  ws.on('error', (error) => {
    console.error(`WebSocket error for client ${clientId}:`, error);
    clients.delete(clientId);
  });
});

// =====================
// HEALTH CHECK
// =====================
app.get("/health", (req, res) => {
  res.json({
    status: "API is running",
    timestamp: new Date(),
    markets: markets.size,
    users: users.size,
    bets: bets.size,
  });
});

// =====================
// ERROR HANDLING
// =====================
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: "Internal server error", message: err.message });
});

// =====================
// START SERVER
// =====================
server.listen(PORT, () => {
  console.log(`🎯 Prediction Market API running on port ${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/health`);
  console.log(`WebSocket available at ws://localhost:${PORT}`);
});

module.exports = app;
