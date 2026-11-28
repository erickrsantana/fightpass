(function () {
  const api = window.FightPassApi;

  const CATEGORIES = [
    ["academia", "Academia"], ["instrutor", "Instrutor"], ["plano", "Planos"], ["pagamento", "Pagamentos"],
    ["aula", "Aulas e agendamento"], ["aplicativo", "Aplicativo / erro"], ["outro", "Outro"]
  ];

  const FAQ = {
    student: [
      ["Como agendo uma aula?", "Entre em Agendar, filtre pela modalidade, escolha o horário e confirme. Você precisa de um plano ativo."],
      ["Como troco de plano?", "Em Planos, clique em Alterar plano. Ao trocar um plano pago por outro, existe uma multa de 20% sobre o plano atual, mostrada antes de confirmar."],
      ["Como faço o check-in?", "Na tela Check-in, gere o QR Code da sua aula agendada e apresente ao instrutor."],
      ["Esqueci minha senha. E agora?", "Na tela de login, clique em Esqueci minha senha e siga as instruções."]
    ],
    instructor: [
      ["Como faço a chamada?", "Abra sua modalidade, encontre a aula do dia e marque cada aluno como presente ou ausente."],
      ["Quando recebo meu pagamento?", "No fim do mês, pelas aulas dadas. Quem paga é a academia onde você trabalha."],
      ["Posso me cadastrar sozinho?", "Não. O e-mail de instrutor é criado apenas pela academia."]
    ],
    institution_admin: [
      ["Como crio uma modalidade ou turma?", "Em Modalidades, crie a turma e escolha o instrutor responsável. Só ele faz a chamada dela."],
      ["Como cadastro um instrutor?", "Somente a academia cria o e-mail do instrutor, pela área de gestão."],
      ["Como vejo meu financeiro?", "Na tela Financeiro, com o repasse e a taxa da plataforma."]
    ],
    platform_admin: [
      ["Como respondo um chamado?", "Escreva a resposta no chamado, escolha o status e clique em Enviar resposta. O usuário vê na própria conta e pode responder de volta; se ele responder, o chamado volta para Aberto."],
      ["Como altero o valor de um plano?", "Em Planos, clique em Editar. Marque a opção de aplicar a todos para atualizar também quem já usa o plano."]
    ]
  };

  const CONTACT_EMAIL = "erick.meiji2004@gmail.com";
  const PRIVACY_FAQ = [
    ["Como peço o bloqueio ou a eliminação dos meus dados?", "Envie uma mensagem em Ajuda pedindo o bloqueio (os dados ficam guardados, mas inativos e sem compartilhamento) ou a eliminação (os dados são apagados por completo)."],
    ["Com quem falo sobre meus dados pessoais?", `Com o encarregado de dados (DPO) do FightPass, pelo e-mail ${CONTACT_EMAIL} ou pela página Ajuda.`]
  ];

  const KIND_LABELS = { reclamacao: "Reclame aqui", ajuda: "Ajuda" };
  const STATUS_LABELS = { open: "Aberto", in_progress: "Em andamento", resolved: "Resolvido" };

  let user = null;
  let tab = "reclame";

  function normalize(value) {
    return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }

  function $(selector) {
    return document.querySelector(selector);
  }

  function esc(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function showMessage(message, type) {
    const element = $("#support-message");
    element.className = `state-message ${type || "error"}`;
    element.textContent = message;
    element.hidden = !message;
  }

  function dateTime(value) {
    if (!value) return "-";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "-" : date.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  }

  function statusTag(status) {
    const tone = status === "resolved" ? "ok" : status === "in_progress" ? "neutral" : "bad";
    return `<span class="tag tag-${tone}">${esc(STATUS_LABELS[status] || status)}</span>`;
  }

  function kindOfTab() {
    return tab === "ajuda" ? "ajuda" : "reclamação";
  }

  function renderTabs() {
    $("#support-tabs").innerHTML = [["reclame", "Reclame aqui"], ["ajuda", "Ajuda"]].map(([key, label]) =>
      `<button type="button" class="tab-button ${tab === key ? "active" : ""}" data-tab="${key}">${label}</button>`
    ).join("");
    $("#support-title").textContent = tab === "ajuda" ? "Ajuda" : "Reclame aqui";
    $("#support-subtitle").textContent = tab === "ajuda"
      ? "Tire dúvidas ou peça auxílio ao time do FightPass."
      : "Conte o que deu errado. O FightPass le e responde cada reclamação.";
  }

  // ---------- usuario comum ----------
  function thread(ticket, viewerIsAdmin) {
    const list = ticket.messages || [];
    if (!list.length) return `<p class="muted-note">Ainda sem resposta.</p>`;
    return `<div class="ticket-thread">${list.map((m) => {
      const fromPlatform = m.author_type === "platform";
      const who = fromPlatform ? "FightPass" : (viewerIsAdmin ? (ticket.user_name || "Usuário") : "Você");
      return `<div class="ticket-msg ${fromPlatform ? "from-platform" : "from-user"}"><strong>${esc(who)}</strong><p>${esc(m.message)}</p><small>${esc(dateTime(m.created_at))}</small></div>`;
    }).join("")}</div>`;
  }

  function ticketCard(ticket) {
    return `
      <article class="ticket" data-ticket="${ticket.id}">
        <div class="ticket-head">
          <strong>${esc(ticket.subject)}</strong>
          ${statusTag(ticket.status)}
        </div>
        <small>${esc(KIND_LABELS[normalize(ticket.kind)] || ticket.kind)} &middot; ${esc(ticket.category || "outro")} &middot; ${esc(dateTime(ticket.created_at))}</small>
        <p>${esc(ticket.message)}</p>
        ${thread(ticket, false)}
        <div class="ticket-reply">
          <textarea class="input-field" rows="2" maxlength="2000" placeholder="Escreva uma mensagem para o FightPass"></textarea>
          <div class="ticket-actions">
            <button type="button" class="btn-primary" data-user-reply="${ticket.id}" style="width:auto; padding:10px 24px;">Enviar mensagem</button>
          </div>
        </div>
      </article>`;
  }

  async function renderUserView() {
    const kind = kindOfTab();
    const faq = (FAQ[user.role] || FAQ.student).concat(PRIVACY_FAQ).map(([q, a]) => `
      <details class="faq-item"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("");

    const intro = kind === "ajuda"
      ? "A Ajuda serve para tirar dúvidas e pedir auxílio. A sua mensagem é enviada ao time do FightPass, que responde por aqui."
      : "O Reclame aqui serve para registrar reclamações, por exemplo sobre uma academia, um instrutor ou uma conduta inadequada. A mensagem é recebida pelo FightPass, que a analisa e, quando envolve uma academia, pode encaminhá-la à instituição. Você acompanha a resposta em Meus chamados.";
    $("#support-content").innerHTML = `
      <section class="card-white" style="margin-top:20px;"><p class="muted-note">${esc(intro)}</p></section>
      ${kind === "ajuda" ? `<section class="card-white" style="margin-top:20px;"><h2>Perguntas frequentes</h2>${faq}</section>` : ""}
      <section class="card-white" style="margin-top:20px;">
        <h2>${kind === "ajuda" ? "Pedir ajuda" : "Nova reclamação"}</h2>
        <form id="support-form">
          <div class="input-group">
            <label for="support-category">Assunto relacionado</label>
            <select id="support-category" class="input-field">${CATEGORIES.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select>
          </div>
          <div class="input-group">
            <label for="support-subject">Título</label>
            <input id="support-subject" class="input-field" maxlength="150" required placeholder="Resuma em poucas palavras">
          </div>
          <div class="input-group">
            <label for="support-text">Mensagem</label>
            <textarea id="support-text" class="input-field" rows="5" maxlength="2000" required placeholder="Explique com detalhes (mínimo de 10 caracteres)"></textarea>
          </div>
          <button type="submit" class="btn-primary" style="width:auto; padding:12px 32px;">Enviar</button>
        </form>
      </section>
      <section class="card-white" style="margin-top:20px;">
        <h2>Meus chamados</h2>
        <div class="scroll-box" id="support-mine"><div class="empty-state">Carregando...</div></div>
      </section>`;

    $("#support-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      showMessage("Enviando...", "loading");
      try {
        await api.request("/support", {
          method: "POST",
          body: {
            kind,
            category: $("#support-category").value,
            subject: $("#support-subject").value,
            message: $("#support-text").value
          }
        });
        event.target.reset();
        showMessage("Enviado! Você acompanha a resposta aqui, em Meus chamados.", "success");
        loadMine();
      } catch (error) {
        showMessage(error.message, "error");
      }
    });
    loadMine();
  }

  async function loadMine() {
    try {
      const response = await api.request("/support/mine");
      const tickets = response.data.filter((t) => normalize(t.kind) === normalize(kindOfTab()));
      $("#support-mine").innerHTML = tickets.length ? tickets.map(ticketCard).join("") : `<div class="empty-state">Nenhum chamado ainda.</div>`;
    } catch (error) {
      $("#support-mine").innerHTML = `<div class="state-message error">${esc(error.message)}</div>`;
    }
  }

  // ---------- FightPass (caixa de entrada) ----------
  async function renderInboxView() {
    const kind = kindOfTab();
    $("#support-content").innerHTML = `
      <section class="card-white" style="margin-top:20px;">
        <div class="input-group" style="max-width:260px;">
          <label for="inbox-status">Filtrar por status</label>
          <select id="inbox-status" class="input-field">
            <option value="">Todos</option>
            <option value="open">Abertos</option>
            <option value="in_progress">Em andamento</option>
            <option value="resolved">Resolvidos</option>
          </select>
        </div>
        <div class="scroll-box" id="inbox-list"><div class="empty-state">Carregando...</div></div>
      </section>`;
    $("#inbox-status").addEventListener("change", loadInbox);
    loadInbox();
  }

  async function loadInbox() {
    const status = $("#inbox-status") ? $("#inbox-status").value : "";
    try {
      const params = new URLSearchParams({ kind: kindOfTab() });
      if (status) params.set("status", status);
      const response = await api.request(`/support/inbox?${params.toString()}`);
      const list = $("#inbox-list");
      if (!response.data.length) {
        list.innerHTML = `<div class="empty-state">Nenhum chamado.</div>`;
        return;
      }
      list.innerHTML = response.data.map((t) => `
        <article class="ticket" data-ticket="${t.id}">
          <div class="ticket-head">
            <strong>#${t.id} &middot; ${esc(t.subject)}</strong>
            ${statusTag(t.status)}
          </div>
          <small>${esc(t.user_name)} (${esc(api.roleLabel(t.user_role))}) &middot; ${esc(t.user_email)} &middot; ${esc(t.category || "outro")} &middot; ${esc(dateTime(t.created_at))}</small>
          <p>${esc(t.message)}</p>
          ${thread(t, true)}
          <div class="ticket-reply">
            <textarea class="input-field" rows="3" maxlength="2000" placeholder="Escreva a resposta ao usuário"></textarea>
            <div class="ticket-actions">
              <select class="input-field" aria-label="Status do chamado">
                ${Object.entries(STATUS_LABELS).map(([v, l]) => `<option value="${v}" ${t.status === v ? "selected" : ""}>${l}</option>`).join("")}
              </select>
              <button type="button" class="btn-primary" data-save="${t.id}" style="width:auto; padding:10px 24px;">Enviar resposta</button>
            </div>
          </div>
        </article>`).join("");
    } catch (error) {
      $("#inbox-list").innerHTML = `<div class="state-message error">${esc(error.message)}</div>`;
    }
  }

  async function saveTicket(button) {
    const card = button.closest("[data-ticket]");
    const text = card.querySelector("textarea").value.trim();
    const status = card.querySelector("select").value;
    showMessage("Enviando...", "loading");
    button.disabled = true;
    try {
      await api.request(`/support/${card.dataset.ticket}`, { method: "PUT", body: { status, response: text } });
      showMessage(text ? "Resposta enviada. O usuário já vê na conta dele." : "Status atualizado.", "success");
      await loadInbox();
    } catch (error) {
      button.disabled = false;
      showMessage(error.message, "error");
    }
  }

  async function userReply(button) {
    const card = button.closest("[data-ticket]");
    const text = card.querySelector("textarea").value.trim();
    if (text.length < 2) { showMessage("Escreva a mensagem antes de enviar.", "error"); return; }
    showMessage("Enviando...", "loading");
    button.disabled = true;
    try {
      await api.request(`/support/${card.dataset.ticket}/messages`, { method: "POST", body: { message: text } });
      showMessage("Mensagem enviada ao FightPass.", "success");
      await loadMine();
    } catch (error) {
      button.disabled = false;
      showMessage(error.message, "error");
    }
  }

  function render() {
    renderTabs();
    showMessage("", "info");
    if (user.role === "platform_admin") renderInboxView();
    else renderUserView();
  }

  async function init() {
    user = await api.requireAuth();
    if (!user) return;
    tab = new URLSearchParams(window.location.search).get("tab") === "ajuda" ? "ajuda" : "reclame";

    $("#support-tabs").addEventListener("click", (event) => {
      const button = event.target.closest("[data-tab]");
      if (!button) return;
      tab = button.dataset.tab;
      history.replaceState(null, "", `suporte.html?tab=${tab}`);
      render();
    });
    $("#support-content").addEventListener("click", (event) => {
      const save = event.target.closest("[data-save]");
      if (save) saveTicket(save);
      const reply = event.target.closest("[data-user-reply]");
      if (reply) userReply(reply);
    });
    render();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
