-- Conversa do chamado: o usuario e o FightPass trocam mensagens (so as duas partes veem).
CREATE TABLE IF NOT EXISTS support_ticket_messages (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  ticket_id BIGINT UNSIGNED NOT NULL,
  author_id BIGINT UNSIGNED NOT NULL,
  author_type ENUM('user', 'platform') NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_ticket_messages (ticket_id, id),
  CONSTRAINT fk_ticket_messages_ticket FOREIGN KEY (ticket_id) REFERENCES support_tickets(id),
  CONSTRAINT fk_ticket_messages_author FOREIGN KEY (author_id) REFERENCES users(id)
);

-- Respostas que ja existiam entram na conversa como mensagem do FightPass.
INSERT INTO support_ticket_messages (ticket_id, author_id, author_type, message, created_at)
SELECT t.id, t.responded_by, 'platform', t.response, COALESCE(t.responded_at, t.created_at)
FROM support_tickets t
WHERE t.response IS NOT NULL AND t.response <> '' AND t.responded_by IS NOT NULL;
