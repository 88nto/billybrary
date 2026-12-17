FROM python:3.14-slim
LABEL org.opencontainers.image.source=https://github.com/88nto/billybrary
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 BILLYBRARY_DATA=/data
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app app
COPY static static
RUN python -m compileall -q app
USER 1024:100
EXPOSE 8420
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8420"]
