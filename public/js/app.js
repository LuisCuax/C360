const API_BASE = '/api';
const TOKEN_KEY = 'c360_token';
const ADMIN_KEY = 'c360_admin';
const THEME_KEY = 'c360_theme';

const PALETTE = ['#6c63ff', '#00d2d3', '#2ecc71', '#f39c12', '#e74c3c', '#a855f7'];

let socket = null;
let currentView = 'dashboard';
let analyticsLoaded = false;

let catalogos = {
  canales: [],
  tipos_interaccion: [],
  temas: [],
  dispositivos: [],
  ubicaciones: [],
  etiquetas: [],
};

let allInteracciones = [];
let interCurrentPage = 1;
let interTotalPages = 1;
let interTotalItems = 0;
const interPageSize = 10;
let editingInteraccionId = null;

let userCurrentPage = 1;
let userTotalPages = 1;
let horasMetadata = [];
let currentPeriodo = 'all';

const charts = {
  canales: null,
  estatus: null,
  horas: null,
  sentimientoCanal: null,
  temas: null,
  dispositivos: null,
  edades: null,
  intereses: null,
};

// --- Helpers ---
function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

function getCurrentAdmin() {
  try {
    return JSON.parse(localStorage.getItem(ADMIN_KEY) || '{}');
  } catch {
    return {};
  }
}

function showToast(msg, tipo = 'info', duration = 3500) {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast toast-${tipo}`;
  toast.textContent = msg;
  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, duration);
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDate(isoStr) {
  if (!isoStr) return 'N/A';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return isoStr;
  return d.toLocaleString('es-MX', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

function sentimientoClass(val) {
  const n = Number(val);
  if (n > 0.15) return 'sentimiento-pos';
  if (n < -0.15) return 'sentimiento-neg';
  return 'sentimiento-neu';
}

async function apiRequest(path, options = {}) {
  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401) {
    logout();
    throw new Error('Sesión expirada o no autorizada');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Error HTTP ${res.status}`);
  }
  return data;
}

// --- Tema Oscuro / Claro ---
function initTheme() {
  const saved = localStorage.getItem(THEME_KEY) || 'dark';
  document.documentElement.setAttribute('data-theme', saved);
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || 'dark';
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem(THEME_KEY, next);
}

// --- Navegación entre Vistas ---
function switchView(viewName) {
  currentView = viewName;
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });
  document.querySelectorAll('.view-section').forEach((sec) => {
    sec.classList.toggle('hidden', sec.id !== `view-${viewName}`);
  });

  if (viewName === 'analitica' && !analyticsLoaded) {
    loadAnalitica().catch((e) => showToast(e.message, 'error'));
  }
  if (viewName === 'config') {
    initConfigView();
  }
}

// --- Autenticación ---
function logout() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(ADMIN_KEY);
  if (socket) {
    socket.disconnect();
    socket = null;
  }
  window.location.reload();
}

async function handleLogin(e) {
  e.preventDefault();
  const correo = document.getElementById('login-correo').value.trim();
  const password = document.getElementById('login-password').value;
  const errEl = document.getElementById('login-error');
  const btn = document.getElementById('btn-login-submit');

  errEl.classList.add('hidden');
  btn.disabled = true;

  try {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ correo, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Error al iniciar sesión');
    }

    localStorage.setItem(TOKEN_KEY, data.token);
    localStorage.setItem(ADMIN_KEY, JSON.stringify(data.admin || {}));
    showApp();
    await initApp();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  } finally {
    btn.disabled = false;
  }
}

function showApp() {
  document.getElementById('login-overlay').classList.add('hidden');
  document.getElementById('app-wrapper').classList.remove('hidden');
  const admin = getCurrentAdmin();
  document.getElementById('admin-name').textContent = admin.nombre || admin.correo || 'Admin';
  document.getElementById('admin-role-badge').textContent = admin.rol || 'admin';
}

