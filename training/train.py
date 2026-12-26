"""Melatih model prediksi kuat tekan beton lalu menyimpannya untuk server.

Jalankan dari folder utama proyek:

    pip install -r training/requirements.txt
    python -m training.train

Hasilnya:
    model/model_beton.joblib   pipeline scikit-learn lengkap (preprocessing + model)
    model/model_beton.onnx     model yang sama dalam format ringan, dipakai server
    model/metadata.json        metrik, rentang input, dan data untuk grafik
    data/data_uji.csv          data uji yang tidak pernah dilihat model
"""

import json
import platform
from pathlib import Path

import joblib
import numpy as np
import onnxruntime
import pandas as pd
import sklearn
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.inspection import permutation_importance
from sklearn.linear_model import QuantileRegressor, RidgeCV
from sklearn.metrics import mean_absolute_error, r2_score, root_mean_squared_error
from sklearn.model_selection import (
    GridSearchCV,
    GroupKFold,
    GroupShuffleSplit,
    KFold,
    cross_val_predict,
    cross_validate,
)
from sklearn.neural_network import MLPRegressor
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import FunctionTransformer, StandardScaler
from skl2onnx import to_onnx

from app.fitur import BAHAN, FITUR, KOLOM, tambah_fitur

ROOT = Path(__file__).resolve().parent.parent
SEED = 42
UMUR_KURVA = [3, 7, 14, 28, 56, 90, 180, 365]

NAMA_KOLOM = {
    "cement": "semen",
    "slag": "slag",
    "ash": "fly_ash",
    "water": "air",
    "superplastic": "superplasticizer",
    "coarseagg": "agregat_kasar",
    "fineagg": "agregat_halus",
    "age": "umur",
    "strength": "kuat_tekan",
}

# Arah pengaruh yang sudah pasti menurut ilmu beton.
#  1 = kalau fitur naik, prediksi tidak boleh turun
# -1 = kalau fitur naik, prediksi tidak boleh naik
ARAH = {
    "semen": 1,
    "binder": 1,
    "umur": 1,
    "log_umur": 1,
    "air": -1,
    "rasio_air_semen": -1,
    "rasio_air_binder": -1,
}
ARAH_PER_FITUR = [ARAH.get(nama, 0) for nama in FITUR]

SKOR = {
    "mae": "neg_mean_absolute_error",
    "rmse": "neg_root_mean_squared_error",
    "r2": "r2",
}


def siapkan_data() -> pd.DataFrame:
    """Membaca CSV asli, mengganti nama kolom, dan membuang baris kembar."""
    data = pd.read_csv(ROOT / "data" / "concrete.csv").rename(columns=NAMA_KOLOM)
    return data.drop_duplicates().reset_index(drop=True)


def rakit(*langkah) -> Pipeline:
    """Semua model memakai preprocessing yang sama di langkah pertama."""
    return Pipeline([("fitur", FunctionTransformer(tambah_fitur)), *langkah])


def model_boosting(**parameter) -> HistGradientBoostingRegressor:
    return HistGradientBoostingRegressor(
        max_iter=600, l2_regularization=1.0, random_state=SEED, **parameter
    )


def validasi_silang(model, X, y, cv, kelompok=None) -> dict:
    hasil = cross_validate(model, X, y, groups=kelompok, cv=cv, scoring=SKOR, n_jobs=-1)
    return {nama: round(float(abs(hasil[f"test_{nama}"].mean())), 3) for nama in SKOR}


def persen_melawan_fisika(model, resep: pd.DataFrame) -> dict:
    """Persentase resep yang arah prediksinya bertentangan dengan ilmu beton."""

    def prediksi(**ubah):
        return model.predict(resep.assign(**ubah)[KOLOM])

    awal = prediksi(umur=28)
    kurva = np.column_stack([prediksi(umur=u) for u in UMUR_KURVA])
    kasus = {
        "air_ditambah_malah_menguat": prediksi(umur=28, air=resep["air"] + 10) > awal + 0.1,
        "semen_ditambah_malah_melemah": prediksi(umur=28, semen=resep["semen"] + 20) < awal - 0.1,
        "umur_bertambah_malah_melemah": (np.diff(kurva, axis=1) < -0.1).any(axis=1),
    }
    return {nama: round(float(kena.mean() * 100), 1) for nama, kena in kasus.items()}


