/* Alur halaman: baca form, kirim ke server lewat POST, tampilkan balasannya. */

const BAHAN = [
  { id: "semen", nama: "Semen" },
  { id: "slag", nama: "Slag", keterangan: "terak tanur tinggi" },
  { id: "fly_ash", nama: "Fly ash", keterangan: "abu terbang" },
  { id: "air", nama: "Air" },
  { id: "superplasticizer", nama: "Superplasticizer", langkah: 0.1 },
  { id: "agregat_kasar", nama: "Agregat kasar", keterangan: "kerikil" },
  { id: "agregat_halus", nama: "Agregat halus", keterangan: "pasir" },
];
const NAMA_INPUT = { ...Object.fromEntries(BAHAN.map((b) => [b.id, b.nama])), umur: "Umur" };

const $ = (id) => document.getElementById(id);
const penampang = new Penampang($("penampang"));

// Campuran awal. Nilai di sini selalu sama dengan yang terlihat di form.
const campuran = {
  semen: 330,
  slag: 50,
  fly_ash: 70,
  air: 170,
  superplasticizer: 7,
  agregat_kasar: 960,
  agregat_halus: 780,
  umur: 28,
};
let info = null; // balasan GET /api/info
let hasilLab = null; // terisi hanya saat memakai contoh dari data uji
let terakhir = null; // { hasil, lab } yang sedang tampil

// ---------- Komunikasi dengan server ----------

async function ambil(alamat) {
  const respons = await fetch(alamat);
  if (!respons.ok) throw new Error(`HTTP ${respons.status}`);
  return respons.json();
}

let sedangMeminta = false;
let adaPerubahan = false;
let cobaLagi = null;

/* Slider bisa berubah puluhan kali per detik. Supaya server tidak kebanjiran, hanya ada satu
   permintaan yang berjalan. Kalau campuran berubah di tengah jalan, kirim lagi setelah selesai. */
async function mintaPrediksi() {
  if (sedangMeminta) {
    adaPerubahan = true;
    return;
  }
  sedangMeminta = true;
  adaPerubahan = false;
  clearTimeout(cobaLagi);
  const dikirim = { ...campuran };
  const lab = hasilLab;
  const lambat = setTimeout(
    () => tampilkanStatus("Server sedang bangun. Biasanya perlu sekitar satu menit."),
    2500,
  );
  const waktuKirim = performance.now();
  try {
    const respons = await fetch("/api/prediksi", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(dikirim),
    });
    if (respons.status === 422) {
      tampilkanStatus("Server menolak campuran ini. Periksa lagi isiannya.");
      return;
    }
    if (!respons.ok) throw new Error(`HTTP ${respons.status}`);
    const hasil = await respons.json();
    tampilkanStatus(null);
    tampilkanHasil(hasil, lab);
    tampilkanHttp(respons, dikirim, hasil, performance.now() - waktuKirim);
  } catch {
    tampilkanStatus("Server belum menjawab. Dicoba lagi tiap 5 detik.");
    adaPerubahan = false;
    cobaLagi = setTimeout(mintaPrediksi, 5000);
  } finally {
    clearTimeout(lambat);
    sedangMeminta = false;
    if (adaPerubahan) mintaPrediksi();
  }
}

// ---------- Menampilkan hasil ----------

function tampilkanStatus(pesan) {
  $("status").textContent = pesan ?? "";
  $("status").hidden = !pesan;
  $("rentang").hidden = Boolean(pesan);
}

