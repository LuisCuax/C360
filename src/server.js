require('dotenv').config();
const http = require('http');
const path = require('path');
const express = require('express');
const cors = require('cors');
const { Server } = require('socket.io');

const { loadAllCaches, getAllCatalogs } = require('./services/cacheService');
const authRoutes = require('./routes/authRoutes');
const adminRoutes = require('./routes/adminRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const usuariosRoutes = require('./routes/usuariosRoutes');
const interaccionesRoutes = require('./routes/interaccionesRoutes');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
  },
});

app.use(cors());
app.use(express.json());

// Adjuntar instancia io a cada request para emitir eventos desde rutas REST
app.use((req, _res, next) => {
  req.io = io;
  next();
});

// Rutas REST API
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/usuarios', usuariosRoutes);
app.use('/api/interacciones', interaccionesRoutes);

app.get('/api/catalogos', (_req, res) => {
  return res.json(getAllCatalogs());
});

app.get('/api/cache/refresh', async (_req, res) => {
  try {
    const counts = await loadAllCaches();
    return res.json({ message: 'Caché de catálogos actualizada', counts });
  } catch (err) {
    console.error('[Cache] Error refrescando caché:', err);
    return res.status(500).json({ error: 'Error refrescando caché' });
  }
});

// Servir frontend estático
app.use(express.static(path.join(__dirname, '..', 'public')));

io.on('connection', (socket) => {
  console.log(`[Socket.io] Cliente conectado: ${socket.id}`);
  socket.on('disconnect', () => {
    console.log(`[Socket.io] Cliente desconectado: ${socket.id}`);
  });
});

const PORT = process.env.PORT || 3000;

async function startServer() {
  try {
    await loadAllCaches();
    server.listen(PORT, () => {
      console.log(`[Server] Community 360 ejecutándose en http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('[Server] Error fatal al iniciar:', err);
    process.exit(1);
  }
}

startServer();
