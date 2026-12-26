# Prediksi Kuat Tekan Beton

Aplikasi web untuk memperkirakan kuat tekan beton (MPa) dari komposisi campuran dan umurnya. Prediksinya berasal dari model machine learning yang dilatih sendiri dengan 1.030 hasil uji laboratorium, bukan dari API pihak ketiga.

| | |
|---|---|
| Website | https://GANTI-NAMA-SERVICE.onrender.com |
| Dokumentasi API | https://GANTI-NAMA-SERVICE.onrender.com/docs |
| Dibuat oleh | Muhammad Mikala Nazhif (245060300111008) |

![Tampilan aplikasi](docs/tampilan.jpg)

Server gratis tertidur setelah 15 menit tanpa pengunjung. Kalau halaman lama terbuka, tunggu sekitar satu menit.

## Fitur utama

1. **Prediksi real-time.** Tujuh bahan diatur lewat slider atau diketik. Setiap perubahan dikirim ke server dan hasilnya langsung muncul.
2. **Rentang, bukan cuma satu angka.** Tiap prediksi disertai rentang yang memuat sekitar 8 dari 10 hasil lab.
3. **Kurva kekuatan** dari umur 3 sampai 365 hari, beserta kelas mutu beton pada umur 28 hari.
4. **Contoh dari data uji.** Satu tombol memuat campuran acak yang tidak pernah dilihat model, lalu membandingkan prediksi dengan hasil lab aslinya.
5. **Peringatan di luar data.** Muncul kalau rasio air/binder atau total beratnya tidak pernah ada di dataset.
6. **Penampang beton.** Porsi batu, pasir, dan pasta pada gambar mengikuti volume campuran yang dipilih.
7. **Panel alur HTTP.** Menampilkan isi permintaan POST terakhir, balasan server, kode status, dan lamanya.

## Arsitektur sistem dan alur jaringan

Satu server menangani halaman web sekaligus REST API, jadi cukup satu link dan tidak perlu pengaturan CORS.

```mermaid
sequenceDiagram
    actor P as Pengguna
    participant B as Browser
    participant L as Load balancer Render
    participant S as Uvicorn + FastAPI
    participant M as Model (.joblib)

    P->>B: Membuka link
    B->>L: HTTPS GET / (port 443)
    L->>S: HTTP GET / ke 0.0.0.0:$PORT
    S-->>B: index.html, style.css, app.js
    B->>S: GET /api/info
    S-->>B: Rentang input dan metrik model (JSON)

    P->>B: Menggeser slider
    B->>L: HTTPS POST /api/prediksi (JSON)
    L->>S: HTTP POST ke 0.0.0.0:$PORT
    S->>S: Periksa tipe dan rentang nilai
    S->>M: Tabel 10 baris (satu resep, 10 umur)
    M-->>S: Kuat tekan tiap umur
    S-->>B: 200 OK (JSON)
    B-->>P: Angka dan grafik diperbarui
```

Yang terjadi saat pengguna menggeser slider:

1. **Browser menyusun permintaan.** `app.js` mengubah isi form menjadi JSON lalu mengirimnya dengan `POST /api/prediksi`. Selama slider digeser, permintaan berikutnya baru dikirim setelah yang sebelumnya dibalas, supaya server tidak kebanjiran.
2. **Permintaan berjalan lewat HTTPS.** DNS menerjemahkan alamat `onrender.com` menjadi alamat IP, lalu browser membuka koneksi terenkripsi (TLS) ke port 443 milik load balancer Render.
3. **Load balancer meneruskannya.** Enkripsi dibuka di sini, lalu permintaan diteruskan sebagai HTTP biasa ke port tempat aplikasi mendengarkan.
4. **Uvicorn menerima, FastAPI memilih fungsi** berdasarkan metode dan alamatnya.
5. **Pydantic memeriksa isinya.** Nilai yang kosong, bukan angka, atau di luar rentang langsung dibalas `422` tanpa menyentuh model.
6. **Model menghitung** kuat tekan untuk umur yang dipilih, umur 28 hari, dan delapan titik kurva dalam satu panggilan.
7. **Server membalas `200 OK`** berisi JSON lewat jalur yang sama. Browser memperbarui angka dan grafik tanpa memuat ulang halaman.

