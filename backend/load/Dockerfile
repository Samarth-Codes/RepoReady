FROM python:3.12-slim
RUN pip install --no-cache-dir locust==2.48.0 redis==6.4.0 'psycopg[binary]==3.2.13'
WORKDIR /bench
USER 65534
ENTRYPOINT ["locust"]
