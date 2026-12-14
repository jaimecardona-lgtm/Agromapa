# Imagen unificada: un solo contenedor y un solo puerto (10000).
# FastAPI sirve la API (/api/*) y el build estático de React (SPA) desde el mismo origen.
#
#   docker build -t raices-conectadas .
#   docker run --rm -p 127.0.0.1:10000:10000 --env-file backend/.env raices-conectadas
#
# Secretos:
#   - Build (públicas, van al bundle del navegador): VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY.
#   - Runtime (privadas, NUNCA al frontend ni a la imagen): SUPABASE_URL, SUPABASE_ANON_KEY,
#     SUPABASE_SECRET_KEY, OPENROUTER_*. Se inyectan con --env-file / environment, no con COPY.
# Supabase es externo. La imagen no ejecuta migraciones ni seeds al arrancar.

# ---------- Etapa 1: build del frontend ----------
FROM node:20-alpine AS frontend-build

WORKDIR /frontend

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY frontend/ ./

# Solo claves PÚBLICAS de Supabase Auth (anon). Jamás SUPABASE_SECRET_KEY / service_role.
ARG VITE_SUPABASE_URL=""
ARG VITE_SUPABASE_ANON_KEY=""
# VITE_API_BASE_URL se fuerza vacío: el frontend llama a /api en el mismo dominio (localhost, ngrok o
# producción). Un .env local que defina otra URL no puede colarse en el bundle.
ENV VITE_API_BASE_URL="" \
    VITE_SUPABASE_URL=${VITE_SUPABASE_URL} \
    VITE_SUPABASE_ANON_KEY=${VITE_SUPABASE_ANON_KEY}

RUN if [ -z "$VITE_SUPABASE_URL" ] || [ -z "$VITE_SUPABASE_ANON_KEY" ]; then \
      echo "AVISO: VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY vacías: el registro e inicio de sesión no funcionarán en este build."; \
    fi

RUN npm run build

# ---------- Etapa 2: backend FastAPI + estáticos ----------
FROM python:3.11-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    APP_ENV=production \
    APP_DEBUG=false \
    API_V1_PREFIX=/api \
    PORT=10000 \
    MALLOC_ARENA_MAX=2

WORKDIR /app

COPY backend/requirements.txt ./
RUN pip install -r requirements.txt

# Solo el código de la aplicación: sin tests, sin .env, sin scripts locales.
COPY backend/app ./app
COPY --from=frontend-build /frontend/dist ./static

# Usuario sin privilegios.
RUN useradd --system --uid 10001 --no-create-home --shell /usr/sbin/nologin appuser \
    && chown -R appuser:appuser /app
USER appuser

EXPOSE 10000

# /api/health responde 200 aun si Supabase no está configurado (reporta "not_configured"/"disconnected").
HEALTHCHECK --interval=30s --timeout=8s --start-period=20s --retries=3 \
    CMD ["python", "-c", "import sys, urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:10000/api/health', timeout=6).status == 200 else 1)"]

# exec: uvicorn queda como PID 1 y recibe SIGTERM. Sin migraciones ni seeds.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "10000"]
