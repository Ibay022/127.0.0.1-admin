import {
  auth,
  db,
  firebaseConfig,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  doc,
  getDoc,
  collection,
  getDocs,
  addDoc,
  updateDoc,
  serverTimestamp,
  onSnapshot,
  query,
  where,
  runTransaction
} from "./firebase.js";

// Firebase Auth sekunder dipakai agar membuat akun karyawan tidak mengganti sesi Owner.
import { initializeApp, deleteApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, createUserWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { setDoc } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

// Firestore batch dipanggil langsung dari SDK versi yang sama.
import { writeBatch } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

// ================================
// LOGIN DAN DASHBOARD OWNER
// ================================

const loginSection = document.getElementById("loginSection");
const dashboardSection = document.getElementById("dashboardSection");
const loginForm = document.getElementById("loginForm");
const loginButton = document.getElementById("loginButton");
const loginMessage = document.getElementById("loginMessage");

const pageNames = {
  dashboard: "Dashboard",
  customers: "Database Customer",
  employees: "Karyawan",
  tasks: "Penugasan Grooming",
  tracking: "Live GPS Monitoring",
  reminders: "Reminder Customer",
  activity: "Riwayat Aktivitas",
  reports: "Laporan"
};

function stopRealtimeListeners() {
  if (checkoutUnsubscribe) { checkoutUnsubscribe(); checkoutUnsubscribe = null; }
  if (tasksUnsubscribe) { tasksUnsubscribe(); tasksUnsubscribe = null; }
  stopTrackingListeners();
}

function showLogin() {
  stopRealtimeListeners();
  document.getElementById("taskDetailModal")?.classList.add("hidden");
  document.body.style.overflow = "";
  loginSection.classList.remove("hidden");
  dashboardSection.classList.add("hidden");
}

function showDashboard(data, user) {
  loginSection.classList.add("hidden");
  dashboardSection.classList.remove("hidden");

  const name = data.name || "Owner";
  document.getElementById("ownerName").textContent = name;
  document.getElementById("sidebarOwner").textContent = name;
  document.getElementById("accountEmail").textContent = user.email || "-";

  document.getElementById("todayDate").textContent =
    new Date().toLocaleDateString("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric"
    });

  loadStatistics();
  startCheckoutRequestListener();
}

async function verifyOwner(user) {
  const employeeRef = doc(db, "employees", user.uid);
  const snapshot = await getDoc(employeeRef);

  if (!snapshot.exists()) {
    throw new Error("Data akun tidak ditemukan.");
  }

  const data = snapshot.data();
  if (data.role !== "owner" || data.is_active !== true) {
    throw new Error("Akses ditolak. Akun bukan Owner aktif.");
  }

  return data;
}

async function loadStatistics() {
  const message = document.getElementById("systemMessage");

  try {
    const [customers, employees, tasks] = await Promise.all([
      getDocs(collection(db, "customers")),
      getDocs(collection(db, "employees")),
      getDocs(collection(db, "housecall_tasks"))
    ]);

    const activeEmployees = employees.docs.filter(item =>
      item.data().is_active === true && item.data().role !== "owner"
    );
    const completedTasks = tasks.docs.filter(item =>
      item.data().status === "COMPLETED"
    );

    document.getElementById("customerCount").textContent = customers.size;
    document.getElementById("employeeCount").textContent = activeEmployees.length;
    document.getElementById("taskCount").textContent = tasks.size;
    document.getElementById("completedCount").textContent = completedTasks.length;

    if (message) {
      message.textContent = "Data dashboard berhasil diperbarui dari Firestore.";
    }
  } catch (error) {
    console.error("Gagal mengambil statistik:", error);
    if (message) {
      message.textContent =
        "Gagal mengambil statistik. Periksa Firestore Security Rules dan koneksi database.";
    }
  }
}

loginForm.addEventListener("submit", async event => {
  event.preventDefault();
  loginButton.disabled = true;
  loginButton.textContent = "Memeriksa...";

  try {
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;
    loginMessage.textContent = "";
    // Verifikasi Owner & tampil dashboard ditangani onAuthStateChanged
    // agar tidak dijalankan dua kali.
    await signInWithEmailAndPassword(auth, email, password);
  } catch (error) {
    console.error(error);
    showLogin();
    loginMessage.textContent = error.code === "auth/invalid-credential"
      ? "Email atau password salah."
      : error.message;
  } finally {
    loginButton.disabled = false;
    loginButton.textContent = "Login Owner";
  }
});

onAuthStateChanged(auth, async user => {
  if (!user) {
    showLogin();
    return;
  }

  try {
    const data = await verifyOwner(user);
    showDashboard(data, user);
  } catch (error) {
    console.error(error);
    await signOut(auth);
    showLogin();
    loginMessage.textContent = error.message;
  }
});

document.getElementById("logoutButton").addEventListener("click", async () => {
  stopRealtimeListeners();
  await signOut(auth);
  showLogin();
});

// ================================
// CUSTOMER MANAGEMENT
// ================================

const customerPage = document.getElementById("customerPage");
const customerFormPanel = document.getElementById("customerFormPanel");
const customerDetailPanel = document.getElementById("customerDetailPanel");
const customerDetailOriginalParent = customerDetailPanel.parentElement;
const customerDetailOriginalNextSibling = customerDetailPanel.nextElementSibling;
let customerDetailBackdrop = null;

function openCustomerDetailModal() {
  if (!customerDetailBackdrop) {
    customerDetailBackdrop = document.createElement("div");
    customerDetailBackdrop.id = "customerDetailBackdrop";
    Object.assign(customerDetailBackdrop.style, {
      position: "fixed",
      inset: "0",
      background: "rgba(15, 23, 42, 0.58)",
      backdropFilter: "blur(3px)",
      zIndex: "9998",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      padding: "24px",
      boxSizing: "border-box"
    });
    customerDetailBackdrop.addEventListener("click", event => {
      if (event.target === customerDetailBackdrop) closeCustomerDetailModal();
    });
    document.body.appendChild(customerDetailBackdrop);
  }

  // Pindahkan panel ke body agar modal tidak terpotong container/scroll halaman.
  customerDetailBackdrop.appendChild(customerDetailPanel);
  Object.assign(customerDetailPanel.style, {
    display: "block",
    position: "relative",
    inset: "auto",
    transform: "none",
    width: "min(760px, 100%)",
    maxWidth: "760px",
    maxHeight: "min(85vh, 900px)",
    overflowY: "auto",
    margin: "0",
    zIndex: "9999",
    boxSizing: "border-box",
    background: "#ffffff",
    borderRadius: "16px",
    boxShadow: "0 24px 70px rgba(0,0,0,.25)"
  });
  customerDetailPanel.classList.remove("hidden");
  document.body.style.overflow = "hidden";
}

function closeCustomerDetailModal() {
  customerDetailPanel.classList.add("hidden");
  customerDetailPanel.style.display = "";
  customerDetailPanel.style.position = "";
  customerDetailPanel.style.inset = "";
  customerDetailPanel.style.transform = "";
  customerDetailPanel.style.width = "";
  customerDetailPanel.style.maxWidth = "";
  customerDetailPanel.style.maxHeight = "";
  customerDetailPanel.style.overflowY = "";
  customerDetailPanel.style.margin = "";
  customerDetailPanel.style.zIndex = "";
  customerDetailPanel.style.boxSizing = "";
  customerDetailPanel.style.background = "";
  customerDetailPanel.style.borderRadius = "";
  customerDetailPanel.style.boxShadow = "";

  if (customerDetailOriginalParent) {
    if (customerDetailOriginalNextSibling && customerDetailOriginalNextSibling.parentNode === customerDetailOriginalParent) {
      customerDetailOriginalParent.insertBefore(customerDetailPanel, customerDetailOriginalNextSibling);
    } else {
      customerDetailOriginalParent.appendChild(customerDetailPanel);
    }
  }

  if (customerDetailBackdrop) {
    customerDetailBackdrop.remove();
    customerDetailBackdrop = null;
  }
  document.body.style.overflow = "";
}

document.addEventListener("keydown", event => {
  if (event.key === "Escape" && customerDetailBackdrop) closeCustomerDetailModal();
});
const customerTableBody = document.getElementById("customerTableBody");
const petForms = document.getElementById("petForms");
const customerForm = document.getElementById("customerForm");
const customerFormMessage = document.getElementById("customerFormMessage");

let allCustomers = [];
let editingCustomerId = null;
let deletedPetIds = [];

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function resetCustomerForm() {
  customerForm.reset();
  petForms.innerHTML = "";
  editingCustomerId = null;
  deletedPetIds = [];
  customerFormMessage.textContent = "";
  document.querySelector("#customerFormPanel h2").textContent = "Tambah Customer Baru";
  document.getElementById("saveCustomerButton").textContent = "Simpan Customer";
}

