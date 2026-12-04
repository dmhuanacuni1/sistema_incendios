# Sistema de incendios

Para correr el proyecto hacen falta dos terminales: una para el backend y otra para el frontend. La página abre en `http://127.0.0.1:5173`.

En `main` está el sistema completo. En `iteracion-1-usuarios`, antes de iniciar sesión se ve igual. Después de entrar, solo **Panel principal** y **Usuarios** están completos. Las otras pestañas dicen que pertenecen a otro sprint.

## 1. Base de datos

El proyecto usa PostgreSQL. El equipo ya tiene una base en Neon, con las tablas y los usuarios de prueba.

Pide la cadena `DATABASE_URL` a quien administra la base y ponla en `backend/.env`, como se indica abajo. No ejecutes `database/schema/01_crear_tablas.sql` sobre esa base: ese archivo borra las tablas.

Si creas una base nueva y vacía:

1. Crea una base vacía en PostgreSQL o en Neon.
2. Ejecuta `database/schema/01_crear_tablas.sql`.
3. Ejecuta `database/seeds/01_datos_iniciales.sql`.
4. Copia la cadena de conexión a `backend/.env`.

## 2. Backend

En una terminal, desde la carpeta del proyecto:

```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

Crea el archivo `backend/.env` y pega esto. Cambia `DATABASE_URL` por la cadena real y `SECRET_KEY` por cualquier texto largo:

```text
DATABASE_URL=postgresql://usuario:clave@host/neondb?sslmode=require
SECRET_KEY=cambia-esta-clave
JWT_ACCESS_MINUTES=30
JWT_REFRESH_DAYS=7
JWT_RESET_MINUTES=60
FRONTEND_URL=http://127.0.0.1:5173
```

Arranca el servidor:

```powershell
flask run
```

## 3. Correo para recuperar la contraseña

Crea el archivo `backend/correo.env`. No se sube a git. Pega exactamente esto:

```text
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=canchasrecuperar@gmail.com
SMTP_PASSWORD=wwiy vadd ousl dmwd
SMTP_FROM=canchasrecuperar@gmail.com
SMTP_USE_TLS=true
SMTP_USE_SSL=false
```

Si el servidor ya estaba encendido, vuelve a pedir el enlace desde la pantalla «Olvidé mi contraseña». El enlace llega al correo guardado en la cuenta.

## 4. Frontend

En otra terminal, desde la carpeta del proyecto:

```powershell
cd frontend
npm install
npm run dev
```

Abre `http://127.0.0.1:5173`.

## 5. Cuentas de prueba

Se puede entrar con el usuario o con el correo. Estas cuentas ya cumplen para revisar cada rol. Una contraseña nueva, al crear o cambiar una cuenta, debe tener al menos 8 caracteres, una mayúscula, un número y un signo.

| Rol | Usuario | Correo | Contraseña |
| --- | --- | --- | --- |
| Administrador | `admin` | `admin@example.com` | `admin123` |
| Operador | `operador1` | `operador1@example.com` | `operador123` |
| Bombero | `bombero_jorge` | `jorge@example.com` | `bombero123` |
| Bombero | `bombero_mario` | `mario@example.com` | `bombero123` |
| Ciudadano | `ciudadano_ana` | `ana@example.com` | `ciudadano123` |