function copyToken() {
  const token = getToken();
  if (!token) {
    showToast('No hay token disponible', 'error');
    return;
  }
  navigator.clipboard.writeText(token).then(
    () => showToast('Token JWT copiado al portapapeles', 'success'),
    () => showToast('No se pudo copiar el token', 'error')
  );
}

// --- Catálogos ---
function populateSelect(selectId, items, idKey, labelKey, defaultOption = null) {
  const select = document.getElementById(selectId);
  if (!select) return;
  select.innerHTML = '';
  if (defaultOption !== null) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = defaultOption;
    select.appendChild(opt);
  }
  items.forEach((item) => {
    const opt = document.createElement('option');
    opt.value = item[idKey];
    opt.textContent = item[labelKey];
    select.appendChild(opt);
  });
}

async function loadCatalogos() {
  catalogos = await apiRequest('/catalogos');
  populateSelect('filtro-canal', catalogos.canales, 'id_canal', 'nombre', 'Todos los canales');
  populateSelect('filtro-tema', catalogos.temas, 'id_tema', 'nombre', 'Todos los temas');
  populateSelect('filtro-tipo', catalogos.tipos_interaccion, 'id_tipo', 'nombre', 'Todos los tipos');

  populateSelect('input-id-canal', catalogos.canales, 'id_canal', 'nombre');
  populateSelect('input-id-tema', catalogos.temas, 'id_tema', 'nombre');
  populateSelect('input-id-tipo', catalogos.tipos_interaccion, 'id_tipo', 'nombre');
  populateSelect('input-id-dispositivo', catalogos.dispositivos, 'id_dispositivo', 'nombre');
}

