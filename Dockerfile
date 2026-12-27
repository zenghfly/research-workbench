FROM python:3.13-slim-bookworm

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /opt/workbench

COPY requirements.lock ./
RUN python -m pip install --no-cache-dir --only-binary=:all: --require-hashes -r requirements.lock \
    && groupadd --gid 10001 workbench \
    && useradd --uid 10001 --gid 10001 --no-create-home --home-dir /var/lib/workbench --shell /usr/sbin/nologin workbench \
    && install -d -m 0700 -o 10001 -g 10001 /var/lib/workbench \
    && install -m 0600 -o 10001 -g 10001 /dev/null /var/lib/workbench/.volume-initialized

COPY workbench/*.py ./
USER 10001:10001
EXPOSE 8080
CMD ["python", "-B", "server_app.py"]
