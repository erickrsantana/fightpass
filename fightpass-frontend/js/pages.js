(function () {
  const api = window.FightPassApi;

  function $(selector) {
    return document.querySelector(selector);
  }

  function $all(selector) {
    return Array.from(document.querySelectorAll(selector));
  }

  function html(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function setMessage(target, message, type = "info", details = null) {
    const element = typeof target === "string" ? $(target) : target;
    if (!element) return;
    const detailText = Array.isArray(details)
      ? `<ul>${details.map((item) => `<li>${html(item.msg || item.message || JSON.stringify(item))}</li>`).join("")}</ul>`
      : "";
    element.className = `state-message ${type}`;
    element.innerHTML = message ? `${html(message)}${detailText}` : "";
    element.hidden = !message;
  }

  function setText(selector, value) {
    const element = $(selector);
    if (element) element.textContent = value;
  }

  function formData(form) {
    return Object.fromEntries(new FormData(form).entries());
  }

  function clearFieldErrors(form) {
    if (!form) return;
    form.querySelectorAll(".input-error").forEach((item) => item.classList.remove("input-error"));
    form.querySelectorAll("[data-field-error]").forEach((item) => item.remove());
  }

  function applyFieldErrors(form, details) {
    clearFieldErrors(form);
    if (!form || !Array.isArray(details)) return;

    details.forEach((detail) => {
      const fieldName = detail.path || detail.param;
      if (!fieldName) return;
      const field = Array.from(form.elements).find((element) => element.name === fieldName);
      if (!field) return;
      field.classList.add("input-error");
      const message = document.createElement("small");
      message.dataset.fieldError = fieldName;
      message.className = "field-error";
      message.textContent = detail.msg || detail.message || "Verifique este campo.";
      field.insertAdjacentElement("afterend", message);
    });
  }

  function setupPasswordToggle(inputSelector, toggleSelector) {
    const input = $(inputSelector);
    const toggle = $(toggleSelector);
    if (!input || !toggle) return;
    toggle.addEventListener("change", () => {
      input.type = toggle.checked ? "text" : "password";
    });
  }

  function daysUntil(value) {
    if (!value) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    // Usa so a data (AAAA-MM-DD) como dia do calendario local, sem deslocar pelo fuso.
    const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
    const target = match
      ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
      : new Date(value);
    if (Number.isNaN(target.getTime())) return null;
    target.setHours(0, 0, 0, 0);
    return Math.round((target.getTime() - today.getTime()) / 86400000);
  }

  function isTomorrow(value) {
    return daysUntil(value) === 1;
  }

  function initials(value) {
    return String(value || "FP")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0] || "")
      .join("")
      .toUpperCase();
  }

  function formatCurrency(cents) {
    return (Number(cents || 0) / 100).toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL"
    });
  }

  function nextDateForDay(dayOfWeek) {
    const date = new Date();
    const target = Number(dayOfWeek);
    const distance = (target - date.getDay() + 7) % 7;
    date.setDate(date.getDate() + distance);
    return date.toISOString().slice(0, 10);
  }

  function renderFlash() {
    const flash = api.consumeFlash();
    if (flash) setMessage("[data-flash]", flash.message, flash.type);
  }

  function currentInstitutionOrStop(user, messageTarget) {
    const institutionId = api.firstInstitutionId(user);
    if (!institutionId) {
      setMessage(messageTarget, "Este usuário não está vinculado a uma instituiçao ativa.", "error");
      return null;
    }
    return institutionId;
  }

  async function initLogin() {
    api.redirectIfAuthenticated();
    renderFlash();
    const form = $("#login-form");
    setupPasswordToggle("#login-password", "#show-login-password");
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearFieldErrors(form);
      setMessage("#login-message", "Autenticando...", "loading");
      const data = formData(form);
      try {
        const captchaToken = await window.FightPassCaptcha.tokenFor(form);
        const response = await api.login(data.email, data.password, captchaToken);
        if (response.data.requiresEmailVerification) {
          // 2o fator: o acesso so e liberado depois do codigo enviado ao e-mail.
          sessionStorage.setItem("fightpass.pendingEmail", response.data.email || data.email);
          window.location.href = "verificar-email.html";
          return;
        }
        api.saveSession(response.data);
        if (response.data.user.role === "institution_admin") {
          window.location.href = "planos.html";
        } else {
          api.redirectByRole(response.data.user);
        }
      } catch (error) {
        if (error.details && error.details.code === "EMAIL_NOT_VERIFIED") {
          sessionStorage.setItem("fightpass.pendingEmail", error.details.email || data.email);
          window.location.href = "verificar-email.html";
          return;
        }
        window.FightPassCaptcha.reset(form);
        applyFieldErrors(form, error.details);
        setMessage("#login-message", error.message, "error", error.details);
      }
    });
  }

  function goToEmailVerification(email) {
    try { sessionStorage.setItem("fightpass.pendingEmail", email); } catch (e) { /* ignore */ }
    window.location.href = "verificar-email.html";
  }

  async function initVerificarEmail() {
    api.redirectIfAuthenticated();
    const form = $("#verify-form");
    let email = "";
    try { email = sessionStorage.getItem("fightpass.pendingEmail") || ""; } catch (e) { /* ignore */ }
    if (!email) { window.location.href = "login.html"; return; }
    setText("#verify-email", email);
    const resend = $("#resend-code");
    let wait = 0;
    let timer = null;

    function tick() {
      resend.disabled = wait > 0;
      resend.textContent = wait > 0 ? `Reenviar código em ${wait}s` : "Reenviar código";
      if (wait > 0) { wait -= 1; timer = setTimeout(tick, 1000); }
    }
    wait = 60; tick();

    resend.addEventListener("click", async () => {
      clearTimeout(timer);
      wait = 60; tick();
      try {
        const r = await api.resendVerification(email);
        setMessage("#verify-message", r.message, "success");
      } catch (error) {
        setMessage("#verify-message", error.message, "error");
      }
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const code = String(new FormData(form).get("code") || "").replace(/\D/g, "");
      setMessage("#verify-message", "Conferindo código...", "loading");
      try {
        const response = await api.verifyEmail(email, code);
        api.saveSession(response.data);
        try { sessionStorage.removeItem("fightpass.pendingEmail"); } catch (e) { /* ignore */ }
        api.setFlash("Acesso confirmado. Bem-vindo ao FightPass!", "success");
        if (response.data.user.role === "institution_admin") window.location.href = "planos.html";
        else api.redirectByRole(response.data.user);
      } catch (error) {
        setMessage("#verify-message", error.message, "error");
      }
    });
  }

  async function initCadastro() {
    api.redirectIfAuthenticated();
    const form = $("#register-form");
    const accountType = $("#account-type");
    const institutionGroup = $("#institution-group");
    const termsAcceptance = window.FightPassTerms.createAcceptance("#register-terms", {
      origin: "cadastro"
    });

    function syncInstitutionField() {
      if (!institutionGroup || !accountType) return;
      institutionGroup.hidden = accountType.value !== "institution_admin";
    }

    if (accountType) accountType.addEventListener("change", syncInstitutionField);
    syncInstitutionField();
    setupPasswordToggle("#register-password", "#show-register-password");
    await termsAcceptance.load();

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearFieldErrors(form);
      if (!termsAcceptance.isAccepted()) {
        setMessage("#register-message", "Aceite os Termos de Uso para finalizar o cadastro.", "error");
        return;
      }

      const birthData = formData(form);
      if ((birthData.accountType || "student") === "student") {
        const birth = new Date(`${birthData.birthDate}T00:00:00`);
        const today = new Date();
        let age = today.getFullYear() - birth.getFullYear();
        const monthDiff = today.getMonth() - birth.getMonth();
        if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) age -= 1;
        if (!birthData.birthDate || Number.isNaN(age) || age < 18) {
          setMessage("#register-message", "O cadastro é permitido apenas para maiores de 18 anos.", "error");
          return;
        }
      }

      setMessage("#register-message", "Criando conta...", "loading");
      const data = formData(form);
      try {
        const captchaToken = await window.FightPassCaptcha.tokenFor(form);
        const response = await api.register({
          captchaToken,
          name: data.name,
          email: data.email,
          password: data.password,
          accountType: data.accountType || "student",
          birthDate: data.birthDate || null,
          document: data.document,
          phone: data.phone || null,
          institutionName: data.institutionName || data.name,
          ...termsAcceptance.payload()
        });
        if (response.data.requiresEmailVerification) { goToEmailVerification(response.data.email); return; }
        api.saveSession(response.data);
        api.setFlash(
          response.data.user.role === "institution_admin"
            ? "Conta criada. Assine o Plano DOJO para disponibilizar aulas."
            : response.data.access ? "Conta criada com teste gratuito de 1 dia." : "Conta criada com sucesso.",
          "success"
        );
        api.redirectByRole(response.data.user);
      } catch (error) {
        applyFieldErrors(form, error.details);
        setMessage("#register-message", error.message, "error", error.details);
      }
    });
  }

  async function initCadastroAcademia() {
    api.redirectIfAuthenticated();
    const form = $("#academy-form");
    const modalityBox = $("#academy-modalities");
    const termsAcceptance = window.FightPassTerms.createAcceptance("#register-terms", {
      origin: "cadastro"
    });
    setupPasswordToggle("#academy-password", "#show-academy-password");
    await termsAcceptance.load();

    const zipInput = $("#academy-zip");
    zipInput.addEventListener("input", () => {
      const digits = zipInput.value.replace(/\D/g, "").slice(0, 8);
      zipInput.value = digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
    });

    try {
      const response = await api.request("/modalities");
      modalityBox.innerHTML = response.data.map((item) => `
        <label class="filter-check">
          <input type="checkbox" value="${html(item.slug)}" data-academy-modality checked>
          <span>${html(item.name)}</span>
        </label>
      `).join("");
    } catch (error) {
      setMessage("#register-message", error.message, "error", error.details);
    }

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearFieldErrors(form);
      if (!termsAcceptance.isAccepted()) {
        setMessage("#register-message", "Aceite os Termos de Uso para finalizar o cadastro.", "error");
        return;
      }
      const modalities = $all("[data-academy-modality]:checked").map((item) => item.value);
      if (!modalities.length) {
        setMessage("#register-message", "Selecione ao menos uma modalidade.", "error");
        return;
      }

      setMessage("#register-message", "Cadastrando academia e localizando no mapa...", "loading");
      const data = formData(form);
      try {
        const captchaToken = await window.FightPassCaptcha.tokenFor(form);
        const response = await api.register({
          captchaToken,
          accountType: "institution_admin",
          name: data.name,
          email: data.email,
          password: data.password,
          document: data.document,
          phone: data.phone || null,
          institutionName: data.institutionName,
          zipCode: data.zipCode,
          number: data.number,
          complement: data.complement || null,
          modalities,
          ...termsAcceptance.payload()
        });
        if (response.data.requiresEmailVerification) { goToEmailVerification(response.data.email); return; }
        api.saveSession(response.data);
        api.setFlash(
          response.data.geocodingStatus === "success"
            ? "Academia cadastrada e localizada no mapa. Assine o Plano DOJO para disponibilizar aulas."
            : "Academia cadastrada, mas a localização no mapa ainda está pendente. Confira o endereço em Gestão.",
          "success"
        );
        window.location.href = "planos.html";
      } catch (error) {
        applyFieldErrors(form, error.details);
        setMessage("#register-message", error.message, "error", error.details);
      }
    });
  }

  async function initRecuperacaoSenha() {
    api.redirectIfAuthenticated();
    const params = new URLSearchParams(window.location.search);
    const token = params.get("token");
    const emailForm = $("#forgot-form");
    const resetForm = $("#reset-form");

    emailForm.hidden = Boolean(token);
    resetForm.hidden = !token;

        const recoverySubtitle = document.querySelector(".recovery-card header p");
    if (recoverySubtitle) {
      recoverySubtitle.textContent = token
        ? "Defina sua nova senha. Ela deve ter no mínimo 8 caracteres."
        : "Informe o e-mail cadastrado para receber o link de redefinição de senha.";
    }

    emailForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      setMessage("#recovery-message", "Enviando solicitação..", "loading");
      try {
        const data = formData(emailForm);
        const captchaToken = await window.FightPassCaptcha.tokenFor(emailForm);
        const response = await api.forgotPassword(data.email, captchaToken);
        api.setFlash(response.message, "success");
        window.location.href = "sucesso-email.html";
      } catch (error) {
        window.FightPassCaptcha.reset(emailForm);
        setMessage("#recovery-message", error.message, "error", error.details);
      }
    });

    resetForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const data = formData(resetForm);
      if (data.password !== data.confirmPassword) {
        setMessage("#recovery-message", "A confirmação deve ser igual a nova senha.", "error");
        return;
      }
      setMessage("#recovery-message", "Redefinindo senha...", "loading");
      try {
        await api.resetPassword(token, data.password);
        api.setFlash("Senha redefinida com sucesso, faça login novamente", "success");
        window.location.href = "login.html";
      } catch (error) {
        setMessage("#recovery-message", error.message, "error", error.details);
      }
    });
  }

  async function initDashboard() {
    const user = await api.requireAuth();
    if (!user) return;
    renderFlash();
    setMessage("#dashboard-message", "Carregando indicadores...", "loading");
    try {
      if (user.role === "student") {
        const [response, accessResponse, bookingsResponse] = await Promise.all([
          api.request("/dashboard/student"),
          api.request("/access/me"),
          api.request("/bookings")
        ]);
        setText("#metric-one-label", "Aulas agendadas");
        setText("#metric-one-value", response.data.weekly_classes ?? 0);
        setText("#metric-two-label", "Presença");
        setText("#metric-two-value", `${response.data.attendance_rate ?? 0}%`);
        setText("#metric-three-label", "Avaliação");
        setText("#metric-three-value", response.data.average_score ?? 0);
        renderAccessSummary(accessResponse.data);
        renderStudentNotifications(bookingsResponse.data, accessResponse.data);
      } else {
        const institutionId = currentInstitutionOrStop(user, "#dashboard-message");
        if (!institutionId) return;
        const response = await api.request(`/dashboard/institution/${institutionId}`);
        setText("#metric-one-label", "Alunos ativos");
        setText("#metric-one-value", response.data.active_students ?? 0);
        setText("#metric-two-label", "Presença média");
        setText("#metric-two-value", `${response.data.attendance_rate ?? 0}%`);
        setText("#metric-three-label", "Risco de evasão");
        setText("#metric-three-value", `${response.data.dropout_risk_rate ?? 0}%`);
      }
      setMessage("#dashboard-message", "", "info");
    } catch (error) {
      setMessage("#dashboard-message", error.message, "error", error.details);
    }
  }

  function renderAccessSummary(accessData) {
    const panel = $("#access-summary");
    if (!panel) return;

    panel.hidden = false;
    if (!accessData || !accessData.hasActiveAccess) {
      panel.innerHTML = `
        <h2 style="font-size: 18px; margin-bottom: 8px;">Acesso FightPass</h2>
        <p style="color:#991B1B;">Seu teste terminou ou você ainda não possui plano ativo.</p>
        <a class="btn-primary" style="display:inline-block; width:auto; margin-top:14px; padding:10px 18px;" href="planos.html">Contratar plano</a>
      `;
      return;
    }

    const access = accessData.access;
    const remaining = access.sessions_total === null
      ? "Ilimitado"
      : `${Math.max(0, access.sessions_total - access.sessions_used)} treino(s)`;
    const remainingDays = daysUntil(access.expires_at);
    const expirationWarning = remainingDays !== null && remainingDays <= 3
      ? `<div class="notice-card warning">Seu plano vence ${remainingDays <= 0 ? "hoje" : `em ${remainingDays} dia(s)`}. Renove ou troque de plano em Planos.</div>`
      : "";
    panel.innerHTML = `
      <h2 style="font-size: 18px; margin-bottom: 8px;">Acesso FightPass</h2>
      <p><strong>${html(access.plan_name)}</strong></p>
      <p style="color:#64748B;">Validade: ${api.formatDate(access.expires_at)} | Treinos restantes: ${remaining}</p>
      ${expirationWarning}
      <a class="btn-secondary" style="display:inline-block; width:auto; margin-top:14px; padding:10px 18px;" href="planos.html">Ver planos</a>
    `;
  }

  function renderStudentNotifications(bookings, accessData) {
    const panel = $("#student-notifications");
    if (!panel) return;

    const notices = [];
    const tomorrowClasses = (bookings || []).filter((item) => item.status !== "cancelled" && isTomorrow(item.booking_date));
    tomorrowClasses.forEach((item) => {
      notices.push(`Amanhã tem ${item.modality_name} em ${item.institution_name} as ${api.timeLabel(item.start_time)}.`);
    });

    if (accessData && accessData.hasActiveAccess) {
      const remaining = daysUntil(accessData.access.expires_at);
      if (remaining !== null && remaining <= 3) {
        notices.push(`Seu plano ${accessData.access.plan_name} vence ${remaining <= 0 ? "hoje" : `em ${remaining} dia(s)`}.`);
      }
    }

    panel.hidden = false;
    panel.innerHTML = notices.length
      ? `<h2 style="font-size:18px; margin-bottom:10px;">Notificações</h2>${notices.map((notice) => `<div class="notice-card">${html(notice)}</div>`).join("")}`
      : `<h2 style="font-size:18px; margin-bottom:10px;">Notificações</h2><div class="empty-state">Nenhum aviso importante para hoje.</div>`;
  }

  async function initMapa() {
    const user = await api.requireAuth();
    if (!user) return;
    if (user.role === "instructor") {
      window.location.href = "modalidades.html";
      return;
    }
    let selectedModalities = [];
    let institutions = [];
    let userCoordinates = null;
    const searchInput = $("#map-search");
    const nearInput = $("#near-address");
    const locateButton = $("#use-location");
    const modalityList = $("#modality-list");
    const institutionList = $("#institution-list");
    const details = $("#institution-details");
    const mapElement = $("#map-view");
    let map = null;
    let markerLayer = null;
    let searchTimer = null;
    const isStudent = user.role === "student";
    const ownInstitutionId = isStudent ? null : api.firstInstitutionId(user);

    function numericCoordinate(value) {
      // Number(null) e Number("") retornam 0, o que jogava o mapa em lat 0 / lng 0 (oceano).
      if (value === null || value === undefined || String(value).trim() === "") return null;
      const coordinate = Number(value);
      return Number.isFinite(coordinate) ? coordinate : null;
    }

    function hasCoordinates(item) {
      const lat = numericCoordinate(item.latitude);
      const lng = numericCoordinate(item.longitude);
      if (lat === null || lng === null) return false;
      if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
      // (0, 0) e um valor de coordenada nao preenchida, nao uma academia real.
      return !(lat === 0 && lng === 0);
    }

    function syncSelectedModalities() {
      selectedModalities = $all("[data-modality-filter]:checked").map((item) => item.value);
    }

    function scheduleLink(item, scheduleId) {
      const params = new URLSearchParams({
        institutionId: item.id,
        scheduleId
      });
      return `agendar.html?${params.toString()}`;
    }

    function debouncedLoadInstitutions() {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(loadInstitutions, 250);
    }

    function initMap() {
      if (!mapElement) return;
      if (!window.L) {
        mapElement.innerHTML = `<div class="empty-state">Mapa indisponível. Verifique a conexão com a biblioteca de mapas.</div>`;
        return;
      }

      map = L.map(mapElement).setView([-23.55052, -46.633308], 12);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap"
      }).addTo(map);
      markerLayer = L.layerGroup().addTo(map);
      // O painel cresce junto com a lista de academias: o mapa recalcula o tamanho para nao ficar cortado.
      if (window.ResizeObserver) new ResizeObserver(() => map.invalidateSize()).observe(mapElement);
    }

    async function loadInstitutionDetails(institutionId) {
      setMessage("#map-message", "Carregando detalhes...", "loading");
      try {
        const response = await api.request(`/institutions/${institutionId}`);
        const item = response.data;
        const address = item.formatted_address
          || [item.street, item.number, item.neighborhood, item.city, item.state, item.zip_code].filter(Boolean).join(", ");
        const isOwn = !isStudent && String(item.id) === String(ownInstitutionId);
        const classes = (isStudent || isOwn) ? (item.classes || []) : [];
        details.innerHTML = `
          <div style="display:flex; gap:14px; align-items:center; margin-bottom:8px;">${window.FightPassLogo ? window.FightPassLogo.html(item, 56) : ""}<h2 style="margin:0;">${html(item.name)}${isOwn ? " (sua academia)" : ""}</h2></div>
          <p>${html(item.description || "Sem descrição cadastrada.")}</p>
          <p><strong>Contato:</strong> ${html(item.email || "-")} ${html(item.phone || "")}</p>
          <p><strong>Endereço:</strong> ${html(address || "Endereço não cadastrado.")}</p>
          <p><strong>Localização:</strong> ${hasCoordinates(item) ? `${html(item.latitude)}, ${html(item.longitude)}` : "Coordenadas pendentes para este CEP."}</p>
          ${item.modalities && item.modalities.length ? `<div class="chip-row">${item.modalities.map((modality) => `<span class="badge-modalidade">${html(modality.name)}</span>`).join("")}</div>` : ""}
          ${(isStudent || isOwn) ? `<h3>Turmas vinculadas</h3>
          ${classes.length ? `<ul class="simple-list">${classes.map((classItem) => `
            <li>
              <strong>${html(classItem.title)}</strong> - ${html(classItem.modality_name)}
              (${api.dayLabel(classItem.day_of_week)} ${api.timeLabel(classItem.start_time)})
              ${isStudent ? `<a href="${scheduleLink(item, classItem.schedule_id)}">Reservar</a>` : ""}
            </li>
          `).join("")}</ul>` : `<div class="empty-state">Nenhuma turma ativa vinculada.</div>`}` : ""}
          ${isStudent ? `<div class="button-row" style="margin-top:18px;">
            <a class="btn-primary" style="width:auto; padding:10px 18px;" href="agendar.html?institutionId=${html(item.id)}">Ver agenda</a>
            <a class="btn-secondary" style="width:auto; padding:10px 18px;" href="checkin.html">Fazer check-in</a>
          </div>` : `<div class="notice-card" style="margin-top:18px;">${isOwn ? "Esta é a sua academia. Gerencie turmas e alunos em Gestão e Modalidades." : "Visualização somente leitura. Gestores não têm acesso às informações internas de outras academias."}</div>`}
        `;

        $all(".result-card").forEach((card) => {
          card.classList.toggle("selected", card.dataset.id === String(institutionId));
        });

        if (map && hasCoordinates(item)) {
          map.setView([numericCoordinate(item.latitude), numericCoordinate(item.longitude)], 16);
        }

        setMessage("#map-message", "", "info");
      } catch (error) {
        setMessage("#map-message", error.message, "error", error.details);
      }
    }

    function renderMarkers() {
      if (!map || !markerLayer) return;
      markerLayer.clearLayers();
      const bounds = [];

      institutions.filter(hasCoordinates).forEach((item) => {
        const lat = numericCoordinate(item.latitude);
        const lng = numericCoordinate(item.longitude);
        bounds.push([lat, lng]);
        L.marker([lat, lng])
          .addTo(markerLayer)
          .bindPopup(`<strong>${html(item.name)}</strong><br>${html(item.formatted_address || [item.street, item.number, item.city, item.state].filter(Boolean).join(", "))}`)
          .on("click", () => loadInstitutionDetails(item.id));
      });

      if (bounds.length) {
        map.fitBounds(bounds, { padding: [30, 30], maxZoom: 15 });
      } else {
        map.setView([-23.55052, -46.633308], 12);
      }
      // Garante que o Leaflet recalcule o tamanho do container depois do layout.
      setTimeout(() => {
        map.invalidateSize();
        if (bounds.length) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 15 });
      }, 0);
    }

    async function loadInstitutions() {
      setMessage("#map-message", "Carregando academias...", "loading");
      const params = new URLSearchParams();
      if (selectedModalities.length) params.set("modalities", selectedModalities.join(","));
      if (searchInput.value) params.set("search", searchInput.value);
      if (nearInput && nearInput.value) params.set("near", nearInput.value);
      if (userCoordinates) {
        params.set("lat", userCoordinates.lat);
        params.set("lng", userCoordinates.lng);
      }
      try {
        const response = await api.request(`/map/search?${params.toString()}`);
        institutions = response.data;
        if (!institutions.length) {
          institutionList.innerHTML = `<div class="empty-state">Nenhuma instituição encontrada para os filtros informados.</div>`;
        } else {
          institutionList.innerHTML = institutions.map((item) => `
            <button class="result-card" data-id="${item.id}">
              <div style="display:flex; gap:12px; align-items:center;">
                ${window.FightPassLogo ? window.FightPassLogo.html(item, 48) : ""}
                <div style="min-width:0;">
                  <strong>${html(item.name)}${!isStudent && String(item.id) === String(ownInstitutionId) ? " (sua academia)" : ""}</strong>
                  <span>${html([item.neighborhood, item.city, item.state].filter(Boolean).join(" - "))}</span>
                  <small>${item.distance_km !== null && item.distance_km !== undefined ? `${html(item.distance_km)} km de você` : hasCoordinates(item) ? "Localização disponível no mapa" : "Coordenadas pendentes para este CEP"}</small>
                </div>
              </div>
            </button>
          `).join("");
        }
        renderMarkers();
        setMessage("#map-message", "", "info");
      } catch (error) {
        setMessage("#map-message", error.message, "error", error.details);
      }
    }

    modalityList.addEventListener("change", (event) => {
      if (!event.target.matches("[data-modality-filter]")) return;
      syncSelectedModalities();
      loadInstitutions();
    });

    modalityList.addEventListener("click", (event) => {
      const clearButton = event.target.closest("[data-clear-modalities]");
      if (!clearButton) return;
      $all("[data-modality-filter]").forEach((item) => {
        item.checked = false;
      });
      syncSelectedModalities();
      loadInstitutions();
    });

    institutionList.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-id]");
      if (!button) return;
      await loadInstitutionDetails(button.dataset.id);
    });

    searchInput.addEventListener("input", debouncedLoadInstitutions);
    if (nearInput) nearInput.addEventListener("input", debouncedLoadInstitutions);
    if (locateButton) {
      locateButton.addEventListener("click", () => {
        if (!navigator.geolocation) {
          setMessage("#map-message", "Seu navegador não disponibilizou localização.", "error");
          return;
        }

        setMessage("#map-message", "Obtendo sua localização...", "loading");
        navigator.geolocation.getCurrentPosition(
          (position) => {
            userCoordinates = {
              lat: position.coords.latitude,
              lng: position.coords.longitude
            };
            loadInstitutions();
          },
          () => setMessage("#map-message", "Não foi possível obter sua localização. Digite um bairro ou endereço.", "error"),
          { enableHighAccuracy: true, timeout: 8000 }
        );
      });
    }

    try {
      initMap();
      const response = await api.request("/modalities");
      modalityList.innerHTML = `
        ${response.data.map((item) => `
          <label class="filter-check">
            <input type="checkbox" value="${html(item.slug)}" data-modality-filter>
            <span>${html(item.name)}</span>
          </label>
        `).join("")}
        <button class="filter-button" type="button" data-clear-modalities>Limpar filtros</button>
      `;
      await loadInstitutions();
    } catch (error) {
      setMessage("#map-message", error.message, "error", error.details);
    }
  }

  async function initAgendar() {
    const user = await api.requireAuth(["student"]);
    if (!user) return;
    const scheduleSelect = $("#class-schedule-id");
    const bookingDate = $("#booking-date");
    const recurring = $("#is-recurring");
    const endDate = $("#end-date");
    const preview = $("#schedule-preview");
    const params = new URLSearchParams(window.location.search);
    const requestedInstitutionId = params.get("institutionId");
    const requestedScheduleId = params.get("scheduleId");
    let schedules = [];

    function dateMatchesSelectedSchedule(value) {
      const selected = schedules.find((item) => String(item.schedule.id) === scheduleSelect.value);
      if (!selected || !value) return true;
      return new Date(`${value}T00:00:00`).getDay() === Number(selected.schedule.day_of_week);
    }

    function syncSelectedSchedule() {
      const selected = schedules.find((item) => String(item.schedule.id) === scheduleSelect.value);
      if (!selected) return;
      const nextAvailableDate = nextDateForDay(selected.schedule.day_of_week);
      bookingDate.min = nextAvailableDate;
      bookingDate.step = 7;
      bookingDate.value = nextAvailableDate;
      const end = new Date(`${bookingDate.value}T00:00:00`);
      end.setDate(end.getDate() + 28);
      endDate.min = bookingDate.value;
      endDate.step = 7;
      endDate.value = end.toISOString().slice(0, 10);
      setMessage("#booking-message", `Calendário limitado para ${api.dayLabel(selected.schedule.day_of_week)}s, conforme a turma selecionada.`, "info");
    }

    function renderPreview() {
      preview.innerHTML = schedules.length ? schedules.map((item) => `
        <tr>
          <td>${api.dayLabel(item.schedule.day_of_week)}</td>
          <td>${api.timeLabel(item.schedule.start_time)}</td>
          <td>${html(item.modality_name)}</td>
          <td>${html(item.institution_name)}</td>
        </tr>
      `).join("") : `<tr><td colspan="4">Nenhuma turma ativa encontrada.</td></tr>`;
    }

    setMessage("#booking-message", "Carregando turmas...", "loading");
    try {
      const classParams = new URLSearchParams();
      if (requestedInstitutionId) classParams.set("institutionId", requestedInstitutionId);
      const response = await api.request(`/classes${classParams.toString() ? `?${classParams.toString()}` : ""}`);
      schedules = response.data.flatMap((classItem) => (classItem.schedules || []).map((schedule) => ({
        ...classItem,
        schedule
      })));
      if (!schedules.length) {
        scheduleSelect.innerHTML = "";
        renderPreview();
        setMessage("#booking-message", "Nenhuma aula ativa disponível para agendamento.", "error");
        return;
      }
      scheduleSelect.innerHTML = schedules.map((item) => `
        <option value="${item.schedule.id}" ${String(item.schedule.id) === requestedScheduleId ? "selected" : ""}>
          ${html(item.institution_name)} - ${html(item.title)} - ${html(item.modality_name)} (${api.dayLabel(item.schedule.day_of_week)} ${api.timeLabel(item.schedule.start_time)})
        </option>
      `).join("");
      if (requestedScheduleId && !schedules.some((item) => String(item.schedule.id) === requestedScheduleId)) {
        scheduleSelect.selectedIndex = 0;
      }
      renderPreview();
      syncSelectedSchedule();
      setMessage("#booking-message", "", "info");
    } catch (error) {
      setMessage("#booking-message", error.message, "error", error.details);
    }

    scheduleSelect.addEventListener("change", syncSelectedSchedule);
    bookingDate.addEventListener("change", () => {
      if (!dateMatchesSelectedSchedule(bookingDate.value)) {
        syncSelectedSchedule();
      }
    });
    recurring.addEventListener("change", () => {
      $("#recurring-fields").hidden = !recurring.checked;
    });

    $("#booking-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      setMessage("#booking-message", "Enviando agendamento...", "loading");
      if (!dateMatchesSelectedSchedule(bookingDate.value)) {
        setMessage("#booking-message", "Escolha uma data compatível com o dia da semana da turma selecionada.", "error");
        return;
      }
      if (recurring.checked && !dateMatchesSelectedSchedule(endDate.value)) {
        setMessage("#booking-message", "A data final da recorrência deve cair no mesmo dia da semana da turma.", "error");
        return;
      }
      const payload = {
        classScheduleId: Number(scheduleSelect.value)
      };
      try {
        const response = recurring.checked
          ? await api.request("/bookings/recurring", {
            method: "POST",
            body: { ...payload, startDate: bookingDate.value, endDate: endDate.value }
          })
          : await api.request("/bookings", {
            method: "POST",
            body: { ...payload, bookingDate: bookingDate.value }
          });
        const total = Array.isArray(response.data) ? response.data.length : 1;
        setMessage("#booking-message", `${response.message} (${total} aula${total > 1 ? "s" : ""}).`, "success");
      } catch (error) {
        setMessage("#booking-message", error.message, "error", error.details);
      }
    });
  }

  async function initMinhasAulas() {
    const user = await api.requireAuth(["student"]);
    if (!user) return;
    const tbody = $("#bookings-tree");
    let allBookings = [];
    let period = "upcoming";

    const dateOnly = (value) => String(value || "").slice(0, 10);
    const todayText = () => {
      const now = new Date();
      return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    };

    function fillSelect(selector, values, labelFn) {
      const select = $(selector);
      if (!select) return;
      const current = select.value;
      const first = select.options[0];
      select.innerHTML = "";
      select.appendChild(first);
      Array.from(new Set(values)).sort((a, b) => String(a).localeCompare(String(b))).forEach((value) => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = labelFn ? labelFn(value) : value;
        select.appendChild(option);
      });
      select.value = Array.from(select.options).some((option) => option.value === current) ? current : "";
    }

    function renderBookings() {
      const modality = $("#filter-modality").value;
      const institution = $("#filter-institution").value;
      const from = $("#filter-from").value;
      const to = $("#filter-to").value;
      const today = todayText();

      const filtered = allBookings.filter((item) => {
        const day = dateOnly(item.booking_date);
        if (period === "upcoming" && day < today) return false;
        if (period === "past" && day >= today) return false;
        if (modality && item.modality_name !== modality) return false;
        if (institution && item.institution_name !== institution) return false;
        if (from && day < from) return false;
        if (to && day > to) return false;
        return true;
      });
      if (period === "past") filtered.reverse();

      // Cascata: Academia > Modalidade > aulas (data, dia, horario).
      const tree = new Map();
      filtered.forEach((item) => {
        if (!tree.has(item.institution_name)) tree.set(item.institution_name, new Map());
        const modalities = tree.get(item.institution_name);
        if (!modalities.has(item.modality_name)) modalities.set(item.modality_name, []);
        modalities.get(item.modality_name).push(item);
      });
      const plural = (n) => `${n} aula${n === 1 ? "" : "s"}`;
      tbody.innerHTML = filtered.length ? Array.from(tree.entries()).map(([institution, modalities]) => {
        const institutionTotal = Array.from(modalities.values()).reduce((sum, list) => sum + list.length, 0);
        return `
          <details class="tree-node" open>
            <summary class="tree-institution"><span>🏢 ${html(institution)}</span><span class="tree-count">${plural(institutionTotal)}</span></summary>
            <div class="tree-children">
              ${Array.from(modalities.entries()).map(([modality, list]) => `
                <details class="tree-node" open>
                  <summary class="tree-modality"><span>🥋 ${html(modality)}</span><span class="tree-count">${plural(list.length)}</span></summary>
                  <div class="tree-children">
                    ${list.map((item) => `
                      <div class="tree-lesson">
                        <span class="tree-date">${api.formatDate(item.booking_date)}</span>
                        <span>${html(api.dayLabel(item.day_of_week))} &middot; ${api.timeLabel(item.start_time)}-${api.timeLabel(item.end_time)}</span>
                        <span class="muted-note">${html(item.class_title || "")}</span>
                        <span class="tag tag-neutral">${html(api.statusLabel(item.status))}</span>
                        <button class="btn-cancel" data-cancel="${item.id}" ${dateOnly(item.booking_date) < today ? "disabled" : ""}>Cancelar</button>
                      </div>`).join("")}
                  </div>
                </details>`).join("")}
            </div>
          </details>`;
      }).join("") : `<div class="empty-state">Nenhuma aula encontrada com esses filtros.</div>`;
      $("#filter-count").textContent = `${filtered.length} de ${allBookings.length} aula${allBookings.length === 1 ? "" : "s"}`;
    }

    $("#period-chips").addEventListener("click", (event) => {
      const chip = event.target.closest("[data-period]");
      if (!chip) return;
      period = chip.dataset.period;
      document.querySelectorAll("#period-chips .chip").forEach((item) => item.classList.toggle("active", item === chip));
      renderBookings();
    });
    ["#filter-modality", "#filter-institution", "#filter-from", "#filter-to"].forEach((selector) => {
      $(selector).addEventListener("change", renderBookings);
    });
    $("#filter-clear").addEventListener("click", () => {
      ["#filter-modality", "#filter-institution", "#filter-from", "#filter-to"].forEach((selector) => { $(selector).value = ""; });
      period = "upcoming";
      document.querySelectorAll("#period-chips .chip").forEach((item) => item.classList.toggle("active", item.dataset.period === "upcoming"));
      renderBookings();
    });

    async function loadBookings() {
      setMessage("#my-classes-message", "Carregando aulas...", "loading");
      try {
        const response = await api.request("/bookings");
        // Aulas canceladas nao aparecem mais.
        allBookings = response.data.filter((item) => item.status !== "cancelled");
        fillSelect("#filter-modality", allBookings.map((item) => item.modality_name));
        fillSelect("#filter-institution", allBookings.map((item) => item.institution_name));
        const reminders = $("#class-reminders");
        if (reminders) {
          const tomorrowClasses = response.data.filter((item) => item.status !== "cancelled" && isTomorrow(item.booking_date));
          reminders.hidden = false;
          reminders.innerHTML = tomorrowClasses.length
            ? tomorrowClasses.map((item) => `<div class="notice-card">Lembrete: amanhã você tem ${html(item.modality_name)} em ${html(item.institution_name)} as ${api.timeLabel(item.start_time)}.</div>`).join("")
            : `<div class="empty-state">Nenhuma aula marcada para amanhã.</div>`;
        }
        renderBookings();
        setMessage("#my-classes-message", "", "info");
      } catch (error) {
        setMessage("#my-classes-message", error.message, "error", error.details);
      }
    }

    tbody.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-cancel]");
      if (!button) return;
      setMessage("#my-classes-message", "Cancelando aula...", "loading");
      try {
        const response = await api.request(`/bookings/${button.dataset.cancel}`, { method: "DELETE" });
        setMessage("#my-classes-message", response.message, "success");
        await loadBookings();
      } catch (error) {
        setMessage("#my-classes-message", error.message, "error", error.details);
      }
    });

    await loadBookings();
  }

  async function initCheckin() {
    const user = await api.requireAuth(["student"]);
    if (!user) return;
    let countdownTimer = null;
    let currentToken = null;

    function startCountdown(expiresAt) {
      clearInterval(countdownTimer);
      const display = $("#countdown");
      countdownTimer = setInterval(() => {
        const remaining = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 1000));
        display.textContent = `00:${String(remaining).padStart(2, "0")}`;
        if (remaining <= 0) {
          clearInterval(countdownTimer);
          setMessage("#checkin-message", "Token expirado. Gere um novo código.", "error");
        }
      }, 500);
    }

    $("#generate-token").addEventListener("click", async () => {
      setMessage("#checkin-message", "Gerando token...", "loading");
      try {
        const response = await api.request("/checkin/token", { method: "POST", body: {} });
        currentToken = response.data.token;
        $("#token-value").textContent = currentToken;
        $("#qr-code").src = `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(currentToken)}`;
        $("#qr-area").hidden = false;
        startCountdown(response.data.expiresAt);
        setMessage("#checkin-message", response.message, "success");
      } catch (error) {
        setMessage("#checkin-message", error.message, "error", error.details);
      }
    });

    $("#confirm-token").addEventListener("click", async () => {
      if (!currentToken) {
        setMessage("#checkin-message", "Gere um token antes de confirmar o check-in.", "error");
        return;
      }
      setMessage("#checkin-message", "Confirmando presença...", "loading");
      try {
        const response = await api.request("/checkin/confirm", { method: "POST", body: { token: currentToken } });
        clearInterval(countdownTimer);
        setMessage("#checkin-message", response.message, "success");
      } catch (error) {
        setMessage("#checkin-message", error.message, "error", error.details);
      }
    });
  }

  async function initPerfil() {
    const user = await api.requireAuth();
    if (!user) return;
    setupPasswordToggle("#current-password", "#show-current-password");
    setupPasswordToggle("#profile-new-password", "#show-new-password");
    setupPasswordToggle("#profile-confirm-password", "#show-confirm-password");

    function renderProfilePhoto(profile) {
      const preview = $("#profile-photo-preview");
      if (!preview) return;
      const avatarUrl = profile.avatar_url || profile.avatarUrl;
      preview.innerHTML = avatarUrl
        ? `<img src="${html(avatarUrl)}" alt="Foto de ${html(profile.name)}">`
        : `<span>${html(initials(profile.name))}</span>`;
    }

    function resizeImage(file, maxSize) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Não foi possível ler a foto"));
        reader.onload = () => {
          const img = new Image();
          img.onerror = () => reject(new Error("Arquivo de imagem inválido"));
          img.onload = () => {
            const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
            const canvas = document.createElement("canvas");
            canvas.width = Math.round(img.width * scale);
            canvas.height = Math.round(img.height * scale);
            canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL("image/jpeg", 0.85));
          };
          img.src = reader.result;
        };
        reader.readAsDataURL(file);
      });
    }

    function updatePhotoControls() {
      const remove = $("#profile-avatar-remove");
      const field = $("#profile-avatar-url");
      if (remove && field) remove.hidden = !field.value;
    }

    const pickButton = $("#profile-avatar-pick");
    const fileInput = $("#profile-avatar-file");
    const removeButton = $("#profile-avatar-remove");
    if (pickButton && fileInput) {
      pickButton.addEventListener("click", () => fileInput.click());
      fileInput.addEventListener("change", async () => {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;
        try {
          const dataUrl = await resizeImage(file, 320);
          $("#profile-avatar-url").value = dataUrl;
          renderProfilePhoto({ name: $("#profile-name").value, avatarUrl: dataUrl });
          updatePhotoControls();
          setMessage("#profile-message", "Foto escolhida. Clique em Salvar alterações para confirmar.", "info");
        } catch (error) {
          setMessage("#profile-message", error.message, "error");
        }
        fileInput.value = "";
      });
    }
    if (removeButton) {
      removeButton.addEventListener("click", () => {
        $("#profile-avatar-url").value = "";
        renderProfilePhoto({ name: $("#profile-name").value, avatarUrl: "" });
        updatePhotoControls();
        setMessage("#profile-message", "Foto removida. Clique em Salvar alterações para confirmar.", "info");
      });
    }

    function renderProfileAccess(accessData) {
      const panel = $("#profile-access");
      if (!panel) return;
      if (user.role !== "student") {
        panel.hidden = true;
        return;
      }
      panel.hidden = false;

      if (!accessData || !accessData.hasActiveAccess) {
        panel.innerHTML = `
          <h2 style="font-size: 20px; margin-bottom: 12px;">Plano do aluno</h2>
          <p style="color:#991B1B;">Sem plano ativo no momento.</p>
          <a class="btn-primary" style="display:inline-block; width:auto; margin-top:14px; padding:10px 18px;" href="planos.html">Ver planos</a>
        `;
        return;
      }

      const access = accessData.access;
      const remaining = access.sessions_total === null
        ? "Ilimitado"
        : `${Math.max(0, access.sessions_total - access.sessions_used)} treino(s)`;
      const remainingDays = daysUntil(access.expires_at);
      panel.innerHTML = `
        <h2 style="font-size: 20px; margin-bottom: 12px;">Plano do aluno</h2>
        <p><strong>${html(access.plan_name)}</strong></p>
        <p style="color:#64748B;">Válido até ${api.formatDate(access.expires_at)} | Treinos restantes: ${remaining}</p>
        ${remainingDays !== null && remainingDays <= 3 ? `<div class="notice-card warning">Seu plano vence ${remainingDays <= 0 ? "hoje" : `em ${remainingDays} dia(s)`}.</div>` : ""}
        <div class="button-row" style="margin-top:14px;">
          <a class="btn-secondary" style="width:auto; padding:10px 18px;" href="planos.html">Trocar plano</a>
          <button class="btn-cancel" type="button" data-cancel-access="${access.id}">Cancelar plano</button>
        </div>
      `;
    }

    async function loadProfile() {
      setMessage("#profile-message", "Carregando perfil...", "loading");
      try {
        const [response, accessResponse] = await Promise.all([
          api.request("/profile"),
          user.role === "student" ? api.request("/access/me") : Promise.resolve({ data: null })
        ]);
        const profile = response.data;
        $("#profile-name").value = profile.name || "";
        $("#profile-email").value = profile.email || "";
        if ($("#profile-user-id")) $("#profile-user-id").value = profile.id || "";
        $("#profile-phone").value = profile.phone || "";
        if ($("#profile-avatar-url")) $("#profile-avatar-url").value = profile.avatar_url || profile.avatarUrl || "";
        $("#profile-document").value = profile.document || "";
        $("#profile-role").value = api.roleLabel(profile.role);
        renderProfilePhoto(profile);
        updatePhotoControls();
        renderProfileAccess(accessResponse.data);
        setMessage("#profile-message", "", "info");
      } catch (error) {
        setMessage("#profile-message", error.message, "error", error.details);
      }
    }

    $("#profile-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      clearFieldErrors(event.currentTarget);
      setMessage("#profile-message", "Salvando perfil...", "loading");
      const data = formData(event.currentTarget);
      try {
        const response = await api.request("/profile", {
          method: "PUT",
          body: {
            name: data.name,
            phone: data.phone,
            document: data.document,
            avatarUrl: data.avatarUrl || null
          }
        });
        api.saveSession({ user: { ...response.data, avatarUrl: response.data.avatar_url || null } });
        renderProfilePhoto(response.data);
        updatePhotoControls();
        const headerAvatar = document.querySelector(".header-avatar");
        if (headerAvatar) {
          headerAvatar.innerHTML = response.data.avatar_url
            ? `<img src="${html(response.data.avatar_url)}" alt="">`
            : `<span>${html(initials(response.data.name))}</span>`;
        }
        setMessage("#profile-message", response.message, "success");
      } catch (error) {
        applyFieldErrors(event.currentTarget, error.details);
        setMessage("#profile-message", error.message, "error", error.details);
      }
    });

    // ---- Endereço da academia (somente administrador da academia) ----
    const addressPanel = $("#profile-address");
    const addressInstitutionId = user.role === "institution_admin" ? api.firstInstitutionId(user) : null;
    if (addressPanel && addressInstitutionId) {
      addressPanel.hidden = false;
      const current = $("#address-current");

      function renderAddressStatus(data) {
        const hasPin = data && data.latitude && data.longitude;
        const text = data && (data.formatted_address || data.formattedAddress)
          ? (data.formatted_address || data.formattedAddress)
          : "Nenhum endereço cadastrado ainda.";
        current.className = "notice-card" + (hasPin ? "" : " warning");
        current.innerHTML = `<strong>${html(text)}</strong><br>` + (hasPin
          ? "Aparece no mapa."
          : "Ainda NÃO aparece no mapa. Confira o CEP e o número e salve de novo. Se continuar, informe as coordenadas abaixo.");
      }

      async function loadAddress() {
        try {
          const response = await api.request(`/institutions/${addressInstitutionId}`);
          const d = response.data || {};
          renderAddressStatus(d);
          $("#address-zip").value = d.zip_code || "";
          $("#address-number").value = d.number || "";
          $("#address-complement").value = d.complement || "";
        } catch (error) {
          setMessage("#address-message", error.message, "error", error.details);
        }
      }

      $("#address-form").addEventListener("submit", async (event) => {
        event.preventDefault();
        setMessage("#address-message", "Salvando e localizando no mapa...", "loading");
        const data = formData(event.currentTarget);
        const body = { zipCode: data.zipCode, number: data.number, complement: data.complement || null };
        const raw = String($("#address-coords").value || "").trim();
        if (raw) {
          const nums = raw.match(/-?\d+(?:[.,]\d+)?/g);
          if (!nums || nums.length < 2) {
            setMessage("#address-message", "Coordenadas inválidas. Use o formato: -23.6523, -46.7021", "error");
            return;
          }
          body.latitude = nums[0].replace(",", ".");
          body.longitude = nums[1].replace(",", ".");
        }
        try {
          const response = await api.request(`/institutions/${addressInstitutionId}/address`, { method: "PUT", body });
          renderAddressStatus(response.data);
          const ok = response.data && response.data.latitude && response.data.longitude;
          setMessage("#address-message", ok
            ? "Endereço salvo e localizado no mapa."
            : "Endereço salvo, mas não foi possível localizar no mapa. Informe as coordenadas abaixo e salve de novo.",
            ok ? "success" : "error");
          if (ok) $("#address-coords").value = "";
        } catch (error) {
          setMessage("#address-message", error.message, "error", error.details);
        }
      });

      loadAddress();
    }

    const accessPanel = $("#profile-access");
    if (accessPanel) {
      accessPanel.addEventListener("click", async (event) => {
        const button = event.target.closest("[data-cancel-access]");
        if (!button) return;
        setMessage("#profile-message", "Cancelando plano...", "loading");
        try {
          const response = await api.cancelAccess(Number(button.dataset.cancelAccess));
          setMessage("#profile-message", response.message, "success");
          await loadProfile();
        } catch (error) {
          setMessage("#profile-message", error.message, "error", error.details);
        }
      });
    }

    $("#password-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      clearFieldErrors(event.currentTarget);
      setMessage("#password-message", "Alterando senha...", "loading");
      const data = formData(event.currentTarget);
      try {
        const response = await api.request("/profile/password", {
          method: "PUT",
          body: {
            currentPassword: data.currentPassword,
            newPassword: data.newPassword,
            confirmPassword: data.confirmPassword
          }
        });
        event.currentTarget.reset();
        setMessage("#password-message", response.message, "success");
      } catch (error) {
        applyFieldErrors(event.currentTarget, error.details);
        setMessage("#password-message", error.message, "error", error.details);
      }
    });

    await loadProfile();
  }

  async function initGestao() {
    const user = await api.requireAuth(["institution_admin", "instructor"]);
    if (!user) return;
    const institutionId = currentInstitutionOrStop(user, "#management-message");
    if (!institutionId) return;
    const isAdmin = user.role === "institution_admin";
    const tbody = $("#students-table");
    const classesTable = $("#dojo-classes-table");
    const classForm = $("#dojo-class-form");
    const addressForm = $("#dojo-address-form");
    const addressPreview = $("#dojo-address-preview");
    const subscriptionPanel = $("#dojo-subscription");
    const attendanceDate = $("#attendance-date");
    const attendanceTable = $("#attendance-table");
    const attendanceModalities = $("#attendance-modalities");
    const attendanceSlots = $("#attendance-slots");
    const attendanceTitle = $("#attendance-slot-title");
    let rosterItems = [];
    let dojoClasses = [];
    let selectedModality = null;
    let selectedSlotKey = null;

    $all("[data-admin-only]").forEach((item) => {
      item.hidden = !isAdmin;
    });
    if (attendanceDate) attendanceDate.value = new Date().toISOString().slice(0, 10);

    function renderSubscription(subscription) {
      if (!subscriptionPanel) return;
      if (!isAdmin) {
        subscriptionPanel.hidden = true;
        return;
      }
      const price = formatCurrency(subscription.price_cents || subscription.monthly_fee_cents || 25000);
      const isActive = subscription.status === "active";
      subscriptionPanel.innerHTML = `
        <h2 style="font-size:18px; margin-bottom:8px;">Plano DOJO</h2>
        <p><strong>${html(subscription.plan_name || "Plano DOJO")}</strong> - ${price}/mês</p>
        <p style="color:${isActive ? "#64748B" : "#991B1B"};">${isActive ? `Status: ativo | Pago até: ${api.formatDate(subscription.paid_until || subscription.next_billing_at)}` : "Sem plano ativo. A instituição precisa assinar para criar ou gerenciar aulas."}</p>
        ${user.role === "institution_admin" ? `<a class="btn-secondary" style="display:inline-block; width:auto; margin-top:12px; padding:10px 18px;" href="planos.html">${isActive ? "Gerenciar mensalidade" : "Assinar Plano DOJO"}</a>` : ""}
      `;
    }

    function renderAddress(institution) {
      if (!addressForm || !addressPreview) return;
      $("#dojo-zip-code").value = institution.zip_code || "";
      $("#dojo-number").value = institution.number || "";
      $("#dojo-complement").value = institution.complement || "";
      addressPreview.textContent = [
        institution.formatted_address,
        institution.latitude && institution.longitude ? `Coordenadas: ${institution.latitude}, ${institution.longitude}` : "Coordenadas pendentes"
      ].filter(Boolean).join(" | ");
    }

    function renderClasses(classes) {
      if (!classesTable) return;
      classesTable.innerHTML = classes.length ? classes.map((item) => `
        <tr>
          <td>${html(item.title)}</td>
          <td>${html(item.modality_name)}</td>
          <td>${html(item.instructor_name || "Sem instrutor")}</td>
          <td>${(item.schedules || []).map((schedule) => `${api.dayLabel(schedule.day_of_week)} ${api.timeLabel(schedule.start_time)}-${api.timeLabel(schedule.end_time)}`).join("<br>") || "-"}</td>
          <td>${item.status === "active" ? "Ativa" : "Inativa"}</td>
          <td>
            ${isAdmin ? `<button class="btn-secondary" style="width:auto; padding:8px 12px;" data-class-status="${item.id}" data-next-status="${item.status === "active" ? "inactive" : "active"}">
              ${item.status === "active" ? "Inativar" : "Ativar"}
            </button>` : "-"}
          </td>
        </tr>
      `).join("") : `<tr><td colspan="6">Nenhuma aula cadastrada.</td></tr>`;
    }

    function attendanceSlotKey(modality, title, startTime) {
      return `${modality}|${title}|${String(startTime).slice(0, 5)}`;
    }

    function buildAttendanceSlots() {
      const slots = new Map();
      const weekday = attendanceDate && attendanceDate.value
        ? new Date(`${attendanceDate.value}T00:00:00`).getDay()
        : null;

      dojoClasses.filter((item) => item.status === "active").forEach((item) => {
        (item.schedules || []).forEach((schedule) => {
          if (weekday !== null && Number(schedule.day_of_week) !== weekday) return;
          const key = attendanceSlotKey(item.modality_name, item.title, schedule.start_time);
          slots.set(key, {
            key,
            modality: item.modality_name,
            title: item.title,
            start: schedule.start_time,
            end: schedule.end_time,
            items: []
          });
        });
      });

      rosterItems.forEach((item) => {
        const key = attendanceSlotKey(item.modality_name, item.class_title, item.start_time);
        if (!slots.has(key)) {
          slots.set(key, {
            key,
            modality: item.modality_name,
            title: item.class_title,
            start: item.start_time,
            end: item.end_time,
            items: []
          });
        }
        slots.get(key).items.push(item);
      });

      return Array.from(slots.values()).sort((a, b) =>
        String(a.start).localeCompare(String(b.start)) || String(a.title).localeCompare(String(b.title)));
    }

    function renderAttendance() {
      if (!attendanceTable) return;
      const slots = buildAttendanceSlots();
      const modalities = Array.from(new Set(slots.map((slot) => slot.modality)))
        .sort((a, b) => String(a).localeCompare(String(b)));

      if (!modalities.includes(selectedModality)) selectedModality = modalities[0] || null;
      const modalitySlots = slots.filter((slot) => slot.modality === selectedModality);
      if (!modalitySlots.some((slot) => slot.key === selectedSlotKey)) selectedSlotKey = null;

      if (attendanceModalities) {
        attendanceModalities.innerHTML = modalities.length ? modalities.map((modality) => {
          const total = slots.filter((slot) => slot.modality === modality)
            .reduce((sum, slot) => sum + slot.items.length, 0);
          return `<button type="button" class="${modality === selectedModality ? "btn-primary" : "btn-secondary"}" style="width:auto; padding:8px 16px;" data-attendance-modality="${html(modality)}">${html(modality)} (${total})</button>`;
        }).join("") : `<div class="empty-state">Nenhuma aula neste dia da semana.</div>`;
      }

      if (attendanceSlots) {
        attendanceSlots.innerHTML = modalitySlots.map((slot) => `
          <button type="button" class="${slot.key === selectedSlotKey ? "btn-primary" : "btn-secondary"}" style="width:auto; padding:8px 16px;" data-attendance-slot="${html(slot.key)}">
            ${api.timeLabel(slot.start)}-${api.timeLabel(slot.end)} - ${html(slot.title)} (${slot.items.length} aluno${slot.items.length === 1 ? "" : "s"})
          </button>
        `).join("");
      }

      const selected = modalitySlots.find((slot) => slot.key === selectedSlotKey);
      if (attendanceTitle) {
        attendanceTitle.textContent = selected
          ? `${selected.modality} - ${selected.title} - ${api.timeLabel(selected.start)}-${api.timeLabel(selected.end)}`
          : "";
      }

      if (!selected) {
        attendanceTable.innerHTML = `<tr><td colspan="4">${modalities.length ? "Toque em um horário para ver os alunos." : "Nenhuma aula agendada para a data selecionada."}</td></tr>`;
        return;
      }

      attendanceTable.innerHTML = selected.items.length ? selected.items.map((item) => `
        <tr>
          <td>${html(item.student_id)}</td>
          <td>${html(item.student_name)}</td>
          <td>${html(api.statusLabel(item.attendance_status || "pending"))}</td>
          <td>
            <div class="att-buttons">
              <button type="button" class="att-btn att-present${item.attendance_status === "present" ? " selected" : ""}" title="Presente" aria-label="Presente" data-attendance-booking="${item.booking_id}" data-attendance-status="present">&#10003;</button>
              <button type="button" class="att-btn att-absent${item.attendance_status === "absent" ? " selected" : ""}" title="Ausente" aria-label="Ausente" data-attendance-booking="${item.booking_id}" data-attendance-status="absent">&#10005;</button>
            </div>
          </td>
        </tr>
      `).join("") : `<tr><td colspan="4">Nenhum aluno agendado neste horário.</td></tr>`;
    }

    async function loadRoster() {
      if (!attendanceTable || !attendanceDate) return;
      try {
        const params = new URLSearchParams({
          institutionId,
          date: attendanceDate.value
        });
        const response = await api.request(`/checkin/roster?${params.toString()}`);
        rosterItems = response.data.items || [];
        renderAttendance();
      } catch (error) {
        setMessage("#management-message", error.message, "error", error.details);
      }
    }

    if (attendanceModalities) {
      attendanceModalities.addEventListener("click", (event) => {
        const button = event.target.closest("[data-attendance-modality]");
        if (!button) return;
        selectedModality = button.dataset.attendanceModality;
        selectedSlotKey = null;
        renderAttendance();
      });
    }

    if (attendanceSlots) {
      attendanceSlots.addEventListener("click", (event) => {
        const button = event.target.closest("[data-attendance-slot]");
        if (!button) return;
        selectedSlotKey = button.dataset.attendanceSlot;
        renderAttendance();
      });
    }

    const instructorsTable = $("#instructors-table");
    const instructorForm = $("#instructor-form");

    async function loadInstructors() {
      if (!isAdmin || !instructorsTable) return;
      const response = await api.request(`/dojo/instructors?institutionId=${institutionId}`);
      const list = response.data || [];
      instructorsTable.innerHTML = list.length ? list.map((item) => `
        <tr>
          <td>${html(item.name)}</td>
          <td>${html(item.email)}</td>
          <td>${item.classes_count}</td>
          <td>${item.status === "active" ? "Ativo" : "Inativo"}</td>
          <td><button type="button" class="btn-secondary" style="width:auto; padding:8px 12px;" data-instructor-status="${item.id}" data-next-status="${item.status === "active" ? "inactive" : "active"}">${item.status === "active" ? "Desativar" : "Ativar"}</button></td>
        </tr>
      `).join("") : `<tr><td colspan="5">Nenhum instrutor cadastrado.</td></tr>`;
      const select = $("#class-instructor");
      if (select) {
        select.innerHTML = `<option value="">Sem instrutor (só a academia faz a chamada)</option>` + list
          .filter((item) => item.status === "active")
          .map((item) => `<option value="${item.id}">${html(item.name)}</option>`).join("");
      }
    }

    async function loadDojoData() {
      const [subscription, institution, classes] = await Promise.all([
        api.request(`/dojo/subscription?institutionId=${institutionId}`),
        api.request(`/institutions/${institutionId}`),
        api.request(`/dojo/classes?institutionId=${institutionId}`)
      ]);

      renderSubscription(subscription.data);
      renderAddress(institution.data);
      renderClasses(classes.data);
      dojoClasses = classes.data || [];
      await loadInstructors();
      renderAttendance();
      if (isAdmin && $("#class-modality")) {
        $("#class-modality").innerHTML = institution.data.modalities.map((item) => `
          <option value="${item.id}">${html(item.name)}</option>
        `).join("");
      }
    }

    setMessage("#management-message", "Carregando gestão...", "loading");
    try {
      const studentsRequest = api.request(`/institutions/${institutionId}/students`);
      const dashboard = isAdmin ? await api.request(`/dashboard/institution/${institutionId}`) : null;
      const students = await studentsRequest;
      if (dashboard) {
        setText("#active-students", dashboard.data.active_students ?? 0);
        setText("#attendance-rate", `${dashboard.data.attendance_rate ?? 0}%`);
        setText("#risk-rate", `${dashboard.data.dropout_risk_rate ?? 0}%`);
      }
      const allStudents = students.data;
      const searchBox = $("#student-search");
      const renderStudents = () => {
        const term = (searchBox ? searchBox.value : "").trim().replace(/^#/, "").toLowerCase();
        const list = term
          ? allStudents.filter((student) =>
              String(student.id) === term ||
              String(student.name || "").toLowerCase().includes(term) ||
              String(student.email || "").toLowerCase().includes(term))
          : allStudents;
        tbody.innerHTML = list.length ? list.map((student) => `
        <tr>
          <td>${html(student.id)}</td>
          <td>${html(student.name)}</td>
          <td>${html(student.modality_name)}</td>
          <td>${html(api.statusLabel(student.enrollment_status))}</td>
          <td>
            ${isAdmin ? `<a href="perfil-aluno.html?id=${student.id}">Ver perfil</a><a href="avaliar-aluno.html?id=${student.id}" style="margin-left: 12px;">Avaliar</a>` : "Aluno ativo"}
          </td>
        </tr>
      `).join("") : `<tr><td colspan="5">${term ? "Nenhum aluno encontrado para essa busca." : "Nenhum aluno ativo encontrado."}</td></tr>`;
      };
      renderStudents();
      if (searchBox) searchBox.addEventListener("input", renderStudents);
      await loadDojoData();
      await loadRoster();
      setMessage("#management-message", "", "info");
    } catch (error) {
      setMessage("#management-message", error.message, "error", error.details);
    }

    if (isAdmin && addressForm) {
      addressForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        setMessage("#management-message", "Atualizando endereço...", "loading");
        try {
          const data = formData(addressForm);
          const response = await api.request(`/institutions/${institutionId}/address`, {
            method: "PUT",
            body: data
          });
          addressPreview.textContent = `${response.data.formattedAddress || "Endereço salvo"} | Status: ${api.geocodingStatusLabel(response.data.geocodingStatus)}`;
          setMessage("#management-message", response.message, "success");
        } catch (error) {
          setMessage("#management-message", error.message, "error", error.details);
        }
      });
    }

    if (isAdmin && classForm) {
      classForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        setMessage("#management-message", "Criando aula...", "loading");
        const data = formData(classForm);
        try {
          const response = await api.request("/classes", {
            method: "POST",
            body: {
              institutionId,
              modalityId: Number(data.modalityId),
              instructorId: data.instructorId ? Number(data.instructorId) : null,
              title: data.title,
              description: data.description || null,
              capacity: Number(data.capacity),
              dayOfWeek: Number(data.dayOfWeek),
              startTime: data.startTime,
              endTime: data.endTime,
              roomName: data.roomName || null
            }
          });
          classForm.reset();
          $("#class-capacity").value = 20;
          await loadDojoData();
          setMessage("#management-message", response.message, "success");
        } catch (error) {
          setMessage("#management-message", error.message, "error", error.details);
        }
      });
    }

    if (isAdmin && instructorForm) {
      instructorForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        setMessage("#management-message", "Criando instrutor...", "loading");
        const data = formData(instructorForm);
        try {
          const response = await api.request("/dojo/instructors", {
            method: "POST",
            body: {
              institutionId,
              name: data.name,
              email: data.email,
              document: data.document,
              phone: data.phone || null,
              password: data.password
            }
          });
          instructorForm.reset();
          await loadInstructors();
          setMessage("#management-message", `${response.message}. Passe o e-mail e a senha provisória ao professor.`, "success");
        } catch (error) {
          setMessage("#management-message", error.message, "error", error.details);
        }
      });
    }

    if (isAdmin && instructorsTable) {
      instructorsTable.addEventListener("click", async (event) => {
        const button = event.target.closest("[data-instructor-status]");
        if (!button) return;
        try {
          await api.request(`/dojo/instructors/${button.dataset.instructorStatus}/status`, {
            method: "PATCH",
            body: { institutionId, status: button.dataset.nextStatus }
          });
          await loadInstructors();
        } catch (error) {
          setMessage("#management-message", error.message, "error", error.details);
        }
      });
    }

    if (isAdmin && classesTable) {
      classesTable.addEventListener("click", async (event) => {
        const button = event.target.closest("[data-class-status]");
        if (!button) return;
        setMessage("#management-message", "Atualizando aula...", "loading");
        try {
          const response = await api.request(`/classes/${button.dataset.classStatus}/status`, {
            method: "PATCH",
            body: { status: button.dataset.nextStatus }
          });
          await loadDojoData();
          setMessage("#management-message", response.message, "success");
        } catch (error) {
          setMessage("#management-message", error.message, "error", error.details);
        }
      });
    }

    if (attendanceDate) {
      attendanceDate.addEventListener("change", loadRoster);
    }

    if (attendanceTable) {
      attendanceTable.addEventListener("click", async (event) => {
        const button = event.target.closest("[data-attendance-booking]");
        if (!button) return;
        setMessage("#management-message", "Atualizando chamada...", "loading");
        try {
          const response = await api.request("/checkin/manual", {
            method: "POST",
            body: {
              bookingId: Number(button.dataset.attendanceBooking),
              status: button.dataset.attendanceStatus
            }
          });
          await loadRoster();
          setMessage("#management-message", response.message, "success");
        } catch (error) {
          setMessage("#management-message", error.message, "error", error.details);
        }
      });
    }
  }

    async function initModalidades() {
    const user = await api.requireAuth(["institution_admin", "instructor"]);
    if (!user) return;
    const institutionId = currentInstitutionOrStop(user, "#management-message");
    if (!institutionId) return;
    const attendanceDate = $("#attendance-date");
    const attendanceTable = $("#attendance-table");
    const attendanceModalities = $("#attendance-modalities");
    const attendanceSlots = $("#attendance-slots");
    const attendanceTitle = $("#attendance-slot-title");
    let rosterItems = [];
    let dojoClasses = [];
    let modalityNames = [];
    let selectedModality = null;
    let selectedSlotKey = null;

    if (attendanceDate) attendanceDate.value = new Date().toISOString().slice(0, 10);

    function slotKey(modality, title, startTime) {
      return `${modality}|${title}|${String(startTime).slice(0, 5)}`;
    }

    function buildSlots() {
      const slots = new Map();
      const weekday = attendanceDate && attendanceDate.value
        ? new Date(`${attendanceDate.value}T00:00:00`).getDay()
        : null;

      dojoClasses.filter((item) => item.status === "active").forEach((item) => {
        (item.schedules || []).forEach((schedule) => {
          if (weekday !== null && Number(schedule.day_of_week) !== weekday) return;
          const key = slotKey(item.modality_name, item.title, schedule.start_time);
          slots.set(key, {
            key,
            modality: item.modality_name,
            title: item.title,
            instructor: item.instructor_name || "",
            start: schedule.start_time,
            end: schedule.end_time,
            items: []
          });
        });
      });

      rosterItems.forEach((item) => {
        const key = slotKey(item.modality_name, item.class_title, item.start_time);
        if (!slots.has(key)) {
          slots.set(key, {
            key,
            modality: item.modality_name,
            title: item.class_title,
            start: item.start_time,
            end: item.end_time,
            items: []
          });
        }
        slots.get(key).items.push(item);
      });

      return Array.from(slots.values()).sort((a, b) =>
        String(a.start).localeCompare(String(b.start)) || String(a.title).localeCompare(String(b.title)));
    }

    function render() {
      const slots = buildSlots();
      // Instrutor so ve as modalidades das turmas dele no dia escolhido.
      const baseNames = user.role === "instructor" ? [] : modalityNames;
      const names = Array.from(new Set([...baseNames, ...slots.map((slot) => slot.modality)]))
        .sort((a, b) => String(a).localeCompare(String(b)));

      if (selectedModality && !names.includes(selectedModality)) selectedModality = null;
      if (!selectedModality && names.length === 1) selectedModality = names[0];
      const modalitySlots = slots.filter((slot) => slot.modality === selectedModality);
      if (!modalitySlots.some((slot) => slot.key === selectedSlotKey)) selectedSlotKey = null;
      if (!selectedSlotKey && modalitySlots.length === 1) selectedSlotKey = modalitySlots[0].key;

      attendanceModalities.innerHTML = names.length ? names.map((name) => {
        const own = slots.filter((slot) => slot.modality === name);
        const students = own.reduce((sum, slot) => sum + slot.items.length, 0);
        return `<button type="button" class="${name === selectedModality ? "btn-primary" : "btn-secondary"}" style="width:auto; padding:12px 20px;" data-attendance-modality="${html(name)}">
          ${html(name)}<br><small>${own.length} horário${own.length === 1 ? "" : "s"} | ${students} aluno${students === 1 ? "" : "s"}</small>
        </button>`;
      }).join("") : `<div class="empty-state">${user.role === "instructor" ? "Você não tem aula neste dia." : "Nenhuma modalidade cadastrada."}</div>`;

      if (!selectedModality) {
        attendanceSlots.innerHTML = `<div class="empty-state">Toque em uma modalidade para ver os horários.</div>`;
      } else if (!modalitySlots.length) {
        attendanceSlots.innerHTML = `<div class="empty-state">Nenhuma aula de ${html(selectedModality)} neste dia da semana.</div>`;
      } else {
        attendanceSlots.innerHTML = modalitySlots.map((slot) => `
          <button type="button" class="${slot.key === selectedSlotKey ? "btn-primary" : "btn-secondary"}" style="width:auto; padding:12px 20px;" data-attendance-slot="${html(slot.key)}">
            ${api.timeLabel(slot.start)}-${api.timeLabel(slot.end)}<br><small>${html(slot.title)}${slot.instructor ? ` | Prof. ${html(slot.instructor)}` : ""} | ${slot.items.length} aluno${slot.items.length === 1 ? "" : "s"}</small>
          </button>
        `).join("");
      }

      const selected = modalitySlots.find((slot) => slot.key === selectedSlotKey);
      attendanceTitle.textContent = selected
        ? `${selected.modality} - ${selected.title} - ${api.timeLabel(selected.start)}-${api.timeLabel(selected.end)}`
        : "";

      if (!selected) {
        attendanceTable.innerHTML = `<tr><td colspan="4">Toque em um horário para ver os alunos.</td></tr>`;
        return;
      }

      attendanceTable.innerHTML = selected.items.length ? selected.items.map((item) => `
        <tr>
          <td>${html(item.student_id)}</td>
          <td>${html(item.student_name)}</td>
          <td>${html(api.statusLabel(item.attendance_status || "pending"))}</td>
          <td>
            <div class="att-buttons">
              <button type="button" class="att-btn att-present${item.attendance_status === "present" ? " selected" : ""}" title="Presente" aria-label="Presente" data-attendance-booking="${item.booking_id}" data-attendance-status="present">&#10003;</button>
              <button type="button" class="att-btn att-absent${item.attendance_status === "absent" ? " selected" : ""}" title="Ausente" aria-label="Ausente" data-attendance-booking="${item.booking_id}" data-attendance-status="absent">&#10005;</button>
            </div>
          </td>
        </tr>
      `).join("") : `<tr><td colspan="4">Nenhum aluno agendado neste horário.</td></tr>`;
    }

    async function loadRoster() {
      try {
        const params = new URLSearchParams({ institutionId, date: attendanceDate.value });
        const response = await api.request(`/checkin/roster?${params.toString()}`);
        rosterItems = response.data.items || [];
        render();
      } catch (error) {
        setMessage("#management-message", error.message, "error", error.details);
      }
    }

    attendanceModalities.addEventListener("click", (event) => {
      const button = event.target.closest("[data-attendance-modality]");
      if (!button) return;
      selectedModality = button.dataset.attendanceModality;
      selectedSlotKey = null;
      render();
    });

    attendanceSlots.addEventListener("click", (event) => {
      const button = event.target.closest("[data-attendance-slot]");
      if (!button) return;
      selectedSlotKey = button.dataset.attendanceSlot;
      render();
    });

    attendanceDate.addEventListener("change", () => {
      selectedSlotKey = null;
      loadRoster();
    });

    attendanceTable.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-attendance-booking]");
      if (!button) return;
      setMessage("#management-message", "Atualizando chamada...", "loading");
      try {
        const response = await api.request("/checkin/manual", {
          method: "POST",
          body: {
            bookingId: Number(button.dataset.attendanceBooking),
            status: button.dataset.attendanceStatus
          }
        });
        await loadRoster();
        setMessage("#management-message", response.message, "success");
      } catch (error) {
        setMessage("#management-message", error.message, "error", error.details);
      }
    });

    async function reloadModalities() {
      const [institution, classes] = await Promise.all([
        api.request(`/institutions/${institutionId}`),
        api.request(`/dojo/classes?institutionId=${institutionId}`)
      ]);
      modalityNames = (institution.data.modalities || []).map((item) => item.name);
      dojoClasses = classes.data || [];
    }

    // ----- Criar modalidade (somente a academia) -----
    const createButton = $("#create-modality-btn");
    const createOverlay = $("#create-modality-overlay");
    const createForm = $("#create-modality-form");
    if (createButton && user.role !== "institution_admin") createButton.hidden = true;

    function closeCreateModality() {
      if (createOverlay) createOverlay.hidden = true;
      document.body.classList.remove("modal-open");
    }

    if (createButton && createOverlay && createForm && user.role === "institution_admin") {
      createButton.addEventListener("click", async () => {
        const list = $("#modality-suggestions");
        if (list) list.innerHTML = modalityNames.map((name) => `<option value="${html(name)}"></option>`).join("");
        try {
          const response = await api.request(`/dojo/instructors?institutionId=${institutionId}`);
          $("#new-modality-instructor").innerHTML = `<option value="">Sem instrutor (só a academia faz a chamada)</option>` +
            (response.data || []).filter((item) => item.status === "active")
              .map((item) => `<option value="${item.id}">${html(item.name)}</option>`).join("");
        } catch (error) {
          setMessage("#management-message", error.message, "error", error.details);
        }
        $("#create-modality-message").hidden = true;
        createOverlay.hidden = false;
        document.body.classList.add("modal-open");
      });

      createOverlay.addEventListener("click", (event) => {
        if (event.target === createOverlay || event.target.closest("[data-close-modal]")) closeCreateModality();
      });

      createForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const data = formData(createForm);
        const box = $("#create-modality-message");
        try {
          const response = await api.request("/classes", {
            method: "POST",
            body: {
              institutionId,
              modalityName: data.modalityName,
              instructorId: data.instructorId ? Number(data.instructorId) : null,
              title: data.title,
              description: data.description || null,
              capacity: Number(data.capacity),
              dayOfWeek: Number(data.dayOfWeek),
              startTime: data.startTime,
              endTime: data.endTime,
              roomName: data.roomName || null
            }
          });
          createForm.reset();
          $("#new-modality-capacity").value = 20;
          closeCreateModality();
          await reloadModalities();
          await loadRoster();
          setMessage("#management-message", response.message, "success");
        } catch (error) {
          box.textContent = [error.message].concat((error.details || []).map((item) => item.msg)).join(" - ");
          box.hidden = false;
        }
      });
    }

    setMessage("#management-message", "Carregando modalidades...", "loading");
    try {
      await reloadModalities();
      await loadRoster();
      setMessage("#management-message", "", "info");
    } catch (error) {
      setMessage("#management-message", error.message, "error", error.details);
    }
  }

  async function initPerfilAluno() {
    const user = await api.requireAuth(["institution_admin"]);
    if (!user) return;
    const studentId = new URLSearchParams(window.location.search).get("id");
    if (!studentId) {
      setMessage("#student-profile-message", "Selecione um aluno pela tela de gestão.", "error");
      return;
    }

    setMessage("#student-profile-message", "Carregando aluno...", "loading");
    try {
      const [profile, progress, evaluations] = await Promise.all([
        api.request(`/students/${studentId}/profile`),
        api.request(`/students/${studentId}/progress`),
        api.request(`/students/${studentId}/evaluations`)
      ]);
      setText("#student-name", profile.data.name);
      setText("#student-id-label", `ID do aluno: ${studentId}`);
      setText("#student-modality", profile.data.modality_name || "-");
      setText("#student-attendance", `${profile.data.attendance_rate ?? 0}%`);
      setText("#student-score", profile.data.average_score ?? 0);
      setText("#student-plan", profile.data.plan_name || "Sem plano ativo");
      setText("#student-plan-expiration", profile.data.plan_expires_at ? api.formatDate(profile.data.plan_expires_at) : "-");
      const avatar = $("#student-avatar");
      if (avatar) {
        avatar.innerHTML = profile.data.avatar_url
          ? `<img src="${html(profile.data.avatar_url)}" alt="Foto de ${html(profile.data.name)}">`
          : `<span>${html(initials(profile.data.name))}</span>`;
      }
      $("#evaluate-link").href = `avaliar-aluno.html?id=${studentId}`;
      $("#progress-list").innerHTML = progress.data.length ? progress.data.map((item) => `
        <div class="timeline-row">
          <span>${api.formatMonth(item.reference_month)}</span>
          <strong>Nota ${item.average_score} | Presença ${item.attendance_rate}% | Risco ${html(api.riskLabel(item.risk_level))}</strong>
        </div>
      `).join("") : `<div class="empty-state">Sem histórico de progresso.</div>`;
      $("#evaluation-list").innerHTML = evaluations.data.length ? evaluations.data.map((item) => `
        <div class="timeline-row">
          <span>${api.formatDate(item.created_at)} - ${html(item.modality_name)}</span>
          <strong>${item.score}</strong>
          <small>${html(item.comment || "Sem comentário.")}</small>
        </div>
      `).join("") : `<div class="empty-state">Sem avaliações registradas.</div>`;
      setMessage("#student-profile-message", "", "info");
    } catch (error) {
      setMessage("#student-profile-message", error.message, "error", error.details);
    }
  }

  async function initAvaliarAluno() {
    const user = await api.requireAuth(["institution_admin"]);
    if (!user) return;
    const institutionId = currentInstitutionOrStop(user, "#evaluation-message");
    if (!institutionId) return;
    const selectedId = new URLSearchParams(window.location.search).get("id");
    const studentSelect = $("#student-id");
    let students = [];

    function syncStudent() {
      const selected = students.find((student) => String(student.id) === studentSelect.value);
      setText("#student-modality-label", selected ? selected.modality_name : "-");
      $("#modality-id").value = selected ? selected.modality_id : "";
    }

    setMessage("#evaluation-message", "Carregando alunos...", "loading");
    try {
      const response = await api.request(`/institutions/${institutionId}/students`);
      students = response.data;
      const filterInput = $("#student-filter");
      const fillOptions = () => {
        const term = (filterInput ? filterInput.value : "").trim().replace(/^#/, "").toLowerCase();
        const current = studentSelect.value || selectedId;
        const list = term
          ? students.filter((student) => String(student.id) === term || String(student.name || "").toLowerCase().includes(term))
          : students;
        studentSelect.innerHTML = list.map((student) => `
        <option value="${student.id}" ${String(student.id) === String(current) ? "selected" : ""}>#${html(student.id)} - ${html(student.name)}</option>
      `).join("");
        syncStudent();
      };
      fillOptions();
      if (filterInput) filterInput.addEventListener("input", fillOptions);
      syncStudent();
      setMessage("#evaluation-message", students.length ? "" : "Nenhum aluno disponível para avaliação.", students.length ? "info" : "error");
    } catch (error) {
      setMessage("#evaluation-message", error.message, "error", error.details);
    }

    studentSelect.addEventListener("change", syncStudent);

    $("#evaluation-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const data = formData(event.currentTarget);
      setMessage("#evaluation-message", "Salvando avaliação...", "loading");
      try {
        const response = await api.request(`/students/${data.studentId}/evaluations`, {
          method: "POST",
          body: {
            institutionId,
            modalityId: Number(data.modalityId),
            score: Number(data.score),
            comment: data.comment
          }
        });
        setMessage("#evaluation-message", response.message, "success");
      } catch (error) {
        setMessage("#evaluation-message", error.message, "error", error.details);
      }
    });
  }

  async function initPlanos() {
    const user = await api.requireAuth();
    if (!user) return;
    if ((user.role === "student" || user.role === "institution_admin") && window.FightPassPlanosAluno) {
      return window.FightPassPlanosAluno.init(user);
    }
    const plansList = $("#plans-list");
    const currentAccess = $("#current-access");
    const paymentResult = $("#payment-result");
    const termsAcceptance = window.FightPassTerms.createAcceptance("#plans-terms", {
      origin: "contratacao_plano"
    });
    await termsAcceptance.load();

    if (user.role !== "student") {
      const institutionId = currentInstitutionOrStop(user, "#plans-message");
      if (!institutionId) return;

      if (user.role !== "institution_admin") {
        setMessage("#plans-message", "A mensalidade DOJO pode ser gerenciada apenas pelo administrador da instituição.", "error");
        return;
      }

      async function loadDojoSubscription() {
        const response = await api.request(`/dojo/subscription?institutionId=${institutionId}`);
        const isActive = response.data.status === "active";
        currentAccess.innerHTML = `
          <h2 style="font-size:18px; margin-bottom:8px;">Mensalidade DOJO</h2>
          <p><strong>${html(response.data.plan_name || "Plano DOJO")}</strong></p>
          <p style="color:${isActive ? "#64748B" : "#991B1B"};">${isActive ? `Status: ativo | Pago até: ${api.formatDate(response.data.paid_until || response.data.next_billing_at)}` : "Sem plano ativo. Assine para disponibilizar e gerenciar aulas."}</p>
        `;
      }

      function renderDojoPayment(payment) {
        paymentResult.hidden = false;
        if (payment.method !== "pix" && payment.method !== "boleto") {
          paymentResult.innerHTML = `
            <h2 style="font-size:18px; margin-bottom:8px;">${html(api.paymentMethodLabel(payment.method))} DOJO gerado</h2>
            <p style="color:#64748B;">${html(payment.prototypeNotice)}</p>
            <div class="token-box" style="margin-top:16px;">${html(payment.referenceCode)}</div>
            <button class="btn-primary" style="width:auto; margin-top:16px; padding:12px 24px;" data-confirm-dojo-payment="${payment.id}">Confirmar pagamento fictício</button>
          `;
          return;
        }
        paymentResult.innerHTML = payment.method === "pix" ? `
          <h2 style="font-size:18px; margin-bottom:8px;">Pix DOJO gerado</h2>
          <p style="color:#64748B;">${html(payment.prototypeNotice)}</p>
          <div class="qr-frame" style="display:inline-block; margin:18px 0;">
            <img alt="QR Code Pix fictício" style="width:220px;height:220px;" src="https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(payment.pixCode)}">
          </div>
          <div class="token-box">${html(payment.pixCode)}</div>
          <button class="btn-primary" style="width:auto; margin-top:16px; padding:12px 24px;" data-confirm-dojo-payment="${payment.id}">Confirmar pagamento fictício</button>
        ` : `
          <h2 style="font-size:18px; margin-bottom:8px;">Boleto DOJO gerado</h2>
          <p style="color:#64748B;">${html(payment.prototypeNotice)}</p>
          <div class="token-box" style="margin-top:16px;">${html(payment.boletoCode)}</div>
          <button class="btn-primary" style="width:auto; margin-top:16px; padding:12px 24px;" data-confirm-dojo-payment="${payment.id}">Confirmar pagamento fictício</button>
        `;
      }

      setMessage("#plans-message", "Carregando plano DOJO...", "loading");
      try {
        await loadDojoSubscription();
        const response = await api.request("/dojo/plans");
        plansList.innerHTML = response.data.map((plan) => `
          <article class="card-white" style="display:flex; flex-direction:column; gap:12px;">
            <h2 style="font-size:20px;">${html(plan.name)}</h2>
            <p style="color:#64748B; min-height:54px;">${html(plan.description)}</p>
            <strong style="font-size:28px; color:var(--primary-blue);">${formatCurrency(plan.priceCents)}</strong>
            <small style="color:#64748B;">Mensalidade para DOJO parceiro</small>
            ${plan.features && plan.features.length ? `<ul class="plan-features">${plan.features.map((feature) => `<li>${html(feature)}</li>`).join("")}</ul>` : ""}
            <button class="btn-primary" type="button" data-dojo-plan-id="${plan.id}">Gerar mensalidade</button>
          </article>
        `).join("");
        const flash = api.consumeFlash();
        if (flash) {
          setMessage("#plans-message", flash.message, flash.type);
        } else {
          setMessage("#plans-message", "", "info");
        }
      } catch (error) {
        setMessage("#plans-message", error.message, "error", error.details);
      }

      plansList.addEventListener("click", async (event) => {
        const button = event.target.closest("[data-dojo-plan-id]");
        if (!button) return;
        if (!termsAcceptance.isAccepted()) {
          setMessage("#plans-message", "Aceite os Termos de Uso antes de gerar a mensalidade.", "error");
          return;
        }
        setMessage("#plans-message", "Gerando mensalidade fictícia...", "loading");
        try {
          const response = await api.request("/dojo/payments/simulate", {
            method: "POST",
            body: {
              institutionId,
              method: $("#payment-method").value,
              ...termsAcceptance.payload()
            }
          });
          renderDojoPayment(response.data);
          setMessage("#plans-message", response.message, "success");
        } catch (error) {
          setMessage("#plans-message", error.message, "error", error.details);
        }
      });

      paymentResult.addEventListener("click", async (event) => {
        const button = event.target.closest("[data-confirm-dojo-payment]");
        if (!button) return;
        setMessage("#plans-message", "Confirmando mensalidade fictícia...", "loading");
        try {
          const response = await api.request(`/dojo/payments/${button.dataset.confirmDojoPayment}/confirm`, {
            method: "POST"
          });
          setMessage("#plans-message", response.message, "success");
          paymentResult.hidden = true;
          await loadDojoSubscription();
        } catch (error) {
          setMessage("#plans-message", error.message, "error", error.details);
        }
      });

      return;
    }

    async function loadAccess() {
      try {
        const response = await api.request("/access/me");
        if (!response.data.hasActiveAccess) {
          currentAccess.innerHTML = `
            <h2 style="font-size: 18px; margin-bottom: 8px;">Acesso atual</h2>
            <p style="color:#991B1B;">Você não possui plano ativo. O teste de 1 dia é liberado apenas uma vez por CPF.</p>
          `;
          return;
        }

        const access = response.data.access;
        const remaining = access.sessions_total === null
          ? "Ilimitado"
          : `${Math.max(0, access.sessions_total - access.sessions_used)} treino(s)`;
        const remainingDays = daysUntil(access.expires_at);
        currentAccess.innerHTML = `
          <h2 style="font-size: 18px; margin-bottom: 8px;">Acesso atual</h2>
          <p><strong>${html(access.plan_name)}</strong></p>
          <p style="color:#64748B;">Validade: ${api.formatDate(access.expires_at)} | Treinos restantes: ${remaining}</p>
          ${remainingDays !== null && remainingDays <= 3 ? `<div class="notice-card warning">Seu plano vence ${remainingDays <= 0 ? "hoje" : `em ${remainingDays} dia(s)`}.</div>` : ""}
          <button class="btn-cancel" type="button" data-cancel-access="${access.id}" style="margin-top:14px;">Cancelar plano</button>
        `;
      } catch (error) {
        currentAccess.innerHTML = `<p style="color:#991B1B;">${html(error.message)}</p>`;
      }
    }

    function renderPayment(payment) {
      paymentResult.hidden = false;
      if (payment.method === "pix") {
        paymentResult.innerHTML = `
          <h2 style="font-size: 18px; margin-bottom: 8px;">Pix gerado</h2>
          <p style="color:#64748B;">${html(payment.prototypeNotice)}</p>
          <div class="qr-frame" style="display:inline-block; margin:18px 0;">
            <img alt="QR Code Pix fictício" style="width:220px;height:220px;" src="https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(payment.pixCode)}">
          </div>
          <div class="token-box">${html(payment.pixCode)}</div>
          <button class="btn-primary" style="width:auto; margin-top:16px; padding:12px 24px;" data-confirm-payment="${payment.id}">Confirmar pagamento fictício</button>
        `;
        return;
      }

      if (payment.method !== "boleto") {
        paymentResult.innerHTML = `
          <h2 style="font-size: 18px; margin-bottom: 8px;">${html(api.paymentMethodLabel(payment.method))} gerado</h2>
          <p style="color:#64748B;">${html(payment.prototypeNotice)}</p>
          <div class="token-box" style="margin-top:16px;">${html(payment.referenceCode)}</div>
          <button class="btn-primary" style="width:auto; margin-top:16px; padding:12px 24px;" data-confirm-payment="${payment.id}">Confirmar pagamento fictício</button>
        `;
        return;
      }

      paymentResult.innerHTML = `
        <h2 style="font-size: 18px; margin-bottom: 8px;">Boleto gerado</h2>
        <p style="color:#64748B;">${html(payment.prototypeNotice)}</p>
        <div class="token-box" style="margin-top:16px;">${html(payment.boletoCode)}</div>
        <button class="btn-primary" style="width:auto; margin-top:16px; padding:12px 24px;" data-confirm-payment="${payment.id}">Confirmar pagamento fictício</button>
      `;
    }

    setMessage("#plans-message", "Carregando planos...", "loading");
    try {
      await loadAccess();
      const response = await api.request("/plans");
      plansList.innerHTML = response.data.length ? response.data.map((plan) => `
        <article class="card-white" style="display:flex; flex-direction:column; gap:12px;">
          <h2 style="font-size:20px;">${html(plan.name)}</h2>
          <p style="color:#64748B; min-height:54px;">${html(plan.description)}</p>
          <strong style="font-size:28px; color:var(--primary-blue);">${formatCurrency(plan.priceCents)}</strong>
          <small style="color:#64748B;">${plan.sessionLimit === null ? "Treinos ilimitados" : `${plan.sessionLimit} treino(s)`} por ${plan.durationDays} dias</small>
          ${plan.features && plan.features.length ? `<ul class="plan-features">${plan.features.map((feature) => `<li>${html(feature)}</li>`).join("")}</ul>` : ""}
          <button class="btn-primary" type="button" data-plan-id="${plan.id}">Contratar</button>
        </article>
      `).join("") : `<div class="empty-state">Nenhum plano disponível no momento.</div>`;
      setMessage("#plans-message", "", "info");
    } catch (error) {
      setMessage("#plans-message", error.message, "error", error.details);
    }

    currentAccess.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-cancel-access]");
      if (!button) return;
      setMessage("#plans-message", "Cancelando plano...", "loading");
      try {
        const response = await api.cancelAccess(Number(button.dataset.cancelAccess));
        setMessage("#plans-message", response.message, "success");
        await loadAccess();
      } catch (error) {
        setMessage("#plans-message", error.message, "error", error.details);
      }
    });

    plansList.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-plan-id]");
      if (!button) return;
      if (!termsAcceptance.isAccepted()) {
        setMessage("#plans-message", "Aceite os Termos de Uso antes de contratar o plano.", "error");
        return;
      }

      setMessage("#plans-message", "Gerando cobrança fictícia...", "loading");
      try {
        const response = await api.request("/payments/simulate", {
          method: "POST",
          body: {
            planId: Number(button.dataset.planId),
            method: $("#payment-method").value,
            ...termsAcceptance.payload()
          }
        });
        renderPayment(response.data);
        setMessage("#plans-message", response.message, "success");
      } catch (error) {
        setMessage("#plans-message", error.message, "error", error.details);
      }
    });

    paymentResult.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-confirm-payment]");
      if (!button) return;
      setMessage("#plans-message", "Confirmando pagamento fictício...", "loading");
      try {
        const response = await api.request(`/payments/${button.dataset.confirmPayment}/confirm`, {
          method: "POST"
        });
        setMessage("#plans-message", response.message, "success");
        paymentResult.hidden = true;
        await loadAccess();
      } catch (error) {
        setMessage("#plans-message", error.message, "error", error.details);
      }
    });
  }

  const pages = {
    login: initLogin,
    "verificar-email": initVerificarEmail,
    cadastro: initCadastro,
    "cadastro-academia": initCadastroAcademia,
    "recuperar-senha": initRecuperacaoSenha,
    dashboard: initDashboard,
    mapa: initMapa,
    agendar: initAgendar,
    planos: initPlanos,
    "minhas-aulas": initMinhasAulas,
    checkin: initCheckin,
    perfil: initPerfil,
    gestao: initGestao,
    modalidades: initModalidades,
    "perfil-aluno": initPerfilAluno,
    "avaliar-aluno": initAvaliarAluno
  };

  document.addEventListener("DOMContentLoaded", () => {
    const page = document.body.dataset.page;
    if (pages[page]) {
      pages[page]();
    }
  });
})();