// --- Chart Helper ---
const verticalCrosshairPlugin = {
  id: 'verticalCrosshair',
  afterDraw(chart) {
    if (chart.config.type !== 'line') return;
    const active = chart.tooltip?.getActiveElements?.() || [];
    if (!active.length) return;
    const x = active[0].element.x;
    const { top, bottom } = chart.chartArea;
    const { ctx } = chart;
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([3, 4]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(155, 155, 180, 0.45)';
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
    ctx.stroke();
    ctx.restore();
  },
};

function renderChart(key, canvasId, type, labels, values, extraOptions = {}, datasetLabel = 'Cantidad') {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  if (charts[key]) {
    charts[key].data.labels = labels;
    charts[key].data.datasets[0].data = values;
    charts[key].update();
    return;
  }

  let lineGradient = null;
  if (type === 'line') {
    lineGradient = ctx.createLinearGradient(0, 0, 0, 260);
    lineGradient.addColorStop(0, 'rgba(108, 99, 255, 0.35)');
    lineGradient.addColorStop(1, 'rgba(108, 99, 255, 0.0)');
  }

  charts[key] = new Chart(ctx, {
    type,
    plugins: type === 'line' ? [verticalCrosshairPlugin] : [],
    data: {
      labels,
      datasets: [
        {
          label: datasetLabel,
          data: values,
          backgroundColor: type === 'line' ? lineGradient : PALETTE,
          borderColor: type === 'line' ? '#6c63ff' : 'transparent',
          borderWidth: type === 'line' ? 2 : 0,
          fill: type === 'line',
          tension: type === 'line' ? 0.38 : 0,
          pointRadius: type === 'line' ? 0 : undefined,
          pointHoverRadius: type === 'line' ? 5 : undefined,
          pointHoverBackgroundColor: type === 'line' ? '#6c63ff' : undefined,
          pointHoverBorderColor: type === 'line' ? '#ffffff' : undefined,
          pointHoverBorderWidth: type === 'line' ? 2 : undefined,
          pointHitRadius: type === 'line' ? 18 : undefined,
          borderRadius: type === 'bar' ? 6 : 0,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: type === 'doughnut' || type === 'pie',
          labels: { color: '#9b9bb4' },
        },
      },
      ...extraOptions,
    },
  });
}

const AXIS_OPTIONS = {
  scales: {
    x: { ticks: { color: '#9b9bb4' }, grid: { color: 'rgba(155,155,180,0.1)' } },
    y: { ticks: { color: '#9b9bb4' }, grid: { color: 'rgba(155,155,180,0.1)' } },
  },
};

// --- Dashboard Principal (Compacto) ---
async function loadDashboard() {
  const data = await apiRequest('/dashboard/resumen');
  document.getElementById('kpi-total-usuarios').textContent = data.totalUsuarios ?? 0;
  document.getElementById('kpi-en-riesgo').textContent = data.enRiesgo ?? 0;
  document.getElementById('kpi-total-interacciones').textContent = data.totalInteracciones ?? 0;
  document.getElementById('kpi-sentimiento').textContent = Number(data.sentimientoPromedio || 0).toFixed(2);

  renderChart(
    'canales',
    'chartCanales',
    'bar',
    (data.distribucionCanal || []).map((d) => d.nombre),
    (data.distribucionCanal || []).map((d) => d.count),
    AXIS_OPTIONS
  );

  renderChart(
    'estatus',
    'chartEstatus',
    'pie',
    (data.distribucionEstatus || []).map((d) => d.nombre),
    (data.distribucionEstatus || []).map((d) => d.count)
  );
}

function renderDashboardRecientes() {
  const tbody = document.getElementById('tbody-dashboard-recientes');
  if (!tbody) return;
  const recientes = allInteracciones.slice(0, 5);
  if (!recientes.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Sin actividad reciente.</td></tr>';
    return;
  }

  tbody.innerHTML = recientes
    .map((item) => {
      const sent = Number(item.sentimiento || 0).toFixed(2);
      return `
        <tr>
          <td><strong>${escapeHtml(item.id_usuario)}</strong></td>
          <td>${escapeHtml(item.canal)}</td>
          <td>${escapeHtml(item.tipo)}</td>
          <td>${escapeHtml(item.tema)}</td>
          <td class="${sentimientoClass(item.sentimiento)}">${sent}</td>
          <td>${formatDate(item.timestamp_utc)}</td>
        </tr>
      `;
    })
    .join('');
}

// --- Analítica ---
async function loadAnalitica(periodoOverride = null) {
  if (periodoOverride) currentPeriodo = periodoOverride;
  const periodo = currentPeriodo;
  const data = await apiRequest(`/dashboard/analitica?periodo=${encodeURIComponent(periodo)}`);
  analyticsLoaded = true;

  const p = data.resumenParticipacion || {};
  document.getElementById('ana-prom-mensajes').textContent = p.promedioMensajes30d ?? 0;
  document.getElementById('ana-prom-interacciones-30d').textContent = p.promedioInteracciones30d ?? 0;
  document.getElementById('ana-prom-publicaciones-30d').textContent = p.promedioPublicaciones30d ?? 0;
  document.getElementById('ana-prom-interacciones-persona').textContent = p.promedioInteraccionesPorPersona ?? 0;
  document.getElementById('ana-pais-popular').textContent = p.paisMasPopular || 'N/A';

  const horaCountEl = document.getElementById('ana-hora-count');
  horasMetadata = data.interaccionesPorFecha || [];
  if (horaCountEl) {
    const rangoTexto =
      horasMetadata.length > 0
        ? ` · ${horasMetadata[0].fecha} a ${horasMetadata[horasMetadata.length - 1].fecha}`
        : '';
    horaCountEl.textContent = `${data.totalInteraccionesPeriodo ?? 0} interacciones${rangoTexto}`;
  }

  const detalleEl = document.getElementById('ana-hora-detalle');
  if (detalleEl) detalleEl.classList.add('hidden');

  const horasOptions = {
    interaction: {
      mode: 'index',
      intersect: false,
    },
    scales: {
      x: {
        border: { display: false },
        ticks: { color: '#9b9bb4', maxTicksLimit: 8, maxRotation: 0 },
        grid: { display: false },
      },
      y: {
        beginAtZero: true,
        border: { display: false },
        ticks: { color: '#9b9bb4', precision: 0, maxTicksLimit: 5 },
        grid: { color: 'rgba(155, 155, 180, 0.08)' },
      },
    },
    onClick: (_event, elements) => {
      if (!elements || !elements.length) return;
      const idx = elements[0].index;
      const info = horasMetadata[idx];
      if (!info || !detalleEl) return;

      detalleEl.innerHTML = `Fecha: <strong>${escapeHtml(info.fecha)}</strong> · <strong>${info.count}</strong> interacciones · Hora pico: <strong>${escapeHtml(info.horaPico)}</strong> · Sentimiento prom.: <strong>${Number(info.sentimientoPromedio || 0).toFixed(2)}</strong>`;
      detalleEl.classList.remove('hidden');
    },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: 'rgba(26, 29, 46, 0.94)',
        borderColor: 'rgba(108, 99, 255, 0.35)',
        borderWidth: 1,
        padding: 10,
        displayColors: false,
        callbacks: {
          title: (items) => (items.length ? items[0].label : ''),
          label: (ctx) => `${ctx.parsed.y} interacciones`,
          afterLabel: (ctx) => {
            const info = horasMetadata[ctx.dataIndex];
            if (!info) return '';
            return `Hora pico: ${info.horaPico} · Sentimiento: ${Number(info.sentimientoPromedio || 0).toFixed(2)}`;
          },
        },
      },
    },
  };

  renderChart(
    'horas',
    'chartHoras',
    'line',
    horasMetadata.map((d) => d.fecha),
    horasMetadata.map((d) => d.count),
    horasOptions,
    'Interacciones'
  );

  renderChart(
    'sentimientoCanal',
    'chartSentimientoCanal',
    'bar',
    (data.sentimientoPorCanal || []).map((d) => d.nombre),
    (data.sentimientoPorCanal || []).map((d) => d.promedio),
    AXIS_OPTIONS,
    'Sentimiento promedio'
  );

  renderChart(
    'temas',
    'chartTemas',
    'doughnut',
    (data.distribucionTema || []).map((d) => d.nombre),
    (data.distribucionTema || []).map((d) => d.count)
  );

  renderChart(
    'dispositivos',
    'chartDispositivos',
    'bar',
    (data.distribucionDispositivo || []).map((d) => d.nombre),
    (data.distribucionDispositivo || []).map((d) => d.count),
    { indexAxis: 'y', ...AXIS_OPTIONS }
  );

  const paises = data.distribucionPais || [];
  renderChart(
    'paises',
    'chartPaises',
    'bar',
    paises.map((d) => d.nombre),
    paises.map((d) => d.count),
    { indexAxis: 'y', ...AXIS_OPTIONS },
    'Usuarios'
  );

  renderChart(
    'edades',
    'chartEdades',
    'pie',
    (data.distribucionRangoEdad || []).map((d) => d.nombre),
    (data.distribucionRangoEdad || []).map((d) => d.count)
  );

  renderChart(
    'intereses',
    'chartIntereses',
    'bar',
    (data.topIntereses || []).map((d) => d.nombre),
    (data.topIntereses || []).map((d) => d.count),
    { indexAxis: 'y', ...AXIS_OPTIONS }
  );

  const cloud = document.getElementById('ana-top-etiquetas');
  const tags = data.topEtiquetas || [];
  cloud.innerHTML = tags.length
    ? tags.map((t) => `<span class="tag-badge">#${escapeHtml(t.nombre)} (${t.count})</span>`).join('')
    : '<span class="section-subtitle">No hay etiquetas registradas.</span>';
}

