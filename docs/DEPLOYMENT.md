# Datorio — Deployment Guide

## Requirements

- Docker 24+
- Docker Compose v2
- A reverse proxy (nginx) with SSL termination
- PostgreSQL is embedded (runs in a separate container)
- ClickHouse or PostgreSQL for analytical data sources (external, not included)

---

## Production Deployment

### 1. Prepare the server

Create the application directory and production compose file:

```bash
mkdir -p /opt/bi-platform
cd /opt/bi-platform
```

Create `/opt/bi-platform/docker-compose.prod.yml`:

```yaml
services:
  datorio:
    image: registry.example.com/your-project/bi-platform/main:latest
    container_name: datorio
    restart: unless-stopped
    ports:
      - "8090:8080"
    environment:
      SPRING_PROFILES_ACTIVE: docker
      DB_HOST: datorio-postgres
      DB_PORT: 5432
      DB_NAME: datorio
      DB_USER: datorio
      DB_PASSWORD: ${DB_PASSWORD}
      JWT_SECRET: ${JWT_SECRET}
      ADMIN_USER: ${ADMIN_USER}
      ADMIN_PASSWORD: ${ADMIN_PASSWORD}
      ADMIN_EMAIL: ${ADMIN_EMAIL}
      # Airflow REST API for the RUN_JOB buttons; leave empty to disable the buttons
      AIRFLOW_API_URL: ${AIRFLOW_API_URL}
      AIRFLOW_API_USER: ${AIRFLOW_API_USER}
      AIRFLOW_API_PASSWORD: ${AIRFLOW_API_PASSWORD}
      AIRFLOW_ALLOWED_DAGS: ${AIRFLOW_ALLOWED_DAGS}
      AIRFLOW_ALLOWED_DAG_TAG: ${AIRFLOW_ALLOWED_DAG_TAG}
    depends_on:
      datorio-postgres:
        condition: service_healthy

  datorio-postgres:
    image: postgres:16-alpine
    container_name: datorio-postgres
    restart: unless-stopped
    environment:
      POSTGRES_DB: datorio
      POSTGRES_USER: datorio
      POSTGRES_PASSWORD: ${DB_PASSWORD}
    volumes:
      - datorio_pg_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U datorio"]
      interval: 5s
      retries: 5

volumes:
  datorio_pg_data:
```

Create `/opt/bi-platform/.env`:

```env
DB_PASSWORD=your_secure_db_password
JWT_SECRET=your_random_secret_at_least_32_chars
ADMIN_USER=admin
ADMIN_PASSWORD=your_admin_password
ADMIN_EMAIL=admin@example.com
AIRFLOW_API_URL=http://airflow-host:5080
AIRFLOW_API_USER=bi_service_user
AIRFLOW_API_PASSWORD=your_airflow_password
AIRFLOW_ALLOWED_DAGS=example_dag_id
AIRFLOW_ALLOWED_DAG_TAG=
```

`AIRFLOW_*` configure the RUN_JOB report buttons, which start an Airflow DAG with the
report parameters through the Airflow 3 REST API (`POST /auth/token`, then
`POST /api/v2/dags/{dag_id}/dagRuns`; the progress bar reads `GET /api/v2/dags/{dag_id}/dagRuns/{run_id}`
and its `taskInstances`):

- `AIRFLOW_API_URL` - the Airflow API server address, the same as `AIRFLOW__API__BASE_URL`
  of Airflow; it must be reachable from the `datorio` container.
- `AIRFLOW_API_USER`, `AIRFLOW_API_PASSWORD` - a service account of Airflow whose role may
  create DAG runs and read DAG runs and task instances (the `User` role of the FAB auth manager
  is enough; a custom role needs `DAG Runs: create, read` and `Task Instances: read`).
- `AIRFLOW_ALLOWED_DAGS` - comma-separated DAG ids that the buttons may start; a button with
  any other DAG id is refused before Airflow is called.
