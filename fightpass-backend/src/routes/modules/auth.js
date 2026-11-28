const express = require("express");
const { body } = require("express-validator");
const db = require("../../database/connection");
const {
  ApiError,
  asyncHandler,
  success,
  created,
  validateRequest,
  signToken,
  auth,
  hashPassword,
  comparePassword,
  passwordNeedsRehash
} = require("../../lib/http");
const env = require("../../config/env");
const { createLoginThrottle } = require("../../lib/security");
const { captchaGuard } = require("../../lib/captcha");
const { noProfanity } = require("../../lib/profanity");
const {
  issueVerificationCode,
  sendCode,
  verifyEmailCode,
  resendVerificationCode
} = require("../../services/emailVerificationService");
const { auditLog, getUserInstitutions } = require("../../lib/business");
const { createTrialAccess, isValidCpf, onlyDigits } = require("../../lib/access");
const { requestPasswordReset, resetPassword } = require("../../services/passwordResetService");
const { assertTermsAccepted, recordTermsAcceptance } = require("../../services/termsService");
const { resolveCep } = require("../../services/locationService");

const INSTITUTION_MODALITY_SLUGS = ["boxe", "jiu-jitsu", "judo", "muay-thai", "mma", "karate", "taekwondo"];

const router = express.Router();

const loginThrottle = createLoginThrottle({
  maxAttempts: env.security.loginMaxAttempts,
  lockMinutes: env.security.loginLockMinutes
});
// Hash de mentira usado quando o e-mail nao existe: o tempo de resposta fica igual ao de um e-mail real.
let dummyHashPromise = null;
function getDummyHash() {
  if (!dummyHashPromise) dummyHashPromise = hashPassword("fightpass-dummy-password");
  return dummyHashPromise;
}

async function findUserByEmail(email) {
  const rows = await db.query(
    `SELECT u.id, u.name, u.email, u.password_hash, u.document, u.phone, u.gender, u.avatar_url, u.is_active, u.email_verified_at, r.code AS role, r.id AS role_id
     FROM users u
     INNER JOIN roles r ON r.id = u.role_id
     WHERE u.email = ? LIMIT 1`,
    [email]
  );
  return rows[0] || null;
}

async function findUserByDocument(document) {
  const documentDigits = onlyDigits(document);
  const rows = await db.query(
    `SELECT id
     FROM users
     WHERE document = ?
        OR REPLACE(REPLACE(REPLACE(document, '.', ''), '-', ''), '/', '') = ?
     LIMIT 1`,
    [document, documentDigits]
  );
  return rows[0] || null;
}

async function findInstitutionByLegalDocument(document) {
  const documentDigits = onlyDigits(document);
  const rows = await db.query(
    `SELECT id
     FROM institutions
     WHERE legal_document = ?
        OR REPLACE(REPLACE(REPLACE(legal_document, '.', ''), '-', ''), '/', '') = ?
     LIMIT 1`,
    [document, documentDigits]
  );
  return rows[0] || null;
}

