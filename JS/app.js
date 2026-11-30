// CloudPulse - Frontend Monitoring Dashboard
const DEFAULT_THRESHOLDS = {
  cpu: { label: 'CPU Usage', unit: '%', warn: 70, crit: 88 },
  mem: { label: 'Memory', unit: '%', warn: 75, crit: 90 },
  disk: { label: 'Disk Usage', unit: '%', warn: 75, crit: 90 },
  net: { label: 'Network I/O', unit: 'Mb/s', warn: 350, crit: 430 }
};

const DEFAULT_SERVERS = [
  { name: 'api-gateway-01', cluster: 'production', region: 'us-east-1', load: 34, latency: 18 },
  { name: 'worker-node-02', cluster: 'production', region: 'us-east-1', load: 48, latency: 24 },
  { name: 'postgres-primary', cluster: 'database', region: 'us-east-1', load: 56, latency: 14 },
  { name: 'redis-cache-01', cluster: 'database', region: 'ap-south-1', load: 29, latency: 9 },
  { name: 'ingress-lb', cluster: 'production', region: 'us-west-2', load: 41, latency: 21 },
  { name: 'ml-inference-03', cluster: 'compute', region: 'us-west-2', load: 64, latency: 35 }
];

// App State
let thresholds = JSON.parse(localStorage.getItem('cp_thresholds')) || structuredClone(DEFAULT_THRESHOLDS);
let servers = JSON.parse(localStorage.getItem('cp_servers')) || structuredClone(DEFAULT_SERVERS);
let metrics = { cpu: 38, mem: 54, disk: 62, net: 140 };
let alerts = [];
let logs = [];
let logsPaused = false;
let serverFilter = 'all';
let searchText = '';

// Helpers
function getStatus(val, warn = 70, crit = 88) {
  if (val >= crit) return 'crit';
  if (val >= warn) return 'warn';
  return 'ok';
}

function statusText(status) {
  if (status === 'crit') return 'Critical';
  if (status === 'warn') return 'Warning';
  return 'Healthy';
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function nowTime() {
  return new Date().toLocaleTimeString();
}

// Login Handling
const loginScreen = document.getElementById('loginScreen');
const appShell = document.getElementById('appShell');
const loginError = document.getElementById('loginError');

function showApp(isLoggedIn) {
  loginScreen.hidden = isLoggedIn;
  appShell.hidden = !isLoggedIn;
}

if (sessionStorage.getItem('cp_logged_in') === 'true') {
  showApp(true);
}

document.getElementById('fillDemoBtn').addEventListener('click', () => {
  document.getElementById('loginUser').value = 'admin@cloudpulse.io';
  document.getElementById('loginPass').value = 'cloudpulse123';
});

document.getElementById('loginForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const user = document.getElementById('loginUser').value.trim();
  const pass = document.getElementById('loginPass').value;

  if (user === 'admin@cloudpulse.io' && pass === 'cloudpulse123') {
    sessionStorage.setItem('cp_logged_in', 'true');
    loginError.hidden = true;
    showApp(true);
    addLog('User signed in as admin@cloudpulse.io');
  } else {
    loginError.hidden = false;
  }
});

document.getElementById('logoutBtn').addEventListener('click', () => {
  sessionStorage.removeItem('cp_logged_in');
  showApp(false);
});

// Navigation Tabs
document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('view-' + btn.dataset.view).classList.add('active');
  });
});

// Logging & Alerts
function addLog(message) {
  if (logsPaused) return;
  logs.unshift(`[${nowTime()}] ${message}`);
  if (logs.length > 80) logs.pop();
  renderLogs();
}

function addAlert(serverName, status, load) {
  alerts.unshift({
    time: nowTime(),
    server: serverName,
    status,
    load: Math.round(load)
  });
  if (alerts.length > 30) alerts.pop();
  renderAlerts();
}

function renderLogs() {
  const box = document.getElementById('logBox');
  const filtered = logs.filter((line) => line.toLowerCase().includes(searchText));
  box.innerHTML = filtered.map((line) => `<div class="log-line">${line}</div>`).join('');
}

function renderAlerts() {
  document.getElementById('alertBadge').textContent = alerts.length;
  const recentEl = document.getElementById('recentAlertsList');
  const fullEl = document.getElementById('fullAlertsList');

  if (alerts.length === 0) {
    recentEl.innerHTML = '<p class="muted">No alerts yet. All systems normal.</p>';
    fullEl.innerHTML = '<p class="muted">No alerts recorded yet.</p>';
    return;
  }

  const makeRow = (a) => `
    <div class="alert-row">
      <span><strong>${a.server}</strong> reached ${a.load}% load</span>
      <div>
        <span class="pill ${a.status}">${statusText(a.status)}</span>
        <span class="muted small" style="margin-left:8px;">${a.time}</span>
      </div>
    </div>
  `;

  recentEl.innerHTML = alerts.slice(0, 4).map(makeRow).join('');
  fullEl.innerHTML = alerts.map(makeRow).join('');
}

