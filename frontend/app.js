// Ticket desk frontend: plain JavaScript, no build step, so it can be
// served from anywhere (a local folder, S3 + CloudFront, nginx, a container).
(() => {
  "use strict";

  const API = (window.APP_CONFIG && window.APP_CONFIG.API_BASE_URL || "").replace(/\/$/, "");
  const TOKEN_KEY = "ticketdesk.token";

  const STATUSES = [
    ["open", "Open"],
    ["in_progress", "In progress"],
    ["resolved", "Resolved"],
    ["closed", "Closed"],
    ["", "All"],
  ];
  const STATUS_LABEL = Object.fromEntries(STATUSES.filter(([k]) => k));
  const PRIORITY_LABEL = { low: "Low", medium: "Medium", high: "High", urgent: "Urgent" };

  const state = {
    token: null, // Learning note: localStorage tokens are readable by any script on the page (XSS risk).
    user: null,
    users: [],
    tickets: [],
    stats: {},
    selectedId: null,
    filters: { status: "open", priority: "", q: "", mine: false },
  };

  const $ = (sel) => document.querySelector(sel);

  // Build DOM safely: all user content goes through textContent, never innerHTML.
  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat()) {
      if (c == null || c === false) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  const ticketNo = (id) => "#" + String(id).padStart(4, "0");

  function timeAgo(iso) {
    const d = new Date(iso.endsWith("Z") || iso.includes("+") ? iso : iso + "Z");
    const s = Math.round((Date.now() - d.getTime()) / 1000);
    if (s < 60) return "just now";
    const m = Math.round(s / 60);
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    if (h < 24) return `${h} h ago`;
    const days = Math.round(h / 24);
    if (days < 30) return `${days} d ago`;
    return d.toLocaleDateString();
  }

  let toastTimer;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 2500);
  }

  // ---- API ----
  async function api(path, { method = "GET", body } = {}) {
    const headers = { "Content-Type": "application/json" };
    if (state.token) headers.Authorization = `Bearer ${state.token}`;
    let res;
    try {
      res = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    } catch {
      throw new Error(`Can't reach the API at ${API}. Check that the backend is running and CORS allows this origin.`);
    }
    if (res.status === 401 && state.token) {
      signOut();
      throw new Error("Your session expired. Sign in again.");
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      let detail = data.detail;
      if (Array.isArray(detail)) detail = detail.map((d) => `${d.loc?.slice(-1)[0]}: ${d.msg}`).join("; ");
      throw new Error(detail || `Request failed (${res.status})`);
    }
    return data;
  }

  // ---- Auth ----
  let authMode = "login";
  function setAuthMode(mode) {
    authMode = mode;
    $("#tab-login").setAttribute("aria-selected", mode === "login");
    $("#tab-register").setAttribute("aria-selected", mode === "register");
    $("#name-field").hidden = mode !== "register";
    $("#auth-submit").textContent = mode === "login" ? "Sign in" : "Create account";
    $("#auth-form").password.autocomplete = mode === "login" ? "current-password" : "new-password";
    $("#auth-error").textContent = "";
  }

  async function onAuthSubmit(e) {
    e.preventDefault();
    const f = e.target;
    const btn = $("#auth-submit");
    $("#auth-error").textContent = "";
    const body = { email: f.email.value.trim(), password: f.password.value };
    if (authMode === "register") body.full_name = f.full_name.value.trim();
    if (authMode === "register" && !body.full_name) return ($("#auth-error").textContent = "Enter your name.");
    if (body.password.length < 8) return ($("#auth-error").textContent = "Password needs at least 8 characters.");
    btn.disabled = true;
    try {
      const data = await api(`/api/auth/${authMode === "login" ? "login" : "register"}`, { method: "POST", body });
      state.token = data.access_token;
      state.user = data.user;
      localStorage.setItem(TOKEN_KEY, state.token);
      f.reset();
      await enterApp();
    } catch (err) {
      $("#auth-error").textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  }

  function signOut() {
    state.token = null;
    state.user = null;
    state.selectedId = null;
    localStorage.removeItem(TOKEN_KEY);
    $("#app-view").hidden = true;
    $("#auth-view").hidden = false;
  }

  async function enterApp() {
    $("#auth-view").hidden = true;
    $("#app-view").hidden = false;
    $("#whoami").textContent = state.user.full_name;
    state.users = await api("/api/users");
    await refresh();
  }

  // ---- Data ----
  async function refresh() {
    const p = new URLSearchParams();
    const { status, priority, q, mine } = state.filters;
    if (status) p.set("status", status);
    if (priority) p.set("priority", priority);
    if (q) p.set("q", q);
    if (mine) p.set("mine", "true");
    try {
      const [tickets, stats] = await Promise.all([api(`/api/tickets?${p}`), api("/api/tickets/stats")]);
      state.tickets = tickets;
      state.stats = stats;
      renderTabs();
      renderList();
      // The detail pane is updated explicitly by whoever changed it, so a list
      // refresh never wipes a comment someone is in the middle of typing.
      if (!state.selectedId) renderDetailEmpty();
    } catch (err) {
      toast(err.message);
    }
  }

  // ---- Rendering ----
  function renderTabs() {
    const total = Object.values(state.stats).reduce((a, b) => a + b, 0);
    const nav = $("#status-tabs");
    nav.replaceChildren(
      ...STATUSES.map(([key, label]) =>
        el("button", {
          type: "button",
          "aria-current": state.filters.status === key ? "true" : "false",
          onclick: () => { state.filters.status = key; refresh(); },
        }, label, el("span", { class: "count", text: key ? state.stats[key] ?? 0 : total }))
      )
    );
  }

  function renderList() {
    const list = $("#ticket-list");
    if (!state.tickets.length) {
      const filtered = state.filters.q || state.filters.priority || state.filters.mine;
      list.replaceChildren(
        el("li", { class: "empty" },
          el("p", { text: filtered ? "No tickets match these filters." : "No tickets here yet." }),
          !filtered && el("button", { class: "btn primary", type: "button", onclick: openNewDialog }, "Open a ticket"))
      );
      return;
    }
    list.replaceChildren(
      ...state.tickets.map((t) =>
        el("li", {},
          el("button", {
            type: "button",
            class: "stub",
            "data-priority": t.priority,
            "aria-current": t.id === state.selectedId ? "true" : "false",
            onclick: () => loadDetail(t.id),
          },
            el("span", { class: "stub-num" }, ticketNo(t.id), el("small", { text: PRIORITY_LABEL[t.priority] })),
            el("span", { class: "stub-body" },
              el("div", { class: "stub-title", text: t.title }),
              el("div", { class: "stub-meta" },
                el("span", { class: `badge s-${t.status}`, text: STATUS_LABEL[t.status] }),
                el("span", { text: t.assignee ? t.assignee.full_name : "Unassigned" }),
                el("span", { text: timeAgo(t.updated_at) })
              )
            )
          )
        )
      )
    );
  }

  function renderDetailEmpty() {
    $(".workspace").classList.remove("showing-detail");
    $("#detail").replaceChildren(el("p", { class: "empty", text: "Select a ticket to see its details." }));
  }

  function selectField(label, value, options, onchange) {
    return el("label", {}, label,
      el("select", { onchange: (e) => onchange(e.target.value) },
        options.map(([v, text]) => el("option", { value: v, selected: String(v) === String(value) }, text))
      )
    );
  }

  async function loadDetail(id, { quiet = false } = {}) {
    state.selectedId = id;
    renderList();
    try {
      const t = await api(`/api/tickets/${id}`);
      renderDetail(t);
    } catch (err) {
      state.selectedId = null;
      renderDetailEmpty();
      if (!quiet) toast(err.message);
    }
  }

  async function patchTicket(id, change, msg) {
    try {
      const t = await api(`/api/tickets/${id}`, { method: "PATCH", body: change });
      renderDetail(t);
      toast(msg);
      await refresh();
    } catch (err) {
      toast(err.message);
    }
  }

  function renderDetail(t) {
    $(".workspace").classList.add("showing-detail");
    const assigneeOptions = [["", "Unassigned"], ...state.users.map((u) => [u.id, u.full_name])];

    const commentBox = el("textarea", { rows: 3, maxlength: 5000, placeholder: "Add an update or ask a question", "aria-label": "Comment" });
    const commentForm = el("form", {
      class: "comment-form",
      onsubmit: async (e) => {
        e.preventDefault();
        const body = commentBox.value.trim();
        if (!body) return;
        try {
          await api(`/api/tickets/${t.id}/comments`, { method: "POST", body: { body } });
          toast("Comment added");
          await loadDetail(t.id, { quiet: true });
          await refresh();
        } catch (err) {
          toast(err.message);
        }
      },
    }, commentBox, el("button", { class: "btn primary", type: "submit" }, "Add comment"));

    const canDelete = state.user && t.created_by.id === state.user.id;

    $("#detail").replaceChildren(
      el("div", { class: "detail-head" },
        el("button", { class: "btn ghost back", type: "button", onclick: () => { state.selectedId = null; renderList(); renderDetailEmpty(); } }, "Back to list"),
        el("span", { class: "num", text: ticketNo(t.id) }),
        el("h2", { text: t.title }),
        el("span", { class: "byline", text: `Opened by ${t.created_by.full_name}, ${timeAgo(t.created_at)}` })
      ),
      el("div", { class: "detail-controls" },
        selectField("Status", t.status, Object.entries(STATUS_LABEL), (v) => patchTicket(t.id, { status: v }, "Status updated")),
        selectField("Priority", t.priority, Object.entries(PRIORITY_LABEL), (v) => patchTicket(t.id, { priority: v }, "Priority updated")),
        selectField("Assignee", t.assignee ? t.assignee.id : "", assigneeOptions,
          (v) => patchTicket(t.id, { assignee_id: v ? Number(v) : null }, "Assignee updated"))
      ),
      el("p", { class: "description", text: t.description }),
      el("section", { class: "comments" },
        el("h3", { text: t.comments.length ? `Comments (${t.comments.length})` : "Comments" }),
        t.comments.map((c) =>
          el("div", { class: "comment" },
            el("span", { class: "who", text: c.author.full_name }),
            el("span", { class: "when", text: timeAgo(c.created_at) }),
            el("p", { text: c.body })
          )
        ),
        commentForm
      ),
      canDelete && el("div", { class: "detail-footer" },
        el("button", {
          class: "btn danger", type: "button",
          onclick: async () => {
            if (!confirm(`Delete ticket ${ticketNo(t.id)}? This can't be undone.`)) return;
            try {
              await api(`/api/tickets/${t.id}`, { method: "DELETE" });
              state.selectedId = null;
              toast("Ticket deleted");
              await refresh();
            } catch (err) {
              toast(err.message);
            }
          },
        }, "Delete ticket")
      )
    );
  }

  // ---- New ticket ----
  function openNewDialog() {
    const sel = $("#new-assignee");
    sel.replaceChildren(
      el("option", { value: "" }, "Unassigned"),
      ...state.users.map((u) => el("option", { value: u.id }, u.full_name))
    );
    $("#new-error").textContent = "";
    $("#new-form").reset();
    $("#new-dialog").showModal();
  }

  async function onNewSubmit(e) {
    e.preventDefault();
    const f = e.target;
    const title = f.title.value.trim();
    if (title.length < 3) return ($("#new-error").textContent = "Give the ticket a title of at least 3 characters.");
    try {
      const t = await api("/api/tickets", {
        method: "POST",
        body: {
          title,
          description: f.description.value,
          priority: f.priority.value,
          assignee_id: f.assignee_id.value ? Number(f.assignee_id.value) : null,
        },
      });
      $("#new-dialog").close();
      toast(`Ticket ${ticketNo(t.id)} opened`);
      state.filters.status = "open";
      state.selectedId = t.id;
      renderDetail(t);
      await refresh();
    } catch (err) {
      $("#new-error").textContent = err.message;
    }
  }

  // ---- Wiring ----
  function debounce(fn, ms) {
    let t;
    return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  }

  $("#tab-login").addEventListener("click", () => setAuthMode("login"));
  $("#tab-register").addEventListener("click", () => setAuthMode("register"));
  $("#auth-form").addEventListener("submit", onAuthSubmit);
  $("#logout").addEventListener("click", signOut);
  $("#new-ticket").addEventListener("click", openNewDialog);
  $("#new-cancel").addEventListener("click", () => $("#new-dialog").close());
  $("#new-form").addEventListener("submit", onNewSubmit);
  $("#search").addEventListener("input", debounce((e) => { state.filters.q = e.target.value.trim(); refresh(); }, 250));
  $("#priority-filter").addEventListener("change", (e) => { state.filters.priority = e.target.value; refresh(); });
  $("#mine").addEventListener("change", (e) => { state.filters.mine = e.target.checked; refresh(); });

  // ---- Boot ----
  (async function boot() {
    const saved = localStorage.getItem(TOKEN_KEY);
    if (saved) {
      state.token = saved;
      try {
        state.user = await api("/api/auth/me");
        await enterApp();
        return;
      } catch {
        signOut();
      }
    }
    $("#auth-view").hidden = false;
  })();
})();