- `AIRFLOW_ALLOWED_DAG_TAG` - optional; a DAG that is not in the list may also be started when it
  has this tag in Airflow (for example `tags=["datorio_button"]` in the DAG file; use a tag reserved
  for this purpose, not one that groups DAGs by topic). Datorio reads the tags with
  `GET /api/v2/dags/{dag_id}`, so the service account also needs `DAGs: read` (the `User` role has
  it), and remembers a successful check for a minute. A new DAG with the tag needs no change of Datorio;
  whoever can deploy DAGs to Airflow decides which of them the buttons may start. Empty (the
  default) turns the tag check off.

The values are read at startup: after changing them, recreate the container
(`docker compose -f docker-compose.prod.yml up -d`, or rerun the CI deploy job).

### 2. Start the application

```bash
cd /opt/bi-platform
docker compose -f docker-compose.prod.yml up -d
```

The application will be available on port `8090`.
Flyway runs database migrations automatically on startup.

---

## Nginx Configuration

Datorio must be proxied through nginx (or another reverse proxy) with SSL.

The nginx inside the container serves the frontend and proxies `/api/`; its config is
`/etc/nginx/http.d/default.conf` (source: `docker/nginx/frontend.conf`). The server block below is for
the reverse proxy in front of the container.

### nginx server block for Datorio

```nginx
server {
    listen 443 ssl;
    server_name datorio.example.com;

    ssl_certificate /etc/nginx/certs/fullchain.crt;
    ssl_certificate_key /etc/nginx/certs/private.key;

    # Required for file upload (ZIP/JSON imports can be large)
    client_max_body_size 200m;

    location / {
        proxy_pass http://<server_ip>:8090;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 600s;
        proxy_request_buffering off;
    }
}
```

Key settings:
- `client_max_body_size 200m` — allows uploads up to 200 MB (ZIP archives with import data)
- `proxy_read_timeout 600s` — allows up to 10 minutes for large import jobs (~200k rows)
- `proxy_request_buffering off` — streams the upload directly to the backend instead of buffering

After editing the config, reload nginx without downtime:

```bash
docker exec <nginx_container> nginx -t && docker exec <nginx_container> nginx -s reload
```

### Spring Boot upload limit

In addition to nginx, Spring Boot has its own multipart limit.
It is configured in `backend/src/main/resources/application.yml`:

```yaml
spring:
  servlet:
    multipart:
      max-file-size: 200MB
      max-request-size: 200MB
```

Both the nginx limit and the Spring Boot limit must be large enough for the files you expect.

---

## Security: JavaScript Scripting Sandbox (required reading)

Datorio runs user-supplied JavaScript on the server to transform chart data
(`ScriptEngine`, GraalJS). All such scripts are treated as hostile. The engine
already denies host access (no Java types, filesystem, network, processes,
threads, environment, or other polyglot languages), creates a fresh context per
execution, enforces a wall-clock timeout that forcibly cancels runaway loops, and
caps statement count, input script length, and output size.

### Residual risk: no hard memory limit on Community GraalVM

Per-context heap limits (`sandbox.MaxHeapMemory`) and the strong `SandboxPolicy`
levels require **Oracle GraalVM** plus the `truffle-enterprise` runtime. The
current build uses the **Community** polyglot artifacts on a stock JDK, so those
memory limits are **not enforceable in-process**. A determined allocation bomb
(for example a doubling string) can exhaust the JVM heap in very few statements,
before the statement limit or timeout fires. The statement limit, timeout,
script-length cap, and output cap are compensating controls only.

`ScriptEngine` logs a WARN at startup stating which mode is active. If you see the
Community warning, the controls below are mandatory.

### Mandatory containment (run the BI process locked down)

Until the platform runs on Oracle GraalVM, the scripting endpoint must not be
exposed to untrusted users without OS-level containment. Add the following to the
`datorio` service in `docker-compose.prod.yml`:

```yaml
  datorio:
    # ... existing image/ports/environment ...
    mem_limit: 2g                 # hard cgroup memory cap (compose v2: deploy.resources.limits.memory)
    memswap_limit: 2g             # forbid swap escape
    pids_limit: 512               # cap thread/process explosion
    cap_drop:
      - ALL
    security_opt:
      - no-new-privileges:true
```

