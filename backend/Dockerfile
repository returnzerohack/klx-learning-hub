FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
RUN chmod -R a+rX /app
# The API runs as an unprivileged user; the entrypoint only fixes /outputs ownership first.
RUN useradd --system --uid 10001 --no-create-home klx && mkdir -p /outputs && chown klx /outputs
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
ENTRYPOINT ["docker-entrypoint.sh"]
EXPOSE 8000
# Initializes the database on first start only, then serves the API.
CMD ["sh", "-c", "python -m app.cli bootstrap && python -m app.cli serve --host 0.0.0.0 --port 8000"]
