-- Minimizacao de dados (LGPD): o IP e o navegador deixam de ser armazenados.
-- Limpa os valores que ja foram gravados nas tabelas de aceite, redefinicao de senha e verificacao de e-mail.
UPDATE terms_acceptances SET ip_address = NULL, user_agent = NULL;
UPDATE password_reset_tokens SET request_ip = NULL, user_agent = NULL;
UPDATE email_verification_codes SET request_ip = NULL;