function addPetForm(pet = null, petId = null) {
  const wrapper = document.createElement("div");
  wrapper.className = "pet-form";
  if (petId) wrapper.dataset.petId = petId;

  wrapper.innerHTML = `
    <div class="pet-form-header">
      <strong>${pet ? "Data Anabul" : "Anabul Baru"}</strong>
      <button type="button" class="remove-pet">Hapus</button>
    </div>
    <div class="pet-grid">
      <div>
        <label>Nama Anabul *</label>
        <input name="pet_name" required placeholder="Nama anabul">
      </div>
      <div>
        <label>Jenis Hewan *</label>
        <select name="species" required>
          <option value="">Pilih jenis</option>
          <option value="Kucing">Kucing</option>
          <option value="Anjing">Anjing</option>
          <option value="Lainnya">Lainnya</option>
        </select>
      </div>
      <div>
        <label>Ras</label>
        <input name="breed" placeholder="Contoh: Persia">
      </div>
      <div>
        <label>Jenis Kelamin</label>
        <select name="gender">
          <option value="">Belum diketahui</option>
          <option value="Jantan">Jantan</option>
          <option value="Betina">Betina</option>
        </select>
      </div>
      <div>
        <label>Interval Reminder (hari) *</label>
        <input type="number" name="reminder_interval" min="1" max="365" required value="14">
        <small>Isi 1 sampai 365 hari.</small>
      </div>
      <div>
        <label>Grooming Terakhir</label>
        <input type="date" name="last_grooming_date">
      </div>
      <div class="full-width">
        <label>Catatan Anabul</label>
        <input name="notes" placeholder="Catatan khusus, alergi, dan sebagainya">
      </div>
    </div>
  `;

  const setValue = (name, value) => {
    wrapper.querySelector(`[name="${name}"]`).value = value ?? "";
  };

  if (pet) {
    setValue("pet_name", pet.pet_name);
    setValue("species", pet.species);
    setValue("breed", pet.breed);
    setValue("gender", pet.gender);
    setValue("reminder_interval", pet.reminder_interval ?? 14);
    setValue("last_grooming_date", pet.last_grooming_date);
    setValue("notes", pet.notes);
  }

  wrapper.querySelector(".remove-pet").addEventListener("click", () => {
    if (petId && !deletedPetIds.includes(petId)) deletedPetIds.push(petId);
    wrapper.remove();
  });

  petForms.appendChild(wrapper);
}

// Buka form customer baru
document.getElementById("addCustomerButton").addEventListener("click", () => {
  resetCustomerForm();
  addPetForm();
  customerFormPanel.classList.remove("hidden");
  closeCustomerDetailModal();
  customerFormPanel.scrollIntoView({ behavior: "smooth" });
});

document.getElementById("closeCustomerForm").addEventListener("click", () => {
  customerFormPanel.classList.add("hidden");
  resetCustomerForm();
});

document.getElementById("addPetButton").addEventListener("click", () => addPetForm());

