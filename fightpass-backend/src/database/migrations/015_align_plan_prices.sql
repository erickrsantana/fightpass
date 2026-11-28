-- Alinha os precos ao modelo de monetizacao da documentacao (Quadros de planos e de receita).
-- Alunos (30 dias): Bronze R$ 79,90 | Prata R$ 129,90 | Ouro R$ 179,90 | Diamante R$ 249,90.
-- Academias: Plano DOJO R$ 250,00 a cada 30 dias.
-- Atualiza so o valor atual dos planos; pagamentos ja registrados continuam com o valor da epoca.
UPDATE access_plans SET price_cents = 7990  WHERE code = 'bronze';
UPDATE access_plans SET price_cents = 12990 WHERE code = 'prata';
UPDATE access_plans SET price_cents = 17990 WHERE code = 'ouro';
UPDATE access_plans SET price_cents = 24990 WHERE code = 'diamante';

UPDATE platform_plans SET price_cents = 25000 WHERE code = 'dojo_monthly';
UPDATE institution_platform_subscriptions s
JOIN platform_plans p ON p.id = s.plan_id
SET s.monthly_fee_cents = 25000
WHERE p.code = 'dojo_monthly';
