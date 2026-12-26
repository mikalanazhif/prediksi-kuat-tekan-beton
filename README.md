# Prediksi Kuat Tekan Beton

Aplikasi web untuk memperkirakan kuat tekan beton (MPa) dari komposisi campuran dan umurnya. Prediksinya berasal dari model machine learning yang dilatih sendiri dengan 1.030 hasil uji laboratorium, bukan dari API pihak ketiga.

| | |
|---|---|
| Website | https://prediksi-kuat-tekan-beton-nine.vercel.app/ |
| Dokumentasi API | https://prediksi-kuat-tekan-beton-nine.vercel.app/docs |
| Dibuat oleh | Muhammad Mikala Nazhif (245060300111008) |

![Tampilan aplikasi](docs/tampilan.jpg)

## Fitur utama

1. **Prediksi real-time.** Tujuh bahan diatur lewat slider atau diketik. Setiap perubahan dikirim ke server dan hasilnya langsung muncul.
2. **Rentang, bukan cuma satu angka.** Tiap prediksi disertai rentang yang memuat sekitar 8 dari 10 hasil lab.
3. **Kurva kekuatan** dari umur 3 sampai 365 hari, beserta kelas mutu beton pada umur 28 hari.
4. **Contoh dari data uji.** Satu tombol memuat campuran acak yang tidak pernah dilihat model, lalu membandingkan prediksi dengan hasil lab aslinya.
5. **Peringatan di luar data.** Muncul kalau rasio air/binder atau total beratnya tidak pernah ada di dataset.
6. **Penampang beton.** Porsi batu, pasir, dan pasta pada gambar mengikuti volume campuran yang dipilih.
7. **Panel alur HTTP.** Menampilkan isi permintaan POST terakhir, balasan server, kode status, dan lamanya.

## Arsitektur sistem dan alur jaringan

Halaman web dan REST API berada di satu alamat, jadi cukup satu link dan tidak perlu pengaturan CORS. Vercel mengirim berkas halaman dari CDN, yaitu server salinan yang tersebar di banyak negara. Permintaan ke `/api` dan `/docs` diteruskan ke fungsi Python yang berisi FastAPI dan model.

```mermaid
sequenceDiagram
    actor P as Pengguna
    participant B as Browser
    participant V as Jaringan Vercel
    participant S as Uvicorn + FastAPI
    participant M as Model (.onnx)

    P->>B: Membuka link
    B->>V: HTTPS GET / (port 443)
    V-->>B: index.html, style.css, app.js (dari CDN)
    B->>V: HTTPS GET /api/info
    V->>S: Teruskan ke fungsi Python
    S-->>B: Rentang input dan metrik model (JSON)

    P->>B: Menggeser slider
    B->>V: HTTPS POST /api/prediksi (JSON)
    V->>S: Teruskan ke fungsi Python
    S->>S: Periksa tipe dan rentang nilai
    S->>M: Tabel 10 baris (satu resep, 10 umur)
    M-->>S: Kuat tekan tiap umur
    S-->>B: 200 OK (JSON)
    B-->>P: Angka dan grafik diperbarui
```

Yang terjadi saat pengguna menggeser slider:

1. **Browser menyusun permintaan.** `app.js` mengubah isi form menjadi JSON lalu mengirimnya dengan `POST /api/prediksi`. Selama slider digeser, permintaan berikutnya baru dikirim setelah yang sebelumnya dibalas, supaya server tidak kebanjiran.
2. **Permintaan berjalan lewat HTTPS.** DNS menerjemahkan alamat `vercel.app` menjadi alamat IP, lalu browser membuka koneksi terenkripsi (TLS) ke port 443 milik jaringan Vercel.
3. **Vercel meneruskannya ke fungsi Python** di Singapura. Kalau fungsinya sedang mati karena lama tidak dipakai, Vercel menyalakannya dulu. Ini disebut *cold start*, sehingga permintaan pertama bisa sedikit lebih lambat.
4. **Uvicorn menerima, FastAPI memilih fungsi** berdasarkan metode dan alamatnya.
5. **Pydantic memeriksa isinya.** Nilai yang kosong, bukan angka, atau di luar rentang langsung dibalas `422` tanpa menyentuh model.
6. **Model menghitung** kuat tekan untuk umur yang dipilih, umur 28 hari, dan delapan titik kurva dalam satu panggilan.
7. **Server membalas `200 OK`** berisi JSON lewat jalur yang sama. Browser memperbarui angka dan grafik tanpa memuat ulang halaman.

### Port binding

Port adalah nomor pintu tempat sebuah server mendengarkan permintaan.

