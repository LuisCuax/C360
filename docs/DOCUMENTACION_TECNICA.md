# Documentación técnica de Community 360

## 1. Propósito y alcance

Community 360 es un dashboard web para consultar usuarios, interacciones y métricas de una comunidad virtual. Incluye autenticación de administradores, operaciones CRUD para interacciones, paneles analíticos y notificaciones en tiempo real.

La aplicación está organizada como un servidor Express que sirve tanto la interfaz estática como la API y el servidor Socket.IO. El almacenamiento principal se realiza en Appwrite Databases.

## 2. Arquitectura

```mermaid
flowchart LR
  Browser[ Navegador ] -->|HTML, CSS, JS| Express[Express / Socket.IO]
  Browser -->|REST /api| Express
  Browser <-->|Eventos Socket.IO| Express
  Express -->|SDK node-appwrite| Appwrite[(Appwrite Databases)]
  Express -->|catálogos al iniciar| Cache[Cache en RAM]
  Cache --> Express
```

### Componentes

| Componente | Ubicación | Responsabilidad |
|---|---|---|
| Servidor HTTP y Socket.IO | `src/server.js` | Monta rutas REST, sirve `public/`, activa CORS y carga catálogos al arrancar. |
| Cliente Appwrite | `src/config/appwrite.js` | Configura el SDK, elimina metadatos internos y pagina resultados en bloques de 100. |
| Caché | `src/services/cacheService.js` | Carga en memoria los catálogos de ubicaciones, canales, tipos, temas, dispositivos y etiquetas. |
| Autenticación | `src/routes/authRoutes.js`, `src/middlewares/authMiddleware.js` | Valida credenciales, firma JWT y protege endpoints privados. |
| API de negocio | `src/routes/` | Administra dashboard, usuarios, interacciones y cuentas administrativas. |
| Interfaz | `public/` | SPA en JavaScript nativo con gráficos Chart.js y cliente Socket.IO. |

El servidor escucha en `PORT` (Render asigna el valor automáticamente; localmente usa `3000`). Al iniciar, intenta cargar todos los catálogos desde Appwrite. Si Appwrite no responde o las credenciales son inválidas, el servidor termina el arranque.

## 3. Tecnologías

- Node.js y Express 4
- Appwrite Databases y `node-appwrite`
- Socket.IO 4
- JWT (`jsonwebtoken`) y hashes de contraseña con `bcryptjs`
- HTML, CSS y JavaScript ES6; Chart.js 4 cargado desde CDN
- ETL auxiliar en Python con pandas, NumPy y Firebase Admin SDK

La versión de Node para Render está fijada en `.node-version` (`22.22.0`). `package.json` limita el rango a `>=18.0.0 <23.0.0`.

## 4. Estructura del repositorio

```text
public/                       Interfaz web
  css/styles.css              Tema, componentes y diseño responsivo
  index.html                  Vistas de la SPA
  js/app.js                   Navegación, llamadas API, gráficos y Socket.IO
src/
  config/appwrite.js          Conexión y paginación de Appwrite
  middlewares/                JWT y control de rol superadmin
  routes/                     Rutas REST
  scripts/                    Configuración Appwrite, importación y seed de admin
  services/cacheService.js    Caché de catálogos
  server.js                   Punto de entrada
etl_community360.py            Depuración y transformación de CSV
```

Los datos de entrada, archivos depurados, dependencias y credenciales se excluyen de Git mediante `.gitignore`.

## 5. Configuración

Define estas variables en `.env` para desarrollo o en el panel de variables de entorno del servicio de Render:

