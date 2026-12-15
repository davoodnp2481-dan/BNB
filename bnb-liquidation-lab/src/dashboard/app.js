const $ = (id) => document.getElementById(id);

let refreshing = false;

function setStatus(text, color) {
  const status = $("status");
  status.textContent = text;
  status.style.color = color;
}

function formatNumber(value) {
  if (!Number.isFinite(Number(value))) return "—";
  return Number(value).toLocaleString("en-US");
}

function resetMarketMetrics() {
  $("total-supply").textContent = "در انتظار داده";
  $("total-borrows").textContent = "در انتظار داده";
  $("utilization").textContent = "در انتظار داده";
}

async function refresh() {
  if (refreshing) return;

  refreshing = true;
  const button = $("refresh");
  button.disabled = true;
  button.textContent = "در حال بررسی...";

  setStatus("در حال اتصال", "#fbbf24");

  try {
    const response = await fetch("/api/status", {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store"
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "دریافت اطلاعات شبکه ناموفق بود.");
    }

    if (!data.network || data.network.chainId !== 56) {
      throw new Error("شبکه متصل‌شده معتبر نیست.");
    }

    $("network").textContent = data.network.network;
    $("chain").textContent = formatNumber(data.network.chainId);
    $("block").textContent = formatNumber(data.network.blockNumber);

    $("venus").textContent = data.venus?.ready
      ? "آماده"
      : "تأییدنشده";

    $("message").textContent = data.venus?.reason ||
      "اتصال شبکه برقرار است.";

    $("updated-at").textContent = new Date().toLocaleTimeString("fa-IR");

    resetMarketMetrics();

    setStatus("متصل", "#6ee7b7");
  } catch (error) {
    setStatus("قطع اتصال", "#fca5a5");

    $("message").textContent =
      error instanceof Error ? error.message : "خطای ناشناخته";

    $("network").textContent = "—";
    $("chain").textContent = "—";
    $("block").textContent = "—";
    $("venus").textContent = "نامشخص";
    $("updated-at").textContent = "—";

    resetMarketMetrics();
  } finally {
    refreshing = false;
    button.disabled = false;
    button.textContent = "بررسی مجدد اتصال";
  }
}

$("refresh").addEventListener("click", refresh);

refresh();
