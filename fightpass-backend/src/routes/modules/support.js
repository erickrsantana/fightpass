const express = require("express");
const db = require("../../database/connection");
const { ApiError, asyncHandler, success, created, auth } = require("../../lib/http");
const { auditLog } = require("../../lib/business");
const { noProfanity, assertClean } = require("../../lib/profanity");

const router = express.Router();

const KINDS = ["reclamação", "ajuda"];
const STATUSES = ["open", "in_progress", "resolved"];
const CATEGORIES = ["academia", "instrutor", "plano", "pagamento", "aula", "aplicativo", "outro"];


// Junta as mensagens da conversa em cada chamado.
async function attachMessages(rows) {
  if (!rows.length) return rows;
  const ids = rows.map((row) => row.id);
  let messages = [];
  try {
    messages = await db.query(
      `SELECT m.id, m.ticket_id, m.author_type, m.message, m.created_at, u.name AS author_name
       FROM support_ticket_messages m
       INNER JOIN users u ON u.id = m.author_id
       WHERE m.ticket_id IN (${ids.map(() => "?").join(", ")})
       ORDER BY m.id ASC`,
      ids
    );
  } catch (error) {
    // Migracao 017 ainda nao rodou: segue so com a resposta antiga, sem derrubar a tela.
    console.warn("[suporte] tabela de mensagens indisponivel:", error.message);
  }
  const byTicket = new Map();
  messages.forEach((m) => {
    if (!byTicket.has(m.ticket_id)) byTicket.set(m.ticket_id, []);
    byTicket.get(m.ticket_id).push(m);
  });
  return rows.map((row) => {
    let list = byTicket.get(row.id) || [];
    if (!list.length && row.response) {
      list = [{ id: 0, ticket_id: row.id, author_type: "platform", message: row.response, created_at: row.responded_at, author_name: "FightPass" }];
    }
    return { ...row, messages: list };
  });
}

// Qualquer usuario logado abre um chamado (Reclame aqui ou Ajuda).
router.post(
  "/",
  auth(),
  asyncHandler(async (req, res) => {
    const kind = String(req.body.kind || "");
    const subject = String(req.body.subject || "").trim();
    const message = String(req.body.message || "").trim();
    const category = CATEGORIES.includes(req.body.category) ? req.body.category : "outro";

    assertClean(ApiError, subject, message);
    if (!KINDS.includes(kind)) throw new ApiError(422, "Tipo de chamado inválido");
    if (subject.length < 3 || subject.length > 150) throw new ApiError(422, "O assunto deve ter de 3 a 150 caracteres");
    if (message.length < 10 || message.length > 2000) throw new ApiError(422, "A mensagem deve ter de 10 a 2000 caracteres");

    const result = await db.query(
      "INSERT INTO support_tickets (user_id, kind, category, subject, message) VALUES (?, ?, ?, ?, ?)",
      [req.user.sub, kind, category, subject, message]
    );
    await auditLog(req.user.sub, "support.create", "support_tickets", result.insertId, { kind });
    return created(res, { id: result.insertId }, "Chamado enviado com sucesso");
  })
);

// Meus chamados (com a resposta do FightPass).
router.get(
  "/mine",
  auth(),
  asyncHandler(async (req, res) => {
    const rows = await db.query(
      `SELECT id, kind, category, subject, message, status, response, responded_at, created_at
       FROM support_tickets WHERE user_id = ? ORDER BY id DESC LIMIT 100`,
      [req.user.sub]
    );
    return success(res, await attachMessages(rows), "Chamados carregados com sucesso");
  })
);

