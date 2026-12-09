# Sprint 1 Usuarios - Grupo12  
# Sistema de Incendios

Proyecto académico para la gestión de incendios forestales. Backend **Flask + PostgreSQL**,
frontend **React**, arquitectura **MVC** y desarrollo por iteraciones.

> **Estado actual:** están integrados **Usuarios**, **Recursos y Estaciones**, **Brigadas** y **Zonas de Riesgo**. La revisión de recursos y estaciones agrega baja lógica justificada (temporal/permanente), edición, reasignación por proximidad, mapas, llamadas, incidentes atendidos, reporte de bajas y flujo alerta-brigada-zona, con adaptación móvil. La iteración de zonas incluye consulta, solicitudes ciudadanas, evaluación administrativa, inspecciones, mapa, modificación, cambios de estado e historial. El alcance y la limitación de dibujo del polígono están en `docs/iteraciones/iteracion-4-zonas-riesgo.md`.

## Estructura

```
sistema_incendios/
├─ backend/                  # Flask (Modelo + Controlador + contrato de Vista)
│  ├─ app/
│  │  ├─ config/             # configuración y conexión a PostgreSQL
│  │  ├─ models/             # MODELO: entidades y tablas
│  │  ├─ controllers/        # CONTROLADOR: lógica de cada módulo
│  │  ├─ views/              # VISTA (backend): serialización y respuestas JSON
│  │  ├─ routes/             # endpoints / blueprints por módulo
│  │  ├─ services/           # lógica de negocio reutilizable
│  │  ├─ middleware/         # autenticación, roles, validaciones
│  │  └─ utils/              # helpers
│  ├─ migrations/            # cambios de esquema versionados
│  ├─ tests/                 # pruebas
│  ├─ venv/                  # entorno virtual (no se versiona)
│  ├─ requirements.txt
│  └─ .env.example
├─ frontend/                 # React
│  ├─ public/
│  └─ src/
│     ├─ api/                # cliente HTTP y estrategia de refresco
│     ├─ components/         # common/ y layout/
│     ├─ pages/              # una carpeta por iteración
│     ├─ hooks/              # hooks (incluido el de refresco)
│     ├─ context/            # estado global / sesión
│     ├─ routes/             # rutas de la aplicación
│     ├─ services/           # acceso a datos por módulo
│     ├─ styles/
│     └─ assets/
├─ database/
│  ├─ schema/                # DDL de referencia
│  ├─ seeds/                 # datos de prueba
│  └─ backups/
├─ .env.local                # variables de Neon (NO se sube a git)
├─ .neon                     # vínculo con el proyecto de Neon
└─ .gitignore
```

## Iteraciones

1. Gestión de usuarios
2. Gestión de recursos y estaciones
3. Gestión de brigadas
4. Gestión de zonas de riesgo

## Instalación

Hacen falta Python 3 y Node.js. No hace falta instalar PostgreSQL: la base ya está en Neon y los datos de la página se leen con el archivo `backend/.env`. Abre dos terminales en la carpeta del proyecto, la que contiene `backend` y `frontend`.

### Backend

En la primera terminal:

```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

Si PowerShell bloquea la activación, usa esto en lugar de activar y de `pip`:

```powershell
.\venv\Scripts\python.exe -m pip install -r requirements.txt
```

Crea el archivo `backend/.env` y pega exactamente esto:

```text
DATABASE_URL=postgresql://neondb_owner:npg_pxW0wNKIk5Vo@ep-crimson-sun-b6m0a8d3-pooler.c-2.sa-east-1.aws.neon.tech/neondb?channel_binding=require&sslmode=require
SECRET_KEY=IV1u3ZOW-G9AIPl9B6tlyDnx0lTJhnWmWutYMq6pes8
JWT_ACCESS_MINUTES=30
JWT_REFRESH_DAYS=7
JWT_RESET_MINUTES=60
FRONTEND_URL=http://127.0.0.1:5173
```

Crea el archivo `backend/correo.env` y pega exactamente esto:

```text
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=canchasrecuperar@gmail.com
SMTP_PASSWORD=wwiy vadd ousl dmwd
SMTP_FROM=canchasrecuperar@gmail.com
SMTP_USE_TLS=true
SMTP_USE_SSL=false
```

Arranca el servidor y deja esta terminal abierta:

```powershell
flask run
```

Si no activaste el entorno, arráncalo así:

```powershell
.\venv\Scripts\python.exe -m flask run
```

Tiene que aparecer `Running on http://127.0.0.1:5000`.

### Frontend

En la segunda terminal, desde la carpeta del proyecto:

```powershell
cd frontend
npm install
npm run dev
```

Abre `http://127.0.0.1:5173`.

## Credenciales

Se puede entrar con el usuario o con el correo.

| Rol | Usuario | Correo | Contraseña |
| --- | --- | --- | --- |
| Administrador | `admin` | `admin@example.com` | `admin123` |
| Operador | `operador1` | `operador1@example.com` | `operador123` |
| Bombero | `bombero_jorge` | `jorge@example.com` | `bombero123` |
| Bombero | `bombero_mario` | `mario@example.com` | `bombero123` |
| Ciudadano | `ciudadano_ana` | `ana@example.com` | `ciudadano123` |