async function findUserById(id) {
  const rows = await db.query(
    `SELECT u.id, u.name, u.email, u.document, u.phone, u.gender, u.avatar_url, u.is_active, r.code AS role
     FROM users u
     INNER JOIN roles r ON r.id = u.role_id
     WHERE u.id = ? LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

async function serializeUser(user) {
  const institutions = await getUserInstitutions(user.id);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    document: user.document,
    phone: user.phone,
    gender: user.gender,
    avatarUrl: user.avatar_url,
    institutions
  };
}

// Publico: o navegador descobre se ha captcha e qual a chave publica (a secreta nunca sai do servidor).
router.get("/captcha-config", (req, res) =>
  success(res, { enabled: env.captcha.enabled, provider: "hcaptcha", siteKey: env.captcha.enabled ? env.captcha.siteKey : null }, "Configuração do captcha")
);

router.post(
  "/register",
  captchaGuard,
  [
    body("name")
      .trim()
      .notEmpty().withMessage("Nome obrigatório")
      .custom((value) => {
        if (value.split(/\s+/).filter(Boolean).length < 2 || value.length < 5) {
          throw new Error("Informe o nome completo (nome e sobrenome)");
        }
        return true;
      })
      .bail()
      .custom(noProfanity),
    body("phone").custom((value) => {
      const digits = onlyDigits(value || "");
      if (digits.length < 10 || digits.length > 11) {
        throw new Error("Informe um telefone válido com DDD");
      }
      return true;
    }),
    body("email").isEmail().withMessage("Email inválido").normalizeEmail({ gmail_remove_subaddress: false }),
    body("password")
      .isLength({ min: 8 }).withMessage("A senha deve ter no mínimo 8 caracteres")
      .matches(/[A-Z]/).withMessage("A senha deve conter letra maiúscula")
      .matches(/[a-z]/).withMessage("A senha deve conter letra minúscula")
      .matches(/[0-9]/).withMessage("A senha deve conter número"),
    body("document")
      .trim()
      .isLength({ min: 11 }).withMessage("Documento inválido")
      .custom((value, { req }) => {
        const accountType = req.body.accountType || "student";
        if (accountType === "student" && !isValidCpf(value)) {
          throw new Error("CPF inválido para cadastro de aluno");
        }
        if (accountType === "institution_admin" && ![11, 14].includes(onlyDigits(value).length)) {
          throw new Error("Informe um CPF ou CNPJ válido para cadastrar a academia");
        }
        return true;
      }),
    body("accountType")
      .optional()
      .isIn(["student", "institution_admin"])
      .withMessage("Cadastro público disponível para alunos e academias"),
    body("birthDate")
      .custom((value, { req }) => {
        const accountType = req.body.accountType || "student";
        if (accountType !== "student") return true;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) {
          throw new Error("Informe a data de nascimento");
        }
        const birth = new Date(`${value}T00:00:00`);
        if (Number.isNaN(birth.getTime())) throw new Error("Data de nascimento inválida");
        const today = new Date();
        let age = today.getFullYear() - birth.getFullYear();
        const monthDiff = today.getMonth() - birth.getMonth();
        if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) age -= 1;
        if (age < 18) throw new Error("O cadastro é permitido apenas para maiores de 18 anos");
        if (age > 120) throw new Error("Data de nascimento inválida");
        return true;
      }),
    body("institutionName")
      .if(body("accountType").equals("institution_admin"))
      .trim()
      .isLength({ min: 3 })
      .withMessage("Informe o nome da academia")
      .bail()
      .custom(noProfanity),
    body("zipCode")
      .if(body("accountType").equals("institution_admin"))
      .custom((value) => onlyDigits(value).length === 8)
      .withMessage("Informe um CEP válido da academia"),
    body("number")
      .if(body("accountType").equals("institution_admin"))
      .trim()
      .notEmpty()
      .withMessage("Informe o número do endereço da academia"),
    body("modalities").optional().isArray().withMessage("Modalidades inválidas")
  ],
  validateRequest,
  asyncHandler(async (req, res) => {
    const accountType = req.body.accountType || "student";

    assertTermsAccepted({
      accepted: req.body.termsAccepted,
      version: req.body.termsVersion
    });

    const existing = await findUserByEmail(req.body.email);
    if (existing) {
      throw new ApiError(409, "Já existe um usuário com este email");
    }

    const existingDocument = await findUserByDocument(req.body.document);
    if (existingDocument) {
      throw new ApiError(409, "CPF/CNPJ já cadastrado");
    }

    if (accountType === "institution_admin") {
      const existingInstitution = await findInstitutionByLegalDocument(req.body.document);
      if (existingInstitution) {
        throw new ApiError(409, "Já existe uma instituição com este CNPJ");
      }
    }

    const roles = await db.query("SELECT id, code FROM roles WHERE code = ? LIMIT 1", [accountType]);
    const role = roles[0];
    if (!role) {
      throw new ApiError(400, "Perfil de usuário inválido");
    }

    let resolvedAddress = null;
    if (accountType === "institution_admin") {
      try {
        resolvedAddress = await resolveCep(req.body.zipCode, req.body.number, req.body.complement || null);
      } catch (error) {
        if (error instanceof ApiError) throw error;
        throw new ApiError(502, "Não foi possível consultar o CEP agora. Tente novamente em instantes.");
      }
    }

    const connection = await db.pool.getConnection();

    try {
      await connection.beginTransaction();
      const passwordHash = await hashPassword(req.body.password);
      const [insertUser] = await connection.execute(
        `INSERT INTO users (role_id, name, email, password_hash, document, phone, is_active, email_verified_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ${env.emailVerification.required ? "NULL" : "NOW()"})`,
        [role.id, req.body.name, req.body.email, passwordHash, req.body.document, req.body.phone || null]
      );

      let institutionId = null;

      if (accountType === "institution_admin") {
        const [insertInstitution] = await connection.execute(
          `INSERT INTO institutions (owner_user_id, name, legal_document, email, phone, description, status)
           VALUES (?, ?, ?, ?, ?, ?, 'active')`,
          [
            insertUser.insertId,
            req.body.institutionName || req.body.name,
            req.body.document,
            req.body.email,
            req.body.phone || null,
            req.body.description || null
          ]
        );

        institutionId = insertInstitution.insertId;

        await connection.execute(
          `INSERT INTO institution_user (institution_id, user_id, membership_role, status)
           VALUES (?, ?, 'institution_admin', 'active')`,
          [institutionId, insertUser.insertId]
        );

        const requestedSlugs = (Array.isArray(req.body.modalities) ? req.body.modalities : [])
          .filter((slug) => INSTITUTION_MODALITY_SLUGS.includes(slug));
        const slugs = requestedSlugs.length ? requestedSlugs : INSTITUTION_MODALITY_SLUGS;

        await connection.execute(
          `INSERT IGNORE INTO institution_modality (institution_id, modality_id)
           SELECT ?, id
           FROM modalities
           WHERE slug IN (${slugs.map(() => "?").join(", ")})`,
          [institutionId, ...slugs]
        );

        await connection.execute(
          `INSERT INTO addresses
             (institution_id, street, number, complement, neighborhood, city, state, zip_code,
              formatted_address, latitude, longitude, geocoding_provider, geocoding_status, geocoded_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            institutionId,
            resolvedAddress.street || "",
            req.body.number,
            req.body.complement || null,
            resolvedAddress.neighborhood || "",
            resolvedAddress.city,
            resolvedAddress.state,
            resolvedAddress.zipCode,
            resolvedAddress.formattedAddress,
            resolvedAddress.latitude,
            resolvedAddress.longitude,
            resolvedAddress.geocodingProvider,
            resolvedAddress.geocodingStatus,
            resolvedAddress.geocodedAt
          ]
        );
      }

      let access = null;
      if (accountType === "student") {
        access = await createTrialAccess({
          userId: insertUser.insertId,
          document: req.body.document
        }, connection);
      }

      const termsAcceptance = await recordTermsAcceptance({
        userId: insertUser.insertId,
        version: req.body.termsVersion,
        origin: "cadastro",
        ipAddress: req.ip,
        userAgent: req.headers["user-agent"]
      }, connection);

      await auditLog(
        insertUser.insertId,
        "auth.register",
        accountType === "institution_admin" ? "institutions" : "users",
        institutionId || insertUser.insertId,
        { role: accountType, trialAccess: Boolean(access), termsAcceptanceId: termsAcceptance.id },
        connection
      );

      await connection.commit();

      const user = await findUserById(insertUser.insertId);

      // Conta so libera o acesso depois que o e-mail for confirmado (codigo enviado ao e-mail cadastrado).
      if (env.emailVerification.required) {
        const code = await issueVerificationCode(user, { ip: req.ip });
        const emailResult = await sendCode(user, code);
        return created(res, {
          requiresEmailVerification: true,
          email: user.email,
          emailSent: !emailResult.skipped,
          token: null,
          institutionId,
          access,
          geocodingStatus: resolvedAddress ? resolvedAddress.geocodingStatus : null
        }, "Conta criada. Enviamos um código de confirmação para o seu e-mail.");
      }

      const token = signToken(user);
      return created(res, {
        user: await serializeUser(user),
        token,
        institutionId,
        access,
        geocodingStatus: resolvedAddress ? resolvedAddress.geocodingStatus : null
      }, "Conta criada com sucesso");
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  })
);