// Render Dashboard
function renderOverview() {
  const avgLoad = Math.round(servers.reduce((sum, s) => sum + s.load, 0) / (servers.length || 1));
  const heroStatus = getStatus(avgLoad);

  document.getElementById('heroLoad').textContent = `${avgLoad}%`;
  const heroPill = document.getElementById('heroStatus');
  heroPill.textContent = statusText(heroStatus);
  heroPill.className = `pill ${heroStatus}`;

  const heroBar = document.getElementById('heroBar');
  heroBar.style.width = `${avgLoad}%`;
  heroBar.className = `progress-fill ${heroStatus}`;

  // Sidebar status
  const sideStatus = document.getElementById('sidebarStatus');
  sideStatus.textContent = statusText(heroStatus);
  sideStatus.className = `status-text ${heroStatus}`;
  document.getElementById('sidebarBar').style.width = `${avgLoad}%`;
  document.getElementById('sidebarBar').className = `progress-fill ${heroStatus}`;
  document.getElementById('onlineCount').textContent = `${servers.length}/${servers.length}`;

  // Metric cards
  const metricsGrid = document.getElementById('metricsGrid');
  metricsGrid.innerHTML = Object.keys(thresholds).map((key) => {
    const t = thresholds[key];
    const val = Math.round(metrics[key]);
    const pct = key === 'net' ? Math.round((val / 500) * 100) : val;
    const st = getStatus(val, t.warn, t.crit);
    return `
      <div class="metric-card">
        <div class="metric-head">
          <span>${t.label}</span>
          <span class="pill ${st}">${statusText(st)}</span>
        </div>
        <div class="metric-val">${val}${t.unit}</div>
        <div class="progress-track">
          <div class="progress-fill ${st}" style="width:${clamp(pct, 0, 100)}%"></div>
        </div>
      </div>
    `;
  }).join('');
}

function renderServers() {
  const cluster = document.getElementById('clusterFilter').value;
  const tbody = document.getElementById('serverTableBody');

  const visible = servers.filter((s) => {
    const matchCluster = cluster === 'all' || s.cluster === cluster;
    const matchSearch = s.name.toLowerCase().includes(searchText) || s.region.toLowerCase().includes(searchText);
    return matchCluster && matchSearch;
  });

  tbody.innerHTML = visible.map((s) => {
    const st = getStatus(s.load, thresholds.cpu.warn, thresholds.cpu.crit);
    return `
      <tr>
        <td><strong>${s.name}</strong></td>
        <td>${s.cluster}</td>
        <td>${s.region}</td>
        <td>${Math.round(s.load)}%</td>
        <td>${s.latency} ms</td>
        <td><span class="pill ${st}">${statusText(st)}</span></td>
        <td><button class="btn btn-light btn-sm" onclick="removeServer('${s.name}')">Remove</button></td>
      </tr>
    `;
  }).join('');

  // Servers View Cards
  const cardGrid = document.getElementById('serversCardGrid');
  const cardFiltered = servers.filter((s) => {
    const st = getStatus(s.load, thresholds.cpu.warn, thresholds.cpu.crit);
    const matchFilter = serverFilter === 'all' || st === serverFilter;
    const matchSearch = s.name.toLowerCase().includes(searchText);
    return matchFilter && matchSearch;
  });

  cardGrid.innerHTML = cardFiltered.map((s) => {
    const st = getStatus(s.load, thresholds.cpu.warn, thresholds.cpu.crit);
    return `
      <div class="server-card">
        <div class="server-card-top">
          <strong>${s.name}</strong>
          <span class="pill ${st}">${statusText(st)}</span>
        </div>
        <p class="muted">${s.cluster} · ${s.region}</p>
        <p style="margin: 8px 0 6px; font-size: 13px;">Load: <strong>${Math.round(s.load)}%</strong> · Latency: ${s.latency} ms</p>
        <div class="progress-track">
          <div class="progress-fill ${st}" style="width:${Math.round(s.load)}%"></div>
        </div>
      </div>
    `;
  }).join('');
}

function renderSettings() {
  const grid = document.getElementById('settingsGrid');
  grid.innerHTML = Object.keys(thresholds).map((key) => {
    const t = thresholds[key];
    return `
      <div class="card">
        <h3 style="font-size:15px; margin-bottom:10px;">${t.label} (${t.unit})</h3>
        <div class="field">
          <label>Warning Threshold</label>
          <input type="number" value="${t.warn}" onchange="updateThreshold('${key}', 'warn', this.value)">
        </div>
        <div class="field">
          <label>Critical Threshold</label>
          <input type="number" value="${t.crit}" onchange="updateThreshold('${key}', 'crit', this.value)">
        </div>
      </div>
    `;
  }).join('');
}

