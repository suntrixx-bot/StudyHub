
const { createClient } = window.supabase;

const client = createClient(
    window.STUDYHUB_CONFIG.url,
    window.STUDYHUB_CONFIG.publishableKey
);

const $ = (id) => document.getElementById(id);

let currentUser = null;
let currentPage = "dashboard";
let authMode = "login";
let store = {
    homework: [],
    exams: [],
    tasks: [],
    notes: [],
    subjects: [],
    grades: [],
    timetable: []
};

let editingItem = null;
let toastTimer = null;

const pageNames = {
    dashboard: "Dashboard",
    timetable: "Timetable",
    homework: "Homework",
    exams: "Exams",
    planner: "Daily Planner",
    notes: "Notes",
    subjects: "Subjects",
    grades: "Grades",
    settings: "Settings"
};

const definitions = {
    homework: {
        title: "Homework",
        singular: "homework",
        fields: [
            { name: "title", label: "Assignment name", required: true },
            { name: "subject", label: "Subject" },
            { name: "dueDate", label: "Due date", type: "date" },
            { name: "priority", label: "Priority", type: "select",
                options: ["Low", "Medium", "High"] },
            { name: "description", label: "Description", type: "textarea" }
        ]
    },
    exams: {
        title: "Upcoming Exams",
        singular: "exam",
        fields: [
            { name: "title", label: "Exam name", required: true },
            { name: "subject", label: "Subject" },
            { name: "date", label: "Exam date", type: "date" },
            { name: "description", label: "Study notes", type: "textarea" }
        ]
    },
    tasks: {
        title: "Daily Planner",
        singular: "task",
        fields: [
            { name: "title", label: "Task name", required: true },
            { name: "date", label: "Task date", type: "date" },
            { name: "category", label: "Category", type: "select",
                options: ["School", "Personal", "Other"] }
        ]
    },
    notes: {
        title: "Notes",
        singular: "note",
        fields: [
            { name: "title", label: "Note title", required: true },
            { name: "subject", label: "Subject" },
            { name: "content", label: "Your notes", type: "textarea", required: true }
        ]
    },
    subjects: {
        title: "Subjects",
        singular: "subject",
        fields: [
            { name: "title", label: "Subject name", required: true },
            { name: "description", label: "Description", type: "textarea" }
        ]
    },
    grades: {
        title: "Grades",
        singular: "grade",
        fields: [
            { name: "title", label: "Assessment name", required: true },
            { name: "subject", label: "Subject" },
            { name: "score", label: "Grade", type: "number", required: true },
            { name: "outOf", label: "Out of", type: "number", defaultValue: "100" },
            { name: "date", label: "Date", type: "date" }
        ]
    }
};

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

function today() {
    const date = new Date();
    const offset = date.getTimezoneOffset();
    return new Date(date.getTime() - offset * 60000)
        .toISOString().slice(0, 10);
}

function formatDate(value) {
    if (!value) return "No date set";
    const date = new Date(value + "T00:00:00");
    return date.toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric"
    });
}

function showToast(message) {
    $("toast").textContent = message;
    $("toast").classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        $("toast").classList.remove("show");
    }, 2600);
}

function setCloudStatus(message, failed = false) {
    $("cloudStatus").textContent = message;
    $("cloudStatus").style.color = failed ? "#d94b4b" : "#4d9b70";
}

function setAuthMessage(message, isError = false) {
    $("authMessage").textContent = message;
    $("authMessage").style.color = isError ? "#d94b4b" : "var(--muted)";
}

function setAuthMode(mode) {
    authMode = mode;
    $("loginTab").classList.toggle("active", mode === "login");
    $("signupTab").classList.toggle("active", mode === "signup");
    $("authSubmit").textContent =
        mode === "login" ? "Login" : "Create account";
    $("authPassword").autocomplete =
        mode === "login" ? "current-password" : "new-password";
    setAuthMessage("");
}

$("loginTab").addEventListener("click", () => setAuthMode("login"));
$("signupTab").addEventListener("click", () => setAuthMode("signup"));

$("authForm").addEventListener("submit", async (event) => {
    event.preventDefault();

    const email = $("authEmail").value.trim();
    const password = $("authPassword").value;

    $("authSubmit").disabled = true;
    $("authSubmit").textContent = "Please wait...";
    setAuthMessage("");

    try {
        if (authMode === "signup") {
            const { data, error } = await client.auth.signUp({
                email,
                password
            });

            if (error) throw error;

            if (data.session) {
                await openApp(data.session.user);
            } else {
                setAuthMessage(
                    "Account created! Check your email for a confirmation link, then return here and log in."
                );
            }
        } else {
            const { data, error } = await client.auth.signInWithPassword({
                email,
                password
            });

            if (error) throw error;
            await openApp(data.user);
        }
    } catch (error) {
        setAuthMessage(error.message || "Something went wrong.", true);
    } finally {
        $("authSubmit").disabled = false;
        $("authSubmit").textContent =
            authMode === "login" ? "Login" : "Create account";
    }
});