The image starts nginx and Java as root and nginx writes under `/var/lib/nginx`, `/var/log/nginx` and
`/run/nginx`, so `read_only: true` and `user:` are not supported yet; running the container in a rootless
Docker or Podman gives the same effect.

Network egress: the script sandbox already blocks sockets, but as defense in
depth the container should have **no outbound network access** except to its
PostgreSQL and analytical data sources, and to the Airflow API when RUN_JOB buttons are used. Put `datorio` on an internal Docker
network and allow only the required egress, or enforce egress rules at the host
firewall.

A memory bomb then OOM-kills only the capped container (which `restart:
unless-stopped` brings back), instead of taking down the host or starving other
services.

### Scripting limits (application config)

Configured in `backend/src/main/resources/application.yml` under
`datorio.scripting`; override per environment as needed:

```yaml
datorio:
  scripting:
    timeout-ms: 5000           # wall-clock kill via forced context cancellation
    max-statements: 100000     # statement-count guard
    max-memory-mb: 64          # per-context heap cap; enforced ONLY on Oracle GraalVM
    max-output-bytes: 5242880  # 5 MB cap on a script's JSON result
    max-script-length: 100000  # max characters of user code + libraries combined
```

Also restrict, via RBAC, who may call `POST /scripts/execute` (ad-hoc code), and
consider a rate limit: timeout multiplied by concurrency is the CPU a hostile
caller can burn.

### Closing the gap permanently

Switch the runtime to Oracle GraalVM and add the `truffle-enterprise` dependency.
`ScriptEngine` probes for this at startup and automatically applies the
`max-memory-mb` heap cap when present.

---

## CI/CD

GitHub Actions (`.github/workflows/ci.yml`) runs the tests and the example checks on every pull request
and publishes the image `ghcr.io/datorio-bi/datorio:latest` on every push to `main`.

`.gitlab-ci.yml` is an example of a self-hosted pipeline: it builds the image, pushes it to a private
registry and restarts the container on a server over SSH with `docker-compose.prod.yml`. Adjust the
registry, the runner tag and the paths before using it.

The image build downloads the backend libraries and Gradle plugins from Maven Central and the Gradle
plugin portal, the frontend packages from `registry.npmjs.org` and nginx from the Alpine package
repository. If the build host cannot reach them, pass mirrors as build arguments (each one is optional):

```bash
docker build \
  --build-arg MAVEN_MIRROR=https://<maven-central-mirror>/ \
  --build-arg NPM_REGISTRY=https://<npm-registry-mirror>/ \
  --build-arg ALPINE_MIRROR=https://<mirror>/alpine .
```

With `MAVEN_MIRROR` Gradle takes the plugins and the libraries from that mirror only. With
`NPM_REGISTRY` npm takes the packages of `package-lock.json` from that registry and still checks
their integrity hashes.

---

## Data Import API

The import module supports programmatic file upload via API keys.
This allows external applications to push data without a user login.

### Step 1: Generate an API key

In Datorio UI: **Data Import** -> **API Keys** tab -> **Generate**.

The key is shown once. It has the format `dat_<43 characters>`.

### Step 2: Upload a file

```bash
curl -X POST https://datorio.example.com/api/import/sources/{source_id}/upload \
  -H "Authorization: Bearer dat_YOUR_API_KEY" \
  -F "file=@/path/to/data.zip"
```

The `source_id` is the numeric ID of the import source (visible in the URL when editing the source, or use the list endpoint below).

### Available import endpoints

| Method | URL | Description |
|--------|-----|-------------|
| `GET` | `/api/import/sources` | List all configured import sources |
| `POST` | `/api/import/sources/{id}/upload` | Upload a file for import |
| `POST` | `/api/import/sources/{id}/preview` | Preview first rows without importing |
| `GET` | `/api/import/logs` | Import history |
| `GET` | `/api/import/logs/{id}/errors` | Row-level errors for a log entry |

All endpoints require `Authorization: Bearer <token>` — either a JWT from the login endpoint or an API key.

### Python example