router.post(
  "/login",
  captchaGuard,
  [
    body("email").isEmail().withMessage("Email inválido").normalizeEmail({ gmail_remove_subaddress: false }),
    body("password").notEmpty().withMessage("Senha obrigatória")
  ],
  validateRequest,
  asyncHandler(async (req, res) => {
    const throttleKey = req.ip;
    const lockedSeconds = loginThrottle.check(req.body.email, throttleKey);
    if (lockedSeconds > 0) {
      res.set("Retry-After", String(lockedSeconds));
      throw new ApiError(429, `Muitas tentativas de login. Tente novamente em ${Math.ceil(lockedSeconds / 60)} minuto(s).`);
    }

    const user = await findUserByEmail(req.body.email);
    const matches = user && user.is_active
      ? await comparePassword(req.body.password, user.password_hash)
      : await comparePassword(req.body.password, await getDummyHash()).then(() => false);

    if (!user || !user.is_active || !matches) {
      loginThrottle.fail(req.body.email, throttleKey);
      throw new ApiError(401, "E-mail ou senha incorretos");
    }

    loginThrottle.success(req.body.email, throttleKey);

    // 2o fator: senha correta ainda NAO entra. Enviamos um codigo para o e-mail cadastrado (celular) e so
    // emitimos o token depois que ele for digitado em /auth/verify-email.
    if (env.emailVerification.loginCodeRequired || (env.emailVerification.required && !user.email_verified_at)) {
      const last = (await db.query(
        "SELECT created_at, used_at FROM email_verification_codes WHERE user_id = ? ORDER BY id DESC LIMIT 1",
        [user.id]
      ))[0];
      const fresh = last && !last.used_at &&
        (Date.now() - new Date(last.created_at).getTime()) / 1000 < env.emailVerification.resendCooldownSeconds;
      let emailSent = true;
      if (!fresh) {
        const code = await issueVerificationCode(user, { ip: req.ip });
        const result = await sendCode(user, code, "login");
        emailSent = !result.skipped;
        if (result.skipped && env.isProduction) {
          throw new ApiError(503, "Não foi possível enviar o código de acesso por e-mail. Tente novamente em instantes.");
        }
      }
      await auditLog(user.id, "auth.login_code_sent", "users", user.id, { ip: req.ip });
      return success(res, {
        requiresEmailVerification: true,
        email: user.email,
        emailSent,
        token: null
      }, "Enviamos um código de acesso para o seu e-mail.");
    }

    if (passwordNeedsRehash(user.password_hash)) {
      await db.query("UPDATE users SET password_hash = ? WHERE id = ?", [await hashPassword(req.body.password), user.id]);
    }

    const token = signToken(user);
    const serializedUser = await serializeUser(user);
    await auditLog(user.id, "auth.login", "users", user.id);

    return success(res, {
      token,
      user: serializedUser
    }, "Login realizado com sucesso");
  })
);

