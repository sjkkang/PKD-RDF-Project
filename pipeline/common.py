"""Shared paths, namespaces and the sentence-embedding model for the v1.1 pipeline."""
from __future__ import annotations

import csv
import hashlib
import json
import os
import re
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / "config"
RELEASE = ROOT / "release"
BUILD = ROOT / "build"          # intermediate files; holds no source text
# Copyrighted sources (novel, criticism, glossary) live outside the repository.
DATA = Path(os.environ.get("PKD_DATA_DIR", ROOT / "data" / "private")).expanduser()
MODELS = Path(os.environ.get("PKD_MODEL_DIR", ROOT / "models")).expanduser()

BASE = "https://sjkkang.github.io/PKD-RDF-Project/"
PKD = BASE + "ontology#"
ID = BASE + "id/"

SEED = 20250215


def read_csv(path: Path) -> list[dict]:
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def write_csv(path: Path, rows: list[dict], fields: list[str] | None = None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fields = fields or (list(rows[0].keys()) if rows else [])
    with open(path, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(rows)


def write_json(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))


def read_json(path: Path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def sha1(text: str) -> str:
    return hashlib.sha1(normalize(text).encode("utf-8")).hexdigest()


def normalize(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def slug(text: str) -> str:
    return re.sub(r"[^A-Za-z0-9]+", "_", text).strip("_")


class Embedder:
    """all-MiniLM-L6-v2 (the Sentence-BERT model used in v1) run through ONNX Runtime.

    Mean pooling over the last hidden state and L2 normalisation, as in
    sentence-transformers. Max sequence length 256 word pieces, as in the
    model's sentence-transformers configuration.
    """

    def __init__(self, model_dir: Path | None = None, max_len: int = 256):
        import onnxruntime as ort
        from tokenizers import Tokenizer

        model_dir = model_dir or MODELS / "all-MiniLM-L6-v2-onnx"
        self.tok = Tokenizer.from_file(str(model_dir / "tokenizer.json"))
        self.tok.enable_truncation(max_length=max_len)
        self.tok.enable_padding(pad_id=0, pad_token="[PAD]")
        so = ort.SessionOptions()
        so.intra_op_num_threads = int(os.environ.get("PKD_THREADS", "4"))
        self.sess = ort.InferenceSession(str(model_dir / "model.onnx"), so,
                                         providers=["CPUExecutionProvider"])
        self.inputs = {i.name for i in self.sess.get_inputs()}

    def encode(self, texts: list[str], batch: int = 32) -> np.ndarray:
        out = []
        for i in range(0, len(texts), batch):
            enc = self.tok.encode_batch(texts[i:i + batch])
            ids = np.array([e.ids for e in enc], dtype=np.int64)
            mask = np.array([e.attention_mask for e in enc], dtype=np.int64)
            feed = {"input_ids": ids, "attention_mask": mask}
            if "token_type_ids" in self.inputs:
                feed["token_type_ids"] = np.zeros_like(ids)
            hidden = self.sess.run(None, feed)[0]
            m = mask[..., None].astype(np.float32)
            pooled = (hidden * m).sum(1) / np.clip(m.sum(1), 1e-9, None)
            pooled /= np.linalg.norm(pooled, axis=1, keepdims=True)
            out.append(pooled.astype(np.float32))
        return np.vstack(out) if out else np.zeros((0, 384), dtype=np.float32)
