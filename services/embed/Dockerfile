FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY handlers.py preprocess.py services/embed/
ENV MODEL_PATH=/models/model.onnx
EXPOSE 8100
CMD ["python", "-m", "uvicorn", "services.embed.handlers:app", "--host", "0.0.0.0", "--port", "8100"]
