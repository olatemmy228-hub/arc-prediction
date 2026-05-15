import { formatUnits, parseUnits } from "viem";

export function formatUsdc(value: bigint | null | undefined, maximumFractionDigits = 2) {
  if (value === null || value === undefined) {
    return "0.00";
  }

  const formatted = Number(formatUnits(value, 18));
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits,
  }).format(formatted);
}

export function parseUsdcInput(value: string) {
  return parseUnits(value || "0", 18);
}

export function truncateAddress(value: string | undefined) {
  if (!value) {
    return "Not connected";
  }

  return `${value.slice(0, 6)}...${value.slice(-4)}`;
}

export function formatTimestamp(seconds: bigint) {
  if (!seconds) {
    return "Not resolved";
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(Number(seconds) * 1000));
}

export function formatCountdown(seconds: bigint) {
  const distance = Number(seconds) * 1000 - Date.now();
  if (distance <= 0) {
    return "Closed";
  }

  const totalMinutes = Math.floor(distance / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return `${days}d ${hours}h left`;
  }

  if (hours > 0) {
    return `${hours}h ${minutes}m left`;
  }

  return `${minutes}m left`;
}

export function marketProbability(yesStake: bigint, noStake: bigint) {
  const total = yesStake + noStake;
  if (total === 0n) {
    return 50;
  }

  return Number((yesStake * 10000n) / total) / 100;
}