| Variable | Requerida | Descripción |
|---|---:|---|
| `PORT` | No | Puerto HTTP. Render lo asigna; localmente el valor por omisión es `3000`. |
| `APPWRITE_ENDPOINT` | Sí | Endpoint de Appwrite, por ejemplo `https://cloud.appwrite.io/v1` o el endpoint regional asignado al proyecto. |
| `APPWRITE_PROJECT_ID` | Sí | ID del proyecto Appwrite. |
| `APPWRITE_API_KEY` | Sí | Clave de servidor con permisos de lectura y escritura de documentos y administración del esquema si se ejecuta el script de setup. Mantenerla privada. |
| `APPWRITE_DATABASE_ID` | No | ID de base de datos; por omisión `community360`. Debe coincidir con la base configurada. |
| `JWT_SECRET` | Sí | Secreto aleatorio fuerte para firmar tokens. Cambiarlo invalida los JWT emitidos anteriormente. |
| `JWT_EXPIRES_IN` | No | Tiempo de vida del token; por omisión `8h`. |
| `ADMIN_SEED_KEY` | Sí para seed HTTP | Clave que debe enviarse en `x-seed-key` al endpoint protegido de creación inicial. |

No subas `.env`, claves de Appwrite, credenciales Firebase ni secretos JWT al repositorio. Usa valores distintos para desarrollo y producción.

## 6. Modelo de datos Appwrite

El esquema implementa diez colecciones con referencias por identificador. El script declarativo es `src/scripts/setupAppwrite.js`.

| Colección | Campos principales | Relaciones |
|---|---|---|
| `usuarios` | `id_usuario`, `alias`, `fecha_ingreso`, `id_ubicacion`, `latitud`, `longitud`, `rango_edad`, `especie_fursona`, `interes_principal`, `id_canal_principal`, actividad, sentimiento, estatus y consentimiento | `id_ubicacion` → `ubicaciones`; `id_canal_principal` → `canales` |
| `interacciones` | `id_interaccion`, `id_usuario`, `id_canal`, `id_tipo`, `id_tema`, `id_dispositivo`, `timestamp_utc`, `texto`, `sentimiento`, `reacciones_recibidas`, origen y fechas de auditoría | Referencias a `usuarios`, `canales`, `tipos_interaccion`, `temas` y `dispositivos` |
| `interaccion_etiqueta` | `id_doc`, `id_interaccion`, `id_etiqueta` | Tabla puente muchos-a-muchos entre interacciones y etiquetas |
| `ubicaciones` | `id_ubicacion`, país, estado, ciudad y zona horaria | Referenciada por usuarios que dieron consentimiento |
| `canales` | `id_canal`, `nombre` | Usada por usuarios e interacciones |
| `tipos_interaccion` | `id_tipo`, `nombre` | Usada por interacciones |
| `temas` | `id_tema`, `nombre` | Usada por interacciones |
| `dispositivos` | `id_dispositivo`, `nombre` | Usada por interacciones |
| `etiquetas` | `id_etiqueta`, `nombre` | Relacionada con interacciones por `interaccion_etiqueta` |
| `admin_usuarios` | `id_admin`, `correo`, `nombre`, `password_hash`, `rol`, `activo`, `creado_en` | Cuentas para autenticación y administración |

Los índices de consulta y unicidad están definidos en `setupAppwrite.js`, entre ellos correo único para administradores y búsquedas frecuentes por fecha, usuario, canal, tema y tipo de interacción.

## 7. Instalación y preparación de Appwrite

```bash
npm install
```

1. Copia `.env.example` a `.env` y completa las variables requeridas.
2. Crea el proyecto en Appwrite y genera una API key de servidor.
3. Ejecuta `npm run setup:appwrite` para crear/verificar base, colecciones, atributos e índices. Usa `npm run setup:appwrite -- --check` para revisar la configuración sin crear recursos.
4. Crea un administrador inicial mediante el CLI (recomendado) o endpoint protegido.
5. Arranca localmente con `npm run dev` y abre `http://localhost:3000`.

Crear un administrador inicial desde CLI:

```bash
npm run seed:admin -- --correo=admin@ejemplo.com --nombre="Admin Principal" --password="UnaClaveFuerte" --rol=superadmin
```

La contraseña se almacena como hash bcrypt. Los roles válidos en la API administrativa son `superadmin`, `admin` y `evaluador`.

## 8. API REST