function calculateNextReminder(lastDate, interval) {
  if (!lastDate) return null;
  const date = new Date(`${lastDate}T12:00:00`);
  date.setDate(date.getDate() + Number(interval));
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

// Simpan customer baru atau perubahan customer dan anabul dalam satu batch.
customerForm.addEventListener("submit", async event => {
  event.preventDefault();

  const saveButton = document.getElementById("saveCustomerButton");
  const petCards = [...petForms.querySelectorAll(".pet-form")];

  if (petCards.length === 0) {
    customerFormMessage.textContent = "Customer harus memiliki minimal satu anabul.";
    return;
  }

  const petsToSave = [];
  for (const card of petCards) {
    const getValue = name => card.querySelector(`[name="${name}"]`).value.trim();
    const interval = Number(getValue("reminder_interval"));

    if (!Number.isInteger(interval) || interval < 1 || interval > 365) {
      customerFormMessage.textContent = "Interval reminder harus berupa angka 1 sampai 365 hari.";
      return;
    }

    petsToSave.push({
      id: card.dataset.petId || null,
      data: {
        pet_name: getValue("pet_name"),
        species: getValue("species"),
        breed: getValue("breed"),
        gender: getValue("gender"),
        reminder_interval: interval,
        last_grooming_date: getValue("last_grooming_date") || null,
        next_reminder_date: calculateNextReminder(getValue("last_grooming_date"), interval),
        notes: getValue("notes"),
        is_active: true,
        updated_at: serverTimestamp()
      }
    });
  }

  saveButton.disabled = true;
  saveButton.textContent = "Menyimpan...";
  customerFormMessage.textContent = "";

  try {
    const user = auth.currentUser;
    if (!user) throw new Error("Sesi login sudah berakhir.");
    await verifyOwner(user);

    const customerData = {
      name: document.getElementById("customerName").value.trim(),
      phone: document.getElementById("customerPhone").value.trim(),
      address: document.getElementById("customerAddress").value.trim(),
      updated_at: serverTimestamp()
    };

    const batch = writeBatch(db);
    let customerRef;
    const isEditing = Boolean(editingCustomerId);

    if (isEditing) {
      customerRef = doc(db, "customers", editingCustomerId);
      batch.set(customerRef, customerData, { merge: true });
    } else {
      customerRef = doc(collection(db, "customers"));
      batch.set(customerRef, {
        ...customerData,
        is_active: true,
        created_at: serverTimestamp()
      });
    }

    for (const petId of deletedPetIds) {
      batch.delete(doc(db, "customers", customerRef.id, "pets", petId));
    }

    for (const pet of petsToSave) {
      const petRef = pet.id
        ? doc(db, "customers", customerRef.id, "pets", pet.id)
        : doc(collection(db, "customers", customerRef.id, "pets"));

      const petData = pet.id
        ? pet.data
        : { ...pet.data, created_at: serverTimestamp() };

      batch.set(petRef, petData, { merge: true });
    }

    await batch.commit();

    alert(isEditing ? "Perubahan customer berhasil disimpan!" : "Customer dan anabul berhasil disimpan!");
    customerFormPanel.classList.add("hidden");
    resetCustomerForm();
    await loadCustomers();
    await loadStatistics();
  } catch (error) {
    console.error("Gagal menyimpan customer:", error);
    customerFormMessage.textContent = error.message || "Terjadi kesalahan saat menyimpan data.";
  } finally {
    saveButton.disabled = false;
    saveButton.textContent = editingCustomerId ? "Simpan Perubahan" : "Simpan Customer";
  }
});

async function loadCustomers() {
  customerTableBody.innerHTML = `<tr><td colspan="6">Memuat data...</td></tr>`;

  try {
    const snapshot = await getDocs(collection(db, "customers"));
    const results = await Promise.all(snapshot.docs.map(async item => {
      const petsSnapshot = await getDocs(collection(db, "customers", item.id, "pets"));
      return { id: item.id, ...item.data(), petCount: petsSnapshot.size };
    }));

    allCustomers = results;
    renderCustomers(allCustomers);
  } catch (error) {
    console.error("Gagal memuat customer:", error);
    customerTableBody.innerHTML = `<tr><td colspan="6">Gagal memuat data. Periksa Security Rules.</td></tr>`;
  }
}

function renderCustomers(customers) {
  document.getElementById("customerTotal").textContent = `${customers.length} Customer`;

  if (!customers.length) {
    customerTableBody.innerHTML = `<tr><td colspan="6">Belum ada data customer.</td></tr>`;
    return;
  }

  customerTableBody.innerHTML = customers.map(customer => `
    <tr>
      <td class="customer-name">${escapeHTML(customer.name)}</td>
      <td>${escapeHTML(customer.phone)}</td>
      <td>${escapeHTML(customer.address)}</td>
      <td>${customer.petCount} Anabul</td>
      <td><span class="status-active">${customer.is_active ? "Aktif" : "Tidak Aktif"}</span></td>
      <td>
        <button type="button" class="action-button"
          data-detail-id="${escapeHTML(customer.id)}">Detail</button>
        <button type="button" class="action-button edit-customer"
          data-edit-id="${escapeHTML(customer.id)}">Edit</button>
        <button type="button" class="action-button delete-customer"
          data-delete-id="${escapeHTML(customer.id)}">Hapus</button>
      </td>
    </tr>
  `).join("");

  // Pasang event pada tombol yang baru dirender
  customerTableBody.querySelectorAll("[data-detail-id]").forEach(button => {
    button.addEventListener("click", () => showCustomerDetail(button.dataset.detailId));
  });

  customerTableBody.querySelectorAll("[data-edit-id]").forEach(button => {
    button.addEventListener("click", () => editCustomer(button.dataset.editId));
  });

  customerTableBody.querySelectorAll("[data-delete-id]").forEach(button => {
    button.addEventListener("click", () => deleteCustomer(button.dataset.deleteId));
  });
}

// Pencarian customer
document.getElementById("customerSearch").addEventListener("input", event => {
  const keyword = event.target.value.toLowerCase().trim();
  const filtered = allCustomers.filter(customer =>
    String(customer.name || "").toLowerCase().includes(keyword) ||
    String(customer.phone || "").toLowerCase().includes(keyword)
  );
  renderCustomers(filtered);
});

// ================================
// HAPUS CUSTOMER DAN SELURUH ANABUL
// ================================

async function deleteCustomer(customerId) {
  const customer = allCustomers.find(item => item.id === customerId);

  if (!customer) {
    alert("Data customer tidak ditemukan.");
    return;
  }

  const confirmed = confirm(
    `PERINGATAN!\n\n` +
    `Kamu akan menghapus customer:\n` +
    `${customer.name}\n\n` +
    `Nomor WhatsApp: ${customer.phone}\n` +
    `Jumlah Anabul: ${customer.petCount}\n\n` +
    `Seluruh data anabul customer ini juga akan dihapus.\n\n` +
    `Apakah kamu yakin ingin melanjutkan?`
  );

  if (!confirmed) return;

  const deleteButton = customerTableBody.querySelector(
    `[data-delete-id="${customerId}"]`
  );

  try {
    const user = auth.currentUser;
    if (!user) throw new Error("Sesi login sudah berakhir.");

    // Validasi ulang bahwa akun yang sedang login adalah Owner aktif
    await verifyOwner(user);

    if (deleteButton) {
      deleteButton.disabled = true;
      deleteButton.textContent = "Menghapus...";
    }

    // Hapus seluruh dokumen anabul lebih dulu (maksimal 450 per batch)
    const petsSnapshot = await getDocs(
      collection(db, "customers", customerId, "pets")
    );
    const petDocs = petsSnapshot.docs;

    for (let i = 0; i < petDocs.length; i += 450) {
      const batch = writeBatch(db);
      petDocs.slice(i, i + 450).forEach(pet => batch.delete(pet.ref));
      await batch.commit();
    }

    // Setelah subcollection pets bersih, hapus dokumen customer
    const customerBatch = writeBatch(db);
    customerBatch.delete(doc(db, "customers", customerId));
    await customerBatch.commit();

    alert(`Customer ${customer.name} berhasil dihapus.`);
    await loadCustomers();
    await loadStatistics();
  } catch (error) {
    console.error("Gagal menghapus customer:", error);
    alert(
      "Gagal menghapus customer.\n" +
      (error.message || "Silakan periksa koneksi dan Security Rules.")
    );
    await loadCustomers();
  }
}

function ensureCustomerDetailStyles() {
  if (document.getElementById("customerDetailCleanStyles")) return;

  const style = document.createElement("style");
  style.id = "customerDetailCleanStyles";
  style.textContent = `
    #customerDetailContent .customer-info-card,
    #customerDetailContent .pet-detail {
      background: #ffffff !important;
      border: 1px solid #e7ebf1 !important;
      border-radius: 12px !important;
      padding: 18px 20px !important;
      margin: 12px 0 18px !important;
      box-shadow: none !important;
    }
    #customerDetailContent .customer-info-card h3,
    #customerDetailContent .pet-detail h3 {
      margin: 0 0 13px !important;
      color: #29476b !important;
      font-size: 15px !important;
      line-height: 1.4 !important;
      font-weight: 600 !important;
    }
    #customerDetailContent .detail-row {
      display: grid !important;
      grid-template-columns: minmax(125px, 155px) minmax(0, 1fr) !important;
      align-items: start !important;
      gap: 12px !important;
      padding: 7px 0 !important;
      border-bottom: 1px solid #f0f2f5 !important;
    }
    #customerDetailContent .detail-row:last-child {
      border-bottom: 0 !important;
    }
    #customerDetailContent .detail-label {
      display: block !important;
      color: #8792a2 !important;
      font-size: 12px !important;
      line-height: 1.55 !important;
      font-weight: 400 !important;
    }
    #customerDetailContent .detail-value {
      display: block !important;
      color: #35445a !important;
      font-size: 13px !important;
      line-height: 1.55 !important;
      font-weight: 400 !important;
      overflow-wrap: anywhere !important;
    }
    #customerDetailContent .detail-section-title {
      margin: 22px 0 8px !important;
      color: #29476b !important;
      font-size: 15px !important;
      font-weight: 600 !important;
    }
    #customerDetailContent .detail-empty {
      color: #8792a2 !important;
      font-size: 13px !important;
      font-weight: 400 !important;
      padding: 12px 0 !important;
    }
    @media (max-width: 560px) {
      #customerDetailContent .customer-info-card,
      #customerDetailContent .pet-detail { padding: 14px !important; }
      #customerDetailContent .detail-row {
        grid-template-columns: minmax(105px, 120px) minmax(0, 1fr) !important;
        gap: 8px !important;
      }
    }
  `;
  document.head.appendChild(style);
}

async function showCustomerDetail(customerId) {
  try {
    const customerSnapshot = await getDoc(doc(db, "customers", customerId));
    if (!customerSnapshot.exists()) throw new Error("Customer tidak ditemukan.");

    const customer = customerSnapshot.data();
    const petsSnapshot = await getDocs(collection(db, "customers", customerId, "pets"));

    ensureCustomerDetailStyles();

    const makeRow = (label, value) => `
      <div class="detail-row">
        <span class="detail-label">${escapeHTML(label)}</span>
        <span class="detail-value">${escapeHTML(value === null || value === undefined || value === "" ? "-" : value)}</span>
      </div>
    `;

    const petsHTML = petsSnapshot.docs.map(item => {
      const pet = item.data();
      const interval = pet.reminder_interval ? `${pet.reminder_interval} hari` : "-";

      return `
        <div class="pet-detail">
          <h3>🐾 ${escapeHTML(pet.pet_name || "Anabul")}</h3>
          ${makeRow("Jenis Hewan", pet.species)}
          ${makeRow("Ras", pet.breed)}
          ${makeRow("Jenis Kelamin", pet.gender)}
          ${makeRow("Interval Reminder", interval)}
          ${makeRow("Grooming Terakhir", pet.last_grooming_date)}
          ${makeRow("Reminder Berikutnya", pet.next_reminder_date)}
          ${makeRow("Catatan", pet.notes)}
        </div>
      `;
    }).join("");

    document.getElementById("customerDetailContent").innerHTML = `
      <div class="customer-info-card">
        <h3>${escapeHTML(customer.name || "Customer")}</h3>
        ${makeRow("Nomor WhatsApp", customer.phone)}
        ${makeRow("Alamat", customer.address)}
        ${makeRow("Status", customer.is_active === false ? "Tidak Aktif" : "Aktif")}
      </div>
      <h3 class="detail-section-title">Daftar Anabul (${petsSnapshot.size})</h3>
      ${petsHTML || '<p class="detail-empty">Belum ada anabul.</p>'}
    `;

    customerFormPanel.classList.add("hidden");
    openCustomerDetailModal();
  } catch (error) {
    console.error(error);
    alert(error.message);
  }
}

async function editCustomer(customerId) {
  try {
    const snapshot = await getDoc(doc(db, "customers", customerId));
    if (!snapshot.exists()) throw new Error("Customer tidak ditemukan.");

    const customer = snapshot.data();
    const petsSnapshot = await getDocs(collection(db, "customers", customerId, "pets"));

    resetCustomerForm();
    editingCustomerId = customerId;

    document.getElementById("customerName").value = customer.name || "";
    document.getElementById("customerPhone").value = customer.phone || "";
    document.getElementById("customerAddress").value = customer.address || "";

    petsSnapshot.forEach(item => addPetForm(item.data(), item.id));
    if (petsSnapshot.empty) addPetForm();

    document.querySelector("#customerFormPanel h2").textContent = "Edit Customer";
    document.getElementById("saveCustomerButton").textContent = "Simpan Perubahan";
    closeCustomerDetailModal();
    customerFormPanel.classList.remove("hidden");
    customerFormPanel.scrollIntoView({ behavior: "smooth" });
  } catch (error) {
    console.error(error);
    alert(error.message);
  }
}

document.getElementById("closeCustomerDetail").addEventListener("click", closeCustomerDetailModal);

// ================================
// EMPLOYEE MANAGEMENT
// ================================

const employeesPage = document.getElementById("employeesPage");
const employeeTableBody = document.getElementById("employeeTableBody");
const employeeFormPanel = document.getElementById("employeeFormPanel");
const employeeForm = document.getElementById("employeeForm");
const employeeFormMessage = document.getElementById("employeeFormMessage");
let allEmployees = [];
let editingEmployeeId = null;

function employeeMessage(message, type = "") {
  employeeFormMessage.textContent = message;
  employeeFormMessage.className = `form-message ${type}`.trim();
}

function resetEmployeeForm() {
  employeeForm.reset();
  editingEmployeeId = null;
  document.getElementById("employeeFormTitle").textContent = "Tambah Karyawan";
  document.getElementById("employeeFormDescription").textContent =
    "Buat akun login untuk aplikasi karyawan.";
  document.getElementById("employeePasswordWrap").classList.remove("hidden");
  document.getElementById("employeePassword").required = true;
  document.getElementById("employeePassword").disabled = false;
  document.getElementById("employeeEmail").disabled = false;
  document.getElementById("saveEmployeeButton").textContent = "Buat Akun Karyawan";
  employeeMessage("");
}

async function loadEmployees() {
  employeeTableBody.innerHTML = '<tr><td colspan="6">Memuat data karyawan...</td></tr>';
  try {
    const snapshot = await getDocs(collection(db, "employees"));
    allEmployees = snapshot.docs
      .map(item => ({ id: item.id, ...item.data() }))
      .filter(item => item.role !== "owner")
      .sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "id"));
    renderEmployees(allEmployees);
  } catch (error) {
    console.error("Gagal memuat karyawan:", error);
    employeeTableBody.innerHTML =
      '<tr><td colspan="6">Gagal memuat data. Periksa Firestore Security Rules.</td></tr>';
  }
}