// --- Interacciones (Vista Usuarios) ---
async function loadInteracciones(resetPage = true) {
  if (resetPage) interCurrentPage = 1;
  const params = new URLSearchParams({
    page: interCurrentPage,
    limit: interPageSize,
  });
  const canal = document.getElementById('filtro-canal').value;
  const tema = document.getElementById('filtro-tema').value;
  const tipo = document.getElementById('filtro-tipo').value;
  const usuario = document.getElementById('filtro-usuario').value.trim();

  if (canal) params.set('id_canal', canal);
  if (tema) params.set('id_tema', tema);
  if (tipo) params.set('id_tipo', tipo);
  if (usuario) params.set('id_usuario', usuario);

  const data = await apiRequest(`/interacciones?${params.toString()}`);
  allInteracciones = data.items || [];
  interTotalPages = data.totalPages || 1;
  interTotalItems = data.total ?? allInteracciones.length;
  renderTablaInteracciones();
  if (interCurrentPage === 1) {
    renderDashboardRecientes();
  }
}

function renderTablaInteracciones() {
  const tbody = document.getElementById('tbody-interacciones');
  const slice = allInteracciones.slice(0, interPageSize);

  document.getElementById('inter-page-info').textContent = `Página ${interCurrentPage} de ${interTotalPages} (${interTotalItems} total)`;
  document.getElementById('btn-inter-prev').disabled = interCurrentPage <= 1;
  document.getElementById('btn-inter-next').disabled = interCurrentPage >= interTotalPages;

  if (!slice.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="empty-cell">No se encontraron interacciones.</td></tr>';
    return;
  }

  tbody.innerHTML = slice
    .map((item) => {
      const tagsHtml = (item.etiquetas || [])
        .map((tag) => `<span class="tag-badge">${escapeHtml(tag)}</span>`)
        .join('');
      const sent = Number(item.sentimiento || 0).toFixed(2);
      return `
        <tr data-id="${escapeHtml(item.id_interaccion)}">
          <td><strong>${escapeHtml(item.id_usuario)}</strong></td>
          <td>${escapeHtml(item.canal)}</td>
          <td>${escapeHtml(item.tipo)}</td>
          <td>${escapeHtml(item.tema)}</td>
          <td>${escapeHtml(item.texto || '—')}</td>
          <td class="${sentimientoClass(item.sentimiento)}">${sent}</td>
          <td>${tagsHtml || '—'}</td>
          <td>
            <button type="button" class="btn btn-secondary btn-sm btn-edit-inter" data-id="${escapeHtml(item.id_interaccion)}">Editar</button>
            <button type="button" class="btn btn-danger btn-sm btn-del-inter" data-id="${escapeHtml(item.id_interaccion)}">Eliminar</button>
          </td>
        </tr>
      `;
    })
    .join('');
}

