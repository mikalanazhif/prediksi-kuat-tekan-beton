"""Server web: menyajikan halaman dan REST API prediksi.

Menjalankan di komputer sendiri:

    uvicorn app.main:app --reload
"""

import json
import os
from pathlib import Path

# Server gratis hanya mendapat sebagian kecil CPU, jadi model cukup memakai satu thread.
# Baris ini harus ada sebelum scikit-learn dimuat.
os.environ.setdefault("OMP_NUM_THREADS", "1")

import joblib
import pandas as pd
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.fitur import BAHAN, KOLOM

ROOT = Path(__file__).resolve().parent.parent

# Dimuat sekali saat server menyala, bukan setiap kali ada permintaan.
MODEL = joblib.load(ROOT / "model" / "model_beton.joblib")
INFO = json.loads((ROOT / "model" / "metadata.json").read_text(encoding="utf-8"))
DATA_UJI = pd.read_csv(ROOT / "data" / "data_uji.csv")

# Batas bawah kuat tekan 28 hari (MPa), kelas mutu, dan penggunaan umumnya.
# Sumber: Tabel SKh.1.7.1.1, Direktorat Jenderal Bina Marga, 2025.
KELAS_MUTU = [
    (55, "mutu tinggi", "beton kinerja tinggi, termasuk beton pratekan"),
    (45, "mutu sedang", "beton pratekan seperti tiang pancang dan gelagar jembatan"),
    (20, "mutu sedang", "beton bertulang seperti pelat lantai jembatan dan gorong-gorong"),
    (15, "mutu rendah", "beton tanpa tulangan seperti trotoar"),
    (10, "mutu rendah", "lantai kerja dan penimbunan kembali"),
]


# ---------- Validasi input ----------


def kolom(nama: str):
    """Batas input mengikuti rentang dataset, karena di luar itu model hanya menebak."""
    batas = INFO["rentang"][nama]
    return Field(ge=batas["min"], le=batas["max"])


class Campuran(BaseModel):
    """Isi permintaan POST: bahan dalam kg per 1 m3 beton, umur dalam hari."""

    semen: float = kolom("semen")
    slag: float = kolom("slag")
    fly_ash: float = kolom("fly_ash")
    air: float = kolom("air")
    superplasticizer: float = kolom("superplasticizer")
    agregat_kasar: float = kolom("agregat_kasar")
    agregat_halus: float = kolom("agregat_halus")
    umur: int = kolom("umur")

    model_config = {
        "json_schema_extra": {
            "examples": [
                {
                    "semen": 330,
                    "slag": 50,
                    "fly_ash": 70,
                    "air": 170,
                    "superplasticizer": 7,
                    "agregat_kasar": 960,
                    "agregat_halus": 780,
                    "umur": 28,
                }
            ]
        }
    }


# ---------- Inferensi model ----------


def hitung(campuran: dict, daftar_umur: list[int]) -> list[dict]:
    """Memprediksi satu resep pada beberapa umur dalam satu panggilan model."""
    X = pd.DataFrame([{**campuran, "umur": umur} for umur in daftar_umur], columns=KOLOM)
    prediksi_mpa = MODEL.predict(X).clip(min=0)  # kuat tekan tidak mungkin negatif
    hasil = []
    for umur, mpa in zip(daftar_umur, prediksi_mpa.tolist()):
        margin = INFO["margin"]["dasar"] + INFO["margin"]["per_mpa"] * mpa
        hasil.append(
            {
                "umur": umur,
                "mpa": round(mpa, 1),
                "bawah": round(max(mpa - margin, 0), 1),
                "atas": round(mpa + margin, 1),
            }
        )
    return hasil


def tentukan_kelas(mpa_28: float) -> dict:
    for batas, kelas, penggunaan in KELAS_MUTU:
        if mpa_28 >= batas:
            return {"nama": kelas, "penggunaan": penggunaan}
    return {"nama": None, "penggunaan": None}


def cari_yang_di_luar_data(ringkasan: dict) -> list[str]:
    """Tiap bahan bisa wajar sendiri-sendiri, tapi gabungannya tidak pernah ada di dataset."""
    rentang = INFO["rentang"]
    return [
        nama
        for nama, nilai in ringkasan.items()
        if not rentang[nama]["min"] <= nilai <= rentang[nama]["max"]
    ]


# ---------- Routing ----------

app = FastAPI(
    title="API Prediksi Kuat Tekan Beton",
    description="Memprediksi kuat tekan beton (MPa) dari komposisi campuran dan umurnya.",
)


@app.get("/api/health")
def health():
    """Dipakai platform hosting untuk memeriksa apakah server hidup."""
    return {"status": "ok"}


@app.get("/api/info")
def info():
    """Rentang input, metrik model, dan data untuk grafik di halaman."""
    return INFO


@app.get("/api/contoh")
def contoh():
    """Satu baris acak dari data uji, lengkap dengan hasil lab aslinya."""
    umur_standar = DATA_UJI["umur"].isin(INFO["umur_kurva"])
    return DATA_UJI[umur_standar].sample(1).iloc[0].to_dict()


@app.post("/api/prediksi")
def prediksi(campuran: Campuran):
    """Menerima satu campuran, mengembalikan kuat tekan dan kurvanya terhadap umur."""
    resep = campuran.model_dump()
    pilihan, umur_28, *kurva = hitung(resep, [campuran.umur, 28, *INFO["umur_kurva"]])
    binder = campuran.semen + campuran.slag + campuran.fly_ash
    ringkasan = {
        "rasio_air_binder": round(campuran.air / binder, 2),
        "total_massa": round(sum(resep[b] for b in BAHAN), 1),
    }
    return {
        **pilihan,
        "mpa_28": umur_28["mpa"],
        "kelas": tentukan_kelas(umur_28["mpa"]),
        "kurva": kurva,
        **ringkasan,
        "di_luar_data": cari_yang_di_luar_data(ringkasan),
    }


# Rute terakhir: selain /api dan /docs, sajikan berkas di folder static (index.html dan kawan-kawan).
app.mount("/", StaticFiles(directory=ROOT / "app" / "static", html=True))