// Global Actions
window.removeServer = function (name) {
  servers = servers.filter((s) => s.name !== name);
  localStorage.setItem('cp_servers', JSON.stringify(servers));
  addLog(`Removed server ${name}`);
  renderOverview();
  renderServers();
};

window.updateThreshold = function (key, type, value) {
  thresholds[key][type] = Number(value);
  localStorage.setItem('cp_thresholds', JSON.stringify(thresholds));
  renderOverview();
  renderServers();
};

// Event Listeners
document.getElementById('clusterFilter').addEventListener('change', renderServers);

document.getElementById('searchInput').addEventListener('input', (e) => {
  searchText = e.target.value.trim().toLowerCase();
  renderServers();
  renderLogs();
});

document.getElementById('serverFilterBtns').addEventListener('click', (e) => {
  if (!e.target.dataset.filter) return;
  serverFilter = e.target.dataset.filter;
  document.querySelectorAll('#serverFilterBtns .btn').forEach((b) => b.classList.remove('active'));
  e.target.classList.add('active');
  renderServers();
});

document.getElementById('spikeBtn').addEventListener('click', () => {
  const target = servers[Math.floor(Math.random() * servers.length)];
  if (!target) return;
  target.load = 92;
  metrics.cpu = 91;
  addAlert(target.name, 'crit', target.load);
  addLog(`ALERT: Simulated CPU spike on ${target.name} (92%)`);
  renderOverview();
  renderServers();
});

document.getElementById('healthCheckBtn').addEventListener('click', () => {
  addLog('Manual health check passed for all ' + servers.length + ' nodes.');
  alert('Health check complete! All ' + servers.length + ' nodes responded.');
});

document.getElementById('clearAlertsBtn').addEventListener('click', () => { alerts = []; renderAlerts(); });
document.getElementById('clearAlertsFullBtn').addEventListener('click', () => { alerts = []; renderAlerts(); });

document.getElementById('pauseLogsBtn').addEventListener('click', (e) => {
  logsPaused = !logsPaused;
  e.target.textContent = logsPaused ? 'Resume' : 'Pause';
});

document.getElementById('clearLogsBtn').addEventListener('click', () => {
  logs = [];
  renderLogs();
});

document.getElementById('resetSettingsBtn').addEventListener('click', () => {
  thresholds = structuredClone(DEFAULT_THRESHOLDS);
  localStorage.removeItem('cp_thresholds');
  renderSettings();
  renderOverview();
  renderServers();
});

// Add Server Modal
const modal = document.getElementById('addServerModal');
document.getElementById('openModalBtn').addEventListener('click', () => { modal.hidden = false; });
document.getElementById('closeModalBtn').addEventListener('click', () => { modal.hidden = true; });
document.getElementById('cancelModalBtn').addEventListener('click', () => { modal.hidden = true; });

document.getElementById('addServerForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = document.getElementById('srvName').value.trim();
  const cluster = document.getElementById('srvCluster').value;
  const region = document.getElementById('srvRegion').value;
  if (!name) return;

  servers.push({ name, cluster, region, load: 25, latency: 15 });
  localStorage.setItem('cp_servers', JSON.stringify(servers));
  addLog(`Added new server: ${name} (${cluster})`);
  e.target.reset();
  modal.hidden = true;
  renderOverview();
  renderServers();
});

// Live Telemetry Loop (every 2 seconds)
function tick() {
  document.getElementById('clock').textContent = nowTime();

  metrics.cpu = clamp(metrics.cpu + (Math.random() - 0.5) * 8, 10, 96);
  metrics.mem = clamp(metrics.mem + (Math.random() - 0.5) * 5, 20, 95);
  metrics.disk = clamp(metrics.disk + (Math.random() - 0.5) * 2, 25, 92);
  metrics.net = clamp(metrics.net + (Math.random() - 0.5) * 35, 20, 480);

  servers.forEach((s) => {
    const prevStatus = getStatus(s.load, thresholds.cpu.warn, thresholds.cpu.crit);
    s.load = clamp(s.load + (Math.random() - 0.5) * 10, 8, 97);
    s.latency = Math.round(clamp(s.latency + (Math.random() - 0.5) * 6, 5, 120));
    const newStatus = getStatus(s.load, thresholds.cpu.warn, thresholds.cpu.crit);

    if (newStatus !== 'ok' && newStatus !== prevStatus) {
      addAlert(s.name, newStatus, s.load);
      addLog(`${statusText(newStatus).toUpperCase()}: ${s.name} load at ${Math.round(s.load)}%`);
    }
  });

  renderOverview();
  renderServers();
}

// Initial Render
renderSettings();
renderAlerts();
addLog('CloudPulse monitoring started.');
tick();
setInterval(tick, 2000);