Las respuestas son JSON. Los endpoints marcados como protegidos requieren `Authorization: Bearer <token>`.

### Autenticación

| Método y ruta | Acceso | Función |
|---|---|---|
| `POST /api/auth/login` | Público | Valida correo/contraseña y devuelve JWT y datos básicos del admin. |
| `POST /api/auth/seed-admin` | Clave `x-seed-key` | Crea el primer admin; devuelve conflicto si el correo ya existe. |

Ejemplo de login:

```json
{
  "correo": "admin@ejemplo.com",
  "password": "UnaClaveFuerte"
}
```

### Dashboard y catálogos

| Método y ruta | Acceso | Función |
|---|---|---|
| `GET /api/dashboard/resumen` | JWT | KPIs generales y distribuciones principales. |
| `GET /api/dashboard/analitica?periodo=all` | JWT | Métricas de participación, serie temporal, sentimiento y distribuciones demográficas. |
| `GET /api/catalogos` | Público | Devuelve los seis catálogos almacenados en caché. |
| `GET /api/cache/refresh` | Público en la implementación actual | Vuelve a cargar los catálogos desde Appwrite. |

Valores de `periodo`: `1d`, `1w`, `1m`, `1y` y `all`. Los períodos relativos se anclan a la interacción con fecha más reciente, no necesariamente al reloj actual.

La respuesta de analítica incluye `resumenParticipacion`, `interaccionesPorFecha`, `sentimientoPorCanal`, `distribucionPais`, `distribucionRangoEdad`, `distribucionTema`, `distribucionDispositivo`, `distribucionTipo`, `topEspecies`, `topIntereses` y `topEtiquetas`. La distribución por país respeta el consentimiento y requiere una ubicación resoluble.

Los promedios de interacciones y publicaciones de 30 días dividen los eventos de esa ventana entre el total de usuarios; los usuarios sin actividad cuentan como cero. El período de 30 días se calcula desde la fecha máxima de las interacciones almacenadas. El promedio de mensajes usa la suma del campo `mensajes_30d` de los documentos de usuario.

### Usuarios

| Método y ruta | Acceso | Función |
|---|---|---|
| `GET /api/usuarios?page=1&limit=20` | JWT | Lista paginada; máximo 100 por página. |
| `GET /api/usuarios?estatus=activo` | JWT | Filtra por estatus. |
| `GET /api/usuarios?alias=texto` | JWT | Busca por alias o identificador; también acepta `q`. |
| `GET /api/usuarios?consentimiento_datos=true` | JWT | Filtra por consentimiento. |

La respuesta contiene `page`, `limit`, `total`, `totalPages` e `items`. Para usuarios sin consentimiento, el endpoint devuelve `id_ubicacion`, `latitud` y `longitud` como `null` y oculta la ubicación.

### Interacciones

| Método y ruta | Acceso | Función |
|---|---|---|
| `GET /api/interacciones?page=1&limit=50` | JWT | Lista ordenada por timestamp descendente; filtra opcionalmente por `id_canal`, `id_tema`, `id_tipo` o `id_usuario`. |
| `POST /api/interacciones` | JWT | Crea una interacción y sus relaciones de etiquetas. |
| `PUT /api/interacciones/:id` | JWT | Actualiza campos permitidos y, si se envían, reemplaza relaciones de etiquetas. |
| `DELETE /api/interacciones/:id` | JWT | Elimina la interacción y sus relaciones de etiquetas. |

La creación valida que existan el usuario y los IDs de catálogos. El campo `sentimiento` se restringe al rango `-1` a `1`; las reacciones se limitan a cero o más.

### Administración de cuentas

Todas las rutas de `/api/admin` requieren JWT con rol `superadmin`.

| Método y ruta | Función |
|---|---|
| `GET /api/admin/usuarios` | Lista administradores sin revelar hashes. |
| `POST /api/admin/usuarios` | Crea admin, superadmin o evaluador. |
| `PATCH /api/admin/usuarios/:id/estado` | Activa/desactiva una cuenta; no permite desactivar la cuenta propia. |