router.post(
  "/verify-email",
  [
    body("email").isEmail().withMessage("Email inválido").normalizeEmail({ gmail_remove_subaddress: false }),
    body("code").trim().matches(/^\d{6}$/).withMessage("O código tem 6 números")
  ],
  validateRequest,
  asyncHandler(async (req, res) => {
    await verifyEmailCode(req.body.email, req.body.code);
    const user = await findUserByEmail(req.body.email);
    const token = signToken(user);
    await auditLog(user.id, "auth.login", "users", user.id, { via: "email_code" });
    return success(res, {
      token,
      user: await serializeUser(user)
    }, "Acesso confirmado com sucesso");
  })
);

router.post(
  "/resend-verification",
  [body("email").isEmail().withMessage("Email inválido").normalizeEmail({ gmail_remove_subaddress: false })],
  validateRequest,
  asyncHandler(async (req, res) => {
    await resendVerificationCode(req.body.email, { ip: req.ip });
    // Resposta igual exista o e-mail ou nao (nao revela quem esta cadastrado).
    return success(res, null, "Se o e-mail estiver pendente de confirmação, enviamos um novo código.");
  })
);

router.post(
  "/forgot-password",
  captchaGuard,
  [body("email").isEmail().withMessage("Email inválido").normalizeEmail({ gmail_remove_subaddress: false })],
  validateRequest,
  asyncHandler(async (req, res) => {
    const user = await findUserByEmail(req.body.email);
    if (user) {
      try {
        const emailResult = await requestPasswordReset(user, {
          ip: req.ip,
          userAgent: req.headers["user-agent"]
        });

        if (emailResult.skipped) {
          console.warn(`[email] Recuperação de senha sem envio: ${emailResult.reason}`);
        }
      } catch (error) {
        console.error("[email] Falha ao enviar recuperação de senha:", error.message);
      }
    }

    return success(
      res,
      { nextStep: "Verifique o email informado para acessar o link de redefinição." },
      "Se o email estiver cadastrado, as instruções de recuperação serão enviadas."
    );
  })
);

router.post(
  "/reset-password",
  [
    body("token").notEmpty().withMessage("Token obrigatório"),
    body("password")
      .isLength({ min: 8 }).withMessage("A senha deve ter no mínimo 8 caracteres")
      .matches(/[A-Z]/).withMessage("A senha deve conter letra maiúscula")
      .matches(/[a-z]/).withMessage("A senha deve conter letra minúscula")
      .matches(/[0-9]/).withMessage("A senha deve conter número")
  ],
  validateRequest,
  asyncHandler(async (req, res) => {
    await resetPassword(req.body.token, req.body.password);
    return success(res, null, "Senha redefinida com sucesso");
  })
);

router.get(
  "/me",
  auth(),
  asyncHandler(async (req, res) => {
    const user = await findUserById(req.user.sub);
    if (!user) {
      throw new ApiError(404, "Usuário não encontrado");
    }
    return success(res, await serializeUser(user), "Perfil autenticado carregado com sucesso");
  })
);

router.post("/logout", auth(), asyncHandler(async (req, res) => success(res, null, "Logout realizado com sucesso")));

module.exports = router;