function renderEmployees(list) {
  document.getElementById("employeeTotal").textContent = `${list.length} Karyawan`;
  if (!list.length) {
    employeeTableBody.innerHTML = '<tr><td colspan="6">Belum ada data karyawan.</td></tr>';
    return;
  }

  employeeTableBody.innerHTML = list.map(employee => {
    const active = employee.is_active === true;
    return `
      <tr>
        <td class="customer-name">${escapeHTML(employee.name || "-")}</td>
        <td>${escapeHTML(employee.email || "-")}</td>
        <td>${escapeHTML(employee.phone || "-")}</td>
        <td>${escapeHTML(employee.role || "employee")}</td>
        <td><span class="${active ? "status-active" : "status-inactive"}">${active ? "Aktif" : "Nonaktif"}</span></td>
        <td>
          <div class="employee-action-group">
            <button type="button" class="employee-action-button" data-employee-edit="${escapeHTML(employee.id)}">Edit</button>
            <button type="button" class="employee-action-button ${active ? "danger" : ""}"
              data-employee-toggle="${escapeHTML(employee.id)}">${active ? "Nonaktifkan" : "Aktifkan"}</button>
          </div>
        </td>
      </tr>`;
  }).join("");

  employeeTableBody.querySelectorAll("[data-employee-edit]").forEach(button => {
    button.addEventListener("click", () => editEmployee(button.dataset.employeeEdit));
  });
  employeeTableBody.querySelectorAll("[data-employee-toggle]").forEach(button => {
    button.addEventListener("click", () => toggleEmployee(button.dataset.employeeToggle));
  });
}

