# Community 360 — Dashboard Analítico en Tiempo Real

Consulta la [documentación técnica](docs/DOCUMENTACION_TECNICA.md) para arquitectura, esquema Appwrite, API, configuración, carga de datos y despliegue.

Aplicación web Full-Stack conectada a **Appwrite Databases** bajo un esquema documental normalizado en **Tercera Forma Normal (3FN)**, con actualizaciones en tiempo real mediante **Socket.io**, autenticación **JWT** y caché de catálogos en RAM.

## Stack Tecnológico

- **Backend:** Node.js, Express, `node-appwrite`, `socket.io`, `jsonwebtoken`, `bcryptjs`, `cors`, `dotenv`
- **Frontend:** HTML5, CSS3 (tema oscuro/claro responsivo), JavaScript Vanilla (ES6+), `Chart.js` v4 (CDN), cliente `socket.io`

## Estructura del Proyecto

```text
c360/
├── public/
│   ├── css/styles.css             # Estilos del dashboard (tema oscuro/claro)
│   ├── js/app.js                  # Lógica SPA, Chart.js, Socket.io y CRUD
│   └── index.html                 # Interfaz principal
├── src/
│   ├── config/appwrite.js         # Cliente y helper de paginación de Appwrite
│   ├── middlewares/
│   │   └── authMiddleware.js      # Verificación de JWT Bearer
│   ├── routes/
│   │   ├── authRoutes.js          # /api/auth/login y /api/auth/seed-admin
│   │   ├── dashboardRoutes.js     # /api/dashboard/resumen
│   │   ├── interaccionesRoutes.js # CRUD /api/interacciones + Socket.io
│   │   └── usuariosRoutes.js      # /api/usuarios con privacidad geográfica
│   ├── scripts/
│   │   └── seedAdmin.js           # CLI para crear el primer administrador
│   ├── services/
│   │   └── cacheService.js        # Caché en RAM de los 6 catálogos
│   └── server.js                  # Servidor Express + Socket.io
├── .env.example                   # Plantilla de variables de entorno
├── .gitignore
└── package.json
```

## Requisitos Previos

- **Node.js** >= 18
- Proyecto en **Appwrite** (Cloud o Self-Hosted) con la base de datos y las 10 colecciones 3FN creadas
- API Key de Appwrite con permisos de lectura/escritura en Databases (`documents.read`, `documents.write`)

## Instalación Paso a Paso

1. **Instalar dependencias:**
   ```bash
   npm install
   ```

2. **Configurar variables de entorno:**
   Copia `.env.example` a `.env` y completa tus credenciales de Appwrite:
   ```bash
   cp .env.example .env
   ```

3. **Crear el primer administrador** (elige una de las dos opciones):
   - **Opción A (CLI):**
     ```bash
     npm run seed:admin -- --correo=admin@c360.com --nombre="Admin Principal" --password=MiPassword123 --rol=superadmin
     ```
   - **Opción B (Endpoint HTTP):**
     Envía un `POST /api/auth/seed-admin` con el header `x-seed-key` igual a tu `ADMIN_SEED_KEY` del `.env`.

4. **Ejecutar el servidor:**
   ```bash
   npm run dev
   ```
   Abre `http://localhost:3000` en tu navegador.

## Variables de Entorno (`.env`)

| Variable | Descripción | Ejemplo |
| :--- | :--- | :--- |
| `PORT` | Puerto HTTP del servidor | `3000` |
| `APPWRITE_ENDPOINT` | URL del API de Appwrite | `https://cloud.appwrite.io/v1` |
| `APPWRITE_PROJECT_ID` | ID del proyecto en Appwrite | `674a1b2c3d4e5f` |
| `APPWRITE_API_KEY` | API Key secreta del servidor | `standard_abc123...` |
| `APPWRITE_DATABASE_ID` | ID de la base de datos en Appwrite | `community360` |
| `JWT_SECRET` | Clave secreta para firmar tokens JWT | `mi_secreto_super_seguro_2026` |
| `JWT_EXPIRES_IN` | Tiempo de expiración del token JWT | `8h` |
| `ADMIN_SEED_KEY` | Clave para proteger `POST /api/auth/seed-admin` | `seed_clave_secreta` |

## Endpoints de la API (`/api`)

### Autenticación

- **`POST /api/auth/login`**
  ```json
  {
    "correo": "admin@c360.com",
    "password": "MiPassword123"
  }
  ```
- **`POST /api/auth/seed-admin`** (Header: `x-seed-key: <ADMIN_SEED_KEY>`)
  ```json
  {
    "correo": "admin@c360.com",
    "nombre": "Admin Principal",
    "password": "MiPassword123",
    "rol": "superadmin"
  }
  ```

### Catálogos y Dashboard

- `GET /api/catalogos` — Devuelve los 6 catálogos cacheados en RAM.
- `GET /api/cache/refresh` — Recarga los 6 catálogos desde Appwrite hacia RAM.
- `GET /api/dashboard/resumen` — KPIs globales y distribuciones *(requiere Bearer JWT)*.

### Usuarios

- `GET /api/usuarios?estatus=activo&page=1&limit=20` *(requiere Bearer JWT)*
- `GET /api/usuarios?alias=kirino&consentimiento_datos=true`

### Interacciones (CRUD + Tiempo Real)

- **`GET /api/interacciones?id_canal=1&id_tema=2&limit=50`** *(requiere Bearer JWT)*
- **`POST /api/interacciones`** *(requiere Bearer JWT)*
  ```json
  {
    "id_usuario": "usr_001",
    "id_canal": 1,
    "id_tipo": 2,
    "id_tema": 3,
    "id_dispositivo": 1,
    "texto": "Hola a todos en el servidor!",
    "sentimiento": 0.75,
    "reacciones_recibidas": 5,
    "etiquetas": ["bienvenida", "general", "positivo"]
  }
  ```
- **`PUT /api/interacciones/:id`** *(requiere Bearer JWT)*
  ```json
  {
    "texto": "Texto actualizado desde Postman",
    "sentimiento": 0.5,
    "reacciones_recibidas": 10,
    "id_tema": 4,
    "etiquetas": ["actualizado", "general"]
  }
  ```
- **`DELETE /api/interacciones/:id`** *(requiere Bearer JWT)*

## WebSocket — Eventos en Tiempo Real

El servidor emite los siguientes eventos por `socket.io`:
- `interaccion:creada`: Payload con la interacción enriquecida.
- `interaccion:actualizada`: Payload con la interacción actualizada y enriquecida.
- `interaccion:eliminada`: `{ "id": "<id_interaccion>" }`.

## Reglas de Privacidad y Optimización

- **Privacidad Geográfica:** Para usuarios con `consentimiento_datos: false`, los campos `id_ubicacion`, `latitud` y `longitud` se devuelven en `null` y `ubicacion` muestra `"Privado / Sin consentimiento"`.
- **Optimización de Consultas:** Los 6 catálogos (`ubicaciones`, `canales`, `tipos_interaccion`, `temas`, `dispositivos`, `etiquetas`) se cargan una sola vez en RAM al arrancar el servidor.
