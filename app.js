const form = document.querySelector("#finance-form");
const periodSelect = document.querySelector("#period-select");
const rupiah = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});
const storageKey = "kopikita-finance-v1";
const defaults = Object.fromEntries(new FormData(form).entries());

function readInputs() {
  return Object.fromEntries(
    [...new FormData(form)].map(([key, value]) => [key, Math.max(0, Number(value) || 0)]),
  );
}

function money(value) {
  return rupiah.format(Math.round(value)).replace(/\u00a0/g, " ");
}

function formatCompact(value) {
  if (value >= 1_000_000_000) return `Rp ${(value / 1_000_000_000).toFixed(1).replace(".", ",")} M`;
  if (value >= 1_000_000) return `Rp ${(value / 1_000_000).toFixed(1).replace(".", ",")} jt`;
  if (value >= 1000) return `Rp ${(value / 1000).toFixed(0)} rb`;
  return money(value);
}

function calculate() {
  const values = readInputs();
  const period = periodSelect.value;
  const days = values.operatingDays || 1;
  const daysInPeriod = period === "minggu" ? Math.min(days, 7) : days;
  const revenue = values.transactions * values.averageOrder * daysInPeriod;
  const cogs = revenue * Math.min(values.cogsPercent, 100) / 100;
  const monthlyExpenses = values.rent + values.payroll + values.utilities + values.marketing + values.other;
  const expenses = period === "minggu" ? monthlyExpenses * 7 / days : monthlyExpenses;
  const profit = revenue - cogs - expenses;
  const margin = revenue > 0 ? profit / revenue * 100 : 0;
  const contributionPerTransaction = values.averageOrder * (1 - Math.min(values.cogsPercent, 100) / 100);
  const bepPerDay = contributionPerTransaction > 0
    ? Math.ceil(monthlyExpenses / contributionPerTransaction / days)
    : 0;

  document.querySelector("#revenue-value").textContent = money(revenue);
  document.querySelector("#profit-value").textContent = money(profit);
  document.querySelector("#profit-value").classList.toggle("negative", profit < 0);
  document.querySelector("#profit-margin").textContent = `${margin.toFixed(1).replace(".", ",")}%`;
  document.querySelector("#bep-value").innerHTML = `${bepPerDay.toLocaleString("id-ID")} <small>transaksi/hari</small>`;
  document.querySelector("#breakdown-period").textContent = period === "minggu" ? "per minggu" : "per bulan";
  document.querySelector("#donut-revenue").textContent = formatCompact(revenue);
  document.querySelector("#cogs-legend").textContent = formatCompact(cogs);
  document.querySelector("#opex-legend").textContent = formatCompact(expenses);
  document.querySelector("#profit-legend").textContent = formatCompact(Math.max(0, profit));
  document.querySelector("#total-revenue").textContent = money(revenue);
  document.querySelector("#cogs-total").textContent = `− ${money(cogs)}`;
  document.querySelector("#opex-total").textContent = `− ${money(expenses)}`;
  document.querySelector("#net-total").textContent = money(profit);
  document.querySelector("#net-total").classList.toggle("negative", profit < 0);

  const safeRevenue = revenue || 1;
  const cogsShare = Math.min(cogs / safeRevenue * 100, 100);
  const expensesShare = Math.min(expenses / safeRevenue * 100, 100 - cogsShare);
  const profitShare = Math.max(0, 100 - cogsShare - expensesShare);
  document.querySelector("#donut-chart").style.background =
    `conic-gradient(#93b99c 0 ${cogsShare}%, #d9e8dc ${cogsShare}% ${cogsShare + expensesShare}%, #315f46 ${cogsShare + expensesShare}% ${cogsShare + expensesShare + profitShare}%, #eef1ed ${cogsShare + expensesShare + profitShare}% 100%)`;

  const tipTitle = document.querySelector("#tip-title");
  const tipMessage = document.querySelector("#tip-message");
  const tipPanel = document.querySelector("#health-tip");
  tipPanel.classList.toggle("warning", profit < 0);
  if (revenue === 0) {
    tipTitle.textContent = "Mulai dari asumsi penjualan";
    tipMessage.textContent = "Isi estimasi transaksi dan harga rata-rata untuk melihat proyeksi.";
  } else if (profit < 0) {
    tipTitle.textContent = "Perlu evaluasi biaya";
    tipMessage.textContent = "Proyeksi masih rugi. Coba tingkatkan transaksi atau tinjau biaya operasional.";
  } else if (values.cogsPercent > 35) {
    tipTitle.textContent = "Cek biaya bahan baku";
    tipMessage.textContent = "HPP di atas 35%. Evaluasi resep, supplier, dan porsi untuk menjaga margin.";
  } else if (margin < 10) {
    tipTitle.textContent = "Margin masih tipis";
    tipMessage.textContent = "Pertimbangkan penyesuaian harga, bundling, atau efisiensi biaya.";
  } else {
    tipTitle.textContent = "Proyeksi terlihat sehat";
    tipMessage.textContent = "Jaga konsistensi kualitas dan pantau biaya bahan baku secara berkala.";
  }
}

function saveInputs() {
  const state = {
    values: Object.fromEntries(new FormData(form).entries()),
    period: periodSelect.value,
  };
  localStorage.setItem(storageKey, JSON.stringify(state));
}

function restoreInputs() {
  const saved = localStorage.getItem(storageKey);
  if (!saved) return;
  try {
    const state = JSON.parse(saved);
    for (const [key, value] of Object.entries(state.values ?? {})) {
      const field = form.elements.namedItem(key);
      if (field && Number.isFinite(Number(value))) field.value = value;
    }
    if (["bulan", "minggu"].includes(state.period)) periodSelect.value = state.period;
  } catch {
    localStorage.removeItem(storageKey);
  }
}

form.addEventListener("input", () => {
  calculate();
  saveInputs();
});

periodSelect.addEventListener("change", () => {
  calculate();
  saveInputs();
});

document.querySelector("#reset-button").addEventListener("click", () => {
  for (const [key, value] of Object.entries(defaults)) {
    form.elements.namedItem(key).value = value;
  }
  periodSelect.value = "bulan";
  localStorage.removeItem(storageKey);
  calculate();
});

restoreInputs();
calculate();