function openNewEmployeeForm() {
  resetEmployeeForm();
  employeeFormPanel.classList.remove("hidden");
  employeeFormPanel.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function editEmployee(employeeId) {
  const employee = allEmployees.find(item => item.id === employeeId);
  if (!employee) return alert("Data karyawan tidak ditemukan.");

  resetEmployeeForm();
  editingEmployeeId = employeeId;
  document.getElementById("employeeName").value = employee.name || "";
  document.getElementById("employeePhone").value = employee.phone || "";
  document.getElementById("employeeEmail").value = employee.email || "";
  document.getElementById("employeeEmail").disabled = true;
  document.getElementById("employeePasswordWrap").classList.add("hidden");
  document.getElementById("employeePassword").required = false;
  document.getElementById("employeePassword").disabled = true;
  document.getElementById("employeeFormTitle").textContent = "Edit Data Karyawan";
  document.getElementById("employeeFormDescription").textContent =
    "Email login tidak dapat diubah dari halaman ini.";
  document.getElementById("saveEmployeeButton").textContent = "Simpan Perubahan";
  employeeFormPanel.classList.remove("hidden");
  employeeFormPanel.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function createEmployeeAccount({ name, phone, email, password }) {
  // App sekunder menjaga agar proses createUser tidak mengeluarkan Owner dari sesi utama.
  const secondaryAppName = `employee-admin-${Date.now()}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
  const secondaryAuth = getAuth(secondaryApp);

  try {
    const credential = await createUserWithEmailAndPassword(secondaryAuth, email, password);
    const employeeUid = credential.user.uid;

    await setDoc(doc(db, "employees", employeeUid), {
      name,
      phone,
      email,
      role: "employee",
      is_active: true,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp()
    });

    return employeeUid;
  } catch (error) {
    // Jika dokumen Firestore gagal setelah akun Auth dibuat, akun Auth tidak otomatis terhapus.
    // Catat error agar Owner dapat mengidentifikasi akun yang perlu diperiksa di Firebase Console.
    console.error("Pembuatan akun karyawan gagal:", error);
    throw error;
  } finally {
    try { await signOut(secondaryAuth); } catch (_) {}
    try { await deleteApp(secondaryApp); } catch (_) {}
  }
}

employeeForm.addEventListener("submit", async event => {
  event.preventDefault();
  const saveButton = document.getElementById("saveEmployeeButton");
  const user = auth.currentUser;
  if (!user) return employeeMessage("Sesi Owner berakhir. Silakan login ulang.");

  saveButton.disabled = true;
  try {
    await verifyOwner(user);
    const name = document.getElementById("employeeName").value.trim();
    const phone = document.getElementById("employeePhone").value.trim();
    const email = document.getElementById("employeeEmail").value.trim().toLowerCase();

    if (!name || !phone || !email) throw new Error("Lengkapi semua data wajib.");

    if (editingEmployeeId) {
      await updateDoc(doc(db, "employees", editingEmployeeId), {
        name,
        phone,
        updated_at: serverTimestamp()
      });
      alert("Data karyawan berhasil diperbarui.");
    } else {
      const password = document.getElementById("employeePassword").value;
      if (password.length < 6) throw new Error("Password awal minimal 6 karakter.");
      await createEmployeeAccount({ name, phone, email, password });
      alert("Akun karyawan berhasil dibuat. Berikan email dan password awal kepada karyawan secara aman.");
    }

    employeeFormPanel.classList.add("hidden");
    resetEmployeeForm();
    await loadEmployees();
    await loadStatistics();
  } catch (error) {
    console.error("Gagal menyimpan karyawan:", error);
    employeeMessage(error.message || "Gagal menyimpan data karyawan.");
  } finally {
    saveButton.disabled = false;
  }
});

async function toggleEmployee(employeeId) {
  const employee = allEmployees.find(item => item.id === employeeId);
  if (!employee) return alert("Data karyawan tidak ditemukan.");

  const nextActive = employee.is_active !== true;
  const action = nextActive ? "mengaktifkan" : "menonaktifkan";
  if (!confirm(`Yakin ingin ${action} akun ${employee.name || employee.email}?`)) return;

  try {
    const user = auth.currentUser;
    if (!user) throw new Error("Sesi login Owner sudah berakhir.");
    await verifyOwner(user);
    await updateDoc(doc(db, "employees", employeeId), {
      is_active: nextActive,
      updated_at: serverTimestamp()
    });
    await loadEmployees();
    await loadStatistics();
  } catch (error) {
    console.error("Gagal mengubah status karyawan:", error);
    alert(error.message || "Gagal mengubah status karyawan.");
  }
}

document.getElementById("addEmployeeButton").addEventListener("click", openNewEmployeeForm);
document.getElementById("closeEmployeeForm").addEventListener("click", () => {
  employeeFormPanel.classList.add("hidden");
  resetEmployeeForm();
});
document.getElementById("employeeSearch").addEventListener("input", event => {
  const keyword = event.target.value.toLowerCase().trim();
  renderEmployees(allEmployees.filter(employee =>
    [employee.name, employee.email, employee.phone]
      .some(value => String(value || "").toLowerCase().includes(keyword))
  ));
});


// ================================
// GROOMING TASK ASSIGNMENT
// ================================
const tasksPage = document.getElementById("tasksPage");
const taskTableBody = document.getElementById("taskTableBody");
const taskFormPanel = document.getElementById("taskFormPanel");
const taskForm = document.getElementById("taskForm");
const taskFormMessage = document.getElementById("taskFormMessage");
let allTasks = [];
let tasksUnsubscribe = null;
let taskCustomers = [];
let taskEmployees = [];
let taskPets = [];

const taskStatusLabels = {
  ASSIGNED: "Ditugaskan",
  ON_THE_WAY: "Dalam Perjalanan",
  IN_PROGRESS: "Sedang Grooming",
  COMPLETED: "Selesai",
  CANCELLED: "Dibatalkan"
};

function taskStatusClass(status) {
  return ({ ASSIGNED:"status-assigned", ON_THE_WAY:"status-on-the-way", IN_PROGRESS:"status-in-progress", COMPLETED:"status-completed", CANCELLED:"status-cancelled" })[status] || "status-assigned";
}

async function loadTaskFormOptions() {
  const [customerSnap, employeeSnap] = await Promise.all([
    getDocs(collection(db, "customers")),
    getDocs(collection(db, "employees"))
  ]);
  taskCustomers = customerSnap.docs.map(d => ({id:d.id,...d.data()})).filter(c => c.is_active !== false);
  taskEmployees = employeeSnap.docs.map(d => ({id:d.id,...d.data()})).filter(e => e.role !== "owner" && e.is_active === true);
  const customerSelect = document.getElementById("taskCustomer");
  const employeeSelect = document.getElementById("taskEmployee");
  customerSelect.innerHTML = '<option value="">Pilih customer</option>' + taskCustomers.map(c => `<option value="${escapeHTML(c.id)}">${escapeHTML(c.name || "Customer")}</option>`).join("");
  employeeSelect.innerHTML = '<option value="">Pilih karyawan</option>' + taskEmployees.map(e => `<option value="${escapeHTML(e.id)}">${escapeHTML(e.name || e.email || "Karyawan")}</option>`).join("");
}

async function loadTaskPets(customerId) {
  const petSelect = document.getElementById("taskPet");
  petSelect.disabled = true;
  petSelect.innerHTML = '<option value="">Memuat anabul...</option>';
  if (!customerId) {
    petSelect.innerHTML = '<option value="">Pilih customer dahulu</option>';
    return;
  }
  try {
    const snap = await getDocs(collection(db, "customers", customerId, "pets"));
    taskPets = snap.docs.map(d => ({id:d.id,...d.data()})).filter(p => p.is_active !== false);
    petSelect.innerHTML = '<option value="">Pilih anabul</option>' + taskPets.map(p => `<option value="${escapeHTML(p.id)}">${escapeHTML(p.pet_name || "Anabul")} (${escapeHTML(p.species || "-")})</option>`).join("");
    petSelect.disabled = false;
    if (!taskPets.length) petSelect.innerHTML = '<option value="">Customer belum memiliki anabul aktif</option>';
  } catch (error) {
    console.error(error);
    petSelect.innerHTML = '<option value="">Gagal memuat anabul</option>';
  }
}

document.getElementById("taskCustomer").addEventListener("change", e => loadTaskPets(e.target.value));

let statisticsTimer = null;
function scheduleStatisticsRefresh() {
  // Debounce: banyak perubahan berturut-turut cukup memicu satu kali baca statistik.
  clearTimeout(statisticsTimer);
  statisticsTimer = setTimeout(() => loadStatistics(), 1500);
}

function loadTasks() {
  // Listener sudah aktif → cukup render ulang data terakhir (termasuk filter pencarian).
  if (tasksUnsubscribe) {
    applyTaskFilter();
    return;
  }

  taskTableBody.innerHTML = '<tr><td colspan="6">Memuat penugasan...</td></tr>';

  // Satu listener realtime: perubahan status dari Android langsung tampil di Owner.
  tasksUnsubscribe = onSnapshot(collection(db, "housecall_tasks"), snap => {
    allTasks = snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) =>
        `${b.scheduled_date || ""} ${b.scheduled_time || ""}`
          .localeCompare(`${a.scheduled_date || ""} ${a.scheduled_time || ""}`));
    applyTaskFilter();
    if (openTaskDetailId) renderTaskDetail();
    scheduleStatisticsRefresh();
  }, error => {
    console.error("Gagal memuat penugasan:", error);
    tasksUnsubscribe = null;
    taskTableBody.innerHTML = '<tr><td colspan="6">Gagal memuat penugasan. Periksa Firestore Security Rules.</td></tr>';
  });
}

function applyTaskFilter() {
  const q = document.getElementById("taskSearch").value.toLowerCase().trim();
  renderTasks(!q ? allTasks : allTasks.filter(t =>
    [t.customer_name, t.pet_name, t.employee_name, t.customer_phone]
      .some(v => String(v || "").toLowerCase().includes(q))));
}

function renderTasks(list) {
  document.getElementById("taskTotal").textContent = `${list.length} Tugas`;
  if (!list.length) {
    taskTableBody.innerHTML = '<tr><td colspan="6">Belum ada penugasan grooming.</td></tr>';
    return;
  }
  taskTableBody.innerHTML = list.map(t => `
    <tr>
      <td><strong>${escapeHTML(t.scheduled_date || "-")}</strong><br><small>${escapeHTML(t.scheduled_time || "-")}</small></td>
      <td><strong>${escapeHTML(t.customer_name || "-")}</strong><br><small>${escapeHTML(t.pet_name || "-")} · ${escapeHTML(t.species || "-")}</small></td>
      <td>${escapeHTML(t.employee_name || "-")}</td>
      <td>${escapeHTML(t.customer_address || "-")}</td>
      <td>
        <span class="${taskStatusClass(t.status)}">${escapeHTML(taskStatusLabels[t.status] || t.status || "-")}</span>
        ${t.status === "COMPLETED" && t.photo_saved_locally === true && t.completion_method === "LOCAL_GALLERY"
          ? '<br><small>✓ Foto tersimpan di HP karyawan</small>'
          : ''}
      </td>
      <td>
        <button class="task-action-button" data-detail-task="${escapeHTML(t.id)}">Detail</button>
        ${t.status !== "COMPLETED" && t.status !== "CANCELLED" ? `<button class="task-action-button danger" data-cancel-task="${escapeHTML(t.id)}">Batalkan</button>` : ""}
      </td>
    </tr>`).join("");
  taskTableBody.querySelectorAll("[data-detail-task]").forEach(btn => btn.addEventListener("click", () => openTaskDetail(btn.dataset.detailTask)));
  taskTableBody.querySelectorAll("[data-cancel-task]").forEach(btn => btn.addEventListener("click", () => cancelTask(btn.dataset.cancelTask)));
}

async function openTaskForm() {
  taskForm.reset();
  taskFormMessage.textContent = "";
  document.getElementById("taskPet").innerHTML = '<option value="">Pilih customer dahulu</option>';
  document.getElementById("taskPet").disabled = true;
  const today = new Date();
  const localDate = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,"0")}-${String(today.getDate()).padStart(2,"0")}`;
  document.getElementById("taskDate").min = localDate;
  document.getElementById("taskDate").value = localDate;
  taskFormPanel.classList.remove("hidden");
  taskFormPanel.scrollIntoView({behavior:"smooth",block:"start"});
  try { await loadTaskFormOptions(); }
  catch (error) { taskFormMessage.textContent = "Gagal mengambil customer/karyawan. Periksa Security Rules."; }
}

document.getElementById("addTaskButton").addEventListener("click", openTaskForm);
document.getElementById("closeTaskForm").addEventListener("click", () => { taskFormPanel.classList.add("hidden"); taskForm.reset(); });

taskForm.addEventListener("submit", async event => {
  event.preventDefault();
  const saveButton = document.getElementById("saveTaskButton");
  const user = auth.currentUser;
  if (!user) { taskFormMessage.textContent = "Sesi Owner berakhir. Silakan login ulang."; return; }
  const customer = taskCustomers.find(x => x.id === document.getElementById("taskCustomer").value);
  const pet = taskPets.find(x => x.id === document.getElementById("taskPet").value);
  const employee = taskEmployees.find(x => x.id === document.getElementById("taskEmployee").value);
  if (!customer || !pet || !employee) { taskFormMessage.textContent = "Pilih customer, anabul, dan karyawan yang valid."; return; }
  saveButton.disabled = true;
  saveButton.textContent = "Menyimpan...";
  try {
    await verifyOwner(user);
    const taskData = {
      customer_id: customer.id,
      customer_name: customer.name || "",
      customer_address: customer.address || "",
      pet_id: pet.id,
      pet_name: pet.pet_name || "",
      species: pet.species || "",
      employee_id: employee.id,
      employee_name: employee.name || employee.email || "",
      scheduled_date: document.getElementById("taskDate").value,
      scheduled_time: document.getElementById("taskTime").value,
      tarif: Math.max(0, Math.round(Number(document.getElementById("taskFee").value) || 0)),
      notes: document.getElementById("taskNotes").value.trim(),
      status: "ASSIGNED",
      created_by: user.uid,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp()
    };
    await addDoc(collection(db, "housecall_tasks"), taskData);
    alert("Penugasan berhasil dibuat dan dikirim ke aplikasi karyawan.");
    taskFormPanel.classList.add("hidden");
    taskForm.reset();
    loadTasks();
  } catch (error) {
    console.error("Gagal membuat penugasan:", error);
    taskFormMessage.textContent = error.message || "Gagal menyimpan penugasan.";
  } finally {
    saveButton.disabled = false;
    saveButton.textContent = "Simpan Penugasan";
  }
});

async function cancelTask(taskId) {
  const task = allTasks.find(t => t.id === taskId);
  if (!task || !confirm(`Batalkan tugas grooming untuk ${task.pet_name || "anabul"}?`)) return;
  try {
    const user = auth.currentUser;
    if (!user) throw new Error("Sesi Owner berakhir.");
    await verifyOwner(user);
    await updateDoc(doc(db, "housecall_tasks", taskId), { status:"CANCELLED", updated_at:serverTimestamp(), cancelled_by:user.uid });
  } catch (error) { alert(error.message || "Gagal membatalkan tugas."); }
}

document.getElementById("taskSearch").addEventListener("input", applyTaskFilter);


// ================================
// DETAIL TUGAS KARYAWAN
// ================================
const taskDetailModal = document.getElementById("taskDetailModal");
let openTaskDetailId = null;

function formatDateTime(value) {
  const date = value?.toDate ? value.toDate() : null;
  return date ? date.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }) : "-";
}

function formatRupiah(value) {
  return typeof value === "number"
    ? new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value)
    : "-";
}