function openModalCrear() {
  editingInteraccionId = null;
  document.getElementById('modal-titulo').textContent = 'Nueva Interacción';
  document.getElementById('form-interaccion').reset();
  document.getElementById('input-id-usuario').disabled = false;
  document.getElementById('sentimiento-valor-label').textContent = '0.00';
  document.getElementById('modal-interaccion').classList.remove('hidden');
}

function openModalEditar(id) {
  const item = allInteracciones.find((i) => i.id_interaccion === id);
  if (!item) return;

  editingInteraccionId = id;
  document.getElementById('modal-titulo').textContent = 'Editar Interacción';
  document.getElementById('input-id-usuario').value = item.id_usuario;
  document.getElementById('input-id-usuario').disabled = true;
  document.getElementById('input-id-canal').value = item.id_canal;
  document.getElementById('input-id-tipo').value = item.id_tipo;
  document.getElementById('input-id-tema').value = item.id_tema;
  document.getElementById('input-id-dispositivo').value = item.id_dispositivo;
  document.getElementById('input-reacciones').value = item.reacciones_recibidas || 0;
  document.getElementById('input-texto').value = item.texto || '';
  document.getElementById('input-sentimiento').value = item.sentimiento || 0;
  document.getElementById('sentimiento-valor-label').textContent = Number(item.sentimiento || 0).toFixed(2);
  document.getElementById('input-etiquetas').value = (item.etiquetas || []).join(', ');
  document.getElementById('modal-interaccion').classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modal-interaccion').classList.add('hidden');
}

