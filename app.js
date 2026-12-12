const form = document.querySelector("#finance-form");
const periodSelect = document.querySelector("#period-select");
const rupiah = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});
const financeStorageKey = "kopikita-finance-v1";
const sessionStorageKey = "kopikita-session-v1";
const pendingInviteKey = "kopikita-pending-invite";
const defaults = Object.fromEntries(new FormData(form).entries());
const config = window.KOPIKITA_SUPABASE;
let session = readSession();
let membership = null;
let team = [];
let menuItems = [];
let cart = new Map();
let activeCategory = "Semua";
let authMode = "login";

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
  localStorage.setItem(financeStorageKey, JSON.stringify({
    values: Object.fromEntries(new FormData(form).entries()),
    period: periodSelect.value,
  }));
}

function restoreInputs() {
  const saved = localStorage.getItem(financeStorageKey);
  if (!saved) return;
  try {
    const state = JSON.parse(saved);
    for (const [key, value] of Object.entries(state.values ?? {})) {
      const field = form.elements.namedItem(key);
      if (field && Number.isFinite(Number(value))) field.value = value;
    }
    if (["bulan", "minggu"].includes(state.period)) periodSelect.value = state.period;
  } catch {
    localStorage.removeItem(financeStorageKey);
  }
}

function readSession() {
  try {
    return JSON.parse(localStorage.getItem(sessionStorageKey) || "null");
  } catch {
    localStorage.removeItem(sessionStorageKey);
    return null;
  }
}

function saveSession(value) {
  session = value;
  if (value) localStorage.setItem(sessionStorageKey, JSON.stringify(value));
  else localStorage.removeItem(sessionStorageKey);
}

function apiError(payload, status) {
  const code = payload?.code;
  const message = payload?.msg || payload?.message || payload?.error_description || payload?.error;
  if (
    code === "PGRST205" ||
    (typeof message === "string" && /schema cache.*public\.|public\..*schema cache/i.test(message))
  ) {
    const tableName = message?.match(/table ['"]public\.([^'"]+)['"]/i)?.[1];
    return new Error(
      `Tabel${tableName ? ` public.${tableName}` : " workspace"} belum tersedia di Supabase. Buka SQL Editor pada project yang URL-nya sama dengan aplikasi, jalankan ulang seluruh file supabase/schema.sql, lalu muat ulang halaman.`,
    );
  }
  if (code === "PGRST202" && /create_business|create_invitation|accept_invitation|create_sale|toggle_attendance/i.test(message || "")) {
    return new Error(
      "Fungsi database KopiKita belum tersedia. Jalankan seluruh file supabase/schema.sql di SQL Editor project ini, lalu muat ulang halaman.",
    );
  }
  return new Error(message || `Permintaan gagal (${status}).`);
}

function networkError(service) {
  const error = service === "invitation"
    ? new Error("Tidak dapat menghubungi fungsi undangan Supabase. Periksa koneksi internet, pastikan Edge Function send-staff-invitation sudah di-deploy, dan izinkan alamat aplikasi di CORS.")
    : new Error("Tidak dapat menghubungi Supabase. Periksa koneksi internet, URL project di supabase-config.js, dan pastikan project Supabase aktif.");
  error.code = "NETWORK_ERROR";
  return error;
}

async function request(url, options, service = "supabase") {
  try {
    return await fetch(url, options);
  } catch (error) {
    if (
      error instanceof TypeError ||
      /failed to fetch|load failed|networkerror|network request failed/i.test(error?.message || "")
    ) {
      throw networkError(service);
    }
    throw error;
  }
}