- **Di komputer sendiri**, perintah `uvicorn app.main:app` membuka port 8000 di `127.0.0.1`. Alamat itu hanya bisa dijangkau dari komputer yang sama, jadi belum publik.
- **Di Vercel**, runtime Python menyalakan Uvicorn di port kosong yang dipilih sistem operasi, lalu melaporkan nomornya ke platform. Pengunjung tetap masuk lewat port 443 (HTTPS), dan Vercel yang menyambungkannya. Karena itu tidak ada nomor port yang ditulis di kode.
- **Di server biasa** seperti VPS atau Docker, port harus dibuka sendiri dengan `--host 0.0.0.0 --port $PORT`. `0.0.0.0` artinya menerima koneksi dari luar, bukan hanya dari komputer itu sendiri.

### Daftar rute

| Metode | Alamat | Kegunaan |
|---|---|---|
| GET | `/` | Halaman web (HTML, CSS, JavaScript) |
| GET | `/api/info` | Rentang input, metrik model, dan data grafik |
| GET | `/api/contoh` | Satu baris acak dari data uji |
| POST | `/api/prediksi` | Menerima campuran, membalas prediksi |
| GET | `/api/health` | Cara cepat memeriksa apakah server hidup |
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
7. Simpan model ke format ONNX untuk server, lalu pastikan hasilnya sama dengan model aslinya.

Hasil validasi silang pada data latih:

| Model | MAE (MPa) | RMSE (MPa) | R² |
|---|---|---|---|
| Regresi linear (Ridge) | 5,63 | 7,22 | 0,803 |
| Neural network (MLP 64-32) | 4,54 | 6,38 | 0,842 |
| Random Forest | 4,19 | 5,97 | 0,866 |
| Gradient Boosting | 3,98 | 5,81 | 0,872 |
| **Gradient Boosting + arah fisika (dipakai)** | **4,15** | **6,07** | **0,861** |

**Hasil akhir di data uji: MAE 3,63 MPa, RMSE 4,86 MPa, R² 0,90.** Sebanyak 84% hasil lab jatuh di dalam rentang yang ditampilkan aplikasi.

### Kenapa memilih model yang sedikit kurang akurat?

Gradient Boosting biasa menang tipis di angka, tetapi jawabannya kadang melawan ilmu beton. Hasil pemeriksaan pada 86 resep uji:

| Kejanggalan | Gradient Boosting biasa | Model yang dipakai |
|---|---|---|
| Air ditambah 10 kg, prediksinya malah naik | 18,6% resep | 0% |
| Semen ditambah 20 kg, prediksinya malah turun | 9,3% resep | 0% |
| Umur bertambah, prediksinya malah turun | 4,7% resep | 0% |

Model yang dipakai diberi batasan arah lewat parameter `monotonic_cst`, jadi ketiga kejanggalan itu tidak bisa terjadi. Harganya MAE naik 0,16 MPa. Untuk alat yang slidernya digeser-geser pengguna, arah yang benar lebih penting.

### Kenapa data dibagi per resep, bukan per baris?

Satu resep biasanya diuji pada beberapa umur. Kalau barisnya diacak biasa, resep yang sama muncul di data latih dan data penguji sekaligus, sehingga model terlihat lebih pintar dari kenyataannya. Pada validasi silang, pembagian acak memberi MAE 3,22 MPa, sedangkan pembagian per resep memberi 4,15 MPa. Angka kedua yang jujur, karena pengguna akan memasukkan resep baru.

### Kenapa ada dua berkas model?

Model dilatih dengan scikit-learn dan disimpan sebagai `.joblib`. Untuk server, model yang sama diubah ke `.onnx`, format umum untuk menjalankan model tanpa library training-nya. Paket server menyusut dari sekitar 285 MB menjadi 178 MB dan menyala lebih cepat. Hasilnya tetap sama: `train.py` membandingkan keduanya dan berhenti kalau bedanya lebih dari 0,001 MPa.

## Bedah kode inti

### 1. Preprocessing data (`app/fitur.py`)

```python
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
```

- Kekuatan beton lebih ditentukan oleh perbandingan air terhadap binder daripada oleh jumlah air saja. Dengan fitur turunan, model tidak perlu menebak perbandingan itu sendiri.
- `train.py` dan `main.py` mengimpor fungsi yang sama. Preprocessing saat training dan saat prediksi dijamin tidak berbeda.
- Urutan kolomnya tetap: tujuh bahan, umur, lalu empat fitur turunan.

### 2. Pemanggilan dan inferensi model (`app/main.py`)

```python
# Dimuat sekali saat server menyala, bukan setiap kali ada permintaan.
MODEL = onnxruntime.InferenceSession(ROOT / "model" / "model_beton.onnx")
```