function renderTaskDetail() {
  const t = allTasks.find(item => item.id === openTaskDetailId);
  if (!t) return;
  const row = (label, valueHTML) => `<div class="detail-row"><span class="detail-label">${escapeHTML(label)}</span><span class="detail-value">${valueHTML}</span></div>`;
  const text = value => escapeHTML(value === undefined || value === null || value === "" ? "-" : value);

  const address = t.customer_address
    ? `<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(t.customer_address)}" target="_blank" rel="noopener">${escapeHTML(t.customer_address)} ↗</a>`
    : "-";
  const beforeDone = t.before_photo_saved_locally === true;
  const afterDone = t.photo_saved_locally === true && t.completion_method === "LOCAL_GALLERY";
  const report = String(t.work_report || "").trim();

  document.getElementById("taskDetailSubtitle").textContent =
    `${t.pet_name || "Anabul"} · ${t.customer_name || "Customer"}`;

  document.getElementById("taskDetailContent").innerHTML = `
    <div class="detail-section">
      <h3>Tugas</h3>
      ${row("Status", `<span class="${taskStatusClass(t.status)}">${escapeHTML(taskStatusLabels[t.status] || t.status || "-")}</span>`)}
      ${row("Jadwal", text(`${t.scheduled_date || "-"} · ${t.scheduled_time || "-"}`))}
      ${row("Tarif", text(formatRupiah(t.tarif)))}
      ${row("Catatan Owner", text(t.notes))}
      ${row("Dibuat", text(formatDateTime(t.created_at)))}
    </div>
    <div class="detail-section">
      <h3>Customer & Anabul</h3>
      ${row("Customer", text(t.customer_name))}
      ${row("Anabul", text(`${t.pet_name || "-"} (${t.species || "-"})`))}
      ${row("Alamat", address)}
    </div>
    <div class="detail-section">
      <h3>Pelaksanaan</h3>
      ${row("Karyawan", text(t.employee_name))}
      ${row("Foto Before", beforeDone ? `✓ Tersimpan di HP karyawan (${escapeHTML(formatDateTime(t.before_photo_at))})` : "Belum ada")}
      ${row("Foto After", afterDone ? `✓ Tersimpan di HP karyawan (${escapeHTML(formatDateTime(t.after_photo_at || t.completed_at))})` : "Belum ada")}
      ${row("Selesai", text(formatDateTime(t.completed_at)))}
      <h3>Laporan Kerja</h3>
      <div class="detail-report ${report ? "" : "empty"}">${report ? escapeHTML(report) : "Belum ada laporan dari karyawan."}</div>
    </div>`;
}

function openTaskDetail(taskId) {
  openTaskDetailId = taskId;
  renderTaskDetail();
  taskDetailModal.classList.remove("hidden");
  document.body.style.overflow = "hidden";
}

function closeTaskDetail() {
  openTaskDetailId = null;
  taskDetailModal.classList.add("hidden");
  document.body.style.overflow = "";
}

document.getElementById("closeTaskDetail").addEventListener("click", closeTaskDetail);
taskDetailModal.addEventListener("click", event => { if (event.target === taskDetailModal) closeTaskDetail(); });
document.addEventListener("keydown", event => { if (event.key === "Escape" && openTaskDetailId) closeTaskDetail(); });

// ================================
// PERSETUJUAN ABSEN PULANG KARYAWAN
// ================================

let checkoutUnsubscribe = null;
let pendingCheckoutRequests = [];

function startCheckoutRequestListener() {
  if (checkoutUnsubscribe) checkoutUnsubscribe();
  const requestsQuery = query(
    collection(db, "checkout_requests"),
    where("status", "==", "PENDING")
  );
  checkoutUnsubscribe = onSnapshot(requestsQuery, snapshot => {
    pendingCheckoutRequests = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
    renderCheckoutRequests();
  }, error => {
    console.error("Gagal memantau permintaan absen pulang:", error);
    const target = document.getElementById("checkoutRequests");
    if (target) target.innerHTML = '<p class="form-message">Gagal memuat permintaan. Periksa Firestore Security Rules.</p>';
  });
}

function renderCheckoutRequests() {
  const target = document.getElementById("checkoutRequests");
  const count = document.getElementById("checkoutRequestCount");
  if (!target || !count) return;
  count.textContent = String(pendingCheckoutRequests.length);
  if (!pendingCheckoutRequests.length) {
    target.innerHTML = '<div class="checkout-empty">Tidak ada permintaan absen pulang yang menunggu.</div>';
    return;
  }
  target.innerHTML = pendingCheckoutRequests.map(item => {
    const requested = item.requested_at?.toDate
      ? item.requested_at.toDate().toLocaleString("id-ID")
      : "Baru saja";
    return `<article class="checkout-request">
      <div class="checkout-request-info">
        <strong>${escapeHTML(item.employee_name || "Karyawan")}</strong>
        <span>${Number(item.unfinished_task_count || 0)} tugas belum selesai</span>
        <small>Permintaan: ${escapeHTML(requested)}</small>
      </div>
      <div class="checkout-request-actions">
        <button class="checkout-approve" data-approve-checkout="${escapeHTML(item.id)}">Izinkan</button>
        <button class="checkout-reject" data-reject-checkout="${escapeHTML(item.id)}">Tolak</button>
      </div>
    </article>`;
  }).join("");

  target.querySelectorAll("[data-approve-checkout]").forEach(button => {
    button.addEventListener("click", () => decideCheckout(button.dataset.approveCheckout, "APPROVED"));
  });
  target.querySelectorAll("[data-reject-checkout]").forEach(button => {
    button.addEventListener("click", () => decideCheckout(button.dataset.rejectCheckout, "REJECTED"));
  });
}

const processingCheckoutIds = new Set();

async function decideCheckout(requestId, decision) {
  if (processingCheckoutIds.has(requestId)) return;
  const actionLabel = decision === "APPROVED" ? "mengizinkan" : "menolak";
  if (!confirm(`Yakin ingin ${actionLabel} permintaan absen pulang ini?`)) return;
  processingCheckoutIds.add(requestId);
  document.querySelectorAll(`[data-approve-checkout="${requestId}"], [data-reject-checkout="${requestId}"]`)
    .forEach(button => { button.disabled = true; });
  const user = auth.currentUser;
  if (!user) { alert("Sesi Owner berakhir. Login kembali."); return; }

  const requestRef = doc(db, "checkout_requests", requestId);
  let staleRequest = false;
  try {
    await verifyOwner(user);
    await runTransaction(db, async transaction => {
      staleRequest = false;
      const requestSnap = await transaction.get(requestRef);
      if (!requestSnap.exists()) throw new Error("Permintaan tidak ditemukan.");
      const requestData = requestSnap.data();
      if (requestData.status !== "PENDING") throw new Error("Permintaan sudah diproses oleh Owner lain.");

      const shiftRef = doc(db, "work_shifts", requestData.shift_id || requestData.employee_id);
      const shiftSnap = await transaction.get(shiftRef);
      if (!shiftSnap.exists() || shiftSnap.data().status !== "ACTIVE") {
        // Karyawan sudah absen pulang sendiri (semua tugas selesai).
        // Tandai permintaan sebagai selesai agar tidak menggantung di daftar.
        staleRequest = true;
        transaction.update(requestRef, {
          status: "REJECTED",
          decided_at: serverTimestamp(),
          decided_by: user.uid
        });
        return;
      }

      if (decision === "APPROVED") {
        transaction.update(shiftRef, {
          status: "COMPLETED",
          tracking_status: "STOPPED",
          end_time: serverTimestamp(),
          checkout_approved_by: user.uid,
          checkout_request_id: requestId
        });
        const liveRef = doc(db, "live_locations", requestData.employee_id);
        transaction.set(liveRef, {
          employee_id: requestData.employee_id,
          tracking_status: "STOPPED",
          recorded_at: serverTimestamp()
        }, { merge: true });
      }

      transaction.update(requestRef, {
        status: decision,
        decided_at: serverTimestamp(),
        decided_by: user.uid
      });
    });
    alert(staleRequest
      ? "Shift karyawan sudah ditutup. Permintaan ini dibersihkan dari daftar."
      : decision === "APPROVED"
        ? "Absen pulang disetujui. Shift ditutup."
        : "Permintaan ditolak. Shift dan GPS karyawan tetap aktif.");
  } catch (error) {
    console.error("Gagal memproses checkout:", error);
    alert(error.message || "Gagal memproses permintaan.");
  } finally {
    processingCheckoutIds.delete(requestId);
    renderCheckoutRequests();
  }
}

// ================================
// LIVE GPS MONITORING (PETA REALTIME)
// ================================
// Sumber data:
// - live_locations/{uid}  → posisi terakhir yang dikirim HP karyawan (Absen Masuk s/d Absen Pulang)
// - employees             → nama karyawan
// - housecall_tasks       → tugas yang sedang dijalankan (Dalam Perjalanan / Sedang Grooming)
// Peta memakai Leaflet + OpenStreetMap (gratis, tanpa API key).