async function openApp(user) {
    currentUser = user;
    $("authScreen").classList.add("hidden");
    $("app").classList.remove("hidden");
    $("userEmail").textContent = user.email || "My account";

    setCloudStatus("● Connecting...");

    try {
        await loadData();
        setCloudStatus("● Connected");
        renderPage();
    } catch (error) {
        setCloudStatus("● Sync error", true);
        showToast("Couldn't load your cloud data.");
        console.error(error);
    }
}

async function loadData() {
    const { data, error } = await client
        .from("studyhub_data")
        .select("data")
        .eq("user_id", currentUser.id)
        .maybeSingle();

    if (error) throw error;

    if (data && data.data) {
        store = {
            ...store,
            ...data.data
        };
    } else {
        await saveData();
    }
}

async function saveData() {
    if (!currentUser) return;

    setCloudStatus("● Saving...");

    const { error } = await client
        .from("studyhub_data")
        .upsert({
            user_id: currentUser.id,
            data: store,
            updated_at: new Date().toISOString()
        }, {
            onConflict: "user_id"
        });

    if (error) {
        setCloudStatus("● Save failed", true);
        console.error(error);
        showToast("Cloud save failed. Please check your connection.");
        throw error;
    }

    setCloudStatus("● Saved");
}

$("logoutBtn").addEventListener("click", async () => {
    const { error } = await client.auth.signOut();
    if (error) {
        showToast(error.message);
        return;
    }

    currentUser = null;
    $("app").classList.add("hidden");
    $("authScreen").classList.remove("hidden");
    $("authForm").reset();
    setAuthMessage("You have logged out.");
});

client.auth.onAuthStateChange(async (event, session) => {
    if (event === "SIGNED_IN" && session?.user && !currentUser) {
        await openApp(session.user);
    }

    if (event === "SIGNED_OUT") {
        currentUser = null;
        $("app").classList.add("hidden");
        $("authScreen").classList.remove("hidden");
    }
});

/* NAVIGATION */

function navigate(page) {
    if (!pageNames[page]) return;

    currentPage = page;

    document.querySelectorAll(".nav-item[data-page]").forEach(button => {
        button.classList.toggle("active", button.dataset.page === page);
    });

    $("pageTitle").textContent = pageNames[page];

    $("sidebar").classList.remove("open");
    $("sidebarOverlay").classList.remove("show");

    renderPage();
}

document.querySelectorAll(".nav-item[data-page]").forEach(button => {
    button.addEventListener("click", () => navigate(button.dataset.page));
});

$("menuBtn").addEventListener("click", () => {
    $("sidebar").classList.add("open");
    $("sidebarOverlay").classList.add("show");
});

$("closeSidebar").addEventListener("click", closeSidebar);
$("sidebarOverlay").addEventListener("click", closeSidebar);

function closeSidebar() {
    $("sidebar").classList.remove("open");
    $("sidebarOverlay").classList.remove("show");
}

/* THEME */

function setTheme(theme) {
    document.body.classList.toggle("dark", theme === "dark");
    localStorage.setItem("studyhub-theme", theme);
}

$("themeBtn").addEventListener("click", () => {
    setTheme(document.body.classList.contains("dark") ? "light" : "dark");
});

setTheme(localStorage.getItem("studyhub-theme") || "light");

/* DASHBOARD */