### Port binding

Server dijalankan dengan `--host 0.0.0.0 --port $PORT`.

- `127.0.0.1` hanya menerima koneksi dari komputer itu sendiri. `0.0.0.0` menerima dari semua antarmuka jaringan, jadi load balancer bisa menjangkau aplikasi.
- Nomor port tidak ditulis mati di kode. Platform hosting yang menentukannya lewat variabel lingkungan `PORT` (di Render bawaannya 10000).

### Daftar rute

| Metode | Alamat | Kegunaan |
|---|---|---|
| GET | `/` | Halaman web (HTML, CSS, JavaScript) |
| GET | `/api/info` | Rentang input, metrik model, dan data grafik |
| GET | `/api/contoh` | Satu baris acak dari data uji |
| POST | `/api/prediksi` | Menerima campuran, membalas prediksi |
| GET | `/api/health` | Pemeriksaan oleh platform hosting |
| GET | `/docs` | Dokumentasi API interaktif dari FastAPI |

`GET` dipakai untuk mengambil data. `POST` dipakai untuk prediksi karena browser mengirim delapan nilai di badan permintaan.

## Model machine learning

**Kasus:** regresi pada data tabular. **Data:** [Concrete Compressive Strength](https://doi.org/10.24432/C5PK67) dari UCI, berisi 1.030 hasil uji. Inputnya tujuh bahan (kg per m³) dan umur (hari). Targetnya kuat tekan (MPa).

Langkah di `training/train.py`:

1. Buang 25 baris kembar. Tersisa 1.005 baris dari 427 resep.
2. Sisihkan 20% resep sebagai data uji: 192 baris dari 86 resep.
3. Tambahkan empat fitur turunan: jumlah binder, rasio air/semen, rasio air/binder, dan logaritma umur.
4. Cari pengaturan terbaik dengan grid search dan validasi silang 5 lipatan.
5. Bandingkan dengan empat model lain.
6. Nilai model terpilih satu kali di data uji.

Hasil validasi silang pada data latih:

| Model | MAE (MPa) | RMSE (MPa) | R² |
|---|---|---|---|
| Regresi linear (Ridge) | 5,63 | 7,22 | 0,803 |
| Neural network (MLP 64-32) | 4,56 | 6,38 | 0,843 |
| Random Forest | 4,19 | 5,97 | 0,866 |
| Gradient Boosting | 3,98 | 5,80 | 0,873 |
| **Gradient Boosting + arah fisika (dipakai)** | **4,14** | **6,05** | **0,862** |

**Hasil akhir di data uji: MAE 3,64 MPa, RMSE 4,89 MPa, R² 0,90.** Sebanyak 84% hasil lab jatuh di dalam rentang yang ditampilkan aplikasi.

### Kenapa memilih model yang sedikit kurang akurat?

Gradient Boosting biasa menang tipis di angka, tetapi jawabannya kadang melawan ilmu beton. Hasil pemeriksaan pada 86 resep uji:

| Kejanggalan | Gradient Boosting biasa | Model yang dipakai |
|---|---|---|
| Air ditambah 10 kg, prediksinya malah naik | 18,6% resep | 0% |
| Semen ditambah 20 kg, prediksinya malah turun | 9,3% resep | 0% |
| Umur bertambah, prediksinya malah turun | 4,7% resep | 0% |

Model yang dipakai diberi batasan arah lewat parameter `monotonic_cst`, jadi ketiga kejanggalan itu tidak bisa terjadi. Harganya MAE naik 0,16 MPa. Untuk alat yang slidernya digeser-geser pengguna, arah yang benar lebih penting.

### Kenapa data dibagi per resep, bukan per baris?

Satu resep biasanya diuji pada beberapa umur. Kalau barisnya diacak biasa, resep yang sama muncul di data latih dan data penguji sekaligus, sehingga model terlihat lebih pintar dari kenyataannya. Pada validasi silang, pembagian acak memberi MAE 3,22 MPa, sedangkan pembagian per resep memberi 4,14 MPa. Angka kedua yang jujur, karena pengguna akan memasukkan resep baru.

## Bedah kode inti

### 1. Preprocessing data (`app/fitur.py`)

```python
def tambah_fitur(X: pd.DataFrame) -> pd.DataFrame:
    """Menambah empat fitur turunan dari ilmu beton ke delapan input asli."""
    X = X[KOLOM].copy()
    X["binder"] = X["semen"] + X["slag"] + X["fly_ash"]
    X["rasio_air_semen"] = X["air"] / X["semen"]
    X["rasio_air_binder"] = X["air"] / X["binder"]  # makin kecil, beton makin kuat
    X["log_umur"] = np.log1p(X["umur"])  # kekuatan naik cepat di awal, lalu melandai
    return X
```

- Kekuatan beton lebih ditentukan oleh perbandingan air terhadap binder daripada oleh jumlah air saja. Dengan fitur turunan, model tidak perlu menebak perbandingan itu sendiri.
- Fungsi ini menjadi langkah pertama `Pipeline` yang ikut tersimpan di file `.joblib`. Preprocessing saat training dan saat prediksi dijamin sama.
- `X[KOLOM]` memaksa urutan kolom tetap sama.

### 2. Pemanggilan dan inferensi model (`app/main.py`)

```python
# Dimuat sekali saat server menyala, bukan setiap kali ada permintaan.
MODEL = joblib.load(ROOT / "model" / "model_beton.joblib")
```

```python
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
```

- Model dibaca dari disk sekali saja, saat server menyala. Setelah itu tiap prediksi memakai model yang sudah ada di memori, jadi balasannya cepat.
- Satu permintaan butuh prediksi di 10 umur. Semuanya disusun jadi satu tabel supaya model cukup dipanggil sekali.
- `margin` adalah lebar rentang ketidakpastian. Rumusnya didapat dari selisih prediksi pada validasi silang: 2,411 + 0,1196 × prediksi.

### 3. Validasi dan routing API (`app/main.py`)

```python
def kolom(nama: str):
    """Batas input mengikuti rentang dataset, karena di luar itu model hanya menebak."""
    batas = INFO["rentang"][nama]
    return Field(ge=batas["min"], le=batas["max"])
```

```python
@app.post("/api/prediksi")
def prediksi(campuran: Campuran):
    """Menerima satu campuran, mengembalikan kuat tekan dan kurvanya terhadap umur."""
    resep = campuran.model_dump()
    pilihan, umur_28, *kurva = hitung(resep, [campuran.umur, 28, *INFO["umur_kurva"]])
```

- `@app.post("/api/prediksi")` memasangkan metode dan alamat dengan fungsi di bawahnya.
- Karena parameternya bertipe `Campuran`, FastAPI otomatis membaca JSON, memeriksa delapan nilainya, dan membalas `422` kalau ada yang salah. Fungsi `prediksi` hanya berjalan kalau datanya sah.
- `app.mount("/", StaticFiles(...))` ditaruh paling akhir karena rute diperiksa berurutan. Kalau ditaruh di awal, semua alamat `/api` akan dianggap nama berkas.

### 4. Pengiriman dari browser (`app/static/app.js`)

```js
    const respons = await fetch("/api/prediksi", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(dikirim),
    });
```

- Header `Content-Type` memberi tahu server bahwa badan permintaan berupa JSON.
- Alamatnya relatif (`/api/prediksi`), jadi kode yang sama jalan di komputer sendiri maupun di server publik.
- Kalau server belum menjawab, halaman menampilkan status dan mencoba lagi tiap 5 detik.

## Menjalankan di komputer sendiri

Butuh Python 3.12 atau lebih baru.

```bash
git clone https://github.com/mikalanazhif/prediksi-kuat-tekan-beton.git
cd prediksi-kuat-tekan-beton
python -m venv .venv
.venv\Scripts\activate          # Mac/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

Buka http://127.0.0.1:8000. Untuk melatih ulang model, jalankan `python -m training.train` (sekitar setengah menit).

## Deployment dari GitHub ke Render

1. Unggah proyek ini ke repository GitHub.
2. Daftar di [dashboard.render.com](https://dashboard.render.com) dan hubungkan akun GitHub.
3. Klik **New**, pilih **Web Service**, lalu pilih repository ini.
4. Isi formulirnya:

   | Kolom | Isi |
   |---|---|
   | Language | Python 3 |
   | Branch | main |
   | Region | Singapore |
   | Build Command | `pip install -r requirements.txt` |
   | Start Command | `uvicorn app.main:app --host 0.0.0.0 --port $PORT` |
   | Compute / Instance Type | Free |
   | Health Check Path (di bagian Advanced) | `/api/health` |

5. Klik **Deploy** dan tunggu sampai log menampilkan `Uvicorn running on http://0.0.0.0:10000`.

Setelah tombol itu diklik, Render menyalin isi repository, memasang library dengan Build Command, menyalakan server dengan Start Command, mendeteksi port yang terbuka, lalu mengarahkan alamat `onrender.com` ke sana lengkap dengan sertifikat HTTPS. Setiap `git push` ke branch `main` memicu proses yang sama secara otomatis.

Kenapa bukan Hugging Face Spaces? Membuat Space yang menjalankan server (Gradio atau Docker) di sana [sekarang butuh paket berbayar](https://huggingface.co/docs/hub/en/spaces-overview).

Kalau ada masalah:

| Gejala | Penyebab | Perbaikan |
|---|---|---|
| Deploy gagal karena port tidak terdeteksi | Server tidak mendengarkan di `0.0.0.0:$PORT` | Samakan Start Command dengan tabel di atas |
| `No module named 'app'` | Proyek berada di dalam subfolder repository | Pindahkan isinya ke akar repository, atau isi Root Directory |
| Pemasangan library gagal | Versi Python berbeda | Pastikan berkas `.python-version` ikut terunggah |
| Halaman pertama lama terbuka | Server gratis sedang bangun | Tunggu sekitar satu menit |

## Struktur folder

```
app/
  main.py              server, validasi, inferensi, routing
  fitur.py             preprocessing, dipakai training dan server
  static/              halaman web: index.html, style.css, app.js, grafik.js
data/
  concrete.csv         dataset asli
  data_uji.csv         20% resep yang disisihkan untuk pengujian
model/
  model_beton.joblib   bobot model beserta preprocessing-nya
  metadata.json        metrik, rentang input, dan data grafik
training/
  train.py             training, perbandingan model, dan evaluasi
.python-version        versi Python untuk server
requirements.txt       daftar library
```

## Keterbatasan

- Data berasal dari kumpulan uji lab yang terbit tahun 1998. Semen dan agregat Indonesia masa kini bisa berperilaku berbeda.
- Datanya sendiri tidak selalu konsisten. Ada resep dan umur yang persis sama dengan hasil uji berbeda sampai 33 MPa, jadi model mana pun punya batas ketelitian.
- Kelas mutu memakai batas fc′ dari Bina Marga. fc′ adalah kuat tekan yang disyaratkan, sedangkan model memperkirakan kuat tekan rata-rata, jadi labelnya hanya ancar-ancar.
- Hasilnya untuk belajar dan perkiraan awal, bukan pengganti uji tekan di laboratorium.

## Sumber

- Dataset: Yeh, I-Cheng (1998). *Concrete Compressive Strength*. UCI Machine Learning Repository. https://doi.org/10.24432/C5PK67. Lisensi CC BY 4.0. Nama kolom diterjemahkan dan baris kembar dibuang saat training.
- Kelas mutu beton: Tabel SKh.1.7.1.1, Spesifikasi Khusus Interim Beton, Direktorat Jenderal Bina Marga, 2025.
- Huruf: Archivo, lisensi SIL Open Font License 1.1 (`app/static/font/OFL.txt`).
