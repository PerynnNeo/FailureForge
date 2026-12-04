FROM node:22-bookworm-slim AS web
WORKDIR /opt/failureforge/apps/web
COPY apps/web/package.json apps/web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY apps/web/ ./
COPY output/verification/lift-hold-replay.json /opt/failureforge/output/verification/
COPY examples/reciprocity-rig/reference.json examples/reciprocity-rig/repaired-results.json /opt/failureforge/examples/reciprocity-rig/
RUN npm run build

FROM python:3.12-slim-bookworm AS api
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    FAILUREFORGE_DATA_DIR=/var/lib/failureforge \
    MUJOCO_GL=osmesa \
    PORT=8000
WORKDIR /opt/failureforge
# Software rendering and encoding support the project replay jobs on CPU hosts.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg libosmesa6 libglfw3 \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 failureforge \
    && useradd --uid 10001 --gid 10001 --create-home failureforge \
    && install -d -o failureforge -g failureforge /var/lib/failureforge
COPY pyproject.toml environment-app-lock.txt LICENSE THIRD_PARTY_NOTICES.md ./
COPY src/ ./src/
# Editable installation preserves the app's repo-relative paths for the UI and notices.
RUN pip install --no-cache-dir --constraint environment-app-lock.txt --editable '.[project-robot]'
COPY deploy/start.py ./deploy/start.py
USER 10001:10001
VOLUME ["/var/lib/failureforge"]
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
    CMD ["python", "deploy/start.py", "--healthcheck"]
CMD ["python", "deploy/start.py"]

FROM api AS workbench
COPY --from=web /opt/failureforge/apps/web/dist/ ./apps/web/dist/
