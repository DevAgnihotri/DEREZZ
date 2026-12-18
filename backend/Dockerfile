# Production image for the API. Build from backend/: docker build -t derez-api .
# Runtime configuration and provider keys come only from the host environment.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    API_ENV=production \
    DJANGO_SETTINGS_MODULE=derez_api.django_settings

WORKDIR /app
COPY pyproject.toml README.md ./
COPY src ./src
RUN pip install --upgrade pip && pip install .

RUN useradd --create-home appuser
USER appuser

EXPOSE 8000
# One worker preserves process-memory contexts and reviews; threads allow concurrent
# blocking model calls. Blob storage remains available for multi-instance hosts.
CMD ["sh", "-c", "gunicorn derez_api.main:app --bind 0.0.0.0:${PORT:-8000} --workers 1 --threads 8 --timeout 300"]