```python
import requests

API_BASE = "https://datorio.example.com/api"
API_KEY = "dat_YOUR_API_KEY"
SOURCE_ID = 3

with open("/path/to/prices.zip", "rb") as f:
    response = requests.post(
        f"{API_BASE}/import/sources/{SOURCE_ID}/upload",
        headers={"Authorization": f"Bearer {API_KEY}"},
        files={"file": f},
    )

result = response.json()
print(f"Imported: {result['rowsImported']} / {result['rowsTotal']}")
if result["status"] == "error":
    for err in result["errors"]:
        print(f"  Row {err['rowNumber']}: {err['errorMessage']}")
```

### Response format

```json
{
  "logId": 42,
  "rowsTotal": 214820,
  "rowsImported": 214820,
  "rowsFailed": 0,
  "status": "success",
  "errors": []
}
```

`status` values: `success`, `error`.

---

## Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `DB_HOST` | PostgreSQL host | `localhost` |
| `DB_PORT` | PostgreSQL port | `5432` |
| `DB_NAME` | Database name | `datorio` |
| `DB_USER` | Database user | `datorio` |
| `DB_PASSWORD` | Database password | required |
| `JWT_SECRET` | JWT signing secret (min 32 chars) | required |
| `ADMIN_USER` | Initial admin username | `admin` |
| `ADMIN_PASSWORD` | Initial admin password | required |
| `ADMIN_EMAIL` | Initial admin email | required |
| `EXPORT_DIRECTORY` | Directory for saved export files; they are lost with the container unless a volume is mounted there | `/tmp/datorio-exports` |
| `EMAIL_ENABLED` | Enables sending reports by email | `false` |
| `SMTP_HOST` | SMTP server host | empty |
| `SMTP_PORT` | SMTP server port | `587` |
| `SMTP_USERNAME` | SMTP user | empty |
| `SMTP_PASSWORD` | SMTP password | empty |
| `EMAIL_FROM` | Sender address of report emails | `noreply@datorio.local` |
| `SMTP_USE_TLS` | Use STARTTLS (port 465 always uses SSL) | `true` |
| `EMAIL_MAX_SIZE_MB` | Size limit of the attachments of one message; a larger export is zipped and split into several messages | `20` |
| `SCHEDULE_TIME_ZONE` | Time zone of the report schedules, e.g. `Europe/Berlin` | `UTC` |
| `EMBED_BASE_URL` | Public address put in front of embed links, e.g. `https://bi.example.com`; empty gives links relative to the current site | empty |
| `AIRFLOW_API_URL` | Airflow 3 API server for the Start a job buttons; empty disables the buttons | empty |
| `AIRFLOW_API_USER`, `AIRFLOW_API_PASSWORD` | Airflow service account | empty |
| `AIRFLOW_ALLOWED_DAGS` | Comma-separated DAG ids the buttons may start | empty |
| `AIRFLOW_ALLOWED_DAG_TAG` | DAGs with this Airflow tag may be started too; empty turns the tag check off | empty |
| `DATASOURCE_ENCRYPTION_KEY` | Key for the data source passwords stored in the metadata database; `JWT_SECRET` when empty. Changing it means entering the passwords again | empty |
| `REGISTRATION_ENABLED` | `true` lets anyone create a VIEWER account through `POST /api/auth/register` | `false` |
| `QUERY_TIMEOUT_SECONDS` | A widget or console query running longer is cancelled | `120` |
| `QUERY_CACHE_ENABLED` | Keeps the results of widget queries in memory: a report may then show data up to the TTL old, the Refresh button always reads the source | `false` |
| `QUERY_CACHE_TTL_SECONDS` | How long a cached result is used | `300` |
| `LOG_LEVEL` | Log level of the application (`LOG_LEVEL_SQL` for the SQL of the metadata database) | `INFO` |
| `SERVER_PORT` | Port of the Java process inside the container (nginx proxies 8080 to it) | `8080`, `8081` in the image |

Times: report schedules (five-field cron, for example `0 9 * * 1-5`) are in the zone of `SCHEDULE_TIME_ZONE`, the timestamps of job runs are in UTC.

A variable takes effect only when it reaches the `datorio` container: add the ones you set to the
`environment` section of the service in your compose file (the bundled `docker-compose.yml` passes the variables of this table from `.env`).
