GPS Grooming Tracker — Owner Web Dashboard (Laras Satwa)

File:
- index.html
- style.css
- firebase.js
- app.js

Cara menjalankan:
1. Ekstrak folder ini.
2. Buka folder di VS Code.
3. Pastikan keempat file berada dalam folder yang sama.
4. Jalankan index.html dengan Live Server.
5. Login memakai akun Firebase Authentication yang juga memiliki dokumen
   employees/{UID} dengan role="owner" dan is_active=true.

Catatan:
- firebase.js memakai konfigurasi Firebase Web App yang diberikan.
- Jangan masukkan service-account key atau private key ke frontend.
- Tambahkan rule subcollection pets dari FIRESTORE_RULES_PETS.txt ke dalam
  match /customers/{customerId} pada Firestore Rules.
- Menu selain Dashboard dan Database Customer masih placeholder; belum
  terhubung ke fitur pengelolaan karyawan, penugasan, GPS, reminder, dan laporan.
- Sebelum dipublikasikan, uji login, baca statistik, tambah customer, edit
  customer, dan tambah/hapus anabul menggunakan akun Owner.