// Caixa de entrada do FightPass.
router.get(
  "/inbox",
  auth(["platform_admin"]),
  asyncHandler(async (req, res) => {
    const where = [];
    const params = [];
    if (KINDS.includes(req.query.kind)) {
      where.push("t.kind = ?");
      params.push(req.query.kind);
    }
    if (STATUSES.includes(req.query.status)) {
      where.push("t.status = ?");
      params.push(req.query.status);
    }
    const rows = await db.query(
      `SELECT t.id, t.kind, t.category, t.subject, t.message, t.status, t.response, t.responded_at, t.created_at,
              u.id AS user_id, u.name AS user_name, u.email AS user_email, r.code AS user_role
       FROM support_tickets t
       INNER JOIN users u ON u.id = t.user_id
       INNER JOIN roles r ON r.id = u.role_id
       ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY FIELD(t.status, 'open', 'in_progress', 'resolved'), t.id DESC
       LIMIT 300`,
      params
    );
    return success(res, await attachMessages(rows), "Chamados carregados com sucesso");
  })
);

// FightPass responde e/ou muda o status. Cada resposta entra na conversa do chamado.
router.put(
  "/:id",
  auth(["platform_admin"]),
  asyncHandler(async (req, res) => {
    const ticketId = Number(req.params.id);
    let status = String(req.body.status || "");
    const response = String(req.body.response || "").trim();
    if (!Number.isInteger(ticketId) || ticketId <= 0) throw new ApiError(422, "Chamado inválido");
    if (!STATUSES.includes(status)) throw new ApiError(422, "Status inválido");
    if (response.length > 2000) throw new ApiError(422, "Resposta muito longa");
    assertClean(ApiError, response);

    const found = await db.query("SELECT id, status FROM support_tickets WHERE id = ? LIMIT 1", [ticketId]);
    if (!found[0]) throw new ApiError(404, "Chamado não encontrado");

    // Respondeu mas deixou "Aberto": o chamado passa a "Em andamento".
    if (response && status === "open") status = "in_progress";

    if (response) {
      try {
        await db.query(
          "INSERT INTO support_ticket_messages (ticket_id, author_id, author_type, message) VALUES (?, ?, 'platform', ?)",
          [ticketId, req.user.sub, response]
        );
      } catch (error) {
        console.warn("[suporte] mensagem nao gravada na conversa:", error.message);
      }
      await db.query(
        "UPDATE support_tickets SET status = ?, response = ?, responded_by = ?, responded_at = NOW() WHERE id = ?",
        [status, response, req.user.sub, ticketId]
      );
    } else {
      await db.query("UPDATE support_tickets SET status = ? WHERE id = ?", [status, ticketId]);
    }
    await auditLog(req.user.sub, "support.update", "support_tickets", ticketId, { status });
    return success(res, { id: ticketId, status }, "Chamado atualizado");
  })
);

// O usuario (dono do chamado) responde de volta ao FightPass.
router.post(
  "/:id/messages",
  auth(),
  asyncHandler(async (req, res) => {
    const ticketId = Number(req.params.id);
    const message = String(req.body.message || "").trim();
    if (!Number.isInteger(ticketId) || ticketId <= 0) throw new ApiError(422, "Chamado inválido");
    if (message.length < 2 || message.length > 2000) throw new ApiError(422, "A mensagem deve ter de 2 a 2000 caracteres");
    assertClean(ApiError, message);

    const found = await db.query("SELECT id, user_id FROM support_tickets WHERE id = ? LIMIT 1", [ticketId]);
    const ticket = found[0];
    // Quem nao e dono recebe 404 (nao revela que o chamado existe).
    if (!ticket || Number(ticket.user_id) !== Number(req.user.sub)) throw new ApiError(404, "Chamado não encontrado");

    await db.query(
      "INSERT INTO support_ticket_messages (ticket_id, author_id, author_type, message) VALUES (?, ?, 'user', ?)",
      [ticketId, req.user.sub, message]
    );
    // Nova mensagem do usuario reabre o chamado para o FightPass ver.
    await db.query("UPDATE support_tickets SET status = 'open' WHERE id = ?", [ticketId]);
    await auditLog(req.user.sub, "support.reply", "support_tickets", ticketId, null);
    return created(res, { id: ticketId }, "Mensagem enviada");
  })
);

module.exports = router;