function tampilkanHasil(hasil, lab) {
  terakhir = { hasil, lab };
  $("umur-hasil").textContent = hasil.umur;
  $("mpa").textContent = angka(hasil.mpa);
  $("rentang").textContent = `Kemungkinan besar ${angka(hasil.bawah)} sampai ${angka(hasil.atas)} MPa`;

  $("hasil-lab").hidden = lab === null;
  $("legenda-lab").hidden = lab === null;
  if (lab !== null) {
    const selisih = angka(Math.abs(hasil.mpa - lab));
    $("hasil-lab").textContent = `Hasil lab ${angka(lab)} MPa, selisih ${selisih}`;
  }

  const { nama, penggunaan } = hasil.kelas;
  $("kelas").textContent =
    `Pada umur 28 hari campuran ini diperkirakan mencapai ${angka(hasil.mpa_28)} MPa. ` +
    (nama
      ? `Itu termasuk ${nama}, umumnya untuk ${penggunaan}.`
      : "Itu di bawah 10 MPa, batas terendah pada tabel mutu beton Bina Marga.");

  $("ringkasan").textContent =
    `Rasio air/binder ${angka(hasil.rasio_air_binder, 2)}. ` +
    `Total ${angka(hasil.total_massa, 0)} kg per m³.`;
  tampilkanPeringatan(hasil.di_luar_data);
  gambarKurva();
}

function tampilkanPeringatan(daftar) {
  const alasan = {
    rasio_air_binder: ({ min, max }) =>
      `Rasio air/binder di data hanya ${angka(min, 2)} sampai ${angka(max, 2)}.`,
    total_massa: ({ min, max }) =>
      `Total berat di data hanya ${angka(min, 0)} sampai ${angka(max, 0)} kg.`,
  };
  $("luar-data").hidden = daftar.length === 0;
  $("peringatan").hidden = daftar.length === 0;
  $("peringatan").textContent =
    "Belum pernah ada campuran seperti ini di data latih. " +
    daftar.map((nama) => alasan[nama](info.rentang[nama])).join(" ");
}

function gambarKurva() {
  if (!terakhir) return;
  const { kurva, umur } = terakhir.hasil;
  grafikUmur($("grafik-umur"), kurva, umur, terakhir.lab, pilihUmur);
  isiTabel(
    $("tabel-umur"),
    ["Umur (hari)", "Prediksi (MPa)", "Rentang (MPa)"],
    kurva.map((t) => [t.umur, angka(t.mpa), `${angka(t.bawah)} sampai ${angka(t.atas)}`]),
  );
}

function tampilkanHttp(respons, dikirim, hasil, durasi) {
  $("baris-http").textContent =
    `POST ${respons.url}  dibalas  ${respons.status} OK  dalam ${Math.round(durasi)} ms`;
  $("http-kirim").textContent = JSON.stringify(dikirim, null, 2);
  $("http-balas").textContent = JSON.stringify(hasil, null, 2);
}

function tampilkanAkurasi() {
  const { uji, data } = info;
  $("teks-akurasi").textContent =
    `Model diuji pada ${data.baris_uji} hasil lab dari ${data.resep_uji} resep yang tidak pernah ` +
    `dilihatnya saat training. Rata-rata prediksinya meleset ${angka(uji.mae)} MPa, dengan ` +
    `R² ${angka(uji.r2, 2)}.`;
  isiTabel(
    $("tabel-sebar"),
    ["Umur (hari)", "Hasil lab (MPa)", "Prediksi (MPa)"],
    info.titik_uji.map((t) => [t.umur, angka(t.lab), angka(t.prediksi)]),
  );
  grafikSebar($("grafik-sebar"), info.titik_uji);
  grafikPengaruh($("grafik-pengaruh"), info.pengaruh, NAMA_INPUT);
}

// ---------- Form ----------

