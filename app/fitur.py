"""Preprocessing yang dipakai bersama oleh training dan server.

Fungsi ini sengaja ditaruh di modul sendiri. File .joblib hanya menyimpan
rujukan ke nama fungsi (app.fitur.tambah_fitur), bukan isi fungsinya, jadi
server harus bisa mengimpor modul yang sama dengan yang dipakai saat training.
"""

import numpy as np
import pandas as pd

# Tujuh bahan dalam kg per 1 m3 beton. Urutannya harus sama saat training dan prediksi.
BAHAN = [
    "semen",
    "slag",
    "fly_ash",
    "air",
    "superplasticizer",
    "agregat_kasar",
    "agregat_halus",
]
KOLOM = BAHAN + ["umur"]


def tambah_fitur(X: pd.DataFrame) -> pd.DataFrame:
    """Menambah empat fitur turunan dari ilmu beton ke delapan input asli."""
    X = X[KOLOM].copy()
    X["binder"] = X["semen"] + X["slag"] + X["fly_ash"]
    X["rasio_air_semen"] = X["air"] / X["semen"]
    X["rasio_air_binder"] = X["air"] / X["binder"]  # makin kecil, beton makin kuat
    X["log_umur"] = np.log1p(X["umur"])  # kekuatan naik cepat di awal, lalu melandai
    return X
