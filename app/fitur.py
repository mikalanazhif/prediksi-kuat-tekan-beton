"""Preprocessing yang dipakai bersama oleh training dan server.

Keduanya mengimpor fungsi yang sama, jadi data yang masuk ke model saat prediksi
dijamin diolah dengan cara yang sama seperti saat training.
"""

import numpy as np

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
FITUR = KOLOM + ["binder", "rasio_air_semen", "rasio_air_binder", "log_umur"]


def tambah_fitur(X) -> np.ndarray:
    """Menambah empat fitur turunan dari ilmu beton ke delapan input asli."""
    X = np.asarray(X, dtype=np.float64)
    semen, slag, fly_ash, air, umur = X[:, [0, 1, 2, 3, 7]].T
    binder = semen + slag + fly_ash
    turunan = [
        binder,
        air / semen,
        air / binder,  # makin kecil, beton makin kuat
        np.log1p(umur),  # kekuatan naik cepat di awal, lalu melandai
    ]
    return np.column_stack([X, *turunan]).astype(np.float32)