const TRACKING_STALE_MINUTES = 5;   // lebih dari ini tanpa update → dianggap sinyal hilang
const TRACKING_DEFAULT_CENTER = [-2.5, 118]; // Indonesia
const TRACKING_DEFAULT_ZOOM = 5;

let trackingPage = null;
let trackingMap = null;
const trackingMarkers = new Map();          // employeeId → Leaflet marker
let trackingEmployeeNames = new Map();      // employeeId → nama
let trackingLiveLocations = [];             // data live_locations yang ACTIVE
let trackingActiveTasks = new Map();        // employeeId → tugas aktif
let liveLocationsUnsubscribe = null;
let activeTasksUnsubscribe = null;
let trackingTicker = null;
let trackingHasFitted = false;

function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (loadLeaflet.promise) return loadLeaflet.promise;

  loadLeaflet.promise = new Promise((resolve, reject) => {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    document.head.appendChild(css);

    const script = document.createElement("script");
    script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    script.onload = () => resolve(window.L);
    script.onerror = () => {
      loadLeaflet.promise = null;
      reject(new Error("Gagal memuat peta. Periksa koneksi internet."));
    };
    document.head.appendChild(script);
  });
  return loadLeaflet.promise;
}

function ensureTrackingStyles() {
  if (document.getElementById("trackingStyles")) return;
  const style = document.createElement("style");
  style.id = "trackingStyles";
  style.textContent = `
    #trackingPage .tracking-layout {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 320px;
      gap: 18px;
      align-items: start;
    }
    #trackingPage .tracking-card {
      background: #fff;
      border: 1px solid #e7ebf1;
      border-radius: 16px;
      overflow: hidden;
    }
    #trackingMap { width: 100%; height: min(72vh, 680px); min-height: 420px; }
    #trackingPage .tracking-side { padding: 16px; }
    #trackingPage .tracking-side-head {
      display: flex; justify-content: space-between; align-items: center;
      margin-bottom: 10px;
    }
    #trackingPage .tracking-side-head h3 { margin: 0; font-size: 15px; color: #29476b; }
    #trackingPage .tracking-count {
      font-size: 12px; font-weight: 600; color: #16866a;
      background: #e1f3ec; padding: 4px 10px; border-radius: 999px;
    }
    #trackingPage .tracking-list { display: flex; flex-direction: column; gap: 8px; max-height: 56vh; overflow-y: auto; }
    #trackingPage .tracking-item {
      display: grid; grid-template-columns: 36px 1fr; gap: 10px; align-items: center;
      text-align: left; width: 100%; padding: 10px; border-radius: 12px;
      border: 1px solid #eef1f5; background: #fafbfc; cursor: pointer; font: inherit;
    }
    #trackingPage .tracking-item:hover { border-color: #16866a; background: #f3faf7; }
    #trackingPage .tracking-item strong { display: block; font-size: 13px; color: #263b35; }
    #trackingPage .tracking-item small { display: block; font-size: 11px; color: #8792a2; line-height: 1.45; }
    #trackingPage .tracking-empty { font-size: 13px; color: #8792a2; padding: 18px 4px; text-align: center; }
    #trackingPage .tracking-legend { display: flex; gap: 14px; font-size: 11px; color: #6b7686; margin-top: 12px; flex-wrap: wrap; }
    #trackingPage .tracking-legend span { display: inline-flex; align-items: center; gap: 6px; }
    #trackingPage .tracking-dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
    #trackingPage .tracking-fit {
      width: 100%; margin-top: 12px; padding: 10px; border-radius: 10px;
      border: 1px solid #16866a; background: #fff; color: #16866a; font-weight: 600; cursor: pointer;
    }
    #trackingPage .tracking-note { font-size: 12px; color: #8792a2; margin: 10px 2px 0; }
    .tracking-avatar {
      width: 36px; height: 36px; border-radius: 50%;
      display: flex; align-items: center; justify-content: center;
      color: #fff; font-weight: 700; font-size: 13px;
      border: 3px solid #fff; box-shadow: 0 2px 8px rgba(0,0,0,.28);
      box-sizing: border-box;
    }
    .tracking-avatar.live { background: #16866a; }
    .tracking-avatar.stale { background: #e08a1e; }
    .tracking-marker { background: transparent; border: 0; }
    .tracking-popup { font-size: 12px; line-height: 1.6; min-width: 190px; }
    .tracking-popup strong { font-size: 14px; color: #263b35; }
    .tracking-popup a { color: #16866a; font-weight: 600; }
    @media (max-width: 900px) {
      #trackingPage .tracking-layout { grid-template-columns: 1fr; }
      #trackingMap { height: 55vh; min-height: 320px; }
      #trackingPage .tracking-list { max-height: none; }
    }
  `;
  document.head.appendChild(style);
}

function ensureTrackingPage() {
  if (trackingPage) return trackingPage;
  ensureTrackingStyles();

  trackingPage = document.createElement("section");
  trackingPage.id = "trackingPage";
  trackingPage.className = "hidden";
  trackingPage.innerHTML = `
    <div class="tracking-layout">
      <div class="tracking-card"><div id="trackingMap"></div></div>
      <aside class="tracking-card tracking-side">
        <div class="tracking-side-head">
          <h3>Karyawan Bertugas</h3>
          <span class="tracking-count" id="trackingCount">0 Aktif</span>
        </div>
        <div class="tracking-list" id="trackingList">
          <div class="tracking-empty">Memuat lokasi karyawan...</div>
        </div>
        <button type="button" class="tracking-fit" id="trackingFitAll">Tampilkan Semua di Peta</button>
        <div class="tracking-legend">
          <span><i class="tracking-dot" style="background:#16866a"></i>GPS aktif</span>
          <span><i class="tracking-dot" style="background:#e08a1e"></i>Tidak ada update &gt; ${TRACKING_STALE_MINUTES} menit</span>
        </div>
      </aside>
    </div>
    <p class="tracking-note" id="trackingMessage">
      Hanya karyawan yang sudah Absen Masuk yang tampil. Lokasi diperbarui otomatis (± tiap 10–15 detik / 20 meter).
    </p>
  `;

  // Taruh setelah halaman Penugasan supaya ikut layout konten utama.
  tasksPage.parentElement.insertBefore(trackingPage, tasksPage.nextSibling);
  trackingPage.querySelector("#trackingFitAll").addEventListener("click", () => fitTrackingMarkers(true));
  return trackingPage;
}

function trackingInitials(name) {
  const parts = String(name || "?").trim().split(/\s+/).slice(0, 2);
  return parts.map(part => part[0]?.toUpperCase() || "").join("") || "?";
}