function buatForm() {
  for (const { id, nama, keterangan, langkah = 1 } of BAHAN) {
    const { min, max } = info.rentang[id];
    // Batas slider dibulatkan supaya geserannya berhenti di angka bulat.
    const kiri = (Math.ceil(min / langkah) * langkah).toFixed(1);
    const kanan = (Math.floor(max / langkah) * langkah).toFixed(1);
    const baris = document.createElement("div");
    baris.className = "baris";
    baris.id = `baris-${id}`;
    baris.innerHTML = `
      <label for="${id}">${nama}${keterangan ? `<small>${keterangan}</small>` : ""}</label>
      <input type="range" id="geser-${id}" min="${kiri}" max="${kanan}" step="${langkah}"
             aria-label="Geser ${nama}" />
      <span class="isian">
        <input type="number" id="${id}" min="${min}" max="${max}" step="any" inputmode="decimal"
               aria-describedby="pesan-${id}" />
        <span>kg</span>
      </span>
      <p class="pesan" id="pesan-${id}" hidden></p>`;
    $("daftar-bahan").append(baris);
    $(`geser-${id}`).addEventListener("input", (e) => ubah(id, e.target.valueAsNumber, "geser"));
    $(id).addEventListener("input", (e) => ubah(id, e.target.valueAsNumber, "ketik"));
  }
  for (const umur of info.umur_kurva) {
    const label = document.createElement("label");
    label.innerHTML = `<input type="radio" name="umur" value="${umur}" /><span>${umur}</span>`;
    label.firstChild.addEventListener("change", () => pilihUmur(umur));
    $("pilihan-umur").append(label);
  }
}

function ubah(id, nilai, sumber) {
  const { min, max } = info.rentang[id];
  const sah = Number.isFinite(nilai) && nilai >= min && nilai <= max;
  $(`baris-${id}`).classList.toggle("salah", !sah);
  $(id).setAttribute("aria-invalid", String(!sah));
  $(`pesan-${id}`).hidden = sah;
  $(`pesan-${id}`).textContent = sah
    ? ""
    : `Isi antara ${min.toLocaleString("id-ID")} dan ${max.toLocaleString("id-ID")} kg.`;
  if (!sah) return;

  campuran[id] = nilai;
  hasilLab = null; // campuran sudah diubah, hasil lab contoh tidak berlaku lagi
  if (sumber !== "ketik") $(id).value = nilai;
  isiSlider(id);
  penampang.tampilkan(campuran);
  mintaPrediksi();
}

function isiSlider(id) {
  const slider = $(`geser-${id}`);
  const { min, max } = info.rentang[id];
  slider.value = campuran[id];
  slider.style.setProperty("--isi", `${((campuran[id] - min) / (max - min)) * 100}%`);
}

function pilihUmur(umur) {
  if (umur !== campuran.umur) hasilLab = null;
  campuran.umur = umur;
  document.querySelector(`input[name="umur"][value="${umur}"]`).checked = true;
  mintaPrediksi();
}

function isiForm() {
  for (const { id } of BAHAN) {
    $(id).value = campuran[id];
    isiSlider(id);
    $(`baris-${id}`).classList.remove("salah");
    $(id).removeAttribute("aria-invalid");
    $(`pesan-${id}`).hidden = true;
  }
  document.querySelector(`input[name="umur"][value="${campuran.umur}"]`).checked = true;
  penampang.tampilkan(campuran);
}

$("tombol-contoh").addEventListener("click", async () => {
  $("tombol-contoh").disabled = true;
  try {
    const { kuat_tekan, ...resep } = await ambil("/api/contoh");
    Object.assign(campuran, resep);
    hasilLab = Math.round(kuat_tekan * 10) / 10;
    isiForm();
    mintaPrediksi();
  } catch {
    tampilkanStatus("Contoh gagal diambil. Klik tombolnya sekali lagi.");
  } finally {
    $("tombol-contoh").disabled = false;
  }
});
$("form").addEventListener("submit", (e) => e.preventDefault());

// ---------- Mulai ----------

async function mulai() {
  try {
    info = await ambil("/api/info");
  } catch {
    tampilkanStatus("Server belum menjawab. Dicoba lagi tiap 5 detik.");
    setTimeout(mulai, 5000);
    return;
  }
  buatForm();
  isiForm();
  tampilkanAkurasi();
  mintaPrediksi();

  let lebar = window.innerWidth;
  window.addEventListener("resize", () => {
    if (window.innerWidth === lebar) return;
    lebar = window.innerWidth;
    gambarKurva();
    grafikSebar($("grafik-sebar"), info.titik_uji);
  });
}

mulai();