```python
def hitung(campuran: dict, daftar_umur: list[int]) -> list[dict]:
    """Memprediksi satu resep pada beberapa umur dalam satu panggilan model."""
    bahan = [campuran[nama] for nama in BAHAN]
    X = tambah_fitur([[*bahan, umur] for umur in daftar_umur])
    keluaran = MODEL.run(None, {"X": X})[0]
    prediksi_mpa = keluaran.ravel().clip(min=0)  # kuat tekan tidak mungkin negatif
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
git clone https://github.com/GANTI-USERNAME/prediksi-kuat-tekan-beton.git
cd prediksi-kuat-tekan-beton
python -m venv .venv
.venv\Scripts\activate          # Mac/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

Buka http://127.0.0.1:8000. Untuk melatih ulang model:

```bash
pip install -r training/requirements.txt
python -m training.train
```

## Deployment dari GitHub ke Vercel

1. Unggah proyek ini ke repository GitHub.
2. Daftar di [vercel.com/signup](https://vercel.com/signup) memakai akun GitHub, dengan paket Hobby (gratis).
3. Buka [vercel.com/new](https://vercel.com/new), hubungkan GitHub, lalu impor repository ini.
4. Klik **Deploy**. Tidak ada pengaturan yang perlu diisi.
5. Setelah selesai, link publiknya ada di bagian **Domains** pada halaman proyek.

Yang dilakukan Vercel setelah tombol itu diklik:

1. Menyalin isi repository dari GitHub.
2. Mengenali FastAPI dari `requirements.txt` dan `vercel.json`, lalu memasang library-nya.
3. Menemukan variabel `app` di `app/main.py` dan membungkusnya menjadi fungsi Python.
4. Menyalin isi `app/static` ke CDN.
5. Membuat alamat `vercel.app` lengkap dengan sertifikat HTTPS.

Setiap perubahan di branch `main` memicu proses yang sama secara otomatis.

`vercel.json` berisi dua pengaturan: `framework` memastikan proyek dibaca sebagai FastAPI, dan `regions` menempatkan server di Singapura (`sin1`) supaya dekat dari Indonesia.

Kenapa bukan Hugging Face Spaces? Membuat Space yang menjalankan server (Gradio atau Docker) di sana [sekarang butuh paket berbayar](https://huggingface.co/docs/hub/en/spaces-overview).

Kalau ada masalah:

| Gejala | Penyebab | Perbaikan |
|---|---|---|
| Pengunjung diminta login Vercel | Yang dibagikan alamat panjang milik satu deployment | Bagikan alamat dari bagian Domains |
| Build gagal, `app` tidak ditemukan | Proyek berada di dalam subfolder repository | Pindahkan isinya ke akar repository, atau atur Root Directory |
| Halaman terbuka, tapi angka tidak muncul | Fungsi Python bermasalah | Buka tab Logs di proyek Vercel |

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
  model_beton.onnx     model yang dipakai server
  model_beton.joblib   model asli scikit-learn beserta preprocessing-nya
  metadata.json        metrik, rentang input, dan data grafik
training/
  train.py             training, perbandingan model, dan evaluasi
  requirements.txt     library tambahan untuk training
requirements.txt       library untuk server
vercel.json            pengaturan deployment
```

## Keterbatasan

- Data berasal dari kumpulan uji lab yang terbit tahun 1998. Semen dan agregat Indonesia masa kini bisa berperilaku berbeda.
- Datanya sendiri tidak selalu konsisten. Ada resep dan umur yang persis sama dengan hasil uji berbeda sampai 33 MPa, jadi model mana pun punya batas ketelitian.
- Kelas mutu memakai batas fc′ dari Bina Marga. fc′ adalah kuat tekan yang disyaratkan, sedangkan model memperkirakan kuat tekan rata-rata, jadi labelnya hanya ancar-ancar.
- Hasilnya untuk belajar dan perkiraan awal. Keputusan struktur tetap butuh uji tekan di laboratorium.

## Sumber

- Dataset: Yeh, I-Cheng (1998). *Concrete Compressive Strength*. UCI Machine Learning Repository. https://doi.org/10.24432/C5PK67. Lisensi CC BY 4.0. Nama kolom diterjemahkan dan baris kembar dibuang saat training.
- Kelas mutu beton: Tabel SKh.1.7.1.1, Spesifikasi Khusus Interim Beton, Direktorat Jenderal Bina Marga, 2025.
- Huruf: Archivo, lisensi SIL Open Font License 1.1 (`app/static/font/OFL.txt`).