async function submitModal(e) {
  e.preventDefault();
  const payload = {
    id_usuario: document.getElementById('input-id-usuario').value.trim(),
    id_canal: Number(document.getElementById('input-id-canal').value),
    id_tipo: Number(document.getElementById('input-id-tipo').value),
    id_tema: Number(document.getElementById('input-id-tema').value),
    id_dispositivo: Number(document.getElementById('input-id-dispositivo').value),
    reacciones_recibidas: Number(document.getElementById('input-reacciones').value) || 0,
    texto: document.getElementById('input-texto').value.trim() || null,
    sentimiento: Number(document.getElementById('input-sentimiento').value),
    etiquetas: document
      .getElementById('input-etiquetas')
      .value.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  };

  try {
    if (editingInteraccionId) {
      await apiRequest(`/interacciones/${encodeURIComponent(editingInteraccionId)}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
    } else {
      await apiRequest('/interacciones', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }
    closeModal();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function eliminarInteraccion(id) {
  if (!window.confirm('¿Seguro que deseas eliminar esta interacción?')) return;
  try {
    await apiRequest(`/interacciones/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// --- Padrón de Usuarios ---
async function loadUsuarios() {
  const params = new URLSearchParams({ page: userCurrentPage, limit: 15 });
  const estatus = document.getElementById('filtro-estatus-usuario').value;
  const consentimiento = document.getElementById('filtro-consentimiento-usuario').value;
  const alias = document.getElementById('filtro-busqueda-usuario').value.trim();

  if (estatus) params.set('estatus', estatus);
  if (consentimiento) params.set('consentimiento_datos', consentimiento);
  if (alias) params.set('alias', alias);

  const data = await apiRequest(`/usuarios?${params.toString()}`);
  userTotalPages = data.totalPages || 1;
  document.getElementById('user-page-info').textContent = `Página ${data.page} de ${userTotalPages}`;
  document.getElementById('btn-user-prev').disabled = data.page <= 1;
  document.getElementById('btn-user-next').disabled = data.page >= userTotalPages;
  renderTablaUsuarios(data.items || []);
}

function renderTablaUsuarios(items) {
  const tbody = document.getElementById('tbody-usuarios');
  if (!items.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty-cell">No se encontraron usuarios.</td></tr>';
    return;
  }

  tbody.innerHTML = items
    .map((u) => {
      const noConsent = u.consentimiento_datos === false;
      const rowClass = noConsent ? 'sin-consentimiento' : '';
      const statusBadge = `<span class="badge-status badge-${escapeHtml(u.estatus)}">${escapeHtml(u.estatus)}</span>`;
      return `
        <tr class="${rowClass}">
          <td>${escapeHtml(u.id_usuario)}</td>
          <td><strong>${escapeHtml(u.alias)}</strong></td>
          <td>${escapeHtml(u.rango_edad || 'N/A')}</td>
          <td>${statusBadge}</td>
          <td class="col-ubicacion">${escapeHtml(u.ubicacion)}</td>
          <td>${escapeHtml(u.canal_principal)}</td>
          <td>${formatDate(u.ultima_actividad)}</td>
        </tr>
      `;
    })
    .join('');
}

// --- Configuración Superadmin ---
function initConfigView() {
  const admin = getCurrentAdmin();
  const isSuper = admin.rol === 'superadmin';
  document.getElementById('config-no-access').classList.toggle('hidden', isSuper);
  document.getElementById('config-superadmin-panel').classList.toggle('hidden', !isSuper);
  if (isSuper) {
    loadAdminUsers().catch((e) => showToast(e.message, 'error'));
  }
}

async function loadAdminUsers() {
  const data = await apiRequest('/admin/usuarios');
  const tbody = document.getElementById('tbody-admin-users');
  const items = data.items || [];

  if (!items.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">No hay cuentas registradas.</td></tr>';
    return;
  }

  const currentAdmin = getCurrentAdmin();
  tbody.innerHTML = items
    .map((a) => {
      const statusBadge = a.activo
        ? '<span class="badge-status badge-activo">Activo</span>'
        : '<span class="badge-status badge-inactivo">Inactivo</span>';
      const isSelf = a.id_admin === currentAdmin.id_admin;
      const actionBtn = isSelf
        ? '<span class="section-subtitle">Tu cuenta</span>'
        : `<button type="button" class="btn btn-secondary btn-sm btn-toggle-admin" data-id="${escapeHtml(a.id_admin)}" data-activo="${a.activo}">
             ${a.activo ? 'Desactivar' : 'Activar'}
           </button>`;
      return `
        <tr>
          <td><strong>${escapeHtml(a.nombre)}</strong></td>
          <td>${escapeHtml(a.correo)}</td>
          <td><span class="role-badge">${escapeHtml(a.rol)}</span></td>
          <td>${statusBadge}</td>
          <td>${formatDate(a.creado_en)}</td>
          <td>${actionBtn}</td>
        </tr>
      `;
    })
    .join('');
}

async function handleCreateAdmin(e) {
  e.preventDefault();
  const payload = {
    nombre: document.getElementById('admin-new-nombre').value.trim(),
    correo: document.getElementById('admin-new-correo').value.trim(),
    password: document.getElementById('admin-new-password').value,
    rol: document.getElementById('admin-new-rol').value,
  };

  try {
    await apiRequest('/admin/usuarios', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    document.getElementById('form-crear-admin').reset();
    showToast(`Cuenta creada para ${payload.correo}`, 'success');
    await loadAdminUsers();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function toggleAdminEstado(id, currentActivo) {
  try {
    await apiRequest(`/admin/usuarios/${encodeURIComponent(id)}/estado`, {
      method: 'PATCH',
      body: JSON.stringify({ activo: !currentActivo }),
    });
    showToast('Estado de cuenta actualizado', 'success');
    await loadAdminUsers();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function refreshServerCache() {
  try {
    await apiRequest('/cache/refresh');
    showToast('Caché de catálogos actualizada desde Appwrite', 'success');
    await loadCatalogos();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// --- Socket.io en Segundo Plano (sin indicador en pantalla principal) ---
function initSocket() {
  socket = io();

  socket.on('interaccion:creada', (data) => {
    allInteracciones = [data, ...allInteracciones.filter((i) => i.id_interaccion !== data.id_interaccion)];
    renderTablaInteracciones();
    renderDashboardRecientes();
    loadDashboard().catch(console.error);
    if (analyticsLoaded) loadAnalitica().catch(console.error);
    showToast(`Nueva interacción de ${data.id_usuario}`, 'success');
  });

  socket.on('interaccion:actualizada', (data) => {
    const idx = allInteracciones.findIndex((i) => i.id_interaccion === data.id_interaccion);
    if (idx !== -1) {
      allInteracciones[idx] = data;
    } else {
      allInteracciones.unshift(data);
    }
    renderTablaInteracciones();
    renderDashboardRecientes();
    loadDashboard().catch(console.error);
    if (analyticsLoaded) loadAnalitica().catch(console.error);
    showToast('Interacción actualizada en tiempo real', 'info');
  });

  socket.on('interaccion:eliminada', ({ id }) => {
    allInteracciones = allInteracciones.filter((i) => i.id_interaccion !== id);
    renderTablaInteracciones();
    renderDashboardRecientes();
    loadDashboard().catch(console.error);
    if (analyticsLoaded) loadAnalitica().catch(console.error);
    showToast('Interacción eliminada', 'info');
  });
}

// --- Inicialización ---
async function initApp() {
  try {
    await loadCatalogos();
    await Promise.all([loadDashboard(), loadInteracciones(), loadUsuarios()]);
    initSocket();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

document.addEventListener('DOMContentLoaded', () => {
  initTheme();

  // Navegación
  document.querySelectorAll('.nav-tab').forEach((tab) => {
    tab.addEventListener('click', () => switchView(tab.dataset.view));
  });
  document.getElementById('btn-ir-usuarios').addEventListener('click', () => switchView('usuarios'));

  // Auth & Navbar
  document.getElementById('login-form').addEventListener('submit', handleLogin);
  document.getElementById('btn-logout').addEventListener('click', logout);
  document.getElementById('btn-copy-token').addEventListener('click', copyToken);
  document.getElementById('btn-theme-toggle').addEventListener('click', toggleTheme);

  // Interacciones eventos
  document.getElementById('btn-nueva-interaccion').addEventListener('click', openModalCrear);
  document.getElementById('btn-cerrar-modal').addEventListener('click', closeModal);
  document.getElementById('btn-cancelar-modal').addEventListener('click', closeModal);
  document.getElementById('form-interaccion').addEventListener('submit', submitModal);
  document.getElementById('input-sentimiento').addEventListener('input', (e) => {
    document.getElementById('sentimiento-valor-label').textContent = Number(e.target.value).toFixed(2);
  });

  document.getElementById('btn-filtrar-interacciones').addEventListener('click', () => loadInteracciones().catch((e) => showToast(e.message, 'error')));
  document.getElementById('btn-limpiar-interacciones').addEventListener('click', () => {
    document.getElementById('filtro-canal').value = '';
    document.getElementById('filtro-tema').value = '';
    document.getElementById('filtro-tipo').value = '';
    document.getElementById('filtro-usuario').value = '';
    loadInteracciones().catch((e) => showToast(e.message, 'error'));
  });

  document.getElementById('btn-inter-prev').addEventListener('click', () => {
    if (interCurrentPage > 1) {
      interCurrentPage -= 1;
      loadInteracciones(false).catch((e) => showToast(e.message, 'error'));
    }
  });
  document.getElementById('btn-inter-next').addEventListener('click', () => {
    if (interCurrentPage < interTotalPages) {
      interCurrentPage += 1;
      loadInteracciones(false).catch((e) => showToast(e.message, 'error'));
    }
  });

  document.getElementById('tbody-interacciones').addEventListener('click', (e) => {
    const editBtn = e.target.closest('.btn-edit-inter');
    if (editBtn) openModalEditar(editBtn.dataset.id);
    const delBtn = e.target.closest('.btn-del-inter');
    if (delBtn) eliminarInteraccion(delBtn.dataset.id);
  });

  // Usuarios eventos
  document.getElementById('btn-filtrar-usuarios').addEventListener('click', () => {
    userCurrentPage = 1;
    loadUsuarios().catch((e) => showToast(e.message, 'error'));
  });
  document.getElementById('btn-user-prev').addEventListener('click', () => {
    if (userCurrentPage > 1) {
      userCurrentPage -= 1;
      loadUsuarios().catch((e) => showToast(e.message, 'error'));
    }
  });
  document.getElementById('btn-user-next').addEventListener('click', () => {
    if (userCurrentPage < userTotalPages) {
      userCurrentPage += 1;
      loadUsuarios().catch((e) => showToast(e.message, 'error'));
    }
  });

  // Configuración Superadmin
  document.getElementById('form-crear-admin').addEventListener('submit', handleCreateAdmin);
  document.getElementById('btn-refresh-cache').addEventListener('click', refreshServerCache);
  document.getElementById('filtro-periodo-hora').addEventListener('click', (e) => {
    const pill = e.target.closest('.periodo-pill');
    if (!pill) return;
    document.querySelectorAll('#filtro-periodo-hora .periodo-pill').forEach((p) => p.classList.remove('active'));
    pill.classList.add('active');
    loadAnalitica(pill.dataset.periodo).catch((err) => showToast(err.message, 'error'));
  });
  document.getElementById('tbody-admin-users').addEventListener('click', (e) => {
    const btn = e.target.closest('.btn-toggle-admin');
    if (btn) {
      toggleAdminEstado(btn.dataset.id, btn.dataset.activo === 'true');
    }
  });

  if (getToken()) {
    showApp();
    initApp();
  }
});