function trackingDate(value) {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function trackingAgo(date) {
  if (!date) return "waktu tidak diketahui";
  const seconds = Math.max(0, Math.round((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return `${seconds} detik lalu`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} menit lalu`;
  const hours = Math.round(minutes / 60);
  return `${hours} jam lalu`;
}

function trackingIsStale(date) {
  return !date || Date.now() - date.getTime() > TRACKING_STALE_MINUTES * 60 * 1000;
}

function trackingTaskText(task) {
  if (!task) return "Belum ada tugas berjalan";
  const label = taskStatusLabels[task.status] || task.status;
  return `${label}: ${task.pet_name || "Anabul"} (${task.customer_name || "-"})`;
}

function trackingPopupHTML(item) {
  const name = trackingEmployeeNames.get(item.employee_id) || "Karyawan";
  const date = trackingDate(item.recorded_at);
  const task = trackingActiveTasks.get(item.employee_id);
  const speedKmh = typeof item.speed === "number" && item.speed > 0 ? `${(item.speed * 3.6).toFixed(0)} km/jam` : "Diam";
  const accuracy = typeof item.accuracy === "number" ? `±${item.accuracy.toFixed(0)} m` : "-";
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${item.latitude},${item.longitude}`;

  return `
    <div class="tracking-popup">
      <strong>${escapeHTML(name)}</strong><br>
      ${escapeHTML(trackingTaskText(task))}<br>
      ${task?.customer_address ? `Tujuan: ${escapeHTML(task.customer_address)}<br>` : ""}
      Update: ${escapeHTML(trackingAgo(date))}${date ? ` (${escapeHTML(date.toLocaleTimeString("id-ID"))})` : ""}<br>
      Kecepatan: ${escapeHTML(speedKmh)} · Akurasi: ${escapeHTML(accuracy)}<br>
      <a href="${mapsUrl}" target="_blank" rel="noopener">Buka di Google Maps</a>
    </div>`;
}

function trackingIcon(name, stale) {
  return window.L.divIcon({
    className: "tracking-marker",
    html: `<div class="tracking-avatar ${stale ? "stale" : "live"}">${escapeHTML(trackingInitials(name))}</div>`,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    popupAnchor: [0, -20]
  });
}

function renderTracking() {
  if (!trackingMap || !window.L) return;
  const L = window.L;
  const seen = new Set();

  for (const item of trackingLiveLocations) {
    const id = item.employee_id;
    seen.add(id);
    const name = trackingEmployeeNames.get(id) || "Karyawan";
    const stale = trackingIsStale(trackingDate(item.recorded_at));
    const position = [item.latitude, item.longitude];

    let marker = trackingMarkers.get(id);
    if (!marker) {
      marker = L.marker(position, { icon: trackingIcon(name, stale), title: name }).addTo(trackingMap);
      marker.bindPopup("");
      trackingMarkers.set(id, marker);
    } else {
      marker.setLatLng(position);
      marker.setIcon(trackingIcon(name, stale));
    }
    marker.setPopupContent(trackingPopupHTML(item));
  }

  // Karyawan yang sudah Absen Pulang (STOPPED) dihapus dari peta.
  for (const [id, marker] of trackingMarkers) {
    if (!seen.has(id)) {
      marker.remove();
      trackingMarkers.delete(id);
    }
  }

  renderTrackingList();

  if (!trackingHasFitted && trackingMarkers.size) {
    trackingHasFitted = true;
    fitTrackingMarkers(false);
  }
}

function renderTrackingList() {
  const list = document.getElementById("trackingList");
  const count = document.getElementById("trackingCount");
  if (!list || !count) return;

  count.textContent = `${trackingLiveLocations.length} Aktif`;

  if (!trackingLiveLocations.length) {
    list.innerHTML = '<div class="tracking-empty">Belum ada karyawan yang Absen Masuk.</div>';
    return;
  }

  const sorted = [...trackingLiveLocations].sort((a, b) =>
    String(trackingEmployeeNames.get(a.employee_id) || "")
      .localeCompare(String(trackingEmployeeNames.get(b.employee_id) || ""), "id"));

  list.innerHTML = sorted.map(item => {
    const name = trackingEmployeeNames.get(item.employee_id) || "Karyawan";
    const date = trackingDate(item.recorded_at);
    const stale = trackingIsStale(date);
    return `
      <button type="button" class="tracking-item" data-track-id="${escapeHTML(item.employee_id)}">
        <div class="tracking-avatar ${stale ? "stale" : "live"}">${escapeHTML(trackingInitials(name))}</div>
        <div>
          <strong>${escapeHTML(name)}</strong>
          <small>${escapeHTML(trackingTaskText(trackingActiveTasks.get(item.employee_id)))}</small>
          <small>${stale ? "⚠ " : ""}Update ${escapeHTML(trackingAgo(date))}</small>
        </div>
      </button>`;
  }).join("");

  list.querySelectorAll("[data-track-id]").forEach(button => {
    button.addEventListener("click", () => {
      const marker = trackingMarkers.get(button.dataset.trackId);
      if (!marker) return;
      trackingMap.setView(marker.getLatLng(), Math.max(trackingMap.getZoom(), 16));
      marker.openPopup();
    });
  });
}

function fitTrackingMarkers(animate) {
  if (!trackingMap || !trackingMarkers.size) return;
  const bounds = window.L.latLngBounds([...trackingMarkers.values()].map(marker => marker.getLatLng()));
  trackingMap.fitBounds(bounds, { padding: [50, 50], maxZoom: 16, animate });
}

async function openTrackingPage() {
  ensureTrackingPage();
  trackingPage.classList.remove("hidden");
  const message = document.getElementById("trackingMessage");

  try {
    const L = await loadLeaflet();

    if (!trackingMap) {
      trackingMap = L.map("trackingMap").setView(TRACKING_DEFAULT_CENTER, TRACKING_DEFAULT_ZOOM);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      }).addTo(trackingMap);
    }
    // Peta dibuat saat container tersembunyi → ukur ulang setelah tampil.
    setTimeout(() => trackingMap.invalidateSize(), 120);

    // Nama karyawan (sekali baca saat halaman dibuka).
    const employeeSnap = await getDocs(collection(db, "employees"));
    trackingEmployeeNames = new Map(employeeSnap.docs.map(item => [
      item.id,
      item.data().name || item.data().email || "Karyawan"
    ]));

    startTrackingListeners();
  } catch (error) {
    console.error("Gagal membuka Live GPS Monitoring:", error);
    if (message) message.textContent = error.message || "Gagal memuat Live GPS Monitoring.";
  }
}

function startTrackingListeners() {
  if (!liveLocationsUnsubscribe) {
    liveLocationsUnsubscribe = onSnapshot(collection(db, "live_locations"), snapshot => {
      trackingLiveLocations = snapshot.docs
        .map(item => ({ employee_id: item.id, ...item.data() }))
        .filter(item =>
          item.tracking_status === "ACTIVE" &&
          typeof item.latitude === "number" &&
          typeof item.longitude === "number");
      renderTracking();
    }, error => {
      console.error("Gagal memantau lokasi:", error);
      liveLocationsUnsubscribe = null;
      const message = document.getElementById("trackingMessage");
      if (message) message.textContent = "Gagal memuat lokasi. Periksa Firestore Security Rules.";
    });
  }

  if (!activeTasksUnsubscribe) {
    const activeTasksQuery = query(
      collection(db, "housecall_tasks"),
      where("status", "in", ["ON_THE_WAY", "IN_PROGRESS"])
    );
    activeTasksUnsubscribe = onSnapshot(activeTasksQuery, snapshot => {
      trackingActiveTasks = new Map();
      snapshot.docs.forEach(item => {
        const task = item.data();
        // IN_PROGRESS lebih penting ditampilkan daripada ON_THE_WAY.
        const current = trackingActiveTasks.get(task.employee_id);
        if (!current || task.status === "IN_PROGRESS") trackingActiveTasks.set(task.employee_id, task);
      });
      renderTracking();
    }, error => {
      console.error("Gagal memantau tugas aktif:", error);
      activeTasksUnsubscribe = null;
    });
  }

  // Perbarui tulisan "x menit lalu" & warna marker walau tidak ada data baru.
  if (!trackingTicker) trackingTicker = setInterval(renderTracking, 30000);
}

function stopTrackingListeners() {
  if (liveLocationsUnsubscribe) { liveLocationsUnsubscribe(); liveLocationsUnsubscribe = null; }
  if (activeTasksUnsubscribe) { activeTasksUnsubscribe(); activeTasksUnsubscribe = null; }
  if (trackingTicker) { clearInterval(trackingTicker); trackingTicker = null; }
}

// ================================
// NAVIGASI SIDEBAR
// ================================

document.querySelectorAll(".nav-item").forEach(button => {
  button.addEventListener("click", async () => {
    const page = button.dataset.page;
    if (!pageNames[page]) return;

    document.querySelectorAll(".nav-item").forEach(item => item.classList.remove("active"));
    button.classList.add("active");
    document.getElementById("pageTitle").textContent = pageNames[page];

    document.getElementById("dashboardPage").classList.toggle("hidden", page !== "dashboard");
    // Sapaan & tanggal hanya tampil di halaman Dashboard.
    document.querySelector(".welcome")?.classList.toggle("hidden", page !== "dashboard");
    document.getElementById("otherPage").classList.add("hidden");
    customerPage.classList.toggle("hidden", page !== "customers");
    employeesPage.classList.toggle("hidden", page !== "employees");
    tasksPage.classList.toggle("hidden", page !== "tasks");
    if (trackingPage) trackingPage.classList.toggle("hidden", page !== "tracking");
    // Hemat kuota baca Firestore: listener peta hanya hidup saat halaman peta dibuka.
    if (page !== "tracking") stopTrackingListeners();

    if (page === "dashboard") {
      customerFormPanel.classList.add("hidden");
      closeCustomerDetailModal();
    } else if (page === "customers") {
      customerFormPanel.classList.add("hidden");
      closeCustomerDetailModal();
      resetCustomerForm();
      document.getElementById("customerSearch").value = "";
      await loadCustomers();
    } else if (page === "employees") {
      customerFormPanel.classList.add("hidden");
      closeCustomerDetailModal();
      employeeFormPanel.classList.add("hidden");
      resetEmployeeForm();
      document.getElementById("employeeSearch").value = "";
      await loadEmployees();
    } else if (page === "tasks") {
      customerFormPanel.classList.add("hidden");
      closeCustomerDetailModal();
      employeeFormPanel.classList.add("hidden");
      taskFormPanel.classList.add("hidden");
      loadTasks();
    } else if (page === "tracking") {
      customerFormPanel.classList.add("hidden");
      closeCustomerDetailModal();
      await openTrackingPage();
    } else {
      document.getElementById("otherPage").classList.remove("hidden");
      document.getElementById("otherPageTitle").textContent = pageNames[page];
      document.getElementById("otherPageDescription").textContent =
        `Halaman ${pageNames[page]} Pawrella Petshop.`;
    }

    document.getElementById("sidebar").classList.remove("open");
  });
});

document.getElementById("menuToggle").addEventListener("click", () => {
  document.getElementById("sidebar").classList.toggle("open");
});

// Tap area gelap di luar menu (tampilan HP) untuk menutup sidebar.
document.getElementById("sidebarBackdrop")?.addEventListener("click", () => {
  document.getElementById("sidebar").classList.remove("open");
});