async function authRequest(path, body) {
  const response = await request(`${config.url}/auth/v1/${path}`, {
    method: "POST",
    headers: {
      apikey: config.publishableKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw apiError(payload, response.status);
  return payload;
}

async function refreshSession() {
  if (!session?.refresh_token) throw new Error("Sesi berakhir. Silakan masuk kembali.");
  const refreshed = await authRequest("token?grant_type=refresh_token", {
    refresh_token: session.refresh_token,
  });
  saveSession({ ...refreshed, expires_at: Date.now() / 1000 + refreshed.expires_in });
}

async function api(path, options = {}) {
  if (!config?.url || !config?.publishableKey) throw new Error("Konfigurasi Supabase belum tersedia.");
  if (session?.expires_at && session.expires_at < Date.now() / 1000 + 30) await refreshSession();
  const headers = {
    apikey: config.publishableKey,
    Authorization: `Bearer ${session?.access_token || config.publishableKey}`,
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(options.returning ? { Prefer: "return=representation" } : {}),
    ...options.headers,
  };
  const response = await request(`${config.url}/rest/v1/${path}`, {
    method: options.method || "GET",
    headers,
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw apiError(payload, response.status);
  return payload;
}

async function rpc(name, body) {
  return api(`rpc/${name}`, { method: "POST", body });
}

async function sendStaffInvitation(token) {
  if (session?.expires_at && session.expires_at < Date.now() / 1000 + 30) await refreshSession();
  const response = await request(`${config.url}/functions/v1/send-staff-invitation`, {
    method: "POST",
    headers: {
      apikey: config.publishableKey,
      Authorization: `Bearer ${session.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      token,
      mobile_app: Boolean(window.KopiKitaAndroid?.isNativeApp?.()),
    }),
  }, "invitation");
  const payload = await response.json().catch(() => ({}));
  if (response.status === 404) {
    throw new Error("Fungsi email undangan belum di-deploy ke Supabase. Deploy send-staff-invitation dari folder supabase/functions.");
  }
  if (!response.ok) throw apiError(payload, response.status);
  return payload;
}

function setStatus(text, isError = false) {
  const status = document.querySelector("#connection-status");
  status.lastChild.textContent = ` ${text}`;
  status.classList.toggle("status-error", isError);
}

function showAuthError(message = "") {
  document.querySelector("#auth-error").textContent = message;
}

function showWorkspaceError(id, message = "") {
  document.querySelector(`#${id}`).textContent = message;
}

function localDateStart() {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  return start;
}

function localDateEnd() {
  const end = localDateStart();
  end.setDate(end.getDate() + 1);
  return end;
}

function dateOnly(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function startOfWeek(date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return start;
}

function getSalesRange(period, dateValue) {
  const selected = dateValue ? new Date(`${dateValue}T00:00:00`) : localDateStart();
  if (Number.isNaN(selected.getTime())) throw new Error("Tanggal laporan tidak valid.");
  if (period === "day") {
    const start = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate());
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return { start, end, bucketCount: 24, label: new Intl.DateTimeFormat("id-ID", { dateStyle: "long" }).format(start) };
  }
  if (period === "week") {
    const start = startOfWeek(selected);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    const last = new Date(end);
    last.setDate(last.getDate() - 1);
    const formatter = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short" });
    return { start, end, bucketCount: 7, label: `${formatter.format(start)} – ${formatter.format(last)}` };
  }
  if (period === "month") {
    const start = new Date(selected.getFullYear(), selected.getMonth(), 1);
    const end = new Date(selected.getFullYear(), selected.getMonth() + 1, 1);
    return {
      start,
      end,
      bucketCount: new Date(selected.getFullYear(), selected.getMonth() + 1, 0).getDate(),
      label: new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric" }).format(start),
    };
  }
  throw new Error("Pilih periode harian, mingguan, atau bulanan.");
}

async function fetchBusinessRows(table, columns, start, end) {
  const rows = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const params = new URLSearchParams({
      select: columns,
      business_id: `eq.${membership.business_id}`,
      created_at: `gte.${start.toISOString()}`,
      and: `(created_at.lt.${end.toISOString()})`,
      order: "created_at.asc",
      limit: String(pageSize),
      offset: String(offset),
    });
    const page = await api(`${table}?${params}`);
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

async function fetchSalesRange(start, end) {
  return fetchBusinessRows("sales", "id,cashier_id,total,payment_method,created_at", start, end);
}

async function fetchExpensesRange(start, end) {
  return fetchBusinessRows("expenses", "id,created_by,category,description,amount,created_at", start, end);
}

function formatTime(date) {
  return new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" }).format(new Date(date));
}

function formatDateTime(date) {
  return new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(date));
}

function todayLabel() {
  return new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function resetCart() {
  cart.clear();
  renderCart();
}

function renderCart() {
  const list = document.querySelector("#cart-items");
  list.replaceChildren();
  let total = 0;
  let count = 0;
  for (const [id, quantity] of cart) {
    const item = menuItems.find((menu) => menu.id === id);
    if (!item) continue;
    total += item.price * quantity;
    count += quantity;
    const row = el("div", "cart-item");
    const details = el("div", "cart-item-details");
    details.append(el("strong", "", item.name), el("span", "", `${money(item.price)} / item`));
    const controls = el("div", "quantity-control");
    const minus = el("button", "", "−");
    minus.type = "button";
    minus.setAttribute("aria-label", `Kurangi ${item.name}`);
    minus.addEventListener("click", () => {
      if (quantity <= 1) cart.delete(id);
      else cart.set(id, quantity - 1);
      renderCart();
    });
    const number = el("span", "", String(quantity));
    const plus = el("button", "", "+");
    plus.type = "button";
    plus.setAttribute("aria-label", `Tambah ${item.name}`);
    plus.addEventListener("click", () => {
      cart.set(id, Math.min(999, quantity + 1));
      renderCart();
    });
    controls.append(minus, number, plus);
    row.append(details, controls);
    list.append(row);
  }
  document.querySelector("#cart-count").textContent = count ? `${count} item` : "Belum ada item";
  document.querySelector("#cart-total").textContent = money(total);
  document.querySelector("#checkout-button").disabled = count === 0;
}

function renderMenu() {
  const categories = ["Semua", ...new Set(menuItems.map((item) => item.category))];
  const filters = document.querySelector("#menu-filters");
  filters.replaceChildren();
  for (const category of categories) {
    const button = el("button", `filter-chip${activeCategory === category ? " selected" : ""}`, category);
    button.type = "button";
    button.addEventListener("click", () => {
      activeCategory = category;
      renderMenu();
    });
    filters.append(button);
  }

  const grid = document.querySelector("#menu-grid");
  const shown = activeCategory === "Semua" ? menuItems : menuItems.filter((item) => item.category === activeCategory);
  grid.replaceChildren();
  for (const item of shown) {
    const card = el("button", "menu-card");
    card.type = "button";
    card.append(el("span", "menu-category", item.category), el("strong", "menu-name", item.name), el("span", "menu-price", money(item.price)));
    card.addEventListener("click", () => {
      cart.set(item.id, Math.min(999, (cart.get(item.id) || 0) + 1));
      renderCart();
    });
    grid.append(card);
  }
  document.querySelector("#menu-empty").hidden = menuItems.length > 0;
  document.querySelector("#menu-grid").hidden = menuItems.length === 0;
  renderCart();
  renderManagedMenu();
}

function renderManagedMenu() {
  const list = document.querySelector("#managed-menu");
  if (!list) return;
  list.replaceChildren();
  if (!["owner", "manager"].includes(membership?.role)) return;
  for (const item of menuItems) {
    const row = el("div", "managed-menu-row");
    const label = el("span", "", `${item.name} · ${money(item.price)}`);
    const remove = el("button", "text-button", "Nonaktifkan");
    remove.type = "button";
    remove.addEventListener("click", async () => {
      remove.disabled = true;
      try {
        await api(`menu_items?id=eq.${encodeURIComponent(item.id)}`, {
          method: "PATCH",
          body: { active: false },
          returning: true,
        });
        menuItems = menuItems.filter((menu) => menu.id !== item.id);
        cart.delete(item.id);
        renderMenu();
      } catch (error) {
        showWorkspaceError("menu-error", error.message);
        remove.disabled = false;
      }
    });
    row.append(label, remove);
    list.append(row);
  }
}

async function loadMenu() {
  menuItems = await api(`menu_items?select=id,name,category,price&business_id=eq.${encodeURIComponent(membership.business_id)}&active=eq.true&order=category.asc,name.asc`);
  renderMenu();
}

async function loadSales() {
  const params = new URLSearchParams({
    select: "id,cashier_id,total,payment_method,created_at",
    business_id: `eq.${membership.business_id}`,
    created_at: `gte.${localDateStart().toISOString()}`,
    order: "created_at.desc",
    limit: "50",
  });
  const sales = await api(`sales?${params}`);
  const list = document.querySelector("#sales-list");
  list.replaceChildren();
  for (const sale of sales) {
    const row = document.createElement("tr");
    const cashier = team.find((person) => person.user_id === sale.cashier_id)?.display_name || "Pegawai";
    const payment = { cash: "Tunai", qris: "QRIS", debit: "Debit", transfer: "Transfer" }[sale.payment_method];
    for (const value of [formatTime(sale.created_at), cashier, payment, money(sale.total)]) {
      row.append(el("td", "", value));
    }
    list.append(row);
  }
  document.querySelector("#sales-empty").hidden = sales.length > 0;
}

function salesSummary(sales) {
  const total = sales.reduce((sum, sale) => sum + Number(sale.total), 0);
  return { total, count: sales.length, average: sales.length ? total / sales.length : 0 };
}

function setSummary(prefix, sales) {
  const summary = salesSummary(sales);
  document.querySelector(`#owner-sales-${prefix}`).textContent = money(summary.total);
  document.querySelector(`#owner-sales-${prefix}-count`).textContent =
    `${summary.count.toLocaleString("id-ID")} transaksi`;
}

async function loadOwnerSalesInsights() {
  if (membership?.role !== "owner") return;
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow = new Date(todayStart);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const weekStart = startOfWeek(now);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const from = weekStart < monthStart ? weekStart : monthStart;
  const sales = await fetchSalesRange(from, tomorrow);
  setSummary("day", sales.filter((sale) => new Date(sale.created_at) >= todayStart));
  setSummary("week", sales.filter((sale) => new Date(sale.created_at) >= weekStart));
  setSummary("month", sales.filter((sale) => new Date(sale.created_at) >= monthStart));
}

function expenseCategoryLabel(category) {
  return {
    bahan_baku: "Bahan baku",
    operasional: "Operasional",
    lain_lain: "Lain-lain",
  }[category] || "Lain-lain";
}

function expenseSummary(expenses) {
  const total = expenses.reduce((sum, expense) => sum + Number(expense.amount), 0);
  return { total, count: expenses.length, average: expenses.length ? total / expenses.length : 0 };
}

function setExpenseSummary(period, expenses) {
  const summary = expenseSummary(expenses);
  document.querySelector(`#expense-total-${period}`).textContent = money(summary.total);
  document.querySelector(`#expense-count-${period}`).textContent =
    `${summary.count.toLocaleString("id-ID")} catatan`;
}

async function loadExpenseOverview() {
  if (!["owner", "manager"].includes(membership?.role)) return;
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow = new Date(todayStart);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const weekStart = startOfWeek(now);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const from = weekStart < monthStart ? weekStart : monthStart;
  const expenses = await fetchExpensesRange(from, tomorrow);
  setExpenseSummary("day", expenses.filter((expense) => new Date(expense.created_at) >= todayStart));
  setExpenseSummary("week", expenses.filter((expense) => new Date(expense.created_at) >= weekStart));
  setExpenseSummary("month", expenses.filter((expense) => new Date(expense.created_at) >= monthStart));
}

const svgNamespace = "http://www.w3.org/2000/svg";

function svgElement(name, attrs = {}) {
  const node = document.createElementNS(svgNamespace, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

function renderAmountChart(records, range, period, metric = "penjualan") {
  const isExpense = metric === "pengeluaran";
  const chart = document.querySelector(isExpense ? "#expense-chart" : "#sales-chart");
  const titleNode = document.querySelector(isExpense ? "#expense-chart-title" : "#sales-chart-title");
  const captionNode = document.querySelector(isExpense ? "#expense-chart-caption" : "#sales-chart-caption");
  chart.replaceChildren();
  chart.setAttribute("aria-label", `Diagram batang ${metric} ${period === "day" ? "per jam" : "per hari"}: ${range.label}`);
  const buckets = Array.from({ length: range.bucketCount }, () => 0);
  for (const record of records) {
    const date = new Date(record.created_at);
    const index = period === "day"
      ? date.getHours()
      : period === "week"
        ? (date.getDay() + 6) % 7
        : date.getDate() - 1;
    if (index >= 0 && index < buckets.length) buckets[index] += Number(isExpense ? record.amount : record.total);
  }

  const width = 760;
  const height = 280;
  const left = 54;
  const right = 12;
  const top = 18;
  const bottom = 40;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const maxValue = Math.max(...buckets, 0);
  const scaleMax = maxValue ? maxValue * 1.15 : 1;
  const currencyTick = maxValue > 1_000_000
    ? (value) => `${(value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1).replace(".", ",")} jt`
    : maxValue > 1000
      ? (value) => `${Math.round(value / 1000)} rb`
      : (value) => String(Math.round(value));

  for (let tick = 0; tick <= 3; tick += 1) {
    const value = scaleMax * tick / 3;
    const y = top + plotHeight - plotHeight * tick / 3;
    chart.append(svgElement("line", { x1: left, y1: y, x2: width - right, y2: y, class: "chart-gridline" }));
    const label = svgElement("text", { x: left - 8, y: y + 3, "text-anchor": "end", class: "chart-tick" });
    label.textContent = currencyTick(value);
    chart.append(label);
  }

  const slot = plotWidth / buckets.length;
  const barWidth = Math.max(2, Math.min(24, slot * .58));
  buckets.forEach((value, index) => {
    const barHeight = value ? Math.max(2, value / scaleMax * plotHeight) : 0;
    const x = left + index * slot + (slot - barWidth) / 2;
    const y = top + plotHeight - barHeight;
    const bar = svgElement("rect", {
      x,
      y,
      width: barWidth,
      height: barHeight,
      rx: Math.min(4, barWidth / 2),
      class: value ? "chart-bar" : "chart-bar chart-bar-empty",
    });
    const title = svgElement("title");
    const bucketLabel = period === "day"
      ? `${String(index).padStart(2, "0")}:00`
      : period === "week"
        ? new Intl.DateTimeFormat("id-ID", { weekday: "long" }).format(new Date(range.start.getFullYear(), range.start.getMonth(), range.start.getDate() + index))
        : `Tanggal ${index + 1}`;
    title.textContent = `${bucketLabel}: ${money(value)}`;
    bar.append(title);
    chart.append(bar);
    const showLabel = period === "day" ? index % 4 === 0 : period === "week" || index % 5 === 0 || index === buckets.length - 1;
    if (showLabel) {
      const tickLabel = svgElement("text", {
        x: left + index * slot + slot / 2,
        y: height - 14,
        "text-anchor": "middle",
        class: "chart-x-label",
      });
      tickLabel.textContent = period === "day"
        ? `${String(index).padStart(2, "0")}`
        : period === "week"
          ? ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"][index]
          : String(index + 1);
      chart.append(tickLabel);
    }
  });
  const label = metric === "penjualan" ? "Penjualan" : "Pengeluaran";
  titleNode.textContent =
    period === "day" ? `${label} per jam` : period === "week" ? `${label} per hari` : `Tren ${metric} harian`;
  captionNode.textContent =
    `${isExpense ? "Total pengeluaran" : "Omzet"} ${period === "day" ? "tiap jam" : "per hari"} · ${records.length.toLocaleString("id-ID")} ${isExpense ? "catatan" : "transaksi"}`;
}

function renderCategoryBreakdown(records, categoryKey, amountKey, labels, colors, donutId, totalId, legendId) {
  const totals = new Map(Object.keys(labels).map((category) => [category, 0]));
  for (const record of records) {
    const category = record[categoryKey];
    totals.set(category, (totals.get(category) || 0) + Number(record[amountKey]));
  }
  const grandTotal = [...totals.values()].reduce((sum, total) => sum + total, 0);
  let current = 0;
  const slices = [...totals].map(([method, total]) => {
    const start = current;
    current += grandTotal ? total / grandTotal * 100 : 0;
    return `${colors[method] || colors.lain_lain || "#bdc8bf"} ${start}% ${current}%`;
  });
  document.querySelector(`#${donutId}`).style.background =
    `conic-gradient(${grandTotal ? slices.join(", ") : "#eef1ed 0 100%"})`;
  document.querySelector(`#${totalId}`).textContent = formatCompact(grandTotal);
  const legend = document.querySelector(`#${legendId}`);
  legend.replaceChildren();
  for (const [method, total] of totals) {
    const row = el("div", "payment-legend-row");
    const dot = el("i", "payment-legend-dot");
    dot.style.backgroundColor = colors[method];
    row.append(dot, el("span", "", labels[method]), el("strong", "", money(total)));
    legend.append(row);
  }
}

async function loadSalesReport() {
  const period = document.querySelector("#report-period").value;
  const range = getSalesRange(period, document.querySelector("#report-date").value);
  const button = document.querySelector("#refresh-report");
  button.disabled = true;
  try {
    const sales = await fetchSalesRange(range.start, range.end);
    const summary = salesSummary(sales);
    document.querySelector("#report-revenue").textContent = money(summary.total);
    document.querySelector("#report-transactions").textContent = summary.count.toLocaleString("id-ID");
    document.querySelector("#report-average").textContent = money(summary.average);
    document.querySelector("#report-range-label").textContent = range.label;
    document.querySelector("#report-transaction-caption").textContent =
      `${summary.count.toLocaleString("id-ID")} transaksi · ${range.label}${sales.length > 100 ? " · menampilkan 100 transaksi terbaru" : ""}`;
    document.querySelector("#report-updated").textContent =
      `Diperbarui ${formatTime(new Date())}`;
    const rows = document.querySelector("#report-sales-list");
    rows.replaceChildren();
    for (const sale of [...sales].reverse().slice(0, 100)) {
      const row = document.createElement("tr");
      const cashier = team.find((person) => person.user_id === sale.cashier_id)?.display_name || "Pegawai";
      const payment = { cash: "Tunai", qris: "QRIS", debit: "Debit", transfer: "Transfer" }[sale.payment_method] || "Lainnya";
      for (const value of [formatDateTime(sale.created_at), cashier, payment, money(sale.total)]) {
        row.append(el("td", "", value));
      }
      rows.append(row);
    }
    document.querySelector("#report-sales-empty").hidden = sales.length > 0;
    renderAmountChart(sales, range, period);
    renderCategoryBreakdown(
      sales,
      "payment_method",
      "total",
      { cash: "Tunai", qris: "QRIS", debit: "Kartu debit", transfer: "Transfer" },
      { cash: "#315f46", qris: "#82a98d", debit: "#b8d0bd", transfer: "#e5c28d" },
      "payment-donut",
      "payment-total",
      "payment-legend",
    );
  } finally {
    button.disabled = false;
  }
}

async function loadExpenseReport() {
  const period = document.querySelector("#expense-period").value;
  const range = getSalesRange(period, document.querySelector("#expense-date").value);
  const button = document.querySelector("#refresh-expenses");
  button.disabled = true;
  try {
    const expenses = await fetchExpensesRange(range.start, range.end);
    const summary = expenseSummary(expenses);
    document.querySelector("#expense-report-total").textContent = money(summary.total);
    document.querySelector("#expense-report-count").textContent = summary.count.toLocaleString("id-ID");
    document.querySelector("#expense-report-average").textContent = money(summary.average);
    document.querySelector("#expense-range-label").textContent = range.label;
    document.querySelector("#expense-list-caption").textContent =
      `${summary.count.toLocaleString("id-ID")} catatan · ${range.label}${expenses.length > 100 ? " · menampilkan 100 catatan terbaru" : ""}`;
    document.querySelector("#expense-updated").textContent = `Diperbarui ${formatTime(new Date())}`;
    const rows = document.querySelector("#expense-list");
    rows.replaceChildren();
    for (const expense of [...expenses].reverse().slice(0, 100)) {
      const row = document.createElement("tr");
      const author = team.find((person) => person.user_id === expense.created_by)?.display_name || "Pegawai";
      for (const value of [
        formatDateTime(expense.created_at),
        author,
        expenseCategoryLabel(expense.category),
        expense.description,
        money(expense.amount),
      ]) {
        row.append(el("td", "", value));
      }
      rows.append(row);
    }
    document.querySelector("#expense-empty").hidden = expenses.length > 0;
    renderAmountChart(expenses, range, period, "pengeluaran");
    renderCategoryBreakdown(
      expenses,
      "category",
      "amount",
      { bahan_baku: "Bahan baku", operasional: "Operasional", lain_lain: "Lain-lain" },
      { bahan_baku: "#315f46", operasional: "#82a98d", lain_lain: "#e5c28d" },
      "expense-donut",
      "expense-donut-total",
      "expense-category-legend",
    );
  } finally {
    button.disabled = false;
  }
}

async function loadAttendance() {
  document.querySelector("#attendance-scope").textContent =
    ["owner", "manager"].includes(membership.role)
      ? "Catatan kehadiran seluruh tim di bisnis ini."
      : "Catatan kehadiran kamu hari ini.";
  const params = new URLSearchParams({
    select: "id,user_id,display_name,action,occurred_at",
    business_id: `eq.${membership.business_id}`,
    occurred_at: `gte.${localDateStart().toISOString()}`,
    order: "occurred_at.desc",
    limit: "100",
  });
  const events = await api(`attendance_events?${params}`);
  const list = document.querySelector("#attendance-list");
  list.replaceChildren();
  for (const event of events) {
    const row = document.createElement("tr");
    const action = event.action === "clock_in" ? "Masuk" : "Pulang";
    for (const value of [formatTime(event.occurred_at), event.display_name, action, "—"]) {
      row.append(el("td", "", value));
    }
    list.append(row);
  }
  document.querySelector("#attendance-empty").hidden = events.length > 0;
  const myEvents = events.filter((event) => event.user_id === session.user.id);
  const last = myEvents[0];
  const active = last?.action === "clock_in";
  document.querySelector("#shift-status").textContent = active ? "Shift sedang berjalan" : "Belum mulai shift";
  document.querySelector("#shift-description").textContent = active
    ? `Kamu clock in pukul ${formatTime(last.occurred_at)}. Jangan lupa clock out setelah shift.`
    : "Ketuk tombol untuk mencatat waktu masuk.";
  const toggle = document.querySelector("#attendance-toggle");
  toggle.textContent = active ? "Clock out" : "Clock in";
  toggle.classList.toggle("secondary-button", active);
}

async function loadWorkspace() {
  setStatus("Menghubungkan…");
  const memberships = await api(`business_members?select=business_id,user_id,role,display_name&user_id=eq.${encodeURIComponent(session.user.id)}`);
  if (!memberships.length) {
    membership = null;
    document.querySelector("#workspace-view").hidden = true;
    document.querySelector("#auth-screen").hidden = true;
    document.querySelector("#setup-screen").hidden = false;
    setStatus("Menyiapkan bisnis");
    return;
  }
  membership = memberships[0];
  const businesses = await api(`businesses?select=id,name&id=eq.${encodeURIComponent(membership.business_id)}`);
  membership.business_name = businesses[0]?.name || "Bisnis saya";
  team = await api(`business_members?select=user_id,role,display_name&business_id=eq.${encodeURIComponent(membership.business_id)}`);
  document.querySelector("#profile-name").textContent = membership.display_name;
  document.querySelector("#profile-role").textContent = membership.role === "owner" ? "Pemilik" : membership.role === "manager" ? "Manajer" : "Kasir";
  document.querySelector("#sidebar-business").innerHTML = `${membership.business_name}<br /><strong>workspace aktif.</strong>`;
  document.querySelector("#settings-business-name").textContent = membership.business_name;
  document.querySelector("#settings-role").textContent = membership.role;
  document.querySelector("#business-description").textContent = `Terhubung sebagai ${membership.display_name}.`;
  document.querySelector("#attendance-greeting").textContent = `${membership.display_name}.`;
  document.querySelector("#auth-screen").hidden = true;
  document.querySelector("#setup-screen").hidden = true;
  document.querySelector("#workspace-view").hidden = false;
  const canManage = ["owner", "manager"].includes(membership.role);
  const isOwner = membership.role === "owner";
  document.querySelector("#reports-nav").hidden = !isOwner;
  document.querySelector("#owner-sales-overview").hidden = !isOwner;
  document.querySelector("#expenses-nav").hidden = !canManage;
  document.querySelector("#invite-card").hidden = !canManage;
  document.querySelector("#menu-management-card").hidden = !canManage;
  document.querySelector("#add-menu-button").hidden = !canManage;
  await Promise.all([
    loadMenu(),
    loadSales(),
    loadAttendance(),
    ...(isOwner ? [loadOwnerSalesInsights()] : []),
    ...(canManage ? [loadExpenseOverview()] : []),
  ]);
  setStatus("Tersinkron");
  const pendingToken = localStorage.getItem(pendingInviteKey);
  if (pendingToken) {
    localStorage.removeItem(pendingInviteKey);
    alert("Undangan berhasil diterima. Kamu sudah bergabung ke bisnis.");
  }
}

function setView(view) {
  if (view === "reports" && membership?.role !== "owner") view = "finance";
  if (view === "expenses" && !["owner", "manager"].includes(membership?.role)) view = "finance";
  const label = { finance: "Ringkasan", pos: "Kasir / POS", attendance: "Absensi", reports: "Laporan penjualan", expenses: "Pengeluaran", settings: "Pengaturan" }[view] || "Ringkasan";
  document.querySelector("#breadcrumb-view").textContent = label;
  document.querySelectorAll(".nav-item[data-view]").forEach((button) => {
    const selected = button.dataset.view === view;
    button.classList.toggle("active", selected);
    if (selected) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  document.querySelectorAll(".view-panel").forEach((panel) => {
    panel.hidden = panel.dataset.panel !== view;
  });
  if (view === "pos") {
    document.querySelector("#pos-date").textContent = todayLabel();
    loadSales().catch((error) => setStatus(error.message, true));
  }
  if (view === "attendance") {
    document.querySelector("#attendance-date").textContent = todayLabel();
    loadAttendance().catch((error) => setStatus(error.message, true));
  }
  if (view === "reports") {
    loadSalesReport().catch((error) => setStatus(error.message, true));
  }
  if (view === "expenses") {
    loadExpenseOverview().catch((error) => setStatus(error.message, true));
    loadExpenseReport().catch((error) => setStatus(error.message, true));
  }
}

async function handleAuthCallback() {
  const search = new URLSearchParams(window.location.search);
  const invitation = search.get("invite");
  if (invitation) localStorage.setItem(pendingInviteKey, invitation);
  const params = new URLSearchParams(window.location.hash.slice(1));
  const accessToken = params.get("access_token");
  const refreshToken = params.get("refresh_token");
  if (!accessToken || !refreshToken) {
    if (invitation) history.replaceState(null, "", window.location.pathname);
    return;
  }
  const response = await request(`${config.url}/auth/v1/user`, {
    headers: { apikey: config.publishableKey, Authorization: `Bearer ${accessToken}` },
  });
  const user = await response.json().catch(() => ({}));
  if (!response.ok) throw apiError(user, response.status);
  saveSession({
    access_token: accessToken,
    refresh_token: refreshToken,
    expires_at: Date.now() / 1000 + Number(params.get("expires_in") || 3600),
    user,
  });
  history.replaceState(null, "", window.location.pathname);
}

async function acceptInviteWithPassword(password) {
  if (!session?.access_token) throw new Error("Sesi undangan tidak ditemukan. Buka kembali tautan dari email.");
  const inviteToken = localStorage.getItem(pendingInviteKey);
  if (!inviteToken) throw new Error("Kode undangan tidak ditemukan. Minta pemilik mengirim ulang undangan.");
  const response = await request(`${config.url}/auth/v1/user`, {
    method: "PUT",
    headers: {
      apikey: config.publishableKey,
      Authorization: `Bearer ${session.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ password }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw apiError(payload, response.status);
  if (payload.id) session.user = payload;
  await rpc("accept_invitation", {
    p_token: inviteToken,
    p_display_name: session.user.user_metadata?.display_name || null,
  });
  localStorage.removeItem(pendingInviteKey);
}

function setAuthMode(mode) {
  authMode = mode;
  const isSignup = mode === "signup";
  document.querySelector("#auth-name-field").hidden = !isSignup;
  document.querySelector("#invite-field").hidden = !isSignup;
  document.querySelector('[name="displayName"]').required = isSignup;
  document.querySelector("#auth-submit").textContent = isSignup ? "Buat akun" : "Masuk";
  document.querySelector("#auth-toggle").textContent = isSignup
    ? "Sudah punya akun? Masuk"
    : "Belum punya akun? Buat akun pegawai";
  document.querySelector('[name="password"]').autocomplete = isSignup ? "new-password" : "current-password";
  showAuthError();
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
  for (const [key, value] of Object.entries(defaults)) form.elements.namedItem(key).value = value;
  periodSelect.value = "bulan";
  localStorage.removeItem(financeStorageKey);
  calculate();
});

document.querySelectorAll(".nav-item[data-view]").forEach((button) => {
  button.addEventListener("click", () => setView(button.dataset.view));
});

document.querySelectorAll("[data-open-reports]").forEach((button) => {
  button.addEventListener("click", () => setView("reports"));
});

document.querySelector("#report-date").value = dateOnly(new Date());
document.querySelector("#refresh-report").addEventListener("click", () => {
  loadSalesReport().catch((error) => setStatus(error.message, true));
});
document.querySelector("#report-period").addEventListener("change", () => {
  loadSalesReport().catch((error) => setStatus(error.message, true));
});
document.querySelector("#report-date").addEventListener("change", () => {
  loadSalesReport().catch((error) => setStatus(error.message, true));
});

document.querySelector("#expense-date").value = dateOnly(new Date());
document.querySelector("#refresh-expenses").addEventListener("click", () => {
  loadExpenseReport().catch((error) => setStatus(error.message, true));
});
document.querySelector("#expense-period").addEventListener("change", () => {
  loadExpenseReport().catch((error) => setStatus(error.message, true));
});
document.querySelector("#expense-date").addEventListener("change", () => {
  loadExpenseReport().catch((error) => setStatus(error.message, true));
});

document.querySelector("#auth-toggle").addEventListener("click", () => {
  setAuthMode(authMode === "login" ? "signup" : "login");
});

document.querySelector("#auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  showAuthError();
  const data = new FormData(event.currentTarget);
  const email = String(data.get("email")).trim().toLowerCase();
  const password = String(data.get("password"));
  const button = document.querySelector("#auth-submit");
  button.disabled = true;
  try {
    if (authMode === "signup") {
      const inviteToken = String(data.get("inviteToken") || "").trim();
      const displayName = String(data.get("displayName") || "").trim();
      if (inviteToken) localStorage.setItem(pendingInviteKey, inviteToken);
      const callback = new URL(window.location.pathname, window.location.origin);
      if (inviteToken) callback.searchParams.set("invite", inviteToken);
      const redirect = encodeURIComponent(callback.toString());
      const result = await authRequest(`signup?redirect_to=${redirect}`, {
        email,
        password,
        data: { display_name: displayName },
      });
      if (!result.access_token) {
        showAuthError("Akun dibuat. Periksa email untuk konfirmasi, lalu masuk dengan akun baru.");
        return;
      }
      saveSession({ ...result, expires_at: Date.now() / 1000 + result.expires_in });
    } else {
      const result = await authRequest("token?grant_type=password", { email, password });
      saveSession({ ...result, expires_at: Date.now() / 1000 + result.expires_in });
    }

    const inviteToken = localStorage.getItem(pendingInviteKey);
    if (inviteToken) {
      await rpc("accept_invitation", {
        p_token: inviteToken,
        p_display_name: String(data.get("displayName") || "").trim() || null,
      });
      localStorage.removeItem(pendingInviteKey);
    }
    await loadWorkspace();
  } catch (error) {
    showAuthError(error.message);
    setStatus("Periksa koneksi", true);
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#setup-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  showWorkspaceError("setup-error");
  const button = event.currentTarget.querySelector("button[type=submit]");
  const data = new FormData(event.currentTarget);
  button.disabled = true;
  try {
    const token = String(data.get("inviteToken") || "").trim();
    if (token) {
      await rpc("accept_invitation", { p_token: token, p_display_name: session.user.user_metadata?.display_name || null });
    } else {
      await rpc("create_business", {
        p_name: String(data.get("businessName")).trim(),
        p_display_name: session.user.user_metadata?.display_name || session.user.email.split("@")[0],
      });
    }
    await loadWorkspace();
  } catch (error) {
    showWorkspaceError("setup-error", error.message);
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#invite-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const inviteForm = event.currentTarget;
  document.querySelector("#invite-result").hidden = true;
  showWorkspaceError("invite-error");
  const button = inviteForm.querySelector("button[type=submit]");
  const data = new FormData(inviteForm);
  button.disabled = true;
  try {
    const token = await rpc("create_invitation", {
      p_business_id: membership.business_id,
      p_email: String(data.get("email")).trim().toLowerCase(),
      p_display_name: String(data.get("displayName")).trim(),
    });
    await sendStaffInvitation(token);
    document.querySelector("#invite-success-message").textContent =
      `Undangan terkirim ke ${String(data.get("email")).trim()}. Pegawai dapat membuat password melalui tautan email.`;
    document.querySelector("#invite-result").hidden = false;
    inviteForm.reset();
  } catch (error) {
    const message = error.code === "NETWORK_ERROR" ||
      /failed to fetch|load failed|networkerror|network request failed/i.test(error.message || "")
      ? "Permintaan email tidak mencapai fungsi Supabase. Deploy Edge Function send-staff-invitation dan pastikan CORS mengizinkan https://jarvism415dao-source.github.io. Lihat README untuk langkah deploy."
      : error.message;
    showWorkspaceError("invite-error", message);
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#invite-password-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const invitePasswordForm = event.currentTarget;
  const button = invitePasswordForm.querySelector('button[type="submit"]');
  const data = new FormData(invitePasswordForm);
  const password = String(data.get("password"));
  const confirm = String(data.get("passwordConfirm"));
  showWorkspaceError("invite-password-error");
  if (password.length < 8) {
    showWorkspaceError("invite-password-error", "Password minimal 8 karakter.");
    return;
  }
  if (password !== confirm) {
    showWorkspaceError("invite-password-error", "Konfirmasi password tidak cocok.");
    return;
  }
  button.disabled = true;
  try {
    await acceptInviteWithPassword(password);
    invitePasswordForm.reset();
    document.querySelector("#invite-password-screen").hidden = true;
    await loadWorkspace();
    setStatus("Akun siap digunakan");
  } catch (error) {
    showWorkspaceError("invite-password-error", error.message);
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#menu-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const menuForm = event.currentTarget;
  showWorkspaceError("menu-error");
  const button = menuForm.querySelector("button[type=submit]");
  const data = new FormData(menuForm);
  button.disabled = true;
  try {
    const rows = await api("menu_items", {
      method: "POST",
      returning: true,
      body: {
        business_id: membership.business_id,
        name: String(data.get("name")).trim(),
        category: String(data.get("category")).trim(),
        price: Number(data.get("price")),
      },
    });
    menuItems.push(rows[0]);
    menuForm.reset();
    renderMenu();
  } catch (error) {
    showWorkspaceError("menu-error", error.message);
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#expense-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const expenseForm = event.currentTarget;
  const button = expenseForm.querySelector('button[type="submit"]');
  const data = new FormData(expenseForm);
  const amount = Number(data.get("amount"));
  const description = String(data.get("description")).trim();
  showWorkspaceError("expense-error");
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 2147483647) {
    showWorkspaceError("expense-error", "Masukkan jumlah rupiah bulat antara Rp1 dan Rp2.147.483.647.");
    return;
  }
  if (!description || description.length > 120) {
    showWorkspaceError("expense-error", "Keterangan wajib diisi dan maksimal 120 karakter.");
    return;
  }
  button.disabled = true;
  try {
    await api("expenses", {
      method: "POST",
      body: {
        business_id: membership.business_id,
        created_by: session.user.id,
        category: String(data.get("category")),
        description,
        amount,
      },
    });
    expenseForm.reset();
    await Promise.all([loadExpenseOverview(), loadExpenseReport()]);
    setStatus("Pengeluaran tersimpan");
  } catch (error) {
    showWorkspaceError("expense-error", error.message);
    setStatus("Gagal menyimpan pengeluaran", true);
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#checkout-button").addEventListener("click", async () => {
  const button = document.querySelector("#checkout-button");
  button.disabled = true;
  try {
    const items = [...cart].map(([menuItemId, quantity]) => ({ menu_item_id: menuItemId, quantity }));
    const paymentMethod = document.querySelector("#payment-method").value;
    const receipt = await rpc("create_sale", {
      p_business_id: membership.business_id,
      p_payment_method: paymentMethod,
      p_items: items,
    });
    const detail = document.querySelector("#receipt-details");
    detail.replaceChildren();
    for (const [id, quantity] of cart) {
      const item = menuItems.find((menu) => menu.id === id);
      if (item) detail.append(el("p", "receipt-line", `${item.name} × ${quantity} — ${money(item.price * quantity)}`));
    }
    detail.append(el("strong", "receipt-total", `Total: ${money(receipt.total)}`));
    resetCart();
    document.querySelector("#receipt-dialog").showModal();
    await loadSales();
    if (membership.role === "owner") {
      await loadOwnerSalesInsights();
      if (document.querySelector('[data-panel="reports"]:not([hidden])')) await loadSalesReport();
    }
  } catch (error) {
    setStatus(error.message, true);
    button.disabled = cart.size === 0;
  }
});

document.querySelector("#clear-cart").addEventListener("click", resetCart);
document.querySelector("#refresh-sales").addEventListener("click", () => loadSales().catch((error) => setStatus(error.message, true)));
document.querySelector("#refresh-attendance").addEventListener("click", () => loadAttendance().catch((error) => setStatus(error.message, true)));
document.querySelector("#add-menu-button").addEventListener("click", () => setView("settings"));

document.querySelector("#attendance-toggle").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await rpc("toggle_attendance", { p_business_id: membership.business_id });
    await loadAttendance();
    setStatus("Absensi tersimpan");
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#close-receipt").addEventListener("click", () => {
  document.querySelector("#receipt-dialog").close();
});

document.querySelector("#logout-button").addEventListener("click", async () => {
  let logoutWarning = "";
  try {
    if (session?.access_token) {
      await request(`${config.url}/auth/v1/logout`, {
        method: "POST",
        headers: { apikey: config.publishableKey, Authorization: `Bearer ${session.access_token}` },
      });
    }
  } catch (error) {
    logoutWarning = error.message;
  } finally {
    saveSession(null);
    membership = null;
    document.querySelector("#workspace-view").hidden = true;
    document.querySelector("#setup-screen").hidden = true;
    document.querySelector("#auth-screen").hidden = false;
    document.querySelector("#profile-name").textContent = "Belum masuk";
    setStatus(logoutWarning ? `Keluar · ${logoutWarning}` : "Keluar", Boolean(logoutWarning));
  }
});

async function startApp() {
  restoreInputs();
  calculate();
  document.querySelector("#pos-date").textContent = todayLabel();
  document.querySelector("#attendance-date").textContent = todayLabel();
  if (!config?.url || !config?.publishableKey) {
    document.querySelector("#workspace-view").hidden = true;
    document.querySelector("#auth-screen").hidden = false;
    showAuthError("Konfigurasi Supabase belum lengkap.");
    setStatus("Konfigurasi belum lengkap", true);
    return;
  }
  try {
    await handleAuthCallback();
    if (session?.access_token) {
      if (localStorage.getItem(pendingInviteKey)) {
        document.querySelector("#auth-screen").hidden = true;
        document.querySelector("#setup-screen").hidden = true;
        document.querySelector("#workspace-view").hidden = true;
        document.querySelector("#invite-password-screen").hidden = false;
        setStatus("Undangan email terverifikasi");
      } else {
        await loadWorkspace();
      }
    } else {
      document.querySelector("#workspace-view").hidden = true;
      document.querySelector("#setup-screen").hidden = true;
      document.querySelector("#invite-password-screen").hidden = true;
      document.querySelector("#auth-screen").hidden = false;
      setStatus("Belum masuk");
    }
  } catch (error) {
    if (error.code !== "NETWORK_ERROR") saveSession(null);
    document.querySelector("#workspace-view").hidden = true;
    document.querySelector("#setup-screen").hidden = true;
    document.querySelector("#auth-screen").hidden = false;
    showAuthError(error.message);
    setStatus("Gagal terhubung", true);
  }
}

window.setInterval(() => {
  if (!session?.access_token || !membership || document.hidden) return;
  loadSales().catch((error) => setStatus(error.message, true));
  loadAttendance().catch((error) => setStatus(error.message, true));
  if (membership.role === "owner") {
    loadOwnerSalesInsights().catch((error) => setStatus(error.message, true));
    if (document.querySelector('[data-panel="reports"]:not([hidden])')) {
      loadSalesReport().catch((error) => setStatus(error.message, true));
    }
  }
  if (["owner", "manager"].includes(membership.role)) {
    loadExpenseOverview().catch((error) => setStatus(error.message, true));
    if (document.querySelector('[data-panel="expenses"]:not([hidden])')) {
      loadExpenseReport().catch((error) => setStatus(error.message, true));
    }
  }
  if (document.querySelector('[data-panel="pos"]:not([hidden])')) {
    loadMenu().catch((error) => setStatus(error.message, true));
  }
}, 30_000);

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && session?.access_token && membership) {
    loadSales().catch((error) => setStatus(error.message, true));
    loadAttendance().catch((error) => setStatus(error.message, true));
    if (membership.role === "owner") {
      loadOwnerSalesInsights().catch((error) => setStatus(error.message, true));
      if (document.querySelector('[data-panel="reports"]:not([hidden])')) {
        loadSalesReport().catch((error) => setStatus(error.message, true));
      }
    }
    if (["owner", "manager"].includes(membership.role)) {
      loadExpenseOverview().catch((error) => setStatus(error.message, true));
      if (document.querySelector('[data-panel="expenses"]:not([hidden])')) {
        loadExpenseReport().catch((error) => setStatus(error.message, true));
      }
    }
  }
});

restoreInputs();
calculate();
startApp();