function renderDashboard() {
    const pending = store.homework.filter(item => !item.completed);
    const upcoming = store.exams.filter(item => item.date >= today())
        .sort((a, b) => (a.date || "").localeCompare(b.date || ""));
    const todaysTasks = store.tasks.filter(item =>
        item.date === today() && !item.completed
    );

    const average = store.grades.length
        ? store.grades.reduce((sum, item) =>
            sum + (Number(item.score) / (Number(item.outOf) || 100)) * 100, 0
          ) / store.grades.length
        : null;

    $("pageContent").innerHTML = `
        <section class="welcome-card">
            <h2>Welcome back!</h2>
            <p>Let's make today productive. Here's what's happening with your studies.</p>
        </section>

        <section class="stats-grid">
            <div class="stat-card">
                <span class="stat-label">Pending homework</span>
                <h2>${pending.length}</h2>
                <p>Assignments to complete</p>
            </div>
            <div class="stat-card">
                <span class="stat-label">Upcoming exams</span>
                <h2>${upcoming.length}</h2>
                <p>Exams scheduled ahead</p>
            </div>
            <div class="stat-card">
                <span class="stat-label">Today's tasks</span>
                <h2>${todaysTasks.length}</h2>
                <p>Tasks planned for today</p>
            </div>
            <div class="stat-card">
                <span class="stat-label">Grade average</span>
                <h2>${average === null ? "—" : average.toFixed(1) + "%"}</h2>
                <p>Across recorded grades</p>
            </div>
        </section>

        <section class="dashboard-columns">
            <div class="content-card">
                <h3>Quick actions</h3>
                <div class="quick-actions">
                    <button data-quick="homework">+ Add homework</button>
                    <button data-quick="exams">+ Add exam</button>
                    <button data-quick="tasks">+ Add task</button>
                    <button data-quick="notes">+ New note</button>
                </div>
            </div>

            <div class="content-card">
                <h3>Upcoming exams</h3>
                ${upcoming.length ? `
                    <div class="items-list">
                        ${upcoming.slice(0, 4).map(item => `
                            <div class="item-card">
                                <div class="item-main">
                                    <h3>${escapeHTML(item.title)}</h3>
                                    <p>${escapeHTML(item.subject || "No subject")} · ${formatDate(item.date)}</p>
                                </div>
                            </div>
                        `).join("")}
                    </div>
                ` : `<div class="empty-state">No upcoming exams yet.</div>`}
            </div>
        </section>

        <section class="content-card" style="margin-top:17px">
            <h3>Pending homework</h3>
            ${pending.length ? `
                <div class="items-list">
                    ${pending.slice(0, 5).map(item => `
                        <div class="item-card">
                            <div class="item-main">
                                <h3>${escapeHTML(item.title)}</h3>
                                <p>${escapeHTML(item.subject || "No subject")} · Due ${formatDate(item.dueDate)}</p>
                            </div>
                            <span class="pill">${escapeHTML(item.priority || "Medium")}</span>
                        </div>
                    `).join("")}
                </div>
            ` : `<div class="empty-state">You're all caught up with homework!</div>`}
        </section>
    `;

    document.querySelectorAll("[data-quick]").forEach(button => {
        button.addEventListener("click", () => openModal(button.dataset.quick));
    });
}

/* TIMETABLE */

function renderTimetable() {
    const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"];

    $("pageContent").innerHTML = `
        <div class="page-heading">
            <div>
                <h1>School timetable</h1>
                <p>Your weekly school schedule.</p>
            </div>
        </div>
        <div class="content-card">
            <h3>Weekly timetable</h3>
            <p class="muted">Your school days are Sunday to Thursday. We'll add your actual lessons and times in a future timetable editor.</p>
            <div class="items-list" style="margin-top:18px">
                ${days.map(day => `
                    <div class="item-card">
                        <div class="item-main">
                            <h3>${day}</h3>
                            <p>No lessons added yet.</p>
                        </div>
                    </div>
                `).join("")}
            </div>
        </div>
    `;
}

/* DATA PAGES */

function itemDescription(type, item) {
    if (type === "homework") {
        return `${escapeHTML(item.subject || "No subject")} · Due ${formatDate(item.dueDate)}`;
    }

    if (type === "exams") {
        return `${escapeHTML(item.subject || "No subject")} · ${formatDate(item.date)}`;
    }

    if (type === "tasks") {
        return `${escapeHTML(item.category || "Other")} · ${formatDate(item.date)}`;
    }

    if (type === "notes") {
        return escapeHTML(item.content || "").slice(0, 150);
    }

    if (type === "subjects") {
        return escapeHTML(item.description || "Your subject folder");
    }

    if (type === "grades") {
        return `${escapeHTML(item.subject || "No subject")} · ${item.score}/${item.outOf || 100} · ${formatDate(item.date)}`;
    }

    return "";
}

function renderDataPage(type) {
    const definition = definitions[type];
    const items = store[type] || [];

    const visibleItems = type === "homework"
        ? items.filter(item => !item.completed)
        : type === "tasks"
            ? items.filter(item => !item.completed)
            : items;

    const archivedItems = type === "homework" || type === "tasks"
        ? items.filter(item => item.completed)
        : [];

    $("pageContent").innerHTML = `
        <div class="page-heading">
            <div>
                <h1>${definition.title}</h1>
                <p>Manage and organize your ${definition.title.toLowerCase()}.</p>
            </div>
            <button class="primary-btn" id="addItemBtn">+ Add ${definition.singular}</button>
        </div>

        <div class="items-list">
            ${visibleItems.length ? visibleItems.map(item => `
                <article class="item-card">
                    <div class="item-main">
                        <h3>${escapeHTML(item.title)}</h3>
                        <p>${itemDescription(type, item)}</p>
                        ${type === "homework" ? `<span class="pill">${escapeHTML(item.priority || "Medium")} priority</span>` : ""}
                    </div>
                    <div class="item-actions">
                        ${type === "homework" || type === "tasks" ? `
                            <button class="small-action" data-complete="${item.id}" title="Complete">✓</button>
                        ` : ""}
                        <button class="small-action" data-edit="${item.id}">Edit</button>
                        <button class="small-action delete" data-delete="${item.id}">Delete</button>
                    </div>
                </article>
            `).join("") : `
                <div class="empty-state">Nothing here yet. Add your first ${definition.singular}!</div>
            `}
        </div>

        ${archivedItems.length ? `
            <section class="content-card" style="margin-top:25px">
                <h3>Completed / Archived</h3>
                <div class="items-list">
                    ${archivedItems.map(item => `
                        <div class="item-card">
                            <div class="item-main">
                                <h3>${escapeHTML(item.title)}</h3>
                                <p>${itemDescription(type, item)}</p>
                            </div>
                            <button class="small-action delete" data-delete="${item.id}">Delete</button>
                        </div>
                    `).join("")}
                </div>
            </section>
        ` : ""}
    `;

    $("addItemBtn").addEventListener("click", () => openModal(type));

    document.querySelectorAll("[data-delete]").forEach(button => {
        button.addEventListener("click", () => deleteItem(type, button.dataset.delete));
    });

    document.querySelectorAll("[data-edit]").forEach(button => {
        button.addEventListener("click", () => {
            const item = store[type].find(entry => entry.id === button.dataset.edit);
            if (item) openModal(type, item);
        });
    });

    document.querySelectorAll("[data-complete]").forEach(button => {
        button.addEventListener("click", () => completeItem(type, button.dataset.complete));
    });
}

/* GRADES */

function renderGrades() {
    const items = store.grades;
    const average = items.length
        ? items.reduce((sum, item) =>
            sum + (Number(item.score) / (Number(item.outOf) || 100)) * 100, 0
          ) / items.length
        : null;

    renderDataPage("grades");

    const heading = $("pageContent").querySelector(".page-heading");
    const summary = document.createElement("div");
    summary.className = "content-card";
    summary.style.marginBottom = "18px";
    summary.innerHTML = `
        <span class="stat-label">Overall grade average</span>
        <h2 style="font-size:30px;margin-top:10px">
            ${average === null ? "—" : average.toFixed(1) + "%"}
        </h2>
        <p class="muted" style="font-size:12px;margin-top:5px">
            Calculated from all your saved grades, treating each assessment equally.
        </p>
    `;
    heading.after(summary);
}

/* MODAL FOR ADDING AND EDITING */

function openModal(type, item = null) {
    const definition = definitions[type];
    if (!definition) return;

    editingItem = item
        ? { type, id: item.id }
        : { type, id: null };

    $("modalTitle").textContent =
        `${item ? "Edit" : "Add"} ${definition.singular}`;

    $("modalFields").innerHTML = definition.fields.map(field => {
        const value = item?.[field.name] ?? field.defaultValue ?? "";
        const required = field.required ? "required" : "";

        if (field.type === "textarea") {
            return `
                <div class="modal-field">
                    <label>${field.label}</label>
                    <textarea name="${field.name}" ${required}>${escapeHTML(value)}</textarea>
                </div>
            `;
        }

        if (field.type === "select") {
            return `
                <div class="modal-field">
                    <label>${field.label}</label>
                    <select name="${field.name}">
                        ${field.options.map(option => `
                            <option value="${option}" ${value === option ? "selected" : ""}>${option}</option>
                        `).join("")}
                    </select>
                </div>
            `;
        }

        return `
            <div class="modal-field">
                <label>${field.label}</label>
                <input
                    name="${field.name}"
                    type="${field.type || "text"}"
                    value="${escapeHTML(value)}"
                    ${field.type === "number" ? 'min="0"' : ""}
                    ${required}
                >
            </div>
        `;
    }).join("");

    $("modalBackdrop").classList.remove("hidden");
}

function closeModal() {
    $("modalBackdrop").classList.add("hidden");
    $("itemForm").reset();
    editingItem = null;
}

$("modalClose").addEventListener("click", closeModal);
$("modalCancel").addEventListener("click", closeModal);

$("modalBackdrop").addEventListener("click", event => {
    if (event.target === $("modalBackdrop")) closeModal();
});

$("itemForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (!editingItem) return;

    const type = editingItem.type;
    const formData = new FormData(event.target);
    const itemData = Object.fromEntries(formData.entries());

    if (type === "grades") {
        itemData.score = Number(itemData.score);
        itemData.outOf = Number(itemData.outOf) || 100;

        if (itemData.score > itemData.outOf) {
            showToast("The grade cannot be higher than the maximum.");
            return;
        }
    }

    if (editingItem.id) {
        const index = store[type].findIndex(item => item.id === editingItem.id);
        if (index !== -1) {
            store[type][index] = {
                ...store[type][index],
                ...itemData
            };
        }
    } else {
        store[type].push({
            id: crypto.randomUUID(),
            ...itemData,
            completed: false,
            createdAt: new Date().toISOString()
        });
    }

    closeModal();

    try {
        await saveData();
        renderPage();
        showToast("Saved successfully!");
    } catch (error) {
        showToast("Could not save to the cloud.");
    }
});

/* COMPLETE / DELETE */

async function deleteItem(type, id) {
    if (!confirm("Delete this item?")) return;

    store[type] = store[type].filter(item => item.id !== id);

    try {
        await saveData();
        renderPage();
        showToast("Item deleted.");
    } catch (error) {
        showToast("Could not save the change.");
    }
}

async function completeItem(type, id) {
    const item = store[type].find(entry => entry.id === id);
    if (!item) return;

    item.completed = true;

    try {
        await saveData();
        renderPage();
        showToast("Moved to completed!");
    } catch (error) {
        showToast("Could not save the change.");
    }
}

/* SETTINGS */

function renderSettings() {
    $("pageContent").innerHTML = `
        <div class="page-heading">
            <div>
                <h1>Settings</h1>
                <p>Manage your StudyHub preferences.</p>
            </div>
        </div>

        <div class="content-card">
            <div class="settings-row">
                <div>
                    <strong>Appearance</strong>
                    <p>Switch between light and dark themes.</p>
                </div>
                <button class="secondary-btn" id="settingsThemeBtn">Change theme</button>
            </div>

            <div class="settings-row">
                <div>
                    <strong>Browser notifications</strong>
                    <p>Allow StudyHub to request notification permission.</p>
                </div>
                <button class="secondary-btn" id="notificationBtn">Enable</button>
            </div>

            <div class="settings-row">
                <div>
                    <strong>Account</strong>
                    <p>${escapeHTML(currentUser?.email || "")}</p>
                </div>
                <button class="secondary-btn" id="settingsLogoutBtn">Log out</button>
            </div>

            <div class="settings-row">
                <div>
                    <strong>Cloud storage</strong>
                    <p>Your information is stored in your private Supabase account.</p>
                </div>
                <span class="cloud-status">Connected</span>
            </div>
        </div>
    `;

    $("settingsThemeBtn").addEventListener("click", () => {
        setTheme(document.body.classList.contains("dark") ? "light" : "dark");
    });

    $("notificationBtn").addEventListener("click", async () => {
        if (!("Notification" in window)) {
            showToast("Notifications are not supported in this browser.");
            return;
        }

        const permission = await Notification.requestPermission();
        showToast(
            permission === "granted"
                ? "Notifications enabled."
                : "Notification permission was not granted."
        );
    });

    $("settingsLogoutBtn").addEventListener("click", () => $("logoutBtn").click());
}

/* RENDER PAGE */

function renderPage() {
    if (!currentUser) return;

    if (currentPage === "dashboard") {
        renderDashboard();
    } else if (currentPage === "timetable") {
        renderTimetable();
    } else if (currentPage === "settings") {
        renderSettings();
    } else if (currentPage === "grades") {
        renderGrades();
    } else if (definitions[currentPage]) {
        renderDataPage(currentPage);
    }
}

/* INITIAL SESSION */

async function start() {
    if (!window.STUDYHUB_CONFIG?.url ||
        window.STUDYHUB_CONFIG.url.includes("PASTE_") ||
        !window.STUDYHUB_CONFIG?.publishableKey ||
        window.STUDYHUB_CONFIG.publishableKey.includes("PASTE_")) {
        setAuthMessage("Add your Supabase URL and publishable key to config.js first.", true);
        return;
    }

    const { data, error } = await client.auth.getSession();

    if (error) {
        setAuthMessage("Couldn't connect to your account service.", true);
        console.error(error);
        return;
    }

    if (data.session) {
        await openApp(data.session.user);
    }
}

start();
