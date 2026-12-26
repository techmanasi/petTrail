"""E1 supplies the HTTP adapter and model implementation for contracts/embed.ts."""


def embed(file, *, x=None, y=None, w=None, h=None):
    raise NotImplementedError("E1 POST /embed")


def health():
    raise NotImplementedError("E1 GET /health")