## 9. Eventos Socket.IO

El frontend se conecta al mismo origen que la página. El servidor emite:

- `interaccion:creada`: interacción creada y enriquecida con nombres de catálogos y etiquetas.
- `interaccion:actualizada`: interacción actualizada.
- `interaccion:eliminada`: objeto `{ "id": "<id_interaccion>" }`.

## 10. Carga y transformación de datos

El script `etl_community360.py` lee `data/comunidad_virtual_usuarios.csv` y `data/comunidad_virtual_interacciones_1000.csv`, limpia tipos y fechas, separa ubicaciones y etiquetas, elimina duplicados y genera archivos CSV en `output_depurado/`. También contiene una carga a Firebase/Firestore al final del proceso y requiere `FIREBASE_CREDENTIALS_PATH` o `config/serviceAccountKey.json` para esa etapa.

Para cargar los CSV depurados a Appwrite, `src/scripts/importCsvToAppwrite.js` lee el directorio `output_depurado/` y crea documentos en las colecciones. El modo `--upsert` actualiza documentos existentes por ID:

```bash
npm run import:csv -- --upsert
```

El script de importación de Appwrite no carga las filas de cuarentena. Tras una importación, reinicia el servidor o llama a `GET /api/cache/refresh` para actualizar los catálogos en RAM.

## 11. Despliegue

### Render (configuración soportada)

Crear un **Web Service** conectado a la rama `main` del repositorio.

| Ajuste | Valor |
|---|---|
| Build command | `npm install` |
| Start command | `npm start` |
| Node | `.node-version` fija `22.22.0` |
| Variables | Configurar las variables Appwrite y JWT de la sección 5 |

Render sirve frontend, API y Socket.IO desde el mismo dominio. El frontend usa `API_BASE = '/api'` y `io()` sin URL explícita, por lo que actualmente presupone mismo origen. Desplegar el frontend separado en Vercel no está configurado: requeriría una URL de API configurable, apuntar REST y Socket.IO a Render y permitir el origen Vercel en CORS.

### Diagnóstico de arranque

- `Cannot find module '../config/appwrite'`: verificar que `src/config/appwrite.js` esté presente en el checkout.
- Error de red al iniciar: revisar endpoint, ID de proyecto, API key, región de Appwrite y permisos de la clave.
- Si Render elige una versión mayor no compatible de Node, comprobar `.node-version` y limpiar caché/build del servicio.

## 12. Seguridad y operación

- No registrar ni distribuir `APPWRITE_API_KEY`, `JWT_SECRET`, `ADMIN_SEED_KEY` o credenciales Firebase.
- Limitar los scopes de Appwrite a lo que requiera la aplicación y restringir el origen CORS antes de producción; el código actual permite `*`.
- `GET /api/catalogos` y `GET /api/cache/refresh` no tienen middleware JWT en la implementación actual. Restringe el refresco de caché si el despliegue requiere control administrativo.
- Los endpoints administrativos de `/api/admin` sí requieren rol `superadmin`; el resto de rutas de usuarios/interacciones y dashboard requieren JWT.
- Los JWT se guardan en el cliente del navegador según la implementación de la SPA. Usa HTTPS y rota `JWT_SECRET` ante exposición.
- La ubicación se guarda en una colección separada y la API de usuarios oculta los campos geográficos cuando el consentimiento es falso. La analítica geográfica cuenta usuarios con consentimiento y ubicación asociada.

## 13. Limitaciones conocidas

- No hay suite de pruebas automatizada configurada en `package.json`.
- El frontend no tiene una URL de backend configurable para Vercel; está pensado para servirse desde Express/Render en mismo origen.
- El ETL escribe CSV y además carga a Firestore, mientras la aplicación web utiliza Appwrite. Son etapas separadas; la importación Appwrite requiere los CSV depurados existentes.
- La caché de catálogos es local al proceso; si se ejecutan varias instancias, cada una tiene su propia copia y requiere refresco independiente.
