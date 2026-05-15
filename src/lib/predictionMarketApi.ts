export type ApiUser = {
  id: string;
  email: string;
  username: string;
};

export type ApiMarketOption = {
  id: string;
  name: string;
  odds: number;
  totalBets: number;
  totalStaked: number;
};

export type ApiMarket = {
  id: string;
  title: string;
  description: string;
  category: string;
  status: string;
  options: ApiMarketOption[];
  resolutionDate: string;
  externalDataSource?: string;
  resolvedOption?: string | null;
  createdAt: string;
  createdBy: string;
  totalVolume: number;
};

export type ApiAuthResponse = {
  token: string;
  user: ApiUser;
};

export type ApiMarketsResponse = {
  total: number;
  markets: ApiMarket[];
};

export type ApiBalance = {
  availableBalance: number;
  reservedInBets: number;
  totalBalance: number;
};

export class PredictionMarketAPI {
  private baseURL: string;
  private token: string | null;

  constructor(baseURL: string, token?: string | null) {
    this.baseURL = baseURL.replace(/\/+$/, "");
    this.token = token ?? null;
  }

  setToken(token: string | null) {
    this.token = token;
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const headers = {
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
    } as Record<string, string>;

    if (this.token) {
      headers["Authorization"] = `Bearer ${this.token}`;
    }

    const response = await fetch(`${this.baseURL}${endpoint}`, {
      ...options,
      headers,
    });

    const text = await response.text();
    const payload = text ? JSON.parse(text) : {};

    if (!response.ok) {
      const errorMessage = payload?.error || response.statusText || "API Error";
      throw new Error(errorMessage);
    }

    return payload as T;
  }

  // Authentication
  register(email: string, password: string, username: string) {
    return this.request<ApiAuthResponse>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, password, username }),
    });
  }

  login(email: string, password: string) {
    return this.request<ApiAuthResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  }

  // Markets
  getMarkets(category?: string | null, status?: string | null) {
    let url = "/api/markets";
    const params = new URLSearchParams();
    if (category) params.append("category", category);
    if (status) params.append("status", status);
    if (params.toString()) url += `?${params.toString()}`;
    return this.request<ApiMarketsResponse>(url);
  }

  getMarket(marketId: string) {
    return this.request<ApiMarket>(`/api/markets/${marketId}`);
  }

  createMarket(
    title: string,
    description: string,
    category: string,
    options: string[],
    resolutionDate: string,
  ) {
    return this.request<{ message: string; market: ApiMarket }>("/api/markets", {
      method: "POST",
      body: JSON.stringify({ title, description, category, options, resolutionDate }),
    });
  }

  getMarketStats(marketId: string) {
    return this.request<Record<string, unknown>>(`/api/markets/${marketId}/stats`);
  }

  // Bets
  placeBet(marketId: string, optionId: string, amount: number) {
    return this.request<{ message: string; bet: unknown }>("/api/bets", {
      method: "POST",
      body: JSON.stringify({ marketId, optionId, amount }),
    });
  }

  getUserBets(status?: string | null) {
    let url = "/api/users/me/bets";
    if (status) url += `?status=${encodeURIComponent(status)}`;
    return this.request<{ total: number; bets: unknown[] }>(url);
  }

  cancelBet(betId: string) {
    return this.request<{ message: string }>(`/api/bets/${betId}/cancel`, {
      method: "POST",
    });
  }

  // User
  getProfile() {
    return this.request<{ user: ApiUser; balance: number; reservedInBets: number }>("/api/users/me");
  }

  getBalance() {
    return this.request<ApiBalance>("/api/users/me/balance");
  }

  deposit(amount: number) {
    return this.request<{ message: string; newBalance: number }>("/api/users/me/deposit", {
      method: "POST",
      body: JSON.stringify({ amount }),
    });
  }

  withdraw(amount: number) {
    return this.request<{ message: string; newBalance: number }>("/api/users/me/withdraw", {
      method: "POST",
      body: JSON.stringify({ amount }),
    });
  }

  getPortfolio() {
    return this.request<Record<string, unknown>>("/api/users/me/portfolio");
  }

  getSportsData() {
    return this.request<Record<string, unknown>>("/api/data/sports");
  }

  getWeatherData(city: string) {
    return this.request<Record<string, unknown>>(`/api/data/weather?city=${encodeURIComponent(city)}`);
  }

  getCryptoData(ids?: string) {
    let url = "/api/data/crypto";
    if (ids) url += `?ids=${encodeURIComponent(ids)}`;
    return this.request<Record<string, unknown>>(url);
  }

  getEntertainmentData(query: string) {
    const url = `/api/data/entertainment?query=${encodeURIComponent(query)}`;
    return this.request<Record<string, unknown>>(url);
  }
}
