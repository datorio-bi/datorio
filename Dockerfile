# ══════════════════════════════════════════════
#  Datorio — Multi-Stage Docker Build
# ══════════════════════════════════════════════

# ── Stage 1: Build Backend ──
# The Gradle of the image is the version of gradle/wrapper/gradle-wrapper.properties
FROM gradle:9.9.3-jdk21 AS backend-build
# A mirror of Maven Central for a build host that cannot reach Central; empty takes Central (settings.gradle.kts)
ARG MAVEN_MIRROR=
WORKDIR /app
COPY settings.gradle.kts build.gradle.kts ./
COPY gradle ./gradle
COPY backend/build.gradle.kts ./backend/
# Download dependencies first (cached layer)
RUN gradle :backend:dependencies --no-daemon || true
# Copy source and build
COPY backend/src ./backend/src
RUN gradle :backend:bootJar --no-daemon -x test

# ── Stage 2: Build Frontend ──
FROM node:24-alpine AS frontend-build
WORKDIR /app
COPY frontend/package*.json ./
# SheetJS is not published to the npm registry, package.json takes it from this folder
COPY frontend/vendor ./vendor
# An npm registry mirror for a build host that cannot reach registry.npmjs.org; empty takes the npm registry.
# npm swaps the registry.npmjs.org host of the lock file for it, the integrity hashes stay checked
ARG NPM_REGISTRY=
RUN npm ci ${NPM_REGISTRY:+--registry=$NPM_REGISTRY}
COPY frontend/ ./
RUN npm run build

# ── Stage 3: Runtime ──
FROM eclipse-temurin:21-jre-alpine
LABEL org.opencontainers.image.source="https://github.com/datorio-bi/datorio"
LABEL org.opencontainers.image.description="Datorio: self-hosted BI for PostgreSQL and ClickHouse"

# Install nginx for serving frontend + reverse proxy.
# ALPINE_MIRROR replaces dl-cdn.alpinelinux.org when the build host cannot reach it.
ARG ALPINE_MIRROR=
RUN if [ -n "$ALPINE_MIRROR" ]; then \
        sed -i "s|https://dl-cdn.alpinelinux.org/alpine|$ALPINE_MIRROR|g" /etc/apk/repositories; \
    fi \
    && apk add --no-cache nginx \
    && mkdir -p /run/nginx

WORKDIR /app

# Stable layers first so the registry can reuse them across builds.

# Copy nginx config (overrides default)
COPY docker/nginx/frontend.conf /etc/nginx/http.d/default.conf

# Copy startup script
COPY docker/start.sh /start.sh
RUN chmod +x /start.sh

# Frequently changing layers last
COPY --from=backend-build /app/backend/build/libs/*.jar app.jar

# Copy frontend build
COPY --from=frontend-build /app/dist ./static

# Health check (hits nginx:8080 → proxies to java:8081); failures during the first two minutes
# of Flyway and Spring startup do not count
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/api/health || exit 1

EXPOSE 8080

CMD ["/start.sh"]