def simpan_onnx(model, X: pd.DataFrame) -> None:
    """Mengubah model ke ONNX, supaya server tidak perlu memasang scikit-learn yang besar."""
    fitur = tambah_fitur(X)
    isi = to_onnx(model.named_steps["model"], fitur[:1]).SerializeToString()
    (ROOT / "model" / "model_beton.onnx").write_bytes(isi)

    hasil_onnx = onnxruntime.InferenceSession(isi).run(None, {"X": fitur})[0].ravel()
    beda = np.abs(hasil_onnx - model.predict(X)).max()
    print(f"Beda terbesar ONNX dan scikit-learn: {beda:.6f} MPa")
    assert beda < 0.001, "Model ONNX tidak sama dengan model aslinya"


def main() -> None:
    # 1. Data. Satu resep campuran bisa muncul beberapa kali dengan umur berbeda,
    #    jadi setiap resep diberi nomor kelompok.
    data = siapkan_data()
    X, y = data[KOLOM], data["kuat_tekan"]
    kelompok = data.groupby(BAHAN).ngroup()

    # 2. Pisahkan 20% resep sebagai data uji. Pemisahan per resep mencegah resep
    #    yang sama muncul di data latih dan data uji sekaligus (kebocoran data).
    pemisah = GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=SEED)
    latih, uji = next(pemisah.split(X, y, kelompok))
    X_latih, y_latih, kelompok_latih = X.iloc[latih], y.iloc[latih], kelompok.iloc[latih]
    X_uji, y_uji = X.iloc[uji], y.iloc[uji]
    cv = GroupKFold(n_splits=5, shuffle=True, random_state=SEED)

    # 3. Cari pengaturan terbaik untuk model utama, hanya memakai data latih.
    pencarian = GridSearchCV(
        rakit(("model", model_boosting(monotonic_cst=ARAH_PER_FITUR))),
        {
            "model__learning_rate": [0.05, 0.1],
            "model__max_leaf_nodes": [15, 31],
            "model__min_samples_leaf": [5, 10],
        },
        scoring="neg_mean_absolute_error",
        cv=cv,
        n_jobs=-1,
    ).fit(X_latih, y_latih, groups=kelompok_latih)
    model = pencarian.best_estimator_
    parameter = {k.removeprefix("model__"): v for k, v in pencarian.best_params_.items()}

    # 4. Bandingkan dengan model lain memakai validasi silang yang sama.
    calon = {
        "Regresi linear (Ridge)": rakit(
            ("skala", StandardScaler()), ("model", RidgeCV(np.logspace(-3, 3, 13)))
        ),
        "Neural network (MLP 64-32)": rakit(
            ("skala", StandardScaler()),
            (
                "model",
                MLPRegressor(
                    hidden_layer_sizes=(64, 32), alpha=1.0, max_iter=3000, random_state=SEED
                ),
            ),
        ),
        "Random Forest": rakit(("model", RandomForestRegressor(400, random_state=SEED))),
        "Gradient Boosting": rakit(("model", model_boosting(**parameter))),
        "Gradient Boosting + arah fisika": model,
    }
    perbandingan = []
    for nama, kandidat in calon.items():
        skor = validasi_silang(kandidat, X_latih, y_latih, cv, kelompok_latih)
        perbandingan.append({"model": nama, **skor})
        print(f"{nama:32s} MAE {skor['mae']:.2f}  RMSE {skor['rmse']:.2f}  R2 {skor['r2']:.3f}")

    # Pembanding: kalau baris diacak biasa, skornya terlihat lebih bagus dari kenyataan.
    acak = validasi_silang(model, X_latih, y_latih, KFold(5, shuffle=True, random_state=SEED))

    # 5. Rentang prediksi: cari garis margin = dasar + per_mpa * prediksi yang memuat
    #    80% selisih pada validasi silang. Beton yang lebih kuat selisihnya lebih besar.
    prediksi_silang = cross_val_predict(
        model, X_latih, y_latih, groups=kelompok_latih, cv=cv, n_jobs=-1
    )
    garis = QuantileRegressor(quantile=0.8, alpha=0).fit(
        prediksi_silang.reshape(-1, 1), np.abs(y_latih - prediksi_silang)
    )
    margin = {
        "dasar": round(float(garis.intercept_), 3),
        "per_mpa": round(float(garis.coef_[0]), 4),
    }

    # 6. Nilai akhir pada data uji. Data ini baru dipakai di sini.
    prediksi_uji = model.predict(X_uji)
    di_dalam = np.abs(y_uji - prediksi_uji) <= margin["dasar"] + margin["per_mpa"] * prediksi_uji
    skor_uji = {
        "mae": round(float(mean_absolute_error(y_uji, prediksi_uji)), 2),
        "rmse": round(float(root_mean_squared_error(y_uji, prediksi_uji)), 2),
        "r2": round(float(r2_score(y_uji, prediksi_uji)), 3),
        "persen_dalam_rentang": round(float(di_dalam.mean() * 100), 1),
    }
    print("Data uji:", skor_uji, "| margin:", margin)

    resep_uji = X_uji[BAHAN].drop_duplicates()
    melawan_fisika = {
        "tanpa_arah": persen_melawan_fisika(
            calon["Gradient Boosting"].fit(X_latih, y_latih), resep_uji
        ),
        "dengan_arah": persen_melawan_fisika(model, resep_uji),
    }

    # 7. Pengaruh tiap input: seberapa besar kesalahan naik kalau nilainya diacak.
    pengaruh = permutation_importance(
        model, X_uji, y_uji, scoring="neg_mean_absolute_error", n_repeats=30, random_state=SEED
    )
    urutan = np.argsort(pengaruh.importances_mean)[::-1]

    # 8. Simpan semuanya untuk dipakai server.
    rentang = {k: {"min": float(X[k].min()), "max": float(X[k].max())} for k in KOLOM}
    for nama, nilai in {
        "total_massa": X[BAHAN].sum(axis=1),
        "rasio_air_binder": X["air"] / (X["semen"] + X["slag"] + X["fly_ash"]),
    }.items():
        rentang[nama] = {"min": round(float(nilai.min()), 2), "max": round(float(nilai.max()), 2)}

    metadata = {
        "versi": {"python": platform.python_version(), "scikit_learn": sklearn.__version__},
        "data": {
            "baris_latih": len(latih),
            "baris_uji": len(uji),
            "resep_latih": int(kelompok.iloc[latih].nunique()),
            "resep_uji": int(kelompok.iloc[uji].nunique()),
        },
        "parameter": parameter,
        "perbandingan": perbandingan,
        "acak_biasa": acak,
        "melawan_fisika": melawan_fisika,
        "uji": skor_uji,
        "margin": margin,
        "umur_kurva": UMUR_KURVA,
        "rentang": rentang,
        "pengaruh": [
            {"nama": KOLOM[i], "mae_naik": round(float(pengaruh.importances_mean[i]), 2)}
            for i in urutan
        ],
        "titik_uji": [
            {"lab": round(float(a), 2), "prediksi": round(float(p), 2), "umur": int(u)}
            for a, p, u in zip(y_uji, prediksi_uji, X_uji["umur"])
        ],
    }
    (ROOT / "model").mkdir(exist_ok=True)
    joblib.dump(model, ROOT / "model" / "model_beton.joblib", compress=3)
    simpan_onnx(model, X)
    teks = json.dumps(metadata, indent=2, ensure_ascii=False)
    (ROOT / "model" / "metadata.json").write_text(teks, encoding="utf-8")
    data.iloc[uji].to_csv(ROOT / "data" / "data_uji.csv", index=False)
    print("Model tersimpan di folder model/")


if __name__ == "__main__":
    main()
