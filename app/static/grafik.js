/* Semua yang digambar di halaman: penampang beton dan tiga grafik.
   Tidak ada perhitungan model di sini. Prediksi selalu datang dari server. */

const angka = (nilai, desimal = 1) =>
  nilai.toLocaleString("id-ID", { minimumFractionDigits: desimal, maximumFractionDigits: desimal });

// ---------- Penampang beton ----------

// Berat jenis umum (ton/m3), hanya untuk mengubah kg menjadi volume pada gambar.
const BERAT_JENIS = {
  semen: 3.15,
  slag: 2.9,
  fly_ash: 2.3,
  air: 1,
  superplasticizer: 1.1,
  agregat_kasar: 2.65,
  agregat_halus: 2.65,
};
const WARNA_BATU = ["#4c5559", "#646c6e", "#7a7671", "#575249", "#8b8a84", "#6d6259"];
const WARNA_PASIR = ["#d2c7b0", "#b5a98f", "#ece5d6", "#6b675f"];
const BATU_TERBESAR = 38; // jari-jari, dalam piksel
const PASIR_PER_LAPIS = 0.2; // luas butir di satu lapisan dibanding luas gambar

// Pembangkit bilangan acak dengan benih tetap, supaya gambarnya selalu sama.
function acakTetap(benih) {
  return () => {
    benih = (benih + 0x6d2b79f5) | 0;
    let t = Math.imul(benih ^ (benih >>> 15), 1 | benih);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buatBatu(x, y, r, acak) {
  const jumlahSudut = 6 + Math.floor(acak() * 4);
  const putar = acak() * Math.PI * 2;
  const pipih = 0.72 + acak() * 0.28;
  const titik = [];
  for (let i = 0; i < jumlahSudut; i++) {
    const sudut = ((i + acak() * 0.55) / jumlahSudut) * Math.PI * 2;
    const jarak = r * (0.82 + acak() * 0.18);
    const px = Math.cos(sudut) * jarak;
    const py = Math.sin(sudut) * jarak * pipih;
    titik.push([
      px * Math.cos(putar) - py * Math.sin(putar),
      px * Math.sin(putar) + py * Math.cos(putar),
    ]);
  }
  const bentuk = new Path2D();
  titik.forEach(([px, py], i) => (i ? bentuk.lineTo(px, py) : bentuk.moveTo(px, py)));
  bentuk.closePath();

  const bintik = new Path2D();
  for (let i = 0; i < r / 2.2; i++) {
    const sudut = acak() * Math.PI * 2;
    const jarak = Math.sqrt(acak()) * r * 0.58;
    const besar = 0.5 + acak() * r * 0.045;
    const bx = Math.cos(sudut) * jarak;
    const by = Math.sin(sudut) * jarak;
    bintik.moveTo(bx + besar, by);
    bintik.arc(bx, by, besar, 0, Math.PI * 2);
  }
  const warna = WARNA_BATU[Math.floor(acak() * WARNA_BATU.length)];
  return { x, y, r, bentuk, bintik, warna, terang: acak() > 0.4 };
}

// Menaruh batu dari yang besar ke yang kecil tanpa saling menimpa. Bidangnya dilebihkan
// sedikit di keempat sisi supaya batu di tepi gambar terpotong secara wajar.
function susunBatu(lebar, tinggi, acak) {
  const SEL = 80;
  const petak = new Map();
  const batu = [];
  const kunci = (x, y) => `${Math.floor(x / SEL)},${Math.floor(y / SEL)}`;
  const longgar = (x, y, r) => {
    for (let dx = -SEL; dx <= SEL; dx += SEL) {
      for (let dy = -SEL; dy <= SEL; dy += SEL) {
        for (const b of petak.get(kunci(x + dx, y + dy)) ?? []) {
          if ((b.x - x) ** 2 + (b.y - y) ** 2 < (b.r + r + 1) ** 2) return false;
        }
      }
    }
    return true;
  };
  const lebarBidang = lebar + 2 * BATU_TERBESAR;
  const tinggiBidang = tinggi + 2 * BATU_TERBESAR;
  for (let r = BATU_TERBESAR; r > 5; r *= 0.9) {
    const percobaan = Math.round((lebarBidang * tinggiBidang) / (r * r));
    for (let i = 0; i < percobaan; i++) {
      const x = acak() * lebarBidang - BATU_TERBESAR;
      const y = acak() * tinggiBidang - BATU_TERBESAR;
      if (!longgar(x, y, r)) continue;
      const baru = buatBatu(x, y, r, acak);
      batu.push(baru);
      petak.set(kunci(x, y), [...(petak.get(kunci(x, y)) ?? []), baru]);
    }
  }
  return batu;
}

// Bagian gambar yang tertutup batu pada ukuran aslinya, dihitung dari pikselnya.
function porsiTertutup(batu, lebar, tinggi) {
  const kanvas = document.createElement("canvas");
  kanvas.width = lebar / 2;
  kanvas.height = tinggi / 2;
  const ktx = kanvas.getContext("2d");
  for (const b of batu) {
    ktx.setTransform(0.5, 0, 0, 0.5, b.x / 2, b.y / 2);
    ktx.fill(b.bentuk);
  }
  const { data } = ktx.getImageData(0, 0, kanvas.width, kanvas.height);
  let tertutup = 0;
  for (let i = 3; i < data.length; i += 4) tertutup += data[i] / 255;
  return tertutup / (data.length / 4);
}

// Pasir digambar sekali ke beberapa lapisan transparan, supaya menggeser slider tetap ringan.
function buatLapisanPasir(lebar, tinggi, skala, acak) {
  const lapisan = document.createElement("canvas");
  lapisan.width = lebar * skala;
  lapisan.height = tinggi * skala;
  const ktx = lapisan.getContext("2d");
  ktx.scale(skala, skala);
  for (let sisa = PASIR_PER_LAPIS * lebar * tinggi; sisa > 0; ) {
    const r = 0.8 + acak() ** 3 * 3.6;
    ktx.fillStyle = WARNA_PASIR[Math.floor(acak() * WARNA_PASIR.length)];
    ktx.beginPath();
    ktx.arc(acak() * lebar, acak() * tinggi, r, 0, Math.PI * 2);
    ktx.fill();
    sisa -= Math.PI * r * r;
  }
  return lapisan;
}

const campurWarna = (a, b, porsi) => a.map((nilai, i) => nilai + (b[i] - nilai) * porsi);

class Penampang {
  constructor(kanvas) {
    this.kanvas = kanvas;
    this.campuran = null;
    new ResizeObserver(() => this.siapkan()).observe(kanvas);
  }

  siapkan() {
    const { clientWidth: lebar, clientHeight: tinggi } = this.kanvas;
    if (!lebar || (lebar === this.lebar && tinggi === this.tinggi)) return;
    Object.assign(this, { lebar, tinggi, skala: Math.min(window.devicePixelRatio || 1, 2) });
    this.kanvas.width = lebar * this.skala;
    this.kanvas.height = tinggi * this.skala;

    const acak = acakTetap(7);
    this.batu = susunBatu(lebar, tinggi, acak);
    this.porsiBatu = porsiTertutup(this.batu, lebar, tinggi);
    this.pasir = Array.from({ length: 7 }, () => buatLapisanPasir(lebar, tinggi, this.skala, acak));
    this.gambar();
  }

  tampilkan(campuran) {
    this.campuran = { ...campuran };
    cancelAnimationFrame(this.antrean);
    this.antrean = requestAnimationFrame(() => this.gambar());
  }

  gambar() {
    if (!this.campuran || !this.lebar) return;
    const c = this.campuran;
    const ktx = this.kanvas.getContext("2d");
    const { lebar, tinggi, skala } = this;

    // Ubah kg menjadi porsi volume. Luas di gambar mengikuti porsi ini.
    const volume = {};
    for (const b in BERAT_JENIS) volume[b] = c[b] / BERAT_JENIS[b];
    const total = Object.values(volume).reduce((a, b) => a + b, 0);
    const porsiKasar = volume.agregat_kasar / total;
    const porsiHalus = volume.agregat_halus / total;

    // Pasta: warnanya campuran semen, slag, dan fly ash, lalu memucat kalau airnya banyak.
    const binder = volume.semen + volume.slag + volume.fly_ash;
    let pasta = [138, 144, 142];
    pasta = campurWarna(pasta, [186, 199, 190], volume.slag / binder);
    pasta = campurWarna(pasta, [98, 93, 86], volume.fly_ash / binder);
    const rasio = c.air / (c.semen + c.slag + c.fly_ash);
    pasta = campurWarna(pasta, [220, 222, 218], Math.min(Math.max(rasio - 0.3, 0) * 0.7, 0.45));

    ktx.setTransform(skala, 0, 0, skala, 0, 0);
    ktx.fillStyle = `rgb(${pasta.map(Math.round).join(" ")})`;
    ktx.fillRect(0, 0, lebar, tinggi);

    // Pasir mengisi ruang di antara batu. Rumus log menghitung butir yang saling menimpa.
    const lapis = -Math.log(1 - porsiHalus / (1 - porsiKasar)) / PASIR_PER_LAPIS;
    this.pasir.forEach((lapisan, i) => {
      ktx.globalAlpha = Math.min(Math.max(lapis - i, 0), 1);
      ktx.drawImage(lapisan, 0, 0, lebar, tinggi);
    });
    ktx.globalAlpha = 1;

    // Batu membesar atau mengecil sampai luasnya sesuai porsi agregat kasar.
    const besar = Math.sqrt(porsiKasar / this.porsiBatu);
    for (const b of this.batu) {
      ktx.setTransform(skala * besar, 0, 0, skala * besar, skala * b.x, skala * b.y);
      ktx.fillStyle = b.warna;
      ktx.fill(b.bentuk);
      ktx.fillStyle = b.terang ? "rgb(255 255 255 / 0.16)" : "rgb(0 0 0 / 0.2)";
      ktx.fill(b.bintik);
    }
  }
}

// ---------- Alat bantu grafik ----------

function svg(nama, atribut = {}, teks) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", nama);
  for (const kunci in atribut) el.setAttribute(kunci, atribut[kunci]);
  if (teks !== undefined) el.textContent = teks;
  return el;
}

function bidang(wadah, tinggi, tepi, keterangan) {
  const lebar = wadah.clientWidth;
  const kanvas = svg("svg", {
    viewBox: `0 0 ${lebar} ${tinggi}`,
    height: tinggi,
    role: "img",
    "aria-label": keterangan,
  });
  wadah.replaceChildren(kanvas);
  return {
    kanvas,
    kiri: tepi.kiri,
    kanan: lebar - tepi.kanan,
    atas: tepi.atas,
    bawah: tinggi - tepi.bawah,
    tambah(nama, atribut, teks) {
      const el = svg(nama, atribut, teks);
      kanvas.append(el);
      return el;
    },
  };
}

function kotakPetunjuk(wadah) {
  const kotak = document.createElement("div");
  kotak.className = "petunjuk";
  kotak.hidden = true;
  wadah.append(kotak);
  return {
    tampil(x, y, judul, isi) {
      const tebal = document.createElement("strong");
      tebal.textContent = judul;
      kotak.replaceChildren(tebal, isi);
      kotak.hidden = false;
      const kiri = Math.min(Math.max(x - kotak.offsetWidth / 2, 0), wadah.clientWidth - kotak.offsetWidth);
      kotak.style.left = `${kiri}px`;
      kotak.style.top = `${Math.max(y - kotak.offsetHeight - 14, 0)}px`;
    },
    sembunyi() {
      kotak.hidden = true;
    },
  };
}

function isiTabel(tabel, judul, baris) {
  const buatBaris = (sel, nilai) => {
    const tr = document.createElement("tr");
    for (const n of nilai) {
      const td = document.createElement(sel);
      td.textContent = n;
      tr.append(td);
    }
    return tr;
  };
  tabel.replaceChildren(buatBaris("th", judul), ...baris.map((b) => buatBaris("td", b)));
}

const MPA_MAKS = 90; // Sumbu tetap, supaya yang bergerak garisnya, bukan skalanya.

function sumbuMpa(b, y) {
  for (let mpa = 0; mpa <= 80; mpa += 20) {
    b.tambah("line", { class: "kisi", x1: b.kiri, x2: b.kanan, y1: y(mpa), y2: y(mpa) });
    b.tambah("text", { x: b.kiri - 8, y: y(mpa) + 4, "text-anchor": "end" }, mpa);
  }
}

// ---------- Grafik 1: kekuatan terhadap umur ----------

function grafikUmur(wadah, kurva, umurDipilih, hasilLab, saatPilih) {
  const b = bidang(
    wadah,
    300,
    { kiri: 34, kanan: 18, atas: 26, bawah: 44 },
    `Kurva prediksi kuat tekan dari umur 3 sampai 365 hari. Nilainya ada di tabel di bawah.`,
  );
  const log = (umur) => (Math.log(umur) - Math.log(3)) / (Math.log(365) - Math.log(3));
  const x = (umur) => b.kiri + 14 + log(umur) * (b.kanan - b.kiri - 28);
  const y = (mpa) => b.bawah - (mpa / MPA_MAKS) * (b.bawah - b.atas);

  sumbuMpa(b, y);
  b.tambah("text", { x: 0, y: 12 }, "MPa");
  for (const { umur } of kurva) {
    b.tambah("text", { x: x(umur), y: b.bawah + 20, "text-anchor": "middle" }, umur);
  }
  b.tambah(
    "text",
    { x: (b.kiri + b.kanan) / 2, y: b.bawah + 40, "text-anchor": "middle" },
    "Umur beton (hari, skala logaritma)",
  );

  const atas = kurva.map((t) => `${x(t.umur)},${y(Math.min(t.atas, MPA_MAKS))}`);
  const bawah = kurva.map((t) => `${x(t.umur)},${y(t.bawah)}`).reverse();
  b.tambah("polygon", { class: "pita", points: [...atas, ...bawah].join(" ") });

  const pilihan = kurva.find((t) => t.umur === umurDipilih);
  if (pilihan) {
    const garis = { class: "penunjuk", x1: x(umurDipilih), x2: x(umurDipilih) };
    b.tambah("line", { ...garis, y1: b.atas, y2: b.bawah });
  }
  b.tambah("polyline", {
    class: "garis",
    points: kurva.map((t) => `${x(t.umur)},${y(t.mpa)}`).join(" "),
  });
  for (const t of kurva) {
    const r = t.umur === umurDipilih ? 7 : 4.5;
    b.tambah("circle", { class: "titik", cx: x(t.umur), cy: y(t.mpa), r });
  }
  if (pilihan) {
    const diKanan = log(umurDipilih) < 0.8;
    b.tambah(
      "text",
      {
        class: "tegas",
        x: x(umurDipilih) + (diKanan ? 10 : -10),
        y: b.atas + 2,
        "text-anchor": diKanan ? "start" : "end",
      },
      `${angka(pilihan.mpa)} MPa`,
    );
  }
  if (hasilLab !== null) {
    b.tambah("circle", { class: "titik lab", cx: x(umurDipilih), cy: y(hasilLab), r: 6 });
  }

  const petunjuk = kotakPetunjuk(wadah);
  const terdekat = (e) => {
    const posisi = e.clientX - b.kanvas.getBoundingClientRect().left;
    return kurva.reduce((a, t) =>
      Math.abs(x(t.umur) - posisi) < Math.abs(x(a.umur) - posisi) ? t : a,
    );
  };
  b.kanvas.addEventListener("pointermove", (e) => {
    const t = terdekat(e);
    const isi = `umur ${t.umur} hari, rentang ${angka(t.bawah)} sampai ${angka(t.atas)}`;
    petunjuk.tampil(x(t.umur), y(t.mpa), `${angka(t.mpa)} MPa`, isi);
  });
  b.kanvas.addEventListener("pointerleave", petunjuk.sembunyi);
  b.kanvas.addEventListener("click", (e) => saatPilih(terdekat(e).umur));
}

// ---------- Grafik 2: prediksi dibanding hasil lab ----------

function grafikSebar(wadah, titik) {
  const b = bidang(
    wadah,
    Math.min(wadah.clientWidth, 400),
    { kiri: 34, kanan: 12, atas: 26, bawah: 44 },
    `Diagram sebar ${titik.length} data uji: prediksi model terhadap hasil lab.`,
  );
  const x = (mpa) => b.kiri + (mpa / MPA_MAKS) * (b.kanan - b.kiri);
  const y = (mpa) => b.bawah - (mpa / MPA_MAKS) * (b.bawah - b.atas);

  sumbuMpa(b, y);
  b.tambah("text", { x: 0, y: 12 }, "Prediksi (MPa)");
  for (let mpa = 0; mpa <= 80; mpa += 20) {
    b.tambah("text", { x: x(mpa), y: b.bawah + 20, "text-anchor": "middle" }, mpa);
  }
  b.tambah(
    "text",
    { x: (b.kiri + b.kanan) / 2, y: b.bawah + 40, "text-anchor": "middle" },
    "Hasil lab (MPa)",
  );
  b.tambah("line", { class: "acuan", x1: x(0), y1: y(0), x2: x(MPA_MAKS), y2: y(MPA_MAKS) });
  b.tambah(
    "text",
    { x: x(77), y: y(86), "text-anchor": "end" },
    "prediksi = hasil lab",
  );
  for (const t of titik) {
    b.tambah("circle", { class: "titik", cx: x(t.lab), cy: y(t.prediksi), r: 4.5 });
  }

  const sorot = b.tambah("circle", { class: "titik sorot", r: 6, visibility: "hidden" });
  const petunjuk = kotakPetunjuk(wadah);
  const sembunyi = () => {
    petunjuk.sembunyi();
    sorot.setAttribute("visibility", "hidden");
  };
  b.kanvas.addEventListener("pointerleave", sembunyi);
  b.kanvas.addEventListener("pointermove", (e) => {
    const kotak = b.kanvas.getBoundingClientRect();
    const jarak = (t) =>
      Math.hypot(x(t.lab) - (e.clientX - kotak.left), y(t.prediksi) - (e.clientY - kotak.top));
    const t = titik.reduce((a, c) => (jarak(c) < jarak(a) ? c : a));
    if (jarak(t) > 28) return sembunyi();
    sorot.setAttribute("cx", x(t.lab));
    sorot.setAttribute("cy", y(t.prediksi));
    sorot.setAttribute("visibility", "visible");
    const isi = `hasil lab ${angka(t.lab)} MPa, umur ${t.umur} hari`;
    petunjuk.tampil(x(t.lab), y(t.prediksi), `Prediksi ${angka(t.prediksi)} MPa`, isi);
  });
}

// ---------- Grafik 3: pengaruh tiap input ----------

function grafikPengaruh(wadah, data, namaInput) {
  const terbesar = Math.max(...data.map((d) => d.mae_naik));
  wadah.replaceChildren(
    ...data.flatMap((d) => {
      const nama = document.createElement("span");
      nama.textContent = namaInput[d.nama];
      const batang = document.createElement("div");
      const isi = document.createElement("i");
      isi.style.width = `${(d.mae_naik / terbesar) * 84}%`;
      batang.append(isi, angka(d.mae_naik));
      return [nama, batang];
    }),
  );
}
